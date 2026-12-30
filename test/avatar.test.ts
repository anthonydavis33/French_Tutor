import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Document } from "@gltf-transform/core";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { check } from "../tools/avatar/check.ts";
import { referenceRig } from "../tools/avatar/cli.ts";
import { convert, readRig } from "../tools/avatar/convert.ts";
import { invert, multiply, position, type Mat4 } from "../tools/avatar/math.ts";
import { restoreHair, restoreSkin, strandColour } from "../tools/avatar/metahuman.ts";
import { ARKIT, BONES, helperBone, shapeName, targetBone, VISEMES } from "../tools/avatar/rig.ts";

const rig = referenceRig();
const UNREAL: Record<string, string> = {
  Hips: "pelvis", Spine: "spine_01", Spine1: "spine_03", Spine2: "spine_05", Neck: "neck_01", Head: "head",
};
for (const [side, s] of [["Left", "l"], ["Right", "r"]]) {
  Object.assign(UNREAL, {
    [`${side}Eye`]: `FACIAL_${s.toUpperCase()}_Eye`, [`${side}Shoulder`]: `clavicle_${s}`, [`${side}Arm`]: `upperarm_${s}`,
    [`${side}ForeArm`]: `lowerarm_${s}`, [`${side}Hand`]: `hand_${s}`, [`${side}UpLeg`]: `thigh_${s}`, [`${side}Leg`]: `calf_${s}`,
    [`${side}Foot`]: `foot_${s}`, [`${side}ToeBase`]: `ball_${s}`,
  });
  for (const finger of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
    for (const n of [1, 2, 3]) UNREAL[`${side}Hand${finger}${n}`] = `${finger.toLowerCase()}_0${n}_${s}`;
  }
}
const FACE = [[0, 1.6, 0.1], [0.05, 1.6, 0.1], [0, 1.55, 0.12]].flat();
const HAND = [[0.6, 1, 0], [0.62, 1, 0], [0.6, 1.02, 0]].flat();
const HAIR = [[0, 1.75, 0], [0.05, 1.75, 0], [0, 1.8, 0]].flat();
const FLOOR = [[0, 0, 0], [0.1, 0, 0], [0, 0, 0.1]].flat();

/** A tiny MetaHuman-like export: Unreal names, centimetres, facing +X, a separate face skeleton and loose hair. */
function metahuman(shapes = ARKIT.filter((name) => name !== "tongueOut"), jawBone = "FACIAL_C_Jaw") {
  const document = new Document();
  const buffer = document.createBuffer();
  const place: Mat4 = [0, 0, -100, 0, 0, 100, 0, 0, 100, 0, 0, 0, 0, 0, 0, 1];
  const scene = document.createScene();
  const vec3 = (values: number[]) => document.createAccessor().setType("VEC3").setArray(new Float32Array(values)).setBuffer(buffer);
  const top = document.createNode("root").setMatrix(place as never);
  scene.addChild(top);
  const skeleton = (names: string[], extra?: string) => {
    const skin = document.createSkin();
    const inverse: number[] = [];
    for (const bone of names) {
      const node = document.createNode(UNREAL[bone]).setMatrix(rig[bone] as never);
      top.addChild(node);
      skin.addJoint(node);
      inverse.push(...invert(rig[bone]));
      if (bone === "Head" && extra) {
        const jaw = document.createNode(extra);
        node.addChild(jaw);
        skin.addJoint(jaw);
        inverse.push(...invert(rig[bone]));
      }
    }
    return skin.setInverseBindMatrices(document.createAccessor().setType("MAT4").setArray(new Float32Array(inverse)).setBuffer(buffer));
  };
  const mesh = (name: string, points: number[], skin?: ReturnType<typeof skeleton>, joint = 0) => {
    const primitive = document.createPrimitive().setAttribute("POSITION", vec3(points)).setAttribute("NORMAL", vec3([0, 0, 1, 0, 0, 1, 0, 0, 1]));
    if (skin) {
      primitive.setAttribute("JOINTS_0", document.createAccessor().setType("VEC4").setArray(new Uint16Array([joint, 0, 0, 0, joint, 0, 0, 0, joint, 0, 0, 0])).setBuffer(buffer));
      primitive.setAttribute("WEIGHTS_0", document.createAccessor().setType("VEC4").setArray(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])).setBuffer(buffer));
    }
    const node = document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive));
    if (skin) node.setSkin(skin);
    top.addChild(node);
    return { node, primitive };
  };
  const bodyBones = BONES.filter((bone) => !bone.endsWith("Eye"));
  const body = skeleton(bodyBones);
  mesh("Hand", HAND, body, bodyBones.indexOf("LeftHand"));
  mesh("Shoes", FLOOR, body, bodyBones.indexOf("LeftFoot"));
  const face = mesh("Face", FACE, skeleton(["Spine2", "Neck", "Head", "LeftEye", "RightEye"], jawBone), 3);
  shapes.forEach((name) => face.primitive.addTarget(document.createPrimitiveTarget(name)
    .setAttribute("POSITION", vec3(name === "jawOpen" ? [0, -0.02, 0, 0, 0, 0, 0, 0, 0] : [0, 0, 0.01, 0, 0, 0, 0, 0, 0]))));
  face.node.getMesh()!.setExtras({ targetNames: shapes });
  mesh("Hair", HAIR);
  return document;
}
const primitiveOf = (document: Document, name: string) =>
  document.getRoot().listNodes().find((node) => node.getName() === name)!.getMesh()!.listPrimitives()[0];
