/**
 * Turns "hand here, palm facing there" into joint rotations. Everything is measured from the middle of her shoulders:
 * x to her left, y up, z towards the viewer.
 */
export type Vec = [number, number, number];
export type Quat = [number, number, number, number];
/** Places are for an arm of 0.5 m from shoulder to wrist and are scaled to hers. x counts outwards on either side. */
export interface Hand { at: Vec; /** Where the fingers point. */ fingers: Vec; /** Where the palm faces. */ palm: Vec; /** 0 flat to 1 fist. */ curl: number; /** Thumb and forefinger together, 0 to 1. */ pinch: number; /** Around the handle of a cup, 0 to 1. */ grip?: number; /** How far the elbow swings out from where it hangs, in radians. */ lift?: number; /** Something she holds, in metres from the wrist: across the hand, along the fingers, out of the palm. It gets where it should be even if her wrist cannot turn all the way. */ hold?: Vec; /** How strictly, 0 to 1. */ steady?: number; /** How much it lies on the table, 0 to 1. */ lay?: number }

export const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const size = (a: Vec) => Math.hypot(...a);
export const unit = (a: Vec): Vec => scale(a, 1 / (size(a) || 1));
/** The part of `a` that is square to `b`, with length 1. */
const square = (a: Vec, b: Vec): Vec => unit(add(a, b, -dot(a, b)));

export const conjugate = ([x, y, z, w]: Quat): Quat => [-x, -y, -z, w];
export const times = ([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat => [
  aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz,
];
export const rotate = (q: Quat, v: Vec): Vec => { const [x, y, z] = times(times(q, [...v, 0]), conjugate(q)); return [x, y, z]; };
/** The rotation that turns the y axis to `y` and the z axis to `z`. They must be square to each other. */
function facing(y: Vec, z: Vec): Quat {
  const x = cross(y, z);
  const trace = x[0] + y[1] + z[2];
  if (trace > 0) { const s = 2 * Math.sqrt(trace + 1); return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]); return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (y[1] > z[2]) { const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]); return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}

export interface Arm { side: 1 | -1; /** Where the upper arm begins. */ shoulder: Vec; upper: number; fore: number }

/** A round table, seen from between her shoulders, in metres. */
export interface Table { height: number; /** Where its edge is closest to her. */ edge: number; radius: number }
const THICK = [0.052, 0.036]; // from the middle of the forearm to its skin, at the elbow and at the wrist
const BEND = 1.15, SIDEWAYS = 0.4, TO_LITTLE_FINGER = 0.65; // radians that a relaxed wrist goes up or down, and to either side

/**
 * Rotations of the upper arm, forearm and hand, each as seen from the chest. `twist` is how far the hand turns around the
 * forearm. The skin has to spread it from the elbow to the wrist, as the two bones of a real forearm do.
 */
export function reach(arm: Arm, hand: Hand, table?: Table): Pose {
  let pose = solve(arm, hand, table);
  if (!hand.hold || !hand.steady) return pose;
  const [across, along, out] = hand.hold;
  const size = (arm.upper + arm.fore) / 0.5;
  const fingers = unit(hand.fingers), palm = square(hand.palm, fingers);
  const inHand = add(add(scale(cross(fingers, palm), across), fingers, along), palm, out);
  const goal = add(scale(hand.at, size), inHand);
  let at = hand.at;
  for (let i = 0; i < 5; i++) {
    const [x, y, z] = add(pose.wrist, rotate(pose.hand, [across * arm.side, along, out]));
    at = add(at, add(goal, [x * arm.side, y, z], -1), (0.9 * hand.steady) / size);
    pose = solve(arm, { ...hand, at }, table);
  }
  return pose;
}
interface Pose { arm: Quat; foreArm: Quat; twist: number; hand: Quat; elbow: Vec; wrist: Vec }

