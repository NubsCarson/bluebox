import fs from "node:fs";
import path from "node:path";
import type { HttpResponseSpec, RawHttpRequest } from "@bluebox/mcp";
import type { VoiceClient } from "@bluebox/voice";
import { defineCommand, parsePortFlag } from "../runner.ts";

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
const SPA_HTML_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

function staticHeadersForFile(filePath: string): Readonly<Record<string, string>> {
  const ext = path.extname(filePath).toLowerCase();
  const base: Record<string, string> = {
    "content-type": contentTypeForPath(filePath),
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
  };
  if (ext === ".html") {
    base["content-security-policy"] = SPA_HTML_CSP;
    base["cache-control"] = "no-cache";
  } else if (ext === ".svg") {
    base["content-security-policy"] = SVG_CSP;
  }
  return base;
}

function isContainedPath(realRoot: string, candidatePath: string): boolean {
  return candidatePath === realRoot || candidatePath.startsWith(`${realRoot}${path.sep}`);
}

function resolveContainedFile(realRoot: string, candidate: string): string | undefined {
  if (!fs.existsSync(candidate)) return undefined;
  let realTarget: string;
  try {
    realTarget = fs.realpathSync(candidate);
  } catch {
    return undefined;
  }
  if (!isContainedPath(realRoot, realTarget)) {
    return undefined;
  }
  try {
    return fs.statSync(realTarget).isFile() ? realTarget : undefined;
  } catch {
    return undefined;
  }
}

function pathEntryExists(targetPath: string): boolean {
  try {
    fs.lstatSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

export function tryServeStatic(
  consoleDir: string | undefined,
  request: Pick<RawHttpRequest, "pathname" | "method">,
): HttpResponseSpec | undefined {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return undefined;
  }
  if (!consoleDir || !fs.existsSync(consoleDir)) {
    return undefined;
  }
  if (
    request.pathname === "/api" ||
    request.pathname.startsWith("/api/") ||
    request.pathname === "/oauth" ||
    request.pathname.startsWith("/oauth/") ||
    request.pathname === "/mcp" ||
    request.pathname === "/.well-known" ||
    request.pathname.startsWith("/.well-known/")
  ) {
    return undefined;
  }
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(request.pathname);
  } catch {
    return undefined;
  }
  if (decodedPath.includes("\0")) {
    return undefined;
  }
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(consoleDir);
  } catch {
    return undefined;
  }
  const rel = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
  const candidate = path.resolve(realRoot, rel);
  if (!isContainedPath(realRoot, candidate)) {
    return undefined;
  }
  const candidateExists = pathEntryExists(candidate);
  const containedCandidate = candidateExists ? resolveContainedFile(realRoot, candidate) : undefined;
  if (candidateExists && !containedCandidate) {
    return undefined;
  }
  if (!containedCandidate && path.extname(rel) !== "") {
    return undefined;
  }
  const target = containedCandidate ?? resolveContainedFile(realRoot, path.join(realRoot, "index.html"));
  if (!target) {
    return undefined;
  }
  const headers = staticHeadersForFile(target);
  if (method === "HEAD") {
    return { status: 200, headers, body: "" };
  }
  if (BINARY_EXTENSIONS.has(path.extname(target).toLowerCase())) {
    const bytes = fs.readFileSync(target);
    return {
      status: 200,
      headers,
      body: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    };
  }
  return {
    status: 200,
    headers,
    body: fs.readFileSync(target, "utf8"),
  };
}

