import fs from "node:fs";
import path from "node:path";
import { DEFAULT_VOICE_ID } from "@bluebox/core";
import {
  jsonResponse,
  makeBlueboxRuntimeMcpLayer,
  startHttpMcpServer,
  tryParseJsonRecord,
  type HttpResponseSpec,
  type RawHttpRequest,
} from "@bluebox/mcp";
import { createChatRelayHub } from "@bluebox/phone";
import {
  CARTESIA_DEFAULT_VERSION,
  DEFAULT_VOICE_DAEMON_PORT,
  createVoiceDaemonSupervisor,
  createVoiceHttpHandler,
  type VoiceClient,
} from "@bluebox/voice";
import { Effect, Fiber } from "effect";
import { createLiveConsoleApiHandler } from "../console-api.ts";
import { createTelephonyStreamHandler } from "../telephony-streams.ts";
import {
  createCliVoiceClient,
  resolveDataDir,
  waitForShutdownSignal,
  withBlueboxStore,
} from "../context.ts";
import { defineCommand } from "../runner.ts";

function contentTypeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".ico":
      return "image/x-icon";
    case ".woff":
      return "font/woff";
    case ".woff2":
      return "font/woff2";
    case ".ttf":
      return "font/ttf";
    case ".wav":
      return "audio/wav";
    case ".json":
      return "application/json; charset=utf-8";
    case ".md":
      return "text/markdown; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

const BINARY_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".ico", ".woff", ".woff2", ".ttf", ".wav"]);

function tryServeStatic(consoleDir: string | undefined, request: RawHttpRequest): HttpResponseSpec | undefined {
  if (!consoleDir || !fs.existsSync(consoleDir)) {
    return undefined;
  }
  if (
    request.pathname === "/api" ||
    request.pathname.startsWith("/api/") ||
    request.pathname.startsWith("/oauth/") ||
    request.pathname === "/mcp"
  ) {
    return undefined;
  }
  const rel = request.pathname === "/" ? "index.html" : request.pathname.replace(/^\/+/, "");
  const resolvedRoot = path.resolve(consoleDir);
  const candidate = path.resolve(resolvedRoot, rel);
  if (candidate !== resolvedRoot && !candidate.startsWith(`${resolvedRoot}${path.sep}`)) {
    return undefined;
  }
  const candidateIsFile = fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  if (!candidateIsFile && path.extname(rel) !== "") {
    return undefined;
  }
  const target = candidateIsFile ? candidate : path.join(resolvedRoot, "index.html");
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    return undefined;
  }
  const contentType = contentTypeForPath(target);
  if (BINARY_EXTENSIONS.has(path.extname(target).toLowerCase())) {
    const bytes = fs.readFileSync(target);
    return {
      status: 200,
      headers: { "content-type": contentType },
      body: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    };
  }
  return {
    status: 200,
    headers: { "content-type": contentType },
    body: fs.readFileSync(target, "utf8"),
  };
}

function waitForVoiceWarmup(probeClient: VoiceClient, machineClient: VoiceClient): Effect.Effect<void> {
  return Effect.gen(function* () {
    for (let attempt = 0; attempt < 120; attempt++) {
      const health = yield* probeClient.health().pipe(Effect.catch(() => Effect.succeed(undefined)));
      if (health !== undefined && health.status !== "warming") {
        break;
      }
      yield* Effect.sleep("250 millis");
    }
    yield* machineClient.syncMachine().pipe(Effect.catch(() => Effect.void));
  });
}

