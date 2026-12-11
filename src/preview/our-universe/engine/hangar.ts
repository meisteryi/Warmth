/**
 * 격납고 런타임 — 작업대 상승, 조립 지그 높이, 로봇팔 해석적 IK, 배송 상자 복제, 문, 진행도별 소품, 모니터 화면, 조명
 */
import * as THREE from 'three';
import { bl2three, loadGLB, MODEL_BASE } from './assets';
import type { MatLib } from './materials';
import type { QualityTier } from './core';
import { createDust } from './effects';

const UP = new THREE.Vector3(0, 1, 0);

/** 산업용 로봇팔: base(yaw) → shoulder → elbow → wrist(pitch) → tool(roll) → fingers */
export class RobotArm {
  base!: THREE.Object3D;
  joints: Record<string, { node: THREE.Object3D; axis: THREE.Vector3; rest: THREE.Quaternion }> = {};
  tcp!: THREE.Object3D;
  /** 현재 각도(rad) */
  ang = { yaw: 0, sh: 0, el: 0, wr: 0, roll: 0, grip: 0 };
  private target = { yaw: 0, sh: 0, el: 0, wr: 0, roll: 0, grip: 0 };
  private restFwd = new THREE.Vector3();
  private origin = new THREE.Vector3();
  readonly L1 = 1.25;
  readonly L2 = 1.1;
  readonly LW = 0.36;
  readonly SH = 0.62;
  /** 관절 속도(rad/s) — 묵직한 산업용 느낌 */
  speed = 2.2;
  moving = false;

  constructor(readonly root: THREE.Object3D) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const j = o.name.split('__')[1];
      if (!j) return;
      if (j === 'tcp') this.tcp = o;
      else if (o.userData.axis) this.joints[j] = { node: o, axis: bl2three(o.userData.axis).normalize(), rest: o.quaternion.clone() };
    });
    this.base = this.joints.base.node;
    this.base.getWorldPosition(this.origin);
    this.origin.y -= 0.12;
    // 휴지 자세의 전완 방향 = 팔이 바라보는 수평 방향 (pitch 축 × 위)
    this.restFwd.crossVectors(this.joints.shoulder.axis, UP).normalize();
    const tcpW = this.tcp.getWorldPosition(new THREE.Vector3());
    const d = tcpW.sub(this.origin).setY(0);
    if (d.dot(this.restFwd) < 0) this.restFwd.negate();
  }

  /** 월드 목표점에 TCP 를 보낸다. pitch = 공구 방향(수평 아래로 rad; π/2 = 수직 하향) */
  reach(world: THREE.Vector3, pitch = Math.PI / 2, roll = 0) {
    const rel = world.clone().sub(this.origin);
    const horiz = rel.clone().setY(0);
    let yaw = 0;
    if (horiz.lengthSq() > 1e-6) {
      horiz.normalize();
      yaw = Math.atan2(new THREE.Vector3().crossVectors(this.restFwd, horiz).dot(UP), this.restFwd.dot(horiz));
    }
    const x = Math.hypot(rel.x, rel.z);
    const z = rel.y - this.SH;
    // 손목 위치 (공구 방향만큼 되돌림)
    let wx = x - this.LW * Math.cos(pitch);
    let wz = z + this.LW * Math.sin(pitch);
    let d = Math.hypot(wx, wz);
    const dmax = this.L1 + this.L2 - 0.02;
    const dmin = Math.abs(this.L1 - this.L2) + 0.05;
    if (d > dmax) {
      wx *= dmax / d;
      wz *= dmax / d;
      d = dmax;
    } else if (d < dmin) {
      wx *= dmin / Math.max(d, 1e-4);
      wz *= dmin / Math.max(d, 1e-4);
      d = dmin;
    }
    const a = Math.atan2(wz, wx);
    const b = Math.acos(THREE.MathUtils.clamp((this.L1 * this.L1 + d * d - this.L2 * this.L2) / (2 * this.L1 * d), -1, 1));
    const c = Math.acos(THREE.MathUtils.clamp((this.L1 * this.L1 + this.L2 * this.L2 - d * d) / (2 * this.L1 * this.L2), -1, 1));
    const u1 = a + b; // 상완 각 (수평 기준, 팔꿈치 위)
    const u2 = u1 - (Math.PI - c); // 전완 각
    const sh = Math.PI / 2 - u1;
    const el = -u2 - sh;
    const wr = pitch - sh - el;
    // yaw 는 ±π 경계에서 atan2 가 반대편으로 튄다 → 현재 각도에서 가장 가까운 등가각 선택 (팔이 한 바퀴 휘두르지 않게)
    const cur = this.target.yaw;
    const yawN = yaw + Math.round((cur - yaw) / (Math.PI * 2)) * Math.PI * 2;
    Object.assign(this.target, { yaw: yawN, sh, el, wr, roll });
  }

  rest() {
    Object.assign(this.target, { yaw: 0, sh: 0, el: 0, wr: 0, roll: 0 });
  }

  /**
   * 대기 자세: 상완은 뒤로 젖히고 전완은 아래로 접어 팔 전체를 받침대 위에 웅크린다 (최고점 ≈ 팔꿈치 1.8m).
   * 휴지 자세(전완이 1.9m 높이에서 우주선 쪽으로 수평)는 시험·점검 장면에서 카메라 앞을 가렸다 (OQ-02).
   */
  park() {
    Object.assign(this.target, { yaw: 0, sh: -0.35, el: 1.57, wr: 0.35, roll: 0 });
  }

  setGrip(k: number) {
    this.target.grip = k;
  }

  setRoll(r: number) {
    this.target.roll = r;
  }

  /** 즉시 목표 자세로 (건너뛰기) */
  snap() {
    Object.assign(this.ang, this.target);
    this.apply();
  }

  /**
   * 잡고 따라가기 모드: 목표에 한 번 도달한 뒤에는 관절을 목표에 '강체로' 붙인다.
   * (지수 추종만 쓰면 부품이 움직이는 동안 집게가 부품 뒤로 처져 미끄러지듯 보였다)
   */
  private latched = false;
  track(on: boolean) {
    this.tracking = on;
    if (!on) this.latched = false;
  }
  private tracking = false;

  update(dt: number) {
    let mv = false;
    let maxErr = 0;
    for (const k of Object.keys(this.ang) as (keyof RobotArm['ang'])[]) {
      const d = this.target[k] - this.ang[k];
      if (k !== 'grip') maxErr = Math.max(maxErr, Math.abs(d));
      if (this.latched && k !== 'grip') {
        this.ang[k] = this.target[k];
        continue;
      }
      const lim = (k === 'roll' ? 8 : k === 'grip' ? 4 : this.speed) * dt;
      // 가감속: 남은 거리에 비례(스무스 정지, 프레임 시간 독립) + 최대 속도 제한
      const step = THREE.MathUtils.clamp(d * (1 - Math.exp(-dt * 7)), -lim, lim);
      if (Math.abs(d) > 1e-4) mv = true;
      this.ang[k] += step;
    }
    if (this.tracking && !this.latched && maxErr < 0.02) this.latched = true;
    this.moving = mv || this.latched;
    this.apply();
  }

  private apply() {
    const q = new THREE.Quaternion();
    const set = (j: string, a: number) => {
      const jj = this.joints[j];
      if (!jj) return;
      q.setFromAxisAngle(jj.axis, a);
      jj.node.quaternion.copy(jj.rest).multiply(q);
    };
    set('base', this.ang.yaw);
    set('shoulder', this.ang.sh);
    set('elbow', this.ang.el);
    set('wrist', this.ang.wr);
    set('tool', this.ang.roll);
    set('finger_a', -0.35 * (1 - this.ang.grip));
    set('finger_b', 0.35 * (1 - this.ang.grip));
  }

  tcpWorld(out = new THREE.Vector3()) {
    return this.tcp.getWorldPosition(out);
  }
}

