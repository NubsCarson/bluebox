import crypto from "node:crypto";
import { Effect } from "effect";
import { WebSocket } from "ws";
import { standIn } from "./stand-in.ts";

export interface Move {
  readonly say: string;
  readonly done: boolean;
  readonly result: string;
}

export interface Placed {
  readonly sid: string;
  readonly to: string;
  readonly from: string;
  readonly stream: string;
  readonly secret: string;
  readonly statusCallback: string;
  readonly timeLimit: number;
}

const ACCOUNT = "ACtest";
const TOKEN = "carrier-token";
const LOOKS = 250;

export async function until<A>(look: () => A | undefined | Promise<A | undefined>, what: string): Promise<A> {
  for (let tried = 0; tried < LOOKS; tried += 1) {
    const found = await look();
    if (found !== undefined) return found;
    await Effect.runPromise(Effect.sleep("20 millis"));
  }
  throw new Error(`${what} did not happen`);
}

export class Line {
  readonly sound: number[] = [];
  readonly marks: string[] = [];
  closed = false;
  readonly #socket: WebSocket;
  readonly #placed: Placed;

  constructor(placed: Placed) {
    this.#placed = placed;
    this.#socket = new WebSocket(placed.stream);
    this.#socket.on("error", () => undefined);
    this.#socket.on("close", () => {
      this.closed = true;
    });
    this.#socket.on("message", (raw: Buffer) => {
      const message = JSON.parse(raw.toString("utf8")) as { readonly event: string; readonly media?: { readonly payload: string }; readonly mark?: { readonly name: string } };
      if (message.event === "media") this.sound.push(Buffer.from(message.media?.payload ?? "", "base64").byteLength);
      if (message.event === "mark") {
        this.marks.push(message.mark?.name ?? "");
        this.#say({ event: "mark", streamSid: "MZ1", mark: message.mark });
      }
    });
  }

  #say(message: unknown): void {
    this.#socket.send(JSON.stringify(message));
  }

  async answer(secret = this.#placed.secret): Promise<void> {
    await new Promise<void>((resolve) => {
      this.#socket.once("open", () => resolve());
    });
    this.#say({ event: "connected", protocol: "Call", version: "1.0.0" });
    this.#say({ event: "start", streamSid: "MZ1", start: { streamSid: "MZ1", callSid: this.#placed.sid, customParameters: { secret } } });
  }

  #sound(frames: number, coded: number): void {
    for (let sent = 0; sent < frames; sent += 1) {
      this.#say({ event: "media", streamSid: "MZ1", media: { track: "inbound", payload: Buffer.alloc(160, coded).toString("base64") } });
    }
  }

  talk(frames = 25): void {
    this.#sound(frames, 0x10);
    this.#sound(40, 0xff);
  }

  hum(frames = 100): void {
    this.#sound(frames, 0xff);
  }

  async end(status: string, seconds: number, token = TOKEN): Promise<number> {
    const fields = { CallSid: this.#placed.sid, CallStatus: status, ...(status === "completed" ? { CallDuration: String(seconds) } : {}) };
    const signed = Object.entries(fields)
      .sort(([one], [other]) => (one < other ? -1 : 1))
      .reduce((text, [name, value]) => `${text}${name}${value}`, this.#placed.statusCallback);
    const response = await fetch(this.#placed.statusCallback, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-twilio-signature": crypto.createHmac("sha1", token).update(signed).digest("base64"),
      },
      body: new URLSearchParams(fields).toString(),
    });
    this.#socket.close();
    return response.status;
  }
}

export interface FakePhone {
  readonly vars: Readonly<Record<string, string>>;
  readonly placed: Placed[];
  readonly ended: string[];
  readonly asked: string[];
  readonly moves: Move[];
  readonly spoken: { readonly voice: string; readonly words: string }[];
  readonly copied: number[];
  readonly dropped: string[];
  readonly heard: { readonly bytes: number }[];
  readonly lineSays: string[];
  clipSays: string;
  carrierWorks: boolean;
  readonly close: () => Promise<void>;
}

