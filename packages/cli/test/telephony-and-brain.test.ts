// spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createChatRelayHub } from "@bluebox/phone";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import {
  buildSdpOffer,
  buildSipRequest,
  buildTexmlResponse,
  buildTwimlResponse,
  commands,
  computeSipDigestAuth,
  createCliVoiceClient,
  createTelephonyStreamHandler,
  decodeRtpPacket,
  decodeUlawToPcm16,
  decodeWavToPcm16,
  discoverLiveBrain,
  encodePcm16ToUlaw,
  encodeRtpPacket,
  encodeWavPcm16,
  parseDigestChallenge,
  parseSdpRemoteMedia,
  parseSipMessage,
  pcm16SampleToUlaw,
  resamplePcm16,
  runCli,
  ulawByteToPcm16,
  withBlueboxStore,
} from "../src/index.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

async function invokeCli(argv: readonly string[]): Promise<{
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly json?: Record<string, unknown>;
}> {
  let stdout = "";
  let stderr = "";
  const code = await runCli({
    argv,
    commands,
    rootDir: REPO_ROOT,
    cwd: REPO_ROOT,
    io: {
      writeOut: (text) => {
        stdout += text;
      },
      writeErr: (text) => {
        stderr += text;
      },
    },
  });
  let json: Record<string, unknown> | undefined;
  if (stdout.trim().startsWith("{")) {
    try {
      json = JSON.parse(stdout) as Record<string, unknown>;
    } catch {
      json = undefined;
    }
  }
  return { code, stdout, stderr, ...(json ? { json } : {}) };
}

