// spec/call/hold.md, "Story: Wait on hold and get through a menu / Only phone keys are pressed, at most 12 at a time, and never a number that nobody wrote"
import type { PhoneUi } from "@bluebox/phone";
import type { Hold } from "./rules.ts";

export type Keypad = (keys: string) => Promise<Hold.KeypadSays>;

const NOT_HERE: ReadonlySet<unknown> = new Set(["no_running_call", "keypad_not_found", "invalid_action", "another_number"]);

function onlyKeys(keys: string): string {
  return keys.replaceAll(",", "");
}

export function keypadOfMacOS(phoneUi: PhoneUi): Keypad {
  return async (keys) => {
    const answer = await phoneUi(["press", "--action", "keys", "--keys", keys]).catch(() => undefined);
    if (answer?.ok === true && answer.pressed === onlyKeys(keys)) return "AllPressed";
    const hasPressedNothing = answer?.ok === false && (answer.pressed ?? "") === "";
    return hasPressedNothing && NOT_HERE.has(answer.error) ? "NoKeypad" : "NotSure";
  };
}
