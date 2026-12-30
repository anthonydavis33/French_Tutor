import { add, cross, type Hand, type Quat, scale, times, type Vec } from "./arms.ts";

/** Her cup, in the units of the hand shapes: seen from between her shoulders, with x outwards on the side of the cup. */
export interface Cup {
  side: "left" | "right";
  /** The middle of its foot, on the saucer. */ home: Vec;
  /** Where its handle points, in radians from x towards her. */ handle: number;
  /** The front of her lips, where they meet. It moves with her. */ mouth: Vec;
  /** Metres in one unit, because arms differ and the cup does not. */ size: number;
  /** Where the handle lies in her hand, in metres from the wrist: across it, along the fingers, out of the palm. */ crook: Vec;
}
/** What the live cup has to do. `turn` is for the app's axes. */
export interface CupMove { held: boolean; turn: Quat; /** Where its handle belongs, seen from the bone of her hand. */ grip: Vec }

export const HANDLE = { out: 0.072, up: 0.06 }; // where her forefinger goes around the handle, from the middle of the foot
const RIM = { out: 0.0425, up: 0.0882 };
const BITE = 0.005; // how far the rim goes between her lips

// How she holds it: `pitch` lifts her fingers above the wrist, `roll` turns her palm down, `lift` is for the elbow.
const TABLE = { pitch: -0.2, roll: 0.32, lift: 0 };
const LIPS = { pitch: 0.5, roll: 0.1, lift: 0.1 };
const LIPS_HANDLE = -0.9; // out to her side and to the front
const TIP = 0.46; // radians that she tips the cup

const smooth = (x: number) => { const n = Math.min(1, Math.max(0, x)); return n * n * (3 - 2 * n); };
const mix = (a: Vec, b: Vec, k: number): Vec => add(scale(a, 1 - k), b, k);
const about = (axis: 0 | 1, angle: number): Quat => { const q: Quat = [0, 0, 0, Math.cos(angle / 2)]; q[axis] = Math.sin(angle / 2); return q; };

type Stage = "away" | "reach" | "hold" | "lift" | "drink" | "lower" | "leave";
const REACH = 0.75, SLIDE = 0.3, GRIP = 0.75, LIFT = 1.35, DRINK = 1.6, LOWER = 1.25, HURRY = 0.75, LEAVE = 0.7; // seconds

/** Takes the cup by its handle, drinks, and puts it back where it was. */
export class Sip {
  stage: Stage = "away";
  private since = 0;
  private hold = 0;
  private height = 0; // 0 on the saucer, 1 at her lips
  private late: [value: number, speed: number][] = [[0, 0], [0, 0]]; // the turn follows as softly as her hand does
  private hurried = false;

  constructor(readonly cup: Cup) { this.late[0][0] = cup.handle; }

  get busy() { return this.stage !== "away"; }
  /** 0 to 1: how much she is drinking right now. */
  get drinking() { return this.stage === "drink" ? smooth((this.since - 0.1) / 0.55) * smooth((DRINK - this.since) / 0.4) : 0; }
  get atLips() { return smooth((this.height - 0.6) / 0.4); }
  /** Where she has to look: at the cup as it comes and as it finds its saucer. 0 is the table, 1 her lips. */
  get watched(): number | undefined {
    if (this.stage === "lift") return this.height > 0.2 ? this.height : undefined;
    if (this.stage === "drink") return this.since < DRINK - 0.25 ? 1 : undefined;
    return this.stage === "lower" && !this.hurried && this.height > 0 && this.height < 0.45 ? this.height : undefined;
  }

  /** Holds the cup on the table for some seconds, and then drinks. */
  begin(hold = 0) { if (!this.busy) { this.hold = hold; this.hurried = false; this.go("reach"); } }
  /** She is needed: puts the cup down without drinking. */
  stop() {
    this.hurried = true;
    if (this.stage === "reach") this.go("away");
    else if (this.stage === "hold") this.go("leave");
    else if (this.stage === "lift" || this.stage === "drink") this.go("lower");
  }

  private go(stage: Stage) { this.stage = stage; this.since = 0; }

