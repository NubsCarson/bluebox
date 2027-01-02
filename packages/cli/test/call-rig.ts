// spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely"; spec/policy/index.md, "Story: Keep keys sealed and a true record of every call"
import { execFileSync } from "node:child_process";
import dgram from "node:dgram";
import fs from "node:fs";
import http from "node:http";
import { Socket, type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  HELPER_VERSION,
  createChatRelayHub,
  createMacContinuityTransport,
  createTestApprovalDesk,
  type BlueboxStoreHandle,
  type PersonPrompt,
} from "@bluebox/phone";
import { executeMcpTool, makeBlueboxRuntimeMcpLayer, type RawHttpRequest } from "@bluebox/mcp";
import { encodeMulaw } from "@bluebox/voice";
import { Effect } from "effect";
import { expect, vi } from "vitest";
import { runBlueboxHelper } from "../src/commands/setup.ts";
import { createCliTransports } from "../src/context.ts";
import { saveCallerName } from "../src/first-words.ts";
import {
  buildSdpOffer,
  commands,
  type connectToRelay,
  createCliVoiceClient,
  createLiveConsoleApiHandler,
  dialSipCall,
  encodeRtpPacket,
  loadConsoleKey,
  parseSipMessage,
  runCli,
  type SipParsedMessage,
} from "../src/index.ts";
import { runCliAsTestPerson } from "../src/testing.ts";
import { withCloud, type FakeCloud } from "./cloud-rig.ts";
import { pause } from "./harness.ts";
import { madeSpeech } from "./hold-sounds.ts";
import { writeProgram } from "./pretend-program.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
export const NUMBER = "+14155550101";
export const CALLER = "Dave";
export const OPENING = "Hi, I'm calling for Dave. How are you today?";
export const FREE_TABLE = "Hi, I'm calling for Dave. Do you have a free table?";
const LONG_REPLY = "This is a long answer that keeps the voice busy for many seconds so a stop has something to cut off. ".repeat(3);

export function consoleRequest(dataDir: string, action?: string, payload?: Record<string, unknown>): RawHttpRequest {
  const incoming = new http.IncomingMessage(new Socket());
  return {
    method: action ? "POST" : "GET",
    url: "/",
    pathname: action ? "/api/console/action" : "/api/console/snapshot",
    headers: { host: "127.0.0.1:4290", "x-bluebox-console": loadConsoleKey(dataDir) },
    searchParams: {},
    rawBody: JSON.stringify({ action, payload }),
    incoming,
    response: new http.ServerResponse(incoming),
  };
}

export async function until(check: () => boolean, limitMs: number): Promise<number> {
  const startedAt = performance.now();
  while (!check() && performance.now() - startedAt < limitMs) await pause(10);
  return performance.now() - startedAt;
}

export async function withClock<A>(fn: (sinceStart: (seconds: number) => void) => Promise<A>): Promise<A> {
  const realNow = Date.now;
  const startedAt = realNow();
  let aheadMs = 0;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => realNow() + aheadMs);
  try {
    return await fn((seconds) => {
      aheadMs = startedAt + seconds * 1000 - realNow();
    });
  } finally {
    clock.mockRestore();
  }
}

export function person(answer: boolean) {
  const questions: string[] = [];
  const ask: PersonPrompt = (question) => {
    questions.push(question);
    return Promise.resolve({ approved: answer, detail: answer ? "yes" : "the window was cancelled or refused." });
  };
  return { questions, ask };
}

export async function cli(argv: readonly string[], askPerson?: PersonPrompt) {
  let out = "";
  const write = (text: string) => {
    out += text;
  };
  const options = { argv, commands, rootDir: REPO_ROOT, cwd: REPO_ROOT, io: { writeOut: write, writeErr: write } };
  const code = await (askPerson ? runCliAsTestPerson(options, askPerson) : runCli(options));
  return { code, out, seen: () => out };
}

