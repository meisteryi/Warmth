/**
 * 미니 눈사람 렌더러 — 작은 SDF 레이마처로 입체 오브제를 한 번 그려 캐싱한다. (이미지 에셋·이모지 미사용)
 * 모든 부품이 한 좌표계 안에 있어서 녹을 때(melt) 얼굴이나 목도리만 공중에 남지 않는다.
 */
import { clamp, hash2, noise3, smooth, snowRamp, type RGB } from './noise';

export interface SnowFigure {
  kind: 'snowman' | 'ball';
  /** 그룹 안에서의 가로 위치 (px) */
  x: number;
  /** 전체 높이 (px) */
  height: number;
  scarf?: 'burgundy' | 'khaki';
  /** 고개 기울기 (rad, +면 화면 오른쪽) */
  tilt?: number;
  /** 바라보는 방향 (rad, +면 화면 오른쪽) */
  turn?: number;
  melt?: number;
  /** 몸 전체 기울기 (rad, +면 화면 오른쪽) */
  lean?: number;
  /** 붙어 선 두 사람은 바깥쪽 팔만 그린다 */
  arms?: 'both' | 'left' | 'right';
  seed?: number;
}
export interface FigureScene {
  width: number;
  height: number;
  figures: SnowFigure[];
  /** 버건디 하트 중심 (px, 바닥 기준 위로) */
  heart?: { x: number; y: number; size: number };
  scale?: number;
  mound?: boolean;
  /** 바닥 접촉 그림자 (맨 종이 위에 설 때) */
  floor?: boolean;
}

type V = [number, number, number];
const SCARF: Record<string, RGB> = { burgundy: [122, 28, 42], khaki: [122, 118, 78] };
const MAT = { SNOW: 0, SCARF: 1, COAL: 2, CARROT: 3, TWIG: 4, HEART: 5 };

const len = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);
const smin = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k);
  return b + (a - b) * h - k * h * (1 - h);
};
function capsule(px: number, py: number, pz: number, a: V, b: V, r0: number, r1: number) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const x = px - a[0], y = py - a[1], z = pz - a[2];
  const h = clamp((x * bx + y * by + z * bz) / (bx * bx + by * by + bz * bz));
  return len(x - bx * h, y - by * h, z - bz * h) - (r0 + (r1 - r0) * h);
}

/** 한 사람 단위 좌표: 바닥 y=0, 키 ≈ 1.92 */
const UNIT = 1.92;
/** 발밑 여백(px): 캔버스 바닥에서 이만큼 위가 지면 */
export const GROUND = 5;
let hitMat = 0;
let hitAux = 0;

