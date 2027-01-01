import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { Duplex, Readable, Writable } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  JSONRPCMessageSchema,
  ListToolsRequestSchema,
  isJSONRPCErrorResponse,
  isJSONRPCNotification,
  isJSONRPCRequest,
  isJSONRPCResultResponse,
  type CallToolResult,
  type JSONRPCMessage,
  type RequestId,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import AjvImport, { type ErrorObject, type ValidateFunction } from "ajv";
import { BLUEBOX_VERSION, tryParseJson } from "@bluebox/core";
import {
  BodyTooLargeError,
  readRequestBody,
  readTextIfExists,
  writePrivateFile,
  type PairedTokenCheck,
} from "@bluebox/voice";
import type { HttpResponseSpec } from "./web.ts";

interface AjvConstructor {
  new (options?: { readonly allErrors?: boolean; readonly strict?: boolean }): {
    compile(schema: Record<string, unknown>): ValidateFunction;
  };
}

/** @throws {never} */
export function thisIsAMac(): boolean {
  return process.platform === "darwin";
}

function resolveAjvConstructor(): AjvConstructor {
  const candidate: unknown = AjvImport;
  if (typeof candidate === "function") {
    return candidate as AjvConstructor;
  }
  if (typeof candidate === "object" && candidate !== null && "default" in candidate) {
    const def = (candidate as { readonly default: unknown }).default;
    if (typeof def === "function") {
      return def as AjvConstructor;
    }
  }
  throw new Error("Unable to resolve Ajv constructor");
}

const AjvCtor = resolveAjvConstructor();
const sharedAjv = new AjvCtor({ allErrors: true, strict: false });

const KINDS: Readonly<Record<string, string>> = { string: "a text", integer: "a whole number", number: "a number", boolean: "true or false", array: "a list", object: "one JSON object" };

// spec/core/agents.md, "Story: Have my AI agent make calls for me / A tool that was asked wrongly says how to ask it right"
function inPlainWords({ instancePath, keyword, params, message }: ErrorObject): string {
  const field = instancePath.slice(1).replaceAll("/", " ") || "the input";
  const told = params as Readonly<Record<string, unknown>>;
  const limit = String(told.limit);
  const words: Readonly<Record<string, string>> = {
    required: `${String(told.missingProperty)} is missing`,
    additionalProperties: `it does not know ${String(told.additionalProperty)}`,
    type: `${field} has to be ${KINDS[String(told.type)] ?? String(told.type)}`,
    enum: `${field} has to be one of ${Array.isArray(told.allowedValues) ? told.allowedValues.join(", ") : ""}`,
    minLength: `${field} is empty or too short`,
    maxLength: `${field} is too long, at most ${limit} letters`,
    minItems: `${field} is empty`,
    maxItems: `${field} has too many, at most ${limit}`,
    minimum: `${field} has to be at least ${limit}`,
    maximum: `${field} has to be at most ${limit}`,
    pattern: `${field} has letters or signs that are not allowed there`,
  };
  return words[keyword] ?? `${field} ${message ?? "is not right"}`;
}

export interface ValidationOutcome {
  readonly ok: boolean;
  readonly errors: readonly string[];
}

export function compileStrictSchema(schema: Record<string, unknown>): (input: unknown) => ValidationOutcome {
  const validate = sharedAjv.compile(schema);
  return (input: unknown): ValidationOutcome => {
    const valid = validate(input);
    if (valid) {
      return { ok: true, errors: [] };
    }
    return { ok: false, errors: (validate.errors ?? []).map(inPlainWords) };
  };
}

/** @throws {never} */
export function fileStorage(filePath: string): { readonly load: () => string | undefined; readonly save: (text: string) => void } {
  return { load: () => readTextIfExists(filePath), save: (text) => writePrivateFile(filePath, `${text}\n`) };
}

const activeServerCalls = new WeakMap<Server, Set<Promise<unknown>>>();

async function trackServerCall<T>(server: Server, run: () => Promise<T>): Promise<T> {
  let active = activeServerCalls.get(server);
  if (!active) {
    active = new Set();
    activeServerCalls.set(server, active);
  }
  const task = run();
  active.add(task);
  try {
    return await task;
  } finally {
    active.delete(task);
  }
}

export function createMcpSdkServer(
  name: string,
  version: string,
  handler: {
    readonly listTools: () => Promise<readonly Tool[]>;
    readonly callTool: (name: string, args: unknown) => Promise<CallToolResult>;
  },
  instructions: string,
): Server {
  const server = new Server({ name, version }, { capabilities: { tools: {} }, instructions });

  server.setRequestHandler(ListToolsRequestSchema, async () =>
    trackServerCall(server, async () => {
      const tools = await handler.listTools();
      return { tools: [...tools] };
    }),
  );

  server.setRequestHandler(CallToolRequestSchema, async (request) =>
    trackServerCall(server, async () => {
      const args = request.params.arguments ?? {};
      return handler.callTool(request.params.name, args);
    }),
  );

  return server;
}