export async function withDataDir<A>(fn: (dir: string) => Promise<A>, asksFirst = false): Promise<A> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-call-safety-"));
  try {
    await cli(["init", "--data-dir", dir]);
    if (asksFirst) await cli(["policy", "ask", "on", "--data-dir", dir]);
    saveCallerName(dir, CALLER);
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

export const withHostedDir = <A>(fn: (dir: string, cloud: FakeCloud) => Promise<A>): Promise<A> =>
  withDataDir((dir) =>
    withCloud((cloud) => {
      cloud.give(dir);
      return fn(dir, cloud);
    }),
  );

export async function withServer<A>(server: http.Server, fn: (port: number) => Promise<A>): Promise<A> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await fn((server.address() as AddressInfo).port);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

export function talkativeBrain(reply = LONG_REPLY): http.Server {
  return http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify(
        req.url?.endsWith("/models")
          ? { data: [{ id: "test-brain" }] }
          : { choices: [{ message: { content: reply } }] },
      ),
    );
  });
}

export interface PhoneCompany {
  readonly port: number;
  readonly requests: SipParsedMessage[];
  readonly voicePacketsAt: number[];
  readonly methods: () => readonly string[];
  readonly speakToBluebox: () => Promise<void>;
}

interface PhoneReply {
  readonly status: string;
  readonly extra?: readonly string[];
}

export type PhoneAnswer = (
  msg: SipParsedMessage,
  seen: number,
  later: (ms: number, reply: () => PhoneReply) => void,
) => PhoneReply | undefined;

export async function withPhoneCompany<A>(
  answer: PhoneAnswer,
  fn: (company: PhoneCompany) => Promise<A>,
): Promise<A> {
  const sip = dgram.createSocket("udp4");
  const rtp = dgram.createSocket("udp4");
  const bind = (sock: dgram.Socket) =>
    new Promise<number>((resolve) => sock.bind(0, "127.0.0.1", () => resolve(sock.address().port)));
  const [port, rtpPort] = await Promise.all([bind(sip), bind(rtp)]);
  const requests: SipParsedMessage[] = [];
  const voicePacketsAt: number[] = [];
  let blueboxRtpPort = 0;
  let closed = false;
  rtp.on("message", () => voicePacketsAt.push(performance.now()));
  sip.on("message", (buf, rinfo) => {
    const msg = parseSipMessage(buf.toString("utf8"));
    if (msg.isResponse) return;
    requests.push(msg);
    if (msg.method === "INVITE") blueboxRtpPort = Number(/m=audio (\d+)/.exec(msg.body)?.[1] ?? 0);
    const send = (reply: PhoneReply) => {
      if (closed) return;
      const cseq = reply.extra?.find((line) => line.startsWith("CSeq: "))?.slice(6) ?? msg.headers.cseq ?? "";
      const body = cseq.includes("INVITE") && reply.status.startsWith("200") ? buildSdpOffer("127.0.0.1", rtpPort) : "";
      const head = [
        `SIP/2.0 ${reply.status}`,
        `Via: ${msg.headers.via ?? ""}`,
        `From: ${msg.headers.from ?? ""}`,
        `To: ${(msg.headers.to ?? "").replace(/;tag=.*/, "")};tag=far-end`,
        `Call-ID: ${msg.headers["call-id"] ?? ""}`,
        `CSeq: ${cseq}`,
        ...(reply.extra ?? []).filter((line) => !line.startsWith("CSeq: ")),
        `Content-Length: ${String(Buffer.byteLength(body))}`,
      ];
      sip.send(`${head.join("\r\n")}\r\n\r\n${body}`, rinfo.port, rinfo.address);
    };
    const reply = answer(msg, requests.filter((seen) => seen.method === msg.method).length, (ms, makeReply) => {
      void pause(ms).then(() => send(makeReply()));
    });
    if (reply) send(reply);
  });
  try {
    return await fn({
      port,
      requests,
      voicePacketsAt,
      methods: () => requests.map((msg) => msg.method),
      speakToBluebox: async () => {
        const audio = encodeMulaw(Int16Array.from([...madeSpeech("Hello, who is this?", { hertz: 190, pace: 1, seed: 5 }), ...new Int16Array(8 * 700)]));
        for (let off = 0, seq = 1; off < audio.length; off += 160, seq += 1) {
          rtp.send(encodeRtpPacket(audio.subarray(off, off + 160), seq, off, 7), blueboxRtpPort, "127.0.0.1");
          if (seq % 10 === 0) await pause(1);
        }
      },
    });
  } finally {
    closed = true;
    sip.close();
    rtp.close();
  }
}

