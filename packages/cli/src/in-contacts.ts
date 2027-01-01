// spec/call/errand.md, "Story: Say who, what and go, and read one answer / A person is looked up in the Contacts of this Mac, and nobody is guessed"
import path from "node:path";
import { WishRules, type PlaceToPick } from "@bluebox/core";
import { searchContacts, type ContactEntry, type ContactsSearchExecutor } from "@bluebox/mcp";
import { readTextIfExists, writePrivateFile } from "@bluebox/voice";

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
}

export type InContacts =
  | { readonly what: "CallThisPerson"; readonly name: string; readonly number: string }
  | { readonly what: "AskWhichPerson"; readonly found: readonly PlaceToPick[]; readonly people: number }
  | { readonly what: "AskForTheNumber"; readonly why: string };

function plain(text: string): string {
  return ` ${text.normalize("NFKD").replace(/[\p{M}'’`]/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
}

function namesFor(asked: string): readonly string[] {
  const name = plain(asked).replace(/^ (?:my|the) /, " ").trim();
  return SAME_WORDS.find((words) => words.includes(name)) ?? (name === "" ? [] : [name]);
}

function hasTheName({ name, nickname = "", organization = "" }: ContactEntry, names: readonly string[]): boolean {
  return [name, nickname, organization].some((text) => names.some((wanted) => plain(text).includes(` ${wanted} `)));
}

function peopleIn(contacts: readonly ContactEntry[], isAllowed: (number: string) => boolean): readonly Person[] {
  const people: Person[] = [];
  for (const { name, phones } of contacts) {
    const numbers = phones.flatMap(({ e164, label }) => (e164 !== null && isAllowed(e164) ? [[e164, label] as const] : []));
    if (numbers.length === 0) continue;
    const same = people.find((person) => plain(person.name) === plain(name) && numbers.some(([number]) => person.numbers.has(number)));
    if (same === undefined) people.push({ name, numbers: new Map(numbers) });
    else for (const [number, label] of numbers) same.numbers.set(number, same.numbers.get(number) ?? label);
  }
  return people;
}

export async function lookInContacts(search: ContactsSearchExecutor, asked: string, isAllowed: (number: string) => boolean): Promise<InContacts> {
  const names = namesFor(asked);
  const looked = await Promise.all(names.map((name) => search(name, MOST_FOUND)));
  const contacts = looked.flatMap((result) => result.contacts).filter((contact) => hasTheName(contact, names));
  const people = peopleIn(contacts, isAllowed);
  const numbers = people.flatMap((person) => [...person.numbers].map(([number, label]) => ({ name: person.name, number, label })));
  const mobiles = numbers.filter(({ label }) => A_MOBILE.test(label));
  const what = WishRules.afterTheContacts(people.length, numbers.length, mobiles.length);
  const [only] = numbers.length === 1 ? numbers : mobiles;
  if (what === "CallThisPerson" && only !== undefined) return { what, name: only.name, number: only.number };
  if (what === "AskWhichPerson") return { what, people: people.length, found: numbers.map(({ name, number, label }) => ({ name, number, street: null, town: null, label })) };
  const said = new Set(looked.map(({ reason }) => reason));
  return { what: "AskForTheNumber", why: said.has("permission_denied") ? MAY_NOT_LOOK : said.has("no_answer") ? MAC_IS_ASKING : "" };
}
