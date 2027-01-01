// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import fs from "node:fs";
import path from "node:path";
import { HELPER_VERSION } from "@bluebox/phone";
import { withBlueboxStore } from "../src/index.ts";
import { Effect } from "effect";
import { READY_VOICES, withCloud, type FakeCloud } from "./cloud-rig.ts";
import { cli, until, withDataDir } from "./call-rig.ts";
import { TALKERS, join, quiet, speech } from "./hold-sounds.ts";
import { writeProgram } from "./pretend-program.ts";

export const STRANGER = "+1 (415) 555-0142";

type MacSetting = "rings" | "on-call" | "caller-sound" | "goes-away-at-answer" | "does-not-connect" | "somebody-talks" | "old-helper" | "blind" | "helper-dies" | "has-sound-part" | "mic-now";

export interface RingingMac {
  readonly dir: string;
  readonly cloud: FakeCloud;
  readonly steps: () => readonly string[];
  readonly set: (setting: MacSetting, value: string | undefined) => void;
  readonly has: (setting: MacSetting) => boolean;
  readonly somebodyCalls: (shown?: string, kind?: string, more?: string) => void;
  readonly says: (words: string) => Promise<void>;
  readonly microphone: () => string;
  readonly spoken: () => readonly string[];
  readonly pickUp: (...args: readonly string[]) => ReturnType<typeof cli>;
  readonly waiting: (...args: readonly string[]) => Promise<{ readonly seen: () => string; readonly end: () => Promise<void> }>;
}

function writeTool(dir: string, file: string, lines: readonly string[]): void {
  writeProgram(file, [`D='${dir}'`, 'log() { echo "$*" >> "$D/events.log"; }', ...lines]);
}

export const HELPER = [
  'if [ -e "$D/blind" ]; then echo \'{"ok":false,"trusted":false,"error":"accessibility_not_granted"}\'; exit 3; fi',
  `if [ "$1" = doctor ]; then VERSION=',"version":${String(HELPER_VERSION)}'; if [ -e "$D/old-helper" ]; then VERSION=; fi; echo "{\\"ok\\":true,\\"trusted\\":true$VERSION}"; exit 0; fi`,
  "look() {",
  '  CALLS=; if [ -e "$D/rings" ]; then CALLS=$(/bin/cat "$D/rings"); fi; RUNS=false; if [ -e "$D/on-call" ]; then RUNS=true; fi; TALKS=false; if [ -e "$D/somebody-talks" ]; then TALKS=true; fi',
  '  echo "{\\"ok\\":true,\\"trusted\\":true,\\"calls\\":[$CALLS],\\"aCallRuns\\":$RUNS,\\"somebodyTalks\\":$TALKS}"',
  "}",
  'if [ "$1" = incoming ] && [ "$2" = --watch ]; then if [ -e "$D/helper-dies" ]; then exit 9; fi; while [ -d "$D" ] && kill -0 "$4" 2> /dev/null; do look; /bin/sleep 0.2; done; exit 0; fi',
  'if [ "$1" = incoming ]; then look; exit 0; fi',
  'if [ "$1" = status ]; then if [ -e "$D/on-call" ]; then echo \'{"ok":true,"buttons":[{"title":"End"}]}\'; else echo \'{"ok":true,"buttons":[]}\'; fi; exit 0; fi',
  'NONE=\'{"ok":false,"trusted":true,"error":"button_not_found","visibleButtons":[]}\'',
  'if [ "$3" = answer ]; then',
  '  if [ -e "$D/goes-away-at-answer" ]; then /bin/rm -f "$D/rings"; fi',
  '  if [ ! -e "$D/rings" ] || ! /usr/bin/grep -qF "$5" "$D/rings"; then echo "$NONE"; exit 4; fi',
  '  /bin/rm "$D/rings"; log "answer pressed"; if [ ! -e "$D/does-not-connect" ]; then : > "$D/on-call"; fi; echo \'{"ok":true}\'; exit 0',
  "fi",
  'if [ "$3" = end ] && [ -e "$D/on-call" ]; then /bin/rm "$D/on-call"; log "end pressed"; echo \'{"ok":true}\'; exit 0; fi',
  'echo "$NONE"; exit 4',
] as const;

export const ROUTE = [
  'PART=; if [ -e "$D/has-sound-part" ]; then PART=\',{"name":"Bluebox Sound","uid":"y","hasInput":true,"hasOutput":true}\'; fi',
  'if [ "$1" = --list ]; then echo \'[{"name":"Room Mic","uid":"BuiltInMicrophoneDevice","hasInput":true,"hasOutput":false},{"name":"BlackHole 2ch","uid":"x","hasInput":true,"hasOutput":true},{"name":"Speakers","uid":"BuiltInSpeakerDevice","hasInput":false,"hasOutput":true}\'"$PART]"; exit 0; fi',
  'if [ "$1" = --call-sound ]; then if [ -e "$D/on-call" ]; then echo on; else echo off; fi; exit 0; fi',
  'if [ "$1" = --json ] || [ $# = 0 ]; then echo "{\\"input\\":\\"$(/bin/cat "$D/mic-now" 2> /dev/null || echo Room Mic)\\",\\"output\\":\\"Speakers\\"}"; exit 0; fi',
  'printf %s "$1" > "$D/mic-now"; log "mic $1"',
] as const;

