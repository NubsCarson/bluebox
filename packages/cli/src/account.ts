// spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"
import fs from "node:fs";
import path from "node:path";
import { CLOUD_ADDRESS, tryParseJsonRecord } from "@bluebox/core";
import { readTextIfExists, writePrivateFile } from "@bluebox/voice";
import { validateBrainUrl } from "./commands/brain.ts";
import { askCloud, isSafeCloudAddress } from "./link-client.ts";

const MODEL_FILE = "model.json";

export interface SavedModel {
  readonly url: string;
  readonly key: string;
  readonly model: string;
  readonly signedIn: boolean;
}

function withVersion(url: string): string {
  return url.endsWith("/v1") ? url : `${url}/v1`;
}

export function readModel(dataDir: string): SavedModel | undefined {
  const saved = tryParseJsonRecord(readTextIfExists(path.join(dataDir, MODEL_FILE)) ?? "");
  const checked = typeof saved?.url === "string" && typeof saved.key === "string" ? validateBrainUrl(saved.url) : undefined;
  if (saved === undefined || typeof saved.key !== "string" || !checked?.ok) {
    return undefined;
  }
  return {
    url: withVersion(checked.url),
    key: saved.key,
    model: typeof saved.model === "string" ? saved.model : "",
    signedIn: saved.signedIn === true,
  };
}

export function useSavedModel(dataDir: string): void {
  const saved = readModel(dataDir);
  if (saved === undefined || process.env.BLUEBOX_LLM_URL?.trim()) return;
  process.env.BLUEBOX_LLM_URL = saved.url;
  if (saved.key !== "") process.env.BLUEBOX_LLM_API_KEY = saved.key;
  if (saved.model !== "") process.env.BLUEBOX_LLM_MODEL = saved.model;
}

function keep(dataDir: string, model: SavedModel): void {
  writePrivateFile(path.join(dataDir, MODEL_FILE), `${JSON.stringify(model, undefined, 2)}\n`);
  process.env.BLUEBOX_LLM_URL = model.url;
  if (model.key === "") delete process.env.BLUEBOX_LLM_API_KEY;
  else process.env.BLUEBOX_LLM_API_KEY = model.key;
  if (model.model === "") delete process.env.BLUEBOX_LLM_MODEL;
  else process.env.BLUEBOX_LLM_MODEL = model.model;
}

export function forgetModel(dataDir: string): void {
  const saved = readModel(dataDir);
  fs.rmSync(path.join(dataDir, MODEL_FILE), { force: true });
  if (saved !== undefined && process.env.BLUEBOX_LLM_URL === saved.url) {
    delete process.env.BLUEBOX_LLM_URL;
    delete process.env.BLUEBOX_LLM_API_KEY;
    delete process.env.BLUEBOX_LLM_MODEL;
  }
}

export function saveOwnModel(dataDir: string, url: string, key: string, model: string): string {
  const checked = validateBrainUrl(url);
  if (!checked.ok) return checked.message;
  keep(dataDir, { url: withVersion(checked.url), key: key.trim(), model: model.trim(), signedIn: false });
  return "";
}

export async function signIn(dataDir: string, code: string, cloud = process.env.BLUEBOX_CLOUD?.trim() || CLOUD_ADDRESS): Promise<string> {
  const address = cloud.replace(/\/+$/, "");
  if (!isSafeCloudAddress(address)) return "The address of the hosted service must start with https://";
  const claimed = await askCloud(`${address}/api/cloud/keys/claim`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: code.trim() }),
  });
  if (!claimed.ok) {
    return claimed.code === "NOT_ALLOWED"
      ? "This code does not work. A code works once, for ten minutes. Make a new one on your account page."
      : claimed.why;
  }
  const key = claimed.body?.key;
  if (typeof key !== "string" || key === "") return "The hosted service gave an answer Bluebox does not understand. Nothing was saved.";
  keep(dataDir, { url: `${address}/v1`, key, model: "", signedIn: true });
  return "";
}
