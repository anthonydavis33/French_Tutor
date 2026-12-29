import type { Mat4 } from "./math.ts";

const SIDES = [["Left", "l"], ["Right", "r"]] as const;
const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"];

/** The Mixamo-style skeleton TalkingHead animates: each bone and its parent. */
export const PARENT: Record<string, string> = { Hips: "", Spine: "Hips", Spine1: "Spine", Spine2: "Spine1", Neck: "Spine2", Head: "Neck" };
/** Bones that follow a limb, so their direction differs between an A-pose and a T-pose. Each points at its next bone. */
export const LIMB: Record<string, string> = {};
/** Unreal (MetaHuman) bone names, in lower case. Several can end up in one bone. */
const UNREAL: Record<string, string> = {
  pelvis: "Hips", spine_01: "Spine", spine_03: "Spine1", spine_05: "Spine2", neck_01: "Neck", head: "Head",
};
for (const [side, s] of SIDES) {
  Object.assign(PARENT, {
    [`${side}Eye`]: "Head", [`${side}Shoulder`]: "Spine2", [`${side}Arm`]: `${side}Shoulder`, [`${side}ForeArm`]: `${side}Arm`,
    [`${side}Hand`]: `${side}ForeArm`, [`${side}UpLeg`]: "Hips", [`${side}Leg`]: `${side}UpLeg`, [`${side}Foot`]: `${side}Leg`,
    [`${side}ToeBase`]: `${side}Foot`,
  });
  Object.assign(LIMB, {
    [`${side}Arm`]: `${side}ForeArm`, [`${side}ForeArm`]: `${side}Hand`, [`${side}Hand`]: `${side}HandMiddle1`,
    [`${side}UpLeg`]: `${side}Leg`, [`${side}Leg`]: `${side}Foot`,
  });
  Object.assign(UNREAL, {
    [`facial_${s}_eye`]: `${side}Eye`, [`clavicle_${s}`]: `${side}Shoulder`, [`upperarm_${s}`]: `${side}Arm`,
    [`lowerarm_${s}`]: `${side}ForeArm`, [`hand_${s}`]: `${side}Hand`, [`thigh_${s}`]: `${side}UpLeg`,
    [`calf_${s}`]: `${side}Leg`, [`foot_${s}`]: `${side}Foot`, [`ball_${s}`]: `${side}ToeBase`,
  });
  for (const finger of FINGERS) {
    for (const n of [1, 2, 3]) {
      const bone = `${side}Hand${finger}${n}`;
      PARENT[bone] = n === 1 ? `${side}Hand` : `${side}Hand${finger}${n - 1}`;
      LIMB[bone] = n < 3 ? `${side}Hand${finger}${n + 1}` : "";
      UNREAL[`${finger.toLowerCase()}_0${n}_${s}`] = bone;
    }
  }
}
/** Parents come before children. */
export const BONES = Object.keys(PARENT).sort((a, b) => depth(a) - depth(b));
function depth(bone: string): number { return bone ? 1 + depth(PARENT[bone]) : 0; }

/** The target bone with this exact name, whatever the source calls it, or undefined. */
export function targetBone(name: string): string | undefined {
  const clean = name.replace(/^mixamorig\d*:?/i, "").replace(/\.\d{3}$/, ""); // Blender adds .001 to duplicates
  return clean in PARENT ? clean : UNREAL[clean.toLowerCase()];
}

/** The bone that an Unreal helper bone belongs to: upperarm_twist_01_l goes with the upper arm, and FACIAL_ bones with the head. */
export function helperBone(name: string): string | undefined {
  const clean = name.toLowerCase().replace(/\.\d{3}$/, "");
  if (clean.startsWith("facial_")) return "Head";
  if (clean === "root") return "Hips";
  const [, limb, side] = clean.match(/^([a-z]+)_.*_([lr])$/) ?? [];
  return limb && UNREAL[`${limb}_${side}`];
}

/** Rest pose of the reference skeleton, as column-major world matrices. */
export type Rig = Record<string, Mat4>;

const BOTH = ["eyeBlink", "eyeLookDown", "eyeLookIn", "eyeLookOut", "eyeLookUp", "eyeSquint", "eyeWide", "mouthSmile", "mouthFrown",
  "mouthDimple", "mouthStretch", "mouthPress", "mouthLowerDown", "mouthUpperUp", "browDown", "browOuterUp", "cheekSquint", "noseSneer"];
export const ARKIT = [
  ...BOTH.flatMap((name) => [`${name}Left`, `${name}Right`]),
  "jawForward", "jawLeft", "jawRight", "jawOpen", "mouthClose", "mouthFunnel", "mouthPucker", "mouthLeft", "mouthRight",
  "mouthRollLower", "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper", "browInnerUp", "cheekPuff", "tongueOut",
];

