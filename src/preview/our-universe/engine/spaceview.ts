/**
 * 발사 이후 '지속 환경' — 지금 탐험 진행도에 맞는 장소를 기본 화면으로 보여 준다.
 *
 *  규칙 (locationFor): 진행도는 '상대가 개봉한 새 일기 수'(journeyCount)로만 바뀐다. 실제 시간 경과로는 절대 진행하지 않는다.
 *   발사 전 → 격납고 / 30~34 지구 궤도 / 35~39 달로 이동 / 40~41 달 궤도 / 42~44 달 표면(착륙만)
 *   45~49 달 기지(깃발·기지) / 50~59 화성으로 이동(로버 획득) / 60~74 화성 기지 / 75~89 소행성대
 *   90~104 목성 / 105~119 토성으로 이동 / 120~149 토성 / 150~179 천왕성 / 180~249 해왕성
 *   250~364 태양계 너머 / 365~ 우리의 새 행성
 *  획득 규칙 (earned): 기지·깃발·로버·기념지는 해당 이벤트 진행도에 도달해야만 보인다 (재방문에서도 동일).
 *  재방문: 지나온 장소를 진행도 변경 없이 볼 수 있고, '현재 위치로'로 돌아온다.
 */
import * as THREE from 'three';
import type { World } from './world';
import { loadGLB, MODEL_BASE } from './assets';
import { flagTexture, plateTexture, SKY_TINT, SpaceEnv } from './space';
import { createHangarEnv } from './materials';
import { ORDER } from './core';

export type LocationId =
  | 'earth_orbit' | 'to_moon' | 'moon_orbit' | 'moon_surface' | 'moon_base' | 'to_mars' | 'mars_base'
  | 'belt' | 'jupiter' | 'to_saturn' | 'saturn' | 'uranus' | 'neptune' | 'deep_space' | 'newworld';

export interface LocationInfo {
  id: LocationId;
  name: string;
  /** 이 장소가 시작되는 진행도 */
  from: number;
  kind: 'orbit' | 'cruise' | 'surface';
  revisit: boolean;
}

export const LOCATIONS: LocationInfo[] = [
  { id: 'earth_orbit', name: '지구 궤도', from: 30, kind: 'orbit', revisit: true },
  { id: 'to_moon', name: '달로 가는 길', from: 35, kind: 'cruise', revisit: false },
  { id: 'moon_orbit', name: '달 궤도', from: 40, kind: 'orbit', revisit: true },
  { id: 'moon_surface', name: '달 표면 · 고요의 바다', from: 42, kind: 'surface', revisit: false },
  { id: 'moon_base', name: '달 기지', from: 45, kind: 'surface', revisit: true },
  { id: 'to_mars', name: '화성으로 가는 길', from: 50, kind: 'cruise', revisit: false },
  { id: 'mars_base', name: '화성 기지', from: 60, kind: 'surface', revisit: true },
  { id: 'belt', name: '소행성대', from: 75, kind: 'cruise', revisit: true },
  { id: 'jupiter', name: '목성 궤도', from: 90, kind: 'orbit', revisit: true },
  { id: 'to_saturn', name: '토성으로 가는 길', from: 105, kind: 'cruise', revisit: false },
  { id: 'saturn', name: '토성 고리', from: 120, kind: 'orbit', revisit: true },
  { id: 'uranus', name: '천왕성 근처', from: 150, kind: 'orbit', revisit: true },
  { id: 'neptune', name: '해왕성 근처', from: 180, kind: 'orbit', revisit: true },
  { id: 'deep_space', name: '태양계 너머', from: 250, kind: 'cruise', revisit: true },
  { id: 'newworld', name: '우리의 행성', from: 365, kind: 'surface', revisit: true },
];

export function locationFor(count: number, launched: boolean): LocationInfo | null {
  if (!launched || count < 30) return null;
  let cur = LOCATIONS[0];
  for (const l of LOCATIONS) if (count >= l.from) cur = l;
  return cur;
}

export function locationInfo(id: LocationId) {
  return LOCATIONS.find((l) => l.id === id) as LocationInfo;
}

/** 다시 가 볼 수 있는 곳 (지나온 장소, 현재 위치 제외) */
export function revisitList(count: number, launched: boolean): LocationInfo[] {
  const cur = locationFor(count, launched);
  return LOCATIONS.filter((l) => l.revisit && count >= l.from && l.id !== cur?.id);
}

/** 획득 규칙 — 진행도 기준 (재방문에서도 현재 진행도를 쓴다: 이미 세운 기지는 그대로 보인다) */
export const EARNED = {
  moonFlag: 45,
  moonBase: 45,
  rover: 50,
  marsBase: 60,
  newWorld: 365,
} as const;

export interface Facts {
  count: number;
  initials: [string, string];
  shipName: string;
  planetName: string | null;
}

// ───────── 값 노이즈 (지형) ─────────
function hash2(x: number, y: number, s: number) {
  const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return h - Math.floor(h);
}
function vnoise2(x: number, y: number, s: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, s);
  const b = hash2(ix + 1, iy, s);
  const c = hash2(ix, iy + 1, s);
  const d = hash2(ix + 1, iy + 1, s);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}
