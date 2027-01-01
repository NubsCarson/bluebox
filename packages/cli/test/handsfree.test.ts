// spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely"; spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"; spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail"
import fs from "node:fs";
import path from "node:path";
import { AI_DISCLOSURE_LINE } from "@bluebox/core";
import type { BlueboxStoreHandle } from "@bluebox/phone";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { ADB_MISSING_MESSAGE, parseTelecomCallState, parseTelephonyCallState } from "../src/adb-phone.ts";
import { DRY_RUN_NO_CALL } from "../src/commands/call-live.ts";
import { NO_ROUTE_MESSAGE } from "../src/commands/setup.ts";
import { TOO_LONG_GOODBYE, TOO_LONG_OUTCOME } from "../src/context.ts";
import {
  CANNOT_DIAL_MESSAGE,
  NO_BRIDGE_PROGRAM_MESSAGE,
  NO_PHONE_MESSAGE,
  NO_SOUND_HINT,
  OTHER_CALL_MESSAGE,
  PHONE_BUSY_MESSAGE,
  pcmFromBase64,
  pcmToBase64,
  sameNumber,
} from "../src/handsfree.ts";
import { forgetPhone } from "../src/handsfree-phone.ts";
import { withBlueboxStore } from "../src/index.ts";
import { NUMBER, cli, latestCall, person, until, withClock } from "./call-rig.ts";
import { DIAL_REFUSAL, EARLY_REMARK, PHONE_ADDRESS, SOUND_TROUBLE, STRAY_CALL, withPairedPhone, type FakePhone } from "./handsfree-rig.ts";
import { pause } from "./harness.ts";

const GOODBYE = "Thank you, that is all. Goodbye.";
const STILL = "STILL ON THE LINE";
const NOT_SAVED = "+14155550177";

const turnsOf = async (store: BlueboxStoreHandle) =>
  Effect.runPromise(store.listCallTurns((await latestCall(store))?.callId ?? ""));
const agentTexts = async (store: BlueboxStoreHandle) =>
  (await turnsOf(store)).filter(({ speaker }) => speaker === "TurnAgent").map(({ text }) => text);
const cmds = (phone: FakePhone) => phone.commands().map(({ cmd }) => cmd);
const talking = (phone: FakePhone) => until(() => phone.playedMs() > 200, 15_000);

