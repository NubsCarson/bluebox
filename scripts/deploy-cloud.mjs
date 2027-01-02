import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import readline from "node:readline/promises";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { verifyConsoleDist } from "./verify-console-dist.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLOUD = path.join(ROOT, "apps/cloud");
export const PAGES = path.join(ROOT, "apps/console/dist");
const CONFIG = path.join(CLOUD, ".cache/deploy.json");
const PATIENT = 20;
const LOOK_AGAIN_MS = 3_000;
const NEW_ADDRESS = { times: 100, afterMs: 60_000 };
const MOST_SHOWN = 160;
const MOST_OUTPUT_BYTES = 1_000_000_000;
const USAGE = `node scripts/deploy-cloud.mjs --owner you@example.com            Show the plan and check it on this computer. Nothing is sent.
node scripts/deploy-cloud.mjs --owner you@example.com --publish  Publish it, after you type "publish".
  --owner   The email address of your Cloudflare sign-in. It also becomes the owner of the service.
  --brain   Who runs the brain: cloudflare (used when you say nothing) or cerebras. Say it at every publish, because each one sets it again.
  --speech  Also connect the Cloudflare listening model. It checks the sentence before a voice is copied. It costs money only when used.
            A brain at Cloudflare uses the same connection, so then it is always there.`;
const NO_OWNER = "Missing: --owner you@example.com, the email address of the Cloudflare sign-in that publishes and owns the service.";

export const TARGET = {
  worker: "bluebox-cloud",
  database: "bluebox-cloud",
  zone: "blueboxphone.com",
  host: "app.blueboxphone.com",
  mailFrom: "codes@blueboxphone.com",
  backup: "bluebox-backup",
};

const SET_BY_HAND = /^(?:STRIPE_|CLOUD_FIND_|CLOUD_SUPPORT_EMAIL$|CLOUD_CALLS_ENABLED$|CLOUD_CARRIER_PRIMARY$)/;

export const ENGINES = {
  CLOUD_VOICE_KIND: "cartesia",
  CLOUD_VOICE_API: "https://api.cartesia.ai",
  CLOUD_BRAIN_API: "https://api.cerebras.ai/v1",
};

const BRAINS = {
  cloudflare: `The brain is gpt-oss-120b at Cloudflare. It needs no key. Cerebras runs the same model at the same price, but says that its pay-as-you-go plan is not for production.
To change over to Cerebras: put its key in as a secret, in apps/cloud: npx wrangler secret put CLOUD_BRAIN_KEY. Then publish with --brain cerebras.`,
  cerebras: `The brain is gpt-oss-120b at Cerebras. Cerebras says that its pay-as-you-go plan is not for production, so ask them for a plan that is.
Its key is a secret: npx wrangler secret put CLOUD_BRAIN_KEY, in apps/cloud. To go back to Cloudflare, publish without --brain.`,
};
const NO_SUCH_BRAIN = `--brain can be ${Object.keys(BRAINS).join(" or ")}.`;
const usesWorkersAi = (speech, brain) => speech || brain === "cloudflare";

const RESOURCES = [
  [`Worker ${TARGET.worker}, with the pages in it`, "$0"],
  ["A timer for it, every five minutes", "$0"],
  [`Database ${TARGET.database} (D1)`, "$0"],
  ["Object class Box (Durable Objects), one small object for each link", "$0"],
  [`Store ${TARGET.backup} (R2), for a copy of the database each day. Free up to 10 GB`, "$0"],
  [`The address ${TARGET.host} with its DNS record and certificate. The website at ${TARGET.zone} is another Worker and stays as it is`, "$0"],
];

