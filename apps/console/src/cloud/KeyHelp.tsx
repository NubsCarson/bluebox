// spec/cloud/voices.md, "Story: Speak with my own copied voice"
import { cn, focusRing } from "@repo/ui";
import { Command } from "./parts.tsx";
import { SPEECH_LIMITS } from "./words.ts";

export function CodeExamples({ origin }: { readonly origin: string }) {
  const key = '-H "Authorization: Bearer YOUR_KEY"';
  const json = '-H "Content-Type: application/json"';
  return (
    <div className="flex flex-col items-start gap-4">
      <p>
        Send your key with each request to <code className="font-mono text-sm wrap-anywhere">{origin}/v1</code>. Put your key in place of YOUR_KEY.
      </p>
      <Command name="Say something in your voice" text={`curl ${origin}/v1/audio/speech ${key} ${json} \\\n  -d '{"input": "Hello"}' -o hello.wav`} />
      <Command name="See your voices" text={`curl ${origin}/v1/voices ${key}`} />
      <Command name="Turn a sound file into text" text={`curl ${origin}/v1/audio/transcriptions ${key} -F file=@hello.wav`} />
      <p>
        Without <code className="font-mono text-sm">voice</code> your newest voice speaks. For sound that starts at once, add{" "}
        <code className="font-mono text-sm">&quot;response_format&quot;: &quot;pcm&quot;</code>: you get 16-bit mono at 24,000 samples a second. Programs written for
        Cartesia can use <code className="font-mono text-sm">/tts/bytes</code>.
      </p>
      <p>{SPEECH_LIMITS}</p>
    </div>
  );
}

export function KeyHelp({ open }: { readonly open: boolean }) {
  return (
    <details open={open} className="rounded-lg border border-border p-4">
      <summary className={cn("cursor-pointer rounded-md font-semibold", focusRing)}>How to use a key</summary>
      <div className="pt-4">
        <CodeExamples origin={window.location.origin} />
      </div>
    </details>
  );
}
