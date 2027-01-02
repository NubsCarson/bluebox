// spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens / An AI app is connected with one click in Bluebox, and stays connected until the person takes it back"
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isRecord, tryParseJsonRecord } from "@bluebox/core";
import { readTextIfExists, writePrivateFile } from "@bluebox/voice";
import type { HomeAnswer } from "./home-calls.ts";

const NAME = "bluebox";
const SHARED_SKILLS = ".agents/skills";
const LONGEST_COMMAND_MS = 20_000;
const CODEX_WAITS = "startup_timeout_sec = 60\ntool_timeout_sec = 180\n";
const YAML_PART = /^ {2}bluebox:[^\n]*\n(?: {4,}[^\n]*\n?)*/m;
const YAML_SERVERS = /^mcp_servers:[^\S\n]*(?:#[^\n]*)?\n/m;
const CODEX_PART = /^\[mcp_servers\.bluebox(?:\.[^\]]+)?\][^\n]*(?:\n(?!\[)[^\n]*)*\n?/gm;

export interface AppEntry {
  readonly command: string;
  readonly args: readonly string[];
}

export interface AiApp {
  readonly app: string;
  readonly name: string;
  readonly isConnected: boolean;
  readonly next: string;
}

interface Kind {
  readonly app: string;
  readonly name: string;
  readonly folder: string;
  readonly orFolder?: string;
  readonly settings: string;
  readonly skills?: string;
  readonly skillsBefore?: string;
  readonly marks: readonly string[];
  readonly plugin?: { readonly file: string; readonly mark: RegExp };
  readonly isConnected: (text: string) => boolean;
  readonly change: (home: string, settings: string, entry: AppEntry | undefined) => Promise<boolean>;
}

function serversIn(text: string): Readonly<Record<string, unknown>> {
  const { mcpServers } = tryParseJsonRecord(text) ?? {};
  return isRecord(mcpServers) ? mcpServers : {};
}

function serversOfMcp(text: string): Readonly<Record<string, unknown>> {
  const { mcp } = tryParseJsonRecord(text) ?? {};
  return isRecord(mcp) && isRecord(mcp.servers) ? mcp.servers : {};
}

function writeSettings(file: string, text: string): void {
  writePrivateFile(fs.existsSync(file) ? fs.realpathSync(file) : file, text);
}

function changeServers(shape: (entry: AppEntry) => unknown): Kind["change"] {
  return (_home, file, entry) => {
    const text = readTextIfExists(file) ?? "";
    const settings = text.trim() === "" ? {} : tryParseJsonRecord(text);
    if (settings === undefined) return Promise.resolve(false);
    const { [NAME]: _before, ...others } = serversIn(text);
    writeSettings(file, `${JSON.stringify({ ...settings, mcpServers: { ...others, ...(entry === undefined ? {} : { [NAME]: shape(entry) }) } }, undefined, 2)}\n`);
    return Promise.resolve(true);
  };
}

function changeServersOfMcp(shape: (entry: AppEntry) => unknown): Kind["change"] {
  return (_home, file, entry) => {
    const text = readTextIfExists(file) ?? "";
    const settings = text.trim() === "" ? {} : tryParseJsonRecord(text);
    if (settings === undefined) return Promise.resolve(false);
    const { [NAME]: _before, ...others } = serversOfMcp(text);
    const mcp = { ...(isRecord(settings.mcp) ? settings.mcp : {}), servers: { ...others, ...(entry === undefined ? {} : { [NAME]: shape(entry) }) } };
    writeSettings(file, `${JSON.stringify({ ...settings, mcp }, undefined, 2)}\n`);
    return Promise.resolve(true);
  };
}

function changeYaml(_home: string, file: string, entry: AppEntry | undefined): Promise<boolean> {
  const before = readTextIfExists(file) ?? "";
  const others = before.replace(YAML_PART, "");
  const part = entry === undefined ? "" : `  ${NAME}:\n    command: ${JSON.stringify(entry.command)}\n    args: ${JSON.stringify(entry.args)}\n`;
  const hasServers = YAML_SERVERS.test(others);
  if (/^mcp_servers:[^\S\n]*[^\s#]/m.test(others)) return Promise.resolve(false);
  const next = part === "" ? others : hasServers ? others.replace(YAML_SERVERS, (line) => `${line}${part}`) : `${others.trimEnd()}${others.trim() === "" ? "" : "\n\n"}mcp_servers:\n${part}`;
  writeSettings(file, next);
  return Promise.resolve(true);
}

function changeToml(_home: string, file: string, entry: AppEntry | undefined): Promise<boolean> {
  const others = (readTextIfExists(file) ?? "").replace(CODEX_PART, "").trimEnd();
  const part = entry === undefined ? "" : `[mcp_servers.${NAME}]\ncommand = ${JSON.stringify(entry.command)}\nargs = ${JSON.stringify(entry.args)}\n${CODEX_WAITS}`;
  writeSettings(file, [others, part].filter((each) => each !== "").join("\n\n") + (part === "" ? "\n" : ""));
  return Promise.resolve(true);
}

function run(command: string, args: readonly string[]): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(command, [...args], { timeout: LONGEST_COMMAND_MS }, (error) => resolve(error === null));
  });
}

