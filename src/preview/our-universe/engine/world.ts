/**
 * 3D 세계 — 렌더러·격납고·우주선·효과·피드백·제스처를 묶는 단일 진입점.
 * React 는 이 객체를 만들고/버리기만 한다 (프레임 단위 갱신은 전부 여기서).
 */
import * as THREE from 'three';
import type { DesignId, PartKey } from '@/features/our-universe/stages';
import { chunksNeeded, STAGES } from '@/features/our-universe/stages';
import type { Customization } from '@/features/our-universe/customization';
import { Stage3D, type QualityTier } from './core';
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
  private env: THREE.Texture;
  /** 화면에 표시 중인 진행 단계 (조립 완료 기준) */
  shownUpTo = 0;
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
    });
    let lastNow = performance.now();
    this.offFrame = this.stage.onFrame((dt, t) => {
      const now = performance.now();
      const raw = Math.min(0.1, (now - lastNow) / 1000);
      lastNow = now;
      this.frame(dt, t, raw);
    });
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
        ship.resetPart(p.key);
      }
      ship.fold = { wings: 1, gear: 1, mast: 1, solar: 1 };
      ship.throttle = 0;
      ship.spin.on = false;
      ship.engraveK = 1;
      ship.initialsK = 1;
      ship.screenBoot = n >= 18 ? 1 : 0;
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

  private frame(dt: number, t: number, raw: number) {
    this.ship?.update(dt, t);
    this.hangar.update(dt, t);
    this.mats.setFlowTime(t);
    const vh = this.stage.renderer.domElement.clientHeight || 800;
    for (const p of [this.fx.sparks, this.fx.puffs, this.fx.smoke]) {
      p.setViewport(vh);
      p.update(dt);
    }
    this.fx.rings.update(dt);
    this.gestures.frame(dt, raw);
    // 카메라 미세 진동 (OrbitControls 가 매 프레임 lookAt 을 다시 하므로 누적되지 않는다)
    if (this.shakeAmp > 0.0005) {
      this.shakeT += raw;
      const a = this.shakeAmp;
      this.stage.camera.rotateX(Math.sin(this.shakeT * 61) * a * 0.012);
      this.stage.camera.rotateY(Math.sin(this.shakeT * 47 + 1) * a * 0.012);
      this.shakeAmp *= Math.pow(0.08, raw);
      this.stage.wake(200);
    }
    if (this.fx.sparks.alive || this.fx.puffs.alive || this.fx.smoke.alive || this.fx.rings.alive || this.hangar.armsMoving) this.stage.wake(150);
  }

  /** 우주선 기준 카메라 이동 */
  frameOn(target: THREE.Vector3, distance: number, azimuthDeg: number, elevDeg: number, dur = 1.2, fov?: number) {
    const az = (azimuthDeg * Math.PI) / 180;
    const el = (elevDeg * Math.PI) / 180;
    const pos = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(distance).add(target);
    pos.y = Math.max(0.25, pos.y);
    // 격납고 벽(반지름 9m) 밖으로 나가지 않도록 — 대상 쪽으로 당긴다
    if (this.hangar.group.visible) {
      const lim = 8.1;
      const r = Math.hypot(pos.x, pos.z);
      if (r > lim) {
        const dir = pos.clone().sub(target);
        // pos = target + dir*s 에서 수평 반지름이 lim 이 되는 s 를 이분 탐색
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 20; i++) {
          const m = (lo + hi) / 2;
          const p = target.clone().addScaledVector(dir, m);
          if (Math.hypot(p.x, p.z) > lim) hi = m;
          else lo = m;
        }
        pos.copy(target).addScaledVector(dir, lo);
      }
    }
    this.stage.flyTo(pos, target, dur, fov);
  }

  /** 기본 전체 샷 */
  overview(dur = 1.2) {
    const h = this.ship?.meta.height ?? 5;
    const portrait = this.stage.camera.aspect < 0.8;
    this.frameOn(new THREE.Vector3(0, h * 0.5, 0), portrait ? h * 1.7 : h * 1.45, 16, 10, dur);
  }

  installed(key: PartKey) {
    return this.ship?.isInstalled(key) ?? false;
  }

  dispose() {
    this.disposed = true;
    this.offFrame();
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
