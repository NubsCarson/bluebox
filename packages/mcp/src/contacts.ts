import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { normalizePhoneNumber } from "@bluebox/core";

const execFileAsync = promisify(execFile);

export const DEFAULT_CONTACTS_LIMIT = 10;
export const MAX_CONTACTS_LIMIT = 25;
export const MIN_CONTACTS_QUERY_LENGTH = 2;

/** @throws {never} */
export function hasEnoughContactsQuery(query: string): boolean {
  return query.trim().replace(/[^\p{L}\p{N}]/gu, "").length >= MIN_CONTACTS_QUERY_LENGTH;
}

const DEFAULT_OSASCRIPT_TIMEOUT_MS = 8_000;
const TIMED_OUT = "Contacts lookup timed out";
const MAX_OSASCRIPT_BUFFER_BYTES = 2 * 1024 * 1024;

export interface ContactPhoneEntry {
  readonly label: string;
  readonly raw: string;
  readonly e164: string | null;
}

export interface ContactEntry {
  readonly name: string;
  readonly nickname?: string;
  readonly organization?: string;
  readonly phones: readonly ContactPhoneEntry[];
}

export type ContactsUnavailableReason =
  | "unsupported_platform"
  | "permission_denied"
  | "no_answer"
  | "unavailable";

export interface ContactsSearchResult {
  readonly supported: boolean;
  readonly platform: string;
  readonly query: string;
  readonly contacts: readonly ContactEntry[];
  readonly truncated?: boolean;
  readonly reason?: ContactsUnavailableReason;
  readonly hint?: string;
}

export interface OsascriptExecResult {
  readonly stdout: string;
  readonly stderr: string;
}

export type OsascriptExecutor = (
  args: readonly string[],
) => Promise<OsascriptExecResult>;

export type ContactsSearchExecutor = (
  query: string,
  limit: number,
) => Promise<ContactsSearchResult>;

export interface SearchContactsOptions {
  readonly limit?: number;
  readonly platform?: string;
  readonly waitMs?: number;
  readonly execOsascript?: OsascriptExecutor;
  readonly provider?: ContactsSearchExecutor;
}

// spec/call/errand.md, "Story: Say who, what and go, and read one answer / A person is looked up in the Contacts of this Mac, and nobody is guessed"
export const CONTACTS_JXA_SCRIPT = [
  "function run(argv) {",
  "  function plain(text) { return String(text || '').normalize('NFKD').replace(/[\\p{M}'\\u2018\\u2019`]/gu, '').toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu, ' ').trim(); }",
  "  var query = String(argv[0] || '').trim().toLowerCase();",
  "  var words = plain(query);",
  "  var together = words.split(' ').join('');",
  "  function fit(text) {",
  "    var name = plain(text);",
  "    if (!words || !name) { return 0; }",
  "    if ((' ' + name + ' ').indexOf(' ' + words + ' ') !== -1) { return 2; }",
  "    var hasAll = words.split(' ').every(function (word) { return name.split(' ').indexOf(word) !== -1; });",
  "    return hasAll || name.split(' ').join('').indexOf(together) !== -1 ? 1 : 0;",
  "  }",
  "  var limit = parseInt(String(argv[1] || '10'), 10);",
  "  if (!isFinite(limit) || limit < 1) { limit = 10; }",
  "  if (limit > 25) { limit = 25; }",
  "  if (!query || together.length < 2) { return JSON.stringify({ contacts: [], truncated: false }); }",
  "  var app = Application('Contacts');",
  "  var people = app.people;",
  "  var count = people.length;",
  "  if (!count) { return JSON.stringify({ contacts: [], truncated: false }); }",
  "  var names = people.name();",
  "  if (!Array.isArray(names)) { names = []; }",
  "  var nicknames = [];",
  "  try { var rawNicks = people.nickname(); if (Array.isArray(rawNicks)) { nicknames = rawNicks; } } catch (e) {}",
  "  var orgs = [];",
  "  try { var rawOrgs = people.organization(); if (Array.isArray(rawOrgs)) { orgs = rawOrgs; } } catch (e) {}",
  "  var notes = [];",
  "  try { var rawNotes = people.note(); if (Array.isArray(rawNotes)) { notes = rawNotes; } } catch (e) {}",
  "  var digits = /^[+0-9 ().-]+$/.test(query) ? query.replace(/[^0-9]/g, '') : '';",
  "  var wanted = digits.length >= 7 ? digits.slice(-10) : '';",
  "  var numbers = [];",
  "  try { var rawNumbers = wanted ? people.phones.value() : []; if (Array.isArray(rawNumbers)) { numbers = rawNumbers; } } catch (e) {}",
  "  var whole = [];",
  "  var parts = [];",
  "  for (var i = 0; i < count; i++) {",
  "    var texts = [names[i], nicknames[i], orgs[i]];",
  "    var hasNumber = wanted !== '' && (numbers[i] || []).some(function (each) { return String(each).replace(/[^0-9]/g, '').slice(-10) === wanted; });",
  "    var best = Math.max.apply(null, texts.map(fit));",
  "    if (hasNumber || best === 2) { whole.push(i); }",
  "    else if (best === 1 || texts.concat([notes[i]]).some(function (text) { return String(text || '').toLowerCase().indexOf(query) !== -1; })) { parts.push(i); }",
  "  }",
  "  var found = whole.concat(parts);",
  "  var matches = [];",
  "  var truncated = found.length > limit;",
  "  for (var at = 0; at < Math.min(found.length, limit); at++) {",
  "    var i = found[at];",
  "    var nameVal = names[i] ? String(names[i]) : '';",
  "    var nickVal = nicknames[i] ? String(nicknames[i]) : '';",
  "    var orgVal = orgs[i] ? String(orgs[i]) : '';",
  "    var person = people[i];",
  "    var phones = [];",
  "    try {",
  "      if (person.phones.length > 0) {",
  "        var pLabels = person.phones.label();",
  "        var pValues = person.phones.value();",
  "        var labelsArr = Array.isArray(pLabels) ? pLabels : [];",
  "        var valuesArr = Array.isArray(pValues) ? pValues : [];",
  "        for (var j = 0; j < valuesArr.length; j++) {",
  "          var rawVal = valuesArr[j] ? String(valuesArr[j]).trim() : '';",
  "          if (!rawVal) { continue; }",
  "          var lblVal = labelsArr[j] ? String(labelsArr[j]).trim() : '';",
  "          phones.push({ label: lblVal, raw: rawVal });",
  "        }",
  "      }",
  "    } catch (e) {}",
  "    var displayName = nameVal.trim() || orgVal.trim() || nickVal.trim() || 'Unnamed Contact';",
  "    matches.push({ name: displayName, nickname: nickVal.trim(), organization: orgVal.trim(), phones: phones });",
  "  }",
  "  return JSON.stringify({ contacts: matches, truncated: truncated });",
  "}",
].join("\n");

