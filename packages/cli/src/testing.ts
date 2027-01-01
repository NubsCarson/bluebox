import http from "node:http";
import { Socket } from "node:net";
import { createChatRelayHub, createTestApprovalDesk, type BlueboxStoreHandle, type PersonPrompt } from "@bluebox/phone";
import { Effect } from "effect";
import { createLiveConsoleApiHandler, loadConsoleKey } from "./console-api.ts";
import { createCliTransports, createCliVoiceClient } from "./context.ts";
import { runCliWithDesk, type RunCliOptions } from "./runner.ts";

export function runCliAsTestPerson(options: RunCliOptions, answer: PersonPrompt): Promise<number> {
  return runCliWithDesk(options, (stops) => createTestApprovalDesk(answer, stops));
}

export async function createTestConsole(
  store: BlueboxStoreHandle,
  answer: PersonPrompt,
  sessions: NonNullable<Parameters<typeof createLiveConsoleApiHandler>[0]["sessions"]>,
): Promise<(target: string, init?: { readonly method?: string; readonly body?: string }) => Promise<Response>> {
  const voiceClient = createCliVoiceClient({ dataDir: store.dataDir, testMode: true });
  const api = createLiveConsoleApiHandler({
    store,
    voiceClient,
    relayHub: await Effect.runPromise(createChatRelayHub()),
    approvals: createTestApprovalDesk(answer, store),
    transports: createCliTransports(store.dataDir, voiceClient),
    getBaseUrl: () => "http://127.0.0.1:4290",
    sessions: { route: () => Promise.resolve({ mode: "MacContinuity", missing: [] }), ...sessions },
  });
  return async (target, init = {}) => {
    const incoming = new http.IncomingMessage(new Socket());
    const answered = await api({
      method: init.method ?? "GET",
      url: target,
      pathname: target,
      headers: { host: "127.0.0.1:4290", "x-bluebox-console": loadConsoleKey(store.dataDir) },
      searchParams: {},
      rawBody: init.body ?? "",
      incoming,
      response: new http.ServerResponse(incoming),
    });
    return new Response(String(answered?.body ?? ""), { status: answered?.status ?? 404, headers: { "content-type": "application/json" } });
  };
}
