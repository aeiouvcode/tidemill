import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';

// ---------- small math ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const UP = [0, 1, 0];
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash(...n) { let h = 2166136261; for (const x of n) { h ^= x + 0x9e3779b9; h = Math.imul(h, 16777619); h ^= h >>> 13; } return ((h >>> 0) % 10000) / 10000; }

// ---------- irregular grid (hex -> random quads -> subdivide -> relax) ----------
const GRID_SEED = 11, R = 7, S = 2;
function buildGrid() {
  const rand = rng(GRID_SEED);
  const V = [], idx = new Map();
  for (let q = -R; q <= R; q++) for (let r = -R; r <= R; r++) {
    if (Math.abs(q + r) > R) continue;
    idx.set(q + ',' + r, V.length); V.push([S * (q + r / 2), S * (r * Math.sqrt(3) / 2)]);
  }
  const g = (q, r) => idx.get(q + ',' + r);
  const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = V[p[i]], b = V[p[(i + 1) % p.length]]; s += a[0] * b[1] - b[0] * a[1]; } return s; };
  const tris = [];
  for (let q = -R; q <= R; q++) for (let r = -R; r <= R; r++) {
    for (const t of [[g(q, r), g(q + 1, r), g(q, r + 1)], [g(q + 1, r), g(q + 1, r + 1), g(q, r + 1)]]) {
      if (t.some(x => x === undefined)) continue;
      if (area(t) < 0) t.reverse();
      tris.push(t);
    }
  }
  const ek = (a, b) => a < b ? a + '_' + b : b + '_' + a;
  const edgeT = new Map();
  tris.forEach((t, i) => { for (let j = 0; j < 3; j++) { const k = ek(t[j], t[(j + 1) % 3]); (edgeT.get(k) || edgeT.set(k, []).get(k)).push(i); } });
  const order = tris.map((_, i) => i); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const used = new Array(tris.length).fill(false); const polys = [];
  for (const i of order) {
    if (used[i]) continue;
    const t = tris[i]; const opts = [];
    for (let j = 0; j < 3; j++) { const o = edgeT.get(ek(t[j], t[(j + 1) % 3])).find(x => x !== i && !used[x]); if (o !== undefined) opts.push([j, o]); }
    used[i] = true;
    if (!opts.length) { polys.push(t); continue; }
    const [j, o] = opts[Math.floor(rand() * opts.length)]; used[o] = true;
    const a = t[j], b = t[(j + 1) % 3], c = t[(j + 2) % 3];
    const opp = tris[o].find(x => x !== a && x !== b);
    polys.push([c, a, opp, b]); // CCW: c->a is t's edge, then around the far side
  }
  // subdivide
  const P = V.map(v => [v[0], v[1]]); const mid = new Map(); const quads = [];
  const m = (a, b) => { const k = ek(a, b); if (!mid.has(k)) { mid.set(k, P.length); P.push([(P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2]); } return mid.get(k); };
  for (const p of polys) {
    const cx = p.reduce((s, i) => s + P[i][0], 0) / p.length, cz = p.reduce((s, i) => s + P[i][1], 0) / p.length;
    const ci = P.length; P.push([cx, cz]);
    for (let i = 0; i < p.length; i++) { const pr = p[(i + p.length - 1) % p.length], nx = p[(i + 1) % p.length]; quads.push([p[i], m(p[i], nx), ci, m(pr, p[i])]); }
  }
  // boundary
  const ec = new Map();
  for (const q of quads) for (let i = 0; i < 4; i++) { const k = ek(q[i], q[(i + 1) % 4]); ec.set(k, (ec.get(k) || 0) + 1); }
  const fixed = new Array(P.length).fill(false);
  for (const q of quads) for (let i = 0; i < 4; i++) if (ec.get(ek(q[i], q[(i + 1) % 4])) === 1) { fixed[q[i]] = fixed[q[(i + 1) % 4]] = true; }
  // relax toward squares
  const side = S / 2;
  for (let it = 0; it < 70; it++) {
    const d = P.map(() => [0, 0]);
    for (const q of quads) {
      const cx = (P[q[0]][0] + P[q[1]][0] + P[q[2]][0] + P[q[3]][0]) / 4, cz = (P[q[0]][1] + P[q[1]][1] + P[q[2]][1] + P[q[3]][1]) / 4;
      let fx = 0, fz = 0;
      for (let i = 0; i < 4; i++) { let x = P[q[i]][0] - cx, z = P[q[i]][1] - cz; for (let r = 0; r < i; r++) { const t = x; x = z; z = -t; } fx += x; fz += z; }
      fx /= 4; fz /= 4; const fl = Math.hypot(fx, fz) || 1, target = side * Math.SQRT1_2 * 1.0; fx *= target / fl; fz *= target / fl;
      for (let i = 0; i < 4; i++) { let x = fx, z = fz; for (let r = 0; r < i; r++) { const t = x; x = -z; z = t; } d[q[i]][0] += cx + x - P[q[i]][0]; d[q[i]][1] += cz + z - P[q[i]][1]; }
    }
    for (let i = 0; i < P.length; i++) if (!fixed[i]) { P[i][0] += d[i][0] * 0.12; P[i][1] += d[i][1] * 0.12; }
  }
  // cells
  const cells = quads.map(q => ({ v: q, c: [(P[q[0]][0] + P[q[1]][0] + P[q[2]][0] + P[q[3]][0]) / 4, (P[q[0]][1] + P[q[1]][1] + P[q[2]][1] + P[q[3]][1]) / 4], nb: [-1, -1, -1, -1] }));
  const em = new Map();
  cells.forEach((cl, ci) => { for (let i = 0; i < 4; i++) { const k = ek(cl.v[i], cl.v[(i + 1) % 4]); if (em.has(k)) { const [cj, j] = em.get(k); cl.nb[i] = cj; cells[cj].nb[j] = ci; } else em.set(k, [ci, i]); } });
  return { P, cells };
}
const { P, cells } = buildGrid();

// ---------- palette ----------
const PALETTE = ['#e95c5b', '#ee8a5a', '#f2cf63', '#d9e070', '#a9c07a', '#7fc466', '#48b977', '#46b8a0', '#48afc8', '#5b8fe0', '#7777c9', '#b25670', '#d6ae8e', '#b3a69c', '#ecebe6'];
const ROOFS = ['#e58a5c', '#d7654e', '#eaa865', '#c95f4c'];
const lin = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const PAL = PALETTE.map(lin), ROOF = ROOFS.map(lin);
const CAP = lin('#ecc27e'), COBBLE = lin('#c7b3a3'), STONE = lin('#b9aea6'), RAIL = lin('#34424f'), FRAME = lin('#f4f1ea'), PANE = lin('#34465f'), PANE_HI = lin('#6d8aa6'), DOOR = lin('#6e4b3b');

// ---------- state ----------
const MAXK = 30;
let blocks = new Map(); // key c*32+k -> color index
const key = (c, k) => c * 32 + k;
const has = (c, k) => c >= 0 && k >= 0 && blocks.has(key(c, k));
const colorOf = (c, k) => blocks.get(key(c, k));

