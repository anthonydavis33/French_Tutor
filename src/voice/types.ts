export interface TokenDetail { modality?: string; tokenCount?: number }

/** Token counts for one turn, as the provider reports them. */
export interface TurnUsage {
  promptTokensDetails?: TokenDetail[];
  cacheTokensDetails?: TokenDetail[];
  responseTokensDetails?: TokenDetail[];
  thoughtsTokenCount?: number;
}

/** One mistake, shown as a card. */
export interface Correction { said: string; better: string; reason: string }

export interface VoiceEvents {
  /** 16-bit mono PCM at 24 kHz. */
  onAudio(pcm: Int16Array): void;
  onTranscript(who: "you" | "her", text: string): void;
  /** Her reply is complete, or was cut off because the student started talking. */
  onReplyEnd(interrupted: boolean): void;
  onCorrection(correction: Correction): void;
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
  /** Says something to her as text, and she answers. */
  sendText(text: string): void;
  /** Adds background notes without making her answer. */
  sendNotes(text: string): void;
  close(): void;
}
