/**
 * 펼쳐 읽기용 3D 구성 (책 하나에만 붙는다)
 *
 * 모든 쪽은 같은 '종이 곡선'으로 만든다: 책등 가운데의 경첩점에서 출발해 길이를 보존하며 이어지는 격자.
 * - 오른쪽 쪽 = θ 0, 왼쪽 쪽 = θ π, 넘기는 낱장 = 그 사이 (같은 식이라 시작·끝 모양이 정확히 맞물린다)
 * - 각 열의 방향각 a(u) = θ ± sinθ·k·u (끝이 먼저 들리는 휨, 잡은 모서리 쪽이 더 많이 말림)
 *                      + (1−m)·βR(u) − m·βL(u)  (제본선으로 휘어 내려가는 부분, m = (1−cosθ)/2)
 * - 낱장 앞면 = 오른쪽 쪽(짝수 면), 뒷면 = 다음 왼쪽 쪽 (뒷면은 감김 순서를 뒤집고 u 를 거울상으로)
 * - 앞 면지(첫 펼침면의 왼쪽)와 열고 닫는 동안의 왼쪽 쪽은 앞표지에 붙은 평면으로 보여 표지와 함께 돈다.
 * 쪽 텍스처는 밖(PageTextures)에서 받으며, 이 클래스는 소유하지 않는다.
 */
import * as THREE from 'three';
import type { BookObject } from './bookMesh';
import { BOARD_T, READ_GUTTER_U } from './bookMesh';

const NU = 30;
const NV = 8;
/** u 표본: 제본선 쪽을 촘촘하게 */
const U = Array.from({ length: NU + 1 }, (_, i) => Math.pow(i / NU, 1.45));

function basicMat() {
  return new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
}

let shadeCanvas: HTMLCanvasElement | null = null;
function shadeTexture(flip: boolean): THREE.CanvasTexture {
  if (!shadeCanvas) {
    shadeCanvas = document.createElement('canvas');
    shadeCanvas.width = 256;
    shadeCanvas.height = 4;
    const ctx = shadeCanvas.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, 'rgba(40,26,12,0.55)');
    g.addColorStop(0.25, 'rgba(40,26,12,0.22)');
    g.addColorStop(1, 'rgba(40,26,12,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 4);
  }
  const t = new THREE.CanvasTexture(shadeCanvas);
  t.colorSpace = THREE.SRGBColorSpace;
  if (flip) {
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.x = -1;
    t.offset.x = 1;
  }
  return t;
}

export interface TurnState {
  dir: 1 | -1;
  theta: number;
  /** 잡은 높이 (0 아래 ~ 1 위) */
  v0: number;
}

/** 격자 메시 (앞면 또는 뒷면) */
function gridGeometry(pos: THREE.BufferAttribute, back: boolean, color: THREE.BufferAttribute | null): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const n = (NU + 1) * (NV + 1);
  const uv = new Float32Array(n * 2);
  const idx: number[] = [];
  for (let j = 0; j <= NV; j++)
    for (let i = 0; i <= NU; i++) {
      const k = j * (NU + 1) + i;
      uv[k * 2] = back ? 1 - U[i] : U[i];
      uv[k * 2 + 1] = j / NV;
    }
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i;
      const b = a + 1;
      const c = a + NU + 1;
      const d = c + 1;
      if (back) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  g.setAttribute('position', pos);
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (color) g.setAttribute('color', color);
  g.setIndex(idx);
  return g;
}

const newPos = () => {
  const a = new THREE.BufferAttribute(new Float32Array((NU + 1) * (NV + 1) * 3), 3);
  a.setUsage(THREE.DynamicDrawUsage);
  return a;
};

export class ReadingRig {
  readonly group = new THREE.Group();
  private leftGroup = new THREE.Group();
  /** 오른쪽 쪽 (θ=0 곡면) */
  readonly rightPage: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** 왼쪽 쪽 (θ=π 곡면) */
  readonly leftPage: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** 앞표지에 붙은 왼쪽 평면 (앞 면지 · 열고 닫는 동안) */
  readonly coverPlane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private leftStack: THREE.Mesh<THREE.BoxGeometry, THREE.Material>;
  private rightPos = newPos();
  private leftPos = newPos();
  private leafPos = newPos();
  private leafCol: THREE.BufferAttribute;
  private leafBackCol: THREE.BufferAttribute;
  private leafFrontGeo: THREE.BufferGeometry;
  private leafBackGeo: THREE.BufferGeometry;
  readonly leafFront: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly leafBack: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private shade: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private shadeTex: [THREE.CanvasTexture, THREE.CanvasTexture];
  private geom: ReturnType<BookObject['readingGeom']>;
  /** 경첩 높이 · 제본선 휨 세기 */
  private hx = 0;
  private bR = 0;
  private bL = 0;
  leftFrac = 0;
  /** true: 왼쪽 쪽을 앞표지 평면으로 (열기·닫기·첫 펼침면) */
  leftOnCover = true;
  turn: TurnState | null = null;

