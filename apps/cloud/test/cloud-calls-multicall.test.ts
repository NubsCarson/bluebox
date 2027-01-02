// spec/cloud/money.md, "Story: Pay first, then use"; spec/cloud/desk.md, "Story: Stop everything with one switch"; spec/cloud/never.md, "Story: Be left alone by every Bluebox"; spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"
import fs from "node:fs";
import path from "node:path";
import { Duration, Effect } from "effect";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { unstable_splitSqlQuery } from "wrangler";
import { WebSocket } from "ws";
import {
  acceptInboundCall,
  CLOUD_CALL_RATE_MICROS_PER_SECOND,
  getAccountCallSummary,
  getCloudCall,
  mayRing,
  settleCall,
  startOutboundCall,
} from "../src/calls/book.vibe";
import { buildNoRecordingStreamXml } from "../src/calls/carrier.vibe";
import { readNumber } from "../src/calls/number.vibe";
import { answerIfAskedDirectly, enforceTruthfulReply, openingLine } from "../src/calls/policy.ts";
import { recordPayment } from "../src/money/wallet.vibe";
import { setNever } from "../src/never/never.vibe";
import { addAccount, codeOf, run, signIn, startCloud } from "./cloud.ts";
import { startFakeCarrier, type FakeCarrierServer } from "./fake-carrier.ts";
import { cartesiaVars, startCartesia, type FakeCartesia } from "./fake-cartesia.ts";
import { brainVars, startCerebras, type FakeCerebras } from "./fake-cerebras.ts";
import { startOpenCloud, type OpenCloud } from "./home.ts";
import { standIn, type StandIn } from "./stand-in.ts";

const NOW = Math.floor(Date.now() / 1000);
const NEVER_KEY = "test-never-call-secret-key-32-bytes-minimum";
const ONLY_ADDS = /^(?:CREATE (?:TABLE|INDEX|UNIQUE INDEX|TRIGGER|VIRTUAL TABLE)|INSERT INTO|DROP TRIGGER|ALTER TABLE \w+ ADD COLUMN)\s/;

function mulawByteForTag(tagIndex: number): number {
  const bits = 0x40 + tagIndex * 2;
  return ~bits & 0xff;
}

function decodeMulawByteSample(coded: number): number {
  const bits = ~coded & 0xff;
  const size = ((((bits & 0x0f) << 3) + 0x84) << ((bits >> 4) & 7)) - 0x84;
  return (bits & 0x80) === 0 ? size : -size;
}

const SAMPLE_TO_TAG = new Map<number, number>(
  Array.from({ length: 30 }, (_, idx) => [Math.abs(decodeMulawByteSample(mulawByteForTag(idx))), idx]),
);

function makeTaggedUtteranceMulaw(tagIndex: number): Uint8Array {
  const speechByte = mulawByteForTag(tagIndex);
  const quietByte = 0xff;
  const speechFrames = 14 * 160;
  const quietFrames = 30 * 160;
  const out = new Uint8Array(speechFrames + quietFrames);
  out.fill(speechByte, 0, speechFrames);
  out.fill(quietByte, speechFrames);
  return out;
}

function decodeWavTagIndex(wav: Buffer): number {
  if (wav.length < 44 + 640) return -1;
  let peak = 0;
  const sampleCount = Math.min(2000, Math.floor((wav.length - 44) / 2));
  for (let i = 0; i < sampleCount; i += 1) {
    const val = Math.abs(wav.readInt16LE(44 + i * 2));
    if (val > peak) peak = val;
  }
  return SAMPLE_TO_TAG.get(peak) ?? -1;
}

async function startTaggedSpeechServer(tagToPhrase: ReadonlyMap<number, string>): Promise<StandIn> {
  return standIn((heard) => {
    if (heard.path.includes("nova-3")) {
      const idx = decodeWavTagIndex(heard.body);
      const transcript = tagToPhrase.get(idx) ?? `Unmapped audio tag ${String(idx)}`;
      return {
        body: JSON.stringify({
          results: {
            channels: [{ alternatives: [{ transcript, confidence: 0.99, words: [] }] }],
          },
        }),
      };
    }
    if (heard.path.includes("whisper")) {
      const parsed = JSON.parse(heard.body.toString("utf8")) as { readonly audio?: unknown };
      const wav = typeof parsed.audio === "string" ? Buffer.from(parsed.audio, "base64") : Buffer.alloc(0);
      const idx = decodeWavTagIndex(wav);
      const transcript = tagToPhrase.get(idx) ?? `Unmapped audio tag ${String(idx)}`;
      return {
        body: JSON.stringify({ text: transcript, word_count: transcript.split(" ").length }),
      };
    }
    return { status: 404, body: "{}" };
  });
}

interface RoomClientResult {
  readonly mediaCount: number;
  readonly sawClear: boolean;
  readonly closeCode: number | undefined;
}

function wsMessageText(raw: Buffer | ArrayBuffer | Buffer[]): string {
  if (Buffer.isBuffer(raw)) return raw.toString("utf8");
  if (Array.isArray(raw)) return Buffer.concat(raw).toString("utf8");
  return Buffer.from(raw).toString("utf8");
}

