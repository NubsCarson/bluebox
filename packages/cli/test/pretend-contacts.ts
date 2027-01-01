// spec/call/errand.md, "Story: Say who, what and go, and read one answer"
import fs from "node:fs";
import path from "node:path";

interface Person {
  readonly name: string;
  readonly phones: readonly { readonly raw: string }[];
}

const [folder = "", asked = ""] = process.argv.slice(2);
const lastDigits = (text: string) => text.replace(/\D/g, "").slice(-10);
const isSameNumber = (raw: string) => /^\+\d{10,}$/.test(asked) && lastDigits(raw) === lastDigits(asked);
const file = path.join(folder, "contacts.json");
const people = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as readonly Person[]) : [];
fs.appendFileSync(path.join(folder, "events"), `contacts asked for ${asked}\n`);
process.stdout.write(JSON.stringify({ contacts: people.filter(({ name, phones }) => name.toLowerCase().includes(asked.toLowerCase()) || phones.some(({ raw }) => isSameNumber(raw))), truncated: false }));
