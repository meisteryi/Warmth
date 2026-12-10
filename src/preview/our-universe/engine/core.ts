/**
 * 우리의 우주 — 3D 렌더러 코어
 * - 품질 등급(high/mid/low) + 프레임 시간 기반 adaptive DPR
 * - 유휴 시 렌더 생략(배터리), 애니메이션·입력 시 즉시 재개
 * - WebGL context loss/restore 대응, 화면 이탈 시 GPU 자원 정리
 * - 성능 계측: FPS, draw call, 삼각형, 메모리, 로딩 시간
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type QualityTier = 'high' | 'mid' | 'low';

export interface PerfStats {
  fps: number;
  frameMs: number;
  dpr: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  jsHeapMB: number | null;
  tier: QualityTier;
  loads: Record<string, number>;
  /** 최근 프레임 시간 분포 (렌더된 프레임만) */
  frames: FrameReport;
}

export interface FrameReport {
  n: number;
  avgMs: number;
  p50: number;
  p95: number;
  p99: number;
  /** 1% low fps = 하위 1% 프레임 시간 평균의 역수 */
  low1Fps: number;
  /** 33ms(30fps) 초과 프레임 수 */
  long33: number;
  /** 50ms 초과 */
  long50: number;
  /** 입력(제스처·궤도 조작) 중 프레임만 따로 */
  interact: { n: number; p95: number; low1Fps: number };
  dprChanges: number;
}

/** 프레임 시간 기록기 — 고정 크기 링버퍼 (메모리 증가 없음) */
class FrameLog {
  private buf = new Float32Array(1800);
  private inter = new Uint8Array(1800);
  private i = 0;
  private n = 0;
  dprChanges = 0;
  push(ms: number, interacting: boolean) {
    this.buf[this.i] = ms;
    this.inter[this.i] = interacting ? 1 : 0;
    this.i = (this.i + 1) % this.buf.length;
    this.n = Math.min(this.buf.length, this.n + 1);
  }
  reset() {
    this.i = 0;
    this.n = 0;
    this.dprChanges = 0;
  }
  private summarize(arr: number[]) {
    if (!arr.length) return { p50: 0, p95: 0, p99: 0, low1Fps: 0, avg: 0 };
    const s = [...arr].sort((a, b) => a - b);
    const q = (x: number) => s[Math.min(s.length - 1, Math.floor(x * (s.length - 1)))];
    const worst = s.slice(Math.floor(s.length * 0.99));
    const wAvg = worst.reduce((a, b) => a + b, 0) / Math.max(1, worst.length);
    return { p50: q(0.5), p95: q(0.95), p99: q(0.99), low1Fps: wAvg > 0 ? 1000 / wAvg : 0, avg: s.reduce((a, b) => a + b, 0) / s.length };
  }
  report(): FrameReport {
    const all: number[] = [];
    const inter: number[] = [];
    for (let k = 0; k < this.n; k++) {
      all.push(this.buf[k]);
      if (this.inter[k]) inter.push(this.buf[k]);
    }
    const a = this.summarize(all);
    const b = this.summarize(inter);
    const r1 = (x: number) => Math.round(x * 10) / 10;
    return {
      n: all.length,
      avgMs: r1(a.avg),
      p50: r1(a.p50),
      p95: r1(a.p95),
      p99: r1(a.p99),
      low1Fps: Math.round(a.low1Fps),
      long33: all.filter((x) => x > 33.4).length,
      long50: all.filter((x) => x > 50).length,
      interact: { n: inter.length, p95: r1(b.p95), low1Fps: Math.round(b.low1Fps) },
      dprChanges: this.dprChanges,
    };
  }
}

