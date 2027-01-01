// spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"
import { execFile, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { describe, expect, test, vi } from "vitest";
import { parseBridgeEvent, parsePhoneList, type BridgeCommand, type BridgeEvent } from "../src/handsfree-phone.ts";
import { REPO_ROOT, withTmpDir } from "./harness.ts";

const BRIDGE = path.join(REPO_ROOT, "packages/voice/native/bluebox_handsfree_linux.py");
const PHONE = "AA:BB:CC:DD:EE:FF";
const NUMBER = "+14155550101";
const GATEWAY = "/org/pipewire/Telephony/ag0";
const CALL = `${GATEWAY}/call1`;
const OTHER_CALL = `${GATEWAY}/call2`;
const CALL_IFACE = "org.pipewire.Telephony.Call1";
const HANG_UP_OWN = ["call", "org.pipewire.Telephony", CALL, CALL_IFACE, "Hangup"];
const FRAME_BYTES = 640;
const WAIT_MS = 60_000;
const CAN_RUN = process.platform !== "win32" && spawnSync("python3", ["--version"]).status === 0;

const FAKE_LIB = `
import fs from "node:fs";
import path from "node:path";
export const dir = process.env.BLUEBOX_FAKE_DIR;
export const args = process.argv.slice(2);
export const file = (name) => path.join(dir, name);
fs.writeFileSync(path.join(dir, "pids", String(process.pid)), "");
export const has = (name) => fs.existsSync(file(name));
export const read = (name, otherwise) => (has(name) ? JSON.parse(fs.readFileSync(file(name), "utf8")) : otherwise);
export const write = (name, value) => {
  fs.writeFileSync(file(name + ".new"), JSON.stringify(value));
  fs.renameSync(file(name + ".new"), file(name));
};
export const note = (tool) => fs.appendFileSync(file("log.jsonl"), JSON.stringify({ tool, args }) + "\\n");
export const signal = (objectPath, iface, member, type, data) =>
  fs.appendFileSync(
    file("monitor.jsonl"),
    JSON.stringify({
      type: "signal", endian: "l", flags: 1, version: 1, cookie: 7, sender: ":1.42",
      path: objectPath, interface: iface, member, payload: { type, data },
    }) + "\\n",
  );
`;

const FAKE_BLUETOOTHCTL = `
import fs from "node:fs";
import { args, file, has, note } from "./lib.mjs";
note("bluetoothctl");
const PHONE = "${PHONE}";
const [verb, what] = args;
if (has("bluetooth-stalls")) await new Promise((resolve) => setTimeout(resolve, 30_000));
const uuid = (label, short) => "\\tUUID: " + label + " (0000" + short + "-0000-1000-8000-00805f9b34fb)\\n";
if (verb === "show") {
  process.stdout.write(
    "Controller 00:1A:7D:DA:71:13 (public)\\n\\tName: desk\\n\\tPowered: " + (has("adapter-off") ? "no" : "yes") +
      "\\n\\tClass: 0x007c0104\\n" + uuid("Handsfree", "111e") + uuid("Audio Sink", "110b"),
  );
} else if (verb === "devices") {
  process.stdout.write("Device " + PHONE + " Pixel 9\\nDevice 11:22:33:44:55:66 Buds\\n");
} else if (verb === "info" && what === PHONE) {
  process.stdout.write(
    "Device " + PHONE + " (public)\\n\\tName: Pixel 9\\n\\tAlias: Pixel 9\\n\\tPaired: yes\\n\\tConnected: " +
      (has("connected") ? "yes" : "no") + "\\n" + uuid("Handsfree Audio Gateway", "111f") + uuid("Audio Source", "110a"),
  );
} else if (verb === "info") {
  process.stdout.write(
    "Device " + what + " (public)\\n\\tName: Buds\\n\\tAlias: Buds\\n\\tPaired: yes\\n\\tConnected: no\\n" + uuid("Handsfree", "111e"),
  );
} else if (verb === "connect") {
  if (has("out-of-reach")) {
    process.stdout.write("Failed to connect: org.bluez.Error.Failed br-connection-page-timeout\\n");
    process.exit(1);
  }
  fs.writeFileSync(file("connected"), "");
  process.stdout.write("Connection successful\\n");
}
`;

const FAKE_BUSCTL = `
import fs from "node:fs";
import { args, file, has, note, read, signal, write } from "./lib.mjs";
note("busctl");
const GATEWAY = "${GATEWAY}";
const CALL_IFACE = "${CALL_IFACE}";
const MANAGER = "org.freedesktop.DBus.ObjectManager";
const [verb, , objectPath, , method, ...given] = args.filter((arg) => !arg.startsWith("--"));
const text = (data) => ({ type: "s", data });
const callProps = (call) => ({
  [CALL_IFACE]: {
    LineIdentification: text(call.LineIdentification), IncomingLine: text(""), Name: text(""),
    Multiparty: { type: "b", data: false }, State: text(call.State),
  },
});
const answer = (type, data) => process.stdout.write(JSON.stringify({ type, data }) + "\\n");
const drop = (calls, callPath) => {
  delete calls[callPath];
  write("calls.json", calls);
  signal(GATEWAY, MANAGER, "InterfacesRemoved", "oas", [callPath, [CALL_IFACE, "org.ofono.VoiceCall"]]);
};
const stall = () => new Promise((resolve) => setTimeout(resolve, 30_000));
if (verb === "monitor" && has("no-monitor")) {
  process.exit(0);
} else if (verb === "monitor") {
  let seen = 0;
  setInterval(() => {
    const all = has("monitor.jsonl") ? fs.readFileSync(file("monitor.jsonl")) : Buffer.alloc(0);
    if (all.length > seen) process.stdout.write(all.subarray(seen));
    seen = all.length;
  }, 25);
} else if (method === "NameHasOwner") {
  answer("b", [!has("no-telephony")]);
} else if (has("no-telephony")) {
  process.stderr.write("Call failed: The name org.pipewire.Telephony was not provided by any .service files\\n");
  process.exit(1);
} else {
  const calls = read("calls.json", {});
  if (method === "GetManagedObjects" && has("objects-stall")) await stall();
  if (method !== "GetManagedObjects" && has("no-gateway")) {
    process.stderr.write("Call failed: Unknown object '" + objectPath + "'.\\n");
    process.exit(1);
  } else if (method === "GetManagedObjects" && objectPath === GATEWAY) {
    answer("a{oa{sa{sv}}}", [Object.fromEntries(Object.entries(calls).map(([callPath, call]) => [callPath, callProps(call)]))]);
  } else if (method === "GetManagedObjects" && has("no-gateway")) {
    answer("a{oa{sa{sv}}}", [{}]);
  } else if (method === "GetManagedObjects") {
    answer("a{oa{sa{sv}}}", [{
      [GATEWAY]: {
        "org.pipewire.Telephony.AudioGateway1": {
          Address: text("${PHONE}"), SpeakerVolume: { type: "y", data: 15 }, MicrophoneVolume: { type: "y", data: 15 },
        },
        "org.pipewire.Telephony.AudioGatewayTransport1": { Codec: { type: "y", data: 2 }, State: text("idle") },
      },
    }]);
  } else if (method === "Dial" && has("dial-refused")) {
    process.stderr.write("Call failed: org.pipewire.Telephony.Error.InvalidState\\n");
    process.exit(1);
  } else if (method === "Dial" && has("dial-stalls")) {
    await stall();
  } else if (method === "Dial" && has("dial-silent")) {
    process.exitCode = 0;
  } else if (method === "Dial") {
    const call = { State: has("dial-active") ? "active" : "dialing", LineIdentification: given[1] };
    write("calls.json", { ...calls, ["${CALL}"]: call });
    signal(GATEWAY, MANAGER, "InterfacesAdded", "oa{sa{sv}}", ["${CALL}", callProps(call)]);
  } else if (method === "Answer") {
    write("calls.json", { ...calls, [objectPath]: { ...calls[objectPath], State: "active" } });
    signal(objectPath, "org.freedesktop.DBus.Properties", "PropertiesChanged", "sa{sv}as", [CALL_IFACE, { State: text("active") }, []]);
  } else if (method === "Hangup") {
    drop(calls, objectPath);
  } else if (method === "HangupAll") {
    for (const callPath of Object.keys(calls)) drop(calls, callPath);
  }
}
`;

const FAKE_PW_DUMP = `
import { has, note, read } from "./lib.mjs";
note("pw-dump");
const node = (id, name) => ({
  id, type: "PipeWire:Interface:Node",
  info: { props: { "node.name": name, "api.bluez5.profile": "headset-audio-gateway", "api.bluez5.address": "${PHONE}" } },
});
const nodes = read("nodes.json", undefined);
process.stdout.write(JSON.stringify([
  { id: 0, type: "PipeWire:Interface:Core", info: { version: read("pipewire-version.json", "1.4.2") } },
  ...(has("no-wireplumber") ? [] : [{ id: 34, type: "PipeWire:Interface:Client", info: { props: { "application.name": "WirePlumber" } } }]),
  { id: 50, type: "PipeWire:Interface:Node", info: { props: { "node.name": "bluez_input.AA_BB_CC_DD_EE_FF.2", "api.bluez5.profile": "a2dp-source" } } },
  ...(nodes === undefined ? [] : [node(nodes.input, "bluez_input.AA_BB_CC_DD_EE_FF"), node(nodes.output, "bluez_output.AA_BB_CC_DD_EE_FF")]),
]));
`;

const FAKE_PW_RECORD = `
import { note, write } from "./lib.mjs";
note("pw-record");
let sample = 0;
let frames = 0;
process.stdout.on("error", () => process.exit(0));
setInterval(() => {
  const frame = Buffer.alloc(${String(FRAME_BYTES)});
  for (let at = 0; at < frame.length; at += 2) {
    frame.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * sample) / 16000)), at);
    sample += 1;
  }
  process.stdout.write(frame);
  frames += 1;
  if (frames % 25 === 0) write("recorded.json", frames);
}, 20);
`;

const FAKE_PW_PLAY = `
import fs from "node:fs";
import { file, note } from "./lib.mjs";
note("pw-play");
process.stdin.on("data", (chunk) => fs.appendFileSync(file("played.raw"), chunk));
process.stdin.on("end", () => process.exit(0));
`;

const FAKE_SYSTEMCTL = `
import { args, note } from "./lib.mjs";
note("systemctl");
if (args.includes("is-active")) process.stdout.write("active\\n");
`;

const FAKES: Readonly<Record<string, string>> = {
  bluetoothctl: FAKE_BLUETOOTHCTL,
  busctl: FAKE_BUSCTL,
  "pw-dump": FAKE_PW_DUMP,
  "pw-record": FAKE_PW_RECORD,
  "pw-play": FAKE_PW_PLAY,
  systemctl: FAKE_SYSTEMCTL,
};

interface Logged {
  readonly tool: string;
  readonly args: readonly string[];
}

interface Machine {
  readonly dir: string;
  readonly env: NodeJS.ProcessEnv;
  readonly put: (name: string, value: unknown) => void;
  readonly log: () => readonly Logged[];
  readonly asked: (tool: string, ...words: readonly string[]) => readonly Logged[];
  readonly callState: (state: string, fresh?: boolean, callPath?: string) => void;
  readonly removed: (objectPath: string, from: string) => void;
  readonly recorded: () => number;
}

function quoted(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function withMachine<T>(run: (machine: Machine) => Promise<T>): Promise<T> {
  return withTmpDir(async (dir) => {
    const bin = path.join(dir, "bin");
    const home = path.join(dir, "home");
    const pids = path.join(dir, "pids");
    fs.mkdirSync(bin);
    fs.mkdirSync(home);
    fs.mkdirSync(pids);
    fs.writeFileSync(path.join(bin, "lib.mjs"), FAKE_LIB);
    for (const [tool, body] of Object.entries(FAKES)) {
      fs.writeFileSync(path.join(bin, `${tool}.mjs`), body);
      fs.writeFileSync(
        path.join(bin, tool),
        `#!/bin/sh\nexec ${quoted(process.execPath)} ${quoted(path.join(bin, `${tool}.mjs`))} "$@"\n`,
        { mode: 0o755 },
      );
    }
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
      HOME: home,
      BLUEBOX_FAKE_DIR: dir,
    };
    for (const name of ["DISPLAY", "WAYLAND_DISPLAY", "XDG_SESSION_TYPE", "XDG_CONFIG_HOME", "NODE_OPTIONS"]) delete env[name];
    const put = (name: string, value: unknown) => {
      fs.writeFileSync(path.join(dir, `${name}.new`), JSON.stringify(value));
      fs.renameSync(path.join(dir, `${name}.new`), path.join(dir, name));
    };
    const log = (): readonly Logged[] =>
      fs.existsSync(path.join(dir, "log.jsonl"))
        ? fs
            .readFileSync(path.join(dir, "log.jsonl"), "utf8")
            .split("\n")
            .filter((line) => line !== "")
            .map((line) => JSON.parse(line) as Logged)
        : [];
    const asked = (tool: string, ...words: readonly string[]) =>
      log().filter((entry) => entry.tool === tool && words.every((word) => entry.args.includes(word)));
    const recorded = (): number => {
      const file = path.join(dir, "recorded.json");
      return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as number) : 0;
    };
    const callState = (state: string, fresh = false, callPath = CALL) => {
      const text = (data: string) => ({ type: "s", data });
      const file = path.join(dir, "calls.json");
      const known = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>) : {};
      put("calls.json", { ...known, [callPath]: { State: state, LineIdentification: NUMBER } });
      const changed = {
        path: callPath,
        interface: "org.freedesktop.DBus.Properties",
        member: "PropertiesChanged",
        payload: { type: "sa{sv}as", data: [CALL_IFACE, { State: text(state) }, []] },
      };
      const added = {
        path: GATEWAY,
        interface: "org.freedesktop.DBus.ObjectManager",
        member: "InterfacesAdded",
        payload: { type: "oa{sa{sv}}", data: [callPath, { [CALL_IFACE]: { LineIdentification: text(NUMBER), State: text(state) } }] },
      };
      fs.appendFileSync(
        path.join(dir, "monitor.jsonl"),
        `${JSON.stringify({ type: "signal", endian: "l", flags: 1, version: 1, cookie: 9, sender: ":1.42", ...(fresh ? added : changed) })}\n`,
      );
    };
    const removed = (objectPath: string, from: string) => {
      fs.appendFileSync(
        path.join(dir, "monitor.jsonl"),
        `${JSON.stringify({
          type: "signal", endian: "l", flags: 1, version: 1, cookie: 11, sender: ":1.42",
          path: from, interface: "org.freedesktop.DBus.ObjectManager", member: "InterfacesRemoved",
          payload: { type: "oas", data: [objectPath, [CALL_IFACE]] },
        })}\n`,
      );
    };
    try {
      return await run({ dir, env, put, log, asked, callState, removed, recorded });
    } finally {
      const started = fs.readdirSync(pids).map(Number);
      for (const pid of started) if (runs(pid)) process.kill(pid, "SIGKILL");
      await vi.waitFor(() => expect(started.filter(runs)).toEqual([]), { timeout: WAIT_MS, interval: 10 });
    }
  });
}