describe('a call through a paired phone is placed, held and ended like every other real call (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', () => {
  for (const rate of [8000, 16_000] as const) {
    test(`an approved call dials the number on the phone, says first that an AI speaks, hears the other side, says goodbye and ends with the end confirmed, at ${String(rate)} samples a second (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")`, async () => {
      await withPairedPhone(
        async (phone) => {
          const asked = person(true);
          const call = phone.live(asked.ask, "--to", NUMBER, "--objective", "Ask when they open", ...(rate === 8000 ? [] : ["--mode", "HandsFree"]));
          await talking(phone);
          phone.speak();
          const { code, out } = await call;
          expect(out).toContain("Call through the paired phone");
          expect(code).toBe(0);
          expect(asked.questions).toHaveLength(1);
          expect(asked.questions[0]).toContain("Ask when they open");
          expect(phone.log()[0]).toBe(`run --phone ${PHONE_ADDRESS}`);
          expect(phone.commands()[0]).toMatchObject({ cmd: "dial", number: NUMBER });
          expect(cmds(phone).filter((cmd) => cmd === "dial")).toHaveLength(1);
          expect(cmds(phone).slice(-2)).toEqual(["hangup", "quit"]);
          await withBlueboxStore(phone.dir, async (store) => {
            const turns = await turnsOf(store);
            expect(turns[0]).toMatchObject({ speaker: "TurnAgent", text: AI_DISCLOSURE_LINE });
            expect(turns.map(({ speaker }) => speaker)).toEqual(["TurnAgent", "TurnCaller", "TurnAgent"]);
            expect(turns.at(-1)?.text).toBe(GOODBYE);
            expect(await latestCall(store)).toMatchObject({
              mode: "HandsFree",
              transport: "handsfree",
              destination: NUMBER,
              status: "CallCompleted",
              outcome: "completed",
            });
            expect((await latestCall(store))?.endedAt).toBeGreaterThan(0);
          });
          expect(phone.playedMs()).toBeGreaterThan(2000);
        },
        { reply: `${GOODBYE} [END_CALL]`, rate },
      );
    }, 60_000);
  }

  test('the other side hears each sentence at the speed of speech, and the call is over when the other side hangs up (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', async () => {
    await withPairedPhone(async (phone) => {
      const call = phone.live(person(true).ask, "--to", NUMBER, "--mode", "HandsFree");
      await talking(phone);
      const before = phone.playedMs();
      await pause(1000);
      const sent = phone.playedMs() - before;
      expect(sent).toBeGreaterThan(700);
      expect(sent).toBeLessThan(1300);
      phone.set("far-hangs-up", "");
      expect((await call).code).toBe(0);
      expect(cmds(phone)).toEqual(["dial", "quit"]);
      await withBlueboxStore(phone.dir, async (store) => {
        expect(await latestCall(store)).toMatchObject({ status: "CallCompleted", mode: "HandsFree" });
      });
    });
  }, 60_000);

  test('with no mode named, a saved phone comes before a phone company, and the person is told which window asks (spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer")', async () => {
    await withPairedPhone(async (phone) => {
      Object.assign(process.env, { BLUEBOX_SIP_HOST: "127.0.0.1", BLUEBOX_SIP_USER: "t" });
      const planned = () => phone.live(undefined, "--to", NUMBER, "--dry-run");
      const withPhone = await planned();
      expect(withPhone).toMatchObject({ code: 0, out: expect.stringContaining("Dry-run ready [HandsFree]") as string });
      expect(withPhone.out).toContain("in the computer's own sign-in window");
      forgetPhone(phone.dir);
      expect((await planned()).out).toContain("Dry-run ready [Carrier]");
      Reflect.deleteProperty(process.env, "BLUEBOX_SIP_USER");
      const bare = await planned();
      expect(bare.code).toBe(0);
      if (process.platform === "darwin") {
        expect(bare.out).toContain("Dry-run ready [MacContinuity]");
      } else {
        expect(bare.out).toContain(`Dry-run: ${DRY_RUN_NO_CALL} [no route]`);
        expect(bare.out).toContain(NO_ROUTE_MESSAGE);
        expect(bare.out).not.toContain("Dry-run ready");
      }
      expect(phone.log()).toEqual([]);
    });
  }, 60_000);

  test('a dry run says in plain words when no real call could go out the way it was asked, and runs nothing to find out (spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer")', async () => {
    await withPairedPhone(async (phone) => {
      const planned = (...mode: readonly string[]) => phone.live(undefined, "--to", NUMBER, "--dry-run", ...mode);
      const bridge = process.env.BLUEBOX_HANDSFREE_BRIDGE;
      process.env.BLUEBOX_HANDSFREE_BRIDGE = path.join(phone.dir, "no-such-bridge.mjs");
      const noProgram = await planned("--mode", "HandsFree", "--json");
      process.env.BLUEBOX_HANDSFREE_BRIDGE = bridge;
      expect(noProgram.code).toBe(0);
      expect(JSON.parse(noProgram.out)).toMatchObject({ ok: true, data: { dryRun: true, mode: "HandsFree", routeProblem: NO_BRIDGE_PROGRAM_MESSAGE } });
      expect(JSON.parse((await planned("--mode", "HandsFree", "--json")).out)).toMatchObject({ ok: true, data: { mode: "HandsFree", routeProblem: null } });

      forgetPhone(phone.dir);
      for (const [mode, why] of [
        ["HandsFree", NO_PHONE_MESSAGE],
        ["Carrier", "Carrier SIP mode requires"],
      ] as const) {
        const answer = await planned("--mode", mode);
        expect(answer.code).toBe(0);
        expect(answer.out).toContain(`Dry-run: ${DRY_RUN_NO_CALL} [${mode}]`);
        expect(answer.out).toContain(why);
        expect(answer.out).not.toContain("Dry-run ready");
      }
      expect(DRY_RUN_NO_CALL).toContain("NO REAL CALL COULD GO OUT");
      expect(phone.log()).toEqual([]);
    });
  }, 60_000);

  test('a prepared call through a paired phone is placed as prepared, once (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await withPairedPhone(async (phone) => {
      expect((await cli(["call", "prepare", "--id", "hf1", "--mode", "HandsFree", "--to", NUMBER, "--objective", "Book a table for two", "--data-dir", phone.dir])).code).toBe(0);
      const asked = person(true);
      const call = phone.live(asked.ask, "--id", "hf1");
      await talking(phone);
      expect(await phone.live(person(true).ask, "--id", "hf1")).toMatchObject({ code: 1, out: expect.stringContaining("was used already") as string });
      phone.set("far-hangs-up", "");
      expect((await call).code).toBe(0);
      expect(asked.questions[0]).toContain('"Book a table for two"');
      expect(phone.commands().filter(({ cmd }) => cmd === "dial")).toMatchObject([{ number: NUMBER }]);
      await withBlueboxStore(phone.dir, async (store) => {
        expect(await Effect.runPromise(store.getCallRecord("hf1"))).toMatchObject({ status: "CallEnded", outcome: expect.stringContaining("placed as bluebox-hf-") as string });
      });
    });
  }, 60_000);
});

