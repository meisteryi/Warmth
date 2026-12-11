/**
 * 조립 디렉터 — 30단계 각각의 고유 조립 시나리오
 *
 * 각 단계 = [도입 연출] → [조작 단계들(assemblySpec.steps)] → [부품 고유 작동 테스트]
 *  - 조작 단계는 GestureLayer 로 실행 (자동 조립 시 '보이지 않는 손'이 같은 코드 경로로 수행)
 *  - 건너뛰기: 모든 대기·트윈이 즉시 끝 상태로 → 최종 상태가 정확히 맞는다
 *  - 슬로모션: Stage3D.timeScale (사운드 음정도 함께)
 *  - 취소: 모든 대기가 Cancelled 로 끊기고 cleanup 이 상태를 정리
 */
import * as THREE from 'three';
import type { PartKey } from '@/features/our-universe/stages';
import { STAGES, stageDef } from '@/features/our-universe/stages';
import { assemblySpec, type GestureStep } from '@/features/our-universe/assemblySpec';
import type { World } from './world';
import type { StepCtx } from './gestures';
import { Bead } from './effects';
import type { HapticId, SoundId } from './feedback';
import { ORDER } from './core';
import { buildCase, Hoist, loadCaseKit, type CaseLabel } from './case';

class Cancelled extends Error {}

export interface DirectorHooks {
  /** 상단 단계 안내 (조작 단계 번호/전체, 문구) */
  onStep?: (i: number, total: number, label: string) => void;
  /** 연출 자막 (테스트 결과 등) */
  caption?: (title: string | null, sub?: string) => void;
  /** 진행 단계 */
  onPhase?: (phase: 'intro' | 'interact' | 'test' | 'done') => void;
}

const UP = new THREE.Vector3(0, 1, 0);
const smooth = (x: number) => x * x * (3 - 2 * x);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

interface Timer { left: number; res: () => void; rej: (e: Error) => void }
interface Tween { t: number; dur: number; fn: (k: number) => void; ease: (x: number) => number; res: () => void; rej: (e: Error) => void }

export class Director {
  auto = false;
  skipping = false;
  private cancelled = false;
  private timers: Timer[] = [];
  private tweens: Tween[] = [];
  private offFrame: () => void;
  private release: (() => void) | null = null;
  private temp: THREE.Object3D[] = [];
  private tempDispose: (() => void)[] = [];
  private loops: { stop: (f?: number) => void }[] = [];
  running = false;
  /** 카메라가 반드시 보여 줘야 하는 대상 (부품 경계 상자 + 결합 지점) */
  subject: THREE.Box3 | null = null;
  /** 언박싱 → 조립으로 부품을 넘기는 중 (정리 시 로봇팔을 놓지 않는다) */
  private handingOff = false;
  private releaseDirect: (() => void) | null = null;

  constructor(private w: World, private hooks: DirectorHooks = {}) {
    this.offFrame = w.stage.onFrame((dt) => this.tick(dt), ORDER.DIRECT);
  }

  /** 연출 시작 공통: 상태 초기화 + 궤도 조작 잠금 + 연속 가림 감시 */
  private begin(auto?: boolean) {
    this.cancelled = false;
    this.skipping = false;
    this.setAuto(!!auto);
    this.running = true;
    this.subject = null;
    this.handingOff = false;
    this.release = this.w.stage.hold();
    this.releaseDirect = this.w.stage.direct();
    this.w.guard = true;
  }

  // ───────────── 스케줄러 ─────────────
  private tick(dt: number) {
    if (!this.timers.length && !this.tweens.length) return;
    for (const t of [...this.timers]) {
      t.left -= dt;
      if (t.left <= 0) {
        this.timers.splice(this.timers.indexOf(t), 1);
        t.res();
      }
    }
    for (const tw of [...this.tweens]) {
      tw.t += dt;
      const u = Math.min(1, tw.t / tw.dur);
      tw.fn(tw.ease(u));
      if (u >= 1) {
        this.tweens.splice(this.tweens.indexOf(tw), 1);
        tw.res();
      }
    }
  }

  private check() {
    if (this.cancelled) throw new Cancelled();
  }

  wait(s: number): Promise<void> {
    this.check();
    if (this.skipping || s <= 0) return Promise.resolve();
    return new Promise((res, rej) => this.timers.push({ left: s, res, rej }));
  }

  tween(dur: number, fn: (k: number) => void, ease: (x: number) => number = easeInOut): Promise<void> {
    this.check();
    if (this.skipping || dur <= 0) {
      fn(1);
      return Promise.resolve();
    }
    fn(0);
    return new Promise((res, rej) => this.tweens.push({ t: 0, dur, fn, ease, res, rej }));
  }

  /** 건너뛰기 버튼: 남은 연출 전부를 최종 상태로 */
  skip() {
    this.skipping = true;
    this.w.gestures.skip();
    for (const tw of this.tweens.splice(0)) {
      tw.fn(1);
      tw.res();
    }
    for (const t of this.timers.splice(0)) t.res();
    this.w.stage.timeScale = 1;
    this.w.sound.rate = 1;
  }

  cancel() {
    this.cancelled = true;
    this.w.gestures.cancel();
    for (const tw of this.tweens.splice(0)) tw.rej(new Cancelled());
    for (const t of this.timers.splice(0)) t.rej(new Cancelled());
  }

  setAuto(on: boolean) {
    this.auto = on;
    this.w.gestures.auto = on;
  }

  dispose() {
    this.cancel();
    this.offFrame();
    this.cleanup();
  }

  // ───────────── 연출 도구 ─────────────
  sfx(id: SoundId, opts?: { delay?: number; gain?: number; pitch?: number }) {
    if (!this.skipping) this.w.sound.play(id, opts);
  }
  hap(id: HapticId) {
    if (!this.skipping) this.w.haptic.fire(id);
  }
  loop(kind: Parameters<World['sound']['loop']>[0]) {
    const h = this.skipping ? { set() {}, stop() {} } : this.w.sound.loop(kind);
    this.loops.push(h);
    return h;
  }
  caption(title: string | null, sub?: string) {
    if (!this.skipping) this.hooks.caption?.(title, sub);
  }
  cam(target: THREE.Vector3, dist: number, az: number, el: number, dur = 1.2, fov?: number | null, subject?: THREE.Box3 | null) {
    if (this.skipping) return;
    this.w.frameOn(target, dist, az, el, dur, fov, subject === undefined ? this.subject : subject);
  }
  /** 연출이 직접 계산한 구도 (가림 탐색 없이 그대로) — 좌석 너머 계기판처럼 높이를 계산해 둔 샷 */
  camFree(target: THREE.Vector3, dist: number, az: number, el: number, dur = 1.2, fov?: number | null) {
    if (this.skipping) return;
    this.w.frameReq({ target: target.clone(), distance: dist, az, el, dur, fov, subject: null, free: true });
  }
  /**
   * 날개가 카메라 쪽으로 뻗어 '바늘'처럼 겹쳐 보이지 않는 방위각 (OQ-25: 24단계에서 날개를 정면으로 겨눠 금색 막대처럼 보였다).
   * 후보 중 설치된 날개 방위(와 그 반대편)에서 가장 먼 것을 고른다.
   */
  clearAz(cands: number[]) {
    const ship = this.w.ship;
    if (!ship) return cands[0];
    const wingAz: number[] = [];
    for (const k of ['wing_left', 'wing_right'] as PartKey[]) {
      const part = ship.parts.get(k);
      if (!part || !part.node.visible) continue;
      const c = ship.partCenter(k);
      if (Math.hypot(c.x, c.z) > 0.2) wingAz.push(THREE.MathUtils.radToDeg(Math.atan2(c.x, c.z)));
    }
    if (!wingAz.length) return cands[0];
    const angDist = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
    let best = cands[0];
    let bestD = -1;
    for (const c of cands) {
      const dmin = Math.min(...wingAz.map((wa) => Math.min(angDist(c, wa), angDist(c, wa + 180))));
      if (dmin > bestD + 8) {
        bestD = dmin;
        best = c;
      }
    }
    return best;
  }
  /** 카메라 위치·주시점으로 직접 지정하는 고정 구도 */
  camAt(pos: THREE.Vector3, tgt: THREE.Vector3, dur = 1.2, fov?: number | null) {
    const off = pos.clone().sub(tgt);
    const dist = off.length();
    this.camFree(tgt, dist, THREE.MathUtils.radToDeg(Math.atan2(off.x, off.z)), THREE.MathUtils.radToDeg(Math.asin(off.y / dist)), dur, fov);
  }
  async slowmo(scale: number, dur: number) {
    if (this.skipping || this.w.reduced) return;
    this.w.stage.timeScale = scale;
    this.w.sound.rate = 0.7 + scale * 0.3;
    await new Promise<void>((r) => setTimeout(r, dur * 1000));
    this.w.stage.timeScale = 1;
    this.w.sound.rate = 1;
  }
  shake(a: number) {
    if (!this.skipping && !this.w.reduced) this.w.shake(a);
  }
  /** 작업등을 대상에 맞춘다 */
  workLight(target: THREE.Vector3 | null, intensity = 60) {
    const L = this.w.hangar.lights.work;
    if (!target) {
      L.intensity = 0;
      return;
    }
    L.position.set(target.x + 1.2, target.y + 3.5, target.z + 2.4);
    L.target.position.copy(target);
    L.intensity = intensity;
  }

  private track<T extends THREE.Object3D>(o: T, dispose?: () => void): T {
    this.temp.push(o);
    if (dispose) this.tempDispose.push(dispose);
    return o;
  }

  private cleanup() {
    for (const o of this.temp.splice(0)) o.removeFromParent();
    for (const d of this.tempDispose.splice(0)) d();
    for (const l of this.loops.splice(0)) l.stop(0.2);
    this.w.fx.beamL.mesh.visible = false;
    this.w.fx.beamR.mesh.visible = false;
    this.w.fx.sweep.light.visible = false;
    this.w.haptic.engine(0);
    this.workLight(null);
    this.w.stage.timeScale = 1;
    this.w.sound.rate = 1;
    this.release?.();
    this.release = null;
    this.releaseDirect?.();
    this.releaseDirect = null;
    this.w.guard = false;
    this.w.cam.restore();
    this.subject = null;
    if (!this.handingOff) this.w.clearHandoff();
    this.handingOff = false;
  }