function manSdf(f: SnowFigure, x: number, y: number, z: number): number {
  const sd = f.seed ?? 1;
  const m = clamp(f.melt ?? 0);
  if (f.kind === 'ball') {
    const d = len(x, (y - 0.82) * 1.08, z) - 0.92;
    hitMat = MAT.SNOW;
    return d * 0.9 + (noise3(x * 2.4, y * 2.4, z * 2.4, sd) - 0.5) * 0.12;
  }
  // 녹을수록 납작해지고 머리가 몸통에 묻힌다
  const sq = 1 - 0.3 * m;
  const bw = 0.68 * (1 + 0.1 * m);
  const bodyY = 0.58 * sq;
  let d = len(x * 0.98, (y - bodyY) / (0.93 * sq), z) - bw;
  d *= 0.82;
  const headY = bodyY + 0.84 * (1 - 0.42 * m);
  const hr = 0.5 * (1 - 0.24 * m);
  const tilt = f.tilt ?? 0;
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const neck = headY - hr * 0.8;
  const tx = x, ty = y - neck;
  let hx = tx * ct - ty * st;
  const hy = tx * st + ty * ct - (headY - neck);
  const tn = f.turn ?? 0;
  const c2 = Math.cos(tn), s2 = Math.sin(tn);
  const hz = hx * s2 + z * c2;
  hx = hx * c2 - z * s2;
  const head = (len(hx * 0.97, hy * 1.03, hz) - hr) * 0.95;
  d = smin(d, head, 0.05 + 0.07 * m);
  d += (noise3(x * 2.6, y * 2.6, z * 2.6, sd) - 0.5) * 0.075;
  hitMat = MAT.SNOW;
  // 홍조
  const zc = hr * 0.8;
  hitAux = Math.max(
    smooth(0.17, 0.03, len(hx - 0.3, hy + 0.13, (hz - zc) * 0.5)),
    smooth(0.17, 0.03, len(hx + 0.3, hy + 0.13, (hz - zc) * 0.5))
  ) * (1 - m);

  const feat = 1 - smooth(0.82, 1, m);
  if (feat > 0) {
    // 목도리
    const sy = neck + 0.05 - y - (Math.abs(x) * 0.02);
    const ringR = 0.4 + 0.13 * m;
    const q = Math.sqrt(x * x + z * z) - ringR;
    let sc = Math.sqrt(q * q * 0.8 + sy * sy * 1.25) - 0.145 * feat;
    const ang = Math.atan2(x, z);
    const knit = Math.sin(ang * 26 + Math.sin(sy * 34) * 1.4) * 0.012;
    // 앞으로 늘어진 끝자락
    const L0 = neck - 0.02;
    const tail = capsule(x, y, z * 0.9, [-0.2, L0, 0.5 + 0.12 * m], [-0.3, L0 - 0.46 * sq, 0.66 + 0.1 * m], 0.1 * feat, 0.125 * feat);
    sc = smin(sc, Math.max(tail, L0 - 0.5 * sq - y), 0.05) + knit + Math.sin(y * 62) * 0.006;
    if (sc * 0.85 < d) {
      d = sc * 0.85;
      hitMat = MAT.SCARF;
      hitAux = 0.5 + knit * 30 + Math.sin(y * 62) * 0.2;
    }
    // 눈
    const er = 0.074 * feat;
    const ez = Math.sqrt(Math.max(0, hr * hr - 0.18 * 0.18 - 0.0064)) - 0.005;
    const e = Math.min(len(hx - 0.18, hy - 0.06, hz - ez), len(hx + 0.18, hy - 0.06, hz - ez)) - er;
    if (e < d) { d = e; hitMat = MAT.COAL; }
    // 당근 코
    const nose = capsule(hx, hy, hz, [0, -0.05, hr - 0.06], [0.07, -0.12, hr + 0.27], 0.082 * feat, 0.022);
    if (nose * 0.9 < d) { d = nose * 0.9; hitMat = MAT.CARROT; }
    // 단추
    const bz = bw * 0.985;
    const b = Math.min(len(x - 0.1, y - bodyY - 0.03, z - bz + 0.01), len(x - 0.09, y - bodyY + 0.24 * sq, z - bz + 0.06)) - 0.05 * feat;
    if (b < d) { d = b; hitMat = MAT.COAL; }
    {
      const ay = bodyY + 0.2 * sq;
      const drop = 0.35 * m;
      const arm = (s: number) =>
        Math.min(
          capsule(x, y, z, [s * 0.5, ay, 0.12], [s * 1.02, ay + 0.3 - drop, 0.22], 0.035, 0.026),
          capsule(x, y, z, [s * 0.86, ay + 0.2 - drop * 0.7, 0.19], [s * 0.92, ay + 0.42 - drop, 0.22], 0.025, 0.018)
        );
      const ar = (f.arms === 'left' ? arm(-1) : f.arms === 'right' ? arm(1) : Math.min(arm(1), arm(-1))) + (1 - feat) * 0.05;
      if (ar < d) { d = ar; hitMat = MAT.TWIG; }
    }
  }
  return d;
}

