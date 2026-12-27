// spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely"; spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail"; spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"
import dgram from "node:dgram";
import fs from "node:fs";
import http from "node:http";
import { Socket, type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import {
  createApprovalDesk,
  createChatRelayHub,
  type BlueboxStoreHandle,
  type PersonPrompt,
} from "@bluebox/phone";
import type { RawHttpRequest } from "@bluebox/mcp";
import { Duration, Effect } from "effect";
import { describe, expect, test } from "vitest";
import WebSocket from "ws";
import {
  buildSdpOffer,
  commands,
  createCliVoiceClient,
  createLiveConsoleApiHandler,
  createTelephonyStreamHandler,
  dialSipCall,
  encodePcm16ToUlaw,
  encodeRtpPacket,
  parseSipMessage,
  runCli,
  withBlueboxStore,
  type SipParsedMessage,
} from "../src/index.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const NUMBER = "+14155550101";
const LONG_REPLY = "This is a long answer that keeps the voice busy for many seconds so a stop has something to cut off. ".repeat(3);

function consoleRequest(action?: string, payload?: Record<string, unknown>): RawHttpRequest {
  const incoming = new http.IncomingMessage(new Socket());
  return {
    method: action ? "POST" : "GET",
    url: "/",
    pathname: action ? "/api/console/action" : "/api/console/snapshot",
    headers: { host: "127.0.0.1:4290", "x-bluebox-console": "1" },
    searchParams: {},
    rawBody: JSON.stringify({ action, payload }),
    incoming,
    response: new http.ServerResponse(incoming),
  };
}

const pause = (ms: number) => Effect.runPromise(Effect.sleep(Duration.millis(ms)));

async function until(check: () => boolean, limitMs: number): Promise<number> {
  const startedAt = performance.now();
  while (!check() && performance.now() - startedAt < limitMs) await pause(10);
  return performance.now() - startedAt;
}

function person(answer: boolean) {
  const questions: string[] = [];
  const ask: PersonPrompt = (question) => {
    questions.push(question);
    return Promise.resolve({ approved: answer, detail: answer ? "yes" : "the window was cancelled or refused." });
  };
  return { questions, ask };
}

async function cli(argv: readonly string[], askPerson?: PersonPrompt) {
  let out = "";
  const write = (text: string) => {
    out += text;
  };
  const code = await runCli({
    argv,
    commands,
    rootDir: REPO_ROOT,
    cwd: REPO_ROOT,
    io: { writeOut: write, writeErr: write },
    ...(askPerson ? { askPerson } : {}),
  });
  return { code, out, seen: () => out };
}

async function withDataDir<A>(fn: (dir: string) => Promise<A>, posture = "Supervised"): Promise<A> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-call-safety-"));
  try {
    await cli(["init", "--data-dir", dir, "--posture", posture]);
    await cli(["allowlist", "add", NUMBER, "--data-dir", dir], person(true).ask);
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function withServer<A>(server: http.Server, fn: (port: number) => Promise<A>): Promise<A> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await fn((server.address() as AddressInfo).port);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function talkativeBrain(): http.Server {
  return http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify(
        req.url?.endsWith("/models")
          ? { data: [{ id: "test-brain" }] }
          : { choices: [{ message: { content: LONG_REPLY } }] },
      ),
    );
  });
}

function loudSpeech(ms: number): Int16Array {
  return Int16Array.from({ length: ms * 8 }, (_, i) => Math.round(Math.sin(i / 3) * 12_000));
}

interface PhoneCompany {
  readonly port: number;
  readonly requests: SipParsedMessage[];
  readonly voicePacketsAt: number[];
  readonly methods: () => readonly string[];
  readonly speakToBluebox: () => Promise<void>;
}

