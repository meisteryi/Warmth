/**
 * 카드 상단 적설 렌더러 (Canvas 2D, 픽셀 단위 음영)
 *
 * 카드마다 고정된 '지형'(terrain·gap·sag)이 있고 depth(px)만 바뀐다.
 * 같은 지형 위에 눈이 차오르므로 단계가 바뀌어도 모양이 교체되지 않고, 녹을 때는 얇은 곳부터 테두리가 드러난다.
 */
import { clamp, hash2, noise2, snowRamp } from './noise';
import { PAD, SnowField } from './snowField';

export type SnowTexture = 'natural' | 'craft';

export interface SnowCapOptions {
  width: number;
  radius: number;
  /** 평균 적설 높이(px) */
  depth: number;
  /** 0 = 쌓이는 중, 1 = 많이 녹음 (빈틈이 넓어지고 처진 눈이 먼저 사라진다) */
  melt?: number;
  seed: number;
  texture?: SnowTexture;
  scale?: number;
  /** 가장 높은 눈더미의 상한(px) — 위 카드와의 간격보다 작아야 한다 */
  maxPeak?: number;
  /** 지형의 가로 크기 배율 (작은 아이콘은 < 1) */
  grain?: number;
  /** 둥근 물체의 꼭대기에만 얹기 (0~1, 이 값보다 가파른 면에는 쌓이지 않음) */
  crown?: number;
}

export interface SnowCapResult {
  canvas: HTMLCanvasElement;
  /** 카드 왼쪽 위 모서리 기준 캔버스 위치(px) */
  left: number;
  top: number;
  cssWidth: number;
  cssHeight: number;
  /** 상단 중 눈이 덮은 비율 (0~1) */
  coverage: number;
  /** 덮인 구간의 평균 높이(px) */
  meanHeight: number;
}

export function renderSnowCap(o: SnowCapOptions): SnowCapResult | null {
  const { width: W, radius: R, depth: D, seed } = o;
  if (D <= 0.05) return null;
  const S = o.scale ?? 3;
  const melt = clamp(o.melt ?? 0);
  const craft = o.texture === 'craft';
  const field = new SnowField({ width: W, radius: R, seed, scale: S, maxPeak: o.maxPeak, grain: o.grain, crown: o.crown, rough: craft ? 0.35 : 1 });
  field.snap(D, melt);
  const cols = field.fill();
  const TOP = field.top;
  const cw = field.n;
  const ch = Math.round((TOP + field.bottom) * S);
  const edge = field.edge;
  const H = field.disp;
  const yT = new Float32Array(cw);
  const yB = new Float32Array(cw);
  const cov = new Float32Array(cw);
  for (let i = 0; i < cw; i++) {
    yT[i] = cols[i * 4];
    yB[i] = cols[i * 4 + 1];
    cov[i] = cols[i * 4 + 2];
  }

  // ── 2. 부피(z) ──
  const Z = new Float32Array(cw * ch);
  const A = new Float32Array(cw * ch);
  const cx = (i: number) => (i < 0 ? 0 : i >= cw ? cw - 1 : i);
  for (let i = 0; i < cw; i++) {
    if (cov[i] <= 0) continue;
    const st = ((yT[cx(i + 3)] - yT[cx(i - 3)]) * S) / 6;
    const sb = ((yB[cx(i + 3)] - yB[cx(i - 3)]) * S) / 6;
    const ct = 1 / Math.sqrt(1 + st * st);
    const cb = 1 / Math.sqrt(1 + sb * sb);
    const th = Math.max(0.4, yB[i] - yT[i]);
    const Rt = clamp(th * 0.85, 0.6, 12);
    const Rb = clamp(th * 0.38, 0.4, 3.6);
    const vol = Math.min(th * 0.62, 8);
    const x = (i + 0.5) / S;
    const j0 = Math.max(0, Math.floor((yT[i] + TOP) * S) - 2);
    const j1 = Math.min(ch - 1, Math.ceil((yB[i] + TOP) * S) + 2);
    for (let j = j0; j <= j1; j++) {
      const y = (j + 0.5) / S - TOP;
      const dt = (y - yT[i]) * ct;
      const db = (yB[i] - y) * cb;
      const a = clamp(dt * S + 0.5) * clamp(db * S + 0.5) * cov[i];
      if (a <= 0) continue;
      const q = 1 - clamp(dt / Rt);
      const p = 1 - clamp(db / Rb);
      let z = vol * Math.sqrt(Math.max(0, 1 - q * q)) * (0.45 + 0.55 * Math.sqrt(Math.max(0, 1 - p * p)));
      const amp = clamp(th / 8, 0.12, 1);
      z += (noise2(x / 9, y / 6.5, seed + 11) - 0.5) * (craft ? 3 : 3.4) * amp;
      z += (noise2(x / 3.4, y / 2.8, seed + 12) - 0.5) * (craft ? 0.6 : 0.95) * amp;
      if (!craft) z += (noise2(x / 1.25, y / 1.15, seed + 13) - 0.5) * 0.24;
      else z += (noise2(x / 3.2 + y / 1.1, y / 0.55 - x / 4, seed + 14) - 0.5) * 0.2;
      Z[j * cw + i] = z;
      A[j * cw + i] = a;
    }
  }

  // ── 3. 음영 ──
  const body = document.createElement('canvas');
  body.width = cw;
  body.height = ch;
  const bctx = body.getContext('2d')!;
  const img = bctx.createImageData(cw, ch);
  const px = img.data;
  const L = [-0.34, -0.74, 0.58];
  for (let j = 1; j < ch - 1; j++) {
    for (let i = 1; i < cw - 1; i++) {
      const n = j * cw + i;
      const a = A[n];
      if (a <= 0) continue;
      const zc = Z[n];
      const l = A[n - 1] > 0 ? Z[n - 1] : zc * 0.9;
      const r = A[n + 1] > 0 ? Z[n + 1] : zc * 0.9;
      const u = A[n - cw] > 0 ? Z[n - cw] : zc * 0.7;
      const d = A[n + cw] > 0 ? Z[n + cw] : zc * 0.7;
      let nx = ((l - r) * S) / 2;
      let ny = ((u - d) * S) / 2;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1.1);
      nx *= inv;
      ny *= inv;
      const nz = 1.05 * inv;
      const lam = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
      const sky = 0.5 - 0.5 * ny;
      const y = (j + 0.5) / S - TOP;
      const v = clamp((y - yT[i]) / Math.max(1, yB[i] - yT[i]));
      let t = 0.25 + 0.6 * lam + 0.34 * sky - 0.2 * v * v;
      const h1 = hash2(i, j, seed + 21);
      const h2 = hash2(i >> 1, j >> 1, seed + 22);
      if (!craft) {
        t += (h1 - 0.5) * 0.06 + (h2 - 0.5) * 0.06;
        if (h2 > 0.988) t += 0.3;
        else if (h2 < 0.014) t -= 0.13;
      } else {
        t += (h2 - 0.5) * 0.035 + 0.03;
      }
      const c = snowRamp(t);
      // 카드 종이에서 올라오는 따뜻한 반사광
      const w = v * v * (craft ? 0.2 : 0.12);
      const p = n * 4;
      px[p] = c[0] + (252 - c[0]) * w;
      px[p + 1] = c[1] + (244 - c[1]) * w;
      px[p + 2] = c[2] + (232 - c[2]) * w;
      px[p + 3] = a * 255;
    }
  }
  bctx.putImageData(img, 0, 0);

  // ── 4. 합성: 접촉 그림자 → 실루엣 음영 → 눈 → 알갱이 ──
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const ctx = out.getContext('2d')!;
  const weight = clamp(D / 9, 0.35, 1);
  ctx.save();
  // 카드 면에만 떨어지는 접촉 그림자
  ctx.beginPath();
  ctx.roundRect(PAD * S, TOP * S, W * S, 400 * S, R * S);
  ctx.clip();
  shadow(ctx, body, `rgba(96,120,142,${0.34 * weight})`, 2.6 * S * weight, 1.5 * S * weight);
  shadow(ctx, body, `rgba(96,120,142,${0.24 * weight})`, 0.8 * S, 0.5 * S);
  ctx.restore();
  shadow(ctx, body, 'rgba(118,143,164,0.42)', 1.5 * S, 0);
  ctx.drawImage(body, 0, 0);
  drawCrumbs(ctx, { W, D, S, TOP, seed, H, edge, yB, melt, craft });
  return { canvas: out, left: -PAD, top: -TOP, cssWidth: cw / S, cssHeight: ch / S, ...field.stats() };
}

