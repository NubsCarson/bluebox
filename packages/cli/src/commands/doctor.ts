import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { VoiceDaemonHealth } from "@bluebox/voice";
import { INSTALL_LINE, NOT_A_MAC } from "@bluebox/core";
import { LOCAL_FLAG, defineCommand } from "../runner.ts";
import { discoverLiveBrain } from "./brain.ts";
import { THE_EASY_WAY, readCommand, resolvePhoneUiBin, runBlueboxHelper } from "./setup.ts";

const IS_MISSING = `it is missing. This line brings it: ${INSTALL_LINE}`;

interface DoctorCheck {
  readonly id: string;
  readonly label: string;
  readonly ok: boolean;
  readonly detail: string;
  readonly optional?: boolean;
}

async function checkPhoneUiHelper(dataDir: string): Promise<{ readonly ok: boolean; readonly detail: string }> {
  if (process.platform !== "darwin") {
    return { ok: false, detail: NOT_A_MAC };
  }
  const binPath = resolvePhoneUiBin(dataDir);
  if (!fs.existsSync(binPath)) return { ok: false, detail: IS_MISSING };
  const parsed = await runBlueboxHelper(dataDir, ["doctor"]);
  if (!parsed) return { ok: false, detail: `it does not start. This line brings a new one: ${INSTALL_LINE}` };
  const { HELPER_TOO_OLD_MESSAGE, isHelperTooOld } = await import("@bluebox/phone");
  if (isHelperTooOld(parsed)) {
    return { ok: false, detail: HELPER_TOO_OLD_MESSAGE };
  }
  const trusted = Boolean(parsed.trusted);
  return {
    ok: trusted,
    detail: trusted
      ? "this Mac lets it press"
      : "this Mac does not let it press yet. Switch on BlueboxHelper under System Settings, Privacy & Security, Accessibility",
  };
}

