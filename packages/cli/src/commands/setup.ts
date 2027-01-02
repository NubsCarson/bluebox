import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { INSTALL_LINE, NOT_A_MAC, tryParseJsonRecord } from "@bluebox/core";
import type { VoiceClient } from "@bluebox/voice";
import { skillFolders } from "../ai-apps.ts";
import { LOCAL_FLAG, defineCommand } from "../runner.ts";
import { discoverLiveBrain } from "./brain.ts";

export type SetupSettingsPane = "accessibility" | "contacts" | "microphone" | "audio" | "reveal-helper";

export const SYSTEM_SETTINGS_PANE_URLS: Readonly<Record<Exclude<SetupSettingsPane, "reveal-helper">, string>> = {
  accessibility: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  contacts: "x-apple.systempreferences:com.apple.preference.security?Privacy_Contacts",
  microphone: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  audio: "x-apple.systempreferences:com.apple.preference.security?Privacy_AudioCapture",
};

export interface SetupCheckItem {
  readonly id: string;
  readonly layer: "phone-carrier" | "phone-mac" | "voice" | "brain";
  readonly label: string;
  readonly status: "ready" | "optional" | "action_needed";
  readonly detail: string;
  readonly settingsPane?: SetupSettingsPane;
}

export interface SetupStatusReport {
  readonly platform: string;
  readonly helperAppPath: string;
  readonly helperAppExists: boolean;
  readonly accessibilityTrusted: boolean;
  readonly blackHoleReady: boolean;
  readonly mayHear: string;
  readonly carrierSipReady: boolean;
  readonly carrierStreamsReady: boolean;
  readonly items: readonly SetupCheckItem[];
}

const STREAM_SECRETS = ["TWILIO_AUTH_TOKEN", "TELNYX_PUBLIC_KEY", "BLUEBOX_TELEPHONY_SECRET"];
const SETUP_CACHE_TTL_MS = 4_000;
export const THE_EASY_WAY = "The easy way, one step after the other: pnpm bluebox do setup_next";
const setupReportCache = new Map<string, { readonly report: SetupStatusReport; readonly expiresAt: number }>();
const setupInFlight = new Map<string, Promise<SetupStatusReport>>();

const ANSWER_MS = 5000;
const TWELVE_KEYS_MS = 20_000;

export function readCommand(
  command: string,
  args: readonly string[],
  keepOutputOnFailure = false,
  mostMs = ANSWER_MS,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(command, [...args], { encoding: "utf8", timeout: mostMs, maxBuffer: 512 * 1024 }, (err, stdout) => {
      resolve(err && !keepOutputOnFailure ? undefined : stdout.trim());
    });
  });
}

// spec/mac/index.md, "Story: Get this Mac ready without Terminal / The app brings its own parts and keeps the yes that a person gave"
function phoneUiOfTheApp(): string | undefined {
  const own = process.env.BLUEBOX_PHONE_UI ?? "";
  return own !== "" && fs.existsSync(own) ? own : undefined;
}

export function resolvePhoneUiBin(dataDir: string): string {
  const own = phoneUiOfTheApp();
  if (own !== undefined) return own;
  const appExec = path.join(dataDir, "BlueboxHelper.app", "Contents", "MacOS", "bluebox-phone-ui");
  if (fs.existsSync(appExec)) return appExec;
  return path.join(dataDir, "bin", "bluebox-phone-ui");
}

