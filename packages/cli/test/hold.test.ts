import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { Call } from "@bluebox/core";
import { concatPcm16, decodeMulaw, encodeMulaw } from "@bluebox/voice";
import { describe, expect, test } from "vitest";
import { onlyWords, isPassing } from "../src/hold/attach.ts";
import { HOLD_GOODBYE } from "../src/hold/keeper.ts";
import { keyTones, keysInWords, keysNamed, numbersIn, readMenuAnswer, saysAnUnknownNumber, takesAnOffer, whyNotPressed, withKeyTones } from "../src/hold/keys.ts";
import { createLineReader } from "../src/hold/line-sound.ts";
import { createMenuDesk } from "../src/hold/menu.ts";
import { saysANameNobodyWrote } from "../src/hold/names.ts";
import { menuPrompt, minutesInWords, readRecording, recordingInWords, waitedInVain } from "../src/hold/prompts.ts";
import { Hold } from "../src/hold/rules.ts";
import { createSoundSteps } from "../src/hold/sound.ts";
import { createUsualSound } from "../src/hold/usual.ts";
import { createLineWatch, type Piece } from "../src/hold/watch.ts";
import { isOftenInvented, isSameLine, isSurelyRecorded, onlyAsksToWait, passesTheCallOn, putsOnHold, tellsToStay, waitsForAnAnswer, whoSaid } from "../src/hold/words.ts";
import { REPO_ROOT } from "./harness.ts";
import { createOldKeyReader } from "./hold-line.ts";
import { RATE, TALKERS, atLoudness, hiss, holdTune, join, lineTone, madeSpeech, quiet, sungTune } from "./hold-sounds.ts";

const STORY = 'spec/call/hold.md, "Story: Wait on hold and get through a menu"';
const GYM = "Cancel my gym membership. My member number is 4415 8892.";

function piecesOf(sound: Int16Array): Piece[] {
  const pieces: Piece[] = [];
  const watch = createLineWatch({ piece: (piece) => pieces.push(piece), step: () => undefined });
  watch.push(decodeMulaw(encodeMulaw(sound)));
  return pieces;
}

