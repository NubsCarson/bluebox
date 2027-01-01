// spec/call/errand.md, "Story: Say who, what and go, and read one answer"
import fs from "node:fs";
import path from "node:path";
import { runTheScript, type PretendContact } from "./contacts-rig.ts";

const [folder = "", ...words] = process.argv.slice(2);
const script = words[words.indexOf("-e") + 1] ?? "";
const [asked = "", limit = ""] = words.slice(-2);
const file = path.join(folder, "contacts.json");
const people = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as readonly PretendContact[]) : [];
fs.appendFileSync(path.join(folder, "events"), `contacts asked for ${asked}\n`);
process.stdout.write(runTheScript(script, people, [asked, limit]));
