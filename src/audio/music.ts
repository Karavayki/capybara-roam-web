/**
 * Music (capy2: the mixer.music part of main.py): the intro song when play starts, then the
 * two background songs in turn, each after a couple of minutes of quiet (the game decides when). Tracks stream with an <audio> element, so
 * the game never waits for them to load.
 */
import type { MusicCue } from "../core/game";

export const TRACKS = { intro: "intro_song.mp3", ambient: ["capy_song1.mp3", "capy_song2.mp3"] };
export const MUSIC_VOLUME = 0.45;

export class Music {
  private el: HTMLAudioElement | null = null;
  /** the last track asked for (tests read it) */
  current = "";
  private fade = 0;
  /** which background song comes next (they take turns, starting with a random one) */
  private next = Math.floor(Math.random() * TRACKS.ambient.length);

  constructor(
    private base: string,
    private isMuted: () => boolean,
  ) {}

  /** Play the queued cues (the newest wins) and empty the queue. */
  drain(cues: MusicCue[]): void {
    for (const c of cues) {
      if (c === "stop") this.stop();
      else if (c === "intro") this.play(TRACKS.intro);
      else if (!this.playing) {
        this.play(TRACKS.ambient[this.next]);
        this.next = (this.next + 1) % TRACKS.ambient.length;
      }
    }
    cues.length = 0;
  }

  get playing(): boolean {
    return !!this.el && !this.el.paused && !this.el.ended;
  }

  private play(file: string): void {
    this.stop(true);
    this.current = file;
    const el = new Audio(`${this.base}${file}`);
    el.preload = "auto";
    el.volume = this.isMuted() ? 0 : MUSIC_VOLUME;
    this.el = el;
    // the browser may still refuse before the first tap or key press; that's fine
    void el.play().catch(() => undefined);
  }

  /** Fade out over a second (or at once). */
  stop(now = false): void {
    const el = this.el;
    if (!el) return;
    this.el = null;
    if (now) {
      el.pause();
      return;
    }
    const v0 = el.volume;
    const t0 = performance.now();
    const step = () => {
      const k = (performance.now() - t0) / 1000;
      if (k >= 1) {
        el.pause();
        return;
      }
      el.volume = v0 * (1 - k);
      this.fade = requestAnimationFrame(step);
    };
    cancelAnimationFrame(this.fade);
    step();
  }

  /** Follow the sound on/off switch. */
  setMuted(m: boolean): void {
    if (this.el) this.el.volume = m ? 0 : MUSIC_VOLUME;
  }
}
