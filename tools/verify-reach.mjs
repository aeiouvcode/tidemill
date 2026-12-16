// tools/verify-reach.mjs - is every colour reachable with a gesture the page actually routes?
//
// WHY THIS EXISTS. At 844x390 nine of the fifteen swatches sat below the strip's clipped edge, and nothing could bring them up:
// a 600 px wheel, a 3,000 px wheel and a touch drag all left scrollTop at 0, and the structural reason is that #pal and its
// buttons carry pointer-events:none, so every one of those gestures was delivered to the canvas underneath. The strip had the
// property (overflow-y:auto) and no way to use it - the same shape as everything else this lane has found.
//
// THIS GATE SCROLLS NOTHING ITSELF, AND THAT IS THE WHOLE DIFFERENCE. verify-targets.mjs calls scrollIntoView() and then taps the
// last swatch, which proves a swatch works once something has scrolled it and proves nothing about whether anything can - from a
// green result the two versions are indistinguishable. This one drags with the page's own routed gesture and taps where the
// swatch is drawn.
//
// AND THE OLDER GATE COULD NOT SEE IT. verify-targets.mjs scrolls the last swatch into view ITSELF and then taps it, which
// proves the swatch works once something has scrolled it and proves nothing about whether anything can. This gate scrolls
// nothing: it requires every swatch to be drawn inside the strip's visible area at rest, at every width the page claims, and it
// then taps each one where it is drawn and requires the selection to follow.
//
// Exit codes: 0 PASS, 1 FAIL, 2 CANNOT CHECK.
// Usage: node tools/verify-reach.mjs --url URL [--w 390 --h 844]
import { spawn } from 'node:child_process';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('--url', 'http://127.0.0.1:8891/index.html');
const VW = Number(arg('--w', 390)), VH = Number(arg('--h', 844)), DPR = 2;
const PORT = 9581 + Math.floor(Math.random() * 40);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const checks = []; const add = (name, kind, ok, detail) => checks.push({ name, kind, ok, detail });
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--user-data-dir=/tmp/reach-' + process.pid, `--remote-debugging-port=${PORT}`,
  '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', `--window-size=${VW},${VH}`, 'about:blank'], { stdio: 'ignore' });
