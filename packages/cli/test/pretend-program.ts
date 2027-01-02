import { spawnSync } from "node:child_process";
import fs from "node:fs";

const FIRST_START = "--first-start";

export function writeProgram(file: string, lines: readonly string[]): void {
  const program = ["#!/bin/sh", `if [ "$1" = ${FIRST_START} ]; then exit 0; fi`, ...lines, ""].join("\n");
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === program) return;
  const next = `${file}.${String(process.pid)}`;
  fs.writeFileSync(next, program, { mode: 0o755 });
  fs.renameSync(next, file);
  spawnSync(file, [FIRST_START]);
}
