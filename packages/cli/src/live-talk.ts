// spec/call/quick.md, "Story: Answer at once, and only when they are done"
import { QuickRules, toErrorMessage } from "@bluebox/core";
import { isOnlyAHello } from "./hold/words.ts";
import { createAnswerMaker, forget, theirTurn, type Answer, type LiveAsk, type TalkTurn, type Thought } from "./live-answers.ts";
import { brokenOffAgain, mayBecomeAMhm, restOf, soundsDone, type BrokenOff } from "./live-going-on.ts";
import { createTheirVoice } from "./live-loudness.ts";
import { createQuiet } from "./live-quiet.ts";
import { createSpeaker, makeSpeech, type Mouth, type MouthEvent, type Speech } from "./live-speaker.ts";
import { endsWithAQuestion, hasWords, isFarewell, isOnlyAMhm, isPartOf, isSame, saysBye } from "./live-words.ts";

const MOST_DRAFTS_A_TURN = 3;
const VOICE_IS_ON_MS = 160;
const LONGEST_NOISE_MS = 1600;
const NOISE_IS_OVER_MS = 900;
const SURELY_SOMEBODY_MS = 800;
const ECHO_COMES_WITHIN_MS = 1500;
const LEAST_WORDS_OF_AN_ECHO = 3;
const STOPS_FOR_NOTHING = 2;
const MOST_TURNS = 24;

export type ShortLines = Readonly<Record<"moment" | "stillThere" | "isItSettled" | "goodbye" | "sayAgain" | "sorryGoodbye", string>>;

export interface LiveTalkHost {
  readonly now: () => number;
  readonly opening: { readonly after: (heard: string) => string; readonly answersThem: boolean };
  readonly lines: ShortLines;
  readonly lineRate: number;
  readonly voiceRate: number;
  readonly makesDrafts: () => boolean;
  readonly earsAreLate?: () => boolean;
  readonly mouth: Mouth;
  readonly think: (ask: LiveAsk) => Promise<Thought>;
  readonly fetchSound: (words: string, onSound: (pcm: Uint8Array) => void, signal: AbortSignal) => Promise<void>;
  readonly theySaid: (words: string) => void;
  readonly weSaid: (words: string) => void;
  readonly wordsAfterTrouble: (cause: unknown) => "nothing" | "ask-again" | "goodbye";
  readonly answered: () => void;
  readonly hangUp: () => void;
  readonly tell: (what: string, detail: string) => void;
}

export interface LiveTalk {
  readonly open: (heard: string, askedByAMachine?: string) => void;
  readonly began: () => void;
  readonly words: (words: string) => void;
  readonly draft: (words: string) => void;
  readonly draftOff: () => void;
  readonly said: (words: string) => void;
  readonly nothing: () => void;
  readonly earsAreGone: () => void;
  readonly askAgain: () => void;
  readonly lineSound: (sound: Int16Array) => void;
  readonly hold: () => void;
  readonly somebodyNew: (heard: string, sayFirst: string) => void;
  readonly beginAgain: (heard: string, isTheFirst: boolean) => void;
  readonly leave: (words: string) => void;
  readonly timeIsUp: (words: string) => void;
  readonly take: (event: MouthEvent) => void;
  readonly tick: () => void;
  readonly theirQuietMs: () => number;
  readonly isOpening: () => boolean;
  readonly isAnsweredByTheOpening: () => boolean;
  readonly isOpen: () => boolean;
  readonly isOver: () => boolean;
  readonly close: () => void;
}

type TheirWords = Parameters<typeof QuickRules.letsThemThrough>[0];

interface CutOff {
  readonly answer: Answer;
  readonly speech: Speech<Answer> | undefined;
  readonly partHeard: string;
  readonly theyWereNotDone: boolean;
}

