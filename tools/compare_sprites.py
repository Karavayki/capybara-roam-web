#!/usr/bin/env python3
"""Board of capy2's original sprites (left) next to the redrawn ones (right), at game size.

    CAPY2=/path/to/capy2 python3 tools/compare_sprites.py OUT.png

Needs Pillow and numpy. Run after art/export_atlas.py.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
CAPY2 = os.environ.get("CAPY2", os.path.expanduser("~/capy2"))
SPRITES = os.path.join(HERE, "..", "public", "sprites")
BG = (110, 175, 90, 255)


def original(name, size, crop=None, threshold=230):
    """An original asset with its white background removed, scaled like capy2 scaled it."""
    im = Image.open(os.path.join(CAPY2, "assets", name)).convert("RGBA")
    if crop:
        im = im.crop(crop)
    im = im.resize(size, Image.LANCZOS)
    a = np.array(im)
    white = (a[:, :, 0] > threshold) & (a[:, :, 1] > threshold) & (a[:, :, 2] > threshold)
    a[white, 3] = 0
    return Image.fromarray(a)


def new(atlas, pages, key):
    f = atlas["frames"][key]
    im = pages[f["p"]].crop((f["x"], f["y"], f["x"] + f["w"], f["y"] + f["h"]))
    r = atlas["res"]
    return im.resize((max(1, f["w"] // r), max(1, f["h"] // r)), Image.LANCZOS)


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "compare.png"
    atlas = json.load(open(os.path.join(SPRITES, "atlas.json")))
    pages = [Image.open(os.path.join(SPRITES, p["file"])).convert("RGBA") for p in atlas["pages"]]
    rows = [
        ("capybara", original("capybara.png", (84, 84), (0, 0, 84, 84), 245), "capy/idle/0/0"),
        ("capybara back", original("capybara_back.png", (84, 84), None, 245), "capy/walk/0/5"),
        ("hedgehog", original("hedgehog.png", (42, 42), (0, 0, 42, 42)), "hog/idle/0/0"),
        ("hedgehog ball", original("hedgehog_ball.png", (28, 28)), "hog/ball/0/0"),
        ("opossum", original("opossum_down_left.png", (42, 42)).transpose(Image.FLIP_LEFT_RIGHT), "possum/idle/0/0"),
        ("opossum dead", original("opossum_dead.png", (42, 42)), "possum/dead/0/0"),
        ("piranha", original("piranha_down_left.png", (42, 42)), "fish/swim/0/4"),
        ("broccoli", original("broccoli.png", (32, 38)), "broccoli/static/0/0"),
        ("cactus", original("cactus.png", (38, 51)), "cactus/static/0/0"),
        ("pumpkin", original("pumpkin.png", (38, 38)), "pumpkin/static/0/0"),
    ]
    k = 2  # shown 2x so the details are visible
    cell = 100 * k
    board = Image.new("RGBA", (cell * 2 + 160, cell * len(rows) + 40), (245, 240, 230, 255))
    d = ImageDraw.Draw(board)
    d.text((170, 10), "capy2 (original)", fill=(0, 0, 0, 255))
    d.text((170 + cell, 10), "capybara-roam-web", fill=(0, 0, 0, 255))
    for i, (label, a, key) in enumerate(rows):
        y = 30 + i * cell
        d.text((10, y + cell // 2), label, fill=(0, 0, 0, 255))
        for j, im in enumerate((a, new(atlas, pages, key))):
            tile = Image.new("RGBA", (100, 50), BG)
            big = im.resize((im.width * k, im.height * k), Image.NEAREST)
            t = tile.resize((cell, cell - 4))
            t.alpha_composite(big, ((t.width - big.width) // 2, max(0, t.height - big.height - 4)))
            board.alpha_composite(t, (160 + j * cell, y))
    board.save(out)
    print("wrote", out)


if __name__ == "__main__":
    main()
