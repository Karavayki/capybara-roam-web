"""The list of every sprite the game uses, and how to paint each one.

    task = (name, pose, frame, direction)

Animals are painted in 8 directions (direction d faces yaw d * 45 degrees; d = 0 is
map +x, which is screen down-right). Props have variants instead of directions.
"""
import math

import numpy as np

from . import models, render3d

DIRS = 8

# name: (scale, canvas size at 2x, anchor at 2x, {pose: frames})
ANIMALS = {
    "capy": (1.65, (300, 280), (150, 205),
             {"walk": 8, "idle": 4, "eat": 4, "dive": 4, "swim": 4, "shake": 4, "hurt": 1}),
    "hog": (1.35, (140, 140), (70, 104), {"walk": 6, "idle": 4, "ball": 1}),
    "possum": (1.32, (200, 150), (100, 104), {"walk": 6, "idle": 4, "dead": 1}),
    "fish": (1.75, (170, 120), (85, 70), {"swim": 4}),
}

# name: (variants, scale, canvas, anchor)
PROPS = {
    "broccoli": (3, 1.38, (130, 200), (65, 170)),
    "cactus": (2, 1.35, (150, 210), (75, 180)),
    "pumpkin": (1, 1.18, (130, 130), (65, 100)),
}

SWIM_DEPTH = 0.34     # how far the capybara sinks when swimming (model units)
FISH_RISE = 0.05      # how much of the piranha shows above the surface


def task_list():
    tasks = []
    # the capybara walking first, so a loading screen could show it early
    for name, (_, _, _, poses) in ANIMALS.items():
        order = ["walk"] + [p for p in poses if p != "walk"] if "walk" in poses else list(poses)
        for pose in order:
            for f in range(poses[pose]):
                for d in range(DIRS):
                    tasks.append((name, pose, f, d))
    for name, (variants, _, _, _) in PROPS.items():
        for v in range(variants):
            tasks.append((name, "static", v, 0))
    return tasks


def render(task):
    name, pose, f, d = task
    yaw = d * 2 * math.pi / DIRS
    water_z = None
    if name in ANIMALS:
        k, size, anchor, poses = ANIMALS[name]
        n = poses[pose]
        phase = f / n
        if name == "capy":
            blink = pose == "idle" and f == n - 1
            prims = models.capybara(pose, phase, blink=blink)
            if pose == "swim":
                prims = render3d.transform(prims, np.eye(3), (0, 0, -SWIM_DEPTH))
                water_z = 0.0
        elif name == "hog":
            if pose == "ball":
                prims = models.hedgehog_ball()
            else:
                prims = models.hedgehog(pose, phase, blink=pose == "idle" and f == n - 1)
        elif name == "possum":
            prims = models.opossum(pose, phase, blink=pose == "idle" and f == n - 1)
        else:
            prims = models.piranha(pose, phase, z0=FISH_RISE)
            water_z = 0.0
        prims = models.scale(prims, k)
        if water_z is not None:
            water_z *= k
    else:
        _, k, size, anchor = PROPS[name]
        prims = models.scale(getattr(models, name)(f), k)
        yaw = 0.0
    if (name, pose) in GROUNDED:
        # plant it: the lowest foot rests exactly on the ground in every frame, so a stride
        # (legs spread, body lower) never makes the animal hover
        prims = render3d.transform(prims, np.eye(3), (0, 0, -lowest_point(prims)))
    img = render3d.paint(prims, size, anchor, yaw=yaw, water_z=water_z)
    return task, img, anchor, lowest_point(prims)


def lowest_point(prims):
    """Height of the lowest point of a model: 0 means it stands exactly on the ground."""
    low = math.inf
    for p in prims:
        if isinstance(p, render3d.Ellipsoid):
            m = p.rot @ np.diag(p.radii ** 2) @ p.rot.T
            low = min(low, p.center[2] - math.sqrt(m[2, 2]))
        else:
            low = min(low, float(p.verts[:, 2].min()))
    return low


# poses whose models must stand exactly on the ground (lowest point at height 0)
GROUNDED = {("capy", "walk"), ("capy", "idle"), ("capy", "eat"), ("hog", "walk"), ("hog", "idle"),
            ("hog", "ball"), ("possum", "walk"), ("possum", "idle"), ("possum", "dead"),
            ("broccoli", "static"), ("cactus", "static"), ("pumpkin", "static")}
