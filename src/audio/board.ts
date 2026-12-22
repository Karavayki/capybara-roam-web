/**
 * Which sounds may play right now: mute, a short cooldown per sound so fast repeats don't
 * stack up, and a cap on how many start together. Pure logic, no Web Audio (tested in node).
 */
import type { SoundCue, SoundName } from "../core/sounds";

/** Seconds before the same sound may play again. */
export const COOLDOWN: Record<SoundName, number> = {
  hop: 0.2,
  splash: 0.3,
  shake: 0.3,
  munch: 0.12,
  gulp: 0.2,
  yum: 0.5,
  wade: 0.5,
  paddle: 0.7,
  recoil: 0.25,
  crunch: 0.12,
  ouch: 0.3,
  boing: 0.2,
  heal: 0.4,
  hungry: 2,
  faint: 1,
  curl: 0.25,
  playDead: 0.25,
  uncurl: 0.3,
  getUp: 0.3,
  nudge: 0.6,
  scoot: 0.3,
  bloop: 0.4,
  plunk: 0.4,
  lunge: 1.5,
  sprout: 0.5,
  start: 0.3,
  pause: 0.1,
  unpause: 0.1,
};

/** Sounds that always get through the crowd cap (screen changes and big moments). */
export const PRIORITY: ReadonlySet<SoundName> = new Set<SoundName>(["ouch", "faint", "yum", "start", "pause", "unpause"]);

/** At most this many sounds may start inside CROWD_WINDOW seconds. */
export const CROWD_MAX = 6;
export const CROWD_WINDOW = 0.4;

export interface MuteStore {
  get(): string | null;
  set(v: string): void;
}

export const MUTE_KEY = "capybara-roam-muted";

export const localMuteStore = (): MuteStore => ({
  get: () => {
    try {
      return localStorage.getItem(MUTE_KEY);
    } catch {
      return null;
    }
  },
  set: (v) => {
    try {
      localStorage.setItem(MUTE_KEY, v);
    } catch {
      /* private mode: the choice lasts for this visit only */
    }
  },
});

export class SoundBoard {
  muted: boolean;
  private last = new Map<SoundName, number>();
  private recent: number[] = [];

  constructor(private store: MuteStore | null = null) {
    this.muted = store?.get() === "1";
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.store?.set(m ? "1" : "0");
  }

  toggle(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** May this cue play at time `now` (seconds)? Records it when yes. */
  accept(cue: SoundCue, now: number): boolean {
    if (this.muted) return false;
    const prev = this.last.get(cue.name);
    if (prev !== undefined && now - prev < COOLDOWN[cue.name]) return false;
    this.recent = this.recent.filter((t) => now - t < CROWD_WINDOW);
    if (this.recent.length >= CROWD_MAX && !PRIORITY.has(cue.name)) return false;
    this.last.set(cue.name, now);
    this.recent.push(now);
    return true;
  }
}
