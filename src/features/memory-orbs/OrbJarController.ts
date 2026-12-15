import * as THREE from 'three';
import { emotionChannels, orbLook, type OrbLook } from './palette';
import { dedupeRecords, sortForJar, type OrbRecord } from './records';
import { OrbPhysics, type OrbBody } from './physics';
import { createOrbUniforms, applyTuning, setBackdrop, type OrbBackdrop, type OrbUniforms } from './render/orbMaterial';
import { OrbField } from './render/OrbField';
import { HeroOrb, type PhotoMode } from './render/HeroOrb';
import { BirthParticles, createOrbJarGlassMaterial, createScrim } from './render/fx';
import { PhotoCache, type PhotoResolver } from './render/photoCache';
import { PhotoAtlas } from './render/photoAtlas';
import { QUALITY_TIERS, type QualityTier } from './quality';
import type { OrbTuning } from './designs';

export type OrbPhase = 'idle' | 'opening' | 'open' | 'closing' | 'birth';
export type PhotoStatus = 'none' | 'loading' | 'ready' | 'fallback';

/** 선택 타임라인 (ms, 1배속) — 0~150 터치 반응 · ~500 떠오름 · ~900 확대 · ~1300 공개 */
export const OPEN_T = { touch: 150, lift: 500, move: 900, card: 900, open: 1300, reveal0: 900, reveal1: 1800 };
/** 탄생 타임라인 (ms) — 빛 · 별가루 모임 · 응축 · 유리 형성 · 완성 · 보관 */
export const BIRTH_T = { gather: 700, condense: 1500, glass: 2000, float: 2400, drop: 3000 };

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function bezier(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, t: number) {
  const u = 1 - t;
  out.set(0, 0, 0).addScaledVector(a, u * u * u).addScaledVector(b, 3 * u * u * t).addScaledVector(c, 3 * u * t * t).addScaledVector(d, t * t * t);
  return out;
}

export interface OrbControllerOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  jarGroup: THREE.Group;
  tuning: OrbTuning;
  backdrop?: OrbBackdrop;
  isMobile: boolean;
}

export interface OrbStats {
  orbs: number;
  physicsActive: number;
  photoTextures: number;
  photoBytes: number;
  /** 병 속 구슬용 썸네일 아틀라스에 올라간 사진 수 */
  atlasPhotos: number;
  /** 아틀라스를 썸네일로 채운 수 / 원본을 줄여 채운 수 */
  atlasThumbs: number;
  atlasOriginals: number;
  /** 병 속 구슬 중 사진이 연결된 수 */
  fieldPhotos: number;
  phase: OrbPhase;
  selectReadyMs: number | null;
}

export class OrbJarController {
  readonly uniforms: OrbUniforms;
  readonly physics = new OrbPhysics();
  readonly photos: PhotoCache;
  readonly atlas: PhotoAtlas;
  records: OrbRecord[] = [];
  looks: OrbLook[] = [];
  phase: OrbPhase = 'idle';
  speed = 1;
  reducedMotion = false;
  photoMode: PhotoMode = 'C';
  soundEnabled = true;

  onPhase?: (phase: OrbPhase, record: OrbRecord | null) => void;
  onCard?: (record: OrbRecord | null, visible: boolean) => void;
  onPhoto?: (status: PhotoStatus, record: OrbRecord | null) => void;
  onBirthDone?: (id: string) => void;
  /** 꺼낸 구슬의 사진 번호 (여러 장일 때) */
  onPhotoIndex?: (index: number, count: number) => void;
  onImpact?: (strength: number) => void;
  onBirthChime?: () => void;

  private opts: OrbControllerOptions;
  private field: OrbField;
  private hero: HeroOrb;
  private scrim: THREE.Mesh;
  private particles: BirthParticles;
  private glassMesh: THREE.Mesh | null = null;
  private originalGlass: THREE.Material | THREE.Material[] | null = null;
  private orbGlass: THREE.ShaderMaterial;
  private index = new Map<string, number>();
  private time = 0;
  private matricesDirty = true;
  private backdrop: OrbBackdrop;

  // 선택 상태
  private sel = -1;
  private openT = 0;
  private dir: 1 | -1 = 1;
  private prelude = 0;
  private cardShown = false;
  private startQ = new THREE.Quaternion();
  private userQ = new THREE.Quaternion();
  private spin = new THREE.Vector2();
  private hasPhoto = false;
  private photoIdx = 0;
  /** 사진 넘김: 0 없음 / 1 빛 속으로 흐려짐 / 2 새 사진 대기 / 3 다시 맺힘 */
  private swapStage = 0;
  private swapT = 0;
  private swapK = 1;
  private swapToken = 0;
  private fieldPhotoOn = false;
  private fieldPhotoCount = 0;
  private _camR = new THREE.Vector3();
  private _camU = new THREE.Vector3();
  private _camZ = new THREE.Vector3();
  private selectStartedAt = 0;
  private lastSelectReady: number | null = null;

