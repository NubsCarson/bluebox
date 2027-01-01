// spec/cloud/free.md, "Story: Try one real call before I pay"
import { Call, tryParseJsonRecord, type FreeCallNote } from "@bluebox/core";
import type { BlueboxStoreHandle, CallRecord } from "@bluebox/phone";
import { Effect } from "effect";
import { FREE_CALL_OVER_OUTCOME, MONEY_RAN_OUT_OUTCOME, TROUBLE_OUTCOME } from "./context.ts";
import { HostedTrouble, connectHosted, isOutOfMoney, readHostedAccess, type HostedAccess } from "./hosted.ts";

export const FREE_CALL_GOODBYE = "I have to hang up now. Thank you for your time, and goodbye.";
export const FREE_FOR_ONE_PLACE = "Your free call was for one place.";
const REPORT_MS = 5_000;
const CALLS_LOOKED_AT = 20;

const IS_FREE = "this call is free";

export const MARK_AS_FREE = { free: IS_FREE } as const;
export const NOT_FREE_AFTER_ALL = { free: null } as const;

export function whyItEnded(cause: unknown): string {
  if (cause instanceof HostedTrouble && cause.code === "FREE_OVER") return FREE_CALL_OVER_OUTCOME;
  return isOutOfMoney(cause) ? MONEY_RAN_OUT_OUTCOME : TROUBLE_OUTCOME;
}

function marksIn({ metadataJson }: Pick<CallRecord, "metadataJson">): Readonly<Record<string, unknown>> {
  return tryParseJsonRecord(metadataJson) ?? {};
}

export function freeNoteIn(record: Pick<CallRecord, "metadataJson">): FreeCallNote | null {
  const { free, freeWasUsed, freeTriesLeft } = marksIn(record);
  return free === IS_FREE && typeof freeWasUsed === "number" && typeof freeTriesLeft === "number" ? { wasUsed: freeWasUsed === 1, triesLeft: freeTriesLeft } : null;
}

export function hasReachedSomebody(outcome: string, theySpoke: boolean, ending: Call.CallEnding | undefined): boolean {
  return theySpoke && ending !== "NobodyPickedUp" && !outcome.startsWith(TROUBLE_OUTCOME);
}

// spec/cloud/free.md, "Story: Try one real call before I pay / One free call belongs to one email address and one Mac, and only a call that reached somebody uses it up"
export async function sayThatTheFreeCallIsOver(
  record: Pick<CallRecord, "metadataJson">,
  access: HostedAccess | undefined,
  reached: boolean,
): Promise<Readonly<Record<string, number>>> {
  if (marksIn(record).free !== IS_FREE || access === undefined) return {};
  const service = connectHosted(access, () => REPORT_MS);
  try {
    const { used, tries_left: left } = await service.ask({ method: "POST", route: "/v1/free-call/over", type: "application/json", body: JSON.stringify({ reached }) });
    return typeof used === "boolean" && typeof left === "number" ? { freeWasUsed: used ? 1 : 0, freeTriesLeft: left } : {};
  } catch {
    return {};
  } finally {
    service.close();
  }
}

function isStillToBeSaid(record: CallRecord): boolean {
  const { free, freeWasUsed, noteUntil } = marksIn(record);
  const isWritten = typeof noteUntil !== "number" || noteUntil <= Date.now();
  return free === IS_FREE && typeof freeWasUsed !== "number" && isWritten && Call.isTerminalCall(record.status) && record.endedAt !== undefined;
}

export async function sayWhatWasNotSaidYet(store: Pick<BlueboxStoreHandle, "dataDir" | "listCalls" | "listCallTurns" | "noteOnCall">): Promise<void> {
  try {
    const calls = await Effect.runPromise(store.listCalls(CALLS_LOOKED_AT));
    if (calls.some(({ status, endedAt }) => endedAt === undefined && Call.isRunningCall(status))) return;
    for (const record of calls.filter(isStillToBeSaid).sort((one, other) => one.createdAt - other.createdAt)) {
      const theySpoke = (await Effect.runPromise(store.listCallTurns(record.callId))).some(({ speaker }) => speaker === "TurnCaller");
      const { ending } = marksIn(record);
      const reached = hasReachedSomebody(record.outcome, theySpoke, ending === "NobodyPickedUp" ? ending : undefined);
      const change = await sayThatTheFreeCallIsOver(record, readHostedAccess(store.dataDir), reached);
      if (Object.keys(change).length === 0) return;
      await Effect.runPromise(store.noteOnCall(record.callId, change));
    }
  } catch {
    return;
  }
}
