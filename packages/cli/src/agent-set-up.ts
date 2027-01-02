// spec/core/agents.md, "Story: Have my AI agent make calls for me / The set-up shows one thing at a time, goes on by itself, and begins where it stopped"
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AgentRules, FREE_CALL_IN_WORDS, INSTALL_LINE, MORE_MINUTES_PAGE, NOT_A_MAC, isRecord, tryParseJsonRecord, whatIsLeftInWords, type SetUpAsk, type SetUpView } from "@bluebox/core";
import { IPHONE_WORDS, isHelperTooOld, virtualMicrophoneIn } from "@bluebox/phone";
import { inspectVoiceEnvironment } from "@bluebox/voice";
import { Effect } from "effect";
import { openMacSystemSettingsPane, readCommand, runBlueboxHelper } from "./commands/setup.ts";
import { NOBODY_CALLED_FROM_HERE, whyNobodyPays, type HomeAccount, type HomeAnswer } from "./home-calls.ts";

type Step = AgentRules.SetUpStep;
type Open = (what: string) => void;

const STEPS = ["SignIn", "AddTheSoundPart", "AllowHearing", "AllowPressing", "ShareTheIPhone"] as const satisfies readonly Step[];
const LOOK_AGAIN_MS = 1_500;
const SOUND_PART_MS = 60_000;
const SOUND_PAGE = "https://existential.audio/blackhole/";
export const SOUND_PART = {
  address: "https://existential.audio/downloads/BlackHole2ch-0.7.1.pkg",
  sha256: "57b540f27a3e29c37e310e01bee0fdfab76733087e47f997ef9dccf851400dcf",
} as const;
export const SOUND_PART_FILE = "/Library/Audio/Plug-Ins/HAL/BlackHole2ch.driver";
const NEEDS_MONEY: ReadonlySet<string> = new Set(["NO_PLAN", "FREE_LIMIT", "FREE_BUSY"]);
const ONLY_ON_A_MAC = { ok: false, error: "not_a_mac", message: NOT_A_MAC } as const;
const INSTALL_AGAIN = { ok: false, error: "install_again", message: `A part of Bluebox on this Mac is missing or too old. This line brings it back: \`${INSTALL_LINE}\`. Nothing that was saved gets lost, but macOS may ask once more for the switch that lets Bluebox press End.` } as const;
const NOBODY_WOULD_HEAR = { ok: false, error: "no_sound_part", message: "Nobody was called, because your Mac has no sound part yet. The other side would hear nothing." } as const;
const BLUEBOX_WOULD_NOT_HEAR = { ok: false, error: "may_not_hear", message: "Nobody was called, because your Mac does not let Bluebox hear the call yet." } as const;
const NO_INTERNET = { ok: false, error: "NO_ANSWER", message: "Bluebox did not answer. Check the internet connection of this Mac, then ask again." } as const;

interface Words {
  readonly title: string;
  readonly why: string;
}

const WORDS: Readonly<Record<(typeof STEPS)[number], Words>> = {
  SignIn: { title: "Sign in", why: "So that Bluebox can speak, listen and think for you." },
  AddTheSoundPart: { title: "Add the sound part", why: "So that the other side can hear Bluebox. It gives your Mac a second microphone, and nothing else." },
  AllowHearing: { title: "Let Bluebox hear the call", why: "So that it knows what they say. It writes the words down and keeps no sound." },
  AllowPressing: { title: "Let Bluebox press Call and End", why: "So that it can start a call and, above all, hang up by itself." },
  ShareTheIPhone: { title: "Let your iPhone share its calls", why: "So that the call goes out over your own number." },
};

interface Seen {
  readonly step: Step;
  readonly toCome: readonly (typeof STEPS)[number][];
  readonly mayHear: string;
  readonly soundPart: AgentRules.SoundPartNeeds;
  readonly line: Readonly<Record<string, unknown>>;
  readonly account: HomeAccount;
}

export interface SetUpDoors {
  readonly dataDir: string;
  readonly account: () => Promise<HomeAccount>;
  readonly signIn: () => { readonly address: string; readonly word: string };
  readonly iPhoneIsReady: () => Promise<boolean>;
  readonly rememberTheIPhone: () => void;
  readonly soundPart?: { readonly address: string; readonly sha256: string };
}

function openOnTheMac(what: string): void {
  spawn("open", [what], { stdio: "ignore", detached: true }).once("error", () => undefined).unref();
}

export async function getTheSoundPart(folder: string, { address, sha256 }: { readonly address: string; readonly sha256: string }): Promise<string | undefined> {
  try {
    const answer = await fetch(address, { signal: AbortSignal.timeout(SOUND_PART_MS) });
    const whole = new Uint8Array(await answer.arrayBuffer());
    if (!answer.ok || createHash("sha256").update(whole).digest("hex") !== sha256) return undefined;
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const file = path.join(folder, path.basename(new URL(address).pathname));
    fs.writeFileSync(file, whole, { mode: 0o600 });
    return file;
  } catch {
    return undefined;
  }
}

