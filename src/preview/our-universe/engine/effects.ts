/**
 * 시각 효과 — 모두 절차적(텍스처 파일 0)
 * Flame(엔진 불꽃·충격 다이아몬드) · Sparks(용접 불꽃) · Beam(레이저) · Puffs(연기·증기·RCS)
 * · Rings(통신 신호) · Sweep(광택 스윕 조명) · Dust(격납고 먼지)
 */
import * as THREE from 'three';
import type { MatLib } from './materials';

let softTex: THREE.Texture | null = null;
/** 부드러운 원형 스프라이트 (공유) */
export function softSprite(): THREE.Texture {
  if (softTex) return softTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  softTex = new THREE.CanvasTexture(c);
  return softTex;
}

// ───────────────────────── 엔진 불꽃 ─────────────────────────
const flameVS = `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`;
const flameFS = `
uniform float uTime; uniform float uThrottle; uniform vec3 uColor; uniform float uLayer; uniform float uStyle;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
float h(float n){ return fract(sin(n)*43758.5453); }
float n1(float x){ float i=floor(x); float f=fract(x); return mix(h(i),h(i+1.0),f*f*(3.0-2.0*f)); }
void main(){
  float y = vUv.y;                       // 0 = 노즐, 1 = 꼬리
  float rim = abs(dot(normalize(vN), normalize(vV)));
  float body = pow(rim, 1.4 + uLayer*1.5);
  float fade = pow(1.0 - y, 1.2 + (1.0-uThrottle)*2.0);
  float flick = 0.75 + 0.25*n1(uTime*23.0 + vUv.x*13.0 + uLayer*7.0);
  // 충격 다이아몬드: 고추력일수록 뚜렷
  float diamonds = uStyle < 0.5 ? smoothstep(0.55, 1.0, sin(y*34.0 - uTime*2.0)*0.5+0.5) * uThrottle * (1.0-y) * 1.4 : 0.0;
  vec3 hot = mix(uColor, vec3(1.0,0.97,0.9), (1.0-uLayer)*0.75);
  vec3 col = hot * (body*fade*flick*1.6 + diamonds);
  float a = clamp((body*fade*flick + diamonds*0.6) * (0.35 + 0.65*uThrottle), 0.0, 1.0);
  gl_FragColor = vec4(col*a, a);
}`;

export class Flame {
  readonly group = new THREE.Group();
  private layers: THREE.Mesh[] = [];
  private uniforms: { uTime: { value: number }; uThrottle: { value: number }; uColor: { value: THREE.Color }; uLayer: { value: number }; uStyle: { value: number } }[] = [];
  private light: THREE.PointLight;
  private len: number;

  constructor(radius: number, length: number, style: string, private mats: MatLib) {
    this.len = length;
    const styleN = style === 'ion' ? 1 : style === 'aerospike' ? 0.6 : 0;
    const specs = style === 'ion' ? [[1.0, 0.9, 1]] : [[0.55, 0.6, 0], [0.9, 1.0, 0.5], [1.15, 0.75, 1]];
    for (const [rk, lk, layer] of specs) {
      const r = radius * rk;
      const l = length * lk;
      // 노즐(위)에서 아래로 가늘어지는 회전체 — uv.y 0=노즐
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        const w = style === 'aerospike' ? r * (1 - u * 0.55) : r * Math.sin(Math.min(1, (1 - u) * 1.15) * Math.PI * 0.5) * (1 - u * 0.25);
        pts.push(new THREE.Vector2(Math.max(0.001, w), -u * l));
      }
      const geo = new THREE.LatheGeometry(pts, 24);
      // Lathe uv.y 는 프로필 진행방향(0→1) 그대로
      const u = {
        uTime: { value: 0 }, uThrottle: { value: 0 }, uColor: { value: new THREE.Color('#ffb066') },
        uLayer: { value: layer }, uStyle: { value: styleN },
      };
      const m = new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
          uniforms: u, vertexShader: flameVS, fragmentShader: flameFS, transparent: true, depthWrite: false,
          blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        }),
      );
      m.renderOrder = 20;
      m.frustumCulled = false;
      this.group.add(m);
      this.layers.push(m);
      this.uniforms.push(u);
    }
    this.light = new THREE.PointLight('#ffb066', 0, radius * 14, 2);
    this.light.position.y = -length * 0.25;
    this.group.add(this.light);
  }

  update(dt: number, t: number, throttle: number) {
    const col = (this.mats.get('glow_engine') as THREE.MeshStandardMaterial).emissive;
    for (const u of this.uniforms) {
      u.uTime.value = t;
      u.uThrottle.value = throttle;
      u.uColor.value.copy(col);
    }
    const s = 0.35 + throttle * 0.65 + Math.sin(t * 40) * 0.02 * throttle;
    for (const l of this.layers) l.scale.set(1, s, 1);
    this.light.color.copy(col);
    this.light.intensity = throttle * 6 * (0.9 + Math.random() * 0.2);
    this.light.position.y = -this.len * 0.25 * s;
  }

  dispose() {
    for (const l of this.layers) {
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    this.light.dispose();
  }
}

