import { pickOfAList } from "../../gen/cloud__find.ts";

const NAME = /^bluebox-places-(\d{4}-\d{2}-\d{2})-(\d+)$/;
const TRIES = 3;

export function listAnswer(wrangler, target) {
  for (let tries = 0; tries < TRIES; tries += 1) {
    try {
      const [{ results, success }] = JSON.parse(wrangler(["d1", "execute", ...target, "--json", "--command", "SELECT release FROM list WHERE id = 1"]));
      if (success !== false && Array.isArray(results)) return results.length > 0 ? "ListOpen" : "ListClosed";
    } catch (error) {
      if (/no such table: list\b/.test(String(error))) return "ListClosed";
    }
  }
  return "NoListAnswer";
}

function newestFirst(one, other) {
  const [, day, number] = NAME.exec(one.name);
  const [, otherDay, otherNumber] = NAME.exec(other.name);
  return day === otherDay ? Number(otherNumber) - Number(number) : day < otherDay ? 1 : -1;
}

// spec/cloud/find.md, "Story: Find a business's number / The list is one month of Overture, and a broken or half loaded one never opens"
export function newestOpenList(databases, wrangler) {
  for (const database of databases.filter(({ name }) => NAME.test(name)).sort(newestFirst)) {
    const next = pickOfAList(listAnswer(wrangler, [database.name, "--remote"]));
    if (next === "ConnectIt") return database;
    if (next === "StopThePublish") throw new Error(`Cloudflare did not say whether the list ${database.name} is open. Nothing was changed. Publish again in a few minutes.`);
  }
  return undefined;
}
