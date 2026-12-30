import {
  grade, isLearned, isMistake, makePlan, makeTalk, mistakePhrase, review, weekOf,
  type Correction, type Kind, type Known, type LastLesson, type LessonKind, type Plan, type TalkPlan, type Turn,
} from "./coach";
import { PATH, PHRASES, type Phrase } from "./path";
import { UNITS_PER_STEP, VARIANTS, type Level, type TestPlan } from "./level";
import { STORY_FROM, type Story, type StoryKind, type StoryPlan, type StoryRequest } from "./story";

/** The parts of Cloudflare's D1 that are used here. */
export interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface Database { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown> }

export const DEFAULTS = { cap: 25, goal: 4, memory: "" };
type Settings = typeof DEFAULTS;

/** Set aside when a lesson starts, so one that crashes still counts towards the cap. USD. */
export const RESERVE: Record<Kind, number> = { full: 0.9, short: 0.25, talk: 0.75, story: 0.4, test: 0.5 };
/** So that the checks leave room for new phrases. */
const SKIPPED_PER_DAY = 3;
/** Answers needed for a lesson to count towards the weekly goal. */
const ANSWERS_TO_COUNT = 3;

const TABLES = [
  `CREATE TABLE IF NOT EXISTS phrases (id TEXT PRIMARY KEY, french TEXT NOT NULL, english TEXT NOT NULL,
    due TEXT NOT NULL, card TEXT NOT NULL, recall_days INTEGER NOT NULL, last_recall TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS lessons (id TEXT PRIMARY KEY, day TEXT NOT NULL, kind TEXT NOT NULL, plan TEXT NOT NULL,
    started INTEGER NOT NULL, reserved REAL NOT NULL, cost REAL NOT NULL DEFAULT 0, minutes REAL NOT NULL DEFAULT 0,
    answers INTEGER NOT NULL DEFAULT 0, turns TEXT NOT NULL DEFAULT '[]', cards TEXT NOT NULL DEFAULT '[]',
    result TEXT, finished INTEGER NOT NULL DEFAULT 0)`,
  // A story waits here with no lesson until one tells it.
  `CREATE TABLE IF NOT EXISTS stories (id TEXT PRIMARY KEY, kind TEXT NOT NULL, story TEXT NOT NULL, cost REAL NOT NULL,
    written INTEGER NOT NULL, lesson TEXT)`,
  "CREATE TABLE IF NOT EXISTS tests (id TEXT PRIMARY KEY, day TEXT NOT NULL, taken INTEGER NOT NULL, level TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
];
/** What a backup holds. The columns after the bar contain JSON. */
const COLUMNS: Record<string, [plain: string[], json: string[]]> = {
  phrases: [["id", "french", "english", "due", "recall_days", "last_recall"], ["card"]],
  lessons: [["id", "day", "kind", "started", "reserved", "cost", "minutes", "answers", "finished"], ["plan", "turns", "cards", "result"]],
  stories: [["id", "kind", "cost", "written", "lesson"], ["story"]],
  tests: [["id", "day", "taken"], ["level"]],
  settings: [["key"], ["value"]],
};
const missing = (table: string): never => { throw new Error(`The backup has no ${table}`); }; // older ones have no tests
interface PhraseRow { id: string; french: string; english: string; due: string; card: string; recall_days: number; last_recall: string }
interface LessonRow {
  id: string; day: string; kind: Kind; plan: string; reserved: number; cost: number; minutes: number;
  answers: number; turns: string; cards: string; result: string | null; finished: number;
}

/** Corrections worth reviewing that are not saved already. */
function newMistakes(cards: Correction[], saved: Set<string>, day: string): Known[] {
  const found = new Map<string, Known>();
  for (const card of cards) {
    const phrase = mistakePhrase(card);
    if (phrase && !saved.has(phrase.id)) found.set(phrase.id, review(phrase, undefined, "repeated", day)!);
  }
  return [...found.values()];
}

