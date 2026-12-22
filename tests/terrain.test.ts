/** The island generator and ground queries (capy2: tests/test_terrain_generator.py and test_terrain_query.py, which no longer ran). */
import { describe, expect, it } from "vitest";
import { COLS, ROWS } from "../src/core/config";
import { Rng } from "../src/core/rng";
import { ALL8, CARDINALS, DIAGONALS, GRASS, Grid, SAND, Stages, Terrain, WATER, generateTerrain, mod, wrapDelta } from "../src/core/terrain";
import { maxOcclusion } from "../src/render/ground";

const SEEDS = [1, 2, 3, 7, 42, 99, 1234, 98765];

describe.each(SEEDS)("generated island, seed %i", (seed) => {
  const { grid, heights } = generateTerrain(COLS, ROWS, new Rng(seed));
  const t = new Terrain(grid, heights);
  const each = (f: (x: number, y: number, v: number) => void) => {
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) f(x, y, grid.get(x, y));
  };

  it("has all three kinds of ground in sensible amounts", () => {
    const n = [0, 0, 0];
    each((_x, _y, v) => n[v]++);
    expect(n[GRASS]).toBeGreaterThan(500);
    expect(n[SAND]).toBeGreaterThan(500);
    expect(n[WATER]).toBeGreaterThan(1500);
  });

  it("has no lone water or sand cell", () => {
    each((x, y, v) => {
      if (v === GRASS) return;
      expect(grid.any(CARDINALS, x, y, v), `lone ${v} at ${x},${y}`).toBe(true);
    });
  });

  it("never lets grass touch water, not even at a corner", () => {
    each((x, y, v) => {
      if (v === GRASS) expect(grid.any(ALL8, x, y, WATER), `grass by water at ${x},${y}`).toBe(false);
    });
  });

  it("has no water cells touching only at a corner", () => {
    each((x, y, v) => {
      if (v !== WATER) return;
      for (const [dy, dx] of DIAGONALS)
        if (grid.get(x + dx, y + dy) === WATER) expect(grid.get(x, y + dy) === WATER || grid.get(x + dx, y) === WATER, `pinch at ${x},${y}`).toBe(true);
    });
  });

  it("has no sand spit with water on three sides", () => {
    each((x, y, v) => {
      if (v === SAND) expect(grid.count(CARDINALS, x, y, WATER)).toBeLessThanOrEqual(2);
    });
  });

  it("has no little bay with sand on three sides", () => {
    each((x, y, v) => {
      if (v === WATER) expect(grid.count(CARDINALS, x, y, SAND)).toBeLessThanOrEqual(2);
    });
  });

  it("puts every shore corner at sea level and keeps land above it", () => {
    each((x, y) => {
      const touching = [grid.get(x, y), grid.get(x - 1, y), grid.get(x, y - 1), grid.get(x - 1, y - 1)];
      const h = t.corner(x, y);
      if (touching.includes(WATER)) expect(h).toBe(0);
      else {
        expect(h).toBeGreaterThan(0);
        expect(h).toBeLessThanOrEqual(64 / 5 + 64 / 10 + 1e-3);
      }
    });
  });

  it("has gentle hills: no ground ever rises in front of something standing behind it", () => {
    expect(maxOcclusion(t)).toBeLessThan(0);
  });
});

describe("generation", () => {
  it("is the same for the same seed and differs for another", () => {
    const a = generateTerrain(COLS, ROWS, new Rng(5));
    const b = generateTerrain(COLS, ROWS, new Rng(5));
    const c = generateTerrain(COLS, ROWS, new Rng(6));
    expect(a.grid.cells).toEqual(b.grid.cells);
    expect(a.heights).toEqual(b.heights);
    expect(a.grid.cells).not.toEqual(c.grid.cells);
  });

  it("every 'until stable' stage settles", () => {
    // run the stages on pure noise and check that running each again changes nothing
    const rng = new Rng(77);
    let g = Stages.seed(60, 60, rng);
    for (const stage of [Stages.removeIsolated, Stages.breakDiagonalWater, Stages.shorelineBuffer, Stages.engulf, Stages.grassSeeding]) {
      g = stage(g);
      expect(stage(g).cells).toEqual(g.cells);
    }
  });

  it("wraps around: neighbours of the edge are on the other side", () => {
    const g = new Grid(4, 4);
    g.set(3, 0, WATER);
    expect(g.get(-1, 0)).toBe(WATER);
    expect(g.get(-1, 4)).toBe(WATER);
    expect(g.any(CARDINALS, 0, 0, WATER)).toBe(true);
  });
});

