/**
 * 책 한 권 펼쳐 읽기 (책장 장면 안에서 동작)
 *
 * 카메라는 그대로 두고 책을 카메라 앞 '읽기 자세'로 옮긴다 → 책장과 같은 장면 · 같은 조명 · 끊김 없는 연결.
 * - 열기: 꺼낸 자세에서 표지가 책등 축으로 넘어가며 책이 화면 가운데로 커진다 (한 번의 연속 애니메이션)
 * - 세로 화면: 펼친 두 쪽을 먼저 보여 준 뒤 한 쪽으로 다가간다. 가로 화면: 두 쪽.
 * - 넘기기: 탭(오른쪽 = 다음, 왼쪽 = 이전) · 스와이프 · 종이 끝을 잡고 끌기. 연속 입력은 순서대로 처리 (최대 4개 대기)
 * - 확대: 두 손가락 · ctrl+휠. 확대한 채로도 탭으로 넘길 수 있다.
 * 사진 · 링크 · 차례 항목은 쪽 좌표로 hit 판정해 UI 로 넘긴다.
 */
import { perfMark, perfSpan } from '../perf';
import { TIERS } from './pageTextures';
import * as THREE from 'three';
import type { BookObject } from './bookMesh';
import { ReadingRig } from './readingRig';
import { PageTextures } from './pageTextures';
import type { PageTheme, PhotoStore } from './pageRender';
import type { PageHit, PaginatedBook } from '../reader/types';
import { spreadCount, spreadOfPage } from '../reader/paginate';

export interface ReadingInput {
  book: PaginatedBook;
  theme: PageTheme;
  photos: PhotoStore;
  pastedownLabel: string | null;
}

export type ReadingFocus = 'spread' | 'left' | 'right';

export interface ReadingState {
  spread: number;
  spreads: number;
  focus: ReadingFocus;
  /** 지금 보이는 면 (−1 앞 면지 … n 뒤 면지) */
  visible: number[];
  /** 대표 면 (기억할 위치) */
  page: number;
  pages: number;
  zoom: number;
  single: boolean;
}

export type ReadingEvent =
  | { type: 'readingOpened' }
  | { type: 'readingState'; state: ReadingState }
  | { type: 'readingHit'; hit: PageHit; page: number }
  | { type: 'readingChrome' }
  | { type: 'readingEdge'; dir: 1 | -1 }
  | { type: 'readingTurn'; dir: 1 | -1 }
  | { type: 'readingClosed' };

export interface ReadingHost {
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  timeScale: () => number;
  reducedMotion: () => boolean;
  invalidate: () => void;
  emit: (e: ReadingEvent) => void;
  maxAnisotropy: number;
  isMobile: boolean;
  dpr: () => number;
  /** 화면 위·아래 UI 가 차지하는 높이 (CSS px) */
  chromeInsets: () => { top: number; bottom: number };
}

type Ease = (t: number) => number;
const easeInOut: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut: Ease = (t) => 1 - Math.pow(1 - t, 3);
const sineInOut: Ease = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
const smooth = (a: number, b: number, t: number) => {
  const x = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};

interface Anim {
  key: string;
  start: number;
  dur: number;
  ease: Ease;
  fn: (k: number) => void;
  done?: () => void;
}

interface View {
  z: number;
  y: number;
  dist: number;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

export class ReadingSession {
  readonly rig: ReadingRig;
  readonly textures: PageTextures;
  readonly n: number;
  readonly S: number;
  spread = 0;
  focus: ReadingFocus = 'spread';
  /** 세로 화면 = 한 쪽씩 */
  single = false;
  phase: 'opening' | 'reading' | 'closing' | 'closed' = 'opening';
  private view: View = { z: 0, y: 0, dist: 1 };
  private anims: Anim[] = [];
  private queue: (1 | -1 | { to: number })[] = [];
  private busy = false;
  private morph = 0;
  private lastSide: 'left' | 'right' = 'right';
  private raycaster = new THREE.Raycaster();
  private tierTimer = 0;
  // 입력
  private ptrs = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  private gesture: null | 'pending' | 'pan' | 'turn' | 'pinch' | 'swipe' = null;
  private drag: { dir: 1 | -1; p: number; vx: number; lastX: number; lastT: number; startX: number; v0: number; target: number } | null = null;
  private pinch: { span: number; dist: number; mx: number; my: number } | null = null;
  private wheelAt = 0;
  private wheelAcc = 0;

