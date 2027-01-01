/** 홈 화면 겨울 장면: 카드 DOM 은 건드리지 않고 위치만 읽어 별도 레이어에 그린다 */
import { MAX_DEPTH, SNOW_CARDS, type SnowCardId } from '../config';
import { FIGURE_H, FIGURE_W } from '../figures';
import { SnowGL } from '../render/glRenderer';
import { clamp, hashSeed } from '../render/noise';
import { CapPainter } from '../render/capPainter';
import { PAD, SnowField } from '../render/snowField';
import { GROUND } from '../render/snowman';
import { depthAfterSnow, hoursForDepth, meltShape } from '../snowCurve';
import { Debris, Snowfall, type Landing } from './snowfall';
import { SnowmanDirector } from './snowmen';

export interface SnowState { depth: number; remain: number; snowing: boolean; /** 이번에 쌓인 눈의 최고 높이 (없으면 지금까지 본 높이) */ peak?: number }
export interface Script { duration: number; at: (t: number) => SnowState; /** 끝난 뒤 이어지는 상태 */ hold?: boolean }

interface Card extends Landing {
  id: SnowCardId; el: HTMLElement; field: SnowField; painter: CapPainter; ow: number; cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D;
  x: number; y: number; h: number; dirty: boolean; factor: number; /** 마지막으로 그린 적설량 · 융설 정도 */ pd: number; pm: number;
}

export interface SceneInfo { depth: number; remain: number; snowing: boolean; t: number; duration: number; playing: boolean; fps: number; low: boolean }

export const SELECTORS: [SnowCardId, (root: HTMLElement) => Element | null | undefined][] = [
  ['days', (r) => r.querySelector('[data-snow-card="days"]')],
  ['recap', (r) => r.querySelector('[data-snow-card="recap"]')],
  ['diary', (r) => r.querySelector('[data-snow-card="diary"]')],
  ['question', (r) => r.querySelector('[data-testid="daily-question-card"]')],
  ['gratitude', (r) => r.querySelector('[data-testid="gratitude-card"]')],
  ['prompt', (r) => r.querySelector('[data-snow-card="prompt"]')],
  ['archive', (r) => r.querySelector('[data-snow-card="archive"]')],
];

export class HomeScene {
  readonly snow = new Snowfall();
  drops = true;
  playing = true;
  onInfo: ((i: SceneInfo) => void) | null = null;
  private cards: Card[] = [];
  private men = new SnowmanDirector();
  private debris = new Debris();
  private script: Script | null = null;
  private t = 0;
  private state: SnowState = { depth: 0, remain: 1, snowing: true };
  private peak = 0;
  private raf = 0;
  private last = 0;
  private lastWall = 0;
  private fps = 60;
  private infoAt = 0;
  private turn = 0;
  private figAcc = 0;
  private dropAt = 6;
  private clock = 0;
  private slow = 0;
  private low = false;
  private fast = 0;
  private host: HTMLDivElement;
  private air: HTMLCanvasElement;
  private actx: CanvasRenderingContext2D;
  private fig: HTMLCanvasElement;
  private fctx: CanvasRenderingContext2D;
  private ro: ResizeObserver;
  private mo: MutationObserver;
  private source: (() => SnowState) | null = null;
  private sourceAt = 0;
  private hidden = false;
  private scale: number;
  private airScale: number;
  private figDirty = true;

  /** @param still 동작 줄이기: 내리는 눈과 움직임 없이 쌓인 모습만 보여 준다 */
  constructor(private main: HTMLElement, airParent: HTMLElement, private still = false) {
    const dpr = window.devicePixelRatio || 1;
    this.scale = clamp(Math.round(dpr), 2, 3);
    this.airScale = Math.min(2, Math.max(1.5, dpr));
    this.host = document.createElement('div');
    this.host.setAttribute('aria-hidden', 'true');
    this.host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:10';
    main.appendChild(this.host);
    this.air = document.createElement('canvas');
    this.air.setAttribute('aria-hidden', 'true');
    this.air.style.cssText = 'position:absolute;pointer-events:none;z-index:20';
    airParent.appendChild(this.air);
    this.actx = this.air.getContext('2d')!;
    this.fig = document.createElement('canvas');
    this.fig.width = FIGURE_W * this.scale;
    this.fig.height = FIGURE_H * this.scale;
    this.fctx = this.fig.getContext('2d')!;
    this.ro = new ResizeObserver(() => this.measure());
    this.snow.pick = (l, eta) => this.pick(l as Card, eta);
    this.measure();
    this.ro.observe(main);
    const root = this.root();
    if (root) this.ro.observe(root);
    // 높이가 같은 카드가 끼어들거나 교체되어도 위치를 다시 맞춘다 (카드 안쪽의 글자 변화는 보지 않는다)
    this.mo = new MutationObserver(() => this.measure());
    if (root) this.mo.observe(root, { childList: true });
    document.addEventListener('visibilitychange', this.onVisible);
    this.raf = requestAnimationFrame(this.frame);
  }

