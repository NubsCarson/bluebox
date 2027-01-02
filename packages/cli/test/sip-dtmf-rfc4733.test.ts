// spec/call/hold.md, "Story: Wait on hold and get through a menu"; spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"
import dgram from "node:dgram";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTestApprovalDesk } from "@bluebox/phone";
import { Duration, Effect } from "effect";
import { describe, expect, test, vi } from "vitest";
import { saveCallerName } from "../src/first-words.ts";
import {
  buildRfc4733DtmfPackets,
  buildSdpOffer,
  buildSipInfoDtmfRequest,
  createCliVoiceClient,
  decodeRfc4733EventPayload,
  decodeRtpPacket,
  dialSipCall,
  dtmfDigitToEventCode,
  encodeRfc4733EventPayload,
  eventCodeToDtmfDigit,
  parseSdpTelephoneEventPayloadType,
  parseSipMessage,
  withBlueboxStore,
} from "../src/index.ts";

vi.stubEnv("BLUEBOX_VOICE_PORT", "9");

const personSaysYes = () => Promise.resolve({ approved: true, detail: "test person" });

function bindUdp(sock: dgram.Socket): Promise<number> {
  return new Promise((resolve) => {
    sock.bind(0, "127.0.0.1", () => {
      const addr = sock.address();
      resolve(typeof addr === "string" ? 0 : addr.port);
    });
  });
}

