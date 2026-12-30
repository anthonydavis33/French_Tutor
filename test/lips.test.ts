import { describe, expect, it } from "vitest";
import { Aligner } from "../src/lips/align.ts";
import { Lips } from "../src/lips/lips.ts";
import { toWords } from "../src/lips/sounds.ts";
import { PATH } from "../worker/path.ts";

const RATE = 24000;
const say = (text: string) => toWords(text).map(({ sounds }) => sounds).join(" ");
const samples = (seconds: number, wave: (t: number) => number) =>
  Int16Array.from({ length: Math.round(seconds * RATE) }, (_, i) => 32767 * wave(i / RATE));
const silence = (seconds: number) => samples(seconds, () => 0);
/** A voice at 200 Hz. The formants make it sound like "a". */
const ah = (seconds: number) => samples(seconds, (t) => {
  let sum = 0;
  for (let hz = 200; hz < 5000; hz += 200) sum += Math.sin(2 * Math.PI * hz * t) * (0.02 + 0.25 * Math.exp(-(((hz - 850) / 350) ** 2)) + 0.1 * Math.exp(-(((hz - 1400) / 300) ** 2)));
  return sum * 0.4;
});
let last = 0, seed = 1;
const hiss = (seconds: number) => samples(seconds, () => {
  seed = (seed * 16807) % 2147483647;
  const noise = seed / 2147483647 - 0.5, high = noise - last;
  last = noise;
  return high * 0.35;
});
const join = (...parts: Int16Array[]) => Int16Array.from(parts.flatMap((part) => [...part]));

describe("sounds", () => {
  it("reads French the French way", () => {
    expect(say("Bonjour, je voudrais un croissant.")).toBe("p0Suk S2 futkE 5 kkwasA");
    expect(say("L'addition, s'il vous plaît.")).toBe("tatisj0 sit fu ptE");
    expect(say("La rue. Demain. Enchanté.")).toBe("ta ky t2p5 ASAte"); // French u is not ou, and final letters are silent
  });
  it("tells English and French apart inside one sentence", () => {
    const words = toWords("Try it again: je voudrais un café, please. Welcome back!");
    expect(words.map(({ language }) => language).join(" ")).toBe("en en en fr fr fr fr en en en");
  });
  it("keeps French words French inside an English sentence", () => {
    const french = (text: string) => toWords(text).filter(({ language }) => language === "fr").map(({ text }) => text).join(" ");
    expect(french("Say bonjour to a friend. The word rue has that sound, and rouge does too.")).toBe("bonjour rue rouge");
    expect(french("It means today: aujourd'hui.")).toBe("aujourd'hui");
    expect(french("Your son is six. We have a client in Paris.")).toBe("");
    expect(french("Tu as un ticket ? Il a un chat.")).toBe("tu as un ticket il a un chat");
  });
  it("hears oo in both languages, however it is spelled", () => {
    for (const word of ["rouge", "jour", "vous", "où", "bouteille", "toujours"]) expect(toWords(word)[0], word).toMatchObject({ language: "fr", sounds: expect.stringContaining("u") });
    for (const word of ["rue", "jus", "tu", "sucre", "musique"]) expect(toWords(word)[0], word).toMatchObject({ language: "fr", sounds: expect.stringContaining("y") });
    expect(say("soup group fruit student through school blue move sound")).toBe("sup krup frut stutEt Tru skut ptu puf sautt");
  });
  it("finds sounds for every lesson word", () => {
    for (const { phrases } of PATH) for (const { french } of phrases) for (const word of toWords(french)) {
      expect(word.sounds, word.text).toMatch(/^[pfsStdkrTwjaeEiyuoO2@A50]+$/);
    }
  });
});

describe("alignment", () => {
  it("finds when each sound is spoken, whatever the size of the audio pieces", () => {
    const voice = join(silence(0.3), hiss(0.15), ah(0.2), silence(0.3));
    for (const size of [700, 5000]) {
      const aligner = new Aligner();
      aligner.read("Ça !");
      for (let at = 0; at < voice.length; at += size) aligner.hear(voice.slice(at, at + size));
      const [s, a] = aligner.align(true);
      expect([s.sound, a.sound]).toEqual(["s", "a"]);
      expect(Math.abs(s.start - 0.3)).toBeLessThan(0.04);
      expect(Math.abs(a.start - 0.45)).toBeLessThan(0.04);
      expect(Math.abs(a.end - 0.65)).toBeLessThan(0.06);
    }
  });
  it("keeps every sound in order through a long reply", () => {
    const aligner = new Aligner();
    const one = join(hiss(0.15), ah(0.2), silence(0.65));
    for (let i = 0; i < 20; i++) { aligner.read("ça, "); aligner.hear(one); aligner.align(); }
    const cues = aligner.align(true);
    expect(cues.map(({ sound }) => sound).join("")).toBe("sa".repeat(20));
    cues.forEach((cue, i) => expect(Math.abs(cue.start - (Math.floor(i / 2) + (i % 2) * 0.15))).toBeLessThan(0.05));
  });
});

