import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BLUEBOX_VERSION } from "@bluebox/core";
import { inspectVoiceEnvironment } from "@bluebox/voice";
import { describeElizaBridge } from "@elizaos/plugin-bluebox";
import { resolveDataDir } from "../context.ts";
import { defineCommand } from "../runner.ts";
import { discoverLiveBrain } from "./brain.ts";
import { resolvePhoneUiBin } from "./setup.ts";

function checkPhoneUiHelper(dataDir: string): { readonly ok: boolean; readonly detail: string } {
  if (process.platform !== "darwin") {
    return { ok: false, detail: `macOS-only (current platform: ${process.platform})` };
  }
  const binPath = resolvePhoneUiBin(dataDir);
  if (!fs.existsSync(binPath)) {
    return { ok: false, detail: `Not compiled (${binPath}) — run packages/voice/native/setup-voice-env.sh` };
  }
  const raw = commandOutput(binPath, ["doctor"]);
  if (!raw) {
    return { ok: false, detail: `Binary present at ${binPath}, failed to run doctor` };
  }
  try {
    const parsed = JSON.parse(raw) as { readonly trusted?: boolean; readonly detail?: string };
    const trusted = Boolean(parsed.trusted);
    return {
      ok: trusted,
      detail: trusted
        ? `Accessibility granted (${binPath})`
        : `Compiled at ${binPath}; macOS Accessibility not yet granted (enable in System Settings → Privacy & Security → Accessibility for --auto-ui)`,
    };
  } catch {
    return { ok: false, detail: `Binary present at ${binPath}, unexpected doctor output` };
  }
}

function commandOutput(command: string, args: readonly string[]): string | undefined {
  try {
    return execFileSync(command, [...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
    }).trim();
  } catch {
    return undefined;
  }
}

function checkPythonModule(pythonBin: string, modName: string): boolean {
  if (!fs.existsSync(pythonBin)) {
    return false;
  }
  return commandOutput(pythonBin, ["-c", `import ${modName}; print("ok")`]) === "ok";
}

function checkBlackHole(routeBin: string): { readonly ok: boolean; readonly detail: string } {
  if (process.platform !== "darwin") {
    return { ok: false, detail: `macOS-only (current platform: ${process.platform})` };
  }
  if (fs.existsSync(routeBin)) {
    const out = commandOutput(routeBin, ["--list"]);
    if (out) {
      const hasBh = /blackhole/i.test(out);
      return {
        ok: hasBh,
        detail: hasBh ? "BlackHole virtual audio detected via bluebox-audio-route" : "BlackHole not listed in CoreAudio devices",
      };
    }
  }
  const sysOut = commandOutput("system_profiler", ["SPAudioDataType"]);
  if (sysOut && /blackhole/i.test(sysOut)) {
    return { ok: true, detail: "BlackHole virtual audio detected via system_profiler" };
  }
  return { ok: false, detail: "BlackHole 2ch not detected (brew install blackhole-2ch)" };
}

