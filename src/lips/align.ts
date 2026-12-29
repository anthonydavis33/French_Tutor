import { toWords, type Word } from "./sounds.ts";

/** One sound at its place in her voice, in seconds from the start of the reply. */
export interface Cue { sound: string; start: number; end: number; /** How loud it is, 0 to 1. */ strength: number; /** The mark after the word that ends here, such as "?". */ mark?: string; /** The word that begins here. */ word?: string }

const HOP = 240, SIZE = 512, RATE = 24000; // 10 ms steps, 21 ms windows
const STEP = HOP / RATE;
const LONGEST = 45; // steps. No sound lasts longer than this; pauses do.
/** Edges of the frequency bands in Hz. Vowels differ in the lower ones; hiss sits in the top ones. */
const BANDS = [80, 350, 600, 1000, 1600, 2400, 3500, 5500, 11000];

/** What each sound looks like in the bands (dB against her loudest speech), the usual spread, and its usual length in steps. */
type Look = { level: number[]; length: number };
const LOOKS: Record<string, Look> = {
  a: { level: [-10, -4, -2, -6, -16, -20, -28, -34], length: 10 },
  e: { level: [-4, -3, -14, -16, -10, -13, -24, -32], length: 9 },
  E: { level: [-7, -3, -7, -11, -11, -15, -26, -33], length: 9 },
  i: { level: [-3, -13, -26, -24, -13, -10, -20, -30], length: 9 },
  y: { level: [-3, -13, -24, -17, -11, -18, -28, -35], length: 9 },
  u: { level: [-3, -9, -14, -28, -31, -33, -40, -44], length: 9 },
  o: { level: [-4, -2, -8, -24, -28, -29, -36, -42], length: 10 },
  O: { level: [-7, -2, -4, -15, -22, -25, -33, -38], length: 9 },
  2: { level: [-5, -3, -12, -11, -17, -22, -32, -38], length: 8 },
  "@": { level: [-7, -3, -6, -9, -17, -21, -30, -36], length: 6 },
  A: { level: [-7, -3, -4, -15, -24, -25, -34, -39], length: 12 },
  5: { level: [-8, -4, -3, -9, -16, -20, -30, -36], length: 12 },
  0: { level: [-4, -3, -10, -23, -27, -28, -36, -42], length: 12 },
  p: { level: [-16, -26, -33, -37, -38, -39, -42, -44], length: 8 },
  t: { level: [-13, -21, -27, -28, -26, -26, -30, -33], length: 7 },
  k: { level: [-16, -20, -24, -24, -26, -29, -34, -37], length: 8 },
  f: { level: [-17, -24, -30, -32, -32, -32, -33, -33], length: 8 },
  s: { level: [-28, -34, -38, -38, -35, -30, -20, -14], length: 11 },
  S: { level: [-24, -30, -34, -30, -20, -14, -17, -24], length: 10 },
  T: { level: [-17, -24, -30, -31, -31, -32, -34, -36], length: 7 },
  r: { level: [-6, -6, -13, -14, -24, -30, -38, -42], length: 8 },
  w: { level: [-5, -8, -14, -25, -31, -34, -41, -45], length: 6 },
  j: { level: [-5, -13, -24, -21, -14, -14, -25, -33], length: 6 },
};
const SPREAD = 9; // dB
const BREATH = "_"; // many French phrases end in a puff of air
const SILENT = -42; // dB against her loudest speech

/** Loudness per band for each 10 ms of audio. It keeps the end of each chunk, so chunks can be any size. */
export class Ear {
  readonly frames: Float32Array[] = [];
  private rest = new Float32Array(0);
  private readonly window = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));

  hear(pcm: Int16Array) {
    const all = new Float32Array(this.rest.length + pcm.length);
    all.set(this.rest);
    for (let i = 0; i < pcm.length; i++) all[this.rest.length + i] = pcm[i] / 32768;
    let at = 0;
    for (; at + SIZE <= all.length; at += HOP) this.frames.push(this.measure(all.subarray(at, at + SIZE)));
    this.rest = all.slice(at);
  }

  private measure(samples: Float32Array): Float32Array {
    const real = samples.map((n, i) => n * this.window[i]);
    const imaginary = new Float32Array(SIZE);
    transform(real, imaginary);
    const out = new Float32Array(BANDS.length - 1);
    for (let band = 0; band < out.length; band++) {
      const [from, to] = [BANDS[band], BANDS[band + 1]].map((hz) => Math.round((hz * SIZE) / RATE));
      let power = 1e-7;
      for (let i = from; i < to; i++) power += real[i] ** 2 + imaginary[i] ** 2;
      out[band] = 10 * Math.log10(power);
    }
    return out;
  }
}

