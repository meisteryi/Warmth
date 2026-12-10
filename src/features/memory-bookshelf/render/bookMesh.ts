/**
 * 한 권의 책 3D 오브젝트
 * 로컬 좌표: 원점 = 책 바닥 중심, X = 두께(앞표지가 +X), Y = 위, Z = 폭(책등이 +Z)
 * 구성: 둥근 책등(제본 마디 돌기 포함) · 앞/뒤 표지판(둥근 모서리, 앞표지는 경첩 피벗) · 오목한 종이 단면 · 책갈피 · 황동 모서리
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BookDesign } from '../designs';
import { DESIGN_BY_ID } from '../designs';
import type { BookModel } from '../types';
import { bookDepthOf } from '../layout';
import { perfAcc } from '../perf';
import { bandPositions, type CoverTitle, type SpineInfo } from './patterns';
import {
  makeCoverSurface,
  makeBackSurface,
  makeSpineSurface,
  getNormalTile,
  getEdgeTexture,
  makeEndpaper,
  makeTitlePage,
  coverBaseSpec,
  spineBaseSpec,
  type SurfaceTex,
  type TitlePageInfo,
} from './textures';
import type { BaseSpec } from './basePaint';

export const BOARD_T = 0.0045;
const SQUARE = 0.004;
const SHELL_T = 0.003;

export interface BookDims {
  T: number;
  H: number;
  D: number;
  sag: number;
  zs: number;
  R: number;
  alpha: number;
  cz: number;
}

export function bookDims(b: Pick<BookModel, 'thickness' | 'height' | 'designId'>): BookDims {
  const T = b.thickness;
  const H = b.height;
  const D = bookDepthOf(b);
  const sag = Math.min(0.24 * T, 0.022);
  const R = (T * T) / 4 / (2 * sag) + sag / 2;
  const alpha = Math.asin(Math.min(1, T / 2 / R));
  const cz = D / 2 - R;
  const zs = D / 2 - sag;
  return { T, H, D, sag, zs, R, alpha, cz };
}

// ── 공용 재질 라이브러리 ───────────────────────────────────
export class BookAssets {
  private mats = new Map<string, THREE.Material>();
  private surfaces = new Map<string, SurfaceTex>();
  private normals = new Map<string, THREE.Texture>();
  envIntensity = 1;
  textureBytes = 0;

  normal(kind: 'leather' | 'cloth' | 'paper', rx: number, ry: number): THREE.Texture {
    const key = `${kind}:${rx.toFixed(1)}:${ry.toFixed(1)}`;
    let t = this.normals.get(key);
    if (!t) {
      t = getNormalTile(kind).clone();
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.needsUpdate = true;
      this.normals.set(key, t);
    }
    return t;
  }

  surfaceMaterial(tex: SurfaceTex, d: BookDesign, part: 'cover' | 'spine'): THREE.MeshStandardMaterial {
    const kind = part === 'spine' ? d.spine : d.cover === 'leather' ? 'leather' : d.cover === 'marbled' ? 'paper' : 'cloth';
    const isCloth = kind === 'cloth';
    const m = new THREE.MeshStandardMaterial({
      map: tex.map,
      roughnessMap: tex.orm,
      metalnessMap: tex.orm,
      roughness: 1,
      metalness: 1,
      normalMap: this.normal(kind, isCloth ? 9 : kind === 'leather' ? 2.5 : 1.5, isCloth ? 13 : kind === 'leather' ? 3.5 : 2),
      normalScale: new THREE.Vector2(isCloth ? 0.55 : kind === 'leather' ? 0.45 : 0.15, isCloth ? 0.55 : kind === 'leather' ? 0.45 : 0.15),
      envMapIntensity: this.envIntensity,
    });
    return m;
  }

  hasSharedCover(d: BookDesign) {
    return this.mats.has(`front:${d.id}`);
  }

  /** 디자인별 공용 앞·뒤 표지 (선반에서는 표지가 거의 보이지 않으므로 낮은 해상도) */
  sharedCover(d: BookDesign, which: 'front' | 'back'): THREE.MeshStandardMaterial {
    const key = `${which}:${d.id}`;
    let m = this.mats.get(key) as THREE.MeshStandardMaterial | undefined;
    if (!m) {
      const tex = perfAcc('tex.sharedCover', () => (which === 'front' ? makeCoverSurface(d, null, 160, 0.37) : makeBackSurface(d, 160, 0.61)));
      this.surfaces.set(key, tex);
      this.textureBytes += tex.bytes;
      m = this.surfaceMaterial(tex, d, 'cover');
      this.mats.set(key, m);
    }
    return m;
  }

  pageMaterial(d: BookDesign): THREE.MeshStandardMaterial {
    const key = `page:${d.edge}:${d.edge === 'marbled' ? d.id : ''}`;
    let m = this.mats.get(key) as THREE.MeshStandardMaterial | undefined;
    if (!m) {
      const metal = d.edge === 'gilt' || d.edge === 'silver';
      const tex = getEdgeTexture(d.edge, d).clone();
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(14, 6);
      tex.needsUpdate = true;
      m = new THREE.MeshStandardMaterial({ map: tex, roughness: metal ? 0.5 : 0.92, metalness: metal ? 0.65 : 0, envMapIntensity: this.envIntensity });
      this.mats.set(key, m);
    }
    return m;
  }

  basic(key: string, make: () => THREE.Material): THREE.Material {
    let m = this.mats.get(key);
    if (!m) {
      m = make();
      this.mats.set(key, m);
    }
    return m;
  }

  brass(): THREE.MeshStandardMaterial {
    return this.basic('brass', () => new THREE.MeshStandardMaterial({ color: '#9C7636', metalness: 1, roughness: 0.42, envMapIntensity: this.envIntensity })) as THREE.MeshStandardMaterial;
  }

  ribbon(color: string): THREE.MeshStandardMaterial {
    return this.basic(`ribbon:${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, side: THREE.DoubleSide, envMapIntensity: this.envIntensity * 0.6 })) as THREE.MeshStandardMaterial;
  }

  dispose() {
    for (const m of this.mats.values()) {
      const sm = m as THREE.MeshStandardMaterial;
      if (sm.map && sm.map !== undefined && !this.isSurfaceTex(sm.map)) sm.map.dispose();
      m.dispose();
    }
    this.mats.clear();
    for (const s of this.surfaces.values()) s.dispose();
    this.surfaces.clear();
    for (const t of this.normals.values()) t.dispose();
    this.normals.clear();
    this.textureBytes = 0;
  }

  private isSurfaceTex(t: THREE.Texture) {
    for (const s of this.surfaces.values()) if (s.map === t || s.orm === t) return true;
    return false;
  }
}

// ── 지오메트리 ─────────────────────────────────────────────
/** 둥근 책등: 바깥 곡면(+제본 마디 돌기) · 안쪽 곡면 · 위아래 테두리 */
export function spineGeometry(dm: BookDims, bands: number[]): THREE.BufferGeometry {
  const nu = 12;
  const nv = 96;
  const { H, R, alpha, cz } = dm;
  const bandH = 0.0075;
  const bandOut = Math.min(0.0055, dm.T * 0.08);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const bump = (yv: number, u: number) => {
    let k = 0;
    for (const b of bands) {
      const yb = (1 - b) * H; // 텍스처는 위=0, 지오메트리는 아래=0
      const dd = Math.abs(yv - yb);
      if (dd < bandH) k = Math.max(k, Math.cos((dd / bandH) * (Math.PI / 2)));
    }
    return k * bandOut * Math.pow(Math.sin(Math.PI * u), 0.35);
  };
  // 바깥면
  for (let j = 0; j <= nv; j++) {
    const v = j / nv;
    const y = v * H;
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      const th = -alpha + u * 2 * alpha;
      const r = R + bump(y, u);
      pos.push(r * Math.sin(th), y, cz + r * Math.cos(th));
      uv.push(u, v);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + 1;
      const c = a + nu + 1;
      const d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const outer = new THREE.BufferGeometry();
  outer.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  outer.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  outer.setIndex(idx);
  outer.computeVertexNormals();

  // 안쪽 곡면 + 위/아래 테두리 (책등 두께가 보이도록, 바탕색 영역 UV)
  const ip: number[] = [];
  const iuv: number[] = [];
  const ii: number[] = [];
  const ri = R - SHELL_T;
  const ring = (y: number) => {
    const o: number[][] = [];
    const n: number[][] = [];
    for (let i = 0; i <= nu; i++) {
      const th = -alpha + (i / nu) * 2 * alpha;
      o.push([R * Math.sin(th), y, cz + R * Math.cos(th)]);
      n.push([ri * Math.sin(th), y, cz + ri * Math.cos(th)]);
    }
    return { o, n };
  };
  const push = (p: number[]) => {
    ip.push(p[0], p[1], p[2]);
    iuv.push(0.5, 0.004);
    return ip.length / 3 - 1;
  };
  for (const [y, flip] of [
    [0, true],
    [H, false],
  ] as [number, boolean][]) {
    const { o, n } = ring(y);
    for (let i = 0; i < nu; i++) {
      const a = push(o[i]);
      const b = push(o[i + 1]);
      const c = push(n[i]);
      const d = push(n[i + 1]);
      if (flip) ii.push(a, b, c, b, d, c);
      else ii.push(a, c, b, b, c, d);
    }
  }
  // 안쪽 곡면
  const base = ip.length / 3;
  for (let j = 0; j <= 1; j++) {
    for (let i = 0; i <= nu; i++) {
      const th = -alpha + (i / nu) * 2 * alpha;
      ip.push(ri * Math.sin(th), j * H, cz + ri * Math.cos(th));
      iuv.push(0.5, 0.004);
    }
  }
  for (let i = 0; i < nu; i++) {
    const a = base + i;
    const b = a + 1;
    const c = a + nu + 1;
    const d = c + 1;
    ii.push(a, c, b, b, c, d);
  }
  const inner = new THREE.BufferGeometry();
  inner.setAttribute('position', new THREE.Float32BufferAttribute(ip, 3));
  inner.setAttribute('uv', new THREE.Float32BufferAttribute(iuv, 2));
  inner.setIndex(ii);
  inner.computeVertexNormals();
  const merged = mergeGeometries([outer, inner]);
  outer.dispose();
  inner.dispose();
  return merged;
}

/** 표지판: 앞쪽(책 배) 모서리를 둥글린 판. side=+1 앞표지, −1 뒤표지 */
export function boardGeometry(dm: BookDims, d: BookDesign, side: 1 | -1): THREE.BufferGeometry {
  const { H, D, zs, T } = dm;
  const r = d.corners === 'rounded' ? 0.014 : 0.0025;
  const sx0 = -zs; // 책등 쪽
  const sx1 = D / 2; // 책 배 쪽
  const shape = new THREE.Shape();
  shape.moveTo(sx0, 0);
  shape.lineTo(sx1 - r, 0);
  shape.quadraticCurveTo(sx1, 0, sx1, r);
  shape.lineTo(sx1, H - r);
  shape.quadraticCurveTo(sx1, H, sx1 - r, H);
  shape.lineTo(sx0, H);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: BOARD_T - 0.0016,
    bevelEnabled: true,
    bevelThickness: 0.0008,
    bevelSize: 0.0009,
    bevelSegments: 2,
    curveSegments: 6,
  });
  g.rotateY(Math.PI / 2); // 압출 방향 → +X, shape x → −Z
  g.translate(side > 0 ? T / 2 - BOARD_T + 0.0008 : -T / 2 + 0.0008, 0, 0);
  // UV: 앞표지는 책등 쪽이 u=0, 뒤표지는 u=1
  const p = g.getAttribute('position');
  const uvA = g.getAttribute('uv');
  const span = zs + D / 2;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const y = p.getY(i);
    let u = (zs - z) / span;
    if (side < 0) u = 1 - u;
    uvA.setXY(i, Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, y / H)));
  }
  uvA.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/** 종이 단면: 책등 쪽은 볼록, 책 배 쪽은 오목한 단면을 높이 방향으로 압출 */
export function pageBlockGeometry(dm: BookDims): THREE.BufferGeometry {
  const { T, H, D, zs, sag } = dm;
  const xh = T / 2 - BOARD_T - 0.0004;
  const zf = -D / 2 + SQUARE;
  const zb = zs - 0.001;
  const sf = sag * 0.75;
  // shape 좌표 (x, −z)
  const s = new THREE.Shape();
  s.moveTo(-xh, -zf);
  s.quadraticCurveTo(0, -(zf + sf * 2), xh, -zf); // 오목한 책 배
  s.lineTo(xh, -zb);
  s.quadraticCurveTo(0, -(zb + (sag - SHELL_T) * 1.6), -xh, -zb); // 볼록한 책등 쪽
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: H - SQUARE * 2, bevelEnabled: false, curveSegments: 10 });
  g.rotateX(-Math.PI / 2); // 압출 → +Y, shape y → −z
  g.translate(0, SQUARE, 0);
  // 단면 결 UV: u = x(두께 방향) — 페이지 선이 표지와 평행하게
  const p = g.getAttribute('position');
  const uvA = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uvA.setXY(i, p.getX(i) * 6 + 0.5, (p.getY(i) + p.getZ(i)) * 2);
  uvA.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/**
 * 황동 모서리 쇠: 표지판의 책 배 쪽 위/아래 모서리를 감싸는 삼각 캡.
 * side=+1 앞표지(앞표지 메시의 자식으로 붙여 표지와 함께 열린다), −1 뒤표지.
 */
function cornerGeometry(dm: BookDims, side: 1 | -1): THREE.BufferGeometry {
  const { T, H, D } = dm;
  const leg = Math.min(0.032, D * 0.16);
  const over = 0.0011; // 표지판 가장자리를 살짝 덮도록
  const parts: THREE.BufferGeometry[] = [];
  // shape 좌표: x = −z(책 배가 +), y = 높이
  const xe = D / 2 + over;
  for (const top of [false, true]) {
    const y0 = top ? H + over : -over;
    const dy = top ? -1 : 1;
    const sh = new THREE.Shape();
    sh.moveTo(xe, y0);
    sh.lineTo(xe - leg, y0);
    sh.quadraticCurveTo(xe - leg * 0.42, y0 + dy * leg * 0.42, xe, y0 + dy * leg);
    sh.closePath();
    const depth = BOARD_T + 0.0016;
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.0004, bevelSize: 0.0005, bevelSegments: 1, curveSegments: 5 });
    g.rotateY(Math.PI / 2); // 압출 → +X, shape x → −Z
    g.translate(side > 0 ? T / 2 - BOARD_T - 0.0002 : -T / 2 - 0.0014, 0, 0);
    parts.push(g);
  }
  const m = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  m.computeVertexNormals();
  return m;
}

function ribbonGeometry(dm: BookDims, hanging: boolean): THREE.BufferGeometry {
  const w = 0.0085;
  const pts: THREE.Vector3[] = [];
  const x = -dm.T * 0.12;
  if (!hanging) {
    // 선반 위에 앞으로 살짝 빠져나온 꼬리
    const z0 = dm.zs - 0.03;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(new THREE.Vector3(x + Math.sin(t * 2.2) * 0.004, 0.0012 + (1 - t) * 0.0015, z0 + t * (dm.D / 2 - z0 + 0.034)));
    }
  } else {
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(new THREE.Vector3(x, SQUARE - t * 0.07, dm.zs - 0.03 + Math.sin(t * 1.4) * 0.012));
    }
  }
  const pos: number[] = [];
  const idx: number[] = [];
  pts.forEach((p, i) => {
    const notch = i === pts.length - 1 ? 0.006 : 0;
    pos.push(p.x - w / 2, p.y + (hanging ? 0 : 0), p.z - (hanging ? 0 : notch));
    pos.push(p.x + w / 2, p.y, p.z - (hanging ? 0 : notch));
    if (i === pts.length - 1 && hanging) {
      pos[pos.length - 5] += 0.006;
      pos[pos.length - 2] += 0.006;
    }
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  // 제비꼬리: 마지막 두 점 사이 가운데를 안으로
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * 펼쳐 읽을 때 두 종이 묶음 두께: 실제 두께 그대로 쌓으면 두꺼운 책은 양쪽 높이 차가 커서
 * 제본선 쪽 단면이 크게 드러나므로, 책상 위에 펼친 책처럼 눌린 두께(최대 1.4cm)로 나눈다.
 */
const READ_STACK_MAX = 0.014;
/** 펼친 쪽에서 제본선으로 휘어 들어가는 부분 (쪽 폭 대비) */
export const READ_GUTTER_U = 0.16;
function readingStackTotal(xh: number) {
  return Math.min(2 * xh, READ_STACK_MAX);
}
export function readingRightThickness(xh: number, leftFrac: number) {
  return Math.max(0.0006, readingStackTotal(xh) * (1 - leftFrac));
}
export function readingLeftThickness(xh: number, leftFrac: number) {
  return Math.max(0, readingStackTotal(xh) * leftFrac);
}

// ── 책 오브젝트 ────────────────────────────────────────────
export interface BookLabels {
  kindLabel: string;
  lang: 'ko' | 'en';
}

export class BookObject {
  readonly root = new THREE.Group();
  readonly frontPivot = new THREE.Group();
  readonly dims: BookDims;
  readonly design: BookDesign;
  readonly meshes: THREE.Mesh[] = [];
  private spine: THREE.Mesh;
  private front: THREE.Mesh;
  private pages: THREE.Mesh;
  private ribbon: THREE.Mesh | null = null;
  private ribbonGeoms: THREE.BufferGeometry[] = [];
  private ownGeoms: THREE.BufferGeometry[] = [];
  private ownSurfaces: SurfaceTex[] = [];
  private spineSurface: SurfaceTex;
  private spineMat: THREE.MeshStandardMaterial;
  private covers = new Map<number, { surf: SurfaceTex; mat: THREE.MeshStandardMaterial }>();
  private hiSpine: { surf: SurfaceTex; mat: THREE.MeshStandardMaterial } | null = null;
  private interior: { meshes: THREE.Mesh[]; textures: THREE.Texture[]; mats: THREE.Material[] } | null = null;
  /** 바닥 중심 기준 놓인 자리 */
  home = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  coverAngle = 0;

  constructor(
    public readonly model: BookModel,
    private assets: BookAssets,
    private labels: BookLabels
  ) {
    this.design = DESIGN_BY_ID[model.designId];
    const d = this.design;
    const dm = (this.dims = bookDims(model));
    const bands = d.spineLayout === 'bands' || d.spineLayout === 'celestial' ? bandPositions(d.bands) : [];

    // 책등
    const sg = perfAcc('geom.spine', () => spineGeometry(dm, d.spineLayout === 'bands' ? bands : []));
    this.ownGeoms.push(sg);
    this.spineSurface = perfAcc('tex.spine', () => this.makeSpine(512));
    this.ownSurfaces.push(this.spineSurface);
    this.spineMat = assets.surfaceMaterial(this.spineSurface, d, 'spine');
    this.spine = new THREE.Mesh(sg, this.spineMat);

    // 표지판
    const fg = perfAcc('geom.board', () => boardGeometry(dm, d, 1));
    const bg = perfAcc('geom.board', () => boardGeometry(dm, d, -1));
    this.ownGeoms.push(fg, bg);
    this.front = new THREE.Mesh(fg, assets.sharedCover(d, 'front'));
    const back = new THREE.Mesh(bg, assets.sharedCover(d, 'back'));
    // 앞표지 경첩: 책등 쪽 바깥 모서리
    this.frontPivot.position.set(dm.T / 2, 0, dm.zs);
    this.front.position.set(-dm.T / 2, 0, -dm.zs);
    this.frontPivot.add(this.front);

    // 종이
    const pg = perfAcc('geom.pages', () => pageBlockGeometry(dm));
    this.ownGeoms.push(pg);
    const pages = new THREE.Mesh(pg, assets.pageMaterial(d));
    this.pages = pages;

    this.root.add(this.spine, this.frontPivot, back, pages);
    this.meshes.push(this.spine, this.front, back, pages);

    if (d.corners === 'brass') {
      const cf = cornerGeometry(dm, 1);
      const cb = cornerGeometry(dm, -1);
      this.ownGeoms.push(cf, cb);
      // 앞표지 메시의 로컬 좌표는 닫힌 상태에서 책 좌표와 같다 → 표지와 함께 열린다
      const mf = new THREE.Mesh(cf, assets.brass());
      const mb = new THREE.Mesh(cb, assets.brass());
      this.front.add(mf);
      this.root.add(mb);
      this.meshes.push(mf, mb);
    }
    if (d.ribbon) {
      this.ribbonGeoms = [ribbonGeometry(dm, false), ribbonGeometry(dm, true)];
      this.ribbon = new THREE.Mesh(this.ribbonGeoms[0], assets.ribbon(d.ribbon));
      this.root.add(this.ribbon);
      this.meshes.push(this.ribbon);
    }
    for (const m of this.meshes) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.bookId = model.id;
    }
    this.root.userData.bookId = model.id;
  }

  /** 선반에 꽂을 때 필요한 재질 바탕 (워커로 미리 계산) */
  static shelfSpecs(model: BookModel, display: boolean, withSharedCovers: boolean): BaseSpec[] {
    const d = DESIGN_BY_ID[model.designId];
    const dm = bookDims(model);
    const arc = 2 * dm.alpha * dm.R;
    const out = [spineBaseSpec(d, (512 * arc) / dm.H, 512, model.seed)];
    if (withSharedCovers) out.push(coverBaseSpec(d, 160, 0.37, 'front'), coverBaseSpec(d, 160, 0.61, 'back'));
    if (display) out.push(coverBaseSpec(d, 320, model.seed, 'front'));
    return out;
  }

  /** 꺼내서 볼 때(고해상도 표지·책등) 필요한 재질 바탕 */
  static heroSpecs(model: BookModel): BaseSpec[] {
    const d = DESIGN_BY_ID[model.designId];
    const dm = bookDims(model);
    const arc = 2 * dm.alpha * dm.R;
    return [coverBaseSpec(d, 768, model.seed, 'front'), spineBaseSpec(d, (1280 * arc) / dm.H, 1280, model.seed)];
  }

  private spineInfo(): SpineInfo {
    const d = this.design;
    return {
      kind: this.model.kind,
      kindLabel: this.labels.kindLabel,
      year: this.model.year,
      month: this.model.month,
      lang: this.labels.lang,
      bands: d.spineLayout === 'bands' || d.spineLayout === 'minimal' ? bandPositions(d.bands) : [],
    };
  }

  private makeSpine(hPx: number): SurfaceTex {
    const dm = this.dims;
    const arc = 2 * dm.alpha * dm.R;
    return makeSpineSurface(this.design, this.spineInfo(), (hPx * arc) / dm.H, hPx, this.model.seed);
  }

  private coverTitle(): CoverTitle {
    return { kind: this.model.kind, kindLabel: this.labels.kindLabel, year: this.model.year, month: this.model.month, lang: this.labels.lang };
  }

  /** 꺼내서 볼 때는 제목이 들어간 고해상도 표지·책등으로 교체 (만든 것은 dropHero 전까지 재사용) */
  setDetail(level: 'shelf' | 'display' | 'hero') {
    const d = this.design;
    if (level === 'shelf') {
      this.front.material = this.assets.sharedCover(d, 'front');
      this.spine.material = this.spineMat;
      return;
    }
    const coverPx = level === 'hero' ? 768 : 320;
    let cover = this.covers.get(coverPx);
    if (!cover) {
      const surf = makeCoverSurface(d, this.coverTitle(), coverPx, this.model.seed);
      cover = { surf, mat: this.assets.surfaceMaterial(surf, d, 'cover') };
      this.covers.set(coverPx, cover);
    }
    this.front.material = cover.mat;
    if (level === 'hero') {
      if (!this.hiSpine) {
        const surf = this.makeSpine(1280);
        this.hiSpine = { surf, mat: this.assets.surfaceMaterial(surf, d, 'spine') };
      }
      this.spine.material = this.hiSpine.mat;
    } else {
      this.spine.material = this.spineMat;
    }
  }

  hasHero() {
    return !!this.hiSpine && this.covers.has(768);
  }

  /** 고해상도 표지·책등 해제 (지금 쓰는 중이면 선반용으로 돌린 뒤) */
  dropHero() {
    const c = this.covers.get(768);
    if (c) {
      if (this.front.material === c.mat) this.front.material = this.covers.get(320)?.mat ?? this.assets.sharedCover(this.design, 'front');
      c.mat.dispose();
      c.surf.dispose();
      this.covers.delete(768);
    }
    if (this.hiSpine) {
      if (this.spine.material === this.hiSpine.mat) this.spine.material = this.spineMat;
      this.hiSpine.mat.dispose();
      this.hiSpine.surf.dispose();
      this.hiSpine = null;
    }
  }

  setRibbonHanging(h: boolean) {
    if (this.ribbon) this.ribbon.geometry = this.ribbonGeoms[h ? 1 : 0];
  }

  /** 펼쳤을 때만 필요한 면지·속표지를 늦게 만든다 */
  ensureInterior(info: TitlePageInfo) {
    if (this.interior) return;
    const dm = this.dims;
    const d = this.design;
    const xIn = dm.T / 2 - BOARD_T;
    const w = dm.zs + dm.D / 2;
    const endTex = makeEndpaper(d, 384, this.model.seed);
    const titleTex = makeTitlePage(d, info, 640);
    const endMat = new THREE.MeshStandardMaterial({ map: endTex, roughness: 0.85, metalness: 0 });
    const titleMat = new THREE.MeshStandardMaterial({ map: titleTex, roughness: 0.9, metalness: 0 });
    // 면지: 앞표지 안쪽 (−X를 바라봄), 경첩 피벗 기준 좌표
    const endGeo = new THREE.PlaneGeometry(w - 0.004, dm.H - 0.006);
    const end = new THREE.Mesh(endGeo, endMat);
    end.rotation.y = -Math.PI / 2;
    end.position.set(xIn - 0.0003 - dm.T / 2, dm.H / 2, (dm.zs - dm.D / 2) / 2 - dm.zs);
    this.frontPivot.add(end);
    // 속표지: 종이 묶음 +X 면
    const pw = dm.zs - 0.006 - (-dm.D / 2 + SQUARE);
    const titleGeo = new THREE.PlaneGeometry(pw, dm.H - SQUARE * 2 - 0.004);
    const title = new THREE.Mesh(titleGeo, titleMat);
    title.rotation.y = Math.PI / 2;
    title.position.set(xIn - 0.0001, dm.H / 2, (dm.zs - 0.006 + (-dm.D / 2 + SQUARE)) / 2);
    this.root.add(title);
    this.interior = { meshes: [end, title], textures: [endTex, titleTex], mats: [endMat, titleMat] };
    this.ownGeoms.push(endGeo, titleGeo);
  }

  dropInterior() {
    if (!this.interior) return;
    for (const m of this.interior.meshes) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.interior.textures.forEach((t) => t.dispose());
    this.interior.mats.forEach((m) => m.dispose());
    this.ownGeoms = this.ownGeoms.filter((g) => !this.interior!.meshes.some((m) => m.geometry === g));
    this.interior = null;
  }

  setCoverAngle(phi: number) {
    this.coverAngle = phi;
    this.frontPivot.rotation.y = -phi;
  }

  /**
   * 펼쳐 읽기 자세: k=0 닫힌 책 구조, k=1 책상 위에 펼친 구조.
   * 앞표지 경첩을 뒤표지 높이로 내리고(펼친 앞표지가 뒤표지와 같은 높이에 눕도록) 책등은 그 아래로 납작하게,
   * 오른쪽 종이 묶음은 남은 쪽수(1 − leftFrac)만큼 얇아진다. 왼쪽 묶음은 ReadingRig 가 앞표지 위에 쌓는다.
   */
  setReadingMorph(k: number, leftFrac: number) {
    const { T } = this.dims;
    this.frontPivot.position.x = T / 2 - T * k;
    const ss = 1 + ((BOARD_T * 1.4) / T - 1) * k;
    this.spine.scale.x = ss;
    this.spine.position.x = (-T / 2) * (1 - ss) - 0.0012 * k;
    const xh = T / 2 - BOARD_T - 0.0004;
    const rRead = readingRightThickness(xh, leftFrac) / (2 * xh);
    const r = 1 + (rRead - 1) * k;
    this.pages.scale.x = r;
    this.pages.position.x = -xh * (1 - r);
    // 제본선 쪽은 종이가 휘어 내려가므로 묶음은 그 앞에서 끝난다 (단면이 드러나지 않게)
    const g = this.readingGeom(leftFrac);
    const zb = this.dims.zs - 0.001;
    const zEnd = g.zg - READ_GUTTER_U * g.pw;
    const sz = 1 + ((zEnd - g.zf) / (zb - g.zf) - 1) * k;
    this.pages.scale.z = sz;
    this.pages.position.z = g.zf * (1 - sz);
    if (this.ribbon) this.ribbon.visible = k < 0.4;
  }

  /** 펼치는 도중(k) 오른쪽 종이 묶음 윗면 높이 */
  readingBlockTop(k: number, leftFrac: number): number {
    const xh = this.dims.T / 2 - BOARD_T - 0.0004;
    const rRead = readingRightThickness(xh, leftFrac) / (2 * xh);
    const r = 1 + (rRead - 1) * k;
    return -xh + 2 * xh * r;
  }

  /** 종이 단면 재질 (읽기 때 왼쪽 묶음에 재사용) */
  edgeMaterial(): THREE.Material {
    return this.assets.pageMaterial(this.design);
  }

  /** 펼친 상태(k=1)의 종이 치수 (책 로컬 좌표) */
  readingGeom(leftFrac: number) {
    const { T, H, D, zs } = this.dims;
    const xh = T / 2 - BOARD_T - 0.0004;
    const tr = readingRightThickness(xh, leftFrac);
    const tl = readingLeftThickness(xh, leftFrac);
    const zg = zs - 0.0015;
    const zf = -D / 2 + SQUARE;
    return {
      /** 오른쪽 종이 윗면 */
      xR: -xh + tr,
      /** 왼쪽 종이 윗면 (펼친 앞표지 위) */
      xL: -T / 2 + BOARD_T + tl,
      tl,
      zs,
      zg,
      zf,
      pw: zg - zf,
      ph: H - SQUARE * 2 - 0.004,
      yC: H / 2,
    };
  }

  /** 책 중심(월드) — 애니메이션 기준점 */
  centerOffset(): THREE.Vector3 {
    return new THREE.Vector3(0, this.dims.H / 2, 0);
  }

  textureBytes(): number {
    let b = this.spineSurface.bytes;
    for (const c of this.covers.values()) b += c.surf.bytes;
    if (this.hiSpine) b += this.hiSpine.surf.bytes;
    return b;
  }

  dispose() {
    this.setDetail('shelf');
    this.dropHero();
    for (const c of this.covers.values()) {
      c.mat.dispose();
      c.surf.dispose();
    }
    this.covers.clear();
    this.dropInterior();
    this.ownGeoms.forEach((g) => g.dispose());
    this.ribbonGeoms.forEach((g) => g.dispose());
    this.ownSurfaces.forEach((s) => s.dispose());
    this.spineMat.dispose();
    this.root.removeFromParent();
  }
}