interface State {
  turns: typeof QuickRules.initial;
  history: readonly TalkTurn[];
  unanswered: readonly string[];
  answer: Answer | undefined;
  saying: Answer | undefined;
  cutOff: CutOff | undefined;
  brokenOff: BrokenOff | undefined;
  wordsSoFar: TheirWords;
  nod: { readonly words: string; readonly over: Speech<Answer> | undefined; readonly at: number } | undefined;
  sayFirst: string;
  wasAskedForTheRest: boolean;
  isOnHold: boolean;
  isClosed: boolean;
  timeIsUp: { readonly words: string; readonly since: number } | undefined;
  hasFailed: boolean;
  hasGoneOn: boolean;
  drafts: number;
  stopsForNothing: number;
  releasedAt: number;
  sayingSince: number;
  earsSpokeAt: number;
  notHeard: "Nothing" | "TheyTalked" | "TheEarsAreStuck" | "TheyWait";
}

function withTurn(turns: readonly TalkTurn[], role: TalkTurn["role"], content: string): readonly TalkTurn[] {
  const last = turns.at(-1);
  if (last?.role !== role) return [...turns, { role, content }].slice(-MOST_TURNS);
  return [...turns.slice(0, -1), { role, content: `${last.content} ${content}` }];
}

function newState(at: number): State {
  return {
    turns: QuickRules.initial,
    history: [],
    unanswered: [],
    answer: undefined,
    saying: undefined,
    cutOff: undefined,
    brokenOff: undefined,
    wordsSoFar: "NoWordsYet",
    nod: undefined,
    sayFirst: "",
    wasAskedForTheRest: false,
    isOnHold: false,
    isClosed: false,
    timeIsUp: undefined,
    hasFailed: false,
    hasGoneOn: false,
    drafts: 0,
    stopsForNothing: 0,
    releasedAt: at,
    sayingSince: at,
    earsSpokeAt: at,
    notHeard: "Nothing",
  };
}

