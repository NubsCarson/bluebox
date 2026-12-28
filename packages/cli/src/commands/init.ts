import { defineCommand } from "../runner.ts";

export const initCommand = defineCommand({
  name: "init",
  summary: "Initialize the local Bluebox SQLite store, seed default voices, and set initial calling safety posture",
  usage: "bluebox init [--data-dir <dir>] [--posture LocalSafe|Supervised|LiveAutonomous] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory (default ~/.bluebox)" },
    posture: { kind: "string", description: "Initial safety posture: LocalSafe | Supervised | LiveAutonomous" },
  },
  run: async ({ flags }, ctx) => {
    const postureRaw = flags.posture;
    if (
      postureRaw !== undefined &&
      postureRaw !== "LocalSafe" &&
      postureRaw !== "Supervised" &&
      postureRaw !== "LiveAutonomous"
    ) {
      return {
        ok: false,
        exitCode: 2,
        message: `Invalid posture "${postureRaw}". Expected LocalSafe, Supervised, or LiveAutonomous.`,
      };
    }

    const [{ BLUEBOX_VERSION }, { createApprovalDesk }, { Effect }, { resolveDataDir, switchPosture, withBlueboxStore }] = await Promise.all([
      import("@bluebox/core"),
      import("@bluebox/phone"),
      import("effect"),
      import("../context.ts"),
    ]);

    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);

    return withBlueboxStore(dataDir, async (store) => {
      let policy = await Effect.runPromise(store.policyMachine.get());
      if (postureRaw !== undefined) {
        const switched = await switchPosture(store, (ctx.makeApprovalDesk ?? createApprovalDesk)(store), postureRaw);
        if (!switched.ok) return { ok: false, exitCode: 1, message: `The posture stays ${policy.posture}. ${switched.reason}` };
        policy = switched.policy;
      }
      const voice = await Effect.runPromise(store.voiceMachine.get());
      const schemaVersion = await Effect.runPromise(store.getSchemaVersion());
      const data = {
        version: BLUEBOX_VERSION,
        dataDir: store.dataDir,
        dbPath: store.dbPath,
        schemaVersion,
        posture: policy.posture,
        killSwitch: policy.killSwitch,
        requireDisclosure: policy.requireDisclosure,
        voicesSeeded: voice.voices.filter((v) => v.active).length,
      };
      return {
        ok: true,
        data,
        lines: [
          `Initialized Bluebox v${BLUEBOX_VERSION} at ${store.dataDir}`,
          `  Database: ${store.dbPath} (schema v${String(schemaVersion)})`,
          `  Posture:  ${policy.posture} (disclosure=${String(policy.requireDisclosure)})`,
          `  Voices:   ${String(data.voicesSeeded)} local voices registered`,
        ],
      };
    });
  },
});