export function startSipCall(store: BlueboxStoreHandle, port: number, ask: PersonPrompt, options?: Partial<Parameters<typeof dialSipCall>[0]>) {
  const events: string[] = [];
  const result = dialSipCall({
    store,
    voiceClient: createCliVoiceClient({ dataDir: store.dataDir, testMode: true }),
    sipHost: "127.0.0.1",
    sipPort: port,
    sipUser: "tester",
    sipPassword: "sip-test-password",
    fromNumber: "+14155550199",
    toNumber: NUMBER,
    approvals: createTestApprovalDesk(ask, store),
    ...options,
    onEvent: (line) => events.push(line),
  });
  return { events, result, answered: () => events.some((line) => line.includes("answered")) };
}

export const answerEverything = () => ({ status: "200 OK" });

export async function latestCall(store: BlueboxStoreHandle) {
  return (await Effect.runPromise(store.listCalls(1)))[0];
}

export async function consoleFor(store: BlueboxStoreHandle, ask?: PersonPrompt) {
  const voiceClient = createCliVoiceClient({ dataDir: store.dataDir, testMode: true });
  const api = createLiveConsoleApiHandler({
    store,
    voiceClient,
    relayHub: await Effect.runPromise(createChatRelayHub()),
    ...(ask ? { approvals: createTestApprovalDesk(ask, store) } : {}),
    transports: createCliTransports(store.dataDir, voiceClient),
    getBaseUrl: () => "http://127.0.0.1:4290",
  });
  return async (action?: string, payload?: Record<string, unknown>) => {
    const response = await api(consoleRequest(store.dataDir, action, payload));
    return { status: response?.status, body: JSON.parse(String(response?.body)) as Record<string, unknown> };
  };
}

export function listeningLine(dataDir: string) {
  return {
    ...createCliTransports(dataDir, createCliVoiceClient({ dataDir, testMode: true })),
    MacContinuity: createMacContinuityTransport({
      dataDir,
      binDir: path.join(dataDir, "bin"),
      phoneUi: (args) => runBlueboxHelper(dataDir, args),
      onTapAudioChunk: () => undefined,
    }),
  };
}

export async function mcpFor(
  store: BlueboxStoreHandle,
  ask: PersonPrompt,
  relayHub?: ReturnType<typeof connectToRelay>,
  voiceClient = createCliVoiceClient({ dataDir: store.dataDir, testMode: true }),
) {
  const layer = makeBlueboxRuntimeMcpLayer({
    store,
    voiceClient,
    relayHub: relayHub ?? (await Effect.runPromise(createChatRelayHub())),
    approvals: createTestApprovalDesk(ask, store),
    transports: listeningLine(store.dataDir),
  });
  return (tool: string, args: Record<string, unknown> = {}) =>
    Effect.runPromise(
      Effect.provide(executeMcpTool({ actorId: "agent" }, tool, args), layer).pipe(
        Effect.map((data) => data as Record<string, unknown>),
        Effect.catch((err) => Effect.succeed<Record<string, unknown>>({ error: err.code, message: err.message })),
      ),
    );
}

export function editStoredCall(
  dir: string,
  callId: string,
  change: { readonly destination?: string; readonly mode?: string; readonly text?: string },
): void {
  const { text, ...fields } = change;
  const db = new DatabaseSync(path.join(dir, "bluebox.db"));
  const row = db.prepare("SELECT state_json FROM machine_states WHERE name = 'call'").get() as { readonly state_json: string };
  const state = JSON.parse(row.state_json) as { readonly calls: { readonly callId: string }[] };
  for (const call of state.calls) if (call.callId === callId) Object.assign(call, fields);
  db.prepare("UPDATE machine_states SET state_json = ? WHERE name = 'call'").run(JSON.stringify(state));
  if (text !== undefined) db.prepare("UPDATE calls SET objective = ? WHERE call_id = ?").run(text, callId);
  db.close();
}