// ---------- geometry building ----------
const G0 = 0.3, FH = 1.0;
const base = k => G0 + (k - 1) * FH;
class GB {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.info = []; this.ctx = null; }
  tri(a, b, c, ca, cb, cc, ua, ub, uc) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    this.p.push(...a, ...b, ...c); this.n.push(...n, ...n, ...n); this.c.push(...ca, ...cb, ...cc);
    this.u.push(...(ua || [0, 0]), ...(ub || [0, 0]), ...(uc || [0, 0])); this.info.push(this.ctx);
  }
  quad(a, b, c, d, col, uv, want) {
    const cs = Array.isArray(col[0]) ? col : [col, col, col, col];
    const us = uv || [[0, 0], [1, 0], [1, 1], [0, 1]];
    let V = [a, b, c, d], C = cs, U = us;
    if (want && dot(cross(sub(b, a), sub(c, a)), want) < 0) { V = [a, d, c, b]; C = [cs[0], cs[3], cs[2], cs[1]]; U = [us[0], us[3], us[2], us[1]]; }
    this.tri(V[0], V[1], V[2], C[0], C[1], C[2], U[0], U[1], U[2]);
    this.tri(V[0], V[2], V[3], C[0], C[2], C[3], U[0], U[2], U[3]);
  }
  box(ctr, t, n, hx, hy, hz, col) {
    const T = mul(t, hx), U2 = mul(UP, hy), N = mul(n, hz);
    const pt = (sx, sy, sz) => add(add(add(ctr, mul(T, sx)), mul(U2, sy)), mul(N, sz));
    const faces = [[t, [1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]], [mul(t, -1), [-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]],
      [UP, [-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]], [[0, -1, 0], [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]],
      [n, [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [mul(n, -1), [-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]]];
    for (const [w, ...cs] of faces) this.quad(...cs.map(s => pt(...s)), col, null, w);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}
const vp = (i, y) => [P[i][0], y, P[i][1]];
function edgeData(c, i) {
  const cl = cells[c], a = P[cl.v[i]], b = P[cl.v[(i + 1) % 4]];
  const t = norm([b[0] - a[0], 0, b[1] - a[1]]); let n = [t[2], 0, -t[0]];
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
  if (n[0] * (mx - cl.c[0]) + n[2] * (mz - cl.c[1]) < 0) n = mul(n, -1);
  return { a: cl.v[i], b: cl.v[(i + 1) % 4], t, n, m: [mx, mz], L: Math.hypot(b[0] - a[0], b[1] - a[1]) };
}
const shade = (col, f) => [col[0] * f, col[1] * f, col[2] * f];

function buildTown() {
  const W = new GB(), RF = new GB(), GR = new GB(), ST = new GB(), PL = new GB();
  const lamps = [], bushes = [], finials = [];
  const list = [...blocks.keys()].map(k => [Math.floor(k / 32), k % 32]);
  // ridge choice pass
  const ridge = new Map();
  const conn = (c, k, i) => { const n = cells[c].nb[i]; return has(n, k) && !has(n, k + 1) ? 1 : 0; };
  for (const [c, k] of list) {
    if (k < 1 || has(c, k + 1)) continue;
    const cA = conn(c, k, 0) + conn(c, k, 2), cB = conn(c, k, 1) + conn(c, k, 3);
    let p;
    if (cA !== cB) p = cA > cB ? 0 : 1;
    else { const e = [0, 1, 2, 3].map(i => edgeData(c, i).m); const lA = Math.hypot(e[0][0] - e[2][0], e[0][1] - e[2][1]), lB = Math.hypot(e[1][0] - e[3][0], e[1][1] - e[3][1]); p = lA >= lB ? 0 : 1; }
    ridge.set(key(c, k), p);
  }
  const joined = (c, k, i) => { const n = cells[c].nb[i]; if (!conn(c, k, i)) return false; const j = cells[n].nb.indexOf(c); return ridge.get(key(n, k)) === j % 2; };
  const isTower = (c, k) => k >= 4 && has(c, k - 1) && has(c, k - 2) && has(c, k - 3) && [0, 1, 2, 3].every(i => !has(cells[c].nb[i], k));

  // NOTHING IS HELD UP BY NOTHING. The block map is a general structure and the renderer is a specific one: a shared link can
  // carry a block at level k with an empty k-1, and until now that drew as a slab hanging over open water - measured on a
  // hand-encoded town, and reachable only through a link, which is exactly how a town travels to someone else.
  // Every block with nothing directly below now gets a support: a slim stone stilt from its underside down to the top of the
  // first solid cell beneath it, or to the waterline when there is none. Nothing new to press and nothing to learn - a town the
  // format can already hold simply looks built. The default town and any town built by tapping have no unsupported blocks, so
  // this pass draws nothing there; tests/baseline-default-town.png is the guard against it over-firing.
  let supportsDrawn = 0;
  for (const [c, k] of list) {
    if (k < 1 || has(c, k - 1)) continue;
    let j = k - 1; while (j >= 0 && !has(c, j)) j--;
    const top = base(k) + 0.02;                       // just inside the block's underside
    const bot = j >= 0 ? base(j) + FH - 0.02 : 0.02;  // the top of the first solid below, or the waterline
    if (top - bot < 0.05) continue;
    const cl = cells[c], hw = 0.16;
    const cx = cl.c[0], cz = cl.c[1];
    const A = [cx - hw, bot, cz - hw], B = [cx + hw, bot, cz - hw], C = [cx + hw, bot, cz + hw], D = [cx - hw, bot, cz + hw];
    const A2 = [cx - hw, top, cz - hw], B2 = [cx + hw, top, cz - hw], C2 = [cx + hw, top, cz + hw], D2 = [cx - hw, top, cz + hw];
    ST.ctx = { c, k, t: 'support' };
    const dk = shade(STONE, 0.42), md = shade(STONE, 0.72);
    ST.quad(A, B, B2, A2, [dk, dk, md, md], null, [0, 0, -1]);   // south face
    ST.quad(B, C, C2, B2, [dk, dk, md, md], null, [1, 0, 0]);    // east
    ST.quad(C, D, D2, C2, [dk, dk, md, md], null, [0, 0, 1]);    // north
    ST.quad(D, A, A2, D2, [dk, dk, md, md], null, [-1, 0, 0]);   // west
    supportsDrawn++;
  }
  window.__supportsDrawn = supportsDrawn;

  for (const [c, k] of list) {
    const cl = cells[c], ci = colorOf(c, k);
    if (k === 0) {
      // quay / land
      const top = !has(c, 1);
      if (top) {
        GR.ctx = { c, k: 0, t: 'top' };
        const q = cl.v.map(i => vp(i, G0));
        GR.quad(q[0], q[1], q[2], q[3], COBBLE, q.map(p => [p[0] * 0.9, p[2] * 0.9]), UP);
      }
      for (let i = 0; i < 4; i++) {
        const n = cl.nb[i]; if (has(n, 0)) continue;
        const e = edgeData(c, i);
        ST.ctx = { c, k: 0, t: 'side', e: i };
        const A = vp(e.a, -1.4), B = vp(e.b, -1.4), B2 = vp(e.b, G0 - 0.1), A2 = vp(e.a, G0 - 0.1);
        const dk = shade(STONE, 0.45);
        ST.quad(A, B, B2, A2, [dk, dk, STONE, STONE], [[0, -1.4], [e.L, -1.4], [e.L, G0], [0, G0]], e.n);
        // painted trim band
        PL.ctx = { c, k: 0, t: 'side', e: i };
        const col = PAL[ci], o = mul(e.n, 0.035);
        const a0 = add(vp(e.a, G0 - 0.12), o), b0 = add(vp(e.b, G0 - 0.12), o), b1 = add(vp(e.b, G0 + 0.03), o), a1 = add(vp(e.a, G0 + 0.03), o);
        PL.quad(a0, b0, b1, a1, col, null, e.n);
        PL.quad(a1, b1, vp(e.b, G0 + 0.03), vp(e.a, G0 + 0.03), shade(col, 1.08), null, UP);
        PL.quad(a0, b0, add(vp(e.b, G0 - 0.12), mul(e.n, -0.02)), add(vp(e.a, G0 - 0.12), mul(e.n, -0.02)), shade(col, 0.6), null, [0, -1, 0]);
        if (top) {
          // railing
          PL.ctx = { c, k: 0, t: 'rail' };
          const inset = mul(e.n, -0.06), a = add(vp(e.a, 0), inset), b = add(vp(e.b, 0), inset);
          const posts = Math.max(2, Math.round(e.L / 0.17));
          for (let j = 0; j <= posts; j++) { const p = lerp3(a, b, j / posts); p[1] = G0 + 0.17; PL.box(p, e.t, e.n, 0.011, 0.14, 0.011, RAIL); }
          const mm = lerp3(a, b, 0.5); mm[1] = G0 + 0.32; PL.box(mm, e.t, e.n, e.L / 2 + 0.012, 0.016, 0.02, RAIL);
          
        }
      }
      if (top) {
        const nbld = [0, 1, 2, 3].filter(i => has(cl.nb[i], 1));
        if (nbld.length && hash(c, 3) < 0.42) {
          const e = edgeData(c, nbld[Math.floor(hash(c, 4) * nbld.length)]);
          const s = 0.18 + hash(c, 5) * 0.1;
          bushes.push([cl.c[0] + (e.m[0] - cl.c[0]) * 0.55, G0 + s * 0.8, cl.c[1] + (e.m[1] - cl.c[1]) * 0.55, s, hash(c, 6)]);
        }
      }
      continue;
    }
    // building floor
    const yb = base(k), yt = yb + FH;
    const tint = 0.95 + hash(c, k, 1) * 0.08;
    const wc = shade(PAL[ci], tint);
    const roofTop = !has(c, k + 1);
    let doorDone = false;
    for (let i = 0; i < 4; i++) {
      const n = cl.nb[i]; if (has(n, k)) continue;
      const e = edgeData(c, i);
      W.ctx = { c, k, t: 'wall', e: i };
      const bf = (k === 1 || !has(c, k - 1)) ? 0.72 : 1, tf = roofTop ? 0.88 : 1;
      W.quad(vp(e.a, yb), vp(e.b, yb), vp(e.b, yt), vp(e.a, yt), [shade(wc, bf), shade(wc, bf), shade(wc, tf), shade(wc, tf)], [[0, yb], [e.L, yb], [e.L, yt], [0, yt]], e.n);
      // openings
      PL.ctx = { c, k, t: 'wall', e: i };
      const M = [e.m[0], 0, e.m[1]];
      const at = (dx, y, off) => add(add([M[0], y, M[2]], mul(e.t, dx)), mul(e.n, off));
      const rect = (cx, cy, w, h, off, col) => PL.quad(at(cx - w / 2, cy - h / 2, off), at(cx + w / 2, cy - h / 2, off), at(cx + w / 2, cy + h / 2, off), at(cx - w / 2, cy + h / 2, off), col, null, e.n);
      const doorOk = k === 1 && !doorDone && has(n, 0) && !has(n, 1) && e.L > 0.45;
      if (doorOk && hash(c, i, 7) < 0.7) {
        doorDone = true;
        const w = 0.26, h = 0.52;
        rect(0, yb + h / 2 + 0.01, w + 0.07, h + 0.05, 0.012, FRAME);
        rect(0, yb + h / 2, w, h, 0.02, DOOR);
        rect(0, yb + h - 0.08, w * 0.6, 0.1, 0.024, PANE_HI);
        lamps.push(at(w / 2 + 0.12, yb + 0.62, 0.06));
        continue;
      }
      if (e.L < 0.5 || hash(c, k, i, 9) > (isColumnTall(c) ? 0.95 : 0.8)) continue;
      const w = Math.min(0.3, e.L * 0.34), h = 0.34, cy = yb + FH * 0.55;
      rect(0, cy, w + 0.07, h + 0.07, 0.012, FRAME);
      rect(0, cy + h * 0.25, w - 0.02, h * 0.45, 0.02, PANE_HI);
      rect(0, cy - h * 0.25, w - 0.02, h * 0.45, 0.02, PANE);
      rect(0, cy, 0.025, h, 0.026, FRAME);
      rect(0, cy, w, 0.025, 0.026, FRAME);
      rect(0, cy - h / 2 - 0.045, w + 0.12, 0.035, 0.03, shade(FRAME, 0.92));
    }
    if (k > 1 && !has(c, k - 1)) {
      W.ctx = { c, k, t: 'under' };
      const q = cl.v.map(i => vp(i, yb));
      W.quad(q[0], q[1], q[2], q[3], shade(wc, 0.6), q.map(p => [p[0], p[2]]), [0, -1, 0]);
    }
    if (!roofTop) continue;
    RF.ctx = { c, k, t: 'top' };
    if (isTower(c, k)) {
      // octagonal bell cap + finial
      const ring = [];
      for (let i = 0; i < 4; i++) { const a = P[cl.v[i]], b = P[cl.v[(i + 1) % 4]]; for (const f of [0.2, 0.8]) ring.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); }
      const C = cl.c, rp = (s, y) => ring.map(p => [C[0] + (p[0] - C[0]) * s, y, C[1] + (p[1] - C[1]) * s]);
      const r0 = rp(1.16, yt - 0.06), r1 = rp(1.0, yt + 0.12), r2 = rp(0.62, yt + 0.62), apex = [C[0], yt + 1.25, C[1]];
      const q = cl.v.map(i => vp(i, yt)); RF.quad(q[0], q[1], q[2], q[3], CAP, null, UP);
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8, out = norm([(r0[i][0] + r0[j][0]) / 2 - C[0], 0.6, (r0[i][2] + r0[j][2]) / 2 - C[1]]);
        RF.quad(r0[i], r0[j], r1[j], r1[i], shade(CAP, 0.95), [[0, 0], [0.5, 0], [0.5, 0.2], [0, 0.2]], out);
        RF.quad(r1[i], r1[j], r2[j], r2[i], CAP, [[0, 0.2], [0.5, 0.2], [0.5, 0.8], [0, 0.8]], out);
        RF.tri(r2[i], r2[j], apex, CAP, CAP, CAP, [0, 0.8], [0.4, 0.8], [0.2, 1.4]);
        const tt = cross(sub(r2[j], r2[i]), sub(apex, r2[i])); if (dot(tt, out) < 0) { const L = RF.p.length; /* fix winding */ const s = RF.p.splice(L - 9, 9); RF.p.push(...s.slice(0, 3), ...s.slice(6, 9), ...s.slice(3, 6)); const nn = RF.n.splice(RF.n.length - 9, 9); const f = norm(mul(nn.slice(0, 3), -1)); RF.n.push(...f, ...f, ...f); }
      }
      finials.push([apex[0], apex[1], apex[2], ci]);
      continue;
    }
    const p = ridge.get(key(c, k));
    const rc = ROOF[(ci + (hash(c, 2) < 0.5 ? 0 : 1)) % ROOF.length];
    const E = [0, 1, 2, 3].map(i => edgeData(c, i));
    const rh = 0.72, oh = 0.13, drop = 0.08;
    const vi = i => cl.v[(p + i) % 4];
    let v0 = vp(vi(0), yt - drop), v1 = vp(vi(1), yt - drop), v2 = vp(vi(2), yt - drop), v3 = vp(vi(3), yt - drop);
    const eA = E[(p + 1) % 4], eB = E[(p + 3) % 4];
    v1 = add(v1, mul(eA.n, oh)); v2 = add(v2, mul(eA.n, oh)); v3 = add(v3, mul(eB.n, oh)); v0 = add(v0, mul(eB.n, oh));
    let R1 = [E[p].m[0], yt + rh, E[p].m[1]], R2 = [E[(p + 2) % 4].m[0], yt + rh, E[(p + 2) % 4].m[1]];
    const rd = norm(sub(R2, R1));
    const j1 = joined(c, k, p), j2 = joined(c, k, (p + 2) % 4);
    if (!j1) { const s = mul(rd, -0.1); R1 = add(R1, s); v0 = add(v0, s); v1 = add(v1, s); }
    if (!j2) { const s = mul(rd, 0.1); R2 = add(R2, s); v2 = add(v2, s); v3 = add(v3, s); }
    const ruv = pt => [pt[0] * rd[0] + pt[2] * rd[2], (pt[1] - yt) * 2.2];
    const upA = norm(add(eA.n, [0, 1.2, 0])), upB = norm(add(eB.n, [0, 1.2, 0]));
    RF.quad(v1, v2, R2, R1, [shade(rc, 0.9), shade(rc, 0.9), rc, rc], [v1, v2, R2, R1].map(ruv), upA);
    RF.quad(v3, v0, R1, R2, [shade(rc, 0.9), shade(rc, 0.9), rc, rc], [v3, v0, R1, R2].map(ruv), upB);
    // gables
    W.ctx = { c, k, t: 'wall', e: p };
    for (const [ei, jn, Rp] of [[p, j1, [E[p].m[0], yt + rh, E[p].m[1]]], [(p + 2) % 4, j2, [E[(p + 2) % 4].m[0], yt + rh, E[(p + 2) % 4].m[1]]]]) {
      if (jn) continue;
      const e = E[ei]; W.ctx = { c, k, t: 'wall', e: ei };
      const A = vp(e.a, yt), B = vp(e.b, yt);
      const nn = e.n; let a = A, b = B;
      if (dot(cross(sub(b, a), sub(Rp, a)), nn) < 0) [a, b] = [b, a];
      W.tri(a, b, Rp, shade(wc, 0.9), shade(wc, 0.9), shade(wc, 0.84), [0, yt], [e.L, yt], [e.L / 2, yt + rh]);
      if (e.L > 0.6 && hash(c, k, ei, 11) < 0.6) {
        PL.ctx = { c, k, t: 'wall', e: ei };
        const Mx = [e.m[0], yt + 0.26, e.m[1]], o = mul(nn, 0.015), tt = e.t;
        const sq = (w, h, off, col) => { const O = mul(nn, off); PL.quad(add(add(Mx, mul(tt, -w)), add([0, -h, 0], O)), add(add(Mx, mul(tt, w)), add([0, -h, 0], O)), add(add(Mx, mul(tt, w)), add([0, h, 0], O)), add(add(Mx, mul(tt, -w)), add([0, h, 0], O)), col, null, nn); };
        sq(0.08, 0.09, 0.012, FRAME); sq(0.055, 0.065, 0.02, PANE);
      }
    }
    // chimney
    if (hash(c, k, 13) < 0.28 && E[p].L > 0.5) {
      W.ctx = { c, k, t: 'top' };
      const eb = E[(p + 3) % 4];
      const mb = [eb.m[0], yt, eb.m[1]], mr = lerp3(R1, R2, 0.3);
      const pos = lerp3(mb, [mr[0], yt, mr[2]], 0.55); const hr = yt + rh * 0.55;
      const topY = yt + rh + 0.22, bot = hr - 0.1;
      W.box([pos[0], (topY + bot) / 2, pos[2]], rd, [rd[2], 0, -rd[0]], 0.08, (topY - bot) / 2, 0.08, shade(wc, 0.85));
    }
  }
  return { W, RF, GR, ST, PL, lamps, bushes, finials };
}
function isColumnTall(c) { let n = 0; for (let k = 1; k < MAXK; k++) if (has(c, k)) n++; return n >= 4; }

