import type { Home } from "../worker/store";
import { canType } from "./practice";
import { $, make, today } from "./ui";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export interface Recap { introduced: string[]; recalled: string[]; repeated: string[]; learned: string[]; counted: boolean }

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
  const topic = $<HTMLSelectElement>("topic");
  const chosen = topic.value;
  topic.replaceChildren(new Option("Camille chooses", ""), ...home.units.slice(0, home.unit + 1).map((u, i) => new Option(u.title, String(i))));
  topic.value = chosen;
  if (topic.selectedIndex < 0) topic.selectedIndex = 0;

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

/** What the student sees after a lesson. Only good news and what comes next. */
export function showRecap(recap: Recap) {
  const lines: [string, string[]][] = [
    ["Learned", recap.learned],
    ["Remembered", recap.recalled.filter((p) => !recap.learned.includes(p))],
    ["New today", recap.introduced],
    ["Coming back soon", recap.repeated],
  ];
  const shown = lines.filter(([, phrases]) => phrases.length);
  const header = make("header");
  const close = make("button", "Close");
  close.addEventListener("click", () => { $("recap").hidden = true; });
  header.append(make("h2", "Lesson saved"), close);
  const list = make("div");
  $("recap").replaceChildren(header, list);
  list.append(...shown.map(([label, phrases]) => {
    const line = make("p");
    line.append(make("span", `${label}: `, "label"), phrases.join("  ·  "));
    return line;
  }));
  if (!shown.length) list.append(make("p", "Good to see you. Your phrases will be ready next time."));
  $("recap").hidden = false;
  $("notice").textContent = "";
}
