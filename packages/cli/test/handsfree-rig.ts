// spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely"; spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail"
import fs from "node:fs";
import path from "node:path";
import { createTestApprovalDesk, type BlueboxStoreHandle, type PersonPrompt } from "@bluebox/phone";
import { createCliVoiceClient } from "../src/index.ts";
import { dialHandsFreeCall, type HandsFreeCallOptions, type HandsFreeLimits } from "../src/handsfree.ts";
import { savePhone, type SavedPhone } from "../src/handsfree-phone.ts";
import { NUMBER, cli, talkativeBrain, withDataDir, withServer } from "./call-rig.ts";

export const PHONE_ADDRESS = "AA:BB:CC:DD:EE:FF";
export const PHONE_NAME = "Test Phone";
export const SOUND_TROUBLE = "The phone kept the sound of the call to itself";
export const EARLY_REMARK = "The phone took a while to connect";
export const DIAL_REFUSAL = "The phone refused to dial";
export const STRAY_CALL = "The call on the phone is not the one that Bluebox dialed, so Bluebox left it alone and stopped";

const FAKE_BRIDGE = String.raw`
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const D = path.dirname(fileURLToPath(import.meta.url));
const at = (name) => path.join(D, name);
const has = (name) => fs.existsSync(at(name));
const read = (name) => (has(name) ? fs.readFileSync(at(name), "utf8").trim() : "");
const note = (line) => fs.appendFileSync(at("bridge.log"), line + "\n");
const say = (event, then) => process.stdout.write(JSON.stringify(event) + "\n", then);
const args = process.argv.slice(2);
const phone = { address: "${PHONE_ADDRESS}", name: "${PHONE_NAME}" };

if (args[0] === "list") {
  say({ adapter: "on", phones: [{ ...phone, connected: true }], problems: [] }, () => process.exit(0));
} else {
  note("run " + args.slice(1).join(" "));
  const soundOnly = args.includes("none");
  const rate = Number(read("rate") || 8000);
  const samples = rate / 50;
  let call = "";
  let mine = false;
  let rang = false;
  let told = "";
  let audio = false;
  let played = 0;
  let loudFrames = 0;
  let phase = 0;

  const setAudio = (open) => {
    if (audio === open) return;
    audio = open;
    say({ event: "audio", open });
  };
  const openAudio = () => {
    if (!has("no-audio")) setAudio(true);
    else if (read("no-audio") !== "silent") say({ event: "error", message: "${SOUND_TROUBLE}", fatal: false });
  };
  const track = (whose) => {
    call = whose;
    if (whose === "") fs.rmSync(at("line"), { force: true });
    else fs.writeFileSync(at("line"), whose);
  };
  const end = () => {
    if (call === "") return;
    track("");
    setAudio(false);
    say({ event: "call", state: "ended" });
  };
  const leave = () => {
    if (!has("never-confirms")) {
      if (call === "own") end();
      if (mine && !rang && has("adb-call")) {
        fs.rmSync(at("adb-call"), { force: true });
        note("ended the call marked mine");
      }
    }
    process.exit(0);
  };
  const frame = (loud) => {
    const bytes = Buffer.alloc(samples * 2);
    for (let i = 0; loud && i < samples; i += 1) {
      bytes.writeInt16LE(Math.round(Math.sin(((phase + i) * 8000) / rate / 3) * 12000), i * 2);
    }
    phase += samples;
    return bytes.toString("base64");
  };

  if (has("fatal-at-start")) {
    say({ event: "error", message: "Bluetooth is switched off on this computer", fatal: true }, () => process.exit(2));
  } else if (!has("never-ready")) {
    say({ event: "ready", phone, canDial: !soundOnly && !has("cannot-dial"), rate });
    if (has("grumbles")) say({ event: "error", message: "${EARLY_REMARK}", fatal: false });
    for (const [flag, state] of [["busy", "active"], ["ringing", "incoming"]]) {
      if (!has(flag)) continue;
      track("foreign");
      say({ event: "call", state, number: "+14155550123" });
    }
  }

  setInterval(() => {
    if (has("die")) process.exit(3);
    if (soundOnly) {
      rang = rang || has("adb-rings");
      if (has("adb-call") && mine) {
        if (!audio) openAudio();
      } else {
        setAudio(false);
      }
      if (has("reports-calls")) {
        const now = !has("adb-call") ? "" : has("answered") ? "active" : "dialing";
        if (now !== told && (now !== "" || told !== "")) say({ event: "call", state: now === "" ? "ended" : now });
        told = now;
      }
    }
    if (call !== "" && has("far-hangs-up")) end();
    if (audio && !has("go-silent")) {
      if (has("speak")) {
        fs.rmSync(at("speak"), { force: true });
        loudFrames = 25;
      }
      loudFrames -= 1;
      say({ event: "pcm", data: frame(loudFrames >= 0) });
    }
  }, 20);

  const lines = readline.createInterface({ input: process.stdin });
  lines.on("line", (text) => {
    const command = JSON.parse(text);
    if (command.cmd === "pcm") {
      played += Buffer.from(command.data, "base64").length;
      fs.writeFileSync(at("played"), String(played));
      return;
    }
    note(JSON.stringify({ ...command, at: Date.now() }));
    if (command.cmd === "quit") leave();
    if (command.cmd === "mine") {
      mine = true;
      if (call !== "") track("own");
      return;
    }
    if (soundOnly || has("cannot-dial")) {
      if (command.cmd !== "flush") say({ event: "error", message: "This run carries sound only", fatal: false });
      return;
    }
    if (command.cmd === "dial" && has("foreign-dialing")) {
      track("foreign");
      say({ event: "call", state: "dialing", ...(read("foreign-dialing") === "" ? {} : { number: read("foreign-dialing") }) });
      say({ event: "error", message: "${DIAL_REFUSAL}", fatal: false });
    } else if (command.cmd === "dial" && has("refuses-dial")) {
      say({ event: "error", message: "${DIAL_REFUSAL}", fatal: false });
    } else if (command.cmd === "dial" && has("other-call")) {
      track("foreign");
      say({ event: "call", state: "active", number: "+14155550123" });
      openAudio();
      say({ event: "error", message: "The phone is on a call that Bluebox did not place, so Bluebox did not dial " + command.number, fatal: false });
    } else if (command.cmd === "dial" && has("strays")) {
      track("foreign");
      say({ event: "call", state: "dialing", number: command.number });
      setTimeout(() => {
        say({ event: "call", state: "dialing", number: "+14155550123" });
        say({ event: "error", message: "${STRAY_CALL}", fatal: true }, () => process.exit(1));
      }, 60);
    } else if (command.cmd === "dial" && has("active-first") && read("active-first") === "") {
      track("foreign");
      say({ event: "call", state: "active", number: command.number });
      openAudio();
    } else if (command.cmd === "dial" && has("active-first")) {
      track("own");
      say({ event: "call", state: "dialing", number: command.number });
      say({ event: "call", state: "active", number: command.number });
      openAudio();
    } else if (command.cmd === "dial" && !has("ignores-dial")) {
      if (has("ends-other-first")) say({ event: "call", state: "ended", number: "+14155550123" });
      track("own");
      say({ event: "call", state: "dialing", number: command.number });
      setTimeout(() => {
        if (call !== "own") return;
        say({ event: "call", state: "alerting", number: command.number });
        setTimeout(() => {
          if (call !== "own" || has("never-answers")) return;
          say({ event: "call", state: "active", number: command.number });
          setTimeout(() => call === "own" && openAudio(), 30);
        }, 80);
      }, 50);
    }
    if (command.cmd === "hangup" && call === "own" && !has("never-confirms") && !has("deaf-to-hangup")) end();
  });
  lines.on("close", () => {
    note("eof");
    leave();
  });
}
`;

