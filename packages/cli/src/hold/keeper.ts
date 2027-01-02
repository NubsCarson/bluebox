// spec/call/hold.md, "Story: Wait on hold and get through a menu"
import { concatPcm16 } from "@bluebox/voice";
import { isRefusal } from "../hosted.ts";
import { isOnlyAMhm } from "../live-words.ts";
import { createBehindUs } from "./behind-us.ts";
import type { Hear, Listen, Turn } from "./ears.ts";
import { createLastWords } from "./last-words.ts";
import { createListener } from "./listener.ts";
import { createMenuDesk, type MenuStep } from "./menu.ts";
import { createKeypad } from "./pressing.ts";
import { minutesInWords, waitedInVain } from "./prompts.ts";
import { Hold } from "./rules.ts";
import { createSecondListen, type HeardMenu } from "./second-listen.ts";
import { LINE_RATE, MS_A_STEP } from "./sound.ts";
import type { Heard } from "./watch.ts";
import { asksToWait, hasWords, isOftenInvented, isOnlyAHello, isPlainlyNotFinished, isSameLine, isShort, isSurelyRecorded, namesABeep, offersHelp, onlyAsksToWait, passesTheCallOn, tellsToStay, waitsForAnAnswer, whoSaid, type Speaker } from "./words.ts";

export const HOLD_GOODBYE = "I have waited for a while now, so I have to hang up. I will try again another time. Thank you, and goodbye.";
export const MESSAGE_GOODBYE = "That was all. Thank you, and goodbye.";
export const MESSAGE_LEFT_OUTCOME = "Left a message, nobody picked up";
export const LINE_DEAD_OUTCOME = "The line went dead, nobody came";
export const MENU_ENDED_OUTCOME = "The phone menu ended the call, nobody came";
export const BOX_IS_FULL_OUTCOME = "The mailbox takes no message, nobody picked up";

export const SOMEBODY_IS_THERE = "Somebody is there";
const EARS_ARE_AWAY = "The live ears went away. Bluebox cuts out each voice itself now and tries them again in a moment.";
const OPEN_AFTER_A_SOUND_MS = 4000;
const OPEN_AT_LAST_MS = 10_000;
const SURELY_MUSIC_MS = 4000;
const FIRST_WORDS_ARE_OVER_MS = 650;
const MORE_MAY_COME_MS = 1100;
const THE_LAST_WORD_MAY_COME_MS = 1600;
const UNCLEAR_WAITS_MS = 900;
const HELLO_AT_THE_START_MS = 1300;
const ASK_ABOUT_A_MENU_MS = 1200;
const THEY_ARE_DONE_MS = 550;
const RINGS_SURELY_MS = 2500;
const TIMES_NOBODY_SAYS_IT = 3;
const MOST_WORDS_PEOPLE_REPEAT = 3;
const MOST_LINES_COMPARED = 60;
const STILL_THERE_MS = 1600;
const NO_BEEP_COMES_MS = 4000;
const STEPS_BEFORE_THE_WORDS_CAME = 40;
const STEPS_OF_ONE_RECORDING = 75;
const STEPS_UNTIL_A_MENU_IS_OVER = Math.round(Hold.nothingMoreMillis / MS_A_STEP);
const AFTER_THE_BEEP_MS = 400;
const STEPS_UNTIL_A_BEEP = 250;
const BEHIND_A_LONE_BEEP_MS = 700;
const ROOM_IS_SOFTER = 3;
const MUSIC_BEHIND_US_MS = 1000;
const LONGEST_BEEP_MS = 4500;
const MACHINE_IS_READY_MS = 900;
const BOX_IS_FULL_MS = 2500;
const THEY_MAY_HOLD_NOW_MS = 2000;
const SHORT_WORDS_WAIT_MS = 3000;
const SOMEBODY_JUST_PICKED_UP_MS = 1500;
const PICKED_UP_WITHIN_MS = 8000;
const MOST_WORDS_OF_NO_MENU = 7;
const PASSED_ON_AFTER_QUIET_MS = 4000;
const MESSAGE_IS_LEFT_MS = 1500;
const MUSIC_TAKES_OVER_MS = 1500;
const LONG_AFTER_A_VOICE_MS = 10_000;
const DEAD_FOR_MS = 2000;
const GRACE_MS = 15_000;
const SOMEBODY_MAY_COME_NOW_MS = 3000;
const FIND_OUT_WHO_MS = 1500;
const NO_SOUND_MS = 200;
const BEFORE_THE_PICK_UP_MS = 1000;
const MISSED_BEFORE_TROUBLE = 3;
const MOST_LETTERS_OF_A_MENU = 1500;

