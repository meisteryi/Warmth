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

export class Stage3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly canvas: HTMLCanvasElement;
  tier: QualityTier;
  private frameFns = new Set<FrameFn>();
  private raf = 0;
  private last = 0;
  private activeUntil = 0;
  private holds = 0;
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
    this.controls.addEventListener('start', () => this.wake(2000));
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
    // 세로 화면에서는 시야를 넓혀 우주선 전체가 들어오게
    this.camera.fov = w / h < 0.8 ? 42 : 34;
    this.camera.updateProjectionMatrix();
    this.wake(300);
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

  onFrame(fn: FrameFn): () => void {
    this.frameFns.add(fn);
    return () => this.frameFns.delete(fn);
  }

  flyTo(pos: THREE.Vector3, target: THREE.Vector3, dur = 1.2, fov?: number, done?: () => void) {
    const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    this.tween = {
      from: { p: this.camera.position.clone(), t: this.controls.target.clone(), fov: this.camera.fov },
      to: { p: pos.clone(), t: target.clone(), fov: fov ?? this.camera.fov },
      t0: performance.now(),
      dur: dur * 1000,
      ease,
      done,
    };
    this.wake(dur * 1000 + 300);
  }

  cancelFly() {
    this.tween = null;
  }

  private loop = (now: number) => {
    if (this.disposed || this.lost) return;
    this.raf = requestAnimationFrame(this.loop);
    const rawDt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const active = this.holds > 0 || now < this.activeUntil || !!this.tween;
    if (!active) return;
    const dt = rawDt * this.timeScale;
    if (this.tween) {
      const tw = this.tween;
      const u = Math.min(1, (now - tw.t0) / tw.dur);
      const k = tw.ease(u) as number;
      this.camera.position.lerpVectors(tw.from.p, tw.to.p, k);
      this.controls.target.lerpVectors(tw.from.t, tw.to.t, k);
      this.camera.fov = tw.from.fov + (tw.to.fov - tw.from.fov) * k;
      this.camera.updateProjectionMatrix();
      if (u >= 1) {
        this.tween = null;
        tw.done?.();
      }
    }
    this.controls.update();
    for (const fn of this.frameFns) fn(dt, now / 1000);
    const t0 = performance.now();
    this.renderer.render(this.scene, this.camera);
    this.adapt(rawDt * 1000, performance.now() - t0);
  };

  private adapt(frameMs: number, _renderMs: number) {
    this.emaMs = this.emaMs * 0.92 + frameMs * 0.08;
    this.fpsAcc.frames++;
    this.fpsAcc.time += frameMs;
    if (this.fpsAcc.time > 500) {
      this.fpsAcc.fps = (this.fpsAcc.frames * 1000) / this.fpsAcc.time;
      this.fpsAcc.frames = 0;
      this.fpsAcc.time = 0;
    }
    // 30fps 아래로 떨어지면 해상도를 낮추고, 여유가 생기면 천천히 되돌린다 (품질 우선)
    if (this.emaMs > 30) {
      this.slowFor += frameMs;
      this.fastFor = 0;
    } else if (this.emaMs < 17.5) {
      this.fastFor += frameMs;
      this.slowFor = 0;
    } else {
      this.slowFor = Math.max(0, this.slowFor - frameMs);
      this.fastFor = Math.max(0, this.fastFor - frameMs);
    }
    if (this.slowFor > 1200 && this.dpr > this.dprMin) {
      this.setDpr(Math.max(this.dprMin, this.dpr - 0.15));
      this.slowFor = 0;
    } else if (this.fastFor > 4000 && this.dpr < this.dprMax) {
      this.setDpr(Math.min(this.dprMax, this.dpr + 0.1));
      this.fastFor = 0;
    }
  }

  setDpr(d: number) {
    this.dpr = d;
    this.renderer.setPixelRatio(d);
    this.resize();
  }

  setTier(t: QualityTier) {
    this.tier = t;
    const dev = Math.min(window.devicePixelRatio || 1, 3);
    this.dprMax = t === 'high' ? Math.min(dev, 2) : t === 'mid' ? Math.min(dev, 1.6) : Math.min(dev, 1.1);
    this.dprMin = t === 'low' ? 0.75 : 1;
    this.renderer.shadowMap.enabled = t === 'high';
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
    this.frameFns.clear();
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
