// spec/console/index.md, "Story: Type words and hear them in my voice"
import { speaker, stopSound } from "../voice/speaker.ts";
import { useStore } from "../voice/store.ts";
import { PressButton, Problem } from "./parts.tsx";

export function PlayButton({
  what,
  strong = false,
  size = "md",
  play,
  onPress,
}: {
  readonly what: string;
  readonly strong?: boolean;
  readonly size?: "sm" | "md" | "lg";
  readonly play: string;
  readonly onPress: () => void;
}) {
  const now = useStore(speaker);
  const on = now.what === what;
  return (
    <>
      <PressButton strong={strong} size={size} onPress={on ? stopSound : onPress}>
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 fill-current">
          {on ? <rect x="3" y="3" width="10" height="10" rx="1.5" /> : <path d="M4 2.6v10.8c0 .6.7 1 1.2.7l8.4-5.4a.8.8 0 0 0 0-1.4L5.2 1.9A.8.8 0 0 0 4 2.6Z" />}
        </svg>
        {on ? "Stop" : play}
      </PressButton>
      {now.failed === what ? <Problem message="We could not play this. Check the sound on your device, then try again." /> : null}
    </>
  );
}
