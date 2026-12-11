/**
 * 우주선 런타임 모델
 * - 청크 GLB 를 지연 로딩해 부품(P{stage}_{key})을 인덱싱
 * - 진행도에 따라 부품 표시 / 미획득 부품은 표시·작동하지 않음
 * - 감상 모드: 외관 · 투시(xray) · 분해도(정확히 원위치 복귀) · 부품 검사(ghost) · 엔진/비행 장치 테스트
 * - 날개·착륙장치·안테나·태양광 pivot 접힘/전개, 터빈 회전, 엔진 불꽃, 데칼(이름·이니셜·화면)
 */
import * as THREE from 'three';
import type { ChunkKey, DesignId, PartKey } from '@/features/our-universe/stages';
import { STAGES } from '@/features/our-universe/stages';
import type { Customization } from '@/features/our-universe/customization';
import { EMBLEMS } from '@/features/our-universe/customization';
import { bl2three, loadGLB, MODEL_BASE, prefetchGLB } from './assets';
import type { MatLib } from './materials';
import { HULL_PART_KEYS } from './materials';
import { Flame } from './effects';
import type { QualityTier } from './core';

export interface PivotInfo {
  name: string;
  node: THREE.Object3D;
  axis: THREE.Vector3;
  kind: string;
  fold: number;
  rest: THREE.Quaternion;
  rpm: number;
  approach?: THREE.Vector3;
  dist?: number;
}

export interface DecalInfo {
  kind: string;
  node: THREE.Object3D;
  w: number;
  h: number;
  normal: THREE.Vector3;
  mesh?: THREE.Mesh;
  canvas?: HTMLCanvasElement;
  tex?: THREE.CanvasTexture;
}

export interface PartInfo {
  key: PartKey;
  stage: number;
  node: THREE.Object3D;
  homePos: THREE.Vector3;
  homeQuat: THREE.Quaternion;
  approach: THREE.Vector3;
  dist: number;
  pivots: Map<string, PivotInfo>;
  meshes: THREE.Mesh[];
  decals: DecalInfo[];
  flames: Flame[];
  jets: { node: THREE.Object3D; dir: THREE.Vector3; size: number }[];
  lamps: THREE.Object3D[];
  center: THREE.Vector3;
  radius: number;
  /** 부품별 pivot 상태 덮어쓰기 (kind → 0..1 전개 / spin 배율) — 조립 연출·개별 테스트용 */
  over: Record<string, number>;
  /** 가열·용접 등 부품 단독 발광용 복제 재질 */
  heatMats?: Map<THREE.Mesh, THREE.MeshStandardMaterial>;
}

export interface ShipMeta {
  height: number;
  radius: number;
  cockpit: THREE.Vector3;
  visor: THREE.Vector3;
  /** 격납고 받침대 높이(스커트 하단) */
  cradle: number;
}

/** blender/our-universe/design_*.py anchors() 와 동일 (Blender 좌표) */
const DESIGN_META: Record<DesignId, { height: number; radius: number; cockpit: number[]; visor: number[]; cradle: number }> = {
  A: { height: 5.08, radius: 0.95, cockpit: [0, 0.1, 3.4], visor: [0, -1.0, 3.45], cradle: 0.9 },
  B: { height: 4.26, radius: 1.03, cockpit: [0, 0.1, 3.33], visor: [0, -0.9, 3.28], cradle: 0.855 },
  C: { height: 4.37, radius: 1.08, cockpit: [0, 0.1, 3.3], visor: [0, -0.95, 3.3], cradle: 0.865 },
};

const CHUNK_OF: Record<string, ChunkKey> = {};
for (const s of STAGES) if (s.partKey && s.chunk) CHUNK_OF[s.partKey] = s.chunk;

export class ShipModel {
  readonly group = new THREE.Group();
  readonly parts = new Map<PartKey, PartInfo>();
  readonly loadedChunks = new Set<ChunkKey>();
  private loading = new Map<ChunkKey, Promise<void>>();
  readonly meta: ShipMeta;
  /** 0 = 접힘, 1 = 전개 */
  fold = { wings: 1, gear: 1, mast: 1, solar: 1 };
  spin = { on: false, k: 0 };
  throttle = 0;
  lightsK = 1;
  private explode = { t: 0, target: 0 };
  private xrayOn = false;
  private ghostKey: PartKey | null = null;
  private visibleUpTo = 0;
  custom: Customization | null = null;
  engraveK = 1;
  initialsK = 1;
  screenBoot = 1;
  /** 시스템별 부팅 정도 (항법·추진·생명유지·통신) — 18단계가 하나씩 켠다 */
  bootLevels = [1, 1, 1, 1];
  /** 화면 애니메이션 시간 */
  private screenT = 0;
  private screenAcc = 0;

