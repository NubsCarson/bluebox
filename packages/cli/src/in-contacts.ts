// spec/call/errand.md, "Story: Say who, what and go, and read one answer / A person is looked up in the Contacts of this Mac, and nobody is guessed"
import path from "node:path";
import { WishRules, type PlaceToPick } from "@bluebox/core";
import { searchContacts, type ContactEntry, type ContactsSearchExecutor } from "@bluebox/mcp";
import { readTextIfExists, writePrivateFile } from "@bluebox/voice";
import type { SavedName } from "./home-calls.ts";

const MOST_FOUND = 25;
const SAME_WORDS: readonly (readonly string[])[] = [
  ["mom", "mum", "mother", "mama", "mommy", "mummy"],
  ["dad", "father", "papa", "daddy"],
  ["grandma", "grandmother", "granny", "nana"],
  ["grandpa", "grandfather", "granddad"],
];
const A_MOBILE = /mobile|cell|iphone/i;
const LONGEST_LOOK_MS = 40_000;
const MAC_IS_ASKING = "Your Mac asks in a small window whether it may give out your Contacts. Press Allow there, then ask for this call again.";
const MAY_NOT_LOOK = "Bluebox may not look into your Contacts yet. Your Mac lets you allow it under System Settings, Privacy & Security, Automation.";

const ALLOWED_FILE = "may-look-into-contacts";

export function mayLookIntoContacts(dataDir: string): boolean {
  return readTextIfExists(path.join(dataDir, ALLOWED_FILE)) !== undefined;
}

export function contactsOfThisMac(dataDir: string): ContactsSearchExecutor {
  return async (query, limit) => {
    const looked = await searchContacts(query, { limit, waitMs: LONGEST_LOOK_MS });
    if (looked.supported && !mayLookIntoContacts(dataDir)) writePrivateFile(path.join(dataDir, ALLOWED_FILE), "yes\n");
    return looked;
  };
}

interface Person {
  readonly name: string;
  readonly numbers: Map<string, string>;
  isSomebodyElses: boolean;
  isCalledJustThat: boolean;
}

export type InContacts =
  | { readonly what: "CallThisPerson"; readonly name: string; readonly number: string }
  | { readonly what: "AskWhichPerson"; readonly found: readonly PlaceToPick[]; readonly people: number }
  | { readonly what: "AskForTheNumber"; readonly why: string };

export function plainName(text: string): string {
  return ` ${text.normalize("NFKD").replace(/[\p{M}'‘’`]/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
}

function namesFor(asked: string): readonly string[] {
  const name = plainName(asked).replace(/^ (?:my|the) /, " ").trim();
  return SAME_WORDS.find((words) => words.includes(name)) ?? (name === "" ? [] : [name]);
}

function hasTheName(text: string, names: readonly string[]): boolean {
  const words = plainName(text).trim().split(" ");
  return names.some((wanted) => {
    const asked = wanted.split(" ");
    const isWrittenTogether = words.some((_, from) => words.slice(from).some((_word, to) => words.slice(from, from + to + 1).join("") === asked.join("")));
    return isWrittenTogether || words.reduce((at, word) => (word === asked[at] ? at + 1 : at), 0) === asked.length;
  });
}

function isJustTheName(text: string, names: readonly string[]): boolean {
  return names.includes(plainName(text).replace(/^ my /, " ").trim());
}

