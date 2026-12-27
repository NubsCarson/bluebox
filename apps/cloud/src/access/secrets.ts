import { randomOpaqueToken } from "@bluebox/mcp";

const CONNECT_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CONNECT_CODE = /^([A-Z2-9]{5})-?([A-Z2-9]{5})$/;

/** @throws {never} */
export function newId(start: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `${start}_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** @throws {never} */
export function newSecret(start = ""): string {
  return `${start}${randomOpaqueToken(32)}`;
}

/** @throws {never} */
export function newSignInCode(): string {
  const [drawn = 0] = crypto.getRandomValues(new Uint32Array(1));
  return String(drawn % 1_000_000).padStart(6, "0");
}

/** @throws {never} */
export function newConnectCode(): string {
  const letters = Array.from(crypto.getRandomValues(new Uint8Array(10)), (byte) => CONNECT_LETTERS.charAt(byte % 32));
  return `${letters.slice(0, 5).join("")}-${letters.slice(5).join("")}`;
}

/** @throws {never} */
export function readConnectCode(raw: string): string | undefined {
  const found = CONNECT_CODE.exec(raw.trim().toUpperCase());
  return found === null ? undefined : `${found[1] ?? ""}-${found[2] ?? ""}`;
}
