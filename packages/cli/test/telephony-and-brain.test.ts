// spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createChatRelayHub } from "@bluebox/phone";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import {
  buildTwimlResponse,
  commands,
  createCliVoiceClient,
  createTelephonyStreamHandler,
  decodeUlawToPcm16,
  decodeWavToPcm16,
  discoverLiveBrain,
  encodePcm16ToUlaw,
  encodeWavPcm16,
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
      const blockedMsg = typeof blocked.json?.message === "string" ? blocked.json.message : blocked.stderr;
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
