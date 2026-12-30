import { describe, expect, it, vi } from "vitest";
import { createSessionCookie, hasSession } from "../worker/auth";
import { handle, type Env } from "../worker/index";
import type { Home } from "../worker/store";
import { testDatabase } from "./database";

const ORIGIN = "https://tutor.example";
const PASS = "test-passphrase-long-enough";
const limiter = (success = true) => ({ limit: vi.fn(async () => ({ success })) });
const env = (extra: Partial<Env> = {}): Env => ({
  GEMINI_API_KEY: "secret-key", APP_PASSPHRASE: PASS, LOGIN_LIMIT: limiter(), TOKEN_LIMIT: limiter(), TEXT_LIMIT: limiter(),
  DB: testDatabase(),
  ASSETS: { fetch: vi.fn(async () => new Response("glb")) }, ...extra,
});
const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Request(ORIGIN + path, { method: "POST", body: JSON.stringify(body), headers: { Origin: ORIGIN, ...headers } });
const signedIn = async () => ({ Cookie: (await createSessionCookie(PASS)).split(";")[0] });
const google = (response = Response.json({ name: "auth_tokens/abc" })) => vi.fn<typeof fetch>(async () => response);

describe("login", () => {
  it("sets a protected cookie that then counts as signed in", async () => {
    const response = await handle(post("/api/login", { passphrase: PASS }), env());
    const cookie = response.headers.get("Set-Cookie")!;
    expect(response.status).toBe(200);
    for (const flag of ["HttpOnly", "Secure", "SameSite=Strict"]) expect(cookie).toContain(flag);
    const check = new Request(`${ORIGIN}/api/session`, { headers: { Cookie: cookie.split(";")[0] } });
    expect(await (await handle(check, env())).json()).toEqual({ signedIn: true });
  });
  it.each(["wrong", "", 42, undefined])("rejects passphrase %s", async (passphrase) => {
    const response = await handle(post("/api/login", { passphrase }), env());
    expect(response.status).toBe(401);
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });
  it("limits attempts, even with the right passphrase", async () => {
    expect((await handle(post("/api/login", { passphrase: PASS }), env({ LOGIN_LIMIT: limiter(false) }))).status).toBe(429);
  });
  it("refuses to run with a short passphrase", async () => {
    expect((await handle(post("/api/login", { passphrase: "" }), env({ APP_PASSPHRASE: "" }))).status).toBe(500);
  });
});

describe("session cookie", () => {
  const request = (cookie: string) => new Request(ORIGIN, { headers: { Cookie: cookie } });
  it("expires, and stops working when the passphrase changes", async () => {
    const cookie = (await createSessionCookie(PASS, 0)).split(";")[0];
    expect(await hasSession(request(cookie), PASS, 1000)).toBe(true);
    expect(await hasSession(request(cookie), PASS, 181 * 86_400_000)).toBe(false);
    expect(await hasSession(request(cookie), "another-passphrase-entirely", 1000)).toBe(false);
  });
  it("rejects an edited expiry", async () => {
    const cookie = (await createSessionCookie(PASS, 0)).split(";")[0];
    expect(await hasSession(request(cookie.replace(/=\d+/, "=99999999999999")), PASS, 1000)).toBe(false);
  });
});

describe("avatar files", () => {
  const get = (headers = {}) => new Request(`${ORIGIN}/avatars/avaturn.local.glb`, { headers });
  it("are only served after signing in", async () => {
    const refused = env();
    expect((await handle(get(), refused)).status).toBe(401);
    expect(refused.ASSETS.fetch).not.toHaveBeenCalled();
    expect(await (await handle(get(await signedIn()), env())).text()).toBe("glb");
  });
});

const TODAY = { day: new Date().toISOString().slice(0, 10) };

