/// <reference types="node" />
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, loadConfig, signInLink } from "../desktop/app";

const HERE = "http://127.0.0.1:4780", KEY = "AQ.test-key-that-is-long-enough";
let folder: string, web: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "tutor-"));
  web = join(folder, "web");
  rmSync(web, { recursive: true, force: true });
});
afterEach(() => { try { rmSync(folder, { recursive: true, force: true }); } catch { /* Windows still holds the database open */ } });

const google = (status = 200) => vi.fn<typeof fetch>(async () => Response.json({}, { status }));
async function signedIn(app: ReturnType<typeof createApp>) {
  const response = await app(new Request(signInLink(loadConfig(folder), HERE)));
  return { Cookie: response.headers.get("Set-Cookie")!.split(";")[0], Origin: HERE };
}
const send = (path: string, body: unknown, headers: Record<string, string>) =>
  new Request(HERE + path, { method: "POST", body: JSON.stringify(body), headers });

describe("the app on someone's own computer", () => {
  it("signs in with the link of the start file, for a minute only", async () => {
    const app = createApp(folder, web, google());
    const config = loadConfig(folder);
    const link = signInLink(config, HERE);
    expect((await app(new Request(link))).headers.get("Set-Cookie")).toContain("HttpOnly");
    for (const bad of [signInLink(config, HERE, Date.now() - 61_000), link.slice(0, -1) + "x", link.replace(/until=\d+/, "until=99999999999999"), `${HERE}/open`]) {
      expect((await app(new Request(bad))).headers.get("Set-Cookie"), bad).toBeNull();
    }
  });
  it("saves a key only after Google accepts it, and never gives it back", async () => {
    const fetcher = google();
    const app = createApp(folder, web, fetcher);
    const me = await signedIn(app);
    const session = async () => (await app(new Request(`${HERE}/api/session`, { headers: me }))).json();
    expect(await session()).toEqual({ signedIn: true, desktop: true, hasKey: false });
    fetcher.mockResolvedValueOnce(Response.json({}, { status: 401 }));
    const refused = await app(send("/api/key", { key: KEY }, me));
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toContain("wait a minute");
    expect(await session()).toMatchObject({ hasKey: false });
    expect((await app(send("/api/key", { key: ` ${KEY}\n` }, me))).status).toBe(200);
    expect(await session()).toEqual({ signedIn: true, desktop: true, hasKey: true });
    expect(loadConfig(folder).key).toBe(KEY);
    expect(JSON.stringify(await (await app(new Request(`${HERE}/api/backup`, { headers: me }))).json())).not.toContain(KEY);
  });
  it("takes a key only from its own signed-in page", async () => {
    const fetcher = google();
    const app = createApp(folder, web, fetcher);
    const me = await signedIn(app);
    expect((await app(send("/api/key", { key: KEY }, { Origin: HERE }))).status).toBe(401);
    expect((await app(send("/api/key", { key: KEY }, { ...me, Origin: "https://evil.example" }))).status).toBe(403);
    expect((await app(send("/api/key", { key: "my password" }, me))).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("serves its own files and nothing outside them", async () => {
    const { mkdirSync } = await import("node:fs");
    mkdirSync(join(web, "avatars"), { recursive: true });
    writeFileSync(join(web, "index.html"), "<p>page");
    writeFileSync(join(web, "avatars/teacher.glb"), "glb");
    const app = createApp(folder, web, google());
    const get = async (path: string, headers = {}) => app(new Request(HERE + path, { headers }));
    const page = await get("/");
    expect([await page.text(), page.headers.get("Content-Type")]).toEqual(["<p>page", "text/html; charset=utf-8"]);
    expect((await get("/", { "If-None-Match": page.headers.get("ETag") })).status).toBe(304);
    for (const path of ["/%2e%2e%2fconfig.json", "/..%5cconfig.json", "/%2e%2e/config.json", "/missing.js"]) expect((await get(path)).status, path).toBe(404);
    expect((await get("/avatars/teacher.glb")).status).toBe(401);
    expect((await get("/avatars/teacher.glb", await signedIn(app))).status).toBe(200);
  });
  it("keeps progress and moves it to another computer", async () => {
    const app = createApp(folder, web, google());
    const me = await signedIn(app);
    await app(send("/api/settings", { cap: 12, goal: 3 }, me));
    await app(send("/api/typing", { day: "2026-12-29", answers: 5 }, me));
    const backup = await (await app(new Request(`${HERE}/api/backup`, { headers: me }))).json();

    const other = mkdtempSync(join(tmpdir(), "tutor-"));
    const second = createApp(other, web, google());
    const link = await second(new Request(signInLink(loadConfig(other), HERE)));
    const you = { Cookie: link.headers.get("Set-Cookie")!.split(";")[0], Origin: HERE };
    const home = async () => (await second(new Request(`${HERE}/api/home?day=2026-12-29`, { headers: you }))).json();
    expect((await second(send("/api/restore", backup, you))).status).toBe(200);
    expect(await home()).toMatchObject({ cap: 12, goal: 3 });
    expect((await home()).week.filter((d: { done: boolean }) => d.done)).toHaveLength(1);

    // A damaged file changes nothing.
    const damaged = structuredClone(backup);
    damaged.tables.lessons[0].turns = "{";
    const incomplete = structuredClone(backup);
    delete incomplete.tables.lessons[0].day;
    for (const bad of [{}, damaged, incomplete, { ...backup, tables: {} }]) expect((await second(send("/api/restore", bad, you))).status).toBe(400);
    expect(await home()).toMatchObject({ cap: 12, goal: 3 });
  });
  it("keeps the same secrets after a restart", () => {
    const first = loadConfig(folder);
    expect(first.passphrase).toHaveLength(64);
    expect(loadConfig(folder)).toEqual(first);
    expect(JSON.parse(readFileSync(join(folder, "config.json"), "utf8")).key).toBe("");
  });
});
