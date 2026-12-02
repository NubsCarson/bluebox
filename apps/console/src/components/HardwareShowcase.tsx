import { cn, focusRing } from "@repo/ui";
import { useRef, useState } from "react";
import { WOZ_1971_MF_KEYS, formatFreqs, playMfToneBurst, type MfKeySpec } from "./mfTone.ts";
import { SystemWindow } from "./shared.tsx";

type HardwareViewMode = "photo" | "1bit" | "pcb";

const VIEW_MODES: readonly { readonly id: HardwareViewMode; readonly label: string }[] = [
  { id: "photo", label: "Photo" },
  { id: "1bit", label: "1-Bit" },
  { id: "pcb", label: "Inside" },
];

const QUICK_SPECS: readonly string[] = [
  "Paradee-8M · 51ms",
  "Phonon-2 · 39ms",
  "Mac Continuity",
  "ElizaOS v4 · MCP",
];

function HardwarePhoto({
  viewMode,
  activeKeyId,
  onTriggerKey,
}: {
  readonly viewMode: HardwareViewMode;
  readonly activeKeyId: string | null;
  readonly onTriggerKey: (key: MfKeySpec) => void;
}) {
  const src =
    viewMode === "photo"
      ? "/bluebox-hardware.png"
      : viewMode === "1bit"
        ? "/bluebox-hardware-1bit.png"
        : "/bluebox-pcb.png";

  const alt =
    viewMode === "photo"
      ? "1:1 Steve Wozniak 1971 Blue Box with 2600 Hz trunk key and 4 by 3 keypad"
      : viewMode === "1bit"
        ? "1984 Bill Atkinson 1-bit dithered Steve Wozniak 1971 Blue Box"
        : "Inside view of Steve Wozniak's 1972 Blue Box PCB with note He's got the whole world in his hands";

  return (
    <div data-sys="hw-frame" className="relative mx-auto aspect-square w-full max-w-sm overflow-hidden bg-secondary">
      <img
        src={src}
        alt={alt}
        width={800}
        height={800}
        data-sys={viewMode === "1bit" ? "pixelated" : undefined}
        className="size-full object-cover select-none"
      />
      {viewMode !== "pcb" ? (
        <div aria-label="1971 Blue Box keys" className="absolute inset-0">
          {WOZ_1971_MF_KEYS.map((key) => (
            <button
              key={key.id}
              type="button"
              data-sys="photo-key"
              data-active={activeKeyId === key.id ? "true" : undefined}
              aria-label={`Press ${key.label} (${formatFreqs(key.freqs)})`}
              title={`${key.label} · ${formatFreqs(key.freqs)}`}
              onClick={() => onTriggerKey(key)}
              style={{
                left: `${String(key.leftPct)}%`,
                top: `${String(key.topPct)}%`,
                width: `${String(key.widthPct)}%`,
                height: `${String(key.heightPct)}%`,
              }}
              className="absolute cursor-pointer"
            >
              <span className="sr-only">{key.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function HardwareShowcase({ liveNodeDetected }: { readonly liveNodeDetected: boolean }) {
  const [viewMode, setViewMode] = useState<HardwareViewMode>("photo");
  const [activeKeyId, setActiveKeyId] = useState<string | null>(null);
  const [lastKey, setLastKey] = useState<MfKeySpec>(WOZ_1971_MF_KEYS[0]);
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
    const started = playMfToneBurst(key.freqs, key.id === "2600" ? 0.42 : 0.22, () => {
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
    if (trunkKey !== undefined) triggerMfKey(trunkKey);
  };

  const auditionParadee = async () => {
    speechSeqRef.current += 1;
    const seq = speechSeqRef.current;
    releaseSpeechAudio();
    if (toneState === "unavailable") setToneState("idle");

    if (!liveNodeDetected) {
      setSpeechState("offline");
      setSpeechNote("Start daemon to audition live");
      return;
    }

    setSpeechState("loading");
    setSpeechNote("Synthesizing…");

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
        setSpeechNote(`HTTP ${String(response.status)}`);
        return;
      }
      const blob = await response.blob();
      if (seq !== speechSeqRef.current) return;
      if (typeof Audio === "undefined" || typeof URL.createObjectURL !== "function") {
        setSpeechState("playing");
        setSpeechNote(`${String(blob.size)} bytes`);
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
      setSpeechNote("Playing Paradee-8M");
      await audio.play();
    } catch {
      if (seq !== speechSeqRef.current) return;
      releaseSpeechAudio();
      setSpeechState("error");
      setSpeechNote("Start daemon to audition live");
    }
  };

  return (
    <SystemWindow
      id="demo"
      title="Blue Box (1971)"
      ariaLabel="Woz 1971 hardware showcase"
      collapsible
      paneClassName="grid grid-cols-1 items-center gap-7 p-5 sm:p-7 md:grid-cols-12"
    >
      <div className="flex flex-col items-center gap-3 md:col-span-6">
        <div role="tablist" aria-label="Hardware views" className="flex items-center gap-2">
          {VIEW_MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              role="tab"
              aria-selected={viewMode === mode.id}
              data-sys={viewMode === mode.id ? "btn-active" : "btn"}
              onClick={() => setViewMode(mode.id)}
              className={cn("btn", focusRing)}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <HardwarePhoto viewMode={viewMode} activeKeyId={activeKeyId} onTriggerKey={triggerMfKey} />
      </div>

      <div className="flex flex-col gap-5 md:col-span-6">
        <div className="standard-dialog flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <span data-sys="chicago" className="text-2xl font-bold text-foreground">
              {formatFreqs(lastKey.freqs)}
            </span>
            <span data-sys="monaco" className="text-xs text-muted-foreground">
              Key {lastKey.label}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">Click any key on the box to play 1971 MF tones.</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" data-sys="btn" onClick={play2600Hz} className={cn("btn", focusRing)}>
            {toneState === "playing" && activeKeyId === "2600" ? "2600 Hz…" : "2600 Hz"}
          </button>

          <button
            type="button"
            data-sys="btn"
            onClick={() => void auditionParadee()}
            className={cn("btn btn-default", focusRing)}
          >
            {speechState === "loading"
              ? "Synthesizing…"
              : speechState === "playing"
                ? "Playing…"
                : "Hear Paradee-8M"}
          </button>
        </div>

        <p role="status" data-sys="monaco" className="text-xs text-muted-foreground">
          {toneState === "unavailable"
            ? "Web Audio unavailable"
            : speechNote !== ""
              ? speechNote
              : liveNodeDetected
                ? "Daemon ready · 127.0.0.1:4290"
                : "Start daemon to audition live"}
        </p>

        <div className="grid grid-cols-2 gap-2 border-t border-border pt-4">
          {QUICK_SPECS.map((spec) => (
            <div key={spec} data-sys="monaco" className="border border-border bg-card px-2.5 py-1.5 text-xs">
              {spec}
            </div>
          ))}
        </div>
      </div>
    </SystemWindow>
  );
}
