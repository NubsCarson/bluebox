import type { AccountView, AskView, CallsView, CloudCalls, DemoAnswerView, DemoView, DeskView, OfferView, RefusalCode, WalletView } from "@bluebox/core";
import { withTimeout } from "../timeout.ts";

export interface Refusal {
  readonly error: RefusalCode | "NO_ANSWER";
  readonly message: string;
}

export type Reply<T> = { readonly ok: true; readonly gives: T } | { readonly ok: false; readonly refusal: Refusal };

type Gives<K extends keyof CloudCalls> = CloudCalls[K]["gives"];

type ParamsOf<Name extends string> = Name extends `${string}:${infer Param}/${infer Rest}`
  ? Param | ParamsOf<Rest>
  : Name extends `${string}:${infer Param}`
    ? Param
    : never;

export type Sending<K extends keyof CloudCalls> = {
  readonly signal?: AbortSignal;
} & (CloudCalls[K]["asks"] extends null ? { readonly asks?: undefined } : { readonly asks: CloudCalls[K]["asks"] }) &
  ([ParamsOf<K>] extends [never]
    ? { readonly params?: undefined }
    : { readonly params: Readonly<Record<ParamsOf<K>, string>> });

const ANSWER_TIMEOUT_MS = 30_000;

type FieldKind = "string" | "number" | "boolean" | "list" | "record";

function kindOf(value: unknown): string {
  if (Array.isArray(value)) return "list";
  return typeof value === "object" && value !== null ? "record" : typeof value;
}

function has<T>(fields: Readonly<Partial<Record<keyof T & string, FieldKind>>>): (value: unknown) => value is T {
  return (value): value is T =>
    kindOf(value) === "record" &&
    Object.entries(fields).every(([name, kind]) => kindOf((value as Readonly<Record<string, unknown>>)[name]) === kind);
}

const isAccount = has<AccountView>({ id: "string", email: "string", owner: "boolean", passkeys: "list", projects: "list" });
const isWallet = has<WalletView>({ left: "number", stopped: "boolean", frozen: "boolean", plan: "record", lines: "list" });
const isDesk = has<DeskView>({ stopped: "boolean", dayTotal: "number", dayLimit: "number", held: "list", missing: "list", attention: "list" });
const isDemo = has<DemoView>({ id: "string", secondsLeft: "number" });
const isDemoAnswer = has<DemoAnswerView>({ heard: "string", said: "string", sound: "string", secondsLeft: "number" });
const isCalls = has<CallsView>({ open: "boolean", freeSeconds: "number", paidSeconds: "number", voices: "list", calls: "list" });
const isUrl = has<{ readonly url: string }>({ url: "string" });
const isCode = has<{ readonly code: string; readonly account: AccountView }>({ code: "string", account: "record" });
const isNothing = (value: unknown): value is null => value === null;

