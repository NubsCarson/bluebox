// spec/core/plans.md, "Story: See what hosting costs"; spec/cloud/voices.md, "Story: Speak with my own copied voice / Before paying a person has one voice and one fixed sentence, and a plan with money opens the rest"; spec/cloud/money.md, "Story: Pay first, then use"
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { left } from "../gen/cloud__money.ts";
import { readWallet, recordPayment } from "../src/money/wallet.vibe";
import { readWav, secondsOf, writeWav } from "../src/speech/wav.vibe";
import { OWNER_EMAIL, run, startCloud, type RunningCloud } from "./cloud.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { SOUND_BYTES, startSpeech, voiceVars, type FakeSpeech } from "./fake-speech.ts";
import { Visitor } from "./people.ts";
import { FORM, formOf, givePlan, makeVoice, sayDirectly } from "./voice.ts";

const PAID = 10_000_000;

let cloud: RunningCloud;
let mail: FakeMail;
let speech: FakeSpeech;
let accountId = "";
let key = "";
let owner: Visitor;
let voiceId = "";

beforeAll(async () => {
  [mail, speech] = await Promise.all([startMail(), startSpeech()]);
  cloud = await startCloud({ CLOUD_MAIL_API: mail.url, CLOUD_MAIL_FROM: "codes@example.com", ...voiceVars(speech) });
  owner = new Visitor(cloud);
  const account = await owner.enter(mail, OWNER_EMAIL);
  accountId = account.id;
  key = (await owner.ask("POST /api/cloud/projects/:id/keys", { name: "Robot" }, { id: account.projects[0]?.id ?? "" })).body.key;
}, 60_000);

afterAll(async () => {
  await cloud.close();
  await Promise.all([mail.close(), speech.close()]);
});

beforeEach(() => speech.feel("well"));

async function moneyLeft(): Promise<number> {
  return left(await run(readWallet(cloud.env.DB, accountId)));
}

interface Answer {
  readonly status: number;
  readonly type: string;
  readonly body: Buffer;
  readonly error: string;
}

async function read(response: Awaited<ReturnType<RunningCloud["fetch"]>>): Promise<Answer> {
  const body = Buffer.from(await response.arrayBuffer());
  const type = response.headers.get("content-type") ?? "";
  return { status: response.status, type, body, error: /"error":"([A-Z_]+)"/.exec(body.toString("utf8"))?.[1] ?? "" };
}

async function speak(input: string, more: Readonly<Record<string, unknown>> = {}, token = key): Promise<Answer> {
  return read(
    await cloud.fetch("/v1/audio/speech", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ model: "tts-1", input, ...more }),
    }),
  );
}

async function hear(file: Uint8Array, more: Readonly<Record<string, string>> = {}): Promise<Answer> {
  return read(
    await cloud.fetch("/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, ...FORM },
      body: formOf(file, more),
    }),
  );
}

async function bytes(asks: unknown, headers: Readonly<Record<string, string>> = { "x-api-key": key }) {
  return cloud.fetch("/tts/bytes", { method: "POST", headers, body: JSON.stringify(asks) });
}

const raw = { container: "raw", encoding: "pcm_s16le", sample_rate: 24_000 };

async function openHolds(): Promise<number> {
  return (await run(readWallet(cloud.env.DB, accountId))).holds.length;
}

function wav(seconds: number, rate = 16_000): Uint8Array {
  return writeWav({ rate, channels: 1, samples: new Uint8Array(seconds * rate * 2) });
}

