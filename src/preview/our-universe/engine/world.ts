/**
 * 3D 세계 — 렌더러·격납고·우주선·효과·피드백·제스처를 묶는 단일 진입점.
 * React 는 이 객체를 만들고/버리기만 한다 (프레임 단위 갱신은 전부 여기서).
 */
import * as THREE from 'three';
import type { DesignId, PartKey } from '@/features/our-universe/stages';
import { chunksNeeded, STAGES } from '@/features/our-universe/stages';
import type { Customization } from '@/features/our-universe/customization';
import { ORDER, Stage3D, type QualityTier } from './core';
import { CameraDirector, type FrameRequest } from './camera';
import { SpaceView, locationFor, locationInfo, type Facts, type LocationId, type LocationInfo } from './spaceview';
import { disposeSpaceTextures } from './space';
import { createHangarEnv, createMatLib, type MatLib } from './materials';
import { Hangar } from './hangar';
import { ShipModel } from './ship';
import { Beam, Puffs, Rings, Sparks, Sweep } from './effects';
import { HapticKit, SoundKit } from './feedback';
import { GestureLayer } from './gestures';

export type ViewMode = 'exterior' | 'xray' | 'exploded' | 'inspect' | 'engine' | 'cockpit' | 'flight';

export class World {
  readonly stage: Stage3D;
  mats: MatLib;
  readonly hangar: Hangar;
  ship: ShipModel | null = null;
  readonly sound = new SoundKit();
  readonly haptic = new HapticKit();
  readonly gestures: GestureLayer;
  readonly fx: { sparks: Sparks; puffs: Puffs; smoke: Puffs; beamL: Beam; beamR: Beam; rings: Rings; sweep: Sweep };
  readonly timing: Record<string, number>;
  design: DesignId;
  quality: 'hi' | 'mobile';
  private shakeAmp = 0;
  private shakeT = 0;
  private offFrame: () => void;
  private offFrames: (() => void)[] = [];
  readonly cam: CameraDirector;
  /** 연출 중 연속 가림 감시 (로봇팔이 시선에 들어오면 다시 프레이밍) */
  guard = false;
  private guardT = 0;
  private env: THREE.Texture;
  /** 화면에 표시 중인 진행 단계 (조립 완료 기준) */
  shownUpTo = 0;
  /** 언박싱 → 조립 인계 (부품을 잡은 로봇팔 + 출발 자세) */
  handoff: { key: PartKey; node: THREE.Vector3; release: (keep?: boolean) => void } | null = null;
  /** 최근 운송 케이스 (테스트 검사용) */
  lastCase: import('./case').TransportCase | null = null;
  mode: ViewMode = 'exterior';
  private disposed = false;
  roomLoop: ReturnType<SoundKit['loop']> | null = null;