function createOurSide(host: LiveTalkHost, is: State) {
  const { lines, now, tell } = host;
  const voice = createTheirVoice(host.lineRate);
  const quiet = createQuiet(now);

  const move = (event: Parameters<typeof QuickRules.step>[1]): boolean => {
    if (!QuickRules.enabled(is.turns, event)) return false;
    is.turns = QuickRules.step(is.turns, event);
    return true;
  };
  const isOver = () => is.isClosed || is.turns.hungUp;
  const wrote = (words: string, isPartOfTheTalk: boolean) => {
    if (words === "") return;
    host.weSaid(words);
    if (isPartOfTheTalk) is.history = withTurn(is.history, "assistant", words);
  };

  const drop = (gone: Answer) => {
    wrote(gone.said.splice(0).join(" "), true);
    forget(gone);
    speaker.remove((speech) => speech.answer === gone);
    if (is.answer === gone) is.answer = undefined;
    if (is.saying === gone) is.saying = undefined;
  };

  const throwTheAnswerAway = () => {
    const { answer } = is;
    if (answer === undefined || answer === is.saying) return;
    tell("thrown-away", answer.guess ?? "");
    if (speaker.line().some((speech) => speech.answer === answer && speech.state === "given")) host.mouth.hush();
    drop(answer);
    move({ type: "throwTheDraftAway" });
  };

  const dropEverything = () => {
    if (is.answer !== undefined) drop(is.answer);
    for (const speech of speaker.line()) speech.voice.abort();
    speaker.remove(() => true);
    is.cutOff = undefined;
  };

  const hangUp = () => {
    if (!move({ type: "hangUp" })) return;
    dropEverything();
    host.mouth.hush();
    tell("hang-up", "");
    host.hangUp();
  };

  const mayBegin = ({ kind, answer }: Speech<Answer>): boolean => {
    if (isOver()) return false;
    const silent = { ...is.turns, mouth: "Silent" } as const;
    if (kind === "opening") return QuickRules.canStartTheOpening(is.turns, host.opening.answersThem);
    if (kind === "last") return QuickRules.canSayTheLastWords(silent);
    const theyMakeNoise = voice.voicedMs() >= VOICE_IS_ON_MS && now() - is.releasedAt < LONGEST_NOISE_MS;
    if (is.isOnHold || theyMakeNoise) return false;
    if (kind === "line") return QuickRules.canSayAShortLine(silent);
    if (answer === is.saying) return !is.turns.theyTalk;
    return is.turns.isCutOff ? QuickRules.canGoOn(silent) : QuickRules.canSayTheAnswer(silent);
  };

  const answerBegins = (mine: Answer, words: string): boolean => {
    if (mine !== is.saying) {
      if (!move({ type: is.turns.isCutOff ? "goOn" : "sayTheAnswer" })) return false;
      Object.assign(is, { saying: mine, sayingSince: now(), unanswered: [], sayFirst: "", hasFailed: false, wasAskedForTheRest: mine.turn === "TheyBrokeOff" });
      quiet.answerBegins();
    }
    if (saysBye(words)) move({ type: "sayGoodbye" });
    return true;
  };

  const begins = ({ kind, answer, words }: Speech<Answer>): boolean => {
    if (answer !== undefined) return answerBegins(answer, words);
    if (kind === "last") return move({ type: "sayTheLastWords" });
    if (kind === "line") {
      if (is.saying !== undefined && move({ type: "letThemThrough" })) is.saying = undefined;
      return move({ type: "sayAShortLine" });
    }
    const isLeftOpen = ![words, host.opening.after("")].includes(host.opening.after(is.unanswered.join(" ")));
    const answersThem = host.opening.answersThem && !isLeftOpen;
    if (!QuickRules.canStartTheOpening(is.turns, answersThem)) return false;
    if (answersThem) {
      throwTheAnswerAway();
      is.unanswered = [];
    }
    return move({ type: "startTheOpening", answersThem });
  };

  const conclude = (mine: Answer) => {
    if (mine.isDropped || !mine.isMade || mine.guess !== undefined || mine.speeches.some(({ state }) => state !== "over")) return;
    if (is.answer === mine) is.answer = undefined;
    if (is.saying === mine) {
      Object.assign(is, { saying: undefined, brokenOff: undefined });
      move({ type: "fallSilent" });
    }
    if (mine.speeches.length === 0) {
      is.unanswered = [];
      move({ type: "throwTheDraftAway" });
    }
    const words = mine.said.splice(0).join(" ");
    wrote(words, words !== lines.sayAgain);
    host.answered();
    if (mine.endCall) quiet.saidGoodbye();
  };

  const isDone = (speech: Speech<Answer>) => {
    quiet.weAreDone();
    if (speech.answer !== undefined) {
      speech.answer.said.push(speech.words);
      conclude(speech.answer);
      return;
    }
    move({ type: speech.kind === "opening" ? "finishTheOpening" : "fallSilent" });
    if (speech.kind === "last") quiet.saidGoodbye();
    wrote(speech.words, speech.words !== lines.moment);
  };

  const leave = (words: string) => {
    if (quiet.isLeaving() || isOver()) return;
    quiet.leaves();
    const last = speaker.sounding();
    const mine = last?.answer;
    if (last === undefined) host.mouth.hush();
    if (is.answer !== undefined && is.answer !== mine) drop(is.answer);
    mine?.brain.abort();
    if (mine !== undefined) Object.assign(mine, { isMade: true, endCall: false, speeches: mine.speeches.filter(({ state }) => state === "over" || state === "sounds") });
    speaker.remove((speech) => speech !== last);
    Object.assign(is, { cutOff: undefined, unanswered: [] });
    move({ type: "throwTheDraftAway" });
    if (words === "" || is.turns.opening === "OpeningWaits") hangUp();
    else speaker.add(makeSpeech<Answer>("last", words));
  };

  const trouble = (cause: unknown) => {
    if (isOver() || quiet.isLeaving()) return;
    const next = host.wordsAfterTrouble(cause);
    tell("trouble", `${next}: ${toErrorMessage(cause)}`);
    if (next === "goodbye") leave(lines.sorryGoodbye);
    if (next !== "ask-again" || is.unanswered.length === 0) return;
    if (is.answer !== undefined) drop(is.answer);
    move({ type: "throwTheDraftAway" });
    if (!move({ type: "prepareAnAnswer" })) return;
    is.answer = maker.excuse(lines.sayAgain);
    speaker.add(...is.answer.speeches);
  };

  const speaker = createSpeaker<Answer>({
    ...host,
    isADraft: ({ answer }) => answer?.guess !== undefined,
    mayBegin,
    begins,
    isDone,
    cannotBeSaid: (speech, cause) => {
      const mine = speech.answer;
      if (speech.kind === "opening" && speech.words !== host.opening.after("")) {
        speaker.addFirst(makeSpeech<Answer>("opening", host.opening.after("")));
        return;
      }
      if (mine === undefined) {
        if (speech.kind !== "line") hangUp();
        return;
      }
      mine.speeches = mine.speeches.filter((one) => one !== speech);
      if (mine === is.saying) conclude(mine);
      else trouble(cause);
    },
  });

  const maker = createAnswerMaker({
    ...host,
    onSentence: (mine, speech) => {
      if (mine.speeches.length === 1) tell("first-words", speech.words);
      if (mine.guess === undefined) speaker.add(speech);
      else if (mine.speeches.length === 1) speaker.fetch(speech);
    },
    onMade: conclude,
    onFailed: (mine, cause) => {
      if (mine === is.saying) {
        maker.finish(mine, { endCall: false, mayBeQuiet: true });
        return;
      }
      drop(mine);
      move({ type: "throwTheDraftAway" });
      if (mine.guess !== undefined) return;
      if (is.hasFailed) {
        trouble(cause);
        return;
      }
      is.hasFailed = true;
      answerThem();
    },
  });

  const answerThem = () => {
    const openingAnswers = is.turns.opening === "OpeningWaits" && host.opening.answersThem;
    if (is.answer !== undefined || is.unanswered.length === 0 || is.isOnHold || openingAnswers || quiet.isLeaving() || isOver()) return;
    if (!move({ type: "prepareAnAnswer" })) return;
    is.releasedAt = now();
    is.answer = maker.begin({ hello: is.sayFirst, history: is.history, brokenOff: is.brokenOff, wasAskedForTheRest: is.wasAskedForTheRest }, is.unanswered, undefined);
  };

  const makeADraft = (words: string) => {
    throwTheAnswerAway();
    if (is.drafts >= MOST_DRAFTS_A_TURN || !move({ type: "makeADraft" })) return;
    is.drafts += 1;
    tell("draft", words);
    is.answer = maker.begin({ hello: is.sayFirst, history: withTurn(is.history, "user", words), brokenOff: is.brokenOff, wasAskedForTheRest: is.wasAskedForTheRest }, is.unanswered, words);
  };

  const useTheDraft = (mine: Answer) => {
    mine.guess = undefined;
    is.releasedAt = now();
    speaker.add(...mine.speeches);
    conclude(mine);
  };

  return { voice, quiet, speaker, move, isOver, wrote, drop, throwTheAnswerAway, dropEverything, hangUp, leave, answerThem, makeADraft, useTheDraft };
}