export const serveCommand = defineCommand({
  name: "serve",
  summary: "Start the unified Bluebox daemon (Cartesia/OpenAI Voice API, Live Chat-Relay, OAuth 2.1 HTTP MCP, Console Airgap API, /SKILL.md, and Console SPA)",
  usage: "bluebox serve [--host 127.0.0.1] [--port 4290] [--voice-port 4291] [--data-dir ~/.bluebox] [--issuer <url>] [--spawn-voice] [--test-voice] [--console-dir <dir>] [--smoke] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory (default ~/.bluebox)" },
    host: { kind: "string", description: "Bind host (default 127.0.0.1)" },
    port: { kind: "string", short: "p", description: "Main HTTP/WS port (default 4290; 0 for ephemeral)" },
    "voice-port": { kind: "string", description: "Warm local voice daemon port (default 4291)" },
    issuer: { kind: "string", description: "Public OAuth issuer URL (e.g. Tailscale/Cloudflare Tunnel URL)" },
    "spawn-voice": { kind: "boolean", description: "Spawn and supervise the warm local Python voice daemon" },
    "test-voice": { kind: "boolean", description: "Use deterministic in-process WAV/STT engine (for offline dev/tests)" },
    "console-dir": { kind: "string", description: "Static directory for built apps/console/dist" },
    smoke: { kind: "boolean", description: "Start server, verify /health, /SKILL.md, /tts/bytes, Console API, and /mcp, then shut down cleanly" },
  },
  run: async ({ flags }, ctx) => {
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const host = flags.host ?? "127.0.0.1";
    const parsedPort = flags.port !== undefined ? Number.parseInt(flags.port, 10) : 4290;
    const port = Number.isFinite(parsedPort) ? parsedPort : 4290;
    const parsedVoicePort = flags["voice-port"] !== undefined ? Number.parseInt(flags["voice-port"], 10) : DEFAULT_VOICE_DAEMON_PORT;
    const voicePort = Number.isFinite(parsedVoicePort) ? parsedVoicePort : DEFAULT_VOICE_DAEMON_PORT;

    const monorepoSkill = path.join(ctx.rootDir, "skills/bluebox/SKILL.md");
    const packagedSkill = path.join(ctx.rootDir, "SKILL.md");
    const skillFilePath = fs.existsSync(monorepoSkill) ? monorepoSkill : packagedSkill;
    const monorepoConsole = path.join(ctx.rootDir, "apps/console/dist");
    const packagedConsole = path.join(ctx.rootDir, "console");
    const defaultConsoleDist = fs.existsSync(monorepoConsole) ? monorepoConsole : packagedConsole;
    const consoleDir = flags["console-dir"] ?? (fs.existsSync(defaultConsoleDist) ? defaultConsoleDist : undefined);

    return withBlueboxStore(dataDir, async (store) => {
      const supervisor = flags["spawn-voice"] && !flags["test-voice"]
        ? createVoiceDaemonSupervisor({
            host: "127.0.0.1",
            port: voicePort,
            dataDir,
            machine: store.voiceMachine,
          })
        : undefined;

      if (supervisor) {
        await Effect.runPromise(supervisor.start());
      }

      const voiceClientForHttp = createCliVoiceClient({
        dataDir,
        voiceHost: "127.0.0.1",
        voicePort,
        testMode: flags["test-voice"],
        machine: store.voiceMachine,
      });
      const voiceClientForMcp = createCliVoiceClient({
        dataDir,
        voiceHost: "127.0.0.1",
        voicePort,
        testMode: flags["test-voice"],
      });

      const voiceHttpHandler = createVoiceHttpHandler({
        client: voiceClientForHttp,
        daemonBaseUrl: `http://127.0.0.1:${String(voicePort)}`,
      });

      const relayHub = await Effect.runPromise(createChatRelayHub());
      const mcpLayer = makeBlueboxRuntimeMcpLayer({
        store,
        voiceClient: voiceClientForMcp,
        relayHub,
      });

      let boundUrl = `http://${host}:${String(port)}`;
      const consoleApiHandler = createLiveConsoleApiHandler({
        store,
        voiceClient: voiceClientForMcp,
        relayHub,
        getBaseUrl: () => boundUrl,
      });
      const telephonyStreams = createTelephonyStreamHandler({
        store,
        voiceClient: voiceClientForMcp,
        relayHub,
        getBaseUrl: () => boundUrl,
      });

      const running = await Effect.runPromise(
        Effect.provide(
          startHttpMcpServer({
            host,
            port,
            ...(flags.issuer ? { issuer: flags.issuer } : {}),
            skillFilePath,
            rawHandler: (req, res) => voiceHttpHandler.handleHttp(req, res),
            upgradeHandler: (req, socket, head) =>
              telephonyStreams.handleUpgrade(req, socket, head) || voiceHttpHandler.handleUpgrade(req, socket, head),
            extraHandler: async (request: RawHttpRequest) => {
              const telephonyResp = telephonyStreams.handleHttp(request);
              if (telephonyResp !== undefined) {
                return telephonyResp;
              }
              if (
                request.pathname === "/api/relay/caller" ||
                request.pathname === "/api/relay/next" ||
                request.pathname === "/api/relay/reply"
              ) {
                const body = request.rawBody.trim().length > 0 ? tryParseJsonRecord(request.rawBody) : undefined;
                const relayResp = await Effect.runPromise(
                  relayHub.handleHttpRequest({
                    method: request.method,
                    path: request.pathname,
                    headers: request.headers,
                    query: request.searchParams,
                    body,
                  }),
                );
                return jsonResponse(relayResp.status, relayResp.body, relayResp.headers);
              }
              const consoleResp = await consoleApiHandler(request);
              if (consoleResp !== undefined) {
                return consoleResp;
              }
              return tryServeStatic(consoleDir, request);
            },
          }),
          mcpLayer,
        ),
      );
      boundUrl = running.url;

      let warmupFiber: Fiber.Fiber<void> | undefined;
      const shutdown = async () => {
        if (warmupFiber) {
          await Effect.runPromise(Fiber.interrupt(warmupFiber));
        }
        await running.close();
        if (supervisor) {
          await Effect.runPromise(supervisor.stop().pipe(Effect.catch(() => Effect.void)));
        }
      };

      if (flags.smoke) {
        try {
          if (supervisor) {
            await Effect.runPromise(waitForVoiceWarmup(voiceClientForMcp, voiceClientForHttp));
          }
          const healthRes = await fetch(`${running.url}/health`);
          const skillRes = await fetch(`${running.url}/SKILL.md`);
          const oauthRes = await fetch(`${running.url}/.well-known/oauth-authorization-server`);
          const mcpChallengeRes = await fetch(`${running.url}/mcp`, { method: "POST", body: "{}" });
          const snapshotRes = await fetch(`${running.url}/api/console/snapshot`, {
            headers: { accept: "application/json" },
          });
          const actionForbiddenRes = await fetch(`${running.url}/api/console/action`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "setRequireDisclosure", payload: { required: true } }),
          });
          const actionOkRes = await fetch(`${running.url}/api/console/action`, {
            method: "POST",
            headers: { "content-type": "application/json", "X-Bluebox-Console": "1" },
            body: JSON.stringify({ action: "addAllowlistNumber", payload: { destination: "+14155550101" } }),
          });
          const ttsRes = await fetch(`${running.url}/tts/bytes`, {
            method: "POST",
            headers: { "content-type": "application/json", "Cartesia-Version": CARTESIA_DEFAULT_VERSION },
            body: JSON.stringify({
              model_id: "paradee-8m",
              transcript: "Bluebox smoke verification.",
              voice: { mode: "id", id: DEFAULT_VOICE_ID },
              output_format: { container: "wav", encoding: "pcm_s16le", sample_rate: 24000 },
            }),
          });
          const ttsBytes = ttsRes.ok ? new Uint8Array(await ttsRes.arrayBuffer()) : new Uint8Array();
          const healthJson = (await healthRes.json()) as Record<string, unknown>;
          const snapshotJson = snapshotRes.ok ? ((await snapshotRes.json()) as Record<string, unknown>) : {};
          const ok =
            healthRes.ok &&
            skillRes.ok &&
            oauthRes.ok &&
            mcpChallengeRes.status === 401 &&
            snapshotRes.ok &&
            snapshotJson.mode === "live" &&
            actionForbiddenRes.status === 403 &&
            actionOkRes.ok &&
            ttsRes.ok &&
            ttsBytes.byteLength > 44;

          const smokeData = {
            url: running.url,
            port: running.port,
            health: healthJson,
            skillStatus: skillRes.status,
            oauthStatus: oauthRes.status,
            mcpChallengeStatus: mcpChallengeRes.status,
            consoleSnapshotMode: snapshotJson.mode,
            consoleCsrfBlockedStatus: actionForbiddenRes.status,
            consoleActionStatus: actionOkRes.status,
            ttsStatus: ttsRes.status,
            ttsByteLength: ttsBytes.byteLength,
          };
          return ok
            ? {
                ok: true,
                data: smokeData,
                lines: [
                  `Verified Bluebox daemon at ${running.url}`,
                  `  /health=${String(healthRes.status)} /SKILL.md=${String(skillRes.status)} /tts/bytes=${String(ttsRes.status)} (${String(ttsBytes.byteLength)}B) /api/console/snapshot=live /mcp=${String(mcpChallengeRes.status)}`,
                ],
              }
            : { ok: false, message: "Bluebox serve smoke check failed", data: smokeData };
        } finally {
          await shutdown();
        }
      }

      if (supervisor) {
        warmupFiber = Effect.runFork(waitForVoiceWarmup(voiceClientForMcp, voiceClientForHttp));
      }

      ctx.io.writeOut(`Bluebox daemon listening on ${running.url}\n`);
      ctx.io.writeOut(`  Landing Page:   ${running.url}/\n`);
      ctx.io.writeOut(`  Console Airgap: ${running.url}/console\n`);
      ctx.io.writeOut(`  Cartesia Voice: ${running.url}/tts/bytes (WS: /tts/websocket, /stt/websocket)\n`);
      ctx.io.writeOut(`  MCP OAuth 2.1:  ${running.url}/mcp\n`);
      ctx.io.writeOut(`  Agent Skill:    ${running.url}/SKILL.md\n`);
      ctx.io.writeOut(`  Chat Relay:     ${running.url}/api/relay/{caller,next,reply}\n`);
      ctx.io.writeOut(`  Telephony WS:   ${running.url}/api/telephony/{twiml,texml,stream}\n`);
      await waitForShutdownSignal();
      await shutdown();
      return { ok: true, data: { url: running.url, stopped: true } };
    });
  },
});
