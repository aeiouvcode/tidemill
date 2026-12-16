#!/usr/bin/env python3
"""tools/measure-support.py - is a stilt DRAWN under the block, or is it only counted?

The support gate's numeric arm compares two counts, and a mutation that counts a support without drawing one walks straight
through it - watched: a build that incremented the counter and emitted no geometry passed. An earlier version of this file
measured "ink that is not the sea" under the block, and the same mutation passed that too, because a block's shadow on the
water is ink. Ink is not a stilt.

A stilt is a CONTIGUOUS NARROW RUN that starts at the block's underside and keeps going down. A shadow is a dark region that
lies on the water, so it does not start at the underside and it is not bounded by sea on both sides a few pixels out. This
measures those two properties and nothing about colour, because the palette belongs to the player and a stilt can be any of
them.

  --image  the PNG     --x, --y  the block's projected underside in CSS px
  --dpr    capture scale     --drop  how far below the underside to look, in CSS px     --half  strip half-width, CSS px

Prints JSON: run_px (how far the run reaches down), run_frac (of the strip), mid_width_px, sea_on_both_sides, stilt (bool).
Exit 0 when measured, 2 when the strip is off the image.
"""
import argparse, json, sys
import numpy as np
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('--image', required=True)
ap.add_argument('--x', type=float, required=True); ap.add_argument('--y', type=float, required=True)
ap.add_argument('--dpr', type=float, default=2); ap.add_argument('--drop', type=float, default=70)
# THE STRIP MUST BE WIDER THAN THE SUBJECT CAN RENDER, or a wide stilt fills it and the sea-on-both-sides test fails a good build.
# A level-5 block's stilt measured 44 px wide at dpr 2 against a 56 px strip; the strip is 88 px now.
ap.add_argument('--half', type=float, default=14)
a = ap.parse_args()

im = Image.open(a.image).convert('RGB')
px = np.asarray(im).astype(float)
H, W, _ = px.shape
x0 = int((a.x - a.half) * a.dpr); x1 = int((a.x + a.half) * a.dpr)
y0 = int((a.y + 2) * a.dpr); y1 = min(H, int((a.y + a.drop) * a.dpr))
if x0 < 0 or x1 > W or y0 < 0 or y1 <= y0:
    print(json.dumps({'error': f'strip {x0},{y0}..{x1},{y1} outside a {W}x{H} image'})); sys.exit(2)
strip = px[y0:y1, x0:x1]
# the sea is the frame's dominant colour; anything far from it in the strip is drawn geometry
q = (px // 8).astype(int); keys = q[:, :, 0] * 4096 + q[:, :, 1] * 64 + q[:, :, 2]
vals, counts = np.unique(keys, return_counts=True); k = vals[counts.argmax()]
bg = np.array([(k // 4096) * 8 + 4, ((k // 64) % 64) * 8 + 4, (k % 64) * 8 + 4], float)
ink = np.sqrt(((strip - bg) ** 2).sum(axis=2)) > 60

# THE RUN, STARTING AT THE UNDERSIDE. A row counts as part of the run when at least 15% of the strip is drawn on it; gaps of
# up to 2 rows are tolerated, because a stilt's own shading can dip toward the sea colour where it is lit edge-on.
rows = ink.mean(axis=1) >= 0.15
run, gap = 0, 0
for i, r in enumerate(rows):
    if r: run, gap = i + 1, 0
    else:
        gap += 1
        if gap > 2: break
mid = max(0, run // 2)
band = ink[min(mid, ink.shape[0] - 1)]
cols = np.nonzero(band)[0]
if len(cols):
    lo, hi = int(cols.min()), int(cols.max())
    width_px = hi - lo + 1
    sea_both = lo >= 2 and hi <= band.shape[0] - 3
else:
    width_px, sea_both = 0, False
run_frac = run / max(1, ink.shape[0])
# CONTIGUITY IS THE DISCRIMINATOR AND IT IS THE ONLY TERM THAT IS ASSERTED. Two attempts at a narrowness test - a width bound
# and a "sea on both sides of the strip" test - each failed a GOOD build: the same stilt measures 31 to 44 px wide depending on
# how high the block sits and where its lit edge falls, and a strip wide enough for the widest one then catches neighbouring
# geometry. What separates a stilt from a shadow is not its width but that it starts at the underside and keeps going: the
# counter-only mutation reaches 0.11 to 0.18 of the strip, a real stilt reaches 1.0. Width and sea are reported, not asserted.
stilt = run_frac >= 0.7
print(json.dumps({'strip': [x0, y0, x1, y1], 'strip_px_h': int(ink.shape[0]), 'run_px': int(run),
                  'run_frac': round(float(run_frac), 3), 'mid_width_px': int(width_px), 'sea_on_both_sides': bool(sea_both),
                  'stilt': bool(stilt), 'sea': [int(v) for v in bg]}))