export const spokenOn = (mac: FakeMac): readonly string[] => {
  const file = path.join(mac.dir, "said");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").slice(0, -1).map((line) => (JSON.parse(line) as { readonly text: string }).text) : [];
};

export const saidToTheEnd = (mac: FakeMac): readonly string[] => {
  const file = path.join(mac.dir, "cut-off");
  const cutOff = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n") : [];
  const begun = fs.readFileSync(path.join(mac.dir, "said"), "utf8").split("\n").slice(0, -1);
  return begun.map((line) => JSON.parse(line) as { readonly id?: string; readonly text: string }).filter(({ id = "" }) => id === "" || !cutOff.includes(id)).map(({ text }) => text);
};

type MacSetting = "bridge-delay" | "own-sound" | "mic-now" | "gone" | "fails-first" | "fails-with-alert" | "alert-shown" | "no-wifi" | "no-calls-from-iphone" | "ring-tone" | "old-helper" | "call-hidden" | "end-fails" | "blind" | "open-delay" | "doctor-delay" | "helper-delay" | "banner" | "end-delay" | "caller-says" | "silent-line" | "slow-voice" | "ringing" | "no-phone" | "talking" | "another-number" | "unknown-words" | "iphone-in-wifi" | "vpn" | "window-shows" | "contact" | "no-keypad" | "unsure-keypad";

export interface FakeMac {
  readonly dir: string;
  readonly cloud: FakeCloud;
  readonly events: () => readonly string[];
  readonly steps: () => readonly string[];
  readonly onCall: () => boolean;
  readonly arming: () => boolean;
  readonly set: (setting: MacSetting, value: string | undefined) => void;
  readonly hangUpFarSide: () => void;
  readonly microphone: () => string;
  readonly bannerShown: () => boolean;
  readonly personPressesCall: (endAfterMs: number) => void;
  readonly startCall: (ask?: PersonPrompt, ...extra: readonly string[]) => ReturnType<typeof cli>;
  readonly live: (limitMs?: number) => Promise<void>;
  readonly greet: () => Promise<void>;
}

function writePretendTool(dir: string, file: string, lines: readonly string[]): void {
  const helpers = [`D='${dir}'`, 'log() { echo "$*" >> "$D/events.log"; }', 'nap() { if [ -e "$D/$1" ]; then /bin/sleep "$(/bin/cat "$D/$1")"; fi; }'];
  writeProgram(file, [...helpers, ...lines]);
}

export function writePretendWifi(dir: string, folder: string): void {
  for (const [tool, lines] of Object.entries(pretendWifi)) writePretendTool(dir, path.join(folder, tool), lines);
}

const pretendWifi: Readonly<Record<string, readonly string[]>> = {
  "dns-sd": [
    'log "asks the Wi-Fi for $5"',
    'echo "Timestamp     A/R  Flags         IF  Hostname         Address      TTL"',
    'if [ "$(/bin/cat "$D/iphone-in-wifi" 2> /dev/null)" != gone ]; then echo "18:46:15.341  Add  40000002      15  $5.  192.0.2.77  4500"; fi',
    "exec /bin/sleep 5",
  ],
  ping: ['for last; do :; done; log "sends to $last"; if [ "$(/bin/cat "$D/iphone-in-wifi" 2> /dev/null)" = answers ]; then exit 0; fi; exit 2'],
  route: ['if [ -e "$D/vpn" ]; then echo "  interface: utun7"; else echo "  interface: en0"; fi'],
};

