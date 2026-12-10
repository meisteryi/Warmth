/**
 * 우주 환경 — 하늘 돔(고도에 따라 파랑→검정), 별, 행성(절차적 셰이더), 고리, 목적지 특별 장면 소품
 * 텍스처 파일 없이 셰이더 노이즈로 행성 표면을 만든다.
 */
import * as THREE from 'three';
import type { BodyId } from '@/features/our-universe/journey';

const SKY_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const SKY_FS = `uniform float uAlt; uniform vec3 uSun; varying vec3 vDir;
void main(){
  float h = vDir.y;
  vec3 ground = vec3(0.55,0.62,0.7);
  vec3 zenithDay = vec3(0.18,0.42,0.82);
  vec3 horizonDay = vec3(0.72,0.84,0.95);
  vec3 dayCol = mix(horizonDay, zenithDay, smoothstep(-0.05, 0.6, h));
  dayCol = mix(ground, dayCol, smoothstep(-0.2, 0.0, h));
  vec3 spaceCol = vec3(0.004,0.006,0.014);
  // 높아질수록 하늘이 검게, 지평선에 얇은 푸른 띠만 남는다
  float a = smoothstep(0.0, 1.0, uAlt);
  vec3 limb = vec3(0.25,0.55,1.0) * exp(-abs(h + 0.05) * 18.0) * (1.0 - a * 0.4);
  vec3 col = mix(dayCol, spaceCol, a) + limb * a;
  float sun = pow(max(dot(vDir, normalize(uSun)), 0.0), 600.0) * 6.0 + pow(max(dot(vDir, normalize(uSun)), 0.0), 12.0) * 0.25;
  gl_FragColor = vec4(col + vec3(1.0,0.93,0.8) * sun, 1.0);
}`;

