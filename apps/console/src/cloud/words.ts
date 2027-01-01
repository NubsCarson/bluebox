import { CLOUD_LIMITS, Links, PERMISSION_WORDS, Plans, formatMicros, type LinkView, type OfferView, type WalletView } from "@bluebox/core";
import { aboutCallMinutes } from "../calls/minutes.ts";

type Permission = LinkView["allowed"][number];
type WalletLine = WalletView["lines"][number];

export const CENT = 10_000;

export const NEVER_THROUGH_A_LINK = (Object.keys(PERMISSION_WORDS) as Permission[]).filter((permission) =>
  Links.neverPasses(permission),
);

export const ITEM_NAMES: Readonly<Record<Plans.Item, string>> = {
  Bluebox: "Bluebox",
  TopUp10: "More minutes",
  TopUp25: "More minutes",
  TopUp100: "More minutes",
};

export function dollars(micros: number): string {
  return formatMicros(micros).replace(/\.00$/, "");
}

export function wholeCents(micros: number): string {
  return dollars(Math.round(micros / CENT) * CENT);
}

export function priceOf(item: Plans.Item): string {
  return `${dollars(Plans.priceCents(item) * CENT)}${Plans.isMonthly(item) ? " a month" : ""}`;
}

const FREE_MINUTES = Plans.freeCallSeconds / 60;
export const FREE_CALL_LENGTH = `At most ${String(FREE_MINUTES)} minutes, and hold music counts.`;
export const PLAN_COSTS = priceOf("Bluebox");

// spec/core/plans.md, "Story: See what hosting costs / The first call is free, and after it a plan pays"
export function isFirstCallFree(offer: Pick<OfferView, "freeCalls"> | null): boolean {
  return offer === null || offer.freeCalls;
}

export function firstCallWords(offer: Pick<OfferView, "freeCalls" | "items"> | null): string {
  const isOnSale = offer?.items.some(({ offered }) => offered) ?? false;
  const price = `${PLAN_COSTS}${Plans.saysPlanned(isOnSale ? "ItIsForSale" : "NothingIsForSale") ? " (planned)" : ""}.`;
  return isFirstCallFree(offer) ? `Your first call is free. Then ${price}` : price;
}

export function aboutMinutes(micros: number): string {
  return `about ${counted(Plans.aboutMinutes(micros), "minute")}`;
}

export function asSentence(words: string): string {
  return `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;
}

export function whatYouGet(item: Plans.Item): readonly string[] {
  const money = Plans.creditMicros(item);
  return [
    asSentence(`${aboutCallMinutes(money)}${Plans.isMonthly(item) ? " each month" : ""}`),
    `Or ${aboutMinutes(money)} of typed speech`,
    ...(Plans.isMonthly(item) ? ["All ready voices, and a copy of your own"] : []),
  ];
}

const COUNT = new Intl.NumberFormat("en");

export function counted(count: number, thing: string): string {
  return `${COUNT.format(count)} ${thing}${count === 1 ? "" : "s"}`;
}

export const SPEECH_API_SHOWN: boolean = false;

export const SPEECH_LIMITS = `Up to ${counted(CLOUD_LIMITS.speechLetters, "letter")} in one request. A sound file you send can have up to ${String(CLOUD_LIMITS.speechFileBytes / 1_000_000)} MB.`;

export const DAY_LIMITS = "The highest limit is $25 a day, and $20 a day until seven days after your first payment.";

export function parseDollars(text: string): number | undefined {
  const [, whole, cents = ""] = /^\$?(\d{1,5})(?:\.(\d{1,2}))?$/.exec(text.trim()) ?? [];
  return whole === undefined ? undefined : (Number(whole) * 100 + Number(cents.padEnd(2, "0"))) * CENT;
}

const HOUR = new Intl.DateTimeFormat("en", { timeStyle: "short" });
const DAY_MS = 86_400_000;

export function newDayWords(): string {
  return HOUR.format(Math.ceil(Date.now() / DAY_MS) * DAY_MS);
}

const DAY = new Intl.DateTimeFormat("en", { dateStyle: "medium" });
const MOMENT = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

export function dayWords(seconds: number): string {
  return DAY.format(seconds * 1000);
}

export function momentWords(seconds: number): string {
  return MOMENT.format(seconds * 1000);
}

export function usedWords(usedAt: number | null): string {
  return usedAt === null ? "never used" : `last used ${dayWords(usedAt)}`;
}

const METER_WORDS: Readonly<Record<NonNullable<WalletLine["meter"]>, readonly [what: string, unit: string]>> = {
  SpokenLetters: ["Speaking", "letter"],
  HeardSeconds: ["Listening", "second"],
  ThoughtTokens: ["Thinking", "token"],
};

function unitWords(line: WalletLine): string {
  const [what, unit] = METER_WORDS[line.meter ?? "HeardSeconds"];
  return `${what}, ${counted(line.units, unit)}`;
}

export function chargeWords(line: WalletLine): { readonly what: string; readonly amount: string } | undefined {
  if (line.kind === "payment") {
    return { what: line.amount < 0 ? "Money taken back out" : "Money added", amount: formatMicros(line.amount) };
  }
  if (line.kind === "finish") {
    return { what: unitWords(line), amount: formatMicros(-line.amount) };
  }
  return line.kind === "release" ? { what: "A job did not finish. Nothing was charged", amount: formatMicros(0) } : undefined;
}
