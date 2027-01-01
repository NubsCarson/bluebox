// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PickUpRules, toErrorMessage } from "@bluebox/core";
import { virtualMicrophone, whyTheMacCannotCall, type BlueboxStoreHandle, type CallRecord, type PhoneUi } from "@bluebox/phone";
import { inspectVoiceEnvironment, writePrivateFile } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import { audioRouteHelper } from "../commands/call-live.ts";
import { runBlueboxHelper } from "../commands/setup.ts";
import { SOUND_BRIDGE_MISSING } from "../context.ts";
import { readCallerName } from "../first-words.ts";
import { isFetchedLine, onlyIfTheBrainAnswers, openHostedCall, type HostedCall } from "../hosted-call.ts";
import { HostedTrouble, connectHosted, needHostedAccess, notForACall, readPickedVoice, type HostedEngines } from "../hosted.ts";
import type { CliContext } from "../runner.ts";
import { takeTheCall, type TakenCall } from "./line.ts";
import { callerInWords, countTheRings, followTheRings, mayBeTakenAgain, talkedWithCallers, watchTheRings, type SeenCaller } from "./rings.ts";
import { everySentenceThatIsWhole, sentencesOf } from "./sentences.ts";
import { GOODBYE_TO_A_SELLER, LINES_FOR_A_CALLER, TIME_IS_OVER_FOR_A_CALLER } from "./talk.ts";
import { isOnNow, readWishToPickUp, type PickUpWish } from "./wish.ts";
import { cannotComeToThePhone, firstWordsForACaller, type PhoneOwner } from "./words.ts";

const DESK_FILE = "pick-up.pid";
const THE_MOST_COMMON = ["SaysThePersonIsNotThere", "AsksWhoCalls", "AsksWhatItIsAbout", "CannotTell", "CannotDecide", "TakesItDown", "SaysNoToASeller"] as const;
const READ_THE_WISH_AGAIN_MS = 1_000;
const SILENT_DESK_MS = 30_000;
const DESK_STARTS_WITHIN_MS = 30_000;
const LOOK_FOR_THE_DESK_MS = 100;
export const NO_NAME_FOR_CALLERS = 'Bluebox does not know your name yet, and callers hear it first: "Hi, this is Dave\'s phone." Add --for "Dave" once, and Bluebox remembers it.';
export const ONLY_WITH_A_PLAN = "Picking up calls is part of the plan.";
export const THE_FREE_CALL_STAYS = "Your free call stays for a call that you make.";
export const NO_READY_VOICE = "Your account has no ready voice to answer with. Pick one of your voices with --voice.";

