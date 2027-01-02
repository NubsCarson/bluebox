// spec/cloud/money.md, "Story: Pay first, then use"
import crypto from "node:crypto";
import type { DurableObjectNamespace, WebSocket as RoomSocket } from "@cloudflare/workers-types";
import { startThought, type Message } from "../brain/brain-service.ts";
import type { Env } from "../env.vibe";
import { hearPiece } from "../speech/ears.ts";
import { startSound } from "../speech/voice-service.ts";

export type { RoomSocket };

export interface HttpQuestion {
  readonly url: string;
  readonly method: "GET" | "POST" | "DELETE";
  readonly headers: Readonly<Record<string, string>>;
  readonly form?: string;
  readonly json?: unknown;
}

const ANSWER_MS = 15_000;
const TURN_TIMEOUT_MS = 20_000;
const TELNYX_REPLAY_WINDOW_SECONDS = 300;
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const DEFAULT_READY_VOICE = "cartesia:db6b0ed5-d5d3-463d-ae85-518a07d3c2b4";

function bodyOf(question: HttpQuestion): string | null {
  if (question.form !== undefined) return question.form;
  if (question.json !== undefined) return JSON.stringify(question.json);
  return null;
}

export async function ask(question: HttpQuestion): Promise<{ readonly status: number; readonly bytes: Uint8Array<ArrayBuffer> }> {
  const response = await fetch(question.url, {
    method: question.method,
    headers: {
      ...question.headers,
      ...(question.form === undefined ? {} : { "content-type": "application/x-www-form-urlencoded" }),
      ...(question.json === undefined ? {} : { "content-type": "application/json" }),
    },
    redirect: "manual",
    signal: AbortSignal.timeout(ANSWER_MS),
    body: bodyOf(question),
  });
  return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
}

export async function twilioSignature(token: string, signed: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(token), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signed))).toString("base64");
}

/** @throws {never} */
export function verifyTelnyxSignature(
  publicKeyRaw: string,
  signatureB64: string,
  timestampRaw: string,
  rawBody: string,
  nowSeconds: number,
): boolean {
  const ts = Number.parseInt(timestampRaw.trim(), 10);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > TELNYX_REPLAY_WINDOW_SECONDS) return false;
  try {
    const keyObj = publicKeyRaw.includes("BEGIN PUBLIC KEY")
      ? crypto.createPublicKey(publicKeyRaw)
      : crypto.createPublicKey({
          key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyRaw.trim(), "base64")]),
          format: "der",
          type: "spki",
        });
    const sig = Buffer.from(signatureB64.trim(), "base64");
    const signedBytes = Buffer.from(`${timestampRaw.trim()}|${rawBody}`, "utf8");
    return crypto.verify(null, signedBytes, keyObj, sig);
  } catch {
    return false;
  }
}

/** @throws {never} */
export function sameText(one: string, other: string): boolean {
  let differs = one.length ^ other.length;
  for (let at = 0; at < one.length; at += 1) {
    differs |= one.charCodeAt(at) ^ other.charCodeAt(at % Math.max(1, other.length));
  }
  return differs === 0;
}

/** @throws {never} */
export function stripIllegalXmlChars(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      out += raw[i] ?? "";
    }
  }
  return out;
}

