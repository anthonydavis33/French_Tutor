import { expect, it } from "vitest";
import { Pace } from "../src/pace";

it("moves a full lesson on, once per stage, and then wraps up", () => {
  const pace = new Pace("full");
  expect(pace.noteAt(1)).toBeNull();
  expect(pace.noteAt(3.1)).toContain("warm-up");
  expect(pace.noteAt(3.5)).toBeNull();
  expect(pace.noteAt(9)).toContain("recap");
  expect(pace.wrapping).toBe(false);
  expect(pace.noteAt(12)).toContain("Time is up");
  expect(pace.wrapping).toBe(true);
  expect(pace.noteAt(13)).toBeNull();
});
it("skips to the latest stage after a long pause, and keeps a short lesson short", () => {
  expect(new Pace("full").noteAt(12)).toContain("Time is up");
  const short = new Pace("short");
  expect(short.noteAt(1)).toBeNull();
  expect(short.noteAt(2)).toContain("Time is up");
});
