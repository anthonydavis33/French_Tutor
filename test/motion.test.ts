import { describe, expect, it } from "vitest";
import type { Cue } from "../src/lips/align.ts";
import { Aligner } from "../src/lips/align.ts";
import { ease } from "../src/lips/lips.ts";
import { type Frame, type Mood, Motion } from "../src/motion.ts";
import { freshTilt } from "../tools/avatar/convert.ts";

const FPS = 60;
const seeded = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** Runs her for some seconds. `cues` are spoken from the start. */
function run(motion: Motion, seconds: number, mood: Mood, cues?: Cue[]): Frame[] {
  return Array.from({ length: Math.round(seconds * FPS) }, (_, i) => {
    const { face, gaze, hands, breath } = motion.update(1 / FPS, mood, cues && { cues, t: i / FPS });
    return { face, gaze: { ...gaze }, hands, breath };
  });
}
/** Even syllables, with one that stands out. */
const speech = (stressed: number, mark?: string): Cue[] => Array.from({ length: 12 }, (_, i) => {
  const loud = i === stressed;
  return { sound: "a", start: 0.6 + i * 0.2, end: 0.6 + i * 0.2 + (loud ? 0.19 : 0.1), strength: loud ? 1 : 0.6, ...(i === 11 && mark && { mark }) };
});
const range = (frames: Frame[], name: string) => {
  const values = frames.map(({ face }) => face[name]);
  return Math.max(...values) - Math.min(...values);
};

describe("motion", () => {
  it("blinks quickly and often enough", () => {
    const frames = run(new Motion(seeded()), 60, "idle");
    const lengths: number[] = [];
    let shut = 0;
    for (const { face } of frames) {
      if (face.eyeBlinkLeft > 0.05) shut++;
      else if (shut) { lengths.push(shut / FPS); shut = 0; }
    }
    expect(lengths.length).toBeGreaterThan(10);
    expect(lengths.length).toBeLessThan(30);
    expect(Math.max(...lengths)).toBeLessThan(0.4);
  });
  it("nods on the stressed syllable", () => {
    // Averaged over many runs, because each phrase also gets a random head position.
    const totals = new Float64Array(3.4 * FPS);
    for (let seed = 1; seed <= 60; seed++) run(new Motion(seeded(seed)), 3.4, "idle", speech(6)).forEach(({ face }, i) => { totals[i] += face.headRotateX; });
    const peak = totals.indexOf(Math.max(...totals)) / FPS;
    expect(Math.abs(peak - 1.95)).toBeLessThan(0.2);
  });
  it("moves more while talking than while idle", () => {
    const idle = range(run(new Motion(seeded()), 5, "idle").slice(FPS), "headRotateX");
    const talking = range(run(new Motion(seeded()), 5, "idle", speech(6)).slice(FPS), "headRotateX");
    expect(talking).toBeGreaterThan(idle * 2);
  });
  it("raises her brows for a question", () => {
    const at = (mark: string) => run(new Motion(seeded()), 4, "idle", speech(20, mark))[Math.round(2.9 * FPS)].face.browInnerUp;
    expect(at("?")).toBeGreaterThan(at(".") + 0.2);
  });
  it("watches the student while listening, and nods when they pause", () => {
    const motion = new Motion(seeded());
    run(motion, 1, "listening");
    for (let i = 0; i < 25; i++) motion.hear(new Int16Array(640).fill(3000));
    const talking = run(motion, 0.8, "listening");
    for (let i = 0; i < 10; i++) motion.hear(new Int16Array(640));
    const paused = run(motion, 0.8, "listening");
    expect(range(paused, "headRotateX")).toBeGreaterThan(range(talking, "headRotateX") + 0.03);
    for (const { gaze } of [...talking, ...paused]) expect(Math.abs(gaze.x)).toBeLessThan(0.05);
  });
  it("never jumps, even when she is cut off", () => {
    const motion = new Motion(seeded());
    const frames = [...run(motion, 2, "idle", speech(4)), ...run(motion, 1, "listening"), ...run(motion, 2, "thinking"), ...run(motion, 3, "idle", speech(2, "!"))];
    for (let i = 1; i < frames.length; i++) for (const name in frames[i].face) {
      const change = Math.abs(frames[i].face[name] - frames[i - 1].face[name]);
      expect(change, name).toBeLessThan(name.includes("Rotate") ? 0.02 : name.includes("Blink") ? 0.35 : 0.08);
    }
  });
});

it("eases lips quickly, but never in one step", () => {
  let value = 0;
  for (let i = 0; i < 12; i++) {
    const next = ease(value, 1, 1 / 60);
    expect(next - value).toBeLessThan(0.2);
    value = next;
  }
  expect(value).toBeGreaterThan(0.95);
});

it("remembers the mark at the end of a phrase", () => {
  const aligner = new Aligner();
  aligner.read("Ça va ?");
  aligner.hear(Int16Array.from({ length: 24000 }, (_, i) => 8000 * Math.sin(i / 8)));
  const cues = aligner.align(true);
  expect(cues.filter(({ mark }) => mark).map(({ mark }) => mark)).toEqual(["?"]);
  expect(cues.at(-1)?.mark).toBe("?");
});

it("turns the surface of moved skin the right way, and leaves the rest alone", () => {
  // Two triangles facing the viewer. The shape lays the first corner row back, but its stored direction points down.
  const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], indices = [0, 1, 2, 1, 3, 2];
  const wrong = new Float32Array([0, -1, -1, 0, -1, -1, 0, -1, -1, 0, -1, -1]);
  const slide = new Float32Array(12).fill(0).map((_, i) => (i % 3 === 0 ? 0.01 : 0));
  freshTilt({ positions, normals, indices }, slide, wrong).forEach((n) => expect(n).toBeCloseTo(0));
  expect([...freshTilt({ positions, normals, indices }, new Float32Array(12), wrong)]).toEqual([...wrong]);
});