const yours = (owner) => [
  "Switch on R2 once: Cloudflare, Storage, R2. It asks for a card and costs nothing up to 10 GB. The daily backup goes there.",
  `Switch on "Always Use HTTPS": Cloudflare, ${TARGET.zone}, SSL/TLS, Edge Certificates. $0.`,
  `Email: Cloudflare, Email Service, Email Sending, Onboard Domain, ${TARGET.zone}. This adds DNS records. $0.`,
  `Your own address ${owner} as a verified destination, so that codes reach you on the free plan. $0.`,
  `One rate limiting rule for ${TARGET.zone}. The numbers are in docs/HOSTING_AND_TIERS.md. $0.`,
  "Before you open sign-ups: the Workers Paid plan, $5 a month for the whole account. The free plan sends codes only to you.",
  "Before you open speaking: an account at Cartesia with a paid plan (the free one copies no voices). You pay it yourself. Then put its key in as a secret, in apps/cloud: npx wrangler secret put CLOUD_VOICE_KEY.",
  "Before people call: one long random secret for the list of numbers that must never be called again, in apps/cloud: openssl rand -hex 32 | npx wrangler secret put CLOUD_NEVER_KEY. Never change it later, or the list is empty.",
  "Before you sell: the two Stripe secrets, the price ids and the support address. The steps are in docs/HOSTING_AND_TIERS.md.",
  `Then open sign-ups, links or speech yourself on https://${TARGET.host}/desk.`,
];

export function deployConfig(base, { owner, accountId, databaseId, placesId, placesName = "bluebox-places", speech = false, brain = "cloudflare" }) {
  const { vars, assets, d1_databases: databases, ...rest } = base;
  return {
    ...rest,
    name: TARGET.worker,
    ...(accountId === undefined ? {} : { account_id: accountId }),
    main: path.join(CLOUD, rest.main),
    assets: { ...assets, directory: PAGES },
    d1_databases: databases
      .map((database) => ({
        ...database,
        ...(database.binding === "DB"
          ? { database_name: TARGET.database, database_id: databaseId }
          : { database_name: placesName, database_id: placesId }),
        migrations_dir: path.join(CLOUD, database.migrations_dir),
      }))
      .filter(({ database_id: id }) => id !== undefined),
    routes: [{ pattern: TARGET.host, custom_domain: true }],
    workers_dev: false,
    preview_urls: false,
    keep_vars: true,
    observability: { logs: { enabled: true, invocation_logs: false } },
    vars: {
      ...Object.fromEntries(Object.entries(vars).filter(([name]) => !SET_BY_HAND.test(name))),
      ...ENGINES,
      CLOUD_BRAIN_KIND: brain,
      CLOUD_PUBLIC_URL: `https://${TARGET.host}`,
      CLOUD_OWNER_EMAIL: owner,
      CLOUD_MAIL_FROM: TARGET.mailFrom,
    },
    ...(usesWorkersAi(speech, brain) ? { ai: { binding: "AI" } } : {}),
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
    ...offer.prices.filter(({ open }) => open).map(({ meter }) => `hosted use, ${meter}`),
  ];
}

function makeStore(inAccount) {
  try {
    if (new RegExp(`\\b${TARGET.backup}\\b`).test(inAccount("r2", "bucket", "list"))) return;
    inAccount("r2", "bucket", "create", TARGET.backup);
  } catch {
    throw new Error(`The store ${TARGET.backup} for the daily backup could not be made, so nothing was published. Switch on R2 once at Cloudflare (Storage, R2). It costs nothing up to 10 GB.`);
  }
}

function wasPublished(said) {
  try {
    const deployments = JSON.parse(said);
    return Array.isArray(deployments) && deployments.length > 0;
  } catch {
    return false;
  }
}

