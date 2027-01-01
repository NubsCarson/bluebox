// spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"
import { spawn } from "node:child_process";
import path from "node:path";
import {
  Sessions,
  formatPhoneDisplay,
  isRecord,
  normalizePhoneNumber,
  scrubSecrets,
  toErrorMessage,
  tryParseJsonRecord,
  type ConsoleSessionMessage,
  type ConsoleSessionView,
} from "@bluebox/core";
import { readModel, type SavedModel } from "./account.ts";
import type { CallRoute } from "./commands/setup.ts";

type RouteMode = NonNullable<CallRoute["mode"]>;

const MAX_SESSIONS = 50;
const MAX_ROUNDS = 6;
const MAX_TASK_CHARS = 300;
const MAX_SAID_CHARS = 2000;
const MODEL_TIMEOUT_MS = 60_000;
const NO_MODEL = "Sign in first, so that Bluebox has a language model to think with.";

const AGENT_PROMPT = [
  "You are Bluebox, an assistant that makes phone calls for the person you are talking to.",
  "They tell you whom to call and what they want. You never dial yourself: you propose the call with propose_call, the person sees the number and the task and says yes, and then Bluebox calls, talks and hangs up.",
  "Find the number with contacts_search when they name a person or a business in their contacts. If they give a number, use it. Never invent a number: ask for it.",
  "Ask one short question when something the call needs is missing, such as their name, a date or a booking reference. Do not ask for what the call does not need.",
  `The task is written for the AI that will speak on the call: what to achieve, the facts it needs and what to accept. Plain sentences, at most ${String(MAX_TASK_CHARS)} characters.`,
  "After propose_call, tell the person in one sentence whom you will call and what for, and ask whether to call. Keep every answer short and plain, with no markdown.",
].join(" ");

const TOOLS = [
  {
    type: "function",
    function: {
      name: "contacts_search",
      description: "Search the person's Mac contacts by name or business. Read-only.",
      parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_call",
      description: "Show the person the number and the task of the call. Nothing is dialed until they say yes.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Who is called, as the person would say it" },
          number: { type: "string", description: "Phone number with country code, like +14155550101" },
          task: { type: "string", description: `What the calling AI must achieve, at most ${String(MAX_TASK_CHARS)} characters` },
        },
        required: ["name", "number", "task"],
      },
    },
  },
] as const;

interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
}

type ModelMessage =
  | { readonly role: "system" | "user"; readonly content: string }
  | { readonly role: "assistant"; readonly content: string; readonly tool_calls?: readonly unknown[] }
  | { readonly role: "tool"; readonly tool_call_id: string; readonly content: string };

interface ModelAnswer {
  readonly text: string;
  readonly calls: readonly ToolCall[];
  readonly raw: readonly unknown[];
}

function readAnswer(body: unknown): ModelAnswer | undefined {
  const choices = isRecord(body) && Array.isArray(body.choices) ? body.choices : [];
  const message: unknown = isRecord(choices[0]) ? choices[0].message : undefined;
  if (!isRecord(message)) return undefined;
  const raw: readonly unknown[] = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  const calls = raw.flatMap((call): ToolCall[] => {
    if (!isRecord(call) || !isRecord(call.function) || typeof call.function.name !== "string") return [];
    const input = tryParseJsonRecord(typeof call.function.arguments === "string" ? call.function.arguments : "{}");
    return [{ id: typeof call.id === "string" ? call.id : call.function.name, name: call.function.name, input: input ?? {} }];
  });
  return { text: typeof message.content === "string" ? message.content.trim() : "", calls, raw };
}