  // 탄생 상태
  private birthIdx = -1;
  private birthT = 0;
  private chimed = false;
  private jarPulse = 0;

  // 임시
  private _m = new THREE.Matrix4();
  private _q = new THREE.Quaternion();
  private _q2 = new THREE.Quaternion();
  private _p = new THREE.Vector3();
  private _s = new THREE.Vector3();
  private _a = new THREE.Vector3();
  private _b = new THREE.Vector3();
  private _c = new THREE.Vector3();
  private _d = new THREE.Vector3();
  private _focus = new THREE.Vector3();
  private _jarQ = new THREE.Quaternion();
  private viewport = { w: 1, h: 1, dpr: 1 };
  private lastImpactAt = 0;
  private frameNo = 0;
  private heroWarm = false;

  constructor(opts: OrbControllerOptions) {
    this.opts = opts;
    this.backdrop = opts.backdrop ?? 'warm';
    this.uniforms = createOrbUniforms(opts.tuning, this.backdrop);
    this.photos = new PhotoCache(opts.isMobile);
    // 병 속 구슬: 저해상도 썸네일 아틀라스 1장 (원본은 선택한 구슬만)
    this.atlas = new PhotoAtlas(opts.renderer, opts.isMobile);
    this.uniforms.uPhoto.value = this.atlas.texture;
    this.atlas.onReady = (urls) => this.attachFieldPhotos(new Set(urls));
    this.atlas.onEvict = (url) => this.detachFieldPhoto(url);
    this.fieldPhotoOn = opts.tuning.photo > 0;
    this.field = new OrbField(this.uniforms, 64);
    opts.jarGroup.add(this.field.mesh);
    this.hero = new HeroOrb(this.uniforms);
    this.hero.addTo(opts.scene);
    this.scrim = createScrim();
    opts.scene.add(this.scrim);
    this.particles = new BirthParticles();
    opts.scene.add(this.particles.points);
    this.orbGlass = createOrbJarGlassMaterial();
    this.orbGlass.uniforms.uOpacity.value = opts.tuning.jarOpacity;
    this.swapJarGlass(true);
    this.physics.onImpact = (s) => this.handleImpact(s);
    this.applyBackdrop(this.backdrop);
  }

  // ───────── 설정 ─────────

  setTuning(t: OrbTuning) {
    applyTuning(this.uniforms, t);
    this.orbGlass.uniforms.uOpacity.value = t.jarOpacity;
    const on = t.photo > 0;
    if (on !== this.fieldPhotoOn) {
      this.fieldPhotoOn = on;
      this.requestFieldPhotos();
    }
  }

