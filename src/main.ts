import "./style.css";
import { Mic } from "./audio/mic";
import { Player } from "./audio/player";
import { CostMeter, median } from "./cost";
import { LessonLog } from "./lesson";
import { toWav } from "./audio/wav";
import { cardFor, noteFor, type Heard } from "./listen";
import { GeminiVoice, toBase64 } from "./voice/gemini";
import type { Correction, VoiceProvider } from "./voice/types";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const mocked = import.meta.env.DEV && new URLSearchParams(location.search).has("mock");

interface Running {
  voice: VoiceProvider;
  player: Player;
  mic: Mic;
  meter: CostMeter;
  log: LessonLog;
  lastReply: Int16Array[]; // her latest turn, kept for replay
  avatar?: { close(): void };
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

const status = (text: string) => { $("status").textContent = text; };

async function post(path: string, body: unknown) {
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? `Server error ${response.status}`), { status: response.status });
  return data;
}

function show(view: "login" | "ready" | "session") {
  for (const id of ["login", "ready", "session"]) $(id).hidden = id !== view;
}

/** Subtitles start hidden on every turn, so listening comes first. */
function hideSubtitles() {
  $("french").hidden = $("english").hidden = true;
  $("english").textContent = "";
  $<HTMLButtonElement>("show-french").disabled = false;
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
  const card = document.createElement("li");
  for (const [label, text, french] of [["You said", said, true], ["Better", better, true], ["Why", reason, false]] as const) {
    if (!text) continue;
    const line = document.createElement("p");
    const name = document.createElement("span");
    const value = document.createElement("span");
    name.textContent = `${label}: `;
    name.className = "label";
    value.textContent = text;
    if (french) value.lang = "fr";
    if (label === "Better") value.className = "better";
    line.append(name, value);
    card.append(line);
  }
  $("cards").prepend(card);
  $("cards-heading").hidden = false;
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
  status(speed < 1 ? "Playing it slowly…" : "Playing it again…");
  running.player.replay(running.lastReply, speed).catch((error) => { console.error(error); status("Could not replay that."); });
}

async function createVoice(): Promise<VoiceProvider> {
  if (mocked) return new (await import("./voice/mock")).MockVoice();
  const { token, model } = await post("/api/token", {
    voice: $<HTMLSelectElement>("voice").value, accent: $<HTMLSelectElement>("accent").value,
  });
  return new GeminiVoice(token, model);
}

