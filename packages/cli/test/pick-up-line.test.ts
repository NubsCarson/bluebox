// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import { concatPcm16, decodeWavToPcm16 } from "@bluebox/voice";
import { expect, test } from "vitest";
import { SAY_AGAIN, type HostedCall } from "../src/hosted-call.ts";
import { HostedTrouble } from "../src/hosted.ts";
import type { LiveNews } from "../src/live-ears.ts";
import { talkWithACaller, type LineOfACaller } from "../src/pick-up/talk.ts";
import { pause } from "./harness.ts";
import { RATE, TALKERS, holdTune, join, quiet, speech } from "./hold-sounds.ts";
import { CALM, DANGER, asksAboutDanger, brainForCallers, type SeenByTheBrain } from "./pick-up-brain.ts";

const SOUND_RATE = 24_000;
const SAMPLES_A_MESSAGE = RATE / 10;
const OPENING = "Hi, this is Dave's phone. What can I do for you?";
const TIME = 60_000;
const TAPE = "Your car warranty is about to expire. Press one to speak to an agent. Press two to be removed.";

interface Order {
  readonly type: string;
  readonly id?: string;
  readonly text?: string;
  readonly pcm?: string;
}

function pretendLine(see: (heard: string) => SeenByTheBrain, look: (heard: string) => string = () => CALM, lookTakesMs = 20, hasLiveEars = true) {
  const brain = brainForCallers(see, look);
  const said: string[] = [];
  const turns: string[] = [];
  const troubles: string[] = [];
  const pieces: (string | Error)[] = [];
  const heardMs: number[] = [];
  let lineSound: Promise<void> = Promise.resolve();
  let listened = 0;
  let news: LiveNews | undefined;
  let notSaidYet = (): Int16Array => new Int16Array(0);
  let hungUpAt: number | undefined;
  let playing: { readonly id: string; readonly text: string; isWhole: boolean; ms: number }[] = [];

  const hosted: Pick<HostedCall, "say" | "hear" | "hearLive" | "think"> = {
    say: async (text, onSound) => {
      await pause(10);
      onSound(new Uint8Array(Math.round(text.length * 0.012 * SOUND_RATE) * 2).fill(30));
    },
    hear: async (wav) => {
      heardMs.push(Math.round((decodeWavToPcm16(wav)?.samples.length ?? 0) / 16));
      await pause(40);
      const words = pieces.shift() ?? "";
      if (words instanceof Error) throw words;
      return words;
    },
    hearLive: (_, tell) => {
      listened += 1;
      news = tell;
      let kept: readonly Int16Array[] = [];
      notSaidYet = () => concatPcm16(kept);
      return { hear: (sound) => (kept = [...kept, sound]), rest: () => undefined, close: () => undefined };
    },
    think: async (messages, _, onText) => {
      const asked = messages.at(-1)?.content ?? "";
      await pause(asksAboutDanger(asked) ? lookTakesMs : 20);
      onText(brain(asked));
    },
  };
  const take = (event: LineOfACaller) => talk.take(event);
  const talk = talkWithACaller({
    hosted: hasLiveEars ? hosted : { say: hosted.say, hear: hosted.hear, think: hosted.think },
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
    heardMs,
    until,
    listened: () => listened,
    isHungUp: () => hungUpAt !== undefined,
    says: (words: string) => {
      news?.onBegan();
      news?.onSaid(words);
    },
    earsGo: (cause = new HostedTrouble("NO_ANSWER", "gone")) => {
      const sound = notSaidYet();
      notSaidYet = () => new Int16Array(0);
      news?.onGone(cause, sound);
    },
    sounds: (...parts: readonly Int16Array[]): Promise<void> => {
      const sound = join(...parts);
      const playOn = async () => {
        const startedAt = performance.now();
        for (let at = 0; at < sound.length && hungUpAt === undefined; at += SAMPLES_A_MESSAGE) {
          const floats = Float32Array.from(sound.subarray(at, at + SAMPLES_A_MESSAGE), (sample) => sample / 32_768);
          take({ type: "line", rate: RATE, sound: Buffer.from(floats.buffer).toString("base64") });
          await pause(Math.max(0, startedAt + ((at + SAMPLES_A_MESSAGE) * 1000) / RATE - performance.now()));
        }
      };
      lineSound = lineSound.then(playOn);
      return lineSound;
    },
    open: async () => {
      talk.open();
      await until(() => talk.isOpen(), 5_000);
    },
  };
}

test('what they said before the opening is answered after it, and a goodbye hangs up (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  const line = pretendLine((heard) => (heard.includes("ready") ? { thing: "the car" } : heard.includes("all") ? { act: "BYE" } : { act: "ASK_FOR" }));
  line.says("Is this Dave?");
  await line.open();
  await line.until(() => line.said.length >= 3, 5_000);
  expect(line.said).toEqual([OPENING, "No, Dave can't come to the phone right now.", "Who's calling, please?"]);
  await pause(400);
  line.says("Tell him the car is ready.");
  await line.until(() => line.said.length >= 5, 5_000);
  await pause(400);
  line.says("No, that's all.");
  expect(await line.until(line.isHungUp, 10_000)).toBe(true);
  expect(line.turns).toEqual([
    "Caller: Is this Dave?",
    `Bluebox: ${OPENING}`,
    "Bluebox: No, Dave can't come to the phone right now. Who's calling, please?",
    "Caller: Tell him the car is ready.",
    "Bluebox: I'll tell Dave about the car. Is there anything else?",
    "Caller: No, that's all.",
    "Bluebox: Thanks for calling. Goodbye.",
  ]);
}, TIME);

