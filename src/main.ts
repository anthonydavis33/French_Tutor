import type { Avatar } from "./avatar";
import "./style.css";
import { Mic } from "./audio/mic";
import { Player } from "./audio/player";
import { Ambience } from "./ambience";
import { CostMeter, median } from "./cost";
import { LessonLog } from "./lesson";
import { toWav } from "./audio/wav";
import type { Home } from "../worker/store";
import { showHome, showResult, showRecap, type Recap } from "./home";
import { setUpPractice } from "./practice";
import { $, correctionCard, make, mocked, post, show, today } from "./ui";
import { choosePlace, listPlaces, type PlaceName } from "./place";
import { Pace, type Kind } from "./pace";
import { cardFor, noteFor, type Heard } from "./listen";
import { GeminiVoice, toBase64 } from "./voice/gemini";
import type { Correction, VoiceProvider } from "./voice/types";

interface Running {
  voice: VoiceProvider;
  player: Player;
  mic: Mic;
  meter: CostMeter;
  log: LessonLog;
  lesson: string; // id on the server
  pace: Pace;
  kind: Kind;
  corrections: Correction[];
  goodbye?: boolean; // she has started saying goodbye
  lastReply: Int16Array[]; // her latest turn, kept for replay
  avatar?: Avatar;
  ambience?: Ambience;
  startedAt: number;
  latencies: number[];
  frames: number[];
  setupMs: number;
  notesPending?: boolean;
  spoken: Int16Array[]; // the answer being recorded
  answerOpen?: boolean; // recording has begun but the log has no entry for it yet
  carded?: boolean; // the listening check already made a card for this answer
  pendingNotes?: string;
}
let running: Running | undefined;
let holding = false;
let releasedAt = 0;       // set on release, cleared when her reply is first heard
let replyOpen = false;    // she is still sending a reply
let newReply = true;      // the next audio starts a new reply
let checking = 0;         // number of the listening check in progress, 0 when there is none
let checks = 0;
let dropOldReply = false; // the student interrupted, so ignore the rest of that reply

type State = "loading" | "yours" | "listening" | "thinking" | "speaking";
const SIGNS: Record<State, [title: string, hint: string]> = {
  loading: ["One moment…", ""],
  yours: ["Your turn", "Hold [Space] and speak"],
  listening: ["Listening…", "Let go when you have finished"],
  thinking: ["Thinking…", ""],
  speaking: ["Camille is speaking", "Hold [Space] to answer"],
};
/** Shows whose turn it is. The colour, the bars and the words of the big button all follow from the state. */
function status(state: State, title = SIGNS[state][0], hint = SIGNS[state][1]) {
  $("session").dataset.state = state;
  $("status").textContent = title;
  $("status-live").textContent = title;
  $("hint").replaceChildren(...hint.split(/(\[\w+\])/).map((part) => (part.startsWith("[") ? make("kbd", part.slice(1, -1)) : part)));
}
let places: PlaceName[] = [];
const listed = listPlaces().then((list) => {
  places = list;
  $("place").append(...list.map(({ name, title }) => new Option(title, name)));
}).catch(console.error); // she can do without one
/** The lesson happens where its unit does. In a free conversation the student can choose. */
function whereTo(kind?: Kind): string | undefined {
  const topic = $<HTMLSelectElement>("topic").value;
  if (kind === "story" || kind === "test") return choosePlace(places, ""); // anywhere will do
  if (kind === "talk") return choosePlace(places, $<HTMLSelectElement>("place").value, topic ? Number(topic) + 1 : undefined);
  return choosePlace(places, "", (home?.unit ?? 0) + 1, 0);
}
/** Today's place waits behind the start page. */
async function showBackdrop() {
  await listed;
  const name = whereTo();
  if (name) $("backdrop").style.setProperty("--picture", `url("/places/${name}/room.webp")`);
}

let home: Home | undefined;

async function refreshHome() {
  await loadHome().finally(() => void showBackdrop());
}
async function loadHome() {
  if (mocked) return showHome((home = (await import("./voice/mock")).MOCK_HOME));
  const response = await fetch(`/api/home?day=${today()}`);
  const data = await response.json();
  if (response.status === 401) return show("login");
  if (!response.ok) throw new Error(data.error);
  home = data as Home;
  showHome(home);
}
const showHomeError = (error: Error) => { $("error").textContent = `Could not load your progress. ${error.message ?? ""}`; };

const minutesIn = (session: Running) => (performance.now() - session.startedAt) / 60_000;

