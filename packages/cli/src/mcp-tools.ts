// spec/core/agents.md, "Story: Have my AI agent make calls for me"
import { makeBlueboxRuntimeMcpLayer } from "@bluebox/mcp";
import { callsOfTheOpenBluebox } from "./app-calls.ts";
import { createLiveCallBrain } from "./commands/brain.ts";
import { approvalDeskOf, createCliTransports, createCliVoiceClient, withBlueboxStore } from "./context.ts";
import { connectToRelay } from "./relay.ts";
import type { CliContext } from "./runner.ts";

interface Wanted {
  readonly dataDir: string;
  readonly ctx: CliContext;
  readonly local: boolean;
  readonly voicePort?: number;
  readonly testMode?: boolean;
}

export function withMcpTools<A>({ dataDir, ctx, local, voicePort, testMode }: Wanted, use: (layer: ReturnType<typeof makeBlueboxRuntimeMcpLayer>) => Promise<A>): Promise<A> {
  return withBlueboxStore(dataDir, async (store) => {
    const voiceClient = createCliVoiceClient({ dataDir, local, ...(voicePort === undefined ? {} : { voicePort }), ...(testMode === undefined ? {} : { testMode }) });
    return use(
      makeBlueboxRuntimeMcpLayer({
        store,
        voiceClient,
        relayHub: connectToRelay(dataDir),
        appCalls: callsOfTheOpenBluebox(dataDir, ctx.rootDir),
        brain: await createLiveCallBrain({ dataDir, local }),
        approvals: approvalDeskOf(ctx, store),
        transports: createCliTransports(dataDir, voiceClient),
      }),
    );
  });
}
