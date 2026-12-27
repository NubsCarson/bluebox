import path from "node:path";
import { commands } from "../src/index.ts";
import { runCliAsTestPerson } from "../src/testing.ts";

const rootDir = path.resolve(import.meta.dirname, "../../..");
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", () => undefined);
}
process.exitCode = await runCliAsTestPerson(
  {
    argv: process.argv.slice(2),
    commands,
    rootDir,
    cwd: rootDir,
    io: {
      writeOut: (text) => process.stdout.write(text),
      writeErr: (text) => process.stderr.write(text),
    },
  },
  () => Promise.resolve({ approved: true, detail: "test person" }),
);