  constructor(private bo: BookObject) {
    this.geom = bo.readingGeom(0);
    const g = this.geom;
    this.rightPage = new THREE.Mesh(gridGeometry(this.rightPos, false, null), basicMat());
    this.leftPage = new THREE.Mesh(gridGeometry(this.leftPos, true, null), basicMat());
    this.rightPage.frustumCulled = this.leftPage.frustumCulled = false;
    this.coverPlane = new THREE.Mesh(new THREE.PlaneGeometry(g.pw, g.ph), basicMat());
    this.coverPlane.rotation.y = -Math.PI / 2;
    this.leftStack = new THREE.Mesh(new THREE.BoxGeometry(1, g.ph, 1), bo.edgeMaterial());
    this.leftGroup.add(this.coverPlane, this.leftStack);
    bo.frontPivot.add(this.leftGroup);

    const n = (NU + 1) * (NV + 1);
    this.leafCol = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3);
    this.leafBackCol = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3);
    this.leafCol.setUsage(THREE.DynamicDrawUsage);
    this.leafBackCol.setUsage(THREE.DynamicDrawUsage);
    this.leafFrontGeo = gridGeometry(this.leafPos, false, this.leafCol);
    this.leafBackGeo = gridGeometry(this.leafPos, true, this.leafBackCol);
    const fm = basicMat();
    fm.vertexColors = true;
    const bm = basicMat();
    bm.vertexColors = true;
    this.leafFront = new THREE.Mesh(this.leafFrontGeo, fm);
    this.leafBack = new THREE.Mesh(this.leafBackGeo, bm);
    this.leafFront.frustumCulled = this.leafBack.frustumCulled = false;
    this.leafFront.visible = this.leafBack.visible = false;

    this.shadeTex = [shadeTexture(false), shadeTexture(true)];
    this.shade = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.shadeTex[0], transparent: true, depthWrite: false, toneMapped: false, opacity: 0 })
    );
    this.shade.rotation.y = Math.PI / 2;
    this.shade.visible = false;
    this.shade.renderOrder = 2;

    this.group.add(this.rightPage, this.leftPage, this.leafFront, this.leafBack, this.shade);
    bo.root.add(this.group);
    for (const m of [this.rightPage, this.leftPage, this.coverPlane, this.leafFront, this.leafBack]) m.userData.readerPage = true;
    this.setLeftFrac(0);
    this.setLeftOnCover(true);
  }

  // ── 종이 곡선 ─────────────────────────────────────────────
  /** 제본선 휨: 경첩에서 쪽 높이까지 drop 만큼 올라가도록 세기 b 를 찾는다 */
  private solveGutter(drop: number): number {
    if (drop <= 1e-5) return 0;
    const L = this.geom.pw;
    const rise = (b: number) => {
      let s = 0;
      for (let i = 0; i < NU; i++) {
        const um = (U[i] + U[i + 1]) / 2;
        s += (U[i + 1] - U[i]) * L * Math.sin(b * Math.max(0, 1 - um / READ_GUTTER_U));
      }
      return s;
    };
    let lo = 0;
    let hi = 1.45;
    if (rise(hi) < drop) return hi;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (rise(mid) < drop) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  /**
   * 한 장의 종이 모양을 계산해 pos 에 쓴다.
   * curl: 휨 세기 (0 = 평평), dir: 넘기는 방향, v0: 잡은 높이
   */
  private shape(pos: THREE.BufferAttribute, theta: number, curl: number, dir: 1 | -1, v0: number): number[] {
    const g = this.geom;
    const s = Math.sin(theta);
    const m = (1 - Math.cos(theta)) / 2;
    const hz = g.zs - 0.0015 * Math.cos(theta);
    const y0 = g.yC - g.ph / 2;
    const L = g.pw;
    const p = pos.array as Float32Array;
    const tipList: number[] = [];
    for (let j = 0; j <= NV; j++) {
      const v = j / NV;
      const kRow = curl * (0.72 + 0.28 * (1 - Math.min(1, Math.abs(v - v0) * 1.6)));
      let x = this.hx + 0.00025 * s;
      let z = hz;
      const y = y0 + v * g.ph;
      for (let i = 0; i <= NU; i++) {
        const k = j * (NU + 1) + i;
        p[k * 3] = x;
        p[k * 3 + 1] = y;
        p[k * 3 + 2] = z;
        if (i === NU) break;
        const um = (U[i] + U[i + 1]) / 2;
        const gut = Math.max(0, 1 - um / READ_GUTTER_U);
        const a = theta + dir * s * kRow * um + (1 - m) * this.bR * gut - m * this.bL * gut;
        const du = (U[i + 1] - U[i]) * L;
        x += du * Math.sin(a);
        z -= du * Math.cos(a);
      }
      tipList.push(p[(j * (NU + 1) + NU) * 3 + 2]);
    }
    pos.needsUpdate = true;
    return tipList;
  }

  /** 낱장 끝선: 가운데 값과 책등에 가장 가까운 값 */
  private shapeTips(list: number[]) {
    const zs = this.geom.zs;
    const mid = list[Math.floor(list.length / 2)];
    const near = mid < zs ? Math.max(...list) : Math.min(...list);
    return { mid, near };
  }

  /** 왼쪽에 넘어간 종이 비율 (0 처음 ~ 1 끝) — 두 묶음의 두께와 쪽 곡면을 맞춘다 */
  setLeftFrac(f: number) {
    this.leftFrac = f;
    const g = (this.geom = this.bo.readingGeom(f));
    const lift = 0.0002;
    const xR = g.xR + lift;
    const xL = g.xL + lift;
    this.hx = Math.min(xR, xL);
    this.bR = this.solveGutter(xR - this.hx);
    this.bL = this.solveGutter(xL - this.hx);
    this.shape(this.rightPos, 0, 0, 1, 0.5);
    this.shape(this.leftPos, Math.PI, 0, -1, 0.5);
    this.rightPage.geometry.computeBoundingSphere();
    this.leftPage.geometry.computeBoundingSphere();
    // 앞표지에 붙은 평면 · 왼쪽 묶음 (피벗 좌표: 펼치기 전 오른쪽 쪽 자리와 같은 좌표)
    const c = (g.zf + g.zg) / 2 - g.zs;
    this.coverPlane.position.set(-BOARD_T - g.tl - 0.0002, g.yC, c);
    const stackW = g.pw * (1 - READ_GUTTER_U);
    this.leftStack.visible = g.tl > 0.0004;
    this.leftStack.scale.set(Math.max(0.0001, g.tl), 1, stackW);
    this.leftStack.position.set(-BOARD_T - g.tl / 2, g.yC, g.zf - g.zs + stackW / 2);
  }

  /** 펼치는 도중: 오른쪽 쪽을 아직 두꺼운 종이 묶음 위로 올린다 */
  setMorph(k: number) {
    const top = this.bo.readingBlockTop(k, this.leftFrac);
    this.rightPage.position.x = k >= 1 ? 0 : top - this.geom.xR;
  }

  setLeftOnCover(on: boolean) {
    this.leftOnCover = on;
    this.coverPlane.visible = on;
    this.leftPage.visible = !on;
  }

  setPages(left: THREE.Texture | null, right: THREE.Texture | null) {
    this.setMap(this.leftPage.material, left);
    this.setMap(this.coverPlane.material, left);
    this.setMap(this.rightPage.material, right);
  }

  private setMap(m: THREE.MeshBasicMaterial, t: THREE.Texture | null) {
    if (m.map === t) return;
    m.map = t;
    m.color.set(t ? 0xffffff : 0xf3ead6);
    m.needsUpdate = true;
  }

  /** 넘기기 시작: front = 낱장 앞면(오른쪽 쪽), back = 뒷면, under = 낱장 아래에서 드러날 쪽 */
  startTurn(dir: 1 | -1, front: THREE.Texture | null, back: THREE.Texture | null, under: THREE.Texture | null, v0 = 0.5) {
    this.turn = { dir, theta: dir === 1 ? 0 : Math.PI, v0 };
    this.setMap(this.leafFront.material, front);
    this.setMap(this.leafBack.material, back);
    if (dir === 1) this.setMap(this.rightPage.material, under);
    else {
      this.setMap(this.leftPage.material, under);
      this.setMap(this.coverPlane.material, under);
    }
    this.leafFront.visible = this.leafBack.visible = true;
    this.shade.visible = true;
    this.setTheta(this.turn.theta);
  }

  setTheta(theta: number, v0?: number) {
    const t = this.turn;
    if (!t) return;
    t.theta = THREE.MathUtils.clamp(theta, 0, Math.PI);
    if (v0 !== undefined) t.v0 = v0;
    const g = this.geom;
    const th = t.theta;
    const s = Math.sin(th);
    const tips = this.shapeTips(this.shape(this.leafPos, th, 1, t.dir, t.v0));
    this.leafFrontGeo.computeVertexNormals();
    // 면 방향에 따른 밝기 (정면 = 1, 세워질수록 어둡게)
    const nrm = this.leafFrontGeo.getAttribute('normal') as THREE.BufferAttribute;
    const cf = this.leafCol.array as Float32Array;
    const cb = this.leafBackCol.array as Float32Array;
    for (let k = 0; k < nrm.count; k++) {
      const nx = nrm.getX(k);
      const nz = nrm.getZ(k);
      const f = 0.7 + 0.3 * Math.max(0, nx) + 0.05 * Math.max(0, -nz);
      const b = 0.7 + 0.3 * Math.max(0, -nx) + 0.05 * Math.max(0, nz);
      cf[k * 3] = cf[k * 3 + 1] = cf[k * 3 + 2] = Math.min(1, f);
      cb[k * 3] = cb[k * 3 + 1] = cb[k * 3 + 2] = Math.min(1, b);
    }
    this.leafCol.needsUpdate = true;
    this.leafBackCol.needsUpdate = true;

    // 그림자: 넘어가는 종이 끝 너머의 쪽 위
    const sm = this.shade.material;
    const onRight = tips.mid < g.zs;
    const L = g.pw * (0.1 + 0.3 * s);
    if (onRight) {
      // 낱장 끝선 중 책등에 가장 가까운 곳부터 (나머지는 낱장에 가려진다)
      const z1 = Math.min(tips.near + 0.004, g.zg - READ_GUTTER_U * g.pw);
      const z0 = Math.max(g.zf, z1 - L);
      sm.map = this.shadeTex[0];
      this.shade.scale.set(Math.max(1e-4, z1 - z0), g.ph, 1);
      this.shade.position.set(g.xR + 0.0005, g.yC, (z0 + z1) / 2);
    } else {
      const zFar = 2 * g.zs - g.zf;
      const z0 = Math.max(tips.near - 0.004, 2 * g.zs - g.zg + READ_GUTTER_U * g.pw);
      const z1 = Math.min(zFar, z0 + L);
      sm.map = this.shadeTex[1];
      this.shade.scale.set(Math.max(1e-4, z1 - z0), g.ph, 1);
      this.shade.position.set(g.xL + 0.0005, g.yC, (z0 + z1) / 2);
    }
    sm.opacity = Math.min(1, s * 1.4) * 0.6;
  }

  endTurn() {
    this.turn = null;
    this.leafFront.visible = this.leafBack.visible = false;
    this.shade.visible = false;
  }

  /** 화면 광선이 닿은 쪽 (u: 쪽 왼쪽 0 ~ 오른쪽 1, v: 아래 0 ~ 위 1) */
  pageAt(raycaster: THREE.Raycaster): { side: 'left' | 'right'; u: number; v: number } | null {
    const targets = [this.rightPage, this.leftOnCover ? this.coverPlane : this.leftPage];
    const hit = raycaster.intersectObjects(targets, false)[0];
    if (!hit || !hit.uv) return null;
    return { side: hit.object === this.rightPage ? 'right' : 'left', u: hit.uv.x, v: hit.uv.y };
  }

  /** 펼친 책 기준 위치 (책 로컬): 가운데 = 책등, 쪽 가운데 */
  focusPoint(which: 'spread' | 'left' | 'right'): THREE.Vector3 {
    const g = this.geom;
    const x = (g.xR + g.xL) / 2;
    const half = g.pw / 2 + 0.0015;
    const z = which === 'spread' ? g.zs : which === 'right' ? g.zs - half : g.zs + half;
    return new THREE.Vector3(x, g.yC, z);
  }

  dims() {
    return this.geom;
  }

  dispose() {
    this.group.removeFromParent();
    this.leftGroup.removeFromParent();
    this.rightPage.geometry.dispose();
    this.leftPage.geometry.dispose();
    this.coverPlane.geometry.dispose();
    this.leftStack.geometry.dispose();
    this.leafFrontGeo.dispose();
    this.leafBackGeo.dispose();
    this.shade.geometry.dispose();
    for (const m of [this.rightPage.material, this.leftPage.material, this.coverPlane.material, this.leafFront.material, this.leafBack.material, this.shade.material]) m.dispose();
    this.shadeTex.forEach((t) => t.dispose());
  }
}
