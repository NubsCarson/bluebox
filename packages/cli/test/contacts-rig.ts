// spec/call/errand.md, "Story: Say who, what and go, and read one answer"
import { runInNewContext } from "node:vm";
import { CONTACTS_JXA_SCRIPT, searchContacts, type ContactsSearchExecutor } from "@bluebox/mcp";

export interface PretendContact {
  readonly name: string;
  readonly nickname?: string;
  readonly organization?: string;
  readonly note?: string;
  readonly phones: readonly { readonly label?: string; readonly raw: string }[];
}

export function runTheScript(script: string, people: readonly PretendContact[], asked: readonly string[]): string {
  const rows = people.map(({ phones }) => ({ phones: { length: phones.length, label: () => phones.map(({ label = "mobile" }) => label), value: () => phones.map(({ raw }) => raw) } }));
  const columns = Object.assign(rows, {
    name: () => people.map(({ name }) => name),
    nickname: () => people.map(({ nickname = null }) => nickname),
    organization: () => people.map(({ organization = null }) => organization),
    note: () => people.map(({ note = null }) => note),
    phones: { value: () => people.map(({ phones }) => phones.map(({ raw }) => raw)) },
  });
  const look = runInNewContext(`${script}\nrun`, { Application: () => ({ people: columns }) }) as (asked: readonly string[]) => string;
  return look(asked);
}

export function contactsWith(people: readonly PretendContact[]): ContactsSearchExecutor {
  return (query, limit) =>
    searchContacts(query, { limit, platform: "darwin", execOsascript: (words) => Promise.resolve({ stdout: runTheScript(CONTACTS_JXA_SCRIPT, people, words.slice(-2)), stderr: "" }) });
}