async function askModel(model: SavedModel, messages: readonly ModelMessage[], withTools: boolean): Promise<ModelAnswer> {
  const response = await fetch(`${model.url}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(model.key === "" ? {} : { authorization: `Bearer ${model.key}` }) },
    body: JSON.stringify({
      ...(model.model === "" ? {} : { model: model.model }),
      messages,
      max_tokens: 600,
      ...(withTools ? { tools: TOOLS } : {}),
    }),
    signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
    redirect: "error",
  });
  const body = tryParseJsonRecord(await response.text());
  if (!response.ok) {
    const said = isRecord(body?.error) ? body.error.message : body?.message;
    throw new Error(typeof said === "string" && said !== "" ? said : `The language model answered ${String(response.status)}.`);
  }
  const answer = readAnswer(body);
  if (answer === undefined) throw new Error("The language model gave an answer Bluebox does not understand.");
  return answer;
}

export interface CallOutcome {
  readonly ok: boolean;
  readonly detail: string;
}

export interface SessionDeskOptions {
  readonly dataDir: string;
  readonly act: (action: string, payload: Readonly<Record<string, unknown>>) => Promise<string>;
  readonly posture: () => Promise<string>;
  readonly preparedCallFor: (destination: string) => Promise<string>;
  readonly turnsOf: (callId: string) => Promise<readonly { readonly speaker: string; readonly text: string }[]>;
  readonly searchContacts: (query: string) => Promise<unknown>;
  readonly placeCall?: (callId: string, onProgress: (line: string) => void, mode: RouteMode) => Promise<CallOutcome>;
  readonly route: () => Promise<CallRoute>;
}

export interface SessionDesk {
  readonly view: () => readonly ConsoleSessionView[];
  readonly open: () => string;
  readonly say: (sessionId: string, text: string) => string;
  readonly withdraw: (sessionId: string) => string;
  readonly confirm: (sessionId: string, destination: string, task: string) => string;
  readonly idle: () => Promise<void>;
}

interface Entry {
  readonly sessionId: string;
  title: string;
  session: Sessions.Session;
  name: string;
  readonly messages: ConsoleSessionMessage[];
  readonly history: ModelMessage[];
  working: string;
  notice: string;
}

export function placeCallWithBluebox(dataDir: string): NonNullable<SessionDeskOptions["placeCall"]> {
  return (callId, onProgress, mode) =>
    new Promise((resolve) => {
      const child = spawn(
        process.execPath,
        [
          path.join(import.meta.dirname, "main.ts"),
          "call",
          "live",
          "--id",
          callId,
          ...(mode === "MacContinuity" ? ["--auto-ui"] : []),
          "--json",
          "--data-dir",
          dataDir,
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      let out = "";
      child.stdout.on("data", (chunk: Buffer) => {
        out += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk: Buffer) => {
        const line = chunk.toString("utf8").trim().split("\n").at(-1)?.trim() ?? "";
        if (line !== "") onProgress(scrubSecrets(line).text.slice(0, 200));
      });
      child.on("error", (cause) => {
        resolve({ ok: false, detail: toErrorMessage(cause) });
      });
      child.on("close", (code) => {
        const result = tryParseJsonRecord(out.trim());
        const said = code === 0 ? result?.message : (result?.error ?? result?.message);
        const detail = typeof said === "string" ? said : "";
        resolve({ ok: code === 0, detail: scrubSecrets(detail === "" && code !== 0 ? "The call could not start, and Bluebox did not say why." : detail).text });
      });
    });
}

export function createSessionDesk(options: SessionDeskOptions): SessionDesk {
  const entries: Entry[] = [];
  const running = new Set<Promise<void>>();
  const placeCall = options.placeCall ?? placeCallWithBluebox(options.dataDir);
  let counter = 0;

  const find = (sessionId: string) => entries.find((entry) => entry.sessionId === sessionId);

  const send = (entry: Entry, event: Sessions.Event): boolean => {
    if (!Sessions.enabled(entry.session, event)) return false;
    entry.session = Sessions.step(entry.session, event);
    return true;
  };

  const background = (entry: Entry, working: string, work: () => Promise<void>) => {
    entry.working = working;
    entry.notice = "";
    const task = work()
      .catch((cause: unknown) => {
        entry.notice = scrubSecrets(toErrorMessage(cause)).text;
      })
      .finally(() => {
        entry.working = "";
        running.delete(task);
      });
    running.add(task);
  };

  const propose = (entry: Entry, input: Readonly<Record<string, unknown>>): string => {
    const number = normalizePhoneNumber(typeof input.number === "string" ? input.number : "");
    const task = typeof input.task === "string" ? input.task.trim() : "";
    if (!number) return "That is not a phone number with a country code. Ask the person for the number.";
    if (task === "" || task.length > MAX_TASK_CHARS) return `The task must be 1 to ${String(MAX_TASK_CHARS)} characters. Write it shorter.`;
    if (!send(entry, { type: "propose", destination: number, task })) return "This session has already called. A second call needs a new session.";
    entry.name = typeof input.name === "string" ? input.name.trim().slice(0, 80) : "";
    return "The person now sees this number and task. Ask them whether to call.";
  };

  const think = async (entry: Entry) => {
    const model = readModel(options.dataDir);
    if (model === undefined) throw new Error(NO_MODEL);
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const answer = await askModel(model, [{ role: "system", content: AGENT_PROMPT }, ...entry.history], true);
      entry.history.push({ role: "assistant", content: answer.text, ...(answer.raw.length > 0 ? { tool_calls: answer.raw } : {}) });
      if (answer.calls.length === 0) {
        entry.messages.push({ from: "agent", text: answer.text === "" ? "Tell me whom to call and what for." : answer.text });
        return;
      }
      for (const call of answer.calls) {
        const result =
          call.name === "propose_call"
            ? propose(entry, call.input)
            : call.name === "contacts_search"
              ? JSON.stringify(await options.searchContacts(typeof call.input.query === "string" ? call.input.query : ""))
              : "There is no such tool.";
        entry.history.push({ role: "tool", tool_call_id: call.id, content: result });
      }
    }
    entry.messages.push({ from: "agent", text: "I could not work that out. Tell me the number and what you want from the call." });
  };

  const report = async (entry: Entry, outcome: CallOutcome) => {
    const turns = await options.turnsOf(entry.session.callId);
    const said = turns.filter((turn) => turn.speaker !== "TurnSystem").map((turn) => `${turn.speaker === "TurnAgent" ? "Bluebox" : "They"}: ${turn.text}`);
    if (said.length === 0) {
      entry.messages.push({ from: "agent", text: outcome.ok ? "The call ended before anybody spoke." : "The call did not go through." });
      return;
    }
    const model = readModel(options.dataDir);
    const summary =
      model === undefined
        ? undefined
        : await askModel(
            model,
            [
              { role: "system", content: "You report a finished phone call to the person it was made for. Say in one to three plain sentences what was agreed or learned, and what is still open. No markdown." },
              { role: "user", content: `The task was: ${entry.session.called.task}\n\nWhat was said:\n${said.join("\n")}` },
            ],
            false,
          ).catch(() => undefined);
    entry.messages.push({ from: "agent", text: summary?.text || "The call is over. What was said is below." });
  };

  const call = async (entry: Entry, destination: string, task: string) => {
    const { mode, missing } = await options.route();
    if (mode === null || missing.length > 0) {
      throw new Error(`Nothing was called. ${missing.join(" ") || "This computer has no way to place a call yet."}`);
    }
    if ((await options.posture()) === "LocalSafe") {
      const refused = await options.act("setPosture", { nextPosture: "Supervised" });
      if (refused !== "") throw new Error(refused);
    }
    const notAllowed = await options.act("addAllowlistNumber", { destination });
    if (notAllowed !== "") throw new Error(notAllowed);
    const notPrepared = await options.act("prepareCall", { mode, destination, objective: task });
    if (notPrepared !== "") throw new Error(notPrepared);
    const callId = await options.preparedCallFor(destination);
    if (!send(entry, { type: "confirm", destination, task, callId })) {
      throw new Error("The proposal changed while you were asked. Nothing was called. Look at it again.");
    }
    entry.working = `Calling ${formatPhoneDisplay(destination)}`;
    const outcome = await placeCall(
      callId,
      (line) => {
        entry.working = line;
      },
      mode,
    );
    send(entry, { type: "finish" });
    if (!outcome.ok) entry.notice = `${outcome.detail} Start a new call to try again.`;
    await report(entry, outcome);
  };

  return {
    view: () =>
      entries.map((entry) => ({
        sessionId: entry.sessionId,
        title: entry.title,
        session: entry.session,
        name: entry.name,
        messages: [...entry.messages],
        working: entry.working,
        notice: entry.notice,
      })),
    open: () => {
      counter += 1;
      const sessionId = `session-${String(Date.now())}-${String(counter)}`;
      entries.push({ sessionId, title: "New call", session: Sessions.initial, name: "", messages: [], history: [], working: "", notice: "" });
      if (entries.length > MAX_SESSIONS) {
        const oldest = entries.findIndex((entry) => entry.working === "" && entry.session.status !== "SessionCalling");
        if (oldest >= 0) entries.splice(oldest, 1);
      }
      return sessionId;
    },
    say: (sessionId, text) => {
      const entry = find(sessionId);
      const said = text.trim();
      if (entry === undefined) return "This session is gone. Start a new one.";
      if (said === "" || said.length > MAX_SAID_CHARS) return `Write 1 to ${String(MAX_SAID_CHARS)} characters.`;
      if (entry.working !== "") return "Bluebox is still busy with this session.";
      if (!Sessions.isOpenForPlans(entry.session.status)) return "This session has already called. Start a new one for another call.";
      send(entry, { type: "withdraw" });
      if (entry.messages.length === 0) entry.title = said.slice(0, 60);
      entry.messages.push({ from: "person", text: said });
      entry.history.push({ role: "user", content: said });
      background(entry, "Thinking", () => think(entry));
      return "";
    },
    withdraw: (sessionId) => {
      const entry = find(sessionId);
      if (entry === undefined) return "This session is gone. Start a new one.";
      if (entry.working !== "") return "Bluebox is still busy with this session.";
      return send(entry, { type: "withdraw" }) ? "" : "There is no proposal to take back.";
    },
    confirm: (sessionId, destination, task) => {
      const entry = find(sessionId);
      if (entry === undefined) return "This session is gone. Start a new one.";
      if (entry.working !== "") return "Bluebox is still busy with this session.";
      if (!Sessions.canConfirm(entry.session, destination, task, "call")) {
        return "This is not what Bluebox proposes now. Nothing was called. Look at the proposal again.";
      }
      background(entry, `Waiting for your yes in ${process.platform === "darwin" ? "the Mac's own window" : "your computer's own sign-in window"}`, () => call(entry, destination, task));
      return "";
    },
    idle: async () => {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
