// tools/verify-framing.mjs - does the palette brush the town in the opening view?
//
// HANDOFF.md's open gap: "The palette brushes the tower in the phone opening view". The question is a geometric one, so it
// is answered geometrically: project every block's world box through the live camera, take the screen-space bounding box of
// the town, and compare it with the palette strip's own client rect.
//
// THE MEASUREMENT BELONGS TO THIS FILE, NOT TO THE SUBJECT. The page is asked for three things only - its block map, its
// cell centres and its camera matrices - and the projection is done here from those raw numbers. A hook inside app.js that
// returned "the town's box" would let the subject decide its own answer.
//
// AND THE MEASUREMENT IS PROVED TO TRACK THE GEOMETRY BEFORE IT IS TRUSTED: a control moves the camera by a known amount and
// requires the box to move with it, then restores the camera and requires the box to return to the same pixels. A box that
// came from a constant, or from a stale camera, cannot pass that.
//
// Exit codes: 0 PASS, 1 FAIL (the town and the strip are not where the claim needs them), 2 CANNOT CHECK (no page, no
// blocks, or a control that did not fire - a different answer from "the framing is wrong").
//
// Usage: node tools/verify-framing.mjs --url http://127.0.0.1:8831/index.html [--w 390 --h 844] [--dpr 3] [--json]
import { spawn } from 'node:child_process';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('--url', 'http://127.0.0.1:8831/index.html');
const VW = Number(arg('--w', 390)), VH = Number(arg('--h', 844)), DPR = Number(arg('--dpr', 3));
const GAP = Number(arg('--gap', 4));            // px of clear air required between the strip and the town
const PORT = 9351;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const checks = [];                              // one collection; nothing writes a verdict until every check has run
const add = (name, kind, ok, detail) => checks.push({ name, kind, ok, detail });

const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--user-data-dir=/tmp/tidemill-frm-' + process.pid,
  `--remote-debugging-port=${PORT}`, '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--hide-scrollbars', `--window-size=${VW},${VH}`, 'about:blank'], { stdio: 'ignore' });

