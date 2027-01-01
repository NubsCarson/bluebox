// spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isRecord, tryParseJson, tryParseJsonRecord } from "@bluebox/core";
import { barePythonCommand, readTextIfExists, resolveNativeFile, writePrivateFile } from "@bluebox/voice";

const PHONE_FILE = "phone.json";
const LIST_LIMIT_MS = 6000;
const LONGEST_ADDRESS = 128;
const LONGEST_NAME = 200;
export function bridgeInstallHint(platform: string = process.platform): string {
  if (platform === "win32") {
    return "It is built with the .NET 8 SDK: install that (winget install Microsoft.DotNet.SDK.8), then run scripts\\install.ps1 again.";
  }
  if (platform === "darwin") {
    return "It is built with Apple's command line tools: run xcode-select --install, then run the Bluebox install line again without BLUEBOX_VOICES=no.";
  }
  if (platform === "linux") {
    return "It needs python3: install it, then run the Bluebox install line again.";
  }
  return "Calls through a paired phone work on a Mac, on Linux and on Windows.";
}

export const NO_BRIDGE_MESSAGE = `The program that connects Bluebox to a paired phone is not installed on this computer. ${bridgeInstallHint()}`;
const BRIDGE_UNCLEAR_MESSAGE = "The program that connects Bluebox to a paired phone gave an answer Bluebox does not understand.";

export type PhoneControl = "bluetooth" | "adb";
export type BridgeAdapter = "on" | "off" | "missing";
export type BridgeCallState = "dialing" | "alerting" | "incoming" | "active" | "ended";
export type BridgeRate = 8000 | 16000;

export interface SavedPhone {
  readonly address: string;
  readonly name: string;
  readonly control: PhoneControl;
  readonly adbSerial?: string;
  readonly audioDevice?: string;
}

export interface PairedPhone {
  readonly address: string;
  readonly name: string;
  readonly connected: boolean;
}

export interface SoundDevice {
  readonly id: string;
  readonly name: string;
  readonly input: boolean;
  readonly output: boolean;
}

export interface PhoneBlock {
  readonly message: string;
  readonly control: string;
}

export interface PhoneList {
  readonly adapter: BridgeAdapter;
  readonly phones: readonly PairedPhone[];
  readonly problems: readonly string[];
  readonly sounds?: readonly SoundDevice[];
  readonly blocks?: readonly PhoneBlock[];
}

export type BridgeEvent =
  | {
      readonly event: "ready";
      readonly phone: { readonly address: string; readonly name: string };
      readonly canDial: boolean;
      readonly rate: BridgeRate;
    }
  | { readonly event: "call"; readonly state: BridgeCallState; readonly number?: string }
  | { readonly event: "audio"; readonly open: boolean }
  | { readonly event: "pcm"; readonly data: string }
  | { readonly event: "error"; readonly message: string; readonly fatal: boolean };

export type BridgeCommand =
  | { readonly cmd: "dial"; readonly number: string }
  | { readonly cmd: "answer" }
  | { readonly cmd: "hangup" }
  | { readonly cmd: "mine" }
  | { readonly cmd: "pcm"; readonly data: string }
  | { readonly cmd: "flush" }
  | { readonly cmd: "quit" };

export interface BridgeProgram {
  readonly command: string;
  readonly args: string[];
}

const CALL_STATES: ReadonlySet<string> = new Set(["dialing", "alerting", "incoming", "active", "ended"]);

function isPlainArgument(value: unknown, longest: number): value is string {
  return (
    typeof value === "string" &&
    value !== "" &&
    value.length <= longest &&
    value.trim() === value &&
    !value.startsWith("-") &&
    !/\p{Cc}/u.test(value)
  );
}