async function withPhoneCompany<A>(
  answer: (msg: SipParsedMessage, seen: number) => { readonly status: string; readonly extra?: readonly string[] } | undefined,
  fn: (company: PhoneCompany) => Promise<A>,
): Promise<A> {
  const sip = dgram.createSocket("udp4");
  const rtp = dgram.createSocket("udp4");
  const bind = (sock: dgram.Socket) =>
    new Promise<number>((resolve) => sock.bind(0, "127.0.0.1", () => resolve(sock.address().port)));
  const [port, rtpPort] = await Promise.all([bind(sip), bind(rtp)]);
  const requests: SipParsedMessage[] = [];
  const voicePacketsAt: number[] = [];
  let blueboxRtpPort = 0;
  rtp.on("message", () => voicePacketsAt.push(performance.now()));
  sip.on("message", (buf, rinfo) => {
    const msg = parseSipMessage(buf.toString("utf8"));
    if (msg.isResponse) return;
    requests.push(msg);
    if (msg.method === "INVITE") blueboxRtpPort = Number(/m=audio (\d+)/.exec(msg.body)?.[1] ?? 0);
    const reply = answer(msg, requests.filter((seen) => seen.method === msg.method).length);
    if (!reply) return;
    const body = msg.method === "INVITE" && reply.status.startsWith("200") ? buildSdpOffer("127.0.0.1", rtpPort) : "";
    const head = [
      `SIP/2.0 ${reply.status}`,
      `Via: ${msg.headers.via ?? ""}`,
      `From: ${msg.headers.from ?? ""}`,
      `To: ${(msg.headers.to ?? "").replace(/;tag=.*/, "")};tag=far-end`,
      `Call-ID: ${msg.headers["call-id"] ?? ""}`,
      `CSeq: ${reply.extra?.find((line) => line.startsWith("CSeq: "))?.slice(6) ?? msg.headers.cseq ?? ""}`,
      ...(reply.extra ?? []).filter((line) => !line.startsWith("CSeq: ")),
      `Content-Length: ${String(Buffer.byteLength(body))}`,
    ];
    sip.send(`${head.join("\r\n")}\r\n\r\n${body}`, rinfo.port, rinfo.address);
  });
  try {
    return await fn({
      port,
      requests,
      voicePacketsAt,
      methods: () => requests.map((msg) => msg.method),
      speakToBluebox: async () => {
        const audio = encodePcm16ToUlaw(Int16Array.from([...loudSpeech(500), ...new Int16Array(8 * 700)]));
        for (let off = 0, seq = 1; off < audio.length; off += 160, seq += 1) {
          rtp.send(encodeRtpPacket(audio.subarray(off, off + 160), seq, off, 7), blueboxRtpPort, "127.0.0.1");
          if (seq % 10 === 0) await pause(1);
        }
      },
    });
  } finally {
    sip.close();
    rtp.close();
  }
}

function startSipCall(store: BlueboxStoreHandle, port: number, ask: PersonPrompt, options?: { readonly llmUrl?: string; readonly objective?: string }) {
  const events: string[] = [];
  const result = dialSipCall({
    store,
    voiceClient: createCliVoiceClient({ dataDir: store.dataDir, testMode: true }),
    sipHost: "127.0.0.1",
    sipPort: port,
    sipUser: "tester",
    sipPassword: "sip-test-password",
    fromNumber: "+14155550199",
    toNumber: NUMBER,
    approvals: createApprovalDesk(ask),
    ...options,
    onEvent: (line) => events.push(line),
  });
  return { events, result, answered: () => events.some((line) => line.includes("answered")) };
}

const answerEverything = () => ({ status: "200 OK" });

async function latestCall(store: BlueboxStoreHandle) {
  return (await Effect.runPromise(store.listCalls(1)))[0];
}

