import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Document } from "@gltf-transform/core";
import sharp from "sharp";

/** The materials file that metahuman-to-glb writes next to its GLB. */
interface Sidecar {
  materials: {
    material_name: string; face_slot?: string;
    params: { base_color: [number, number, number, number]; alpha_stem?: string };
    textures: { alpha?: string };
  }[];
}
const HAIR_DARKER = 0.4; // hair shades itself in Unreal, which web materials do not do
const toSrgb = (n: number) => 255 * (n <= 0.0031308 ? n * 12.92 : 1.055 * n ** (1 / 2.4) - 0.055);

/**
 * Gives hair, brows and lashes their transparency back. Unreal keeps it in a separate strand map, which the export leaves
 * beside the GLB: red is the strand itself, and blue varies from strand to strand.
 */
export async function restoreHair(document: Document, input: string): Promise<string[]> {
  const folder = dirname(input);
  const file = join(folder, "mh_materials.json");
  if (!existsSync(file)) return [];
  const notes: string[] = [];
  for (const { material_name, face_slot, params, textures } of (JSON.parse(readFileSync(file, "utf8")) as Sidecar).materials) {
    const material = document.getRoot().listMaterials().find((m) => m.getName() === material_name);
    const map = join(folder, textures.alpha ?? `textures/${params.alpha_stem}.png`);
    if (!material || !existsSync(map)) { notes.push(`No strand map for ${material_name}, so it stays solid.`); continue; }
    const { data, info } = await sharp(map).resize(2048, 2048, { fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
    const isHair = /^Hair_/.test(material_name);
    const out = Buffer.alloc(info.width * info.height * 4);
    for (let i = 0; i < info.width * info.height; i++) {
      const strand = info.channels > 2 ? 0.7 + (0.6 * data[i * info.channels + 2]) / 255 : 1;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.min(255, toSrgb(params.base_color[c] * HAIR_DARKER * strand));
      out[i * 4 + 3] = data[i * info.channels];
    }
    const image = await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
    material.setBaseColorTexture(document.createTexture(`${material_name}_strands`).setImage(new Uint8Array(image)).setMimeType("image/png"))
      .setBaseColorFactor([1, 1, 1, 1]).setDoubleSided(true).setRoughnessFactor(0.8) // less shine, which looks grey
      // Hair overlaps itself, so it needs hard edges to sort correctly. Brows and lashes are one layer and can be soft.
      .setAlphaMode(isHair ? "MASK" : "BLEND").setAlphaCutoff(isHair ? 0.3 : 0.5);
    notes.push(`Restored the transparency of ${face_slot ?? (isHair ? "her hair" : "her eyebrows")}.`);
  }
  return notes;
}
