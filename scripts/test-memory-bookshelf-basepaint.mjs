/**
 * 재질 바탕 픽셀 최적화 검증: 최적화 전 코드(그대로 복사)와 새 코드의 결과가 바이트 단위로 같은지 확인
 * 사용법: node scripts/test-memory-bookshelf-basepaint.mjs
 */
import { paintBasePixels, woodPixels, normalTilePixels } from '../src/features/memory-bookshelf/render/basePaint.ts';

// ── 최적화 전 (canvasKit.ts paintBase 원본) ──
function hash2(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = (t) => t * t * (3 - 2 * t);
function valueNoise(x, y, seed = 0, period = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const w = (a) => (period ? ((a % period) + period) % period : a);
  const a = hash2(w(xi), w(yi), seed), b = hash2(w(xi + 1), w(yi), seed), c = hash2(w(xi), w(yi + 1), seed), d = hash2(w(xi + 1), w(yi + 1), seed);
  const u = fade(xf), v = fade(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 4, seed = 0, period = 0) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += amp * valueNoise(x * f, y * f, seed + i * 17, period ? period * f : 0); f *= 2; amp *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function oldPaint(w, h, kind, base, opts) {
  const img = { data: new Uint8ClampedArray(w * h * 4) };
  const om = { data: new Uint8ClampedArray(w * h * 4) };
  const [br, bg, bb] = hexToRgb(base);
  const seed = opts.seed;
  const wear = opts.wear ?? 0.5;
  const sc = 64 / Math.max(w, h);
  const marble = opts.marble ? opts.marble.map(hexToRgb) : null;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = br, g = bg, b = bb, rough = opts.roughness;
      if (kind === 'marbled' && marble) {
        const nx = x * sc * 0.9, ny = y * sc * 0.9;
        const wx = fbm(nx * 0.7, ny * 0.7, 4, seed) * 6;
        const wy = fbm(nx * 0.7 + 9, ny * 0.7 + 3, 4, seed + 5) * 6;
        const band = Math.sin((nx + wx) * 1.4 + Math.sin((ny + wy) * 0.9) * 2.2);
        const vein = Math.abs(Math.sin((nx * 0.6 + wy) * 3.1 + (ny + wx) * 0.4));
        const t = band * 0.5 + 0.5;
        const c0 = marble[0], c1 = marble[1], c2 = marble[2];
        r = c0[0] + (c2[0] - c0[0]) * (t > 0.5 ? (t - 0.5) * 2 : 0);
        g = c0[1] + (c2[1] - c0[1]) * (t > 0.5 ? (t - 0.5) * 2 : 0);
        b = c0[2] + (c2[2] - c0[2]) * (t > 0.5 ? (t - 0.5) * 2 : 0);
        if (vein < 0.12) { const k = 1 - vein / 0.12; r += (c1[0] - r) * k * 0.9; g += (c1[1] - g) * k * 0.9; b += (c1[2] - b) * k * 0.9; }
        const speck = valueNoise(x * 0.9, y * 0.9, seed + 77);
        if (speck > 0.93) { r = c1[0]; g = c1[1]; b = c1[2]; }
        rough = 0.55;
      } else {
        const blot = fbm(x * sc * 1.6, y * sc * 1.6, 4, seed) - 0.5;
        let detail = 0;
        if (kind === 'leather') {
          const pore = valueNoise(x * 0.55, y * 0.55, seed + 3);
          const crease = Math.abs(fbm(x * sc * 5, y * sc * 5, 3, seed + 9) - 0.5);
          detail = (pore > 0.82 ? -0.06 : 0) + (crease < 0.035 ? -0.05 : 0) + (valueNoise(x * 0.25, y * 0.25, seed + 4) - 0.5) * 0.05;
          rough = opts.roughness + blot * 0.25;
        } else if (kind === 'cloth' || kind === 'printed') {
          const wx = (x % 4) < 2 ? 1 : 0, wy = (y % 4) < 2 ? 1 : 0;
          detail = (wx ^ wy ? 0.035 : -0.035) + (valueNoise(x * 0.5, y * 0.08, seed + 6) - 0.5) * 0.08 + (valueNoise(x * 0.08, y * 0.5, seed + 7) - 0.5) * 0.06;
          rough = opts.roughness;
        } else {
          detail = (valueNoise(x * 0.4, y * 0.4, seed + 2) - 0.5) * 0.04;
        }
        const k = blot * 0.16 + detail;
        r = br * (1 + k); g = bg * (1 + k); b = bb * (1 + k);
      }
      const ex = Math.min(x, w - 1 - x) / w, ey = Math.min(y, h - 1 - y) / h;
      const edge = Math.min(ex, ey);
      const corner = Math.min(1, Math.hypot(Math.min(x, w - x) / w, Math.min(y, h - y) / h) * 9);
      let dark = edge < 0.03 ? (0.03 - edge) / 0.03 : 0;
      dark = dark * 0.22 * wear + (1 - corner) * 0.12 * wear;
      const scuff = (1 - corner) * (valueNoise(x * 0.35, y * 0.35, seed + 11) > 0.55 ? 0.18 : 0) * wear;
      r = r * (1 - dark) + (255 - r) * scuff * 0.5;
      g = g * (1 - dark) + (255 - g) * scuff * 0.45;
      b = b * (1 - dark) + (255 - b) * scuff * 0.4;
      img.data[i] = Math.max(0, Math.min(255, r)); img.data[i + 1] = Math.max(0, Math.min(255, g)); img.data[i + 2] = Math.max(0, Math.min(255, b)); img.data[i + 3] = 255;
      om.data[i] = 255; om.data[i + 1] = Math.max(0, Math.min(255, rough * 255)); om.data[i + 2] = 0; om.data[i + 3] = 255;
    }
  }
  return { color: img.data, orm: om.data };
}