/** @throws {never} */
export function escapeXml(raw: string): string {
  return stripIllegalXmlChars(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** @throws {never} */
export function newCallId(): string {
  return `${Date.now().toString(36).padStart(9, "0")}${crypto.randomUUID().replaceAll("-", "")}`;
}

/** @throws {never} */
export function newVerificationCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

/** @throws {never} */
export function openRoom(): { readonly answer: Response; readonly socket: RoomSocket } {
  const pair = new (globalThis as unknown as {
    readonly WebSocketPair: new () => { readonly 0: RoomSocket; readonly 1: RoomSocket };
  }).WebSocketPair();
  pair[1].accept();
  return { answer: new Response(null, { status: 101, webSocket: pair[0] } as unknown as ResponseInit), socket: pair[1] };
}

/** @throws {never} */
export function whenTold(socket: RoomSocket, hear: (data: unknown) => void, gone?: () => void): void {
  socket.addEventListener("message", (event) => hear(event.data));
  if (gone !== undefined) socket.addEventListener("close", gone);
}

export async function askRoom(rooms: DurableObjectNamespace, name: string, request: Request): Promise<Response> {
  return (await rooms.get(rooms.idFromName(name)).fetch(request as never)) as unknown as Response;
}

/** @throws {never} */
export async function stopRoom(rooms: DurableObjectNamespace | undefined, name: string): Promise<void> {
  if (rooms === undefined) return;
  try {
    await rooms.get(rooms.idFromName(name)).fetch(new Request("https://room/hangup", { method: "POST" }) as never);
  } catch {
    return;
  }
}

/** @throws {never} */
export async function sendRoomDtmf(rooms: DurableObjectNamespace | undefined, name: string, digits: string): Promise<boolean> {
  if (rooms === undefined) return false;
  try {
    const response = (await rooms.get(rooms.idFromName(name)).fetch(
      new Request("https://room/dtmf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ digits }),
      }) as never,
    )) as unknown as Response;
    return response.status === 200;
  } catch {
    return false;
  }
}

/** @throws {never} */
export function okResponse(): Response {
  return new Response("ok", { status: 200 });
}

/** @throws {never} */
export function notLiveResponse(): Response {
  return new Response("not live", { status: 409 });
}

/** @throws {never} */
export function tellSocket(socket: RoomSocket, message: Readonly<Record<string, unknown>>): boolean {
  try {
    socket.send(JSON.stringify(message));
    return true;
  } catch {
    return false;
  }
}

/** @throws {never} */
export function closeSocket(socket: RoomSocket | undefined, code = 1000, reason = "done"): void {
  try {
    socket?.close(code, reason);
  } catch {
    return;
  }
}

/** @throws {never} */
export function encodePathSegment(raw: string): string {
  try {
    return encodeURIComponent(raw);
  } catch {
    return raw.replace(/[^A-Za-z0-9._-]/g, "");
  }
}

/** @throws {never} */
export function encodeClientState(callId: string, secret: string): string {
  return btoa(JSON.stringify({ callId, secret }));
}

/** @throws {never} */
export function upgradeRequiredResponse(): Response {
  return new Response("Expected WebSocket upgrade", { status: 426 });
}

function resolveVoiceId(voice: string): string {
  if (voice.includes(":")) return voice;
  return voice === "" || voice === "ready" ? DEFAULT_READY_VOICE : `cartesia:${voice}`;
}

export async function synthesizePcm24k(env: Env, voice: string, text: string): Promise<Uint8Array> {
  const stream = await startSound(env, { voice: resolveVoiceId(voice), text, language: "en" }, AbortSignal.timeout(TURN_TIMEOUT_MS));
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const part = await stream.next();
    if (part === undefined) break;
    chunks.push(part);
    total += part.byteLength;
  }
  const pcm24k = new Uint8Array(total);
  let offset = 0;
  for (const part of chunks) {
    pcm24k.set(part, offset);
    offset += part.byteLength;
  }
  if (pcm24k.byteLength === 0) {
    throw new Error("Voice returned empty audio");
  }
  return pcm24k;
}

export async function transcribePhoneSamples(env: Env, rate: number, samples: Uint8Array): Promise<string> {
  return hearPiece(env, { rate, channels: 1, samples }, "en", AbortSignal.timeout(TURN_TIMEOUT_MS));
}

export async function thinkCallReply(env: Env, messages: readonly Message[]): Promise<string> {
  const thought = await startThought(env, { messages, answerTokens: 256, wishes: {} }, AbortSignal.timeout(TURN_TIMEOUT_MS));
  let out = "";
  for (;;) {
    const piece = await thought.next();
    if (piece === undefined) break;
    out += piece.words;
  }
  return out.trim();
}
