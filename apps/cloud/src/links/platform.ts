import type { DurableObjectState, WebSocket as BoxSocket, WebSocketRequestResponsePair } from "@cloudflare/workers-types";
import type { LinkMessage } from "@bluebox/core";
import { Effect } from "effect";

export type { BoxSocket };

interface SocketGlobals {
  readonly WebSocketPair: new () => { readonly 0: BoxSocket; readonly 1: BoxSocket };
  readonly WebSocketRequestResponsePair: new (request: string, response: string) => WebSocketRequestResponsePair;
}

const workerd = globalThis as unknown as SocketGlobals;

export interface Shelf {
  /** @throws {never} */
  readonly read: <T>(name: string) => T | undefined;
  /** @throws {never} */
  readonly write: (name: string, value: unknown) => void;
  /** @throws {never} */
  readonly drop: (name: string) => void;
}

/** @throws {never} */
export function openShelf(ctx: DurableObjectState): Shelf {
  ctx.setWebSocketAutoResponse(new workerd.WebSocketRequestResponsePair("ping", "pong"));
  return writingOnlyChanges(ctx.storage.kv);
}

/** @throws {never} */
export function writingOnlyChanges(kv: Pick<DurableObjectState["storage"]["kv"], "get" | "put" | "delete">): Shelf {
  return {
    read: <T>(name: string) => kv.get<T>(name),
    write: (name, value) => {
      if (JSON.stringify(kv.get(name)) !== JSON.stringify(value)) kv.put(name, value);
    },
    drop: (name) => {
      kv.delete(name);
    },
  };
}

/** @throws {never} */
export function acceptSocket(ctx: DurableObjectState, seat: unknown): Response {
  const pair = new workerd.WebSocketPair();
  ctx.acceptWebSocket(pair[1]);
  pair[1].serializeAttachment(seat);
  return new Response(null, { status: 101, webSocket: pair[0] } as unknown as ResponseInit);
}

/** @throws {never} */
export function tell(socket: BoxSocket, message: LinkMessage): boolean {
  try {
    socket.send(JSON.stringify(message));
    return true;
  } catch {
    return false;
  }
}

/** @throws {never} */
export function hangUp(socket: BoxSocket, code: number, reason: string): void {
  try {
    socket.close(code, reason);
  } catch {
    return;
  }
}

/** @throws {never} */
export function atOnce<A>(work: Effect.Effect<A>): A {
  return Effect.runSync(work);
}

/** @throws {never} */
export function sameExceptTheClock<T extends { readonly clock: number }>(one: T, other: T): boolean {
  return JSON.stringify({ ...one, clock: 0 }) === JSON.stringify({ ...other, clock: 0 });
}

/** @throws {never} */
export function newAskId(): string {
  return crypto.randomUUID();
}
