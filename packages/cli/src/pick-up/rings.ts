// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / It waits some rings, takes only the callers that the person gave it, and stays out when they are busy"
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PickUpRules, isRecord, normalizePhoneNumber, tryParseJson, tryParseJsonRecord } from "@bluebox/core";
import type { CallRecord } from "@bluebox/phone";
import { readTextIfExists, writePrivateFile } from "@bluebox/voice";
import { Duration, Effect } from "effect";
import { resolvePhoneUiBin } from "../commands/setup.ts";
import { isOnNow, type PickUpWish } from "./wish.ts";

const READ_AGAIN_MS = 150;
const START_AGAIN_MS = 2_000;
const SILENT_HELPER_MS = 30_000;
const MOST_STARTS_WITHOUT_A_LOOK = 3;
const AN_HOUR_MS = 3_600_000;
const A_DAY_MS = 24 * AN_HOUR_MS;
const NOBODY_KNOWS = "Somebody";
const RINGS_FILE = "rings-today.json";

type Kind = "Number" | "Name" | "Hidden" | "Unclear";

export interface SeenCaller {
  readonly shown: string;
  readonly number: string;
  readonly kind: Kind;
  readonly isFaceTime: boolean;
  readonly isScreened: boolean;
}

export interface WhatRings {
  readonly calls: readonly SeenCaller[];
  readonly aCallRuns: boolean;
  readonly somebodyTalks: boolean;
  readonly isTrusted: boolean;
}

const KINDS: readonly Kind[] = ["Number", "Name", "Hidden", "Unclear"];

function readCaller(value: unknown): readonly SeenCaller[] {
  if (!isRecord(value)) return [];
  const { shown, number, kind, isFaceTime, isScreened } = value;
  return [
    {
      shown: typeof shown === "string" ? shown : "",
      number: typeof number === "string" ? number : "",
      kind: KINDS.find((one) => one === kind) ?? "Unclear",
      isFaceTime: isFaceTime === true,
      isScreened: isScreened === true,
    },
  ];
}

export function readWhatRings(seen: Readonly<Record<string, unknown>> | undefined): WhatRings | undefined {
  if (seen === undefined) return undefined;
  return {
    calls: Array.isArray(seen.calls) ? seen.calls.flatMap(readCaller) : [],
    aCallRuns: seen.aCallRuns === true,
    somebodyTalks: seen.somebodyTalks === true,
    isTrusted: seen.trusted !== false,
  };
}

export function numberOf({ number }: Pick<SeenCaller, "number">): string {
  const digits = number.replace(/\D/g, "");
  const whole = number.startsWith("+") ? number : digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits.startsWith("1") ? `+${digits}` : "";
  return normalizePhoneNumber(whole) ?? number;
}

export function callerInWords(caller: SeenCaller): string {
  return caller.shown === "" ? NOBODY_KNOWS : caller.shown;
}

export function calledFrom(caller: SeenCaller): string {
  return caller.kind === "Number" ? numberOf(caller) : callerInWords(caller);
}

function plain(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\p{M}]/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function isNamed(caller: SeenCaller, names: readonly string[]): boolean {
  const shown = ` ${plain(caller.shown)} `;
  return names.some((name) => plain(name) !== "" && shown.includes(` ${plain(name)} `));
}

export function isForThePerson(caller: SeenCaller, wish: PickUpWish): boolean {
  if (caller.isFaceTime || caller.isScreened || caller.kind === "Unclear") return true;
  const who = caller.kind === "Name" ? "SomebodyInTheContacts" : caller.kind === "Number" ? "ANumberOnly" : "NobodyKnowsWho";
  return PickUpRules.ringsThrough(who, wish.contacts, isNamed(caller, wish.names), wish.takesStrangers);
}

export function wasPickedUp({ metadataJson }: Pick<CallRecord, "metadataJson">): boolean {
  return tryParseJsonRecord(metadataJson)?.pickedUp === 1;
}