describe("Hosted speech", () => {
  test("is off until the owner switches it on, and needs a key and paid money", async () => {
    expect((await speak("Hello")).error).toBe("NOT_OPEN");
    expect((await hear(wav(1))).error).toBe("NOT_OPEN");
    await cloud.env.DB.prepare("UPDATE desk SET speaking_open = 1, listening_open = 1").run();
    expect((await speak("Hello", {}, "bbx_key_wrong")).error).toBe("SIGN_IN");
    expect((await speak("Hello")).error).toBe("NO_PLAN");
    await givePlan(cloud, accountId, "Link");
    expect((await speak("Hello")).error).toBe("NO_PLAN");
    const whatIsLeft = async (withKey = key) => (await cloud.fetch("/v1/left", { headers: { authorization: `Bearer ${withKey}` } })).json();
    expect(await whatIsLeft()).toEqual({ left_micros: 0, plan: null, paid_until: null, ending: false, email: null });
    await givePlan(cloud, accountId, "Starter");
    expect((await speak("Hello")).error).toBe("NO_MONEY");
    expect(speech.asked).toHaveLength(0);
    await run(
      recordPayment(
        cloud.env.DB,
        accountId,
        { id: "pi_1", item: "TopUp10", charged: 1000, returned: 0, disputed: false, readAt: 1 },
        Math.floor(Date.now() / 1000),
      ),
    );
    expect(await moneyLeft()).toBe(PAID);
    expect(await whatIsLeft()).toEqual({ left_micros: PAID, plan: "Starter", paid_until: 4_000_000_000, ending: false, email: null });
    expect(await whatIsLeft("bbx_key_wrong")).toMatchObject({ error: "SIGN_IN" });
    expect((await cloud.fetch("/v1/left", { method: "POST", headers: { authorization: `Bearer ${key}` } })).status).toBe(404);
    expect(await moneyLeft()).toBe(PAID);
    const list = async (headers: Readonly<Record<string, string>>) => (await cloud.fetch("/v1/voices", { headers })).json();
    expect(await list({ authorization: `Bearer ${key}` })).toEqual({ data: [] });
    expect((await speak("Hello")).error).toBe("NOT_FOUND");
    voiceId = await makeVoice(owner, speech);
    expect(await list({ "x-api-key": key })).toMatchObject({ data: [{ id: voiceId, name: "Me", kind: "own", language: "en" }] });
  });

  test("speaks 1,000 letters for exactly 10 cents, and the sound comes only after the charge is saved", async () => {
    const before = await moneyLeft();
    const spoken = await speak("a".repeat(1_000), { voice: voiceId, response_format: "wav" });
    expect(spoken).toMatchObject({ status: 200, type: "audio/wav" });
    expect(readWav(spoken.body)).toMatchObject({ rate: 24_000, channels: 1, samples: { byteLength: SOUND_BYTES } });
    expect(before - (await moneyLeft())).toBe(100_000);
    expect(spoken.body.toString("latin1")).toContain("This sound was made by AI (Bluebox).");
    const [copy] = speech.voices.keys();
    expect(speech.asked.at(-1)).toMatchObject({ model: "tts/bytes", input: { voice: { mode: "id", id: copy }, output_format: raw, language: "en" } });
    const line = await cloud.env.DB.prepare("SELECT kind, amount, units, meter FROM wallet_lines ORDER BY seq DESC").first();
    expect(line).toEqual({ kind: "finish", amount: 100_000, units: 1_000, meter: "SpokenLetters" });

    await cloud.env.DB.prepare(
      `CREATE TRIGGER no_more_charges BEFORE INSERT ON wallet_lines WHEN NEW.kind = 'finish'
       BEGIN SELECT RAISE(ABORT, 'desk:STOPPED'); END`,
    ).run();
    const uncharged = await speak("Hello");
    await cloud.env.DB.prepare("DROP TRIGGER no_more_charges").run();
    expect(uncharged).toMatchObject({ status: 502, error: "PROVIDER_FAILED" });
    expect(before - (await moneyLeft())).toBe(100_000);
  });

  test("hears a 60-second WAV for exactly 1.08 cents", async () => {
    const before = await moneyLeft();
    const heard = await hear(wav(60), { model: "whisper-1", language: "en" });
    expect(JSON.parse(heard.body.toString("utf8"))).toEqual({ text: "Hello from the file." });
    expect(before - (await moneyLeft())).toBe(10_800);
    expect(speech.asked.at(-1)?.input).toMatchObject({ language: "en" });
    expect(await hear(wav(1), { response_format: "text" })).toMatchObject({ status: 200, type: "text/plain; charset=utf-8" });
    expect(before - (await moneyLeft())).toBe(10_980);
  });

  test("costs nothing when the model fails, says nothing, or the request is wrong", async () => {
    const before = await moneyLeft();
    for (const mood of ["refuses", "says nothing"] as const) {
      speech.feel(mood);
      expect(await speak("Hello"), mood).toMatchObject({ status: 502, error: "PROVIDER_FAILED" });
      expect((await bytes({ transcript: "Hello", voice: { mode: "id", id: voiceId }, output_format: raw })).status, mood).toBe(502);
      expect(await hear(wav(2)), mood).toMatchObject({ status: 502, error: "PROVIDER_FAILED" });
    }
    const asked = speech.asked.length;
    for (const [answer, error] of [
      [await speak(""), "BAD_REQUEST"],
      [await speak("Hello", { voice: "nobody" }), "NOT_FOUND"],
      [await speak("Hello", { response_format: "mp3" }), "BAD_REQUEST"],
      [await speak("a".repeat(2_001)), "TOO_LARGE"],
      [await hear(Buffer.from("this is not a sound file, but it is long enough to look")), "BAD_REQUEST"],
      [await hear(wav(1), { response_format: "srt" }), "BAD_REQUEST"],
      [await hear(wav(400)), "TOO_LARGE"],
    ] as const) {
      expect(answer.error).toBe(error);
    }
    expect(speech.asked).toHaveLength(asked);
    expect(await moneyLeft()).toBe(before);
    expect((await run(readWallet(cloud.env.DB, accountId))).holds).toEqual([]);
  });

  test("says what is wrong with a request in words a person can act on", async () => {
    const why = ({ body }: Answer) => (JSON.parse(body.toString("utf8")) as { readonly message: string }).message;
    const loud = Buffer.from(wav(1));
    loud.writeUInt16LE(24, 34);
    for (const [answer, words] of [
      [await speak("Hello", {}, "bbx_key_wrong"), "This key does not work. Send it as: Authorization: Bearer <your key>"],
      [await speak("Hello", { voice: "alloy" }), "You have no voice with this id. GET /v1/voices lists yours."],
      [await speak("Hello", { response_format: "mp3" }), '"response_format" can be "wav" or "pcm".'],
      [await speak(""), 'Put the text to speak in "input".'],
      [await speak("a".repeat(2_001)), "This text has 2001 letters. The most in one request is 2000."],
      [await hear(loud), "Only 16-bit WAV files work here, with one or two channels and 8,000 to 48,000 samples a second."],
      [await hear(wav(1), { response_format: "verbose_json" }), '"response_format" can be "json" or "text".'],
      [await hear(wav(400)), "This file is too large. The most is 10 MB."],
    ] as const) {
      expect(why(answer)).toBe(words);
    }
    expect((await speak("Hello", { voice: { id: voiceId }, response_format: "wav" })).status).toBe(200);
  });

  // spec/cloud/desk.md, "Story: Stop everything with one switch"
  test("writes nothing for a request it refuses while everything is stopped, and the last use of a key once an hour", async () => {
    const db = cloud.env.DB;
    const usedAt = async () => (await db.prepare("SELECT used_at AS at FROM api_keys").first<{ at: number | null }>())?.at ?? 0;
    const longAgo = Math.floor(Date.now() / 1000) - 7_200;
    await db.prepare("UPDATE api_keys SET used_at = ?").bind(longAgo).run();
    await db.prepare("UPDATE desk SET stopped = 1").run();
    expect([(await speak("Hello")).error, (await speak("Hello", {}, "bbx_key_wrong")).error]).toEqual(["STOPPED", "STOPPED"]);
    expect(await usedAt()).toBe(longAgo);
    await db.prepare("UPDATE desk SET stopped = 0").run();
    expect((await speak("Hello")).status).toBe(200);
    expect(await usedAt()).toBeGreaterThan(longAgo);
    await db.prepare("UPDATE api_keys SET used_at = used_at - 60").run();
    const recent = await usedAt();
    expect((await speak("Hello")).status).toBe(200);
    expect(await usedAt()).toBe(recent);
  });

  test("lets four jobs run at once, not five, and spends the last cent once", async () => {
    speech.feel("is slow");
    const five = (await Promise.all(["one", "two", "three", "four", "five"].map((text) => speak(text)))).map((answer) => answer.error).sort();
    expect(five).toEqual(["", "", "", "", "BUSY"]);
    speech.feel("well");
    const before = await moneyLeft();
    await cloud.env.DB.prepare("UPDATE wallets SET state = json_set(state, '$.used', json_extract(state, '$.used') + ?) WHERE account_id = ?")
      .bind(before - 1_000, accountId)
      .run();
    expect(await moneyLeft()).toBe(1_000);
    speech.feel("is slow");
    const last = (await Promise.all([speak("a".repeat(10)), speak("b".repeat(10))])).map((answer) => answer.error).sort();
    expect(last).toEqual(["", "NO_MONEY"]);
    expect(await moneyLeft()).toBe(0);
    await cloud.env.DB.prepare("UPDATE wallets SET state = json_set(state, '$.used', json_extract(state, '$.used') - ?) WHERE account_id = ?")
      .bind(before - 1_000, accountId)
      .run();
  });

  test("finishes and charges the work once when the caller hangs up halfway", async () => {
    speech.feel("is slow");
    const before = await moneyLeft();
    const leave = new AbortController();
    const asked = speech.asked.length;
    const waiting = cloud.fetch("/v1/audio/speech", {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
      body: JSON.stringify({ input: "a".repeat(100) }),
      signal: leave.signal,
    });
    await expect.poll(() => speech.asked.length).toBe(asked + 1);
    leave.abort();
    await expect(waiting).rejects.toThrow();
    await expect.poll(async () => (await run(readWallet(cloud.env.DB, accountId))).holds.length, { timeout: 5_000 }).toBe(0);
    expect(before - (await moneyLeft())).toBe(10_000);
  });

  // spec/cloud/money.md, "Story: Pay first, then use / Money is set aside before the work and charged once, only when the work succeeds"
  test("sends the sound while it is still made, and charges once when the last sound is there", async () => {
    speech.feel("is slow");
    const before = await moneyLeft();
    const made = speech.spoken();
    const response = await bytes({ model_id: "sonic", transcript: "a".repeat(100), voice: { mode: "id", id: voiceId }, output_format: raw });
    expect(response.status).toBe(200);
    expect([response.headers.get("content-type"), response.headers.get("x-sample-rate")]).toEqual(["audio/pcm", "24000"]);
    const reader = response.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined;
    let size = (await reader?.read())?.value?.byteLength ?? 0;
    expect(size).toBeGreaterThan(0);
    expect([speech.spoken(), await openHolds()]).toEqual([made, 1]);
    for (let part = await reader?.read(); part?.done === false; part = await reader?.read()) size += part.value.byteLength;
    expect(size).toBe(SOUND_BYTES);
    expect([speech.spoken(), await openHolds(), before - (await moneyLeft())]).toEqual([made + 1, 0, 10_000]);
  });

  test("gives everything back when the sound breaks off, and the listener is not told that it is whole", async () => {
    speech.feel("breaks halfway");
    const before = await moneyLeft();
    const response = await sayDirectly(cloud, accountId, voiceId, "pcm");
    expect(response.status).toBe(200);
    await expect(response.arrayBuffer()).rejects.toThrow("The sound broke off");
    expect(await openHolds()).toBe(0);
    await expect(sayDirectly(cloud, accountId, voiceId, "wav")).rejects.toMatchObject({ code: "PROVIDER_FAILED" });
    expect(await moneyLeft()).toBe(before);
    const last = await cloud.env.DB.prepare("SELECT kind, amount FROM wallet_lines ORDER BY seq DESC").first();
    expect(last).toEqual({ kind: "release", amount: 0 });
  });

  test("makes and charges the rest once when the listener leaves in the middle of the sound", async () => {
    speech.feel("is slow");
    const before = await moneyLeft();
    const made = speech.spoken();
    const response = await bytes({ transcript: "a".repeat(100), voice: { mode: "id", id: voiceId }, output_format: raw });
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    await expect.poll(openHolds, { timeout: 5_000 }).toBe(0);
    expect([speech.spoken(), before - (await moneyLeft())]).toEqual([made + 1, 10_000]);
  });

  test("streams at most four sounds at once for one account, and charges all of them", async () => {
    speech.feel("is slow");
    const before = await moneyLeft();
    const ask = { transcript: "a".repeat(10), voice: { mode: "id", id: voiceId }, output_format: raw };
    const five = await Promise.all(Array.from({ length: 5 }, async () => read(await bytes(ask))));
    expect(five.map(({ status }) => status).sort()).toEqual([200, 200, 200, 200, 429]);
    expect([await openHolds(), before - (await moneyLeft())]).toEqual([0, 4_000]);
  });

  test("takes the same request as Cartesia, in one kind of sound only", async () => {
    const good = { transcript: "Hello", voice: { mode: "id", id: voiceId }, output_format: raw };
    const wavAnswer = await read(await bytes({ ...good, output_format: { ...raw, container: "wav" } }));
    expect(wavAnswer).toMatchObject({ status: 200, type: "audio/wav" });
    expect(readWav(wavAnswer.body)?.samples.byteLength).toBe(SOUND_BYTES);
    const asked = speech.asked.length;
    for (const [asks, error] of [
      [{ ...good, output_format: undefined }, "BAD_REQUEST"],
      [{ ...good, output_format: { ...raw, sample_rate: 44_100 } }, "BAD_REQUEST"],
      [{ ...good, output_format: { container: "mp3" } }, "BAD_REQUEST"],
      [{ ...good, voice: undefined }, "BAD_REQUEST"],
      [{ ...good, voice: { mode: "id", id: "voi_unknown" } }, "NOT_FOUND"],
      [{ ...good, transcript: "  " }, "BAD_REQUEST"],
      [{ ...good, transcript: "a".repeat(2_001) }, "TOO_LARGE"],
    ] as const) {
      expect((await read(await bytes(asks))).error).toBe(error);
    }
    expect((await read(await bytes(good, { "x-api-key": "bbx_key_wrong" }))).error).toBe("SIGN_IN");
    expect(speech.asked).toHaveLength(asked);
  });

  // spec/cloud/desk.md, "Story: Stop everything with one switch / Work starts only in an open service and inside the day's limit for all customers together"
  test("stops at the owner's limit when every job fails, and the failed jobs cost the customer nothing", async () => {
    const db = cloud.env.DB;
    const before = await moneyLeft();
    await db.prepare("UPDATE desk SET day_limit = day_total + 600000").run();
    speech.feel("says nothing");
    const asked = speech.asked.length;
    const answers = [];
    for (let turn = 0; turn < 6; turn += 1) answers.push((await speak("a".repeat(2_000))).error);
    expect(answers).toEqual([...Array.from({ length: 3 }, () => "PROVIDER_FAILED"), "HOUSE_LIMIT", "HOUSE_LIMIT", "HOUSE_LIMIT"]);
    expect(speech.asked).toHaveLength(asked + 3);
    expect(await moneyLeft()).toBe(before);
    await db.prepare("UPDATE desk SET day_limit = 200000000").run();
    speech.feel("well");
    expect((await speak("Hello")).status).toBe(200);
  });

  test("starts no more for an account after 100 failed jobs in a day, so it cannot use up the day of all others", async () => {
    const db = cloud.env.DB;
    await db.prepare("DELETE FROM tries WHERE what LIKE 'job-failed:%'").run();
    speech.feel("says nothing");
    const before = await moneyLeft();
    const failed = [];
    for (let turn = 0; turn < 100; turn += 1) failed.push((await speak("a")).error);
    expect(new Set(failed)).toEqual(new Set(["PROVIDER_FAILED"]));
    speech.feel("well");
    const refused = await speak("Hello");
    expect(refused).toMatchObject({ status: 429, error: "TOO_OFTEN" });
    expect(refused.body.toString("utf8")).toContain("100 of your jobs failed today");
    expect((await hear(wav(1))).error).toBe("TOO_OFTEN");
    expect(await moneyLeft()).toBe(before);
    await db.prepare("UPDATE tries SET window = window - 86400 WHERE what LIKE 'job-failed:%'").run();
    expect((await speak("Hello")).status).toBe(200);
  });

  test("writes no words and no sound into its database or logs", async () => {
    const secret = "marmalade elephant";
    await speak(secret);
    expect(JSON.stringify(cloud.server.getLogs())).not.toContain(secret);
    for (const table of ["wallet_lines", "wallets", "api_keys", "attention", "voices", "tries"]) {
      const rows = JSON.stringify((await cloud.env.DB.prepare(`SELECT * FROM ${table}`).all()).results);
      expect(rows, table).not.toContain(secret);
      expect(rows, table).not.toContain("Hello from the file");
    }
  });
});

