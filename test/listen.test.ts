import { expect, it } from "vitest";
import { cardFor, noteFor } from "../src/listen";

const slip = { said: "Une café.", mistake: true, better: "Un café.", reason: "Café is masculine." };

it("makes a card and tells the teacher about a mistake", () => {
  expect(cardFor(slip)).toEqual({ said: "Une café.", better: "Un café.", reason: "Café is masculine." });
  expect(noteFor(slip)).toContain('They said "Une café."');
});
it("leaves out what was said when it matches the correction", () => {
  expect(cardFor({ ...slip, said: "un café" })?.said).toBe("");
  expect(noteFor({ ...slip, said: "un café" })).not.toContain("They said");
});
it("stays quiet about correct French", () => {
  const fine = { said: "Un café", mistake: false, better: "", reason: "" };
  expect([cardFor(fine), noteFor(fine)]).toEqual([null, null]);
});
