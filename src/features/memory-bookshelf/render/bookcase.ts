/**
 * 원목 책장 본체 + 소품
 * 월넛 판재(나뭇결 텍스처), 선반 앞 몰딩, 크라운·받침 몰딩, 황동 명판, 북엔드, 촛대·천구의·화병
 */
import * as THREE from 'three';
import { CASE, type ShelfLayout } from '../layout';
import { getWoodTexture, getNormalTile, makeBrassPlate, makeGlobeTexture, getCompartmentShadeTexture, getSoftShadowTexture, type SurfaceTex } from './textures';

export class Bookcase {
  readonly group = new THREE.Group();
  private geoms: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private texs: THREE.Texture[] = [];
  private surfaces: SurfaceTex[] = [];
  private shadowMesh: THREE.InstancedMesh | null = null;
  readonly width = CASE.innerW + CASE.sideT * 2;

  constructor(
    private layout: ShelfLayout,
    private opts: { plateText: string; envIntensity: number; displayLabel: string | null }
  ) {
    this.build();
  }

  private woodMat(kind: 'walnut' | 'walnutBack', rx: number, ry: number, rot = 0, rough = 0.62): THREE.MeshStandardMaterial {
    const t = getWoodTexture(kind).clone();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.rotation = rot;
    t.needsUpdate = true;
    const n = getNormalTile('wood').clone();
    n.wrapS = n.wrapT = THREE.RepeatWrapping;
    n.repeat.set(rx * 2, ry * 2);
    n.rotation = rot;
    n.needsUpdate = true;
    this.texs.push(t, n);
    const m = new THREE.MeshStandardMaterial({ map: t, normalMap: n, normalScale: new THREE.Vector2(0.25, 0.25), roughness: rough, metalness: 0, envMapIntensity: this.opts.envIntensity * 0.45 });
    this.mats.push(m);
    return m;
  }

