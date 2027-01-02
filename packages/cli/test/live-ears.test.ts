// spec/cloud/ears.md, "Story: Be heard right and at once / A line that breaks comes back, and no word is lost"
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, test } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import type { HostedTrouble } from "../src/hosted.ts";
import { openLiveEars, type LiveEars } from "../src/live-ears.ts";
import { pause } from "./harness.ts";

const RATE = 8_000;
const PIECE = 640;
const PIECES_A_SECOND = RATE / PIECE;
const PATIENT = { timeout: 5_000, interval: 10 } as const;

let service: WebSocketServer;
let line: WebSocket | undefined;
let news: string[] = [];
let handedBack: Int16Array | undefined;
let ears: LiveEars;

beforeEach(async () => {
  [line, news, handedBack] = [undefined, [], undefined];
  service = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  service.on("connection", (opened) => {
    line = opened;
  });
  await new Promise((resolve) => {
    service.once("listening", () => resolve(undefined));
  });
  ears = openLiveEars(
    { address: `http://127.0.0.1:${String((service.address() as AddressInfo).port)}`, key: "bbx_key_test" },
    { rate: RATE, names: [] },
    {
      onBegan: () => news.push("began"),
      onDraft: (words) => news.push(`draft: ${words}`),
      onDraftOff: () => news.push("draft off"),
      onSaid: (words) => news.push(`said: ${words}`),
      onNothing: () => news.push("nothing"),
      onTimeIsUp: () => news.push("time is up"),
      onGone: ({ code }: HostedTrouble, notSaidYet) => {
        news.push(`gone: ${code}`);
        handedBack = notSaidYet;
      },
    },
  );
  await expect.poll(() => line, PATIENT).toBeDefined();
});

afterEach(() => {
  ears.close();
  service.close();
});

const say = (...pieces: readonly number[]) => pieces.forEach((value) => ears.hear(new Int16Array(PIECE).fill(value)));
const pieces = (count: number, from = 1) => Array.from({ length: count }, (_, at) => from + at);

async function tell(type: string, text?: string): Promise<void> {
  const before = news.length;
  line?.send(JSON.stringify({ type, text }));
  await expect.poll(() => news.length, PATIENT).toBe(before + 1);
}

const returned = () => Array.from({ length: (handedBack?.length ?? 0) / PIECE }, (_, at) => handedBack?.[at * PIECE]);

const HELLO = pieces(10, 4_001);
const PAUSE = Array.from({ length: 5 }, () => 0);
const spokenAgain = () => returned().filter((value) => value !== 0);

test("hands back the open sentence when the ears are gone, and nothing that was already said", async () => {
  say(...HELLO.slice(0, 4));
  await tell("began");
  say(...HELLO.slice(4), ...PAUSE);
  await tell("said", "Hello.");
  say(...pieces(4, 5_001));
  await tell("began");
  await tell("draft", "We");
  say(5_005);
  await tell("draft_off");
  say(5_006);
  await tell("gone");
  expect(news.at(-1)).toBe("gone: NO_ANSWER");
  expect(spokenAgain()).toEqual(pieces(6, 5_001));
});

test("keeps what was spoken between the hint and the end of a turn, because it is the next sentence", async () => {
  say(...HELLO.slice(0, 4));
  await tell("began");
  say(...HELLO.slice(4), ...PAUSE);
  await tell("draft", "Seven thirty.");
  say(...pieces(2, 5_001));
  await tell("said", "Seven thirty.");
  say(5_003);
  line?.send(JSON.stringify({ type: "refused", error: "NO_MONEY", message: "There is not enough money left. Add money, then try again." }));
  await expect.poll(() => news.at(-1), PATIENT).toBe("gone: NO_MONEY");
  expect(spokenAgain()).toEqual(pieces(3, 5_001));
});

test("says nothing twice after a rest: what came before it belongs to the old sentence, what comes after it to the next one", async () => {
  say(...HELLO.slice(0, 4));
  await tell("began");
  say(...HELLO.slice(4));
  ears.rest();
  say(...pieces(3, 5_001));
  await tell("said", "One moment.");
  await tell("gone");
  expect(spokenAgain()).toEqual(pieces(3, 5_001));
});

test("keeps the last eight seconds between turns, and fifteen of an open one", async () => {
  say(...pieces(10 * PIECES_A_SECOND));
  await tell("began");
  say(...pieces(4 * PIECES_A_SECOND, 1_000));
  line?.terminate();
  await expect.poll(() => news.at(-1), PATIENT).toBe("gone: NO_ANSWER");
  expect(returned()).toHaveLength(12 * PIECES_A_SECOND);
  expect([returned()[0], returned().at(-1)]).toEqual([2 * PIECES_A_SECOND + 1, 999 + 4 * PIECES_A_SECOND]);
});

// spec/call/hold.md, "Story: Wait on hold and get through a menu / Every new person hears first for whom Bluebox calls, and it is not repeated while they talk"
test("knows how long the ears have not answered, and that they are on time again with the first sign of them", async () => {
  say(1);
  await expect.poll(() => ears.lateMs?.(), PATIENT).toBe(0);
  line?.pause();
  await pause(1100);
  say(2);
  await pause(700);
  expect(ears.lateMs?.()).toBeGreaterThanOrEqual(600);
  line?.resume();
  await expect.poll(() => ears.lateMs?.(), PATIENT).toBe(0);
});

// spec/cloud/free.md, "Story: Try one real call before I pay / The three minutes begin with their first word, and the service counts them"
test("says when the free minutes are over, and goes on listening for the goodbye", async () => {
  await tell("time");
  await tell("began");
  await tell("said", "Thank you, bye.");
  expect(news).toEqual(["time is up", "began", "said: Thank you, bye."]);
});