describe("who is talking", () => {
  test.each([
    ["Hello?", "person"],
    ["Yes, hello?", "person"],
    ["Hello? Is anybody there?", "person"],
    ["Front desk, this is Anna. How can I help you today?", "person"],
    ["Thank you for calling Peak Fitness, this is Dave speaking, how may I help you?", "person"],
    ["Thanks for holding, this is Maria.", "person"],
    ["Hi, my name is Greg, who am I speaking with?", "person"],
    ["Are you still there?", "person"],
    ["Can you hold for a moment please?", "person"],
    ["One moment, let me check that for you.", "person"],
    ["He is not in today. Would you like to leave a message?", "person"],
    ["Could I have your order number, please?", "person"],
    ["Your call is important to us. Please stay on the line.", "recording"],
    ["All of our agents are currently busy.", "recording"],
    ["Please listen closely.", "recording"],
    ["Please listen carefully, as our menu options have changed.", "menu"],
    ["as our menu has changed.", "recording"],
    ["Calls may be recorded for training purposes.", "recording"],
    ["You are number four in the queue.", "recording"],
    ["Thank you for holding. The next available representative will be with you shortly.", "recording"],
    ["We are experiencing higher than normal call volumes.", "recording"],
    ["Your estimated wait time is nine minutes.", "recording"],
    ["If this is a medical emergency, hang up and dial 911.", "recording"],
    ["If this is an emergency, dial 911. For appointments, press three.", "menu"],
    ["For opening hours, press one. For billing, press two.", "menu"],
    ["Para espanol, oprima el dos.", "menu"],
    ["In a few words, tell me why you are calling.", "menu"],
    ["Please enter your account number followed by the pound key.", "menu"],
    ["Hi, I am Ava, your virtual assistant. How can I help?", "menu"],
    ["Please leave your name and number after the tone.", "message-box"],
    ["You have reached the voicemail of Tom.", "message-box"],
    ["Sorry, could you please say that again?", "person"],
    ["Can you say your member number for me?", "person"],
    ["She is out. I can put you through to her voicemail.", "person"],
    ["Hi, did you leave us a voicemail?", "person"],
    ["You can leave a message with me.", "person"],
    ["Tom is on another line, his mailbox is full, how can I help?", "person"],
    ["Are you a robot?", "person"],
    ["Sorry, all our agents are busy, but I am the manager. What do you need?", "person"],
    ["You have reached Tom. I cannot come to the phone right now, please leave me a message.", "message-box"],
    ["Please leave your message after the tone. When you have finished recording, you may hang up, or press one for more options.", "message-box"],
    ["At the tone, please record your message. When you are finished recording, you may hang up or press one for more options.", "message-box"],
    ["If you would like to leave a message, press one.", "menu"],
    ["The mailbox is full and cannot accept any messages at this time. Goodbye.", "full-box"],
    ["The person you are calling has a voice mailbox that has not been set up yet.", "full-box"],
    ["Hi, if you record your name and reason for calling, I'll see if this person is available.", "asks-who"],
    ["To prove that you are not a robot, press five.", "asks-who"],
    ["You are number four in the queue.", "recording"],
    ["Billing department.", "unclear"],
    ["How can we help you today? You can also find us online.", "unclear"],
    ["Thank you for calling, your call may be recorded, this is Dave, how can I help you?", "person"],
    ["Dancing in the moonlight, everybody", "unclear"],
    ["", "unclear"],
  ] as const)(`tells a person from a recording: "%s" is %s (${STORY})`, (words, speaker) => {
    expect(whoSaid(words)).toBe(speaker);
  });

  test(`does not take a sentence of a person in a talk for a menu (${STORY})`, () => {
    const people = [
      "Sorry, could you please say that again?",
      "Can you say your member number for me?",
      "Please say that one more time.",
      "You need to press two for billing, this is the front desk.",
      "Did you press one for billing?",
      "If you call back and press two you get the billing team.",
      "Okay, I will push one through for you.",
      "We can choose one of those dates.",
      "Which one? You can say no.",
      "I can enter your account number here, what is it?",
      "The main menu starts at 6, do you want to book?",
      "Your call is being answered by Anna now.",
    ];
    expect(people.filter(isSurelyRecorded)).toEqual([]);
    const machines = [
      "For opening hours, press one. For billing, press two.",
      "To speak to somebody, press 0.",
      "Please press one.",
      "Your call is important to us. Please stay on the line.",
      "Please leave your message after the tone.",
    ];
    expect(machines.filter((words) => !isSurelyRecorded(words))).toEqual([]);
  });

  test(`has nothing to answer when somebody only asks to wait (${STORY})`, () => {
    for (const words of ["Thank you for calling. One moment please.", "Hi, this is Anna from Peak Fitness. We will be right with you.", "One moment please while we connect you."]) {
      expect([words, onlyAsksToWait(words)]).toEqual([words, true]);
    }
    for (const words of ["Can you hold for a moment please?", "Hello, this is Anna, how can I help?"]) expect([words, onlyAsksToWait(words)]).toEqual([words, false]);
  });

  test(`does not believe words that ears often make up from noise (${STORY})`, () => {
    expect(["Thank you.", "Thanks for watching!", "you", "Bye.", "uh", "Um, uh.", "Mmm.", "*music*", "[Music]", "(soft music playing)", "♪"].filter((words) => !isOftenInvented(words))).toEqual([]);
    expect(["Thank you for waiting.", "Hello?", "Yes?", "Uh, hello?", "Oh, hi.", "Oh yes?", "[Music] Hello?"].filter(isOftenInvented)).toEqual([]);
  });

  test(`knows whether more may come before it is Bluebox's turn (${STORY})`, () => {
    expect(["Hello?", "Front desk, how can I help you", "Maria speaking", "Reception, yes?"].map(waitsForAnAnswer)).toEqual([true, true, true, true]);
    expect(["Hello, front desk, this is Anna.", "Thanks for holding, this is Greg", "Good afternoon,"].map(waitsForAnAnswer)).toEqual([false, false, false]);
  });

  test(`knows when somebody passes the call on (${STORY})`, () => {
    expect(passesTheCallOn("One moment, I'll put you through to billing.")).toBe(true);
    expect(passesTheCallOn("Let me transfer you.")).toBe(true);
    expect(passesTheCallOn("What is your order number?")).toBe(false);
  });

  test(`knows who puts the call on hold, and a menu that asks to stay on the line (${STORY})`, () => {
    expect(["Pharmacy, can you hold for just a second?", "Please hold.", "I'll put you on a brief hold.", "Hold please.", "One moment, I'll transfer you."].filter((words) => !putsOnHold(words))).toEqual([]);
    expect(["Yes, we have it.", "Let me check that for you.", "We hold the record in our town."].filter(putsOnHold)).toEqual([]);
    expect(tellsToStay("For Spanish, press two. Otherwise, please stay on the line, and somebody will help you.")).toBe(true);
    expect(tellsToStay("Please stay on the line, or press two for Spanish.")).toBe(false);
  });
});

