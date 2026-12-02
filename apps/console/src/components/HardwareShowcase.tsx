import { cn, focusRing } from "@repo/ui";
import { useRef, useState } from "react";
import { WOZ_1971_MF_KEYS, formatFreqs, playMfToneBurst, type MfKeySpec } from "./mfTone.ts";
import { MacWindow } from "./shared.tsx";

type HardwareViewMode = "photo" | "1bit" | "pcb";

const HUB_NODES: readonly {
  readonly label: string;
  readonly dotClass: string;
}[] = [
  { label: "Paradee-8M · 51ms", dotClass: "bg-info" },
  { label: "Phonon-2 · 39ms", dotClass: "bg-ok" },
  { label: "Kokoro-82M", dotClass: "bg-info" },
  { label: "Mac Phone", dotClass: "bg-ok" },
  { label: "ElizaOS v4", dotClass: "bg-warn" },
  { label: "Cartesia API", dotClass: "bg-foreground" },
  { label: "OAuth MCP", dotClass: "bg-info" },
  { label: "Nub Stack", dotClass: "bg-ok" },
];

const VIEW_MODES: readonly {
  readonly id: HardwareViewMode;
  readonly label: string;
  readonly caption: string;
}[] = [
  {
    id: "photo",
    label: "1971 Photo",
    caption: "1:1 Wozniak 1971–72 Blue Box · click any key directly on the hardware",
  },
  {
    id: "1bit",
    label: "1-Bit Mac",
    caption: "1984 Bill Atkinson error-diffusion 1-bit bitmap · keys stay live",
  },
  {
    id: "pcb",
    label: "Inside PCB",
    caption: "Hand-etched 1972 TTL logic board · 3.579 MHz quartz crystal · original taped warranty slip",
  },
];