export async function startPhone(): Promise<FakePhone> {
  const placed: Placed[] = [];
  const ended: string[] = [];
  const asked: string[] = [];
  const moves: Move[] = [];
  const spoken: { readonly voice: string; readonly words: string }[] = [];
  const copied: number[] = [];
  const dropped: string[] = [];
  const heard: { readonly bytes: number }[] = [];
  const lineSays: string[] = [];

  const carrier = await standIn(({ path, body }) => {
    const form = new URLSearchParams(body.toString("utf8"));
    if (!phone.carrierWorks) return { status: 500 };
    if (path === `/2010-04-01/Accounts/${ACCOUNT}/Calls.json`) {
      const twiml = form.get("Twiml") ?? "";
      const sid = `CA${String(placed.length + 1).padStart(4, "0")}`;
      placed.push({
        sid,
        to: form.get("To") ?? "",
        from: form.get("From") ?? "",
        stream: /url="([^"]+)"/.exec(twiml)?.[1] ?? "",
        secret: /name="secret" value="([^"]+)"/.exec(twiml)?.[1] ?? "",
        statusCallback: form.get("StatusCallback") ?? "",
        timeLimit: Number(form.get("TimeLimit")),
      });
      return { status: 201, body: JSON.stringify({ sid, status: "queued" }) };
    }
    const sid = new RegExp(`^/2010-04-01/Accounts/${ACCOUNT}/Calls/(CA\\d+)\\.json$`).exec(path)?.[1];
    if (sid !== undefined && form.get("Status") === "completed") {
      ended.push(sid);
      return { body: JSON.stringify({ sid, status: "completed" }) };
    }
    return { status: 404 };
  });

  const brain = await standIn(({ path, body }) => {
    if (path !== "/v1/messages") return { status: 404 };
    const sent = JSON.parse(body.toString("utf8")) as { readonly model: string; readonly messages: readonly { readonly content: string }[] };
    asked.push(sent.messages[0]?.content ?? "");
    const move = moves.shift() ?? { say: "Could you say that again?", done: false, result: "" };
    return {
      body: JSON.stringify({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: sent.model,
        content: [{ type: "text", text: JSON.stringify(move) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
    };
  });

  const voice = await standIn(({ method, path, body }) => {
    if (method === "POST" && path === "/voices/clone") {
      copied.push(body.byteLength);
      return { body: JSON.stringify({ id: `voice_${String(copied.length)}` }) };
    }
    if (method === "DELETE" && path.startsWith("/voices/")) {
      dropped.push(path.slice("/voices/".length));
      return { status: 204, body: "" };
    }
    if (method === "POST" && path === "/tts/bytes") {
      const sent = JSON.parse(body.toString("utf8")) as { readonly transcript: string; readonly voice: { readonly id: string } };
      spoken.push({ voice: sent.voice.id, words: sent.transcript });
      return { type: "audio/basic", body: new Uint8Array(12_000).fill(5) };
    }
    return { status: 404 };
  });

  const speech = await standIn(({ path, body }) => {
    const sent = JSON.parse(body.toString("utf8")) as { readonly text?: string; readonly speaker?: string; readonly audio?: string };
    if (path.includes("whisper")) {
      const sound = Buffer.from(sent.audio ?? "", "base64");
      const fromLine = sound.subarray(0, 4).toString("latin1") === "RIFF";
      if (fromLine) heard.push({ bytes: sound.byteLength });
      return { body: JSON.stringify({ text: fromLine ? (lineSays.shift() ?? "") : phone.clipSays }) };
    }
    spoken.push({ voice: sent.speaker ?? "", words: sent.text ?? "" });
    return { type: "audio/basic", body: new Uint8Array(9_000).fill(6) };
  });

  const phone: FakePhone = {
    vars: {
      CLOUD_CARRIER_API: carrier.url,
      CLOUD_BRAIN_API: brain.url,
      CLOUD_VOICE_API: voice.url,
      CLOUD_SPEECH_API: speech.url,
      TWILIO_ACCOUNT_SID: ACCOUNT,
      TWILIO_AUTH_TOKEN: TOKEN,
      TWILIO_FROM_NUMBER: "+14155550100",
    },
    placed,
    ended,
    asked,
    moves,
    spoken,
    copied,
    dropped,
    heard,
    lineSays,
    clipSays: "",
    carrierWorks: true,
    close: async () => {
      await Promise.all([carrier.close(), brain.close(), voice.close(), speech.close()]);
    },
  };
  return phone;
}
