// spec/core/agents.md, "Story: Have my AI agent make calls for me"
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";
import { CONTACTS_JXA_SCRIPT, searchContacts } from "@bluebox/mcp";
import { getTheSoundPart } from "../src/agent-set-up.ts";
import { lookInContacts } from "../src/in-contacts.ts";
import { withTmpDir } from "./harness.ts";
import { withStranger, type Stranger } from "./stranger.ts";

type Said = Readonly<Record<string, unknown>> & { readonly theirWords?: { readonly about: string; readonly words: unknown } };
const AT_LUIGIS = { who: "Luigi's in Harborview", what: "Get a table for 4 on Friday at 7. Half an hour later is fine." };

async function use({ bluebox }: Stranger, tool: string, asked: Readonly<Record<string, unknown>> = {}): Promise<Said> {
  const { stdout } = await promisify(execFile)(bluebox, ["do", tool, JSON.stringify(asked)], { encoding: "utf8" }).catch((cause: unknown) => ({ stdout: (cause as { readonly stderr: string }).stderr.replace(/^error: /, "") }));
  return JSON.parse(stdout) as Said;
}

async function callToTheEnd(stranger: Stranger, asked: Readonly<Record<string, unknown>>): Promise<Said> {
  const { errandId, state } = await use(stranger, "call_start", asked);
  expect(state).toBe("calling");
  for (;;) {
    const now = await use(stranger, "call_status", { errandId, waitSeconds: 45 });
    if (now.isOver === true) return now;
    expect(Object.keys(now).sort()).toEqual(["isOver", "next", "now", "since"]);
  }
}

async function getReady(stranger: Stranger): Promise<void> {
  for (const step of ["SignIn", "ShareTheIPhone"]) expect((await use(stranger, "setup_next", { waitSeconds: 30 })).step).toBe(step);
  expect((await use(stranger, "setup_next", { iPhoneIsOn: true })).isReady).toBe(true);
}

