import { expect, it, vi } from "vitest";
import { dispatch, fromBase64, toBase64 } from "../src/voice/gemini";

it("audio survives base64 both ways", () => {
  const pcm = new Int16Array([0, 1, -1, 32767, -32768]);
  expect(fromBase64(toBase64(pcm))).toEqual(pcm);
});

it("handles every part of one message, with usage before the end of the reply", () => {
  const order: string[] = [];
  const events = {
    onAudio: vi.fn(() => order.push("audio")), onTranscript: vi.fn((who: string) => order.push(who)),
    onUsage: vi.fn(() => order.push("usage")), onReplyEnd: vi.fn(() => order.push("end")), onClose: vi.fn(),
  };
  dispatch({
    serverContent: {
      inputTranscription: { text: "bonjour" }, outputTranscription: { text: "Bien !" },
      modelTurn: { parts: [{ inlineData: { data: "AAA=" } }, { inlineData: { data: "AAA=" } }] }, turnComplete: true,
    },
    usageMetadata: {},
  } as never, events);
  expect(order).toEqual(["you", "her", "audio", "audio", "usage", "end"]);
  expect(events.onReplyEnd).toHaveBeenCalledWith(false);
});