  applyBackdrop(b: OrbBackdrop) {
    this.backdrop = b;
    setBackdrop(this.uniforms, b);
    this.orbGlass.uniforms.uNight.value = b === 'night' ? 1 : 0;
    const sc = (this.scrim.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Vector3;
    if (b === 'night') sc.set(0.03, 0.02, 0.05);
    else sc.set(0.11, 0.07, 0.06);
  }

  setQuality(t: QualityTier) {
    this.uniforms.uMaxSteps.value = t.maxSteps;
    this.uniforms.uMinSteps.value = t.minSteps;
    this.uniforms.uStarLayers.value = t.starLayers;
  }

  setPhotoResolver(r: PhotoResolver | undefined) {
    this.photos.resolver = r;
    this.atlas.resolver = r;
  }

  /** 병 속 구슬용 썸네일 주소 찾기 (없으면 원본을 줄여 씀). 꺼낸 구슬은 항상 원본 */
  setThumbResolver(r: ((url: string) => Promise<string | null>) | undefined) {
    this.atlas.thumbResolver = r;
  }

  // ───────── 병 속 사진 (썸네일 아틀라스) ─────────

  /**
   * 화면에서 잘 보이는 구슬(앞 · 위)부터 썸네일 요청. 사진 투영이 꺼진 디자인이면 아무것도 불러오지 않는다.
   * 봉인 편지는 레코드에 사진 주소가 없으므로 요청 목록에 들어갈 수 없다.
   */
  private requestFieldPhotos() {
    if (!this.fieldPhotoOn) {
      this.atlas.want([]);
      return;
    }
    const bodies = this.physics.bodies;
    const order = this.records
      .map((r, i) => ({ r, i, s: bodies[i] ? bodies[i].z + 0.6 * bodies[i].y : 0 }))
      .filter((o) => !o.r.sealed && !!o.r.photoUrl)
      .sort((a, b) => b.s - a.s);
    this.atlas.want(order.map((o) => o.r.photoUrl!));
    this.attachFieldPhotos(null);
  }

  /** 아틀라스에 올라간 사진을 해당 구슬에 연결 (only = 방금 올라간 주소만) */
  private attachFieldPhotos(only: Set<string> | null) {
    let n = 0;
    this.records.forEach((r, i) => {
      const url = !r.sealed ? r.photoUrl : undefined;
      if (url && (!only || only.has(url))) {
        const e = this.atlas.get(url);
        if (e) this.field.setPhoto(i, e.rect, e.aspect);
      }
      if (this.field.photoAspect(i) > 0) n++;
    });
    this.fieldPhotoCount = n;
  }

  private detachFieldPhoto(url: string) {
    this.records.forEach((r, i) => {
      if (r.photoUrl === url) this.field.setPhoto(i, null);
    });
    this.fieldPhotoCount = this.records.reduce((k, _r, i) => k + (this.field.photoAspect(i) > 0 ? 1 : 0), 0);
  }

  setViewport(w: number, h: number, dpr: number) {
    this.viewport = { w: Math.max(1, w), h: Math.max(1, h), dpr };
    const px = (h * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.opts.camera.fov / 2)));
    this.uniforms.uPx.value = px;
  }

  private swapJarGlass(on: boolean) {
    if (!this.glassMesh) {
      this.opts.jarGroup.traverse((o) => {
        if (!this.glassMesh && o instanceof THREE.Mesh && o.name === 'GlassBody') this.glassMesh = o;
      });
    }
    if (!this.glassMesh) return;
    if (on) {
      if (!this.originalGlass) this.originalGlass = this.glassMesh.material;
      this.glassMesh.material = this.orbGlass;
      this.glassMesh.renderOrder = 6;
    } else if (this.originalGlass) {
      this.glassMesh.material = this.originalGlass;
      this.glassMesh.renderOrder = 0;
    }
  }

  // ───────── 데이터 ─────────

  /**
   * 기록 반영. 기존 구슬은 자리를 유지하고 새 구슬만 안착시킨다.
   * frozenIds: 탄생 연출을 기다리는 구슬 (물리 · 화면에서 잠시 제외)
   */
  setRecords(input: OrbRecord[], frozenIds: string[] = []) {
    const records = sortForJar(dedupeRecords(input));
    const sameSet = records.length === this.records.length && records.every((r, i) => {
      const previous = this.records[i];
      return r.id === previous.id && r.mood === previous.mood && r.sealed === previous.sealed &&
        r.photoUrl === previous.photoUrl && JSON.stringify(r.photoUrls) === JSON.stringify(previous.photoUrls);
    });
    if (sameSet) {
      records.forEach((record, i) => {
        const previous = this.records[i];
        if (record.emotionStyle === previous.emotionStyle && JSON.stringify(record.emotions) === JSON.stringify(previous.emotions)) return;
        const channels = emotionChannels(record.sealed ? undefined : record.emotions, record.emotionStyle);
        this.looks[i].emotions = channels;
        this.field.setEmotionChannels(i, channels);
        if (i === this.sel) this.hero.setEmotionChannels(channels);
      });
      this.records = records; // 제목 등 메타만 갱신
      return;
    }
    const selectedId = this.sel >= 0 ? this.records[this.sel]?.id : null;
    if (this.phase !== 'idle') this.resetInteraction();

    const keep = new Map<string, OrbBody>();
    for (const b of this.physics.bodies) keep.set(b.id, b);
    this.records = records;
    this.index.clear();
    records.forEach((r, i) => this.index.set(r.id, i));
    // 크기가 10% 이상 바뀌지 않는 한 이전 자리 유지 (새 기록이 생겨도 기존 구슬이 순간이동하지 않음)
    const ids = records.map((r) => r.id);
    const frozen = new Set(frozenIds);
    this.physics.setBodies(ids, keep, frozen);

    if (records.length > this.field.capacity) {
      this.field.mesh.removeFromParent();
      this.field.dispose();
      let cap = 64;
      while (cap < records.length) cap *= 2;
      this.field = new OrbField(this.uniforms, cap);
      this.opts.jarGroup.add(this.field.mesh);
    }
    this.looks = records.map((r) => ({ ...orbLook(r.id, r.mood), emotions: emotionChannels(r.sealed ? undefined : r.emotions, r.emotionStyle) }));
    this.field.setLooks(this.looks, records.map((r) => r.sealed));
    for (const id of frozen) {
      const i = this.index.get(id);
      if (i !== undefined) this.field.setHidden(i, true);
    }
    this.matricesDirty = true;
    this.requestFieldPhotos();
    void selectedId;
  }

  indexOf(id: string): number {
    return this.index.get(id) ?? -1;
  }

  // ───────── 프레임 ─────────

  update(dtSec: number) {
    const dt = Math.min(dtSec, 0.1);
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    if (!this.heroWarm && ++this.frameNo === 20) this.warmHero();
    if (this.physics.update(dt)) this.matricesDirty = true;
    this.opts.jarGroup.updateMatrixWorld();
    this.opts.jarGroup.getWorldQuaternion(this._jarQ);
    this.computeFocus();

    if (this.matricesDirty) {
      const bodies = this.physics.bodies;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        this._m.compose(this._p.set(b.x, b.y, b.z), this._q.set(b.qx, b.qy, b.qz, b.qw), this._s.setScalar(b.r));
        this.field.setMatrix(i, this._m);
      }
      this.field.commitMatrices();
      this.matricesDirty = false;
    }

    const dms = dt * 1000 * this.speed;
    if (this.sel >= 0) this.updateSelection(dms, dt);
    if (this.birthIdx >= 0) this.updateBirth(dms);

    if (this.jarPulse > 0) {
      this.jarPulse = Math.max(0, this.jarPulse - dt * 1.6);
    }
    this.orbGlass.uniforms.uPulse.value = smooth(this.jarPulse) * 0.6;
    // 사진 평면은 카메라를 향한다 (세계 좌표 축)
    this.opts.camera.matrixWorld.extractBasis(this._camR, this._camU, this._camZ);
    (this.uniforms.uCamRight.value as THREE.Vector3).copy(this._camR);
    (this.uniforms.uCamUp.value as THREE.Vector3).copy(this._camU);
    this.hero.update(this.opts.camera);
  }

  /**
   * 꺼낸 구슬 셰이더(고품질 HERO)를 첫 선택 전에 미리 컴파일 → 첫 탭에서 프레임이 멈추지 않게.
   * 첫 화면이 그려진 뒤(20프레임째) 한 번, 가능하면 병렬 컴파일(KHR_parallel_shader_compile)로.
   */
  private warmHero() {
    this.heroWarm = true;
    if (this.sel >= 0 || this.birthIdx >= 0) return;
    const m = this.hero.mesh;
    m.visible = true;
    try {
      const r = this.opts.renderer as THREE.WebGLRenderer & { compileAsync?: (o: THREE.Object3D, c: THREE.Camera, s?: THREE.Scene) => Promise<unknown> };
      if (r.compileAsync) void r.compileAsync(m, this.opts.camera, this.opts.scene).catch(() => {});
      else r.compile(m, this.opts.camera, this.opts.scene);
    } finally {
      m.visible = false;
    }
  }

  /** 화면 중앙 위쪽 (아래에 날짜 · 버튼이 놓일 자리) */
  private computeFocus() {
    const cam = this.opts.camera;
    const portrait = this.viewport.w / this.viewport.h < 1;
    const D = 7.5;
    this._a.set(0, portrait ? 0.24 : 0.16, 0.5).unproject(cam).sub(cam.position).normalize();
    this._focus.copy(cam.position).addScaledVector(this._a, D);
  }

  heroRadius(): number {
    const cam = this.opts.camera;
    const D = 7.5;
    const hH = D * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const hW = hH * (this.viewport.w / this.viewport.h);
    return Math.min(hW * 0.6, hH * 0.36);
  }

  /** 카드 배치용: 꺼낸 구슬의 화면 위치 (CSS px) */
  heroScreen(): { x: number; y: number; r: number } {
    const cam = this.opts.camera;
    this.computeFocus();
    const p = this._b.copy(this._focus).project(cam);
    const D = this._focus.distanceTo(cam.position);
    const pxPerUnit = this.viewport.h / (2 * D * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)));
    return { x: ((p.x + 1) / 2) * this.viewport.w, y: ((1 - p.y) / 2) * this.viewport.h, r: this.heroRadius() * pxPerUnit };
  }

  private bodyWorld(i: number, out: THREE.Vector3): THREE.Vector3 {
    const b = this.physics.bodies[i];
    return this.opts.jarGroup.localToWorld(out.set(b.x, b.y, b.z));
  }

  // ───────── 선택 ─────────

  /** 화면 좌표(NDC) → 구슬 index. 정확히 맞지 않으면 15% 여유 반경으로 한 번 더 (작은 화면 터치 보정) */
  pick(ndcX: number, ndcY: number): number {
    if (this.phase !== 'idle') return -1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.opts.camera);
    const inv = this._m.copy(this.opts.jarGroup.matrixWorld).invert();
    const o = ray.ray.origin.clone().applyMatrix4(inv);
    const d = ray.ray.direction.clone().transformDirection(inv);
    const test = (k: number) => {
      let best = -1;
      let bestT = Infinity;
      this.physics.bodies.forEach((b, i) => {
        if (b.frozen || this.field.isHidden(i)) return;
        const ox = o.x - b.x;
        const oy = o.y - b.y;
        const oz = o.z - b.z;
        const bb = ox * d.x + oy * d.y + oz * d.z;
        const r = b.r * k;
        const c = ox * ox + oy * oy + oz * oz - r * r;
        const h = bb * bb - c;
        if (h < 0) return;
        const t = -bb - Math.sqrt(h);
        if (t > 0 && t < bestT) {
          bestT = t;
          best = i;
        }
      });
      return best;
    };
    const exact = test(1);
    return exact >= 0 ? exact : test(1.15);
  }

  /** 구슬 꺼내기. prelude(ms): 무작위 꺼내기에서 먼저 은은히 빛나는 시간 */
  select(i: number, preludeMs = 0): boolean {
    if (this.phase !== 'idle' || i < 0 || i >= this.records.length) return false;
    const rec = this.records[i];
    const b = this.physics.bodies[i];
    b.frozen = true;
    this.sel = i;
    this.prelude = preludeMs;
    this.openT = -preludeMs;
    this.dir = 1;
    this.cardShown = false;
    this.userQ.identity();
    this.spin.set(0, 0);
    this.selectStartedAt = performance.now();
    this.lastSelectReady = null;
    this._q.set(b.qx, b.qy, b.qz, b.qw);
    this.startQ.copy(this._jarQ).multiply(this._q);
    this.hero.setLook(this.looks[i], rec.sealed);
    this.hero.setPhoto(null);
    this.hero.setTilt(null);
    this.hero.reveal = 0;
    this.hero.glassForm = 1;
    this.hero.sweep = 0;
    this.hero.coreScale = 1;
    this.hasPhoto = false;
    this.photoIdx = 0;
    this.swapStage = 0;
    this.swapK = 1;
    this.swapToken++;
    // 병 속에서 비치던 썸네일로 바로 시작 → 떠오르는 동안 같은 장면이 이어지고, 원본이 오면 선명해진다
    const thumb = rec.photoUrl && !rec.sealed ? this.atlas.get(rec.photoUrl) : null;
    if (thumb) {
      this.hero.setPhoto(this.atlas.texture, thumb.aspect, this.photoMode, thumb.rect);
      this.hasPhoto = true;
    }
    this.setPhase('opening', rec);
    const count = this.photoList(rec).length;
    if (count) this.onPhotoIndex?.(0, count);
    // 고해상도는 선택한 기억만, 지금 로딩 시작 (확대 애니메이션 동안 준비)
    if (rec.photoUrl && !rec.sealed) {
      this.onPhoto?.(thumb ? 'ready' : 'loading', rec);
      this.loadHeroPhoto(i, rec, 0, this.swapToken);
    } else {
      this.onPhoto?.('none', rec);
    }
    return true;
  }

  private photoList(rec: OrbRecord): string[] {
    if (rec.sealed) return [];
    return rec.photoUrls?.length ? rec.photoUrls : rec.photoUrl ? [rec.photoUrl] : [];
  }

  private loadHeroPhoto(i: number, rec: OrbRecord, idx: number, token: number) {
    const url = this.photoList(rec)[idx];
    if (!url) return;
    void this.photos.load(url).then((pt) => {
      if (token !== this.swapToken || this.sel !== i || this.records[i]?.id !== rec.id || this.dir < 0) return;
      if (pt) {
        this.hero.setPhoto(pt.tex, pt.aspect, this.photoMode);
        this.hasPhoto = true;
        this.onPhoto?.('ready', rec);
      } else if (!this.hasPhoto || idx > 0) {
        // 넘긴 사진을 못 불러오면 이전 사진 대신 빛만 (잘못된 사진이 남지 않게)
        if (idx > 0) this.hero.setPhoto(null);
        this.hasPhoto = idx > 0 ? false : this.hasPhoto;
        this.onPhoto?.('fallback', rec);
      }
      if (this.swapStage === 2) {
        this.swapStage = 3;
        this.swapT = 0;
      }
    });
  }

  /** 여러 장 사진: 빛 속으로 흐려졌다가 다음 장면이 맺힌다 (꺼낸 상태에서만) */
  nextPhoto(step: 1 | -1 = 1): boolean {
    if (this.sel < 0 || this.dir < 0 || this.phase !== 'open' || this.swapStage !== 0) return false;
    const rec = this.records[this.sel];
    const list = rec ? this.photoList(rec) : [];
    if (list.length < 2) return false;
    this.photoIdx = (this.photoIdx + step + list.length) % list.length;
    this.swapStage = 1;
    this.swapT = 0;
    this.swapToken++;
    this.onPhotoIndex?.(this.photoIdx, list.length);
    return true;
  }

  get photoIndex(): { index: number; count: number } {
    const rec = this.selectedRecord;
    return { index: this.photoIdx, count: rec ? this.photoList(rec).length : 0 };
  }

  /** 꺼낸 구슬 안쪽을 눌렀는지 (사진 넘김용, CSS px) */
  hitHero(x: number, y: number): boolean {
    if (this.sel < 0 || this.phase !== 'open') return false;
    const h = this.heroScreen();
    return Math.hypot(x - h.x, y - h.y) < h.r * 0.9;
  }

  close(): void {
    if (this.sel < 0 || this.dir < 0) return;
    this.dir = -1;
    if (this.cardShown) {
      this.cardShown = false;
      this.onCard?.(this.records[this.sel] ?? null, false);
    }
    this.setPhase('closing', this.records[this.sel] ?? null);
  }

  /** 꺼낸 구슬 손가락 회전 (px) */
  rotateHero(dx: number, dy: number) {
    if (this.sel < 0) return;
    this._q2.setFromEuler(new THREE.Euler(dy * 0.009, dx * 0.009, 0));
    this.userQ.premultiply(this._q2);
    this.spin.set(dx, dy);
  }

  setPhotoMode(m: PhotoMode) {
    this.photoMode = m;
    this.hero.setPhotoMode(m);
  }

  get selectedRecord(): OrbRecord | null {
    return this.sel >= 0 ? this.records[this.sel] ?? null : null;
  }

  private setPhase(p: OrbPhase, rec: OrbRecord | null) {
    this.phase = p;
    this.onPhase?.(p, rec);
  }

  private updateSelection(dms: number, dt: number) {
    const i = this.sel;
    const T = OPEN_T;
    this.openT += this.dir * dms * (this.dir < 0 ? 1.7 : 1);
    if (this.dir > 0) this.openT = Math.min(this.openT, T.reveal1);
    const t = this.openT;

    // 닫기 완료 → 원래 자리로 (물리 바디는 움직이지 않았으므로 정확히 같은 위치)
    if (this.dir < 0 && t <= -this.prelude) {
      this.finishClose();
      return;
    }
    if (this.dir > 0 && this.phase === 'opening' && t >= T.open) this.setPhase('open', this.records[i]);
    if (this.dir > 0 && !this.cardShown && t >= T.card) {
      this.cardShown = true;
      this.onCard?.(this.records[i], true);
    }
    if (this.lastSelectReady === null && t >= 0) this.lastSelectReady = performance.now() - this.selectStartedAt;

    const glowIn = t < 0 ? smooth((t + this.prelude) / Math.max(1, this.prelude)) * (0.6 + 0.4 * Math.sin(((t + this.prelude) / 140) * Math.PI)) : clamp01(t / T.touch);
    const heroOn = t >= T.touch;
    this.field.setGlow(i, heroOn ? 0 : Math.max(0, glowIn));
    this.field.setHidden(i, heroOn);
    this.hero.setVisible(heroOn);
    const dimK = smooth((t - T.touch) / 350);
    this.uniforms.uDim.value = dimK;
    const scrimA = (this.backdrop === 'night' ? 0.34 : 0.42) * smooth((t - T.touch) / (T.move - T.touch));
    this.setScrim(scrimA);
    if (!heroOn) {
      this.hero.auraStrength = 0;
      return;
    }

    const u = ease((t - T.touch) / (T.move - T.touch));
    const S = this.bodyWorld(i, this._a);
    const E = this._focus;
    const camDir = this._d.copy(this.opts.camera.position).sub(E).normalize();
    const P1 = this._b.copy(S).add(this._s.set(0, 1.5, 0));
    const P2 = this._c.copy(E).addScaledVector(camDir, -1.0).add(this._s.set(0, 0.5, 0));
    bezier(this.hero.position, S, P1, P2, E, u);
    const r0 = this.physics.bodies[i].r * this.opts.jarGroup.scale.x;
    const rk = ease((t - 350) / (T.move - 350));
    this.hero.radius = THREE.MathUtils.lerp(r0, this.heroRadius(), rk);

    // 회전: 병 속 자세 → 정면 자세, 손가락 회전 + 관성 + 아주 느린 자연 흔들림
    if (this.spin.lengthSq() > 0.02) {
      this.spin.multiplyScalar(Math.pow(0.9, dt * 60));
      this._q2.setFromEuler(new THREE.Euler(this.spin.y * 0.004, this.spin.x * 0.004, 0));
      this.userQ.premultiply(this._q2);
    }
    if (this.dir < 0) this.userQ.slerp(this._q2.identity(), clamp01(dt * 6));
    const sway = this._q2.setFromEuler(new THREE.Euler(Math.sin(this.time * 0.35) * 0.06, Math.sin(this.time * 0.27) * 0.12, 0));
    this._q.copy(this.startQ).slerp(sway, u);
    this.hero.quaternion.copy(this.userQ).multiply(this._q);

    this.hero.setGlow(1 - 0.7 * smooth((t - 500) / 800));
    this.hero.setTilt(this.userQ);
    this.updatePhotoSwap(dms, i);
    // 사진이 없어도 구름이 조금 걷히며 안쪽 빛이 또렷해진다 (봉인된 편지는 그대로 가려 둠)
    const rev = this.hasPhoto || !this.records[i]?.sealed ? smooth((t - T.reveal0) / (T.reveal1 - T.reveal0)) : 0;
    this.hero.reveal = rev * this.swapK;
    this.hero.auraStrength = 0.5 * smooth((t - 500) / 600) * (1 - 0.6 * rev);
  }

  private updatePhotoSwap(dms: number, i: number) {
    if (this.swapStage === 0) {
      this.swapK = 1;
      return;
    }
    const D = 380;
    this.swapT += dms;
    if (this.swapStage === 1) {
      this.swapK = 1 - 0.85 * smooth(this.swapT / D);
      if (this.swapT >= D) {
        this.swapStage = 2;
        const rec = this.records[i];
        // 같은 장이 이미 캐시에 있으면 then 이 곧바로 3단계로 넘긴다
        if (rec) this.loadHeroPhoto(i, rec, this.photoIdx, this.swapToken);
        this.swapT = 0;
      }
    } else if (this.swapStage === 2) {
      this.swapK = 0.15;
      if (this.swapT > 4000) {
        this.swapStage = 3; // 응답 없음 → 빛만이라도 복귀
        this.swapT = 0;
      }
    } else {
      this.swapK = 0.15 + 0.85 * smooth(this.swapT / D);
      if (this.swapT >= D) {
        this.swapStage = 0;
        this.swapK = 1;
      }
    }
  }

  private finishClose() {
    const i = this.sel;
    this.hero.setVisible(false);
    this.hero.auraStrength = 0;
    this.hero.setPhoto(null);
    this.hero.setTilt(null);
    this.swapStage = 0;
    this.swapK = 1;
    this.swapToken++;
    this.hero.reveal = 0;
    this.setScrim(0);
    this.uniforms.uDim.value = 0;
    if (i >= 0 && i < this.physics.bodies.length) {
      const b = this.physics.bodies[i];
      b.frozen = false;
      b.sleeping = true; // 정확히 원래 자리 — 다시 굴리지 않는다
      this.field.setHidden(i, false);
      this.field.setGlow(i, 0);
    }
    const rec = this.records[i] ?? null;
    this.sel = -1;
    this.setPhase('idle', rec);
  }

  private setScrim(a: number) {
    (this.scrim.material as THREE.ShaderMaterial).uniforms.uAlpha.value = a;
    this.scrim.visible = a > 0.002;
  }

  /** 기록이 바뀌는 등 예외 상황: 애니메이션 없이 즉시 원상태 */
  resetInteraction() {
    if (this.sel >= 0) {
      if (this.cardShown) this.onCard?.(this.records[this.sel] ?? null, false);
      this.cardShown = false;
      this.finishClose();
    }
    if (this.birthIdx >= 0) this.finishBirth(true);
  }

  // ───────── 흔들기 ─────────

  shake(): boolean {
    if (this.phase !== 'idle') return false;
    this.physics.triggerShake(1);
    return true;
  }

  get shakeOffset() {
    return this.physics.shakeOffset;
  }

  private handleImpact(speed: number) {
    const now = performance.now();
    if (now - this.lastImpactAt < 70) return;
    this.lastImpactAt = now;
    this.onImpact?.(Math.min(1, speed / 8));
  }

  // ───────── 탄생 ─────────

  /** 이미 records 에 (frozenIds 로) 들어 있는 기록의 탄생 연출을 시작 */
  startBirth(id: string): boolean {
    const i = this.index.get(id);
    if (i === undefined || this.phase !== 'idle') return false;
    const rec = this.records[i];
    this.birthIdx = i;
    this.birthT = 0;
    this.chimed = false;
    const b = this.physics.bodies[i];
    b.frozen = true;
    this.field.setHidden(i, true);
    if (this.reducedMotion) {
      // 움직임 줄이기: 비행 · 입자 없이 병 안 자리에서 은은하게 빛나며 나타남
      this.dropIntoJar(i, true);
      this.birthT = BIRTH_T.drop;
      this.chimed = true;
      this.onBirthChime?.();
      this.setPhase('birth', rec);
      return true;
    }
    this.hero.setLook(this.looks[i], rec.sealed);
    this.hero.setPhoto(null);
    this.hero.reveal = 0;
    this.hero.setGlow(0.6);
    this.hero.quaternion.identity();
    this.particles.setLook(this.looks[i]);
    this.particles.points.visible = true;
    this.hero.setVisible(true);
    this.setPhase('birth', rec);
    return true;
  }

  skipBirth() {
    if (this.birthIdx < 0) return;
    if (this.birthT < BIRTH_T.float) {
      this.birthT = BIRTH_T.float;
      if (!this.chimed) {
        this.chimed = true;
        this.onBirthChime?.();
      }
    }
  }

  private dropIntoJar(i: number, instant: boolean) {
    const b = this.physics.bodies[i];
    this.physics.drop(b.id, 0, 4.2, 0, instant ? -1 : -3);
    if (instant) {
      // 보이지 않게 즉시 안착
      for (let k = 0; k < 240 && this.physics.isActive; k++) this.physics.update(1 / 60);
    }
    this.field.setHidden(i, false);
    this.matricesDirty = true;
    this.jarPulse = 1;
  }

  private updateBirth(dms: number) {
    const i = this.birthIdx;
    const B = BIRTH_T;
    this.birthT += dms;
    const t = this.birthT;
    if (this.reducedMotion || t >= B.drop) {
      if (!this.reducedMotion && this.hero.mesh.visible) {
        this.hero.setVisible(false);
        this.dropIntoJar(i, false);
      }
      // 감속 모드: 자리에서 은은하게 빛남
      const g = this.reducedMotion ? Math.max(0, 1 - (t - B.drop) / 1200) : 0;
      this.field.setGlow(i, g);
      this.hero.setVisible(false);
      if (g <= 0) this.finishBirth(false);
      this.particles.points.visible = false;
      this.setScrim(0);
      return;
    }
    const E = this._focus;
    const rB = this.heroRadius() * 0.5;
    const prog = clamp01(t / B.condense);
    const fade = 1 - smooth((t - (B.condense - 200)) / 400);
    this.particles.set(E, rB, prog, this.time, fade, this.uniforms.uPx.value as number);
    this.particles.points.visible = fade > 0.01;
    this.setScrim(0.22 * smooth(t / 500) * (1 - smooth((t - B.float) / (B.drop - B.float))));

    const core = 0.12 + 0.88 * smooth((t - 400) / (B.condense - 400));
    this.hero.coreScale = core;
    this.hero.glassForm = smooth((t - B.condense) / (B.glass - B.condense));
    this.hero.sweep = clamp01((t - (B.condense + 150)) / 650);
    this.hero.auraStrength = 0.35 * smooth((t - 300) / 600) * (1 - smooth((t - B.float) / 400));
    if (!this.chimed && t >= B.glass) {
      this.chimed = true;
      this.onBirthChime?.();
    }

    if (t < B.float) {
      const bob = Math.sin((t / 1000) * 2.4) * 0.06 * smooth((t - B.glass) / 300);
      this.hero.position.copy(E).add(this._s.set(0, bob, 0));
      this.hero.radius = rB * (0.92 + 0.08 * smooth(t / B.condense));
      this._q2.setFromEuler(new THREE.Euler(0, (t / 1000) * 0.35, 0));
      this.hero.quaternion.copy(this._q2);
    } else {
      // 병 입구로 날아가 작아지며 들어감 → 물리로 인계
      const u = ease((t - B.float) / (B.drop - B.float));
      const mouth = this.opts.jarGroup.localToWorld(this._b.set(0, 4.3, 0));
      const P1 = this._c.copy(E).add(this._s.set(0, 0.7, 0));
      const P2 = this._d.copy(mouth).add(this._s.set(0, 1.6, 0));
      bezier(this.hero.position, E, P1, P2, mouth, u);
      const rBody = this.physics.bodies[i].r * this.opts.jarGroup.scale.x;
      this.hero.radius = THREE.MathUtils.lerp(rB, rBody, u);
    }
  }

  private finishBirth(silent: boolean) {
    const i = this.birthIdx;
    if (i < 0) return;
    const rec = this.records[i];
    // 중간에 끊긴 경우(기록 변경 · 화면 이탈)만 즉시 안착. 정상 종료는 이미 물리로 떨어지는 중
    if (this.physics.bodies[i]?.frozen) this.dropIntoJar(i, true);
    this.hero.setVisible(false);
    void silent;
    this.particles.points.visible = false;
    this.field.setGlow(i, 0);
    this.birthIdx = -1;
    this.setScrim(0);
    this.setPhase('idle', rec ?? null);
    if (rec) this.onBirthDone?.(rec.id);
  }

  get isBirthing() {
    return this.birthIdx >= 0;
  }

  // ───────── 통계 · 정리 ─────────

  stats(): OrbStats {
    return {
      orbs: this.records.length,
      physicsActive: this.physics.activeCount,
      photoTextures: this.photos.size,
      photoBytes: this.photos.bytes + (this.atlas.loadedCount ? this.atlas.bytes : 0),
      atlasPhotos: this.atlas.loadedCount,
      atlasThumbs: this.atlas.counts.thumb,
      atlasOriginals: this.atlas.counts.original,
      fieldPhotos: this.fieldPhotoCount,
      phase: this.phase,
      selectReadyMs: this.lastSelectReady,
    };
  }

  /** 디버그 · 테스트: 선택 타임라인 시각 강제 (ms) */
  debugSetOpenTime(ms: number) {
    if (this.sel < 0) return;
    this.openT = ms;
  }
  debugSetBirthTime(ms: number) {
    if (this.birthIdx < 0) return;
    this.birthT = ms;
  }

  dispose() {
    this.swapJarGlass(false);
    this.field.mesh.removeFromParent();
    this.field.dispose();
    this.hero.dispose();
    this.scrim.removeFromParent();
    (this.scrim.material as THREE.Material).dispose();
    this.scrim.geometry.dispose();
    this.particles.dispose();
    this.orbGlass.dispose();
    this.photos.dispose();
    this.atlas.dispose();
  }
}

export { QUALITY_TIERS };
