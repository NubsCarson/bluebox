import { quietly } from "../../quietly.ts";
import { sound as house, type Bus } from "../../sound.ts";
import { VOICES } from "./script.ts";

const fileOf = (name: string) => `/${name.startsWith("plumber") ? "slide" : "sound"}/${name}.m4a`;
const SCRAP = 0.2;

interface Line {
  readonly name: string;
  readonly from: number;
  readonly to: number | undefined;
  readonly began: number;
}
interface Way {
  readonly bus: Bus;
  readonly voice: GainNode;
  readonly ear: AnalyserNode;
}

export class Sound {
  private way: Way | undefined;
  private readonly heard = new Uint8Array(1024);
  private readonly playing = new Set<AudioScheduledSourceNode>();
  private line: Line | undefined;
  private speaks = false;
  private ringsUntil = 0;
  asked = false;

  constructor(private readonly natural: () => void = () => undefined) {}

  load() {
    if (house.hearing === "off") return;
    for (const name of VOICES) house.load(fileOf(name)).catch(() => undefined);
  }

  wake() {
    this.asked = true;
    this.natural();
  }

  turn(on: boolean) {
    if (!on) {
      this.stop();
      this.way?.bus.leave();
      this.way = undefined;
      return;
    }
    if (this.way) return;
    this.load();
    const rings = (this.ringsUntil - performance.now()) / 1000;
    if (rings > SCRAP) this.bell(rings);
    this.speak();
  }

  private out() {
    if (!house.audio()) return undefined;
    if (this.way) return this.way;
    const bus = house.bus();
    if (!bus) return undefined;
    bus.out.gain.value = 0.9;
    const voice = bus.context.createGain();
    const ear = bus.context.createAnalyser();
    ear.fftSize = 1024;
    voice.connect(ear);
    voice.connect(bus.out);
    this.way = { bus, voice, ear };
    return this.way;
  }

  level() {
    if (!this.way || !house.live || this.playing.size === 0) return -1;
    this.way.ear.getByteTimeDomainData(this.heard);
    let sum = 0;
    for (const v of this.heard) sum += (v - 128) * (v - 128);
    return Math.min(1, Math.sqrt(sum / this.heard.length) / 34);
  }

  wave(into: Float32Array) {
    const { heard, way } = this;
    if (!way || !house.live || this.playing.size === 0) return false;
    way.ear.getByteTimeDomainData(heard);
    let top = 6;
    for (const v of heard) top = Math.max(top, Math.abs(v - 128));
    const spare = heard.length >> 2;
    let from = 0;
    while (from < spare && !(heard[from] < 128 && heard[from + 1] >= 128)) from++;
    if (from === spare) from = 0;
    const each = (heard.length - spare) / into.length;
    for (let i = 0; i < into.length; i++) {
      const at = from + Math.floor(i * each);
      const wide = Math.ceil(each) + 3;
      let sum = 0;
      for (let k = 0; k < wide; k++) sum += heard[Math.min(heard.length - 1, at + k)] - 128;
      into[i] = sum / wide / top;
    }
    return true;
  }

  hush() {
    this.line = undefined;
    this.ringsUntil = 0;
    this.stop();
  }
  private stop() {
    for (const one of this.playing) {
      quietly(() => one.stop());
    }
    this.playing.clear();
    this.speaks = false;
  }

  private keep(node: AudioScheduledSourceNode) {
    this.playing.add(node);
    node.onended = () => this.playing.delete(node);
  }

  play(name: string, from = 0, to?: number) {
    this.line = { name, from, to, began: performance.now() };
    this.speaks = false;
    this.speak();
  }
  private speak() {
    const { line } = this;
    const way = line && !this.speaks && this.out();
    if (!line || !way) return;
    const clip = house.clip(fileOf(line.name));
    if (!clip) {
      house.load(fileOf(line.name)).then(() => line === this.line && this.speak()).catch(() => undefined);
      return;
    }
    const { context } = way.bus;
    const late = (performance.now() - line.began) / 1000;
    const from = line.from + (late > 0.05 ? late : 0);
    const length = (line.to ?? clip.duration) - from;
    this.speaks = true;
    if (length < SCRAP) return;
    const node = context.createBufferSource();
    node.buffer = clip;
    const gain = context.createGain();
    const now = context.currentTime;
    gain.gain.setValueAtTime(from > 0 ? 0 : 1, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.012);
    gain.gain.setValueAtTime(1, now + Math.max(0.02, length - 0.06));
    gain.gain.linearRampToValueAtTime(0, now + length);
    node.connect(gain).connect(way.voice);
    node.start(now, from, length);
    this.keep(node);
  }

  private tone(freq: number, to: number, at: number, length: number, loud: number, type: OscillatorType = "sine") {
    const way = this.out();
    if (!way) return;
    const { context: ctx, out } = way.bus;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(loud, t + 0.008);
    gain.gain.setValueAtTime(loud, t + length * 0.7);
    gain.gain.linearRampToValueAtTime(0, t + length);
    osc.connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + length + 0.02);
    this.keep(osc);
  }

  private noise(length: number, loud: number, freq: number, q: number) {
    const way = this.out();
    if (!way) return;
    const { context: ctx, out } = way.bus;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = loud;
    node.connect(filter).connect(gain).connect(out);
    node.start();
    this.keep(node);
  }

  ring(length: number) {
    this.ringsUntil = performance.now() + length * 1000;
    this.bell(length);
  }
  private bell(length: number) {
    this.tone(440, 440, 0, length, 0.09);
    this.tone(480, 480, 0, length, 0.09);
  }
  swoosh() {
    this.noise(0.26, 0.7, 700, 0.8);
  }
  crunch() {
    this.noise(0.28, 1.6, 900, 0.7);
    this.tone(120, 38, 0, 0.26, 0.6);
  }
  thud() {
    this.tone(96, 44, 0, 0.13, 0.32);
  }
  boing() {
    this.tone(420, 90, 0, 0.42, 0.16, "triangle");
  }
  click() {
    this.noise(0.05, 0.9, 2400, 1.4);
    this.tone(480, 480, 0.12, 0.2, 0.1);
    this.tone(620, 620, 0.12, 0.2, 0.1);
  }
  ding() {
    this.tone(880, 880, 0, 0.5, 0.14);
    this.tone(1318, 1318, 0.09, 0.9, 0.14);
  }

  close() {
    this.hush();
    this.turn(false);
  }
}