const finish = (out, code) => {
  const failed = checks.filter(c => !c.ok);
  const verdict = code === 0
    ? 'PASS - the town sits clear of the palette strip in the phone opening view'
    : code === 2
      ? 'CANNOT CHECK - ' + (failed.find(c => c.kind === 'harness')?.detail || 'the check could not be made')
      : 'FAIL - ' + failed.map(c => `[${c.kind}: ${c.name}] ${c.detail}`).join('; ');
  const body = { viewport: [VW, VH], dpr: DPR, checks, verdict };
  if (process.argv.includes('--json')) console.log(JSON.stringify(body, null, 1));
  else {
    for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} [${c.kind}] ${c.name}: ${c.detail}`);
    console.log('FRAMING RESULT: ' + verdict);
  }
  if (out) console.log(JSON.stringify(out, null, 1));
  process.exit(code);
};

async function version() { for (let i = 0; i < 100; i++) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) return r.json(); } catch (e) {} await sleep(100); } throw new Error('no devtools'); }

let ws, chromeLive = true;
try {
  const v = await version();
  ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
} catch (e) { add('devtools reachable', 'harness', false, 'no devtools endpoint: ' + e.message); chrome.kill(); finish(null, 2); }

let id = 0; const pending = new Map();
ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (m, p = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const { result: t } = await send('Target.createTarget', { url: 'about:blank' });
const { result: a } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
const sid = a.sessionId;
const s = (m, p = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: sid })); });
const ev = async expr => (await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

await s('Page.enable'); await s('Runtime.enable');
await s('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: DPR, mobile: true });
await s('Page.navigate', { url: URL_ });
let booted = false;
for (let i = 0; i < 150; i++) { if (await ev('!!window.__tm && document.querySelectorAll("#pal button").length > 2')) { booted = true; break; } await sleep(100); }
if (!booted) { add('page booted', 'harness', false, `no __tm after 15 s at ${URL_}`); ws.close(); chrome.kill(); finish(null, 2); }

// The camera the page booted with, and the strip it booted with.
await ev('__tm.controls.autoRotate = false');

// AND THE CAMERA HAS TO BE STILL BEFORE IT IS MEASURED. The boot sets a position and the controls damp towards it, so the
// first frame __tm exists is not the framing the player sees - measured in a fresh clone, the first read caught the camera
// mid-settle and returned a town box at x -1040..-525 while the settled box was 69..360, and the control that restores the
// camera then "failed" because it was comparing against a transient. Same class as the share gate's toast: an instrument
// that reads at a moment the subject is not in. Wait for two identical camera states 120 ms apart, and say CANNOT CHECK if
// the camera never settles rather than measuring a frame mid-flight.
const camState = () => ev('JSON.stringify(__tm.camera.position.toArray().map(v=>Math.round(v*1000)))+"|"+JSON.stringify(__tm.camera.quaternion.toArray().map(v=>Math.round(v*1000)))');
let prev = null, settled = false;
for (let i = 0; i < 40; i++) {
  const now = await camState();
  if (now && now === prev) { settled = true; break; }
  prev = now; await sleep(120);
}
if (!settled) { add('camera settled before measuring', 'harness', false, 'the camera was still moving after 4.8 s of polling'); ws.close(); chrome.kill(); finish(null, 2); }

// THE PROJECTION, DONE HERE. Column-major 4x4 multiply, then the perspective divide. Block world boxes come from the cell
// centre the page reports and the build's own base height formula (G0 + (k-1)*FH, floor thickness 1.0), widened by HALF so
// the box covers a block's footprint rather than a point - an over-estimate, which makes the overlap test stricter.
const measure = `(() => {
  const HALF = 0.95;
  const W = innerWidth, H = innerHeight;
  const cam = __tm.camera;
  const pm = cam.projectionMatrix.elements, vm = cam.matrixWorldInverse.elements;
  const cells = __tm.cells, blocks = __tm.blocks();
  if (!blocks || !blocks.size) return { error: 'no blocks in the scene' };
  const mul = (m, v) => [ m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12]*v[3], m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13]*v[3],
                          m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]*v[3], m[3]*v[0]+m[7]*v[1]+m[11]*v[2]+m[15]*v[3] ];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, behind = 0;
  for (const kk of blocks.keys()) {
    const c = Math.floor(kk / 32), k = kk % 32;
    const cell = cells[c]; if (!cell || !cell.c) return { error: 'cell ' + c + ' has no centre' };
    const y0 = 0.3 + (k - 1) * 1.0, y1 = y0 + 1.0;
    for (const x of [cell.c[0] - HALF, cell.c[0] + HALF]) for (const y of [y0, y1]) for (const z of [cell.c[1] - HALF, cell.c[1] + HALF]) {
      const e = mul(vm, [x, y, z, 1]);
      const cl = mul(pm, e);
      if (cl[3] <= 0) { behind++; continue; }
      const sx = (cl[0] / cl[3] * 0.5 + 0.5) * W, sy = (-cl[1] / cl[3] * 0.5 + 0.5) * H;
      if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
    }
  }
  if (!isFinite(minX)) return { error: 'every block projected behind the camera' };
  const pal = document.getElementById('pal'), pr = pal.getBoundingClientRect();
  // THE EDGE THAT MATTERS IS THE WIDEST THE STRIP CAN RENDER, not the box it has at rest: a selected swatch is scaled 1.22
  // about its centre, so it reaches 0.61 swatch-widths past its layout edge. Read from offset* so the live transform cannot
  // shrink the number the check is judged against.
  // The widest the strip can RENDER, ink included - the layout box, the 1.22 scale about the centre, and whatever the selected
  // or focused state draws outside that (1.5 px shadow, or a 3 px ring at 2 px offset). At 390 px: box 56, scaled 60.84, ink 64.34.
  let worst = pr.right;
  for (const b of pal.children) {
    const cs = getComputedStyle(b), ow = parseFloat(cs.outlineWidth) || 0, off = parseFloat(cs.outlineOffset) || 0;
    const ink = Math.max(0, off) + ow + (cs.boxShadow && cs.boxShadow !== 'none' ? 1.5 : 0);
    worst = Math.max(worst, pr.left + b.offsetLeft + b.offsetWidth / 2 + b.offsetWidth * 0.61 + ink);
  }
  return { town: [minX, minY, maxX, maxY].map(v => Math.round(v)), strip: [Math.round(pr.left), Math.round(pr.top), Math.round(pr.right), Math.round(pr.bottom)],
           stripWorst: Math.round(worst),
           blocks: blocks.size, behind, viewport: [W, H], camPos: cam.position.toArray().map(v => Math.round(v * 1000) / 1000) };
})()`;

const first = await ev(measure);
if (!first || first.error) { add('town projects onto the screen', 'harness', false, first?.error || 'measure returned nothing'); ws.close(); chrome.kill(); finish(first, 2); }

// CONTROL: move the camera by a known azimuth and require the box to move, then put it back and require the box to return.
const moved = await ev(`(() => { const c = __tm.camera, o = c.position.clone();
  c.position.set(o.x + 12, o.y, o.z); c.lookAt(__tm.controls.target); c.updateMatrixWorld(true);
  return __tm.camera.position.toArray(); })()`);
const second = await ev(measure);
await ev(`(() => { __tm.camera.position.set(${first.camPos[0]}, ${first.camPos[1]}, ${first.camPos[2]});
  __tm.camera.lookAt(__tm.controls.target); __tm.camera.updateMatrixWorld(true); })()`);
const third = await ev(measure);
const movedBy = second && !second.error ? Math.abs(second.town[0] - first.town[0]) + Math.abs(second.town[2] - first.town[2]) : 0;
add('control: the box follows the camera', 'harness', movedBy > 10, `camera moved 12 world units in x, town box moved ${movedBy} px across x (needs > 10)`);
const restored = third && !third.error && third.town.every((v, i) => Math.abs(v - first.town[i]) <= 1);
add('control: the box returns when the camera does', 'harness', !!restored, `restored box ${JSON.stringify(third?.town)} vs original ${JSON.stringify(first.town)}`);

// THE CHECKS THE CLAIM NEEDS.
const [tx0, ty0, tx1, ty1] = first.town, [sx0, sy0, sx1, sy1] = first.strip;
// THE OTHER FIXED THINGS OVER THE TOWN. The hint line sits at the bottom of the screen and the town is drawn behind it; on a
// landscape phone the line ran straight across the buildings. It is the same defect as the palette: fixed UI and the subject
// occupying the same pixels, at a width nobody had looked at.
const hint = await ev(`(()=>{const h=document.getElementById('hint'); if(!h) return null; const r=h.getBoundingClientRect();
  return {rect:[Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom)], text:(h.textContent||'').slice(0,40),
          shown: getComputedStyle(h).opacity !== '0' && getComputedStyle(h).visibility !== 'hidden'};})()`);
const stripEdge = first.stripWorst;
const overlapX = Math.max(0, Math.min(tx1, sx1) - Math.max(tx0, sx0));
const overlapY = Math.max(0, Math.min(ty1, sy1) - Math.max(ty0, sy0));
add('town clears the palette strip', 'subject', tx0 >= stripEdge + GAP,
  `town x ${tx0}..${tx1}; strip at rest ends at ${sx1}, its widest rendered edge (a selected swatch is scaled 1.22) is ${stripEdge}` +
  ` at y ${sy0}..${sy1}; gap ${tx0 - stripEdge} px (needs >= ${GAP})` +
  (overlapX > 0 && overlapY > 0 ? `; the town overlaps the strip at rest by ${overlapX} x ${overlapY} px` : ''));
add('town is fully on screen', 'subject', tx0 >= 0 && tx1 <= VW && ty0 >= 0 && ty1 <= VH,
  `town ${JSON.stringify(first.town)} inside 0,0..${VW},${VH}`);
add('town is not cropped by the strip side', 'subject', tx1 <= VW,
  `town right edge ${tx1} vs viewport width ${VW}`);
// AND THE FIXED THINGS AGAINST EACH OTHER. The hint, the strip and the title are all pinned over the canvas, and a change to
// one can move it into another: going to 48 px targets made the strip 720 px tall, and centred it ran through the hint band by
// 1,013 px2 at 390x844 and 2,027 px2 at 320x568 - a regression this gate did not look for because it only compared the town
// with each of them. Measured here as pairs, so the next change that moves one of them fails on the pair it broke.
const fixedPairs = await ev(`(()=>{const ids=['pal','hint','title'];
  const r=Object.fromEntries(ids.map(i=>{const e=document.getElementById(i); const b=e.getBoundingClientRect();
    return [i,[Math.round(b.left),Math.round(b.top),Math.round(b.right),Math.round(b.bottom)]];}));
  const ov=(a,b)=>Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
  return {rects:r, hintXPal:Math.round(ov(r.pal,r.hint)), palXTitle:Math.round(ov(r.pal,r.title)), hintXTitle:Math.round(ov(r.hint,r.title))};})()`);
add('the strip does not overlap the hint line', 'subject', fixedPairs.hintXPal === 0,
  `strip ${JSON.stringify(fixedPairs.rects.pal)} vs hint ${JSON.stringify(fixedPairs.rects.hint)}: overlap ${fixedPairs.hintXPal} px2`);
add('the strip does not overlap the title', 'subject', fixedPairs.palXTitle === 0,
  `overlap ${fixedPairs.palXTitle} px2`);
if (hint && hint.shown) {
  const [hx0, hy0, hx1, hy1] = hint.rect;
  const ox = Math.max(0, Math.min(tx1, hx1) - Math.max(tx0, hx0));
  const oy = Math.max(0, Math.min(ty1, hy1) - Math.max(ty0, hy0));
  add('hint line clears the town', 'subject', ox === 0 || oy === 0,
    `hint y ${hy0}..${hy1} x ${hx0}..${hx1}, town ${JSON.stringify(first.town)}` + (ox && oy ? `; they overlap by ${ox} x ${oy} px` : '; clear'));
}
add('every block projected in front of the camera', 'subject', first.behind === 0,
  `${first.behind} of ${first.blocks * 8} box corners behind the camera`);

ws.close(); chrome.kill();
const failed = checks.filter(c => !c.ok);
const code = failed.some(c => c.kind === 'harness') ? 2 : failed.length ? 1 : 0;
finish({ town: first.town, strip: first.strip, stripWorst: first.stripWorst, hint: hint && hint.rect, blocks: first.blocks, camPos: first.camPos }, code);
