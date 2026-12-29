import workletUrl from "./mic-worklet.js?url&no-inline";

const PRE_ROLL_CHUNKS = 8; // 320 ms, so the first syllable is not clipped when the button is pressed late

/** Keeps the mic open but only passes audio on while push-to-talk is held. */
export class Mic {
  private context?: AudioContext;
  private stream?: MediaStream;
  private recent: Int16Array[] = [];
  private sink?: (pcm: Int16Array) => void;

  async open() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.context = new AudioContext({ sampleRate: 16000 }); // the browser resamples for us
    await this.context.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(this.context, "mic", { numberOfOutputs: 0 });
    node.port.onmessage = ({ data }: MessageEvent<Int16Array>) => {
      if (this.sink) return this.sink(data);
      this.recent.push(data);
      if (this.recent.length > PRE_ROLL_CHUNKS) this.recent.shift();
    };
    this.context.createMediaStreamSource(this.stream).connect(node);
    await this.context.resume();
  }

  start(sink: (pcm: Int16Array) => void) {
    this.recent.forEach(sink);
    this.recent = [];
    this.sink = sink;
  }
  stop() { this.sink = undefined; }

  close() {
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context?.close();
  }
}
