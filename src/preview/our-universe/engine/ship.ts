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
        const name = (mesh.material as THREE.Material).name || 'steel_dark';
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
    const scale = d.kind.startsWith('screen') ? 160 : 512;
    const c = document.createElement('canvas');
    c.width = Math.max(64, Math.round(scale * Math.min(2, d.w / Math.max(d.h, 0.01))));
    c.height = Math.max(32, Math.round(c.width * (d.h / d.w)));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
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
      drawScreen(g, W, H, Number(d.kind.split('_')[1] ?? 0), this.screenBoot);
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

function drawScreen(g: CanvasRenderingContext2D, W: number, H: number, idx: number, boot: number) {
  g.fillStyle = '#04080b';
  g.fillRect(0, 0, W, H);
  if (boot <= 0) return;
  const a = Math.min(1, boot * 1.5);
  g.globalAlpha = a;
  const glow = '#7fd3e0';
  g.strokeStyle = glow;
  g.fillStyle = glow;
  g.lineWidth = 1.2;
  if (boot < 0.35) {
    g.font = `600 ${H * 0.16}px monospace`;
    g.textAlign = 'center';
    g.fillText('ONGI OS', W / 2, H / 2);
    g.fillRect(W * 0.2, H * 0.68, W * 0.6 * (boot / 0.35), H * 0.04);
  } else if (idx % 3 === 0) {
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const x = (i / 40) * W;
      const y = H * 0.55 + Math.sin(i * 0.6 + boot * 12) * H * 0.18 * Math.min(1, (boot - 0.35) * 3);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
    g.font = `${H * 0.11}px monospace`;
    g.textAlign = 'left';
    g.fillText('THRUST  OK', W * 0.06, H * 0.18);
  } else if (idx % 3 === 1) {
    g.beginPath();
    g.arc(W / 2, H / 2, H * 0.32, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(W / 2, H / 2);
    const ang = boot * 9;
    g.lineTo(W / 2 + Math.cos(ang) * H * 0.32, H / 2 + Math.sin(ang) * H * 0.32);
    g.stroke();
    g.fillRect(W / 2 + H * 0.15, H / 2 - H * 0.1, 4, 4);
  } else {
    const items = ['FUEL', 'POWER', 'COMMS', 'LIFE'];
    g.font = `${H * 0.11}px monospace`;
    g.textAlign = 'left';
    items.forEach((s, i) => {
      const ok = boot > 0.45 + i * 0.12;
      g.fillStyle = glow;
      g.fillText(s, W * 0.08, H * (0.24 + i * 0.2));
      g.fillStyle = ok ? '#9ff0b4' : '#3a5560';
      g.fillRect(W * 0.62, H * (0.17 + i * 0.2), W * 0.28 * (ok ? 1 : 0.3), H * 0.08);
    });
  }
  g.globalAlpha = 1;
}
