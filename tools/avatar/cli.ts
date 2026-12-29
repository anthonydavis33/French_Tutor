import { readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, textureCompress } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { check } from "./check.ts";
import { convert } from "./convert.ts";
import { fixNormals, ORIGINAL, restoreHair, restoreSkin } from "./metahuman.ts";
import type { Rig } from "./rig.ts";

export async function createIO() {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    "draco3d.decoder": await draco3d.createDecoderModule(),
    "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder,
  });
}
export const referenceRig = (): Rig => JSON.parse(readFileSync(new URL("./reference-rig.json", import.meta.url), "utf8"));

async function report(file: string) {
  const { problems, warnings, facts } = check(await (await createIO()).read(file), (await stat(file)).size);
  console.log(`\n${file}`);
  facts.forEach((line) => console.log(`  ${line}`));
  problems.forEach((line) => console.log(`  PROBLEM: ${line}`));
  warnings.forEach((line) => console.log(`  Note: ${line}`));
  console.log(problems.length ? "  Camille cannot use this file yet." : "  Ready to use.");
  if (problems.length) process.exitCode = 1;
}

async function main() {
  const [command, input, output, ...options] = process.argv.slice(2);
  if (command === "check" && input) return report(input);
  if (command !== "convert" || !input || !output) {
    console.log("Usage:\n  npm run avatar -- check <file.glb>\n  npm run avatar -- convert <in.glb> <out.glb> [texture size, default 2048]");
    process.exitCode = 1;
    return;
  }
  const size = Number(options[0] ?? 2048);
  if (![512, 1024, 2048, 4096].includes(size)) throw new Error("The texture size must be 512, 1024, 2048 or 4096.");
  const io = await createIO();
  const document = await io.read(input);
  await fixNormals(document, input);
  const notes = [...await restoreHair(document, input), ...await restoreSkin(document, input), ...convert(document, referenceRig())];
  notes.forEach((note) => console.log(`  ${note}`));
  // Draco can be read but not written here, and meshopt replaces it anyway.
  document.getRoot().listExtensionsUsed().find((extension) => extension.extensionName === "KHR_draco_mesh_compression")?.dispose();
  document.getRoot().listTextures().forEach((texture, i) => texture.getName() || texture.setName(`Texture ${i}`)); // the pattern needs names
  await document.transform(
    prune({ keepAttributes: false, keepLeaves: true }), dedup(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [size, size], quality: 92, pattern: new RegExp(`^(?!${ORIGINAL}).`) }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  await io.write(output, document);
  await report(output);
}

if (import.meta.main) {
  main().catch((error: Error) => { console.error(`Failed: ${error.message}`); process.exitCode = 1; });
}
