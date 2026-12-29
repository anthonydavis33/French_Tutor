import type { TokenDetail, TurnUsage } from "./voice/types";

/** gemini-live-1 paid tier, USD per token. https://ai.google.dev/gemini-api/docs/pricing (2026-12-28) */
export const PRICES = {
  textIn: 0.75e-6, audioIn: 3e-6, textCached: 0.0375e-6, audioCached: 0.15e-6, textOut: 4.5e-6, audioOut: 12e-6,
};

/** gemini-3.5-flash-lite, for translations and notes. */
const SMALL_TEXT = { input: 0.3e-6, output: 2.5e-6 };

const count = (details: TokenDetail[] | undefined, audio: boolean) =>
  (details ?? []).filter((d) => (d.modality === "AUDIO") === audio)
    .reduce((sum, d) => sum + (d.tokenCount ?? 0), 0);

/** Google bills transcripts as text output but does not report their size, so estimate 4 characters a token. */
export const transcriptCost = (characters: number) => Math.ceil(characters / 4) * PRICES.textOut;

export function turnCost(usage: TurnUsage) {
  const text = count(usage.promptTokensDetails, false);
  const audio = count(usage.promptTokensDetails, true);
  const cachedText = Math.min(text, count(usage.cacheTokensDetails, false));
  const cachedAudio = Math.min(audio, count(usage.cacheTokensDetails, true));
  const output = count(usage.responseTokensDetails, false) * PRICES.textOut
    + count(usage.responseTokensDetails, true) * PRICES.audioOut
    + (usage.thoughtsTokenCount ?? 0) * PRICES.textOut;
  const fullInput = text * PRICES.textIn + audio * PRICES.audioIn;
  const saved = cachedText * (PRICES.textIn - PRICES.textCached) + cachedAudio * (PRICES.audioIn - PRICES.audioCached);
  return {
    cost: fullInput - saved + output,
    costWithoutCache: fullInput + output,
    inputTokens: text + audio,
    cachedTokens: cachedText + cachedAudio,
  };
}

/** Adds up a session. Only the last usage report of each turn counts, because reports repeat within a turn. */
export class CostMeter {
  private turns: TurnUsage[] = [];
  private transcriptCharacters = 0;
  private turnOpen = false;
  private textCost = 0;

  beginTurn() { this.turnOpen = false; }
  addTranscript(text: string) { this.transcriptCharacters += text.length; }
  addTextTask(inputTokens: number, outputTokens: number) {
    this.textCost += inputTokens * SMALL_TEXT.input + outputTokens * SMALL_TEXT.output;
  }
  report(usage: TurnUsage) {
    if (this.turnOpen) this.turns[this.turns.length - 1] = usage;
    else this.turns.push(usage);
    this.turnOpen = true;
  }

  totals() {
    const transcripts = transcriptCost(this.transcriptCharacters) + this.textCost;
    const sum = { cost: transcripts, costWithoutCache: transcripts, inputTokens: 0, cachedTokens: 0 };
    for (const usage of this.turns) {
      const turn = turnCost(usage);
      sum.cost += turn.cost;
      sum.costWithoutCache += turn.costWithoutCache;
      sum.inputTokens += turn.inputTokens;
      sum.cachedTokens += turn.cachedTokens;
    }
    return { ...sum, turns: this.turns.length };
  }
}

export function median(values: number[]): number {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
