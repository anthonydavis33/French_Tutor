import { isLearned, isMistake, plain, type Known } from "./coach";
import { PATH } from "./path";

interface Pair { french: string; english: string }
/** A tiny story that is written before the lesson, so that Camille reads it out and the app can show it afterwards. */
export interface Story { title: string; lines: Pair[]; /** New words, taught before she begins. */ words: Pair[]; questions: { question: string; answer: string }[] }
/** "full" is one minute inside a daily lesson. "story" is a session of its own. */
export type StoryKind = "full" | "story";
export interface StoryPlan { kind: "story"; story: Story; learned: number }

export const STORY_FROM = 8; // phrases the student must have met, or there is nothing to tell with
const SIZE: Record<StoryKind, { lines: number; words: number; questions: number }> = {
  full: { lines: 5, words: 2, questions: 2 },
  story: { lines: 8, words: 4, questions: 4 },
};
const longest = (learned: number) => (learned < 12 ? 6 : learned < 30 ? 8 : 11); // words in a line
const TWISTS = ["a small surprise", "a funny mix-up", "something that gets lost and found", "someone who changes their mind",
  "an animal that causes trouble", "a kind stranger", "a plan that goes wrong but ends well", "a secret that comes out at the end"];

export interface StoryRequest { kind: StoryKind; known: Known[]; unit: number; told: string[] }

export function storyPrompt({ kind, known, unit, told }: StoryRequest, random = Math.random()): string {
  const { lines, words, questions } = SIZE[kind];
  const phrases = known.filter((k) => !isMistake(k));
  const learned = phrases.filter(isLearned).length;
  return `
You write tiny stories for a beginner in French, who will only HEAR them. Everything depends on them understanding it.

- Exactly ${lines} lines. Each line is one simple French sentence of at most ${longest(learned)} words, in natural, correct French.
- It must sound like something a French author would write for young children. Every line follows from the one before it, and people only say
  what a French person would really say at that moment. The phrases they know are building blocks, not a checklist: use the few that fit, and
  change their words freely. Prefer one clear event over many.
- Build it from words they know, from the phrases listed below, and from the most common words, such as c'est, il y a, il est, elle a, un, le, avec, mais.
- Use the present tense${learned < 30 ? " only" : ", and the past tense at most twice"}. No idioms, no rare words.
- At most ${words} new words that they cannot know yet. List each one in "words", with its article, and use it at least twice.
- One or two people with French names. List the names in "names". Something must happen: a beginning, ${TWISTS[Math.floor(random * TWISTS.length)]}, and an ending.
- The story takes place in a scene such as "${PATH[unit].title}".
- Before you answer, read the French once more as a strict French editor. Rewrite any line that is unnatural, wrong, or does not follow.
- "english" is a natural translation of each line. "title" is in simple French and does not give the ending away.
- "questions" are ${questions} short questions in English about what happens, in the order of the story, that can only be answered by someone
  who understood it. Never ask yes or no. "answer" is the short answer in English.
${told.length ? `- Do not repeat these earlier stories: ${told.join("; ")}\n` : ""}
PHRASES THEY KNOW
${phrases.map((p) => `- ${p.french} = ${p.english}`).join("\n")}`.trim();
}

/** Words any beginner gets from the first weeks or from English, without accents. */
const COMMON = new Set(`a ai as au aux avec beaucoup bien bon bonne c ca ce cette chez dans de des deux d du elle elles en entre est et il ils j je l la
le les leur lui ma mais mon n ne non nous on ont ou oui par pas petit petite grand grande pour qu que qui s sa se ses si son sont sur t ta te toi ton tout tres trois tu un une va vais vient
voila voici y vous veut voit dit fait prend mange aime parle regarde cherche arrive entre donne ici la sous oh aussi alors demande voudrait autre plus content contente homme femme rue maison porte jour soir matin puis maintenant apres encore
cafe restaurant train hotel table taxi musique film pizza chocolat parc paris france train telephone photo madame monsieur ami amie`.split(/\s+/));
const wordsOf = (text: string) => plain(text).trim().split(" ").filter(Boolean);

