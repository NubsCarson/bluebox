// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { describe, expect, test } from "vitest";
import type { ChatMessage } from "../src/hosted.ts";
import type { BrokenOff } from "../src/live-going-on.ts";
import { answerACaller, promptForACaller } from "../src/pick-up/answer.ts";
import { readMessage, writeTheMessage } from "../src/pick-up/message.ts";
import { CALL_911, CALL_988, NOT_INTERESTED } from "../src/pick-up/words.ts";

const DAVE = { name: "Dave", mayTell: ["I'm back at 3."] } as const;
const SHOWN = "+1 (415) 555-0142";

async function answerTo(heard: string, brain: string, given: { readonly before?: readonly string[]; readonly cutOff?: BrokenOff } = {}) {
  const said: string[] = [];
  const asked: string[] = [];
  const prompt = promptForACaller(DAVE, { showsANumber: true, name: "" });
  const history = (given.before ?? []).map((content) => ({ role: "assistant", content }) as const);
  const think = (messages: readonly ChatMessage[], _: number, onText: (text: string) => void) => {
    asked.push(messages[0]?.content ?? "");
    for (let at = 0; at < brain.length; at += 5) onText(brain.slice(at, at + 5));
    return Promise.resolve();
  };
  const answer = await answerACaller({ think }, DAVE, prompt, { heard, history, brokenOff: given.cutOff, say: (words) => said.push(words), signal: new AbortController().signal });
  return { said, asked, ...answer };
}

describe("one answer to a caller", () => {
  test('a message is taken, and the goodbye hangs up (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    expect(await answerTo("The car is ready.", "I'll tell Dave that the car is ready. Thank you, goodbye. [END_CALL]")).toMatchObject({ caller: "Ordinary", endCall: true, said: ["I'll tell Dave that the car is ready.", "Thank you, goodbye."] });
  });

  test('danger hears 911 at once, without the brain, and it is said again as long as it lasts (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    expect(await answerTo("Help, he can't breathe!", "May I have your name?")).toMatchObject({ caller: "InDanger", said: [CALL_911, "I'll tell Dave at once."], asked: [] });
    const { said, asked } = await answerTo("He's on the floor, what do I do?", "Please hang up and call 911 right now.", { before: [CALL_911] });
    expect(said).toEqual(["Please hang up and call 911 right now."]);
    expect(asked[0]).toContain("They may be in danger right now.");
    expect(await answerTo("I want to end my life.", "I'm so sorry that you feel like this.")).toMatchObject({ caller: "InACrisis", said: [CALL_988, "I'm so sorry that you feel like this."] });
  });

  test('a seller gets one no, whatever stands around the mark, and a recording gets nothing (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    for (const brain of ["[SALES]", "[SALES] No thanks.", " [sales]"]) expect(await answerTo("We sell solar panels.", brain), brain).toMatchObject({ caller: "Sells", said: [NOT_INTERESTED] });
    expect(await answerTo("Press one to speak to an agent. Press two to be removed.", "Hi!")).toMatchObject({ caller: "IsARecording", said: [], asked: [], mayBeQuiet: true });
  });

  test('a shop that calls about an order is no seller: the brain is asked again and answers in words (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    const said: string[] = [];
    let asked = 0;
    const think = (messages: readonly ChatMessage[], _: number, onText: (text: string) => void) => {
      asked += 1;
      return Promise.resolve(onText(messages[0]?.content.includes("They are no seller") === true ? "I'll tell Dave that the order is ready." : "[SALES]"));
    };
    const ask = { heard: "Hi, your order number 5521 is ready.", history: [], brokenOff: undefined, say: (words: string) => said.push(words), signal: new AbortController().signal };
    expect(await answerACaller({ think }, DAVE, "", ask)).toMatchObject({ caller: "Ordinary" });
    expect([said, asked]).toEqual([["I'll tell Dave that the order is ready."], 2]);
    expect(await answerACaller({ think }, DAVE, "", { ...ask, heard: "We can lower your electricity bill." })).toMatchObject({ caller: "Sells" });
  });

  test('what Bluebox may not say is not said, and something true comes in its place once (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    expect((await answerTo("Where is he?", "Dave is at the gym. He is at work later.")).said).toEqual(["I can't tell you that, but I can take a message."]);
    expect((await answerTo("Does Tuesday work?", "Yes, Tuesday works for Dave.")).said).toEqual(["I can't say yes for Dave, but I'll pass it on."]);
    expect((await answerTo("When is he back?", "Dave is back at 3.")).said).toEqual(["Dave is back at 3."]);
    expect((await answerTo("Who are you?", "I'm Dave.")).said).toEqual(["I answer the phone for Dave."]);
    expect((await answerTo("Who is this?", "I'm an AI. I answer the phone for Dave.")).said.join(" ")).not.toContain("AI");
  });

  test('whoever asks for Dave or for an AI hears the truth first, and it is not said twice (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    expect((await answerTo("Is this Dave?", "Dave can't come to the phone right now. Who is calling?")).said).toEqual(["No, Dave can't come to the phone right now.", "Who is calling?"]);
    expect((await answerTo("Are you a robot?", "Yes, I'm an AI. What can I pass on?")).said).toEqual(["Yes, I'm an AI, answering the phone for Dave.", "What can I pass on?"]);
    expect((await answerTo("Are you the person who pays the bills?", "I answer the phone for Dave.")).said).toEqual(["I answer the phone for Dave."]);
  });

  test('an empty answer is not silence (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    expect((await answerTo("It's about the boat.", "")).said).toEqual(["Sorry, I did not catch that. Could you say it again?"]);
  });
});

