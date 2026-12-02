import { cn, focusRing } from "@repo/ui";
import { useState } from "react";
import { BlueboxMark } from "./shared.tsx";

type PreviewPostureId = "LocalSafe" | "Supervised" | "LiveAutonomous";

const WAVE_ROWS: readonly (readonly (0 | 1 | 2 | 3)[])[] = [
  [0, 0, 1, 0, 1, 2, 1, 0, 2, 3, 2, 1, 0, 1, 2, 1, 0, 0],
  [0, 1, 2, 1, 2, 3, 2, 1, 2, 3, 2, 2, 1, 2, 3, 2, 1, 0],
  [1, 2, 3, 2, 3, 3, 2, 2, 3, 3, 3, 2, 2, 3, 3, 2, 2, 1],
  [0, 1, 2, 1, 2, 2, 1, 1, 2, 3, 2, 1, 1, 2, 2, 1, 1, 0],
  [0, 0, 1, 0, 1, 1, 0, 0, 1, 2, 1, 0, 0, 1, 1, 0, 0, 0],
];

const ENGINE_CHIPS = ["Paradee-8M", "Phonon-2 MLX", "Kokoro-82M", "Cartesia API"] as const;

const POSTURE_MODES: readonly {
  readonly id: PreviewPostureId;
  readonly label: string;
  readonly dotClass: string;
  readonly badge: string;
  readonly summary: string;
}[] = [
  {
    id: "LocalSafe",
    label: "LocalSafe",
    dotClass: "bg-ok",
    badge: "Rehearsal",
    summary: "Local voice & call rehearsal only. Outbound phone dialing stays hard-blocked.",
  },
  {
    id: "Supervised",
    label: "Supervised",
    dotClass: "bg-warn",
    badge: "Human gate",
    summary: "Allowlisted destinations require your explicit approval click before dialing.",
  },
  {
    id: "LiveAutonomous",
    label: "LiveAutonomous",
    dotClass: "bg-info",
    badge: "Allowlist",
    summary: "Trusted allowlisted numbers dial smoothly while the hardware kill switch is clear.",
  },
];

function MacTileHeader({
  title,
  rightSlot,
}: {
  readonly title: string;
  readonly rightSlot?: React.ReactNode;
}) {
  return (
    <div data-mac="titlebar">
      <div aria-hidden="true" data-mac="stripes" />
      <span aria-hidden="true" data-mac="win-box" />
      <span data-mac="title-pill" className="truncate font-mono text-xs font-bold text-foreground">
        {title}
      </span>
      <span className="relative z-10 bg-card pl-1.5">{rightSlot ?? <span aria-hidden="true" data-mac="win-box" />}</span>
    </div>
  );
}

function DuplexConnector({ toneClass }: { readonly toneClass: string }) {
  return (
    <>
      <svg aria-hidden="true" viewBox="0 0 24 28" className={cn("h-6 w-6 sm:hidden", toneClass)}>
        <line x1="12" y1="2" x2="12" y2="26" stroke="currentColor" strokeWidth="2" data-bbx="mesh" />
      </svg>
      <svg
        aria-hidden="true"
        viewBox="0 0 140 24"
        className={cn("hidden h-6 flex-1 sm:block", toneClass)}
        preserveAspectRatio="none"
      >
        <line
          x1="4"
          y1="12"
          x2="136"
          y2="12"
          stroke="currentColor"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          data-bbx="mesh"
        />
      </svg>
    </>
  );
}

