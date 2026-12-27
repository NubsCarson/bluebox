import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineCommand } from "../runner.ts";
import { discoverLiveBrain } from "./brain.ts";
import { resolvePhoneUiBin, runBlueboxHelper } from "./setup.ts";

function commandOutputAsync(command: string, args: readonly string[]): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      command,
      [...args],
      { encoding: "utf8", timeout: 5000, maxBuffer: 512 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve(undefined);
          return;
        }
        resolve(stdout.trim());
      },
    );
  });
}

async function checkPhoneUiHelper(dataDir: string): Promise<{ readonly ok: boolean; readonly detail: string }> {
  if (process.platform !== "darwin") {
    return { ok: false, detail: `macOS-only (current platform: ${process.platform})` };
  }
  const binPath = resolvePhoneUiBin(dataDir);
  if (!fs.existsSync(binPath)) {
    return { ok: false, detail: `Not compiled (${binPath}) — run packages/voice/native/setup-voice-env.sh` };
  }
  const parsed = await runBlueboxHelper(dataDir, ["doctor"]);
  if (!parsed) {
    return { ok: false, detail: `Binary present at ${binPath}, failed to run doctor` };
  }
  const trusted = Boolean(parsed.trusted);
  const appPath = path.join(dataDir, "BlueboxHelper.app");
  const displayPath = fs.existsSync(appPath) ? appPath : binPath;
  return {
    ok: trusted,
    detail: trusted
      ? `Accessibility granted (${displayPath})`
      : `Compiled at ${displayPath}; macOS Accessibility not yet granted (run 'bluebox setup --open accessibility')`,
  };
}

async function checkPythonModules(
  pythonBin: string,
  moduleNames: readonly string[],
): Promise<Readonly<Record<string, boolean>>> {
  const empty: Record<string, boolean> = {};
  for (const name of moduleNames) empty[name] = false;
  if (!fs.existsSync(pythonBin)) {
    return empty;
  }
  const probeScript =
    "import importlib.util, json, sys; print(json.dumps({m: importlib.util.find_spec(m) is not None for m in sys.argv[1:]}))";
  const out = await commandOutputAsync(pythonBin, ["-c", probeScript, ...moduleNames]);
  if (!out) return empty;
  try {
    const parsed = JSON.parse(out) as Record<string, unknown>;
    const result: Record<string, boolean> = {};
    for (const name of moduleNames) {
      result[name] = parsed[name] === true;
    }
    return result;
  } catch {
    return empty;
  }
}

async function checkBlackHole(routeBin: string): Promise<{ readonly ok: boolean; readonly detail: string }> {
  if (process.platform !== "darwin") {
    return { ok: false, detail: `macOS-only (current platform: ${process.platform})` };
  }
  if (fs.existsSync(routeBin)) {
    const out = await commandOutputAsync(routeBin, ["--list"]);
    if (out) {
      const hasBh = /blackhole/i.test(out);
      return {
        ok: hasBh,
        detail: hasBh ? "BlackHole virtual audio detected via bluebox-audio-route" : "BlackHole not listed in CoreAudio devices",
      };
    }
  }
  const sysOut = await commandOutputAsync("system_profiler", ["SPAudioDataType"]);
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
    const [
      { BLUEBOX_VERSION },
      { inspectVoiceEnvironment },
      { describeElizaBridge },
      { resolveDataDir },
    ] = await Promise.all([
      import("@bluebox/core"),
      import("@bluebox/voice"),
      import("@elizaos/plugin-bluebox"),
      import("../context.ts"),
    ]);

    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const envReport = inspectVoiceEnvironment(dataDir);
    const nodeVersion = process.versions.node;
    const nodeMajor = Number.parseInt(nodeVersion.split(".")[0] ?? "0", 10);
    const venvPython = process.env.BLUEBOX_VOICE_PYTHON ?? envReport.venvPython;
    const venvExists = fs.existsSync(venvPython);

    const [pyMods, blackHole, phoneUi, brainDiscovery] = await Promise.all([
      checkPythonModules(venvPython, ["paradee", "kokoro_onnx", "fermion"]),
      checkBlackHole(envReport.audioRouteBin),
      checkPhoneUiHelper(dataDir),
      discoverLiveBrain({ timeoutMs: 400 }),
    ]);

    const paradeeReady = pyMods.paradee === true;
    const kokoroInstalled = pyMods.kokoro_onnx === true;
    const phononInstalled = pyMods.fermion === true;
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
        ok: venvExists && envReport.workerProblem === undefined,
        optional: true,
        detail: envReport.workerProblem
          ? `${venvPython} — the voice worker last stopped with: ${envReport.workerProblem}`
          : venvExists ? venvPython : `Missing (${venvPython}) — run packages/voice/native/setup-voice-env.sh`,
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
        ok:
          brainDiscovery.selected.kind !== "chat-relay" &&
          brainDiscovery.probes.some((probe) => probe.kind === brainDiscovery.selected.kind && probe.reachable),
        optional: true,
        detail: `${brainDiscovery.selected.label} (${brainDiscovery.selected.model} @ ${brainDiscovery.selected.baseUrl})`,
      },
      {
        id: "fluidaudio",
        label: "FluidAudio CoreML",
        ok: envReport.fluidAudioBin !== undefined,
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
