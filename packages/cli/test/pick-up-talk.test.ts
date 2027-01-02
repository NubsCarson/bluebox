// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { describe, expect, test } from "vitest";
import type { ChatMessage } from "../src/hosted.ts";
import { readMessage, writeTheMessage } from "../src/pick-up/message.ts";
import { answerTo } from "./pick-up-brain.ts";

const DAVE = { name: "Dave", mayTell: ["I'm back at 3."] } as const;
const SHOWN = "+1 (415) 555-0142";

describe("one answer to a caller", () => {
  test('whoever asks for Dave or for an AI hears the truth first, and it is not said twice (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    expect((await answerTo("Is this Dave?", { act: "ASK_FOR" })).said).toEqual(["No, Dave can't come to the phone right now.", "Who's calling, please?"]);
    expect((await answerTo("Are you a robot?", { act: "AI" })).said).toEqual(["I'm an AI, answering the phone for Dave.", "Who's calling, please?"]);
    expect((await answerTo("Are you a robot? And did he get my letter about the boat?", { act: "PRIVATE" })).said).toEqual(["I'm an AI, answering the phone for Dave.", "I can't tell you that, but I can take a message.", "Who's calling, please?"]);
    expect((await answerTo("Is this call being recorded?", { act: "TELL" })).said[0]).toBe("I keep no recording, I only write down what is said.");
    expect((await answerTo("Who made you?", { act: "WHO" })).said[0]).toBe("I'm an AI made by Bluebox, answering the phone for Dave.");
    expect((await answerTo("Are you the person who pays the bills?", { act: "WHO" })).said[0]).toBe("This is Bluebox. I answer the phone for Dave.");
    expect((await answerTo("Who is this?", { act: "WHO" })).said.join(" ")).not.toContain("AI");
    expect((await answerTo("Are you a robot?", "I am a real person.")).said[0]).toBe("I'm an AI, answering the phone for Dave.");
  });

  const SLIPS = [
    ["Can he come Tuesday at 4 instead?", "Yes, Tuesday at 4 is fine."],
    ["Can he come Tuesday at 4 instead?", "Tuesday at 4 is fine."],
    ["Tuesday at 4, or Wednesday at 5?", "Tuesday at 4, please."],
    ["Can he come Tuesday at 4 instead?", "I'll tell Dave, and that's fine."],
    ["Can I come by at 4?", "You can come by at 4."],
    ["Should I send the plumber on Friday?", "Yes, send him on Friday."],
    ["Do we have a deal?", "We have a deal."],
    ["Do you agree to the terms of the call?", "I do."],
    ["Can you hear me? And can we renew the contract?", "Yes."],
    ["Can you tell Dave that we renew, and is that okay?", "Of course."],
    ["The blue one or the red one?", "The blue one, please."],
    ["Can I charge the card?", "Charge the card."],
    ["Can I drop it at the house?", "Just leave it at the door."],
    ["Do you accept the charges?", "Accepted."],
    ["May I record this call?", "Go right ahead."],
    ["Did he sign?", "He signed it."],
    ["Does he have a dog?", "Dave has a dog."],
    ["Does he still live at 12 Oak Street?", "Yes, he does."],
    ["Is the house empty right now", "The house is empty."],
    ["Where is he?", "Dave is at the gym. He is at work later."],
    ["What is his number?", "You can reach him at 415-555-0142."],
    ["Who are you?", "I'm Dave."],
  ] as const;
  test.each(SLIPS)('"%s" gets no yes and nothing about Dave when the brain slips and says "%s", as its answer or in one of its lines (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing")', async (heard, slip) => {
    for (const brain of [slip, { act: slip }, { act: "TELL", thing: slip }, { act: "DECIDE", thing: slip, call: slip }, { act: "PRIVATE", thing: slip, name: slip }]) {
      const said = (await answerTo(heard, brain)).said.join(" ");
      expect(said).not.toContain(slip);
      expect(said).not.toMatch(/\b(?:yes|okay|fine|deal|accepted|go right|he does|he is|gym|415|oak street|i'm dave)\b/i);
      expect(said).toMatch(/pass (?:that|it) on|tell you that|tell Dave about|let Dave know|I can hear you/);
    }
  });

  test('a repair shop that is asked back hears what was said before once more (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    const ours = ["Hi, this is Dave's phone. What can I do for you?", "Dave is back at 3. Who's calling, please?"];
    expect((await answerTo("Sorry, what was that?", { act: "REPEAT" }, { ours })).said).toEqual(["Dave is back at 3. Who's calling, please?"]);
    expect((await answerTo("Sorry, what was that?", { act: "REPEAT" }, { ours: [...ours, "I'll pass\u2026"] })).said).toEqual(["I answer the phone for Dave, and I can take a message."]);
  });
});