export async function publish({ wrangler, writeConfig, look, ask, say, owner, accountId, speech = false, brain = "cloudflare", commit = "unknown" }) {
  const account = pickAccount(JSON.parse(wrangler(["whoami", "--json"]) || "{}"), owner, accountId);
  const isOnline = wasPublished(wrangler(["deployments", "list", "--name", TARGET.worker, "--json"], { CLOUDFLARE_ACCOUNT_ID: account.id }, true));
  const before = isOnline ? await look() : undefined;
  const openBefore = before === undefined ? [] : whatIsOpen(before);
  say(`Account: ${account.name}, ${account.id}`);
  if (!isOnline) say("The service was never online. Nobody should open its address before it is there: a look too early is remembered for half an hour as an address that is missing.");
  else say(before === undefined ? "The service does not answer at the address yet." : `Open there now: ${openBefore.join(", ") || "nothing"}.`);
  if ((await ask('Type "publish" to put it online: ')) !== "publish") {
    say("Nothing was changed.");
    return false;
  }
  const inAccount = (...args) => wrangler(args, { CLOUDFLARE_ACCOUNT_ID: account.id });
  const findDatabases = () => JSON.parse(inAccount("d1", "list", "--json"));
  let databases = findDatabases();
  const { newestOpenList } = await import("../apps/cloud/places/load/pick.mjs");
  const places = newestOpenList(databases, (args) => inAccount(...args));
  const isOurs = ({ name }) => name === TARGET.database;
  const isNew = !databases.some(isOurs);
  if (isNew) {
    inAccount("d1", "create", TARGET.database);
    databases = findDatabases();
  }
  const databaseId = databases.find(isOurs)?.uuid;
  if (databaseId === undefined) {
    throw new Error("The new database cannot be found, so nothing was published. Run this again.");
  }
  makeStore(inAccount);
  if (places === undefined) {
    say("There is no open list of places (a database bluebox-places-YYYY-MM-DD-N, made by apps/cloud/places/load/load.mjs). So finding a number stays closed, and the service says so.");
  }
  const choices = { owner, accountId: account.id, databaseId, placesId: places?.uuid, placesName: places?.name, speech, brain };
  const config = writeConfig(choices);
  const { bookmark = "none" } = isNew ? {} : JSON.parse(inAccount("d1", "time-travel", "info", TARGET.database, "--json", "--config", config));
  inAccount("d1", "migrations", "apply", "DB", "--remote", "--config", config);
  if (places !== undefined) {
    inAccount("d1", "migrations", "apply", "PLACES", "--remote", "--config", config);
  }
  inAccount("deploy", "--config", config, "--tag", commit, "--message", `Bluebox ${commit}. Database before: ${bookmark}`);

  if (!isOnline) say("It is online. Its address is new, and the record and the certificate for it need some minutes. The first look comes in one minute, and then more of them for five minutes. There is nothing to do meanwhile.");
  const after = isOnline ? await look(PATIENT) : await look(NEW_ADDRESS.times, NEW_ADDRESS.afterMs);
  if (after === undefined) {
    say(`https://${TARGET.host} does not answer yet. A new address needs some minutes for its certificate. Look again: node scripts/cloud.mjs visit`);
    return true;
  }
  const opened = whatIsOpen(after).filter((door) => !openBefore.includes(door));
  if (opened.length > 0) {
    throw new Error(`These opened by themselves: ${opened.join(", ")}. Press "Stop everything" on https://${TARGET.host}/desk now.`);
  }
  say(`Published. Open there now: ${whatIsOpen(after).join(", ") || "nothing"}.`);
  return true;
}

export function say(text) {
  process.stdout.write(`${text}\n`);
}

export function run(command, args, { env = {}, show = false, mayFail = false } = {}) {
  const done = spawnSync(command, args, {
    cwd: CLOUD,
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", ...env },
    stdio: ["ignore", show ? "inherit" : "pipe", mayFail ? "ignore" : "inherit"],
    maxBuffer: MOST_OUTPUT_BYTES,
  });
  if (done.status !== 0 && !mayFail) {
    throw new Error(`This did not work: ${[path.basename(command), ...args.map((arg) => path.basename(arg))].join(" ")}\n${done.stdout ?? ""}`);
  }
  return done.stdout ?? "";
}

const shortly = (words) => (words.length > MOST_SHOWN ? `${words.slice(0, MOST_SHOWN)}...` : words);

export function wrangler(args, env = {}, mayFail = false) {
  say(`> wrangler ${args.map((arg) => shortly(arg.startsWith(ROOT) ? path.relative(ROOT, arg) : arg)).join(" ")}`);
  return run(process.execPath, [path.join(CLOUD, "node_modules/wrangler/bin/wrangler.js"), ...args], {
    env,
    show: !args.includes("--json") && !args.includes("--pipe") && args.at(-1) !== "list",
    mayFail: mayFail || args[0] === "whoami",
  });
}

