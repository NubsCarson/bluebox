// spec/call/talk.md, "Story: Talk in a call like somebody who listens"
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Duration, Effect } from "effect";

const [dir = "", ...args] = process.argv.slice(2);
const pause = (ms: number) => Effect.runPromise(Effect.sleep(Duration.millis(ms)));
const place = (name: string) => path.join(dir, name);
const has = (name: string) => fs.existsSync(place(name));
const tell = (event: Readonly<Record<string, unknown>>) => process.stdout.write(`${JSON.stringify(event)}\n`);

interface Order {
  readonly type: string;
  readonly id?: string;
  readonly text?: string;
  readonly onlyIfQuiet?: boolean;
  readonly waitForQuiet?: boolean;
  readonly intoTheSilence?: boolean;
}
interface Speech {
  readonly order: Order;
  hasSound: boolean;
  isWhole: boolean;
  isDropped: boolean;
  hasBegun: boolean;
  isHushed: boolean;
}

const speeches: Speech[] = [];
const fillers: Speech[] = [];
const isHosted = args.includes("--bridge");

async function until(ready: () => boolean): Promise<void> {
  while (!ready()) await pause(5);
}

async function playToTheEnd(speech: Speech): Promise<void> {
  speech.hasBegun = true;
  fs.appendFileSync(place("said"), `${JSON.stringify(speech.order)}\n`);
  if (isHosted) tell({ type: "sounding", id: speech.order.id, text: speech.order.text });
  await until(() => speech.isWhole || speech.isHushed);
  const seconds = 0.3 + (has("slow-voice") ? Number(fs.readFileSync(place("slow-voice"), "utf8")) : 0);
  for (let played = 0; played < seconds * 1000 && !speech.isHushed; played += 10) await pause(10);
}

async function isTalkedOver(speech: Speech): Promise<boolean> {
  const { onlyIfQuiet = false, waitForQuiet = false } = speech.order;
  if (!has("talking") || (!waitForQuiet && !onlyIfQuiet)) return false;
  if (!waitForQuiet) return true;
  await until(() => !has("talking") || speech.isDropped);
  await pause(120);
  return true;
}

async function fillTheSilenceUntil(ready: () => boolean): Promise<void> {
  while (!ready()) {
    const filler = fillers.find((one) => one.hasSound && one.isWhole);
    if (filler !== undefined) {
      fillers.splice(fillers.indexOf(filler), 1);
      const { id, text } = filler.order;
      if (await isTalkedOver(filler)) tell({ type: "unsaid", id, text });
      else {
        await playToTheEnd(filler);
        tell({ type: "spoke", id, text });
      }
    }
    await pause(5);
  }
}

function forgetFillers(): void {
  for (const { order } of fillers.splice(0)) tell({ type: "unsaid", id: order.id, text: order.text });
}

async function speakInOrder(): Promise<void> {
  for (let at = 0; ; at += 1) {
    await fillTheSilenceUntil(() => speeches.length > at);
    const speech = speeches[at];
    if (speech === undefined) continue;
    const { id, text } = speech.order;
    await fillTheSilenceUntil(() => speech.hasSound || speech.isWhole || speech.isDropped);
    if (speech.isDropped || (await isTalkedOver(speech))) {
      speech.hasBegun = true;
      tell({ type: "unsaid", id, text });
    } else if (!speech.hasSound) {
      speech.hasBegun = true;
      tell({ type: "error", stage: "speak", id, text, detail: "No sound came for this sentence" });
    } else {
      await playToTheEnd(speech);
      if (speech.isHushed) fs.appendFileSync(place("cut-off"), `${id}\n`);
      tell(isHosted ? { type: speech.isHushed ? "unsaid" : "spoke", id, text } : { type: "spoke", text: "" });
    }
    forgetFillers();
  }
}

function takeOrder(order: Order): void {
  if (order.type === "speak") {
    (order.intoTheSilence === true ? fillers : speeches).push({ order, hasSound: !isHosted, isWhole: !isHosted, isDropped: false, hasBegun: false, isHushed: false });
    return;
  }
  if (order.type === "hush") {
    for (const one of [...speeches, ...fillers]) Object.assign(one, one.hasBegun ? { isHushed: true } : { isDropped: true });
    return;
  }
  const speech = [...speeches, ...fillers].find((one) => one.order.id === order.id);
  if (speech === undefined) return;
  if (order.type === "sound") speech.hasSound = true;
  else if (order.type === "said") speech.isWhole = true;
  else if (order.type === "drop") speech.isDropped ||= !speech.hasBegun;
}

const RATE = 48_000;
const PIECE = RATE / 20;
let ringAt = 0;

function passOnTheLine(): void {
  if (has("silent-line")) {
    const sound = Buffer.from(Float32Array.from({ length: PIECE }, (_, i) => ((i * 7) % 13) / 100_000).buffer);
    tell({ type: "line", rate: RATE, sound: sound.toString("base64") });
  }
  if (!has("ring-tone")) return;
  const ring = Float32Array.from({ length: PIECE }, (_, i) => {
    const at = (ringAt + i) / RATE;
    return at % 2.6 < 1 ? 0.1 * (Math.sin(2 * Math.PI * 440 * at) + Math.sin(2 * Math.PI * 480 * at)) : 0;
  });
  ringAt += PIECE;
  tell({ type: "line", rate: RATE, sound: Buffer.from(ring.buffer).toString("base64") });
}

function passOnWhatTheySaid(): void {
  if (!has("caller-says")) return;
  const words = fs.readFileSync(place("caller-says"));
  tell(isHosted ? { type: "utterance", audioMs: 900, quietMs: 390, wav: words.toString("base64") } : { type: "heard", audioMs: 900, text: words.toString("utf8") });
  fs.rmSync(place("caller-says"));
}

const CALLER_RATE = 8_000;
const BYTES_IN_50_MS = (CALLER_RATE / 20) * Float32Array.BYTES_PER_ELEMENT;

async function passOnTheSoundOfTheirWords(): Promise<void> {
  if (!has("caller-sound")) return;
  const sound = fs.readFileSync(place("caller-sound"));
  for (let at = 0; at < sound.length; at += BYTES_IN_50_MS) {
    tell({ type: "line", rate: CALLER_RATE, sound: sound.subarray(at, at + BYTES_IN_50_MS).toString("base64") });
    await pause(50);
  }
  fs.rmSync(place("caller-sound"), { force: true });
}

process.on("SIGTERM", () => undefined);
fs.writeFileSync(place("bridge-args"), `${args.join(" ")}\n`);
fs.writeFileSync(place("bridge-env"), Object.entries(process.env).map(([name, value = ""]) => `${name}=${value}\n`).join(""));
if (has("bridge-delay")) await pause(Number(fs.readFileSync(place("bridge-delay"), "utf8")) * 1000);
createInterface({ input: process.stdin }).on("line", (line) => takeOrder(JSON.parse(line) as Order));
void speakInOrder();
tell({ type: "ready" });
await pause(500);
while (fs.existsSync(dir)) {
  passOnWhatTheySaid();
  await passOnTheSoundOfTheirWords();
  passOnTheLine();
  if (fs.existsSync(dir)) fs.appendFileSync(place("events.log"), "speaking\n");
  await pause(50);
}
process.exit(0);
