import type { Hand, Vec } from "./arms.ts";

const hand = (at: Vec, fingers: Vec, palm: Vec, curl = 0.2, pinch = 0): Hand => ({ at, fingers, palm, curl, pinch });
/** Hand shapes. x is outwards, so one shape works for both sides. */
export const SHAPES = {
  /** Resting in front of her, one hand lightly over the other. */
  rest: hand([0.1, -0.31, 0.24], [-0.9, -0.12, 0.3], [-0.2, 0.25, -0.9], 0.35),
  /** Palms open, offering an idea. */
  open: hand([0.23, -0.24, 0.3], [0.25, 0.3, 0.9], [-0.55, 0.8, 0], 0.15),
  /** Palms facing each other, as if holding the idea. */
  hold: hand([0.15, -0.22, 0.32], [-0.1, 0.4, 0.9], [-1, 0.1, 0.1], 0.25),
  /** Thumb and forefinger together, for something exact. */
  exact: hand([0.17, -0.13, 0.32], [-0.25, 0.8, 0.5], [-0.5, -0.3, 0.8], 0.15, 1),
  /** An open hand towards the student. */
  you: hand([0.1, -0.22, 0.36], [0.05, 0.15, 1], [-0.25, 1, 0.1], 0.15),
  /** A hand on her chest. */
  me: hand([0.13, -0.19, 0.17], [-0.9, 0.4, 0.05], [-0.1, 0, -1], 0.2),
  wave: hand([0.27, -0.03, 0.2], [0.1, 1, 0.12], [-0.15, -0.1, 1], 0.08),
} satisfies Record<string, Hand>;
export type Shape = keyof typeof SHAPES;

type Which = "both" | "left" | "right";
const RISE = 0.4; // seconds that a hand needs to reach a new shape
const SOFT = 8.5; // how quickly hands follow. Lower is heavier.
const LONGEST = 3; // seconds
const KEPT = new Set<Shape>(["open", "hold"]);
const START_APART: Vec = [0, -0.015, 0.045]; // the right hand rests in front of the left, so that they never meet

/** Moves her hands between shapes with some weight, and adds small strokes on the words she stresses. */
export class Hands {
  private clock = 0;
  private plans: { at: number; which: Which; shape: Shape }[] = [];
  private strokes: { at: number; force: number }[] = [];
  private current: Record<"left" | "right", Shape> = { left: "rest", right: "rest" };
  private springs = { left: spring(rested("left")), right: spring(rested("right")) };
  /** When she lowers her hands, unless more speech comes. */
  private until = 0;
  private since = 0; // when the current shape began
  private lead: "left" | "right" = "right";

  /** Her hands arrive at a shape `after` seconds from now, and stay up for at least `hold` more. */
  show(shape: Shape, which: Which, after: number, hold: number) {
    const at = this.clock + Math.max(0, after - RISE);
    this.plans = this.plans.filter((plan) => plan.at < at);
    this.plans.push({ at, which, shape });
    this.until = Math.max(this.until, this.clock + after + hold);
  }
  /** Keeps open hands up while she is still talking, but nobody holds one shape for long. Pointed gestures end by themselves. */
  keep(after: number) {
    if (KEPT.has(this.current[this.lead])) this.until = Math.max(this.until, Math.min(this.clock + after, this.since + LONGEST));
  }
  stroke(after: number, force: number) { this.strokes.push({ at: this.clock + after, force }); }
  rest() { this.plans = []; this.strokes = []; this.until = 0; }
  get up() { return this.current.left !== "rest" || this.current.right !== "rest" || this.plans.length > 0; }
  /** The hand she uses for gestures with one hand. */
  get main() { return this.lead; }
  swap() { this.lead = this.lead === "left" ? "right" : "left"; }

  update(dt: number): { left: Hand; right: Hand } {
    this.clock += dt;
    for (const { which, shape } of this.plans.filter(({ at }) => at <= this.clock)) {
      this.since = this.clock;
      this.current = { left: "rest", right: "rest" };
      if (which !== "right") this.current.left = shape;
      if (which !== "left") this.current.right = shape;
    }
    this.plans = this.plans.filter(({ at }) => at > this.clock);
    if (this.clock > this.until && !this.plans.length) this.current = { left: "rest", right: "rest" };
    this.strokes = this.strokes.filter(({ at }) => this.clock < at + 0.45);
    // A stroke lifts a little, drops onto the word, and drifts back.
    const beat = this.strokes.reduce((sum, { at, force }) => sum + force * strokeAt(this.clock - at), 0);
    return { left: this.follow("left", beat, dt), right: this.follow("right", beat, dt) };
  }

  private follow(side: "left" | "right", beat: number, dt: number): Hand {
    const shape = this.current[side];
    const target = flat(shape === "rest" ? rested(side) : SHAPES[shape]);
    const lively = shape === "rest" ? 0.12 : side === this.lead ? 1 : 0.75; // hands do not copy each other exactly
    target[1] += beat * 0.085 * lively;
    target[2] -= beat * 0.04 * lively;
    target[4] += beat * 0.35 * lively; // the wrist follows through
    if (shape === "wave") target[3] += 0.38 * Math.sin(this.clock * 13);
    const phase = side === "left" ? 0 : 1.7;
    target[1] += 0.004 * Math.sin(this.clock * 1.1 + phase); // breathing reaches the hands too
    target[0] += 0.003 * Math.sin(this.clock * 0.7 + phase);
    const { value, speed } = this.springs[side];
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.01) {
      const step = Math.min(left, 0.01);
      target.forEach((goal, i) => {
        const rate = shape === "rest" ? SOFT * 0.65 : i === 1 || i === 3 || i === 4 ? SOFT * 1.7 : SOFT; // strokes and waves are quicker
        speed[i] += (rate * rate * (goal - value[i]) - 2 * rate * speed[i]) * step;
        value[i] += speed[i] * step;
      });
    }
    return round(value);
  }
}

const rested = (side: "left" | "right"): Hand =>
  side === "left" ? SHAPES.rest : { ...SHAPES.rest, at: SHAPES.rest.at.map((n, i) => n + START_APART[i]) as Vec };
const flat = ({ at, fingers, palm, curl, pinch }: Hand) => [...at, ...fingers, ...palm, curl, pinch];
const round = (n: number[]): Hand => ({ at: [n[0], n[1], n[2]], fingers: [n[3], n[4], n[5]], palm: [n[6], n[7], n[8]], curl: n[9], pinch: n[10] });
const spring = (hand: Hand) => ({ value: flat(hand), speed: flat(hand).map(() => 0) });
/** Up before the word, down on it, then back. */
function strokeAt(t: number): number {
  const bump = (middle: number, width: number) => { const x = (t - middle) / width; return Math.abs(x) < 1 ? (1 + Math.cos(Math.PI * x)) / 2 : 0; };
  return 0.8 * bump(-0.17, 0.17) - bump(0.06, 0.2);
}
