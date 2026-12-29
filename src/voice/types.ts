export interface TokenDetail { modality?: string; tokenCount?: number }

/** Token counts for one turn, as the provider reports them. */
export interface TurnUsage {
  promptTokensDetails?: TokenDetail[];
  cacheTokensDetails?: TokenDetail[];
  responseTokensDetails?: TokenDetail[];
  thoughtsTokenCount?: number;
}

export interface VoiceEvents {
  /** 16-bit mono PCM at 24 kHz. */
  onAudio(pcm: Int16Array): void;
  onTranscript(who: "you" | "her", text: string): void;
  /** Her reply is complete, or was cut off because the student started talking. */
  onReplyEnd(interrupted: boolean): void;
  onUsage(usage: TurnUsage): void;
  onClose(reason: string): void;
}

/** Everything the app needs from a voice service. Swap providers by implementing this. */
export interface VoiceProvider {
  connect(events: VoiceEvents): Promise<void>;
  startTurn(): void;
  /** 16-bit mono PCM at 16 kHz, only between startTurn and endTurn. */
  sendAudio(pcm: Int16Array): void;
  endTurn(): void;
  sendText(text: string): void;
  close(): void;
}