async function askClaudeCode(home: string, _file: string, entry: AppEntry | undefined): Promise<boolean> {
  const places = [path.join(home, ".local/bin/claude"), path.join(home, ".claude/local/claude"), "/opt/homebrew/bin/claude", "/usr/local/bin/claude"];
  const claude = places.find((place) => fs.existsSync(place)) ?? "claude";
  const removed = await run(claude, ["mcp", "remove", "--scope", "user", NAME]);
  return entry === undefined ? removed : run(claude, ["mcp", "add", "--scope", "user", NAME, "--", entry.command, ...entry.args]);
}

const changeJson = changeServers((entry) => entry);
const inJson = (text: string) => NAME in serversIn(text);
const inMcp = (text: string) => NAME in serversOfMcp(text);
const inToml = (text: string) => /^\[mcp_servers\.bluebox\]/m.test(text);
const KINDS: readonly Kind[] = [
  { app: "claude", name: "Claude", folder: "Library/Application Support/Claude", settings: "Library/Application Support/Claude/claude_desktop_config.json", marks: [], isConnected: inJson, change: changeJson },
  { app: "claude-code", name: "Claude Code", folder: ".claude", settings: ".claude.json", skills: ".claude/skills", marks: ["CLAUDECODE"], plugin: { file: ".claude/plugins/installed_plugins.json", mark: /"bluebox@[^"]*"/ }, isConnected: inJson, change: askClaudeCode },
  { app: "codex", name: "Codex", folder: ".codex", settings: ".codex/config.toml", skills: SHARED_SKILLS, skillsBefore: ".codex/skills", marks: ["CODEX_THREAD_ID", "CODEX_CI", "CODEX_SANDBOX"], plugin: { file: ".codex/config.toml", mark: /^\[plugins\."bluebox@[^"]*"\]\s*\nenabled = true/m }, isConnected: inToml, change: changeToml },
  { app: "copilot", name: "VS Code with Copilot", folder: ".copilot", orFolder: "Library/Application Support/Code/User", settings: ".copilot/mcp-config.json", skills: ".copilot/skills", marks: [], plugin: { file: ".copilot/installed-plugins/bluebox/bluebox/plugin.json", mark: /"name": "bluebox"/ }, isConnected: inJson, change: changeServers((entry) => ({ type: "stdio", ...entry, tools: ["*"] })) },
  { app: "cursor", name: "Grok Build", folder: ".cursor", settings: ".cursor/mcp.json", skills: ".cursor/skills", marks: ["CURSOR_AGENT", "CURSOR_TRACE_ID"], isConnected: inJson, change: changeJson },
  { app: "grok", name: "Grok", folder: ".grok", settings: ".grok/config.toml", skills: ".grok/skills", marks: [], isConnected: inToml, change: changeToml },
  { app: "gemini", name: "Gemini CLI", folder: ".gemini/settings.json", settings: ".gemini/settings.json", skills: ".gemini/skills", marks: ["GEMINI_CLI"], plugin: { file: ".gemini/extensions/bluebox/gemini-extension.json", mark: /"name": "bluebox"/ }, isConnected: inJson, change: changeJson },
  { app: "antigravity", name: "Antigravity", folder: ".gemini/config", settings: ".gemini/config/mcp_config.json", skills: ".gemini/config/skills", marks: ["ANTIGRAVITY_AGENT", "ANTIGRAVITY_CLI"], plugin: { file: ".gemini/config/plugins/bluebox/plugin.json", mark: /"name": "bluebox"/ }, isConnected: inJson, change: changeJson },
  { app: "opencode", name: "OpenCode", folder: ".config/opencode", settings: ".config/opencode/opencode.json", skills: ".config/opencode/skills", marks: ["OPENCODE"], isConnected: inMcp, change: changeServersOfMcp(({ command, args }) => ({ type: "local", command: [command, ...args] })) },
  { app: "openclaw", name: "OpenClaw", folder: ".openclaw", settings: ".openclaw/openclaw.json", skills: ".openclaw/skills", marks: ["OPENCLAW_SHELL"], isConnected: inMcp, change: changeServersOfMcp((entry) => entry) },
  { app: "hermes", name: "Hermes", folder: ".hermes", settings: ".hermes/config.yaml", skills: ".hermes/skills", marks: ["HERMES_SESSION_ID"], isConnected: (text) => /^ {2}bluebox:/m.test(text), change: changeYaml },
];

export function appThatAsks(env: NodeJS.ProcessEnv): { readonly app: string; readonly name: string } | undefined {
  return KINDS.find(({ marks }) => marks.some((mark) => (env[mark] ?? "") !== ""));
}

function isThere(home: string, { folder, orFolder = folder }: Kind): boolean {
  return [folder, orFolder].some((one) => fs.existsSync(path.join(home, one)));
}

export function skillFolders(home: string): readonly { readonly name: string; readonly folder: string; readonly isThere: boolean }[] {
  return KINDS.flatMap((kind) => (kind.skills === undefined ? [] : [{ name: kind.name, folder: path.join(home, kind.skills), isThere: isThere(home, kind) }]));
}

export function nameOfTheAgent(env: NodeJS.ProcessEnv): string {
  return appThatAsks(env)?.name ?? "";
}

function isOurSkill(text: string, ours: string): boolean {
  return text === ours || (/^---\nname: bluebox\n/.test(text) && text.includes("~/.local/bin/bluebox do "));
}

function realPlace(file: string): string {
  return fs.existsSync(file) ? fs.realpathSync(file) : file;
}

function takeSkillAway(file: string, ours: string): void {
  if (!isOurSkill(readTextIfExists(file) ?? "", ours)) return;
  fs.rmSync(file);
  if (fs.readdirSync(path.dirname(file)).length === 0) fs.rmdirSync(path.dirname(file));
}

export interface AiApps {
  readonly answer: (method: string, asked: Readonly<Record<string, unknown>> | undefined) => Promise<HomeAnswer<{ readonly apps: readonly AiApp[] }>>;
}

export function createAiApps(options: { readonly entry: AppEntry; readonly skill: string | undefined; readonly home?: string }): AiApps {
  const { entry, skill, home = os.homedir() } = options;
  const hasPlugin = ({ plugin }: Kind) => plugin !== undefined && plugin.mark.test(readTextIfExists(path.join(home, plugin.file)) ?? "");
  const hasSettings = ({ settings, isConnected }: Kind) => isConnected(readTextIfExists(path.join(home, settings)) ?? "");
  const skillIn = (folder: string) => path.join(home, folder, NAME, "SKILL.md");
  const shared = skillIn(SHARED_SKILLS);
  const isItsOwn = (file: string) => realPlace(file) !== realPlace(shared);
  const giveSkill = ({ skills, skillsBefore }: Kind, isWanted: boolean): void => {
    if (skills === undefined || skill === undefined) return;
    const ours = fs.readFileSync(skill, "utf8");
    const words = readTextIfExists(shared) ?? "";
    const mayShare = words === "" || isOurSkill(words, ours);
    const own = skillIn(mayShare ? skills : (skillsBefore ?? skills));
    const old = skillsBefore === undefined ? [] : [skillIn(skillsBefore)];
    if (isWanted) for (const file of [...(mayShare ? [shared] : []), ...[own].filter(isItsOwn)]) writePrivateFile(file, ours);
    for (const file of (isWanted ? old.filter((each) => each !== own) : [skillIn(skills), ...old]).filter(isItsOwn)) takeSkillAway(file, ours);
    if (!isWanted && !KINDS.some((kind) => kind.skills !== undefined && hasSettings(kind))) takeSkillAway(shared, ours);
  };
  const look = (): readonly AiApp[] =>
    KINDS.filter((kind) => isThere(home, kind)).map((kind) => ({
      app: kind.app,
      name: kind.name,
      isConnected: hasPlugin(kind) || hasSettings(kind),
      next: `Close ${kind.name} and open it again, once. Then just ask it to call somebody.`,
    }));
  return {
    answer: async (method, asked) => {
      if (method === "GET") return { ok: true, gives: { apps: look() } };
      const kind = KINDS.find(({ app }) => app === asked?.app);
      if (kind === undefined || !look().some(({ app }) => app === kind.app)) return { ok: false, error: "not_found", message: "This app is not on this Mac." };
      if (method === "POST" && hasPlugin(kind)) return { ok: true, gives: { apps: look() } };
      const wanted = method === "POST" ? { ...entry, args: [...entry.args, "--actor", kind.name] } : undefined;
      if (!(await kind.change(home, path.join(home, kind.settings), wanted))) {
        return { ok: false, error: "failed", message: `Bluebox could not change the settings of ${kind.name}. Nothing was changed.` };
      }
      giveSkill(kind, wanted !== undefined);
      return { ok: true, gives: { apps: look() } };
    },
  };
}