export const doctorCommand = defineCommand({
  name: "doctor",
  summary: "Check local Bluebox prerequisites (Node 26, SQLite, voice venv, Paradee-8M, Kokoro-82M, Phonon-2, BlackHole, Swift binaries, FluidAudio, ElizaOS)",
  usage: "bluebox doctor [--data-dir <dir>] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory (default ~/.bluebox)" },
  },
  run: async ({ flags }, ctx) => {
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const envReport = inspectVoiceEnvironment(dataDir);
    const nodeVersion = process.versions.node;
    const nodeMajor = Number.parseInt(nodeVersion.split(".")[0] ?? "0", 10);
    const venvPython = process.env.BLUEBOX_VOICE_PYTHON ?? envReport.venvPython;
    const venvExists = fs.existsSync(venvPython);

    const paradeeReady = checkPythonModule(venvPython, "paradee");
    const kokoroInstalled = checkPythonModule(venvPython, "kokoro_onnx");
    const phononInstalled = checkPythonModule(venvPython, "fermion");
    const blackHole = checkBlackHole(envReport.audioRouteBin);
    const phoneUi = checkPhoneUiHelper(dataDir);
    const brainDiscovery = await discoverLiveBrain({ timeoutMs: 400 });
    const fluidModelCached = fs.existsSync(
      path.join(os.homedir(), "Library/Application Support/FluidAudio/Models/parakeet-tdt-0.6b-v3"),
    );
    const elizaInfo = describeElizaBridge();

    const checks: readonly {
      readonly id: string;
      readonly label: string;
      readonly ok: boolean;
      readonly detail: string;
      readonly optional?: boolean;
    }[] = [
      { id: "node", label: "Node.js 26+", ok: nodeMajor >= 26, detail: `v${nodeVersion}` },
      {
        id: "sqlite",
        label: "Node 26 node:sqlite",
        ok: nodeMajor >= 26,
        detail: nodeMajor >= 26 ? `Available on Node v${nodeVersion}` : `Requires Node 26+ (current v${nodeVersion})`,
      },
      {
        id: "venv",
        label: "Voice Python Venv",
        ok: venvExists,
        optional: true,
        detail: venvExists ? venvPython : `Missing (${venvPython}) — run packages/voice/native/setup-voice-env.sh`,
      },
      {
        id: "paradee-8m",
        label: "Paradee-8M ONNX TTS",
        ok: paradeeReady,
        optional: true,
        detail: paradeeReady ? "paradee importable" : "Not installed in voice venv",
      },
      {
        id: "kokoro-82m",
        label: "Kokoro-82M ONNX TTS",
        ok: kokoroInstalled && envReport.kokoroCached,
        optional: true,
        detail: `module=${String(kokoroInstalled)}, cached=${String(envReport.kokoroCached)}`,
      },
      {
        id: "phonon-2",
        label: "Phonon-2 MLX STT",
        ok: phononInstalled && envReport.phonon2Cached,
        optional: true,
        detail: `module=${String(phononInstalled)}, cached=${String(envReport.phonon2Cached)}`,
      },
      {
        id: "blackhole",
        label: "BlackHole Virtual Audio",
        ok: blackHole.ok,
        optional: true,
        detail: blackHole.detail,
      },
      {
        id: "swift-binaries",
        label: "macOS Swift CoreAudio Helpers",
        ok: envReport.audioTapExists && envReport.audioRouteExists,
        optional: true,
        detail:
          envReport.audioTapExists && envReport.audioRouteExists
            ? `${envReport.audioTapBin}, ${envReport.audioRouteBin}`
            : `Missing in ${path.dirname(envReport.audioTapBin)}`,
      },
      {
        id: "phone-ui",
        label: "macOS Phone Continuity AX Helper",
        ok: phoneUi.ok,
        optional: true,
        detail: phoneUi.detail,
      },
      {
        id: "brain",
        label: "Conversational Call Brain",
        ok: true,
        optional: true,
        detail: `${brainDiscovery.selected.label} (${brainDiscovery.selected.model} @ ${brainDiscovery.selected.baseUrl})`,
      },
      {
        id: "fluidaudio",
        label: "FluidAudio CoreML",
        ok: Boolean(envReport.fluidAudioBin || fluidModelCached),
        optional: true,
        detail: `cli=${envReport.fluidAudioBin ?? "not built"}, parakeetModel=${String(fluidModelCached)}`,
      },
      {
        id: "elizaos",
        label: "ElizaOS v4 Plugin Bridge",
        ok: true,
        detail: `${elizaInfo.name} v${elizaInfo.version} (modelPriority=${String(elizaInfo.modelPriority)})`,
      },
    ];

    const requiredOk = checks.filter((c) => !c.optional).every((c) => c.ok);
    const data = { version: BLUEBOX_VERSION, dataDir, requiredOk, checks, brain: brainDiscovery, environment: envReport };
    if (!requiredOk) {
      return { ok: false, message: "One or more required prerequisites failed", data };
    }
    return {
      ok: true,
      data,
      lines: [
        `bluebox doctor v${BLUEBOX_VERSION} (dataDir=${dataDir})`,
        ...checks.map((c) => `  [${c.ok ? "OK" : c.optional ? "OPT" : "FAIL"}] ${c.label}: ${c.detail}`),
      ],
    };
  },
});
