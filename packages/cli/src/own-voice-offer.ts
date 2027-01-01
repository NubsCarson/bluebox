// spec/core/agents.md, "Story: Have my AI agent make calls for me / The own voice is offered once, after the first good answer, and never again"
import path from "node:path";
import { AgentRules } from "@bluebox/core";
import { readTextIfExists, writePrivateFile } from "@bluebox/voice";
import { connectHosted, readHostedAccess } from "./hosted.ts";

const OFFERED_FILE = "own-voice-offered";

export async function offersTheOwnVoice(dataDir: string, gotAnAnswer: boolean): Promise<boolean> {
  const file = path.join(dataDir, OFFERED_FILE);
  const wasOffered = readTextIfExists(file) !== undefined;
  if (!AgentRules.offersTheOwnVoice(gotAnAnswer, true, false, wasOffered)) return false;
  const access = readHostedAccess(dataDir);
  if (access === undefined) return false;
  const service = connectHosted(access);
  try {
    const [voices, money] = await Promise.all([service.voices(), service.money()]);
    const hasOwnVoice = voices.some(({ kind }) => kind === "own");
    const offers = AgentRules.offersTheOwnVoice(gotAnAnswer, money?.hasPlan !== false, hasOwnVoice, wasOffered);
    if (offers) writePrivateFile(file, "yes\n");
    return offers;
  } catch {
    return false;
  } finally {
    service.close();
  }
}
