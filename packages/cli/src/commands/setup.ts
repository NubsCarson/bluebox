import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { inspectVoiceEnvironment } from "@bluebox/voice";
import { resolveDataDir } from "../context.ts";
import { defineCommand } from "../runner.ts";
import { discoverLiveBrain } from "./brain.ts";

export type SetupSettingsPane = "accessibility" | "contacts" | "microphone" | "audio";

export const SYSTEM_SETTINGS_PANE_URLS: Readonly<Record<SetupSettingsPane, string>> = {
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

function runQuickCmd(cmd: string, args: readonly string[]): string | undefined {
  try {
    return execFileSync(cmd, [...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 4000,
    }).trim();
  } catch {
    return undefined;
  }
}

export function resolvePhoneUiBin(dataDir: string): string {
  const appExec = path.join(dataDir, "BlueboxHelper.app", "Contents", "MacOS", "bluebox-phone-ui");
  if (fs.existsSync(appExec)) return appExec;
  return path.join(dataDir, "bin", "bluebox-phone-ui");
}

export function openMacSystemSettingsPane(
  pane: SetupSettingsPane,
  dataDir: string,
): { readonly ok: boolean; readonly detail: string } {
  if (process.platform !== "darwin") {
    return { ok: false, detail: `System Settings deep links are macOS-only (current: ${process.platform}).` };
  }
  const helperBin = resolvePhoneUiBin(dataDir);
  if (pane === "accessibility" && fs.existsSync(helperBin)) {
    const out = runQuickCmd(helperBin, ["setup"]);
    if (out) {
      return {
        ok: true,
        detail: "Opened macOS Accessibility prompt & Settings for BlueboxHelper.",
      };
    }
  }
  const url = SYSTEM_SETTINGS_PANE_URLS[pane];
  spawn("open", [url], { stdio: "ignore", detached: true }).unref();
  return { ok: true, detail: `Opened macOS System Settings (${url}).` };
}

export async function inspectSetupStatus(dataDir: string): Promise<{
  readonly platform: string;
  readonly helperAppPath: string;
  readonly helperAppExists: boolean;
  readonly accessibilityTrusted: boolean;
  readonly blackHoleReady: boolean;
  readonly carrierSipReady: boolean;
  readonly carrierStreamsReady: boolean;
  readonly items: readonly SetupCheckItem[];
}> {
  const env = inspectVoiceEnvironment(dataDir);
  const helperAppPath = path.join(dataDir, "BlueboxHelper.app");
  const helperBin = resolvePhoneUiBin(dataDir);
  const helperAppExists = fs.existsSync(helperAppPath) || fs.existsSync(helperBin);

  let accessibilityTrusted = false;
  if (process.platform === "darwin" && fs.existsSync(helperBin)) {
    const raw = runQuickCmd(helperBin, ["doctor"]);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { readonly trusted?: boolean };
        accessibilityTrusted = Boolean(parsed.trusted);
      } catch {
        accessibilityTrusted = false;
      }
    }
  }

  let blackHoleReady = false;
  if (process.platform === "darwin" && fs.existsSync(env.audioRouteBin)) {
    const listOut = runQuickCmd(env.audioRouteBin, ["--list"]);
    blackHoleReady = Boolean(listOut && /blackhole/i.test(listOut));
  }

  const sipHost = process.env.BLUEBOX_SIP_HOST?.trim() ?? "";
  const sipUser = process.env.BLUEBOX_SIP_USER?.trim() ?? "";
  const carrierSipReady = sipHost !== "" && sipUser !== "";
  const carrierStreamsReady = Boolean(process.env.TWILIO_ACCOUNT_SID || process.env.TELNYX_API_KEY);
  const brain = await discoverLiveBrain({ timeoutMs: 400 });
  const venvReady = fs.existsSync(process.env.BLUEBOX_VOICE_PYTHON ?? env.venvPython);

  const items: SetupCheckItem[] = [
    {
      id: "voice-local",
      layer: "voice",
      label: "Local Voice Engine ($0)",
      status: venvReady ? "ready" : "action_needed",
      detail: venvReady
        ? "Paradee-8M, Kokoro-82M, Pocket-TTS cloning, and Phonon-2 MLX ready locally."
        : "Run packages/voice/native/setup-voice-env.sh to install local voice models.",
    },
    {
      id: "carrier-sip",
      layer: "phone-carrier",
      label: "Carrier Direct SIP / Streams (Zero-Click)",
      status: carrierSipReady || carrierStreamsReady ? "ready" : "optional",
      detail: carrierSipReady
        ? `Direct SIP configured (${sipHost}) — zero popups, zero tunnels.`
        : carrierStreamsReady
          ? "Twilio / Telnyx Media Streams configured at /api/telephony/{twiml,texml,stream}."
          : "Optional: set BLUEBOX_SIP_HOST/USER/PASSWORD (Telnyx, Twilio SIP, VoIP.ms, SignalWire) for zero-click PSTN.",
    },
    {
      id: "mac-blackhole",
      layer: "phone-mac",
      label: "Mac Continuity Audio (BlackHole 2ch)",
      status: process.platform !== "darwin" ? "optional" : blackHoleReady ? "ready" : "optional",
      detail:
        process.platform !== "darwin"
          ? "macOS only"
          : blackHoleReady
            ? "BlackHole 2ch virtual audio detected."
            : "Optional (for free iPhone Continuity): brew install blackhole-2ch.",
      ...(process.platform === "darwin" ? { settingsPane: "audio" as const } : {}),
    },
    {
      id: "mac-accessibility",
      layer: "phone-mac",
      label: "BlueboxHelper.app Accessibility (Auto-Click Banner)",
      status: process.platform !== "darwin" ? "optional" : accessibilityTrusted ? "ready" : "optional",
      detail:
        process.platform !== "darwin"
          ? "macOS only"
          : accessibilityTrusted
            ? "Accessibility granted — NotificationCenter 'Click to Call' & 'End' auto-press enabled."
            : "Optional (for hands-free iPhone Continuity): toggle BlueboxHelper ON in Accessibility.",
      ...(process.platform === "darwin" ? { settingsPane: "accessibility" as const } : {}),
    },
    {
      id: "mac-contacts",
      layer: "phone-mac",
      label: "macOS Contacts Lookup (Read-Only)",
      status: "optional",
      detail: "Optional: allows calling by contact name without typing E.164 numbers.",
      ...(process.platform === "darwin" ? { settingsPane: "contacts" as const } : {}),
    },
    {
      id: "call-brain",
      layer: "brain",
      label: "Call Brain (Agent MCP First)",
      status: "ready",
      detail: `Connected MCP agent drives calls automatically; standalone fallback: ${brain.selected.label} (${brain.selected.model}).`,
    },
  ];

  return {
    platform: process.platform,
    helperAppPath,
    helperAppExists,
    accessibilityTrusted,
    blackHoleReady,
    carrierSipReady,
    carrierStreamsReady,
    items,
  };
}

