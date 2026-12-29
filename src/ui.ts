export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const make = (tag: string, text = "", className = "") => {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
};

export const mocked = import.meta.env.DEV && new URLSearchParams(location.search).has("mock");

export async function post(path: string, body: unknown) {
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? `Server error ${response.status}`), { status: response.status });
  return data;
}

const VIEWS = ["login", "ready", "session", "typing", "chat"] as const;
export function show(view: (typeof VIEWS)[number]) {
  for (const part of document.querySelectorAll<HTMLElement>(".outside")) part.hidden = view === "session";
  for (const id of VIEWS) $(id).hidden = id !== view;
  window.scrollTo(0, 0);
}

/** Local calendar day as YYYY-MM-DD. */
export const today = (now = new Date()) =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

/** A correction card: what was said, the better version and why. */
export function correctionCard({ said, better, reason }: { said: string; better: string; reason: string }, verb = "said") {
  const card = make("li");
  for (const [label, text, french] of [[`You ${verb}`, said, true], ["Better", better, true], ["Why", reason, false]] as const) {
    if (!text) continue;
    const line = make("p");
    const value = make("span", text, label === "Better" ? "better" : "");
    if (french) value.lang = "fr";
    line.append(make("span", `${label}: `, "label"), value);
    card.append(line);
  }
  return card;
}
