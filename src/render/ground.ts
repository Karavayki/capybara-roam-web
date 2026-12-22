/**
 * The ground (capy2: rendering/terrain_renderer.py).
 *
 * capy2 redrew every visible tile as a polygon each frame. The ground never changes, so
 * here it is built once per island as GPU geometry in 20 x 20 tile chunks, and each frame
 * only places the chunks near the camera (wrapped around the torus as needed).
 *
 * Each tile is drawn as two triangles split along its left-right diagonal, each shaded by
 * the same light that paints the sprites. Terrain.heightAt() follows the same two planes,
 * so anything standing on a tile touches exactly the ground drawn under it.
 */
import { Container, Graphics, GraphicsContext } from "pixi.js";
import { COLS, ROWS, type RGB, SH, SW, TILE_COLOURS, TILE_H, TILE_W, VIEW_R } from "../core/config";
import { ALL8, type Terrain, WATER, mod, wrapDelta } from "../core/terrain";

export const CHUNK = 20;
/** Screen pixels for one unit of model height (the sprite painter's cos(30 deg) * scale). */
export const PX_PER_UNIT = (TILE_W / 2) * Math.SQRT2 * Math.cos(Math.PI / 6);
const RELIEF = 2.2;
/** Light direction of the sprite painter (art/capy/render3d.py LIGHT), in map space. */
const LIGHT = (() => {
  const v = [(-0.55 + 0.3) / Math.SQRT2, (0.55 + 0.3) / Math.SQRT2, 0.85];
  const n = Math.hypot(v[0], v[1], v[2]);
  return v.map((c) => c / n);
})();

export function iso(x: number, y: number): [number, number] {
  return [(x - y) * (TILE_W / 2), (x + y) * (TILE_H / 2)];
}

function hex(c: RGB): number {
  return (Math.max(0, Math.min(255, Math.round(c[0]))) << 16) | (Math.max(0, Math.min(255, Math.round(c[1]))) << 8) | Math.max(0, Math.min(255, Math.round(c[2])));
}

function scaleRGB(c: RGB, k: number): RGB {
  return [c[0] * k, c[1] * k, c[2] * k];
}

/** Brightness of a triangle under the sprite light, 1.0 for flat ground. */
export function facetLight(p: number[][]): number {
  const ux = p[1][0] - p[0][0];
  const uy = p[1][1] - p[0][1];
  // heights are exaggerated for shading only, so the gentle hills read clearly (capy2 shaded them strongly too)
  const uz = ((p[1][2] - p[0][2]) / PX_PER_UNIT) * RELIEF;
  const vx = p[2][0] - p[0][0];
  const vy = p[2][1] - p[0][1];
  const vz = ((p[2][2] - p[0][2]) / PX_PER_UNIT) * RELIEF;
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  if (nz < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz);
  const ndl = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / len;
  const flat = LIGHT[2];
  return Math.max(0.84, Math.min(1.14, 0.55 + 0.45 * (ndl / flat)));
}

/** A small, fixed per-tile variation so big meadows don't look flat. */
function jitter(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) & 1023) / 1023;
}

/** Fill colour of one triangle, and the edge colour of its tile. */
export function tileColours(t: Terrain, x: number, y: number, pts: number[][]): { fill: number; edge: number } {
  const kind = t.grid.get(x, y);
  const pal = TILE_COLOURS[kind];
  let base: RGB = pal.fill;
  if (kind === WATER) {
    // open water (no land around) is a little deeper blue
    let open = true;
    for (const [dy, dx] of ALL8) if (t.grid.get(x + dx, y + dy) !== WATER) open = false;
    if (open) base = scaleRGB(base, 0.9);
  } else base = scaleRGB(base, 0.97 + 0.06 * jitter(x, y));
  const k = kind === WATER ? 1 : facetLight(pts);
  return { fill: hex(scaleRGB(base, k)), edge: hex(scaleRGB(pal.edge, 1 + 0.12 * (k - 1))) };
}