export function renderFigures(scene: FigureScene): HTMLCanvasElement {
  const S = scene.scale ?? 3;
  const AA = S >= 5 ? 1 : 2;
  const w = Math.round(scene.width * S), h = Math.round(scene.height * S);
  const cw = w * AA, ch = h * AA;
  const cv = document.createElement('canvas');
  cv.width = cw;
  cv.height = ch;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(cw, ch);
  const px = img.data;
  const pitch = 0.16;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const ground = GROUND; // 아래쪽 여백(px)

  const map = (X: number, Y: number, Z: number): number => {
    let best = 1e9, bm = 0, ba = 0;
    for (const f of scene.figures) {
      const u = f.height / UNIT;
      let lx = (X - f.x) / u;
      const ly = Y / u;
      if (f.lean) {
        lx -= ly * Math.tan(f.lean);
      }
      // 경계 구 밖이면 정밀 계산을 건너뛴다
      const far = len(lx, ly - 0.9, Z / u) - 1.35;
      if (far > 0.35) {
        best = Math.min(best, (far + 0.05) * u);
        continue;
      }
      hitAux = 0;
      const d = manSdf(f, lx, ly, Z / u) * u * (f.lean ? 0.95 : 1);
      if (d < best) { best = d; bm = hitMat; ba = hitAux; }
      if (scene.mound !== false) {
        const g = (len(lx * 0.95, (ly + 0.02) * 4.2, Z / u) - 0.74 - (noise3(lx * 3.1, 0, Z / u * 3.1, 77) - 0.5) * 0.3) * 0.22 * u;
        const nd = bm === MAT.SNOW ? smin(best, g, 0.14 * u) : Math.min(best, g);
        if (g < best) { bm = MAT.SNOW; ba = 0; }
        best = nd;
      }
    }
    if (scene.heart) {
      const H = scene.heart;
      const q = H.size / 2;
      const hx = Math.abs(X - H.x) / q, hy = (Y - H.y) / q, hz = (Z - 9) / q;
      const d = capsule(hx, hy, hz * 1.25, [0, -0.62, 0], [0.42, 0.32, 0], 0.16, 0.52) * q * 0.8;
      if (d < best) { best = d; bm = MAT.HEART; ba = 0; }
    }
    hitMat = bm;
    hitAux = ba;
    return best;
  };

  const L: V = [-0.42, 0.72, 0.55];
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      const X = (i + 0.5) / (S * AA);
      const V0 = scene.height - (j + 0.5) / (S * AA) - ground;
      // 살짝 위에서 내려다보는 직교 카메라
      let t = 14, hit = false;
      const oy = V0 * cp + 40 * sp, oz = -V0 * sp + 40 * cp;
      const minStep = 0.02;
      for (let n = 0; n < 64; n++) {
        const d = map(X, oy - sp * t, oz - cp * t);
        if (d < 0.035) { hit = true; break; }
        t += Math.max(d * 0.92, minStep);
        if (t > 62) break;
      }
      if (!hit) continue;
      const mat = hitMat, aux = hitAux;
      const Y = oy - sp * t, Z = oz - cp * t;
      const e = 0.16;
      let nx = map(X + e, Y, Z) - map(X - e, Y, Z);
      let ny = map(X, Y + e, Z) - map(X, Y - e, Z);
      let nz = map(X, Y, Z + e) - map(X, Y, Z - e);
      if (mat === MAT.SNOW) {
        nx += (noise3(X / 1.1, Y / 1.1, Z / 1.1, 5) - 0.5) * 0.13;
        ny += (noise3(X / 1.1, Y / 1.1, Z / 1.1, 6) - 0.5) * 0.13;
      }
      const inv = 1 / (len(nx, ny, nz) || 1);
      nx *= inv; ny *= inv; nz *= inv;
      const lam = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
      let sh = 1;
      for (let s = 0.8; s < 14; ) {
        const d = map(X + L[0] * s, Y + L[1] * s, Z + L[2] * s);
        sh = Math.min(sh, (5 * d) / s);
        if (sh < 0.02) break;
        s += Math.max(0.6, d);
      }
      sh = clamp(sh);
      const ao = clamp(0.35 + 0.65 * (map(X + nx * 2, Y + ny * 2, Z + nz * 2) / 2));
      const sky = 0.5 + 0.5 * ny;
      let c: RGB;
      if (mat === MAT.SNOW) {
        const g = hash2(i >> 1, j >> 1, 9) - 0.5;
        const v = 0.17 + 0.52 * lam * (0.35 + 0.65 * sh) + 0.26 * sky * ao + 0.12 * ao + g * 0.05;
        const s = snowRamp(v);
        const b = aux * 0.42;
        c = [s[0] + (240 - s[0]) * b, s[1] + (158 - s[1]) * b, s[2] + (152 - s[2]) * b];
      } else {
        const light = 0.34 + 0.3 * sky * ao + 0.72 * lam * (0.3 + 0.7 * sh);
        let base: RGB;
        if (mat === MAT.SCARF) {
          let who = scene.figures[0];
          for (const f of scene.figures) if (Math.abs(f.x - X) < Math.abs(who.x - X)) who = f;
          const q = SCARF[who.scarf ?? 'burgundy'];
          const kn = 0.78 + 0.4 * clamp(aux);
          base = [q[0] * kn, q[1] * kn, q[2] * kn];
        } else if (mat === MAT.COAL) base = [46, 40, 42];
        else if (mat === MAT.CARROT) base = [226, 122, 52];
        else if (mat === MAT.HEART) base = [132, 28, 44];
        else base = [104, 78, 58];
        c = [base[0] * light, base[1] * light, base[2] * light];
        if (mat === MAT.COAL || mat === MAT.HEART) {
          const hl = Math.pow(Math.max(0, nx * -0.24 + ny * 0.5 + nz * 0.83), mat === MAT.COAL ? 30 : 14) * (mat === MAT.COAL ? 150 : 46);
          c = [c[0] + hl, c[1] + hl, c[2] + hl];
        }
      }
      const p = (j * cw + i) * 4;
      px[p] = c[0]; px[p + 1] = c[1]; px[p + 2] = c[2]; px[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const sc = small.getContext('2d')!;
  sc.imageSmoothingQuality = 'high';
  sc.drawImage(cv, 0, 0, w, h);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const o = out.getContext('2d')!;
  // 밝은 종이 배경에서도 윤곽이 읽히도록 아주 옅은 푸른 음영
  if (scene.floor) {
    for (const f of scene.figures) {
      const gy = (scene.height - ground + 0.6) * S;
      const rx = f.height * 0.46 * S;
      o.save();
      o.translate(f.x * S + rx * 0.08, gy);
      o.scale(1, 0.17);
      const g = o.createRadialGradient(0, 0, rx * 0.3, 0, 0, rx);
      g.addColorStop(0, 'rgba(92,96,108,0.4)');
      g.addColorStop(1, 'rgba(92,96,108,0)');
      o.fillStyle = g;
      o.fillRect(-rx, -rx, rx * 2, rx * 2);
      o.restore();
    }
  }
  o.shadowColor = 'rgba(104,130,152,0.42)';
  o.shadowBlur = 1.3 * S;
  o.drawImage(small, 0, 0);
  o.shadowColor = 'transparent';
  o.drawImage(small, 0, 0);
  return out;
}