  /** Where the hand has to be, or nothing when it is free. */
  update(dt: number): { hand?: Hand; move: CupMove } {
    this.since += dt;
    if (this.stage === "reach" && this.since > REACH) this.go("hold");
    else if (this.stage === "hold" && this.since > GRIP + this.hold) this.go("lift");
    else if (this.stage === "lift") { this.height = Math.min(1, this.height + dt / LIFT); if (this.since > LIFT + 0.15) this.go("drink"); }
    else if (this.stage === "drink" && this.since > DRINK) this.go("lower");
    else if (this.stage === "lower") {
      this.height = Math.max(0, this.height - dt / (this.hurried ? HURRY : LOWER));
      if (!this.height && this.since > (this.hurried ? HURRY : LOWER) + 0.35) this.go("leave");
    } else if (this.stage === "leave" && this.since > LEAVE) this.go("away");

    const { home, handle, mouth, side, size, crook } = this.cup;
    const up = smooth(this.height);
    const tip = TIP * this.drinking;
    const angle = handle + (LIPS_HANDLE - handle) * up;
    const out: Vec = [Math.cos(angle), 0, -Math.sin(angle)];
    // At her lips the near edge of the rim lies between them, and the cup tips around that edge.
    const edge = add(mouth, [0, -0.002, -BITE], 1 / size);
    const lips = add(edge, [0, RIM.out * Math.sin(tip) - RIM.up * Math.cos(tip), RIM.out * Math.cos(tip) + RIM.up * Math.sin(tip)], 1 / size);
    // Up first and in front of her, and only then in to her lips, so that it never brushes past her chin.
    const foot = mix(home, lips, smooth(this.height / 0.9));
    foot[2] = home[2] + (lips[2] - home[2]) * smooth((this.height - 0.12) / 0.88);

    const [turned, tipped] = this.late.map((spring, i) => {
      const goal = [angle, tip][i];
      for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.01) {
        const step = Math.min(left, 0.01);
        spring[1] += (FOLLOW * FOLLOW * (goal - spring[0]) - 2 * FOLLOW * spring[1]) * step;
        spring[0] += spring[1] * step;
      }
      return spring[0];
    });
    const turn = times(about(0, -tipped), about(1, side === "left" ? turned : Math.PI - turned));
    const move: CupMove = { grip: [side === "left" ? crook[0] : -crook[0], crook[1], crook[2]], held: ["lift", "drink", "lower"].includes(this.stage) || (this.stage === "hold" && this.since > GRIP * 0.85), turn };
    if (this.stage === "away") return { move };

    // Her hand and the cup turn as one: the palm faces the cup, and her fingers go around the handle.
    const between = (part: keyof typeof TABLE) => TABLE[part] + (LIPS[part] - TABLE[part]) * up;
    const [pitch, roll] = [between("pitch"), between("roll")];
    const tilted = ([x, y, z]: Vec): Vec => [x, y * Math.cos(tip) - z * Math.sin(-tip), y * Math.sin(-tip) + z * Math.cos(tip)];
    const forward = add(scale([Math.sin(angle), 0, Math.cos(angle)], Math.cos(pitch)), [0, 1, 0], Math.sin(pitch));
    const level = scale(out, -1);
    const fingers = tilted(forward);
    const palm = tilted(add(scale(level, Math.cos(roll)), cross(forward, level), Math.sin(roll)));
    const grab = add(foot, tilted(add(scale(out, HANDLE.out), [0, 1, 0], HANDLE.up)), 1 / size);
    const inHand = add(add(scale(cross(fingers, palm), crook[0]), fingers, crook[1]), palm, crook[2]);
    // She comes from the side with open fingers, slides them past the handle, and closes them. And the other way round.
    const { stage, since } = this;
    const beside = stage === "reach" || (stage === "leave" && since > LEAVE * 0.35);
    const open = beside || stage === "leave" || (stage === "hold" && since < SLIDE);
    // On the way she stays on her side of the cup, so that her fingers go around it and not through it.
    const back = stage === "reach" ? 0.15 * (1 - smooth((since - 0.25) / 0.3)) : beside ? 0.15 * smooth((since - LEAVE * 0.5) / 0.15) : 0;
    const at = add(add(add(grab, inHand, -1 / size), palm, beside ? -0.05 : 0), fingers, -back);
    return { hand: { at, fingers, palm, curl: 0.12, pinch: 0, grip: open ? 0.12 : 1, lift: between("lift"), hold: crook, steady: open ? 0 : 1 }, move };
  }
}
/** How quickly her hand and the cup follow. */
export const FOLLOW = 10;
