/** Small hand-made islands for the rule tests. */
import { PROP } from "../src/core/actors";
import { COLS, ROWS } from "../src/core/config";
import { GRASS, Grid, SAND, Terrain, WATER } from "../src/core/terrain";
import { World } from "../src/core/world";

/**
 * Build a world from a picture. The picture sits at map (ox, oy); everything else is
 * `fill`. Letters: g grass, s sand, w water; b broccoli, c cactus, p pumpkin (on grass).
 * Heights are flat (`h` pixels on land, 0 where a corner touches water) unless given.
 */
export function mapWorld(rows: string[], o: { ox?: number; oy?: number; fill?: number; h?: number; heights?: (x: number, y: number) => number; seed?: number } = {}): World {
  const ox = o.ox ?? 0;
  const oy = o.oy ?? 0;
  const grid = new Grid(COLS, ROWS);
  grid.cells.fill(o.fill ?? GRASS);
  const props: [number, number, number][] = [];
  rows.forEach((line, y) =>
    [...line].forEach((ch, x) => {
      const t = ch === "w" ? WATER : ch === "s" ? SAND : GRASS;
      grid.set(ox + x, oy + y, t);
      if (ch === "b") props.push([ox + x, oy + y, PROP.BROCCOLI]);
      if (ch === "c") props.push([ox + x, oy + y, PROP.CACTUS]);
      if (ch === "p") props.push([ox + x, oy + y, PROP.PUMPKIN]);
    }),
  );
  const heights = new Float32Array(COLS * ROWS);
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLS; x++) {
      const wet = [grid.get(x, y), grid.get(x - 1, y), grid.get(x, y - 1), grid.get(x - 1, y - 1)].includes(WATER);
      heights[y * COLS + x] = o.heights ? o.heights(x, y) : wet ? 0 : (o.h ?? 0);
    }
  const w = new World(o.seed ?? 1, new Terrain(grid, heights));
  for (const [x, y, k] of props) w.setProp(x, y, k as 1 | 2 | 3);
  return w;
}

export const STEP = 1 / 60;

/** Run the world n frames with a fixed intent. */
export function run(w: World, frames: number, intent = { dx: 0, dy: 0, moving: false }): void {
  for (let i = 0; i < frames; i++) w.update(STEP, intent);
}

/** Walking along the map axes (+x is screen down-right, +y screen down-left). */
export const WALK = { px: { dx: 1, dy: 0, moving: true }, nx: { dx: -1, dy: 0, moving: true }, py: { dx: 0, dy: 1, moving: true }, ny: { dx: 0, dy: -1, moving: true } };

export { GRASS, SAND, WATER };