function VoiceEngineCard() {
  return (
    <article data-bbx="bento" className="flex flex-col rounded-sm lg:col-span-7">
      <MacTileHeader
        title="01 · Sub-60ms Local Voice"
        rightSlot={
          <span className="inline-flex shrink-0 items-center gap-1 border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-bold text-ok">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-ok" />
            100% Local
          </span>
        }
      />

      <div className="flex flex-1 flex-col justify-between gap-5 p-5">
        <div className="flex flex-col gap-3 border border-border bg-background p-3.5">
          <div
            aria-hidden="true"
            className="grid gap-1"
            style={{ gridTemplateColumns: "repeat(18, minmax(0, 1fr))" }}
          >
            {WAVE_ROWS.flatMap((row, rIdx) =>
              row.map((level, cIdx) => (
                <span
                  key={`${String(rIdx)}-${String(cIdx)}`}
                  data-wave={String(level)}
                  className="aspect-square w-full"
                />
              )),
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {ENGINE_CHIPS.map((chip) => (
                <span
                  key={chip}
                  className="border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground"
                >
                  {chip}
                </span>
              ))}
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs font-bold text-foreground">
              <span aria-hidden="true" className="text-muted-foreground">
                →
              </span>
              <span className="border border-border bg-info px-1.5 py-0.5 text-primary-foreground">b</span>
              <span>Voice</span>
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <h2 className="text-base font-bold tracking-tight text-foreground">
            Drop-in Cartesia API. Zero cloud bills.
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Synthesize natural speech in 51ms and transcribe in 39ms locally on Apple Silicon — swap one base URL and
            every voice agent runs free.
          </p>
        </div>
      </div>
    </article>
  );
}

function AirgapCard() {
  const [selectedPosture, setSelectedPosture] = useState<PreviewPostureId>("Supervised");
  const active = POSTURE_MODES.find((m) => m.id === selectedPosture) ?? POSTURE_MODES[1];

  return (
    <article data-bbx="bento" className="flex flex-col rounded-sm lg:col-span-5">
      <MacTileHeader
        title="02 · Human Airgap"
        rightSlot={
          <a
            href="https://github.com/NubsCarson/bluebox#formal-verification"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground hover:bg-foreground hover:text-background",
              focusRing,
            )}
          >
            186/186 ↗
          </a>
        }
      />

      <div className="flex flex-1 flex-col justify-between gap-5 p-5">
        <div className="flex flex-col gap-3 border border-border bg-background p-3.5">
          <div role="group" aria-label="Preview safety posture dial" className="flex flex-wrap items-center gap-1.5">
            {POSTURE_MODES.map((mode) => {
              const isSelected = mode.id === selectedPosture;
              return (
                <button
                  key={mode.id}
                  type="button"
                  data-bbx="press"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedPosture(mode.id)}
                  className={cn(
                    "inline-flex flex-1 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-sm border border-border px-2 py-1.5 font-mono text-[11px] font-bold transition-colors",
                    focusRing,
                    isSelected
                      ? "bg-foreground text-background"
                      : "bg-card text-foreground hover:bg-secondary",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn("size-1.5 shrink-0 rounded-full", isSelected ? "bg-background" : mode.dotClass)}
                  />
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex min-h-14 items-center justify-between gap-3 border border-border bg-card px-3 py-2">
            <p className="text-xs leading-relaxed text-muted-foreground">{active.summary}</p>
            <span className="shrink-0 border border-border bg-secondary px-2 py-0.5 font-mono text-[11px] font-bold text-foreground">
              {active.badge}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground">
            <span>API keys stay airgapped</span>
            <span className="font-bold text-destructive">1-click Kill Switch</span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <h2 className="text-base font-bold tracking-tight text-foreground">Your line. Your kill switch.</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Dialing postures, destination allowlists, and recording consent are formally proved — agents never touch raw
            keys.
          </p>
        </div>
      </div>
    </article>
  );
}

function MacPhoneCard() {
  return (
    <article data-bbx="bento" className="flex flex-col rounded-sm lg:col-span-8">
      <MacTileHeader
        title="03 · Personal Mac Phone"
        rightSlot={
          <span className="border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground">
            0 carrier fees
          </span>
        }
      />

      <div className="flex flex-1 flex-col justify-between gap-5 p-5">
        <div className="relative flex flex-col items-center justify-between gap-2 border border-border bg-background px-4 py-4 sm:flex-row sm:gap-3">
          <div className="flex w-full max-w-56 shrink-0 items-center gap-2.5 border border-border bg-card px-3 py-2 shadow-sm sm:w-auto sm:max-w-none">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-ok" />
            <div className="flex flex-col text-left whitespace-nowrap">
              <span className="font-mono text-xs font-bold text-foreground">iPhone Continuity</span>
              <span className="font-mono text-[11px] text-muted-foreground">Your number</span>
            </div>
          </div>

          <DuplexConnector toneClass="text-info" />

          <div className="flex w-full max-w-56 shrink-0 items-center gap-2.5 border-2 border-info bg-card px-3 py-2 shadow-sm sm:w-auto sm:max-w-none">
            <span className="border border-border bg-info px-1.5 py-0.5 font-mono text-xs font-bold text-primary-foreground">
              b
            </span>
            <div className="flex flex-col text-left whitespace-nowrap">
              <span className="font-mono text-xs font-bold text-foreground">Mac CoreAudio</span>
              <span className="font-mono text-[11px] text-muted-foreground">Exclusive lease</span>
            </div>
          </div>

          <DuplexConnector toneClass="text-ok" />

          <div className="flex w-full max-w-56 shrink-0 items-center gap-2.5 border border-border bg-card px-3 py-2 shadow-sm sm:w-auto sm:max-w-none">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-foreground" />
            <div className="flex flex-col text-left whitespace-nowrap">
              <span className="font-mono text-xs font-bold text-foreground">ElizaOS v4 / Agent</span>
              <span className="font-mono text-[11px] text-muted-foreground">MCP · Relay</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <h2 className="text-base font-bold tracking-tight text-foreground">Your Mac becomes an AI phone.</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Bridge real phone calls through iPhone Continuity with an exclusive CoreAudio lease, live chat-relay, and
            consent-gated recording.
          </p>
        </div>
      </div>
    </article>
  );
}

function OpenSourceTile() {
  return (
    <a
      href="https://github.com/NubsCarson/bluebox"
      target="_blank"
      rel="noopener noreferrer"
      data-bbx="bento"
      className={cn(
        "group flex flex-col rounded-sm text-left transition-colors hover:bg-secondary lg:col-span-4",
        focusRing,
      )}
    >
      <MacTileHeader
        title="04 · Source.dsk"
        rightSlot={
          <span className="border border-border bg-info px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary-foreground">
            MIT
          </span>
        }
      />

      <div className="flex flex-1 flex-col justify-between gap-5 p-5">
        <div className="flex items-center justify-between gap-2">
          <BlueboxMark className="size-10" />
          <span aria-hidden="true" className="font-mono text-lg font-bold text-foreground">
            ↗
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="font-mono text-xs text-muted-foreground">github.com/NubsCarson/bluebox</div>
          <h2 className="text-base font-bold tracking-tight text-foreground">Free. Yours forever.</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            No voice minutes, no seat taxes, no lock-in. Runs on your own hardware and stays 100% open source.
          </p>
        </div>
      </div>
    </a>
  );
}

export function BentoShowcase() {
  return (
    <section
      id="capabilities"
      aria-label="Core capabilities"
      className="grid w-full scroll-mt-14 grid-cols-1 gap-5 text-left lg:grid-cols-12"
    >
      <VoiceEngineCard />
      <AirgapCard />
      <MacPhoneCard />
      <OpenSourceTile />
    </section>
  );
}