const FAKE_ADB = String.raw`
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const D = path.dirname(fileURLToPath(import.meta.url));
const at = (name) => path.join(D, name);
const has = (name) => fs.existsSync(at(name));
const note = (line) => fs.appendFileSync(at("adb.log"), line + "\n");
const out = (text, code = 0) => process.stdout.write(text + "\n", () => process.exit(code));
const all = process.argv.slice(2);
const args = all[0] === "-s" ? all.slice(2) : all;
const serial = all[0] === "-s" ? all[1] : "";
const asked = args.join(" ");

if (has("adb-unauthorized")) {
  process.stderr.write("error: device unauthorized.\nThis adb server's $ADB_VENDOR_KEYS is not set\n", () => process.exit(1));
} else if (asked === "get-state") {
  note("get-state " + serial);
  out("device");
} else if (asked === "shell dumpsys telephony.registry") {
  if (!has("adb-blind") && !has("adb-call") && has("adb-rings")) note("rang");
  out(has("adb-blind") ? "Can't find service: telephony.registry" : "    mCallState=0\n    mCallState=" + (has("adb-call") ? "2" : has("adb-rings") ? "1" : "0"));
} else if (asked === "shell dumpsys telecom") {
  const since = has("adb-call") ? Date.now() - Number(fs.readFileSync(at("adb-call"), "utf8")) : 0;
  const state = !has("adb-call") ? "" : since > 300 && !has("never-answers") ? "ACTIVE" : "DIALING";
  out(
    has("telecom-unclear")
      ? "CallsManager: nothing a program can read"
      : "CallsManager:\n  mCalls:\n" + (state === "" ? "" : "    [Call id=TC@7_1, state=" + state + ", tpac=ComponentInfo{com.android.phone/com.android.services.telephony.TelephonyConnectionService}, handle=tel:***, vidst=A, childs(0), has_parent(false)], voip=false\n") + "  mCallAudioManager:\n    All calls: ACTIVE DIALING\n",
  );
} else if (args[0] === "shell" && args[1] === "am") {
  note("dial " + args.at(-1));
  if (has("adb-refuses")) {
    out("java.lang.SecurityException: Permission Denial: starting Intent { act=android.intent.action.CALL }", 255);
  } else if (has("adb-ignores-dial")) {
    fs.writeFileSync(at("adb-rings"), "");
    out("Starting: Intent { act=android.intent.action.CALL dat=tel:xxx }");
  } else {
    fs.writeFileSync(at("adb-call"), String(Date.now()));
    out("Starting: Intent { act=android.intent.action.CALL dat=tel:xxx }");
  }
} else if (asked === "shell input keyevent 6") {
  note("end " + String(Date.now()));
  if (!has("never-confirms") && !has("adb-end-ignored")) fs.rmSync(at("adb-call"), { force: true });
  out("");
} else if (asked === "shell input keyevent 5") {
  note("answer");
  out("");
} else {
  note("unknown " + asked);
  out("", 1);
}
`;

