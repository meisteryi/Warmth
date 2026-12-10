/**
 * 빈티지 책장 3D 장면 (Three.js, 프레임은 필요할 때만 그린다)
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { BookModel } from '../types';
import { DESIGN_BY_ID } from '../designs';
import { CASE, layoutYear, layoutGallery, type ShelfLayout, type PlacedBook } from '../layout';
import { Bookcase } from './bookcase';
import { perfAcc, perfAdd, perfMark, perfSpan } from '../perf';
import { BookObject, BookAssets, bookDims, type BookLabels } from './bookMesh';
import { prewarmBases, hasBase, basePoolInfo } from './basePool';
import type { BaseSpec, PaintJob } from './basePaint';
import { paperBaseSpec, pastedownBaseSpec } from './pageRender';
import { setMaxAnisotropy, disposeSharedTextures, getSheetTexture, type TitlePageInfo } from './textures';
import { ReadingSession, type ReadingEvent, type ReadingInput } from './readingSession';
import { TIERS } from './pageTextures';

export type SceneEvent =
  | { type: 'picked'; id: string }
  | { type: 'presented'; id: string }
  | { type: 'opened'; id: string }
  | { type: 'returned'; id: string }
  | { type: 'gathered'; id: string }
  | { type: 'settled'; id: string }
  | { type: 'completionDone' }
  | { type: 'contextLost' }
  | { type: 'readRequest'; id: string }
  /** 3D 장면이 처음 화면에 그려짐 (자리표시 배경을 걷어낸다) */
  | { type: 'shown' }
  | ReadingEvent;

export interface SceneOptions {
  labels: (b: BookModel) => BookLabels;
  titlePage: (b: BookModel) => TitlePageInfo;
  timeScale: () => number;
  reducedMotion: () => boolean;
  onEvent: (e: SceneEvent) => void;
  onBackgroundTap?: () => void;
  /** 읽기 화면에서 위·아래 UI 가 차지하는 높이 (CSS px) */
  readingInsets?: () => { top: number; bottom: number };
  /** 책등 글자 서체 준비 (책을 꽂기 전에만 기다린다) */
  fontsReady?: Promise<unknown>;
}

export interface SceneStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  textureMB: number;
  books: number;
  dpr: number;
  reading: Record<string, unknown> | null;
}

type Ease = (t: number) => number;
const easeInOut: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut: Ease = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack: Ease = (t) => {
  const c1 = 1.2;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

interface Tween {
  start: number;
  dur: number;
  ease: Ease;
  update: (k: number) => void;
  done?: () => void;
  movesBooks?: boolean;
}

const FOV = 32;
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const DISPLAY_TILT = THREE.MathUtils.degToRad(11);

/** 책을 꺼냈을 때 · 읽을 때 뒤 배경: 가운데가 은은히 밝은 따뜻한 어둠 (스탠드 불빛 느낌) */
function backdropTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 118, 10, 128, 128, 182);
  g.addColorStop(0, '#4A3626');
  g.addColorStop(0.55, '#2A1D14');
  g.addColorStop(1, '#130C08');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer | null {
  const configs: THREE.WebGLRendererParameters[] = [
    { canvas, antialias: true, alpha: true, powerPreference: 'high-performance' },
    { canvas, antialias: false, alpha: true, powerPreference: 'default' },
  ];
  for (const c of configs) {
    try {
      return new THREE.WebGLRenderer({ ...c, failIfMajorPerformanceCaveat: false });
    } catch {
      // 다음 설정으로
    }
  }
  return null;
}

