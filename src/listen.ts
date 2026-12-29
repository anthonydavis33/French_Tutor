import type { Correction } from "./voice/types";

/** What the second listener reports about one answer. */
export interface Heard { said: string; mistake: boolean; better: string; reason: string }

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The card for a mistake, or null if there was none. */
export function cardFor(heard: Heard): Correction | null {
  if (!heard.mistake || !heard.better.trim()) return null;
  // Sometimes it names the mistake but writes down the corrected words, so leave that line out.
  const said = plain(heard.said) === plain(heard.better) ? "" : heard.said.trim();
  return { said, better: heard.better.trim(), reason: heard.reason.trim() };
}

/** What Camille is told before she answers. */
export function noteFor(heard: Heard): string | null {
  const card = cardFor(heard);
  if (!card) return null;
  return `[app] Listening check: the student just made a mistake.${card.said ? ` They said "${card.said}".` : ""} It should be ` +
    `"${card.better}". ${card.reason} Correct this now and do not praise it as right. The card is already on screen, so do not call show_correction.`;
}
