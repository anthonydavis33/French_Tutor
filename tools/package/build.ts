/// <reference types="node" />
// Builds the ZIP for other people: npm run package
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, globSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build, type InlineConfig, type Plugin } from "vite";

const root = resolve(import.meta.dirname, "../.."), here = import.meta.dirname;
const release = join(root, "release"), folder = join(release, "French Tutor"), app = join(folder, "app"), web = join(app, "web");
const fail = (text: string): never => { console.error(`\n${text}`); process.exit(1); };
if (process.platform !== "win32" || process.arch !== "x64") fail("Build this on 64-bit Windows, because Node.js itself goes into the package.");
const nodeLicense = join(here, "NODE-LICENSE.txt");
if (!existsSync(nodeLicense)) fail(`Save Node's license as tools/package/NODE-LICENSE.txt first:\nhttps://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`);

rmSync(folder, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
// Every package that ends up in the app, so that its license can go along.
const packages = new Set<string>();
const collect: Plugin = { name: "collect-packages", generateBundle(_, bundle) {
  for (const chunk of Object.values(bundle)) {
    if (chunk.type !== "chunk") continue;
    for (const id of chunk.moduleIds) {
      const name = id.replaceAll("\\", "/").match(/.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/);
      if (name) packages.add(name[0].slice(name[0].indexOf("/node_modules/")));
    }
  }
} };
const shared: InlineConfig = { root, configFile: false, logLevel: "error", plugins: [collect] };
await build({ ...shared, build: { outDir: web } });
await build({ ...shared, publicDir: false, ssr: { noExternal: true }, build: {
  ssr: join(root, "desktop/server.ts"), outDir: app, emptyOutDir: false, rolldownOptions: { output: { entryFileNames: "server.mjs" } },
} });

// Only the avatar in use. The other files in that folder are for this computer.
const avatars = join(root, "public/avatars");
const local = join(avatars, "avatar.local.json");
const config = JSON.parse(readFileSync(existsSync(local) ? local : join(avatars, "avatar.json"), "utf8")) as { url: string };
rmSync(join(web, "avatars"), { recursive: true });
mkdirSync(join(web, "avatars"));
cpSync(join(root, "public", config.url), join(web, "avatars/teacher.glb"));
writeFileSync(join(web, "avatars/avatar.json"), JSON.stringify({ ...config, url: "/avatars/teacher.glb" }));

cpSync(process.execPath, join(app, "node.exe"));
const text = (from: string) => readFileSync(join(here, from), "utf8").replace(/\r?\n/g, "\r\n");
writeFileSync(join(folder, "README.txt"), text("README.txt"));
writeFileSync(join(folder, "Start French Tutor.cmd"), text("start.cmd"));

const licenseOf = (path: string) => {
  const file = globSync("{LICENSE,LICENCE,license}*", { cwd: join(root, path) })[0];
  return file ? readFileSync(join(root, path, file), "utf8") : fail(`No license file found in ${path}. Add its license by hand.`);
};
const licenses = [readFileSync(join(here, "LICENSES.txt"), "utf8"),
  ...[...packages].sort().map((path) => `${"=".repeat(72)}\n${path.split("/node_modules/").at(-1)}\n\n${licenseOf(path)}`),
  `${"=".repeat(72)}\nNode.js ${process.version}\n\n${readFileSync(nodeLicense, "utf8")}`];
writeFileSync(join(app, "LICENSES.txt"), licenses.join("\n\n").replace(/\r?\n/g, "\r\n"));

// Nothing of the person who builds this may go along.
const secrets = existsSync(join(root, ".dev.vars"))
  ? readFileSync(join(root, ".dev.vars"), "utf8").split(/\r?\n/).map((l) => l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")).filter((v) => v.length > 8) : [];
const files = globSync("**/*", { cwd: folder }).filter((f) => statSync(join(folder, f)).isFile());
for (const file of files) {
  if (/\.local\.|\.dev\.vars|\.db|config\.json|\.sqlite/.test(file)) fail(`This private file must not be shared: ${file}`);
  if (file.endsWith("node.exe")) continue;
  const content = readFileSync(join(folder, file));
  if (secrets.some((s) => content.includes(s))) fail(`Your key or passphrase is in ${file}. The package was not finished.`);
  if (content.includes(process.env.USERPROFILE ?? "\0") || content.includes((process.env.USERPROFILE ?? "\0").replaceAll("\\", "/"))) fail(`Your folder name is in ${file}.`);
}

const zip = `French-Tutor-${new Date().toLocaleDateString("sv")}.zip`;
rmSync(join(release, zip), { force: true });
execFileSync("C:/Windows/System32/tar.exe", ["-a", "-cf", `${zip}.part.zip`, "French Tutor"], { cwd: release });
renameSync(join(release, `${zip}.part.zip`), join(release, zip));
console.log(`\nrelease/${zip}: ${files.length} files, ${Math.round(statSync(join(release, zip)).size / 1e6)} MB`);