/** @throws {never} */
export function clampContactsLimit(limit?: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return DEFAULT_CONTACTS_LIMIT;
  }
  return Math.min(MAX_CONTACTS_LIMIT, Math.max(1, Math.trunc(limit)));
}

/** @throws {never} */
export function buildContactsOsascriptArgs(query: string, limit: number): readonly string[] {
  return ["-l", "JavaScript", "-e", CONTACTS_JXA_SCRIPT, "--", query, String(clampContactsLimit(limit))];
}

function cleanContactPhoneLabel(rawLabel: unknown): string {
  if (typeof rawLabel !== "string") {
    return "other";
  }
  const trimmed = rawLabel.trim();
  if (trimmed.length === 0) {
    return "other";
  }
  const unwrapped = /^_\$!<(.+)>!\$_$/.exec(trimmed);
  const cleaned = (unwrapped?.[1] ?? trimmed).trim();
  return cleaned.length > 0 ? cleaned.toLowerCase() : "other";
}

function normalizePhoneEntries(rawPhones: unknown): readonly ContactPhoneEntry[] {
  if (!Array.isArray(rawPhones)) {
    return [];
  }
  const seen = new Set<string>();
  const out: ContactPhoneEntry[] = [];
  for (const item of rawPhones) {
    if (typeof item !== "object" || item === null) {
      continue;
    }
    const rec = item as { readonly label?: unknown; readonly raw?: unknown };
    const raw = typeof rec.raw === "string" ? rec.raw.trim() : "";
    if (raw.length === 0) {
      continue;
    }
    const label = cleanContactPhoneLabel(rec.label);
    const e164 = normalizePhoneNumber(raw) ?? null;
    const dedupeKey = `${label}:${e164 ?? raw}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    out.push({ label, raw, e164 });
  }
  return out;
}

function parseRawContactsPayload(
  stdout: string,
  limit: number,
): { readonly ok: true; readonly contacts: readonly ContactEntry[]; readonly truncated: boolean } | { readonly ok: false } {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    return { ok: true, contacts: [], truncated: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed) as unknown;
  } catch {
    return { ok: false };
  }

  let rawContacts: unknown;
  let reportedTruncated = false;
  if (Array.isArray(parsed)) {
    rawContacts = parsed;
  } else if (typeof parsed === "object" && parsed !== null) {
    const obj = parsed as { readonly contacts?: unknown; readonly truncated?: unknown };
    rawContacts = obj.contacts;
    reportedTruncated = obj.truncated === true;
  } else {
    return { ok: false };
  }

  if (!Array.isArray(rawContacts)) {
    return { ok: false };
  }

  const normalized: ContactEntry[] = [];
  for (const item of rawContacts) {
    if (typeof item !== "object" || item === null) {
      continue;
    }
    const rec = item as {
      readonly name?: unknown;
      readonly nickname?: unknown;
      readonly organization?: unknown;
      readonly phones?: unknown;
    };
    const name = typeof rec.name === "string" && rec.name.trim().length > 0 ? rec.name.trim() : "Unnamed Contact";
    const org = typeof rec.organization === "string" ? rec.organization.trim() : "";
    const nickname = typeof rec.nickname === "string" ? rec.nickname.trim() : "";
    const phones = normalizePhoneEntries(rec.phones);
    normalized.push({
      name,
      ...(nickname.length > 0 && nickname.toLowerCase() !== name.toLowerCase() ? { nickname } : {}),
      ...(org.length > 0 && org.toLowerCase() !== name.toLowerCase() ? { organization: org } : {}),
      phones,
    });
  }

  const truncated = reportedTruncated || normalized.length > limit;
  return {
    ok: true,
    contacts: normalized.slice(0, limit),
    truncated,
  };
}

function extractExecErrorDetail(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const err = error as {
      readonly stderr?: unknown;
      readonly message?: unknown;
      readonly killed?: unknown;
      readonly code?: unknown;
    };
    if (err.killed === true) {
      return TIMED_OUT;
    }
    if (typeof err.stderr === "string" && err.stderr.trim().length > 0) {
      return err.stderr.trim().split("\n")[0]?.slice(0, 240) ?? "osascript failed";
    }
    if (typeof err.message === "string" && err.message.trim().length > 0) {
      return err.message.trim().split("\n")[0]?.slice(0, 240) ?? "osascript failed";
    }
    if (typeof err.code === "string" || typeof err.code === "number") {
      return `exit code ${String(err.code)}`;
    }
  }
  return "osascript execution failed";
}

function isContactsPermissionError(detail: string): boolean {
  const lower = detail.toLowerCase();
  return (
    lower.includes("-1743") ||
    lower.includes("not authorized") ||
    lower.includes("not permitted") ||
    lower.includes("privilege violation") ||
    lower.includes("permission denied") ||
    lower.includes("tcc") ||
    lower.includes("erraeeventnotpermitted")
  );
}

async function execOsascriptFor(args: readonly string[], waitMs = DEFAULT_OSASCRIPT_TIMEOUT_MS): Promise<OsascriptExecResult> {
  const res = await execFileAsync("osascript", [...args], {
    timeout: waitMs,
    maxBuffer: MAX_OSASCRIPT_BUFFER_BYTES,
    encoding: "utf8",
  });
  return {
    stdout: typeof res.stdout === "string" ? res.stdout : "",
    stderr: typeof res.stderr === "string" ? res.stderr : "",
  };
}

export async function searchContacts(
  query: string,
  options?: SearchContactsOptions,
): Promise<ContactsSearchResult> {
  const trimmed = query.trim();
  const limit = clampContactsLimit(options?.limit);

  if (options?.provider) {
    return options.provider(trimmed, limit);
  }

  const platform = options?.platform ?? process.platform;
  if (platform !== "darwin") {
    return {
      supported: false,
      platform,
      query: trimmed,
      contacts: [],
      reason: "unsupported_platform",
      hint: "The Contacts are on the person's Mac, and this computer is not one. Ask them for the phone number.",
    };
  }

  if (trimmed.length === 0) {
    return {
      supported: true,
      platform: "darwin",
      query: "",
      contacts: [],
    };
  }

  if (!hasEnoughContactsQuery(trimmed)) {
    return {
      supported: true,
      platform: "darwin",
      query: trimmed,
      contacts: [],
      hint: `Write at least ${String(MIN_CONTACTS_QUERY_LENGTH)} letters or digits to search Contacts.`,
    };
  }

  const execFn = options?.execOsascript ?? ((words: readonly string[]) => execOsascriptFor(words, options?.waitMs));
  const args = buildContactsOsascriptArgs(trimmed, limit);

  let output: OsascriptExecResult;
  try {
    output = await execFn(args);
  } catch (error: unknown) {
    const detail = extractExecErrorDetail(error);
    if (isContactsPermissionError(detail)) {
      return {
        supported: false,
        platform: "darwin",
        query: trimmed,
        contacts: [],
        reason: "permission_denied",
        hint: "This Mac does not let Bluebox look into the Contacts. The person can switch it on under System Settings, Privacy & Security, in Automation and in Contacts. Or ask them for the phone number.",
      };
    }
    return {
      supported: false,
      platform: "darwin",
      query: trimmed,
      contacts: [],
      reason: detail === TIMED_OUT ? "no_answer" : "unavailable",
      hint: `The Contacts of this Mac gave no answer (${detail}). Ask the person for the phone number.`,
    };
  }

  const parsed = parseRawContactsPayload(output.stdout, limit);
  if (!parsed.ok) {
    return {
      supported: false,
      platform: "darwin",
      query: trimmed,
      contacts: [],
      reason: "unavailable",
      hint: "The Contacts of this Mac gave an answer that Bluebox cannot read. Ask the person for the phone number.",
    };
  }

  return {
    supported: true,
    platform: "darwin",
    query: trimmed,
    contacts: parsed.contacts,
    ...(parsed.truncated ? { truncated: true } : {}),
  };
}
