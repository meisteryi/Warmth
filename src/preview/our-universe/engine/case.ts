/**
 * 부품 운송 케이스 — 부품 경계 상자에 맞춰 크기가 정해지는 장비 케이스 (부품을 줄이거나 자르지 않는다)
 *
 *  - 포장 자세: 가장 긴 축 → 케이스 길이(X), 두 번째 → 깊이(Z), 가장 짧은 축 → 높이(Y) 로 눕힌다 (24가지 직각 회전 중 선택)
 *  - 크기 분류: 소형(최대 0.7m 이하) · 긴 장비(길이/깊이 2.2배 이상) · 대형(1.4m 초과, 바퀴 달린 받침)
 *  - 외형: 둥근 셸 + 금속 모서리 캡·레일 + 오버센터 래치(순차 잠금) + 손잡이 + 경첩 + 받침 + 각인 명판(부품 번호·이름·온기호·이니셜)
 *  - 내부: 격자 폼(포켓 벽 그늘·손가락 홈·접촉 그늘) + 볼트 파우치·공구 말이 + 고정 벨트 2줄, 뚜껑엔 계란판 폼과 조립 안내 카드 그물 주머니
 *  - 부품은 cargo 그룹의 자식 → 케이스가 움직이면 함께 움직인다 (월드 변환 보존 attach)
 *
 * 케이스 부속은 Blender env_assets.py 의 env-case 키트(GLB)를 복제해 쓴다. 키트가 없으면 셸·폼만으로도 동작.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { bl2three, loadGLB, MODEL_BASE } from './assets';
import type { MatLib } from './materials';

export interface CaseLabel {
  no: string;
  name: string;
  ship: string;
  initials: [string, string];
}

export type CaseKind = 'small' | 'long' | 'large' | 'standard';

export interface TransportCase {
  root: THREE.Group;
  /** 부품을 담는 그룹 (포장 회전 포함) */
  cargo: THREE.Group;
  /** 포장 회전 (부품 홈 자세 → 케이스 안 자세) */
  packQuat: THREE.Quaternion;
  lid: THREE.Group;
  latches: { lever: THREE.Object3D; rest: THREE.Quaternion; axis: THREE.Vector3; open: number; world: () => THREE.Vector3 }[];
  handles: THREE.Object3D[];
  kind: CaseKind;
  outer: THREE.Vector3;
  bodyH: number;
  lidH: number;
  /** cargo 안에서 부품 중심이 놓일 위치 (cargo 로컬 = root 로컬) */
  seat: THREE.Vector3;
  setLid(k: number): void;
  setLatch(i: number, k: number): void;
  /** 고정 벨트: 0 = 풀림(뒤로 젖혀짐), 1 = 부품 위로 채움 */
  setStraps(k: number): void;
  /** 부품이 케이스 안에 완전히 들어가 있는지 (테스트용): 부품 월드 경계 상자 ⊂ 케이스 내부 */
  contains(obj: THREE.Object3D): { ok: boolean; over: number };
  dispose(): void;
}

let kitPromise: Promise<THREE.Object3D | null> | null = null;
let kitQuality = '';
export function loadCaseKit(quality: 'hi' | 'mobile', timing?: Record<string, number>) {
  if (!kitPromise || kitQuality !== quality) {
    kitQuality = quality;
    kitPromise = loadGLB(`${MODEL_BASE}/env-case-${quality}.glb`, timing)
      .then((g) => g.scene)
      .catch(() => null);
  }
  return kitPromise;
}

/** 24가지 직각 회전 */
function rightAngleQuats() {
  const out: THREE.Quaternion[] = [];
  const seen = new Set<string>();
  const e = new THREE.Euler();
  for (let x = 0; x < 4; x++)
    for (let y = 0; y < 4; y++)
      for (let z = 0; z < 4; z++) {
        e.set((x * Math.PI) / 2, (y * Math.PI) / 2, (z * Math.PI) / 2);
        const q = new THREE.Quaternion().setFromEuler(e);
        const m = new THREE.Matrix4().makeRotationFromQuaternion(q).elements.map((v) => Math.round(v)).join(',');
        if (!seen.has(m)) {
          seen.add(m);
          out.push(q);
        }
      }
  return out;
}
const QUATS = rightAngleQuats();

/** 포장 회전: 긴 축이 X, 다음이 Z, 짧은 축이 Y 가 되도록 (가장 회전이 적은 것 우선) */
export function packOrientation(size: THREE.Vector3) {
  let best = QUATS[0];
  let bestScore = Infinity;
  for (const q of QUATS) {
    const s = size.clone().applyQuaternion(q);
    s.set(Math.abs(s.x), Math.abs(s.y), Math.abs(s.z));
    // 원하는 순서 x ≥ z ≥ y 와의 어긋남 + 회전 각도
    const bad = Math.max(0, s.z - s.x) + Math.max(0, s.y - s.z) * 1.2 + Math.max(0, s.y - s.x);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
    const score = bad * 10 + ang * 0.01;
    if (score < bestScore - 1e-6) {
      bestScore = score;
      best = q;
    }
  }
  const s = size.clone().applyQuaternion(best);
  return { quat: best.clone(), size: new THREE.Vector3(Math.abs(s.x), Math.abs(s.y), Math.abs(s.z)) };
}