  // ───────────── 기하 도우미 ─────────────
  private get ship() {
    const s = this.w.ship;
    if (!s) throw new Cancelled();
    return s;
  }
  part(key: PartKey) {
    const p = this.ship.parts.get(key);
    if (!p) throw new Error(`part not loaded: ${key}`);
    return p;
  }
  /** 홈 위치에서의 부품 경계 상자 */
  box(key: PartKey) {
    const p = this.part(key);
    const off = p.node.position.clone().sub(p.homePos);
    const b = new THREE.Box3();
    // 방금 옮긴 노드의 월드 행렬부터 갱신 — expandByObject 는 메시 자신만 갱신해서
    // 직전 위치 기준으로 재고 offset 을 빼 홈 상자가 바닥 아래로 내려가던 원인
    p.node.updateWorldMatrix(true, true);
    for (const m of p.meshes) b.expandByObject(m);
    return b.translate(off.negate());
  }
  /** 부품 표면 위 점: 축에서 바깥으로 방위각 az(도, 정면=0, +X 쪽 +) 높이 y 에서 레이캐스트 */
  surface(keys: PartKey[], az: number, y: number, inset = 0.006): THREE.Vector3 | null {
    const a = (az * Math.PI) / 180;
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const rc = new THREE.Raycaster(dir.clone().multiplyScalar(6).setY(y), dir.clone().negate(), 0, 6.2);
    const meshes = keys.flatMap((k) => this.part(k).meshes).filter((m) => m.userData.matName !== 'glass');
    const hit = rc.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    return hit.point.clone().addScaledVector(dir, inset);
  }
  surfaceArc(keys: PartKey[], y: number, az0: number, az1: number, n: number) {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const p = this.surface(keys, az0 + ((az1 - az0) * i) / n, y);
      if (p) out.push(p);
    }
    return out;
  }
  surfaceLine(keys: PartKey[], az: number, y0: number, y1: number, n: number) {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const p = this.surface(keys, az, y0 + ((y1 - y0) * i) / n);
      if (p) out.push(p);
    }
    return out;
  }

  /** 작업대 바닥 윗면 높이 (월드 — 작업대가 오르내릴 수 있어 매번 잰다) */
  private deck() {
    let y = -0.3;
    this.w.hangar.platform?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && /__floor$/.test(o.name)) y = new THREE.Box3().setFromObject(o).max.y;
    });
    return y;
  }
  /**
   * 출발점까지 거리 (결합 방향).
   * 아래에서 올라오는 부품(하부 외피·착륙 다리·주엔진)은 직선 출발점이 작업대 바닥 아래로 내려가
   * 바닥을 뚫고 올라왔다 → 바닥 위에 놓인 위치에서 들어 올리도록 거리를 제한한다.
   */
  travel(key: PartKey, extra = 0.9) {
    const p = this.part(key);
    let s = p.dist + extra;
    if (p.approach.y < -0.05) {
      const room = (this.box(key).min.y - (this.deck() + 0.03)) / -p.approach.y;
      if (s > room) s = Math.max(0.12, room);
    }
    return s;
  }

  /** 부품을 결합 방향 바깥(출발점) ↔ 홈 사이에서 움직이는 도구 */
  mover(key: PartKey, extra = 0.9, endOffset?: THREE.Vector3) {
    const p = this.part(key);
    const end = p.homePos.clone().add(endOffset ?? new THREE.Vector3());
    const start = end.clone().addScaledVector(p.approach, this.travel(key, extra));
    const set = (k: number) => {
      p.node.position.lerpVectors(start, end, k);
    };
    return { p, start, end, set };
  }

  /** 결합 위치 홀로그램 (어디에 붙는지 보여 준다) */
  ghost(key: PartKey) {
    const p = this.part(key);
    const g = p.node.clone(true);
    g.position.copy(p.homePos);
    const mat = this.w.mats.hologram.clone();
    mat.uniforms.uTime = this.w.mats.uniforms.uTime;
    mat.uniforms.uH.value = 100;
    mat.uniforms.uReveal.value = 1;
    mat.uniforms.uColor.value = new THREE.Color('#ffd2a6');
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.material = mat;
        m.castShadow = false;
      }
      // 복제된 데칼·불꽃 그룹은 보이지 않게
      if (!(o as THREE.Mesh).isMesh && o.children.length === 0) o.visible = true;
    });
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry.type === 'PlaneGeometry') m.visible = false;
    });
    this.ship.group.add(g);
    this.track(g, () => mat.dispose());
    return {
      obj: g,
      fade: (k: number) => {
        mat.uniforms.uColor.value.setRGB(1 * (1 - k * 0.5), 0.82 * (1 - k * 0.3), 0.65);
        g.visible = k < 0.999;
        g.scale.setScalar(1 + 0.004 * Math.sin(performance.now() / 120) * (1 - k));
      },
    };
  }

  /** 링 홀로그램 — 회전 체결을 시각화 */
  lockRing(center: THREE.Vector3, radius: number, axis = UP) {
    const geo = new THREE.TorusGeometry(radius, 0.012, 6, 64, Math.PI * 1.6);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffcf9c', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(center);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
    this.w.stage.scene.add(m);
    this.track(m, () => {
      geo.dispose();
      mat.dispose();
    });
    return {
      set: (ang: number, k: number) => {
        m.rotation.z = ang;
        mat.opacity = 0.85 * (1 - k * 0.9);
        mat.color.set(k >= 1 ? '#a6e8bf' : '#ffcf9c');
      },
    };
  }

  bead(points: THREE.Vector3[], r = 0.012) {
    const b = new Bead(points, r);
    this.w.stage.scene.add(b.mesh);
    this.track(b.mesh, () => b.dispose());
    return b;
  }

  /** 가장 가까운 로봇팔 */
  armFor(pos: THREE.Vector3) {
    const { L, R } = this.w.hangar.arms;
    if (!L || !R) return null;
    return pos.x >= 0 ? L : R;
  }

  /** 로봇팔이 부품을 잡고 따라가게 하는 매 프레임 갱신 */
  armFollow(key: PartKey, on = true, centerOf?: () => THREE.Vector3) {
    const ship = this.ship;
    const p = this.part(key);
    const c = centerOf ? centerOf().clone() : ship.partCenter(key);
    const arm = this.armFor(c.x === 0 ? new THREE.Vector3(p.approach.x || 0.01, 0, 0) : c);
    if (!arm) return () => undefined;
    arm.setGrip(1);
    // 잡은 뒤에는 관절을 목표에 강체로 붙여 집게가 부품 뒤로 처지지 않게 (hangar.RobotArm.track)
    arm.track(true);
    const cc = new THREE.Vector3();
    const base = arm.root.getWorldPosition(new THREE.Vector3());
    const fn = () => {
      if (!on) return;
      if (centerOf) cc.copy(centerOf());
      else ship.partCenter(key, cc);
      const toward = base.clone().sub(cc).setY(0).normalize();
      const grip = cc.clone().addScaledVector(toward, Math.min(p.radius * 0.55, 0.9));
      grip.y = Math.min(grip.y, 2.9);
      arm.reach(grip, 0.25);
    };
    fn();
    if (this.skipping) arm.snap();
    // 부품 위치(입력·연출)가 확정된 뒤, 관절 시뮬레이션 전에 목표 갱신
    const off = this.w.stage.onFrame(fn, ORDER.FOLLOW);
    /** keep = 추종만 멈추고 계속 잡고 있기 (다음 추종이 이어받을 때) */
    return (keep = false) => {
      off();
      if (keep) return;
      arm.track(false);
      arm.setGrip(0);
      arm.park();
    };
  }

  // ───────────── 조작 단계 실행 ─────────────
  private stepNo = 0;
  async step(stage: number, i: number, ctx: StepCtx) {
    this.check();
    const spec = assemblySpec(stage);
    const st = spec.steps[i] as GestureStep;
    this.hooks.onStep?.(i, spec.steps.length, st.label);
    this.stepNo = i;
    if (this.skipping) {
      ctx.onProgress?.(1, { value: 1 });
      const n = st.n ?? st.names?.length ?? 0;
      for (let k = 0; k < n; k++) ctx.onItem?.(k);
      return;
    }
    this.hooks.onPhase?.('interact');
    this.w.gestures.auto = this.auto;
    const r = await this.w.gestures.run(st, ctx);
    this.check();
    if (r === 'skipped') {
      // 사용자가 '건너뛰기'를 누른 경우 남은 연출도 즉시 최종 상태로
      if (!this.skipping) this.skip();
      ctx.onProgress?.(1, { value: 1 });
      const n = st.n ?? st.names?.length ?? 0;
      for (let k = 0; k < n; k++) ctx.onItem?.(k);
    }
    this.hooks.onPhase?.('test');
  }

  /** 부품 공통: 결합 모멘트 연출 (충격·먼지·진동) */
  private impact(at: THREE.Vector3, normal: THREE.Vector3, heavy = 1) {
    if (this.skipping) return;
    this.shake(0.35 * heavy);
    this.w.fx.sparks.burst(at, Math.round(10 * heavy), 1.1, normal);
    this.w.fx.smoke.jet(at, normal, Math.round(4 * heavy), 0.5, 0.08);
  }

  /** 표준 부품 도입: 출발점 배치 + 홀로그램 + 카메라 + 로봇팔 → 밀어 넣기 단계 */
  private async insert(stage: number, key: PartKey, opt: { extra?: number; endOffset?: THREE.Vector3; az?: number; el?: number; dist?: number; arm?: boolean; lock?: SoundId; stepIndex?: number } = {}) {
    const ship = this.ship;
    const p = this.part(key);
    ship.hold(key, true);
    const mv = this.mover(key, opt.extra ?? 0.9, opt.endOffset);
    // 언박싱에서 넘겨받은 부품: 넘겨받은 자세에서 이 단계의 출발점까지 부드럽게 (순간이동 없음)
    const ho = this.w.handoff?.key === key ? this.w.handoff : null;
    let stopHandArm: ((keep?: boolean) => void) | null = null;
    if (ho) {
      this.w.handoff = null;
      ho.release(true);
      // 잡고 있던 팔이 실제 부품을 따라가며 이 단계의 출발점으로 옮긴다
      stopHandArm = opt.arm === false ? (ho.release(), null) : this.armFollow(key);
      const from = ho.node.clone();
      if (from.distanceTo(mv.start) > 0.005) await this.tween(0.6, (k) => p.node.position.lerpVectors(from, mv.start, k));
    }
    mv.set(0);
    const gh = this.ghost(key);
    const home = ship.partCenter(key).sub(p.node.position).add(p.homePos);
    // 카메라 피사체 = 출발점의 부품 + 결합 위치 (둘 다 화면 안에)
    const bHome = this.box(key);
    this.subject = bHome.clone().union(bHome.clone().translate(mv.start.clone().sub(mv.end)));
    // 카메라: 결합 방향이 잘 보이는 쪽
    const a = p.approach;
    let az = opt.az ?? (Math.abs(a.x) + Math.abs(a.z) > 0.3 ? THREE.MathUtils.radToDeg(Math.atan2(a.x, a.z)) * 0.65 : 24);
    if (opt.az === undefined && Math.abs(az) > 120) az = Math.sign(az) * 120;
    const el = opt.el ?? (a.y > 0.5 ? 26 : a.y < -0.5 ? 4 : 12);
    const d = opt.dist ?? Math.max(2.6, p.radius * 3.0 + 0.8);
    this.cam(home.clone().add(mv.start.clone().sub(mv.end).multiplyScalar(0.35)), d, az, el, 1.4);
    this.workLight(home);
    const stopArm0 = opt.arm === false ? () => undefined : this.armFollow(key);
    // 인계받은 팔과 같은 팔이면 armFollow 가 이어받는다 — 이전 추종만 해제 (팔은 놓지 않음)
    if (stopHandArm) stopHandArm(true);
    const stopArm = stopArm0;
    this.sfx('servo', { gain: 0.6 });
    await this.wait(0.6);
    await this.step(stage, opt.stepIndex ?? 0, {
      from: () => ship.partCenter(key),
      to: () => home,
      loop: 'tension',
      lockSound: opt.lock ?? 'thunk',
      onProgress: (k) => {
        mv.set(easeOut(k));
        gh.fade(k);
      },
    });
    mv.set(1);
    gh.fade(1);
    this.impact(home, a, 1);
    stopArm();
    return { p, home, mv };
  }

  /** 단계 종료: 정적 상태로 확정 */
  private finishStage(stage: number) {
    const ship = this.w.ship;
    const def = stageDef(stage);
    if (ship && def.partKey) {
      ship.hold(def.partKey, false);
      ship.resetPart(def.partKey);
    }
    this.w.show(stage);
  }

  // ───────────── 진입점 ─────────────
  /** 단계 n 조립을 처음부터 실행 (재생/자동/건너뛰기 공용) */
  async runStage(n: number, opts: { auto?: boolean } = {}): Promise<'done' | 'cancelled'> {
    if (this.running) this.cancel();
    this.begin(opts.auto);
    try {
      await this.w.ensureChunksFor(n);
      this.w.show(n - 1);
      // 쓰지 않는 팔은 대기 자세로 (휴지 자세의 수평 전완이 시험 장면을 가렸다)
      for (const a of Object.values(this.w.hangar.arms)) a.park();
      const pk = stageDef(n).partKey;
      if (pk && this.w.ship?.parts.has(pk)) this.subject = this.box(pk);
      this.hooks.onPhase?.('intro');
      const fn = SCRIPTS[n];
      await fn(this, n);
      this.finishStage(n);
      this.hooks.onPhase?.('done');
      this.caption(null);
      return 'done';
    } catch (e) {
      if (e instanceof Cancelled) return 'cancelled';
      throw e;
    } finally {
      this.cleanup();
      this.running = false;
    }
  }

  /** 부품 복제본: 경계 상자 중심이 원점인 holder (실제 크기, 홈 자세) */
  private partHolder(key: PartKey) {
    const p = this.part(key);
    const show = p.node.clone(true);
    show.visible = true;
    // 숨은 부품 노드는 보이게 하되, 불꽃 같은 효과(fx)는 상자 안에서 켜지면 안 된다
    show.traverse((o) => (o.visible = !o.userData.fx));
    const box = this.box(key);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    show.position.copy(center).sub(p.homePos).multiplyScalar(-1);
    const holder = new THREE.Group();
    holder.name = `holder_${key}`;
    holder.add(show);
    // holder 로컬 경계 상자 (호이스트 슬링 고정점)
    const local = new THREE.Box3(size.clone().multiplyScalar(-0.5), size.clone().multiplyScalar(0.5));
    return { p, holder, show, size, center, local };
  }

  private caseLabel(n: number): CaseLabel {
    const def = stageDef(n);
    const c = this.w.ship?.custom;
    return { no: `P${String(n).padStart(2, '0')}`, name: def.title, ship: c?.shipName || '온기호', initials: (c?.initials as [string, string]) ?? ['J', 'H'] };
  }

  private async newCase(n: number, size: THREE.Vector3) {
    const kit = await loadCaseKit(this.w.quality, this.w.timing);
    const c = buildCase(kit, size, this.w.mats, this.caseLabel(n), this.w.stage.tier === 'high');
    this.w.lastCase = c;
    this.tempDispose.push(() => {
      c.dispose();
      if (this.w.lastCase === c) this.w.lastCase = null;
    });
    return c;
  }

  /**
   * 처음 화면에 나오는 객체(케이스·호이스트·아직 그려진 적 없는 부품 표시본)를 미리 컴파일하고 텍스처를 올린다.
   * 안 하면 등장 몇 프레임 뒤 셰이더 컴파일·텍스처 업로드로 180ms 끊김이 생겼다. 숨은 객체도 포함, 최대 1.2초만 기다림.
   */
  private async precompile(obj: THREE.Object3D) {
    const r = this.w.stage.renderer as THREE.WebGLRenderer;
    const hidden: THREE.Object3D[] = [];
    obj.traverse((o) => {
      if (!o.visible && !o.userData.fx) {
        hidden.push(o);
        o.visible = true;
      }
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      for (const mm of m ? (Array.isArray(m) ? m : [m]) : []) {
        for (const v of Object.values(mm as unknown as Record<string, unknown>)) if (v instanceof THREE.Texture) r.initTexture(v);
      }
    });
    if (r.compileAsync) await Promise.race([r.compileAsync(obj, this.w.stage.camera, this.w.stage.scene).catch(() => undefined), new Promise((res) => setTimeout(res, 1200))]);
    for (const o of hidden) o.visible = false;
  }

  /** 호이스트 (붙이기 전까지 숨김 — 미리 컴파일) */
  private async newHoist() {
    const h = new Hoist(this.w.mats);
    await this.precompile(h.group);
    this.w.stage.scene.add(h.group);
    const off = this.w.stage.onFrame(() => h.sync(), ORDER.FOLLOW);
    this.tempDispose.push(() => {
      off();
      h.dispose();
    });
    return h;
  }

  /** 우주선을 피해 돌아가는 운반 경로 (원통 좌표로 우회) */
  private carryPath(from: THREE.Vector3, to: THREE.Vector3, clear: number) {
    const ship = this.ship;
    const R = ship.meta.radius + clear;
    const top = Math.max(from.y, to.y, 0.6) + 0.25;
    const a0 = Math.atan2(from.x, from.z);
    const a1 = Math.atan2(to.x, to.z);
    let da = a1 - a0;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    const r0 = Math.max(R, Math.hypot(from.x, from.z));
    const r1 = Math.max(R, Math.hypot(to.x, to.z));
    const pts = [from.clone(), from.clone().setY(top)];
    for (let i = 1; i <= 3; i++) {
      const k = i / 4;
      const a = a0 + da * k;
      const r = r0 + (r1 - r0) * k;
      pts.push(new THREE.Vector3(Math.sin(a) * r, top, Math.cos(a) * r));
    }
    pts.push(to.clone().setY(Math.max(to.y, top - 0.1)), to.clone());
    return new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  }

  /** 언박싱: 케이스 도착(호이스트) → 잠금쇠 → 뚜껑 → 실제 부품을 꺼내 → 조립 시작 위치로 운반 → 로봇팔에 인계 */
  async runUnbox(n: number, opts: { auto?: boolean; onReveal?: () => void } = {}): Promise<'done' | 'cancelled'> {
    if (this.running) this.cancel();
    this.begin(opts.auto);
    const def = stageDef(n);
    try {
      await this.w.ensureChunksFor(n);
      this.w.clearHandoff();
      this.w.show(n - 1);
      const ph = def.partKey ? this.partHolder(def.partKey) : null;
      const size = ph ? ph.size : new THREE.Vector3(0.5, 0.18, 0.36);
      const c = await this.newCase(n, size);
      const hoist = await this.newHoist();
      this.check();
      // 바닥 물체(카트·용접기·모니터 기둥·팔 받침)와 겹치지 않는 착지 자리
      const spot = this.w.cam.freeSpot(new THREE.Vector3(0, 0, Math.max(2.75, 2.25 + c.outer.z / 2)), [{ x: 0, z: 0, hx: c.outer.x / 2, hz: c.outer.z / 2 }]);
      const scene = this.w.stage.scene;
      c.setLid(0);
      c.latches.forEach((_, i) => c.setLatch(i, 0));
      c.setStraps(1);
      // 부품을 포장 자세로 케이스 안에 (케이스의 자식 → 함께 내려온다)
      if (ph) {
        ph.holder.position.copy(c.seat);
        ph.holder.quaternion.copy(c.packQuat);
        c.cargo.add(ph.holder);
      }
      await this.precompile(c.root);
      this.check();
      c.root.position.set(spot.x, 3.4, spot.z); // 호이스트 출발 높이에서 등장 (원점에 한 프레임 보이지 않게)
      scene.add(c.root);
      const caseBox = new THREE.Box3(new THREE.Vector3(-c.outer.x / 2, 0, -c.outer.z / 2), new THREE.Vector3(c.outer.x / 2, c.outer.y, c.outer.z / 2));
      const subjectCase = () => caseBox.clone().translate(c.root.position);
      // 착지 지점 기준 (호이스트 출발 높이 3.4m 에서 재면 대상과 2.8m 떨어져 맞춤 계산이 꺼졌다)
      this.subject = caseBox.clone().translate(spot);
      this.cam(spot.clone().setY(0.6), 3.0 + c.outer.x * 0.6, 18, 22, 1.2);
      // 1) 천장 호이스트로 내려와 착지
      hoist.attach(c.root, caseBox);
      this.sfx('servo_long', { gain: 0.6 });
      await this.tween(1.8, (k) => c.root.position.set(spot.x, 3.4 * (1 - k), spot.z), (x) => 1 - Math.pow(1 - x, 2.2));
      this.sfx('thunk', { gain: 0.9 });
      this.hap('heavy_lock');
      this.shake(0.25);
      this.w.fx.smoke.billow(spot, 0.6 + c.outer.x * 0.3, 8, 0.25, 0.1);
      await this.tween(0.6, (k) => (hoist.slack = 1 - k));
      hoist.detach();
      void this.tween(1.0, (k) => hoist.hangAt(new THREE.Vector3(spot.x, c.outer.y + 0.5 + k * 4, spot.z)));
      // 2) 잠금쇠 — 탭하면 하나씩 풀림 (자동 시 순차)
      const latchK = c.latches.map(() => 0);
      await this.stepCustom(
        { kind: 'tap', label: '잠금쇠를 눌러 케이스를 여세요', n: c.latches.length },
        {
          points: () => c.latches.map((l) => l.world()),
          onItem: (i) => {
            this.sfx('latch', { pitch: 1 + i * 0.05 });
            this.hap('snap');
            void this.tween(0.22, (k) => {
              latchK[i] = k;
              c.setLatch(i, k);
            });
          },
        },
      );
      this.sfx('crate_unlock');
      this.sfx('pneumatic', { delay: 0.1 });
      this.w.fx.puffs.jet(spot.clone().setY(c.bodyH), UP, 8, 0.6, 0.06);
      // 3) 뚜껑 열림 + 안쪽에서 따뜻한 빛
      this.sfx('lid_creak');
      const glow = new THREE.PointLight('#ffd7a8', 0, 3, 2);
      glow.position.copy(spot).setY(c.bodyH + 0.3);
      scene.add(glow);
      this.track(glow, () => glow.dispose());
      await this.tween(1.1, (k) => {
        c.setLid(k);
        glow.intensity = k * 2.2;
      });
      this.sfx('clunk_light');
      // 고정 벨트 버클을 풀어 뒤로 젖힌다
      this.sfx('clamp', { gain: 0.45 });
      await this.tween(0.6, (k) => c.setStraps(1 - k), easeOut);
      if (ph && def.partKey) {
        const p = ph.p;
        const ship = this.ship;
        // 4) 호이스트가 다시 내려와 실제 부품을 건다
        const seatW = c.root.localToWorld(c.seat.clone());
        await this.tween(0.9, (k) => hoist.hangAt(new THREE.Vector3(seatW.x, 4.5 - k * (4.5 - (seatW.y + ph.size.y / 2 + 0.45)), seatW.z)), easeOut);
        // 부품을 케이스 → 운반대(월드 축 정렬)로 (월드 변환 보존 = 위치 튐 없음). 부품은 운반대 안에서만 회전
        const carrier = new THREE.Group();
        carrier.position.copy(seatW);
        scene.add(carrier);
        this.track(carrier);
        carrier.attach(ph.holder);
        hoist.attach(carrier, aabbBox(ph.size, c.packQuat));
        hoist.slack = 0;
        await this.tween(0.4, (k) => (hoist.slack = k));
        this.sfx('clamp', { gain: 0.6 });
        opts.onReveal?.();
        // 5) 들어 올리며 포장 자세 → 장착 자세로 회전, 한 바퀴 둘러보기
        const lift0 = carrier.position.clone();
        const liftTo = lift0.clone().setY(c.outer.y + ph.size.length() * 0.5 + 0.5);
        const q0 = ph.holder.quaternion.clone();
        const qHome = new THREE.Quaternion();
        this.subject = new THREE.Box3().setFromCenterAndSize(liftTo, new THREE.Vector3().setScalar(ph.size.length()));
        // 세로 화면에선 회전하는 2m 날개를 담으려 해결기가 10m 뒤(용접기·모니터 너머)로 물러났다 →
        // 케이스 바깥(벽 쪽)에서 우주선을 배경으로 올려다보는 고정 구도 (케이스와 작업대 사이엔 가릴 것이 없다)
        {
          const out = new THREE.Vector3(spot.x, 0, spot.z).normalize();
          const back = Math.min(3.4, 7.6 - Math.hypot(spot.x, spot.z));
          const camP = liftTo.clone().addScaledVector(out, Math.max(2.4, back)).setY(liftTo.y + 0.9);
          this.camAt(camP, liftTo.clone().addScaledVector(out, -0.2), 1.3, 52);
        }
        this.sfx('servo', { gain: 0.6 });
        this.sfx('whoosh', { gain: 0.5, delay: 0.3 });
        const spinQ = new THREE.Quaternion();
        await this.tween(2.8, (k) => {
          carrier.position.lerpVectors(lift0, liftTo, easeOut(Math.min(1, k * 1.6)));
          spinQ.setFromAxisAngle(UP, smooth(k) * Math.PI * 2);
          ph.holder.quaternion.copy(q0).slerp(qHome, smooth(Math.min(1, k * 1.3))).premultiply(spinQ);
        });
        ph.holder.quaternion.identity();
        this.sfx('hum_on', { gain: 0.4 });
        // 6) 케이스는 바닥 컨베이어로 빠지고, 부품은 우주선을 돌아 조립 시작 위치로
        void this.tween(0.8, (k) => c.setLid(1 - k)).then(() => this.tween(2.2, (k) => (c.root.position.x = spot.x + k * 5.5), (x) => x * x));
        const extra = 0.9;
        const s0 = this.travel(def.partKey, extra);
        const startNode = p.homePos.clone().addScaledVector(p.approach, s0);
        const startCenter = ph.center.clone().addScaledVector(p.approach, s0);
        const path = this.carryPath(liftTo, startCenter, ph.size.length() * 0.5 + 0.35);
        const gh = this.ghost(def.partKey);
        const home = ship.partCenter(def.partKey).sub(p.node.position).add(p.homePos);
        this.subject = new THREE.Box3().setFromCenterAndSize(home, ph.size).union(new THREE.Box3().setFromCenterAndSize(startCenter, ph.size));
        this.cam(home.clone().lerp(startCenter, 0.5), 3.0, 24, 14, 2.0);
        this.sfx('servo_long', { gain: 0.5 });
        await this.tween(3.0, (k) => {
          path.getPointAt(k, carrier.position);
          gh.fade(0);
        });
        carrier.position.copy(startCenter);
        // 7) 로봇팔이 받아 잡고 → 호이스트 해제 → 실제 부품으로 인계
        const stopArm = this.armFollow(def.partKey, true, () => carrier.position);
        await this.wait(0.9);
        this.sfx('clamp');
        this.hap('snap');
        await this.tween(0.5, (k) => (hoist.slack = 1 - k));
        hoist.detach();
        void this.tween(1.2, (k) => hoist.hangAt(startCenter.clone().setY(startCenter.y + ph.size.y / 2 + 0.45 + k * 5)));
        // 같은 프레임에 복제본 → 실제 부품 교체 (같은 월드 자세)
        // hold 이후에 자세를 정한다 — hold 전에는 ship.update 가 매 프레임 홈 위치로 되돌려
        // 인계 순간 실제 부품이 1.8m 떨어진 결합 위치에 '설치된 채' 나타났다
        ship.hold(def.partKey, true);
        p.node.position.copy(startNode);
        p.node.quaternion.copy(p.homeQuat);
        p.node.updateMatrixWorld(true);
        carrier.visible = false;
        this.w.handoff = { key: def.partKey, node: startNode.clone(), release: stopArm };
        this.handingOff = true;
        await this.wait(0.6);
      } else {
        this.sfx('hum_on', { gain: 0.6 });
        await this.wait(1.4);
      }
      this.hooks.onPhase?.('done');
      return 'done';
    } catch (e) {
      if (e instanceof Cancelled) return 'cancelled';
      throw e;
    } finally {
      this.cleanup();
      this.running = false;
    }
  }

  /**
   * 작성자 쪽 연출: 일기를 봉인하면 부품이 만들어져 케이스에 포장되어 떠난다.
   * 홀로그램 스캔(실제 크기) → 금속으로 굳음 → 호이스트로 케이스에 넣기 → 폼에 안착 → 뚜껑·잠금쇠 순차 잠금 → 케이스째 리프트
   */
  async runCraft(n: number, opts: { auto?: boolean } = {}): Promise<'done' | 'cancelled'> {
    if (this.running) this.cancel();
    this.begin(opts.auto);
    const def = stageDef(n);
    try {
      await this.w.ensureChunksFor(n);
      this.w.clearHandoff();
      this.w.show(Math.max(0, n - 1));
      const ph = def.partKey ? this.partHolder(def.partKey) : null;
      const size = ph ? ph.size : new THREE.Vector3(0.5, 0.18, 0.36);
      const c = await this.newCase(n, size);
      const hoist = await this.newHoist();
      this.check();
      const scene = this.w.stage.scene;
      const C0 = new THREE.Vector3(-0.5, 0, Math.max(2.9, 2.3 + c.outer.z / 2));
      // 케이스 + 스캔 받침대를 한 묶음으로, 바닥 물체와 겹치지 않는 자리로 (21단계 날개 케이스가 작업 카트를 관통하던 문제)
      const psz0 = ph ? ph.size : size;
      const pedOff = c.outer.x / 2 + 0.8 + Math.max(psz0.x, psz0.z) / 2;
      const pedHalf = Math.max(0.35, Math.max(psz0.x, psz0.z) / 2 + 0.05);
      const C = this.w.cam.freeSpot(C0, [
        { x: 0, z: 0, hx: c.outer.x / 2, hz: c.outer.z / 2 },
        { x: pedOff, z: 0.2, hx: pedHalf, hz: pedHalf },
      ]);
      c.root.position.copy(C);
      c.setLid(1);
      c.latches.forEach((_, i) => c.setLatch(i, 1));
      await this.precompile(c.root);
      this.check();
      scene.add(c.root);
      const caseBox = new THREE.Box3(new THREE.Vector3(-c.outer.x / 2, 0, -c.outer.z / 2), new THREE.Vector3(c.outer.x / 2, c.outer.y, c.outer.z / 2));
      const psz = ph ? ph.size : size;
      const P = new THREE.Vector3(C.x + c.outer.x / 2 + 0.8 + Math.max(psz.x, psz.z) / 2, 0, C.z + 0.2);
      const pedY = Math.max(0.75, psz.y / 2 + 0.35);
      // 스캔 단계의 주인공은 받침대 위 부품 — 케이스까지 한 화면에 넣으면 대형(착륙 장치) 기준 5.9m 폭이라
      // 격납고 안 어디서도 담을 수 없었다. 작은 부품은 케이스가 옆에 함께 보이도록 합친다.
      const pedBox = new THREE.Box3().setFromCenterAndSize(P.clone().setY(pedY), psz);
      const both = pedBox.clone().union(caseBox.clone().translate(C));
      const wide = both.getSize(new THREE.Vector3()).x > 3.2;
      this.subject = wide ? pedBox : both;
      this.cam(wide ? P.clone().setY(pedY) : P.clone().lerp(C, 0.35).setY(0.8), 3.2, 20, 16, 1.2);
      this.caption(def.title, '봉인한 일기가 부품이 되는 중');
      if (ph) {
        ph.holder.position.copy(P).setY(pedY);
        await this.precompile(ph.holder);
        this.check();
        scene.add(ph.holder);
        this.track(ph.holder);
        // 홀로그램 스캔: 복제본 재질을 홀로그램으로 → 아래에서 위로 그려짐 (실제 크기)
        const holo = this.w.mats.hologram.clone();
        holo.uniforms.uTime = this.w.mats.uniforms.uTime;
        holo.uniforms.uH.value = pedY + psz.y / 2 + 0.1;
        const orig = new Map<THREE.Mesh, THREE.Material>();
        ph.show.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            orig.set(m, m.material as THREE.Material);
            m.material = holo;
          }
        });
        this.tempDispose.push(() => holo.dispose());
        this.sfx('power_up', { gain: 0.6 });
        const scan = this.loop('charge');
        await this.tween(2.2, (k) => {
          holo.uniforms.uReveal.value = k * 1.1;
          ph.holder.rotation.y = k * Math.PI;
          scan.set({ gain: 0.05, pitch: 0.6 + k });
        }, smooth);
        scan.stop();
        // 금속으로 굳는 순간 — 불꽃 + 묵직한 소리
        this.sfx('weld');
        this.sfx('thunk', { delay: 0.25 });
        this.hap('heavy_lock');
        this.w.fx.sparks.burst(ph.holder.position, 22, 1.6);
        for (const [m, mat] of orig) m.material = mat;
        await this.tween(1.4, (k) => (ph.holder.rotation.y = Math.PI + k * Math.PI), easeOut);
        ph.holder.rotation.y = 0;
        // 호이스트가 내려와 부품을 건다
        const hangTop = pedY + psz.y / 2 + 0.45;
        await this.tween(1.0, (k) => hoist.hangAt(new THREE.Vector3(P.x, 5 - k * (5 - hangTop), P.z)), easeOut);
        const carrier = new THREE.Group();
        carrier.position.copy(ph.holder.position);
        scene.add(carrier);
        this.track(carrier);
        carrier.attach(ph.holder);
        hoist.attach(carrier, ph.local);
        hoist.slack = 0;
        await this.tween(0.35, (k) => (hoist.slack = k));
        this.sfx('clamp', { gain: 0.7 });
        // 케이스 위로 운반하며 포장 자세로 회전 → 폼 안으로 내림
        const seatW = C.clone().add(c.seat);
        const above = seatW.clone().setY(c.outer.y + psz.length() * 0.5 + 0.35);
        const from = carrier.position.clone();
        const up = from.clone().setY(above.y);
        this.subject = new THREE.Box3().setFromCenterAndSize(seatW, c.outer).union(new THREE.Box3().setFromCenterAndSize(above, psz));
        this.cam(seatW.clone().setY(0.7), 2.6 + c.outer.x * 0.7, 10, 26, 1.2);
        this.sfx('servo');
        const q0 = ph.holder.quaternion.clone();
        await this.tween(2.0, (k) => {
          const a = smooth(Math.min(1, k * 2));
          const b = smooth(Math.max(0, k * 2 - 1));
          carrier.position.lerpVectors(from, up, a).lerp(above, b);
          ph.holder.quaternion.copy(q0).slerp(c.packQuat, smooth(k));
        });
        await this.tween(1.1, (k) => carrier.position.lerpVectors(above, seatW, k), (x) => 1 - Math.pow(1 - x, 2.4));
        // 케이스의 자식으로 (월드 변환 보존) → 정확한 자리로 미세 정착
        c.cargo.attach(ph.holder);
        ph.holder.position.copy(c.seat);
        ph.holder.quaternion.copy(c.packQuat);
        this.sfx('clunk_light');
        this.hap('snap');
        this.w.fx.puffs.jet(seatW.clone().setY(c.bodyH), UP, 6, 0.3, 0.04);
        await this.tween(0.4, (k) => (hoist.slack = 1 - k));
        hoist.detach();
        void this.tween(1.0, (k) => hoist.hangAt(above.clone().setY(above.y + k * 4)));
        // 고정 벨트를 부품 위로 넘겨 버클 '딸깍'
        await this.tween(0.6, (k) => c.setStraps(k), easeOut);
        this.sfx('clamp', { gain: 0.45 });
        this.hap('snap');
      } else c.setStraps(1);
      // 뚜껑 닫힘 + 잠금쇠가 바깥쪽부터 차례로 '철컥'
      this.subject = caseBox.clone().translate(C);
      this.cam(C.clone().setY(c.bodyH), 2.2 + c.outer.x * 0.8, 6, 18, 1.0);
      this.sfx('lid_creak');
      await this.tween(0.9, (k) => c.setLid(1 - k), (x) => x * x);
      this.sfx('thunk', { gain: 0.8 });
      this.shake(0.12);
      const order = c.latches.map((_, i) => i).sort((a, b) => Math.abs(b - (c.latches.length - 1) / 2) - Math.abs(a - (c.latches.length - 1) / 2));
      for (let j = 0; j < order.length; j++) {
        const li = order[j];
        this.sfx('latch', { pitch: 0.95 + j * 0.06 });
        this.hap('snap');
        await this.tween(0.2, (k) => c.setLatch(li, 1 - k), (x) => x * x * x);
        await this.wait(0.12);
      }
      // 배송: 호이스트가 케이스째 들어 올린다 (부품은 케이스의 자식 → 함께 이동)
      this.caption('포장 완료', '상대가 일기를 열면 케이스가 도착해요');
      await this.tween(0.9, (k) => hoist.hangAt(C.clone().setY(5 - k * (5 - (c.outer.y + 0.5)))), easeOut);
      hoist.attach(c.root, caseBox);
      hoist.slack = 0;
      await this.tween(0.35, (k) => (hoist.slack = k));
      this.sfx('servo_long');
      await this.tween(2.0, (k) => (c.root.position.y = k * k * 4.6), easeInOut);
      this.hooks.onPhase?.('done');
      return 'done';
    } catch (e) {
      if (e instanceof Cancelled) return 'cancelled';
      throw e;
    } finally {
      this.cleanup();
      this.running = false;
    }
  }

  /** 임의 연출(발사 시네마틱·탐험 장면)을 같은 스케줄러·건너뛰기·정리 규칙으로 실행 */
  async runCustom(fn: (d: Director) => Promise<void>, opts: { auto?: boolean } = {}): Promise<'done' | 'cancelled'> {
    if (this.running) this.cancel();
    this.begin(opts.auto);
    try {
      await fn(this);
      this.hooks.onPhase?.('done');
      return 'done';
    } catch (e) {
      if (e instanceof Cancelled) return 'cancelled';
      throw e;
    } finally {
      this.cleanup();
      this.caption(null);
      this.running = false;
    }
  }

  /** 외부 모듈이 정리 대상을 등록 */
  own<T extends THREE.Object3D>(o: T, dispose?: () => void): T {
    return this.track(o, dispose);
  }

  private overviewOf(key: PartKey) {
    const c = this.ship.partCenter(key);
    const h = this.ship.meta.height;
    this.cam(new THREE.Vector3(0, Math.max(1.2, c.y * 0.6 + h * 0.2), 0), h * 1.6, 24, 10, 1.4);
  }

  /** 명세에 없는 보조 제스처 (언박싱 등) */
  async stepCustom(st: GestureStep, ctx: StepCtx) {
    this.check();
    if (this.skipping) {
      for (let k = 0; k < (st.n ?? 0); k++) ctx.onItem?.(k);
      ctx.onProgress?.(1);
      return;
    }
    this.hooks.onStep?.(0, 1, st.label);
    this.w.gestures.auto = this.auto;
    const r = await this.w.gestures.run(st, ctx);
    this.check();
    if (r === 'skipped') {
      if (!this.skipping) this.skip();
      for (let k = 0; k < (st.n ?? 0); k++) ctx.onItem?.(k);
    }
  }

  // 단계 스크립트가 쓰는 내부 접근자
  get world() {
    return this.w;
  }
  _insert = (...a: Parameters<Director['insert']>) => this.insert(...a);
  _impact = (...a: Parameters<Director['impact']>) => this.impact(...a);
}

