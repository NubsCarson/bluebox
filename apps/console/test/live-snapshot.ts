import { BLUEBOX_VERSION, Call, Pairing, Policy, Voice, type ConsoleSnapshot } from "@bluebox/core";

export const LIVE_SNAPSHOT: ConsoleSnapshot = {
  mode: "live",
  version: BLUEBOX_VERSION,
  dataDir: "/var/lib/bluebox",
  baseUrl: "http://127.0.0.1:4290",
  link: null,
  voice: Voice.initial,
  policy: Policy.initial,
  call: Call.initial,
  pairing: Pairing.initial,
  sessions: [],
  model: null,
  metadata: {
    engines: [],
    transcripts: {},
    awaitingReplyCallIds: [],
    preparedCalls: {},
    pairingRights: {},
    auditEvents: [],
    integrations: { elizaPlugin: "available", mcpTransport: "stdio+http", agentSkill: "available" },
    lastNotice: "",
    counter: 0,
  },
};