type OurSide = ReturnType<typeof createOurSide>;

function createTheirWords(host: LiveTalkHost, is: State, { speaker, quiet, voice }: OurSide) {
  const saidOver = () => speaker.sounding() ?? is.cutOff?.speech;

  const isEcho = (words: string): boolean => {
    const isRecent = saidOver() !== undefined || quiet.sinceOurs() < ECHO_COMES_WITHIN_MS;
    const ours = [is.history.findLast(({ role }) => role === "assistant")?.content, saidOver()?.words, ...speaker.line().map((speech) => speech.words)];
    return isRecent && isPartOf(words, ours.join(" "), LEAST_WORDS_OF_AN_ECHO);
  };

  const wasSaidBeforeTheOpening = (): boolean => {
    const over = speaker.sounding();
    return over?.kind === "opening" && host.opening.answersThem && voice.quietMs() >= host.now() - over.soundsSince;
  };

  const isNoTurn = (words: string): boolean => {
    const over = saidOver();
    if (over === undefined) return false;
    return isOnlyAMhm(words) || (over.kind === "opening" && isOnlyAHello(words)) || (is.turns.mouth === "SaysGoodbye" && isFarewell(words));
  };

  return { saidOver, isEcho, isNoTurn, wasSaidBeforeTheOpening };
}

