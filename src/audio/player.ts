const RATE = 24000;
const LEAD_S = 0.06; // small cushion against network jitter

/** Plays streamed PCM back to back. `speech` is the tap the lip-sync listens to. */
export class Player {
  readonly context = new AudioContext({ sampleRate: RATE, latencyHint: "interactive" });
  readonly speech = this.context.createGain();
  private readonly delay = this.context.createDelay(0.5);
  private sources = new Set<AudioBufferSourceNode>();
  private nextStart = 0;
  /** Called when everything received so far has been played. */
  onIdle?: () => void;

  constructor() {
    this.speech.connect(this.delay).connect(this.context.destination);
  }

  /** Delays only what you hear, to give the lip-sync time to catch up. */
  setHeadStart(seconds: number) { this.delay.delayTime.value = seconds; }

  get playing() { return this.sources.size > 0; }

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

  stop() {
    this.sources.forEach((source) => source.stop());
    this.sources.clear();
    this.nextStart = 0;
  }
  close() { this.stop(); void this.context.close(); }
}
