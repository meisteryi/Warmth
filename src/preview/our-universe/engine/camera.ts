/**
 * 가림 회피 카메라 — 자동 연출 카메라가 부품·결합 지점을 모니터·기둥·로봇팔·작업대 뒤에서 찍지 않도록.
 *
 *  1) 가림 물체 = 해석적 프록시(캡슐·상자·원기둥). 격납고 메시는 재질별로 크게 병합돼 있어
 *     삼각형 레이캐스트는 모바일에서 너무 비싸고, 병합 메시의 경계 상자는 너무 헐겁다.
 *     프록시는 hangar.py 배치와 같은 수치로 만들고, 로봇팔은 관절 월드 위치로 매번 갱신한다.
 *     (정확도는 audit() 의 실제 메시 레이캐스트로 검증)
 *  2) 요청 각도(az/el/거리) 주변 후보를 점수화: 피사체 샘플점 가림률 · 이동 경로 가림/충돌 · 요청과의 차이.
 *  3) 피사체 경계 상자가 UI 사이 '보이는 영역'에 들어오는 거리로 보정.
 *  4) 모든 후보가 가려질 때만 최후 수단으로 가린 물체를 반투명 처리 → 다음 카메라 이동/연출 종료 시 복구.
 */
import * as THREE from 'three';
import type { Hangar, RobotArm } from './hangar';

type Capsule = { kind: 'cap'; a: THREE.Vector3; b: THREE.Vector3; r: number; tag: string };
type Cyl = { kind: 'cyl'; c: THREE.Vector3; r: number; y0: number; y1: number; tag: string; hollow?: number };
export type Occluder = Capsule | Cyl;

/** Blender(Z-up, 정면 -Y) 좌표 → three */
const BL = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
const polarBL = (r: number, deg: number, z: number) => {
  const t = (deg * Math.PI) / 180;
  return BL(r * Math.cos(t), r * Math.sin(t), z);
};

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

/** 선분-선분 최단 거리 */
function segSegDist(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3) {
  const d1 = tmpA.subVectors(q1, p1);
  const d2 = tmpB.subVectors(q2, p2);
  const r = new THREE.Vector3().subVectors(p1, p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  let s = 0;
  let t = 0;
  if (a <= 1e-9 && e <= 1e-9) return r.length();
  if (a <= 1e-9) {
    t = THREE.MathUtils.clamp(f / e, 0, 1);
  } else {
    const c = d1.dot(r);
    if (e <= 1e-9) {
      s = THREE.MathUtils.clamp(-c / a, 0, 1);
    } else {
      const b = d1.dot(d2);
      const den = a * e - b * b;
      s = den !== 0 ? THREE.MathUtils.clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
      }
    }
  }
  const c1 = p1.clone().addScaledVector(d1, s);
  const c2 = p2.clone().addScaledVector(d2, t);
  return c1.distanceTo(c2);
}

/** 시선(카메라→점)이 프록시를 지나는지 — 점 바로 앞 여유(margin)는 무시 */
const UP_Y = new THREE.Vector3(0, 1, 0);

function blocks(o: Occluder, cam: THREE.Vector3, pt: THREE.Vector3, margin = 0.08) {
  const dir = pt.clone().sub(cam);
  const len = dir.length();
  if (len < 1e-3) return false;
  const end = cam.clone().addScaledVector(dir, Math.max(0, (len - margin) / len));
  if (o.kind === 'cap') return segSegDist(cam, end, o.a, o.b) < o.r;
  // 원기둥: 선분을 촘촘히 샘플
  const N = 24;
  for (let i = 1; i < N; i++) {
    const p = tmpA.lerpVectors(cam, end, i / N);
    if (p.y < o.y0 || p.y > o.y1) continue;
    const d = Math.hypot(p.x - o.c.x, p.z - o.c.z);
    if (d < o.r && (!o.hollow || d > o.hollow)) return true;
  }
  return false;
}

