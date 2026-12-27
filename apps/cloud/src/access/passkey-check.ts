import { createPublicKey, verify, type KeyObject } from "node:crypto";

/** @throws {never} */
function readPublicKey(spki: Uint8Array): KeyObject | undefined {
  try {
    const key = createPublicKey({ key: Buffer.from(spki), format: "der", type: "spki" });
    const details = key.asymmetricKeyDetails;
    const known =
      (key.asymmetricKeyType === "ec" && details?.namedCurve === "prime256v1") ||
      (key.asymmetricKeyType === "rsa" && (details?.modulusLength ?? 0) >= 2048);
    return known ? key : undefined;
  } catch {
    return undefined;
  }
}

/** @throws {never} */
export function isUsablePublicKey(spki: Uint8Array): boolean {
  return readPublicKey(spki) !== undefined;
}

/** @throws {never} */
export function signatureFits(spki: Uint8Array, signed: Uint8Array, signature: Uint8Array): boolean {
  const key = readPublicKey(spki);
  try {
    return key !== undefined && verify("sha256", signed, key, signature);
  } catch {
    return false;
  }
}
