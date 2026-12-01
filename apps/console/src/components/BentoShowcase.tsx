import { cn, focusRing } from "@repo/ui";
import { useState } from "react";
import { BlueboxMark, trackSpotlight } from "./shared.tsx";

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
    <article
      data-bbx="bento"
      onPointerMove={trackSpotlight}
      className="flex flex-col justify-between gap-6 rounded-xl border border-border p-6 lg:col-span-7"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs tracking-wider text-muted-foreground">01 · SUB-60MS LOCAL VOICE</span>
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-ok/30 bg-ok/10 px-2.5 py-0.5 font-mono text-xs text-ok">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-ok" />
            100% Local
          </span>
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-border bg-background/80 p-4">
          <div
            aria-hidden="true"
            className="grid gap-1.5"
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

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {ENGINE_CHIPS.map((chip) => (
                <span
                  key={chip}
                  className="rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                >
                  {chip}
                </span>
              ))}
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs text-foreground">
              <span aria-hidden="true" className="text-muted-foreground">
                →
              </span>
              <span className="rounded-md bg-info px-1.5 py-0.5 font-bold text-background">b</span>
              <span>Voice</span>
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          Drop-in Cartesia API. Zero cloud bills.
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Synthesize natural speech in 51ms and transcribe in 39ms locally on Apple Silicon — swap one base URL and
          every voice agent runs free.
        </p>
      </div>
    </article>
  );
}

function AirgapCard() {
  const [selectedPosture, setSelectedPosture] = useState<PreviewPostureId>("Supervised");
  const active = POSTURE_MODES.find((m) => m.id === selectedPosture) ?? POSTURE_MODES[1];

  return (
    <article
      data-bbx="bento"
      onPointerMove={trackSpotlight}
      className="flex flex-col justify-between gap-6 rounded-xl border border-border p-6 lg:col-span-5"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 120 120"
        className="pointer-events-none absolute -right-6 -bottom-6 size-40 rotate-12 text-foreground opacity-[0.04]"
      >
        <path
          d="M60 10L104 26V58C104 86 85 104 60 112C35 104 16 86 16 58V26L60 10Z"
          fill="currentColor"
        />
      </svg>

      <div className="relative flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs tracking-wider text-muted-foreground">02 · HUMAN AIRGAP</span>
          <a
            href="https://github.com/NubsCarson/bluebox#formal-verification"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "rounded-full border border-border bg-secondary px-2.5 py-0.5 font-mono text-xs text-foreground transition-colors hover:border-foreground/50",
              focusRing,
            )}
          >
            186/186 Proved ↗
          </a>
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-border bg-background/80 p-3.5">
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
                    "inline-flex flex-1 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1.5 text-[11px] font-semibold tracking-tight transition-colors",
                    focusRing,
                    isSelected
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-card text-muted-foreground hover:border-foreground/40 hover:text-foreground",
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

          <div className="flex min-h-14 items-center justify-between gap-3 rounded-md border border-border/70 bg-card/80 px-3 py-2.5">
            <p className="text-xs leading-relaxed text-muted-foreground">{active.summary}</p>
            <span className="shrink-0 rounded-md bg-secondary px-2 py-0.5 font-mono text-xs text-foreground">
              {active.badge}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground">
            <span>API keys stay airgapped</span>
            <span className="text-destructive">1-click Kill Switch</span>
          </div>
        </div>
      </div>

      <div className="relative flex flex-col gap-1.5">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">Your line. Your kill switch.</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Dialing postures, destination allowlists, and recording consent are formally proved — agents never touch raw
          keys.
        </p>
      </div>
    </article>
  );
}

function MacPhoneCard() {
  return (
    <article
      data-bbx="bento"
      onPointerMove={trackSpotlight}
      className="flex flex-col justify-between gap-6 rounded-xl border border-border p-6 lg:col-span-8"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs tracking-wider text-muted-foreground">03 · PERSONAL MAC PHONE</span>
          <span className="font-mono text-xs text-muted-foreground">Zero carrier fees</span>
        </div>

        <div className="relative flex flex-col items-center justify-between gap-2 rounded-lg border border-border bg-background/80 px-4 py-5 sm:flex-row sm:gap-3">
          <div className="flex w-full max-w-56 shrink-0 items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 sm:w-auto sm:max-w-none">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-ok" />
            <div className="flex flex-col text-left whitespace-nowrap">
              <span className="text-xs font-semibold text-foreground">iPhone Continuity</span>
              <span className="font-mono text-xs text-muted-foreground">Your number</span>
            </div>
          </div>

          <DuplexConnector toneClass="text-info" />

          <div className="flex w-full max-w-56 shrink-0 items-center gap-2.5 rounded-lg border border-info/50 bg-card px-3 py-2.5 sm:w-auto sm:max-w-none">
            <span className="rounded-md bg-info px-1.5 py-0.5 font-mono text-xs font-bold text-background">
              b
            </span>
            <div className="flex flex-col text-left whitespace-nowrap">
              <span className="text-xs font-semibold text-foreground">Mac CoreAudio</span>
              <span className="font-mono text-xs text-muted-foreground">Exclusive lease</span>
            </div>
          </div>

          <DuplexConnector toneClass="text-ok" />

          <div className="flex w-full max-w-56 shrink-0 items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 sm:w-auto sm:max-w-none">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-foreground/70" />
            <div className="flex flex-col text-left whitespace-nowrap">
              <span className="text-xs font-semibold text-foreground">ElizaOS v4 / Agent</span>
              <span className="font-mono text-xs text-muted-foreground">MCP · Relay</span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">Your Mac becomes an AI phone.</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Bridge real phone calls through iPhone Continuity with an exclusive CoreAudio lease, live chat-relay, and
          consent-gated recording.
        </p>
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
      onPointerMove={trackSpotlight}
      className={cn(
        "group flex flex-col justify-between gap-6 rounded-xl border border-border p-6 text-left lg:col-span-4",
        focusRing,
      )}
    >
      <BlueboxMark className="pointer-events-none absolute -right-5 -bottom-5 size-40 -rotate-12 opacity-[0.08] saturate-0 transition-transform duration-300 group-hover:scale-105" />

      <div className="relative flex items-center justify-between gap-2">
        <span className="rounded-full border border-border bg-secondary px-2.5 py-0.5 font-mono text-xs text-foreground">
          100% MIT
        </span>
        <span
          aria-hidden="true"
          className="font-mono text-base text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
        >
          ↗
        </span>
      </div>

      <div className="relative flex flex-col gap-1.5">
        <div className="font-mono text-xs text-muted-foreground">github.com/NubsCarson/bluebox</div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">Free. Yours forever.</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          No voice minutes, no seat taxes, no lock-in. Runs on your own hardware and stays 100% open source.
        </p>
      </div>
    </a>
  );
}

export function BentoShowcase() {
  return (
    <section aria-label="Core capabilities" className="grid w-full grid-cols-1 gap-4 text-left lg:grid-cols-12">
      <VoiceEngineCard />
      <AirgapCard />
      <MacPhoneCard />
      <OpenSourceTile />
    </section>
  );
}
