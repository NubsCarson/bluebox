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
  --speech  Also connect the Cloudflare speech and language models. They cost money only when used.
            Calls, voice trials, hosted speech and hosted thinking do not work without them.`;
const NO_OWNER = "Missing: --owner you@example.com, the email address of the Cloudflare sign-in that publishes and owns the service.";

export const TARGET = {
  worker: "bluebox-cloud",
  database: "bluebox-cloud",
  zone: "blueboxphone.com",
  host: "cloud.blueboxphone.com",
  mailFrom: "codes@blueboxphone.com",
};

const SET_BY_HAND = /^(?:STRIPE_|TURNSTILE_|CLOUD_SUPPORT_EMAIL$)/;

const PAID_PATHS = ["/api/", "/v1/", "/mcp/", "/oauth/", "/link/", "/.well-known/oauth-"];
export const RATE_RULE = PAID_PATHS.map((start) => `starts_with(http.request.uri.path, "${start}")`).join(" or ");

export const resources = (base, speech) => [
  [`Worker ${TARGET.worker}, with the pages in it`, "$0"],
  ["A timer for it, every five minutes", "$0"],
  [`Database ${TARGET.database} (D1)`, "$0"],
  ...base.durable_objects.bindings.map(({ class_name: name }) => [`Object class ${name} (Durable Objects)`, "$0"]),
  [`Address ${TARGET.host}, with a DNS record and a certificate`, "$0"],
  ...(speech ? [["Connection to Workers AI for calls, voice trials, speech and thinking, paid only when used", "$0"]] : []),
];

const yours = (owner) => [
  `Email: Cloudflare, Email Service, Email Sending, Onboard Domain, ${TARGET.zone}. This adds DNS records. $0.`,
  `Your own address ${owner} as a verified destination, so that codes reach you on the free plan. $0.`,
  `One rate limiting rule for the zone ${TARGET.zone}: more than 100 requests in 10 seconds from one address, block for 10 seconds, when\n      ${RATE_RULE}\n    It uses only the path, so it works on the free plan of the zone. $0.`,
  "Before you open sign-ups: the Workers Paid plan, $5 a month for the whole account. The free plan sends codes only to you.",
  "Before you open sign-ups: the two keys of a Cloudflare Turnstile widget. Without them sign-ups stay closed. The steps are in docs/HOSTING_AND_TIERS.md. $0.",
  "Before you sell: the two Stripe secrets, the price ids and the support address. The steps are in docs/HOSTING_AND_TIERS.md.",
  "Before you open calls: publish with --speech, and put in the secrets TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER and ANTHROPIC_API_KEY. For copied voices and voice trials also CARTESIA_API_KEY.",
  `Then open sign-ups, links, calls, speech or thinking yourself on https://${TARGET.host}/desk.`,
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
    ...(offer.tokenPrices ?? []).filter(({ open }) => open).map(({ kind }) => `hosted thinking, ${kind}`),
  ];
}

function speechIsOnline(inAccount) {
  const read = (...args) => {
    try {
      return JSON.parse(inAccount(...args, "--name", TARGET.worker, "--json"));
    } catch {
      return undefined;
    }
  };
  const versions = read("deployments", "status")?.versions;
  if (!Array.isArray(versions) || versions.length === 0) {
    return undefined;
  }
  const bindings = versions.map(({ version_id: id }) => read("versions", "view", id)?.resources?.bindings);
  return bindings.every(Array.isArray) ? bindings.flat().some(({ type }) => type === "ai") : undefined;
}

function keepSpeech(inAccount, somethingIsOnline) {
  const connected = speechIsOnline(inAccount);
  if (connected === true) {
    throw new Error(
      "Nothing was changed. The service online has the speech models, and publishing without --speech would take them away: calls, voice trials, hosted speech and hosted thinking would stop. Add --speech. To stop them on purpose, use the switches on /desk.",
    );
  }
  if (connected === undefined && somethingIsOnline) {
    throw new Error(
      "Nothing was changed. Cloudflare did not say whether the service online has the speech models, and publishing without --speech would take them away. Add --speech. It costs nothing while nobody uses it.",
    );
  }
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
  if (!speech) {
    keepSpeech(inAccount, before !== undefined || databaseId !== undefined);
  }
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
  const openAfter = whatIsOpen(after);
  const opened = openAfter.filter((door) => !openBefore.includes(door));
  if (opened.length > 0) {
    throw new Error(`These opened by themselves: ${opened.join(", ")}. Press "Stop everything" on https://${TARGET.host}/desk now.`);
  }
  const closed = openBefore.filter((door) => !openAfter.includes(door));
  if (closed.length > 0) {
    throw new Error(`Published, but these closed: ${closed.join(", ")}. https://${TARGET.host}/desk names what is missing.`);
  }
  say(`Published. Open there now: ${openAfter.join(", ") || "nothing"}.`);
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
    mayFail: ["whoami", "deployments", "versions"].includes(args[0]),
  });
}

function readBase() {
  return JSON.parse(fs.readFileSync(path.join(CLOUD, "wrangler.jsonc"), "utf8"));
}

function writeConfig(choices) {
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, `${JSON.stringify(deployConfig(readBase(), choices), null, 2)}\n`);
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
  for (const [what, idle] of resources(readBase(), speech)) {
    say(`  ${idle} a month when idle  ${what}`);
  }
  if (!speech) {
    say("\nWITHOUT --speech: the speech and language models are not connected, so calls, voice trials, hosted speech and hosted thinking cannot work.");
    say("If the service online has them already, publishing like this is refused. Add --speech.");
  }
  say("\nIt opens nothing: sign-ups, links, calls, speech and thinking stay closed, and without Stripe keys nothing is for sale.");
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
