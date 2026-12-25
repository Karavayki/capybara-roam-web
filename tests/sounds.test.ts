/**
 * Sound effects: the game queues the right cue for each event; the board mutes, spaces out
 * repeats and caps crowds; every sound is short, soft and fades out.
 */
import { describe, expect, it } from "vitest";
import { COOLDOWN, CROWD_MAX, type MuteStore, PRIORITY, SoundBoard } from "../src/audio/board";
import { MAX_LAYER_GAIN, MAX_LENGTH, RECIPES, playRecipe } from "../src/audio/synth";
import { SAMPLES, SPRITE_DURATION, SPRITE_FILE } from "../src/audio/samples";
import { pickTake } from "../src/audio/sfx";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Critter, PROP, Piranha, STILL } from "../src/core/actors";
import { CRITTER, MUSIC_GAP } from "../src/core/config";
import type { World } from "../src/core/world";
import { Music, TRACKS } from "../src/audio/music";
import { Game } from "../src/core/game";
import { MAX_QUEUED, SOUND_NAMES, type SoundCue, type SoundName } from "../src/core/sounds";
import { STEP, WALK, mapWorld } from "./helpers";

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


/** Run the world and collect every sound name it queued (draining as the game does). */
function heard(w: World, frames: number, intent = STILL, each?: (i: number) => void): string[] {
  const out: string[] = [];
  for (let i = 0; i < frames; i++) {
    each?.(i);
    w.update(STEP, intent);
    for (const c of w.sounds) out.push(c.name);
    w.sounds.length = 0;
  }
  return out;
}