describe("telephony μ-law & WAV codecs", () => {
  test("G.711 μ-law roundtrip preserves amplitude sign and rough magnitude", () => {
    const samples = new Int16Array([0, 512, -512, 4096, -4096, 16384, -16384]);
    const encoded = encodePcm16ToUlaw(samples);
    expect(encoded.length).toBe(samples.length);
    const decoded = decodeUlawToPcm16(encoded);
    expect(decoded.length).toBe(samples.length);
    expect(Math.abs(decoded[0] ?? 0)).toBeLessThan(64);
    expect((decoded[1] ?? 0) > 0).toBe(true);
    expect((decoded[2] ?? 0) < 0).toBe(true);
    expect(Math.abs((decoded[5] ?? 0) - 16384)).toBeLessThan(800);
    expect(Math.abs((decoded[6] ?? 0) + 16384)).toBeLessThan(800);
    expect(ulawByteToPcm16(pcm16SampleToUlaw(0))).toBe(decoded[0]);
  });

  test("WAV PCM16 encode/decode and resampling roundtrip cleanly", () => {
    const pcm = new Int16Array(800);
    for (let i = 0; i < pcm.length; i += 1) {
      pcm[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / 8000) * 12000);
    }
    const wav = encodeWavPcm16(pcm, 8000);
    const parsed = decodeWavToPcm16(wav);
    expect(parsed.sampleRate).toBe(8000);
    expect(parsed.pcm.length).toBe(pcm.length);
    expect(parsed.pcm[10]).toBe(pcm[10]);

    const upsampled = resamplePcm16(pcm, 8000, 16000);
    expect(upsampled.length).toBe(1600);
    const sameRate = resamplePcm16(pcm, 8000, 8000);
    expect(sameRate).toBe(pcm);
  });

  test("buildTwimlResponse XML-escapes parameters and sets wss stream URL", () => {
    const xml = buildTwimlResponse({
      streamUrl: "wss://example.test/api/telephony/stream",
      callId: "call-1",
      voiceId: "af_heart",
      objective: 'Check "A & B" <now>',
    });
    expect(xml).toContain('url="wss://example.test/api/telephony/stream"');
    expect(xml).toContain('name="callId" value="call-1"');
    expect(xml).toContain('value="Check &quot;A &amp; B&quot; &lt;now&gt;"');
  });

  test("telephony HTTP handler returns valid TwiML XML on /api/telephony/twiml", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-telephony-test-"));
    try {
      await withBlueboxStore(tmpDir, async (store) => {
        const relayHub = await Effect.runPromise(createChatRelayHub());
        const voiceClient = createCliVoiceClient({
          dataDir: tmpDir,
          voiceHost: "127.0.0.1",
          voicePort: 4291,
          testMode: true,
        });
        const handler = createTelephonyStreamHandler({
          store,
          voiceClient,
          relayHub,
          getBaseUrl: () => "https://bluebox.example.test",
        });

        const resp = handler.handleHttp({
          pathname: "/api/telephony/twiml",
          searchParams: { callId: "call-42", voiceId: "af_heart" },
        });
        expect(resp).toBeDefined();
        expect(resp?.status).toBe(200);
        expect(resp?.headers?.["content-type"]).toContain("application/xml");
        expect(resp?.body).toContain("wss://bluebox.example.test/api/telephony/stream");
        expect(resp?.body).toContain('name="callId" value="call-42"');

        const unrelated = handler.handleHttp({
          pathname: "/health",
          searchParams: {},
        });
        expect(unrelated).toBeUndefined();
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("brain auto-discovery & call live dry-run", () => {
  test("discoverLiveBrain selects explicit URL and falls back to Chat-Relay when offline", async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = () =>
        Promise.resolve(
          new Response(JSON.stringify({ data: [{ id: "custom-llama-3b" }] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );

      const custom = await discoverLiveBrain({ explicitUrl: "http://127.0.0.1:9999" });
      expect(custom.selected.kind).toBe("custom");
      expect(custom.selected.baseUrl).toBe("http://127.0.0.1:9999/v1");
      expect(custom.selected.model).toBe("custom-llama-3b");

      globalThis.fetch = () => Promise.reject(new Error("ECONNREFUSED"));

      const fallback = await discoverLiveBrain({ timeoutMs: 100 });
      expect(fallback.selected.kind).toBe("chat-relay");
      expect(fallback.probes.some((p) => p.kind === "eliza")).toBe(true);
      expect(fallback.probes.some((p) => p.kind === "mlx-lm")).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("bluebox call live --dry-run enforces LocalSafe and allows Supervised allowlisted call", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-live-dryrun-"));
    try {
      const initRes = await invokeCli(["init", "--data-dir", tmpDir, "--posture", "LocalSafe", "--json"]);
      expect(initRes.code).toBe(0);

      const blocked = await invokeCli([
        "call",
        "live",
        "--data-dir",
        tmpDir,
        "--to",
        "+14155550101",
        "--dry-run",
        "--json",
      ]);
      expect(blocked.code).toBe(1);
      const blockedMsg = typeof blocked.json?.error === "string" ? blocked.json.error : blocked.stderr;
      expect(blockedMsg).toContain("blocked by policy");

      await invokeCli(["policy", "posture", "Supervised", "--data-dir", tmpDir, "--json"]);
      await invokeCli(["allowlist", "add", "+14155550101", "--data-dir", tmpDir, "--json"]);

      const allowed = await invokeCli([
        "call",
        "live",
        "--data-dir",
        tmpDir,
        "--to",
        "+14155550101",
        "--confirm",
        "--dry-run",
        "--json",
      ]);
      expect(allowed.code).toBe(0);
      expect(allowed.json?.ok).toBe(true);
      const data = allowed.json?.data as Record<string, unknown> | undefined;
      expect(data?.dryRun).toBe(true);
      expect(data?.destination).toBe("+14155550101");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("direct SIP/RTP, Telnyx TeXML, and bluebox setup", () => {
  test("RFC 3261 SIP parse, Digest MD5 auth, SDP, and RTP packet roundtrip cleanly", () => {
    const sdp = buildSdpOffer("192.168.1.50", 40000);
    expect(sdp).toContain("c=IN IP4 192.168.1.50");
    expect(sdp).toContain("m=audio 40000 RTP/AVP 0 101");
    const media = parseSdpRemoteMedia(sdp);
    expect(media).toEqual({ host: "192.168.1.50", port: 40000 });

    const req = buildSipRequest({
      method: "INVITE",
      uri: "sip:+14155550101@sip.telnyx.com",
      localIp: "192.168.1.50",
      localSipPort: 5062,
      branch: "z9hG4bK-test1",
      fromUri: "sip:+14155550199@sip.telnyx.com",
      fromTag: "tag1",
      toUri: "sip:+14155550101@sip.telnyx.com",
      callId: "call-sip-1@192.168.1.50",
      cseq: 1,
      body: sdp,
    });
    const parsedReq = parseSipMessage(req);
    expect(parsedReq.isResponse).toBe(false);
    expect(parsedReq.method).toBe("INVITE");
    expect(parsedReq.headers["call-id"]).toBe("call-sip-1@192.168.1.50");

    const challenge = parseDigestChallenge('Digest realm="sip.telnyx.com", nonce="abc123", qop="auth"');
    expect(challenge?.realm).toBe("sip.telnyx.com");
    expect(challenge?.nonce).toBe("abc123");
    const authHeader = computeSipDigestAuth({
      username: "alice",
      password: "secret",
      method: "INVITE",
      uri: "sip:+14155550101@sip.telnyx.com",
      challenge: challenge!,
      nc: "00000001",
      cnonce: "deadbeef",
    });
    expect(authHeader).toContain('username="alice"');
    expect(authHeader).toContain("qop=auth");
    expect(authHeader).toContain('response="');

    const payload = new Uint8Array(160).fill(0x7f);
    const pkt = encodeRtpPacket(payload, 42, 1600, 0x12345678, 0, true);
    const decoded = decodeRtpPacket(pkt);
    expect(decoded?.version).toBe(2);
    expect(decoded?.payloadType).toBe(0);
    expect(decoded?.seq).toBe(42);
    expect(decoded?.timestamp).toBe(1600);
    expect(decoded?.ssrc).toBe(0x12345678);
    expect(decoded?.payload.length).toBe(160);
  });

  test("Telnyx TeXML response and bluebox setup --json succeed cleanly", async () => {
    const texml = buildTexmlResponse({
      streamUrl: "wss://bluebox.example.test/api/telephony/stream",
      callId: "telnyx-1",
      voiceId: "af_heart",
    });
    expect(texml).toContain('bidirectionalMode="rtp"');
    expect(texml).toContain('bidirectionalCodec="PCMU"');
    expect(texml).toContain('name="callId" value="telnyx-1"');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-setup-test-"));
    try {
      const res = await invokeCli(["setup", "--data-dir", tmpDir, "--json"]);
      expect(res.code).toBe(0);
      expect(res.json?.ok).toBe(true);
      const data = res.json?.data as { readonly items?: readonly { readonly id: string }[] } | undefined;
      expect(data?.items?.some((item) => item.id === "carrier-sip")).toBe(true);
      expect(data?.items?.some((item) => item.id === "voice-local")).toBe(true);

      const talkDry = await invokeCli(["talk", "--cmd", "claude -p", "--dry-run", "--json"]);
      expect(talkDry.code).toBe(0);
      expect(talkDry.json?.ok).toBe(true);
      const talkData = talkDry.json?.data as { readonly mode?: string; readonly target?: string } | undefined;
      expect(talkData?.mode).toBe("cli");
      expect(talkData?.target).toContain("claude -p");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
