import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isTheNumberOfAFarm, isTheirUsualNumber, leastSure, sureInList } from "../../gen/cloud__find.ts";
import { companyNamedAlone } from "../../src/find/companies.ts";
import { officeCalled } from "../../src/find/offices.ts";
import { tokensOf } from "../../src/find/words.ts";
import { readGroup } from "./release.mjs";
import { LICENSES, areaOf, belongsTo, hasNumber, isAHelplineOfSomebodyElse, isBetter, isClosed, isDouble, isSight, isTollFree, isTradeOfFarms, mostSharedWord, kindOf, nameOf, notABusiness, numberOf, stateOf, streetOf, suppliersOf, townOf, zipOf } from "./rules.mjs";

const CLOUD = path.resolve(import.meta.dirname, "../..");
const RULES = ["places/load/rules.mjs", "places/load/people.mjs", "places/load/stage.mjs", "src/find/words.ts", "src/find/emergency.ts", "src/find/offer.ts", "src/find/companies.ts", "src/find/area-codes.ts", "gen/cloud__find.ts"];
const TABLES = `
  CREATE TABLE IF NOT EXISTS made_with (mark TEXT PRIMARY KEY) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS taken (part TEXT PRIMARY KEY, rows INTEGER NOT NULL, left_out TEXT NOT NULL, sources TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS found (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, say TEXT NOT NULL, kind TEXT NOT NULL, street TEXT NOT NULL, town TEXT NOT NULL,
    state TEXT NOT NULL, zip TEXT NOT NULL, phone TEXT NOT NULL, raw_sure INTEGER NOT NULL, suppliers INTEGER NOT NULL, open INTEGER NOT NULL,
    lat REAL NOT NULL, lon REAL NOT NULL, sure INTEGER, why_out TEXT
  );
  CREATE TABLE IF NOT EXISTS sights (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, say TEXT NOT NULL, town TEXT NOT NULL, state TEXT NOT NULL, sure INTEGER NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL
  );
`;
const ROWS_IN_A_PART = 100_000;
const LEAST_SURE_SIGHT = 77;
const FEWEST_TO_JUDGE = 20;
const COMMON_SHARE = 0.05;
const WINDOW = 0.0025;
const NEIGHBORHOOD = 2;
const DISTRICT = 10;
const FEWEST_NAMES_OF_A_FARM = 4;

function markOfTheRules(region) {
  const mark = createHash("sha256").update(JSON.stringify(region ?? null));
  for (const name of RULES) mark.update(fs.readFileSync(path.join(CLOUD, name)));
  return mark.digest("hex");
}

