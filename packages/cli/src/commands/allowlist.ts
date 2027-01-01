import { defineCommand } from "../runner.ts";

export const allowlistCommand = defineCommand({
  name: "allowlist",
  summary: "List, add (a person confirms each number in the computer's own sign-in window), or remove E.164 numbers on the outbound dial allowlist",
  usage: "bluebox allowlist <list|add|remove> [<number>] [--data-dir <dir>] [--json]",
  flags: {
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
  },
  run: async ({ flags, positionals }, ctx) => {
    const sub = positionals[0] ?? "list";
    if (sub !== "list" && sub !== "add" && sub !== "remove") {
      return { ok: false, exitCode: 2, message: `Unknown allowlist subcommand "${sub}". Expected list, add, or remove.` };
    }

    const [
      { Policy, formatPhoneDisplay, normalizePhoneNumber },
      { createApprovalDesk, spendApproval },
      { Effect },
      { resolveDataDir, withBlueboxStore },
    ] = await Promise.all([
      import("@bluebox/core"),
      import("@bluebox/phone"),
      import("effect"),
      import("../context.ts"),
    ]);

    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);

    return withBlueboxStore(dataDir, async (store) => {
      let state = await Effect.runPromise(store.policyMachine.get());

      if (sub === "list") {
        const items = state.allowlist.map((e164) => ({ e164, display: formatPhoneDisplay(e164) }));
        return {
          ok: true,
          data: { posture: state.posture, killSwitch: state.killSwitch, allowlist: items },
          lines: [
            `Allowlist (${String(items.length)}, posture=${state.posture}):`,
            ...items.map((item) => `  ${item.e164} (${item.display})`),
          ],
        };
      }

      const rawNumber = positionals[1] ?? "";
      const normalized = normalizePhoneNumber(rawNumber);
      if (!normalized) {
        return { ok: false, exitCode: 2, message: `Invalid phone number "${rawNumber}". Provide E.164 (+14155550101) or 10-digit NANP.` };
      }

      if (sub === "add") {
        if (Policy.canAddAllowlistNumber(state, normalized, true)) {
          const approvals = (ctx.makeApprovalDesk ?? createApprovalDesk)(store);
          const subject = { action: "allowlist" as const, destination: normalized, text: "" };
          const answer = await Effect.runPromise(approvals.request(subject));
          if (!answer.approved) {
            return { ok: false, exitCode: 1, message: `${normalized} was not added. ${answer.detail}` };
          }
          state = await Effect.runPromise(
            store.policyMachine.send({
              type: "addAllowlistNumber",
              destination: normalized,
              humanConfirmed: spendApproval(answer.approval, subject),
            }),
          );
        }
        return {
          ok: true,
          data: { added: normalized, display: formatPhoneDisplay(normalized), allowlist: state.allowlist },
          lines: [`Allowlisted ${formatPhoneDisplay(normalized)} (${normalized})`],
        };
      }

      if (!Policy.canRemoveAllowlistNumber(state, normalized)) {
        return { ok: false, exitCode: 1, message: `${normalized} is not currently on the allowlist.` };
      }
      state = await Effect.runPromise(
        store.policyMachine.send({ type: "removeAllowlistNumber", destination: normalized }),
      );
      return {
        ok: true,
        data: { removed: normalized, allowlist: state.allowlist },
        lines: [`Removed ${formatPhoneDisplay(normalized)} from allowlist`],
      };
    });
  },
});