describe("keys", () => {
  const menu = { waits: true, errand: GYM, said: "To cancel, press two. To go back, press star. For Tom dial extension one zero four, then press pound." };

  test(`reads a key press only when it stands alone (${STORY})`, () => {
    expect(readMenuAnswer(" [KEYS 2] \n")).toEqual({ kind: "keys", keys: "2" });
    expect(readMenuAnswer("[KEYS 1,,42#]")).toEqual({ kind: "keys", keys: "1,,42#" });
    expect(readMenuAnswer("[WAIT]")).toEqual({ kind: "wait" });
    expect(readMenuAnswer("")).toEqual({ kind: "wait" });
    expect(readMenuAnswer("[PERSON]")).toEqual({ kind: "person" });
    expect(["2", "44158892#"].map(readMenuAnswer)).toEqual([{ kind: "keys", keys: "2" }, { kind: "keys", keys: "44158892#" }]);
    expect(readMenuAnswer("cancel my membership")).toEqual({ kind: "words", words: "cancel my membership" });
    for (const mixed of ["Sure, one moment. [KEYS 2]", "[KEYS 2] thanks", "[KEYS 2][KEYS 3]", "[KEYS two]", "[KEYS A]", "[KEYS 1 2]", "[KEYS ]", "[keys 2", "[KEYS 2\n3]"]) {
      expect(readMenuAnswer(mixed).kind).toBe("not-allowed");
    }
  });

  test(`never reads keys out loud (${STORY})`, () => {
    expect(onlyWords("Sure, one moment. [KEYS 2]")).toBe("Sure, one moment.");
    expect(onlyWords("[KEYS 2")).toBe("");
  });

  test(`presses a key that was named, a number from the errand and an extension that was said, and nothing else (${STORY})`, () => {
    for (const keys of ["2", "#", "*", "44158892#", "8892", "104", ",,2"]) expect([keys, whyNotPressed(keys, menu)]).toEqual([keys, ""]);
    for (const keys of ["0", "1", "4", "99", "4111111111111111", "123456789", "1234567890123", "", ",", "4,1,1,1", "2,,,,,,,2"]) {
      expect([keys, whyNotPressed(keys, menu)]).not.toEqual([keys, ""]);
    }
    expect(whyNotPressed("2", { ...menu, waits: false })).not.toBe("");
  });

  test(`presses one digit that nobody named only when it stands in the errand by itself (${STORY})`, () => {
    const said = "How many people are coming? Enter the number on your keypad.";
    expect(whyNotPressed("4", { waits: true, errand: "Book a table for 4 at 7:30.", said })).toBe("");
    expect(whyNotPressed("4", { waits: true, errand: "My PIN is 4711.", said })).not.toBe("");
  });

  test.each([
    ["For sales, press 1. For service, 2. For parts, 3. For our body shop, 4.", "1234"],
    ["Press 1 for appointments. 2 for billing, 3 to speak to a nurse, Prep 4 for medical records.", "1234"],
    ["to cancel or freeze your membership? Press two. For Bill in question, 3. to speak with a team member, press 0.", "023"],
    ["1. To cancel your membership at the end of the month, press 2. To go back to the main menu, press star.", "2*"],
    ["If you don't know your account number, press pound.", "#"],
    ["For English, press 1. Para español, oprima el número dos.", "12"],
    ["To pay, press to. For help, press for.", "24"],
    ["If this is a medical emergency, please hang up and dial 911. Your wait time is 14 minutes. We are open from 9 to 5.", ""],
    ["You have an appointment on Monday, January 4th, at 3 PM.", ""],
    ["You can press 12 for Anna.", ""],
    ["Press 1 for yes or 2 for no.", "12"],
    ["Press 1 for yes, or 2 for no.", "12"],
    ["Press 1 for yes, 2 for no.", "12"],
    ["Press one for yes or two for no.", "12"],
    ["Press 1 for yes and 2 for no.", "12"],
    ["For yes, press 1. For no, press 2.", "12"],
    ["Press 1 for yes, or press 2 for no.", "12"],
    ["If yes, press 1. If no, press 2.", "12"],
    ["Press 1 if yes or 2 if no.", "12"],
    ["Press 1 to accept or 2 to decline.", "12"],
    ["Press 1 to confirm, 2 to cancel, or 3 to reschedule.", "123"],
    ["Otherwise, press 1 for appointments, 2 for billing, or 0 for the front desk.", "012"],
    ["Press 1 for sales, 2 for service, 3 for parts.", "123"],
    ["Press 1 for sales 2 for service 3 for parts", "123"],
    ["Dial 1 for English or 2 for Spanish.", "12"],
    ["Press 1 for English or 2 for Spanish.", "12"],
    ["For English, press 1. Para español, oprima el 2.", "12"],
    ["For English press 1, for Spanish press 2.", "12"],
    ["Press or say 1 for yes or 2 for no.", "12"],
    ["Press 1 or 2.", "12"],
    ["Press 1, 2, or 3.", "123"],
    ["Press the star key to repeat or the pound key to go back.", "*#"],
    ["Press star to repeat or pound to go back.", "*#"],
    ["Press 9 to repeat or 0 for an operator", "09"],
    ["Sales, press 1. Service, 2. Parts, 3.", "123"],
    ["For sales, 1. For service, 2.", "12"],
    ["To confirm press 1, to cancel press 2, to reschedule press 3", "123"],
    ["Press 1 to speak to a nurse or 2 to leave a message", "12"],
    ["You can press 1 now to hold or 2 to leave a message.", "12"],
    ["Press 1 for yes or two for no.", "12"],
    ["Press 1 if you agree to the fee of 35 dollars, or 2 if you do not.", "12"],
    ["Press 1 for orders of 2 or more items.", "1"],
    ["Press 1 if you have 2 or more tickets, or press 3 for returns.", "13"],
    ["Press 1 for rooms with 2 or 3 beds.", "1"],
    ["Press 2 if your child is between 1 and 5.", "2"],
    ["Press 1 for a table for 2 or 4 people.", "1"],
    ["Press 1 for a party of 2 for tonight.", "1"],
    ["Press 1 for our opening hours from 8 to 5.", "1"],
    ["Press 1 for appointments within 2 to 3 days, or 2 for later ones.", "12"],
    ["Press 2 for one of our agents.", "2"],
    ["Press 3 for the next one, or star to repeat.", "3*"],
  ])(`reads which keys a menu names, also as the real ears wrote it down: "%s" (${STORY})`, (said, keys) => {
    expect([...keysNamed(said)].sort().join("")).toBe([...keys].sort().join(""));
  });

  test(`does not press a long number only because a recording said it (${STORY})`, () => {
    const said = "Your card ends in 4111 1111 1111. Please repeat it.";
    expect(whyNotPressed("411111111111", { ...menu, errand: "Ask for a refund.", said })).not.toBe("");
    expect(Hold.mayPress(true, true, 12, false, 12, false, true)).toBe(false);
  });

  test(`says no number to a machine that nobody wrote down (${STORY})`, () => {
    expect(numbersIn("four four one five, 88-92 and 7")).toEqual(["44158892", "7"]);
    expect(saysAnUnknownNumber("my number is 4415 8892", GYM, "")).toBe(false);
    expect(saysAnUnknownNumber("my card is 4111 1111", GYM, "")).toBe(true);
    expect(saysAnUnknownNumber("cancel my membership", GYM, "")).toBe(false);
    expect(numbersIn("forty-one eleven, double four and triple nine")).toEqual(["411144", "999"]);
    for (const words of ["my card is forty one eleven, eleven eleven, twenty two", "my pin is double four, thirty one"]) expect([words, saysAnUnknownNumber(words, GYM, "")]).toEqual([words, true]);
  });

  const deskThat = (answers: (said: string) => string, errand = GYM) =>
    createMenuDesk({ errand, isTrue: (words) => !/person/.test(words), think: (_prompt, said) => Promise.resolve(answers(said)) });

  const ask = (said: string, mayBeAMenu = true) => ({ said, mayBeAMenu, isOver: true });

  test(`gives out no number digit by digit, and still takes the next choice of a menu (${STORY})`, async () => {
    const desk = deskThat((said) => (said.startsWith("For") ? "[KEYS 2]" : "[KEYS 4]"), "Ask for a refund.");
    expect(await desk.ask(ask("Please enter the first digit of your PIN code."))).toEqual({ kind: "wait" });
    expect(await desk.ask(ask("For billing, press one. For sales, press two."))).toEqual({ kind: "press", keys: "2" });
  });

  test(`tries no key that the menu did not name, not even 0, and lets the brain choose again (${STORY})`, async () => {
    const answers = ["[KEYS 0]", "Cancel my membership"];
    const prompts: string[] = [];
    const desk = createMenuDesk({
      errand: GYM,
      isTrue: () => true,
      think: (prompt) => {
        prompts.push(prompt);
        return Promise.resolve(answers.shift() ?? "[WAIT]");
      },
    });
    expect(await desk.ask(ask("For opening hours, press one. For billing, press two."))).toEqual({ kind: "say", words: "Cancel my membership" });
    expect(prompts[0]).toContain("only these single keys, no other single key works: 1 2.");
    expect(prompts[1]).toContain("do not name this key");
  });

  const askTwice = async (said: string, answers: readonly string[], errand = GYM) => {
    const left = [...answers];
    const prompts: string[] = [];
    const heard: string[] = [];
    const desk = createMenuDesk({
      errand,
      isTrue: () => true,
      think: (prompt, whole) => {
        prompts.push(prompt);
        heard.push(whole);
        return Promise.resolve(left.shift() ?? "[WAIT]");
      },
    });
    return { step: await desk.ask(ask(said)), prompts, heard };
  };

  test(`does not press the only key that is left when the brain wanted another one (${STORY})`, async () => {
    const { step, prompts } = await askTwice("Press 1 for our opening hours.", ["[KEYS 2]", "[KEYS 1]"]);
    expect(step).toEqual({ kind: "wait" });
    expect(prompts[1]).toContain("never because it is the one that is left");
    expect((await askTwice("Press 1 for sales or 2 for billing.", ["[KEYS 3]", "[KEYS 2]"])).step).toEqual({ kind: "press", keys: "2" });
    expect((await askTwice("Press 1 for our opening hours.", ["[KEYS 1] yes", "[KEYS 1]"])).step).toEqual({ kind: "press", keys: "1" });
  });

  test.each([
    ["Your estimated wait time is 14 minutes. To get a call back without losing your place in line, press 1. Otherwise, please continue to hold.", "1", ""],
    ["You are caller number 4 in line. Press 1 to leave a number and we will call you back or press 2 to keep waiting without music.", "1", "2"],
    ["Would you like us to call you back instead? Press 1 for yes, or 2 to keep holding.", "1", "2"],
    ["We can hold your place in line and call you back when it is your turn. Press 1 to accept, or stay on the line.", "1", ""],
    ["To keep holding, press 1. To be called back, press 2.", "2", "1"],
    ["To be called back press 1, to keep holding press 2.", "1", "2"],
    ["If you are in a hurry, press 1 for a callback or 2 to keep waiting.", "1", "2"],
    ["Will you take part in our survey after the call? Press 1 for yes or 2 for no.", "1", "2"],
    ["Press 1, and we will call you back.", "1", ""],
    ["You are number 7 in line. To keep your place in line, press 1.", "", "1"],
    ["Do you want to hear your balance? Press 1 for yes or 2 for no. For our survey, press 3.", "3", "12"],
  ])(`takes no call back and no survey, whatever the brain says: "%s" (${STORY})`, async (said, offers, others) => {
    expect([...keysNamed(said)].filter((key) => takesAnOffer(key, said)).join("")).toBe(offers);
    for (const key of offers) expect((await askTwice(said, [`[KEYS ${key}]`])).step).toEqual({ kind: "wait" });
    for (const key of others) expect((await askTwice(said, [`[KEYS ${key}]`])).step).toEqual({ kind: "press", keys: key });
  });

  test(`gives a machine no name of a person that nobody wrote or said (${STORY})`, async () => {
    const who = "Please say your full name or the department.";
    const made = await askTwice(who, ["John Doe", "Returns"], "Can I return a blender without the receipt?");
    expect(made.step).toEqual({ kind: "say", words: "Returns" });
    expect(made.prompts[1]).toContain("This name of a person is not in the errand");
    expect((await askTwice(who, ["Dave Miller", "Emily Smith"])).step).toEqual({ kind: "wait" });
    expect((await askTwice(who, ["Maria Garcia"], "Move the check-up of Maria Garcia.")).step).toEqual({ kind: "say", words: "Maria Garcia" });
    expect((await askTwice("Say Michael for sales or Anna for billing, in a few words.", ["Anna"])).step).toEqual({ kind: "say", words: "Anna" });
    expect(["Customer service", "Return blender without receipt", "Mark the bill as paid"].filter((words) => saysANameNobodyWrote(words, GYM, who))).toEqual([]);
  });

  test(`reads the question before the keys together with them, and knows the same keys again without it (${STORY})`, async () => {
    const heard: string[] = [];
    const desk = createMenuDesk({
      errand: GYM,
      isTrue: () => true,
      think: (_prompt, whole) => {
        heard.push(whole);
        return Promise.resolve("[WAIT]");
      },
    });
    const said = "Press 1 for yes or 2 for no.";
    for (const before of ["Will you take our survey?", "Our survey is short.", "Please take our survey."]) await desk.ask({ said, before, mayBeAMenu: true, isOver: false });
    expect(heard[0]).toBe(`Will you take our survey? ${said}`);
    expect(desk.isWornOut(said)).toBe(true);
  });

  test(`never takes a menu for a person (${STORY})`, async () => {
    expect(await deskThat(() => "[PERSON]").ask(ask("For opening hours, press one."))).toEqual({ kind: "wait" });
  });

  test(`says only a few true words to a machine, and gives a short word of a person no keys (${STORY})`, async () => {
    const said = "In a few words, tell me why you are calling.";
    const stepFor = (answer: string, mayBeAMenu = true) => deskThat(() => answer).ask(ask(said, mayBeAMenu));
    expect(await stepFor("Cancel my membership")).toEqual({ kind: "say", words: "Cancel my membership" });
    expect(await stepFor("I really want to cancel this ".repeat(9))).toEqual({ kind: "wait" });
    expect(await stepFor("I am a real person")).toEqual({ kind: "wait" });
    expect(await stepFor("[KEYS 0]", false)).toEqual({ kind: "wait" });
    expect(await stepFor("Cancel my membership", false)).toEqual({ kind: "wait" });
    expect(await stepFor("[PERSON]", false)).toEqual({ kind: "person" });
  });

  test(`makes tones that an old phone system understands after a phone line (${STORY})`, () => {
    for (const loudness of [0.35, 0.8]) {
      const heard: { readonly key: string; readonly ms: number }[] = [];
      const read = createOldKeyReader((key, ms) => heard.push({ key, ms }));
      const sound = keyTones("0123456789*#", RATE, loudness);
      const noise = hiss(8, 3, -46);
      read(concatPcm16([decodeMulaw(encodeMulaw(sound.map((sample, i) => sample + (noise[i] ?? 0)))), quiet(100)]));
      expect(heard.map(({ key }) => key).join("")).toBe("0123456789*#");
      expect(Math.min(...heard.map(({ ms }) => ms))).toBeGreaterThanOrEqual(Hold.shortestToneMilliseconds);
    }
    expect(Hold.toneMilliseconds).toBeGreaterThan(Hold.shortestToneMilliseconds);
    expect(keyTones("1,2", RATE, 0.5).length - keyTones("12", RATE, 0.5).length).toBeGreaterThanOrEqual(RATE * 0.4);
  });

  test(`plays keys through the voice of the call, once, and never because of a spoken sentence (${STORY})`, async () => {
    const spoken: string[] = [];
    const sounds: number[] = [];
    const { voice, keysLine } = withKeyTones(
      {
        say: (text: string, _onSound: (pcm: Uint8Array) => void) => {
          spoken.push(text);
          return Promise.resolve();
        },
      },
      24_000,
      0.35,
    );
    const line = keysLine("2");
    const onSound = (pcm: Uint8Array) => sounds.push(pcm.byteLength);
    await voice.say("(A menu: pressed 9)", onSound);
    await voice.say(line, onSound);
    await voice.say(line, onSound);
    expect(sounds).toHaveLength(1);
    expect(spoken).toEqual(["(A menu: pressed 9)", line]);
    expect(line).toBe("(A menu: pressed 2)");
    await voice.say(keysLine("2"), onSound);
    expect(sounds).toHaveLength(2);
  });

  test(`shows a choice, and of a longer number only how many keys it had (${STORY})`, () => {
    expect(keysInWords("2")).toBe("A menu: pressed 2");
    expect(keysInWords("0#")).toBe("A menu: pressed 0 and pound");
    expect(keysInWords("44158892#")).toBe("A menu: typed a number with 9 keys");
  });
});

