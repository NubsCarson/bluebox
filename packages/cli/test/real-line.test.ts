// spec/call/quick.md, "Story: Answer at once, and only when they are done"; spec/call/hold.md, "Story: Wait on hold and get through a menu"
import { expect, test } from "vitest";
import { ONE_MOMENT, SAY_AGAIN } from "../src/hosted-call.ts";
import { TALKERS, madeSpeech } from "./hold-sounds.ts";
import { EARS_OF_A_REAL_CALL } from "./robot-log.ts";
import { OPEN, PRIYA, ROBOT_FIRST, callTheRobot, longestWait, robotOffice, told, type RobotCall, type RobotReport, type TheirLine } from "./robot-line.ts";

const NEW_PERSON = 'spec/call/hold.md, "Story: Wait on hold and get through a menu / Every new person hears first for whom Bluebox calls, and it is not repeated while they talk"';
const SILENCE = 'spec/call/quick.md, "Story: Answer at once, and only when they are done / Nobody waits in silence for long, and on hold nothing is said"';
const HALF = 'spec/call/quick.md, "Story: Answer at once, and only when they are done / A goodbye comes only after they settled it, and then Bluebox hangs up"';
const LONG = 60_000;
const QUESTION = "What time are you open tomorrow?";
const INTO_THE_MENU = { startsAfterMs: 1800 };
const STUCK_MS = 9000;
const LONGEST_SILENCE_MS = 3300;
const HALF_OF_IT = [[0, 900], [2150, 9999]] as const;

function sensibleBrain(heard: string): string {
  if (/four/.test(heard)) return "Got it, open from nine to four. Thank you, goodbye. [END_CALL]";
  if (/nine/.test(heard)) return "Sorry, from nine to when?";
  if (/welcome|bye/i.test(heard)) return "Thank you, goodbye. [END_CALL]";
  return QUESTION;
}

const robot = (call: Partial<RobotCall>, office: Parameters<typeof robotOffice>[1] = INTO_THE_MENU) => callTheRobot({ other: (line) => robotOffice(line, office), brain: (heard) => ({ says: sensibleBrain(heard) }), ...call });
const turnOf = ({ theirs }: RobotReport, words: string) => theirs.find((one) => one.words === words) ?? { fromMs: 0, toMs: 0 };
const afterHer = (report: RobotReport) => report.ours.filter(({ fromMs }) => fromMs > turnOf(report, PRIYA).fromMs);
const timesAsked = (report: RobotReport) => afterHer(report).filter(({ words }) => words.includes(QUESTION)).length;

test.each([
  [0, 300],
  [0, STUCK_MS],
  [1000, STUCK_MS],
  [3000, 300],
  [3000, STUCK_MS],
  [5000, STUCK_MS],
])(`whoever comes after a menu and music hears the whole question in the first breath, with ears that are %i ms late and a brain that needs %i ms (${NEW_PERSON})`, async (earsMs, brainMs) => {
  const report = await robot({ earsLateMs: () => earsMs, brain: (heard) => ({ afterMs: heard.endsWith(PRIYA) ? brainMs : 300, says: sensibleBrain(heard) }) });
  const [opening] = report.ours;
  expect(opening?.words, told(report)).toBe(ROBOT_FIRST.words);
  expect(opening?.fromMs).toBeLessThan(turnOf(report, PRIYA).fromMs);
  const [first] = afterHer(report);
  expect(first, told(report)).toMatchObject({ words: ROBOT_FIRST.words, isWhole: true });
  expect((first?.fromMs ?? 0) - turnOf(report, PRIYA).toMs).toBeLessThan(earsMs === 0 ? 750 : Math.min(earsMs + 750, LONGEST_SILENCE_MS));
  expect(timesAsked(report)).toBe(1);
  expect(longestWait(report, turnOf(report, PRIYA).fromMs), told(report)).toBeLessThan(LONGEST_SILENCE_MS);
  const written = report.written.filter((line) => line.startsWith("They: ")).map((line) => line.slice(6)).join(" ");
  expect(written).toBe(`${PRIYA} ${OPEN}`);
  expect(report.written.at(-1)).toBe("We: Got it, open from nine to four. Thank you, goodbye.");
  expect(report.isHungUpByUs).toBe(true);
}, LONG);

test(`the words of a real call, at the times at which its ears gave them: the question is asked, nothing of hers is lost, and half an answer ends nothing (${NEW_PERSON}; ${HALF})`, async () => {
  const by = { name: "Joanna", made: { hertz: 205, pace: 1.42, seed: 11 } };
  const at = async (line: TheirLine, ms: number, words: string, talker: typeof by = { ...TALKERS.announcer }) => {
    await line.wait(Math.max(0, ms - line.now()));
    await line.say(words, { by: talker });
  };
  const report = await callTheRobot({
    earsTell: EARS_OF_A_REAL_CALL,
    brain: (heard) => (/9 to$/.test(heard) ? { says: "Got it, from 9. Thank you, goodbye. [END_CALL]" } : { afterMs: /Priya/.test(heard) ? STUCK_MS : 300, says: QUESTION }),
    other: async (line) => {
      await at(line, 1850, "Thank you for calling Oak Street Dental.");
      await at(line, 4000, "Please listen closely,");
      await at(line, 5100, "as our menu has changed.");
      await at(line, 6900, "For billing, press one.");
      await at(line, 8900, "For opening hours and appointments, press two.");
      await at(line, 11_700, "To hear this again, press nine.");
      await at(line, 21_300, "Please hold.");
      await at(line, 22_100, "Somebody will be with you shortly.");
      await line.music(36);
      await at(line, 59_800, "Your call is important to us. Please stay on the line.");
      await line.music(25.5);
      await at(line, 91_300, PRIYA, by);
      await at(line, 104_750, OPEN, by);
      await line.wait(6500);
    },
  });
  const [first, second, ...rest] = afterHer(report);
  expect(first, told(report)).toMatchObject({ words: ROBOT_FIRST.words, isWhole: true });
  expect(report.written).toContain("They: How can I help you?");
  expect(report.written.some((line) => line.includes("listen closely")), told(report)).toBe(false);
  expect([second, ...rest].map((one) => one?.words)).toEqual([SAY_AGAIN]);
  expect(report.isHungUpByUs).toBe(false);
}, LONG);