// ---------- textures ----------
function canvasTex(size, draw, repeat = 1) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d'); const r = rng(size + repeat * 7);
  draw(g, size, r); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const texBrick = canvasTex(128, (g, s, r) => {
  g.fillStyle = '#d9d6d2'; g.fillRect(0, 0, s, s);
  const bh = 8, bw = 16;
  for (let y = 0; y < s; y += bh) for (let x = -bw; x < s; x += bw) { const ox = (y / bh) % 2 ? bw / 2 : 0; const v = 222 + r() * 33 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + ox + 1, y + 1, bw - 1, bh - 1); }
});
const texTile = canvasTex(128, (g, s, r) => {
  g.fillStyle = '#a8a4a0'; g.fillRect(0, 0, s, s);
  const th = 12.8, tw = 14;
  for (let row = 0; row < 10; row++) { const y = row * th; for (let x = -tw; x < s + tw; x += tw) { const ox = row % 2 ? tw / 2 : 0; const v = 215 + r() * 40 | 0; const gr = g.createLinearGradient(0, y, 0, y + th); gr.addColorStop(0, `rgb(${v},${v},${v})`); gr.addColorStop(1, `rgb(${v - 45},${v - 45},${v - 45})`); g.fillStyle = gr; g.beginPath(); g.roundRect(x + ox + 0.5, y, tw - 1, th - 1, [0, 0, 5, 5]); g.fill(); } }
});
const texCobble = canvasTex(128, (g, s, r) => {
  g.fillStyle = '#a9a4a0'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 260; i++) { const x = r() * s, y = r() * s, rr = 3 + r() * 4, v = 200 + r() * 50 | 0; g.fillStyle = `rgb(${v},${v - 4},${v - 8})`; for (const dx of [-s, 0, s]) for (const dy of [-s, 0, s]) { g.beginPath(); g.ellipse(x + dx, y + dy, rr, rr * 0.8, r() * 3, 0, 7); g.fill(); } }
});
const texStone = canvasTex(128, (g, s, r) => {
  g.fillStyle = '#8f8a86'; g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 21.33) for (let x = -40; x < s; x += 32) { const ox = Math.round(y / 21.33) % 2 ? 16 : 0; const v = 190 + r() * 55 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + ox + 1.5, y + 1.5, 29, 18.5); }
});
texBrick.repeat.set(1, 1); texTile.repeat.set(1.4, 1); texCobble.repeat.set(0.9, 0.9); texStone.repeat.set(1.3, 1.3);

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.28;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const FOG = new THREE.Color('#4a898e');
scene.background = FOG; scene.fog = new THREE.Fog(FOG, 45, 120);
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.5, 400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.rotateSpeed = 0.55; controls.zoomSpeed = 0.8;
controls.minDistance = 7; controls.maxDistance = 75; controls.minPolarAngle = 0.25; controls.maxPolarAngle = 1.38;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
controls.target.set(1.3, 3.3, -0.7);
{ const d = innerWidth < innerHeight ? 43 : 29, az = 0.55, pol = 0.98; camera.position.set(1.3 + Math.sin(pol) * Math.sin(az) * d, Math.cos(pol) * d + 3.3, -0.7 + Math.sin(pol) * Math.cos(az) * d); }
controls.update();

