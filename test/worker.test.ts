import { describe, expect, it, vi } from "vitest";
import { createSessionCookie, hasSession } from "../worker/auth";
import { handle, type Env } from "../worker/index";

const ORIGIN = "https://tutor.example";
const PASS = "test-passphrase-long-enough";
const limiter = (success = true) => ({ limit: vi.fn(async () => ({ success })) });
const env = (extra: Partial<Env> = {}): Env => ({
  GEMINI_API_KEY: "secret-key", APP_PASSPHRASE: PASS, LOGIN_LIMIT: limiter(), TOKEN_LIMIT: limiter(), TEXT_LIMIT: limiter(),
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
    expect((await handle(post("/api/token", { voice: "Nope" }, cookie), env(), fetcher)).status).toBe(400);
    expect((await handle(post("/api/token", {}, cookie), env({ TOKEN_LIMIT: limiter(false) }), fetcher)).status).toBe(429);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("mints a single-use, short-lived token with the setup locked in", async () => {
    const fetcher = google();
    const response = await handle(post("/api/token", { accent: "auto" }, await signedIn()), env(), fetcher);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ token: "auth_tokens/abc", model: "gemini-live-1" });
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
    const response = await handle(post("/api/token", {}, await signedIn()), env(), google(new Response("private detail", { status: 403 })));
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