/** 점이 프록시 안에 있는지 (카메라가 물체를 관통하는지) */
function inside(o: Occluder, p: THREE.Vector3, pad = 0.12) {
  if (o.kind === 'cap') return segSegDist(p, p, o.a, o.b) < o.r + pad;
  if (p.y < o.y0 - pad || p.y > o.y1 + pad) return false;
  const d = Math.hypot(p.x - o.c.x, p.z - o.c.z);
  return d < o.r + pad && (!o.hollow || d > o.hollow - pad);
}

export interface FrameRequest {
  target: THREE.Vector3;
  distance: number;
  az: number;
  el: number;
  dur: number;
  fov?: number | null;
  /** 반드시 보여야 하는 대상 (부품 경계 상자 + 결합 지점) */
  subject?: THREE.Box3 | null;
  /** 가림 회피 끔 (발사 시네마틱처럼 격납고 밖 연출) */
  free?: boolean;
}

export interface FrameResult {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  az: number;
  el: number;
  dist: number;
  occl: number;
  pathOccl: number;
  /** 벽 때문에 물러설 수 없어 넓힌 화각 (이번 샷에만) */
  fov?: number;
  /** 화면 중 전경 물체가 덮는 비율 (5×7 격자) */
  clutter: number;
  collide: boolean;
  faded: string[];
  /** 요청에서 바뀐 정도 (도) */
  moved: number;
}

export class CameraDirector {
  private staticOcc: Occluder[] = [];
  private fades = new Map<THREE.Mesh, { mat: THREE.Material | THREE.Material[]; clone: THREE.Material[] }>();
  /** 마지막 요청 (연속 가림 감시용) */
  last: FrameRequest | null = null;
  lastResult: FrameResult | null = null;
  readonly log: (FrameResult & { at: number; tag?: string })[] = [];
  logEnabled = false;
  tag = '';

  constructor(private hangar: Hangar) {}

  /** 기록 켜기/끄기 (켤 때 비움) */
  toggleLog() {
    this.logEnabled = !this.logEnabled;
    this.log.length = 0;
    return this.logEnabled;
  }

  /** 격납고 정적 프록시 (hangar.py 배치 수치와 동일) — 진행도(life 레벨)에 따라 보이는 것만 */
  private buildStatic() {
    const h = this.hangar;
    const out: Occluder[] = [];
    // 모니터 3대: 화면(1.6×0.95) + 기둥
    for (const m of h.monitors) {
      const p = m.node.getWorldPosition(new THREE.Vector3());
      const n = (m.node.userData.normal ? new THREE.Vector3(m.node.userData.normal[0], m.node.userData.normal[2], -m.node.userData.normal[1]) : new THREE.Vector3(0, 0, 1)).normalize();
      const right = new THREE.Vector3().crossVectors(n, new THREE.Vector3(0, 1, 0)).normalize();
      out.push({ kind: 'cap', a: p.clone().addScaledVector(right, -0.62), b: p.clone().addScaledVector(right, 0.62), r: 0.52, tag: 'monitor' });
      out.push({ kind: 'cap', a: new THREE.Vector3(p.x, 0, p.z), b: new THREE.Vector3(p.x, p.y - 0.5, p.z), r: 0.07, tag: 'monitor' });
    }
    // 작업대(원형 플랫폼): 윗면 아래로 시선이 지나면 가림
    if (h.platform) {
      const top = h.platform.position.y + 0.03;
      out.push({ kind: 'cyl', c: new THREE.Vector3(0, 0, 0), r: 2.02, y0: -0.4, y1: top, tag: 'platform' });
    }
    // 조립 지그 기둥 4개 (디자인별 높이 스케일)
    for (const post of h.posts) {
      const p = post.getWorldPosition(new THREE.Vector3());
      const top = p.y + 0.9 * post.scale.y;
      out.push({ kind: 'cap', a: new THREE.Vector3(p.x, p.y, p.z), b: new THREE.Vector3(p.x, top, p.z), r: 0.12, tag: 'post' });
    }
    const lvl = h.life.filter((g) => g?.visible).length;
    if (lvl >= 1) {
      for (let k = 0; k < 3; k++) {
        const c = polarBL(7.6, 130 + 14 * k, 0);
        out.push({ kind: 'cap', a: c.clone().setY(0.2), b: c.clone().setY(2.3), r: 0.85, tag: 'rack' });
      }
    }
    if (lvl >= 2) {
      const cart = polarBL(3.4, -115, 0);
      out.push({ kind: 'cap', a: cart.clone().setY(0.3), b: cart.clone().setY(1.05), r: 0.55, tag: 'cart' });
      const wd = polarBL(3.5, -62, 0);
      out.push({ kind: 'cap', a: wd.clone().setY(0.2), b: wd.clone().setY(0.75), r: 0.45, tag: 'welder' });
    }
    if (lvl >= 3) {
      for (const deg of [-160, -20, 40, 140]) {
        const p = polarBL(5.6, deg, 0);
        out.push({ kind: 'cap', a: p.clone().setY(0.05), b: p.clone().setY(3.9), r: 0.38, tag: 'tower' });
      }
    }
    this.staticOcc = out;
  }

