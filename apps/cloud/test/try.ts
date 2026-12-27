import { once } from "node:events";
import { openOutside } from "./outside.ts";
import { OUTSIDE, OWNER, SERVICE, openTown } from "./town.ts";

process.stdout.write("Starting. This takes up to a minute.\n");
const town = await openTown();
const outside = await openOutside(town);
process.stdout.write(
  [
    "",
    `The service:       ${SERVICE}`,
    `The world outside: ${OUTSIDE} (letters with codes, payments, a pretend computer and agent)`,
    `The owner is ${OWNER}. Sign in as the owner first, and open the switches on the owner page.`,
    "Everything is pretend and is deleted when you press Ctrl-C.",
    "",
  ].join("\n"),
);
await Promise.race([once(process, "SIGINT"), once(process, "SIGTERM")]);
await outside.close();
await town.close();