test(`half a sentence is asked for once, and a second half one ends the call without a third question (${HALF})`, async () => {
  const other = async (line: TheirLine) => {
    await line.say(PRIYA);
    await line.untilWeSpeak(6000);
    for (let times = 0; times < 2; times += 1) {
      await line.wait(400);
      await line.say(OPEN, { holes: HALF_OF_IT });
      await line.untilWeSpeak(6000);
    }
    await line.wait(3000);
  };
  const report = await callTheRobot({ other, brain: () => ({ says: "They open at nine. Thank you, goodbye. [END_CALL]" }) });
  const ours = report.ours.map(({ words }) => words);
  expect(ours.slice(0, 2), told(report)).toEqual([ROBOT_FIRST.words, SAY_AGAIN]);
  expect(ours.filter((words) => words === SAY_AGAIN)).toHaveLength(1);
  expect(report.written.at(-1)).toContain("goodbye");
  expect(report.isHungUpByUs).toBe(true);
}, LONG);

const inTheTalk = (rest: (line: TheirLine) => Promise<void>) => async (line: TheirLine) => {
  await line.say(PRIYA);
  await line.untilWeSpeak(6000);
  await line.wait(400);
  await rest(line);
};

test(`a question to the brain that gets stuck is asked a second time, and so is the voice (${SILENCE})`, async () => {
  const other = inTheTalk(async (line) => {
    await line.say("Who is calling, please?");
    await line.untilWeSpeak(12_000);
  });
  const slow = { brain: (_: string, asked: number) => ({ afterMs: asked === 1 ? STUCK_MS : 300, says: "I am calling for Rose." }) };
  const stuck = { brain: () => ({ says: "I am calling for Rose." }), voice: (_: string, asked: number) => (asked === 1 ? STUCK_MS : 150) };
  for (const part of [slow, stuck]) {
    const report = await callTheRobot({ other, ...part });
    expect(report.ours.map(({ words }) => words), told(report)).toEqual([ROBOT_FIRST.words, "I am calling for Rose."]);
    expect(longestWait(report)).toBeLessThan(2800);
  }
}, LONG);

test(`when the ears get stuck in the middle of a talk they hear "One moment, please." after three seconds, and then the answer to every word (${SILENCE})`, async () => {
  const asked = "Is that for a cleaning or for a new filling?";
  const other = inTheTalk(async (line) => {
    await line.say(asked);
    await line.untilWeSpeak(12_000);
    await line.untilWeSpeak(12_000);
  });
  const report = await callTheRobot({ other, earsLateMs: (atMs) => (atMs > 7000 ? 5000 : 0), brain: () => ({ says: "For a cleaning." }) });
  expect(report.ours.map(({ words }) => words), told(report)).toEqual([ROBOT_FIRST.words, ONE_MOMENT, "For a cleaning."]);
  expect(longestWait(report)).toBeLessThan(LONGEST_SILENCE_MS);
  expect(report.written).toContain(`They: ${asked}`);
}, LONG);

test(`somebody new who comes after another person gets the question too when the brain stays silent (${SILENCE})`, async () => {
  const other = async (line: TheirLine) => {
    await line.say("Oak Street Dental, this is Sam. How can I help you?");
    await line.untilWeSpeak(6000);
    await line.wait(400);
    await line.say("One moment, please.");
    await line.untilWeSpeak(6000);
    await line.music(12);
    await line.wait(600);
    await line.say(PRIYA);
    await line.untilWeSpeak(8000);
    await line.untilWeSpeak(8000);
    await line.wait(1000);
  };
  const report = await callTheRobot({ other, brain: (heard) => ({ afterMs: heard.includes("Priya") ? STUCK_MS : 300, says: "Sure, I'll wait." }) });
  const hers = afterHer(report);
  expect(hers.map(({ words }) => words).join(" "), told(report)).toBe(ROBOT_FIRST.words);
  expect((hers[1]?.fromMs ?? 0) - (hers[0]?.toMs ?? 0)).toBeLessThan(LONGEST_SILENCE_MS);
}, LONG);

test(`a singer in the hold music and a rest behind him are nobody, as long as the ears are on time (${NEW_PERSON})`, async () => {
  const other = async (line: TheirLine) => {
    await line.say("Please hold. Somebody will be with you shortly.", { by: TALKERS.announcer });
    await line.music(8);
    await line.play(madeSpeech("la la la and the river runs down to the sea", TALKERS.quietOne.made));
    await line.wait(6000);
    await line.music(4);
  };
  const report = await callTheRobot({ other });
  expect(report.ours, told(report)).toEqual([]);
  const late = await callTheRobot({ other, earsLateMs: (atMs) => (atMs > 11_000 ? 2000 : 0) });
  expect(late.ours.map(({ words }) => words), told(late)).toEqual([ROBOT_FIRST.words]);
}, LONG);