const close = (actual: ArrayLike<number>, expected: ArrayLike<number>, digits = 3) =>
  Array.from(expected).forEach((n, i) => expect(actual[i]).toBeCloseTo(n, digits));

describe("avatar converter", () => {
  it("rejects a raw export and accepts the converted one", () => {
    const document = metahuman();
    expect(check(document, 1000).problems.join(" ")).toMatch(/Unreal bone names.*more than one skeleton.*speech shapes/);
    convert(document, rig);
    expect(check(document, 1000)).toMatchObject({ problems: [], warnings: [] });
  });

  it("restores size, direction, skeleton and vertex positions", () => {
    const document = metahuman();
    const hips = position(rig.Hips);
    convert(document, rig);
    const made = readRig(document);
    for (const bone of BONES) {
      // The skeleton is centred on the hips; rotations match the reference because the pose does.
      close(position(made[bone]), position(rig[bone]).map((n, i) => (i === 1 ? n : n - hips[i])));
      close(made[bone].slice(0, 12), rig[bone].slice(0, 12), 2);
    }
    const expected = (points: number[]) => points.map((n, i) => (i % 3 === 1 ? n : n - hips[i % 3]));
    for (const [name, points] of [["Face", FACE], ["Hand", HAND], ["Hair", HAIR]] as const) {
      close(primitiveOf(document, name).getAttribute("POSITION")!.getArray()!, expected(points));
      close(primitiveOf(document, name).getAttribute("NORMAL")!.getArray()!, [0, 0, 1]);
    }
  });

  it("binds every vertex so the rest pose does not move", () => {
    const document = metahuman();
    convert(document, rig);
    const skin = document.getRoot().listSkins()[0];
    skin.listJoints().forEach((joint, i) => {
      close(multiply(joint.getWorldMatrix() as Mat4, skin.getInverseBindMatrices()!.getElement(i, [])), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    });
    const joint = (name: string) => BONES[primitiveOf(document, name).getAttribute("JOINTS_0")!.getElement(0, [])[0]];
    expect([joint("Hand"), joint("Face"), joint("Hair")]).toEqual(["LeftHand", "Head", "Head"]); // the jaw bone folds into the head
  });

  it("builds speech shapes from ARKit ones and says what is missing", () => {
    const document = metahuman();
    const notes = convert(document, rig).join("\n");
    expect(notes).toContain("These face shapes do nothing in this file: tongueOut.");
    expect(notes).toContain('"Hair" was not attached to a bone');
    const names = document.getRoot().listNodes().find((node) => node.getName() === "Face")!.getMesh()!.getExtras().targetNames as string[];
    const target = primitiveOf(document, "Face").listTargets()[names.indexOf("viseme_aa")];
    close(target.getAttribute("POSITION")!.getArray()!, [0, -0.013, 0.002]); // 0.65 of jawOpen and 0.1 of each mouthLowerDown
    expect(names).toEqual(expect.arrayContaining([...ARKIT, ...Object.keys(VISEMES)]));
  });

  it("uses lip shapes made for MetaHuman faces only on MetaHumans", () => {
    const jawInU = (isMetaHuman: boolean) => {
      const document = metahuman();
      if (!isMetaHuman) for (const node of document.getRoot().listNodes()) node.setName(node.getName().replace("FACIAL_", "Bone_"));
      convert(document, rig);
      const mesh = document.getRoot().listNodes().find((node) => node.getName() === "Face")!.getMesh()!;
      const at = (mesh.getExtras().targetNames as string[]).indexOf("viseme_U");
      return mesh.listPrimitives()[0].listTargets()[at].getAttribute("POSITION")!.getArray()![1];
    };
    expect(jawInU(true)).toBeCloseTo(-0.003, 5); // 0.15 of jawOpen
    expect(jawInU(false)).toBeCloseTo(0, 5);
  });

  it("lowers the tongue with the jaw and shades only the mouth", () => {
    const jawDrop = (document: Document) => {
      convert(document, rig);
      const mesh = document.getRoot().listNodes().find((node) => node.getName() === "Face")!.getMesh()!;
      const at = (mesh.getExtras().targetNames as string[]).indexOf("jawOpen");
      const face = mesh.listPrimitives()[0];
      return { drop: face.listTargets()[at].getAttribute("POSITION")!.getArray()![1], shaded: !!face.getAttribute("COLOR_0") };
    };
    const skin = jawDrop(metahuman());
    expect(skin.drop).toBeCloseTo(-0.02, 5);
    expect(skin.shaded).toBe(false);
    const tongue = jawDrop(metahuman(undefined, "FACIAL_C_Tongue1"));
    expect(tongue.drop).toBeCloseTo(-0.032, 5);
    expect(tongue.shaded).toBe(true);
  });

  it("gives the tongue shapes of its own, and nothing else", () => {
    const moves = (document: Document) => {
      convert(document, rig);
      const mesh = document.getRoot().listNodes().find((node) => node.getName() === "Face")!.getMesh()!;
      const names = mesh.getExtras().targetNames as string[];
      return ["tongueTip", "tongueTeeth", "tongueBack"].map((name) => names.includes(name)
        && [...mesh.listPrimitives()[0].listTargets()[names.indexOf(name)].getAttribute("POSITION")!.getArray()!].some((n) => Math.abs(n) > 0.001));
    };
    expect(moves(metahuman())).toEqual([false, false, false]);
    expect(moves(metahuman(undefined, "FACIAL_C_Tongue1"))).toContain(true);
  });

  it("drops pieces that are fully transparent", () => {
    const document = metahuman();
    primitiveOf(document, "Shoes").setMaterial(document.createMaterial("M_Hide").setAlphaMode("MASK").setBaseColorFactor([1, 1, 1, 0]));
    convert(document, rig);
    expect(document.getRoot().listNodes().some((node) => node.getName() === "Shoes")).toBe(false);
  });

  it("gives hair its transparency back from the strand map", async () => {
    const folder = mkdtempSync(join(tmpdir(), "avatar-"));
    try {
      mkdirSync(join(folder, "textures"));
      await sharp(Buffer.from([255, 0, 128, 0, 0, 128]), { raw: { width: 2, height: 1, channels: 3 } }).png().toFile(join(folder, "textures/Bob.png"));
      const entry = (name: string, stem: string) => ({ material_name: name, params: { base_color: [0.2, 0.1, 0.05, 1], alpha_stem: stem }, textures: {} });
      writeFileSync(join(folder, "mh_materials.json"), JSON.stringify({ materials: [entry("Hair_Bob", "Bob"), entry("Hair_Lost", "Lost")] }));
      const document = new Document();
      const material = document.createMaterial("Hair_Bob");
      document.createMaterial("Hair_Lost");
      const notes = await restoreHair(document, join(folder, "camille.glb"));
      expect(notes).toEqual(["Restored the transparency of her hair.", "No strand map for Hair_Lost, so it stays solid."]);
      expect(material.getAlphaMode()).toBe("MASK");
      const pixels = await sharp(material.getBaseColorTexture()!.getImage()!).raw().toBuffer();
      expect([pixels[3], pixels[7]]).toEqual([255, 0]);
      expect(await restoreHair(document, join(folder, "textures/other.glb"))).toEqual([]);
    } finally { rmSync(folder, { recursive: true }); }
  });

  it("keeps the direction and colour of strands, so that the app can light them", async () => {
    const folder = mkdtempSync(join(tmpdir(), "avatar-"));
    try {
      for (const name of ["03-glb/textures", "01-glb/textures"]) mkdirSync(join(folder, name), { recursive: true });
      const map = (file: string, pixels: number[]) => sharp(Buffer.from(pixels), { raw: { width: 2, height: 1, channels: 3 } }).png().toFile(join(folder, file));
      await map("03-glb/textures/Hair_Bob_CardsAtlas_Attribute.png", [255, 0, 128, 0, 0, 128]);
      await map("01-glb/textures/Hair_Bob_CardsAtlas_Tangent.png", [200, 10, 128, 60, 10, 128]);
      const name = "Hair_Bob_CardsMesh_Mat";
      writeFileSync(join(folder, "03-glb/mh_materials.json"), JSON.stringify({ materials: [{ material_name: name, params: { base_color: [0.2, 0.1, 0.05, 1], alpha_stem: "Hair_Bob_CardsAtlas_Attribute" }, textures: {} }] }));
      const document = new Document();
      const material = document.createMaterial(name);
      await restoreHair(document, join(folder, "03-glb/camille.glb"));
      expect(material.getExtras()).toEqual({ strands: true });
      expect([...(await sharp(material.getNormalTexture()!.getImage()!).raw().toBuffer())]).toEqual([200, 10, 128, 60, 10, 128]);
      const colour = (melanin: number) => {
        writeFileSync(join(folder, "01-glb/mh_manifest.json"), JSON.stringify({ groom_materials: { MI_Hair_Bob_Hair: { scalars: { hairMelanin: melanin, hairRedness: 0.3 } } } }));
        return strandColour(join(folder, "03-glb"), name, []);
      };
      const [fair, dark] = [colour(0.1), colour(0.8)];
      fair.forEach((n, i) => expect(n).toBeGreaterThan(dark[i]));
      expect(dark[0]).toBeGreaterThan(dark[2]); // brown, not blue
    } finally { rmSync(folder, { recursive: true }); }
  });

  it("uses the original skin when it is beside the file", async () => {
    const folder = mkdtempSync(join(tmpdir(), "avatar-"));
    try {
      const document = new Document();
      const material = document.createMaterial("MI_Face_Skin_Baked");
      expect((await restoreSkin(document, join(folder, "camille.glb"))).join()).toContain("No skin folder");
      mkdirSync(join(folder, "skin"));
      const flat = (r: number, g: number, b: number) => sharp({ create: { width: 8, height: 8, channels: 3, background: { r, g, b } } }).png();
      material.setMetallicRoughnessTexture(document.createTexture().setImage(new Uint8Array(await flat(250, 10, 0).toBuffer())));
      for (const [map, r, g, b] of [["BC", 200, 120, 100], ["N", 128, 60, 250], ["SRMF", 90, 170, 0]] as const) {
        await flat(r, g, b).toFile(join(folder, `skin/T_Head_${map}_VT.png`));
      }
      expect(await restoreSkin(document, join(folder, "camille.glb"))).toEqual(["Restored Unreal's original skin detail on her face."]);
      const pixel = async (image: Uint8Array | null) => [...(await sharp(image!).removeAlpha().raw().toBuffer()).subarray(0, 3)];
      const near = (actual: number[], expected: number[]) => expected.forEach((n, i) => expect(Math.abs(actual[i] - n)).toBeLessThan(4));
      near(await pixel(material.getBaseColorTexture()!.getImage()), [200, 120, 100]);
      near(await pixel(material.getNormalTexture()!.getImage()), [128, 195, 250]); // green turned around
      near(await pixel(material.getMetallicRoughnessTexture()!.getImage()), [250, 170, 0]); // new roughness, old occlusion
    } finally { rmSync(folder, { recursive: true }); }
  }, 30000);

  it("merges a bone without a known parent into the nearest bone, not the hips", () => {
    const document = metahuman();
    const nodes = document.getRoot().listNodes();
    const eye = nodes.find((node) => node.getName() === "FACIAL_L_Eye")!; // the face is bound to the jaw, so move that
    const jaw = nodes.find((node) => node.getName() === "FACIAL_C_Jaw")!;
    nodes.find((node) => node.getName() === "root")!.addChild(jaw.setName("unknown").setMatrix(eye.getMatrix()));
    expect(convert(document, rig).join()).toContain("unknown to LeftEye");
  });

  it("explains files it cannot use", () => {
    expect(() => convert(metahuman([]), rig)).toThrow("No ARKit face shapes");
    expect(() => convert(new Document(), rig)).toThrow("no skeleton");
    const partial = metahuman();
    partial.getRoot().listNodes().find((node) => node.getName() === "hand_l")!.setName("other");
    expect(() => convert(partial, rig)).toThrow("Bones not found: LeftHand.");
  });

  it("knows where Unreal's helper bones belong", () => {
    expect(["upperarm_twist_02_l", "calf_twist_01_r", "FACIAL_C_Jaw", "root"].map(helperBone)).toEqual(["LeftArm", "RightLeg", "Head", "Hips"]);
  });

  it("knows common spellings", () => {
    expect([shapeName("EyeBlinkLeft"), shapeName("eyeBlink_L"), shapeName("jawopen"), shapeName("CTRL_expressions")])
      .toEqual(["eyeBlinkLeft", "eyeBlinkLeft", "jawOpen", undefined]);
    expect([targetBone("mixamorig:LeftArm"), targetBone("head.001"), targetBone("spine_02")]).toEqual(["LeftArm", "Head", undefined]);
  });
});