type PhoneFlag =
  | "never-ready"
  | "fatal-at-start"
  | "busy"
  | "ringing"
  | "grumbles"
  | "refuses-dial"
  | "other-call"
  | "ends-other-first"
  | "deaf-to-hangup"
  | "adb-call"
  | "adb-end-ignored"
  | "cannot-dial"
  | "ignores-dial"
  | "never-answers"
  | "no-audio"
  | "never-confirms"
  | "far-hangs-up"
  | "die"
  | "go-silent"
  | "rate"
  | "adb-unauthorized"
  | "adb-refuses"
  | "adb-blind"
  | "adb-ignores-dial"
  | "adb-rings"
  | "reports-calls"
  | "answered"
  | "foreign-dialing"
  | "active-first"
  | "strays"
  | "telecom-unclear";

export interface FakePhone {
  readonly dir: string;
  readonly brainUrl: string;
  readonly set: (flag: PhoneFlag, value?: string) => void;
  readonly speak: () => void;
  readonly log: () => readonly string[];
  readonly line: () => string;
  readonly commands: () => readonly { readonly cmd: string; readonly number?: string; readonly at: number }[];
  readonly adb: () => readonly string[];
  readonly playedMs: () => number;
  readonly live: (ask?: PersonPrompt, ...extra: readonly string[]) => ReturnType<typeof cli>;
  readonly dial: (
    store: BlueboxStoreHandle,
    ask: PersonPrompt,
    limits?: Partial<HandsFreeLimits>,
    toNumber?: string,
    more?: Partial<HandsFreeCallOptions>,
  ) => { readonly events: string[]; readonly result: ReturnType<typeof dialHandsFreeCall> };
}

