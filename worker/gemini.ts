export const MODEL = "gemini-live-1";
export const SESSION_MINUTES = 15;

// Allowlists: the browser picks from these, it never sends free-form config.
export const VOICES = ["Kore", "Aoede", "Leda", "Zephyr"] as const;
export const ACCENTS = ["fr-FR", "auto"] as const;
export type Voice = (typeof VOICES)[number];
export type Accent = (typeof ACCENTS)[number];

/** Google said no. */
export class GoogleError extends Error {
  constructor(what: string, readonly status: number, detail: string) { super(`${what} failed (${status}): ${detail.slice(0, 500)}`); }
}
/** What the student can do about it, if there is anything. */
export function advice(error: unknown): string | null {
  const status = error instanceof GoogleError ? error.status : 0;
  if (status === 401 || status === 403 || (status === 400 && /api.?key/i.test((error as Error).message))) {
    return "Google does not accept your Gemini key. If it is new, wait a minute and try again.";
  }
  if (status === 402) return "Your Gemini credit is used up. Buy more on the Billing page of Google AI Studio.";
  if (status === 429) return "Google's limit for your key is reached. Wait a minute, or check the spend cap in Google AI Studio.";
  return null;
}
/** Asks about the voice model, which is free. Returns what is wrong with the key, or null. */
export async function checkKey(apiKey: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  try {
    const response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}`, { headers: { "x-goog-api-key": apiKey } });
    if (response.ok) return null;
    const error = new GoogleError("Key check", response.status, await response.text());
    console.error(error.message);
    return advice(error) ?? `Google could not check the key (error ${response.status}). Try again in a minute.`;
  } catch {
    return "Google cannot be reached. Check your internet connection.";
  }
}

const field = (description: string) => ({ type: "STRING", description });
const SHOW_CORRECTION = {
  name: "show_correction",
  description: "Shows the student a written card for one mistake they just made in French.",
  behavior: "NON_BLOCKING", // she keeps talking while the card appears
  parameters: {
    type: "OBJECT",
    properties: {
      said: field("What the student actually said, mistake included, in French."),
      better: field("The correct French."),
      reason: field("Why, in plain English, 12 words at most."),
    },
    required: ["said", "better", "reason"],
  },
};

/** The full session setup. Google locks it into the token, so the browser cannot change it. */
export function sessionSetup(voice: Voice, accent: Accent, prompt: string, cards = true) {
  return {
    model: `models/${MODEL}`,
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
        ...(accent === "auto" ? {} : { languageCode: accent }),
      },
    },
    systemInstruction: { parts: [{ text: prompt }] },
    ...(cards ? { tools: [{ functionDeclarations: [SHOW_CORRECTION] }] } : {}),
    // Push-to-talk: the browser marks where each turn starts and ends.
    realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    // Google re-bills the conversation on every turn, so old audio is dropped early.
    // The app sends short text notes so she still knows what has been covered.
    contextWindowCompression: { triggerTokens: "6000", slidingWindow: { targetTokens: "2500" } },
  };
}

export async function mintToken(
  apiKey: string, voice: Voice, accent: Accent, prompt: string, fetcher: typeof fetch = fetch, now = Date.now(), cards = true,
): Promise<string> {
  const response = await fetcher("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      uses: 1,
      newSessionExpireTime: new Date(now + 60_000).toISOString(),
      expireTime: new Date(now + SESSION_MINUTES * 60_000).toISOString(),
      bidiGenerateContentSetup: sessionSetup(voice, accent, prompt, cards),
    }),
  });
  if (!response.ok) {
    throw new GoogleError("Gemini token request", response.status, await response.text());
  }
  const { name } = (await response.json()) as { name?: string };
  if (!name) throw new Error("Gemini token response had no name");
  return name;
}

export const TEXT_MODEL = "gemini-3.5-flash-lite";
/** The small model wrote odd replies in the typed chat, so that uses a stronger one. */
export const CHAT_MODEL = "gemini-3.6-flash";

const TEXT_TASKS = {
  translate: `Translate what a French teacher just said into natural English. Keep parts that are already English
as they are. Reply with the translation only.`,
  notes: `These are earlier notes and a new transcript from a beginner French lesson. "You" is the student; speech
recognition may have misheard them. Write updated notes for the teacher in under 90 words of plain English: which
phrases are done, what the student got wrong, and exactly where the lesson is now. Reply with the notes only.`,
  memory: `These are a French teacher's notes about a student, and the transcript of their latest lesson. "You" is the
student; speech recognition may have misheard them. Rewrite the notes in under 80 words of plain English: facts the
student shared about themselves, what they enjoy, and which sounds or kinds of phrase they find hard. Keep earlier facts
that still hold. Leave out lesson scores, dates and anything sensitive. If there is nothing worth keeping, reply "None".`,
};
export type TextTask = keyof typeof TEXT_TASKS;
export const isTextTask = (value: unknown): value is TextTask => typeof value === "string" && Object.hasOwn(TEXT_TASKS, value);

const LISTEN_TASK = `A beginner is speaking French and may make mistakes. First transcribe exactly the sounds spoken, word for
word. Do NOT fix grammar: listen for whether the article is "un" (nasal vowel), "une" (yn), "le", "la" or absent. Then decide whether their French has a clear mistake in
grammar, gender or wording that a teacher should correct.
These are not mistakes: a correct but short or unusual phrase, English, hesitation, repetition,
missing punctuation, a foreign accent, or anything you are unsure you heard.
"better" is the corrected French. "reason" is one plain English sentence of at most 12 words. Leave both empty if there is
no mistake. If there is no clear speech, leave "said" empty.`;

const LISTEN_SCHEMA = {
  type: "OBJECT",
  properties: { said: { type: "STRING" }, mistake: { type: "BOOLEAN" }, better: { type: "STRING" }, reason: { type: "STRING" } },
  required: ["said", "mistake", "better", "reason"],
  propertyOrdering: ["said", "mistake", "better", "reason"],
};

async function askTextModel(apiKey: string, system: string, contents: object[], config: object, fetcher: typeof fetch, model = TEXT_MODEL) {
  const response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: { maxOutputTokens: 1000, ...config },
    }),
  });
  if (!response.ok) throw new GoogleError("Gemini text request", response.status, await response.text());
  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  };
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("").trim();
  if (!text) throw new Error("Gemini text response was empty");
  const usage = data.usageMetadata ?? {};
  return {
    text,
    inputTokens: usage.promptTokenCount ?? 0,
    outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
  };
}

/** Small text jobs that do not need the live model. */
export const runTextTask = (apiKey: string, task: TextTask, text: string, fetcher: typeof fetch = fetch) =>
  askTextModel(apiKey, TEXT_TASKS[task], [{ role: "user", parts: [{ text }] }], {}, fetcher);

export interface ChatMessage { who: "you" | "her"; text: string }
export interface ChatReply { reply: string; english: string; corrections: { said: string; better: string; reason: string }[] }

const text = { type: "STRING" };
const CHAT_SCHEMA = {
  type: "OBJECT",
  properties: {
    corrections: {
      type: "ARRAY",
      items: { type: "OBJECT", properties: { said: text, better: text, reason: text }, required: ["said", "better", "reason"] },
    },
    reply: text, english: text,
  },
  required: ["corrections", "reply", "english"],
  propertyOrdering: ["corrections", "reply", "english"], // it finds the mistakes before it writes the reply
};

/** One typed reply. An empty conversation makes her write first. */
export async function chat(apiKey: string, prompt: string, messages: ChatMessage[], fetcher: typeof fetch = fetch) {
  const contents = [
    { role: "user", parts: [{ text: "[app] The student opened the chat. Greet them and ask one easy question. No corrections." }] },
    ...messages.map((m) => ({ role: m.who === "you" ? "user" : "model", parts: [{ text: m.text }] })),
  ];
  const config = { responseMimeType: "application/json", responseSchema: CHAT_SCHEMA, maxOutputTokens: 3000, thinkingConfig: { thinkingLevel: "low" } };
  const { text: answer, ...usage } = await askTextModel(apiKey, prompt, contents, config, fetcher, CHAT_MODEL);
  return { ...(JSON.parse(answer) as ChatReply), ...usage };
}

const pairs = { type: "ARRAY", items: { type: "OBJECT", properties: { french: text, english: text }, required: ["french", "english"] } };
const STORY_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: text, names: { type: "ARRAY", items: text }, words: pairs, lines: pairs,
    questions: { type: "ARRAY", items: { type: "OBJECT", properties: { question: text, answer: text }, required: ["question", "answer"] } },
  },
  required: ["title", "names", "words", "lines", "questions"],
  propertyOrdering: ["title", "names", "words", "lines", "questions"],
};
/** Writes a story as JSON. The caller checks it. */
export async function tell(apiKey: string, prompt: string, request: string, fetcher: typeof fetch = fetch) {
  const config = { responseMimeType: "application/json", responseSchema: STORY_SCHEMA, maxOutputTokens: 4000, thinkingConfig: { thinkingLevel: "low" } };
  const { text: answer, ...usage } = await askTextModel(apiKey, prompt, [{ role: "user", parts: [{ text: request }] }], config, fetcher, CHAT_MODEL);
  return { raw: JSON.parse(answer) as unknown, ...usage };
}

const MARKS_SCHEMA = {
  type: "OBJECT",
  properties: { marks: { type: "ARRAY", items: {
    type: "OBJECT", properties: { id: text, mark: { type: "STRING", enum: ["good", "partly", "bad"] } }, required: ["id", "mark"], propertyOrdering: ["id", "mark"],
  } } },
  required: ["marks"],
};
/** Marks a level test. The caller turns the marks into a level. */
export async function judge(apiKey: string, prompt: string, task: string, fetcher: typeof fetch = fetch) {
  const config = { responseMimeType: "application/json", responseSchema: MARKS_SCHEMA, maxOutputTokens: 4000, thinkingConfig: { thinkingLevel: "low" } };
  const { text: answer, ...usage } = await askTextModel(apiKey, prompt, [{ role: "user", parts: [{ text: task }] }], config, fetcher, CHAT_MODEL);
  return { raw: JSON.parse(answer) as unknown, ...usage };
}

/**
 * A second listener. The live model tends to hear what it expects, and praises small slips such as "une café".
 * It is not told what the teacher asked for: with that, it wrote down the expected phrase instead of the spoken one.
 */
export async function checkSpeech(apiKey: string, wav: string, fetcher: typeof fetch = fetch) {
  const parts = [{ inlineData: { mimeType: "audio/wav", data: wav } }, { text: "Check this recording." }];
  const config = { responseMimeType: "application/json", responseSchema: LISTEN_SCHEMA };
  const { text, ...usage } = await askTextModel(apiKey, LISTEN_TASK, [{ role: "user", parts }], config, fetcher);
  return { ...(JSON.parse(text) as { said: string; mistake: boolean; better: string; reason: string }), ...usage };
}
