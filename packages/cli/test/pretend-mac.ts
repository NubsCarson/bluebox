// spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely"; spec/call/hold.md, "Story: Wait on hold and get through a menu"
import { ChildProcess, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { writeProgram } from "./pretend-program.ts";

interface Starting {
  readonly file: string;
}

const [folder = "", ...words] = process.argv.slice(2);
if (!path.isAbsolute(folder)) throw new Error("Use it like this: node pretend-mac.ts /an/empty/folder serve --port 5756");

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const bin = path.join(folder, "bin");
const dataDir = path.join(folder, "bluebox");
const BY_PATH: ReadonlySet<string> = new Set(["/usr/bin/id", "/usr/bin/stat"]);
const NOTHING_LIKE_THAT = path.join(bin, "not-on-the-pretend-mac");
const OWNER = "Ann Example";

function findPython(): string {
  const found = process.env.PRETEND_BRIDGE === "js" ? "" : spawnSync("python3", ["-c", "import numpy, sys; print(sys.executable)"], { encoding: "utf8" }).stdout;
  return found.trim() || path.join(bin, "python");
}

function write(file: string, lines: readonly string[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeProgram(file, [`M='${folder}'`, 'log() { echo "$*" >> "$M/events"; }', ...lines]);
}

function run(program: string): string {
  return `exec '${process.execPath}' '${path.join(import.meta.dirname, program)}' "$M" "$@"`;
}

function furnish(helperVersion: number): void {
  const device = (name: string, uid: string, hasInput: boolean, hasOutput: boolean) => ({ name, uid, hasInput, hasOutput });
  const devices = [
    device("Desk Mic", "BuiltInMicrophoneDevice", true, false),
    device("BlackHole 2ch", "BlackHole2ch_UID", true, true),
    device("BlackHole 16ch", "BlackHole16ch_UID", true, true),
    device("Speakers", "BuiltInSpeakerDevice", false, true),
  ];
  write(path.join(bin, "open"), [
    'case "$1" in tel:*) ;; *) log "opened $1"; exit 0;; esac',
    'if [ -e "$M/no-iphone" ]; then exit 1; fi',
    'log "dialed ${1#tel:}"; printf %s "${1#tel:}" > "$M/call-window"',
  ]);
  write(path.join(bin, "id"), [`echo '${OWNER}'`]);
  write(path.join(bin, "pkgutil"), ["echo 'package-id: audio.existential.BlackHole2ch'"]);
  write(path.join(bin, "stat"), ['if [ -e "$M/sound-part-came" ]; then /bin/cat "$M/sound-part-came"; else exit 1; fi']);
  write(path.join(bin, "osascript"), ['if [ -e "$M/no-contacts" ]; then echo "Not authorized to send Apple events to Contacts. (-1743)" >&2; exit 1; fi', run("pretend-contacts.ts")]);
  write(path.join(bin, "python"), [run("pretend-bridge.ts")]);
  write(path.join(dataDir, "bin", "bluebox-audio-tap"), [
    'case "$1" in',
    '--may-hear) if [ -e "$M/may-not-hear" ]; then echo "{\\"mayHear\\":\\"notAsked\\"}"; else echo "{\\"mayHear\\":\\"yes\\"}"; fi; exit 0;;',
    '--ask-to-hear) log "macOS asks whether Bluebox may hear"; exit 0;;',
    "esac",
    run("pretend-line.ts"),
  ]);
  write(path.join(dataDir, "bin", "bluebox-audio-route"), [
    'case "$1" in',
    `--list) if [ -e "$M/no-sound-part" ]; then echo '${JSON.stringify(devices.filter(({ uid }) => uid !== "BlackHole2ch_UID"))}'; else echo '${JSON.stringify(devices)}'; fi;;`,
    '--call-sound) if [ -e "$M/picked-up" ]; then echo on; else echo off; fi;;',
    `--far-end) if [ $# = 2 ]; then exit 0; fi; ${run("pretend-speaker.ts")};;`,
    '--json|"") if [ -e "$M/microphone" ]; then MIC=$(/bin/cat "$M/microphone"); else MIC="Desk Mic"; fi; echo "{\\"input\\":\\"$MIC\\",\\"output\\":\\"Speakers\\"}";;',
    '*) printf %s "$1" > "$M/microphone"; log "microphone $1";;',
    "esac",
  ]);
  write(path.join(dataDir, "bin", "bluebox-phone-ui"), [
    'NONE=\'{"ok":false,"trusted":true,"error":"button_not_found","visibleButtons":[]}\'',
    'if [ "$1" = doctor ] && [ -e "$M/too-slow-once" ]; then /bin/rm "$M/too-slow-once"; exit 0; fi',
    `if [ "$1" = doctor ]; then if [ -e "$M/may-not-press" ]; then T=false; else T=true; fi; echo "{\\"ok\\":true,\\"version\\":${String(helperVersion)},\\"trusted\\":$T}"; exit 0; fi`,
    'if [ "$1" = status ]; then',
    '  if [ -e "$M/on-the-line" ]; then echo \'{"ok":true,"buttons":[{"title":"End"}]}\'',
    '  elif [ -e "$M/call-window" ]; then echo \'{"ok":true,"buttons":[{"title":"Call","inCallBanner":true,"clickToCall":true}]}\'',
    '  else echo \'{"ok":true,"buttons":[]}\'; fi; exit 0',
    "fi",
    'if [ "$1" = incoming ]; then while echo \'{"ok":true,"trusted":true,"calls":[],"aCallRuns":false,"somebodyTalks":false}\' && [ "$2" = --watch ] && kill -0 "$4" 2> /dev/null; do /bin/sleep 0.4; done; exit 0; fi',
    'SHOWN=""; if [ -e "$M/call-window" ] && [ -e "$M/shown-names" ]; then SHOWN=$(/usr/bin/sed -n "s/^$(/bin/cat "$M/call-window")=//p" "$M/shown-names"); fi',
    'if [ "$3" = call ] && [ -n "$SHOWN" ]; then case " $* " in *" --name $SHOWN "*) ;; *) echo \'{"ok":false,"trusted":true,"error":"no_number_shown"}\'; exit 4;; esac; fi',
    'case "$3" in',
    '  dismiss) if [ ! -e "$M/call-window" ]; then echo "$NONE"; exit 4; fi; /bin/rm "$M/call-window"; log "call window closed";;',
    '  call) if [ ! -e "$M/call-window" ]; then echo "$NONE"; exit 4; fi; /bin/rm "$M/call-window"; log "call pressed"; : > "$M/on-the-line";;',
    '  keys) if [ ! -e "$M/on-the-line" ]; then echo "$NONE"; exit 4; fi; echo "{\\"keys\\":\\"$5\\",\\"to\\":$(/bin/date +%s)000}" >> "$M/heard"; echo "{\\"ok\\":true,\\"pressed\\":\\"$5\\"}"; exit 0;;',
    '  *) if [ ! -e "$M/on-the-line" ]; then echo "$NONE"; exit 4; fi; /bin/rm -f "$M/on-the-line" "$M/picked-up"; log "end pressed";;',
    "esac",
    'echo \'{"ok":true}\'',
  ]);
}

function onlyPretendPrograms(python: string): void {
  const known = new Set([process.execPath, python]);
  const own = ChildProcess.prototype as unknown as { spawn: (this: ChildProcess, starting: Starting) => unknown };
  const { spawn: start } = own;
  const nameHere = (file: string): string => {
    if (known.has(file) || file.startsWith(`${folder}${path.sep}`)) return file;
    const here = path.join(bin, BY_PATH.has(file) ? path.basename(file) : file);
    if (!file.includes(path.sep) || BY_PATH.has(file)) return fs.existsSync(here) ? here : NOTHING_LIKE_THAT;
    fs.appendFileSync(path.join(folder, "refused"), `${file}\n`);
    return NOTHING_LIKE_THAT;
  };
  own.spawn = function spawnHere(this: ChildProcess, starting: Starting) {
    return start.call(this, { ...starting, file: nameHere(starting.file) });
  };
}

const python = findPython();
onlyPretendPrograms(python);
Object.defineProperty(process, "platform", { value: "darwin" });
Object.assign(process.env, {
  HOME: folder,
  PATH: bin,
  BLUEBOX_VOICE_PYTHON: python,
  PYTHONPATH: path.join(REPO_ROOT, "packages/voice/test/fake-sound-card"),
  PYTHONDONTWRITEBYTECODE: "1",
  VITEST: "true",
  BLUEBOX_TEST_STOP_DIR: path.join(folder, "state-of-the-mac"),
});
Reflect.deleteProperty(process.env, "BLUEBOX_DATA_DIR");
for (const name of ["BLUEBOX_KEY", "BLUEBOX_SIP_HOST", "BLUEBOX_SIP_USER", "BLUEBOX_SIP_PASSWORD", "TWILIO_AUTH_TOKEN", "TELNYX_API_KEY", "TELNYX_PUBLIC_KEY", "BLUEBOX_TELEPHONY_SECRET"]) {
  process.env[name] = "";
}
const { HELPER_VERSION } = await import("@bluebox/phone");
furnish(HELPER_VERSION);
const { fetch: reachOut } = globalThis;
globalThis.fetch = (...[what, how]: Parameters<typeof fetch>) => {
  const address = new URL(what instanceof Request ? what.url : what);
  return ["127.0.0.1", "localhost"].includes(address.hostname) ? reachOut(what, how) : Promise.reject(new Error(`The pretend Mac has no internet: ${address.host}`));
};
const isHelp = words.length === 0 || words.some((word) => ["help", "-h", "--help"].includes(word));
process.argv = [process.execPath, "bluebox", ...words, ...(isHelp ? [] : ["--data-dir", dataDir])];
await import("../src/main.ts");
