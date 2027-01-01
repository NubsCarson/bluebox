// spec/core/agents.md, "Story: Have my AI agent make calls for me / One small package for each agent, and the same words for all of them"
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { REPO_ROOT } from "./harness.ts";

interface Servers {
  readonly mcpServers: { readonly bluebox: { readonly command: string; readonly args: readonly string[] } };
}

const PLUGIN = "plugins/bluebox";
const text = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), "utf8");
const json = <A>(file: string) => JSON.parse(text(file)) as A;
const { version } = json<{ readonly version: string }>("package.json");

describe("the packages for the agents", () => {
  test("all of them carry the same skill, the same version, and start the installed Bluebox under the name of their agent", () => {
    expect(text(`${PLUGIN}/skills/bluebox/SKILL.md`), `cp skills/bluebox/SKILL.md ${PLUGIN}/skills/bluebox/SKILL.md`).toBe(text("skills/bluebox/SKILL.md"));
    for (const manifest of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".cursor-plugin/plugin.json", "plugin.json", "gemini-extension.json"]) {
      expect(json(`${PLUGIN}/${manifest}`), manifest).toMatchObject({ name: "bluebox", version });
    }
    for (const [file, actor] of [
      [".claude-plugin/plugin.json", "'Claude Code'"],
      [".codex-plugin/mcp.json", "Codex"],
      [".cursor-plugin/plugin.json", "Cursor"],
      ["mcp_config.json", "Antigravity"],
      ["gemini-extension.json", "'Gemini CLI'"],
    ] as const) {
      const { command, args } = json<Servers>(`${PLUGIN}/${file}`).mcpServers.bluebox;
      expect([command, ...args], file).toEqual(["/bin/sh", "-c", `b=~/.local/bin/bluebox; [ -x "$b" ] || b=bluebox; exec "$b" mcp --stdio --actor ${actor}`]);
    }
  });

  test("each marketplace file leads to the small folder, and nobody gets the whole source of Bluebox", () => {
    for (const file of [".claude-plugin/marketplace.json", ".cursor-plugin/marketplace.json", ".agents/plugins/marketplace.json"]) {
      const { plugins } = json<{ readonly plugins: readonly { readonly source: string | { readonly path: string } }[] }>(file);
      expect(plugins.map(({ source }) => (typeof source === "string" ? source : source.path)), file).toEqual([`./${PLUGIN}`]);
    }
    const files = fs.readdirSync(path.join(REPO_ROOT, PLUGIN), { recursive: true, withFileTypes: true }).filter((one) => one.isFile());
    expect(files.length).toBeLessThan(15);
  });
});
