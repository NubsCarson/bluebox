// spec/cloud/watch.md, "Story: Know when something is wrong without looking / Every day the whole database is copied to another store, and the last whole copy is never deleted"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, test } from "vitest";

type Row = Readonly<Record<string, unknown>>;
type Dump = Readonly<Record<string, readonly Row[]>>;

interface Tools {
  readonly wrangler: (args: readonly string[]) => string;
  readonly ask: () => Promise<string>;
  readonly say: (text: string) => void;
  readonly folder: string;
  readonly pauseMs: number;
}

interface Script {
  readonly goOn: (tools: Tools, where: Row) => Promise<void>;
  readonly restoreAt: (tools: Tools, wishes: { readonly at: string; readonly exactly?: boolean }, where: Row) => Promise<boolean>;
  readonly undo: (tools: Tools, wishes: { readonly to?: string | undefined; readonly at?: string | undefined }, where: Row) => Promise<boolean>;
}

interface Cut {
  readonly at: number;
  readonly arrives: boolean;
  readonly stays: boolean;
}

const CLOUD = path.resolve(import.meta.dirname, "..");
const script = (await import(pathToFileURL(path.resolve(CLOUD, "../../scripts/cloud.mjs")).href)) as Script;
const WHERE = { database: "bluebox-cloud", flags: ["--remote"], config: "deploy.json" };
const MIGRATIONS = path.join(CLOUD, "migrations");
const SCHEMA = fs.readdirSync(MIGRATIONS).sort().map((name) => fs.readFileSync(path.join(MIGRATIONS, name), "utf8")).join("\n");
const now = Math.floor(Date.now() / 1000);
const [BEFORE, MOMENT, LATER] = [now - 7_200, now - 3_600, now - 60];
const AT = new Date(MOMENT * 1000).toISOString();
const LINE = `node scripts/cloud.mjs restore --at ${AT}`;
const home = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-cut-"));

const wallet = (more: object) => JSON.stringify({ payments: [], holds: [], nextHold: 1, used: 0, firstDay: 0, day: 0, dayTotal: 0, dayLimit: 25_000_000, stopped: false, frozen: false, ...more });

const PEOPLE_THEN = `
  INSERT INTO accounts (id, email, created_at) VALUES ('acc_ann', 'ann@example.com', ${String(BEFORE)}), ('acc_ben', 'ben@example.com', ${String(BEFORE)});
  INSERT INTO projects (id, account_id, name, created_at) VALUES ('prj_ann', 'acc_ann', 'Ann''s; own', ${String(BEFORE)});
  INSERT INTO api_keys (id, project_id, name, hash, last_four, created_at) VALUES ('key_old', 'prj_ann', 'Old', 'old', 'abcd', ${String(BEFORE)}), ('key_kept', 'prj_ann', 'Kept', 'kept', 'abcd', ${String(BEFORE)});
  INSERT INTO wallets (account_id, state, seq) VALUES ('acc_ann', '${wallet({})}', 1);
  INSERT INTO sessions (hash, account_id, created_at, expires_at) VALUES ('ann', 'acc_ann', 1, 4000000000);
  INSERT INTO line (email, joined_at) VALUES ('left@example.com', ${String(BEFORE)}), ('stays@example.com', ${String(BEFORE)}), ('o''leaves@example.com', ${String(BEFORE)});
  UPDATE desk SET speaking_open = 1, free_open = 1;`;

const WHAT_CAME = `
  UPDATE accounts SET email = NULL, closed_at = ${String(LATER)}, email_mark = 'ben' WHERE id = 'acc_ben';
  UPDATE api_keys SET removed_at = ${String(LATER)} WHERE id = 'key_old';
  INSERT INTO accounts (id, email, created_at) VALUES ('acc_new', 'ben@example.com', ${String(LATER)});
  INSERT INTO projects (id, account_id, name, created_at) VALUES ('prj_new', 'acc_new', 'New', ${String(LATER)});
  INSERT INTO keep_going (account_id, is_on, month_limit, month, added, seq) VALUES ('acc_ann', 1, 30000000, 24324, 10000000, 3);
  UPDATE wallets SET state = json_set(state, '$.frozen', json('true'), '$.used', 7);
  DELETE FROM line WHERE email = 'left@example.com';
  INSERT INTO took_away (mailbox_mark, at) VALUES ('left', ${String(LATER)});
  INSERT INTO line (email, joined_at) VALUES ('new@example.com', ${String(LATER)});
  UPDATE desk SET day_limit = 5000000, free_limit = 5000000;`;