describe("every action has its own gentle sound", () => {
  const shore = () => {
    const w = mapWorld(["gggggsswwwwwwwwssggggg", "gggggsswwwwwwwwssggggg", "gggggsswwwwwwwwssggggg", "gggggsswwwwwwwwssggggg", "gggggsswwwwwwwwssggggg"], { ox: 0, oy: 8 });
    w.player.x = 4.5;
    w.player.y = 10.5;
    return w;
  };

  it("diving in, paddling across, climbing out and shaking off, in that order", () => {
    const w = shore();
    const names = heard(w, 60 * 12, WALK.px);
    const at = (n: string) => names.indexOf(n);
    for (const n of ["hop", "splash", "paddle", "wade", "shake"]) expect(at(n), n).toBeGreaterThanOrEqual(0);
    expect(at("hop")).toBeLessThan(at("splash"));
    expect(at("splash")).toBeLessThan(at("paddle"));
    expect(names.lastIndexOf("paddle")).toBeLessThan(at("wade"));
    expect(at("wade")).toBeLessThan(at("shake"));
    // one climb-out for one crossing, and paddling is spaced out (not every frame)
    expect(names.filter((n) => n === "wade").length).toBe(1);
    const strokes = names.filter((n) => n === "paddle").length;
    expect(strokes).toBeGreaterThan(3);
    expect(strokes).toBeLessThan(30);
  });

  it("floating still makes no paddling sound", () => {
    const w = mapWorld(["wwwwwwwww", "wwwwwwwww", "wwwwwwwww", "wwwwwwwww", "wwwwwwwww"], { ox: 8, oy: 8 });
    w.player.x = 12.5;
    w.player.y = 10.5;
    w.player.wet = true;
    expect(heard(w, 60 * 5)).not.toContain("paddle");
  });

  it("every bump has a recoil thump, even in the safe second after a cactus hurts", () => {
    const w = mapWorld(["ggggggg", "ggggcgg", "ggggggg"], { ox: 10, oy: 10 });
    w.player.x = 12.5;
    w.player.y = 11.5;
    const names = heard(w, 60 * 3, WALK.px);
    const recoils = names.filter((n) => n === "recoil").length;
    const ouches = names.filter((n) => n === "ouch").length;
    expect(recoils).toBeGreaterThan(ouches); // some bounces came while it was safe: no ouch, still a thump
    expect(ouches).toBeGreaterThan(0);
  });

  it("an opossum is soft: a boing, no thump", () => {
    const w = mapWorld([]);
    w.player.x = 10.5;
    w.player.y = 10.5;
    w.critters.push(new Critter("opossum", 11, 10, w.rng));
    const names = heard(w, 60, WALK.px);
    expect(names).toContain("boing");
    expect(names).not.toContain("recoil");
  });

  it("pumpkin bites crunch, broccoli bites munch", () => {
    for (const [pic, bite, other] of [
      ["p", "crunch", "munch"],
      ["b", "munch", "crunch"],
    ] as const) {
      const w = mapWorld(["ggg", `g${pic}g`, "ggg"], { ox: 10, oy: 10 });
      w.player.x = 11.5;
      w.player.y = 11.5;
      const names = heard(w, 120);
      expect(names.filter((n) => n === bite).length).toBe(3); // three bites a meal
      expect(names).not.toContain(other);
    }
  });

  it("a frightened hedgehog uncurls and an opossum gets up, each once, when the fright is over", () => {
    for (const [kind, back] of [
      ["hedgehog", "uncurl"],
      ["opossum", "getUp"],
    ] as const) {
      const w = mapWorld([]);
      w.player.x = 38.5;
      w.player.y = 30.5;
      const k = new Critter(kind, 30, 30, w.rng);
      w.critters.push(k);
      k.scare(w);
      w.sounds.length = 0;
      const early = heard(w, Math.floor(60 * CRITTER.scaredTime) - 10);
      expect(early).not.toContain(back);
      const late = heard(w, 30);
      expect(late.filter((n) => n === back).length).toBe(1);
      expect(k.scared).toBe(false);
    }
  });

  it("two neighbours bumping make a soft tap, but not over and over", () => {
    const w = mapWorld([]);
    w.player.x = 38.5;
    w.player.y = 30.5;
    const a = new Critter("hedgehog", 30, 30, w.rng);
    const b = new Critter("opossum", 30, 30, w.rng);
    b.x += 0.2;
    w.critters.push(a, b);
    // keep them pressed together for 10 seconds
    const names = heard(w, 60 * 10, STILL, () => {
      b.x = a.x + 0.2;
      b.y = a.y;
    });
    const taps = names.filter((n) => n === "nudge").length;
    expect(taps).toBeGreaterThanOrEqual(2);
    expect(taps).toBeLessThanOrEqual(Math.ceil(10 / CRITTER.nudgeEvery) + 1);
  });

  it("a neighbour stranded in water scoots out to land", () => {
    const w = mapWorld(["ggwgg"], { ox: 20, oy: 20 });
    w.player.x = 28.5;
    w.player.y = 20.5;
    const k = new Critter("hedgehog", 22, 20, w.rng);
    w.critters.push(k);
    expect(heard(w, 2)).toContain("scoot");
    expect(w.terrain.isWater(...k.tile())).toBe(false);
  });

  it("piranhas plunk when they dive, bloop when they surface, and swish once when they start a chase", () => {
    const rows = Array.from({ length: 30 }, () => "w".repeat(12));
    const w = mapWorld(rows, { ox: 0, oy: 0, fill: 0 });
    const f = new Piranha(9, 15, w.rng);
    w.fish.push(f);
    w.player.x = 13.5; // on the bank, close enough to hear, too dry to chase
    w.player.y = 15.5;
    const calm = heard(w, 60 * 30);
    expect(calm).toContain("plunk");
    expect(calm).toContain("bloop");
    expect(calm).not.toContain("lunge");
    w.player.x = f.x - 3;
    w.player.y = f.y;
    w.player.wet = true;
    const chase = heard(w, 60 * 10);
    expect(chase.filter((n) => n === "lunge").length).toBe(1);
  });
});

