import type { Hand, Vec } from "./arms.ts";
import { Breath } from "./breath.ts";
import { Hands } from "./hands.ts";
import type { Cue } from "./lips/align.ts";
import { type Cup, type CupMove, Sip } from "./sip.ts";

export type Mood = "idle" | "listening" | "thinking";
/** What she is saying around this moment. `t` is where she is in it, in seconds. */
export interface Speech { cues: Cue[]; t: number }
/** `face` holds face shapes and head and body turns in radians. `gaze` is where she looks, in radians away from the camera. */
export interface Frame { face: Record<string, number>; gaze: { x: number; y: number }; hands: { left: Hand; right: Hand }; /** How full her lungs are, 0 to 1. */ breath: number; cup?: CupMove }
/** How an answer went. `unsure` is for one she could not hear. */
export type Verdict = "right" | "wrong" | "unsure";

const VOWELS = "aeEiyuoO2@A50";
const AHEAD = 0.55; // seconds. Movements start this long before the word they belong to.
const HEAD = ["headRotateX", "headRotateY", "headRotateZ", "bodyRotateX", "bodyRotateY", "bodyRotateZ"];
const FACE = ["browInnerUp", "browOuterUpLeft", "browOuterUpRight", "cheekSquintLeft", "cheekSquintRight", "mouthSmileLeft", "mouthSmileRight", "eyeSquintLeft", "eyeSquintRight", "mouthPressLeft", "mouthPressRight", "mouthPucker", "jawOpen"];

