import type { Home } from "../../worker/store";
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

export const MOCK_HOME: Home = {
  started: true, unit: 0, review: 2, fresh: ["Au revoir !"], goal: 4, cap: 25, spent: 1.23, memory: "",
  week: ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"].map((day, i) => ({ day, done: i === 0 })),
  units: [{ title: "First words", phrases: [
    { french: "Bonjour !", english: "Hello", state: "learned" },
    { french: "Merci !", english: "Thank you", state: "learning" },
    { french: "Au revoir !", english: "Goodbye", state: "new" },
  ] }],
};