  constructor(host: HTMLElement, design: DesignId, tier: QualityTier) {
    this.design = design;
    this.quality = tier === 'high' ? 'hi' : 'mobile';
    this.stage = new Stage3D(host, tier);
    this.timing = this.stage.loads;
    this.stage.scene.background = new THREE.Color('#0d0c0b');
    this.stage.scene.fog = new THREE.Fog('#0d0c0b', 14, 34);
    this.env = createHangarEnv(this.stage.renderer, 'hangar');
    this.stage.scene.environment = this.env;
    this.mats = createMatLib(design, tier);
    this.hangar = new Hangar(this.mats, tier);
    this.stage.scene.add(this.hangar.group);
    const sparks = new Sparks(tier === 'low' ? 90 : 220);
    const puffs = new Puffs(tier === 'low' ? 60 : 140, '#ece6dc', false, 0.45);
    const smoke = new Puffs(tier === 'low' ? 40 : 110, '#cfc6ba', false, 0.32);
    const beamL = new Beam('#ffb36b');
    const beamR = new Beam('#9fd3ff');
    const rings = new Rings();
    const sweep = new Sweep();
    this.fx = { sparks, puffs, smoke, beamL, beamR, rings, sweep };
    this.stage.scene.add(sparks.points, puffs.points, smoke.points, beamL.mesh, beamR.mesh, rings.group, sweep.light);
    this.gestures = new GestureLayer(host, {
      camera: this.stage.camera,
      sound: this.sound,
      haptic: this.haptic,
      wake: () => this.stage.wake(1500),
      interact: (on) => (this.stage.interacting = Math.max(0, this.stage.interacting + (on ? 1 : -1))),
    });
    this.cam = new CameraDirector(this.hangar);
    // 프레임 순서 고정: 입력(제스처) → 연출(디렉터, 별도 등록) → 따라가기(로봇팔 목표) → 시뮬레이션(pivot·관절) → 화면(흔들림)
    let lastNow = performance.now();
    let raw = 0;
    this.offFrames.push(
      this.stage.onFrame((dt) => {
        const now = performance.now();
        raw = Math.min(0.1, (now - lastNow) / 1000);
        lastNow = now;
        this.gestures.frame(dt, raw);
      }, ORDER.INPUT),
      this.stage.onFrame((dt, t) => this.simulate(dt, t), ORDER.SIM),
      this.stage.onFrame(() => this.view(raw), ORDER.VIEW),
    );
    this.offFrame = () => this.offFrames.splice(0).forEach((f) => f());
    this.stage.onContextRestored = () => {
      // 컨텍스트 복구: 환경맵 재생성 (지오메트리·재질은 three 가 다시 업로드)
      this.env.dispose();
      this.env = createHangarEnv(this.stage.renderer, 'hangar');
      this.stage.scene.environment = this.env;
    };
  }

  async init(custom: Customization) {
    await this.hangar.load(this.quality, this.timing);
    await this.loadShip(this.design, custom, 0);
  }