export interface HoldHost {
  readonly now: () => number;
  readonly errand: string;
  readonly holdMinutes: number;
  readonly openAfterMs: number;
  readonly rate: 8000 | 16_000;
  readonly isOnTheMac?: boolean;
  readonly isTrue: (words: string) => boolean;
  readonly listen?: Listen;
  readonly isOnItsWay?: () => boolean;
  readonly hear: Hear;
  readonly think: (prompt: string, said: string) => Promise<string>;
  readonly greet: (heard: string) => void;
  readonly greetUnheard?: (() => void) | undefined;
  readonly introduce: (machineSaid: string) => void;
  readonly answer: (heard: string) => void;
  readonly theyStopped: () => void;
  readonly theyTalkedOverUs?: ((words: string) => void) | undefined;
  readonly isOurEcho?: ((words: string) => boolean) | undefined;
  readonly heardNothing: () => void;
  readonly say: (words: string) => void;
  readonly sayGoodbye: (words: string) => void;
  readonly press: (keys: string) => Promise<Hold.KeysWent>;
  readonly show: (line: string) => void;
  readonly recorded: (words: string) => void;
  readonly finish: (outcome: string, goodbye: string) => void;
  readonly trouble: (cause: unknown) => void;
  readonly log: (text: string) => void;
}

export interface HoldTally {
  readonly heardSeconds: number;
  readonly asks: number;
  readonly waitedSeconds: number;
}

export interface HoldKeeper {
  readonly pickedUp: () => void;
  readonly sound: (pcm: Int16Array) => void;
  readonly speaking: (isSpeaking: boolean) => void;
  readonly tick: () => void;
  readonly personIsThere: () => boolean;
  readonly earsAreLate: () => boolean;
  readonly mayTalk: () => boolean;
  readonly isOld: (words: string | undefined) => boolean;
  readonly line: () => Hold.OnTheLine;
  readonly tally: () => HoldTally;
  readonly close: () => void;
}

interface Heeded extends HeardMenu {
  readonly by: "nobody" | Exclude<Speaker, "recording">;
  readonly before: string;
}

interface Decided {
  readonly asked: Heeded;
  readonly isOver: boolean;
  readonly step: MenuStep;
}

const MOST_RECORDINGS_NOTED = 12;
const NOTHING: Heeded = { words: "", by: "nobody", turns: [], before: "" };

function createLineRate(rate: number): (pcm: Int16Array) => Int16Array {
  let last = 0;
  return (pcm) => {
    if (rate === LINE_RATE) return pcm;
    const before = last;
    last = pcm.at(-1) ?? 0;
    return Int16Array.from({ length: Math.floor(pcm.length / 2) }, (_, i) => {
      const middle = pcm[i * 2] ?? 0;
      return Math.round(((pcm[i * 2 - 1] ?? before) + 2 * middle + (pcm[i * 2 + 1] ?? middle)) / 4);
    });
  };
}

function createStay(host: HoldHost) {
  let clock = 0;
  let waitedMs = 0;
  let since: number | undefined;
  let person = false;
  let talkedBefore = false;
  let wasOnHold = false;
  let wasPassedOn = false;
  let willPassOn = false;
  let lastVoiceMs = 0;
  let ringsSince: number | undefined;
  let lastRangAt = Number.NEGATIVE_INFINITY;
  let shown = "";

  const show = (line: string) => {
    if (line === shown) return;
    shown = line;
    host.show(line);
  };

  return {
    show,
    start: (now: number) => {
      clock = now;
      lastVoiceMs = now;
    },
    moveTo: (now: number) => {
      if (!person) waitedMs += now - clock;
      clock = now;
    },
    now: () => clock,
    waitedMs: () => waitedMs,
    waitedSeconds: () => Math.floor(waitedMs / 1000),
    personIsThere: () => person,
    talkedBefore: () => talkedBefore,
    isOnHold: () => since !== undefined,
    voiceCame: () => {
      lastVoiceMs = clock;
    },
    opened: () => {
      talkedBefore = true;
      since = undefined;
      wasOnHold = false;
      wasPassedOn = false;
    },
    hold: () => {
      if (person) since = clock;
      since ??= clock;
      person = false;
      wasOnHold = true;
      wasPassedOn ||= willPassOn;
      willPassOn = false;
    },
    pressed: () => {
      wasOnHold = true;
    },
    heardThem: (words: string) => {
      lastVoiceMs = clock;
      willPassOn = passesTheCallOn(words);
    },
    wasPassedOn: () => wasPassedOn,
    lastRangAt: () => lastRangAt,
    noteQuiet: (quietMs: number) => {
      if (willPassOn && quietMs >= PASSED_ON_AFTER_QUIET_MS) {
        wasPassedOn = true;
        willPassOn = false;
      }
    },
    personCame: (words: string, line: string) => {
      const quietSeconds = Math.floor((clock - lastVoiceMs) / 1000);
      const isNew = Hold.isSomebodyNew(talkedBefore, wasOnHold, wasPassedOn, quietSeconds);
      person = true;
      talkedBefore = true;
      wasOnHold = false;
      wasPassedOn = false;
      willPassOn = passesTheCallOn(words);
      since = undefined;
      lastVoiceMs = clock;
      if (shown !== "" || line !== SOMEBODY_IS_THERE) show(line);
      if (isNew) host.greet(words);
      else host.answer(words);
    },
    showTheWait: (heard: Heard) => {
      ringsSince = heard === "ringing" ? (ringsSince ?? clock) : undefined;
      if (heard === "ringing") lastRangAt = clock;
      if (person || since === undefined || heard === "voice") return;
      if (ringsSince !== undefined && clock - ringsSince >= RINGS_SURELY_MS) show("It rings");
      else if (ringsSince !== undefined) return;
      else if (heard === "music" || shown.startsWith("On hold") || clock - lastVoiceMs > LONG_AFTER_A_VOICE_MS) {
        show(minutesInWords(Math.floor((clock - since) / 1000)));
      }
    },
  };
}