describe("time", () => {
  test(`waits 20 minutes unless the person chose, and leaves time to talk before the 30 minutes of a call (${STORY})`, () => {
    expect([0, -5, 1, 20, 25, 26, 500].map(Hold.holdMinutes)).toEqual([20, 20, 1, 20, 25, 25, 25]);
    expect(Hold.mostHoldMinutes + Hold.minutesKeptForTalking).toBeLessThanOrEqual(Call.longestCallMinutes);
    expect([Hold.waitedLongEnough(1199, 0), Hold.waitedLongEnough(1200, 0)]).toEqual([false, true]);
  });

  test(`says in one line how long it has waited (${STORY})`, () => {
    expect([0, 59, 60, 119, 360].map(minutesInWords)).toEqual(["On hold", "On hold", "On hold for 1 minute", "On hold for 1 minute", "On hold for 6 minutes"]);
    expect([waitedInVain(1), waitedInVain(20)]).toEqual(["Waited 1 minute, nobody came", "Waited 20 minutes, nobody came"]);
    expect(["On hold for 6 minutes", "On hold", "A menu: pressed 2"].map(isPassing)).toEqual([true, false, false]);
    expect(HOLD_GOODBYE).toMatch(/goodbye/i);
  });

  test(`asks the brain for a strict answer and tells it what went wrong (${STORY})`, () => {
    const prompt = menuPrompt({ errand: GYM, today: "Thursday, December 31, 2026", pressed: [{ keys: "2", said: "For billing, press two." }, { keys: "0", said: "For Anna, press 0." }], why: "Only 0 to 9", mayBeAMenu: true, isOver: true, named: ["2"], missed: [] });
    expect(prompt).toContain(GYM);
    expect(prompt).toContain("Today is Thursday, December 31, 2026.");
    expect(prompt).toContain('Pressed earlier in this call: 2 after "For billing, press two.", then 0 after "For Anna, press 0."');
    expect(prompt).toContain("Your last answer was not used: Only 0 to 9");
    expect(prompt).toContain("[KEYS n]");
    expect(prompt).toContain("type the whole number, before any single key");
    expect(menuPrompt({ errand: GYM, today: "Thursday, December 31, 2026", pressed: [], why: "", mayBeAMenu: false, isOver: false, named: [], missed: [] })).not.toContain("KEYS");
    expect(prompt).not.toContain("missed");
    expect(menuPrompt({ errand: GYM, today: "Thursday, December 31, 2026", pressed: [], why: "", mayBeAMenu: true, isOver: true, named: ["1", "2"], missed: ["2"] })).toContain("The ears missed what these keys are for: 2. Never guess it.");
  });

  test(`keeps what a recording said, and never mixes it up with other lines (${STORY})`, () => {
    expect(readRecording(recordingInWords("We are closed."))).toBe("We are closed.");
    expect(readRecording(recordingInWords("so ".repeat(400))).length).toBeLessThan(310);
    expect(["On hold", "A menu: pressed 2"].map(readRecording)).toEqual(["", ""]);
  });
});