  async loadShip(design: DesignId, custom: Customization, upTo: number) {
    if (this.ship) {
      this.ship.dispose();
      this.ship = null;
    }
    if (design !== this.design) {
      this.mats.dispose();
      this.mats = createMatLib(design, this.stage.tier);
      // 격납고는 공유 재질 이름만 쓰므로 새 라이브러리로 다시 연결
      this.hangar.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.userData.matName) m.material = this.mats.get(m.userData.matName);
      });
      this.hangar.mats = this.mats;
    }
    this.design = design;
    const ship = new ShipModel(design, this.quality, this.mats, this.stage.tier, this.timing);
    ship.custom = custom;
    this.ship = ship;
    this.stage.scene.add(ship.group);
    this.hangar.setCradle(ship.meta.cradle);
    const t0 = performance.now();
    await ship.ensure(chunksNeeded(Math.max(upTo, 2), 1));
    this.timing[`ship-${design} 첫 표시`] = Math.round(performance.now() - t0);
    if (this.disposed) return;
    ship.applyCustom(custom);
    this.show(upTo);
    // 남은 청크는 쉬는 시간에 미리 받아 둔다
    ship.prefetch(['structure', 'hull', 'cockpit', 'systems']);
    this.warmup();
  }

  /** 셰이더 사전 컴파일 — 첫 조립 순간의 끊김 방지 */
  warmup() {
    const r = this.stage.renderer as THREE.WebGLRenderer & { compileAsync?: (s: THREE.Object3D, c: THREE.Camera) => Promise<void> };
    if (r.compileAsync) void r.compileAsync(this.stage.scene, this.stage.camera).catch(() => undefined);
    this.stage.wake(400);
  }

  /** 정적 표시: n 단계까지 조립된 모습 */
  show(n: number) {
    this.shownUpTo = n;
    const ship = this.ship;
    if (ship) {
      // 필요한 청크가 아직 없으면 불러온 뒤 같은 단계로 다시 표시 (지연 로딩)
      const need = chunksNeeded(Math.max(n, 2), 1).filter((c) => !ship.loadedChunks.has(c));
      if (need.length) {
        void ship.ensure(need).then(() => {
          if (this.ship === ship && this.shownUpTo === n) this.show(n);
        });
      }
      ship.setVisibleUpTo(n);
      for (const p of ship.parts.values()) {
        p.over = {};
        ship.heat(p.key, 0, 0);
        // 인계 중인 부품은 잡힌 자리 그대로 (홈으로 순간이동 금지)
        if (this.handoff?.key !== p.key) ship.resetPart(p.key);
      }
      ship.fold = { wings: 1, gear: 1, mast: 1, solar: 1 };
      ship.throttle = 0;
      ship.spin.on = false;
      // 발사 이후 지속 환경: 장소별 기본 자세(비행 = 착륙장치 접힘)로 되돌린다
      this.space?.applyRest();
      ship.engraveK = 1;
      ship.initialsK = 1;
      ship.screenBoot = n >= 18 ? 1 : 0;
      ship.bootLevels = [1, 1, 1, 1];
      ship.redrawDecals();
      this.mats.setLightsOn(n >= 26 ? 1 : 0);
      this.mats.uniforms.uFlow.value = n >= 7 ? 0.35 : 0;
    }
    this.hangar.setProgress(n);
    this.hangar.doorK = n >= 30 ? 1 : 0;
    this.drawMonitors();
    this.stage.wake(600);
  }

  drawMonitors(extra?: { title: string; big: string; sub: string; bar?: number }) {
    const n = this.shownUpTo;
    const next = STAGES[n] ?? null;
    this.hangar.drawMonitors([
      { title: '조립 진행', big: `${n} / 30`, sub: n >= 30 ? '발사 준비 완료' : '단계 완료', bar: n / 30 },
      extra ?? { title: '다음 부품', big: next ? next.title : '탐사 시작', sub: next ? next.show : '우리의 우주로', bar: undefined },
      { title: '시스템', big: n >= 18 ? 'ONLINE' : n >= 15 ? 'POWER' : 'STANDBY', sub: n >= 8 ? '추진 · 연료 정상' : '골격 조립 중' },
    ]);
  }

  ensureChunksFor(stageN: number) {
    const ship = this.ship;
    if (!ship) return Promise.resolve();
    return ship.ensure(chunksNeeded(stageN, 1));
  }

  /** 동작 줄이기: 진동·슬로모션 없음, 카메라 이동 단축 */
  reduced = false;

  shake(amp: number) {
    if (this.reduced) return;
    this.shakeAmp = Math.max(this.shakeAmp, amp);
  }

  /** 최종 변환 확정: 우주선 pivot · 로봇팔 관절 · 입자 */
  private simulate(dt: number, t: number) {
    this.ship?.update(dt, t);
    this.hangar.update(dt, t);
    this.mats.setFlowTime(t);
    const vh = this.stage.renderer.domElement.clientHeight || 800;
    for (const p of [this.fx.sparks, this.fx.puffs, this.fx.smoke]) {
      p.setViewport(vh);
      p.update(dt);
    }
    this.fx.rings.update(dt);
    this.envUpdate?.(dt, t);
    if (this.fx.sparks.alive || this.fx.puffs.alive || this.fx.smoke.alive || this.fx.rings.alive || this.hangar.armsMoving) this.stage.wake(150);
  }
  /** 지속 환경(우주·착륙지) 갱신 훅 */
  envUpdate: ((dt: number, t: number) => void) | null = null;

  /** 렌더 직전: 카메라 흔들림 + 연속 가림 감시 */
  private view(raw: number) {
    // 흔들림: 61Hz/47Hz 사인(버징 떨림) 대신 부드러운 값 노이즈(약 9Hz) + 빠른 감쇠 → '묵직한 충격'
    if (this.shakeAmp > 0.0005) {
      this.shakeT += raw;
      const a = this.shakeAmp;
      this.stage.camera.rotateX(vnoise(this.shakeT * 9) * a * 0.01);
      this.stage.camera.rotateY(vnoise(this.shakeT * 9 + 37.1) * a * 0.01);
      this.shakeAmp *= Math.pow(0.03, raw);
      this.stage.wake(200);
    }
    // 손가락이 닿아 있는 동안에는 재구도하지 않는다 (화면↔3D 매핑이 손 아래에서 바뀌면 부품이 튄다)
    if (this.guard && !this.stage.flying && this.hangar.group.visible && this.stage.interacting === 0) {
      this.guardT += raw;
      if (this.guardT > 0.5) {
        this.guardT = 0;
        const occ = this.cam.currentOcclusion(this.stage.camera.position);
        if (occ > 0.34 && this.cam.last) this.frameReq({ ...this.cam.last, dur: 0.9 });
      }
    }
  }

  /**
   * 우주선 기준 카메라 이동 — 가림 회피(CameraDirector) + 보이는 영역 맞춤.
   * subject: 반드시 보여야 하는 경계 상자 (부품 + 결합 지점)
   */
  frameOn(target: THREE.Vector3, distance: number, azimuthDeg: number, elevDeg: number, dur = 1.2, fov?: number | null, subject?: THREE.Box3 | null) {
    this.frameReq({ target: target.clone(), distance, az: azimuthDeg, el: elevDeg, dur, fov, subject: subject ?? null });
  }

  frameReq(req: FrameRequest) {
    const st = this.stage;
    this.cam.restore();
    // 직전 샷에서 벽 때문에 넓혔던 화각은 그 샷에만 — 다음 요청은 원래 화각 기준
    const keep = this.widenedFrom;
    this.widenedFrom = undefined;
    const fov = req.fov === undefined ? (keep !== undefined ? keep : st.camera.fov) : (req.fov ?? st.baseFov);
    const from = { p: st.camera.position.clone(), t: st.controls.target.clone() };
    // 매 프레임 추적 이동(dur 아주 짧음)은 가림 탐색 없이 — 연출이 직접 경로를 정한 경우
    const free = req.free || req.dur < 0.15 || !this.hangar.group.visible;
    const r = this.cam.solve({ ...req, free }, from, { fov, aspect: st.camera.aspect, usable: st.usableFrac }, (k, toP, toT) => Stage3D.pathPoint(from.p, from.t, toP, toT, k));
    if (r.faded.length) this.cam.fade(r.faded);
    if (r.fov !== undefined) {
      this.widenedFrom = fov;
      st.flyTo(r.pos, r.target, req.dur, r.fov);
    } else st.flyTo(r.pos, r.target, req.dur, req.fov !== undefined ? req.fov : keep !== undefined ? keep : undefined);
  }
  /** 넓히기 전 화각 (넓힌 샷이 끝나면 되돌림) */
  private widenedFrom: number | undefined;

  /** 기본 전체 샷 */
  overview(dur = 1.2) {
    const h = this.ship?.meta.height ?? 5;
    const portrait = this.stage.camera.aspect < 0.8;
    // 피사체 = 보이는 우주선 전체 → 벽 때문에 물러설 수 없으면 해결기가 화각을 넓혀 맞춘다 (키 큰 A 의 머리가 HUD 밑으로 잘렸다)
    let subj: THREE.Box3 | null = null;
    if (this.ship) {
      const b = new THREE.Box3().setFromObject(this.ship.group);
      if (!b.isEmpty() && b.max.y - b.min.y > 0.5) subj = b;
    }
    this.frameOn(new THREE.Vector3(0, h * 0.5, 0), portrait ? h * 1.7 : h * 1.45, 16, 10, dur, null, subj);
  }

  /** 인계 취소: 팔을 놓고 부품을 숨김 상태로 되돌림 */
  clearHandoff() {
    const h = this.handoff;
    if (!h) return;
    this.handoff = null;
    h.release();
    if (this.ship) {
      this.ship.hold(h.key, false);
      this.ship.resetPart(h.key);
    }
  }

  // ───────── 지속 환경 (발사 이후 기본 화면) ─────────
  space: SpaceView | null = null;
  private spaceKey = '';
  private ambientRelease: (() => void) | null = null;
  /** 재방문 중인 장소 (null = 현재 위치) */
  visiting: LocationId | null = null;
  homeFacts: (Facts & { launched: boolean }) | null = null;

  /** 현재 장소 (재방문 포함) */
  get location(): LocationInfo | null {
    const f = this.homeFacts;
    if (!f) return null;
    if (this.visiting) return locationInfo(this.visiting);
    return locationFor(f.count, f.launched);
  }

  /**
   * 기본 화면으로: 발사 전 = 격납고, 발사 후 = 진행도에 맞는 장소.
   * 같은 장소·같은 사실이면 다시 만들지 않는다 (새로고침·재진입 시 상태에서 그대로 복원).
   */
  async goHome(facts: Facts & { launched: boolean }, dur = 1.2) {
    this.homeFacts = facts;
    const loc = this.location;
    if (!loc) {
      this.visiting = null;
      this.leaveHome();
      this.show(this.shownUpTo);
      this.overview(dur);
      return;
    }
    const key = `${loc.id}|${facts.count}|${facts.initials.join('')}|${facts.shipName}|${facts.planetName ?? ''}`;
    if (!this.space || this.spaceKey !== key) {
      this.leaveHome();
      this.show(30);
      this.space = new SpaceView(this, loc, { count: facts.count, initials: facts.initials, shipName: facts.shipName, planetName: facts.planetName });
      this.spaceKey = key;
      this.ambientRelease = this.stage.ambientHold();
      await this.space.ready;
      if (this.disposed) return;
    }
    this.space?.applyRest();
    const v = this.space?.defaultView();
    if (!v) return;
    const c = this.stage.controls;
    c.minDistance = v.minD;
    c.maxDistance = v.maxD;
    c.maxPolarAngle = v.maxPolar;
    c.autoRotate = loc.kind !== 'surface' && !this.reduced;
    c.autoRotateSpeed = 0.18;
    this.frameReq({ target: v.target, distance: v.dist, az: v.az, el: v.el, dur, fov: null, free: true });
  }

  /** 지나온 장소 다시 보기 (진행도는 바뀌지 않음) — null 이면 현재 위치로 */
  async visit(id: LocationId | null) {
    this.visiting = id;
    if (this.homeFacts) await this.goHome(this.homeFacts, 1.0);
  }

  /** 지속 환경 해제 → 격납고 */
  leaveHome() {
    if (this.space) {
      this.space.dispose();
      this.space = null;
      this.spaceKey = '';
    }
    this.ambientRelease?.();
    this.ambientRelease = null;
    this.hangar.group.visible = true;
    this.stage.scene.background = new THREE.Color('#0d0c0b');
    this.stage.scene.fog = new THREE.Fog('#0d0c0b', 14, 34);
    this.stage.scene.environment = this.env;
    if (this.ship) {
      this.ship.group.position.set(0, 0, 0);
      this.ship.group.rotation.set(0, 0, 0);
    }
    const c = this.stage.controls;
    c.minDistance = 2.2;
    c.maxDistance = 8.2;
    c.maxPolarAngle = Math.PI * 0.53;
    c.autoRotate = false;
    this.stage.camera.far = 400;
    this.stage.camera.updateProjectionMatrix();
  }

  installed(key: PartKey) {
    return this.ship?.isInstalled(key) ?? false;
  }

  dispose() {
    this.disposed = true;
    this.offFrame();
    this.cam.restore();
    this.space?.dispose();
    this.ambientRelease?.();
    disposeSpaceTextures();
    this.roomLoop?.stop(0.1);
    this.gestures.dispose();
    this.haptic.dispose();
    this.sound.dispose();
    this.ship?.dispose();
    this.hangar.dispose();
    this.fx.beamL.dispose();
    this.fx.beamR.dispose();
    this.fx.rings.dispose();
    this.fx.sweep.dispose();
    this.fx.sparks.dispose();
    this.fx.puffs.dispose();
    this.fx.smoke.dispose();
    this.mats.dispose();
    this.env.dispose();
    this.stage.dispose();
  }
}

/** 1D 값 노이즈 (-1..1, 부드러운 보간) */
function vnoise(x: number) {
  const i = Math.floor(x);
  const f = x - i;
  const h = (n: number) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}
