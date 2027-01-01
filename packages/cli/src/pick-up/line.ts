// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It picks up only while it is switched on, and the person can always have the call"
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { PickUpRules, toErrorMessage, tryParseJsonRecord } from "@bluebox/core";
import { audioToGiveBack, closeFailedWindows, lookForMacCall, type BlueboxStoreHandle, type PhoneUi, type RouteHelper } from "@bluebox/phone";
import { Duration, Effect } from "effect";
import {
  acquireLiveCallLifecycle,
  borrowMicrophone,
  buildLiveDuplexArgs,
  closeMacLine,
  newMacLine,
  readAudioRoute,
  releaseLiveCallLifecycle,
  silenceVoice,
  soundsLikeACall,
  untilVoiceEnds,
  writeToVoice,
} from "../commands/call-live.ts";
import { MONEY_RAN_OUT_OUTCOME, STOP_SIGNALS, THEY_HUNG_UP_OUTCOME, TOO_LONG_OUTCOME, TROUBLE_OUTCOME, recordCallTrouble, watchCallStop } from "../context.ts";
import type { HostedCall } from "../hosted-call.ts";
import { isOutOfMoney } from "../hosted.ts";
import { envForTheBridge, type CliContext } from "../runner.ts";
import { writeTheMessage, type Message, type SpokenTurn } from "./message.ts";
import { callerInWords, calledFrom, isForThePerson, readWhatRings, type SeenCaller } from "./rings.ts";
import { TIME_IS_OVER_FOR_A_CALLER, talkWithACaller, type CallerTalk, type LineOfACaller } from "./talk.ts";
import { isOnNow, readWishToPickUp } from "./wish.ts";
import type { PhoneOwner } from "./words.ts";

const LOOK_MS = 350;
const LOOKS_UNTIL_THEY_ARE_GONE = 3;
const BRIDGE_IS_READY_WITHIN_MS = 6_000;
const LINE_OPENS_WITHIN_MS = 10_000;
const SOUND_COMES_WITHIN_MS = 4_000;
const SOUND_LOOK_MS = 120;
const MESSAGE_WITHIN_MS = 15_000;
const HAND_OVER = "handOver";

export interface PickUpLine {
  readonly store: BlueboxStoreHandle;
  readonly dataDir: string;
  readonly ctx: CliContext;
  readonly owner: PhoneOwner;
  readonly talkedToday: number;
  readonly phoneUi: PhoneUi;
  readonly route: RouteHelper;
  readonly outputDevice: string;
  readonly pythonBin: string;
  readonly duplexScript: string;
  readonly audioTapBin: string;
  readonly say: (text: string) => void;
}

export interface TakenCall {
  readonly callId: string;
  readonly message: Message;
  readonly wasHandedOver: boolean;
}

export function askForTheCall(store: BlueboxStoreHandle, callId: string): Promise<void> {
  return Effect.runPromise(store.noteOnCall(callId, { [HAND_OVER]: 1 }).pipe(Effect.catch(() => Effect.void)));
}

async function pause(ms: number): Promise<void> {
  await Effect.runPromise(Effect.sleep(Duration.millis(ms)));
}

async function until(isTrue: () => boolean | Promise<boolean>, mostMs: number, stepMs = SOUND_LOOK_MS): Promise<boolean> {
  for (const end = performance.now() + mostMs; !(await isTrue()); await pause(stepMs)) if (performance.now() > end) return false;
  return true;
}

async function wantsToTakeOver(store: BlueboxStoreHandle, callId: string): Promise<boolean> {
  const record = await Effect.runPromise(store.getCallRecord(callId).pipe(Effect.catch(() => Effect.succeed(undefined))));
  return tryParseJsonRecord(record?.metadataJson ?? "")?.[HAND_OVER] === 1;
}

