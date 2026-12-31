import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { verifyConsoleDist } from "./verify-console-dist.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLOUD = path.join(ROOT, "apps/cloud");
const CONFIG = path.join(CLOUD, ".cache/deploy.json");
const USAGE = `node scripts/deploy-cloud.mjs --owner you@example.com            Show the plan and check it on this computer. Nothing is sent.
node scripts/deploy-cloud.mjs --owner you@example.com --publish  Publish it, after you type "publish".
  --owner   The email address of your Cloudflare sign-in. It also becomes the owner of the service.
  --speech  Also connect the Cloudflare speech models. They cost money only when used.`;
const NO_OWNER = "Missing: --owner you@example.com, the email address of the Cloudflare sign-in that publishes and owns the service.";

export const TARGET = {
  worker: "bluebox-cloud",
  database: "bluebox-cloud",
  zone: "blueboxphone.com",
  host: "cloud.blueboxphone.com",
  mailFrom: "codes@blueboxphone.com",
};

const SET_BY_HAND = /^(?:STRIPE_|TURNSTILE_|CLOUD_SUPPORT_EMAIL$)/;

const RESOURCES = [
  [`Worker ${TARGET.worker}, with the pages in it`, "$0"],
  ["A timer for it, every five minutes", "$0"],
  [`Database ${TARGET.database} (D1)`, "$0"],
  ["Object class Box (Durable Objects), one small object for each link", "$0"],
  [`Address ${TARGET.host}, with a DNS record and a certificate`, "$0"],
];

const yours = (owner) => [
  `Email: Cloudflare, Email Service, Email Sending, Onboard Domain, ${TARGET.zone}. This adds DNS records. $0.`,
  `Your own address ${owner} as a verified destination, so that codes reach you on the free plan. $0.`,
  `One rate limiting rule for ${TARGET.host}. The numbers are in docs/HOSTING_AND_TIERS.md. $0.`,
  "Before you open sign-ups: the Workers Paid plan, $5 a month for the whole account. The free plan sends codes only to you.",
  "Before you open sign-ups: the two keys of a Cloudflare Turnstile widget. Without them sign-ups stay closed. The steps are in docs/HOSTING_AND_TIERS.md. $0.",
  "Before you sell: the two Stripe secrets, the price ids and the support address. The steps are in docs/HOSTING_AND_TIERS.md.",
  `Then open sign-ups, links or speech yourself on https://${TARGET.host}/desk.`,
];

export function deployConfig(base, { owner, accountId, databaseId, speech = false }) {
  const { vars, assets, d1_databases: databases, ...rest } = base;
  return {
    ...rest,
    name: TARGET.worker,
    ...(accountId === undefined ? {} : { account_id: accountId }),
    main: path.join(CLOUD, rest.main),
    assets: { ...assets, directory: path.join(CLOUD, assets.directory) },
    d1_databases: databases.map((database) => ({
      ...database,
      database_name: TARGET.database,
      database_id: databaseId,
      migrations_dir: path.join(CLOUD, database.migrations_dir),
    })),
    routes: [{ pattern: TARGET.host, custom_domain: true }],
    workers_dev: false,
    preview_urls: false,
    keep_vars: true,
    observability: { logs: { enabled: true, invocation_logs: false } },
    vars: {
      ...Object.fromEntries(Object.entries(vars).filter(([name]) => !SET_BY_HAND.test(name))),
      CLOUD_PUBLIC_URL: `https://${TARGET.host}`,
      CLOUD_OWNER_EMAIL: owner,
      CLOUD_MAIL_FROM: TARGET.mailFrom,
    },
    ...(speech ? { ai: { binding: "AI" } } : {}),
  };
}

export function pickAccount(who, owner, wantedId) {
  if (who?.loggedIn !== true) {
    throw new Error("Nobody is signed in to Cloudflare here. Run: npx wrangler login");
  }
  if (String(who.email ?? "").toLowerCase() !== owner) {
    throw new Error(`Only ${owner} may publish this. Signed in now: ${who.email ?? "a token without an email"}.`);
  }
  const accounts = who.accounts ?? [];
  const fitting = wantedId === undefined ? accounts : accounts.filter(({ id }) => id === wantedId);
  if (fitting.length !== 1) {
    throw new Error(
      [
        `Set CLOUDFLARE_ACCOUNT_ID to the account that owns ${TARGET.zone}. This sign-in can use:`,
        ...accounts.map(({ id, name }) => `  ${id}  ${name}`),
      ].join("\n"),
    );
  }
  return fitting[0];
}

export function whatIsOpen(offer) {
  return [
    ...(offer.signupsOpen ? ["sign-ups"] : []),
    ...offer.items.filter(({ offered }) => offered).map(({ item }) => `buying ${item}`),
    ...offer.prices.filter(({ open }) => open).map(({ meter }) => `hosted speech, ${meter}`),
  ];
}

