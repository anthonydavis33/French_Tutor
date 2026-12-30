import type { Speech } from "../motion.ts";
import { Aligner, type Cue } from "./align.ts";

type Pose = Record<string, number>;
export const VISEMES = ["aa", "E", "I", "O", "U", "PP", "FF", "DD", "SS", "TH", "CH", "RR", "kk", "nn"].map((name) => `viseme_${name}`);

/** The mouth for each sound, mixed from the avatar's speech shapes. */
const MOUTHS: Record<string, Pose> = {
  a: { aa: 0.95 }, e: { E: 0.5, I: 0.4 }, E: { E: 0.95 }, i: { I: 1 }, y: { U: 1 }, u: { U: 1 }, o: { O: 0.5, U: 0.5 }, O: { O: 0.8, aa: 0.1 },
  2: { O: 0.3, U: 0.65 }, "@": { E: 0.4, aa: 0.25 }, A: { aa: 0.5, O: 0.45 }, 5: { E: 0.6, aa: 0.4 }, 0: { O: 0.65, U: 0.35 },
  s: { SS: 0.8 }, S: { CH: 1 }, t: { DD: 0.55 }, k: { kk: 0.45 }, T: { TH: 0.9 }, r: { RR: 0.8, U: 0.2 }, j: { I: 0.7 },
};
/** What her tongue does behind them: its tip up behind the teeth, its tip between the teeth, or its back up. Not every avatar has these shapes. */
const TONGUES: Record<string, Pose> = {
  t: { Tip: 1 }, s: { Tip: 0.45 }, S: { Tip: 0.3, Back: 0.4 }, T: { Teeth: 1 }, k: { Back: 1 }, r: { Tip: 0.5, Back: 0.5 },
  i: { Back: 0.5 }, y: { Back: 0.45 }, j: { Back: 0.6 }, e: { Back: 0.3 },
};
const TONGUE_LENGTH = 0.07, TONGUE_REACH = 0.05; // seconds. It is quicker than lips.
/** Lip sounds stay clear even when short, and push the others aside. The number is how far. */
const FIRM: Record<string, [string, number]> = { p: ["viseme_PP", 1], f: ["viseme_FF", 1], w: ["viseme_U", 0.85] };
/** Rounded vowels. The lips push forward for them early and stay there a little, so a quick "vous" or "tu" still shows. The number is how far. */
const ROUND: Record<string, number> = { u: 1, y: 1, o: 1, 2: 0.95, 0: 1 };
const ROUND_LENGTH = 0.12; // seconds
const ROUND_REACH = 0.08;
const UNDER = 0.8; // how much of the rounding fully closed lips take away. Half-closed lips take much less.
const VOWELS = "aeEiyuoO2@A50";
const FREE = "tkT"; // made by the tongue, so the lips already take the shape of the next vowel
const REACH = 0.075; // seconds. How far each sound blends into its neighbours. Longer looks lazy, shorter looks nervous.
const TEETH = "sSiT"; // seen by the teeth or the corners of the mouth, so these need their full shape for a moment
const TEETH_CLEAR = 1.45;
const CLEAR = 1.25; // opens short vowels further, because a teacher speaks clearly
const FIRM_REACH = 0.075;
const FIRM_LENGTH = 0.09; // seconds. The shortest time for closed lips, so that they can arrive and leave gently.
const LEAD = 0.05; // seconds. Lips move before the sound, and the avatar adds a little easing of its own.

interface Reply { aligner: Aligner; /** Where each piece of audio sits in the reply, and when it plays. */ pieces: { at: number; start: number; length: number }[]; cues: Cue[]; samples: number; done: boolean }
const RATE = 24000;

/** Works out the shape of her mouth at any moment from her words and her voice. */
export class Lips {
  private replies: Reply[] = [];
  private stopped = false;
  private replayed?: () => number;

  /** Her words. They usually arrive before the audio they belong to. */
  read(text: string) { this.current().aligner.read(text); }

  /** Her voice, and when this piece starts to play. */
  hear(pcm: Int16Array, start: number) {
    const reply = this.current();
    reply.pieces.push({ at: reply.samples / RATE, start, length: pcm.length / RATE });
    reply.samples += pcm.length;
    reply.aligner.hear(pcm);
    reply.cues = reply.aligner.align();
  }

  /** All of this reply has arrived. */
  finish() {
    const reply = this.replies.at(-1);
    if (!reply || reply.done) return;
    reply.cues = reply.aligner.align(true);
    reply.done = true;
  }

  /** She was cut off, or a replay ended. */
  stop() {
    this.finish();
    this.stopped = true;
    this.replayed = undefined;
  }

  /** Plays the last reply again. `clock` tells how far into it the sound is, at any speed. */
  replay(clock: () => number) { this.replayed = clock; }

  /** The mouth when the sound of moment `now` is heard, on the same clock as `hear`. */
  pose(now: number): { speaking: boolean; mouth: Pose; speech?: Speech } {
    const last = this.replies.findLast(({ pieces }) => pieces.length); // late words can open a reply that has no audio yet
    if (this.replayed) return last ? this.shape(last, this.replayed() + LEAD) : this.shape();
    if (this.stopped) return this.shape();
    const moment = now + LEAD;
    for (const reply of [...this.replies].reverse()) {
      const piece = reply.pieces.findLast(({ start }) => start <= moment);
      if (piece) return this.shape(reply, piece.at + Math.min(moment - piece.start, piece.length));
    }
    return this.shape();
  }