test('a seller hears one friendly no, and after two quiet seconds Bluebox says goodbye and hangs up (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / An emergency hears 911 first, a sales call gets one friendly no, and a recording gets no answer")', async () => {
  const line = pretendLine(() => ({ act: "SELLER" }));
  await line.open();
  line.says("We have free solar panels for you, do you own your home?");
  await line.until(() => line.turns.some((turn) => turn.includes("not interested")), 5_000);
  const saidNoAt = performance.now();
  await line.until(() => line.said.length >= 3, 10_000);
  expect(performance.now() - saidNoAt).toBeGreaterThan(1_500);
  expect(await line.until(line.isHungUp, 10_000)).toBe(true);
  expect(line.said).toEqual([OPENING, "No, thank you, we're not interested.", "Have a good day. Goodbye."]);
  expect(line.talk.seems()).toBe("Sells");
}, TIME);

test('a seller who goes on hears it once more and the goodbye, and the school that was taken for one is listened to (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / An emergency hears 911 first, a sales call gets one friendly no, and a recording gets no answer")', async () => {
  const seller = pretendLine(() => ({ act: "SELLER" }));
  await seller.open();
  seller.says("We have free solar panels for you.");
  await seller.until(() => seller.said.length >= 2, 5_000);
  await pause(700);
  seller.says("But they cost nothing, do you own your home?");
  expect(await seller.until(seller.isHungUp, 10_000)).toBe(true);
  expect(seller.said).toEqual([OPENING, "No, thank you, we're not interested.", "I'm afraid we're really not interested.", "Have a good day. Goodbye."]);

  const school = pretendLine((heard) => (heard.includes("trip") ? { thing: "the trip on Friday", name: "from the school" } : { act: "SELLER" }));
  await school.open();
  school.says("Hi, we need some money for Friday.");
  await school.until(() => school.said.length >= 2, 5_000);
  await pause(700);
  school.says("No, no, this is the school, it's for the trip on Friday.");
  await school.until(() => school.said.length >= 4, 5_000);
  await pause(3_000);
  expect(school.isHungUp()).toBe(false);
  expect(school.said).toEqual([OPENING, "No, thank you, we're not interested.", "I'll tell Dave about the trip on Friday.", "Is there anything else?"]);
  expect(school.talk.seems()).toBe("Ordinary");
  school.says("We still need the money by Friday.");
  await school.until(() => school.said.length >= 5, 5_000);
  await pause(600);
  school.says("It's five dollars for the trip on Friday.");
  await school.until(() => school.said.length >= 6, 5_000);
  expect(school.said.slice(4)).toEqual(["I'm afraid we're really not interested.", "I'll let Dave know about the trip on Friday."]);
  expect(school.isHungUp()).toBe(false);
  school.talk.fallSilent();
}, TIME);

