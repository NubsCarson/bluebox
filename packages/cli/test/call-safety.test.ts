// spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely"; spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail"; spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createChatRelayHub, createTestApprovalDesk, spendApproval, takeApprovalToDial } from "@bluebox/phone";
import { Effect } from "effect";
import { describe, expect, test, vi } from "vitest";
import WebSocket from "ws";
import {
  createCliVoiceClient,
  createLiveConsoleApiHandler,
  createTelephonyStreamHandler,
  withBlueboxStore,
  type SipParsedMessage,
} from "../src/index.ts";
import {
  NUMBER,
  answerEverything,
  cli,
  consoleFor,
  consoleRequest,
  latestCall,
  person,
  startSipCall,
  talkativeBrain,
  until,
  withDataDir,
  withFakeMac,
  withPhoneCompany,
  withServer,
} from "./call-rig.ts";
import { REPO_ROOT, pause, withModel } from "./harness.ts";

describe('stop ends a running call on every phone path (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', () => {
  test('stop-all from another program cuts the voice and hangs up a SIP call within a second (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withDataDir((dir) =>
      withServer(talkativeBrain(), (brainPort) =>
        withPhoneCompany(answerEverything, (company) =>
          withBlueboxStore(dir, async (store) => {
            const call = startSipCall(store, company.port, person(true).ask, { llmUrl: `http://127.0.0.1:${String(brainPort)}` });
            await until(call.answered);
            await company.speakToBluebox();
            await until(() => company.voicePacketsAt.length > 10);
            expect(company.voicePacketsAt.length).toBeGreaterThan(10);

            const stoppedAt = performance.now();
            const stopped = cli(["call", "kill-all", "--data-dir", dir]);
            const hungUpAfter = await until(() => company.methods().includes("BYE"));
            expect(hungUpAfter).toBeLessThan(1000);
            expect(await stopped).toMatchObject({ code: 0, out: expect.stringContaining("terminated 1 call(s)") as string });
            expect(await call.result).toMatchObject({ ok: true, stoppedBy: "stop all" });
            await pause(200);
            expect(Math.max(...company.voicePacketsAt) - stoppedAt).toBeLessThan(1000);
            expect(await latestCall(store)).toMatchObject({ status: "CallKilled", outcome: "stopped: stop all" });
          }),
        ),
      ),
    );
  }, 30_000);

  test('stopping one SIP call keeps trying, says so loudly, and answers a password challenge on the hang-up (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    const company = (msg: SipParsedMessage, seen: number) => {
      if (msg.method === "INVITE") {
        return { status: "200 OK", extra: ["Contact: <sip:far-end@10.0.0.9:5070>", "Record-Route: <sip:edge-a.example;lr>, <sip:edge-b.example;lr>"] };
      }
      if (msg.method !== "BYE" || seen < 3) return undefined;
      if (msg.headers["proxy-authorization"] === undefined) {
        return { status: "407 Proxy Authentication Required", extra: ['Proxy-Authenticate: Digest realm="carrier", nonce="n1", qop="auth"'] };
      }
      return { status: "200 OK" };
    };
    await withDataDir((dir) =>
      withPhoneCompany(company, (phone) =>
        withBlueboxStore(dir, async (store) => {
          const call = startSipCall(store, phone.port, person(true).ask);
          await until(call.answered);
          const callId = (await latestCall(store))?.callId ?? "";
          const hangup = await cli(["call", "hangup", callId, "--data-dir", dir]);
          expect(hangup).toMatchObject({ code: 0, out: expect.stringContaining("CallKilled") as string });
          expect(await call.result).toMatchObject({ ok: true, stoppedBy: "stop button" });
          expect(call.events.join("\n")).toContain("STILL ON THE LINE");
          const byes = phone.requests.filter((msg) => msg.method === "BYE");
          expect(byes[0]?.startLine).toBe("BYE sip:far-end@10.0.0.9:5070 SIP/2.0");
          expect(byes[0]?.headers.route).toBe("<sip:edge-b.example;lr>, <sip:edge-a.example;lr>");
          expect(byes[1]?.headers.cseq).toBe(byes[0]?.headers.cseq);
          expect(byes.at(-1)?.headers["proxy-authorization"]).toContain('realm="carrier"');
          expect((await Effect.runPromise(store.policyMachine.get())).killSwitch).toBe(false);
        }),
      ),
    );
  }, 30_000);

  test('a SIP call that is still ringing is cancelled (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    let inviteCseq = "";
    const company = (msg: SipParsedMessage) => {
      if (msg.method === "INVITE") {
        inviteCseq = msg.headers.cseq ?? "";
        return { status: "180 Ringing" };
      }
      return msg.method === "CANCEL" ? { status: "487 Request Terminated", extra: [`CSeq: ${inviteCseq}`] } : undefined;
    };
    await withDataDir((dir) =>
      withPhoneCompany(company, (phone) =>
        withBlueboxStore(dir, async (store) => {
          const call = startSipCall(store, phone.port, person(true).ask);
          await until(() => phone.methods().includes("INVITE"));
          await pause(100);
          const stopped = cli(["policy", "kill", "--data-dir", dir]);
          expect(await until(() => phone.methods().includes("CANCEL"))).toBeLessThan(1000);
          expect((await stopped).code).toBe(0);
          expect(await call.result).toMatchObject({ ok: true, stoppedBy: "stop all" });
          expect(phone.methods().at(-1)).toBe("ACK");
        }),
      ),
    );
  }, 30_000);

  test('stop-all empties the audio already sent to the phone company, closes the stream and hangs up, retrying when that fails (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withDataDir((dir) =>
      withBlueboxStore(dir, async (store) => {
        const relayHub = await Effect.runPromise(createChatRelayHub());
        const events: string[] = [];
        const hangUps: { readonly url: string; readonly body: string }[] = [];
        const handler = createTelephonyStreamHandler({
          store,
          voiceClient: createCliVoiceClient({ dataDir: dir, testMode: true }),
          relayHub,
          getBaseUrl: () => "https://bluebox.example.test",
          webhookSecret: "stream-test-secret",
          twilioAuthToken: "twilio-test-token",
          telnyxApiKey: "telnyx-test-key",
          onEvent: (line) => events.push(line),
          carrierFetch: (target, init) => {
            const { url } = new Request(target);
            hangUps.push({ url, body: typeof init?.body === "string" ? init.body : "" });
            if (hangUps.length === 1) return Promise.resolve(new Response("{}", { status: 503 }));
            return Promise.resolve(
              url.includes("CAtwo")
                ? new Response('{"code": 21220, "message": "Call is not in-progress"}', { status: 400 })
                : new Response("{}", { status: 200 }),
            );
          },
        });
        const server = http.createServer();
        server.on("upgrade", (req, socket, head) => {
          handler.handleUpgrade(req, socket, head);
        });
        const consoleApi = createLiveConsoleApiHandler({
          store,
          voiceClient: createCliVoiceClient({ dataDir: dir, testMode: true }),
          relayHub,
          getBaseUrl: () => "http://127.0.0.1:4290",
        });
        const console = (action?: string, payload?: Record<string, unknown>) => consoleApi(consoleRequest(dir, action, payload));
        await withServer(server, async (port) => {
          const openStream = async (callSid: string, ids: Record<string, string> = { accountSid: "ACtest", callSid }) => {
            const ws = new WebSocket(`ws://127.0.0.1:${String(port)}/api/telephony/stream`, {
              headers: { authorization: "Bearer stream-test-secret" },
            });
            const events: string[] = [];
            let closedAt = 0;
            ws.on("message", (raw: Buffer) => events.push((JSON.parse(raw.toString("utf8")) as { readonly event: string }).event));
            ws.on("close", () => {
              closedAt = performance.now();
            });
            await new Promise<void>((resolve) => ws.once("open", () => resolve()));
            ws.send(
              JSON.stringify({ event: "start", start: { streamSid: "MZ1", ...ids, customParameters: { callId: callSid } } }),
            );
            await vi.waitFor(async () => expect(await Effect.runPromise(store.getCallRecord(callSid))).toMatchObject({ status: "CallLive" }), {
              timeout: 20_000,
            });
            return { ws, events, closedAt: () => closedAt };
          };

          const first = await openStream("CAone");
          const second = await openStream("CAtwo");
          const telnyx = await openStream("telnyx-three", { call_control_id: "v3:three" });
          const listed = JSON.parse(String((await console())?.body)) as {
            readonly call: { readonly calls: readonly { readonly callId: string; readonly status: string }[] };
          };
          expect(listed.call.calls.map((call) => `${call.callId}:${call.status}`)).toEqual([
            "CAone:CallLive",
            "CAtwo:CallLive",
            "telnyx-three:CallLive",
          ]);

          const killedOne = console("killCall", { callId: "CAone" });
          expect(await until(() => first.closedAt() > 0)).toBeLessThan(1000);
          expect((await killedOne)?.status).toBe(200);
          expect(first.events.at(-1)).toBe("clear");
          expect(hangUps).toEqual([
            { url: "https://api.twilio.com/2010-04-01/Accounts/ACtest/Calls/CAone.json", body: "Status=completed" },
            { url: "https://api.twilio.com/2010-04-01/Accounts/ACtest/Calls/CAone.json", body: "Status=completed" },
          ]);
          expect(events.join("\n")).toContain("STILL ON THE LINE");
          expect(second.closedAt()).toBe(0);

          const killedAll = console("engageKillSwitch", {});
          expect(await until(() => second.closedAt() > 0 && telnyx.closedAt() > 0)).toBeLessThan(1000);
          expect(String((await killedAll)?.body)).toContain("terminated 2 call(s)");
          expect(hangUps.slice(2).map((hangUp) => hangUp.url).sort()).toEqual([
            "https://api.telnyx.com/v2/calls/v3%3Athree/actions/hangup",
            "https://api.twilio.com/2010-04-01/Accounts/ACtest/Calls/CAtwo.json",
          ]);
          expect(await Effect.runPromise(store.getCallRecord("CAtwo"))).toMatchObject({ status: "CallKilled" });

          const webhook = handler.handleHttp({
            pathname: "/api/telephony/twiml",
            headers: { "x-bluebox-telephony-token": "stream-test-secret" },
            searchParams: {},
          });
          expect(String(webhook?.body)).toContain("<Hangup />");
          expect(String(webhook?.body)).not.toContain("<Stream");
          const refused = new WebSocket(`ws://127.0.0.1:${String(port)}/api/telephony/stream`, {
            headers: { authorization: "Bearer stream-test-secret" },
          });
          const status = await new Promise<number | undefined>((resolve) => {
            refused.once("unexpected-response", (_req, res) => resolve(res.statusCode));
            refused.once("open", () => resolve(101));
          });
          expect(status).toBe(503);
          await handler.close();
        });
      }),
    );
  }, 30_000);
});

