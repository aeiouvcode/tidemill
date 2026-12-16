# Checkpoint - 2026-12-16 14:09 IST

v4 is live on main at commit 3a8a7cf (parent 9267d78), a two-file deploy: app.js and index.html.

Verified from the SERVED BYTES, not from the deploy's exit code. The poll waited until the bytes GitHub Pages served
matched the local files by sha256:

  app.js      3ec243a270d2de1b...   (44,914 -> 45,850 bytes)
  index.html  85d95be633c0f0ee...   ( 3,058 ->  6,979 bytes)

Then the live URL was measured with the same gates the build is developed against:

  framing, 390x844        PASS   town x 81..372, palette's widest rendered edge 72.34, gap 9 px
  framing, 844x390        PASS
  palette fit, 390x844    PASS   strip inside the viewport, selected swatch on screen, 15/15 five-point
  palette fit, 844x390    PASS
  palette fit, 320x568    PASS

What that replaced, measured on the same page with the same gates before the deploy:

  framing 390x844   FAIL   town x 33..324 against a strip edge of 61 - a 28 px overlap
  palette 844x390   FAIL   strip -135..525 in a 390 tall viewport, selected swatch off screen, 10/15 five-point
  palette 320x568   FAIL   strip -46..614 in 568, selected swatch off screen, 14/15 five-point

The gates live in the working lane, not in this repo: tools/verify-{framing,palette,gesture,share}.mjs (headless Chrome over
CDP) and tools/verify-halo.py (picture measurement). Each gate states what it measured and exits 2 with "CANNOT CHECK" when it
could not measure, so a pass never means "no result".
