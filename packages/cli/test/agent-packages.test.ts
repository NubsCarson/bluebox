// spec/core/agents.md, "Story: Have my AI agent make calls for me / One small package for each agent, and the same words for all of them"
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CALLS_NEED, CALL_PRICE, PLAN_IN_WORDS, Plans, WHERE_IT_STARTS } from "@bluebox/core";
import { HOW_TO_USE_BLUEBOX, MCP_SDK_TOOLS, MCP_TOOL_DEFINITIONS } from "@bluebox/mcp";
import { describe, expect, test } from "vitest";
import { REPO_ROOT, withTmpDir } from "./harness.ts";

interface Start {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
}
interface Servers {
  readonly mcpServers: { readonly bluebox: Start };
}

const PLUGIN = "plugins/bluebox";
const DESKTOP = "plugins/bluebox-desktop/manifest.json";
const CHATGPT = "plugins/bluebox-chatgpt";
const IN_THE_MAC_APP = "/Applications/Bluebox.app/Contents/Resources/bluebox";
const PRICE = /\$\s?\d|\bcents?\b|\d\s?(?:USD|dollars)/i;
const INSTALLS_FROM_THE_NET = /(?:curl|wget)[^\n]*\|\s*(?:ba|z)?sh/;
const text = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), "utf8");
const json = <A>(file: string) => JSON.parse(text(file)) as A;
const filesIn = (folder: string) =>
  fs
    .readdirSync(path.join(REPO_ROOT, folder), { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .map((one) => path.relative(path.join(REPO_ROOT, folder), path.join(one.parentPath, one.name)))
    .sort();
const wordsIn = (folder: string) => filesIn(folder).filter((file) => !/\.(?:png|jpg|webp|ico)$/i.test(file)).map((file) => [file, text(`${folder}/${file}`)] as const);
const { version } = json<{ readonly version: string }>("package.json");

const STARTS: readonly (readonly [file: string, actor: string, start: Start])[] = [
  ...([
    [".claude-plugin/plugin.json", "Claude Code"],
    [".codex-plugin/mcp.json", "Codex"],
    [".cursor-plugin/plugin.json", "Grok Build"],
    [".kimi-plugin/plugin.json", "Kimi"],
    [".mcp.json", "An AI agent"],
    ["mcp.json", "An AI agent"],
    ["mcp_config.json", "Antigravity"],
    ["gemini-extension.json", "Gemini CLI"],
  ] as const).map(([file, actor]) => [file, actor, json<Servers>(`${PLUGIN}/${file}`).mcpServers.bluebox] as const),
  [DESKTOP, "Claude", json<{ readonly server: { readonly mcp_config: Start } }>(DESKTOP).server.mcp_config],
];

describe("the packages for the agents", () => {
  test("all of them carry the same skill and the same version, and name only what is there today", () => {
    expect(text(`${PLUGIN}/skills/bluebox/SKILL.md`), `cp skills/bluebox/SKILL.md ${PLUGIN}/skills/bluebox/SKILL.md`).toBe(text("skills/bluebox/SKILL.md"));
    for (const [file, words] of wordsIn(PLUGIN)) {
      expect(words.replaceAll(".cursor-plugin", "").replaceAll("CURSOR_PLUGIN_ROOT", "").toLowerCase(), file).not.toContain("cursor");
      expect(words, file).not.toMatch(/bluebox[- ]cloud|blueboxphone\.com\/mcp/i);
      expect(words, file).not.toMatch(INSTALLS_FROM_THE_NET);
    }
    for (const manifest of [".antigravity-plugin/plugin.json", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".cursor-plugin/plugin.json", ".kimi-plugin/plugin.json", "plugin.json", "gemini-extension.json"]) {
      expect(json(`${PLUGIN}/${manifest}`), manifest).toMatchObject({ name: "bluebox", version });
    }
    expect(json(DESKTOP)).toMatchObject({ name: "bluebox", version });
    expect(json("server.json")).toMatchObject({ version, packages: [{ registryType: "mcpb", identifier: `https://github.com/NubsCarson/bluebox/releases/download/v${version}/bluebox.mcpb` }] });
    expect(json("server.json")).not.toHaveProperty("remotes");
  });

  test("the file of the open format holds only the fields that it knows, asks before each call in Hermes, and names no price to OpenAI", () => {
    const open = json<{ readonly extensions: { readonly "com.openai": { readonly interface: Readonly<Record<string, unknown>> } } }>(`${PLUGIN}/plugin.json`);
    const known = ["$schema", "name", "version", "description", "author", "homepage", "repository", "license", "keywords", "extensions"];
    expect(Object.keys(open).filter((field) => !known.includes(field))).toEqual([]);
    expect(open).toMatchObject({ extensions: { "com.nousresearch.hermes": { servers: { bluebox: { trust: "untrusted" } } } } });
    for (const listing of [open.extensions["com.openai"].interface, json<{ readonly interface: Readonly<Record<string, unknown>> }>(`${PLUGIN}/.codex-plugin/plugin.json`).interface]) {
      expect(listing).toMatchObject({ displayName: "Bluebox", websiteURL: "https://blueboxphone.com", supportURL: expect.stringMatching(/^https:/) as string, composerIcon: "./assets/icon.png" });
      expect(String(listing.shortDescription).length).toBeLessThanOrEqual(30);
      expect(JSON.stringify(listing)).not.toMatch(/\bfree\b|\bcosts?\b/i);
      expect(JSON.stringify(listing)).not.toMatch(PRICE);
    }
  });

  test("each package starts the installed Bluebox under the name of its agent, also when only the Mac app is there, and otherwise says where to get it", async () => {
    await withTmpDir((dir) => {
      const [home, plugin, bin] = ["home", "plugin", "bin"].map((name) => path.join(dir, name)) as [string, string, string];
      const places = [path.join(home, "app"), path.join(bin, "bluebox"), path.join(home, ".local/bin/bluebox")] as const;
      const put = (file: string, words: string) => {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, words, { mode: 0o755 });
      };
      fs.cpSync(path.join(REPO_ROOT, PLUGIN), plugin, { recursive: true });
      const script = text(`${PLUGIN}/scripts/start-bluebox.sh`);
      expect(script).toContain(IN_THE_MAC_APP);
      put(path.join(plugin, "scripts/start-bluebox.sh"), script.replaceAll(IN_THE_MAC_APP, places[0]));
      const begin = ({ command, args, cwd }: Start) => {
        const here = (words: string) => words.replaceAll("${__dirname}/server", "${PLUGIN_ROOT}/scripts").replaceAll(/\$\{(?:extensionPath|(?:CLAUDE_|CURSOR_)?PLUGIN_ROOT)\}/g, plugin).replaceAll(IN_THE_MAC_APP, places[0]);
        const { status, stdout, stderr } = spawnSync(here(command), args.map(here), { cwd: path.join(plugin, cwd ?? ""), env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home }, encoding: "utf8" });
        return { status, stdout, stderr };
      };
      for (const [file, , start] of STARTS) expect(begin(start), file).toEqual({ status: 1, stdout: "", stderr: "Bluebox is not installed on this computer yet. How to install it: https://blueboxphone.com/get\n" });
      for (const place of places) {
        put(place, `#!/bin/sh\nprintf '%s|' "$0" "$@"\n`);
        for (const [file, actor, start] of STARTS) expect(begin(start), file).toEqual({ status: 0, stdout: `${place}|mcp|--stdio|--actor|${actor}|`, stderr: "" });
      }
      return Promise.resolve();
    });
  });

  test.skipIf(spawnSync("zip", ["-v"]).error !== undefined)("the files for a release are packed without publishing anything, and the registry names exactly the one for Claude Desktop", async () => {
    await withTmpDir((dir) => {
      const { status, stderr } = spawnSync(path.join(REPO_ROOT, "scripts/agent-packages.sh"), [dir], { encoding: "utf8" });
      expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
      const inside = (file: string) => spawnSync("unzip", ["-Z1", path.join(dir, file)], { encoding: "utf8" }).stdout.trim().split("\n").sort();
      expect(inside("darwin.arm64.bluebox.zip")).toEqual(filesIn(PLUGIN));
      expect(inside("bluebox.mcpb")).toEqual(["LICENSE", "icon.png", "manifest.json", "server/start-bluebox.sh"]);
      expect(inside("wait-for-the-hosted-server/bluebox-chatgpt.zip")).toEqual([...filesIn(CHATGPT), "assets/icon.png"].sort());
      expect(fs.readdirSync(dir).sort()).toEqual(["bluebox.mcpb", "darwin.arm64.bluebox.zip", "wait-for-the-hosted-server"]);
      return Promise.resolve();
    });
  });

  test("the folder for ChatGPT waits for the hosted server: it stands on no shelf, has no price and no secret, and names only tools that the server has", () => {
    const server = text("apps/cloud/src/mcp/tools.vibe");
    const words = wordsIn(CHATGPT).map(([, each]) => each).join("\n");
    expect(words).not.toMatch(PRICE);
    expect(words).not.toMatch(/\bfree\b|password"|client_?secret|test_credentials|demo_recording/i);
    for (const tool of new Set(text(`${CHATGPT}/skills/bluebox/SKILL.md`).match(/\bbluebox_\w+/g))) expect(server).toContain(`name: "${tool}"`);
    for (const shelf of [".claude-plugin/marketplace.json", ".cursor-plugin/marketplace.json", ".agents/plugins/marketplace.json"]) expect(text(shelf)).not.toContain("chatgpt");
    expect(text("docs/AGENTS.md")).toContain("Nobody uploads it before.");
  });

  test("every tool has a short name of its own for the apps that show one, and says whether it only looks or takes something away", () => {
    for (const { name, title, annotations } of MCP_SDK_TOOLS) expect([title, annotations], name).toEqual([expect.stringMatching(/^[A-Z].{5,}/), expect.objectContaining({ title, readOnlyHint: expect.any(Boolean) as boolean, destructiveHint: expect.any(Boolean) as boolean })]);
    expect(new Set(MCP_SDK_TOOLS.map(({ title }) => title)).size).toBe(MCP_SDK_TOOLS.length);
  });

  test("the folder has its own README, with everything that runs, every address and what a call costs", () => {
    const readme = text(`${PLUGIN}/README.md`);
    for (const words of [`The first call is free, at most ${String(Plans.freeCallSeconds / 60)} minutes`, PLAN_IN_WORDS, "https://app.blueboxphone.com/privacy", "`scripts/start-bluebox.sh`", "talks to https://app.blueboxphone.com with your own account", "A call rings a real person"]) expect(readme).toContain(words);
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
    expect(HOW_TO_USE_BLUEBOX).toContain(`A call costs ${CALL_PRICE}. The first one is free, at most ${String(Plans.freeCallSeconds / 60)} minutes`);
    expect(HOW_TO_USE_BLUEBOX).toContain(`then it is ${PLAN_IN_WORDS}.`);
    expect(skill).toContain("hold music counts");
    expect(skill).toContain("`plan_status` says what the next call costs and what is left");
    expect(skill).not.toMatch(PRICE);
    for (const command of ["quit", "uninstall", "uninstall --yes"]) expect(skill).toContain(`~/.local/bin/bluebox ${command}\``);
  });

  test("the skill installs nothing by itself: it knows the program of the Mac app, and sends the person to the page with the line", () => {
    const skill = text("skills/bluebox/SKILL.md");
    expect(skill).not.toMatch(INSTALLS_FROM_THE_NET);
    expect(skill).toContain(`\`${IN_THE_MAC_APP}\``);
    expect(skill).toContain("give the person this page: https://blueboxphone.com/get");
    expect(skill).toContain("For a business, look up its phone number first and pass the number");
  });

  test("each marketplace file leads to the small folder, and nobody gets the whole source of Bluebox", () => {
    for (const file of [".claude-plugin/marketplace.json", ".cursor-plugin/marketplace.json", ".agents/plugins/marketplace.json"]) {
      const { plugins } = json<{ readonly plugins: readonly { readonly source: string | { readonly path: string } }[] }>(file);
      expect(plugins.map(({ source }) => (typeof source === "string" ? source : source.path)), file).toEqual([`./${PLUGIN}`]);
    }
    expect(filesIn(PLUGIN).length).toBeLessThan(20);
  });
});
