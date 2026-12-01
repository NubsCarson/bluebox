import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface HttpTestResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly text: string;
}

export function makeTempBlueboxDir(prefix = "bluebox-mcp-test-"): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function removeTempBlueboxDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

export async function httpRequest(
  url: string,
  init?: {
    readonly method?: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly redirect?: "follow" | "manual";
  },
): Promise<HttpTestResponse> {
  const response = await fetch(url, {
    method: init?.method ?? "GET",
    ...(init?.headers !== undefined ? { headers: init.headers } : {}),
    ...(init?.body !== undefined ? { body: init.body } : {}),
    redirect: init?.redirect ?? "manual",
  });
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  const text = await response.text();
  return { status: response.status, headers, text };
}

export function parseJsonObject(raw: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Expected JSON object");
  }
  return parsed as Record<string, unknown>;
}

/** @throws {never} */
export function extractConsentCsrfToken(html: string): string {
  const match = /name="csrf_token"\s+value="([^"]+)"/i.exec(html);
  return match?.[1] ?? "";
}

export function inspectPersistedFile(
  dir: string,
  fileName: string,
): { readonly exists: boolean; readonly mode: number; readonly text: string } {
  const fullPath = path.join(dir, fileName);
  if (!fs.existsSync(fullPath)) {
    return { exists: false, mode: 0, text: "" };
  }
  const stat = fs.statSync(fullPath);
  return {
    exists: true,
    mode: stat.mode & 0o777,
    text: fs.readFileSync(fullPath, "utf8"),
  };
}
