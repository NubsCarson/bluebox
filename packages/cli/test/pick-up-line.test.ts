// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { expect, test } from "vitest";
import type { HostedCall } from "../src/hosted-call.ts";
import { HostedTrouble } from "../src/hosted.ts";
import type { LiveNews } from "../src/live-ears.ts";
import { talkWithACaller, type LineOfACaller } from "../src/pick-up/talk.ts";
import { pause } from "./harness.ts";

const SOUND_RATE = 24_000;
const OPENING = "Hi, this is Dave's phone. What can I do for you?";
const TIME = 60_000;
const TAPE = "Your car warranty is about to expire. Press one to speak to an agent. Press two to be removed.";

interface Order {
  readonly type: string;
  readonly id?: string;
  readonly text?: string;
  readonly pcm?: string;
}

function pretendLine(brain: (heard: string) => string) {
  const said: string[] = [];
  const turns: string[] = [];
  const troubles: string[] = [];
  const pieces: string[] = [];
  let listened = 0;
  let news: LiveNews | undefined;
  let hungUpAt: number | undefined;
  let playing: { readonly id: string; readonly text: string; isWhole: boolean; ms: number }[] = [];

  const hosted: Pick<HostedCall, "say" | "hear" | "hearLive" | "think"> = {
    say: async (text, onSound) => {
      await pause(10);
      onSound(new Uint8Array(Math.round(text.length * 0.012 * SOUND_RATE) * 2).fill(30));
    },
    hear: () => Promise.resolve(pieces.shift() ?? ""),
    hearLive: (_, tell) => {
      listened += 1;
      news = tell;
      return { hear: () => undefined, rest: () => undefined, close: () => undefined };
    },
    think: async (messages, _, onText) => {
      await pause(20);
      onText(brain(messages.at(-1)?.content ?? ""));
    },
  };
  const take = (event: LineOfACaller) => talk.take(event);
  const talk = talkWithACaller({
    hosted,
    owner: { name: "Dave", mayTell: [] },
    caller: { showsANumber: true, name: "" },
    send: (message) => {
      const { type, id = "", text = "", pcm = "" } = message as unknown as Order;
      const speech = playing.find((one) => one.id === id);
      if (type === "speak") playing.push({ id, text, isWhole: false, ms: 0 });
      if (type === "sound" && speech !== undefined) speech.ms += (Buffer.from(pcm, "base64").length / 2 / SOUND_RATE) * 1000;
      if (type === "said" && speech !== undefined) speech.isWhole = true;
      if (type === "hush") {
        const gone = playing;
        playing = [];
        void pause(5).then(() => gone.forEach(({ id: one }) => take({ type: "unsaid", id: one })));
      }
    },
    isOver: () => hungUpAt !== undefined,
    hangUp: () => {
      hungUpAt ??= performance.now();
    },
    wrote: ({ who, text }) => turns.push(`${who}: ${text}`),
    progress: () => undefined,
    onTrouble: (cause, endsTheCall) => troubles.push(`${String(endsTheCall)} ${String(cause)}`),
  });
  const play = async () => {
    while (hungUpAt === undefined) {
      const [speech] = playing;
      if (speech === undefined || speech.ms === 0) {
        await pause(5);
        continue;
      }
      said.push(speech.text);
      take({ type: "sounding", id: speech.id });
      const until = performance.now() + speech.ms;
      while (playing[0] === speech && (performance.now() < until || !speech.isWhole)) await pause(5);
      if (playing[0] !== speech) continue;
      playing = playing.slice(1);
      take({ type: "spoke", id: speech.id });
    }
  };
  void play();
  const until = async (ready: () => boolean, mostMs: number) => {
    for (const end = performance.now() + mostMs; !ready() && performance.now() < end; ) await pause(20);
    return ready();
  };
  return {
    talk,
    said,
    turns,
    troubles,
    pieces,
    take,
    until,
    listened: () => listened,
    isHungUp: () => hungUpAt !== undefined,
    says: (words: string) => {
      news?.onBegan();
      news?.onSaid(words);
    },
    earsGo: (cause = new HostedTrouble("NO_ANSWER", "gone")) => news?.onGone(cause, new Int16Array(0)),
    open: async () => {
      talk.open();
      await until(() => talk.isOpen(), 5_000);
    },
  };
}

