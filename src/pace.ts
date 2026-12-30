export type Kind = "full" | "short" | "talk" | "story" | "test";

const RECAP = "[app] About nine minutes have passed. Finish what you are doing, then start the recap.";
const WRAP = "[app] Time is up. React to this answer, then name one thing they did well and one phrase to practise, " +
  "and say goodbye. Do not ask a question and do not start anything new.";
const STAGES: Record<Kind, { minute: number; note: string; last?: boolean }[]> = {
  full: [
    { minute: 3, note: "[app] Three minutes have passed. If you are still on the warm-up, finish it now and move on." },
    { minute: 9, note: RECAP },
    { minute: 11.5, note: WRAP, last: true },
  ],
  talk: [{ minute: 9, note: WRAP, last: true }],
  story: [{ minute: 3.5, note: WRAP, last: true }],
  test: [{ minute: 8, note: "[app] Time is up. Do not ask another question. Say the closing words of the test now.", last: true }],
  short: [{ minute: 1.75, note: WRAP, last: true }],
};

/** The voice model has no clock, so the app tells it when to move on. */
export class Pace {
  private next = 0;
  /** True once she has been asked to say goodbye. */
  wrapping = false;
  constructor(private kind: Kind) {}

  /** The note that is due, if any. If several are due, only the latest matters. */
  noteAt(minutes: number): string | null {
    const stages = STAGES[this.kind];
    let note: string | null = null;
    while (this.next < stages.length && minutes >= stages[this.next].minute) {
      note = stages[this.next].note;
      this.wrapping = !!stages[this.next].last;
      this.next++;
    }
    return note;
  }
}