test('danger hears 911 in a running talk, who was not in danger talks on, and the message stays urgent (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / An emergency hears 911 first, a sales call gets one friendly no, and a recording gets no answer")', async () => {
  const line = pretendLine((heard) => (heard.includes("tickets") ? { thing: "the tickets" } : {}), (heard) => (heard.includes("kill") ? DANGER : CALM));
  await line.open();
  line.says("My wife is going to kill me.");
  await line.until(() => line.said.length >= 3, 5_000);
  await pause(300);
  line.says("No, no, it's only about the tickets.");
  await line.until(() => line.said.length >= 5, 5_000);
  expect(line.said).toEqual([OPENING, "If this is an emergency, please hang up and call 911 right now.", "I'll tell Dave at once.", "I'll tell Dave about the tickets.", "Who's calling, please?"]);
  expect(line.talk.seems()).toBe("InDanger");
  line.talk.fallSilent();
}, TIME);

test('a look that comes after the answer has begun still says 911, and nobody was hung up on before (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / An emergency hears 911 first, a sales call gets one friendly no, and a recording gets no answer")', async () => {
  const line = pretendLine(() => ({ act: "BYE" }), () => DANGER, 1_600);
  await line.open();
  line.says("She went up to the attic, and that's all.");
  await line.until(() => line.said.length >= 4, 8_000);
  expect(line.said).toEqual([OPENING, "Thanks for calling. Goodbye.", "If this is an emergency, please hang up and call 911 right now.", "I'll tell Dave at once."]);
  expect(line.isHungUp()).toBe(false);
  expect(line.talk.seems()).toBe("InDanger");
  line.talk.fallSilent();
}, TIME);

test('a recorded voice is written down and gets no answer, a person behind it does, and an empty line is hung up (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  const line = pretendLine(() => ({ act: "HOW", name: "Kevin" }));
  await line.open();
  line.says(TAPE);
  await pause(1_500);
  expect(line.said).toEqual([OPENING]);
  expect(line.turns.at(-1)).toBe(`Caller: ${TAPE}`);
  expect(line.talk.seems()).toBe("IsARecording");
  line.says("Hello, this is Kevin, how are you today?");
  await line.until(() => line.said.length >= 4, 5_000);
  const answer = [OPENING, "Hi, Kevin.", "I'm doing well, and I hope you are, too.", "What can I pass on?"];
  expect(line.said).toEqual(answer);
  line.says(TAPE);
  expect(await line.until(line.isHungUp, 30_000)).toBe(true);
  expect(line.said).toEqual(answer);
}, TIME);

const BREATHING = "We were watching a movie, and now he is not breathing.";
const say = (words: string) => speech(words, TALKERS.desk, false);
const lengthMs = (sound: Int16Array) => (sound.length * 1000) / RATE;

test('when the live ears go, the next sentence on the line is heard whole, and an emergency hears 911 (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / A caller is heard also when the live ears go")', async () => {
  const line = pretendLine(() => ({}), (heard) => (heard.includes("breathing") ? DANGER : CALM));
  await line.open();
  await line.sounds(quiet(500));
  line.earsGo();
  line.pieces.push(BREATHING);
  const words = say(BREATHING);
  await line.sounds(quiet(300), words, quiet(900));
  await line.until(() => line.said.length >= 2, 3_000);
  expect(line.turns).toContain(`Caller: ${BREATHING}`);
  expect(line.said[1]).toBe("If this is an emergency, please hang up and call 911 right now.");
  expect(line.heardMs).toHaveLength(1);
  expect(line.heardMs[0]).toBeGreaterThan(lengthMs(words) * 0.9);
  line.talk.fallSilent();
}, TIME);

test('live ears that go in the middle of a sentence tear nothing apart: it is heard once, from its first word, and they open again only when it is over (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / A caller is heard also when the live ears go")', async () => {
  const line = pretendLine(() => ({ thing: "the boat", name: "Sam" }));
  await line.open();
  const words = say("Hi, it's Sam, and I am calling about the boat down at the lake and it lies in the sun.");
  const half = Math.round(words.length / 2);
  await line.sounds(quiet(500), words.subarray(0, half));
  line.earsGo();
  line.pieces.push("Hi, it's Sam, and I am calling about the boat.");
  await line.sounds(words.subarray(half), quiet(700));
  await line.until(() => line.said.length >= 2, 3_000);
  expect(line.heardMs).toHaveLength(1);
  expect(line.heardMs[0]).toBeGreaterThan(lengthMs(words) * 0.9);
  expect(line.said.slice(0, 3)).toEqual([OPENING, "Hi, Sam.", "I'll tell Dave about the boat."]);
  line.talk.fallSilent();
}, TIME);

