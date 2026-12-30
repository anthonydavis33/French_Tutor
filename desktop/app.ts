/// <reference types="node" />
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { createSessionCookie, hasSession } from "../worker/auth";
import { checkKey } from "../worker/gemini";
import { handle } from "../worker/index";
import { openDatabase } from "./database";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".glb": "model/gltf-binary",
  ".webp": "image/webp", ".ogg": "audio/ogg", ".wasm": "application/wasm",
};
const LINK_LASTS = 60_000; // ms

/** The secrets of this computer: a random passphrase that signs the login cookie, and the owner's Gemini key. */
interface Config { passphrase: string; key: string }

export function loadConfig(folder: string): Config {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, "config.json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as Config;
  const config = { passphrase: randomBytes(32).toString("hex"), key: "" };
  saveConfig(folder, config);
  return config;
}
function saveConfig(folder: string, config: Config) {
  const file = join(folder, "config.json");
  writeFileSync(`${file}.new`, JSON.stringify(config), { mode: 0o600 });
  renameSync(`${file}.new`, file); // so that a crash cannot leave half a file
}

const sign = (config: Config, expires: string) => createHmac("sha256", config.passphrase).update(`open:${expires}`).digest("hex");
/** The start file opens this address, which signs the browser in. It works for one minute. */
export function signInLink(config: Config, origin: string, now = Date.now()) {
  const expires = String(now + LINK_LASTS);
  return `${origin}/open?until=${expires}&code=${sign(config, expires)}`;
}
function linkIsGood(config: Config, url: URL, now = Date.now()) {
  const until = url.searchParams.get("until") ?? "", code = url.searchParams.get("code") ?? "", right = sign(config, until);
  return Number(until) > now && code.length === right.length && timingSafeEqual(Buffer.from(code), Buffer.from(right));
}

const limiter = (limit: number) => {
  let times: number[] = [];
  return { async limit() {
    const now = Date.now();
    times = times.filter((t) => t > now - 60_000);
    if (times.length >= limit) return { success: false };
    times.push(now);
    return { success: true };
  } };
};

/** Files of the page. Other addresses get the page itself. */
function serveFile(web: string, request: Request): Response {
  const path = decodeURIComponent(new URL(request.url).pathname);
  const file = resolve(web, `.${path === "/" ? "/index.html" : path}`);
  if (!file.startsWith(resolve(web) + sep) || !existsSync(file) || !statSync(file).isFile()) return new Response("Not found", { status: 404 });
  const { mtimeMs, size } = statSync(file);
  const tag = `"${size}-${Math.round(mtimeMs)}"`;
  const headers = { ETag: tag, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
  if (request.headers.get("If-None-Match") === tag) return new Response(null, { status: 304, headers });
  return new Response(readFileSync(file), { headers: { ...headers, "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" } });
}

/** The same server as on Cloudflare, plus what one computer needs: files, a key typed in the browser, and signing in without a passphrase. */
export function createApp(folder: string, web: string, fetcher: typeof fetch = fetch) {
  const config = loadConfig(folder);
  const env = {
    APP_PASSPHRASE: config.passphrase, LOGIN_LIMIT: limiter(5), TOKEN_LIMIT: limiter(6), TEXT_LIMIT: limiter(30),
    DB: openDatabase(join(folder, "progress.db")), ASSETS: { fetch: async (request: Request) => serveFile(web, request) },
  };
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname === "/open") {
      const headers = new Headers({ Location: "/", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
      if (linkIsGood(config, url)) headers.set("Set-Cookie", await createSessionCookie(config.passphrase));
      return new Response(null, { status: 303, headers });
    }
    const signedIn = await hasSession(request, config.passphrase);
    if (url.pathname === "/api/session") return json({ signedIn, desktop: true, hasKey: signedIn && !!config.key });
    if (url.pathname === "/api/key" && request.method === "POST") {
      if (request.headers.get("Origin") !== url.origin) return json({ error: "Wrong origin" }, 403);
      if (!signedIn) return json({ error: "Sign in first." }, 401);
      const { key } = ((await request.json().catch(() => null)) ?? {}) as { key?: unknown };
      const trimmed = typeof key === "string" ? key.trim() : "";
      if (!/^[\w.-]{20,300}$/.test(trimmed)) return json({ error: "That does not look like a Gemini key. Copy it again with the copy button." }, 400);
      const problem = await checkKey(trimmed, fetcher);
      if (problem) return json({ error: problem }, 400);
      config.key = trimmed;
      saveConfig(folder, config);
      return json({});
    }
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/avatars/")) return handle(request, { ...env, GEMINI_API_KEY: config.key }, fetcher);
    return serveFile(web, request);
  };
}
