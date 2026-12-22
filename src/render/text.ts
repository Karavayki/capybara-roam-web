/** Cached outlined text (DejaVu Sans Bold), from puppy-home-web, drawn sharp on high-density screens. */
import { Texture } from "pixi.js";
import type { RGB } from "../core/config";
import { canvasTexture, css, makeCanvas } from "./canvas";

export const FONT = "DejaVuGame";

export interface TextImage {
  tex: Texture;
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

export interface TextOpts {
  color?: RGB;
  outline?: RGB | null;
  ow?: number;
  shadow?: boolean;
}

export type Anchor = "center" | "midleft" | "midright" | "topleft" | "midtop";

/** Metrics of DejaVu Sans Bold as pygame/SDL_ttf reports them. */
function metrics(size: number) {
  return { asc: Math.ceil(size * 0.928), desc: Math.floor(size * 0.236) };
}

const measureCtx = () => makeCanvas(1, 1).getContext("2d")!;

export class TextRenderer {
  /** device pixels per game pixel: text is drawn this much finer and shown at game size */
  resolution = 1;
  private cache = new Map<string, TextImage>();
  private retired: Texture[] = [];
  private m = measureCtx();

  /** One glyph run in a single colour, the way font.render() returns it. */
  private raw(s: string, size: number, color: RGB): HTMLCanvasElement {
    const { asc, desc } = metrics(size);
    this.m.font = `${size}px ${FONT}`;
    const w = Math.max(1, Math.ceil(this.m.measureText(s).width));
    const c = makeCanvas(w, asc + desc);
    const g = c.getContext("2d")!;
    g.font = `${size}px ${FONT}`;
    g.textBaseline = "alphabetic";
    g.fillStyle = css(color);
    g.fillText(s, 0, asc);
    return c;
  }

  renderCanvas(s: string, size: number, o: TextOpts = {}): HTMLCanvasElement {
    const color = o.color ?? [255, 255, 255];
    const outline = o.outline === undefined ? ([46, 30, 40] as RGB) : o.outline;
    const ow = o.ow ?? 2;
    const shadow = o.shadow ?? true;
    const base = this.raw(s, size, color);
    if (outline === null) return base;
    const ol = this.raw(s, size, outline);
    const w = base.width + ow * 2;
    const h = base.height + ow * 2 + (shadow ? 3 : 0);
    const out = makeCanvas(w, h);
    const g = out.getContext("2d")!;
    if (shadow) {
      const sh = this.raw(s, size, [0, 0, 0]);
      g.globalAlpha = 90 / 255;
      for (let dx = -ow; dx <= ow; dx++) g.drawImage(sh, ow + dx, ow + 3);
      g.globalAlpha = 1;
    }
    for (let dx = -ow; dx <= ow; dx++)
      for (let dy = -ow; dy <= ow; dy++) if (dx * dx + dy * dy <= ow * ow + 1) g.drawImage(ol, ow + dx, ow + dy);
    g.drawImage(base, ow, ow);
    return out;
  }

  render(s: string, size: number, o: TextOpts = {}): TextImage {
    const key = `${s}|${size}|${o.color ?? ""}|${o.outline === undefined ? "d" : o.outline}|${o.ow ?? 2}|${o.shadow ?? true}`;
    let t = this.cache.get(key);
    if (t) return t;
    const r = this.resolution;
    const canvas = this.renderCanvas(s, size * r, { ...o, ow: (o.ow ?? 2) * r });
    const tex = canvasTexture(canvas, r);
    t = { tex, canvas, w: canvas.width / r, h: canvas.height / r };
    if (this.cache.size > 600) {
      for (const v of this.cache.values()) this.retired.push(v.tex);
      this.cache.clear();
    }
    this.cache.set(key, t);
    return t;
  }

  /** Free textures dropped from the cache; call between frames, never mid-frame. */
  collect(): void {
    for (const t of this.retired) t.destroy(true);
    this.retired = [];
  }

  /** Top-left position for an image placed with a pygame rect anchor. */
  static place(w: number, h: number, pos: readonly [number, number], anchor: Anchor = "center"): [number, number] {
    const [x, y] = pos;
    switch (anchor) {
      case "center":
        return [x - Math.trunc(w / 2), y - Math.trunc(h / 2)];
      case "midleft":
        return [x, y - Math.trunc(h / 2)];
      case "midright":
        return [x - w, y - Math.trunc(h / 2)];
      case "midtop":
        return [x - Math.trunc(w / 2), y];
      default:
        return [x, y];
    }
  }
}

export async function loadFont(url: string): Promise<void> {
  const face = new FontFace(FONT, `url(${url})`);
  await face.load();
  document.fonts.add(face);
}
