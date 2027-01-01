import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { listMayOpen, mayBeSentInto } from "../../gen/cloud__find.ts";
import { listAnswer } from "./pick.mjs";

const NAME = /^bluebox-places-[a-z0-9-]+$/;

export function databaseOf(release) {
  return `bluebox-places-${release.replaceAll(".", "-")}`;
}

export function markOf(list) {
  return createHash("sha256").update(JSON.stringify(list.files)).digest("hex");
}

function readState(folder, list, database) {
  const file = path.join(folder, "sent.json");
  const notes = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const state = notes[database] ?? { mark: markOf(list), sent: {} };
  if (state.mark !== markOf(list)) throw new Error("Another version of this list was sent into this database already. Delete the database at Cloudflare, then send again.");
  return {
    state,
    save: () => {
      fs.writeFileSync(`${file}.part`, JSON.stringify({ ...notes, [database]: state }, null, 2));
      fs.renameSync(`${file}.part`, file);
    },
  };
}

function ask(wrangler, target, sql) {
  const [{ results, success }] = JSON.parse(wrangler(["d1", "execute", ...target, "--json", "--command", sql]));
  if (success === false) throw new Error("Cloudflare did not answer the question.");
  return results;
}

function mustBeChecked(list) {
  if (list.checked?.mark !== markOf(list) || list.checked.wrong.length > 0) throw new Error("This list has not passed its check. Run the step check first.");
}

function arrivedOf(wrangler, target, { table, first, last, rows }) {
  if (rows === 0) return 0;
  const count = (from, id) => `(SELECT count(*) FROM ${from}${id === undefined ? "" : ` WHERE ${id} BETWEEN ${first} AND ${last}`})`;
  const counts = { words: count("words"), areas: count("areas", "id"), places: `min(${count("places", "id")}, ${count("place_words", "rowid")})` };
  return ask(wrangler, target, `SELECT ${counts[table]} AS arrived`)[0].arrived;
}

function mustNotBeOpen(wrangler, target) {
  const answer = listAnswer(wrangler, target);
  if (mayBeSentInto(answer)) return;
  throw new Error(answer === "ListOpen" ? "People search in this list right now, so nothing is sent into it. A new release gets its own database." : "Cloudflare did not say whether this list is open. Nothing was sent. Try again in a few minutes.");
}

// spec/cloud/find.md, "Story: Find a business's number / The list is one month of Overture, and a broken or half loaded one never opens"
export function sendList({ folder, list, database, wrangler, target, say = () => {} }) {
  mustBeChecked(list);
  mustNotBeOpen(wrangler, target);
  const { state, save } = readState(folder, list, database);
  for (const file of list.files) {
    if (state.sent[file.name] !== undefined) continue;
    const isThere = file.table === "tables" && ask(wrangler, target, "SELECT count(*) AS tables FROM sqlite_master WHERE name = 'place_words'")[0].tables > 0;
    if (!isThere) wrangler(["d1", "execute", ...target, "--yes", "--file", path.join(folder, "sql", file.name)]);
    const arrived = file.table === "tables" ? 0 : arrivedOf(wrangler, target, file);
    if (file.table !== "tables" && arrived !== file.rows) throw new Error(`${file.name}: ${arrived} of ${file.rows} rows arrived. Run the step send again.`);
    state.sent[file.name] = arrived;
    save();
    say(Object.keys(state.sent).length, list.files.length);
  }
  return state;
}

// spec/cloud/find.md, "Story: Find a business's number / The list is one month of Overture, and a broken or half loaded one never opens"
export function openList({ folder, list, before, database, wrangler, target, now = Date.now() }) {
  mustBeChecked(list);
  if (list.region !== null) throw new Error("This is only a small region. It never opens.");
  const { state } = readState(folder, list, database);
  const isSent = list.files.every(({ name }) => state.sent[name] !== undefined);
  const counted = isSent ? list.files.filter(({ table }) => table !== "tables").map((file) => ({ ...file, arrived: arrivedOf(wrangler, target, file) })) : [];
  const lost = counted.find(({ arrived, rows }) => arrived !== rows);
  if (lost !== undefined) throw new Error(`The list is not complete: ${lost.arrived} of ${lost.rows} rows of ${lost.name} are in the database. It stays closed. Delete this database at Cloudflare and send again.`);
  const arrived = counted.filter(({ table }) => table === "places").reduce((sum, each) => sum + each.arrived, 0);
  if (!isSent || !listMayOpen(list.places, Math.min(...Object.values(list.states)), arrived, before?.places ?? 0)) throw new Error("The list is not complete, so it stays closed. Run the step send again.");
  ask(wrangler, target, `INSERT OR IGNORE INTO list (id, release, loaded_at) VALUES (1, '${list.release}', ${now})`);
  if (ask(wrangler, target, "SELECT release FROM list WHERE id = 1")[0]?.release !== list.release) throw new Error("The list did not open.");
}

export function closeList({ wrangler, target }) {
  ask(wrangler, target, "DELETE FROM list");
  if (ask(wrangler, target, "SELECT release FROM list WHERE id = 1").length > 0) throw new Error("The list did not close.");
}

export function idOf({ wrangler, name }) {
  return JSON.parse(wrangler(["d1", "list", "--json"])).find((database) => database.name === name)?.uuid;
}

export function makeDatabase({ wrangler, name }) {
  if (!NAME.test(name)) throw new Error("The name of the database must begin with bluebox-places-");
  const there = idOf({ wrangler, name });
  if (there !== undefined) return there;
  wrangler(["d1", "create", name]);
  const made = idOf({ wrangler, name });
  if (made === undefined) throw new Error("The new database cannot be found. Run this again.");
  return made;
}