export async function runBlueboxHelper(
  dataDir: string,
  args: readonly string[],
): Promise<Record<string, unknown> | undefined> {
  if (process.platform !== "darwin") return undefined;
  const appBundle = path.join(dataDir, "BlueboxHelper.app");
  const binPath = resolvePhoneUiBin(dataDir);
  const mostMs = args.includes("keys") ? TWELVE_KEYS_MS : ANSWER_MS;
  if (!fs.existsSync(binPath)) return undefined;

  if (phoneUiOfTheApp() === undefined && fs.existsSync(appBundle)) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-helper-"));
    try {
      fs.chmodSync(tmpDir, 0o700);
      const outFile = path.join(tmpDir, "out.json");
      const fd = fs.openSync(outFile, "wx", 0o600);
      fs.closeSync(fd);

      const { Duration, Effect } = await import("effect");
      await new Promise<void>((resolve) => {
        execFile(
          "open",
          ["-W", "-n", "--stdout", outFile, "-a", appBundle, "--args", ...args],
          { encoding: "utf8", timeout: mostMs, maxBuffer: 64 * 1024 },
          () => resolve(),
        );
      });

      for (let attempt = 0; attempt < 15; attempt += 1) {
        if (fs.existsSync(outFile)) {
          const raw = fs.readFileSync(outFile, "utf8").trim();
          if (raw.startsWith("{") && raw.endsWith("}")) {
            return JSON.parse(raw) as Record<string, unknown>;
          }
        }
        await Effect.runPromise(Effect.sleep(Duration.millis(40)));
      }
      return undefined;
    } catch {
      return undefined;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  const raw = await readCommand(binPath, args, true, mostMs);
  if (!raw || !raw.startsWith("{")) return undefined;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

export function openMacSystemSettingsPane(
  pane: SetupSettingsPane,
  dataDir: string,
): { readonly ok: boolean; readonly detail: string } {
  if (process.platform !== "darwin") {
    return { ok: false, detail: `There are no such settings on this computer. ${NOT_A_MAC}` };
  }
  const appBundle = path.join(dataDir, "BlueboxHelper.app");
  if (pane === "reveal-helper") {
    const target = fs.existsSync(appBundle) ? appBundle : resolvePhoneUiBin(dataDir);
    if (!fs.existsSync(target)) {
      return { ok: false, detail: `BlueboxHelper is not on this Mac. This line brings it: \`${INSTALL_LINE}\`. From the source: bash packages/voice/native/setup-voice-env.sh` };
    }
    spawn("open", ["-R", target], { stdio: "ignore", detached: true }).unref();
    return { ok: true, detail: `Finder shows ${path.basename(target)}. Pull it into the list under Accessibility and switch it on.` };
  }
  if (pane === "accessibility" && fs.existsSync(appBundle)) {
    spawn("open", ["-n", "-a", appBundle, "--args", "setup"], { stdio: "ignore", detached: true }).unref();
    return {
      ok: true,
      detail: "A list has opened in System Settings. Switch on BlueboxHelper in it.",
    };
  }
  const url = SYSTEM_SETTINGS_PANE_URLS[pane];
  spawn("open", [url], { stdio: "ignore", detached: true }).unref();
  return { ok: true, detail: "System Settings has opened at the right place." };
}

export async function mayHear(audioTapBin: string): Promise<string> {
  const said = tryParseJsonRecord((await readCommand(audioTapBin, ["--may-hear"])) ?? "");
  return typeof said?.mayHear === "string" ? said.mayHear : "unknown";
}

export function askToHear(audioTapBin: string, hearing: string, dataDir: string): { readonly ok: boolean; readonly detail: string } {
  if (hearing === "no") return openMacSystemSettingsPane("audio", dataDir);
  execFile(audioTapBin, ["--ask-to-hear"], () => undefined);
  return { ok: true, detail: "Your Mac asks whether Bluebox may record the sound of other apps. Press Allow." };
}

async function computeSetupStatus(dataDir: string, voiceClient: VoiceClient): Promise<SetupStatusReport> {
  const [{ inspectVoiceEnvironment }, { HELPER_TOO_OLD_MESSAGE, VIRTUAL_MICROPHONES, isHelperTooOld }, { Effect }] = await Promise.all([
    import("@bluebox/voice"),
    import("@bluebox/phone"),
    import("effect"),
  ]);
  const env = inspectVoiceEnvironment(dataDir);
  const isHosted = voiceClient.mode === "cloud";
  const helperAppPath = path.join(dataDir, "BlueboxHelper.app");
  const helperBin = resolvePhoneUiBin(dataDir);
  const helperAppExists = fs.existsSync(helperAppPath) || fs.existsSync(helperBin);

  const [helperParsed, routeListOut, hears, brain, voiceHealth] = await Promise.all([
    process.platform === "darwin" && helperAppExists
      ? runBlueboxHelper(dataDir, ["doctor"])
      : Promise.resolve(undefined),
    process.platform === "darwin" && fs.existsSync(env.audioRouteBin)
      ? readCommand(env.audioRouteBin, ["--list"])
      : Promise.resolve(undefined),
    process.platform === "darwin" && fs.existsSync(env.audioTapBin) ? mayHear(env.audioTapBin) : Promise.resolve("unknown"),
    isHosted ? undefined : discoverLiveBrain({ timeoutMs: 400 }),
    Effect.runPromise(voiceClient.health().pipe(Effect.catch(() => Effect.succeed(undefined)))),
  ]);

  const helperTooOld = helperParsed !== undefined && isHelperTooOld(helperParsed);
  const accessibilityTrusted = !helperTooOld && Boolean(helperParsed?.trusted);
  const soundPart = VIRTUAL_MICROPHONES.find((name) => routeListOut?.includes(`"${name}"`));
  const blackHoleReady = soundPart !== undefined;
  const sipHost = process.env.BLUEBOX_SIP_HOST?.trim() ?? "";
  const sipUser = process.env.BLUEBOX_SIP_USER?.trim() ?? "";
  const carrierSipReady = sipHost !== "" && sipUser !== "";
  const isSet = (name: string) => (process.env[name] ?? "").trim() !== "";
  const carrierStreamsReady = STREAM_SECRETS.some(isSet);
  const streamsCannotHangUp =
    carrierStreamsReady && !isSet("TELNYX_API_KEY") && (isSet("TELNYX_PUBLIC_KEY") || !isSet("TWILIO_AUTH_TOKEN"));
  const venvReady = fs.existsSync(process.env.BLUEBOX_VOICE_PYTHON ?? env.venvPython);
  const readyEngines = voiceHealth
    ? [...voiceHealth.engines.tts, ...voiceHealth.engines.stt].filter((engine) => engine.ready).map((engine) => engine.id)
    : [];
  const modelRunning =
    brain !== undefined &&
    brain.selected.kind !== "chat-relay" &&
    brain.probes.some((probe) => probe.kind === brain.selected.kind && probe.reachable);
  const soundReady = venvReady && env.audioTapExists && env.audioRouteExists;

  const hostedItems: SetupCheckItem[] = [
    {
      id: "hosted-key",
      layer: "voice",
      label: "Your account",
      status: voiceHealth?.ok === true ? "ready" : "action_needed",
      detail: voiceHealth?.engines.tts[0]?.detail ?? "The hosted service did not answer.",
    },
    ...(process.platform === "darwin"
      ? [
          {
            id: "sound-bridge",
            layer: "phone-mac" as const,
            label: "The part that carries the sound of a call",
            status: soundReady ? ("ready" as const) : ("action_needed" as const),
            detail: soundReady
              ? "It is there."
              : `It is missing. This line brings it: \`${INSTALL_LINE}\`. From the source: bash packages/voice/native/setup-voice-env.sh`,
          },
        ]
      : []),
  ];
  const localItems: SetupCheckItem[] = [
    {
      id: "voice-local",
      layer: "voice",
      label: "Local Voice Engine",
      status: readyEngines.length > 0 ? "ready" : venvReady ? "optional" : "action_needed",
      detail:
        readyEngines.length > 0
          ? `Loaded and answering: ${readyEngines.join(", ")}.`
          : venvReady
            ? 'Installed, but no engine is running. Start it with "pnpm bluebox serve --local --spawn-voice".'
            : "Run packages/voice/native/setup-voice-env.sh --local to install local voice models.",
    },
    {
      id: "call-brain",
      layer: "brain",
      label: "Call Brain (Agent MCP First)",
      status: modelRunning ? "ready" : "optional",
      detail: modelRunning
        ? `${brain.selected.label} (${brain.selected.model}) answers. An agent waiting in call_relay_poll goes first.`
        : "No language model is running. Start one (pnpm bluebox brain start --local, Ollama, LM Studio), or let an agent wait in call_relay_poll.",
    },
  ];

  const needsTheMac = isHosted && process.platform === "darwin" && !carrierSipReady && !carrierStreamsReady;
  const whenMissing = needsTheMac ? ("action_needed" as const) : ("optional" as const);
  const macItems: readonly SetupCheckItem[] = [
    {
      id: "mac-blackhole",
      layer: "phone-mac",
      label: "The sound part (Bluebox Sound or BlackHole)",
      status: blackHoleReady ? "ready" : whenMissing,
      detail:
        soundPart === undefined
          ? 'It is not there yet. Without it the other side hears nothing. "pnpm bluebox do setup_next" opens its installer.'
          : `${soundPart} is there, so the other side can hear Bluebox.`,
      settingsPane: "audio",
    },
    {
      id: "mac-accessibility",
      layer: "phone-mac",
      label: "BlueboxHelper, which presses Call and End",
      status: helperTooOld ? "action_needed" : accessibilityTrusted ? "ready" : whenMissing,
      detail: helperTooOld
        ? HELPER_TOO_OLD_MESSAGE
        : accessibilityTrusted
          ? "This Mac lets it press."
          : "This Mac does not let it press yet. Without that Bluebox cannot hang up, so it starts no call. Switch on BlueboxHelper under System Settings, Privacy & Security, Accessibility.",
      settingsPane: "accessibility",
    },
    {
      id: "mac-contacts",
      layer: "phone-mac",
      label: "Your Contacts",
      status: "optional",
      detail: "Bluebox only reads them. Your Mac asks once, when you call somebody by name.",
      settingsPane: "contacts",
    },
  ];
  const items: SetupCheckItem[] = [
    ...(isHosted ? hostedItems : localItems),
    {
      id: "carrier-sip",
      layer: "phone-carrier",
      label: isHosted ? "Calls through a phone company, without an iPhone" : "Carrier Direct SIP / Streams",
      status: streamsCannotHangUp ? "action_needed" : carrierSipReady || carrierStreamsReady ? "ready" : "optional",
      detail:
        [
          ...(carrierSipReady ? [`Direct SIP configured (${sipHost}) — zero popups, zero tunnels.`] : []),
          ...(carrierStreamsReady
            ? [
                "Twilio / Telnyx webhooks are checked and accepted at /api/telephony/{twiml,texml,stream}. They need a public address (serve --issuer).",
                `${streamsCannotHangUp ? "Bluebox cannot hang up these calls yet. " : ""}Hanging up needs TELNYX_API_KEY for Telnyx and TWILIO_AUTH_TOKEN for Twilio.`,
              ]
            : []),
        ].join(" ") ||
        (isHosted ? "For developers only. How it is done stands in the README." : "") ||
        "Optional: set BLUEBOX_SIP_HOST/USER/PASSWORD (Telnyx, Twilio SIP, VoIP.ms, SignalWire) for phone calls. For Media Streams set TWILIO_AUTH_TOKEN for Twilio, or TELNYX_PUBLIC_KEY and TELNYX_API_KEY for Telnyx. Bluebox needs the token or the API key to hang up.",
    },
    ...(process.platform === "darwin" ? macItems : [{ id: "no-mac", layer: "phone-mac" as const, label: "Phone calls", status: "optional" as const, detail: `${NOT_A_MAC} So nobody can be called from here.` }]),
  ];

  return {
    platform: process.platform,
    helperAppPath,
    helperAppExists,
    accessibilityTrusted,
    blackHoleReady,
    mayHear: hears,
    carrierSipReady,
    carrierStreamsReady,
    items,
  };
}

export async function inspectSetupStatus(
  dataDir: string,
  voiceClient: VoiceClient,
  options?: { readonly bypassCache?: boolean },
): Promise<SetupStatusReport> {
  const now = Date.now();
  if (!options?.bypassCache) {
    const cached = setupReportCache.get(dataDir);
    if (cached && cached.expiresAt > now) {
      return cached.report;
    }
    const pending = setupInFlight.get(dataDir);
    if (pending) {
      return pending;
    }
  }
  const task = computeSetupStatus(dataDir, voiceClient)
    .then((report) => {
      setupReportCache.set(dataDir, { report, expiresAt: Date.now() + SETUP_CACHE_TTL_MS });
      return report;
    })
    .finally(() => {
      setupInFlight.delete(dataDir);
    });
  setupInFlight.set(dataDir, task);
  return task;
}

function installSkillToAgentRoots(skillSourcePath: string): readonly string[] {
  if (!fs.existsSync(skillSourcePath)) return [];
  const home = os.homedir();
  const shared = { folder: path.join(home, ".agents", "skills"), isThere: fs.existsSync(path.join(home, ".agents")) };
  const installed: string[] = [];
  for (const folder of new Set([shared, ...skillFolders(home)].filter(({ isThere }) => isThere).map(({ folder: one }) => one))) {
    const targetDir = path.join(folder, "bluebox");
    fs.mkdirSync(targetDir, { recursive: true });
    const targetFile = path.join(targetDir, "SKILL.md");
    fs.copyFileSync(skillSourcePath, targetFile);
    installed.push(targetFile);
  }
  return installed;
}

export const setupCommand = defineCommand({
  name: "setup",
  summary: "See what is ready for calls, open the right settings of the Mac, or give your AI agents the words for Bluebox",
  usage: "bluebox setup [--local] [--open accessibility|contacts|microphone|audio|reveal-helper] [--install-skill] [--data-dir <dir>] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    open: { kind: "string", description: "Open macOS System Settings pane: accessibility | contacts | microphone | audio | reveal-helper" },
    local: LOCAL_FLAG,
    "install-skill": { kind: "boolean", description: "Install the Bluebox SKILL.md for every agent on this computer" },
  },
  run: async ({ flags }, ctx) => {
    const { createCliVoiceClient, resolveDataDir } = await import("../context.ts");
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);

    if (flags["install-skill"] === true) {
      const monorepoSkill = path.join(ctx.rootDir, "skills", "bluebox", "SKILL.md");
      const packagedSkill = path.join(ctx.rootDir, "SKILL.md");
      const skillSrc = fs.existsSync(monorepoSkill) ? monorepoSkill : packagedSkill;
      const installed = installSkillToAgentRoots(skillSrc);
      if (installed.length === 0) {
        return {
          ok: false,
          exitCode: 1,
          message: fs.existsSync(skillSrc)
            ? `No agent was found (looked for ${skillFolders("").map(({ name }) => name).join(", ")}). Install an agent first, then run this again.`
            : `The skill file is missing: ${skillSrc}`,
        };
      }
      return {
        ok: true,
        data: { installed },
        lines: [
          `Installed Bluebox skill into ${String(installed.length)} agent root(s):`,
          ...installed.map((p) => `  - ${p}`),
        ],
      };
    }

    const openPaneRaw = flags.open?.trim().toLowerCase();
    if (openPaneRaw) {
      if (
        openPaneRaw !== "accessibility" &&
        openPaneRaw !== "contacts" &&
        openPaneRaw !== "microphone" &&
        openPaneRaw !== "audio" &&
        openPaneRaw !== "reveal-helper"
      ) {
        return {
          ok: false,
          exitCode: 2,
          message: `Unknown settings pane "${openPaneRaw}". Use accessibility, contacts, microphone, audio, or reveal-helper.`,
        };
      }
      const opened = openMacSystemSettingsPane(openPaneRaw, dataDir);
      if (!opened.ok) {
        return {
          ok: false,
          exitCode: 1,
          message: opened.detail,
          data: { pane: openPaneRaw, ...opened },
        };
      }
      return {
        ok: true,
        data: { pane: openPaneRaw, ...opened },
        lines: [opened.detail],
      };
    }

    const report = await inspectSetupStatus(dataDir, createCliVoiceClient({ dataDir, local: flags.local }), { bypassCache: true });
    const isWaiting = report.items.some(({ status }) => status === "action_needed");
    return {
      ok: true,
      data: report,
      lines: [
        isWaiting ? "What is ready on this computer, and what is not yet:" : "Everything that has to be ready on this computer is.",
        ...(process.platform === "darwin" && isWaiting ? [`  ${THE_EASY_WAY}`] : []),
        ...report.items.map((item) => `  [${item.status === "ready" ? "OK" : item.status === "optional" ? "IF YOU LIKE" : "NOT YET"}] ${item.label}: ${item.detail}`),
      ],
    };
  },
});
