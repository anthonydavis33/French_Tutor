import { toWav } from "./wav";

const RATE = 24000;
const LEAD_S = 0.06; // small cushion against network jitter

/** Plays streamed PCM back to back. `speech` is the tap the lip-sync listens to. */
export class Player {
  readonly context = new AudioContext({ sampleRate: RATE, latencyHint: "interactive" });
  readonly speech = this.context.createGain();
  private readonly delay = this.context.createDelay(0.5);
  private sources = new Set<AudioBufferSourceNode>();
  private nextStart = 0;
  private replaying?: { audio: HTMLAudioElement; done(): void };
  /** Called when everything received so far has been played. */
  onIdle?: () => void;

  constructor() {
    this.speech.connect(this.delay).connect(this.context.destination);
  }

  /** Delays only what you hear, to give the lip-sync time to catch up. */
  setHeadStart(seconds: number) { this.delay.delayTime.value = seconds; }

  get playing() { return this.sources.size > 0 || !!this.replaying; }

  /** Returns how long until this chunk is heard, in ms. */
  play(pcm: Int16Array): number {
    if (!pcm.length) return 0;
    const buffer = this.context.createBuffer(1, pcm.length, RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.speech);
    source.onended = () => {
      if (this.sources.delete(source) && !this.playing) this.onIdle?.();
    };
    const now = this.context.currentTime;
    const start = this.nextStart > now ? this.nextStart : now + LEAD_S;
    source.start(start);
    this.sources.add(source);
    this.nextStart = start + buffer.duration;
    return (start - now + this.delay.delayTime.value + (this.context.outputLatency || 0)) * 1000;
  }

  /** Plays saved audio again. Slowing it down keeps the pitch. It goes through `speech`, so the lips move too. */
  async replay(chunks: Int16Array[], speed: number) {
    this.stop();
    const url = URL.createObjectURL(toWav(chunks, RATE));
    const audio = new Audio(url);
    audio.preservesPitch = true;
    audio.playbackRate = speed;
    const node = this.context.createMediaElementSource(audio);
    node.connect(this.speech);
    const done = () => {
      if (this.replaying?.audio !== audio) return;
      this.replaying = undefined;
      audio.pause();
      node.disconnect();
      URL.revokeObjectURL(url);
    };
    this.replaying = { audio, done };
    audio.onended = () => { done(); this.onIdle?.(); };
    try {
      await audio.play();
    } catch (error) {
      done();
      if ((error as Error).name !== "AbortError") throw error; // stopped before it began
    }
  }

  stop() {
    this.replaying?.done();
    this.sources.forEach((source) => source.stop());
    this.sources.clear();
    this.nextStart = 0;
  }
  close() { this.stop(); void this.context.close(); }
}