export function openStage(folder, region) {
  const db = new DatabaseSync(path.join(folder, "stage.sqlite"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -400000; PRAGMA temp_store = FILE;");
  db.exec(TABLES);
  const mark = markOfTheRules(region);
  const { mark: before } = db.prepare("SELECT mark FROM made_with").get() ?? {};
  if (before !== mark) {
    db.exec("DROP TABLE taken; DROP TABLE found; DROP TABLE sights; DELETE FROM made_with;");
    db.exec(TABLES);
    db.prepare("INSERT INTO made_with (mark) VALUES (?)").run(mark);
  }
  return db;
}

export function inOneGo(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function count(counts, what, more = 1) {
  counts[what] = (counts[what] ?? 0) + more;
}

function judge(columns, at, box) {
  const [lat, lon] = [columns.lat[at], columns.lon[at]];
  const [west, south, east, north] = box;
  if (lat === null || lon === null || lat < south || lat > north || lon < west || lon > east) return { why: "outside the region" };
  const state = stateOf(columns.states[at][0]);
  if (state === undefined || (columns.countries[at][0] ?? "US") !== "US") return { why: "not in the fifty states or Washington, D.C." };
  if (columns.licenses[at].some((license) => !LICENSES.has(license))) return { why: "under a license nobody has read" };
  if (isClosed(columns.status[at], columns.name[at] ?? "")) return { why: "closed" };
  const name = nameOf(columns.name[at]);
  const say = tokensOf(name).join(" ");
  if (say === "") return { why: "without a name" };
  const basic = columns.basic[at];
  const place = { name, say, state, lat, lon, town: townOf(columns.towns[at][0], state), sure: Math.round((columns.sure[at] ?? 0) * 100) };
  const sight = place.sure >= LEAST_SURE_SIGHT && isSight(basic, columns.kinds[at], say) ? place : undefined;
  if (!hasNumber(columns.phones[at])) return { why: "without a number", sight };
  const isOpen = columns.status[at] === "open";
  const kind = kindOf(basic, columns.kinds[at]);
  const nothing = notABusiness(name, basic, isOpen, kind);
  if (nothing !== undefined) return { why: nothing, sight };
  const phone = numberOf(columns.phones[at], [columns.name[at], name], kind, state);
  if (phone === undefined) return { why: "for emergencies, foreign or premium-rate", sight };
  if (isAHelplineOfSomebodyElse(columns.name[at], phone, state, columns.websites[at])) return { why: "a helpline that may be false", sight };
  if (place.sure < leastSure) return { why: "too doubtful", sight };
  const about = { kind, phone, isOpen, street: streetOf(columns.streets[at][0]), zip: zipOf(columns.zips[at][0]), suppliers: suppliersOf(columns.sources[at]) };
  return { found: { ...place, ...about }, sight };
}

export function takeGroup(db, open, group) {
  if (db.prepare("SELECT 1 FROM taken WHERE part = ?").get(group.id) !== undefined) return false;
  if (group.rows >= ROWS_IN_A_PART) throw new Error(`${group.id} is bigger than this loader expects.`);
  const columns = readGroup(open, group);
  const leftOut = {};
  const sources = {};
  const putFound = db.prepare(`INSERT INTO found (id, name, say, kind, street, town, state, zip, phone, raw_sure, suppliers, open, lat, lon)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const putSight = db.prepare("INSERT INTO sights (id, name, say, town, state, sure, lat, lon) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  inOneGo(db, () => {
    for (let at = 0; at < group.rows; at += 1) {
      const id = group.order * ROWS_IN_A_PART + at;
      const { why, found, sight } = judge(columns, at, open.box);
      if (why !== undefined) count(leftOut, why);
      if (sight !== undefined) putSight.run(id, sight.name, sight.say, sight.town, sight.state, sight.sure, sight.lat, sight.lon);
      if (found !== undefined) {
        const { name, say, kind, street, town, state, zip, phone, sure, suppliers, isOpen, lat, lon } = found;
        putFound.run(id, name, say, kind, street, town, state, zip, phone, sure, suppliers, isOpen ? 1 : 0, lat, lon);
        for (const source of new Set(columns.sources[at])) count(sources, source);
      }
    }
    db.prepare("INSERT INTO taken (part, rows, left_out, sources) VALUES (?, ?, ?, ?)").run(group.id, group.rows, JSON.stringify(leftOut), JSON.stringify(sources));
  });
  return true;
}

function sharesOf(db, what, cells) {
  const shares = new Map();
  const cell = `CAST((lat + 90) * ${cells} AS INTEGER) * 10000 + CAST((lon + 180) * ${cells} AS INTEGER)`;
  for (const { spot, word, amount } of db.prepare(`SELECT ${cell} AS spot, ${what} AS word, count(*) AS amount FROM found GROUP BY 1, 2`).iterate()) {
    const here = shares.get(spot) ?? { all: 0, words: new Map() };
    here.all += amount;
    here.words.set(word, amount);
    shares.set(spot, here);
  }
  return ({ lat, lon }, word) => {
    const here = shares.get(Math.trunc((lat + 90) * cells) * 10_000 + Math.trunc((lon + 180) * cells));
    return { isJudged: here.all >= FEWEST_TO_JUDGE, isCommon: (here.words.get(word) ?? 0) / here.all >= COMMON_SHARE };
  };
}

// spec/cloud/find.md, "Story: Find a business's number / The list is one month of Overture, and a broken or half loaded one never opens"
function weigh(db) {
  const codes = sharesOf(db, "substr(phone, 3, 3)", NEIGHBORHOOD);
  const states = sharesOf(db, "state", DISTRICT);
  const say = db.prepare("UPDATE found SET sure = ?, why_out = ? WHERE id = ?");
  const page = db.prepare("SELECT id, name, kind, phone, state, raw_sure AS rawSure, suppliers, open, lat, lon FROM found WHERE id > ? ORDER BY id LIMIT 50000");
  for (let rows = page.all(-1); rows.length > 0; rows = page.all(rows.at(-1).id)) {
    inOneGo(db, () => {
      for (const row of rows) {
        const around = states(row, row.state);
        const code = codes(row, areaOf(row.phone));
        const isLocal = isTollFree(row.phone) ? !isTradeOfFarms(row.name, row.kind) : belongsTo(row.phone, row.state) || (code.isJudged && code.isCommon);
        const sure = sureInList(row.rawSure, false, row.open === 1 || row.suppliers > 1, isLocal);
        const isElsewhere = around.isJudged && !around.isCommon;
        say.run(sure, isElsewhere ? "its address is in another state" : sure === 0 ? "too doubtful without a second word" : null, row.id);
      }
    });
  }
}

function dropDoubles(db, by) {
  const out = new Set();
  let window = [];
  const rows = db.prepare(`SELECT id, say, phone, street, sure, open, suppliers, lat, lon FROM found WHERE why_out IS NULL ORDER BY ${by}, lat, id`);
  for (const row of rows.iterate()) {
    window = window.filter((other) => other[by] === row[by] && row.lat - other.lat <= WINDOW);
    let stays = true;
    for (const other of window) {
      if (!isDouble(other, row)) continue;
      if (isBetter(other, row)) {
        stays = false;
        out.add(row.id);
        break;
      }
      out.add(other.id);
    }
    window = window.filter(({ id }) => !out.has(id));
    if (stays) window.push(row);
  }
  const say = db.prepare("UPDATE found SET why_out = 'a double' WHERE id = ?");
  inOneGo(db, () => {
    for (const id of out) say.run(id);
  });
  return out.size;
}

// spec/cloud/find.md, "Story: Find a business's number / The list is one month of Overture, and a broken or half loaded one never opens"
function dropFarms(db) {
  const carrying = new Map();
  for (const { id, name, kind, phone, town } of db.prepare("SELECT id, name, kind, phone, town FROM found WHERE why_out IS NULL").iterate()) {
    if (isTradeOfFarms(name, kind)) carrying.set(phone, [...(carrying.get(phone) ?? []), { id, name, town }]);
  }
  const say = db.prepare("UPDATE found SET why_out = 'one number under many invented names' WHERE id = ?");
  inOneGo(db, () => {
    for (const entries of carrying.values()) {
      if (entries.length < FEWEST_NAMES_OF_A_FARM) continue;
      const { names, sharing } = mostSharedWord(entries);
      if (isTheNumberOfAFarm(names, sharing)) for (const { id } of entries) say.run(id);
    }
  });
}

// spec/cloud/find.md, "Story: Find a business's number / A public office is shown only as the office itself, and otherwise its own website is named"
function whoseNumber(name, kind, state) {
  const company = companyNamedAlone(name);
  if (company?.isTravel === true) return company.id;
  const office = officeCalled(name, kind);
  return office === undefined ? undefined : `${office.id}${office.isOfAState ? ` of ${state}` : ""}`;
}

// spec/cloud/find.md, "Story: Find a business's number / The helpline of a known company is shown only with a local number and their own website, and otherwise nobody else is shown"
function dropFalseNumbers(db) {
  const entries = [];
  const carrying = new Map();
  for (const { id, name, kind, phone, state } of db.prepare("SELECT id, name, kind, phone, state FROM found WHERE why_out IS NULL").iterate()) {
    if (!isTollFree(phone) && belongsTo(phone, state)) continue;
    const company = whoseNumber(name, kind, state);
    if (company === undefined) continue;
    entries.push({ id, phone, company });
    const numbers = carrying.get(company) ?? new Map();
    carrying.set(company, numbers.set(phone, (numbers.get(phone) ?? 0) + 1));
  }
  const say = db.prepare("UPDATE found SET why_out = 'a number that may be false' WHERE id = ?");
  inOneGo(db, () => {
    for (const { id, phone, company } of entries) {
      const numbers = carrying.get(company);
      const others = [...carrying].map(([other, theirs]) => (other === company ? 0 : (theirs.get(phone) ?? 0)));
      if (!isTheirUsualNumber(numbers.get(phone), Math.max(...numbers.values()), Math.max(...others))) say.run(id);
    }
  });
}

export function sortOut(db, unwanted = []) {
  weigh(db);
  const takeOut = db.prepare("UPDATE found SET why_out = 'its owner asked' WHERE phone = ? AND why_out IS NULL");
  inOneGo(db, () => {
    for (const phone of unwanted) takeOut.run(phone);
  });
  dropFalseNumbers(db);
  dropFarms(db);
  dropDoubles(db, "phone");
  dropDoubles(db, "say");
  return tally(db);
}

export function tally(db) {
  const leftOut = {};
  const sources = {};
  let rows = 0;
  for (const part of db.prepare("SELECT rows, left_out AS leftOut, sources FROM taken").iterate()) {
    rows += part.rows;
    for (const [why, amount] of Object.entries(JSON.parse(part.leftOut))) count(leftOut, why, amount);
    for (const [source, amount] of Object.entries(JSON.parse(part.sources))) count(sources, source, amount);
  }
  for (const { why, amount } of db.prepare("SELECT why_out AS why, count(*) AS amount FROM found WHERE why_out IS NOT NULL GROUP BY 1").iterate()) count(leftOut, why, amount);
  const { kept } = db.prepare("SELECT count(*) AS kept FROM found WHERE why_out IS NULL").get();
  return { rows, kept, leftOut, sources };
}