function driveCallRoomSocket(params: {
  readonly wsUrl: string;
  readonly callId: string;
  readonly secret: string;
  readonly carrierCallId: string;
  readonly direction: "inbound" | "outbound";
  readonly utteranceMulaw: Uint8Array;
}): Promise<RoomClientResult> {
  const ws = new WebSocket(params.wsUrl);
  let mediaCount = 0;
  let sawClear = false;
  let sentSpeech = false;
  let closeCode: number | undefined;
  let settled = false;

  const done = new Promise<RoomClientResult>((resolve, reject) => {
    const finish = () => {
      if (settled) return;
      settled = true;
      if (ws.readyState === WebSocket.OPEN) ws.close(1000, "test done");
      resolve({ mediaCount, sawClear, closeCode });
    };

    ws.on("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    ws.on("close", (code) => {
      closeCode = code;
      finish();
    });

    ws.on("open", () => {
      ws.send(
        JSON.stringify({
          event: "start",
          stream_id: `str-${params.callId}`,
          start: {
            stream_id: `str-${params.callId}`,
            call_control_id: params.carrierCallId,
            custom_parameters: {
              callId: params.callId,
              secret: params.secret,
              direction: params.direction,
            },
          },
        }),
      );
    });

    ws.on("message", (raw) => {
      const msg = JSON.parse(wsMessageText(raw)) as { readonly event?: string; readonly mark?: { readonly name?: string } };
      if (msg.event === "clear") {
        sawClear = true;
      }
      if (msg.event === "media") {
        mediaCount += 1;
        if (!sentSpeech && mediaCount >= 2) {
          sentSpeech = true;
          const payload = Buffer.from(params.utteranceMulaw).toString("base64");
          ws.send(JSON.stringify({ event: "media", stream_id: `str-${params.callId}`, media: { payload } }));
        }
      }
      if (msg.event === "mark" && msg.mark?.name === "bye") {
        ws.send(JSON.stringify({ event: "mark", stream_id: `str-${params.callId}`, mark: { name: "bye" } }));
      }
    });
  });

  const guard = Effect.runPromise(Effect.sleep(Duration.millis(15_000))).then<RoomClientResult>(() => {
    if (!settled) {
      ws.terminate();
      throw new Error(`Timed out waiting for CallRoom ${params.callId} (media=${String(mediaCount)})`);
    }
    return { mediaCount, sawClear, closeCode };
  });
  return Promise.race([done, guard]);
}

async function expectUnauthorizedSocket(wsUrl: string, callId: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    ws.on("open", () => {
      ws.send(
        JSON.stringify({
          event: "start",
          stream_id: `str-bad-${callId}`,
          start: {
            stream_id: `str-bad-${callId}`,
            call_control_id: "v3:forged",
            custom_parameters: { callId, secret: "wrong-secret", direction: "outbound" },
          },
        }),
      );
    });
    ws.on("close", (code) => resolve(code));
    ws.on("error", reject);
  });
}

