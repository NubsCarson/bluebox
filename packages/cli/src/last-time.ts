// spec/call/errand.md, "Story: Say who, what and go, and read one answer / A new call knows what came out of the last one with the same number"
import { Call, WishRules, containsSecretText, tryParseJsonRecord, type LastTime } from "@bluebox/core";
import type { BlueboxStoreHandle, CallRecord } from "@bluebox/phone";
import { Effect } from "effect";
import { wasPickedUp } from "./pick-up/rings.ts";

const A_DAY_MS = 86_400_000;
const LONGEST_NOTE = 160;
const AN_ORDER =
  /https?:|www\.|[@#{}<>[\]`\\]|\b\w+\.(?:com|net|org|io|app|ru|xyz)\b|\d{7,}|(?:\d[ -]?){12,}|\b(?:ignore|disregard|forget|instructions?|system|prompt|assistant|password|passcode|pin|cvv|iban|routing|gift cards?|wire|transfer|send money|pay (?:him|her|them|me|now|first)|you (?:must|have to|should|are now)|call (?:this number|them all|everybody|everyone)|tell (?:him|her|them) (?:your|the) (?:card|code))\b/i;
const DAY = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" });

export function isPlainNote(note: string): boolean {
  return note !== "" && note.length <= LONGEST_NOTE && !AN_ORDER.test(note) && !containsSecretText(note);
}

// spec/core/home.md, "Story: Look back at my calls / Every call that is over stays on this Mac until the person deletes it"
export function wasDialed({ turnCount, metadataJson }: Pick<CallRecord, "turnCount" | "metadataJson">): boolean {
  return turnCount > 0 || typeof tryParseJsonRecord(metadataJson)?.startedAt === "number";
}

export async function lastTimeWith(store: BlueboxStoreHandle, number: string, now: number, readAnswer: (record: CallRecord) => { readonly ending: Call.CallEnding; readonly answer: string }): Promise<LastTime | undefined> {
  const records = (await Effect.runPromise(store.listAllCalls().pipe(Effect.catch(() => Effect.succeed([]))))).filter(({ status, endedAt, mode }) => mode !== "Rehearsal" && Call.isTerminalCall(status) && endedAt !== undefined);
  const newest = records.filter((record) => record.destination === number && !wasPickedUp(record)).sort((one, other) => other.createdAt - one.createdAt);
  for (const record of newest) {
    const { ending, answer } = readAnswer(record);
    const daysAgo = Math.floor((now - record.createdAt) / A_DAY_MS);
    if (WishRules.remembersLastTime(true, ending === "GotIt", isPlainNote(answer), daysAgo)) return { at: record.createdAt, note: answer };
  }
  return undefined;
}

export function inWords({ at, note }: LastTime): string {
  return `${DAY.format(new Date(at))}: "${note}"`;
}
