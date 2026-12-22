/** Small 2D-canvas helpers for the textures painted at start-up (shadows, dots, panels, text). */
import { CanvasSource, Texture } from "pixi.js";
import type { RGB } from "../core/config";

export type RGBA = readonly [number, number, number, number];

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function css(c: RGB | RGBA): string {
  const a = c.length === 4 ? c[3] / 255 : 1;
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
}

/** A texture from a canvas painted at `res` device pixels per game pixel (it shows at game size). */
export function canvasTexture(c: HTMLCanvasElement, res = 1): Texture {
  return new Texture({ source: new CanvasSource({ resource: c, resolution: res, scaleMode: "linear" }) });
}
