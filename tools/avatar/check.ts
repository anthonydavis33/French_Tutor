import type { Document } from "@gltf-transform/core";
import { length, normalize, position, rotationOf, sub, type Mat4 } from "./math.ts";
import { ARKIT, BONES, targetBone, VISEMES } from "./rig.ts";

export interface Report { problems: string[]; warnings: string[]; facts: string[] }
const MIB = 1024 ** 2;

/** Says whether TalkingHead can use an avatar, and whether it suits the web. */
export function check(document: Document, bytes: number): Report {
  const root = document.getRoot();
  const problems: string[] = [];
  const warnings: string[] = [];
  const nodes = root.listNodes();
  const bones = new Map(nodes.map((node) => [node.getName().replace(/^mixamorig:?/, ""), node]));

  const missing = BONES.filter((bone) => !bones.has(bone));
  const foreign = nodes.filter((node) => !bones.has(targetBone(node.getName()) ?? "") && targetBone(node.getName()));
  if (missing.length) {
    problems.push(`Missing bones: ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? ` and ${missing.length - 8} more` : ""}.` +
      (foreign.length ? " It has Unreal bone names, so run the converter first." : ""));
  }
  if (!nodes.some((node) => node.getName() === "Armature")) warnings.push('The root object is not called "Armature".');
  if (root.listSkins().length > 1 && new Set(root.listSkins().flatMap((s) => s.listJoints())).size > root.listSkins()[0].listJoints().length) {
    problems.push("It has more than one skeleton, so parts of it would not move. Run the converter first.");
  }

  const shapes = new Set(root.listMeshes().flatMap((mesh) => (mesh.getExtras().targetNames as string[] | undefined) ?? []));
  const visemes = Object.keys(VISEMES).filter((name) => name !== "viseme_sil" && !shapes.has(name)); // silence is an empty shape
  if (visemes.length) problems.push(`Missing speech shapes: ${visemes.join(", ")}. The converter can build these from ARKit shapes.`);
  const arkit = ARKIT.filter((name) => !shapes.has(name));
  if (arkit.length) (arkit.length > 10 ? problems : warnings).push(`Missing face shapes: ${arkit.join(", ")}.`);

  if (!missing.length) {
    const at = (bone: string) => position(bones.get(bone)!.getWorldMatrix() as Mat4);
    const eyes = at("LeftEye")[1];
    if (eyes < 1.2 || eyes > 2.1) problems.push(`Her eyes are ${eyes.toFixed(2)} m above the ground. Expected 1.2 to 2.1.`);
    const toes = normalize(sub(at("LeftToeBase"), at("LeftFoot")));
    if (toes[2] < 0.3) problems.push("She does not face forwards (+Z).");
    const loose = root.listNodes().filter((node) => node.getMesh() && !node.getSkin()).map((node) => node.getName());
    if (loose.length) warnings.push(`Not attached to the skeleton: ${loose.join(", ")}.`);
    if (length(sub(at("LeftArm"), at("LeftForeArm"))) < 0.05 || rotationOf(bones.get("Hips")!.getWorldMatrix() as Mat4).some(Number.isNaN)) {
      problems.push("The skeleton looks broken.");
    }
  }

  const triangles = nodes.reduce((sum, node) => sum + (node.getMesh()?.listPrimitives() ?? [])
    .reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION")!.getCount()) / 3, 0), 0);
  const textures = root.listTextures().map((texture) => ({ name: texture.getName() || texture.getURI(), size: texture.getSize() ?? [0, 0] }));
  const memory = textures.reduce((sum, { size }) => sum + size[0] * size[1] * 4 * (4 / 3), 0);
  const large = textures.filter(({ size }) => Math.max(...size) > 2048);
  if (bytes > 25 * MIB) problems.push(`The file is ${(bytes / MIB).toFixed(1)} MiB. Cloudflare's limit is 25.`);
  else if (bytes > 12 * MIB) warnings.push(`The file is ${(bytes / MIB).toFixed(1)} MiB, which is slow to load on a phone.`);
  if (triangles > 150_000) warnings.push(`${Math.round(triangles / 1000)}k triangles is a lot for a phone. Under 100k is safer.`);
  if (large.length) warnings.push(`Textures over 2048 pixels: ${large.map((t) => t.name).join(", ")}.`);
  return {
    problems, warnings,
    facts: [
      `${(bytes / MIB).toFixed(1)} MiB, ${Math.round(triangles / 1000)}k triangles, ${root.listMeshes().length} meshes`,
      `${shapes.size} face shapes, ${textures.length} textures using about ${Math.round(memory / MIB)} MiB of graphics memory`,
    ],
  };
}