describe('nothing is dialed on a paired phone without the person\'s yes (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', () => {
  test('a refused window, the stop switch and a number that is not saved all leave the phone alone (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await withPairedPhone(async (phone) => {
      const refused = person(false);
      expect(await phone.live(refused.ask, "--to", NUMBER, "--mode", "HandsFree")).toMatchObject({ code: 1, out: expect.stringContaining("blocked by policy") as string });
      expect(refused.questions).toHaveLength(1);
      expect(cmds(phone)).toEqual(["quit"]);
      expect((await phone.live(undefined, "--to", NUMBER, "--mode", "HandsFree")).code).toBe(1);
      expect(cmds(phone)).toEqual(["quit", "quit"]);

      const unasked = person(true);
      const bridgeRuns = phone.log().length;
      expect(await phone.live(unasked.ask, "--to", NOT_SAVED, "--mode", "HandsFree")).toMatchObject({ code: 1, out: expect.stringContaining(`${NOT_SAVED} is not allowlisted`) as string });
      expect(phone.log()).toHaveLength(bridgeRuns);
      await withBlueboxStore(phone.dir, async (store) => {
        expect(await phone.dial(store, unasked.ask, undefined, NOT_SAVED).result).toMatchObject({ ok: false, message: expect.stringContaining(`${NOT_SAVED} is not allowlisted`) as string });
      });
      expect(unasked.questions).toEqual([]);
      expect(cmds(phone)).toEqual(["quit", "quit", "quit"]);
      expect(phone.line()).toBe("");
      expect(phone.playedMs()).toBe(0);

      await cli(["policy", "kill", "--data-dir", phone.dir]);
      const runs = phone.log().length;
      expect(await phone.live(person(true).ask, "--to", NUMBER, "--mode", "HandsFree")).toMatchObject({ code: 1, out: expect.stringContaining("policy resume") as string });
      expect(phone.log()).toHaveLength(runs);
      await withBlueboxStore(phone.dir, async (store) => {
        const { auditLog } = await Effect.runPromise(store.policyMachine.get());
        expect(auditLog.some((entry) => entry.permitted)).toBe(false);
        expect(await latestCall(store)).toBeUndefined();
      });
    });
  }, 60_000);

  test('a stop pressed while the window is open spends the yes, so the phone is not told to dial (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await withPairedPhone(async (phone) => {
      const call = await phone.live(async () => {
        await cli(["call", "kill-all", "--data-dir", phone.dir]);
        return { approved: true, detail: "yes" };
      }, "--to", NUMBER, "--mode", "HandsFree");
      expect(call.code).toBe(1);
      expect(cmds(phone)).not.toContain("dial");
    });
  }, 60_000);

  test('a helper that stops while the window is open calls nobody, and the prepared call can still be placed (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await withPairedPhone(async (phone) => {
      expect((await cli(["call", "prepare", "--id", "hf2", "--mode", "HandsFree", "--to", NUMBER, "--objective", "Ask when they open", "--data-dir", phone.dir])).code).toBe(0);
      const stopped = await phone.live(async () => {
        phone.set("die", "");
        await pause(500);
        return { approved: true, detail: "yes" };
      }, "--id", "hf2");
      expect(stopped).toMatchObject({ code: 1, out: expect.stringContaining("Nothing was called.") as string });
      expect(stopped.out).toContain("stopped");
      expect(stopped.out).not.toContain(STILL);
      expect(cmds(phone)).toEqual([]);
      await withBlueboxStore(phone.dir, async (store) => {
        expect(await latestCall(store)).toMatchObject({ callId: "hf2", status: "CallPrepared" });
      });
      phone.set("die");
      const call = phone.live(person(true).ask, "--id", "hf2");
      await talking(phone);
      phone.set("far-hangs-up", "");
      expect((await call).code).toBe(0);
      expect(phone.commands().filter(({ cmd }) => cmd === "dial")).toMatchObject([{ number: NUMBER }]);
    });
  }, 60_000);

  test('a phone that refuses the dial, or shows a call Bluebox did not place, is neither spoken to nor hung up (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    for (const [flag, said, left] of [
      ["refuses-dial", `The paired phone did not take the call: ${DIAL_REFUSAL}. Nothing was called.`, ""],
      ["other-call", OTHER_CALL_MESSAGE, "foreign"],
    ] as const) {
      await withPairedPhone(async (phone) => {
        phone.set(flag, "");
        await withBlueboxStore(phone.dir, async (store) => {
          expect(await phone.dial(store, person(true).ask).result).toEqual({ ok: false, message: said });
          expect(cmds(phone)).toEqual(["dial", "quit"]);
          expect(phone.line()).toBe(left);
          expect(phone.playedMs()).toBe(0);
          expect(await turnsOf(store)).toEqual([]);
          expect(await latestCall(store)).toMatchObject({ status: "CallFailed", outcome: said });
          expect((await latestCall(store))?.endedAt).toBeGreaterThan(0);
        });
      });
    }
  }, 60_000);

  test('a call somebody else started on the phone just before the dial is not taken for the call Bluebox placed, with or without its number (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    for (const [number, said] of [
      ["+14155550123", OTHER_CALL_MESSAGE],
      ["", `The paired phone did not take the call: ${DIAL_REFUSAL}. Nothing was called.`],
    ] as const) {
      await withPairedPhone(async (phone) => {
        phone.set("foreign-dialing", number);
        await withBlueboxStore(phone.dir, async (store) => {
          expect(await phone.dial(store, person(true).ask).result).toEqual({ ok: false, message: said });
          expect(cmds(phone)).toEqual(["dial", "quit"]);
          expect(phone.line()).toBe("foreign");
          expect(phone.playedMs()).toBe(0);
          expect(await turnsOf(store)).toEqual([]);
          expect(await latestCall(store)).toMatchObject({ status: "CallFailed", outcome: said });
        });
      });
    }
    await withPairedPhone(async (phone) => {
      phone.set("active-first", "");
      await withBlueboxStore(phone.dir, async (store) => {
        expect(await phone.dial(store, person(true).ask).result).toEqual({ ok: false, message: OTHER_CALL_MESSAGE });
        expect(cmds(phone)).toEqual(["dial", "quit"]);
        expect(phone.line()).toBe("foreign");
        expect(phone.playedMs()).toBe(0);
        expect(await turnsOf(store)).toEqual([]);
      });
    });
    expect(sameNumber("(415) 555-0101", NUMBER)).toBe(true);
    expect(sameNumber("04155550101", NUMBER)).toBe(true);
    expect(sameNumber("+14155550123", NUMBER)).toBe(false);
    expect(sameNumber("", NUMBER)).toBeUndefined();
  }, 60_000);

  test('a call the helper reports as dialing and then at once as answered is the call Bluebox placed, and is spoken to and ended as such (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', async () => {
    await withPairedPhone(async (phone) => {
      phone.set("active-first", "dialing");
      const call = phone.live(person(true).ask, "--to", NUMBER, "--mode", "HandsFree");
      await talking(phone);
      expect(phone.line()).toBe("own");
      await cli(["call", "kill-all", "--data-dir", phone.dir]);
      expect((await call).code).toBe(0);
      expect(cmds(phone)).toEqual(["dial", "flush", "hangup", "quit"]);
      expect(phone.line()).toBe("");
      await withBlueboxStore(phone.dir, async (store) => {
        expect((await agentTexts(store))[0]).toBe(AI_DISCLOSURE_LINE);
      });
    });
  }, 60_000);

  test('a call that turns out not to be the one Bluebox dialed, after the helper first showed the dialed number, is not spoken to and not ended, and stays on the list of live calls until a person has looked (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withPairedPhone(async (phone) => {
      phone.set("strays", "");
      await withBlueboxStore(phone.dir, async (store) => {
        const ended = await phone.dial(store, person(true).ask).result;
        expect(ended).toMatchObject({ ok: false, message: expect.stringContaining(STRAY_CALL) as string });
        expect(cmds(phone)).toEqual(["dial"]);
        expect(phone.line()).toBe("foreign");
        expect(phone.playedMs()).toBe(0);
        expect(await turnsOf(store)).toEqual([]);
        expect(await latestCall(store)).toMatchObject({ status: "CallLive", endedAt: undefined });
      });
    });
  }, 60_000);

  test('a failure between the yes and the dial calls nobody, closes the helper and leaves no call on the list of live calls (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withPairedPhone(async (phone) => {
      await withBlueboxStore(phone.dir, async (store) => {
        const listening = process.listenerCount("SIGINT");
        const call = phone.dial(store, person(true).ask, undefined, NUMBER, {
          claim: () => {
            throw new Error("the prepared call could not be read");
          },
        });
        await expect(call.result).rejects.toThrow("the prepared call could not be read");
        expect(cmds(phone)).toEqual(["quit"]);
        expect(phone.line()).toBe("");
        expect(process.listenerCount("SIGINT")).toBe(listening);
        const record = await latestCall(store);
        expect(record).toMatchObject({ status: "CallFailed", outcome: "The call could not go on: the prepared call could not be read. Nothing was called." });
        expect(record?.endedAt).toBeGreaterThan(0);
      });
    });
  }, 60_000);

  test('the end of some other call, told before the dialed call shows, is not taken for the end of this call (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await withPairedPhone(async (phone) => {
      phone.set("ends-other-first", "");
      const call = phone.live(person(true).ask, "--to", NUMBER, "--mode", "HandsFree");
      await talking(phone);
      expect(phone.line()).toBe("own");
      await cli(["call", "kill-all", "--data-dir", phone.dir]);
      expect((await call).code).toBe(0);
      expect(cmds(phone)).toEqual(["dial", "flush", "hangup", "quit"]);
      expect(phone.line()).toBe("");
      await withBlueboxStore(phone.dir, async (store) => {
        expect((await agentTexts(store))[0]).toBe(AI_DISCLOSURE_LINE);
        expect(await latestCall(store)).toMatchObject({ status: "CallKilled" });
      });
    });
  }, 60_000);

  test('a phone that does not let the computer dial is refused before anybody is asked, and the sentence names adb (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await withPairedPhone(async (phone) => {
      phone.set("cannot-dial", "");
      const asked = person(true);
      expect(await phone.live(asked.ask, "--to", NUMBER, "--mode", "HandsFree")).toMatchObject({ code: 1, out: expect.stringContaining(CANNOT_DIAL_MESSAGE) as string });
      expect(CANNOT_DIAL_MESSAGE).toContain("adb");
      expect(asked.questions).toEqual([]);
      expect(cmds(phone)).toEqual(["quit"]);
    });
  }, 60_000);

  test('no chosen phone, a phone that never connects, a helper that stops and a phone that is on a call already are refused in plain words (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', async () => {
    await withPairedPhone(async (phone) => {
      await withBlueboxStore(phone.dir, async (store) => {
        for (const flag of ["busy", "ringing"] as const) {
          phone.set(flag, "");
          const unasked = person(true);
          expect(await phone.dial(store, unasked.ask).result).toEqual({ ok: false, message: PHONE_BUSY_MESSAGE });
          expect(unasked.questions).toEqual([]);
          expect(cmds(phone).every((cmd) => cmd === "quit")).toBe(true);
          expect(phone.line()).toBe("foreign");
          phone.set(flag);
        }
        phone.set("fatal-at-start", "");
        expect(await phone.dial(store, person(true).ask).result).toMatchObject({ ok: false, message: expect.stringContaining("Bluetooth is switched off on this computer. Nothing was called.") as string });
        phone.set("fatal-at-start");
        phone.set("never-ready", "");
        const asked = person(true);
        expect(await phone.dial(store, asked.ask, { readyMs: 400 }).result).toMatchObject({ ok: false, message: expect.stringContaining("did not connect") as string });
        expect(asked.questions).toEqual([]);
        expect(cmds(phone)).not.toContain("dial");
        expect(await latestCall(store)).toBeUndefined();
      });
      forgetPhone(phone.dir);
      const runs = phone.log().length;
      expect(await phone.live(person(true).ask, "--to", NUMBER, "--mode", "HandsFree")).toMatchObject({ code: 1, out: expect.stringContaining(NO_PHONE_MESSAGE) as string });
      expect(phone.log()).toHaveLength(runs);
    });
  }, 60_000);
});