export class Store {
  private constructor(private db: Database) {}

  static async open(db: Database) {
    await db.batch(TABLES.map((sql) => db.prepare(sql)));
    return new Store(db);
  }

  async settings(): Promise<Settings> {
    const { results } = await this.db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
    return { ...DEFAULTS, ...Object.fromEntries(results.map(({ key, value }) => [key, JSON.parse(value)])) };
  }
  async set(values: Partial<Settings>) {
    const sql = "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value";
    await this.db.batch(Object.entries(values).map(([key, value]) => this.db.prepare(sql).bind(key, JSON.stringify(value))));
  }

  async known(): Promise<Known[]> {
    const { results } = await this.db.prepare("SELECT * FROM phrases").all<PhraseRow>();
    return results.map((row) => ({
      // The path's own wording wins, so it can be corrected later.
      ...(PHRASES.find((p) => p.id === row.id) ?? { id: row.id, french: row.french, english: row.english }),
      due: row.due, card: JSON.parse(row.card), recallDays: row.recall_days, lastRecall: row.last_recall,
    }));
  }

  /** This month's spend in USD. Unfinished lessons count for at least what was set aside. */
  async spent(day: string): Promise<number> {
    const row = await this.db.prepare(
      "SELECT SUM(CASE WHEN finished = 1 THEN cost ELSE MAX(cost, reserved) END) AS total FROM lessons WHERE day LIKE ?",
    ).bind(`${day.slice(0, 7)}-%`).first<{ total: number | null }>();
    return row?.total ?? 0;
  }

  private async lastLesson(): Promise<LastLesson | null> {
    const row = await this.db.prepare(
      "SELECT day, result FROM lessons WHERE finished = 1 AND answers > 0 AND kind IN ('full', 'short') ORDER BY started DESC LIMIT 1",
    ).first<LessonRow>();
    return row?.result ? { day: row.day, ...JSON.parse(row.result) } : null;
  }

  async plan(kind: LessonKind, day: string): Promise<Plan> {
    return makePlan(await this.known(), await this.lastLesson(), kind, day);
  }

  async talk(topic: number | null, day: string): Promise<TalkPlan> {
    return makeTalk(await this.known(), topic, day);
  }