function shadow(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, color: string, blur: number, dy: number) {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  // 원본은 화면 밖에 두고 그림자만 남긴다
  ctx.shadowOffsetX = src.width * 2;
  ctx.shadowOffsetY = dy;
  ctx.drawImage(src, -src.width * 2, 0);
  ctx.restore();
}

/** 테두리 위에 흩어진 작은 눈 알갱이 */
export function drawCrumbs(
  ctx: CanvasRenderingContext2D,
  p: { W: number; D: number; S: number; TOP: number; seed: number; H: Float32Array; edge: Float32Array; yB: Float32Array; melt: number; craft: boolean }
) {
  const n = Math.round(p.W / 11);
  for (let c = 0; c < n; c++) {
    const r1 = hash2(c, 1, p.seed + 31);
    const r2 = hash2(c, 2, p.seed + 31);
    const r3 = hash2(c, 3, p.seed + 31);
    if (r3 * 5 > p.D) continue;
    // 고르게 늘어서지 않도록 몇 군데에 모여 있게 한다
    const x = 5 + r1 * (p.W - 10);
    if (noise2(x / 24, 11.5, p.seed + 33) < 0.52) continue;
    const i = Math.round((x + PAD) * p.S);
    const h = p.H[i];
    const size = (0.25 + r2 * r2 * 0.8) * (p.craft ? 1.15 : 1);
    let y: number;
    if (h < 0.5) y = p.edge[i] - size * 0.55;
    else if (p.D > 7 && r2 > 0.45 && p.melt < 0.5) y = p.yB[i] + 0.3 + r3 * r3 * 4;
    else continue;
    const X = (x + PAD) * p.S;
    const Y = (y + p.TOP) * p.S;
    const R = size * p.S;
    ctx.fillStyle = 'rgba(104,128,150,0.2)';
    ctx.beginPath();
    ctx.ellipse(X + R * 0.2, Y + R * 0.45, R * 1.15, R * 0.95, 0, 0, 7);
    ctx.fill();
    const g = ctx.createRadialGradient(X - R * 0.3, Y - R * 0.4, 0, X, Y, R);
    g.addColorStop(0, '#fff');
    g.addColorStop(0.6, '#F4F8FB');
    g.addColorStop(1, '#D3DFE9');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(X, Y, R, R * 0.86, r1 * 3, 0, 7);
    ctx.fill();
  }
}
