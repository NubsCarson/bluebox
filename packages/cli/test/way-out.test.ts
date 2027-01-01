// spec/core/agents.md, "Story: Have my AI agent make calls for me / Whoever wants Bluebox gone gets it gone, and hears what is left"
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { CLOUD_ADDRESS } from "@bluebox/core";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { saveHostedKey } from "../src/hosted.ts";
import { withBlueboxStore } from "../src/index.ts";
import { deskAtWork } from "../src/pick-up/desk.ts";
import { wayOut } from "../src/way-out.ts";
import { KEY } from "./cloud-rig.ts";
import { withTmpDir } from "./harness.ts";
import { withStranger } from "./stranger.ts";

const OTHERS = '[mcp_servers.other]\ncommand = "other"';

test("what one line installed is gone after one yes, what belongs to others stays, and before the yes nothing changes", async () => {
  await withTmpDir(async (dir) => {
    const home = fs.realpathSync(dir);
    const at = (...names: readonly string[]) => path.join(home, ...names);
    const write = (place: string, text: string) => {
      fs.mkdirSync(path.dirname(at(place)), { recursive: true });
      fs.writeFileSync(at(place), text);
    };
    const program = ".local/share/bluebox";
    write(`${program}/app-20270101010101/skills/bluebox/SKILL.md`, "---\nname: bluebox\n---\nnew words, ~/.local/bin/bluebox do setup_next");
    for (const part of ["app-20261231010101/old", "node-v26.13.0/bin/node", "tools/pnpm", "packages/store", "cache/uv/wheel", "install.log"]) write(`${program}/${part}`, "x");
    fs.symlinkSync(at(program, "app-20270101010101"), at(program, "current"));
    write(`${program}/my own notes.txt`, "not from Bluebox");
    write(".local/bin/bluebox", `#!/bin/sh\nexec node "${at(program)}/current/packages/cli/src/main.ts" "$@"\n`);
    write(".local/bin/other", "x");
    write(".bluebox/console-key", "a key");
    write(".bluebox/BlueboxHelper.app/Contents/Info.plist", "x");
    write("HAL/BlackHole2ch.driver/Contents/Info.plist", "x");
    saveHostedKey(at(".bluebox"), { address: CLOUD_ADDRESS, key: KEY });
    write(".codex/config.toml", `${OTHERS}\n\n[mcp_servers.bluebox]\ncommand = "${at(".local/bin/bluebox")}"\nargs = ["mcp"]\n`);
    write(".codex/skills/bluebox/SKILL.md", "---\nname: bluebox\n---\nolder words, ~/.local/bin/bluebox do call_start");
    write(".cursor/mcp.json", JSON.stringify({ mcpServers: { other: { command: "other" } } }));
    write(".cursor/skills/bluebox/SKILL.md", "---\nname: bluebox\n---\nwords that somebody else wrote");
    write(".gemini/settings.json", "{}");
    write(".gemini/extensions/bluebox/gemini-extension.json", '{ "name": "bluebox" }');
    await withBlueboxStore(at(".bluebox"), (store) => Effect.runPromise(store.listAllCalls()));
    const way = { dataDir: at(".bluebox"), rootDir: at(program, "current"), entry: { command: at(".local/bin/bluebox"), args: ["mcp"] }, home, soundPart: at("HAL/BlackHole2ch.driver") };
    const everything = () => fs.readdirSync(home, { recursive: true }).map(String).filter((name) => !/bluebox\.db/.test(name)).sort();

    const before = everything();
    expect(await wayOut(way, false)).toMatchObject({ ok: true, gives: { isGone: false, calls: 0, agents: ["Codex", "Gemini CLI"], left: expect.arrayContaining([at(".bluebox"), at(".local/bin/bluebox"), at(program, "app-20270101010101")]) as string[] } });
    expect(everything()).toEqual(before);

    const gone = await wayOut(way, true);
    expect(gone).toMatchObject({ ok: true, gives: { isGone: true, left: [], agents: ["Codex"], plugins: ["Gemini CLI"] } });
    expect(JSON.stringify(gone)).toMatch(/Your account stays, and a plan or a copied voice in it, too.*BlackHole stays.*may still stand in the lists of System Settings/);
    for (const place of [".bluebox", ".local/bin/bluebox", `${program}/current`, `${program}/tools`, `${program}/cache`, `${program}/node-v26.13.0`, ".codex/skills/bluebox"]) expect(fs.existsSync(at(place)), place).toBe(false);
    expect(fs.readdirSync(at(program))).toEqual(["my own notes.txt"]);
    expect(fs.readFileSync(at(".codex/config.toml"), "utf8").trim()).toBe(OTHERS);
    for (const place of [".local/bin/other", ".cursor/skills/bluebox/SKILL.md", ".cursor/mcp.json"]) expect(fs.existsSync(at(place)), place).toBe(true);
  });
}, 30_000);