/** Fast Fourier transform, in place. */
function transform(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= n; size *= 2) {
    const angle = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) for (let k = 0; k < size / 2; k++) {
      const [c, s] = [Math.cos(angle * k), Math.sin(angle * k)];
      const [a, b] = [start + k, start + k + size / 2];
      const [x, y] = [re[b] * c - im[b] * s, re[b] * s + im[b] * c];
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}

interface Slot { sound: string; /** Steps this sound must stay inside. */ from: number; to: number; optional: boolean; /** What it costs to skip or to take a pause. */ skip?: number; take?: number; mark?: string; word?: string }

/**
 * Finds when each sound of a reply is spoken. Gemini sends her words about a second before they are heard, so the words are
 * known and only their timing has to be found. This tries every way to lay the sounds over the audio and keeps the best.
 */
export class Aligner {
  readonly ear = new Ear();
  private slots: Slot[] = [];
  /** Sounds that were settled earlier. Everything before step `base` is done, which keeps long replies fast. */
  private settled: Cue[] = [];
  private base = 0;
  private top = -Infinity;
  private lean = 0;

  hear(pcm: Int16Array) { this.ear.hear(pcm); }

  /** Each piece of text belongs to the second of audio that follows what has already arrived. */
  read(text: string) {
    const from = Math.max(0, this.ear.frames.length - EARLY);
    const to = this.ear.frames.length + LATE;
    const words: Word[] = toWords(text, this.lean);
    if (words.length) this.lean = words.at(-1)!.language === "fr" ? -1 : 1;
    for (const word of words) {
      [...word.sounds].forEach((sound, i, all) =>
        this.slots.push({ sound, from, to, optional: false, mark: i === all.length - 1 ? word.mark : undefined, word: i ? undefined : word.text }));
      if (word.mark) this.slots.push({ sound: BREATH, from, to, optional: true });
      this.slots.push({ sound: "", from, to: to + LATE, optional: true, ...(word.mark ? { skip: 8, take: 0 } : { skip: 0, take: 5 }) });
    }
  }