const SOMEBODYS = /\p{L}(?:['’`]s|s['’`])\s+(.+)$/iu;

function isSomebodyElses(text: string, asked: string): boolean {
  const names = namesFor(asked);
  if (SAME_WORDS.some((words) => words === names)) return !isJustTheName(text, names);
  return hasTheName(SOMEBODYS.exec(text)?.[1] ?? "", names);
}

function peopleIn(contacts: readonly ContactEntry[], asked: string, isAllowed: (number: string) => boolean): readonly Person[] {
  const names = namesFor(asked);
  const people: Person[] = [];
  for (const { name, nickname = "", organization = "", phones } of contacts) {
    const fitting = [name, nickname, organization].filter((text) => hasTheName(text, names));
    const numbers = phones.flatMap(({ e164, label }) => (e164 !== null && isAllowed(e164) ? [[e164, label] as const] : []));
    if (fitting.length === 0 || numbers.length === 0) continue;
    const seen = { isSomebodyElses: fitting.every((text) => isSomebodyElses(text, asked)), isCalledJustThat: fitting.some((text) => isJustTheName(text, names)) };
    const same = people.find((person) => plainName(person.name) === plainName(name) && numbers.some(([number]) => person.numbers.has(number)));
    if (same === undefined) people.push({ name, numbers: new Map(numbers), ...seen });
    else {
      for (const [number, label] of numbers) same.numbers.set(number, same.numbers.get(number) ?? label);
      same.isSomebodyElses &&= seen.isSomebodyElses;
      same.isCalledJustThat ||= seen.isCalledJustThat;
    }
  }
  return people;
}

async function findPeople(search: ContactsSearchExecutor, asked: string, isAllowed: (number: string) => boolean) {
  const looked = await Promise.all(namesFor(asked).map((name) => search(name, MOST_FOUND)));
  const reasons = new Set(looked.map(({ reason }) => reason));
  return { people: peopleIn(looked.flatMap(({ contacts }) => contacts), asked, isAllowed), reasons };
}

function toPick({ name, numbers }: Person): readonly PlaceToPick[] {
  return [...numbers].map(([number, label]) => ({ name, number, street: null, town: null, label }));
}

export async function lookInContacts(search: ContactsSearchExecutor, asked: string, isAllowed: (number: string) => boolean): Promise<InContacts> {
  const { people, reasons } = await findPeople(search, asked, isAllowed);
  const found = people.flatMap(toPick);
  const mobiles = found.filter(({ label = "" }) => A_MOBILE.test(label));
  const what = WishRules.afterTheContacts(people.length, found.length, mobiles.length, people.some((person) => person.isSomebodyElses));
  const [only] = found.length === 1 ? found : mobiles;
  if (what === "CallThisPerson" && only !== undefined) return { what, name: only.name, number: only.number };
  if (what === "AskWhichPerson") return { what, people: people.length, found };
  return { what: "AskForTheNumber", why: reasons.has("permission_denied") ? MAY_NOT_LOOK : reasons.has("no_answer") ? MAC_IS_ASKING : "" };
}

interface WhereToLook {
  readonly saved: readonly SavedName[];
  readonly contacts: ContactsSearchExecutor | undefined;
  readonly mayLook: boolean;
  readonly onlyWholeNames: boolean;
}

export async function findByName({ saved, contacts, mayLook, onlyWholeNames }: WhereToLook, asked: string, isAllowed: (number: string) => boolean): Promise<InContacts> {
  const wanted = [asked, asked.replace(/^(?:my|the) /i, "")].map(plainName);
  const same = saved.filter(({ name }) => wanted.includes(plainName(name)));
  const near = same.length > 0 || onlyWholeNames ? same : saved.filter(({ name }) => plainName(name).includes(plainName(asked)));
  const kept = near.map(({ number, name, town }) => ({ name, number, street: null, town: town || null }));
  const isKnown = same.length === 1;
  if (!isKnown && contacts !== undefined) {
    const looked = await lookInContacts(contacts, asked, isAllowed);
    if (looked.what !== "AskForTheNumber" || kept.length === 0) return looked;
  }
  const [only] = kept;
  if (only === undefined) return { what: "AskForTheNumber", why: "" };
  const { people } = isKnown && mayLook && contacts !== undefined ? await findPeople(contacts, asked, isAllowed) : { people: [] };
  const others = people.filter(({ isCalledJustThat, numbers }) => isCalledJustThat && !numbers.has(only.number));
  if (WishRules.theSavedOneIsCalled(kept.length, others.length, isSomebodyElses(only.name, asked))) return { what: "CallThisPerson", name: only.name, number: only.number };
  return { what: "AskWhichPerson", people: kept.length + others.length, found: [...kept, ...others.flatMap(toPick)] };
}
