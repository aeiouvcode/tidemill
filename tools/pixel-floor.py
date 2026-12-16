#!/usr/bin/env python3
"""tools/pixel-floor.py - the animation floor of a page, measured the way the fleet standard needs it.

A page that animates cannot be compared pixel-for-pixel against a stored baseline: two captures of the SAME unchanged page
differ, and that difference is the floor below which no claim about a change can be made. This measures the floor and the
difference against a baseline in one run, so a report can say "25,178 against a floor of 5,079" instead of "unchanged".

THE METHOD, stated so another lane can reproduce it rather than guess:
  captures   the same viewport and the same device scale factor for every image, taken with tools/capture.mjs, which stops
             autoRotate and waits until the camera state is identical across 120 ms before it shoots - so a capture is of a
             settled camera, not of a camera mid-damp.
  spacing    the two floor captures are taken back to back, about 30 seconds apart, with no interaction in between. The water,
             the foam and the birds move; the camera does not.
  delta      per pixel, |a-b| summed over the three 8-bit RGB channels, counted as differing when that sum exceeds 24. That
             threshold ignores compression-level noise and 8-bit rounding and still catches a lit edge moving one pixel.
  report     the floor is the MEDIAN of the pairwise differences among the floor captures (median, not mean, so one odd frame
             cannot set the number), and the baseline difference is reported beside it with the excess.

  --floor A.png B.png [C.png ...]   two or more captures of the same unchanged page
  --baseline X.png                  optional: the stored baseline to compare against the first floor capture
  --mask-top PX                     optional: ignore the top PX rows (a title that fades is not a change to the town)

Prints JSON: floor, floor_pairs, baseline_diff, excess, differing regions in an 8x8 grid when --grid is passed.
"""
import argparse, json, sys, itertools
import numpy as np
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('--floor', nargs='+', required=True)
ap.add_argument('--baseline')
ap.add_argument('--mask-top', type=int, default=0)
ap.add_argument('--grid', action='store_true')
ap.add_argument('--threshold', type=int, default=24)
a = ap.parse_args()

def load(p):
    im = Image.open(p).convert('RGB'); return np.asarray(im).astype(int)

# THE FLOOR IS A PROPERTY OF THE GAP AS MUCH AS OF THE PAGE. Two captures a minute apart on a page with slower motion would give
# a larger floor, and a lane reproducing this number needs to know what gap it came from - so the capture times and the wall
# gap are printed with the number rather than left to the reader.
def stamp(p):
    import os, datetime
    return datetime.datetime.fromtimestamp(os.path.getmtime(p)).isoformat(timespec='seconds')

imgs = {p: load(p) for p in a.floor}
shapes = {p: v.shape for p, v in imgs.items()}
if len(set(shapes.values())) != 1:
    print(json.dumps({'error': 'captures differ in size - a floor is only meaningful at one viewport and DPR', 'shapes': {k: list(v) for k, v in shapes.items()}}))
    sys.exit(2)

def diff(A, B):
    d = np.abs(A - B).sum(axis=2) > a.threshold
    if a.mask_top: d[:a.mask_top, :] = False
    return d

pairs = list(itertools.combinations(a.floor, 2))
counts = [int(diff(imgs[p], imgs[q]).sum()) for p, q in pairs]
floor = int(np.median(counts)) if counts else 0
stamps = [stamp(p) for p in a.floor]
wall = ''
if len(stamps) > 1:
    import datetime
    wall = str(datetime.datetime.fromisoformat(stamps[-1]) - datetime.datetime.fromisoformat(stamps[0]))
out = {'floor': floor, 'floor_pairs': counts, 'captures': list(zip(a.floor, stamps)), 'wall_gap': wall, 'images': a.floor, 'size': list(next(iter(imgs.values())).shape[1::-1]), 'threshold': a.threshold}
if a.baseline:
    base = load(a.baseline)
    if base.shape != next(iter(imgs.values())).shape:
        out['baseline_error'] = f'size {base.shape} vs {next(iter(imgs.values())).shape}'
    else:
        d = diff(imgs[a.floor[0]], base)
        out['baseline_diff'] = int(d.sum()); out['excess'] = int(d.sum()) - floor
        if a.grid:
            H, W = d.shape
            out['grid'] = [[int(d[gy * H // 8:(gy + 1) * H // 8, gx * W // 8:(gx + 1) * W // 8].sum()) for gx in range(8)] for gy in range(8)]
print(json.dumps(out))
