// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"
import { isRecord, tryParseJsonRecord } from "@bluebox/core";
import { isSafeCloudAddress } from "./cloud-address.ts";
import { NOT_SAFE_MESSAGE, type HostedAccess } from "./hosted.ts";

const CLOUD_CALL_TIMEOUT_MS = 15_000;
const DTMF_PATTERN = /^[0-9*#,wW]{1,32}$/;

export const CLOUD_CALLS_OPENING_SOON =
  "Bluebox Cloud Phone is opening soon on app.blueboxphone.com. Until it opens, calls run through a Mac with an iPhone (see https://app.blueboxphone.com/phone).";

export interface CloudCallTurn {
  readonly speaker: string;
  readonly text: string;
}

export interface CloudCallRecord {
  readonly callId: string;
  readonly to: string;
  readonly status: string;
  readonly objective?: string;
  readonly result?: string | null;
  readonly answer?: string | null;
  readonly outcome?: string | null;
  readonly turns?: readonly CloudCallTurn[];
}

export type CloudCallAnswer<A> =
  | { readonly ok: true; readonly gives: A }
  | { readonly ok: false; readonly error: string; readonly message: string };

export interface StartCloudCallInput {
  readonly to: string;
  readonly objective: string;
  readonly voiceId?: string;
  readonly callerName?: string;
}

function messageFrom(body: Readonly<Record<string, unknown>> | undefined): string {
  if (body === undefined) return "";
  if (typeof body.message === "string" && body.message.trim() !== "") return body.message.trim();
  if (typeof body.error === "string" && body.error.trim() !== "") return body.error.trim();
  return "";
}

function codeFrom(body: Readonly<Record<string, unknown>> | undefined): string {
  if (body === undefined) return "";
  if (typeof body.code === "string" && body.code.trim() !== "") return body.code.trim();
  if (typeof body.error === "string" && body.error.trim() !== "") return body.error.trim();
  return "";
}

function parseTurns(raw: unknown): readonly CloudCallTurn[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const text = typeof entry.words === "string" ? entry.words : typeof entry.text === "string" ? entry.text : undefined;
    if (text === undefined) return [];
    const speaker =
      typeof entry.who === "string"
        ? entry.who
        : typeof entry.speaker === "string"
          ? entry.speaker
          : "unknown";
    return [{ speaker, text }];
  });
}

function parseCloudCall(raw: Readonly<Record<string, unknown>>, fallback: { readonly callId?: string; readonly to?: string; readonly objective?: string } = {}): CloudCallRecord {
  const inner = isRecord(raw.call) ? raw.call : raw;
  const callId = typeof inner.callId === "string" ? inner.callId : typeof inner.id === "string" ? inner.id : fallback.callId ?? "";
  const to = typeof inner.to === "string" ? inner.to : typeof inner.destination === "string" ? inner.destination : fallback.to ?? "";
  const status = typeof inner.status === "string" ? inner.status : "queued";
  const objective =
    typeof inner.task === "string"
      ? inner.task
      : typeof inner.objective === "string"
        ? inner.objective
        : fallback.objective;
  const result = typeof inner.result === "string" ? inner.result : inner.result === null ? null : undefined;
  const answer =
    typeof inner.answer === "string"
      ? inner.answer
      : inner.answer === null
        ? null
        : result !== undefined && result !== ""
          ? result
          : undefined;
  const outcome =
    typeof inner.outcome === "string"
      ? inner.outcome
      : inner.outcome === null
        ? null
        : result !== undefined && result !== ""
          ? result
          : undefined;
  const turns = parseTurns(inner.turns ?? raw.turns);
  return {
    callId,
    to,
    status,
    ...(objective === undefined ? {} : { objective }),
    ...(result === undefined ? {} : { result }),
    ...(answer === undefined ? {} : { answer }),
    ...(outcome === undefined ? {} : { outcome }),
    ...(turns === undefined ? {} : { turns }),
  };
}