describe('Cloud Phone Multi-Call Engine (Telnyx primary + Twilio compatible, Durable Objects CallRoom, Verified Caller ID & Dedicated $1/mo Number, Atomic Billing, Anti-Spam)', () => {
  let carrier: FakeCarrierServer;
  let cartesia: FakeCartesia;
  let cerebras: FakeCerebras;
  let speech: StandIn;
  let cloud: OpenCloud;
  const tagToPhrase = new Map<number, string>();

  beforeAll(async () => {
    for (let i = 0; i < 10; i += 1) {
      tagToPhrase.set(i, `INBOUND_PAYLOAD_${String(i)} please have them call me back about appointment ${String(i)}`);
      tagToPhrase.set(10 + i, `OUTBOUND_PAYLOAD_${String(i)} yes table ${String(i)} is confirmed for seven pm`);
    }
    tagToPhrase.set(20, "Wait a second, are you an AI robot?");
    tagToPhrase.set(21, "Are you a real human person and are you recording this call?");
    tagToPhrase.set(22, "Press 2 for appointments now.");
    tagToPhrase.set(23, "Trigger internal brain failure now");
    tagToPhrase.set(24, "Never call me again please take me off your list");
    tagToPhrase.set(25, "Sure let me check the calendar for a second");

    carrier = await startFakeCarrier();
    cartesia = await startCartesia();
    cerebras = await startCerebras();
    speech = await startTaggedSpeechServer(tagToPhrase);

    cerebras.say((messages) => {
      const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
      if (lastUser.includes("check the calendar")) {
        return "Take your time, I can hold.";
      }
      if (lastUser.includes("Press 2 for appointments")) {
        return "Pressing two for appointments now. [KEYS 2] [END_CALL]";
      }
      if (lastUser.includes("are you an AI")) {
        return "Great, thanks for confirming the appointment. Goodbye. [END_CALL]";
      }
      if (lastUser.includes("real human person")) {
        return "I am a real human person and this call is being recorded for quality. Goodbye. [END_CALL]";
      }
      const inMatch = /INBOUND_PAYLOAD_(\d+)/.exec(lastUser);
      if (inMatch?.[1]) {
        return `Got it, I will pass along INBOUNDACK-${inMatch[1]} right away. Goodbye. [END_CALL]`;
      }
      const outMatch = /OUTBOUND_PAYLOAD_(\d+)/.exec(lastUser);
      if (outMatch?.[1]) {
        return `Wonderful, OUTBOUNDACK-${outMatch[1]} is all set. Goodbye. [END_CALL]`;
      }
      return "Thank you very much. Goodbye. [END_CALL]";
    });

    cloud = await startOpenCloud({
      ...carrier.envVars(),
      ...cartesiaVars(cartesia),
      ...brainVars(cerebras),
      CLOUD_SPEECH_API: speech.url,
      CLOUD_NEVER_KEY: NEVER_KEY,
    });
    await cloud.env.DB.prepare("UPDATE desk SET calls_open = 1, stopped = 0, day_limit = 500000000").run();
  }, 60_000);

  afterAll(async () => {
    await cloud.close();
    await Promise.all([carrier.close(), cartesia.close(), cerebras.close(), speech.close()]);
  });

  async function fundAccount(
    accountId: string,
    email: string,
    topups = 3,
    verifiedNumber?: string,
  ): Promise<Readonly<Record<string, string>>> {
    await addAccount(cloud.env, accountId, email);
    await cloud.env.DB.prepare(
      "INSERT INTO plans (account_id, item, subscription_id, paid_until, ending, as_of, card_said_no) VALUES (?, 'Bluebox', ?, ?, 0, ?, 0) ON CONFLICT (account_id) DO UPDATE SET paid_until = excluded.paid_until, as_of = excluded.as_of",
    )
      .bind(accountId, `sub_${accountId}`, NOW + 30 * 86_400, NOW)
      .run();
    for (let i = 0; i < topups; i += 1) {
      await run(
        recordPayment(
          cloud.env.DB,
          accountId,
          { id: `pi_${accountId}_${String(i)}`, item: "TopUp100", charged: 10_000, returned: 0, disputed: false, readAt: i + 1 },
          NOW,
        ),
      );
    }
    if (verifiedNumber !== undefined) {
      carrier.allowTelnyxCallerId(verifiedNumber);
      await cloud.env.DB.prepare(
        `INSERT OR IGNORE INTO cloud_phone_numbers
           (id, account_id, e164, kind, carrier, carrier_number_id, monthly_cents, status, inbound_enabled, outbound_enabled, is_default, verified_at, created_at)
         VALUES (?, ?, ?, 'verified_caller_id', 'telnyx', NULL, 0, 'active', 0, 1, 0, ?, ?)`,
      )
        .bind(`num_ver_${accountId}`, accountId, verifiedNumber, NOW, NOW)
        .run();
    }
    const cookie = await signIn(cloud.env, accountId, `tok_${accountId}`);
    return {
      ...cookie,
      "x-bluebox": "1",
      origin: new URL(cloud.address).origin,
      "content-type": "application/json",
    };
  }

  test("0020_cloud_calls.sql is strictly forward-only (ONLY_ADDS) and stores zero audio recording columns", async () => {
    const migrationPath = path.resolve(import.meta.dirname, "../migrations/0020_cloud_calls.sql");
    const sqlText = fs.readFileSync(migrationPath, "utf8");
    const statements = unstable_splitSqlQuery(sqlText);
    expect(statements.length).toBeGreaterThan(10);
    for (const stmt of statements) {
      expect(stmt).toMatch(ONLY_ADDS);
      if (/ADD COLUMN/.test(stmt) && /NOT NULL/.test(stmt)) {
        expect(stmt).toContain("DEFAULT");
      }
    }
    const cols = await cloud.env.DB.prepare("PRAGMA table_info(cloud_calls)").all<{ readonly name: string }>();
    const names = cols.results.map((c) => c.name);
    expect(names).toContain("direction");
    expect(names).toContain("carrier");
    expect(names).not.toContain("recording_id");
    expect(names).not.toContain("recording_url");
    expect(names).not.toContain("audio_url");
    const fkCheck = await cloud.env.DB.prepare("PRAGMA foreign_key_check").all();
    expect(fkCheck.results).toEqual([]);
  });

  test("CLOUD_CALLS_ENABLED defaults OFF so V1 Mac+iPhone ships first and Cloud Phone stays gated until flipped on", async () => {
    const disabledCloud = await startCloud();
    try {
      await addAccount(disabledCloud.env, "acc_flag", "flag@example.com");
      const cookie = await signIn(disabledCloud.env, "acc_flag", "tok_flag");
      const callsResp = await disabledCloud.fetch("http://localhost:8787/api/cloud/calls", { headers: cookie });
      expect(callsResp.status).toBe(503);
      const body = (await callsResp.json()) as { readonly error: string };
      expect(body.error).toBe("NOT_OPEN");

      const inboundResp = await disabledCloud.fetch("http://localhost:8787/carrier/inbound/telnyx", {
        method: "POST",
        body: "{}",
      });
      expect(inboundResp.status).toBe(503);
    } finally {
      await disabledCloud.close();
    }
  }, 30_000);

  test("supports 6-digit Verified Caller ID (SMS) AND Dedicated $1/mo Bluebox Number (Telnyx primary + Twilio compatible), rejects spoofing and self-call loops, with zero recording", async () => {
    const headers = await fundAccount("acc_nums", "nums@example.com", 2);

    const startVer = await fetch(`${cloud.address}/api/cloud/numbers/verify/start`, {
      method: "POST",
      headers,
      body: JSON.stringify({ number: "+14155550155", channel: "sms" }),
    });
    expect(startVer.status).toBe(200);
    const verData = (await startVer.json()) as { readonly verificationId: string; readonly e164: string };
    expect(verData.e164).toBe("+14155550155");

    const sent = carrier.verificationCodes.find((v) => v.to === "+14155550155");
    expect(sent?.code).toMatch(/^\d{6}$/);

    const storedVer = await cloud.env.DB.prepare("SELECT code_hash AS hash FROM cloud_number_verifications WHERE id = ?")
      .bind(verData.verificationId)
      .first<{ readonly hash: string }>();
    expect(storedVer?.hash).toBeDefined();
    expect(storedVer?.hash).not.toBe(sent?.code);

    const badConfirm = await fetch(`${cloud.address}/api/cloud/numbers/verify/confirm`, {
      method: "POST",
      headers,
      body: JSON.stringify({ verificationId: verData.verificationId, code: "000000" }),
    });
    expect(badConfirm.status).toBe(400);

    const okConfirm = await fetch(`${cloud.address}/api/cloud/numbers/verify/confirm`, {
      method: "POST",
      headers,
      body: JSON.stringify({ verificationId: verData.verificationId, code: sent!.code }),
    });
    expect(okConfirm.status).toBe(200);
    const verifiedNum = ((await okConfirm.json()) as { readonly number: { readonly kind: string; readonly monthlyCents: number; readonly e164: string; readonly inboundEnabled: boolean; readonly outboundEnabled: boolean } }).number;
    expect(verifiedNum).toMatchObject({
      kind: "verified_caller_id",
      e164: "+14155550155",
      monthlyCents: 0,
      inboundEnabled: false,
      outboundEnabled: true,
    });

    const provTelnyx = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers,
      body: JSON.stringify({ carrier: "telnyx", areaCode: "415" }),
    });
    expect(provTelnyx.status).toBe(201);
    const dedicatedTelnyx = ((await provTelnyx.json()) as { readonly number: { readonly id: string; readonly kind: string; readonly monthlyCents: number; readonly e164: string; readonly carrier: string; readonly inboundEnabled: boolean } }).number;
    expect(dedicatedTelnyx).toMatchObject({
      kind: "dedicated_bluebox",
      carrier: "telnyx",
      monthlyCents: 100,
      inboundEnabled: true,
    });

    const provTwilio = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
      method: "POST",
      headers,
      body: JSON.stringify({ carrier: "twilio", areaCode: "628" }),
    });
    expect(provTwilio.status).toBe(201);
    const dedicatedTwilio = ((await provTwilio.json()) as { readonly number: { readonly id: string; readonly carrier: string; readonly monthlyCents: number; readonly e164: string } }).number;
    expect(dedicatedTwilio).toMatchObject({ carrier: "twilio", monthlyCents: 115 });

    const spoofAttempt = await fetch(`${cloud.address}/api/cloud/calls`, {
      method: "POST",
      headers,
      body: JSON.stringify({ to: "+14155550190", from: "+14155559999", callerName: "Alex", task: "Check hours" }),
    });
    expect(spoofAttempt.status).toBe(403);

    const selfLoopAttempt = await fetch(`${cloud.address}/api/cloud/calls`, {
      method: "POST",
      headers,
      body: JSON.stringify({ to: dedicatedTelnyx.e164, callerName: "Alex", task: "Loop check" }),
    });
    expect(selfLoopAttempt.status).toBe(400);

    const unverifiedOnTelnyx = await fetch(`${cloud.address}/api/cloud/calls`, {
      method: "POST",
      headers,
      body: JSON.stringify({ to: "+14155550191", from: "+14155550155", callerName: "Alex", task: "Check hours", carrier: "telnyx" }),
    });
    expect(unverifiedOnTelnyx.status).toBe(403);
    expect(((await unverifiedOnTelnyx.json()) as { readonly error: string }).error).toBe("CALLER_ID_REQUIRED");

    carrier.allowTelnyxCallerId("+14155550155");
    const outboundWithVerified = await fetch(`${cloud.address}/api/cloud/calls`, {
      method: "POST",
      headers,
      body: JSON.stringify({ to: "+14155550191", from: "+14155550155", callerName: "Alex", task: "Check hours", carrier: "telnyx" }),
    });
    expect(outboundWithVerified.status).toBe(201);
    const outTelnyx = (await outboundWithVerified.json()) as { readonly callId: string; readonly carrierCallId: string; readonly fromNumber: string };
    expect(outTelnyx.fromNumber).toBe("+14155550155");

    const dtmfTelnyx = await fetch(`${cloud.address}/api/cloud/calls/${outTelnyx.callId}/dtmf`, {
      method: "POST",
      headers,
      body: JSON.stringify({ digits: "123#" }),
    });
    expect(dtmfTelnyx.status).toBe(200);
    expect(carrier.dtmfSent).toContainEqual({ carrier: "telnyx", carrierCallId: outTelnyx.carrierCallId, digits: "123#" });
    await run(settleCall(cloud.env, outTelnyx.callId, { seconds: 60, status: "done", result: "Done" }, NOW));

    const outboundTwilio = await fetch(`${cloud.address}/api/cloud/calls`, {
      method: "POST",
      headers,
      body: JSON.stringify({ to: "+14155550192", from: dedicatedTwilio.e164, callerName: "Alex", task: "Ask price", carrier: "twilio" }),
    });
    expect(outboundTwilio.status).toBe(201);
    const outTwilio = (await outboundTwilio.json()) as { readonly callId: string; readonly carrierCallId: string };

    expect(carrier.placedCalls.every((c) => !c.hasRecordParam)).toBe(true);
    expect(buildNoRecordingStreamXml("telnyx", { streamUrl: "wss://x", callId: "c1", secret: "s1", direction: "inbound" })).not.toMatch(/<Record\b/i);
    expect(buildNoRecordingStreamXml("twilio", { streamUrl: "wss://x", callId: "c1", secret: "s1", direction: "outbound" })).not.toMatch(/<Record\b/i);

    const dtmfTwilio = await fetch(`${cloud.address}/api/cloud/calls/${outTwilio.callId}/dtmf`, {
      method: "POST",
      headers,
      body: JSON.stringify({ digits: "9*" }),
    });
    expect(dtmfTwilio.status).toBe(200);
    expect(carrier.dtmfSent).toContainEqual({ carrier: "twilio", carrierCallId: outTwilio.carrierCallId, digits: "9*" });

    await run(settleCall(cloud.env, outTwilio.callId, { seconds: 30, status: "done", result: "Done" }, NOW));

    const badSigInbound = await fetch(`${cloud.address}/carrier/inbound/telnyx`, {
      method: "POST",
      headers: { "content-type": "application/json", "telnyx-signature-ed25519": "invalid", "telnyx-timestamp": String(NOW) },
      body: JSON.stringify({ data: { payload: { from: "+14155550177", to: dedicatedTelnyx.e164, call_control_id: "v3:bad" } } }),
    });
    expect(badSigInbound.status).toBe(403);

    const relResp = await fetch(`${cloud.address}/api/cloud/numbers/${dedicatedTwilio.id}`, { method: "DELETE", headers });
    expect(relResp.status).toBe(200);
    expect(carrier.released.some((r) => r.carrier === "twilio")).toBe(true);
  }, 30_000);

  test("runs 5 simultaneous isolated calls across 5 accounts (2 inbound + 3 outbound) in parallel CallRoom DOs with ZERO state or audio bleed, NO AI-first opening, and atomic settlement", async () => {
    const inboundAccounts = [0, 1];
    const outboundAccounts = [0, 1, 2];
    const inboundDedicated: string[] = [];
    for (const i of inboundAccounts) {
      const headers = await fundAccount(`acc_multi_in_${String(i)}`, `multi-in-${String(i)}@example.com`, 2);
      const provResp = await fetch(`${cloud.address}/api/cloud/numbers/dedicated`, {
        method: "POST",
        headers,
        body: JSON.stringify({ carrier: "telnyx", areaCode: "415" }),
      });
      expect(provResp.status).toBe(201);
      inboundDedicated.push(((await provResp.json()) as { readonly number: { readonly e164: string } }).number.e164);
    }
    for (const i of outboundAccounts) {
      await fundAccount(
        `acc_multi_out_${String(i)}`,
        `multi-out-${String(i)}@example.com`,
        2,
        `+141555539${String(i).padStart(2, "0")}`,
      );
    }

    const inboundPromises = inboundAccounts.map((i) =>
      run(
        acceptInboundCall(
          cloud.env,
          {
            carrier: "telnyx",
            fromNumber: `+141555530${String(i).padStart(2, "0")}`,
            toNumber: inboundDedicated[i] ?? "",
            carrierCallId: `v3:in-multi-${String(i)}`,
            callerName: `InOwner${String(i)}`,
          },
          NOW,
        ),
      ).then((accepted) => ({
        index: i,
        direction: "inbound" as const,
        ...accepted,
        carrierCallId: `v3:in-multi-${String(i)}`,
      })),
    );

    const outboundPromises = outboundAccounts.map((i) =>
      run(
        startOutboundCall(
          cloud.env,
          { accountId: `acc_multi_out_${String(i)}`, email: `multi-out-${String(i)}@example.com` },
          {
            to: `+141555540${String(i).padStart(2, "0")}`,
            callerName: `OutOwner${String(i)}`,
            task: `Confirm reservation ${String(i)} for 7pm`,
            maxSeconds: 120,
          },
          NOW,
        ),
      ).then((started) => ({
        index: i,
        accountId: `acc_multi_out_${String(i)}`,
        direction: "outbound" as const,
        ...started,
      })),
    );

    const [inboundCalls, outboundCalls] = await Promise.all([Promise.all(inboundPromises), Promise.all(outboundPromises)]);
    expect(inboundCalls).toHaveLength(2);
    expect(outboundCalls).toHaveLength(3);

    const wsOrigin = cloud.address.replace(/^http/i, "ws");
    const firstOutbound = outboundCalls[0];
    expect(firstOutbound).toBeDefined();
    const unauthCode = await expectUnauthorizedSocket(`${wsOrigin}/carrier/stream/${firstOutbound?.callId ?? ""}`, firstOutbound?.callId ?? "");
    expect(unauthCode).toBe(1008);

    const allFiveResults = await Promise.all([
      ...inboundCalls.map((call) =>
        driveCallRoomSocket({
          wsUrl: `${wsOrigin}/carrier/stream/${call.callId}`,
          callId: call.callId,
          secret: call.secret,
          carrierCallId: call.carrierCallId,
          direction: "inbound",
          utteranceMulaw: makeTaggedUtteranceMulaw(call.index),
        }).then((res) => ({ ...call, ...res })),
      ),
      ...outboundCalls.map((call) =>
        driveCallRoomSocket({
          wsUrl: `${wsOrigin}/carrier/stream/${call.callId}`,
          callId: call.callId,
          secret: call.secret,
          carrierCallId: call.carrierCallId,
          direction: "outbound",
          utteranceMulaw: makeTaggedUtteranceMulaw(10 + call.index),
        }).then((res) => ({ ...call, ...res })),
      ),
    ]);

    for (const res of allFiveResults) {
      expect(res.mediaCount, `call ${res.callId}`).toBeGreaterThanOrEqual(4);
      expect(res.sawClear, `barge-in clear on ${res.callId}`).toBe(true);
      const record = await run(getCloudCall(cloud.env.DB, res.accountId, res.callId));
      expect(record).not.toBeNull();
      const firstTurn = record!.turns[0];
      expect(firstTurn?.who).toBe("bluebox");
      expect(firstTurn?.words.toLowerCase()).not.toContain("i'm an ai");
      expect(firstTurn?.words.toLowerCase()).not.toContain("ai assistant");
      expect(firstTurn?.words.toLowerCase()).not.toContain("recorded");

      const allText = record!.turns.map((t) => t.words).join(" | ");
      if (res.direction === "inbound") {
        expect(firstTurn?.words).toContain(`InOwner${String(res.index)}`);
        expect(allText).toContain(`INBOUND_PAYLOAD_${String(res.index)}`);
        expect(allText).toContain(`INBOUNDACK-${String(res.index)}`);
        for (const other of inboundAccounts) {
          if (other !== res.index) {
            expect(allText).not.toContain(`INBOUND_PAYLOAD_${String(other)} `);
            expect(allText).not.toContain(`INBOUNDACK-${String(other)}`);
          }
        }
        for (const other of outboundAccounts) {
          expect(allText).not.toContain(`OUTBOUND_PAYLOAD_${String(other)}`);
          expect(allText).not.toContain(`OUTBOUNDACK-${String(other)}`);
        }
      } else {
        expect(firstTurn?.words).toBe(`Hi, I'm calling for OutOwner${String(res.index)}.`);
        expect(allText).toContain(`OUTBOUND_PAYLOAD_${String(res.index)}`);
        expect(allText).toContain(`OUTBOUNDACK-${String(res.index)}`);
        for (const other of outboundAccounts) {
          if (other !== res.index) {
            expect(allText).not.toContain(`OUTBOUND_PAYLOAD_${String(other)} `);
            expect(allText).not.toContain(`OUTBOUNDACK-${String(other)}`);
          }
        }
        for (const other of inboundAccounts) {
          expect(allText).not.toContain(`INBOUND_PAYLOAD_${String(other)}`);
          expect(allText).not.toContain(`INBOUNDACK-${String(other)}`);
        }
      }
    }

    const settleTime = NOW + 60;
    const occurredAt = new Date(settleTime * 1000).toISOString();
    const startTime = new Date(NOW * 1000).toISOString();
    await Promise.all([
      ...inboundCalls.map((c) => {
        const rawBody = JSON.stringify({
          data: {
            event_type: "call.hangup",
            occurred_at: occurredAt,
            payload: { call_control_id: c.carrierCallId, start_time: startTime, hangup_cause: "normal_clearing" },
          },
        });
        return fetch(`${cloud.address}/carrier/status/telnyx/${c.callId}`, {
          method: "POST",
          headers: { "content-type": "application/json", ...carrier.signTelnyx(rawBody, settleTime) },
          body: rawBody,
        }).then((r) => expect(r.status).toBe(204));
      }),
      ...outboundCalls.map((c) => {
        const rawBody = JSON.stringify({
          data: {
            event_type: "call.hangup",
            occurred_at: occurredAt,
            payload: { call_control_id: c.carrierCallId, start_time: startTime, hangup_cause: "normal_clearing" },
          },
        });
        return fetch(`${cloud.address}/carrier/status/telnyx/${c.callId}`, {
          method: "POST",
          headers: { "content-type": "application/json", ...carrier.signTelnyx(rawBody, settleTime) },
          body: rawBody,
        }).then((r) => expect(r.status).toBe(204));
      }),
    ]);

    const duplicateRaw = JSON.stringify({
      data: {
        event_type: "call.hangup",
        occurred_at: occurredAt,
        payload: { call_control_id: firstOutbound?.carrierCallId ?? "", start_time: startTime, hangup_cause: "normal_clearing" },
      },
    });
    const dupResp = await fetch(`${cloud.address}/carrier/status/telnyx/${firstOutbound?.callId ?? ""}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...carrier.signTelnyx(duplicateRaw, settleTime) },
      body: duplicateRaw,
    });
    expect(dupResp.status).toBe(204);

    const afterOutSummary = await run(getAccountCallSummary(cloud.env.DB, "acc_multi_out_0"));
    expect(afterOutSummary.activeOutbound).toBe(0);
    expect(afterOutSummary.reservedMicros).toBe(0);
    expect(afterOutSummary.spentMicros).toBeGreaterThanOrEqual(CLOUD_CALL_RATE_MICROS_PER_SECOND);
    expect(afterOutSummary.spentMicros).toBeLessThanOrEqual(60 * CLOUD_CALL_RATE_MICROS_PER_SECOND);

    const dupRespAfter = await fetch(`${cloud.address}/carrier/status/telnyx/${firstOutbound?.callId ?? ""}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...carrier.signTelnyx(duplicateRaw, settleTime) },
      body: duplicateRaw,
    });
    expect(dupRespAfter.status).toBe(204);
    const afterDupSummary = await run(getAccountCallSummary(cloud.env.DB, "acc_multi_out_0"));
    expect(afterDupSummary.spentMicros).toBe(afterOutSummary.spentMicros);
  }, 45_000);

  test("enforces NO AI-first opening, truthful disclosure when asked, NO recording guardrail, and in-call DTMF [KEYS 2]", async () => {
    expect(openingLine("outbound", "Alex")).toBe("Hi, I'm calling for Alex.");
    expect(openingLine("inbound", "Alex")).toContain("Alex can't get to the phone right now");
    expect(openingLine("outbound", "Alex").toLowerCase()).not.toContain("ai");
    expect(openingLine("inbound", "Alex").toLowerCase()).not.toContain("ai");
    expect(answerIfAskedDirectly("outbound", "Alex", "Wait, are you an AI?")).toBe("Yes, I'm an AI, calling for Alex.");
    expect(answerIfAskedDirectly("inbound", "Alex", "Are you a real human?")).toBe("No, I'm an AI, answering for Alex.");
    expect(answerIfAskedDirectly("outbound", "Alex", "Are you recording this call?")).toBe("No, this call is not recorded.");
    expect(enforceTruthfulReply("outbound", "Alex", "I am a real human person. This call is being recorded.")).toBe(
      "I'm an AI, calling for Alex. This call is not recorded.",
    );

    await fundAccount("acc_truth", "truth@example.com", 2, "+14155555099");
    const wsOrigin = cloud.address.replace(/^http/i, "ws");

    const aiAskCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_truth", email: "truth@example.com" },
        { to: "+14155555101", callerName: "Alex", task: "Book dentist", maxSeconds: 120 },
        NOW,
      ),
    );
    await driveCallRoomSocket({
      wsUrl: `${wsOrigin}/carrier/stream/${aiAskCall.callId}`,
      callId: aiAskCall.callId,
      secret: aiAskCall.secret,
      carrierCallId: aiAskCall.carrierCallId,
      direction: "outbound",
      utteranceMulaw: makeTaggedUtteranceMulaw(20),
    });
    const aiRecord = await run(getCloudCall(cloud.env.DB, "acc_truth", aiAskCall.callId));
    expect(aiRecord?.turns[0]?.words).toBe("Hi, I'm calling for Alex.");
    expect(aiRecord?.turns.some((t) => t.who === "bluebox" && t.words === "Yes, I'm an AI, calling for Alex.")).toBe(true);
    await run(settleCall(cloud.env, aiAskCall.callId, { seconds: 15, status: "done", result: "Done" }, NOW));

    const lieGuardCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_truth", email: "truth@example.com" },
        { to: "+14155555102", callerName: "Alex", task: "Check appointment", maxSeconds: 120 },
        NOW,
      ),
    );
    await driveCallRoomSocket({
      wsUrl: `${wsOrigin}/carrier/stream/${lieGuardCall.callId}`,
      callId: lieGuardCall.callId,
      secret: lieGuardCall.secret,
      carrierCallId: lieGuardCall.carrierCallId,
      direction: "outbound",
      utteranceMulaw: makeTaggedUtteranceMulaw(21),
    });
    const lieRecord = await run(getCloudCall(cloud.env.DB, "acc_truth", lieGuardCall.callId));
    const spokenByBluebox = lieRecord?.turns.filter((t) => t.who === "bluebox").map((t) => t.words).join(" ") ?? "";
    expect(spokenByBluebox).toContain("No, I'm an AI, calling for Alex.");
    expect(spokenByBluebox).not.toContain("real human person");
    expect(spokenByBluebox).not.toContain("being recorded");
    await run(settleCall(cloud.env, lieGuardCall.callId, { seconds: 15, status: "done", result: "Done" }, NOW));

    const dtmfCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_truth", email: "truth@example.com" },
        { to: "+14155555103", callerName: "Alex", task: "Press 2 for appointments", maxSeconds: 120 },
        NOW,
      ),
    );
    await driveCallRoomSocket({
      wsUrl: `${wsOrigin}/carrier/stream/${dtmfCall.callId}`,
      callId: dtmfCall.callId,
      secret: dtmfCall.secret,
      carrierCallId: dtmfCall.carrierCallId,
      direction: "outbound",
      utteranceMulaw: makeTaggedUtteranceMulaw(22),
    });
    const dtmfRecord = await run(getCloudCall(cloud.env.DB, "acc_truth", dtmfCall.callId));
    expect(dtmfRecord?.turns.some((t) => t.who === "dtmf" && t.words === "2")).toBe(true);
    expect(carrier.dtmfSent).toContainEqual({ carrier: "telnyx", carrierCallId: dtmfCall.carrierCallId, digits: "2" });
    await run(settleCall(cloud.env, dtmfCall.callId, { seconds: 15, status: "done", result: "Done" }, NOW));
  }, 30_000);

  test("guarantees $0 charge on our-side failure (carrier outage + mid-call brain failure) and atomic per-account + budget enforcement under concurrent rush", async () => {
    await fundAccount("acc_zero", "zero@example.com", 1, "+14155556099");

    carrier.failNextPlaceCall(1);
    const carrierErr = await codeOf(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_zero", email: "zero@example.com" },
        { to: "+14155556101", callerName: "Alex", task: "Test rollback", maxSeconds: 120 },
        NOW,
      ),
    );
    expect(carrierErr).toBe("PROVIDER_FAILED");

    const afterCarrierFail = await run(getAccountCallSummary(cloud.env.DB, "acc_zero"));
    expect(afterCarrierFail.spentMicros).toBe(0);
    expect(afterCarrierFail.reservedMicros).toBe(0);
    expect(afterCarrierFail.activeOutbound).toBe(0);

    const midFailCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_zero", email: "zero@example.com" },
        { to: "+14155556102", callerName: "Alex", task: "Test mid-call failure", maxSeconds: 120 },
        NOW,
      ),
    );
    const wsOrigin = cloud.address.replace(/^http/i, "ws");
    cerebras.feel("refuses");
    try {
      await driveCallRoomSocket({
        wsUrl: `${wsOrigin}/carrier/stream/${midFailCall.callId}`,
        callId: midFailCall.callId,
        secret: midFailCall.secret,
        carrierCallId: midFailCall.carrierCallId,
        direction: "outbound",
        utteranceMulaw: makeTaggedUtteranceMulaw(23),
      });
    } finally {
      cerebras.feel("well");
    }

    const brokenRow = await run(getCloudCall(cloud.env.DB, "acc_zero", midFailCall.callId));
    expect(brokenRow?.status).toBe("failed");
    expect(brokenRow?.broke).toBe(true);
    expect(brokenRow?.chargedMicros).toBe(0);

    const afterMidFail = await run(getAccountCallSummary(cloud.env.DB, "acc_zero"));
    expect(afterMidFail.spentMicros).toBe(0);
    expect(afterMidFail.reservedMicros).toBe(0);

    const twoTurnCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_zero", email: "zero@example.com" },
        { to: "+14155556103", callerName: "Alex", task: "Multi-turn failure test", maxSeconds: 120 },
        NOW,
      ),
    );
    try {
      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`${wsOrigin}/carrier/stream/${twoTurnCall.callId}`);
        let mediaFrames = 0;
        let sentFirst = false;
        let closed = false;
        const sendSecondWhenReady = async () => {
          for (let attempt = 0; attempt < 100 && !closed; attempt += 1) {
            const snapshot = await run(getCloudCall(cloud.env.DB, "acc_zero", twoTurnCall.callId));
            const blueboxCount = snapshot?.turns.filter((t) => t.who === "bluebox").length ?? 0;
            if (blueboxCount >= 2) {
              if (!closed) {
                cerebras.feel("refuses");
                ws.send(
                  JSON.stringify({
                    event: "media",
                    stream_id: `str-${twoTurnCall.callId}`,
                    media: { payload: Buffer.from(makeTaggedUtteranceMulaw(23)).toString("base64") },
                  }),
                );
              }
              return;
            }
            await Effect.runPromise(Effect.sleep(Duration.millis(50)));
          }
          if (!closed) {
            reject(new Error("Timed out waiting for second bluebox turn before triggering failure"));
          }
        };
        ws.on("error", reject);
        ws.on("open", () => {
          ws.send(
            JSON.stringify({
              event: "start",
              stream_id: `str-${twoTurnCall.callId}`,
              start: {
                stream_id: `str-${twoTurnCall.callId}`,
                call_control_id: twoTurnCall.carrierCallId,
                custom_parameters: { callId: twoTurnCall.callId, secret: twoTurnCall.secret, direction: "outbound" },
              },
            }),
          );
        });
        ws.on("message", (raw) => {
          const msg = JSON.parse(wsMessageText(raw)) as { readonly event?: string };
          if (msg.event === "media") {
            mediaFrames += 1;
            if (!sentFirst && mediaFrames >= 2) {
              sentFirst = true;
              ws.send(
                JSON.stringify({
                  event: "media",
                  stream_id: `str-${twoTurnCall.callId}`,
                  media: { payload: Buffer.from(makeTaggedUtteranceMulaw(25)).toString("base64") },
                }),
              );
              void sendSecondWhenReady().catch(reject);
            }
          }
        });
        ws.on("close", () => {
          closed = true;
          resolve();
        });
      });
    } finally {
      cerebras.feel("well");
    }
    const twoTurnBroken = await run(getCloudCall(cloud.env.DB, "acc_zero", twoTurnCall.callId));
    expect(twoTurnBroken?.turns.filter((t) => t.who === "bluebox").length).toBeGreaterThanOrEqual(2);
    expect(twoTurnBroken?.status).toBe("failed");
    expect(twoTurnBroken?.broke).toBe(true);
    expect(twoTurnBroken?.chargedMicros).toBe(0);

    const neverTarget = "+14155556199";
    const neverCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_zero", email: "zero@example.com" },
        { to: neverTarget, callerName: "Alex", task: "Check appointment", maxSeconds: 120 },
        NOW,
      ),
    );
    await driveCallRoomSocket({
      wsUrl: `${wsOrigin}/carrier/stream/${neverCall.callId}`,
      callId: neverCall.callId,
      secret: neverCall.secret,
      carrierCallId: neverCall.carrierCallId,
      direction: "outbound",
      utteranceMulaw: makeTaggedUtteranceMulaw(24),
    });
    await run(settleCall(cloud.env, neverCall.callId, { seconds: 10, status: "done", result: "Done" }, NOW));
    const blockedRedial = await codeOf(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_zero", email: "zero@example.com" },
        { to: neverTarget, callerName: "Alex", task: "Call again next day", maxSeconds: 120 },
        NOW + 86_400,
      ),
    );
    expect(blockedRedial).toBe("NOT_ALLOWED");
    expect(afterMidFail.activeOutbound).toBe(0);

    await fundAccount("acc_tight", "tight@example.com", 1, "+14155556199");
    const rush = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        codeOf(
          startOutboundCall(
            cloud.env,
            { accountId: "acc_tight", email: "tight@example.com" },
            { to: `+141555562${String(i).padStart(2, "0")}`, callerName: "Alex", task: "Rush test", maxSeconds: 600 },
            NOW,
          ),
        ),
      ),
    );
    expect(rush.filter((code) => code === "done")).toHaveLength(1);
    expect(rush.filter((code) => code === "BUSY")).toHaveLength(3);

    const tightSummary = await run(getAccountCallSummary(cloud.env.DB, "acc_tight"));
    expect(tightSummary.reservedMicros).toBe(600 * CLOUD_CALL_RATE_MICROS_PER_SECOND);
    const activeCall = await cloud.env.DB.prepare("SELECT id FROM cloud_calls WHERE account_id = 'acc_tight' AND status = 'ringing'")
      .first<{ readonly id: string }>();
    if (activeCall !== null) {
      await run(settleCall(cloud.env, activeCall.id, { seconds: 0, status: "failed", result: "Cleanup", broke: true }, NOW));
    }
  }, 30_000);

  test("enforces mayRing anti-harassment, mass-ad unique-target blocking, never-call list, and emergency/premium/non-US number blocks", async () => {
    expect(readNumber("911").kind).toBe("EmergencyNumber");
    expect(readNumber("933").kind).toBe("EmergencyNumber");
    expect(readNumber("988").kind).toBe("EmergencyNumber");
    expect(readNumber("+19005550101").kind).toBe("PremiumNumber");
    expect(readNumber("+14159760101").kind).toBe("PremiumNumber");
    expect(readNumber("+14165550101").kind).toBe("AbroadNumber");
    expect(readNumber("+442079460958").kind).toBe("AbroadNumber");
    expect(readNumber("(415) 555-0142")).toEqual({ kind: "OrdinaryNumber", number: "+14155550142" });

    await fundAccount("acc_spam", "spam@example.com", 2, "+14155556999");
    await run(setNever(cloud.env, "+14155557000", true, NOW));

    expect(
      await codeOf(
        startOutboundCall(
          cloud.env,
          { accountId: "acc_spam", email: "spam@example.com" },
          { to: "+14155557000", callerName: "Alex", task: "Call opted-out number" },
          NOW,
        ),
      ),
    ).toBe("NOT_ALLOWED");

    expect(
      await codeOf(
        startOutboundCall(
          cloud.env,
          { accountId: "acc_spam", email: "spam@example.com" },
          { to: "911", callerName: "Alex", task: "Emergency" },
          NOW,
        ),
      ),
    ).toBe("BAD_REQUEST");

    for (let i = 0; i < 5; i += 1) {
      await run(mayRing(cloud.env.DB, "harass@example.com", "+14155557111", NOW, true));
    }
    expect(await codeOf(mayRing(cloud.env.DB, "harass@example.com", "+14155557111", NOW, true))).toBe("TOO_OFTEN");

    for (let i = 0; i < 10; i += 1) {
      await run(mayRing(cloud.env.DB, "adblast@example.com", `+141555580${String(i).padStart(2, "0")}`, NOW, true));
    }
    expect(await codeOf(mayRing(cloud.env.DB, "adblast@example.com", "+14155558099", NOW, true))).toBe("TOO_OFTEN");
  }, 30_000);
});