function openCloudflare() {
  let db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  const states: { readonly name: string; readonly at: number; readonly file: string }[] = [];
  const keep = (at: number): string => {
    const name = `b-${String(states.length + 1)}`;
    const file = path.join(fs.mkdtempSync(path.join(home, "state-")), "db");
    db.prepare("VACUUM INTO ?").run(file);
    states.push({ name, at, file });
    return name;
  };
  const load = (name: string | undefined): void => {
    const found = states.find((state) => state.name === name);
    if (found === undefined) throw new Error(`There is no state ${String(name)}`);
    db.close();
    const live = `${found.file}-${String(states.length)}`;
    fs.copyFileSync(found.file, live);
    db = new DatabaseSync(live);
  };
  const runFile = (file: string): void => {
    try {
      db.exec(`BEGIN;\n${fs.readFileSync(file, "utf8")}\nCOMMIT;`);
    } catch (cause) {
      db.exec("ROLLBACK");
      throw cause;
    }
  };
  const answer = (args: readonly string[]): string => {
    const after = (flag: string) => args[args.indexOf(flag) + 1] ?? "";
    if (args[1] === "migrations") return "";
    if (args[1] === "execute" && args.includes("--file")) runFile(after("--file"));
    if (args[1] === "execute") return JSON.stringify([{ results: args.includes("--file") ? [] : db.prepare(after("--command")).all() }]);
    if (args[2] === "restore") {
      const before = keep(now);
      load(args.find((arg) => arg.startsWith("--bookmark="))?.slice("--bookmark=".length));
      return JSON.stringify({ previous_bookmark: before });
    }
    const asked = args.includes("--timestamp") ? Date.parse(after("--timestamp")) / 1000 : undefined;
    return JSON.stringify({ bookmark: asked === undefined ? keep(now) : states.findLast(({ at }) => at <= asked)?.name });
  };
  return {
    answer,
    change: (sql: string) => void db.exec(sql),
    rows: (sql: string): readonly Row[] => db.prepare(sql).all().map((row) => ({ ...row })),
    keep,
    close: () => void db.close(),
  };
}

function openRig() {
  const cloudflare = openCloudflare();
  const folder = fs.mkdtempSync(path.join(home, "mac-"));
  const said: string[] = [];
  const did: string[] = [];
  let cut: Cut | undefined;
  let count = 0;
  let typed = "";
  cloudflare.change(PEOPLE_THEN);
  cloudflare.keep(BEFORE);
  cloudflare.change(WHAT_CAME);
  const tools: Tools = {
    folder,
    pauseMs: 0,
    ask: () => Promise.resolve(typed),
    say: (text) => said.push(text),
    wrangler: (args) => {
      count += 1;
      did.push(args.join(" "));
      const isCut = cut !== undefined && (count === cut.at || (cut.stays && count > cut.at));
      if (isCut && !(count === cut?.at && cut.arrives)) throw new Error("no internet");
      const answer = cloudflare.answer(args);
      if (isCut) throw new Error("no answer");
      return answer;
    },
  };
  const begin = (word: string, next?: Cut) => {
    [typed, cut, count, said.length, did.length] = [word, next, 0, 0, 0];
  };
  const noteFile = path.join(folder, "bring-back.json");
  return {
    cloudflare,
    did,
    said,
    noteFile,
    words: () => said.join("\n"),
    restore: (next?: Cut, wishes: Row = {}) => {
      begin("restore", next);
      return script.restoreAt(tools, { at: AT, ...wishes }, WHERE);
    },
    undo: (line: string, next?: Cut) => {
      begin("undo", next);
      const [, to, at] = /^node scripts\/cloud\.mjs undo --to (\S+) --at (\S+)$/.exec(line) ?? [];
      return script.undo(tools, { to, at }, WHERE);
    },
    goOn: () => {
      begin("go on");
      return script.goOn(tools, WHERE);
    },
    isStopped: () => cloudflare.rows("SELECT stopped FROM desk")[0]?.stopped === 1,
    isHalf: () => {
      if (!fs.existsSync(noteFile)) return false;
      const { id } = JSON.parse(fs.readFileSync(noteFile, "utf8")) as { readonly id: string };
      return cloudflare.rows(`SELECT 1 FROM tries WHERE what = 'bring back ${id}'`).length === 0;
    },
    dump: (): Dump => {
      cloudflare.change("UPDATE wallet_lines SET at = 0 WHERE kind = 'setting'");
      const tables = cloudflare.rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('tries', 'mark_key') AND name NOT LIKE 'sqlite%' ORDER BY name");
      return Object.fromEntries(tables.map(({ name }) => [String(name), cloudflare.rows(`SELECT * FROM "${String(name)}" ORDER BY 1, 2`)]));
    },
  };
}

