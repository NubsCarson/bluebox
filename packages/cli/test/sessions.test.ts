// spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"
import http from "node:http";
import { Sessions, isRecord, type ConsoleSessionView } from "@bluebox/core";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { createCliVoiceClient, withBlueboxStore } from "../src/index.ts";
import { inspectApprovalWindow, pickCallRoute, type CallRoute } from "../src/commands/setup.ts";
import { placeCallWithBluebox, type CallOutcome } from "../src/sessions.ts";
import { cli, consoleFor, person, until, withDataDir, withServer } from "./call-rig.ts";
import { withPairedPhone } from "./handsfree-rig.ts";
import { pause } from "./harness.ts";

const DENTIST = "+14155550102";
const TASK = "Move the cleaning for Sam Lee to next Friday afternoon. Any time after 2 pm is fine.";

interface Asked {
  readonly messages: readonly Record<string, unknown>[];
  readonly tools?: unknown;
}

function toolCall(name: string, input: Record<string, unknown>) {
  return { choices: [{ message: { content: "", tool_calls: [{ id: `id-${name}`, type: "function", function: { name, arguments: JSON.stringify(input) } }] } }] };
}

const says = (content: string) => ({ choices: [{ message: { content } }] });

function scriptedModel(asked: Asked[]): http.Server {
  return http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      if (req.url !== "/v1/chat/completions") {
        res.statusCode = 404;
        res.end("{}");
        return;
      }
      if (req.headers.authorization !== "Bearer test-key") {
        res.statusCode = 401;
        res.end(JSON.stringify({ error: { message: "This key does not work." } }));
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Asked;
      asked.push(body);
      const last = body.messages.at(-1) ?? {};
      const text = typeof last.content === "string" ? last.content : "";
      const answer =
        body.tools === undefined
          ? says("They moved your cleaning to Friday at 3:30 pm.")
          : last.role === "tool" && last.tool_call_id === "id-contacts_search"
            ? toolCall("propose_call", { name: "Dr. Patel's office", number: DENTIST, task: TASK })
            : last.role === "tool"
              ? says("I will call Dr. Patel's office to move your cleaning to Friday afternoon. Shall I call?")
              : text.includes("Patel")
                ? toolCall("contacts_search", { query: "Patel" })
                : says("Whom should I call?");
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(answer));
    });
  });
}

type Desk = Awaited<ReturnType<typeof consoleFor>>;

async function sessionOf(desk: Desk): Promise<ConsoleSessionView> {
  const { body } = await desk();
  const sessions = body.sessions as readonly ConsoleSessionView[];
  const last = sessions.at(-1);
  if (last === undefined) throw new Error("no session");
  return last;
}

async function settled(desk: Desk): Promise<ConsoleSessionView> {
  for (let tries = 0; tries < 400; tries += 1) {
    const view = await sessionOf(desk);
    if (view.working === "") return view;
    await pause(10);
  }
  throw new Error("the session never came to rest");
}