describe('a call through a paired phone ends when it is stopped, and counts as over only when the phone confirmed it (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', () => {
  for (const [name, stop, reason] of [
    ["stop all", ["call", "kill-all"], "stop all"],
    ["the stop switch", ["policy", "kill"], "stop all"],
  ] as const) {
    test(`${name} hangs up within one second and the call is recorded as stopped (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")`, async () => {
      await withPairedPhone(async (phone) => {
        const call = phone.live(person(true).ask, "--to", NUMBER, "--mode", "HandsFree");
        await talking(phone);
        const stoppedAt = Date.now();
        expect((await cli([...stop, "--data-dir", phone.dir])).code).toBe(0);
        const { code, out } = await call;
        expect(code).toBe(0);
        expect(out).toContain(`stopped (${reason}`);
        const hangup = phone.commands().find(({ cmd }) => cmd === "hangup");
        expect((hangup?.at ?? Infinity) - stoppedAt).toBeLessThan(1000);
        expect(cmds(phone)).toEqual(["dial", "flush", "hangup", "quit"]);
        await withBlueboxStore(phone.dir, async (store) => {
          expect(await latestCall(store)).toMatchObject({ status: "CallKilled", outcome: `stopped: ${reason}` });
        });
        const played = phone.playedMs();
        await pause(300);
        expect(phone.playedMs()).toBe(played);
      });
    }, 60_000);
  }

  test('a hang-up the phone never confirms leaves the call on the list of calls that may still be on the line (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withPairedPhone(async (phone) => {
      phone.set("never-confirms", "");
      const call = phone.live(person(true).ask, "--to", NUMBER, "--mode", "HandsFree");
      await talking(phone);
      await cli(["call", "kill-all", "--data-dir", phone.dir]);
      const { code, out } = await call;
      expect(code).toBe(1);
      expect(out).toContain(STILL);
      expect(out).toContain("the paired phone has not confirmed the hang-up");
      expect(cmds(phone).filter((cmd) => cmd === "hangup").length).toBeGreaterThan(1);
      await withBlueboxStore(phone.dir, async (store) => {
        const record = await latestCall(store);
        expect(record).toMatchObject({ status: "CallLive", endedAt: undefined });
        expect(record?.outcome.startsWith(STILL)).toBe(true);
      });
      expect((await cli(["call", "status", "--data-dir", phone.dir])).out).toContain("MAY STILL BE ON THE LINE");
    });
  }, 60_000);

  test('a hang-up the phone does not hear is not confirmed, and leaving still ends the call that Bluebox placed (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withPairedPhone(async (phone) => {
      phone.set("deaf-to-hangup", "");
      await withBlueboxStore(phone.dir, async (store) => {
        const call = phone.dial(store, person(true).ask, { endConfirmMs: 1200 });
        await talking(phone);
        expect(phone.line()).toBe("own");
        await cli(["call", "kill-all", "--data-dir", phone.dir]);
        expect(await call.result).toMatchObject({ ok: false, message: expect.stringContaining(STILL) as string });
        expect(cmds(phone).at(-1)).toBe("quit");
        expect(phone.line()).toBe("");
        expect(await latestCall(store)).toMatchObject({ status: "CallLive", endedAt: undefined });
      });
    });
  }, 60_000);

  test('a helper that dies or goes silent in the middle of a call leaves the call unconfirmed (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    for (const flag of ["die", "go-silent"] as const) {
      await withPairedPhone(async (phone) => {
        await withBlueboxStore(phone.dir, async (store) => {
          const call = phone.dial(store, person(true).ask, { silentBridgeMs: 600 });
          await talking(phone);
          phone.set(flag, "");
          expect(await call.result).toMatchObject({ ok: false, message: expect.stringContaining(STILL) as string });
          const record = await latestCall(store);
          expect(record).toMatchObject({ status: "CallLive", endedAt: undefined });
          expect(record?.outcome).toContain(flag === "die" ? "stopped" : "went silent");
        });
      });
    }
  }, 60_000);

  test('nobody answers: Bluebox hangs up, says so, and the end is confirmed (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withPairedPhone(async (phone) => {
      phone.set("never-answers", "");
      await withBlueboxStore(phone.dir, async (store) => {
        const call = phone.dial(store, person(true).ask, { answerMs: 700 });
        expect(await call.result).toEqual({ ok: false, message: "Nobody answered in 1 seconds, so Bluebox hung up." });
        expect(cmds(phone)).toEqual(["dial", "flush", "hangup", "quit"]);
        expect(await latestCall(store)).toMatchObject({ status: "CallFailed", outcome: expect.stringContaining("Nobody answered") as string });
        expect((await latestCall(store))?.endedAt).toBeGreaterThan(0);
        expect(await turnsOf(store)).toEqual([]);
        expect(phone.playedMs()).toBe(0);
      });
    });
  }, 60_000);

  test('a call whose sound never reaches the computer is hung up, and the person reads what the phone said about it during this call (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    for (const [told, reason] of [
      ["", `${SOUND_TROUBLE}.`],
      ["silent", NO_SOUND_HINT],
    ] as const) {
      await withPairedPhone(async (phone) => {
        phone.set("no-audio", told);
        phone.set("grumbles", "");
        await withBlueboxStore(phone.dir, async (store) => {
          const call = phone.dial(store, person(true).ask, { soundMs: 500 });
          expect(await call.result).toEqual({ ok: false, message: `The call was answered, but its sound did not reach this computer, so Bluebox hung up. ${reason}` });
          expect(call.events.some((line) => line.includes(EARLY_REMARK))).toBe(true);
          expect(cmds(phone)).toEqual(["dial", "flush", "hangup", "quit"]);
          expect(await latestCall(store)).toMatchObject({ status: "CallFailed" });
          expect(await turnsOf(store)).toEqual([]);
        });
      });
    }
  }, 60_000);

  test('a phone that never starts the call is told to hang up, and the person is told to look at the phone (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withPairedPhone(async (phone) => {
      phone.set("ignores-dial", "");
      await withBlueboxStore(phone.dir, async (store) => {
        const result = await phone.dial(store, person(true).ask, { callStartMs: 400, endConfirmMs: 600 }).result;
        expect(result).toMatchObject({ ok: false, message: expect.stringContaining("did not start the call") as string });
        expect(result).toMatchObject({ message: expect.stringContaining("Check the phone") as string });
        expect(cmds(phone)).toContain("hangup");
      });
    });
  }, 60_000);

  test('a call through a paired phone goes on for its whole time, then says why it ends and hangs up (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await withClock((sinceStart) =>
      withPairedPhone(async (phone) => {
        const call = phone.live(person(true).ask, "--to", NUMBER, "--mode", "HandsFree");
        await withBlueboxStore(phone.dir, async (store) => {
          await until(() => phone.playedMs() > 200, 15_000);
          const said = () => agentTexts(store);
          await expect.poll(said, { timeout: 15_000 }).toHaveLength(1);
          await pause(6000);
          sinceStart(29 * 60 + 40);
          await pause(2500);
          expect(cmds(phone)).toEqual(["dial"]);
          sinceStart(30 * 60 + 20);
          const { code, out } = await call;
          expect(out).toContain("This call has lasted 30 minutes");
          expect(code).toBe(0);
          expect((await said()).at(-1)).toBe(TOO_LONG_GOODBYE);
          expect(cmds(phone)).toEqual(["dial", "flush", "hangup", "quit"]);
          expect(await latestCall(store)).toMatchObject({ status: "CallCompleted", outcome: TOO_LONG_OUTCOME });
        });
      }),
    );
  }, 90_000);
});