export class BookshelfScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 30);
  private envRT: THREE.WebGLRenderTarget | null = null;
  private assets = new BookAssets();
  private bookcase: Bookcase | null = null;
  private layout: ShelfLayout | null = null;
  private books = new Map<string, BookObject>();
  private models: BookModel[] = [];
  private pickables: THREE.Object3D[] = [];
  private tweens: Tween[] = [];
  private raf = 0;
  private needsRender = true;
  private disposed = false;
  private hidden = false;
  private ro: ResizeObserver | null = null;
  private key: THREE.DirectionalLight;
  private dimPlane: THREE.Mesh;
  // 카메라 상태
  private yaw = 0;
  private dist = 3;
  private targetY = 1;
  private distFit = 3;
  private limits = { yMin: 0.5, yMax: 1.5, dMin: 1, dMax: 4 };
  private vel = { yaw: 0, y: 0 };
  // 선택 상태
  state: 'idle' | 'busy' | 'presented' | 'open' | 'completing' | 'reading' = 'idle';
  /** 펼쳐 읽는 중인 책 */
  reading: ReadingSession | null = null;
  private isMobile = false;
  private maxAniso = 4;
  selectedId: string | null = null;
  private turn = 0;
  private turnTarget = 0;
  // 성능 측정
  private frames: number[] = [];
  private lastFrameMs = 0;
  private dpr = 1;
  private pendingReturn = false;
  /** select()의 꺼내기 연출 중 */
  private selecting = false;
  private sheets: { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: SceneOptions
  ) {
    const r = createRenderer(canvas);
    if (!r) throw new Error('WEBGL_UNAVAILABLE');
    this.renderer = r;
    const isMobile = typeof navigator !== 'undefined' && (/iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)));
    this.isMobile = isMobile;
    this.dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 2 : 2);
    r.setPixelRatio(this.dpr);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.02;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;
    setMaxAnisotropy(r.capabilities.getMaxAnisotropy());
    this.maxAniso = Math.min(8, r.capabilities.getMaxAnisotropy());

    // 환경광(반사): 금박·황동이 은은하게 빛나도록
    try {
      const pm = new THREE.PMREMGenerator(r);
      const room = new RoomEnvironment();
      this.envRT = perfSpan('scene.envmap', () => pm.fromScene(room, 0.035));
      room.dispose();
      pm.dispose();
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 0.55;
    } catch {
      // 환경맵 없이도 동작
    }
    this.assets.envIntensity = 1;

    this.scene.add(new THREE.HemisphereLight('#FFF1DC', '#4A3424', 0.55));
    const key = new THREE.DirectionalLight('#FFE2B8', 2.3);
    key.position.set(-1.3, 3.2, 2.6);
    key.castShadow = true;
    key.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.012;
    key.shadow.radius = 3;
    this.scene.add(key, key.target);
    this.key = key;
    const fill = new THREE.DirectionalLight('#E6EEF8', 0.35);
    fill.position.set(2.2, 1.2, 2);
    this.scene.add(fill);

    // 책을 꺼냈을 때 뒤 책장을 은은하게 가라앉히는 막
    const dm = new THREE.MeshBasicMaterial({ color: '#FFFFFF', map: backdropTexture(), transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    this.dimPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), dm);
    this.dimPlane.renderOrder = 5;
    this.dimPlane.visible = false;
    this.scene.add(this.dimPlane);

    this.bindInput();
    this.ro = new ResizeObserver(() => this.resize());
    if (canvas.parentElement) this.ro.observe(canvas.parentElement);
    this.resize();
    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  // ── 데이터 ────────────────────────────────────────────────
  setShelf(params: { books: BookModel[]; completed: BookModel[]; inProgress: BookModel[]; year: number; isCurrentYear: boolean; plateText: string; displayLabel: string | null; intro: boolean }) {
    const layout = layoutYear(params.completed, params.inProgress, { isCurrentYear: params.isCurrentYear, seed: (params.year % 97) / 97 + 0.013 });
    this.build(layout, params.books, params.plateText, params.displayLabel);
    this.fitCamera(true);
    if (params.intro) {
      if (this.compileState === 'done') this.intro();
      else this.introPending = true;
    }
  }

  setGallery(models: BookModel[], plateText: string) {
    this.build(layoutGallery(models), models, plateText, null);
    this.fitCamera(true);
  }

  private build(layout: ShelfLayout, models: BookModel[], plateText: string, displayLabel: string | null) {
    perfSpan(`shelf.build(${models.length})`, () => this.buildRaw(layout, models, plateText, displayLabel));
    this.firstFramePending = true;
  }

  private firstFramePending = false;

  private buildRaw(layout: ShelfLayout, models: BookModel[], plateText: string, displayLabel: string | null) {
    this.clearBooks();
    this.bookcase?.dispose();
    this.layout = layout;
    this.models = models;
    this.bookcase = perfSpan('shelf.bookcase', () => new Bookcase(layout, { plateText, envIntensity: 1, displayLabel }));
    this.scene.add(this.bookcase.group);
    const byId = new Map(models.map((m) => [m.id, m]));
    // 화면에 먼저 보이는 칸(위쪽 줄)부터, 왼쪽에서 오른쪽으로 꽂는다
    const yTop = layout.totalH;
    const entries = layout.books
      .map((pb) => ({ pb, m: byId.get(pb.id) }))
      .filter((e): e is { pb: PlacedBook; m: BookModel } => !!e.m)
      .sort((a, b) => Math.abs(yTop - a.pb.y) - Math.abs(yTop - b.pb.y) || a.pb.x - b.pb.x);
    // 바닥 그림자: 꽂힌 순서대로 하나씩 보이게
    const shadows = entries.map(({ pb, m }) => {
      const D = bookDims(m).D;
      return !pb.display ? { x: pb.x, y: pb.y, z: pb.z, w: m.thickness * 1.9, d: D * 1.05 } : { x: pb.x, y: pb.y, z: pb.z - 0.03, w: D * 1.1, d: m.thickness * 2.4 + 0.05 };
    });
    this.bookcase.setContactShadows(shadows);
    this.bookcase.showContactShadows(0);
    // 재질 바탕은 워커가 미리 (같은 순서로) 계산
    const coverDone = new Set<string>();
    const all: BaseSpec[] = [];
    this.pending = entries.map((e) => {
      const withCovers = !coverDone.has(e.m.designId) && !this.assets.hasSharedCover(DESIGN_BY_ID[e.m.designId]);
      coverDone.add(e.m.designId);
      const specs = BookObject.shelfSpecs(e.m, !!e.pb.display, withCovers);
      all.push(...specs);
      return { ...e, specs, since: 0 };
    });
    this.placedCount = 0;
    this.buildStart = performance.now();
    this.animateArrival = !this.opts.reducedMotion() && this.pending.length > 0;
    void prewarmBases(all).then(() => this.invalidate());
    // 그림자 카메라를 책장에 맞춤
    const sc = this.key.shadow.camera;
    const h = layout.totalH;
    this.key.target.position.set(0, h / 2, 0);
    sc.left = -1.3;
    sc.right = 1.3;
    sc.top = h * 0.7 + 0.4;
    sc.bottom = -h * 0.7 - 0.4;
    sc.near = 0.5;
    sc.far = 9;
    sc.updateProjectionMatrix();
    this.key.position.set(-1.3, h / 2 + 2.4, 2.6);
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  // ── 책을 나눠서 꽂기 (한 프레임에 시간 예산만큼) ──────────────
  private pending: { pb: PlacedBook; m: BookModel; specs: BaseSpec[]; since: number }[] = [];
  private placedCount = 0;
  private buildStart = 0;
  private animateArrival = true;
  private lastShadowAt = 0;
  private heroLRU: string[] = [];

  private createBook(e: { pb: PlacedBook; m: BookModel }, animate: boolean) {
    const { pb, m } = e;
    const bo = perfAcc('book.create', () => new BookObject(m, this.assets, this.opts.labels(m)));
    this.placeHome(bo, pb);
    bo.root.quaternion.copy(bo.home.quaternion);
    if (pb.display) bo.setDetail('display');
    this.scene.add(bo.root);
    this.books.set(m.id, bo);
    this.pickables.push(...bo.meshes);
    this.placedCount++;
    this.bookcase?.showContactShadows(this.placedCount);
    if (animate) {
      // 앞에서 살짝 밀어 넣으며 꽂힌다
      const from = bo.home.position.clone().add(new THREE.Vector3(0, pb.display ? 0.01 : 0.004, pb.display ? 0.07 : 0.09));
      bo.root.position.copy(from);
      this.tween(340, easeOut, (k) => {
        if (this.selectedId === m.id) return;
        bo.root.position.lerpVectors(from, bo.home.position, k);
      });
    } else {
      bo.root.position.copy(bo.home.position);
    }
    return bo;
  }

  /** 셰이더 미리 준비용 본보기 책 (화면에 그리지 않는다 · 진짜 책들이 같은 셰이더를 쓰게 된 뒤 버린다) */
  private warmup: BookObject | null = null;
  private makeWarmupBook(): BookObject | null {
    const e = this.pending.find((x) => !x.pb.display) ?? this.pending[0];
    if (!e) return null;
    const bo = perfAcc('book.warmup', () => new BookObject(e.m, this.assets, this.opts.labels(e.m)));
    this.placeHome(bo, e.pb);
    bo.root.position.copy(bo.home.position);
    bo.root.quaternion.copy(bo.home.quaternion);
    if (e.pb.display) bo.setDetail('display');
    this.scene.add(bo.root);
    this.warmup = bo;
    return bo;
  }

  /** 아직 꽂지 않은 책이 바로 필요할 때 (선택·연출) */
  private ensureBook(id: string): BookObject | null {
    const have = this.books.get(id);
    if (have) return have;
    const i = this.pending.findIndex((e) => e.pb.id === id);
    if (i < 0) return null;
    const [e] = this.pending.splice(i, 1);
    return this.createBook(e, false);
  }

  /** 남은 책을 모두 바로 꽂는다 (테스트·완성 연출) */
  flushBuild() {
    while (this.pending.length) this.createBook(this.pending.shift()!, false);
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  private fontsOk = false;
  private fontsBound: Promise<unknown> | null = null;

  private pumpBuild(now: number) {
    if (!this.pending.length) return;
    if (!this.fontsOk) {
      const f = this.opts.fontsReady;
      if (!f) this.fontsOk = true;
      else {
        if (this.fontsBound !== f) {
          this.fontsBound = f;
          void f.then(() => {
            this.fontsOk = true;
            this.invalidate();
          });
        }
        return;
      }
    }
    const t0 = performance.now();
    // 첫 화면 뒤 프레임마다 약 8ms (60fps 유지)
    const budget = 8;
    const pool = basePoolInfo();
    const noWorkers = pool.disabled || pool.workers === 0;
    while (this.pending.length && performance.now() - t0 < budget) {
      const e = this.pending[0];
      if (!e.since) e.since = now;
      const ready = noWorkers || e.specs.every((sp) => hasBase(sp)) || now - e.since > 1500;
      if (!ready) break;
      this.pending.shift();
      this.createBook(e, this.animateArrival);
    }
    if (!this.pending.length) {
      if (this.warmup) {
        this.warmup.dispose();
        this.warmup = null;
      }
      perfMark('shelf.allBooks');
      perfAdd('shelf.fillMs', performance.now() - this.buildStart);
      this.renderer.shadowMap.needsUpdate = true;
      this.lastShadowAt = now;
    } else if (now - this.lastShadowAt > 300) {
      this.renderer.shadowMap.needsUpdate = true;
      this.lastShadowAt = now;
    }
  }

  /** 꺼낼 책의 고해상도 표지·책등: 워커가 바탕을 만드는 동안 꺼내는 연출은 바로 시작 */
  private prepareHero(bo: BookObject) {
    const id = bo.model.id;
    this.heroLRU = [...this.heroLRU.filter((x) => x !== id), id];
    while (this.heroLRU.length > (this.isMobile ? 2 : 3)) {
      const old = this.heroLRU.shift()!;
      if (old !== this.selectedId) this.books.get(old)?.dropHero();
    }
    const pool = basePoolInfo();
    if (bo.hasHero() || pool.disabled) {
      perfSpan('select.heroTex', () => bo.setDetail('hero'));
      return;
    }
    const t0 = performance.now();
    void prewarmBases(BookObject.heroSpecs(bo.model), true).then(() => {
      perfAdd('select.heroWait', performance.now() - t0);
      if (this.disposed || this.books.get(id) !== bo || this.selectedId !== id) return;
      if (this.state === 'idle') return;
      perfSpan('select.heroTex', () => bo.setDetail('hero'));
      this.invalidate();
    });
  }

  private placeHome(bo: BookObject, pb: PlacedBook) {
    const q = new THREE.Quaternion();
    if (pb.display) {
      // 표지가 정면을 보도록 세우고 뒤로 살짝 기대기 (뒤쪽 아래 모서리가 받침점)
      const T = bo.model.thickness;
      const qy = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -Math.PI / 2);
      const qx = new THREE.Quaternion().setFromAxisAngle(X_AXIS, -DISPLAY_TILT);
      q.copy(qx).multiply(qy);
      const zPivot = 0.058 - T * Math.cos(DISPLAY_TILT);
      bo.home.position.set(pb.x, pb.y + (T / 2) * Math.sin(DISPLAY_TILT) + 0.0005, zPivot + (T / 2) * Math.cos(DISPLAY_TILT));
    } else {
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -pb.lean);
      bo.home.position.set(pb.x, pb.y + 0.0004, pb.z);
    }
    bo.home.quaternion.copy(q);
  }

  private clearBooks() {
    if (this.reading) {
      this.reading.dispose();
      this.reading = null;
      this.renderer.setPixelRatio(this.dpr);
    }
    this.selecting = false;
    this.pendingReturn = false;
    for (const b of this.books.values()) b.dispose();
    this.books.clear();
    this.warmup?.dispose();
    this.warmup = null;
    this.pending = [];
    this.heroLRU = [];
    this.pickables = [];
    this.selectedId = null;
    this.state = 'idle';
    this.tweens = [];
    this.clearSheets();
    this.dimPlane.visible = false;
  }

  getBookIds() {
    return [...this.books.keys(), ...this.pending.map((e) => e.pb.id)];
  }

  // ── 카메라 ────────────────────────────────────────────────
  private aspect() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    return w / h;
  }

  private fitCamera(reset: boolean) {
    if (!this.layout) return;
    const a = this.aspect();
    const caseW = CASE.innerW + CASE.sideT * 2 + 0.16;
    const fitW = (caseW * 1.06) / (2 * TAN * a);
    const fitAll = (this.layout.totalH * 1.06) / (2 * TAN);
    // 가로 화면(데스크톱)은 폭 맞춤이 너무 가까우므로 선반 약 4.5칸 높이까지는 보이게
    const fitRows = (Math.min(this.layout.totalH, 2.1) * 1.06) / (2 * TAN);
    this.distFit = Math.max(fitW, Math.min(fitAll, Math.max(fitW * 1.3, fitRows)));
    this.limits.dMax = this.distFit * 1.12;
    this.limits.dMin = Math.max(0.75, this.distFit * 0.42);
    this.updateYLimits();
    if (reset) {
      this.dist = this.distFit;
      this.yaw = 0;
      this.targetY = this.limits.yMax;
    }
    this.applyCamera();
  }

  private updateYLimits() {
    if (!this.layout) return;
    const visH = 2 * TAN * this.dist;
    const H = this.layout.totalH;
    const margin = 0.06;
    if (visH >= H + margin * 2) {
      this.limits.yMin = this.limits.yMax = H / 2;
    } else {
      this.limits.yMin = visH / 2 - margin;
      this.limits.yMax = H - visH / 2 + margin;
    }
  }

  private applyCamera() {
    this.updateYLimits();
    this.targetY = THREE.MathUtils.clamp(this.targetY, this.limits.yMin, this.limits.yMax);
    const tz = 0.05;
    const pitch = 0.07;
    this.camera.position.set(Math.sin(this.yaw) * this.dist, this.targetY + this.dist * pitch, tz + Math.cos(this.yaw) * this.dist);
    this.camera.lookAt(0, this.targetY, tz);
    this.camera.updateMatrixWorld();
  }

  private intro() {
    if (this.opts.reducedMotion()) return;
    const d0 = this.dist * 1.22;
    const y1 = this.targetY;
    const yaw1 = 0;
    this.dist = d0;
    this.yaw = 0.22;
    this.targetY = y1 - 0.25;
    const dS = d0;
    const yS = this.targetY;
    this.tween(1100, easeOut, (k) => {
      this.dist = dS + (this.distFit - dS) * k;
      this.yaw = 0.22 + (yaw1 - 0.22) * k;
      this.targetY = yS + (y1 - yS) * k;
      this.applyCamera();
    });
  }

  scrollToRow(row: number, ms = 450) {
    if (!this.layout) return;
    const y = this.layout.shelfY[row] + CASE.rowH * 0.45;
    const y0 = this.targetY;
    this.tween(ms, easeInOut, (k) => {
      this.targetY = y0 + (y - y0) * k;
      this.applyCamera();
    });
  }

  // ── 입력 ─────────────────────────────────────────────────
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  private dragging = false;
  private pinchStart = 0;
  private pinchDist = 0;

  private bindInput() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', this.onDown);
    c.addEventListener('pointermove', this.onMove);
    c.addEventListener('pointerup', this.onUp);
    c.addEventListener('pointercancel', this.onUp);
    c.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private onDown = (e: PointerEvent) => {
    this.canvas.setPointerCapture?.(e.pointerId);
    if (this.reading && this.state === 'reading') {
      this.reading.pointerDown(e);
      return;
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });
    this.vel.yaw = this.vel.y = 0;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
      this.pinchDist = this.dist;
      this.dragging = true;
    }
  };

  private onMove = (e: PointerEvent) => {
    if (this.reading && this.state === 'reading') {
      this.reading.pointerMove(e);
      return;
    }
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size === 2) {
      if (this.state !== 'idle') return;
      const [a, b] = [...this.pointers.values()];
      const span = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchStart > 0) {
        this.dist = THREE.MathUtils.clamp((this.pinchDist * this.pinchStart) / span, this.limits.dMin, this.limits.dMax);
        this.applyCamera();
        this.invalidate();
      }
      return;
    }
    if (!this.dragging && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 7) this.dragging = true;
    if (!this.dragging) return;
    if (this.state === 'presented') {
      this.turnTarget += dx * 0.012;
      this.turn = this.turnTarget;
      this.applyPresentTurn();
      return;
    }
    if (this.state !== 'idle') return;
    const h = this.canvas.clientHeight || 1;
    const visH = 2 * TAN * this.dist;
    this.yaw = THREE.MathUtils.clamp(this.yaw - dx * 0.0042, -0.36, 0.36);
    this.targetY += (dy / h) * visH;
    this.vel.yaw = -dx * 0.0042;
    this.vel.y = (dy / h) * visH;
    this.applyCamera();
    this.invalidate();
  };

  private onUp = (e: PointerEvent) => {
    if (this.reading && this.state === 'reading') {
      this.reading.pointerUp(e);
      this.pointers.clear();
      return;
    }
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size > 0) return;
    const wasDrag = this.dragging;
    this.dragging = false;
    this.pinchStart = 0;
    if (!p) return;
    if (!wasDrag && performance.now() - p.t < 450) this.onTap(e.clientX, e.clientY);
    else if (this.state === 'idle' && (Math.abs(this.vel.yaw) > 0.0005 || Math.abs(this.vel.y) > 0.0005)) this.invalidate();
  };

  private onWheel = (e: WheelEvent) => {
    if (this.reading && this.state === 'reading') {
      e.preventDefault();
      this.reading.wheel(e);
      return;
    }
    if (this.state !== 'idle') return;
    e.preventDefault();
    if (e.ctrlKey) {
      this.dist = THREE.MathUtils.clamp(this.dist * (1 + e.deltaY * 0.004), this.limits.dMin, this.limits.dMax);
    } else {
      this.targetY -= e.deltaY * 0.0016;
    }
    this.applyCamera();
    this.invalidate();
  };

  private raycaster = new THREE.Raycaster();
  pick(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
    return (hit?.object.userData.bookId as string) ?? null;
  }

  private onTap(x: number, y: number) {
    const id = this.pick(x, y);
    if (this.state === 'idle') {
      if (id) this.select(id);
      return;
    }
    if (this.state === 'presented' || this.state === 'open') {
      if (!id || id !== this.selectedId) this.opts.onBackgroundTap?.();
      // 꺼낸 책을 한 번 더 누르면 펼쳐 읽기
      else this.opts.onEvent({ type: 'readRequest', id });
    }
  }

  // ── 애니메이션 ───────────────────────────────────────────
  private tween(ms: number, ease: Ease, update: (k: number) => void, done?: () => void, movesBooks = false) {
    const dur = this.opts.reducedMotion() ? 0 : ms * this.opts.timeScale();
    const t: Tween = { start: performance.now(), dur, ease, update, done, movesBooks };
    if (dur <= 0) {
      update(1);
      done?.();
      this.invalidate();
      if (movesBooks) this.renderer.shadowMap.needsUpdate = true;
      return;
    }
    this.tweens.push(t);
    this.invalidate();
  }

  /** 진행 중인 모든 연출을 즉시 끝냄 (건너뛰기) */
  finishAll() {
    this.reading?.finishAll();
    let guard = 0;
    while (this.tweens.length && guard++ < 50) {
      const list = this.tweens;
      this.tweens = [];
      for (const t of list) {
        t.update(1);
        t.done?.();
      }
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  // ── 선택 · 꺼내기 ─────────────────────────────────────────
  private presentPose(bo: BookObject, mode: 'present' | 'open'): { pos: THREE.Vector3; q: THREE.Quaternion; dist: number } {
    const a = this.aspect();
    const H = bo.dims.H;
    const D = bo.dims.D;
    const fitH = H / (0.56 * 2 * TAN);
    const fitW = (mode === 'open' ? 2.25 * D : 1.25 * D) / (2 * TAN * a);
    const dist = Math.max(fitH, fitW, 0.55);
    const camQ = this.camera.quaternion.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camQ);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQ);
    const center = this.camera.position.clone().addScaledVector(dir, dist);
    // 화면 아래쪽 안내 시트 공간을 위해 약간 위로
    center.addScaledVector(up, H * (mode === 'open' ? 0.16 : 0.1));
    const ang = mode === 'open' ? -Math.PI / 2 : -Math.PI / 2 + 0.28 + this.turn;
    const q = camQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, ang));
    if (mode === 'open') center.addScaledVector(right, D / 2);
    // center 는 책 중심 → 바닥 중심으로 환산
    const pos = center.clone().sub(new THREE.Vector3(0, H / 2, 0).applyQuaternion(q));
    return { pos, q, dist };
  }

  private applyPresentTurn() {
    const bo = this.selectedId ? this.books.get(this.selectedId) : null;
    if (!bo || this.state !== 'presented') return;
    const { pos, q } = this.presentPose(bo, 'present');
    bo.root.position.copy(pos);
    bo.root.quaternion.copy(q);
    this.invalidate();
  }

  private showDim(on: boolean, bo: BookObject | null, level = 0.38, at?: number, ms?: number) {
    const mat = this.dimPlane.material as THREE.MeshBasicMaterial;
    if (on && bo) {
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const d = at ?? this.presentPose(bo, 'open').dist + 0.35;
      this.dimPlane.position.copy(this.camera.position).addScaledVector(dir, d);
      this.dimPlane.quaternion.copy(this.camera.quaternion);
      const s = 2 * TAN * d * 1.2;
      this.dimPlane.scale.set(s * this.aspect(), s, 1);
      this.dimPlane.visible = true;
    }
    const from = mat.opacity;
    const to = on ? level : 0;
    this.tween(ms ?? (on ? 420 : 320), easeOut, (k) => {
      mat.opacity = from + (to - from) * k;
    }, () => {
      if (!on) this.dimPlane.visible = false;
    });
  }

  select(id: string) {
    if (this.state !== 'idle') return;
    const bo = this.ensureBook(id);
    if (!bo) return;
    this.state = 'busy';
    this.selecting = true;
    this.pendingReturn = false;
    this.selectedId = id;
    this.turn = this.turnTarget = 0;
    this.opts.onEvent({ type: 'picked', id });
    perfMark('select.start');
    this.prepareHero(bo);
    // 1) 살짝 눌림 → 2) 앞으로 빠져나옴 → 3) 표지가 보이는 자리로
    const p0 = bo.root.position.clone();
    const q0 = bo.root.quaternion.clone();
    const isDisplay = this.layout?.books.find((b) => b.id === id)?.display;
    const out = isDisplay ? new THREE.Vector3(0, 0.05, 0.14) : new THREE.Vector3(0, 0.012, 0.2);
    const press = new THREE.Vector3(0, 0, -0.006);
    this.tween(90, easeOut, (k) => {
      bo.root.position.copy(p0).addScaledVector(press, Math.sin(k * Math.PI));
    }, undefined, true);
    this.tween(240, easeOut, (k) => {
      const kk = Math.max(0, (k - 0.25) / 0.75);
      bo.root.position.copy(p0).addScaledVector(out, kk);
    }, () => {
      bo.setRibbonHanging(true);
      const p1 = bo.root.position.clone();
      const { pos, q } = this.presentPose(bo, 'present');
      this.showDim(true, bo);
      this.tween(380, easeInOut, (k) => {
        bo.root.position.lerpVectors(p1, pos, k);
        bo.root.position.y += Math.sin(k * Math.PI) * 0.06;
        bo.root.quaternion.slerpQuaternions(q0, q, k);
      }, () => {
        this.state = 'presented';
        this.selecting = false;
        perfMark('select.presented');
        this.opts.onEvent({ type: 'presented', id });
        // 꺼내는 도중 들어온 '되돌리기'는 버리지 않고 이어서 처리
        if (this.pendingReturn) {
          this.pendingReturn = false;
          this.returnBook();
        }
      }, true);
    }, true);
  }

  /** 프리뷰: 책을 특정 각도로 (앞표지 0, 책등 90, 뒤표지 180, 단면 270) */
  turnTo(deg: number) {
    if (this.state !== 'presented') return;
    const bo = this.selectedId ? this.books.get(this.selectedId) : null;
    if (!bo) return;
    const from = this.turn;
    const to = THREE.MathUtils.degToRad(deg) - 0.28;
    this.tween(450, easeInOut, (k) => {
      this.turn = this.turnTarget = from + (to - from) * k;
      const { pos, q } = this.presentPose(bo, 'present');
      bo.root.position.copy(pos);
      bo.root.quaternion.copy(q);
    });
  }

  open() {
    const id = this.selectedId;
    const bo = id ? this.books.get(id) : null;
    if (!bo || this.state !== 'presented') return;
    this.state = 'busy';
    bo.ensureInterior(this.opts.titlePage(bo.model));
    const p0 = bo.root.position.clone();
    const q0 = bo.root.quaternion.clone();
    this.turn = this.turnTarget = 0;
    const { pos, q } = this.presentPose(bo, 'open');
    this.tween(760, easeInOut, (k) => {
      bo.root.position.lerpVectors(p0, pos, k);
      bo.root.quaternion.slerpQuaternions(q0, q, k);
      bo.setCoverAngle(THREE.MathUtils.degToRad(170) * easeInOut(Math.min(1, k * 1.15)));
    }, () => {
      this.state = 'open';
      this.opts.onEvent({ type: 'opened', id: bo.model.id });
    }, true);
  }

  /** 책을 덮고 원래 자리로 (빠른 연속 입력에도 공중에 남지 않도록 최종 위치를 확정) */
  returnBook() {
    const id = this.selectedId;
    const bo = id ? this.books.get(id) : null;
    if (bo && this.state === 'busy' && this.selecting) {
      this.pendingReturn = true;
      return;
    }
    if (bo && this.state === 'reading') {
      this.endReading(true);
      return;
    }
    if (!bo || (this.state !== 'presented' && this.state !== 'open')) return;
    this.state = 'busy';
    const wasOpen = bo.coverAngle > 0.01;
    const isDisplay = this.layout?.books.find((b) => b.id === id)?.display;
    const finish = () => {
      bo.root.position.copy(bo.home.position);
      bo.root.quaternion.copy(bo.home.quaternion);
      bo.setCoverAngle(0);
      bo.dropInterior();
      bo.setRibbonHanging(false);
      bo.setDetail(isDisplay ? 'display' : 'shelf');
      this.state = 'idle';
      this.selectedId = null;
      this.renderer.shadowMap.needsUpdate = true;
      this.opts.onEvent({ type: 'returned', id: bo.model.id });
    };
    const fly = () => {
      const p0 = bo.root.position.clone();
      const q0 = bo.root.quaternion.clone();
      const out = isDisplay ? new THREE.Vector3(0, 0.05, 0.14) : new THREE.Vector3(0, 0.012, 0.2);
      const front = bo.home.position.clone().add(out);
      this.showDim(false, null);
      this.tween(420, easeInOut, (k) => {
        bo.root.position.lerpVectors(p0, front, k);
        bo.root.position.y += Math.sin(k * Math.PI) * 0.05;
        bo.root.quaternion.slerpQuaternions(q0, bo.home.quaternion, k);
      }, () => {
        bo.setRibbonHanging(false);
        this.tween(220, easeOut, (k) => {
          bo.root.position.lerpVectors(front, bo.home.position, k);
        }, finish, true);
      }, true);
    };
    if (wasOpen) {
      const a0 = bo.coverAngle;
      this.tween(420, easeInOut, (k) => bo.setCoverAngle(a0 * (1 - k)), fly, true);
    } else fly();
  }

  // ── 펼쳐 읽기 ─────────────────────────────────────────────
  /** 쪽 폭/높이 비율 (조판용) */
  pageAspectOf(id: string): number | null {
    const bo = this.books.get(id);
    if (!bo) return null;
    const g = bo.readingGeom(0);
    return g.pw / g.ph;
  }

  /** 꺼낸 책을 펼쳐 읽기 시작 (본문은 밖에서 조판해 넘긴다) */
  beginReading(input: ReadingInput, startPage: number | null = null): boolean {
    const id = this.selectedId;
    const bo = id ? this.books.get(id) : null;
    if (!bo || (this.state !== 'presented' && this.state !== 'open')) return false;
    if (this.state === 'open') {
      // 예전 '펼침(목록)' 상태에서 왔으면 표지를 덮은 상태 기준으로
      bo.dropInterior();
    }
    this.state = 'reading';
    this.turn = this.turnTarget = 0;
    // 글자가 선명하도록 읽는 동안만 화소 밀도를 올린다 (최대 3)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
    const rs = perfSpan('read.session', () => new ReadingSession(
      {
        camera: this.camera,
        canvas: this.canvas,
        timeScale: () => this.opts.timeScale(),
        reducedMotion: () => this.opts.reducedMotion(),
        invalidate: () => this.invalidate(),
        emit: (e) => this.onReadingEvent(e),
        maxAnisotropy: this.maxAniso,
        isMobile: this.isMobile,
        dpr: () => this.renderer.getPixelRatio(),
        chromeInsets: () => this.opts.readingInsets?.() ?? { top: 56, bottom: 52 },
      },
      bo,
      input
    ));
    this.reading = rs;
    // 배경: 가운데가 은은히 밝은 어둠으로 (책장은 다 가려진 뒤 그리지 않음)
    const far = Math.max(rs.fitDist('spread'), this.presentPose(bo, 'open').dist) * 1.5 + 0.4;
    this.showDim(true, bo, 1, far, 900);
    perfSpan('read.open', () => rs.open(startPage));
    return true;
  }

  /** 꺼낸 책을 펼치기 전에: 첫 쪽들의 종이·면지 바탕을 워커로 미리 만든다 */
  prewarmReading(id: string, input: ReadingInput) {
    const bo = this.books.get(id);
    if (!bo) return;
    const ins = this.opts.readingInsets?.() ?? { top: 56, bottom: 52 };
    const tiers = ReadingSession.predictTiers({
      bo,
      fov: this.camera.fov,
      cssW: this.canvas.clientWidth,
      cssH: this.canvas.clientHeight,
      dpr: Math.min(window.devicePixelRatio || 1, 3),
      insets: ins,
      maxTier: this.isMobile ? 1536 : 2048,
    });
    const b = input.book;
    const specs: PaintJob[] = [];
    // 예측이 한 단계 어긋나도(화면 회전 · 해상도 조절) 바로 쓸 수 있게 이웃 단계까지
    const maxTier = this.isMobile ? 1536 : 2048;
    const want = new Set<number>();
    for (const t of tiers) {
      const i = TIERS.indexOf(t);
      for (const j of [i, i - 1, i + 1]) if (TIERS[j] && TIERS[j] <= maxTier) want.add(TIERS[j]);
    }
    const forTier = (t: number) => [
      pastedownBaseSpec(bo.design, t, b.pageW / b.pageH, bo.model.seed, 'front'),
      paperBaseSpec(t, Math.round(b.pageH * (t / b.pageW)), input.theme.paper),
    ];
    // 펼치는 첫 순간(멀리서 다가올 때)은 가장 작은 단계로 그리므로 그것을 맨 먼저
    const first = forTier(TIERS[0]);
    for (const t of [...tiers, ...[...want].filter((t) => !tiers.includes(t))]) if (t !== TIERS[0]) specs.push(...forTier(t));
    perfMark('read.prewarm');
    void prewarmBases(first, true);
    void prewarmBases(specs).then(() => perfMark('read.prewarmed'));
    this.warmReadingShaders();
  }

  /** 읽기 화면 재질(쪽 · 넘기는 낱장 · 그림자)의 셰이더를 꺼내 보는 동안 미리 준비 (한 번만, 재질은 장면이 살아 있는 동안 유지) */
  private readingWarm: THREE.Mesh[] | null = null;
  private warmReadingShaders() {
    if (this.readingWarm) return;
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    // 읽기 화면 메시는 법선이 있는 것(면지 판)과 없는 것(쪽 격자) 둘 다 있다 → 두 구성 모두 준비
    const geoN = new THREE.PlaneGeometry(0.001, 0.001);
    geoN.setAttribute('color', new THREE.Float32BufferAttribute(new Array(geoN.attributes.position.count * 3).fill(1), 3));
    const geo0 = geoN.clone();
    geo0.deleteAttribute('normal');
    const mk = () => [
      new THREE.MeshBasicMaterial({ color: 0xffffff, map: tex, toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: 0xffffff, map: tex, toneMapped: false, vertexColors: true }),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.5 }),
    ];
    const tmp = new THREE.Scene();
    const at = this.camera.position.clone().add(new THREE.Vector3(0, 0, -0.5).applyQuaternion(this.camera.quaternion));
    this.readingWarm = [...mk().map((m) => new THREE.Mesh(geoN, m)), ...mk().map((m) => new THREE.Mesh(geo0, m))];
    for (const mesh of this.readingWarm) {
      mesh.position.copy(at);
      tmp.add(mesh);
    }
    const t0 = performance.now();
    try {
      void this.renderer.compileAsync(tmp, this.camera, this.scene).then(() => perfAdd('read.shaderWarm', performance.now() - t0), () => undefined);
    } catch {
      // 준비하지 못해도 처음 펼칠 때 만들어진다
    }
  }

  private onReadingEvent(e: ReadingEvent) {
    if (e.type === 'readingOpened') {
      // 완전히 가려졌으니 책장·다른 책은 그리지 않는다 (읽는 동안 가볍게)
      this.setShelfVisible(false);
    }
    this.opts.onEvent(e);
  }

  private setShelfVisible(v: boolean) {
    if (this.bookcase) this.bookcase.group.visible = v;
    for (const [id, b] of this.books) if (id !== this.selectedId) b.root.visible = v;
    this.invalidate();
  }

  /** 책을 덮는다. andReturn=true 면 이어서 선반에 꽂는다 */
  endReading(andReturn = true) {
    const rs = this.reading;
    const bo = this.selectedId ? this.books.get(this.selectedId) : null;
    if (!rs || !bo || this.state !== 'reading' || rs.phase === 'closing') return;
    this.setShelfVisible(true);
    this.showDim(true, bo, 0.38, undefined, 700);
    this.turn = 0;
    const present = this.presentPose(bo, 'present');
    rs.close(present, () => {
      rs.dispose();
      this.reading = null;
      this.renderer.setPixelRatio(this.dpr);
      this.state = 'presented';
      this.opts.onEvent({ type: 'presented', id: bo.model.id });
      if (andReturn) this.returnBook();
    });
  }

  // ── 월간 완성 연출 ───────────────────────────────────────
  /**
   * 이미 새 배치(완성 자리)에 놓인 책들을 화면 앞에서 '종이가 모여 표지가 덮이고 → 책등이 드러나며 → 선반에 꽂히는' 순서로 보여준다.
   */
  playCompletion(ids: string[]) {
    const list = ids.map((id) => this.ensureBook(id)).filter(Boolean) as BookObject[];
    if (!list.length || this.state !== 'idle') {
      this.opts.onEvent({ type: 'completionDone' });
      return;
    }
    this.state = 'completing';
    const firstRow = this.layout?.books.find((b) => b.id === list[0].model.id)?.row ?? 0;
    this.scrollToRow(firstRow, 400);
    let remaining = list.length;
    const n = list.length;
    list.forEach((bo, i) => {
      bo.setDetail('display');
      bo.root.visible = false;
      // 카메라 이동(400ms)이 끝난 뒤의 시점으로 시작 위치를 잡는다
      // 여러 권이면 앞 책이 덮인 뒤(≈1.05s) 다음 책이 화면 가운데에서 시작 — 순차 연출
      const delay = 420 + i * 1100;
      this.tween(delay, (t) => t, () => undefined, () => {
        const start = this.completionStartPose(bo, i, n);
        bo.root.position.copy(start.pos);
        bo.root.quaternion.copy(start.q);
        // 표지 안쪽에 면지를 붙여 열린 표지 뒷면이 거울상으로 보이지 않게
        bo.ensureInterior(this.opts.titlePage(bo.model));
        bo.setCoverAngle(THREE.MathUtils.degToRad(150));
        bo.root.visible = true;
        this.spawnSheets(bo);
        // 1) 종이가 모임 (0.7s)
        this.tween(700, easeOut, () => undefined, () => {
          this.clearSheetsOf(bo);
          this.opts.onEvent({ type: 'gathered', id: bo.model.id });
          // 2) 표지가 덮임 (0.35s)
          this.tween(350, easeInOut, (k) => bo.setCoverAngle(THREE.MathUtils.degToRad(150) * (1 - k)), () => {
            // 3) 책등이 보이게 돌며 선반 앞으로 (0.6s)
            const p0 = bo.root.position.clone();
            const q0 = bo.root.quaternion.clone();
            const front = bo.home.position.clone().add(new THREE.Vector3(0, 0.02, 0.24));
            const ctrl = p0.clone().lerp(front, 0.5).add(new THREE.Vector3(0, 0.18, 0.1));
            this.tween(600, easeInOut, (k) => {
              const a = p0.clone().lerp(ctrl, k);
              const b = ctrl.clone().lerp(front, k);
              bo.root.position.copy(a.lerp(b, k));
              bo.root.quaternion.slerpQuaternions(q0, bo.home.quaternion, easeOut(k));
            }, () => {
              // 4) 미끄러져 꽂힘 (0.3s)
              this.tween(300, easeOutBack, (k) => bo.root.position.lerpVectors(front, bo.home.position, k), () => {
                bo.root.position.copy(bo.home.position);
                bo.root.quaternion.copy(bo.home.quaternion);
                bo.dropInterior();
                bo.setDetail('shelf');
                this.renderer.shadowMap.needsUpdate = true;
                this.opts.onEvent({ type: 'settled', id: bo.model.id });
                if (--remaining === 0) {
                  this.state = 'idle';
                  this.opts.onEvent({ type: 'completionDone' });
                }
              }, true);
            }, true);
          }, true);
        }, true);
      });
    });
  }

  private completionStartPose(bo: BookObject, i: number, n: number) {
    const camQ = this.camera.quaternion.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camQ);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
    // 높이는 화면의 약 36%, 펼친 폭(≈2D)은 화면 폭의 약 70% 안에 들어오는 거리
    const distH = bo.dims.H / (0.36 * 2 * TAN);
    const distW = (bo.dims.D * 2.1) / (0.7 * 2 * TAN * this.camera.aspect);
    const dist = Math.max(distH, distW);
    void i;
    void n;
    // 펼친 표지가 왼쪽으로 뻗으므로 중심을 살짝 오른쪽으로
    const center = this.camera.position.clone().addScaledVector(dir, dist).addScaledVector(right, bo.dims.D * 0.35);
    const q = camQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -Math.PI / 2 + 0.35));
    const pos = center.sub(new THREE.Vector3(0, bo.dims.H / 2, 0).applyQuaternion(q));
    return { pos, q };
  }

  private spawnSheets(bo: BookObject) {
    const H = bo.dims.H;
    const D = bo.dims.D;
    const tex = getSheetTexture();
    for (let k = 0; k < 4; k++) {
      const geo = new THREE.PlaneGeometry(D * 0.86, H * 0.9);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, side: THREE.DoubleSide, transparent: true, opacity: 0 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.owner = bo.model.id;
      this.scene.add(mesh);
      this.sheets.push({ mesh, geo, mat });
      // 책 로컬 → 월드 목표: 종이 묶음 +X 면 앞
      const targetLocal = new THREE.Vector3(bo.dims.T / 2 - 0.004, H / 2, -0.01);
      const target = targetLocal.applyMatrix4(bo.root.matrixWorld.clone().compose(bo.root.position, bo.root.quaternion, new THREE.Vector3(1, 1, 1)));
      const qBook = bo.root.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, Math.PI / 2));
      const ang = (k / 4) * Math.PI * 2 + 0.6;
      // 책 크기에 비례해 주변에 흩어진 낱장 (카메라 쪽으로 너무 나오지 않게)
      const camDir = this.camera.position.clone().sub(target).normalize();
      const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const startP = target
        .clone()
        .addScaledVector(camRight, Math.cos(ang) * H * 0.75)
        .add(new THREE.Vector3(0, Math.sin(ang) * H * 0.45 + H * 0.12, 0))
        .addScaledVector(camDir, H * (0.08 + k * 0.04));
      const startQ = qBook.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4 * Math.cos(ang), 0.5 * Math.sin(ang), 0.6 * (k % 2 ? 1 : -1))));
      mesh.position.copy(startP);
      mesh.quaternion.copy(startQ);
      const delay = k * 0.12;
      this.tween(700, (t) => t, (t) => {
        const kk = THREE.MathUtils.clamp((t - delay) / (1 - delay), 0, 1);
        const e = easeInOut(kk);
        mesh.position.lerpVectors(startP, target, e);
        mesh.position.y += Math.sin(e * Math.PI) * 0.03;
        mesh.quaternion.slerpQuaternions(startQ, qBook, e);
        mat.opacity = Math.min(1, t / 0.12) * (1 - Math.max(0, (kk - 0.75) / 0.25));
      });
    }
  }

  private clearSheetsOf(bo: BookObject) {
    this.sheets = this.sheets.filter((s) => {
      if (s.mesh.userData.owner !== bo.model.id) return true;
      s.mesh.removeFromParent();
      s.geo.dispose();
      s.mat.dispose();
      return false;
    });
  }

  private clearSheets() {
    for (const s of this.sheets) {
      s.mesh.removeFromParent();
      s.geo.dispose();
      s.mat.dispose();
    }
    this.sheets = [];
  }

  // ── 렌더 루프 ────────────────────────────────────────────
  invalidate() {
    this.needsRender = true;
    if (!this.raf && !this.disposed && !this.hidden && !this.detached) this.raf = requestAnimationFrame(this.frame);
  }

  // ── 재진입: 화면을 떠나도 장면을 잠시 보관했다가 그대로 다시 붙인다 ──
  private detached = false;
  /** 지금 꽂혀 있는 책장의 키 (같으면 다시 만들지 않는다) */
  shelfKey = '';

  get isDisposed() {
    return this.disposed;
  }

  setOptions(opts: SceneOptions) {
    this.opts = opts;
  }

  detach() {
    // 책을 꺼냈거나 읽는 중이었으면 돌아왔을 때 책장을 새로 꽂는다 (책 모양·자리를 확실히 되돌리기 위해)
    if (this.state !== 'idle' || this.reading) this.shelfKey = '';
    this.detached = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro?.disconnect();
    this.pointers.clear();
    this.vel.yaw = this.vel.y = 0;
  }

  attach() {
    this.detached = false;
    if (this.canvas.parentElement) this.ro?.observe(this.canvas.parentElement);
    this.resize();
    this.firstFramePending = true;
    this.invalidate();
  }

  /**
   * 적응형 해상도: 책장 애니메이션 중 프레임 간격이 계속 느리면(75% 지점 > 26ms) 화소 밀도를 0.25씩 낮춘다.
   * 화질을 지키기 위해 1.5 아래로는 내리지 않고, 읽기 화면(글자)은 따로 높은 밀도를 쓴다.
   */
  private adapt = { last: 0, gaps: [] as number[] };
  private adaptResolution(now: number) {
    const animating = this.tweens.length > 0 || this.pending.length > 0;
    const a = this.adapt;
    if (!animating || this.state === 'reading' || this.reading) {
      a.last = 0;
      return;
    }
    if (a.last && now - a.last < 250) a.gaps.push(now - a.last);
    a.last = now;
    if (a.gaps.length < 48) return;
    const g = a.gaps.sort((x, y) => x - y);
    const p75 = g[Math.floor(g.length * 0.75)];
    a.gaps = [];
    if (p75 > 26 && this.dpr > 1.5) {
      this.dpr = Math.max(1.5, this.dpr - 0.25);
      this.renderer.setPixelRatio(this.dpr);
      perfMark(`adapt.dpr.${this.dpr}`);
    }
  }

  // 첫 화면 전에 셰이더를 병렬로(메인 스레드를 막지 않고) 준비
  private compileState: 'none' | 'pending' | 'done' = 'none';
  private introPending = false;

  private frame = (now: number) => {
    this.raf = 0;
    if (this.disposed) return;
    if (this.compileState !== 'done') {
      if (this.compileState === 'none' && this.bookcase) {
        this.compileState = 'pending';
        const t0 = performance.now();
        const done = () => {
          perfAdd('render.compileWait', performance.now() - t0);
          this.compileState = 'done';
          this.invalidate();
        };
        // 책 재질 셰이더도 함께: 첫 책과 같은 재질 구성의 '본보기 책'을 잠깐 넣고 컴파일
        const warm = this.makeWarmupBook();
        try {
          this.renderer.compileAsync(this.scene, this.camera).then(done, done);
        } catch {
          done();
        }
        // 첫 화면에는 책장 뒤(카메라에 안 보이는 곳)에 둬서 그림자 셰이더도 같은 프레임에 준비되게 한다
        if (warm) warm.root.position.z -= 1.2;
      }
      return;
    }
    if (this.introPending) {
      this.introPending = false;
      this.intro();
    }
    let moving = false;
    if (this.tweens.length) {
      const list = this.tweens.slice();
      for (const t of list) {
        const k = Math.min(1, (now - t.start) / t.dur);
        t.update(t.ease(Math.max(0, k)));
        if (t.movesBooks) moving = true;
        if (k >= 1) {
          this.tweens.splice(this.tweens.indexOf(t), 1);
          t.done?.();
        }
      }
    }
    // 드래그 관성
    if (this.state === 'idle' && this.pointers.size === 0 && (Math.abs(this.vel.yaw) > 0.0002 || Math.abs(this.vel.y) > 0.0002)) {
      this.yaw = THREE.MathUtils.clamp(this.yaw + this.vel.yaw, -0.36, 0.36);
      this.targetY += this.vel.y;
      this.vel.yaw *= 0.9;
      this.vel.y *= 0.9;
      this.applyCamera();
      this.needsRender = true;
    }
    this.pumpBuild(now);
    const readingBusy = this.reading ? this.reading.tick(now) : false;
    if (moving) this.renderer.shadowMap.needsUpdate = true;
    this.adaptResolution(now);
    const t0 = performance.now();
    this.renderer.render(this.scene, this.camera);
    this.lastFrameMs = performance.now() - t0;
    if (this.warmup?.root.visible) this.warmup.root.visible = false;
    if (this.firstFramePending) {
      this.firstFramePending = false;
      perfAdd('render.firstFrame', this.lastFrameMs);
      perfMark('shelf.firstFrame');
      this.opts.onEvent({ type: 'shown' });
    }
    perfAdd(`frame.${this.state}`, this.lastFrameMs);
    if (this.lastFrameMs > 40) perfSpan(`slow:${this.lastFrameMs.toFixed(0)}ms progs=${this.renderer.info.programs?.length} placed=${this.placedCount} shadow=${this.renderer.shadowMap.needsUpdate}`, () => 0);
    this.frames.push(now);
    while (this.frames.length && now - this.frames[0] > 1000) this.frames.shift();
    this.needsRender = false;
    if (readingBusy || this.pending.length || this.tweens.length || Math.abs(this.vel.yaw) > 0.0002 || Math.abs(this.vel.y) > 0.0002) this.invalidate();
  };

  /** 디버그: 컴파일된 셰이더 목록 */
  debugPrograms(): string[] {
    return (this.renderer.info.programs ?? []).map((p) => `${p.name}|${(p as unknown as { cacheKey: string }).cacheKey}`);
  }

  stats(): SceneStats {
    const info = this.renderer.info;
    let bytes = this.assets.textureBytes;
    for (const b of this.books.values()) bytes += b.textureBytes();
    return {
      fps: this.frames.length,
      frameMs: +this.lastFrameMs.toFixed(2),
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      textureMB: +(bytes / 1048576).toFixed(1),
      books: this.books.size,
      dpr: this.renderer.getPixelRatio(),
      reading: this.reading?.stats() ?? null,
    };
  }

  /** 성능 측정용: n 프레임 연속 렌더 후 평균 ms */
  benchmark(frames = 60): number {
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) {
      this.yaw = Math.sin(i / 10) * 0.2;
      this.applyCamera();
      this.renderer.render(this.scene, this.camera);
    }
    const gl = this.renderer.getContext();
    gl.finish();
    const ms = (performance.now() - t0) / frames;
    this.yaw = 0;
    this.applyCamera();
    this.invalidate();
    return +ms.toFixed(2);
  }

  /** 화면 좌표로 책 위치 (테스트·접근성 보조) */
  screenPositionOf(id: string): { x: number; y: number } | null {
    const bo = this.ensureBook(id);
    if (!bo) return null;
    const p = bo.root.localToWorld(new THREE.Vector3(0, bo.dims.H * 0.5, bo.dims.D / 2)).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
  }

  private resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fitCamera(false);
    if (this.reading) {
      this.reading.onResize();
      // 배경 막도 새 화면비에 맞게
      const mat = this.dimPlane.material as THREE.MeshBasicMaterial;
      const bo = this.selectedId ? this.books.get(this.selectedId) : null;
      if (bo && mat.opacity > 0) {
        const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
        const d = this.camera.position.distanceTo(this.dimPlane.position);
        this.dimPlane.position.copy(this.camera.position).addScaledVector(dir, d);
        const sc = 2 * TAN * d * 1.2;
        this.dimPlane.scale.set(sc * this.aspect(), sc, 1);
      }
    }
    this.invalidate();
  }

  private onVisibility = () => {
    this.hidden = document.visibilityState === 'hidden';
    if (this.detached) return;
    if (this.hidden && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else if (!this.hidden) this.invalidate();
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.disposed = true;
    this.opts.onEvent({ type: 'contextLost' });
  };

  dispose() {
    this.disposed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onUp);
    c.removeEventListener('wheel', this.onWheel);
    c.removeEventListener('webglcontextlost', this.onContextLost);
    this.clearBooks();
    this.bookcase?.dispose();
    this.assets.dispose();
    disposeSharedTextures();
    this.dimPlane.geometry.dispose();
    (this.dimPlane.material as THREE.MeshBasicMaterial).map?.dispose();
    (this.dimPlane.material as THREE.Material).dispose();
    this.envRT?.dispose();
    if (this.readingWarm) {
      for (const m of this.readingWarm) {
        m.geometry.dispose();
        (m.material as THREE.MeshBasicMaterial).map?.dispose();
        (m.material as THREE.Material).dispose();
      }
      this.readingWarm = null;
    }
    this.renderer.dispose();
  }
}
