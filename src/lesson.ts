export interface Turn {
  you: string;
  her: string;
  /** What the second listener heard. Missing if that check did not run. */
  said?: string;
  mistake?: boolean;
}

const NOTES_EVERY = 6; // replies

/** Keeps the lesson's text, and decides when the teacher needs a written reminder of it. */
export class LessonLog {
  readonly turns: Turn[] = [{ you: "", her: "" }];
  private notes = "";
  private noted = 0; // turns already covered by the notes

  get current(): Turn { return this.turns[this.turns.length - 1]; }

  beginTurn() { this.turns.push({ you: "", her: "" }); }
  add(who: "you" | "her", text: string) { this.current[who] += text; }

  /** Old audio drops out of her memory, so every few replies the text is condensed into notes. */
  notesRequest(): { text: string; upTo: number } | null {
    if (this.turns.length - this.noted < NOTES_EVERY) return null;
    const lines = this.turns.slice(this.noted).map((t) => `You: ${t.you.trim() || "(nothing heard)"}\nCamille: ${t.her.trim()}`);
    const recent = lines.join("\n").slice(-6000);
    return { text: `Earlier notes: ${this.notes || "none"}\n\nNew transcript:\n${recent}`, upTo: this.turns.length };
  }
  saveNotes(notes: string, upTo: number) { this.notes = notes.slice(0, 1200); this.noted = upTo; }

  transcript(): string {
    return this.turns.flatMap((t) => [t.you && `You: ${t.you.trim()}`, t.her && `Camille: ${t.her.trim()}`]).filter(Boolean).join("\n");
  }
}