describe("lips", () => {
  const speak = (lips: Lips, text = "Ça !") => {
    if (text) lips.read(text);
    lips.hear(join(silence(0.3), hiss(0.15), ah(0.2), silence(0.3)), 10);
    lips.finish();
  };
  it("shapes the mouth when the sound is heard, and rests between", () => {
    const lips = new Lips();
    speak(lips);
    expect(lips.pose(9)).toMatchObject({ speaking: false });
    expect(lips.pose(10.35).mouth.viseme_SS).toBeGreaterThan(0.3);
    expect(lips.pose(10.53).mouth.viseme_aa).toBeGreaterThan(0.6);
    expect(lips.pose(10.85).speaking).toBe(false);
  });
  it("closes the lips fully for p, b and m", () => {
    const lips = new Lips();
    lips.read("papa");
    lips.hear(join(ah(0.05), silence(0.12), ah(0.18), silence(0.12), ah(0.2), silence(0.2)), 0);
    lips.finish();
    const { mouth } = lips.pose(0.38);
    expect(mouth.viseme_PP).toBeGreaterThan(0.9);
    expect(mouth.viseme_aa).toBeLessThan(0.1);
  });
  it("rounds the lips even for a very short vowel between two lip sounds", () => {
    const lips = new Lips();
    lips.read("vous plaît");
    // A quick "ou" of 50 ms, the way she says "s'il vous plaît".
    (lips as any).current().cues = [["f", 1, 1.08], ["u", 1.08, 1.13], ["p", 1.13, 1.22], ["t", 1.22, 1.27], ["E", 1.27, 1.45]].map(([sound, start, end]) => ({ sound, start, end, strength: 1 }));
    (lips as any).current().pieces.push({ at: 0, start: 0, length: 2 });
    const at = (t: number) => lips.pose(t - 0.05).mouth;
    expect(at(1.105).viseme_U).toBeGreaterThan(0.5);
    expect(at(1.175).viseme_PP).toBeGreaterThan(0.9);
    expect(at(1.4).viseme_U).toBeLessThan(0.05);
  });
  it("uses her tongue for the sounds that need it", () => {
    const lips = new Lips();
    lips.read("thé");
    (lips as any).current().cues = [["t", 1, 1.08], ["a", 1.08, 1.3], ["T", 1.3, 1.4], ["a", 1.4, 1.6], ["k", 1.6, 1.68]].map(([sound, start, end]) => ({ sound, start, end, strength: 1 }));
    (lips as any).current().pieces.push({ at: 0, start: 0, length: 2 });
    const at = (t: number) => lips.pose(t - 0.05).mouth;
    expect(at(1.04).tongueTip).toBeGreaterThan(0.9);
    expect(at(1.2).tongueTip).toBeLessThan(0.05);
    expect(at(1.35).tongueTeeth).toBeGreaterThan(0.9);
    expect(at(1.64).tongueBack).toBeGreaterThan(0.9);
  });
  it("follows a slow replay and stops when she is cut off", () => {
    const lips = new Lips();
    speak(lips);
    lips.stop();
    expect(lips.pose(10.53).speaking).toBe(false);
    lips.replay(() => 0.53);
    expect(lips.pose(99).mouth.viseme_aa).toBeGreaterThan(0.6);
    lips.stop();
    expect(lips.pose(99).speaking).toBe(false);
  });
  it("can still replay when a word arrives after the reply has ended", () => {
    const lips = new Lips();
    speak(lips);
    lips.read("voilà");
    lips.stop();
    lips.replay(() => 0.53);
    expect(lips.pose(99).mouth.viseme_aa).toBeGreaterThan(0.6);
  });
  it("still moves when no transcript arrives", () => {
    const lips = new Lips();
    speak(lips, "");
    expect(lips.pose(10.53).speaking).toBe(true);
  });
});