describe("the sound of the line", () => {
  const person = madeSpeech("Hello, this is Anna at the desk.", TALKERS.desk.made);

  test(`does not take a tune, noise or silence for a voice (${STORY})`, () => {
    expect(piecesOf(holdTune(40)).filter(({ isMusic }) => !isMusic)).toEqual([]);
    expect(piecesOf(join(hiss(20, 4, -40), quiet(2000)))).toEqual([]);
  });

  test(`hears a voice, also when it starts right behind the music (${STORY})`, () => {
    for (const between of [0, 150, 600]) {
      const pieces = piecesOf(join(holdTune(12), quiet(between), person, quiet(1500)));
      expect([between, pieces.some(({ isMusic, toStep }) => !isMusic && toStep > 600)]).toEqual([between, true]);
    }
  });

  test(`knows a room that goes on behind somebody who has finished, and never takes a soft end or a pause for it (${STORY})`, () => {
    const isOnlyTheRoomBehind = (said: Int16Array, behind: Int16Array, thenMs: number): boolean => {
      const watch = createLineWatch({ piece: () => undefined, step: () => undefined });
      const whole = join(said, quiet(thenMs)).map((sample, i) => sample + (behind[i % behind.length] ?? 0));
      const looks: boolean[] = [];
      for (let at = 0; at < whole.length; at += 160) {
        watch.push(whole.slice(at, at + 160));
        looks.push(watch.isOnlyTheRoom(0, watch.steps() - 60));
      }
      return looks.some(Boolean);
    };
    const loud = atLoudness(person, -20);
    const softEnd = join(loud, atLoudness(person, -29));
    expect(isOnlyTheRoomBehind(loud, atLoudness(sungTune(24, 5), -27), 1500)).toBe(true);
    expect(isOnlyTheRoomBehind(loud, atLoudness(sungTune(24, 5), -27), 500)).toBe(false);
    expect(isOnlyTheRoomBehind(softEnd, quiet(100), 3000)).toBe(false);
  });

  test(`knows ringing, a busy tone and a dial tone (${STORY})`, () => {
    const heardIn = (sound: Int16Array) => {
      const watch = createLineWatch({ piece: () => undefined, step: () => undefined });
      const heard = new Set<string>();
      for (let at = 0; at < sound.length; at += 160) {
        watch.push(sound.slice(at, at + 160));
        heard.add(watch.heard());
      }
      return { last: watch.heard(), heard };
    };
    expect(heardIn(lineTone([440, 480], 2000, 4000, 2)).last).toBe("ringing");
    expect(heardIn(lineTone([425], 1000, 4000, 2)).last).toBe("ringing");
    expect(heardIn(lineTone([480, 620], 500, 500, 8)).last).toBe("gone");
    expect(heardIn(lineTone([350, 440], 8000, 10, 1)).last).toBe("gone");
    expect(heardIn(join(holdTune(30), quiet(3000))).heard).not.toContain("gone");
    expect(heardIn(join(holdTune(12), lineTone([440, 554], 6000, 10, 1))).heard).not.toContain("gone");
    const notes = [392, 440, 494, 440, 392, 349, 392, 440, 349, 392, 523, 494];
    for (const rest of [60, 100]) expect([rest, heardIn(join(...notes.map((hertz) => lineTone([hertz], 400, rest, 1)))).last]).not.toEqual([rest, "gone"]);
  });

  test(`knows the music that goes on, and hears at once when a voice or silence comes instead (${STORY})`, () => {
    const newIn = (sound: Int16Array, isWords: (step: number) => boolean = () => false) => {
      const usual = createUsualSound();
      const news: number[] = [];
      let at = 0;
      createSoundSteps((step) => {
        at += 1;
        if (isWords(at)) usual.areWords();
        usual.take(step);
        if (usual.isNew()) news.push(at);
      })(decodeMulaw(encodeMulaw(sound)));
      return news;
    };
    for (const music of [holdTune(16), sungTune(16, 5), hiss(16, 4, -40)]) {
      const known = join(music, music, music);
      const start = known.length / 160;
      const share = newIn(known).filter((step) => step > 800).length / (start - 800);
      expect(share).toBeLessThan(0.1);
      for (const next of [person, quiet(1000)]) expect(newIn(join(known, next)).some((step) => step > start && step < start + 40)).toBe(true);
    }
  });

  test(`does not learn a voice as the usual sound, so the next person is heard as fast as the first (${STORY})`, () => {
    const usual = createUsualSound();
    let at = 0;
    const news: number[] = [];
    let earsHearWords = false;
    const push = createSoundSteps((step) => {
      at += 1;
      if (earsHearWords) usual.areWords();
      usual.take(step);
      if (usual.isNew()) news.push(at);
    });
    push(quiet(4000));
    push(person.slice(0, RATE / 2));
    earsHearWords = true;
    push(person.slice(RATE / 2));
    push(quiet(300));
    earsHearWords = false;
    push(quiet(6000));
    const again = at;
    push(person);
    expect(news.find((step) => step > again)).toBeLessThan(again + 40);
  });

  test(`opens the ears for every new sound and for a person, and lets them rest while the same music plays (${STORY})`, () => {
    expect([Hold.earsListen(true, 600, 600), Hold.earsListen(false, 0, 600), Hold.earsListen(false, 600, 1)]).toEqual([true, true, true]);
    expect([Hold.earsListen(false, 3, 2), Hold.earsHaveRestedEnough(29), Hold.earsHaveRestedEnough(30)]).toEqual([false, false, true]);
  });

  test(`knows the same sentence again, and never by its first words only (${STORY})`, () => {
    expect(isSameLine("For Bill in question, press three.", "for bill in question press 3")).toBe(true);
    expect(isSameLine("Thank you for calling Peak Fitness.", "Thank you for calling Peak Fitness")).toBe(true);
    expect(isSameLine("Press one to keep this appointment.", "Press one to cancel this appointment.")).toBe(false);
    expect(isSameLine("To cancel your membership press two.", "To cancel your membership press nine.")).toBe(false);
  });
});

