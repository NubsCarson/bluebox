// spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely"
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { probeCommandOnPath } from "@bluebox/voice";

const ADB_LIMIT_MS = 8000;
const KEY_ANSWER = "5";
const KEY_END = "6";
const DIALABLE = /^[+0-9*#]+$/;
const REFUSED_BY_PHONE = /Exception|Permission Denial|^Error:/m;
const LIVE_TELECOM_STATES = "ACTIVE|ANSWERED|ON_HOLD|DIALING|CONNECTING|PULLING|SELECT_PHONE_ACCOUNT|SIMULATED_RINGING|RINGING";
const TELECOM_CALL_LINE = new RegExp(
  `\\bTC@\\w+[^A-Za-z_]*(?:state=)?(${LIVE_TELECOM_STATES}|NEW|DISCONNECTING|DISCONNECTED|ABORTED|AUDIO_PROCESSING)\\b`,
);
const TELECOM_STATE_LINE = new RegExp(`^\\s*(?:m?State|Call state)\\s*[:=]\\s*(${LIVE_TELECOM_STATES})\\b`, "i");

export const ADB_MISSING_MESSAGE =
  "adb is not installed on this computer, so Bluebox cannot control the Android phone. Install the Android platform tools, or set BLUEBOX_ADB to the adb program.";

function usualAdbFiles(platform: string, env: Readonly<Record<string, string | undefined>>, home: string): readonly string[] {
  const paths = platform === "win32" ? path.win32 : path.posix;
  const name = platform === "win32" ? "adb.exe" : "adb";
  const sdks = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT].flatMap((sdk) => (sdk === undefined || sdk.trim() === "" ? [] : [sdk.trim()]));
  return [
    ...(platform === "win32" ? [] : ["/opt/homebrew/bin/adb", "/usr/local/bin/adb"]),
    ...sdks.map((sdk) => paths.join(sdk, "platform-tools", name)),
    ...(platform === "darwin" ? [paths.join(home, "Library", "Android", "sdk", "platform-tools", name)] : []),
    ...(platform === "linux" ? [paths.join(home, "Android", "Sdk", "platform-tools", name)] : []),
    ...(platform === "win32" && (env.LOCALAPPDATA ?? "").trim() !== ""
      ? [paths.join((env.LOCALAPPDATA ?? "").trim(), "Android", "Sdk", "platform-tools", name)]
      : []),
  ];
}

