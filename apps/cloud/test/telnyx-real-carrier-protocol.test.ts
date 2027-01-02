// spec/cloud/money.md, "Story: Pay first, then use"
import { Duration, Effect } from "effect";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import WebSocket from "ws";
import {
  CLOUD_CALL_RATE_MICROS_PER_SECOND,
  getAccountCallSummary,
  getCloudCall,
  startOutboundCall,
  tidyCloudCalls,
} from "../src/calls/book.vibe";
import { telnyxCarrier } from "../src/calls/carrier.vibe";
import {
  billAndReleaseDedicatedNumbers,
  listAccountNumbers,
  provisionDedicatedNumber,
  releaseAccountNumber,
  startCallerIdVerification,
} from "../src/calls/number.vibe";
import { readWallet, recordPayment } from "../src/money/wallet.vibe";
import { left } from "../gen/cloud__money.ts";
import { addAccount, codeOf, run } from "./cloud.ts";
import { startCartesia, cartesiaVars, type FakeCartesia } from "./fake-cartesia.ts";
import { startFakeCarrier, type FakeCarrierServer } from "./fake-carrier.ts";
import { brainVars, startCerebras, type FakeCerebras } from "./fake-cerebras.ts";
import { startOpenCloud, type OpenCloud } from "./home.ts";
import { standIn, type StandIn } from "./stand-in.ts";

const NOW = Math.floor(Date.now() / 1000);
const NEVER_KEY = "test-never-call-secret-key-32-bytes-minimum";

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
  Array.from({ length: 10 }, (_, idx) => [Math.abs(decodeMulawByteSample(mulawByteForTag(idx))), idx]),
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

function wsMessageText(raw: WebSocket.RawData): string {
  if (typeof raw === "string") return raw;
  if (Buffer.isBuffer(raw)) return raw.toString("utf8");
  if (Array.isArray(raw)) return Buffer.concat(raw).toString("utf8");
  return Buffer.from(raw).toString("utf8");
}

async function startTaggedSpeechServer(tagToPhrase: ReadonlyMap<number, string>): Promise<StandIn> {
  return standIn((heard) => {
    if (heard.path.includes("nova-3")) {
      const idx = decodeWavTagIndex(heard.body);
      const transcript = tagToPhrase.get(idx) ?? "";
      return {
        body: JSON.stringify({
          results: { channels: [{ alternatives: [{ transcript, confidence: 0.99, words: [] }] }] },
        }),
      };
    }
    if (heard.path.includes("whisper")) {
      const parsed = JSON.parse(heard.body.toString("utf8")) as { readonly audio?: unknown };
      const wav = typeof parsed.audio === "string" ? Buffer.from(parsed.audio, "base64") : Buffer.alloc(0);
      const idx = decodeWavTagIndex(wav);
      const transcript = tagToPhrase.get(idx) ?? "";
      return { body: JSON.stringify({ text: transcript, word_count: transcript.split(" ").length }) };
    }
    return { status: 404, body: "{}" };
  });
}

async function driveTelnyxClientStateSocket(params: {
  readonly wsUrl: string;
  readonly carrierCallId: string;
  readonly clientState: string;
  readonly utteranceMulaw: Uint8Array;
  readonly flatTopLevel?: boolean;
}): Promise<{ readonly mediaCount: number; readonly closeCode: number | undefined }> {
  const ws = new WebSocket(params.wsUrl);
  let mediaCount = 0;
  let sentSpeech = false;
  let closeCode: number | undefined;
  let settled = false;

  const done = new Promise<{ readonly mediaCount: number; readonly closeCode: number | undefined }>((resolve, reject) => {
    const finish = () => {
      if (settled) return;
      settled = true;
      if (ws.readyState === WebSocket.OPEN) ws.close(1000, "test done");
      resolve({ mediaCount, closeCode });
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
        JSON.stringify(
          params.flatTopLevel === true
            ? {
                event: "start",
                sequence_number: "1",
                stream_id: `str-tnx-${params.carrierCallId}`,
                call_control_id: params.carrierCallId,
                client_state: params.clientState,
              }
            : {
                event: "start",
                sequence_number: "1",
                stream_id: `str-tnx-${params.carrierCallId}`,
                start: {
                  call_control_id: params.carrierCallId,
                  client_state: params.clientState,
                  media_format: { encoding: "PCMU", sample_rate: 8000, channels: 1 },
                },
              },
        ),
      );
    });
    ws.on("message", (raw) => {
      const msg = JSON.parse(wsMessageText(raw)) as { readonly event?: string; readonly mark?: { readonly name?: string } };
      if (msg.event === "media") {
        mediaCount += 1;
        if (!sentSpeech && mediaCount >= 2) {
          sentSpeech = true;
          ws.send(
            JSON.stringify({
              event: "media",
              stream_id: `str-tnx-${params.carrierCallId}`,
              media: { payload: Buffer.from(params.utteranceMulaw).toString("base64"), track: "inbound" },
            }),
          );
        }
      }
      if (msg.event === "mark" && msg.mark?.name === "bye") {
        ws.send(JSON.stringify({ event: "mark", stream_id: `str-tnx-${params.carrierCallId}`, mark: { name: "bye" } }));
      }
    });
  });

  const guard = Effect.runPromise(Effect.sleep(Duration.millis(15_000))).then(() => {
    if (!settled) {
      ws.terminate();
      throw new Error(`Timed out waiting for Telnyx CallRoom ${params.wsUrl} (media=${String(mediaCount)})`);
    }
    return { mediaCount, closeCode };
  });
  return Promise.race([done, guard]);
}