function createNotes(recorded: HoldHost["recorded"]) {
  const noted = new Set<string>();
  let saidBefore: readonly string[] = [];
  return {
    noteTheRecording: (words: string) => {
      if (words === "" || noted.has(words) || noted.size >= MOST_RECORDINGS_NOTED) return;
      noted.add(words);
      recorded(words);
    },
    comesAgainAndAgain: (words: string): boolean => {
      if (isShort(words, MOST_WORDS_PEOPLE_REPEAT)) return false;
      saidBefore = [...saidBefore, words].slice(-MOST_LINES_COMPARED);
      return saidBefore.filter((line) => isSameLine(line, words)).length >= TIMES_NOBODY_SAYS_IT;
    },
  };
}

function whoTalks(words: string, whole: string, wasSaidBefore: boolean): Speaker {
  const by = whoSaid(whole);
  return (by === "person" || by === "unclear") && (wasSaidBefore || onlyAsksToWait(words)) ? "recording" : by;
}

function whatComesBehind(menu: Heeded, turn: Turn, rangAtStep: number): "the menu" | "somebody" | "somebody after a ring" {
  const last = menu.turns.at(-1);
  if (menu.by !== "menu" || last === undefined) return "the menu";
  const by = whoSaid(turn.words);
  const hasRung = rangAtStep > last.toStep;
  if (!hasRung && (by === "menu" || by === "recording")) return "the menu";
  if (!Hold.isBehindTheMenu(hasRung, by === "person", tellsToStay(last.words), (turn.fromStep - last.toStep) * MS_A_STEP)) return "the menu";
  return hasRung ? "somebody after a ring" : "somebody";
}

function createLastRecording() {
  let words = "";
  let untilStep = -STEPS_UNTIL_A_MENU_IS_OVER;
  const before = (fromStep: number) => (fromStep - untilStep < STEPS_UNTIL_A_MENU_IS_OVER ? words : "");
  return {
    before,
    was: ({ words: said, turns }: Heeded) => {
      words = `${before(turns[0]?.fromStep ?? Number.POSITIVE_INFINITY)} ${said}`.trim().slice(-MOST_LETTERS_OF_A_MENU);
      untilStep = turns.at(-1)?.toStep ?? untilStep;
    },
  };
}

function quietUntilTheAnswer(words: string, isTheStart: boolean): number {
  if (asksToWait(words)) return THEY_MAY_HOLD_NOW_MS;
  if (isPlainlyNotFinished(words)) return offersHelp(words) ? FIRST_WORDS_ARE_OVER_MS : THE_LAST_WORD_MAY_COME_MS;
  if (isTheStart && isOnlyAHello(words)) return HELLO_AT_THE_START_MS;
  return waitsForAnAnswer(words) ? FIRST_WORDS_ARE_OVER_MS : MORE_MAY_COME_MS;
}

function createRoom({ watch, isSofterThanThem }: ReturnType<typeof createListener>) {
  let isTheirs = false;
  let wereOnlyPeople = true;
  const isTheirMusic = (music: number) => isSofterThanThem(music, isTheirs ? ROOM_IS_SOFTER : undefined);
  return {
    isTheirMusic,
    machineCame: () => {
      wereOnlyPeople = false;
    },
    theySaid: (words: string, isTheFirst: boolean) => {
      if (isTheFirst) isTheirs = wereOnlyPeople && waitsForAnAnswer(words) && watch.heard() === "music";
      isTheirs &&= !asksToWait(words);
    },
    leave: () => {
      isTheirs = false;
    },
    heardNow: (): Heard => {
      const music = watch.musicLoudness();
      return isTheirs && music !== undefined && isTheirMusic(music) && watch.heard() === "music" ? "quiet" : watch.heard();
    },
  };
}

function createBoxWatch({ watch }: ReturnType<typeof createListener>) {
  let mayBeABox: Turn | undefined;
  return {
    mayBe: (turn: Turn | undefined) => {
      mayBeABox = turn;
    },
    behindALoneBeep: (): Turn | undefined => {
      if (mayBeABox === undefined || watch.heard() === "ringing" || watch.quietMs() < BEHIND_A_LONE_BEEP_MS) return undefined;
      const { fromStep, toStep } = mayBeABox;
      const beepedAt = watch.beepedAtStep();
      return beepedAt > fromStep && beepedAt - toStep < STEPS_UNTIL_A_BEEP ? mayBeABox : undefined;
    },
  };
}