async function runServeSmokeVerification(params: {
  readonly url: string;
  readonly port: number;
  readonly cartesiaVersion: string;
  readonly defaultVoiceId: string;
  readonly consoleKey: string;
}) {
  const healthRes = await fetch(`${params.url}/health`);
  const skillRes = await fetch(`${params.url}/SKILL.md`);
  const oauthRes = await fetch(`${params.url}/.well-known/oauth-authorization-server`);
  const mcpChallengeRes = await fetch(`${params.url}/mcp`, { method: "POST", body: "{}" });
  const snapshotRes = await fetch(`${params.url}/api/console/snapshot`, {
    headers: { accept: "application/json", "X-Bluebox-Console": params.consoleKey },
  });
  const snapshotJson = snapshotRes.ok ? ((await snapshotRes.json()) as Record<string, unknown>) : {};
  const { requireDisclosure } = (snapshotJson.policy ?? {}) as { readonly requireDisclosure?: boolean };
  const actionForbiddenRes = await fetch(`${params.url}/api/console/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "setRequireDisclosure", payload: { required: requireDisclosure } }),
  });
  const actionOkRes = await fetch(`${params.url}/api/console/action`, {
    method: "POST",
    headers: { "content-type": "application/json", "X-Bluebox-Console": params.consoleKey },
    body: JSON.stringify({ action: "setRequireDisclosure", payload: { required: requireDisclosure } }),
  });
  const ttsRes = await fetch(`${params.url}/tts/bytes`, {
    method: "POST",
    headers: { "content-type": "application/json", "Cartesia-Version": params.cartesiaVersion },
    body: JSON.stringify({
      model_id: "paradee-8m",
      transcript: "Bluebox smoke verification.",
      voice: { mode: "id", id: params.defaultVoiceId },
      output_format: { container: "wav", encoding: "pcm_s16le", sample_rate: 24000 },
    }),
  });
  const ttsBytes = ttsRes.ok ? new Uint8Array(await ttsRes.arrayBuffer()) : new Uint8Array();
  const healthJson = (await healthRes.json()) as Record<string, unknown>;
  const ok =
    healthRes.ok &&
    skillRes.ok &&
    oauthRes.ok &&
    mcpChallengeRes.status === 401 &&
    snapshotRes.ok &&
    snapshotJson.mode === "live" &&
    actionForbiddenRes.status === 401 &&
    actionOkRes.ok &&
    ttsRes.ok &&
    ttsBytes.byteLength > 44;

  const smokeData = {
    url: params.url,
    port: params.port,
    health: healthJson,
    skillStatus: skillRes.status,
    oauthStatus: oauthRes.status,
    mcpChallengeStatus: mcpChallengeRes.status,
    consoleSnapshotMode: snapshotJson.mode,
    consoleLockedStatus: actionForbiddenRes.status,
    consoleActionStatus: actionOkRes.status,
    ttsStatus: ttsRes.status,
    ttsByteLength: ttsBytes.byteLength,
  };
  return ok
    ? {
        ok: true as const,
        data: smokeData,
        lines: [
          `Verified Bluebox daemon at ${params.url}`,
          `  /health=${String(healthRes.status)} /SKILL.md=${String(skillRes.status)} /tts/bytes=${String(ttsRes.status)} (${String(ttsBytes.byteLength)}B) /api/console/snapshot=live /mcp=${String(mcpChallengeRes.status)}`,
        ],
      }
    : { ok: false as const, message: "Bluebox serve smoke check failed", data: smokeData };
}

function validateIssuerUrl(raw: string | undefined): { readonly ok: true; readonly url?: string } | { readonly ok: false; readonly message: string } {
  if (raw === undefined || raw.trim() === "") {
    return { ok: true };
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { ok: false, message: `Invalid --issuer URL "${raw}".` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, message: `--issuer URL must use http:// or https:// (got "${parsed.protocol}").` };
  }
  return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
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
    "spawn-voice": { kind: "boolean", description: "Start the local Python voice worker, and start it again when it stops (up to 5 times in a row)" },
    "test-voice": { kind: "boolean", description: "Use deterministic in-process WAV/STT engine (for offline dev/tests, without the streaming WebSockets)" },
    "console-dir": { kind: "string", description: "Static directory for built apps/console/dist" },
    smoke: { kind: "boolean", description: "Start server, verify /health, /SKILL.md, /tts/bytes, Console API, and /mcp, then shut down cleanly" },
  },
  run: async ({ flags }, ctx) => {
    const portCheck = parsePortFlag(flags.port, 4290, { allowZero: true, flagName: "--port" });
    if (!portCheck.ok) {
      return { ok: false, exitCode: 2, message: portCheck.message };
    }
    const voicePortCheck = parsePortFlag(flags["voice-port"], 4291, { allowZero: false, flagName: "--voice-port" });
    if (!voicePortCheck.ok) {
      return { ok: false, exitCode: 2, message: voicePortCheck.message };
    }
    if (process.env.BLUEBOX_MODE?.trim().toLowerCase() === "hosted") {
      return {
        ok: false,
        exitCode: 2,
        message:
          "bluebox serve is for one person on their own computer and has no hosted mode. The hosted service is a separate program in apps/cloud. Unset BLUEBOX_MODE to start.",
      };
    }
    const issuerCheck = validateIssuerUrl(flags.issuer);
    if (!issuerCheck.ok) {
      return { ok: false, exitCode: 2, message: issuerCheck.message };
    }

    const [
      { DEFAULT_VOICE_ID, tryParseJsonRecord },
      { captureBlueboxMcpLayer, jsonResponse, makeBlueboxRuntimeMcpLayer, startHttpMcpServer },
      { createApprovalDesk, createChatRelayHub },
      { CARTESIA_DEFAULT_VERSION, createVoiceDaemonSupervisor, createVoiceHttpHandler },
      { Effect, Fiber },
      { createLiveCallBrain },
      { createLiveConsoleApiHandler, loadConsoleKey, refuseStranger },
      { describeSwitchOff, keepLinked, switchOffLink },
      { publishRelay },
      { createTelephonyStreamHandler },
      { createCliTransports, createCliVoiceClient, resolveDataDir, waitForShutdownSignal, withBlueboxStore },
    ] = await Promise.all([
      import("@bluebox/core"),
      import("@bluebox/mcp"),
      import("@bluebox/phone"),
      import("@bluebox/voice"),
      import("effect"),
      import("./brain.ts"),
      import("../console-api.ts"),
      import("../link-client.ts"),
      import("../relay.ts"),
      import("../telephony-streams.ts"),
      import("../context.ts"),
    ]);

    const waitForVoiceWarmup = (probeClient: VoiceClient, machineClient: VoiceClient) =>
      Effect.gen(function* () {
        for (let attempt = 0; attempt < 120; attempt++) {
          const health = yield* probeClient.health().pipe(Effect.catch(() => Effect.succeed(undefined)));
          if (health !== undefined && health.status !== "warming") {
            break;
          }
          yield* Effect.sleep("250 millis");
        }
        yield* machineClient.syncMachine().pipe(Effect.catch(() => Effect.void));
      });

    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const host = flags.host ?? "127.0.0.1";
    const port = portCheck.value;
    const voicePort = voicePortCheck.value;
    const publicIssuer = issuerCheck.url;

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

      let warmupFiber: ReturnType<typeof Effect.runFork<void, never>> | undefined;
      let watchFiber: typeof warmupFiber;
      let running: { readonly url: string; readonly port: number; readonly close: () => Promise<void> } | undefined;
      let telephonyClose: (() => Promise<void>) | undefined;
      let link: ReturnType<typeof keepLinked> | undefined;
      let withdrawRelay: (() => void) | undefined;
      let shutdownCompleted = false;

      const shutdown = async () => {
        if (shutdownCompleted) return;
        shutdownCompleted = true;
        await link?.close();
        withdrawRelay?.();
        for (const fiber of [watchFiber, warmupFiber]) {
          if (fiber) await Effect.runPromise(Fiber.interrupt(fiber).pipe(Effect.catch(() => Effect.void)));
        }
        if (telephonyClose) {
          await telephonyClose().catch(() => undefined);
        }
        if (running) {
          await running.close().catch(() => undefined);
        }
        if (supervisor) {
          await Effect.runPromise(supervisor.stop().pipe(Effect.catch(() => Effect.void)));
        }
      };

      try {
        const logLine = (line: string) => {
          if (ctx.json) {
            ctx.io.writeErr(line);
          } else {
            ctx.io.writeOut(line);
          }
        };
        if (supervisor) {
          const failure = await Effect.runPromise(
            supervisor.start().pipe(Effect.as(""), Effect.catch((err) => Effect.succeed(err.reason))),
          );
          if (failure === "") {
            watchFiber = Effect.runFork(supervisor.keepRunning((line) => logLine(`${line}\n`)));
          } else {
            logLine(`Voice is off: ${failure}\n  Run the install line again, or from the source: bash packages/voice/native/setup-voice-env.sh. Then start this command again. Everything else works.\n`);
          }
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
        const approvals = (ctx.makeApprovalDesk ?? createApprovalDesk)(store);
        const transports = createCliTransports(dataDir, voiceClientForMcp);
        const mcpLayer = makeBlueboxRuntimeMcpLayer({
          store,
          voiceClient: voiceClientForMcp,
          relayHub,
          brain: await createLiveCallBrain(),
          approvals,
          transports,
        });

        let boundUrl = `http://${host}:${String(port)}`;
        const getPublicBaseUrl = () => publicIssuer ?? boundUrl;
        const consoleApiHandler = createLiveConsoleApiHandler({
          store,
          voiceClient: voiceClientForMcp,
          relayHub,
          approvals,
          transports,
          getBaseUrl: getPublicBaseUrl,
          link: {
            view: () => link?.view() ?? null,
            switchOff: async () => describeSwitchOff(await switchOffLink(dataDir)).join(" "),
          },
        });
        const telephonyStreams = createTelephonyStreamHandler({
          store,
          voiceClient: voiceClientForMcp,
          relayHub,
          getBaseUrl: getPublicBaseUrl,
          onEvent: (line) => logLine(`${line}\n`),
        });
        telephonyClose = telephonyStreams.close;

        running = await Effect.runPromise(
          Effect.provide(
            startHttpMcpServer({
              host,
              port,
              ...(publicIssuer ? { issuer: publicIssuer } : {}),
              skillFilePath,
              rawHandler: async (req, res, isPairedToken) =>
                (await voiceHttpHandler.handleHttp(req, res, isPairedToken)) || refuseStranger(req, res),
              upgradeHandler: (req, socket, head, isPairedToken) =>
                telephonyStreams.handleUpgrade(req, socket, head) ||
                voiceHttpHandler.handleUpgrade(req, socket, head, isPairedToken),
              extraHandler: async (request: RawHttpRequest) => {
                const telephonyResp = telephonyStreams.handleHttp(request);
                if (telephonyResp !== undefined) {
                  return telephonyResp;
                }
                if (request.pathname.startsWith("/api/relay/")) {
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
                  return jsonResponse(relayResp.status, relayResp.body, {
                    ...relayResp.headers,
                    "x-content-type-options": "nosniff",
                  });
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
        withdrawRelay = publishRelay(dataDir, running.url, relayHub);

        if (flags.smoke) {
          if (supervisor) {
            await Effect.runPromise(waitForVoiceWarmup(voiceClientForMcp, voiceClientForHttp));
          }
          const smokeResult = await runServeSmokeVerification({
            url: running.url,
            port: running.port,
            cartesiaVersion: CARTESIA_DEFAULT_VERSION,
            defaultVoiceId: DEFAULT_VOICE_ID,
            consoleKey: loadConsoleKey(dataDir),
          });
          return smokeResult;
        }

        if (supervisor) {
          warmupFiber = Effect.runFork(waitForVoiceWarmup(voiceClientForMcp, voiceClientForHttp));
        }

        logLine(`Bluebox daemon listening on ${running.url}\n`);
        logLine(`  Landing Page:   ${running.url}/\n`);
        logLine(`  Control Panel:  run "bluebox console" on this computer\n`);
        logLine(`  Cartesia Voice: ${running.url}/tts/bytes${voiceClientForHttp.mode === "daemon" ? " (WS: /tts/websocket, /stt/websocket)" : ""}\n`);
        logLine(`  MCP OAuth 2.1:  ${running.url}/mcp\n`);
        logLine(`  Agent Skill:    ${running.url}/SKILL.md\n`);
        logLine(`  Chat Relay:     ${running.url}/api/relay/{caller,next,reply}\n`);
        logLine(`  Telephony WS:   ${getPublicBaseUrl()}/api/telephony/{twiml,texml,stream}\n`);
        link = keepLinked({
          dataDir,
          tools: await Effect.runPromise(Effect.provide(captureBlueboxMcpLayer(), mcpLayer)),
          say: (line) => logLine(`${line}\n`),
        });
        await waitForShutdownSignal();
        return { ok: true, data: { url: running.url, publicUrl: getPublicBaseUrl(), stopped: true } };
      } finally {
        await shutdown();
      }
    });
  },
});
