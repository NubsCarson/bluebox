// spec/voice/index.md, "Story: Track daemon readiness and register or clone voices with consent"; spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail"; spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CARTESIA_API_KEY_SECRET_ID, base64UrlEncode, sha256Bytes } from "@bluebox/core";
import { makeBlueboxRuntimeMcpLayer, startHttpMcpServer } from "@bluebox/mcp";
import { createChatRelayHub } from "@bluebox/phone";
import { createVoiceHttpHandler } from "@bluebox/voice";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import {
  commands,
  createCliVoiceClient,
  createLiveConsoleApiHandler,
  runCli,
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
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      json = parsed as Record<string, unknown>;
    }
  } catch {
    json = undefined;
  }
  return { code, stdout, stderr, ...(json ? { json } : {}) };
}

describe('Bluebox CLI & Unified Daemon (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail"; spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', () => {
  test('executes init, doctor, voice, allowlist, policy, call, pair, and mcp commands with --json (spec/voice/index.md, "Story: Track daemon readiness and register or clone voices with consent"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens")', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-cli-test-"));
    try {
      const helpRes = await invokeCli(["--help", "--json"]);
      expect(helpRes.code).toBe(0);
      expect(helpRes.json?.ok).toBe(true);

      const initRes = await invokeCli(["init", "--data-dir", tmpDir, "--posture", "LocalSafe", "--json"]);
      expect(initRes.code).toBe(0);
      expect((initRes.json?.data as { readonly posture: string }).posture).toBe("LocalSafe");

      const doctorRes = await invokeCli(["doctor", "--data-dir", tmpDir, "--json"]);
      expect(doctorRes.code).toBe(0);
      expect((doctorRes.json?.data as { readonly requiredOk: boolean }).requiredOk).toBe(true);

      const mcpDescribe = await invokeCli(["mcp", "--describe", "--json"]);
      expect(mcpDescribe.code).toBe(0);
      expect((mcpDescribe.json?.data as { readonly toolCount: number }).toolCount).toBe(13);

      const voiceList = await invokeCli(["voice", "list", "--data-dir", tmpDir, "--test-voice", "--json"]);
      expect(voiceList.code).toBe(0);
      expect((voiceList.json?.data as { readonly count: number }).count).toBeGreaterThanOrEqual(8);

      const wavOut = path.join(tmpDir, "clip.wav");
      const speakRes = await invokeCli([
        "voice",
        "speak",
        "Bluebox CLI test synthesis",
        "--data-dir",
        tmpDir,
        "--out",
        wavOut,
        "--test-voice",
        "--json",
      ]);
      expect(speakRes.code).toBe(0);
      expect(fs.existsSync(wavOut)).toBe(true);

      const transcribeRes = await invokeCli([
        "voice",
        "transcribe",
        "--file",
        wavOut,
        "--data-dir",
        tmpDir,
        "--test-voice",
        "--json",
      ]);
      expect(transcribeRes.code).toBe(0);

      const cloneNoConsent = await invokeCli([
        "voice",
        "clone",
        "--file",
        wavOut,
        "--name",
        "Blocked",
        "--data-dir",
        tmpDir,
        "--test-voice",
        "--json",
      ]);
      expect(cloneNoConsent.code).toBe(2);

      const cloneOk = await invokeCli([
        "voice",
        "clone",
        "--file",
        wavOut,
        "--name",
        "Consented Voice",
        "--consent",
        "--data-dir",
        tmpDir,
        "--test-voice",
        "--json",
      ]);
      expect(cloneOk.code).toBe(0);

      const allowAdd = await invokeCli(["allowlist", "add", "415-555-0101", "--data-dir", tmpDir, "--json"]);
      expect(allowAdd.code).toBe(0);
      expect((allowAdd.json?.data as { readonly added: string }).added).toBe("+14155550101");

      const allowList = await invokeCli(["allowlist", "list", "--data-dir", tmpDir, "--json"]);
      expect(allowList.code).toBe(0);
      expect(((allowList.json?.data as { readonly allowlist: unknown[] }).allowlist).length).toBe(1);

      const postureRes = await invokeCli(["policy", "posture", "Supervised", "--data-dir", tmpDir, "--json"]);
      expect(postureRes.code).toBe(0);
      expect((postureRes.json?.data as { readonly posture: string }).posture).toBe("Supervised");

      const killRes = await invokeCli(["policy", "kill", "--data-dir", tmpDir, "--json"]);
      expect(killRes.code).toBe(0);
      expect((killRes.json?.data as { readonly killSwitch: boolean }).killSwitch).toBe(true);

      const resumeRes = await invokeCli(["policy", "resume", "--data-dir", tmpDir, "--json"]);
      expect(resumeRes.code).toBe(0);
      expect((resumeRes.json?.data as { readonly killSwitch: boolean }).killSwitch).toBe(false);

      const rehearseRes = await invokeCli([
        "call",
        "rehearse",
        "--to",
        "+14155550101",
        "--objective",
        "Confirm opening hours",
        "--data-dir",
        tmpDir,
        "--json",
      ]);
      expect(rehearseRes.code).toBe(0);

      const prepRes = await invokeCli([
        "call",
        "prepare",
        "--to",
        "+14155550101",
        "--objective",
        "Confirm appointment",
        "--mode",
        "Rehearsal",
        "--id",
        "cli-call-1",
        "--data-dir",
        tmpDir,
        "--json",
      ]);
      expect(prepRes.code).toBe(0);

      const statusRes = await invokeCli(["call", "status", "--id", "cli-call-1", "--data-dir", tmpDir, "--json"]);
      expect(statusRes.code).toBe(0);

      const pairStart = await invokeCli(["pair", "start", "--client", "cli-test-agent", "--data-dir", tmpDir, "--json"]);
      expect(pairStart.code).toBe(0);
      const sessionId = (pairStart.json?.data as { readonly session: { readonly sessionId: string } }).session.sessionId;

      const pairApprove = await invokeCli([
        "pair",
        "approve",
        sessionId,
        "--collect",
        "--data-dir",
        tmpDir,
        "--json",
      ]);
      expect(pairApprove.code).toBe(0);
      const tokenId = (pairApprove.json?.data as { readonly token: { readonly tokenId: string } }).token.tokenId;

      const pairTokens = await invokeCli(["pair", "tokens", "--data-dir", tmpDir, "--json"]);
      expect(pairTokens.code).toBe(0);

      const pairRevoke = await invokeCli(["pair", "revoke", tokenId, "--data-dir", tmpDir, "--json"]);
      expect(pairRevoke.code).toBe(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('runs live bluebox serve smoke and verifies /health, /SKILL.md, /tts/bytes, Console Airgap API, Chat-Relay, and OAuth 2.1 /mcp E2E (spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens")', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-serve-e2e-"));
    try {
      const smokeRes = await invokeCli([
        "serve",
        "--data-dir",
        tmpDir,
        "--host",
        "127.0.0.1",
        "--port",
        "0",
        "--test-voice",
        "--smoke",
        "--json",
      ]);
      expect(smokeRes.code).toBe(0);
      expect(smokeRes.json?.ok).toBe(true);
      const smokeData = smokeRes.json?.data as Record<string, unknown>;
      expect(smokeData.consoleSnapshotMode).toBe("live");
      expect(smokeData.consoleCsrfBlockedStatus).toBe(403);
      expect(smokeData.consoleActionStatus).toBe(200);
      expect(smokeData.ttsStatus).toBe(200);
      expect(smokeData.mcpChallengeStatus).toBe(401);

      await withBlueboxStore(tmpDir, async (store) => {
        const voiceHttpClient = createCliVoiceClient({
          dataDir: tmpDir,
          testMode: true,
          machine: store.voiceMachine,
        });
        const voiceMcpClient = createCliVoiceClient({
          dataDir: tmpDir,
          testMode: true,
        });
        const voiceHttp = createVoiceHttpHandler({ client: voiceHttpClient });
        const relayHub = await Effect.runPromise(createChatRelayHub());
        const mcpLayer = makeBlueboxRuntimeMcpLayer({
          store,
          voiceClient: voiceMcpClient,
          relayHub,
        });
        let baseUrl = "";
        const consoleApi = createLiveConsoleApiHandler({
          store,
          voiceClient: voiceMcpClient,
          relayHub,
          getBaseUrl: () => baseUrl,
        });

        const running = await Effect.runPromise(
          Effect.provide(
            startHttpMcpServer({
              host: "127.0.0.1",
              port: 0,
              skillFilePath: path.join(REPO_ROOT, "skills/bluebox/SKILL.md"),
              rawHandler: (req, res) => voiceHttp.handleHttp(req, res),
              upgradeHandler: (req, socket, head) => voiceHttp.handleUpgrade(req, socket, head),
              extraHandler: async (req) => {
                if (req.pathname.startsWith("/api/relay/")) {
                  const parsed = req.rawBody ? (JSON.parse(req.rawBody) as unknown) : undefined;
                  const out = await Effect.runPromise(
                    relayHub.handleHttpRequest({
                      method: req.method,
                      path: req.pathname,
                      headers: req.headers,
                      query: req.searchParams,
                      body: parsed,
                    }),
                  );
                  return {
                    status: out.status,
                    headers: { "content-type": "application/json; charset=utf-8", ...out.headers },
                    body: JSON.stringify(out.body),
                  };
                }
                return consoleApi(req);
              },
            }),
            mcpLayer,
          ),
        );
        baseUrl = running.url;

        try {
          const wellKnownSkill = await fetch(`${running.url}/.well-known/agent-skills/bluebox/SKILL.md`);
          expect(wellKnownSkill.status).toBe(200);
          expect(await wellKnownSkill.text()).toContain("Bluebox Agent Skill");

          const voicesRes = await fetch(`${running.url}/voices`);
          expect(voicesRes.status).toBe(200);

          const snapRes = await fetch(`${running.url}/api/console/snapshot`);
          const snapJson = (await snapRes.json()) as {
            readonly mode: string;
            readonly policy: { readonly keyring: { readonly keys: unknown[] } };
            readonly pairing: { readonly vault: { readonly tokens: unknown[] } };
          };
          expect(snapJson.mode).toBe("live");
          expect(snapJson.policy.keyring.keys.length).toBe(0);
          expect(snapJson.pairing.vault.tokens.length).toBe(0);

          const callerTurnPromise = fetch(`${running.url}/api/relay/caller`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${relayHub.callerKey}`,
            },
            body: JSON.stringify({ callId: "relay-e2e-1", heard: "Are you open on Sunday?" }),
          });
          const nextRes = await fetch(`${running.url}/api/relay/next?callId=relay-e2e-1&waitMs=2000`, {
            headers: { authorization: `Bearer ${relayHub.chatKey}` },
          });
          const nextJson = (await nextRes.json()) as { readonly pending: { readonly turnId: string } | null };
          expect(nextJson.pending?.turnId).toBeTruthy();

          const replyRes = await fetch(`${running.url}/api/relay/reply`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${relayHub.chatKey}`,
            },
            body: JSON.stringify({
              callId: "relay-e2e-1",
              turnId: nextJson.pending?.turnId,
              reply: "Yes, we are open from 9 AM to 5 PM.",
            }),
          });
          expect(replyRes.status).toBe(200);
          const callerFinal = (await (await callerTurnPromise).json()) as { readonly status: string; readonly reply: string };
          expect(callerFinal.status).toBe("replied");
          expect(callerFinal.reply).toContain("9 AM to 5 PM");

          const regRes = await fetch(`${running.url}/oauth/register`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              client_name: "e2e-agent",
              redirect_uris: ["http://127.0.0.1:9998/cb"],
              scope: "voice:read policy:read",
            }),
          });
          const clientId = String(((await regRes.json()) as { readonly client_id: string }).client_id);
          const verifier = "bluebox-serve-e2e-verifier-0123456789abcdef0123456789";
          const challenge = base64UrlEncode(sha256Bytes(verifier));
          const consentHtml = await (
            await fetch(
              `${running.url}/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent("http://127.0.0.1:9998/cb")}&response_type=code&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`,
            )
          ).text();
          const csrf = /name="csrf_token"\s+value="([^"]+)"/i.exec(consentHtml)?.[1] ?? "";
          const approveRes = await fetch(`${running.url}/oauth/authorize`, {
            method: "POST",
            redirect: "manual",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: `csrf_token=${encodeURIComponent(csrf)}&decision=approve`,
          });
          const code = new URL(approveRes.headers.get("location") ?? "").searchParams.get("code") ?? "";
          const tokenJson = (await (
            await fetch(`${running.url}/oauth/token`, {
              method: "POST",
              headers: { "content-type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({
                grant_type: "authorization_code",
                code,
                client_id: clientId,
                redirect_uri: "http://127.0.0.1:9998/cb",
                code_verifier: verifier,
              }).toString(),
            })
          ).json()) as { readonly access_token: string };

          const mcpRes = await fetch(`${running.url}/mcp`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              accept: "application/json, text/event-stream",
              authorization: `Bearer ${tokenJson.access_token}`,
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 7,
              method: "tools/call",
              params: { name: "voice_list", arguments: {} },
            }),
          });
          expect(mcpRes.status).toBe(200);
          expect(await mcpRes.text()).toContain("af_heart");

          await Effect.runPromise(store.voiceMachine.send({ type: "setDaemonStatus", nextStatus: "DaemonWarming" }));
          await Effect.runPromise(
            store.storeSecret(CARTESIA_API_KEY_SECRET_ID, "Cartesia Cloud API Key", "sk_car_test_console_check"),
          );
          const syncedSnap = (await (await fetch(`${running.url}/api/console/snapshot`)).json()) as {
            readonly voice: { readonly daemonStatus: string };
            readonly metadata: { readonly engines: readonly { readonly id: string; readonly ready: boolean }[] };
          };
          expect(syncedSnap.voice.daemonStatus).toBe("DaemonReady");
          expect(syncedSnap.metadata.engines.find((e) => e.id === "cartesia")?.ready).toBe(true);

          const postConsoleAction = async (action: string, payload: Record<string, unknown>) => {
            const res = await fetch(`${running.url}/api/console/action`, {
              method: "POST",
              headers: { "content-type": "application/json", "X-Bluebox-Console": "1" },
              body: JSON.stringify({ action, payload }),
            });
            expect(res.status).toBe(200);
            return (await res.json()) as {
              readonly call: { readonly calls: readonly { readonly callId: string; readonly status: string }[] };
            };
          };
          const afterPrep = await postConsoleAction("prepareCall", {
            mode: "Rehearsal",
            destination: "+14155550101",
            voiceId: "af_heart",
          });
          const createdCallId = afterPrep.call.calls[afterPrep.call.calls.length - 1]?.callId ?? "";
          expect(createdCallId.length).toBeGreaterThan(0);
          await postConsoleAction("approveAndDial", { callId: createdCallId });
          await postConsoleAction("simulateCallerTurn", { callId: createdCallId, text: "Hello there" });
          await postConsoleAction("sendRelayReply", { callId: createdCallId, text: "Hi, confirming your appointment." });
          await postConsoleAction("completeCall", { callId: createdCallId });
          const sqliteRow = await Effect.runPromise(store.getCallRecord(createdCallId));
          expect(sqliteRow?.status).toBe("CallCompleted");
          expect(sqliteRow?.turnCount).toBeGreaterThanOrEqual(3);
          expect(sqliteRow?.endedAt).toBeDefined();

          const clonedVoice = await Effect.runPromise(
            voiceMcpClient.cloneVoice({
              clip: new Uint8Array(128),
              name: "Console Delete Check",
              language: "en-US",
              access: "private",
              speakerConsent: true,
            }),
          );
          await Effect.runPromise(
            store.voiceMachine.send({
              type: "cloneVoice",
              voiceId: clonedVoice.id,
              name: clonedVoice.name,
              engine: "EngineQwenClone",
              language: "en-US",
              access: "VoicePrivate",
              speakerConsent: true,
            }),
          );
          await postConsoleAction("deleteVoice", { voiceId: clonedVoice.id });
          const remainingVoices = await Effect.runPromise(voiceMcpClient.listVoices());
          expect(remainingVoices.some((v) => v.id === clonedVoice.id)).toBe(false);
        } finally {
          await running.close();
        }
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
