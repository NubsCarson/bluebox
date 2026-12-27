// spec/core/link.md, "Story: Reach my own Bluebox from an online agent"
import type { Links } from "@bluebox/core";
import { defineCommand, type CommandResult } from "../runner.ts";

const HOSTED_ADDRESS = "https://cloud.blueboxphone.com";
const CHOICES: Readonly<Record<string, Links.Permission>> = {
  calls: "CallPrepare",
  relay: "CallRelay",
  safety: "PolicyRead",
};
const WORDS: Readonly<Record<Links.Permission, string>> = {
  VoiceRead: "list voices",
  VoiceSpeak: "speak",
  VoiceTranscribe: "transcribe",
  CallRehearse: "practice calls",
  CallPrepare: "prepare calls and see their state",
  CallRelay: "talk in a live call and end it",
  PolicyRead: "read your safety settings",
  CallDial: "place a real call",
  VoiceClone: "copy a voice",
  ContactsRead: "read your contacts",
};

function readChoices(raw: string | undefined): readonly Links.Permission[] | undefined {
  const names = (raw ?? "").split(",").map((name) => name.trim().toLowerCase()).filter((name) => name !== "" && name !== "none");
  return names.every((name) => Object.hasOwn(CHOICES, name)) ? names.flatMap((name) => CHOICES[name] ?? []) : undefined;
}

function failed(message: string, exitCode = 1): CommandResult {
  return { ok: false, exitCode, message };
}

export const connectCommand = defineCommand({
  name: "connect",
  summary: "Let an online agent reach this Bluebox through one web address (off until you connect it)",
  usage: "bluebox connect <code|status|off> [--allow calls,relay,safety|none] [--cloud <address>] [--data-dir <dir>] [--json]",
  flags: {
    allow: {
      kind: "string",
      description: "Also allow: calls (prepare a call), relay (talk in a live call), safety (read safety settings), or none",
    },
    cloud: { kind: "string", description: `Address of the hosted service (default ${HOSTED_ADDRESS})` },
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory (default ~/.bluebox)" },
  },
  run: async ({ flags, positionals }, ctx) => {
    const [{ CLOUD_REFUSALS, Links }, { tryParseJsonRecord }, { forgetLink, isSafeCloudAddress, readLink, saveLink }, { resolveDataDir }] =
      await Promise.all([import("@bluebox/core"), import("@bluebox/mcp"), import("../link-client.ts"), import("../context.ts")]);
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);
    const [what] = positionals;
    const extra = readChoices(flags.allow);
    if (positionals.length > 1 || extra === undefined || (what === undefined && flags.allow === undefined)) {
      return failed("Use: bluebox connect <code|status|off> [--allow calls,relay,safety|none]", 2);
    }
    const allowed = [...Links.initial.allowed, ...new Set(extra)];
    const link = readLink(dataDir);

    const ask = async (address: string, init: RequestInit) => {
      const response = await fetch(address, { ...init, signal: AbortSignal.timeout(20_000), redirect: "error" }).catch(() => undefined);
      const body = tryParseJsonRecord((await response?.text().catch(() => "")) ?? "");
      const code = body?.error;
      const why =
        response === undefined
          ? "The hosted service did not answer. Check your connection, then try again."
          : typeof code === "string" && Object.hasOwn(CLOUD_REFUSALS, code)
            ? CLOUD_REFUSALS[code as keyof typeof CLOUD_REFUSALS].message
            : "The hosted service gave an answer Bluebox does not understand.";
      return { ok: response?.ok === true, body, why, code };
    };

    const describe = (address: string, permissions: readonly Links.Permission[]) => [
      `Address for your agent: ${address}`,
      `Allowed: ${permissions.map((permission) => WORDS[permission]).join(", ")}.`,
      "Never allowed through a link: place a real call, copy a voice, read your contacts.",
    ];

    if (what === "off") {
      if (link === undefined) {
        return { ok: true, data: { connected: false }, lines: ["No link is set up. Nothing changed."] };
      }
      forgetLink(dataDir);
      const told = await ask(`${link.cloud}/link/${link.linkId}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${link.key}` },
      });
      return {
        ok: true,
        data: { connected: false, keyRevoked: told.ok },
        lines: [
          "The link is off. This computer connects to nothing now.",
          told.ok
            ? "Its key no longer works."
            : `Its key could not be switched off online: ${told.why} Remove the link on your account page to be sure.`,
        ],
      };
    }

    if (what === undefined || what === "status") {
      if (link === undefined) {
        return what === undefined
          ? failed("No link is set up. Get a code on your account page, then run: bluebox connect <code>")
          : { ok: true, data: { connected: false }, lines: ["No link is set up. This computer connects to nothing."] };
      }
      const address = `${link.cloud}/mcp/${link.linkId}`;
      if (what === undefined) {
        saveLink(dataDir, { ...link, allowed });
        return { ok: true, data: { address, allowed }, lines: ["Saved.", ...describe(address, allowed)] };
      }
      const now = await ask(`${link.cloud}/link/${link.linkId}`, { headers: { authorization: `Bearer ${link.key}` } });
      const connected = now.ok && now.body?.status === "LinkOnline";
      return {
        ok: true,
        data: { connected, address, allowed: link.allowed, ...(now.ok ? now.body : { why: now.why }) },
        lines: [
          connected
            ? "Connected."
            : now.ok
              ? "Not connected. A link works while bluebox serve runs on this computer."
              : `Not connected. ${now.why}`,
          ...describe(address, link.allowed),
          ...(now.ok
            ? [
                `This month: ${String(now.body?.requestsThisMonth)} of ${String(Links.requestsPerMonth)} requests and ${String(now.body?.minutesThisMonth)} of ${String(Links.minutesPerMonth)} minutes.`,
              ]
            : []),
        ],
      };
    }

    const cloud = (flags.cloud ?? HOSTED_ADDRESS).replace(/\/+$/, "");
    if (!isSafeCloudAddress(cloud) || new URL(cloud).pathname !== "/") {
      return failed("The address of the hosted service must start with https://", 2);
    }
    const claimed = await ask(`${cloud}/api/cloud/links/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: what }),
    });
    const { linkId, key, socket } = claimed.body ?? {};
    if (!claimed.ok) {
      return failed(
        claimed.code === "NOT_ALLOWED"
          ? "This code does not work. A code works once, for ten minutes. Make a new one on your account page."
          : claimed.why,
      );
    }
    if (
      typeof linkId !== "string" ||
      typeof key !== "string" ||
      typeof socket !== "string" ||
      !isSafeCloudAddress(socket) ||
      new URL(socket).host !== new URL(cloud).host
    ) {
      return failed("The hosted service gave an answer Bluebox does not understand. Nothing was connected.");
    }
    saveLink(dataDir, { cloud, linkId, key, socket, allowed });
    const address = `${cloud}/mcp/${linkId}`;
    return {
      ok: true,
      data: { address, allowed },
      lines: [
        "This Bluebox is linked. The link works while bluebox serve runs on this computer.",
        ...describe(address, allowed),
        "You approve each agent on the website the first time it connects.",
      ],
    };
  },
});
