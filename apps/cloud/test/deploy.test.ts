// spec/cloud/desk.md, "Story: Stop everything with one switch / Everything starts closed, and stopping refuses all new work without touching the other switches"
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CLOUD_ADDRESS } from "@bluebox/core";
import { describe, expect, test } from "vitest";

interface Offer {
  readonly signupsOpen: boolean;
  readonly items: readonly { readonly item: string; readonly offered: boolean }[];
  readonly prices: readonly { readonly meter: string; readonly open: boolean }[];
  readonly tokenPrices?: readonly { readonly kind: string; readonly open: boolean }[];
}

interface Choices {
  readonly owner: string;
  readonly accountId?: string;
  readonly databaseId: string;
  readonly speech?: boolean;
}

interface Tools {
  readonly wrangler: (args: readonly string[], env?: Readonly<Record<string, string>>) => string;
  readonly writeConfig: (choices: Choices) => string;
  readonly look: () => Promise<Offer | undefined>;
  readonly ask: (question: string) => Promise<string>;
  readonly say: (text: string) => void;
  readonly owner: string;
  readonly accountId?: string | undefined;
  readonly speech?: boolean;
}

interface Script {
  readonly TARGET: { readonly host: string };
  readonly RATE_RULE: string;
  readonly resources: (base: unknown, speech: boolean) => readonly (readonly [string, string])[];
  readonly deployConfig: (
    base: unknown,
    choices: Choices,
  ) => Readonly<Record<string, unknown>> & { readonly vars: Readonly<Record<string, string>> };
  readonly publish: (tools: Tools) => Promise<boolean>;
}

const root = path.resolve(import.meta.dirname, "../../..");
const script = (await import(pathToFileURL(path.join(root, "scripts/deploy-cloud.mjs")).href)) as Script;
const base = JSON.parse(fs.readFileSync(path.join(root, "apps/cloud/wrangler.jsonc"), "utf8")) as {
  readonly durable_objects: { readonly bindings: readonly { readonly class_name: string }[] };
  readonly assets: { readonly run_worker_first: readonly string[] };
};
const docs = fs.readFileSync(path.join(root, "docs/HOSTING_AND_TIERS.md"), "utf8");

const CLOSED: Offer = {
  signupsOpen: false,
  items: [{ item: "Link", offered: false }],
  prices: [{ meter: "SpokenLetters", open: false }],
};
const OWNER = "owner@example.com";
const ME = { loggedIn: true, email: "Owner@example.com", accounts: [{ id: "acc_1", name: "Mine" }] };

interface Rehearsal {
  readonly offers?: readonly (Offer | undefined)[];
  readonly typed?: string;
  readonly accountId?: string;
  readonly speech?: boolean;
  readonly online?: readonly string[] | "unreadable";
}

function rehearse(who: unknown, options: Rehearsal = {}) {
  const did: string[] = [];
  const said: string[] = [];
  const configs: Choices[] = [];
  const offers = [...(options.offers ?? [undefined, CLOSED])];
  let databases: { readonly name: string; readonly uuid: string }[] = [];
  const publish = () =>
    script.publish({
      wrangler: (args, env) => {
        did.push(`${args.join(" ")}${env?.CLOUDFLARE_ACCOUNT_ID === undefined ? "" : ` in ${env.CLOUDFLARE_ACCOUNT_ID}`}`);
        if (args[0] === "whoami") return JSON.stringify(who);
        if (args[0] === "deployments") return options.online === undefined || options.online === "unreadable" ? "" : JSON.stringify({ versions: ["", ...options.online.slice(1)].map((_, at) => ({ version_id: `ver_${String(at + 1)}` })) });
        if (args[0] === "versions") return JSON.stringify({ resources: { bindings: [{ type: "d1", name: "DB" }, { type: options.online?.[Number(args[2]?.slice(4)) - 1] }] } });
        if (args[1] === "create") databases = [{ name: "bluebox-cloud", uuid: "db_1" }];
        return args[1] === "list" ? JSON.stringify([{ name: "another", uuid: "db_0" }, ...databases]) : "";
      },
      writeConfig: (choices) => {
        configs.push(choices);
        return "deploy.json";
      },
      look: () => Promise.resolve(offers.shift()),
      ask: () => Promise.resolve(options.typed ?? "publish"),
      say: (text) => said.push(text),
      owner: OWNER,
      accountId: options.accountId,
      speech: options.speech ?? false,
    });
  return { did, said, configs, publish };
}

