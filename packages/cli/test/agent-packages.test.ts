// spec/core/agents.md, "Story: Have my AI agent make calls for me / One small package for each agent, and the same words for all of them"
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CALLS_NEED, CALL_PRICE, PLAN_IN_WORDS, Plans, WHERE_IT_STARTS } from "@bluebox/core";
import { HOW_TO_USE_BLUEBOX, MCP_SDK_TOOLS, MCP_TOOL_DEFINITIONS } from "@bluebox/mcp";
import { describe, expect, test } from "vitest";
import { REPO_ROOT, withTmpDir } from "./harness.ts";

interface Servers {
  readonly mcpServers: { readonly bluebox: { readonly command: string; readonly args: readonly string[] } };
}

const PLUGIN = "plugins/bluebox";
const text = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), "utf8");
const json = <A>(file: string) => JSON.parse(text(file)) as A;
const { version } = json<{ readonly version: string }>("package.json");

const withHome = (run: (home: string, start: () => { readonly status: number | null; readonly stdout: string; readonly stderr: string }) => void) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-plugin-"));
  try {
    run(home, () => spawnSync(path.join(REPO_ROOT, PLUGIN, "scripts/start-bluebox.sh"), [], { env: { PATH: "/usr/bin:/bin", HOME: home }, encoding: "utf8" }));
  } finally {
    fs.rmSync(home, { recursive: true });
  }
};

