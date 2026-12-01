#!/usr/bin/env node
import { runCli } from "./index.ts";

process.exitCode = runCli({
  argv: process.argv.slice(2),
  io: {
    writeOut: (text) => {
      process.stdout.write(text);
    },
    writeErr: (text) => {
      process.stderr.write(text);
    },
  },
});