describe("music", () => {
  it("a song comes after two minutes of quiet play; the quiet only counts while no song plays", () => {
    const g = new Game(7);
    g.handleKey("Enter");
    expect(g.music).toEqual(["intro"]);
    g.music.length = 0;
    const play = (seconds: number, playing: boolean) => {
      for (let i = 0; i < seconds * 60; i++) {
        g.world.player.hunger = 10; // keep it well fed for the long wait
        g.musicPlaying = playing;
        g.update(1 / 60, new Set());
      }
    };
    play(100, true); // the intro is still playing
    expect(g.music).toEqual([]);
    play(MUSIC_GAP - 5, false);
    expect(g.music).toEqual([]);
    play(6, false);
    expect(g.music).toEqual(["ambient"]);
    // capy2 waited ten minutes between songs; now it is much closer
    expect(MUSIC_GAP).toBeLessThan(10 * 60);
    expect(MUSIC_GAP).toBeGreaterThanOrEqual(60);
  });

  it("the two background songs take turns", () => {
    const played: string[] = [];
    class FakeAudio {
      paused = true;
      ended = false;
      volume = 1;
      preload = "";
      constructor(src: string) {
        played.push(src.split("/").pop() ?? "");
      }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }
    const g = globalThis as unknown as { Audio?: unknown };
    const old = g.Audio;
    g.Audio = FakeAudio;
    try {
      const m = new Music("music/", () => false);
      for (let k = 0; k < 4; k++) {
        m.drain(["ambient"]);
        m.drain(["ambient"]); // asked again while one plays: ignored
        m.stop(true);
      }
    } finally {
      g.Audio = old;
    }
    expect(played.length).toBe(4);
    for (const f of played) expect(TRACKS.ambient).toContain(f);
    expect(played[0]).not.toBe(played[1]);
    expect(played[1]).not.toBe(played[2]);
    expect(played[2]).not.toBe(played[3]);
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
  /** every oscillator wave type that was set */
  waves: string[] = [];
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
    const o = Object.assign(this.src(), { frequency: f });
    const waves = this.waves;
    Object.defineProperty(o, "type", { set: (t: string) => waves.push(t), get: () => "sine" });
    return o;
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
  it("no chiptune tones: every tone is a sine or a triangle (no square or sawtooth)", () => {
    for (const n of SOUND_NAMES) {
      const { ctx } = render(n);
      for (const t of ctx.waves) expect(["sine", "triangle"], `${n} uses ${t}`).toContain(t);
    }
  });
  it("tunes stay in tune: the pumpkin jingle never changes pitch", () => {
    const a = render("yum", 1, () => 0.05).ctx.freqs;
    const b = render("yum", 1, () => 0.95).ctx.freqs;
    expect(a).toEqual(b);
  });
});

describe("recorded sounds (CC0 samples)", () => {
  const SYNTH_ONLY = ["gulp", "yum", "heal", "faint", "start", "pause", "unpause"];

  it("every sound that isn't a chime or jingle has recordings, with several takes each", () => {
    for (const n of SOUND_NAMES) {
      const spec = SAMPLES[n];
      if (SYNTH_ONLY.includes(n)) {
        expect(spec, n).toBeUndefined();
        continue;
      }
      expect(spec, n).toBeDefined();
      expect(spec!.takes.length, n).toBeGreaterThanOrEqual(2);
    }
    // the sounds heard most often have the most takes
    for (const n of ["splash", "munch", "recoil", "nudge", "scoot", "paddle", "wade", "shake", "hop", "bloop"] as const)
      expect(SAMPLES[n]!.takes.length, n).toBeGreaterThanOrEqual(4);
  });

  it("every take lies inside the sprite file, in order, without overlapping the next", () => {
    let end = 0;
    for (const spec of Object.values(SAMPLES)) {
      expect(spec!.rate[0]).toBeGreaterThan(0.4);
      expect(spec!.rate[1]).toBeGreaterThanOrEqual(spec!.rate[0]);
      expect(spec!.rate[1]).toBeLessThan(2);
      for (const [start, length] of spec!.takes) {
        expect(start).toBeGreaterThan(end); // a silent gap before each take
        expect(length).toBeGreaterThan(0.02);
        expect(length).toBeLessThanOrEqual(1.25);
        end = start + length;
      }
    }
    expect(end).toBeLessThan(SPRITE_DURATION);
    const file = join(__dirname, "..", "public", SPRITE_FILE);
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeLessThan(1_000_000); // small enough to load in a moment
  });

  it("takes never repeat twice in a row, and every take gets played", () => {
    for (const n of [2, 3, 5]) {
      let last = -1;
      const seen = new Set<number>();
      let seed = 7;
      const rnd = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      for (let i = 0; i < 200; i++) {
        const k = pickTake(n, last, rnd);
        expect(k).toBeGreaterThanOrEqual(0);
        expect(k).toBeLessThan(n);
        expect(k).not.toBe(last);
        seen.add(k);
        last = k;
      }
      expect(seen.size).toBe(n);
    }
    expect(pickTake(1, 0, Math.random)).toBe(0);
    expect(pickTake(4, -1, () => 0.999)).toBe(3);
    expect(pickTake(4, 3, () => 0.999)).toBe(2);
  });

  it("the credits name the licence of every pack used", () => {
    const credits = readFileSync(join(__dirname, "..", "SOUND_CREDITS.md"), "utf8");
    expect(credits).toContain("CC0 1.0");
    for (const pack of ["Kenney", "Ben Burnes", "Water Splash", "Creature", "Mud", "SoundKit", "Freesound", "hedgehog", "Guinea"]) expect(credits, pack).toContain(pack);
  });
});
