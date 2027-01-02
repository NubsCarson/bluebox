import type { RegisteredCommand } from "../runner.ts";
import { appsCommand } from "./apps.ts";
import { billingCommand } from "./billing.ts";
import { brainCommand } from "./brain.ts";
import { callCommand } from "./call.ts";
import { connectCommand } from "./connect.ts";
import { consoleCommand } from "./console.ts";
import { contactsCommand } from "./contacts.ts";
import { doCommand } from "./do.ts";
import { doctorCommand } from "./doctor.ts";
import { initCommand } from "./init.ts";
import { keyCommand } from "./key.ts";
import { mcpCommand } from "./mcp.ts";
import { numbersCommand } from "./numbers.ts";
import { openCommand } from "./open.ts";
import { pairCommand } from "./pair.ts";
import { pickUpCommand } from "./pick-up.ts";
import { policyCommand } from "./policy.ts";
import { quitCommand } from "./quit.ts";
import { serveCommand } from "./serve.ts";
import { setupCommand } from "./setup.ts";
import { talkCommand } from "./talk.ts";
import { uninstallCommand } from "./uninstall.ts";
import { voiceCommand } from "./voice.ts";

export const commands: readonly RegisteredCommand[] = [
  initCommand,
  keyCommand,
  serveCommand,
  openCommand,
  consoleCommand,
  setupCommand,
  doCommand,
  appsCommand,
  talkCommand,
  voiceCommand,
  brainCommand,
  callCommand,
  pickUpCommand,
  contactsCommand,
  numbersCommand,
  policyCommand,
  pairCommand,
  mcpCommand,
  connectCommand,
  billingCommand,
  doctorCommand,
  quitCommand,
  uninstallCommand,
];