// spec/call/quick.md, "Story: Answer at once, and only when they are done / Nobody waits in silence for long, and on hold nothing is said"
function createSilence({ lines, now, earsAreLate }: LiveTalkHost, is: State, { speaker, quiet, voice, leave }: OurSide) {
  const earsAreStuck = (): boolean => {
    const noWordsFor = is.notHeard === "Nothing" ? Math.min(now() - is.earsSpokeAt, voice.quietMs()) : voice.quietMs();
    return is.turns.theyTalk && noWordsFor >= QuickRules.momentAfterMillis;
  };

  const noteThatTheyTalk = () => {
    const mayBeOurEcho = speaker.sounding() !== undefined || quiet.sinceOurs() < SURELY_SOMEBODY_MS;
    if (mayBeOurEcho || is.turns.opening !== "OpeningIsOver" || is.isOnHold) return;
    if (voice.quietMs() === 0 && voice.voicedMs() >= SURELY_SOMEBODY_MS) is.notHeard = "TheyTalked";
  };

  const lookAtTheSilence = (theyTalk: boolean) => {
    const isBusy = is.turns.opening !== "OpeningIsOver" || quiet.hasSaidGoodbye() || quiet.isLeaving() || is.cutOff !== undefined;
    if (isBusy || speaker.line().some(({ state }) => state === "given" || state === "sounds")) return;
    const owes = is.unanswered.length > 0 || is.saying !== undefined;
    const theyWait = is.notHeard === "TheyWait";
    const wasNotHeard = !owes && !is.isOnHold && !theyTalk && (theyWait || is.notHeard === "TheEarsAreStuck" || (is.notHeard === "TheyTalked" && earsAreLate?.() === true));
    const next = wasNotHeard ? QuickRules.unheardMove(theyWait, Math.floor(Math.min(quiet.sinceOurs(), voice.quietMs()))) : quiet.next(is.isOnHold, theyTalk, owes, voice.quietMs());
    if (wasNotHeard && next !== "KeepQuiet") is.notHeard = theyWait ? "Nothing" : "TheyWait";
    const words = { KeepQuiet: "", AskForAMoment: lines.moment, AskWhetherTheyAreThere: lines.stillThere, AskThemToSayItAgain: lines.sayAgain }[next];
    if (words !== "") speaker.addFirst(makeSpeech<Answer>("line", words));
  };

  // spec/call/quick.md, "Story: Answer at once, and only when they are done / When the time is up, both sides finish their sentence first"
  const lookAtTheTime = (theyTalk: boolean) => {
    if (is.timeIsUp === undefined || quiet.isLeaving()) return;
    const { words, since } = is.timeIsUp;
    const isThere = is.turns.opening === "OpeningIsOver" && !is.isOnHold;
    const next = QuickRules.whenTimeIsUp(isThere, theyTalk, Math.floor(now() - since));
    if (next !== "LetThemFinish") leave(next === "SayTheShortGoodbye" ? words : "");
  };

  return { noteThatTheyTalk, earsAreStuck, lookAtTheSilence, lookAtTheTime };
}

