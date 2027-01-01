// spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"
import http from "node:http";
import { Sessions, isRecord, type ConsoleSessionView } from "@bluebox/core";
import { Effect } from "effect";
import { describe, expect, test, vi } from "vitest";
import { withBlueboxStore } from "../src/index.ts";
import { placeCallWithBluebox, type CallOutcome } from "../src/sessions.ts";
import { createCliVoiceClient } from "../src/context.ts";
import { inspectSetupStatus, missingForMacCall } from "../src/commands/setup.ts";
import { consoleFor, person, withDataDir, withFakeMac, withServer } from "./call-rig.ts";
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
    readonly ends: (outcome: CallOutcome) => void;
    readonly dir: string;
    readonly proposed: () => Promise<ConsoleSessionView>;
    readonly record: (callId: string) => Promise<{ readonly destination: string; readonly objective: string } | undefined>;
  }) => Promise<void>,
  answer = true,
): Promise<void> {
  const asked: Asked[] = [];
  const placed: string[] = [];
  const needs: string[] = [];
  let outcome: CallOutcome | undefined;
  await withServer(scriptedModel(asked), (port) =>
    withDataDir(
      (dir) =>
        withBlueboxStore(dir, async (store) => {
          const human = person(answer);
          const desk = await consoleFor(store, human.ask, {
            searchContacts: () => Promise.resolve({ contacts: [{ name: "Dr. Patel's office", phones: [{ label: "work", e164: DENTIST }] }] }),
            missing: () => Promise.resolve([...needs]),
            placeCall: async (callId) => {
              placed.push(callId);
              if (outcome !== undefined) return outcome;
              await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnAgent", text: "Hi, I am calling for Sam Lee about a cleaning." }));
              await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnCaller", text: "Friday at 3:30 works." }));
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
              return found === undefined ? undefined : { destination: found.destination, objective: found.objective };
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
      expect(await record(placed[0] ?? "")).toEqual({ destination: DENTIST, objective: TASK });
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

      const real = await placeCallWithBluebox(dir)("no-such-call", () => undefined);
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

describe.skipIf(process.platform !== "darwin")('Setup and a yes give the same answer (spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer")', () => {
  // spec/core/session.md, "A call starts only from a Mac that can speak into it and end it"
  test("Setup names each thing the Mac still needs, in words that fit the app, and a call would stop for the same reasons", async () => {
    await withFakeMac(async (mac) => {
      vi.stubEnv("BLUEBOX_LLM_URL", "");
      const setup = async () => {
        const voices = createCliVoiceClient({ dataDir: mac.dir, testMode: true });
        const report = await inspectSetupStatus(mac.dir, voices, { bypassCache: true });
        expect((await missingForMacCall(mac.dir, voices)).length > 0).toBe(!report.canCall);
        return {
          canCall: report.canCall,
          missing: report.missing.map((each) => each.id),
          status: Object.fromEntries(report.items.map((item) => [item.id, item.status])),
          words: report.items.map((item) => item.detail).join("\n"),
        };
      };
      try {
        const ready = await setup();
        expect(ready).toMatchObject({ canCall: true, missing: [], status: { "mac-iphone": "check", "mac-listening": "check", "mac-blackhole": "ready" } });

        mac.set("gone", "BlackHole 2ch");
        mac.set("blind", "yes");
        const bare = await setup();
        expect(bare).toMatchObject({ canCall: false, missing: ["mac-accessibility", "mac-blackhole"], status: { "mac-accessibility": "action_needed", "mac-blackhole": "action_needed" } });
        expect(bare.words).toContain("brew install blackhole-2ch");

        vi.stubEnv("BLUEBOX_HELPERS_DIR", "/Applications/Bluebox.app/Contents/Helpers");
        const app = await setup();
        expect(app.missing).toEqual(bare.missing);
        expect(app.words).not.toMatch(/pnpm|brew|setup-voice-env|BLUEBOX_/);

        mac.set("gone", undefined);
        mac.set("blind", undefined);
        mac.set("old-helper", "yes");
        const old = await setup();
        expect(old.missing).toEqual(["mac-accessibility"]);
        expect(old.words).toContain("Quit Bluebox and open it again");
        expect(old.words).not.toContain("--rebuild-helper");
      } finally {
        vi.unstubAllEnvs();
      }
    });
  }, 60_000);
});
