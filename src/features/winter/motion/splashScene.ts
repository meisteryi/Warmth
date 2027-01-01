/**
 * 겨울 스플래시 (확정 디자인: C안 눈사람 두 마리)의 움직임 세 가지.
 * 자세는 재생 시각 t 만으로 정해져서 언제든 멈추거나 되감을 수 있다.
 * 앱에서는 스플래시가 약 1초 만에 끝날 수 있으므로 핵심 장면을 앞쪽(0.8초 이내)에 둔다.
 */
import { basePose, SnowGL } from '../render/glRenderer';
import { clamp, hashSeed, smooth } from '../render/noise';
import { CapPainter } from '../render/capPainter';
import { renderSnowCap } from '../render/snowCap';
import { PAD, SnowField } from '../render/snowField';
import { Debris, drawClump, Snowfall, type Landing } from './snowfall';

export type SplashVariant = 'A' | 'B' | 'C';
export const SPLASH_LENGTH = 2.4;
const FW = 68;
const FH = 42;
const DEPTH = 7.4;
/** C안에서 눈덩이가 머리에 닿는 순간 */
const HIT = 0.74;

/** a 에서 b 까지 올라갔다가 c 에서 d 까지 내려오는 부드러운 봉우리 */
const hump = (t: number, a: number, b: number, c: number, d: number) => smooth(a, b, t) * (1 - smooth(c, d, t));
const blinkAt = (t: number, s: number) => hump(t, s, s + 0.07, s + 0.1, s + 0.2);
const ring = (t: number, s: number, freq: number, decay: number) => (t < s ? 0 : Math.sin((t - s) * freq) * Math.exp(-(t - s) * decay));

export class SplashScene {
  readonly snow = new Snowfall();
  t = 0;
  playing = true;
  loop = true;
  onTime: ((t: number) => void) | null = null;
  onLoop: (() => void) | null = null;
  private forecast = true;
  private field: SnowField;
  private debris = new Debris();
  private raf = 0;
  private last = 0;
  private fired = new Set<string>();
  private made: HTMLCanvasElement[] = [];
  private W: number;
  private cap: HTMLCanvasElement;
  private painter: CapPainter;
  private fig: HTMLCanvasElement;
  private fctx: CanvasRenderingContext2D;
  private actx: CanvasRenderingContext2D;
  private S: number;
  private AS: number;
  private ix = 0;
  private iy = 0;
  private plump: { x: number; w: number; h: number; at: number }[] = [];
  private waxHits: { x: number; y: number; r: number; at: number }[] = [];
  private figAcc = 1;
  private idle = 0;
  /** 눈덩이가 닿기 전까지의 재생 속도. 앱의 짧은 스플래시에서도 '톡'이 보이게 한다 */
  private lead: number;
  private land: Landing;