/** 회전된 크기의 축 정렬 경계 상자 (원점 중심) */
function aabbBox(size: THREE.Vector3, q: THREE.Quaternion) {
  const b = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), size);
  return b.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
}

// ══════════════════════════════════════════════════════════════════
// 30단계 시나리오
// ══════════════════════════════════════════════════════════════════
type Script = (d: Director, n: number) => Promise<void>;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 공통 도구 */
function frontPts(d: Director, y: number, r: number, azs: number[]) {
  return azs.map((az) => {
    const a = (az * Math.PI) / 180;
    return V(Math.sin(a) * r, y, Math.cos(a) * r);
  });
}


const SCRIPTS: Record<number, Script> = {
  // 1. 설계도
  1: async (d, n) => {
    const w = d.world;
    const ship = w.ship!;
    await ship.ensure(['structure', 'hull', 'cockpit', 'systems']);
    const h = ship.meta.height;
    // 전체 우주선 홀로그램 (모든 부품 복제, 공유 지오메트리)
    const holo = new THREE.Group();
    const mat = w.mats.hologram.clone();
    mat.uniforms.uTime = w.mats.uniforms.uTime;
    mat.uniforms.uH.value = h;
    mat.uniforms.uReveal.value = 0;
    for (const p of ship.parts.values()) {
      const c = p.node.clone(true);
      c.position.copy(p.homePos);
      c.visible = true;
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.material = mat;
          m.visible = m.geometry.type !== 'PlaneGeometry';
        } else o.visible = !o.userData.fx; // 불꽃 효과는 홀로그램에서 제외
      });
      c.userData.home = p.homePos.clone();
      c.userData.dir = p.approach.clone();
      holo.add(c);
    }
    holo.position.y = 0.05;
    w.stage.scene.add(holo);
    const beams: THREE.Mesh[] = [];
    for (const e of w.hangar.emitters) {
      const geo = new THREE.CylinderGeometry(0.03, 0.22, 4.5, 12, 1, true);
      geo.translate(0, 2.25, 0);
      const bm = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#8fc7ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      bm.position.copy(e.getWorldPosition(new THREE.Vector3()));
      w.stage.scene.add(bm);
      beams.push(bm);
    }
    const cleanup = () => {
      holo.removeFromParent();
      mat.dispose();
      for (const b of beams) {
        b.removeFromParent();
        b.geometry.dispose();
        (b.material as THREE.Material).dispose();
      }
    };
    try {
      d.cam(V(0, h * 0.35, 0), h * 1.9, 20, 6, 1.6);
      d.caption('설계도', '어두운 격납고에 첫 불빛이 들어옵니다');
      const hum = d.loop('charge');
      await d.step(n, 0, {
        loop: 'charge',
        onProgress: (k) => {
          for (const b of beams) (b.material as THREE.MeshBasicMaterial).opacity = k * 0.35;
          mat.uniforms.uReveal.value = k * 0.15;
          hum.set({ gain: k * 0.05 });
        },
      });
      hum.stop();
      d.sfx('power_up');
      d.hap('snap');
      // 스캔 라인이 아래에서 위로 우주선을 그린다
      await d.tween(2.6, (k) => (mat.uniforms.uReveal.value = 0.15 + k * 0.9), smooth);
      d.sfx('beep_soft');
      d.caption(null);
      // 설계도 펼치기: 위로 밀면 부품들이 결합 방향으로 흩어져 분해도
      const spread = (k: number) => {
        for (const c of holo.children) c.position.copy(c.userData.home).addScaledVector(c.userData.dir, k * 1.1);
      };
      await d.step(n, 1, {
        from: () => V(0, 0.5, 0),
        to: () => V(0, h * 0.9, 0),
        onProgress: (k) => spread(k),
      });
      d.sfx('whoosh');
      await d.wait(0.5);
      // 부품이 하나씩 제자리로 모이며 하이라이트 (설계 순서 = 조립 순서)
      const kids = [...holo.children].sort((a, b) => (a.name < b.name ? -1 : 1));
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i];
        const from = c.position.clone();
        void d.tween(0.5, (k) => c.position.lerpVectors(from, c.userData.home, k), easeOut);
        if (i % 3 === 0) d.sfx('tick', { pitch: 0.8 + i * 0.03 });
        await d.wait(0.07);
      }
      await d.wait(0.5);
      d.sfx('complete');
      d.hap('success');
      d.caption('설계도 완성', '30개 단계의 조립 순서가 기록되었어요');
      await d.tween(3.2, (k) => (holo.rotation.y = k * Math.PI * 2), smooth);
      for (const b of beams) (b.material as THREE.MeshBasicMaterial).opacity = 0;
    } finally {
      cleanup();
    }
  },

  // 2. 작업대
  2: async (d, n) => {
    const w = d.world;
    const hg = w.hangar;
    hg.platformK = 0;
    hg.applyPlatform();
    const L = hg.lights;
    const base = { key: L.key.intensity, hemi: L.hemi.intensity, rim: L.rim.intensity, fill: L.fill.intensity };
    L.key.intensity = 0.15;
    L.hemi.intensity = 0.08;
    L.rim.intensity = 0;
    L.fill.intensity = 0.3;
    d.cam(V(0, 0.6, 0), 8.5, 30, 16, 1.6);
    d.caption('제작 작업대', '차단기를 올려 격납고를 깨우세요');
    await d.step(n, 0, {
      onItem: (i) => {
        if (i === 0) {
          d.sfx('hum_on');
          void d.tween(0.8, (k) => {
            L.key.intensity = 0.15 + (base.key - 0.15) * k;
            L.hemi.intensity = 0.08 + (base.hemi - 0.08) * k;
          });
        } else if (i === 1) {
          d.sfx('hydraulic_release', { gain: 0.6 });
          void d.tween(0.6, (k) => (L.fill.intensity = 0.3 + (base.fill - 0.3) * k));
        } else {
          d.sfx('servo_long');
          for (const a of Object.values(hg.arms)) {
            a.setGrip(0.6);
            a.reach(V(a.root.position.x * 0.6, 2.2, a.root.position.z * 0.3), 0.6);
          }
        }
      },
    });
    d.caption(null);
    const hyd = d.loop('hydraulic_hold');
    d.cam(V(0, 0.4, 0), 5.0, 55, 6, 1.2);
    await d.step(n, 1, {
      onProgress: (k) => {
        hg.platformK = smooth(k);
        hg.applyPlatform();
        hyd.set({ gain: 0.05 + k * 0.12, pitch: 0.8 + k * 0.5 });
      },
    });
    hyd.stop();
    hg.platformK = 1;
    hg.applyPlatform();
    d.shake(0.5);
    d.sfx('clamp');
    w.fx.smoke.billow(V(0, 0.05, 0), 2.0, 12, 0.4, 0.2);
    L.rim.intensity = base.rim;
    // 지그 기둥이 디자인 높이로 솟음
    const target = w.ship!.meta.cradle;
    await d.tween(0.8, (k) => w.hangar.setCradle(0.3 + (target - 0.3) * k), easeOut);
    d.sfx('clunk_light');
    // 로봇팔 보정 동작
    d.cam(V(0, 1.6, 0), 6.5, 0, 14, 1.2);
    d.caption('로봇팔 보정', '양팔의 관절 범위를 확인합니다');
    const arms = Object.values(hg.arms);
    const poses = [
      [V(1.6, 2.6, -0.4), 1.2],
      [V(0.9, 1.4, 0.8), 0.2],
      [V(1.4, 2.0, -1.0), Math.PI / 2],
    ] as const;
    for (const [pt, pitch] of poses) {
      d.sfx('servo', { gain: 0.6 });
      arms.forEach((a, i) => {
        a.reach(V(i === 0 ? pt.x : -pt.x, pt.y, pt.z), pitch, i ? -1.5 : 1.5);
        a.setGrip(i ? 0 : 1);
      });
      await d.wait(1.1);
      d.sfx('click_fine');
    }
    arms.forEach((a) => {
      a.park();
      a.setGrip(0);
    });
    await d.wait(1.0);
    d.sfx('complete');
    d.hap('success');
    d.caption('작업대 준비 완료', '지그 높이 정상 · 로봇팔 2기 대기');
    await d.wait(1.6);
  },

  // 3. 하부 프레임 — 지그 안착 + 클램프 4개
  3: async (d, n) => {
    const w = d.world;
    const { home } = await d._insert(n, 'frame_lower', { el: 20, lock: 'thunk' });
    const posts = w.hangar.posts;
    d.cam(V(0, 0.8, 0), 3.6, 30, 24, 1.0);
    await d.step(n, 1, {
      points: () => posts.map((p) => p.getWorldPosition(new THREE.Vector3()).setY(w.ship!.meta.cradle)),
      onItem: (i) => {
        d.sfx('clamp', { pitch: 1 + i * 0.04 });
        d.hap('lock');
        const pp = posts[i].getWorldPosition(new THREE.Vector3()).setY(w.ship!.meta.cradle);
        w.fx.sparks.burst(pp, 6, 0.8);
      },
    });
    // 하중 테스트: 프레임이 1mm 가라앉았다 안정
    d.caption('하중 테스트', '지그 압력 정상');
    const p = d.part('frame_lower');
    d.sfx('hydraulic', { gain: 0.6 });
    await d.tween(0.9, (k) => (p.node.position.y = p.homePos.y - 0.012 * Math.sin(k * Math.PI) * (1 - k * 0.4)));
    p.node.position.copy(p.homePos);
    d.sfx('beep_ok');
    d.hap('success');
    void home;
    await d.wait(1.0);
  },

  // 4. 중앙 골격 — 끼워 내림 + 볼트 토크
  4: async (d, n) => {
    const w = d.world;
    await d._insert(n, 'frame_core', { el: 18 });
    const b = d.box('frame_core');
    const r = Math.max(b.max.x, b.max.z) * 0.92;
    const y = b.min.y + 0.06;
    const bolts = frontPts(d, y, r, [-48, -16, 16, 48]);
    const boltMeshes: THREE.Mesh[] = [];
    for (const bp of bolts) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.05, 6), w.mats.get('chrome'));
      m.position.copy(bp).setY(y + 0.06);
      w.stage.scene.add(m);
      boltMeshes.push(m);
    }
    try {
      d.cam(V(0, y + 0.1, r * 0.6), 2.4, 0, 20, 1.0);
      const arm = d.armFor(V(1, 0, 0));
      await d.step(n, 1, {
        points: () => bolts,
        onProgress: (_k, info) => {
          const i = info?.item ?? -1;
          if (i >= 0 && boltMeshes[i]) {
            const t = info?.value ?? 0;
            boltMeshes[i].position.y = y + 0.06 - t * 0.05;
            boltMeshes[i].rotation.y = t * 9;
            arm?.reach(boltMeshes[i].position.clone().add(V(0, 0.12, 0.1)), Math.PI / 2, t * 9);
          }
        },
        onItem: (i) => {
          boltMeshes[i].position.y = y + 0.01;
          w.fx.sparks.burst(bolts[i], 4, 0.6);
        },
      });
      arm?.park();
      // 비틀림 테스트: 응력 라인이 골격을 타고 위로
      d.caption('비틀림 테스트', '추력 경로 정상');
      d.sfx('hum_on', { gain: 0.6 });
      await d.tween(1.4, (k) => {
        d.world.ship!.heat('frame_core', '#7fc8ff', Math.sin(k * Math.PI) * 1.4);
        d.world.ship!.heat('frame_lower', '#7fc8ff', Math.sin(Math.min(1, k * 1.6) * Math.PI) * 1.0);
      });
      d.world.ship!.heat('frame_core', 0, 0);
      d.world.ship!.heat('frame_lower', 0, 0);
      d.sfx('beep_ok');
      d.hap('success');
      await d.wait(0.8);
    } finally {
      for (const m of boltMeshes) {
        m.geometry.dispose();
        m.removeFromParent();
      }
    }
  },

  // 5. 상부 골격 — 정렬 레이저 + 원주 용접
  5: async (d, n) => {
    const w = d.world;
    // 정렬 레이저 3줄 (도입)
    const p = d.part('frame_upper');
    const b0 = d.box('frame_upper');
    const yS = b0.min.y + 0.02;
    await d._insert(n, 'frame_upper', { el: 16 });
    const seam = d.surfaceArc(['frame_upper', 'frame_core'], yS + 0.01, -75, 75, 24);
    if (seam.length < 3) seam.splice(0, seam.length, ...frontPts(d, yS, Math.max(b0.max.x, b0.max.z), [-60, -30, 0, 30, 60]));
    const bead = d.bead(seam, 0.014);
    const arm = d.armFor(V(1, 0, 0));
    const armR = d.armFor(V(-1, 0, 0));
    d.cam(seam[Math.floor(seam.length / 2)].clone(), 2.2, 0, 14, 1.0);
    let last = seam[0].clone();
    await d.step(n, 1, {
      points: () => seam,
      onProgress: (k, info) => {
        bead.grow(k);
        bead.cool(1);
        const pt = info?.point;
        if (pt) {
          last = pt;
          const a = pt.x >= 0 ? arm : armR;
          const tip = pt.clone().add(pt.clone().setY(0).normalize().multiplyScalar(0.45)).add(V(0, 0.25, 0));
          a?.reach(tip, 0.9);
          const beam = pt.x >= 0 ? w.fx.beamL : w.fx.beamR;
          // 이음선 중앙(x=0)을 넘으면 반대쪽 팔이 이어받는다 — 쉬는 팔의 빔은 끈다 (OQ-18: 빔 2줄이 동시에 남아 '직선 가이드'로 보였다)
          (pt.x >= 0 ? w.fx.beamR : w.fx.beamL).mesh.visible = false;
          (pt.x >= 0 ? armR : arm)?.park();
          beam.set(a ? a.tcpWorld() : tip, pt, 1, performance.now() / 1000);
          if (Math.random() < 0.6) w.fx.sparks.burst(pt, 3, 1.3, pt.clone().setY(0).normalize());
        }
      },
    });
    w.fx.beamL.mesh.visible = false;
    w.fx.beamR.mesh.visible = false;
    arm?.park();
    armR?.park();
    void d.slowmo(0.4, 0.6);
    d.sfx('steam');
    for (let i = 0; i < seam.length; i += 3) w.fx.smoke.jet(seam[i], seam[i].clone().setY(0).normalize().add(UP).normalize(), 2, 0.3, 0.05);
    d.caption('냉각', '용접 비드가 식는 중');
    await d.tween(2.2, (k) => bead.cool(1 - k), smooth);
    // 상단 데크 조명 점등 (골격 3단 연결)
    d.sfx('hum_on', { gain: 0.5 });
    await d.tween(0.8, (k) => w.ship!.heat('frame_upper', '#ffd2a0', Math.sin(k * Math.PI) * 0.6));
    w.ship!.heat('frame_upper', 0, 0);
    d.sfx('beep_ok');
    d.hap('success');
    void last;
    void p;
    await d.wait(0.6);
  },

  // 6. 연료 탱크 — 삽입 + 90° 회전 잠금 + 가압
  6: async (d, n) => {
    const w = d.world;
    const { p, home } = await d._insert(n, 'fuel_tank', { el: 30, extra: 1.2 });
    const b = d.box('fuel_tank');
    const top = V(0, b.max.y, 0);
    const ring = d.lockRing(top.clone().add(V(0, 0.02, 0)), Math.max(0.2, (b.max.x - b.min.x) * 0.32));
    d.cam(top, 2.6, 20, 40, 1.0);
    const q0 = p.homeQuat.clone();
    const qa = new THREE.Quaternion();
    await d.step(n, 1, {
      center: () => top,
      onProgress: (k) => {
        ring.set(k * Math.PI / 2, k);
        p.node.quaternion.copy(q0).multiply(qa.setFromAxisAngle(UP, (1 - k) * -0.2));
      },
    });
    p.node.quaternion.copy(q0);
    ring.set(Math.PI / 2, 1);
    d._impact(top, UP, 0.5);
    // 가압
    d.cam(home, 2.8, 30, 16, 0.9);
    let leak = 0;
    await d.step(n, 2, {
      loop: 'charge',
      onProgress: (k) => {
        w.drawMonitors({ title: '탱크 압력', big: `${(k * 3.2).toFixed(2)} bar`, sub: k > 0.62 ? '정상 범위' : '가압 중', bar: k });
        leak += k;
        if (leak > 4) {
          leak = 0;
          w.fx.puffs.jet(top.clone().add(V(0.12, 0, 0.1)), V(0.6, 0.6, 0.4).normalize(), 1, 0.6, 0.03);
        }
      },
    });
    d.caption('누설 검사', '압력 유지 중 · 3초');
    d.sfx('hiss', { gain: 0.4 });
    await d.wait(1.0);
    for (let i = 0; i < 3; i++) {
      d.sfx('tick', { pitch: 0.9 });
      await d.wait(0.6);
    }
    d.sfx('beep_ok');
    d.hap('success');
    d.caption('압력 유지 확인', '누설 0.00 bar/min');
    await d.wait(1.0);
  },

  // 7. 연료 공급관 — 밀어 넣기 + 배관 2개 연결 + 밸브 개방 → 빛 흐름
  7: async (d, n) => {
    const w = d.world;
    w.mats.uniforms.uFlow.value = 0;
    await d._insert(n, 'fuel_lines', { az: 140, el: 16 });
    const t = d.box('fuel_tank');
    const fl = d.box('fuel_lines');
    const y0 = Math.min(t.min.y, fl.max.y) - 0.05;
    const r = Math.max(0.25, (t.max.x - t.min.x) * 0.3);
    const pairs = [
      V(r + 0.55, y0 + 0.2, 0.4), V(r * 0.6, y0, 0.2),
      V(-r - 0.55, y0 - 0.1, 0.4), V(-r * 0.6, Math.max(0.6, fl.min.y + 0.1), 0.2),
    ];
    d.cam(V(0, y0, 0), 2.8, 18, 10, 1.0);
    await d.step(n, 1, {
      points: () => pairs,
      onItem: (i) => {
        w.fx.sparks.burst(pairs[i * 2 + 1], 5, 0.6);
        d._impact(pairs[i * 2 + 1], V(0, 0, 1), 0.3);
      },
    });
    const flow = d.loop('flow');
    await d.step(n, 2, {
      onProgress: (k) => {
        w.mats.uniforms.uFlow.value = k;
        flow.set({ gain: 0.03 + k * 0.12, tone: 0.7 + k });
      },
    });
    d.caption('유량 확인', '탱크 → 엔진 공급 라인 개방');
    d.cam(V(0, (t.min.y + fl.min.y) / 2, 0), 3.2, 30, 8, 1.6);
    await d.wait(2.4);
    flow.stop(0.8);
    w.mats.uniforms.uFlow.value = 0.35;
    d.sfx('beep_ok');
    d.hap('success');
    await d.wait(0.5);
  },

  // 8. 중앙 엔진 — 장착 + 짐벌 + 스위치 + 점화
  8: async (d, n) => {
    const w = d.world;
    const ship = w.ship!;
    const { p, home } = await d._insert(n, 'engine_main', { el: 2, dist: 3.2, az: 24 });
    const b = d.box('engine_main');
    const c = V(0, (b.min.y + b.max.y) / 2, 0);
    const ring = d.lockRing(V(0, b.max.y - 0.05, 0), Math.max(0.25, (b.max.x - b.min.x) * 0.42));
    const q0 = p.homeQuat.clone();
    const qa = new THREE.Quaternion();
    await d.step(n, 1, {
      center: () => c,
      onProgress: (k) => {
        ring.set(k * (Math.PI / 3), k);
        p.node.quaternion.copy(q0).multiply(qa.setFromAxisAngle(UP, (1 - k) * -0.25));
      },
    });
    p.node.quaternion.copy(q0);
    d.cam(V(0, b.min.y + 0.4, 0), 3.6, 28, 4, 1.0);
    await d.step(n, 2, {
      onItem: (i) => {
        if (i === 0) {
          w.mats.uniforms.uFlow.value = 0.6;
          d.sfx('pneumatic');
        } else {
          for (let k = 0; k < 4; k++) setTimeout(() => d.sfx('zap', { gain: 0.3 }), k * 120);
        }
      },
    });
    // 점화: 길게 누르는 동안 터빈 스풀업 → 점화 → 불꽃
    const turb = d.loop('turbine');
    const eng = d.loop('engine');
    let ignited = false;
    const exit = V(0, b.min.y, 0);
    await d.step(n, 3, {
      loop: 'charge',
      onProgress: (k) => {
        p.over.spin = Math.min(1, k * 1.6);
        turb.set({ gain: 0.03 + k * 0.1, pitch: 0.4 + k * 1.2 });
        if (k > 0.55 && !ignited) {
          ignited = true;
          d.sfx('ignite');
          d.hap('heavy_lock');
          void d.slowmo(0.4, 0.9);
          w.fx.sparks.burst(exit, 16, 2.2, V(0, -1, 0));
        }
        if (ignited) {
          p.over.throttle = 0.35 + (k - 0.55) * 1.3;
          eng.set({ gain: 0.08 + k * 0.2, tone: 0.6 + k });
          w.haptic.engine(p.over.throttle);
          w.shake(0.12 + k * 0.2);
          w.mats.uniforms.uFlow.value = 0.6 + k * 0.4;
        }
      },
    });
    if (!ignited) {
      d.sfx('ignite');
      p.over.spin = 1;
    }
    p.over.throttle = 0.85;
    w.haptic.engine(0.85);
    eng.set({ gain: 0.26, tone: 1.6 });
    d.cam(V(0, b.min.y - 0.2, 0), 5.2, 70, 6, 1.6);
    d.caption('점화 시험', '추력 85% · 터빈 9,400 RPM');
    for (let i = 0; i < 18; i++) {
      w.shake(0.25);
      w.fx.smoke.billow(V(0, 0.05, 0), 0.4, 1, 0.35, 0.1);
      await d.wait(0.12);
    }
    // 서서히 꺼짐
    await d.tween(1.6, (k) => {
      p.over.throttle = 0.85 * (1 - k);
      p.over.spin = 1 - k * 0.8;
      eng.set({ gain: 0.26 * (1 - k) });
      turb.set({ pitch: 1.6 - k });
    });
    w.haptic.engine(0);
    eng.stop();
    turb.stop(1.2);
    d.sfx('power_down', { gain: 0.5 });
    d.hap('success');
    void ship;
    void home;
    await d.wait(0.6);
  },

  // 9. 왼쪽 보조 엔진 — 측면 장착 + 커넥터 + 터빈 튕기기
  9: async (d, n) => {
    const w = d.world;
    const { p, home } = await d._insert(n, 'engine_left', { el: 10 });
    const b = d.box('engine_left');
    const conn = [V(b.min.x - 0.05, b.max.y + 0.35, (b.min.z + b.max.z) / 2 + 0.3), V(Math.max(0.3, b.min.x - 0.1), b.max.y - 0.05, (b.min.z + b.max.z) / 2)];
    d.cam(home, 2.4, 70, 12, 1.0);
    await d.step(n, 1, { points: () => conn, onItem: () => d._impact(conn[1], V(1, 0, 0), 0.3) });
    // 흡입구 정면 클로즈업 + 튕기기
    const intake = V((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
    d.cam(intake, 1.8, 40, 40, 1.0);
    const turb = d.loop('turbine');
    await d.step(n, 2, {
      center: () => intake,
      onProgress: (_k, info) => {
        const rpm = info?.value ?? 0;
        p.over.spin = rpm;
        turb.set({ gain: 0.02 + rpm * 0.12, pitch: 0.4 + rpm * 1.4 });
      },
    });
    p.over.spin = 1;
    d.caption('회전 테스트', '목표 RPM 도달 · 자립 회전');
    await d.wait(1.6);
    await d.tween(1.4, (k) => {
      p.over.spin = 1 - k;
      turb.set({ gain: 0.12 * (1 - k), pitch: 1.4 - k });
    });
    turb.stop();
    d.hap('success');
    await d.wait(0.4);
  },

  // 10. 오른쪽 엔진 — 장착 + 볼트 2개 + 스로틀 레버 → 3기 동시 점화
  10: async (d, n) => {
    const w = d.world;
    const { home } = await d._insert(n, 'engine_right', { el: 10 });
    const b = d.box('engine_right');
    const bolts = [V(b.max.x + 0.01, b.max.y - 0.1, b.max.z - 0.05), V(b.max.x + 0.01, b.max.y - 0.1, b.min.z + 0.05)];
    d.cam(home, 2.2, -60, 14, 1.0);
    await d.step(n, 1, { points: () => bolts, onItem: (i) => w.fx.sparks.burst(bolts[i], 4, 0.5) });
    const keys: PartKey[] = ['engine_left', 'engine_main', 'engine_right'];
    const parts = keys.map((k) => d.part(k));
    d.cam(V(0, 0.4, 0), 6.0, 160, 6, 1.4);
    const eng = d.loop('engine');
    const fired = [false, false, false];
    await d.step(n, 2, {
      onProgress: (k) => {
        parts.forEach((p, i) => {
          const th = k - i * 0.12;
          if (th > 0.2 && !fired[i]) {
            fired[i] = true;
            d.sfx('ignite', { gain: 0.6, pitch: 1 + i * 0.1 });
            d.hap('heavy_lock');
          }
          p.over.throttle = fired[i] ? Math.max(0.2, th) : 0;
          p.over.spin = Math.min(1, k * 1.5);
        });
        eng.set({ gain: 0.05 + k * 0.28, tone: 0.6 + k });
        w.haptic.engine(k);
        w.shake(0.1 + k * 0.3);
      },
    });
    parts.forEach((p) => (p.over.throttle = 0.9));
    d.caption('3기 동기 점화', '추력 균형 좌 33% · 중 34% · 우 33%');
    void d.slowmo(0.5, 1.0);
    for (let i = 0; i < 16; i++) {
      w.shake(0.35);
      w.fx.smoke.billow(V(0, 0.05, 0), 1.2, 2, 0.4, 0.1);
      await d.wait(0.12);
    }
    await d.tween(1.8, (k) => {
      parts.forEach((p) => {
        p.over.throttle = 0.9 * (1 - k);
        p.over.spin = 1 - k;
      });
      eng.set({ gain: 0.33 * (1 - k) });
    });
    w.haptic.engine(0);
    eng.stop();
    d.hap('success');
    await d.wait(0.5);
  },

  // 11. 하부 외장 — 밀착 + 잠금쇠 4개
  11: async (d, n) => {
    const w = d.world;
    await d._insert(n, 'skin_lower', { el: 4, az: 20 });
    const b = d.box('skin_lower');
    const y = b.min.y + (b.max.y - b.min.y) * 0.7;
    const pts = [-50, -18, 14, 46].map((az) => d.surface(['skin_lower'], az, y) ?? V(Math.sin((az * Math.PI) / 180), y, Math.cos((az * Math.PI) / 180)));
    d.cam(V(0, y, 0.6), 3.0, 0, 10, 1.0);
    await d.step(n, 1, {
      points: () => pts,
      onItem: (i) => {
        d.sfx('latch', { pitch: 0.95 + i * 0.05 });
        w.fx.sparks.burst(pts[i], 3, 0.4);
      },
    });
    // 밀착 확인: 이음선 둘레를 도는 궤도 샷
    d.caption('밀착 확인', '이음선 틈 0.0 mm');
    const ring = d.lockRing(V(0, b.max.y - 0.02, 0), Math.max(0.6, (b.max.x - b.min.x) / 2 + 0.01));
    await d.tween(2.0, (k) => {
      ring.set(k * Math.PI * 2, k);
      d.world.frameOn(V(0, y, 0), 3.2, -40 + k * 80, 8, 0.05);
    }, smooth);
    d.sfx('beep_ok');
    d.hap('success');
  },

  // 12. 왼쪽 동체 — 밀어 붙이기 + 세로 이음선 용접
  12: async (d, n) => {
    const w = d.world;
    await d._insert(n, 'skin_left', { el: 8 });
    const b = d.box('skin_left');
    const seam = d.surfaceLine(['skin_left'], 34, b.min.y + 0.12, b.max.y - 0.12, 18);
    if (seam.length < 3) return;
    const bead = d.bead(seam, 0.011);
    const arm = d.armFor(V(1, 0, 0));
    d.cam(seam[Math.floor(seam.length / 2)], 2.8, 34, 6, 1.0);
    await d.step(n, 1, {
      points: () => seam,
      onProgress: (k, info) => {
        bead.grow(k);
        const pt = info?.point;
        if (pt) {
          const out = pt.clone().setY(0).normalize();
          arm?.reach(pt.clone().addScaledVector(out, 0.5).add(V(0, 0.15, 0)), 0.6);
          w.fx.beamL.set(arm ? arm.tcpWorld() : pt.clone().addScaledVector(out, 0.5), pt, 1, performance.now() / 1000);
          if (Math.random() < 0.6) w.fx.sparks.burst(pt, 3, 1.2, out);
          w.drawMonitors({ title: '용접', big: `${Math.round(k * 100)}%`, sub: '세로 이음선', bar: k });
        }
      },
    });
    w.fx.beamL.mesh.visible = false;
    arm?.park();
    d.sfx('steam');
    await d.tween(2.0, (k) => bead.cool(1 - k));
    // 표면 마감: 반사광 스윕
    d.caption('표면 마감', '반사광이 이음선을 끊김 없이 넘어갑니다');
    const c = d.world.ship!.partCenter('skin_left');
    d.sfx('polish', { gain: 0.5 });
    await d.tween(1.6, (k) => w.fx.sweep.run(c, 1.1, k));
    w.fx.sweep.light.visible = false;
    d.hap('success');
  },

  // 13. 오른쪽 동체 — 밀어 붙이기 + 리벳 + 광택
  13: async (d, n) => {
    const w = d.world;
    await d._insert(n, 'skin_right', { el: 8 });
    const b = d.box('skin_right');
    const ys = [0.3, 0.5, 0.7].map((u) => b.min.y + (b.max.y - b.min.y) * u);
    const pts = ys.map((y, i) => d.surface(['skin_right'], -44 + i * 6, y) ?? V(-0.8, y, 0.5));
    d.cam(V(-0.4, (b.min.y + b.max.y) / 2, 0.4), 2.8, -44, 8, 1.0);
    await d.step(n, 1, {
      points: () => pts,
      onItem: (i) => {
        d.sfx('pneumatic');
        w.fx.puffs.jet(pts[i], pts[i].clone().setY(0).normalize(), 3, 0.4, 0.04);
      },
    });
    const c = d.world.ship!.partCenter('skin_right');
    const polish = d.loop('grind');
    w.ship!.heat('skin_right', '#2a2522', 0.0001);
    await d.step(n, 2, {
      center: () => c,
      onProgress: (k) => {
        w.fx.sweep.run(c, 1.0, (k * 3) % 1);
        polish.set({ gain: 0.06, tone: 1 + k });
        w.drawMonitors({ title: '광택', big: `${Math.round(k * 100)}%`, sub: '반사 게이지', bar: k });
      },
    });
    polish.stop();
    w.ship!.heat('skin_right', 0, 0);
    d.caption('동체 원통 완성', '좌·우 외장판의 이음선 반사광이 한 바퀴 이어집니다');
    d.sfx('polish', { gain: 0.6 });
    await d.tween(2.4, (k) => {
      const a = -Math.PI + k * Math.PI * 2;
      w.fx.sweep.light.visible = true;
      w.fx.sweep.light.position.set(Math.sin(a) * 1.6, c.y, Math.cos(a) * 1.6);
      w.fx.sweep.light.intensity = 9 * Math.sin(k * Math.PI);
    });
    w.fx.sweep.light.visible = false;
    d.hap('success');
  },

  // 14. 후면 외장 — 밀어 덮기 + 해치 회전 잠금 + 가열 테스트
  14: async (d, n) => {
    const w = d.world;
    await d._insert(n, 'skin_rear', { az: 150, el: 10 });
    const b = d.box('skin_rear');
    const y = (b.min.y + b.max.y) / 2;
    const hatch = d.surface(['skin_rear'], 180, y) ?? V(0, y, -1);
    const ring = d.lockRing(hatch, 0.16, V(0, 0, -1));
    d.cam(hatch, 2.2, 180, 8, 1.0);
    await d.step(n, 1, { center: () => hatch, onProgress: (k) => ring.set(k * Math.PI * 0.66, k) });
    d.cam(V(0, y, -0.3), 3.4, 150, 8, 1.0);
    await d.step(n, 2, {
      loop: 'charge',
      onProgress: (k) => {
        w.ship!.heat('skin_rear', '#ff5420', k * 2.2, (m) => m === 'ceramic' || m === 'hull' || m === 'hull_dark');
        w.drawMonitors({ title: '내열 테스트', big: `${Math.round(200 + k * 1250)}°C`, sub: '열차폐 타일', bar: k });
      },
    });
    d.caption('냉각', '열 분포 균일 · 손상 없음');
    d.sfx('steam');
    for (let i = 0; i < 5; i++) w.fx.smoke.jet(hatch.clone().add(V((i - 2) * 0.2, (i % 2) * 0.3, 0)), V(0, 0.6, -1).normalize(), 2, 0.4, 0.06);
    await d.tween(2.4, (k) => w.ship!.heat('skin_rear', '#ff5420', 2.2 * (1 - k)), smooth);
    w.ship!.heat('skin_rear', 0, 0);
    d.hap('success');
  },

  // 15. 조종석 바닥 — 내려 장착 + 전원 버스 3개
  15: async (d, n) => {
    const w = d.world;
    const { home } = await d._insert(n, 'cockpit_floor', { el: 40 });
    d.cam(home, 2.6, 10, 55, 1.0);
    const L = w.ship!;
    await d.step(n, 1, {
      onItem: (i) => {
        d.sfx(i === 0 ? 'power_up' : 'relay');
        void d.tween(0.5, (k) => L.heat('cockpit_floor', '#ffcf9a', (i + k) * 0.35));
      },
    });
    d.sfx('hum_on');
    d.caption('전력 확인', '주 전원 28V · 버스 A/B 정상');
    const pl = new THREE.PointLight('#ffd7a8', 0, 3, 2);
    pl.position.copy(home).add(V(0, 0.6, 0));
    w.stage.scene.add(pl);
    await d.tween(1.0, (k) => (pl.intensity = k * 3));
    await d.wait(1.0);
    await d.tween(0.8, (k) => {
      L.heat('cockpit_floor', '#ffcf9a', 1.05 * (1 - k));
      pl.intensity = 3 * (1 - k);
    });
    pl.removeFromParent();
    pl.dispose();
    L.heat('cockpit_floor', 0, 0);
    d.hap('success');
  },

  // 16. 첫 좌석 — 내려 얹기 + 레일 슬라이드 + 안전벨트
  16: async (d, n) => {
    const w = d.world;
    const p = d.part('seat_1');
    const railOff = V(0, 0, -0.14);
    p.over.belt = 0;
    const { home } = await d._insert(n, 'seat_1', { el: 40, endOffset: railOff });
    d.cam(home, 1.8, 50, 18, 1.0);
    const from = p.homePos.clone().add(railOff);
    await d.step(n, 1, {
      onProgress: (k) => p.node.position.lerpVectors(from, p.homePos, k),
    });
    p.node.position.copy(p.homePos);
    d.sfx('latch');
    const belt = w.ship!.nodeWorld('seat_1', '__belt') ?? home.clone().add(V(0, 0.4, 0));
    const pts = [belt.clone().add(V(0.25, 0.35, 0.15)), belt.clone().add(V(-0.05, -0.15, 0.12))];
    await d.step(n, 2, { points: () => pts, onProgress: (k) => (p.over.belt = k) });
    p.over.belt = 1;
    d.caption('벨트 장력 테스트', '버클 잠금 확인');
    d.sfx('clunk_light');
    await d.tween(0.6, (k) => (p.over.belt = 1 - Math.sin(k * Math.PI) * 0.08));
    d.hap('success');
  },

  // 17. 두 번째 좌석 — 장착 + 이니셜 각인
  17: async (d, n) => {
    const w = d.world;
    const ship = w.ship!;
    const { home } = await d._insert(n, 'seat_2', { el: 40 });
    const p = d.part('seat_2');
    const dec = p.decals.find((x) => x.kind === 'initial');
    ship.initialsK = 0;
    ship.redrawDecals('initial');
    const pts: THREE.Vector3[] = [];
    if (dec?.mesh) {
      dec.mesh.updateMatrixWorld(true);
      // 글자 획을 닮은 S 곡선 (헤드레스트 위)
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        pts.push(dec.mesh.localToWorld(V((u - 0.5) * dec.w * 0.8, Math.sin(u * Math.PI * 2) * dec.h * 0.28, 0.004)));
      }
    } else {
      for (let i = 0; i <= 10; i++) pts.push(home.clone().add(V((i / 10 - 0.5) * 0.15, 0.3, -0.12)));
    }
    d.cam(pts[8] ?? home, 1.0, 180, 10, 1.0);
    const sp = w.fx.sparks;
    await d.step(n, 1, {
      points: () => pts,
      onProgress: (k, info) => {
        ship.initialsK = k;
        ship.redrawDecals('initial');
        if (info?.point && Math.random() < 0.5) sp.burst(info.point, 1, 0.3);
      },
    });
    ship.initialsK = 1;
    ship.redrawDecals('initial');
    d.caption('두 좌석 이니셜 점등', '나란히, 우리 둘의 자리');
    d.cam(home.clone().add(V(0.25, 0, 0)), 1.9, 180, 12, 1.4);
    d.sfx('complete');
    await d.wait(1.6);
  },

  // 18. 계기판 — 장착 + 시스템 부팅 + 진단
  //  카메라 설계 (Phase 3): 좌석이 계기판을 가리던 문제 → 장면마다 시선이 좌석 위를 지나도록 높이를 계산한 전용 구도
  //   ① 장착: 앞쪽 위 3/4 — 계기판이 데크 앞쪽으로 내려오는 경로와 두 좌석이 함께 보임(좌석은 계기판 뒤)
  //   ② 부팅: 두 헤드레스트 너머 '어깨 위' 시점 — 시선이 헤드레스트 위 0.2m 이상으로 지나가는 높이, 켜는 시스템 쪽으로 이동
  //   ③ 진단: 가운데 화면으로 천천히 다가가며 게이지 스윕
  18: async (d, n) => {
    const w = d.world;
    const ship = w.ship!;
    ship.screenBoot = 0;
    ship.bootLevels = [0, 0, 0, 0];
    ship.redrawDecals('screen');
    const { home } = await d._insert(n, 'dashboard', { el: 34, az: 28 });
    const p = d.part('dashboard');
    // 우주선 좌표계(정면 = +Z) 기준 점들
    const S = (x: number, y: number, z: number) => ship.group.localToWorld(V(x, y, z));
    const deckY = ship.group.worldToLocal(home.clone()).y - 0.25;
    const panelZ = ship.group.worldToLocal(home.clone()).z;
    const panel = S(0, deckY + 0.42, panelZ - 0.06);
    // 헤드레스트 너머 시점: 계기판 뒤 1.2m, 데크 위 1.75m (≈46° 내려다봄)
    //  → 헤드레스트(데크+0.81) 위로 시선이 0.4m 이상 지나가 좌석이 화면 아래 가장자리에만 걸린다
    const over = (x: number, push = 0) => ({ pos: S(x * 0.45, deckY + 1.75 - push * 0.4, panelZ - 1.2 + push * 0.45), tgt: panel.clone().add(ship.group.localToWorld(V(x * 0.8, 0, 0)).sub(ship.group.localToWorld(V(0, 0, 0)))) });
    const shot = (o: { pos: THREE.Vector3; tgt: THREE.Vector3 }, dur: number, fov = 50) => {
      const off = o.pos.clone().sub(o.tgt);
      const dist = off.length();
      const az = THREE.MathUtils.radToDeg(Math.atan2(off.x, off.z));
      const el = THREE.MathUtils.radToDeg(Math.asin(off.y / dist));
      d.camFree(o.tgt, dist, az, el, dur, fov);
    };
    d.caption('계기판 장착 완료', '두 좌석 너머로 시스템을 깨워요');
    // 장착 3/4 구도 → 어깨 너머: 보간 경로가 계기판 덮개를 관통해 흰 판이 화면을 가렸다 → 컷 후 천천히 밀기
    shot(over(0, -0.25), 0.01);
    await d.wait(0.05);
    shot(over(0), 1.6);
    await d.wait(1.0);
    d.caption(null);
    // 화면이 놓인 각도: 왼쪽(항법) · 가운데(추진) · 오른쪽(생명유지)
    const sx = [-0.32, 0, 0.32];
    await d.step(n, 1, {
      onItem: (i) => {
        d.sfx('switch');
        d.sfx('boot', { pitch: 1 + i * 0.08, delay: 0.15 });
        d.hap('snap');
        shot(over(sx[i] ?? 0, 0.45), 0.9);
        void d.tween(1.1, (k) => {
          ship.screenBoot = 1;
          ship.bootLevels[i] = Math.max(ship.bootLevels[i], k);
          if (i === 2) ship.bootLevels[3] = Math.max(ship.bootLevels[3], k);
          ship.redrawDecals('screen');
        });
      },
    });
    ship.screenBoot = 1;
    ship.bootLevels = [1, 1, 1, 1];
    ship.redrawDecals('screen');
    // 진단: 이미 설치된 장치 상태를 읽음 — 가운데 화면으로 다가가며 게이지 스윕
    const st = (k: PartKey) => (ship.isInstalled(k) ? '정상' : '—');
    d.caption('시스템 진단', `연료 ${st('fuel_tank')} · 엔진 ${st('engine_main')} · 전력 ${st('cockpit_floor')}`);
    shot(over(0, 0.75), 2.2, 44);
    d.sfx('beep_ok');
    await d.tween(1.8, (k) => (p.over.gauge = Math.sin(k * Math.PI)));
    p.over.gauge = 0.3;
    d.hap('success');
    await d.wait(0.6);
  },

  // 19. 유리창 — 끼우기 + 진공 밀폐 + 김 닦기
  19: async (d, n) => {
    const w = d.world;
    const { home } = await d._insert(n, 'canopy', { el: 10, az: 0 });
    const glass = w.mats.get('glass') as THREE.MeshPhysicalMaterial;
    const base = { op: glass.opacity, rough: glass.roughness };
    d.cam(home, 2.4, 0, 8, 1.0);
    await d.step(n, 1, {
      onProgress: (k) => {
        w.fx.sweep.run(home, 0.9, k);
        if (k > 0.5) w.drawMonitors({ title: '실내 압력', big: `${(0.6 + k * 0.4).toFixed(2)} atm`, sub: '가스켓 압착', bar: k });
      },
    });
    w.fx.sweep.light.visible = false;
    d.sfx('glass_seal');
    // 김 서림 → 닦기
    glass.opacity = 0.75;
    glass.roughness = 0.55;
    await d.step(n, 2, {
      center: () => home,
      onProgress: (k) => {
        glass.opacity = 0.75 - (0.75 - base.op) * k;
        glass.roughness = 0.55 - (0.55 - base.rough) * k;
      },
    });
    glass.opacity = base.op;
    glass.roughness = base.rough;
    d.caption('밀폐 테스트', '내부 압력 1.00 atm 유지');
    await d.tween(1.4, (k) => w.fx.sweep.run(home, 1.1, k));
    w.fx.sweep.light.visible = false;
    d.hap('success');
  },

  // 20. 머리 — 덮기 + 바요넷 회전 잠금
  20: async (d, n) => {
    const w = d.world;
    const { p } = await d._insert(n, 'nose', { el: 30, az: 30 });
    const b = d.box('nose');
    const c = V(0, b.min.y + (b.max.y - b.min.y) * 0.3, 0);
    const ring = d.lockRing(V(0, b.min.y + 0.03, 0), Math.max(0.4, (b.max.x - b.min.x) / 2 + 0.02));
    const q0 = p.homeQuat.clone();
    const qa = new THREE.Quaternion();
    d.cam(c, 3.0, 20, 28, 1.0);
    await d.step(n, 1, {
      center: () => c,
      onProgress: (k) => {
        ring.set(k * Math.PI * 0.66, k);
        p.node.quaternion.copy(q0).multiply(qa.setFromAxisAngle(UP, (1 - k) * -0.2));
      },
      onDetent: () => w.fx.sparks.burst(V(0, b.min.y, (b.max.z - b.min.z) / 2), 2, 0.4),
    });
    p.node.quaternion.copy(q0);
    d._impact(V(0, b.min.y, 0), UP, 0.8);
    d.caption('강성 테스트', '외형 완성');
    await d.tween(0.6, (k) => (p.node.position.y = p.homePos.y - 0.01 * Math.sin(k * Math.PI)));
    p.node.position.copy(p.homePos);
    w.overview(1.8);
    d.sfx('complete');
    d.hap('success');
    await d.wait(1.8);
  },

  // 21. 왼쪽 날개 — 끼우기 + 핀 + 레버 전개
  21: async (d, n) => {
    const w = d.world;
    const p = d.part('wing_left');
    p.over.wing = 0;
    const { home } = await d._insert(n, 'wing_left', { el: 8 });
    const hinge = p.pivots.size ? [...p.pivots.values()][0].node.getWorldPosition(new THREE.Vector3()) : home;
    const pin = [hinge.clone().add(V(0.15, 0.45, 0.1)), hinge.clone()];
    d.cam(hinge, 1.9, 60, 14, 1.0);
    await d.step(n, 1, { points: () => pin, onItem: () => d._impact(hinge, V(1, 0, 0), 0.4) });
    const hyd = d.loop('hydraulic_hold');
    d.cam(home, 3.4, 50, 12, 1.2);
    await d.step(n, 2, {
      onProgress: (k) => {
        p.over.wing = smooth(k);
        hyd.set({ gain: 0.04 + k * 0.1 });
      },
    });
    hyd.stop();
    p.over.wing = 1;
    d.sfx('deploy');
    d.shake(0.3);
    d.caption('전개 각도 확인', '날개 각 정상');
    d.hap('success');
    await d.wait(0.8);
  },

  // 22. 오른쪽 날개 — 끼우기 + 핀 + 동기화
  22: async (d, n) => {
    const w = d.world;
    const p = d.part('wing_right');
    const pl = d.part('wing_left');
    p.over.wing = 1;
    const { home } = await d._insert(n, 'wing_right', { el: 8 });
    const hinge = p.pivots.size ? [...p.pivots.values()][0].node.getWorldPosition(new THREE.Vector3()) : home;
    const pin = [hinge.clone().add(V(-0.15, 0.45, 0.1)), hinge.clone()];
    d.cam(hinge, 1.9, -60, 14, 1.0);
    await d.step(n, 1, { points: () => pin, onItem: () => d._impact(hinge, V(-1, 0, 0), 0.4) });
    d.cam(V(0, home.y, 0), 6.0, 0, 10, 1.2);
    const servo = d.loop('hydraulic_hold');
    let lagged = 1;
    await d.step(n, 2, {
      trips: 2,
      onProgress: (_k, info) => {
        const v = info?.value ?? 0;
        const fold = 1 - v * 0.85;
        pl.over.wing = fold;
        // 오른쪽은 처음엔 약간 늦게 따라오다 보정되며 완전 동기
        lagged += (fold - lagged) * 0.35;
        p.over.wing = lagged;
        servo.set({ gain: 0.06, pitch: 0.8 + v * 0.4 });
      },
    });
    servo.stop();
    await d.tween(0.8, (k) => {
      pl.over.wing = pl.over.wing + (1 - pl.over.wing) * k;
      p.over.wing = p.over.wing + (1 - p.over.wing) * k;
    });
    d.caption('동기 오차 0.0°', '두 날개가 하나처럼 움직입니다');
    d.hap('success');
    await d.wait(1.0);
  },

  // 23. 추진기 — 장착 + 방향별 분사
  23: async (d, n) => {
    const w = d.world;
    const { home } = await d._insert(n, 'rcs', { el: 26 });
    const p = d.part('rcs');
    const jets = [...p.jets];
    const pick: typeof jets = [];
    for (const want of [V(1, 0, 0), V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0)]) {
      const j = jets.filter((x) => !pick.includes(x)).sort((a, b) => b.dir.dot(want) - a.dir.dot(want))[0];
      if (j) pick.push(j);
    }
    while (pick.length < 4 && jets[pick.length]) pick.push(jets[pick.length]);
    const pts = () => pick.map((j) => j.node.getWorldPosition(new THREE.Vector3()));
    d.cam(home, 3.6, 24, 20, 1.0);
    const ship = w.ship!;
    await d.step(n, 1, {
      points: pts,
      onItem: (i) => {
        const j = pick[i];
        if (!j) return;
        const at = j.node.getWorldPosition(new THREE.Vector3());
        d.sfx('puff', { pitch: 0.9 + i * 0.08 });
        w.fx.puffs.jet(at, j.dir, 14, 2.2, j.size);
        // 반작용: 우주선이 반대쪽으로 미세하게 기울었다 복원
        const ax = new THREE.Vector3().crossVectors(UP, j.dir).normalize();
        void d.tween(0.9, (k) => ship.group.quaternion.setFromAxisAngle(ax.lengthSq() ? ax : V(1, 0, 0), -0.012 * Math.sin(k * Math.PI)));
      },
    });
    ship.group.quaternion.identity();
    d.caption('자세 제어 반응', '4방향 응답 정상');
    d.hap('success');
    await d.wait(0.8);
  },

  // 24. 착륙장치 — 끼우기 + 유압 라인 + 수납/전개 사이클
  24: async (d, n) => {
    const w = d.world;
    const p = d.part('landing_gear');
    p.over.gear = 1;
    const gAz = d.clearAz([30, -30, 45, -45, 15, -15, 60]);
    const { home } = await d._insert(n, 'landing_gear', { el: 4, az: gAz });
    const b = d.box('landing_gear');
    const line = [V(b.max.x + 0.4, b.max.y + 0.2, 0.6), V(Math.max(0.3, b.max.x * 0.6), b.max.y - 0.05, 0.3)];
    d.cam(V(0, b.max.y * 0.6, 0), 3.4, gAz, 6, 1.0);
    await d.step(n, 1, { points: () => line, onItem: () => d.sfx('hydraulic_release', { gain: 0.5 }) });
    const hyd = d.loop('hydraulic_hold');
    let cyc = 0;
    await d.step(n, 2, {
      onProgress: (k) => {
        const g = k < 0.5 ? 1 - k * 2 : (k - 0.5) * 2;
        p.over.gear = g;
        hyd.set({ gain: 0.08, pitch: 0.7 + Math.abs(k - 0.5) });
        if (k > 0.5 && cyc === 0) {
          cyc = 1;
          d.sfx('clunk_light');
          d.hap('lock');
        }
      },
    });
    hyd.stop();
    p.over.gear = 1;
    d.sfx('thunk');
    d.shake(0.4);
    // 발판이 바닥에 닿으며 우주선이 살짝 들림
    const ship = w.ship!;
    await d.tween(0.8, (k) => (ship.group.position.y = 0.02 * Math.sin(k * Math.PI * 0.5)));
    await d.tween(0.6, (k) => (ship.group.position.y = 0.02 * (1 - k)));
    ship.group.position.y = 0;
    d.caption('수납/전개 사이클 완료', '유압 압력 정상');
    d.hap('success');
    void home;
    await d.wait(0.6);
  },

  // 25. 안테나 — 끼우기 + 신호 튜닝 → 송수신
  25: async (d, n) => {
    const w = d.world;
    const p = d.part('antenna');
    p.over.mast = 0;
    p.over.spin = 0;
    const { home } = await d._insert(n, 'antenna', { az: 150, el: 20 });
    d.sfx('deploy');
    await d.tween(1.0, (k) => (p.over.mast = smooth(k)));
    d.cam(home, 2.2, 160, 16, 1.0);
    const spins = [...p.pivots.values()].filter((v) => v.kind === 'spin');
    await d.step(n, 1, {
      peak: 0.64,
      onProgress: (k) => {
        for (const s of spins) s.node.userData.spinA = k * Math.PI * 1.7;
      },
    });
    const at = home.clone().add(V(0, 0.3, 0));
    for (let i = 0; i < 3; i++) {
      w.fx.rings.emit(at, V(0.2, 1, -0.6).normalize());
      await d.wait(0.35);
    }
    await d.wait(0.6);
    d.sfx('ping_signal', { pitch: 0.8 });
    w.fx.rings.emit(at.clone().add(V(0, 1.6, -1.2)), V(-0.2, -1, 0.6).normalize());
    d.caption('송수신 확인', '왕복 신호 수신 · 지연 0.8초');
    delete p.over.spin;
    d.hap('success');
    await d.wait(1.0);
  },

  // 26. 조명 — 장착 + 항법등·점멸등·탐조등
  26: async (d, n) => {
    const w = d.world;
    w.mats.setLightsOn(0);
    const { home } = await d._insert(n, 'lights', { el: 20 });
    const L = w.hangar.lights;
    const base = { key: L.key.intensity, hemi: L.hemi.intensity, rim: L.rim.intensity };
    await d.tween(1.0, (k) => {
      L.key.intensity = base.key * (1 - k * 0.8);
      L.hemi.intensity = base.hemi * (1 - k * 0.7);
      L.rim.intensity = base.rim * (1 - k * 0.6);
    });
    w.overview(1.2);
    const red = w.mats.get('nav_red') as THREE.MeshStandardMaterial;
    const green = w.mats.get('nav_green') as THREE.MeshStandardMaterial;
    const main = w.mats.get('glow_light') as THREE.MeshStandardMaterial;
    let strobe = false;
    const spots: THREE.SpotLight[] = [];
    const offStrobe = w.stage.onFrame((_dt, t) => {
      if (strobe) main.emissiveIntensity = (t * 1.6) % 1 < 0.08 ? 3.4 : 0.6;
    });
    try {
      await d.step(n, 1, {
        onItem: (i) => {
          if (i === 0) {
            red.emissiveIntensity = 3;
            green.emissiveIntensity = 3;
            d.sfx('hum_on', { gain: 0.4 });
          } else if (i === 1) {
            strobe = true;
          } else {
            const p = d.part('lights');
            for (const lamp of p.lamps.filter((l) => l.userData.spot).slice(0, w.stage.tier === 'low' ? 1 : 3)) {
              const s = new THREE.SpotLight('#ffe8c8', 30, 9, Math.PI / 9, 0.5, 2);
              lamp.getWorldPosition(s.position);
              s.target.position.copy(s.position).add(V(0, -1.2, 2.2));
              w.stage.scene.add(s, s.target);
              spots.push(s);
            }
          }
        },
      });
      d.caption('조명 점검', '항법등 · 점멸등 · 탐조등 정상');
      await d.wait(2.0);
      strobe = false;
      w.mats.setLightsOn(1);
      await d.tween(1.0, (k) => {
        L.key.intensity = base.key * (0.2 + 0.8 * k);
        L.hemi.intensity = base.hemi * (0.3 + 0.7 * k);
        L.rim.intensity = base.rim * (0.4 + 0.6 * k);
        for (const s of spots) s.intensity = 30 * (1 - k);
      });
    } finally {
      offStrobe();
      for (const s of spots) {
        s.removeFromParent();
        s.target.removeFromParent();
        s.dispose();
      }
      L.key.intensity = base.key;
      L.hemi.intensity = base.hemi;
      L.rim.intensity = base.rim;
    }
    void home;
    d.hap('success');
  },

  // 27. 태양광 — 장착 + 끌어 펼치기 + 충전
  27: async (d, n) => {
    const w = d.world;
    const p = d.part('solar');
    p.over.solar = 0;
    const { home } = await d._insert(n, 'solar', { az: 140, el: 18 });
    d.cam(home, 3.2, 120, 16, 1.0);
    let stageI = 0;
    await d.step(n, 1, {
      onProgress: (k) => {
        p.over.solar = k;
        const s = Math.floor(k * 3);
        if (s > stageI) {
          stageI = s;
          d.sfx('deploy', { gain: 0.6, pitch: 1 + s * 0.1 });
        }
      },
    });
    p.over.solar = 1;
    const sun = new THREE.SpotLight('#fff1d6', 0, 12, Math.PI / 7, 0.4, 1.5);
    sun.position.set(home.x * 2, 7, home.z * 2 - 1);
    sun.target.position.copy(home);
    w.stage.scene.add(sun, sun.target);
    const ch = d.loop('charge');
    try {
      await d.tween(2.2, (k) => {
        sun.intensity = 80 * Math.min(1, k * 2);
        ch.set({ gain: 0.05, pitch: 0.6 + k, tone: 0.8 + k });
        w.drawMonitors({ title: '태양광 충전', big: `${Math.round(k * 100)}%`, sub: '셀 효율 31%', bar: k });
      });
      ch.stop();
      d.sfx('beep_ok');
      d.caption('충전 완료', '조명·계기판이 태양광 전력으로 전환됩니다');
      await d.wait(1.2);
      await d.tween(0.8, (k) => (sun.intensity = 80 * (1 - k)));
    } finally {
      sun.removeFromParent();
      sun.target.removeFromParent();
      sun.dispose();
    }
    d.hap('success');
  },

  // 28. 이름과 엠블럼 — 붙이기 + 이름 각인
  28: async (d, n) => {
    const w = d.world;
    const ship = w.ship!;
    ship.engraveK = 0;
    ship.redrawDecals();
    const { home } = await d._insert(n, 'emblem', { az: 0, el: 6 });
    const p = d.part('emblem');
    const dec = p.decals.find((x) => x.kind === 'name') ?? p.decals[0];
    const pts: THREE.Vector3[] = [];
    if (dec?.mesh) {
      dec.mesh.updateMatrixWorld(true);
      for (let i = 0; i <= 20; i++) {
        const u = i / 20;
        pts.push(dec.mesh.localToWorld(V((u - 0.5) * dec.w * 0.86, Math.sin(u * Math.PI * 6) * dec.h * 0.12, 0.004)));
      }
    } else {
      for (let i = 0; i <= 10; i++) pts.push(home.clone().add(V((i / 10 - 0.5) * 0.4, 0, 0.05)));
    }
    d.cam(pts[10] ?? home, 1.2, 0, 4, 1.0);
    await d.step(n, 1, {
      points: () => pts,
      onProgress: (k, info) => {
        ship.engraveK = k;
        ship.redrawDecals();
        if (info?.point && Math.random() < 0.6) w.fx.sparks.burst(info.point, 1, 0.35, V(0, 0, 1));
      },
    });
    ship.engraveK = 1;
    ship.redrawDecals();
    d.caption(ship.custom?.shipName ?? '온기호', '이름이 새겨졌어요');
    d.sfx('complete');
    await d.tween(1.6, (k) => w.fx.sweep.run(home, 0.6, k));
    w.fx.sweep.light.visible = false;
    w.overview(1.6);
    await d.wait(1.4);
  },

  // 29. 최종 점검 — 항목마다 실제 장치가 작동
  29: async (d, n) => {
    const w = d.world;
    const ship = w.ship!;
    w.overview(1.2);
    const tests: Promise<void>[] = [];
    let chain = Promise.resolve();
    const run = (i: number) => {
      chain = chain.then(async () => {
        const h = ship.meta.height;
        switch (i) {
          case 0: {
            d.cam(V(0, 0.5, 0), h * 1.2, 150, 6, 0.8);
            const eng = d.loop('engine');
            await d.tween(1.2, (k) => {
              ship.throttle = Math.sin(k * Math.PI) * 0.7;
              ship.spin.on = true;
              eng.set({ gain: ship.throttle * 0.3 });
              w.shake(ship.throttle * 0.2);
            });
            ship.throttle = 0;
            eng.stop();
            break;
          }
          case 1:
            d.cam(V(0, h * 0.3, 0), h * 1.3, 0, 10, 0.8);
            d.sfx('servo_long');
            await d.tween(1.2, (k) => (ship.fold.wings = 1 - Math.sin(k * Math.PI) * 0.8));
            break;
          case 2:
            d.sfx('hydraulic');
            await d.tween(1.2, (k) => (ship.fold.gear = 1 - Math.sin(k * Math.PI) * 0.9));
            break;
          case 3: {
            const at = ship.partCenter('antenna');
            d.cam(at, 2.6, 160, 14, 0.8);
            d.sfx('ping_signal');
            w.fx.rings.emit(at, UP);
            await d.wait(0.9);
            break;
          }
          case 4:
            w.overview(0.8);
            for (let k = 0; k < 3; k++) {
              w.mats.setLightsOn(0.1);
              await d.wait(0.18);
              w.mats.setLightsOn(1);
              d.sfx('relay');
              await d.wait(0.18);
            }
            break;
          case 5:
            d.sfx('deploy');
            await d.tween(1.2, (k) => (ship.fold.solar = 1 - Math.sin(k * Math.PI) * 0.9));
            break;
        }
      });
      tests.push(chain);
    };
    await d.step(n, 0, { onItem: run });
    await chain;
    await Promise.all(tests);
    d.caption('통합 점검 완료', '모든 시스템 정상');
    d.sfx('power_up');
    w.overview(1.2);
    for (const p of ship.parts.values()) if (ship.isInstalled(p.key)) ship.heat(p.key, '#ffd9b0', 0.0001);
    await d.tween(1.6, (k) => {
      for (const p of ship.parts.values()) if (ship.isInstalled(p.key)) ship.heat(p.key, '#ffd9b0', Math.sin(k * Math.PI) * 0.35);
    });
    for (const p of ship.parts.values()) ship.heat(p.key, 0, 0);
    d.sfx('complete');
    d.hap('success');
    await d.wait(1.0);
  },

  // 30. 발사 승인 — 열쇠 → 격납고 문 개방 → 통로 조명
  30: async (d, n) => {
    const w = d.world;
    const hg = w.hangar;
    d.cam(V(0, 2.0, 0), 7, 200, 10, 1.4);
    const red = w.mats.get('nav_red') as THREE.MeshStandardMaterial;
    let warn = false;
    const offWarn = w.stage.onFrame((_dt, t) => {
      if (warn) red.emissiveIntensity = 0.6 + 2.6 * (0.5 + 0.5 * Math.sin(t * 9));
    });
    try {
      await d.step(n, 0, { onDetent: () => d.sfx('click_fine') });
      warn = true;
      d.sfx('latch');
      await d.wait(0.6);
      d.caption('격납고 개방', '발사대로 이어진 통로가 열립니다');
      const hyd = d.loop('hydraulic_hold');
      d.sfx('servo_long');
      await d.tween(4.0, (k) => {
        hg.doorK = k;
        hyd.set({ gain: 0.1 * Math.sin(k * Math.PI) + 0.02, pitch: 0.6 + k * 0.3 });
        w.shake(0.05);
      }, smooth);
      hyd.stop();
      d.sfx('thunk');
      d.shake(0.5);
      w.mats.setLightsOn(1);
      d.cam(V(0, 2.4, -12), 9, 180, 6, 2.6, 40);
      await d.wait(2.6);
      warn = false;
      red.emissiveIntensity = 3;
      w.overview(2.0);
      d.caption('발사 준비 완료', '두 사람의 준비 버튼을 기다립니다');
      d.sfx('complete');
      d.hap('success');
      await d.wait(1.6);
    } finally {
      offWarn();
    }
  },
};

/** 테스트용: 스크립트가 30개 모두 정의되었는지 */
export const SCRIPTED_STAGES = Object.keys(SCRIPTS).map(Number);
export { STAGES };
