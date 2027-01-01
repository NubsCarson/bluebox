// spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens / An AI app is connected with one click in Bluebox, and stays connected until the person takes it back"
import path from "node:path";
import { AgentRules, isRecord, tryParseJsonRecord, type AccountAtHome, type AppAnswer, type AppCalls, type EarlierCalls, type ErrandView, type FindView, type PickUpView, type SetUpView, type StartView, type WholeEarlierCall } from "@bluebox/core";
import { readTextIfExists } from "@bluebox/voice";
import { readRelayAddress } from "./relay.ts";
import { nameCommand } from "./runner.ts";
import { wakeBluebox } from "./wake-up.ts";

const LONGEST_START_MS = 120_000;
const LONGEST_LOOK_MS = 20_000;
export const CLOSED_MESSAGE = 'Bluebox is not open on this computer. Open the Bluebox app, or run "pnpm bluebox serve" in the background, then try again.';
const CLOSED = { ok: false, error: "bluebox_closed", message: nameCommand(CLOSED_MESSAGE) } as const;
const TOO_OLD = { ok: false, error: "bluebox_too_old", message: "The Bluebox that is awake on this computer is an older one and does not know this yet. Stop it once, and the new one starts by itself." } as const;

export function callsOfTheOpenBluebox(dataDir: string, root?: string): AppCalls {
  const ask = async <A>(method: "GET" | "POST", route: string, body: unknown, longestMs: number, read: (gives: unknown) => A): Promise<AppAnswer<A>> => {
    const woken = root === undefined ? undefined : await wakeBluebox(dataDir, root);
    if (woken !== undefined && !woken.isAwake && woken.why !== "") return { ...CLOSED, message: `Bluebox could not start: ${woken.why}` };
    const address = readRelayAddress(dataDir);
    const key = (readTextIfExists(path.join(dataDir, "console-key")) ?? "").trim();
    if (address === undefined || key === "") return CLOSED;
    let response: Response;
    try {
      response = await fetch(`${address}/api/console/${route}`, {
        method,
        headers: { "x-bluebox-console": key, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(longestMs),
      });
    } catch (cause: unknown) {
      return cause instanceof DOMException ? { ok: false, error: "too_slow", message: "Bluebox took too long to answer. Look with call_status whether the call is on its way before you try again." } : CLOSED;
    }
    const said: unknown = tryParseJsonRecord(await response.text());
    if (response.ok) return { ok: true, gives: read(said) };
    const { error, message } = isRecord(said) ? said : {};
    if (response.status === 404 && message === undefined) return TOO_OLD;
    return { ok: false, error: typeof error === "string" ? error : "failed", message: typeof message === "string" ? message : CLOSED_MESSAGE };
  };
  return {
    find: (asked) => ask("POST", "find", asked, LONGEST_LOOK_MS, (gives) => gives as FindView),
    start: (app, wish) => ask("POST", "call", { ...wish, app }, LONGEST_START_MS, (gives) => gives as StartView),
    dial: (callId, again) => ask("POST", "dial", { callId, again }, LONGEST_START_MS, () => null),
    errands: () => ask("GET", "errands", undefined, LONGEST_LOOK_MS, (gives) => (isRecord(gives) && Array.isArray(gives.errands) ? (gives.errands as readonly ErrandView[]) : [])),
    stop: (errandId) => ask("POST", "stop-errand", { errandId }, LONGEST_LOOK_MS, () => null),
    past: (asked) => ask("GET", `calls?${new URLSearchParams(asked).toString()}`, undefined, LONGEST_LOOK_MS, (gives) => gives as EarlierCalls),
    read: (callId) => ask("GET", `calls/${encodeURIComponent(callId)}`, undefined, LONGEST_LOOK_MS, (gives) => gives as WholeEarlierCall),
    forget: (callId) => ask("POST", "action", { action: "forgetCall", payload: { callId } }, LONGEST_LOOK_MS, () => null),
    forgetAll: () => ask("POST", "forget-all", {}, LONGEST_LOOK_MS, (gives) => gives as { readonly deleted: number }),
    setUp: (asked) => ask("POST", "set-up", asked, LONGEST_LOOK_MS + AgentRules.longestWaitSeconds * 1000, (gives) => gives as SetUpView),
    pickUp: (asked) => ask("POST", "pick-up", asked, LONGEST_START_MS, (gives) => gives as PickUpView),
    account: () => ask("GET", "account", undefined, LONGEST_LOOK_MS, (gives) => gives as AccountAtHome),
    offersTheOwnVoice: (errandId) => ask("POST", "own-voice-offer", { errandId }, LONGEST_LOOK_MS, (gives) => isRecord(gives) && gives.offers === true),
  };
}