function HardwareViewerColumn({
  viewMode,
  activeKeyId,
  onViewModeChange,
  onTriggerKey,
}: {
  readonly viewMode: HardwareViewMode;
  readonly activeKeyId: string | null;
  readonly onViewModeChange: (mode: HardwareViewMode) => void;
  readonly onTriggerKey: (key: MfKeySpec) => void;
}) {
  const activeViewMeta = VIEW_MODES.find((item) => item.id === viewMode) ?? VIEW_MODES[0];
  const currentImgSrc =
    viewMode === "photo"
      ? "/bluebox-hardware.png"
      : viewMode === "1bit"
        ? "/bluebox-hardware-1bit.png"
        : "/bluebox-pcb.png";

  const currentImgAlt =
    viewMode === "photo"
      ? "1:1 Steve Wozniak 1971 cobalt-blue digital Blue Box with drilled speaker grille, chrome toggle switch, 2600 Hz trunk key, and 4 by 3 ivory and charcoal MF keypad"
      : viewMode === "1bit"
        ? "1984 Macintosh Bill Atkinson 1-bit dithered bitmap of Steve Wozniak's 1971 Blue Box"
        : "Inside view of Steve Wozniak's 1972 Blue Box showing green hand-etched TTL PCB, 3.579 MHz crystal, 9V clip, speaker capsule, and taped paper slip reading He's got the whole world in his hands";

  return (
    <div className="flex flex-col gap-3 lg:col-span-6">
      <div
        role="tablist"
        aria-label="Hardware inspection views"
        className="grid grid-cols-3 border-2 border-border bg-secondary"
      >
        {VIEW_MODES.map((mode) => {
          const selected = viewMode === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onViewModeChange(mode.id)}
              className={cn(
                "cursor-pointer border-r border-border px-2 py-1.5 font-mono text-xs font-bold transition-colors last:border-r-0",
                focusRing,
                selected ? "bg-foreground text-background" : "bg-card text-foreground hover:bg-accent",
              )}
            >
              {mode.label}
            </button>
          );
        })}
      </div>

      <div data-mac="hw-frame" className="relative mx-auto aspect-square w-full max-w-md overflow-hidden bg-secondary">
        <img
          src={currentImgSrc}
          alt={currentImgAlt}
          width={800}
          height={800}
          data-mac={viewMode === "1bit" ? "pixelated" : undefined}
          className="size-full object-cover select-none"
        />

        {viewMode !== "pcb" ? (
          <div aria-label="Interactive 1971 Blue Box photo keys" className="absolute inset-0">
            {WOZ_1971_MF_KEYS.map((key) => (
              <button
                key={key.id}
                type="button"
                data-mac="photo-key"
                data-active={activeKeyId === key.id ? "true" : undefined}
                aria-label={`Press ${key.label} key (${formatFreqs(key.freqs)})`}
                title={`${key.label} · ${formatFreqs(key.freqs)} — ${key.desc}`}
                onClick={() => onTriggerKey(key)}
                style={{
                  left: `${String(key.leftPct)}%`,
                  top: `${String(key.topPct)}%`,
                  width: `${String(key.widthPct)}%`,
                  height: `${String(key.heightPct)}%`,
                }}
                className="absolute cursor-pointer rounded-sm"
              >
                <span className="sr-only">{key.label}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <p className="text-center font-mono text-[11px] text-muted-foreground">{activeViewMeta.caption}</p>
    </div>
  );
}

function MfTelemetryColumn({
  lastKey,
  activeKeyId,
  toneState,
  dialTape,
  onClearTape,
  onTriggerKey,
}: {
  readonly lastKey: MfKeySpec;
  readonly activeKeyId: string | null;
  readonly toneState: "idle" | "playing" | "unavailable";
  readonly dialTape: readonly string[];
  readonly onClearTape: () => void;
  readonly onTriggerKey: (key: MfKeySpec) => void;
}) {
  return (
    <div className="flex flex-col justify-between gap-4 lg:col-span-6">
      <div className="flex flex-col gap-3 border-2 border-border bg-background p-4">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-2 font-mono text-xs">
          <span className="font-bold text-foreground">MF SIGNAL MONITOR</span>
          <span className="inline-flex items-center gap-1.5 text-info">
            <span aria-hidden="true" className={cn("size-2 rounded-full", toneState === "playing" ? "bg-ok" : "bg-info")} />
            {toneState === "playing" ? "TRANSMITTING" : "STANDBY"}
          </span>
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <span className="rounded-sm border border-border bg-info px-2 py-0.5 font-mono text-sm font-extrabold text-primary-foreground">
              {lastKey.label}
            </span>
            <span className="font-mono text-base font-bold text-foreground">{formatFreqs(lastKey.freqs)}</span>
          </div>
          <span className="font-mono text-xs text-muted-foreground">{lastKey.desc}</span>
        </div>

        <div className="flex items-center justify-between gap-2 border border-border bg-card px-2.5 py-1.5 font-mono text-xs">
          <span className="truncate text-foreground">
            <span className="mr-2 text-muted-foreground">TAPE:</span>
            {dialTape.length > 0 ? dialTape.join(" · ") : "—"}
          </span>
          <button
            type="button"
            onClick={onClearTape}
            className={cn(
              "shrink-0 cursor-pointer border border-border bg-secondary px-1.5 py-0.5 text-[10px] font-bold text-foreground hover:bg-foreground hover:text-background",
              focusRing,
            )}
          >
            Clear
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 pt-1">
          {WOZ_1971_MF_KEYS.slice(1).map((key) => {
            const isLit = activeKeyId === key.id;
            return (
              <button
                key={`pad-${key.id}`}
                type="button"
                data-bbx="press"
                onClick={() => onTriggerKey(key)}
                className={cn(
                  "flex cursor-pointer items-center justify-between border border-border px-2.5 py-1.5 font-mono text-xs transition-colors",
                  focusRing,
                  isLit
                    ? "bg-info text-primary-foreground"
                    : key.accent === "charcoal"
                      ? "bg-secondary font-bold text-foreground hover:bg-foreground hover:text-background"
                      : "bg-card text-foreground hover:bg-foreground hover:text-background",
                )}
              >
                <span className="font-bold">{key.label}</span>
                <span className="text-[10px] opacity-75">{key.freqs.join("+")}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-2 border-border bg-background p-3.5">
        <div className="flex items-center justify-between font-mono text-[11px] font-bold text-muted-foreground">
          <span>ATTACHED LOCAL SUBSYSTEMS</span>
          <span>LOOPBACK · ZERO CLOUD</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {HUB_NODES.map((node) => (
            <div
              key={node.label}
              className="flex items-center gap-2 border border-border bg-card px-2.5 py-1.5 font-mono text-xs text-foreground shadow-sm"
            >
              <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", node.dotClass)} />
              <span className="truncate">{node.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function HardwareShowcase({ liveNodeDetected }: { readonly liveNodeDetected: boolean }) {
  const [viewMode, setViewMode] = useState<HardwareViewMode>("photo");
  const [activeKeyId, setActiveKeyId] = useState<string | null>(null);
  const [lastKey, setLastKey] = useState<MfKeySpec>(WOZ_1971_MF_KEYS[0]);
  const [dialTape, setDialTape] = useState<readonly string[]>(["2600", "KP"]);
  const [toneState, setToneState] = useState<"idle" | "playing" | "unavailable">("idle");
  const [speechState, setSpeechState] = useState<"idle" | "loading" | "playing" | "offline" | "error">("idle");
  const [speechNote, setSpeechNote] = useState("");

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const speechSeqRef = useRef(0);

  const releaseSpeechAudio = () => {
    if (audioRef.current !== null) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (audioUrlRef.current !== null && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  };

  const triggerMfKey = (key: MfKeySpec) => {
    setSpeechNote("");
    setLastKey(key);
    setActiveKeyId(key.id);
    setDialTape((prev) => [...prev.slice(-11), key.label]);

    const duration = key.id === "2600" ? 0.42 : 0.22;
    const started = playMfToneBurst(key.freqs, duration, () => {
      setToneState("idle");
      setActiveKeyId((curr) => (curr === key.id ? null : curr));
    });

    if (!started) {
      setToneState("unavailable");
      setActiveKeyId(null);
      return;
    }
    setToneState("playing");
  };

  const play2600Hz = () => {
    const trunkKey = WOZ_1971_MF_KEYS[0];
    if (trunkKey !== undefined) {
      triggerMfKey(trunkKey);
    }
  };

  const auditionParadee = async () => {
    speechSeqRef.current += 1;
    const seq = speechSeqRef.current;
    releaseSpeechAudio();
    if (toneState === "unavailable") {
      setToneState("idle");
    }

    if (!liveNodeDetected) {
      setSpeechState("offline");
      setSpeechNote("Start daemon to audition live");
      return;
    }

    setSpeechState("loading");
    setSpeechNote("Synthesizing af_heart…");

    try {
      const response = await fetch("/tts/bytes", {
        method: "POST",
        headers: { "content-type": "application/json", "X-Bluebox-Console": "1" },
        body: JSON.stringify({
          model_id: "paradee-8m",
          transcript: "Bluebox online. Sub-sixty millisecond local voice, zero cloud bills.",
          voice: { mode: "id", id: "af_heart" },
          output_format: { container: "wav", encoding: "pcm_s16le", sample_rate: 24000 },
        }),
      });
      if (seq !== speechSeqRef.current) return;
      if (!response.ok) {
        setSpeechState("error");
        setSpeechNote(`TTS returned HTTP ${String(response.status)}`);
        return;
      }
      const blob = await response.blob();
      if (seq !== speechSeqRef.current) return;
      if (typeof Audio === "undefined" || typeof URL.createObjectURL !== "function") {
        setSpeechState("playing");
        setSpeechNote(`Received ${String(blob.size)} bytes`);
        return;
      }
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      audioUrlRef.current = url;
      audio.addEventListener("ended", () => {
        if (seq === speechSeqRef.current) {
          releaseSpeechAudio();
          setSpeechState("idle");
          setSpeechNote("");
        }
      });
      audio.addEventListener("error", () => {
        if (seq === speechSeqRef.current) {
          releaseSpeechAudio();
          setSpeechState("error");
          setSpeechNote("Audio decode failed");
        }
      });
      setSpeechState("playing");
      setSpeechNote("Playing Paradee-8M · af_heart");
      await audio.play();
    } catch {
      if (seq !== speechSeqRef.current) return;
      releaseSpeechAudio();
      setSpeechState("error");
      setSpeechNote("Start daemon to audition live");
    }
  };

  return (
    <MacWindow
      id="demo"
      title="Wozniak 1971 Blue Box — Desk Accessory"
      ariaLabel="Woz 1971 hardware showcase"
      collapsible
      infoStrip={
        <>
          <span>CHM Artifact X727.86 · Bell R1 Multi-Frequency Synth · 3.579 MHz Digital Clock</span>
          <span>Click any key on the box to synthesize live MF tones</span>
        </>
      }
      bodyClassName="p-0"
    >
      <div className="grid grid-cols-1 gap-6 p-4 sm:p-6 lg:grid-cols-12">
        <HardwareViewerColumn
          viewMode={viewMode}
          activeKeyId={activeKeyId}
          onViewModeChange={setViewMode}
          onTriggerKey={triggerMfKey}
        />

        <MfTelemetryColumn
          lastKey={lastKey}
          activeKeyId={activeKeyId}
          toneState={toneState}
          dialTape={dialTape}
          onClearTape={() => setDialTape([])}
          onTriggerKey={triggerMfKey}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t-2 border-border bg-secondary px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-bbx="press"
            onClick={play2600Hz}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center gap-2 rounded-sm border-2 border-border px-3 font-mono text-xs font-bold shadow-sm transition-colors",
              focusRing,
              toneState === "playing" && activeKeyId === "2600"
                ? "bg-info text-primary-foreground"
                : "bg-card text-foreground hover:bg-info hover:text-primary-foreground",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 16 12" fill="none" className="h-3 w-4 stroke-current">
              <path
                d="M1 6H3.8L5.6 1.8L8.2 10.2L10.4 6H15"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>{toneState === "playing" && activeKeyId === "2600" ? "2600 Hz · Signaling" : "2600 Hz"}</span>
          </button>

          <button
            type="button"
            data-bbx="press"
            onClick={() => void auditionParadee()}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center gap-2 rounded-sm border-2 border-border px-3 font-mono text-xs font-bold shadow-sm transition-colors",
              focusRing,
              speechState === "playing"
                ? "bg-ok text-primary-foreground"
                : "bg-card text-foreground hover:bg-foreground hover:text-background",
            )}
          >
            <span
              aria-hidden="true"
              className={cn("size-2 rounded-full", liveNodeDetected ? "bg-ok" : "bg-muted-foreground")}
            />
            <span>
              {speechState === "loading"
                ? "Synthesizing…"
                : speechState === "playing"
                  ? "Playing Paradee-8M"
                  : "Hear Paradee-8M"}
            </span>
          </button>
        </div>

        <p role="status" className="font-mono text-xs text-muted-foreground">
          {toneState === "unavailable"
            ? "2600 Hz Web Audio burst requires a browser audio device"
            : speechNote !== ""
              ? speechNote
              : liveNodeDetected
                ? "Live daemon · POST /tts/bytes ready"
                : "Start daemon to audition live"}
        </p>
      </div>
    </MacWindow>
  );
}
