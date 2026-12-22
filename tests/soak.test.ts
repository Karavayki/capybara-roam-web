/**
 * Long unattended play: the autopilot roams many islands for minutes of game time while
 * every frame is checked for anything impossible. `npm test` runs a short soak;
 * `npm run test:soak` (also in CI) a long one.
 */
import { describe, expect, it } from "vitest";
import { Autopilot } from "../src/core/autopilot";
import { PROP, deepOk, landOk } from "../src/core/actors";
import { CAPY, COLS, ROWS } from "../src/core/config";
import { MAX_PARTICLES } from "../src/core/fx";
import { Game } from "../src/core/game";
import { Rng } from "../src/core/rng";
import { MAX_QUEUED } from "../src/core/sounds";
import { WATER, mod } from "../src/core/terrain";

const LONG = process.env.SOAK === "long";
const SEEDS = LONG ? Array.from({ length: 12 }, (_, i) => 1000 + i * 7919) : [11, 22, 33, 44];
const MINUTES = LONG ? 10 : 3;
const DT = 1 / 60;

function check(g: Game, frame: number): void {
  const w = g.world;
  const c = w.player;
  const where = `seed ${g.seed} frame ${frame}`;
  for (const v of [c.x, c.y]) expect(Number.isFinite(v) && v >= 0 && v < COLS, `capybara position ${v} (${where})`).toBe(true);
  expect(c.health >= 0 && c.health <= CAPY.maxHealth, where).toBe(true);
  expect(c.hunger >= 0 && c.hunger <= CAPY.maxHunger, where).toBe(true);
  for (const k of w.critters) {
    expect(Number.isFinite(k.x) && Number.isFinite(k.y), where).toBe(true);
    expect(k.x >= 0 && k.x < COLS && k.y >= 0 && k.y < ROWS, `${k.kind} off the map (${where})`).toBe(true);
    const [tx, ty] = k.tile();
    // between two safe tile centres the path crosses only safe tiles
    expect(landOk(w, tx, ty), `${k.kind} on unsafe tile ${tx},${ty} (${where})`).toBe(true);
    expect(w.terrain.waterShare(k.x, k.y), `${k.kind} wet (${where})`).toBe(0);
  }
  for (const f of w.fish) {
    expect(Number.isFinite(f.x) && Number.isFinite(f.y), where).toBe(true);
    const [tx, ty] = f.tile();
    expect(w.terrain.grid.get(tx, ty), `piranha on land at ${tx},${ty} (${where})`).toBe(WATER);
    if (!f.swimming) expect(deepOk(w, tx, ty), `piranha resting in shallows (${where})`).toBe(true);
  }
  expect(w.fx.list.length).toBeLessThanOrEqual(MAX_PARTICLES);
  expect(w.sounds.length).toBeLessThanOrEqual(MAX_QUEUED);
}

describe(`soak: ${SEEDS.length} islands x ${MINUTES} min of autopilot play`, () => {
  it.each(SEEDS)("seed %i", (seed) => {
    const g = new Game(seed);
    const pilot = new Autopilot(new Rng(seed + 1));
    g.autopilot = pilot.drive;
    g.handleKey("Enter");
    const frames = MINUTES * 60 * 60;
    let inCactus = 0;
    let worstInCactus = 0;
    let restarts = 0;
    let eaten = 0;
    let swum = 0;
    let updMs = 0;
    for (let i = 0; i < frames; i++) {
      const t0 = performance.now();
      g.update(DT, new Set());
      updMs += performance.now() - t0;
      g.world.sounds.length = 0; // the audio layer drains these every frame
      g.music.length = 0;
      check(g, i);
      const c = g.world.player;
      if (c.submerged) swum++;
      if (g.world.prop(Math.floor(c.x), Math.floor(c.y)) === PROP.CACTUS && !c.bouncing) inCactus++;
      else inCactus = 0;
      worstInCactus = Math.max(worstInCactus, inCactus);
      if (g.state === "over") {
        eaten += c.eaten;
        restarts++;
        for (let k = 0; k < 60; k++) g.update(DT, new Set());
        g.handleKey("KeyR");
        expect(g.state).toBe("play");
      }
    }
    eaten += g.world.player.eaten;
    // never stuck inside a cactus (a frame or two while turning away is fine)
    expect(worstInCactus).toBeLessThan(10);
    // the autopilot does find food, swims sometimes
    expect(eaten).toBeGreaterThan(0);
    expect(swum).toBeGreaterThan(0);
    // fast enough: far below a frame's budget even on a slow phone (this is ~1/10 of that)
    expect(updMs / frames).toBeLessThan(1.5);
    expect(restarts).toBeGreaterThanOrEqual(0);
    expect(mod(g.world.player.x, COLS)).toBe(g.world.player.x);
  });
});
