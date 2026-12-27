import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { CallBrain } from "@bluebox/phone";
import { defineCommand, parsePortFlag } from "../runner.ts";

export type BrainBackendKind = "custom" | "eliza" | "mlx-lm" | "ollama" | "lm-studio" | "chat-relay";

export interface DiscoveredBrain {
  readonly kind: BrainBackendKind;
  readonly label: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly hasApiKey?: boolean;
}

export interface BrainProbeEntry {
  readonly kind: BrainBackendKind;
  readonly label: string;
  readonly url: string;
  readonly reachable: boolean;
  readonly model?: string;
}

export interface DiscoverBrainOptions {
  readonly explicitUrl?: string;
  readonly explicitModel?: string;
  readonly timeoutMs?: number;
}

export const DEFAULT_LOCAL_MLX_MODEL = "mlx-community/Llama-3.2-3B-Instruct-4bit";
export const DEFAULT_LOCAL_MLX_PORT = 4292;

const DEFAULT_BRAIN_REPLY_TIMEOUT_MS = 20_000;

interface OpenAiModelList {
  readonly data?: readonly { readonly id?: string }[];
  readonly models?: readonly { readonly name?: string; readonly id?: string }[];
}

export function validateBrainUrl(
  raw: string,
): { readonly ok: true; readonly url: string } | { readonly ok: false; readonly message: string } {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: false, message: "Brain URL must be non-empty." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: `Invalid brain URL "${raw}".` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, message: `Brain URL must use http:// or https:// (got "${parsed.protocol}").` };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "0.0.0.0" ||
    host === "::" ||
    host.startsWith("169.254.") ||
    host.startsWith("fe80:") ||
    host === "fd00:ec2::254" ||
    host === "metadata.google.internal" ||
    host === "metadata.goog"
  ) {
    return { ok: false, message: `Brain URL host "${parsed.hostname}" is blocked (link-local/metadata range).` };
  }
  return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
}

function readBrainKey(kind: BrainBackendKind): string | undefined {
  if (kind === "custom") return process.env.BLUEBOX_LLM_API_KEY?.trim();
  return kind === "eliza" ? process.env.ELIZA_API_KEY?.trim() : undefined;
}

function brainHeaders(kind: BrainBackendKind): Record<string, string> {
  const apiKey = readBrainKey(kind);
  return apiKey ? { authorization: `Bearer ${apiKey}` } : {};
}

