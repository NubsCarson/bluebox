import { cn, focusRing } from "@repo/ui";
import { useRef, useState } from "react";

const HUB_NODES: readonly {
  readonly label: string;
  readonly dotClass: string;
  readonly posClass: string;
  readonly lineX: number;
  readonly lineY: number;
}[] = [
  { label: "Paradee-8M · 51ms", dotClass: "bg-info", posClass: "left-[16%] top-[14%]", lineX: 280, lineY: 74 },
  { label: "Phonon-2 · 39ms", dotClass: "bg-ok", posClass: "left-[5%] top-[36%]", lineX: 190, lineY: 164 },
  { label: "Kokoro-82M", dotClass: "bg-info", posClass: "left-[7%] bottom-[29%]", lineX: 196, lineY: 268 },
  { label: "Mac Phone", dotClass: "bg-ok", posClass: "left-[20%] bottom-[10%]", lineX: 296, lineY: 348 },
  { label: "ElizaOS v4", dotClass: "bg-warn", posClass: "right-[18%] top-[14%]", lineX: 720, lineY: 74 },
  { label: "Cartesia API", dotClass: "bg-foreground", posClass: "right-[6%] top-[36%]", lineX: 810, lineY: 164 },
  { label: "OAuth MCP", dotClass: "bg-info", posClass: "right-[8%] bottom-[29%]", lineX: 804, lineY: 268 },
  { label: "Nub Stack", dotClass: "bg-ok", posClass: "right-[20%] bottom-[10%]", lineX: 704, lineY: 348 },
];

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  if (typeof window.AudioContext === "function") return window.AudioContext;
  const legacy = Reflect.get(window, "webkitAudioContext") as unknown;
  return typeof legacy === "function" ? (legacy as typeof AudioContext) : null;
}

export function HardwareShowcase({ liveNodeDetected }: { readonly liveNodeDetected: boolean }) {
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

  const play2600Hz = () => {
    setSpeechNote("");
    const AudioCtx = getAudioContextCtor();
    if (AudioCtx === null) {
      setToneState("unavailable");
      return;
    }
    try {
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      osc.type = "sine";
      osc.frequency.setValueAtTime(2600, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.11, now + 0.02);
      gain.gain.setValueAtTime(0.11, now + 0.3);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      setToneState("playing");
      osc.onended = () => {
        void ctx.close().catch(() => undefined);
        setToneState("idle");
      };
      osc.start(now);
      osc.stop(now + 0.43);
    } catch {
      setToneState("unavailable");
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
    <section id="demo" aria-label="Woz 1971 hardware showcase" className="scroll-mt-24">
      <div data-bbx="hub" className="rounded-xl border border-border">
        <div className="relative flex min-h-88 flex-col items-center justify-center px-4 py-8 md:min-h-104 md:py-10">
          <svg
            aria-hidden="true"
            viewBox="0 0 1000 420"
            className="pointer-events-none absolute inset-0 hidden size-full md:block"
            preserveAspectRatio="xMidYMid meet"
          >
            <circle cx="500" cy="210" r="108" fill="none" className="stroke-border/75" strokeWidth="1" />
            <circle cx="500" cy="210" r="172" fill="none" className="stroke-border/50" strokeWidth="1" />
            <circle cx="500" cy="210" r="238" fill="none" className="stroke-border/30" strokeWidth="1" />
            {HUB_NODES.map((node) => (
              <line
                key={node.label}
                x1="500"
                y1="210"
                x2={node.lineX}
                y2={node.lineY}
                className="stroke-border/90"
                strokeWidth="1"
              />
            ))}
          </svg>

          {HUB_NODES.map((node) => (
            <div
              key={node.label}
              className={cn(
                "pointer-events-none absolute z-10 hidden items-center gap-2 rounded-lg border border-border bg-background/90 px-3 py-1.5 font-mono text-xs text-foreground shadow-sm backdrop-blur-sm md:inline-flex",
                node.posClass,
              )}
            >
              <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", node.dotClass)} />
              <span>{node.label}</span>
            </div>
          ))}

          <div className="relative z-10 flex items-center justify-center">
            <img
              src="/bluebox-hardware.png"
              alt="Bluebox matte-black hardware unit with electric cobalt top bezel, 2600 Hz pulse glyph, and 3 by 4 tactile keypad"
              width={256}
              height={256}
              data-bbx="hw-img"
              className="size-52 object-contain select-none sm:size-60 md:size-68"
            />
          </div>

          <div className="relative z-10 mt-5 grid w-full grid-cols-2 gap-2 md:hidden">
            {HUB_NODES.map((node) => (
              <div
                key={node.label}
                className="flex items-center gap-1.5 rounded-lg border border-border bg-card/90 px-2 py-1.5 font-mono text-[11px] text-foreground"
              >
                <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", node.dotClass)} />
                <span className="truncate">{node.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 bg-background/70 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-bbx="press"
              onClick={play2600Hz}
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-3 font-mono text-xs font-medium transition-colors",
                focusRing,
                toneState === "playing"
                  ? "border-info bg-info/15 text-info"
                  : "border-border bg-card text-foreground hover:border-info/60 hover:bg-secondary",
              )}
            >
              <svg aria-hidden="true" viewBox="0 0 16 12" fill="none" className="h-3 w-4 stroke-info">
                <path
                  d="M1 6H3.8L5.6 1.8L8.2 10.2L10.4 6H15"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{toneState === "playing" ? "2600 Hz · Signaling" : "2600 Hz"}</span>
            </button>

            <button
              type="button"
              data-bbx="press"
              onClick={() => void auditionParadee()}
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-3 font-mono text-xs font-medium transition-colors",
                focusRing,
                speechState === "playing"
                  ? "border-ok bg-ok/15 text-ok"
                  : "border-border bg-card text-foreground hover:border-foreground/50 hover:bg-secondary",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  liveNodeDetected ? "bg-ok" : "bg-muted-foreground",
                )}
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
      </div>
    </section>
  );
}