async function withSession(
  fn: (rig: {
    readonly desk: Desk;
    readonly asked: Asked[];
    readonly questions: string[];
    readonly placed: string[];
    readonly needs: string[];
    readonly modes: string[];
    readonly through: (mode: CallRoute["mode"]) => void;
    readonly ends: (outcome: CallOutcome) => void;
    readonly dir: string;
    readonly proposed: () => Promise<ConsoleSessionView>;
    readonly record: (callId: string) => Promise<{ readonly destination: string; readonly objective: string; readonly mode: string } | undefined>;
  }) => Promise<void>,
  answer = true,
): Promise<void> {
  const asked: Asked[] = [];
  const placed: string[] = [];
  const needs: string[] = [];
  const modes: string[] = [];
  let mode: CallRoute["mode"] = "MacContinuity";
  let outcome: CallOutcome | undefined;
  await withServer(scriptedModel(asked), (port) =>
    withDataDir(
      (dir) =>
        withBlueboxStore(dir, async (store) => {
          const human = person(answer);
          const desk = await consoleFor(store, human.ask, {
            searchContacts: () => Promise.resolve({ contacts: [{ name: "Dr. Patel's office", phones: [{ label: "work", e164: DENTIST }] }] }),
            route: () => Promise.resolve({ mode, missing: [...needs] }),
            placeCall: async (callId, _onProgress, placedThrough) => {
              placed.push(callId);
              modes.push(placedThrough);
              if (outcome !== undefined) return outcome;
              const placedAs = placedThrough === "HandsFree" ? `bluebox-hf-${callId}` : callId;
              const prepared = await Effect.runPromise(store.getCallRecord(callId));
              if (placedAs !== callId && prepared !== undefined) {
                await Effect.runPromise(store.upsertCallRecord({ ...prepared, status: "CallEnded", outcome: `placed as ${placedAs}`, remoteCallId: placedAs }));
                await Effect.runPromise(store.upsertCallRecord({ ...prepared, callId: placedAs, idempotencyKey: `idem-${placedAs}`, status: "CallEnded" }));
              }
              await Effect.runPromise(store.recordCallTurn({ callId: placedAs, speaker: "TurnAgent", text: "Hi, I am calling for Sam Lee about a cleaning." }));
              await Effect.runPromise(store.recordCallTurn({ callId: placedAs, speaker: "TurnCaller", text: "Friday at 3:30 works." }));
              return { ok: true, detail: "" };
            },
          });
          expect((await desk("useOwnModel", { url: `http://127.0.0.1:${String(port)}/v1`, key: "test-key", model: "tiny" })).status).toBe(200);
          expect((await desk("openSession")).status).toBe(200);
          await fn({
            desk,
            asked,
            questions: human.questions,
            placed,
            needs,
            modes,
            through: (next) => {
              mode = next;
            },
            ends: (next) => {
              outcome = next;
            },
            dir,
            proposed: async () => {
              const view = await sessionOf(desk);
              expect((await desk("saySession", { sessionId: view.sessionId, text: "Call Dr. Patel's office and move my cleaning to next Friday afternoon" })).status).toBe(200);
              return settled(desk);
            },
            record: async (callId) => {
              const found = await Effect.runPromise(store.getCallRecord(callId));
              return found === undefined ? undefined : { destination: found.destination, objective: found.objective, mode: found.mode };
            },
          });
        }),
      "LocalSafe",
    ),
  );
}

