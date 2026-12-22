/**
 * The island map: tile types and corner heights (capy2: world/terrain_generator.py,
 * world/terrain_query.py, world/tile.py).
 *
 * Tiles live in flat byte arrays, index = y * cols + x, and every lookup wraps around
 * (the world is a torus). Heights are stored per grid vertex: vertex (x, y) is the
 * top corner of tile (x, y). They are in screen pixels, the way capy2 drew them.
 */
import type { Rng } from "./rng";

export const GRASS = 0;
export const SAND = 1;
export const WATER = 2;
export type Tile = typeof GRASS | typeof SAND | typeof WATER;

export const CARDINALS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
export const DIAGONALS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];
export const ALL8: readonly (readonly [number, number])[] = [...CARDINALS, ...DIAGONALS];

/**
 * Python-style modulo: the result has the sign of the divisor, always in [0, n).
 * (-1e-17 % 100 + 100 rounds to exactly 100 in floating point; that must wrap to 0.)
 */
export function mod(a: number, n: number): number {
  const r = a % n;
  const v = r < 0 ? r + n : r;
  return v >= n ? 0 : v;
}

/** Shortest signed distance from a to b on a ring of length n. */
export function wrapDelta(a: number, b: number, n: number): number {
  let d = b - a;
  if (d > n / 2) d -= n;
  else if (d < -n / 2) d += n;
  return d;
}

/** A tile grid with wrapped access. */
export class Grid {
  readonly cells: Uint8Array;
  constructor(
    readonly cols: number,
    readonly rows: number,
    cells?: Uint8Array,
  ) {
    this.cells = cells ?? new Uint8Array(cols * rows);
  }
  get(x: number, y: number): number {
    return this.cells[mod(y, this.rows) * this.cols + mod(x, this.cols)];
  }
  set(x: number, y: number, v: number): void {
    this.cells[mod(y, this.rows) * this.cols + mod(x, this.cols)] = v;
  }
  clone(): Grid {
    return new Grid(this.cols, this.rows, this.cells.slice());
  }
  count(dirs: readonly (readonly [number, number])[], x: number, y: number, v: number): number {
    let n = 0;
    for (const [dy, dx] of dirs) if (this.get(x + dx, y + dy) === v) n++;
    return n;
  }
  any(dirs: readonly (readonly [number, number])[], x: number, y: number, v: number): boolean {
    for (const [dy, dx] of dirs) if (this.get(x + dx, y + dy) === v) return true;
    return false;
  }
}

/** Passes that repeat "until nothing changes" stop here at the latest (none has needed more than ~30). */
const MAX_PASSES = 500;

/**
 * The generation pipeline, stage by stage as in capy2. Each stage reads a snapshot of the
 * grid and writes a new one, so cells never see half-updated neighbours.
 */
