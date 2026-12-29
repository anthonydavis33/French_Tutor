import { expect, it } from "vitest";
import { toWav } from "../src/audio/wav";
import { LessonLog } from "../src/lesson";

const say = (log: LessonLog, n: number) => { log.beginTurn(); log.add("you", `y${n}`); log.add("her", `h${n}`); };

it("asks for notes every six turns, building on the last ones", () => {
  const log = new LessonLog();
  log.add("her", "h0");
  for (let i = 1; i <= 4; i++) say(log, i);
  expect(log.notesRequest()).toBeNull();
  say(log, 5);
  const first = log.notesRequest()!;
  expect(first.text).toContain("Earlier notes: none");
  say(log, 6); // spoken while the notes were being written
  log.saveNotes("knows bonjour", first.upTo);
  expect(log.notesRequest()).toBeNull();
  for (let i = 7; i <= 11; i++) say(log, i);
  const second = log.notesRequest()!.text;
  expect(second).toContain("knows bonjour");
  expect(second).toContain("You: y6");
  expect(second).not.toContain("You: y5");
});

it("keeps a notes request within the server's size limit", () => {
  const log = new LessonLog();
  for (let i = 0; i < 8; i++) { log.beginTurn(); log.add("her", "x".repeat(3000)); }
  log.saveNotes("n".repeat(5000), 1);
  expect(log.notesRequest()!.text.length).toBeLessThan(8000);
});

it("writes a valid WAV header", async () => {
  const bytes = new DataView(await toWav([new Int16Array([1, 2]), new Int16Array([3])], 24000).arrayBuffer());
  expect(bytes.byteLength).toBe(50);
  expect(bytes.getUint32(24, true)).toBe(24000);
  expect(bytes.getUint32(40, true)).toBe(6);
  expect(bytes.getInt16(48, true)).toBe(3);
});
