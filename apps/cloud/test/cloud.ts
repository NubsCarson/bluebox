import fs from "node:fs";
import path from "node:path";
import { sha256Hex } from "@bluebox/core";
import { Effect } from "effect";
import { createTestHarness, unstable_splitSqlQuery, type TestHarness } from "wrangler";
import type { Env } from "../src/env.vibe";
import { SESSION_COOKIE } from "../src/session.vibe";

const root = path.resolve(import.meta.dirname, "..");

export const PUBLIC_URL = "http://localhost:8787";
export const OWNER_EMAIL = "owner@example.com";

interface WranglerFile {
  readonly name: string;
  readonly main: string;
  readonly compatibility_date: string;
  readonly vars: Readonly<Record<string, string>>;
  readonly assets: unknown;
  readonly send_email: unknown;
}

const STARTS_AT_MS = 1_800_000_000_000;
const { now } = Date;
const aheadMs = STARTS_AT_MS - now();

export interface RunningCloud {
  readonly fetch: TestHarness["fetch"];
  readonly env: Env;
  readonly server: TestHarness;
  readonly close: () => Promise<void>;
}

export async function startCloud(vars: Readonly<Record<string, string>> = {}): Promise<RunningCloud> {
  const file = JSON.parse(fs.readFileSync(path.join(root, "wrangler.jsonc"), "utf8")) as WranglerFile;
  const { assets: _assets, send_email: _mail, ...local } = file;
  const server = createTestHarness({
    root,
    workers: [
      {
        config: {
          ...local,
          main: "test/worker-with-clock.js",
          vars: { ...local.vars, CLOUD_PUBLIC_URL: PUBLIC_URL, CLOUD_OWNER_EMAIL: OWNER_EMAIL, ...vars, CLOCK_AHEAD_MS: String(aheadMs) },
        },
      },
    ],
  });
  await server.listen();
  Date.now = () => now() + aheadMs;
  const env = await server.getWorker<Env>().getEnv();
  const migrations = path.join(root, "migrations");
  for (const file of fs.readdirSync(migrations).sort()) {
    for (const statement of unstable_splitSqlQuery(fs.readFileSync(path.join(migrations, file), "utf8"))) {
      await env.DB.prepare(statement).run();
    }
  }
  return { fetch: server.fetch, env, server, close: () => server.close() };
}

export async function addAccount(env: Env, id: string, email: string): Promise<void> {
  await env.DB.prepare("INSERT INTO accounts (id, email, created_at) VALUES (?, ?, 1)").bind(id, email).run();
}

export async function signIn(
  env: Env,
  accountId: string,
  token: string,
  expiresAt = 4_000_000_000,
): Promise<Readonly<Record<string, string>>> {
  await env.DB.prepare("INSERT INTO sessions (hash, account_id, created_at, expires_at) VALUES (?, ?, 1, ?)")
    .bind(sha256Hex(token), accountId, expiresAt)
    .run();
  return { cookie: `${SESSION_COOKIE}=${token}` };
}

export function run<A>(work: Effect.Effect<A, { readonly code: string }>): Promise<A> {
  return Effect.runPromise(work);
}

export function codeOf(work: Effect.Effect<unknown, { readonly code: string }>): Promise<string> {
  return Effect.runPromise(Effect.match(work, { onFailure: (refused) => refused.code, onSuccess: () => "done" }));
}
