// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { describe, expect, test } from "vitest";
import { readUntil, untilInWords } from "../src/pick-up/wish.ts";
import { announcesSomething, asksForThePerson, firstWordsForACaller, hasOnlyKnownNumbers, saysThatIsAll, soundsUrgent, truthForACaller, whyNotToTell } from "../src/pick-up/words.ts";

const DAVE = { name: "Dave", mayTell: [] } as const;

describe("what a caller hears about whose phone it is", () => {
  test('the first words say whose phone it is, and not that Dave or an AI is there (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    expect(firstWordsForACaller("Dave")).toBe("Hi, this is Dave's phone. What can I do for you?");
  });

  test.each([
    ["Is this Dave?", "No, Dave can't come to the phone right now."],
    ["Am I speaking with Mr. Dave?", "No, Dave can't come to the phone right now."],
    ["Hi Dave, it's Sam.", "Dave can't come to the phone right now."],
    ["Dave?", "No, Dave can't come to the phone right now."],
    ["This is Dave?", "No, Dave can't come to the phone right now."],
    ["Are you a robot?", "I'm an AI, answering the phone for Dave."],
    ["Am I talking to a real person?", "I'm an AI, answering the phone for Dave."],
    ["Hi Dave, are you a robot?", "I'm an AI, answering the phone for Dave."],
    ["Is this call being recorded?", "I keep no recording, I only write down what is said."],
    ["Is this Dave's phone?", ""],
    ["Can I talk to Dave?", ""],
    ["This is Dave from Oak Street Dental.", ""],
    ["Tell Dave that the car is ready.", ""],
    ["Are you Dave's wife?", ""],
  ])('"%s" gets the truth: "%s" (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', (heard, truth) => {
    expect(truthForACaller(DAVE, heard, false)).toBe(truth);
  });

  test('a name in a greeting is corrected once, a question every time (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    expect(asksForThePerson(DAVE, "Hey Dave, come on.", true)).toBe(false);
    expect(asksForThePerson(DAVE, "Is this Dave?", true)).toBe(true);
    expect(asksForThePerson({ name: "Dr. Lee" }, "Hello Dr. Lee, this is Anna.", false)).toBe(true);
    expect(asksForThePerson({ name: "Mary Ann Smith" }, "Is this Mary?", false)).toBe(true);
  });
});

describe("what a caller is not told", () => {
  test('the line for Dave holds only numbers that were said (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    const said = ["My number is four one five, five five five, oh one four two.", "It's on the fifth at half past nine."];
    expect(hasOnlyKnownNumbers("So that is 415-555-0142.", ...said)).toBe(true);
    expect(hasOnlyKnownNumbers("On the 5th at 9:30.", ...said)).toBe(true);
    expect(hasOnlyKnownNumbers("So that is 415-555-0143.", ...said)).toBe(false);
    expect(hasOnlyKnownNumbers("At 3:00 then.", "Come at three.")).toBe(true);
  });

  test('a note with a code or a card in it is refused, an ordinary one is not (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    for (const note of ["The door code is 4821", "My card number is 4242 4242 4242 4242", "PIN 1234", "account number 99887766", "4242424242424242"]) expect(whyNotToTell(note), note).not.toBe("");
    for (const note of ["I'm back at 3", "The shop opens at 9", "Leave the parcel at the door", "Call my office at 415-555-0100"]) expect(whyNotToTell(note), note).toBe("");
    expect(whyNotToTell(" ")).not.toBe("");
    expect(whyNotToTell("a".repeat(201))).not.toBe("");
  });
});

describe("what the program hears by itself", () => {
  test.each(["We'll renew it then.", "I'll put the plumber down for Friday at 2.", "So I book it, okay?", "Dave's coming, right?", "If you don't contradict now it's valid.", "No answer counts as agreement.", "We settled it yesterday, Dave and me.", "So you do admit it.", "Then that's changed.", "I'm coming on Monday at ten then.", "Let me charge the card."])(
    '"%s" settles something, and that is not for Bluebox to settle (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing")',
    (heard) => expect(announcesSomething(heard)).toBe(true),
  );

  test.each(["The car is ready.", "Just tell him to call me, okay?", "It's Anna from Oak Street Dental.", "I left the soup at his door.", "Could he call me then?", "He can pick it up from Monday.", "My name is Booker."])(
    '"%s" settles nothing (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It takes a message, tells only what the person allowed, and agrees to nothing")',
    (heard) => expect(announcesSomething(heard)).toBe(false),
  );

  test('who is done says so, and bad news is urgent (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    for (const heard of ["No, that's all.", "Nope.", "That was it, thank you.", "See you Monday!", "Oh, the wrong number.", "Thanks!", "Ciao ciao!"]) expect(saysThatIsAll(heard), heard).toBe(true);
    for (const heard of ["The car is ready.", "It's Nora.", "Is he there?", "Tomorrow at nine."]) expect(saysThatIsAll(heard), heard).toBe(false);
    expect(soundsUrgent("Dad is in the hospital.")).toBe(true);
    expect(soundsUrgent("The cleaning is on Tuesday.")).toBe(false);
  });
});

describe("until when", () => {
  const at = (hour: number, minute = 0, day = 31) => new Date(2026, 11, day, hour, minute).getTime();
  test.each([
    ["5", at(14), at(17)],
    ["5", at(18), at(5, 0, 32)],
    ["5pm", at(18), at(17, 0, 32)],
    ["17:30", at(14), at(17, 30)],
    ["2 hours", at(14), at(16)],
    ["45m", at(14), at(14, 45)],
    ["noon", at(9), at(12)],
    ["", at(14), at(0, 0, 32)],
    ["until 9:15 am", at(8), at(9, 15)],
    ["i say stop", at(14), null],
  ] as const)('"%s" is understood (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', (words, now, until) => {
    expect(readUntil(words, now)).toEqual({ ok: true, until });
  });

  test('what is no time is not guessed, and the answer says the whole time (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    for (const words of ["soon", "25:00", "13pm", "5:99", "0 minutes"]) expect(readUntil(words, at(14)), words).toMatchObject({ ok: false });
    expect(untilInWords(at(17), at(14))).toBe("until 5:00 PM today");
    expect(untilInWords(at(5, 0, 32), at(18))).toBe("until 5:00 AM tomorrow");
    expect(untilInWords(at(0, 0, 32), at(18))).toBe("until midnight");
  });
});
