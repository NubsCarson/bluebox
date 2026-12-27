#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { commands } from "./commands/index.ts";
import { nameCommand, runCli } from "./runner.ts";

function resolveCliRoot(dir: string): string {
  const parent = path.resolve(dir, "..");
  if (fs.existsSync(path.join(parent, "SKILL.md"))) {
    return parent;
  }
  return path.resolve(dir, "../../..");
}

function loadSettings(file: string): void {
  if (!fs.existsSync(file)) return;
  for (const [name, value] of Object.entries(parseEnv(fs.readFileSync(file, "utf8")))) {
    if (value) process.env[name] ??= value;
  }
}

const rootDir = resolveCliRoot(import.meta.dirname);
loadSettings(path.join(rootDir, ".env"));

for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", () => undefined);
}

process.exitCode = await runCli({
  argv: process.argv.slice(2),
  commands,
  rootDir,
  cwd: process.cwd(),
  io: {
    writeOut: (text) => {
      process.stdout.write(nameCommand(text));
    },
    writeErr: (text) => {
      process.stderr.write(nameCommand(text));
    },
  },
});
