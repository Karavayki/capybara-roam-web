/**
 * A simple driver for the capybara, used by the soak tests and the ?autoplay demo: it
 * heads for the nearest food when peckish, stands still to eat, and otherwise wanders,
 * sometimes through water. It steers around cacti but is not clever, so it also bumps
 * into things and goes hungry now and then, which is exactly what the tests want.
 */
import { type Intent, PROP, STILL } from "./actors";
import { COLS, ROWS } from "./config";
import type { Game } from "./game";
import type { Rng } from "./rng";
import { mod, wrapDelta } from "./terrain";
import type { World } from "./world";

/** The 8 headings the keys can make, as normalised map vectors. */
const HEADINGS: [number, number][] = [];
for (let k = 0; k < 8; k++) HEADINGS.push([Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);

export class Autopilot {
  private goal: [number, number] | null = null;
  private wanderDir = 0;
  private wanderT = 0;
  private stuckT = 0;
  private lastPos: [number, number] = [0, 0];

  constructor(private rng: Rng) {}

  drive = (g: Game): Intent => {
    const w = g.world;
    const c = w.player;
    if (c.eating) return STILL;
    // standing on food: stop and eat
    const tx = mod(Math.floor(c.x), COLS);
    const ty = mod(Math.floor(c.y), ROWS);
    if (c.hunger < 10 && w.isFood(tx, ty) && c.water <= 0.1 && !c.shaking) {
      this.goal = null;
      return STILL;
    }
    if (c.hunger <= 8 && (!this.goal || !w.isFood(this.goal[0], this.goal[1]))) this.goal = this.findFood(w, c.x, c.y);
    // getting stuck (pushing against a cactus): pick another way for a while
    if (Math.hypot(wrapDelta(this.lastPos[0], c.x, COLS), wrapDelta(this.lastPos[1], c.y, ROWS)) < 0.002) this.stuckT += 1 / 60;
    else this.stuckT = 0;
    this.lastPos = [c.x, c.y];
    if (this.stuckT > 0.5) {
      this.goal = null;
      this.wanderDir = this.rng.randrange(8);
      this.wanderT = 2;
      this.stuckT = 0;
    }
    let want: [number, number];
    if (this.goal) {
      const dx = wrapDelta(c.x, this.goal[0] + 0.5, COLS);
      const dy = wrapDelta(c.y, this.goal[1] + 0.5, ROWS);
      const d = Math.hypot(dx, dy);
      want = d > 0 ? [dx / d, dy / d] : [0, 0];
    } else {
      this.wanderT -= 1 / 60;
      if (this.wanderT <= 0) {
        this.wanderT = this.rng.uniform(1, 4);
        this.wanderDir = this.rng.randrange(8);
        if (this.rng.random() < 0.08) return STILL;
      }
      want = HEADINGS[this.wanderDir];
    }
    return this.steer(w, c.x, c.y, want);
  };

  /** Of the 8 key headings, the one closest to `want` whose next step is not a cactus or an animal. */
  private steer(w: World, x: number, y: number, want: [number, number]): Intent {
    let best: [number, number] | null = null;
    let bestScore = -Infinity;
    for (const h of HEADINGS) {
      const nx = Math.floor(x + h[0] * 0.6);
      const ny = Math.floor(y + h[1] * 0.6);
      if (w.prop(nx, ny) === PROP.CACTUS) continue;
      const ax = x + h[0] * 0.5;
      const ay = y + h[1] * 0.5;
      if (w.critters.some((c) => Math.hypot(wrapDelta(ax, c.x, COLS), wrapDelta(ay, c.y, ROWS)) < 0.75)) continue;
      const s = h[0] * want[0] + h[1] * want[1];
      if (s > bestScore) {
        bestScore = s;
        best = h;
      }
    }
    if (!best || bestScore < -0.2) return STILL;
    return { dx: best[0], dy: best[1], moving: true };
  }

  private findFood(w: World, x: number, y: number): [number, number] | null {
    let best: [number, number] | null = null;
    let bd = Infinity;
    const R = 14;
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const tx = mod(Math.floor(x) + dx, COLS);
        const ty = mod(Math.floor(y) + dy, ROWS);
        if (!w.isFood(tx, ty)) continue;
        const d = Math.hypot(dx, dy);
        if (d < bd) {
          bd = d;
          best = [tx, ty];
        }
      }
    return best;
  }
}