async function start() {
  const button = $<HTMLButtonElement>("start");
  button.disabled = true;
  const pressedAt = performance.now();
  // Created inside the tap, because browsers block audio that starts without one.
  const player = new Player();
  const mic = new Mic();
  const meter = new CostMeter();
  const log = new LessonLog();
  let voice: VoiceProvider | undefined;
  let avatar: Running["avatar"];
  holding = replyOpen = dropOldReply = false;
  checking = 0;
  newReply = true;
  releasedAt = 0;
  $("cards").replaceChildren();
  $("cards-heading").hidden = true;
  $("transcript").textContent = "";
  hideSubtitles();
  $("report").textContent = "";
  $("error").textContent = "";
  try {
    show("session");
    status("Loading…");
    const withAvatar = $<HTMLInputElement>("use-avatar").checked;
    $("avatar").hidden = !withAvatar;
    await Promise.all([
      player.context.resume(),
      mic.open(),
      withAvatar && import("./avatar").then(async (m) => { avatar = await m.createAvatar($("avatar"), player); })
        .catch((error) => { console.error(error); $("avatar").hidden = true; }), // carry on with audio only
    ]);
    // Asked for last: the token must be used within a minute, and the mic prompt can take longer.
    voice = await createVoice();
    let firstAudio = true;
    // Replies download faster than they play, so wait for both to finish.
    const yourTurn = () => { if (!holding && !replyOpen && !releasedAt) status("Your turn. Hold the button and speak."); };
    player.onIdle = yourTurn;
    await voice.connect({
      onAudio(pcm) {
        if (holding || dropOldReply) return;
        replyOpen = true;
        if (running) {
          if (newReply) running.lastReply = [];
          running.lastReply.push(pcm);
        }
        newReply = false;
        const heardIn = player.play(pcm);
        if (firstAudio) { firstAudio = false; if (running) running.setupMs = performance.now() - pressedAt + heardIn; }
        if (releasedAt) {
          running?.latencies.push(performance.now() - releasedAt + heardIn);
          releasedAt = 0;
        }
        status("Camille is speaking. Hold the button to answer.");
      },
      onTranscript(who, text) { meter.addTranscript(text); log.add(who, text); updateText(); },
      onCorrection(correction) { if (!running?.carded) addCard(correction); },
      onReplyEnd() {
        replyOpen = dropOldReply = false;
        if (!player.playing) yourTurn();
        showReport();
        if (running) void refreshNotes(running);
      },
      onUsage(usage) { meter.report(usage); },
      onClose(reason) { if (running) stop(`Session ended: ${reason}`); },
    });
    running = { voice, player, mic, meter, log, lastReply: [], spoken: [], avatar, startedAt: performance.now(), latencies: [], frames: [], setupMs: NaN };
    countFrames(running);
    voice.sendText("[app] The student is ready. Welcome them in English and start the lesson.");
    status("Camille is about to speak…");
  } catch (error) {
    voice?.close();
    mic.close();
    avatar?.close();
    player.close();
    const failure = error as Error & { status?: number };
    const signedOut = failure.status === 401;
    show(signedOut ? "login" : "ready");
    $(signedOut ? "login-error" : "error").textContent = failure.name === "NotAllowedError"
      ? "The microphone is blocked. Allow it in the browser's site settings." : failure.message;
  } finally {
    button.disabled = false;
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
  session.player.close();
  $("talk").classList.remove("held");
  show("ready");
  $("error").textContent = message;
}

function hold() {
  if (!running || holding) return;
  holding = true;
  releasedAt = 0;
  const { player, voice, mic, spoken } = running;
  const record = (pcm: Int16Array) => { spoken.push(pcm); voice.sendAudio(pcm); };
  $("talk").classList.add("held");
  status("Listening. Release when you have finished.");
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
async function listenCheck(session: Running): Promise<Heard | null> {
  const samples = session.spoken.reduce((sum, chunk) => sum + chunk.length, 0);
  if (!$<HTMLInputElement>("careful").checked || samples < MIN_SAMPLES || samples > MAX_SAMPLES) return null;
  if (mocked) return { said: "(mock) un baguette", mistake: true, better: "une baguette", reason: "Baguette is feminine, so it takes une." };
  const wav = await toWav(session.spoken, 16000).arrayBuffer();
  const request = post("/api/listen", { audio: toBase64(new Int16Array(wav)) }).then((result) => {
    session.meter.addTextTask(result.inputTokens, result.outputTokens);
    return result as Heard;
  });
  request.catch(() => {}); // it may still fail after the timeout
  return Promise.race([request, new Promise<null>((resolve) => setTimeout(resolve, CHECK_TIMEOUT, null))]);
}

function notHeard() {
  releasedAt = 0;
  status("I did not catch that. Hold the button and try again.");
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
  $("talk").classList.remove("held");
  status("Thinking…");
  const id = (checking = ++checks);
  const heard = await listenCheck(session).catch((error) => { console.error(error); return null; });
  if (running !== session || checking !== id) return; // ended, or the button was pressed again
  checking = 0;
  const card = heard && cardFor(heard);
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

/** Counts rendered frames per second. The avatar itself is limited to 30. */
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
  } catch (error) {
    $("login-error").textContent = (error as Error).message;
  }
});
$("start").addEventListener("click", () => void start());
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

const talk = $("talk");
talk.addEventListener("pointerdown", (event) => { talk.setPointerCapture(event.pointerId); hold(); });
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) talk.addEventListener(type, release);
talk.addEventListener("contextmenu", (event) => event.preventDefault());
window.addEventListener("keydown", (event) => {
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

if (mocked) show("ready");
else fetch("/api/session").then((r) => r.json()).then(
  (data) => { show(data.signedIn ? "ready" : "login"); $("login-error").textContent = data.error ?? ""; },
  () => { show("login"); $("login-error").textContent = "Cannot reach the server."; },
);