function checkPhone(phone: Readonly<Record<string, unknown>>): SavedPhone | string {
  if (!isPlainArgument(phone.address, LONGEST_ADDRESS)) {
    return "This is not the address of a paired phone. Nothing was saved.";
  }
  if (typeof phone.name !== "string" || phone.name.length > LONGEST_NAME || /\p{Cc}/u.test(phone.name)) {
    return "This is not the name of a paired phone. Nothing was saved.";
  }
  if (phone.control !== "bluetooth" && phone.control !== "adb") {
    return 'A paired phone is controlled over "bluetooth" or over "adb". Nothing was saved.';
  }
  if (phone.adbSerial !== undefined && (!isPlainArgument(phone.adbSerial, LONGEST_ADDRESS) || /\s/u.test(phone.adbSerial))) {
    return "This is not the serial number that adb shows for a phone. Nothing was saved.";
  }
  if (phone.audioDevice !== undefined && !isPlainArgument(phone.audioDevice, LONGEST_NAME)) {
    return "This is not the name of a sound device. Nothing was saved.";
  }
  return {
    address: phone.address,
    name: phone.name,
    control: phone.control,
    ...(phone.adbSerial === undefined ? {} : { adbSerial: phone.adbSerial }),
    ...(phone.audioDevice === undefined ? {} : { audioDevice: phone.audioDevice }),
  };
}

export function readPhone(dataDir: string): SavedPhone | undefined {
  const saved = tryParseJsonRecord(readTextIfExists(path.join(dataDir, PHONE_FILE)) ?? "");
  const checked = saved === undefined ? "" : checkPhone(saved);
  return typeof checked === "string" ? undefined : checked;
}

export function savePhone(dataDir: string, phone: SavedPhone): string {
  const checked = checkPhone({ ...phone });
  if (typeof checked === "string") return checked;
  writePrivateFile(path.join(dataDir, PHONE_FILE), `${JSON.stringify(checked, undefined, 2)}\n`);
  return "";
}

export function forgetPhone(dataDir: string): void {
  fs.rmSync(path.join(dataDir, PHONE_FILE), { force: true });
}

function programFor(file: string): BridgeProgram {
  const kind = path.extname(file).toLowerCase();
  if (kind === ".mjs" || kind === ".js" || kind === ".ts") return { command: process.execPath, args: [file] };
  if (kind === ".py") return { command: barePythonCommand(), args: [file] };
  return { command: file, args: [] };
}

export function bridgeFile(dataDir: string, platform: string = process.platform, home: string = path.join(os.homedir(), ".bluebox")): string | undefined {
  const chosen = process.env.BLUEBOX_HANDSFREE_BRIDGE?.trim();
  if (chosen) return chosen;
  if (platform === "linux") return resolveNativeFile("bluebox_handsfree_linux.py");
  if (platform !== "darwin" && platform !== "win32") return undefined;
  const name = platform === "darwin" ? "bluebox-handsfree" : "bluebox-handsfree.exe";
  const [own, shared] = [path.join(dataDir, "bin", name), path.join(home, "bin", name)];
  return !fs.existsSync(own) && fs.existsSync(shared) ? shared : own;
}

export function bridgeCommand(dataDir: string): BridgeProgram | undefined {
  const file = bridgeFile(dataDir);
  return file === undefined || !fs.existsSync(file) ? undefined : programFor(file);
}

function readPairedPhone(value: unknown): PairedPhone | undefined {
  return isRecord(value) &&
    typeof value.address === "string" &&
    value.address !== "" &&
    typeof value.name === "string" &&
    typeof value.connected === "boolean"
    ? { address: value.address, name: value.name, connected: value.connected }
    : undefined;
}

function readSoundDevice(value: unknown): SoundDevice | undefined {
  return isRecord(value) &&
    isPlainArgument(value.id, LONGEST_NAME) &&
    typeof value.name === "string" &&
    value.name.length <= LONGEST_NAME &&
    !/\p{Cc}/u.test(value.name) &&
    typeof value.input === "boolean" &&
    typeof value.output === "boolean"
    ? { id: value.id, name: value.name === "" ? value.id : value.name, input: value.input, output: value.output }
    : undefined;
}

