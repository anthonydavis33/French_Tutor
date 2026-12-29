import { describe, expect, it } from "vitest";
import { type Quat, rotate, type Vec } from "../src/arms.ts";
import { fromTo, type HeadAt, Locks } from "../src/locks.ts";

const REST: Vec[][] = [0, 1, 2, 3].map((i) => {
  const [x, z] = [Math.sin((i * Math.PI) / 2) * 0.1, Math.cos((i * Math.PI) / 2) * 0.1];
  return [0, 1, 2, 3].map((k): Vec => [x, 0.05 - k * 0.06, z]);
});
const turned = (axis: 0 | 1 | 2, angle: number): Quat => { const q: Quat = [0, 0, 0, Math.cos(angle / 2)]; q[axis] = Math.sin(angle / 2); return q; };
const away = (points: Vec[][]) => Math.max(...points.map((lock, i) => Math.hypot(...lock[3].map((n, k) => n - REST[i][3][k]))));
const run = (locks: Locks, seconds: number, head: (t: number) => HeadAt) => Array.from({ length: Math.round(seconds * 60) }, (_, i) => locks.update(1 / 60, head(i / 60)));

describe("hair", () => {
  it("answers a small nod with a movement you can see, at any picture rate", () => {
    const nod = (rate: number) => {
      const locks = new Locks(REST);
      let most = 0;
      for (let i = 0; i < rate * 3; i++) {
        const t = i / rate - 1;
        const angle = t > 0 && t < 0.5 ? 0.075 * Math.sin((t / 0.5) * Math.PI) ** 2 : 0;
        const points = locks.update(1 / rate, { at: [0, 1.6, 0], turn: turned(0, angle) });
        if (t > 0) most = Math.max(most, away(points));
      }
      return most;
    };
    expect(nod(60)).toBeGreaterThan(0.018);
    expect(nod(144) / nod(60)).toBeGreaterThan(0.8);
    expect(nod(144) / nod(60)).toBeLessThan(1.25);
  });
  const still: HeadAt = { at: [0, 1.6, 0], turn: [0, 0, 0, 1] };
  it("hangs almost still when she does", () => {
    for (const points of run(new Locks(REST), 10, () => still)) expect(away(points)).toBeLessThan(0.011);
  });
  it("trails a turn of the head, swings past and settles", () => {
    const locks = new Locks(REST);
    run(locks, 1, () => still);
    const swings = run(locks, 4, (t) => ({ ...still, turn: turned(1, 0.3 * Math.min(1, t / 0.25)) })).map(away);
    expect(Math.max(...swings.slice(0, 60))).toBeGreaterThan(0.012);
    expect(Math.max(...swings.slice(-30))).toBeLessThan(0.01);
  });
  it("hangs down when she tilts her head", () => {
    const points = run(new Locks(REST), 5, (t) => ({ ...still, turn: turned(2, 0.3 * Math.min(1, t)) })).at(-1)!;
    const lock = points[3].map((point) => rotate(turned(2, 0.3), point)); // back to the room
    const lean = Math.atan2(lock[3][0] - lock[0][0], lock[0][1] - lock[3][1]);
    expect(Math.abs(lean)).toBeLessThan(0.2);
  });
  it("stays in one piece, whatever she does and however slow the computer is", () => {
    const locks = new Locks(REST);
    for (let i = 0; i < 400; i++) {
      const points = locks.update([0.004, 0.016, 0.09, 0.7][i % 4], { at: [Math.sin(i) * 0.05, 1.6, 0], turn: turned((i % 3) as 0 | 1 | 2, Math.sin(i * 1.7)) });
      points.forEach((lock, n) => lock.forEach((point, k) => {
        expect(point.every(Number.isFinite)).toBe(true);
        if (k) expect(Math.hypot(...point.map((v, axis) => v - lock[k - 1][axis]))).toBeCloseTo(0.06, 3);
        expect(Math.hypot(...point.map((v, axis) => v - REST[n][k][axis]))).toBeLessThan(0.2);
      }));
    }
  });
  it("finds the turn between two directions", () => {
    rotate(fromTo([0, -1, 0], [1, -1, 0]), [0, -1, 0]).forEach((n, i) => expect(n).toBeCloseTo([Math.SQRT1_2, -Math.SQRT1_2, 0][i]));
  });
});