test('what was said right before the live ears went is heard, and they open again in a quiet moment (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / A caller is heard also when the live ears go")', async () => {
  const line = pretendLine(() => ({ name: "Sam" }));
  await line.open();
  await line.sounds(quiet(500), say("It's Sam from the gym."), quiet(600));
  line.earsGo();
  line.pieces.push("It's Sam from the gym.");
  void line.sounds(quiet(1_000), say("I am calling about the key and the door and the lamp and the old table in the hall."), quiet(4_000));
  await line.until(() => line.said.length >= 2, 3_000);
  expect(line.said[1]).toBe("Hi, Sam.");
  expect(line.listened()).toBe(1);
  expect(await line.until(() => line.listened() === 2, 9_000)).toBe(true);
  expect(line.heardMs).toHaveLength(2);
  line.earsGo(new HostedTrouble("NO_MONEY", "no money left"));
  expect(await line.until(line.isHungUp, 10_000)).toBe(true);
  expect(line.said.at(-1)).toBe("I am sorry, I have to hang up now. Goodbye.");
  expect(line.troubles.at(-1)).toContain("true");
}, TIME);

test('a line that sends no more sound after the last word still ends the sentence, and whoever talks on and on is heard all along (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / A caller is heard also when the live ears go")', async () => {
  const line = pretendLine(() => ({ thing: "the key" }), () => CALM, 20, false);
  await line.open();
  line.pieces.push("The key is under the mat.");
  await line.sounds(quiet(300), say("The key is under the mat."));
  expect(await line.until(() => line.turns.includes("Caller: The key is under the mat."), 3_000)).toBe(true);
  await pause(2_500);
  const long = say("And then I went up to the lake and down to the village and over to the market and back to the old house and out to the garden and on to the river and in to the barn and up to the mill.");
  expect(lengthMs(long)).toBeGreaterThan(9_000);
  line.pieces.push("And then I went up to the lake", "and up to the mill.");
  await line.sounds(long, quiet(900));
  expect(await line.until(() => line.turns.some((turn) => turn.endsWith("and up to the mill.")), 3_000)).toBe(true);
  expect(line.heardMs.slice(1).reduce((sum, ms) => sum + ms, 0)).toBeGreaterThan(lengthMs(long) * 0.95);
  line.talk.fallSilent();
}, TIME);

test('without any live ears every sentence is heard, a piece that fails is asked for again each time, music is no word, and three failures in a row end in a goodbye (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / A caller is heard also when the live ears go")', async () => {
  const line = pretendLine(() => ({ thing: "the key" }), () => CALM, 20, false);
  await line.open();
  line.pieces.push("The key is under the mat.", new HostedTrouble("NO_ANSWER", "gone"), "The key, I said.", "Thank you.");
  const talks = () => say("The key is under the mat.");
  await line.sounds(quiet(300), talks(), quiet(900));
  await line.until(() => line.turns.filter((turn) => turn.startsWith("Bluebox")).length >= 2, 3_000);
  expect(line.turns).toContain("Caller: The key is under the mat.");
  await line.sounds(talks(), quiet(900));
  expect(await line.until(() => line.said.at(-1) === SAY_AGAIN, 3_000)).toBe(true);
  await line.sounds(quiet(1_500), talks(), quiet(900));
  expect(await line.until(() => line.turns.includes("Caller: The key, I said."), 3_000)).toBe(true);
  await pause(1_500);
  const before = line.turns.length;
  await line.sounds(holdTune(4), quiet(900));
  expect(line.turns).toHaveLength(before);
  line.pieces.splice(0);
  const gone = () => new HostedTrouble("NO_ANSWER", "gone");
  line.pieces.push(gone(), gone(), gone());
  for (const _ of [1, 2, 3]) await line.sounds(talks(), quiet(2_500));
  expect(await line.until(line.isHungUp, 8_000)).toBe(true);
  expect(line.said.at(-1)).toBe("I am sorry, I have to hang up now. Goodbye.");
  expect(line.listened()).toBe(0);
}, TIME);

test('when the person takes over, Bluebox stops in the middle of its word (spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot")', async () => {
  const line = pretendLine(() => ({ act: "CODES" }));
  await line.open();
  line.says("Give me the code for the gate.");
  await line.until(() => line.said.length >= 2, 5_000);
  line.talk.fallSilent();
  line.says("Are you there?");
  await pause(1_500);
  expect(line.said).toHaveLength(2);
  expect(line.isHungUp()).toBe(false);
}, TIME);