/** The words in a story that the student has never met and that nobody has told them about. */
export function tooHard(story: Story, names: string[], known: Known[]): string[] {
  const fine = new Set([...COMMON, ...[...known.map((k) => k.french), ...names, ...story.words.map((w) => w.french)].flatMap(wordsOf)]);
  // Plurals and feminine forms of a word they know are close enough.
  const near = (word: string) => fine.has(word) || fine.has(word.replace(/(es|s|e|x)$/, "")) || fine.has(`${word}s`) || fine.has(`${word}e`);
  return [...new Set(story.lines.flatMap(({ french }) => wordsOf(french)))].filter((word) => !near(word) && !/^\d+$/.test(word));
}

const isPair = (value: unknown): value is Pair => {
  const { french, english } = (value ?? {}) as Partial<Pair>;
  return typeof french === "string" && !!french.trim() && french.length <= 160 && typeof english === "string" && !!english.trim() && english.length <= 200;
};
/** Checks what the model wrote. Returns null if it cannot be used, whatever the words. */
export function readStory(raw: unknown, kind: StoryKind, learned: number): Story | null {
  const { title, lines, words, questions } = (raw ?? {}) as Partial<Story>;
  const size = SIZE[kind];
  if (typeof title !== "string" || !title.trim() || title.length > 80) return null;
  if (!Array.isArray(lines) || !lines.every(isPair) || lines.length < size.lines - 1 || lines.length > size.lines + 2) return null;
  if (lines.some(({ french }) => french.trim().split(/\s+/).length > longest(learned) + 3)) return null;
  if (!Array.isArray(words) || !words.every(isPair)) return null;
  if (!Array.isArray(questions) || !questions.every((q) => q && typeof q.question === "string" && !!q.question.trim() && q.question.length <= 200 && typeof q.answer === "string" && q.answer.length <= 200)) return null;
  if (!questions.length) return null;
  const pair = ({ french, english }: Pair) => ({ french: french.trim(), english: english.trim() });
  return {
    title: title.trim(), lines: lines.map(pair), words: words.slice(0, size.words + 1).map(pair),
    questions: questions.slice(0, size.questions).map(({ question, answer }) => ({ question, answer })),
  };
}

export type Writer = (system: string, request: string) => Promise<{ raw: unknown; cost: number }>;
const ALLOWED = 2; // a word or two that they can guess is good practice

const PROOFREADER = `You are a strict French proofreader. You get a tiny story for beginners as JSON. Return the same JSON, with every mistake in
the French corrected: agreement ("son amie Marie", not "son ami Marie"), articles after a negative ("je ne veux pas de café"), verbs, prepositions,
accents, and wording that no French person would use. Change as little as possible, use no harder words, and keep the number of lines. Where you
change the French, make the English match. Check that each question is still answered by the story. Most lines need no change.`;

/** Has a story written, and written again if it is too hard. Keeps the easier one, and has it proofread. */
export async function writeStory(request: StoryRequest, write: Writer): Promise<{ story: Story; cost: number }> {
  const learned = request.known.filter((k) => !isMistake(k) && isLearned(k)).length;
  const prompt = storyPrompt(request);
  let best: { story: Story; hard: string[] } | undefined;
  let cost = 0;
  let task = "Write the story.";
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = await write(prompt, task);
    cost += answer.cost;
    const story = readStory(answer.raw, request.kind, learned);
    if (story) {
      const names = (answer.raw as { names?: unknown }).names;
      const hard = tooHard(story, Array.isArray(names) ? names.filter((n) => typeof n === "string") : [], request.known);
      if (!best || hard.length < best.hard.length) best = { story, hard };
      if (hard.length <= ALLOWED) break;
      task = `Write the story. An earlier version was too hard, because the student does not know these words: ${hard.join(", ")}. Use easier ones.`;
    }
  }
  if (!best) throw new Error("No usable story was written");
  try { // a learner must not hear wrong French
    const checked = await write(PROOFREADER, JSON.stringify({ names: [], ...best.story }));
    cost += checked.cost;
    best.story = readStory(checked.raw, request.kind, learned) ?? best.story;
  } catch (error) {
    console.error(error); // the story as it was is nearly always right
  }
  return { story: best.story, cost };
}