export function ownerOf(dataDir: string, { mayTell }: Pick<PickUpWish, "mayTell">): PhoneOwner {
  return { name: readCallerName(dataDir), mayTell };
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It picks up only while it is switched on, and the person can always have the call"
async function onlyWithAPlan(service: Pick<HostedEngines, "money">): Promise<void> {
  const money = await service.money();
  if (PickUpRules.mayPickUpFor(money?.hasPlan === false ? "HasOnlyTheFreeCall" : "HasThePlan")) return;
  throw new HostedTrouble("NO_PLAN", money?.freeCall?.answer === "ItIsThere" ? `${ONLY_WITH_A_PLAN} ${THE_FREE_CALL_STAYS}` : ONLY_WITH_A_PLAN);
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / The caller hears first whose phone it is, and whoever asks is told that it is an AI"
export async function voiceForCallers(dataDir: string, asked: string | undefined, before: string): Promise<string> {
  const wanted = asked ?? before;
  const service = connectHosted(notForACall(needHostedAccess(dataDir)));
  try {
    await onlyWithAPlan(service);
    const voices = await service.voices();
    const named = voices.find(({ id, name }) => id === wanted || name.toLowerCase() === wanted.toLowerCase());
    if (PickUpRules.voiceForPickingUp(named !== undefined) === "TheirOwnVoice" && named !== undefined) return named.id;
    if (asked !== undefined && asked !== "") throw new HostedTrouble("NOT_FOUND", `You have no voice called "${asked}". Your voices: ${voices.map(({ name }) => name).join(", ")}`);
    const ready = voices.filter(({ kind }) => kind === "ready");
    const picked = ready.find(({ id }) => id === readPickedVoice(dataDir)) ?? ready[0];
    if (picked === undefined) throw new HostedTrouble("NOT_FOUND", NO_READY_VOICE);
    return picked.id;
  } finally {
    service.close();
  }
}

export async function getReadyForACaller(dataDir: string, owner: PhoneOwner, voiceId: string, itRingsNow = false): Promise<HostedCall> {
  const { name } = owner;
  const first = { callerName: name, words: firstWordsForACaller(name), asks: false };
  const needed = [
    ...sentencesOf("Says911First", name),
    ...sentencesOf("TellsAtOnce", name),
    ...sentencesOf("Says988First", name),
    `No, ${cannotComeToThePhone(name)}`,
    TIME_IS_OVER_FOR_A_CALLER,
    GOODBYE_TO_A_SELLER,
    ...Object.values(LINES_FOR_A_CALLER),
    ...THE_MOST_COMMON.flatMap((line) => sentencesOf(line, name).slice(0, 1)),
  ];
  const access = notForACall(needHostedAccess(dataDir));
  const others = everySentenceThatIsWhole(name).filter((line) => !itRingsNow || isFetchedLine(access.address, dataDir, line, voiceId));
  const service = connectHosted(access);
  try {
    await onlyWithAPlan(service);
  } finally {
    service.close();
  }
  return openHostedCall({ dataDir, access, voiceId, callerName: name, begin: (service) => onlyIfTheBrainAnswers(service, first), goodbyes: [...new Set([...needed, ...others])] });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readTheMark(dataDir: string): { readonly pid: number; readonly beatAt: number } | undefined {
  const file = path.join(dataDir, DESK_FILE);
  try {
    return { pid: Number(fs.readFileSync(file, "utf8")), beatAt: fs.statSync(file).mtimeMs };
  } catch {
    return undefined;
  }
}

export function deskAtWork(dataDir: string): number | undefined {
  const { pid, beatAt } = readTheMark(dataDir) ?? { pid: 0, beatAt: 0 };
  const isAtWork = Number.isSafeInteger(pid) && pid > 0 && Date.now() - beatAt < SILENT_DESK_MS && isAlive(pid);
  return isAtWork ? pid : undefined;
}

function stillHere(file: string): boolean {
  try {
    fs.utimesSync(file, new Date(), new Date());
    return true;
  } catch {
    return false;
  }
}

function thisProgram(): readonly [string, ...string[]] {
  const installed = (process.env.BLUEBOX_COMMAND ?? "").replace(/^~(?=\/)/, os.homedir());
  return path.isAbsolute(installed) && fs.existsSync(installed) ? [installed] : [process.execPath, process.argv[1] ?? ""];
}

export async function startTheDesk(dataDir: string): Promise<boolean> {
  if (deskAtWork(dataDir) !== undefined) return true;
  const [program, ...first] = thisProgram();
  const desk = spawn(program, [...first, "pick-up", "watch", "--data-dir", dataDir], { detached: true, stdio: "ignore" });
  let hasEnded = false;
  const end = () => {
    hasEnded = true;
  };
  desk.once("error", end);
  desk.once("exit", end);
  desk.unref();
  for (const latest = performance.now() + DESK_STARTS_WITHIN_MS; !hasEnded && performance.now() < latest; await Effect.runPromise(Effect.sleep(Duration.millis(LOOK_FOR_THE_DESK_MS)))) if (deskAtWork(dataDir) !== undefined) return true;
  return deskAtWork(dataDir) !== undefined;
}

function stayAwake(): () => void {
  const awake = spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" });
  awake.once("error", () => undefined);
  awake.unref();
  return () => void awake.kill("SIGTERM");
}

export async function whyThisMacCannotPickUp(dataDir: string): Promise<string | undefined> {
  if (process.platform !== "darwin") return "Only a Mac can pick up the calls to your iPhone.";
  if (readCallerName(dataDir) === "") return NO_NAME_FOR_CALLERS;
  const env = inspectVoiceEnvironment(dataDir);
  const python = process.env.BLUEBOX_VOICE_PYTHON ?? env.venvPython;
  if (![python, env.duplexScript, env.audioRouteBin].every((file) => fs.existsSync(file))) return SOUND_BRIDGE_MISSING;
  const phoneUi: PhoneUi = (args) => runBlueboxHelper(dataDir, args);
  return (await Effect.runPromise(whyTheMacCannotCall(phoneUi)))?.message;
}

export interface DeskOptions {
  readonly store: BlueboxStoreHandle;
  readonly ctx: CliContext;
  readonly onTaken?: (call: TakenCall) => void;
  readonly isStopped?: () => boolean;
}

export type DeskEnd = "switched-off" | "another-desk" | "no-helper" | "not-allowed";

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It picks up only while it is switched on, and the person can always have the call"
export async function keepPickingUp({ store, ctx, onTaken, isStopped }: DeskOptions): Promise<DeskEnd> {
  const { dataDir } = store;
  const other = deskAtWork(dataDir);
  if (other !== undefined && other !== process.pid) return "another-desk";
  const pidFile = path.join(dataDir, DESK_FILE);
  const say = (text: string) => {
    if (text !== "") (ctx.json ? ctx.io.writeErr : ctx.io.writeOut)(`[bluebox] ${text}\n`);
  };
  const env = inspectVoiceEnvironment(dataDir);
  const phoneUi: PhoneUi = (args) => runBlueboxHelper(dataDir, args);
  let wish = readWishToPickUp(dataDir);
  let readAt = performance.now();
  let calls: readonly CallRecord[] = [];
  let isBusy = false;
  let ready: Promise<HostedCall> | undefined;
  let end: DeskEnd = "switched-off";
  let talking: Promise<void> | undefined;
  let isAtWork = false;
  let isReplaced = false;
  const isMine = () => readTheMark(dataDir)?.pid === process.pid;

  const begin = () => {
    isAtWork = true;
    writePrivateFile(pidFile, `${String(process.pid)}\n`);
    say("Waiting for calls.");
  };

  const beat = () => {
    if (!isAtWork) return;
    isReplaced ||= !isMine() || !stillHere(pidFile);
  };

  const readAgain = async (): Promise<void> => {
    if (performance.now() - readAt < READ_THE_WISH_AGAIN_MS) return;
    readAt = performance.now();
    beat();
    wish = readWishToPickUp(dataDir);
    isBusy = (await Effect.runPromise(store.readAudioRouteLease().pipe(Effect.catch(() => Effect.succeed(undefined))))) !== undefined;
  };

  const ringsNow = countTheRings(dataDir);
  const getReady = (): Promise<HostedCall> => {
    ringsNow.gotReady();
    return getReadyForACaller(dataDir, ownerOf(dataDir, wish), wish.voiceId, true);
  };

  const rings = watchTheRings({
    wish: () => wish,
    isBusy: () => isBusy || talking !== undefined,
    mayBeTaken: (caller) => mayBeTakenAgain(caller, calls, Date.now()) && (ready !== undefined || ringsNow.mayGetReady()),
  });

  const letItGo = () => {
    void ready?.then((hosted) => hosted.close()).catch(() => undefined);
    ready = undefined;
  };

  const take = async (caller: SeenCaller): Promise<void> => {
    const hosted = ready ?? getReady();
    ready = undefined;
    try {
      const route = audioRouteHelper(env.audioRouteBin);
      const [service, outputDevice] = await Promise.all([hosted, Effect.runPromise(virtualMicrophone(route))]);
      try {
        const taken = await takeTheCall(
          {
            store,
            dataDir,
            ctx,
            owner: ownerOf(dataDir, wish),
            talkedToday: talkedWithCallers(calls, Date.now()),
            phoneUi,
            route,
            outputDevice,
            pythonBin: process.env.BLUEBOX_VOICE_PYTHON ?? env.venvPython,
            duplexScript: env.duplexScript,
            audioTapBin: env.audioTapBin,
            say,
          },
          caller,
          service,
          rings.isStillRinging,
        );
        if (taken === undefined) return;
        say(`${taken.message.isUrgent ? "URGENT. " : ""}${taken.message.line}`);
        onTaken?.(taken);
      } finally {
        service.close();
      }
    } catch (cause: unknown) {
      say(`Bluebox did not pick up. ${toErrorMessage(cause)}`);
    }
  };

  const sleepsAgain = stayAwake();
  try {
    const isOver = () => isStopped?.() === true || ((isReplaced || !isOnNow(wish, Date.now())) && talking === undefined);
    const follow = () => followTheRings({
      dataDir,
      isOver,
      onBlind: (why) => {
        end = why;
      },
      onTurn: () => void readAgain(),
      onLook: (seen) => {
        if (!isAtWork) begin();
        const news = rings.look(seen, Date.now());
        if (news.kind === "rings") {
          say(`${callerInWords(news.caller)} is calling.${news.mayBecomeOurs ? "" : " This one is yours."}`);
          if (!news.mayBecomeOurs) return;
          void Effect.runPromise(store.listAllCalls().pipe(Effect.catch(() => Effect.succeed([])))).then((all) => {
            calls = all;
          });
          ready ??= getReady();
          ready.catch(() => undefined);
        }
        if (news.kind === "gone" && talking === undefined) letItGo();
        if (news.kind === "take-it" && talking === undefined) {
          talking = take(news.caller).finally(() => {
            talking = undefined;
          });
        }
      },
    });
    do {
      await follow();
      await talking;
      wish = readWishToPickUp(dataDir);
    } while (end === "switched-off" && !isOver());
    return isReplaced && end === "switched-off" ? "another-desk" : end;
  } finally {
    letItGo();
    sleepsAgain();
    if (isMine()) fs.rmSync(pidFile, { force: true });
  }
}
