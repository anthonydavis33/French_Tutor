import type { Home } from "../worker/store";
import { buildDeck, mark, MIN_PHRASES, type Exercise } from "./typing";
import { $, correctionCard, make, mocked, post, show, today } from "./ui";

const ACCENTS = ["é", "è", "ê", "à", "â", "ç", "ù", "û", "î", "ï", "ô", "œ", "'"];

/** A row of accent keys that type into the field without closing the phone keyboard. */
function addAccentKeys(row: HTMLElement, field: HTMLInputElement) {
  row.replaceChildren(...ACCENTS.map((letter) => {
    const key = make("button", letter) as HTMLButtonElement;
    key.type = "button";
    key.addEventListener("pointerdown", (event) => event.preventDefault());
    key.addEventListener("click", () => {
      field.setRangeText(letter, field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length, "end");
      field.focus();
    });
    return key;
  }));
}

const answerField = $<HTMLInputElement>("typing-answer");
const chatField = $<HTMLInputElement>("chat-text");
let leave: () => void = () => {};

// ---- Typing exercises: free, no AI

let deck: Exercise[] = [];
let position = 0;
let planned = 0;  // exercises before any repeats
let right = 0;
let checked = false;

export const canType = (home: Home) => home.units.flatMap((u) => u.phrases).filter((p) => p.state !== "new").length >= MIN_PHRASES;

function startTyping(home: Home) {
  deck = buildDeck(home.units.flatMap((u) => u.phrases));
  planned = deck.length;
  position = right = 0;
  show("typing");
  showExercise();
}

function showExercise() {
  const { english, gap } = deck[position];
  checked = false;
  $("typing-progress").textContent = position < planned ? `${position + 1} of ${planned}` : "One more try";
  $<HTMLProgressElement>("typing-bar").max = deck.length;
  $<HTMLProgressElement>("typing-bar").value = position;
  $("typing-task").textContent = gap ? "Fill in the missing word" : "Write this in French";
  $("typing-english").textContent = english;
  $("typing-gap").textContent = gap;
  $("typing-gap").hidden = !gap;
  $("typing-result").replaceChildren();
  delete $("typing-result").dataset.mark;
  $("typing-check").textContent = "Check";
  answerField.value = "";
  answerField.readOnly = false;
  answerField.focus();
}

function checkAnswer() {
  const exercise = deck[position];
  const result = mark(answerField.value, exercise);
  checked = true;
  answerField.readOnly = true;
  $("typing-result").dataset.mark = result;
  const correct = make("strong", exercise.french);
  correct.lang = "fr";
  if (result === "wrong") {
    $("typing-result").replaceChildren("Not quite. It is: ", correct);
    if (position < planned) deck.push(exercise); // comes back once at the end
  } else {
    if (position < planned) right++;
    $("typing-result").replaceChildren(result === "right" ? "Right! " : "Right, but watch the accents: ", correct);
  }
  $("typing-check").textContent = position + 1 < deck.length ? "Next" : "Finish";
}

/** Saves what was done, even if the student stops halfway. */
async function endTyping() {
  const answers = position + (checked ? 1 : 0);
  $("notice").textContent = answers ? `Typing done: ${right} of ${planned} right first time.` : "";
  show("ready");
  if (answers && !mocked) await post("/api/typing", { day: today(), answers });
}

// ---- Typed chat with Camille

interface Message { who: "you" | "her"; text: string }
let messages: Message[] = [];
let chatId: string | undefined;
let chatRun = 0; // changes when a chat ends, so late answers are ignored

function addMessage(who: Message["who"], text: string, english = "") {
  const item = make("li", "", who);
  const line = make("p", text);
  line.lang = "fr";
  item.append(line);
  if (english) {
    const reveal = make("button", "Show English") as HTMLButtonElement;
    reveal.type = "button";
    reveal.addEventListener("click", () => reveal.replaceWith(make("p", english, "label")));
    item.append(reveal);
  }
  $("chat-log").append(item);
  item.scrollIntoView({ block: "nearest" });
  return item;
}

function startChat() {
  messages = [];
  chatId = undefined;
  $("chat-log").replaceChildren();
  chatField.value = "";
  show("chat");
  void ask();
}

/** Gets her next message. If that fails, the student's text goes back in the box. */
async function ask(sent?: string) {
  const run = chatRun;
  const button = $<HTMLButtonElement>("chat-send");
  button.disabled = true;
  $("chat-status").textContent = "Camille is writing…";
  const own = sent ? addMessage("you", sent) : undefined;
  const next: Message[] = sent ? [...messages, { who: "you", text: sent }] : messages;
  try {
    const answer = mocked
      ? { id: "mock", reply: "Bonjour ! Ça va ?", english: "Hello! How are you?", corrections: sent ? [{ said: sent, better: "(mock)", reason: "Mock." }] : [] }
      : await post("/api/chat", { day: today(), id: chatId, messages: next.slice(-40) });
    if (run !== chatRun) return;
    chatId = answer.id;
    messages = [...next, { who: "her", text: answer.reply }];
    if (own && answer.corrections.length) {
      const cards = make("ul", "", "cards");
      cards.append(...answer.corrections.map((c: { said: string; better: string; reason: string }) => correctionCard(c, "wrote")));
      own.append(cards);
    }
    addMessage("her", answer.reply, answer.english);
    $("chat-status").textContent = "";
  } catch (error) {
    if (run !== chatRun) return;
    own?.remove();
    if (sent) chatField.value = sent;
    $("chat-status").textContent = (error as Error).message;
  } finally {
    if (run === chatRun) {
      button.disabled = false;
      chatField.focus();
    }
  }
}

/** Connects the buttons once. `getHome` gives the latest progress, and `onLeave` refreshes the home screen. */
export function setUpPractice(getHome: () => Home | undefined, onLeave: () => void) {
  leave = onLeave;
  addAccentKeys($("typing-accents"), answerField);
  addAccentKeys($("chat-accents"), chatField);

  const finishTyping = () => void endTyping()
    .catch((error: Error) => { $("error").textContent = `Could not save your typing. ${error.message}`; })
    .then(leave);
  $("start-typing").addEventListener("click", () => { const home = getHome(); if (home && canType(home)) startTyping(home); });
  $("typing-form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!checked) { if (answerField.value.trim()) checkAnswer(); }
    else if (++position < deck.length) showExercise();
    else { checked = false; finishTyping(); }
  });
  $("typing-end").addEventListener("click", finishTyping);

  $("start-chat").addEventListener("click", startChat);
  $("chat-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const text = chatField.value.trim();
    if (!text || $<HTMLButtonElement>("chat-send").disabled) return;
    chatField.value = "";
    void ask(text);
  });
  $("chat-end").addEventListener("click", () => { chatRun++; show("ready"); leave(); });
}