  constructor(
    readonly design: DesignId,
    readonly quality: 'hi' | 'mobile',
    readonly mats: MatLib,
    readonly tier: QualityTier,
    private timing: Record<string, number>,
  ) {
    this.group.name = `ship_${design}`;
    const m = DESIGN_META[design];
    this.meta = { height: m.height, radius: m.radius, cockpit: bl2three(m.cockpit), visor: bl2three(m.visor), cradle: m.cradle };
  }

  url(chunk: ChunkKey) {
    return `${MODEL_BASE}/ship-${this.design}-${chunk}-${this.quality}.glb`;
  }

  prefetch(chunks: ChunkKey[]) {
    for (const c of chunks) if (!this.loadedChunks.has(c)) prefetchGLB(this.url(c));
  }

  async ensure(chunks: ChunkKey[]): Promise<void> {
    await Promise.all(chunks.map((c) => this.loadChunk(c)));
  }

  private loadChunk(chunk: ChunkKey): Promise<void> {
    if (this.loadedChunks.has(chunk)) return Promise.resolve();
    let p = this.loading.get(chunk);
    if (p) return p;
    p = loadGLB(this.url(chunk), this.timing).then((gltf) => {
      const root = gltf.scene.clone(true);
      const roots = root.children.filter((o) => /^P\d\d_/.test(o.name));
      for (const node of roots) this.indexPart(node);
      this.loadedChunks.add(chunk);
      this.applyVisibility();
      if (this.custom) this.applyCustom(this.custom);
    });
    // 실패한 약속을 남겨 두면 이후 모든 연출이 같은 실패를 되풀이한다 — 지워서 다음 요청이 다시 받게
    p.catch(() => this.loading.delete(chunk));
    this.loading.set(chunk, p);
    return p;
  }

