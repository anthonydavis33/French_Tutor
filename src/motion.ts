import type { Hand } from "./arms.ts";
import { Hands } from "./hands.ts";
import type { Cue } from "./lips/align.ts";

export type Mood = "idle" | "listening" | "thinking";
/** What she is saying around this moment. `t` is where she is in it, in seconds. */
export interface Speech { cues: Cue[]; t: number }
/** `face` holds face shapes and head and body turns in radians. `gaze` is where she looks, in radians away from the camera. */
export interface Frame { face: Record<string, number>; gaze: { x: number; y: number }; hands: { left: Hand; right: Hand } }

const VOWELS = "aeEiyuoO2@A50";
const AHEAD = 0.55; // seconds. Movements start this long before the word they belong to.
const HEAD = ["headRotateX", "headRotateY", "headRotateZ", "bodyRotateX", "bodyRotateY", "bodyRotateZ"];
const FACE = ["browInnerUp", "browOuterUpLeft", "browOuterUpRight", "cheekSquintLeft", "cheekSquintRight", "mouthSmileLeft", "mouthSmileRight", "eyeSquintLeft", "eyeSquintRight"];

/** Words that people often say with their hands. */
const WAVE = new Set(["bonjour", "bonsoir", "salut", "coucou", "hello", "hi", "bye", "goodbye", "revoir"]);
const ME = new Set(["je", "j'ai", "j'aime", "moi", "i", "i'm", "my", "me"]);
const YOU = new Set(["tu", "vous", "toi", "you", "your", "say", "repeat", "try", "dites", "répétez", "essayez"]);
const EXACT = new Set(["un", "une", "le", "la", "masculine", "feminine", "almost", "presque", "exactly", "exactement", "sound", "listen", "écoutez"]);

/** A movement that rises to its peak and falls back. */
interface Beat { at: number; rise: number; hold: number; fall: number; face: Record<string, number> }
const smooth = (x: number) => { const n = Math.min(1, Math.max(0, x)); return n * n * (3 - 2 * n); };
const both = (name: string, value: number) => ({ [`${name}Left`]: value, [`${name}Right`]: value });
const brows = (value: number) => ({ browInnerUp: value, ...both("browOuterUp", value * 0.8) });

/**
 * Moves her head, brows, eyes and body the way people do in conversation. While she speaks, movement belongs to the words:
 * small nods and raised brows on stressed syllables, a new head position for each phrase, blinks where phrases end,
 * and hands that rise for a phrase, beat on its stressed words, and come down after it.
 * While the student speaks she stays with them, and nods when they pause.
 */
export class Motion {
  private readonly hands = new Hands();
  private nextGesture = 0; // words with a gesture of their own should stay special
  private nextWave = 0;
  private clock = 0;
  private beats: Beat[] = [];
  private springs = new Map<string, { value: number; speed: number }>();
  private pose: Record<string, number> = {}; // where her head rests during this phrase
  private planned = -Infinity; // speech up to here already has its movements
  private lastT = 0;
  private nextNod = 0;
  private nextBrow = 0;
  private mood: Mood = "idle";
  private speaking = false;
  private blinkAt = 1.5;
  private nextBlink = 1.5;
  private away = { x: 0, y: 0, until: 0 };
  private contactSince = 0;
  private flick = { x: 0, y: 0, until: 0 };
  private gaze = { x: 0, y: 0 };
  private voiced = 0; // how long the student has been talking
  private quiet = 0;

  constructor(private readonly random: () => number = Math.random) {}

  sitAt(table: number) { this.hands.sitAt(table); }

