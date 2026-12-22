#!/usr/bin/env python3
"""Paint every sprite with the numpy ray-caster and pack them into PNG atlas pages.

    python3 art/export_atlas.py            # writes public/sprites/atlas-*.png and atlas.json

Needs only numpy and Pillow. Run it again only when the models change; the
PNGs it writes are committed, so building the game never needs Python.
"""
import json
import os
import sys
import time
from multiprocessing import Pool

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from capy import bake, render3d, sheets  # noqa: E402

OUT = os.path.join(HERE, "..", "public", "sprites")
PAGE = 2048
PAD = 2


def trim(img):
    """Crop to the non-transparent box; returns (crop, x0, y0)."""
    a = img[:, :, 3]
    ys, xs = np.nonzero(a)
    if len(xs) == 0:
        return img[:1, :1], 0, 0
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    return img[y0:y1, x0:x1], int(x0), int(y0)


def pack(items):
    """Shelf packing, tallest first. items: list of (key, w, h). Returns key -> (page, x, y)."""
    order = sorted(items, key=lambda it: (-it[2], -it[1]))
    pos = {}
    page, x, y, shelf = 0, PAD, PAD, 0
    for key, w, h in order:
        if x + w + PAD > PAGE:
            x, y, shelf = PAD, y + shelf + PAD, 0
        if y + h + PAD > PAGE:
            page, x, y, shelf = page + 1, PAD, PAD, 0
        pos[key] = (page, x, y)
        x += w + PAD
        shelf = max(shelf, h)
    return pos, page + 1


def check_edges(key, img):
    """A sprite touching its canvas edge was cut off: make the canvas bigger."""
    a = img[:, :, 3]
    if a[0].any() or a[-1].any() or a[:, 0].any() or a[:, -1].any():
        raise SystemExit("sprite %s touches the canvas edge" % (key,))


def check_grounded(key, low):
    """A standing model must touch the ground: not float above it, not sink into it."""
    if (key[0], key[1]) in bake.GROUNDED and not -0.004 <= low <= 0.012:
        raise SystemExit("sprite %s: lowest point at height %.3f, not on the ground" % (key, low))


def main():
    t0 = time.time()
    tasks = [t for t in bake.task_list() if t[0] != "capy"]
    out = {}
    # the capybara: cut from the reference sheets (one process; the sheets load once)
    capy = sheets.Frames()
    for task in bake.task_list():
        if task[0] == "capy":
            img, anchor = capy.get(task[1], task[2], task[3])
            check_edges(task, img)
            out[task] = (img, anchor)
    print("capybara: %d frames from the reference sheets  %.0fs" % (len(out), time.time() - t0), flush=True)
    with Pool(max(1, os.cpu_count() or 1)) as pool:
        for i, (task, img, anchor, low) in enumerate(pool.imap(bake.render, tasks, chunksize=2)):
            check_edges(task, img)
            check_grounded(task, low)
            out[task] = (img, anchor)
            if i % 50 == 0:
                print("%d/%d  %.0fs" % (i, len(tasks), time.time() - t0), flush=True)
    crops = {k: trim(img) for k, (img, _) in out.items()}
    pos, n_pages = pack([(k, c[0].shape[1], c[0].shape[0]) for k, c in crops.items()])
    pages = [np.zeros((PAGE, PAGE, 4), np.uint8) for _ in range(n_pages)]
    frames = {}
    for k, (crop, x0, y0) in crops.items():
        pg, x, y = pos[k]
        ch, cw = crop.shape[:2]
        pages[pg][y:y + ch, x:x + cw] = crop
        img, anchor = out[k]
        # ax, ay: where the model origin (the feet) sits, relative to the trimmed crop
        frames["/".join(str(v) for v in k)] = dict(p=pg, x=x, y=y, w=cw, h=ch,
                                                   ax=float(anchor[0] - x0), ay=float(anchor[1] - y0))
    os.makedirs(OUT, exist_ok=True)
    names = []
    for i, pg in enumerate(pages):
        used = max((f["y"] + f["h"] for f in frames.values() if f["p"] == i), default=1) + PAD
        h = PAGE if i < n_pages - 1 else min(PAGE, int(2 ** np.ceil(np.log2(used))))
        name = "atlas-%d.png" % i
        Image.fromarray(pg[:h]).save(os.path.join(OUT, name), optimize=True)
        names.append(dict(file=name, w=PAGE, h=h))
    # pages left over from an earlier, bigger atlas
    for f in os.listdir(OUT):
        if f.startswith("atlas-") and f.endswith(".png") and f not in {n["file"] for n in names}:
            os.remove(os.path.join(OUT, f))
    with open(os.path.join(OUT, "atlas.json"), "w") as fh:
        json.dump(dict(res=render3d.RES, dirs=bake.DIRS, pages=names, frames=frames), fh, separators=(",", ":"))
    print("%d sprites on %d pages in %.0fs" % (len(frames), n_pages, time.time() - t0))


if __name__ == "__main__":
    main()