async function mayHear(program: string): Promise<string> {
  const said = tryParseJsonRecord((await readCommand(program, ["--may-hear"])) ?? "");
  return typeof said?.mayHear === "string" ? said.mayHear : "unknown";
}

async function askTwice<Answer>(ask: () => Promise<Answer>, isNone: (answer: Answer) => boolean): Promise<Answer> {
  const first = await ask();
  return isNone(first) ? ask() : first;
}

async function soundPartNeeds(devices: string): Promise<AgentRules.SoundPartNeeds> {
  const addedAt = Number(await readCommand("/usr/bin/stat", ["-f", "%c", SOUND_PART_FILE]));
  return AgentRules.soundPartNeeds(virtualMicrophoneIn(devices) !== undefined, addedAt > 0, addedAt * 1000 < Date.now() - os.uptime() * 1000);
}

async function listSoundDevices(audioRouteBin: string): Promise<string | undefined> {
  return askTwice(
    () => readCommand(audioRouteBin, ["--list"]),
    (devices) => devices === undefined || virtualMicrophoneIn(devices) === undefined,
  );
}

export async function hearsAndIsHeard(dataDir: string): Promise<HomeAnswer<null>> {
  if (AgentRules.whereItGoesOn(process.platform === "darwin") === "TheirMac") return NOBODY_CALLED_FROM_HERE;
  const { audioRouteBin, audioTapBin } = inspectVoiceEnvironment(dataDir);
  const [devices, hearing] = await Promise.all([listSoundDevices(audioRouteBin), mayHear(audioTapBin)]);
  const hasSoundPart = devices === undefined || devices === "" || virtualMicrophoneIn(devices) !== undefined;
  const step = AgentRules.setUpStep(true, hasSoundPart, hearing === "yes" || hearing === "unknown", true, false);
  if (AgentRules.mayStart(step)) return { ok: true, gives: null };
  return step === "AddTheSoundPart" ? NOBODY_WOULD_HEAR : BLUEBOX_WOULD_NOT_HEAR;
}

