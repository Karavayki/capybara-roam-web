/**
 * The sounds themselves, made with the Web Audio API: no sound files, so nothing to license.
 * Every sound is short (under 1.5 s) and soft; small random changes in pitch keep repeats fresh.
 * The style is gentle and rounded on purpose: sines, triangles and filtered noise, soft
 * attacks, no square or sawtooth "chip" tones and no harsh highs.
 */
import type { SoundName } from "../core/sounds";

export interface Voice {
  ctx: BaseAudioContext;
  /** where this sound goes (a stereo panner into the master chain) */
  out: AudioNode;
  /** start time, in the context's clock */
  t: number;
  /** pitch factor, around 1 */
  pitch: number;
  /** a number some sounds use (hunger left, health now) */
  step: number;
  rnd: () => number;
}

/** Each recipe schedules its sound at v.t and returns how long it lasts, in seconds. */
export type Recipe = (v: Voice) => number;

/** Loudest a single layer may be (the tests hold every recipe to this). */
export const MAX_LAYER_GAIN = 0.25;
/** Longest any sound may last. */
export const MAX_LENGTH = 1.5;

const T = 0.0001; // "silent" for exponential ramps

function envelope(v: Voice, start: number, peak: number, attack: number, dur: number, dest: AudioNode): GainNode {
  const g = v.ctx.createGain();
  g.gain.setValueAtTime(T, start);
  g.gain.linearRampToValueAtTime(peak, start + attack);
  g.gain.exponentialRampToValueAtTime(T, start + dur);
  g.connect(dest);
  return g;
}

interface OscOpts {
  type?: OscillatorType;
  /** pitch curve: [seconds from start, Hz], exponential between points */
  f: [number, number][];
  start?: number;
  dur: number;
  peak: number;
  attack?: number;
  vibrato?: [rate: number, depthHz: number];
  /** a filter between the oscillator and its envelope */
  filter?: { type: BiquadFilterType; f: [number, number][]; q?: number };
  dest?: AudioNode;
}

function osc(v: Voice, o: OscOpts): OscillatorNode {
  const { ctx } = v;
  const t0 = v.t + (o.start ?? 0);
  const n = ctx.createOscillator();
  n.type = o.type ?? "sine";
  n.frequency.setValueAtTime(o.f[0][1], t0);
  for (const [dt, hz] of o.f.slice(1)) n.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
  const env = envelope(v, t0, o.peak, o.attack ?? 0.006, o.dur, o.dest ?? v.out);
  let into: AudioNode = env;
  if (o.filter) {
    const bq = ctx.createBiquadFilter();
    bq.type = o.filter.type;
    bq.Q.value = o.filter.q ?? 1;
    bq.frequency.setValueAtTime(o.filter.f[0][1], t0);
    for (const [dt, hz] of o.filter.f.slice(1)) bq.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
    bq.connect(env);
    into = bq;
  }
  n.connect(into);
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = o.vibrato[0];
    depth.gain.value = o.vibrato[1];
    lfo.connect(depth).connect(n.frequency);
    lfo.start(t0);
    lfo.stop(t0 + o.dur + 0.02);
  }
  n.start(t0);
  n.stop(t0 + o.dur + 0.02);
  return n;
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseBuffers.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    const d = b.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      d[i] = (seed / 0x3fffffff - 1) * 0.9;
    }
    noiseBuffers.set(ctx, b);
  }
  return b;
}

interface NoiseOpts {
  start?: number;
  dur: number;
  peak: number;
  attack?: number;
  filter: { type: BiquadFilterType; f: [number, number][]; q?: number };
}

