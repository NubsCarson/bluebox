import { CLOUD_LIMITS, Links, PERMISSION_WORDS, Plans, formatMicros, type LinkView, type WalletView } from "@bluebox/core";

type Permission = LinkView["allowed"][number];
type WalletLine = WalletView["lines"][number];

export const CENT = 10_000;

export const NEVER_THROUGH_A_LINK = (Object.keys(PERMISSION_WORDS) as Permission[]).filter((permission) =>
  Links.neverPasses(permission),
);

export const ITEM_NAMES: Readonly<Record<Plans.Item, string>> = {
  Link: "Link",
  Pro: "Pro",
  Scale: "Scale",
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

export function whatYouGet(item: Plans.Item): string {
  const links = Plans.linksIncluded(item);
  const money = Plans.creditMicros(item);
  return [
    ...(links > 0 ? [counted(links, "link")] : []),
    ...(money > 0 ? [`${dollars(money)} to spend${Plans.isMonthly(item) ? " each month" : ""}`] : []),
  ].join(" and ");
}

const COUNT = new Intl.NumberFormat("en");

export function counted(count: number, thing: string): string {
  return `${COUNT.format(count)} ${thing}${count === 1 ? "" : "s"}`;
}

export const SPEECH_LIMITS = `Up to ${counted(CLOUD_LIMITS.speechLetters, "letter")} in one request. Sound is WAV only, and a file can have up to ${String(CLOUD_LIMITS.speechFileBytes / 1_000_000)} MB.`;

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

// spec/cloud/money.md, "Story: Pay first, then use / Each charge says what it was for and counts it in its own unit"; spec/cloud/money.md, "Story: Pay first, then use / A call that cost nothing is listed as a call, never as a job that did not finish"
const CHARGED_FOR: Readonly<Record<NonNullable<WalletLine["meter"]>, (units: number) => string>> = {
  SpokenLetters: (units) => `Speaking, ${counted(units, "letter")}`,
  HeardSeconds: (units) => `Listening, ${counted(units, "second")}`,
  CallSeconds: (units) => `Calling, ${counted(units, "paid second")}`,
  Tokens: (units) => `Thinking, ${counted(units, "token")} read and written`,
};

export function chargeWords(line: WalletLine): { readonly what: string; readonly amount: string } | undefined {
  if (line.kind === "payment") {
    return { what: line.amount < 0 ? "Money taken back out" : "Money added", amount: formatMicros(line.amount) };
  }
  if (line.kind === "finish" || (line.kind === "release" && line.meter !== null)) {
    return { what: line.meter === null ? "Work" : CHARGED_FOR[line.meter](line.units), amount: formatMicros(-line.amount) };
  }
  return line.kind === "release" ? { what: "A job did not finish. Nothing was charged", amount: formatMicros(0) } : undefined;
}