function createAnswers(host: HoldHost, stay: ReturnType<typeof createStay>, room: ReturnType<typeof createRoom>, personCame: (words: string) => void) {
  let notAnswered = "";
  let mayBeOnHoldNow = "";

  const answerThem = (words: string) => {
    if (stay.wasPassedOn()) {
      personCame(words);
      return;
    }
    stay.heardThem(words);
    room.theySaid(words, false);
    const whole = `${mayBeOnHoldNow} ${words}`.trim();
    mayBeOnHoldNow = asksToWait(words) ? whole : "";
    if (mayBeOnHoldNow === "") host.answer(whole);
    else host.heardNothing();
  };

  return {
    theySaid: (words: string) => {
      if (notAnswered === "") host.theyStopped();
      notAnswered = `${notAnswered} ${words}`.trim();
    },
    forget: () => {
      if (notAnswered !== "") host.heardNothing();
      notAnswered = "";
      mayBeOnHoldNow = "";
    },
    goOn: (quiet: number) => {
      if (notAnswered !== "") {
        if (quiet < THEY_ARE_DONE_MS) return;
        const whole = notAnswered;
        notAnswered = "";
        answerThem(whole);
        return;
      }
      if (mayBeOnHoldNow === "" || quiet < STILL_THERE_MS) return;
      const waiting = mayBeOnHoldNow;
      mayBeOnHoldNow = "";
      host.answer(waiting);
    },
  };
}

function isTheirTurnOver({ words, by }: Heeded, beepedAfterSteps: number, quiet: number, atLastMs: number): boolean {
  const hasBeeped = (namesABeep(words) || by === "message-box") && beepedAfterSteps > -STEPS_BEFORE_THE_WORDS_CAME;
  return quiet >= (hasBeeped ? AFTER_THE_BEEP_MS : atLastMs);
}

function createQuestions(host: HoldHost, waitedSeconds: () => number) {
  const desk = createMenuDesk(host);
  let isAsking = false;
  let unclearAsks = 0;
  return {
    asks: desk.asks,
    neverAgain: desk.neverAgain,
    wasPressed: desk.wasPressed,
    isAsking: () => isAsking,
    areUsedUp: ({ words, by }: Heeded): boolean => desk.isWornOut(words) || (by === "unclear" && !Hold.mayAskTheBrain(unclearAsks, waitedSeconds())),
    ask: async ({ words, by, before }: Heeded, isOver: boolean): Promise<MenuStep> => {
      if (by === "unclear") unclearAsks += 1;
      isAsking = true;
      try {
        return await desk.ask({ said: words, before: by === "menu" ? before : "", isOver, mayBeAMenu: by === "menu" || !isShort(words, MOST_WORDS_OF_NO_MENU) });
      } finally {
        isAsking = false;
      }
    },
  };
}