describe("token endpoint", () => {
  it("refuses strangers without calling Google", async () => {
    const fetcher = google();
    expect((await handle(post("/api/token"), env(), fetcher)).status).toBe(401);
    expect((await handle(post("/api/token", {}, { Cookie: "session=99999999999999." + "0".repeat(64) }), env(), fetcher)).status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("refuses other origins, GET, bad options and too many requests without calling Google", async () => {
    const fetcher = google();
    const cookie = await signedIn();
    expect((await handle(post("/api/token", {}, { ...cookie, Origin: "https://evil.example" }), env(), fetcher)).status).toBe(403);
    expect((await handle(new Request(`${ORIGIN}/api/token`, { headers: cookie }), env(), fetcher)).status).toBe(404);
    expect((await handle(post("/api/token", { ...TODAY, voice: "Nope" }, cookie), env(), fetcher)).status).toBe(400);
    expect((await handle(post("/api/token", { kind: "full", day: "2020-01-01" }, cookie), env(), fetcher)).status).toBe(400);
    expect((await handle(post("/api/token", { ...TODAY, kind: "endless" }, cookie), env(), fetcher)).status).toBe(400);
    expect((await handle(post("/api/token", TODAY, cookie), env({ TOKEN_LIMIT: limiter(false) }), fetcher)).status).toBe(429);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("mints a single-use, short-lived token with the setup locked in", async () => {
    const fetcher = google();
    const response = await handle(post("/api/token", { ...TODAY, accent: "auto" }, await signedIn()), env(), fetcher);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ token: "auth_tokens/abc", model: "gemini-live-1", lesson: expect.any(String) });
    expect(text).not.toContain("secret-key");
    const sent = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(sent.uses).toBe(1);
    expect(Date.parse(sent.expireTime) - Date.now()).toBeLessThanOrEqual(15 * 60_000);
    expect(sent.fieldMask).toBeUndefined(); // no mask means every field is locked
    expect(sent.bidiGenerateContentSetup.realtimeInputConfig.automaticActivityDetection.disabled).toBe(true);
    expect(sent.bidiGenerateContentSetup.contextWindowCompression.triggerTokens).toBe("6000");
    expect(sent.bidiGenerateContentSetup.tools[0].functionDeclarations[0].name).toBe("show_correction");
    expect(sent.bidiGenerateContentSetup.generationConfig.speechConfig.languageCode).toBeUndefined();
  });
  it("hides Google's error details from the browser", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await handle(post("/api/token", TODAY, await signedIn()), env(), google(new Response("private detail", { status: 403 })));
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("private detail");
    log.mockRestore();
  });
});

describe("text endpoint", () => {
  const reply = () => google(Response.json({
    candidates: [{ content: { parts: [{ text: " A coffee, please. " }] } }],
    usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 5, thoughtsTokenCount: 2 },
  }));
  it("translates and reports what it used", async () => {
    const response = await handle(post("/api/text", { task: "translate", text: "Un café" }, await signedIn()), env(), reply());
    expect(await response.json()).toEqual({ text: "A coffee, please.", inputTokens: 40, outputTokens: 7 });
  });
  it("refuses strangers, unknown tasks, long text and too many requests without calling Google", async () => {
    const fetcher = reply();
    const cookie = await signedIn();
    const status = async (body: unknown, headers = cookie as Record<string, string>, e = env()) =>
      (await handle(post("/api/text", body, headers), e, fetcher)).status;
    expect(await status({ task: "translate", text: "x" }, {})).toBe(401);
    expect(await status({ task: "toString", text: "x" })).toBe(400);
    expect(await status({ task: "notes", text: "x".repeat(8001) })).toBe(400);
    expect(await status({ task: "notes", text: "x" }, cookie, env({ TEXT_LIMIT: limiter(false) }))).toBe(429);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("listening check", () => {
  const verdict = { said: "une café", mistake: true, better: "un café", reason: "Masculine." };
  const reply = () => google(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(verdict) }] } }] }));
  it("returns what was heard", async () => {
    const response = await handle(post("/api/listen", { audio: "UklGRg==" }, await signedIn()), env(), reply());
    expect(await response.json()).toMatchObject(verdict);
  });
  it("refuses strangers, bad audio and too many requests without calling Google", async () => {
    const fetcher = reply();
    const cookie = await signedIn();
    const status = async (body: unknown, headers = cookie as Record<string, string>, e = env()) =>
      (await handle(post("/api/listen", body, headers), e, fetcher)).status;
    expect(await status({ audio: "UklGRg==" }, {})).toBe(401);
    expect(await status({})).toBe(400);
    expect(await status({ audio: "x".repeat(1_000_001) })).toBe(400);
    expect(await status({ audio: "UklGRg==" }, cookie, env({ TEXT_LIMIT: limiter(false) }))).toBe(429);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("lessons and the spending cap", () => {
  const turns = [
    { you: "", her: "Hello is Bonjour. Repeat after me." },
    { you: "Bonjour", said: "Bonjour", mistake: false, her: "Great. How do you say thank you?" },
    { you: "Merci", said: "Merci", mistake: false, her: "Yes! Please is: S'il vous plaît." },
    { you: "un baguette", said: "un baguette", mistake: true, her: "Une baguette." },
  ];
  const cards = [{ said: "un baguette", better: "une baguette", reason: "Feminine." }];

  /** One signed-in student with their own database. Google mints tokens and writes a memory note. */
  async function student() {
    const e = env();
    const cookie = await signedIn();
    const fetcher = vi.fn<typeof fetch>(async (url) => String(url).includes("auth_tokens")
      ? Response.json({ name: "auth_tokens/abc" })
      : Response.json({ candidates: [{ content: { parts: [{ text: "Likes baguettes." }] } }] }));
    const send = (path: string, body: object) => handle(post(path, body, cookie), e, fetcher);
    const start = async (kind = "full") => {
      const response = await send("/api/token", { ...TODAY, kind });
      return { status: response.status, ...(await response.json() as { lesson: string; error?: string }) };
    };
    const save = async (id: string, extra: object = {}) =>
      (await send("/api/lesson", { id, turns, cards, minutes: 5, cost: 0.2, ...extra })).json();
    const home = async () => (await handle(new Request(`${ORIGIN}/api/home?day=${TODAY.day}`, { headers: cookie }), e)).json() as Promise<Home>;
    return { e, send, start, save, home, fetcher };
  }

  it("saves a lesson, grades it once and shows it on the home screen", async () => {
    const { start, save, home, fetcher } = await student();
    expect(await home()).toMatchObject({ started: false, spent: 0, unit: 0, fresh: ["Bonjour !", "Merci !", "S'il vous plaît."] });
    const { lesson } = await start();
    expect(await save(lesson)).toEqual({});
    expect(await save(lesson, { done: true })).toMatchObject({ introduced: ["Bonjour !", "Merci !"], counted: true });
    expect(await save(lesson, { done: true })).toEqual({});
    const after = await home();
    expect(after).toMatchObject({ started: true, memory: "Likes baguettes." });
    expect(after.week.filter((d) => d.done)).toHaveLength(1);
    expect(after.units[0].phrases.map((p) => p.state)).toEqual(["learning", "learning", "new", "new", "new"]);
    expect(after.spent).toBeCloseTo(0.2);

    await start(); // the next lesson knows what happened
    const sent = JSON.parse(fetcher.mock.calls.at(-1)![1]!.body as string);
    const prompt = sent.bidiGenerateContentSetup.systemInstruction.parts[0].text;
    expect(prompt).toContain("Likes baguettes.");
    expect(prompt).toContain("WARM-UP");
  });

  it("refuses a lesson that could pass the cap, without calling Google, but allows a short one that fits", async () => {
    const { send, start, save, fetcher } = await student();
    await send("/api/settings", { cap: 1, goal: 4 });
    const { lesson } = await start();
    await save(lesson, { done: true, cost: 0.6 });
    const calls = fetcher.mock.calls.length;
    const refused = await start();
    expect(refused.status).toBe(402);
    expect(refused.error).toContain("$0.60 of your $1.00 cap");
    expect(refused.error).toContain("2-minute lesson still fits");
    expect(fetcher.mock.calls).toHaveLength(calls);
    expect((await start("short")).status).toBe(200);
  });

  it("counts a crashed lesson: what was set aside, or the last saved cost", async () => {
    const { start, save, home } = await student();
    await start();
    expect((await home()).spent).toBeCloseTo(0.9);
    const { lesson } = await start(); // finishes the first one, which saved nothing
    await save(lesson, { cost: 0.3 });
    await start("short");
    expect((await home()).spent).toBeCloseTo(0.9 + 0.3 + 0.25);
    expect((await home()).units[0].phrases[0].state).toBe("learning"); // its progress was kept
  });

  it("never lets a late save lower the cost, and does not charge for a lesson that never connected", async () => {
    const { start, save, send, home } = await student();
    const { lesson } = await start();
    await save(lesson, { cost: 0.5 });
    await save(lesson, { cost: 0.1, done: true });
    await send("/api/lesson", { id: lesson, failed: true });
    expect((await home()).spent).toBeCloseTo(0.5);
    const second = await start();
    await send("/api/lesson", { id: second.lesson, failed: true });
    expect((await home()).spent).toBeCloseTo(0.5);
  });

  it("checks settings and lesson data, and refuses strangers", async () => {
    const { send, home } = await student();
    for (const bad of [{ cap: -1, goal: 4 }, { cap: 1000, goal: 4 }, { cap: 25, goal: 0 }, { cap: "25", goal: 4 }]) {
      expect((await send("/api/settings", bad)).status).toBe(400);
    }
    expect((await send("/api/lesson", { id: "x", turns: [{ you: 1 }], cards: [], minutes: 1, cost: 0 })).status).toBe(400);
    expect((await send("/api/lesson", { id: "x", turns: [], cards: [], minutes: 1, cost: -5 })).status).toBe(400);
    expect((await home()).cap).toBe(25);
    for (const path of ["/api/lesson", "/api/settings"]) expect((await handle(post(path), env())).status).toBe(401);
    expect((await handle(new Request(`${ORIGIN}/api/home?day=${TODAY.day}`), env())).status).toBe(401);
  });

  it("forgets what it remembers when asked", async () => {
    const { start, save, send, home } = await student();
    await save((await start()).lesson, { done: true });
    await send("/api/settings", { forget: true });
    expect((await home()).memory).toBe("");
  });
});

describe("typing, chat and free conversation", () => {
  const answer = { reply: "Très bien ! Et vous ?", english: "Very well! And you?", corrections: [{ said: "un baguette", better: "une baguette", reason: "Feminine." }] };
  async function student(cap = 25) {
    const e = env();
    const cookie = await signedIn();
    const fetcher = vi.fn<typeof fetch>(async (url) => String(url).includes("auth_tokens")
      ? Response.json({ name: "auth_tokens/abc" })
      : Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100 } }));
    const send = (path: string, body: object) => handle(post(path, { ...TODAY, ...body }, cookie), e, fetcher);
    const home = async () => (await handle(new Request(`${ORIGIN}/api/home?day=${TODAY.day}`, { headers: cookie }), e)).json() as Promise<Home>;
    await send("/api/settings", { cap, goal: 4 });
    return { send, home, fetcher };
  }
  const you = (text: string) => ({ who: "you", text });
  const her = { who: "her", text: "Bonjour !" };

  it("chats, adds up the cost, saves mistakes and counts the day", async () => {
    const { send, home } = await student();
    const first = await (await send("/api/chat", { messages: [] })).json() as { id: string; corrections: unknown[] };
    expect(first.corrections).toEqual([]); // the student has not written anything yet
    const messages = [her, you("Bonjour"), her, you("Merci"), her, you("un baguette")];
    const second = await (await send("/api/chat", { id: first.id, messages })).json();
    expect(second).toEqual({ id: first.id, ...answer });
    const later = await send("/api/chat", { id: first.id, messages: [...messages, her, you("I am tired")] });
    expect(await later.json()).toMatchObject({ corrections: [] }); // the model repeated an old correction
    const after = await home();
    expect(after.spent).toBeCloseTo(3 * (1000 * 1.5e-6 + 100 * 7.5e-6), 6);
    expect(after.week.filter((d) => d.done)).toHaveLength(1);
    expect(after.started).toBe(true); // the mistake is saved for review
  });
  it("refuses bad chats, and stops at the cap without calling Google", async () => {
    const { send, fetcher } = await student(0);
    for (const messages of [undefined, [her], [you("x".repeat(1001))], [{ who: "system", text: "hi" }]]) {
      expect((await send("/api/chat", { messages })).status).toBe(400);
    }
    expect((await send("/api/chat", { messages: [] })).status).toBe(402);
    expect(fetcher).not.toHaveBeenCalled();
    for (const path of ["/api/chat", "/api/typing"]) expect((await handle(post(path), env())).status).toBe(401);
  });
  it("does not let a chat write to another lesson", async () => {
    const { send } = await student();
    const { lesson } = await (await send("/api/token", { kind: "full" })).json() as { lesson: string };
    expect((await send("/api/chat", { id: lesson, messages: [you("Bonjour")] })).status).toBe(404);
  });
  it("counts typing towards the week, without changing the lesson plan", async () => {
    const { send, home } = await student();
    const before = await home();
    expect((await send("/api/typing", { answers: 0 })).status).toBe(400);
    expect((await send("/api/typing", { answers: 6 })).status).toBe(200);
    const after = await home();
    expect(after.week.filter((d) => d.done)).toHaveLength(1);
    expect({ ...after, week: 0 }).toEqual({ ...before, week: 0 });
  });
  it("starts a free conversation on a chosen topic, and rejects unknown ones", async () => {
    const { send, fetcher } = await student();
    for (const topic of [99, "length", 1.5]) expect((await send("/api/token", { kind: "talk", topic })).status).toBe(400);
    expect((await send("/api/token", { kind: "talk", topic: 5 })).status).toBe(200);
    const sent = JSON.parse(fetcher.mock.calls.at(-1)![1]!.body as string);
    const prompt = sent.bidiGenerateContentSetup.systemInstruction.parts[0].text;
    expect(prompt).toContain("You are the waiter.");
    expect(prompt).toContain("HOW YOU CORRECT");
    expect(prompt).toContain("This is NOT a lesson");
  });
});