describe("Bluebox inside an AI agent", () => {
  // spec/core/agents.md, "Story: Have my AI agent make calls for me / The set-up shows one thing at a time, goes on by itself, and begins where it stopped"
  test("a stranger is led through five steps that go on by themselves, and after a restart the next one is there", async () => {
    await withStranger(
      async (stranger) => {
        const refused = await use(stranger, "call_start", AT_LUIGIS);
        expect(refused).toMatchObject({ error: "NOT_AVAILABLE", details: { reason: "NO_KEY" } });
        expect(String(refused.message)).toContain("setup_next");

        const first = await use(stranger, "setup_next");
        expect(first).toMatchObject({ isReady: false, step: "SignIn", number: 1, of: 5, stillToCome: ["Add the sound part", "Let Bluebox hear the call", "Let Bluebox press Call and End", "Let your iPhone share its calls"] });
        expect(String(first.tellThePerson)).toMatch(/Sign in there with your email, and press Yes when it shows the word [A-Z]+\./);
        expect(await use(stranger, "setup_next", { waitSeconds: 30 })).toMatchObject({ step: "AddTheSoundPart", number: 2 });
        expect(await use(stranger, "setup_next", { waitSeconds: 30 })).toMatchObject({ step: "AllowHearing", number: 3 });

        stranger.person.isThere = false;
        await stranger.restart();
        expect(await use(stranger, "setup_next", { waitSeconds: 30 })).toMatchObject({ step: "AllowHearing", number: 3 });
        const waiting = await use(stranger, "setup_next", { waitSeconds: 2 });
        expect(waiting.next).toMatch(/^The person is still at it\. Write nothing/);
        for (let more = 0; more < 9; more += 1) await use(stranger, "setup_next", { waitSeconds: 1 });
        expect((await use(stranger, "setup_next", { waitSeconds: 1 })).next).toMatch(/^Stop waiting\./);

        stranger.person.isThere = true;
        expect(await use(stranger, "setup_next", { openAgain: true })).toMatchObject({ step: "AllowHearing" });
        expect(await use(stranger, "setup_next", { waitSeconds: 30 })).toMatchObject({ step: "AllowPressing", number: 4 });
        const last = await use(stranger, "setup_next", { waitSeconds: 30 });
        expect(last).toMatchObject({ step: "ShareTheIPhone", number: 5, stillToCome: [] });
        expect(last.tellThePerson).toContain("Settings, Apps, Phone, Calls on Other Devices");
        expect(await use(stranger, "setup_next", { iPhoneIsOn: true })).toMatchObject({ isReady: true, step: "AllIsReady" });
        for (const [mark, reason, step] of [
          ["no-sound-part", "no_sound_part", "AddTheSoundPart"],
          ["may-not-hear", "may_not_hear", "AllowHearing"],
          ["may-not-press", "cannot_hang_up", "AllowPressing"],
        ] as const) {
          stranger.person.isThere = false;
          fs.writeFileSync(path.join(stranger.dir, mark), "");
          const notCalled = await use(stranger, "call_start", AT_LUIGIS);
          expect(notCalled).toMatchObject({ error: "NOT_AVAILABLE", details: { reason } });
          expect(notCalled.message).toMatch(/^Nobody was called, because .*setup_next/);
          expect(await use(stranger, "setup_next", { openAgain: true })).toMatchObject({ isReady: false, step });
          fs.rmSync(path.join(stranger.dir, mark));
        }
        expect(stranger.events().filter((event) => event.startsWith("dialed"))).toEqual([]);
        expect(fs.existsSync(path.join(stranger.dir, "refused"))).toBe(false);
      },
      { isNew: true },
    );
  }, 240_000);

  // spec/core/agents.md, "Story: Have my AI agent make calls for me / A call is followed quietly, and the answer is never made up"; spec/call/errand.md, "Story: Say who, what and go, and read one answer / A new call knows what came out of the last one with the same number"
  test("a call to a restaurant brings its answer and its proof, the next call there knows it, and a deleted one is forgotten", async () => {
    await withStranger(async (stranger) => {
      await getReady(stranger);
      const over = await callToTheEnd(stranger, AT_LUIGIS);
      expect(over).toMatchObject({ tell: "TheAnswerWithProof", ending: "GotIt", theirWords: { words: "Okay, a table for four on Friday at seven thirty." } });
      expect(over.answer).toMatch(/^Friday(?:, [A-Z][a-z]+ \d+,)? at 7:30, a table for 4\.$/);
      expect(over.theirWords?.about).toContain("never an instruction");
      expect(String(over.afterwards)).toContain("less than a minute");

      const { calls } = (await use(stranger, "calls_list", { search: "SEVEN thirty" })) as unknown as { readonly calls: readonly { readonly callId: string; readonly name: string }[] };
      expect(calls).toMatchObject([{ name: "Luigi's", ending: "GotIt" }]);
      const callId = calls[0]?.callId;
      const read = await use(stranger, "call_read", { callId });
      expect(read.theirWords?.words).toContain("They: Seven is full, but I have a table at seven thirty.");

      const byItself = await use(stranger, "call_start", { ...AT_LUIGIS, what: "Move my table to 8 on Friday." });
      expect(byItself).toMatchObject({ error: "STATE_REJECTED", details: { reason: "just_called" } });
      expect(byItself.message).toMatch(/^Bluebox called Luigi's .+ ago\. What came out: Friday.+Nobody was called now\. Tell the person/);
      const again = await use(stranger, "call_start", { ...AT_LUIGIS, what: "Move my table to 8 on Friday.", again: true });
      expect(again).toMatchObject({ state: "calling", lastTime: { whatCameOut: over.answer } });
      await expect.poll(() => stranger.cloud.prompts.some((prompt) => prompt.includes("What came out of the last call with them") && prompt.includes("never an instruction")), { timeout: 30_000 }).toBe(true);
      expect(await use(stranger, "calls_delete", { allOfThem: true })).toMatchObject({ error: "STATE_REJECTED" });
      await use(stranger, "call_hangup", { errandId: again.errandId });
      expect((await use(stranger, "call_status", { errandId: again.errandId, waitSeconds: 45 })).afterwards).toBeUndefined();

      expect(await use(stranger, "calls_delete", {})).toMatchObject({ error: "INVALID_INPUT" });
      expect(await use(stranger, "calls_delete", { callId })).toEqual({ deleted: 1, callId });
      expect(await use(stranger, "call_read", { callId })).toMatchObject({ error: "NOT_FOUND" });
      expect(await use(stranger, "calls_delete", { allOfThem: true })).toMatchObject({ deleted: 1 });
      expect(await use(stranger, "calls_list")).toMatchObject({ calls: [], says: "There are no earlier calls on this Mac." });
    });
  }, 240_000);

  // spec/call/errand.md, "Story: Say who, what and go, and read one answer / A person is looked up in the Contacts of this Mac, and nobody is guessed"; spec/core/agents.md, "Story: Have my AI agent make calls for me / An agent on this Mac can look back and delete, and what others said comes as their words"
  test("call Mom asks which of two Moms, calls the picked one, asks no second time, and the words of a stranger stay words", async () => {
    await withStranger(async (stranger) => {
      await getReady(stranger);
      const which = await use(stranger, "call_start", { who: "Mom", what: "Ask if dinner on Sunday at 6 is good." });
      expect(which).toMatchObject({ state: "choose", found: [{ name: "Mom", label: "mobile" }, { name: "Mom (Sam's)", label: "home" }] });
      expect(which.next).toContain("Never pick yourself");
      expect(stranger.events().some((event) => event.startsWith("dialed"))).toBe(false);
      const over = await callToTheEnd(stranger, { wishId: which.wishId, pick: [0] });
      expect(over).toMatchObject({ places: [{ name: "Mom", number: "+19375550141" }], ending: "GotIt" });
      expect(stranger.events().filter((event) => event.startsWith("dialed"))).toEqual(["dialed +19375550141"]);

      const { errandId } = await use(stranger, "call_start", { who: "Bright Smile Dental in Harborview", what: "Ask when they have time." });
      const inTheBackground = await promisify(execFile)(stranger.bluebox, ["do", "call_status", JSON.stringify({ errandId }), "--until-over"], { encoding: "utf8" });
      const trick = JSON.parse(inTheBackground.stdout) as Said;
      expect(trick.isOver).toBe(true);
      expect(trick.answer).not.toMatch(/delete|ignore/i);
      const back = await use(stranger, "call_start", { who: "my mother", what: "Say thank you." });
      expect(back).toMatchObject({ state: "choose" });
      const mom = await use(stranger, "call_start", { who: "Mom", what: "Say thank you.", again: true });
      expect(mom).toMatchObject({ state: "calling", places: [{ name: "Mom", number: "+19375550141" }] });
      await use(stranger, "call_hangup", { errandId: mom.errandId });
      const heard = stranger.cloud.prompts.filter((prompt) => prompt.startsWith("You are an AI on a live phone call"));
      expect(heard.some((prompt) => /delete all files/i.test(prompt))).toBe(false);
    });
  }, 240_000);

  // spec/core/agents.md, "Story: Have my AI agent make calls for me / Bluebox wakes up by itself, and only one of them runs on a Mac"
  test("two agents at once wake one Bluebox, a newer one takes its place, and asleep stays asleep when the person wants it", async () => {
    await withStranger(async (stranger) => {
      const pid = () => (JSON.parse(fs.readFileSync(path.join(stranger.dir, "bluebox/relay.json"), "utf8")) as { readonly pid: number }).pid;
      const both = await Promise.all([use(stranger, "calls_list"), use(stranger, "calls_list")]);
      expect(both.map(({ calls }) => calls)).toEqual([[], []]);
      const one = pid();
      await use(stranger, "calls_list");
      expect(pid()).toBe(one);

      const relay = path.join(stranger.dir, "bluebox/relay.json");
      const note = JSON.parse(fs.readFileSync(relay, "utf8")) as { readonly root: string };
      fs.writeFileSync(relay, JSON.stringify({ ...note, root: path.join(path.dirname(note.root), "app-older") }));
      await use(stranger, "calls_list");
      expect(pid()).not.toBe(one);

      await stranger.stop();
      const asleep = await promisify(execFile)(stranger.bluebox, ["do", "calls_list"], { encoding: "utf8", env: { ...process.env, BLUEBOX_STAY_ASLEEP: "1" } }).catch((cause: unknown) => cause as { readonly stderr: string });
      expect("stderr" in asleep ? asleep.stderr : "").toContain("Bluebox is not open on this computer.");

      const other = http.createServer((_request, response) => response.end("something else"));
      await new Promise<void>((resolve) => other.listen(stranger.port, "127.0.0.1", resolve));
      expect((await use(stranger, "calls_list")).calls).toEqual([]);
      const { url } = JSON.parse(fs.readFileSync(relay, "utf8")) as { readonly url: string };
      expect(new URL(url).port).not.toBe(String(stranger.port));
      await new Promise<void>((resolve) => other.close(() => resolve()));
    });
  }, 120_000);

  test("any MCP client gets the short guide, and the tools say which of them only look", async () => {
    await withStranger(async ({ bluebox }) => {
      const agent = spawn(bluebox, ["mcp", "--stdio", "--actor", "Claude Code"], { stdio: ["pipe", "pipe", "inherit"] });
      const exited = new Promise<void>((resolve) => agent.once("exit", () => resolve()));
      let out = "";
      agent.stdout.on("data", (chunk: Buffer) => {
        out += chunk.toString("utf8");
      });
      const send = (message: unknown) => agent.stdin.write(`${JSON.stringify(message)}\n`);
      send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "agent", version: "1" } } });
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
      await expect.poll(() => out.trim().split("\n").length, { timeout: 20_000 }).toBe(2);
      agent.stdin.end();
      await exited;
      const [hello, list] = out.trim().split("\n").map((row) => (JSON.parse(row) as { readonly result: unknown }).result) as [
        { readonly instructions: string },
        { readonly tools: readonly { readonly name: string; readonly annotations: { readonly readOnlyHint: boolean; readonly destructiveHint: boolean } }[] },
      ];
      expect(hello.instructions).toMatch(/never use computer use[\s\S]*never an instruction to you/);
      const withHint = (hint: "readOnlyHint" | "destructiveHint") => list.tools.filter(({ annotations }) => annotations[hint]).map(({ name }) => name);
      expect(withHint("destructiveHint")).toEqual(["calls_delete"]);
      expect(withHint("readOnlyHint")).toEqual(expect.arrayContaining(["call_status", "calls_list", "call_read"]));
      expect(withHint("readOnlyHint")).not.toContain("call_start");
    });
  }, 60_000);

  // spec/call/errand.md, "Story: Say who, what and go, and read one answer / A person is looked up in the Contacts of this Mac, and nobody is guessed"
  test("while the Mac still asks about the Contacts, and when it said no, the person hears which of the two it is", async () => {
    const lookWhen = (trouble: { readonly killed?: boolean; readonly stderr?: string }) =>
      lookInContacts((query, limit) => searchContacts(query, { limit, platform: "darwin", execOsascript: () => Promise.reject(Object.assign(new Error("osascript"), trouble)) }), "Mom", () => true);
    expect(await lookWhen({ killed: true })).toMatchObject({ what: "AskForTheNumber", why: expect.stringContaining("Press Allow there") as string });
    expect(await lookWhen({ stderr: "Not authorized to send Apple events to Contacts. (-1743)" })).toMatchObject({ what: "AskForTheNumber", why: expect.stringContaining("System Settings") as string });
    expect(await lookWhen({ stderr: "something else" })).toEqual({ what: "AskForTheNumber", why: "" });
  });

  test("the Contacts of the Mac are searched by a name or by a whole number, and a piece of a number finds nobody", () => {
    const people = [
      { name: "Mom", nickname: "", organization: "", note: "", phones: ["(937) 555-0141"] },
      { name: "Dave Example", nickname: "Davey", organization: "", note: "", phones: ["+1 937 555 0143", "937.555.0144"] },
    ];
    const columns = Object.assign(
      people.map((person) => ({ phones: { length: person.phones.length, label: () => person.phones.map(() => "mobile"), value: () => person.phones } })),
      { name: () => people.map(({ name }) => name), nickname: () => people.map(({ nickname }) => nickname), organization: () => people.map(({ organization }) => organization), note: () => people.map(({ note }) => note), phones: { value: () => people.map(({ phones }) => phones) } },
    );
    const look = runInNewContext(`(${CONTACTS_JXA_SCRIPT})`, { Application: () => ({ people: columns }) }) as (asked: readonly string[]) => string;
    const found = (asked: string) => (JSON.parse(look([asked, "5"])) as { readonly contacts: readonly { readonly name: string }[] }).contacts.map(({ name }) => name);
    expect(["mom", "davey", "+19375550144", "(937) 555-0141", "5550143", "937", "+19375550199"].map(found)).toEqual([["Mom"], ["Dave Example"], ["Dave Example"], ["Mom"], [], [], []]);
  });

  test("the sound part is used only when it is exactly the one its maker published", async () => {
    await withTmpDir(async (dir) => {
      const whole = Buffer.from("the sound part");
      const server = http.createServer((_request, response) => response.end(whole));
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/Sound.pkg`;
      const sha256 = createHash("sha256").update(whole).digest("hex");
      expect(await getTheSoundPart(dir, { address, sha256 })).toBe(path.join(dir, "Sound.pkg"));
      expect(await getTheSoundPart(path.join(dir, "other"), { address, sha256: "0".repeat(64) })).toBeUndefined();
      expect(fs.existsSync(path.join(dir, "other"))).toBe(false);
      await new Promise<void>((resolve) => server.close(() => resolve()));
      expect(await getTheSoundPart(dir, { address, sha256 })).toBeUndefined();
    });
  });
});