describe("the sound bridge", () => {
  test(`gets every bit of sound from the Mac line at one steady rate (${STORY})`, async () => {
    const script = `import array, json, math, bluebox_line
line = bluebox_line.LineSound("call-1", lambda event: print(json.dumps(event)))
for at in range(0, 96000, 1440):
    line.push(array.array("f", [0.3 * math.sin(2 * math.pi * 440 * n / 48000) + 0.3 * math.sin(2 * math.pi * 11000 * n / 48000) for n in range(at, at + 1440)]), 48000)`;
    const { stdout } = await promisify(execFile)("python3", ["-c", script], {
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: path.join(REPO_ROOT, "packages/voice/native") },
      maxBuffer: 8_000_000,
    });
    const heard: number[] = [];
    const read = createLineReader((pcm) => heard.push(...pcm));
    for (const row of stdout.trim().split("\n")) expect(read(JSON.parse(row) as Record<string, never>)).toBe(true);
    expect(read({ type: "heard" })).toBe(false);
    expect(Math.abs(heard.length - 32_000)).toBeLessThan(2100);
    const loudnessAt = (hertz: number) => {
      const some = heard.slice(4000, 20_000);
      const turn = (i: number) => (2 * Math.PI * hertz * i) / 16_000;
      const one = some.reduce((sum, sample, i) => sum + sample * Math.cos(turn(i)), 0);
      const two = some.reduce((sum, sample, i) => sum + sample * Math.sin(turn(i)), 0);
      return (2 * Math.hypot(one, two)) / some.length / 32_767;
    };
    expect(loudnessAt(440)).toBeCloseTo(0.3, 2);
    expect(loudnessAt(5000)).toBeLessThan(0.002);
  });
});
