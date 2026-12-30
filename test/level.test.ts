import { describe, expect, it, vi } from "vitest";
import { createSessionCookie } from "../worker/auth";
import { handle, type Env } from "../worker/index";
import { judgeTask, LEVELS, MAX_STEP, readLevel, testPrompt } from "../worker/level";
import { PATH } from "../worker/path";
import type { Home } from "../worker/store";
import { testDatabase } from "./database";

const marks = (good: string, partly = "", bad = "") => ({ marks: [["good", good], ["partly", partly], ["bad", bad]]
  .flatMap(([mark, ids]) => ids.split(" ").filter(Boolean).map((id) => ({ id, mark }))) });

describe("marks", () => {
  it("count steps passed in a row, with two points each", () => {
    expect(readLevel(marks("1a 1b 2a 2b", "", "3a 3b 3c"))).toEqual({ step: 2, understood: [2, 3], spoke: [2, 4] });
    expect(readLevel(marks("1a 2a 2b", "1b 1c"))!.step).toBe(2); // a half and a half make one
    expect(readLevel(marks("1a 2a 2b 2c", "1b"))!.step).toBe(0); // a later step does not make up for an earlier one
    expect(readLevel(marks("", "", "1a 1b 1c"))!.step).toBe(0);
  });
  it("have a level for every result", () => {
    const all = Array.from({ length: MAX_STEP }, (_, i) => `${i + 1}a ${i + 1}b`).join(" ");
    expect(readLevel(marks(all))!.step).toBe(MAX_STEP);
    expect(LEVELS).toHaveLength(MAX_STEP + 1);
  });
  it("ignore nonsense and need at least two questions", () => {
    for (const raw of [null, {}, { marks: "x" }, marks("1a"), marks("9z 1d"), { marks: [null, { id: "1a", mark: "great" }] }]) expect(readLevel(raw)).toBeNull();
  });
});

describe("questions", () => {
  it("change from one test to the next, and match what the marker sees", () => {
    const prompts = [0, 1, 2].map((variant) => testPrompt({ kind: "test", variant }));
    expect(new Set(prompts).size).toBe(3);
    const questions = (text: string) => text.match(/^\d[abc]\. .*$/gm);
    expect(questions(prompts[1])).toHaveLength(MAX_STEP * 3);
    expect(questions(judgeTask(1, []))).toEqual(questions(prompts[1]));
  });
});

const DAY = new Date().toISOString().slice(0, 10), ORIGIN = "https://tutor.example", PASS = "test-passphrase-long-enough";
async function student(reply: () => Response) {
  const limiter = { limit: async () => ({ success: true }) };
  const env: Env = { GEMINI_API_KEY: "k", APP_PASSPHRASE: PASS, LOGIN_LIMIT: limiter, TOKEN_LIMIT: limiter, TEXT_LIMIT: limiter, DB: testDatabase(), ASSETS: { fetch: async () => new Response() } };
  const fetcher = vi.fn<typeof fetch>(async (url) => String(url).includes("auth_tokens") ? Response.json({ name: "t" }) : reply());
  const Cookie = (await createSessionCookie(PASS)).split(";")[0];
  const send = async (path: string, body: object) => {
    const response = await handle(new Request(ORIGIN + path, { method: "POST", body: JSON.stringify({ day: DAY, ...body }), headers: { Cookie, Origin: ORIGIN } }), env, fetcher);
    return { status: response.status, ...(await response.json()) };
  };
  const home = async () => (await (await handle(new Request(`${ORIGIN}/api/home?day=${DAY}`, { headers: { Cookie } }), env)).json()) as Home;
  const take = async (turns = [{ you: "", her: "Hello" }, { you: "Bonjour", her: "Okay" }, { you: "I do not understand", her: "Thank you" }]) => {
    const { lesson } = await send("/api/token", { kind: "test" });
    return send("/api/lesson", { id: lesson, done: true, turns, cards: [], minutes: 4, cost: 0.15 });
  };
  return { send, home, take, fetcher };
}
const google = (raw: unknown) => () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(raw) }] } }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100 } });
const NINE = marks("1a 1b 2a 2b", "", "3a 3b 3c");

describe("a level test", () => {
  it("gives a result and changes no lessons by itself", async () => {
    const { take, home, fetcher } = await student(google(NINE));
    expect(await home()).toMatchObject({ levels: [], offer: null });
    expect(await take()).toMatchObject({ status: 200, test: "ready" });
    expect(await home()).toMatchObject({ unit: 0, offer: 8, levels: [{ day: DAY, step: 2 }] });
    expect((await home()).spent).toBeCloseTo(0.15 + 1000 * 1.5e-6 + 100 * 7.5e-6);
    const token = JSON.parse(String(fetcher.mock.calls[0][1]!.body)).bidiGenerateContentSetup;
    expect(token.tools).toBeUndefined(); // no correction cards in a test
  });
  it("skips ahead only when asked, and brings skipped phrases back a few a day", async () => {
    const { take, home, send } = await student(google(NINE));
    expect((await send("/api/skip", {})).status).toBe(409);
    await take();
    expect((await send("/api/skip", {})).status).toBe(200);
    const after = await home();
    expect(after).toMatchObject({ unit: 8, offer: null, review: 5 });
    expect(after.fresh[0]).toBe(PATH[8].phrases[0].french);
    expect(after.units[7].phrases.every((p) => p.state === "learning")).toBe(true);
    expect(after.units[8].phrases.every((p) => p.state === "new")).toBe(true);
    expect((await send("/api/skip", {})).status).toBe(409);
  });
  it("never moves back after a weaker test", async () => {
    let raw = marks("1a 1b 2a 2b 3a 3b", "", "4a 4b 4c");
    const { take, home, send } = await student(() => google(raw)());
    await take();
    await send("/api/skip", {});
    raw = marks("1a 1b", "", "2a 2b 2c");
    await take();
    expect(await home()).toMatchObject({ unit: 12, offer: null, levels: [{ step: 1 }, { step: 3 }] });
  });
  it("says so when it was too short or could not be marked", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { take, home, fetcher } = await student(() => new Response("busy", { status: 503 }));
    expect(await take([{ you: "", her: "Hello" }])).toMatchObject({ test: "short" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await take()).toMatchObject({ test: "failed" });
    expect(fetcher).toHaveBeenCalledTimes(4); // token, token, and two tries at marking
    expect((await home()).levels).toEqual([]);
  });
});