function fbm2(x: number, y: number, s: number, oct = 5) {
  let a = 0.5;
  let v = 0;
  for (let i = 0; i < oct; i++) {
    v += a * (vnoise2(x, y, s + i * 17) - 0.5) * 2;
    x *= 2.03;
    y *= 2.03;
    a *= 0.5;
  }
  return v;
}

type TerrainKind = 'moon' | 'mars' | 'newworld';

/** 지형 높이 (평평한 착륙·기지 구역 반지름 FLAT 안은 0) */
export function terrainHeight(kind: TerrainKind, x: number, z: number) {
  const r = Math.hypot(x, z);
  const FLAT = kind === 'mars' ? 17 : 15;
  const f = THREE.MathUtils.smoothstep(r, FLAT, FLAT + 18);
  let h = 0;
  if (kind === 'moon') {
    h = fbm2(x * 0.03, z * 0.03, 3) * 2.2 + fbm2(x * 0.12, z * 0.12, 9, 3) * 0.35;
    for (const [cx, cz, cr] of CRATERS) {
      const d = Math.hypot(x - cx, z - cz) / cr;
      if (d < 1.6) h += d < 1 ? (d * d - 1) * cr * 0.18 : Math.exp(-(((d - 1) / 0.22) ** 2)) * cr * 0.07;
    }
  } else if (kind === 'mars') {
    const dune = Math.sin(x * 0.11 + z * 0.05 + fbm2(x * 0.02, z * 0.02, 5) * 3) * 0.5 + 0.5;
    h = dune * dune * 1.6 + fbm2(x * 0.025, z * 0.025, 7) * 3.5;
  } else {
    h = fbm2(x * 0.02, z * 0.02, 11) * 4.5 + fbm2(x * 0.09, z * 0.09, 13, 3) * 0.4;
  }
  return h * f;
}
const CRATERS: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  for (let i = 0; i < 46; i++) {
    const a = hash2(i, 1, 3) * Math.PI * 2;
    const r = 26 + hash2(i, 2, 3) * 100;
    out.push([Math.cos(a) * r, Math.sin(a) * r, 2 + Math.pow(hash2(i, 3, 3), 2) * 16]);
  }
  return out;
})();

