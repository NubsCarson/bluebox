// spec/core/agents.md, "Story: Have my AI agent make calls for me / Whoever wants Bluebox gone gets it gone, and hears what is left"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AgentRules, CLOUD_ADDRESS } from "@bluebox/core";
import { readTextIfExists } from "@bluebox/voice";
import { Effect } from "effect";
import { createAiApps, type AppEntry } from "./ai-apps.ts";
import { withBlueboxStore } from "./context.ts";
import type { HomeAnswer } from "./home-calls.ts";
import { hasSavedKey } from "./hosted.ts";
import { deskAtWork } from "./pick-up/desk.ts";
import { howItStands, switchOff } from "./pick-up/switch.ts";
import { readRelay } from "./relay.ts";
import { lookAt, until } from "./wake-up.ts";

const LONGEST_GOODBYE_MS = 20_000;
const A_DATABASE = "bluebox.db";
const OUR_DATA = [A_DATABASE, "BlueboxHelper.app", "bin/bluebox-phone-ui", "venv", "awake.log", "console-key"];
const INSTALLED = /^app-\d{14}$/;
const PARTS_OF_THE_PROGRAM = /^(?:app-\d{14}|work\.\w+|node-v[\d.]+|current|tools|packages|cache|install\.log|installing)$/;
const SOUND_PART = "/Library/Audio/Plug-Ins/HAL/BlackHole2ch.driver";
const SOUND_PART_STAYS = "The sound part BlackHole stays, because somebody else makes it and other programs may use it. Its page says how to take it away: https://existential.audio/blackhole/";
const LISTS_STAY = "The names Bluebox and BlueboxHelper may still stand in the lists of System Settings, Privacy & Security. They do nothing there, and you can take them out with the minus.";
const ACCOUNT_STAYS = `Your account stays, and a plan or a copied voice in it, too, because they are not on this computer. End or delete them here: ${CLOUD_ADDRESS}/account`;
const ON_THE_LINE = { ok: false, error: "on_the_line", message: "Nothing was done, because a call is running or its line may still be open. End it first, then ask again." } as const;
const APP_IS_OPEN = { ok: false, error: "app_is_open", message: "Nothing was done, because the Bluebox app is open. Quit it first, then ask again." } as const;
const STILL_AWAKE = { ok: false, error: "still_awake", message: "Bluebox did not go to sleep. Try once more in a minute. Nothing was deleted." } as const;

export interface WayOut {
  readonly dataDir: string;
  readonly rootDir: string;
  readonly entry: AppEntry;
  readonly home?: string;
  readonly soundPart?: string;
}

interface Footprint {
  readonly calls: number;
  readonly agents: readonly string[];
  readonly folders: readonly string[];
  readonly stays: readonly string[];
  readonly isSignedIn: boolean;
}

async function mayBeOnTheLine(dataDir: string): Promise<boolean> {
  const awake = await lookAt(readRelay(dataDir)?.url);
  if ((awake?.calls ?? 0) > 0) return true;
  if (!fs.existsSync(path.join(dataDir, A_DATABASE))) return false;
  return withBlueboxStore(dataDir, async (store) => {
    const [stranded, lease] = await Effect.runPromise(Effect.all([store.listStrandedCalls(), store.readAudioRouteLease()]));
    return stranded.length > 0 || lease?.needsHangup === true;
  });
}

function tellToEnd(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
}