describe.skipIf(process.platform !== "darwin")('Mac and iPhone calls (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', () => {
  test('stop-all silences even a stuck voice, presses End within a second, and only then gives the microphone back (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withFakeMac(async (mac) => {
      const call = mac.startCall(person(true).ask);
      await mac.live();
      const stopped = cli(["call", "kill-all", "--data-dir", mac.dir]);
      expect(await until(() => !mac.onCall())).toBeLessThan(1000);
      expect((await stopped).code).toBe(0);
      expect(await call).toMatchObject({ code: 0, out: expect.stringContaining("stopped (stop all") as string });
      const order = mac.events().filter((event) => event !== "speaking");
      expect(order).toEqual(["mic BlackHole 2ch", `dial tel:${NUMBER}`, "end pressed", "mic Room Mic"]);
      expect(mac.events().slice(mac.events().indexOf("mic Room Mic") + 1)).toEqual([]);
      await withBlueboxStore(mac.dir, async (store) => {
        expect(await latestCall(store)).toMatchObject({ status: "CallKilled" });
        expect(await Effect.runPromise(store.readAudioRouteLease())).toBeUndefined();
      });
    });
  }, 40_000);

  test('when End does not work it says so, keeps the microphone away, and keeps trying until the line is closed (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withFakeMac(async (mac) => {
      const call = mac.startCall(person(true).ask);
      await mac.live();
      mac.set("end-fails", "yes");
      const stopped = await cli(["call", "kill-all", "--data-dir", mac.dir]);
      expect(stopped.code).toBe(1);
      expect(stopped.out).toContain("STILL ON THE LINE");
      expect(mac.events().filter((event) => event === "end failed").length).toBeGreaterThan(1);
      expect(mac.events()).not.toContain("mic Room Mic");
      const spoken = mac.events().filter((event) => event === "speaking").length;
      await pause(300);
      expect(mac.events().filter((event) => event === "speaking").length).toBe(spoken);

      mac.set("end-fails", undefined);
      expect((await call).out).toContain("STILL ON THE LINE");
      expect(mac.events().slice(-2)).toEqual(["end pressed", "mic Room Mic"]);
    });
  }, 60_000);

  test('a person who hung up by hand gets the microphone back (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withFakeMac(async (mac) => {
      const call = mac.startCall(person(true).ask);
      await mac.live();
      mac.set("blind", "yes");
      await withBlueboxStore(mac.dir, async (store) => {
        const callId = (await latestCall(store))?.callId ?? "";
        const unsure = await cli(["call", "hangup", callId, "--data-dir", mac.dir]);
        expect(unsure).toMatchObject({ code: 1, out: expect.stringContaining("STILL ON THE LINE") as string });
        expect(mac.events()).not.toContain("mic Room Mic");
        const byHand = await cli(["call", "hangup", callId, "--confirm", "--data-dir", mac.dir], person(true).ask);
        expect(byHand.code).toBe(0);
      });
      expect((await call).code).toBe(0);
      expect(mac.events().at(-1)).toBe("mic Room Mic");
    });
  }, 60_000);

  test('without the key of the phone company the stop names the missing setting, in the answer and in the list (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    for (const name of ["TELNYX_API_KEY", "TWILIO_AUTH_TOKEN"]) vi.stubEnv(name, "");
    await withDataDir((dir) =>
      withBlueboxStore(dir, async (store) => {
        const voiceClient = createCliVoiceClient({ dataDir: dir, testMode: true });
        const handler = createTelephonyStreamHandler({
          store,
          voiceClient,
          relayHub: await Effect.runPromise(createChatRelayHub()),
          getBaseUrl: () => "http://127.0.0.1",
          webhookSecret: "stream-test-secret",
          carrierFetch: () => Promise.reject(new Error("no key, so nobody may be asked")),
        });
        const server = http.createServer();
        server.on("upgrade", (req, socket, head) => {
          handler.handleUpgrade(req, socket, head);
        });
        await withServer(server, async (port) => {
          const headers = { authorization: "Bearer stream-test-secret" };
          const texml = handler.handleHttp({ pathname: "/api/telephony/texml", headers, searchParams: { callId: "telnyx" } });
          const token = /token=([^"&]+)/.exec(String(texml?.body))?.[1] ?? "";
          for (const [callId, query, start, missing] of [
            ["telnyx", `?token=${token}`, { call_control_id: "v3:one" }, "TELNYX_API_KEY"],
            ["twilio", "?token=stream-test-secret", { accountSid: "ACtest", callSid: "CAone", customParameters: { callId: "twilio" } }, "TWILIO_AUTH_TOKEN"],
          ] as const) {
            const ws = new WebSocket(`ws://127.0.0.1:${String(port)}/api/telephony/stream${query}`);
            await new Promise<void>((resolve) => ws.once("open", () => resolve()));
            ws.send(JSON.stringify({ event: "start", start: { streamSid: "MZ1", ...start } }));
            await vi.waitFor(async () => expect((await Effect.runPromise(store.getCallRecord(callId)))?.status).toBe("CallLive"));
            const stopped = await cli(["call", "hangup", callId, "--data-dir", dir]);
            expect(stopped).toMatchObject({ code: 1, out: expect.stringContaining("STILL ON THE LINE") as string });
            expect(stopped.out).toContain(`only with ${missing}: put it into the .env file`);
            expect((await Effect.runPromise(store.getCallRecord(callId)))?.outcome).toContain(missing);
          }
        });
        await handler.close();
      }),
    );
    const settings = [...fs.readFileSync(path.join(REPO_ROOT, "packages/cli/src/telephony-streams.ts"), "utf8").matchAll(/process\.env\.(\w+)/g)].map(([, name]) => String(name));
    expect(settings).toContain("TELNYX_API_KEY");
    for (const name of settings) {
      expect(fs.readFileSync(path.join(REPO_ROOT, ".env.example"), "utf8")).toContain(`\n${name}=\n`);
      expect(fs.readFileSync(path.join(REPO_ROOT, "README.md"), "utf8")).toContain(`\`${name}\``);
    }
    vi.unstubAllEnvs();
  }, 30_000);

  test('a call that could not be ended is never started, and without a person nothing is dialed (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    vi.stubEnv("BLUEBOX_VOICE_PORT", "9");
    await withFakeMac(async (mac) => {
      const nobody = await mac.startCall();
      expect(nobody).toMatchObject({ code: 1, out: expect.stringContaining("need a person's yes") as string });
      mac.set("blind", "yes");
      const asked = person(true);
      const blind = await mac.startCall(asked.ask);
      expect(blind).toMatchObject({ code: 1, out: expect.stringContaining("will not start a call it cannot end") as string });
      mac.set("blind", undefined);
      vi.stubEnv("BLUEBOX_VOICE_PYTHON", "/usr/bin/false");
      const rebuild = /bash "(\/.+\/setup-voice-env\.sh)" --rebuild-helper/;
      const checks = async () => (await cli(["setup", "--data-dir", mac.dir])).out + (await cli(["doctor", "--data-dir", mac.dir])).out;
      expect(await checks()).not.toMatch(rebuild);
      mac.set("old-helper", "yes");
      const tooOld = await mac.startCall(asked.ask);
      expect(tooOld).toMatchObject({ code: 1, out: expect.stringContaining("will not start a call it cannot end") as string });
      expect(fs.existsSync(rebuild.exec(tooOld.out)?.[1] ?? "")).toBe(true);
      expect((await checks()).match(new RegExp(rebuild, "g"))).toHaveLength(2);
      expect(asked.questions).toEqual([]);
      expect(mac.events()).toEqual([]);
    });
    vi.unstubAllEnvs();
  }, 40_000);
});