export async function withFakeMac(fn: (mac: FakeMac) => Promise<void>): Promise<void> {
  await withDataDir((dir) =>
    withCloud(async (cloud) => {
      cloud.give(dir);
      cloud.reply = () => "This is one long answer that keeps the voice busy so that a stop has something to cut off.";
      const fakePath = path.join(dir, "fake-path");
      const log = path.join(dir, "events.log");
      fs.mkdirSync(fakePath);
      fs.mkdirSync(path.join(dir, "bin"));
      const script = (file: string, lines: readonly string[]) => {
        writePretendTool(dir, file, lines);
      };
      script(path.join(fakePath, "open"), [
        'if [ -e "$D/no-phone" ]; then echo "no application can open $1" >&2; exit 1; fi',
        'log "dial $1"',
        'if [ -e "$D/banner" ]; then : > "$D/banner-shown"; else : > "$D/on-call"; fi',
        "nap open-delay",
      ]);
      writePretendWifi(dir, fakePath);
      script(path.join(fakePath, "python"), [`exec '${process.execPath}' '${path.join(import.meta.dirname, "fake-bridge.ts")}' "$D" "$@"`]);
      script(path.join(dir, "bin", "bluebox-audio-route"), [
        `OUT=Speakers; if /usr/bin/grep -qxF Speakers "$D/gone" 2> /dev/null; then OUT="Desk Speakers"; fi`,
        `if [ "$1" = "--list" ]; then printf '['; for d in "Room Mic" "Desk Mic" "BlackHole 2ch" "Bluebox Sound" "Laptop Mic" Speakers "Desk Speakers"; do`,
        `  if [ "$d" = "Bluebox Sound" ] && [ ! -e "$D/own-sound" ]; then continue; fi`,
        `  if /usr/bin/grep -qxF "$d" "$D/gone" 2> /dev/null; then continue; fi; uid=x; in=true; out=false`,
        `  case "$d" in Laptop*) uid=BuiltInMicrophoneDevice;; Speakers) uid=BuiltInSpeakerDevice; in=false; out=true;; "Desk Speakers") in=false; out=true;; esac`,
        `  printf '%s{"name":"%s","uid":"%s","hasInput":%s,"hasOutput":%s}' "$sep" "$d" "$uid" "$in" "$out"; sep=,; done; echo ']'; exit 0; fi`,
        `if [ "$1" = "--call-sound" ]; then if [ -e "$D/on-call" ] && [ ! -e "$D/ringing" ]; then : > "$D/pick-up-noticed"; echo on; else echo off; fi; exit 0; fi`,
        `if [ "$1" = "--json" ] || [ $# = 0 ]; then echo "{\\"input\\":\\"$(/bin/cat "$D/mic-now" 2> /dev/null || echo Room Mic)\\",\\"output\\":\\"$OUT\\"}"; exit 0; fi`,
        `for d in "$1" "$2"; do if /usr/bin/grep -qxF "$d" "$D/gone" 2> /dev/null; then echo "device not found: $d" >&2; exit 2; fi; done`,
        `printf %s "$1" > "$D/mic-now"; log "mic $1"`,
      ]);
      script(path.join(dir, "bin", "bluebox-phone-ui"), [
        "nap helper-delay",
        `if [ -e "$D/blind" ]; then echo '{"ok":false,"trusted":false,"error":"accessibility_not_granted"}'; exit 3; fi`,
        `if [ "$1" = doctor ]; then : > "$D/arming"; nap doctor-delay; VERSION='"version":${String(HELPER_VERSION)},'; if [ -e "$D/old-helper" ]; then VERSION=; fi`,
        `  WIFI=true; if [ -e "$D/no-wifi" ]; then WIFI=false; fi; SWITCH=true; if [ -e "$D/no-calls-from-iphone" ]; then SWITCH=false; fi`,
        `  NEAR=; if [ -e "$D/iphone-in-wifi" ]; then NEAR=',"wifi":"en0","iPhone":"Anns-iPhone"'; fi`,
        `  LINE=; if [ "$2" = --line ]; then LINE=",\\"line\\":{\\"wifiIsOn\\":$WIFI,\\"callsFromIPhoneAreOn\\":$SWITCH,\\"callsWithoutIPhone\\":false$NEAR}"; fi`,
        `  echo "{\\"ok\\":true,$VERSION\\"trusted\\":true$LINE}"; exit 0; fi`,
        `if [ "$1" = contact ]; then if [ -e "$D/contact" ]; then /bin/cat "$D/contact"; else echo '{"ok":true,"mayLook":false}'; fi; exit 0; fi`,
        `STRANGE=; if [ -s "$D/window-shows" ]; then case "$*" in *"--name $(/bin/cat "$D/window-shows") --number"*) ;; *) STRANGE=yes;; esac; fi`,
        `ALERT=; if [ -s "$D/alert-shown" ]; then ALERT=",\\"trouble\\":\\"$(/bin/cat "$D/alert-shown")\\""; fi`,
        `if [ "$5" = failed ]; then if [ -s "$D/alert-shown" ]; then /bin/rm "$D/alert-shown"; log "alert closed"; echo '{"ok":true}'; exit 0; fi; if [ ! -e "$D/failed-shown" ]; then echo '{"ok":false,"trusted":true,"error":"button_not_found"}'; exit 4; fi; fi`,
        `SEEN='[]'; if [ -e "$D/banner-shown" ]; then SEEN='[{"title":"Call","inCallBanner":true,"clickToCall":true}]'; fi; if [ -e "$D/another-number" ]; then SEEN='[{"title":"Call","inCallBanner":false,"clickToCall":false}]'; fi`,
        `WORDS=',"trouble":"NoDirectLink"'; if [ -e "$D/unknown-words" ]; then WORDS=; fi; if [ "$5" = failed ] && [ -z "$WORDS" ]; then echo '{"ok":false,"trusted":true,"error":"button_not_found"}'; exit 4; fi`,
        `if [ -e "$D/failed-shown" ] && [ "$1" = status ]; then echo "{\\"ok\\":true,\\"buttons\\":[{\\"title\\":\\"Call\\",\\"inCallBanner\\":true,\\"clickToCall\\":true}],\\"popUps\\":[{\\"showsWhom\\":false,\\"isForThisCall\\":false,\\"canBePressed\\":true}]$WORDS}"; exit 0; fi`,
        `if [ -e "$D/failed-shown" ] && [ "$3" = dismiss ]; then /bin/rm "$D/failed-shown"; log "failed window closed"; echo '{"ok":true}'; exit 0; fi`,
        `if [ "$1" = status ]; then if [ -e "$D/on-call" ]; then echo "{\\"ok\\":true,\\"buttons\\":[{\\"title\\":\\"End\\"}]$ALERT}"; else echo "{\\"ok\\":true,\\"buttons\\":$SEEN$ALERT}"; fi; exit 0; fi`,
        `NONE="{\\"ok\\":false,\\"trusted\\":true,\\"error\\":\\"button_not_found\\",\\"visibleButtons\\":$SEEN$ALERT}"`,
        `if [ "$3" = dismiss ]; then if [ -e "$D/banner-shown" ]; then /bin/rm "$D/banner-shown"; log "banner closed"; echo '{"ok":true}'; exit 0; fi; echo "$NONE"; exit 4; fi`,
        'if [ "$3" = call ]; then',
        `  case "$*" in *"--number ${NUMBER}") ;; *) echo '{"ok":false,"trusted":true,"error":"number_needed"}'; exit 2;; esac`,
        `  if [ -e "$D/another-number" ]; then echo '{"ok":false,"trusted":true,"error":"another_number"}'; exit 4; fi`,
        `  if [ -e "$D/banner-shown" ] && [ -n "$STRANGE" ]; then echo '{"ok":false,"trusted":true,"error":"no_number_shown"}'; exit 4; fi`,
        '  if [ ! -e "$D/banner-shown" ] || [ -e "$D/call-hidden" ]; then echo "$NONE"; exit 4; fi',
        '  /bin/rm "$D/banner-shown"; log "call pressed"',
        `  if [ -s "$D/fails-first" ]; then LEFT=$(/bin/cat "$D/fails-first"); : > "$D/failed-shown"; if [ "$LEFT" -gt 1 ]; then echo $((LEFT - 1)) > "$D/fails-first"; else /bin/rm "$D/fails-first"; fi; echo '{"ok":true}'; exit 0; fi`,
        `  if [ -s "$D/fails-with-alert" ]; then`,
        `    LEFT=$(/usr/bin/sed -n 1p "$D/fails-with-alert"); WHY=$(/usr/bin/sed -n 2p "$D/fails-with-alert"); RINGS=$(/usr/bin/sed -n 3p "$D/fails-with-alert")`,
        `    if [ "$LEFT" -gt 1 ]; then printf '%s\\n' $((LEFT - 1)) "$WHY" "$RINGS" > "$D/fails-with-alert"; else /bin/rm "$D/fails-with-alert"; fi`,
        `    : > "$D/ringing"; : > "$D/on-call"; ( /bin/sleep "$RINGS"; /bin/rm -f "$D/on-call" "$D/ringing"; /bin/sleep 1; echo "$WHY" > "$D/alert-shown"; log "alert" ) > /dev/null 2>&1 &`,
        `    echo '{"ok":true}'; exit 0`,
        `  fi`,
        '  ( nap end-delay; : > "$D/on-call" ) > /dev/null 2>&1 &',
        `  echo '{"ok":true}'; exit 0`,
        "fi",
        `if [ "$3" = keys ]; then if [ ! -e "$D/on-call" ] || [ -e "$D/no-keypad" ]; then echo '{"ok":false,"trusted":true,"error":"keypad_not_found","pressed":""}'; exit 4; fi`,
        `  log "keys $5"; if [ -e "$D/unsure-keypad" ]; then echo '{"ok":false,"trusted":true,"error":"keypad_went_away","pressed":""}'; exit 4; fi; echo "{\\"ok\\":true,\\"pressed\\":\\"$5\\"}"; exit 0; fi`,
        'if [ ! -e "$D/on-call" ]; then echo "$NONE"; exit 4; fi',
        `if [ -e "$D/end-fails" ]; then log "end failed"; echo '{"ok":false,"error":"ax_press_failed"}'; exit 5; fi`,
        '/bin/rm "$D/on-call"; log "end pressed"',
        `echo '{"ok":true}'`,
      ]);
      for (const [file, arg] of [["bluebox-audio-route", "--json"], ["bluebox-phone-ui", "doctor"]] as const) {
        execFileSync(path.join(dir, "bin", file), [arg], { timeout: 60_000 });
      }
      fs.rmSync(path.join(dir, "arming"));
      const saved = { PATH: process.env.PATH, BLUEBOX_VOICE_PYTHON: process.env.BLUEBOX_VOICE_PYTHON };
      Object.assign(process.env, { PATH: fakePath, BLUEBOX_VOICE_PYTHON: path.join(fakePath, "python") });
      const events = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : []);
      const exists = (file: string) => fs.existsSync(path.join(dir, file));
      try {
        await fn({
          dir,
          cloud,
          events,
          steps: () => events().filter((event) => event !== "speaking"),
          onCall: () => exists("on-call"),
          arming: () => exists("arming"),
          set: (setting, value) => {
            if (value === undefined) fs.rmSync(path.join(dir, setting), { force: true });
            else fs.writeFileSync(path.join(dir, setting), value);
          },
          microphone: () => (exists("mic-now") ? fs.readFileSync(path.join(dir, "mic-now"), "utf8") : "Room Mic"),
          bannerShown: () => exists("banner-shown"),
          personPressesCall: (endAfterMs) => {
            fs.rmSync(path.join(dir, "banner-shown"));
            void pause(endAfterMs).then(() => {
              if (fs.existsSync(dir)) fs.writeFileSync(path.join(dir, "on-call"), "");
            });
          },
          hangUpFarSide: () => fs.rmSync(path.join(dir, "on-call"), { force: true }),
          startCall: (ask, ...extra) =>
            cli(
              ["call", "live", "--to", NUMBER, "--mode", "MacContinuity", "--data-dir", dir, ...extra],
              ask,
            ),
          live: async (limitMs = 8000) => {
            await until(() => events().includes(`dial tel:${NUMBER}`) && events().includes("speaking"), limitMs);
            expect(events()).toContain(`dial tel:${NUMBER}`);
          },
          greet: async () => {
            fs.writeFileSync(path.join(dir, "caller-says"), "Hello");
            await until(() => exists("said"), 20_000);
            expect(exists("said")).toBe(true);
            await pause(900);
          },
        });
      } finally {
        for (const [name, value] of Object.entries(saved)) {
          if (value === undefined) Reflect.deleteProperty(process.env, name);
          else process.env[name] = value;
        }
      }
    }),
  );
}