function once(machine: Machine, args: readonly string[], extra: NodeJS.ProcessEnv = {}): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile("python3", [BRIDGE, ...args], { env: { ...machine.env, ...extra }, timeout: WAIT_MS }, (failure, stdout) => {
      resolve({ code: failure === null ? 0 : typeof failure.code === "number" ? failure.code : 1, out: stdout });
    });
  });
}

interface Running {
  readonly events: BridgeEvent[];
  readonly unread: string[];
  readonly said: () => string;
  readonly send: (command: BridgeCommand | { readonly cmd: "mine" }) => void;
  readonly hangUpInput: () => void;
  readonly stopReading: () => void;
  readonly readAgain: () => void;
  readonly signal: (name: NodeJS.Signals) => void;
  readonly seen: (find: (event: BridgeEvent) => boolean) => Promise<BridgeEvent>;
  readonly exit: Promise<number | null>;
}

async function withRun<T>(machine: Machine, args: readonly string[], run: (running: Running) => Promise<T>): Promise<T> {
  const child = spawn("python3", [BRIDGE, "run", ...args], { env: machine.env, stdio: ["pipe", "pipe", "pipe"] });
  const events: BridgeEvent[] = [];
  const unread: string[] = [];
  let said = "";
  child.stderr.on("data", (chunk: Buffer) => {
    said += chunk.toString("utf8");
  });
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    const event = parseBridgeEvent(line);
    if (event === undefined) unread.push(line);
    else events.push(event);
  });
  const exit = new Promise<number | null>((resolve) => {
    child.on("close", (code) => resolve(code));
  });
  const seen = async (find: (event: BridgeEvent) => boolean): Promise<BridgeEvent> =>
    vi.waitFor(
      () => {
        const found = events.find(find);
        if (found === undefined) throw new Error(`not seen yet; events: ${JSON.stringify(events.filter((e) => e.event !== "pcm"))}; stderr: ${said}`);
        return found;
      },
      { timeout: WAIT_MS, interval: 10 },
    );
  try {
    return await run({
      events,
      unread,
      said: () => said,
      send: (command) => child.stdin.write(`${JSON.stringify(command)}\n`),
      hangUpInput: () => child.stdin.end(),
      stopReading: () => {
        lines.pause();
      },
      readAgain: () => {
        lines.resume();
      },
      signal: (name) => child.kill(name),
      seen,
      exit,
    });
  } finally {
    child.kill("SIGKILL");
    await exit;
  }
}

