/**
 * Turns "hand here, palm facing there" into joint rotations. Everything is measured from the middle of her shoulders:
 * x to her left, y up, z towards the viewer.
 */
export type Vec = [number, number, number];
export type Quat = [number, number, number, number];
/** Places are for an arm of 0.5 m from shoulder to wrist and are scaled to hers. x counts outwards on either side. */
export interface Hand { at: Vec; /** Where the fingers point. */ fingers: Vec; /** Where the palm faces. */ palm: Vec; /** 0 flat to 1 fist. */ curl: number; /** Thumb and forefinger together, 0 to 1. */ pinch: number }

const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const size = (a: Vec) => Math.hypot(...a);
const unit = (a: Vec): Vec => scale(a, 1 / (size(a) || 1));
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

/** Rotations of the upper arm, forearm and hand, each as seen from the chest. */
export function reach({ side, shoulder, upper, fore }: Arm, hand: Hand): { arm: Quat; foreArm: Quat; hand: Quat; elbow: Vec; wrist: Vec } {
  const outward = ([x, y, z]: Vec): Vec => [x * side, y, z];
  const total = upper + fore;
  const wanted = add(scale(outward(hand.at), total / 0.5), shoulder, -1);
  const far = Math.min(total * 0.98, Math.max(Math.abs(upper - fore) + 0.05 * total, size(wanted)));
  const to = unit(wanted);
  // The elbow hangs down, a little out from the body and behind the hand.
  const pole = square(outward([0.45, -1, -0.35]), to);
  const along = (upper ** 2 + far ** 2 - fore ** 2) / (2 * far);
  const elbow = add(scale(to, along), pole, Math.sqrt(Math.max(0, upper ** 2 - along ** 2)));
  const wrist = scale(to, far);
  const [up, front] = [unit(elbow), unit(add(wrist, elbow, -1))];
  const hinge = scale(unit(cross(up, front)), side); // elbows bend around z, in opposite directions left and right
  const straight = facing(front, square(hinge, front));
  const fingers = unit(outward(hand.fingers));
  const held = facing(fingers, square(outward(hand.palm), fingers));
  // Turning the palm happens along the whole forearm, not only at the wrist.
  const [, y, , w] = times(conjugate(straight), held);
  let twist = 2 * Math.atan2(y, w);
  if (twist > Math.PI) twist -= 2 * Math.PI;
  if (twist < -Math.PI) twist += 2 * Math.PI;
  const foreArm = times(straight, [0, Math.sin(twist * 0.3), 0, Math.cos(twist * 0.3)]);
  return { arm: facing(up, square(hinge, up)), foreArm, hand: held, elbow: add(shoulder, elbow), wrist: add(shoulder, wrist) };
}

/** Finger joints as x, y and z angles. The thumb and forefinger meet when she pinches. */
export function fingerAngles(side: 1 | -1, { curl, pinch }: Hand): Record<string, Vec> {
  const out: Record<string, Vec> = {};
  const mix = (a: Vec, b: Vec): Vec => add(a, add(b, a, -1), pinch);
  const set = (name: string, [x, y, z]: Vec) => { out[name] = [x, y * side, z * side]; };
  ["Index", "Middle", "Ring", "Pinky"].forEach((name, i) => {
    const bend = 0.12 + i * 0.05 + curl * (0.9 + i * 0.08);
    const fan = (1 - curl) * [0.07, 0, -0.06, -0.14][i];
    const open: Vec[] = [[bend, 0, -fan], [bend * 1.15, 0, 0], [bend * 0.7, 0, 0]];
    const touch: Vec[] = [[0.8, -0.086, -0.091], [1.12, -0.046, -0.074], [0.56, -0.013, -0.043]];
    open.forEach((angles, n) => set(`${name}${n + 1}`, i ? angles : mix(angles, touch[n])));
  });
  set("Thumb1", mix([0.4, 0, 0.4], [0.7, 0.445, 0.9]));
  set("Thumb2", mix([0, 0, -0.2 - curl * 0.4], [-0.31, -0.04, -0.94]));
  set("Thumb3", mix([0, 0, -curl * 0.4], [-0.37, 0.024, -0.39]));
  return out;
}
export const fromAngles = ([x, y, z]: Vec): Quat => {
  const about = (axis: number, angle: number) => { const q: Quat = [0, 0, 0, Math.cos(angle / 2)]; q[axis] = Math.sin(angle / 2); return q; };
  return times(times(about(0, x), about(1, y)), about(2, z));
};