export function writeConfig(choices) {
  const base = JSON.parse(fs.readFileSync(path.join(CLOUD, "wrangler.jsonc"), "utf8"));
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, `${JSON.stringify(deployConfig(base, choices), null, 2)}\n`);
  return CONFIG;
}

async function lookOnce() {
  try {
    const response = await globalThis.fetch(`https://${TARGET.host}/api/cloud/offer`, {
      signal: globalThis.AbortSignal.timeout(10_000),
    });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

export async function look(times = 1, afterMs = 0) {
  await pause(afterMs);
  for (let time = 1; ; time += 1) {
    const offer = await lookOnce();
    if (offer !== undefined || time >= times) return offer;
    await pause(LOOK_AGAIN_MS);
  }
}

export async function ask(question) {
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

export async function publishFromHere({ owner, brain, speech, isReal }) {
  say(`This publishes the hosted service to the Cloudflare account of ${owner}, and to no other.\n`);
  say("It makes, if they are not there yet:");
  for (const [what, idle] of [...RESOURCES, ...(usesWorkersAi(speech, brain) ? [["Connection to Workers AI, for listening and a brain at Cloudflare, paid only when used", "$0"]] : [])]) {
    say(`  ${idle} a month when idle  ${what}`);
  }
  say("\nIt opens nothing: sign-ups, links, speech and the brain stay closed, and without Stripe keys nothing is for sale.");
  say("Voices come from Cartesia. Without its key it is never asked.");
  say(BRAINS[brain]);
  say(`It never sets a secret. The pages of the program and the service share the address ${TARGET.host}. The website at ${TARGET.zone} does not change, and "node scripts/cloud.mjs take-away" takes the service off again.\n`);
  say("Yours to do:");
  for (const step of yours(owner)) say(`  - ${step}`);

  say("\nChecking on this computer:");
  run("pnpm", ["--dir", ROOT, "build"]);
  const site = verifyConsoleDist(PAGES);
  if (!site.ok) {
    throw new Error(site.errors.join("\n"));
  }
  say(`  The pages are complete, and ${String(site.checkedFiles)} files hold no private data.`);
  const noId = "00000000-0000-0000-0000-000000000000";
  const trial = writeConfig({ owner, databaseId: noId, placesId: noId, speech, brain });
  wrangler(["deploy", "--dry-run", "--config", trial, "--outdir", path.join(CLOUD, ".cache/deploy")]);
  if (!isReal) {
    say("\nThis was a dry run. Nothing was sent.");
    return false;
  }
  const changes = run("git", ["-C", ROOT, "status", "--porcelain"]);
  if (changes !== "") {
    throw new Error("There are changes that are not committed. Commit them first, so that what is online can be found again.");
  }
  const commit = run("git", ["-C", ROOT, "rev-parse", "--short=12", "HEAD"]).trim();
  return publish({ wrangler, writeConfig, look, ask, say, owner, accountId: process.env.CLOUDFLARE_ACCOUNT_ID, speech, brain, commit });
}

export function readOwner(raw) {
  const owner = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner)) {
    throw new Error(NO_OWNER);
  }
  return owner;
}

export function readBrain(brain) {
  if (!Object.hasOwn(BRAINS, brain)) {
    throw new Error(NO_SUCH_BRAIN);
  }
  return brain;
}

async function main(args) {
  const { values: asked } = parseArgs({
    args,
    options: {
      owner: { type: "string", default: "" },
      publish: { type: "boolean" },
      speech: { type: "boolean" },
      brain: { type: "string", default: "cloudflare" },
      help: { type: "boolean" },
    },
  });
  if (asked.help) {
    say(USAGE);
    return;
  }
  const owner = readOwner(asked.owner);
  await publishFromHere({ owner, brain: readBrain(asked.brain), speech: asked.speech === true, isReal: asked.publish === true });
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (cause) {
    process.stderr.write(`${cause instanceof Error ? cause.message : String(cause)}\n`);
    process.exitCode = 1;
  }
}
