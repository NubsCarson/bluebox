// spec/core/plans.md, "Story: See what hosting costs"
import { CALL_PRICE, CLOUD_ITEMS, CLOUD_METERS, PLANS_PAGE, PLAN_PRICE, Plans, aboutCallMinutes, formatMicros } from "@bluebox/core";
import { defineCommand } from "../runner.ts";

function describeItem(item: Plans.Item): string {
  const links = Plans.linksIncluded(item);
  const voices = Plans.voicesIncluded(item);
  const credit = Plans.creditMicros(item);
  const gives = [
    `${formatMicros(credit)} to spend, about ${String(aboutCallMinutes(credit))} minutes of calls, or about ${String(Plans.aboutMinutes(credit))} minutes of typed speech`,
    ...(voices > 0 ? [`${String(voices)} copied ${voices === 1 ? "voice" : "voices"}`] : []),
    ...(links > 0 ? [`${String(links)} ${links === 1 ? "link" : "links"}`] : []),
  ].join(", ");
  const price = `${formatMicros(Plans.priceCents(item) * Plans.microsPerCent)}${Plans.isMonthly(item) ? " a month" : " once"}`;
  return `  ${Plans.isMonthly(item) ? item : "Top-up"}: ${price}, ${gives}`;
}

export const billingCommand = defineCommand({
  name: "billing",
  summary: "Show what hosted Bluebox costs",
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
          voices: Plans.voicesIncluded(item),
          aboutMinutesOfCalls: aboutCallMinutes(Plans.creditMicros(item)),
          aboutMinutesOfTypedSpeech: Plans.aboutMinutes(Plans.creditMicros(item)),
          monthly: Plans.isMonthly(item),
        })),
        prices: CLOUD_METERS.map((meter) => ({ meter, unitPriceMicros: Plans.unitPriceMicros(meter) })),
      },
      lines: [
        `Your first call is free. Then ${PLAN_PRICE} a month. Whether it is open yet stands here: ${PLANS_PAGE}`,
        "What hosted Bluebox costs:",
        ...CLOUD_ITEMS.map(describeItem),
        "What use costs there:",
        `  A call: ${CALL_PRICE}`,
        `  Speaking: ${formatMicros(Plans.chargeMicros("SpokenLetters", 1_000))} for 1,000 letters`,
        `  Listening, live or to a file: ${formatMicros(Plans.chargeMicros("HeardSeconds", 60))} a minute`,
        `  Thinking: ${formatMicros(Plans.chargeMicros("ThoughtTokens", 1_000))} for 1,000 tokens in or out, about 750 words`,
        "This program costs nothing. The voice, the ears and the brain it uses are the hosted ones. After the first call they are paid from your plan.",
      ],
    };
  },
});
