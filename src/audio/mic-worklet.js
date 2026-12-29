// Runs on the audio thread: batches 128-sample blocks into 40 ms chunks of 16-bit PCM.
class MicProcessor extends AudioWorkletProcessor {
  chunk = new Int16Array(640);
  filled = 0;
  process([input]) {
    for (const sample of input[0] ?? []) {
      this.chunk[this.filled++] = Math.max(-1, Math.min(1, sample)) * 32767;
      if (this.filled === this.chunk.length) {
        this.port.postMessage(this.chunk);
        this.filled = 0;
      }
    }
    return true;
  }
}
registerProcessor("mic", MicProcessor);
