// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It picks up only while it is switched on, and the person can always have the call"
import { PickUpRules, tryParseJsonRecord } from "@bluebox/core";
import type { BlueboxStoreHandle } from "@bluebox/phone";
import { Effect } from "effect";
import { NOT_A_NAME_MESSAGE, readCallerName, saveCallerName } from "../first-words.ts";
import { deskAtWork, getReadyForACaller, ownerOf, startTheDesk, voiceForCallers, whyThisMacCannotPickUp } from "./desk.ts";
import { askForTheCall } from "./line.ts";
import { talkedWithCallers, wasPickedUp } from "./rings.ts";
import { isOnNow, readUntil, readWishToPickUp, saveWishToPickUp, type ContactsWish, type PickUpWish } from "./wish.ts";
import { whyNotToTell } from "./words.ts";

const MOST_MESSAGES = 20;
const CONTACTS: Readonly<Record<string, ContactsWish>> = { ring: "AllRingThrough", take: "NoneRingsThrough" };

export interface PickUpAsked {
  readonly until?: string | undefined;
  readonly rings?: number | undefined;
  readonly contacts?: string | undefined;
  readonly ringThrough?: readonly string[] | undefined;
  readonly strangers?: string | undefined;
  readonly mayTell?: readonly string[] | undefined;
  readonly name?: string | undefined;
  readonly voice?: string | undefined;
}

export interface Refused {
  readonly ok: false;
  readonly error: "wrong_use" | "no_name" | "cannot_pick_up";
  readonly message: string;
}

export interface TakenMessage {
  readonly callId: string;
  readonly from: string;
  readonly at: number;
  readonly isRunning: boolean;
  readonly isUrgent: boolean;
  readonly line: string;
}

const wrong = (message: string): Refused => ({ ok: false, error: "wrong_use", message });

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It waits some rings, takes only the callers that the person gave it, and stays out when they are busy"
function wishFrom(asked: PickUpAsked, before: PickUpWish): PickUpWish | Refused {
  const howLong = readUntil(asked.until ?? "", Date.now());
  if (!howLong.ok) return wrong(howLong.message);
  const toldBefore = PickUpRules.stillCounts(isOnNow(before, Date.now())) ? before.mayTell : [];
  const { rings = before.rings, contacts, ringThrough, strangers, mayTell = toldBefore } = asked;
  if (!Number.isInteger(rings) || !PickUpRules.ringsFit(rings)) return wrong(`Give --rings a whole number from ${String(PickUpRules.fewestRings)} to ${String(PickUpRules.mostRings)}.`);
  const wanted = contacts === undefined ? before.contacts : CONTACTS[contacts];
  if (wanted === undefined) return wrong('Use --contacts ring (all of them ring through), --contacts take (none does), or --ring-through "Mom, Sam" for only some.');
  if (strangers !== undefined && strangers !== "take" && strangers !== "ring") return wrong("Use --strangers take or --strangers ring.");
  const why = mayTell.map(whyNotToTell).find((one) => one !== "");
  if (why !== undefined) return wrong(why);
  return {
    ...before,
    isOn: true,
    until: howLong.until,
    rings,
    contacts: ringThrough === undefined ? wanted : "SomeRingThrough",
    names: ringThrough ?? before.names,
    takesStrangers: strangers === undefined ? before.takesStrangers : strangers === "take",
    mayTell,
  };
}

export async function switchOn(dataDir: string, asked: PickUpAsked): Promise<{ readonly ok: true; readonly wish: PickUpWish } | Refused> {
  if (asked.name !== undefined && saveCallerName(dataDir, asked.name) === "") return wrong(NOT_A_NAME_MESSAGE);
  const before = readWishToPickUp(dataDir);
  const next = wishFrom(asked, before);
  if ("ok" in next) return next;
  const why = await whyThisMacCannotPickUp(dataDir);
  if (why !== undefined) return { ok: false, error: readCallerName(dataDir) === "" ? "no_name" : "cannot_pick_up", message: why };
  const wish = { ...next, voiceId: await voiceForCallers(dataDir, asked.voice, before.voiceId) };
  (await getReadyForACaller(dataDir, ownerOf(dataDir, wish), wish.voiceId)).close();
  return { ok: true, wish: saveWishToPickUp(dataDir, wish) };
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It picks up only while it is switched on, and the person can always have the call"
export async function waitInTheBackground(dataDir: string): Promise<Refused | undefined> {
  if (await startTheDesk(dataDir)) return undefined;
  const why = await whyThisMacCannotPickUp(dataDir);
  switchOff(dataDir);
  return { ok: false, error: "cannot_pick_up", message: why ?? "Bluebox could not start to wait for calls, so your phone just rings. Switch it on once more." };
}

export function switchOff(dataDir: string): PickUpWish {
  return saveWishToPickUp(dataDir, { ...readWishToPickUp(dataDir), isOn: false, until: null, mayTell: [] });
}

export function howItStands(dataDir: string): PickUpWish & { readonly isWaitingForCalls: boolean } {
  const wish = readWishToPickUp(dataDir);
  return { ...wish, isOn: isOnNow(wish, Date.now()), isWaitingForCalls: deskAtWork(dataDir) !== undefined };
}

export async function goOnWaiting(dataDir: string): Promise<Refused | undefined> {
  const { isOn, isWaitingForCalls } = howItStands(dataDir);
  return isOn && !isWaitingForCalls ? waitInTheBackground(dataDir) : undefined;
}

export async function goOnAfterARestart(dataDir: string, say: (text: string) => void): Promise<void> {
  const gone = await goOnWaiting(dataDir).catch(() => undefined);
  if (gone !== undefined) say(`${gone.message}\n`);
}

export async function listTaken(store: BlueboxStoreHandle): Promise<readonly TakenMessage[]> {
  const calls = (await Effect.runPromise(store.listAllCalls())).filter(wasPickedUp).sort((one, other) => other.createdAt - one.createdAt);
  return calls.slice(0, MOST_MESSAGES).map(({ callId, destination, createdAt, endedAt, metadataJson }) => {
    const { answer, urgent } = tryParseJsonRecord(metadataJson) ?? {};
    return { callId, from: destination, at: createdAt, isRunning: endedAt === undefined, isUrgent: urgent === 1, line: typeof answer === "string" ? answer : "" };
  });
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / Strangers cannot talk the plan empty in a day"
export async function talkedToday(store: BlueboxStoreHandle): Promise<number> {
  return talkedWithCallers(await Effect.runPromise(store.listAllCalls()), Date.now());
}

export async function takeOver(store: BlueboxStoreHandle): Promise<TakenMessage | undefined> {
  const running = (await listTaken(store)).find(({ isRunning }) => isRunning);
  if (running !== undefined) await askForTheCall(store, running.callId);
  return running;
}
