/**
 * 쌓인 눈 전용 화가
 *
 * 깜빡임을 원천적으로 막기 위한 규칙
 *  1. 화면의 캔버스를 절대 지우지 않는다. 달라진 열만 계산해서 putImageData 로 한 번에 덮어쓴다 (빈 프레임이 존재할 수 없다).
 *  2. GPU 캔버스에서 복사해 오지 않는다. 내리는 눈 · 눈사람과 캔버스도 상태도 공유하지 않는다.
 *  3. 형태가 그대로면 한 픽셀도 다시 그리지 않는다.
 */
import { clamp, hash2, noise2, snowRamp } from './noise';
import { PAD, type SnowField } from './snowField';

const RAMP_N = 1023;
const RAMP = new Float32Array((RAMP_N + 1) * 3);
for (let i = 0; i <= RAMP_N; i++) RAMP.set(snowRamp(i / RAMP_N), i * 3);

interface Crumb { x: number; i: number; size: number; r1: number; r3: number; hang: boolean; y: number; a: number }

const sstep = (a: number, b: number, v: number) => { const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a); return t * t * (3 - 2 * t); };

export class CapPainter {
  readonly w: number;
  readonly h: number;
  private img: ImageData;
  private done: Float32Array;
  private weight = -1;
  private mark: Uint8Array;
  /** 열마다 지난번에 칠한 가장 아래 행 (눈이 위로 줄어든 뒤에도 그 아래 알갱이까지 정리하기 위해) */
  private low: Int16Array;
  private Z: Float32Array;
  private A: Float32Array;
  private big: Float32Array | null = null;
  private fine!: Float32Array;
  private speck!: Float32Array;
  private crumbs: Crumb[] = [];

  constructor(private f: SnowField, private ctx: CanvasRenderingContext2D) {
    this.w = f.n;
    this.h = Math.round((f.top + f.bottom) * f.S);
    const N = this.w * this.h;
    this.img = new ImageData(this.w, this.h);
    this.done = new Float32Array(this.w * 4);
    this.mark = new Uint8Array(this.w);
    this.low = new Int16Array(this.w);
    this.Z = new Float32Array(N);
    this.A = new Float32Array(N);
    const { width: W, seed } = f.o;
    for (let c = 0, n = Math.round(W / 11); c < n; c++) {
      const r1 = hash2(c, 1, seed + 31);
      const r2 = hash2(c, 2, seed + 31);
      const x = 5 + r1 * (W - 10);
      if (noise2(x / 24, 11.5, seed + 33) < 0.52) continue;
      const c0 = { x, i: Math.min(f.n - 1, Math.round((x + PAD) * f.S)), size: 0.25 + r2 * r2 * 0.8, r1, r3: hash2(c, 3, seed + 31), y: 0, a: 0 };
      // 테두리 위 알갱이(눈에 덮일 때까지 그대로 남는다)와, 두껍게 쌓였을 때 처진 끝에 붙는 알갱이
      this.crumbs.push({ ...c0, hang: false });
      if (r2 > 0.45) this.crumbs.push({ ...c0, hang: true });
    }
  }