describe("The length of a WAV file", () => {
  test("is counted from its samples, whatever its header claims", () => {
    const marked = readWav(writeWav({ rate: 24_000, channels: 1, samples: new Uint8Array(480).fill(7) }, "odd"));
    expect(marked?.samples).toEqual(new Uint8Array(480).fill(7));
    expect(secondsOf(readWav(wav(60)) ?? { rate: 1, channels: 1, samples: new Uint8Array() })).toBe(60);
    const longer = wav(3);
    const lying = Buffer.from(longer);
    lying.writeUInt32LE(0, 40);
    expect(readWav(lying)?.samples.byteLength).toBe(3 * 32_000);
    lying.writeUInt32LE(0xff_ff_ff_ff, 40);
    expect(readWav(lying)?.samples.byteLength).toBe(3 * 32_000);
    lying.writeUInt32LE(32_000, 40);
    expect(readWav(lying)?.samples.byteLength).toBe(32_000);
    for (const [at, value] of [[20, 3], [22, 6], [34, 8]] as const) {
      const strange = Buffer.from(longer);
      strange.writeUInt16LE(value, at);
      expect(readWav(strange), String(at)).toBeUndefined();
    }
    const fast = Buffer.from(longer);
    fast.writeUInt32LE(768_000, 24);
    expect(readWav(fast)).toBeUndefined();
    expect(readWav(Buffer.from("RIFF"))).toBeUndefined();
  });
});
