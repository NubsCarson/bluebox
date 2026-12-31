import { formatPhoneDisplay, normalizePhoneNumber } from "@bluebox/core";

export function phoneHint(typed: string): string {
  if (typed.trim() === "") return "";
  const number = normalizePhoneNumber(typed);
  return number === undefined
    ? "Invalid phone number — enter E.164 (+country...) or 10-digit NANP."
    : `Normalized E.164: ${number} (${formatPhoneDisplay(number)})`;
}
