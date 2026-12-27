// spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"
import dgram from "node:dgram";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { AI_DISCLOSURE_LINE } from "@bluebox/core";
import { createChatRelayHub, type BlueboxStoreHandle } from "@bluebox/phone";
import { Duration, Effect } from "effect";
import { afterEach, describe, expect, test, vi } from "vitest";
import WebSocket from "ws";
import {
  buildSdpOffer,
  createCliVoiceClient,
  createTelephonyStreamHandler,
  decodeRtpPacket,
  dialSipCall,
  encodePcm16ToUlaw,
  encodeRtpPacket,
  parseSipMessage,
  withBlueboxStore,
  type SipParsedMessage,
} from "../src/index.ts";

const pause = (ms: number) => Effect.runPromise(Effect.sleep(Duration.millis(ms)));

async function until(ready: () => boolean): Promise<void> {
  await vi.waitFor(() => expect(ready()).toBe(true), { timeout: 8000, interval: 10 });
}

async function withStore<T>(run: (store: BlueboxStoreHandle) => Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-call-line-"));
  try {
    return await withBlueboxStore(dir, async (store) => {
      await Effect.runPromise(store.policyMachine.send({ type: "setPosture", nextPosture: "Supervised" }));
      await Effect.runPromise(store.policyMachine.send({ type: "addAllowlistNumber", destination: "+14155550101" }));
      return run(store);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function speech(ms: number): Uint8Array {
  const loud = Int16Array.from({ length: ms * 8 }, (_, i) => Math.round(Math.sin(i / 3) * 12_000));
  return encodePcm16ToUlaw(Int16Array.from([...loud, ...new Int16Array(8 * 700)]));
}

async function withModel<T>(answer: (heardCount: number) => number, run: (url: string) => Promise<T>): Promise<T> {
  let asked = 0;
  const model = http.createServer((req, res) => {
    void (async () => {
      if (req.url === "/v1/models") {
        res.end(JSON.stringify({ data: [{ id: "tiny" }] }));
        return;
      }
      asked += 1;
      const status = answer(asked);
      await pause(200);
      res.statusCode = status;
      res.end(JSON.stringify(status === 200 ? { choices: [{ message: { content: `Reply ${String(asked)}.` } }] } : { error: "model crashed" }));
    })();
  });
  await new Promise<void>((resolve) => model.listen(0, "127.0.0.1", resolve));
  try {
    return await run(`http://127.0.0.1:${String((model.address() as AddressInfo).port)}`);
  } finally {
    model.closeAllConnections();
    model.close();
  }
}

async function withPhoneCompany<T>(
  run: (company: {
    readonly port: number;
    readonly requests: SipParsedMessage[];
    readonly packets: { readonly seq: number; readonly loud: boolean }[];
    readonly respond: (invite: SipParsedMessage, status: string, extra?: readonly string[]) => void;
    readonly talk: (ms: number) => void;
  }) => Promise<T>,
): Promise<T> {
  const sip = dgram.createSocket("udp4");
  const rtp = dgram.createSocket("udp4");
  const bind = (sock: dgram.Socket) =>
    new Promise<number>((resolve) => sock.bind(0, "127.0.0.1", () => resolve(sock.address().port)));
  const [port, rtpPort] = await Promise.all([bind(sip), bind(rtp)]);
  const requests: SipParsedMessage[] = [];
  const packets: { readonly seq: number; readonly loud: boolean }[] = [];
  let blueboxSip = 0;
  let blueboxRtp = 0;
  let seq = 0;
  sip.on("message", (buf, rinfo) => {
    const msg = parseSipMessage(buf.toString("utf8"));
    blueboxSip = rinfo.port;
    requests.push(msg);
    if (msg.method === "INVITE") blueboxRtp = Number(/m=audio (\d+)/.exec(msg.body)?.[1]);
  });
  rtp.on("message", (buf) => {
    const packet = decodeRtpPacket(buf);
    if (packet) packets.push({ seq: packet.seq, loud: packet.payload.some((byte) => (byte & 0x7f) < 0x60) });
  });
  try {
    return await run({
      port,
      requests,
      packets,
      respond: (invite, status, extra = []) => {
        const body = status.startsWith("200") ? buildSdpOffer("127.0.0.1", rtpPort) : "";
        const head = [
          `SIP/2.0 ${status}`,
          `Via: ${invite.headers.via ?? ""}`,
          `From: ${invite.headers.from ?? ""}`,
          `To: ${invite.headers.to ?? ""};tag=far-end`,
          `Call-ID: ${invite.headers["call-id"] ?? ""}`,
          `CSeq: ${invite.headers.cseq ?? ""}`,
          ...extra,
          `Content-Length: ${String(body.length)}`,
        ];
        sip.send(`${head.join("\r\n")}\r\n\r\n${body}`, blueboxSip, "127.0.0.1");
      },
      talk: (ms) => {
        const audio = speech(ms);
        for (let off = 0; off < audio.length; off += 160) {
          seq += 1;
          rtp.send(encodeRtpPacket(audio.subarray(off, off + 160), seq, seq * 160, 7), blueboxRtp, "127.0.0.1");
        }
      },
    });
  } finally {
    sip.close();
    rtp.close();
  }
}

function dial(store: BlueboxStoreHandle, port: number, llmUrl: string) {
  return dialSipCall({
    store,
    voiceClient: createCliVoiceClient({ dataDir: store.dataDir, testMode: true }),
    sipHost: "127.0.0.1",
    sipPort: port,
    sipUser: "tester",
    sipPassword: "sip-test-password",
    fromNumber: "+14155550199",
    toNumber: "+14155550101",
    humanConfirmed: true,
    llmUrl,
  });
}

async function turnsOfLatestCall(store: BlueboxStoreHandle) {
  const [call] = await Effect.runPromise(store.listCalls(1));
  const turns = await Effect.runPromise(store.listCallTurns(call?.callId ?? ""));
  return { call, turns: turns.map((turn) => ({ speaker: turn.speaker, text: turn.text })) };
}

const DISCLOSED = { speaker: "TurnAgent", text: AI_DISCLOSURE_LINE };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('a real phone line follows the SIP rules and never goes silent without a reason (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', () => {
  test('a SIP call sends sound at once, says it is an AI first, answers every OK, uses the route it was given and keeps what the caller says (spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures")', async () => {
    await withModel(() => 200, (llmUrl) =>
      withStore((store) =>
        withPhoneCompany(async ({ port, requests, packets, respond, talk }) => {
          const result = dial(store, port, llmUrl);
          const of = (method: string) => requests.filter((msg) => msg.method === method);
          await until(() => of("INVITE").length === 1);
          const [invite] = of("INVITE") as [SipParsedMessage];
          respond(invite, "180 Ringing");
          await pause(1200);
          expect(of("INVITE")).toHaveLength(1);

          const route = [
            "Contact: <sip:call-77@203.0.113.20:5080;transport=udp>",
            "Record-Route: <sip:edge.example.test;lr>",
            "Record-Route: <sip:core.example.test;lr>",
          ];
          respond(invite, "200 OK", route);
          await until(() => packets.length > 0);
          respond(invite, "200 OK", route);
          await until(() => of("ACK").length === 2);
          for (const ack of of("ACK")) {
            expect(ack.startLine).toBe("ACK sip:call-77@203.0.113.20:5080;transport=udp SIP/2.0");
            expect(ack.headers.route).toBe("<sip:core.example.test;lr>, <sip:edge.example.test;lr>");
          }

          await until(() => packets.some((packet) => packet.loud));
          talk(400);
          await vi.waitFor(async () => expect((await turnsOfLatestCall(store)).turns).toHaveLength(3), { timeout: 15_000 });
          const spoken = await turnsOfLatestCall(store);
          expect(spoken.call?.destination).toBe("+14155550101");
          expect(spoken.turns[0]).toEqual(DISCLOSED);
          expect(spoken.turns[1]?.speaker).toBe("TurnCaller");
          expect(spoken.turns[2]).toEqual({ speaker: "TurnAgent", text: "Reply 1." });

          talk(400);
          await pause(900);
          talk(500);
          await vi.waitFor(async () => expect((await turnsOfLatestCall(store)).turns).toHaveLength(7), { timeout: 15_000 });

          process.emit("SIGINT");
          expect(await result).toMatchObject({ ok: true });
          await until(() => of("BYE").length === 1);
          expect(of("BYE")[0]?.startLine).toBe("BYE sip:call-77@203.0.113.20:5080;transport=udp SIP/2.0");
          expect(of("BYE")[0]?.headers.route).toBe("<sip:core.example.test;lr>, <sip:edge.example.test;lr>");
          const seqs = packets.map((packet) => packet.seq);
          expect(seqs).toEqual(seqs.map((_, i) => ((seqs[0] ?? 0) + i) & 0xffff));
        }),
      ),
    );
  }, 60_000);

  test('a broken brain is written on the call, and the line is closed instead of left silent (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', async () => {
    await withModel(() => 500, (llmUrl) =>
      withStore((store) =>
        withPhoneCompany(async ({ port, requests, respond, talk }) => {
          await Effect.runPromise(store.policyMachine.send({ type: "setRequireDisclosure", required: false }));
          const result = dial(store, port, llmUrl);
          await until(() => requests.length === 1);
          respond(requests[0] as SipParsedMessage, "200 OK");
          await pause(100);
          talk(400);
          await vi.waitFor(async () => expect((await turnsOfLatestCall(store)).turns).toHaveLength(2), { timeout: 8000 });
          talk(400);
          expect(await result).toMatchObject({ ok: false, message: expect.stringContaining("Local brain HTTP 500") as string });
          const { call, turns } = await turnsOfLatestCall(store);
          expect(call?.status).toBe("CallFailed");
          expect(turns.filter((turn) => turn.speaker === "TurnSystem")).toHaveLength(2);
          expect(turns[1]?.text).toContain("Bluebox could not answer: Local brain HTTP 500");
        }),
      ),
    );
  }, 30_000);

  test('a media stream stores the real number, opens with the disclosure, keeps what is said meanwhile and reports a failure (spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures")', async () => {
    let status = 200;
    await withModel(() => status, (llmUrl) =>
      withStore(async (store) => {
        vi.stubEnv("BLUEBOX_LLM_URL", llmUrl);
        const events: string[] = [];
        const streams = createTelephonyStreamHandler({
          store,
          voiceClient: createCliVoiceClient({ dataDir: store.dataDir, testMode: true }),
          relayHub: await Effect.runPromise(createChatRelayHub()),
          webhookSecret: "stream-test-secret",
          getBaseUrl: () => "https://bluebox.example.test",
          onEvent: (line) => events.push(line),
        });
        const server = http.createServer();
        server.on("upgrade", (req, socket, head) => streams.handleUpgrade(req, socket, head));
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        try {
          const twiml = streams.handleHttp({
            method: "POST",
            pathname: "/api/telephony/twiml",
            headers: { "x-bluebox-telephony-token": "stream-test-secret" },
            rawBody: new URLSearchParams({ From: "+14155550123", To: "+14155550199", Direction: "inbound" }).toString(),
            searchParams: { callId: "stream-1" },
          });
          const token = /token=([^"&]+)/.exec(String(twiml?.body))?.[1] ?? "";
          const ws = new WebSocket(`ws://127.0.0.1:${String((server.address() as AddressInfo).port)}/api/telephony/stream?token=${token}`);
          await new Promise<void>((resolve) => ws.once("open", resolve));
          const marks: string[] = [];
          const closed = new Promise<number>((resolve) => ws.once("close", resolve));
          ws.on("message", (raw: Buffer) => {
            const msg = JSON.parse(raw.toString("utf8")) as { readonly event: string; readonly mark?: { readonly name: string } };
            if (msg.mark) marks.push(msg.mark.name);
          });
          const talk = (ms: number) => {
            const audio = speech(ms);
            for (let off = 0; off < audio.length; off += 160) {
              ws.send(JSON.stringify({ event: "media", media: { payload: Buffer.from(audio.subarray(off, off + 160)).toString("base64") } }));
            }
          };
          ws.send(JSON.stringify({ event: "start", start: { streamSid: "MZ1" } }));
          await until(() => marks.length === 1);
          talk(400);
          await pause(60);
          talk(500);
          await vi.waitFor(async () => expect((await turnsOfLatestCall(store)).turns).toHaveLength(5), { timeout: 8000 });
          const { call, turns } = await turnsOfLatestCall(store);
          expect(call?.destination).toBe("+14155550123");
          expect(turns[0]).toEqual(DISCLOSED);
          expect(turns.map((turn) => turn.speaker)).toEqual(["TurnAgent", "TurnCaller", "TurnAgent", "TurnCaller", "TurnAgent"]);

          status = 500;
          talk(400);
          await until(() => events.length === 1);
          expect(ws.readyState).toBe(WebSocket.OPEN);
          talk(400);
          expect(await closed).toBe(1011);
          expect(events[0]).toContain("stream-1: Bluebox could not answer: Local brain HTTP 500");
          await vi.waitFor(async () => expect((await turnsOfLatestCall(store)).call).toMatchObject({ status: "CallFailed" }));
        } finally {
          await streams.close();
          server.closeAllConnections();
          server.close();
        }
      }),
    );
  }, 30_000);
});