async function expectClientStateCloseCode(wsUrl: string, clientState: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    ws.on("open", () => {
      ws.send(
        JSON.stringify({
          event: "start",
          stream_id: "str-bad",
          start: { call_control_id: "v3:forged", client_state: clientState },
        }),
      );
    });
    ws.on("close", (code) => resolve(code));
    ws.on("error", reject);
  });
}

describe("Real Telnyx Call Control & Twilio Area-Code Fallback Protocol", () => {
  let carrier: FakeCarrierServer;
  let cartesia: FakeCartesia;
  let cerebras: FakeCerebras;
  let speech: StandIn;
  let cloud: OpenCloud;

  beforeAll(async () => {
    const phrases = new Map<number, string>([
      [1, "Yes, the table for two at seven is confirmed."],
      [2, "Hi, please tell Sam that Jordan called about the invoice."],
    ]);
    carrier = await startFakeCarrier();
    cartesia = await startCartesia();
    cerebras = await startCerebras();
    speech = await startTaggedSpeechServer(phrases);

    cerebras.say((messages) => {
      const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
      if (lastUser.includes("Jordan")) {
        return "Got it, I will pass along Jordan's message about the invoice. Goodbye. [END_CALL]";
      }
      return "Thank you for confirming the table for seven. Goodbye. [END_CALL]";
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

  async function fundAccount(accountId: string, email: string): Promise<void> {
    await addAccount(cloud.env, accountId, email);
    await cloud.env.DB.prepare(
      "INSERT INTO plans (account_id, item, subscription_id, paid_until, ending, as_of, card_said_no) VALUES (?, 'Bluebox', ?, ?, 0, ?, 0) ON CONFLICT (account_id) DO UPDATE SET paid_until = excluded.paid_until, as_of = excluded.as_of",
    )
      .bind(accountId, `sub_${accountId}`, NOW + 30 * 86_400, NOW)
      .run();
    await run(
      recordPayment(
        cloud.env.DB,
        accountId,
        { id: `pi_${accountId}_0`, item: "TopUp100", charged: 10_000, returned: 0, disputed: false, readAt: 1 },
        NOW,
      ),
    );
  }

  test("authenticates Telnyx outbound WS via start.client_state (no custom_parameters) and settles immediately on clean WS close", async () => {
    await fundAccount("acc_tnx_ws", "tnx-ws@example.com");
    const did = await run(provisionDedicatedNumber(cloud.env, "acc_tnx_ws", { carrier: "telnyx", areaCode: "415" }, NOW));

    const started = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_tnx_ws", email: "tnx-ws@example.com" },
        { to: "+14155557100", from: did.e164, callerName: "Sam", task: "Confirm table at 7pm", maxSeconds: 120 },
        NOW,
      ),
    );
    const placed = carrier.placedCalls.find((c) => c.carrierCallId === started.carrierCallId);
    expect(placed).toBeDefined();
    const placedPayload = JSON.parse(placed?.rawBody ?? "{}") as { readonly client_state?: string };
    expect(typeof placedPayload.client_state).toBe("string");

    const wsUrl = `${cloud.address.replace(/^http/i, "ws")}/carrier/stream/${started.callId}`;
    const wrongCallState = Buffer.from(JSON.stringify({ callId: "call_other", secret: started.secret })).toString("base64");
    expect(await expectClientStateCloseCode(wsUrl, wrongCallState)).toBe(1008);
    expect(await expectClientStateCloseCode(wsUrl, "not-valid-base64!!!")).toBe(1008);

    const res = await driveTelnyxClientStateSocket({
      wsUrl,
      carrierCallId: started.carrierCallId,
      clientState: placedPayload.client_state ?? "",
      utteranceMulaw: makeTaggedUtteranceMulaw(1),
    });
    expect(res.mediaCount).toBeGreaterThanOrEqual(4);

    const record = await run(getCloudCall(cloud.env.DB, "acc_tnx_ws", started.callId));
    expect(record?.status).toBe("done");
    expect(record?.chargedMicros).toBeGreaterThanOrEqual(CLOUD_CALL_RATE_MICROS_PER_SECOND);
    expect(record?.turns.some((t) => t.who === "them" && t.words.includes("confirmed"))).toBe(true);
    expect(record?.turns.some((t) => t.who === "bluebox" && t.words.includes("confirming"))).toBe(true);

    const summaryBefore = await run(getAccountCallSummary(cloud.env.DB, "acc_tnx_ws"));
    expect(summaryBefore.activeOutbound).toBe(0);
    expect(summaryBefore.reservedMicros).toBe(0);

    const lateHangup = JSON.stringify({
      data: {
        event_type: "call.hangup",
        occurred_at: new Date((NOW + 30) * 1000).toISOString(),
        payload: {
          call_control_id: started.carrierCallId,
          start_time: new Date(NOW * 1000).toISOString(),
          hangup_cause: "normal_clearing",
        },
      },
    });
    const statusRes = await fetch(`${cloud.address}/carrier/status/telnyx/${started.callId}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...carrier.signTelnyx(lateHangup, NOW + 30) },
      body: lateHangup,
    });
    expect(statusRes.status).toBe(204);
    const summaryAfter = await run(getAccountCallSummary(cloud.env.DB, "acc_tnx_ws"));
    expect(summaryAfter.spentMicros).toBe(summaryBefore.spentMicros);
  }, 30_000);

  test("handles Telnyx Call Control JSON inbound webhooks (call.initiated -> /actions/answer or /actions/reject, ignores outgoing/other events, settles pre-stream call.hangup at $0)", async () => {
    await fundAccount("acc_tnx_in", "tnx-in@example.com");
    const did = await run(provisionDedicatedNumber(cloud.env, "acc_tnx_in", { carrier: "telnyx", areaCode: "415" }, NOW));
    const inboundUrl = `${cloud.address}/carrier/inbound/telnyx`;

    const postSigned = (payload: unknown) => {
      const rawBody = JSON.stringify(payload);
      return fetch(inboundUrl, {
        method: "POST",
        headers: { "content-type": "application/json", ...carrier.signTelnyx(rawBody, NOW) },
        body: rawBody,
      });
    };

    const outgoingEcho = await postSigned({
      data: {
        event_type: "call.initiated",
        payload: { direction: "outgoing", from: did.e164, to: "+14155557201", call_control_id: "v3:out-echo-1" },
      },
    });
    expect(outgoingEcho.status).toBe(200);
    expect(carrier.answeredTelnyxCalls).toHaveLength(0);
    expect(carrier.rejectedTelnyxCalls).toHaveLength(0);

    const answeredEvent = await postSigned({
      data: {
        event_type: "call.answered",
        payload: { direction: "incoming", from: "+14155557202", to: did.e164, call_control_id: "v3:in-cc-1" },
      },
    });
    expect(answeredEvent.status).toBe(200);
    expect(carrier.answeredTelnyxCalls).toHaveLength(0);

    const initiated = await postSigned({
      data: {
        event_type: "call.initiated",
        payload: { direction: "incoming", from: "+14155557202", to: did.e164, call_control_id: "v3:in-cc-1" },
      },
    });
    expect(initiated.status).toBe(200);
    expect(initiated.headers.get("content-type")).toContain("application/json");
    const answeredCmd = carrier.answeredTelnyxCalls.find((c) => c.carrierCallId === "v3:in-cc-1");
    expect(answeredCmd).toBeDefined();
    expect(answeredCmd?.streamTrack).toBe("both_tracks");
    expect(answeredCmd?.streamCodec).toBe("PCMU");
    expect(answeredCmd?.streamBidirectionalMode).toBe("rtp");
    expect(answeredCmd?.streamBidirectionalCodec).toBe("PCMU");
    expect(answeredCmd?.enableReconnect).toBe(false);
    expect(answeredCmd?.commandId).toMatch(/^answer:call_/);
    expect(answeredCmd?.streamUrl).toMatch(/^ws:\/\/.+\/carrier\/stream\/call_/);
    expect(answeredCmd?.clientState).not.toBe("");

    const summaryAfterFirstInit = await run(getAccountCallSummary(cloud.env.DB, "acc_tnx_in"));
    const duplicateInit = await postSigned({
      data: {
        event_type: "call.initiated",
        payload: { direction: "incoming", from: "+14155557202", to: did.e164, call_control_id: "v3:in-cc-1" },
      },
    });
    expect(duplicateInit.status).toBe(200);
    const dupRowCount = await cloud.env.DB.prepare("SELECT COUNT(*) AS cnt FROM cloud_calls WHERE carrier_call_id = ?")
      .bind("v3:in-cc-1")
      .first<{ readonly cnt: number }>();
    expect(dupRowCount?.cnt).toBe(1);
    expect((await run(getAccountCallSummary(cloud.env.DB, "acc_tnx_in"))).reservedMicros).toBe(summaryAfterFirstInit.reservedMicros);
    expect(carrier.answeredTelnyxCalls.filter((c) => c.carrierCallId === "v3:in-cc-1")).toHaveLength(1);
    expect(carrier.rejectedTelnyxCalls.filter((c) => c.carrierCallId === "v3:in-cc-1")).toHaveLength(0);

    const secondWhileBusy = await postSigned({
      data: {
        event_type: "call.initiated",
        payload: { direction: "incoming", from: "+14155557203", to: did.e164, call_control_id: "v3:in-cc-busy" },
      },
    });
    expect(secondWhileBusy.status).toBe(200);
    expect(carrier.rejectedTelnyxCalls).toContainEqual({ carrierCallId: "v3:in-cc-busy", cause: "USER_BUSY" });

    const callIdFromUrl = answeredCmd?.streamUrl.split("/").at(-1) ?? "";
    const wsRes = await driveTelnyxClientStateSocket({
      wsUrl: answeredCmd?.streamUrl ?? "",
      carrierCallId: "v3:in-cc-1",
      clientState: answeredCmd?.clientState ?? "",
      utteranceMulaw: makeTaggedUtteranceMulaw(2),
      flatTopLevel: true,
    });
    expect(wsRes.mediaCount).toBeGreaterThanOrEqual(4);
    const inCallRow = await run(getCloudCall(cloud.env.DB, "acc_tnx_in", callIdFromUrl));
    expect(inCallRow?.status).toBe("done");
    expect(inCallRow?.turns.some((t) => t.who === "them" && t.words.includes("Jordan"))).toBe(true);

    const preStreamInit = await postSigned({
      data: {
        event_type: "call.initiated",
        payload: { direction: "incoming", from: "+14155557204", to: did.e164, call_control_id: "v3:in-prestream-1" },
      },
    });
    expect(preStreamInit.status).toBe(200);
    const preStreamCmd = carrier.answeredTelnyxCalls.find((c) => c.carrierCallId === "v3:in-prestream-1");
    expect(preStreamCmd).toBeDefined();
    const preStreamId = preStreamCmd?.streamUrl.split("/").at(-1) ?? "";

    const streamFailed = await postSigned({
      data: {
        event_type: "streaming.failed",
        payload: { call_control_id: "v3:in-prestream-1" },
      },
    });
    expect(streamFailed.status).toBe(200);
    expect(carrier.hungUp.filter((h) => h.carrier === "telnyx" && h.carrierCallId === "v3:in-prestream-1")).toHaveLength(1);

    const preStreamHangup = await postSigned({
      data: {
        event_type: "call.hangup",
        occurred_at: new Date((NOW + 2) * 1000).toISOString(),
        payload: {
          call_control_id: "v3:in-prestream-1",
          start_time: new Date(NOW * 1000).toISOString(),
          hangup_cause: "normal_clearing",
        },
      },
    });
    expect(preStreamHangup.status).toBe(200);
    const preStreamRow = await run(getCloudCall(cloud.env.DB, "acc_tnx_in", preStreamId));
    expect(preStreamRow?.status).toBe("failed");
    expect(preStreamRow?.chargedMicros).toBe(0);
    expect((await run(getAccountCallSummary(cloud.env.DB, "acc_tnx_in"))).activeInbound).toBe(0);

    carrier.failNextAnswerCall(1);
    const answerFailInit = await postSigned({
      data: {
        event_type: "call.initiated",
        payload: { direction: "incoming", from: "+14155557205", to: did.e164, call_control_id: "v3:in-ans-fail-1" },
      },
    });
    expect(answerFailInit.status).toBe(200);
    expect((await run(getAccountCallSummary(cloud.env.DB, "acc_tnx_in"))).activeInbound).toBe(0);
  }, 30_000);

  test("resolves real Telnyx numeric phone_number.id (not number_order UUID) for instant, delayed, and legacy UUID releases", async () => {
    await fundAccount("acc_tnx_rel", "tnx-rel@example.com");

    const instant = await run(provisionDedicatedNumber(cloud.env, "acc_tnx_rel", { carrier: "telnyx", areaCode: "415" }, NOW));
    const instantProv = carrier.provisioned.find((p) => p.e164 === instant.e164);
    expect(instantProv?.orderId).toMatch(/^[0-9a-f-]{36}$/);
    expect(instant.carrierNumberId).toBe(instantProv?.carrierNumberId);
    expect(instant.carrierNumberId).not.toBe(instantProv?.orderId);

    await run(releaseAccountNumber(cloud.env, "acc_tnx_rel", instant.id, NOW + 10));
    expect(carrier.released).toContainEqual({ carrier: "telnyx", carrierNumberId: instantProv?.carrierNumberId ?? "" });

    carrier.delayNextTelnyxNumberLookup(1);
    const delayed = await run(provisionDedicatedNumber(cloud.env, "acc_tnx_rel", { carrier: "telnyx", areaCode: "415" }, NOW + 20));
    const delayedProv = carrier.provisioned.find((p) => p.e164 === delayed.e164);
    expect(delayed.status).toBe("pending");
    expect(delayed.carrierNumberId).toBe(delayedProv?.orderId);

    carrier.setTelnyxOrderStatus(delayedProv?.orderId ?? "", "pending");
    await run(billAndReleaseDedicatedNumbers(cloud.env, NOW + 22));
    expect((await run(listAccountNumbers(cloud.env.DB, "acc_tnx_rel"))).some((n) => n.id === delayed.id)).toBe(false);

    carrier.setTelnyxOrderStatus(delayedProv?.orderId ?? "", "success");
    await run(billAndReleaseDedicatedNumbers(cloud.env, NOW + 25));
    expect((await run(listAccountNumbers(cloud.env.DB, "acc_tnx_rel"))).some((n) => n.id === delayed.id)).toBe(true);

    await cloud.env.DB.prepare("UPDATE cloud_phone_numbers SET carrier_number_id = ? WHERE id = ?")
      .bind(delayedProv?.orderId ?? "", delayed.id)
      .run();
    carrier.setTelnyxOrderStatus(delayedProv?.orderId ?? "", "pending");
    await expect(run(releaseAccountNumber(cloud.env, "acc_tnx_rel", delayed.id, NOW + 26))).rejects.toThrow();
    expect(carrier.released.some((r) => r.carrierNumberId === delayedProv?.carrierNumberId)).toBe(false);

    carrier.setTelnyxOrderStatus(delayedProv?.orderId ?? "", "success");
    carrier.delayNextTelnyxNumberLookup(1);
    await expect(run(releaseAccountNumber(cloud.env, "acc_tnx_rel", delayed.id, NOW + 28))).rejects.toThrow();
    expect(carrier.released.some((r) => r.carrierNumberId === delayedProv?.carrierNumberId)).toBe(false);

    await run(releaseAccountNumber(cloud.env, "acc_tnx_rel", delayed.id, NOW + 30));
    expect(carrier.released).toContainEqual({ carrier: "telnyx", carrierNumberId: delayedProv?.carrierNumberId ?? "" });

    const legacy = await run(provisionDedicatedNumber(cloud.env, "acc_tnx_rel", { carrier: "telnyx", areaCode: "415" }, NOW + 40));
    const legacyProv = carrier.provisioned.find((p) => p.e164 === legacy.e164);
    await cloud.env.DB.prepare("UPDATE cloud_phone_numbers SET carrier_number_id = ? WHERE id = ?")
      .bind(legacyProv?.orderId ?? "", legacy.id)
      .run();
    await run(releaseAccountNumber(cloud.env, "acc_tnx_rel", legacy.id, NOW + 50));
    expect(carrier.released).toContainEqual({ carrier: "telnyx", carrierNumberId: legacyProv?.carrierNumberId ?? "" });

    const e164Stored = await run(provisionDedicatedNumber(cloud.env, "acc_tnx_rel", { carrier: "telnyx", areaCode: "415" }, NOW + 60));
    await cloud.env.DB.prepare("UPDATE cloud_phone_numbers SET carrier_number_id = ? WHERE id = ?")
      .bind(e164Stored.e164, e164Stored.id)
      .run();
    carrier.delayNextTelnyxNumberLookup(1);
    await expect(run(releaseAccountNumber(cloud.env, "acc_tnx_rel", e164Stored.id, NOW + 65))).rejects.toThrow();
    await run(releaseAccountNumber(cloud.env, "acc_tnx_rel", e164Stored.id, NOW + 70));
    const e164Prov = carrier.provisioned.find((p) => p.e164 === e164Stored.e164);
    expect(carrier.released).toContainEqual({ carrier: "telnyx", carrierNumberId: e164Prov?.carrierNumberId ?? "" });
  }, 30_000);

  test("hangs up at Telnyx exactly once when WebSocket drops abnormally (code 1006)", async () => {
    await fundAccount("acc_tnx_drop", "tnx-drop@example.com");
    const did = await run(provisionDedicatedNumber(cloud.env, "acc_tnx_drop", { carrier: "telnyx", areaCode: "415" }, NOW));
    const started = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_tnx_drop", email: "tnx-drop@example.com" },
        { to: "+14155557300", from: did.e164, callerName: "Sam", task: "Check hours", maxSeconds: 120 },
        NOW,
      ),
    );
    const placed = carrier.placedCalls.find((c) => c.carrierCallId === started.carrierCallId);
    const placedPayload = JSON.parse(placed?.rawBody ?? "{}") as { readonly client_state?: string; readonly stream_codec?: string };
    expect(placedPayload.stream_codec).toBe("PCMU");
    const wsUrl = `${cloud.address.replace(/^http/i, "ws")}/carrier/stream/${started.callId}`;

    const dropCode = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      let mediaFrames = 0;
      let dropped = false;
      ws.on("error", reject);
      ws.on("open", () => {
        ws.send(
          JSON.stringify({
            event: "start",
            stream_id: `str-drop-${started.callId}`,
            call_control_id: started.carrierCallId,
            client_state: placedPayload.client_state ?? "",
          }),
        );
      });
      ws.on("message", (raw) => {
        const msg = JSON.parse(wsMessageText(raw)) as { readonly event?: string };
        if (msg.event === "media") {
          mediaFrames += 1;
          if (!dropped && mediaFrames >= 2) {
            dropped = true;
            ws.terminate();
          }
        }
      });
      ws.on("close", (code) => resolve(code));
    });
    expect(dropCode).toBe(1006);

    for (let attempt = 0; attempt < 60; attempt += 1) {
      const hangups = carrier.hungUp.filter((h) => h.carrier === "telnyx" && h.carrierCallId === started.carrierCallId);
      const row = await run(getCloudCall(cloud.env.DB, "acc_tnx_drop", started.callId));
      if (hangups.length >= 1 && row?.status === "done") break;
      await Effect.runPromise(Effect.sleep(Duration.millis(50)));
    }
    expect(carrier.hungUp.filter((h) => h.carrier === "telnyx" && h.carrierCallId === started.carrierCallId)).toHaveLength(1);
    const settled = await run(getCloudCall(cloud.env.DB, "acc_tnx_drop", started.callId));
    expect(settled?.status).toBe("done");
    expect((await run(getAccountCallSummary(cloud.env.DB, "acc_tnx_drop"))).activeOutbound).toBe(0);
  }, 30_000);

  test("falls back to any available US local number when requested area code (e.g. 415) has zero inventory on Twilio or Telnyx", async () => {
    await fundAccount("acc_area_fb", "area-fb@example.com");
    carrier.setEmptyAreaCodes("twilio", ["415"]);
    carrier.setEmptyAreaCodes("telnyx", ["917"]);
    try {
      const tw = await run(provisionDedicatedNumber(cloud.env, "acc_area_fb", { carrier: "twilio", areaCode: "415" }, NOW));
      expect(tw.e164).toMatch(/^\+1628555\d{4}$/);
      const twProv = carrier.provisioned.find((p) => p.carrierNumberId === tw.carrierNumberId);
      expect(twProv?.voiceUrl).toBe(`${new URL(cloud.address).origin}/carrier/inbound/twilio`);
      expect(twProv?.statusCallback).toBe(`${new URL(cloud.address).origin}/carrier/status/twilio`);

      const tnx = await run(provisionDedicatedNumber(cloud.env, "acc_area_fb", { carrier: "telnyx", areaCode: "917" }, NOW));
      expect(tnx.e164).toMatch(/^\+1415555\d{4}$/);
    } finally {
      carrier.setEmptyAreaCodes("twilio", []);
      carrier.setEmptyAreaCodes("telnyx", []);
    }
  }, 30_000);

  test("covers second Telnyx review fixes a-f and 5 small items (real hangup timing, voice verify block, pending/failed/timeout orders, local+voice+price filter, verified caller ID, codec mismatch, owed hangup retry, unconfigured release, 90018 DTMF)", async () => {
    await fundAccount("acc_rev2", "rev2@example.com");

    expect(await codeOf(startCallerIdVerification(cloud.env, "acc_rev2", "+14155558100", "voice", NOW))).toBe("NOT_OPEN");

    await cloud.env.DB.prepare(
      `INSERT INTO cloud_phone_numbers
         (id, account_id, e164, kind, carrier, carrier_number_id, monthly_cents, status, inbound_enabled, outbound_enabled, is_default, verified_at, created_at)
       VALUES ('num_rev2_unver', 'acc_rev2', '+14155558101', 'verified_caller_id', 'telnyx', NULL, 0, 'active', 0, 1, 0, ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();
    const placedBeforeUnver = carrier.placedCalls.length;
    expect(
      await codeOf(
        startOutboundCall(
          cloud.env,
          { accountId: "acc_rev2", email: "rev2@example.com" },
          { to: "+14155558199", from: "+14155558101", callerName: "Sam", task: "Should reject unverified on Telnyx" },
          NOW,
        ),
      ),
    ).toBe("CALLER_ID_REQUIRED");
    expect(carrier.placedCalls.length).toBe(placedBeforeUnver);

    carrier.setNextTelnyxAvailableNumbers([
      {
        phone_number: "+18005550101",
        phone_number_type: "toll_free",
        features: [{ name: "voice" }],
        cost_information: { currency: "USD", monthly_cost: "1.00", upfront_cost: "1.00" },
      },
      {
        phone_number: "+14155558201",
        phone_number_type: "local",
        features: [{ name: "sms" }],
        cost_information: { currency: "USD", monthly_cost: "1.00", upfront_cost: "1.00" },
      },
      {
        phone_number: "+14155558202",
        phone_number_type: "local",
        features: [{ name: "voice" }],
        cost_information: { currency: "USD", monthly_cost: "5.00", upfront_cost: "1.00" },
      },
      {
        phone_number: "+14155558203",
        phone_number_type: "local",
        features: [{ name: "voice" }, { name: "sms" }],
        cost_information: { currency: "USD", monthly_cost: "1.00", upfront_cost: "1.00" },
      },
    ]);
    const filteredDid = await run(provisionDedicatedNumber(cloud.env, "acc_rev2", { carrier: "telnyx", areaCode: "415" }, NOW));
    expect(filteredDid.e164).toBe("+14155558203");
    expect(filteredDid.status).toBe("active");

    const balBeforePending = left(await run(readWallet(cloud.env.DB, "acc_rev2")));
    carrier.setNextTelnyxOrderStatus("failure");
    expect(await codeOf(provisionDedicatedNumber(cloud.env, "acc_rev2", { carrier: "telnyx", areaCode: "415" }, NOW))).toBe("PROVIDER_FAILED");
    expect(left(await run(readWallet(cloud.env.DB, "acc_rev2")))).toBe(balBeforePending);

    carrier.setNextTelnyxOrderStatus("pending");
    const pendingFailDid = await run(provisionDedicatedNumber(cloud.env, "acc_rev2", { carrier: "telnyx", areaCode: "415" }, NOW));
    expect(pendingFailDid.status).toBe("pending");
    expect(left(await run(readWallet(cloud.env.DB, "acc_rev2")))).toBe(balBeforePending);
    carrier.setTelnyxOrderStatus(pendingFailDid.carrierNumberId ?? "", "failure");
    await run(billAndReleaseDedicatedNumbers(cloud.env, NOW + 300));
    expect(left(await run(readWallet(cloud.env.DB, "acc_rev2")))).toBe(balBeforePending);

    carrier.timeoutNextTelnyxOrder(1);
    const provCountBeforeTimeout = carrier.provisioned.length;
    expect(await codeOf(provisionDedicatedNumber(cloud.env, "acc_rev2", { carrier: "telnyx", areaCode: "415" }, NOW))).toBe("PROVIDER_FAILED");
    expect(left(await run(readWallet(cloud.env.DB, "acc_rev2")))).toBe(balBeforePending);
    const orphaned = carrier.provisioned[provCountBeforeTimeout];
    expect(orphaned).toBeDefined();
    await run(billAndReleaseDedicatedNumbers(cloud.env, NOW + 600));
    expect(carrier.released).toContainEqual({ carrier: "telnyx", carrierNumberId: orphaned?.carrierNumberId ?? "" });

    const hangupEarlyCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_rev2", email: "rev2@example.com" },
        { to: "+14155558301", from: filteredDid.e164, callerName: "Sam", task: "Check hangup before WS close", maxSeconds: 120 },
        NOW,
      ),
    );
    const nowLive = Math.floor(Date.now() / 1000);
    await cloud.env.DB.prepare("UPDATE cloud_calls SET status = 'talking', started_at = ? WHERE id = ?")
      .bind(nowLive - 42, hangupEarlyCall.callId)
      .run();
    const realHangupBody = JSON.stringify({
      data: {
        event_type: "call.hangup",
        occurred_at: new Date(nowLive * 1000).toISOString(),
        payload: {
          call_control_id: hangupEarlyCall.carrierCallId,
          start_time: new Date((nowLive - 45) * 1000).toISOString(),
          hangup_cause: "normal_clearing",
        },
      },
    });
    const earlyHangupRes = await fetch(`${cloud.address}/carrier/status/telnyx/${hangupEarlyCall.callId}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...carrier.signTelnyx(realHangupBody, nowLive) },
      body: realHangupBody,
    });
    expect(earlyHangupRes.status).toBe(204);
    const settledEarly = await run(getCloudCall(cloud.env.DB, "acc_rev2", hangupEarlyCall.callId));
    expect(settledEarly?.status).toBe("done");
    expect(settledEarly?.seconds).toBeGreaterThanOrEqual(42);
    expect(settledEarly?.seconds).toBeLessThanOrEqual(45);
    expect(settledEarly?.chargedMicros).toBe((settledEarly?.seconds ?? 0) * CLOUD_CALL_RATE_MICROS_PER_SECOND);

    const badCodecCall = await run(
      startOutboundCall(
        cloud.env,
        { accountId: "acc_rev2", email: "rev2@example.com" },
        { to: "+14155558302", from: filteredDid.e164, callerName: "Sam", task: "Check codec mismatch", maxSeconds: 120 },
        NOW,
      ),
    );
    const badCodecPlaced = carrier.placedCalls.find((c) => c.carrierCallId === badCodecCall.carrierCallId);
    const badCodecState = (JSON.parse(badCodecPlaced?.rawBody ?? "{}") as { readonly client_state?: string }).client_state ?? "";
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${cloud.address.replace(/^http/i, "ws")}/carrier/stream/${badCodecCall.callId}`);
      ws.on("error", reject);
      ws.on("open", () => {
        ws.send(
          JSON.stringify({
            event: "start",
            stream_id: `str-codec-${badCodecCall.callId}`,
            start: {
              call_control_id: badCodecCall.carrierCallId,
              client_state: badCodecState,
              media_format: { encoding: "G722", sample_rate: 8000, channels: 1 },
            },
          }),
        );
      });
      ws.on("close", () => resolve());
    });
    const badCodecRow = await run(getCloudCall(cloud.env.DB, "acc_rev2", badCodecCall.callId));
    expect(badCodecRow?.status).toBe("failed");
    expect(badCodecRow?.broke).toBe(true);
    expect(badCodecRow?.chargedMicros).toBe(0);
    expect(carrier.hungUp.some((h) => h.carrier === "telnyx" && h.carrierCallId === badCodecCall.carrierCallId)).toBe(true);

    carrier.failNextDtmfAlreadyEnded(1);
    await expect(run(telnyxCarrier.sendDtmf(cloud.env, badCodecCall.carrierCallId, "1"))).resolves.toBeUndefined();

    const lateAnsweredBody = JSON.stringify({
      data: {
        event_type: "call.answered",
        payload: { call_control_id: "v3:late-stopped-call" },
      },
    });
    const lateAnsweredRes = await fetch(`${cloud.address}/carrier/status/telnyx/${badCodecCall.callId}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...carrier.signTelnyx(lateAnsweredBody, NOW) },
      body: lateAnsweredBody,
    });
    expect(lateAnsweredRes.status).toBe(204);
    expect(carrier.hungUp.some((h) => h.carrier === "telnyx" && h.carrierCallId === "v3:late-stopped-call")).toBe(true);

    carrier.failNextAnswerCall(1);
    carrier.failNextHangUp(1);
    const failAnsBody = JSON.stringify({
      data: {
        event_type: "call.initiated",
        payload: { direction: "incoming", from: "+14155558399", to: filteredDid.e164, call_control_id: "v3:owed-hangup-1" },
      },
    });
    const failAnsRes = await fetch(`${cloud.address}/carrier/inbound/telnyx`, {
      method: "POST",
      headers: { "content-type": "application/json", ...carrier.signTelnyx(failAnsBody, NOW) },
      body: failAnsBody,
    });
    expect(failAnsRes.status).toBe(200);
    expect(carrier.hungUp.some((h) => h.carrierCallId === "v3:owed-hangup-1")).toBe(false);
    await run(tidyCloudCalls(cloud.env, NOW + 60));
    expect(carrier.hungUp.some((h) => h.carrierCallId === "v3:owed-hangup-1")).toBe(true);

    const noKeyEnv = { ...cloud.env, TELNYX_API_KEY: "", TELNYX_CONNECTION_ID: "" };
    await run(releaseAccountNumber(noKeyEnv, "acc_rev2", filteredDid.id, NOW + 100));
    const afterUnconfiguredRelease = await cloud.env.DB.prepare(
      "SELECT status, release_requested_at AS reqAt FROM cloud_phone_numbers WHERE id = ?",
    )
      .bind(filteredDid.id)
      .first<{ readonly status: string; readonly reqAt: number | null }>();
    expect(afterUnconfiguredRelease?.status).toBe("pending");
    expect(afterUnconfiguredRelease?.reqAt).not.toBeNull();
  }, 45_000);
});
