import { PATH } from "../../worker/path";
import type { Home } from "../../worker/store";
import type { Recap } from "../home";
import { today } from "../ui";
import type { VoiceEvents, VoiceProvider } from "./types";

/** Development only (open /?mock): plays a buzz as her reply, so the page can be tested for free. */
export class MockVoice implements VoiceProvider {
  private events?: VoiceEvents;
  private clip = new Int16Array();
  private timers: number[] = [];

  async connect(events: VoiceEvents) {
    this.events = events;
    // Four seconds of a pulsing buzz: not speech, but enough to move the mouth.
    this.clip = Int16Array.from({ length: 96_000 }, (_, i) =>
      (((i * 180) / 24_000) % 1 - 0.5) * 12_000 * Math.max(0, Math.sin((i / 24_000) * Math.PI * 4)));
  }
  startTurn() {
    if (this.timers.length) {
      this.timers.forEach(clearTimeout);
      this.timers = [];
      this.events?.onReplyEnd(true);
    }
  }
  sendAudio() {}
  endTurn() {
    this.events?.onTranscript("you", "(mock) un baguette");
    this.events?.onCorrection({ said: "un baguette", better: "une baguette", reason: "Baguette is feminine, so it takes une." });
    this.reply();
  }
  sendText() { this.reply(); }
  sendNotes() {}
  close() { this.timers.forEach(clearTimeout); this.events?.onClose("mock closed"); }

  private reply() {
    const size = 2400;
    const count = Math.ceil(this.clip.length / size);
    for (let i = 0; i < count; i++) {
      // Faster than real time, like the live service.
      this.timers.push(window.setTimeout(
        () => this.events?.onAudio(this.clip.slice(i * size, (i + 1) * size)), 400 + i * 40));
    }
    this.timers.push(window.setTimeout(() => {
      this.timers = [];
      this.events?.onTranscript("her", "(mock) Bien ! Now repeat: une baguette, s'il vous plaît.");
      this.events?.onUsage({
        promptTokensDetails: [{ modality: "TEXT", tokenCount: 600 }, { modality: "AUDIO", tokenCount: 200 }],
        responseTokensDetails: [{ modality: "AUDIO", tokenCount: 250 }],
      });
      this.events?.onReplyEnd(false);
    }, 400 + count * 40));
  }
}

const day = (fromToday: number) => { const date = new Date(); date.setDate(date.getDate() + fromToday); return today(date); };
const weekday = (new Date().getDay() + 6) % 7;

/** A student in the middle of unit 4. */
export const MOCK_HOME: Home = {
  started: true, stories: true, unit: 3, offer: 8,
  levels: [{ day: day(0), step: 2, understood: [2, 3], spoke: [4, 5] }, { day: day(-30), step: 1, understood: [1, 2], spoke: [1, 3] }],
  review: 5, fresh: ["un café"], goal: 4, cap: 25, spent: 6.4, memory: "Learns French for a trip to Lyon.",
  week: Array.from({ length: 7 }, (_, i) => ({ day: day(i - weekday), done: i < weekday && i !== 1 })),
  units: PATH.map(({ title, phrases }, u) => ({
    title,
    phrases: phrases.map(({ french, english }, i) => ({ french, english, state: u < 3 && u + i !== 6 ? "learned" : u < 3 || (u === 3 && i < 3) ? "learning" : "new" })),
  })),
};

export const MOCK_RECAP: Recap = { introduced: ["un café"], recalled: ["Ça va ?", "Merci !"], repeated: ["Et vous ?"], learned: ["Enchanté !"], counted: true, test: "ready",
  story: {
    title: "Le chat de Paul",
    lines: [{ french: "Paul est au café.", english: "Paul is at the café." }, { french: "Il a un petit chat.", english: "He has a little cat." },
      { french: "Le chat mange le croissant !", english: "The cat eats the croissant!" }],
    words: [{ french: "le chat", english: "the cat" }], questions: [],
  },
};