const PLANET_VS = `varying vec3 vN; varying vec3 vP; varying vec3 vV;
void main(){ vN = normalize(normalMatrix * normal); vP = position; vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const PLANET_FS = `uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform float uBands; uniform float uSeed; uniform vec3 uSunV; uniform vec3 uAtmo; uniform float uTime; uniform float uCity;
varying vec3 vN; varying vec3 vP; varying vec3 vV;
float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)) + uSeed) * 43758.5453); }
float n3(vec3 p){ vec3 i = floor(p); vec3 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x), mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x), f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x), mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x), f.y), f.z); }
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * n3(p); p *= 2.03; a *= 0.5; } return s; }
void main(){
  vec3 p = normalize(vP);
  float n = fbm(p * 3.0 + vec3(uSeed));
  float bands = uBands > 0.0 ? sin(p.y * uBands + fbm(p * 4.0) * 3.0 + uTime * 0.02) * 0.5 + 0.5 : n;
  vec3 col = mix(uA, uB, smoothstep(0.35, 0.65, bands));
  col = mix(col, uC, smoothstep(0.62, 0.8, n) * (uBands > 0.0 ? 0.35 : 1.0));
  float diff = max(dot(normalize(vN), normalize(uSunV)), 0.0);
  float rim = pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 3.0);
  vec3 lit = col * (0.04 + diff * 1.1) + uAtmo * rim * (0.25 + diff);
  // 밤쪽 도시 불빛 (지구)
  lit += vec3(1.0,0.75,0.4) * uCity * step(0.72, n3(p * 60.0)) * smoothstep(0.1, -0.2, dot(normalize(vN), normalize(uSunV))) * 0.6;
  gl_FragColor = vec4(lit, 1.0);
}`;

const ATMO_FS = `uniform vec3 uAtmo; uniform vec3 uSunV; varying vec3 vN; varying vec3 vP; varying vec3 vV;
void main(){ float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.5); float lit = 0.25 + max(dot(normalize(vN), normalize(uSunV)), 0.0);
  gl_FragColor = vec4(uAtmo * rim * lit * 1.4, rim * lit); }`;

interface BodyLook { a: string; b: string; c: string; bands: number; atmo: string; radius: number; rings?: boolean; city?: number; tilt?: number }

export const BODY_LOOK: Record<BodyId, BodyLook> = {
  earth: { a: '#1d4a8a', b: '#2f6db0', c: '#5f7f4a', bands: 0, atmo: '#6fb6ff', radius: 60, city: 1 },
  moon: { a: '#7d7a76', b: '#a6a39d', c: '#5d5b58', bands: 0, atmo: '#000000', radius: 18 },
  mars: { a: '#8a3c22', b: '#b9653a', c: '#e1b08a', bands: 0, atmo: '#d48a66', radius: 28 },
  belt: { a: '#5c5650', b: '#7a7068', c: '#3e3a36', bands: 0, atmo: '#000000', radius: 6 },
  jupiter: { a: '#b48a62', b: '#e8d6bb', c: '#c0603a', bands: 22, atmo: '#e8c69c', radius: 90 },
  saturn: { a: '#c9ae7e', b: '#ecdcb8', c: '#a88a5c', bands: 18, atmo: '#f0dcb0', radius: 75, rings: true, tilt: 0.42 },
  uranus: { a: '#8fd0d4', b: '#b9e8e6', c: '#6fb6bd', bands: 6, atmo: '#bff4f2', radius: 50, tilt: 1.4 },
  neptune: { a: '#2a4fb0', b: '#4f7fe0', c: '#1b2f7a', bands: 9, atmo: '#7fa8ff', radius: 48 },
  heliopause: { a: '#20122e', b: '#3b2456', c: '#140a20', bands: 0, atmo: '#c49cff', radius: 0 },
  newworld: { a: '#2f6a6a', b: '#c9a06a', c: '#e9dcc0', bands: 0, atmo: '#ffd9b0', radius: 55, city: 0 },
};

export class SpaceEnv {
  readonly group = new THREE.Group();
  readonly sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  readonly stars: THREE.Points;
  private starMat: THREE.PointsMaterial;
  planet: THREE.Group | null = null;
  private planetMats: THREE.ShaderMaterial[] = [];
  readonly sun = new THREE.DirectionalLight('#fff1dc', 2.6);
  readonly fill = new THREE.HemisphereLight('#9fb8ff', '#0a0a10', 0.25);
  private disposables: { dispose: () => void }[] = [];
  readonly sunDir = new THREE.Vector3(1, 0.35, 0.4).normalize();

  constructor() {
    this.group.name = 'space';
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { uAlt: { value: 0 }, uSun: { value: this.sunDir.clone() } },
      vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.group.add(this.sky);
    const N = 2600;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(820);
      pos.set([v.x, v.y, v.z], i * 3);
      const t = Math.random();
      const c = new THREE.Color().setHSL(0.08 + t * 0.55, 0.35 * Math.random(), 0.75 + Math.random() * 0.25);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.starMat = new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false });
    this.stars = new THREE.Points(sg, this.starMat);
    this.stars.frustumCulled = false;
    this.group.add(this.stars);
    this.sun.position.copy(this.sunDir).multiplyScalar(50);
    this.group.add(this.sun, this.sun.target, this.fill);
  }

  /** 0 = 지상의 낮 하늘, 1 = 우주 */
  setAltitude(a: number) {
    this.skyMat.uniforms.uAlt.value = a;
    this.starMat.opacity = Math.max(0, (a - 0.55) / 0.45);
  }

  /** 카메라를 따라다니는 배경 (시차 없이) */
  follow(cam: THREE.Camera) {
    this.sky.position.copy(cam.position);
    this.stars.position.copy(cam.position);
  }

  setPlanet(body: BodyId | null, at = new THREE.Vector3(0, -70, -40)) {
    if (this.planet) {
      this.planet.removeFromParent();
      this.planet.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      for (const m of this.planetMats) m.dispose();
      this.planetMats = [];
      this.planet = null;
    }
    if (!body) return;
    const L = BODY_LOOK[body];
    if (L.radius <= 0) return;
    const g = new THREE.Group();
    const u = {
      uA: { value: new THREE.Color(L.a) }, uB: { value: new THREE.Color(L.b) }, uC: { value: new THREE.Color(L.c) },
      uBands: { value: L.bands }, uSeed: { value: body.length * 3.7 }, uSunV: { value: new THREE.Vector3() },
      uAtmo: { value: new THREE.Color(L.atmo) }, uTime: { value: 0 }, uCity: { value: L.city ?? 0 },
    };
    const pm = new THREE.ShaderMaterial({ uniforms: u, vertexShader: PLANET_VS, fragmentShader: PLANET_FS });
    this.planetMats.push(pm);
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(L.radius, 96, 64), pm);
    g.add(sphere);
    if (L.atmo !== '#000000') {
      const am = new THREE.ShaderMaterial({
        uniforms: { uAtmo: u.uAtmo, uSunV: u.uSunV }, vertexShader: PLANET_VS, fragmentShader: ATMO_FS,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide,
      });
      this.planetMats.push(am);
      g.add(new THREE.Mesh(new THREE.SphereGeometry(L.radius * 1.04, 64, 48), am));
    }
    if (L.rings) {
      const rg = new THREE.RingGeometry(L.radius * 1.35, L.radius * 2.3, 160, 4);
      const rm = new THREE.ShaderMaterial({
        uniforms: { uIn: { value: L.radius * 1.35 }, uOut: { value: L.radius * 2.3 } },
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `uniform float uIn; uniform float uOut; varying vec3 vP;
          float h(float x){ return fract(sin(x*91.7)*43758.5); }
          void main(){ float r = (length(vP.xy) - uIn) / (uOut - uIn); float b = h(floor(r * 90.0)); float gap = smoothstep(0.55,0.57,r) * (1.0 - smoothstep(0.6,0.62,r));
            float a = (0.25 + 0.6 * b) * (1.0 - gap) * smoothstep(0.0,0.05,r) * (1.0 - smoothstep(0.95,1.0,r));
            gl_FragColor = vec4(vec3(0.92,0.84,0.7) * (0.6 + 0.4 * b), a * 0.85); }`,
        transparent: true, side: THREE.DoubleSide, depthWrite: false,
      });
      this.planetMats.push(rm);
      const ring = new THREE.Mesh(rg, rm);
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
    }
    g.rotation.z = L.tilt ?? 0.2;
    g.position.copy(at);
    this.planet = g;
    this.group.add(g);
  }

  update(dt: number, t: number) {
    if (this.planet) {
      this.planet.children[0].rotation.y += dt * 0.01;
      for (const m of this.planetMats) if (m.uniforms.uTime) m.uniforms.uTime.value = t;
    }
  }

  /** 뷰 공간 태양 방향 갱신 (카메라 행렬 필요) */
  syncSun(cam: THREE.Camera) {
    const v = this.sunDir.clone().transformDirection(cam.matrixWorldInverse);
    for (const m of this.planetMats) if (m.uniforms.uSunV) (m.uniforms.uSunV.value as THREE.Vector3).copy(v);
  }

  own(d: { dispose: () => void }) {
    this.disposables.push(d);
  }

  dispose() {
    this.setPlanet(null);
    this.sky.geometry.dispose();
    this.skyMat.dispose();
    this.stars.geometry.dispose();
    this.starMat.dispose();
    for (const d of this.disposables) d.dispose();
    this.group.removeFromParent();
  }
}

/** 두 사람 이니셜 깃발 (달 착륙) */
export function makeFlag(initials: [string, string], shipName: string) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.4, 8), new THREE.MeshStandardMaterial({ color: '#d8d8dc', metalness: 1, roughness: 0.3 }));
  pole.position.y = 0.7;
  g.add(pole);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const x = c.getContext('2d') as CanvasRenderingContext2D;
  x.fillStyle = '#efe4d2';
  x.fillRect(0, 0, 512, 320);
  x.fillStyle = '#b5774f';
  x.fillRect(0, 270, 512, 50);
  x.fillStyle = '#3a2a20';
  x.font = '700 120px "Pretendard", system-ui, sans-serif';
  x.textAlign = 'center';
  x.fillText(`${initials[0]} · ${initials[1]}`, 256, 170);
  x.font = '600 36px "Pretendard", system-ui, sans-serif';
  x.fillText(shipName, 256, 230);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.39, 12, 4), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.8 }));
  cloth.position.set(0.32, 1.18, 0);
  g.add(cloth);
  const base = cloth.geometry.attributes.position.array.slice() as Float32Array;
  g.userData.wave = (t: number, k: number) => {
    const arr = cloth.geometry.attributes.position.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const u = (base[i] + 0.31) / 0.62;
      arr[i + 2] = Math.sin(base[i] * 9 + t * 2.4) * 0.02 * u * k;
    }
    cloth.geometry.attributes.position.needsUpdate = true;
  };
  g.userData.dispose = () => {
    pole.geometry.dispose();
    (pole.material as THREE.Material).dispose();
    cloth.geometry.dispose();
    (cloth.material as THREE.MeshStandardMaterial).dispose();
    tex.dispose();
  };
  return g;
}

/** 소행성대: 인스턴싱 바위 */
export function makeAsteroids(count: number, radius: number) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    v.multiplyScalar(0.75 + Math.random() * 0.5);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: '#6d665e', roughness: 0.95, metalness: 0.05, flatShading: true });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m = new THREE.Matrix4();
  const spin: { axis: THREE.Vector3; speed: number; pos: THREE.Vector3; s: number }[] = [];
  for (let i = 0; i < count; i++) {
    const pos = new THREE.Vector3((Math.random() - 0.5) * radius * 2, (Math.random() - 0.5) * radius * 0.5, -Math.random() * radius * 3);
    const s = 0.2 + Math.pow(Math.random(), 3) * 2.5;
    spin.push({ axis: new THREE.Vector3().randomDirection(), speed: Math.random() * 0.5, pos, s });
    m.compose(pos, new THREE.Quaternion(), new THREE.Vector3(s, s, s));
    mesh.setMatrixAt(i, m);
  }
  mesh.userData.update = (t: number, flow: number) => {
    const q = new THREE.Quaternion();
    for (let i = 0; i < count; i++) {
      const a = spin[i];
      q.setFromAxisAngle(a.axis, t * a.speed);
      const z = ((a.pos.z + t * flow) % (radius * 3)) - radius * 2.2;
      m.compose(new THREE.Vector3(a.pos.x, a.pos.y, z), q, new THREE.Vector3(a.s, a.s, a.s));
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  mesh.userData.dispose = () => {
    geo.dispose();
    mat.dispose();
  };
  return mesh;
}

/** 화성 기지: 돔 3개 + 연결 통로 + 안테나 */
export function makeBase(color = '#e9e2d6') {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.2 });
  const glass = new THREE.MeshStandardMaterial({ color: '#ffd6a8', emissive: new THREE.Color('#ffb070'), emissiveIntensity: 1.2 });
  const geos: THREE.BufferGeometry[] = [];
  const dome = (x: number, z: number, r: number) => {
    const ge = new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    geos.push(ge);
    const m = new THREE.Mesh(ge, mat);
    m.position.set(x, 0, z);
    g.add(m);
    const wg = new THREE.TorusGeometry(r * 0.98, 0.03, 6, 32, Math.PI * 0.5);
    geos.push(wg);
    const w = new THREE.Mesh(wg, glass);
    w.position.set(x, r * 0.35, z);
    w.rotation.y = Math.PI * 0.25;
    g.add(w);
  };
  dome(0, 0, 0.9);
  dome(1.8, 0.4, 0.6);
  dome(-1.6, 0.6, 0.55);
  for (const [x, z] of [[0.9, 0.2], [-0.8, 0.3]]) {
    const tg = new THREE.CylinderGeometry(0.16, 0.16, 0.9, 12);
    tg.rotateZ(Math.PI / 2);
    geos.push(tg);
    const t = new THREE.Mesh(tg, mat);
    t.position.set(x, 0.16, z);
    g.add(t);
  }
  g.userData.dispose = () => {
    for (const ge of geos) ge.dispose();
    mat.dispose();
    glass.dispose();
  };
  return g;
}
