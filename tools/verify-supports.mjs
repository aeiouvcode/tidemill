// tools/verify-supports.mjs - nothing is held up by nothing.
//
// The block map is a general structure and the renderer is a specific one: a shared link can carry a block at level k with an
// empty k-1, and until this rule existed that drew as a slab hanging over open water. The gate has two arms, and the second is
// the one that matters as much as the first:
//
//   1. every unsupported block gets a support  - the gate counts unsupported blocks from the block map itself, and requires the
//      renderer's own count of drawn supports to equal it;
//   2. the rule does not over-fire             - a town with nothing unsupported must draw ZERO supports. Stilts under a sound
//      town would look deliberate, which makes an over-firing rule harder to notice than the slab it fixes.
//
// WHAT THIS GATE CANNOT DO YET, and it is stated here rather than discovered later: both arms compare the gate's arithmetic
// with the renderer's own count, so a build that counts a support without emitting geometry passes. Watched: a mutation that
// incremented the counter and drew nothing passed. The pixel arm below reports what it measured under the block, but it does
// not assert on it, because a block's shadow on the water is also ink - the mutation passed that too. The arm now measures a
// CONTIGUOUS NARROW RUN starting at the block's underside (tools/measure-support.py), which a shadow is not, and asserts on it.
//
// Exit codes: 0 PASS, 1 FAIL, 2 CANNOT CHECK (no page, no block map, or the renderer does not report a support count).
//
// Usage: node tools/verify-supports.mjs --url <page> [--hash '#g11....'] [--expect 1]
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('--url', 'http://127.0.0.1:8907/index.html'), HASH = arg('--hash', ''), EXPECT = Number(arg('--expect', 1));
const PORT = 9871 + Math.floor(Math.random() * 30); const sleep = ms => new Promise(r => setTimeout(r, ms));
const checks = []; const add = (n, k, ok, d) => checks.push({ name: n, kind: k, ok, detail: d });
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--user-data-dir=/tmp/sup-' + process.pid, `--remote-debugging-port=${PORT}`,
  '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