  private indexPart(node: THREE.Object3D) {
    const u = node.userData;
    // 내보내기 스크립트에 따라 'P03_frame_lower' 처럼 접두사가 붙어 올 수 있다
    const key = String(u.part ?? '').replace(/^P\d+_/, '') as PartKey;
    if (!key) return;
    const info: PartInfo = {
      key,
      stage: u.stage,
      node,
      homePos: node.position.clone(),
      homeQuat: node.quaternion.clone(),
      approach: bl2three(u.approach).normalize(),
      dist: u.dist ?? 0.8,
      pivots: new Map(),
      meshes: [],
      decals: [],
      flames: [],
      jets: [],
      lamps: [],
      center: new THREE.Vector3(),
      radius: 0.5,
      over: {},
    };
    this.group.add(node);
    node.updateMatrixWorld(true);
    const flameAt: THREE.Object3D[] = [];
    node.traverse((o) => {
      const ud = o.userData;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        let name = (mesh.material as THREE.Material).name || 'steel_dark';
        // 연료 탱크 구체: 거울 크롬이면 환경 하이라이트가 점점이 박혀 '디스코볼'로 읽힌다 → 새틴 금속 (OQ-20)
        if (key === 'fuel_tank' && name === 'chrome') {
          mesh.geometry.computeBoundingSphere();
          if ((mesh.geometry.boundingSphere?.radius ?? 0) > 0.25) name = 'tank_shell';
        }
        const old = mesh.material as THREE.Material;
        mesh.material = this.mats.get(name);
        if (old !== mesh.material) old.dispose();
        mesh.userData.matName = name;
        mesh.castShadow = this.tier === 'high' && name !== 'glass' && !name.startsWith('glow');
        mesh.receiveShadow = this.tier === 'high';
        if (name === 'glass') mesh.renderOrder = 10;
        info.meshes.push(mesh);
      }
      if (o !== node && ud.axis && ud.kind) {
        info.pivots.set(o.name.split('__').pop() as string, {
          name: o.name,
          node: o,
          axis: bl2three(ud.axis).normalize(),
          kind: ud.kind,
          fold: ((ud.fold ?? 0) * Math.PI) / 180,
          rest: o.quaternion.clone(),
          rpm: ud.rpm ?? 0,
          approach: ud.approach ? bl2three(ud.approach).normalize() : undefined,
          dist: ud.dist,
        });
      }
      if (ud.decal) {
        info.decals.push({ kind: ud.decal, node: o, w: ud.w ?? 0.2, h: ud.h ?? 0.1, normal: bl2three(ud.normal).normalize() });
      }
      if (ud.flame) flameAt.push(o);
      if (ud.jet) info.jets.push({ node: o, dir: bl2three(ud.jet).normalize(), size: ud.size ?? 0.05 });
      if (ud.lamp || ud.spot) info.lamps.push(o);
    });
    // 경계 상자는 실제 부품 형상만 (불꽃은 아래에서 붙인다 — traverse 중에 붙이면 불꽃 메시가
    // meshes·경계 상자에 섞여 엔진 상자가 1m 넘게 아래로 늘어나고, 운반 상자도 그만큼 커졌다)
    const box = new THREE.Box3().setFromObject(node);
    box.getCenter(info.center);
    info.radius = box.getSize(new THREE.Vector3()).length() / 2;
    for (const o of flameAt) {
      const ud = o.userData;
      const f = new Flame(ud.radius ?? 0.3, ud.length ?? 1.2, ud.style ?? 'bell', this.mats);
      f.group.visible = false;
      f.group.userData.fx = true;
      o.add(f.group);
      info.flames.push(f);
    }
    this.parts.set(key, info);
    for (const d of info.decals) this.buildDecal(d);
  }

  // ─────────────── 진행도 표시 ───────────────
  setVisibleUpTo(n: number) {
    this.visibleUpTo = n;
    this.applyVisibility();
  }

  /** 조립 연출 중인 부품은 직접 제어 */
  private held = new Set<PartKey>();
  hold(key: PartKey, on: boolean) {
    if (on) this.held.add(key);
    else this.held.delete(key);
    this.applyVisibility();
  }

  private applyVisibility() {
    for (const p of this.parts.values()) {
      if (this.held.has(p.key)) {
        p.node.visible = true;
        continue;
      }
      p.node.visible = p.stage <= this.visibleUpTo;
    }
  }

  isInstalled(key: PartKey) {
    const p = this.parts.get(key);
    return !!p && p.stage <= this.visibleUpTo;
  }

  resetPart(key: PartKey) {
    const p = this.parts.get(key);
    if (!p) return;
    p.node.position.copy(p.homePos);
    p.node.quaternion.copy(p.homeQuat);
  }

  // ─────────────── 감상 모드 ───────────────
  setExplode(target: number) {
    this.explode.target = target;
  }

  get exploding() {
    return this.explode.t !== this.explode.target;
  }

  setXray(on: boolean) {
    this.xrayOn = on;
    this.refreshMaterials();
  }

  setGhost(key: PartKey | null) {
    this.ghostKey = key;
    this.refreshMaterials();
  }

  private refreshMaterials() {
    for (const p of this.parts.values()) {
      const isHull = HULL_PART_KEYS.includes(p.key);
      for (const m of p.meshes) {
        const base = this.mats.get(m.userData.matName);
        let mat: THREE.Material = base;
        if (this.ghostKey && p.key !== this.ghostKey) mat = this.mats.ghost;
        else if (this.xrayOn && isHull) mat = this.mats.xray;
        m.material = mat;
        m.castShadow = mat === base && this.tier === 'high' && m.userData.matName !== 'glass';
      }
      for (const d of p.decals) if (d.mesh) d.mesh.visible = !(this.xrayOn && isHull) && !(this.ghostKey && p.key !== this.ghostKey);
    }
  }

  // ─────────────── 프레임 갱신 ───────────────
  update(dt: number, t: number) {
    // 분해도: 각 부품이 '결합 방향'으로 단계 순서에 따라 엇갈려 펼쳐진다
    const e = this.explode;
    if (e.t !== e.target) {
      const sp = dt * 0.9;
      e.t = e.target > e.t ? Math.min(e.target, e.t + sp) : Math.max(e.target, e.t - sp);
    }
    for (const p of this.parts.values()) {
      if (this.held.has(p.key)) continue;
      if (e.t > 0) {
        const lag = (p.stage - 3) / 30;
        const k = THREE.MathUtils.smootherstep(Math.min(1, Math.max(0, (e.t - lag * 0.35) / 0.65)), 0, 1);
        const d = (p.dist * 0.9 + 0.35) * k;
        p.node.position.copy(p.homePos).addScaledVector(p.approach, d);
      } else if (!p.node.position.equals(p.homePos)) {
        p.node.position.copy(p.homePos);
      }
    }
    // 접힘/전개 pivot
    const q = new THREE.Quaternion();
    for (const p of this.parts.values()) {
      for (const pv of p.pivots.values()) {
        let ang = 0;
        const o = p.over;
        const fk = (kind: string, global: number) => (o[kind] !== undefined ? o[kind] : global);
        switch (pv.kind) {
          case 'wing':
            ang = pv.fold * (1 - fk('wing', this.fold.wings));
            break;
          case 'gear':
          case 'knee':
            ang = pv.fold * (1 - fk('gear', this.fold.gear));
            break;
          case 'mast':
            ang = pv.fold * (1 - fk('mast', this.fold.mast));
            break;
          case 'solar':
          case 'solar2':
          case 'solar3':
            ang = pv.fold * (1 - fk('solar', this.fold.solar));
            break;
          case 'belt':
            // 0 = 버클 풀림(위로 젖힘) · 1 = 채움
            ang = -1.1 * (1 - fk('belt', 1));
            break;
          case 'spin': {
            const auto = pv.name.includes('antenna') || pv.name.includes('nose') || pv.name.includes('turret') || pv.name.includes('dish');
            const base = auto ? (this.isInstalled(p.key) ? 1 : 0) : this.spin.k;
            const running = fk('spin', base);
            const rate = ((pv.rpm || 60) / 60) * Math.PI * 2 * running;
            pv.node.userData.spinA = ((pv.node.userData.spinA ?? 0) + rate * dt) % (Math.PI * 2);
            ang = pv.node.userData.spinA;
            break;
          }
          case 'gauge':
            ang = -0.6 + fk('gauge', this.spin.k) * 2.2 + Math.sin(t * 7) * 0.03 * this.spin.k;
            break;
          default:
            continue;
        }
        q.setFromAxisAngle(pv.axis, ang);
        pv.node.quaternion.copy(pv.rest).multiply(q);
      }
      const thr = p.over.throttle !== undefined ? p.over.throttle : this.throttle;
      for (const f of p.flames) {
        const on = thr > 0.01 && (this.isInstalled(p.key) || this.held.has(p.key));
        f.group.visible = on;
        if (on) f.update(dt, t, thr);
      }
    }
    // 계기판 화면: 켜져 있으면 초당 10번 다시 그린다 (심박·항로 점이 흐름)
    const dash = this.parts.get('dashboard');
    if (dash && dash.node.visible && this.screenBoot > 0) {
      this.screenT += dt;
      this.screenAcc += dt;
      if (this.screenAcc > 0.1) {
        this.screenAcc = 0;
        for (const d of dash.decals) if (d.kind.startsWith('screen')) this.drawDecal(d);
      }
    }
    // 부팅 표시등: 시스템이 켜지면 초록, 아니면 어두운 유리
    if (dash) {
      for (const pv of dash.pivots.values()) {
        if (pv.kind !== 'lamp') continue;
        const i = Number(pv.name.split('_').pop());
        const on = Math.min(this.screenBoot, this.bootLevels[i] ?? 1) > 0.34;
        if (pv.node.userData.lampOn === on) continue;
        pv.node.userData.lampOn = on;
        pv.node.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) m.material = this.mats.get(on ? 'nav_green' : 'glass');
        });
      }
    }
    // 스핀업/다운 관성
    const tgt = this.spin.on ? 1 : 0;
    this.spin.k += (tgt - this.spin.k) * Math.min(1, dt * 1.2);
    let maxThr = this.throttle;
    for (const p of this.parts.values()) if (p.over.throttle !== undefined) maxThr = Math.max(maxThr, p.over.throttle);
    this.mats.setEngineGlow(maxThr);
  }

  /** 부품 단독 발광 (용접 열·내열 가열·전원 점등). k=0 이면 공유 재질로 복귀 */
  heat(key: PartKey, color: THREE.ColorRepresentation, k: number, only?: (matName: string) => boolean) {
    const p = this.parts.get(key);
    if (!p) return;
    if (k <= 0.001) {
      if (p.heatMats) {
        for (const [m, hm] of p.heatMats) {
          m.material = this.mats.get(m.userData.matName);
          hm.dispose();
        }
        p.heatMats = undefined;
      }
      return;
    }
    if (!p.heatMats) {
      p.heatMats = new Map();
      for (const m of p.meshes) {
        const name = m.userData.matName as string;
        if (name === 'glass' || name.startsWith('glow') || (only && !only(name))) continue;
        const hm = (this.mats.get(name) as THREE.MeshStandardMaterial).clone();
        p.heatMats.set(m, hm);
        m.material = hm;
      }
    }
    for (const hm of p.heatMats.values()) {
      hm.emissive.set(color);
      hm.emissiveIntensity = k;
    }
  }

  /** 현재 위치 기준 부품 중심 (월드) */
  partCenter(key: PartKey, out = new THREE.Vector3()) {
    const p = this.parts.get(key);
    if (!p) return out.set(0, this.meta.height / 2, 0);
    return out.copy(p.center).add(p.node.position).sub(p.homePos);
  }

  /** 부품 안의 노드(이름 접미사) 월드 위치 */
  nodeWorld(key: PartKey, suffix: string, out = new THREE.Vector3()): THREE.Vector3 | null {
    const p = this.parts.get(key);
    if (!p) return null;
    let found: THREE.Object3D | null = null;
    p.node.traverse((o) => {
      if (!found && o.name.endsWith(suffix)) found = o;
    });
    if (!found) return null;
    return (found as THREE.Object3D).getWorldPosition(out);
  }

  pivotsOf(key: PartKey, kind: string): PivotInfo[] {
    const p = this.parts.get(key);
    return p ? [...p.pivots.values()].filter((v) => v.kind === kind) : [];
  }

  // ─────────────── 데칼 ───────────────
  private buildDecal(d: DecalInfo) {
    // 이름·엠블럼 데칼: 발사 시네마틱 근접 컷에서도 글자 계단이 보이지 않게 1024px (모바일 768) (OQ-21)
    const scale = d.kind.startsWith('screen') ? 280 : d.kind === 'note' ? 200 : this.tier === 'high' ? 1024 : 768;
    const c = document.createElement('canvas');
    c.width = Math.max(64, Math.round(scale * Math.min(2, d.w / Math.max(d.h, 0.01))));
    c.height = Math.max(32, Math.round(c.width * (d.h / d.w)));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false, metalness: d.kind.startsWith('screen') ? 0 : 0.85,
      roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2,
      emissive: d.kind.startsWith('screen') ? new THREE.Color('#ffffff') : new THREE.Color('#000000'),
      emissiveMap: d.kind.startsWith('screen') ? tex : null,
      emissiveIntensity: d.kind.startsWith('screen') ? 1.1 : 0,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), mat);
    mesh.renderOrder = 5;
    // 앵커의 월드 법선(three 좌표)에 맞춰 평면을 세운다. 앵커 노드 자신에는 회전이 없다.
    const up = new THREE.Vector3(0, 1, 0);
    const n = d.normal.lengthSq() > 0 ? d.normal : new THREE.Vector3(0, 0, 1);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), n.clone().negate(), up);
    mesh.quaternion.setFromRotationMatrix(m);
    d.node.add(mesh);
    d.mesh = mesh;
    d.canvas = c;
    d.tex = tex;
    this.drawDecal(d);
  }

  applyCustom(c: Customization) {
    this.custom = c;
    this.mats.apply(c);
    for (const p of this.parts.values()) for (const d of p.decals) this.drawDecal(d);
  }

  redrawDecals(kind?: string) {
    for (const p of this.parts.values()) for (const d of p.decals) if (!kind || d.kind.startsWith(kind)) this.drawDecal(d);
  }

  private drawDecal(d: DecalInfo) {
    const c = d.canvas;
    const cust = this.custom;
    if (!c || !d.tex) return;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    const W = c.width;
    const H = c.height;
    g.clearRect(0, 0, W, H);
    const engraved = (text: string, size: number, y: number, reveal: number) => {
      g.save();
      g.font = `600 ${size}px "Pretendard", "Apple SD Gothic Neo", system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const w = g.measureText(text).width;
      g.beginPath();
      g.rect(W / 2 - w / 2 - 4, 0, (w + 8) * reveal, H);
      g.clip();
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillText(text, W / 2 + 1.5, y + 1.5);
      g.fillStyle = 'rgba(30,28,26,0.92)';
      g.fillText(text, W / 2, y);
      g.restore();
      if (reveal > 0 && reveal < 1) {
        g.save();
        g.fillStyle = 'rgba(255,190,120,0.95)';
        g.shadowColor = '#ffb070';
        g.shadowBlur = 18;
        g.beginPath();
        g.arc(W / 2 - w / 2 + w * reveal, y, size * 0.12, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    };
    if (d.kind === 'name') {
      engraved(cust?.shipName ?? '온기호', H * 0.62, H / 2, this.engraveK);
    } else if (d.kind === 'initials') {
      const i = cust?.initials ?? ['J', 'H'];
      engraved(`${i[0]} · ${i[1]}`, H * 0.62, H / 2, this.engraveK);
    } else if (d.kind === 'initial') {
      const i = cust?.initials ?? ['J', 'H'];
      const seatIdx = d.node.name.includes('seat_2') ? 1 : 0;
      g.globalAlpha = this.initialsK;
      g.font = `700 ${H * 0.6}px "Pretendard", system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = 'rgba(245,226,196,0.95)';
      g.shadowColor = 'rgba(255,200,140,0.8)';
      g.shadowBlur = 12 * this.initialsK;
      g.fillText(i[seatIdx], W / 2, H / 2);
      g.globalAlpha = 1;
    } else if (d.kind === 'logo') {
      drawEmblem(g, W, H, cust?.emblem ?? 'star', this.engraveK);
    } else if (d.kind.startsWith('screen')) {
      const idx = Number(d.kind.split('_')[1] ?? 0);
      const lvl = this.bootLevels[Math.min(idx, this.bootLevels.length - 1)] ?? 1;
      drawScreen(g, W, H, idx, Math.min(this.screenBoot, lvl), this.screenT, (cust?.initials ?? ['J', 'H']) as [string, string]);
    } else if (d.kind === 'note') {
      drawNote(g, W, H, (cust?.initials ?? ['J', 'H']) as [string, string]);
    }
    d.tex.needsUpdate = true;
  }

  /** 월드 좌표 앵커 (카메라 연출용) */
  worldCenter(key: PartKey, out = new THREE.Vector3()) {
    const p = this.parts.get(key);
    if (!p) return out.set(0, this.meta.height / 2, 0);
    return out.copy(p.center).applyMatrix4(this.group.matrixWorld);
  }

  pick(raycaster: THREE.Raycaster): PartKey | null {
    const meshes: THREE.Object3D[] = [];
    for (const p of this.parts.values()) if (p.node.visible) meshes.push(...p.meshes);
    const hit = raycaster.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    let o: THREE.Object3D | null = hit.object;
    while (o && !/^P\d\d_/.test(o.name)) o = o.parent;
    return (o?.userData.part as PartKey) ?? null;
  }

  dispose() {
    for (const p of this.parts.values()) {
      for (const d of p.decals) {
        d.tex?.dispose();
        (d.mesh?.material as THREE.Material | undefined)?.dispose();
        d.mesh?.geometry.dispose();
      }
      for (const f of p.flames) f.dispose();
    }
    this.group.removeFromParent();
  }
}