  private add(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, shadow = true) {
    this.geoms.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  /** 몰딩: profile = [바깥으로 돌출 거리, 높이], 면(z=faceZ)에서 +Z 로 튀어나오게 X 방향으로 압출 */
  private molding(profile: [number, number][], length: number, mat: THREE.Material, x: number, y: number, faceZ: number) {
    const s = new THREE.Shape();
    profile.forEach(([out, py], i) => (i ? s.lineTo(-out, py) : s.moveTo(-out, py)));
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false, curveSegments: 8 });
    g.rotateY(Math.PI / 2); // 압출 → +X, shape x(−out) → +Z(out)
    g.translate(-length / 2, 0, 0);
    return this.add(g, mat, x, y, faceZ);
  }

  /** 측면 몰딩: 좌(−X)·우(+X)로 돌출, z ∈ [z0, z1] */
  private sideMolding(profile: [number, number][], sgn: 1 | -1, mat: THREE.Material, x: number, y: number, z0: number, z1: number) {
    const s = new THREE.Shape();
    profile.forEach(([out, py], i) => (i ? s.lineTo(sgn * out, py) : s.moveTo(sgn * out, py)));
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: z1 - z0, bevelEnabled: false, curveSegments: 8 });
    if (sgn < 0) {
      // 거울상으로 면 방향이 뒤집히지 않도록 인덱스 순서 보정
      const idx = g.getIndex();
      if (idx) {
        const a = idx.array as Uint16Array | Uint32Array;
        for (let i = 0; i < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]];
      } else {
        const pos = g.getAttribute('position');
        const uv = g.getAttribute('uv');
        for (let i = 0; i < pos.count; i += 3) {
          for (const attr of [pos, uv]) {
            const n = attr.itemSize;
            const arr = attr.array as Float32Array;
            for (let k = 0; k < n; k++) {
              const t = arr[(i + 1) * n + k];
              arr[(i + 1) * n + k] = arr[(i + 2) * n + k];
              arr[(i + 2) * n + k] = t;
            }
          }
        }
      }
      g.computeVertexNormals();
    }
    return this.add(g, mat, x, y, z0);
  }

  private build() {
    const L = this.layout;
    const W = CASE.innerW;
    const D = CASE.depth;
    const H = L.totalH;
    const side = CASE.sideT;
    const wood = this.woodMat('walnut', 1.5, 1);
    const woodV = this.woodMat('walnut', 1, 1.2, Math.PI / 2);
    const back = this.woodMat('walnutBack', 1, 1.4, Math.PI / 2, 0.75);

    // 좌우 측판
    for (const sgn of [-1, 1]) this.add(new THREE.BoxGeometry(side, H, D + 0.02), woodV, sgn * (W / 2 + side / 2), H / 2, 0);
    // 뒤판
    this.add(new THREE.BoxGeometry(W, H - 0.02, 0.016), back, 0, H / 2, -D / 2 - 0.008);
    // 받침(플린스) + 받침 몰딩
    this.add(new THREE.BoxGeometry(W + side * 2 + 0.02, CASE.baseH - 0.03, D + 0.05), wood, 0, (CASE.baseH - 0.03) / 2, 0.012);
    const baseProfile: [number, number][] = [
      [0, 0], [0.035, 0], [0.035, 0.008], [0.028, 0.014], [0.03, 0.022], [0.02, 0.03], [0, 0.03],
    ];
    this.molding(baseProfile, W + side * 2 + 0.06, wood, 0, CASE.baseH - 0.032, D / 2 + 0.037);
    for (const sg of [-1, 1] as const) this.sideMolding(baseProfile, sg, wood, sg * (W / 2 + side + 0.01), CASE.baseH - 0.032, -D / 2 - 0.01, D / 2 + 0.072);
    // 선반 (맨 아래 칸 바닥 포함) + 앞 몰딩(둥근 립)
    const lip: [number, number][] = [
      [0, 0], [0.006, 0], [0.012, 0.004], [0.014, 0.012], [0.012, 0.02], [0.006, CASE.shelfT + 0.004], [0, CASE.shelfT + 0.004],
    ];
    L.shelfY.forEach((y) => {
      this.add(new THREE.BoxGeometry(W, CASE.shelfT, D), wood, 0, y - CASE.shelfT / 2, 0);
      this.molding(lip, W + 0.004, wood, 0, y - CASE.shelfT - 0.002, D / 2 - 0.001);
    });
    // 맨 위 천판
    const topY = CASE.baseH + L.rows * CASE.rowH;
    this.add(new THREE.BoxGeometry(W + side * 2, 0.03, D + 0.02), wood, 0, topY + 0.015, 0);
    // 크라운 몰딩: 코브 + 비드
    const crown: [number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * (Math.PI / 2);
      crown.push([0.05 - Math.cos(a) * 0.05, Math.sin(a) * 0.05]);
    }
    crown.push([0.065, 0.05], [0.065, 0.062], [0.07, 0.07], [0.065, 0.078], [0.075, 0.084], [0.075, 0.095], [0, 0.095]);
    this.molding(crown, W + side * 2 + 0.13, wood, 0, topY + 0.03, D / 2 + 0.01);
    for (const sg of [-1, 1] as const) this.sideMolding(crown, sg, wood, sg * (W / 2 + side), topY + 0.03, -D / 2 - 0.01, D / 2 + 0.085);

    // 칸 안쪽 음영 (뒤판 앞에 반투명 그라데이션)
    const aoMat = new THREE.MeshBasicMaterial({ map: getCompartmentShadeTexture(), transparent: true, depthWrite: false });
    this.mats.push(aoMat);
    L.shelfY.forEach((y) => {
      const g = new THREE.PlaneGeometry(W, CASE.rowH - CASE.shelfT);
      this.add(g, aoMat, 0, y + (CASE.rowH - CASE.shelfT) / 2, -D / 2 + 0.002, false).receiveShadow = false;
    });

    // 황동 명판 (연도)
    const plate = makeBrassPlate(this.opts.plateText);
    this.surfaces.push(plate);
    const plateMat = new THREE.MeshStandardMaterial({ map: plate.map, roughnessMap: plate.orm, metalnessMap: plate.orm, roughness: 1, metalness: 1, envMapIntensity: this.opts.envIntensity * 1.2 });
    this.mats.push(plateMat);
    const pg = new THREE.BoxGeometry(0.2, 0.05, 0.004);
    this.add(pg, plateMat, 0, (CASE.baseH - 0.03) * 0.48, D / 2 + 0.039, false);
    // 명판 고정 못
    const brass = new THREE.MeshStandardMaterial({ color: '#C2994F', metalness: 1, roughness: 0.3, envMapIntensity: this.opts.envIntensity });
    this.mats.push(brass);

    // 이번 달 독서대: 앞쪽 받침턱
    for (const r of L.displayRows) this.add(new THREE.BoxGeometry(W - 0.02, 0.022, 0.014), wood, 0, L.shelfY[r] + 0.011, 0.07);
    if (L.hasDisplayRow) {
      const y0 = L.shelfY[0];
      if (this.opts.displayLabel) {
        const lab = makeBrassPlate(this.opts.displayLabel, 512, 112);
        this.surfaces.push(lab);
        const lm = new THREE.MeshStandardMaterial({ map: lab.map, roughnessMap: lab.orm, metalnessMap: lab.orm, roughness: 1, metalness: 1, envMapIntensity: this.opts.envIntensity * 1.2 });
        this.mats.push(lm);
        this.add(new THREE.BoxGeometry(0.16, 0.035, 0.003), lm, -W / 2 + 0.16, y0 - CASE.shelfT / 2 - 0.004, D / 2 + 0.022, false);
      }
    }

    // 북엔드 (황동 아치형 판 + 바닥판)
    for (const be of L.bookends) {
      const s = new THREE.Shape();
      const h = CASE.bookendH;
      const w = 0.1;
      s.moveTo(-w / 2, 0);
      s.lineTo(w / 2, 0);
      s.lineTo(w / 2, h * 0.7);
      s.quadraticCurveTo(w / 2, h, 0, h);
      s.quadraticCurveTo(-w / 2, h, -w / 2, h * 0.7);
      s.closePath();
      const hole = new THREE.Path();
      hole.absarc(0, h * 0.62, 0.018, 0, Math.PI * 2, true);
      s.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0015, bevelSegments: 2, curveSegments: 12 });
      g.rotateY(Math.PI / 2);
      const y = L.shelfY[be.row];
      this.add(g, brass, be.x, y, 0.02);
      this.add(new THREE.BoxGeometry(0.06, 0.004, 0.1), brass, be.x + 0.034, y + 0.002, 0.02);
    }

    // 소품
    for (const dc of L.decor) this.addDecor(dc.type, dc.x, L.shelfY[dc.row], dc.scale, brass);
  }

  private addDecor(type: 'candle' | 'globe' | 'vase', x: number, y: number, k: number, brass: THREE.Material) {
    const grp = new THREE.Group();
    grp.position.set(x, y, 0.02);
    grp.scale.setScalar(k);
    this.group.add(grp);
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, px = 0, py = 0, pz = 0) => {
      this.geoms.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      m.castShadow = true;
      m.receiveShadow = true;
      grp.add(m);
      return m;
    };
    const lathe = (pts: [number, number][], seg = 28) => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
    if (type === 'candle') {
      put(
        lathe([[0, 0], [0.05, 0], [0.052, 0.006], [0.04, 0.012], [0.014, 0.02], [0.01, 0.05], [0.018, 0.058], [0.009, 0.066], [0.008, 0.12], [0.03, 0.128], [0.032, 0.134], [0.012, 0.138], [0, 0.138]]),
        brass
      );
      const wax = new THREE.MeshStandardMaterial({ color: '#F1E6CF', roughness: 0.55, metalness: 0 });
      this.mats.push(wax);
      put(lathe([[0, 0], [0.011, 0], [0.011, 0.11], [0.009, 0.115], [0, 0.116]], 20), wax, 0, 0.134, 0);
      const wick = new THREE.MeshStandardMaterial({ color: '#2A1E17', roughness: 0.9 });
      this.mats.push(wick);
      put(new THREE.CylinderGeometry(0.0012, 0.0012, 0.01, 6), wick, 0, 0.254, 0);
    } else if (type === 'globe') {
      const wood = new THREE.MeshStandardMaterial({ color: '#4A2C18', roughness: 0.5, metalness: 0 });
      this.mats.push(wood);
      put(lathe([[0, 0], [0.05, 0], [0.05, 0.012], [0.03, 0.02], [0.012, 0.03], [0.008, 0.07], [0.014, 0.08], [0, 0.082]]), wood);
      const gt = makeGlobeTexture();
      this.texs.push(gt);
      const gm = new THREE.MeshStandardMaterial({ map: gt, roughness: 0.45, metalness: 0.1 });
      this.mats.push(gm);
      const globe = put(new THREE.SphereGeometry(0.06, 32, 20), gm, 0, 0.145, 0);
      globe.rotation.z = 0.41;
      const ring = put(new THREE.TorusGeometry(0.067, 0.0028, 8, 48, Math.PI * 1.5), brass, 0, 0.145, 0);
      ring.rotation.set(0, Math.PI / 2, 0.41 + Math.PI * 0.25);
    } else {
      const glaze = new THREE.MeshStandardMaterial({ color: '#9AAB8E', roughness: 0.28, metalness: 0 });
      this.mats.push(glaze);
      put(lathe([[0, 0], [0.026, 0], [0.034, 0.02], [0.03, 0.05], [0.012, 0.075], [0.01, 0.09], [0.015, 0.095], [0.013, 0.097], [0, 0.097]]), glaze);
      const stem = new THREE.MeshStandardMaterial({ color: '#7A6A48', roughness: 0.8 });
      const bloom = new THREE.MeshStandardMaterial({ color: '#D6A9A0', roughness: 0.85 });
      const bloom2 = new THREE.MeshStandardMaterial({ color: '#EAD9B8', roughness: 0.85 });
      this.mats.push(stem, bloom, bloom2);
      const stems: [number, number, number][] = [
        [-0.03, 0.2, 0.01], [0.025, 0.23, -0.005], [0.005, 0.26, 0.012], [0.04, 0.18, 0.02],
      ];
      stems.forEach(([ex, ey, ez], i) => {
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.09, 0), new THREE.Vector3(ex * 0.3, ey * 0.7, ez * 0.5), new THREE.Vector3(ex, ey, ez));
        put(new THREE.TubeGeometry(curve, 12, 0.0014, 5, false), stem);
        const head = put(new THREE.SphereGeometry(0.009 + (i % 2) * 0.003, 10, 8), i % 2 ? bloom : bloom2, ex, ey, ez);
        head.scale.set(1, 0.8, 1);
        for (let j = 0; j < 3; j++) {
          const lf = put(new THREE.SphereGeometry(0.006, 6, 4), stem, ex * (0.4 + j * 0.15), ey * (0.55 + j * 0.1), ez * 0.5);
          lf.scale.set(1.8, 0.4, 0.8);
        }
      });
    }
  }

  /** 책 아래 부드러운 접촉 그림자 (인스턴싱 1회 드로우) */
  setContactShadows(items: { x: number; y: number; z: number; w: number; d: number }[]) {
    if (this.shadowMesh) {
      this.shadowMesh.removeFromParent();
      this.shadowMesh.geometry.dispose();
      (this.shadowMesh.material as THREE.Material).dispose();
      this.shadowMesh.dispose();
      this.shadowMesh = null;
    }
    if (!items.length) return;
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshBasicMaterial({ map: getSoftShadowTexture(), transparent: true, depthWrite: false, opacity: 0.85, color: '#1A0E06', alphaMap: getSoftShadowTexture() });
    const inst = new THREE.InstancedMesh(g, m, items.length);
    const mat = new THREE.Matrix4();
    items.forEach((it, i) => {
      mat.compose(new THREE.Vector3(it.x, it.y + 0.0012, it.z), new THREE.Quaternion(), new THREE.Vector3(it.w, 1, it.d));
      inst.setMatrixAt(i, mat);
    });
    inst.renderOrder = 1;
    inst.count = items.length;
    this.shadowMesh = inst;
    this.group.add(inst);
  }

  /** 꽂힌 책 수만큼만 바닥 그림자를 보인다 (setContactShadows 의 순서대로) */
  showContactShadows(n: number) {
    if (!this.shadowMesh) return;
    this.shadowMesh.count = Math.max(0, Math.min(n, this.shadowMesh.instanceMatrix.count));
    this.shadowMesh.visible = this.shadowMesh.count > 0;
  }

  dispose() {
    this.setContactShadows([]);
    this.geoms.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
    this.texs.forEach((t) => t.dispose());
    this.surfaces.forEach((s) => s.dispose());
    this.group.removeFromParent();
  }
}