describe('Call sessions (spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer")', () => {
  // spec/core/session.md, "Nothing is called until the person says yes to exactly the number and task shown"
  test("the agent finds the number, shows the call, and a yes to it places that call and reports it", async () => {
    await withSession(async ({ desk, asked, questions, placed, proposed, record }) => {
      const shown = await proposed();
      expect(shown.session).toMatchObject({ status: "SessionProposed", proposed: { destination: DENTIST, task: TASK }, callId: "" });
      expect(shown.name).toBe("Dr. Patel's office");
      expect(shown.messages.at(-1)).toMatchObject({ from: "agent" });
      expect(shown.messages.at(-1)?.text).toContain("Shall I call?");
      expect(asked.some((request) => request.messages.some((message) => message.role === "tool" && String(message.content).includes(DENTIST)))).toBe(true);
      expect(placed).toEqual([]);
      expect(questions).toEqual([]);

      expect((await desk("confirmSession", { sessionId: shown.sessionId, destination: DENTIST, task: TASK })).status).toBe(200);
      const done = await settled(desk);

      expect(placed).toHaveLength(1);
      expect(done.session).toMatchObject({ status: "SessionDone", called: { destination: DENTIST, task: TASK }, callId: placed[0] });
      expect(await record(placed[0] ?? "")).toEqual({ destination: DENTIST, objective: TASK, mode: "MacContinuity" });
      expect(questions.some((question) => question.includes("415") && question.includes("0102"))).toBe(true);
      expect(done.messages.at(-1)).toEqual({ from: "agent", text: "They moved your cleaning to Friday at 3:30 pm." });
      expect(done.notice).toBe("");
      const { body } = await desk();
      const transcripts = isRecord(body.metadata) && isRecord(body.metadata.transcripts) ? body.metadata.transcripts : {};
      expect(JSON.stringify(transcripts[done.session.callId])).toContain("Friday at 3:30 works.");
    });
  });

  // spec/core/session.md, "Nothing is called until the person says yes to exactly the number and task shown"
  test("a yes to another number, another task or an older proposal calls nobody", async () => {
    await withSession(async ({ desk, questions, placed, proposed }) => {
      const shown = await proposed();
      const confirm = (destination: string, task: string) => desk("confirmSession", { sessionId: shown.sessionId, destination, task });

      expect((await confirm("+14155550199", TASK)).status).toBe(409);
      expect((await confirm(DENTIST, "Cancel every appointment")).status).toBe(409);
      expect((await desk("withdrawSession", { sessionId: shown.sessionId })).status).toBe(200);
      expect((await confirm(DENTIST, TASK)).status).toBe(409);

      expect((await settled(desk)).session).toEqual(Sessions.initial);
      expect(placed).toEqual([]);
      expect(questions).toEqual([]);
    });
  });

  // spec/core/session.md, "Nothing is called until the person says yes to exactly the number and task shown"
  test("without the person's yes in the Mac's window the call is not placed and the proposal stays", async () => {
    await withSession(async ({ desk, questions, placed, proposed }) => {
      const shown = await proposed();
      expect((await desk("confirmSession", { sessionId: shown.sessionId, destination: DENTIST, task: TASK })).status).toBe(200);
      const after = await settled(desk);

      expect(questions.length).toBeGreaterThan(0);
      expect(placed).toEqual([]);
      expect(after.session).toMatchObject({ status: "SessionProposed", callId: "" });
      expect(after.notice).not.toBe("");
    }, false);
  });

  // spec/core/session.md, "A session makes one call, and it is done only when that call is over"
  test("a session that has called takes no second call, and a new session starts empty", async () => {
    await withSession(async ({ desk, placed, proposed }) => {
      const shown = await proposed();
      await desk("confirmSession", { sessionId: shown.sessionId, destination: DENTIST, task: TASK });
      const done = await settled(desk);
      expect(done.session.status).toBe("SessionDone");

      expect((await desk("saySession", { sessionId: done.sessionId, text: "Call Dr. Patel's office again" })).status).toBe(409);
      expect((await desk("confirmSession", { sessionId: done.sessionId, destination: DENTIST, task: TASK })).status).toBe(409);
      expect(placed).toHaveLength(1);

      await desk("openSession");
      const fresh = await sessionOf(desk);
      expect(fresh.sessionId).not.toBe(done.sessionId);
      expect(fresh.session).toEqual(Sessions.initial);
    });
  });

  test("without a language model the agent says that the person must sign in first", async () => {
    await withSession(async ({ desk }) => {
      await desk("signOut");
      const view = await sessionOf(desk);
      expect((await desk("saySession", { sessionId: view.sessionId, text: "Call Dr. Patel's office" })).status).toBe(200);
      const after = await settled(desk);
      expect(after.notice).toContain("Sign in first");
      expect(after.session).toEqual(Sessions.initial);
      const { body } = await desk();
      expect(body.model).toBeNull();
    });
  });

  // spec/core/session.md, "Nothing is called until the person says yes to exactly the number and task shown"
  test("a yes on a Mac that is not ready calls nobody, says what is missing, and calls once it is there", async () => {
    await withSession(async ({ desk, questions, placed, needs, proposed }) => {
      const shown = await proposed();
      needs.push("BlackHole 2ch is not installed.");
      await desk("confirmSession", { sessionId: shown.sessionId, destination: DENTIST, task: TASK });
      const stopped = await settled(desk);

      expect(stopped.notice).toBe("Nothing was called. BlackHole 2ch is not installed.");
      expect(stopped.session).toMatchObject({ status: "SessionProposed", proposed: { destination: DENTIST, task: TASK }, callId: "" });
      expect(placed).toEqual([]);
      expect(questions).toEqual([]);

      needs.length = 0;
      await desk("confirmSession", { sessionId: shown.sessionId, destination: DENTIST, task: TASK });
      const done = await settled(desk);
      expect(placed).toHaveLength(1);
      expect(done.session.status).toBe("SessionDone");
    });
  });

  // spec/core/session.md, "Nothing is called until the person says yes to exactly the number and task shown"
  test("with a paired phone chosen, a yes prepares a call through that phone and places it", async () => {
    await withSession(async ({ desk, questions, placed, modes, through, proposed, record }) => {
      through("HandsFree");
      const shown = await proposed();
      expect((await desk("confirmSession", { sessionId: shown.sessionId, destination: DENTIST, task: TASK })).status).toBe(200);
      const done = await settled(desk);

      expect(done.notice).toBe("");
      expect(placed).toHaveLength(1);
      expect(modes).toEqual(["HandsFree"]);
      expect(await record(placed[0] ?? "")).toEqual({ destination: DENTIST, objective: TASK, mode: "HandsFree" });
      expect(done.session).toMatchObject({ status: "SessionDone", called: { destination: DENTIST, task: TASK }, callId: placed[0] });
      expect(questions.some((question) => question.includes("415") && question.includes("0102"))).toBe(true);
      expect(done.notice).toBe("");
      expect(done.messages.at(-1)).toEqual({ from: "agent", text: "They moved your cleaning to Friday at 3:30 pm." });
      const { body } = await desk();
      const transcripts = isRecord(body.metadata) && isRecord(body.metadata.transcripts) ? body.metadata.transcripts : {};
      expect(JSON.stringify(transcripts[done.session.callId])).toContain("Friday at 3:30 works.");
    });
  });

  // spec/core/session.md, "A session makes one call, and it is done only when that call is over"
  test("with a paired phone chosen and nothing stood in, a yes places the call through the phone's helper, Hang up ends that call on the phone, and the report reads what was said", async () => {
    const asked: Asked[] = [];
    await withServer(scriptedModel(asked), (port) =>
      withPairedPhone(async (phone) => {
        const before = process.env.BLUEBOX_LLM_URL;
        process.env.BLUEBOX_LLM_URL = phone.brainUrl;
        try {
          await withBlueboxStore(phone.dir, async (store) => {
            const human = person(true);
            expect((await cli(["policy", "posture", "LiveAutonomous", "--data-dir", phone.dir], human.ask)).code).toBe(0);
            const desk = await consoleFor(store, human.ask, {
              searchContacts: () => Promise.resolve({ contacts: [{ name: "Dr. Patel's office", phones: [{ label: "work", e164: DENTIST }] }] }),
              route: async () => {
                const found = await pickCallRoute(phone.dir, createCliVoiceClient({ dataDir: phone.dir, testMode: true }));
                const window = await inspectApprovalWindow();
                return window?.ok === false ? { ...found, missing: found.missing.filter((sentence) => sentence !== window.detail) } : found;
              },
            });
            expect((await desk("useOwnModel", { url: `http://127.0.0.1:${String(port)}/v1`, key: "test-key", model: "tiny" })).status).toBe(200);
            expect((await desk("openSession")).status).toBe(200);
            const opened = await sessionOf(desk);
            expect((await desk("saySession", { sessionId: opened.sessionId, text: "Call Dr. Patel's office and move my cleaning to next Friday afternoon" })).status).toBe(200);
            const shown = await settled(desk);
            expect(shown.session).toMatchObject({ status: "SessionProposed", proposed: { destination: DENTIST, task: TASK } });
            expect(phone.commands()).toEqual([]);

            expect((await desk("confirmSession", { sessionId: shown.sessionId, destination: DENTIST, task: TASK })).status).toBe(200);
            await until(() => phone.playedMs() > 200, 30_000);
            const calling = await sessionOf(desk);
            expect(calling.session).toMatchObject({ status: "SessionCalling", called: { destination: DENTIST, task: TASK } });
            expect(phone.commands().filter(({ cmd }) => cmd === "dial")).toMatchObject([{ number: DENTIST }]);
            expect(phone.line()).toBe("own");

            expect((await desk("killCall", { callId: calling.session.callId })).status).toBe(200);
            await until(() => phone.line() === "", 10_000);
            expect(phone.commands().map(({ cmd }) => cmd)).toContain("hangup");
            let done = await sessionOf(desk);
            await until(() => {
              void sessionOf(desk).then((view) => {
                done = view;
              });
              return done.working === "" && done.session.status === "SessionDone";
            }, 20_000);
            expect(done.session).toMatchObject({ status: "SessionDone", callId: calling.session.callId });
            expect(done.messages.at(-1)).toEqual({ from: "agent", text: "They moved your cleaning to Friday at 3:30 pm." });

            const prepared = await Effect.runPromise(store.getCallRecord(calling.session.callId));
            expect(prepared).toMatchObject({ mode: "HandsFree", destination: DENTIST, objective: TASK, status: "CallEnded" });
            expect(prepared?.outcome).toMatch(/^placed as bluebox-hf-[0-9a-f]+$/u);
            expect(prepared?.remoteCallId).toBe(prepared?.outcome.slice("placed as ".length));
            const spoken = await Effect.runPromise(store.listCallTurns(prepared?.remoteCallId ?? ""));
            expect(spoken.length).toBeGreaterThan(0);
            const { body } = await desk();
            const transcripts = isRecord(body.metadata) && isRecord(body.metadata.transcripts) ? body.metadata.transcripts : {};
            expect(JSON.stringify(transcripts[calling.session.callId])).toContain(spoken[0]?.text ?? "no turn");
          });
        } finally {
          if (before === undefined) Reflect.deleteProperty(process.env, "BLUEBOX_LLM_URL");
          else process.env.BLUEBOX_LLM_URL = before;
        }
      }),
    );
  }, 90_000);

  // spec/core/session.md, "Nothing is called until the person says yes to exactly the number and task shown"
  test("a paired phone that is not ready, and a computer with no way to call, call nobody and say what is missing", async () => {
    await withSession(async ({ desk, questions, placed, needs, through, proposed }) => {
      const shown = await proposed();
      const confirm = async () => {
        await desk("confirmSession", { sessionId: shown.sessionId, destination: DENTIST, task: TASK });
        return settled(desk);
      };

      through("HandsFree");
      needs.push("Bluetooth is turned off on this computer. Turn it on.", "The voices are not running yet.");
      const off = await confirm();
      expect(off.notice).toBe("Nothing was called. Bluetooth is turned off on this computer. Turn it on. The voices are not running yet.");
      expect(off.session).toMatchObject({ status: "SessionProposed", proposed: { destination: DENTIST, task: TASK }, callId: "" });

      through(null);
      needs.length = 0;
      needs.push("Pair a phone in the Setup tab, or set up a phone company.");
      const none = await confirm();
      expect(none.notice).toBe("Nothing was called. Pair a phone in the Setup tab, or set up a phone company.");
      expect(none.session).toMatchObject({ status: "SessionProposed", callId: "" });

      needs.length = 0;
      expect((await confirm()).notice).toBe("Nothing was called. This computer has no way to place a call yet.");
      expect(placed).toEqual([]);
      expect(questions).toEqual([]);
      const { body } = await desk();
      expect(isRecord(body.call) && Array.isArray(body.call.calls) ? body.call.calls : undefined).toEqual([]);
    });
  });

  // spec/core/session.md, "A session makes one call, and it is done only when that call is over"
  test("a call that could not start tells the person why", async () => {
    await withSession(async ({ desk, placed, ends, dir, proposed }) => {
      const shown = await proposed();
      ends({ ok: false, detail: "Touch ID was not given." });
      await desk("confirmSession", { sessionId: shown.sessionId, destination: DENTIST, task: TASK });
      const done = await settled(desk);

      expect(placed).toHaveLength(1);
      expect(done.session.status).toBe("SessionDone");
      expect(done.notice).toBe("Touch ID was not given. Start a new call to try again.");
      expect(done.messages.at(-1)).toEqual({ from: "agent", text: "The call did not go through." });

      const real = await placeCallWithBluebox(dir)("no-such-call", () => undefined, "MacContinuity");
      expect(real.ok).toBe(false);
      expect(real.detail).toContain("no-such-call");
    });
  }, 60_000);

  test("a model address without /v1 and a model without a key are both taken", async () => {
    await withSession(async ({ desk, asked, proposed }) => {
      const host = ((await desk()).body.model as { readonly address: string }).address;
      expect((await desk("useOwnModel", { url: `http://${host}`, key: "test-key", model: "tiny" })).status).toBe(200);
      const before = asked.length;
      const shown = await proposed();
      expect(shown.session.status).toBe("SessionProposed");
      expect(asked.length).toBeGreaterThan(before);

      expect((await desk("useOwnModel", { url: `http://${host}/v1`, key: "", model: "tiny" })).status).toBe(200);
      expect((await desk()).body.model).toEqual({ address: host, signedIn: false });
    });
  });
});