/** "X" stands for the left and right shape together. */
const mix = (recipe: Record<string, number>) => Object.fromEntries(Object.entries(recipe).flatMap(([name, value]) =>
  name.endsWith("X") ? [[`${name.slice(0, -1)}Left`, value], [`${name.slice(0, -1)}Right`, value]] : [[name, value]]));

/** Speech shapes built from ARKit ones. Values from TalkingHead's build-visemes-from-arkit.py (MIT). */
export const VISEMES: Record<string, Record<string, number>> = {
  viseme_sil: {},
  viseme_aa: mix({ jawOpen: 0.6 }),
  viseme_E: mix({ mouthPressX: 0.8, mouthDimpleX: 1, jawOpen: 0.3 }),
  viseme_I: mix({ mouthPressX: 0.6, mouthDimpleX: 0.6, jawOpen: 0.2 }),
  viseme_O: mix({ mouthPucker: 1, jawForward: 0.6, jawOpen: 0.2 }),
  viseme_U: mix({ mouthFunnel: 1 }),
  viseme_PP: mix({ mouthRollLower: 0.8, mouthRollUpper: 0.8, mouthUpperUpX: 0.3 }),
  viseme_FF: mix({ mouthPucker: 1, mouthShrugUpper: 1, mouthLowerDownX: 0.2, mouthDimpleX: 1, mouthRollLower: 1 }),
  viseme_DD: mix({ mouthPressX: 0.8, mouthFunnel: 0.5, jawOpen: 0.2 }),
  viseme_SS: mix({ mouthPressX: 0.8, mouthLowerDownX: 0.5, jawOpen: 0.1 }),
  viseme_TH: mix({ mouthRollUpper: 0.6, jawOpen: 0.2, tongueOut: 0.4 }),
  viseme_CH: mix({ mouthPucker: 0.5, jawOpen: 0.2 }),
  viseme_RR: mix({ mouthPucker: 0.5, jawOpen: 0.2 }),
  viseme_kk: mix({ mouthLowerDownX: 0.4, mouthDimpleX: 0.3, mouthFunnel: 0.3, mouthPucker: 0.3, jawOpen: 0.15 }),
  viseme_nn: mix({ mouthLowerDownX: 0.4, mouthDimpleX: 0.3, mouthFunnel: 0.3, mouthPucker: 0.3, jawOpen: 0.15, tongueOut: 0.2 }),
};

/**
 * The mixes above show too much teeth on a MetaHuman, whose lips part when they roll in. These were chosen by eye:
 * lips shut for P, B and M; the lower lip under the upper teeth for F and V; clearly rounded for O, OU, CH and J.
 */
export const METAHUMAN_VISEMES: typeof VISEMES = {
  viseme_sil: {},
  viseme_aa: mix({ jawOpen: 0.65, mouthLowerDownX: 0.1 }),
  viseme_E: mix({ jawOpen: 0.35, mouthStretchX: 0.25, mouthSmileX: 0.1 }),
  viseme_I: mix({ jawOpen: 0.15, mouthStretchX: 0.35, mouthSmileX: 0.2 }),
  viseme_O: mix({ jawOpen: 0.4, mouthFunnel: 0.35, mouthPucker: 0.45 }),
  viseme_U: mix({ jawOpen: 0.15, mouthPucker: 1.6, mouthShrugLower: 0.6 }),
  viseme_PP: mix({ mouthRollLower: 0.4, mouthRollUpper: 0.4, mouthShrugLower: 0.5 }),
  viseme_FF: mix({ mouthRollLower: 0.7, mouthUpperUpX: 0.15 }),
  viseme_DD: mix({ jawOpen: 0.2, mouthLowerDownX: 0.1 }),
  viseme_SS: mix({ jawOpen: 0.08, mouthStretchX: 0.3, mouthLowerDownX: 0.1 }),
  viseme_TH: mix({ jawOpen: 0.22, mouthLowerDownX: 0.1 }),
  viseme_CH: mix({ jawOpen: 0.12, mouthFunnel: 0.35, mouthPucker: 0.4 }),
  viseme_RR: mix({ jawOpen: 0.25, mouthPucker: 0.25 }),
  viseme_kk: mix({ jawOpen: 0.3, mouthStretchX: 0.1 }),
  viseme_nn: mix({ jawOpen: 0.2, mouthStretchX: 0.1 }),
};

const SHAPES = new Map([...ARKIT, ...Object.keys(VISEMES), "mouthOpen", "mouthSmile", "eyesClosed", "eyesLookUp", "eyesLookDown"]
  .map((name) => [name.toLowerCase(), name]));
/** The standard spelling of a face shape, or undefined if the app has no use for it. Accepts EyeBlinkLeft and eyeBlink_L. */
export const shapeName = (name: string) => SHAPES.get(name.toLowerCase())
  ?? SHAPES.get(name.toLowerCase().replace(/_l$/, "left").replace(/_r$/, "right").replace(/_/g, ""));