  /**
   * 책을 펼치기 전에 쓰일 쪽 해상도를 미리 계산 (두 쪽 보기 · 한 쪽 보기).
   * 실제 tier() 와 같은 식 — 꺼낸 상태에서 종이 바탕을 워커로 미리 만들 때 쓴다.
   */
  static predictTiers(p: { bo: BookObject; fov: number; cssW: number; cssH: number; dpr: number; insets: { top: number; bottom: number }; maxTier: number }): number[] {
    const g = p.bo.readingGeom(0);
    const T = Math.tan(THREE.MathUtils.degToRad(p.fov / 2));
    const hCss = p.cssH || 1;
    const aspect = (p.cssW || 1) / hCss;
    const frac = Math.max(0.5, (hCss - p.insets.top - p.insets.bottom) / hCss);
    const fit = (W: number) => Math.max((g.ph * 1.035) / (2 * T * frac), (W * 1.035) / (2 * T * aspect));
    const tierOf = (dist: number) => {
      const px = (g.pw / (2 * T * dist)) * hCss * p.dpr;
      const want = Math.min(p.maxTier, px * 1.08);
      return TIERS.find((t) => t >= want) ?? TIERS[TIERS.length - 1];
    };
    const out = [tierOf(fit(2 * (g.pw + 0.006)))];
    if (aspect < 0.82) out.push(tierOf(fit(g.pw)));
    return [...new Set(out)];
  }

  constructor(
    private host: ReadingHost,
    readonly bo: BookObject,
    readonly input: ReadingInput
  ) {
    this.n = input.book.pages.length;
    this.S = spreadCount(this.n);
    this.rig = new ReadingRig(bo);
    this.textures = new PageTextures({
      book: input.book,
      theme: input.theme,
      design: bo.design,
      kind: bo.model.kind,
      seed: bo.model.seed,
      photos: input.photos,
      pastedownLabel: input.pastedownLabel,
      maxAnisotropy: host.maxAnisotropy,
      budgetMB: host.isMobile ? 72 : 160,
      maxTier: host.isMobile ? 1536 : 2048,
      onUpdate: () => host.invalidate(),
      busy: () => this.busy || this.phase === 'opening' || this.phase === 'closing' || this.gesture === 'turn' || this.gesture === 'pinch',
    });
    this.single = this.aspect() < 0.82;
  }

  // ── 좌표 · 자세 ───────────────────────────────────────────
  private aspect() {
    const c = this.host.canvas;
    return (c.clientWidth || 1) / (c.clientHeight || 1);
  }

  private tan() {
    return Math.tan(THREE.MathUtils.degToRad(this.host.camera.fov / 2));
  }

  /** 초점(두 쪽 · 한 쪽)이 화면에 맞는 거리 */
  fitDist(f: ReadingFocus): number {
    const g = this.rig.dims();
    const hCss = this.host.canvas.clientHeight || 1;
    const ins = this.host.chromeInsets();
    const frac = Math.max(0.5, (hCss - ins.top - ins.bottom) / hCss);
    const W = f === 'spread' ? 2 * (g.pw + 0.006) : g.pw;
    const T = this.tan();
    return Math.max((g.ph * 1.035) / (2 * T * frac), (W * 1.035) / (2 * T * this.aspect()));
  }

  private viewFor(f: ReadingFocus): View {
    const p = this.rig.focusPoint(f);
    return { z: p.z, y: p.y, dist: this.fitDist(f) };
  }