export interface Crate {
  root: THREE.Object3D;
  lid: { node: THREE.Object3D; axis: THREE.Vector3; rest: THREE.Quaternion; open: number };
  latches: { node: THREE.Object3D; axis: THREE.Vector3; rest: THREE.Quaternion; open: number }[];
  slot: THREE.Object3D;
  setOpen(lid: number, latches: number): void;
}

export class Hangar {
  readonly group = new THREE.Group();
  platform!: THREE.Object3D;
  private platformRise = 0.32;
  posts: THREE.Object3D[] = [];
  arms: Record<'L' | 'R', RobotArm> = {} as Record<'L' | 'R', RobotArm>;
  doors: { node: THREE.Object3D; home: THREE.Vector3; slide: THREE.Vector3 }[] = [];
  life: THREE.Object3D[] = [];
  launchpad?: THREE.Object3D;
  towerArm?: { node: THREE.Object3D; rest: THREE.Quaternion; open: number };
  emitters: THREE.Object3D[] = [];
  monitors: { node: THREE.Object3D; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; mesh: THREE.Mesh }[] = [];
  warnLamps: THREE.Object3D[] = [];
  private crateTemplate?: THREE.Object3D;
  lights: { hemi: THREE.HemisphereLight; key: THREE.DirectionalLight; fill: THREE.PointLight; rim: THREE.SpotLight; work: THREE.SpotLight };
  private contact: THREE.Mesh;
  private dust?: THREE.Points;
  /** 0..1 */
  platformK = 1;
  doorK = 0;
  private lifeLevel = 0;
  monitorText: string[] = ['', '', ''];