export const setupCommand = defineCommand({
  name: "setup",
  summary: "Inspect 3-layer readiness (Phone, Voice, Brain) and open macOS System Settings panes in 1 click",
  usage: "bluebox setup [--open accessibility|contacts|microphone|audio] [--data-dir <dir>] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
    open: { kind: "string", description: "Open macOS System Settings pane: accessibility | contacts | microphone | audio" },
  },
  run: async ({ flags }, ctx) => {
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const openPaneRaw = flags.open?.trim().toLowerCase();
    if (openPaneRaw) {
      if (
        openPaneRaw !== "accessibility" &&
        openPaneRaw !== "contacts" &&
        openPaneRaw !== "microphone" &&
        openPaneRaw !== "audio"
      ) {
        return {
          ok: false,
          exitCode: 2,
          message: `Unknown settings pane "${openPaneRaw}". Use accessibility, contacts, microphone, or audio.`,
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

    const report = await inspectSetupStatus(dataDir);
    return {
      ok: true,
      data: report,
      lines: [
        `Bluebox 3-Layer Setup (${report.platform}, dataDir=${dataDir})`,
        ...report.items.map(
          (item) => `  [${item.status === "ready" ? "OK" : item.status === "optional" ? "OPT" : "TODO"}] ${item.label}: ${item.detail}`,
        ),
      ],
    };
  },
});
