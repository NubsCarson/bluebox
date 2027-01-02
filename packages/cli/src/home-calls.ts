// spec/console/calls.md, "Story: Call somebody from my own phone"; spec/console/calls.md, "Story: Get Bluebox ready to call"
import fs from "node:fs";
import path from "node:path";
import {
  AgentRules,
  CLOUD_ADDRESS,
  CLOUD_REFUSALS,
  Call,
  FREE_CALL_IS_USED,
  FREE_TRIES_ARE_USED,
  NOT_A_MAC,
  firstSentence,
  base64Encode,
  isRecord,
  toErrorMessage,
  tryParseJsonRecord,
  type ConsoleCallEnd,
  type FreeCallView,
  type Policy,
  type RefusalCode,
} from "@bluebox/core";
import { HELPER_TOO_OLD_MESSAGE, isIPhoneTrouble, whyTheMacCannotCall, type ApprovalDesk, type BlueboxStoreHandle, type CallRecord } from "@bluebox/phone";
import { readTextIfExists, writePrivateFile } from "@bluebox/voice";
import { Effect } from "effect";
import { writeCallNote } from "./call-note.ts";
import { isSafeCloudAddress } from "./cloud-address.ts";
import { DEFAULT_BLUEBOX_URL, runLiveCallCommand, takePreparedCall } from "./commands/call-live.ts";
import {
  CALL_WAS_CANCELLED,
  FREE_CALL_OVER_OUTCOME,
  MONEY_RAN_OUT_OUTCOME,
  NOBODY_CAME,
  NOBODY_PICKED_UP_OUTCOME,
  NOBODY_PRESSED_CALL,
  THEY_HUNG_UP_OUTCOME,
  TOO_LONG_OUTCOME,
  TROUBLE_OUTCOME,
} from "./context.ts";
import { runBlueboxHelper } from "./commands/setup.ts";
import { readCallerName, type FirstWords } from "./first-words.ts";
import { sayWhatWasNotSaidYet } from "./free-call.ts";
import { LINE_DEAD_OUTCOME, MENU_ENDED_OUTCOME } from "./hold/keeper.ts";
import { fetchOpening, forgetFetchedLines, pickVoice } from "./hosted-call.ts";
import {
  HostedTrouble,
  NOT_SAFE_MESSAGE,
  connectHosted,
  forgetHostedKey,
  hostedAddress,
  isBlueboxKey,
  needHostedAccess,
  readHostedAccess,
  readPickedVoice,
  saveHostedKey,
  type HostedAccess,
} from "./hosted.ts";
import type { CliContext, CommandResult } from "./runner.ts";
import { fingerprintOfThisMac } from "./this-mac.ts";

const NAMES_FILE = "names.json";
const IPHONE_FILE = "iphone-ready";
const SHOWN_IN_A_TEST = "you";
export const CANNOT_HANG_UP_WORDS =
  "Nobody was called, because your Mac does not let Bluebox hang up. Switch Bluebox on again under System Settings, Privacy & Security, Accessibility.";
export const HELPER_TOO_OLD_WORDS = "Nobody was called, because a part of Bluebox on this Mac is too old to hang up. Install Bluebox again, then call.";
export const WHO_IS_IT_FOR_WORDS = "Nobody was called. First tell Bluebox your name: the other side hears for whom it calls.";

const LINE_IS_BUSY = { ok: false, error: "audio_lease_busy", message: "Another call is using this Mac's phone line. End it first." } as const;
export const NOBODY_CALLED_FROM_HERE = { ok: false, error: "not_a_mac", message: `Nobody was called. ${NOT_A_MAC}` } as const;
const NOT_READY_WORDS: Readonly<Record<string, string>> = {
  NO_KEY: "Connect this Mac with your account first.",
  SIGN_IN: "This Mac is not connected with your account any more. Connect it again.",
  NO_VOICE: `You have no voice yet. Make one on ${CLOUD_ADDRESS}/voice first.`,
  NO_ANSWER: "Bluebox did not answer. Check your internet, then try again.",
};

export interface HomeAccount {
  readonly lastFour: string | null;
  readonly voice: string | null;
  readonly left: number | null;
  readonly problem: string | null;
  readonly freeCall: FreeCallView | null;
}

export type HomeAnswer<A> = { readonly ok: true; readonly gives: A } | { readonly ok: false; readonly error: string; readonly message: string };