const PRAISE = new Set(["bravo", "parfait", "excellent", "excellente", "super", "génial", "perfect", "great", "wonderful", "fantastic", "exactement", "exactly", "bien"]);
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
  private readonly breath: Breath;
  private nextGesture = 0; // words with a gesture of their own should stay special
  private nextWave = 0;
  private nextPraise = 0;
  private sip?: Sip;
  private nextSip = 0;
  private nextShift = 0; // when she next sits a little differently
  private moodSince = 0;
  private later: { at: number; run: () => void }[] = [];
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

  constructor(private readonly random: () => number = Math.random) { this.breath = new Breath(random); }

  sitAt(table: number, cup?: Cup) {
    this.hands.sitAt(table);
    this.sip = cup && new Sip(cup);
    this.hands.cupSide = cup?.side;
    this.nextSip = this.between(20, 40);
  }

  /** Where her lips are, so that the cup finds them. */
  mouthAt(mouth: Vec) { if (this.sip) this.sip.cup.mouth = mouth; }

  /** Reaches for the cup now, if it is free. */
  drink() {
    if (!this.sip || this.sip.busy) return;
    const { side, home } = this.sip.cup;
    this.nextSip = this.clock + this.between(50, 110);
    this.sip.begin(this.random() < 0.4 ? this.between(1.5, 5) : 0);
    this.glance(side === "left" ? 0.3 : -0.3, Math.min(0.42, -home[1]), 0.65);
  }

  /** Shows on her face how the answer went, before she says anything. */
  react(verdict: Verdict) {
    const strong = this.between(0.75, 1.1);
    this.away.until = Math.min(this.away.until, this.clock + 0.1); // looks back at the student
    if (verdict === "right") {
      this.beat(0.25, 1.3, 1, { ...both("mouthSmile", 0.6 * strong), ...both("cheekSquint", 0.55 * strong), ...both("eyeSquint", 0.25 * strong) });
      this.raise(this.clock + 0.2, 0.45 * strong, 0.35);
      this.beat(0.38, 0.02, 0.26, { headRotateX: 0.075 * strong });
      if (this.random() < 0.6) this.beat(0.82, 0.02, 0.3, { headRotateX: 0.05 * strong });
      else this.beat(0.8, 0.8, 0.8, { headRotateZ: this.side(0.04, 0.06) });
    } else if (verdict === "wrong") { // kind and curious, never disappointed
      this.beat(0.3, 1, 0.9, { headRotateZ: this.side(0.06, 0.09), headRotateX: 0.02, bodyRotateX: 0.03, browInnerUp: 0.75 * strong, ...both("mouthPress", 0.45 * strong), ...both("mouthSmile", 0.12), ...both("eyeSquint", 0.12) });
    } else {
      this.beat(0.3, 1.4, 0.8, { ...brows(0.75 * strong), headRotateZ: this.side(0.08, 0.11), headRotateX: -0.02, headRotateY: this.side(0.04, 0.07), bodyRotateX: 0.045 });
    }
  }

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
    for (const { run } of this.later.filter(({ at }) => at <= this.clock)) run();
    this.later = this.later.filter(({ at }) => at > this.clock);
    if (speech) this.plan(speech);
    if (!!speech !== this.speaking || mood !== this.mood) this.change(mood, !!speech);
    else if (!speech && this.clock > this.nextShift) this.settle(mood);
    if (!speech && mood === "idle" && this.clock > this.nextSip && this.clock > this.moodSince + 2.5) this.drink();
    const stage = this.sip?.stage;
    const sip = this.sip?.update(dt);
    if (stage === "drink" && this.sip?.stage === "lower") { // swallows, and enjoys it
      this.beat(0.3, 0.12, 0.4, { ...both("mouthPress", 0.5), headRotateX: 0.03 });
      if (this.random() < 0.6) this.beat(1, 0.7, 0.9, { ...both("mouthSmile", 0.2), ...both("cheekSquint", 0.18) });
    }
    this.hands.take(this.sip?.cup.side ?? "left", sip?.hand);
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

    if (this.sip) { // meets the cup halfway, then tips her head with it
      const { atLips, drinking } = this.sip;
      target.headRotateX += 0.09 * atLips - 0.17 * drinking;
      target.bodyRotateX += 0.035 * atLips - 0.02 * drinking;
      target.mouthPucker += 0.3 * atLips;
      target.jawOpen += 0.1 * atLips; // makes room for the rim
      for (const name of ["mouthSmileLeft", "mouthSmileRight"]) target[name] *= 1 - atLips;
      target.eyeSquintLeft += 0.2 * drinking;
      target.eyeSquintRight += 0.2 * drinking;
      for (const name of ["headRotateY", "headRotateZ"]) target[name] *= 1 - atLips;
    }

    // Air lifts her chest and opens her back a little.
    const breath = this.breath.update(dt, !!speech, !!this.sip && this.sip.atLips > 0.5);
    target.bodyRotateX -= 0.022 * breath;
    target.headRotateX += 0.012 * breath;

    const face: Record<string, number> = {};
    for (const name in target) face[name] = this.follow(name, target[name], name.startsWith("body") ? 5 : name.startsWith("head") ? 11 : 16, dt);
    const shut = this.blink();
    Object.assign(face, both("eyeBlink", shut));
    return { face, gaze: this.look(dt), hands: this.hands.update(dt), breath, cup: sip?.move };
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
    const started = speaking && !this.speaking;
    this.speaking = speaking;
    this.mood = mood;
    this.moodSince = this.clock;
    this.nextShift = this.clock + this.between(4, 8);
    if (speaking || mood === "thinking") this.sip?.stop();
    if (started) { // draws breath: people lift their head and brows a little before they speak
      this.later = [];
      this.away.until = Math.min(this.away.until, this.clock + 0.15);
      this.breath.catch(0, 0.32, this.between(0.45, 0.62));
      this.beat(0.16, 0.05, 0.4, { headRotateX: -0.028, bodyRotateX: -0.012, ...brows(0.16) });
    }
    if (speaking) return;
    if (this.random() < 0.5) this.hands.shift(this.random());
    if (stopped) { this.planned = -Infinity; if (mood === "listening") this.beats = []; } // cut off: drop what she was going to do
    if (mood !== "idle") this.hands.rest();
    if (stopped || mood !== moodBefore) this.voiced = this.quiet = 0;
    if (mood === "listening") {
      this.later = [];
      this.away.until = 0;
      this.pose = this.listening();
      this.beat(0.2, 0.25, 0.5, brows(0.18)); // "go on"
    } else if (mood === "thinking") {
      // Takes in what was said, and only then looks away to think.
      if (moodBefore === "listening") this.beat(0.2, 0.03, 0.3, { headRotateX: this.between(0.04, 0.065) });
      this.later.push({ at: this.clock + this.between(0.4, 0.65), run: () => {
        this.pose = this.pondering();
        this.glance(this.side(0.18, 0.32), this.between(-0.2, -0.06), this.between(0.6, 1.1));
      } });
    } else {
      this.pose = this.waiting();
      if (stopped) this.beat(0.3, 0.9, 0.9, { bodyRotateX: 0.02, ...brows(0.2), ...both("mouthSmile", 0.16), ...both("cheekSquint", 0.12) }); // "your turn"
    }
  }

  /** Turns to the other side than now, so that a new pose is always a movement. */
  private over(name: string, from: number, to: number) { return this.between(from, to) * ((this.springs.get(name)?.value ?? 0) > 0 ? -1 : 1); }
  private listening = () => ({
    bodyRotateX: this.between(0.025, 0.05), bodyRotateY: this.over("bodyRotateY", 0.008, 0.025), bodyRotateZ: this.over("bodyRotateZ", 0, 0.015), headRotateX: this.between(-0.01, 0.02),
    headRotateY: this.over("headRotateY", 0.02, 0.05), headRotateZ: this.over("headRotateZ", 0.02, 0.07), ...brows(this.between(0.05, 0.14)), ...both("mouthSmile", this.between(0.1, 0.18)), ...both("cheekSquint", 0.1),
  });
  private pondering = () => ({
    headRotateX: this.between(-0.035, 0), headRotateY: this.over("headRotateY", 0.03, 0.07), headRotateZ: this.over("headRotateZ", 0.02, 0.05), browInnerUp: this.between(0.08, 0.2),
    ...both("mouthPress", this.between(0.08, 0.22)), ...both("eyeSquint", 0.08),
  });
  private waiting = () => ({
    bodyRotateX: this.between(-0.01, 0.03), bodyRotateY: this.over("bodyRotateY", 0.01, 0.035), bodyRotateZ: this.over("bodyRotateZ", 0, 0.02), headRotateX: this.between(-0.015, 0.015),
    headRotateY: this.over("headRotateY", 0.025, 0.06), headRotateZ: this.over("headRotateZ", 0.01, 0.045), ...both("mouthSmile", this.between(0.1, 0.2)), ...both("cheekSquint", 0.1),
  });

  /** Sits a little differently now and then, because nobody waits like a statue. */
  private settle(mood: Mood) {
    this.nextShift = this.clock + this.between(4, 9);
    this.pose = mood === "listening" ? this.listening() : mood === "thinking" ? this.pondering() : this.waiting();
    if (this.random() < 0.4) this.hands.shift(this.random());
    if (mood !== "idle" || this.sip?.busy) return;
    const pick = this.random();
    if (pick < 0.3) this.glance(this.side(0.15, 0.4), this.between(-0.05, 0.12), this.between(0.6, 1.3)); // the café around her
    else if (pick < 0.5) this.beat(0.4, 0.8, 0.9, { ...brows(0.22), ...both("mouthSmile", 0.15), ...both("cheekSquint", 0.15), headRotateX: 0.03 }); // take your time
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
      const gap = previous ? cue.start - previous.end : 0;
      if (gap > 0.2) { // time to breathe. Longer pauses let more air in, and through her mouth.
        const seconds = Math.min(0.5, gap);
        this.breath.catch(at - this.clock - seconds, seconds, 0.28 + 0.5 * seconds + this.between(-0.05, 0.08));
        if (gap > 0.35) this.beat(at - this.clock - seconds * 0.4, 0, 0.15, { jawOpen: 0.07 });
      }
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
    if (PRAISE.has(word) && at > this.nextPraise) {
      this.nextPraise = at + 5;
      this.beat(after + 0.1, 0.7, 0.9, { ...both("mouthSmile", 0.24), ...both("cheekSquint", 0.28), ...both("eyeSquint", 0.12) });
      this.beat(after + 0.08, 0.03, 0.3, { headRotateX: this.between(0.05, 0.08) });
      if (at > this.nextGesture && this.random() < 0.35) { this.nextGesture = at + 2; return this.hands.show("open", "both", after + 0.05, 0.7); }
    }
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
    const cup = this.sip?.watched;
    if (cup !== undefined) this.contactSince = this.clock;
    const target = cup !== undefined ? { x: (this.sip!.cup.side === "left" ? 0.3 : -0.3) * (1 - cup), y: 0.42 } : looksAway ? this.away : this.flick;
    const step = 1 - Math.exp(-dt / 0.022); // eyes jump, they do not glide
    this.gaze.x += (target.x - this.gaze.x) * step;
    this.gaze.y += (target.y - this.gaze.y) * step;
    return this.gaze;
  }

  private between(from: number, to: number) { return from + (to - from) * this.random(); }
  private side(from: number, to: number) { return this.between(from, to) * (this.random() < 0.5 ? -1 : 1); }
}
