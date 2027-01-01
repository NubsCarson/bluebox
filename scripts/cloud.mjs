import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { OUR_COLUMNS, SIGN_EVERYBODY_OUT, rowsAsCommands } from "../apps/cloud/src/watch/dump.ts";
import { whatIsMissing } from "../apps/cloud/src/watch/needs.ts";
import { readRedirects, visit } from "./cloud-visit.mjs";
import { SITE, TARGET, ask, look, pickAccount, publishFromHere, readBrain, readOwner, say, whatIsOpen, wrangler, writeConfig } from "./deploy-cloud.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLOUD = path.join(ROOT, "apps/cloud");
const CACHE = path.join(CLOUD, ".cache");
const OWNER_FILE = path.join(CACHE, "owner.txt");
const REDIRECTS = path.join(SITE, "_redirects");
const ADDRESS = `https://${TARGET.host}`;
const STORE = ["--remote"];
const NOT_OPEN_YET = "The service does not answer at its address.";
const DAY_MS = 86_400_000;
const STRIPE_LOOKS_BACK_MS = 7 * DAY_MS;

const USAGE = `node scripts/cloud.mjs COMMAND --owner you@example.com     (say --owner once, after that it is remembered)

  plan       Look at what publishing would do, and check it on this computer. Sends nothing.
  publish    Put this version online. The older website is replaced in one moment.
  visit      Walk the way of a stranger, without paying. With --as somebody@example.com it also signs in; you type the code from the mail.
  check      Say which secrets and settings are still missing, by name.

  stop       Stop everything, in seconds. Money, cards and accounts stay as they are.
  go-on      Let work go on again.
  back       Go back to the version that was online before. The database stays as it is. --to ID picks another one.
  old-site   Show the older website again. Messages from Stripe still arrive.

  backup     Make a copy of the database within five minutes, besides the daily one.
  backups    List the copies.
  restore    Bring the database back.  --at 2026-12-31T08:00:00Z  as it was at that moment, up to 30 days ago.
                                       --from 2026-12-31T0900     from a copy, when the database itself is gone.
             What people deleted, switched off or stopped since then stays so. --exactly leaves that out.`;

function rowsOf(answer) {
  const said = JSON.parse(answer);
  return (Array.isArray(said) ? said : [said]).flatMap(({ results = [] }) => results);
}

const flagsOf = ({ flags, config }) => [...flags, "--config", config];

export function askDatabase(tools, command, where) {
  return rowsOf(tools.wrangler(["d1", "execute", where.database, ...flagsOf(where), "--json", "--command", command]));
}