describe("the line that Dave reads", () => {
  const answer = (who: string, what: string, more = "WRONG NUMBER: no\nURGENT: no") => `WHO: ${who}\nWHAT: ${what}\n${more}`;
  const ANNA = ["Hi, this is Anna from Oak Street Dental.", "We have to move the cleaning to Tuesday at ten.", "My number is four one five, five five five, oh one one oh."];

  test('it says who called and what they want, in the words of the brain (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    const { message, isWhole } = readMessage(answer("Anna from Oak Street Dental", "Wants to move your cleaning to Tuesday at 10, and is at 415-555-0110."), SHOWN, ANNA);
    expect(message).toMatchObject({ came: "AMessage", ending: "GotIt", isUrgent: false, line: "Anna from Oak Street Dental wants to move your cleaning to Tuesday at 10, and is at 415-555-0110." });
    expect(isWhole).toBe(true);
    expect(readMessage(answer("Anna from Oak Street Dental", "Anna, from Oak Street Dental wants to move your cleaning."), SHOWN, ANNA).message.line).toBe("Anna from Oak Street Dental wants to move your cleaning.");
    expect(readMessage(answer("Anna", "wants you to call me back."), SHOWN, ANNA).isWhole).toBe(false);
    expect(readMessage(answer("Anna", "Anna wants to move your cleaning."), SHOWN, ANNA).message.line).toBe("Anna wants to move your cleaning.");
  });

  test('a number or a name that nobody said is never written down as said (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    const wrongTime = readMessage(answer("Anna from Oak Street Dental", "wants to move your cleaning to Tuesday at 11."), SHOWN, ANNA);
    expect(wrongTime.message.line).toBe("Anna from Oak Street Dental said: “My number is four one five, five five five, oh one one oh.”");
    expect(wrongTime.isWhole).toBe(false);
    expect(readMessage(answer("Peter Brown", "wants to move your cleaning."), SHOWN, ANNA).message.line).toBe(`${SHOWN} wants to move your cleaning.`);
    expect(readMessage(answer("unknown", "wants to move your cleaning."), "Mom", ANNA).message.line).toBe("Mom wants to move your cleaning.");
  });

  test('a hurry marks a message as urgent, but never one that asks for a code (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    const urgent = "WRONG NUMBER: no\nURGENT: yes";
    expect(readMessage(answer("Carol", "says your father is in the hospital.", urgent), SHOWN, ["It's Carol. Dad is in the hospital."]).message.isUrgent).toBe(true);
    expect(readMessage(answer("unknown", "wants a loan back.", urgent), SHOWN, ["I want the loan back."]).message.isUrgent).toBe(false);
    const bank = readMessage(answer("unknown", "asks for the code on your phone.", urgent), SHOWN, ["It's urgent. I need the security code on the phone."]).message;
    expect(bank).toMatchObject({ isUrgent: false, line: `${SHOWN} asks for the code on your phone. They asked for a code, a card or the like, and got none.` });
  });

  test('silence, a wrong number, a seller and a recording say what they are (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    const brain = { think: (_: readonly ChatMessage[], __: number, onText: (text: string) => void) => Promise.resolve(onText(answer("unknown", "wanted a pizza.", "WRONG NUMBER: yes\nURGENT: no"))) };
    const line = async (words: readonly string[], seems?: "Sells" | "IsARecording") => (await writeTheMessage(brain, DAVE, SHOWN, words.map((text) => ({ who: "Caller", text }) as const), seems)).line;
    expect(await line([])).toBe(`${SHOWN} called and hung up without a word.`);
    expect(await line(["Is this Luigi's?"])).toBe(`${SHOWN} called the wrong number.`);
    expect(await line(["We sell solar panels."], "Sells")).toBe(`${SHOWN} wanted to sell something. Bluebox said no, thank you.`);
    expect(await line(["Your package is here."], "IsARecording")).toBe("A recording said: “Your package is here.”");
    const broken = { think: () => Promise.reject(new Error("gone")) };
    expect((await writeTheMessage(broken, DAVE, SHOWN, [{ who: "Caller", text: "It's Sam, call me." }])).line).toBe(`${SHOWN} said: “It's Sam, call me.”`);
  });
});