describe("stories", () => {
  const story = {
    title: "Le café de Paul", names: ["Paul"], words: [{ french: "le chat", english: "the cat" }],
    lines: ["Bonjour, je m'appelle Paul.", "Je voudrais un café.", "Le chat est là.", "Le chat mange !", "Paul dit merci.", "Le chat parle !", "Merci, au revoir le chat."].map((french) => ({ french, english: "…" })),
    questions: [{ question: "What does Paul want?", answer: "A coffee" }, { question: "Who eats?", answer: "The cat" }],
  };
  /** Someone who has met the first ten phrases. */
  async function listener() {
    const e = env();
    const cookie = await signedIn();
    let text = JSON.stringify(story);
    const fetcher = vi.fn<typeof fetch>(async (url) => String(url).includes("auth_tokens") ? Response.json({ name: "auth_tokens/abc" })
      : Response.json({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 1000 } }));
    const send = async (path: string, body: object) => {
      const response = await handle(post(path, body, cookie), e, fetcher);
      return { status: response.status, ...(await response.json() as { ready?: boolean; lesson: string; error?: string; story?: typeof story | null }) };
    };
    const prompt = () => JSON.parse(fetcher.mock.calls.filter(([url]) => String(url).includes("auth_tokens")).at(-1)![1]!.body as string)
      .bidiGenerateContentSetup.systemInstruction.parts[0].text as string;
    const lesson = async (kind: string, said = ["Oui"]) => {
      const { lesson: id } = await send("/api/token", { ...TODAY, kind });
      const turns = said.map((words) => ({ you: words, said: words, mistake: false, her: "Bien." }));
      return send("/api/lesson", { id, turns, cards: [], minutes: 4, cost: 0.1, done: true });
    };
    const meet = async () => { // a phrase counts once a lesson has planned it
      for (let i = 0; i < 4; i++) await lesson("full", ["Bonjour", "Merci", "S'il vous plaît", "Au revoir", "Bonsoir", "Je m'appelle Paul", "Et vous", "Enchanté", "Comment vous appelez-vous", "Je parle anglais"]);
    };
    const home = async () => (await handle(new Request(`${ORIGIN}/api/home?day=${TODAY.day}`, { headers: cookie }), e)).json() as Promise<Home>;
    return { send, prompt, lesson, meet, home, fetcher, write: (next: string) => { text = next; } };
  }

  it("wait until there are enough phrases to tell them with", async () => {
    const { send, home } = await listener();
    expect((await home()).stories).toBe(false);
    expect((await send("/api/story", { ...TODAY, kind: "story" })).status).toBe(400);
    expect(await send("/api/story", { ...TODAY, kind: "full" })).toMatchObject({ status: 200, ready: false });
    expect((await send("/api/token", { ...TODAY, kind: "story" })).status).toBe(409);
  });
  it("are told once, shown afterwards and paid for", async () => {
    const { send, prompt, meet, home, lesson, fetcher } = await listener();
    await meet();
    const before = await home();
    expect(before.stories).toBe(true);
    expect(await send("/api/story", { ...TODAY, kind: "story" })).toMatchObject({ ready: true });
    const calls = fetcher.mock.calls.length;
    expect(await send("/api/story", { ...TODAY, kind: "story" })).toMatchObject({ ready: true }); // still waiting to be told
    expect(fetcher.mock.calls).toHaveLength(calls);
    const recap = await lesson("story");
    expect(prompt()).toContain("Le chat mange !");
    expect(recap.story).toMatchObject({ title: "Le café de Paul", lines: story.lines });
    expect((await home()).spent - before.spent).toBeCloseTo(0.1 + 2 * (1000 * 1.5e-6 + 1000 * 7.5e-6));
    expect((await send("/api/token", { ...TODAY, kind: "story" })).status).toBe(409);
  });
  it("come in every second daily lesson", async () => {
    const { send, prompt, meet, lesson } = await listener();
    await meet();
    for (const expected of [true, false, true]) {
      expect((await send("/api/story", { ...TODAY, kind: "full" })).ready).toBe(expected);
      const recap = await lesson("full");
      expect(!!recap.story).toBe(expected);
      expect(prompt().includes("LISTENING STORY")).toBe(expected);
      expect(prompt().includes("Play it twice")).toBe(!expected);
    }
  });
  it("wait for the next lesson when one could not start", async () => {
    const { send, meet } = await listener();
    await meet();
    await send("/api/story", { ...TODAY, kind: "story" });
    const { lesson: id } = await send("/api/token", { ...TODAY, kind: "story" });
    await send("/api/lesson", { id, failed: true });
    expect((await send("/api/token", { ...TODAY, kind: "story" })).status).toBe(200);
  });
  it("never spoil a lesson when the writer fails, and stop at the cap", async () => {
    const { send, meet, lesson, write, prompt, fetcher } = await listener();
    await meet();
    write("{}");
    expect((await send("/api/story", { ...TODAY, kind: "full" })).status).toBe(502);
    expect((await lesson("full")).story).toBeNull();
    expect(prompt()).toContain("MINI CONVERSATION");
    await send("/api/settings", { cap: 0.5, goal: 4 });
    const calls = fetcher.mock.calls.length;
    expect((await send("/api/story", { ...TODAY, kind: "story" })).status).toBe(402);
    expect(fetcher.mock.calls).toHaveLength(calls);
  });
  it("refuse strangers and unknown kinds", async () => {
    const { send } = await listener();
    expect((await send("/api/story", { ...TODAY, kind: "talk" })).status).toBe(400);
    expect((await handle(post("/api/story", { ...TODAY, kind: "story" }), env())).status).toBe(401);
  });
});
