/**
 * Glue between the game's sound cues and the speakers.
 *
 * Most sounds are real recordings (CC0, see SOUND_CREDITS.md), packed in one small MP3
 * "sprite": each cue picks one of several takes (never the same one twice in a row) and plays
 * it at a slightly different pitch and volume, so nothing repeats exactly. A few musical cues
 * (chimes and jingles) are still made with the Web Audio API in synth.ts, which also stands in
 * for every sound until the recordings have loaded.
 */
import { SOUND_NAMES, type SoundCue, type SoundName } from "../core/sounds";
import { type MuteStore, SoundBoard } from "./board";
import { SAMPLES, type SampleSpec, SPRITE_FILE } from "./samples";
import { masterChain, playRecipe } from "./synth";

export const VOLUME = 1.0;
/** how much the volume of a take may drop at random (0.15 = up to 15 % quieter) */
export const GAIN_SPREAD = 0.15;

/** Pick a take out of n, never the one played last time (when there is a choice). */
export function pickTake(n: number, last: number, rnd: () => number): number {
  if (n <= 1) return 0;
  if (last < 0 || last >= n) return Math.min(n - 1, Math.floor(rnd() * n));
  // choose among the other n - 1 takes
  const k = Math.min(n - 2, Math.floor(rnd() * (n - 1)));
  return k >= last ? k + 1 : k;
}

/** Schedule one take of a recorded sound; returns how long it lasts, in seconds. */
export function playSample(
  ctx: BaseAudioContext,
  dest: AudioNode,
  sprite: AudioBuffer,
  spec: SampleSpec,
  o: { t: number; pan: number; take: number; rnd: () => number; rate?: number; gain?: number },
): number {
  const [start, length] = spec.takes[o.take];
  const rate = o.rate ?? spec.rate[0] + (spec.rate[1] - spec.rate[0]) * o.rnd();
  const gain = o.gain ?? 1 - GAIN_SPREAD * o.rnd();
  const src = ctx.createBufferSource();
  src.buffer = sprite;
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = gain;
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, o.pan));
  src.connect(g).connect(panner).connect(dest);
  // a hair of the silent gap before and after the take, so nothing is cut short
  const lead = Math.min(0.01, start);
  src.start(o.t, start - lead, length + lead + 0.02);
  return (length + lead + 0.02) / rate;
}

export class Sfx {
  board: SoundBoard;
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** the decoded recordings (null until they have loaded, or if they could not) */
  sprite: AudioBuffer | null = null;
  private loading = false;
  private last = new Map<SoundName, number>();
  /** names of the sounds that were let through, newest last (for tests and the curious) */
  played: string[] = [];
  /** which sounds came from recordings, as name#take, newest last (tests) */
  recorded: string[] = [];

  constructor(
    store: MuteStore | null,
    private base = "./",
  ) {
    this.board = new SoundBoard(store);
  }

  /** Browsers only allow sound after the player has pressed or tapped something. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = masterChain(this.ctx, VOLUME);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
      void this.load();
    } catch {
      this.ctx = null; // no audio on this device: play on in silence
    }
  }

  /** Fetch and decode the recordings once; until then (or if it fails) the synth plays. */
  async load(): Promise<void> {
    if (this.loading || this.sprite || !this.ctx) return;
    this.loading = true;
    try {
      const res = await fetch(`${this.base}${SPRITE_FILE}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.arrayBuffer();
      const ctx = this.ctx;
      // the callback form too, for older Safari
      this.sprite = await new Promise<AudioBuffer>((ok, fail) => {
        const p = ctx.decodeAudioData(data, ok, fail);
        if (p) p.then(ok, fail);
      });
    } catch {
      this.loading = false; // try again on the next key press or tap
    }
  }

  get muted(): boolean {
    return this.board.muted;
  }

  toggleMute(): boolean {
    return this.board.toggle();
  }

  /** Play (or drop) the cues the game queued this frame, and empty the queue. */
  drain(cues: SoundCue[]): void {
    const now = performance.now() / 1000;
    for (const cue of cues) {
      if (!this.board.accept(cue, now)) continue;
      this.played.push(cue.name);
      if (this.played.length > 300) this.played.splice(0, 100);
      const ctx = this.ctx;
      if (!ctx || !this.master || ctx.state !== "running") continue;
      const t = ctx.currentTime + 0.005;
      const spec = SAMPLES[cue.name];
      if (spec && this.sprite) {
        const take = pickTake(spec.takes.length, this.last.get(cue.name) ?? -1, Math.random);
        this.last.set(cue.name, take);
        playSample(ctx, this.master, this.sprite, spec, { t, pan: cue.pan, take, rnd: Math.random });
        this.recorded.push(`${cue.name}#${take}`);
        if (this.recorded.length > 300) this.recorded.splice(0, 100);
      } else playRecipe(ctx, this.master, cue.name, { t, pan: cue.pan, step: cue.step, rnd: Math.random });
    }
    cues.length = 0;
  }
}

/**
 * Render one sound offline and measure it (used by the browser tests). With the recordings
 * given, a recorded sound renders its take `take` at its middle pitch; otherwise the synth.
 */
export async function measureSound(
  name: SoundName,
  step = 1,
  sprite: AudioBuffer | null = null,
  take = 0,
): Promise<{ peak: number; rms: number; audible: number; length: number; recorded: boolean }> {
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, rate * 2, rate);
  const master = masterChain(ctx, VOLUME);
  const spec = SAMPLES[name];
  const recorded = !!(spec && sprite);
  const length =
    spec && sprite
      ? playSample(ctx, master, sprite, spec, { t: 0.01, pan: 0, take, rnd: () => 0.5, gain: 1 })
      : playRecipe(ctx, master, name, { t: 0.01, pan: 0, step, rnd: () => 0.5, pitch: 1 });
  const buf = await ctx.startRendering();
  const d = buf.getChannelData(0);
  let peak = 0;
  let sum = 0;
  let lastLoud = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > peak) peak = a;
    sum += a * a;
    if (a > 0.003) lastLoud = i;
  }
  return { peak, rms: Math.sqrt(sum / d.length), audible: lastLoud / rate, length, recorded };
}

export { SOUND_NAMES };
