import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Sessions } from "@bluebox/core";
import type { VoiceClient } from "@bluebox/voice";
import { defineCommand } from "../runner.ts";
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
  readonly status: "ready" | "optional" | "check" | "action_needed";
  readonly detail: string;
  readonly settingsPane?: SetupSettingsPane;
}

interface SetupMissing {
  readonly id: string;
  readonly why: string;
}

export interface SetupStatusReport {
  readonly platform: string;
  readonly command: string;
  readonly helperAppPath: string;
  readonly helperAppExists: boolean;
  readonly accessibilityTrusted: boolean;
  readonly blackHoleReady: boolean;
  readonly carrierSipReady: boolean;
  readonly carrierStreamsReady: boolean;
  readonly canCall: boolean;
  readonly missing: readonly SetupMissing[];
  readonly items: readonly SetupCheckItem[];
}

const STATUS_MARKS: Readonly<Record<SetupCheckItem["status"], string>> = { ready: "OK", optional: "OPT", check: "CHECK", action_needed: "TODO" };
const STREAM_SECRETS = ["TWILIO_AUTH_TOKEN", "TELNYX_PUBLIC_KEY", "BLUEBOX_TELEPHONY_SECRET"];
const REOPEN_FOR_HELPER = "Quit Bluebox and open it again, and it puts the right one in place.";
const SETUP_CACHE_TTL_MS = 4_000;
const setupReportCache = new Map<string, { readonly report: SetupStatusReport; readonly expiresAt: number }>();
const setupInFlight = new Map<string, Promise<SetupStatusReport>>();

export function readCommand(
  command: string,
  args: readonly string[],
  keepOutputOnFailure = false,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(command, [...args], { encoding: "utf8", timeout: 5000, maxBuffer: 512 * 1024 }, (err, stdout) => {
      resolve(err && !keepOutputOnFailure ? undefined : stdout.trim());
    });
  });
}

export function resolvePhoneUiBin(dataDir: string): string {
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
  if (!fs.existsSync(binPath)) return undefined;

  if (fs.existsSync(appBundle)) {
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
          { encoding: "utf8", timeout: 5000, maxBuffer: 64 * 1024 },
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

  const raw = await readCommand(binPath, args, true);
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
    return { ok: false, detail: `System Settings deep links are macOS-only (current: ${process.platform}).` };
  }
  const appBundle = path.join(dataDir, "BlueboxHelper.app");
  if (pane === "reveal-helper") {
    const target = fs.existsSync(appBundle) ? appBundle : resolvePhoneUiBin(dataDir);
    if (!fs.existsSync(target)) {
      return { ok: false, detail: `BlueboxHelper.app not found at ${appBundle}. Run setup-voice-env.sh first.` };
    }
    spawn("open", ["-R", target], { stdio: "ignore", detached: true }).unref();
    return { ok: true, detail: `Revealed ${path.basename(target)} in Finder — drag it into Accessibility and toggle ON.` };
  }
  if (pane === "accessibility" && fs.existsSync(appBundle)) {
    spawn("open", ["-n", "-a", appBundle, "--args", "setup"], { stdio: "ignore", detached: true }).unref();
    return {
      ok: true,
      detail: "Opened macOS Accessibility for BlueboxHelper — toggle BlueboxHelper ON.",
    };
  }
  const url = SYSTEM_SETTINGS_PANE_URLS[pane];
  spawn("open", [url], { stdio: "ignore", detached: true }).unref();
  return { ok: true, detail: `Opened macOS System Settings (${url}).` };
}