function solve({ side, shoulder, upper, fore }: Arm, hand: Hand, table?: Table): Pose {
  const outward = ([x, y, z]: Vec): Vec => [x * side, y, z];
  const total = upper + fore;
  const wanted = add(scale(outward(hand.at), total / 0.5), shoulder, -1);
  const far = Math.min(total * 0.98, Math.max(Math.abs(upper - fore) + 0.05 * total, size(wanted)));
  const to = unit(wanted);
  const wrist = scale(to, far);
  // The elbow hangs down, a little out from the body and behind the hand. Over a table it swings out until the forearm clears it.
  const hanging = square(outward([0.45, -1, -0.35]), to);
  const swing = cross(to, hanging);
  const turn = Math.sign(dot(swing, outward([1, 0.4, 0]))) || 1;
  const along = (upper ** 2 + far ** 2 - fore ** 2) / (2 * far);
  const bent = Math.sqrt(Math.max(0, upper ** 2 - along ** 2));
  const elbowAt = (angle: number) => add(scale(to, along), add(scale(hanging, Math.cos(angle)), swing, Math.sin(angle) * turn), bent);
  let angle = hand.lift ?? 0;
  if (table) {
    const most = 1.1; // further out looks like she is pushing herself up
    const blocked = (a: number) => sinks(add(shoulder, elbowAt(a)), add(shoulder, wrist), table);
    if (angle < most && blocked(angle) > 0) {
      let [low, high] = [angle, most];
      for (let i = 0; i < 12; i++) { const middle = (low + high) / 2; if (blocked(middle) > 0) low = middle; else high = middle; }
      angle = high;
    }
  }
  const elbow = elbowAt(angle);
  const [up, front] = [unit(elbow), unit(add(wrist, elbow, -1))];
  const hinge = scale(unit(cross(up, front)), side); // elbows bend around z, in opposite directions left and right
  const foreArm = facing(front, square(hinge, front));
  const fingers = unit(outward(hand.fingers));
  const [, y, , w] = times(conjugate(foreArm), facing(fingers, square(outward(hand.palm), fingers)));
  let twist = 2 * Math.atan2(y, w);
  if (twist > Math.PI) twist -= 2 * Math.PI;
  if (twist < -Math.PI) twist += 2 * Math.PI;
  // What is left after the turn is the bend of the wrist. Keep it within what a wrist can do.
  const turned = times(foreArm, about(1, twist));
  const [a, b, c] = rotate(conjugate(turned), fingers);
  const bend = soft(Math.atan2(c, b), BEND), sideways = Math.atan2(a, Math.hypot(b, c));
  const lean = soft(sideways, sideways * side > 0 ? TO_LITTLE_FINGER : SIDEWAYS);
  const held = times(turned, times(about(0, bend), about(2, -lean)));
  return { arm: facing(up, square(hinge, up)), foreArm, twist, hand: held, elbow: add(shoulder, elbow), wrist: add(shoulder, wrist) };
}

/** Points around the hand: across it, along the fingers, out of the palm. In metres from the wrist, for a hand of usual size. */
const OUTLINE: Vec[] = [[0, 0, 0.026], [0, 0, -0.026], [0.03, 0, 0], [-0.03, 0, 0], [0.045, 0.085, 0.012], [-0.045, 0.085, 0.012], [0.04, 0.085, -0.014], [-0.04, 0.085, -0.014]];
/** How far the lowest part of a hand is below its wrist: a flat hand needs little room above a table, one on its edge needs more. */
export function drop({ fingers, palm, curl }: Pick<Hand, "fingers" | "palm" | "curl">): number {
  const along = unit(fingers), out = square(palm, along), across = cross(along, out);
  const tips: Vec[] = [-0.03, 0.03].map((x) => [x, 0.17 - 0.09 * curl, 0.02 + 0.17 * curl]);
  tips.push([-0.055, 0.112, 0.026 + 0.1 * Math.sin(0.4 * relaxed(curl))]); // the thumb
  return Math.max(...[...OUTLINE, ...tips].map(([x, y, z]) => -(across[1] * x + along[1] * y + out[1] * z)));
}