// THE STRIP IS PART OF THE VIEWPORT, SO THE TOWN IS FRAMED IN WHAT IS LEFT OF IT. The palette is a fixed strip down the left
// edge. Framing the town to the centre of the screen put its left shoulder under the swatches on a phone: at 390x844 the
// town measured x 33..324 while the strip ran to x 56, so 23 px of the tower sat behind the controls - measured by
// tools/verify-framing.mjs, which projects every block through the live camera itself. The camera now carries a view offset
// of half the strip's width, which moves the town right by that much and centres it in the free area. Picking is unchanged:
// Raycaster.setFromCamera unprojects through the same offset projection, and the palette's own five-point gate still passes.
// The offset is read from the strip's live rect, so it follows the strip if the strip moves.
// THE STRIP MAY NOT GROW INTO THE HINT LINE. Going to 48 px targets made the column 720 px tall, and centred in a 844 px
// viewport it ran from y 56 to 788 - straight through the hint band at 751..768. Measured after the deploy: the hint overlapped
// the palette by 1,013 px2 at 390x844 and 2,027 px2 at 320x568. So the strip's height is now taken from the hint's own top edge
// rather than from a reserved constant, which is the same discipline frameStrip already uses for the strip's width.
function fitStripHeight() {
  const strip = document.getElementById('pal'), hint = document.getElementById('hint');
  if (!strip || !hint) return;
  const sr = strip.getBoundingClientRect(), hr = hint.getBoundingClientRect();
  const room = Math.max(140, Math.round(hr.top - 16 - sr.top));
  strip.style.maxHeight = room + 'px';
  // THE STRIP WRAPS RATHER THAN CLIPPING, BECAUSE A CLIPPED SWATCH IS UNREACHABLE. At 844x390 nine of the fifteen sat below the
  // clip and no gesture could bring them up - #pal and its buttons carry pointer-events:none, so a wheel or a drag over the strip
  // is delivered to the canvas underneath and scrollTop never moves. The strip had overflow-y:auto and no way to use it.
  // So the column count is MEASURED from the room the hint leaves: one column when fifteen fit, two or three when they do not.
  // Nothing shrinks - the swatches stay 48 px, which is the axis that was just won.
  const btns = strip.children; if (!btns.length) return;
  const sw = btns[0].offsetHeight || 48;
  // prefer the fewest columns, and inside that the widest gap: the gap is what gives the selected swatch's ring somewhere to sit
  // that is not over its neighbour. 320x568 needs two columns at a 4 px gap - one column is 12 px too tall there - which is why
  // the gap is searched rather than fixed.
  let cols = 1, gap = 6;
  outer: for (const c of [1, 2, 3, 4]) {
    for (const g of [6, 4, 2, 0]) {
      const rows = Math.ceil(btns.length / c), w = c * sw + (c - 1) * g;
      // the strip may take a quarter of the width and no more: at 390 px two columns left 252 px of free width for a town that
      // renders 291 px wide, and the framing gate measured it running off the screen. Landscape has the width to spare; portrait
      // does not, so portrait keeps one column and scrolls it (see the routed drag below).
      if (rows * sw + (rows - 1) * g <= room && w + 12 <= Math.max(sw, innerWidth * 0.25)) { cols = c; gap = g; break outer; }
    }
  }
  const rows = Math.ceil(btns.length / cols);
  strip.style.display = 'grid';
  strip.style.gridTemplateColumns = `repeat(${cols}, ${sw}px)`;
  strip.style.gap = gap + 'px';
  strip.style.width = (cols * sw + (cols - 1) * gap) + 'px';   // the 6 px padding is already in the box model
  strip.dataset.cols = String(cols);
  // one column keeps the page's original look exactly; anything wider only happens on a viewport that could not have shown them all
  if (cols > 1) strip.style.maxHeight = 'none';
  strip.dataset.rows = String(rows);
}

