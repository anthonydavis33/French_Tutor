import { INSTRUCTOR_PROMPT } from "./prompt";

export const MODEL = "gemini-live-1";
export const SESSION_MINUTES = 15;

// Allowlists: the browser picks from these, it never sends free-form config.
export const VOICES = ["Kore", "Aoede", "Leda", "Zephyr"] as const;
export const ACCENTS = ["fr-FR", "auto"] as const;
export type Voice = (typeof VOICES)[number];
export type Accent = (typeof ACCENTS)[number];

/** The full session setup. Google locks it into the token, so the browser cannot change it. */
export function sessionSetup(voice: Voice, accent: Accent) {
  return {
    model: `models/${MODEL}`,
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
        ...(accent === "auto" ? {} : { languageCode: accent }),
      },
    },
    systemInstruction: { parts: [{ text: INSTRUCTOR_PROMPT }] },
    // Push-to-talk: the browser marks where each turn starts and ends.
    realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    // Google re-bills the conversation on every turn, so its size is capped.
    contextWindowCompression: { triggerTokens: "16000", slidingWindow: { targetTokens: "8000" } },
  };
}

export async function mintToken(
  apiKey: string, voice: Voice, accent: Accent, fetcher: typeof fetch = fetch, now = Date.now(),
): Promise<string> {
  const response = await fetcher("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      uses: 1,
      newSessionExpireTime: new Date(now + 60_000).toISOString(),
      expireTime: new Date(now + SESSION_MINUTES * 60_000).toISOString(),
      bidiGenerateContentSetup: sessionSetup(voice, accent),
    }),
  });
  if (!response.ok) {
    throw new Error(`Gemini token request failed (${response.status}): ${(await response.text()).slice(0, 500)}`);
  }
  const { name } = (await response.json()) as { name?: string };
  if (!name) throw new Error("Gemini token response had no name");
  return name;
}
