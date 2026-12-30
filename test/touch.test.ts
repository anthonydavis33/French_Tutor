import { describe, expect, it } from "vitest";
import { type Quat, type Vec } from "../src/arms.ts";
import { type Finger, fingerGap, outermost, palmGap, settle } from "../src/touch.ts";

const FLAT: Quat = [Math.SQRT1_2, 0, 0, Math.SQRT1_2]; // fingers forwards, palm down
const pad: Vec[] = [[0, 0, 0.008], [0, 0.022, 0.006]];
const finger = (name = "Index"): Finger => ({ name, bones: [[0, 0.09, 0], [0, 0.04, 0], [0, 0.025, 0]], skin: [[], pad, pad] });
const straight: Vec[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
const skin = { palm: [[0, 0.02, 0.02], [0, 0.02, -0.02]] as Vec[], fingers: [finger()] };

describe("a hand on a table", () => {
  it("knows how far the palm is above the table", () => {
    expect(palmGap(skin, [0, 0.05, 0], FLAT, 0)).toBeCloseTo(0.031);
    expect(palmGap(skin, [0, 0.019, 0], FLAT, 0)).toBeCloseTo(0);
  });
  it.each(["Index", "Thumb"])("bends the %s until it touches", (name) => {
    for (const height of [0.02, 0.03, 0.045]) {
      const angles = settle(finger(name), [0, height, 0], FLAT, straight, 0, 1);
      expect(Math.abs(fingerGap(finger(name), [0, height, 0], FLAT, angles, 0))).toBeLessThan(0.001);
    }
  });
  it("lifts a finger out of the table", () => {
    const bent: Vec[] = [[0.45, 0, 0], [0.25, 0, 0], [0.1, 0, 0]];
    expect(fingerGap(finger(), [0, 0.03, 0], FLAT, bent, 0)).toBeLessThan(-0.01);
    expect(fingerGap(finger(), [0, 0.03, 0], FLAT, settle(finger(), [0, 0.03, 0], FLAT, bent, 0, 1), 0)).toBeGreaterThan(-0.001);
  });
  it("does not break a finger to reach a table far below, and leaves a hand in the air alone", () => {
    expect(settle(finger(), [0, 0.5, 0], FLAT, straight, 0, 1)[0][0]).toBeLessThan(0.66);
    expect(settle(finger(), [0, 0.03, 0], FLAT, straight, 0, 0)).toEqual(straight);
  });
  it("keeps only the points that can touch something", () => {
    const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z): Vec => [x, y, z])));
    expect(outermost([...corners, [0, 0, 0], [0.5, 0.2, 0]])).toHaveLength(8);
    expect(outermost([])).toEqual([]);
  });
});
