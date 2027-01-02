// spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens / An AI app is connected with one click in Bluebox, and stays connected until the person takes it back"
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { createAiApps, nameOfTheAgent, type AiApp } from "../src/ai-apps.ts";
import { REPO_ROOT, withTmpDir } from "./harness.ts";

const ENTRY = { command: "/Users/dave/bin/bluebox", args: ["mcp", "--stdio"] };
const CLAUDE = "Library/Application Support/Claude/claude_desktop_config.json";

async function withHome(run: (home: string, apps: ReturnType<typeof createAiApps>) => Promise<void>): Promise<void> {
  await withTmpDir(async (home) => {
    const skill = path.join(home, "SKILL.md");
    fs.writeFileSync(skill, "# Bluebox\n");
    await run(home, createAiApps({ entry: ENTRY, skill, home }));
  });
}

const put = (home: string, file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true });
  fs.writeFileSync(path.join(home, file), text);
};
const read = (home: string, file: string) => fs.readFileSync(path.join(home, file), "utf8");
const shown = async (answer: ReturnType<ReturnType<typeof createAiApps>["answer"]>): Promise<readonly AiApp[]> => {
  const given = await answer;
  if (!given.ok) throw new Error(given.message);
  return given.gives.apps;
};

describe("one click connects an AI app on this Mac", () => {
  test("only apps that are there are shown, the click writes only our part, and taking it back leaves the rest as it was", async () => {
    await withHome(async (home, apps) => {
      expect(await shown(apps.answer("GET", undefined))).toEqual([]);
      const before = { theme: "dark", mcpServers: { files: { command: "files" } } };
      put(home, CLAUDE, JSON.stringify(before));
      put(home, ".codex/config.toml", 'model = "x"\n\n[mcp_servers.files]\ncommand = "files"\n');
      expect((await shown(apps.answer("GET", undefined))).map(({ app, isConnected }) => [app, isConnected])).toEqual([
        ["claude", false],
        ["codex", false],
      ]);

      const [claude] = await shown(apps.answer("POST", { app: "claude" }));
      expect(claude).toMatchObject({ name: "Claude", isConnected: true, next: expect.stringContaining("Close Claude and open it again") as string });
      expect(JSON.parse(read(home, CLAUDE))).toEqual({ ...before, mcpServers: { ...before.mcpServers, bluebox: { ...ENTRY, args: [...ENTRY.args, "--actor", "Claude"] } } });
      await shown(apps.answer("POST", { app: "claude" }));
      await shown(apps.answer("DELETE", { app: "claude" }));
      expect(JSON.parse(read(home, CLAUDE))).toEqual(before);

      const toml = read(home, ".codex/config.toml");
      for (let again = 0; again < 2; again += 1) await shown(apps.answer("POST", { app: "codex" }));
      expect(read(home, ".codex/config.toml")).toBe(`${toml}\n[mcp_servers.bluebox]\ncommand = "/Users/dave/bin/bluebox"\nargs = ["mcp","--stdio","--actor","Codex"]\nstartup_timeout_sec = 60\ntool_timeout_sec = 180\n`);
      expect(read(home, ".agents/skills/bluebox/SKILL.md")).toBe("# Bluebox\n");
      await shown(apps.answer("DELETE", { app: "codex" }));
      expect(read(home, ".codex/config.toml")).toBe(toml);
      expect(fs.existsSync(path.join(home, ".agents/skills/bluebox"))).toBe(false);
    });
  });

  test("the words lie once where several agents read them, Codex does not find them twice, and the words of somebody else stay", async () => {
    await withHome(async (home, apps) => {
      const [codexBefore, shared, grok] = [".codex/skills/bluebox/SKILL.md", ".agents/skills/bluebox/SKILL.md", ".grok/skills/bluebox/SKILL.md"];
      const isThere = (file: string) => fs.existsSync(path.join(home, file));
      put(home, ".grok/config.toml", "");
      put(home, codexBefore, "---\nname: bluebox\n---\nolder words, ~/.local/bin/bluebox do call_start");
      for (const app of ["codex", "grok"]) await shown(apps.answer("POST", { app }));
      expect([isThere(codexBefore), read(home, shared), read(home, grok)]).toEqual([false, "# Bluebox\n", "# Bluebox\n"]);
      await shown(apps.answer("DELETE", { app: "codex" }));
      expect([isThere(shared), isThere(grok)]).toEqual([true, true]);
      await shown(apps.answer("DELETE", { app: "grok" }));
      expect([isThere(shared), isThere(grok)]).toEqual([false, false]);

      fs.mkdirSync(path.join(home, ".agents/skills/bluebox"), { recursive: true });
      fs.symlinkSync(path.join(home, ".agents/skills/bluebox"), path.join(home, ".codex/skills/bluebox"));
      for (const method of ["POST", "DELETE"]) await shown(apps.answer(method, { app: "codex" }));
      expect([isThere(shared), fs.lstatSync(path.join(home, ".codex/skills/bluebox")).isSymbolicLink()]).toEqual([false, true]);
      fs.unlinkSync(path.join(home, ".codex/skills/bluebox"));

      put(home, shared, "words that somebody else wrote");
      await shown(apps.answer("POST", { app: "codex" }));
      expect([read(home, shared), read(home, codexBefore)]).toEqual(["words that somebody else wrote", "# Bluebox\n"]);
      await shown(apps.answer("DELETE", { app: "codex" }));
      expect([read(home, shared), isThere(codexBefore)]).toEqual(["words that somebody else wrote", false]);
    });
  });

  test("VS Code with Copilot is there as soon as VS Code is, and gets it in the settings of Copilot, which its command line reads, too", async () => {
    await withHome(async (home, apps) => {
      fs.mkdirSync(path.join(home, "Library/Application Support/Code/User"), { recursive: true });
      expect((await shown(apps.answer("GET", undefined))).map(({ name, isConnected }) => [name, isConnected])).toEqual([["VS Code with Copilot", false]]);
      const [copilot] = await shown(apps.answer("POST", { app: "copilot" }));
      expect(copilot?.isConnected).toBe(true);
      expect(JSON.parse(read(home, ".copilot/mcp-config.json"))).toEqual({ mcpServers: { bluebox: { type: "stdio", ...ENTRY, args: [...ENTRY.args, "--actor", "VS Code with Copilot"], tools: ["*"] } } });
      expect(read(home, ".copilot/skills/bluebox/SKILL.md")).toBe("# Bluebox\n");
      await shown(apps.answer("DELETE", { app: "copilot" }));
      expect(JSON.parse(read(home, ".copilot/mcp-config.json"))).toEqual({ mcpServers: {} });
      put(home, ".copilot/installed-plugins/bluebox/bluebox/plugin.json", fs.readFileSync(path.join(REPO_ROOT, "plugins/bluebox/plugin.json"), "utf8"));
      expect((await shown(apps.answer("POST", { app: "copilot" })))[0]?.isConnected).toBe(true);
      expect(JSON.parse(read(home, ".copilot/mcp-config.json"))).toEqual({ mcpServers: {} });
    });
  });

  test("Grok Build and the Grok of the terminal get it in their own settings, which are those of Cursor and a file like the one of Codex", async () => {
    await withHome(async (home, apps) => {
      put(home, ".cursor/mcp.json", JSON.stringify({ mcpServers: { files: { command: "files" } } }));
      put(home, ".grok/config.toml", '[compat.claude]\nmcps = true\n');
      const toml = read(home, ".grok/config.toml");
      expect((await shown(apps.answer("GET", undefined))).map(({ name, isConnected }) => [name, isConnected])).toEqual([["Grok Build", false], ["Grok", false]]);
      for (const app of ["cursor", "grok"]) expect((await shown(apps.answer("POST", { app }))).find((one) => one.app === app)?.isConnected, app).toBe(true);
      expect(JSON.parse(read(home, ".cursor/mcp.json"))).toEqual({ mcpServers: { files: { command: "files" }, bluebox: { ...ENTRY, args: [...ENTRY.args, "--actor", "Grok Build"] } } });
      expect(read(home, ".grok/config.toml")).toBe(`${toml}\n[mcp_servers.bluebox]\ncommand = "/Users/dave/bin/bluebox"\nargs = ["mcp","--stdio","--actor","Grok"]\nstartup_timeout_sec = 60\ntool_timeout_sec = 180\n`);
      expect(read(home, ".grok/skills/bluebox/SKILL.md")).toBe("# Bluebox\n");
      await shown(apps.answer("DELETE", { app: "grok" }));
      expect(read(home, ".grok/config.toml")).toBe(toml);
    });
  });

  test("OpenCode, OpenClaw, Gemini, Antigravity and Hermes get it where each of them looks, and nothing else of their settings changes", async () => {
    await withHome(async (home, apps) => {
      const entryFor = (name: string) => ({ ...ENTRY, args: [...ENTRY.args, "--actor", name] });
      const before = { model: "x", mcp: { timeout: { startup: 9 }, servers: { files: { type: "local", command: ["files"] } } } };
      put(home, ".config/opencode/opencode.json", JSON.stringify(before));
      put(home, ".openclaw/openclaw.json", "{}");
      put(home, ".gemini/settings.json", JSON.stringify({ theme: "dark" }));
      put(home, ".gemini/config/mcp_config.json", "");
      const yaml = "model: x\n\nmcp_servers:\n  files:\n    command: files\n\nskin: dark\n";
      put(home, ".hermes/config.yaml", yaml);
      for (const app of ["opencode", "openclaw", "gemini", "antigravity", "hermes"]) {
        for (let again = 0; again < 2; again += 1) expect((await shown(apps.answer("POST", { app }))).find((one) => one.app === app)?.isConnected, app).toBe(true);
      }
      const json = (file: string) => JSON.parse(read(home, file)) as unknown;
      expect(json(".config/opencode/opencode.json")).toEqual({ ...before, mcp: { ...before.mcp, servers: { ...before.mcp.servers, bluebox: { type: "local", command: [ENTRY.command, ...ENTRY.args, "--actor", "OpenCode"] } } } });
      expect(json(".openclaw/openclaw.json")).toEqual({ mcp: { servers: { bluebox: entryFor("OpenClaw") } } });
      expect(json(".gemini/settings.json")).toEqual({ theme: "dark", mcpServers: { bluebox: entryFor("Gemini CLI") } });
      expect(json(".gemini/config/mcp_config.json")).toEqual({ mcpServers: { bluebox: entryFor("Antigravity") } });
      expect(read(home, ".hermes/config.yaml")).toBe(yaml.replace("mcp_servers:\n", `mcp_servers:\n  bluebox:\n    command: "${ENTRY.command}"\n    args: ["mcp","--stdio","--actor","Hermes"]\n`));
      expect(fs.existsSync(path.join(home, ".config/opencode/skills/bluebox/SKILL.md"))).toBe(true);
      for (const app of ["opencode", "hermes"]) await shown(apps.answer("DELETE", { app }));
      expect(json(".config/opencode/opencode.json")).toEqual(before);
      expect(read(home, ".hermes/config.yaml")).toBe(yaml);
      put(home, ".hermes/config.yaml", "mcp_servers: {}\n");
      expect(await apps.answer("POST", { app: "hermes" })).toMatchObject({ ok: false, error: "failed" });
    });
  });

  test("the agent that asks is known by its own mark, and one that got Bluebox as a plugin is left as it is", async () => {
    expect([{ CLAUDECODE: "1" }, { CODEX_THREAD_ID: "x" }, { GEMINI_CLI: "1" }, { OPENCODE: "1" }, { CURSOR_AGENT: "1" }, {}].map((env) => nameOfTheAgent(env))).toEqual(["Claude Code", "Codex", "Gemini CLI", "OpenCode", "Grok Build", ""]);
    await withHome(async (home, apps) => {
      const toml = '[plugins."bluebox@bluebox"]\nenabled = true\n';
      put(home, ".codex/config.toml", toml);
      put(home, ".claude/plugins/installed_plugins.json", '{"plugins":{"bluebox@bluebox":[]}}');
      put(home, ".gemini/extensions/bluebox/gemini-extension.json", fs.readFileSync(path.join(REPO_ROOT, "plugins/bluebox/gemini-extension.json"), "utf8"));
      put(home, ".gemini/settings.json", "{}");
      put(home, ".gemini/config/plugins/bluebox/plugin.json", fs.readFileSync(path.join(REPO_ROOT, "plugins/bluebox/plugin.json"), "utf8"));
      for (const app of ["codex", "claude-code", "gemini", "antigravity"]) expect((await shown(apps.answer("POST", { app }))).find((one) => one.app === app)?.isConnected, app).toBe(true);
      expect(read(home, ".codex/config.toml")).toBe(toml);
      expect(read(home, ".gemini/settings.json")).toBe("{}");
      for (const nothing of [".codex/skills", ".gemini/skills", ".gemini/config/skills", ".gemini/config/mcp_config.json"]) expect(fs.existsSync(path.join(home, nothing)), nothing).toBe(false);
    });
  });

  test("Claude Code is asked through its own command, and settings that cannot be read are left alone", async () => {
    await withHome(async (home, apps) => {
      const said = path.join(home, "said");
      put(home, ".local/bin/claude", `#!/bin/sh\necho "$@" >> "${said}"\n`);
      fs.chmodSync(path.join(home, ".local/bin/claude"), 0o755);
      fs.mkdirSync(path.join(home, ".claude"));
      await shown(apps.answer("POST", { app: "claude-code" }));
      expect(fs.readFileSync(said, "utf8")).toBe("mcp remove --scope user bluebox\nmcp add --scope user bluebox -- /Users/dave/bin/bluebox mcp --stdio --actor Claude Code\n");
      expect(read(home, ".claude/skills/bluebox/SKILL.md")).toBe("# Bluebox\n");

      put(home, ".cursor/mcp.json", "{ // mine\n");
      expect(await apps.answer("POST", { app: "cursor" })).toMatchObject({ ok: false, error: "failed" });
      expect(read(home, ".cursor/mcp.json")).toBe("{ // mine\n");
      for (const app of ["claude", "../evil", undefined]) expect(await apps.answer("POST", { app })).toMatchObject({ ok: false, error: "not_found" });
    });
  });
});
