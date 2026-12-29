import { describe, expect, it } from "vitest";
import { buildDeck, DECK_SIZE, mark, type Exercise } from "../src/typing";
import { PHRASES } from "../worker/path";

const whole = (french: string): Exercise => ({ english: "", gap: "", answer: french, french });

describe("marking", () => {
  it.each([
    ["s'il vous plaît", "S'il vous plaît.", "right"],
    ["S’il vous plaît !", "S'il vous plaît.", "right"],
    ["sil vous plait", "S'il vous plaît.", "wrong"],
    ["s'il vous plait", "S'il vous plaît.", "accents"],
    ["ca va", "Ça va ?", "accents"],
    ["j'ai une soeur", "J'ai une sœur.", "right"],
    ["je m'appelle Anthony", "Je m'appelle…", "right"],
    ["je m'appellerais", "Je m'appelle…", "wrong"],
    ["une café", "Un café.", "wrong"],
    ["...", "Oui.", "wrong"],
  ])("%s for %s is %s", (typed, answer, result) => expect(mark(typed, whole(answer))).toBe(result));
});

describe("choosing exercises", () => {
  const all = (state: string) => PHRASES.map((p) => ({ french: p.french, english: p.english, state }));
  it("uses only phrases that were taught, newest learning first", () => {
    const deck = buildDeck([...all("new").slice(0, 5), { french: "Merci !", english: "", state: "learned" }, { french: "Oui.", english: "", state: "learning" }]);
    expect(deck.map((e) => e.french).sort()).toEqual(["Merci !", "Oui."]);
    expect(buildDeck(all("learning"))).toHaveLength(DECK_SIZE);
  });
  it("makes gaps whose answer completes the phrase", () => {
    for (let i = 0; i < 100; i++) {
      for (const e of buildDeck(all("learning"))) {
        expect(e.gap ? e.gap.replace("____", e.answer) : e.answer).toBe(e.french);
        expect(mark(e.answer, e)).toBe("right");
      }
    }
  });
  it("asks for the whole phrase once it is learned", () => {
    expect(buildDeck(all("learned")).every((e) => !e.gap)).toBe(true);
  });
});
