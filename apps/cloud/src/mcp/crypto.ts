// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import crypto from "node:crypto";
import { base64UrlEncode } from "@bluebox/core";

export type OAuthSurface = "full" | "openai";

const OPENAI_REDIRECT_HOSTS: ReadonlySet<string> = new Set([
  "chatgpt.com",
  "chat.openai.com",
  "platform.openai.com",
  "openai.com",
]);

const PKCE_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;
const CIMD_MAX_BYTES = 16_384;
const CIMD_TIMEOUT_MS = 5_000;

/** @throws {never} */
export function randomOAuthToken(prefix: string, bytes = 24): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return `${prefix}${base64UrlEncode(buf)}`;
}

/** @throws {never} */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i % Math.max(1, b.length));
  }
  return diff === 0;
}

/** @throws {never} */
export function validPkceChallenge(raw: string): boolean {
  return PKCE_PATTERN.test(raw);
}

/** @throws {never} */
export function validPkceVerifier(raw: string): boolean {
  return PKCE_PATTERN.test(raw);
}

/** @throws {never} */
export function pkceS256(verifier: string): string {
  const digest = crypto.createHash("sha256").update(verifier, "utf8").digest();
  return base64UrlEncode(new Uint8Array(digest));
}

/** @throws {never} */
export function isLoopbackHost(hostname: string): boolean {
  const clean = hostname.toLowerCase();
  return clean === "localhost" || clean === "127.0.0.1" || clean === "[::1]";
}

/** @throws {never} */
export function isAllowedRedirectUri(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.hash !== "" || parsed.username !== "" || parsed.password !== "") return false;
    if (parsed.protocol === "https:") return parsed.hostname.length > 0;
    if (parsed.protocol === "http:") return isLoopbackHost(parsed.hostname);
    return false;
  } catch {
    return false;
  }
}

/** @throws {never} */
export function classifySurface(redirectUris: readonly string[]): OAuthSurface {
  for (const uri of redirectUris) {
    try {
      const host = new URL(uri).hostname.toLowerCase();
      if (OPENAI_REDIRECT_HOSTS.has(host) || host.endsWith(".openai.com") || host.endsWith(".chatgpt.com")) {
        return "openai";
      }
    } catch {
      continue;
    }
  }
  return "full";
}

/** @throws {never} */
export function normalizeResource(raw: string): string | undefined {
  try {
    const parsed = new URL(raw);
    if (parsed.hash !== "" || parsed.search !== "") return undefined;
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))) return undefined;
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return undefined;
  }
}

/** @throws {never} */
export function isCimdClientId(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.hash !== "" || parsed.search !== "" || parsed.username !== "" || parsed.password !== "") return false;
    if (parsed.pathname === "/" || parsed.pathname === "") return false;
    return parsed.protocol === "https:" || (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname));
  } catch {
    return false;
  }
}

export interface CimdDocument {
  readonly id: string;
  readonly name: string;
  readonly redirectUris: readonly string[];
  readonly authMethod: "none";
}

export async function fetchCimdDocument(
  clientId: string,
  fetcher: typeof fetch = fetch,
): Promise<CimdDocument | null> {
  if (!isCimdClientId(clientId)) return null;
  try {
    const response = await fetcher(clientId, {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(CIMD_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > CIMD_MAX_BYTES) return null;
    const doc = JSON.parse(new TextDecoder().decode(buf)) as Readonly<Record<string, unknown>>;
    if (doc.client_id !== clientId) return null;
    if (!Array.isArray(doc.redirect_uris) || doc.redirect_uris.length === 0) return null;
    const redirectUris = doc.redirect_uris.filter((item): item is string => typeof item === "string" && isAllowedRedirectUri(item));
    if (redirectUris.length !== doc.redirect_uris.length) return null;
    const rawAuth = doc.token_endpoint_auth_method;
    if (rawAuth !== undefined && rawAuth !== "none") return null;
    const name = typeof doc.client_name === "string" && doc.client_name.trim() !== "" ? doc.client_name.trim().slice(0, 80) : new URL(clientId).hostname;
    return { id: clientId, name, redirectUris, authMethod: "none" };
  } catch {
    return null;
  }
}

/** @throws {never} */
export function parseBasicAuth(header: string | null): { readonly clientId: string; readonly clientSecret: string } | undefined {
  if (header === null || !/^Basic\s+/i.test(header)) return undefined;
  try {
    const decoded = Buffer.from(header.replace(/^Basic\s+/i, "").trim(), "base64").toString("utf8");
    const splitAt = decoded.indexOf(":");
    if (splitAt <= 0) return undefined;
    return {
      clientId: decodeURIComponent(decoded.slice(0, splitAt)),
      clientSecret: decodeURIComponent(decoded.slice(splitAt + 1)),
    };
  } catch {
    return undefined;
  }
}

/** @throws {never} */
export function parseFormBody(raw: string): Readonly<Record<string, string>> {
  const params = new URLSearchParams(raw);
  const out: Record<string, string> = {};
  for (const [key, value] of params.entries()) {
    if (!(key in out)) out[key] = value;
  }
  return out;
}

/** @throws {never} */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  if (local.length <= 2) return `${local.slice(0, 1)}•••@${domain}`;
  return `${local.slice(0, 2)}•••@${domain}`;
}

/** @throws {never} */
export function encodeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "null";
  } catch {
    return "null";
  }
}

/** @throws {never} */
export function formatUsd(micros: number): string {
  const cents = Math.round(Math.max(0, micros) / 10_000);
  const whole = Math.floor(cents / 100);
  const frac = String(cents % 100).padStart(2, "0");
  return `${String(whole)}.${frac}`;
}

/** @throws {never} */
export function redirectResponse(location: string, cookies: readonly string[] = []): Response {
  const headers = new Headers({
    location,
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  });
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }
  return new Response(null, { status: 302, headers });
}
