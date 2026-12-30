import { describe, expect, it } from "vitest";
import { Breath } from "../src/breath.ts";

const FPS = 60;
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (breath: Breath, seconds: number, talking = false, holding = false) =>
  Array.from({ length: Math.round(seconds * FPS) }, () => breath.update(1 / FPS, talking, holding));
/** When and how full she is at the top of each breath. */
const tops = (levels: number[]) => levels.flatMap((n, i) => (i && n > 0.15 && n >= levels[i - 1] && n > (levels[i + 1] ?? 1) ? [{ at: i / FPS, depth: n }] : []));

describe("breath", () => {
  it.each([1, 2, 3])("is calm at rest, and no two breaths are alike (%i)", (seed) => {
    const breaths = tops(run(new Breath(seeded(seed)), 180));
    const gaps = breaths.slice(1).map(({ at }, i) => at - breaths[i].at);
    const perMinute = breaths.length / 3;
    expect(perMinute).toBeGreaterThan(10);
    expect(perMinute).toBeLessThan(18);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(1.2);
    expect(new Set(breaths.map(({ depth }) => depth.toFixed(2))).size).toBeGreaterThan(10);
  });
  it("fills before a phrase and empties over the words", () => {
    const breath = new Breath(seeded(4));
    run(breath, 5);
    breath.catch(0, 0.35, 0.6);
    const levels = run(breath, 4, true);
    const top = levels.indexOf(Math.max(...levels));
    expect(top / FPS).toBeLessThan(0.7);
    expect(levels[top]).toBeGreaterThan(0.5);
    expect(tops(levels)).toHaveLength(1);
    expect(levels.at(-1)).toBeLessThan(levels[top] / 2);
  });
  it("stops while she drinks, and never jumps", () => {
    const breath = new Breath(seeded(5));
    const levels = run(breath, 7.3);
    const held = run(breath, 2, false, true);
    expect(Math.abs(held.at(-1)! - held[FPS])).toBeLessThan(0.01);
    const all = [...levels, ...held, ...run(breath, 5, true), ...run(breath, 5)];
    expect(Math.max(...all.slice(1).map((n, i) => Math.abs(n - all[i]) * FPS))).toBeLessThan(1.5);
  });
});
