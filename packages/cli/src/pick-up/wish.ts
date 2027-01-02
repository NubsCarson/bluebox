// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It picks up only while it is switched on, and the person can always have the call"
import path from "node:path";
import { PickUpRules, isRecord, tryParseJson } from "@bluebox/core";
import { readTextIfExists, writePrivateFile } from "@bluebox/voice";
import { cleanText } from "../saved.ts";
import { whyNotToTell } from "./words.ts";

const WISH_FILE = "pick-up.json";
const MOST_NOTES = 10;
const MOST_NAMES = 50;
const HALF_A_DAY_HOURS = 12;
const WISHES = ["AllRingThrough", "SomeRingThrough", "NoneRingsThrough"] as const;

export type ContactsWish = (typeof WISHES)[number];

export interface PickUpWish {
  readonly isOn: boolean;
  readonly until: number | null;
  readonly rings: number;
  readonly contacts: ContactsWish;
  readonly names: readonly string[];
  readonly takesStrangers: boolean;
  readonly mayTell: readonly string[];
  readonly voiceId: string;
}

export type HowLong = { readonly ok: true; readonly until: number | null } | { readonly ok: false; readonly message: string };

const AT_THE_START: PickUpWish = {
  isOn: false,
  until: null,
  rings: PickUpRules.usualRings,
  contacts: "AllRingThrough",
  names: [],
  takesStrangers: true,
  mayTell: [],
  voiceId: "",
};

function textsIn(value: unknown, most: number): readonly string[] {
  return Array.isArray(value) ? value.map(cleanText).filter((text) => text !== "").slice(0, most) : [];
}

export function readWishToPickUp(dataDir: string): PickUpWish {
  const kept = tryParseJson(readTextIfExists(path.join(dataDir, WISH_FILE)) ?? "");
  if (!isRecord(kept)) return AT_THE_START;
  const rings = typeof kept.rings === "number" && PickUpRules.ringsFit(kept.rings) ? kept.rings : AT_THE_START.rings;
  return {
    isOn: kept.isOn === true,
    until: typeof kept.until === "number" ? kept.until : null,
    rings,
    contacts: WISHES.find((wish) => wish === kept.contacts) ?? AT_THE_START.contacts,
    names: textsIn(kept.names, MOST_NAMES),
    takesStrangers: kept.takesStrangers !== false,
    mayTell: textsIn(kept.mayTell, MOST_NOTES).filter((note) => whyNotToTell(note) === ""),
    voiceId: cleanText(kept.voiceId),
  };
}

export function saveWishToPickUp(dataDir: string, wish: PickUpWish): PickUpWish {
  writePrivateFile(path.join(dataDir, WISH_FILE), `${JSON.stringify(wish, undefined, 2)}\n`);
  return wish;
}

export function isOnNow({ isOn, until }: Pick<PickUpWish, "isOn" | "until">, now: number): boolean {
  return isOn && (until === null || now < until);
}

function midnightAfter(now: number): number {
  const day = new Date(now);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
}

const CLOCK = /^(?:at |until |till )?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/i;
const FOR_A_WHILE = /^(?:for )?(\d{1,3}) ?(m|min|minutes?|h|hours?)$/i;
const WITHOUT_END = /^(?:i say stop|i switch it off|off|forever|always)$/i;

function nextTime(now: number, hour: number, minute: number): number {
  const day = new Date(now);
  const today = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime();
  return today > now ? today : new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, hour, minute).getTime();
}