function createTalk(host: HoldHost, stay: ReturnType<typeof createStay>, mayAct: () => boolean) {
  const questions = createQuestions(host, stay.waitedSeconds);
  const { noteTheRecording, comesAgainAndAgain } = createNotes(host.recorded);
  let heeded = NOTHING;
  let decided: Decided | undefined;
  let hasBegunAgain = false;
  let missed = 0;
  let hasHeardAnybody = false;
  let leavesAMessage = false;
  let boxIsFull = false;
  let heededAtStep = 0;
  let heededSince = 0;
  let recordedUntilStep = -STEPS_OF_ONE_RECORDING;
  let hasHadMusic = false;
  let goesOnFromARecording = false;

  const noteTrouble = (cause: unknown) => {
    missed += 1;
    if (stay.personIsThere() || isRefusal(cause) || missed >= MISSED_BEFORE_TROUBLE) host.trouble(cause);
  };

  const listener = createListener({
    ...host,
    personIsThere: stay.personIsThere,
    onTurn: (turn) => takeTurn(turn),
    onTrouble: noteTrouble,
    onGone: () => host.log(EARS_ARE_AWAY),
  });
  const { watch, ears, isAnybodyTalking, quietMs } = listener;
  const keypad = createKeypad({ press: host.press, trouble: host.trouble, show: stay.show, now: stay.now, steps: watch.steps });
  const lastWords = createLastWords(listener);
  const secondListen = createSecondListen(ears, host.log);
  const room = createRoom(listener);
  const box = createBoxWatch(listener);
  const lastRecording = createLastRecording();

  const personCame = (words: string, line = SOMEBODY_IS_THERE) => {
    heeded = NOTHING;
    decided = undefined;
    box.mayBe(undefined);
    lastWords.note(words);
    stay.personCame(words, line);
  };

  const answers = createAnswers(host, stay, room, personCame);

  const wasRecording = (isDone = false) => {
    room.machineCame();
    noteTheRecording(heeded.words);
    lastRecording.was(isDone ? NOTHING : heeded);
    heeded = NOTHING;
    decided = undefined;
    hasHeardAnybody = true;
    listener.forgetTheirVoice();
    stay.hold();
  };

  const tellTheMachineWhoCalls = () => {
    const { words } = heeded;
    noteTheRecording(words);
    heeded = NOTHING;
    stay.opened();
    stay.show("A machine asks who is calling");
    stay.hold();
    host.introduce(words);
  };

  const startHold = () => {
    room.leave();
    answers.forget();
    stay.hold();
  };

  const takeTurn = (turn: Turn) => {
    const { words, fromStep, toStep, overUs = "NotOverUs" } = turn;
    missed = 0;
    if (overUs !== "NotOverUs" && host.isOurEcho?.(words) === true) return;
    if (host.theyTalkedOverUs === undefined && Hold.isOnlyANod(overUs, isOnlyAMhm(words))) return;
    const isNoNewTurn = stay.personIsThere() ? lastWords.isALateOne(words) : hasWords(words) && keypad.isOfTheOldMenu(turn);
    if (isNoNewTurn) return;
    const isAPerson = stay.personIsThere() || heeded.by === "person";
    if (!hasWords(words) || (isAPerson && listener.isSomebodyElse(turn)) || HOLD_GOODBYE.includes(words)) return;
    const wasSaidBefore = comesAgainAndAgain(words);
    leavesAMessage = false;
    if (stay.personIsThere()) {
      if (!wasSaidBefore && !isSurelyRecorded(words)) {
        listener.noteTheirVoice(turn);
        lastWords.note(words);
        answers.theySaid(words);
        if (overUs !== "NotOverUs") host.theyTalkedOverUs?.(words);
        return;
      }
      startHold();
    }
    if (isOftenInvented(words)) return;
    hasHeardAnybody = true;
    stay.voiceCame();
    if (heeded.by === "menu" && heeded.turns.some((earlier) => isSameLine(earlier.words, words))) {
      hasBegunAgain = true;
      return;
    }
    const behind = whatComesBehind(heeded, turn, watch.rangAtStep());
    if (behind !== "the menu") wasRecording(behind === "somebody after a ring");
    if (heeded.by === "nobody") {
      heededSince = stay.now();
      hasBegunAgain = false;
      goesOnFromARecording = fromStep - recordedUntilStep < STEPS_OF_ONE_RECORDING;
    }
    const whole = `${heeded.words} ${words}`.trim().slice(0, MOST_LETTERS_OF_A_MENU);
    const by = whoTalks(words, whole, wasSaidBefore);
    heeded = { words: whole, by: by === "recording" ? "nobody" : by, turns: [...heeded.turns, turn], before: heeded.by === "nobody" ? lastRecording.before(fromStep) : heeded.before };
    decided = undefined;
    box.mayBe(by === "unclear" && !stay.talkedBefore() && !hasHadMusic ? { ...turn, words: whole } : undefined);
    heededAtStep = watch.steps();
    if (by === "recording") {
      recordedUntilStep = toStep;
      if (!stay.isOnHold()) stay.show("A recording is talking");
      wasRecording();
      return;
    }
    if (by === "unclear") listener.noteLoudness(turn);
    else listener.noteTheirVoice(turn, by !== "person");
    if (by === "person" && !stay.talkedBefore()) room.theySaid(words, true);
    if (by === "menu") {
      room.machineCame();
      stay.show("A menu is talking");
      startHold();
    }
  };

  const doWhatWasDecided = ({ asked, step }: Decided) => {
    decided = undefined;
    if (step.kind === "person") {
      personCame(asked.words);
      return;
    }
    if (step.kind === "wait") {
      questions.neverAgain(asked.words);
      wasRecording(asked.by === "menu");
      return;
    }
    noteTheRecording(asked.words);
    heeded = NOTHING;
    listener.forgetTheirLoudness();
    stay.pressed();
    if (step.kind === "press") {
      questions.wasPressed(step.keys, asked.words);
      keypad.press(step.keys, asked.words);
      return;
    }
    if (asked.by === "menu") stay.show(`A menu: said "${step.words}"`);
    host.say(step.words);
  };

  const ask = (isOver: boolean) => {
    const asked = heeded;
    if (questions.areUsedUp(asked)) {
      wasRecording();
      return;
    }
    void questions
      .ask(asked, isOver)
      .then((step) => {
        missed = 0;
        if (asked === heeded) decided = { asked, isOver, step };
      })
      .catch(noteTrouble);
  };

  const getThroughTheMenu = (quiet: number, maySpeakNow: boolean) => {
    const heardQuiet = hasBegunAgain ? quiet : listener.quietToTheEarsMs(quiet);
    const nothingMoreComes = Hold.nothingMoreComes(heardQuiet, hasBegunAgain);
    if (questions.isAsking() || secondListen.isOn() || !keypad.mayPress()) return;
    if (decided === undefined && quiet >= ASK_ABOUT_A_MENU_MS && secondListen.isNeeded(heeded)) {
      void secondListen.to(heeded).then((better) => (heeded = better?.asked === heeded ? better.heard : heeded));
      return;
    }
    if (decided === undefined) {
      if (hasBegunAgain || quiet >= ASK_ABOUT_A_MENU_MS) ask(nothingMoreComes);
      return;
    }
    const { step } = decided;
    const isLast = decided.isOver || step.kind === "say";
    if (step.kind === "press" ? Hold.keyMayGoOut(heardQuiet, hasBegunAgain, isAnybodyTalking()) : isLast && nothingMoreComes && (step.kind === "wait" || (maySpeakNow && quiet > 0))) {
      doWhatWasDecided(decided);
    } else if (step.kind !== "press" && !isLast && nothingMoreComes) {
      ask(true);
    }
  };

  const findOutWho = (quiet: number) => {
    const { words, by } = heeded;
    if (questions.isAsking() || quiet < UNCLEAR_WAITS_MS) return;
    if (decided === undefined) {
      ask(false);
      return;
    }
    const mayBeSomebody = by === "unclear" && isShort(words) && !goesOnFromARecording;
    if (decided.step.kind !== "wait" || !mayBeSomebody) doWhatWasDecided(decided);
    else if (quiet >= (heededSince - stay.lastRangAt() < PICKED_UP_WITHIN_MS ? SOMEBODY_JUST_PICKED_UP_MS : SHORT_WORDS_WAIT_MS)) personCame(words);
  };

  const lookForABeep = () => {
    const turn = box.behindALoneBeep();
    if (turn === undefined) return;
    heeded = { ...NOTHING, words: turn.words, by: "message-box", turns: [turn] };
    heededAtStep = turn.fromStep;
    decided = undefined;
    box.mayBe(undefined);
  };

  return {
    listener,
    room,
    questions,
    heededBy: () => heeded.by,
    hasHeardAnybody: () => hasHeardAnybody,
    leavesAMessage: () => leavesAMessage,
    boxIsFull: () => boxIsFull,
    hasHadMusic: () => hasHadMusic,
    startHold,
    hasJustPressed: keypad.hasJustPressed,
    talkedBehindUs: lastWords.talkedBehindUs,
    isOld: (words: string | undefined) => stay.personIsThere() && lastWords.isOld(words),
    musicTookOver: () => {
      hasHadMusic = true;
      if (heeded.by === "menu" && watch.heard() !== "ringing" && decided?.step.kind !== "wait") return;
      if (stay.personIsThere() || heeded.by !== "nobody") listener.forgetTheirVoice();
      if (heeded.by !== "nobody" && !questions.isAsking()) wasRecording(watch.heard() === "ringing");
      startHold();
    },
    answerWhoWaits: (isFree: boolean) => {
      listener.goOn();
      lookForABeep();
      const quiet = quietMs();
      const { words, by } = heeded;
      if (by === "menu" && !stay.personIsThere()) {
        if (isFree) getThroughTheMenu(quiet, mayAct());
        return;
      }
      if (!isFree || !mayAct() || isAnybodyTalking()) return;
      if (stay.personIsThere()) {
        answers.goOn(quiet);
        return;
      }
      if (by === "person") {
        if (quiet >= quietUntilTheAnswer(words, !stay.isOnHold() && !stay.talkedBefore())) personCame(words);
      } else if (by === "full-box") {
        if (quiet < BOX_IS_FULL_MS) return;
        noteTheRecording(words);
        boxIsFull = true;
      } else if (by === "message-box") {
        if (!isTheirTurnOver(heeded, watch.beepedAtStep() - heededAtStep, quiet, NO_BEEP_COMES_MS)) return;
        personCame(words, "A mailbox answers");
        leavesAMessage = true;
      } else if (by === "asks-who") {
        if (isTheirTurnOver(heeded, watch.beepedAtStep() - heededAtStep, quiet, namesABeep(words) ? NO_BEEP_COMES_MS : MACHINE_IS_READY_MS)) tellTheMachineWhoCalls();
      } else if (by === "unclear") {
        findOutWho(quiet);
      }
    },
  };
}