export interface HowItStarted {
  readonly approvals?: ApprovalDesk;
  readonly first?: FirstWords;
  readonly startedBy?: Policy.StartedBy;
  readonly startedAfterStop?: string;
  readonly isJudged?: boolean;
}

export interface HomeCalls {
  readonly account: () => Promise<HomeAccount>;
  readonly saveKey: (key: string) => Promise<HomeAnswer<HomeAccount>>;
  readonly forgetKey: () => Promise<HomeAccount>;
  readonly testCall: () => Promise<HomeAnswer<{ readonly said: string; readonly sound: string }>>;
  readonly dial: (callId: string, how?: HowItStarted) => Promise<HomeAnswer<null>>;
  readonly mayCallNow: () => Promise<HomeAnswer<{ readonly isFree: boolean }>>;
  readonly untilOver: () => Promise<void>;
  readonly untilNoted: () => Promise<void>;
  readonly waitForAtTheEnd: (work: Promise<unknown>) => void;
  readonly close: () => Promise<void>;
}

export interface SavedName {
  readonly number: string;
  readonly name: string;
  readonly town: string;
}

export function readSavedNames(dataDir: string): readonly SavedName[] {
  const saved = tryParseJsonRecord(readTextIfExists(path.join(dataDir, NAMES_FILE)) ?? "") ?? {};
  return Object.entries(saved).flatMap(([number, kept]) => {
    const { name, town } = isRecord(kept) ? kept : { name: kept, town: "" };
    return typeof name === "string" ? [{ number, name, town: typeof town === "string" ? town : "" }] : [];
  });
}

export function readNames(dataDir: string): Readonly<Record<string, string>> {
  return Object.fromEntries(readSavedNames(dataDir).map(({ number, name }) => [number, name]));
}

// spec/call/errand.md, "Story: Say who, what and go, and read one answer / A name from last time stands for a place only in its own town"
export function nameNumber(dataDir: string, number: string, name: string, town = ""): void {
  const before = readSavedNames(dataDir);
  const where = town || (before.find((saved) => saved.number === number)?.town ?? "");
  const kept = [...before.filter((saved) => saved.number !== number), ...(name === "" ? [] : [{ number, name, town: where }])];
  writePrivateFile(path.join(dataDir, NAMES_FILE), JSON.stringify(Object.fromEntries(kept.map((saved) => [saved.number, saved.town === "" ? saved.name : { name: saved.name, town: saved.town }]))));
}

export function forgetNames(dataDir: string): void {
  fs.rmSync(path.join(dataDir, NAMES_FILE), { force: true });
}

export function rememberTheIPhone(dataDir: string): void {
  writePrivateFile(path.join(dataDir, IPHONE_FILE), "yes\n");
}

export function isTheIPhoneReady(dataDir: string, calls: readonly CallRecord[]): boolean {
  return calls.some(({ mode, turnCount }) => mode === "MacContinuity" && turnCount > 0) || readTextIfExists(path.join(dataDir, IPHONE_FILE)) !== undefined;
}

export function describeCallEnds(calls: readonly CallRecord[], stranded: readonly CallRecord[]): Readonly<Record<string, ConsoleCallEnd>> {
  const endOf = ({ status, outcome }: CallRecord): ConsoleCallEnd => {
    if ([THEY_HUNG_UP_OUTCOME, LINE_DEAD_OUTCOME, MENU_ENDED_OUTCOME].includes(outcome)) return "TheyHungUp";
    if (outcome.endsWith(NOBODY_PICKED_UP_OUTCOME)) return "NoAnswer";
    if (isIPhoneTrouble(outcome)) return "NoPhone";
    if (outcome.endsWith(NOBODY_CAME)) return "NobodyCame";
    if (outcome.endsWith(NOBODY_PRESSED_CALL) || outcome.endsWith(CALL_WAS_CANCELLED)) return "NotPressed";
    if (outcome === TOO_LONG_OUTCOME) return "TooLong";
    if (outcome.startsWith(MONEY_RAN_OUT_OUTCOME)) return "NoMoney";
    if (outcome.startsWith(FREE_CALL_OVER_OUTCOME)) return "FreeCallOver";
    if (status === "CallCompleted" && !outcome.startsWith(TROUBLE_OUTCOME)) return "SaidGoodbye";
    return status === "CallKilled" || status === "CallEnded" ? "YouHungUp" : "Failed";
  };
  return Object.fromEntries([
    ...calls.filter(({ status }) => Call.isTerminalCall(status)).map((record) => [record.callId, endOf(record)] as const),
    ...stranded.map(({ callId }) => [callId, "MaybeOnTheLine"] as const),
  ]);
}