function makeTerrain(kind: TerrainKind, q: 'hi' | 'mobile', w: World) {
  const size = 280;
  const seg = q === 'hi' ? 200 : 110;
  const g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, terrainHeight(kind, p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  const texName = kind === 'mars' ? 'sand' : 'regolith';
  const rep = 34;
  const load = (n: string, srgb: boolean) => {
    const t = new THREE.TextureLoader().load(`/our-universe/space/${n}_${q}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rep, rep);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const map = load(`${texName}_albedo`, true);
  const nrm = load(`${texName}_normal`, false);
  const tint = kind === 'moon' ? '#c9c4bd' : kind === 'mars' ? '#ffffff' : '#a9c2a8';
  const m = new THREE.MeshStandardMaterial({ map, normalMap: nrm, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.96, metalness: 0, color: tint });
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = w.stage.tier === 'high';
  mesh.name = 'terrain';
  const dispose = () => {
    g.dispose();
    m.dispose();
    map.dispose();
    nrm.dispose();
  };
  return { mesh, dispose };
}

/** 먼 산맥 띠 (화성·새 행성) — 안개와 섞여 깊이감 */
function makeMountains(kind: TerrainKind) {
  const N = 220;
  const R = 150;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const hh = 8 + (fbm2(Math.cos(a) * 3, Math.sin(a) * 3, kind === 'mars' ? 21 : 33, 5) + 0.6) * (kind === 'mars' ? 22 : 30);
    pos.push(Math.cos(a) * R, -4, Math.sin(a) * R, Math.cos(a) * (R + 10), Math.max(2, hh), Math.sin(a) * (R + 10));
    if (i < N) {
      const b = i * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: kind === 'mars' ? '#9a6446' : '#6f8a80', roughness: 1, side: THREE.DoubleSide, flatShading: true });
  const mesh = new THREE.Mesh(g, m);
  return { mesh, dispose: () => (g.dispose(), m.dispose()) };
}

/** 접촉 그림자 (모바일: 방사형 그라데이션 판) */
function blob(radius: number, opacity = 0.6) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, `rgba(0,0,0,${opacity})`);
  gr.addColorStop(0.55, `rgba(0,0,0,${opacity * 0.45})`);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.y = 0.02;
  mesh.renderOrder = 1;
  return { mesh, dispose: () => (geo.dispose(), m.dispose(), t.dispose()) };
}

export class SpaceView {
  readonly group = new THREE.Group();
  env: SpaceEnv;
  loc: LocationInfo;
  private disp: (() => void)[] = [];
  private updaters: ((dt: number, t: number) => void)[] = [];
  private offFrame: () => void;
  private prevEnv: THREE.Texture | null;
  private envTex: THREE.Texture;
  /** 기지 모듈 (건설 연출용) */
  modules: THREE.Object3D[] = [];
  lamps: THREE.PointLight[] = [];
  glowMats: THREE.MeshStandardMaterial[] = [];
  flag: THREE.Object3D | null = null;
  ready: Promise<void>;
  private disposed = false;

  constructor(private w: World, loc: LocationInfo, private facts: Facts, opts: { building?: boolean } = {}) {
    this.loc = loc;
    const q = w.quality;
    this.env = new SpaceEnv(q, w.stage.tier);
    w.stage.scene.add(this.env.group, this.group);
    this.group.name = `spaceview_${loc.id}`;
    w.hangar.group.visible = false;
    w.stage.scene.background = null;
    // 격납고 안개(#0d0c0b, 14~34m)가 남아 있으면 달 지면 원경이 검게 덮인다 (E-04·E-08) — 장소별 안개는 build 에서 다시 정한다
    w.stage.scene.fog = null;
    this.prevEnv = w.stage.scene.environment;
    this.envTex = createHangarEnv(w.stage.renderer, 'space');
    w.stage.scene.environment = this.envTex;
    w.stage.camera.far = 3000;
    w.stage.camera.updateProjectionMatrix();
    this.offFrame = w.stage.onFrame((dt, t) => {
      this.env.follow(w.stage.camera);
      this.env.update(dt, t);
      for (const u of this.updaters) u(dt, t);
    }, ORDER.VIEW);
    this.ready = this.build(opts.building ?? false);
  }

  private own(d: () => void) {
    this.disp.push(d);
  }

  private async glb(name: string, quality: 'hi' | 'mobile' = this.w.quality) {
    const g = await loadGLB(`${MODEL_BASE}/env-${name}-${quality}.glb`, this.w.timing);
    const root = g.scene.clone(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const n = (m.material as THREE.Material).name;
        m.material = this.w.mats.get(n);
        m.userData.matName = n;
        m.castShadow = this.w.stage.tier === 'high';
        m.receiveShadow = this.w.stage.tier === 'high';
      }
    });
    return root;
  }

  /** 모듈 장식: 이름판 데칼 · 조명 */
  private decorate(root: THREE.Object3D, plate: { title: string; sub: string }) {
    const decals: THREE.Object3D[] = [];
    root.traverse((o) => {
      if (o.name.endsWith('__decal')) decals.push(o);
    });
    for (const d of decals) {
      const tex = plateTexture(plate.title, plate.sub);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.3 });
      const geo = new THREE.PlaneGeometry(d.userData.w ?? 0.7, d.userData.h ?? 0.32);
      const m = new THREE.Mesh(geo, mat);
      const n = d.userData.normal as number[] | undefined;
      const nn = n ? new THREE.Vector3(n[0], n[2], -n[1]).normalize() : new THREE.Vector3(0, 0, 1);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nn);
      d.add(m);
      this.own(() => (geo.dispose(), mat.dispose(), tex.dispose()));
    }
    if (this.w.stage.tier === 'high') {
      let n = 0;
      root.traverse((o) => {
        if (n < 5 && (o.name.includes('__light') || o.name.includes('__beacon'))) {
          const L = new THREE.PointLight('#ffc98f', 0, o.userData.warm ? 9 : 6, 2);
          o.add(L);
          this.lamps.push(L);
          n++;
        }
      });
    }
  }

  /**
   * 장소의 기본 자세: 지상 = 착륙장치 전개, 궤도·항해 = 접힘 (E-06).
   * world.show() 가 fold 를 1 로 되돌린 뒤(청크 지연 로딩·이벤트 종료) 다시 불러 상태를 맞춘다.
   */
  applyRest() {
    const ship = this.w.ship;
    if (!ship || this.disposed) return;
    ship.fold.gear = this.loc.kind === 'surface' ? 1 : 0;
    ship.throttle = this.loc.kind === 'cruise' ? 0.12 : 0;
    ship.spin.on = false;
  }

  private async build(building: boolean) {
    const id = this.loc.id;
    const f = this.facts;
    const env = this.env;
    const ship = this.w.ship;
    if (ship) {
      ship.group.position.set(0, 0, 0);
      ship.group.rotation.set(0, 0, 0);
    }
    this.applyRest();
    const surface = this.loc.kind === 'surface';
    env.setAltitude(surface && id !== 'moon_surface' && id !== 'moon_base' ? 0.55 : 1);
    if (!surface && ship) {
      // 궤도·항해: 아주 느린 떠다님 (시간이 지나도 진행도와 무관한 순수 연출)
      this.updaters.push((_dt, t) => {
        ship.group.position.y = Math.sin(t * 0.45) * 0.08;
        ship.group.rotation.z = Math.sin(t * 0.3) * 0.015;
      });
    }
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    switch (id) {
      case 'earth_orbit':
        // 지구가 '바닥'이 아니라 둥근 행성으로 읽히도록 아래·뒤로 물려 림(대기 띠)이 보이게 (E-11)
        env.addBody('earth', V(0, -250, -230), 200);
        env.addBody('moon', V(-600, 140, -1500), 22);
        await this.satellite(V(14, 3, -22));
        break;
      case 'to_moon':
        env.addBody('earth', V(160, -40, 480), 46);
        env.addBody('moon', V(-60, 20, -700), 40);
        await this.satellite(V(-16, 4, -30));
        break;
      case 'moon_orbit':
        // 궤도 고도: 지표에서 충분히 떨어져 곡률·림이 보이게 (E-12)
        env.addBody('moon', V(0, -200, -260), 180);
        env.addBody('earth', V(-500, 160, -1300), 46);
        break;
      case 'moon_surface':
      case 'moon_base':
        env.setSkyTint({ zenith: '#000000', horizon: '#000000', ground: '#000000' });
        env.setAltitude(1);
        env.setDust(0.25);
        env.addBody('earth', V(-420, 95, -1150), 52);
        this.ground('moon');
        await this.scatter('moon');
        if (f.count >= EARNED.moonFlag || building) await this.moonFlag(V(-3.2, 0, 3.6));
        if (f.count >= EARNED.moonBase || building) await this.base('moonbase', 'MB_', { title: `${f.shipName} 달 기지`, sub: `${f.initials[0]} ♥ ${f.initials[1]} · 고요의 바다` }, building);
        break;
      case 'to_mars':
        env.addBody('mars', V(-120, -20, -900), 60);
        env.addBody('earth', V(300, 60, 900), 10);
        break;
      case 'mars_base':
        // 붉은 하늘·지면 반사: 키광을 따뜻하게, 반구광 아래쪽을 지면색으로 (E-17)
        env.sun.color.set('#ffd9b3');
        env.fill.color.set('#ffc8a2');
        env.fill.groundColor.set('#9a5634');
        env.fill.intensity = 0.75;
        env.setSkyTint(SKY_TINT.mars);
        env.setAltitude(0.32);
        env.setStarK(0.6);
        this.w.stage.scene.fog = new THREE.Fog('#c39b7a', 45, 175);
        this.own(() => (this.w.stage.scene.fog = null));
        this.ground('mars');
        this.mountains('mars');
        await this.scatter('mars');
        if (f.count >= EARNED.marsBase || building) await this.base('marsbase', 'MS_', { title: `${f.shipName} 화성 기지`, sub: `${f.initials[0]} ♥ ${f.initials[1]} · 붉은 언덕` }, building);
        if (f.count >= EARNED.rover) await this.rover(!building);
        break;
      case 'belt':
        // 바위 그림자 면이 순흑이 되지 않도록 반사광(차가운 하늘 + 따뜻한 반사) 보강 (E-07)
        env.fill.color.set('#b9c6e6');
        env.fill.groundColor.set('#5a4b3e');
        env.fill.intensity = 0.9;
        env.addBody('jupiter', V(400, -60, -1600), 70);
        await this.asteroids();
        break;
      case 'jupiter':
        env.addBody('jupiter', V(40, -260, -380), 300);
        env.setSunScale(0.5);
        break;
      case 'to_saturn':
        env.addBody('saturn', V(-200, -30, -1400), 60);
        env.addBody('jupiter', V(500, 40, 1200), 40);
        env.setSunScale(0.45);
        break;
      case 'saturn': {
        const b = env.addBody('saturn', V(-60, -120, -620), 170);
        if (b) b.group.rotation.z = 0.32;
        env.setSunScale(0.35);
        this.ice();
        break;
      }
      case 'uranus':
        env.addBody('uranus', V(80, -120, -520), 150);
        env.setSunScale(0.25);
        break;
      case 'neptune':
        env.addBody('neptune', V(-100, -110, -480), 140);
        env.setSunScale(0.2);
        break;
      case 'deep_space':
        env.setSunScale(0.08);
        env.setStarK(1.6);
        this.heliopause();
        break;
      case 'newworld':
        env.setSkyTint(SKY_TINT.newworld);
        env.setAltitude(0.4);
        env.setStarK(0.8);
        this.w.stage.scene.fog = new THREE.Fog('#c9b9a0', 50, 190);
        this.own(() => (this.w.stage.scene.fog = null));
        env.addBody('moon', V(300, 240, -900), 30);
        // 지평선 위로 떠오른 고리 거대행성 — '마당'이 아니라 낯선 행성의 스케일 단서 (E-18)
        {
          const gi = env.addBody('saturn', V(-520, 70, -1250), 230);
          if (gi) gi.group.rotation.z = -0.38;
        }
        this.ground('newworld');
        this.mountains('newworld');
        if (f.count >= EARNED.newWorld || building) {
          await this.moonFlag(V(-3.0, 0, 3.4));
          await this.base('newworld', 'NW_', { title: f.planetName || '우리의 행성', sub: `${f.shipName} · ${f.initials[0]} ♥ ${f.initials[1]}` }, building);
          this.matteDome();
        }
        break;
    }
    if (surface && ship) {
      const s = blob(ship.meta.radius * 1.6, 0.65);
      this.group.add(s.mesh);
      this.own(s.dispose);
      if (this.w.stage.tier === 'high') {
        const sun = env.sun;
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        const c = sun.shadow.camera;
        c.left = -22;
        c.right = 22;
        c.top = 22;
        c.bottom = -22;
        c.near = 1;
        c.far = 120;
        sun.position.copy(env.sunDir).multiplyScalar(50);
        sun.shadow.bias = -0.0005;
        sun.shadow.normalBias = 0.03;
        ship.group.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).castShadow = true) : undefined));
      }
    }
  }

  private ground(kind: TerrainKind) {
    const t = makeTerrain(kind, this.w.quality, this.w);
    this.group.add(t.mesh);
    this.own(t.dispose);
  }

  /**
   * 지면 바위·자갈 (E-13): 소행성 바위 GLB 를 인스턴스로 흩뿌려 스케일 단서를 만든다.
   * 기지·패드 구역(반지름 FLAT)에는 큰 바위를 두지 않고 작은 자갈만, 높이는 terrainHeight 에 맞춰 반쯤 묻는다.
   */
  private async scatter(kind: TerrainKind) {
    // 수백 개 인스턴스라 항상 저폴리(mobile) 바위를 쓴다 — hi 바위로는 화성 장면이 430만 삼각형이었다 (OQ-26)
    const g = await this.glb('rocks', 'mobile');
    if (this.disposed) return;
    const variants = g.children.filter((o) => o.name.startsWith('ROCK_'));
    if (!variants.length) return;
    const tier = this.w.stage.tier;
    const big = tier === 'high' ? 54 : tier === 'mid' ? 36 : 20;
    const small = tier === 'high' ? 150 : tier === 'mid' ? 100 : 50;
    const tint = new THREE.Color(kind === 'mars' ? '#a0603e' : '#8d8984');
    const mtx = new THREE.Matrix4();
    const qq = new THREE.Quaternion();
    const e = new THREE.Euler();
    const sv = new THREE.Vector3();
    const pv = new THREE.Vector3();
    const FLAT = kind === 'mars' ? 17 : 15;
    let seed = 500;
    const rnd = () => hash2(seed++, 11, 77);
    variants.forEach((v, vi) => {
      const meshes: THREE.Mesh[] = [];
      v.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
      const nb = Math.ceil(big / variants.length);
      const ns = Math.ceil(small / variants.length);
      const mats: THREE.Matrix4[] = [];
      const pebbles: THREE.Matrix4[] = [];
      for (let i = 0; i < nb + ns; i++) {
        const isBig = i < nb;
        const a = rnd() * Math.PI * 2;
        const r = isBig ? FLAT + 2 + Math.pow(rnd(), 0.8) * 95 : 5.5 + rnd() * 60;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        // 화성 기지 모듈 구역(+x)·착륙 패드는 비운다
        if (!isBig && (Math.hypot(x, z) < 5.2 || (kind === 'mars' && x > 0 && x < 16 && z > -9 && z < 9))) continue;
        const sc = isBig ? 0.35 + Math.pow(rnd(), 2.2) * 1.6 : 0.06 + rnd() * 0.16;
        e.set(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28);
        qq.setFromEuler(e);
        sv.set(sc * (0.8 + rnd() * 0.5), sc * (0.55 + rnd() * 0.3), sc * (0.8 + rnd() * 0.5));
        pv.set(x, terrainHeight(kind, x, z) + sv.y * 0.18, z);
        (isBig ? mats : pebbles).push(mtx.compose(pv, qq, sv).clone());
      }
      for (const m of meshes) {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.color.copy(tint);
        this.own(() => mat.dispose());
        // 큰 바위만 그림자를 드리운다 (자갈은 그림자 패스 비용 대비 보이지 않음)
        for (const [list, cast] of [[mats, tier === 'high'], [pebbles, false]] as const) {
          if (!list.length) continue;
          const im = new THREE.InstancedMesh(m.geometry, mat, list.length);
          list.forEach((mm, i) => im.setMatrixAt(i, mm));
          im.instanceMatrix.needsUpdate = true;
          im.castShadow = cast;
          im.receiveShadow = tier === 'high';
          im.name = `scatter_${vi}`;
          im.computeBoundingSphere();
          this.group.add(im);
          this.own(() => im.dispose());
        }
      }
    });
  }

  private mountains(kind: TerrainKind) {
    const m = makeMountains(kind);
    this.group.add(m.mesh);
    this.own(m.dispose);
  }

  private async satellite(at: THREE.Vector3) {
    const s = await this.glb('satellite');
    if (this.disposed) return;
    s.position.copy(at);
    s.scale.setScalar(1.2);
    this.group.add(s);
    this.updaters.push((dt, t) => {
      s.rotation.y += dt * 0.05;
      s.position.y = at.y + Math.sin(t * 0.2) * 0.4;
    });
  }

  private async moonFlag(at: THREE.Vector3) {
    const fl = await this.glb('flag');
    if (this.disposed) return;
    const cloth = fl.getObjectByName('FLAG_cloth');
    if (cloth) {
      const tex = flagTexture(this.facts.initials, this.facts.shipName);
      cloth.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.userData.matName === 'flag_cloth' && m.geometry.attributes.uv) {
          const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, side: THREE.DoubleSide });
          m.material = mat;
          this.own(() => mat.dispose());
        }
      });
      this.own(() => tex.dispose());
    }
    fl.position.copy(at);
    fl.rotation.y = 0.5;
    this.group.add(fl);
    this.flag = fl;
    const b = blob(0.5, 0.5);
    b.mesh.position.set(at.x, 0.02, at.z);
    this.group.add(b.mesh);
    this.own(b.dispose);
  }

  private async base(file: string, prefix: string, plate: { title: string; sub: string }, building: boolean) {
    const root = await this.glb(file);
    if (this.disposed) return;
    this.decorate(root, plate);
    // 모듈 순서 = GLB 자식 순서 (env_assets.py 가 건설 순서대로 만든다)
    this.modules = root.children.filter((o) => o.name.startsWith(prefix));
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && /glow/.test(m.userData.matName ?? '')) {
        // 건설 연출에서 불이 들어오도록 모듈별 재질 복제
        const c = (m.material as THREE.MeshStandardMaterial).clone();
        m.material = c;
        this.glowMats.push(c);
        this.own(() => c.dispose());
      }
    });
    // 모듈 접지 그림자
    for (const mod of this.modules) {
      const bb = new THREE.Box3().setFromObject(mod);
      const sz = bb.getSize(new THREE.Vector3());
      // 작은 소품(등·표지판·계단)도 접지 음영을 받는다 (E-09) — 가는 기둥은 작게
      if (sz.x < 0.12 && sz.z < 0.12) continue;
      const b = blob(Math.max(0.35, Math.max(sz.x, sz.z) * 0.62), sz.y > 1 && Math.max(sz.x, sz.z) < 0.5 ? 0.35 : 0.45);
      const c = bb.getCenter(new THREE.Vector3());
      b.mesh.position.set(c.x, 0.015, c.z);
      mod.add(b.mesh);
      b.mesh.position.sub(mod.position);
      this.own(b.dispose);
    }
    this.group.add(root);
    if (building) {
      for (const m of this.modules) m.visible = false;
      this.setLights(0);
    } else this.setLights(1);
  }

  /** 365 관측소 돔: 거울 금속(accent) 대신 무광 세라믹 틸 — 온기호의 크림/틸 재질 언어에 맞춤 (E-18) */
  private matteDome() {
    const obs = this.modules.find((m) => m.name === 'NW_observatory');
    if (!obs) return;
    const mat = new THREE.MeshStandardMaterial({ color: '#5f8f8a', roughness: 0.62, metalness: 0.05 });
    obs.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.matName === 'accent') m.material = mat;
    });
    this.own(() => mat.dispose());
  }

  setLights(k: number) {
    for (const m of this.glowMats) m.emissiveIntensity = (m.userData.ei0 ??= m.emissiveIntensity) * k;
    for (const L of this.lamps) L.intensity = 6 * k;
    if (this.flag) this.flag.visible = k > 0 || this.flag.visible;
  }

  /**
   * 탐사 로버 (50편 획득 장비) — 착륙 패드 뒤 빈 구역(패드 r4.4 와 돔 x≥4.9 사이, x −1.5~2.5, z −8.4)을
   * 천천히 오가며 멈춰 서서 마스트를 돌린다. 세로 화면의 기본 카메라(az 34)에서 우주선 오른쪽 뒤로 보이는 고정 슬롯 (E-16).
   */
  private async rover(drive = true) {
    const r = await this.glb('rover');
    if (this.disposed) return;
    const rv = r.getObjectByName('ROVER') ?? r;
    const wheels: THREE.Object3D[] = [];
    let mast: THREE.Object3D | null = null;
    r.traverse((o) => {
      if (/ROVER__wheel_\d/.test(o.name)) wheels.push(o);
      if (o.name === 'ROVER__mast') mast = o;
    });
    const rest = wheels.map((wh) => wh.quaternion.clone());
    const b = blob(1.1, 0.55);
    rv.add(b.mesh);
    this.own(b.dispose);
    this.group.add(r);
    const X0 = 0.5;
    const A = 2.0;
    const Z = -8.6;
    const q = new THREE.Quaternion();
    const ax = new THREE.Vector3(0, 0, 1);
    rv.rotation.y = -0.08;
    const place = (t: number) => {
      // 사인 왕복 + 양 끝에서 잠시 머묾 (pow 로 끝을 납작하게)
      const s = Math.sin(t * 0.09);
      const x = X0 + A * Math.sign(s) * Math.pow(Math.abs(s), 0.7);
      rv.position.set(x, 0, Z + (x - X0) * 0.08);
      const roll = (x - X0) / 0.26;
      wheels.forEach((wh, i) => wh.quaternion.copy(rest[i]).multiply(q.setFromAxisAngle(ax, -roll)));
      if (mast) (mast as THREE.Object3D).rotation.y = Math.sin(t * 0.3) * 0.8;
    };
    place(drive ? 0 : 7);
    if (drive) this.updaters.push((_dt, t) => place(t));
  }

  private async asteroids() {
    // hi 바위는 개당 수천 삼각형 — 고사양에서만 쓰고 개수도 줄인다 (소행성대 160만 → 약 100만, OQ-26)
    const g = await this.glb('rocks', this.w.stage.tier === 'high' ? 'hi' : 'mobile');
    if (this.disposed) return;
    const variants = g.children.filter((o) => o.name.startsWith('ROCK_'));
    const per = this.w.stage.tier === 'high' ? 26 : this.w.stage.tier === 'mid' ? 22 : 12;
    // 배치: 우주선 주변 반지름 16~90 m 껍질, 서로 겹치지 않게(경계 구 기준 거절 표집)
    const placed: { p: THREE.Vector3; r: number }[] = [];
    const field = new THREE.Group();
    const rnd = (i: number) => hash2(i, 7, 41);
    let seed = 0;
    const inst: { mesh: THREE.InstancedMesh; data: { p: THREE.Vector3; s: number; axis: THREE.Vector3; w: number }[] }[] = [];
    for (const v of variants) {
      const meshes: THREE.Mesh[] = [];
      v.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
      const data: { p: THREE.Vector3; s: number; axis: THREE.Vector3; w: number }[] = [];
      for (let k = 0; k < per; k++) {
        for (let tries = 0; tries < 30; tries++) {
          seed++;
          const s = 0.4 + Math.pow(rnd(seed), 2.4) * 4.2;
          const dir = new THREE.Vector3(rnd(seed + 1) - 0.5, (rnd(seed + 2) - 0.5) * 0.35, rnd(seed + 3) - 0.5).normalize();
          const dist = 16 + s * 1.8 + rnd(seed + 4) * 74;
          const p = dir.multiplyScalar(dist);
          const r = s * 1.9;
          if (placed.every((o) => o.p.distanceTo(p) > o.r + r)) {
            placed.push({ p, r });
            data.push({ p, s, axis: new THREE.Vector3(rnd(seed + 5) - 0.5, rnd(seed + 6) - 0.5, rnd(seed + 7) - 0.5).normalize(), w: 0.05 + rnd(seed + 8) * 0.25 });
            break;
          }
        }
      }
      for (const m of meshes) {
        // 우주 바위: 알베도 0.3~0.4 수준으로 (원래 0.25 미만이라 그늘 면이 순흑으로 보였다, E-07)
        const rm = (m.material as THREE.MeshStandardMaterial).clone();
        rm.color.multiplyScalar(1.7);
        rm.roughness = 0.9;
        this.own(() => rm.dispose());
        const im = new THREE.InstancedMesh(m.geometry, rm, data.length);
        im.castShadow = false;
        im.frustumCulled = false;
        field.add(im);
        inst.push({ mesh: im, data });
      }
    }
    this.group.add(field);
    const mtx = new THREE.Matrix4();
    const qq = new THREE.Quaternion();
    const sv = new THREE.Vector3();
    const upd = (t: number) => {
      for (const { mesh, data } of inst) {
        data.forEach((d, i) => {
          qq.setFromAxisAngle(d.axis, t * d.w);
          sv.setScalar(d.s);
          mtx.compose(d.p, qq, sv);
          mesh.setMatrixAt(i, mtx);
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    };
    upd(0);
    // 바위장 전체가 하나로 천천히 회전 (서로 관통하지 않고 우주선·카메라 반경 14m 안으로 들어오지 않음)
    this.updaters.push((dt, t) => {
      field.rotation.y += dt * 0.006;
      upd(t);
    });
    this.w.stage.controls.maxDistance = Math.min(this.w.stage.controls.maxDistance, 13);
  }

  /** 헬리오포즈 껍질 (uFlash 로 통과 순간 밝아짐) */
  helioMat: THREE.ShaderMaterial | null = null;

  /**
   * 태양계 너머: 태양풍이 멎는 경계를 거대한 반투명 곡면으로 (E-14).
   * 우주선은 껍질 안쪽 면 가까이(약 25m) 있어 정면에 경계가 오로라처럼 휘어 보이고, 가장자리(접선)일수록 밝다.
   */
  private heliopause() {
    const g = new THREE.SphereGeometry(260, 96, 48);
    const m = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uFlash: { value: 0 } },
      vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uT; uniform float uFlash; varying vec3 vN; varying vec3 vW;
        float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float n2(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec3 v = normalize(cameraPosition - vW);
          float f = 1.0 - abs(dot(normalize(vN), v));
          float rim = pow(f, 2.2);
          vec2 q = vW.xy * 0.018 + vec2(uT * 0.02, -uT * 0.013);
          float bands = n2(q) * 0.6 + n2(q * 2.7 + 3.1) * 0.4;
          float curtain = smoothstep(0.35, 0.95, bands);
          vec3 c = mix(vec3(0.28, 0.55, 1.0), vec3(0.85, 0.45, 1.0), curtain);
          c = mix(c, vec3(1.0, 0.86, 0.62), rim * 0.35);
          float a = rim * 0.7 + curtain * 0.45 + 0.08 + uFlash * 0.5;
          gl_FragColor = vec4(c * (0.8 + uFlash * 2.0), a);
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const shell = new THREE.Mesh(g, m);
    shell.position.set(0, 30, 232);
    shell.frustumCulled = false;
    shell.renderOrder = -5;
    this.group.add(shell);
    this.helioMat = m;
    this.own(() => (g.dispose(), m.dispose()));
    this.updaters.push((_dt, t) => (m.uniforms.uT.value = t));
    // 태양풍 입자: 태양 쪽에서 흘러와 경계 앞에서 느려지며 사라짐
    const n = this.w.stage.tier === 'low' ? 260 : 700;
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set([(hash2(i, 1, 9) - 0.5) * 90, (hash2(i, 2, 9) - 0.5) * 50, (hash2(i, 3, 9) - 0.5) * 90], i * 3);
      seed[i] = hash2(i, 4, 9);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pg.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const pm = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 } },
      vertexShader: `attribute float seed; uniform float uT; varying float vA;
        void main(){ vec3 p = position; float k = fract(seed + uT * 0.035); p.z += 45.0 - k * 90.0; p.x *= 1.0 + k * 0.3;
          vA = sin(k * 3.14159) * (0.35 + seed * 0.65);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = (1.2 + seed * 2.2) * 30.0 / max(1.0, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float r = dot(c,c); if (r > 0.25) discard; gl_FragColor = vec4(0.75, 0.85, 1.0, (0.25 - r) * 3.0 * vA); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(pg, pm);
    pts.frustumCulled = false;
    this.group.add(pts);
    this.own(() => (pg.dispose(), pm.dispose()));
    this.updaters.push((_dt, t) => (pm.uniforms.uT.value = t));
  }

  private ice() {
    const n = this.w.stage.tier === 'high' ? 2200 : 1100;
    const pos = new Float32Array(n * 3);
    const sz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = hash2(i, 1, 5) * Math.PI * 2;
      const r = 7 + hash2(i, 2, 5) * 60;
      pos.set([Math.cos(a) * r, (hash2(i, 3, 5) - 0.5) * 1.4 - 2.5, Math.sin(a) * r], i * 3);
      sz[i] = 0.4 + Math.pow(hash2(i, 4, 5), 3) * 3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('size', new THREE.BufferAttribute(sz, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: `attribute float size; varying float vD; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vD = -mv.z; gl_PointSize = size * 40.0 / max(1.0, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vD; void main(){ vec2 c = gl_PointCoord - 0.5; float r = dot(c,c); if (r > 0.25) discard; float a = (0.25 - r) * 3.0 * smoothstep(1.5, 5.0, vD);
        gl_FragColor = vec4(vec3(0.92, 0.95, 1.0), a); }`,
      transparent: true,
      depthWrite: false,
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    this.group.add(pts);
    this.own(() => (g.dispose(), m.dispose()));
    this.updaters.push((dt) => (pts.rotation.y += dt * 0.01));
  }

  /** 장소별 기본 카메라 */
  defaultView(): { target: THREE.Vector3; dist: number; az: number; el: number; minD: number; maxD: number; maxPolar: number } {
    const h = this.w.ship?.meta.height ?? 4.3;
    const k = this.loc.kind;
    if (k === 'surface') {
      if (this.loc.id === 'moon_surface') return { target: new THREE.Vector3(0, h * 0.45, 0), dist: h * 2.6, az: 24, el: 10, minD: 3, maxD: 26, maxPolar: Math.PI * 0.47 };
      // 365: 낮은 앵글로 하늘(고리 행성)이 화면 위쪽을 채우게
      if (this.loc.id === 'newworld') return { target: new THREE.Vector3(2.2, h * 0.95, -0.6), dist: 17, az: 30, el: 4, minD: 3, maxD: 32, maxPolar: Math.PI * 0.49 };
      return { target: new THREE.Vector3(2.5, h * 0.35, -1.2), dist: 16, az: 34, el: 15, minD: 3, maxD: 32, maxPolar: Math.PI * 0.47 };
    }
    return { target: new THREE.Vector3(0, h * 0.5, 0), dist: h * 2.5, az: 22, el: 10, minD: 2.6, maxD: this.loc.id === 'belt' ? 13 : 24, maxPolar: Math.PI * 0.9 };
  }

  dispose() {
    this.disposed = true;
    this.offFrame();
    for (const d of this.disp) d();
    for (const L of this.lamps) L.dispose();
    this.group.removeFromParent();
    this.env.dispose();
    this.envTex.dispose();
    this.w.stage.scene.environment = this.prevEnv;
    this.w.stage.scene.fog = null;
  }
}
