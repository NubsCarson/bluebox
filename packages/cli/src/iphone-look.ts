// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / An iPhone that the Mac cannot reach is named, and never counts as somebody who did not pick up"
import { execFile, spawn } from "node:child_process";
import type { Call } from "@bluebox/core";
import type { PhoneUi } from "@bluebox/phone";

const NAME_MS = 1800;
const SIGNALS_SECONDS = 2;
const TOOL_MS = 2500;
const FAR_AWAY = "1.1.1.1";
const A_NAME = /^[a-z0-9][a-z0-9-]*$/i;
const AN_ADDRESS = / Add .*\s((?!0\.0\.0\.0)\d{1,3}(?:\.\d{1,3}){3})\s/;
const THROUGH_A_VPN = /interface: (?:utun|ipsec|ppp|tun|tap)/;

export interface SeenInTheWifi {
  readonly look: Call.WifiLook;
  readonly vpnCarriesAll: boolean;
}

const tools = () => ({ ...process.env, PATH: `${process.env.PATH ?? ""}:/usr/bin:/sbin` });

function ask(tool: string, args: readonly string[]): Promise<{ readonly code: unknown; readonly said: string }> {
  return new Promise((resolve) => {
    execFile(tool, args, { env: tools(), timeout: TOOL_MS }, (error, said) => {
      resolve({ code: error === null ? 0 : error.code, said });
    });
  });
}

function addressOf(name: string, wifi: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const asking = spawn("dns-sd", ["-i", wifi, "-G", "v4", `${name}.local`], { env: tools(), stdio: ["ignore", "pipe", "ignore"], timeout: NAME_MS });
    let said = "";
    asking.stdout.on("data", (chunk: Buffer) => {
      said += chunk.toString("utf8");
      const found = AN_ADDRESS.exec(said)?.[1];
      if (found === undefined) return;
      resolve(found);
      asking.kill();
    });
    asking.once("error", () => {
      resolve(undefined);
    });
    asking.once("close", () => {
      resolve(undefined);
    });
  });
}

async function lookForTheIPhone(phoneUi: PhoneUi): Promise<Call.WifiLook> {
  const line = (await phoneUi(["doctor", "--line"]).catch(() => undefined))?.line;
  const { iPhone: name, wifi } = (typeof line === "object" && line !== null ? line : {}) as Readonly<Record<string, unknown>>;
  if (typeof name !== "string" || typeof wifi !== "string" || !A_NAME.test(name) || !A_NAME.test(wifi)) return "NotLooked";
  const address = await addressOf(name, wifi);
  if (address === undefined) return "NotSeen";
  const { code } = await ask("ping", ["-o", "-q", "-c", "3", "-i", "0.5", "-t", String(SIGNALS_SECONDS), address]);
  return code === 0 ? "SeenAndAnswers" : code === 2 ? "SeenButNothingArrives" : "NotLooked";
}

export async function lookIntoTheWifi(phoneUi: PhoneUi): Promise<SeenInTheWifi> {
  const [look, way] = await Promise.all([lookForTheIPhone(phoneUi), ask("route", ["-n", "get", FAR_AWAY])]);
  return { look, vpnCarriesAll: THROUGH_A_VPN.test(way.said) };
}
