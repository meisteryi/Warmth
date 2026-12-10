import * as THREE from 'three';
import type { OrbLook } from '../palette';

/**
 * 구슬 모드 전용 유리병 재질
 * - 기존 MeshPhysicalMaterial(transmission)은 매 프레임 장면 전체를 한 번 더 그린다(투과 패스).
 *   구슬 셰이더가 무거우므로 구슬 모드에서는 투과 패스 없이 Fresnel + 세로 하이라이트로 유리를 표현한다.
 * - 병 형태 · 코르크 · 황동 링 · 왁스 모드의 병 재질은 그대로 (구슬 모드에서만 이 재질로 교체)
 */
export function createOrbJarGlassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'OrbJarGlass',
    uniforms: {
      uOpacity: { value: 0.5 },
      uPulse: { value: 0 },
      uPulseColor: { value: new THREE.Vector3(1, 0.86, 0.72) },
      uNight: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vWP;
      varying vec3 vViewN;
      varying float vY;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vViewN = normalize(normalMatrix * normal);
        vY = position.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform float uPulse;
      uniform vec3 uPulseColor;
      uniform float uNight;
      varying vec3 vN;
      varying vec3 vWP;
      varying vec3 vViewN;
      varying float vY;
      void main() {
        vec3 V = normalize(cameraPosition - vWP);
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 vn = normalize(vViewN) * (gl_FrontFacing ? 1.0 : -1.0);
        float c = clamp(abs(dot(n, V)), 0.0, 1.0);
        float F = 0.04 + 0.96 * pow(1.0 - c, 5.0);
        // 세로 하이라이트: 오른쪽 창빛 한 줄 + 왼쪽 보조광 가는 줄 (원통 곡률이 보이도록)
        float sMain = smoothstep(0.09, 0.0, abs(vn.x - 0.5)) * smoothstep(0.45, 1.6, vY) * smoothstep(4.0, 3.0, vY);
        float sThin = smoothstep(0.035, 0.0, abs(vn.x + 0.72)) * smoothstep(0.6, 1.4, vY) * smoothstep(3.6, 2.8, vY);
        float shoulder = smoothstep(0.1, 0.0, abs(vn.y - 0.55)) * 0.6;
        vec3 warm = mix(vec3(1.0, 0.97, 0.92), vec3(0.95, 0.9, 1.0), uNight);
        // 몸통 베일: 밝은 방에서는 따뜻한 흰빛(회색으로 탁해지지 않게), 밤에는 어두운 보라빛
        vec3 veil = mix(vec3(1.0, 0.975, 0.94), vec3(0.2, 0.17, 0.26), uNight);
        float hl = F * 1.1 + sMain * 0.9 + sThin * 0.55 + shoulder * 0.4;
        vec3 col = mix(veil, warm * 1.15, clamp(hl, 0.0, 1.0));
        col += uPulseColor * uPulse * (0.25 + F);
        float a = clamp(F * 0.85 + sMain * 0.55 + sThin * 0.35 + shoulder * 0.25 + uOpacity * 0.1 + uPulse * 0.2, 0.0, 0.9);
        a *= gl_FrontFacing ? 1.0 : 0.45;
        gl_FragColor = vec4(col, a * (0.55 + uOpacity * 0.9));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

/** 선택 시 주변을 부드럽게 가라앉히는 화면 전체 베일 (3D 장면 안, 꺼낸 구슬 바로 뒤) */
export function createScrim(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    name: 'OrbFocusScrim',
    uniforms: { uAlpha: { value: 0 }, uColor: { value: new THREE.Vector3(0.11, 0.07, 0.06) } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uAlpha; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        float vig = smoothstep(0.15, 0.95, length(vUv - vec2(0.5, 0.56)) * 1.25);
        gl_FragColor = vec4(uColor, uAlpha * (0.78 + 0.22 * vig));
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  m.frustumCulled = false;
  m.renderOrder = 15;
  m.visible = false;
  m.name = 'OrbFocusScrim';
  return m;
}

/**
 * 탄생 연출의 별가루: 감정 색 입자가 흩어진 곳에서 나선을 그리며 중심으로 모인다.
 * 위치는 GPU 에서 진행률(uProg)로 계산 → 매 프레임 CPU 버퍼 갱신 없음.
 */
export class BirthParticles {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  private geo: THREE.BufferGeometry;

  constructor(count = 180) {
    const g = new THREE.BufferGeometry();
    const dir = new Float32Array(count * 3);
    const seed = new Float32Array(count * 4);
    let s = 12345;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < count; i++) {
      const z = r() * 2 - 1;
      const a = r() * Math.PI * 2;
      const q = Math.sqrt(1 - z * z);
      dir.set([Math.cos(a) * q, z * 0.8, Math.sin(a) * q], i * 3);
      seed.set([r(), r(), r(), r()], i * 4);
    }
    g.setAttribute('position', new THREE.BufferAttribute(dir, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      name: 'OrbBirthDust',
      uniforms: {
        uProg: { value: 0 },
        uFade: { value: 1 },
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uRadius: { value: 1 },
        uPx: { value: 400 },
        uColA: { value: new THREE.Vector3(1, 0.6, 0.7) },
        uColB: { value: new THREE.Vector3(1, 0.85, 0.9) },
        uColC: { value: new THREE.Vector3(1, 0.9, 0.7) },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uProg; uniform float uTime; uniform vec3 uCenter; uniform float uRadius; uniform float uPx;
        uniform vec3 uColA; uniform vec3 uColB; uniform vec3 uColC;
        varying vec3 vCol; varying float vA;
        void main() {
          float delay = aSeed.x * 0.35;
          float e = clamp((uProg - delay) / (1.0 - delay * 0.6), 0.0, 1.0);
          e = e * e * (3.0 - 2.0 * e);
          float dist = uRadius * (1.1 + aSeed.y * 1.6) * pow(1.0 - e, 1.25);
          float sw = (1.0 - e) * (2.4 + aSeed.z * 2.0) + uTime * 0.25 * (aSeed.w - 0.5);
          vec3 d = position;
          float cs = cos(sw), sn = sin(sw);
          d = vec3(d.x * cs - d.z * sn, d.y + sin(uTime * 0.8 + aSeed.w * 6.28) * 0.08 * (1.0 - e), d.x * sn + d.z * cs);
          vec3 p = uCenter + d * dist;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.6 + 0.4 * sin(uTime * (3.0 + aSeed.y * 4.0) + aSeed.z * 30.0);
          gl_PointSize = (1.2 + aSeed.w * 2.6) * tw * uPx / max(-mv.z, 0.1) * 0.02 + 1.0;
          vCol = aSeed.z < 0.33 ? uColA : (aSeed.z < 0.66 ? uColB : uColC);
          vCol = mix(vCol, vec3(1.0, 0.97, 0.9), aSeed.y * 0.5);
          vA = (0.35 + 0.65 * smoothstep(0.0, 0.2, uProg)) * (1.0 - smoothstep(0.82, 1.0, e)) * tw;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uFade; varying vec3 vCol; varying float vA;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          float d = dot(q, q);
          float a = exp(-d * 3.5) * vA * uFade;
          gl_FragColor = vec4(vCol * a, 0.0);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 21;
    this.points.visible = false;
  }

  setLook(look: OrbLook) {
    const u = this.mat.uniforms;
    (u.uColA.value as THREE.Vector3).set(...look.colA);
    (u.uColB.value as THREE.Vector3).set(...look.colB);
    (u.uColC.value as THREE.Vector3).set(...look.colC);
  }

  set(center: THREE.Vector3, radius: number, prog: number, time: number, fade: number, px: number) {
    const u = this.mat.uniforms;
    (u.uCenter.value as THREE.Vector3).copy(center);
    u.uRadius.value = radius;
    u.uProg.value = prog;
    u.uTime.value = time;
    u.uFade.value = fade;
    u.uPx.value = px;
  }

  dispose() {
    this.points.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
