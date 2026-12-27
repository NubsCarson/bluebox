// spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens"
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import type { IncomingMessage } from "node:http";
import net from "node:net";
import path from "node:path";
import { isFromThisComputer } from "@bluebox/voice";
import { describe, expect, test, vi } from "vitest";
import { loadConsoleKey } from "../src/index.ts";
import { REPO_ROOT, invokeCli, knock, withServe, withTmpDir } from "./harness.ts";

const PUBLIC_ADDRESS = "https://bluebox.example.test";
const SOCKET = {
  connection: "Upgrade",
  upgrade: "websocket",
  "sec-websocket-version": "13",
  "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
};
const strangers: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "at the public address": { host: "bluebox.example.test" },
  "through cloudflared": { "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" },
  "through ngrok": { "x-forwarded-for": "203.0.113.9", "x-forwarded-host": "agent.ngrok-free.app", "x-forwarded-proto": "https" },
  "through a local proxy": { forwarded: "for=203.0.113.9" },
  "from another website": { origin: "https://evil.example" },
};

describe("The front door of bluebox serve", () => {
  test("looks at where the connection comes from, not only at what the visitor says", () => {
    const from = (remoteAddress: string | undefined, headers: Readonly<Record<string, string>> = {}) =>
      isFromThisComputer({ headers: { host: "127.0.0.1:4290", ...headers }, socket: { remoteAddress } } as unknown as IncomingMessage);
    for (const own of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) expect(from(own), own).toBe(true);
    for (const other of ["192.168.1.9", "::ffff:10.0.0.2", "fe80::1", "2001:db8::127.0.0.1", undefined]) {
      expect(from(other), other).toBe(false);
    }
    for (const host of ["[::1]:4290", "localhost:4290"]) expect(from("127.0.0.1", { host }), host).toBe(true);
    for (const host of ["127.0.0.1.evil.example", "bluebox.local:4290", "user@127.0.0.1:x", ""]) {
      expect(from("127.0.0.1", { host }), host).toBe(false);
    }
  });

  test("opens its console, speech, relay and approval page only for this computer, also with a public address", async () => {
    await withServe(["--test-voice", "--issuer", PUBLIC_ADDRESS], async ({ url, dir }) => {
      const json = { "content-type": "application/json" };
      const speech = { method: "POST", body: JSON.stringify({ transcript: "hello", voice: "af_heart" }) };
      const action = {
        method: "POST",
        body: JSON.stringify({ action: "setPosture", payload: { nextPosture: "LiveAutonomous" } }),
      };
      const key = { "x-bluebox-console": loadConsoleKey(dir) };
      for (const [who, headers] of Object.entries(strangers)) {
        const noVoice = headers.origin === undefined ? 401 : 403;
        expect((await knock(`${url}/api/console/snapshot`, { headers: { ...headers, ...key } })).status, who).toBe(403);
        expect(
          (await knock(`${url}/api/console/action`, { ...action, headers: { ...json, ...headers, ...key } })).status,
          who,
        ).toBe(403);
        expect((await knock(`${url}/tts/bytes`, { ...speech, headers: { ...json, ...headers } })).status, who).toBe(noVoice);
        expect((await knock(`${url}/v1/voices/af_heart`, { method: "DELETE", headers })).status, who).toBe(noVoice);
        expect((await knock(`${url}/api/relay/next`, { headers })).status, who).toBe(403);
        expect((await knock(`${url}/tts/websocket`, { headers: { ...SOCKET, ...headers } })).status, who).toBe(noVoice);
        const approval = await knock(`${url}/oauth/authorize?client_id=x&state=%3Cb%3E`, { headers });
        expect(approval.status, who).toBe(403);
        expect(approval.body, who).toContain(`href="${url}/oauth/authorize?client_id=x&amp;state=%3Cb%3E"`);
      }

      const snapshot = await knock(`${url}/api/console/snapshot`, { headers: key });
      expect(snapshot.status).toBe(200);
      expect((JSON.parse(snapshot.body) as { readonly policy: { readonly posture: string } }).policy.posture).toBe("LocalSafe");
      expect((await knock(`${url}/tts/bytes`, { ...speech, headers: json })).status).toBe(200);
      expect((await knock(`${url}/tts/bytes`, { ...speech, headers: { ...json, origin: "http://localhost:3000" } })).status).toBe(200);
      expect((await knock(`${url}/tts/websocket`, { headers: SOCKET })).status).toBe(501);
      expect((await knock(`${url}/api/relay/next`)).status).toBe(401);
      expect((await knock(`${url}/oauth/authorize?client_id=x`)).status).toBe(400);
    });
  }, 60_000);

  test("still lets an agent find the sign-in and approves it from this computer only", async () => {
    await withServe(["--test-voice", "--issuer", PUBLIC_ADDRESS], async ({ url, dir }) => {
      const outside = strangers["through cloudflared"] ?? {};
      const found = await knock(`${url}/.well-known/oauth-authorization-server`, { headers: outside });
      expect((JSON.parse(found.body) as { readonly issuer: string }).issuer).toBe(PUBLIC_ADDRESS);
      expect((await knock(`${url}/mcp`, { method: "POST", headers: outside, body: "{}" })).status).toBe(401);

      const registered = await knock(`${url}/oauth/register`, {
        method: "POST",
        headers: { ...outside, "content-type": "application/json" },
        body: JSON.stringify({ client_name: "online-agent", redirect_uris: ["https://agent.example/back"] }),
      });
      const { client_id: clientId } = JSON.parse(registered.body) as { readonly client_id: string };
      const question = new URLSearchParams({
        client_id: clientId,
        redirect_uri: "https://agent.example/back",
        response_type: "code",
        code_challenge: "a".repeat(43),
        code_challenge_method: "S256",
      });
      const page = await knock(`${url}/oauth/authorize?${question.toString()}`);
      const token = /name="csrf_token" value="([^"]+)"/.exec(page.body)?.[1] ?? "";
      const yes = {
        method: "POST",
        body: new URLSearchParams({ csrf_token: token, decision: "approve" }).toString(),
      };
      const form = { "content-type": "application/x-www-form-urlencoded" };
      const answer = async (headers: Readonly<Record<string, string>>) =>
        (await knock(`${url}/oauth/authorize`, { ...yes, headers: { ...form, ...headers } })).status;
      expect(await answer({ origin: url })).toBe(403);
      const code = /BLUE-[A-Z0-9]+/.exec(page.body)?.[0] ?? "";
      expect((await invokeCli(["pair", "approve", code, "--data-dir", dir])).code).toBe(0);
      expect(await answer(outside)).toBe(403);
      expect(await answer({})).toBe(403);
      expect(await answer({ origin: url })).toBe(302);
    });
  }, 60_000);
});