function readPhoneBlock(value: unknown): PhoneBlock | undefined {
  return isRecord(value) && typeof value.message === "string" && value.message !== "" && typeof value.control === "string"
    ? { message: value.message, control: value.control }
    : undefined;
}

export function parsePhoneList(text: string): PhoneList | undefined {
  const answer = tryParseJsonRecord(text.trim());
  const { adapter, phones, problems, sounds, blocks } = answer ?? {};
  if (
    (adapter !== "on" && adapter !== "off" && adapter !== "missing") ||
    !Array.isArray(phones) ||
    !Array.isArray(problems)
  ) {
    return undefined;
  }
  const listed = phones.map(readPairedPhone).filter((phone) => phone !== undefined);
  const told = problems.filter((problem) => typeof problem === "string");
  return listed.length === phones.length && told.length === problems.length
    ? {
        adapter,
        phones: listed,
        problems: told,
        ...(Array.isArray(sounds) ? { sounds: sounds.map(readSoundDevice).filter((sound) => sound !== undefined) } : {}),
        ...(Array.isArray(blocks) ? { blocks: blocks.map(readPhoneBlock).filter((block) => block !== undefined) } : {}),
      }
    : undefined;
}

export function parseBridgeEvent(line: string): BridgeEvent | undefined {
  const said = tryParseJson(line.trim());
  if (!isRecord(said)) return undefined;
  if (said.event === "ready") {
    const { phone, canDial, rate } = said;
    return isRecord(phone) &&
      typeof phone.address === "string" &&
      typeof phone.name === "string" &&
      typeof canDial === "boolean" &&
      (rate === 8000 || rate === 16000)
      ? { event: "ready", phone: { address: phone.address, name: phone.name }, canDial, rate }
      : undefined;
  }
  if (said.event === "call") {
    const { state, number } = said;
    if (typeof state !== "string" || !CALL_STATES.has(state) || (number !== undefined && typeof number !== "string")) {
      return undefined;
    }
    return { event: "call", state: state as BridgeCallState, ...(number === undefined ? {} : { number }) };
  }
  if (said.event === "audio") {
    return typeof said.open === "boolean" ? { event: "audio", open: said.open } : undefined;
  }
  if (said.event === "pcm") {
    return typeof said.data === "string" ? { event: "pcm", data: said.data } : undefined;
  }
  if (said.event === "error") {
    return typeof said.message === "string" && typeof said.fatal === "boolean"
      ? { event: "error", message: said.message, fatal: said.fatal }
      : undefined;
  }
  return undefined;
}

function noPhones(problem: string): PhoneList {
  return { adapter: "missing", phones: [], problems: [problem] };
}

export function listPhones(dataDir: string): Promise<PhoneList> {
  const bridge = bridgeCommand(dataDir);
  if (bridge === undefined) return Promise.resolve(noPhones(NO_BRIDGE_MESSAGE));
  return new Promise((resolve) => {
    execFile(
      bridge.command,
      [...bridge.args, "list"],
      { timeout: LIST_LIMIT_MS, killSignal: "SIGKILL", maxBuffer: 1024 * 1024, windowsHide: true },
      (failure, stdout) => {
        if (failure !== null) {
          if ((failure as NodeJS.ErrnoException).code === "ENOENT") {
            resolve(noPhones(`Calls through a paired phone need ${bridge.command}, which is not installed on this computer. Install it, then press Refresh.`));
            return;
          }
          const why = failure.killed
            ? `it gave no answer in ${String(LIST_LIMIT_MS / 1000)} seconds`
            : failure.message.split("\n")[0] ?? "";
          resolve(noPhones(`The program that connects Bluebox to a paired phone could not list the phones: ${why}.`));
          return;
        }
        resolve(parsePhoneList(stdout) ?? noPhones(BRIDGE_UNCLEAR_MESSAGE));
      },
    );
  });
}