function drawLabel(c: HTMLCanvasElement, L: CaseLabel) {
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const W = c.width;
  const H = c.height;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#d9d2c4');
  bg.addColorStop(1, '#c4bba9');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(60,45,30,0.55)';
  g.lineWidth = 4;
  g.strokeRect(8, 8, W - 16, H - 16);
  g.fillStyle = '#3a2a1e';
  g.font = '800 64px "Pretendard", system-ui, sans-serif';
  g.textBaseline = 'alphabetic';
  g.fillText(L.no, 28, 86);
  g.font = '700 34px "Pretendard", system-ui, sans-serif';
  const name = L.name.length > 12 ? `${L.name.slice(0, 12)}…` : L.name;
  g.fillText(name, 28 + g.measureText(L.no).width * 1.9 + 10, 80);
  g.fillStyle = '#6b5441';
  g.font = '600 26px "Pretendard", system-ui, sans-serif';
  g.fillText(`${L.ship} · ${L.initials[0]} ♥ ${L.initials[1]}`, 28, 136);
  g.font = '500 18px "Pretendard", system-ui, sans-serif';
  g.fillText('FRAGILE · HANDLE WITH WARMTH', 28, 176);
  // 바코드 느낌의 각인 줄
  let x = W - 210;
  for (let i = 0; i < 46; i++) {
    const w = ((i * 7919) % 3) + 1;
    g.fillStyle = 'rgba(58,42,30,0.85)';
    g.fillRect(x, 120, w, 58);
    x += w + 2;
  }
}

// ─────────────── 내부 수납 (Phase 3: '통짜처럼 보이는 내부' 개선) ───────────────
// 폼은 실제 크기(m) 기준 UV 로 반복되는 '뜯어내는 격자 폼(pick-and-pluck)' 질감, 뚜껑 안은 '계란판 폼'.
// 부품 자리(포켓) 바닥은 벽 쪽이 어두워지는 접촉 그늘을 깔아 깊이가 읽히게 한다.
type FoamMats = Record<'pluck' | 'egg' | 'strap' | 'net' | 'wall' | 'fabric' | 'canvas', THREE.MeshStandardMaterial> & { pocket: THREE.MeshBasicMaterial };
let foamMats: FoamMats | null = null;
function interiorMats() {
  if (foamMats) return foamMats;
  const mk = (draw: (g: CanvasRenderingContext2D, S: number) => void, S = 256) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    draw(c.getContext('2d') as CanvasRenderingContext2D, S);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  // 격자 폼: 16칸, 칸마다 살짝 다른 밝기 + 칼집선
  const pluck = mk((g, S) => {
    const n = 8;
    const s = S / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const v = 52 + (((i * 7 + j * 13) % 9) - 4) * 2;
        g.fillStyle = `rgb(${v},${v},${v + 4})`;
        g.fillRect(i * s, j * s, s, s);
        // 셀 안 미세 기공
        for (let k = 0; k < 14; k++) {
          g.fillStyle = `rgba(0,0,0,${0.12 + ((k * 31 + i) % 5) * 0.03})`;
          g.fillRect(i * s + ((k * 37 + j * 11) % s), j * s + ((k * 53 + i * 7) % s), 2, 2);
        }
      }
    g.strokeStyle = 'rgba(10,10,12,0.85)';
    g.lineWidth = 2;
    for (let i = 0; i <= n; i++) {
      g.beginPath();
      g.moveTo(i * s, 0);
      g.lineTo(i * s, S);
      g.stroke();
      g.beginPath();
      g.moveTo(0, i * s);
      g.lineTo(S, i * s);
      g.stroke();
    }
  });
  pluck.colorSpace = THREE.SRGBColorSpace;
  // 계란판 폼: 볼록한 돌기 격자 (밝기 = 높이 → 범프)
  const egg = mk((g, S) => {
    const n = 6;
    const s = S / n;
    g.fillStyle = '#2a2a2e';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const cx = i * s + s / 2 + (j % 2 ? s / 2 : 0);
        const cy = j * s + s / 2;
        const gr = g.createRadialGradient(cx, cy, 1, cx, cy, s * 0.55);
        gr.addColorStop(0, '#6a6a70');
        gr.addColorStop(1, 'rgba(42,42,46,0)');
        g.fillStyle = gr;
        g.fillRect(cx - s, cy - s, s * 2, s * 2);
      }
  });
  egg.colorSpace = THREE.SRGBColorSpace;
  // 포켓 바닥 접촉 그늘 (가장자리 어둡게, 가운데 투명)
  const pocket = mk((g, S) => {
    const b = S * 0.22;
    for (let k = 0; k < b; k++) {
      g.strokeStyle = `rgba(0,0,0,${0.55 * (1 - k / b) ** 1.6})`;
      g.strokeRect(k, k, S - 2 * k, S - 2 * k);
    }
  }, 128);
  pocket.wrapS = pocket.wrapT = THREE.ClampToEdgeWrapping;
  // 고정 벨트 웨빙
  const web = mk((g, S) => {
    g.fillStyle = '#c98a3c';
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 4) {
      g.fillStyle = y % 8 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.08)';
      g.fillRect(0, y, S, 2);
    }
    g.fillStyle = 'rgba(60,30,10,0.5)';
    g.fillRect(0, 0, 10, S);
    g.fillRect(S - 10, 0, 10, S);
  }, 64);
  web.colorSpace = THREE.SRGBColorSpace;
  // 그물 주머니
  const net = mk((g, S) => {
    g.clearRect(0, 0, S, S);
    g.strokeStyle = 'rgba(30,30,34,0.95)';
    g.lineWidth = 3;
    for (let i = -S; i < S * 2; i += 16) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + S, S);
      g.stroke();
      g.beginPath();
      g.moveTo(i, S);
      g.lineTo(i + S, 0);
      g.stroke();
    }
  }, 128);
  foamMats = {
    pluck: new THREE.MeshStandardMaterial({ map: pluck, bumpMap: pluck, bumpScale: 1.2, roughness: 1, metalness: 0, color: '#9a9aa2' }),
    egg: new THREE.MeshStandardMaterial({ map: egg, bumpMap: egg, bumpScale: 3, roughness: 1, metalness: 0, color: '#9a9aa2' }),
    pocket: new THREE.MeshBasicMaterial({ map: pocket, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    strap: new THREE.MeshStandardMaterial({ map: web, roughness: 0.85, metalness: 0 }),
    net: new THREE.MeshStandardMaterial({ map: net, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9 }),
    wall: new THREE.MeshStandardMaterial({ map: pluck, bumpMap: pluck, bumpScale: 1.2, roughness: 1, metalness: 0, color: '#5c5c64' }),
    fabric: new THREE.MeshStandardMaterial({ color: '#2f3d5a', roughness: 0.9, metalness: 0 }),
    canvas: new THREE.MeshStandardMaterial({ color: '#8a7a5c', roughness: 0.95, metalness: 0 }),
  };
  return foamMats;
}

/** BoxGeometry UV 를 실제 크기 기준으로 (tile m 마다 한 번 반복) — 큰 면에서 질감이 늘어나지 않게 */
function worldUV(g: THREE.BoxGeometry, w: number, h: number, d: number, tile = 0.16) {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // 면 순서: +x, -x, +y, -y, +z, -z (각 4정점)
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++)
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
    }
  uv.needsUpdate = true;
  return g;
}

