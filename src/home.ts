import type { Home } from "../worker/store";
import { LEVELS } from "../worker/level";
import type { Story } from "../worker/story";
import { canType } from "./practice";
import { $, make, today } from "./ui";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const date = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en", { day: "numeric", month: "short" });

export interface Recap { introduced: string[]; recalled: string[]; repeated: string[]; learned: string[]; counted: boolean; /** How marking a level test went. */ test?: "ready" | "short" | "failed"; /** What she told, to read afterwards. */ story?: Story | null }

function lessonSummary(home: Home): string {
  const parts = [
    home.review && `${plural(home.review, "phrase")} to review`,
    home.fresh.length && `${home.fresh.length} new`,
  ].filter(Boolean);
  return parts.length ? `Today: ${parts.join(", ")}.` : "Today: practice and conversation.";
}

function weekText(done: number, goal: number): string {
  if (done >= goal) return `${plural(done, "day")} this week. Goal reached!`;
  return `${done} of ${plural(goal, "day")} this week`;
}

export function showHome(home: Home) {
  const unit = home.units[home.unit];
  $("unit-number").textContent = `Unit ${home.unit + 1}`;
  $("unit-title").textContent = unit.title;
  $("today").textContent = home.started ? lessonSummary(home) : "Your first lesson: three words, starting with hello.";

  $("week").replaceChildren(...home.week.map(({ day, done }) => {
    const name = new Date(`${day}T12:00:00`).toLocaleDateString("en", { weekday: "short" });
    const dot = make("li", name, done ? "done" : "");
    dot.setAttribute("aria-label", `${name}: ${done ? "practised" : "no lesson"}`);
    if (day === today()) dot.setAttribute("aria-current", "date");
    return dot;
  }));
  $("week-text").textContent = weekText(home.week.filter((d) => d.done).length, home.goal);

  $<HTMLButtonElement>("start-typing").disabled = !canType(home);
  $("typing-hint").textContent = canType(home) ? "Practise spelling what you know, for free" : "Opens after your first lesson";
  $<HTMLButtonElement>("start-story").disabled = !home.stories;
  $("story-hint").textContent = home.stories ? "Four minutes of listening" : "Opens after a few more phrases";
  const topic = $<HTMLSelectElement>("topic");
  const chosen = topic.value;
  topic.replaceChildren(new Option("Camille chooses", ""), ...home.units.slice(0, home.unit + 1).map((u, i) => new Option(u.title, String(i))));
  topic.value = chosen;
  if (topic.selectedIndex < 0) topic.selectedIndex = 0;

  $("start-test").textContent = home.started ? "Test my level" : "Know some French already? Test your level";
  const latest = home.levels[0];
  $("last-level").hidden = !latest;
  if (latest) $("last-level").textContent = `${LEVELS[latest.step].name}, ${date(latest.day)}`;

  $("path-count").textContent = `Unit ${home.unit + 1} of ${home.units.length}`;
  $("path").replaceChildren(...home.units.map(({ title, phrases }, i) => {
    const learned = phrases.filter((p) => p.state === "learned").length;
    const done = learned === phrases.length;
    const item = make("li", "", done ? "done" : "");
    const details = make("details") as HTMLDetailsElement;
    const summary = make("summary");
    const count = make("span", `${learned}/${phrases.length}`, "label");
    count.setAttribute("aria-label", `${learned} of ${phrases.length} learned`);
    summary.append(make("span", done ? "✓" : String(i + 1), "stop"), make("span", title), count);
    const list = make("ul");
    for (const { french, english, state } of phrases) {
      const line = make("li");
      const words = make("span", french);
      words.lang = "fr";
      line.append(words, make("span", english, "label"));
      if (state !== "new") line.append(make("span", state, state));
      list.append(line);
    }
    details.append(summary, list);
    if (i === home.unit) { item.setAttribute("aria-current", "step"); details.open = true; }
    item.append(details);
    return item;
  }));
  const list = $("path");
  const current = list.children[home.unit] as HTMLElement;
  list.scrollTop = current.offsetTop - list.offsetTop - 60; // keeps the unit before it in sight

  $("spend").textContent = `About $${home.spent.toFixed(2)} of $${home.cap.toFixed(2)} used this month.`;
  const bar = $<HTMLMeterElement>("spend-bar");
  bar.max = home.cap || 1;
  bar.value = home.spent;
  $<HTMLInputElement>("cap").value = String(home.cap);
  $<HTMLSelectElement>("goal").value = String(home.goal);
  $("memory").textContent = home.memory || "Nothing yet.";
  $<HTMLButtonElement>("forget").disabled = !home.memory;
}

