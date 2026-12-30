import { createSessionCookie, hasSession, passphraseMatches } from "./auth";
import { isLearned, isMistake, validDay, type Correction, type Turn } from "./coach";
import { JUDGE, judgeTask, readLevel, testPrompt } from "./level";
import { PATH } from "./path";
import { chatPrompt, instructorPrompt, storytellerPrompt, talkPrompt } from "./prompt";
import { RESERVE, Store, type Database } from "./store";
import { writeStory, type StoryPlan } from "./story";
import { ACCENTS, MODEL, advice, VOICES, chat, checkSpeech, isTextTask, judge, mintToken, runTextTask, tell, type Accent, type ChatMessage, type Voice } from "./gemini";

interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  GEMINI_API_KEY: string;
  APP_PASSPHRASE: string;
  LOGIN_LIMIT: Limiter;
  TOKEN_LIMIT: Limiter;
  TEXT_LIMIT: Limiter;
  DB: Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const MAX_TEXT = 8000;
const MAX_AUDIO = 1_000_000; // base64 characters, about 23 seconds
const MAX_BACKUP = 25_000_000;
const MAX_LESSON = 200_000; // characters of saved transcript
/** gemini-3.5-flash-lite, USD per token */
const textCost = (use: { inputTokens: number; outputTokens: number }) => use.inputTokens * 0.3e-6 + use.outputTokens * 2.5e-6;
/** gemini-3.6-flash at its price from 2027-01-01, which is double the 2026 one */
const chatCost = (use: { inputTokens: number; outputTokens: number }) => use.inputTokens * 1.5e-6 + use.outputTokens * 7.5e-6;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

const amount = (value: unknown): value is number => typeof value === "number" && value >= 0 && value < 1000;
const isText = (value: unknown): value is string => typeof value === "string" && value.length <= 5000;

const CHAT_RESERVE = 0.03; // USD, more than one message costs
const STORY_RESERVE = 0.05; // USD, more than writing one twice costs
const CHAT_MEMORY = 20; // messages she can see
const isChat = (value: unknown): value is ChatMessage[] => Array.isArray(value) && value.length <= 200 &&
  value.every((m) => m && (m.who === "you" || m.who === "her") && typeof m.text === "string" && m.text.length <= 1000) &&
  (!value.length || value[value.length - 1].who === "you");

/** Only corrections of words in the latest message, because the model sometimes repeats an old one. */
const isAbout = (c: Correction, latest: string) => {
  const flat = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return !!c.better && c.said !== c.better && !!flat(c.said) && flat(latest).includes(flat(c.said));
};

/** Checks what the browser sends about a lesson. */
function parseLesson(body: Record<string, unknown>) {
  const { id, turns, cards, minutes, cost } = body;
  if (typeof id !== "string") return null;
  if (body.failed === true) return { id, failed: true, done: false, turns: [], cards: [], minutes: 0, cost: 0 };
  if (!Array.isArray(turns) || turns.length > 300 || !Array.isArray(cards) || cards.length > 300 || !amount(minutes) || !amount(cost)) return null;
  if (!turns.every((t) => t && isText(t.you) && isText(t.her) && (t.said === undefined || isText(t.said)))) return null;
  if (!cards.every((c) => c && isText(c.said) && isText(c.better) && isText(c.reason))) return null;
  return { id, failed: false, done: body.done === true, turns: turns as Turn[], cards: cards as Correction[], minutes, cost };
}

/** Updates her short memory of the student. Not essential, so a failure does not spoil the lesson. */
async function remember(store: Store, lesson: string, turns: Turn[], env: Env, fetcher: typeof fetch) {
  try {
    const { memory } = await store.settings();
    const transcript = turns.map((t) => `You: ${t.said ?? t.you}\nCamille: ${t.her}`).join("\n").slice(-12_000);
    const result = await runTextTask(env.GEMINI_API_KEY, "memory", `Notes: ${memory || "none"}\n\nTranscript:\n${transcript}`, fetcher);
    await store.set({ memory: /^none\.?$/i.test(result.text) ? "" : result.text.slice(0, 1000) });
    await store.addCost(lesson, textCost(result));
  } catch (error) {
    console.error(error);
  }
}

