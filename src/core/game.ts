/**
 * Game states and the frame step (capy2: main.py, input/input_handler.py).
 *
 * capy2 started straight into play and quit on Escape. In a browser the first key press
 * or tap is also what allows sound, so there is a title card first, and Escape / P pause.
 */
import { type Intent, STILL } from "./actors";
import { MUSIC_GAP } from "./config";
import type { SoundName } from "./sounds";
import { World } from "./world";

export type State = "title" | "play" | "paused" | "over";
export type MusicCue = "intro" | "ambient" | "stop";

/** Screen-direction keys and the map step each one adds (W / up walks up the screen). */
export const MOVE_KEYS: Record<string, readonly [number, number]> = {
  KeyW: [-1, -1],
  ArrowUp: [-1, -1],
  KeyS: [1, 1],
  ArrowDown: [1, 1],
  KeyA: [-1, 1],
  ArrowLeft: [-1, 1],
  KeyD: [1, -1],
  ArrowRight: [1, -1],
};

export const START_KEYS = ["Enter", "NumpadEnter", "Space"];

/** Held keys -> a normalised map-space heading. */
export function intentFrom(held: ReadonlySet<string>): Intent {
  let dx = 0;
  let dy = 0;
  // count each direction once even if both its arrow and its letter are held
  const seen = new Set<string>();
  for (const code of held) {
    const v = MOVE_KEYS[code];
    if (!v) continue;
    const k = `${v[0]},${v[1]}`;
    if (seen.has(k)) continue;
    seen.add(k);
    dx += v[0];
    dy += v[1];
  }
  const len = Math.hypot(dx, dy);
  return len > 0 ? { dx: dx / len, dy: dy / len, moving: true } : STILL;
}

export class Game {
  state: State = "title";
  world: World;
  seed: number;
  /** seconds since the game was opened (drives title and overlay animation) */
  t = 0;
  /** how long the current state has lasted */
  stateT = 0;
  /** seconds of play since the last song ended (or started) */
  musicTimer = 0;
  music: MusicCue[] = [];
  /** set by the audio layer each frame: is a song playing right now? */
  musicPlaying = false;
  /** the world's queued sound cues, plus screen sounds, for the audio layer */
  get sounds() {
    return this.world.sounds;
  }
  debug = false;
  perf: [number, number, number] = [0, 0, 60];
  /** set by tests and the demo: a simple driver plays instead of the keys */
  autopilot: ((g: Game) => Intent) | null = null;

  constructor(seed?: number) {
    this.seed = seed ?? Math.floor(Math.random() * 2 ** 31);
    this.world = new World(this.seed);
  }

  private setState(s: State): void {
    this.state = s;
    this.stateT = 0;
  }

  private screenSound(name: SoundName): void {
    this.world.sound(name, this.world.player.x);
  }

  /** A fresh island (after fainting, R starts again on a new map). */
  restart(seed?: number): void {
    this.seed = seed ?? (this.seed * 1103515245 + 12345) % 2 ** 31;
    this.world = new World(this.seed);
    this.musicTimer = 0;
    this.setState("play");
    this.screenSound("start");
    this.music.push("intro");
  }

  handleKey(code: string): void {
    if (code === "F3") {
      this.debug = !this.debug;
      return;
    }
    switch (this.state) {
      case "title":
        // any key starts, so even a first-time player pressing an arrow gets going
        this.setState("play");
        this.screenSound("start");
        this.music.push("intro");
        break;
      case "play":
        if (code === "KeyP" || code === "Escape") {
          this.setState("paused");
          this.screenSound("pause");
        }
        break;
      case "paused":
        if (code === "KeyP" || code === "Escape" || START_KEYS.includes(code)) {
          this.setState("play");
          this.screenSound("unpause");
        }
        break;
      case "over":
        // a short pause first, so a key still held from playing does not restart at once
        if (this.stateT > 0.8 && (code === "KeyR" || START_KEYS.includes(code))) this.restart();
        break;
    }
  }

  update(dt: number, held: ReadonlySet<string>): void {
    this.t += dt;
    this.stateT += dt;
    const w = this.world;
    if (this.state === "play") {
      const intent = this.autopilot ? this.autopilot(this) : intentFrom(held);
      w.update(dt, intent);
      if (!w.player.alive) {
        this.setState("over");
        this.music.push("stop");
      }
      // a background song after a couple of minutes of quiet play, then quiet again
      if (this.musicPlaying) this.musicTimer = 0;
      else this.musicTimer += dt;
      if (this.musicTimer >= MUSIC_GAP) {
        this.musicTimer = 0;
        this.music.push("ambient");
      }
    } else if (this.state === "title" || this.state === "over") {
      // the world idles behind the title and the game-over card: effects settle, nothing moves
      w.fx.update(dt);
    }
  }
}