/** Build one chunk's geometry, in map-relative screen pixels (origin = map point (0, 0)). */
export function buildChunk(t: Terrain, cx: number, cy: number): GraphicsContext {
  const g = new GraphicsContext();
  const x0 = cx * CHUNK;
  const y0 = cy * CHUNK;
  const x1 = Math.min(COLS, x0 + CHUNK);
  const y1 = Math.min(ROWS, y0 + CHUNK);
  // back to front (by x + y) so a raised tile in front is drawn over the one behind it
  for (let s = x0 + y0; s <= x1 - 1 + y1 - 1; s++)
    for (let x = x0; x < x1; x++) {
      const y = s - x;
      if (y < y0 || y >= y1) continue;
      const hT = t.corner(x, y);
      const hR = t.corner(x + 1, y);
      const hB = t.corner(x + 1, y + 1);
      const hL = t.corner(x, y + 1);
      const [tx, ty] = iso(x, y);
      const [rx, ry] = iso(x + 1, y);
      const [bx, by] = iso(x + 1, y + 1);
      const [lx, ly] = iso(x, y + 1);
      const T = [tx, ty - hT];
      const R = [rx, ry - hR];
      const B = [bx, by - hB];
      const L = [lx, ly - hL];
      const up = tileColours(t, x, y, [
        [0, 0, hT],
        [1, 0, hR],
        [0, 1, hL],
      ]);
      const down = tileColours(t, x, y, [
        [1, 0, hR],
        [1, 1, hB],
        [0, 1, hL],
      ]);
      g.poly([...T, ...R, ...L]).fill(up.fill);
      g.poly([...R, ...B, ...L]).fill(down.fill);
      g.poly([...T, ...R, ...B, ...L]).stroke({ width: 1, color: up.edge, alpha: 0.55, alignment: 0.5 });
    }
  return g;
}

export class Ground {
  readonly layer = new Container();
  private contexts: GraphicsContext[] = [];
  private nodes: Graphics[] = [];
  private terrain: Terrain | null = null;
  readonly nx = Math.ceil(COLS / CHUNK);
  readonly ny = Math.ceil(ROWS / CHUNK);

  /** (Re)build the geometry for an island. */
  build(t: Terrain): void {
    if (t === this.terrain) return;
    this.terrain = t;
    for (const c of this.contexts) c.destroy();
    this.contexts = [];
    for (let cy = 0; cy < this.ny; cy++) for (let cx = 0; cx < this.nx; cx++) this.contexts.push(buildChunk(t, cx, cy));
    for (const n of this.nodes) n.destroy();
    this.nodes = this.contexts.map((c) => new Graphics(c));
  }

  /**
   * Place the chunks around the camera. (camX, camY) is the map point at the screen centre;
   * (ox, oy) is the screen offset of map point (0, 0). Returns how many chunks are shown.
   */
  place(camX: number, camY: number, ox: number, oy: number): number {
    this.layer.removeChildren();
    const order: [number, Graphics, number, number][] = [];
    for (let cy = 0; cy < this.ny; cy++)
      for (let cx = 0; cx < this.nx; cx++) {
        const midX = cx * CHUNK + CHUNK / 2;
        const midY = cy * CHUNK + CHUNK / 2;
        const dx = wrapDelta(camX, midX, COLS);
        const dy = wrapDelta(camY, midY, ROWS);
        const reach = VIEW_R + CHUNK / 2 + 1;
        if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
        // which copy of the chunk is next to the camera
        const shiftX = Math.round((camX + dx - midX) / COLS) * COLS;
        const shiftY = Math.round((camY + dy - midY) / ROWS) * ROWS;
        // skip chunks whose diamond (plus the tallest hill) is off the screen
        const [left] = iso(cx * CHUNK + shiftX, (cy + 1) * CHUNK + shiftY);
        const [right] = iso((cx + 1) * CHUNK + shiftX, cy * CHUNK + shiftY);
        const [, top] = iso(cx * CHUNK + shiftX, cy * CHUNK + shiftY);
        const [, bottom] = iso((cx + 1) * CHUNK + shiftX, (cy + 1) * CHUNK + shiftY);
        if (ox + right < 0 || ox + left > SW || oy + bottom < 0 || oy + top - 40 > SH) continue;
        order.push([midX + shiftX + midY + shiftY, this.nodes[cy * this.nx + cx], shiftX, shiftY]);
      }
    order.sort((a, b) => a[0] - b[0]);
    for (const [, node, sx, sy] of order) {
      const [px, py] = iso(sx, sy);
      node.position.set(ox + px, oy + py);
      this.layer.addChild(node);
    }
    return order.length;
  }
}

/**
 * For tests: how far (pixels) the ground in front of a point can rise above it on screen.
 * The ground is drawn under all sprites, so this must stay below zero: then no hill can
 * ever stand in front of an animal, and drawing the ground first is always right.
 * Stepping one tile toward the viewer along a map axis moves 16 px down the screen.
 */
export function maxOcclusion(t: Terrain): number {
  let worst = -Infinity;
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLS; x++) {
      const h = t.corner(x, y);
      worst = Math.max(worst, t.corner(mod(x + 1, COLS), y) - h - TILE_H / 2, t.corner(x, mod(y + 1, ROWS)) - h - TILE_H / 2);
    }
  return worst;
}