export async function publish({ wrangler, writeConfig, look, ask, say, owner, accountId, speech = false }) {
  const account = pickAccount(JSON.parse(wrangler(["whoami", "--json"]) || "{}"), owner, accountId);
  const before = await look();
  const openBefore = before === undefined ? [] : whatIsOpen(before);
  say(`Account: ${account.name}, ${account.id}`);
  say(before === undefined ? "Nothing answers at the address yet." : `Open there now: ${openBefore.join(", ") || "nothing"}.`);
  if ((await ask('Type "publish" to put it online: ')) !== "publish") {
    say("Nothing was changed.");
    return false;
  }
  const inAccount = (...args) => wrangler(args, { CLOUDFLARE_ACCOUNT_ID: account.id });
  const findDatabase = () =>
    JSON.parse(inAccount("d1", "list", "--json")).find(({ name }) => name === TARGET.database)?.uuid;
  let databaseId = findDatabase();
  if (databaseId === undefined) {
    inAccount("d1", "create", TARGET.database);
    databaseId = findDatabase();
  }
  if (databaseId === undefined) {
    throw new Error("The new database cannot be found, so nothing was published. Run this again.");
  }
  const config = writeConfig({ owner, accountId: account.id, databaseId, speech });
  inAccount("d1", "migrations", "apply", "DB", "--remote", "--config", config);
  inAccount("deploy", "--config", config);

  const after = await look();
  if (after === undefined) {
    say(`https://${TARGET.host} does not answer yet. A new address can need some minutes. Look at it yourself before you go on.`);
    return true;
  }
  const opened = whatIsOpen(after).filter((door) => !openBefore.includes(door));
  if (opened.length > 0) {
    throw new Error(`These opened by themselves: ${opened.join(", ")}. Press "Stop everything" on https://${TARGET.host}/desk now.`);
  }
  say(`Published. Open there now: ${whatIsOpen(after).join(", ") || "nothing"}.`);
  return true;
}

function say(text) {
  process.stdout.write(`${text}\n`);
}

function run(command, args, { env = {}, show = false, mayFail = false } = {}) {
  const done = spawnSync(command, args, {
    cwd: CLOUD,
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", ...env },
    stdio: ["ignore", show ? "inherit" : "pipe", "inherit"],
  });
  if (done.status !== 0 && !mayFail) {
    throw new Error(`This did not work: ${[path.basename(command), ...args.map((arg) => path.basename(arg))].join(" ")}\n${done.stdout ?? ""}`);
  }
  return done.stdout ?? "";
}

function wrangler(args, env = {}) {
  say(`> wrangler ${args.map((arg) => (arg.startsWith(ROOT) ? path.relative(ROOT, arg) : arg)).join(" ")}`);
  return run(process.execPath, [path.join(CLOUD, "node_modules/wrangler/bin/wrangler.js"), ...args], {
    env,
    show: !args.includes("--json"),
    mayFail: args[0] === "whoami",
  });
}

function writeConfig(choices) {
  const base = JSON.parse(fs.readFileSync(path.join(CLOUD, "wrangler.jsonc"), "utf8"));
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, `${JSON.stringify(deployConfig(base, choices), null, 2)}\n`);
  return CONFIG;
}

async function look() {
  try {
    const response = await globalThis.fetch(`https://${TARGET.host}/api/cloud/offer`, {
      signal: globalThis.AbortSignal.timeout(10_000),
    });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

async function ask(question) {
  if (!process.stdin.isTTY) {
    throw new Error("Only a person at a terminal can publish.");
  }
  const lines = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await lines.question(question)).trim();
  } finally {
    lines.close();
  }
}

async function main(args) {
  const { values: asked } = parseArgs({
    args,
    options: { owner: { type: "string", default: "" }, publish: { type: "boolean" }, speech: { type: "boolean" }, help: { type: "boolean" } },
  });
  if (asked.help) {
    say(USAGE);
    return;
  }
  const owner = asked.owner.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner)) {
    throw new Error(NO_OWNER);
  }
  const speech = asked.speech === true;
  say(`This publishes the hosted service to the Cloudflare account of ${owner}, and to no other.\n`);
  say("It makes, if they are not there yet:");
  for (const [what, idle] of [...RESOURCES, ...(speech ? [["Connection to Workers AI for speech, paid only when used", "$0"]] : [])]) {
    say(`  ${idle} a month when idle  ${what}`);
  }
  say("\nIt opens nothing: sign-ups, links and speech stay closed, and without Stripe keys nothing is for sale.");
  say("It never sets a secret, and never changes the site at blueboxphone.com.\n");
  say("Yours to do:");
  for (const step of yours(owner)) say(`  - ${step}`);

  say("\nChecking on this computer:");
  run("pnpm", ["--dir", ROOT, "build"]);
  const site = verifyConsoleDist(path.join(ROOT, "apps/console/dist"));
  if (!site.ok) {
    throw new Error(site.errors.join("\n"));
  }
  say(`  The pages are complete, and ${String(site.checkedFiles)} files hold no private data.`);
  const trial = writeConfig({ owner, databaseId: "00000000-0000-0000-0000-000000000000", speech });
  wrangler(["deploy", "--dry-run", "--config", trial, "--outdir", path.join(CLOUD, ".cache/deploy")]);
  if (!asked.publish) {
    say("\nThis was a dry run. Nothing was sent. To publish it, add --publish.");
    return;
  }
  const changes = run("git", ["-C", ROOT, "status", "--porcelain"]);
  if (changes !== "") {
    throw new Error("There are changes that are not committed. Commit them first, so that what is online can be found again.");
  }
  await publish({ wrangler, writeConfig, look, ask, say, owner, accountId: process.env.CLOUDFLARE_ACCOUNT_ID, speech });
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (cause) {
    process.stderr.write(`${cause instanceof Error ? cause.message : String(cause)}\n`);
    process.exitCode = 1;
  }
}
