/**
 * 강설 입자
 *
 * 모든 눈송이의 위치는 시계 τ 의 닫힌 식이다. 카드에 내려앉는 눈송이는 '언제 어디에 닿을지'를 먼저 정하고
 * 거꾸로 궤적을 계산하므로, 닿는 자리와 눈이 자라는 자리가 정확히 일치한다.
 */
import { clamp, smooth } from '../render/noise';
import { getSprites, SPRITE_FIT } from './sprites';

export interface SnowTuning { density: number; size: number; speed: number; sway: number; opacity: number }
export const DEFAULT_TUNING: SnowTuning = { density: 1, size: 1, speed: 1, sway: 1, opacity: 1 };

export type SnowLevel = 'light' | 'normal' | 'heavy';
export const LEVELS: Record<SnowLevel, SnowTuning & { count: number }> = {
  light: { count: 22, density: 1, size: 0.9, speed: 0.92, sway: 0.9, opacity: 0.95 },
  normal: { count: 40, density: 1, size: 1.05, speed: 1, sway: 1, opacity: 1 },
  heavy: { count: 66, density: 1, size: 1.38, speed: 0.95, sway: 1.2, opacity: 1 },
};

/** 눈이 내려앉을 수 있는 곳 (카드 윗면 · 인장) */
export interface Landing {
  /** 화면 기준 왼쪽 x, 테두리 y=0 의 화면 y */
  left(): number;
  top(): number;
  width: number;
  surface(x: number): number;
  land(x: number, size: number, powder: boolean): void;
  /** 카드 본문 영역 (글씨 위에서는 눈을 옅게) */
  bottom(): number;
}

interface Flake {
  layer: 0 | 1 | 2;
  size: number;
  alpha: number;
  v: number;
  k: number;
  a1: number; w1: number; p1: number;
  a2: number; w2: number; p2: number;
  rot: number; wr: number;
  img: HTMLCanvasElement;
  /** 자유 낙하: 시작 시각과 시작 x / 착지: 도착 시각과 도착 x */
  t: number;
  x: number;
  to: Landing | null;
  tx: number;
  born: number;
  powder: boolean;
}

