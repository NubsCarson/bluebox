import {
  BLUEBOX_PLANS,
  BLUEBOX_TOPUP_PACKS,
  formatUsdCents,
  resolveHostedBillingConfig,
} from "@bluebox/core";
import { defineCommand } from "../runner.ts";

export function createBillingCommand(
  getEnv: () => Readonly<Record<string, string | undefined>> = () => process.env,
) {
  return defineCommand({
    name: "billing",
    summary: "Inspect env-gated BLUEBOX_MODE (local default vs hosted), dollars-only plans, and offline cost-safety guardrails",
    usage: "bluebox billing <status|plans|check> [--json]",
    run: ({ positionals }) => {
      const subcommand = (positionals[0] ?? "status").toLowerCase();
      const config = resolveHostedBillingConfig(getEnv());

      if (subcommand === "plans") {
        return {
          ok: true,
          data: {
            mode: config.mode,
            currency: "usd",
            plans: BLUEBOX_PLANS,
            topUpPacks: BLUEBOX_TOPUP_PACKS,
          },
          lines: [
            "Bluebox Transparent Dollars-Only Plans (100% MIT):",
            ...BLUEBOX_PLANS.map(
              (plan) =>
                `  - ${plan.name} (${plan.id}): ${formatUsdCents(plan.monthlyPriceCents)}/mo [${plan.mode}]`,
            ),
            "Non-Expiring Rollover Top-Ups:",
            ...BLUEBOX_TOPUP_PACKS.map(
              (pack) => `  - ${pack.name} (${pack.id}): ${formatUsdCents(pack.amountCents)} (rollover, never expires)`,
            ),
          ],
        };
      }

      if (subcommand === "status" || subcommand === "check") {
        const payload = {
          mode: config.mode,
          hostedBillingEnabled: config.hostedBillingEnabled,
          zeroCloudCalls: config.zeroCloudCalls,
          ready: config.ready,
          publicUrl: config.publicUrl,
          stagingUrl: config.stagingUrl,
          guardrails: {
            enforceNetInflowPool: config.enforceNetInflowPool,
            projectDailySpendCapCents: config.projectDailySpendCapCents,
            globalAiKillSwitch: config.globalAiKillSwitch,
            disputeReserveBps: config.disputeReserveBps,
            disputeReserveMinCents: config.disputeReserveMinCents,
            webhookToleranceSeconds: config.webhookToleranceSeconds,
          },
          stripe: {
            secretConfigured: config.stripeSecretConfigured,
            webhookSecretConfigured: config.stripeWebhookSecretConfigured,
            configuredPriceEnvVars: config.configuredPriceEnvVars,
          },
          issues: config.issues,
        };

        if (subcommand === "check" && !config.ready) {
          return {
            ok: false,
            exitCode: 1,
            message: `Billing configuration check failed (${String(config.issues.length)} issue(s)).`,
            data: payload,
          };
        }

        const reservePct = (config.disputeReserveBps / 100).toFixed(2);
        return {
          ok: true,
          data: payload,
          lines: [
            `Bluebox billing mode: ${config.mode} (ready=${String(config.ready)}, zeroCloudCalls=${String(config.zeroCloudCalls)})`,
            `  Public URL:  ${config.publicUrl} (staging fallback: ${config.stagingUrl})`,
            `  Guardrails:  netInflowPool=${String(config.enforceNetInflowPool)} dailyCap=${formatUsdCents(config.projectDailySpendCapCents)} killSwitch=${String(config.globalAiKillSwitch)} disputeReserve=${reservePct}%`,
            `  Stripe env:  secret=${String(config.stripeSecretConfigured)} webhookSecret=${String(config.stripeWebhookSecretConfigured)} prices=${String(config.configuredPriceEnvVars.length)}/5`,
            ...(config.issues.length > 0
              ? ["  Issues:", ...config.issues.map((issue) => `    - ${issue}`)]
              : []),
          ],
        };
      }

      return {
        ok: false,
        exitCode: 2,
        message: `Unknown billing subcommand "${subcommand}". Expected status, plans, or check.`,
      };
    },
  });
}

export const billingCommand = createBillingCommand();
