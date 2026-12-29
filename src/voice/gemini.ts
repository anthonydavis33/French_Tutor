import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from "@google/genai";
import type { VoiceEvents, VoiceProvider } from "./types";

export function toBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function fromBase64(data: string): Int16Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length & ~1);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

/** Turns one server message into app events. One message can carry several things at once. */
export function dispatch(message: LiveServerMessage, events: VoiceEvents): void {
  const content = message.serverContent;
  if (content?.inputTranscription?.text) events.onTranscript("you", content.inputTranscription.text);
  if (content?.outputTranscription?.text) events.onTranscript("her", content.outputTranscription.text);
  for (const part of content?.modelTurn?.parts ?? []) {
    if (part.inlineData?.data) events.onAudio(fromBase64(part.inlineData.data));
  }
  if (message.usageMetadata) events.onUsage(message.usageMetadata);
  if (content?.interrupted) events.onReplyEnd(true);
  else if (content?.turnComplete) events.onReplyEnd(false);
}

export class GeminiVoice implements VoiceProvider {
  private session?: Session;

  constructor(private readonly token: string, private readonly model: string) {}

  async connect(events: VoiceEvents): Promise<void> {
    const ai = new GoogleGenAI({ apiKey: this.token, httpOptions: { apiVersion: "v1beta" } });
    // The real configuration is locked inside the token by the server.
    this.session = await ai.live.connect({
      model: this.model,
      config: { responseModalities: [Modality.AUDIO] },
      callbacks: {
        onmessage: (message) => dispatch(message, events),
        onclose: (event) => events.onClose(event.reason || `code ${event.code}`),
      },
    });
  }

  startTurn() { this.session?.sendRealtimeInput({ activityStart: {} }); }
  sendAudio(pcm: Int16Array) {
    this.session?.sendRealtimeInput({ audio: { data: toBase64(pcm), mimeType: "audio/pcm;rate=16000" } });
  }
  endTurn() { this.session?.sendRealtimeInput({ activityEnd: {} }); }
  sendText(text: string) { this.session?.sendClientContent({ turns: text, turnComplete: true }); }
  close() { this.session?.close(); this.session = undefined; }
}