  /** The student's voice, so that she can nod when they pause. */
  hear(pcm: Int16Array, rate = 16000) {
    let sum = 0;
    for (const n of pcm) sum += n * n;
    const seconds = pcm.length / rate;
    if (Math.sqrt(sum / (pcm.length || 1)) > 500) { this.voiced += seconds; this.quiet = 0; } else this.quiet += seconds;
    if (this.quiet < 0.3 || this.voiced < 0.7 || this.clock < this.nextNod) return;
    this.voiced = 0;
    this.nextNod = this.clock + this.between(2, 4);
    const deep = this.between(0.05, 0.09);
    this.beat(0.18, 0.02, 0.25, { headRotateX: deep });
    if (this.random() < 0.6) this.beat(0.62, 0.02, 0.3, { headRotateX: deep * 0.6 });
    if (this.random() < 0.4) this.beat(0.4, 0.8, 0.8, { ...both("mouthSmile", 0.15), ...both("cheekSquint", 0.15) });
  }

  update(dt: number, mood: Mood, speech?: Speech): Frame {
    this.clock += dt;
    if (speech) this.plan(speech);
    if (!!speech !== this.speaking || mood !== this.mood) this.change(mood, !!speech);
    const target: Record<string, number> = {};
    for (const name of [...HEAD, ...FACE]) target[name] = this.pose[name] ?? 0;
    this.beats = this.beats.filter(({ at, hold, fall }) => this.clock < at + hold + fall);
    for (const { at, rise, hold, fall, face } of this.beats) {
      const amount = this.clock < at + hold ? smooth((this.clock - at + rise) / rise) : 1 - smooth((this.clock - at - hold) / fall);
      for (const name in face) target[name] += face[name] * amount;
    }
    // Nobody holds perfectly still, but this stays below what the eye reads as a movement of its own.
    const wave = (speed: number, offset: number) => Math.sin(this.clock * speed + offset) + Math.sin(this.clock * speed * 1.618 + offset * 2);
    target.headRotateX += 0.005 * wave(0.7, 0);
    target.headRotateY += 0.007 * wave(0.5, 1);
    target.headRotateZ += 0.005 * wave(0.4, 2);
    target.bodyRotateY += 0.004 * wave(0.3, 3);
    target.bodyRotateX += 0.003 * wave(0.35, 4);

    const face: Record<string, number> = {};
    for (const name in target) face[name] = this.follow(name, target[name], name.startsWith("body") ? 5 : name.startsWith("head") ? 11 : 16, dt);
    const shut = this.blink();
    Object.assign(face, both("eyeBlink", shut));
    return { face, gaze: this.look(dt), hands: this.hands.update(dt) };
  }