function takenToday(calls: readonly CallRecord[], now: number): readonly CallRecord[] {
  return calls.filter((record) => wasPickedUp(record) && now - record.createdAt < A_DAY_MS);
}

// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / Strangers cannot talk the plan empty in a day"
export function talkedWithCallers(calls: readonly CallRecord[], now: number): number {
  const longest = PickUpRules.longestTakenMinutes * 60;
  return takenToday(calls, now)
    .map(({ createdAt, endedAt, metadataJson }) => {
      const talked = tryParseJsonRecord(metadataJson)?.talkedSeconds;
      return typeof talked === "number" ? talked : Math.min(longest, Math.ceil(((endedAt ?? now) - createdAt) / 1000));
    })
    .reduce((sum, seconds) => sum + seconds, 0);
}

export function ringsToday(dataDir: string, now: number): readonly number[] {
  const kept = tryParseJson(readTextIfExists(path.join(dataDir, RINGS_FILE)) ?? "");
  return Array.isArray(kept) ? kept.filter((at): at is number => typeof at === "number" && now - at < A_DAY_MS && at <= now) : [];
}

export function forgetTheRings(dataDir: string): void {
  fs.rmSync(path.join(dataDir, RINGS_FILE), { force: true });
}

export function countTheRings(dataDir: string, now: () => number = () => Date.now()): { readonly mayGetReady: () => boolean; readonly gotReady: () => void } {
  return {
    mayGetReady: () => PickUpRules.getsReadyForARing(ringsToday(dataDir, now()).length),
    gotReady: () => writePrivateFile(path.join(dataDir, RINGS_FILE), JSON.stringify([...ringsToday(dataDir, now()), now()])),
  };
}

export function mayBeTakenAgain(caller: SeenCaller, calls: readonly CallRecord[], now: number): boolean {
  const taken = takenToday(calls, now);
  const fromThem = taken.filter((record) => record.destination === calledFrom(caller) && now - record.createdAt < AN_HOUR_MS);
  return PickUpRules.mayBeTaken(fromThem.length, taken.length) && PickUpRules.hasTimeForACaller(talkedWithCallers(calls, now));
}

export type RingNews =
  | { readonly kind: "nothing" }
  | { readonly kind: "rings"; readonly caller: SeenCaller; readonly mayBecomeOurs: boolean }
  | { readonly kind: "take-it"; readonly caller: SeenCaller }
  | { readonly kind: "gone"; readonly caller: SeenCaller };

export interface RingWatch {
  readonly look: (seen: WhatRings, now: number) => RingNews;
  readonly isStillRinging: () => boolean;
}

export function watchTheRings(ask: { readonly wish: () => PickUpWish; readonly isBusy: () => boolean; readonly mayBeTaken: (caller: SeenCaller) => boolean }): RingWatch {
  let ringing: { readonly caller: SeenCaller; readonly since: number; isTaken: boolean; isTold: boolean } | undefined;

  const look = (seen: WhatRings, now: number): RingNews => {
    const [caller, another] = seen.calls;
    const before = ringing;
    if (caller === undefined || another !== undefined) {
      ringing = undefined;
      return before === undefined ? { kind: "nothing" } : { kind: "gone", caller: before.caller };
    }
    if (before?.caller.shown !== caller.shown || before.caller.number !== caller.number) ringing = { caller, since: now, isTaken: false, isTold: false };
    const call = ringing ?? { caller, since: now, isTaken: false, isTold: false };
    const wish = ask.wish();
    const isTheirs = isForThePerson(caller, wish) || !ask.mayBeTaken(caller);
    const isBusy = seen.aCallRuns || seen.somebodyTalks || ask.isBusy();
    const move = PickUpRules.ringMove(isOnNow(wish, now), isBusy, isTheirs, wish.rings, Math.floor((now - call.since) / 1000));
    if (move === "PickItUp" && !call.isTaken) {
      call.isTaken = true;
      return { kind: "take-it", caller };
    }
    if (call.isTold) return { kind: "nothing" };
    call.isTold = true;
    return { kind: "rings", caller, mayBecomeOurs: move !== "StayOut" };
  };

  return { look, isStillRinging: () => ringing !== undefined };
}

