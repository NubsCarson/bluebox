// spec/core/agents.md, "Story: Have my AI agent make calls for me"
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, test, vi } from "vitest";
import { INSTALL_LINE, NOT_A_MAC, PLANS_PAGE, PRESS_CALL } from "@bluebox/core";
import { CONTACTS_JXA_SCRIPT, searchContacts } from "@bluebox/mcp";
import { getTheSoundPart } from "../src/agent-set-up.ts";
import { lookInContacts } from "../src/in-contacts.ts";
import { runTheScript } from "./contacts-rig.ts";
import { withCloud } from "./cloud-rig.ts";
import { REPO_ROOT, asIfOn, serveIn, withTmpDir } from "./harness.ts";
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

const run = (...words: readonly string[]) =>
  promisify(execFile)(process.execPath, [path.join(REPO_ROOT, "packages/cli/src/main.ts"), ...words], { encoding: "utf8" }).then(
    ({ stdout }) => stdout,
    (cause: unknown) => (cause as { readonly stderr: string }).stderr.replace(/^error: /, ""),
  );

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Bluebox inside an AI agent", () => {
  // spec/core/agents.md, "Story: Have my AI agent make calls for me / The set-up shows one thing at a time, goes on by itself, and begins where it stopped"
  test("on a computer that is not a Mac no answer leads in a circle, and each has the line for the Mac of the person", async () => {
    vi.stubEnv("NODE_OPTIONS", asIfOn("linux"));
    await withTmpDir((dir) =>
      serveIn(dir, [], async () => {
        for (const [tool, asked, says] of [
          ["setup_next", {}, NOT_A_MAC],
          ["call_start", { who: "+19375550111", what: "Ask when they open." }, `Nobody was called. ${NOT_A_MAC}`],
          ["plan_status", {}, "This computer is not signed in to Bluebox yet. The first call is free"],
          ["voice_list", {}, "This computer is not signed in to Bluebox yet. Once it is signed in, ready voices speak at once"],
          ["voice_speak", { text: "Hello." }, "This computer is not signed in to Bluebox yet."],
          ["call_rehearse", { destination: "+19375550111", objective: "Ask when they open." }, "This computer is not signed in to Bluebox yet."],
          ["place_find", { words: "plumber", place: "Dayton, Ohio" }, "Nobody was called. This computer is not signed in to Bluebox yet."],
        ] as const) {
          const { error, message } = JSON.parse(await run("do", tool, JSON.stringify(asked), "--data-dir", dir)) as { readonly error: string; readonly message: string };
          expect(error, tool).toBe("NOT_AVAILABLE");
          expect(message.startsWith(says), message).toBe(true);
          expect(message).toContain(INSTALL_LINE);
          expect(message).not.toMatch(/setup_next|key add/);
        }
        const now = JSON.parse(await run("do", "call_start", JSON.stringify({ who: "911", what: "Send an ambulance." }), "--data-dir", dir)) as { readonly state: string; readonly reason: string };
        expect(now).toMatchObject({ state: "no", reason: expect.stringMatching(/911/) as string });
        for (const command of ["setup", "doctor"]) {
          const says = await run(command, "--data-dir", dir);
          expect(says).toContain(`Phone calls: ${NOT_A_MAC} So nobody can be called from here`);
          expect(says).not.toMatch(/setup_next|BlackHole|BlueboxHelper/);
        }
      }),
    );
  }, 120_000);

  // spec/voice/index.md, "Story: Speak, listen and think with my own Bluebox key / Everything that speaks, listens or thinks is hosted, and nothing local steps in for it"
  test("the voices are the hosted ones, an agent can speak with each of them, and before signing in it hears when they come", async () => {
    vi.stubEnv("NODE_OPTIONS", asIfOn("darwin"));
    await withCloud((cloud) =>
      withTmpDir(async (dir) => {
        const ask = async (tool: string, asked: Readonly<Record<string, unknown>> = {}) => JSON.parse(await run("do", tool, JSON.stringify(asked), "--data-dir", dir)) as Said;
        expect(await ask("voice_list")).toEqual({ error: "NOT_AVAILABLE", message: expect.stringMatching(/^This Mac is not signed in to Bluebox yet\. Once it is signed in, ready voices speak at once, .*Use setup_next now/) as string, details: { reason: "NO_KEY" } });
        cloud.give(dir);
        const { voices } = (await ask("voice_list")) as unknown as { readonly voices: readonly { readonly voiceId: string; readonly name: string; readonly isYourOwn: boolean }[] };
        expect(voices.map(({ voiceId }) => voiceId)).toEqual(cloud.voices.map(({ id }) => id));
        for (const { voiceId } of voices) expect(await ask("voice_speak", { text: "Hello.", voiceId })).toMatchObject({ voiceId, mimeType: "audio/wav" });
        expect(cloud.of("/tts/bytes").map(({ fields }) => fields.voice)).toEqual(voices.map(({ voiceId }) => voiceId));
        expect(JSON.stringify(voices)).not.toMatch(/af_heart|Daemon|Engine/);
        expect(await ask("voice_speak", { text: "Hello.", voiceId: "af_nobody" })).toMatchObject({ error: "STATE_REJECTED" });
        cloud.refuse = () => "SIGN_IN";
        expect((await ask("voice_list")).message).toMatch(/^This Mac is not signed in to Bluebox any more\..*Use setup_next now/);
      }),
    );
  }, 120_000);

  test("doctor and setup say in plain words what is missing and name the easy way, and a folder that cannot be written is named with what helps", async () => {
    vi.stubEnv("NODE_OPTIONS", asIfOn("darwin"));
    vi.stubEnv("BLUEBOX_COMMAND", "~/.local/bin/bluebox");
    await withTmpDir(async (dir) => {
      for (const command of ["setup", "doctor"]) {
        const says = await run(command, "--data-dir", path.join(dir, "bluebox"));
        expect(says).toContain("The easy way, one step after the other: ~/.local/bin/bluebox do setup_next");
        expect(says).toContain("[NOT YET] Your account: This computer is not signed in to Bluebox yet.");
        expect(says).toContain(`The part that carries the sound of a call: `);
        expect(says).not.toMatch(/Sound Bridge|Continuity|Accessibility not|modelPriority|ElizaOS|OPT\]|TODO|dataDir|pnpm/);
      }
      expect(await run("help")).toMatch(/^Usage: ~\/\.local\/bin\/bluebox <command>/);
      expect(await run("help", "uninstall")).toContain("Usage: ~/.local/bin/bluebox uninstall [--yes]");
      fs.writeFileSync(path.join(dir, "file"), "");
      const closed = path.join(dir, "file", "bluebox");
      for (const words of [["do", "calls_list"], ["serve", "--port", "0"]]) expect(await run(...words, "--data-dir", closed)).toContain(`Bluebox cannot write into ${closed}, where it keeps calls and settings. An AI agent in a sandbox asks for leave`);
    });
  }, 120_000);


  // spec/core/agents.md, "Story: Have my AI agent make calls for me / The set-up shows one thing at a time, goes on by itself, and begins where it stopped"
  test("a stranger is led through five steps that go on by themselves, and after a restart the next one is there", async () => {
    await withStranger(
      async (stranger) => {
        const refused = await use(stranger, "call_start", AT_LUIGIS);
        expect(refused).toMatchObject({ error: "NOT_AVAILABLE", details: { reason: "NO_KEY" } });
        expect(String(refused.message)).toContain("setup_next");

        fs.writeFileSync(path.join(stranger.dir, "too-slow-once"), "");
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
        fs.writeFileSync(path.join(stranger.dir, "no-sound-part"), "");
        for (const [came, says, opens] of [
          [`${String(Math.floor(Date.now() / 1000))}`, /^The sound part is installed, and your Mac needs one restart/, 0],
          ["1", /^A page has opened where you get it/, 1],
        ] as const) {
          fs.writeFileSync(path.join(stranger.dir, "sound-part-came"), came);
          const before = stranger.events().length;
          expect(await use(stranger, "setup_next", { openAgain: true })).toMatchObject({ step: "AddTheSoundPart", tellThePerson: expect.stringMatching(says) as string });
          expect(stranger.events().slice(before).filter((event) => /blackhole/i.test(event))).toHaveLength(opens);
        }
        for (const mark of ["no-sound-part", "sound-part-came"]) fs.rmSync(path.join(stranger.dir, mark));
        stranger.person.isThere = false;
        stranger.cloud.refuse = () => "SIGN_IN";
        const signedOut = await use(stranger, "call_start", AT_LUIGIS);
        expect(signedOut).toMatchObject({ details: { reason: "SIGN_IN" }, message: expect.stringMatching(/^Nobody was called\. This Mac is not signed in to Bluebox any more\. Use setup_next/) as string });
        expect(String(signedOut.message)).not.toMatch(/key|account/);
        expect(await use(stranger, "setup_next", { openAgain: true })).toMatchObject({ isReady: false, step: "SignIn", number: 1, stillToCome: [] });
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

  // spec/core/agents.md, "Story: Have my AI agent make calls for me / What a call costs and what is left comes from Bluebox, and every no has the way on"; spec/core/agents.md, "Story: Have my AI agent make calls for me / The own voice is offered once, after the first good answer, and never again"
  test("after the free call the agent knows that it is used, where it goes on, what is left, and offers the own voice only with the plan", async () => {
    await withStranger(async (stranger) => {
      stranger.cloud.plan = null;
      stranger.cloud.left = 0;
      stranger.cloud.freeCall = { answer: "ItIsThere", tries_left: 3 };
      await getReady(stranger);
      expect(await use(stranger, "plan_status")).toMatchObject({ freeCallIsThere: true, says: expect.stringContaining("Your first call is free, at most 3 minutes, and hold music counts. You have 3 tries for it.") as string, aCallCosts: "about 7 cents a minute" });
      const over = await callToTheEnd(stranger, AT_LUIGIS);
      expect(over).toMatchObject({ tell: "TheAnswerWithProof", freeCall: `That was your free call. Calls go on for $9.99 a month, about 140 minutes of calls: ${PLANS_PAGE}` });
      expect(over.afterwards).toBeUndefined();
      const refused = await use(stranger, "call_start", { ...AT_LUIGIS, again: true });
      expect(refused).toMatchObject({ error: "NOT_AVAILABLE", details: { reason: "NO_PLAN", address: PLANS_PAGE } });
      expect(refused.message).toContain(`Your free call is used. Calls go on for $9.99 a month. It goes on here: ${PLANS_PAGE}`);
      expect(await use(stranger, "setup_next")).toMatchObject({ isReady: false, step: "AllIsReady", tellThePerson: `Everything on this Mac is ready. Your free call is used. Calls go on for $9.99 a month. ${PLANS_PAGE}` });

      stranger.cloud.plan = "Bluebox";
      stranger.cloud.left = 9_990_000;
      expect(await use(stranger, "plan_status")).toMatchObject({ aboutMinutesLeft: 140, says: expect.stringContaining("About 140 minutes of calls are left.") as string });
      expect(await use(stranger, "setup_next")).toMatchObject({ isReady: true });
      const paid = await callToTheEnd(stranger, { ...AT_LUIGIS, again: true });
      expect(paid.freeCall).toBeUndefined();
      expect(String(paid.afterwards)).toContain("part of their plan");
    });
  }, 300_000);

  // spec/core/agents.md, "Story: Have my AI agent make calls for me / A call is followed quietly, and the answer is never made up"; spec/cloud/free.md, "Story: Try one real call before I pay / One free call belongs to one email address and one Mac, and only a call that reached somebody uses it up"
  test("when only the person can press Call, the agent says so at once, and when nobody does, nobody was called and no free try is lost", async () => {
    await withStranger(async (stranger) => {
      const at = (name: string) => path.join(stranger.dir, name);
      const cards = ["(937) 555-0143", "(937) 555-0144"].map((raw) => ({ name: "Dave Example", phones: [{ raw }] }));
      fs.writeFileSync(at("contacts.json"), JSON.stringify(cards));
      fs.writeFileSync(at("shown-names"), "+19375550143=Dave Example\n+19375550144=Dave Example\n");
      await getReady(stranger);
      stranger.cloud.plan = null;
      stranger.cloud.freeCall = { answer: "ItIsThere", tries_left: 3 };
      const callDave = async (pick: number) => {
        const which = await use(stranger, "call_start", { who: "Dave Example", what: "Ask if dinner on Sunday at 6 is good." });
        expect(which).toMatchObject({ state: "choose", found: [{ name: "Dave Example" }, { name: "Dave Example" }] });
        const started = await use(stranger, "call_start", { wishId: which.wishId, pick: [pick] });
        expect(started).toMatchObject({ state: "calling" });
        return started.errandId;
      };

      const first = await callDave(0);
      const background = promisify(execFile)(stranger.bluebox, ["do", "call_status", JSON.stringify({ errandId: first }), "--until-over"], { encoding: "utf8" });
      const needed = JSON.parse((await background).stdout) as Said;
      expect(needed).toMatchObject({ isOver: false, needsAPress: true, now: `Dave Example: ${PRESS_CALL}` });
      expect(String(needed.next)).toContain("Say what stands in now to the person at once");
      let over = needed;
      while (over.isOver !== true) {
        over = await use(stranger, "call_status", { errandId: first, waitSeconds: 45 });
        expect(JSON.stringify(over)).not.toMatch(/They are talking|It is ringing|hung up/);
      }
      expect(over).toMatchObject({ tell: "WhatCameOut", answer: "Nobody was called, because nobody pressed Call in the small window at the top right of your Mac." });
      expect([stranger.cloud.reports, stranger.cloud.freeCall]).toEqual([[], { answer: "ItIsThere", tries_left: 3 }]);
      const liveLines = () => stranger.cloud.asks.filter(({ route }) => route.startsWith("/v1/audio/live")).length;
      expect(liveLines()).toBe(0);

      const second = await callDave(0);
      await expect.poll(async () => (await use(stranger, "call_status", { errandId: second, waitSeconds: 5 })).needsAPress, { timeout: 40_000 }).toBe(true);
      fs.rmSync(at("call-window"));
      fs.writeFileSync(at("on-the-line"), "");
      await expect.poll(async () => (await use(stranger, "call_status", { errandId: second, waitSeconds: 1 })).now, { timeout: 20_000 }).toMatch(/^Dave Example: (?!Press Call)/);
      await expect.poll(liveLines, { timeout: 20_000 }).toBeGreaterThan(0);
      await use(stranger, "call_hangup", { errandId: second });
    });
  }, 300_000);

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
      { name: "Mom", phones: [{ raw: "(937) 555-0141" }] },
      { name: "Dave Example", nickname: "Davey", phones: [{ raw: "+1 937 555 0143" }, { raw: "937.555.0144" }] },
    ];
    const found = (asked: string) => (JSON.parse(runTheScript(CONTACTS_JXA_SCRIPT, people, [asked, "5"])) as { readonly contacts: readonly { readonly name: string }[] }).contacts.map(({ name }) => name);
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
