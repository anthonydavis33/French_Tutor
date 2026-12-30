/// <reference types="node" />
import { spawn } from "node:child_process";
import { createServer, type IncomingMessage } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { createApp, loadConfig, signInLink } from "./app";

const FIRST_PORT = 4780;
const MAX_BODY = 30_000_000;
// Not in the app's own folder, so that a new version can simply replace it.
const folder = process.env.TUTOR_DATA ?? join(process.env.LOCALAPPDATA ?? homedir(), "FrenchTutor");
const app = createApp(folder, join(import.meta.dirname, "web"));

async function body(request: IncomingMessage) {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    if ((size += part.length) > MAX_BODY) throw new Error("Too long");
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function open(address: string) {
  console.log(`\n  French tutor is running. Keep this window open while you practise.\n  Close it to stop.\n`);
  if (process.env.TUTOR_NO_BROWSER) return console.log(address);
  spawn("rundll32", ["url.dll,FileProtocolHandler", address], { detached: true, stdio: "ignore" }).unref();
}

async function start(port: number) {
  const host = `127.0.0.1:${port}`, origin = `http://${host}`; // only this computer can reach it
  const server = createServer(async (incoming, outgoing) => {
    try {
      // Another website could point its own name at this computer. It would still send that name here.
      if (incoming.headers.host !== host) return void outgoing.writeHead(421).end();
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) if (value) headers.set(name, String(value));
      const sends = incoming.method !== "GET" && incoming.method !== "HEAD";
      const response = await app(new Request(origin + incoming.url, { method: incoming.method, headers, body: sends ? await body(incoming) : undefined }));
      outgoing.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(error);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    }
  });
  server.on("error", async (error: NodeJS.ErrnoException) => {
    if (error.code !== "EADDRINUSE" || port > FIRST_PORT + 10) {
      console.error(`French tutor could not start: ${error.message}`);
      process.exitCode = 1;
      return;
    }
    // Started twice: show the one that runs already. A different program: try the next port.
    const other = await fetch(`${origin}/api/session`, { signal: AbortSignal.timeout(2000) }).then((r) => r.json()).catch(() => null) as { desktop?: boolean } | null;
    if (other?.desktop) open(signInLink(loadConfig(folder), origin));
    else void start(port + 1);
  });
  server.listen(port, "127.0.0.1", () => open(signInLink(loadConfig(folder), origin)));
}
void start(Number(process.env.TUTOR_PORT) || FIRST_PORT);