const finish = code => { const bad = checks.filter(c => !c.ok);
  console.log(JSON.stringify({ url: URL_ + HASH, checks, verdict: (code === 0 ? 'PASS - ' : code === 2 ? 'CANNOT CHECK - ' : 'FAIL - ') + (code === 0 ? `${EXPECT} unsupported block(s), ${EXPECT} support(s), none anywhere else` : bad.map(c => `[${c.kind}] ${c.name}: ${c.detail}`).join('; ')) }, null, 1));
  process.exit(code); };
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
await s('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await s('Page.navigate', { url: URL_ + HASH });
let booted = false;
for (let i = 0; i < 150; i++) { if (await ev('!!window.__tm && window.__tm.blocks().size > 0')) { booted = true; break; } await sleep(100); }
if (!booted) { add('page booted', 'harness', false, 'no __tm after 15 s'); ws.close(); chrome.kill(); finish(2); }
const drawn = await ev('window.__supportsDrawn');
add('the renderer reports a support count', 'harness', typeof drawn === 'number', `__supportsDrawn is ${JSON.stringify(drawn)}`);
if (typeof drawn !== 'number') { ws.close(); chrome.kill(); finish(2); }
// the gate's own count, from the block map, not from the renderer
const unsupported = await ev(`(()=>{const b=window.__tm.blocks(); const out=[];
  for (const k of b.keys()) { const c=Math.floor(k/32), lv=k%32; if (lv>0 && !b.has(c*32+lv-1)) out.push([c,lv]); } return out;})()`);
add('the gate counts unsupported blocks itself', 'harness', Array.isArray(unsupported), `${unsupported.length} unsupported: ${JSON.stringify(unsupported.slice(0, 4))}`);
add(`every unsupported block has a support (${unsupported.length} expected)`, 'subject', drawn === unsupported.length,
  `${unsupported.length} unsupported blocks, ${drawn} supports drawn`);
add(`the town under test has the expected shape (${EXPECT})`, 'subject', unsupported.length === EXPECT,
  `${unsupported.length} unsupported, expected ${EXPECT}`);

// AND THE DRAWN ANSWER, MEASURED FROM THE PICTURE. The two counts above compare the gate's arithmetic with the renderer's own
// arithmetic, and a build that increments a counter without emitting geometry passes both - watched: a mutation that did
// exactly that passed this gate. So the block's underside is projected to the screen here, a capture is taken, and a strip
// below that point is measured for ink that is not the sea. A support drawn down to nothing would still show ink; a support
// that does not exist shows none.
if (unsupported.length) {
  // MEASURE WHERE THE SUBJECT IS VISIBLE, NOT WHERE IT HAPPENS TO LAND. The first version projected unsupported[0] and measured
  // whatever was under that point, and on the floating test town that point sat behind the palette strip - so the arm was
  // reading the swatches and calling them a stilt. Every unsupported block is projected and the first one that lands in the
  // canvas clear of the palette, the title and the hint is the one measured; if none does, the arm says so instead of guessing.
  const projs = await ev(`(()=>{const out=[]; const cam=__tm.camera;
    const pm=cam.projectionMatrix.elements, vm=cam.matrixWorldInverse.elements;
    const mul=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12]*v[3], m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13]*v[3], m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]*v[3], m[3]*v[0]+m[7]*v[1]+m[11]*v[2]+m[15]*v[3]];
    for (const [c,k] of ${JSON.stringify(unsupported)}) { const cell=__tm.cells[c];
      const p=[cell.c[0], 0.3 + (k-1)*1.0, cell.c[1], 1];
      const cl=mul(pm, mul(vm,p)); if (cl[3]<=0) continue;
      out.push([Math.round((cl[0]/cl[3]*0.5+0.5)*innerWidth), Math.round((-cl[1]/cl[3]*0.5+0.5)*innerHeight)]); }
    return out;})()`);
  const clear = (projs || []).filter(([x, y]) => x >= 96 && x <= 348 && y >= 110 && y <= 700);
  const proj = clear[0] || null;
  if (!proj) { add('an unsupported block projects into the clear canvas', 'harness', false, `${(projs || []).length} projected, none clear of the palette and the hint`); }
  else {
    const shot = '/tmp/support-arm-' + process.pid + '.png';
    try {
      execFileSync('node', [join(HERE, 'capture.mjs'), '--url', URL_ + HASH, '--out', shot, '--w', '390', '--h', '844', '--dpr', '2', '--wait', '5000'], { stdio: 'pipe' });
      // EVERY VISIBLE UNSUPPORTED BLOCK IS MEASURED, not just the first one that happened to land clear. A build that draws a
      // stilt under one block and skips the others passed the single-block version of this arm - the same shape as the counter
      // that increments without geometry, one level down. The capture is taken once and each clear block is measured on it.
      const measured = clear.map(([x, y]) => ({ x, y, m: JSON.parse(execFileSync('python3', [join(HERE, 'measure-support.py'), '--image', shot, '--x', String(x), '--y', String(y), '--dpr', '2'], { encoding: 'utf8' })) }));
      const m = measured[0].m;
      // A STILT IS A CONTIGUOUS NARROW RUN FROM THE UNDERSIDE, NOT INK. The adversary this arm is written against by name is
      // the mutation that counts a support and emits no geometry; it passed the two-count arm and it passed the earlier ink
      // arm, because a block's shadow on the water is ink. A shadow does not start at the underside and does not have sea a
      // few pixels out on both sides, so those two properties are what is asserted, and no colour is assumed anywhere.
      const missing = measured.filter(o => o.m.stilt !== true);
      // WHAT THIS ASSERTS: geometry runs from the block's underside down, for the whole strip, under every visible unsupported
      // block. WHAT IT DOES NOT ASSERT: that the geometry is narrow, or that it is a stilt rather than a slab. Width and sea are
      // reported beside the run so a reader can see the shape, and the mutation this arm is written against - counter
      // incremented, nothing drawn - reaches 0.11 to 0.18 of the strip against a real stilt's 1.0.
      add(`a stilt is drawn under every visible unsupported block, not merely counted (${measured.length} measured)`, 'subject',
        measured.length > 0 && missing.length === 0,
        measured.map(o => `${o.x},${o.y}: run ${o.m.run_px}/${o.m.strip_px_h} px (${o.m.run_frac}), ${o.m.mid_width_px} px wide, sea both sides ${o.m.sea_on_both_sides}`).join(' | '));
    } catch (e) { add('the support could be measured from the picture', 'harness', false, String(e.message).slice(0, 160)); }
  }
}
ws.close(); chrome.kill();
finish(checks.some(c => !c.ok && c.kind === 'harness') ? 2 : (checks.some(c => !c.ok) ? 1 : 0));