function createState() {
  let now = PickUpRules.initial;
  return {
    line: () => now.line,
    hasTheMicrophone: () => now.hasTheMicrophone,
    move: (event: Parameters<typeof PickUpRules.step>[1]): boolean => {
      if (!PickUpRules.enabled(now, event)) return false;
      now = PickUpRules.step(now, event);
      return true;
    },
  };
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It picks up only while it is switched on, and the person can always have the call"
export async function takeTheCall(host: PickUpLine, caller: SeenCaller, hosted: HostedCall, isStillRinging: () => boolean): Promise<TakenCall | undefined> {
  const { store, ctx, owner, phoneUi, route, say } = host;
  const before = await Effect.runPromise(audioToGiveBack(route, await readAudioRoute(route), host.outputDevice));
  const callId = `call-in-${String(Date.now())}`;
  const destination = calledFrom(caller);
  const objective = `${callerInWords(caller)} called ${owner.name}'s phone, and Bluebox picked up.`;
  const call = { store, callId, destination, voiceId: hosted.voiceId, objective };
  const lifecycle = await acquireLiveCallLifecycle({ ...call, outputDevice: host.outputDevice, prevRoute: before });
  if (!lifecycle.ok) {
    say(lifecycle.result.ok ? "" : lifecycle.result.message);
    return undefined;
  }
  await Effect.runPromise(store.noteOnCall(callId, { pickedUp: 1 }).pipe(Effect.catch(() => Effect.void)));

  const state = createState();
  state.move({ type: "switchOn" });
  state.move({ type: "itRings" });
  const line = newMacLine({ store, callId, phoneUi, route, warn: (text) => ctx.io.writeErr(text) });
  const microphone = borrowMicrophone(ctx, route, before, host.outputDevice);
  const turns: SpokenTurn[] = [];
  let duplex: ChildProcess | null = null;
  let talk: CallerTalk | undefined;
  let isBridgeReady = false;
  let isOver = false;
  let wasHandedOver = false;
  let outcome = "completed";
  let stoppedBy = "";
  let ending: Promise<void> | undefined;
  let talksSince: number | undefined;

  const talksSeconds = () => (talksSince === undefined ? 0 : Math.floor((performance.now() - talksSince) / 1000));

  const noteTheTalk = async (): Promise<void> => {
    if (talksSince === undefined) return;
    const talkedSeconds = talksSeconds() + 1;
    talksSince = undefined;
    await Effect.runPromise(store.noteOnCall(callId, { talkedSeconds }).pipe(Effect.catch(() => Effect.void)));
  };

  const endTheTalk = (why: string, hangsUp = state.line() !== "ThePersonHasIt"): Promise<void> => {
    ending ??= (async () => {
      isOver = true;
      say(`The call is over (${why}).`);
      await noteTheTalk();
      await silenceVoice(duplex);
      if (line.endSeen && hangsUp) await closeMacLine(line);
      await microphone.giveBack();
      state.move({ type: "lineIsClosed" });
    })();
    return ending;
  };

  // spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It picks up only while it is switched on, and the person can always have the call"
  const handOver = async (): Promise<void> => {
    if (ending !== undefined || !state.move({ type: "handOver" })) return;
    wasHandedOver = true;
    talk?.fallSilent();
    await noteTheTalk();
    await silenceVoice(duplex);
    await microphone.giveBack();
    await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnSystem", text: `${owner.name} took over.` }).pipe(Effect.catch(() => Effect.void)));
    say("The call is yours. Talk into your Mac.");
  };

  const onSignal = () => {
    if (state.line() === "ThePersonHasIt") isOver = true;
    else void endTheTalk("Bluebox was stopped");
  };
  for (const name of STOP_SIGNALS) process.on(name, onSignal);
  const stopWatching = watchCallStop(
    store,
    () => callId,
    (signal) => {
      stoppedBy = signal.reason;
      line.hungUpByHand ||= signal.hungUpByHand;
      void endTheTalk(signal.reason, true);
    },
    { sayGoodbye: () => talk?.leave(TIME_IS_OVER_FOR_A_CALLER), hangUp: () => void endTheTalk(TOO_LONG_OUTCOME) },
  );

  const startTheBridge = async (): Promise<boolean> => {
    const args = buildLiveDuplexArgs({
      duplexScript: host.duplexScript,
      options: { to: destination, voiceId: hosted.voiceId, objective, blueboxUrl: "", dataDir: host.dataDir, dryRun: false, autoUi: true, outputDevice: host.outputDevice },
      audioTapBin: host.audioTapBin,
      voiceId: hosted.voiceId,
      callId,
      isBridge: true,
    });
    const bridge = spawn(host.pythonBin, args, { stdio: ["pipe", "pipe", "pipe"], env: envForTheBridge(host.dataDir) });
    duplex = bridge;
    bridge.stdin.on("error", () => undefined);
    let hasEnded = false;
    void untilVoiceEnds(bridge, ctx).then(() => {
      hasEnded = true;
      if (state.line() === "WeTalk") void endTheTalk("the sound stopped");
    });
    createInterface({ input: bridge.stdout }).on("line", (row) => {
      const event = tryParseJsonRecord(row) as LineOfACaller | undefined;
      if (event?.type === "ready") isBridgeReady = true;
      if (event !== undefined) talk?.take(event);
    });
    bridge.stderr.on("data", (part: Buffer) => ctx.io.writeErr(`[duplex] ${part.toString("utf8")}`));
    return until(() => isBridgeReady || hasEnded, BRIDGE_IS_READY_WITHIN_MS).then(() => isBridgeReady);
  };

  // spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It picks up only while it is switched on, and the person can always have the call"
  const isStillOurs = (isBusy: boolean): boolean => {
    const wish = readWishToPickUp(host.dataDir);
    const move = PickUpRules.ringMove(isOnNow(wish, Date.now()), isBusy, isForThePerson(caller, wish), wish.rings, wish.rings * PickUpRules.secondsARing);
    return isStillRinging() && move === "PickItUp";
  };

  const pressAnswer = async (): Promise<boolean> => {
    const seen = readWhatRings(await phoneUi(["incoming"]));
    const isBusy = seen === undefined || seen.aCallRuns || seen.somebodyTalks;
    if (!isStillOurs(isBusy)) {
      if (isStillRinging()) say("Bluebox did not pick up. It was switched off, or you were busy on this Mac, before it could answer.");
      return false;
    }
    if (!state.move({ type: "pressAnswer" })) return false;
    await microphone.take();
    if (!isStillOurs(isBusy)) return false;
    await Effect.runPromise(store.markAudioLeaseNeedsHangup(callId));
    const pressed = await phoneUi(["press", "--action", "answer", "--caller", caller.shown]);
    return pressed?.ok === true;
  };

  const lineIsOpen = async (): Promise<boolean> => {
    line.endSeen ||= readWhatRings(await phoneUi(["incoming"]))?.aCallRuns === true;
    return line.endSeen;
  };

  const watchTheLine = async (): Promise<void> => {
    let looksWithoutEnd = 0;
    let saidThatItIsLong = false;
    while (!isOver) {
      const { sign } = await Effect.runPromise(lookForMacCall(phoneUi));
      looksWithoutEnd = sign === "nothing" || sign === "banner" ? looksWithoutEnd + 1 : 0;
      if (looksWithoutEnd >= LOOKS_UNTIL_THEY_ARE_GONE) {
        outcome = THEY_HUNG_UP_OUTCOME;
        await endTheTalk(outcome);
        return;
      }
      if (await wantsToTakeOver(store, callId)) await handOver();
      if (!saidThatItIsLong && !wasHandedOver && (PickUpRules.takenCallIsTooLong(talksSeconds()) || PickUpRules.timeForCallersIsUp(host.talkedToday, talksSeconds()))) {
        saidThatItIsLong = true;
        outcome = TOO_LONG_OUTCOME;
        talk?.leave(TIME_IS_OVER_FOR_A_CALLER);
      }
      await pause(LOOK_MS);
    }
  };

  const beginTheTalk = (): CallerTalk =>
    talkWithACaller({
      hosted,
      owner,
      caller: { showsANumber: caller.kind === "Number", name: caller.kind === "Name" ? caller.shown : "" },
      send: (message) => writeToVoice(duplex, message),
      isOver: () => isOver || wasHandedOver,
      hangUp: () => void endTheTalk("goodbye"),
      wrote: (turn) => {
        turns.push(turn);
        say(`[${turn.who}] ${turn.text}`);
        void Effect.runPromise(store.recordCallTurn({ callId, speaker: turn.who === "Caller" ? "TurnCaller" : "TurnAgent", text: turn.text })).catch(() => undefined);
      },
      progress: say,
      onTrouble: (cause, endsTheCall) => {
        void recordCallTrouble(store, callId, cause);
        ctx.io.writeErr(`[bluebox] ${toErrorMessage(cause)}\n`);
        if (endsTheCall) outcome = isOutOfMoney(cause) ? MONEY_RAN_OUT_OUTCOME : TROUBLE_OUTCOME;
      },
    });

  let isTaken = false;
  try {
    const isReady = await startTheBridge();
    if (!isReady) say("Bluebox did not pick up, because its sound did not start.");
    const isPressed = isReady && (await pressAnswer());
    const pressedAt = performance.now();
    if (isPressed && (await until(lineIsOpen, LINE_OPENS_WITHIN_MS, LOOK_MS)) && state.move({ type: "beginToTalk" })) {
      isTaken = true;
      talksSince = performance.now();
      say(`Picked up. ${callerInWords(caller)} is on the line.`);
      const conversation = beginTheTalk();
      talk = conversation;
      const hasSound = await until(async () => isOver || (await soundsLikeACall(route)), SOUND_COMES_WITHIN_MS);
      say(`The line ${hasSound ? "has sound" : "gave no sign of sound"} ${String(Math.round(performance.now() - pressedAt))} ms after Answer.`);
      conversation.open();
      await watchTheLine();
    }
    await endTheTalk(isTaken ? outcome : "nobody was answered");
  } finally {
    await endTheTalk("ended");
    stopWatching();
    for (const name of STOP_SIGNALS) process.off(name, onSignal);
    await releaseLiveCallLifecycle({ ...call, turnCount: turns.length, stoppedBy: isTaken ? stoppedBy : "not picked up", overOutcome: outcome, microphoneProblem: microphone.problem() });
    await Effect.runPromise(closeFailedWindows(phoneUi));
  }
  if (!isTaken) {
    await Effect.runPromise(store.forgetCall(callId).pipe(Effect.catch(() => Effect.succeed(false))));
    return undefined;
  }

  const shown = callerInWords(caller);
  const seems = talk?.seems();
  const message = await Effect.runPromise(
    Effect.tryPromise(() => writeTheMessage(hosted, owner, shown, turns, seems)).pipe(
      Effect.timeout(Duration.millis(MESSAGE_WITHIN_MS)),
      Effect.catch(() => Effect.promise(() => writeTheMessage({ think: () => Promise.reject(new Error("too late")) }, owner, shown, turns, seems))),
    ),
  );
  await Effect.runPromise(
    store.noteOnCall(callId, { ending: message.ending, answer: message.line, proof: message.proof, came: message.came, urgent: message.isUrgent ? 1 : 0, noteUntil: null }).pipe(Effect.catch(() => Effect.void)),
  );
  return { callId, message, wasHandedOver };
}