describe("the packages for the agents", () => {
  test("all of them carry the same skill, the same version, and start the installed Bluebox under the name of their agent", () => {
    expect(text(`${PLUGIN}/skills/bluebox/SKILL.md`), `cp skills/bluebox/SKILL.md ${PLUGIN}/skills/bluebox/SKILL.md`).toBe(text("skills/bluebox/SKILL.md"));
    expect(fs.existsSync(path.join(REPO_ROOT, PLUGIN, ".cursor-plugin"))).toBe(false);
    for (const file of fs.readdirSync(path.join(REPO_ROOT, PLUGIN), { recursive: true, withFileTypes: true }).filter((one) => one.isFile())) {
      const full = path.join(file.parentPath, file.name);
      if (!/\.(?:png|jpg|webp|ico)$/i.test(file.name)) {
        expect(fs.readFileSync(full, "utf8").toLowerCase(), full).not.toContain("cursor");
      }
    }
    for (const manifest of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", "plugin.json", "gemini-extension.json"]) {
      expect(json(`${PLUGIN}/${manifest}`), manifest).toMatchObject({ name: "bluebox", version });
    }
    for (const [file, actor] of [
      [".codex-plugin/mcp.json", "Codex"],
      ["mcp_config.json", "Antigravity"],
      ["gemini-extension.json", "'Gemini CLI'"],
    ] as const) {
      const { command, args } = json<Servers>(`${PLUGIN}/${file}`).mcpServers.bluebox;
      expect([command, ...args], file).toEqual(["/bin/sh", "-c", `b=~/.local/bin/bluebox; [ -x "$b" ] || b=bluebox; exec "$b" mcp --stdio --actor ${actor}`]);
    }
    expect(json(`${PLUGIN}/mcp.json`)).toMatchObject({
      mcpServers: { bluebox: { type: "streamable-http", url: "https://app.blueboxphone.com/mcp/openai" } },
    });
    expect(json(`${PLUGIN}/plugin.json`)).toMatchObject({
      extensions: {
        "com.openai": {
          interface: {
            displayName: "Bluebox",
            websiteURL: "https://blueboxphone.com",
          },
        },
      },
    });
    expect(json(`${PLUGIN}/.claude-plugin/plugin.json`)).toMatchObject({
      mcpServers: { "bluebox-cloud": { type: "http", url: "https://app.blueboxphone.com/mcp" } },
    });
    expect(json(`${PLUGIN}/.codex-plugin/mcp.json`)).toMatchObject({
      mcpServers: { "bluebox-cloud": { type: "streamable-http", url: "https://app.blueboxphone.com/mcp/openai" } },
    });
  });

  test("every tool has a short name of its own for the apps that show one, and says whether it only looks or takes something away", () => {
    for (const { name, title, annotations } of MCP_SDK_TOOLS) expect([title, annotations], name).toEqual([expect.stringMatching(/^[A-Z].{5,}/), expect.objectContaining({ title, readOnlyHint: expect.any(Boolean) as boolean, destructiveHint: expect.any(Boolean) as boolean })]);
    expect(new Set(MCP_SDK_TOOLS.map(({ title }) => title)).size).toBe(MCP_SDK_TOOLS.length);
  });

  // Claude's plugin directory refuses a command with its own variables, and wants a README in the folder of the plugin.
  test("Claude starts the installed Bluebox through a file of the plugin, and the folder has its own README", () => {
    const claude = json<Servers>(`${PLUGIN}/.claude-plugin/plugin.json`).mcpServers.bluebox;
    expect([claude.command, ...claude.args]).toEqual(["${CLAUDE_PLUGIN_ROOT}/scripts/start-bluebox.sh"]);
    const readme = text(`${PLUGIN}/README.md`);
    for (const words of [`The first call is free, at most ${String(Plans.freeCallSeconds / 60)} minutes`, PLAN_IN_WORDS, "https://app.blueboxphone.com/privacy"]) expect(readme).toContain(words);
    withHome((home, start) => {
      expect(start()).toMatchObject({ status: 1, stdout: "", stderr: expect.stringContaining("https://blueboxphone.com/get") as string });
      const bin = path.join(home, ".local/bin");
      fs.mkdirSync(bin, { recursive: true });
      fs.writeFileSync(path.join(bin, "bluebox"), `#!/bin/sh\nprintf '%s|' "$@"\n`, { mode: 0o755 });
      expect(start()).toMatchObject({ status: 0, stdout: "mcp|--stdio|--actor|Claude Code|" });
    });
  });

  // spec/console/calls.md, "Story: Learn what a call from my own phone is and costs / What a call needs is said before anybody pays"
  test("the README, the words for agents and the installer name the same iPhone, the same Mac and the same macOS", async () => {
    for (const file of ["README.md", "docs/AGENTS.md", "skills/bluebox/SKILL.md"]) expect(text(file), file).toContain(CALLS_NEED);
    expect(text("README.md")).toContain(WHERE_IT_STARTS);
    expect(text("skills/bluebox/SKILL.md")).toMatch(/Bluebox starts in the US\. A number in another country can be called, too\. .* may charge extra/);
    await withTmpDir((dir) => {
      const install = (chip: string, macOS: string) => {
        for (const [name, says] of [["uname", `case "$1" in -m) echo ${chip};; *) echo Darwin;; esac`], ["sysctl", "echo 0"], ["sw_vers", `echo ${macOS}`], ["xcode-select", "exit 2"]] as const) {
          fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${says}\n`, { mode: 0o755 });
        }
        const { status, stderr } = spawnSync("/bin/sh", [path.join(REPO_ROOT, "scripts/install.sh")], { env: { PATH: `${dir}:/usr/bin:/bin`, HOME: dir }, encoding: "utf8" });
        return [status, stderr] as const;
      };
      expect(install("x86_64", "15.1")).toEqual([1, expect.stringContaining("calls need a Mac with an Apple chip") as string]);
      expect(install("arm64", "14.3")).toEqual([1, expect.stringContaining("calls need macOS 14.4 or newer. This Mac has 14.3.") as string]);
      expect(install("arm64", "14.4")).toEqual([1, expect.stringContaining("command line tools") as string]);
      expect(fs.readdirSync(dir).sort()).toEqual(["sw_vers", "sysctl", "uname", "xcode-select"]);
      return Promise.resolve();
    });
  });

  // spec/core/agents.md, "Story: Have my AI agent make calls for me / An agent on this Mac can look back and delete, and what others said comes as their words"; spec/core/agents.md, "Story: Have my AI agent make calls for me / What a call costs and what is left comes from Bluebox, and every no has the way on"
  test("no words for an agent promise that a call never leaves this Mac, and the price in them is the one that is charged", () => {
    const skill = text("skills/bluebox/SKILL.md");
    const tools = MCP_TOOL_DEFINITIONS.map(({ description }) => description).join("\n");
    for (const words of [skill, tools, HOW_TO_USE_BLUEBOX, text("README.md"), text("docs/AGENTS.md")]) expect(words).not.toMatch(/nothing of it (?:goes to us|leaves)/i);
    expect(skill).toContain("its sound and words pass through the service of Bluebox and the companies that hear, think and speak for it");
    expect(skill).toContain("What you read here goes to the maker of your model");
    expect(skill).toContain(`A call costs ${CALL_PRICE}. The first one is free, at most ${String(Plans.freeCallSeconds / 60)} minutes, without a card.`);
    expect(skill).toContain("Hold music counts");
    expect(skill).toContain(`Then it is ${PLAN_IN_WORDS}.`);
    expect(HOW_TO_USE_BLUEBOX).toContain(`A call costs ${CALL_PRICE}.`);
    expect(skill).toContain("`plan_status` says what is left");
    for (const command of ["quit", "uninstall", "uninstall --yes"]) expect(skill).toContain(`~/.local/bin/bluebox ${command}\``);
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