describe('OG CLI Carrier RFC 4733 out-of-band DTMF and SIP INFO fallback (spec/call/hold.md, "Story: Wait on hold and get through a menu")', () => {
  test("maps digits 0-9, *, #, A-D to exact RFC 4733 event codes and rejects invalid input", () => {
    const expected: readonly (readonly [string, number])[] = [
      ["0", 0],
      ["1", 1],
      ["2", 2],
      ["3", 3],
      ["4", 4],
      ["5", 5],
      ["6", 6],
      ["7", 7],
      ["8", 8],
      ["9", 9],
      ["*", 10],
      ["#", 11],
      ["A", 12],
      ["B", 13],
      ["C", 14],
      ["D", 15],
    ];
    for (const [digit, code] of expected) {
      expect(dtmfDigitToEventCode(digit)).toBe(code);
      expect(eventCodeToDtmfDigit(code)).toBe(digit);
    }
    expect(dtmfDigitToEventCode("a")).toBe(12);
    expect(dtmfDigitToEventCode("X")).toBeUndefined();
    expect(dtmfDigitToEventCode("")).toBeUndefined();
    expect(eventCodeToDtmfDigit(16)).toBeUndefined();
    expect(eventCodeToDtmfDigit(-1)).toBeUndefined();
  });

  test("encodes and decodes 4-byte RFC 4733 event payloads with exact E/R/volume/duration bit layout", () => {
    const active = encodeRfc4733EventPayload({ event: 10, end: false, volume: 10, duration: 320 });
    expect(active.byteLength).toBe(4);
    expect(active[0]).toBe(10);
    expect(active[1]).toBe(0x0a);
    expect(((active[1] ?? 0) & 0x80) === 0).toBe(true);
    expect(((active[1] ?? 0) & 0x40) === 0).toBe(true);
    expect(((active[2] ?? 0) << 8) | (active[3] ?? 0)).toBe(320);

    const decodedActive = decodeRfc4733EventPayload(active);
    expect(decodedActive).toEqual({
      event: 10,
      digit: "*",
      end: false,
      reserved: false,
      volume: 10,
      duration: 320,
    });

    const ended = encodeRfc4733EventPayload({ event: 11, end: true, volume: 14, duration: 1280 });
    expect(ended[0]).toBe(11);
    expect(ended[1]).toBe(0x80 | 14);
    expect(((ended[1] ?? 0) & 0x40) === 0).toBe(true);
    expect(((ended[2] ?? 0) << 8) | (ended[3] ?? 0)).toBe(1280);

    const decodedEnd = decodeRfc4733EventPayload(ended);
    expect(decodedEnd).toEqual({
      event: 11,
      digit: "#",
      end: true,
      reserved: false,
      volume: 14,
      duration: 1280,
    });

    expect(() => encodeRfc4733EventPayload({ event: 99, end: false, duration: 160 })).toThrow(/Invalid RFC 4733 DTMF event code/);
    expect(() => encodeRfc4733EventPayload({ event: 1, end: false, volume: 64, duration: 160 })).toThrow(/Invalid RFC 4733 volume/);
    expect(decodeRfc4733EventPayload(new Uint8Array(3))).toBeUndefined();
  });

  test("builds RFC 4733 PT=101 RTP packet sequences with marker, constant timestamp, incrementing seq, and 3x end-bit retransmission for 0-9, *, #", () => {
    const digits = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "#"] as const;
    let seq = 65_530;
    let timestamp = 48_000;
    const ssrc = 0x5a1b2c3d;

    for (const [idx, digit] of digits.entries()) {
      const result = buildRfc4733DtmfPackets({
        digit,
        startSeq: seq,
        startTimestamp: timestamp,
        ssrc,
      });
      expect(result.packets).toHaveLength(11);

      const expectedCode = idx;
      for (const [pktIdx, raw] of result.packets.entries()) {
        const rtp = decodeRtpPacket(raw);
        expect(rtp).toBeDefined();
        expect(rtp?.version).toBe(2);
        expect(rtp?.payloadType).toBe(101);
        expect(rtp?.ssrc).toBe(ssrc);
        expect(rtp?.timestamp).toBe(timestamp >>> 0);
        expect(rtp?.seq).toBe((seq + pktIdx) & 0xffff);
        expect(rtp?.marker).toBe(pktIdx === 0);

        const ev = decodeRfc4733EventPayload(rtp!.payload);
        expect(ev).toBeDefined();
        expect(ev?.event).toBe(expectedCode);
        expect(ev?.digit).toBe(digit);
        expect(ev?.reserved).toBe(false);
        expect(ev?.volume).toBe(10);

        if (pktIdx < 8) {
          expect(ev?.end).toBe(false);
          expect(ev?.duration).toBe((pktIdx + 1) * 160);
        } else {
          expect(ev?.end).toBe(true);
          expect(ev?.duration).toBe(1280);
        }
      }

      expect(result.nextSeq).toBe((seq + result.packets.length) & 0xffff);
      expect(result.nextTimestamp).toBe((timestamp + 1280) >>> 0);
      seq = result.nextSeq;
      timestamp = result.nextTimestamp;
    }

    const customPt = buildRfc4733DtmfPackets({
      digit: "5",
      startSeq: 10,
      startTimestamp: 8000,
      ssrc: 1,
      payloadType: 98,
      endRetransmits: 4,
    });
    expect(customPt.packets).toHaveLength(12);
    expect(decodeRtpPacket(customPt.packets[0] ?? new Uint8Array(0))?.payloadType).toBe(98);
    expect(customPt.packets.slice(-4).every((pkt) => decodeRfc4733EventPayload(decodeRtpPacket(pkt)!.payload)?.end === true)).toBe(true);
  });

  test("parses negotiated telephone-event payload type from SDP and builds RFC 2976 SIP INFO fallback requests", () => {
    const standardSdp = buildSdpOffer("127.0.0.1", 40000);
    expect(parseSdpTelephoneEventPayloadType(standardSdp)).toBe(101);

    const dynamicSdp = [
      "v=0",
      "c=IN IP4 127.0.0.1",
      "m=audio 40000 RTP/AVP 0 98",
      "a=rtpmap:0 PCMU/8000",
      "a=rtpmap:98 telephone-event/8000",
      "",
    ].join("\r\n");
    expect(parseSdpTelephoneEventPayloadType(dynamicSdp)).toBe(98);

    const pcmuOnlySdp = [
      "v=0",
      "c=IN IP4 127.0.0.1",
      "m=audio 40000 RTP/AVP 0",
      "a=rtpmap:0 PCMU/8000",
      "",
    ].join("\r\n");
    expect(parseSdpTelephoneEventPayloadType(pcmuOnlySdp)).toBeUndefined();

    const infoReq = buildSipInfoDtmfRequest({
      digit: "#",
      durationMs: 200,
      uri: "sip:+14155550101@sip.telnyx.com",
      localIp: "192.168.1.50",
      localSipPort: 5062,
      branch: "z9hG4bK-dtmf1",
      fromUri: "sip:+14155550199@sip.telnyx.com",
      fromTag: "tag1",
      toUri: "sip:+14155550101@sip.telnyx.com",
      toTag: "remote1",
      callId: "call-dtmf-1@192.168.1.50",
      cseq: 4,
    });
    const parsed = parseSipMessage(infoReq);
    expect(parsed.method).toBe("INFO");
    expect(parsed.headers["content-type"]).toBe("application/dtmf-relay");
    expect(parsed.headers.cseq).toBe("4 INFO");
    expect(parsed.body).toBe("Signal=#\r\nDuration=200\r\n");

    expect(() =>
      buildSipInfoDtmfRequest({
        digit: "9\r\nX-Injected: evil",
        uri: "sip:+14155550101@sip.telnyx.com",
        localIp: "192.168.1.50",
        localSipPort: 5062,
        branch: "z9hG4bK-dtmf2",
        fromUri: "sip:+14155550199@sip.telnyx.com",
        fromTag: "tag1",
        toUri: "sip:+14155550101@sip.telnyx.com",
        callId: "call-dtmf-2@192.168.1.50",
        cseq: 5,
      }),
    ).toThrow(/Unsupported SIP INFO DTMF digit/);
  });

  test("dialSipCall sends live RFC 4733 RTP packets when negotiated and falls back to SIP INFO when peer omits telephone-event", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-sip-dtmf-live-"));
    const sipPeer = dgram.createSocket("udp4");
    const rtpPeer = dgram.createSocket("udp4");
    try {
      const [sipPeerPort, rtpPeerPort] = await Promise.all([bindUdp(sipPeer), bindUdp(rtpPeer)]);
      saveCallerName(tmpDir, "Alex");

      const capturedRtpEvents: { readonly digit: string; readonly end: boolean; readonly marker: boolean; readonly timestamp: number; readonly seq: number; readonly payloadType: number }[] = [];
      const capturedInfoSignals: string[] = [];

      rtpPeer.on("message", (buf) => {
        const pkt = decodeRtpPacket(buf);
        if (pkt?.payloadType === 101) {
          const ev = decodeRfc4733EventPayload(pkt.payload);
          if (ev !== undefined) {
            capturedRtpEvents.push({
              digit: ev.digit,
              end: ev.end,
              marker: pkt.marker,
              timestamp: pkt.timestamp,
              seq: pkt.seq,
              payloadType: pkt.payloadType,
            });
          }
        }
      });

      let advertiseTelephoneEvent = true;
      let activePeerEndpoint: { readonly address: string; readonly port: number; readonly via: string; readonly from: string; readonly to: string; readonly callId: string } | undefined;

      const sendRemoteBye = () => {
        if (!activePeerEndpoint) return;
        const bye = [
          "BYE sip:bluebox@127.0.0.1 SIP/2.0",
          `Via: ${activePeerEndpoint.via}`,
          `From: ${activePeerEndpoint.to};tag=remote-dtmf`,
          `To: ${activePeerEndpoint.from}`,
          `Call-ID: ${activePeerEndpoint.callId}`,
          "CSeq: 99 BYE",
          "Content-Length: 0",
          "",
          "",
        ].join("\r\n");
        sipPeer.send(Buffer.from(bye, "utf8"), activePeerEndpoint.port, activePeerEndpoint.address);
      };

      sipPeer.on("message", (buf, rinfo) => {
        const msg = parseSipMessage(buf.toString("utf8"));
        const via = msg.headers.via ?? "";
        const callId = msg.headers["call-id"] ?? "";
        if (msg.method === "INVITE") {
          activePeerEndpoint = {
            address: rinfo.address,
            port: rinfo.port,
            via,
            from: msg.headers.from ?? "",
            to: msg.headers.to ?? "",
            callId,
          };
          const sdp = advertiseTelephoneEvent
            ? buildSdpOffer("127.0.0.1", rtpPeerPort)
            : [
                "v=0",
                "o=peer 1 1 IN IP4 127.0.0.1",
                "s=PCMU Only",
                "c=IN IP4 127.0.0.1",
                "t=0 0",
                `m=audio ${String(rtpPeerPort)} RTP/AVP 0`,
                "a=rtpmap:0 PCMU/8000",
                "",
              ].join("\r\n");
          const ok = [
            "SIP/2.0 200 OK",
            `Via: ${via}`,
            `From: ${msg.headers.from ?? ""}`,
            `To: ${msg.headers.to ?? ""};tag=remote-dtmf`,
            `Call-ID: ${callId}`,
            `CSeq: ${msg.headers.cseq ?? "1 INVITE"}`,
            "Content-Type: application/sdp",
            `Content-Length: ${String(Buffer.byteLength(sdp, "utf8"))}`,
            "",
            sdp,
          ].join("\r\n");
          sipPeer.send(Buffer.from(ok, "utf8"), rinfo.port, rinfo.address);
        } else if (msg.method === "INFO") {
          const match = /Signal=([0-9*#A-D])/i.exec(msg.body);
          if (match?.[1]) capturedInfoSignals.push(match[1]);
          const ok = [
            "SIP/2.0 200 OK",
            `Via: ${via}`,
            `From: ${msg.headers.from ?? ""}`,
            `To: ${msg.headers.to ?? ""}`,
            `Call-ID: ${callId}`,
            `CSeq: ${msg.headers.cseq ?? "2 INFO"}`,
            "Content-Length: 0",
            "",
            "",
          ].join("\r\n");
          sipPeer.send(Buffer.from(ok, "utf8"), rinfo.port, rinfo.address);
        }
      });

      await withBlueboxStore(tmpDir, async (store) => {
        const voiceClient = createCliVoiceClient({ dataDir: tmpDir, testMode: true });

        advertiseTelephoneEvent = true;
        const rfcResult = await dialSipCall({
          store,
          voiceClient,
          sipHost: "127.0.0.1",
          sipPort: sipPeerPort,
          sipUser: "tester",
          sipPassword: "secret",
          fromNumber: "+14155550199",
          toNumber: "+14155550101",
          approvals: createTestApprovalDesk(personSaysYes),
          answerTimeoutMs: 2000,
          onDtmfReady: (sendDtmf) => {
            void sendDtmf("2*#").then(async () => {
              await Effect.runPromise(Effect.sleep(Duration.millis(80)));
              sendRemoteBye();
            });
          },
        });
        expect(rfcResult.ok).toBe(true);
        for (const digit of ["2", "*", "#"]) {
          const digitEvents = capturedRtpEvents.filter((ev) => ev.digit === digit);
          expect(digitEvents.length, `digit ${digit}`).toBe(11);
          expect(digitEvents[0]?.marker).toBe(true);
          expect(digitEvents.filter((ev) => ev.end)).toHaveLength(3);
          const uniqueTs = new Set(digitEvents.map((ev) => ev.timestamp));
          expect(uniqueTs.size).toBe(1);
        }
        expect(capturedInfoSignals).toHaveLength(0);

        advertiseTelephoneEvent = false;
        const infoResult = await dialSipCall({
          store,
          voiceClient,
          sipHost: "127.0.0.1",
          sipPort: sipPeerPort,
          sipUser: "tester",
          sipPassword: "secret",
          fromNumber: "+14155550199",
          toNumber: "+14155550101",
          approvals: createTestApprovalDesk(personSaysYes),
          answerTimeoutMs: 2000,
          onDtmfReady: (sendDtmf) => {
            void sendDtmf("4#").then(async () => {
              await Effect.runPromise(Effect.sleep(Duration.millis(80)));
              sendRemoteBye();
            });
          },
        });
        expect(infoResult.ok).toBe(true);
        expect(capturedInfoSignals).toEqual(["4", "#"]);
      });
    } finally {
      sipPeer.close();
      rtpPeer.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 20_000);
});
