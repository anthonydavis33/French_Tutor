import { createSessionCookie, hasSession, passphraseMatches } from "./auth";
import { ACCENTS, MODEL, VOICES, checkSpeech, isTextTask, mintToken, runTextTask, type Accent, type Voice } from "./gemini";

interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  GEMINI_API_KEY: string;
  APP_PASSPHRASE: string;
  LOGIN_LIMIT: Limiter;
  TOKEN_LIMIT: Limiter;
  TEXT_LIMIT: Limiter;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const MAX_TEXT = 8000;
const MAX_AUDIO = 1_000_000; // base64 characters, about 23 seconds

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

export async function handle(request: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  if ((env.APP_PASSPHRASE ?? "").length < 20) {
    return json({ error: "APP_PASSPHRASE is missing or shorter than 20 characters." }, 500);
  }

  if (url.pathname === "/api/session" && request.method === "GET") {
    return json({ signedIn: await hasSession(request, env.APP_PASSPHRASE) });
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
    const { voice = "Kore", accent = "fr-FR" } = await readBody(request);
    if (!VOICES.includes(voice as Voice) || !ACCENTS.includes(accent as Accent)) {
      return json({ error: "Unknown voice or accent." }, 400);
    }
    if (!(await env.TOKEN_LIMIT.limit({ key: "owner" })).success) {
      return json({ error: "Too many sessions started. Wait a minute." }, 429);
    }
    try {
      const token = await mintToken(env.GEMINI_API_KEY, voice as Voice, accent as Accent, fetcher);
      return json({ token, model: MODEL });
    } catch (error) {
      console.error(error);
      return json({ error: "Google refused to start a session. Check the server log." }, 502);
    }
  }

  if (url.pathname === "/api/text") {
    if (!(await hasSession(request, env.APP_PASSPHRASE))) return json({ error: "Sign in first." }, 401);
    if (!env.GEMINI_API_KEY) return json({ error: "GEMINI_API_KEY is not set on the server." }, 500);
    const { task, text } = await readBody(request);
    if (!isTextTask(task) || typeof text !== "string" || !text.trim() || text.length > MAX_TEXT) {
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
