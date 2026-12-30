import { drop, type Hand, type Vec } from "./arms.ts";
import { FOLLOW } from "./sip.ts";

const hand = (at: Vec, fingers: Vec, palm: Vec, curl = 0.2, pinch = 0): Hand => ({ at, fingers, palm, curl, pinch });
/** Hand shapes. x is outwards, so one shape works for both sides. */
export const SHAPES = {
  /** Resting in front of her, one hand lightly over the other. */
  rest: hand([0.1, -0.31, 0.24], [-0.9, -0.12, 0.3], [-0.2, 0.25, -0.9], 0.35),
  /** Hands open, offering an idea. Palms tilt up but never turn over: people rarely go further than halfway. */
  open: hand([0.21, -0.2, 0.26], [0.12, 0.3, 0.95], [-0.85, 0.5, 0], 0.2),
  /** Palms facing each other, as if holding the idea. */
  hold: hand([0.14, -0.19, 0.27], [-0.1, 0.35, 0.93], [-1, 0.1, 0.1], 0.25),
  /** Thumb and forefinger together, for something exact. */
  exact: hand([0.17, -0.12, 0.27], [-0.25, 0.8, 0.5], [-0.5, -0.3, 0.8], 0.15, 1),
  /** An open hand towards the student. */
  you: hand([0.13, -0.19, 0.31], [0, 0.22, 0.97], [-0.8, 0.6, 0], 0.18),
  /** A hand on her chest. */
  me: hand([0.14, -0.12, 0.16], [-0.9, 0.35, 0.2], [-0.1, 0, -1], 0.12),
  /** Elbows by her sides, wrists on the edge of the table, hands loose and half on their sides. */
  table: hand([0.125, -0.2, 0.27], [-0.62, 0.09, 0.78], [-0.3, -0.95, 0], 0.12),
  wave: hand([0.27, -0.03, 0.2], [0.1, 1, 0.12], [-0.15, -0.1, 1], 0.08),
} satisfies Record<string, Hand>;
export type Shape = keyof typeof SHAPES;

type Which = "both" | "left" | "right";
const RISE = 0.4; // seconds that a hand needs to reach a new shape
const SOFT = 8.5; // how quickly hands follow. Lower is heavier.
const LONGEST = 3; // seconds
const KEPT = new Set<Shape>(["open", "hold"]);
const OVER_TABLE = 0.015; // the air under a hand that gestures
const HOP = 0.018; // how far a hand lifts when it moves to another place on the table
const APART: Vec = [-0.01, -0.015, 0.035]; // the right hand rests a little in front of the left

/** Ways to lay her hands on the table: where, and which way the fingers point. Nobody sits in one pose for a whole lesson. */
type Lie = { at: [x: number, z: number]; fingers: Vec; curl: number };
const lie = (x: number, z: number, fingers: Vec, curl = 0.12): Lie => ({ at: [x, z], fingers, curl });
const LIES: { left: Lie; right: Lie }[] = [
  { left: lie(0.125, 0.27, [-0.62, 0.09, 0.78]), right: lie(0.115, 0.305, [-0.62, 0.09, 0.78]) },
  { left: lie(0.165, 0.28, [-0.38, 0.09, 0.92], 0.2), right: lie(0.16, 0.265, [-0.42, 0.09, 0.9], 0.16) },
  { left: lie(0.14, 0.235, [-0.82, 0.09, 0.56], 0.18), right: lie(0.125, 0.325, [-0.4, 0.09, 0.9], 0.1) },
  { left: lie(0.13, 0.32, [-0.45, 0.09, 0.88], 0.1), right: lie(0.145, 0.24, [-0.82, 0.09, 0.56], 0.2) },
];

/** Moves her hands between shapes with some weight, and adds small strokes on the words she stresses. */
export class Hands {
  private table?: number;
  private clock = 0;
  private plans: { at: number; which: Which; shape: Shape }[] = [];
  private strokes: { at: number; force: number }[] = [];
  private current: Record<"left" | "right", Shape> = { left: "rest", right: "rest" };
  private springs = { left: spring(rested("left")), right: spring(rested("right")) };
  private lying = LIES[0];
  private shifted = -Infinity;
  private taken?: { side: "left" | "right"; hand: Hand }; // a hand that is busy with the cup
  private hold?: Vec; // where the cup lies in that hand
  /** The side with a cup beside it, which gestures have to stay clear of. */
  cupSide?: "left" | "right";
  /** When she lowers her hands, unless more speech comes. */
  private until = 0;
  private since = 0; // when the current shape began
  private lead: "left" | "right" = "right";