  /** `done` means that all audio and text have arrived, so every sound must fit. */
  align(done = false): Cue[] {
    const { base } = this;
    const frames = this.ear.frames.slice(base);
    const T = frames.length;
    if (!T) return this.settled;
    // Her loudest speech is the reference, so the volume of the voice does not matter.
    const loudness = frames.map((bands) => Math.max(...bands)); // every band, or a hiss would count as silence
    const sorted = [...loudness].sort((a, b) => b - a);
    const top = this.top = Math.max(sorted[Math.floor(T * 0.04)], this.top - 3);
    const level = loudness.map((n) => n - top);
    const slots: Slot[] = [{ sound: "", from: 0, to: T, optional: true },
      ...this.slots.map((slot) => ({ ...slot, from: Math.max(0, slot.from - base), to: slot.to - base }))];
    const N = slots.length;

    // cost[n][t]: the best way to have finished slot n just before step t.
    const width = T + 1;
    const cost = new Float32Array((N + 1) * width).fill(Infinity);
    const length = new Uint16Array((N + 1) * width);
    cost[0] = 0;
    const cumulative = new Map<string, Float32Array>();
    const sums = (sound: string) => {
      let sum = cumulative.get(sound);
      if (sum) return sum;
      sum = new Float32Array(width);
      const look = LOOKS[sound];
      for (let t = 0; t < T; t++) {
        let bad = 0;
        const quiet = Math.max(0, (level[t] - SILENT + 8) / 10) ** 2;
        if (sound === BREATH) bad = 4 + Math.max(0, (Math.max(frames[t][0], frames[t][1]) - top + 22) / 5) ** 2; // airy, without voice
        else if (!look) bad = quiet;
        else {
          for (let b = 0; b < look.level.length; b++) bad += Math.min(9, ((Math.max(frames[t][b] - top, -46) - look.level[b]) / SPREAD) ** 2);
          bad /= 4;
          if ("ptk".includes(sound)) bad = Math.min(bad, quiet + 0.5); // the air stops for a moment before it bursts out
        }
        sum[t + 1] = sum[t] + bad;
      }
      cumulative.set(sound, sum);
      return sum;
    };
    for (let n = 0; n < N; n++) {
      const { sound, from, to, optional, skip = 0, take = 0 } = slots[n];
      const [before, after] = [n * width, (n + 1) * width];
      const sum = sums(sound);
      const usual = LOOKS[sound]?.length ?? 8;
      const last = Math.min(T, to);
      if (optional) for (let t = 0; t <= T; t++) cost[after + t] = cost[before + t] + skip;
      if (!sound) { // A pause can have any length, so extend it step by step.
        for (let t = Math.max(1, from + 1); t <= last; t++) {
          const [open, more] = [cost[before + t - 1] + take, length[after + t - 1] ? cost[after + t - 1] : Infinity];
          const best = Math.min(open, more) + sum[t] - sum[t - 1];
          if (best < cost[after + t]) { cost[after + t] = best; length[after + t] = more < open ? length[after + t - 1] + 1 : 1; }
        }
        continue;
      }
      for (let t = from + 2; t <= last; t++) for (let d = 2; d <= Math.min(LONGEST, t - from); d++) {
        const start = cost[before + t - d];
        if (start === Infinity) continue;
        const total = start + sum[t] - sum[t - d] + (sound === BREATH ? 0 : 2.5) * Math.log(d / usual) ** 2;
        if (total < cost[after + t]) { cost[after + t] = total; length[after + t] = d; }
      }
    }

    // More text or audio may follow, so the best path may stop at any slot, as long as it explains all the audio it can.
    let [n, t] = [N, T];
    if (!done || cost[N * width + T] === Infinity) {
      let best = Infinity;
      for (let slot = 1; slot <= N; slot++) for (let step = 1; step <= T; step++) {
        const value = cost[slot * width + step] + (T - step) * UNEXPLAINED;
        if (value < best) { best = value; [n, t] = [slot, step]; }
      }
    }
    const cues: Cue[] = [];
    let settle: { slot: number; step: number } | undefined;
    for (; n > 0; n--) {
      const d = length[n * width + t];
      const { sound, mark, word } = slots[n - 1];
      if (!settle && !sound && n > 1 && t < T - SETTLED) settle = { slot: n, step: t };
      if (!d) continue; // a pause that was not needed
      if (sound && sound !== BREATH) {
        const loud = Math.max(...level.slice(t - d, t));
        cues.unshift({ sound, start: (base + t - d) * STEP, end: (base + t) * STEP, strength: Math.min(1, Math.max(0, 1 + loud / 30)), ...(mark && { mark }), ...(word && { word }) });
      }
      t -= d;
    }
    const all = [...this.settled, ...cues];
    if (settle) {
      const end = (base + settle.step) * STEP + 1e-6;
      this.settled = all.filter((cue) => cue.end <= end);
      this.slots = this.slots.slice(settle.slot - 1);
      this.base = base + settle.step;
    }
    return all;
  }

  /** How loud she is at a moment, 0 to 1. */
  volume(seconds: number): number {
    const bands = this.ear.frames[Math.round(seconds / STEP)];
    return bands ? Math.min(1, Math.max(0, 1 + (Math.max(...bands) - this.top) / 25)) : 0;
  }
}
const SETTLED = 400; // steps
// Steps around the moment a piece of text arrives. In recordings, words began from 0.3 seconds before to 1.6 seconds after their text.
const EARLY = 40, LATE = 230;
const UNEXPLAINED = 3; // cost per step of audio that no known word covers yet