// ───────────────────────── 파티클 풀 ─────────────────────────
interface Particle { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number; size: number; grow: number; drag: number; g: number }

class ParticlePool {
  readonly points: THREE.Points;
  protected parts: Particle[] = [];
  private pos: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private geo = new THREE.BufferGeometry();

  constructor(private cap: number, color: string, additive: boolean, private baseOpacity = 1) {
    this.pos = new Float32Array(cap * 3);
    this.size = new Float32Array(cap);
    this.alpha = new Float32Array(cap);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: softSprite() }, uColor: { value: new THREE.Color(color) }, uScale: { value: 400 }, uOpacity: { value: baseOpacity } },
      vertexShader: `attribute float aSize; attribute float aAlpha; varying float vA; uniform float uScale;
        void main(){ vA = aAlpha; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D uMap; uniform vec3 uColor; uniform float uOpacity; varying float vA;
        void main(){ float a = texture2D(uMap, gl_PointCoord).a * vA * uOpacity; if (a < 0.003) discard; gl_FragColor = vec4(uColor * ${additive ? 'a' : '1.0'}, a); }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 30;
  }

  get material() {
    return this.points.material as THREE.ShaderMaterial;
  }

  setColor(c: string | THREE.Color) {
    this.material.uniforms.uColor.value.set(c);
  }

  /** 화면 높이에 맞춘 포인트 크기 보정 */
  setViewport(h: number) {
    this.material.uniforms.uScale.value = h * 0.5;
  }

  spawn(p: THREE.Vector3, v: THREE.Vector3, life: number, size: number, opts: Partial<Pick<Particle, 'grow' | 'drag' | 'g'>> = {}) {
    if (this.parts.length >= this.cap) this.parts.shift();
    this.parts.push({ p: p.clone(), v: v.clone(), life, max: life, size, grow: opts.grow ?? 0, drag: opts.drag ?? 0, g: opts.g ?? 0 });
  }

  get alive() {
    return this.parts.length;
  }

  update(dt: number) {
    let n = 0;
    const keep: Particle[] = [];
    for (const q of this.parts) {
      q.life -= dt;
      if (q.life <= 0) continue;
      q.v.y -= q.g * dt;
      q.v.multiplyScalar(Math.max(0, 1 - q.drag * dt));
      q.p.addScaledVector(q.v, dt);
      q.size += q.grow * dt;
      keep.push(q);
      const k = q.life / q.max;
      this.pos[n * 3] = q.p.x;
      this.pos[n * 3 + 1] = q.p.y;
      this.pos[n * 3 + 2] = q.p.z;
      this.size[n] = q.size;
      this.alpha[n] = Math.min(1, k * 1.6) * Math.min(1, (1 - k) * 8 + 0.2);
      n++;
    }
    this.parts = keep;
    this.geo.setDrawRange(0, n);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    this.points.visible = n > 0;
  }

  clear() {
    this.parts = [];
    this.geo.setDrawRange(0, 0);
    this.points.visible = false;
  }

  dispose() {
    this.geo.dispose();
    this.material.dispose();
  }
}

const tmpV = new THREE.Vector3();
const tmpD = new THREE.Vector3();

/** 용접·볼트 체결 불꽃: 중력에 튀며 떨어지는 밝은 점 */
export class Sparks extends ParticlePool {
  constructor(cap = 220) {
    super(cap, '#ffc07a', true);
  }
  burst(at: THREE.Vector3, n: number, speed = 1.6, normal?: THREE.Vector3) {
    for (let i = 0; i < n; i++) {
      tmpD.set(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5).normalize();
      if (normal) tmpD.addScaledVector(normal, 0.8).normalize();
      tmpV.copy(tmpD).multiplyScalar(speed * (0.4 + Math.random()));
      this.spawn(at, tmpV, 0.35 + Math.random() * 0.5, 0.018 + Math.random() * 0.02, { g: 4.5, drag: 0.6 });
    }
  }
}

/** 연기·증기·RCS 분사 */
export class Puffs extends ParticlePool {
  constructor(cap = 160, color = '#e9e4dc', additive = false, opacity = 0.5) {
    super(cap, color, additive, opacity);
  }
  jet(at: THREE.Vector3, dir: THREE.Vector3, n: number, speed = 1.2, size = 0.06) {
    for (let i = 0; i < n; i++) {
      tmpV.copy(dir).multiplyScalar(speed * (0.7 + Math.random() * 0.5));
      tmpV.x += (Math.random() - 0.5) * 0.25 * speed;
      tmpV.y += (Math.random() - 0.5) * 0.25 * speed;
      tmpV.z += (Math.random() - 0.5) * 0.25 * speed;
      this.spawn(at, tmpV, 0.5 + Math.random() * 0.4, size, { grow: size * 3.5, drag: 2.2 });
    }
  }
  billow(at: THREE.Vector3, radius: number, n: number, size = 0.5, up = 0.4) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      tmpD.set(Math.cos(a), 0, Math.sin(a));
      const p = at.clone().addScaledVector(tmpD, radius * Math.random());
      tmpV.copy(tmpD).multiplyScalar(1.5 + Math.random() * 2.5);
      tmpV.y = up * Math.random();
      this.spawn(p, tmpV, 2.2 + Math.random() * 1.8, size, { grow: size * 0.9, drag: 0.7 });
    }
  }
}

// ───────────────────────── 레이저 빔 ─────────────────────────
export class Beam {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  constructor(color = '#ffb36b', radius = 0.008) {
    const geo = new THREE.CylinderGeometry(radius, radius, 1, 8, 1, true);
    geo.translate(0, 0.5, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uK: { value: 1 }, uTime: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uColor; uniform float uK; uniform float uTime; varying vec2 vUv;
        void main(){ float f = 0.7 + 0.3*sin(vUv.y*80.0 - uTime*40.0); gl_FragColor = vec4(uColor*2.0*f*uK, uK); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.visible = false;
    this.mesh.renderOrder = 25;
    this.mesh.frustumCulled = false;
  }
  set(from: THREE.Vector3, to: THREE.Vector3, k: number, t: number) {
    const d = tmpD.subVectors(to, from);
    const len = d.length();
    this.mesh.visible = k > 0.01 && len > 0.001;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(from);
    this.mesh.scale.set(1, len, 1);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    this.mat.uniforms.uK.value = k;
    this.mat.uniforms.uTime.value = t;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

// ───────────────────────── 통신 신호 링 ─────────────────────────
export class Rings {
  readonly group = new THREE.Group();
  private rings: { m: THREE.Mesh; t: number }[] = [];
  private geo = new THREE.TorusGeometry(1, 0.012, 6, 48);
  constructor(private color = '#9fd6ff') {}
  emit(at: THREE.Vector3, dir: THREE.Vector3) {
    const m = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: this.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(at);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
    m.userData.dir = dir.clone().normalize();
    this.group.add(m);
    this.rings.push({ m, t: 0 });
  }
  update(dt: number) {
    for (const r of this.rings) {
      r.t += dt;
      const s = 0.08 + r.t * 0.9;
      r.m.scale.setScalar(s);
      r.m.position.addScaledVector(r.m.userData.dir, dt * 0.8);
      (r.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - r.t / 1.6);
    }
    for (const r of this.rings.filter((x) => x.t > 1.6)) {
      (r.m.material as THREE.Material).dispose();
      r.m.removeFromParent();
    }
    this.rings = this.rings.filter((x) => x.t <= 1.6);
  }
  get alive() {
    return this.rings.length;
  }
  dispose() {
    for (const r of this.rings) (r.m.material as THREE.Material).dispose();
    this.geo.dispose();
    this.group.removeFromParent();
  }
}

// ───────────────────────── 광택 스윕 ─────────────────────────
/** 부품 표면을 훑고 지나가는 작은 강한 빛 — '광택 내기' 연출 */
export class Sweep {
  readonly light = new THREE.PointLight('#fff1dc', 0, 2.2, 2);
  run(center: THREE.Vector3, radius: number, k: number) {
    this.light.visible = k > 0 && k < 1;
    const a = -Math.PI * 0.8 + k * Math.PI * 1.6;
    this.light.position.set(center.x + Math.sin(a) * radius * 1.2, center.y + (k - 0.5) * radius, center.z - Math.cos(a) * radius * 1.2);
    this.light.intensity = Math.sin(k * Math.PI) * 9;
  }
  dispose() {
    this.light.dispose();
  }
}

/** 격납고에 떠다니는 먼지 (빛줄기 속 입자) */
export function createDust(count: number, radius: number, height: number) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = Math.random() * height;
    pos[i * 3 + 2] = Math.sin(a) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.025, map: softSprite(), transparent: true, opacity: 0.35, depthWrite: false, color: '#ffe2c0', blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.userData.update = (t: number) => {
    pts.rotation.y = t * 0.01;
    pts.position.y = Math.sin(t * 0.2) * 0.05;
  };
  return pts;
}

// ───────────────────────── 용접 비드 / 각인 선 ─────────────────────────
/** 경로를 따라 자라나는 발광 튜브 — 뜨거운 주황에서 금속 회색으로 식는다 */
export class Bead {
  readonly mesh: THREE.Mesh;
  private mat: THREE.MeshStandardMaterial;
  private total = 0;
  heat = 1;
  constructor(points: THREE.Vector3[], radius = 0.012, closed = false) {
    const curve = new THREE.CatmullRomCurve3(points, closed);
    const segs = Math.max(16, points.length * 6);
    const geo = new THREE.TubeGeometry(curve, segs, radius, 6, closed);
    this.total = geo.index ? geo.index.count : geo.attributes.position.count;
    geo.setDrawRange(0, 0);
    this.mat = new THREE.MeshStandardMaterial({ color: '#8d8a86', metalness: 1, roughness: 0.35, emissive: new THREE.Color('#ff8a3a'), emissiveIntensity: 3 });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.renderOrder = 4;
  }
  /** 0..1 진행 */
  grow(k: number) {
    const n = Math.floor((this.total * Math.min(1, k)) / 6) * 6;
    this.mesh.geometry.setDrawRange(0, n);
  }
  /** 냉각: heat 1 → 0 */
  cool(heat: number) {
    this.heat = heat;
    this.mat.emissive.setHSL(0.06 + (1 - heat) * 0.02, 1, 0.5);
    this.mat.emissiveIntensity = Math.max(0, heat) * 3.2;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}