/**
 * 케이스 생성. partSize = 부품의 홈 자세 경계 상자 크기(m).
 */
export function buildCase(kit: THREE.Object3D | null, partSize: THREE.Vector3, mats: MatLib, label: CaseLabel, shadows: boolean): TransportCase {
  const pack = packOrientation(partSize);
  const ps = pack.size;
  const maxDim = Math.max(ps.x, ps.y, ps.z);
  const kind: CaseKind = maxDim > 1.4 ? 'large' : ps.x / Math.max(0.05, ps.z) > 2.2 ? 'long' : maxDim <= 0.7 ? 'small' : 'standard';
  const pad = kind === 'small' ? 0.07 : 0.1;
  const wall = 0.045;
  const foamBottom = 0.06;
  const W = Math.max(0.62, ps.x + 2 * (pad + wall));
  const Dp = Math.max(0.46, ps.z + 2 * (pad + wall));
  const sink = ps.y * 0.6;
  const bodyH = Math.max(0.3, foamBottom + sink + wall);
  const lidH = Math.max(0.14, ps.y - sink + 0.07 + wall);
  const root = new THREE.Group();
  root.name = 'transport_case';
  const disp: (() => void)[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T) => (disp.push(() => g.dispose()), g);
  const shell = mats.get('case_shell');
  const metal = mats.get('case_metal');
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, p: THREE.Vector3) => {
    const o = new THREE.Mesh(g, m);
    o.position.copy(p);
    o.castShadow = shadows;
    o.receiveShadow = shadows;
    parent.add(o);
    return o;
  };
  const r = Math.min(0.035, W * 0.05);
  // 몸체 셸: 바닥 + 4면 (속이 빈 상자 → 내부 폼이 보인다)
  const body = new THREE.Group();
  root.add(body);
  mesh(geo(new RoundedBoxGeometry(W, wall, Dp, 2, r * 0.5)), shell, body, new THREE.Vector3(0, wall / 2, 0));
  for (const sz of [-1, 1]) mesh(geo(new RoundedBoxGeometry(W, bodyH, wall, 2, r * 0.5)), shell, body, new THREE.Vector3(0, bodyH / 2, (sz * (Dp - wall)) / 2));
  for (const sx of [-1, 1]) mesh(geo(new RoundedBoxGeometry(wall, bodyH, Dp, 2, r * 0.5)), shell, body, new THREE.Vector3((sx * (W - wall)) / 2, bodyH / 2, 0));
  // 몸체 둘레 금속 띠 (위 테두리 = 개스킷 레일). 반드시 '고리' — 꽉 찬 상자로 만들면 내부를 덮어 속이 통짜로 보인다
  const band = (parent: THREE.Object3D, y: number, h: number, grow: number, t: number) => {
    const w = W + grow;
    const d = Dp + grow;
    for (const sz of [-1, 1]) mesh(geo(new THREE.BoxGeometry(w, h, t)), metal, parent, new THREE.Vector3(0, y, (sz * (d - t)) / 2));
    for (const sx of [-1, 1]) mesh(geo(new THREE.BoxGeometry(t, h, d - 2 * t)), metal, parent, new THREE.Vector3((sx * (w - t)) / 2, y, 0));
  };
  band(body, bodyH - 0.011, 0.022, 0.006, wall + 0.006);
  band(body, bodyH * 0.42, 0.03, 0.004, 0.01);
  // 폼: 바닥 + 부품 둘레 벽 (부품 발자국 모양으로 파낸 공간)
  //  - 실제 크기 기준 격자 폼 질감, 포켓 안쪽 벽은 한 톤 어둡게(그늘), 바닥엔 접촉 그늘
  //  - 긴 변 가운데 손가락 홈(부품을 들어 올리는 파낸 자리)으로 폼 두께가 읽히게
  const iw = W - 2 * wall;
  const id = Dp - 2 * wall;
  const cx = ps.x + 0.02;
  const cz = ps.z + 0.02;
  const topY = bodyH - 0.012;
  const IM = interiorMats();
  // 면 순서 +x,-x,+y,-y,+z,-z → 포켓을 향하는 면만 어두운 벽 재질
  const foamBox = (w: number, h: number, d: number, p: THREE.Vector3, inner: number | null, parent: THREE.Object3D = body) => {
    const g = geo(worldUV(new THREE.BoxGeometry(w, h, d), w, h, d));
    const arr = [IM.pluck, IM.pluck, IM.pluck, IM.pluck, IM.pluck, IM.pluck];
    if (inner !== null) arr[inner] = IM.wall;
    return mesh(g, arr as unknown as THREE.Material, parent, p);
  };
  foamBox(iw, foamBottom, id, new THREE.Vector3(0, wall + foamBottom / 2, 0), null);
  const fh = topY - wall - foamBottom;
  const fy = wall + foamBottom + fh / 2;
  const sideW = (iw - cx) / 2;
  const sideD = (id - cz) / 2;
  if (fh > 0.01) {
    if (sideW > 0.005) for (const sx of [-1, 1]) foamBox(sideW, fh, id, new THREE.Vector3(sx * (cx / 2 + sideW / 2), fy, 0), sx > 0 ? 1 : 0);
    if (sideD > 0.005)
      for (const sz of [-1, 1]) {
        // 손가락 홈: 앞/뒤 폼 벽을 둘로 나누고 가운데를 반 높이만 채운다
        const notch = Math.min(0.09, cx * 0.25);
        const half = (cx - notch) / 2;
        const z = sz * (cz / 2 + sideD / 2);
        const inner = sz > 0 ? 5 : 4;
        for (const sx of [-1, 1]) foamBox(half, fh, sideD, new THREE.Vector3(sx * (notch / 2 + half / 2), fy, z), inner);
        const nh = fh * 0.45;
        foamBox(notch, nh, sideD, new THREE.Vector3(0, wall + foamBottom + nh / 2, z), inner);
      }
  }
  // 포켓 바닥 접촉 그늘
  const shade = new THREE.Mesh(geo(new THREE.PlaneGeometry(cx, cz)), IM.pocket);
  shade.rotation.x = -Math.PI / 2;
  shade.position.set(0, wall + foamBottom + 0.002, 0);
  shade.renderOrder = 1;
  body.add(shade);
  // 부속 수납: 남는 폼 띠 위에 볼트 파우치 + 공구 말이 (폼에 반쯤 파묻힘)
  const accW = Math.max(sideW, sideD);
  if (fh > 0.04 && accW > 0.055) {
    const along = sideW >= sideD;
    const off = along ? cx / 2 + sideW / 2 : cz / 2 + sideD / 2;
    const span = along ? id : cx;
    const pw = Math.min(accW * 0.7, 0.11);
    const pouch = new THREE.Group();
    const pb = mesh(geo(new RoundedBoxGeometry(pw, 0.035, Math.min(span * 0.3, 0.16), 2, 0.012)), IM.fabric, pouch, new THREE.Vector3(0, 0, 0));
    pb.castShadow = false;
    mesh(geo(new THREE.BoxGeometry(pw * 0.08, 0.004, Math.min(span * 0.3, 0.16) * 0.9)), metal, pouch, new THREE.Vector3(pw * 0.3, 0.018, 0));
    const roll = new THREE.Group();
    const rl = Math.min(span * 0.34, 0.2);
    const rr = Math.min(accW * 0.3, 0.026);
    const rm = mesh(geo(new THREE.CylinderGeometry(rr, rr, rl, 14)), IM.canvas, roll, new THREE.Vector3(0, 0, 0));
    rm.rotation.x = Math.PI / 2;
    for (const t of [-0.3, 0.3]) {
      const tie = mesh(geo(new THREE.CylinderGeometry(rr + 0.002, rr + 0.002, 0.012, 14)), IM.strap, roll, new THREE.Vector3(0, 0, t * rl));
      tie.rotation.x = Math.PI / 2;
    }
    const yTop = topY - 0.004;
    if (along) {
      pouch.position.set(-off, yTop, -span * 0.2);
      roll.position.set(off, yTop - rr * 0.2, span * 0.18);
    } else {
      pouch.rotation.y = Math.PI / 2;
      roll.rotation.y = Math.PI / 2;
      pouch.position.set(-span * 0.25, yTop, off);
      roll.position.set(span * 0.25, yTop - rr * 0.2, off);
    }
    body.add(pouch, roll);
  }
  // 뚜껑: 뒤쪽 위 모서리 경첩 기준 회전
  const lid = new THREE.Group();
  lid.position.set(0, bodyH, -Dp / 2);
  root.add(lid);
  const lidBody = new THREE.Group();
  lidBody.position.set(0, 0, Dp / 2);
  lid.add(lidBody);
  mesh(geo(new RoundedBoxGeometry(W, wall, Dp, 2, r * 0.5)), shell, lidBody, new THREE.Vector3(0, lidH - wall / 2, 0));
  for (const sz of [-1, 1]) mesh(geo(new RoundedBoxGeometry(W, lidH, wall, 2, r * 0.5)), shell, lidBody, new THREE.Vector3(0, lidH / 2, (sz * (Dp - wall)) / 2));
  for (const sx of [-1, 1]) mesh(geo(new RoundedBoxGeometry(wall, lidH, Dp, 2, r * 0.5)), shell, lidBody, new THREE.Vector3((sx * (W - wall)) / 2, lidH / 2, 0));
  // 뚜껑 안: 계란판 폼 + 그물 주머니(조립 안내 카드)
  {
    const g = geo(worldUV(new THREE.BoxGeometry(iw, 0.04, id), iw, 0.04, id, 0.12));
    mesh(g, IM.egg, lidBody, new THREE.Vector3(0, lidH - wall - 0.02, 0));
    const nw = Math.min(iw * 0.55, 0.34);
    const nd = Math.min(id * 0.5, 0.22);
    const y0 = lidH - wall - 0.04;
    const cc = document.createElement('canvas');
    cc.width = 256;
    cc.height = 168;
    const cg = cc.getContext('2d') as CanvasRenderingContext2D;
    cg.fillStyle = '#efe6d2';
    cg.fillRect(0, 0, 256, 168);
    cg.fillStyle = '#c0573a';
    cg.fillRect(0, 0, 256, 30);
    cg.fillStyle = '#fff7ea';
    cg.font = '800 18px "Pretendard", system-ui, sans-serif';
    cg.fillText(`${label.no} 조립 안내`, 12, 21);
    cg.fillStyle = '#3a2a1e';
    cg.font = '600 15px "Pretendard", system-ui, sans-serif';
    cg.fillText(label.name.length > 14 ? `${label.name.slice(0, 14)}…` : label.name, 12, 56);
    cg.strokeStyle = '#6b5441';
    cg.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      cg.strokeRect(12 + i * 80, 70, 68, 56);
      cg.beginPath();
      cg.moveTo(20 + i * 80, 112);
      cg.lineTo(46 + i * 80, 84);
      cg.lineTo(72 + i * 80, 112);
      cg.stroke();
      cg.fillText(`${i + 1}`, 16 + i * 80, 156);
    }
    const ctex = new THREE.CanvasTexture(cc);
    ctex.colorSpace = THREE.SRGBColorSpace;
    const cmat = new THREE.MeshStandardMaterial({ map: ctex, roughness: 0.8 });
    disp.push(() => {
      ctex.dispose();
      cmat.dispose();
    });
    const card = new THREE.Mesh(geo(new THREE.PlaneGeometry(nw * 0.7, nw * 0.7 * (168 / 256))), cmat);
    card.rotation.set(Math.PI / 2, 0, Math.PI);
    card.position.set(-nw * 0.1, y0 - 0.003, 0);
    lidBody.add(card);
    const net = new THREE.Mesh(geo(new THREE.PlaneGeometry(nw, nd)), IM.net);
    net.rotation.x = Math.PI / 2;
    net.position.set(0, y0 - 0.008, 0);
    lidBody.add(net);
    // 그물 테두리 (탄성 밴드)
    for (const sz of [-1, 1]) mesh(geo(new THREE.BoxGeometry(nw, 0.008, 0.012)), IM.strap, lidBody, new THREE.Vector3(0, y0 - 0.006, (sz * nd) / 2));
  }
  band(lidBody, 0.01, 0.02, 0.006, wall + 0.006);
  // 뚜껑 위 보강 리브 (긴/대형 케이스)
  const ribs = kind === 'large' ? 3 : kind === 'long' ? 2 : 1;
  for (let i = 0; i < ribs; i++) {
    const x = ribs === 1 ? 0 : -W * 0.3 + (W * 0.6 * i) / (ribs - 1);
    mesh(geo(new THREE.BoxGeometry(0.05, 0.018, Dp - 0.08)), metal, lidBody, new THREE.Vector3(x, lidH + 0.008, 0));
  }

  // ── 키트 부속 ──
  const find = (name: string) => kit?.getObjectByName(name) ?? null;
  const clone = (name: string) => {
    const src = find(name);
    if (!src) return null;
    const c = src.clone(true);
    c.position.set(0, 0, 0);
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const n = (m.material as THREE.Material).name;
        m.material = mats.get(n);
        m.castShadow = shadows;
      }
    });
    return c;
  };
  // 모서리 캡 (원점 = 꼭짓점, 안쪽이 +X·+Y(three)·-Z(three)) → 음수 스케일로 8모서리에 맞춘다
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const b = clone('CASE_corner');
      if (b) {
        b.position.set((sx * W) / 2, 0, (sz * Dp) / 2);
        b.scale.set(-sx, 1, sz);
        body.add(b);
      }
      const t = clone('CASE_corner');
      if (t) {
        t.position.set((sx * W) / 2, lidH, (sz * Dp) / 2 - 0);
        t.scale.set(-sx, -1, sz);
        lidBody.add(t);
      }
      const f = clone('CASE_foot');
      if (f) {
        f.position.set(sx * (W / 2 - 0.09), -0.045, sz * (Dp / 2 - 0.09));
        f.scale.setScalar(kind === 'large' ? 1.4 : 1);
        body.add(f);
      }
    }
  root.position.y = 0;
  // 레일: 앞뒤 아래 모서리
  for (const sz of [-1, 1]) {
    const rl = clone('CASE_rail');
    if (rl) {
      rl.position.set(-W / 2 + 0.07, 0, (sz * Dp) / 2);
      rl.scale.set(W - 0.14, 1, sz);
      body.add(rl);
    }
  }
  // 래치 (앞면 이음선) — 개수는 폭에 비례, 잠금은 바깥쪽부터 순서대로
  const nLatch = kind === 'large' ? 4 : W > 1.0 ? 3 : 2;
  const latches: TransportCase['latches'] = [];
  for (let i = 0; i < nLatch; i++) {
    const x = -W * 0.36 + (W * 0.72 * i) / (nLatch - 1);
    const l = clone('CASE_latch');
    if (!l) continue;
    l.position.set(x, bodyH, Dp / 2);
    l.rotation.y = Math.PI; // 키트의 바깥(-Z) → 앞(+Z)
    body.add(l);
    const lever = l.getObjectByName('CASE_latch__lever');
    if (lever) {
      const ax = bl2three(lever.userData.axis ?? [1, 0, 0]).normalize();
      const open = ((lever.userData.open ?? -95) * Math.PI) / 180;
      latches.push({ lever, rest: lever.quaternion.clone(), axis: ax, open, world: () => lever.getWorldPosition(new THREE.Vector3()) });
    }
  }
  // 경첩 (뒤)
  for (const x of kind === 'small' ? [0] : [-W * 0.3, W * 0.3]) {
    const h = clone('CASE_hinge');
    if (h) {
      h.position.set(x, bodyH, -Dp / 2 - 0.012);
      body.add(h);
    }
  }
  // 손잡이: 소형 = 뚜껑 위, 그 외 = 양 끝면
  const handles: THREE.Object3D[] = [];
  if (kind === 'small') {
    const h = clone('CASE_handle');
    if (h) {
      h.position.set(0, lidH + 0.004, 0);
      h.rotation.x = -Math.PI / 2;
      lidBody.add(h);
      handles.push(h);
    }
  } else {
    for (const sx of [-1, 1]) {
      const h = clone('CASE_handle');
      if (h) {
        h.position.set((sx * W) / 2 + sx * 0.002, bodyH * 0.62, 0);
        h.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
        body.add(h);
        handles.push(h);
      }
    }
  }
  // 명판 + 각인 라벨 (앞면)
  const stamp = clone('CASE_stamp');
  const plateY = bodyH * 0.42 + 0.02 > bodyH - 0.12 ? bodyH * 0.5 : bodyH * 0.42 - 0.09;
  const plateW = Math.min(0.42, W * 0.5);
  if (stamp) {
    stamp.position.set(0, Math.max(0.1, plateY), Dp / 2);
    stamp.rotation.y = Math.PI;
    stamp.scale.setScalar(plateW / 0.32);
    body.add(stamp);
  }
  const lc = document.createElement('canvas');
  lc.width = 640;
  lc.height = 200;
  drawLabel(lc, label);
  const tex = new THREE.CanvasTexture(lc);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const lm = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.35, roughness: 0.45 });
  disp.push(() => {
    tex.dispose();
    lm.dispose();
  });
  const lg = geo(new THREE.PlaneGeometry(plateW * 0.94, plateW * 0.94 * (200 / 640)));
  const lmesh = new THREE.Mesh(lg, lm);
  lmesh.position.set(0, Math.max(0.1, plateY), Dp / 2 + 0.008);
  body.add(lmesh);
  // 뚜껑 위 이니셜 각인 (작은 금속판)
  const tc = document.createElement('canvas');
  tc.width = 256;
  tc.height = 96;
  const tg = tc.getContext('2d') as CanvasRenderingContext2D;
  tg.fillStyle = '#b9ae98';
  tg.fillRect(0, 0, 256, 96);
  tg.fillStyle = '#4a3626';
  tg.font = '800 54px "Pretendard", system-ui, sans-serif';
  tg.textAlign = 'center';
  tg.fillText(`${label.initials[0]}·${label.initials[1]}`, 128, 68);
  const ttex = new THREE.CanvasTexture(tc);
  ttex.colorSpace = THREE.SRGBColorSpace;
  const tmat = new THREE.MeshStandardMaterial({ map: ttex, metalness: 0.6, roughness: 0.35 });
  disp.push(() => {
    ttex.dispose();
    tmat.dispose();
  });
  const tw = Math.min(0.24, W * 0.25);
  const tmesh = new THREE.Mesh(geo(new THREE.PlaneGeometry(tw, tw * 0.375)), tmat);
  tmesh.rotation.x = -Math.PI / 2;
  tmesh.position.set(kind === 'small' ? 0 : W * 0.18, lidH + 0.019, kind === 'small' ? Dp * 0.3 : 0);
  lidBody.add(tmesh);

  // 부품 자리: 폼에 60% 잠기도록
  const cargo = new THREE.Group();
  cargo.name = 'case_cargo';
  root.add(cargo);
  const seat = new THREE.Vector3(0, wall + foamBottom + ps.y / 2 + 0.004, 0);

  // 고정 벨트 2줄: 뒤 폼 위 고정점에서 부품 위로 넘어와 앞 버클에 채운다 (뒤 경첩 기준 회전)
  const partTop = seat.y + ps.y / 2 + 0.008;
  const rise = Math.max(0.01, partTop - topY);
  const strapLen = cz + 0.02;
  const straps: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const x = sx * Math.min(cx * 0.28, 0.35);
    // 뒤 고정 다리 (항상 보임)
    mesh(geo(new THREE.BoxGeometry(0.042, rise, 0.004)), IM.strap, body, new THREE.Vector3(x, topY + rise / 2, -cz / 2 - 0.004));
    mesh(geo(new THREE.BoxGeometry(0.05, 0.01, 0.03)), metal, body, new THREE.Vector3(x, topY + 0.004, -cz / 2 - 0.016));
    const sg = new THREE.Group();
    sg.position.set(x, partTop, -cz / 2 - 0.004);
    body.add(sg);
    mesh(geo(new THREE.BoxGeometry(0.042, 0.004, strapLen)), IM.strap, sg, new THREE.Vector3(0, 0, strapLen / 2));
    mesh(geo(new THREE.BoxGeometry(0.042, rise, 0.004)), IM.strap, sg, new THREE.Vector3(0, -rise / 2, strapLen));
    // 버클 (앞 폼 위)
    mesh(geo(new THREE.BoxGeometry(0.056, 0.012, 0.034)), metal, sg, new THREE.Vector3(0, -rise + 0.006, strapLen + 0.012));
    mesh(geo(new THREE.BoxGeometry(0.046, 0.006, 0.02)), mats.get('warn'), sg, new THREE.Vector3(0, -rise + 0.014, strapLen + 0.012));
    straps.push(sg);
  }
  const setStraps = (k: number) => {
    const kk = Math.min(1, Math.max(0, k));
    for (const sg of straps) {
      // 풀림: 뒤로 젖혀 열린 뚜껑 쪽으로 늘어짐
      sg.rotation.x = -(1 - kk) * ((112 * Math.PI) / 180);
    }
  };
  setStraps(0);

  const q = new THREE.Quaternion();
  const tc_ = {
    root,
    cargo,
    packQuat: pack.quat,
    lid,
    latches,
    handles,
    kind,
    outer: new THREE.Vector3(W, bodyH + lidH, Dp),
    bodyH,
    lidH,
    seat,
    setLid(k: number) {
      lid.rotation.x = (-110 * Math.PI * k) / 180;
    },
    setStraps,
    setLatch(i: number, k: number) {
      const l = latches[i];
      if (!l) return;
      l.lever.quaternion.copy(l.rest).multiply(q.setFromAxisAngle(l.axis, l.open * k));
    },
    contains(obj: THREE.Object3D) {
      root.updateWorldMatrix(true, true);
      const inv = root.matrixWorld.clone().invert();
      const bb = new THREE.Box3();
      obj.updateWorldMatrix(true, true);
      obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.visible || !m.geometry) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const b = (m.geometry.boundingBox as THREE.Box3).clone().applyMatrix4(m.matrixWorld).applyMatrix4(inv);
        bb.union(b);
      });
      const inner = new THREE.Box3(new THREE.Vector3(-W / 2 + wall, wall, -Dp / 2 + wall), new THREE.Vector3(W / 2 - wall, bodyH + lidH - wall, Dp / 2 - wall));
      const over = Math.max(0, inner.min.x - bb.min.x, inner.min.y - bb.min.y, inner.min.z - bb.min.z, bb.max.x - inner.max.x, bb.max.y - inner.max.y, bb.max.z - inner.max.z);
      return { ok: over < 0.005, over };
    },
    dispose() {
      root.removeFromParent();
      for (const d of disp) d();
    },
  };
  return tc_;
}

