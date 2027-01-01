import { quietly } from "../../quietly.ts";
import { sound as house, type Bus } from "../../sound.ts";

type Fx = "clack" | "click" | "switch" | "ring" | "bell" | "knock" | "gone";

let bus: Bus | null = null;
let hold: { gain: GainNode; source: AudioBufferSourceNode } | null = null;
let wantHold: "ear" | "room" | null = null;
let asked = false;
let on = false;
let speaking: AudioBufferSourceNode | null = null;
let round = 0;

const VOICES = ["lady-r1", "lady-r2", "lady-r3", "kyle-k2", "announcer-l2"];
const MUSIC = "/dave/hold.m4a";
const way = () => {
  if (!on || !house.audio()) return null;
  return (bus ??= house.bus(-10));
};

export const sound = {
  turn(to: boolean) {
    on = to;
    if (to) {
      VOICES.forEach((v) => void house.load(`/sound/${v}.m4a`).catch(() => undefined));
      this.music(wantHold);
      return;
    }
    this.hush();
    hold?.source.stop(hold.source.context.currentTime + 0.15);
    hold = null;
    bus?.leave();
    bus = null;
  },
  ask(to: boolean) { asked = to; },
  music(where: "ear" | "room" | null) {
    wantHold = where;
    const level = where === "ear" ? 0.36 : where === "room" ? 0.15 : 0;
    if (hold) { hold.gain.gain.setTargetAtTime(level, hold.source.context.currentTime, where ? 0.25 : 0.012); return; }
    if (!where || !on || !(asked || house.music)) return;
    void house.load(MUSIC).then((buffer) => {
      const to = way();
      if (hold || !to) return;
      const c = to.context, source = c.createBufferSource(), gain = c.createGain(), low = c.createBiquadFilter(), high = c.createBiquadFilter();
      source.buffer = buffer; source.loop = true; source.loopStart = 0.05; source.loopEnd = 0.05 + (32 * 60) / 122;  low.type = "lowpass"; low.frequency.value = 3100; high.type = "highpass"; high.frequency.value = 380; gain.gain.value = 0;
      source.connect(high).connect(low).connect(gain).connect(to.out); source.start(); hold = { gain, source }; sound.music(wantHold);
    }).catch(() => undefined);
  },
  say(name: string, loud = 1) {
    const to = way();
    if (!to) return;
    const c = to.context, from = c.currentTime, mine = round;
    void house.load(`/sound/${name}.m4a`).then((buffer) => {
      if (mine !== round || !way() || c.currentTime - from > 0.6) return;
      const s = c.createBufferSource(), g = c.createGain(); g.gain.value = loud; s.buffer = buffer; s.connect(g).connect(to.out); s.start(); speaking = s;
    }).catch(() => undefined);
  },
  hush() { round++; quietly(() => speaking?.stop()); speaking = null; },
  key(digit: string) {
    const to = way();
    if (!to) return;
    const ctx = to.context;
    const rows = ["123", "456", "789", "*0#"], r = rows.findIndex((x) => x.includes(digit)), k = rows[r].indexOf(digit), t = ctx.currentTime, g = ctx.createGain();
    g.gain.setValueAtTime(0.09, t); g.gain.setValueAtTime(0.09, t + 0.09); g.gain.linearRampToValueAtTime(0, t + 0.1); g.connect(to.out);
    for (const hz of [[697, 770, 852, 941][r], [1209, 1336, 1477][k]]) { const s = ctx.createOscillator(); s.frequency.value = hz; s.connect(g); s.start(t); s.stop(t + 0.11); }
  },
  fx(kind: Fx, loud = 1) {
    const to = way();
    if (!to) return;
    const c = to.context, t = c.currentTime, o = to.out;
    const tone = (hz: number, much: number, long: number, at = 0, type: OscillatorType = "sine") => { const s = c.createOscillator(), g = c.createGain(); s.type = type; s.frequency.value = hz; g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(much * loud, t + at + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + at + long); s.connect(g).connect(o); s.start(t + at); s.stop(t + at + long + 0.02); };
    const hiss = (much: number, long: number, hz: number, at = 0, wide = 1) => { const n = c.createBufferSource(), b = c.createBuffer(1, Math.ceil(c.sampleRate * long), c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3; const f = c.createBiquadFilter(), g = c.createGain(); f.type = "bandpass"; f.frequency.value = hz; f.Q.value = wide; g.gain.value = much * loud; n.buffer = b; n.connect(f).connect(g).connect(o); n.start(t + at); };
    if (kind === "clack") { hiss(1.6, 0.05, 1900, 0, 2); tone(740, 0.34, 0.07, 0, "triangle"); tone(1180, 0.2, 0.05, 0, "triangle"); tone(165, 0.5, 0.09); }
    if (kind === "knock") { hiss(0.8, 0.06, 420); tone(120, 0.6, 0.12); }
    if (kind === "click") { hiss(1, 0.02, 2600, 0, 3); hiss(0.6, 0.02, 1500, 0.06, 3); }
    if (kind === "switch") { hiss(1.1, 0.015, 3200, 0, 4); tone(96, 0.12, 0.5, 0, "sawtooth"); }
    if (kind === "gone") { hiss(1, 0.02, 2600, 0, 3); for (const at of [0.22, 0.72, 1.22]) for (const hz of [480, 620]) { const s = c.createOscillator(), g = c.createGain(); s.frequency.value = hz; g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(0.07, t + at + 0.01); g.gain.setValueAtTime(0.07, t + at + 0.24); g.gain.linearRampToValueAtTime(0, t + at + 0.25); s.connect(g).connect(o); s.start(t + at); s.stop(t + at + 0.26); } }
    if (kind === "ring") { tone(440, 0.09, 0.9); tone(480, 0.09, 0.9); }
    if (kind === "bell") { tone(1318, 0.22, 1.6); tone(2637, 0.08, 1.1); tone(3951, 0.05, 0.7); }
  },
};