export async function withPairedPhone(
  fn: (phone: FakePhone) => Promise<void>,
  options: { readonly control?: SavedPhone["control"]; readonly reply?: string; readonly rate?: 8000 | 16000 } = {},
): Promise<void> {
  await withDataDir((dir) =>
    withServer(talkativeBrain(...(options.reply === undefined ? [] : [options.reply])), async (brainPort) => {
      const home = path.join(dir, "fake-phone");
      fs.mkdirSync(home);
      fs.writeFileSync(path.join(home, "bridge.mjs"), FAKE_BRIDGE);
      fs.writeFileSync(path.join(home, "adb.mjs"), FAKE_ADB);
      const rate = options.rate ?? 8000;
      fs.writeFileSync(path.join(home, "rate"), String(rate));
      const control = options.control ?? "bluetooth";
      const phone: SavedPhone = { address: PHONE_ADDRESS, name: PHONE_NAME, control, ...(control === "adb" ? { adbSerial: "emulator-5554" } : {}) };
      if (savePhone(dir, phone) !== "") throw new Error("the test phone could not be saved");
      const names = ["BLUEBOX_HANDSFREE_BRIDGE", "BLUEBOX_ADB", "BLUEBOX_VOICE_TEST_SYNTH", "BLUEBOX_SIP_HOST", "BLUEBOX_SIP_USER"] as const;
      const saved = names.map((name) => [name, process.env[name]] as const);
      Object.assign(process.env, {
        BLUEBOX_HANDSFREE_BRIDGE: path.join(home, "bridge.mjs"),
        BLUEBOX_ADB: path.join(home, "adb.mjs"),
        BLUEBOX_VOICE_TEST_SYNTH: "1",
      });
      Reflect.deleteProperty(process.env, "BLUEBOX_SIP_HOST");
      Reflect.deleteProperty(process.env, "BLUEBOX_SIP_USER");
      const lines = (file: string) =>
        fs.existsSync(path.join(home, file)) ? fs.readFileSync(path.join(home, file), "utf8").trim().split("\n").filter(Boolean) : [];
      const brainUrl = `http://127.0.0.1:${String(brainPort)}`;
      try {
        await fn({
          dir,
          brainUrl,
          set: (flag, value) => {
            if (value === undefined) fs.rmSync(path.join(home, flag), { force: true });
            else fs.writeFileSync(path.join(home, flag), value);
          },
          speak: () => fs.writeFileSync(path.join(home, "speak"), ""),
          log: () => lines("bridge.log"),
          line: () => lines("line")[0] ?? "",
          commands: () =>
            lines("bridge.log")
              .filter((line) => line.startsWith("{"))
              .map((line) => JSON.parse(line) as { readonly cmd: string; readonly number?: string; readonly at: number }),
          adb: () => lines("adb.log"),
          playedMs: () => (Number(lines("played")[0] ?? 0) / 2 / rate) * 1000,
          live: (ask, ...extra) => cli(["call", "live", "--data-dir", dir, "--llm-url", brainUrl, ...extra], ask),
          dial: (store, ask, limits, toNumber = NUMBER, more = {}) => {
            const events: string[] = [];
            const result = dialHandsFreeCall({
              store,
              voiceClient: createCliVoiceClient({ dataDir: dir, testMode: true }),
              dataDir: dir,
              toNumber,
              approvals: createTestApprovalDesk(ask, store),
              llmUrl: brainUrl,
              ...(limits === undefined ? {} : { limits }),
              onEvent: (line) => events.push(line),
              ...more,
            });
            return { events, result };
          },
        });
      } finally {
        for (const [name, value] of saved) {
          if (value === undefined) Reflect.deleteProperty(process.env, name);
          else process.env[name] = value;
        }
      }
    }),
  );
}
