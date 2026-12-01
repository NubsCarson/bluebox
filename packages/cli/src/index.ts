import { BLUEBOX_VERSION } from "@bluebox/core";
import { describeMcpServer } from "@bluebox/mcp";
import { describePhoneSubsystem } from "@bluebox/phone";
import { describeVoiceSubsystem } from "@bluebox/voice";
import { describeElizaBridge } from "@elizaos/plugin-bluebox";

export interface CliIo {
  readonly writeOut: (text: string) => void;
  readonly writeErr: (text: string) => void;
}

export interface RunCliOptions {
  readonly argv: readonly string[];
  readonly io: CliIo;
}

export function getCliStatusSummary(): Readonly<{
  name: string;
  version: string;
  voice: string;
  phone: string;
  mcp: string;
  elizaPlugin: string;
}> {
  return {
    name: "bluebox",
    version: BLUEBOX_VERSION,
    voice: describeVoiceSubsystem().defaultEngine,
    phone: describePhoneSubsystem().defaultTransport,
    mcp: describeMcpServer("stdio").serverName,
    elizaPlugin: describeElizaBridge().name,
  };
}

export function runCli(options: RunCliOptions): number {
  const command = options.argv[0] ?? "help";
  if (command === "status") {
    const summary = getCliStatusSummary();
    options.io.writeOut(`${JSON.stringify(summary, null, 2)}\n`);
    return 0;
  }
  if (command === "--version" || command === "-v" || command === "version") {
    options.io.writeOut(`${BLUEBOX_VERSION}\n`);
    return 0;
  }
  if (command === "help" || command === "--help" || command === "-h") {
    options.io.writeOut("bluebox — Local Voice OS & Agent Phone CLI\nCommands: status, version, help\n");
    return 0;
  }
  options.io.writeErr(`Unknown command: ${command}\n`);
  return 1;
}