test("a folder with another name, and a program that runs from its source, are never deleted", async () => {
  await withTmpDir(async (home) => {
    const dataDir = path.join(home, "Documents");
    await withBlueboxStore(dataDir, (store) => Effect.runPromise(store.listAllCalls()));
    fs.writeFileSync(path.join(dataDir, "letter.txt"), "mine");
    const rootDir = path.join(home, "source");
    fs.mkdirSync(rootDir);
    expect(await wayOut({ dataDir, rootDir, entry: { command: "bluebox", args: [] }, home, soundPart: path.join(home, "none") }, true)).toMatchObject({ ok: true, gives: { folders: [], stays: expect.not.arrayContaining([expect.stringMatching(/account|BlackHole|System Settings/)]) as string[] } });
    expect([fs.existsSync(path.join(dataDir, "letter.txt")), fs.existsSync(rootDir)]).toEqual([true, true]);
  });
}, 30_000);

test("an agent lets it sleep, wakes it again, and takes it away only without a call on the line; then nothing of it is awake", async () => {
  await withStranger(async (stranger) => {
    const run = (...words: readonly string[]) =>
      promisify(execFile)(stranger.bluebox, [...words], { encoding: "utf8" }).catch((cause: unknown) => cause as { readonly stdout: string; readonly stderr: string });
    const use = async (tool: string, asked: Readonly<Record<string, unknown>> = {}) => JSON.parse((await run("do", tool, JSON.stringify(asked))).stdout) as Readonly<Record<string, unknown>>;
    const isAwake = () => fetch(`http://127.0.0.1:${String(stranger.port)}/health`).then(({ ok }) => ok).catch(() => false);
    const data = path.join(stranger.dir, "bluebox");
    for (const waits of [30, 30]) await use("setup_next", { waitSeconds: waits });
    await use("setup_next", { iPhoneIsOn: true });
    await use("pick_up", { change: "on", until: "2 hours", name: "Ann" });
    expect([await isAwake(), deskAtWork(data) !== undefined]).toEqual([true, true]);

    expect((await run("quit")).stdout).toContain("Bluebox sleeps now. It picks up no calls.");
    expect([await isAwake(), deskAtWork(data)]).toEqual([false, undefined]);
    expect((await run("quit")).stdout).toContain("Bluebox was asleep already.");
    expect(await use("pick_up", { change: "look" })).toMatchObject({ isOn: false });
    expect(await isAwake()).toBe(true);

    const { errandId } = await use("call_start", { who: "Luigi's in Harborview", what: "Get a table for 4 on Friday at 7. Half an hour later is fine." });
    for (const words of [["uninstall", "--yes"], ["uninstall"], ["quit"]]) expect((await run(...words)).stderr).toContain("Nothing was done, because a call is running or its line may still be open.");
    await use("call_hangup", { errandId });
    while ((await use("call_status", { errandId, waitSeconds: 45 })).isOver !== true);

    const first = (await run("uninstall")).stdout;
    expect(first).toContain("Nothing was deleted yet.");
    expect(first).toContain("  1 call with every word, the saved names and numbers, and the settings, with the key of your account\n");
    expect(first).toContain(`Then: ${stranger.bluebox} uninstall --yes`);
    expect(first).toContain(`  ${data}\n`);
    expect([fs.existsSync(data), await isAwake()]).toEqual([true, true]);
    const last = (await run("uninstall", "--yes")).stdout;
    expect(last).toContain("Bluebox is gone from this computer.\n");
    expect([fs.existsSync(data), await isAwake()]).toEqual([false, false]);
  });
}, 240_000);
