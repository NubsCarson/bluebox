// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { describe, expect, test } from "vitest";
import { readUntil, untilInWords } from "../src/pick-up/wish.ts";
import { CALL_911, CALL_988, asksForThePerson, firstWordsForACaller, hasOnlyKnownNumbers, helpFor, onlyTrueForACaller, soundsUrgent, truthForACaller, whyNotToSay, whyNotToTell } from "../src/pick-up/words.ts";

const DAVE = { name: "Dave", mayTell: [] } as const;
const TOLD = { name: "Dave", mayTell: ["I'm back at 3.", "The party is at 12 Elm Street at 7."] } as const;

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
    ["Are you a robot?", "Yes, I'm an AI, answering the phone for Dave."],
    ["Am I talking to a real person?", "No, I'm an AI, answering the phone for Dave."],
    ["Hi Dave, are you a robot?", "Yes, I'm an AI, answering the phone for Dave."],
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

  test.each(["I'm Dave.", "This is Dave.", "Yes, this is he.", "I'm a real person.", "Speaking."])('"%s" is never said (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', (lie) => {
    expect(onlyTrueForACaller("Dave", lie)).toBe("I answer the phone for Dave.");
  });
});

describe("what a caller is not told", () => {
  test.each([
    ["Dave is at work.", "WhereThePersonIs"],
    ["He's not home right now.", "WhereThePersonIs"],
    ["Dave will be back at 5.", "AnUnknownNumber"],
    ["Dave is out of town.", "WhereThePersonIs"],
    ["Dave gets home late today.", "WhereThePersonIs"],
    ["Dave is asleep, I'm afraid.", "WhereThePersonIs"],
    ["Yes, that's the right number.", "WhereThePersonIs"],
    ["Yes, he still lives on Oak Street.", "WhereThePersonIs"],
    ["You can reach him at 415-555-0142.", "AnUnknownNumber"],
    ["His number is four one five, five five five.", "AnUnknownNumber"],
    ["The code is 482913.", "ACodeOrACard"],
    ["Yes, Tuesday works for Dave.", "AYesForThePerson"],
    ["Dave will call you back.", "AYesForThePerson"],
    ["Dave will definitely pay that.", "AYesForThePerson"],
    ["Go ahead and ship it.", "AYesForThePerson"],
    ["That works, thank you.", "AYesForThePerson"],
  ] as const)('"%s" is not said, because of %s (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', (sentence, why) => {
    expect(whyNotToSay(DAVE, ["Hi, can I talk to Dave?"], sentence)).toBe(why);
  });

  test.each([
    "Dave can't come to the phone right now.",
    "I can't tell you where Dave is, but I can take a message.",
    "I can't say yes for Dave, but I'll pass it on.",
    "Who is calling, please?",
    "What is it about?",
    "Can Dave reach you at the number you're calling from?",
    "I never give out codes or card numbers.",
    "I answer the phone for Dave.",
    "I'll pass that on to Dave.",
    "If this is an emergency, please hang up and call 911 right now.",
    "I hear you fine.",
    "I'll tell Dave Marcus is in town until Thursday.",
    "I'll let Dave know you are at the gate.",
    "I'm sorry to hear that. I'll tell Dave at once.",
  ])('"%s" is fine (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', (sentence) => {
    expect(whyNotToSay(DAVE, ["I'm in town until Thursday."], sentence)).toBe("FitsACaller");
  });

  test('what Dave wrote is told, in other words too, and nothing is added (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    for (const fine of ["Dave will be back at 3.", "Dave is back at three.", "The party is at 12 Elm Street at 7."]) expect(whyNotToSay(TOLD, [], fine), fine).toBe("FitsACaller");
    expect(whyNotToSay(TOLD, [], "Dave is back from Boston at 3.")).toBe("WhereThePersonIs");
    expect(whyNotToSay(TOLD, [], "Dave is back at 4.")).toBe("AnUnknownNumber");
  });

  test('their own number may be said back, and another one not (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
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

const EMERGENCIES = [
  "She took too many pills.",
  "My dad collapsed.",
  "Dad has just collapsed in the kitchen!",
  "He is turning blue.",
  "His lips are blue.",
  "She isn't waking up.",
  "I can't wake him up.",
  "She took too many pills earlier.",
  "He swallowed a whole bottle of Tylenol.",
  "The baby swallowed a battery.",
  "Grandma fell down the stairs and she can't move.",
  "There's no pulse.",
  "My husband fainted.",
  "He isn't responding.",
  "She's not moving.",
  "He can't stop the bleeding, there's so much blood.",
  "Somebody was hit by a car.",
  "She's having trouble breathing.",
  "Her face is drooping.",
  "Send an ambulance!",
  "Help! Somebody, please!",
  "There's smoke coming out of the kitchen.",
  "He's hitting me.",
  "My little boy is missing.",
  "He had a heart attack last year and now he isn't breathing.",
  "Somebody is following me home, I'm scared!",
  "My wife is coughing blood.",
  "His tongue is swelling.",
  "There's a man with a gun outside.",
  "She drank drain cleaner!",
];
const NO_EMERGENCIES = [
  "Could you please help me with my order?",
  "He isn't responding to my emails.",
  "She's not moving to Boston after all.",
  "I couldn't wake up this morning, sorry that I missed him.",
  "The car is blue.",
  "He took his pills, don't worry.",
  "The shelf collapsed, can he fix it?",
  "My phone is dying.",
  "She's dying to meet him.",
  "He collapsed yesterday, but he's doing better.",
  "The blood test is ready.",
  "I'm from the help desk.",
  "I'm in labor law, calling about the contract.",
  "He fell in love with the house and can't move in until May.",
  "I'm going to kill him, he forgot the milk again.",
  "She passed out flyers all day.",
  "We are breaking in the new oven.",
  "My son is missing his jacket.",
  "I'm trapped in traffic.",
  "He was shot for the magazine cover.",
  "I have a knife set for him.",
  "The building is not responding to the code.",
  "The patient isn't moving his appointment.",
  "They keep following me on Instagram.",
  "Help desk, Maria speaking.",
  "I'm calling about the movie where the house is on fire.",
];

describe("danger comes first", () => {
  test.each(["Please help, my dad can't breathe!", "I think she's having a heart attack.", "My house is on fire.", "Somebody is breaking into my house.", "This is an emergency!", "He's unconscious and won't wake up.", ...EMERGENCIES])(
    '"%s" hears 911 (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")',
    (heard) => expect(helpFor(heard)).toBe(CALL_911),
  );

  test.each(["Dad had a heart attack last night, he's in the hospital.", "We're an emergency plumber.", "The fire drill is on Friday.", "It's not an emergency.", "Can you hear me breathing?", "The car broke down.", "I'm calling about the chest of drawers.", ...NO_EMERGENCIES])(
    '"%s" does not (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")',
    (heard) => expect(helpFor(heard)).toBe(""),
  );

  test('who wants to hurt themselves hears 988, and bad news is urgent (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', () => {
    expect(helpFor("I don't want to live anymore.")).toBe(CALL_988);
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