/** Works out the level from what was said in a test. Tries twice, because the test cannot be marked later. */
async function mark(store: Store, lesson: string, test: { variant: number; day: string }, turns: Turn[], env: Env, fetcher: typeof fetch) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { raw, ...usage } = await judge(env.GEMINI_API_KEY, JUDGE, judgeTask(test.variant, turns), fetcher);
      await store.addCost(lesson, chatCost(usage));
      const level = readLevel(raw);
      if (level) await store.keepLevel(level, test.day);
      return level ? "ready" : "short";
    } catch (error) {
      console.error(error);
    }
  }
  return "failed";
}

export async function handle(request: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  if ((env.APP_PASSPHRASE ?? "").length < 20) {
    return json({ error: "APP_PASSPHRASE is missing or shorter than 20 characters." }, 500);
  }

  if (url.pathname === "/api/session" && request.method === "GET") {
    return json({ signedIn: await hasSession(request, env.APP_PASSPHRASE) });
  }
  if (url.pathname === "/api/home" && request.method === "GET") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    const day = url.searchParams.get("day");
    if (!validDay(day)) return json({ error: "Check your device's date." }, 400);
    return json(await (await Store.open(env.DB)).home(day));
  }
  if (url.pathname === "/api/backup" && request.method === "GET") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    return json(await (await Store.open(env.DB)).backup(), 200, { "Content-Disposition": 'attachment; filename="french-tutor-backup.json"' });
  }
  // Some avatars may not be redistributed, so only the owner can download them.
  if (url.pathname.startsWith("/avatars/")) {
    return (await hasSession(request, env.APP_PASSPHRASE)) ? env.ASSETS.fetch(request) : json({ error: "Sign in first." }, 401);
  }
  if (request.method !== "POST") return json({ error: "Not found" }, 404);
  if (request.headers.get("Origin") !== url.origin) return json({ error: "Wrong origin" }, 403);

  if (url.pathname === "/api/login") {
    const ip = request.headers.get("CF-Connecting-IP") ?? "local";
    if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) {
      return json({ error: "Too many attempts. Wait a minute." }, 429);
    }
    const { passphrase } = await readBody(request);
    if (typeof passphrase !== "string" || !(await passphraseMatches(passphrase.trim(), env.APP_PASSPHRASE))) {
      return json({ error: "Wrong passphrase." }, 401);
    }
    return json({ signedIn: true }, 200, { "Set-Cookie": await createSessionCookie(env.APP_PASSPHRASE) });
  }

  if (url.pathname === "/api/token") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    if (!env.GEMINI_API_KEY) return json({ error: "GEMINI_API_KEY is not set on the server." }, 500);
    const { voice = "Kore", accent = "fr-FR", kind = "full", day, topic = null } = await readBody(request);
    if (!VOICES.includes(voice as Voice) || !ACCENTS.includes(accent as Accent)) {
      return json({ error: "Unknown voice or accent." }, 400);
    }
    if ((kind !== "full" && kind !== "short" && kind !== "talk" && kind !== "story" && kind !== "test") || (topic !== null && !(Number.isInteger(topic) && PATH[topic as number]))) return json({ error: "Unknown lesson type." }, 400);
    if (!validDay(day)) return json({ error: "Check your device's date." }, 400);
    if (!(await env.TOKEN_LIMIT.limit({ key: "owner" })).success) {
      return json({ error: "Too many sessions started. Wait a minute." }, 429);
    }
    const store = await Store.open(env.DB);
    await store.finishLeftovers();
    const [settings, spent, next] = await Promise.all([store.settings(), store.spent(day),
      kind === "full" || kind === "story" ? store.nextStory(kind) : null]);
    if (kind === "story" && !next) return json({ error: "The story is not ready. Try again." }, 409);
    const plan = kind === "story" ? { kind, story: next!.story, learned: next!.learned } satisfies StoryPlan
      : kind === "test" ? await store.test()
      : kind === "talk" ? await store.talk(topic as number | null, day) : await store.plan(kind, day);
    if (plan.kind === "full" && next) Object.assign(plan, { story: next.story, bonus: [] }); // it takes the time of the extra phrases
    if (spent + RESERVE[kind] > settings.cap) {
      const shortFits = kind !== "short" && spent + RESERVE.short <= settings.cap;
      return json({
        error: `This month's spending is $${spent.toFixed(2)} of your $${settings.cap.toFixed(2)} cap, so a new lesson could go over it. ` +
          (shortFits ? "A 2-minute lesson still fits." : "It resets on the 1st, or you can change the cap in Settings."),
      }, 402);
    }
    const lesson = await store.start(plan, day); // counts towards the cap from here on
    if (next) await store.tellStory(next.id, lesson);
    try {
      const token = await mintToken(
        env.GEMINI_API_KEY, voice as Voice, accent as Accent,
        plan.kind === "talk" ? talkPrompt(plan, settings.memory) : plan.kind === "story" ? storytellerPrompt(plan, settings.memory)
          : plan.kind === "test" ? testPrompt(plan)
          : instructorPrompt(plan, settings.memory), fetcher, undefined, plan.kind !== "test");
      return json({ token, model: MODEL, lesson });
    } catch (error) {
      await store.discard(lesson);
      console.error(error);
      return json({ error: advice(error) ?? "Google refused to start a session. Try again in a minute." }, 502);
    }
  }

  // Writes the story for a lesson while the browser is still loading Camille.
  if (url.pathname === "/api/story") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    if (!env.GEMINI_API_KEY) return json({ error: "GEMINI_API_KEY is not set on the server." }, 500);
    const { day, kind } = await readBody(request);
    if (!validDay(day) || (kind !== "full" && kind !== "story")) return json({ error: "Unknown story." }, 400);
    const store = await Store.open(env.DB);
    const wanted = await store.storyRequest(kind, day);
    if (!wanted && kind === "story") return json({ error: "Stories open after a few more phrases." }, 400);
    if (!wanted || wanted === "ready") return json({ ready: !!wanted });
    const [settings, spent] = await Promise.all([store.settings(), store.spent(day)]);
    if (spent + STORY_RESERVE + RESERVE[kind] > settings.cap) {
      return json({ error: `You are too close to your $${settings.cap.toFixed(2)} cap for this month. You can change it in Settings.` }, 402);
    }
    if (!(await env.TEXT_LIMIT.limit({ key: "owner" })).success) return json({ error: "Too many requests. Wait a minute." }, 429);
    try {
      const { story, cost } = await writeStory(wanted, async (system, task) => {
        const { raw, ...usage } = await tell(env.GEMINI_API_KEY, system, task, fetcher);
        return { raw, cost: chatCost(usage) };
      });
      await store.keepStory(kind, story, cost);
      return json({ ready: true });
    } catch (error) {
      console.error(error);
      return json({ error: advice(error) ?? "Camille could not think of a story. Try again." }, 502);
    }
  }

  if (url.pathname === "/api/lesson") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    if (Number(request.headers.get("Content-Length")) > MAX_LESSON) return json({ error: "Too long." }, 413);
    const lesson = parseLesson(await readBody(request));
    if (!lesson) return json({ error: "That lesson could not be read." }, 400);
    const store = await Store.open(env.DB);
    if (lesson.failed) {
      await store.discard(lesson.id);
      return json({});
    }
    await store.save(lesson.id, lesson);
    const result = lesson.done ? await store.finish(lesson.id) : null;
    if (!result) return json({});
    const { turns, kind, variant, day, ...recap } = result;
    if (kind === "test") return json({ ...recap, test: result.answers < 2 ? "short" : await mark(store, lesson.id, { variant, day }, turns, env, fetcher) });
    if (recap.counted) await remember(store, lesson.id, turns, env, fetcher);
    return json(recap);
  }

  if (url.pathname === "/api/restore") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    if (Number(request.headers.get("Content-Length")) > MAX_BACKUP) return json({ error: "That file is too large." }, 413);
    const restored = await (await Store.open(env.DB)).restore(await readBody(request));
    return restored ? json({}) : json({ error: "That is not a backup of this app. Nothing was changed." }, 400);
  }

  if (url.pathname === "/api/skip") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    const { day } = await readBody(request);
    if (!validDay(day)) return json({ error: "Check your device's date." }, 400);
    return (await (await Store.open(env.DB)).skip(day)) ? json({}) : json({ error: "You are that far already." }, 409);
  }

  if (url.pathname === "/api/typing") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    const { day, answers } = await readBody(request);
    if (!validDay(day) || !Number.isInteger(answers) || !((answers as number) > 0 && (answers as number) <= 50)) {
      return json({ error: "That practice could not be saved." }, 400);
    }
    await (await Store.open(env.DB)).practice("typing", day, answers as number);
    return json({});
  }

  if (url.pathname === "/api/chat") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    if (!env.GEMINI_API_KEY) return json({ error: "GEMINI_API_KEY is not set on the server." }, 500);
    const { day, id, messages } = await readBody(request);
    if (!validDay(day) || (id !== undefined && typeof id !== "string") || !isChat(messages)) {
      return json({ error: "That message could not be read. Is it too long?" }, 400);
    }
    if (!(await env.TEXT_LIMIT.limit({ key: "owner" })).success) return json({ error: "Too many messages. Wait a minute." }, 429);
    const store = await Store.open(env.DB);
    const [settings, spent, known] = await Promise.all([store.settings(), store.spent(day), store.known()]);
    if (spent + CHAT_RESERVE > settings.cap) {
      return json({ error: `You have reached your $${settings.cap.toFixed(2)} cap for this month. You can change it in Settings.` }, 402);
    }
    try {
      const phrases = known.filter((k) => !isMistake(k));
      const prompt = chatPrompt(phrases, phrases.filter(isLearned).length, settings.memory);
      const answer = await chat(env.GEMINI_API_KEY, prompt, messages.slice(-CHAT_MEMORY), fetcher);
      // Nothing can be wrong with the student's French before they have written anything.
      const corrections = messages.length ? answer.corrections.filter((c) => isAbout(c, messages[messages.length - 1].text)).slice(0, 2) : [];
      const lesson = id ?? await store.practice("chat", day);
      const answers = messages.filter((m) => m.who === "you").length;
      if (!(await store.saveChat(lesson, answers, chatCost(answer), corrections, day))) return json({ error: "That chat was not found." }, 404);
      return json({ id: lesson, reply: answer.reply, english: answer.english, corrections });
    } catch (error) {
      console.error(error);
      return json({ error: advice(error) ?? "Camille could not answer. Try again." }, 502);
    }
  }

  if (url.pathname === "/api/settings") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    const { cap, goal, forget } = await readBody(request);
    if (forget === true) {
      await (await Store.open(env.DB)).set({ memory: "" });
      return json({});
    }
    if (typeof cap !== "number" || !(cap >= 0 && cap <= 200) || !Number.isInteger(goal) || !((goal as number) >= 1 && (goal as number) <= 7)) {
      return json({ error: "The cap must be $0 to $200, and the goal 1 to 7 days." }, 400);
    }
    await (await Store.open(env.DB)).set({ cap, goal: goal as number });
    return json({});
  }

  if (url.pathname === "/api/text") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    if (!env.GEMINI_API_KEY) return json({ error: "GEMINI_API_KEY is not set on the server." }, 500);
    const { task, text } = await readBody(request);
    if (!isTextTask(task) || task === "memory" || typeof text !== "string" || !text.trim() || text.length > MAX_TEXT) {
      return json({ error: "Unknown task, or text missing or too long." }, 400);
    }
    if (!(await env.TEXT_LIMIT.limit({ key: "owner" })).success) return json({ error: "Too many requests. Wait a minute." }, 429);
    try {
      return json(await runTextTask(env.GEMINI_API_KEY, task, text, fetcher));
    } catch (error) {
      console.error(error);
      return json({ error: "Google could not process that text." }, 502);
    }
  }

  if (url.pathname === "/api/listen") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    if (!env.GEMINI_API_KEY) return json({ error: "GEMINI_API_KEY is not set on the server." }, 500);
    if (Number(request.headers.get("Content-Length")) > MAX_AUDIO + MAX_TEXT) return json({ error: "Too long." }, 413);
    const { audio } = await readBody(request);
    if (typeof audio !== "string" || !audio || audio.length > MAX_AUDIO) {
      return json({ error: "Audio missing or too long." }, 400);
    }
    if (!(await env.TEXT_LIMIT.limit({ key: "owner" })).success) return json({ error: "Too many requests. Wait a minute." }, 429);
    try {
      return json(await checkSpeech(env.GEMINI_API_KEY, audio, fetcher));
    } catch (error) {
      console.error(error);
      return json({ error: "Google could not check that recording." }, 502);
    }
  }
  return json({ error: "Not found" }, 404);
}

export default { fetch: (request: Request, env: Env) => handle(request, env) };