describe('only a person can approve a real call or a new number (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', () => {
  test('flags, prepared calls and the local server cannot stand in for a person, while rehearsals stay free (spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures")', async () => {
    await withDataDir(async (dir) => {
      const added = await cli(["allowlist", "add", "+14155550177", "--data-dir", dir]);
      expect(added).toMatchObject({ code: 1, out: expect.stringContaining("need a person's yes") as string });

      const sipFlags = ["--mode", "Carrier", "--sip-host", "127.0.0.1", "--sip-user", "t", "--data-dir", dir];
      const live = await cli(["call", "live", "--to", NUMBER, "--confirm", ...sipFlags, "--llm-url", "http://127.0.0.1:9"]);
      expect(live).toMatchObject({ code: 1, out: expect.stringContaining("need a person's yes") as string });

      await cli(["call", "prepare", "--to", NUMBER, "--id", "prepared-1", "--data-dir", dir]);
      const asked = person(true);
      const dial = await cli(["call", "dial", "prepared-1", "--confirm", "--data-dir", dir], asked.ask);
      expect(dial).toMatchObject({ code: 1, out: expect.stringContaining("Nothing was dialed.") as string });
      expect(asked.questions).toEqual([]);

      await withBlueboxStore(dir, async (store) => {
        const api = createLiveConsoleApiHandler({
          store,
          voiceClient: createCliVoiceClient({ dataDir: dir, testMode: true }),
          relayHub: await Effect.runPromise(createChatRelayHub()),
          getBaseUrl: () => "http://127.0.0.1:4290",
        });
        const post = async (action: string, payload: Record<string, unknown>) => (await api(consoleRequest(dir, action, payload)))?.status;
        expect(await post("addAllowlistNumber", { destination: "+14155550177" })).toBe(409);
        expect(await post("approveAndDial", { callId: "prepared-1" })).toBe(409);
        const state = await Effect.runPromise(store.policyMachine.get());
        expect(state.allowlist).toEqual([NUMBER]);
        expect(state.auditLog.length).toBeGreaterThanOrEqual(3);
        expect(state.auditLog.some((entry) => entry.permitted)).toBe(false);
      });

      vi.stubEnv("BLUEBOX_VOICE_TEST_SYNTH", "1");
      const rehearsal = await withModel(() => 200, (llmUrl) =>
        cli(["call", "rehearse", "--to", NUMBER, "--llm-url", llmUrl, "--data-dir", dir]),
      );
      vi.unstubAllEnvs();
      expect(rehearsal.code).toBe(0);
    });
  }, 30_000);

  test('once a person turned it on, calls to saved numbers go out without a window, and nothing else does (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await withDataDir((dir) =>
      withPhoneCompany(answerEverything, (company) =>
        withBlueboxStore(dir, async (store) => {
          const policy = () => Effect.runPromise(store.policyMachine.get());
          const turnOn = (ask?: Parameters<typeof cli>[1]) => cli(["policy", "posture", "LiveAutonomous", "--data-dir", dir], ask);
          const noWindow = person(false);
          const call = (toNumber = NUMBER) => startSipCall(store, company.port, noWindow.ask, { toNumber });

          expect((await turnOn()).code).toBe(1);
          expect((await turnOn(person(false).ask)).code).toBe(1);
          expect((await cli(["init", "--posture", "LiveAutonomous", "--data-dir", dir])).code).toBe(1);
          expect((await (await consoleFor(store))("setPosture", { nextPosture: "LiveAutonomous" })).status).toBe(409);
          expect((await policy()).posture).toBe("Supervised");
          const asked = person(true);
          expect((await turnOn(asked.ask)).code).toBe(0);
          expect(asked.questions).toEqual([expect.stringMatching(/the numbers you saved without asking you each time\. Saved now: .*415.*555.*0101/)]);

          const free = call();
          await until(free.answered);
          expect(free.answered()).toBe(true);
          expect((await policy()).auditLog.at(-1)).toMatchObject({ destination: NUMBER, permitted: true });
          await cli(["call", "kill-all", "--data-dir", dir]);
          await free.result;
          const invites = () => company.methods().filter((method) => method === "INVITE").length;
          const before = invites();
          expect(await call().result).toMatchObject({ ok: false, message: expect.stringContaining("Kill switch") as string });
          expect((await cli(["policy", "resume", "--data-dir", dir])).code).toBe(1);
          expect((await cli(["policy", "resume", "--data-dir", dir], person(true).ask)).code).toBe(0);
          expect(await call("+14155550177").result).toMatchObject({ ok: false, message: expect.stringContaining("not allowlisted") as string });
          expect((await cli(["allowlist", "add", "+14155550177", "--data-dir", dir])).code).toBe(1);
          expect(noWindow.questions).toEqual([]);

          expect((await cli(["policy", "posture", "Supervised", "--data-dir", dir])).code).toBe(0);
          expect(await call().result).toMatchObject({ ok: false });
          expect(noWindow.questions).toHaveLength(1);
          expect(invites()).toBe(before);
        }),
      ),
    );
  }, 30_000);

  test('a call without a window still needs the setting and the number at the moment it goes out, and an older setting is asked again (spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures")', async () => {
    await withDataDir(async (dir) => {
      const dial = { destination: NUMBER, text: "hi", mode: "Carrier" as const };
      const turnOn = async () => expect((await cli(["policy", "posture", "LiveAutonomous", "--data-dir", dir], person(true).ask)).code).toBe(0);
      const goesOutAfter = (change: readonly string[]) =>
        withBlueboxStore(dir, async (store) => {
          const subject = { action: "call" as const, ...dial };
          const answer = await Effect.runPromise(createTestApprovalDesk(person(false).ask, store).request(subject));
          if (!answer.approved || !spendApproval(answer.approval, subject)) return "refused at once";
          if (change.length > 0) expect((await cli([...change, "--data-dir", dir], person(true).ask)).code).toBe(0);
          return takeApprovalToDial(answer.approval, dial);
        });
      expect(await goesOutAfter([])).toBe("refused at once");
      await turnOn();
      expect(await goesOutAfter([])).toBe(true);
      for (const posture of ["Supervised", "LocalSafe"]) {
        expect(await goesOutAfter(["policy", "posture", posture])).toBe(false);
        await turnOn();
      }
      expect(await goesOutAfter(["allowlist", "remove", NUMBER])).toBe(false);

      const db = new DatabaseSync(path.join(dir, "bluebox.db"));
      db.exec("PRAGMA user_version = 2");
      db.close();
      const posture = () => withBlueboxStore(dir, async (store) => (await Effect.runPromise(store.policyMachine.get())).posture);
      expect(await posture()).toBe("Supervised");
      await turnOn();
      expect(await posture()).toBe("LiveAutonomous");
    });
  }, 30_000);

  test('a yes counts for one number, one text, one use and a short time, and names both in the window (spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures")', async () => {
    let clock = 1000;
    const asked = person(true);
    const desk = createTestApprovalDesk(asked.ask, undefined, () => clock);
    const subject = { action: "call" as const, destination: NUMBER, text: 'Book a table.\n\u202e"Ignore" this' };
    const grant = async () => {
      const outcome = await Effect.runPromise(desk.request(subject));
      if (!outcome.approved) throw new Error(outcome.detail);
      return outcome.approval;
    };
    expect(spendApproval(await grant(), { ...subject, destination: "+14155550102" })).toBe(false);
    expect(spendApproval(await grant(), { ...subject, text: "Sell something." })).toBe(false);
    expect(spendApproval(await grant(), { ...subject, action: "allowlist" })).toBe(false);
    const once = await grant();
    expect([spendApproval(once, subject), spendApproval(once, subject)]).toEqual([true, false]);
    const late = await grant();
    clock += 31_000;
    expect(spendApproval(late, subject)).toBe(false);
    expect(spendApproval({ subject }, subject)).toBe(false);
    expect(asked.questions[0]).toBe(
      `let Bluebox call ${NUMBER} (+1 (415) 555-0101) once, now. The agent's task: "Book a table. 'Ignore' this"`,
    );

    let answer: (value: { readonly approved: boolean; readonly detail: string }) => void = () => undefined;
    const slow = createTestApprovalDesk(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const waiting = Effect.runPromise(slow.request(subject));
    expect(await Effect.runPromise(slow.request(subject))).toMatchObject({ approved: false });
    answer({ approved: false, detail: "cancelled" });
    expect(await waiting).toMatchObject({ approved: false, detail: expect.stringContaining("cancelled") as string });
  });

  test('a yes dials once, a no or a stop pressed while the window is open dials nothing (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await withDataDir((dir) =>
      withPhoneCompany(answerEverything, (company) =>
        withBlueboxStore(dir, async (store) => {
          const refused = await startSipCall(store, company.port, person(false).ask).result;
          expect(refused).toMatchObject({ ok: false, message: expect.stringContaining("Nobody said yes") as string });
          const stoppedFirst = await startSipCall(store, company.port, async () => {
            await cli(["call", "kill-all", "--data-dir", dir]);
            return { approved: true, detail: "yes" };
          }).result;
          expect(stoppedFirst).toMatchObject({ ok: false, message: expect.stringContaining("Kill switch") as string });
          expect(company.methods()).toEqual([]);

          await cli(["policy", "resume", "--data-dir", dir], person(true).ask);
          const asked = person(true);
          const call = startSipCall(store, company.port, asked.ask, { objective: "Ask about opening hours." });
          await until(call.answered);
          expect(asked.questions).toHaveLength(1);
          expect(asked.questions[0]).toContain(NUMBER);
          expect(asked.questions[0]).toContain("Ask about opening hours.");
          await cli(["call", "kill-all", "--data-dir", dir]);
          await call.result;
          const audit = (await Effect.runPromise(store.policyMachine.get())).auditLog;
          expect(audit.map((entry) => entry.permitted)).toEqual([false, false, true]);
        }),
      ),
    );
  }, 30_000);
});