async function probeJsonEndpoint(url: string, timeoutMs: number, kind: BrainBackendKind): Promise<Record<string, unknown> | undefined> {
  const checked = validateBrainUrl(url);
  if (!checked.ok) return undefined;
  try {
    const res = await fetch(checked.url, {
      headers: { accept: "application/json", ...brainHeaders(kind) },
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return undefined;
    const text = await res.text();
    const parsed = JSON.parse(text) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return undefined;
  }
}

function firstModelId(payload: Record<string, unknown> | undefined, fallback: string): string {
  const list = payload as OpenAiModelList | undefined;
  const fromData = list?.data?.[0]?.id;
  if (typeof fromData === "string" && fromData.trim() !== "") return fromData.trim();
  const fromModels = list?.models?.[0]?.id ?? list?.models?.[0]?.name;
  if (typeof fromModels === "string" && fromModels.trim() !== "") return fromModels.trim();
  return fallback;
}

function normalizeOpenAiBase(raw: string): string {
  const checked = validateBrainUrl(raw);
  if (!checked.ok) {
    throw new Error(checked.message);
  }
  return checked.url.endsWith("/v1") ? checked.url : `${checked.url}/v1`;
}

export async function discoverLiveBrain(
  options: DiscoverBrainOptions = {},
): Promise<{ readonly selected: DiscoveredBrain; readonly probes: readonly BrainProbeEntry[] }> {
  const timeoutMs = options.timeoutMs ?? 900;
  const probes: BrainProbeEntry[] = [];

  const explicitUrl = options.explicitUrl ?? process.env.BLUEBOX_LLM_URL;
  const explicitModel = options.explicitModel ?? process.env.BLUEBOX_LLM_MODEL;

  if (explicitUrl && explicitUrl.trim() !== "") {
    const baseUrl = normalizeOpenAiBase(explicitUrl);
    const payload = await probeJsonEndpoint(`${baseUrl}/models`, timeoutMs, "custom");
    const model = explicitModel && explicitModel.trim() !== "" ? explicitModel.trim() : firstModelId(payload, DEFAULT_LOCAL_MLX_MODEL);
    probes.push({ kind: "custom", label: "Custom LLM", url: baseUrl, reachable: payload !== undefined, model });
    return {
      selected: {
        kind: "custom",
        label: "Custom OpenAI-compatible LLM",
        baseUrl,
        model,
        hasApiKey: Boolean(readBrainKey("custom")),
      },
      probes,
    };
  }

  const rawElizaBase = (process.env.ELIZA_API_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
  const elizaCheck = validateBrainUrl(rawElizaBase);
  const elizaBase = elizaCheck.ok ? elizaCheck.url : "";

  const localCandidates: readonly {
    readonly kind: "mlx-lm" | "ollama" | "lm-studio";
    readonly label: string;
    readonly baseUrl: string;
    readonly fallbackModel: string;
  }[] = [
    { kind: "mlx-lm", label: "Local MLX-LM (:4292)", baseUrl: "http://127.0.0.1:4292/v1", fallbackModel: DEFAULT_LOCAL_MLX_MODEL },
    { kind: "ollama", label: "Ollama (:11434)", baseUrl: "http://127.0.0.1:11434/v1", fallbackModel: "llama3.2:3b" },
    { kind: "lm-studio", label: "LM Studio (:1234)", baseUrl: "http://127.0.0.1:1234/v1", fallbackModel: "local-model" },
  ];

  const [elizaProbe, ...candidatePayloads] = await Promise.all([
    elizaBase !== "" ? probeJsonEndpoint(`${elizaBase}/api/agents`, timeoutMs, "eliza") : Promise.resolve(undefined),
    ...localCandidates.map((candidate) => probeJsonEndpoint(`${candidate.baseUrl}/models`, timeoutMs, candidate.kind)),
  ]);

  probes.push({ kind: "eliza", label: "ElizaOS v4", url: rawElizaBase, reachable: elizaProbe !== undefined });
  if (elizaProbe !== undefined && elizaBase !== "") {
    return {
      selected: {
        kind: "eliza",
        label: "ElizaOS v4 Runtime",
        baseUrl: elizaBase,
        model: explicitModel ?? "eliza-runtime",
        hasApiKey: Boolean(readBrainKey("eliza")),
      },
      probes,
    };
  }

  let selectedCandidate: DiscoveredBrain | undefined;
  for (let i = 0; i < localCandidates.length; i += 1) {
    const candidate = localCandidates[i];
    if (!candidate) continue;
    const payload = candidatePayloads[i];
    const model = explicitModel ?? firstModelId(payload, candidate.fallbackModel);
    const hasChatModel = payload !== undefined && !/embed|bge-|nomic-embed/i.test(model);
    probes.push({
      kind: candidate.kind,
      label: candidate.label,
      url: candidate.baseUrl,
      reachable: hasChatModel,
      ...(hasChatModel ? { model } : {}),
    });
    if (hasChatModel && selectedCandidate === undefined) {
      selectedCandidate = {
        kind: candidate.kind,
        label: candidate.label,
        baseUrl: candidate.baseUrl,
        model,
      };
    }
  }

  if (selectedCandidate !== undefined) {
    return { selected: selectedCandidate, probes };
  }

  probes.push({ kind: "chat-relay", label: "Agent Chat-Relay (SKILL.md / MCP)", url: "http://127.0.0.1:4290/api/relay", reachable: true });
  return {
    selected: {
      kind: "chat-relay",
      label: "Agent Chat-Relay (SKILL.md / MCP)",
      baseUrl: "http://127.0.0.1:4290",
      model: "agent-relay",
    },
    probes,
  };
}

export interface ChatTurnMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export async function generateBrainReply(
  brain: DiscoveredBrain,
  systemPrompt: string,
  history: readonly ChatTurnMessage[],
  maxTokens = 64,
  timeoutMs = DEFAULT_BRAIN_REPLY_TIMEOUT_MS,
): Promise<{ readonly spoken: string; readonly endCall: boolean; readonly latencyMs: number }> {
  const checked = validateBrainUrl(brain.baseUrl);
  if (!checked.ok) {
    throw new Error(checked.message);
  }
  const t0 = performance.now();
  const headers = { "content-type": "application/json", ...brainHeaders(brain.kind) };
  const signal = AbortSignal.timeout(Math.max(100, timeoutMs));

  if (brain.kind === "eliza") {
    const lastUser = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
    const res = await fetch(`${checked.url}/api/messaging/submit`, {
      method: "POST",
      headers,
      redirect: "error",
      signal,
      body: JSON.stringify({
        text: lastUser,
        system: systemPrompt,
        source: "bluebox",
      }),
    });
    if (!res.ok) {
      throw new Error(`ElizaOS brain HTTP ${String(res.status)}`);
    }
    const payload = (await res.json()) as Record<string, unknown>;
    const candidate = payload.text ?? payload.reply ?? payload.content;
    const rawText = typeof candidate === "string" ? candidate.trim() : "";
    return formatReplyOutput(rawText, t0);
  }

  const res = await fetch(`${checked.url}/chat/completions`, {
    method: "POST",
    headers,
    redirect: "error",
    signal,
    body: JSON.stringify({
      model: brain.model,
      messages: [{ role: "system", content: systemPrompt }, ...history],
      max_tokens: maxTokens,
      temperature: 0.72,
    }),
  });
  if (!res.ok) {
    const { scrubSecrets } = await import("@bluebox/core");
    const errText = scrubSecrets((await res.text()).slice(0, 300)).text;
    throw new Error(`Local brain HTTP ${String(res.status)}: ${errText}`);
  }
  const data = (await res.json()) as {
    readonly choices?: readonly { readonly message?: { readonly content?: string } }[];
  };
  const raw = String(data.choices?.[0]?.message?.content ?? "").trim();
  return formatReplyOutput(raw, t0);
}

function formatReplyOutput(
  raw: string,
  startedAt: number,
): { readonly spoken: string; readonly endCall: boolean; readonly latencyMs: number } {
  const endCall = raw.includes("[END_CALL]");
  const spoken = raw
    .replace(/\[END_CALL\]/g, "")
    .replace(/[*_`~#]/g, "")
    .replace(/,\s*\./g, ".")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 320);
  return {
    spoken,
    endCall,
    latencyMs: Math.round(performance.now() - startedAt),
  };
}

export async function createLiveCallBrain(options: DiscoverBrainOptions = {}): Promise<CallBrain> {
  const [{ toErrorMessage }, { CallBrainError, NO_BRAIN_MESSAGE }, { Effect }] = await Promise.all([
    import("@bluebox/core"),
    import("@bluebox/phone"),
    import("effect"),
  ]);
  return {
    kind: "live",
    reply: (turn) =>
      Effect.tryPromise({
        try: async () => {
          const { selected } = await discoverLiveBrain(options);
          if (selected.kind === "chat-relay") throw new Error(NO_BRAIN_MESSAGE);
          const { spoken } = await generateBrainReply(
            selected,
            `You are an AI voice assistant practising a phone call. Objective: ${turn.objective} Reply naturally in 1-2 short sentences, zero markdown.`,
            [
              ...turn.history.flatMap((entry): ChatTurnMessage[] =>
                entry.speaker === "TurnSystem"
                  ? []
                  : [{ role: entry.speaker === "TurnAgent" ? "assistant" : "user", content: entry.text }],
              ),
              { role: "user", content: turn.heard },
            ],
          );
          if (spoken === "") throw new Error(`${selected.label} gave an empty answer.`);
          return spoken;
        },
        catch: (cause) => new CallBrainError({ adapter: "live", detail: toErrorMessage(cause) }),
      }),
  };
}

export const brainCommand = defineCommand({
  name: "brain",
  summary: "Inspect active conversational brains (ElizaOS v4, local MLX-LM, Ollama, LM Studio, Agent Chat-Relay) or start a local MLX brain",
  usage: "bluebox brain <status|start> [--model <hf-id>] [--port 4292] [--llm-url <url>] [--data-dir <dir>] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    model: { kind: "string", short: "m", description: `Local MLX model ID (default ${DEFAULT_LOCAL_MLX_MODEL})` },
    port: { kind: "string", short: "p", description: `Local MLX server port (default ${String(DEFAULT_LOCAL_MLX_PORT)})` },
    "llm-url": { kind: "string", description: "Explicit OpenAI-compatible base URL to probe" },
  },
  run: async ({ flags, positionals }, ctx) => {
    const sub = positionals[0] ?? "status";

    if (sub === "status") {
      if (flags["llm-url"]) {
        const urlCheck = validateBrainUrl(flags["llm-url"]);
        if (!urlCheck.ok) {
          return { ok: false, exitCode: 2, message: urlCheck.message };
        }
      }
      const discovery = await discoverLiveBrain({
        ...(flags["llm-url"] ? { explicitUrl: flags["llm-url"] } : {}),
        ...(flags.model ? { explicitModel: flags.model } : {}),
      });
      return {
        ok: true,
        data: discovery,
        lines: [
          `Active Bluebox brain: ${discovery.selected.label} (${discovery.selected.model} @ ${discovery.selected.baseUrl})`,
          ...discovery.probes.map(
            (p) => `  [${p.reachable ? "READY" : "OFF"}] ${p.label}: ${p.url}${p.model ? ` (${p.model})` : ""}`,
          ),
        ],
      };
    }

    if (sub === "start") {
      const portCheck = parsePortFlag(flags.port, DEFAULT_LOCAL_MLX_PORT, { allowZero: false, flagName: "--port" });
      if (!portCheck.ok) {
        return { ok: false, exitCode: 2, message: portCheck.message };
      }
      const [{ inspectVoiceEnvironment }, { resolveDataDir, waitForShutdownSignal }, { Duration, Effect }] =
        await Promise.all([import("@bluebox/voice"), import("../context.ts"), import("effect")]);
      const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
      const env = inspectVoiceEnvironment(dataDir);
      const pythonBin = process.env.BLUEBOX_VOICE_PYTHON ?? env.venvPython;
      if (!fs.existsSync(pythonBin)) {
        return {
          ok: false,
          exitCode: 1,
          message: `Bluebox Python venv missing at ${pythonBin}. Run packages/voice/native/setup-voice-env.sh first.`,
        };
      }
      const model = flags.model ?? DEFAULT_LOCAL_MLX_MODEL;
      const port = portCheck.value;
      const logOut = (text: string) => {
        if (ctx.json) {
          ctx.io.writeErr(text);
        } else {
          ctx.io.writeOut(text);
        }
      };

      const child = spawn(
        pythonBin,
        ["-m", "mlx_lm", "server", "--model", model, "--host", "127.0.0.1", "--port", String(port)],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      child.stdout.on("data", (chunk: Buffer) => logOut(chunk.toString("utf8")));
      child.stderr.on("data", (chunk: Buffer) => ctx.io.writeErr(chunk.toString("utf8")));
      logOut(`Starting local MLX brain (${model}) on http://127.0.0.1:${String(port)}/v1 (Ctrl-C to stop)...\n`);

      let spawnErr: string | undefined;
      const exitPromise = new Promise<number>((resolve) => {
        child.once("error", (err) => {
          spawnErr = err.message;
          resolve(1);
        });
        child.once("close", (code) => resolve(code ?? 0));
      });

      const signalAbort = new AbortController();
      let stoppedBySignal = false;
      const stopPromise = waitForShutdownSignal(false, signalAbort.signal).then(async () => {
        if (signalAbort.signal.aborted) {
          return 0;
        }
        stoppedBySignal = true;
        if (child.exitCode === null) {
          child.kill("SIGTERM");
          await Promise.race([
            exitPromise,
            Effect.runPromise(Effect.sleep(Duration.millis(3000))).then(() => {
              if (child.exitCode === null) {
                child.kill("SIGKILL");
              }
            }),
          ]);
        }
        return 0;
      });

      let exitCode: number;
      try {
        exitCode = await Promise.race([exitPromise, stopPromise]);
      } finally {
        signalAbort.abort();
      }
      if (stoppedBySignal) {
        await exitPromise;
        exitCode = 0;
      }
      const data = { model, url: `http://127.0.0.1:${String(port)}/v1`, bin: path.basename(pythonBin), exitCode };
      return exitCode === 0
        ? { ok: true, data }
        : { ok: false, exitCode, message: spawnErr ?? `mlx_lm server exited with code ${String(exitCode)}`, data };
    }

    return { ok: false, exitCode: 2, message: `Unknown brain subcommand "${sub}". Use status or start.` };
  },
});