type Rig = ReturnType<typeof openRig>;

const undoLineOf = (text: string): string => /^ {2}(node scripts\/cloud\.mjs undo .+)$/m.exec(text)?.[1] ?? "";
const failureOf = (work: Promise<boolean>): Promise<string> => work.then(() => "it came to its end", (cause: unknown) => (cause instanceof Error ? cause.message : String(cause)));
const travelPlace = (rig: Rig) => rig.did.findIndex((words) => words.startsWith("d1 time-travel restore")) + 1;

async function cutEverywhere(prepare: (rig: Rig) => Promise<void>, go: (rig: Rig, cut?: Cut) => Promise<boolean>): Promise<number> {
  const whole = openRig();
  await prepare(whole);
  expect(await go(whole)).toBe(true);
  const [wanted, commands, travels] = [whole.dump(), whole.did.length, travelPlace(whole)];
  whole.cloudflare.close();
  expect(travels).toBeGreaterThan(0);
  let halves = 0;
  for (let at = 1; at <= commands; at += 1) {
    for (const cut of [{ at, arrives: false, stays: true }, { at, arrives: true, stays: true }, { at, arrives: true, stays: false }]) {
      const where = `cut at ${String(at)} of ${String(commands)}, ${cut.arrives ? "after" : "before"} it arrived, ${cut.stays ? "for good" : "once"}`;
      const rig = openRig();
      await prepare(rig);
      const end = await failureOf(go(rig, cut));
      if (rig.isHalf() && travelPlace(rig) > 0) {
        halves += 1;
        expect(end, where).toContain("Nothing is lost");
        expect(end, where).toContain("Type the same line again");
        expect(rig.isStopped() || end.includes("THE SERVICE MAY BE OPEN NOW"), where).toBe(true);
        if (!cut.stays) expect(rig.isStopped(), where).toBe(true);
      }
      if (end !== "it came to its end") expect(await go(rig), where).toBe(true);
      expect(rig.dump(), where).toEqual(wanted);
      expect(rig.isStopped(), where).toBe(true);
      expect(fs.existsSync(rig.noteFile), where).toBe(false);
      rig.cloudflare.close();
    }
  }
  return halves;
}

