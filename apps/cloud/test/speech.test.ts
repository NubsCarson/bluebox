// spec/core/plans.md, "Story: See what hosting costs"; spec/cloud/money.md, "Story: Pay first, then use"
import { CLOUD_VOICES } from "@bluebox/core";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { left } from "../gen/cloud__money.ts";
import { readWallet, recordPayment } from "../src/money/wallet.vibe";
import { readWav, secondsOf, writeWav } from "../src/speech/wav.vibe";
import { OWNER_EMAIL, run, startCloud, type RunningCloud } from "./cloud.ts";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { startSpeech, type FakeSpeech } from "./fake-speech.ts";
import { Visitor } from "./people.ts";

const PAID = 10_000_000;

let cloud: RunningCloud;
let mail: FakeMail;
let speech: FakeSpeech;
let accountId = "";
let key = "";

beforeAll(async () => {
  [mail, speech] = await Promise.all([startMail(), startSpeech()]);
  cloud = await startCloud({ CLOUD_MAIL_API: mail.url, CLOUD_MAIL_FROM: "codes@example.com", CLOUD_SPEECH_API: speech.url });
  const owner = new Visitor(cloud);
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
  const edge = "----edge";
  const field = (name: string, extra: string) => `--${edge}\r\nContent-Disposition: form-data; name="${name}"${extra}\r\n\r\n`;
  const body = Buffer.concat([
    ...Object.entries(more).map(([name, value]) => Buffer.from(`${field(name, "")}${value}\r\n`)),
    Buffer.from(field("file", '; filename="a.wav"')),
    file,
    Buffer.from(`\r\n--${edge}--\r\n`),
  ]);
  return read(
    await cloud.fetch("/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": `multipart/form-data; boundary=${edge}` },
      body,
    }),
  );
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
    expect((await read(await cloud.fetch("/v1/voices", { headers: { authorization: `Bearer ${key}` } }))).body.toString()).toContain("asteria");
  });

  test("speaks 1,000 letters for exactly 3 cents, and the sound comes only after the charge is saved", async () => {
    const before = await moneyLeft();
    const spoken = await speak("a".repeat(1_000), { voice: "luna", response_format: "wav" });
    expect(spoken).toMatchObject({ status: 200, type: "audio/wav" });
    expect(readWav(spoken.body)).toMatchObject({ rate: 24_000, channels: 1, samples: { byteLength: 4_800 } });
    expect(before - (await moneyLeft())).toBe(30_000);
    expect(speech.asked.at(-1)?.input).toMatchObject({ speaker: "luna", encoding: "linear16", container: "none" });
    const line = await cloud.env.DB.prepare("SELECT kind, amount, units, meter FROM wallet_lines ORDER BY seq DESC").first();
    expect(line).toEqual({ kind: "finish", amount: 30_000, units: 1_000, meter: "SpokenLetters" });

    await cloud.env.DB.prepare(
      `CREATE TRIGGER no_more_charges BEFORE INSERT ON wallet_lines WHEN NEW.kind = 'finish'
       BEGIN SELECT RAISE(ABORT, 'desk:STOPPED'); END`,
    ).run();
    const uncharged = await speak("Hello");
    await cloud.env.DB.prepare("DROP TRIGGER no_more_charges").run();
    expect(uncharged).toMatchObject({ status: 502, error: "PROVIDER_FAILED" });
    expect(before - (await moneyLeft())).toBe(30_000);
  });

  test("hears a 60-second WAV for exactly 0.6 cents", async () => {
    const before = await moneyLeft();
    const heard = await hear(wav(60), { model: "whisper-1", language: "en" });
    expect(JSON.parse(heard.body.toString("utf8"))).toEqual({ text: "Hello from the file." });
    expect(before - (await moneyLeft())).toBe(6_000);
    expect(speech.asked.at(-1)?.input).toMatchObject({ language: "en" });
    expect(await hear(wav(1), { response_format: "text" })).toMatchObject({ status: 200, type: "text/plain; charset=utf-8" });
    expect(before - (await moneyLeft())).toBe(6_100);
  });

  test("costs nothing when the model fails, says nothing, or the request is wrong", async () => {
    const before = await moneyLeft();
    for (const mood of ["refuses", "says nothing"] as const) {
      speech.feel(mood);
      expect(await speak("Hello"), mood).toMatchObject({ status: 502, error: "PROVIDER_FAILED" });
      expect(await hear(wav(2)), mood).toMatchObject({ status: 502, error: "PROVIDER_FAILED" });
    }
    const asked = speech.asked.length;
    for (const [answer, error] of [
      [await speak(""), "BAD_REQUEST"],
      [await speak("Hello", { voice: "nobody" }), "BAD_REQUEST"],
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
      [await speak("Hello", { voice: "alloy" }), `There is no such voice here. "voice" can be: ${CLOUD_VOICES.join(", ")}.`],
      [await speak("Hello", { response_format: "mp3" }), 'Only WAV works here. Leave out "response_format" or set it to "wav".'],
      [await speak(""), 'Put the text to speak in "input".'],
      [await speak("a".repeat(2_001)), "This text has 2001 letters. The most in one request is 2000."],
      [await hear(loud), "Only 16-bit WAV files work here, with one or two channels and 8,000 to 48,000 samples a second."],
      [await hear(wav(1), { response_format: "verbose_json" }), '"response_format" can be "json" or "text".'],
      [await hear(wav(400)), "This file is too large. The most is 10 MB."],
    ] as const) {
      expect(why(answer)).toBe(words);
    }
    expect((await speak("Hello", { voice: "zeus", response_format: "wav" })).status).toBe(200);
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

  test("lets two jobs run at once, not three, and spends the last cent once", async () => {
    speech.feel("is slow");
    const asked = speech.asked.length;
    const three = ["one", "two", "three"].map((text) => speak(text));
    expect((await Promise.race(three)).error).toBe("BUSY");
    await expect.poll(() => speech.asked.length).toBe(asked + 2);
    speech.feel("well");
    expect((await Promise.all(three)).map((answer) => answer.error).sort()).toEqual(["", "", "BUSY"]);
    const before = await moneyLeft();
    await cloud.env.DB.prepare("UPDATE wallets SET state = json_set(state, '$.used', json_extract(state, '$.used') + ?) WHERE account_id = ?")
      .bind(before - 300, accountId)
      .run();
    expect(await moneyLeft()).toBe(300);
    speech.feel("is slow");
    const last = ["a", "b"].map((letter) => speak(letter.repeat(10)));
    expect((await Promise.race(last)).error).toBe("NO_MONEY");
    speech.feel("well");
    expect((await Promise.all(last)).map((answer) => answer.error).sort()).toEqual(["", "NO_MONEY"]);
    expect(await moneyLeft()).toBe(0);
    await cloud.env.DB.prepare("UPDATE wallets SET state = json_set(state, '$.used', json_extract(state, '$.used') - ?) WHERE account_id = ?")
      .bind(before - 300, accountId)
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
    speech.feel("well");
    await expect.poll(async () => (await run(readWallet(cloud.env.DB, accountId))).holds.length, { timeout: 5_000 }).toBe(0);
    expect(before - (await moneyLeft())).toBe(3_000);
  });

  // spec/cloud/desk.md, "Story: Stop everything with one switch / Work starts only in an open service and inside the day's limit for all customers together"
  test("stops at the owner's limit when every job fails, and the failed jobs cost the customer nothing", async () => {
    const db = cloud.env.DB;
    const before = await moneyLeft();
    await db.prepare("UPDATE desk SET day_limit = day_total + 180000").run();
    speech.feel("says nothing");
    const asked = speech.asked.length;
    const answers = [];
    for (let turn = 0; turn < 6; turn += 1) answers.push((await speak("a".repeat(2_000))).error);
    expect(answers).toEqual([...Array.from({ length: 3 }, () => "PROVIDER_FAILED"), "HOUSE_LIMIT", "HOUSE_LIMIT", "HOUSE_LIMIT"]);
    expect(speech.asked).toHaveLength(asked + 3);
    expect(await moneyLeft()).toBe(before);
    await db.prepare("UPDATE desk SET day_limit = 50000000").run();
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
    for (const table of ["wallet_lines", "wallets", "api_keys", "attention"]) {
      const rows = JSON.stringify((await cloud.env.DB.prepare(`SELECT * FROM ${table}`).all()).results);
      expect(rows, table).not.toContain(secret);
      expect(rows, table).not.toContain("Hello from the file");
    }
  });
});

describe("The length of a WAV file", () => {
  test("is counted from its samples, whatever its header claims", () => {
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