async function computeSetupStatus(dataDir: string, voiceClient: VoiceClient): Promise<SetupStatusReport> {
  const [{ inspectVoiceEnvironment }, { HELPER_TOO_OLD_MESSAGE, isHelperTooOld }, { Effect }] = await Promise.all([
    import("@bluebox/voice"),
    import("@bluebox/phone"),
    import("effect"),
  ]);
  const env = inspectVoiceEnvironment(dataDir);
  const helperAppPath = path.join(dataDir, "BlueboxHelper.app");
  const helperBin = resolvePhoneUiBin(dataDir);
  const helperAppExists = fs.existsSync(helperAppPath) || fs.existsSync(helperBin);

  const [helperParsed, routeListOut, brain, voiceHealth] = await Promise.all([
    process.platform === "darwin" && helperAppExists
      ? runBlueboxHelper(dataDir, ["doctor"])
      : Promise.resolve(undefined),
    process.platform === "darwin" && fs.existsSync(env.audioRouteBin)
      ? readCommand(env.audioRouteBin, ["--list"])
      : Promise.resolve(undefined),
    discoverLiveBrain({ timeoutMs: 400 }),
    Effect.runPromise(voiceClient.health().pipe(Effect.catch(() => Effect.succeed(undefined)))),
  ]);

  const helperTooOld = helperParsed !== undefined && isHelperTooOld(helperParsed);
  const accessibilityTrusted = !helperTooOld && Boolean(helperParsed?.trusted);
  const blackHoleReady = Boolean(routeListOut && /blackhole/i.test(routeListOut));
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
    brain.selected.kind !== "chat-relay" && brain.probes.some((probe) => probe.kind === brain.selected.kind && probe.reachable);

  const onMac = process.platform === "darwin";
  const inApp = (process.env.BLUEBOX_HELPERS_DIR ?? "").trim() !== "";
  const macCallsWanted = onMac && !carrierSipReady && !carrierStreamsReady;
  const voicesRunning = readyEngines.length > 0;
  const appModelSilent = inApp && brain.selected.kind === "custom";
  const items: SetupCheckItem[] = [
    {
      id: "voice-local",
      layer: "voice",
      label: "Voices",
      status: voicesRunning ? "ready" : !venvReady || macCallsWanted ? "action_needed" : "optional",
      detail: voicesRunning
        ? `Loaded and answering: ${readyEngines.join(", ")}.`
        : venvReady
          ? inApp
            ? "Installed, but not running yet. They load for about a minute after Bluebox opens. If this stays, quit Bluebox and open it again."
            : 'Installed, but no engine is running. Start it with "pnpm bluebox serve --spawn-voice".'
          : inApp
            ? "Not set up yet. Bluebox downloads them, about 4 GB, when it opens. Quit Bluebox and open it again to try once more."
            : "Run packages/voice/native/setup-voice-env.sh to install local voice models.",
    },
    {
      id: "mac-blackhole",
      layer: "phone-mac",
      label: "BlackHole 2ch",
      status: blackHoleReady ? "ready" : macCallsWanted ? "action_needed" : "optional",
      detail: !onMac
        ? "Only for a Mac."
        : blackHoleReady
          ? "Installed. Bluebox speaks into a call through it."
          : `Bluebox speaks into a call through this free sound driver, which other people make. Download its installer and open it, and restart the Mac when it asks.${inApp ? "" : ' With Homebrew: "brew install blackhole-2ch".'}`,
    },
    {
      id: "mac-accessibility",
      layer: "phone-mac",
      label: "BlueboxHelper",
      status: accessibilityTrusted ? "ready" : helperTooOld || macCallsWanted ? "action_needed" : "optional",
      detail: !onMac
        ? "Only for a Mac."
        : !helperAppExists
          ? `Not in place yet. ${inApp ? REOPEN_FOR_HELPER : "Run packages/voice/native/setup-voice-env.sh to build it."}`
          : helperTooOld
            ? inApp
              ? `It is from an older Bluebox. ${REOPEN_FOR_HELPER}`
              : HELPER_TOO_OLD_MESSAGE
            : accessibilityTrusted
              ? "Allowed to press Call and End for you."
              : "It presses Call and End for you. Without it Bluebox cannot hang up, so it starts no call. Switch BlueboxHelper on under Accessibility.",
      ...(onMac && helperAppExists ? { settingsPane: "accessibility" as const } : {}),
    },
    {
      id: "mac-iphone",
      layer: "phone-mac",
      label: "Calls from Your iPhone",
      status: onMac ? "check" : "optional",
      detail: !onMac
        ? "Only for a Mac."
        : "Bluebox cannot see this from here. On the iPhone, open Settings, Apps, Phone, Calls on Other Devices, and turn this Mac on. Both must use the same Apple Account, and FaceTime must be signed in on the Mac.",
    },
    {
      id: "mac-listening",
      layer: "phone-mac",
      label: "Hearing the Call",
      status: onMac ? "check" : "optional",
      detail: !onMac
        ? "Only for a Mac."
        : "Bluebox cannot see this from here. At the first call macOS asks whether Bluebox may record the sound of other apps. That is how it hears the other side, so allow it.",
      ...(onMac ? { settingsPane: "audio" as const } : {}),
    },
    {
      id: "call-brain",
      layer: "brain",
      label: "Language Model",
      status: modelRunning ? "ready" : appModelSilent ? "check" : inApp ? "action_needed" : "optional",
      detail: modelRunning
        ? `${brain.selected.label} (${brain.selected.model}) answers. An agent waiting in call_relay_poll goes first.`
        : appModelSilent
          ? `The model at ${brain.selected.baseUrl} did not answer. Check that it is running and that its address and key are right.`
          : inApp
            ? "It plans the call and talks on it. Open Calls for You and enter the address of your own model, or sign in once the hosted service is open."
            : "No language model is running. Start one (pnpm bluebox brain start, Ollama, LM Studio), or let an agent wait in call_relay_poll.",
    },
    {
      id: "mac-contacts",
      layer: "phone-mac",
      label: "Contacts",
      status: "optional",
      detail: onMac ? "Lets Bluebox look up a number by name. It only reads them." : "Only for a Mac.",
      ...(onMac ? { settingsPane: "contacts" as const } : {}),
    },
    {
      id: "carrier-sip",
      layer: "phone-carrier",
      label: "Phone Company Account",
      status: streamsCannotHangUp ? "action_needed" : carrierSipReady || carrierStreamsReady ? "ready" : "optional",
      detail:
        [
          ...(carrierSipReady ? [`Calls can go through ${sipHost}.`] : []),
          ...(carrierStreamsReady
            ? [
                "Twilio / Telnyx webhooks are checked and accepted at /api/telephony/{twiml,texml,stream}. They need a public address (serve --issuer).",
                `${streamsCannotHangUp ? "Bluebox cannot hang up these calls yet. " : ""}Hanging up needs TELNYX_API_KEY for Telnyx and TWILIO_AUTH_TOKEN for Twilio.`,
              ]
            : []),
        ].join(" ") ||
        (inApp
          ? "For calls without an iPhone. This is set up and used in the terminal, not in this window."
          : "For calls without an iPhone: set BLUEBOX_SIP_HOST/USER/PASSWORD (Telnyx, Twilio SIP, VoIP.ms, SignalWire). For Media Streams set TWILIO_AUTH_TOKEN for Twilio, or TELNYX_PUBLIC_KEY and TELNYX_API_KEY for Telnyx. Bluebox needs the token or the API key to hang up."),
    },
  ];

  const canCall = onMac && Sessions.macCanCall(blackHoleReady, voicesRunning, helperAppExists, accessibilityTrusted);
  const missing: SetupMissing[] =
    canCall || !onMac
      ? []
      : [
          ...(helperAppExists && accessibilityTrusted
            ? []
            : [
                {
                  id: "mac-accessibility",
                  why: !helperAppExists
                    ? "BlueboxHelper, which presses Call and End, is not in place."
                    : helperTooOld
                      ? "BlueboxHelper is from an older Bluebox and cannot hang up."
                      : "BlueboxHelper may not press Call and End yet.",
                },
              ]),
          ...(blackHoleReady ? [] : [{ id: "mac-blackhole", why: "BlackHole 2ch is not installed, and Bluebox speaks into the call through it." }]),
          ...(voicesRunning ? [] : [{ id: "voice-local", why: "The voices are not running yet." }]),
        ];

  return {
    platform: process.platform,
    command: "pnpm bluebox",
    helperAppPath,
    helperAppExists,
    accessibilityTrusted,
    blackHoleReady,
    carrierSipReady,
    carrierStreamsReady,
    canCall,
    missing,
    items,
  };
}