async function askCloudCalls(
  access: HostedAccess,
  method: "GET" | "POST",
  route: string,
  body?: Readonly<Record<string, unknown>>,
): Promise<CloudCallAnswer<Readonly<Record<string, unknown>>>> {
  if (!isSafeCloudAddress(access.address)) {
    return { ok: false, error: "unsafe_address", message: NOT_SAFE_MESSAGE };
  }
  const url = `${access.address.replace(/\/+$/, "")}${route}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${access.key}`,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(CLOUD_CALL_TIMEOUT_MS),
    });
  } catch {
    return {
      ok: false,
      error: "NO_ANSWER",
      message: "Bluebox Cloud did not answer. Check your internet connection and try again.",
    };
  }
  const parsed = tryParseJsonRecord(await response.text());
  if (response.ok) {
    return { ok: true, gives: parsed ?? {} };
  }
  const code = codeFrom(parsed);
  if (response.status === 404 || response.status === 503 || code === "NOT_OPEN") {
    return { ok: false, error: "CLOUD_NOT_OPEN", message: CLOUD_CALLS_OPENING_SOON };
  }
  if (response.status === 401 || code === "SIGN_IN") {
    return {
      ok: false,
      error: "SIGN_IN",
      message: 'Your Bluebox key was rejected. Sign in at https://app.blueboxphone.com/account and enter a fresh key with "bluebox key add".',
    };
  }
  if (response.status === 402 || code === "NO_MONEY" || code === "NO_PLAN") {
    return {
      ok: false,
      error: code === "NO_PLAN" ? "NO_PLAN" : "NO_MONEY",
      message: messageFrom(parsed) || "Add funds or start the $9.99/mo plan at https://app.blueboxphone.com/plans to place Cloud Phone calls.",
    };
  }
  if (response.status === 403) {
    return {
      ok: false,
      error: code || "NOT_ALLOWED",
      message: messageFrom(parsed) || "Bluebox Cloud refused this request.",
    };
  }
  return {
    ok: false,
    error: code || `HTTP_${String(response.status)}`,
    message: messageFrom(parsed) || `Bluebox Cloud refused the request (HTTP ${String(response.status)}).`,
  };
}

export async function startCloudCall(access: HostedAccess, input: StartCloudCallInput): Promise<CloudCallAnswer<CloudCallRecord>> {
  const payload: Record<string, unknown> = {
    to: input.to,
    task: input.objective,
    ...(input.voiceId ? { voice: input.voiceId } : {}),
    ...(input.callerName ? { caller_name: input.callerName } : {}),
  };
  const answer = await askCloudCalls(access, "POST", "/v1/calls", payload);
  if (!answer.ok) return answer;
  const call = parseCloudCall(answer.gives, { to: input.to, objective: input.objective });
  if (call.callId === "") {
    return { ok: false, error: "bad_response", message: "Bluebox Cloud returned no callId." };
  }
  return { ok: true, gives: call };
}

export async function getCloudCallStatus(access: HostedAccess, callId: string): Promise<CloudCallAnswer<CloudCallRecord>> {
  const answer = await askCloudCalls(access, "GET", `/v1/calls/${encodeURIComponent(callId)}`);
  if (!answer.ok) return answer;
  return { ok: true, gives: parseCloudCall(answer.gives, { callId }) };
}

export async function sendCloudCallDtmf(
  access: HostedAccess,
  callId: string,
  digits: string,
): Promise<CloudCallAnswer<{ readonly callId: string; readonly sent: string }>> {
  const cleaned = digits.trim();
  if (!DTMF_PATTERN.test(cleaned)) {
    return { ok: false, error: "INVALID_DIGITS", message: "DTMF digits must contain only 0-9, *, #, comma, or w (1 to 32 characters)." };
  }
  const answer = await askCloudCalls(access, "POST", `/v1/calls/${encodeURIComponent(callId)}/dtmf`, { digits: cleaned });
  if (!answer.ok) return answer;
  return { ok: true, gives: { callId, sent: cleaned } };
}

export async function endCloudCall(
  access: HostedAccess,
  callId: string,
  reason?: string,
): Promise<CloudCallAnswer<{ readonly callId: string; readonly status: string }>> {
  const answer = await askCloudCalls(
    access,
    "POST",
    `/v1/calls/${encodeURIComponent(callId)}/end`,
    reason ? { reason } : {},
  );
  if (!answer.ok) return answer;
  const call = parseCloudCall(answer.gives, { callId });
  return { ok: true, gives: { callId: call.callId || callId, status: call.status || "ended" } };
}

export function isCloudCallTerminal(status: string): boolean {
  return ["done", "completed", "ended", "failed", "no_answer", "busy", "cancelled", "canceled"].includes(status.toLowerCase());
}