export const Stages = {
  seed(cols: number, rows: number, rng: Rng): Grid {
    const g = new Grid(cols, rows);
    for (let i = 0; i < g.cells.length; i++) {
      const r = rng.random();
      g.cells[i] = r < 0.52 ? WATER : r < 0.54 ? SAND : GRASS;
    }
    return g;
  },

  /** Lone water or sand cells (no same-type neighbour) become grass; grass with no land around becomes water. */
  removeIsolated(grid: Grid): Grid {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let changed = false;
      const next = grid.clone();
      for (let y = 0; y < grid.rows; y++)
        for (let x = 0; x < grid.cols; x++) {
          const cur = grid.get(x, y);
          if (cur === GRASS) {
            if (!grid.any(CARDINALS, x, y, GRASS) && !grid.any(CARDINALS, x, y, SAND)) {
              next.set(x, y, WATER);
              changed = true;
            }
          } else if (!grid.any(CARDINALS, x, y, cur)) {
            next.set(x, y, GRASS);
            changed = true;
          }
        }
      grid = next;
      if (!changed) break;
    }
    return grid;
  },

  /**
   * Water cells touching only at a corner pinch visually; the one with fewer water
   * neighbours turns to sand. Like capy2, at most one fix per row and pass.
   */
  breakDiagonalWater(grid: Grid): Grid {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let changed = false;
      const next = grid.clone();
      for (let y = 0; y < grid.rows; y++) {
        let rowChanged = false;
        for (let x = 0; x < grid.cols && !rowChanged; x++) {
          if (grid.get(x, y) !== WATER) continue;
          for (const [dy, dx] of DIAGONALS) {
            if (grid.get(x + dx, y + dy) !== WATER) continue;
            if (grid.get(x, y + dy) === WATER || grid.get(x + dx, y) === WATER) continue;
            if (grid.count(CARDINALS, x + dx, y + dy, WATER) <= grid.count(CARDINALS, x, y, WATER)) next.set(x + dx, y + dy, SAND);
            else next.set(x, y, SAND);
            changed = rowChanged = true;
            break;
          }
        }
      }
      grid = next;
      if (!changed) break;
    }
    return grid;
  },

  /** Grass may not touch water, not even at a corner: it becomes a sandy shore. */
  shorelineBuffer(grid: Grid): Grid {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let changed = false;
      const next = grid.clone();
      for (let y = 0; y < grid.rows; y++)
        for (let x = 0; x < grid.cols; x++)
          if (grid.get(x, y) === GRASS && grid.any(ALL8, x, y, WATER)) {
            next.set(x, y, SAND);
            changed = true;
          }
      grid = next;
      if (!changed) break;
    }
    return grid;
  },

  /** Thin spits and bays are swallowed: sand with 3+ water sides floods, water with 3+ sand sides silts up. */
  engulf(grid: Grid): Grid {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let changed = false;
      const next = grid.clone();
      for (let y = 0; y < grid.rows; y++)
        for (let x = 0; x < grid.cols; x++) {
          const cur = grid.get(x, y);
          if (cur === GRASS) continue;
          if (cur === SAND && grid.count(CARDINALS, x, y, WATER) > 2) {
            next.set(x, y, WATER);
            changed = true;
          } else if (cur === WATER && grid.count(CARDINALS, x, y, SAND) > 2) {
            next.set(x, y, SAND);
            changed = true;
          }
        }
      grid = next;
      if (!changed) break;
    }
    return grid;
  },

  /** Sand squeezed between water on two opposite sides becomes water (one pass). */
  narrowSand(grid: Grid): Grid {
    const next = grid.clone();
    for (let y = 0; y < grid.rows; y++)
      for (let x = 0; x < grid.cols; x++) {
        if (grid.get(x, y) !== SAND) continue;
        const vert = grid.get(x, y - 1) === WATER && grid.get(x, y + 1) === WATER;
        const horiz = grid.get(x - 1, y) === WATER && grid.get(x + 1, y) === WATER;
        if (vert || horiz) next.set(x, y, WATER);
      }
    return next;
  },

  /** Sand well away from water (no water among the 8 neighbours) grows into grass. */
  grassSeeding(grid: Grid): Grid {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let changed = false;
      const next = grid.clone();
      for (let y = 0; y < grid.rows; y++)
        for (let x = 0; x < grid.cols; x++)
          if (grid.get(x, y) === SAND && !grid.any(ALL8, x, y, WATER)) {
            next.set(x, y, GRASS);
            changed = true;
          }
      grid = next;
      if (!changed) break;
    }
    return grid;
  },

  /**
   * Corner heights, in screen pixels: 0 wherever a corner touches water (so every shore
   * meets the sea at the same level), a little for sand, more for grass, then a 3x3 blur
   * over land corners for gently rolling hills.
   */
  heights(grid: Grid, rng: Rng): Float32Array {
    const { cols, rows } = grid;
    const BASE = 64;
    const raw = new Float32Array(cols * rows);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const around = [grid.get(x, y), grid.get(x - 1, y), grid.get(x, y - 1), grid.get(x - 1, y - 1)];
        let h: number;
        if (around.includes(WATER)) h = 0;
        else if (around.includes(SAND)) h = rng.uniform(2, BASE / 5);
        else h = rng.uniform(BASE / 10, BASE / 5 + BASE / 10);
        raw[y * cols + x] = h;
      }
    const out = new Float32Array(cols * rows);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        if (raw[y * cols + x] === 0) continue;
        let total = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const v = raw[mod(y + dy, rows) * cols + mod(x + dx, cols)];
            if (v > 0) {
              total += v;
              n++;
            }
          }
        out[y * cols + x] = n ? total / n : 0;
      }
    return out;
  },
};

