import { describe, expect, it } from "vitest";
import { review, type Known } from "../worker/coach.ts";
import { PHRASES } from "../worker/path.ts";
import { readStory, type Story, storyPrompt, tooHard, writeStory } from "../worker/story.ts";

const known = (count: number): Known[] => PHRASES.slice(0, count).map((p) => review(p, undefined, "recalled", "2026-12-29")!);
const pairs = (...lines: string[]) => lines.map((french) => ({ french, english: "…" }));
const easy: Story & { names: string[] } = {
  title: "Paul et le chat", names: ["Paul"], words: pairs("le chat"),
  lines: pairs("Bonjour, je m'appelle Paul.", "Il y a un chat.", "Le chat est petit.", "Le chat parle !", "Au revoir, petit chat."),
  questions: [{ question: "Who is small?", answer: "The cat" }],
};
const hard = { ...easy, lines: pairs("Paul écrase une citrouille.", "Il éternue brusquement.", "Le chat est petit.", "Le chat parle !", "Au revoir.") };
const request = { kind: "full" as const, known: known(10), unit: 1, told: ["Le vieux train"] };

describe("a story for a beginner", () => {
  it("knows which words the student has not met", () => {
    expect(tooHard(easy, easy.names, known(10))).toEqual([]);
    expect(tooHard(hard, hard.names, known(10))).toEqual(["ecrase", "citrouille", "eternue", "brusquement"]);
  });
  it("accepts plurals and feminine forms of words they know", () => {
    expect(tooHard({ ...easy, lines: pairs("Les chats sont petits.", "La table est grande.") }, [], known(10))).toEqual([]);
  });
  it("turns down what cannot be read out", () => {
    expect(readStory(easy, "full", 0)).toMatchObject({ title: "Paul et le chat" });
    for (const broken of [null, {}, { ...easy, lines: easy.lines.slice(0, 2) }, { ...easy, questions: [] }, { ...easy, title: "" },
      { ...easy, lines: [...easy.lines.slice(1), { french: "Paul est au café avec le petit chat et la grande amie de Marie", english: "…" }] }]) {
      expect(readStory(broken, "full", 0)).toBeNull();
    }
    expect(readStory(easy, "story", 0)).toBeNull(); // too short for a session of its own
  });
  it("asks again for an easier one, and keeps the easier of the two", async () => {
    const tasks: string[] = [];
    const proofread = { ...easy, title: "Paul et son chat" };
    const answers = [hard, easy, proofread];
    const { story, cost } = await writeStory(request, async (_, task) => { tasks.push(task); return { raw: answers.shift(), cost: 0.01 }; });
    expect(story.lines).toEqual(easy.lines);
    expect(tasks[1]).toContain("citrouille");
    expect(story.title).toBe("Paul et son chat");
    expect(tasks).toHaveLength(3);
    expect(cost).toBeCloseTo(0.03);
    const stubborn = await writeStory(request, async () => ({ raw: hard, cost: 0 }));
    expect(stubborn.story.lines).toEqual(hard.lines); // better than none
    await expect(writeStory(request, async () => ({ raw: {}, cost: 0 }))).rejects.toThrow();
  });
  it("keeps the story if the proofreader fails", async () => {
    let calls = 0;
    const { story } = await writeStory(request, async () => { if (++calls > 1) throw new Error("busy"); return { raw: easy, cost: 0 }; });
    expect(story.title).toBe("Paul et le chat");
  });
  it("fits the student's level and does not repeat itself", () => {
    const prompt = storyPrompt(request, 0);
    expect(prompt).toContain("at most 6 words");
    expect(prompt).toContain("Le vieux train");
    expect(prompt).toContain("Enchanté !");
  });
});