  private root() { return this.main.querySelector<HTMLElement>('[data-snow-card="days"]')?.parentElement ?? null; }

  /** 화면을 벗어나면 멈추고, 돌아오면 실제로 지난 시간만큼 이어 간다 */
  private onVisible = () => {
    if (document.hidden) { this.hidden = true; cancelAnimationFrame(this.raf); return; }
    if (!this.hidden) return;
    this.hidden = false;
    this.last = 0;
    this.sourceAt = 0;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.frame);
  };

  /** 실제 적설 상태를 따라간다. 시계와 기록으로 계산한 값을 읽기만 하고 되돌려 쓰지 않는다 */
  follow(source: () => SnowState, from: SnowState | null) {
    this.source = source;
    const now = source();
    this.live(from ?? now);
    if (from) this.glide(now, clamp(1.5 + Math.abs(now.depth - from.depth) * 0.12, 1.5, 2.5));
    this.sourceAt = performance.now() + 1000;
  }

  private pull(now: number) {
    if (!this.source || now < this.sourceAt) return;
    this.sourceAt = now + 1000;
    const s = this.source();
    const c = this.state;
    // 예보가 바뀌었거나 오래 자리를 비운 뒤: 갑자기 바뀌지 않게 이어 붙인다
    if (Math.abs(s.depth - c.depth) > 0.4) { if (this.still) this.live(s); else this.glide(s, 2); }
    else { this.state = { ...s }; if (this.still) this.snapAll(); }
  }

  /** 레이아웃이 바뀔 때만 호출 (매 프레임 측정하지 않음) */
  measure() {
    const root = this.root();
    if (!root) return;
    const mr = this.main.getBoundingClientRect();
    const st = this.main.scrollTop;
    this.air.style.left = `${this.main.offsetLeft}px`;
    this.air.style.top = `${this.main.offsetTop}px`;
    this.snow.w = mr.width;
    this.snow.h = mr.height;
    this.sizeAir();
    const next: Card[] = [];
    for (const [id, find] of SELECTORS) {
      const el = find(root) as HTMLElement | null | undefined;
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const old = this.cards.find((c) => c.id === id);
      const x = r.left - mr.left;
      const y = r.top - mr.top + st;
      let c = old;
      // 버튼 누름 효과처럼 잠깐 달라지는 크기가 아니라 실제 레이아웃 폭이 바뀐 때만 새로 만든다
      if (!old || old.ow !== el.offsetWidth) {
        const conf = SNOW_CARDS[id];
        const field = new SnowField({ width: r.width, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 24, seed: hashSeed(`warmth-snow-v1:${id}`), scale: this.scale, maxPeak: conf.maxPeak });
        const cv = document.createElement('canvas');
        cv.width = field.n;
        cv.height = Math.round((field.top + field.bottom) * this.scale);
        cv.dataset.snow = id;
        const ctx = cv.getContext('2d', { willReadFrequently: true })!;
        const made: Card = {
          id, el, field, cv, ctx, painter: new CapPainter(field, ctx), ow: el.offsetWidth, x, y, h: r.height, width: r.width, dirty: true, factor: conf.factor, pd: -1, pm: -1,
          left: () => made.x,
          top: () => made.y - this.main.scrollTop,
          bottom: () => made.y - this.main.scrollTop + made.h,
          surface: (px) => made.field.surface(px),
          land: (px, size, powder) => made.field.deposit(px, size, powder ? 1.1 : 1.5, this.soon() * conf.factor),
        };
        field.snap(this.state.depth * conf.factor, this.state.remain < 1 ? meltShape(this.state.remain) : 0);
        // 다 그린 다음에 화면에 붙이고, 그 뒤에 이전 것을 뗀다
        this.paintCap(made, 0);
        this.host.insertBefore(cv, this.fig.parentElement === this.host ? this.fig : null);
        old?.cv.remove();
        c = made;
      }
      c!.el = el;
      Object.assign(c!, { x, y, h: r.height });
      Object.assign(c!.cv.style, { position: 'absolute', left: `${x - PAD}px`, top: `${y - c!.field.top}px`, width: `${c!.cv.width / this.scale}px`, height: `${c!.cv.height / this.scale}px` });
      next.push(c!);
    }
    for (const c of this.cards) if (!next.includes(c)) c.cv.remove();
    this.cards = next;
    this.snow.landings = next;
    const d = next.find((c) => c.id === 'days');
    if (d) {
      if (this.fig.parentElement !== this.host) this.host.appendChild(this.fig);
      Object.assign(this.fig.style, { position: 'absolute', left: `${d.x + d.width - FIGURE_W - 22}px`, top: `${d.y - FIGURE_H + GROUND + 1}px`, width: `${FIGURE_W}px`, height: `${FIGURE_H}px` });
    }
  }

  private sizeAir() {
    const w = Math.round(this.snow.w * this.airScale);
    const h = Math.round(this.snow.h * this.airScale);
    if (this.air.width !== w || this.air.height !== h) {
      this.air.width = w;
      this.air.height = h;
      this.air.style.width = `${this.snow.w}px`;
      this.air.style.height = `${this.snow.h}px`;
      // 크기를 바꾸면 캔버스가 비므로 같은 프레임 안에서 다시 채운다
      if (this.cards.length) this.drawAir();
    }
  }

  /** 앞으로 눈이 더 쌓여야 할 자리를 골라 내려앉힌다 */
  private pick(c: Card, eta: number): number {
    const f = this.script ? this.script.at(Math.min(this.script.duration, this.t + eta)) : this.state;
    const D = f.depth * c.factor;
    let best = c.width / 2;
    let score = -1;
    for (let i = 0; i < 7; i++) {
      const x = 5 + Math.random() * (c.width - 10);
      const s = (c.field.deficit(x, D) + 0.12) * (0.25 + Math.random());
      if (s > score) { score = s; best = x; }
    }
    return best;
  }

  /** 잠시 뒤의 적설량 (실제 속도에서는 지금과 거의 같다) */
  private soon() { return this.script && this.state.remain >= 1 ? this.script.at(Math.min(this.script.duration, this.t + 1.6)).depth : this.state.depth; }

  get current() { return this.state; }
  /** 재생 중인 연출이 없고 카드에 남은 그림도 없다 */
  get calm() { return !this.script && this.snow.on <= 0.01 && this.cards.every((c) => c.painter.empty); }

  /** 현재 상태를 유지하며 실제 시간대로 흐르기 */
  live(s: SnowState, jump = true) {
    this.script = null;
    this.t = 0;
    this.state = { ...s };
    if (jump) this.peak = 0;
    this.lastWall = Date.now();
    this.playing = true;
    if (jump) this.snapAll();
    else this.fast = 1.2;
  }

  play(script: Script, from = 0) {
    this.script = script;
    this.playing = true;
    this.seek(from);
  }

  seek(t: number) {
    if (!this.script) return;
    this.t = clamp(t, 0, this.script.duration);
    this.state = this.script.at(this.t);
    this.peak = 0;
    this.snapAll();
  }

  /** 지금 모습에서 이어서 재생 (시간 이동 · 재접속 연출) */
  glide(to: SnowState, seconds: number) {
    const from = { ...this.state };
    const melting = to.remain < from.remain - 0.001;
    this.t = 0;
    this.playing = true;
    this.script = {
      duration: seconds,
      at: (t) => {
        const u = clamp(t / seconds);
        const e = u * u * (3 - 2 * u);
        return { peak: to.peak, depth: from.depth + (to.depth - from.depth) * e, remain: from.remain + (to.remain - from.remain) * e, snowing: melting ? false : to.snowing || u < 0.8 };
      },
    };
  }

  /** 슬라이더: 실시간으로 따라오게 */
  setDepth(depth: number) {
    this.script = null;
    // 슬라이더를 내리면 눈사람도 그 적설량의 모습으로 돌아간다
    if (depth < this.state.depth) { this.peak = depth; this.men.snap(depth, 0, depth); }
    this.state = { depth, remain: 1, snowing: this.state.snowing };
    this.lastWall = Date.now();
    this.fast = 0.7;
    this.playing = true;
  }

  setSnowing(on: boolean) { this.script = null; this.state.snowing = on; this.lastWall = Date.now(); }

  private top() { return (this.peak = this.state.depth < 0.15 ? 0 : Math.max(this.peak, this.state.depth, this.state.peak ?? 0)); }

  private snapAll() {
    const m = this.state.remain < 1 ? meltShape(this.state.remain) : 0;
    for (const c of this.cards) { c.field.snap(this.state.depth * c.factor, m); c.dirty = true; if (this.near(c)) this.paintCap(c, 0); }
    this.men.snap(this.state.depth, m, this.top());
    this.figDirty = true;
    this.debris.clear();
    if (this.state.snowing && !this.still) { if (this.snow.on < 0.5) { this.snow.on = 1; this.snow.fill(); } }
    else { this.snow.on = 0; this.snow.clear(); }
  }

  /** 등장 모션이 끝난 뒤 첫 장면을 채운다 */
  start() { this.measure(); this.snapAll(); if (this.state.snowing && !this.still) { this.snow.on = 1; this.snow.fill(); } }

  /** 장식 전체를 부드럽게 나타내거나 숨긴다 */
  show(on: boolean, ms: number) {
    for (const e of [this.host, this.air]) { e.style.transition = ms ? `opacity ${ms}ms ease` : ''; e.style.opacity = on ? '1' : '0'; }
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const raw = this.last ? (now - this.last) / 1000 : 0.016;
    this.last = now;
    if (raw < 0.5) this.fps += (1 / Math.max(0.004, raw) - this.fps) * 0.06;
    this.watch(raw);
    const dt = Math.min(raw, 0.05);
    if (now > this.infoAt) {
      this.infoAt = now + 160;
      this.onInfo?.({ ...this.state, t: this.t, duration: this.script?.duration ?? 0, playing: this.playing, fps: this.fps, low: this.low });
    }
    if (!this.playing) return;
    this.clock += dt;
    const prev = this.state.depth;
    if (this.script) {
      this.t += dt;
      this.state = this.script.at(Math.min(this.t, this.script.duration));
      if (this.t >= this.script.duration) {
        this.t = this.script.duration;
        if (!this.script.hold) { this.script = null; this.lastWall = Date.now(); }
        this.fast = 1.5;
      }
    } else if (this.source) this.pull(now);
    else {
      // 실제 서비스와 같은 속도: 프레임 수가 아니라 실제로 지난 시간으로 계산한다
      const wall = Date.now();
      const hours = (wall - this.lastWall) / 3600000;
      if (this.state.snowing && hours > 0.0002) {
        this.state.depth = Math.min(MAX_DEPTH, depthAfterSnow(hoursForDepth(this.state.depth) + hours));
        this.lastWall = wall;
      }
    }
    this.fast = Math.max(0, this.fast - dt);
    const { depth, remain, snowing } = this.state;
    const melt = remain < 1 ? meltShape(remain) : 0;
    const rate = Math.max(0, (depth - prev) / Math.max(dt, 0.001));
    this.snow.on = this.still ? 0 : clamp(this.snow.on + (snowing ? 0.9 : -0.45) * dt);
    this.snow.step(dt, snowing ? rate : 0);

    const base = this.fast > 0 ? 5 : this.script ? 0.55 : 0.12;
    // 쌓인 눈: 모양이 달라진 카드만, 한 프레임에 하나씩 차례로 갱신한다 (지우는 단계가 없어 순서가 달라도 비지 않는다)
    for (const c of this.cards) if (c.field.step(dt, depth * c.factor, melt, base) || c.pd !== depth || c.pm !== melt) c.dirty = true;
    for (let k = 0; k < this.cards.length; k++) {
      const c = this.cards[(this.turn + k) % this.cards.length];
      if (!c.dirty || !this.near(c)) continue;
      this.paintCap(c, 0.05);
      this.turn = (this.turn + k + 1) % this.cards.length;
      break;
    }
    if (!this.still) this.maybeDrop(depth, melt, rate);
    this.debris.step(dt);

    this.figAcc += dt;
    if (this.figAcc > (this.low ? 0.06 : 0.032) || this.figDirty) {
      const p = this.men.step(this.still ? 0 : this.figAcc, depth, melt, remain, snowing, this.top());
      this.figAcc = 0;
      this.figDirty = false;
      if (p) {
        if (p.empty) this.fctx.clearRect(0, 0, this.fig.width, this.fig.height);
        else SnowGL.get()?.drawFigures(this.fctx, FIGURE_W, FIGURE_H, this.scale, p.men, p.heart, false, this.low ? 1 : 2);
      }
    }

    this.drawAir();
  };

  /** 내리는 눈과 떨어지는 조각만 그리는 별도 레이어 */
  private drawAir() {
    const a = this.actx;
    a.setTransform(this.airScale, 0, 0, this.airScale, 0, 0);
    a.clearRect(0, 0, this.snow.w, this.snow.h);
    this.debris.draw(a, 0, -this.main.scrollTop);
    this.snow.draw(a);
  }

  /** 화면 안이거나 곧 스크롤되어 들어올 카드 */
  private near(c: Card) { const t = c.top(); return t < this.snow.h + 320 && t > -c.field.bottom - 320; }

  private paintCap(c: Card, eps: number) {
    const { depth, remain } = this.state;
    c.dirty = false;
    c.pd = depth;
    c.pm = remain < 1 ? meltShape(remain) : 0;
    c.painter.paint(depth * c.factor, c.pm, eps);
  }

  /** 두껍게 쌓였을 때 가장자리의 작은 눈덩이가 가끔 떨어진다 */
  private maybeDrop(depth: number, melt: number, rate: number) {
    if (!this.drops || this.clock < this.dropAt) return;
    this.dropAt = this.clock + (rate > 0.3 || melt > 0 ? 1.6 + Math.random() * 1.6 : 7 + Math.random() * 9);
    if (depth < 7) return;
    const vis = this.cards.filter((c) => c.top() > 30 && c.top() < this.snow.h * 0.85);
    const c = vis[Math.floor(Math.random() * vis.length)];
    if (!c) return;
    const side = Math.random() < 0.5 ? 5 + Math.random() * 14 : c.width - 5 - Math.random() * 14;
    const x = Math.random() < 0.7 ? side : 20 + Math.random() * (c.width - 40);
    const f = c.field;
    const i = f.col(x);
    if (f.disp[i] < 2) return;
    // 눈더미의 모양은 건드리지 않는다: 처진 끝에 작은 덩이가 맺혔다가 떨어진다
    const r = 1.3 + Math.random() * 1.1;
    this.debris.drop(c.x + x, c.y + f.columns[i * 4 + 1] + r * 0.2, r, 16 + Math.random() * 14, 0.45);
  }

  /** 프레임이 계속 밀리면 품질을 한 단계 낮춘다 */
  private watch(raw: number) {
    if (raw > 0.5 || !this.playing) return;
    this.slow = clamp(this.slow + (raw > 0.026 ? raw : -raw * 0.7), 0, 3);
    if (!this.low && this.slow >= 2.2) {
      this.low = true;
      this.airScale = Math.min(this.airScale, 1.5);
      this.sizeAir();
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.mo.disconnect();
    this.ro.disconnect();
    this.host.remove();
    this.air.remove();
  }
}

