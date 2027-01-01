import { CLOUD_LIMITS, Links, PERMISSION_WORDS, Plans, formatMicros, type LinkView, type WalletView } from "@bluebox/core";

type Permission = LinkView["allowed"][number];
type WalletLine = WalletView["lines"][number];

export const CENT = 10_000;

export const NEVER_THROUGH_A_LINK = (Object.keys(PERMISSION_WORDS) as Permission[]).filter((permission) =>
  Links.neverPasses(permission),
);

export const ITEM_NAMES: Readonly<Record<Plans.Item, string>> = {
  Link: "Link",
  Starter: "Starter",
  Creator: "Creator",
  Studio: "Studio",
  TopUp10: "Top-up $10",
  TopUp25: "Top-up $25",
  TopUp100: "Top-up $100",
};

export function dollars(micros: number): string {
  return formatMicros(micros).replace(/\.00$/, "");
}

export function priceOf(item: Plans.Item): string {
  return `${dollars(Plans.priceCents(item) * CENT)}${Plans.isMonthly(item) ? " a month" : ""}`;
}

export function aboutMinutes(micros: number): string {
  return `about ${counted(Plans.aboutMinutes(micros), "minute")}`;
}

export function whatYouGet(item: Plans.Item): readonly string[] {
  const voices = Plans.voicesIncluded(item);
  const money = Plans.creditMicros(item);
  const links = Plans.linksIncluded(item);
  const minutes = `${aboutMinutes(money)} of speech${Plans.isMonthly(item) ? " each month" : ""}`;
  return [
    ...(voices > 0 ? [voices === 1 ? "Your own voice" : `Up to ${counted(voices, "voice")} of your own`] : []),
    ...(money > 0 ? [`${minutes[0]?.toUpperCase() ?? ""}${minutes.slice(1)}`] : []),
    ...(links > 0 ? [`${counted(links, "link")} to a Bluebox on your own computer`] : []),
  ];
}

const COUNT = new Intl.NumberFormat("en");

export function counted(count: number, thing: string): string {
  return `${COUNT.format(count)} ${thing}${count === 1 ? "" : "s"}`;
}

export const SPEECH_LIMITS = `Up to ${counted(CLOUD_LIMITS.speechLetters, "letter")} in one request. A sound file you send can have up to ${String(CLOUD_LIMITS.speechFileBytes / 1_000_000)} MB.`;

export const DAY_LIMITS = "The highest limit is $25 a day, and $10 a day until seven days after your first payment.";

export function parseDollars(text: string): number | undefined {
  const [, whole, cents = ""] = /^\$?(\d{1,5})(?:\.(\d{1,2}))?$/.exec(text.trim()) ?? [];
  return whole === undefined ? undefined : (Number(whole) * 100 + Number(cents.padEnd(2, "0"))) * CENT;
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