  private current(): Reply {
    const last = this.replies.at(-1);
    if (last && !last.done) return last;
    this.stopped = false;
    this.replayed = undefined;
    const reply: Reply = { aligner: new Aligner(), pieces: [], cues: [], samples: 0, done: false };
    this.replies = [...this.replies.slice(-1), reply];
    return reply;
  }

  private shape(reply?: Reply, t = 0): { speaking: boolean; mouth: Pose; speech?: Speech } {
    const mouth: Pose = Object.fromEntries(VISEMES.map((name) => [name, 0]));
    if (!reply) return { speaking: false, mouth: { ...mouth, tongueTip: 0, tongueTeeth: 0, tongueBack: 0 } };
    const { cues } = reply;
    const add = (pose: Pose, amount: number) => { for (const name in pose) mouth[`viseme_${name}`] += pose[name] * amount; };
    const [firm, round]: Pose[] = [{}, {}];
    const tongue: Pose = { tongueTip: 0, tongueTeeth: 0, tongueBack: 0 };
    let rounded = 0;
    let speaking = false;
    for (let i = Math.max(0, cues.findIndex((cue) => cue.end > t - REACH - ROUND_LENGTH)); i < cues.length && cues[i].start < t + REACH + ROUND_LENGTH; i++) {
      const { sound, start, end, strength } = cues[i];
      for (const name in TONGUES[sound]) {
        const near = Math.min(1, bump(cues[i], t, TONGUE_LENGTH, TONGUE_REACH) * 1.1);
        tongue[`tongue${name}`] = Math.max(tongue[`tongue${name}`], TONGUES[sound][name] * near);
      }
      if (FIRM[sound]) {
        const [name, most] = FIRM[sound];
        // Next to a rounded vowel, the extra time comes from the other side, or a quick "ou" in "vous plaît" would vanish.
        const extra = Math.max(0, FIRM_LENGTH - (end - start));
        const [before, after] = [cues[i - 1], cues[i + 1]].map((cue) => (cue && ROUND[cue.sound] ? 0 : 1));
        const early = before + after ? (extra * before) / (before + after) : extra / 2;
        const near = bump({ start: start - early, end: end + extra - early }, t, 0, FIRM_REACH);
        if (near > 0) speaking = true;
        firm[name] = Math.max(firm[name] ?? 0, most * Math.sin((Math.PI / 2) * Math.min(1, near * 1.15)));
        continue;
      }
      if (ROUND[sound]) {
        const near = ROUND[sound] * Math.min(1, bump(cues[i], t, ROUND_LENGTH, ROUND_REACH) * 1.1);
        if (near > 0) speaking = true;
        for (const name in MOUTHS[sound]) round[`viseme_${name}`] = Math.max(round[`viseme_${name}`] ?? 0, MOUTHS[sound][name] * near);
        rounded = Math.max(rounded, near);
        continue;
      }
      const amount = share((end - t) / REACH) - share((start - t) / REACH);
      if (amount <= 0) continue;
      speaking = true;
      const isVowel = VOWELS.includes(sound);
      const clear = Math.min(1, amount * (TEETH.includes(sound) ? TEETH_CLEAR : isVowel ? CLEAR : 1));
      const next = FREE.includes(sound) ? cues.slice(i + 1, i + 4).find((cue) => VOWELS.includes(cue.sound) && cue.start - end < 0.12) : undefined;
      add(MOUTHS[sound] ?? {}, clear * (isVowel ? 0.6 + 0.4 * strength : next ? 0.65 : 1));
      if (next) add(MOUTHS[next.sound], amount * 0.4);
    }
    const taken = Math.min(1, Object.values(firm).reduce((sum, n) => sum + n, 0));
    // Closed lips can be pushed forward too, as in "vous plaît", so rounding partly stays under them.
    for (const name of VISEMES) mouth[name] = mouth[name] * (1 - rounded) * (1 - taken) + (round[name] ?? 0) * (1 - UNDER * taken ** 2) + (firm[name] ?? 0);
    // Sound without known words, for example when the transcript is missing: open and close with her volume.
    if (!speaking && t > (cues.at(-1)?.end ?? 0) + 0.25) {
      const volume = reply.aligner.volume(t);
      if (volume > 0.35) { speaking = true; add(MOUTHS["@"], volume * 1.3); }
    }
    return { speaking, mouth: { ...mouth, ...tongue }, speech: { cues, t } };
  }
}

const EASE = 0.022; // seconds. Softens the lips without making them late.
const FASTEST = 11; // per second. Real lips need almost a tenth of a second to close, even when a word arrives late.

/** Moves one mouth shape towards where it should be. */
export function ease(from: number, to: number, dt: number): number {
  const step = (to - from) * (1 - Math.exp(-dt / EASE));
  return from + Math.sign(step) * Math.min(Math.abs(step), FASTEST * dt);
}

/** How much a sound shapes the mouth at t, 0 to 1, when it always gets at least `least` seconds around its middle. */
function bump({ start, end }: Pick<Cue, "start" | "end">, t: number, least: number, reach: number): number {
  const [middle, half] = [(start + end) / 2, Math.max(least, end - start) / 2];
  return share((middle + half - t) / reach) - share((middle - half - t) / reach);
}

/** The part of a smooth bump from -1 to 1 that lies left of x. */
function share(x: number): number {
  const n = Math.min(1, Math.max(-1, x));
  return (1 + n + Math.sin(Math.PI * n) / Math.PI) / 2;
}
