/** The baked sprite atlas: every pose of every animal and prop, painted offline by art/export_atlas.py. */
import { Rectangle, Texture } from "pixi.js";

export interface FrameRec {
  p: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** where the feet (model origin) are, inside the frame, in atlas pixels */
  ax: number;
  ay: number;
}

export interface AtlasJson {
  res: number;
  dirs: number;
  pages: { file: string; w: number; h: number }[];
  frames: Record<string, FrameRec>;
}

export interface SpriteRef {
  tex: Texture;
  /** feet position inside the texture, in game pixels */
  ax: number;
  ay: number;
  /** size in game pixels */
  w: number;
  h: number;
  /** draw scale: atlas pixels -> game pixels */
  scale: number;
}

export class Atlas {
  json!: AtlasJson;
  private pages: Texture[] = [];
  private cache = new Map<string, SpriteRef>();

  async load(base: string): Promise<void> {
    this.json = await (await fetch(`${base}atlas.json`)).json();
    const images = await Promise.all(
      this.json.pages.map(
        (pg) =>
          new Promise<HTMLImageElement>((res, rej) => {
            const im = new Image();
            im.onload = () => res(im);
            im.onerror = () => rej(new Error(`could not load ${pg.file}`));
            im.src = `${base}${pg.file}`;
          }),
      ),
    );
    this.pages = images.map((im) => {
      const t = Texture.from(im);
      t.source.scaleMode = "linear";
      t.source.autoGenerateMipmaps = true;
      return t;
    });
  }

  has(key: string): boolean {
    return key in this.json.frames;
  }

  get(key: string): SpriteRef {
    let r = this.cache.get(key);
    if (r) return r;
    const f = this.json.frames[key];
    if (!f) throw new Error(`no sprite ${key}`);
    const k = 1 / this.json.res;
    const tex = new Texture({ source: this.pages[f.p].source, frame: new Rectangle(f.x, f.y, f.w, f.h) });
    r = { tex, ax: f.ax * k, ay: f.ay * k, w: f.w * k, h: f.h * k, scale: k };
    this.cache.set(key, r);
    return r;
  }

  /** name/pose/frame/direction, e.g. capy/walk/3/1 */
  pose(name: string, pose: string, frame: number, dir: number): SpriteRef {
    return this.get(`${name}/${pose}/${frame}/${dir}`);
  }

  prop(name: string, variant: number): SpriteRef {
    return this.get(`${name}/static/${variant}/0`);
  }
}