const callIs = (state: string) => (event: BridgeEvent) => event.event === "call" && event.state === state;
const calls = (events: readonly BridgeEvent[]) => events.filter((event) => event.event === "call");
const sounds = (events: readonly BridgeEvent[]) => events.filter((event) => event.event === "audio");
const played = (machine: Machine) =>
  fs.existsSync(path.join(machine.dir, "played.raw")) ? fs.readFileSync(path.join(machine.dir, "played.raw")) : Buffer.alloc(0);

async function until(ready: () => boolean): Promise<void> {
  await vi.waitFor(() => expect(ready()).toBe(true), { timeout: WAIT_MS, interval: 10 });
}

describe.skipIf(!CAN_RUN)(
  'the Linux hands-free bridge of a HandsFree call (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")',
  () => {
    test("list names the paired phone that offers calls, and says what an old PipeWire cannot do", async () => {
      await withMachine(async (machine) => {
        const fine = await once(machine, ["list"]);
        expect(fine.code).toBe(0);
        expect(parsePhoneList(fine.out)).toEqual({
          adapter: "on",
          phones: [{ address: PHONE, name: "Pixel 9", connected: false }],
          problems: [],
          sounds: [],
          blocks: [],
        });

        machine.put("pipewire-version.json", "1.0.5");
        machine.put("no-telephony", true);
        machine.put("no-wireplumber", true);
        machine.put("adapter-off", true);
        const old = await once(machine, ["list"]);
        expect(old.code).toBe(0);
        const list = parsePhoneList(old.out);
        expect(list?.adapter).toBe("off");
        expect(list?.phones).toEqual([{ address: PHONE, name: "Pixel 9", connected: false }]);
        const problems = list?.problems ?? [];
        expect(problems.some((problem) => /PipeWire 1\.0\.5 is older than 1\.4/u.test(problem) && /adb control/u.test(problem))).toBe(true);
        expect(problems.some((problem) => problem.includes("org.pipewire.Telephony"))).toBe(true);
        expect(problems.some((problem) => problem.includes("Bluetooth is switched off"))).toBe(true);
        expect(machine.asked("systemctl", "is-active", "wireplumber")).toHaveLength(1);
        expect(problems).toHaveLength(3);
        const blocks = list?.blocks ?? [];
        expect(blocks.map((block) => block.control)).toEqual(["bluetooth", "bluetooth"]);
        expect(blocks.map((block) => block.message)).toEqual(problems.filter((problem) => !problem.includes("switched off")));
      });
    }, 120_000);

    test("a run connects the phone, dials through PipeWire, follows the call, carries its sound both ways and hangs up", async () => {
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          expect(await bridge.seen((event) => event.event === "ready")).toEqual({
            event: "ready",
            phone: { address: PHONE, name: "Pixel 9" },
            canDial: true,
            rate: 16000,
          });
          expect(machine.asked("bluetoothctl", "connect", PHONE)).toHaveLength(1);
          await until(() => machine.asked("busctl", "monitor", "org.pipewire.Telephony").length === 1);

          bridge.send({ cmd: "dial", number: "+1 (415) 555-0101" });
          expect(await bridge.seen(callIs("dialing"))).toEqual({ event: "call", state: "dialing", number: NUMBER });
          const dialed = machine.asked("busctl", "Dial");
          expect(dialed).toHaveLength(1);
          expect(dialed[0]?.args.slice(-7)).toEqual([
            "call",
            "org.pipewire.Telephony",
            GATEWAY,
            "org.pipewire.Telephony.AudioGateway1",
            "Dial",
            "s",
            NUMBER,
          ]);
          expect(dialed[0]?.args).toContain("--user");

          const readsBefore = machine.asked("busctl", "GetManagedObjects").length;
          machine.callState("alerting");
          await bridge.seen(callIs("alerting"));
          expect(machine.asked("busctl", "GetManagedObjects")).toHaveLength(readsBefore);

          machine.put("nodes.json", { input: 71, output: 72 });
          machine.callState("active");
          await bridge.seen(callIs("active"));
          expect(calls(bridge.events).map((event) => (event.event === "call" ? event.state : ""))).toEqual(["dialing", "alerting", "active"]);
          await bridge.seen((event) => event.event === "audio" && event.open);
          const hears = () => machine.asked("pw-record", "bluez_input.AA_BB_CC_DD_EE_FF", "16000", "s16", "--raw");
          const says = () => machine.asked("pw-play", "bluez_output.AA_BB_CC_DD_EE_FF", "16000", "s16", "--raw");
          await until(() => hears().length === 1 && says().length === 1);
          const recorded = hears()[0];
          expect(recorded?.args.slice(0, 2)).toEqual(["--target", "bluez_input.AA_BB_CC_DD_EE_FF"]);
          expect(recorded?.args.at(-1)).toBe("-");
          expect(says()[0]?.args.slice(0, 2)).toEqual(["--target", "bluez_output.AA_BB_CC_DD_EE_FF"]);

          const heard = await bridge.seen((event) => event.event === "pcm");
          const frame = Buffer.from(heard.event === "pcm" ? heard.data : "", "base64");
          expect(frame).toHaveLength(FRAME_BYTES);
          const loudest = Math.max(...Array.from({ length: FRAME_BYTES / 2 }, (_, at) => Math.abs(frame.readInt16LE(at * 2))));
          expect(loudest).toBeGreaterThan(7000);
          expect(loudest).toBeLessThanOrEqual(8000);
          expect(bridge.events.indexOf(heard)).toBeGreaterThan(bridge.events.findIndex((event) => event.event === "audio"));

          const speech = Buffer.alloc(FRAME_BYTES * 10);
          for (let at = 0; at < speech.length; at += 2) speech.writeInt16LE((at * 7) % 30_000, at);
          bridge.send({ cmd: "pcm", data: speech.subarray(0, 1000).toString("base64") });
          bridge.send({ cmd: "pcm", data: speech.subarray(1000).toString("base64") });
          await until(() => played(machine).length === speech.length);
          expect(played(machine).equals(speech)).toBe(true);

          bridge.send({ cmd: "pcm", data: Buffer.alloc(FRAME_BYTES * 150, 1).toString("base64") });
          bridge.send({ cmd: "flush" });
          bridge.send({ cmd: "pcm", data: Buffer.alloc(FRAME_BYTES, 2).toString("base64") });
          await until(() => played(machine).at(-1) === 2);
          expect(played(machine).length).toBeLessThan(speech.length + FRAME_BYTES * 40);

          machine.put("nodes.json", { input: 81, output: 82 });
          await until(() => machine.asked("pw-record").length === 2 && machine.asked("pw-play").length === 2);
          const before = played(machine).length;
          bridge.send({ cmd: "pcm", data: Buffer.alloc(FRAME_BYTES, 3).toString("base64") });
          await until(() => played(machine).length === before + FRAME_BYTES);
          expect(sounds(bridge.events)).toEqual([{ event: "audio", open: true }]);

          bridge.send({ cmd: "hangup" });
          expect(await bridge.seen(callIs("ended"))).toEqual({ event: "call", state: "ended", number: NUMBER });
          expect(machine.asked("busctl", "Hangup")[0]?.args.slice(-5)).toEqual([
            "call",
            "org.pipewire.Telephony",
            CALL,
            CALL_IFACE,
            "Hangup",
          ]);
          fs.rmSync(path.join(machine.dir, "nodes.json"));
          await bridge.seen((event) => event.event === "audio" && !event.open);

          bridge.send({ cmd: "quit" });
          expect(await bridge.exit).toBe(0);
          expect(calls(bridge.events).filter(callIs("ended"))).toHaveLength(1);
          expect(machine.asked("busctl", "HangupAll")).toHaveLength(0);
          expect(bridge.events.filter((event) => event.event === "error")).toEqual([]);
          expect(bridge.unread).toEqual([]);
        });
      });
    }, 120_000);

    test("a call that Bluebox dialed is hung up when the input closes, on quit, and on each signal that stops the bridge", async () => {
      for (const stop of ["input", "quit", "SIGTERM", "SIGINT", "SIGHUP"] as const) {
        await withMachine(async (machine) => {
          await withRun(machine, ["--phone", PHONE], async (bridge) => {
            await bridge.seen((event) => event.event === "ready");
            bridge.send({ cmd: "dial", number: NUMBER });
            await bridge.seen(callIs("dialing"));
            expect(machine.asked("busctl", "Hangup")).toHaveLength(0);
            if (stop === "input") bridge.hangUpInput();
            else if (stop === "quit") bridge.send({ cmd: "quit" });
            else bridge.signal(stop);
            expect(await bridge.exit, stop).toBe(0);
            expect(machine.asked("busctl", "Hangup").map((entry) => entry.args.slice(-5)), stop).toEqual([HANG_UP_OWN]);
            expect(machine.asked("busctl", "HangupAll"), stop).toHaveLength(0);
            await until(() => calls(bridge.events).some(callIs("ended")));
          });
        });
      }
    }, 150_000);

    test("a call the person placed or took themselves is reported and never ended, however the bridge stops", async () => {
      for (const stop of ["input", "quit", "SIGTERM", "SIGINT", "SIGHUP"] as const) {
        for (const when of ["before the run", "during the run"] as const) {
          await withMachine(async (machine) => {
            if (when === "before the run") machine.callState("active", true);
            await withRun(machine, ["--phone", PHONE], async (bridge) => {
              await bridge.seen((event) => event.event === "ready");
              if (when === "during the run") machine.callState("active", true);
              expect(await bridge.seen(callIs("active"))).toEqual({ event: "call", state: "active", number: NUMBER });
              bridge.send({ cmd: "hangup" });
              if (stop === "input") bridge.hangUpInput();
              else if (stop === "quit") bridge.send({ cmd: "quit" });
              else bridge.signal(stop);
              expect(await bridge.exit, stop).toBe(0);
              for (const method of ["Hangup", "HangupAll", "Activate"]) {
                expect(machine.asked("busctl", method), `${stop} ${when} ${method}`).toHaveLength(0);
              }
              expect(calls(bridge.events).filter(callIs("ended"))).toEqual([]);
            });
          });
        }
      }
    }, 180_000);

    test("with its own call up the bridge reports only that call, and ends only that call", async () => {
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          bridge.send({ cmd: "dial", number: NUMBER });
          await bridge.seen(callIs("dialing"));
          machine.callState("incoming", true, OTHER_CALL);
          machine.callState("alerting");
          await bridge.seen(callIs("alerting"));
          machine.callState("active", false, OTHER_CALL);
          machine.callState("active");
          await bridge.seen(callIs("active"));
          expect(calls(bridge.events).map((event) => (event.event === "call" ? event.state : ""))).toEqual(["dialing", "alerting", "active"]);
          bridge.signal("SIGTERM");
          expect(await bridge.exit).toBe(0);
          expect(machine.asked("busctl", "Hangup").map((entry) => entry.args.slice(-5))).toEqual([HANG_UP_OWN]);
          expect(machine.asked("busctl", "HangupAll")).toHaveLength(0);
          await until(() => calls(bridge.events).some(callIs("ended")));
        });
      });
    }, 90_000);

    test("a dial the phone refuses leaves no call of Bluebox's, so a call that comes after it is never ended", async () => {
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          bridge.send({ cmd: "dial", number: "not a number" });
          expect(await bridge.seen((event) => event.event === "error")).toMatchObject({ fatal: false });
          expect(machine.asked("busctl", "Dial")).toHaveLength(0);
          machine.put("dial-refused", true);
          bridge.send({ cmd: "dial", number: NUMBER });
          const refused = await bridge.seen((event) => event.event === "error" && event.message.includes("did not start the call"));
          expect(refused).toMatchObject({ fatal: false });
          expect(refused.event === "error" ? refused.message : "").toContain("InvalidState");
          expect(machine.asked("busctl", "Dial")).toHaveLength(1);
          machine.callState("active", true);
          await bridge.seen(callIs("active"));
          expect(calls(bridge.events).map((event) => (event.event === "call" ? event.state : ""))).toEqual(["active"]);
          bridge.hangUpInput();
          expect(await bridge.exit).toBe(0);
          for (const method of ["Hangup", "HangupAll"]) expect(machine.asked("busctl", method)).toHaveLength(0);
          expect(calls(bridge.events).filter(callIs("ended"))).toEqual([]);
        });
      });
    }, 90_000);

    test("a dial the phone took without showing a call yet is ended for the whole phone only while no other call is there", async () => {
      for (const other of ["no other call", "a call that rings in"] as const) {
        await withMachine(async (machine) => {
          machine.put("dial-silent", true);
          await withRun(machine, ["--phone", PHONE], async (bridge) => {
            await bridge.seen((event) => event.event === "ready");
            bridge.send({ cmd: "dial", number: NUMBER });
            await until(() => machine.asked("busctl", "Dial").length === 1);
            const reads = machine.asked("busctl", "GetManagedObjects").length;
            await until(() => machine.asked("busctl", "GetManagedObjects").length >= reads + 4);
            if (other === "a call that rings in") {
              machine.callState("incoming", true, OTHER_CALL);
              await bridge.seen(callIs("incoming"));
            }
            bridge.send({ cmd: "quit" });
            expect(await bridge.exit, other).toBe(0);
            expect(machine.asked("busctl", "Hangup"), other).toHaveLength(0);
            expect(machine.asked("busctl", "HangupAll").map((entry) => entry.args.slice(-3)), other).toEqual(
              other === "no other call" ? [[GATEWAY, "org.pipewire.Telephony.AudioGateway1", "HangupAll"]] : [],
            );
            expect(bridge.events.filter((event) => event.event === "error"), other).toEqual([]);
          });
        });
      }
    }, 120_000);

    test("a dial the phone has not answered yet does not keep the bridge from stopping in time, and the unfinished dial is ended", async () => {
      await withMachine(async (machine) => {
        machine.put("dial-stalls", true);
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          bridge.send({ cmd: "dial", number: NUMBER });
          await until(() => machine.asked("busctl", "Dial").length === 1);
          bridge.send({ cmd: "dial", number: NUMBER });
          const busy = await bridge.seen((event) => event.event === "error");
          expect(busy.event === "error" ? busy.message : "").toContain("already dialing");
          const stopped = Date.now();
          bridge.signal("SIGTERM");
          expect(await bridge.exit).toBe(0);
          expect(Date.now() - stopped).toBeLessThan(4000);
          expect(machine.asked("busctl", "Dial")).toHaveLength(1);
          expect(machine.asked("busctl", "Hangup")).toHaveLength(0);
          expect(machine.asked("busctl", "HangupAll")).toHaveLength(1);
          await until(() => bridge.events.some((event) => event.event === "error" && event.message.includes("did not say whether it started the call")));
          expect(bridge.events.filter((event) => event.event === "error")).toHaveLength(2);
        });
      });
    }, 90_000);

    test("a call of Bluebox's that is first seen connected is reported as dialed and then connected, and is ended once", async () => {
      await withMachine(async (machine) => {
        machine.put("no-monitor", true);
        machine.put("dial-active", true);
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          bridge.send({ cmd: "dial", number: NUMBER });
          await bridge.seen(callIs("active"));
          expect(calls(bridge.events)).toEqual([
            { event: "call", state: "dialing", number: NUMBER },
            { event: "call", state: "active", number: NUMBER },
          ]);
          bridge.signal("SIGTERM");
          expect(await bridge.exit).toBe(0);
          expect(machine.asked("busctl", "Hangup").map((entry) => entry.args.slice(-5))).toEqual([HANG_UP_OWN]);
          expect(machine.asked("busctl", "HangupAll")).toHaveLength(0);
          await until(() => calls(bridge.events).some(callIs("ended")));
          expect(bridge.events.filter((event) => event.event === "error")).toEqual([]);
        });
      });
    }, 90_000);

    test("a telephony service that stops answering does not delay the hang-up of Bluebox's call past the time its caller waits", async () => {
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          await until(() => machine.asked("busctl", "monitor", "org.pipewire.Telephony").length === 1);
          bridge.send({ cmd: "dial", number: NUMBER });
          await bridge.seen(callIs("dialing"));
          machine.callState("alerting");
          await bridge.seen(callIs("alerting"));
          machine.put("objects-stall", true);
          const stopped = Date.now();
          bridge.signal("SIGTERM");
          await until(() => machine.asked("busctl", "Hangup").length === 1);
          expect(Date.now() - stopped).toBeLessThan(4000);
          expect(await bridge.exit).toBe(0);
          expect(machine.asked("busctl", "Hangup").map((entry) => entry.args.slice(-5))).toEqual([HANG_UP_OWN]);
          expect(machine.asked("busctl", "HangupAll")).toHaveLength(0);
          await until(() => calls(bridge.events).some(callIs("ended")));
          expect(bridge.events.filter((event) => event.event === "error")).toEqual([]);
        });
      });
    }, 90_000);

    test("a reader that stops reading does not keep the bridge from ending its own call when it is told to stop", async () => {
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          bridge.send({ cmd: "dial", number: NUMBER });
          await bridge.seen(callIs("dialing"));
          machine.put("nodes.json", { input: 71, output: 72 });
          await bridge.seen((event) => event.event === "pcm");
          bridge.stopReading();
          const from = machine.recorded();
          await until(() => machine.recorded() >= from + 400);
          machine.callState("alerting");
          const reads = machine.asked("busctl", "GetManagedObjects").length;
          await until(() => machine.asked("busctl", "GetManagedObjects").length >= reads + 2);
          bridge.signal("SIGTERM");
          await until(() => machine.asked("busctl", "Hangup").length === 1);
          expect(machine.asked("busctl", "Hangup")[0]?.args.slice(-5)).toEqual(HANG_UP_OWN);
          bridge.readAgain();
          expect(await bridge.exit).toBe(0);
          expect(bridge.events.filter((event) => event.event === "error")).toEqual([]);
        });
      });
    }, 120_000);

    test("an incoming call is answered on the phone's own call object", async () => {
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          bridge.send({ cmd: "answer" });
          const refused = await bridge.seen((event) => event.event === "error");
          expect(refused).toMatchObject({ fatal: false });
          machine.callState("incoming", true);
          expect(await bridge.seen(callIs("incoming"))).toEqual({ event: "call", state: "incoming", number: NUMBER });
          bridge.send({ cmd: "answer" });
          await bridge.seen(callIs("active"));
          expect(machine.asked("busctl", "Answer")[0]?.args.slice(-3)).toEqual([CALL, CALL_IFACE, "Answer"]);
          bridge.send({ cmd: "quit" });
          expect(await bridge.exit).toBe(0);
          expect(machine.asked("busctl", "Hangup").map((entry) => entry.args.slice(-5))).toEqual([HANG_UP_OWN]);
          expect(machine.asked("busctl", "HangupAll")).toHaveLength(0);
        });
      });
    }, 90_000);

    test("a sound-only run reports the call it sees, takes no dial, answer or hang-up command, and never ends a call it was not told is Bluebox's", async () => {
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE, "--control", "none"], async (bridge) => {
          expect(await bridge.seen((event) => event.event === "ready")).toMatchObject({ canDial: false, rate: 16000 });
          for (const cmd of ["dial", "answer", "hangup"] as const) {
            bridge.send(cmd === "dial" ? { cmd, number: NUMBER } : { cmd });
          }
          await until(() => bridge.events.filter((event) => event.event === "error").length === 3);
          expect(bridge.events.filter((event) => event.event === "error" && event.fatal)).toEqual([]);

          machine.put("nodes.json", { input: 71, output: 72 });
          machine.callState("active", true);
          await bridge.seen(callIs("active"));
          const looks = machine.asked("pw-dump").length;
          await until(() => machine.asked("pw-dump").length >= looks + 3);
          expect(machine.asked("pw-record")).toEqual([]);
          expect(machine.asked("pw-play")).toEqual([]);
          expect(sounds(bridge.events)).toEqual([]);
          expect(bridge.events.filter((event) => event.event === "pcm")).toEqual([]);
          bridge.hangUpInput();
          expect(await bridge.exit).toBe(0);
          for (const method of ["Dial", "Answer", "Hangup", "HangupAll", "Activate"]) {
            expect(machine.asked("busctl", method)).toHaveLength(0);
          }
        });
      });
    }, 90_000);

    test("a sound-only run ends the call it was told is Bluebox's when its caller is gone, whether the call was up or came within the wait", async () => {
      for (const order of ["call first", "mine first"] as const) {
        for (const stop of ["input", "SIGHUP"] as const) {
          await withMachine(async (machine) => {
            await withRun(machine, ["--phone", PHONE, "--control", "none"], async (bridge) => {
              await bridge.seen((event) => event.event === "ready");
              if (order === "mine first") {
                bridge.send({ cmd: "mine" });
                bridge.send({ cmd: "flush" });
                bridge.send({ cmd: "hangup" });
                await bridge.seen((event) => event.event === "error");
              }
              machine.callState("dialing", true);
              await bridge.seen(callIs("dialing"));
              machine.put("nodes.json", { input: 71, output: 72 });
              if (order === "call first") {
                const looks = machine.asked("pw-dump").length;
                await until(() => machine.asked("pw-dump").length >= looks + 2);
                expect(machine.asked("pw-record")).toEqual([]);
                bridge.send({ cmd: "mine" });
              }
              machine.callState("active");
              await bridge.seen(callIs("active"));
              await bridge.seen((event) => event.event === "pcm");
              expect(machine.asked("busctl", "Hangup")).toHaveLength(0);
              if (stop === "input") bridge.hangUpInput();
              else bridge.signal(stop);
              expect(await bridge.exit, `${order} ${stop}`).toBe(0);
              expect(machine.asked("busctl", "Hangup").map((entry) => entry.args.slice(-5)), `${order} ${stop}`).toEqual([HANG_UP_OWN]);
              for (const method of ["Dial", "Answer", "HangupAll"]) expect(machine.asked("busctl", method)).toHaveLength(0);
              expect(bridge.events.filter((event) => event.event === "error")).toHaveLength(order === "mine first" ? 1 : 0);
              await until(() => calls(bridge.events).some(callIs("ended")));
            });
          });
        }
      }
    }, 150_000);

    test("a sound-only run that was told a call is Bluebox's ends nothing when the telephony service is not there", async () => {
      await withMachine(async (machine) => {
        machine.put("no-telephony", true);
        await withRun(machine, ["--phone", PHONE, "--control", "none"], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          machine.put("nodes.json", { input: 71, output: 72 });
          const looks = machine.asked("pw-dump").length;
          await until(() => machine.asked("pw-dump").length >= looks + 2);
          expect(machine.asked("pw-record")).toEqual([]);
          bridge.send({ cmd: "mine" });
          await bridge.seen((event) => event.event === "pcm");
          expect(calls(bridge.events)).toEqual([]);
          bridge.hangUpInput();
          expect(await bridge.exit).toBe(0);
          for (const method of ["Hangup", "HangupAll"]) expect(machine.asked("busctl", method)).toHaveLength(0);
          expect(bridge.events.filter((event) => event.event === "error")).toEqual([]);
        });
      });
    }, 90_000);

    test("a call of Bluebox's that vanishes because the phone's calls are no longer shown is not reported as ended: the run stops with a fatal error, whichever goes first", async () => {
      for (const order of ["the gateway alone", "the call, then the gateway"] as const) {
        await withMachine(async (machine) => {
          await withRun(machine, ["--phone", PHONE], async (bridge) => {
            await bridge.seen((event) => event.event === "ready");
            await until(() => machine.asked("busctl", "monitor", "org.pipewire.Telephony").length === 1);
            bridge.send({ cmd: "dial", number: NUMBER });
            await bridge.seen(callIs("dialing"));
            machine.callState("active");
            await bridge.seen(callIs("active"));
            machine.put("no-gateway", true);
            if (order === "the call, then the gateway") machine.removed(CALL, GATEWAY);
            machine.removed(GATEWAY, "/org/pipewire/Telephony");
            expect(await bridge.exit, order).toBe(1);
            expect(calls(bridge.events).filter(callIs("ended")), order).toEqual([]);
            const errors = bridge.events.filter((event) => event.event === "error");
            expect(errors, order).toHaveLength(1);
            expect(errors[0], order).toMatchObject({ fatal: true });
            expect(errors[0]?.event === "error" ? errors[0].message : "", order).toContain("cannot tell whether its call ended");
            for (const method of ["Hangup", "HangupAll"]) expect(machine.asked("busctl", method), order).toHaveLength(0);
          });
        });
      }
      for (const told of ["hangup", "quit", "SIGTERM"] as const) {
        await withMachine(async (machine) => {
          await withRun(machine, ["--phone", PHONE], async (bridge) => {
            await bridge.seen((event) => event.event === "ready");
            await until(() => machine.asked("busctl", "monitor", "org.pipewire.Telephony").length === 1);
            bridge.send({ cmd: "dial", number: NUMBER });
            await bridge.seen(callIs("dialing"));
            machine.callState("active");
            await bridge.seen(callIs("active"));
            machine.put("no-gateway", true);
            if (told === "SIGTERM") bridge.signal(told);
            else bridge.send({ cmd: told });
            expect(await bridge.exit, told).toBe(told === "hangup" ? 1 : 0);
            expect(calls(bridge.events).filter(callIs("ended")), told).toEqual([]);
            const errors = bridge.events.filter((event) => event.event === "error");
            expect(errors, told).toHaveLength(1);
            expect(errors[0], told).toMatchObject({ fatal: told === "hangup" });
            expect(errors[0]?.event === "error" ? errors[0].message : "", told).toContain(
              told === "hangup" ? "cannot tell whether its call ended" : "End the call on the phone",
            );
            expect(machine.asked("busctl", "Hangup"), told).toHaveLength(told === "hangup" ? 0 : 1);
            expect(machine.asked("busctl", "HangupAll"), told).toHaveLength(0);
          });
        });
      }
    }, 180_000);

    test("a dial is refused while the phone shows a call, so the person's call is not put on hold", async () => {
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          machine.put("calls.json", { [OTHER_CALL]: { State: "active", LineIdentification: "+14155550123" } });
          bridge.send({ cmd: "dial", number: NUMBER });
          const refused = await bridge.seen((event) => event.event === "error");
          expect(refused).toMatchObject({ fatal: false });
          expect(refused.event === "error" ? refused.message : "").toContain("already on a call");
          expect(machine.asked("busctl", "Dial")).toHaveLength(0);
          expect(await bridge.seen(callIs("active"))).toEqual({ event: "call", state: "active", number: "+14155550123" });
          bridge.send({ cmd: "quit" });
          expect(await bridge.exit).toBe(0);
          for (const method of ["Hangup", "HangupAll"]) expect(machine.asked("busctl", method)).toHaveLength(0);
        });
      });
    }, 90_000);

    test("a sound device name that fits none of the phone's call sound is named in one error, and no sound is opened", async () => {
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE, "--audio-device", "USB adapter"], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          bridge.send({ cmd: "dial", number: NUMBER });
          await bridge.seen(callIs("dialing"));
          machine.put("nodes.json", { input: 71, output: 72 });
          const told = await bridge.seen((event) => event.event === "error");
          expect(told).toMatchObject({ fatal: false });
          expect(told.event === "error" ? told.message : "").toContain('"USB adapter"');
          const looks = machine.asked("pw-dump").length;
          await until(() => machine.asked("pw-dump").length >= looks + 2);
          expect(machine.asked("pw-record")).toEqual([]);
          expect(bridge.events.filter((event) => event.event === "error")).toHaveLength(1);
          bridge.send({ cmd: "quit" });
          expect(await bridge.exit).toBe(0);
        });
      });
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE, "--audio-device", "aa_bb_cc"], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          bridge.send({ cmd: "dial", number: NUMBER });
          await bridge.seen(callIs("dialing"));
          machine.put("nodes.json", { input: 71, output: 72 });
          await bridge.seen((event) => event.event === "pcm");
          bridge.send({ cmd: "quit" });
          expect(await bridge.exit).toBe(0);
          expect(bridge.events.filter((event) => event.event === "error")).toEqual([]);
        });
      });
    }, 120_000);

    test("list answers in time when the Bluetooth service does not, and says how to start it", async () => {
      await withMachine(async (machine) => {
        machine.put("bluetooth-stalls", true);
        const started = Date.now();
        const stalled = await once(machine, ["list"]);
        expect(Date.now() - started).toBeLessThan(5500);
        expect(stalled.code).toBe(0);
        const list = parsePhoneList(stalled.out);
        expect(list?.adapter).toBe("missing");
        expect(list?.phones).toEqual([]);
        expect(list?.problems[0]).toBe("The Bluetooth service does not answer. Start it with: sudo systemctl start bluetooth");
      });
    }, 60_000);

    test("a connected call whose sound never arrives asks the phone for it once, then says so", async () => {
      await withMachine(async (machine) => {
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          await bridge.seen((event) => event.event === "ready");
          bridge.send({ cmd: "dial", number: NUMBER });
          await bridge.seen(callIs("dialing"));
          machine.callState("active");
          await bridge.seen(callIs("active"));
          const told = await bridge.seen((event) => event.event === "error");
          expect(told).toMatchObject({ fatal: false });
          expect(told.event === "error" ? told.message : "").toContain("its sound did not come to this computer");
          expect(machine.asked("busctl", "Activate").map((entry) => entry.args.slice(-3))).toEqual([
            [GATEWAY, "org.pipewire.Telephony.AudioGatewayTransport1", "Activate"],
          ]);
          expect(machine.asked("busctl", "Activate")[0]?.args).toContain("--expect-reply=no");
          expect(sounds(bridge.events)).toEqual([]);
          bridge.signal("SIGINT");
          expect(await bridge.exit).toBe(0);
          expect(machine.asked("busctl", "Hangup").map((entry) => entry.args.slice(-5))).toEqual([HANG_UP_OWN]);
          expect(machine.asked("busctl", "HangupAll")).toHaveLength(0);
        });
      });
    }, 90_000);

    test("a phone that does not connect ends the run with a fatal error", async () => {
      await withMachine(async (machine) => {
        machine.put("out-of-reach", true);
        await withRun(machine, ["--phone", PHONE], async (bridge) => {
          expect(await bridge.exit).not.toBe(0);
          expect(bridge.events).toHaveLength(1);
          expect(bridge.events[0]).toMatchObject({ event: "error", fatal: true });
        });
      });
    }, 90_000);

    test("setup writes the WirePlumber setting under the home folder and restarts WirePlumber once", async () => {
      await withMachine(async (machine) => {
        const fragment = path.join(machine.dir, "home/.config/wireplumber/wireplumber.conf.d/50-bluebox-handsfree.conf");
        const first = await once(machine, ["setup"]);
        expect(first.code).toBe(0);
        const told = JSON.parse(first.out) as { changed: boolean; problems: string[] };
        expect(told.changed).toBe(true);
        expect(told.problems).toHaveLength(1);
        expect(told.problems[0]).toContain("Class = 0x200408");
        const written = fs.readFileSync(fragment, "utf8");
        expect(written).toContain("hfp_hf");
        expect(written).toContain('bluez5.hfphsp-backend = "native"');
        expect(written).toContain("monitor.bluez.seat-monitoring = disabled");
        expect(written.replaceAll(/\s+/gu, " ")).toContain(
          'monitor.bluez.rules = [ { matches = [ { api.bluez5.profile = "headset-audio-gateway" } ] actions = { update-props = { node.autoconnect = false } } } ]',
        );
        expect(machine.asked("systemctl", "--user", "restart", "wireplumber")).toHaveLength(1);

        const again = await once(machine, ["setup"]);
        expect((JSON.parse(again.out) as { changed: boolean }).changed).toBe(false);
        expect(machine.asked("systemctl", "--user", "restart", "wireplumber")).toHaveLength(1);

        const seated = await once(machine, ["setup"], { XDG_SESSION_TYPE: "wayland" });
        expect((JSON.parse(seated.out) as { changed: boolean }).changed).toBe(true);
        expect(fs.readFileSync(fragment, "utf8")).not.toContain("seat-monitoring");
        expect(machine.asked("systemctl", "--user", "restart", "wireplumber")).toHaveLength(2);
      });
    }, 120_000);
  },
);