  /** Seats her at a table this high, in the same units as the shapes. Without one, her hands rest in front of her. */
  sitAt(table: number) {
    this.table = table;
    this.springs = { left: spring(rested("left", table)), right: spring(rested("right", table)) };
  }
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
  get main() { return this.taken ? (this.taken.side === "left" ? "right" : "left") : this.lead; }
  /** Leads one hand by itself, whatever the other one does. */
  take(side: "left" | "right", hand?: Hand) { this.taken = hand && { side, hand }; }
  /** Lays her hands down in another way. `random` is from 0 to 1. */
  shift(random: number) {
    const others = LIES.filter((lie) => lie !== this.lying);
    this.lying = others[Math.min(others.length - 1, Math.floor(random * others.length))];
    if (!this.up) this.shifted = this.clock;
  }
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
    const cup = this.taken?.side === side ? this.taken.hand : undefined;
    const shape = this.current[side];
    const target = flat(cup ?? (shape === "rest" ? rested(side, this.table, this.lying) : SHAPES[shape]));
    if (cup) {
      this.hold = cup.hold;
      return this.ease(side, target, () => FOLLOW, dt);
    }
    const lively = shape === "rest" ? 0.12 : side === this.lead ? 1 : 0.75; // hands do not copy each other exactly
    target[1] += beat * 0.085 * lively;
    target[2] -= beat * 0.04 * lively;
    target[4] += beat * 0.35 * lively; // the wrist follows through
    if (shape === "wave") target[3] += 0.38 * Math.sin(this.clock * 13);
    const phase = side === "left" ? 0 : 1.7;
    const lying = this.table !== undefined && shape === "rest";
    if (!lying) { // hands in the air are never quite still
      target[1] += 0.004 * Math.sin(this.clock * 1.1 + phase);
      target[0] += 0.003 * Math.sin(this.clock * 0.7 + phase);
    }
    if (this.table !== undefined) {
      const floor = this.table + drop(round(target));
      const hop = Math.sin(Math.PI * Math.min(1, Math.max(0, (this.clock - this.shifted) / 0.55))) * HOP;
      target[1] = lying ? floor + Math.max(0, beat) * 0.01 + hop : Math.max(target[1], floor + OVER_TABLE);
      if (side === this.cupSide && shape !== "wave") target[0] = Math.min(target[0], 0.165);
    }
    // Strokes and waves are quicker.
    return this.ease(side, target, (i) => (shape === "rest" ? SOFT * 0.65 : i === 1 || i === 3 || i === 4 ? SOFT * 1.7 : SOFT), dt);
  }

  private ease(side: "left" | "right", target: number[], rateOf: (part: number) => number, dt: number): Hand {
    const { value, speed } = this.springs[side];
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.01) {
      const step = Math.min(left, 0.01);
      target.forEach((goal, i) => {
        const rate = rateOf(i);
        speed[i] += (rate * rate * (goal - value[i]) - 2 * rate * speed[i]) * step;
        value[i] += speed[i] * step;
      });
    }
    // Hands swing a little past where they are going, but not through a table.
    const lowest = this.table === undefined ? -Infinity : this.table + drop(round(value));
    if (value[1] < lowest) { value[1] = lowest; speed[1] = Math.max(0, speed[1]); }
    return { ...round(value), ...(side === this.cupSide && this.hold && { hold: this.hold }) };
  }
}

const rested = (side: "left" | "right", table?: number, lying = LIES[0]): Hand => {
  if (table === undefined) return { ...SHAPES.rest, at: side === "left" ? SHAPES.rest.at : SHAPES.rest.at.map((n, i) => n + APART[i]) as Vec };
  const { at: [x, z], fingers, curl } = lying[side];
  const shape = { ...SHAPES.table, fingers, curl };
  return { ...shape, at: [x, table + drop(shape), z], lay: 1 };
};
const flat = ({ at, fingers, palm, curl, pinch, grip = 0, lift = 0, steady = 0, lay = 0 }: Hand) => [...at, ...fingers, ...palm, curl, pinch, grip, lift, steady, lay];
const round = (n: number[]): Hand => ({ at: [n[0], n[1], n[2]], fingers: [n[3], n[4], n[5]], palm: [n[6], n[7], n[8]], curl: n[9], pinch: n[10], grip: n[11], lift: n[12], steady: share(n[13]), lay: share(n[14]) });
const share = (n: number) => Math.min(1, Math.max(0, n));
const spring = (hand: Hand) => ({ value: flat(hand), speed: flat(hand).map(() => 0) });
/** Up before the word, down on it, then back. */
function strokeAt(t: number): number {
  const bump = (middle: number, width: number) => { const x = (t - middle) / width; return Math.abs(x) < 1 ? (1 + Math.cos(Math.PI * x)) / 2 : 0; };
  return 0.8 * bump(-0.17, 0.17) - bump(0.06, 0.2);
}