  private bookQuat(): THREE.Quaternion {
    return this.host.camera.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -Math.PI / 2));
  }

  /** 보기 상태 → 책 위치 (카메라 기준) */
  poseFor(v: View): { pos: THREE.Vector3; q: THREE.Quaternion } {
    const cam = this.host.camera;
    const q = this.bookQuat();
    const g = this.rig.dims();
    const ins = this.host.chromeInsets();
    const hCss = this.host.canvas.clientHeight || 1;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    // 위·아래 UI 높이 차이만큼 화면 중심을 옮긴다
    const wpp = (2 * this.tan() * v.dist) / hCss;
    const C = cam.position.clone().addScaledVector(dir, v.dist).addScaledVector(up, ((ins.bottom - ins.top) / 2) * wpp);
    const local = new THREE.Vector3((g.xR + g.xL) / 2, v.y, v.z);
    const pos = C.sub(local.applyQuaternion(q));
    return { pos, q };
  }

  private applyView() {
    const { pos, q } = this.poseFor(this.view);
    this.bo.root.position.copy(pos);
    this.bo.root.quaternion.copy(q);
    this.bo.root.updateMatrixWorld(true);
    this.host.invalidate();
  }

  get zoom() {
    return this.fitDist(this.baseFocus()) / this.view.dist;
  }

  private baseFocus(): ReadingFocus {
    return this.single ? (this.focus === 'spread' ? this.lastSide : this.focus) : 'spread';
  }

  // ── 애니메이션 ───────────────────────────────────────────
  private animate(key: string, ms: number, ease: Ease, fn: (k: number) => void, done?: () => void) {
    this.anims = this.anims.filter((a) => a.key !== key);
    const dur = this.host.reducedMotion() ? 0 : ms * this.host.timeScale();
    if (dur <= 0) {
      fn(1);
      done?.();
      this.host.invalidate();
      return;
    }
    this.anims.push({ key, start: performance.now(), dur, ease, fn, done });
    this.host.invalidate();
  }

  private cancel(key: string) {
    this.anims = this.anims.filter((a) => a.key !== key);
  }

  /** 장면 프레임마다 호출. 더 그릴 것이 있으면 true */
  tick(now: number): boolean {
    if (!this.anims.length) return false;
    for (const a of this.anims.slice()) {
      const k = Math.min(1, Math.max(0, (now - a.start) / a.dur));
      a.fn(a.ease(k));
      if (k >= 1) {
        this.anims.splice(this.anims.indexOf(a), 1);
        a.done?.();
      }
    }
    return this.anims.length > 0;
  }

  finishAll() {
    let guard = 0;
    while (this.anims.length && guard++ < 40) {
      const list = this.anims;
      this.anims = [];
      for (const a of list) {
        a.fn(1);
        a.done?.();
      }
    }
  }

  private animateView(to: View, ms = 520, done?: () => void) {
    const from = { ...this.view };
    this.animate('view', ms, sineInOut, (k) => {
      this.view = { z: from.z + (to.z - from.z) * k, y: from.y + (to.y - from.y) * k, dist: from.dist + (to.dist - from.dist) * k };
      this.applyView();
    }, () => {
      this.refreshTier();
      done?.();
    });
  }

  // ── 텍스처 ───────────────────────────────────────────────
  /** 화면에 보이는 크기에 맞춘 해상도. 확대는 지금 보는 쪽에만 반영 */
  private tier(q?: number): number {
    const g = this.rig.dims();
    const hCss = this.host.canvas.clientHeight || 1;
    let dist = this.view.dist;
    if (q !== undefined && this.single && this.focus !== 'spread') {
      const focused = this.focus === 'left' ? 2 * this.spread - 1 : 2 * this.spread;
      if (q !== focused) dist = Math.max(dist, this.fitDist(this.focus));
    }
    const pagePx = (g.pw / (2 * this.tan() * dist)) * hCss * this.host.dpr();
    return this.textures.tierFor(pagePx);
  }

  tex(q: number) {
    return this.textures.get(q, this.tier(q));
  }

  private showSpread(s: number) {
    const L = 2 * s - 1;
    const R = 2 * s;
    this.textures.pin([L, R]);
    this.rig.setPages(this.tex(L), this.tex(R));
    const t = this.tier();
    this.textures.prefetch([R + 1, R + 2, L - 1, L - 2], t);
  }

  private refreshTier() {
    window.clearTimeout(this.tierTimer);
    this.tierTimer = window.setTimeout(() => {
      if (this.phase !== 'reading') return;
      for (const q of [2 * this.spread - 1, 2 * this.spread]) this.textures.prefetch([q], this.tier(q));
    }, 160);
  }

  private emitState() {
    const s = this.spread;
    const visible = this.focus === 'left' ? [2 * s - 1] : this.focus === 'right' ? [2 * s] : [2 * s - 1, 2 * s];
    const page = this.focus === 'left' ? 2 * s - 1 : 2 * s;
    this.host.emit({
      type: 'readingState',
      state: { spread: s, spreads: this.S, focus: this.focus, visible, page: Math.max(-1, Math.min(this.n, page)), pages: this.n, zoom: this.zoom, single: this.single },
    });
  }

  // ── 열기 · 닫기 ───────────────────────────────────────────
  /** 꺼낸 자세(현재 책 위치)에서 펼쳐 읽기 자세로 */
  open(startPage: number | null) {
    const bo = this.bo;
    bo.dropInterior();
    const s0 = startPage != null ? THREE.MathUtils.clamp(spreadOfPage(startPage), 0, this.S - 1) : 0;
    this.spread = s0;
    const frac = this.S > 1 ? s0 / (this.S - 1) : 0;
    this.rig.setLeftFrac(frac);
    this.rig.setMorph(0);
    this.lastSide = startPage != null && startPage % 2 !== 0 ? 'left' : 'right';
    // 처음엔 두 쪽을 보여 준다 (세로 화면도)
    this.focus = 'spread';
    this.view = this.viewFor('spread');
    this.showSpread(s0);
    const p0 = bo.root.position.clone();
    const q0 = bo.root.quaternion.clone();
    const target = this.poseFor(this.view);
    const finish = () => {
      this.phase = 'reading';
      bo.setCoverAngle(Math.PI);
      bo.setReadingMorph(1, frac);
      this.morph = 1;
      this.rig.setMorph(1);
      this.rig.setLeftOnCover(false);
      this.applyView();
      perfMark('read.opened');
      this.host.emit({ type: 'readingOpened' });
      if (this.single) {
        this.animate('focusDelay', 380, (t) => t, () => undefined, () => this.setFocus(this.lastSide, 640));
      } else this.emitState();
    };
    this.animate('open', 1250, (t) => t, (t) => {
      const e = easeInOut(t);
      bo.root.position.lerpVectors(p0, target.pos, e);
      bo.root.quaternion.slerpQuaternions(q0, target.q, e);
      // 표지는 조금 늦게 시작해 먼저 끝나고, 종이 구조는 표지가 반 이상 열린 뒤 펼친 모양으로
      bo.setCoverAngle(Math.PI * easeInOut(smooth(0.08, 0.86, t)));
      this.morph = smooth(0.35, 0.95, t);
      bo.setReadingMorph(this.morph, frac);
      this.rig.setMorph(this.morph);
      this.host.invalidate();
    }, finish);
  }

  /** 덮고 꺼낸 자세로 돌아간다 (다 끝나면 onDone) */
  close(present: { pos: THREE.Vector3; q: THREE.Quaternion }, onDone: () => void) {
    if (this.phase === 'closing' || this.phase === 'closed') return;
    this.finishAll();
    this.queue = [];
    if (this.rig.turn) this.rig.endTurn();
    this.phase = 'closing';
    this.rig.setLeftOnCover(true);
    const bo = this.bo;
    const p0 = bo.root.position.clone();
    const q0 = bo.root.quaternion.clone();
    const frac = this.rig.leftFrac;
    this.animate('close', 1050, (t) => t, (t) => {
      const e = easeInOut(t);
      // 펼친 구조를 먼저 접고 → 표지를 덮는다
      const m = 1 - smooth(0, 0.55, t);
      this.morph = m;
      bo.setReadingMorph(m, frac * m);
      this.rig.setLeftFrac(frac * m);
      this.rig.setMorph(m);
      bo.setCoverAngle(Math.PI * (1 - easeInOut(smooth(0.12, 0.92, t))));
      bo.root.position.lerpVectors(p0, present.pos, e);
      bo.root.quaternion.slerpQuaternions(q0, present.q, e);
      this.host.invalidate();
    }, () => {
      bo.setCoverAngle(0);
      bo.setReadingMorph(0, 0);
      this.phase = 'closed';
      this.host.emit({ type: 'readingClosed' });
      onDone();
    });
  }

  // ── 보기 전환 ────────────────────────────────────────────
  setFocus(f: ReadingFocus, ms = 520) {
    this.focus = f;
    if (f !== 'spread') this.lastSide = f;
    this.animateView(this.viewFor(f), ms, () => this.emitState());
    this.emitState();
  }

  /** 회전 · 크기 변경: 같은 쪽을 계속 본다 */
  onResize() {
    if (this.phase === 'closed') return;
    const wasSingle = this.single;
    this.single = this.aspect() < 0.82;
    if (this.phase !== 'reading') return;
    this.cancel('view');
    if (wasSingle !== this.single) this.focus = this.single ? this.lastSide : 'spread';
    this.view = this.viewFor(this.single ? (this.focus === 'spread' ? this.lastSide : this.focus) : 'spread');
    if (!this.single) this.focus = 'spread';
    this.applyView();
    this.refreshTier();
    this.emitState();
  }

  // ── 넘기기 ───────────────────────────────────────────────
  next() {
    this.enqueue(1);
  }

  prev() {
    this.enqueue(-1);
  }

  goTo(page: number) {
    if (this.phase !== 'reading') return;
    this.queue = [{ to: THREE.MathUtils.clamp(page, -1, this.n) }];
    this.pump();
  }

  private enqueue(a: 1 | -1) {
    if (this.phase !== 'reading') return;
    if (this.queue.length >= 4) return;
    this.queue.push(a);
    this.pump();
  }

  private pump() {
    if (this.busy || this.phase !== 'reading') return;
    const a = this.queue.shift();
    if (a === undefined) return;
    const fast = this.queue.length > 0;
    if (typeof a === 'object') {
      const t = THREE.MathUtils.clamp(spreadOfPage(a.to), 0, this.S - 1);
      const side: 'left' | 'right' = a.to % 2 !== 0 ? 'left' : 'right';
      const afterFocus = () => {
        if (this.single) this.setFocus(side, 420);
        else this.emitState();
      };
      if (t === this.spread) {
        afterFocus();
        this.busy = false;
        this.pump();
        return;
      }
      this.turn(t > this.spread ? 1 : -1, t, false, side);
      return;
    }
    const dir = a;
    if (this.single) {
      const side = this.focus === 'spread' ? this.lastSide : this.focus;
      if (dir === 1 && side === 'left') {
        this.panTo('right', fast);
        return;
      }
      if (dir === -1 && side === 'right') {
        this.panTo('left', fast);
        return;
      }
    }
    const t = this.spread + dir;
    if (t < 0 || t > this.S - 1) {
      this.edge(dir);
      return;
    }
    this.turn(dir, t, fast, dir === 1 ? 'left' : 'right');
  }

  private panTo(side: 'left' | 'right', fast: boolean) {
    this.busy = true;
    this.focus = side;
    this.lastSide = side;
    this.emitState();
    this.animateView(this.viewFor(side), fast ? 260 : 420, () => {
      this.busy = false;
      this.pump();
    });
  }

  private edge(dir: 1 | -1) {
    this.host.emit({ type: 'readingEdge', dir });
    // 살짝 밀렸다 돌아오는 느낌 (끝이라는 신호)
    const base = { ...this.view };
    this.busy = true;
    const amp = this.rig.dims().pw * 0.025 * -dir;
    this.animate('view', 300, (t) => t, (k) => {
      this.view = { ...base, z: base.z + amp * Math.sin(k * Math.PI) };
      this.applyView();
    }, () => {
      this.view = base;
      this.applyView();
      this.busy = false;
      this.pump();
    });
  }

  /** 낱장 하나를 넘긴다 (목표 펼침면이 멀면 한 장으로 건너뛰기) */
  private turn(dir: 1 | -1, target: number, fast: boolean, afterSide: 'left' | 'right') {
    this.busy = true;
    perfSpan('turn.textures', () => this.beginTurnTextures(dir, target, 0.35));
    perfSpan('turn.emit', () => this.host.emit({ type: 'readingTurn', dir }));
    const from = this.rig.turn!.theta;
    const to = dir === 1 ? Math.PI : 0;
    if (this.single) {
      // 넘기는 동안 시선이 반대쪽 쪽으로 따라간다
      this.focus = afterSide;
      this.lastSide = afterSide;
    }
    const ms = fast ? 430 : 760;
    let viewStarted = false;
    this.animate('turn', ms, sineInOut, (k) => {
      this.rig.setTheta(from + (to - from) * k);
      if (this.single && !viewStarted && k > 0.25) {
        viewStarted = true;
        // 다음 펼침면 기준 위치는 넘긴 뒤 높이가 바뀌므로 넘기는 동안은 현재 기준으로 근사
        this.animateView(this.viewFor(afterSide), ms * 0.8);
      }
      this.host.invalidate();
    }, () => this.completeTurn(target, afterSide));
  }

  private beginTurnTextures(dir: 1 | -1, target: number, v0: number) {
    const s = this.spread;
    const tier = this.tier();
    let front: number;
    let back: number;
    let under: number;
    if (dir === 1) {
      front = 2 * s;
      back = 2 * target - 1;
      under = 2 * target;
    } else {
      front = 2 * target;
      back = 2 * s - 1;
      under = 2 * target - 1;
    }
    const pin = [2 * s - 1, 2 * s, front, back, under];
    this.textures.pin(pin);
    const tf = this.textures.get(front, tier);
    const tb = this.textures.get(back, tier);
    const tu = this.textures.get(under, tier);
    this.rig.startTurn(dir, tf, tb, tu, v0);
  }

  private completeTurn(target: number, afterSide: 'left' | 'right') {
    this.rig.endTurn();
    this.spread = target;
    const frac = this.S > 1 ? target / (this.S - 1) : 0;
    this.rig.setLeftFrac(frac);
    this.bo.setReadingMorph(1, frac);
    this.showSpread(target);
    if (this.single) {
      this.focus = afterSide;
      // 종이 높이가 바뀐 만큼만 이어서 보정
      this.cancel('view');
      const v = this.viewFor(afterSide);
      v.dist = this.view.dist > v.dist * 1.05 ? this.view.dist : v.dist;
      this.view = v;
    } else {
      this.focus = 'spread';
      const v = this.viewFor('spread');
      if (this.zoom > 1.05) v.dist = this.view.dist;
      this.view = this.zoom > 1.05 ? { ...this.view } : v;
    }
    this.applyView();
    this.busy = false;
    this.emitState();
    this.pump();
  }

  // ── 입력 ─────────────────────────────────────────────────
  private ndc(x: number, y: number) {
    const r = this.host.canvas.getBoundingClientRect();
    return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  }

  private pageUnder(x: number, y: number) {
    this.bo.root.updateMatrixWorld(true);
    this.raycaster.setFromCamera(this.ndc(x, y), this.host.camera);
    return this.rig.pageAt(this.raycaster);
  }

  pointerDown(e: PointerEvent) {
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });
    if (this.phase !== 'reading') return;
    if (this.ptrs.size === 2) {
      this.cancelDrag();
      const [a, b] = [...this.ptrs.values()];
      this.gesture = 'pinch';
      this.cancel('view');
      this.pinch = { span: Math.hypot(a.x - b.x, a.y - b.y), dist: this.view.dist, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      return;
    }
    if (this.ptrs.size === 1) this.gesture = 'pending';
  }

  pointerMove(e: PointerEvent) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.phase !== 'reading') return;
    const hCss = this.host.canvas.clientHeight || 1;
    if (this.gesture === 'pinch' && this.pinch && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()];
      const span = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const fit = this.fitDist(this.baseFocus());
      const d0 = this.view.dist;
      const d1 = THREE.MathUtils.clamp((this.pinch.dist * this.pinch.span) / Math.max(20, span), fit / 4, fit * 1.05);
      const w0 = (2 * this.tan() * d0) / hCss;
      const w1 = (2 * this.tan() * d1) / hCss;
      const r = this.host.canvas.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      // 손가락 사이 지점이 고정되도록 + 두 손가락 이동만큼 이동
      this.view.z += -(mx - cx) * (w0 - w1) + (mx - this.pinch.mx) * w1;
      this.view.y += -(my - cy) * (w0 - w1) + (my - this.pinch.my) * w1;
      this.view.dist = d1;
      this.pinch.mx = mx;
      this.pinch.my = my;
      this.clampView();
      this.applyView();
      return;
    }
    if (this.ptrs.size !== 1) return;
    const tdx = e.clientX - p.sx;
    const tdy = e.clientY - p.sy;
    if (this.gesture === 'pending' && Math.hypot(tdx, tdy) > 9) {
      if (this.zoom > 1.08) this.gesture = 'pan';
      else if (Math.abs(tdx) > Math.abs(tdy) * 1.1) this.startDrag(tdx < 0 ? 1 : -1, p.sx, p.sy);
      else this.gesture = 'swipe';
    }
    if (this.gesture === 'pan') {
      const w = (2 * this.tan() * this.view.dist) / hCss;
      this.view.z += dx * w;
      this.view.y += dy * w;
      this.clampView();
      this.applyView();
    } else if (this.gesture === 'turn' && this.drag) {
      const now = performance.now();
      const dt = Math.max(1, now - this.drag.lastT);
      this.drag.vx = this.drag.vx * 0.6 + ((e.clientX - this.drag.lastX) / dt) * 0.4;
      this.drag.lastX = e.clientX;
      this.drag.lastT = now;
      const span = this.pageScreenW() * 1.45;
      const prog = THREE.MathUtils.clamp((this.drag.dir === 1 ? this.drag.startX - e.clientX : e.clientX - this.drag.startX) / span, 0, 1);
      this.drag.p = prog;
      this.rig.setTheta(this.drag.dir === 1 ? Math.PI * prog : Math.PI * (1 - prog));
      this.host.invalidate();
    }
  }

  pointerUp(e: PointerEvent) {
    const p = this.ptrs.get(e.pointerId);
    this.ptrs.delete(e.pointerId);
    if (this.phase !== 'reading' || !p) {
      if (this.ptrs.size === 0) this.gesture = null;
      return;
    }
    if (this.gesture === 'pinch') {
      if (this.ptrs.size === 0) {
        this.gesture = null;
        this.pinch = null;
        if (this.zoom < 1.1) this.animateView(this.viewFor(this.baseFocus()), 300);
        else this.refreshTier();
        this.emitState();
      }
      return;
    }
    const g = this.gesture;
    this.gesture = null;
    if (g === 'turn') {
      this.releaseDrag();
      return;
    }
    if (g === 'swipe' || g === 'pan') {
      if (g === 'swipe') {
        const tdx = e.clientX - p.sx;
        if (Math.abs(tdx) > 50) {
          if (tdx < 0) this.next();
          else this.prev();
        }
      }
      if (g === 'pan') this.refreshTier();
      return;
    }
    if (performance.now() - p.t < 450 && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 10) this.tap(e.clientX, e.clientY);
  }

  private pageScreenW() {
    const g = this.rig.dims();
    const hCss = this.host.canvas.clientHeight || 1;
    return (g.pw / (2 * this.tan() * this.view.dist)) * hCss;
  }

  private startDrag(dir: 1 | -1, sx: number, sy: number) {
    // 세로 한 쪽 보기에서 왼쪽 쪽을 보는 중 '다음' = 오른쪽 쪽으로 이동 (넘기지 않음)
    const side = this.single ? (this.focus === 'spread' ? this.lastSide : this.focus) : null;
    if (this.busy || (side === 'left' && dir === 1) || (side === 'right' && dir === -1)) {
      this.gesture = 'swipe';
      return;
    }
    const target = this.spread + dir;
    if (target < 0 || target > this.S - 1) {
      this.gesture = 'swipe';
      return;
    }
    const hit = this.pageUnder(sx, sy);
    const v0 = hit ? hit.v : 0.5;
    this.busy = true;
    this.gesture = 'turn';
    this.beginTurnTextures(dir, target, v0);
    this.host.emit({ type: 'readingTurn', dir });
    this.drag = { dir, p: 0, vx: 0, lastX: sx, lastT: performance.now(), startX: sx, v0, target };
  }

  private releaseDrag() {
    const d = this.drag;
    this.drag = null;
    if (!d || !this.rig.turn) {
      this.busy = false;
      return;
    }
    const fling = d.dir === 1 ? -d.vx : d.vx;
    const commit = d.p > 0.38 || fling > 0.35;
    const from = this.rig.turn.theta;
    const to = commit ? (d.dir === 1 ? Math.PI : 0) : d.dir === 1 ? 0 : Math.PI;
    const rest = Math.abs(to - from) / Math.PI;
    const afterSide: 'left' | 'right' = d.dir === 1 ? 'left' : 'right';
    if (commit && this.single) {
      this.focus = afterSide;
      this.lastSide = afterSide;
      this.animateView(this.viewFor(afterSide), 520);
    }
    this.animate('turn', 160 + 520 * rest, easeOut, (k) => {
      this.rig.setTheta(from + (to - from) * k);
      this.host.invalidate();
    }, () => {
      if (commit) this.completeTurn(d.target, afterSide);
      else {
        this.rig.endTurn();
        this.showSpread(this.spread);
        this.busy = false;
        this.pump();
      }
    });
  }

  private cancelDrag() {
    if (this.gesture === 'turn' && this.drag) this.releaseDrag();
  }

  private clampView() {
    const g = this.rig.dims();
    const fit = this.fitDist(this.baseFocus());
    this.view.dist = THREE.MathUtils.clamp(this.view.dist, fit / 4, fit * 1.05);
    const zMin = g.zf;
    const zMax = 2 * g.zs - g.zf;
    const hCss = this.host.canvas.clientHeight || 1;
    const wpp = (2 * this.tan() * this.view.dist) / hCss;
    const halfW = ((this.host.canvas.clientWidth || 1) / 2) * wpp;
    const halfH = (hCss / 2) * wpp;
    const yMin = g.yC - g.ph / 2;
    const yMax = g.yC + g.ph / 2;
    // 보이는 폭이 내용보다 넓으면 가운데, 아니면 내용 밖으로 못 나가게
    if (zMax - zMin <= halfW * 2) this.view.z = (zMin + zMax) / 2;
    else this.view.z = THREE.MathUtils.clamp(this.view.z, zMin + halfW, zMax - halfW);
    if (yMax - yMin <= halfH * 2) this.view.y = g.yC;
    else this.view.y = THREE.MathUtils.clamp(this.view.y, yMin + halfH, yMax - halfH);
    // 한 쪽 보기: 확대가 풀리면 보고 있는 쪽을 따라감
    if (this.single) {
      const side = this.view.z > g.zs ? 'left' : 'right';
      if (side !== this.lastSide && this.zoom > 1.1) {
        this.lastSide = side;
        this.focus = side;
        this.emitState();
      }
    }
  }

  private tap(x: number, y: number) {
    const hit = this.pageUnder(x, y);
    if (hit) {
      const q = hit.side === 'right' ? 2 * this.spread : 2 * this.spread - 1;
      const page = this.input.book.pages[q];
      if (page) {
        const px = hit.u * this.input.book.pageW;
        const py = (1 - hit.v) * this.input.book.pageH;
        const h = page.hits.find((it) => px >= it.x - 8 && px <= it.x + it.w + 8 && py >= it.y - 8 && py <= it.y + it.h + 8);
        if (h) {
          this.host.emit({ type: 'readingHit', hit: h, page: q });
          return;
        }
      }
    }
    const r = this.host.canvas.getBoundingClientRect();
    const fx = (x - r.left) / r.width;
    if (this.single || this.zoom > 1.08) {
      if (fx > 0.64) this.next();
      else if (fx < 0.36) this.prev();
      else this.host.emit({ type: 'readingChrome' });
      return;
    }
    if (!hit) {
      this.host.emit({ type: 'readingChrome' });
      return;
    }
    // 두 쪽 보기: 책등 가까이(안쪽 12%)는 메뉴 토글, 나머지는 넘기기
    const inner = hit.side === 'right' ? hit.u < 0.12 : hit.u > 0.88;
    if (inner) this.host.emit({ type: 'readingChrome' });
    else if (hit.side === 'right') this.next();
    else this.prev();
  }

  wheel(e: WheelEvent) {
    if (this.phase !== 'reading') return;
    if (e.ctrlKey) {
      const fit = this.fitDist(this.baseFocus());
      this.cancel('view');
      this.view.dist = THREE.MathUtils.clamp(this.view.dist * (1 + e.deltaY * 0.006), fit / 4, fit * 1.05);
      this.clampView();
      this.applyView();
      this.refreshTier();
      return;
    }
    if (this.zoom > 1.08) {
      const hCss = this.host.canvas.clientHeight || 1;
      const w = (2 * this.tan() * this.view.dist) / hCss;
      this.view.y += e.deltaY * w * 0.6;
      this.view.z -= e.deltaX * w * 0.6;
      this.clampView();
      this.applyView();
      return;
    }
    const now = performance.now();
    if (now - this.wheelAt > 260) this.wheelAcc = 0;
    this.wheelAt = now;
    this.wheelAcc += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(this.wheelAcc) > 60) {
      if (this.wheelAcc > 0) this.next();
      else this.prev();
      this.wheelAcc = -Math.sign(this.wheelAcc) * 400; // 한 번의 휠 동작에 한 장
    }
  }

  setZoom(z: number) {
    if (this.phase !== 'reading') return;
    const v = this.viewFor(this.baseFocus());
    v.dist /= Math.max(1, z);
    this.animateView(v, 360, () => this.emitState());
  }

  /** 테스트·스크린샷: 넘기는 중간 장면을 고정 (θ 0..π) */
  holdTurn(dir: 1 | -1, theta: number, v0 = 0.35) {
    if (this.phase !== 'reading') return false;
    const target = this.spread + dir;
    if (target < 0 || target > this.S - 1) return false;
    if (!this.rig.turn) this.beginTurnTextures(dir, target, v0);
    this.rig.setTheta(theta, v0);
    this.host.invalidate();
    return true;
  }

  releaseHold() {
    if (!this.rig.turn) return;
    this.rig.endTurn();
    this.showSpread(this.spread);
    this.host.invalidate();
  }

  stats() {
    return { spread: this.spread, spreads: this.S, pages: this.n, ...this.textures.stats(), zoom: +this.zoom.toFixed(2), focus: this.focus, single: this.single, busy: this.busy, queue: this.queue.length };
  }

  dispose() {
    window.clearTimeout(this.tierTimer);
    this.anims = [];
    this.rig.dispose();
    this.textures.dispose();
    this.input.photos.clear();
  }
}
