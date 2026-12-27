import { randomBytes } from "node:crypto";

export function randomOpaqueToken(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}

export function randomUserCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const raw = randomBytes(6);
  let out = "BLUE-";
  for (let i = 0; i < raw.length; i++) {
    out += alphabet.charAt((raw[i] ?? 0) % alphabet.length);
  }
  return out;
}

/** @throws {never} */
export function tryParseJsonRecord(raw: string): Readonly<Record<string, unknown>> | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return undefined;
    }
    return parsed as Readonly<Record<string, unknown>>;
  } catch {
    return undefined;
  }
}

export interface HttpResponseSpec {
  readonly status: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Uint8Array;
  readonly handled?: boolean;
}

/** @throws {never} */
export function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders?: Readonly<Record<string, string>>,
): HttpResponseSpec {
  return {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...(extraHeaders ?? {}),
    },
    body: JSON.stringify(body),
  };
}

/** @throws {never} */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