interface Follower {
  readonly lines: () => readonly string[];
  readonly hasEnded: () => boolean;
  readonly close: () => void;
}

function linesOf(text: string): { readonly whole: readonly string[]; readonly rest: string } {
  const parts = text.split("\n");
  return { whole: parts.slice(0, -1).filter((line) => line.trim() !== ""), rest: parts.at(-1) ?? "" };
}

function startTheHelper(dataDir: string): Follower {
  const bundle = path.join(dataDir, "BlueboxHelper.app");
  const binary = resolvePhoneUiBin(dataDir);
  const args = ["incoming", "--watch", "--owner", String(process.pid)];
  const isInABundle = binary.startsWith(`${bundle}${path.sep}`);
  const folder = isInABundle ? fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-rings-")) : "";
  const file = path.join(folder, "rings");
  if (isInABundle) fs.closeSync(fs.openSync(file, "wx", 0o600));
  const program = isInABundle ? spawn("open", ["-W", "-n", "-g", "--stdout", file, "-a", bundle, "--args", ...args, "--while", file], { stdio: "ignore" }) : spawn(binary, args, { stdio: ["ignore", "pipe", "ignore"] });
  let hasEnded = false;
  let waiting = "";
  let readUpTo = 0;
  const end = () => {
    hasEnded = true;
  };
  program.once("error", end);
  program.once("exit", end);
  program.stdout?.on("data", (part: Buffer) => {
    waiting += part.toString("utf8");
  });
  const readTheFile = () => {
    const { size } = fs.statSync(file);
    if (size <= readUpTo) return;
    const part = Buffer.alloc(size - readUpTo);
    const opened = fs.openSync(file, "r");
    readUpTo += fs.readSync(opened, part, 0, part.length, readUpTo);
    fs.closeSync(opened);
    waiting += part.toString("utf8");
  };
  return {
    lines: () => {
      if (isInABundle) readTheFile();
      const { whole, rest } = linesOf(waiting);
      waiting = rest;
      return whole;
    },
    hasEnded: () => hasEnded,
    close: () => {
      program.kill("SIGTERM");
      if (isInABundle) fs.rmSync(folder, { recursive: true, force: true });
    },
  };
}

export async function followTheRings(options: {
  readonly dataDir: string;
  readonly isOver: () => boolean;
  readonly onTurn: () => void;
  readonly onLook: (seen: WhatRings) => void;
  readonly onBlind: (why: "no-helper" | "not-allowed") => void;
}): Promise<void> {
  const { dataDir, isOver } = options;
  let startsWithoutALook = 0;
  while (!isOver()) {
    options.onTurn();
    if (!fs.existsSync(resolvePhoneUiBin(dataDir)) || startsWithoutALook >= MOST_STARTS_WITHOUT_A_LOOK) {
      options.onBlind("no-helper");
      return;
    }
    const helper = startTheHelper(dataDir);
    startsWithoutALook += 1;
    let last: WhatRings | undefined;
    let heardAt = performance.now();
    while (!isOver() && !helper.hasEnded() && performance.now() - heardAt < SILENT_HELPER_MS) {
      options.onTurn();
      const line = helper.lines().at(-1);
      if (line !== undefined) {
        heardAt = performance.now();
        last = readWhatRings(tryParseJsonRecord(line)) ?? last;
      }
      if (last?.isTrusted === false) {
        helper.close();
        options.onBlind("not-allowed");
        return;
      }
      if (last !== undefined) {
        startsWithoutALook = 0;
        options.onLook(last);
      }
      await Effect.runPromise(Effect.sleep(Duration.millis(READ_AGAIN_MS)));
    }
    helper.close();
    if (!isOver()) await Effect.runPromise(Effect.sleep(Duration.millis(START_AGAIN_MS)));
  }
}