function runFile(tools, text, where) {
  const file = path.join(tools.folder ?? CACHE, "commands.sql");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode: 0o600 });
  try {
    tools.wrangler(["d1", "execute", where.database, ...flagsOf(where), "--json", "--yes", "--file", file]);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

async function sure({ ask: question }, word, what) {
  return (await question(`${what}\nType "${word}" to do it: `)) === word;
}

export function stop(tools, where) {
  const began = Date.now();
  const [desk] = askDatabase(tools, "UPDATE desk SET stopped = 1 WHERE id = 1 RETURNING stopped", where);
  if (desk?.stopped !== 1) throw new Error('This did not work. Press "Stop everything" on the owner page, now.');
  tools.say(`Stopped after ${Math.round((Date.now() - began) / 1000)} seconds. The next job of every customer is refused, and nobody new gets in.`);
  tools.say("A sentence that is being spoken right now still ends, at most 55 seconds. A call that is running says goodbye and hangs up.");
  tools.say("Money, cards and accounts are as they were. Stripe goes on charging the monthly plans.");
  tools.say("To let work go on: node scripts/cloud.mjs go-on");
}

export async function goOn(tools, where) {
  if (!(await sure(tools, "go on", "This lets work go on. What was open before is open again."))) return;
  askDatabase(tools, "UPDATE desk SET stopped = 0 WHERE id = 1 RETURNING stopped", where);
  tools.say("Work goes on.");
}

function versionsOnline({ wrangler: run_ }) {
  const deployments = JSON.parse(run_(["deployments", "list", "--name", TARGET.worker, "--json"]));
  const versions = JSON.parse(run_(["versions", "list", "--name", TARGET.worker, "--json"]));
  const tags = new Map(versions.map(({ id, annotations }) => [id, annotations?.["workers/tag"]]));
  return deployments.map(({ created_on: at, versions: parts }) => ({ at, id: parts[0].version_id, tag: tags.get(parts[0].version_id) }));
}

export function versionBefore(online) {
  const live = online.at(-1);
  const first = online.findIndex(({ id }) => id === live?.id);
  const codeAt = (place) => online.slice(0, place + 1).findLast(({ tag }) => tag !== undefined)?.tag;
  const code = codeAt(first);
  let start = first;
  while (start > 0 && online[start].tag === undefined) start -= 1;
  while (start > 0 && codeAt(start - 1) === code) start -= 1;
  const before = online[start - 1];
  return live === undefined || before === undefined ? undefined : { live: { ...live, tag: code }, before: { ...before, tag: codeAt(start - 1) }, published: online[start].at };
}

export async function goBack(tools, { to } = {}) {
  const online = versionsOnline(tools);
  const found = versionBefore(online);
  if (to === undefined && found === undefined) {
    throw new Error("There is no older version of the service. To show the older website again: node scripts/cloud.mjs old-site");
  }
  const target = to ?? found.before.id;
  tools.say(found === undefined ? `Going to ${target}.` : `Online now: ${found.live.tag ?? found.live.id}, since ${found.published}.\nBefore that: ${found.before.tag ?? found.before.id}.`);
  tools.say("The database stays as it is. Each change to it only adds something, so the older version works with it, and no payment gets lost.");
  if (!(await sure(tools, "back", "This puts the older version online, for everybody, at once."))) return false;
  tools.wrangler(["rollback", target, "--name", TARGET.worker, "--yes", "--message", `Back from ${found?.live.tag ?? "another version"}`]);
  const offer = await tools.look(5);
  tools.say(offer === undefined ? `${NOT_OPEN_YET} Look at it yourself: ${ADDRESS}` : `The older version is online. Open now: ${whatIsOpen(offer).join(", ") || "nothing"}.`);
  if (found !== undefined) {
    tools.say(`Only if the newer version damaged data: node scripts/cloud.mjs restore --at ${found.published}`);
  }
  return true;
}

export async function showOldSite(tools, choices) {
  tools.say("The pages, the accounts and the keys are not reachable then, and calls do not work. Messages from Stripe still arrive, and nothing is deleted.");
  if (!(await sure(tools, "old site", `This shows the older website at ${TARGET.host} again.`))) return false;
  tools.wrangler(["triggers", "deploy", "--config", tools.writeConfig({ ...choices, shows: "/stripe/*" })]);
  tools.wrangler(["delete", "--name", TARGET.www, "--force"]);
  tools.say("Done. To show the service again: node scripts/cloud.mjs publish");
  return true;
}

const IS_SECRET = /_KEY$|^STRIPE_WEBHOOK_SECRET$/;
const IS_CONNECTION = { AI: "publish again, it is connected then", PLACES: "load the list of places (node apps/cloud/places/load/load.mjs), then publish again", BACKUP: "publish again, it is made then" };

function howToSet(name) {
  if (IS_SECRET.test(name)) return `in apps/cloud: npx wrangler secret put ${name} --name ${TARGET.worker}`;
  return IS_CONNECTION[name] ?? `Cloudflare, Workers, ${TARGET.worker}, Settings, Variables: ${name}`;
}

export function check({ wrangler: run_, say: tell }) {
  const live = JSON.parse(run_(["deployments", "list", "--name", TARGET.worker, "--json"])).at(-1)?.versions[0]?.version_id;
  if (live === undefined) throw new Error("Nothing is published yet.");
  const { resources } = JSON.parse(run_(["versions", "view", live, "--name", TARGET.worker, "--json"]));
  const settings = Object.fromEntries(resources.bindings.map(({ name, type, text }) => [name, type === "plain_text" ? text : "set"]));
  const missing = whatIsMissing(settings);
  tell(missing.length === 0 ? "Nothing is missing." : "Not set up yet:");
  for (const { door, names } of missing) {
    tell(`  ${door}`);
    for (const name of names) tell(`    ${name}: ${howToSet(name)}`);
  }
  tell("This looks only at the names. If a key is right, the service finds out when it uses it, and tells you.");
  return missing;
}

export function backupNow(tools, where) {
  askDatabase(tools, "UPDATE watch SET backup_day = 0 WHERE id = 1 RETURNING id", where);
  tools.say("A copy is made within five minutes. The owner page shows when it is there.");
}

function readStore(tools, key, store = STORE) {
  return tools.wrangler(["r2", "object", "get", `${TARGET.backup}/${key}`, ...store, "--pipe"]);
}

export function backups(tools, store = STORE) {
  const folders = JSON.parse(readStore(tools, "backups.json", store));
  tools.say(folders.length === 0 ? "There is no copy yet." : folders.map((folder) => `  ${folder}`).join("\n"));
  return folders;
}

const SINCE = {
  accounts: "created_at", projects: "created_at", customers: undefined, orders: "created_at", passkeys: "created_at",
  api_keys: "created_at", links: "created_at", voices: "created_at", line: undefined, never_call: "added_at", never_said: "added_at", took_away: "at",
};

const THE_LINE = "the line";

const removals = (since) => ({
  "accounts closed": `SELECT 'UPDATE accounts SET email = NULL, closed_at = ' || closed_at || ', email_mark = ' || quote(email_mark) || ' WHERE id = ' || quote(id) || ';' AS command FROM accounts WHERE closed_at >= ${since}`,
  "passkeys removed": `SELECT 'UPDATE passkeys SET name = ' || quote(name) || ', public_key = ' || quote(public_key) || ', removed_at = ' || removed_at || ' WHERE id = ' || quote(id) || ';' AS command FROM passkeys WHERE removed_at >= ${since}`,
  "keys removed": `SELECT 'UPDATE api_keys SET name = ' || quote(name) || ', removed_at = ' || removed_at || ' WHERE id = ' || quote(id) || ';' AS command FROM api_keys WHERE removed_at >= ${since}`,
  "links removed": `SELECT 'UPDATE links SET name = '''', code_hash = NULL, code_expires_at = NULL, key_hash = NULL, removed_at = ' || removed_at || ' WHERE id = ' || quote(id) || ';' AS command FROM links WHERE removed_at >= ${since}`,
  [THE_LINE]: "SELECT 'DELETE FROM line;' AS command",
  "voices removed": `SELECT 'UPDATE voices SET name = ' || quote(name) || ', removed_at = ' || removed_at || ', provider_gone_at = ' || quote(provider_gone_at) || ' WHERE id = ' || quote(id) || ';' AS command FROM voices WHERE removed_at >= ${since} OR provider_gone_at >= ${since}`,
});

const NEW_ONES = {
  never_call: "numbers that are never called again", never_said: "words of somebody who wants no calls", took_away: "mailboxes that want no mail",
};

const NOT_A_SETTING = new Set(["id", "stopped", "day", "day_total"]);
const MAY_NOT_WORK = "(json_extract(state, '$.frozen') = 1 OR json_extract(state, '$.stopped') = 1)";
const KEEP_IS_OFF = "UPDATE keep_going SET is_on = 0, asked = 0, ask_id = NULL, ask_card = NULL, ask_bill = NULL, asked_at = 0;";
const WHAT_NOBODY_KNOWS = [
  '"Keep going when I run out" is switched off for everybody, because nobody knows who switched it off since then. Tell your customers that they can switch it on again.',
  `Accounts that were put on hold since then, or stopped by their person, are free again. Look at ${ADDRESS}/desk before you say go-on.`,
];

const yesOrNo = (name) => `json(' || quote(iif(json_extract(state, '$.${name}'), 'true', 'false')) || ')`;
const ABOUT_WALLETS = [
  `SELECT 'INSERT OR IGNORE INTO wallets (account_id, state, seq) VALUES (' || quote(account_id) || ', ' || quote(json_set(state, '$.payments', json('[]'), '$.holds', json('[]'), '$.used', 0, '$.dayTotal', 0)) || ', 1);' AS command FROM wallets WHERE ${MAY_NOT_WORK}`,
  `SELECT 'INSERT OR IGNORE INTO wallet_lines (account_id, seq, kind, at, day) VALUES (' || quote(account_id) || ', 1, ''setting'', unixepoch(), unixepoch() / 86400);' AS command FROM wallets WHERE ${MAY_NOT_WORK}`,
  `SELECT 'UPDATE wallets SET state = json_set(state, ''$.frozen'', ${yesOrNo("frozen")}, ''$.stopped'', ${yesOrNo("stopped")}, ''$.dayLimit'', ' || json_extract(state, '$.dayLimit') || ') WHERE account_id = ' || quote(account_id) || ';' AS command
    FROM wallets WHERE json_type(state, '$.frozen') IS NOT NULL AND json_type(state, '$.stopped') IS NOT NULL AND json_type(state, '$.dayLimit') = 'integer'`,
];

const AFTERWARDS = `${SIGN_EVERYBODY_OUT}
UPDATE desk SET stopped = 1 WHERE id = 1;
UPDATE stripe_state SET compared_day = 0 WHERE id = 1;
UPDATE watch SET books_day = 0, looked_at = 0 WHERE id = 1;
UPDATE projects SET name = '' WHERE account_id IN (SELECT id FROM accounts WHERE closed_at IS NOT NULL);`;

function whatChangedSince(tools, since, where) {
  const commandsOf = (command) => askDatabase(tools, command, where).map((row) => row.command);
  const gone = Object.entries(removals(since)).map(([what, command]) => ({ what, commands: commandsOf(command) }));
  const columns = askDatabase(tools, OUR_COLUMNS, where);
  const came = Object.entries(SINCE).map(([table, at]) => {
    const own = columns.filter(({ tableName }) => tableName === table);
    return { table, commands: commandsOf(`SELECT ${rowsAsCommands(table, own, "INSERT OR IGNORE")} AS command FROM ${table} WHERE ${at === undefined ? "1" : `${at} >= ${since}`}`) };
  });
  const [{ used }] = askDatabase(tools, `SELECT COALESCE(SUM(amount), 0) AS used FROM wallet_lines WHERE kind = 'finish' AND at >= ${since}`, where);
  return { gone, came, used, chosen: whatPeopleChose(tools, columns, commandsOf, where) };
}

function whatPeopleChose(tools, columns, commandsOf, where) {
  const of = (table) => columns.filter(({ tableName }) => tableName === table);
  const keep = commandsOf(`SELECT ${rowsAsCommands("keep_going", of("keep_going"))} AS command FROM keep_going`);
  const settings = of("desk").map(({ name }) => name).filter((name) => !NOT_A_SETTING.has(name));
  const desk = commandsOf(`SELECT 'UPDATE desk SET ' || ${settings.map((name) => `'${name} = ' || quote(${name})`).join(" || ', ' || ")} || ' WHERE id = 1;' AS command FROM desk`);
  const [{ goesOn, mayNotWork }] = askDatabase(tools, `SELECT (SELECT COUNT(*) FROM keep_going WHERE is_on = 1) AS goesOn, (SELECT COUNT(*) FROM wallets WHERE ${MAY_NOT_WORK}) AS mayNotWork`, where);
  return { goesOn, mayNotWork, commands: ["DELETE FROM keep_going;", ...keep, ...ABOUT_WALLETS.flatMap(commandsOf), ...desk] };
}

function travel({ wrangler: run_ }, at, where) {
  const { previous_bookmark: undo } = JSON.parse(run_(["d1", "time-travel", "restore", where.database, "--timestamp", at, "--json", "--config", where.config]));
  return undo;
}

export async function restoreAt(tools, { at, exactly = false }, where) {
  const moment = Date.parse(at);
  if (Number.isNaN(moment) || !/(?:Z|[+-]\d\d:\d\d)$/.test(at) || moment > Date.now() || moment < Date.now() - 30 * DAY_MS) {
    throw new Error("--at needs a moment in the last 30 days with its time zone, for example 2026-12-31T08:00:00Z");
  }
  const since = Math.floor(moment / 1000);
  const changed = exactly ? { gone: [], came: [], used: 0, chosen: { commands: [KEEP_IS_OFF] } } : whatChangedSince(tools, since, where);
  tools.say(`This brings the whole database back to ${new Date(moment).toISOString()}.`);
  for (const { what, commands } of changed.gone) if (commands.length > 0 && what !== THE_LINE) tools.say(`  ${what} since then: ${commands.length}. They stay ${what.split(" ")[1]}.`);
  for (const { table, commands } of changed.came) if (commands.length > 0 && SINCE[table] !== undefined) tools.say(`  new ${NEW_ONES[table] ?? table.replace("_", " ")} since then: ${commands.length}. They are kept.`);
  if (exactly) for (const words of ["With --exactly. What people deleted since then comes back. Do that only if the deleting itself was the damage.", ...WHAT_NOBODY_KNOWS]) tools.say(`  ${words}`);
  else {
    tools.say(`  Customers used $${(changed.used / 1_000_000).toFixed(2)} since then. They get it back.`);
    tools.say(`  "Keep going when I run out" stays as people have it now, on for ${changed.chosen.goesOn}, and what it added this month still counts.`);
    tools.say(`  Accounts on hold, or stopped by their person: ${changed.chosen.mayNotWork}. They stay so. The switches and limits on ${ADDRESS}/desk stay as they are now, too.`);
  }
  tools.say("  Payments since then are read again from Stripe by themselves, within ten minutes.");
  if (moment < Date.now() - STRIPE_LOOKS_BACK_MS) tools.say("  WARNING: only the payments of the last seven days are read again by themselves. Look up older ones in Stripe.");
  tools.say("  Everybody signs in again. Everything stays stopped until you say go-on.");
  if (!(await sure(tools, "restore", "It takes a minute or two, and nobody can work in that time."))) return false;
  stop(tools, where);
  const undo = (tools.travel ?? travel)(tools, at, where);
  tools.say(`To undo this: npx wrangler d1 time-travel restore ${TARGET.database} --bookmark=${undo}`);
  tools.wrangler(["d1", "migrations", "apply", "DB", ...flagsOf(where)]);
  const kept = [...changed.gone, ...changed.came, changed.chosen].flatMap(({ commands }) => commands);
  runFile(tools, ["PRAGMA defer_foreign_keys = true;", ...kept, AFTERWARDS].join("\n"), where);
  tools.say(`The database is back, and everything is stopped. Wait ten minutes for the payments, look at ${ADDRESS}/desk, then: node scripts/cloud.mjs go-on`);
  return true;
}

export async function restoreFrom(tools, { from }, whereNow, store = STORE) {
  if (!/^\d{4}-\d\d-\d\dT\d{4}$/.test(from)) throw new Error("--from needs the name of a copy. To see them: node scripts/cloud.mjs backups");
  const old = whereNow();
  if (old !== undefined) {
    const [{ count }] = askDatabase(tools, "SELECT COUNT(*) AS count FROM sqlite_master WHERE name = 'accounts'", old);
    if (count > 0) throw new Error("There is a database with accounts in it. A copy goes only into an empty one. To go back in time: node scripts/cloud.mjs restore --at MOMENT");
  }
  const { pieces, rows, at } = JSON.parse(readStore(tools, `${from}/list.json`, store));
  tools.say(`This fills an empty database with the copy of ${new Date(at * 1000).toISOString()}: ${rows.accounts} accounts, ${rows.payments} payments, ${rows.voices} voices.`);
  tools.say("What happened after that copy is lost. A key, a voice or an account that was removed after it is back, so tell your customers.");
  for (const words of WHAT_NOBODY_KNOWS) tools.say(words);
  if (!(await sure(tools, "restore", "It takes some minutes."))) return false;
  if (old === undefined) tools.wrangler(["d1", "create", TARGET.database]);
  const where = old ?? whereNow();
  runFile(tools, pieces.map((piece) => readStore(tools, `${from}/${piece}`, store)).join("\n"), where);
  const [found] = askDatabase(tools, `SELECT ${Object.keys(rows).map((table) => `(SELECT COUNT(*) FROM "${table}") AS "${table}"`).join(", ")}`, where);
  const short = Object.entries(rows).filter(([table, count]) => (table === "wallet_lines" ? found[table] > count : found[table] !== count));
  if (short.length > 0) throw new Error(`The copy did not arrive whole: ${short.map(([table, count]) => `${table} has ${found[table]} of ${count}`).join(", ")}. Nothing uses it yet.`);
  runFile(tools, `${KEEP_IS_OFF}\n${AFTERWARDS}`, where);
  tools.say("The database is filled, and everything is stopped. Now connect the service to it: node scripts/cloud.mjs publish. Then: node scripts/cloud.mjs go-on");
  return true;
}

function remembered() {
  return fs.existsSync(OWNER_FILE) ? fs.readFileSync(OWNER_FILE, "utf8").trim() : "";
}

function databasesOf(run_) {
  return new Map(JSON.parse(run_(["d1", "list", "--json"])).map(({ name, uuid }) => [name, uuid]));
}

async function main(args) {
  const { values: asked, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      owner: { type: "string" }, brain: { type: "string", default: "cloudflare" }, as: { type: "string" }, to: { type: "string" },
      at: { type: "string" }, from: { type: "string" }, exactly: { type: "boolean" }, help: { type: "boolean" },
    },
  });
  const [command] = positionals;
  if (asked.help || command === undefined) return say(USAGE);
  if (command === "visit") {
    const readCode = () => ask(`Type the code from the mail to ${asked.as}: `);
    const isGood = await visit({ at: ADDRESS, say, redirects: readRedirects(REDIRECTS), email: asked.as?.trim().toLowerCase(), readCode });
    process.exitCode = isGood ? 0 : 1;
    return undefined;
  }
  const owner = readOwner(asked.owner ?? remembered());
  const choices = { owner, brain: readBrain(asked.brain), speech: true };
  if (command === "plan" || command === "publish") {
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(OWNER_FILE, `${owner}\n`);
    if (await publishFromHere({ ...choices, isReal: command === "publish" })) {
      say("\nThe way of a stranger, without paying:");
      await visit({ at: ADDRESS, say, redirects: readRedirects(REDIRECTS) });
    }
    return undefined;
  }
  const account = pickAccount(JSON.parse(wrangler(["whoami", "--json"]) || "{}"), owner, process.env.CLOUDFLARE_ACCOUNT_ID);
  const inAccount = (words) => wrangler(words, { CLOUDFLARE_ACCOUNT_ID: account.id });
  const tools = { wrangler: inAccount, writeConfig, look, ask, say };
  const choicesNow = () => {
    const databases = databasesOf(inAccount);
    return { ...choices, accountId: account.id, databaseId: databases.get(TARGET.database) };
  };
  const whereNow = () => {
    const now = choicesNow();
    return now.databaseId === undefined ? undefined : { database: TARGET.database, flags: ["--remote"], config: writeConfig(now) };
  };
  const whereItIs = () => {
    const where = whereNow();
    if (where === undefined) throw new Error("There is no database yet. Publish first, or bring back a copy: node scripts/cloud.mjs restore --from COPY");
    return where;
  };
  const work = {
    stop: () => stop(tools, whereItIs()),
    "go-on": () => goOn(tools, whereItIs()),
    back: () => goBack(tools, { to: asked.to }),
    "old-site": () => showOldSite(tools, choicesNow()),
    check: () => check(tools),
    backup: () => backupNow(tools, whereItIs()),
    backups: () => backups(tools),
    restore: () => {
      if ((asked.at === undefined) === (asked.from === undefined)) throw new Error("Say --at MOMENT or --from COPY.");
      return asked.at === undefined
        ? restoreFrom(tools, { from: asked.from }, whereNow)
        : restoreAt(tools, { at: asked.at, exactly: asked.exactly === true }, whereItIs());
    },
  };
  if (!Object.hasOwn(work, command)) throw new Error(`There is no command "${command}".\n\n${USAGE}`);
  return work[command]();
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (cause) {
    process.stderr.write(`${cause instanceof Error ? cause.message : String(cause)}\n`);
    process.exitCode = 1;
  }
}