// spec/voice/index.md, "Story: Track daemon readiness and register or clone voices with consent"
describe("When Bluebox cannot start or speak", () => {
  const start = (dir: string, args: readonly string[], env: Readonly<Record<string, string>> = {}) =>
    spawnSync(process.execPath, [path.join(REPO_ROOT, "packages/cli/src/main.ts"), ...args, "--data-dir", dir], {
      encoding: "utf8",
      env: { ...process.env, ...env },
    });

  test("it says that the port is taken, and starts on a free one", async () => {
    await withServe(["--test-voice"], async ({ url, dir }) => {
      const { port } = new URL(url);
      expect((await knock(`${url}/health`)).status).toBe(200);
      const second = start(dir, ["serve", "--port", port, "--test-voice"]);
      expect(second.status).toBe(1);
      expect(second.stderr).toBe(`error: Port ${port} is already in use. Is Bluebox already running?\n`);
    });
  }, 60_000);

  test("it names the command this copy was installed with", async () => {
    vi.stubEnv("BLUEBOX_COMMAND", "~/.local/bin/bluebox");
    try {
      await withServe(["--test-voice"], async ({ url, output }) => {
        expect(output()).toContain('run "~/.local/bin/bluebox console" on this computer');
        const locked = await knock(`${url}/api/console/snapshot`);
        expect(locked.status).toBe(401);
        expect(locked.body).toContain('Run \\"~/.local/bin/bluebox console\\" on this computer to open it.');
      });
    } finally {
      vi.unstubAllEnvs();
    }
  }, 60_000);

  test("it says that the voices are not running, and what to do", async () => {
    await withTmpDir(async (dir) => {
      const python = path.join(dir, "bin/python3");
      fs.mkdirSync(path.dirname(python));
      fs.writeFileSync(python, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      const free = await new Promise<string>((resolve) => {
        const line = net.createServer().listen(0, "127.0.0.1", () => {
          const { port } = line.address() as net.AddressInfo;
          line.close(() => resolve(String(port)));
        });
      });
      const noVoices = { HOME: dir, PATH: `${path.dirname(python)}:/usr/bin:/bin`, BLUEBOX_VOICE_PYTHON: "", BLUEBOX_VOICE_TEST_SYNTH: "" };
      const speak = start(dir, ["voice", "speak", "hello", "--voice-port", free, "--out", path.join(dir, "hello.wav")], noVoices);
      expect(speak.status).toBe(1);
      expect(speak.stderr).toContain("The voices are not running. Start Bluebox with: pnpm bluebox serve --spawn-voice");
      const again = start(dir, ["voice", "speak", "hello", "--voice-port", free], noVoices);
      expect(again.stderr).toBe(speak.stderr);
      const fresh = path.join(dir, "fresh");
      expect(start(fresh, ["voice", "speak", "hello", "--test-voice", "--out", path.join(dir, "hello.wav")], noVoices).status).toBe(0);
    });
  }, 60_000);
});
