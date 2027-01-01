/**
 * 카드 한 장의 적설 지형
 *
 * - target: 시간으로 계산한 적설량(depth)이 정하는 '있어야 할' 표면. 프레임 수나 눈송이 수와 무관하다.
 * - disp:   지금 보이는 표면. 눈송이가 닿은 자리(act)가 먼저 target 을 향해 자란다.
 * - seed:   맨 테두리에 처음 남은 알갱이. 곧 쌓일 눈의 일부이므로 사라지지 않고 눈더미에 이어진다.
 *
 * 규칙: 눈이 내리는 동안 disp 는 절대 낮아지지 않고, 녹는 동안에는 절대 높아지지 않는다.
 */
import { clamp, noise2, smooth } from './noise';

export interface SnowFieldOptions {
  width: number;
  radius: number;
  seed: number;
  scale: number;
  maxPeak?: number;
  /** 지형의 가로 크기 배율 (작은 아이콘은 < 1) */
  grain?: number;
  /** 둥근 물체의 꼭대기에만 얹기 (이 값보다 가파른 면에는 쌓이지 않음) */
  crown?: number;
  rough?: number;
}

export const PAD = 8;
const STEP = 0.5;

export class SnowField {
  readonly n: number;
  readonly S: number;
  readonly top: number;
  readonly bottom: number;
  readonly edge: Float32Array;
  readonly ny: Float32Array;
  readonly disp: Float32Array;
  readonly offset: Float32Array;
  /** 열별 (윗선, 아랫선, 덮임, 테두리) */
  readonly columns: Float32Array;
  private readonly target: Float32Array;
  private readonly next: Float32Array;
  private readonly act: Float32Array;
  private readonly seed: Float32Array;
  private readonly T: Float32Array;
  private readonly gap: Float32Array;
  private readonly bump: Float32Array;
  private readonly jag: Float32Array;
  private readonly sagN: Float32Array;
  private readonly lipN: Float32Array;
  private readonly tmp: Float32Array;
  private readonly smallScale: number;
  private readonly peak: number;
  private D = -1;
  private M = -1;
  private energy = 0;
  private melting = false;
  /** 적설량 0.5px 간격의 표면. 앞 단계보다 낮아지는 곳이 없도록 누적 최댓값으로 만든다 */
  private env: Float32Array[] | null = null;

