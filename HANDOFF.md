# Handoff

## Current build: Tidemill v4 (live; last deploy 2026-12-16 14:09 IST)

Live: https://aeiouvcode.github.io/tidemill/ - commit 3a8a7cf on main. The 2026-09-24 build was b7a40cd0; the 2026-12-16
deploy carried two files, app.js and index.html, and changed nothing else.
v4 is the only main build. It replaced the earlier single-file index.html; that build is recoverable at commit 0c650137.

Files:
- index.html - shell + minimal UI (palette, undo / erase / share)
- app.js - the whole game (grid, building grammar, water, input, save)
- vendor/three.module.min.js (three@0.160.0) and vendor/OrbitControls.js (import rewritten to ./three.module.min.js). No CDN at runtime.

## Resume here

Any change to main must start from app.js/index.html at the current head. Never web-edit or redeploy the old single-file index.html - it would overwrite v4.
Deploy loop: build locally, headless-chrome render at 390x844, side-by-side vs the reference, commit via the Git Data API (fast-forward, no force), then poll Pages until the served md5 of every changed file matches local, then load once in the cloud browser.
Deploys go out only on the main agent's go, relaying the user's approval.

## Reference

The user's own Townscaper town: https://oskarstalberg.com/Townscaper/#Gi5zRAhcVVt21Tp1I-EoL5kWb7I-EoL5kutP3_c7
It shows a tall coral-red brick tower with an octagonal gold bell cap and finial, two narrow red gabled houses, a yellow cottage with bushes, a cobbled quay with red trim, thin dark railings and a T-shaped pier, and a soft foam halo on grey-teal water.
v4 opens on a recreation of this town.

## Open gaps (next pass)

- Foam ring still wider and whiter than the reference halo. Now measured rather than judged: on the phone capture the foam
  is a 22 px median band over five frames, covering 19.0-19.8% of the water in the crop. The reference has not been captured
  yet - Townscaper is a Unity build that renders only its loader under a headless browser - so this is a number without a
  comparison, not a closed gap.
- Shadow side of the red reads maroon; the reference stays coral
- No ambient occlusion
- Missing grammar: arches or stilts under floating blocks, stairs, a pop animation on placement
- Not yet checked on a real phone
- In landscape the hint line runs across the town's buildings (pre-existing; not caused by the 2026-12-16 deploy)

Fixed on 2026-12-16: the palette no longer brushes the tower in the phone opening view (the town is framed clear of the
strip's widest rendered edge, 9 px of air at 390 px wide), and the palette now fits a landscape phone - it was a fixed 660 px
column that ran off both ends of a 375 px viewport with the selected swatch off screen.

## Save format

URL hash and localStorage key tidemill.town.v3, format "g11.<base64 blocks>". Grid seed 11 is part of the format. Towns saved by pre-v4 builds do not load.

## Failed approaches

| Approach | Why it failed | Date |
| --- | --- | --- |
| execute-js with nested `await (await fetch())` or long multi-clause scripts for the PAT bridge | Wrapper throws "missing ) after argument list"; one await per statement works | 2026-09-24 |
