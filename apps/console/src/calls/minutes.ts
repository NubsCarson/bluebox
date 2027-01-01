// spec/console/calls.md, "Story: Learn what a call from my own phone is and costs"
import { Plans } from "@bluebox/core";
import { callMinuteMicros, callMinutes, microsInACent } from "../../gen/console__calls.ts";

const CALL_MINUTE_MICROS = callMinuteMicros(
  Plans.unitPriceMicros("SpokenLetters"),
  Plans.unitPriceMicros("HeardSeconds"),
  Plans.unitPriceMicros("ThoughtTokens"),
);

const COUNT = new Intl.NumberFormat("en");

export const CALL_MINUTE_PRICE = `${COUNT.format(CALL_MINUTE_MICROS / microsInACent)} cents`;

export function aboutCallMinutes(micros: number): string {
  const minutes = callMinutes(micros, CALL_MINUTE_MICROS);
  return minutes === 0 ? "less than a minute of calls" : `about ${COUNT.format(minutes)} minute${minutes === 1 ? "" : "s"} of calls`;
}

// spec/core/plans.md, "Story: See what hosting costs / A quiet hint comes when about 15 minutes of calls are left"
export function fewMinutesLeft(micros: number | null): string {
  return micros === null || !Plans.isNearlyEmpty(micros) ? "" : ` You have ${aboutCallMinutes(Math.max(0, micros))} left.`;
}