describe("Publishing the service", () => {
  test("names nobody by itself, and says in one line that the owner is missing", () => {
    for (const args of [[], ["--publish"], ["--owner", "somebody"]]) {
      const run = spawnSync(process.execPath, [path.join(root, "scripts/deploy-cloud.mjs"), ...args], { encoding: "utf8" });
      expect(run).toMatchObject({ status: 1, stdout: "" });
      expect(run.stderr).toMatch(/^Missing: --owner you@example\.com[^\n]*\n$/);
    }
  });

  test("changes nothing for another person, an unclear account or a person who does not say yes", async () => {
    const two = { ...ME, accounts: [...ME.accounts, { id: "acc_2", name: "Somebody else's" }] };
    for (const [who, accountId, why] of [
      [{ loggedIn: false }, undefined, "Nobody is signed in"],
      [{ ...ME, email: "someone@example.com" }, undefined, `Only ${OWNER} may publish`],
      [{ ...ME, email: undefined }, undefined, "a token without an email"],
      [two, undefined, "acc_2  Somebody else's"],
      [two, "acc_3", "Set CLOUDFLARE_ACCOUNT_ID"],
      [{ ...ME, accounts: [] }, undefined, "Set CLOUDFLARE_ACCOUNT_ID"],
    ] as const) {
      const trial = rehearse(who, accountId === undefined ? {} : { accountId });
      await expect(trial.publish()).rejects.toThrow(why);
      expect(trial.did).toEqual(["whoami --json"]);
    }
    const unsure = rehearse(ME, { typed: "yes" });
    expect(await unsure.publish()).toBe(false);
    expect(unsure.did).toEqual(["whoami --json"]);
  });

  test("makes the database once, always in the one account, and publishes after the database is ready", async () => {
    const trial = rehearse(ME, { offers: [undefined, CLOSED, CLOSED, CLOSED], speech: true });
    expect(await trial.publish()).toBe(true);
    const list = "d1 list --json in acc_1";
    const rest = ["d1 migrations apply DB --remote --config deploy.json in acc_1", "deploy --config deploy.json in acc_1"];
    expect(trial.did).toEqual(["whoami --json", list, "d1 create bluebox-cloud in acc_1", list, ...rest]);
    expect(trial.configs).toEqual([{ owner: OWNER, accountId: "acc_1", databaseId: "db_1", speech: true }]);
    expect(trial.said.at(-1)).toBe("Published. Open there now: nothing.");
    trial.did.length = 0;
    expect(await trial.publish()).toBe(true);
    expect(trial.did).toEqual(["whoami --json", list, ...rest]);
  });

  test("says so loudly when something opened by itself, and keeps quiet about what the owner had opened", async () => {
    const open = { ...CLOSED, signupsOpen: true };
    await expect(rehearse(ME, { offers: [undefined, open] }).publish()).rejects.toThrow("These opened by themselves: sign-ups.");
    expect(await rehearse(ME, { offers: [open, open], online: [] }).publish()).toBe(true);
    const thinking = { ...CLOSED, tokenPrices: [{ kind: "TokensRead", open: true }] };
    await expect(rehearse(ME, { offers: [CLOSED, thinking], online: [] }).publish()).rejects.toThrow("These opened by themselves: hosted thinking, TokensRead.");
    const silent = rehearse(ME, { offers: [undefined, undefined] });
    expect(await silent.publish()).toBe(true);
    expect(silent.said.at(-1)).toContain("does not answer yet");
  });

  // spec/core/plans.md, "Story: See what hosting costs / Something is for sale only when its price is set up and what it buys is switched on"
  test("never takes the speech models away: without --speech it changes nothing while they are online or cannot be read", async () => {
    const calls = { ...CLOSED, prices: [{ meter: "CallSeconds", open: true }] };
    for (const [online, why] of [
      [["ai"], "would take them away: calls, voice trials, hosted speech and hosted thinking would stop. Add --speech."],
      [["kv", "ai"], "would take them away"],
      ["unreadable", "Cloudflare did not say whether"],
    ] as const) {
      const trial = rehearse(ME, { offers: [calls, calls], online });
      await expect(trial.publish()).rejects.toThrow(why);
      expect(trial.configs).toEqual([]);
      expect(trial.did.filter((step) => /create|apply|^deploy /.test(step))).toEqual([]);
    }
    const kept = rehearse(ME, { offers: [calls, calls], online: ["ai"], speech: true });
    expect(await kept.publish()).toBe(true);
    expect(kept.configs).toMatchObject([{ speech: true }]);
    const never = rehearse(ME, { offers: [CLOSED, CLOSED], online: [] });
    expect(await never.publish()).toBe(true);
    expect(never.did).toContain("versions view ver_1 --name bluebox-cloud --json in acc_1");
    await expect(rehearse(ME, { offers: [calls, CLOSED], speech: true }).publish()).rejects.toThrow("Published, but these closed: hosted speech, CallSeconds.");
  });

  test("lists every object class of the service, and the documents list them too", () => {
    const listed = script.resources(base, true).map(([what]) => what);
    const classes = base.durable_objects.bindings.map((binding) => binding.class_name);
    expect(classes).toEqual(["Box", "CallRoom"]);
    for (const name of classes) {
      expect(listed).toContain(`Object class ${name} (Durable Objects)`);
      expect(docs).toContain(`| Object class \`${name}\` (Durable Objects)`);
    }
    expect(listed.join()).toContain("Workers AI for calls");
    expect(script.resources(base, false).join()).not.toContain("Workers AI");
  });

  test("asks for a rate limiting rule that a free zone accepts, over every path of the service but those of Stripe and Twilio", () => {
    expect(new Set(script.RATE_RULE.match(/(?:http|ip|cf)\.[a-z_.]+/g))).toEqual(new Set(["http.request.uri.path"]));
    expect(docs).toContain(script.RATE_RULE);
    const covered = [...script.RATE_RULE.matchAll(/"([^"]+)"/g)].map(([, start = ""]) => start);
    const open = base.assets.run_worker_first.filter((place) => !covered.some((start) => place.startsWith(start)));
    expect(open).toEqual(["/stripe/*", "/carrier/*"]);
  });

  test("publishes to one address, with no price, no stand-in and no speech model unless asked", () => {
    const config = script.deployConfig(base, { owner: OWNER, accountId: "acc_1", databaseId: "db_1" });
    expect(`https://${script.TARGET.host}`).toBe(CLOUD_ADDRESS);
    expect(config).toMatchObject({
      name: "bluebox-cloud",
      account_id: "acc_1",
      workers_dev: false,
      preview_urls: false,
      keep_vars: true,
      routes: [{ pattern: "cloud.blueboxphone.com", custom_domain: true }],
      d1_databases: [{ binding: "DB", database_id: "db_1" }],
      vars: { CLOUD_PUBLIC_URL: CLOUD_ADDRESS, CLOUD_OWNER_EMAIL: OWNER, CLOUD_MAIL_API: "", CLOUD_SPEECH_API: "", CLOUD_STRIPE_API: "" },
    });
    expect(Object.keys(config.vars).filter((name) => name.includes("PRICE") || name.startsWith("STRIPE") || name.startsWith("TURNSTILE") || name.includes("SUPPORT"))).toEqual([]);
    expect(config).not.toHaveProperty("ai");
    expect(script.deployConfig(base, { owner: OWNER, databaseId: "db_1", speech: true })).toMatchObject({ ai: { binding: "AI" } });
  });
});