function sameCells(a: Uint8Array, b: Uint8Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function generateTerrain(cols: number, rows: number, rng: Rng): { grid: Grid; heights: Float32Array } {
  let g = Stages.seed(cols, rows, rng);
  g = Stages.removeIsolated(g);
  g = Stages.breakDiagonalWater(g);
  g = Stages.removeIsolated(g);
  g = Stages.shorelineBuffer(g);
  g = Stages.engulf(g);
  g = Stages.narrowSand(g);
  g = Stages.breakDiagonalWater(g);
  g = Stages.removeIsolated(g);
  // capy2 stopped here, but the corner fix above leaves new sand spits behind, which its own
  // tests said must not exist. Repeating the clean-up until nothing changes removes them.
  for (let round = 0; round < 20; round++) {
    const before = g.cells;
    g = Stages.removeIsolated(Stages.breakDiagonalWater(Stages.narrowSand(Stages.engulf(g))));
    if (sameCells(before, g.cells)) break;
  }
  g = Stages.grassSeeding(g);
  return { grid: g, heights: Stages.heights(g, rng) };
}

/** Read-only questions about the ground at any point of the continuous map. */
export class Terrain {
  readonly cols: number;
  readonly rows: number;
  constructor(
    readonly grid: Grid,
    readonly heights: Float32Array,
  ) {
    this.cols = grid.cols;
    this.rows = grid.rows;
  }

  /** Height of a grid corner, in pixels. */
  corner(x: number, y: number): number {
    return this.heights[mod(y, this.rows) * this.cols + mod(x, this.cols)];
  }

  /**
   * Ground height (pixels) at a point. The tile is drawn as two triangles split along
   * its left-right diagonal (see render/ground.ts), so this follows the same two planes:
   * whatever stands on a point sits exactly on the ground that is drawn there.
   */
  heightAt(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const top = this.corner(ix, iy);
    const right = this.corner(ix + 1, iy);
    const bottom = this.corner(ix + 1, iy + 1);
    const left = this.corner(ix, iy + 1);
    // the left (0,1) - right (1,0) diagonal is fx + fy = 1
    if (fx + fy <= 1) return top + (right - top) * fx + (left - top) * fy;
    return bottom + (left - bottom) * (1 - fx) + (right - bottom) * (1 - fy);
  }

  tile(x: number, y: number): number {
    return this.grid.get(Math.floor(x), Math.floor(y));
  }

  isWater(x: number, y: number): boolean {
    return this.tile(x, y) === WATER;
  }

  /**
   * Share of a round footprint (radius 0.375 tiles) that lies over water, sampled on a
   * 7 x 7 grid clipped to the circle (37 points), as capy2 did. The footprint spans at
   * most 2 x 2 tiles, so when those are all one kind the answer is known at once.
   */
  waterShare(cx: number, cy: number, radius = 0.375, res = 7): number {
    const x0 = Math.floor(cx - radius);
    const y0 = Math.floor(cy - radius);
    const x1 = Math.floor(cx + radius);
    const y1 = Math.floor(cy + radius);
    let wet = 0;
    let dry = 0;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        if (this.grid.get(x, y) === WATER) wet++;
        else dry++;
      }
    if (wet === 0) return 0;
    if (dry === 0) return 1;
    const step = (radius * 2) / (res - 1);
    const r2 = radius * radius + 1e-9;
    let hits = 0;
    let total = 0;
    for (let i = 0; i < res; i++)
      for (let j = 0; j < res; j++) {
        const px = cx - radius + i * step;
        const py = cy - radius + j * step;
        if ((px - cx) ** 2 + (py - cy) ** 2 <= r2) {
          total++;
          if (this.isWater(px, py)) hits++;
        }
      }
    return total ? hits / total : 0;
  }
}
