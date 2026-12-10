/**
 * 우주 환경 — 하늘(별·은하수 텍스처 + 고도에 따른 낮 하늘), 텍스처 행성, 대기, 고리, 먼지 시차, 태양 렌즈 효과
 *
 * 텍스처: public/our-universe/space/*_{hi,mobile}.webp (blender/our-universe/textures.py 로 생성)
 *  - 행성 표면: Solar System Scope (CC BY 4.0) 2K 맵을 톤 보정·축소 → docs/our-universe/README.md 출처 표기
 *  - 별·은하수·성운·새 행성·지면 디테일: textures.py 절차적 생성
 * 조명은 월드 공간 고정 태양 방향 하나 (행성·고리·우주선이 같은 빛을 받는다).
 */
import * as THREE from 'three';
import { Lensflare, LensflareElement } from 'three/examples/jsm/objects/Lensflare.js';
import type { BodyId } from '@/features/our-universe/journey';

export const SPACE_BASE = '/our-universe/space';
export type TexQuality = 'hi' | 'mobile';

// ───────── 텍스처 캐시 (같은 맵을 여러 장면이 공유, World 종료 시 해제) ─────────
const texCache = new Map<string, THREE.Texture>();
const loader = typeof window !== 'undefined' ? new THREE.TextureLoader() : null;
export function spaceTex(name: string, q: TexQuality, opts: { srgb?: boolean; repeat?: number; mips?: boolean } = {}) {
  const key = `${name}_${q}:${opts.repeat ?? 0}`;
  let t = texCache.get(key);
  if (!t && loader) {
    t = loader.load(`${SPACE_BASE}/${name}_${q}.webp`);
    t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (opts.repeat) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(opts.repeat, opts.repeat);
    }
    if (opts.mips === false) {
      // 등장방형 하늘: 경도 이음매에서 밉맵 선택이 튀어 생기는 세로줄 방지
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
    }
    texCache.set(key, t);
  }
  return t as THREE.Texture;
}
export function disposeSpaceTextures() {
  for (const t of texCache.values()) t.dispose();
  texCache.clear();
}

const SKY_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const SKY_FS = `uniform float uAlt; uniform vec3 uSun; uniform sampler2D uStars; uniform float uStarK; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGround; uniform float uSunSize;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 dayCol = mix(uHorizon, uZenith, smoothstep(-0.05, 0.6, h));
  dayCol = mix(uGround, dayCol, smoothstep(-0.2, 0.0, h));
  vec3 spaceCol = vec3(0.0015,0.002,0.004);
  float a = smoothstep(0.0, 1.0, uAlt);
  vec3 limb = vec3(0.25,0.55,1.0) * exp(-abs(h + 0.05) * 18.0) * (1.0 - a * 0.4) * step(0.01, a) * (1.0 - step(0.999, a));
  vec3 col = mix(dayCol, spaceCol, a) + limb * a * 0.6;
  vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5);
  vec3 stars = texture2D(uStars, uv).rgb;
  col += stars * uStarK * smoothstep(0.5, 1.0, a);
  float sd = max(dot(d, normalize(uSun)), 0.0);
  float sun = pow(sd, 2400.0 / uSunSize) * 9.0 + pow(sd, 90.0) * 0.18 + pow(sd, 8.0) * 0.035 * a;
  gl_FragColor = vec4(col + vec3(1.0,0.94,0.84) * sun, 1.0);
}`;

