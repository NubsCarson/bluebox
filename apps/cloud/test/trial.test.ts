// spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up"
import { CLOUD_VOICE_CONSENT, Plans, type DemoAnswerView, type DemoView } from "@bluebox/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { tidyDemos } from "../src/voices/trial.vibe";
import { run } from "./cloud.ts";
import { brainVars, startCerebras, type FakeCerebras } from "./fake-cerebras.ts";
import { startSpeech, voiceVars, type FakeSpeech } from "./fake-speech.ts";
import { startOpenCloud, type OpenCloud } from "./home.ts";
import { recording } from "./voice.ts";

let cloud: OpenCloud;
let speech: FakeSpeech;
let brain: FakeCerebras;

beforeAll(async () => {
  [speech, brain] = await Promise.all([startSpeech(), startCerebras()]);
  cloud = await startOpenCloud({ ...voiceVars(speech), ...brainVars(brain) });
  await cloud.env.DB.prepare("UPDATE desk SET stopped = 0, speaking_open = 1").run();
}, 60_000);

afterAll(async () => {
  await cloud.close();
  await Promise.all([speech.close(), brain.close()]);
});

const now = () => Math.floor(Date.now() / 1000);

async function send(path: string, address: string, headers: Readonly<Record<string, string>> = { origin: cloud.address, "x-bluebox": "1" }) {
  const form = new FormData();
  form.set("file", new Blob([recording(2)]), "me.wav");
  const response = await fetch(`${cloud.address}${path}`, { method: "POST", headers: { ...headers, "cf-connecting-ip": address }, body: form });
  return { status: response.status, body: (await response.json()) as Partial<DemoView & DemoAnswerView> & { readonly error?: string } };
}

const riff = (sound: string | undefined) => Buffer.from(sound ?? "", "base64").subarray(0, 4).toString("latin1");
const held = async () => (await cloud.env.DB.prepare("SELECT COUNT(*) AS held FROM voice_demos").first<{ readonly held: number }>())?.held;

describe("A visitor's trial copy", () => {
  // spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up / A visitor's copy needs a recorded yes, and there are only so many a day"
  test("needs our own page and a recorded yes, speaks first, and stops at three a day for one visitor", async () => {
    speech.hear("Hello, this is my voice.");
    expect((await send("/api/cloud/demo", "198.51.100.1", {})).status).toBe(403);
    expect((await send("/api/cloud/demo", "198.51.100.1")).body.error).toBe("NO_CONSENT");
    expect(speech.voices.size).toBe(0);

    speech.hear(`${CLOUD_VOICE_CONSENT} And I keep talking.`);
    const made = await send("/api/cloud/demo", "198.51.100.1");
    expect([made.status, made.body.secondsLeft, made.body.said, riff(made.body.sound)]).toEqual([200, Plans.demoSeconds, "Hey, what's up? Does this sound alright?", "RIFF"]);
    expect(speech.voices.size).toBe(1);

    for (let more = 1; more < Plans.demosPerVisitorEachDay; more += 1) expect((await send("/api/cloud/demo", "198.51.100.1")).status).toBe(200);
    expect((await send("/api/cloud/demo", "198.51.100.1")).body.error).toBe("TOO_OFTEN");
    expect((await send("/api/cloud/demo", "198.51.100.2")).status).toBe(200);
    expect(speech.voices.size).toBe(Plans.demosPerVisitorEachDay + 1);

    await cloud.env.DB.prepare("UPDATE desk SET speaking_open = 0").run();
    expect((await send("/api/cloud/demo", "198.51.100.3")).body.error).toBe("NOT_OPEN");
    await cloud.env.DB.prepare("UPDATE desk SET speaking_open = 1").run();
  });

  // spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up / A trial copy talks for two minutes, and is then deleted"
  test("answers in the visitor's voice, remembers the talk, and is deleted when its two minutes are over", async () => {
    speech.hear(CLOUD_VOICE_CONSENT);
    const made = await send("/api/cloud/demo", "198.51.100.9");
    const id = made.body.id ?? "";
    const before = speech.voices.size;

    brain.say(() => "You do. This is a copy of your voice.");
    speech.hear("Do I really sound like this?");
    const first = await send(`/api/cloud/demo/${id}/say`, "198.51.100.9");
    expect(first.body).toMatchObject({ heard: "Do I really sound like this?", said: "You do. This is a copy of your voice." });
    expect(riff(first.body.sound)).toBe("RIFF");
    expect(first.body.secondsLeft).toBeGreaterThan(Plans.demoSeconds - 30);

    speech.hear("Say it again.");
    await send(`/api/cloud/demo/${id}/say`, "198.51.100.9");
    const talk = brain.asked.at(-1)?.messages?.map(({ role, content }) => (role === "system" ? "rules" : content));
    expect(talk).toEqual(["rules", "Do I really sound like this?", "You do. This is a copy of your voice.", "Say it again."]);
    expect((await send("/api/cloud/demo/demo_unknown/say", "198.51.100.9")).body.error).toBe("DEMO_OVER");

    await cloud.env.DB.prepare("UPDATE voice_demos SET made_at = made_at - ? WHERE id = ?").bind(Plans.demoSeconds, id).run();
    const late = await send(`/api/cloud/demo/${id}/say`, "198.51.100.9");
    expect([late.status, late.body.error]).toEqual([410, "DEMO_OVER"]);
    expect(speech.voices.size).toBe(before - 1);

    await cloud.env.DB.prepare("UPDATE voice_demos SET made_at = made_at - ?").bind(Plans.demoSeconds).run();
    await run(tidyDemos(cloud.env, now()));
    expect([await held(), speech.voices.size]).toEqual([0, 0]);
  });
});
