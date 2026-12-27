import { createTestApprovalDesk, type PersonPrompt } from "@bluebox/phone";
import { runCliWithDesk, type RunCliOptions } from "./runner.ts";

export function runCliAsTestPerson(options: RunCliOptions, answer: PersonPrompt): Promise<number> {
  return runCliWithDesk(options, (stops) => createTestApprovalDesk(answer, stops));
}
