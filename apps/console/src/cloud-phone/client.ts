// spec/cloud/money.md, "Story: Pay first, then use"; spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"
import { isRecord, type KeepGoingProblem, type WalletView } from "@bluebox/core";
import { readRefusal, type Reply } from "../cloud/client.ts";
import { withTimeout } from "../timeout.ts";

export type CloudCallDirection = "inbound" | "outbound";
export type CloudCallStatus = "starting" | "ringing" | "talking" | "done" | "failed";
export type CloudCarrierKind = "telnyx" | "twilio";

export interface CloudCallTurn {
  readonly who: "bluebox" | "them";
  readonly words: string;
  readonly at: number;
}

export interface CloudCallRecord {
  readonly id: string;
  readonly accountId: string;
  readonly direction: CloudCallDirection;
  readonly carrier: CloudCarrierKind;
  readonly fromNumber: string;
  readonly toNumber: string;
  readonly callerName: string;
  readonly task: string;
  readonly voice: string;
  readonly status: CloudCallStatus;
  readonly carrierCallId: string | null;
  readonly reservedMicros: number;
  readonly chargedMicros: number;
  readonly seconds: number;
  readonly maxSeconds: number;
  readonly day: number;
  readonly broke: boolean;
  readonly ending: boolean;
  readonly result: string;
  readonly createdAt: number;
  readonly endedAt: number | null;
  readonly turns: readonly CloudCallTurn[];
}

export interface CloudCallSummary {
  readonly reservedMicros: number;
  readonly spentMicros: number;
  readonly activeInbound: number;
  readonly activeOutbound: number;
  readonly availableMicros: number;
}

export interface CloudCallsSnapshot {
  readonly open: boolean;
  readonly summary: CloudCallSummary;
  readonly calls: readonly CloudCallRecord[];
}

export interface AccountPhoneNumber {
  readonly id: string;
  readonly accountId: string;
  readonly e164: string;
  readonly kind: "verified_caller_id" | "dedicated_bluebox";
  readonly carrier: CloudCarrierKind;
  readonly carrierNumberId: string | null;
  readonly monthlyCents: number;
  readonly status: "pending" | "active" | "released";
  readonly inboundEnabled: boolean;
  readonly outboundEnabled: boolean;
  readonly isDefault: boolean;
  readonly verifiedAt: number | null;
  readonly createdAt: number;
}

export interface PhoneAuthStartResult {
  readonly challengeId: string;
  readonly phoneMasked: string;
  readonly expiresAt: number;
}

export interface PhoneAuthVerifyResult {
  readonly accountId: string;
  readonly isNewAccount: boolean;
  readonly phoneMasked: string;
  readonly verifiedCallerId: string;
  readonly freeCallEligible: boolean;
  readonly agentPaired: boolean;
}

export interface StartedCloudCall {
  readonly callId: string;
  readonly carrier: CloudCarrierKind;
  readonly carrierCallId: string;
  readonly fromNumber: string;
  readonly toNumber: string;
}

export interface CloudPhonePlanState {
  readonly leftMicros: number;
  readonly planOpen: boolean;
  readonly planEnding: boolean;
  readonly freeCallAvailable: boolean;
  readonly keepGoingOn: boolean;
  readonly keepGoingLimitMicros: number;
  readonly keepGoingAddedMicros: number;
  readonly keepGoingProblem: KeepGoingProblem | null;
}

export interface DemoBundle {
  readonly calls: CloudCallsSnapshot;
  readonly numbers: readonly AccountPhoneNumber[];
  readonly plan: CloudPhonePlanState;
  readonly verifiedCallerId: string;
}

export interface CloudVoiceOption {
  readonly id: string;
  readonly name: string;
}