const specs = [
  { w: 160, h: 236, kind: 'leather', base: '#5A1E24', seed: 370, roughness: 0.62, wear: 0.55 },
  { w: 160, h: 236, kind: 'cloth', base: '#2F4A3A', seed: 610, roughness: 0.8, wear: 0.65 },
  { w: 96, h: 512, kind: 'leather', base: '#F1E4C8', seed: 8125, roughness: 0.5, wear: 0.4 },
  { w: 88, h: 512, kind: 'printed', base: '#C8B27A', seed: 42, roughness: 0.7, wear: 0.4 },
  { w: 300, h: 450, kind: 'marbled', base: '#334455', seed: 13, roughness: 0.6, wear: 0.55, marble: ['#2E4A5E', '#C9A45C', '#8C3B3B'] },
  { w: 640, h: 960, kind: 'paper', base: '#F4ECD8', seed: 913, roughness: 0.9, wear: 0.08 },
  { w: 333, h: 517, kind: 'paper', base: '#EFE3C6', seed: 913, roughness: 0.9, wear: 0.08 },
  { w: 768, h: 1130, kind: 'leather', base: '#1F2B44', seed: 77, roughness: 0.55, wear: 0.55 },
];
let fail = 0;
let tOld = 0, tNew = 0;
for (const s of specs) {
  let t = performance.now();
  const a = oldPaint(s.w, s.h, s.kind, s.base, s);
  tOld += performance.now() - t;
  t = performance.now();
  const b = paintBasePixels(s);
  tNew += performance.now() - t;
  let diff = 0;
  for (let i = 0; i < a.color.length; i++) if (a.color[i] !== b.color[i] || a.orm[i] !== b.orm[i]) diff++;
  const ok = diff === 0;
  if (!ok) fail++;
  console.log(`${ok ? '✅' : '❌'} ${s.kind} ${s.w}x${s.h} — 다른 바이트 ${diff}`);
  // 종이: orm 없이도 색은 같아야 함
  if (s.kind === 'paper') {
    const c = paintBasePixels({ ...s, noOrm: true });
    let d2 = 0;
    for (let i = 0; i < a.color.length; i++) if (a.color[i] !== c.color[i]) d2++;
    if (d2) fail++;
    console.log(`${d2 ? '❌' : '✅'} ${s.kind} ${s.w}x${s.h} (orm 생략) — 다른 바이트 ${d2}`);
  }
}
// ── 나무 · 노멀맵 (textures.ts 원본) ──
function oldWood(kind) {
  const w = 1024, h = 256;
  const data = new Uint8ClampedArray(w * h * 4);
  const base = kind === 'oak' ? [150, 106, 62] : kind === 'walnutBack' ? [62, 39, 25] : [92, 58, 36];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const warp = fbm(x / 220, y / 26, 3, 2) * 14;
    const ring = Math.sin((y + warp) * 0.42 + fbm(x / 90, y / 40, 2, 5) * 6);
    const streak = fbm(x / 300, y / 5, 3, 11);
    const pore = valueNoise(x / 1.6, y * 1.4, 13) > 0.86 ? -0.08 : 0;
    const figure = fbm(x / 160, y / 9, 4, 17);
    const dark = figure > 0.62 ? -(figure - 0.62) * 1.4 : 0;
    let k = ring * 0.09 + (streak - 0.5) * 0.46 + pore + dark;
    if (kind === 'walnutBack') k += Math.abs(((y / h) * 4) % 1 - 0.0) < 0.012 ? -0.35 : 0;
    const i = (y * w + x) * 4;
    data[i] = Math.max(0, Math.min(255, base[0] * (1 + k)));
    data[i + 1] = Math.max(0, Math.min(255, base[1] * (1 + k * 1.05)));
    data[i + 2] = Math.max(0, Math.min(255, base[2] * (1 + k * 1.1)));
    data[i + 3] = 255;
  }
  return data;
}
function oldNormal(kind) {
  const n = kind === 'cloth' ? 64 : 256;
  const hf = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v = 0;
    if (kind === 'leather') { const a = fbm(x / 16, y / 16, 3, 3, n / 16); const b = fbm(x / 6, y / 6, 2, 8, n / 6); v = 1 - Math.abs(a - 0.5) * 2; v = Math.pow(v, 3) * 0.8 + b * 0.25; }
    else if (kind === 'cloth') { const u = Math.sin((x / n) * Math.PI * 2 * 16); const w = Math.sin((y / n) * Math.PI * 2 * 16); const over = ((Math.floor((x / n) * 16) + Math.floor((y / n) * 16)) % 2) === 0; v = (over ? u * 0.5 + 0.5 : w * 0.5 + 0.5) * 0.8 + valueNoise(x / 3, y / 3, 1, n / 3) * 0.2; }
    else if (kind === 'wood') v = fbm(x / 64, y / 4, 3, 21, n / 64) * 0.7 + valueNoise(x / 2, y / 8, 4, n / 2) * 0.3;
    else v = fbm(x / 8, y / 8, 3, 5, n / 8);
    hf[y * n + x] = v;
  }
  const strength = kind === 'leather' ? 2.2 : kind === 'cloth' ? 1.6 : kind === 'wood' ? 1.2 : 0.6;
  const data = new Uint8ClampedArray(n * n * 4);
  const at = (x, y) => hf[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const len = Math.hypot(dx, dy, 1);
    const i = (y * n + x) * 4;
    data[i] = ((-dx / len) * 0.5 + 0.5) * 255; data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255; data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  return data;
}
const same = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++; return d; };
for (const k of ['walnut', 'walnutBack', 'oak']) {
  const d = same(oldWood(k), woodPixels(k));
  if (d) fail++;
  console.log(`${d ? '❌' : '✅'} 나무 ${k} — 다른 바이트 ${d}`);
}
for (const k of ['leather', 'cloth', 'paper', 'wood']) {
  const d = same(oldNormal(k), normalTilePixels(k));
  if (d) fail++;
  console.log(`${d ? '❌' : '✅'} 노멀맵 ${k} — 다른 바이트 ${d}`);
}
console.log(`\n시간: 이전 ${tOld.toFixed(0)}ms → 새 코드 ${tNew.toFixed(0)}ms (×${(tOld / tNew).toFixed(2)})`);
console.log(fail ? `${fail}건 불일치` : '모두 동일');
process.exit(fail ? 1 : 0);