export function readUntil(given: string, now: number): HowLong {
  const text = given.trim();
  if (text === "" || /^(?:midnight|tonight)$/i.test(text)) return { ok: true, until: midnightAfter(now) };
  if (WITHOUT_END.test(text)) return { ok: true, until: null };
  if (/^noon$/i.test(text)) return { ok: true, until: nextTime(now, HALF_A_DAY_HOURS, 0) };
  const [, count = "", unit = ""] = FOR_A_WHILE.exec(text) ?? [];
  if (count !== "") {
    const minutes = Number(count) * (/^h/i.test(unit) ? 60 : 1);
    if (minutes >= 1) return { ok: true, until: now + minutes * 60_000 };
  }
  const [, hours = "", minutes = "0", half = ""] = CLOCK.exec(text) ?? [];
  const [hour, minute] = [Number(hours), Number(minutes)];
  const isHalfDay = hour >= 1 && hour <= HALF_A_DAY_HOURS;
  if (hours !== "" && minute < 60 && (half === "" ? hour < 24 : isHalfDay)) {
    if (half !== "") return { ok: true, until: nextTime(now, (hour % HALF_A_DAY_HOURS) + (/^p/i.test(half) ? HALF_A_DAY_HOURS : 0), minute) };
    if (!isHalfDay || /^0\d/.test(hours) || /^\d{2}:\d{2}$/.test(text)) return { ok: true, until: nextTime(now, hour, minute) };
    const morning = hour % HALF_A_DAY_HOURS;
    return { ok: true, until: Math.min(nextTime(now, morning, minute), nextTime(now, morning + HALF_A_DAY_HOURS, minute)) };
  }
  const moment = /^\d{4}-\d{2}-\d{2}T/.test(text) ? Date.parse(text) : Number.NaN;
  if (moment > now) return { ok: true, until: moment };
  return { ok: false, message: `Bluebox does not understand "${text}". Say it like: 5pm, 17:30, 2 hours, midnight, or "i say stop".` };
}

export function untilInWords(until: number | null, now: number): string {
  if (until === null) return "until you switch it off";
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(until);
  if (until === midnightAfter(now)) return "until midnight";
  return until < midnightAfter(now) ? `until ${time} today` : `until ${time} ${until < midnightAfter(midnightAfter(now)) ? "tomorrow" : `on ${new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(until)}`}`;
}

function andList(words: readonly string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`;
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / Strangers cannot talk the plan empty in a day"
function limitInWords(talkedToday: number, rangToday: number): string {
  if (!PickUpRules.getsReadyForARing(rangToday)) return `It rang ${String(PickUpRules.mostRingsADay)} times within a day, so your phone just rings for now.`;
  const most = String(PickUpRules.mostTalkMinutesADay);
  const used = Math.ceil(talkedToday / 60);
  if (!PickUpRules.hasTimeForACaller(talkedToday)) return `The ${most} minutes a day for callers are used up, so your phone just rings for now.`;
  return `It talks with callers for at most ${most} minutes a day, about $2.${used === 0 ? "" : ` ${String(used)} ${used === 1 ? "is" : "are"} used.`}`;
}

export function wishInWords(wish: PickUpWish, now: number, talkedToday: number, rangToday = 0): readonly string[] {
  if (!isOnNow(wish, now)) return ["Bluebox does not pick up. Your phone just rings."];
  const { contacts, names, takesStrangers, mayTell, rings } = wish;
  const friends = {
    AllRingThrough: "Everybody in your Contacts rings through.",
    SomeRingThrough: names.length === 0 ? "Nobody is named, so your Contacts are taken, too." : `${andList(names)} ring${names.length === 1 ? "s" : ""} through. Other people in your Contacts are taken.`,
    NoneRingsThrough: "People in your Contacts are taken, too.",
  }[contacts];
  return [
    `Bluebox picks up ${untilInWords(wish.until, now)}, after ${String(rings)} ring${rings === 1 ? "" : "s"}.`,
    `${friends} ${takesStrangers ? "Numbers that are not in them are taken." : "Numbers that are not in them just ring."}`,
    limitInWords(talkedToday, rangToday),
    mayTell.length === 0 ? "It tells callers nothing about you, and takes a message." : `It may tell callers: ${mayTell.map((note) => `"${note}"`).join(", ")}`,
  ];
}