describe('an Android phone can be dialed, watched and ended over adb while the helper carries only sound (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', () => {
  const overAdb = (fn: (phone: FakePhone) => Promise<void>, reply?: string) =>
    withPairedPhone(fn, { control: "adb", ...(reply === undefined ? {} : { reply }) });

  test('an approved call is dialed by adb, spoken through the helper, and over when adb shows the phone idle (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', async () => {
    await overAdb(async (phone) => {
      const call = phone.live(person(true).ask, "--to", NUMBER);
      await talking(phone);
      phone.speak();
      expect((await call).code).toBe(0);
      expect(phone.log()[0]).toBe(`run --phone ${PHONE_ADDRESS} --control none`);
      expect(cmds(phone)).not.toContain("dial");
      expect(cmds(phone)).not.toContain("hangup");
      expect(cmds(phone)[0]).toBe("mine");
      expect(cmds(phone).at(-1)).toBe("quit");
      expect(phone.log()).not.toContain("ended the call marked mine");
      expect(phone.adb()[0]).toBe("get-state emulator-5554");
      expect(phone.adb().filter((line) => line.startsWith("dial"))).toEqual([`dial tel:${NUMBER}`]);
      expect(phone.adb().some((line) => line.startsWith("end"))).toBe(true);
      expect(fs.existsSync(path.join(phone.dir, "fake-phone", "adb-call"))).toBe(false);
      await withBlueboxStore(phone.dir, async (store) => {
        const turns = await turnsOf(store);
        expect(turns[0]).toMatchObject({ speaker: "TurnAgent", text: AI_DISCLOSURE_LINE });
        expect(turns.at(-1)?.text).toBe(GOODBYE);
        expect(await latestCall(store)).toMatchObject({ mode: "HandsFree", transport: "handsfree", status: "CallCompleted" });
      });
    }, `${GOODBYE} [END_CALL]`);
  }, 60_000);

  test('stop ends the call with adb, and an end that adb never shows leaves the call unconfirmed (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await overAdb(async (phone) => {
      const call = phone.live(person(true).ask, "--to", NUMBER);
      await talking(phone);
      const stoppedAt = Date.now();
      await cli(["call", "kill-all", "--data-dir", phone.dir]);
      expect((await call).code).toBe(0);
      const ended = Number(phone.adb().find((line) => line.startsWith("end"))?.split(" ")[1]);
      expect(ended - stoppedAt).toBeLessThan(1000);
      await withBlueboxStore(phone.dir, async (store) => {
        expect(await latestCall(store)).toMatchObject({ status: "CallKilled" });
      });
    });
    await overAdb(async (phone) => {
      phone.set("never-confirms", "");
      const call = phone.live(person(true).ask, "--to", NUMBER);
      await talking(phone);
      await cli(["call", "kill-all", "--data-dir", phone.dir]);
      expect(await call).toMatchObject({ code: 1, out: expect.stringContaining(STILL) as string });
      await withBlueboxStore(phone.dir, async (store) => {
        expect(await latestCall(store)).toMatchObject({ status: "CallLive", endedAt: undefined });
      });
    });
  }, 90_000);

  test('a call that adb cannot end is ended by the helper when it leaves, because Bluebox marked the call as its own, and a call Bluebox did not place stays up (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await overAdb(async (phone) => {
      phone.set("adb-end-ignored", "");
      const call = phone.live(person(true).ask, "--to", NUMBER);
      await talking(phone);
      const stop = await cli(["call", "kill-all", "--data-dir", phone.dir]);
      const { code, out } = await call;
      expect(stop.out).not.toContain(STILL);
      expect(stop.code).toBe(0);
      expect(out).not.toContain(STILL);
      expect(code).toBe(0);
      expect(cmds(phone)).toEqual(["mine", "flush", "quit"]);
      expect(phone.log()).toContain("ended the call marked mine");
      expect(phone.adb().filter((line) => line.startsWith("end")).length).toBeGreaterThan(1);
      expect(fs.existsSync(path.join(phone.dir, "fake-phone", "adb-call"))).toBe(false);
      await withBlueboxStore(phone.dir, async (store) => {
        expect(await latestCall(store)).toMatchObject({ status: "CallKilled" });
        expect((await latestCall(store))?.endedAt).toBeGreaterThan(0);
      });
    });
    await overAdb(async (phone) => {
      phone.set("adb-call", String(Date.now()));
      const asked = person(true);
      expect(await phone.live(asked.ask, "--to", NUMBER)).toMatchObject({ code: 1, out: expect.stringContaining(PHONE_BUSY_MESSAGE) as string });
      expect(asked.questions).toEqual([]);
      expect(cmds(phone)).toEqual(["quit"]);
      expect(phone.adb().some((line) => line.startsWith("dial") || line.startsWith("end"))).toBe(false);
      expect(fs.existsSync(path.join(phone.dir, "fake-phone", "adb-call"))).toBe(true);
    });
  }, 90_000);

  test('a helper that dies during an adb call is no reason to leave the call up: adb ends it and confirms (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await overAdb(async (phone) => {
      const call = phone.live(person(true).ask, "--to", NUMBER);
      await talking(phone);
      phone.set("die", "");
      const { code, out } = await call;
      expect(code).toBe(1);
      expect(out).not.toContain(STILL);
      expect(out).toContain("stopped");
      expect(fs.existsSync(path.join(phone.dir, "fake-phone", "adb-call"))).toBe(false);
      await withBlueboxStore(phone.dir, async (store) => {
        expect(await latestCall(store)).toMatchObject({ status: "CallFailed" });
        expect((await latestCall(store))?.endedAt).toBeGreaterThan(0);
      });
    });
  }, 60_000);

  test('missing adb, a phone that has not allowed this computer, a phone whose state cannot be read and a refused dial place no call (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await overAdb(async (phone) => {
      const asked = person(true);
      const live = () => phone.live(asked.ask, "--to", NUMBER);
      phone.set("adb-unauthorized", "");
      expect(await live()).toMatchObject({ code: 1, out: expect.stringContaining("has not allowed this computer") as string });
      phone.set("adb-unauthorized");
      const realAdb = process.env.BLUEBOX_ADB;
      process.env.BLUEBOX_ADB = path.join(phone.dir, "no-such-adb");
      expect(await live()).toMatchObject({ code: 1, out: expect.stringContaining(ADB_MISSING_MESSAGE) as string });
      process.env.BLUEBOX_ADB = realAdb;
      expect(asked.questions).toEqual([]);
      expect(phone.log()).toEqual([]);

      phone.set("adb-blind", "");
      expect(await live()).toMatchObject({ code: 1, out: expect.stringContaining("cannot read whether the Android phone is on a call") as string });
      phone.set("adb-blind");
      phone.set("adb-refuses", "");
      const refused = await live();
      expect(refused).toMatchObject({ code: 1, out: expect.stringContaining("adb could not start the call") as string });
      expect(refused.out).toContain("Nothing was called.");
      expect(refused.out).not.toContain(STILL);
      expect(phone.adb().filter((line) => line.startsWith("dial"))).toHaveLength(1);
      expect(phone.adb().filter((line) => line.startsWith("end"))).toEqual([]);
      expect(cmds(phone)).not.toContain("mine");
      expect(cmds(phone)).not.toContain("dial");
      expect(phone.playedMs()).toBe(0);
    });
  }, 90_000);

  test('when the list of calls on the phone cannot be read, the call counts as answered once its sound is up (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', async () => {
    await overAdb(async (phone) => {
      phone.set("telecom-unclear", "");
      const call = phone.live(person(true).ask, "--to", NUMBER);
      await talking(phone);
      await cli(["call", "kill-all", "--data-dir", phone.dir]);
      expect((await call).code).toBe(0);
      await withBlueboxStore(phone.dir, async (store) => {
        expect((await agentTexts(store))[0]).toBe(AI_DISCLOSURE_LINE);
      });
    });
  }, 60_000);

  test('when the list of calls cannot be read and the helper follows the call, sound that is up while the phone dials is not an answer: the AI speaks only once the helper says the call is answered (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', async () => {
    await overAdb(async (phone) => {
      phone.set("telecom-unclear", "");
      phone.set("reports-calls", "");
      const call = phone.live(person(true).ask, "--to", NUMBER);
      await until(() => cmds(phone).includes("mine"), 15_000);
      await pause(1500);
      expect(phone.playedMs()).toBe(0);
      await withBlueboxStore(phone.dir, async (store) => {
        expect(await turnsOf(store)).toEqual([]);
      });
      phone.set("answered", "");
      await talking(phone);
      await cli(["call", "kill-all", "--data-dir", phone.dir]);
      expect((await call).code).toBe(0);
      await withBlueboxStore(phone.dir, async (store) => {
        expect((await agentTexts(store))[0]).toBe(AI_DISCLOSURE_LINE);
      });
    });
  }, 60_000);

  test('a phone that rings with somebody else\'s call after adb was told to dial is not sent the End key, which would decline that call (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', async () => {
    await overAdb(async (phone) => {
      phone.set("adb-ignores-dial", "");
      await withBlueboxStore(phone.dir, async (store) => {
        const result = await phone.dial(store, person(true).ask, { callStartMs: 600, endConfirmMs: 1500 }).result;
        expect(result).toMatchObject({ ok: false, message: expect.stringContaining("did not start the call") as string });
        expect(result).toMatchObject({ message: expect.stringContaining("Check the phone") as string });
        expect(result.ok ? "" : result.message).not.toContain(STILL);
        expect(phone.adb().filter((line) => line.startsWith("dial"))).toHaveLength(1);
        expect(phone.adb().filter((line) => line.startsWith("end"))).toEqual([]);
        expect(await latestCall(store)).toMatchObject({ status: "CallFailed" });
      });
    });
  }, 60_000);

  test('a phone that rings with somebody else\'s call after adb was told to dial, and is then answered by the person, is not spoken to and not ended (spec/policy/index.md, "Story: Evaluate outbound dial attempts and record an immutable audit trail")', async () => {
    await overAdb(async (phone) => {
      phone.set("adb-ignores-dial", "");
      await withBlueboxStore(phone.dir, async (store) => {
        const call = phone.dial(store, person(true).ask);
        await until(() => phone.adb().includes("rang"), 15_000);
        await pause(300);
        phone.set("adb-call", String(Date.now() - 1000));
        phone.set("adb-rings");
        expect(await call.result).toEqual({ ok: false, message: OTHER_CALL_MESSAGE });
        expect(cmds(phone)).toEqual(["mine", "quit"]);
        expect(phone.adb().filter((line) => line.startsWith("dial"))).toHaveLength(1);
        expect(phone.adb().filter((line) => line.startsWith("end"))).toEqual([]);
        expect(phone.log()).not.toContain("ended the call marked mine");
        expect(fs.existsSync(path.join(phone.dir, "fake-phone", "adb-call"))).toBe(true);
        expect(phone.playedMs()).toBe(0);
        expect(await turnsOf(store)).toEqual([]);
        expect(await latestCall(store)).toMatchObject({ status: "CallFailed", outcome: OTHER_CALL_MESSAGE });
        expect((await latestCall(store))?.endedAt).toBeGreaterThan(0);
      });
    });
  }, 60_000);
});

