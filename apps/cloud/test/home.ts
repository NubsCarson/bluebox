import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { parseLinkMessage, type LinkMessage, type Links } from "@bluebox/core";
import { WebSocket } from "ws";
import type { Env } from "../src/env.vibe";
import { startCloud, type RunningCloud } from "./cloud.ts";

const CLI = path.resolve(import.meta.dirname, "../../../packages/cli/src/main.ts");

export interface OpenCloud extends RunningCloud {
  readonly address: string;
  readonly restart: () => Promise<void>;
}

export async function startOpenCloud(vars: Readonly<Record<string, string>>): Promise<OpenCloud> {
  let target = 0;
  const door = net.createServer((visitor) => {
    const inside = net.connect(target, "127.0.0.1");
    visitor.pipe(inside).pipe(visitor);
    visitor.on("error", () => inside.destroy());
    inside.on("error", () => visitor.destroy());
  });
  await new Promise<void>((resolve) => {
    door.listen(0, "127.0.0.1", resolve);
  });
  const address = `http://127.0.0.1:${String((door.address() as net.AddressInfo).port)}`;
  const cloud = await startCloud({ ...vars, CLOUD_PUBLIC_URL: address });
  let { env } = cloud;
  const find = async () => {
    target = Number((await cloud.server.listen()).url.port);
    env = await cloud.server.getWorker<Env>().getEnv();
  };
  await find();
  return {
    ...cloud,
    get env() {
      return env;
    },
    address,
    restart: async () => {
      await cloud.server.update((options) => options);
      await find();
    },
    close: async () => {
      door.close();
      await cloud.close();
    },
  };
}

export class Home {
  readonly dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-home-"));
  #output = "";
  #stop: (() => Promise<void>) | undefined;

  get output(): string {
    return this.#output;
  }

  async bluebox(...argv: string[]): Promise<{ readonly code: number; readonly out: string }> {
    return new Promise((resolve) => {
      let out = "";
      const child = spawn(process.execPath, [CLI, ...argv, "--data-dir", this.dir], { stdio: ["ignore", "pipe", "pipe"] });
      child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
      child.stderr.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
      child.once("exit", (code) => resolve({ code: code ?? -1, out }));
    });
  }

  async wake(): Promise<void> {
    const child = spawn(process.execPath, [CLI, "serve", "--port", "0", "--test-voice", "--data-dir", this.dir], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const ended = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    this.#stop = async () => {
      child.kill("SIGTERM");
      await ended;
    };
    await new Promise<void>((resolve) => {
      const read = (chunk: Buffer) => {
        this.#output += chunk.toString("utf8");
        if (this.#output.includes("Telephony")) resolve();
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
    });
  }

  async sleep(): Promise<void> {
    await this.#stop?.();
    this.#stop = undefined;
  }

  async leave(): Promise<void> {
    await this.sleep();
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}

type Ask = Extract<LinkMessage, { readonly type: "ask" }>;

export class FakeComputer {
  readonly asks: Ask[] = [];
  readonly said: string[] = [];
  answer: (ask: Ask) => { readonly status: number; readonly body: string } | "nothing" | "hang up" = (ask) => ({
    status: 200,
    body: JSON.stringify({ jsonrpc: "2.0", id: (JSON.parse(ask.body) as { readonly id: number }).id, result: {} }),
  });
  readonly #socket: WebSocket;

  constructor(address: string, key: string) {
    this.#socket = new WebSocket(address, { headers: { authorization: `Bearer ${key}` } });
    this.#socket.on("message", (raw: Buffer) => this.#hear(raw.toString("utf8")));
    this.#socket.on("error", () => undefined);
  }

  #hear(raw: string): void {
    const message = parseLinkMessage(raw);
    if (message?.type === "bye") this.said.push(message.reason);
    if (message?.type !== "ask") return;
    this.asks.push(message);
    const answer = this.answer(message);
    if (answer === "hang up") this.#socket.terminate();
    else if (answer !== "nothing") this.say({ type: "answer", id: message.id, ...answer });
  }

  say(message: LinkMessage): void {
    this.#socket.send(JSON.stringify(message));
  }

  async hello(allowed: readonly Links.Permission[] = ["VoiceRead", "VoiceSpeak", "VoiceTranscribe", "CallRehearse"]): Promise<number> {
    const status = await new Promise<number>((resolve) => {
      this.#socket.once("open", () => resolve(101));
      this.#socket.once("unexpected-response", (_request, response) => resolve(response.statusCode ?? 0));
      if (this.#socket.readyState === WebSocket.OPEN) resolve(101);
    });
    if (status === 101) this.say({ type: "hello", version: "test", allowed });
    return status;
  }

  leave(): void {
    this.#socket.terminate();
  }
}