function noise(v: Voice, o: NoiseOpts): void {
  const { ctx } = v;
  const t0 = v.t + (o.start ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const bq = ctx.createBiquadFilter();
  bq.type = o.filter.type;
  bq.Q.value = o.filter.q ?? 1;
  bq.frequency.setValueAtTime(o.filter.f[0][1], t0);
  for (const [dt, hz] of o.filter.f.slice(1)) bq.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
  src.connect(bq).connect(envelope(v, t0, o.peak, o.attack ?? 0.004, o.dur, v.out));
  src.start(t0, v.rnd() * 0.3);
  src.stop(t0 + o.dur + 0.02);
}

/** A soft bell: a sine with two quieter overtones that fade faster. */
function bell(v: Voice, hz: number, start: number, dur: number, peak: number): void {
  osc(v, { f: [[0, hz]], start, dur, peak, attack: 0.004 });
  // overtones only while they stay mellow (nothing shrill up top)
  if (hz * 2.76 < 5000) osc(v, { f: [[0, hz * 2.76]], start, dur: dur * 0.5, peak: peak * 0.22, attack: 0.003 });
  if (hz * 5.4 < 5000) osc(v, { f: [[0, hz * 5.4]], start, dur: dur * 0.25, peak: peak * 0.07, attack: 0.002 });
}

/** a major pentatonic ladder, in semitones */
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const semis = (hz: number, s: number) => hz * 2 ** (s / 12);

/** A soft wet "plip" (water drops, bubbles). */
function plip(v: Voice, start: number, hz: number, peak = 0.06): void {
  osc(v, { f: [[0, hz * v.pitch], [0.06, hz * 1.9 * v.pitch]], start, dur: 0.07, peak, attack: 0.004 });
}

export const RECIPES: Record<SoundName, Recipe> = {
  hop(v) {
    // a springy little "hup!" as the capybara leaps into the water
    osc(v, { type: "triangle", f: [[0, 260 * v.pitch], [0.16, 620 * v.pitch]], dur: 0.18, peak: 0.12, attack: 0.01, filter: { type: "lowpass", f: [[0, 1800]] } });
    return 0.18;
  },
  splash(v) {
    noise(v, { dur: 0.5, peak: 0.1, attack: 0.01, filter: { type: "lowpass", f: [[0, 2600], [0.5, 280]], q: 0.8 } });
    osc(v, { f: [[0, 700 * v.pitch], [0.13, 210 * v.pitch]], start: 0.02, dur: 0.14, peak: 0.08 });
    plip(v, 0.16, 900, 0.04);
    plip(v, 0.27, 1150, 0.03);
    return 0.5;
  },
  shake(v) {
    // a quick brrr-sprinkle of drops
    noise(v, { dur: 0.32, peak: 0.05, attack: 0.02, filter: { type: "bandpass", f: [[0, 3200], [0.32, 1800]], q: 1.4 } });
    for (let k = 0; k < 4; k++) plip(v, 0.03 + k * 0.07 + v.rnd() * 0.02, 1100 + v.rnd() * 700, 0.035);
    return 0.36;
  },
  munch(v) {
    // a crunchy bite of broccoli
    noise(v, { dur: 0.07, peak: 0.07, attack: 0.003, filter: { type: "bandpass", f: [[0, 2400 * v.pitch]], q: 1.2 } });
    noise(v, { start: 0.08, dur: 0.06, peak: 0.05, attack: 0.003, filter: { type: "bandpass", f: [[0, 1900 * v.pitch]], q: 1.2 } });
    return 0.14;
  },
  gulp(v) {
    // swallowed: a little "gulp" and a happy ding
    osc(v, { f: [[0, 300 * v.pitch], [0.09, 180 * v.pitch]], dur: 0.1, peak: 0.1, attack: 0.01 });
    bell(v, 1175, 0.11, 0.35, 0.06);
    return 0.46;
  },
  yum(v) {
    // a pumpkin! a longer happy run
    osc(v, { f: [[0, 300], [0.09, 180]], dur: 0.1, peak: 0.1, attack: 0.01 });
    [0, 4, 7, 12].forEach((s, i) => bell(v, semis(784, s), 0.1 + i * 0.07, i === 3 ? 0.5 : 0.25, 0.06));
    return 0.31 + 0.5;
  },
  wade(v) {
    // climbing out into the shallows: a slosh and a couple of drips
    noise(v, { dur: 0.4, peak: 0.06, attack: 0.03, filter: { type: "lowpass", f: [[0, 1300], [0.4, 350]], q: 0.7 } });
    plip(v, 0.18, 700, 0.03);
    plip(v, 0.3, 880, 0.022);
    return 0.4;
  },
  paddle(v) {
    // a quiet stroke of the paws under water
    noise(v, { dur: 0.22, peak: 0.09, attack: 0.05, filter: { type: "lowpass", f: [[0, 900 * v.pitch], [0.22, 420 * v.pitch]], q: 0.9 } });
    return 0.22;
  },
  recoil(v) {
    // a soft, padded thump as it bounces back
    osc(v, { f: [[0, 150 * v.pitch], [0.13, 75 * v.pitch]], dur: 0.14, peak: 0.1, attack: 0.006 });
    noise(v, { dur: 0.05, peak: 0.025, attack: 0.003, filter: { type: "lowpass", f: [[0, 1100]] } });
    return 0.14;
  },
  crunch(v) {
    // a bite of pumpkin: deeper and juicier than broccoli
    noise(v, { dur: 0.08, peak: 0.07, attack: 0.004, filter: { type: "bandpass", f: [[0, 1400 * v.pitch]], q: 1.1 } });
    noise(v, { start: 0.09, dur: 0.07, peak: 0.055, attack: 0.004, filter: { type: "bandpass", f: [[0, 1050 * v.pitch]], q: 1.1 } });
    osc(v, { f: [[0, 230 * v.pitch], [0.06, 150 * v.pitch]], dur: 0.06, peak: 0.04 });
    return 0.16;
  },
  ouch(v) {
    // prickly! a small squeak, never harsh
    osc(v, { type: "triangle", f: [[0, 820 * v.pitch], [0.05, 1080 * v.pitch], [0.16, 640 * v.pitch]], dur: 0.17, peak: 0.1, attack: 0.012, filter: { type: "lowpass", f: [[0, 2000]] } });
    osc(v, { f: [[0, 200 * v.pitch], [0.12, 110 * v.pitch]], start: 0.02, dur: 0.12, peak: 0.06 });
    return 0.19;
  },
  boing(v) {
    // soft fur: a rounded little bounce, no cartoon spring
    osc(v, { f: [[0, 200 * v.pitch], [0.08, 360 * v.pitch], [0.26, 230 * v.pitch]], dur: 0.28, peak: 0.1, attack: 0.012, vibrato: [14, 8] });
    return 0.28;
  },
  heal(v) {
    // a health dot comes back: two soft rising bells
    const base = semis(659, PENTA[Math.min(Math.max(v.step, 1), 5)]);
    bell(v, base, 0, 0.3, 0.05);
    bell(v, base * 1.5, 0.08, 0.4, 0.045);
    return 0.48;
  },
  hungry(v) {
    // a tummy rumble that gets a little lower as hunger runs out
    const k = 1 - 0.08 * (3 - Math.min(3, Math.max(0, v.step)));
    osc(v, { type: "triangle", f: [[0, 90 * k], [0.25, 70 * k], [0.5, 85 * k]], dur: 0.55, peak: 0.1, attack: 0.06, vibrato: [9, 5], filter: { type: "lowpass", f: [[0, 260]], q: 1.5 } });
    return 0.55;
  },
  faint(v) {
    // a gentle "oh dear", not a fail buzzer
    const lp = { type: "lowpass" as BiquadFilterType, f: [[0, 1800]] as [number, number][] };
    [392, 330, 262].forEach((hz, i) =>
      osc(v, { type: "triangle", f: [[0, hz]], start: i * 0.22, dur: i === 2 ? 0.6 : 0.3, peak: 0.1, attack: 0.02, vibrato: i === 2 ? [5, 4] : undefined, filter: lp }),
    );
    return 0.44 + 0.6;
  },
  curl(v) {
    // the hedgehog rolls up: a soft "pff" and a rustle of spines
    noise(v, { dur: 0.22, peak: 0.06, attack: 0.01, filter: { type: "bandpass", f: [[0, 4200], [0.22, 2200]], q: 2.5 } });
    osc(v, { f: [[0, 520 * v.pitch], [0.12, 340 * v.pitch]], start: 0.02, dur: 0.13, peak: 0.05 });
    return 0.22;
  },
  playDead(v) {
    // the opossum flops over: a tiny squeak, then a soft thud
    osc(v, { type: "triangle", f: [[0, 1500 * v.pitch], [0.09, 1100 * v.pitch]], dur: 0.1, peak: 0.07, attack: 0.005 });
    osc(v, { f: [[0, 140], [0.12, 70]], start: 0.14, dur: 0.14, peak: 0.12, attack: 0.004 });
    return 0.28;
  },
  uncurl(v) {
    // the hedgehog unrolls: the spine rustle in reverse and a curious little rise
    noise(v, { dur: 0.2, peak: 0.04, attack: 0.08, filter: { type: "bandpass", f: [[0, 2200], [0.2, 3600]], q: 2.2 } });
    osc(v, { f: [[0, 360 * v.pitch], [0.12, 520 * v.pitch]], start: 0.06, dur: 0.13, peak: 0.04, attack: 0.02 });
    return 0.2;
  },
  getUp(v) {
    // the opossum gets back up: a soft two-note "hm-hm"
    osc(v, { type: "triangle", f: [[0, 700 * v.pitch], [0.08, 820 * v.pitch]], dur: 0.09, peak: 0.05, attack: 0.012, filter: { type: "lowpass", f: [[0, 1800]] } });
    osc(v, { type: "triangle", f: [[0, 820 * v.pitch], [0.08, 980 * v.pitch]], start: 0.11, dur: 0.1, peak: 0.045, attack: 0.012, filter: { type: "lowpass", f: [[0, 1800]] } });
    return 0.21;
  },
  nudge(v) {
    // two neighbours bump: a pair of soft woody taps
    osc(v, { f: [[0, 340 * v.pitch], [0.06, 260 * v.pitch]], dur: 0.07, peak: 0.05, attack: 0.004 });
    osc(v, { f: [[0, 290 * v.pitch], [0.06, 220 * v.pitch]], start: 0.08, dur: 0.07, peak: 0.04, attack: 0.004 });
    return 0.15;
  },
  scoot(v) {
    // little feet pattering over to a free spot
    for (let k = 0; k < 3; k++) noise(v, { start: k * 0.055, dur: 0.035, peak: 0.05, attack: 0.003, filter: { type: "bandpass", f: [[0, (2300 + k * 200) * v.pitch]], q: 1.4 } });
    return 0.15;
  },
  bloop(v) {
    plip(v, 0, 380, 0.06);
    plip(v, 0.09, 520, 0.04);
    return 0.17;
  },
  plunk(v) {
    // a piranha slips back under: a low, round "plunk" and a bubble
    osc(v, { f: [[0, 520 * v.pitch], [0.12, 210 * v.pitch]], dur: 0.13, peak: 0.055, attack: 0.005 });
    plip(v, 0.12, 320, 0.03);
    return 0.19;
  },
  lunge(v) {
    // a piranha darts towards the capybara: a soft swish through the water, not a fright
    noise(v, { dur: 0.32, peak: 0.075, attack: 0.1, filter: { type: "bandpass", f: [[0, 500], [0.32, 1400]], q: 1.2 } });
    return 0.32;
  },
  sprout(v) {
    // a tiny "pop" as new broccoli springs up
    osc(v, { f: [[0, 500 * v.pitch], [0.05, 1300 * v.pitch]], dur: 0.06, peak: 0.05, attack: 0.003 });
    bell(v, 1568, 0.05, 0.25, 0.025);
    return 0.3;
  },
  start(v) {
    bell(v, 1047, 0, 0.3, 0.08);
    bell(v, 1568, 0.09, 0.4, 0.08);
    return 0.49;
  },
  pause(v) {
    osc(v, { f: [[0, 660], [0.08, 440]], dur: 0.1, peak: 0.07 });
    return 0.1;
  },
  unpause(v) {
    osc(v, { f: [[0, 440], [0.08, 660]], dur: 0.1, peak: 0.07 });
    return 0.1;
  },
};

/** How much each sound's pitch may wander between plays. */
export function pitchSpread(name: SoundName): number {
  switch (name) {
    case "start":
    case "pause":
    case "unpause":
    case "faint":
    case "yum":
    case "heal":
      return 0; // tunes stay in tune
    case "munch":
    case "crunch":
    case "paddle":
      return 0.12;
    default:
      return 0.07;
  }
}

/** The shared output: master volume, a gentle compressor and a soft top end. */
export function masterChain(ctx: BaseAudioContext, volume: number): GainNode {
  const master = ctx.createGain();
  master.gain.value = volume;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  const soft = ctx.createBiquadFilter();
  soft.type = "lowpass";
  soft.frequency.value = 7000;
  master.connect(comp).connect(soft).connect(ctx.destination);
  return master;
}

export function playRecipe(ctx: BaseAudioContext, master: AudioNode, name: SoundName, opts: { t: number; pan: number; step: number; rnd: () => number; pitch?: number }): number {
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
  panner.connect(master);
  const spread = pitchSpread(name);
  const pitch = opts.pitch ?? 1 + (opts.rnd() * 2 - 1) * spread;
  return RECIPES[name]({ ctx, out: panner, t: opts.t, pitch, step: opts.step, rnd: opts.rnd });
}