export function detectTier(): QualityTier {
  if (typeof window === 'undefined') return 'mid';
  const q = new URLSearchParams(window.location.search).get('quality');
  if (q === 'high' || q === 'mid' || q === 'low') return q;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency || 4;
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (mem !== undefined && mem <= 2) return 'low';
  if (cores <= 2) return 'low';
  // 아이폰: GPU 는 우수하지만 메모리·발열을 고려해 mid 에서 시작 → adaptive 로 상향
  if (isIOS) return 'mid';
  return cores >= 8 ? 'high' : 'mid';
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

type FrameFn = (dt: number, t: number) => void;

/**
 * 프레임 갱신 순서 (값이 작을수록 먼저). 한 프레임 안에서 '쓰는 쪽 → 읽는 쪽' 순서를 고정해
 * 같은 변환을 두 곳에서 다른 시점에 덮어써 생기던 1프레임 어긋남(떨림)을 없앤다.
 *  INPUT    : 제스처 입력 → 진행도(스무딩) → 부품 위치
 *  DIRECT   : 디렉터 트윈·타이머 (연출 값)
 *  FOLLOW   : 로봇팔 목표·카메라 추적 등 '다른 물체를 따라가는' 갱신
 *  SIM      : 우주선 pivot · 로봇팔 관절 · 효과 입자 (최종 변환 확정)
 *  VIEW     : 카메라 흔들림·배경 추적 (렌더 직전)
 */
export const ORDER = { INPUT: -30, DIRECT: -20, FOLLOW: -10, SIM: 0, VIEW: 10 } as const;

export class Stage3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly canvas: HTMLCanvasElement;
  tier: QualityTier;
  private frameFns: { fn: FrameFn; order: number; seq: number }[] = [];
  private seq = 0;
  readonly frameLog = new FrameLog();
  /** 사용자 입력 중(제스처·궤도 조작) — DPR 상향을 미루고 프레임 통계를 따로 집계 */
  interacting = 0;
  private orbiting = false;
  private lastDprChange = 0;
  /** 연출 중에는 궤도 조작을 끈다 (자동 카메라와 손 조작이 서로 덮어쓰지 않게) */
  private directed = 0;
  /** 화면 위·아래 UI 가 차지하는 높이(CSS px) — 피사체를 가운데 '보이는 영역'에 맞춘다 */
  safe = { top: 0, bottom: 0 };
  /** 세로/가로 기본 시야각. 연출이 바꾼 시야각은 resize 로 덮어쓰지 않는다 */
  baseFov = 42;
  private fovOverride: number | null = null;
  private raf = 0;
  private last = 0;
  private activeUntil = 0;
  private holds = 0;
  /** 배경 애니메이션 전용 유지(지속 우주 환경) — 입력·연출이 없으면 30fps 로 절약 */
  private ambient = 0;
  private lastRender = 0;
  private dprMax: number;
  private dprMin: number;
  private dpr: number;
  private emaMs = 16.7;
  private slowFor = 0;
  private fastFor = 0;
  private fpsAcc = { frames: 0, time: 0, fps: 60 };
  private disposed = false;
  lost = false;
  timeScale = 1;
  readonly loads: Record<string, number> = {};
  onContextLost?: () => void;
  onContextRestored?: () => void;
  private ro?: ResizeObserver;
  private tween: null | { from: { p: THREE.Vector3; t: THREE.Vector3; fov: number }; to: { p: THREE.Vector3; t: THREE.Vector3; fov: number }; t0: number; dur: number; ease: (x: number) => void | number; done?: () => void } = null;

  constructor(private host: HTMLElement, tier: QualityTier) {
    this.tier = tier;
    const dev = Math.min(window.devicePixelRatio || 1, 3);
    this.dprMax = tier === 'high' ? Math.min(dev, 2) : tier === 'mid' ? Math.min(dev, 1.6) : Math.min(dev, 1.1);
    this.dprMin = tier === 'low' ? 0.75 : 1;
    this.dpr = this.dprMax;
    this.renderer = new THREE.WebGLRenderer({
      antialias: tier !== 'low',
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = tier === 'high';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    // 3D 조작과 페이지 스크롤 충돌 방지 — 캔버스 위 제스처는 전부 3D 가 처리
    this.canvas.style.touchAction = 'none';
    this.canvas.setAttribute('aria-label', '우주선 3D 화면');
    host.appendChild(this.canvas);

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.05, 400);
    this.camera.position.set(0, 2.4, 9);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 0.8;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 8.2;
    this.controls.minPolarAngle = 0.2;
    this.controls.maxPolarAngle = Math.PI * 0.53;
    this.controls.target.set(0, 2.2, 0);
    this.controls.addEventListener('start', () => {
      this.wake(2000);
      this.orbiting = true;
      // 사용자가 화면을 잡으면 진행 중인 자동 카메라 이동은 그 자리에서 멈춘다 (서로 싸우지 않게)
      if (this.tween && this.directed === 0) this.tween = null;
    });
    this.controls.addEventListener('end', () => (this.orbiting = false));
    this.controls.addEventListener('change', () => this.wake(600));

    this.canvas.addEventListener('webglcontextlost', this.handleLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleRestored, false);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    document.addEventListener('visibilitychange', this.handleVisibility);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  private handleLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    cancelAnimationFrame(this.raf);
    this.onContextLost?.();
  };

  private handleRestored = () => {
    this.lost = false;
    this.onContextRestored?.();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    this.wake(1000);
  };

  private handleVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
    } else if (!this.disposed && !this.lost) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.loop);
      this.wake(800);
    }
  };

  resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // 세로 화면에서는 시야를 넓혀 우주선 전체가 들어오게.
    // 이전에는 DPR 이 바뀔 때마다 여기서 fov 를 42/34 로 되돌려 조종석(70°)·연출 시야각이 튀었다.
    this.baseFov = w / h < 0.8 ? 42 : 34;
    if (this.fovOverride === null && !this.tween) this.camera.fov = this.baseFov;
    this.applyView();
    this.wake(300);
  }

  /** 시야각 지정 (null = 화면 비율 기본값) */
  setFov(fov: number | null) {
    this.fovOverride = fov;
    this.camera.fov = fov ?? this.baseFov;
    this.applyView();
  }

  setSafeInsets(top: number, bottom: number) {
    if (Math.abs(top - this.safe.top) < 1 && Math.abs(bottom - this.safe.bottom) < 1) return;
    this.safe = { top, bottom };
    this.applyView();
    this.wake(300);
  }

  /** 투영 중심을 UI 사이 '보이는 영역'의 가운데로 (setViewOffset) — 제스처 투영도 같은 행렬을 쓴다 */
  applyView() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const shift = Math.round((this.safe.bottom - this.safe.top) / 2);
    if (shift !== 0) this.camera.setViewOffset(w, h, 0, shift, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /** 보이는 영역의 세로 비율 (0..1) */
  get usableFrac() {
    const h = Math.max(1, this.host.clientHeight);
    return Math.max(0.35, (h - this.safe.top - this.safe.bottom) / h);
  }

  /** 연출 구간: 궤도 조작 비활성 (해제 함수 반환) */
  direct(): () => void {
    this.directed++;
    this.controls.enabled = false;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.directed = Math.max(0, this.directed - 1);
      if (this.directed === 0) this.controls.enabled = true;
    };
  }
  get isDirected() {
    return this.directed > 0;
  }

  /** ms 동안 매 프레임 렌더 (입력·애니메이션) */
  wake(ms = 1000) {
    this.activeUntil = Math.max(this.activeUntil, performance.now() + ms);
  }

  /** 지속 애니메이션 동안 유휴 절약을 끈다 (해제 함수 반환) */
  hold(): () => void {
    this.holds++;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.holds--;
        this.wake(300);
      }
    };
  }

  ambientHold(): () => void {
    this.ambient++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.ambient--;
    };
  }

  onFrame(fn: FrameFn, order: number = ORDER.FOLLOW): () => void {
    const e = { fn, order, seq: this.seq++ };
    this.frameFns.push(e);
    this.frameFns.sort((a, b) => a.order - b.order || a.seq - b.seq);
    return () => {
      const i = this.frameFns.indexOf(e);
      if (i >= 0) this.frameFns.splice(i, 1);
    };
  }

  /**
   * 카메라 이동. 위치를 직선 보간하면 우주선을 관통하거나 기둥을 스치므로
   * 대상 기준 구면 보간(방향 slerp + 거리 보간)으로 '둘러 가는' 경로를 만든다.
   * fov 생략 = 현재 시야각 유지(연출이 정한 값이 있으면 그대로), null = 기본값으로 복귀.
   */
  flyTo(pos: THREE.Vector3, target: THREE.Vector3, dur = 1.2, fov?: number | null, done?: () => void) {
    const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    if (fov !== undefined) this.fovOverride = fov;
    const toFov = fov === undefined ? this.camera.fov : (fov ?? this.baseFov);
    this.tween = {
      from: { p: this.camera.position.clone(), t: this.controls.target.clone(), fov: this.camera.fov },
      to: { p: pos.clone(), t: target.clone(), fov: toFov },
      t0: performance.now(),
      dur: Math.max(1, dur * 1000),
      ease,
      done,
    };
    this.wake(dur * 1000 + 300);
  }

  /** 카메라 이동 경로의 한 점 (경로 가림 검사용, 실제 보간과 같은 식) */
  static pathPoint(fromP: THREE.Vector3, fromT: THREE.Vector3, toP: THREE.Vector3, toT: THREE.Vector3, k: number, out = new THREE.Vector3()) {
    const t = new THREE.Vector3().lerpVectors(fromT, toT, k);
    const a = fromP.clone().sub(fromT);
    const b = toP.clone().sub(toT);
    const ra = a.length();
    const rb = b.length();
    if (ra < 1e-4 || rb < 1e-4) return out.lerpVectors(fromP, toP, k);
    a.divideScalar(ra);
    b.divideScalar(rb);
    const q = new THREE.Quaternion().setFromUnitVectors(a, b);
    const qk = new THREE.Quaternion().slerp(q, k);
    return out.copy(a).applyQuaternion(qk).multiplyScalar(ra + (rb - ra) * k).add(t);
  }

  get flying() {
    return !!this.tween;
  }

  cancelFly() {
    this.tween = null;
  }

  private loop = (now: number) => {
    if (this.disposed || this.lost) return;
    this.raf = requestAnimationFrame(this.loop);
    const rawDt = Math.min(0.1, (now - this.last) / 1000);
    const busy = this.holds > 0 || now < this.activeUntil || !!this.tween;
    const active = busy || this.ambient > 0;
    if (!active) {
      this.wasActive = false;
      this.last = now;
      return;
    }
    if (!busy && now - this.lastRender < 30) return;
    this.last = now;
    // 배경만 도는 프레임은 간격이 의도적으로 길어 통계에서 뺀다
    if (!busy) this.wasActive = false;
    this.lastRender = now;
    const dt = rawDt * this.timeScale;
    if (this.tween) {
      const tw = this.tween;
      const u = Math.min(1, (now - tw.t0) / tw.dur);
      const k = tw.ease(u) as number;
      Stage3D.pathPoint(tw.from.p, tw.from.t, tw.to.p, tw.to.t, k, this.camera.position);
      this.controls.target.lerpVectors(tw.from.t, tw.to.t, k);
      this.camera.fov = tw.from.fov + (tw.to.fov - tw.from.fov) * k;
      this.camera.updateProjectionMatrix();
      if (u >= 1) {
        this.tween = null;
        tw.done?.();
      }
    }
    this.controls.update();
    for (const e of [...this.frameFns]) e.fn(dt, now / 1000);
    const t0 = performance.now();
    this.renderer.render(this.scene, this.camera);
    const inter = this.interacting > 0 || this.orbiting;
    // 직전 프레임이 유휴(렌더 생략)였으면 간격이 길어 통계에서 뺀다
    if (this.wasActive) this.frameLog.push(rawDt * 1000, inter);
    this.wasActive = true;
    this.adapt(rawDt * 1000, performance.now() - t0, inter);
  };
  private wasActive = false;

  private adapt(frameMs: number, _renderMs: number, interacting = false) {
    this.emaMs = this.emaMs * 0.92 + frameMs * 0.08;
    this.fpsAcc.frames++;
    this.fpsAcc.time += frameMs;
    if (this.fpsAcc.time > 500) {
      this.fpsAcc.fps = (this.fpsAcc.frames * 1000) / this.fpsAcc.time;
      this.fpsAcc.frames = 0;
      this.fpsAcc.time = 0;
    }
    // 30fps 아래로 떨어지면 해상도를 낮추고, 여유가 생기면 천천히 되돌린다 (품질 우선).
    // 히스테리시스: 낮춘 직전 해상도에서 다시 느려졌다면 그 아래를 상한으로 고정해 오르내림(캔버스 재할당 끊김)을 막는다.
    // 입력 중에는 해상도를 올리지 않는다 (조작 중 캔버스 재할당 금지).
    const now = performance.now();
    if (this.emaMs > 31) {
      this.slowFor += frameMs;
      this.fastFor = 0;
    } else if (this.emaMs < 17.5) {
      this.fastFor += frameMs;
      this.slowFor = 0;
    } else {
      this.slowFor = Math.max(0, this.slowFor - frameMs);
      this.fastFor = Math.max(0, this.fastFor - frameMs);
    }
    if (this.slowFor > 1500 && this.dpr > this.dprMin) {
      // 방금 올렸다가 바로 느려졌다면 그 단계는 감당 못 하는 것 → 상한을 낮춘다
      if (now - this.lastDprChange < 6000 && this.lastDprDir > 0) this.dprCeil = Math.max(this.dprMin, this.dpr - 0.1);
      this.setDpr(Math.max(this.dprMin, this.dpr - 0.15), -1);
      this.slowFor = 0;
    } else if (!interacting && this.fastFor > 8000 && this.dpr < Math.min(this.dprMax, this.dprCeil) && now - this.lastDprChange > 10000) {
      this.setDpr(Math.min(this.dprMax, this.dprCeil, this.dpr + 0.1), 1);
      this.fastFor = 0;
    }
  }
  private dprCeil = Infinity;
  private lastDprDir = 0;

  setDpr(d: number, dir = 0) {
    if (Math.abs(d - this.dpr) < 1e-3) return;
    this.dpr = d;
    this.lastDprChange = performance.now();
    this.lastDprDir = dir;
    this.frameLog.dprChanges++;
    this.renderer.setPixelRatio(d);
    // 크기만 다시 맞춘다 (시야각·카메라는 건드리지 않음)
    this.renderer.setSize(Math.max(1, this.host.clientWidth), Math.max(1, this.host.clientHeight), false);
    this.wake(300);
  }

  setTier(t: QualityTier) {
    this.tier = t;
    const dev = Math.min(window.devicePixelRatio || 1, 3);
    this.dprMax = t === 'high' ? Math.min(dev, 2) : t === 'mid' ? Math.min(dev, 1.6) : Math.min(dev, 1.1);
    this.dprMin = t === 'low' ? 0.75 : 1;
    this.renderer.shadowMap.enabled = t === 'high';
    this.dprCeil = Infinity;
    this.setDpr(this.dprMax);
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.needsUpdate = true;
    });
  }

  stats(): PerfStats {
    const info = this.renderer.info;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return {
      fps: Math.round(this.fpsAcc.fps),
      frameMs: Math.round(this.emaMs * 10) / 10,
      dpr: Math.round(this.dpr * 100) / 100,
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      jsHeapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null,
      tier: this.tier,
      loads: { ...this.loads },
      frames: this.frameLog.report(),
    };
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.canvas.removeEventListener('webglcontextlost', this.handleLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleRestored);
    this.ro?.disconnect();
    this.controls.dispose();
    disposeTree(this.scene);
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
    this.frameFns.length = 0;
  }
}

/** 장면 그래프의 GPU 자원 해제 (공유 캐시 원본은 건드리지 않도록 clone 된 장면에 사용) */
export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const m of mats) {
      for (const v of Object.values(m)) {
        if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
      }
      m.dispose();
    }
  });
}
