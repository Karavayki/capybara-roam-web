/**
 * Sound effects: the game queues the right cue for each event; the board mutes, spaces out
 * repeats and caps crowds; every sound is short, soft and fades out.
 */
import { describe, expect, it } from "vitest";
import { COOLDOWN, CROWD_MAX, type MuteStore, PRIORITY, SoundBoard } from "../src/audio/board";
import { MAX_LAYER_GAIN, MAX_LENGTH, RECIPES, playRecipe } from "../src/audio/synth";
import { Critter, PROP } from "../src/core/actors";
import { Game } from "../src/core/game";
import { MAX_QUEUED, SOUND_NAMES, type SoundCue, type SoundName } from "../src/core/sounds";
import { STEP, mapWorld } from "./helpers";

const cue = (name: SoundName): SoundCue => ({ name, pan: 0, step: 1 });
function memStore(): MuteStore & { v: string | null } {
  const s = {
    v: null as string | null,
    get: () => s.v,
    set: (v: string) => {
      s.v = v;
    },
  };
  return s;
}

describe("the game queues a sound for each event", () => {
  it("menus: start, pause and unpause", () => {
    const g = new Game(5);
    g.handleKey("Enter");
    g.handleKey("KeyP");
    g.handleKey("KeyP");
    expect(g.sounds.map((c) => c.name)).toEqual(["start", "pause", "unpause"]);
  });

  it("a hungry tummy rumbles only when hunger gets low", () => {
    const w = mapWorld([]);
    w.player.hunger = 5;
    for (let i = 0; i < 60 * 16; i++) w.update(STEP, { dx: 0, dy: 0, moving: false });
    expect(w.sounds.map((c) => c.name)).not.toContain("hungry"); // 5 -> 4
    w.player.hunger = 4;
    w.player.hungerTimer = 0.01;
    w.update(STEP, { dx: 0, dy: 0, moving: false });
    expect(w.sounds.find((c) => c.name === "hungry")?.step).toBe(3);
  });

  it("new broccoli pops up with a sound only when it is on screen", () => {
    const w = mapWorld(["ggggg", "ggbgg", "ggggg"], { ox: 10, oy: 10 });
    w.player.x = 12.5;
    w.player.y = 13.5;
    w.growBroccoli(12.5, 13.5);
    expect(w.sounds.map((c) => c.name)).toContain("sprout");
    const far = mapWorld(["ggggg", "ggbgg", "ggggg"], { ox: 10, oy: 10 });
    far.player.x = 60.5;
    far.player.y = 60.5;
    far.growBroccoli(60.5, 60.5);
    expect(far.sounds.map((c) => c.name)).not.toContain("sprout");
  });

  it("sounds sit left or right with what made them", () => {
    const w = mapWorld([]);
    w.player.x = 50.5;
    w.player.y = 50.5;
    const k = new Critter("hedgehog", 58, 50, w.rng);
    k.scare(w);
    expect(w.sounds[0].pan).toBeGreaterThan(0.5);
    const k2 = new Critter("opossum", 44, 50, w.rng);
    k2.scare(w);
    expect(w.sounds[1].pan).toBeLessThan(-0.3);
  });

  it("an undrained queue never grows past its cap", () => {
    const w = mapWorld(["gbgbgbgbgb"], { ox: 10, oy: 10 });
    for (let i = 0; i < 500; i++) w.sound("munch", 0);
    expect(w.sounds.length).toBe(MAX_QUEUED);
    expect(w.prop(11, 10)).toBe(PROP.BROCCOLI);
  });
});

describe("the sound board", () => {
  it("spaces out repeats of the same sound", () => {
    const b = new SoundBoard();
    expect(b.accept(cue("hungry"), 10)).toBe(true);
    expect(b.accept(cue("hungry"), 10 + COOLDOWN.hungry / 2)).toBe(false);
    expect(b.accept(cue("munch"), 10.01)).toBe(true); // other sounds are not held up
    expect(b.accept(cue("hungry"), 10 + COOLDOWN.hungry + 0.01)).toBe(true);
  });
  it("lets only a few sounds start at once, but big moments always get through", () => {
    const b = new SoundBoard();
    const busy = SOUND_NAMES.filter((n) => !PRIORITY.has(n));
    let ok = 0;
    for (const n of busy) if (b.accept(cue(n), 5)) ok++;
    expect(ok).toBe(CROWD_MAX);
    expect(b.accept(cue("faint"), 5)).toBe(true);
    expect(b.accept(cue("munch"), 6)).toBe(true); // the crowd clears quickly
  });
  it("mute silences everything and is remembered", () => {
    const store = memStore();
    const b = new SoundBoard(store);
    expect(b.muted).toBe(false);
    b.toggle();
    expect(store.v).toBe("1");
    for (const n of SOUND_NAMES) expect(b.accept(cue(n), 100)).toBe(false);
    const again = new SoundBoard(store); // next visit
    expect(again.muted).toBe(true);
    again.toggle();
    expect(store.v).toBe("0");
    expect(new SoundBoard(store).muted).toBe(false);
    expect(again.accept(cue("munch"), 200)).toBe(true);
  });
  it("every sound has a cooldown", () => {
    for (const n of SOUND_NAMES) expect(COOLDOWN[n]).toBeGreaterThanOrEqual(0);
  });
});