// spec/core/plans.md, "Story: See what hosting costs / The first call is free, and after it a plan pays"
function whyNoFreeCall(freeCall: FreeCallView | null): string | null {
  if (freeCall === null) return "NO_PLAN";
  return { ItIsThere: null, ItIsUsedUp: "NO_PLAN", TheTriesAreUsed: "NO_PLAN", NoFreeCalls: "NO_PLAN", UsedUpForToday: "FREE_LIMIT", TooManyAtOnce: "FREE_BUSY" }[freeCall.answer];
}

export function whyNobodyPays({ lastFour, problem, left }: HomeAccount): string | null {
  return lastFour === null && problem === null ? "NO_KEY" : (problem ?? (left !== null && left <= 0 ? "NO_MONEY" : null));
}

function refusalOf(cause: unknown): { readonly ok: false; readonly error: string; readonly message: string } {
  return { ok: false, error: cause instanceof HostedTrouble ? cause.code : "failed", message: toErrorMessage(cause) };
}

export function kindRefusal(cause: unknown): { readonly ok: false; readonly error: string; readonly message: string } {
  const refused = refusalOf(cause);
  return { ...refused, message: NOT_READY_WORDS[refused.error] ?? refused.message };
}

export function createHomeCalls(options: {
  readonly store: BlueboxStoreHandle;
  readonly approvals: ApprovalDesk;
  readonly ctx: CliContext;
  readonly say: (line: string) => void;
}): HomeCalls {
  const { store, approvals } = options;
  const { dataDir } = store;
  let running: Promise<unknown> | undefined;
  let writing: Promise<unknown> = Promise.resolve();
  let last: Promise<unknown> = Promise.resolve();
  const closing = new AbortController();

  const lookAt = async (access: HostedAccess): Promise<HomeAccount> => {
    const service = connectHosted(access);
    const lastFour = access.key.slice(-4);
    try {
      const [voices, money] = await Promise.all([service.voices(), service.money()]);
      const freeCall = money?.hasPlan === false ? money.freeCall : null;
      const left = freeCall?.answer === "ItIsThere" ? null : (money?.left ?? null);
      if (voices.length === 0) return { lastFour, voice: null, left, problem: "NO_VOICE", freeCall };
      const problem = money?.hasPlan === false ? whyNoFreeCall(freeCall) : null;
      return { lastFour, voice: pickVoice(voices, "", readPickedVoice(dataDir)).name, left, problem, freeCall };
    } catch (cause: unknown) {
      return { lastFour, voice: null, left: null, problem: refusalOf(cause).error, freeCall: null };
    } finally {
      service.close();
    }
  };

  const account = async (): Promise<HomeAccount> => {
    try {
      await sayWhatWasNotSaidYet(store);
      const access = readHostedAccess(dataDir);
      return access === undefined ? { lastFour: null, voice: null, left: null, problem: null, freeCall: null } : await lookAt(access);
    } catch (cause: unknown) {
      return { lastFour: null, voice: null, left: null, problem: refusalOf(cause).error, freeCall: null };
    }
  };

  const ctx: CliContext = {
    ...options.ctx,
    json: false,
    io: { writeOut: () => undefined, writeErr: options.say },
  };

  const whyNotDialed = (result: CommandResult): { readonly ok: false; readonly error: string; readonly message: string } => {
    if (result.ok) return { ok: false, error: "failed", message: "The call was over before it began." };
    const reason = isRecord(result.data) && typeof result.data.reason === "string" ? result.data.reason : "failed";
    if (reason === "no_name") return { ok: false, error: reason, message: WHO_IS_IT_FOR_WORDS };
    if (reason !== "cannot_hang_up") return { ok: false, error: reason, message: result.message };
    return { ok: false, error: reason, message: result.message.includes(HELPER_TOO_OLD_MESSAGE) ? HELPER_TOO_OLD_WORDS : CANNOT_HANG_UP_WORDS };
  };

  return {
    account,
    saveKey: async (given) => {
      const key = given.trim();
      if (!isBlueboxKey(key)) return { ok: false, error: "SIGN_IN", message: "This is not a Bluebox key." };
      const access = { address: hostedAddress(), key, mac: fingerprintOfThisMac(dataDir) };
      if (!isSafeCloudAddress(access.address)) return { ok: false, error: "failed", message: NOT_SAFE_MESSAGE };
      const seen = await lookAt(access);
      if (seen.problem === "SIGN_IN" || seen.problem === "NO_ANSWER") return { ok: false, error: seen.problem, message: "The key was not saved." };
      saveHostedKey(dataDir, access);
      return { ok: true, gives: seen };
    },
    forgetKey: () => {
      forgetHostedKey(dataDir);
      forgetFetchedLines(dataDir);
      return account();
    },
    testCall: async () => {
      try {
        const said = firstSentence(readCallerName(dataDir) || SHOWN_IN_A_TEST);
        const wav = await fetchOpening(dataDir, needHostedAccess(dataDir), said);
        return { ok: true, gives: { said, sound: base64Encode(wav) } };
      } catch (cause: unknown) {
        return refusalOf(cause);
      }
    },
    mayCallNow: async () => {
      if (AgentRules.whereItGoesOn(process.platform === "darwin") === "TheirMac") return NOBODY_CALLED_FROM_HERE;
      if (running !== undefined) return LINE_IS_BUSY;
      const seen = await account();
      const trouble = whyNobodyPays(seen);
      const freeCall = seen.freeCall?.answer;
      if (trouble === "NO_PLAN" && (freeCall === "ItIsUsedUp" || freeCall === "TheTriesAreUsed")) return { ok: false, error: trouble, message: `Nobody was called. ${freeCall === "ItIsUsedUp" ? FREE_CALL_IS_USED : FREE_TRIES_ARE_USED}` };
      if (trouble !== null) return { ok: false, error: trouble, message: `Nobody was called. ${NOT_READY_WORDS[trouble] ?? (trouble in CLOUD_REFUSALS ? CLOUD_REFUSALS[trouble as RefusalCode].message : "Try again.")}` };
      const why = await Effect.runPromise(whyTheMacCannotCall((args) => runBlueboxHelper(dataDir, args)));
      return why === undefined ? { ok: true, gives: { isFree: freeCall === "ItIsThere" } } : whyNotDialed({ ok: false, exitCode: 1, message: why.message, data: { reason: why.reason } });
    },
    untilOver: async () => {
      await running;
    },
    untilNoted: async () => {
      await writing;
    },
    waitForAtTheEnd: (work) => {
      last = Promise.all([last, work]);
    },
    dial: async (callId, { approvals: desk = approvals, first, startedBy = "ThePerson", startedAfterStop = store.lastStop(), isJudged = false }: HowItStarted = {}) => {
      if (running !== undefined) return LINE_IS_BUSY;
      if (closing.signal.aborted) return { ok: false, error: "failed", message: "Nobody was called, because Bluebox is closing." };
      const prepared = takePreparedCall(store, callId);
      if (!prepared.ok) return { ok: false, error: "action_rejected", message: prepared.message };
      if (prepared.options.mode !== "MacContinuity") return { ok: false, error: "not_available", message: "Only calls over your own iPhone start from this page." };
      const isUnchanged = prepared.options.prepared?.unchanged ?? (() => false);
      return new Promise((resolve) => {
        const call = runLiveCallCommand(
          store,
          {
            blueboxUrl: DEFAULT_BLUEBOX_URL,
            dataDir,
            dryRun: false,
            autoUi: true,
            ...prepared.options,
            prepared: { callId, unchanged: () => !closing.signal.aborted && isUnchanged() },
            onPlaced: () => resolve({ ok: true, gives: null }),
            startedBy,
            startedAfterStop,
            isJudged,
            ...(first === undefined ? {} : { first }),
          },
          { ...ctx, makeApprovalDesk: () => desk },
        ).then(
          (result) => {
            options.say(result.ok ? `${result.lines?.join("\n") ?? ""}\n` : `${result.message}\n`);
            resolve(whyNotDialed(result));
          },
          (cause: unknown) => {
            options.say(`${toErrorMessage(cause)}\n`);
            resolve(refusalOf(cause));
          },
        );
        running = call.finally(() => {
          running = undefined;
          writing = writing.then(() => writeCallNote({ store, callId, access: () => readHostedAccess(dataDir), signal: closing.signal }));
        });
      });
    },
    close: async () => {
      closing.abort();
      await running;
      await writing;
      await last;
    },
  };
}
