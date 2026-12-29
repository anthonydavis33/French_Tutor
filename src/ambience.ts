const FULL = 0.25; // how loud the slider's top end is, so that the sound always stays behind her voice

/** The background sound of a place. It goes quiet while the student speaks, or the microphone would pick it up. */
export class Ambience {
  private readonly gain: GainNode;
  private level = 0;
  private hushed = false;
  private closed = false;

  constructor(private readonly context: AudioContext, url: string, level: number) {
    this.gain = context.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(context.destination);
    this.volume = level;
    void this.play(url).catch(console.error); // a lesson works without it
  }

  private async play(url: string) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`No sound at ${url}`);
    const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
    if (this.closed) return;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(this.gain);
    source.start(0, Math.random() * buffer.duration); // not the same clink at the start of every lesson
  }

  /** 0 to 1, as on the slider. */
  set volume(level: number) { this.level = level; this.fade(0.1); }
  hush(quiet: boolean) { this.hushed = quiet; this.fade(quiet ? 0.03 : 0.5); }
  close() { this.closed = true; this.gain.disconnect(); }

  private fade(seconds: number) {
    this.gain.gain.setTargetAtTime(this.hushed ? 0 : this.level ** 2 * FULL, this.context.currentTime, seconds);
  }
}