/** How deep the forearm goes into the table, in metres. Below zero it is clear. */
function sinks(elbow: Vec, wrist: Vec, { height, edge, radius }: Table): number {
  let worst = -1;
  const atWrist = Math.min(THICK[1], wrist[1] - height - 0.003); // the hand itself decides how low the wrist may lie
  for (let i = 0; i <= 10; i++) {
    const [x, y, z] = add(elbow, add(wrist, elbow, -1), i / 10);
    const inside = radius - Math.hypot(x, z - edge - radius); // fades in at the edge, so that the elbow never jumps
    if (inside > -0.05) worst = Math.max(worst, height + THICK[0] + (atWrist - THICK[0]) * (i / 10) - y - Math.max(0, -inside));
  }
  return worst;
}
/** Follows n, but gives way towards the end and never passes `most`. */
const soft = (n: number, most: number) => {
  const free = most * 0.6, over = Math.abs(n) - free;
  return over <= 0 ? n : Math.sign(n) * (free + (most - free) * Math.tanh(over / (most - free)));
};
const about = (axis: number, angle: number): Quat => { const q: Quat = [0, 0, 0, Math.cos(angle / 2)]; q[axis] = Math.sin(angle / 2); return q; };

/** 0 for a hand laid flat, with the thumb beside it, to 1 for a relaxed one, with the thumb in front of the palm. */
const relaxed = (curl: number) => Math.min(1, curl / 0.2);

/** Finger joints as x, y and z angles. The thumb and forefinger meet when she pinches. */
export function fingerAngles(side: 1 | -1, { curl, pinch, grip = 0 }: Hand): Record<string, Vec> {
  const out: Record<string, Vec> = {};
  const mix = (a: Vec, b: Vec): Vec => add(a, add(b, a, -1), pinch);
  const set = (name: string, [x, y, z]: Vec) => { out[name] = [x, y * side, z * side]; };
  ["Index", "Middle", "Ring", "Pinky"].forEach((name, i) => {
    const bend = (0.12 + i * 0.05) * (0.35 + 0.65 * relaxed(curl)) + curl * (0.9 + i * 0.08);
    const fan = (1 - curl) * [0.07, 0, -0.06, -0.14][i];
    const open: Vec[] = [[bend, 0, -fan], [bend * 1.15, 0, 0], [bend * 0.7, 0, 0]];
    const touch: Vec[] = [[0.8, -0.086, -0.091], [1.12, -0.046, -0.074], [0.56, -0.013, -0.043]];
    open.forEach((angles, n) => set(`${name}${n + 1}`, i ? angles : mix(angles, touch[n])));
  });
  set("Thumb1", mix([0.4 * relaxed(curl), 0, 0.4], [0.7, 0.445, 0.9]));
  set("Thumb2", mix([0, 0, -0.2 - curl * 0.4], [-0.31, -0.04, -0.94]));
  set("Thumb3", mix([0, 0, -curl * 0.4], [-0.37, 0.024, -0.39]));
  if (grip) {
    for (const [name, angles] of Object.entries(GRIP)) {
      const now = out[name];
      set(name, angles);
      out[name] = add(now, add(out[name], now, -1), grip);
    }
  }
  return out;
}
/** Forefinger and middle finger through the handle of a cup, the others below it, the thumb on top. */
const GRIP: Record<string, Vec> = {
  Index1: [0.87, 0, -0.06], Index2: [1.65, 0, 0], Index3: [0.55, 0, 0],
  Middle1: [1.02, 0, 0.02], Middle2: [1.6, 0, 0], Middle3: [0.65, 0, 0],
  Ring1: [1.22, 0, 0.12], Ring2: [1.65, 0, 0], Ring3: [0.75, 0, 0],
  Pinky1: [1.34, 0, 0.24], Pinky2: [1.6, 0, 0], Pinky3: [0.75, 0, 0],
  Thumb1: [0.13, 0.2, 0.3], Thumb2: [0, 0, -0.12], Thumb3: [0, 0, -0.22], // almost straight, along the top
};
/** The middle of what she grips, seen from her wrist, from where her forefinger begins and the length of its first bone. */
export function crook([x, y, z]: Vec, bone: number): Vec {
  const [bend, next] = [GRIP.Index1[0], GRIP.Index1[0] + GRIP.Index2[0]];
  const inwards = unit([0, Math.cos(next) - Math.cos(bend), Math.sin(next) - Math.sin(bend)]); // between the two bones
  return add([x, y + bone * Math.cos(bend), z + bone * Math.sin(bend)], inwards, 0.0192);
}
export const fromAngles = ([x, y, z]: Vec): Quat => {
  return times(times(about(0, x), about(1, y)), about(2, z));
};
