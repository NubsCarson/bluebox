import {
  openBlueboxStore,
  resolveDataDir,
  type BlueboxStoreHandle,
} from "@bluebox/phone";
import {
  DEFAULT_VOICE_DAEMON_HOST,
  DEFAULT_VOICE_DAEMON_PORT,
  createVoiceClient,
  type VoiceClient,
} from "@bluebox/voice";
import { Effect } from "effect";

export { resolveDataDir };

export async function withBlueboxStore<A>(
  dataDir: string,
  fn: (store: BlueboxStoreHandle) => Promise<A>,
): Promise<A> {
  const store = await Effect.runPromise(
    openBlueboxStore({ dataDir, seedDefaultVoices: true }),
  );
  try {
    return await fn(store);
  } finally {
    await Effect.runPromise(store.close());
  }
}

export function createCliVoiceClient(options: {
  readonly dataDir: string;
  readonly voiceHost?: string;
  readonly voicePort?: number;
  readonly testMode?: boolean;
  readonly machine?: BlueboxStoreHandle["voiceMachine"];
}): VoiceClient {
  const testMode =
    options.testMode === true || process.env.BLUEBOX_VOICE_TEST_SYNTH === "1";
  const host = options.voiceHost ?? DEFAULT_VOICE_DAEMON_HOST;
  const port = options.voicePort ?? DEFAULT_VOICE_DAEMON_PORT;
  return createVoiceClient({
    mode: testMode ? "test" : "daemon",
    baseUrl: `http://${host}:${String(port)}`,
    dataDir: options.dataDir,
    ...(options.machine ? { machine: options.machine } : {}),
  });
}

export async function waitForShutdownSignal(watchStdinEof = false): Promise<void> {
  if (watchStdinEof && (process.stdin.readableEnded || process.stdin.destroyed)) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      process.off("SIGINT", done);
      process.off("SIGTERM", done);
      if (watchStdinEof) {
        process.stdin.off("end", done);
        process.stdin.off("close", done);
      }
      resolve();
    };
    process.on("SIGINT", done);
    process.on("SIGTERM", done);
    if (watchStdinEof) {
      process.stdin.on("end", done);
      process.stdin.on("close", done);
      process.stdin.resume();
    }
  });
}