describe('what the phone and its helper say is read with care (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', () => {
  test('the call state of an Android phone is read from both lists, and only from the part that lists calls (spec/call/index.md, "Story: Gate recording persistence on consent and terminate or kill calls safely")', () => {
    expect(parseTelephonyCallState("  mCallState=0\n  mCallIncomingNumber=\n")).toBe("idle");
    expect(parseTelephonyCallState("Phone Id=0\n  mCallState=0\nPhone Id=1\n  mCallState=2\n")).toBe("offhook");
    expect(parseTelephonyCallState("  mCallState=1\n")).toBe("ringing");
    expect(parseTelephonyCallState("Can't find service: telephony.registry")).toBeUndefined();
    const dump = (state: string) => `CallsManager:\n  mCalls:\n    [TC@12, ${state}, com.android.phone/x, tel:***, A, childs(0)]\n  mCallAudioManager:\n    All calls: DIALING\nAnalytics:\n  TC@3: SET_ACTIVE ACTIVE\n`;
    expect(parseTelecomCallState(dump("ACTIVE"))).toBe("active");
    expect(parseTelecomCallState(dump("DIALING"))).toBe("dialing");
    expect(parseTelecomCallState(dump("CONNECTING"))).toBe("dialing");
    expect(parseTelecomCallState(dump("RINGING"))).toBe("ringing");
    expect(parseTelecomCallState(dump("DISCONNECTED"))).toBeUndefined();
    expect(parseTelecomCallState("CallsManager:\n  mCalls:\n  mCallAudioManager:\n    ACTIVE\n")).toBeUndefined();
    expect(parseTelecomCallState("Call TC@4: {\n  State: ACTIVE\n}\n")).toBe("active");
    const keyed = (state: string, id = "TC@2") =>
      `CallsManager:\n  mCalls:\n    [Call id=${id}, state=${state}, tpac=ComponentInfo{com.android.phone/com.android.services.telephony.TelephonyConnectionService}, handle=tel:***, vidst=A, childs(0), has_parent(false)], voip=false\n  mCallAudioManager:\n    All calls: DIALING\n`;
    expect(parseTelecomCallState(keyed("ACTIVE"))).toBe("active");
    expect(parseTelecomCallState(keyed("DIALING"))).toBe("dialing");
    expect(parseTelecomCallState(keyed("DIALING", "TC@2_1"))).toBe("dialing");
    expect(parseTelecomCallState(keyed("RINGING"))).toBe("ringing");
    expect(parseTelecomCallState(keyed("DISCONNECTED"))).toBeUndefined();
    expect(parseTelecomCallState("nothing")).toBeUndefined();
  });

  test('sound keeps its samples on the way to the helper and back (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', () => {
    const samples = Int16Array.from([0, 1, -1, 32_767, -32_768, 1234]);
    expect([...pcmFromBase64(pcmToBase64(samples))]).toEqual([...samples]);
    expect(Buffer.from(pcmToBase64(Int16Array.from([258])), "base64")).toEqual(Buffer.from([2, 1]));
    expect(pcmFromBase64(Buffer.from([1, 2, 3]).toString("base64"))).toHaveLength(1);
  });
});