  /** 로봇팔 링크 캡슐 (현재 자세) */
  private armOcc(): Occluder[] {
    const out: Occluder[] = [];
    for (const arm of Object.values(this.hangar.arms) as RobotArm[]) {
      if (!arm?.joints?.base) continue;
      const W = (j: string) => arm.joints[j]?.node.getWorldPosition(new THREE.Vector3());
      const base = W('base');
      const sh = W('shoulder');
      const el = W('elbow');
      const wr = W('wrist');
      const tcp = arm.tcpWorld();
      if (!base || !sh || !el || !wr) continue;
      out.push({ kind: 'cap', a: base.clone().setY(0), b: sh, r: 0.36, tag: 'arm' });
      out.push({ kind: 'cap', a: sh, b: el, r: 0.17, tag: 'arm' });
      out.push({ kind: 'cap', a: el, b: wr, r: 0.13, tag: 'arm' });
      out.push({ kind: 'cap', a: wr, b: tcp, r: 0.11, tag: 'arm' });
    }
    return out;
  }

  /**
   * 바닥 배치용 빈자리 찾기 — 케이스·받침대 같은 바닥 물체가 카트·용접기·모니터 기둥·로봇팔 받침·작업대 원판과
   * 겹치지 않는 위치. rects: want 기준 상대 직사각형들(XZ, 반폭)로 함께 옮길 묶음(케이스 + 받침대).
   * 원하는 위치에서 가까운 순(앞쪽 +Z 우선)으로 0.1m 격자를 탐색한다. (QA: 21단계 날개 케이스가 작업 카트를 관통)
   */
  freeSpot(want: THREE.Vector3, rects: { x: number; z: number; hx: number; hz: number }[], margin = 0.14): THREE.Vector3 {
    this.buildStatic();
    const circles: { x: number; z: number; r: number }[] = [];
    for (const o of [...this.staticOcc, ...this.armOcc()]) {
      if (o.kind === 'cyl') {
        if (o.tag === 'platform') circles.push({ x: o.c.x, z: o.c.z, r: o.r + 0.05 });
        continue;
      }
      if (Math.min(o.a.y, o.b.y) > 1.3) continue; // 바닥에 닿지 않는 것(모니터 화면 등)
      if (o.tag === 'arm' && Math.max(o.a.y, o.b.y) > 0.9 && Math.min(o.a.y, o.b.y) > 0.05) continue; // 팔 위쪽 링크
      for (let i = 0; i <= 4; i++) {
        const q = o.a.clone().lerp(o.b, i / 4);
        circles.push({ x: q.x, z: q.z, r: o.r });
      }
    }
    const ok = (ox: number, oz: number) => {
      for (const r of rects) {
        const cx = ox + r.x;
        const cz = oz + r.z;
        const hx = r.hx + margin;
        const hz = r.hz + margin;
        // 격납고 벽(반경 8.1) 안쪽 · 통로(뒤쪽 문) 쪽 금지
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) if (Math.hypot(cx + sx * hx, cz + sz * hz) > 7.4) return false;
        for (const c of circles) {
          const px = Math.max(cx - hx, Math.min(c.x, cx + hx));
          const pz = Math.max(cz - hz, Math.min(c.z, cz + hz));
          if (Math.hypot(px - c.x, pz - c.z) < c.r) return false;
        }
      }
      return true;
    };
    let best: THREE.Vector3 | null = null;
    let bestD = Infinity;
    for (let dz = 0; dz <= 30; dz++)
      for (let dx = -25; dx <= 25; dx++) {
        const x = want.x + dx * 0.1;
        const z = want.z + dz * 0.1;
        const d = Math.hypot(dx * 0.1, dz * 0.1 * 0.8);
        if (d >= bestD) continue;
        if (ok(x, z)) {
          bestD = d;
          best = new THREE.Vector3(x, want.y, z);
        }
      }
    return best ?? want.clone();
  }

  occluders(): Occluder[] {
    if (!this.hangar.group.visible) return [];
    this.buildStatic();
    return [...this.staticOcc, ...this.armOcc()];
  }

  /** 피사체 샘플점: 중심 + 경계 상자 꼭짓점(안쪽으로 25%) + 면 중심 */
  static samples(target: THREE.Vector3, subject?: THREE.Box3 | null) {
    if (!subject || subject.isEmpty()) {
      const r = 0.12;
      return [target.clone(), target.clone().add(new THREE.Vector3(r, 0, 0)), target.clone().add(new THREE.Vector3(-r, 0, 0)), target.clone().add(new THREE.Vector3(0, r, 0)), target.clone().add(new THREE.Vector3(0, -r, 0))];
    }
    const c = subject.getCenter(new THREE.Vector3());
    const s = subject.getSize(new THREE.Vector3()).multiplyScalar(0.5 * 0.75);
    const pts = [c.clone()];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) pts.push(c.clone().add(new THREE.Vector3(x * s.x, y * s.y, z * s.z)));
    for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) pts.push(c.clone().add(new THREE.Vector3(x * s.x, y * s.y, z * s.z)));
    return pts;
  }

  occlusion(cam: THREE.Vector3, pts: THREE.Vector3[], occ: Occluder[]) {
    let hit = 0;
    const tags = new Set<string>();
    for (const p of pts) {
      for (const o of occ) {
        if (blocks(o, cam, p)) {
          hit++;
          tags.add(o.tag);
          break;
        }
      }
    }
    return { frac: hit / Math.max(1, pts.length), tags };
  }

  /** 요청 각도로 놓았을 때의 카메라 위치 (+ 격납고 벽 안쪽 제한) */
  place(target: THREE.Vector3, dist: number, azDeg: number, elDeg: number, wallLimit: number | null) {
    const az = (azDeg * Math.PI) / 180;
    const el = (elDeg * Math.PI) / 180;
    const pos = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(target);
    pos.y = Math.max(wallLimit !== null ? 0.5 : 0.25, pos.y);
    // 대상 자체가 격납고 밖(통로·발사대)이면 벽 제한을 쓰지 않는다 — 대상에서 출발하는 이분 탐색이 0 에 머물러
    // 카메라가 대상(조종석 안)으로 빨려 들어갔다 (발사 시네마틱의 좌석·팔걸이 초근접 컷의 원인)
    if (wallLimit !== null && Math.hypot(target.x, target.z) < wallLimit - 0.3 && target.y < 6.2) {
      // 격납고 안: 벽(반경)과 천장 조명·보(높이 6.4m) 안쪽으로 당긴다 — 높이 제한이 없어 12m 위에서 내려다보는 샷이 나왔다
      const CEIL = 6.4;
      const out = (p: THREE.Vector3) => Math.hypot(p.x, p.z) > wallLimit || p.y > CEIL;
      if (out(pos)) {
        const dir = pos.clone().sub(target);
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 20; i++) {
          const m = (lo + hi) / 2;
          const p = target.clone().addScaledVector(dir, m);
          if (out(p)) hi = m;
          else lo = m;
        }
        pos.copy(target).addScaledVector(dir, lo);
      }
    }
    return pos;
  }

  /** 경계 상자가 보이는 영역(세로 usable · 가로 전체)에 여유 있게 들어오는 최소 거리 */
  static fitDistance(subject: THREE.Box3, fovDeg: number, aspect: number, usable: number) {
    const sphere = subject.getBoundingSphere(new THREE.Sphere());
    const vHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2) * usable);
    const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2) * aspect);
    const half = Math.min(vHalf, hHalf) * 0.86;
    return sphere.radius / Math.sin(Math.max(0.05, half));
  }

  /**
   * 최적 카메라 결정. from = 현재 카메라(경로 검사용).
   * 반환 결과의 faded 가 비어 있지 않으면 해당 프록시 태그의 물체를 반투명 처리해야 한다.
   */
  solve(req: FrameRequest, from: { p: THREE.Vector3; t: THREE.Vector3 }, view: { fov: number; aspect: number; usable: number }, pathPoint: (k: number, toP: THREE.Vector3, toT: THREE.Vector3) => THREE.Vector3): FrameResult {
    const wall = this.hangar.group.visible ? 8.1 : null;
    let dist = req.distance;
    const subj = req.subject && !req.subject.isEmpty() ? req.subject : null;
    // 피사체가 요청 대상에서 멀리 떨어져 있으면(다른 곳을 보는 연출) 피사체 보정을 하지 않는다
    const useSubj = subj && subj.distanceToPoint(req.target) < Math.max(0.6, subj.getBoundingSphere(new THREE.Sphere()).radius * 1.2) ? subj : null;
    if (useSubj) dist = Math.max(dist, CameraDirector.fitDistance(useSubj, view.fov, view.aspect, view.usable));
    const pts = CameraDirector.samples(req.target, useSubj);
    const occ = req.free ? [] : this.occluders();
    const evalAt = (daz: number, del: number, dm: number) => {
      const az = req.az + daz;
      // 격납고 안에선 바닥 높이 로우앵글(OQ-01: 0.3m)로 빠지지 않게 아래 한계를 -2° 로
      const el = THREE.MathUtils.clamp(req.el + del, wall !== null && !req.free ? Math.min(req.el, -2) : -8, 62);
      const d = dist * dm;
      const pos = this.place(req.target, d, az, el, wall);
      const o = this.occlusion(pos, pts, occ);
      // 경로: 실제 보간과 같은 식으로 8점 샘플 — 대상 가림(시선) + 물체 관통
      let pathOcc = 0;
      let collide = false;
      if (occ.length && req.dur > 0.15) {
        for (let i = 1; i <= 7; i++) {
          const k = i / 8;
          const pp = pathPoint(k, pos, req.target);
          const tt = new THREE.Vector3().lerpVectors(from.t, req.target, k);
          if (occ.some((x) => inside(x, pp))) collide = true;
          if (occ.some((x) => blocks(x, pp, tt))) pathOcc++;
        }
      }
      const pathFrac = pathOcc / 7;
      // 화면 가림(전경 잡동사니): 대상 깊이 평면 위 5×7 격자로 시선 → 대상보다 앞에서 막히는 비율.
      // 피사체 표본만 보면 카메라 바로 앞 모니터가 화면 40% 를 덮어도 0 으로 나왔다.
      const clutter = occ.length ? this.clutter(pos, req.target, view, occ) : 0;
      const tooClose = occ.some((x) => inside(x, pos, 0.18));
      // 벽 제한으로 많이 당겨졌으면(요청 거리의 70% 미만) 감점 — 화면에 안 들어올 수 있다
      // 벽 제한으로 당겨진 비율 (0 = 요청 거리 그대로) — 피사체가 화면 밖으로 넘친다
      const pulled = Math.max(0, 1 - pos.distanceTo(req.target) / d);
      const score = o.frac * 10 + clutter * 5 + pathFrac * 2.5 + (collide || tooClose ? 6 : 0) + pulled * 6 + Math.abs(daz) / 70 + Math.abs(del) / 35 + Math.abs(Math.log(dm)) * 2;
      return { pos, az, el, d, occl: o.frac, tags: o.tags, pathFrac, clutter, pulled, collide: collide || tooClose, score };
    };
    let best = evalAt(0, 0, 1);
    // 벽에 막혀 당겨진 경우도 탐색 (큰 케이스가 화면을 가득 채우던 원인 — 옆쪽에 공간이 있다)
    if ((occ.length || best.pulled) && (best.occl > 0 || best.pathFrac > 0 || best.collide || best.clutter > 0.12 || best.pulled > 0.08)) {
      const AZ = [0, 15, -15, 30, -30, 45, -45, 65, -65, 90, -90, 120, -120];
      const EL = [0, 10, 20, -6, 32];
      const DM = [1, 0.85, 0.7, 1.15];
      for (const dm of DM) {
        for (const del of EL) {
          for (const daz of AZ) {
            if (daz === 0 && del === 0 && dm === 1) continue;
            const c = evalAt(daz, del, dm);
            if (c.score < best.score) best = c;
          }
        }
        if (best.occl === 0 && best.pathFrac === 0 && !best.collide && best.clutter <= 0.12 && best.pulled <= 0.08) break;
      }
    }
    // 마지막 수단(가림 처리 전): 원형 격납고 벽 때문에 필요한 만큼 물러설 수 없으면 화각을 넓혀 피사체를 담는다
    // (착륙 장치처럼 3m 가까운 케이스 + 받침대는 세로 화면에서 10m 이상 물러나야 했다). 최대 64°.
    let wideFov: number | undefined;
    if (useSubj && best.pulled > 0.05) {
      const r = useSubj.getBoundingSphere(new THREE.Sphere()).radius;
      const actual = best.pos.distanceTo(req.target);
      const h = Math.min(1.2, Math.asin(Math.min(1, r / Math.max(0.1, actual))) / 0.86);
      const need = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(h) / Math.max(0.3, Math.min(view.usable, view.aspect))));
      if (need > view.fov + 1) wideFov = Math.min(64, need);
    }
    const res: FrameResult = {
      fov: wideFov,
      pos: best.pos,
      target: req.target.clone(),
      az: best.az,
      el: best.el,
      dist: best.d,
      occl: best.occl,
      pathOccl: best.pathFrac,
      clutter: best.clutter,
      collide: best.collide,
      faded: best.occl > 0.2 ? [...best.tags] : [],
      moved: Math.abs(best.az - req.az) + Math.abs(best.el - req.el),
    };
    this.last = req;
    this.lastResult = res;
    if (this.logEnabled) this.log.push({ ...res, at: performance.now(), tag: this.tag });
    return res;
  }

  /** 화면 격자 시선 중 대상 깊이 전에 프록시에 막히는 비율 (UI 안전 영역 안) */
  clutter(pos: THREE.Vector3, target: THREE.Vector3, view: { fov: number; aspect: number; usable: number }, occ: Occluder[]) {
    const fwd = target.clone().sub(pos);
    const D = fwd.length();
    if (D < 1e-3) return 0;
    fwd.divideScalar(D);
    const right = new THREE.Vector3().crossVectors(fwd, UP_Y).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd);
    const hh = Math.tan(THREE.MathUtils.degToRad(view.fov) / 2) * D * view.usable;
    const hw = hh * view.aspect / Math.max(0.3, view.usable);
    let hit = 0;
    let n = 0;
    for (let iy = 0; iy < 7; iy++) {
      for (let ix = 0; ix < 5; ix++) {
        const x = (ix / 4 - 0.5) * 2 * 0.9;
        const y = (iy / 6 - 0.5) * 2 * 0.9;
        const pt = target.clone().addScaledVector(right, x * hw).addScaledVector(up, y * hh);
        n++;
        if (occ.some((o) => o.tag !== 'platform' && blocks(o, pos, pt, 0.3))) hit++;
      }
    }
    return hit / n;
  }

  /** 지금 카메라에서 피사체 가림률 (연속 감시) */
  currentOcclusion(cam: THREE.Vector3) {
    const req = this.last;
    if (!req || req.free) return 0;
    const subj = req.subject && !req.subject.isEmpty() && req.subject.distanceToPoint(req.target) < 1.2 ? req.subject : null;
    return this.occlusion(cam, CameraDirector.samples(req.target, subj), this.occluders()).frac;
  }

  // ───────── 최후 수단: 반투명 처리 ─────────
  private meshesFor(tag: string): THREE.Mesh[] {
    const h = this.hangar;
    const roots: THREE.Object3D[] = [];
    if (tag === 'arm') roots.push(...Object.values(h.arms).map((a) => a.root));
    else if (tag === 'monitor') h.group.traverse((o) => { if (o.name === 'monitors') roots.push(o); });
    else if (tag === 'rack') {
      if (h.life[0]) roots.push(h.life[0]);
    } else if (tag === 'cart' || tag === 'welder') {
      if (h.life[1]) roots.push(h.life[1]);
    } else if (tag === 'tower') {
      if (h.life[2]) roots.push(h.life[2]);
    }
    else if (tag === 'post') roots.push(...h.posts);
    const out: THREE.Mesh[] = [];
    for (const r of roots) r.traverse((o) => (o as THREE.Mesh).isMesh && out.push(o as THREE.Mesh));
    return out;
  }

  fade(tags: string[]) {
    this.restore();
    for (const tag of tags) {
      if (tag === 'platform') continue; // 작업대는 바닥 — 투명 처리하지 않고 각도로만 해결
      for (const m of this.meshesFor(tag)) {
        if (this.fades.has(m)) continue;
        const orig = m.material;
        const list = (Array.isArray(orig) ? orig : [orig]).map((x) => {
          const c = x.clone();
          c.transparent = true;
          c.opacity = 0.18;
          c.depthWrite = false;
          return c;
        });
        this.fades.set(m, { mat: orig, clone: list });
        m.material = Array.isArray(orig) ? list : list[0];
      }
    }
  }

  restore() {
    for (const [m, f] of this.fades) {
      m.material = f.mat;
      for (const c of f.clone) c.dispose();
    }
    this.fades.clear();
  }

  get fadedCount() {
    return this.fades.size;
  }

  /**
   * 검증용: 실제 격납고 메시 레이캐스트로 가림률 측정 (테스트 전용 — 느림).
   * 바닥·벽·천장(hangar_shell)과 통로·발사대는 제외 (카메라 위치 제한으로 따로 다룸).
   */
  audit(cam: THREE.Vector3, req: FrameRequest | null = this.last): { frac: number; names: string[] } {
    if (!req) return { frac: 0, names: [] };
    const meshes: THREE.Object3D[] = [];
    this.hangar.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.visible) return;
      let p: THREE.Object3D | null = o;
      let top = '';
      while (p && p !== this.hangar.group) {
        top = p.name || top;
        if (p.parent === this.hangar.group || p.parent?.parent === this.hangar.group) break;
        p = p.parent;
      }
      if (/hangar_shell|corridor|launchpad|door_frame|door_/.test(top)) return;
      let visible = true;
      for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) visible = false;
      if (visible && !this.fades.has(m)) meshes.push(m);
    });
    const subj = req.subject && !req.subject.isEmpty() && req.subject.distanceToPoint(req.target) < 1.2 ? req.subject : null;
    const pts = CameraDirector.samples(req.target, subj);
    const rc = new THREE.Raycaster();
    let hit = 0;
    const names = new Set<string>();
    for (const p of pts) {
      const dir = p.clone().sub(cam);
      const len = dir.length();
      rc.set(cam, dir.normalize());
      rc.far = Math.max(0, len - 0.08);
      const h = rc.intersectObjects(meshes, false)[0];
      if (h) {
        hit++;
        let n: THREE.Object3D | null = h.object;
        while (n && n.parent && n.parent !== this.hangar.group && !n.name.match(/^(arm_|monitors|platform|life_)/)) n = n.parent;
        names.add(n?.name || h.object.name);
      }
    }
    return { frac: hit / pts.length, names: [...names] };
  }
}
