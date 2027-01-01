import { defineCommand } from "../runner.ts";

export const policyCommand = defineCommand({
  name: "policy",
  summary: "Inspect calling safety posture, switch posture, engage the emergency kill switch, or clear it (turning on LiveAutonomous and clearing the kill switch ask a person in the computer's own sign-in window)",
  usage: "bluebox policy <status|posture|kill|resume> [<LocalSafe|Supervised|LiveAutonomous>] [--data-dir <dir>] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
  },
  run: async ({ flags, positionals }, ctx) => {
    const sub = positionals[0] ?? "status";
    if (sub !== "status" && sub !== "posture" && sub !== "kill" && sub !== "resume") {
      return { ok: false, exitCode: 2, message: `Unknown policy subcommand "${sub}". Expected status, posture, kill, or resume.` };
    }
    if (sub === "posture") {
      const nextPosture = positionals[1];
      if (nextPosture !== "LocalSafe" && nextPosture !== "Supervised" && nextPosture !== "LiveAutonomous") {
        return { ok: false, exitCode: 2, message: "Usage: pnpm bluebox policy posture <LocalSafe|Supervised|LiveAutonomous>" };
      }
    }

    const [
      { Policy },
      { createApprovalDesk, createCallOrchestrator, spendApproval },
      { Effect },
      { createCliTransports, createCliVoiceClient, describeStillRunning, resolveDataDir, switchPosture, withBlueboxStore },
    ] = await Promise.all([
      import("@bluebox/core"),
      import("@bluebox/phone"),
      import("effect"),
      import("../context.ts"),
    ]);

    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);

    return withBlueboxStore(dataDir, async (store) => {
      let state = await Effect.runPromise(store.policyMachine.get());

      if (sub === "status") {
        const publicState = {
          posture: state.posture,
          killSwitch: state.killSwitch,
          requireDisclosure: state.requireDisclosure,
          allowlist: state.allowlist,
          configuredSecretIds: state.configuredSecretIds,
          clock: state.clock,
          auditCount: state.auditLog.length,
          recentAudit: state.auditLog.slice(-10),
        };
        return {
          ok: true,
          data: publicState,
          lines: [
            `Policy: posture=${state.posture} killSwitch=${String(state.killSwitch)} disclosure=${String(state.requireDisclosure)}`,
            `  Allowlist: ${String(state.allowlist.length)} number(s), Audit records: ${String(state.auditLog.length)}`,
          ],
        };
      }

      if (sub === "posture") {
        const nextPosture = positionals[1] as "LocalSafe" | "Supervised" | "LiveAutonomous";
        const switched = await switchPosture(store, (ctx.makeApprovalDesk ?? createApprovalDesk)(store), nextPosture);
        if (!switched.ok) {
          return { ok: false, exitCode: 1, message: `The posture stays ${state.posture}. ${switched.reason}` };
        }
        state = switched.policy;
        return {
          ok: true,
          data: { posture: state.posture, killSwitch: state.killSwitch },
          lines: [
            `Safety posture set to ${state.posture}`,
            ...(state.posture === "LiveAutonomous" ? ["Calls to your saved numbers go out without asking. A new number asks you once."] : []),
          ],
        };
      }

      if (sub === "kill") {
        const orchestrator = createCallOrchestrator({
          store,
          transports: createCliTransports(dataDir, createCliVoiceClient({ dataDir })),
        });
        const result = await Effect.runPromise(orchestrator.emergencyKillAll("killed"));
        state = await Effect.runPromise(store.policyMachine.get());
        const data = { posture: state.posture, killSwitch: state.killSwitch, ...result };
        if (result.stillRunning.length > 0) {
          return { ok: false, exitCode: 1, message: describeStillRunning(result.stillRunning), data };
        }
        return {
          ok: true,
          data,
          lines: [
            `Emergency kill switch ENGAGED — all live outbound dialing blocked, ${String(result.killedCallIds.length)} call(s) ended.`,
          ],
        };
      }

      if (Policy.canClearKillSwitch(state, true)) {
        const subject = { action: "resume" as const, destination: "", text: "" };
        const answer = await Effect.runPromise((ctx.makeApprovalDesk ?? createApprovalDesk)(store).request(subject));
        if (!answer.approved || !spendApproval(answer.approval, subject)) {
          return {
            ok: false,
            exitCode: 1,
            message: `The kill switch stays on. ${answer.approved ? "Stop was pressed again." : answer.detail}`,
          };
        }
        state = await Effect.runPromise(store.policyMachine.send({ type: "clearKillSwitch", humanConfirmed: true }));
      }
      return {
        ok: true,
        data: { posture: state.posture, killSwitch: state.killSwitch },
        lines: [`Emergency kill switch cleared (posture=${state.posture}).`],
      };
    });
  },
});
