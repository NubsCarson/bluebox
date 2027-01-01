// spec/call/hold.md, "Story: Wait on hold and get through a menu"
import { Hold } from "./rules.ts";

const LONGEST_MENU_TOLD = 160;

function pressedInWords(pressed: readonly { readonly keys: string; readonly said: string }[]): string {
  if (pressed.length === 0) return "";
  const told = pressed.map(({ keys, said }) => `${keys} after "${said.length > LONGEST_MENU_TOLD ? `${said.slice(0, LONGEST_MENU_TOLD)}...` : said}"`);
  return `Pressed earlier in this call: ${told.join(", then ")}. If the very same menu comes again, the key was not heard: press it again.`;
}

export function menuPrompt(menu: {
  readonly errand: string;
  readonly today: string;
  readonly pressed: readonly { readonly keys: string; readonly said: string }[];
  readonly why: string;
  readonly mayBeAMenu: boolean;
  readonly isOver: boolean;
  readonly named: readonly string[];
  readonly missed: readonly string[];
}): string {
  return [
    "You are on a phone call for somebody. Until now nobody was there, only recordings, menus or music.",
    `What the caller wants: ${menu.errand}`,
    `Today is ${menu.today}.`,
    "The user message is what was just heard on the line. The ears sometimes mishear a word.",
    menu.isOver ? "The recording has said everything now." : "It is quiet for a moment. The recording may go on or come again.",
    "Answer with exactly one of these and nothing else:",
    menu.mayBeAMenu
      ? `[KEYS n], with the right key in place of n, presses phone keys for a recorded menu. ${menu.named.length === 0 ? "The words name no single key." : `The words name only these single keys, no other single key works: ${menu.named.join(" ")}.`} Read every choice and take the one that is for what the caller wants. If there is none, take the one for all other questions, a person or an operator.${menu.isOver ? "" : " If no choice is really right yet, answer [WAIT]."}`
      : "",
    menu.missed.length === 0 ? "" : `The ears missed what these keys are for: ${menu.missed.join(" ")}. Never guess it. When the right choice may be one of them, press the key for hearing it again if there is one, otherwise answer [WAIT].`,
    menu.mayBeAMenu
      ? "If the recording asks for a number, such as an extension or a member number, and that number stands in what the caller wants, type the whole number, before any single key, with # at the end if it asks for pound. If the caller did not give it, never make one up: take the way for people who do not know it."
      : "",
    "[WAIT] if it is an announcement, a song or a radio, or if staying on the line is the right choice. Never take an offer of a call back, a survey or a message. A key that keeps the place in line is pressed.",
    menu.named.length > 0 ? "" : "[PERSON] if a living person is talking and waits for an answer, also when it is only a name or a department.",
    menu.mayBeAMenu
      ? `If a recording asks to be spoken to${menu.isOver ? ", or if no key is right and it does not say to stay on the line" : ""}: only the few words it asks for, at most 8, without brackets: the department when it wants a name, otherwise the reason for the call. Never say that you are a person.`
      : "",
    "Never give a card number, a bank account, a PIN, an identity number or the name of a person, unless it stands in what the caller wants.",
    pressedInWords(menu.pressed),
    menu.why === "" ? "" : `Your last answer was not used: ${menu.why}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function minutesInWords(waitedSeconds: number): string {
  const minutes = Hold.wholeMinutes(waitedSeconds);
  if (minutes === 0) return "On hold";
  return `On hold for ${String(minutes)} ${minutes === 1 ? "minute" : "minutes"}`;
}

export function waitedInVain(minutes: number): string {
  return `Waited ${String(minutes)} ${minutes === 1 ? "minute" : "minutes"}, nobody came`;
}

const LONGEST_RECORDING_NOTED = 300;
const A_RECORDING_SAID = /^A recording said: “(.+)”$/;

export function recordingInWords(words: string): string {
  const cut = words.length > LONGEST_RECORDING_NOTED ? `${words.slice(0, LONGEST_RECORDING_NOTED)}…` : words;
  return `A recording said: “${cut}”`;
}

export function readRecording(note: string): string {
  return A_RECORDING_SAID.exec(note)?.[1] ?? "";
}
