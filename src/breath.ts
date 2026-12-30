const smooth = (x: number) => { const n = Math.min(1, Math.max(0, x)); return n * n * (3 - 2 * n); };
type Phase = "in" | "out" | "rest";

/**
 * How full her lungs are, from 0 to 1. At rest no two breaths are alike: air goes in, leaves quickly at first and then slowly,
 * and there is a pause of its own length. To speak she takes a quick breath in the gap before a phrase and spends it on the words.
 */
export class Breath {
  private phase: Phase = "out";
  private clock = 0;
  private since = 0;
  private lasts = 1;
  private from = 0.2;
  private to = 0.03;
  private next?: { at: number; seconds: number; depth: number };
  private nextSigh: number;
  private value = 0.2;
  private speed = 0;
  private talking = false;

  constructor(private readonly random: () => number = Math.random) { this.nextSigh = this.between(35, 80); }

  /** A breath for speaking, which begins `after` seconds from now. */
  catch(after: number, seconds: number, depth: number) { this.next = { at: this.clock + Math.max(0, after), seconds, depth }; }

  /** `holding` is for a sip: nobody breathes and drinks at once. */
  update(dt: number, talking: boolean, holding = false): number {
    this.clock += dt;
    if (this.talking && !talking) { this.next = undefined; if (this.phase !== "in") this.go("out", 0.02, this.between(0.5, 0.9)); } // lets the rest go
    this.talking = talking;
    if (!holding) {
      this.since += dt;
      if (this.next && this.clock >= this.next.at) {
        const { seconds, depth } = this.next;
        this.next = undefined;
        this.go("in", Math.max(depth, this.value), seconds);
      } else if (this.since >= this.lasts) this.turn(talking);
    }
    const x = Math.min(1, this.since / this.lasts);
    const share = this.phase === "out" && !talking ? smooth(x ** 0.72) : smooth(x);
    const goal = this.from + (this.to - this.from) * share;
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.01) { // a chest has weight
      const step = Math.min(left, 0.01);
      this.speed += (576 * (goal - this.value) - 48 * this.speed) * step;
      this.value += this.speed * step;
    }
    return Math.max(0, this.value);
  }

  private turn(talking: boolean) {
    if (this.phase === "in") return this.go("out", talking ? 0.06 : this.between(0, 0.06), talking ? this.between(3.5, 5) : this.between(1.7, 2.9));
    if (this.phase === "out") return this.go("rest", this.to, talking ? 0.4 : this.between(0.15, 1.3));
    if (talking) return; // out of air: waits for the next gap between phrases
    const sigh = this.clock > this.nextSigh;
    if (sigh) this.nextSigh = this.clock + this.between(45, 100);
    this.go("in", sigh ? this.between(0.7, 0.85) : this.between(0.24, 0.46), sigh ? this.between(1.7, 2.1) : this.between(1.1, 1.8));
  }
  private go(phase: Phase, to: number, lasts: number) { Object.assign(this, { phase, to, lasts, from: this.value, since: 0 }); }
  private between(from: number, to: number) { return from + (to - from) * this.random(); }
}
