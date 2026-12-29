import { describe, expect, it } from "vitest";
import { type Arm, conjugate, drop, type Hand, reach, rotate, times, type Vec } from "../src/arms.ts";
import { shares } from "../src/forearms.ts";
import { Hands, SHAPES, type Shape } from "../src/hands.ts";
import type { Cue } from "../src/lips/align.ts";
import { Motion } from "../src/motion.ts";

const FPS = 60;
const arms: Arm[] = ([1, -1] as const).map((side) => ({ side, shoulder: [0.16 * side, 0, 0], upper: 0.27, fore: 0.25 }));
const plus = (a: Vec, b: Vec, k = 1) => a.map((n, i) => n + b[i] * k) as Vec;
const apart = (a: Vec, b: Vec) => Math.hypot(...plus(a, b, -1));
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe("arms", () => {
  it.each(Object.keys(SHAPES) as Shape[])("reaches the %s shape with joints that fit together", (name) => {
    for (const arm of arms) {
      const pose = reach(arm, SHAPES[name]);
      // Following the joints from the shoulder has to end at the wrist. Bones run along their own y axis.
      const elbow = plus(arm.shoulder, rotate(pose.arm, [0, 1, 0]), arm.upper);
      expect(apart(elbow, pose.elbow)).toBeLessThan(1e-6);
      expect(apart(plus(elbow, rotate(pose.foreArm, [0, 1, 0]), arm.fore), pose.wrist)).toBeLessThan(1e-6);
      const [x, y, z] = SHAPES[name].at.map((n) => n * 1.04);
      expect(apart(pose.wrist, [x * arm.side, y, z])).toBeLessThan(0.02);
      expect(pose.elbow[1]).toBeLessThan(-0.1); // elbows hang down
      expect(rotate(pose.hand, [0, 0, 1])[2] * SHAPES[name].palm[2]).toBeGreaterThan(-0.4); // palm on the right side
    }
  });
  it("stops at full stretch instead of breaking", () => {
    const pose = reach(arms[0], { ...SHAPES.you, at: [0.1, 0.5, 3] });
    expect(apart(pose.wrist, arms[0].shoulder)).toBeCloseTo(0.52 * 0.98);
    expect([...pose.arm, ...pose.foreArm, ...pose.hand].every(Number.isFinite)).toBe(true);
  });
});

describe("hands", () => {
  const run = (hands: Hands, seconds: number) => Array.from({ length: seconds * FPS }, () => hands.update(1 / FPS));
  it("arrives on time, and comes back to rest", () => {
    const hands = new Hands();
    hands.show("open", "both", 0.6, 0.5);
    const frames = run(hands, 4);
    expect(apart(frames[0.8 * FPS].left.at, SHAPES.open.at)).toBeLessThan(0.05);
    expect(apart(frames.at(-1)!.left.at, SHAPES.rest.at)).toBeLessThan(0.02);
  });
  it("does not hold one shape for long", () => {
    const hands = new Hands();
    hands.show("hold", "both", 0.4, 0.5);
    let up = 0;
    for (let i = 0; i < 8 * FPS; i++) { hands.keep(0.7); hands.update(1 / FPS); if (hands.up) up++; }
    expect(up / FPS).toBeLessThan(3.6);
  });
  it("rests on the table and never reaches through it", () => {
    const hands = new Hands();
    hands.sitAt(-0.2);
    const [first] = run(hands, 1 / FPS);
    for (const hand of [first.left, first.right]) { expect(hand.at[1]).toBeGreaterThan(-0.18); expect(hand.at[1]).toBeLessThan(-0.13); }
    for (const shape of ["open", "hold", "you", "me"] as const) {
      hands.show(shape, "both", 0.4, 1);
      hands.stroke(0.8, 1);
      for (const { left, right } of run(hands, 2.5)) for (const hand of [left, right]) expect(hand.at[1] - drop(hand)).toBeGreaterThan(-0.2001);
    }
  });
  it("lies still on the table", () => {
    const hands = new Hands();
    hands.sitAt(-0.2);
    const heights = run(hands, 5).map(({ left }) => left.at[1]);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.001);
  });
  it("drops onto a stressed word", () => {
    const hands = new Hands();
    hands.show("open", "both", 0.4, 3);
    run(hands, 1.5);
    hands.stroke(0.5, 1);
    const heights = run(hands, 1).map(({ right }) => right.at[1]);
    const lowest = heights.indexOf(Math.min(...heights)) / FPS;
    expect(Math.abs(lowest - 0.65)).toBeLessThan(0.12);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.03);
  });
});