function frameStrip() {
  const strip = document.getElementById('pal'), r = strip.getBoundingClientRect();
  // The widest the strip can render, not the width it happens to have now: a selected swatch is scaled 1.22 about its centre,
  // so it reaches 0.61 of a swatch-width past its layout edge. Read from offset* (layout) so the scale cannot flatter it.
  // The widest the strip can RENDER, ink included: a selected swatch is scaled 1.22 about its centre, and its 1.5 px shadow
  // (or a focused swatch's 3 px ring at 2 px offset) is drawn outside that. At 390 px the layout box ends at 56, the scaled
  // swatch at 60.84, and the ink at 64.34 - so 61 would have left a gap 3.34 px narrower than the one the reader sees.
  let edge = r.right;
  for (const b of strip.children) {
    const cs = getComputedStyle(b), ow = parseFloat(cs.outlineWidth) || 0, off = parseFloat(cs.outlineOffset) || 0;
    const ink = Math.max(0, off) + ow + (cs.boxShadow && cs.boxShadow !== 'none' ? 1.5 : 0);
    edge = Math.max(edge, r.left + b.offsetLeft + b.offsetWidth / 2 + b.offsetWidth * 0.61 + ink);
  }
  const gutter = r.left;                          // the strip's own margin from the screen edge, reused as the town's air
  const shift = Math.round(edge / 2 + gutter);   // half the widest edge to centre in the free area, plus the page's own gutter as air
  if (shift > 0) camera.setViewOffset(innerWidth, innerHeight, -shift, 0, innerWidth, innerHeight);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}

scene.add(new THREE.HemisphereLight('#d7f0ee', '#5a8a86', 1.55));
const sun = new THREE.DirectionalLight('#fff0d8', 2.4);
sun.position.set(-14, 22, 10); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = -18; sc.right = 18; sc.top = 18; sc.bottom = -18; sc.near = 1; sc.far = 70;
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 3;
scene.add(sun); scene.add(sun.target);
const fill = new THREE.DirectionalLight('#9fd3dc', 0.45); fill.position.set(12, 8, -10); scene.add(fill);

const mat = (map, extra = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, map, ...extra });
const MAT = { W: mat(texBrick), RF: mat(texTile, { side: THREE.DoubleSide }), GR: mat(texCobble), ST: mat(texStone), PL: mat(null) };
const town = new THREE.Group(); scene.add(town);
const outlineMat = new THREE.LineBasicMaterial({ color: '#1f2d36', transparent: true, opacity: 0.5 });