  constructor(private variant: SplashVariant, private icon: HTMLElement, private air: HTMLCanvasElement, private root: HTMLElement, o: { snowing?: boolean; loop?: boolean; lead?: number } = {}) {
    const dpr = window.devicePixelRatio || 1;
    this.S = clamp(Math.round(dpr), 2, 3);
    this.AS = Math.min(2.5, Math.max(1.5, dpr));
    const W = (this.W = icon.offsetWidth);
    this.field = new SnowField({ width: W, radius: W / 4, seed: hashSeed('warmth-snow-v1:splash'), scale: this.S, maxPeak: 10.5, grain: 0.5 });
    const mk = (w: number, h: number, parent: HTMLElement) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      parent.appendChild(c);
      this.made.push(c);
      return c;
    };
    this.cap = mk(this.field.n, Math.round((this.field.top + this.field.bottom) * this.S), icon);
    this.painter = new CapPainter(this.field, this.cap.getContext('2d', { willReadFrequently: true })!);
    Object.assign(this.cap.style, { position: 'absolute', left: `${-PAD}px`, top: `${-this.field.top}px`, width: `${this.cap.width / this.S}px`, height: `${this.cap.height / this.S}px`, transformOrigin: `50% ${this.field.top}px`, maxWidth: 'none' });
    const k = W / 96;
    const dust = renderSnowCap({ width: 77 * k, radius: 38.5 * k, depth: 2.7, seed: hashSeed('warmth-snow-v1:seal'), maxPeak: 4.5, grain: 0.3, crown: 0.82, scale: 4 });
    if (dust) {
      icon.insertBefore(dust.canvas, this.cap);
      this.made.push(dust.canvas);
      Object.assign(dust.canvas.style, { position: 'absolute', left: `${9.5 * k + dust.left}px`, top: `${9.6 * k + dust.top}px`, width: `${dust.cssWidth}px`, height: `${dust.cssHeight}px`, maxWidth: 'none' });
    }
    this.fig = mk(FW * this.S, FH * this.S, icon.parentElement!);
    this.fctx = this.fig.getContext('2d')!;
    Object.assign(this.fig.style, { position: 'absolute', left: `${W - 38}px`, top: `${W - FH + 7}px`, width: `${FW}px`, height: `${FH}px`, maxWidth: 'none' });
    this.actx = air.getContext('2d')!;
    this.land = {
      left: () => this.ix, top: () => this.iy, bottom: () => this.iy, width: W,
      surface: (x) => this.field.surface(x),
      land: (x, size) => {
        this.field.deposit(x, size, 1);
        this.plump.push({ x, w: 7 + size, h: 0.7, at: this.t });
      },
    };
    this.forecast = o.snowing ?? true;
    this.loop = o.loop ?? true;
    this.lead = o.lead ?? 1;
    this.resize();
    this.snow.level = 'normal';
    this.snow.on = this.forecast ? 1 : 0;
    if (this.forecast) this.snow.fill();
    this.restart();
    // 첫 장면을 바로 그려 정지 그림과 이어지게 한다
    this.render(0.03);
    this.raf = requestAnimationFrame(this.frame);
  }

  resize() {
    const r = this.root.getBoundingClientRect();
    const q = this.icon.parentElement!.getBoundingClientRect();
    this.ix = q.left - r.left;
    this.iy = q.top - r.top;
    this.snow.w = r.width;
    this.snow.h = r.height;
    const w = Math.round(r.width * this.AS);
    const h = Math.round(r.height * this.AS);
    if (this.air.width === w && this.air.height === h) return;
    this.air.width = w;
    this.air.height = h;
    // 멈춰 둔 상태에서도 지워진 그림을 다시 채운다
    if (!this.playing) this.render(0);
  }

  set(variant: SplashVariant, forecast: boolean) {
    this.variant = variant;
    if (forecast !== this.forecast) {
      this.forecast = forecast;
      if (forecast) { this.snow.on = 1; this.snow.fill(); } else this.snow.on = 0;
    }
    this.restart();
  }

  restart() {
    this.t = 0;
    this.idle = 0;
    this.fired.clear();
    this.plump = [];
    this.waxHits = [];
    this.debris.clear();
    this.field.offset.fill(0);
    this.field.snap(DEPTH, 0);
    this.playing = true;
    this.figAcc = 1;
    if (this.variant === 'A' && this.forecast) {
      const W = this.W;
      for (const [x, at, s] of [[0.33, 0.25, 4.6], [0.72, 0.5, 5.4], [0.22, 0.85, 4.2], [0.82, 1.05, 5], [0.4, 1.35, 4.4], [0.66, 1.6, 5.2], [0.28, 1.95, 4.2]])
        this.snow.schedule(this.land, x * W, at * this.snow.tuning.speed, s);
    }
  }

  private once(id: string, at: number, fn: () => void) {
    if (this.t >= at && !this.fired.has(id)) { this.fired.add(id); fn(); }
  }

  /** 눈이 빠져나간 자리 · 도톰해진 자리 */
  private shape(dent: { x: number; w: number; d: number }[]) {
    const f = this.field;
    const list = [...dent.map((q) => ({ x: q.x, w: q.w, h: -q.d })), ...this.plump.map((p) => ({ x: p.x, w: p.w, h: p.h * smooth(0, 0.45, this.t - p.at) }))];
    f.offset.fill(0);
    for (const q of list) {
      const c = f.col(q.x);
      const w = q.w * f.S;
      for (let i = Math.max(0, Math.floor(c - w * 2.4)), e = Math.min(f.n, c + w * 2.4); i < e; i++) f.offset[i] += q.h * Math.exp(-(((i - c) / w) ** 2));
    }
    f.touch();
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(this.last ? (now - this.last) / 1000 : 0.016, this.lead > 1 ? 0.1 : 0.05);
    this.last = now;
    if (!this.playing) return;
    this.t += this.t < HIT ? dt * this.lead : dt;
    this.idle = Math.max(0, this.t - SPLASH_LENGTH);
    if (this.loop && this.t > SPLASH_LENGTH + 1.5) { this.onLoop?.(); this.restart(); }
    this.onTime?.(this.t);
    this.snow.on = clamp(this.snow.on + (this.forecast ? 1 : -0.8) * dt);
    this.snow.step(dt, 0);
    this.debris.step(dt);
    this.render(dt);
  };

  private render(dt: number) {
    const { t, W, variant } = this;
    const a = this.actx;
    a.setTransform(this.AS, 0, 0, this.AS, 0, 0);
    a.clearRect(0, 0, this.snow.w, this.snow.h);

    // 확정 디자인의 기본 자세
    const m1 = basePose({ x: 21, height: 27, seed: 3, tilt: 0.12, turn: 0.2, armR: 0 });
    const m2 = basePose({ x: 44, height: 33, seed: 8, tilt: -0.12, turn: -0.3, armL: 0 });
    let rot = 0;
    let lag = 0;
    let fall: (() => void) | null = null;
    // 끝난 뒤에는 목도리만 아주 약하게
    const breeze = 0.16 * Math.sin(t * 2.6) * smooth(0, 0.6, t) + 0.05 * Math.sin(t * 5.3);
    m1.sway = breeze;
    m2.sway = 0.16 * Math.sin(t * 2.6 - 0.7) * smooth(0, 0.6, t);

    if (variant === 'A') {
      const cx = 0.07 * W;
      const go = 1.05;
      this.shape([{ x: cx + 4, w: 4.5, d: 2.6 * smooth(go - 0.25, go, t) }]);
      const y0 = this.field.edge[this.field.col(cx)] - 2;
      if (t < go) {
        const u = smooth(go - 0.45, go, t);
        if (u > 0.02) fall = () => drawClump(a, this.ix + cx + 3 - 5 * u, this.iy + y0 - 3 + 4 * u, 2.5 * smooth(0, 0.5, u), 0.4, 1);
      } else this.once('drop', go, () => this.debris.drop(cx - 2, y0 + 1, 2.5, W - y0 + 1));
      m1.blink = blinkAt(t, 1.62);
      m2.blink = blinkAt(t, 0.7);
      // 떨어지는 소리를 들은 듯 아주 살짝만 돌아본다
      m1.turn += -0.16 * hump(t, 1.45, 1.75, 2.1, 2.5);
    } else if (variant === 'B') {
      this.shape([{ x: W * (0.3 + 0.05 * Math.sin(t * 2)), w: 9, d: -0.35 * Math.sin(t * 2.4) * smooth(0, 0.4, t) }, { x: W * 0.68, w: 10, d: 0.35 * Math.sin(t * 2.1 + 1) * smooth(0, 0.4, t) }]);
      lag = Math.sin(t * 2.6) * 0.45 * smooth(0, 0.5, t);
      m1.blink = Math.max(blinkAt(t, 0.22), blinkAt(t, 1.75));
      m2.blink = blinkAt(t, 0.62);
      // 왼쪽 눈사람이 갸우뚱하며 옆을 보고, 오른쪽 눈사람이 팔을 들어 인사한다
      const look = hump(t, 0.3, 0.72, 1.75, 2.35);
      m1.tilt += 0.17 * look;
      m1.turn += 0.2 * look;
      const hi = hump(t, 0.38, 0.72, 1.6, 2.1);
      m2.raiseR = hi * (0.42 + 0.2 * Math.sin((t - 0.72) * 11) * hump(t, 0.7, 0.85, 1.45, 1.65));
      m2.tilt += 0.1 * hump(t, 0.45, 0.8, 1.6, 2.2);
      m1.raiseL = -0.38 * hump(t, 1.0, 1.3, 1.65, 2.1);
      m1.sway += 0.38 * Math.sin(t * 5.4) * hump(t, 0.1, 0.5, 1.6, 2.4);
      m2.sway += 0.38 * Math.sin(t * 5.4 - 0.8) * hump(t, 0.2, 0.6, 1.7, 2.4);
    } else {
      // 인장이 살짝 기울었다 돌아오고 → 눈덩이가 미끄러져 → 오른쪽 눈사람 머리에 톡 → 옆 눈사람이 바라본다
      rot = ring(t, 0.02, 10.5, 5.2) * 3.4;
      lag = -ring(t, 0.1, 10.5, 4.6) * 3.2;
      const slideA = 0.2, slideB = 0.46;
      const hx = W - 38 + 44 + 1.5;
      const hy = W - FH + 7 + (FH - 5 - 33) + 0.5;
      const cx0 = 0.8 * W, cx1 = W - 2.5;
      this.shape([{ x: 0.83 * W, w: 6, d: 2.4 * smooth(slideA, slideB, t) }]);
      const surf = (x: number) => this.field.surface(Math.min(x, W - 3)) + 0.4;
      if (t > slideA - 0.08 && t < HIT) {
        let x: number, y: number;
        if (t < slideB) {
          const u = clamp((t - slideA) / (slideB - slideA));
          x = cx0 + (cx1 - cx0) * u * u;
          y = surf(x) - 0.6;
        } else {
          const u = (t - slideB) / (HIT - slideB);
          const y0 = surf(cx1) - 0.6;
          x = cx1 + (hx - cx1) * u;
          y = y0 + (hy - y0) * (0.18 * u + 0.82 * u * u);
        }
        const r = 2.9 * smooth(slideA - 0.08, slideA + 0.08, t);
        fall = () => drawClump(a, this.ix + x, this.iy + y, r, t * 7, 1, 2);
      }
      this.once('hit', HIT, () => this.debris.burst(hx, hy + 1, 2.6, 8, 30));
      m2.headSnow = smooth(HIT, HIT + 0.07, t) * (1 - 0.18 * smooth(HIT + 0.1, HIT + 0.5, t));
      m2.squash = t < HIT ? 0 : Math.exp(-(t - HIT) * 6.5) * Math.cos((t - HIT) * 15) * smooth(HIT, HIT + 0.05, t) * 1.05;
      m2.blink = Math.max(blinkAt(t, HIT + 0.01), blinkAt(t, HIT + 0.3), blinkAt(t, 2.05));
      m2.nod = 0.13 * hump(t, HIT, HIT + 0.07, HIT + 0.16, HIT + 0.45);
      const hm = hump(t, 1.25, 1.65, 9, 10);
      m2.tilt += 0.2 * hm;
      m2.turn += 0.16 * hump(t, 1.2, 1.5, 9, 10);
      const look = smooth(HIT + 0.1, HIT + 0.42, t);
      m1.turn += 0.34 * look;
      m1.tilt += 0.15 * smooth(1.35, 1.8, t);
      m1.blink = blinkAt(t, 1.5);
      const wave = Math.exp(-Math.max(0, t - HIT) * 1.5) * smooth(HIT, HIT + 0.12, t);
      m2.sway += Math.sin((t - HIT) * 9) * 0.6 * wave;
      m1.sway += Math.sin((t - HIT) * 8 - 0.6) * 0.3 * wave;
    }
    if (this.idle > 0) { m1.blink = Math.max(m1.blink, blinkAt(this.idle, 0.9)); }

    this.icon.style.transform = rot ? `rotate(${rot.toFixed(3)}deg)` : '';
    this.cap.style.transform = lag ? `skewX(${lag.toFixed(3)}deg)` : '';
    this.field.step(dt, DEPTH, 0, 0.6);
    this.painter.paint(DEPTH, 0, 0.03);
    this.figAcc += dt;
    if (this.figAcc > 0.024) {
      this.figAcc = 0;
      SnowGL.get()?.drawFigures(this.fctx, FW, FH, this.S, [m1, m2], null, true);
    }
    this.snow.draw(a);
    (fall as (() => void) | null)?.();
    this.debris.draw(a, this.ix, this.iy);
  }

  /** 특정 시각의 자세로 이동 (멈춘 상태에서 확인용) */
  seek(t: number) {
    this.restart();
    const step = 1 / 60;
    while (this.t < t) { this.t += step; this.snow.step(step, 0); this.debris.step(step); this.render(step); }
    this.playing = false;
    this.onTime?.(this.t);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.icon.style.transform = '';
    for (const c of this.made) c.remove();
  }
}