export const DEFAULT_AUTO_REFILL_LIMIT_MICROS = 50_000_000;
export const CLOUD_VOICES: readonly CloudVoiceOption[] = [
  { id: "ready_skylar", name: "Skylar" },
  { id: "ready_jacqueline", name: "Jacqueline" },
  { id: "ready_gemma", name: "Gemma" },
  { id: "ready_daniel", name: "Daniel" },
  { id: "ready_archie", name: "Archie" },
];
export const QUICK_CALL_PROMPTS = [
  "A table for 4, Friday at 7",
  "Move my appointment to next week",
  "Check if they have it in stock today",
] as const;

const ANSWER_TIMEOUT_MS = 25_000;

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function requestCloud<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<Reply<T>> {
  const timeout = withTimeout(signal, ANSWER_TIMEOUT_MS);
  try {
    const response = await fetch(path, {
      method,
      credentials: "include",
      headers: {
        ...(method === "GET" ? {} : { "x-bluebox": "1" }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(timeout === undefined ? {} : { signal: timeout }),
    });
    const parsed = await readJson(response);
    if (response.ok) {
      return { ok: true, gives: parsed as T };
    }
    const refusal = readRefusal(parsed);
    if (refusal !== undefined) {
      return { ok: false, refusal };
    }
    return {
      ok: false,
      refusal: {
        error: response.status === 401 ? "SIGN_IN" : response.status === 503 ? "NOT_OPEN" : "BAD_REQUEST",
        message: "That request did not go through. Try again.",
      },
    };
  } catch {
    return {
      ok: false,
      refusal: {
        error: "NO_ANSWER",
        message: "No answer came. Check your connection, then try again.",
      },
    };
  }
}

export function startPhoneSignIn(phone: string, agentPairCode?: string, signal?: AbortSignal): Promise<Reply<PhoneAuthStartResult>> {
  const payload = agentPairCode === undefined || agentPairCode === "" ? { phone } : { phone, agentPairCode };
  return requestCloud<PhoneAuthStartResult>("POST", "/api/cloud/auth/phone/start", payload, signal);
}

export function verifyPhoneSignIn(challengeId: string, code: string, agreed?: number, signal?: AbortSignal): Promise<Reply<PhoneAuthVerifyResult>> {
  return requestCloud<PhoneAuthVerifyResult>("POST", "/api/cloud/auth/phone/verify", { challengeId, code, ...(agreed === undefined ? {} : { agreed }) }, signal);
}

export function fetchCloudHealth(
  signal?: AbortSignal,
): Promise<Reply<{ readonly capabilities?: { readonly phone_sms_auth?: boolean; readonly cloud_calls?: boolean } }>> {
  return requestCloud("GET", "/v1/health", undefined, signal);
}

export function fetchCloudCalls(signal?: AbortSignal): Promise<Reply<CloudCallsSnapshot>> {
  return requestCloud<CloudCallsSnapshot>("GET", "/api/cloud/calls", undefined, signal);
}

export function startCloudCall(
  input: {
    readonly to: string;
    readonly task: string;
    readonly callerName: string;
    readonly from?: string;
    readonly voice?: string;
  },
  signal?: AbortSignal,
): Promise<Reply<StartedCloudCall>> {
  return requestCloud<StartedCloudCall>("POST", "/api/cloud/calls", input, signal);
}

export function endCloudCall(callId: string, signal?: AbortSignal): Promise<Reply<{ readonly ok: true }>> {
  return requestCloud<{ readonly ok: true }>("POST", `/api/cloud/calls/${encodeURIComponent(callId)}/end`, {}, signal);
}

export function sendCloudCallDtmf(callId: string, digits: string, signal?: AbortSignal): Promise<Reply<{ readonly ok: true; readonly digits: string }>> {
  return requestCloud<{ readonly ok: true; readonly digits: string }>("POST", `/api/cloud/calls/${encodeURIComponent(callId)}/dtmf`, { digits }, signal);
}

export function fetchCloudNumbers(signal?: AbortSignal): Promise<Reply<{ readonly numbers: readonly AccountPhoneNumber[] }>> {
  return requestCloud<{ readonly numbers: readonly AccountPhoneNumber[] }>("GET", "/api/cloud/numbers", undefined, signal);
}

export function provisionDedicatedBlueboxNumber(
  input: { readonly areaCode?: string; readonly carrier?: CloudCarrierKind } = {},
  signal?: AbortSignal,
): Promise<Reply<{ readonly number: AccountPhoneNumber }>> {
  return requestCloud<{ readonly number: AccountPhoneNumber }>("POST", "/api/cloud/numbers/dedicated", input, signal);
}

export function releaseCloudPhoneNumber(id: string, signal?: AbortSignal): Promise<Reply<{ readonly ok: true }>> {
  return requestCloud<{ readonly ok: true }>("DELETE", `/api/cloud/numbers/${encodeURIComponent(id)}`, undefined, signal);
}

export function startCallerIdVerify(
  number: string,
  channel: "sms" | "voice" = "sms",
  signal?: AbortSignal,
): Promise<Reply<{ readonly verificationId: string; readonly e164: string; readonly channel: "sms" | "voice"; readonly expiresAt: number }>> {
  return requestCloud("POST", "/api/cloud/numbers/verify/start", { number, channel }, signal);
}

export function confirmCallerIdVerify(
  verificationId: string,
  code: string,
  signal?: AbortSignal,
): Promise<Reply<{ readonly number: AccountPhoneNumber }>> {
  return requestCloud("POST", "/api/cloud/numbers/verify/confirm", { verificationId, code }, signal);
}

export async function fetchCloudPlanState(signal?: AbortSignal): Promise<Reply<CloudPhonePlanState>> {
  const reply = await requestCloud<WalletView>("GET", "/api/cloud/wallet", undefined, signal);
  if (!reply.ok) return reply;
  return { ok: true, gives: planStateFromWallet(reply.gives) };
}

export async function setCloudAutoRefill(on: boolean, limitMicros: number, signal?: AbortSignal): Promise<Reply<CloudPhonePlanState>> {
  const reply = await requestCloud<WalletView>("POST", "/api/cloud/wallet/keep-going", { on, limit: limitMicros }, signal);
  if (!reply.ok) return reply;
  return { ok: true, gives: planStateFromWallet(reply.gives) };
}

export function planStateFromWallet(wallet: WalletView): CloudPhonePlanState {
  const keepGoing = isRecord(wallet.keepGoing) ? wallet.keepGoing : null;
  return {
    leftMicros: typeof wallet.left === "number" ? wallet.left : 0,
    planOpen: wallet.plan.open,
    planEnding: wallet.plan.ending,
    freeCallAvailable: wallet.freeCall.answer === "ItIsThere",
    keepGoingOn: keepGoing !== null && keepGoing.isOn === true,
    keepGoingLimitMicros: keepGoing !== null && typeof keepGoing.limit === "number" ? keepGoing.limit : DEFAULT_AUTO_REFILL_LIMIT_MICROS,
    keepGoingAddedMicros: keepGoing !== null && typeof keepGoing.addedThisMonth === "number" ? keepGoing.addedThisMonth : 0,
    keepGoingProblem:
      keepGoing !== null && (keepGoing.problem === "CardSaidNo" || keepGoing.problem === "NeedsYou" || keepGoing.problem === "NoCard")
        ? keepGoing.problem
        : null,
  };
}

export function isActiveCall(call: Pick<CloudCallRecord, "status">): boolean {
  return call.status === "starting" || call.status === "ringing" || call.status === "talking";
}

export function formatPhoneDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `+1 (${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return raw;
}

export function formatMicrosAsDollars(micros: number): string {
  const cents = Math.round(micros / 10_000);
  const whole = Math.floor(Math.abs(cents) / 100);
  const rem = Math.abs(cents) % 100;
  const sign = cents < 0 ? "-" : "";
  return rem === 0 ? `${sign}$${whole}` : `${sign}$${whole}.${String(rem).padStart(2, "0")}`;
}

export function naturalOpeningPreview(callerName: string, task: string): string {
  const cleanName = callerName.trim();
  const cleanTask = task.trim();
  if (cleanName === "" && cleanTask === "") {
    return "Hi — quick question for you.";
  }
  if (cleanName === "") {
    return `Hi — ${cleanTask}`;
  }
  return cleanTask === "" ? `Hi, calling for ${cleanName}.` : `Hi, calling for ${cleanName} — ${cleanTask}`;
}

export function createDemoBundle(verifiedCallerId = "+14155550199"): DemoBundle {
  const now = Math.floor(Date.now() / 1000);
  const dedicated = "+14155550142";
  const calls: readonly CloudCallRecord[] = [
    {
      id: "demo_in_1",
      accountId: "demo_acc",
      direction: "inbound",
      carrier: "telnyx",
      fromNumber: "+14155550177",
      toNumber: dedicated,
      callerName: "Alex",
      task: "Answer missed calls and take a one-sentence message",
      voice: "Skylar",
      status: "talking",
      carrierCallId: "demo_cc_in_1",
      reservedMicros: 270_000,
      chargedMicros: 0,
      seconds: 24,
      maxSeconds: 180,
      day: Math.floor(now / 86_400),
      broke: false,
      ending: false,
      result: "",
      createdAt: now - 24,
      endedAt: null,
      turns: [
        { who: "bluebox", words: "Hi, you reached Alex's line — how can I help?", at: now - 22 },
        { who: "them", words: "Hey, this is Westside Auto. Your car is ready for pickup until 6.", at: now - 14 },
        { who: "bluebox", words: "Got it, ready until 6. Anything else I should pass along?", at: now - 8 },
      ],
    },
    {
      id: "demo_out_1",
      accountId: "demo_acc",
      direction: "outbound",
      carrier: "telnyx",
      fromNumber: verifiedCallerId,
      toNumber: "+14155550188",
      callerName: "Alex",
      task: "Ask if they have a table for 4 Friday at 7",
      voice: "Skylar",
      status: "talking",
      carrierCallId: "demo_cc_out_1",
      reservedMicros: 900_000,
      chargedMicros: 0,
      seconds: 19,
      maxSeconds: 600,
      day: Math.floor(now / 86_400),
      broke: false,
      ending: false,
      result: "",
      createdAt: now - 19,
      endedAt: null,
      turns: [
        { who: "them", words: "Luigi's Brentwood, how can I help?", at: now - 17 },
        { who: "bluebox", words: "Hi, calling for Alex — do you have a table for 4 this Friday at 7?", at: now - 11 },
      ],
    },
  ];
  const numbers: readonly AccountPhoneNumber[] = [
    {
      id: "demo_num_cid",
      accountId: "demo_acc",
      e164: verifiedCallerId,
      kind: "verified_caller_id",
      carrier: "telnyx",
      carrierNumberId: null,
      monthlyCents: 0,
      status: "active",
      inboundEnabled: false,
      outboundEnabled: true,
      isDefault: true,
      verifiedAt: now - 300,
      createdAt: now - 300,
    },
  ];
  return {
    verifiedCallerId,
    calls: {
      open: true,
      summary: {
        reservedMicros: 1_170_000,
        spentMicros: 0,
        activeInbound: 1,
        activeOutbound: 1,
        availableMicros: 8_830_000,
      },
      calls,
    },
    numbers,
    plan: {
      leftMicros: 10_000_000,
      planOpen: true,
      planEnding: false,
      freeCallAvailable: true,
      keepGoingOn: false,
      keepGoingLimitMicros: DEFAULT_AUTO_REFILL_LIMIT_MICROS,
      keepGoingAddedMicros: 0,
      keepGoingProblem: null,
    },
  };
}
