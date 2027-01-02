// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / The Call window of the Mac is pressed only for the number of this call, and waits no longer than a minute"
import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { Call, tryParseJsonRecord } from "@bluebox/core";
import { MAX_CONTACTS_LIMIT, searchContacts, type ContactsSearchExecutor } from "@bluebox/mcp";

const MOST_LOOK_MS = 6_000;

interface Whom {
  readonly destination: string;
  readonly mayLook: boolean;
}

function counted(given: unknown): number {
  return typeof given === "number" ? given : 0;
}

async function askTheHelper(helper: string, number: string): Promise<Readonly<Record<string, unknown>> | undefined> {
  if (!fs.existsSync(helper)) return undefined;
  const answer = await promisify(execFile)(helper, ["contact", "--number", number], { encoding: "utf8", timeout: MOST_LOOK_MS }).catch(() => undefined);
  const seen = tryParseJsonRecord(answer?.stdout ?? "");
  return seen?.ok === true && typeof seen.mayLook === "boolean" ? seen : undefined;
}

export async function nameInTheCallWindow(helper: string, { destination, mayLook }: Whom, search: ContactsSearchExecutor = (query, limit) => searchContacts(query, { limit })): Promise<string> {
  const seen = await askTheHelper(helper, destination);
  if (seen !== undefined) {
    if (seen.mayLook !== true) return "";
    return Call.theNameIsEnough(counted(seen.withTheNumber), counted(seen.withTheName)) && typeof seen.name === "string" ? seen.name : "";
  }
  if (!mayLook) return "";
  const byNumber = await search(destination, MAX_CONTACTS_LIMIT);
  const withTheNumber = byNumber.contacts.filter(({ phones }) => phones.some(({ e164 }) => e164 === destination));
  const [holder] = withTheNumber;
  if (holder === undefined) return "";
  const byName = await search(holder.name, MAX_CONTACTS_LIMIT);
  if ([byNumber, byName].some(({ supported, truncated = false }) => !supported || truncated)) return "";
  const withTheName = byName.contacts.filter(({ name }) => name.toLowerCase() === holder.name.toLowerCase());
  return Call.theNameIsEnough(withTheNumber.length, withTheName.length) ? holder.name : "";
}