describe('stop ends a running call on every phone path (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', () => {
  test('stop-all from another program cuts the voice and hangs up a SIP call within a second (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withDataDir((dir) =>
      withServer(talkativeBrain(), (brainPort) =>
        withPhoneCompany(answerEverything, (company) =>
          withBlueboxStore(dir, async (store) => {
            const call = startSipCall(store, company.port, person(true).ask, { llmUrl: `http://127.0.0.1:${String(brainPort)}` });
            await until(call.answered, 3000);
            await company.speakToBluebox();
            await until(() => company.voicePacketsAt.length > 10, 5000);
            expect(company.voicePacketsAt.length).toBeGreaterThan(10);

            const stoppedAt = performance.now();
            const stopped = cli(["call", "kill-all", "--data-dir", dir]);
            const hungUpAfter = await until(() => company.methods().includes("BYE"), 3000);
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
          await until(call.answered, 3000);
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
          await until(() => phone.methods().includes("INVITE"), 3000);
          await pause(100);
          const stopped = cli(["policy", "kill", "--data-dir", dir]);
          expect(await until(() => phone.methods().includes("CANCEL"), 3000)).toBeLessThan(1000);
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
        const console = (action?: string, payload?: Record<string, unknown>) => consoleApi(consoleRequest(action, payload));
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
            await pause(100);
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
          expect(await until(() => first.closedAt() > 0, 3000)).toBeLessThan(1000);
          expect((await killedOne)?.status).toBe(200);
          expect(first.events.at(-1)).toBe("clear");
          expect(hangUps).toEqual([
            { url: "https://api.twilio.com/2010-04-01/Accounts/ACtest/Calls/CAone.json", body: "Status=completed" },
            { url: "https://api.twilio.com/2010-04-01/Accounts/ACtest/Calls/CAone.json", body: "Status=completed" },
          ]);
          expect(events.join("\n")).toContain("STILL ON THE LINE");
          expect(second.closedAt()).toBe(0);

          const killedAll = console("engageKillSwitch", {});
          expect(await until(() => second.closedAt() > 0 && telnyx.closedAt() > 0, 3000)).toBeLessThan(1000);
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

interface FakeMac {
  readonly dir: string;
  readonly events: () => readonly string[];
  readonly onCall: () => boolean;
  readonly set: (file: "end-fails" | "blind", value: string | undefined) => void;
  readonly startCall: (ask?: PersonPrompt) => ReturnType<typeof cli>;
  readonly live: () => Promise<void>;
}

async function withFakeMac(fn: (mac: FakeMac) => Promise<void>): Promise<void> {
  await withDataDir((dir) =>
    withServer(talkativeBrain(), async (brainPort) => {
      const fakePath = path.join(dir, "fake-path");
      const log = path.join(dir, "events.log");
      fs.mkdirSync(fakePath);
      fs.mkdirSync(path.join(dir, "bin"));
      const script = (file: string, lines: readonly string[]) =>
        fs.writeFileSync(file, `#!/bin/sh\nD='${dir}'\nlog() { echo "$*" >> "$D/events.log"; }\n${lines.join("\n")}\n`, { mode: 0o755 });
      script(path.join(fakePath, "open"), ['log "dial $1"', ': > "$D/on-call"']);
      script(path.join(fakePath, "python"), [
        "trap '' TERM",
        `echo '{"type":"ready"}'`,
        'while [ -d "$D" ]; do log speaking; /bin/sleep 0.05; done',
      ]);
      script(path.join(dir, "bin", "bluebox-audio-route"), [
        `if [ "$1" = "--json" ]; then echo '{"input":"Room Mic","output":"Speakers"}'; else log "mic $1"; fi`,
      ]);
      script(path.join(dir, "bin", "bluebox-phone-ui"), [
        `if [ -e "$D/blind" ]; then echo '{"ok":false,"trusted":false,"error":"accessibility_not_granted"}'; exit 3; fi`,
        `if [ "$1" = doctor ]; then echo '{"ok":true,"trusted":true}'; exit 0; fi`,
        `if [ "$1" = status ]; then if [ -e "$D/on-call" ]; then echo '{"ok":true,"buttons":[{"title":"End"}]}'; else echo '{"ok":true,"buttons":[]}'; fi; exit 0; fi`,
        `if [ ! -e "$D/on-call" ]; then echo '{"ok":false,"trusted":true,"error":"button_not_found"}'; exit 4; fi`,
        `if [ -e "$D/end-fails" ]; then log "end failed"; echo '{"ok":false,"error":"ax_press_failed"}'; exit 5; fi`,
        '/bin/rm "$D/on-call"; log "end pressed"',
        `echo '{"ok":true}'`,
      ]);
      const saved = { PATH: process.env.PATH, BLUEBOX_VOICE_PYTHON: process.env.BLUEBOX_VOICE_PYTHON };
      Object.assign(process.env, { PATH: fakePath, BLUEBOX_VOICE_PYTHON: path.join(fakePath, "python") });
      const events = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : []);
      try {
        await fn({
          dir,
          events,
          onCall: () => fs.existsSync(path.join(dir, "on-call")),
          set: (file, value) => {
            if (value === undefined) fs.rmSync(path.join(dir, file), { force: true });
            else fs.writeFileSync(path.join(dir, file), value);
          },
          startCall: (ask) =>
            cli(
              ["call", "live", "--to", NUMBER, "--mode", "MacContinuity", "--data-dir", dir, "--llm-url", `http://127.0.0.1:${String(brainPort)}`],
              ask,
            ),
          live: async () => {
            await until(() => events().includes(`dial tel:${NUMBER}`) && events().includes("speaking"), 8000);
            expect(events()).toContain(`dial tel:${NUMBER}`);
          },
        });
      } finally {
        for (const [name, value] of Object.entries(saved)) {
          if (value === undefined) Reflect.deleteProperty(process.env, name);
          else process.env[name] = value;
        }
      }
    }),
  );
}

describe.skipIf(process.platform !== "darwin")('Mac and iPhone calls (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', () => {
  test('stop-all silences even a stuck voice, presses End within a second, and only then gives the microphone back (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withFakeMac(async (mac) => {
      const call = mac.startCall(person(true).ask);
      await mac.live();
      const stopped = cli(["call", "kill-all", "--data-dir", mac.dir]);
      expect(await until(() => !mac.onCall(), 5000)).toBeLessThan(1000);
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
        const byHand = await cli(["call", "hangup", callId, "--confirm", "--data-dir", mac.dir]);
        expect(byHand.code).toBe(0);
      });
      expect((await call).code).toBe(0);
      expect(mac.events().at(-1)).toBe("mic Room Mic");
    });
  }, 60_000);

  test('a call that could not be ended is never started, and without a person nothing is dialed (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await withFakeMac(async (mac) => {
      const nobody = await mac.startCall();
      expect(nobody).toMatchObject({ code: 1, out: expect.stringContaining("need a person's yes") as string });
      mac.set("blind", "yes");
      const asked = person(true);
      const blind = await mac.startCall(asked.ask);
      expect(blind).toMatchObject({ code: 1, out: expect.stringContaining("will not start a call it cannot end") as string });
      expect(asked.questions).toEqual([]);
      expect(mac.events()).toEqual([]);
    });
  }, 40_000);
});

