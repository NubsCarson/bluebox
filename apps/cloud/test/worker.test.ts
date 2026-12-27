// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Asked } from "../src/http.vibe";
import { readFields } from "../src/http.vibe";
import { hearStripe } from "../src/money/webhook.vibe";
import { OWNER_EMAIL, PUBLIC_URL, addAccount, codeOf, run, signIn, startCloud, type RunningCloud } from "./cloud.ts";

let cloud: RunningCloud;

beforeAll(async () => {
  cloud = await startCloud();
}, 60_000);

afterAll(() => cloud.close());

async function ask(
  path: string,
  init: { readonly method?: string; readonly headers?: Record<string, string>; readonly body?: string } = {},
): Promise<{ readonly status: number; readonly body: Readonly<Record<string, unknown>> }> {
  const response = await cloud.fetch(path, init);
  return { status: response.status, body: (await response.json()) as Readonly<Record<string, unknown>> };
}

describe("The hosted Worker before anybody opens it", () => {
  test("sells nothing and lets nobody in", async () => {
    const offer = await ask("/api/cloud/offer");
    expect(offer.status).toBe(200);
    expect(offer.body.signupsOpen).toBe(false);
    expect((offer.body.items as { readonly offered: boolean }[]).some((entry) => entry.offered)).toBe(false);
    const knock = async (path: string) => (await ask(path, { method: "POST", body: "{}" })).status;
    for (const path of ["/api/cloud/codes", "/v1/audio/speech", "/mcp/lnk_1", "/stripe/webhook"]) {
      expect(await knock(path), path).toBeGreaterThanOrEqual(400);
    }
    for (const path of ["/api/cloud/checkout", "/api/cloud/projects", "/api/cloud/desk/switch"]) {
      expect(await knock(path), path).toBe(401);
    }
    expect(await knock("/api/cloud/unknown")).toBe(404);
  });

  test("knows a signed-in person, refuses other sites and hides the owner's desk from everybody else", async () => {
    await addAccount(cloud.env, "acc_ann", "ann@example.com");
    await addAccount(cloud.env, "acc_owner", OWNER_EMAIL);
    const ann = await signIn(cloud.env, "acc_ann", "ann-session");
    const owner = await signIn(cloud.env, "acc_owner", "owner-session");
    const old = await signIn(cloud.env, "acc_ann", "old-session", 1);
    const get = async (headers: Record<string, string>, path: string) => (await ask(path, { headers })).body.error;
    const buy = async (headers: Record<string, string>) =>
      (await ask("/api/cloud/checkout", { method: "POST", body: "{}", headers: { ...ann, ...headers } })).body.error;

    expect(await get(old, "/api/cloud/wallet")).toBe("SIGN_IN");
    expect(await get({}, "/api/cloud/wallet")).toBe("SIGN_IN");
    expect(await get(ann, "/api/cloud/wallet")).not.toBe("SIGN_IN");
    expect(await get(ann, "/api/cloud/desk")).toBe("NOT_FOUND");
    expect(["SIGN_IN", "NOT_FOUND"]).not.toContain(await get(owner, "/api/cloud/desk"));
    expect(await buy({ origin: "https://evil.example", "x-bluebox": "1" })).toBe("NOT_ALLOWED");
    expect(await buy({ origin: PUBLIC_URL })).toBe("NOT_ALLOWED");
    expect(["SIGN_IN", "NOT_ALLOWED"]).not.toContain(await buy({ origin: PUBLIC_URL, "x-bluebox": "1" }));
  });
});

describe("A message that is too large", () => {
  function endless(): { readonly request: Request; readonly sent: () => number } {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(line) {
        sent += 10_000;
        line.enqueue(new Uint8Array(10_000).fill(32));
        if (sent >= 90_000_000) line.close();
      },
    });
    return { request: new Request(PUBLIC_URL, { method: "POST", body, duplex: "half" } as RequestInit), sent: () => sent };
  }

  test("is refused at the limit, not after all of it was read", async () => {
    const fields = endless();
    expect(await codeOf(readFields(fields.request))).toBe("TOO_LARGE");
    expect(fields.sent()).toBeLessThan(200_000);
    const event = endless();
    const asked = { request: event.request, env: { STRIPE_WEBHOOK_SECRET: "x" }, now: 1 } as unknown as Asked;
    expect(await codeOf(hearStripe(asked))).toBe("TOO_LARGE");
    expect(event.sent()).toBeLessThan(2_000_000);
    const small = new Request(PUBLIC_URL, { method: "POST", body: JSON.stringify({ email: "ann@example.com" }) });
    expect(await run(readFields(small))).toEqual({ email: "ann@example.com" });
  });
});
