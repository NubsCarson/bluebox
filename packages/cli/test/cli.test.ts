import { describe, expect, test } from "vitest";
import { runCli, type getCliStatusSummary } from "../src/index.ts";

describe("@bluebox/cli scaffold", () => {
  test("prints JSON status summary across workspace packages", () => {
    let stdout = "";
    let stderr = "";
    const code = runCli({
      argv: ["status"],
      io: {
        writeOut: (text) => {
          stdout += text;
        },
        writeErr: (text) => {
          stderr += text;
        },
      },
    });
    expect(code).toBe(0);
    expect(stderr).toBe("");
    const parsed = JSON.parse(stdout) as ReturnType<typeof getCliStatusSummary>;
    expect(parsed.name).toBe("bluebox");
    expect(parsed.elizaPlugin).toBe("@elizaos/plugin-bluebox");
  });
});
