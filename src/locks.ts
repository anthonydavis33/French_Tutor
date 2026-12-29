import { add, conjugate, cross, dot, type Quat, rotate, scale, size, times, unit, type Vec } from "./arms.ts";

/** Where the head is, and how it is turned. */
export interface HeadAt { at: Vec; turn: Quat }

const SWINGS = [2.1, 1.6, 1.25]; // times per second, from the ears down to the tips
const DAMP = 0.2; // 1 would stop without swinging
const PUSH = 2.2; // people move their heads very little in conversation, so the hair feels each movement this much more
const FARTHEST = 0.06; // metres that a tip may be away from its place
const STEP = 1 / 120;

/**
 * Hair as a ring of hanging locks. Each lock is a short chain of points: the first is fixed to the head, the others follow it with
 * some delay, swing past, and settle. When she tilts her head they hang down, and they never go into her head or neck.
 */
export class Locks {
  private points: Vec[][] = [];
  private speeds: Vec[][] = [];
  private carried: Vec[][] = []; // how fast the head moves each point, without the jitter between pictures
  private start?: HeadAt;
  private last?: HeadAt;
  private now!: HeadAt;
  private clock = 0;
  private spare = 0;
  /** `rest[lock][point]`, as seen from the head. */
  constructor(private readonly rest: Vec[][]) {}

  /** Returns every point as seen from the head. */
  update(dt: number, head: HeadAt): Vec[][] {
    if (!this.start || !this.last || dt > 0.5) { // the start, or a tab that was hidden
      this.start ??= head;
      this.points = this.rest.map((lock) => lock.map((point) => add(rotate(head.turn, point), head.at)));
      this.speeds = this.rest.map((lock) => lock.map(() => [0, 0, 0]));
      this.carried = this.rest.map((lock) => lock.map(() => [0, 0, 0]));
      this.last = head;
      this.now = head;
    }
    this.spare = Math.min(this.spare + dt, 0.1);
    const steps = Math.floor(this.spare / STEP);
    this.spare -= steps * STEP;
    const from = this.last;
    for (let i = 1; i <= steps; i++) this.step(between(from, head, i / steps));
    if (steps) this.last = head;
    const back = conjugate(this.last.turn);
    return this.points.map((lock) => lock.map((point) => rotate(back, add(point, this.last!.at, -1))));
  }

  private step(head: HeadAt) {
    this.clock += STEP;
    const before = this.now;
    this.now = head;
    // Turning the head takes the hair along. Tilting it does not: the hair keeps hanging down.
    const start = this.start!.turn;
    const [x, , z] = rotate(times(head.turn, conjugate(start)), [0, 0, 1]);
    const yaw = Math.atan2(x, z);
    const hanging = times([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], start);
    const back = conjugate(head.turn);
    this.rest.forEach((rest, i) => {
      const [points, speeds, carried] = [this.points[i], this.speeds[i], this.carried[i]];
      points[0] = add(rotate(head.turn, rest[0]), head.at);
      for (let k = 1; k < rest.length; k++) {
        const along = add(rest[k], rest[k - 1], -1);
        const goal = add(points[k - 1], add(scale(rotate(head.turn, along), 0.35), rotate(hanging, along), 0.65));
        const rate = 2 * Math.PI * SWINGS[Math.min(k, SWINGS.length) - 1];
        // The air in a room is never quite still.
        const air = 0.06 * k * (Math.sin(this.clock * 1.3 + i * 0.5) + Math.sin(this.clock * 2.1 + i * 0.9 + k));
        const pull = add(scale(add(goal, points[k], -1), rate * rate), speeds[k], -2 * DAMP * rate);
        // A head that starts to move leaves the hair behind, and one that stops lets it swing on.
        const moves = scale(add(add(rotate(head.turn, rest[k]), head.at), add(rotate(before.turn, rest[k]), before.at), -1), 1 / STEP);
        const change = scale(add(moves, carried[k], -1), STEP / 0.05);
        carried[k] = add(carried[k], change);
        speeds[k] = add(add(speeds[k], add(pull, [air, 0, air * 0.6]), STEP), change, -PUSH);
        const old = points[k];
        const moved = add(old, speeds[k], STEP);
        const seen = this.outside(rotate(back, add(moved, head.at, -1)), rest[k], 0.012 * k);
        // Hair does not stretch.
        const point = add(rotate(head.turn, seen), head.at);
        points[k] = add(points[k - 1], unit(add(point, points[k - 1], -1)), size(along));
        speeds[k] = scale(add(points[k], old, -1), 1 / STEP);
      }
    });
  }

  /** Keeps a point near its place, and lets it move only a little way in towards her neck. */
  private outside(point: Vec, rest: Vec, inwards: number): Vec {
    const away = add(point, rest, -1);
    const far = size(away);
    const near = far > FARTHEST ? add(rest, away, FARTHEST / far) : point;
    const out = Math.hypot(near[0], near[2]), least = Math.hypot(rest[0], rest[2]) - inwards;
    return out >= least || out < 1e-6 ? near : [near[0] * least / out, near[1], near[2] * least / out];
  }
}

/** The shortest turn from one direction to another. */
export function fromTo(a: Vec, b: Vec): Quat {
  const [from, to] = [unit(a), unit(b)];
  const [x, y, z] = cross(from, to), w = 1 + dot(from, to);
  const length = Math.hypot(x, y, z, w) || 1;
  return [x / length, y / length, z / length, w / length];
}

function between(a: HeadAt, b: HeadAt, k: number): HeadAt {
  const sign = a.turn.reduce((sum, n, i) => sum + n * b.turn[i], 0) < 0 ? -1 : 1;
  const turn = a.turn.map((n, i) => n + (b.turn[i] * sign - n) * k);
  const length = Math.hypot(...turn);
  return { at: add(a.at, add(b.at, a.at, -1), k), turn: turn.map((n) => n / length) as Quat };
}