/**
 * 천장 호이스트: 천장(높이 7m)에서 내려오는 케이블 + 훅 블록 + 스프레더 바 + 슬링 4가닥.
 * attach(target, box) 로 대상 위에 매달고, 매 프레임 sync() 로 케이블 길이를 맞춘다.
 */
export class Hoist {
  readonly group = new THREE.Group();
  private cable: THREE.Mesh;
  private block: THREE.Group;
  private slings: THREE.Mesh[] = [];
  private hooks: THREE.Mesh[] = [];
  private mats: THREE.Material[];
  private geos: THREE.BufferGeometry[] = [];
  private ceiling = 7.2;
  /** 대상(로컬 기준 상단 슬링 고정점) */
  private target: THREE.Object3D | null = null;
  private anchors: THREE.Vector3[] = [];
  private top = new THREE.Vector3();
  /** 0 = 감김(위로), 1 = 걸림 */
  slack = 1;

  constructor(mats: MatLib) {
    const steel = mats.get('steel_dark');
    const warn = mats.get('warn');
    const chrome = mats.get('chrome');
    this.mats = [];
    const cg = new THREE.CylinderGeometry(0.012, 0.012, 1, 8);
    cg.translate(0, -0.5, 0);
    this.geos.push(cg);
    this.cable = new THREE.Mesh(cg, steel);
    this.group.add(this.cable);
    this.block = new THREE.Group();
    const bg = new THREE.BoxGeometry(0.22, 0.26, 0.14);
    const hg = new THREE.TorusGeometry(0.06, 0.016, 8, 16, Math.PI * 1.4);
    const sg = new THREE.BoxGeometry(1, 0.05, 0.06);
    this.geos.push(bg, hg, sg);
    const b = new THREE.Mesh(bg, warn);
    b.position.y = 0.13;
    this.block.add(b);
    // 도르래 + 측판 + 하중 표시판
    const shg = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 20);
    const pg = new THREE.BoxGeometry(0.012, 0.2, 0.17);
    const lgp = new THREE.BoxGeometry(0.1, 0.05, 0.002);
    this.geos.push(shg, pg, lgp);
    const sheave = new THREE.Mesh(shg, chrome);
    sheave.rotation.x = Math.PI / 2;
    sheave.position.y = 0.27;
    this.block.add(sheave);
    for (const sx of [-1, 1]) {
      const pl = new THREE.Mesh(pg, steel);
      pl.position.set(sx * 0.116, 0.15, 0);
      this.block.add(pl);
    }
    const tag = new THREE.Mesh(lgp, chrome);
    tag.position.set(0, 0.16, 0.071);
    this.block.add(tag);
    const hook = new THREE.Mesh(hg, chrome);
    hook.position.y = -0.04;
    hook.rotation.z = Math.PI * 0.8;
    this.block.add(hook);
    const spreader = new THREE.Mesh(sg, steel);
    spreader.name = 'spreader';
    spreader.position.y = -0.14;
    this.block.add(spreader);
    this.group.add(this.block);
    const lg = new THREE.CylinderGeometry(0.008, 0.008, 1, 6);
    lg.translate(0, -0.5, 0);
    this.geos.push(lg);
    const kg = new THREE.TorusGeometry(0.022, 0.006, 6, 12, Math.PI * 1.5);
    this.geos.push(kg);
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Mesh(lg, mats.get('warn'));
      this.slings.push(s);
      this.group.add(s);
      const k = new THREE.Mesh(kg, chrome);
      this.hooks.push(k);
      this.group.add(k);
    }
    this.group.visible = false;
  }

  /** box = 대상 로컬 경계 상자. 슬링은 상단 네 모서리 안쪽에 건다 */
  attach(target: THREE.Object3D, box: THREE.Box3) {
    this.target = target;
    const s = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const y = box.max.y;
    this.anchors = [
      new THREE.Vector3(c.x - s.x * 0.36, y, c.z - s.z * 0.36),
      new THREE.Vector3(c.x + s.x * 0.36, y, c.z - s.z * 0.36),
      new THREE.Vector3(c.x + s.x * 0.36, y, c.z + s.z * 0.36),
      new THREE.Vector3(c.x - s.x * 0.36, y, c.z + s.z * 0.36),
    ];
    this.top.set(c.x, y + Math.max(0.35, Math.max(s.x, s.z) * 0.45), c.z);
    const spreader = this.block.getObjectByName('spreader') as THREE.Mesh;
    spreader.scale.x = Math.max(0.3, s.x * 0.75);
    this.group.visible = true;
    this.sync();
  }

  detach() {
    this.target = null;
  }

  private seg(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
    const d = b.clone().sub(a);
    const len = Math.max(0.001, d.length());
    m.position.copy(a);
    m.scale.set(1, len, 1);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize());
  }

  /** 슬링 i: 스프레더 끝 → end, 끝에 훅 */
  private sling(i: number, a: THREE.Vector3, end: THREE.Vector3, hooked: boolean) {
    this.seg(this.slings[i], a, end);
    const k = this.hooks[i];
    k.position.copy(end).setY(end.y - (hooked ? 0 : 0.02));
    k.rotation.set(0, (i * Math.PI) / 2, hooked ? Math.PI * 0.75 : Math.PI * 0.25);
  }

  /** 늘어진 슬링 끝: 스프레더 양 끝 아래로 거의 수직 (삼각대처럼 벌어지지 않게) */
  private dangle(sp: THREE.Vector3, i: number) {
    const half = Math.max(0.15, (this.block.getObjectByName('spreader') as THREE.Mesh).scale.x / 2 - 0.02);
    return sp.clone().add(new THREE.Vector3((i % 3 ? 1 : -1) * half, -0.32, (i < 2 ? -1 : 1) * 0.02));
  }

  /** 스프레더 끝 고정점 */
  private eye(sp: THREE.Vector3, i: number) {
    const half = Math.max(0.15, (this.block.getObjectByName('spreader') as THREE.Mesh).scale.x / 2 - 0.02);
    return sp.clone().add(new THREE.Vector3((i % 3 ? 1 : -1) * half, 0, (i < 2 ? -1 : 1) * 0.02));
  }

  /** 매 프레임: 대상 위치에 맞춰 블록·케이블·슬링 갱신 */
  sync() {
    if (!this.target) return;
    this.target.updateWorldMatrix(true, false);
    const mw = this.target.matrixWorld;
    const topW = this.top.clone().applyMatrix4(mw);
    // 블록은 항상 수직으로 매달림 (회전하지 않음)
    const lift = (1 - this.slack) * 0.6;
    this.block.position.copy(topW).setY(topW.y + lift);
    this.seg(this.cable, new THREE.Vector3(topW.x, this.ceiling, topW.z), this.block.position.clone().setY(this.block.position.y + 0.26));
    const sp = this.block.position.clone().setY(this.block.position.y - 0.14);
    this.anchors.forEach((a, i) => {
      const aw = a.clone().applyMatrix4(mw);
      // 감기는 중엔 슬링이 대상에서 떨어져 위로 따라 올라간다
      const end = this.slack >= 0.999 ? aw : aw.clone().lerp(this.dangle(sp, i), 1 - this.slack);
      this.sling(i, this.eye(sp, i), end, this.slack >= 0.999);
    });
  }

  /** 대상 없이 위치만 (감아 올리기) */
  hangAt(p: THREE.Vector3) {
    this.block.position.copy(p);
    this.seg(this.cable, new THREE.Vector3(p.x, this.ceiling, p.z), p.clone().setY(p.y + 0.26));
    const sp = p.clone().setY(p.y - 0.14);
    this.slings.forEach((_, i) => this.sling(i, this.eye(sp, i), this.dangle(sp, i), false));
  }

  get blockPos() {
    return this.block.position;
  }

  dispose() {
    this.group.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
