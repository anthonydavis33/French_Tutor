import { describe, expect, it } from "vitest";
import { grade, isLearned, makePlan, mistakePhrase, phrasesIn, review, validDay, weekOf, type Known, type Outcome } from "../worker/coach";
import { PATH, PHRASES } from "../worker/path";
import { instructorPrompt } from "../worker/prompt";

const phrase = (id: string) => PHRASES.find((p) => p.id === id)!;
const known = (id: string, outcome: Outcome = "recalled", day = "2026-12-01") => review(phrase(id), undefined, outcome, day)!;
const said = (text: string, her = "", mistake = false) => ({ you: text, said: text, mistake, her });

describe("finding phrases", () => {
  it.each([
    ["Je m'appelle Anthony.", ["2.1"]],
    ["je mappelle", []],
    ["Très bien, merci !", ["3.2"]],
    ["Merci beaucoup", ["1.2"]],
    ["1, 2, 3", ["5.1"]],
    ["10 €", ["5.5"]],
    ["Ou est la gare", ["7.1"]],
    ["Je voudrais un café, s'il vous plaît", ["6.1", "1.3"]],
    ["Bonjournée", []],
  ])("%s", (text, ids) => expect(phrasesIn(text, PHRASES)).toEqual(ids));

  it("has a unique id and unique wording for every phrase", () => {
    expect(new Set(PHRASES.map((p) => p.id)).size).toBe(PHRASES.length);
    for (const p of PHRASES) expect(phrasesIn(p.french, PHRASES)).toEqual([p.id]);
  });
});

describe("grading", () => {
  it("counts a phrase as recalled only if she had not said it yet", () => {
    const outcomes = grade([
      { you: "", her: "How do you say thank you?" },
      said("Merci", "Yes! Now goodbye is: Au revoir. Repeat after me."),
      said("Au revoir", "Good. How do you say goodbye?"),
      said("Au revoir"),
    ], PHRASES);
    expect(Object.fromEntries(outcomes)).toEqual({ "1.2": "recalled", "1.4": "repeated" });
  });
  it("ignores mistakes and answers the second listener did not check", () => {
    expect(grade([said("Merci", "", true), { you: "Bonjour", her: "" }], PHRASES).size).toBe(0);
  });
});

describe("review schedule", () => {
  it("brings a repeated phrase back the next day, and a recalled one later", () => {
    expect(known("1.1", "repeated").due).toBe("2026-12-02");
    expect(known("1.1", "recalled").due > "2026-12-02").toBe(true);
  });
  it("is learned after recall on two different days, with growing gaps", () => {
    const first = known("1.1");
    const sameDay = review(first, first, "recalled", "2026-12-01")!;
    expect(sameDay.recallDays).toBe(1);
    expect(sameDay.due).toBe(first.due);
    const second = review(first, first, "recalled", first.due)!;
    expect(isLearned(second)).toBe(true);
    const gap = (from: string, to: string) => Date.parse(to) - Date.parse(from);
    expect(gap(first.due, second.due)).toBeGreaterThan(gap("2026-12-01", first.due));
  });
  it("brings a forgotten phrase back the next day without taking away what was learned", () => {
    const first = known("1.1");
    const learned = review(first, first, "recalled", first.due)!;
    const forgotten = review(learned, learned, "repeated", learned.due)!;
    expect(Date.parse(forgotten.due) - Date.parse(learned.due)).toBeLessThanOrEqual(3 * 86_400_000);
    expect(isLearned(forgotten)).toBe(true);
  });
  it("leaves a phrase alone when it was only repeated before it was due", () => {
    const first = known("1.1");
    expect(review(first, first, "repeated", "2026-12-01")).toBeNull();
  });
  it("saves mistakes for review unless the path already teaches the phrase", () => {
    expect(mistakePhrase({ said: "un baguette", better: "Une baguette.", reason: "Feminine." })).toMatchObject({ id: "m:une baguette" });
    expect(mistakePhrase({ said: "je suis un croissant", better: "Un croissant, s'il vous plaît.", reason: "" })).toBeNull();
    expect(mistakePhrase({ said: "x", better: " ", reason: "" })).toBeNull();
  });
});

describe("lesson plan", () => {
  const ids = (list: { id: string }[]) => list.map((p) => p.id);
  const day = "2026-12-20";
  it("starts from zero with three words", () => {
    const plan = makePlan([], null, "full", day);
    expect(ids(plan.fresh)).toEqual(["1.1", "1.2", "1.3"]);
    expect(plan.review).toEqual([]);
  });
  it("reviews what is due and opens the next unit once four of five are recalled", () => {
    const three = ["1.1", "1.2", "1.3"].map((id) => known(id));
    expect(makePlan(three, null, "full", day).unit).toBe(0);
    const plan = makePlan([...three, known("1.4"), known("1.5", "repeated")], null, "full", day);
    expect(plan.unit).toBe(1);
    expect(plan.review).toHaveLength(5);
    expect(ids(plan.fresh)).toEqual(["2.1", "2.2", "2.3", "2.4"]);
  });
  it("slows down after a hard lesson and speeds up after an easy one", () => {
    const state = ["1.1", "1.2", "1.3", "1.4", "1.5"].map((id) => known(id));
    const last = (recalled: string[], repeated: string[]) => ({ day, recalled, repeated, introduced: [] });
    expect(makePlan(state, last(["a"], ["b", "c"]), "full", day).fresh).toHaveLength(2);
    expect(makePlan(state, last(["a", "b", "c"], []), "full", day).fresh).toHaveLength(5);
  });
  it("keeps a short lesson to review, and always has something to practise", () => {
    const state = ["1.1", "1.2", "1.3", "1.4", "1.5"].map((id) => known(id));
    expect(makePlan(state, null, "short", day)).toMatchObject({ fresh: [], bonus: [] });
    expect(makePlan([], null, "short", day).fresh).toHaveLength(2);
    const later = state.map((k): Known => ({ ...k, due: "2027-02-01" }));
    expect(makePlan(later, null, "short", day).review).toHaveLength(5);
  });
  it("copes with a finished path", () => {
    const plan = makePlan(PHRASES.map((p) => known(p.id)), null, "full", day);
    expect(plan.fresh).toEqual([]);
    expect(plan.unit).toBe(PATH.length - 1);
    expect(instructorPrompt(plan, "")).not.toContain("NEW PHRASES");
  });
  it("tells her not to give away what she is asking for", () => {
    const text = instructorPrompt(makePlan([known("1.1")], null, "full", day), "Likes jazz.");
    expect(text).toContain("NEVER say the French first");
    expect(text).toContain("Likes jazz.");
    expect(text).toContain("Welcome them back");
    expect(text).not.toContain("very first lesson");
    expect(instructorPrompt(makePlan([], null, "full", day), "")).toContain("very first lesson");
  });
});

it("works out weeks from Monday, across a new year", () => {
  expect(weekOf("2027-01-01")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  expect(weekOf("2027-01-03")[0]).toBe("2026-12-28");
});
it("accepts only a plausible local day", () => {
  const now = Date.parse("2026-12-29T03:00:00Z");
  expect(["2026-12-28", "2026-12-29", "2026-12-27", "2027-01-05", "today", 5].map((d) => validDay(d, now))).toEqual([true, true, false, false, false, false]);
});