describe("gestures in speech", () => {
  const say = (text: string): Cue[] => text.split(" ").map((word, i, all) => ({
    sound: "a", start: 0.8 + i * 0.35, end: 1 + i * 0.35, strength: i % 3 ? 0.6 : 1,
    word: word.replace(/[.?]/, "").toLowerCase(), ...(i === all.length - 1 && { mark: word.at(-1) }),
  }));
  const talk = (motion: Motion, text: string, seconds: number) => {
    const cues = say(text);
    return Array.from({ length: seconds * FPS }, (_, i) => motion.update(1 / FPS, "idle", { cues, t: i / FPS }).hands);
  };
  const highest = (frames: { left: Hand; right: Hand }[]) => Math.max(...frames.flatMap(({ left, right }) => [left.at[1], right.at[1]]));
  it("waves for bonjour", () => {
    expect(highest(talk(new Motion(seeded(3)), "Bonjour.", 2))).toBeGreaterThan(-0.1);
    expect(highest(talk(new Motion(seeded(3)), "Fromage.", 2))).toBeLessThan(-0.25);
  });
  it("uses her hands in most long phrases, moves them smoothly, and lowers them while the student speaks", () => {
    let used = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const motion = new Motion(seeded(seed));
      const frames = talk(motion, "Today we order something warm because winter is cold.", 5);
      if (highest(frames) > -0.26) used++;
      for (let i = 1; i < frames.length; i++) for (const side of ["left", "right"] as const) {
        expect(apart(frames[i][side].at, frames[i - 1][side].at) * FPS).toBeLessThan(2.5); // metres per second
      }
      const listening = Array.from({ length: 2 * FPS }, () => motion.update(1 / FPS, "listening").hands).at(-1)!;
      expect(apart(listening.left.at, SHAPES.rest.at)).toBeLessThan(0.03);
    }
    expect(used).toBeGreaterThan(10);
  });
  it("never bends a wrist further than a real one, and keeps the forearm above the table", () => {
    const arm = { side: 1 as const, shoulder: [0.148, 0, 0] as Vec, upper: 0.28, fore: 0.247 };
    const table = { height: -0.21, edge: 0.05, radius: 0.43 };
    for (const [name, shape] of Object.entries(SHAPES)) {
      if (name === "rest") continue; // only without a table
      const at: Vec = [shape.at[0], Math.max(shape.at[1], -0.2 + drop(shape)), shape.at[2]];
      const pose = reach(arm, { ...shape, at }, table);
      const [x, y, z] = rotate(times(conjugate(pose.foreArm), pose.hand), [0, 1, 0]);
      expect(Math.acos(Math.min(1, y / Math.hypot(x, y, z))), name).toBeLessThan(1.2);
      for (let i = 0; i <= 10; i++) {
        const point = pose.elbow.map((n, k) => n + (pose.wrist[k] - n) * (i / 10));
        const inside = table.radius - Math.hypot(point[0], point[2] - table.edge - table.radius);
        if (inside > 0.01) expect(point[1] - table.height, name).toBeGreaterThan(0.02);
      }
    }
  });
  it("spreads the turn of the forearm from the elbow to the wrist", () => {
    for (let along = -0.1; along <= 1.1; along += 0.05) expect(shares(along).reduce((a, b) => a + b)).toBeCloseTo(1);
    expect(shares(0)).toEqual([1, 0, 0]);
    expect(shares(1)).toEqual([0, 0, 1]);
  });
});