/** 바람: 주기가 서로 어긋난 느린 사인의 합과 그 적분 (갑작스러운 방향 변화 없음) */
const WIND = [[5.2, 0.071, 0.4], [3.6, 0.173, 2.1], [2.1, 0.41, 4.0]] as const;
const windX = (t: number) => WIND.reduce((s, [a, w, p]) => s - (a / w) * Math.cos(w * t + p), 0) + 1.6 * t;
export const windNow = (t: number) => WIND.reduce((s, [a, w, p]) => s + a * Math.sin(w * t + p), 1.6);

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Snowfall {
  tau = Math.random() * 400;
  tuning: SnowTuning = { ...DEFAULT_TUNING };
  level: SnowLevel = 'normal';
  /** 0 = 그침, 1 = 내리는 중 (서서히 바뀐다) */
  on = 1;
  w = 1;
  h = 1;
  landings: Landing[] = [];
  /** 카드에 내려앉을 x 고르기 (장면이 지정) */
  pick: ((l: Landing, eta: number) => number) | null = null;
  private free: Flake[] = [];
  private fall: Flake[] = [];
  private acc = 0;
  private powderAcc = 0;

  private make(layer: 0 | 1 | 2): Flake {
    const s = getSprites();
    const depth = layer === 0 ? rnd(0.35, 0.6) : layer === 1 ? rnd(0.7, 1.05) : rnd(1.15, 1.5);
    const size = layer === 0 ? rnd(1.7, 2.9) : layer === 1 ? rnd(3.2, 5.2) : rnd(5.4, 7.8);
    const set = layer === 0 ? s.far : layer === 1 ? s.mid : s.near;
    return {
      layer, size,
      alpha: layer === 0 ? rnd(0.6, 0.85) : layer === 1 ? rnd(0.8, 1) : rnd(0.8, 0.95),
      v: 62 * depth * rnd(0.82, 1.2),
      k: depth,
      a1: rnd(7, 19) * depth, w1: rnd(0.45, 0.95), p1: rnd(0, 6.28),
      a2: rnd(2, 6) * depth, w2: rnd(1.3, 2.4), p2: rnd(0, 6.28),
      rot: rnd(0, 6.28), wr: rnd(-0.7, 0.7),
      img: set[Math.floor(Math.random() * set.length)],
      t: 0, x: 0, to: null, tx: 0, born: this.tau, powder: false,
    };
  }

  private sway(f: Flake, t: number) {
    const s = this.tuning.sway * LEVELS[this.level].sway;
    return windX(t) * f.k * (0.55 + 0.45 * s) + s * (f.a1 * Math.sin(f.w1 * t + f.p1) + f.a2 * Math.sin(f.w2 * t + f.p2));
  }
  /** 좌우로 크게 흔들릴 때 잠깐 떠오르듯 느려진다 */
  private bob(f: Flake, t: number) {
    return ((0.34 * f.v) / (2 * f.w1)) * Math.sin(2 * (f.w1 * t + f.p1)) * Math.min(1, this.tuning.sway);
  }

  get count() {
    const area = clamp(Math.sqrt((this.w * this.h) / (390 * 760)), 0.8, 1.7);
    return Math.min(130, LEVELS[this.level].count * this.tuning.density * area);
  }

  /** 이미 눈이 내리고 있는 상태로 시작 */
  fill() {
    this.free = [];
    this.fall = [];
    const n = Math.round(this.count * (this.landings.length ? 0.6 : 1));
    for (let i = 0; i < n; i++) this.addFree(i / n, true);
    if (this.landings.length) for (let i = 0; i < this.count * 0.4; i++) this.addLander(Math.random());
  }

  clear() { this.free = []; this.fall = []; }

  private addFree(u: number, scatter: boolean) {
    const f = this.make(u < 0.45 ? 0 : u < 0.85 ? 1 : 2);
    f.t = this.tau - (scatter ? (Math.random() * (this.h + 40)) / f.v : 0);
    f.x = Math.random() * (this.w + 60) - 30 - this.sway(f, this.tau);
    this.free.push(f);
  }

  private visible() {
    return this.landings.filter((l) => l.top() > 26 && l.top() < this.h - 4);
  }

  private addLander(progress = 0) {
    const vis = this.visible();
    if (!vis.length || !this.pick) return;
    const l = vis[Math.floor(Math.random() * vis.length)];
    const f = this.make(Math.random() < 0.78 ? 1 : 2);
    f.size *= 0.92;
    const total = (l.top() + 14) / f.v;
    f.t = this.tau + total * (1 - progress);
    f.to = l;
    f.tx = this.pick(l, f.t - this.tau);
    this.fall.push(f);
  }

  /** 압축 재생에서 빠르게 쌓이는 눈을 채워 주는 작은 눈송이 */
  private addPowder(l: Landing) {
    if (!this.pick) return;
    const f = this.make(1);
    f.size = rnd(1.8, 4);
    f.v *= rnd(1.1, 1.6);
    f.powder = true;
    const drop = Math.min(rnd(50, 150), l.top() + 14);
    f.t = this.tau + drop / f.v;
    f.to = l;
    f.tx = this.pick(l, f.t - this.tau);
    this.fall.push(f);
  }

  /** 특정 위치에 예약 착지 (스플래시용) */
  schedule(l: Landing, x: number, inSec: number, size: number) {
    const f = this.make(1);
    f.size = size;
    f.v = rnd(58, 74);
    f.a1 *= 0.7;
    f.t = this.tau + inSec;
    f.to = l;
    f.tx = x;
    f.powder = true;
    this.fall.push(f);
  }

  /** @param fillRate 카드 하나가 1초에 자라는 높이(px) — 클수록 고운 눈을 더 내린다 */
  step(dt: number, fillRate: number) {
    const spd = this.tuning.speed * LEVELS[this.level].speed;
    this.tau += dt * spd;
    const n = this.count * this.on;
    const hasLand = Boolean(this.pick) && this.landings.length > 0;
    const freeN = hasLand ? n * 0.6 : n;
    if (this.on > 0.05 && this.free.length < freeN) {
      this.acc += dt * freeN * 0.12 * spd;
      while (this.acc > 1) { this.acc--; this.addFree(Math.random(), false); }
    }
    if (hasLand && this.on > 0.05) {
      const slow = this.fall.reduce((c, f) => c + (f.powder ? 0 : 1), 0);
      if (slow < n * 0.4 && Math.random() < dt * n * 0.1 * spd) this.addLander();
      if (fillRate > 0.05) {
        this.powderAcc += dt * Math.min(34, fillRate * 17) * this.on;
        const vis = this.visible();
        while (this.powderAcc > 1) { this.powderAcc--; for (const l of vis) this.addPowder(l); }
      }
    }
    // 바닥을 지난 눈송이는 위에서 새로 시작 (그치는 중이면 사라진다)
    for (let i = this.free.length - 1; i >= 0; i--) {
      const f = this.free[i];
      const y = (this.tau - f.t) * f.v - 14 + this.bob(f, this.tau);
      if (y < this.h + 12) continue;
      this.free.splice(i, 1);
      if (this.on > 0.5 && this.free.length < freeN) this.addFree(f.layer === 0 ? 0.2 : f.layer === 1 ? 0.6 : 0.95, false);
    }
    for (let i = this.fall.length - 1; i >= 0; i--) {
      const f = this.fall[i];
      if (this.tau < f.t) continue;
      f.to!.land(f.tx, f.size * this.tuning.size * LEVELS[this.level].size, f.powder);
      this.fall.splice(i, 1);
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    const g = this.tuning;
    const L = LEVELS[this.level];
    const sizeK = g.size * L.size;
    const alphaK = g.opacity * L.opacity;
    const M = 30;
    const W = this.w + M * 2;
    const cards = this.landings.map((l) => [l.left(), l.top(), l.left() + l.width, l.bottom()]);
    const put = (f: Flake, x: number, y: number, alpha: number, sy = 1) => {
      const s = f.size * sizeK * SPRITE_FIT;
      const c = Math.cos(f.rot + f.wr * this.tau);
      const n = Math.sin(f.rot + f.wr * this.tau);
      // 팔랑이는 느낌: 회전하며 두께가 조금씩 달라진다
      const flat = f.layer === 0 ? 1 : 0.86 + 0.14 * Math.sin(f.w2 * this.tau * 1.3 + f.p1);
      ctx.save();
      ctx.globalAlpha = clamp(alpha);
      ctx.translate(x, y);
      ctx.scale(1, sy);
      ctx.transform(c, n, -n * flat, c * flat, 0, 0);
      ctx.drawImage(f.img, -s / 2, -s / 2, s, s);
      ctx.restore();
    };
    for (const f of this.free) {
      const y = (this.tau - f.t) * f.v - 14 + this.bob(f, this.tau);
      let x = (f.x + this.sway(f, this.tau) + M) % W;
      if (x < 0) x += W;
      x -= M;
      let a = f.alpha * alphaK * smooth(-14, 10, y);
      for (const c of cards)
        if (x > c[0] && x < c[2] && y > c[1] && y < c[3]) a *= 1 - 0.38 * smooth(0, 18, Math.min(y - c[1], c[3] - y));
      put(f, x, y, a);
    }
    for (const f of this.fall) {
      const l = f.to!;
      const left = f.t - this.tau;
      const y0 = l.top() + l.surface(f.tx);
      const y = y0 - left * f.v + this.bob(f, this.tau) - this.bob(f, f.t);
      if (y < -16 || y > this.h + 16) continue;
      const x = l.left() + f.tx + this.sway(f, this.tau) - this.sway(f, f.t);
      let a = f.alpha * alphaK;
      if (f.powder) a *= smooth(0, 0.35, this.tau - f.born);
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        if (this.landings[i] !== l && x > c[0] && x < c[2] && y > c[1] && y < c[3]) a *= 1 - 0.38 * smooth(0, 18, Math.min(y - c[1], c[3] - y));
      }
      // 닿는 순간 눈더미 쪽으로 살짝 눌리며 스며든다
      const near = smooth(0.16, 0, left);
      put(f, x, y + near * 0.5, a * (1 - near * 0.35), 1 - near * 0.4);
    }
  }
}

