import crypto from "node:crypto";
import { PUBLIC_URL } from "./cloud.ts";

export interface Device {
  readonly id: string;
  readonly add: (challenge: string, change?: Partial<Said>) => Readonly<Record<string, string>>;
  readonly sign: (challenge: string, count: number, change?: Partial<Said>) => Readonly<Record<string, string>>;
}

export interface Said {
  readonly origin: string;
  readonly type: string;
  readonly rpId: string;
  readonly flags: number;
}

export function newDevice(): Device {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = crypto.randomBytes(20);
  const spki = publicKey.export({ format: "der", type: "spki" });
  const count = (value: number) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE(value);
    return bytes;
  };
  const said = (challenge: string, type: string, change: Partial<Said>) => ({
    clientData: Buffer.from(JSON.stringify({ type, challenge, origin: PUBLIC_URL, crossOrigin: false, ...change })),
    rpIdHash: crypto.createHash("sha256").update(change.rpId ?? "localhost").digest(),
  });
  return {
    id: id.toString("base64url"),
    add: (challenge, change = {}) => {
      const { clientData, rpIdHash } = said(challenge, "webauthn.create", change);
      const length = Buffer.from([0, id.length]);
      const authenticator = Buffer.concat([rpIdHash, Buffer.from([change.flags ?? 0x45]), count(0), Buffer.alloc(16), length, id]);
      return {
        id: id.toString("base64url"),
        name: "My laptop",
        clientData: clientData.toString("base64url"),
        authenticatorData: authenticator.toString("base64url"),
        publicKey: spki.toString("base64url"),
      };
    },
    sign: (challenge, uses, change = {}) => {
      const { clientData, rpIdHash } = said(challenge, "webauthn.get", change);
      const authenticator = Buffer.concat([rpIdHash, Buffer.from([change.flags ?? 0x05]), count(uses)]);
      const signed = Buffer.concat([authenticator, crypto.createHash("sha256").update(clientData).digest()]);
      return {
        id: id.toString("base64url"),
        clientData: clientData.toString("base64url"),
        authenticatorData: authenticator.toString("base64url"),
        signature: crypto.sign("sha256", signed, privateKey).toString("base64url"),
      };
    },
  };
}