const PLANET_VS = `varying vec3 vNw; varying vec3 vPw; varying vec2 vUv; varying vec3 vPl;
void main(){ vUv = uv; vPl = position; vec4 w = modelMatrix * vec4(position,1.0); vPw = w.xyz; vNw = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;

const PLANET_FS = `uniform sampler2D uMap; uniform sampler2D uNight; uniform sampler2D uWater; uniform vec3 uSunW; uniform vec3 uAtmo; uniform float uAtmoK; uniform float uNightK; uniform float uSpec; uniform float uSunI;
uniform float uHasRing; uniform vec3 uCenter; uniform vec3 uRingN; uniform float uRingIn; uniform float uRingOut; uniform sampler2D uRing; uniform float uTerm;
varying vec3 vNw; varying vec3 vPw; varying vec2 vUv;
void main(){
  vec3 N = normalize(vNw);
  vec3 L = normalize(uSunW);
  vec3 V = normalize(cameraPosition - vPw);
  vec3 alb = texture2D(uMap, vUv).rgb;
  float ndl = dot(N, L);
  // 부드러운 명암 경계 (대기가 있을수록 넓게)
  float lit = smoothstep(-uTerm, uTerm + 0.25, ndl) * max(ndl + uTerm, 0.0) / (1.0 + uTerm);
  vec3 col = alb * lit * uSunI;
  // 명암 경계의 따뜻한 산란 (지구·화성)
  col += alb * uAtmo * uAtmoK * 0.35 * exp(-abs(ndl) * 9.0) * step(0.0, ndl + 0.15);
  // 밤 도시 불빛
  col += texture2D(uNight, vUv).rgb * uNightK * smoothstep(0.08, -0.2, ndl) * 1.4;
  // 바다 반짝임
  if (uSpec > 0.0) { float w = texture2D(uWater, vUv).r; vec3 R = reflect(-L, N); col += vec3(1.0,0.93,0.82) * pow(max(dot(R, V), 0.0), 70.0) * w * uSpec * max(ndl, 0.0); }
  // 테두리 대기
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  col += uAtmo * uAtmoK * rim * (0.08 + max(ndl, 0.0) * 0.9);
  // 토성: 고리 그림자
  if (uHasRing > 0.5) {
    float dn = dot(L, uRingN);
    if (abs(dn) > 1e-3) {
      float t = dot(uCenter - vPw, uRingN) / dn;
      if (t > 0.0) { vec3 hp = vPw + L * t; float r = length(hp - uCenter); float u = (r - uRingIn) / (uRingOut - uRingIn);
        if (u > 0.0 && u < 1.0) col *= 1.0 - texture2D(uRing, vec2(u, 0.5)).a * 0.85; }
    }
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const CLOUD_FS = `uniform sampler2D uClouds; uniform vec3 uSunW; uniform float uCloudK; varying vec3 vNw; varying vec3 vPw; varying vec2 vUv;
void main(){ vec3 N = normalize(vNw); float ndl = dot(N, normalize(uSunW)); float c = texture2D(uClouds, vUv).r;
  float lit = smoothstep(-0.12, 0.35, ndl);
  gl_FragColor = vec4(vec3(1.0, 0.985, 0.96) * (0.04 + lit * 1.05), c * uCloudK * (0.25 + 0.75 * smoothstep(-0.3, 0.1, ndl))); }`;

const ATMO_FS = `uniform vec3 uAtmo; uniform vec3 uSunW; uniform float uAtmoK; varying vec3 vNw; varying vec3 vPw;
void main(){ vec3 N = normalize(vNw); vec3 V = normalize(cameraPosition - vPw); float rim = pow(1.0 - abs(dot(N, V)), 3.2);
  float lit = smoothstep(-0.35, 0.4, dot(N, normalize(uSunW)));
  gl_FragColor = vec4(uAtmo * rim * lit * 1.6 * uAtmoK, rim * lit * uAtmoK); }`;

const RING_VS = `varying vec3 vPl; varying vec3 vPw; void main(){ vPl = position; vec4 w = modelMatrix * vec4(position,1.0); vPw = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const RING_FS = `uniform sampler2D uRing; uniform float uIn; uniform float uOut; uniform vec3 uSunW; uniform vec3 uCenter; uniform float uR; varying vec3 vPl; varying vec3 vPw;
void main(){ float u = (length(vPl.xy) - uIn) / (uOut - uIn); if (u < 0.0 || u > 1.0) discard;
  vec4 t = texture2D(uRing, vec2(u, 0.5));
  // 행성 그림자: 고리 점에서 태양 쪽으로 쏜 선이 행성에 막히면 어둡게
  vec3 L = normalize(uSunW); vec3 oc = vPw - uCenter; float b = dot(oc, L); float c = dot(oc, oc) - uR * uR; float h = b * b - c;
  float shadow = (h > 0.0 && -b - sqrt(h) > 0.0) ? 0.12 : 1.0;
  gl_FragColor = vec4(t.rgb * shadow * 1.05, t.a * 0.92); }`;

interface BodyLook { tex: string; radius: number; atmo: string; atmoK: number; night?: boolean; clouds?: string; spec?: number; rings?: boolean; tilt?: number; term: number; sunI?: number }

export const BODY_LOOK: Record<BodyId, BodyLook> = {
  earth: { tex: 'earth_day', radius: 60, atmo: '#6fb0ff', atmoK: 1, night: true, clouds: 'earth_clouds', spec: 0.9, term: 0.06, tilt: 0.41 },
  moon: { tex: 'moon', radius: 18, atmo: '#000000', atmoK: 0, term: 0.01 },
  mars: { tex: 'mars', radius: 28, atmo: '#e0a07a', atmoK: 0.45, term: 0.04, tilt: 0.44 },
  belt: { tex: 'moon', radius: 0, atmo: '#000000', atmoK: 0, term: 0 },
  jupiter: { tex: 'jupiter', radius: 90, atmo: '#e8c69c', atmoK: 0.35, term: 0.05, tilt: 0.05 },
  saturn: { tex: 'saturn', radius: 75, atmo: '#f0dcb0', atmoK: 0.3, term: 0.05, rings: true, tilt: 0.47 },
  uranus: { tex: 'uranus', radius: 50, atmo: '#bff4f2', atmoK: 0.5, term: 0.05, tilt: 1.71 },
  neptune: { tex: 'neptune', radius: 48, atmo: '#7fa8ff', atmoK: 0.55, term: 0.05, tilt: 0.49 },
  heliopause: { tex: 'moon', radius: 0, atmo: '#c49cff', atmoK: 0, term: 0 },
  newworld: { tex: 'newworld', radius: 55, atmo: '#ffd9b0', atmoK: 0.8, clouds: 'newworld_clouds', spec: 0.5, term: 0.07, tilt: 0.3 },
};

/** 하늘 색 프리셋 (낮 하늘이 있는 지표) */
export const SKY_TINT = {
  earth: { zenith: '#2e6bd1', horizon: '#b8d4f2', ground: '#8c9eb0' },
  mars: { zenith: '#8a6d55', horizon: '#d9b08a', ground: '#a2765a' },
  newworld: { zenith: '#3b6f8a', horizon: '#f2cfa8', ground: '#9a8f7a' },
} as const;

export interface Body {
  id: BodyId;
  group: THREE.Group;
  sphere: THREE.Mesh;
  radius: number;
  mats: THREE.ShaderMaterial[];
  geos: THREE.BufferGeometry[];
  spin: number;
}

export class SpaceEnv {
  readonly group = new THREE.Group();
  readonly sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  /** 주 행성 (기존 연출 호환) */
  planet: THREE.Group | null = null;
  readonly bodies: Body[] = [];
  readonly sun = new THREE.DirectionalLight('#fff1dc', 2.8);
  readonly fill = new THREE.HemisphereLight('#9fb8ff', '#0a0a10', 0.18);
  private disposables: { dispose: () => void }[] = [];
  readonly sunDir = new THREE.Vector3(1, 0.35, 0.4).normalize();
  private dust: THREE.Points | null = null;
  private flare: Lensflare | null = null;
  private flareTex: THREE.Texture[] = [];
  private sunW = { value: new THREE.Vector3() };

  constructor(readonly q: TexQuality = 'mobile', tier: 'high' | 'mid' | 'low' = 'mid') {
    this.group.name = 'space';
    this.sunW.value.copy(this.sunDir);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uAlt: { value: 0 },
        uSun: { value: this.sunDir.clone() },
        uStars: { value: spaceTex('sky', q, { mips: false }) },
        uStarK: { value: 1.0 },
        uZenith: { value: new THREE.Color(SKY_TINT.earth.zenith) },
        uHorizon: { value: new THREE.Color(SKY_TINT.earth.horizon) },
        uGround: { value: new THREE.Color(SKY_TINT.earth.ground) },
        uSunSize: { value: 1 },
      },
      vertexShader: SKY_VS,
      fragmentShader: SKY_FS,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.group.add(this.sky);
    this.sun.position.copy(this.sunDir).multiplyScalar(50);
    this.group.add(this.sun, this.sun.target, this.fill);
    if (tier !== 'low') this.makeDust(tier === 'high' ? 420 : 220);
    if (tier !== 'low') this.makeFlare();
  }

  /** 0 = 지상의 낮 하늘, 1 = 우주 */
  setAltitude(a: number) {
    this.skyMat.uniforms.uAlt.value = a;
    if (this.flare) this.flare.visible = a > 0.6;
  }

  setSkyTint(t: { zenith: string; horizon: string; ground: string }) {
    const u = this.skyMat.uniforms;
    (u.uZenith.value as THREE.Color).set(t.zenith);
    (u.uHorizon.value as THREE.Color).set(t.horizon);
    (u.uGround.value as THREE.Color).set(t.ground);
  }

  /** 태양 겉보기 크기·밝기 (외곽 행성일수록 작게) */
  setSunScale(k: number) {
    this.skyMat.uniforms.uSunSize.value = k;
    this.sun.intensity = 2.8 * Math.max(0.35, Math.min(1.2, k));
  }

  setStarK(k: number) {
    this.skyMat.uniforms.uStarK.value = k;
  }

  /** 카메라를 따라다니는 배경 (시차 없음). 먼지는 카메라 주변에서 감싸 돌아 시차를 만든다 */
  follow(cam: THREE.Camera) {
    this.sky.position.copy(cam.position);
    if (this.dust) {
      const u = this.dust.material as THREE.ShaderMaterial;
      (u.uniforms.uCam.value as THREE.Vector3).copy(cam.position);
    }
    if (this.flare) this.flare.position.copy(cam.position).addScaledVector(this.sunDir, 800);
  }

  private makeDust(n: number) {
    const pos = new Float32Array(n * 3);
    const sz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set([(Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40], i * 3);
      sz[i] = 0.5 + Math.random() * 1.2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('size', new THREE.BufferAttribute(sz, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uCam: { value: new THREE.Vector3() }, uSunW: this.sunW, uK: { value: 1 } },
      vertexShader: `attribute float size; uniform vec3 uCam; varying float vA;
        void main(){ vec3 p = mod(position - uCam + 20.0, 40.0) - 20.0 + uCam; vec4 mv = viewMatrix * vec4(p, 1.0);
          float d = length(p - uCam); vA = smoothstep(20.0, 8.0, d) * smoothstep(0.6, 2.5, d);
          gl_PointSize = size * 30.0 / max(1.0, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uK; varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float r = dot(c, c); if (r > 0.25) discard;
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.88), (0.25 - r) * 1.2 * vA * uK); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dust = new THREE.Points(g, m);
    this.dust.frustumCulled = false;
    this.group.add(this.dust);
    this.own({ dispose: () => (g.dispose(), m.dispose()) });
  }

  setDust(k: number) {
    if (this.dust) (this.dust.material as THREE.ShaderMaterial).uniforms.uK.value = k;
  }

  private makeFlare() {
    const radial = (size: number, stops: [number, string][]) => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d') as CanvasRenderingContext2D;
      const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      for (const [o, col] of stops) gr.addColorStop(o, col);
      g.fillStyle = gr;
      g.fillRect(0, 0, size, size);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      this.flareTex.push(t);
      return t;
    };
    const core = radial(256, [[0, 'rgba(255,250,240,1)'], [0.12, 'rgba(255,236,205,0.85)'], [0.4, 'rgba(255,200,150,0.12)'], [1, 'rgba(0,0,0,0)']]);
    const ring = radial(128, [[0, 'rgba(0,0,0,0)'], [0.7, 'rgba(0,0,0,0)'], [0.85, 'rgba(160,190,255,0.16)'], [1, 'rgba(0,0,0,0)']]);
    const dot = radial(64, [[0, 'rgba(255,220,180,0.35)'], [1, 'rgba(0,0,0,0)']]);
    const f = new Lensflare();
    f.addElement(new LensflareElement(core, 360, 0, new THREE.Color(1, 0.95, 0.88)));
    f.addElement(new LensflareElement(dot, 50, 0.45));
    f.addElement(new LensflareElement(ring, 120, 0.7));
    f.addElement(new LensflareElement(dot, 30, 0.9));
    f.visible = false;
    this.flare = f;
    this.group.add(f);
  }

  /** 행성 하나 추가 (여러 개 가능 — 달 위 지구 등) */
  addBody(id: BodyId, at: THREE.Vector3, radius?: number): Body | null {
    const L = BODY_LOOK[id];
    const R = radius ?? L.radius;
    if (R <= 0) return null;
    const q = this.q;
    const g = new THREE.Group();
    const mats: THREE.ShaderMaterial[] = [];
    const geos: THREE.BufferGeometry[] = [];
    const seg = q === 'hi' ? 128 : 72;
    const ringIn = R * 1.24;
    const ringOut = R * 2.27;
    const ringN = new THREE.Vector3(0, 1, 0);
    const pu = {
      uMap: { value: spaceTex(L.tex, q) },
      uNight: { value: L.night ? spaceTex('earth_night', q) : spaceTex(L.tex, q) },
      uWater: { value: L.spec ? spaceTex(id === 'earth' ? 'earth_water' : L.tex, q, { srgb: false }) : spaceTex(L.tex, q) },
      uSunW: this.sunW,
      uAtmo: { value: new THREE.Color(L.atmo) },
      uAtmoK: { value: L.atmoK },
      uNightK: { value: L.night ? 1 : 0 },
      uSpec: { value: id === 'earth' ? (L.spec ?? 0) : 0 },
      uSunI: { value: 1.25 },
      uTerm: { value: L.term },
      uHasRing: { value: L.rings ? 1 : 0 },
      uCenter: { value: new THREE.Vector3() },
      uRingN: { value: ringN },
      uRingIn: { value: ringIn },
      uRingOut: { value: ringOut },
      uRing: { value: L.rings ? spaceTex('saturn_ring', q, { srgb: true }) : spaceTex(L.tex, q) },
    };
    const pm = new THREE.ShaderMaterial({ uniforms: pu, vertexShader: PLANET_VS, fragmentShader: PLANET_FS });
    mats.push(pm);
    const sg = new THREE.SphereGeometry(R, seg, seg / 2);
    geos.push(sg);
    const sphere = new THREE.Mesh(sg, pm);
    g.add(sphere);
    if (L.clouds) {
      const cm = new THREE.ShaderMaterial({
        uniforms: { uClouds: { value: spaceTex(L.clouds, q, { srgb: false }) }, uSunW: this.sunW, uCloudK: { value: id === 'earth' ? 0.95 : 0.7 } },
        vertexShader: PLANET_VS,
        fragmentShader: CLOUD_FS,
        transparent: true,
        depthWrite: false,
      });
      mats.push(cm);
      const cg = new THREE.SphereGeometry(R * 1.008, seg, seg / 2);
      geos.push(cg);
      const clouds = new THREE.Mesh(cg, cm);
      clouds.name = 'clouds';
      g.add(clouds);
    }
    if (L.atmoK > 0) {
      const am = new THREE.ShaderMaterial({
        uniforms: { uAtmo: pu.uAtmo, uSunW: this.sunW, uAtmoK: pu.uAtmoK },
        vertexShader: PLANET_VS,
        fragmentShader: ATMO_FS,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.BackSide,
      });
      mats.push(am);
      const ag = new THREE.SphereGeometry(R * 1.035, 64, 32);
      geos.push(ag);
      g.add(new THREE.Mesh(ag, am));
    }
    if (L.rings) {
      const rg = new THREE.RingGeometry(ringIn, ringOut, q === 'hi' ? 256 : 160, 2);
      geos.push(rg);
      const rm = new THREE.ShaderMaterial({
        uniforms: { uRing: pu.uRing, uIn: { value: ringIn }, uOut: { value: ringOut }, uSunW: this.sunW, uCenter: pu.uCenter, uR: { value: R } },
        vertexShader: RING_VS,
        fragmentShader: RING_FS,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      mats.push(rm);
      const ring = new THREE.Mesh(rg, rm);
      ring.rotation.x = -Math.PI / 2;
      ring.name = 'ring';
      g.add(ring);
    }
    g.rotation.z = L.tilt ?? 0.2;
    g.position.copy(at);
    this.group.add(g);
    const b: Body = { id, group: g, sphere, radius: R, mats, geos, spin: id === 'jupiter' || id === 'saturn' ? 0.02 : 0.006 };
    this.bodies.push(b);
    return b;
  }

  /** 주 행성 교체 (기존 연출 API) */
  setPlanet(body: BodyId | null, at = new THREE.Vector3(0, -70, -40)) {
    for (const b of this.bodies.splice(0)) this.removeBody(b);
    this.planet = null;
    if (!body) return;
    const b = this.addBody(body, at);
    this.planet = b ? b.group : null;
  }

  private removeBody(b: Body) {
    b.group.removeFromParent();
    for (const g of b.geos) g.dispose();
    for (const m of b.mats) m.dispose();
  }

  update(dt: number, _t: number) {
    for (const b of this.bodies) {
      b.sphere.rotation.y += dt * b.spin;
      const cl = b.group.getObjectByName('clouds');
      if (cl) cl.rotation.y += dt * b.spin * 1.25;
      b.group.updateMatrixWorld();
      const c = b.group.getWorldPosition(new THREE.Vector3());
      for (const m of b.mats) {
        if (m.uniforms.uCenter) (m.uniforms.uCenter.value as THREE.Vector3).copy(c);
        if (m.uniforms.uRingN) (m.uniforms.uRingN.value as THREE.Vector3).set(0, 1, 0).applyQuaternion(b.group.quaternion).normalize();
      }
    }
  }

  /** 이전 API 호환 (조명은 월드 공간이라 할 일 없음) */
  syncSun(_cam: THREE.Camera) {}

  own(d: { dispose: () => void }) {
    this.disposables.push(d);
  }

  dispose() {
    this.setPlanet(null);
    this.sky.geometry.dispose();
    this.skyMat.dispose();
    if (this.flare) {
      this.flare.dispose();
      for (const t of this.flareTex) t.dispose();
    }
    for (const d of this.disposables) d.dispose();
    this.group.removeFromParent();
  }
}

/** 두 사람 이니셜 깃발 텍스처 (천 UV 0..1 에 맞춤) */
export function flagTexture(initials: [string, string], shipName: string) {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 500;
  const x = c.getContext('2d') as CanvasRenderingContext2D;
  x.fillStyle = '#f1e8d8';
  x.fillRect(0, 0, 768, 500);
  // 가장자리 박음질
  x.strokeStyle = 'rgba(150,110,80,0.7)';
  x.setLineDash([10, 8]);
  x.lineWidth = 3;
  x.strokeRect(14, 14, 740, 472);
  x.setLineDash([]);
  x.fillStyle = '#b5774f';
  x.fillRect(0, 420, 768, 80);
  x.fillStyle = '#d8b07a';
  x.beginPath();
  x.arc(120, 120, 56, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#3a2a20';
  x.font = '800 150px "Pretendard", system-ui, sans-serif';
  x.textAlign = 'center';
  x.fillText(`${initials[0]} · ${initials[1]}`, 400, 290);
  x.font = '600 48px "Pretendard", system-ui, sans-serif';
  x.fillText(shipName, 400, 370);
  x.fillStyle = '#f6ecdc';
  x.font = '600 30px "Pretendard", system-ui, sans-serif';
  x.fillText('WARMTH · 우리의 우주', 384, 470);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** 이름판 텍스처 */
export function plateTexture(title: string, sub: string) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const x = c.getContext('2d') as CanvasRenderingContext2D;
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#d9c7a4');
  g.addColorStop(1, '#b89d74');
  x.fillStyle = g;
  x.fillRect(0, 0, 512, 256);
  x.strokeStyle = 'rgba(70,50,30,0.6)';
  x.lineWidth = 6;
  x.strokeRect(12, 12, 488, 232);
  x.fillStyle = '#3a2a1e';
  x.textAlign = 'center';
  x.font = '800 56px "Pretendard", system-ui, sans-serif';
  x.fillText(title, 256, 118);
  x.font = '600 30px "Pretendard", system-ui, sans-serif';
  x.fillText(sub, 256, 178);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
