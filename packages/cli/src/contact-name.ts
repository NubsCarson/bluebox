// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / The Call window of the Mac is pressed only for the number of this call, and waits no longer than a minute"
import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { Call, tryParseJsonRecord } from "@bluebox/core";
import { MAX_CONTACTS_LIMIT, searchContacts, type ContactsSearchExecutor } from "@bluebox/mcp";

const MOST_LOOK_MS = 6_000;

interface Whom {
  readonly destination: string;
  readonly matchedContact?: string;
}

function counted(given: unknown): number {
  return typeof given === "number" ? given : 0;
}

async function askTheHelper(helper: string, number: string): Promise<Readonly<Record<string, unknown>> | undefined> {
  if (!fs.existsSync(helper)) return undefined;
  const answer = await promisify(execFile)(helper, ["contact", "--number", number], { encoding: "utf8", timeout: MOST_LOOK_MS }).catch(() => undefined);
  const seen = tryParseJsonRecord(answer?.stdout ?? "");
  return seen?.mayLook === true ? seen : undefined;
}

export async function nameInTheCallWindow(helper: string, { destination, matchedContact }: Whom, search: ContactsSearchExecutor = (query, limit) => searchContacts(query, { limit })): Promise<string> {
  const seen = await askTheHelper(helper, destination);
  if (seen !== undefined) {
    return Call.theNameIsEnough(counted(seen.withTheNumber), counted(seen.withTheName)) && typeof seen.name === "string" ? seen.name : "";
  }
  if (matchedContact === undefined) return "";
  const { supported, contacts, truncated = false } = await search(matchedContact, MAX_CONTACTS_LIMIT);
  if (!supported || truncated) return "";
  const sameName = contacts.filter(({ name }) => name.toLowerCase() === matchedContact.toLowerCase());
  const withTheNumber = contacts.filter(({ phones }) => phones.some(({ e164 }) => e164 === destination));
  return Call.theNameIsEnough(withTheNumber.length, sameName.length) ? matchedContact : "";
}