export interface StdioServerOptions {
  readonly stdin?: Readable;
  readonly stdout?: Writable;
}

export interface StdioServerHandle {
  readonly waitForIdle: () => Promise<void>;
  readonly close: () => Promise<void>;
}

export async function connectStdioServer(
  server: Server,
  options?: StdioServerOptions,
): Promise<StdioServerHandle> {
  const stdin = options?.stdin ?? process.stdin;
  const stdout = options?.stdout ?? process.stdout;
  const transport = new StdioServerTransport(stdin, stdout);

  const pendingRequestCounts = new Map<RequestId, number>();
  const pendingSends = new Set<Promise<void>>();
  const idleWaiters = new Set<() => void>();
  let closePromise: Promise<void> | undefined;

  const isTransportIdle = (): boolean =>
    pendingRequestCounts.size === 0 && pendingSends.size === 0;

  const notifyIfIdle = (): void => {
    if (!isTransportIdle()) {
      return;
    }
    for (const resolve of idleWaiters) {
      resolve();
    }
    idleWaiters.clear();
  };

  const decrementPendingRequest = (id: RequestId): void => {
    const count = pendingRequestCounts.get(id);
    if (count === undefined) {
      return;
    }
    if (count <= 1) {
      pendingRequestCounts.delete(id);
    } else {
      pendingRequestCounts.set(id, count - 1);
    }
  };

  transport.onmessage = (message: JSONRPCMessage): void => {
    if (isJSONRPCRequest(message)) {
      pendingRequestCounts.set(message.id, (pendingRequestCounts.get(message.id) ?? 0) + 1);
    } else if (
      isJSONRPCNotification(message) &&
      message.method === "notifications/cancelled" &&
      message.params !== undefined &&
      "requestId" in message.params
    ) {
      const reqId: unknown = message.params.requestId;
      if (typeof reqId === "string" || typeof reqId === "number") {
        decrementPendingRequest(reqId);
        notifyIfIdle();
      }
    }
  };

  const baseSend = transport.send.bind(transport);
  transport.send = (message: JSONRPCMessage): Promise<void> => {
    const sendTask = baseSend(message).finally(() => {
      pendingSends.delete(sendTask);
      if (
        (isJSONRPCResultResponse(message) || isJSONRPCErrorResponse(message)) &&
        message.id !== undefined
      ) {
        decrementPendingRequest(message.id);
      }
      notifyIfIdle();
    });
    pendingSends.add(sendTask);
    return sendTask;
  };

  const clearTransportPending = (): void => {
    pendingRequestCounts.clear();
    pendingSends.clear();
    notifyIfIdle();
  };
  stdout.once("close", clearTransportPending);
  transport.onclose = clearTransportPending;

  await server.connect(transport);

  const hasPendingWork = (): boolean => {
    const active = activeServerCalls.get(server);
    const hasActive = active !== undefined && active.size > 0;
    const hasPendingTransport = !isTransportIdle() && !stdout.destroyed && !stdout.writableEnded;
    return hasActive || hasPendingTransport;
  };

  const waitForIdle = async (): Promise<void> => {
    do {
      const active = activeServerCalls.get(server);
      if (active && active.size > 0) {
        await Promise.allSettled([...active]);
      } else if (!isTransportIdle() && !stdout.destroyed && !stdout.writableEnded) {
        await new Promise<void>((resolve) => {
          idleWaiters.add(resolve);
        });
      }
      await Promise.resolve();
      await Promise.resolve();
    } while (hasPendingWork());
  };

  const close = async (): Promise<void> => {
    closePromise ??= (async () => {
      await waitForIdle();
      stdout.off("close", clearTransportPending);
      await transport.close();
      await server.close();
    })();
    return closePromise;
  };

  return { waitForIdle, close };
}

export interface InMemoryMcpPair {
  readonly client: Client;
  readonly close: () => Promise<void>;
}

export async function createInMemoryMcpPair(
  server: Server,
  clientName: string,
): Promise<InMemoryMcpPair> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: clientName, version: BLUEBOX_VERSION });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/** @throws {never} */
export function readMcpMessage(raw: string): JSONRPCMessage | undefined {
  return JSONRPCMessageSchema.safeParse(tryParseJson(raw)).data;
}

export async function answerOnce(server: Server, message: JSONRPCMessage): Promise<JSONRPCMessage | undefined> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const answer = Promise.withResolvers<JSONRPCMessage | undefined>();
  clientSide.onmessage = (reply) => {
    if (isJSONRPCResultResponse(reply) || isJSONRPCErrorResponse(reply)) {
      answer.resolve(reply);
    }
  };
  await server.connect(serverSide);
  try {
    await clientSide.send(message);
    return isJSONRPCRequest(message) ? await answer.promise : undefined;
  } finally {
    await server.close();
  }
}