export async function goToSleep(dataDir: string): Promise<HomeAnswer<{ readonly wasAwake: boolean }>> {
  const relay = readRelay(dataDir);
  const wasAwake = (await lookAt(relay?.url)) !== undefined;
  if (wasAwake && /\.app\//.test(relay?.root ?? "")) return APP_IS_OPEN;
  if (await mayBeOnTheLine(dataDir)) return ON_THE_LINE;
  if (fs.existsSync(dataDir) && howItStands(dataDir).isOn) switchOff(dataDir);
  const desk = deskAtWork(dataDir);
  tellToEnd(desk);
  if (wasAwake) tellToEnd(relay?.pid);
  const sleeps = await until(async () => (await lookAt(relay?.url)) === undefined && deskAtWork(dataDir) === undefined, LONGEST_GOODBYE_MS);
  return sleeps ? { ok: true, gives: { wasAwake: wasAwake || desk !== undefined } } : STILL_AWAKE;
}

function appsOf({ rootDir, entry, home }: WayOut) {
  const skill = ["skills/bluebox/SKILL.md", "SKILL.md"].map((place) => path.join(rootDir, place)).find((place) => fs.existsSync(place));
  return createAiApps({ entry, skill, ...(home === undefined ? {} : { home }) });
}

async function connected(way: WayOut): Promise<readonly { readonly app: string; readonly name: string }[]> {
  const answer = await appsOf(way).answer("GET", undefined);
  return answer.ok ? answer.gives.apps.filter(({ isConnected }) => isConnected) : [];
}

function partsOfTheProgram({ rootDir, home = os.homedir() }: WayOut): readonly string[] {
  const root = fs.realpathSync(rootDir);
  const folder = path.dirname(root);
  const isInstalled = INSTALLED.test(path.basename(root)) && fs.existsSync(path.join(folder, "current"));
  const command = path.join(home, ".local/bin/bluebox");
  const isOurs = (readTextIfExists(command) ?? "").includes("packages/cli/src/main.ts");
  return [...(isInstalled ? fs.readdirSync(folder).filter((name) => PARTS_OF_THE_PROGRAM.test(name)).map((name) => path.join(folder, name)) : []), ...(isInstalled && isOurs ? [command] : [])];
}

function dataOf(dataDir: string): readonly string[] {
  return /bluebox/i.test(path.basename(dataDir)) && OUR_DATA.some((name) => fs.existsSync(path.join(dataDir, name))) ? [dataDir] : [];
}

async function look(way: WayOut): Promise<Footprint> {
  const { dataDir, home = os.homedir(), soundPart = SOUND_PART } = way;
  const data = dataOf(dataDir);
  const calls = !fs.existsSync(path.join(dataDir, A_DATABASE)) ? 0 : await withBlueboxStore(dataDir, async (store) => (await Effect.runPromise(store.listAllCalls())).length);
  const isSignedIn = hasSavedKey(dataDir);
  const stands = (place: string) => fs.existsSync(place);
  const app = [path.join(home, "Applications/Bluebox.app"), "/Applications/Bluebox.app"].find(stands);
  return {
    calls,
    agents: (await connected(way)).map(({ name }) => name),
    folders: [...data, ...partsOfTheProgram(way)],
    stays: [
      ...(isSignedIn ? [ACCOUNT_STAYS] : []),
      ...(stands(soundPart) ? [SOUND_PART_STAYS] : []),
      ...(stands(path.join(dataDir, "BlueboxHelper.app")) ? [LISTS_STAY] : []),
      ...(app === undefined ? [] : [`The Bluebox app stays. Move it to the Trash: ${app}`]),
    ],
    isSignedIn,
  };
}

async function takeBackFromTheAgents(way: WayOut): Promise<{ readonly agents: readonly string[]; readonly plugins: readonly string[] }> {
  const before = await connected(way);
  const apps = appsOf(way);
  for (const { app } of before) await apps.answer("DELETE", { app }).catch(() => undefined);
  const still = new Set((await connected(way)).map(({ app }) => app));
  return { agents: before.filter(({ app }) => !still.has(app)).map(({ name }) => name), plugins: before.filter(({ app }) => still.has(app)).map(({ name }) => name) };
}

function takeAway(places: readonly string[]): readonly string[] {
  for (const place of places) fs.rmSync(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  for (const folder of new Set(places.map((place) => path.dirname(place)))) if (path.basename(folder) === "bluebox" && fs.existsSync(folder) && fs.readdirSync(folder).length === 0) fs.rmdirSync(folder);
  return places.filter((place) => fs.existsSync(place));
}

export interface Gone extends Footprint {
  readonly isGone: boolean;
  readonly plugins: readonly string[];
  readonly left: readonly string[];
}

export async function wayOut(way: WayOut, saidYes: boolean): Promise<HomeAnswer<Gone>> {
  const asked = AgentRules.wayOut(saidYes, await mayBeOnTheLine(way.dataDir));
  if (asked === "WaitForTheLine") return ON_THE_LINE;
  const seen = await look(way);
  if (asked === "SayWhatGoes") return { ok: true, gives: { ...seen, isGone: false, plugins: [], left: seen.folders } };
  const sleeps = await goToSleep(way.dataDir);
  if (!sleeps.ok) return sleeps;
  const { agents, plugins } = await takeBackFromTheAgents(way);
  const left = takeAway(seen.folders);
  const isAwake = (await lookAt(readRelay(way.dataDir)?.url)) !== undefined;
  return { ok: true, gives: { ...seen, agents, plugins, left, isGone: AgentRules.saysThatItIsGone(isAwake, left.length > 0) } };
}