function checkEngine(
  health: VoiceDaemonHealth | undefined,
  id: string,
  installed: { readonly ok: boolean; readonly detail: string },
): { readonly ok: boolean; readonly detail: string } {
  if (!installed.ok) return installed;
  if (health === undefined) {
    return { ok: true, detail: `${installed.detail}. Not tried: the voices are not running` };
  }
  const engine = [...health.engines.tts, ...health.engines.stt].find((status) => status.id === id);
  if (engine) return { ok: engine.ready, detail: engine.detail ?? (engine.ready ? "ready" : "not ready") };
  return { ok: false, detail: `${installed.detail}. The running voice worker has not loaded it${health.status === "warming" ? " yet" : ""}` };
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
  const out = await readCommand(pythonBin, ["-c", probeScript, ...moduleNames]);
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

async function checkSoundPart(routeBin: string): Promise<{ readonly ok: boolean; readonly detail: string }> {
  if (process.platform !== "darwin") {
    return { ok: false, detail: NOT_A_MAC };
  }
  const { VIRTUAL_MICROPHONES } = await import("@bluebox/phone");
  const listed = fs.existsSync(routeBin) ? await readCommand(routeBin, ["--list"]) : undefined;
  const devices = listed || (await readCommand("system_profiler", ["SPAudioDataType"])) || "";
  const found = VIRTUAL_MICROPHONES.find((name) => devices.includes(name));
  return found === undefined
    ? { ok: false, detail: "it is not there yet. Without it the other side hears nothing" }
    : { ok: true, detail: `${found} is there` };
}

export const doctorCommand = defineCommand({
  name: "doctor",
  summary: "Look what Bluebox still needs on this computer",
  usage: "bluebox doctor [--data-dir <dir>] [--local] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory (default ~/.bluebox)" },
    local: LOCAL_FLAG,
  },
  run: async ({ flags }, ctx) => {
    const [
      { BLUEBOX_VERSION },
      { inspectVoiceEnvironment },
      { describeElizaBridge },
      { createCliVoiceClient, resolveDataDir },
      { Effect },
    ] = await Promise.all([
      import("@bluebox/core"),
      import("@bluebox/voice"),
      import("@elizaos/plugin-bluebox"),
      import("../context.ts"),
      import("effect"),
    ]);

    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const envReport = inspectVoiceEnvironment(dataDir);
    const nodeVersion = process.versions.node;
    const nodeMajor = Number.parseInt(nodeVersion.split(".")[0] ?? "0", 10);
    const venvPython = process.env.BLUEBOX_VOICE_PYTHON ?? envReport.venvPython;
    const venvExists = fs.existsSync(venvPython);

    const voiceClient = createCliVoiceClient({ dataDir, local: flags.local });
    const isHosted = voiceClient.mode === "cloud";
    const isAMac = process.platform === "darwin";

    const [pyMods, soundPart, phoneUi, brainDiscovery, voiceHealth] = await Promise.all([
      checkPythonModules(venvPython, isHosted ? ["sounddevice", "numpy"] : ["paradee", "kokoro_onnx", "fermion"]),
      checkSoundPart(envReport.audioRouteBin),
      checkPhoneUiHelper(dataDir),
      isHosted ? undefined : discoverLiveBrain({ timeoutMs: 400 }),
      Effect.runPromise(voiceClient.health().pipe(Effect.catch(() => Effect.succeed(undefined)))),
    ]);

    const paradeeReady = pyMods.paradee === true;
    const kokoroInstalled = pyMods.kokoro_onnx === true;
    const phononInstalled = pyMods.fermion === true;
    const fluidModelCached = fs.existsSync(
      path.join(os.homedir(), "Library/Application Support/FluidAudio/Models/parakeet-tdt-0.6b-v3"),
    );
    const elizaInfo = describeElizaBridge();

    const localBrainCheck: readonly DoctorCheck[] =
      brainDiscovery === undefined
        ? []
        : [
            {
              id: "brain",
              label: "Conversational Call Brain",
              ok:
                brainDiscovery.selected.kind !== "chat-relay" &&
                brainDiscovery.probes.some((probe) => probe.kind === brainDiscovery.selected.kind && probe.reachable),
              optional: true,
              detail: `${brainDiscovery.selected.label} (${brainDiscovery.selected.model} @ ${brainDiscovery.selected.baseUrl})`,
            },
          ];
    const soundModules = pyMods.sounddevice === true && pyMods.numpy === true;
    const hostedChecks: readonly DoctorCheck[] = [
      {
        id: "hosted-key",
        label: "Your account",
        ok: voiceHealth?.ok === true,
        optional: true,
        detail: voiceHealth?.engines.tts[0]?.detail ?? "The hosted service did not answer",
      },
      ...(isAMac
        ? [
            {
              id: "sound-bridge",
              label: "The part that carries the sound of a call",
              ok: soundModules && envReport.audioTapExists && envReport.audioRouteExists,
              optional: true,
              detail: soundModules && envReport.audioTapExists && envReport.audioRouteExists ? "it is there" : IS_MISSING,
            },
          ]
        : [{ id: "no-mac", label: "Phone calls", ok: false, optional: true, detail: `${NOT_A_MAC} So nobody can be called from here` }]),
    ];
    const localChecks: readonly DoctorCheck[] = [
      {
        id: "venv",
        label: "Voice Python Venv",
        ok: venvExists && envReport.workerProblem === undefined,
        optional: true,
        detail: envReport.workerProblem
          ? `${venvPython} — the voice worker last stopped with: ${envReport.workerProblem}`
          : venvExists ? venvPython : `Missing (${venvPython}) — run packages/voice/native/setup-voice-env.sh --local`,
      },
      {
        id: "paradee-8m",
        label: "Paradee-8M ONNX TTS",
        optional: true,
        ...checkEngine(voiceHealth, "paradee-8m", {
          ok: paradeeReady,
          detail: paradeeReady ? "paradee importable" : "Not installed in voice venv",
        }),
      },
      {
        id: "kokoro-82m",
        label: "Kokoro-82M ONNX TTS",
        optional: true,
        ...checkEngine(voiceHealth, "kokoro-82m", {
          ok: kokoroInstalled && envReport.kokoroCached,
          detail: `module=${String(kokoroInstalled)}, cached=${String(envReport.kokoroCached)}`,
        }),
      },
      {
        id: "phonon-2",
        label: "Phonon-2 MLX STT",
        optional: true,
        ...checkEngine(voiceHealth, "phonon-2", {
          ok: phononInstalled && envReport.phonon2Cached,
          detail: `module=${String(phononInstalled)}, cached=${String(envReport.phonon2Cached)}`,
        }),
      },
      ...localBrainCheck,
      {
        id: "fluidaudio",
        label: "FluidAudio CoreML",
        ok: envReport.fluidAudioBin !== undefined,
        optional: true,
        detail: `cli=${envReport.fluidAudioBin ?? "not built"}, parakeetModel=${String(fluidModelCached)}`,
      },
      {
        id: "sqlite",
        label: "Node 26 node:sqlite",
        ok: nodeMajor >= 26,
        detail: nodeMajor >= 26 ? `Available on Node v${nodeVersion}` : `Requires Node 26+ (current v${nodeVersion})`,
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
        id: "elizaos",
        label: "ElizaOS v4 Plugin Bridge",
        ok: true,
        detail: `${elizaInfo.name} v${elizaInfo.version} (modelPriority=${String(elizaInfo.modelPriority)})`,
      },
    ];
    const checks: readonly DoctorCheck[] = [
      { id: "node", label: "Node 26 or newer", ok: nodeMajor >= 26, detail: `v${nodeVersion}` },
      ...(isHosted ? hostedChecks : localChecks),
      ...(isHosted && !isAMac
        ? []
        : [
            { id: "blackhole", label: "The sound part (Bluebox Sound or BlackHole)", ok: soundPart.ok, optional: true, detail: soundPart.detail },
            { id: "phone-ui", label: "BlueboxHelper, which presses Call and End", ok: phoneUi.ok, optional: true, detail: phoneUi.detail },
          ]),
    ];
    const isWaiting = checks.some(({ ok }) => !ok);
    const marks = isHosted ? (["OK", "NOT YET", "MISSING"] as const) : (["OK", "OPT", "FAIL"] as const);
    const markOf = ({ ok, optional }: DoctorCheck) => marks[ok ? 0 : optional === true ? 1 : 2];

    const requiredOk = checks.filter((c) => !c.optional).every((c) => c.ok);
    const data = { version: BLUEBOX_VERSION, dataDir, requiredOk, checks, brain: brainDiscovery ?? null, environment: envReport };
    if (!requiredOk) {
      return { ok: false, message: "Bluebox needs Node 26 or newer. The install line brings its own.", data };
    }
    return {
      ok: true,
      data,
      lines: [
        `Bluebox ${BLUEBOX_VERSION}, with its calls and settings in ${dataDir}`,
        ...checks.map((check) => `  [${markOf(check)}] ${check.label}: ${check.detail}`),
        ...(isHosted && isAMac && isWaiting ? [THE_EASY_WAY] : []),
      ],
    };
  },
});