/** The story she told, line by line, with the English hidden until they ask for it. */
function storyText({ title, lines, words }: Story): HTMLElement {
  const box = make("details", "", "story");
  const summary = make("summary", "Read the story: ");
  const name = make("span", title);
  name.lang = "fr";
  summary.append(name);
  const list = make("ol");
  const english = make("button", "Show the English");
  english.addEventListener("click", () => {
    const shown = list.classList.toggle("both");
    english.textContent = shown ? "Hide the English" : "Show the English";
  });
  list.append(...[...lines, ...words].map((pair, i) => {
    const line = make("li", "", i < lines.length ? "" : "word");
    const french = make("span", pair.french);
    french.lang = "fr";
    line.append(french, make("span", pair.english, "label"));
    return line;
  }));
  box.append(summary, list, english);
  return box;
}

/** An empty card at the top of the page. */
function openCard(title: string, ...content: HTMLElement[]) {
  const header = make("header");
  const close = make("button", "Close");
  close.addEventListener("click", () => { $("recap").hidden = true; });
  header.append(make("h2", title), close);
  $("recap").replaceChildren(header, ...content);
  $("recap").hidden = false;
  $("notice").textContent = "";
}

/** The latest test, the ones before it, and an offer to skip units that are too easy. */
export function showResult(home: Home, skip: () => void) {
  const [latest, ...earlier] = home.levels;
  if (!latest) return;
  const { name, can } = LEVELS[latest.step];
  const [understood, heard] = latest.understood, [good, spoken] = latest.spoke;
  const content = [make("p", name, "result"), make("p", can),
    make("p", `You understood ${understood} of ${plural(heard, "sentence")}, and answered ${good} of ${spoken} well in French. This is an estimate from one short test.`, "label")];
  if (home.offer !== null) {
    const buttons = make("div", "", "ends"), go = make("button", `Start at unit ${home.offer + 1}`, "primary"), stay = make("button", `Stay at unit ${home.unit + 1}`);
    go.addEventListener("click", skip);
    stay.addEventListener("click", () => { $("recap").hidden = true; });
    buttons.append(go, stay);
    content.push(make("p", `You could skip to unit ${home.offer + 1}, "${home.units[home.offer].title}". The phrases you skip still come back for a quick check.`), buttons);
  } else if (latest.step >= 5) content.push(make("p", "The units may feel easy, so free conversation and stories will suit you best."));
  if (earlier.length) content.push(make("p", `Before: ${earlier.map((l) => `${LEVELS[l.step].name} (${date(l.day)})`).join(", ")}`, "label"));
  openCard("Your level", ...content);
}

/** What the student sees after a lesson. Only good news and what comes next. */
export function showRecap(recap: Recap) {
  const lines: [string, string[]][] = [
    ["Learned", recap.learned],
    ["Remembered", recap.recalled.filter((p) => !recap.learned.includes(p))],
    ["New today", recap.introduced],
    ["Coming back soon", recap.repeated],
  ];
  const shown = lines.filter(([, phrases]) => phrases.length);
  const list = make("div");
  openCard("Lesson saved", list);
  list.append(...shown.map(([label, phrases]) => {
    const line = make("p");
    line.append(make("span", `${label}: `, "label"), phrases.join("  ·  "));
    return line;
  }));
  if (!shown.length) list.append(make("p", "Good to see you. Your phrases will be ready next time."));
  if (recap.story) $("recap").append(storyText(recap.story));
}
