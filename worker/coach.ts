import { createEmptyCard, fsrs, Rating, type Card } from "ts-fsrs";
import { PATH, PHRASES, type Phrase } from "./path";
import type { Story } from "./story";

/** What is saved about each phrase the student has met. Dates are the student's local day, YYYY-MM-DD. */
export interface Known extends Phrase {
  due: string;
  card: Card;
  /** Different days on which it was said correctly without hearing it first. */
  recallDays: number;
  lastRecall: string;
}
export interface Turn { you: string; her: string; said?: string; mistake?: boolean }
export interface Correction { said: string; better: string; reason: string }
export type Outcome = "recalled" | "repeated";
export type LessonKind = "full" | "short";
/** Voice sessions. "talk" is free conversation. */
export type Kind = LessonKind | "talk" | "story" | "test";

export const DAYS_TO_LEARN = 2;
export const isLearned = (phrase: Known) => phrase.recallDays >= DAYS_TO_LEARN;

// Whole days only: a lesson is once a day, so minute-long learning steps make no sense here.
const scheduler = fsrs({ enable_short_term: false, enable_fuzz: false, maximum_interval: 365 });
const noon = (day: string) => new Date(`${day}T12:00:00Z`);
const toDay = (date: Date) => date.toISOString().slice(0, 10);

export const plain = (text: string) =>
  ` ${text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/œ/g, "oe").replace(/€/g, " euros").replace(/[^a-z0-9]+/g, " ").trim()} `;

/** Which phrases occur in some text. Longer ones first, so "très bien, merci" does not also count as "merci". */
export function phrasesIn(text: string, phrases: Phrase[]): string[] {
  let rest = plain(text);
  return phrases
    .flatMap((p) => [p.french, ...(p.also ?? [])].map((form) => ({ id: p.id, form: plain(form) })))
    .filter(({ form }) => form.trim())
    .sort((a, b) => b.form.length - a.form.length)
    .filter(({ form }) => {
      if (!rest.includes(form)) return false;
      rest = rest.split(form).join(" | ");
      return true;
    })
    .map(({ id }) => id)
    .filter((id, i, all) => all.indexOf(id) === i);
}

/**
 * Decides from the transcript, not from the teacher's opinion, how each phrase went.
 * Only answers the second listener heard and found correct count, because the live model tidies up mistakes.
 */
export function grade(turns: Turn[], phrases: Phrase[]): Map<string, Outcome> {
  const heard = new Set<string>();
  const outcomes = new Map<string, Outcome>();
  for (const turn of turns) {
    if (turn.said && !turn.mistake) {
      for (const id of phrasesIn(turn.said, phrases)) {
        if (!outcomes.has(id)) outcomes.set(id, heard.has(id) ? "repeated" : "recalled");
      }
    }
    phrasesIn(turn.her, phrases).forEach((id) => heard.add(id));
  }
  return outcomes;
}

/** The phrase's new state after a lesson, or null if nothing about it changes. */
export function review(phrase: Phrase, before: Known | undefined, outcome: Outcome, day: string): Known | null {
  const recalled = outcome === "recalled";
  const isDue = !before || before.due <= day;
  if (!isDue && !recalled) return null;
  let card = before?.card ?? createEmptyCard(noon(day));
  if (isDue) card = scheduler.next(card, noon(day), recalled ? Rating.Good : Rating.Again).card;
  const newDay = recalled && before?.lastRecall !== day;
  return {
    ...phrase, card, due: toDay(new Date(card.due)),
    recallDays: (before?.recallDays ?? 0) + (newDay ? 1 : 0),
    lastRecall: recalled ? day : before?.lastRecall ?? "",
  };
}

/** A correction comes back for review like any phrase, unless the path already teaches it. */
export function mistakePhrase({ better, reason }: Correction): Phrase | null {
  const key = plain(better).trim();
  if (!key || key.length > 60 || phrasesIn(better, PHRASES).length) return null;
  return { id: `m:${key}`, french: better.trim(), english: `They got this wrong before: ${reason}` };
}
export const isMistake = (phrase: Phrase) => phrase.id.startsWith("m:");

