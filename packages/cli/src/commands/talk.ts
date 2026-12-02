import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import { createInterface } from "node:readline";
import { DEFAULT_VOICE_ID } from "@bluebox/core";
import { inspectVoiceEnvironment } from "@bluebox/voice";
import { resolveDataDir } from "../context.ts";
import { defineCommand } from "../runner.ts";
import { discoverLiveBrain, generateBrainReply, type ChatTurnMessage } from "./brain.ts";

interface DuplexEvent {
  readonly type?: string;
  readonly text?: string;
  readonly engine?: string;
  readonly sttLatencyMs?: number;
  readonly ttsLatencyMs?: number;
  readonly audioMs?: number;
}

function splitCommandString(raw: string): readonly string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i] ?? "";
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current !== "") {
        tokens.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current !== "") tokens.push(current);
  return tokens;
}

function runCliAgentCommand(cmdTemplate: string, prompt: string): Promise<{ readonly spoken: string; readonly latencyMs: number }> {
  const started = performance.now();
  const parts = splitCommandString(cmdTemplate);
  const bin = parts[0] ?? "";
  const baseArgs = parts.slice(1);
  if (bin === "") {
    return Promise.reject(new Error("Empty --cmd value"));
  }
  const hasPlaceholder = baseArgs.some((arg) => arg.includes("{prompt}"));
  const finalArgs = hasPlaceholder ? baseArgs.map((arg) => arg.replaceAll("{prompt}", prompt)) : [...baseArgs, prompt];

  return new Promise((resolve, reject) => {
    execFile(bin, finalArgs, { encoding: "utf8", timeout: 45_000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr.trim() || err.message));
        return;
      }
      const cleaned = stdout
        .replace(/```[\s\S]*?```/g, "")
        .replace(/[*_`~#]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 360);
      resolve({
        spoken: cleaned,
        latencyMs: Math.round(performance.now() - started),
      });
    });
  });
}

export const talkCommand = defineCommand({
  name: "talk",
  summary: "Live local Voice Mode (mic -> Phonon-2 STT -> any CLI/agent/LLM -> Paradee-8M/cloned voice -> speakers)",
  usage: 'bluebox talk [--cmd "claude -p"|"codex exec"] [--voice <id>] [--llm-url <url>] [--input <mic>] [--output <speaker>] [--dry-run] [--json]',
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    cmd: { kind: "string", description: 'External CLI command to drive voice mode (e.g. "claude -p" or "codex exec")' },
    voice: { kind: "string", short: "v", description: `Voice ID (default ${DEFAULT_VOICE_ID})` },
    system: { kind: "string", description: "Optional system prompt for live voice chat" },
    "llm-url": { kind: "string", description: "Explicit OpenAI-compatible LLM URL" },
    "llm-model": { kind: "string", description: "Explicit LLM model ID" },
    "bluebox-url": { kind: "string", description: "Bluebox daemon URL (default http://127.0.0.1:4290)" },
    input: { kind: "string", description: "CoreAudio mic device (default MacBook Pro Microphone)" },
    output: { kind: "string", description: "CoreAudio speaker device (default MacBook Pro Speakers)" },
    "dry-run": { kind: "boolean", description: "Inspect resolved voice & brain target without opening microphone" },
  },
  run: async ({ flags }, ctx) => {
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const voiceId = flags.voice ?? DEFAULT_VOICE_ID;
    const blueboxUrl = flags["bluebox-url"] ?? process.env.BLUEBOX_URL ?? "http://127.0.0.1:4290";
    const inputDevice = flags.input ?? "MacBook Pro Microphone";
    const outputDevice = flags.output ?? "MacBook Pro Speakers";
    const cmdTemplate = flags.cmd?.trim() || "";
    const systemPrompt =
      flags.system ??
      "You are in a live voice conversation via Bluebox. Reply naturally and concisely in 1 or 2 short sentences (under 180 characters) with zero markdown.";

    const discovery = cmdTemplate
      ? undefined
      : await discoverLiveBrain({
          ...(flags["llm-url"] ? { explicitUrl: flags["llm-url"] } : {}),
          ...(flags["llm-model"] ? { explicitModel: flags["llm-model"] } : {}),
        });

    const targetLabel = cmdTemplate
      ? `CLI (${cmdTemplate})`
      : `${discovery?.selected.label ?? "Brain"} (${discovery?.selected.model ?? "auto"})`;

    if (flags["dry-run"] === true) {
      return {
        ok: true,
        data: {
          dryRun: true,
          mode: cmdTemplate ? "cli" : discovery?.selected.kind ?? "chat-relay",
          target: targetLabel,
          voiceId,
          inputDevice,
          outputDevice,
          blueboxUrl,
        },
        lines: [
          `Bluebox Voice Mode ready -> ${targetLabel}`,
          `  Voice:  ${voiceId}`,
          `  Audio:  in="${inputDevice}" -> out="${outputDevice}"`,
        ],
      };
    }

    const env = inspectVoiceEnvironment(dataDir);
    const pythonBin = process.env.BLUEBOX_VOICE_PYTHON ?? env.venvPython;
    if (!fs.existsSync(pythonBin) || !fs.existsSync(env.duplexScript)) {
      return {
        ok: false,
        exitCode: 1,
        message: "Missing local voice venv. Run packages/voice/native/setup-voice-env.sh first.",
      };
    }

    ctx.io.writeOut(`[bluebox] Live Voice Mode started -> ${targetLabel} [voice=${voiceId}] (Ctrl-C to stop)\n`);

    const duplex = spawn(
      pythonBin,
      [
        env.duplexScript,
        "duplex",
        "--bluebox-url",
        blueboxUrl,
        "--input-device",
        inputDevice,
        "--output-device",
        outputDevice,
        "--stt-model",
        "phonon-2",
        "--voice",
        voiceId,
        "--silence-hold-ms",
        "550",
        "--voiced-threshold",
        "0.012",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    let shuttingDown = false;
    const shutdown = () => {
      if (shuttingDown) return;
      shuttingDown = true;
      ctx.io.writeOut("[bluebox] Stopping Voice Mode...\n");
      if (duplex.exitCode === null) {
        try {
          duplex.stdin?.write(`${JSON.stringify({ type: "stop" })}\n`);
        } catch {
          duplex.kill("SIGTERM");
        }
      }
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

    const history: ChatTurnMessage[] = [];
    let busy = false;
    let turns = 0;

    duplex.stderr?.on("data", (chunk: Buffer) => {
      ctx.io.writeErr(`[duplex] ${chunk.toString("utf8")}`);
    });

    if (duplex.stdout) {
      const rl = createInterface({ input: duplex.stdout });
      rl.on("line", (line) => {
        let evt: DuplexEvent;
        try {
          evt = JSON.parse(line) as DuplexEvent;
        } catch {
          return;
        }
        if (evt.type === "ready") {
          ctx.io.writeOut(`[bluebox] Listening on "${inputDevice}" -> speaking on "${outputDevice}"...\n`);
          return;
        }
        if (evt.type === "spoke") {
          ctx.io.writeOut(`[VOICE] (${String(evt.ttsLatencyMs ?? 0)}ms) ${evt.text ?? ""}\n`);
          return;
        }
        if (evt.type === "heard" && typeof evt.text === "string") {
          const heard = evt.text.trim();
          if (heard.replace(/[^a-zA-Z0-9]/g, "").length < 2 || busy) return;
          busy = true;
          turns += 1;
          ctx.io.writeOut(`[YOU] (${String(evt.sttLatencyMs ?? 0)}ms) ${heard}\n`);

          const replyPromise = cmdTemplate
            ? runCliAgentCommand(cmdTemplate, heard)
            : discovery && discovery.selected.kind !== "chat-relay"
              ? (() => {
                  history.push({ role: "user", content: heard });
                  return generateBrainReply(discovery.selected, systemPrompt, history.slice(-14)).then((r) => {
                    if (r.spoken) history.push({ role: "assistant", content: r.spoken });
                    return r;
                  });
                })()
              : Promise.resolve({ spoken: "", latencyMs: 0 });

          void replyPromise
            .then(({ spoken, latencyMs }) => {
              if (spoken !== "") {
                turns += 1;
                ctx.io.writeOut(`[REPLY] (${String(latencyMs)}ms) ${spoken}\n`);
                duplex.stdin?.write(`${JSON.stringify({ type: "speak", text: spoken, voiceId })}\n`);
              }
            })
            .catch((err: unknown) => {
              ctx.io.writeErr(`[bluebox] Voice Mode error: ${String(err)}\n`);
            })
            .finally(() => {
              busy = false;
            });
        }
      });
    }

    try {
      await new Promise<void>((resolve) => {
        duplex.on("close", () => resolve());
      });
    } finally {
      process.off("SIGINT", shutdown);
      process.off("SIGTERM", shutdown);
    }

    return {
      ok: true,
      data: { target: targetLabel, voiceId, turns },
      lines: [`Voice Mode ended (${String(turns)} turns).`],
    };
  },
});