  /** What to write a story from, or null if none is needed now: one is waiting already, or it is not time for one. */
  async storyRequest(kind: StoryKind, day: string): Promise<StoryRequest | "ready" | null> {
    const known = await this.known();
    if (!(await this.storyTime(kind, known.length))) return null;
    if (await this.waitingStory(kind)) return "ready";
    const { results } = await this.db.prepare("SELECT story FROM stories ORDER BY written DESC LIMIT 12").all<{ story: string }>();
    const told = results.map(({ story }) => (JSON.parse(story) as Story).title);
    return { kind, known, told, unit: makePlan(known, null, "full", day).unit };
  }
  /** Every second daily lesson has a story. */
  private async storyTime(kind: StoryKind, known: number): Promise<boolean> {
    if (known < STORY_FROM) return false;
    if (kind === "story") return true;
    const last = await this.db.prepare(`SELECT stories.id AS story FROM lessons LEFT JOIN stories ON stories.lesson = lessons.id
      WHERE lessons.kind = 'full' AND lessons.answers > 0 ORDER BY lessons.started DESC LIMIT 1`).first<{ story: string | null }>();
    return !last?.story;
  }
  private waitingStory(kind: StoryKind) {
    return this.db.prepare("SELECT id, story, cost FROM stories WHERE kind = ? AND lesson IS NULL ORDER BY written LIMIT 1")
      .bind(kind).first<{ id: string; story: string; cost: number }>();
  }
  async keepStory(kind: StoryKind, story: Story, cost: number, now = Date.now()) {
    await this.db.prepare("INSERT INTO stories (id, kind, story, cost, written) VALUES (?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), kind, JSON.stringify(story), cost, now).run();
  }
  /** The story for the lesson that starts now, if it is time for one. */
  async nextStory(kind: StoryKind): Promise<{ id: string; story: Story; cost: number; learned: number } | null> {
    const known = await this.known();
    const waiting = (await this.storyTime(kind, known.length)) ? await this.waitingStory(kind) : null;
    return waiting && { ...waiting, story: JSON.parse(waiting.story), learned: known.filter((k) => !isMistake(k) && isLearned(k)).length };
  }
  async tellStory(id: string, lesson: string) {
    await this.db.prepare("UPDATE stories SET lesson = ? WHERE id = ?").bind(lesson, id).run();
  }

  async start(plan: Plan | TalkPlan | StoryPlan | TestPlan, day: string, now = Date.now()): Promise<string> {
    const id = crypto.randomUUID();
    const phrases: Phrase[] = plan.kind === "story" || plan.kind === "test" ? [] : plan.kind === "talk" ? plan.review : [...plan.review, ...plan.fresh, ...plan.bonus];
    const ids = plan.kind === "test" ? [`variant:${plan.variant}`] : phrases.map((p) => p.id);
    await this.db.prepare("INSERT INTO lessons (id, day, kind, plan, started, reserved) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, day, plan.kind, JSON.stringify(ids), now, RESERVE[plan.kind]).run();
    return id;
  }
  async discard(id: string) {
    await this.db.batch([
      this.db.prepare("UPDATE stories SET lesson = NULL WHERE lesson IN (SELECT id FROM lessons WHERE id = ? AND cost = 0 AND finished = 0)").bind(id),
      this.db.prepare("DELETE FROM lessons WHERE id = ? AND cost = 0 AND finished = 0").bind(id),
    ]);
  }

  /** Called after every reply, so a crash loses at most one. Cost only goes up. */
  async save(id: string, lesson: { turns: Turn[]; cards: Correction[]; minutes: number; cost: number }) {
    const answers = lesson.turns.filter((t) => (t.said ?? t.you).trim()).length;
    await this.db.batch([
      this.db.prepare("UPDATE lessons SET cost = MAX(cost, ?) WHERE id = ?").bind(lesson.cost, id),
      this.db.prepare("UPDATE lessons SET turns = ?, cards = ?, minutes = ?, answers = ? WHERE id = ? AND finished = 0")
        .bind(JSON.stringify(lesson.turns), JSON.stringify(lesson.cards), lesson.minutes, answers, id),
    ]);
  }
  async addCost(id: string, cost: number) {
    await this.db.prepare("UPDATE lessons SET cost = cost + ? WHERE id = ?").bind(cost, id).run();
  }

  /** Grades a lesson once and updates the review schedule. Returns null if that was already done. */
  async finish(id: string) {
    const lesson = await this.db.prepare("UPDATE lessons SET finished = 1 WHERE id = ? AND finished = 0 RETURNING *")
      .bind(id).first<LessonRow>();
    if (!lesson) return null;
    const turns: Turn[] = JSON.parse(lesson.turns);
    const before = new Map((await this.known()).map((k) => [k.id, k]));
    const planned = new Set<string>(JSON.parse(lesson.plan));
    const phrases = [...before.values(), ...PHRASES.filter((p) => !before.has(p.id) && planned.has(p.id))];
    const outcomes = grade(turns, phrases);
    const updates: Known[] = [];
    const result = { recalled: [] as string[], repeated: [] as string[], introduced: [] as string[], learned: [] as string[] };

    for (const phrase of phrases) {
      const outcome = outcomes.get(phrase.id);
      if (!outcome) continue;
      const old = before.get(phrase.id);
      const next = review(phrase, old, outcome, lesson.day);
      if (!old) result.introduced.push(phrase.french);
      else if (next || outcome === "recalled") result[outcome].push(phrase.french);
      if (!next) continue;
      updates.push(next);
      if (isLearned(next) && !(old && isLearned(old)) && !isMistake(next)) result.learned.push(phrase.french);
    }
    updates.push(...newMistakes(JSON.parse(lesson.cards), new Set(before.keys()), lesson.day));
    const told = await this.db.prepare("SELECT story, cost FROM stories WHERE lesson = ?").bind(id).first<{ story: string; cost: number }>();
    await this.db.batch([
      ...updates.map((k) => this.upsert(k)),
      // With nothing saved at all, the real cost is unknown, so keep what was set aside.
      this.db.prepare("UPDATE lessons SET result = ?, cost = CASE WHEN minutes = 0 AND cost = 0 THEN ? ELSE cost END WHERE id = ?")
        .bind(JSON.stringify(result), turns.length ? 0 : lesson.reserved, id),
      ...(told ? [this.db.prepare("UPDATE lessons SET cost = cost + ? WHERE id = ?").bind(told.cost, id)] : []), // for writing it
    ]);
    return { ...result, story: told ? (JSON.parse(told.story) as Story) : null, turns, kind: lesson.kind, day: lesson.day, variant: Number(/variant:(\d)/.exec(lesson.plan)?.[1] ?? 0), answers: lesson.answers, counted: lesson.answers >= ANSWERS_TO_COUNT };
  }

  /** Every test asks other questions than the one before. */
  async test(): Promise<TestPlan> {
    const row = await this.db.prepare("SELECT COUNT(*) AS taken FROM lessons WHERE kind = 'test' AND answers > 0").first<{ taken: number }>();
    return { kind: "test", variant: (row?.taken ?? 0) % VARIANTS };
  }
  async keepLevel(level: Level, day: string, now = Date.now()) {
    await this.db.prepare("INSERT INTO tests (id, day, taken, level) VALUES (?, ?, ?, ?)").bind(crypto.randomUUID(), day, now, JSON.stringify(level)).run();
  }
  /** The latest results, newest first. */
  private async levels(): Promise<(Level & { day: string })[]> {
    const { results } = await this.db.prepare("SELECT day, level FROM tests ORDER BY taken DESC LIMIT 5").all<{ day: string; level: string }>();
    return results.map(({ day, level }) => ({ day, ...(JSON.parse(level) as Level) }));
  }
  /** The unit to jump to after the latest test, or null if the student is that far already. */
  private offer(levels: Level[], unit: number): number | null {
    const target = Math.min((levels[0]?.step ?? 0) * UNITS_PER_STEP, PATH.length - 1);
    return target > unit ? target : null;
  }
  /** Moves ahead to where the latest test says. Skipped phrases count as said once, and come back a few a day for a check. */
  async skip(day: string): Promise<boolean> {
    const [levels, known, plan] = await Promise.all([this.levels(), this.known(), this.plan("full", day)]);
    const target = this.offer(levels, plan.unit);
    if (target === null) return false;
    const before = new Map(known.map((k) => [k.id, k]));
    const skipped = PATH.slice(0, target).flatMap((u) => u.phrases).filter((p) => !before.get(p.id)?.recallDays).reverse(); // the hardest first
    await this.db.batch(skipped.map((phrase, i) => {
      const old = before.get(phrase.id);
      const due = new Date(Date.parse(`${day}T12:00:00Z`) + (1 + Math.floor(i / SKIPPED_PER_DAY)) * 86_400_000).toISOString().slice(0, 10);
      return this.upsert({ ...(old ?? review(phrase, undefined, "recalled", day)!), due, recallDays: 1, lastRecall: day });
    }));
    return true;
  }

  private upsert(k: Known) {
    return this.db.prepare(`INSERT INTO phrases (id, french, english, due, card, recall_days, last_recall) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET due = excluded.due, card = excluded.card, recall_days = excluded.recall_days, last_recall = excluded.last_recall`)
      .bind(k.id, k.french, k.english, k.due, JSON.stringify(k.card), k.recallDays, k.lastRecall);
  }

  /** Typing counts towards the weekly goal and the spend, but not as saying a phrase. */
  async practice(kind: "typing" | "chat", day: string, answers = 0, now = Date.now()): Promise<string> {
    const id = crypto.randomUUID();
    await this.db.prepare("INSERT INTO lessons (id, day, kind, plan, started, reserved, answers, finished) VALUES (?, ?, ?, '[]', ?, 0, ?, 1)")
      .bind(id, day, kind, now, answers).run();
    return id;
  }
  /** Saves one chat exchange. Returns false if there is no such chat. */
  async saveChat(id: string, answers: number, cost: number, corrections: Correction[], day: string): Promise<boolean> {
    const row = await this.db.prepare("UPDATE lessons SET answers = MAX(answers, ?), cost = cost + ? WHERE id = ? AND kind = 'chat' RETURNING id")
      .bind(answers, cost, id).first();
    if (!row) return false;
    const mistakes = newMistakes(corrections, new Set((await this.known()).map((k) => k.id)), day);
    if (mistakes.length) await this.db.batch(mistakes.map((k) => this.upsert(k)));
    return true;
  }

  /** Lessons that never ended properly, such as after a crash. */
  async finishLeftovers() {
    const { results } = await this.db.prepare("SELECT id FROM lessons WHERE finished = 0").all<{ id: string }>();
    for (const { id } of results) await this.finish(id);
  }

  /** All progress, to keep somewhere safe or to move to another computer. It holds no key. */
  async backup() {
    const tables: Record<string, unknown[]> = {};
    for (const table of Object.keys(COLUMNS)) tables[table] = (await this.db.prepare(`SELECT * FROM ${table}`).all()).results;
    return { app: "french-tutor", version: 1, tables };
  }
  /** Replaces all progress. Returns false, and changes nothing, if the file is not a good backup. */
  async restore(file: Record<string, unknown>): Promise<boolean> {
    if (file.app !== "french-tutor" || file.version !== 1) return false;
    try {
      const statements: Statement[] = [];
      for (const [table, [plain, inJson]] of Object.entries(COLUMNS)) {
        const names = [...plain, ...inJson];
        statements.push(this.db.prepare(`DELETE FROM ${table}`));
        for (const row of (file.tables as Record<string, Record<string, unknown>[]>)[table] ?? (table === "tests" ? [] : missing(table))) {
          for (const name of inJson) JSON.parse((row[name] ?? "null") as string); // throws if damaged
          statements.push(this.db.prepare(`INSERT INTO ${table} (${names}) VALUES (${names.map(() => "?")})`).bind(...names.map((name) => row[name] ?? null)));
        }
      }
      await this.db.batch(statements);
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  /** Everything the home screen shows. */
  async home(day: string) {
    const [settings, known, spent, plan, levels] = await Promise.all([this.settings(), this.known(), this.spent(day), this.plan("full", day), this.levels()]);
    const byId = new Map(known.map((k) => [k.id, k]));
    const week = weekOf(day);
    const { results } = await this.db.prepare(
      "SELECT DISTINCT day FROM lessons WHERE answers >= ? AND day BETWEEN ? AND ?",
    ).bind(ANSWERS_TO_COUNT, week[0], week[6]).all<{ day: string }>();
    const practised = new Set(results.map((r) => r.day));
    return {
      started: known.length > 0,
      stories: known.length >= STORY_FROM,
      unit: plan.unit,
      levels, offer: this.offer(levels, plan.unit),
      review: plan.review.length,
      fresh: plan.fresh.map((p) => p.french),
      week: week.map((d) => ({ day: d, done: practised.has(d) })),
      goal: settings.goal, cap: settings.cap, memory: settings.memory, spent,
      units: PATH.map((u) => ({
        title: u.title,
        phrases: u.phrases.map((p) => {
          const k = byId.get(p.id);
          return { french: p.french, english: p.english, state: !k ? "new" : isLearned(k) ? "learned" : "learning" };
        }),
      })),
    };
  }
}
export type Home = Awaited<ReturnType<Store["home"]>>;