  /** 질감은 카드에 고정된 값이라 한 번만 계산한다 */
  prepare() {
    if (this.big) return;
    const { w, h } = this;
    const { S, top } = this.f;
    const seed = this.f.o.seed;
    const big = new Float32Array(w * h);
    this.fine = new Float32Array(w * h);
    this.speck = new Float32Array(w * h);
    const layer = (out: Float32Array, px: number, py: number, s: number, gain: number) => {
      for (let j = 0; j < h; j++) {
        const y = ((j + 0.5) / S - top) / py;
        const yi = Math.floor(y);
        const ty = y - yi;
        const v = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
        let cell = NaN, l = 0, r = 0;
        for (let i = 0; i < w; i++) {
          const x = (i + 0.5) / S / px;
          const xi = Math.floor(x);
          if (xi !== cell) {
            cell = xi;
            const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s);
            l = a + (hash2(xi, yi + 1, s) - a) * v;
            r = b + (hash2(xi + 1, yi + 1, s) - b) * v;
          }
          const t = x - xi;
          out[j * w + i] += (l + (r - l) * (t * t * t * (t * (t * 6 - 15) + 10)) - 0.5) * gain;
        }
      }
    };
    layer(big, 9, 6.5, seed + 11, 3.4);
    layer(big, 3.4, 2.8, seed + 12, 0.95);
    layer(this.fine, 1.25, 1.15, seed + 13, 0.24);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const h2 = hash2(i >> 1, j >> 1, seed + 22);
        this.speck[j * w + i] = (hash2(i, j, seed + 21) - 0.5) * 0.06 + (h2 - 0.5) * 0.06 + (h2 > 0.988 ? 0.3 : h2 < 0.014 ? -0.13 : 0);
      }
    }
    this.big = big;
  }

  /**
   * 달라진 부분만 다시 그린다.
   * @param eps 이 값(px)보다 작은 변화는 모아 두었다가 그린다
   */
  paint(D: number, melt: number, eps = 0.05): boolean {
    this.prepare();
    const { f, w, done, mark } = this;
    const cur = f.fill(D, melt);
    const weight = clamp(D / 9, 0.35, 1);
    const all = Math.abs(weight - this.weight) > 0.012 || (eps === 0 && weight !== this.weight);
    mark.fill(all ? 1 : 0);
    let any = all;
    for (let i = 0; i < w; i++) {
      const k = i * 4;
      if (Math.abs(cur[k] - done[k]) <= eps && Math.abs(cur[k + 1] - done[k + 1]) <= eps && Math.abs(cur[k + 2] - done[k + 2]) <= eps * 0.4 && cur[k + 2] === 0 === (done[k + 2] === 0)) continue;
      any = true;
      for (let q = Math.max(0, i - 4), e = Math.min(w - 1, i + 4); q <= e; q++) mark[q] = 1;
    }
    for (const c of this.crumbs) {
      const h = f.disp[c.i];
      const a = sstep(c.r3 * 5, c.r3 * 5 + 0.4, D) * (c.hang ? sstep(0.5, 1.2, h) * sstep(6.6, 7.3, D) * (1 - sstep(0.42, 0.56, melt)) : 1 - sstep(0.5, 1.6, h));
      // 한번 붙은 알갱이는 자리를 옮기지 않는다
      const y = c.a > 0 && eps > 0 ? c.y : c.hang ? cur[c.i * 4 + 1] + 0.3 + c.r3 * c.r3 * 4 : f.edge[c.i] - c.size * 0.55;
      if (Math.abs(a - c.a) <= 0.03 && a === 0 === (c.a === 0) && (a === 0 || y === c.y)) continue;
      c.y = y;
      c.a = a;
      any = true;
      const r = Math.ceil(c.size * f.S * 1.5) + 2;
      for (let q = Math.max(0, c.i - r), e = Math.min(w - 1, c.i + r); q <= e; q++) mark[q] = 1;
    }
    if (!any) return false;
    if (all) this.weight = weight;
    // 가까운 구간은 합쳐서 처리
    for (let i = 0; i < w; ) {
      if (!mark[i]) { i++; continue; }
      let e = i + 1;
      for (let q = e; q < w && q < e + 20; q++) if (mark[q]) e = q + 1;
      this.span(cur, i, e, this.weight);
      i = e;
    }
    return true;
  }

  private span(cur: Float32Array, i0: number, i1: number, weight: number) {
    const { w, h, Z, A, done } = this;
    const { S, top } = this.f;
    const W = this.f.o.width;
    const big = this.big!;
    const { fine, speck } = this;
    const px = this.img.data;
    let lo = Infinity, hi = -Infinity;
    for (let i = i0; i < i1; i++) {
      const k = i * 4;
      lo = Math.min(lo, cur[k], done[k + 2] > 0 ? done[k] : Infinity);
      hi = Math.max(hi, cur[k + 1], cur[k + 3], done[k + 2] > 0 ? done[k + 1] : -Infinity);
    }
    for (const c of this.crumbs) if (c.a > 0 && c.i > i0 - 12 && c.i < i1 + 12) hi = Math.max(hi, c.y + c.size * 2 - 5);
    const j0 = Math.max(0, Math.floor((lo - 3 + top) * S));
    let j1 = Math.min(h, Math.ceil((hi + 7 + top) * S));
    for (let i = i0; i < i1; i++) if (this.low[i] > j1) j1 = this.low[i];
    this.low.fill(j1, i0, i1);
    const a0 = Math.max(0, i0 - 1), a1 = Math.min(w, i1 + 1);
    const b0 = Math.max(0, j0 - 1), b1 = Math.min(h, j1 + 1);
    const at = (i: number, c: number) => cur[(i < 0 ? 0 : i >= w ? w - 1 : i) * 4 + c];

    // 1) 부피
    for (let i = a0; i < a1; i++) {
      const yT = at(i, 0), yB = at(i, 1), cov = at(i, 2);
      for (let j = b0, n = b0 * w + i; j < b1; j++, n += w) A[n] = 0;
      if (cov <= 0) continue;
      const st = ((at(i + 3, 0) - at(i - 3, 0)) * S) / 6, sb = ((at(i + 3, 1) - at(i - 3, 1)) * S) / 6;
      const ct = 1 / Math.sqrt(1 + st * st), cb = 1 / Math.sqrt(1 + sb * sb);
      const th = Math.max(0.4, yB - yT);
      const Rt = clamp(th * 0.85, 0.6, 12), Rb = clamp(th * 0.38, 0.4, 3.6);
      const vol = Math.min(th * 0.62, 8), amp = clamp(th / 8, 0.12, 1);
      const e0 = Math.max(b0, Math.floor((yT + top) * S) - 4), e1 = Math.min(b1, Math.ceil((yB + top) * S) + 4);
      for (let j = e0; j < e1; j++) {
        const y = (j + 0.5) / S - top;
        const dt = (y - yT) * ct, db = (yB - y) * cb;
        const a = clamp(dt * S + 0.5) * clamp(db * S + 0.5) * cov;
        if (a <= 0) continue;
        const q = 1 - clamp(dt / Rt), p = 1 - clamp(db / Rb);
        const n = j * w + i;
        Z[n] = vol * Math.sqrt(1 - q * q) * (0.45 + 0.55 * Math.sqrt(1 - p * p)) + big[n] * amp + fine[n];
        A[n] = a;
      }
    }

    // 2) 음영 + 그림자
    const kk = 1.7 * weight + 0.4;
    for (let i = i0; i < i1; i++) {
      const yT = at(i, 0), yB = at(i, 1), cov = at(i, 2), edge = at(i, 3);
      const st = ((at(i + 3, 0) - at(i - 3, 0)) * S) / 6, sb = ((at(i + 3, 1) - at(i - 3, 1)) * S) / 6;
      const ct = 1 / Math.sqrt(1 + st * st), cb = 1 / Math.sqrt(1 + sb * sb);
      const x = (i + 0.5) / S - PAD;
      const onCard = x > 0 && x < W;
      const span = Math.max(1, yB - yT);
      for (let j = j0; j < j1; j++) {
        const n = j * w + i, p = n * 4;
        if (cov <= 0) { px[p + 3] = 0; continue; }
        const y = (j + 0.5) / S - top;
        const a = A[n];
        let sh = 0;
        if (a < 1) {
          const up = (yT - y) * ct, dn = (y - yB) * cb;
          const ds = up > dn ? up : dn;
          if (ds >= -1.2) sh = 0.42 * cov * (1 - sstep(-1.1, 1.5, ds));
          if (onCard && y > edge && dn > -1)
            sh = Math.max(sh, cov * (0.3 * weight * (1 - sstep(-0.6, kk * 1.9, dn - 0.7 * weight)) + 0.2 * weight * (1 - sstep(-0.4, 1.1, dn - 0.2))));
        }
        const back = sh * (1 - a);
        const oa = a + back;
        if (oa < 0.002) { px[p + 3] = 0; continue; }
        let r = 112 * back, g = 137 * back, b = 158 * back;
        if (a > 0) {
          const zc = Z[n];
          const zl = i > 0 && A[n - 1] > 0 ? Z[n - 1] : zc * 0.9, zr = i < w - 1 && A[n + 1] > 0 ? Z[n + 1] : zc * 0.9;
          const zu = j > 0 && A[n - w] > 0 ? Z[n - w] : zc * 0.7, zd = j < h - 1 && A[n + w] > 0 ? Z[n + w] : zc * 0.7;
          const nx = (zl - zr) * S * 0.5, ny = (zu - zd) * S * 0.5;
          const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1.1);
          const lam = Math.max(0, (nx * -0.34 + ny * -0.74 + 1.05 * 0.58) * inv);
          const v = clamp((y - yT) / span);
          const t = 0.25 + 0.6 * lam + 0.34 * (0.5 - 0.5 * ny * inv) - 0.2 * v * v + speck[n];
          const c = (t <= 0 ? 0 : t >= 1 ? RAMP_N : (t * RAMP_N + 0.5) | 0) * 3;
          const k = v * v * 0.12;
          r += (RAMP[c] + (252 - RAMP[c]) * k) * a;
          g += (RAMP[c + 1] + (244 - RAMP[c + 1]) * k) * a;
          b += (RAMP[c + 2] + (232 - RAMP[c + 2]) * k) * a;
        }
        px[p] = r / oa; px[p + 1] = g / oa; px[p + 2] = b / oa; px[p + 3] = oa * 255;
      }
    }

    // 3) 작은 알갱이
    for (const c of this.crumbs) if (c.a > 0) this.crumb(c, i0, i1, j0, j1);
    done.set(cur.subarray(i0 * 4, i1 * 4), i0 * 4);
    this.ctx.putImageData(this.img, 0, 0, i0, j0, i1 - i0, j1 - j0);
  }

  private crumb(c: Crumb, i0: number, i1: number, j0: number, j1: number) {
    const { S, top } = this.f;
    const X = (c.x + PAD) * S, Y = (c.y + top) * S, R = c.size * S;
    const px = this.img.data;
    const ca = Math.cos(c.r1 * 3), sa = Math.sin(c.r1 * 3);
    const over = (p: number, r: number, g: number, b: number, a: number) => {
      const da = px[p + 3] / 255, oa = a + da * (1 - a);
      if (oa <= 0) return;
      const k = (da * (1 - a)) / oa, m = a / oa;
      px[p] = px[p] * k + r * m; px[p + 1] = px[p + 1] * k + g * m; px[p + 2] = px[p + 2] * k + b * m; px[p + 3] = oa * 255;
    };
    for (let j = Math.max(j0, Math.floor(Y - R * 1.6 - 1)), je = Math.min(j1, Math.ceil(Y + R * 1.6 + 1)); j < je; j++) {
      for (let i = Math.max(i0, Math.floor(X - R * 1.5 - 1)), ie = Math.min(i1, Math.ceil(X + R * 1.5 + 1)); i < ie; i++) {
        const p = (j * this.w + i) * 4;
        const dx = i + 0.5 - X, dy = j + 0.5 - Y;
        const s = clamp((1 - Math.hypot((dx - R * 0.2) / (R * 1.15), (dy - R * 0.45) / (R * 0.95))) * R + 0.5);
        if (s > 0) over(p, 104, 128, 150, 0.2 * s * c.a);
        const b = clamp((1 - Math.hypot((dx * ca + dy * sa) / R, (dy * ca - dx * sa) / (R * 0.86))) * R * 0.93 + 0.5);
        if (b <= 0) continue;
        // 왼쪽 위에서 빛을 받은 공
        const fx = dx / R + 0.3, fy = dy / R + 0.4;
        const B = fx * 0.3 + fy * 0.4;
        const t = clamp((-B + Math.sqrt(B * B + 0.75 * (fx * fx + fy * fy))) / 0.75);
        const u = t < 0.6 ? t / 0.6 : (t - 0.6) / 0.4;
        if (t < 0.6) over(p, 255 - 11 * u, 255 - 7 * u, 255 - 4 * u, b * c.a);
        else over(p, 244 - 33 * u, 248 - 25 * u, 251 - 18 * u, b * c.a);
      }
    }
  }

  /** 완전히 녹은 뒤 그려진 것이 남아 있는지 (검사용) */
  get empty() {
    const d = this.img.data;
    for (let i = 3; i < d.length; i += 4) if (d[i]) return false;
    return true;
  }
}
