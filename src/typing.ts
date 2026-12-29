export interface TypingPhrase { french: string; english: string; state: string }
export interface Exercise {
  english: string;
  /** The sentence with a gap, or empty when the whole phrase is typed. */
  gap: string;
  answer: string;
  french: string;
}
export type Mark = "right" | "accents" | "wrong";

export const DECK_SIZE = 6;
/** Fewer known phrases than this is not enough to practise with. */
export const MIN_PHRASES = 2;

const words = (text: string) => text.toLowerCase().normalize("NFC").replace(/œ/g, "oe").replace(/[’`´]/g, "'")
  .replace(/[^\p{L}\p{N}']+/gu, " ").trim();
const bare = (text: string) => words(text).normalize("NFD").replace(/\p{M}/gu, "").replace(/[' ]+/g, " ");

/** Punctuation and capitals never matter. Missing accents are pointed out, but still count. */
export function mark(typed: string, exercise: Exercise): Mark {
  // "Je m'appelle…" is finished by the student in their own words.
  const open = !exercise.gap && exercise.answer.includes("…");
  const same = (a: string, b: string) => a === b || (open && a.startsWith(`${b} `));
  if (!bare(typed)) return "wrong";
  if (same(words(typed), words(exercise.answer))) return "right";
  return same(bare(typed), bare(exercise.answer)) ? "accents" : "wrong";
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** Newer phrases first. Long ones start as a gap to fill, and are typed in full once learned. */
export function buildDeck(phrases: TypingPhrase[], random = Math.random): Exercise[] {
  const known = shuffle(phrases.filter((p) => p.state !== "new"), random);
  const picked = [...known.filter((p) => p.state === "learning"), ...known.filter((p) => p.state === "learned")].slice(0, DECK_SIZE);
  return shuffle(picked, random).map(({ french, english, state }) => {
    const parts = french.split(" ");
    const usable = parts.map((part, i) => ({ part, i })).filter(({ part }) => /\p{L}{2}/u.test(part) && !part.includes("…"));
    if (state === "learned" || usable.length < 2) return { english, gap: "", answer: french, french };
    const { part, i } = usable[Math.floor(random() * usable.length)];
    const answer = part.replace(/[^\p{L}\p{N}'’-]+$/u, "");
    return { english, gap: parts.map((p, n) => (n === i ? p.replace(answer, "____") : p)).join(" "), answer, french };
  });
}
