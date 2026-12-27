import type { RegisteredCommand } from "../runner.ts";
import { allowlistCommand } from "./allowlist.ts";
import { billingCommand } from "./billing.ts";
import { brainCommand } from "./brain.ts";
import { callCommand } from "./call.ts";
import { connectCommand } from "./connect.ts";
import { contactsCommand } from "./contacts.ts";
import { doctorCommand } from "./doctor.ts";
import { initCommand } from "./init.ts";
import { mcpCommand } from "./mcp.ts";
import { pairCommand } from "./pair.ts";
import { policyCommand } from "./policy.ts";
import { serveCommand } from "./serve.ts";
import { setupCommand } from "./setup.ts";
import { talkCommand } from "./talk.ts";
import { voiceCommand } from "./voice.ts";

export const commands: readonly RegisteredCommand[] = [
  initCommand,
  serveCommand,
  setupCommand,
  talkCommand,
  voiceCommand,
  brainCommand,
  callCommand,
  contactsCommand,
  allowlistCommand,
  policyCommand,
  pairCommand,
  mcpCommand,
  connectCommand,
  billingCommand,
  doctorCommand,
];