  /** Eased movement with some weight to it. Higher speeds follow sooner. */
  private follow(name: string, target: number, speed: number, dt: number): number {
    let spring = this.springs.get(name);
    if (!spring) this.springs.set(name, spring = { value: target, speed: 0 });
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.01) {
      const step = Math.min(left, 0.01);
      spring.speed += (speed * speed * (target - spring.value) - 2 * speed * spring.speed) * step;
      spring.value += spring.speed * step;
    }
    return spring.value;
  }

  private change(mood: Mood, speaking: boolean) {
    const [stopped, moodBefore] = [this.speaking && !speaking, this.mood];
    this.speaking = speaking;
    this.mood = mood;
    if (speaking) return;
    if (stopped) { this.planned = -Infinity; if (mood === "listening") this.beats = []; } // cut off: drop what she was going to do
    if (mood !== "idle") this.hands.rest();
    if (stopped || mood !== moodBefore) this.voiced = this.quiet = 0;
    if (mood === "listening") {
      this.pose = { bodyRotateX: 0.03, headRotateZ: this.side(0.03, 0.06), ...brows(0.1), ...both("mouthSmile", 0.15), ...both("cheekSquint", 0.1) };
      this.away.until = 0;
    } else if (mood === "thinking") {
      this.pose = { headRotateX: -0.02, headRotateY: this.side(0.03, 0.06), headRotateZ: this.side(0.02, 0.04), browInnerUp: 0.15 };
      this.glance(this.side(0.2, 0.32), this.between(-0.2, -0.08), this.between(0.7, 1.2));
    } else this.pose = { headRotateZ: this.side(0.01, 0.03), ...both("mouthSmile", 0.15), ...both("cheekSquint", 0.1) };
  }

  /** Gives the words she is about to say their movements. */
  private plan({ cues, t }: Speech) {
    if (t < this.lastT - 0.3) this.planned = -Infinity; // a new reply, or a replay
    this.lastT = t;
    this.planned = Math.max(this.planned, t - 0.1);
    for (let i = cues.findIndex((cue) => cue.start > this.planned); i >= 0 && i < cues.length && cues[i].start < t + AHEAD; i++) {
      const cue = cues[i];
      this.planned = cue.start;
      const at = this.clock + cue.start - t;
      const previous = cues[i - 1];
      if (!previous || previous.mark || cue.start - previous.end > 0.25) this.phrase(at, cue.start, cues);
      this.hands.keep(at + 0.7 - this.clock);
      if (cue.word) this.word(at, cue.word);
      if (cue.mark) this.ending(at + cue.end - cue.start, cue.mark);
      if (VOWELS.includes(cue.sound)) this.stress(at, cue, cues, i);
    }
  }

  private phrase(at: number, start: number, cues: Cue[]) {
    const lively = this.between(0.6, 1);
    this.pose = {
      headRotateX: this.between(-0.025, 0.035), headRotateY: this.side(0.02, 0.085) * lively, headRotateZ: this.side(0.015, 0.06) * lively,
      bodyRotateX: this.between(0, 0.025), bodyRotateY: this.side(0, 0.03), ...both("mouthSmile", this.between(0.04, 0.14)),
    };
    // People look away now and then as a longer thought begins, and come back before it ends.
    const end = cues.find((cue) => cue.start >= start && cue.mark)?.end ?? start;
    if (end - start > 1.2 && this.clock - this.contactSince > 3 && this.random() < 0.45) {
      this.glance(this.side(0.12, 0.26), this.between(-0.06, 0.12), Math.min(this.between(0.5, 1), end - start - 0.6));
    }
    if (this.random() < 0.35) this.raise(at, this.between(0.15, 0.3));
    // Short phrases, and some long ones, need no hands.
    const words = cues.filter((cue) => cue.start >= start && cue.word && (cue.start < end || end === start)).length;
    if (words < 3 || at < this.nextGesture || this.random() > 0.75) return;
    if (this.random() < 0.3) this.hands.swap();
    const pick = this.random();
    if (pick < 0.35) this.hands.show("open", "both", at + 0.15 - this.clock, 0.9);
    else if (pick < 0.65) this.hands.show("hold", "both", at + 0.15 - this.clock, 0.9);
    else this.hands.show("open", this.hands.main, at + 0.15 - this.clock, 0.9);
  }

  /** Some words bring a gesture of their own. */
  private word(at: number, word: string) {
    const after = at - this.clock;
    if (WAVE.has(word)) {
      if (at < this.nextWave) return;
      this.nextWave = at + 20;
      this.nextGesture = at + 1.3;
      return this.hands.show("wave", this.hands.main, after + 0.1, 0.9);
    }
    if (at < this.nextGesture) return;
    const [shape, chance] = ME.has(word) ? ["me", 0.45] as const : YOU.has(word) ? ["you", 0.5] as const : EXACT.has(word) ? ["exact", 0.35] as const : [];
    if (!shape || this.random() > chance) return;
    this.nextGesture = at + this.between(2, 4);
    this.hands.show(shape, this.hands.main, after + 0.05, 0.8);
  }

  private ending(at: number, mark: string) {
    if (mark === "?") {
      // Hands the turn to the student.
      if (at > this.nextGesture - 1.5) { this.nextGesture = at + 1.5; this.hands.show("you", this.hands.main, at - this.clock, 1.1); }
      this.raise(at - 0.1, 0.45, 0.6);
      this.beat(at - this.clock, 0.6, 0.6, { headRotateZ: this.side(0.05, 0.08), headRotateX: -0.03, bodyRotateX: 0.02 });
    } else if (mark === "!") {
      this.beat(at - this.clock, 0.7, 0.9, { ...both("mouthSmile", 0.25), ...both("cheekSquint", 0.3), ...both("eyeSquint", 0.12) });
    } else if (mark !== "," && this.random() < 0.5) this.beat(at - this.clock, 0.05, 0.4, { headRotateX: 0.045 }); // settles the sentence
    if (this.clock - this.blinkAt > 1.2 && this.random() < 0.55) this.nextBlink = at + this.between(0, 0.15);
  }

  /** A syllable stands out when it is longer or louder than those around it. */
  private stress(at: number, cue: Cue, cues: Cue[], i: number) {
    const weight = ({ start, end, strength }: Cue) => 0.6 * strength + 0.4 * Math.min(1, (end - start) / 0.18);
    const near = cues.slice(Math.max(0, i - 14), i + 15).filter((other) => VOWELS.includes(other.sound));
    const stress = weight(cue) - near.reduce((sum, other) => sum + weight(other), 0) / near.length;
    if (stress < 0.04 || at < this.nextNod) return;
    const force = Math.min(1, 0.45 + stress * 3);
    this.nextNod = at + this.between(0.45, 0.95);
    this.beat(at - this.clock + 0.04, 0.03, 0.28, { headRotateX: 0.075 * force, headRotateY: this.side(0, 0.02), bodyRotateX: 0.02 * force });
    this.hands.stroke(at - this.clock, force);
    if (force > 0.6 && at > this.nextBrow) this.raise(at - 0.05, 0.35 * force);
  }

  private raise(at: number, amount: number, hold = 0.15) {
    this.nextBrow = at + this.between(1.4, 2.8);
    this.beat(at - this.clock, hold, 0.4, brows(amount));
  }

  /** Peaks `after` seconds from now. */
  private beat(after: number, hold: number, fall: number, face: Record<string, number>) {
    this.beats.push({ at: this.clock + after, rise: Math.min(0.22, Math.max(0.12, after)), hold, fall, face });
  }

  /** How far her eyes are shut. Lids fall quickly, touch for a moment, and open more slowly: a third of a second in all. */
  private blink(): number {
    if (this.clock >= this.nextBlink) {
      this.blinkAt = this.clock;
      this.nextBlink = this.clock + (this.random() < 0.1 ? 0.42 : this.between(1.8, this.mood === "listening" ? 6.5 : 5));
    }
    const since = this.clock - this.blinkAt;
    return since < 0.12 ? smooth(since / 0.085) : 1 - smooth((since - 0.12) / 0.2);
  }

  private glance(x: number, y: number, seconds: number) {
    this.away = { x, y, until: this.clock + seconds };
    if (this.clock - this.blinkAt > 1 && this.random() < 0.6) this.nextBlink = this.clock; // people often blink as their eyes jump
  }

  private look(dt: number) {
    const looksAway = this.clock < this.away.until;
    if (looksAway) this.contactSince = this.clock;
    if (this.clock > this.flick.until) { // eyes wander over a face in tiny jumps
      this.flick = { x: this.between(-0.022, 0.022), y: this.between(-0.012, 0.022), until: this.clock + this.between(0.5, 2.2) };
    }
    const target = looksAway ? this.away : this.flick;
    const step = 1 - Math.exp(-dt / 0.022); // eyes jump, they do not glide
    this.gaze.x += (target.x - this.gaze.x) * step;
    this.gaze.y += (target.y - this.gaze.y) * step;
    return this.gaze;
  }

  private between(from: number, to: number) { return from + (to - from) * this.random(); }
  private side(from: number, to: number) { return this.between(from, to) * (this.random() < 0.5 ? -1 : 1); }
}