export function createLiveTalk(host: LiveTalkHost): LiveTalk {
  const { lines, now, tell } = host;
  const is = newState(now());
  const side = createOurSide(host, is);
  const { voice, quiet, speaker, move, isOver, wrote, drop, throwTheAnswerAway, dropEverything, hangUp, leave, answerThem, makeADraft, useTheDraft } = side;

  const { saidOver, isEcho, isNoTurn, wasSaidBeforeTheOpening } = createTheirWords(host, is, side);
  const { noteThatTheyTalk, earsAreStuck, lookAtTheSilence, lookAtTheTime } = createSilence(host, is, side);

  // spec/call/quick.md, "Story: Answer at once, and only when they are done / They get through when they talk over Bluebox, and a short mhm does not stop it"
  const answerPlaysFor = () => (is.saying === undefined || is.saying.said.length > 0 || is.hasGoneOn ? Number.POSITIVE_INFINITY : now() - (speaker.sounding()?.soundsSince ?? Number.NEGATIVE_INFINITY));

  const letThemThrough = () => {
    const theyWereNotDone = QuickRules.hasAnsweredNothingYet(answerPlaysFor());
    if (quiet.isLeaving() || !move({ type: "letThemThrough" })) return;
    const speech = speaker.sounding();
    const mine = is.saying;
    const partHeard = speaker.stop();
    tell("stopped", partHeard);
    quiet.weAreDone();
    is.saying = undefined;
    if (mine === undefined) wrote(partHeard, false);
    else is.cutOff = { answer: mine, speech: speech ?? mine.speeches.find(({ state }) => state === "waits"), partHeard, theyWereNotDone };
  };

  const lookWhetherTheyBeginAgain = () => {
    const isAllowed = is.turns.mouth !== "SaysGoodbye" && is.stopsForNothing < STOPS_FOR_NOTHING;
    const speech = speaker.sounding();
    if (speech === undefined || !isAllowed) return;
    const voicedMs = Math.floor(Math.min(voice.voicedMs(), now() - (speech.answer === undefined ? speech.soundsSince : is.sayingSince)));
    const theyBeginAgain = is.turns.theyTalk || voice.voicedMs() >= VOICE_IS_ON_MS;
    if (QuickRules.letsThemThrough(is.wordsSoFar, voicedMs, theyBeginAgain, soundsDone(is.saying?.heard.at(-1) ?? ""), answerPlaysFor())) letThemThrough();
  };

  const goOn = () => {
    if (is.cutOff === undefined || is.isOnHold) return;
    is.hasGoneOn = true;
    const { answer } = is.cutOff;
    is.cutOff = undefined;
    is.stopsForNothing += 1;
    is.releasedAt = now();
    tell("goes-on", "");
    speaker.add(...answer.speeches.filter(({ state }) => state === "waits"));
  };

  const giveUpTheOldAnswer = () => {
    if (is.cutOff === undefined) return;
    const { answer, speech, partHeard, theyWereNotDone } = is.cutOff;
    const heard = [...answer.said.splice(0), partHeard].filter(Boolean).join(" ");
    const notSaid = answer.speeches.filter(({ state }) => state === "waits").map((one) => (one === speech ? restOf(one.words, partHeard) : one.words));
    is.brokenOff = brokenOffAgain(is.brokenOff, heard, theyWereNotDone ? "" : notSaid.join(" "));
    is.cutOff = undefined;
    is.stopsForNothing = 0;
    drop(answer);
    if (theyWereNotDone) is.unanswered = [...answer.heard, ...is.unanswered];
    wrote(heard, !theyWereNotDone);
  };

  const began = () => {
    is.earsSpokeAt = now();
    if (!move({ type: "theyBegin" })) return;
    is.drafts = 0;
    is.wordsSoFar = "NoWordsYet";
    const isTooLate = ({ kind, state }: Speech<Answer>) => kind === "line" && state === "waits";
    if (speaker.line().some(isTooLate)) quiet.wasNotSaid();
    speaker.remove(isTooLate);
    lookWhetherTheyBeginAgain();
  };

  const nothing = () => {
    is.earsSpokeAt = now();
    is.notHeard = "Nothing";
    is.wordsSoFar = "NoWordsYet";
    if (is.answer?.guess !== undefined) throwTheAnswerAway();
    move({ type: "itWasOnlyASound" });
    goOn();
    answerThem();
    speaker.goOn();
  };

  const takeTurn = (words: string) => {
    began();
    is.notHeard = "Nothing";
    const draft = is.answer?.guess !== undefined && isSame(is.answer.guess, words) ? is.answer : undefined;
    if (draft === undefined) throwTheAnswerAway();
    const turn = theirTurn(words, is.history, is.wasAskedForTheRest);
    is.history = withTurn(is.history, "user", words);
    is.unanswered = [...is.unanswered, words];
    is.wordsSoFar = "NoWordsYet";
    is.hasFailed = false;
    is.hasGoneOn = false;
    quiet.theyAreDone(turn);
    move({ type: "theyAreDone", isTheSame: draft !== undefined, settlesIt: QuickRules.settlesIt(turn) });
    tell(draft === undefined ? "done" : "done-with-a-draft", words);
    if (draft === undefined) answerThem();
    else useTheDraft(draft);
  };

  const said = (words: string) => {
    if (!hasWords(words) || isEcho(words)) {
      nothing();
      return;
    }
    host.theySaid(words);
    if (isOver()) return;
    if (quiet.isLeaving() || (quiet.hasSaidGoodbye() && isFarewell(words))) {
      move({ type: "itWasOnlyASound" });
      if (quiet.hasSaidGoodbye()) hangUp();
      return;
    }
    quiet.takesGoodbyeBack();
    if (wasSaidBeforeTheOpening()) {
      nothing();
      return;
    }
    if (isNoTurn(words)) {
      is.nod = { words, over: saidOver(), at: now() };
      nothing();
      return;
    }
    letThemThrough();
    giveUpTheOldAnswer();
    takeTurn(words);
  };

  const hearWords = (words: string): boolean => {
    began();
    if (!hasWords(words) || isEcho(words) || isOver() || quiet.isLeaving() || wasSaidBeforeTheOpening()) return false;
    is.wordsSoFar = isNoTurn(words) ? "OnlyAMhm" : "RealWords";
    if (is.wordsSoFar === "OnlyAMhm") return false;
    letThemThrough();
    giveUpTheOldAnswer();
    if (is.answer?.guess === undefined) throwTheAnswerAway();
    return true;
  };

  const draft = (words: string) => {
    if (!hearWords(words)) return;
    const isTooEarly = !host.makesDrafts() || is.turns.opening === "OpeningWaits" || is.isOnHold || quiet.hasSaidGoodbye();
    if (isTooEarly || (is.answer?.guess !== undefined && isSame(is.answer.guess, words))) return;
    makeADraft(words);
  };

  const open = (heard: string, askedByAMachine = "") => {
    if (hasWords(heard)) said(heard);
    if (is.turns.opening !== "OpeningWaits" || isOver() || speaker.line().some(({ kind }) => kind === "opening")) return;
    speaker.addFirst(makeSpeech<Answer>("opening", host.opening.after([...is.unanswered, askedByAMachine].join(" "))));
  };

  const hold = () => {
    if (is.isOnHold || isOver()) return;
    is.isOnHold = true;
    tell("on-hold", "");
    letThemThrough();
    giveUpTheOldAnswer();
    throwTheAnswerAway();
    move({ type: "itWasOnlyASound" });
    is.unanswered = [];
  };

  const lookAtOurQuestion = () => {
    const { nod } = is;
    if (nod?.over === undefined || nod.over.state !== "over") return;
    is.nod = undefined;
    const wasAtItsEnd = is.saying === undefined && nod.over.answer?.speeches.at(-1) === nod.over && now() - nod.at <= QuickRules.nodAnswersWithinMillis;
    if (wasAtItsEnd && endsWithAQuestion(nod.over.words) && !quiet.hasSaidGoodbye() && !is.turns.theyTalk) takeTurn(nod.words);
  };

  return {
    open,
    began,
    words: (words) => {
      if (saidOver() === undefined || !mayBecomeAMhm(words)) hearWords(words);
    },
    draft,
    draftOff: () => {
      is.earsSpokeAt = now();
      if (is.answer?.guess !== undefined) throwTheAnswerAway();
    },
    said,
    nothing,
    earsAreGone: () => {
      const { notHeard } = is;
      tell("ears-gone", "");
      nothing();
      is.notHeard = notHeard;
    },
    // spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely / Nobody on a real line is left in silence when the hosted service stops answering"
    askAgain: () => {
      if (is.turns.opening !== "OpeningIsOver" || isOver() || quiet.isLeaving() || is.isOnHold) return;
      nothing();
      speaker.addFirst(makeSpeech<Answer>("line", lines.sayAgain));
    },
    lineSound: (sound) => {
      voice.push(sound, speaker.sounding() === undefined);
      noteThatTheyTalk();
      lookWhetherTheyBeginAgain();
    },
    hold,
    somebodyNew: (heard, sayFirst) => {
      Object.assign(is, { isOnHold: false, brokenOff: undefined });
      quiet.somebodyNew();
      if (is.turns.opening !== "OpeningIsOver") {
        open(heard);
        return;
      }
      if (sayFirst !== "") throwTheAnswerAway();
      is.sayFirst = sayFirst;
      if (hasWords(heard)) said(heard);
    },
    // spec/call/quick.md, "Story: Answer at once, and only when they are done / A draft may be made early, but only a turn that is over is answered, and only once"
    beginAgain: (heard, isTheFirst) => {
      if (isOver() || quiet.isLeaving()) return;
      if (is.turns.opening === "OpeningIsOver") {
        letThemThrough();
        dropEverything();
        move({ type: "beginAgain" });
        if (isTheFirst) is.history = [];
        Object.assign(is, { unanswered: [], brokenOff: undefined, nod: undefined, sayFirst: "", hasFailed: false });
      }
      Object.assign(is, { isOnHold: false, notHeard: "Nothing" });
      quiet.somebodyNew();
      open(heard);
    },
    leave,
    timeIsUp: (words) => {
      if (isOver()) return;
      tell("time-is-up", "");
      is.timeIsUp ??= { words, since: now() };
    },
    take: (event) => {
      if (isOver()) return;
      speaker.take(event);
      lookAtOurQuestion();
      answerThem();
    },
    tick: () => {
      if (isOver()) return;
      const theyTalk = is.turns.theyTalk || voice.voicedMs() >= VOICE_IS_ON_MS;
      const areStuck = earsAreStuck();
      if (areStuck) {
        const wasHeardByUs = is.notHeard !== "Nothing";
        nothing();
        if (wasHeardByUs) is.notHeard = "TheEarsAreStuck";
      }
      if (is.cutOff !== undefined && !is.turns.theyTalk && voice.quietMs() > NOISE_IS_OVER_MS) nothing();
      if (quiet.isTimeToHangUp(theyTalk)) {
        hangUp();
        return;
      }
      lookAtTheTime(theyTalk);
      lookAtTheSilence(theyTalk && !areStuck);
      speaker.goOn();
    },
    theirQuietMs: voice.quietMs,
    isOpening: () => is.turns.opening === "OpeningPlays",
    isAnsweredByTheOpening: wasSaidBeforeTheOpening,
    isOpen: () => is.turns.opening === "OpeningIsOver",
    isOver,
    close: () => {
      if (speaker.line().some(({ state }) => state === "given" || state === "sounds")) host.mouth.hush();
      is.isClosed = true;
      dropEverything();
    },
  };
}