// --- a stand-in for the Web Audio API that records what each sound schedules -------------
class FakeParam {
  value = 0;
  targets: number[] = [];
  last = 0;
  setValueAtTime(v: number, _t: number) {
    this.value = v;
    this.targets.push(v);
    return this;
  }
  linearRampToValueAtTime(v: number, _t: number) {
    this.targets.push(v);
    this.last = v;
    return this;
  }
  exponentialRampToValueAtTime(v: number, _t: number) {
    expect(v).toBeGreaterThan(0); // exponential ramps can't reach 0
    this.targets.push(v);
    this.last = v;
    return this;
  }
}
class FakeNode {
  connect<T>(n: T): T {
    return n;
  }
}
class FakeCtx {
  sampleRate = 8000;
  currentTime = 0;
  gains: FakeParam[] = [];
  freqs: number[] = [];
  stops: number[] = [];
  sources = 0;
  private src() {
    this.sources++;
    const ctx = this;
    return Object.assign(new FakeNode(), {
      start() {},
      stop(t: number) {
        ctx.stops.push(t);
      },
    });
  }
  createGain() {
    const g = Object.assign(new FakeNode(), { gain: new FakeParam() });
    this.gains.push(g.gain);
    return g;
  }
  createOscillator() {
    const f = new FakeParam();
    const orig = f.setValueAtTime.bind(f);
    f.setValueAtTime = (v: number, t: number) => {
      this.freqs.push(v);
      return orig(v, t);
    };
    return Object.assign(this.src(), { type: "sine", frequency: f });
  }
  createBufferSource() {
    return Object.assign(this.src(), { buffer: null, loop: false });
  }
  createBuffer(_c: number, n: number) {
    const d = new Float32Array(n);
    return { getChannelData: () => d };
  }
  createBiquadFilter() {
    return Object.assign(new FakeNode(), { type: "lowpass", Q: new FakeParam(), frequency: new FakeParam() });
  }
  createStereoPanner() {
    return Object.assign(new FakeNode(), { pan: new FakeParam() });
  }
}

function render(name: SoundName, step = 1, rnd = () => 0.5) {
  const ctx = new FakeCtx();
  const master = new FakeNode();
  const length = playRecipe(ctx as unknown as BaseAudioContext, master as unknown as AudioNode, name, { t: 1, pan: 0, step, rnd });
  return { ctx, length };
}

describe("every sound is short, soft and fades out", () => {
  it("there is a sound for every cue", () => {
    for (const n of SOUND_NAMES) expect(typeof RECIPES[n]).toBe("function");
  });
  for (const n of SOUND_NAMES) {
    it(n, () => {
      for (const step of [1, 3, 9]) {
        const { ctx, length } = render(n, step);
        expect(ctx.sources).toBeGreaterThan(0);
        expect(length).toBeGreaterThan(0.05);
        expect(length).toBeLessThanOrEqual(MAX_LENGTH);
        for (const t of ctx.stops) expect(t - 1).toBeLessThanOrEqual(MAX_LENGTH + 0.05);
        // envelopes: soft peaks, and each one ends near silence (no clicks, no drones)
        const envs = ctx.gains.filter((g) => g.targets.length >= 3);
        expect(envs.length).toBeGreaterThan(0);
        for (const g of envs) {
          expect(Math.max(...g.targets)).toBeLessThanOrEqual(MAX_LAYER_GAIN);
          expect(g.last).toBeLessThanOrEqual(0.001);
        }
        // nothing shrill: every tone starts below 6 kHz
        for (const f of ctx.freqs) expect(f).toBeLessThan(6000);
      }
    });
  }
  it("repeats vary: the same hop comes out at different pitches", () => {
    const pitches = new Set([0.05, 0.3, 0.6, 0.95].map((r) => render("hop", 1, () => r).ctx.freqs[0].toFixed(1)));
    expect(pitches.size).toBeGreaterThanOrEqual(3);
  });
  it("tunes stay in tune: the pumpkin jingle never changes pitch", () => {
    const a = render("yum", 1, () => 0.05).ctx.freqs;
    const b = render("yum", 1, () => 0.95).ctx.freqs;
    expect(a).toEqual(b);
  });
});