function drawEmblem(g: CanvasRenderingContext2D, W: number, H: number, id: string, k: number) {
  const cx = W / 2;
  const cy = H / 2;
  const r = Math.min(W, H) * 0.42;
  g.save();
  g.globalAlpha = Math.max(0.0, k);
  g.strokeStyle = 'rgba(40,34,30,0.9)';
  g.fillStyle = 'rgba(40,34,30,0.9)';
  g.lineWidth = r * 0.07;
  g.shadowColor = 'rgba(255,255,255,0.45)';
  g.shadowOffsetX = 1.5;
  g.shadowOffsetY = 1.5;
  const star = (x: number, y: number, rr: number) => {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const q = i % 2 ? rr * 0.42 : rr;
      g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    g.closePath();
    g.fill();
  };
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.stroke();
  switch (id as (typeof EMBLEMS)[number]['id']) {
    case 'orbit':
      g.beginPath();
      g.ellipse(cx - r * 0.18, cy, r * 0.55, r * 0.3, 0.5, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.ellipse(cx + r * 0.18, cy, r * 0.55, r * 0.3, -0.5, 0, Math.PI * 2);
      g.stroke();
      break;
    case 'heart': {
      const s = r * 0.5;
      g.beginPath();
      g.moveTo(cx, cy + s * 0.9);
      g.bezierCurveTo(cx - s * 1.6, cy - s * 0.2, cx - s * 0.6, cy - s * 1.3, cx, cy - s * 0.4);
      g.bezierCurveTo(cx + s * 0.6, cy - s * 1.3, cx + s * 1.6, cy - s * 0.2, cx, cy + s * 0.9);
      g.fill();
      break;
    }
    case 'moon':
      g.beginPath();
      g.arc(cx - r * 0.1, cy, r * 0.5, 0, Math.PI * 2);
      g.fill();
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.arc(cx + r * 0.12, cy - r * 0.08, r * 0.45, 0, Math.PI * 2);
      g.fill();
      g.globalCompositeOperation = 'source-over';
      star(cx + r * 0.38, cy - r * 0.25, r * 0.18);
      break;
    case 'seal':
      g.beginPath();
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const q = r * (0.62 + (i % 2) * 0.06);
        g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q);
      }
      g.closePath();
      g.fill();
      g.globalCompositeOperation = 'destination-out';
      g.font = `700 ${r * 0.6}px serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('溫', cx, cy + r * 0.03);
      g.globalCompositeOperation = 'source-over';
      break;
    default:
      star(cx - r * 0.25, cy + r * 0.05, r * 0.36);
      star(cx + r * 0.3, cy - r * 0.18, r * 0.24);
  }
  g.restore();
}

/**
 * 계기판 화면 — 시스템별(항법·추진·생명유지·통신) 실제로 움직이는 화면.
 * boot: 0(꺼짐) → 0.35(부팅 로고·진행 막대) → 1(정상 화면). t: 시간(초) — 파형·심박이 흐른다.
 */
function drawScreen(g: CanvasRenderingContext2D, W: number, H: number, idx: number, boot: number, t: number, initials: [string, string]) {
  g.fillStyle = '#03070a';
  g.fillRect(0, 0, W, H);
  if (boot <= 0) {
    // 꺼진 화면의 은은한 반사
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, 'rgba(255,255,255,0.05)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    return;
  }
  const sys = Math.min(idx, 3);
  const glow = ['#7fd3e0', '#ffc27a', '#a6e8bf', '#b9a6ff'][sys];
  const title = ['항법 NAV', '추진 PROP', '생명유지 LIFE', '통신 COMMS'][sys];
  const fs = (k: number) => `${Math.round(H * k)}px "Pretendard", system-ui, sans-serif`;
  g.save();
  // 바탕 격자
  g.globalAlpha = Math.min(1, boot * 2) * 0.18;
  g.strokeStyle = glow;
  g.lineWidth = 1;
  for (let x = 0; x < W; x += W / 12) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, H);
    g.stroke();
  }
  for (let y = 0; y < H; y += H / 6) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.fillStyle = glow;
  g.strokeStyle = glow;
  if (boot < 0.35) {
    const k = boot / 0.35;
    g.font = fs(0.2);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = glow;
    g.shadowBlur = 10;
    g.fillText('ONGI OS', W / 2, H * 0.42);
    g.shadowBlur = 0;
    g.strokeRect(W * 0.2, H * 0.66, W * 0.6, H * 0.07);
    g.fillRect(W * 0.2, H * 0.66, W * 0.6 * k, H * 0.07);
    g.font = fs(0.09);
    g.fillText(title, W / 2, H * 0.86);
    g.restore();
    return;
  }
  const k = Math.min(1, (boot - 0.35) / 0.65);
  g.globalAlpha = 0.35 + k * 0.65;
  // 머리줄
  g.font = fs(0.12);
  g.textAlign = 'left';
  g.textBaseline = 'top';
  g.fillText(title, W * 0.05, H * 0.05);
  g.textAlign = 'right';
  g.fillStyle = k >= 1 ? '#9ff0b4' : glow;
  g.fillText(k >= 1 ? '● 정상' : '◌ 점검', W * 0.95, H * 0.05);
  g.fillStyle = glow;
  g.lineWidth = Math.max(1.5, H * 0.012);
  if (sys === 0) {
    // 항로: 지구 → 목적지, 진행 점이 흐른다 + 방위 고리
    const ax = W * 0.12, ay = H * 0.78, bx = W * 0.62, by = H * 0.3;
    g.setLineDash([H * 0.03, H * 0.03]);
    g.beginPath();
    g.moveTo(ax, ay);
    g.quadraticCurveTo(W * 0.2, H * 0.3, bx, by);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.arc(ax, ay, H * 0.05, 0, Math.PI * 2);
    g.fill();
    const u = (t * 0.15) % 1;
    const px = (1 - u) * (1 - u) * ax + 2 * (1 - u) * u * W * 0.2 + u * u * bx;
    const py = (1 - u) * (1 - u) * ay + 2 * (1 - u) * u * H * 0.3 + u * u * by;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(px, py, H * 0.025, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = glow;
    // 별 표지
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? H * 0.025 : H * 0.06;
      g.lineTo(bx + Math.cos(a) * r, by + Math.sin(a) * r);
    }
    g.fill();
    const cx = W * 0.82, cy = H * 0.62, cr = H * 0.22;
    g.beginPath();
    g.arc(cx, cy, cr, 0, Math.PI * 2);
    g.stroke();
    const hd = Math.sin(t * 0.4) * 0.4;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.sin(hd) * cr * 0.9, cy - Math.cos(hd) * cr * 0.9);
    g.stroke();
    g.font = fs(0.09);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', cx, cy - cr - H * 0.06);
    g.textAlign = 'left';
    g.fillText(`HDG ${(42 + hd * 30).toFixed(0).padStart(3, '0')}°`, W * 0.05, H * 0.9);
  } else if (sys === 1) {
    // 엔진 3기 추력 막대 + 연료 호
    const labels = ['L', 'M', 'R'];
    for (let i = 0; i < 3; i++) {
      const x = W * (0.08 + i * 0.15);
      const v = k * (0.62 + 0.1 * Math.sin(t * 3 + i * 1.7) + (i === 1 ? 0.18 : 0));
      g.strokeRect(x, H * 0.28, W * 0.09, H * 0.52);
      g.fillRect(x, H * 0.28 + H * 0.52 * (1 - v), W * 0.09, H * 0.52 * v);
      g.font = fs(0.09);
      g.textAlign = 'center';
      g.textBaseline = 'top';
      g.fillText(labels[i], x + W * 0.045, H * 0.84);
    }
    const cx = W * 0.76, cy = H * 0.62, cr = H * 0.25;
    g.globalAlpha *= 0.4;
    g.beginPath();
    g.arc(cx, cy, cr, Math.PI * 0.8, Math.PI * 2.2);
    g.stroke();
    g.globalAlpha = 0.35 + k * 0.65;
    g.lineWidth = H * 0.04;
    g.beginPath();
    g.arc(cx, cy, cr, Math.PI * 0.8, Math.PI * (0.8 + 1.4 * k));
    g.stroke();
    g.font = fs(0.14);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(`${Math.round(k * 100)}%`, cx, cy);
    g.font = fs(0.08);
    g.fillText('FUEL', cx, cy + H * 0.14);
  } else if (sys === 2) {
    // 두 사람의 심박 (이니셜) + 산소·온도
    for (let i = 0; i < 2; i++) {
      const y0 = H * (0.36 + i * 0.27);
      g.font = fs(0.11);
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(initials[i], W * 0.05, y0);
      g.beginPath();
      for (let s = 0; s <= 60; s++) {
        const x = W * 0.14 + (s / 60) * W * 0.5;
        const ph = (s / 60) * 3 - t * (1.1 + i * 0.13);
        const f = ph - Math.floor(ph);
        const beat = f < 0.08 ? Math.sin((f / 0.08) * Math.PI) * (f < 0.04 ? -0.35 : 1) : 0;
        const y = y0 - beat * H * 0.1 * k;
        if (s) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
      g.fillText('♥', W * 0.67, y0);
    }
    g.textAlign = 'right';
    g.font = fs(0.1);
    g.fillText('O₂ 21%', W * 0.95, H * 0.38);
    g.fillText('22.0°C', W * 0.95, H * 0.62);
    g.font = fs(0.085);
    g.fillText('두 사람 탑승', W * 0.95, H * 0.88);
  } else {
    // 통신: 신호 막대 + 파형
    for (let i = 0; i < 5; i++) {
      const on = k * 5 > i;
      g.globalAlpha = on ? 1 : 0.25;
      g.fillRect(W * (0.07 + i * 0.07), H * (0.8 - i * 0.1), W * 0.045, H * (0.08 + i * 0.1));
    }
    g.globalAlpha = 1;
    g.beginPath();
    for (let s = 0; s <= 50; s++) {
      const x = W * 0.48 + (s / 50) * W * 0.47;
      const y = H * 0.58 + Math.sin(s * 0.5 + t * 5) * Math.sin(s * 0.11 + t) * H * 0.16 * k;
      if (s) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
    g.font = fs(0.09);
    g.textAlign = 'left';
    g.fillText('지구 기지 · 연결됨', W * 0.05, H * 0.9);
  }
  // 위→아래로 지나가는 스캔 라인
  g.globalAlpha = 0.12;
  g.fillStyle = '#ffffff';
  const sy = ((t * 0.35) % 1) * H;
  g.fillRect(0, sy, W, H * 0.04);
  g.restore();
}

/** 계기판 위 폴라로이드 메모 — 두 사람의 첫 항해 */
function drawNote(g: CanvasRenderingContext2D, W: number, H: number, initials: [string, string]) {
  g.fillStyle = '#f4eee2';
  g.fillRect(0, 0, W, H);
  const m = W * 0.08;
  const ph = H * 0.68;
  const sky = g.createLinearGradient(0, m, 0, m + ph);
  sky.addColorStop(0, '#1b2440');
  sky.addColorStop(1, '#4a3b55');
  g.fillStyle = sky;
  g.fillRect(m, m, W - m * 2, ph);
  // 별
  g.fillStyle = 'rgba(255,240,220,0.9)';
  for (let i = 0; i < 14; i++) {
    const x = m + ((i * 37) % 97) / 97 * (W - m * 2);
    const y = m + ((i * 53) % 71) / 71 * ph * 0.6;
    g.fillRect(x, y, W * 0.012, W * 0.012);
  }
  // 초승달 + 두 사람 실루엣
  g.fillStyle = '#ffe3b0';
  g.beginPath();
  g.arc(W * 0.72, m + ph * 0.28, W * 0.09, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2a2140';
  g.beginPath();
  g.arc(W * 0.75, m + ph * 0.25, W * 0.08, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#120f1c';
  g.fillRect(m, m + ph * 0.86, W - m * 2, ph * 0.14);
  for (const [x, s] of [[0.4, 1], [0.55, 0.92]] as const) {
    g.beginPath();
    g.arc(W * x, m + ph * 0.66, W * 0.045 * s, 0, Math.PI * 2);
    g.fill();
    g.fillRect(W * x - W * 0.05 * s, m + ph * 0.7, W * 0.1 * s, ph * 0.18);
  }
  // 손글씨 캡션
  g.fillStyle = '#5b4632';
  g.font = `600 ${Math.round(H * 0.1)}px "Nanum Pen Script", "Apple SD Gothic Neo", cursive`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(`${initials[0]} ♥ ${initials[1]} · 첫 항해`, W / 2, m + ph + (H - m - ph) / 2);
}