/** Saves the lesson so far. When done, the server grades it and sends back a recap. */
async function saveLesson(session: Running, done = false): Promise<Recap | null> {
  if (mocked) return done ? (await import("./voice/mock")).MOCK_RECAP : null;
  const response = await fetch("/api/lesson", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // Lets the last save finish even if the page is closing. Browsers allow this only for small requests.
    keepalive: done && session.log.transcript().length < 20_000,
    body: JSON.stringify({
      id: session.lesson, done, turns: session.log.turns, cards: session.corrections,
      minutes: minutesIn(session), cost: session.meter.totals().cost,
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data.introduced ? data : null;
}

let testing = false;
/** Subtitles start hidden on every turn, so listening comes first. */
function hideSubtitles() {
  $("french").hidden = $("english").hidden = true;
  $("english").textContent = "";
  $<HTMLButtonElement>("show-french").disabled = testing; // reading along would spoil a test
  $<HTMLButtonElement>("show-english").disabled = true;
}

function updateText() {
  if (!running) return;
  $("french").textContent = running.log.current.her.trim() || "…";
  $("transcript").textContent = running.log.transcript();
}

async function textTask(session: Running, task: "translate" | "notes", text: string): Promise<string> {
  if (mocked) return `(mock ${task})`;
  const result = await post("/api/text", { task, text });
  session.meter.addTextTask(result.inputTokens, result.outputTokens);
  return result.text;
}

async function showEnglish() {
  const session = running;
  const turn = session?.log.current;
  if (!session || !turn?.her.trim()) return;
  $<HTMLButtonElement>("show-english").disabled = true;
  $("english").hidden = false;
  $("english").textContent = "Translating…";
  const said = turn.her;
  const text = await textTask(session, "translate", said).catch((error: Error) => error.message);
  if (running !== session || session.log.current !== turn) return; // she has moved on
  $("english").textContent = text;
  // She may have still been talking when this was asked for.
  $<HTMLButtonElement>("show-english").disabled = turn.her === said;
}

function addCard({ said, better, reason }: Correction) {
  running?.corrections.push({ said, better, reason });
  $("cards").prepend(correctionCard({ said, better, reason }));
  $("corrections").scrollTop = 0;
}

/** Sends her short written notes, because old audio is dropped to keep the cost down. */
async function refreshNotes(session: Running) {
  const request = session.log.notesRequest();
  if (!request || session.notesPending) return;
  session.notesPending = true;
  try {
    const notes = await textTask(session, "notes", request.text);
    session.log.saveNotes(notes, request.upTo);
    if (running === session) session.pendingNotes = notes;
  } catch (error) {
    console.error(error); // not essential: it is tried again after the next reply
  } finally {
    session.notesPending = false;
  }
}

function replay(speed: number) {
  if (!running?.lastReply.length || holding || replyOpen || releasedAt) return;
  status("speaking", speed < 1 ? "Playing it slowly" : "Playing it again");
  running.player.replay(running.lastReply, speed).catch((error) => { console.error(error); status("yours", "Could not replay that"); });
}

async function createVoice(kind: Kind): Promise<{ voice: VoiceProvider; lesson: string }> {
  if (mocked) return { voice: new (await import("./voice/mock")).MockVoice(), lesson: "" };
  const { token, model, lesson } = await post("/api/token", {
    voice: $<HTMLSelectElement>("voice").value, accent: $<HTMLSelectElement>("accent").value, kind, day: today(),
    topic: kind === "talk" && $<HTMLSelectElement>("topic").value ? Number($<HTMLSelectElement>("topic").value) : null,
  });
  return { voice: new GeminiVoice(token, model), lesson };
}

const STORY_WAIT = 8000; // ms
/** Has a story written while she loads. A daily lesson also works without one, and then it is ready for the next. */
async function prepareStory(kind: Kind) {
  if (mocked || (kind !== "full" && kind !== "story")) return;
  const written = post("/api/story", { kind, day: today() });
  if (kind === "story") return void await written;
  await Promise.race([written.catch(console.error), new Promise((resolve) => setTimeout(resolve, STORY_WAIT))]);
}

async function start(kind: Kind) {
  const buttons = ["start", "start-short", "start-talk", "start-story", "start-test"].map((id) => $<HTMLButtonElement>(id));
  buttons.forEach((button) => { button.disabled = true; });
  const pressedAt = performance.now();
  // Created inside the tap, because browsers block audio that starts without one.
  const player = new Player();
  const mic = new Mic();
  const meter = new CostMeter();
  const log = new LessonLog();
  let voice: VoiceProvider | undefined;
  let lesson = "";
  let avatar: Running["avatar"];
  let ambience: Running["ambience"];
  holding = replyOpen = dropOldReply = false;
  checking = 0;
  newReply = true;
  releasedAt = 0;
  $("cards").replaceChildren();
  testing = kind === "test";
  $("transcript").textContent = "";
  hideSubtitles();
  $("report").textContent = "";
  $("error").textContent = $("notice").textContent = "";
  $("recap").hidden = true;
  try {
    show("session");
    status("loading", kind === "story" ? "Choosing a story…" : "Finding a seat…", "Camille is on her way");
    const talking = kind === "talk";
    $("lesson-title").textContent = talking ? "Free conversation" : kind === "story" ? "Story" : testing ? "Level test" : kind === "short" ? "Two minutes" : home ? home.units[home.unit].title : "Lesson";
    const withAvatar = $<HTMLInputElement>("use-avatar").checked;
    $("avatar").hidden = !withAvatar;
    await Promise.all([
      player.context.resume(),
      mic.open(),
      prepareStory(kind),
      import("./place").then(async (m) => {
        await listed;
        const name = whereTo(kind);
        const place = name ? await m.loadPlace(name).catch((error) => { console.error(error); return undefined; }) : undefined;
        if (place) {
          m.showPicture($("stage"), place);
          ambience = new Ambience(player.context, `${place.folder}/sound.ogg`, $<HTMLInputElement>("volume").valueAsNumber);
        }
        const mood = () => (holding ? "listening" : releasedAt ? "thinking" : "idle");
        if (withAvatar) avatar = await (await import("./avatar")).createAvatar($("avatar"), player, mood, place);
      })
        .catch((error) => { console.error(error); $("avatar").hidden = true; }), // carry on with audio only
    ]);
    // Asked for last: the token must be used within a minute, and the mic prompt can take longer.
    ({ voice, lesson } = await createVoice(kind));
    let firstAudio = true;
    // Replies download faster than they play, so wait for both to finish.
    const yourTurn = () => {
      if (holding || replyOpen || releasedAt) return;
      if (running?.goodbye) return void stop("");
      status("yours");
    };
    player.onIdle = yourTurn;
    await voice.connect({
      onAudio(pcm) {
        if (holding || dropOldReply) return;
        replyOpen = true;
        if (running) {
          if (newReply) running.lastReply = [];
          running.lastReply.push(pcm);
          running.goodbye = running.pace.wrapping;
        }
        newReply = false;
        const heardIn = player.play(pcm);
        if (firstAudio) { firstAudio = false; if (running) running.setupMs = performance.now() - pressedAt + heardIn; }
        if (releasedAt) {
          running?.latencies.push(performance.now() - releasedAt + heardIn);
          releasedAt = 0;
        }
        status("speaking");
      },
      onTranscript(who, text) {
        meter.addTranscript(text);
        log.add(who, text);
        updateText();
        if (who === "her" && !holding && !dropOldReply) player.lips.read(text);
      },
      onCorrection(correction) { if (!running?.carded) { addCard(correction); running?.avatar?.react("wrong"); } },
      onReplyEnd() {
        player.lips.finish();
        replyOpen = dropOldReply = false;
        if (running && testing && log.current.her.toLowerCase().includes("end of the test")) running.goodbye = true; // she decides when it is over
        if (!player.playing) yourTurn();
        showReport();
        if (running) {
          void refreshNotes(running);
          void saveLesson(running).catch(console.error); // tried again after the next reply
        }
      },
      onUsage(usage) { meter.report(usage); },
      onClose(reason) { if (running) stop(`Session ended: ${reason}`); },
    });
    running = { voice, player, mic, meter, log, lesson, pace: new Pace(kind), kind, corrections: [], lastReply: [], spoken: [], avatar, ambience, startedAt: performance.now(), latencies: [], frames: [], setupMs: NaN };
    countFrames(running);
    voice.sendText("[app] The student is ready. Welcome them in English and begin.");
    status("thinking", "Camille is about to speak");
  } catch (error) {
    voice?.close();
    if (lesson) void post("/api/lesson", { id: lesson, failed: true }).catch(console.error);
    mic.close();
    avatar?.close();
    ambience?.close();
    player.close();
    const failure = error as Error & { status?: number };
    const signedOut = failure.status === 401;
    show(signedOut ? "login" : "ready");
    $(signedOut ? "login-error" : "error").textContent = failure.name === "NotAllowedError"
      ? "The microphone is blocked. Allow it in the browser's site settings." : failure.message;
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
}

const openLevel = () => { if (home) showResult(home, () => void skipAhead()); };
async function skipAhead() {
  try {
    if (!mocked) await post("/api/skip", { day: today() });
    $("recap").hidden = true;
    await refreshHome();
    $("notice").textContent = "Done. Your next lesson starts from here.";
  } catch (error) {
    $("error").textContent = (error as Error).message;
  }
}

function stop(message = "Session ended.") {
  if (!running) return;
  const session = running;
  showReport();
  running = undefined;
  session.voice.close();
  session.mic.close();
  session.avatar?.close();
  session.ambience?.close();
  session.player.close();
  show("ready");
  $("notice").textContent = session.kind === "test" ? "Working out your level…" : message;
  void saveLesson(session, true)
    .then(async (recap) => {
      if (session.kind !== "test") { if (recap && !running) showRecap(recap); return; }
      await loadHome();
      if (running) return;
      if (recap?.test === "ready") return openLevel();
      $("notice").textContent = recap?.test === "failed" ? "Your level could not be worked out. Please take the test again." : "That was too short to tell your level.";
    })
    .catch((error) => { $("error").textContent = `Could not save the end of the lesson. ${error.message}`; })
    .then(refreshHome).catch(showHomeError);
}

/** Lets the bars in the button follow the student's voice, so they can see that the microphone works. */
function showLevel(pcm: Int16Array) {
  let sum = 0;
  for (const n of pcm) sum += n * n;
  const loudness = Math.sqrt(sum / (pcm.length || 1)) / 32768;
  $("talk").style.setProperty("--level", Math.min(1, Math.sqrt(loudness * 6)).toFixed(2));
}

function hold() {
  if (!running || holding) return;
  holding = true;
  releasedAt = 0;
  const { player, voice, mic, spoken, avatar, ambience } = running;
  const record = (pcm: Int16Array) => { spoken.push(pcm); voice.sendAudio(pcm); avatar?.hear(pcm); showLevel(pcm); };
  ambience?.hush(true);
  status("listening");
  if (checking) { // she has not been told the answer is over yet, so just add to it
    checking = 0;
    mic.start(record);
    return;
  }
  dropOldReply = replyOpen;
  spoken.length = 0;
  running.carded = false;
  if (running.pendingNotes) {
    voice.sendNotes(`[app] Notes on the lesson so far: ${running.pendingNotes}`);
    running.pendingNotes = undefined;
  }
  const paceNote = running.pace.noteAt(minutesIn(running));
  if (paceNote) voice.sendNotes(paceNote);
  player.stop();
  voice.startTurn();
  mic.start(record);
  running.meter.beginTurn();
  running.answerOpen = true;
}

const MIN_SAMPLES = 16000 * 0.4;
const MAX_SAMPLES = 16000 * 20;
const CHECK_TIMEOUT = 2000; // ms, after which she answers without it

/** Has a second model listen for mistakes. Returns null when there is nothing useful to say. */
async function listenCheck(session: Running, id: number): Promise<Heard | null> {
  const samples = session.spoken.reduce((sum, chunk) => sum + chunk.length, 0);
  if (samples < MIN_SAMPLES || samples > MAX_SAMPLES) return null;
  if (mocked) return { said: "(mock) un baguette", mistake: true, better: "une baguette", reason: "Baguette is feminine, so it takes une." };
  const turn = session.log.current;
  const wav = await toWav(session.spoken, 16000).arrayBuffer();
  const request = post("/api/listen", { audio: toBase64(new Int16Array(wav)) }).then((result) => {
    session.meter.addTextTask(result.inputTokens, result.outputTokens);
    // Progress is graded from this, even when it arrives too late for her to use.
    if (checks === id || turn !== session.log.current) Object.assign(turn, { said: result.said, mistake: result.mistake });
    return result as Heard;
  });
  request.catch(() => {}); // it may still fail after the timeout
  if (testing || !$<HTMLInputElement>("careful").checked) return null; // in a test, nothing may show how it went
  return Promise.race([request, new Promise<null>((resolve) => setTimeout(resolve, CHECK_TIMEOUT, null))]);
}

function notHeard() {
  running?.avatar?.react("unsure");
  releasedAt = 0;
  status("yours", "I did not catch that", "Hold [Space] and try again");
}

async function release() {
  if (!running || !holding) return;
  holding = false;
  const session = running;
  session.mic.stop();
  if (session.answerOpen) {
    session.answerOpen = false;
    session.log.beginTurn();
    newReply = true;
    hideSubtitles();
    updateText();
  }
  releasedAt = performance.now();
  session.ambience?.hush(false);
  status("thinking");
  const id = (checking = ++checks);
  const heard = await listenCheck(session, id).catch((error) => { console.error(error); return null; });
  if (running !== session || checking !== id) return; // ended, or the button was pressed again
  checking = 0;
  const card = heard && cardFor(heard);
  // After a story, good French can still be the wrong answer. She has to hear it before her face shows anything.
  if (heard?.said.trim() && (card || session.kind !== "story")) session.avatar?.react(card ? "wrong" : "right");
  if (card) {
    addCard(card);
    session.carded = true;
  }
  const note = heard && noteFor(heard);
  if (note) session.voice.sendNotes(note);
  session.voice.endTurn();
  if (heard && !heard.said.trim()) return notHeard();
  // She stays silent if she heard nothing, so do not leave the student waiting.
  setTimeout(() => { if (running === session && releasedAt && checks === id && !holding) notHeard(); }, 6000);
}

/** Counts rendered frames per second. The avatar can draw up to one picture per screen refresh. */
function countFrames(session: Running) {
  let frames = 0;
  let since = performance.now();
  const tick = (now: number) => {
    if (running !== session) return;
    frames++;
    if (now - since >= 1000) {
      session.frames.push((frames * 1000) / (now - since));
      frames = 0;
      since = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function showReport() {
  if (!running) return;
  const { meter, latencies, frames, startedAt, setupMs } = running;
  const total = meter.totals();
  const minutes = (performance.now() - startedAt) / 60_000;
  const ms = (value: number) => (Number.isFinite(value) ? `${Math.round(value)} ms` : "no data yet");
  const per10 = (cost: number) => `$${((cost / minutes) * 10).toFixed(3)}`;
  $("report").textContent = [
    `Date: ${new Date().toISOString().slice(0, 16)}${mocked ? " (MOCK, not real numbers)" : ""}`,
    `Device: ${navigator.userAgent.includes("Android") ? "Android" : "Desktop"}, avatar ${running.avatar ? "on" : "off"}, voice ${$<HTMLSelectElement>("voice").value}, accent ${$<HTMLSelectElement>("accent").value}`,
    `Session: ${minutes.toFixed(1)} min, ${total.turns} replies`,
    `Start button to first sound: ${ms(setupMs)}`,
    `Release to her voice: median ${ms(median(latencies))}, worst ${ms(Math.max(...latencies))} (${latencies.length} turns)`,
    `Page frame rate: median ${Math.round(median(frames)) || "-"} fps, lowest second ${frames.length ? Math.round(Math.min(...frames)) : "-"} fps`,
    `Cost so far: $${total.cost.toFixed(4)}, about ${per10(total.cost)} per 10 min`,
    `Without the cache discount: about ${per10(total.costWithoutCache)} per 10 min`,
    `Input tokens reported as cached: ${total.cachedTokens} of ${total.inputTokens}`,
  ].join("\n");
}

$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await post("/api/login", { passphrase: $<HTMLInputElement>("passphrase").value });
    $<HTMLInputElement>("passphrase").value = "";
    $("login-error").textContent = "";
    show("ready");
    await refreshHome().catch(showHomeError);
  } catch (error) {
    $("login-error").textContent = (error as Error).message;
  }
});
$("start").addEventListener("click", () => void start("full"));
$("start-short").addEventListener("click", () => void start("short"));
$("start-story").addEventListener("click", () => void start("story"));
$("start-test").addEventListener("click", () => void start("test"));
$("last-level").addEventListener("click", () => { openLevel(); window.scrollTo(0, 0); });
$("start-talk").addEventListener("click", () => void start("talk"));
setUpPractice(() => home, () => void refreshHome().catch(showHomeError));
const settings = $<HTMLFormElement>("settings");
const settingsStatus = (text: string) => { $("settings-status").textContent = text; };
$("open-settings").addEventListener("click", () => { settingsStatus(""); $<HTMLDialogElement>("settings-box").showModal(); });
settings.addEventListener("submit", (event) => event.preventDefault()); // Enter in the cap field: the change event saves it
settings.addEventListener("change", async () => {
  if (!settings.reportValidity()) return;
  try {
    await post("/api/settings", { cap: $<HTMLInputElement>("cap").valueAsNumber, goal: Number($<HTMLSelectElement>("goal").value) });
    await refreshHome();
    settingsStatus("Saved");
  } catch (error) {
    settingsStatus((error as Error).message);
  }
});
$("forget").addEventListener("click", () => {
  if (!confirm("Forget everything Camille remembers about you? Your progress stays.")) return;
  void post("/api/settings", { forget: true }).then(refreshHome).then(() => settingsStatus("Forgotten"), (error: Error) => settingsStatus(error.message));
});

// Choices that belong to this device rather than to the student's progress.
for (const id of ["voice", "accent", "careful", "use-avatar"]) {
  const input = $<HTMLInputElement>(id);
  const box = input.type === "checkbox";
  const saved = localStorage.getItem(id);
  if (saved !== null) { if (box) input.checked = saved === "true"; else input.value = saved; }
  input.addEventListener("change", () => localStorage.setItem(id, String(box ? input.checked : input.value)));
}
$("end").addEventListener("click", () => stop());
$("replay").addEventListener("click", () => replay(1));
$("slower").addEventListener("click", () => replay(0.7));
$("show-french").addEventListener("click", () => {
  $("french").hidden = false;
  $<HTMLButtonElement>("show-french").disabled = true;
  $<HTMLButtonElement>("show-english").disabled = false;
});
$("show-english").addEventListener("click", () => void showEnglish());
$("copy").addEventListener("click", () => void navigator.clipboard.writeText($("report").textContent ?? ""));

const volume = $<HTMLInputElement>("volume");
volume.value = localStorage.getItem("volume") ?? volume.value;
volume.addEventListener("input", () => {
  localStorage.setItem("volume", volume.value);
  if (running?.ambience) running.ambience.volume = volume.valueAsNumber;
});

const talk = $("talk");
talk.addEventListener("pointerdown", (event) => { talk.setPointerCapture(event.pointerId); hold(); });
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) talk.addEventListener(type, release);
talk.addEventListener("contextmenu", (event) => event.preventDefault());
const KEYS: Record<string, string> = { r: "replay", s: "slower", w: "show-french", e: "show-english" };
window.addEventListener("keydown", (event) => {
  if (running && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) $(KEYS[event.key.toLowerCase()] ?? "")?.click();
  if (event.code !== "Space" || !running) return;
  event.preventDefault();
  if (!event.repeat) hold();
});
window.addEventListener("keyup", (event) => {
  if (event.code !== "Space" || !running) return;
  event.preventDefault();
  release();
});
window.addEventListener("blur", release);
window.addEventListener("pagehide", () => stop());

$("restore").addEventListener("click", () => $("restore-file").click());
$("restore-file").addEventListener("change", async () => {
  const input = $<HTMLInputElement>("restore-file"), file = input.files?.[0];
  input.value = "";
  if (!file || !confirm("Replace all progress in this app with the backup? This cannot be undone.")) return;
  try {
    await post("/api/restore", await file.text().then(JSON.parse).catch(() => ({})));
    await refreshHome();
    settingsStatus("Restored");
  } catch (error) {
    settingsStatus((error as Error).message);
  }
});

// On a computer of its own, the app asks for the key here, and the start file signs in.
$("change-key").addEventListener("click", () => { $("welcome-back").hidden = false; show("welcome"); });
$("welcome-back").addEventListener("click", () => show("ready"));
$("welcome-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $<HTMLButtonElement>("welcome-form").querySelector<HTMLButtonElement>(".primary")!;
  $("welcome-error").textContent = "";
  button.disabled = true;
  try {
    await post("/api/key", { key: $<HTMLInputElement>("key").value });
    $<HTMLInputElement>("key").value = "";
    show("ready");
    await refreshHome().catch(showHomeError);
  } catch (error) {
    $("welcome-error").textContent = (error as Error).message;
  } finally {
    button.disabled = false;
  }
});

if (mocked) { show("ready"); void refreshHome(); }
else fetch("/api/session").then((r) => r.json()).then(
  (data) => {
    if (data.desktop) {
      $("key-box").hidden = false;
      $("login-form").replaceChildren(make("h1", "French tutor"), make("p", 'Close this tab and open the app with "Start French Tutor".'), $("login-error"));
    }
    const ready = data.signedIn && data.hasKey !== false;
    show(ready ? "ready" : data.signedIn ? "welcome" : "login");
    if (ready) refreshHome().catch(showHomeError);
    else void showBackdrop();
    $("login-error").textContent = data.error ?? "";
  },
  () => { show("login"); void showBackdrop(); $("login-error").textContent = "Cannot reach the server."; },
);
