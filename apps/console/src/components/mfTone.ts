export interface MfKeySpec {
  readonly id: string;
  readonly label: string;
  readonly freqs: readonly number[];
  readonly desc: string;
  readonly leftPct: number;
  readonly topPct: number;
  readonly widthPct: number;
  readonly heightPct: number;
  readonly accent?: "cobalt" | "charcoal" | "ivory";
}

export const WOZ_1971_MF_KEYS: readonly MfKeySpec[] = [
  {
    id: "2600",
    label: "2600",
    freqs: [2600],
    desc: "Trunk Seize (SF)",
    leftPct: 45.2,
    topPct: 35.1,
    widthPct: 9.6,
    heightPct: 9.6,
    accent: "cobalt",
  },
  { id: "1", label: "1", freqs: [700, 900], desc: "MF Digit 1", leftPct: 35.8, topPct: 45.3, widthPct: 9.4, heightPct: 9.5, accent: "ivory" },
  { id: "2", label: "2", freqs: [700, 1100], desc: "MF Digit 2", leftPct: 45.3, topPct: 45.3, widthPct: 9.4, heightPct: 9.5, accent: "ivory" },
  { id: "3", label: "3", freqs: [900, 1100], desc: "MF Digit 3", leftPct: 54.8, topPct: 45.3, widthPct: 9.4, heightPct: 9.5, accent: "ivory" },
  { id: "4", label: "4", freqs: [700, 1300], desc: "MF Digit 4", leftPct: 35.8, topPct: 55.1, widthPct: 9.4, heightPct: 9.5, accent: "ivory" },
  { id: "5", label: "5", freqs: [900, 1300], desc: "MF Digit 5", leftPct: 45.3, topPct: 55.1, widthPct: 9.4, heightPct: 9.5, accent: "ivory" },
  { id: "6", label: "6", freqs: [1100, 1300], desc: "MF Digit 6", leftPct: 54.8, topPct: 55.1, widthPct: 9.4, heightPct: 9.5, accent: "ivory" },
  { id: "7", label: "7", freqs: [700, 1500], desc: "MF Digit 7", leftPct: 35.8, topPct: 64.9, widthPct: 9.4, heightPct: 9.5, accent: "ivory" },
  { id: "8", label: "8", freqs: [900, 1500], desc: "MF Digit 8", leftPct: 45.3, topPct: 64.9, widthPct: 9.4, heightPct: 9.5, accent: "ivory" },
  { id: "9", label: "9", freqs: [1100, 1500], desc: "MF Digit 9", leftPct: 54.8, topPct: 64.9, widthPct: 9.4, heightPct: 9.5, accent: "ivory" },
  { id: "KP", label: "KP", freqs: [1100, 1700], desc: "Key Pulse (Register Open)", leftPct: 35.8, topPct: 74.7, widthPct: 9.4, heightPct: 9.5, accent: "charcoal" },
  { id: "0", label: "0", freqs: [1300, 1500], desc: "MF Digit 0", leftPct: 45.3, topPct: 74.7, widthPct: 9.4, heightPct: 9.5, accent: "ivory" },
  { id: "ST", label: "ST", freqs: [1500, 1700], desc: "Start (Route Send)", leftPct: 54.8, topPct: 74.7, widthPct: 9.4, heightPct: 9.5, accent: "charcoal" },
];

export function formatFreqs(freqs: readonly number[]): string {
  return freqs.length === 1 ? `${String(freqs[0])} Hz` : `${freqs.map(String).join(" + ")} Hz`;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  if (typeof window.AudioContext === "function") return window.AudioContext;
  const legacy = Reflect.get(window, "webkitAudioContext") as unknown;
  return typeof legacy === "function" ? (legacy as typeof AudioContext) : null;
}

let sharedAudioCtx: AudioContext | null = null;

function acquireAudioContext(): AudioContext | null {
  const AudioCtx = getAudioContextCtor();
  if (AudioCtx === null) return null;
  if (sharedAudioCtx === null || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === "suspended" && typeof sharedAudioCtx.resume === "function") {
    void sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

export function playMfToneBurst(
  freqs: readonly number[],
  durationSec = 0.24,
  onDone?: () => void,
): boolean {
  if (freqs.length === 0) return false;
  try {
    const ctx = acquireAudioContext();
    if (ctx === null) return false;
    const master = ctx.createGain();
    const now = ctx.currentTime;
    const peakGain = freqs.length > 1 ? 0.085 : 0.11;
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
    master.gain.setValueAtTime(peakGain, Math.max(now + 0.02, now + durationSec - 0.04));
    master.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    master.connect(ctx.destination);

    let lastOsc: OscillatorNode | null = null;
    for (const hz of freqs) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(hz, now);
      osc.connect(master);
      osc.start(now);
      osc.stop(now + durationSec + 0.01);
      lastOsc = osc;
    }

    if (lastOsc !== null) {
      lastOsc.onended = () => {
        master.disconnect();
        onDone?.();
      };
    } else {
      master.disconnect();
      onDone?.();
    }
    return true;
  } catch {
    return false;
  }
}
