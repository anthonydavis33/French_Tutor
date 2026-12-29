import "./style.css";
import { Mic } from "./audio/mic";
import { Player } from "./audio/player";
import { CostMeter, median } from "./cost";
import { GeminiVoice } from "./voice/gemini";
import type { VoiceProvider } from "./voice/types";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const mocked = import.meta.env.DEV && new URLSearchParams(location.search).has("mock");

interface Running {
  voice: VoiceProvider;
  player: Player;
  mic: Mic;
  meter: CostMeter;
  avatar?: { close(): void };
  startedAt: number;
  latencies: number[];
  frames: number[];
  setupMs: number;
}
let running: Running | undefined;
let holding = false;
let releasedAt = 0;       // set on release, cleared when her reply is first heard
let replyOpen = false;    // she is still sending a reply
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

function addTranscript(who: "you" | "her", text: string) {
  const log = $("log");
  let line = log.lastElementChild as HTMLElement | null;
  if (line?.dataset.who !== who) {
    line = document.createElement("p");
    line.dataset.who = who;
    log.append(line);
  }
  line.textContent += text;
  log.scrollTop = log.scrollHeight;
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
  let voice: VoiceProvider | undefined;
  let avatar: Running["avatar"];
  holding = replyOpen = dropOldReply = false;
  releasedAt = 0;
  $("log").replaceChildren();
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
        const heardIn = player.play(pcm);
        if (firstAudio) { firstAudio = false; if (running) running.setupMs = performance.now() - pressedAt + heardIn; }
        if (releasedAt) {
          running?.latencies.push(performance.now() - releasedAt + heardIn);
          releasedAt = 0;
        }
        status("Camille is speaking. Hold the button to answer.");
      },
      onTranscript(who, text) { meter.addTranscript(text); addTranscript(who, text); },
      onReplyEnd() {
        replyOpen = dropOldReply = false;
        if (!player.playing) yourTurn();
        showReport();
      },
      onUsage(usage) { meter.report(usage); },
      onClose(reason) { if (running) stop(`Session ended: ${reason}`); },
    });
    running = { voice, player, mic, meter, avatar, startedAt: performance.now(), latencies: [], frames: [], setupMs: NaN };
    countFrames(running);
    voice.sendText("The session is starting.");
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
  dropOldReply = replyOpen;
  releasedAt = 0;
  const { player, voice, mic } = running;
  player.stop();
  voice.startTurn();
  mic.start((pcm) => voice.sendAudio(pcm));
  $("talk").classList.add("held");
  status("Listening. Release when you have finished.");
}

function release() {
  if (!running || !holding) return;
  holding = false;
  running.mic.stop();
  running.meter.beginTurn();
  running.voice.endTurn();
  releasedAt = performance.now();
  $("talk").classList.remove("held");
  status("Thinking…");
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