function isExecutableFile(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export function adbFile(
  platform: string = process.platform,
  env: Readonly<Record<string, string | undefined>> = process.env,
  home: string = os.homedir(),
  isProgram: (file: string) => boolean = isExecutableFile,
): string {
  const chosen = env.BLUEBOX_ADB?.trim();
  if (chosen) return chosen;
  return probeCommandOnPath("adb", { platform, env, isExecutable: isProgram }) ?? usualAdbFiles(platform, env, home).find(isProgram) ?? "adb";
}

export function adbProgram(): { readonly command: string; readonly args: readonly string[] } {
  const chosen = adbFile();
  const kind = path.extname(chosen).toLowerCase();
  return kind === ".mjs" || kind === ".js" || kind === ".ts"
    ? { command: process.execPath, args: [chosen] }
    : { command: chosen, args: [] };
}

export type AdbCallState = "idle" | "ringing" | "dialing" | "active" | "offhook";

export interface AdbPhone {
  readonly whyNotReady: () => Promise<string | undefined>;
  readonly callState: () => Promise<AdbCallState | undefined>;
  readonly dial: (number: string) => Promise<AdbDial>;
  readonly answer: () => Promise<string>;
  readonly end: () => Promise<string>;
}

export interface AdbDial {
  readonly trouble: string;
  readonly maybePlaced: boolean;
}

interface AdbAnswer {
  readonly missing: boolean;
  readonly failed: boolean;
  readonly silent: boolean;
  readonly text: string;
}

export function parseTelephonyCallState(dump: string): "idle" | "ringing" | "offhook" | undefined {
  const seen = [...dump.matchAll(/\bmCallState\s*[=:]\s*([0-2])\b/g)].map((found) => Number(found[1]));
  if (seen.length === 0) return undefined;
  const busiest = Math.max(...seen);
  return busiest === 2 ? "offhook" : busiest === 1 ? "ringing" : "idle";
}

export function parseTelecomCallState(dump: string): "active" | "dialing" | "ringing" | undefined {
  const lines = dump.split(/\r?\n/);
  const start = lines.findIndex((line) => /^\s*mCalls\s*:/.test(line));
  const rest = start === -1 ? [] : lines.slice(start + 1);
  const end = rest.findIndex((line) => /^\s*m[A-Z]\w*\s*:/.test(line));
  const section = end === -1 ? rest : rest.slice(0, end);
  const states = [
    ...section.flatMap((line) => TELECOM_CALL_LINE.exec(line)?.[1] ?? []),
    ...(start === -1 ? lines.flatMap((line) => TELECOM_STATE_LINE.exec(line)?.[1]?.toUpperCase() ?? []) : []),
  ];
  if (states.some((state) => state === "ACTIVE" || state === "ANSWERED" || state === "ON_HOLD")) return "active";
  if (states.some((state) => ["DIALING", "CONNECTING", "PULLING", "SELECT_PHONE_ACCOUNT"].includes(state))) return "dialing";
  if (states.some((state) => state === "RINGING" || state === "SIMULATED_RINGING")) return "ringing";
  return undefined;
}

function firstLine(text: string): string {
  return text.trim().split(/\r?\n/)[0]?.trim() ?? "";
}

export function createAdbPhone(serial?: string): AdbPhone {
  const program = adbProgram();
  const device = serial === undefined || serial === "" ? [] : ["-s", serial];
  const adb = (args: readonly string[]): Promise<AdbAnswer> =>
    new Promise((resolve) => {
      execFile(
        program.command,
        [...program.args, ...device, ...args],
        { timeout: ADB_LIMIT_MS, killSignal: "SIGKILL", maxBuffer: 16 * 1024 * 1024, windowsHide: true, encoding: "utf8" },
        (failure, stdout, stderr) => {
          resolve({
            missing: failure !== null && (failure as NodeJS.ErrnoException).code === "ENOENT",
            failed: failure !== null,
            silent: failure !== null && failure.killed === true,
            text: failure === null ? stdout : `${stdout}\n${stderr}`.trim() || failure.message,
          });
        },
      );
    });
  const shell = (...args: readonly string[]) => adb(["shell", ...args]);
  const refusal = (what: string, answer: AdbAnswer): string => {
    if (answer.missing) return ADB_MISSING_MESSAGE;
    const said = firstLine(answer.text);
    return answer.failed || /Error|Exception|Permission Denial/i.test(answer.text)
      ? `adb could not ${what}${said === "" ? "." : `: ${said}`}`
      : "";
  };

  return {
    whyNotReady: async () => {
      const answer = await adb(["get-state"]);
      if (answer.missing) return ADB_MISSING_MESSAGE;
      if (!answer.failed && firstLine(answer.text) === "device") return undefined;
      const said = answer.text.toLowerCase();
      if (said.includes("unauthorized")) {
        return "The Android phone has not allowed this computer to control it. Unlock the phone, accept the USB debugging question on its screen, and try again.";
      }
      if (said.includes("more than one")) {
        return "More than one Android device is connected, and Bluebox does not know which is the phone. Save the phone again with its adb serial number.";
      }
      if (said.includes("no devices") || said.includes("not found") || said.includes("offline")) {
        return "adb does not see the Android phone. Connect it by USB, switch USB debugging on in its developer settings, and try again.";
      }
      return `adb could not reach the Android phone: ${firstLine(answer.text) || "it gave no reason"}`;
    },
    callState: async () => {
      const registry = await shell("dumpsys", "telephony.registry");
      const coarse = registry.failed ? undefined : parseTelephonyCallState(registry.text);
      if (coarse === undefined) return undefined;
      if (coarse !== "offhook") return coarse;
      const telecom = await shell("dumpsys", "telecom");
      const fine = telecom.failed ? undefined : parseTelecomCallState(telecom.text);
      return fine === "active" || fine === "dialing" ? fine : "offhook";
    },
    dial: async (number) => {
      if (!DIALABLE.test(number)) return { trouble: "This is not a number a phone can dial.", maybePlaced: false };
      const answer = await shell("am", "start", "-a", "android.intent.action.CALL", "-d", `tel:${number.replaceAll("#", "%23")}`);
      const trouble = refusal("start the call", answer);
      return {
        trouble,
        maybePlaced: trouble !== "" && !answer.missing && (answer.silent || !REFUSED_BY_PHONE.test(answer.text)),
      };
    },
    answer: async () => refusal("answer the call", await shell("input", "keyevent", KEY_ANSWER)),
    end: async () => refusal("end the call", await shell("input", "keyevent", KEY_END)),
  };
}