export async function withRingingMac(fn: (mac: RingingMac) => Promise<void>): Promise<void> {
  const platform = Object.getOwnPropertyDescriptor(process, "platform") ?? { value: process.platform };
  const saved = { PATH: process.env.PATH, BLUEBOX_VOICE_PYTHON: process.env.BLUEBOX_VOICE_PYTHON };
  try {
    await withDataDir((dir) =>
      withCloud(async (cloud) => {
        cloud.give(dir);
        cloud.voices = [...cloud.voices, ...READY_VOICES];
        const tools = path.join(dir, "fake-path");
        const bin = path.join(dir, "bin");
        fs.mkdirSync(tools);
        fs.mkdirSync(bin);
        writeTool(dir, path.join(tools, "python"), [`exec '${process.execPath}' '${path.join(import.meta.dirname, "fake-bridge.ts")}' "$D" "$@"`]);
        writeTool(dir, path.join(tools, "open"), ["exit 1"]);
        writeTool(dir, path.join(bin, "bluebox-phone-ui"), HELPER);
        writeTool(dir, path.join(bin, "bluebox-audio-route"), ROUTE);
        Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
        Object.assign(process.env, { PATH: tools, BLUEBOX_VOICE_PYTHON: path.join(tools, "python") });
        const place = (name: string) => path.join(dir, name);
        const read = (name: string) => (fs.existsSync(place(name)) ? fs.readFileSync(place(name), "utf8") : "");
        const set: RingingMac["set"] = (setting, value) => {
          if (value === undefined) fs.rmSync(place(setting), { force: true });
          else fs.writeFileSync(place(setting), value);
        };
        const notHeardYet: string[] = [];
        cloud.hearing = (file) => (file.subarray(0, 4).toString("latin1") === "RIFF" ? (notHeardYet.shift() ?? "") : file.toString("utf8"));
        const pickUp: RingingMac["pickUp"] = (...args) => cli(["pick-up", ...args, "--data-dir", dir]);
        await fn({
          dir,
          cloud,
          steps: () => read("events.log").trim().split("\n").filter((event) => event !== "speaking" && event !== ""),
          set,
          has: (setting) => fs.existsSync(place(setting)),
          somebodyCalls: (shown = STRANGER, kind = "Number", more = '"isFaceTime":false,"isScreened":false') => {
            fs.writeFileSync(place("ring.new"), `{"shown":"${shown}","number":"${kind === "Number" ? shown.replace(/[^\d+]/g, "") : ""}","kind":"${kind}",${more}}`);
            fs.renameSync(place("ring.new"), place("rings"));
          },
          says: async (words) => {
            const sound = join(quiet(200), speech(words.replace(/[.,?!]/g, ""), TALKERS.desk, false), quiet(900));
            notHeardYet.push(words);
            fs.writeFileSync(place("sound.new"), Buffer.from(Float32Array.from(sound, (sample) => sample / 32_768).buffer));
            fs.renameSync(place("sound.new"), place("caller-sound"));
            await until(() => !fs.existsSync(place("caller-sound")) || !fs.existsSync(place("on-call")), 20_000);
          },
          microphone: () => read("mic-now") || "Room Mic",
          spoken: () =>
            read("said")
              .split("\n")
              .slice(0, -1)
              .map((line) => (JSON.parse(line) as { readonly text: string }).text),
          pickUp,
          waiting: async (...args) => {
            const write = new AbortController();
            let out = "";
            const { commands } = await import("../src/index.ts");
            const { runCli } = await import("../src/index.ts");
            const add = (text: string) => {
              out += text;
            };
            const running = runCli({ argv: ["pick-up", "on", "--here", "--rings", "1", ...args, "--data-dir", dir], commands, rootDir: dir, cwd: dir, io: { writeOut: add, writeErr: add } });
            void running.finally(() => write.abort());
            await until(() => out.includes("Waiting for calls.") || write.signal.aborted, 30_000);
            return {
              seen: () => out,
              end: async () => {
                await pickUp("off");
                await running;
              },
            };
          },
        });
      }),
    );
  } finally {
    Object.defineProperty(process, "platform", platform);
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    }
  }
}

export async function takenOn(mac: RingingMac) {
  return withBlueboxStore(mac.dir, async (store) => {
    const calls = await Effect.runPromise(store.listAllCalls());
    return Promise.all(calls.map(async (call) => ({ ...call, words: (await Effect.runPromise(store.listCallTurns(call.callId))).map(({ speaker, text }) => `${speaker}: ${text}`) })));
  });
}