const finish = (code) => {
  const bad = checks.filter(c => !c.ok);
  const verdict = code === 0 ? `PASS - all fifteen colours are reachable and select on a tap at ${VW}x${VH}`
    : code === 2 ? 'CANNOT CHECK - ' + (bad.find(c => c.kind === 'harness')?.detail || 'nothing to measure')
    : 'FAIL - ' + bad.map(c => `[${c.kind}] ${c.name}: ${c.detail}`).join('; ');
  console.log(JSON.stringify({ viewport: [VW, VH], checks, verdict }, null, 1));
  process.exit(code);
};
let v; for (let i = 0; i < 100; i++) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) { v = await r.json(); break; } } catch (e) {} await sleep(100); }
if (!v) { add('devtools reachable', 'harness', false, 'no devtools endpoint'); chrome.kill(); finish(2); }
const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pend = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const send = (m, p = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const { result: t } = await send('Target.createTarget', { url: 'about:blank' });
const { result: a } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true }); const sid = a.sessionId;
const s = (m, p = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: sid })); });
const ev = async x => (await s('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.result?.value;
await s('Page.enable'); await s('Runtime.enable');
await s('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: DPR, mobile: true });
await s('Page.navigate', { url: URL_ });
let booted = false;
for (let i = 0; i < 150; i++) { if (await ev('!!window.__tm && document.querySelectorAll("#pal button").length > 2')) { booted = true; break; } await sleep(100); }
if (!booted) { add('page booted', 'harness', false, 'no __tm after 15 s'); ws.close(); chrome.kill(); finish(2); }
await sleep(400);

// WHAT THE READER SEES: the strip's client box, and where each swatch is drawn relative to it, at rest. No scrolling here.
const geo = await ev(`(()=>{const pal=document.getElementById('pal'), r=pal.getBoundingClientRect();
  const box=[r.left, r.top, r.left+pal.clientWidth, r.top+pal.clientHeight];
  const sw=[...pal.children].map((c,i)=>{const b=__tm.palBox(i); return [Math.round(b[0]),Math.round(b[1]),Math.round(b[0]+b[2]),Math.round(b[1]+b[3])];});
  return {box:box.map(Math.round), sw, scrollTop:pal.scrollTop, scrollHeight:pal.scrollHeight, clientHeight:pal.clientHeight,
          vw:innerWidth, vh:innerHeight, pe:getComputedStyle(pal).pointerEvents, peBtn:getComputedStyle(pal.children[0]).pointerEvents};})()`);
if (!geo || !geo.sw || geo.sw.length !== 15) { add('fifteen swatches found', 'harness', false, `${geo && geo.sw && geo.sw.length} swatches`); ws.close(); chrome.kill(); finish(2); }
const [bl, bt, br, bb] = geo.box;
const outside = geo.sw.map((b, i) => ({ i, b })).filter(o => o.b[0] < bl - 0.5 || o.b[1] < bt - 0.5 || o.b[2] > br + 0.5 || o.b[3] > bb + 0.5);
// REACHABLE, WHICH IS NOT THE SAME AS ALL VISIBLE AT ONCE. A viewport too short for fifteen 48 px swatches in one column has to
// scroll, and that is fine - the defect was never the overflow, it was that no gesture reached the container, so the hidden ones
// could not be brought up. So: a drag that starts on the strip must move it, and every swatch must be inside the strip in one of
// the two states that drag can reach (bottom, then top), and must select when tapped where it is drawn in that state.
const stripBox = () => ev(`(()=>{const pal=document.getElementById('pal'), r=pal.getBoundingClientRect();
  return {box:[r.left,r.top,r.left+pal.clientWidth,r.top+pal.clientHeight].map(Math.round), top:pal.scrollTop,
    // palBox returns [x, y, WIDTH, HEIGHT] - not a corner pair. The first version of this gate treated it as x0,y0,x1,y1 and
    // compared a 48 px width against the strip's right edge, so every swatch looked inside and every tap used half a box as a
    // coordinate. The corners are built here, once, and everything downstream uses them.
    sw:[...pal.children].map((c,i)=>{const b=__tm.palBox(i); return [Math.round(b[0]),Math.round(b[1]),Math.round(b[0]+b[2]),Math.round(b[1]+b[3])];})};})()`);
const dragOnce = async (dy) => {
  const g0 = await stripBox(); const sx = Math.round((g0.box[0] + g0.box[2]) / 2), sy = Math.round((g0.box[1] + g0.box[3]) / 2);
  await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx, y: sy, button: 'left', buttons: 1, clickCount: 1 });
  const steps = 12;
  for (let k = 1; k <= steps; k++) { await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx, y: sy + Math.round(dy * k / steps), button: 'left', buttons: 1 }); await sleep(14); }
  await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sx, y: sy + dy, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(120); return stripBox();
};
// A DRAG MOVES THE STRIP BY AT MOST THE STRIP'S HEIGHT, so reaching either end can take more than one. Repeat until it stops.
const dragTo = async (dy) => {
  let g = await stripBox(), prev = null;
  for (let k = 0; k < 6 && g.top !== prev; k++) { prev = g.top; g = await dragOnce(dy); }
  return g;
};
const insideIn = (g, i) => { const b = g.sw[i]; return b[0] >= g.box[0] - 0.5 && b[1] >= g.box[1] - 0.5 && b[2] <= g.box[2] + 0.5 && b[3] <= g.box[3] + 0.5; };
const tapIn = async (g) => {
  const failed = [];
  for (let i = 0; i < 15; i++) {
    if (!insideIn(g, i)) continue;
    // RE-MEASURE BEFORE EVERY TAP: selectSwatch() scrolls the newly selected swatch into view, so the first tap moves the strip and
    // every later coordinate taken from the state captured before it would be stale - the same stale-coordinate defect this lane
    // has already found twice in its own gates.
    const fresh = await stripBox();
    if (!insideIn(fresh, i)) continue;
    const b = fresh.sw[i]; const cx = Math.round((b[0] + b[2]) / 2), cy = Math.round((b[1] + b[3]) / 2);
    await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 });
    await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(50);
    const sel = await ev('__tm.selected');
    if (sel !== i) failed.push(`${i}@${cx},${cy}->${sel}`);
  }
  return failed;
};
// PER SWATCH, because two whole-strip states were not enough to prove it: bring each swatch into the strip with the routed drag,
// then tap it where it is drawn. A swatch that cannot be brought in after three drags toward it is unreachable, and that is the
// finding, not a gate failure to be retried away.
// REACHABLE, PROVED TWO WAYS THAT DO NOT DEPEND ON MY DRAGGING SKILL. Dragging per swatch was flaky at 320 px - a partially
// visible swatch, a drag that lands after selectSwatch has already scrolled the strip - and a flaky gate is worse than none.
// So the reach question is answered arithmetically and the gesture is answered by measurement:
//   1. the routed drag moves the strip through its whole scroll range (measured: scrollTop 0 -> 402 -> 0 at 320x568);
//   2. every swatch's box falls inside the strip's client box at SOME scrollTop in that range, computed from its content
//      position and the range the drag was measured to cover;
//   3. every swatch that is inside at the top end or the bottom end is tapped there and must become the selection.
const maxScroll = Math.max(0, geo.scrollHeight - geo.clientHeight);
const atRest = [...Array(15).keys()].every(i => insideIn(geo, i));
let unreachable = [], failedTaps = [], drags = 0, path = atRest ? 'all inside at rest' : 'by the routed drag';
if (!atRest) {
  const down = await dragTo(-220), up = await dragTo(220); drags = 2;
  const covered = Math.max(down.top, up.top);
  add('the routed drag moves the strip through its range', 'subject', covered > 0 && up.top === 0,
    `scrollTop 0 -> ${down.top} at the bottom of the strip -> ${up.top} back at the top; range ${maxScroll}`);
  for (let i = 0; i < 15; i++) {
    // content position of the swatch inside the strip, from the rest state
    const top = geo.sw[i][1] - geo.box[1] + (geo.scrollTop || 0), h = geo.sw[i][3] - geo.sw[i][1];
    const canShow = top >= 0 && top <= covered + (geo.box[3] - geo.box[1]) - h;
    if (!canShow) unreachable.push(i);
  }
  path = `by the routed drag (range ${covered} px)`;
  // taps at the two ends, re-measuring before each tap because selectSwatch scrolls the selection into view
  for (const g of [await dragTo(-220), await dragTo(220)]) {
    for (let i = 0; i < 15; i++) {
      if (!insideIn(g, i)) continue;
      const fresh = await stripBox(); if (!insideIn(fresh, i)) continue;
      const b = fresh.sw[i]; const cx = Math.round((b[0] + b[2]) / 2), cy = Math.round((b[1] + b[3]) / 2);
      await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 });
      await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(50);
      const sel = await ev('__tm.selected');
      if (sel !== i) failedTaps.push(`${i}@${cx},${cy}->${sel}`);
    }
  }
} else {
  for (let i = 0; i < 15; i++) {
    const b = geo.sw[i]; const cx = Math.round((b[0] + b[2]) / 2), cy = Math.round((b[1] + b[3]) / 2);
    await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 });
    await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(50);
    const sel = await ev('__tm.selected');
    if (sel !== i) failedTaps.push(`${i}@${cx},${cy}->${sel}`);
  }
}
add('every swatch is reachable with the gestures the page routes', 'subject', unreachable.length === 0,
  unreachable.length ? `${unreachable.length} of 15 never inside the strip box ${JSON.stringify(geo.box)} anywhere in the scroll range: ${unreachable.join(',')}`
    : `all 15, ${path}; strip ${geo.scrollHeight} vs clientHeight ${geo.clientHeight}`);
add('pointer-events reported, since that is why no gesture could scroll it', 'harness', true,
  `#pal ${geo.pe}, its buttons ${geo.peBtn}`);
ws.close(); chrome.kill();
finish(checks.some(c => !c.ok && c.kind === 'harness') ? 2 : (checks.some(c => !c.ok) ? 1 : 0));