test('what they said before the opening is answered after it, and a goodbye hangs up (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  const line = pretendLine((heard) => (heard.includes("ready") ? "I'll tell Dave that the car is ready. Thank you, goodbye. [END_CALL]" : "What can I pass on?"));
  line.says("Is this Dave?");
  await line.open();
  await line.until(() => line.said.length >= 3, 5_000);
  expect(line.said).toEqual([OPENING, "No, Dave can't come to the phone right now.", "What can I pass on?"]);
  await pause(400);
  line.says("Tell him the car is ready.");
  expect(await line.until(line.isHungUp, 10_000)).toBe(true);
  expect(line.turns).toEqual([
    "Caller: Is this Dave?",
    `Bluebox: ${OPENING}`,
    "Bluebox: No, Dave can't come to the phone right now. What can I pass on?",
    "Caller: Tell him the car is ready.",
    "Bluebox: I'll tell Dave that the car is ready. Thank you, goodbye.",
  ]);
}, TIME);

test('a seller hears one friendly no, and then Bluebox hangs up, whatever they say into it (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  const line = pretendLine(() => "[SALES]");
  await line.open();
  line.says("We have free solar panels for you, do you own your home?");
  await line.until(() => line.said.length >= 2, 5_000);
  expect(await line.until(line.isHungUp, 10_000)).toBe(true);
  expect(line.said).toEqual([OPENING, "No, thank you, we're not interested.", "Have a good day. Goodbye."]);
  expect(line.talk.seems()).toBe("Sells");
}, TIME);

test('a recorded voice is written down and gets no answer, a person behind it does, and an empty line is hung up (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  const line = pretendLine(() => "What is it about?");
  await line.open();
  line.says(TAPE);
  await pause(1_500);
  expect(line.said).toEqual([OPENING]);
  expect(line.turns.at(-1)).toBe(`Caller: ${TAPE}`);
  expect(line.talk.seems()).toBe("IsARecording");
  line.says("Hello, this is Kevin, how are you today?");
  await line.until(() => line.said.length >= 2, 5_000);
  expect(line.said).toEqual([OPENING, "What is it about?"]);
  line.says(TAPE);
  expect(await line.until(line.isHungUp, 30_000)).toBe(true);
  expect(line.said).toEqual([OPENING, "What is it about?"]);
}, TIME);

test('when the live ears go, Bluebox hears in pieces and opens them again, and without money it says sorry and hangs up (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  const line = pretendLine(() => "What can I pass on?");
  await line.open();
  line.earsGo();
  line.pieces.push("It's Sam.");
  line.take({ type: "utterance", id: "1", audioMs: 900, quietMs: 400, wav: "UklGRg==" });
  await line.until(() => line.said.length >= 2, 5_000);
  expect(line.said).toEqual([OPENING, "What can I pass on?"]);
  expect(await line.until(() => line.listened() === 2, 8_000)).toBe(true);
  line.earsGo(new HostedTrouble("NO_MONEY", "no money left"));
  expect(await line.until(line.isHungUp, 10_000)).toBe(true);
  expect(line.said.at(-1)).toBe("I am sorry, I have to hang up now. Goodbye.");
  expect(line.troubles.at(-1)).toContain("true");
}, TIME);

test('when the person takes over, Bluebox stops in the middle of its word (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  const line = pretendLine(() => "This is a long answer that goes on for quite a while, so that there is something to stop.");
  await line.open();
  line.says("It's Sam.");
  await line.until(() => line.said.length >= 2, 5_000);
  line.talk.fallSilent();
  line.says("Are you there?");
  await pause(1_500);
  expect(line.said).toHaveLength(2);
  expect(line.isHungUp()).toBe(false);
}, TIME);
