// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot / An AI agent switches it on when the person says so, and only then"
import { isRecord, type PickUpView } from "@bluebox/core";
import type { BlueboxStoreHandle } from "@bluebox/phone";
import type { HomeAnswer } from "../home-calls.ts";
import { HostedTrouble } from "../hosted.ts";
import { ringsToday } from "./rings.ts";
import { goOnWaiting, howItStands, listTaken, switchOff, switchOn, takeOver, talkedToday, waitInTheBackground, type PickUpAsked } from "./switch.ts";
import { wishInWords } from "./wish.ts";

const NO_NAME = "Callers hear first whose phone it is, and Bluebox does not know the person's name yet. Ask for it, then do this again with name.";
const NOBODY_TALKS = { ok: false, error: "nobody_on_the_line", message: "Bluebox is not talking with anybody right now." } as const;

function textIn(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function textsIn(value: unknown): readonly string[] | undefined {
  return Array.isArray(value) ? value.filter((text) => typeof text === "string").map((text) => text.trim()).filter((text) => text !== "") : undefined;
}

function readAsked(asked: Readonly<Record<string, unknown>>): PickUpAsked {
  return {
    until: textIn(asked.until),
    rings: typeof asked.rings === "number" ? asked.rings : undefined,
    contacts: textIn(asked.contacts),
    ringThrough: textsIn(asked.ringThrough),
    strangers: textIn(asked.strangers),
    mayTell: textsIn(asked.mayTell),
    name: textIn(asked.name),
  };
}

async function switchItOn(dataDir: string, asked: PickUpAsked) {
  try {
    const switched = await switchOn(dataDir, asked);
    if (!switched.ok) return switched.error === "no_name" ? { ...switched, message: NO_NAME } : switched;
    return waitInTheBackground(dataDir);
  } catch (cause: unknown) {
    if (cause instanceof HostedTrouble) return { ok: false, error: cause.code, message: cause.message } as const;
    throw cause;
  }
}

export async function pickUpForAnAgent(store: BlueboxStoreHandle, given: unknown): Promise<HomeAnswer<PickUpView>> {
  const { dataDir } = store;
  const asked = isRecord(given) ? given : {};
  if (asked.change === "on") {
    const problem = await switchItOn(dataDir, readAsked(asked));
    if (problem !== undefined) return problem;
  }
  if (asked.change === "off") switchOff(dataDir);
  const gone = await goOnWaiting(dataDir);
  if (gone !== undefined) return gone;
  if (asked.change === "take_over" && (await takeOver(store)) === undefined) return NOBODY_TALKS;
  const stands = howItStands(dataDir);
  return { ok: true, gives: { isOn: stands.isOn, inWords: wishInWords(stands, Date.now(), await talkedToday(store), ringsToday(dataDir, Date.now()).length), messages: await listTaken(store) } };
}