  constructor(public mats: MatLib, private tier: QualityTier) {
    this.group.name = 'hangar';
    const hemi = new THREE.HemisphereLight('#ffe6cc', '#1a1714', 0.55);
    const key = new THREE.DirectionalLight('#ffe2c2', 2.0);
    key.position.set(-3.5, 9, 4.5);
    key.target.position.set(0, 1.8, 0);
    if (tier === 'high') {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.left = -3.5;
      key.shadow.camera.right = 3.5;
      key.shadow.camera.top = 6;
      key.shadow.camera.bottom = -1;
      key.shadow.camera.near = 2;
      key.shadow.camera.far = 20;
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.02;
    }
    const fill = new THREE.PointLight('#bcd2ff', 6, 14, 2);
    fill.position.set(4.5, 3, 3);
    const rim = new THREE.SpotLight('#ffcf9c', 40, 18, Math.PI / 6, 0.6, 2);
    rim.position.set(1.5, 7, -5.5);
    rim.target.position.set(0, 2, 0);
    // 조립 지점 작업등 (연출 중 이동)
    const work = new THREE.SpotLight('#fff3e2', 0, 8, Math.PI / 12, 0.5, 2);
    work.position.set(0, 6, 3);
    this.lights = { hemi, key, fill, rim, work };
    this.group.add(hemi, key, key.target, fill, rim, rim.target, work, work.target);
    // 접촉 그림자 (모든 등급, 저비용): 방사형 그라데이션
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.75)');
    gr.addColorStop(0.5, 'rgba(0,0,0,0.35)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    this.contact = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 3.2),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
    );
    this.contact.rotation.x = -Math.PI / 2;
    this.contact.position.y = 0.02;
    this.contact.renderOrder = 1;
  }

  async load(quality: 'hi' | 'mobile', timing: Record<string, number>) {
    const gltf = await loadGLB(`${MODEL_BASE}/hangar-${quality}.glb`, timing);
    const root = gltf.scene.clone(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const name = (m.material as THREE.Material).name;
        m.material = this.mats.get(name);
        m.userData.matName = name;
        m.receiveShadow = this.tier === 'high' && (name === 'floor' || name === 'beam');
        m.castShadow = false;
      }
    });
    for (const o of [...root.children]) {
      const n = o.name;
      if (n === 'platform') {
        this.platform = o;
        this.platformRise = o.userData.rise ?? 0.32;
      } else if (n === 'arm_L' || n === 'arm_R') {
        this.arms[n.slice(4) as 'L' | 'R'] = new RobotArm(o);
        o.traverse((m) => {
          if ((m as THREE.Mesh).isMesh) m.castShadow = this.tier === 'high';
        });
      } else if (n === 'door_L' || n === 'door_R') {
        this.doors.push({ node: o, home: o.position.clone(), slide: bl2three(o.userData.slide) });
      } else if (/^life_\d$/.test(n)) {
        this.life[(o.userData.life ?? 1) - 1] = o;
      } else if (n === 'crate') {
        this.crateTemplate = o;
        o.removeFromParent();
        continue;
      } else if (n === 'launchpad') {
        this.launchpad = o;
      }
    }
    root.traverse((o) => {
      // 피벗만 (자식 메시까지 담으면 높이 스케일이 두 번 곱해져 기둥이 3cm 짧아지고 프레임이 떠 보였다)
      if (/^platform__cradle_post_\d+$/.test(o.name)) this.posts.push(o);
      if (o.name.startsWith('holo_emitter_')) this.emitters.push(o);
      if (o.name.startsWith('warn_lamp_')) this.warnLamps.push(o);
      if (o.name === 'launchpad__tower_arm') this.towerArm = { node: o, rest: o.quaternion.clone(), open: ((o.userData.open ?? -80) * Math.PI) / 180 };
      if (/^monitor_\d$/.test(o.name)) this.buildMonitor(o);
    });
    if (this.platform) this.platform.add(this.contact);
    this.group.add(root);
    if (this.tier !== 'low') {
      this.dust = createDust(this.tier === 'high' ? 380 : 180, 5, 6);
      this.group.add(this.dust);
    }
    this.applyLife();
  }

  private buildMonitor(o: THREE.Object3D) {
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 200;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(o.userData.w ?? 1.44, o.userData.h ?? 0.8),
      new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }),
    );
    const n = bl2three(o.userData.normal).normalize();
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), n.clone().negate(), UP));
    o.add(mesh);
    this.monitors.push({ node: o, canvas, tex, mesh });
  }

  /** 모니터 화면 갱신 — [진행 요약, 다음 부품, 상태] */
  drawMonitors(lines: { title: string; big: string; sub: string; bar?: number }[]) {
    this.monitors.forEach((m, i) => {
      const L = lines[i % lines.length];
      const g = m.canvas.getContext('2d') as CanvasRenderingContext2D;
      const W = m.canvas.width;
      const H = m.canvas.height;
      const bg = g.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#0d1418');
      bg.addColorStop(1, '#071013');
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(127,211,224,0.15)';
      for (let x = 0; x < W; x += 24) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, H);
        g.stroke();
      }
      g.fillStyle = '#e8c9a0';
      g.font = '600 18px "Pretendard", system-ui, sans-serif';
      g.fillText(L.title, 18, 34);
      g.fillStyle = '#f4efe6';
      g.font = '700 46px "Pretendard", system-ui, sans-serif';
      g.fillText(L.big, 18, 98);
      g.fillStyle = '#8fc3cc';
      g.font = '500 17px "Pretendard", system-ui, sans-serif';
      g.fillText(L.sub, 18, 134);
      if (L.bar !== undefined) {
        g.fillStyle = 'rgba(255,255,255,0.08)';
        g.fillRect(18, 160, W - 36, 10);
        g.fillStyle = '#e8b27e';
        g.fillRect(18, 160, (W - 36) * L.bar, 10);
      }
      m.tex.needsUpdate = true;
    });
  }

  newCrate(): Crate | null {
    if (!this.crateTemplate) return null;
    const root = this.crateTemplate.clone(true);
    let lidNode: THREE.Object3D | undefined;
    let slot: THREE.Object3D | undefined;
    const latches: Crate['latches'] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = this.tier === 'high';
      if (o.name === 'crate__lid') lidNode = o;
      else if (o.name.startsWith('crate__latch_'))
        latches.push({ node: o, axis: bl2three(o.userData.axis).normalize(), rest: o.quaternion.clone(), open: ((o.userData.open ?? 70) * Math.PI) / 180 });
      else if (o.name === 'crate__slot') slot = o;
    });
    if (!lidNode || !slot) return null;
    const lid = { node: lidNode, axis: bl2three(lidNode.userData.axis).normalize(), rest: lidNode.quaternion.clone(), open: ((lidNode.userData.open ?? -110) * Math.PI) / 180 };
    const q = new THREE.Quaternion();
    return {
      root,
      lid,
      latches,
      slot,
      setOpen(lk: number, latchK: number) {
        lid.node.quaternion.copy(lid.rest).multiply(q.setFromAxisAngle(lid.axis, lid.open * lk));
        for (const l of latches) l.node.quaternion.copy(l.rest).multiply(q.setFromAxisAngle(l.axis, l.open * latchK));
      },
    };
  }

  /** 디자인별 지그 높이 */
  setCradle(height: number) {
    for (const p of this.posts) p.scale.set(1, height / 0.9, 1);
  }

  /** 진행도(조립 완료 단계)에 따른 격납고 생기 */
  setProgress(assembledUpTo: number) {
    const lvl = assembledUpTo >= 29 ? 4 : assembledUpTo >= 20 ? 3 : assembledUpTo >= 10 ? 2 : assembledUpTo >= 2 ? 1 : 0;
    this.lifeLevel = lvl;
    this.applyLife();
    // 1단계(설계도)까지는 작업대가 바닥 피트에 내려가 있다
    this.platformK = assembledUpTo >= 2 ? 1 : 0;
    this.applyPlatform();
    // 진행할수록 조명이 밝아진다 (처음엔 비상등 정도)
    const k = Math.min(1, 0.45 + assembledUpTo / 40);
    this.lights.key.intensity = 2.0 * k;
    this.lights.hemi.intensity = 0.55 * k;
    this.lights.rim.intensity = 40 * Math.min(1, 0.3 + assembledUpTo / 20);
  }

  applyPlatform() {
    if (this.platform) this.platform.position.y = -this.platformRise * (1 - this.platformK);
  }

  private applyLife() {
    this.life.forEach((g, i) => {
      if (g) g.visible = i < this.lifeLevel;
    });
  }

  update(dt: number, t: number) {
    for (const a of Object.values(this.arms)) a.update(dt);
    for (const d of this.doors) d.node.position.copy(d.home).addScaledVector(d.slide, this.doorK);
    this.dust?.userData.update?.(t);
  }

  get armsMoving() {
    return Object.values(this.arms).some((a) => a.moving);
  }

  dispose() {
    for (const m of this.monitors) {
      m.tex.dispose();
      m.mesh.geometry.dispose();
      (m.mesh.material as THREE.Material).dispose();
    }
    this.contact.geometry.dispose();
    const cm = this.contact.material as THREE.MeshBasicMaterial;
    cm.map?.dispose();
    cm.dispose();
    if (this.dust) {
      this.dust.geometry.dispose();
      (this.dust.material as THREE.Material).dispose();
    }
    this.lights.key.shadow.map?.dispose();
    this.group.removeFromParent();
  }
}
