import { describe, expect, it } from "vitest";
import { add, dot, drop, type Hand, reach, rotate, unit, type Vec } from "../src/arms.ts";
import type { Cue } from "../src/lips/align.ts";
import { type Mood, Motion } from "../src/motion.ts";
import { type Cup, HANDLE, Sip } from "../src/sip.ts";

const FPS = 60;
const TABLE = -0.2;
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const cup = (): Cup => ({ side: "left", home: [0.275, TABLE + 0.009, 0.46], handle: 0.35, mouth: [0, 0.14, 0.1], size: 1.07, crook: [-0.015, 0.096, 0.034] });
const apart = (a: Vec, b: Vec) => Math.hypot(...a.map((n, i) => n - b[i]));
const run = (sip: Sip, seconds: number) => Array.from({ length: Math.round(seconds * FPS) }, () => ({ ...sip.update(1 / FPS), stage: sip.stage }));

describe("sip", () => {
  it("lifts the cup to her lips and brings it back to where it was", () => {
    const sip = new Sip(cup());
    sip.begin();
    const frames = run(sip, 8);
    const held = frames.filter(({ move }) => move.held);
    expect(apart(held[0].hand!.at, held.at(-1)!.hand!.at)).toBeLessThan(0.01);
    expect(Math.max(...held.map(({ hand }) => hand!.at[1]))).toBeGreaterThan(0);
    expect(sip.busy).toBe(false);
    expect(frames.at(-1)!.hand).toBeUndefined();
    frames.at(-1)!.move.turn.forEach((n, i) => expect(n).toBeCloseTo(frames[0].move.turn[i], 2));
  });
  it("never asks more of her wrist than it can do", () => {
    const sip = new Sip(cup());
    sip.begin();
    const arm = { side: 1, shoulder: [0.172, 0, 0] as Vec, upper: 0.285, fore: 0.25 } as const;
    for (const { hand, stage } of run(sip, 8)) {
      if (!hand) continue;
      const got = rotate(reach(arm, hand).hand, [0, 1, 0]);
      expect(Math.acos(Math.min(1, dot(got, unit(hand.fingers)))) * 180 / Math.PI, stage).toBeLessThan(15);
    }
  });
  it("touches her lips with the rim, even where her wrist cannot turn all the way", () => {
    const mine = cup();
    const sip = new Sip(mine);
    sip.begin();
    const arm = { side: 1, shoulder: [0.172, 0, 0] as Vec, upper: 0.285, fore: 0.25 } as const;
    let nearest = Infinity, deepest = -Infinity;
    for (const { hand, move, stage } of run(sip, 8)) {
      if (!hand || !move.held) continue;
      const pose = reach(arm, hand);
      const handle = add(pose.wrist, rotate(pose.hand, mine.crook));
      // From the handle to the edge of the rim that is nearest to her, on an upright cup turned by `move.turn`.
      const tilt = rotate(move.turn, [0, 1, 0]);
      const foot = add(handle, rotate(move.turn, [HANDLE.out, HANDLE.up, 0]), -1);
      const back = unit([0, tilt[2], -tilt[1]]);
      const edge = add(add(foot, tilt, 0.0882), back, 0.0425);
      const mouth = mine.mouth.map((n) => n * mine.size) as Vec;
      if (stage === "drink") nearest = Math.min(nearest, apart(edge, mouth));
      deepest = Math.max(deepest, mouth[2] - edge[2]);
    }
    expect(nearest).toBeLessThan(0.008);
    expect(deepest).toBeLessThan(0.012); // never through her face
  });
  it("puts the cup down quickly when she is needed, and never lets go in the air", () => {
    for (let after = 0.2; after < 5; after += 0.3) {
      const sip = new Sip(cup());
      sip.begin();
      run(sip, after);
      sip.stop();
      const frames = run(sip, 1.9);
      expect(sip.busy, `stopped after ${after}`).toBe(false);
      const last = frames.findLast(({ move }) => move.held);
      if (last) expect(last.hand!.at[1]).toBeLessThan(TABLE + 0.16);
    }
  });
});

describe("a ten-minute lesson", () => {
  const words = "bien now we order something warm because winter is cold and you say please".split(" ");
  const cues: Cue[] = words.map((word, i) => ({ sound: "a", start: 0.4 + i * 0.35, end: 0.6 + i * 0.35, strength: i % 3 ? 0.6 : 1, word, ...(i === words.length - 1 && { mark: "?" }) }));
  const parts: [Mood, number, boolean][] = [["idle", 6, true], ["idle", 5, false], ["listening", 4, false], ["thinking", 1.6, false]];

  it.each([1, 2, 3])("stays alive, without jumps, statues or a cup in the way (%i)", (seed) => {
    const motion = new Motion(seeded(seed));
    motion.sitAt(TABLE, cup());
    let before: { left: Hand; right: Hand } | undefined;
    let fastest = 0, lowest = 1, broken = false, sips = 0, held = false, heldWhileTalking = 0, stillness = 0, longest = 0;
    let anchor: number[] = [];
    const poses = new Set<string>();
    for (let clock = 0, turn = 0; clock < 600; turn++) for (const [mood, seconds, talks] of parts) {
      if (mood === "thinking") motion.react(turn % 3 ? "right" : "wrong");
      for (let i = 0; i < seconds * FPS; i++, clock += 1 / FPS) {
        const { face, hands, cup } = motion.update(1 / FPS, mood, talks ? { cues, t: i / FPS } : undefined);
        if (before) for (const side of ["left", "right"] as const) fastest = Math.max(fastest, apart(hands[side].at, before[side].at) * FPS);
        broken ||= !Object.values(face).every(Number.isFinite);
        before = hands;
        lowest = Math.min(lowest, hands.left.at[1] - drop(hands.left), hands.right.at[1] - drop(hands.right));
        if (cup!.held && !held) sips++;
        held = cup!.held;
        if (talks && held && i > 0.5 * FPS) heldWhileTalking++;
        // A statue: neither her head nor her hands leave a tiny space.
        const now = [face.headRotateX * 0.2, face.headRotateY * 0.2, face.headRotateZ * 0.2, ...hands.left.at, ...hands.right.at];
        if (now.some((n, k) => Math.abs(n - (anchor[k] ?? 9)) > 0.004)) { anchor = now; stillness = 0; } else longest = Math.max(longest, (stillness += 1 / FPS));
        if (!talks && i === Math.round(seconds * FPS) - 1) poses.add([...hands.left.at, ...hands.right.at].map((n) => n.toFixed(2)).join());
      }
    }
    expect(broken).toBe(false);
    expect(fastest).toBeLessThan(2.5); // metres per second
    expect(lowest).toBeGreaterThan(TABLE - 0.0001);
    expect(sips).toBeGreaterThan(3);
    expect(sips).toBeLessThan(13);
    expect(heldWhileTalking / FPS).toBeLessThan(sips * 0.5);
    console.log(`sips ${sips}, held while talking ${(heldWhileTalking / FPS).toFixed(1)} s, longest still ${longest.toFixed(1)} s, resting poses ${poses.size}`);
    expect(longest).toBeLessThan(7);
    expect(poses.size).toBeGreaterThan(5);
  });
});