describe("the line that Dave reads", () => {
  const answer = (who: string, what: string, more = "WRONG NUMBER: no\nURGENT: no") => `WHO: ${who}\nWHAT: ${what}\n${more}`;
  const ANNA = ["Hi, this is Anna from Oak Street Dental.", "We have to move the cleaning to Tuesday at ten.", "My number is four one five, five five five, oh one one oh."];

  test('it says who called and what they want, in the words of the brain (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    const { message, isWhole } = readMessage(answer("Anna from Oak Street Dental", "Wants to move your cleaning to Tuesday at 10, and is at 415-555-0110."), SHOWN, ANNA);
    expect(message).toMatchObject({ came: "AMessage", ending: "GotIt", isUrgent: false, line: "Anna from Oak Street Dental wants to move your cleaning to Tuesday at 10, and is at 415-555-0110." });
    expect(isWhole).toBe(true);
    expect(readMessage(answer("Anna from Oak Street Dental", "Anna, from Oak Street Dental wants to move your cleaning."), SHOWN, ANNA).message.line).toBe("Anna from Oak Street Dental wants to move your cleaning. Their number: 415-555-0110.");
    expect(readMessage(answer("Anna", "wants you to call me back."), SHOWN, ANNA).isWhole).toBe(false);
    expect(readMessage(answer("the booking assistant", "asks whether the table is still right."), SHOWN, ["Hello, I am the booking assistant, is the table still right?"]).message.line).toBe("The booking assistant asks whether the table is still right.");
    expect(readMessage("WHO: unknown\nWHAT:\nWRONG NUMBER: no\nURGENT: no", SHOWN, ["Aha."]).message.line).toBe(`${SHOWN} said: \u201cAha.\u201d`);
    expect(readMessage(answer("Anna", "Anna wants to move your cleaning."), SHOWN, ANNA).message.line).toBe("Anna wants to move your cleaning. Their number: 415-555-0110.");
  });

  test('a number or a name that nobody said is never written down as said (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    const wrongTime = readMessage(answer("Anna from Oak Street Dental", "wants to move your cleaning to Tuesday at 11."), SHOWN, ANNA);
    expect(wrongTime.message.line).toBe("Anna from Oak Street Dental said: “My number is four one five, five five five, oh one one oh.”");
    expect(wrongTime.isWhole).toBe(false);
    expect(readMessage(answer("Peter Brown", "wants to move your cleaning."), SHOWN, ANNA).message.line).toBe(`${SHOWN} wants to move your cleaning.`);
    expect(readMessage(answer("unknown", "wants to move your cleaning."), "Mom", ANNA).message.line).toBe("Mom wants to move your cleaning. Their number: 415-555-0110.");
  });

  test('a hurry marks a message as urgent, but never one that asks for a code (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    const urgent = "WRONG NUMBER: no\nURGENT: yes";
    expect(readMessage(answer("Carol", "says your father is in the hospital.", urgent), SHOWN, ["It's Carol. Dad is in the hospital."]).message.isUrgent).toBe(true);
    expect(readMessage(answer("unknown", "wants a loan back.", urgent), SHOWN, ["I want the loan back."]).message.isUrgent).toBe(false);
    const bank = readMessage(answer("unknown", "asks for the code on your phone.", urgent), SHOWN, ["It's urgent. I need the security code on the phone."]).message;
    expect(readMessage(answer("unknown", "is angry about the calls."), SHOWN, ["Never call me again."]).message.line).toBe(`${SHOWN} is angry about the calls. They said never to call them again.`);
    expect(readMessage(answer("unknown", "says you should never call them again."), SHOWN, ["Never call me again."]).message.line).toBe(`${SHOWN} says you should never call them again.`);
    expect(bank).toMatchObject({ isUrgent: false, line: `${SHOWN} asks for the code on your phone. They asked for a code, a card or the like, and got none.` });
  });

  test('silence, a wrong number, a seller and a recording say what they are (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
    const brain = { think: (_: readonly ChatMessage[], __: number, onText: (text: string) => void) => Promise.resolve(onText(answer("unknown", "wanted a pizza.", "WRONG NUMBER: yes\nURGENT: no"))) };
    const line = async (words: readonly string[], seems?: "Sells" | "IsARecording") => (await writeTheMessage(brain, DAVE, SHOWN, words.map((text) => ({ who: "Caller", text }) as const), seems)).line;
    expect(await line([])).toBe(`${SHOWN} called and hung up without a word.`);
    expect(await line(["Is this Luigi's?"])).toBe(`${SHOWN} called the wrong number.`);
    expect(await line(["We sell solar panels."], "Sells")).toBe(`${SHOWN} wanted to sell something. Bluebox said no, thank you.`);
    expect(await line(["Your package is here."], "IsARecording")).toBe("A recording said: “Your package is here.”");
    const speaksAsThem = { think: (_: readonly ChatMessage[], __: number, onText: (text: string) => void) => Promise.resolve(onText(answer("Wanda", "says your keys are at my place, and I'm home until six."))) };
    expect((await writeTheMessage(speaksAsThem, DAVE, SHOWN, [{ who: "Caller", text: "It's Wanda, I'm home until six, the keys are at my place." }])).line).toBe("Wanda says your keys are at their place, and they are home until six.");
    const broken = { think: () => Promise.reject(new Error("gone")) };
    expect((await writeTheMessage(broken, DAVE, SHOWN, [{ who: "Caller", text: "It's Sam, call me." }])).line).toBe(`${SHOWN} said: “It's Sam, call me.”`);
  });
});