export async function missingForMacCall(dataDir: string, voiceClient: VoiceClient): Promise<readonly string[]> {
  if (process.platform !== "darwin") return ["A call through an iPhone needs a Mac."];
  const { missing } = await inspectSetupStatus(dataDir, voiceClient, { bypassCache: true });
  return missing.length === 0 ? [] : [...missing.map(({ why }) => why), "The Setup tab shows how to fix this."];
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
  const roots = [
    path.join(home, ".agents", "skills"),
    path.join(home, ".claude", "skills"),
    path.join(home, ".gemini", "antigravity", "skills"),
    path.join(home, ".codex", "skills"),
  ];
  const installed: string[] = [];
  for (const root of roots) {
    const parent = path.dirname(root);
    if (!fs.existsSync(parent)) continue;
    const targetDir = path.join(root, "bluebox");
    fs.mkdirSync(targetDir, { recursive: true });
    const targetFile = path.join(targetDir, "SKILL.md");
    fs.copyFileSync(skillSourcePath, targetFile);
    installed.push(targetFile);
  }
  return installed;
}

export const setupCommand = defineCommand({
  name: "setup",
  summary: "Inspect 3-layer readiness (Phone, Voice, Brain), open macOS System Settings panes in 1 click, or install the Bluebox skill globally",
  usage: "bluebox setup [--open accessibility|contacts|microphone|audio|reveal-helper] [--install-skill] [--data-dir <dir>] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    open: { kind: "string", description: "Open macOS System Settings pane: accessibility | contacts | microphone | audio | reveal-helper" },
    "install-skill": { kind: "boolean", description: "Install Bluebox SKILL.md into detected local agent skill roots (~/.agents, ~/.claude, ~/.gemini/antigravity, ~/.codex)" },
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
            ? "No agent was found (looked for ~/.agents, ~/.claude, ~/.codex and ~/.gemini/antigravity). Install an agent first, then run this again."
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

    const report = await inspectSetupStatus(dataDir, createCliVoiceClient({ dataDir }), { bypassCache: true });
    return {
      ok: true,
      data: report,
      lines: [
        `Bluebox 3-Layer Setup (${report.platform}, dataDir=${dataDir})`,
        ...report.items.map(
          (item) => `  [${STATUS_MARKS[item.status]}] ${item.label}: ${item.detail}`,
        ),
      ],
    };
  },
});