describe("ground queries", () => {
  // a 4 x 4 world: water in the middle 2 x 2, as in capy2's query tests
  const g = new Grid(4, 4);
  g.set(1, 1, WATER);
  g.set(2, 1, WATER);
  g.set(1, 2, WATER);
  g.set(2, 2, WATER);
  const t = new Terrain(g, new Float32Array(16));

  it("knows water from land, wrapping negative and too-large coordinates", () => {
    expect(t.isWater(1.5, 1.5)).toBe(true);
    expect(t.isWater(0.5, 0.5)).toBe(false);
    expect(t.isWater(-0.5, -0.5)).toBe(false); // wraps to (3.5, 3.5)
    expect(t.isWater(5.5, 5.5)).toBe(true); // wraps to (1.5, 1.5)
    expect(t.isWater(-2.5, -2.5)).toBe(true); // wraps to (1.5, 1.5)
  });

  it("measures how much of a footprint is over water", () => {
    expect(t.waterShare(2.0, 2.0)).toBeCloseTo(1, 5);
    expect(t.waterShare(0.4, 0.4)).toBeCloseTo(0, 5);
    const edge = t.waterShare(1.0, 2.0); // half the circle on water
    expect(edge).toBeGreaterThan(0.35);
    expect(edge).toBeLessThan(0.65);
    expect(t.waterShare(0.8, 2.0)).toBeLessThan(0.4);
    expect(t.waterShare(1.3, 2.0)).toBeGreaterThan(0.4);
  });

  it("the shortcut agrees with full sampling everywhere", () => {
    const { grid, heights } = generateTerrain(30, 30, new Rng(3));
    const tt = new Terrain(grid, heights);
    const full = (cx: number, cy: number) => {
      const r = 0.375;
      const step = (r * 2) / 6;
      let hits = 0;
      let total = 0;
      for (let i = 0; i < 7; i++)
        for (let j = 0; j < 7; j++) {
          const px = cx - r + i * step;
          const py = cy - r + j * step;
          if ((px - cx) ** 2 + (py - cy) ** 2 <= r * r + 1e-9) {
            total++;
            if (tt.isWater(px, py)) hits++;
          }
        }
      return hits / total;
    };
    const rng = new Rng(9);
    for (let k = 0; k < 3000; k++) {
      const x = rng.uniform(-30, 60);
      const y = rng.uniform(-30, 60);
      expect(tt.waterShare(x, y)).toBeCloseTo(full(x, y), 9);
    }
  });
});

describe("ground height", () => {
  it("matches the corner heights at the corners and follows the two drawn triangles", () => {
    const g = new Grid(3, 3);
    const h = new Float32Array(9);
    // corners of tile (0, 0): top (0,0) 0, right (1,0) 10, bottom (1,1) 30, left (0,1) 20
    h[0] = 0;
    h[1] = 10;
    h[4] = 30;
    h[3] = 20;
    const t = new Terrain(g, h);
    expect(t.heightAt(0, 0)).toBeCloseTo(0);
    expect(t.heightAt(0.999999, 0)).toBeCloseTo(10, 3);
    expect(t.heightAt(0, 0.999999)).toBeCloseTo(20, 3);
    expect(t.heightAt(0.999999, 0.999999)).toBeCloseTo(30, 3);
    // on the left-right diagonal both triangles agree: halfway between left and right
    expect(t.heightAt(0.5, 0.5)).toBeCloseTo(15);
    // the upper triangle is the plane through top, right and left
    expect(t.heightAt(0.25, 0.25)).toBeCloseTo(0 + 10 * 0.25 + 20 * 0.25);
    // the lower one through right, bottom and left
    expect(t.heightAt(0.75, 0.75)).toBeCloseTo(30 + (20 - 30) * 0.25 + (10 - 30) * 0.25);
  });

  it("is continuous across tile edges everywhere on a real island", () => {
    const { grid, heights } = generateTerrain(COLS, ROWS, new Rng(11));
    const t = new Terrain(grid, heights);
    const rng = new Rng(4);
    for (let k = 0; k < 2000; k++) {
      const x = rng.randint(0, COLS - 1) + (rng.random() < 0.5 ? 0 : rng.random());
      const y = rng.randint(0, ROWS - 1);
      expect(Math.abs(t.heightAt(x, y - 1e-7) - t.heightAt(x, y + 1e-7))).toBeLessThan(1e-3);
      const x2 = rng.randint(0, COLS - 1);
      const y2 = rng.uniform(0, ROWS);
      expect(Math.abs(t.heightAt(x2 - 1e-7, y2) - t.heightAt(x2 + 1e-7, y2))).toBeLessThan(1e-3);
    }
  });

  it("wraps", () => {
    const { grid, heights } = generateTerrain(COLS, ROWS, new Rng(12));
    const t = new Terrain(grid, heights);
    expect(t.heightAt(-0.3, 5.2)).toBeCloseTo(t.heightAt(COLS - 0.3, 5.2), 4);
    expect(t.heightAt(7.7, ROWS + 3.1)).toBeCloseTo(t.heightAt(7.7, 3.1), 4);
  });
});

describe("helpers", () => {
  it("mod and wrapDelta behave like Python's and pick the short way round", () => {
    expect(mod(-1, 100)).toBe(99);
    expect(mod(100, 100)).toBe(0);
    expect(mod(-0.5, 100)).toBeCloseTo(99.5);
    expect(mod(-1e-17, 100)).toBe(0); // would round to 100, outside the map
    expect(mod(-1e-17, 100)).toBeLessThan(100);
    expect(wrapDelta(98, 2, 100)).toBe(4);
    expect(wrapDelta(2, 98, 100)).toBe(-4);
    expect(wrapDelta(10, 20, 100)).toBe(10);
  });
});