export function createHoldKeeper(host: HoldHost): HoldKeeper {
  const stay = createStay(host);
  let isPickedUp = false;
  let isOver = false;
  let isLeaving = false;
  let isSpeaking = false;
  let hasOpened = false;
  let pickedUpAt = 0;
  let spokeUntil = 0;
  let saidGoodbyeAt = 0;
  let soundUntil = 0;
  let sendsNothing = false;
  let musicBehindUsMs = 0;
  let musicMs = 0;
  let lookedForAt = Number.NEGATIVE_INFINITY;
  let musicSince: number | undefined;
  let deadSince: number | undefined;
  let beforePickUp: Int16Array = new Int16Array(0);

  const lineNow = (): Hold.OnTheLine => {
    const heard = talk.room.heardNow();
    if (heard === "music") return "HoldMusic";
    if (heard === "ringing") return "LineRings";
    if (heard === "gone") return "LineDead";
    if (heard === "quiet" || talk.listener.quietMs() > 0) return "QuietLine";
    if (stay.personIsThere()) return "PersonTalks";
    const by = talk.heededBy();
    return by === "menu" || by === "message-box" ? "RecordingTalks" : "SomebodyTalks";
  };

  const isQuietNow = () => !isOver && !isSpeaking && Hold.maySpeak(lineNow(), stay.personIsThere(), talk.heededBy() !== "nobody");
  const talk = createTalk(host, stay, isQuietNow);
  const { watch, ears } = talk.listener;

  const toLineRate = createLineRate(host.rate);
  const behindUsToLineRate = createLineRate(host.rate);
  const behindUs = createBehindUs(host.rate, (piece) => {
    if (piece.loudness === undefined || !talk.listener.isSofterThanThem(piece.loudness)) ears.takeBehindUs(piece);
  });

  const feed = (pcm: Int16Array) => {
    talk.listener.hear(pcm, toLineRate(pcm));
  };

  const hearBehindUs = (pcm: Int16Array) => {
    ears.playBehindUs(pcm);
    behindUs.hear(pcm, behindUsToLineRate(pcm));
    if (behindUs.watch.voiceSince() !== undefined) talk.talkedBehindUs();
    const music = behindUs.watch.musicLoudness();
    musicBehindUsMs = music === undefined || talk.room.isTheirMusic(music) ? 0 : musicBehindUsMs + (pcm.length * 1000) / host.rate;
    if (musicBehindUsMs < MUSIC_BEHIND_US_MS || !stay.personIsThere()) return;
    talk.startHold();
    stay.show(minutesInWords(0));
  };

  // spec/call/hold.md, "Story: Wait on hold and get through a menu / Whoever talks while Bluebox speaks is heard from the first word"
  const weBegin = () => {
    const since = watch.forget();
    const unfinished = since === undefined || ears.isLive() ? new Int16Array(0) : ears.soundSince(since);
    behindUs.weBegin(unfinished, behindUsToLineRate(unfinished));
    ears.weBegin();
  };

  const weAreDone = () => {
    const unfinished = behindUs.weAreDone();
    if (isOver) return;
    if (!ears.isLive()) feed(unfinished);
    else if (unfinished.length > 0) ears.takeBehindUs({ sound: unfinished, stepsAgo: 0, loudness: undefined, isWhole: false });
    ears.weAreDone();
    talk.listener.weHaveSpoken();
  };

  const followTheLine = (passedMs: number) => {
    const now = stay.now();
    const heard = talk.room.heardNow();
    musicSince = heard === "music" || heard === "ringing" ? (musicSince ?? now) : undefined;
    deadSince = heard === "gone" ? (deadSince ?? now) : undefined;
    const machineIsReady = talk.heededBy() === "message-box" || talk.heededBy() === "asks-who";
    if (musicSince !== undefined && now - musicSince >= (machineIsReady ? LONGEST_BEEP_MS : MUSIC_TAKES_OVER_MS)) {
      musicMs += passedMs;
      talk.musicTookOver();
    }
    if (!stay.personIsThere()) return;
    const quiet = talk.listener.quietMs();
    stay.noteQuiet(quiet);
    if (quiet >= Hold.quietSecondsOfANewPerson * 1000) talk.startHold();
  };

  const openIfNobodyTalks = () => {
    if (hasOpened || talk.hasHeardAnybody() || stay.talkedBefore() || musicMs >= SURELY_MUSIC_MS || ears.isBusy()) return;
    if (isSpeaking || talk.room.heardNow() !== "quiet") return;
    const silent = Math.min(watch.silentMs(), stay.now() - pickedUpAt);
    const wasAlwaysSilent = silent >= stay.now() - pickedUpAt - NO_SOUND_MS;
    const nobodyBegins = watch.quietMs() >= OPEN_AT_LAST_MS && !watch.hasBeat();
    if (silent < (wasAlwaysSilent ? host.openAfterMs : OPEN_AFTER_A_SOUND_MS) && !nobodyBegins) return;
    hasOpened = true;
    stay.opened();
    host.greet("");
  };

  const isWaitingForSomebody = () => stay.isOnHold() || talk.hasHadMusic();

  // spec/call/hold.md, "Story: Wait on hold and get through a menu / Every new person hears first for whom Bluebox calls, and it is not repeated while they talk"
  const greetWhoIsNotHeard = () => {
    if (host.greetUnheard === undefined || isSpeaking || stay.personIsThere() || !isWaitingForSomebody() || talk.heededBy() !== "nobody") return;
    const quietMs = Math.min(watch.quietMs(), watch.withoutMusicMs());
    if (!Hold.somebodyIsWaiting(Math.floor(ears.unheardVoiceMs()), Math.floor(quietMs), talk.room.heardNow() === "quiet", ears.areLate())) return;
    ears.forgetWhatWasNotHeard();
    stay.opened();
    stay.show(SOMEBODY_IS_THERE);
    host.greetUnheard();
  };

  const leave = (outcome: string, goodbye: string) => {
    isOver = true;
    stay.show(outcome);
    host.finish(outcome, goodbye);
  };

  const lookAtTheClock = () => {
    if (deadSince !== undefined && stay.now() - deadSince >= DEAD_FOR_MS) {
      leave(talk.hasJustPressed() ? MENU_ENDED_OUTCOME : LINE_DEAD_OUTCOME, "");
      return;
    }
    if (talk.boxIsFull()) {
      leave(BOX_IS_FULL_OUTCOME, "");
      return;
    }
    if (talk.leavesAMessage() && spokeUntil > pickedUpAt && stay.now() - spokeUntil >= MESSAGE_IS_LEFT_MS && !ears.isBusy()) {
      leave(MESSAGE_LEFT_OUTCOME, MESSAGE_GOODBYE);
      return;
    }
    if (stay.personIsThere() || !Hold.waitedLongEnough(stay.waitedSeconds(), host.holdMinutes)) {
      isLeaving = false;
      return;
    }
    const minutes = Hold.holdMinutes(host.holdMinutes);
    const by = talk.heededBy();
    const withoutMusicMs = watch.withoutMusicMs();
    const musicHasJustStopped = musicMs > 0 && withoutMusicMs >= NO_SOUND_MS && withoutMusicMs < SOMEBODY_MAY_COME_NOW_MS;
    const somebodyMayBeThere = musicHasJustStopped || talk.room.heardNow() === "voice" || ears.isBusy() || talk.questions.isAsking() || by === "person" || by === "unclear";
    if (somebodyMayBeThere) lookedForAt = stay.now();
    const isLookingForThem = stay.now() - lookedForAt < FIND_OUT_WHO_MS && stay.waitedMs() - minutes * 60_000 < GRACE_MS;
    if (isLookingForThem && !isLeaving) return;
    if (!stay.talkedBefore()) {
      leave(waitedInVain(minutes), "");
      return;
    }
    if (!isLeaving) {
      isLeaving = true;
      saidGoodbyeAt = stay.now();
      host.sayGoodbye(HOLD_GOODBYE);
      return;
    }
    if (isSpeaking || !Hold.mayHangUp(Math.floor(stay.now() - Math.max(saidGoodbyeAt, spokeUntil)), isLookingForThem)) return;
    leave(waitedInVain(minutes), "");
  };

  const tick = () => {
    if (isOver || !isPickedUp) return;
    const now = host.now();
    const passedMs = now - stay.now();
    stay.moveTo(now);
    if (isSpeaking && !isLeaving) {
      soundUntil = now;
    } else if (sendsNothing || !Hold.soundIsOnlyLate(Math.floor(now - soundUntil), host.isOnTheMac === true)) {
      sendsNothing = true;
      feed(new Int16Array(Math.floor(((now - soundUntil) * host.rate) / 2000) * 2));
      soundUntil = now;
    }
    followTheLine(passedMs);
    talk.answerWhoWaits(!isSpeaking);
    openIfNobodyTalks();
    greetWhoIsNotHeard();
    if (talk.heededBy() === "nobody") stay.showTheWait(talk.room.heardNow());
    lookAtTheClock();
  };

  return {
    pickedUp: () => {
      if (isPickedUp) return;
      isPickedUp = true;
      pickedUpAt = host.now();
      soundUntil = pickedUpAt;
      stay.start(pickedUpAt);
      if (beforePickUp.length > 0) feed(beforePickUp);
      beforePickUp = new Int16Array(0);
    },
    sound: (pcm) => {
      if (isOver || pcm.length === 0) return;
      if (isSpeaking && !isLeaving) {
        hearBehindUs(pcm);
        return;
      }
      if (!isPickedUp) {
        if (Hold.opensTheEars(true, host.isOnItsWay?.() !== false)) ears.getReady();
        beforePickUp = concatPcm16([beforePickUp, pcm]).slice(-(host.rate * BEFORE_THE_PICK_UP_MS) / 1000);
        return;
      }
      soundUntil = host.now();
      sendsNothing = false;
      feed(pcm);
      tick();
    },
    speaking: (now) => {
      if (now === isSpeaking) return;
      isSpeaking = now;
      soundUntil = host.now();
      spokeUntil = now ? Number.POSITIVE_INFINITY : soundUntil;
      musicBehindUsMs = 0;
      if (!now) weAreDone();
      else if (!isLeaving) weBegin();
    },
    tick,
    personIsThere: stay.personIsThere,
    earsAreLate: () => ears.areLate() && (stay.personIsThere() || !isWaitingForSomebody()),
    mayTalk: () => stay.personIsThere() && ["quiet", "voice"].includes(talk.room.heardNow()),
    isOld: talk.isOld,
    line: lineNow,
    tally: () => ({ heardSeconds: ears.heardSeconds(), asks: talk.questions.asks(), waitedSeconds: stay.waitedSeconds() }),
    close: () => {
      isOver = true;
      ears.close();
    },
  };
}