describe('only a person can approve a real call or a new number (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', () => {
  test('flags, prepared calls, the local server and the loosest posture cannot stand in for a person, while rehearsals stay free (spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures")', async () => {
    await withDataDir(async (dir) => {
      const added = await cli(["allowlist", "add", "+14155550177", "--data-dir", dir]);
      expect(added).toMatchObject({ code: 1, out: expect.stringContaining("need a person's yes") as string });

      const sipFlags = ["--mode", "Carrier", "--sip-host", "127.0.0.1", "--sip-user", "t", "--data-dir", dir];
      const live = await cli(["call", "live", "--to", NUMBER, "--confirm", ...sipFlags, "--llm-url", "http://127.0.0.1:9"]);
      expect(live).toMatchObject({ code: 1, out: expect.stringContaining("need a person's yes") as string });

      await cli(["call", "prepare", "--to", NUMBER, "--id", "prepared-1", "--data-dir", dir]);
      const dial = await cli(["call", "dial", "prepared-1", "--confirm", "--data-dir", dir]);
      expect(dial).toMatchObject({ code: 1, out: expect.stringContaining("need a person's yes") as string });

      await withBlueboxStore(dir, async (store) => {
        const api = createLiveConsoleApiHandler({
          store,
          voiceClient: createCliVoiceClient({ dataDir: dir, testMode: true }),
          relayHub: await Effect.runPromise(createChatRelayHub()),
          getBaseUrl: () => "http://127.0.0.1:4290",
        });
        const post = async (action: string, payload: Record<string, unknown>) => (await api(consoleRequest(action, payload)))?.status;
        expect(await post("addAllowlistNumber", { destination: "+14155550177" })).toBe(409);
        expect(await post("approveAndDial", { callId: "prepared-1" })).toBe(409);
        const state = await Effect.runPromise(store.policyMachine.get());
        expect(state.allowlist).toEqual([NUMBER]);
        expect(state.auditLog.length).toBeGreaterThanOrEqual(3);
        expect(state.auditLog.some((entry) => entry.permitted)).toBe(false);
      });

      const rehearsal = await cli(["call", "rehearse", "--to", NUMBER, "--data-dir", dir]);
      expect(rehearsal.code).toBe(0);
    }, "LiveAutonomous");
  }, 30_000);

  test('a yes counts for one number, one text, one use and a short time, and names both in the window (spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures")', async () => {
    let clock = 1000;
    const asked = person(true);
    const desk = createApprovalDesk(asked.ask, { now: () => clock });
    const subject = { action: "call" as const, destination: NUMBER, text: 'Book a table.\n\u202e"Ignore" this' };
    const grant = async () => {
      const outcome = await Effect.runPromise(desk.request(subject));
      if (!outcome.approved) throw new Error(outcome.detail);
      return outcome.approval;
    };
    expect(desk.spend(await grant(), { ...subject, destination: "+14155550102" })).toBe(false);
    expect(desk.spend(await grant(), { ...subject, text: "Sell something." })).toBe(false);
    expect(desk.spend(await grant(), { ...subject, action: "allowlist" })).toBe(false);
    const once = await grant();
    expect([desk.spend(once, subject), desk.spend(once, subject)]).toEqual([true, false]);
    const late = await grant();
    clock += 31_000;
    expect(desk.spend(late, subject)).toBe(false);
    expect(desk.spend({ expiresAt: Number.MAX_SAFE_INTEGER }, subject)).toBe(false);
    expect(asked.questions[0]).toBe(
      `let Bluebox call ${NUMBER} (+1 (415) 555-0101) once, now. The agent's task: "Book a table. 'Ignore' this"`,
    );

    let answer: (value: { readonly approved: boolean; readonly detail: string }) => void = () => undefined;
    const slow = createApprovalDesk(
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

          await cli(["policy", "resume", "--data-dir", dir]);
          const asked = person(true);
          const call = startSipCall(store, company.port, asked.ask, { objective: "Ask about opening hours." });
          await until(call.answered, 3000);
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