export function createAgentSetUp(doors: SetUpDoors) {
  const { dataDir, soundPart = SOUND_PART } = doors;
  let shown: { readonly step: Step; waits: number } | undefined;
  let word = "";
  let hasInstaller = false;

  const look = async (): Promise<HomeAnswer<Seen>> => {
    if (AgentRules.whereItGoesOn(process.platform === "darwin") === "TheirMac") return ONLY_ON_A_MAC;
    const { audioRouteBin, audioTapBin, audioTapExists, audioRouteExists } = inspectVoiceEnvironment(dataDir);
    if (!audioTapExists || !audioRouteExists) return INSTALL_AGAIN;
    const [account, soundPartNow, hearing, helper] = await Promise.all([
      doors.account(),
      listSoundDevices(audioRouteBin).then((devices) => soundPartNeeds(devices ?? "")),
      askTwice(() => mayHear(audioTapBin), (said) => said === "unknown"),
      askTwice(() => runBlueboxHelper(dataDir, ["doctor", "--line"]), (said) => said === undefined),
    ]);
    if (helper === undefined || isHelperTooOld(helper) || hearing === "unknown") return INSTALL_AGAIN;
    if (account.problem === "NO_ANSWER") return NO_INTERNET;
    const line = isRecord(helper.line) ? helper.line : {};
    const hasAccount = account.lastFour !== null && account.problem !== "SIGN_IN";
    const iPhoneShares = (await doors.iPhoneIsReady()) || line.callsWithoutIPhone === true;
    const isThere = [hasAccount, soundPartNow === "Nothing", hearing === "yes", helper.trusted === true, iPhoneShares] as const;
    return { ok: true, gives: { step: AgentRules.setUpStep(...isThere), toCome: STEPS.filter((step) => AgentRules.isStillToCome(step, ...isThere)), mayHear: hearing, soundPart: soundPartNow, line, account } };
  };

  const open = async ({ step, mayHear: hearing, soundPart: needs }: Seen, doOpen: Open = openOnTheMac): Promise<void> => {
    if (step === "SignIn") {
      const start = doors.signIn();
      ({ word } = start);
      doOpen(start.address);
    }
    if (step === "AddTheSoundPart" && needs === "TheInstaller") {
      const installer = await getTheSoundPart(path.join(dataDir, "downloads"), soundPart);
      hasInstaller = installer !== undefined;
      doOpen(installer ?? SOUND_PAGE);
    }
    if (step === "AllowHearing") {
      if (hearing === "no") openMacSystemSettingsPane("audio", dataDir);
      else execFile(inspectVoiceEnvironment(dataDir).audioTapBin, ["--ask-to-hear"], () => undefined);
    }
    if (step === "AllowPressing") openMacSystemSettingsPane("accessibility", dataDir);
  };

  const tell = ({ step, mayHear: hearing, soundPart: needs, line, account }: Seen): string => {
    if (step === "SignIn") return `A page has opened in your browser. Sign in there with your email, and press Yes when it shows the word ${word}.`;
    if (step === "AddTheSoundPart") {
      if (needs === "OneRestart") return "The sound part is installed, and your Mac needs one restart to see it. Restart it, open me again and say: go on with Bluebox.";
      const first = hasInstaller ? "An installer has opened." : "A page has opened where you get it. Open the file you get there.";
      return `${first} It is called BlackHole, and somebody else makes it. Press Continue, then Install, and type your Mac's password there. If it asks for a restart, do that, open me again and say: go on with Bluebox.`;
    }
    if (step === "AllowHearing") return hearing === "no" ? "A list has opened in System Settings. Switch on Bluebox in it." : "Your Mac asks whether Bluebox may record the sound of other apps. Press Allow.";
    if (step === "AllowPressing") return "A list has opened in System Settings. Switch on BlueboxHelper in it. Your Mac asks for your finger or your password.";
    if (step === "ShareTheIPhone") {
      if (line.wifiIsOn === false) return IPHONE_WORDS.TurnWifiOn;
      const onTheMac = line.callsFromIPhoneAreOn === false ? `${IPHONE_WORDS.AllowCallsFromIPhone} Then, on` : "On";
      return `${onTheMac} your iPhone open Settings, Apps, Phone, Calls on Other Devices. Switch it on, and switch on this Mac in the list below it. Your iPhone and this Mac need the same Apple account. Tell me when that is done.`;
    }
    const nobodyPays = whyNobodyPays(account);
    if (nobodyPays === "NO_MONEY") return `Everything on this Mac is ready, but no minutes are left. Add some here: ${MORE_MINUTES_PAGE}`;
    if (nobodyPays !== null) return `Everything on this Mac is ready. ${NEEDS_MONEY.has(nobodyPays) ? whatIsLeftInWords({ plan: null, minutesLeft: null, renewsAt: null, endsAt: null, email: null, freeCall: account.freeCall, isOnSale: null }) : "But Bluebox cannot call yet. Ask once more in a minute."}`;
    return `Everything is ready. ${account.freeCall?.answer === "ItIsThere" ? `Your first call is free, ${FREE_CALL_IN_WORDS}. ` : ""}Who should I call, and what for?`;
  };

  const view = (seen: Seen, isNew: boolean, then: AgentRules.AfterWaiting): SetUpView => {
    const at = STEPS.findIndex((step) => step === seen.step);
    const words = at < 0 ? { title: "Ready for calls", why: "" } : WORDS[STEPS[at] ?? "SignIn"];
    return { step: seen.step, number: at < 0 ? STEPS.length : at + 1, of: STEPS.length, ...words, tellThePerson: tell(seen), then, isNew, mayCallNow: AgentRules.whenTheMacIsReady(whyNobodyPays(seen.account) === null) === "CallNow", stillToCome: seen.toCome.map((step) => WORDS[step].title) };
  };

  return async ({ waitSeconds = 0, openAgain = false, iPhoneIsOn = false }: SetUpAsk): Promise<HomeAnswer<SetUpView>> => {
    let seen = await look();
    if (!seen.ok) return seen;
    if (iPhoneIsOn && seen.gives.step === "ShareTheIPhone") {
      doors.rememberTheIPhone();
      seen = await look();
      if (!seen.ok) return seen;
    }
    const isTheSame = () => seen.ok && shown?.step === seen.gives.step;
    const until = Date.now() + AgentRules.waitSeconds(waitSeconds) * 1000;
    const waits = seen.gives.step !== "AllIsReady" && seen.gives.step !== "ShareTheIPhone" && !openAgain;
    while (waits && isTheSame() && Date.now() < until) {
      await Effect.runPromise(Effect.sleep(`${LOOK_AGAIN_MS} millis`));
      seen = await look();
      if (!seen.ok) return seen;
    }
    if (shown !== undefined && isTheSame() && !openAgain) {
      shown.waits += waitSeconds > 0 ? 1 : 0;
      return { ok: true, gives: view(seen.gives, false, AgentRules.afterWaiting(seen.gives.step === "AllIsReady", shown.waits)) };
    }
    shown = { step: seen.gives.step, waits: 0 };
    await open(seen.gives);
    return { ok: true, gives: view(seen.gives, true, "ShowTheNext") };
  };
}
