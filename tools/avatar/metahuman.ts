import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Document, Material } from "@gltf-transform/core";
import { KHRMaterialsSpecular } from "@gltf-transform/extensions";
import sharp, { type Sharp } from "sharp";

/** The materials file that metahuman-to-glb writes next to its GLB. */
interface Sidecar {
  materials: {
    material_name: string; face_slot?: string;
    params: { base_color: [number, number, number, number]; alpha_stem?: string };
    textures: { alpha?: string };
  }[];
}
const HAIR_DARKER = 0.4; // for hair without strand directions, which the app cannot light as hair
const LASH_DARKER = 0.1;
const toSrgb = (n: number) => 255 * (n <= 0.0031308 ? n * 12.92 : 1.055 * n ** (1 / 2.4) - 0.055);

/**
 * Gives hair, brows and lashes their transparency back. Unreal keeps it in a separate strand map, which the export leaves
 * beside the GLB: red is the strand itself, green how deep it lies, and blue varies from strand to strand.
 * A second map holds the direction of every strand. With it, src/strands.ts can light her hair the way Unreal does.
 */
export async function restoreHair(document: Document, input: string): Promise<string[]> {
  const folder = dirname(input);
  const file = join(folder, "mh_materials.json");
  if (!existsSync(file)) return [];
  const notes: string[] = [];
  const matte = document.createExtension(KHRMaterialsSpecular).createSpecular().setSpecularFactor(0);
  for (const { material_name, face_slot, params, textures } of (JSON.parse(readFileSync(file, "utf8")) as Sidecar).materials) {
    const material = document.getRoot().listMaterials().find((m) => m.getName() === material_name);
    const map = join(folder, textures.alpha ?? `textures/${params.alpha_stem}.png`);
    if (!material || !existsSync(map)) { notes.push(`No strand map for ${material_name}, so it stays solid.`); continue; }
    const { data, info } = await sharp(map).resize(2048, 2048, { fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
    const isHair = /^Hair_/.test(material_name);
    const isBrow = /^Eyebrows_/.test(material_name);
    const directions = isHair && [folder, join(folder, "../01-glb")].map((place) => join(place, "textures", `${params.alpha_stem?.replace(/_Attribute$/, "_Tangent")}.png`)).find(existsSync);
    const out = Buffer.alloc(info.width * info.height * 4);
    for (let i = 0; i < info.width * info.height; i++) {
      const strand = info.channels > 2 ? 0.7 + (0.6 * data[i * info.channels + 2]) / 255 : 1;
      // The colour itself goes into the material, so that this map only says how strands differ.
      const nearer = directions ? 1 - (0.65 * data[i * info.channels + 1]) / 255 : 1;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.min(255, directions ? toSrgb((strand / 1.3) * nearer) : toSrgb(params.base_color[c] * (isHair || isBrow ? HAIR_DARKER : LASH_DARKER) * strand));
      out[i * 4 + 3] = Math.min(255, data[i * info.channels] * (isBrow ? 2 : 1)); // fine brow hairs fade away when small
    }
    const image = await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
    material.setBaseColorTexture(document.createTexture(`${material_name}_strands`).setImage(new Uint8Array(image)).setMimeType("image/png"))
      .setBaseColorFactor([1, 1, 1, 1]).setDoubleSided(true).setRoughnessFactor(0.8) // less shine, which looks grey
      // Hair overlaps itself, so it needs hard edges to sort correctly. Brows and lashes are one layer and can be soft.
      .setAlphaMode(isHair ? "MASK" : "BLEND").setAlphaCutoff(isHair ? 0.3 : 0.5);
    if (directions) { // 1.5, because the map is about a third darker than white
      const image = await sharp(directions).removeAlpha().webp({ lossless: true }).toBuffer();
      material.setNormalTexture(document.createTexture(`${ORIGINAL}${material_name}_directions`).setImage(new Uint8Array(image)).setMimeType("image/webp"))
        .setBaseColorFactor([...strandColour(folder, material_name, params.base_color).map((n) => Math.min(1, n * 1.5)), 1] as [number, number, number, number])
        .setExtras({ strands: true });
    } else if (isHair) notes.push("No map of strand directions, so her hair is lit like cloth.");
    if (!isHair && !isBrow) material.setExtension("KHR_materials_specular", matte); // lashes catch the light and look grey
    notes.push(`Restored the transparency of ${face_slot ?? (isHair ? "her hair" : "her eyebrows")}.`);
  }
  return notes;
}

/**
 * The colour of one strand, which is much darker than hair looks, because light passes many strands on its way. From the melanin
 * and redness chosen in Unreal, with the formula of Chiang and others (Disney, 2016). Without those, from how the hair should look.
 */
export function strandColour(folder: string, name: string, looks: number[]): number[] {
  const file = join(folder, "../01-glb/mh_manifest.json");
  const style = name.match(/^(Hair_.+?)_CardsMesh/)?.[1];
  const materials: Record<string, { scalars?: Record<string, number> }> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).groom_materials ?? {} : {};
  const { hairMelanin, hairRedness = 0 } = Object.entries(materials).find(([key, { scalars }]) => style && key.includes(style) && scalars?.hairMelanin !== undefined)?.[1].scalars ?? {};
  if (hairMelanin === undefined) return looks.slice(0, 3).map((n) => n * n);
  const amount = -Math.log(Math.max(1 - hairMelanin, 1e-4));
  const [brown, red] = [amount * (1 - hairRedness), amount * hairRedness];
  return [[0.506, 0.343], [0.841, 0.733], [1.653, 1.924]].map(([b, r]) => Math.exp(-5.89 * Math.sqrt(brown * b + red * r)));
}

/**
 * Swaps the export's skin for Unreal's originals, which export_textures.py saves in a "skin" folder beside the GLB. The export
 * photographs each material at 1024 pixels from low-detail copies, so freckles and pores are lost.
 */
export async function restoreSkin(document: Document, input: string): Promise<string[]> {
  const folder = join(dirname(input), "skin");
  if (!existsSync(folder)) return ["No skin folder beside the GLB, so her skin stays blurry. See docs/AVATAR.md."];
  const add = async (name: string, image: Sharp, quality: number) => document.createTexture(`${ORIGINAL}${name}`)
    .setImage(new Uint8Array(await image.webp({ quality, smartSubsample: true }).toBuffer())).setMimeType("image/webp");
  const find = (pattern: RegExp) => document.getRoot().listMaterials().find((m) => pattern.test(m.getName()));
  const done: string[] = [];
  const restore = async (what: string, material: Material | undefined, name: string, size: number) => {
    const file = (map: string) => join(folder, `T_${name}_${map}.png`);
    if (!material || !existsSync(file("BC_VT"))) return;
    const colour = sharp(file("BC_VT")).removeAlpha().resize(size, size, { withoutEnlargement: true });
    material.setBaseColorTexture(await add(`${name}_colour`, colour, 92));
    // Unreal's green axis points the other way.
    const { data, info } = await sharp(file("N_VT")).removeAlpha().resize(size, size).raw().toBuffer({ resolveWithObject: true });
    for (let i = 1; i < data.length; i += 3) data[i] = 255 - data[i];
    material.setNormalTexture(await add(`${name}_normal`, sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }), 92));
    // Red is occlusion in glTF but specular in Unreal, so occlusion stays the export's. Green is roughness in both.
    const old = material.getMetallicRoughnessTexture()?.getImage();
    if (old) {
      const half = size / 2;
      const roughness = await sharp(file("SRMF_VT")).removeAlpha().resize(half, half).raw().toBuffer();
      const mixed = await sharp(old).removeAlpha().resize(half, half).raw().toBuffer();
      for (let i = 1; i < mixed.length; i += 3) mixed[i] = Math.max(90, roughness[i]); // gaps in the map would sparkle
      const texture = await add(`${name}_roughness`, sharp(mixed, { raw: { width: half, height: half, channels: 3 } }), 88);
      if (material.getOcclusionTexture()) material.setOcclusionTexture(texture);
      material.setMetallicRoughnessTexture(texture);
    }
    done.push(what);
  };
  await restore("face", find(/^MI_Face_Skin/), "Head", 4096);
  await restore("body", find(/^MI_Body/), "Body", 2048);
  return done.length ? [`Restored Unreal's original skin detail on her ${done.join(" and ")}.`] : ["The skin folder has no textures that fit."];
}
/** Marks textures that are already compressed at their final size. */
export const ORIGINAL = "Original_";

/** The export script flips the shading maps of teeth and clothes, although Unreal has already turned them the glTF way. This undoes it. */
export async function fixNormals(document: Document, input: string): Promise<void> {
  if (!existsSync(join(dirname(input), "mh_materials.json"))) return;
  const flipped = new Set(document.getRoot().listMaterials().filter((m) => /^MI_(Teeth|WI_)/.test(m.getName())).map((m) => m.getNormalTexture()));
  for (const texture of flipped) {
    if (!texture) continue;
    const { data, info } = await sharp(texture.getImage()!).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 1; i < data.length; i += 3) data[i] = 255 - data[i];
    const image = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
    texture.setImage(new Uint8Array(image)).setMimeType("image/png");
  }
}
