import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Effect } from "effect";
import { startMail, type FakeMail } from "./fake-mail.ts";
import { ROBOT_KEYS, startRobots } from "./fake-robots.ts";
import { startSpeech } from "./fake-speech.ts";
import { FakeStripe, type StripeMessage } from "./fake-stripe.ts";

const CLOUD = path.resolve(import.meta.dirname, "..");
const WRANGLER = path.join(CLOUD, "node_modules/wrangler/bin/wrangler.js");
const BLUEBOX = path.resolve(CLOUD, "../../packages/cli/src/main.ts");
const LOOKS = 240;

export const PORTS = {
  service: 5340,
  outside: 5341,
  stripe: 5342,
  mail: 5343,
  speech: 5344,
  inspector: 5345,
  bluebox: 5346,
  voice: 5347,
  robots: 5348,
} as const;
export const SERVICE = `http://localhost:${String(PORTS.service)}`;
export const OUTSIDE = `http://127.0.0.1:${String(PORTS.outside)}`;
export const OWNER = "owner@example.com";

export interface Town {
  readonly stripe: FakeStripe;
  readonly mail: FakeMail;
  readonly tell: (messages: readonly StripeMessage[]) => Promise<readonly number[]>;
  readonly connect: (command: string) => Promise<string>;
  readonly ownPage: () => string;
  readonly close: () => Promise<void>;
}

async function until(works: () => Promise<boolean>, what: string): Promise<void> {
  for (let look = 0; look < LOOKS; look += 1) {
    if (await works().catch(() => false)) return;
    await Effect.runPromise(Effect.sleep("500 millis"));
  }
  throw new Error(`${what} did not start`);
}

async function stop(child: ChildProcess | undefined): Promise<void> {
  if (child === undefined || child.exitCode !== null || child.signalCode !== null) return;
  const ended = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  child.kill("SIGTERM");
  await ended;
}

export async function openTown(): Promise<Town> {
  if (!fs.existsSync(path.join(CLOUD, "dist/src/worker.js")) || !fs.existsSync(path.join(CLOUD, "../console/dist/index.html"))) {
    throw new Error("Run pnpm build first.");
  }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-town-"));
  const noSecrets = path.join(home, "empty.env");
  fs.writeFileSync(noSecrets, "");
  const env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" };
  const state = ["--local", "--persist-to", path.join(home, "database"), "--env-file", noSecrets];
  execFileSync(process.execPath, [WRANGLER, "d1", "migrations", "apply", "DB", ...state], { cwd: CLOUD, env, stdio: "ignore" });

  const stripe = new FakeStripe();
  stripe.checkoutPage = `${OUTSIDE}/pay/`;
  stripe.portalPage = `${OUTSIDE}/plan/`;
  await stripe.start(PORTS.stripe);
  const mail = await startMail(PORTS.mail);
  const speech = await startSpeech(PORTS.speech);
  const robots = await startRobots(PORTS.robots);
  const vars = {
    ...stripe.vars(),
    CLOUD_PUBLIC_URL: SERVICE,
    CLOUD_OWNER_EMAIL: OWNER,
    CLOUD_MAIL_FROM: "codes@example.com",
    CLOUD_SUPPORT_EMAIL: "help@example.com",
    CLOUD_MAIL_API: mail.url,
    CLOUD_SPEECH_API: speech.url,
    CLOUD_ROBOT_API: robots.url,
    TURNSTILE_SITE_KEY: ROBOT_KEYS.site,
    TURNSTILE_SECRET_KEY: ROBOT_KEYS.passes,
  };
  const log = fs.openSync(path.join(home, "service.log"), "w");
  const service = spawn(
    process.execPath,
    [
      WRANGLER,
      "dev",
      ...state,
      ...["--ip", "127.0.0.1", "--port", String(PORTS.service), "--inspector-port", String(PORTS.inspector)],
      ...Object.entries(vars).flatMap(([name, value]) => ["--var", `${name}:${value}`]),
    ],
    { cwd: CLOUD, env, stdio: ["ignore", log, log] },
  );
  let bluebox: ChildProcess | undefined;
  const close = async () => {
    await stop(bluebox);
    await stop(service);
    await Promise.all([stripe.stop(), mail.close(), speech.close(), robots.close()]);
    fs.rmSync(home, { recursive: true, force: true });
  };
  try {
    await until(async () => (await fetch(`${SERVICE}/api/cloud/offer`)).ok, "The service");
  } catch (cause) {
    process.stderr.write(fs.readFileSync(path.join(home, "service.log"), "utf8").slice(-4_000));
    await close();
    throw cause;
  }

  const ownBluebox = (...args: readonly string[]) => [BLUEBOX, ...args, "--data-dir", path.join(home, "bluebox")];
  const ownEnv = { ...process.env, HOME: home, BLUEBOX_CLOUD: SERVICE };
  return {
    stripe,
    mail,
    tell: (messages) =>
      Promise.all(
        messages.map(async (message) => {
          const body = JSON.stringify(message);
          const headers = { "stripe-signature": stripe.signature(body) };
          return (await fetch(`${SERVICE}/stripe/webhook`, { method: "POST", body, headers })).status;
        }),
      ),
    connect: async (command) => {
      const [program = "", ...words] = command.trim().split(/\s+/);
      if (!program.endsWith("bluebox") || words[0] !== "connect") {
        throw new Error("Copy the whole command from the account page. It has the words: bluebox connect");
      }
      const said = execFileSync(process.execPath, ownBluebox(...words), { env: ownEnv, encoding: "utf8" });
      await stop(bluebox);
      const own = String(PORTS.bluebox);
      bluebox = spawn(
        process.execPath,
        ownBluebox("serve", "--port", own, "--voice-port", String(PORTS.voice), "--test-voice"),
        { env: ownEnv, stdio: "ignore" },
      );
      await until(async () => (await fetch(`http://127.0.0.1:${own}/health`)).ok, "The pretend computer's Bluebox");
      return said;
    },
    ownPage: () =>
      `http://127.0.0.1:${String(PORTS.bluebox)}/console#key=${fs.readFileSync(path.join(home, "bluebox/console-key"), "utf8").trim()}`,
    close,
  };
}