  constructor(readonly o: SnowFieldOptions) {
    const { width: W, radius: R, seed, scale: S } = o;
    const k = o.grain ?? 1;
    this.S = S;
    this.peak = o.maxPeak ?? 21;
    this.top = Math.ceil(this.peak + 6);
    this.bottom = Math.ceil(R + 14);
    this.smallScale = Math.min(1, k + 0.2);
    const n = (this.n = Math.round((W + PAD * 2) * S));
    const mk = () => new Float32Array(n);
    this.edge = mk(); this.ny = mk(); this.disp = mk(); this.offset = mk();
    this.target = mk(); this.next = mk(); this.act = mk(); this.seed = mk(); this.T = mk(); this.gap = mk(); this.bump = mk();
    this.jag = mk(); this.sagN = mk(); this.lipN = mk(); this.tmp = mk();
    this.columns = new Float32Array(n * 4);
    const G = mk();
    let sumT = 0;
    let inside = 0;
    for (let i = 0; i < n; i++) {
      const x = this.x(i);
      const dx = Math.min(x, W - x);
      this.edge[i] = R;
      this.jag[i] = (noise2(x / 5.3, 1.5, seed + 6) - 0.5) * 1.5 + (noise2(x / 1.5, 6.5, seed + 7) - 0.5) * 0.7 * (o.rough ?? 1);
      this.sagN[i] = Math.pow(noise2(x / (15 * k), 8.5, seed + 8), 3) * 9.5;
      this.lipN[i] = (noise2(x / 3.4, 5.5, seed + 9) - 0.5) * 1.1;
      this.bump[i] = noise2(x / 4.2, 12.5, seed + 15) * 1.5 - 0.7;
      if (dx <= 0) continue;
      const ny = dx < R ? Math.sqrt(R * R - (R - dx) * (R - dx)) / R : 1;
      this.ny[i] = ny;
      this.edge[i] = R - ny * R;
      const xk = x / k;
      const xw = xk + (noise2(xk / 37, 3.1, seed) - 0.5) * 26;
      const terrain = 0.46 * noise2(xw / 71, 0.5, seed + 1) + 0.34 * noise2(xw / 27, 7.5, seed + 2) + 0.2 * noise2(xw / 11, 2.5, seed + 3);
      this.T[i] = 0.5 + 0.98 * smooth(0.2, 0.8, terrain);
      G[i] = 0.6 * noise2(xw / 31, 4.5, seed + 4) + 0.4 * noise2(xw / 12, 9.5, seed + 5);
      sumT += this.T[i];
      inside++;
    }
    // 카드마다 지형은 달라도 덮이는 비율과 평균 높이는 같도록 정규화 (2px ≈ 35%, 5px ≈ 75%, 8px+ ≈ 전체)
    inside = inside || 1;
    const sorted = G.filter((_, i) => this.ny[i] > 0).sort();
    for (let i = 0; i < n; i++) {
      if (this.ny[i] <= 0) continue;
      this.T[i] /= sumT / inside;
      let lo = 0;
      let hi = sorted.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid] < G[i]) lo = mid + 1;
        else hi = mid;
      }
      this.gap[i] = 0.1 + 7.2 * Math.pow(lo / inside, 1.6);
    }
  }

  /** 열 번호 → 카드 왼쪽 기준 x(px) */
  x(i: number) { return (i + 0.5) / this.S - PAD; }
  col(x: number) { return clamp(Math.round((x + PAD) * this.S - 0.5), 0, this.n - 1); }

  private raw(i: number, D: number, melt: number): number {
    const ny = this.ny[i];
    if (ny <= 0 || D <= 0.05) return 0;
    const m = clamp((D - (this.gap[i] * (1 + 0.8 * melt) + (1 - ny) * 7)) / (1.1 + D * 0.3));
    if (m <= 0) return 0;
    const crown = this.o.crown;
    let h = D * 1.06 * this.T[i] * Math.sqrt(m * (2 - m)) * (crown ? smooth(crown, crown + 0.09, ny) : smooth(0.28, 0.97, ny));
    // 얇을 때는 작은 알갱이가 뭉친 듯 울퉁불퉁하고, 두꺼워질수록 새 눈에 덮여 부드러워진다
    h *= 1 + this.bump[i] * (1 - smooth(3, 9, D)) * (crown ? 0.3 : 0.85);
    const p = this.peak;
    const knee = p * 0.78;
    return h > knee ? knee + (p - knee) * (1 - Math.exp(-(h - knee) / (p - knee))) : h;
  }

  private shape(D: number, melt: number, out: Float32Array) {
    for (let i = 0; i < this.n; i++) out[i] = this.raw(i, D, melt);
    const r = Math.max(1, (0.35 + D * 0.13) * this.S * this.smallScale);
    boxBlur(out, this.tmp, r);
    boxBlur(this.tmp, out, r);
  }

  private table() {
    if (this.env) return this.env;
    const env = [new Float32Array(this.n)];
    for (let k = 1; k <= 38; k++) {
      const a = new Float32Array(this.n);
      this.shape(k * STEP, 0, a);
      const prev = env[k - 1];
      for (let i = 0; i < this.n; i++) if (a[i] < prev[i]) a[i] = prev[i];
      env.push(a);
    }
    return (this.env = env);
  }
  private grown(i: number, D: number) {
    const env = this.table();
    const u = clamp(D / STEP, 0, env.length - 1.001);
    const k = Math.floor(u);
    return env[k][i] + (env[k + 1][i] - env[k][i]) * (u - k);
  }

  private setTarget(D: number, melt: number, fresh = false) {
    if (!fresh && Math.abs(D - this.D) < 0.004 && Math.abs(melt - this.M) < 0.002) return;
    const rising = D >= this.D && melt <= this.M;
    this.melting = !fresh && !rising;
    this.D = D;
    this.M = melt;
    const now = this.next;
    if (melt > 0.001) this.shape(D, melt, now);
    else for (let i = 0; i < this.n; i++) now[i] = this.grown(i, D);
    const t = this.target;
    if (fresh) t.set(now);
    else if (rising) { for (let i = 0; i < this.n; i++) if (now[i] > t[i]) t[i] = now[i]; }
    else {
      for (let i = 0; i < this.n; i++) if (now[i] < t[i]) t[i] = now[i];
      this.seed.fill(0);
    }
    this.energy = 1;
  }

  /** 애니메이션 없이 목표 상태로 맞춘다 (첫 진입 · 구간 이동) */
  snap(D: number, melt: number) {
    this.setTarget(D, melt, true);
    this.disp.set(this.target);
    this.act.fill(0);
    this.seed.fill(0);
    this.energy = 1;
  }

  /** x 위치에 앞으로 얼마나 더 쌓여야 하는지 — 눈송이가 내려앉을 자리를 고를 때 쓴다 */
  deficit(x: number, futureD: number) {
    const i = this.col(x);
    return Math.max(0, this.grown(i, futureD) - this.disp[i]);
  }

  /**
   * 눈송이 하나가 x 에 내려앉음. 이미 쌓인 눈의 모양은 건드리지 않고 그 자리가 먼저 자라게만 한다.
   * @param futureD 곧 도달할 적설량 — 맨 테두리에는 그때 있어야 할 높이 안에서만 알갱이를 남긴다
   */
  deposit(x: number, size: number, strength = 1, futureD = this.D) {
    const S = this.S;
    const c = this.col(x);
    const w = (3 + size * 1.7) * S;
    for (let i = Math.max(0, Math.floor(c - w * 2)), e = Math.min(this.n, c + w * 2); i < e; i++) {
      const u = (i - c) / w;
      this.act[i] = Math.min(9, this.act[i] + strength * Math.exp(-u * u * 1.6));
    }
    if (futureD <= this.D + 0.02 || this.melting) return;
    const r = Math.max(1, size * 0.62 * S);
    for (let i = Math.max(0, Math.ceil(c - r)), e = Math.min(this.n, c + r); i < e; i++) {
      const u = (i - c) / r;
      if (this.ny[i] < 0.45) continue;
      const g = Math.min(2.4, size * 0.52 * Math.sqrt(Math.max(0, 1 - u * u)), this.grown(i, futureD));
      if (g > this.seed[i]) this.seed[i] = g;
    }
    this.energy = 1;
  }

  /** 표면 높이 y (카드 위쪽 기준, 위가 음수) */
  surface(x: number) {
    const i = this.col(x);
    return this.edge[i] - this.disp[i] - this.offset[i];
  }

  /** 반환값이 true 면 모양이 달라졌다 */
  step(dt: number, D: number, melt: number, base: number): boolean {
    this.setTarget(D, melt);
    if (this.energy <= 0) return false;
    let e = 0;
    const da = Math.exp(-dt / 0.55);
    const down = Math.min(1, dt * 5);
    const quick = Math.min(1, dt * 14);
    for (let i = 0; i < this.n; i++) {
      const h = this.disp[i];
      const d = this.target[i] - h;
      if (this.melting) {
        if (d < 0) { this.disp[i] += d * down; e = Math.max(e, -d); }
      } else {
        const s = this.seed[i] - h;
        const up = Math.max(d > 0 ? d * Math.min(1, (base + this.act[i] * 1.5) * dt) : 0, s > 0 ? s * quick : 0);
        if (up > 0) { this.disp[i] += up; e = Math.max(e, d, s); }
      }
      this.act[i] *= da;
    }
    this.energy = e > 0.01 ? 1 : 0;
    return true;
  }

  touch() { this.energy = 1; }

  /** 렌더러에 넘길 열 데이터 계산 */
  fill(D = this.D, melt = this.M): Float32Array {
    const heavy = smooth(6, 17, D) * (1 - 0.85 * melt);
    const c = this.columns;
    for (let i = 0; i < this.n; i++) {
      const ny = this.ny[i];
      const base = ny > 0 ? Math.max(0, this.disp[i] + this.offset[i]) : 0;
      const h = base;
      const extra = Math.max(0, this.sagN[i] * heavy * (0.35 + 0.65 * ny));
      c[i * 4] = this.edge[i] - h - this.jag[i] * clamp(h / 2.6);
      c[i * 4 + 1] = this.edge[i] + (0.7 + base * 0.07 + extra + (1 - ny) * 1.6 * heavy + this.lipN[i] * clamp(base / 5)) * clamp(h / 1.6);
      c[i * 4 + 2] = smooth(0.15, 0.75, h);
      c[i * 4 + 3] = this.edge[i];
    }
    return c;
  }

  /** 마지막 fill() 의 아랫선 */
  fillBottom(): Float32Array {
    for (let i = 0; i < this.n; i++) this.tmp[i] = this.columns[i * 4 + 1];
    return this.tmp;
  }

  stats() {
    let covered = 0;
    let sum = 0;
    for (let i = 0; i < this.n; i++) if (this.disp[i] > 0.45) { covered++; sum += this.disp[i]; }
    return { coverage: covered / (this.o.width * this.S), meanHeight: covered ? sum / covered : 0 };
  }
}

/** 반지름이 소수여도 되는 상자 흐림 (정수로 끊으면 적설량이 변할 때 모양이 툭툭 바뀐다) */
function boxBlur(a: Float32Array, out: Float32Array, rf: number) {
  const n = a.length;
  const r = Math.floor(rf);
  const f = rf - r;
  const k = 1 / (2 * rf + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += a[clamp(i, 0, n - 1)];
  for (let i = 0; i < n; i++) {
    out[i] = (sum + f * (a[Math.max(0, i - r - 1)] + a[Math.min(n - 1, i + r + 1)])) * k;
    sum += a[Math.min(n - 1, i + r + 1)] - a[Math.max(0, i - r)];
  }
}