describe("Bringing the database back, and the internet breaks off", () => {
  afterAll(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });

  test("cut off at any place, the same line typed again ends as if nothing had happened", async () => {
    expect(await cutEverywhere(() => Promise.resolve(), (rig, cut) => rig.restore(cut))).toBeGreaterThan(5);
  }, 180_000);

  test("the same holds for --exactly, and for taking back a restore that came to its end or broke off", async () => {
    expect(await cutEverywhere(() => Promise.resolve(), (rig, cut) => rig.restore(cut, { exactly: true }))).toBeGreaterThan(5);
    const lines = new Map<Rig, string>();
    const takeBack = (rig: Rig, cut?: Cut) => rig.undo(lines.get(rig) ?? "", cut);
    const toItsEnd = async (rig: Rig) => {
      await rig.restore();
      lines.set(rig, undoLineOf(rig.words()));
    };
    const untilTheMiddle = async (rig: Rig) => {
      lines.set(rig, undoLineOf(await failureOf(rig.restore({ at: travels, arrives: true, stays: true }))));
    };
    const whole = openRig();
    await whole.restore();
    const travels = travelPlace(whole);
    whole.cloudflare.close();
    expect(await cutEverywhere(toItsEnd, takeBack)).toBeGreaterThan(5);
    expect(await cutEverywhere(untilTheMiddle, takeBack)).toBeGreaterThan(5);
  }, 180_000);

  test("everything is stopped again with the first command after the travel, and tried again when that does not arrive", async () => {
    const rig = openRig();
    expect(await rig.restore()).toBe(true);
    const next = travelPlace(rig) + 1;
    expect(rig.did[next - 1]).toContain("UPDATE desk SET stopped = 1");
    const shaky = openRig();
    expect(await shaky.restore({ at: next, arrives: false, stays: false })).toBe(true);
    expect(shaky.did.slice(next - 1, next + 1).every((words) => words.includes("UPDATE desk SET stopped = 1"))).toBe(true);
    expect(shaky.dump()).toEqual(rig.dump());
    for (const one of [rig, shaky]) one.cloudflare.close();
  });

  test("when only the last answer was lost and people work again, the same line does not take them back to the old words", async () => {
    const rig = openRig();
    await rig.restore();
    const last = openRig();
    expect(await failureOf(last.restore({ at: rig.did.length, arrives: true, stays: true }))).toContain("no answer");
    last.cloudflare.change(`UPDATE desk SET stopped = 0; INSERT INTO accounts (id, email, created_at) VALUES ('acc_after', 'after@example.com', ${String(now)})`);
    expect(await last.restore()).toBe(true);
    expect(last.words()).toContain("The last time it came to its end, only the answer did not arrive.");
    expect(last.cloudflare.rows("SELECT id FROM accounts WHERE id = 'acc_after'")).toHaveLength(1);
    for (const one of [rig, last]) one.cloudflare.close();
  });

  test("who comes or goes while the question waits for its answer is not forgotten", async () => {
    const rig = openRig();
    const late = openRig();
    await late.restore();
    const places = late.did.findIndex((words) => words.includes("UPDATE desk SET stopped = 1"));
    const change = `UPDATE api_keys SET removed_at = ${String(now)} WHERE id = 'key_kept'; INSERT INTO accounts (id, email, created_at) VALUES ('acc_late', 'late@example.com', ${String(now)})`;
    const push = rig.did.push.bind(rig.did);
    rig.did.push = (...words) => {
      if (rig.did.length === places) rig.cloudflare.change(change);
      return push(...words);
    };
    expect(await rig.restore()).toBe(true);
    expect(rig.cloudflare.rows("SELECT id FROM api_keys WHERE removed_at IS NULL")).toEqual([]);
    expect(rig.cloudflare.rows("SELECT id FROM accounts WHERE id = 'acc_late'")).toHaveLength(1);
    for (const one of [rig, late]) one.cloudflare.close();
  });

  test("what people took away while it was broken off stays away, and what is lost is said", async () => {
    const whole = openRig();
    await whole.restore();
    const wanted = whole.dump();
    const rig = openRig();
    const end = await failureOf(rig.restore({ at: travelPlace(whole), arrives: true, stays: true }));
    expect(end).toContain("THE SERVICE MAY BE OPEN NOW, with old data");
    expect([rig.isHalf(), rig.isStopped()]).toEqual([true, false]);
    expect(fs.statSync(rig.noteFile).mode & 0o777).toBe(0o600);
    const soon = String(Math.floor(Date.now() / 1000) + 1);
    rig.cloudflare.change(`
      UPDATE api_keys SET removed_at = ${soon} WHERE id = 'key_kept';
      DELETE FROM line WHERE email = 'o''leaves@example.com';
      INSERT INTO took_away (mailbox_mark, at) VALUES ('o''leaves', ${soon});
      INSERT INTO never_call (number_hash, added_at) VALUES ('never', ${soon});
      INSERT INTO accounts (id, email, created_at) VALUES ('acc_lost', 'lost@example.com', ${soon});`);
    expect(await failureOf(rig.restore({ at: travelPlace(whole), arrives: true, stays: false }))).toBe("it came to its end");
    expect(rig.words()).toContain("New accounts after that: 1.");
    const changed = new Set(["api_keys", "line", "never_call", "took_away"]);
    const rest = (dump: Dump) => Object.entries(dump).filter(([table]) => !changed.has(table));
    expect(rest(rig.dump())).toEqual(rest(wanted));
    expect(rig.cloudflare.rows("SELECT id FROM api_keys WHERE removed_at IS NULL")).toEqual([]);
    expect(rig.cloudflare.rows("SELECT email FROM line ORDER BY 1")).toEqual([{ email: "new@example.com" }, { email: "stays@example.com" }]);
    expect(rig.cloudflare.rows("SELECT mailbox_mark AS mark FROM took_away ORDER BY 1")).toEqual([{ mark: "left" }, { mark: "o'leaves" }]);
    expect(rig.cloudflare.rows("SELECT number_hash AS number FROM never_call")).toEqual([{ number: "never" }]);
    for (const one of [rig, whole]) one.cloudflare.close();
  });

  test("on a computer that has nothing of it, the line that takes it back and then the same restore bring everything", async () => {
    const whole = openRig();
    await whole.restore();
    const rig = openRig();
    const end = await failureOf(rig.restore({ at: travelPlace(whole), arrives: true, stays: true }));
    fs.rmSync(rig.noteFile);
    expect(await rig.undo(undoLineOf(end))).toBe(true);
    expect(await rig.restore()).toBe(true);
    expect(rig.dump()).toEqual(whole.dump());
    for (const one of [rig, whole]) one.cloudflare.close();
  });

  test("while half of it is missing nothing else begins, and the line that takes it back works as it is printed", async () => {
    const whole = openRig();
    const today = whole.dump();
    await whole.restore();
    const rig = openRig();
    const end = await failureOf(rig.restore({ at: travelPlace(whole) + 1, arrives: true, stays: true }));
    expect(end).toContain(`\n  ${LINE}\n`);
    expect(await failureOf(rig.restore({ at: 1, arrives: false, stays: true }))).toContain(`The database does not answer. Bringing the database back broke off in the middle`);
    await expect(rig.goOn()).rejects.toThrow(LINE);
    await expect(rig.restore(undefined, { at: new Date((MOMENT + 60) * 1000).toISOString() })).rejects.toThrow(LINE);
    await expect(rig.restore(undefined, { exactly: true })).rejects.toThrow(LINE);
    expect(rig.did.some((words) => words.startsWith("d1 time-travel"))).toBe(false);
    expect(await rig.undo(undoLineOf(end))).toBe(true);
    const asItWas = (dump: Dump) => ({ ...dump, desk: [], sessions: [] });
    expect(asItWas(rig.dump())).toEqual(asItWas(today));
    expect([rig.isStopped(), fs.existsSync(rig.noteFile)]).toEqual([true, false]);
    await rig.goOn();
    expect(rig.isStopped()).toBe(false);

    const line = undoLineOf(whole.words());
    whole.cloudflare.change(`UPDATE api_keys SET removed_at = ${String(Math.floor(Date.now() / 1000) + 1)} WHERE id = 'key_kept'`);
    expect(await whole.undo(line)).toBe(true);
    expect(whole.cloudflare.rows("SELECT id FROM api_keys WHERE removed_at IS NULL")).toEqual([]);
    expect(whole.cloudflare.rows("SELECT json_extract(state, '$.used') AS used FROM wallets")).toEqual([{ used: 7 }]);
    await expect(whole.undo("")).rejects.toThrow("Type the whole line");
    for (const one of [rig, whole]) one.cloudflare.close();
  });
});
