import type { ContactsSearchExecutor, ContactsSearchResult } from "@bluebox/mcp";
import { defineCommand, type RegisteredCommand } from "../runner.ts";

const CONTACTS_DEFAULT_LIMIT = 10;
const CONTACTS_MAX_LIMIT = 25;

function parseContactsLimit(raw: string | undefined): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly message: string } {
  if (raw === undefined) {
    return { ok: true, value: CONTACTS_DEFAULT_LIMIT };
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      message: `Invalid --limit "${raw}". Expected an integer between 1 and ${String(CONTACTS_MAX_LIMIT)}.`,
    };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > CONTACTS_MAX_LIMIT) {
    return {
      ok: false,
      message: `Invalid --limit "${raw}". Expected an integer between 1 and ${String(CONTACTS_MAX_LIMIT)}.`,
    };
  }
  return { ok: true, value: parsed };
}

function formatContactsLines(result: ContactsSearchResult): readonly string[] {
  if (!result.supported) {
    const reasonLabel = result.reason ?? "unsupported";
    const hintSuffix = result.hint ? ` ${result.hint}` : "";
    return [`Contacts search unavailable (${reasonLabel}, platform=${result.platform}).${hintSuffix}`];
  }
  if (result.contacts.length === 0) {
    return [`No contacts matched "${result.query}".`];
  }
  const lines: string[] = [
    `Matched ${String(result.contacts.length)} contact(s) for "${result.query}" (read-only; confirm with the human before allowlisting or dialing):`,
  ];
  for (const contact of result.contacts) {
    const heading = contact.organization ? `${contact.name} (${contact.organization})` : contact.name;
    lines.push(`  ${heading}`);
    if (contact.phones.length === 0) {
      lines.push("    (no phone numbers)");
      continue;
    }
    for (const phone of contact.phones) {
      const display = phone.e164 ? `${phone.e164} [raw: ${phone.raw}]` : `${phone.raw} [unnormalized]`;
      lines.push(`    ${phone.label}: ${display}`);
    }
  }
  if (result.truncated) {
    lines.push("  (more matches exist; refine query or increase --limit up to 25)");
  }
  return lines;
}

export function createContactsCommand(searchProvider?: ContactsSearchExecutor): RegisteredCommand {
  return defineCommand({
    name: "contacts",
    summary: "Search local macOS Contacts (read-only) and normalize matched phone numbers to E.164",
    usage: "bluebox contacts search <query> [--limit <n>] [--json]",
    flags: {
      limit: {
        kind: "string",
        short: "l",
        description: `Maximum matching contacts to return (1-${String(CONTACTS_MAX_LIMIT)}, default ${String(CONTACTS_DEFAULT_LIMIT)})`,
      },
    },
    run: async ({ flags, positionals }) => {
      const sub = positionals[0];
      if (sub !== "search") {
        return {
          ok: false,
          exitCode: 2,
          message: 'Usage: bluebox contacts search <query> [--limit <n>] [--json]',
        };
      }

      const query = positionals.slice(1).join(" ").trim();
      if (query.length === 0 || query.length > 120) {
        return {
          ok: false,
          exitCode: 2,
          message: "Contacts search query must be between 1 and 120 characters.",
        };
      }

      const limitRes = parseContactsLimit(flags.limit);
      if (!limitRes.ok) {
        return { ok: false, exitCode: 2, message: limitRes.message };
      }

      const result = searchProvider
        ? await searchProvider(query, limitRes.value)
        : await (await import("@bluebox/mcp")).searchContacts(query, { limit: limitRes.value });

      return {
        ok: true,
        data: result,
        lines: formatContactsLines(result),
      };
    },
  });
}

export const contactsCommand = createContactsCommand();
