import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { inspectVoiceEnvironment } from "@bluebox/voice";
import { resolveDataDir, waitForShutdownSignal } from "../context.ts";
import { defineCommand } from "../runner.ts";

export type BrainBackendKind = "custom" | "eliza" | "mlx-lm" | "ollama" | "lm-studio" | "chat-relay";

export interface DiscoveredBrain {
  readonly kind: BrainBackendKind;
  readonly label: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey?: string;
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
  readonly explicitApiKey?: string;
  readonly timeoutMs?: number;
}

export const DEFAULT_LOCAL_MLX_MODEL = "mlx-community/Llama-3.2-3B-Instruct-4bit";
export const DEFAULT_LOCAL_MLX_PORT = 4292;

interface OpenAiModelList {
  readonly data?: readonly { readonly id?: string }[];
  readonly models?: readonly { readonly name?: string; readonly id?: string }[];
}

async function probeJsonEndpoint(url: string, timeoutMs: number, apiKey?: string): Promise<Record<string, unknown> | undefined> {
  try {
    const headers: Record<string, string> = { accept: "application/json" };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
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
  const trimmed = raw.trim().replace(/\/+$/, "");
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

export async function discoverLiveBrain(
  options: DiscoverBrainOptions = {},
): Promise<{ readonly selected: DiscoveredBrain; readonly probes: readonly BrainProbeEntry[] }> {
  const timeoutMs = options.timeoutMs ?? 900;
  const probes: BrainProbeEntry[] = [];

  const explicitUrl = options.explicitUrl ?? process.env.BLUEBOX_LLM_URL;
  const explicitModel = options.explicitModel ?? process.env.BLUEBOX_LLM_MODEL;
  const explicitApiKey = options.explicitApiKey ?? process.env.BLUEBOX_LLM_API_KEY;

  if (explicitUrl && explicitUrl.trim() !== "") {
    const baseUrl = normalizeOpenAiBase(explicitUrl);
    const payload = await probeJsonEndpoint(`${baseUrl}/models`, timeoutMs, explicitApiKey);
    const model = explicitModel && explicitModel.trim() !== "" ? explicitModel.trim() : firstModelId(payload, DEFAULT_LOCAL_MLX_MODEL);
    probes.push({ kind: "custom", label: "Custom LLM", url: baseUrl, reachable: payload !== undefined, model });
    return {
      selected: {
        kind: "custom",
        label: "Custom OpenAI-compatible LLM",
        baseUrl,
        model,
        ...(explicitApiKey ? { apiKey: explicitApiKey } : {}),
      },
      probes,
    };
  }

  const elizaBase = (process.env.ELIZA_API_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
  const elizaProbe = await probeJsonEndpoint(`${elizaBase}/api/agents`, timeoutMs, process.env.ELIZA_API_KEY);
  probes.push({ kind: "eliza", label: "ElizaOS v4", url: elizaBase, reachable: elizaProbe !== undefined });
  if (elizaProbe !== undefined) {
    return {
      selected: {
        kind: "eliza",
        label: "ElizaOS v4 Runtime",
        baseUrl: elizaBase,
        model: explicitModel ?? "eliza-runtime",
        ...(process.env.ELIZA_API_KEY ? { apiKey: process.env.ELIZA_API_KEY } : {}),
      },
      probes,
    };
  }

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

  for (const candidate of localCandidates) {
    const payload = await probeJsonEndpoint(`${candidate.baseUrl}/models`, timeoutMs);
    const model = explicitModel ?? firstModelId(payload, candidate.fallbackModel);
    const hasChatModel =
      payload !== undefined &&
      !/embed|bge-|nomic-embed/i.test(model);
    probes.push({
      kind: candidate.kind,
      label: candidate.label,
      url: candidate.baseUrl,
      reachable: hasChatModel,
      ...(hasChatModel ? { model } : {}),
    });
    if (hasChatModel) {
      return {
        selected: {
          kind: candidate.kind,
          label: candidate.label,
          baseUrl: candidate.baseUrl,
          model,
        },
        probes,
      };
    }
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
): Promise<{ readonly spoken: string; readonly endCall: boolean; readonly latencyMs: number }> {
  const t0 = performance.now();
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (brain.apiKey) headers.authorization = `Bearer ${brain.apiKey}`;

  if (brain.kind === "eliza") {
    const lastUser = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
    const res = await fetch(`${brain.baseUrl}/api/messaging/submit`, {
      method: "POST",
      headers,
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

  const res = await fetch(`${brain.baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: brain.model,
      messages: [{ role: "system", content: systemPrompt }, ...history],
      max_tokens: maxTokens,
      temperature: 0.72,
    }),
  });
  if (!res.ok) {
    throw new Error(`Local brain HTTP ${String(res.status)}: ${await res.text()}`);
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
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);

    if (sub === "status") {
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
      const portNum = Number.parseInt(flags.port ?? String(DEFAULT_LOCAL_MLX_PORT), 10);
      const port = Number.isFinite(portNum) ? portNum : DEFAULT_LOCAL_MLX_PORT;
      const child = spawn(
        pythonBin,
        ["-m", "mlx_lm", "server", "--model", model, "--host", "127.0.0.1", "--port", String(port)],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      child.stdout.on("data", (chunk: Buffer) => ctx.io.writeOut(chunk.toString("utf8")));
      child.stderr.on("data", (chunk: Buffer) => ctx.io.writeErr(chunk.toString("utf8")));
      ctx.io.writeOut(`Starting local MLX brain (${model}) on http://127.0.0.1:${String(port)}/v1 (Ctrl-C to stop)...\n`);
      const exitPromise = new Promise<number>((resolve) => {
        child.on("close", (code) => resolve(code ?? 0));
      });
      const stopPromise = waitForShutdownSignal().then(() => {
        if (child.exitCode === null) child.kill("SIGTERM");
        return 0;
      });
      const exitCode = await Promise.race([exitPromise, stopPromise]);
      const data = { model, url: `http://127.0.0.1:${String(port)}/v1`, bin: path.basename(pythonBin), exitCode };
      return exitCode === 0
        ? { ok: true, data }
        : { ok: false, exitCode, message: `mlx_lm server exited with code ${String(exitCode)}`, data };
    }

    return { ok: false, exitCode: 2, message: `Unknown brain subcommand "${sub}". Use status or start.` };
  },
});