// water with foam from a blurred land mask
const MS = 256, MB = 17;
const maskData = new Uint8Array(MS * MS);
const maskTex = new THREE.DataTexture(maskData, MS, MS, THREE.RedFormat); maskTex.magFilter = maskTex.minFilter = THREE.LinearFilter; maskTex.needsUpdate = true;
const waterU = { uMask: { value: maskTex }, uTime: { value: 0 }, uShallow: { value: new THREE.Color('#7db8ae') } };
const waterMat = new THREE.MeshLambertMaterial({ color: '#3a7e85' });
waterMat.onBeforeCompile = sh => {
  Object.assign(sh.uniforms, waterU);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position,1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uMask; uniform float uTime; uniform vec3 uShallow;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 muv = (vW.xz + ${MB.toFixed(1)}) / ${(2 * MB).toFixed(1)};
      float m = texture2D(uMask, vec2(muv.x, muv.y)).r;
      float n = sin(vW.x*0.35 + uTime*0.25)*sin(vW.z*0.3 - uTime*0.2);
      diffuseColor.rgb *= 0.97 + 0.05*n;
      diffuseColor.rgb = mix(diffuseColor.rgb, uShallow, smoothstep(0.0, 0.55, m)*0.7);
      float ring = 0.5 + 0.5*sin(m*26.0 - uTime*1.1 + n*0.6);
      float foam = smoothstep(0.72, 0.95, ring) * smoothstep(0.03, 0.2, m) * (1.0 - smoothstep(0.3, 0.45, m)) * 0.45;
      foam += smoothstep(0.45, 0.52, m)*0.6;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93,0.97,0.94), clamp(foam, 0.0, 1.0)*0.9);`);
};
const water = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 1, 1), waterMat);
water.rotation.x = -Math.PI / 2; water.receiveShadow = true; scene.add(water);

function rebuildMask() {
  const cv = document.createElement('canvas'); cv.width = cv.height = MS; const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, MS, MS); g.fillStyle = '#fff';
  const tp = (x, z) => [(x + MB) / (2 * MB) * MS, (z + MB) / (2 * MB) * MS];
  cells.forEach((cl, c) => { if (!has(c, 0) && !has(c, 1)) return; g.beginPath(); cl.v.forEach((i, j) => { const [x, y] = tp(P[i][0], P[i][1]); j ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.fill(); });
  const img = g.getImageData(0, 0, MS, MS).data; let a = new Float32Array(MS * MS), b = new Float32Array(MS * MS);
  for (let i = 0; i < MS * MS; i++) a[i] = img[i * 4] / 255;
  const r = 5;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < MS; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * MS + Math.min(MS - 1, Math.max(0, x))]; for (let x = 0; x < MS; x++) { b[y * MS + x] = s / (2 * r + 1); s += a[y * MS + Math.min(MS - 1, x + r + 1)] - a[y * MS + Math.max(0, x - r)]; } }
    for (let x = 0; x < MS; x++) { let s = 0; for (let y = -r; y <= r; y++) s += b[Math.min(MS - 1, Math.max(0, y)) * MS + x]; for (let y = 0; y < MS; y++) { a[y * MS + x] = s / (2 * r + 1); s += b[Math.min(MS - 1, y + r + 1) * MS + x] - b[Math.max(0, y - r) * MS + x]; } }
  }
  for (let i = 0; i < MS * MS; i++) maskData[i] = Math.min(255, a[i] * 255);
  maskTex.needsUpdate = true;
}

// instanced details
const bushGeo = new THREE.IcosahedronGeometry(1, 1);
const bushMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
const lampMat = new THREE.MeshBasicMaterial({ color: '#ffe6a3' });
const lampGeo = new THREE.SphereGeometry(0.045, 10, 8);
const finGeo = new THREE.LatheGeometry([[0, 0], [0.05, 0.02], [0.09, 0.12], [0.05, 0.2], [0.025, 0.24], [0.025, 0.3], [0.05, 0.36], [0.012, 0.52], [0, 0.56]].map(p => new THREE.Vector2(p[0], p[1])), 10);
const finMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });

let pickables = [];
function rebuild() {
  for (const o of [...town.children]) { town.remove(o); o.geometry?.dispose(); }
  const B = buildTown(); pickables = [];
  const outlineGeos = [];
  for (const k of ['W', 'RF', 'GR', 'ST', 'PL']) {
    const gb = B[k]; if (!gb.p.length) continue;
    const geo = gb.geometry(); const m = new THREE.Mesh(geo, MAT[k]);
    m.castShadow = k !== 'GR'; m.receiveShadow = true; m.userData.info = gb.info; town.add(m); pickables.push(m);
    if (k !== 'PL') outlineGeos.push(new THREE.EdgesGeometry(geo, 28));
  }
  for (const eg of outlineGeos) town.add(new THREE.LineSegments(eg, outlineMat));
  const inst = (geo, material, arr, fn) => { if (!arr.length) return; const im = new THREE.InstancedMesh(geo, material, arr.length); const M = new THREE.Matrix4(), col = new THREE.Color(); arr.forEach((a, i) => { fn(M, col, a); im.setMatrixAt(i, M); im.setColorAt(i, col); }); im.castShadow = true; im.receiveShadow = true; town.add(im); };
  const greens = ['#3f7a4f', '#4d8a4a', '#35684a'];
  inst(bushGeo, bushMat, B.bushes, (M, col, b) => { M.compose(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(b[4] * 3, b[4] * 5, 0)), new THREE.Vector3(b[3], b[3] * 1.05, b[3])); col.set(greens[Math.floor(b[4] * 3)]); });
  inst(lampGeo, lampMat, B.lamps, (M, col, p) => { M.makeTranslation(p[0], p[1], p[2]); col.set('#ffe6a3'); });
  inst(finGeo, finMat, B.finials, (M, col, f) => { M.makeTranslation(f[0], f[1] - 0.04, f[2]); col.setRGB(...shade(PAL[f[3]], 0.7)); });
  rebuildMask();
}

// ---------- gulls ----------
const gulls = [];
{
  const wing = new THREE.BufferGeometry(); wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.07, 0, 0, 0.07, 0.42, 0.02, 0.0], 3)); wing.computeVertexNormals();
  const gm = new THREE.MeshLambertMaterial({ color: '#f7f7f2', side: THREE.DoubleSide });
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group(); const l = new THREE.Mesh(wing, gm), r = new THREE.Mesh(wing, gm); r.scale.x = -1; g.add(l, r);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), gm); body.scale.set(1, 0.8, 2.2); g.add(body);
    g.userData = { l, r, rad: 4 + i * 1.6, h: 7 + i * 1.3, sp: 0.18 + i * 0.05, ph: i * 1.7 }; scene.add(g); gulls.push(g);
  }
}

// ---------- ripples ----------
const ripples = [];
const rippleGeo = new THREE.RingGeometry(0.9, 1, 48); rippleGeo.rotateX(-Math.PI / 2);
function ripple(p) { const m = new THREE.Mesh(rippleGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false })); m.position.set(p.x, p.y + 0.02, p.z); m.scale.setScalar(0.2); scene.add(m); ripples.push({ m, t: 0 }); }

// ---------- sound ----------
let AC = null;
function tone(k, remove) {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const scale = [0, 2, 4, 7, 9]; const n = remove ? -5 : scale[k % 5] + 12 * Math.floor(k / 5);
    const f = 392 * Math.pow(2, Math.min(n, 24) / 12), t = AC.currentTime;
    const o = AC.createOscillator(), g = AC.createGain(); o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + (remove ? 0.25 : 0.6));
    o.connect(g).connect(AC.destination); o.start(t); o.stop(t + 0.7);
  } catch (e) { }
}

// ---------- save / share ----------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function encode() {
  const out = []; for (const [k, col] of [...blocks].sort((a, b) => a[0] - b[0])) { const c = Math.floor(k / 32), lv = k % 32; const v = (c << 12) | (lv << 6) | col; out.push(B64[(v >> 18) & 63], B64[(v >> 12) & 63], B64[(v >> 6) & 63], B64[v & 63]); }
  return 'g' + GRID_SEED + '.' + out.join('');
}
// A DECODER THAT SILENTLY DROPS BLOCKS IS THE SAME CLASS OF DEFECT AS AN IMPORTER THAT SILENTLY DROPS FIELDS. A truncated
// link, a character mangled by a chat client, or a link from a build with a different grid all decode to a PARTIAL town
// that looks deliberate - the player sees a smaller island and no reason for it. decode() therefore counts what it could
// not read, and the caller says so instead of presenting the remains as the town.
function decode(s) {
  const m = /^g(\d+)\.([A-Za-z0-9_-]*)$/.exec(s || ''); if (!m || +m[1] !== GRID_SEED) return null;
  const d = m[2], res = new Map(); let dropped = 0, trailing = d.length % 4;
  for (let i = 0; i + 3 < d.length; i += 4) { const v = (B64.indexOf(d[i]) << 18) | (B64.indexOf(d[i + 1]) << 12) | (B64.indexOf(d[i + 2]) << 6) | B64.indexOf(d[i + 3]); const c = v >> 12, lv = (v >> 6) & 63, col = v & 63; if (c < cells.length && lv < MAXK && col < PALETTE.length) res.set(key(c, lv), col); else dropped++; }
  res.dropped = dropped; res.trailing = trailing; res.bytes = d.length;
  return res;
}
function save() { const s = encode(); try { localStorage.setItem('tidemill.town.v3', s); } catch (e) { } history.replaceState(null, '', '#' + s); }

// ---------- default town: a tall red tower on a small quay ----------
function defaultTown() {
  const bm = new Map();
  const near = (x, z, excl = []) => { let best = -1, bd = 1e9; cells.forEach((cl, i) => { if (excl.includes(i)) return; const d = Math.hypot(cl.c[0] - x, cl.c[1] - z); if (d < bd) { bd = d; best = i; } }); return best; };
  const c0 = near(0, 0), C = cells[c0].c;
  const land = c => bm.set(key(c, 0), 0);
  cells.forEach((cl, i) => { if (Math.hypot(cl.c[0] - C[0], cl.c[1] - C[1]) < 1.55) land(i); });
  const th = -0.5, dir = [Math.cos(th), Math.sin(th)], perp = [-dir[1], dir[0]];
  const seg = (ax, az, bx, bz) => cells.forEach((cl, i) => { const px = cl.c[0] - ax, pz = cl.c[1] - az, vx = bx - ax, vz = bz - az; const t = Math.max(0, Math.min(1, (px * vx + pz * vz) / (vx * vx + vz * vz))); if (Math.hypot(px - vx * t, pz - vz * t) < 0.5) land(i); });
  seg(C[0], C[1], C[0] + dir[0] * 4.4, C[1] + dir[1] * 4.4);
  const jx = C[0] + dir[0] * 2.6, jz = C[1] + dir[1] * 2.6; seg(jx - perp[0] * 1.9, jz - perp[1] * 1.9, jx + perp[0] * 2.1, jz + perp[1] * 2.1);
  for (let k = 1; k <= 10; k++) bm.set(key(c0, k), 0);
  const back = [-dir[0], -dir[1]];
  const put = (x, z, h, col) => { const c = near(x, z, [c0]); bm.set(key(c, 0), 0); for (let k = 1; k <= h; k++) bm.set(key(c, k), col); return c; };
  const rot = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  const h1 = rot(back, 1.1), h2 = rot(back, -1.2), h3 = rot(back, 2.3);
  put(C[0] + h1[0] * 1.25, C[1] + h1[1] * 1.25, 3, 0);
  put(C[0] + h2[0] * 1.3, C[1] + h2[1] * 1.3, 2, 0);
  const y1 = put(C[0] + h3[0] * 1.35, C[1] + h3[1] * 1.35, 1, 2);
  const yc = cells[y1].c, y2 = cells[y1].nb.find(n => n >= 0 && !bm.has(key(n, 1)) && Math.hypot(cells[n].c[0] - C[0], cells[n].c[1] - C[1]) > 1.3);
  if (y2 >= 0 && y2 !== undefined) { bm.set(key(y2, 0), 0); bm.set(key(y2, 1), 2); }
  return bm;
}

// ---------- interaction ----------
let color = 0, erase = false; const undoStack = [];
const pal = document.getElementById('pal');
// the strip fades at whichever edge it is cut off at, and only while there is something past that edge
function palFade() {
  fitStripHeight();
  const more = pal.scrollHeight > pal.clientHeight + 1;
  pal.classList.toggle('more', more);
  pal.classList.toggle('above', more && pal.scrollTop > 1);
}
pal.addEventListener('scroll', palFade, { passive: true });

function selectSwatch(i) { color = i; setErase(false); [...pal.children].forEach((x, j) => x.classList.toggle('on', j === i));
  // the strip may be scrolled on a short viewport, so the colour that is now selected is brought into view - a selection the
  // reader cannot see is not a selection. block:'nearest' does nothing when it is already visible.
  const b = pal.children[i]; if (b && pal.scrollHeight > pal.clientHeight) b.scrollIntoView({ block: 'nearest' }); palFade(); }
PALETTE.forEach((h, i) => { const b = document.createElement('button'); b.style.background = h; b.ariaLabel = 'Colour ' + (i + 1); b.onclick = () => selectSwatch(i); pal.appendChild(b); });
// which swatch, if any, is under this pointer. The rects are read at press time so a resize or a safe-area inset cannot
// leave a stale hit box behind, and the box is the button's own 44x44 - the target size does not change with the owner.
function palHit(x, y) {
  // layout coordinates, not getBoundingClientRect: the selected swatch is scaled 1.22, so its rect is 54px wide and would
  // steal presses from its neighbours. offset* is the layout box and the transform does not touch it.
  const r = pal.getBoundingClientRect(), cx = x - r.left + pal.scrollLeft, cy = y - r.top + pal.scrollTop;
  for (let i = 0; i < pal.children.length; i++) { const c = pal.children[i];
    if (cx >= c.offsetLeft && cx <= c.offsetLeft + c.offsetWidth && cy >= c.offsetTop && cy <= c.offsetTop + c.offsetHeight) return i; }
  return -1;
}
pal.children[0].classList.add('on');
const eraseBtn = document.getElementById('erase');
function setErase(v) { erase = v; eraseBtn.classList.toggle('on', v); }
eraseBtn.onclick = () => setErase(!erase);
document.getElementById('undo').onclick = () => { if (!undoStack.length) return; blocks = undoStack.pop(); rebuild(); save(); tone(0, true); };
const toast = document.getElementById('toast');
function say(t) { toast.textContent = t; toast.classList.add('show'); clearTimeout(say.t); say.t = setTimeout(() => toast.classList.remove('show'), 1800); }
document.getElementById('share').onclick = async () => {
  save(); const url = location.href;
  try { if (navigator.share) { await navigator.share({ title: 'My Tidemill town', url }); return; } await navigator.clipboard.writeText(url); say('Link copied'); } catch (e) { say('Link is in the address bar'); }
};

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function cellAt(x, z) {
  for (let c = 0; c < cells.length; c++) { const v = cells[c].v; let inside = false; for (let i = 0, j = 3; i < 4; j = i++) { const a = P[v[i]], b = P[v[j]]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside; } if (inside) return c; }
  return -1;
}
function pick(cx, cy) {
  ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(pickables, false)[0];
  if (hit) return { info: hit.object.userData.info[hit.faceIndex], point: hit.point };
  const p = new THREE.Vector3(); if (!ray.ray.intersectPlane(plane, p)) return null;
  const c = cellAt(p.x, p.z); return c < 0 ? null : { info: { c, k: -1, t: 'water' }, point: p };
}
function snapshot() { undoStack.push(new Map(blocks)); if (undoStack.length > 120) undoStack.shift(); }
function act(cx, cy, forceErase) {
  const h = pick(cx, cy); if (!h || !h.info) return;
  const { c, k, t, e } = h.info; const rem = forceErase || erase;
  let target = null;
  if (rem) { if (t !== 'water') target = [c, k]; }
  else if (t === 'water') target = [c, 0];
  else if (t === 'top') target = [c, k + 1];
  else if (t === 'rail') target = [c, 1];
  else if (t === 'under') target = [c, k - 1];
  else if (t === 'side') target = [cells[c].nb[e], 0];
  else if (t === 'wall') { const n = cells[c].nb[e]; target = n >= 0 ? [n, k] : null; }
  if (!target || target[0] < 0 || target[1] < 0 || target[1] >= MAXK) return;
  const [tc, tk] = target;
  snapshot();
  if (rem) { if (!has(tc, tk)) { undoStack.pop(); return; } blocks.delete(key(tc, tk)); }
  else {
    if (has(tc, tk)) { undoStack.pop(); return; }
    blocks.set(key(tc, tk), color);
    if (tk >= 1 && !has(tc, 0)) blocks.set(key(tc, 0), color);
  }
  tone(tk, rem); ripple(h.point); rebuild(); save(); hideHint();
  if (navigator.vibrate) navigator.vibrate(rem ? 18 : 8);
}
let hintGone = false; function hideHint() { if (hintGone) return; hintGone = true; document.getElementById('hint').classList.add('fade'); document.getElementById('title').classList.add('fade'); }
setTimeout(() => document.getElementById('title').classList.add('fade'), 5000);

const el = renderer.domElement; let down = null, pointers = 0, lpTimer = 0, lastInteract = performance.now();
el.addEventListener('pointerdown', ev => {
  pointers++; lastInteract = performance.now(); controls.autoRotate = false;
  if (pointers > 1) { down = null; clearTimeout(lpTimer); return; }
  down = { x: ev.clientX, y: ev.clientY, t: performance.now(), btn: ev.button, used: false, pal: palHit(ev.clientX, ev.clientY),
    // A DRAG THAT STARTS ON THE STRIP SCROLLS THE STRIP, because nothing else can. #pal and its buttons carry pointer-events:none
    // so that a tap falls through to the canvas and palHit() can pick the swatch - which also means no wheel and no drag ever
    // reaches the container, and on a viewport too short for fifteen swatches the hidden ones were unreachable by any gesture.
    // The press is the only place the page can intercept it, so it is intercepted here: inside the strip's rect, a vertical drag
    // moves the strip instead of orbiting the camera. Outside it, nothing changes.
    strip: (() => { const r = pal.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom ? { top: pal.scrollTop, y: ev.clientY } : null; })() };
  // a press on a swatch is not a press on the water: no long-press erase, and no block placed on release
  if (down.pal < 0 && ev.pointerType !== 'mouse') lpTimer = setTimeout(() => { if (down && !down.moved) { down.used = true; act(down.x, down.y, true); } }, 480);
});
el.addEventListener('pointermove', ev => {
  if (down && down.strip && pal.scrollHeight > pal.clientHeight + 1 && Math.abs(ev.clientY - down.strip.y) > 6) {
    pal.scrollTop = down.strip.top - (ev.clientY - down.strip.y);   // the strip follows the finger
    down.used = true; down.moved = true; clearTimeout(lpTimer); palFade(); return;   // and the camera does not move
  }
  if (down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 8) { down.moved = true; clearTimeout(lpTimer); }
});
const up = ev => {
  pointers = Math.max(0, pointers - 1); clearTimeout(lpTimer);
  if (down && !down.moved && !down.used && performance.now() - down.t < 450) {
    if (down.pal >= 0) selectSwatch(down.pal);            // a tap on the strip picks the colour
    else act(down.x, down.y, down.btn === 2);
  }
  down = null; lastInteract = performance.now();
};
el.addEventListener('pointerup', up); el.addEventListener('pointercancel', () => { pointers = Math.max(0, pointers - 1); down = null; clearTimeout(lpTimer); });
el.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; renderer.setSize(innerWidth, innerHeight); frameStrip(); palFade(); });

// ---------- boot ----------
// THE LINK IS READ BEFORE ANYTHING ELSE, AND WHAT IT COULD NOT READ IS SAID OUT LOUD. A link that decodes to nothing is
// not a town - it is a broken link - so it falls back to the last town in this browser, or the default one, and says so.
const hashTown = decode(location.hash.slice(1));
const storedTown = decode((() => { try { return localStorage.getItem('tidemill.town.v3'); } catch (e) { return null; } })());
const linkProblem = (() => {
  if (!location.hash || location.hash.length < 2) return '';
  if (!hashTown) return 'that link could not be read - showing ' + (storedTown && storedTown.size ? 'your last town' : 'the starting town');
  if (hashTown.size === 0) return 'that link holds no town - showing ' + (storedTown && storedTown.size ? 'your last town' : 'the starting town');
  // no invented count: cutting the tail removes whole entries, and how many were meant cannot be known from what is left.
  // Say what is true - part of it could not be read - rather than a number that would understate the loss.
  if (hashTown.dropped || hashTown.trailing) return 'the link is damaged - part of it could not be read, so this town may be missing blocks';
  return '';
})();
blocks = (hashTown && hashTown.size ? hashTown : (storedTown && storedTown.size ? storedTown : defaultTown()));
rebuild(); save(); frameStrip(); requestAnimationFrame(() => { fitStripHeight(); frameStrip(); palFade(); });
if (linkProblem) setTimeout(() => say(linkProblem), 600);   // after the title has faded, so it is read not missed
controls.autoRotateSpeed = 0.35;
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  waterU.uTime.value = t;
  if (performance.now() - lastInteract > 14000) controls.autoRotate = true;
  controls.update();
  for (const g of gulls) { const u = g.userData, a = t * u.sp + u.ph; g.position.set(Math.cos(a) * u.rad, u.h + Math.sin(t * 0.7 + u.ph) * 0.4, Math.sin(a) * u.rad); g.rotation.y = -a; const f = Math.sin(t * 6 + u.ph) * 0.5; u.l.rotation.z = f; u.r.rotation.z = -f; }
  for (let i = ripples.length - 1; i >= 0; i--) { const r = ripples[i]; r.t += dt; r.m.scale.setScalar(0.2 + r.t * 1.6); r.m.material.opacity = Math.max(0, 0.8 - r.t * 1.2); if (r.t > 0.7) { scene.remove(r.m); r.m.material.dispose(); ripples.splice(i, 1); } }
  renderer.render(scene, camera);
});
// the build's own hook, plus what a gesture gate needs to read: the selected colour, the strip's layout boxes (offset*,
// so the selected swatch's 1.22 transform cannot inflate a hit box), and the block count
window.__tm = { act, cells, blocks: () => blocks, camera, controls, encode, setColor: i => { color = i; },
  get color() { return color; }, get selected() { return [...pal.children].findIndex(x => x.classList.contains('on')); },
  // THE BOX THE READER SEES, SO THE STRIP'S OWN SCROLL COMES OFF IT. offsetTop is layout and knows nothing about the strip
  // scrolling; on a short viewport the strip scrolls, and this hook reported swatch 14 at y 660 while it was drawn at y 480 -
  // so a gate that trusted it was pressing coordinates in the wrong place and passing. palHit() always added scrollTop; this
  // hook is the one that did not, which is the fifth instrument-over-subject finding today and the second in a gate.
  palBox: i => { const r = pal.getBoundingClientRect(), c = pal.children[i]; return [r.left + c.offsetLeft - pal.scrollLeft, r.top + c.offsetTop - pal.scrollTop, c.offsetWidth, c.offsetHeight]; } };