const ANSWERS: { readonly [K in keyof CloudCalls]: (value: unknown) => value is Gives<K> } = {
  "GET /api/cloud/offer": has<OfferView>({ signupsOpen: "boolean", stopped: "boolean", dayLimit: "number", items: "list", prices: "list" }),
  "POST /api/cloud/codes": has<Gives<"POST /api/cloud/codes">>({ codeId: "string" }),
  "POST /api/cloud/sessions": isAccount,
  "POST /api/cloud/passkeys/challenge": has<Gives<"POST /api/cloud/passkeys/challenge">>({ challenge: "string", rpId: "string" }),
  "POST /api/cloud/passkeys/sign-in": isAccount,
  "POST /api/cloud/links/claim": has<Gives<"POST /api/cloud/links/claim">>({ linkId: "string", key: "string", socket: "string" }),
  "POST /api/cloud/keys/claim": has<Gives<"POST /api/cloud/keys/claim">>({ key: "string" }),
  "GET /api/cloud/account": isAccount,
  "DELETE /api/cloud/account": isNothing,
  "DELETE /api/cloud/sessions": isNothing,
  "DELETE /api/cloud/sessions/all": isNothing,
  "POST /api/cloud/passkeys": isAccount,
  "DELETE /api/cloud/passkeys/:id": isAccount,
  "POST /api/cloud/projects": isAccount,
  "POST /api/cloud/projects/:id/keys": has<Gives<"POST /api/cloud/projects/:id/keys">>({ key: "string", account: "record" }),
  "DELETE /api/cloud/keys/:id": isAccount,
  "POST /api/cloud/keys/code": has<Gives<"POST /api/cloud/keys/code">>({ code: "string", expiresAt: "number", account: "record" }),
  "POST /api/cloud/projects/:id/links": isCode,
  "POST /api/cloud/links/:id/code": isCode,
  "DELETE /api/cloud/links/:id": isAccount,
  "DELETE /api/cloud/links/:id/agents/:agent": isAccount,
  "GET /api/cloud/asks/:id": has<AskView>({ id: "string", agentName: "string", returnsTo: "string", permissions: "list" }),
  "POST /api/cloud/asks/:id": has<Gives<"POST /api/cloud/asks/:id">>({ returnTo: "string" }),
  "GET /api/cloud/wallet": isWallet,
  "POST /api/cloud/wallet/stopped": isWallet,
  "POST /api/cloud/wallet/day-limit": isWallet,
  "POST /api/cloud/checkout": isUrl,
  "POST /api/cloud/checkout/arrived": isWallet,
  "POST /api/cloud/portal": isUrl,
  "GET /api/cloud/calls": isCalls,
  "POST /api/cloud/calls": isCalls,
  "POST /api/cloud/calls/:id/end": isCalls,
  "DELETE /api/cloud/voice": isCalls,
  "GET /api/cloud/desk": isDesk,
  "POST /api/cloud/desk/switch": isDesk,
  "POST /api/cloud/desk/day-limit": isDesk,
  "POST /api/cloud/desk/freeze": isDesk,
  "POST /api/cloud/desk/done": isDesk,
};

const isRefusal = has<Refusal>({ error: "string", message: "string" });

function noAnswer(method: string): Reply<never> {
  return {
    ok: false,
    refusal: {
      error: "NO_ANSWER",
      message:
        method === "GET"
          ? "No answer came. Check your connection, then try again."
          : "No answer came, so we do not know if it worked. Reload this page and look before you try again.",
    },
  };
}

export async function callCloud<K extends keyof CloudCalls>(name: K, sending: Sending<K>): Promise<Reply<Gives<K>>> {
  const [method = "GET", pattern = "/"] = name.split(" ");
  const params: Readonly<Record<string, string>> = sending.params ?? {};
  const path = pattern.replace(/:([a-z]+)/g, (_, param: string) => encodeURIComponent(params[param] ?? ""));
  try {
    const response = await fetch(path, {
      method,
      headers: {
        accept: "application/json",
        ...(method === "GET" ? {} : { "x-bluebox": "1" }),
        ...(sending.asks === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(sending.asks === undefined ? {} : { body: JSON.stringify(sending.asks) }),
      signal: withTimeout(sending.signal, ANSWER_TIMEOUT_MS) ?? null,
    });
    const body = (await response.json()) as unknown;
    if (!response.ok) {
      return isRefusal(body) ? { ok: false, refusal: body } : noAnswer(method);
    }
    return ANSWERS[name](body) ? { ok: true, gives: body } : noAnswer(method);
  } catch {
    return noAnswer(method);
  }
}

async function sendClip<T>(path: string, clip: Blob, good: (body: unknown) => body is T): Promise<Reply<T>> {
  const form = new FormData();
  form.set("file", clip, "clip");
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { accept: "application/json", "x-bluebox": "1" },
      body: form,
      signal: withTimeout(undefined, ANSWER_TIMEOUT_MS) ?? null,
    });
    const body = (await response.json()) as unknown;
    if (!response.ok) {
      return isRefusal(body) ? { ok: false, refusal: body } : noAnswer("POST");
    }
    return good(body) ? { ok: true, gives: body } : noAnswer("POST");
  } catch {
    return noAnswer("POST");
  }
}

export function sendVoice(clip: File): Promise<Reply<CallsView>> {
  return sendClip("/api/cloud/voice", clip, isCalls);
}

// spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up"
export function startDemo(clip: Blob): Promise<Reply<DemoView>> {
  return sendClip("/api/cloud/demo", clip, isDemo);
}

export function sayInDemo(id: string, clip: Blob): Promise<Reply<DemoAnswerView>> {
  return sendClip(`/api/cloud/demo/${encodeURIComponent(id)}/say`, clip, isDemoAnswer);
}