/** 가장자리에서 떨어지는 작은 눈덩이와 부서진 조각 */
interface Bit { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; rot: number; img: number }
export class Debris {
  private clumps: (Bit & { breakY: number; delay: number; hang: number })[] = [];
  private bits: Bit[] = [];
  get active() { return this.clumps.length + this.bits.length > 0; }
  clear() { this.clumps = []; this.bits = []; }

  drop(x: number, y: number, r: number, fallBy: number, delay = 0) {
    this.clumps.push({ x, y, vx: rnd(-3, 3), vy: 0, r, life: 0, max: 9, rot: rnd(0, 6), img: Math.floor(rnd(0, 5)), breakY: y + fallBy, delay, hang: delay });
  }
  burst(x: number, y: number, r: number, n: number, up = 26) {
    for (let i = 0; i < n; i++) {
      const s = i / n;
      this.bits.push({ x: x + rnd(-r, r) * 0.7, y: y - rnd(0, r * 0.6), vx: (s - 0.5) * 46 + rnd(-8, 8), vy: -rnd(up * 0.35, up), r: r * rnd(0.14, 0.42), life: 0, max: rnd(0.4, 0.85), rot: rnd(0, 6), img: i % 5 });
    }
  }
  step(dt: number) {
    for (let i = this.clumps.length - 1; i >= 0; i--) {
      const c = this.clumps[i];
      if ((c.delay -= dt) > 0) continue;
      c.vy += 430 * dt;
      c.y += c.vy * dt;
      c.x += c.vx * dt;
      c.rot += dt * 1.6;
      if (c.y >= c.breakY) { this.burst(c.x, c.breakY, c.r, 9); this.clumps.splice(i, 1); }
    }
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i];
      b.life += dt;
      b.vy += 150 * dt;
      b.vx *= 1 - 2.2 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.life > b.max) this.bits.splice(i, 1);
    }
  }
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number) {
    for (const c of this.clumps) {
      const u = c.hang > 0 ? smooth(0, 1, 1 - Math.max(0, c.delay) / c.hang) : 1;
      if (u > 0.05) drawClump(ctx, ox + c.x, oy + c.y, c.r * u, c.rot, u, c.img);
    }
    for (const b of this.bits) {
      const u = b.life / b.max;
      drawClump(ctx, ox + b.x, oy + b.y, b.r * (1 - u * 0.5), b.rot, 1 - u * u, b.img);
    }
  }
}

export function drawClump(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number, alpha: number, img = 0) {
  const s = r * 2 * SPRITE_FIT;
  ctx.save();
  ctx.globalAlpha = clamp(alpha);
  ctx.translate(x, y);
  // 빛은 항상 위에서 오므로 많이 돌리지 않는다
  ctx.rotate(Math.sin(rot) * 0.5);
  ctx.drawImage(getSprites().clump[img % 5], -s / 2, -s / 2, s, s);
  ctx.restore();
}