export interface RawHttpRequest {
  readonly method: string;
  readonly url: string;
  readonly pathname: string;
  readonly searchParams: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly rawBody: string;
  readonly incoming: IncomingMessage;
  readonly response: ServerResponse;
}

export interface RunningHttpServer {
  readonly host: string;
  readonly port: number;
  readonly url: string;
  readonly close: () => Promise<void>;
}

const MAX_HTTP_BODY_BYTES = 16 * 1024 * 1024;
const MAX_OAUTH_BODY_BYTES = 64 * 1024;

function normalizeHeaders(raw: http.IncomingHttpHeaders): Readonly<Record<string, string | undefined>> {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    normalized[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
  }
  return normalized;
}

export async function handleStreamableHttpMcp(
  server: Server,
  req: IncomingMessage,
  res: ServerResponse,
  parsedBody?: unknown,
): Promise<void> {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    await transport.handleRequest(req, res, parsedBody);
  } finally {
    await transport.close();
    await server.close();
  }
}

export type RawPreBodyHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  isPairedToken: PairedTokenCheck,
) => boolean | Promise<boolean>;

export type HttpUpgradeHandler = (
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  isPairedToken: PairedTokenCheck,
) => boolean | void | Promise<boolean | void>;

export async function startNodeHttpServer(
  host: string,
  port: number,
  handler: (request: RawHttpRequest) => Promise<HttpResponseSpec>,
  isPairedToken: PairedTokenCheck,
  rawPreBodyHandler?: RawPreBodyHandler,
  upgradeHandler?: HttpUpgradeHandler,
): Promise<RunningHttpServer> {
  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const rawUrl = req.url ?? "/";
        const parsedUrl = new URL(rawUrl, "http://127.0.0.1");
        if (rawPreBodyHandler) {
          const handled = await rawPreBodyHandler(req, res, isPairedToken);
          if (handled || res.writableEnded) {
            return;
          }
        }
        const searchParams: Record<string, string> = {};
        parsedUrl.searchParams.forEach((value, key) => {
          searchParams[key] = value;
        });
        const method = (req.method ?? "GET").toUpperCase();
        const maxBodyBytes = parsedUrl.pathname.startsWith("/oauth/")
          ? MAX_OAUTH_BODY_BYTES
          : MAX_HTTP_BODY_BYTES;
        const rawBody = method === "GET" || method === "HEAD" ? "" : (await readRequestBody(req, maxBodyBytes)).toString("utf8");
        const result = await handler({
          method,
          url: rawUrl,
          pathname: parsedUrl.pathname,
          searchParams,
          headers: normalizeHeaders(req.headers),
          rawBody,
          incoming: req,
          response: res,
        });
        if (result.handled === true || res.writableEnded) {
          return;
        }
        const outHeaders: Record<string, string> = {
          "content-type": "application/json; charset=utf-8",
          "x-content-type-options": "nosniff",
          ...(result.headers ?? {}),
        };
        res.writeHead(result.status, outHeaders);
        if (result.body instanceof Uint8Array) {
          res.end(Buffer.from(result.body.buffer, result.body.byteOffset, result.body.byteLength));
        } else {
          res.end(result.body ?? "");
        }
      } catch (error: unknown) {
        if (!res.writableEnded) {
          if (error instanceof BodyTooLargeError) {
            res.writeHead(413, {
              "content-type": "application/json; charset=utf-8",
              "x-content-type-options": "nosniff",
              connection: "close",
            });
            res.end(JSON.stringify({ error: "payload_too_large", message: error.message }));
          } else {
            res.writeHead(500, {
              "content-type": "application/json; charset=utf-8",
              "x-content-type-options": "nosniff",
            });
            res.end(JSON.stringify({ error: "internal_error", message: "Internal server error" }));
          }
        }
      }
    })();
  });

  if (upgradeHandler) {
    server.on("upgrade", (req, socket, head) => {
      void (async () => {
        try {
          const handled = await upgradeHandler(req, socket, head, isPairedToken);
          if (handled === false && !socket.destroyed) {
            socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
            socket.destroy();
          }
        } catch {
          if (!socket.destroyed) {
            socket.write("HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n");
            socket.destroy();
          }
        }
      })();
    });
  }

  await new Promise<void>((resolve, reject) => {
    const refuse = (error: NodeJS.ErrnoException) => {
      reject(
        error.code === "EADDRINUSE"
          ? new Error(`Port ${String(port)} is already in use. Is Bluebox already running?`)
          : error,
      );
    };
    server.once("error", refuse);
    server.listen(port, host, () => {
      server.off("error", refuse);
      resolve();
    });
  });

  const address = server.address();
  const actualPort = typeof address === "object" && address !== null ? address.port : port;
  const displayHost = host === "0.0.0.0" ? "127.0.0.1" : host;

  return {
    host: displayHost,
    port: actualPort,
    url: `http://${displayHost}:${String(actualPort)}`,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });
    },
  };
}