// ── 재생 시나리오 ──
const ramp = (a: number, b: number, t: number) => clamp((t - a) / (b - a));
/** 전날 00시 → 당일 24시 */
const TWO_DAYS = 48;
export const SCRIPTS = {
  /** 약 10초: 전날 00시 → 당일 24시 */
  build: { duration: 10, at: (t: number) => ({ depth: depthAfterSnow(TWO_DAYS * ramp(0.2, 9.6, t)), remain: 1, snowing: true }) } as Script,
  /** 약 30초: 원래 화면 → 전날 → 당일 → 융설 → 원래 화면 */
  full: {
    duration: 30, hold: true,
    at: (t: number) => {
      if (t < 18.5) return { depth: depthAfterSnow(TWO_DAYS * ramp(2.2, 18, t)), remain: 1, snowing: t > 0.8 };
      const remain = 1 - ramp(20, 29, t);
      return { depth: MAX_DEPTH * remain, remain, snowing: t < 18.8, peak: MAX_DEPTH };
    },
  } as Script,
  /** 약 10초: 최대 적설 → 융설 완료 */
  melt: { duration: 10, hold: true, at: (t: number) => { const r = 1 - ramp(0.6, 9.4, t); return { depth: MAX_DEPTH * r, remain: r, snowing: false, peak: MAX_DEPTH }; } } as Script,
  /** 눈사람 두 마리가 차례로 만들어지는 과정 */
  snowmen: {
    duration: 16,
    at: (t: number) => ({
      depth: t < 3.2 ? 4.3 + 3.2 * ramp(0, 3.2, t) : t < 9.4 ? 7.5 + 4.5 * ramp(6, 9.4, t) : 12 + 4.6 * ramp(11.6, 13.8, t),
      remain: 1, snowing: true,
    }),
  } as Script,
};
