/**
 * Lays a hand on a table by its skin. Hands differ, so the skin is measured once, and on every picture the palm comes
 * down until it touches, and then each finger bends until it does.
 */
import { add, fromAngles, type Quat, rotate, times, type Vec } from "./arms.ts";

/** Points on the skin, in metres, each as seen from its own bone. */
export interface Finger { name: string; /** From the wrist to the first joint, and from each joint to the next. */ bones: [Vec, Vec, Vec]; skin: [Vec[], Vec[], Vec[]] }
export interface Skin { palm: Vec[]; fingers: Finger[] }

const PRESSED = 0.001; // flesh gives way a little
const LEAST = -0.4, MOST = 0.65; // radians that a finger may bend less or more than its shape says

const lowest = (points: Vec[], turn: Quat) => Math.min(...points.map((point) => rotate(turn, point)[1]));

/** How far the palm is above a table at this height. Below zero it is in it. */
export const palmGap = ({ palm }: Skin, wrist: Vec, hand: Quat, table: number) => wrist[1] + lowest(palm, hand) + PRESSED - table;

/** How far a finger is above the table. */
export function fingerGap({ bones, skin }: Finger, wrist: Vec, hand: Quat, angles: Vec[], table: number): number {
  let at = wrist, turn = hand, low = Infinity;
  bones.forEach((bone, i) => {
    at = add(at, rotate(turn, bone));
    turn = times(turn, fromAngles(angles[i]));
    if (skin[i].length) low = Math.min(low, at[1] + lowest(skin[i], turn));
  });
  return low + PRESSED - table;
}

/** Bends a finger until it touches the table. `much` is 0 for a hand in the air and 1 for one that lies down. */
export function settle(finger: Finger, wrist: Vec, hand: Quat, angles: Vec[], table: number, much: number): Vec[] {
  const share = finger.name === "Thumb" ? [1, 0, 0] : [1, 0.45, 0.2];
  const bent = (by: number) => angles.map(([x, y, z], i): Vec => [x + by * share[i], y, z]);
  let [low, high] = [LEAST, MOST];
  for (let i = 0; i < 9; i++) {
    const middle = (low + high) / 2;
    if (fingerGap(finger, wrist, hand, bent(middle), table) > 0) low = middle; else high = middle;
  }
  return bent(low * much);
}

/** The points that can touch something first: the furthest one in each of many directions. */
export function outermost(points: Vec[], directions = 60): Vec[] {
  const kept = new Set<Vec>();
  for (let i = 0; i < directions && points.length; i++) {
    const y = 1 - (2 * i + 1) / directions, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    const [dx, dy, dz] = [r * Math.cos(a), y, r * Math.sin(a)];
    let best = points[0], most = -Infinity;
    for (const point of points) {
      const far = point[0] * dx + point[1] * dy + point[2] * dz;
      if (far > most) { most = far; best = point; }
    }
    kept.add(best);
  }
  return [...kept];
}
