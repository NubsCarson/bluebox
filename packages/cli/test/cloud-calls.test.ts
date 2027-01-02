// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test, vi } from "vitest";
import { CALLS_WITHOUT_A_MAC_ARE_OFF, endCloudCall, getCloudCallStatus, isCloudCallTerminal, sendCloudCallDtmf, startCloudCall } from "../src/cloud-calls.ts";
import { saveHostedKey } from "../src/hosted.ts";
import { invokeCli, withTmpDir } from "./harness.ts";
import { KEY as TEST_KEY } from "./cloud-rig.ts";

interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly auth: string;
  readonly body: unknown;
}

async function withMockCloud(
  handler: (req: RecordedRequest) => { readonly status: number; readonly body: unknown },
  use: (url: string, seen: readonly RecordedRequest[]) => Promise<void>,
): Promise<void> {
  const seen: RecordedRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const entry: RecordedRequest = {
        method: req.method ?? "GET",
        path: req.url ?? "/",
        auth: req.headers.authorization ?? "",
        body: raw === "" ? undefined : JSON.parse(raw),
      };
      seen.push(entry);
      const reply = handler(entry);
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    await use(`http://127.0.0.1:${String(port)}`, seen);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('universal Cloud Phone CLI & REST client (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
  test("places, polls, sends DTMF, and ends a Cloud Phone call over /v1/calls with Bearer auth using server wire contract", async () => {
    await withMockCloud(
      ({ method, path: route }) => {
        if (method === "POST" && route === "/v1/calls") {
          return { status: 201, body: { id: "cc_101", callId: "cc_101", to: "+14155550142", status: "ringing", task: "Ask hours" } };
        }
        if (method === "GET" && route === "/v1/calls/cc_101") {
          return {
            status: 200,
            body: {
              id: "cc_101",
              to: "+14155550142",
              status: "done",
              task: "Ask hours",
              result: "Open from 9 to 5.",
              turns: [{ who: "them", words: "We are open from 9 to 5." }],
            },
          };
        }
        if (method === "POST" && route === "/v1/calls/cc_101/dtmf") {
          return { status: 200, body: { ok: true } };
        }
        if (method === "POST" && route === "/v1/calls/cc_101/end") {
          return { status: 200, body: { ok: true } };
        }
        return { status: 404, body: { error: "NOT_FOUND" } };
      },
      async (url, seen) => {
        const access = { address: url, key: TEST_KEY };
        const started = await startCloudCall(access, { to: "+14155550142", objective: "Ask hours", callerName: "Dave", voiceId: "ready_skylar" });
        expect(started).toEqual({
          ok: true,
          gives: { callId: "cc_101", to: "+14155550142", status: "ringing", objective: "Ask hours" },
        });
        expect(seen[0]?.body).toEqual({
          to: "+14155550142",
          task: "Ask hours",
          voice: "ready_skylar",
          caller_name: "Dave",
        });
        const status = await getCloudCallStatus(access, "cc_101");
        expect(status).toMatchObject({
          ok: true,
          gives: {
            callId: "cc_101",
            status: "done",
            result: "Open from 9 to 5.",
            answer: "Open from 9 to 5.",
            outcome: "Open from 9 to 5.",
            turns: [{ speaker: "them", text: "We are open from 9 to 5." }],
          },
        });
        expect(isCloudCallTerminal("done")).toBe(true);
        expect(await sendCloudCallDtmf(access, "cc_101", "12#")).toEqual({ ok: true, gives: { callId: "cc_101", sent: "12#" } });
        expect(await sendCloudCallDtmf(access, "cc_101", "bad!")).toMatchObject({ ok: false, error: "INVALID_DIGITS" });
        expect(await endCloudCall(access, "cc_101")).toEqual({ ok: true, gives: { callId: "cc_101", status: "queued" } });
        expect(seen.map((req) => `${req.method} ${req.path}`)).toEqual([
          "POST /v1/calls",
          "GET /v1/calls/cc_101",
          "POST /v1/calls/cc_101/dtmf",
          "POST /v1/calls/cc_101/end",
        ]);
        expect(seen.every((req) => req.auth === `Bearer ${TEST_KEY}`)).toBe(true);
      },
    );
  });

  test("preserves 403 CALLER_ID_REQUIRED instead of misreporting a rejected API key", async () => {
    await withMockCloud(
      () => ({
        status: 403,
        body: { error: "CALLER_ID_REQUIRED", message: "Add a Bluebox number before placing calls." },
      }),
      async (url) => {
        const res = await startCloudCall({ address: url, key: TEST_KEY }, { to: "+14155550142", objective: "Ask hours" });
        expect(res).toEqual({
          ok: false,
          error: "CALLER_ID_REQUIRED",
          message: "Add a Bluebox number before placing calls.",
        });
      },
    );
  });

  test("returns a clean opening-soon message on 404 or 503 NOT_OPEN, and CLI --cloud routes live/status/dtmf/hangup cleanly", async () => {
    await withMockCloud(
      ({ method, path: route }) => {
        if (method === "POST" && route === "/v1/calls") {
          return { status: 503, body: { error: "NOT_OPEN", message: "Cloud calls are closed" } };
        }
        if (method === "GET" && route === "/v1/calls/cc_404") {
          return { status: 404, body: { error: "NOT_FOUND" } };
        }
        return { status: 404, body: {} };
      },
      async (url, seen) => {
        await withTmpDir(async (dir) => {
          saveHostedKey(dir, { address: url, key: TEST_KEY });
          const closed = await invokeCli([
            "call", "live", "--cloud", "--to", "+14155550142", "--objective", "Ask when they open", "--data-dir", dir, "--json",
          ]);
          expect(closed.code).toBe(1);
          expect(closed.json).toMatchObject({ ok: false, error: CALLS_WITHOUT_A_MAC_ARE_OFF, data: { error: "CLOUD_NOT_OPEN" } });

          const emergency = await invokeCli([
            "call", "live", "--cloud", "--to", "911", "--objective", "Help", "--data-dir", dir, "--json",
          ]);
          expect(emergency.code).toBe(1);
          expect(seen).toHaveLength(1);

          const notFound = await invokeCli(["call", "status", "cc_404", "--cloud", "--data-dir", dir, "--json"]);
          expect(notFound.code).toBe(1);
          expect(notFound.json).toMatchObject({ ok: false, error: CALLS_WITHOUT_A_MAC_ARE_OFF, data: { error: "CLOUD_NOT_OPEN" } });
        });
      },
    );
  });

  test("CLI call live/status/dtmf/hangup with --cloud succeeds end-to-end against mocked /v1/calls", async () => {
    await withMockCloud(
      ({ method, path: route }) => {
        if (method === "POST" && route === "/v1/calls") {
          return { status: 201, body: { callId: "cc_202", to: "+14155550199", status: "queued" } };
        }
        if (method === "GET" && route === "/v1/calls/cc_202") {
          return { status: 200, body: { callId: "cc_202", to: "+14155550199", status: "in_progress" } };
        }
        if (method === "POST" && route === "/v1/calls/cc_202/dtmf") {
          return { status: 200, body: { ok: true } };
        }
        if (method === "POST" && route === "/v1/calls/cc_202/end") {
          return { status: 200, body: { callId: "cc_202", status: "ended" } };
        }
        return { status: 404, body: {} };
      },
      async (url) => {
        await withTmpDir(async (dir) => {
          saveHostedKey(dir, { address: url, key: TEST_KEY });
          const live = await invokeCli([
            "call", "live", "--cloud", "--to", "415-555-0199", "--objective", "Ask if the order is ready", "--data-dir", dir, "--json",
          ]);
          expect(live.code).toBe(0);
          expect(live.json).toMatchObject({ ok: true, data: { transport: "cloud", callId: "cc_202", to: "+14155550199" } });

          const status = await invokeCli(["call", "status", "cc_202", "--cloud", "--data-dir", dir, "--json"]);
          expect(status.code).toBe(0);
          expect(status.json).toMatchObject({ ok: true, data: { transport: "cloud", callId: "cc_202", status: "in_progress" } });

          const dtmf = await invokeCli(["call", "dtmf", "cc_202", "1*", "--cloud", "--data-dir", dir, "--json"]);
          expect(dtmf.code).toBe(0);
          expect(dtmf.json).toMatchObject({ ok: true, data: { transport: "cloud", callId: "cc_202", sent: "1*" } });

          const hangup = await invokeCli(["call", "hangup", "cc_202", "--cloud", "--data-dir", dir, "--json"]);
          expect(hangup.code).toBe(0);
          expect(hangup.json).toMatchObject({ ok: true, data: { transport: "cloud", callId: "cc_202", status: "ended" } });
        });
      },
    );
  });
});