export interface LastLesson { day: string; recalled: string[]; repeated: string[]; introduced: string[] }
export interface Plan {
  kind: LessonKind;
  unit: number; // index into PATH
  review: Phrase[];
  fresh: Phrase[];
  bonus: Phrase[]; // only if today is going well
  story?: Story; // something to listen to
  learned: number;
  lastDay: string;
}

const UNIT_PASS = 0.8;

/** Picks what today's lesson contains. */
export function makePlan(known: Known[], last: LastLesson | null, kind: LessonKind, day: string): Plan {
  const byId = new Map(known.map((k) => [k.id, k]));
  // A unit is passed once most of its phrases have been recalled at least once. The next one opens then.
  const passed = (i: number) => {
    const { phrases } = PATH[i];
    return phrases.filter((p) => (byId.get(p.id)?.recallDays ?? 0) > 0).length >= Math.ceil(phrases.length * UNIT_PASS);
  };
  const open = PATH.findIndex((_, i) => !passed(i));
  const unit = open < 0 ? PATH.length - 1 : open;

  const size = kind === "full" ? 8 : 4;
  const due = known.filter((k) => k.due <= day).sort((a, b) => a.due.localeCompare(b.due));
  const mistakes = due.filter(isMistake).slice(0, 2);
  let review: Known[] = [...due.filter((k) => !isMistake(k)).slice(0, size - mistakes.length), ...mistakes];

  // The pace follows how the last lesson went.
  const asked = last ? last.recalled.length + last.repeated.length : 0;
  const success = last && asked >= 2 ? last.recalled.length / asked : null;
  let count = !known.length ? 3 : success === null ? 4 : success < 0.5 ? 2 : success === 1 ? 5 : 4;
  if (due.length >= 7) count = Math.min(count, 2);
  if (kind === "short") count = review.length ? 0 : 2;
  const unseen = PATH.slice(0, unit + 1).flatMap((u) => u.phrases).filter((p) => !byId.has(p.id));
  const fresh = unseen.slice(0, count);

  // Nothing due, such as in a second lesson today: practise the weakest phrases instead.
  if (!review.length && known.length) {
    review = [...known].sort((a, b) => a.recallDays - b.recallDays || a.due.localeCompare(b.due)).slice(0, 5);
  }
  return {
    kind, unit, review, fresh, bonus: kind === "full" ? unseen.slice(count, count + 2) : [],
    learned: known.filter((k) => !isMistake(k) && isLearned(k)).length, lastDay: last?.day ?? "",
  };
}

/** Free conversation: nothing new, but due phrases are worth steering towards. */
export interface TalkPlan { kind: "talk"; topic: number | null; review: Phrase[]; familiar: Phrase[]; learned: number }

export function makeTalk(known: Known[], topic: number | null, day: string): TalkPlan {
  const phrases = known.filter((k) => !isMistake(k));
  const byDue = [...known].sort((a, b) => a.due.localeCompare(b.due));
  return {
    kind: "talk", topic, learned: phrases.filter(isLearned).length,
    review: byDue.filter((k) => k.due <= day).slice(0, 6),
    familiar: [...phrases].sort((a, b) => b.recallDays - a.recallDays).slice(0, 60),
  };
}

/** Monday to Sunday of the week that contains this day. */
export function weekOf(day: string): string[] {
  const date = noon(day);
  const monday = date.getTime() - ((date.getUTCDay() + 6) % 7) * 86_400_000;
  return Array.from({ length: 7 }, (_, i) => toDay(new Date(monday + i * 86_400_000)));
}

/** The student's local day, if it is plausible for the current time anywhere on Earth. */
export function validDay(day: unknown, now = Date.now()): day is string {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  return Math.abs(noon(day).getTime() - now) < 36.5 * 3_600_000;
}
