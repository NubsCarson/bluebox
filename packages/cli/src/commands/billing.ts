// spec/core/plans.md, "Story: See what hosting costs"
import { CLOUD_ITEMS, CLOUD_METERS, CLOUD_TOKEN_KINDS, Plans, formatMicros } from "@bluebox/core";
import { defineCommand } from "../runner.ts";

function describeItem(item: Plans.Item): string {
  const links = Plans.linksIncluded(item);
  const credit = Plans.creditMicros(item);
  const gives = [
    ...(links > 0 ? [`${String(links)} ${links === 1 ? "link" : "links"}`] : []),
    ...(credit > 0 ? [`${formatMicros(credit)} to spend`] : []),
  ].join(" and ");
  const price = `${formatMicros(Plans.priceCents(item) * Plans.microsPerCent)}${Plans.isMonthly(item) ? " a month" : " once"}`;
  return `  ${Plans.isMonthly(item) ? item : "Top-up"}: ${price}, ${gives}${Plans.isOffered(item, true, true, true) ? "" : " (not for sale yet)"}`;
}

export const billingCommand = defineCommand({
  name: "billing",
  summary: "Show what hosting costs. Running Bluebox yourself is free",
  usage: "bluebox billing plans [--json]",
  run: ({ positionals }) => {
    const wanted = (positionals[0] ?? "plans").toLowerCase();
    if (wanted !== "plans") {
      return { ok: false, exitCode: 2, message: `Unknown billing command "${wanted}". Try: pnpm bluebox billing plans` };
    }
    return {
      ok: true,
      data: {
        currency: "usd",
        items: CLOUD_ITEMS.map((item) => ({
          item,
          priceCents: Plans.priceCents(item),
          creditMicros: Plans.creditMicros(item),
          links: Plans.linksIncluded(item),
          monthly: Plans.isMonthly(item),
        })),
        prices: CLOUD_METERS.map((meter) => ({ meter, unitPriceMicros: Plans.unitPriceMicros(meter) })),
        tokenPrices: CLOUD_TOKEN_KINDS.map((kind) => ({ kind, thousandPriceMicros: Plans.thousandPriceMicros(kind) })),
      },
      lines: [
        "Running Bluebox yourself is free and complete. It needs no account.",
        "What hosting costs, once it is open:",
        ...CLOUD_ITEMS.map(describeItem),
        "What use costs there:",
        `  Speaking: ${formatMicros(Plans.chargeMicros("SpokenLetters", 1_000))} for 1,000 letters`,
        `  Listening to a file: ${formatMicros(Plans.chargeMicros("HeardSeconds", 60))} a minute`,
        `  Thinking: ${formatMicros(Plans.tokenChargeMicros("TokensRead", 1_000_000))} for a million tokens read, ${formatMicros(Plans.tokenChargeMicros("TokensWritten", 1_000_000))} for a million written`,
      ],
    };
  },
});
