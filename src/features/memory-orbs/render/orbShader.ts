/**
 * 기억구슬 셰이더 (병 속 일반 구슬 = InstancedMesh, 꺼낸 구슬 = HERO 정의 1개)
 *
 * 구조 (시각적으로 5개 층이 느껴지도록, 실제로는 한 번의 프래그먼트 패스):
 *  1. 외부 유리층 — 해석적 구 교차 · Fresnel · 따뜻한 방(창문) 환경 반사 · 날카로운 햇살 글린트 · 부분적 박막 무지갯빛
 *  2. 내부 색상층 — 굴절된 시선으로 안쪽 구(반지름 0.9, 유리 두께감)를 ray-march, 도메인 워핑 3D 노이즈 구름
 *  3. 기억의 빛 — 천천히 떠도는 성운 핵 + 휘어진 빛의 리본 (기록마다 모양 · 방향 · 위상이 다름)
 *  4. 별가루 — 3D 격자 해시 별 2층 (시선 직선과의 거리로 판정 → 적은 스텝에서도 놓치지 않음), 각자 다른 위상으로 반짝임
 *  5. (HERO) 사진 레이어 · 유리 형성 · 하이라이트 스윕 · 더 많은 스텝과 세밀한 별가루
 *
 * 성능: 투명 정렬 · 겹침(overdraw) 없이 불투명으로 그린다. 구슬 너머는 환경 반사로 근사.
 *       스텝 수는 화면상 반지름(px)에 비례 (자동 LOD), 상한은 품질 단계가 정한다.
 *       discard 없음 (Apple GPU 의 HSR 유지).
 */

export const ORB_VERTEX = /* glsl */ `
#ifdef HERO
uniform vec4 uSeedH;
uniform vec4 uEmotionH;
uniform vec3 uColAH;
uniform vec3 uColBH;
uniform vec3 uColCH;
uniform vec4 uParamsH;
uniform vec4 uStateH;
uniform vec4 uPhotoRectH;
#else
attribute vec4 aSeed;
attribute vec4 aEmotion;
attribute vec3 aColA;
attribute vec3 aColB;
attribute vec3 aColC;
attribute vec4 aParams;
attribute vec4 aState;
attribute vec4 aPhoto;
#endif
uniform float uPx;
uniform float uMaxSteps;
uniform float uMinSteps;

varying vec3 vWorldPos;
flat varying vec3 vCenter;
flat varying float vRadius;
flat varying vec3 vR0;
flat varying vec3 vR1;
flat varying vec3 vR2;
flat varying vec4 vSeed;
flat varying vec4 vEmotion;
flat varying vec3 vColA;
flat varying vec3 vColB;
flat varying vec3 vColC;
flat varying vec4 vParams;
flat varying vec4 vState;
flat varying float vSteps;
flat varying float vRpx;
flat varying vec4 vPhoto;

void main() {
  mat4 m = modelMatrix;
#ifdef USE_INSTANCING
  m = modelMatrix * instanceMatrix;
#endif
  float rad = length(m[0].xyz);
  vRadius = rad;
  vCenter = m[3].xyz;
  vR0 = m[0].xyz / rad;
  vR1 = m[1].xyz / max(length(m[1].xyz), 1e-6);
  vR2 = m[2].xyz / max(length(m[2].xyz), 1e-6);
#ifdef HERO
  vEmotion = uEmotionH;
  vSeed = uSeedH; vColA = uColAH; vColB = uColBH; vColC = uColCH; vParams = uParamsH; vState = uStateH; vPhoto = uPhotoRectH;
#else
  vEmotion = aEmotion;
  vSeed = aSeed; vColA = aColA; vColB = aColB; vColC = aColC; vParams = aParams; vState = aState; vPhoto = aPhoto;
#endif
  float dist = max(length(cameraPosition - vCenter), 0.01);
  vRpx = rad * uPx / dist;
  vSteps = clamp(floor(vRpx * 0.2), uMinSteps, uMaxSteps);
  vec4 wp = m * vec4(position, 1.0);
  vWorldPos = wp.xyz;
#ifndef HERO
  if (vState.y > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
#endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const ORB_FRAGMENT = /* glsl */ `
uniform vec3 uEmotionPalette[16];
uniform vec3 uEmotionBody[16];
uniform vec3 uEmotionAccent[16];
#ifdef EMOTION_DEBUG
uniform int uEmotionDebug;
#endif

float fieldCoordinate(vec3 p, vec3 warp, float mode) {
  vec3 bent = p + (warp - 0.5) * 0.83;
  float cloud = 0.48 + dot(bent, vec3(0.35, 0.46, 0.24)) + 0.18 * sin(bent.z * 4.2 - bent.y * 2.4);
  float silk = 0.49 + bent.y * 0.55 + 0.29 * sin(3.9 * bent.x + bent.z * 3.1);
  float field = mode < 1.5 ? cloud : mode < 2.5 ? silk : mix(cloud, silk, 0.42) + 0.09 * sin(bent.x * 5.1 + bent.z * 4.2);
  return 0.997 * (1.0 - abs(1.0 - mod(field, 2.0)));
}

void fieldPalette(float f, vec4 channels, vec4 marks, out vec3 body, out vec3 core, out vec3 accent) {
  float u = f * marks.w;
  int slot = u < marks.x ? 0 : u < marks.y ? 1 : u < marks.z ? 2 : 3;
  int id = int(floor(channels[slot]));
  body = uEmotionBody[id];
  core = uEmotionPalette[id];
  accent = uEmotionAccent[id];
  if (slot < 3 && marks[slot + 1] - marks[slot] > 0.001) {
    float width = min(0.052, fract(channels[slot]) * 0.42);
    float blend = smoothstep(marks[slot] - width, marks[slot], u);
    if (blend > 0.0) {
      int next = int(floor(channels[slot + 1]));
      body = mix(body, uEmotionBody[next], blend);
      core = mix(core, uEmotionPalette[next], blend);
      accent = mix(accent, uEmotionAccent[next], blend);
    }
  }
}

vec3 emotionColor(float coordinate, vec4 channels, vec4 cumulative) {
  int selected = coordinate < cumulative.x ? 0 : coordinate < cumulative.y ? 1 : coordinate < cumulative.z ? 2 : 3;
  vec3 color = uEmotionPalette[int(floor(channels[selected]))];
  if (selected < 3 && cumulative[selected + 1] - cumulative[selected] > 0.001) {
    float upper = cumulative[selected];
    float width = min(0.024, fract(channels[selected]) * 0.3);
    vec3 nextColor = uEmotionPalette[int(floor(channels[selected + 1]))];
    color = mix(color, nextColor, smoothstep(upper - width, upper, coordinate));
  }
  return color;
}

precision highp float;
precision highp sampler3D;

uniform float uTime;
uniform sampler3D uNoise;
uniform float uClarity;
uniform float uRough;
uniform float uIor;
uniform float uIrid;
uniform float uCore;
uniform float uDensity;
uniform float uStars;
uniform float uStarSize;
uniform float uTwinkle;
uniform float uFlow;
uniform float uGlow;
uniform float uEnv;
uniform float uOpal;
uniform float uRibbon;
uniform float uNebula;
uniform float uSat;
uniform float uDim;
uniform float uThrough;
uniform float uStarLayers;
uniform float uExposure;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uEnvTop;
uniform vec3 uEnvMid;
uniform vec3 uEnvBottom;
uniform vec3 uEnvWindow;
uniform vec3 uEnvFill;
uniform float uGloss;
uniform float uClear;
uniform float uGlint;
uniform float uPhotoField;
// 병 속 구슬: 사진 썸네일 아틀라스 / 꺼낸 구슬: 그 기억의 고해상도 사진 (같은 이름, 꺼낸 구슬 재질이 덮어씀)
uniform sampler2D uPhoto;
// 사진 평면의 기준 축 (병 속: 카메라 축 / 꺼낸 구슬: 손가락 회전을 일부 따라감)
uniform vec3 uCamRight;
uniform vec3 uCamUp;
#ifdef HERO
uniform float uGlassForm;
uniform float uSweep;
uniform float uCoreScale;
uniform float uPhotoReveal;
uniform float uPhotoMode;
#endif

varying vec3 vWorldPos;
flat varying vec3 vCenter;
flat varying float vRadius;
flat varying vec3 vR0;
flat varying vec3 vR1;
flat varying vec3 vR2;
flat varying vec4 vSeed;
flat varying vec4 vEmotion;
flat varying vec3 vColA;
flat varying vec3 vColB;
flat varying vec3 vColC;
flat varying vec4 vParams;
flat varying vec4 vState;
flat varying float vSteps;
flat varying float vRpx;
flat varying vec4 vPhoto;

const float RIN = 0.9; // 안쪽 공간 반지름 (바깥 0.1 = 유리 두께)

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

// 따뜻한 온기의 방: 위는 크림빛, 아래는 원목, 오른쪽 위 창문, 왼쪽 푸른 보조광
vec3 envColor(vec3 d, float rough) {
  vec3 c = mix(uEnvMid, uEnvTop, smoothstep(-0.05, 0.85, d.y));
  c = mix(c, uEnvBottom, smoothstep(0.02, -0.55, d.y));
  vec3 wd = uLightDir; // 창문 = 햇살이 들어오는 방향 (조명 각도와 함께 움직임)
  float wdot = dot(d, wd);
  vec3 wu = normalize(cross(wd, vec3(0.0, 1.0, 0.0)));
  vec3 wv = cross(wu, wd);
  vec2 q = vec2(dot(d, wu), dot(d, wv)) / max(wdot, 0.05);
  float soft = 0.03 + rough * 1.4;
  float win = smoothstep(0.27 + soft, 0.27 - soft, abs(q.x)) * smoothstep(0.36 + soft, 0.36 - soft, abs(q.y)) * step(0.0, wdot);
  float mull = 1.0 - 0.55 * max(smoothstep(0.03 + soft * 0.4, 0.0, abs(q.x)), smoothstep(0.03 + soft * 0.4, 0.0, abs(q.y)));
  c += uEnvWindow * win * mull;
  float fill = smoothstep(0.5, 0.97, dot(d, normalize(vec3(-0.92, 0.22, 0.25))));
  c += uEnvFill * fill;
  return c * uEnv;
}

// 구슬 너머로 비치는 방: 창문 · 바닥 무늬 없이 부드러운 밝기 기울기만 (굴절로 뒤집힌 갈색 바닥이 '뚜껑'처럼 보이던 문제 수정)
vec3 throughEnv(vec3 d) {
  return mix(uEnvMid * 0.92, uEnvTop, 0.5 + 0.5 * d.y) * uEnv;
}

// Khronos PBR Neutral — 파스텔의 색상 · 채도를 보존하면서 하이라이트만 부드럽게 눌러 준다 (렌더러 톤매핑과 무관하게 동일)
vec3 neutralTone(vec3 color) {
  const float startCompression = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  const float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}

vec3 thinFilm(float x) {
  return 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + x));
}

// 로맨틱한 오팔 불꽃: 핑크 → 라벤더 → 샴페인 골드 순환 (형광 초록 · 청록 배제)
vec3 opalFire(float t) {
  t = fract(t) * 3.0;
  vec3 a = vec3(1.0, 0.58, 0.74);
  vec3 b = vec3(0.7, 0.64, 1.0);
  vec3 c = vec3(1.0, 0.82, 0.5);
  if (t < 1.0) return mix(a, b, smoothstep(0.0, 1.0, t));
  if (t < 2.0) return mix(b, c, smoothstep(1.0, 2.0, t));
  return mix(c, a, smoothstep(2.0, 3.0, t));
}

vec3 satAdjust(vec3 c, float s) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return max(mix(vec3(l), c, s), 0.0);
}

// 별 하나 (격자 칸당 최대 1개). 시선 직선과 별 중심의 거리로 밝기 계산
vec3 starCell(vec3 p, vec3 ro, vec3 rd, float scale, float density, float sizePx, float layer, float clusterW, float ft, inout vec3 lastCell) {
  vec3 drift = vec3(0.0, ft * 0.045, ft * 0.02) * scale;
  vec3 sp = p * scale + drift;
  vec3 cell = floor(sp);
  if (all(equal(cell, lastCell))) return vec3(0.0);
  lastCell = cell;
  vec3 hh = hash33(cell + vSeed.xyz * 97.0 + layer * 13.7);
  vec3 sc = (cell + 0.25 + 0.5 * hash33(cell.zyx + 5.3 + layer)) - drift;
  sc /= scale;
  float rr = length(sc);
  float dens = density * (1.0 + clusterW * 2.6 * exp(-rr * rr * 7.0));
  if (hh.x > dens) return vec3(0.0);
  float inside = 1.0 - smoothstep(0.74, 0.88, rr);
  vec3 v = sc - ro;
  float al = dot(v, rd);
  float perp2 = max(dot(v, v) - al * al, 0.0);
  // 크기는 화면 px 기준 (확대해도 눈송이처럼 커지지 않는 미세 입자), 칸 경계에서 잘리지 않도록 짧은 꼬리만
  float sz = clamp(sizePx * (0.4 + 0.9 * hh.y * hh.y), 0.7, 3.2) / max(vRpx, 1.0);
  // 드물게, 각자 다른 때에 잠깐 또렷해지는 별 (동시에 깜빡이지 않게 위상 · 주기를 모두 다르게)
  float flare = 0.0;
  if (uGlint > 0.0 && hh.y > 0.9) flare = pow(0.5 + 0.5 * sin(uTime * (0.3 + 0.45 * hh.z) + hh.x * 60.0), 18.0) * uGlint;
  sz *= 1.0 + flare * 0.7;
  float tw = 0.5 + 0.5 * sin(uTime * uTwinkle * (0.6 + 1.8 * hh.z) + hh.y * 41.0);
  tw = 0.25 + 0.75 * tw * tw;
  float q = perp2 / (sz * sz);
  float core = exp(-q) + 0.12 * exp(-q * 0.18);
  vec3 tint = mix(vec3(1.0, 0.96, 0.88), vColC * 1.2 + 0.3, hh.z * 0.75);
  return tint * core * tw * inside * 1.5 * (1.0 + flare * 2.4);
}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWorldPos - cameraPosition);
  vec3 oc = ro - vCenter;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - vRadius * vRadius;
  float h = max(b * b - c, 0.0);
  float tHit = -b - sqrt(h);
  vec3 nW = normalize(ro + rd * tHit - vCenter);
  mat3 R = mat3(vR0, vR1, vR2);
  mat3 Rt = transpose(R);

  bool sealed = vState.z > 0.5;
  float rough = sealed ? max(uRough, 0.22) : uRough;
  float cosi = clamp(dot(-rd, nW), 0.0, 1.0);
  float f0 = pow((uIor - 1.0) / (uIor + 1.0), 2.0);
  float F = f0 + (1.0 - f0) * pow(1.0 - cosi, 5.0);
  F = mix(F, 1.0, rough * 0.4 * (1.0 - cosi));

  vec3 rrW = refract(rd, nW, 1.0 / uIor);
  vec3 lp = Rt * nW;
  vec3 lrd = normalize(Rt * rrW);

  float ft = uTime * uFlow + vSeed.w * 37.0;
  float shape = vParams.x;
  float wNeb = clamp(1.15 - shape * 1.5, 0.2, 1.0);
  float wRib = clamp(1.0 - abs(shape - 0.55) * 2.2, 0.15, 1.0);
  float wClu = clamp((shape - 0.62) * 2.6, 0.0, 1.0);
  float coreGain = uCore * (1.0 + vState.x * 0.9);
  float dens = uDensity * vParams.w;
  float opal = uOpal;
  float starD = uStars * vParams.y * 0.55;
  if (sealed) { coreGain *= 0.3; dens = 0.35; opal = 0.85; starD = 0.0; }

  // 리본 좌표계 (기록마다 다른 기울기)
  vec3 ax = normalize(vSeed.xyz - 0.5 + vec3(0.001, 0.002, 0.003));
  vec3 e1 = normalize(cross(ax, vec3(0.31, 0.83, 0.47)));
  vec3 e2 = cross(ax, e1);
  vec3 ribCol = mix(vColC, vec3(1.0, 0.97, 0.92), 0.35);
  vec3 nebCol = mix(vColA, vec3(1.0, 0.95, 0.88), 0.3);
  vec3 cc = 0.2 * vec3(sin(ft * 0.37 + vSeed.x * 6.28), cos(ft * 0.29 + vSeed.y * 6.28), sin(ft * 0.23 + vSeed.z * 6.28));

  // ── 기억의 사진: 구슬 중심 조금 뒤의 '빛 속 평면'에 맺힘 (표면 스티커가 아니라 내부 공간에 존재) ──
  //   병 속: 은은하게 (uPhotoField) / 꺼내 확대: 선명하게 (uPhotoReveal). 봉인 편지는 사진 자체가 없다.
  float phAsp = vState.w;
  bool hasPh = phAsp > 0.0 && vPhoto.z > 0.0 && !sealed;
  float phStr = hasPh ? uPhotoField : 0.0;
#ifdef HERO
  phStr = hasPh ? mix(uPhotoField, 1.0, uPhotoReveal) : 0.0;
#endif
  vec3 uL = Rt * uCamRight;
  vec3 vL = Rt * uCamUp;
  vec3 nPl = normalize(cross(uL, vL));
  vec2 phHalf = phAsp >= 1.0 ? vec2(0.68, 0.68 / max(phAsp, 1e-3)) : vec2(0.68 * phAsp, 0.68);
  // 가장자리는 마스크로 녹으므로 모서리가 안쪽 구를 조금 넘어도 된다
  phHalf *= min(1.0, 0.94 / max(length(phHalf), 1e-3));
  vec3 prd = normalize(mix(lrd, Rt * rd, 0.6));
  float tP = (-0.1 - dot(lp, nPl)) / min(dot(prd, nPl), -1e-3);
  bool photoDone = phStr <= 0.001;

  float coreScale = 1.0;
  float cloudFade = 1.0;
#ifdef HERO
  coreScale = uCoreScale;
  // 사진이 있으면 구름이 걷히며 사진이, 없으면 살짝만 걷혀 안쪽 빛(성운 · 리본 · 별가루)이 또렷해진다
  cloudFade = 1.0 - mix(0.4, 0.72, hasPh ? 1.0 : 0.0) * uPhotoReveal;
  if (uPhotoMode < 0.5) photoDone = photoDone || uPhotoReveal >= 0.999; // A: 뒷벽으로 옮겨 감
#endif

  float emotionMode = floor(vEmotion.x / 32.0);
  vec4 channels = vec4(mod(vEmotion.x, 32.0), vEmotion.yzw);
  vec4 cumulative = fract(channels);
  cumulative.y += cumulative.x;
  cumulative.z += cumulative.y;
  cumulative.w += cumulative.z;
  bool volumetric = emotionMode > 0.0 && emotionMode < 3.5 && !sealed;
  vec4 spatial = fract(channels);
  spatial = mix(spatial, sqrt(spatial) * 0.47, 0.36);
  spatial.y += spatial.x;
  spatial.z += spatial.y;
  spatial.w += spatial.z;
  vec3 acc = vec3(0.0);
  vec3 glassBody = vColB;
  vec3 glassCore = vColA;
  vec3 exitTint = vColB;
  if (volumetric) {
    int primary = int(floor(channels.x));
    glassBody = uEmotionBody[primary];
    glassCore = uEmotionPalette[primary];
    exitTint = glassBody;
    starD *= 0.86;
  }
#ifdef EMOTION_DEBUG
  vec3 diagnostic = vec3(0.0);
#endif
  float T = 1.0;
  float bI = dot(lp, lrd);
  float cI = dot(lp, lp) - RIN * RIN;
  float hI = bI * bI - cI;
  float tExitIn = 0.0;
  if (hI > 0.0) {
    float t0 = max(-bI - sqrt(hI), 0.0);
    float t1 = -bI + sqrt(hI);
    tExitIn = t1;
    int steps = int(vSteps);
    float dt = (t1 - t0) / float(steps);
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float t = t0 + dt * ign;
    vec3 last1 = vec3(-999.0);
    vec3 last2 = vec3(-999.0);
    float sizePx = 1.6 * uStarSize;
    // Share regional palette lookups across two adjacent samples in tiny spheres.
    // Density, ribbons, stars, and photos still sample every original C3 step.
    bool smallOrb = vRpx < 19.0;
    vec3 bodyColor = glassBody;
    vec3 coreColor = glassCore;
    vec3 accent = glassCore;
    float f = 0.0;
    for (int i = 0; i < 64; i++) {
      if (i >= steps) break;
      vec3 p = lp + lrd * t;
      float r = length(p) / RIN;
      vec3 q = p * 0.9 + vSeed.xyz * 7.0;
      vec4 w = texture(uNoise, q * 0.32 + vec3(0.0, ft * 0.028, ft * 0.017));
      vec3 qw = q + (w.xyz - 0.5) * 1.7;
      vec4 n = texture(uNoise, qw * 0.5 + vec3(ft * 0.013, -ft * 0.019, 0.0));
      float fbm = n.x * 0.65 + n.y * 0.35;
      // 맑음(clear): 색을 중심에 모으고 가장자리는 투명하게 → 중심과 가장자리 사이의 깊이감
      float falloff = mix(1.0 - smoothstep(0.2, 1.0, r), 1.0 - smoothstep(0.0, 0.8, r), uClear);
      // 사진 앞쪽 구름은 엷게 걷어 사진이 빛 너머로 비치게
      float clearPh = 0.0;
      if (!photoDone) {
        vec2 up = vec2(dot(p, uL), dot(p, vL)) / phHalf;
        vec2 ap = abs(up);
        float ep = mix(length(up), pow(pow(ap.x, 4.0) + pow(ap.y, 4.0), 0.25), 0.55);
        clearPh = smoothstep(1.15, 0.35, ep) * phStr;
      }
      // 탄생: 빛이 중심에서부터 모여 자라도록 핵 반경 밖은 비움 (일반 구슬은 coreScale = 1 → 영향 없음)
      float gather = coreScale > 0.999 ? 1.0 : 1.0 - smoothstep(coreScale * 0.9, coreScale * 0.9 + 0.18, r);
      float phClear = 0.62;
#ifdef HERO
      phClear = mix(0.62, 0.88, uPhotoReveal); // 꺼내면 사진 앞의 빛이 더 걷혀 보존된 장면처럼 선명하게
#endif
      float cloud = smoothstep(0.32, 0.72, fbm) * falloff * cloudFade * gather * (1.0 - phClear * clearPh);

      vec3 pc = p / max(coreScale, 0.05);
      vec3 dc = pc - cc;
      float nebula = exp(-dot(dc, dc) * 10.0) * (0.55 + 0.9 * n.z) * step(0.0, coreScale - 0.01);
      vec3 pr = vec3(dot(pc, e1), dot(pc, e2), dot(pc, ax));
      float ry = pr.y - 0.24 * sin(pr.x * 3.1 + ft * 0.55 + vSeed.x * 6.28);
      float rz = pr.z * 1.3 - 0.12 * cos(pr.x * 2.2 + ft * 0.4);
      float ribbon = exp(-(ry * ry * 60.0 + rz * rz * 18.0)) * (1.0 - smoothstep(0.42, 0.8, abs(pr.x))) * (0.6 + 0.7 * n.w);

      vec3 col = mix(vColB, vColA, smoothstep(0.3, 0.78, fbm + (1.0 - r) * 0.38));
      col = mix(col, vColC, smoothstep(0.55, 0.85, n.w) * 0.55);

      float oLayer = opal * smoothstep(0.42, 0.98, r) * (0.55 + 0.45 * n.y) * cloudFade * gather * (1.0 - 0.85 * uClear);
      vec3 fire = opalFire(n.z * 1.6 + dot(lrd, p) * 1.1 + vParams.z);
      vec3 opalCol = mix(vec3(0.97, 0.94, 0.96), fire, 0.62 * min(uIrid, 1.0));
      opalCol = mix(opalCol, vColB, 0.25);
      if (sealed) opalCol = mix(vec3(0.95, 0.93, 0.9), vColA, 0.25);

      float frontK = 1.0 - 0.6 * clearPh * (phClear - 0.5) * 2.6; // 사진 앞쪽 성운 · 리본도 엷게
      nebula *= max(frontK, 0.25);
      ribbon *= max(frontK, 0.35);
      vec3 em = col * (dens * cloud * 2.7)
              + nebCol * (uNebula * wNeb * nebula * coreGain * 4.2)
              + ribCol * (uRibbon * wRib * ribbon * coreGain * 4.4)
              + opalCol * (oLayer * 1.7);
      if (emotionMode >= 3.5 && !sealed) {
        float cloudCoord = clamp(0.48 + dot(pc, e1) * 0.40 + (fbm - 0.5) * 0.48, 0.0, 0.999) * cumulative.w;
        float ribbonCoord = clamp(0.5 + pr.x * 0.47 + 0.12 * sin(pr.y * 6.0 + ft * 0.3), 0.0, 0.999) * cumulative.w;
        vec3 cloudColor = emotionColor(cloudCoord, channels, cumulative);
        vec3 ribbonColor = emotionColor(ribbonCoord, channels, cumulative);
        float cloudEnergy = dens * cloud * 2.7 + uNebula * wNeb * nebula * coreGain * 4.2;
        float ribbonEnergy = uRibbon * wRib * ribbon * coreGain * 4.4;
        em = cloudColor * cloudEnergy + ribbonColor * ribbonEnergy + opalCol * (oLayer * 1.7);
      }
      float sig = dens * cloud * 3.3 + nebula * 1.0 + ribbon * 0.35 + oLayer * 2.3;

      if (volumetric) {
        if (!smallOrb || (i % 2) == 0) {
          f = fieldCoordinate(pr, w.xyz, emotionMode);
          fieldPalette(f, channels, spatial, bodyColor, coreColor, accent);
        }
        exitTint = mix(exitTint, bodyColor, 0.58);
        // Broad pigment stays visible between luminous clouds and near the inner rim.
        float pigment = (0.36 + 0.66 * smoothstep(0.24, 0.78, fbm)) * (1.0 - smoothstep(0.49, 1.1, r));
        pigment *= gather * (1.0 - 0.80 * clearPh);
#ifdef HERO
        pigment *= 1.0 - 0.58 * uPhotoReveal * (hasPh ? 1.0 : 0.12);
#endif
        float cloudEnergy = dens * (cloud * 1.45 + pigment * 1.22);
        float diffuseNebula = pigment * smoothstep(0.30, 0.75, 0.7 * n.z + 0.3 * fbm);
        float curvedSilk = exp(-(ry * ry * 11.0 + rz * rz * 5.2)) * pigment;
        float nebEnergy = uNebula * coreGain * (nebula * 1.36 + diffuseNebula * (emotionMode < 1.5 ? 1.3 : 0.53));
        float silkEnergy = uRibbon * coreGain * (ribbon * 1.7 + curvedSilk * (emotionMode > 1.5 && emotionMode < 2.5 ? 2.25 : 0.9));
        vec3 body = mix(bodyColor * (0.86 + 0.22 * n.y), coreColor, smoothstep(0.25, 0.83, fbm));
        em = body * cloudEnergy + coreColor * nebEnergy + mix(coreColor, accent, 0.42) * silkEnergy
           + mix(opalCol, accent, 0.36) * (oLayer * 1.5);
        sig = cloudEnergy * 0.94 + nebEnergy * 0.30 + silkEnergy * 0.23 + oLayer * 2.3;
#ifdef EMOTION_DEBUG
        if (uEmotionDebug == 1) diagnostic += bodyColor * dt;
        if (uEmotionDebug == 2) diagnostic += coreColor * smoothstep(0.3, 0.6, f) * dt;
        if (uEmotionDebug == 3) diagnostic += vec3(sig) * dt;
        if (uEmotionDebug == 4) diagnostic += coreColor * nebEnergy * dt;
        if (uEmotionDebug == 5) diagnostic += accent * silkEnergy * dt;
#endif
      }
#ifdef EMOTION_DEBUG
      if (uEmotionDebug == 6) diagnostic += T * em * dt;
#endif
      acc += T * em * dt;
      T *= exp(-sig * dt);

#ifdef EMOTION_DEBUG
      vec3 beforeStars = acc;
#endif
      if (starD > 0.0 && gather > 0.01) {
        acc += T * starCell(p, lp, lrd, 4.6, starD, sizePx, 0.0, wClu, ft, last1) * coreGain * 0.9 * gather;
        // 두 번째(더 깊고 고운) 별가루 층은 화면에서 커질수록 서서히 — 병에서 꺼낼 때 갑자기 생기지 않게
        if (vSteps > 9.0 && uStarLayers > 0.0) {
          acc += T * starCell(p, lp, lrd, 8.5, starD * 0.8, sizePx * 0.7, 1.0, wClu, ft, last2) * coreGain * 0.6 * smoothstep(9.0, 16.0, vSteps) * uStarLayers;
        }
      }
#ifdef EMOTION_DEBUG
      if (uEmotionDebug == 9) diagnostic += acc - beforeStars;
#endif
      if (!photoDone && t >= tP) {
        photoDone = true;
        vec3 hit = lp + prd * tP;
        vec2 uv = vec2(dot(hit, uL), dot(hit, vL)) / phHalf;
        vec2 aa = abs(uv);
        float nn = texture(uNoise, vec3(uv * 0.33, 0.37) + vSeed.xyz).x;
        // 사각 테두리 없이: 원 + 둥근 사각의 중간 모양으로 가장자리가 빛 속에 녹아든다 (얼굴 · 중심은 그대로)
        float er = mix(length(uv), pow(pow(aa.x, 4.0) + pow(aa.y, 4.0), 0.25), 0.55) + (nn - 0.5) * 0.14;
        float sd = er - 1.0;
        // 기본(병 속 · D): 넓게 번지는 비네트 — 작은 구슬에서도 '빛 속 장면'으로 읽힘
        float m = smoothstep(1.02, 0.3, er);
#ifdef HERO
        if (uPhotoMode < 0.5) {
          m *= 1.0 - uPhotoReveal; // A 는 꺼내면 뒷벽 곡면으로
        } else if (uPhotoMode < 1.5) {
          m = mix(m, smoothstep(1.0, 0.86, er), uPhotoReveal); // B: 또렷한 사진 레이어 (가장자리만 살짝)
        } else if (uPhotoMode < 2.5) {
          float front = uPhotoReveal * 1.4 - (0.32 * length(uv) + 0.55 * nn);
          m = mix(m, smoothstep(1.0, 0.6, er) * smoothstep(0.0, 0.22, front), uPhotoReveal); // C: 빛이 걷히며 보존된 장면처럼
        } else {
          m = mix(m, smoothstep(1.0, 0.5, er), uPhotoReveal); // D: 별빛으로 녹아드는 넓은 가장자리
        }
#endif
        vec2 tuv = vPhoto.xy + clamp(uv * 0.5 + 0.5, 0.0, 1.0) * vPhoto.zw;
        vec3 ph = texture(uPhoto, tuv).rgb * 1.04;
        // 작은 크기에서도 형태가 읽히도록 약간의 대비
        float phL = dot(ph, vec3(0.299, 0.587, 0.114));
        ph = max(mix(vec3(phL), ph, 1.08), 0.0);
        ph = clamp((ph - 0.5) * 1.1 + 0.52, 0.0, 1.2);
        // 병 속에서는 감정 색에 살짝 물들어 구슬과 하나로, 확대하면 사진 본래 색에 가깝게
        float tintK = 0.34;
#ifdef HERO
        tintK = mix(0.34, 0.06, uPhotoReveal);
#endif
        ph = mix(ph, ph * (glassCore * 0.55 + 0.6), tintK);
        float edge = smoothstep(-0.45, 0.0, sd);
        ph = mix(ph, ph * (glassBody * 0.6 + 0.55), 0.22 * edge);
        // 어두운 사진(야경 등)이 구슬 속에 검은 구멍처럼 보이지 않게: 그늘은 감정 빛으로 살짝 채우고,
        // 어두운 부분은 뒤쪽 빛이 조금 비쳐 나오게 (밝은 부분은 또렷하게 가림)
        float shadowK = (1.0 - smoothstep(0.05, 0.5, phL)) * 0.22;
        ph += mix(glassBody, glassCore, 0.5) * shadowK;
        float a = m * phStr;
#ifdef EMOTION_DEBUG
        if (uEmotionDebug == 10) diagnostic += T * ph * a;
#endif
        acc += T * ph * a;
        T *= 1.0 - a * mix(0.7, 0.92, smoothstep(0.08, 0.45, phL));
      }
      t += dt;
    }
  }
  acc = satAdjust(acc, uSat) * uGlow;

  // 구슬 너머 (뒤쪽 유리를 빠져나간 방향의 환경 + 유리 몸체 색)
  float tOut = -2.0 * dot(lp, lrd);
  vec3 pe = lp + lrd * tOut;
  vec3 outD = refract(lrd, -normalize(pe), uIor);
  if (dot(outD, outD) < 0.01) outD = reflect(lrd, -normalize(pe));
  vec3 outW = R * outD;
  vec3 tint = mix(vColB * 0.7 + 0.12, mix(vColB, vec3(1.0), 0.7), uClarity);
  vec3 transmittedLight = throughEnv(outW);
  vec3 through = transmittedLight * tint * uThrough;
  if (uClear > 0.0) {
    vec3 envR = mix(envColor(outW, rough * 0.5), transmittedLight, 0.35);
    // 맑은 유리라도 감정 색 유리를 지나온 빛 → 배경이 비쳐도 회색 · 우윳빛이 아니라 맑은 파스텔
    vec3 glassCol = mix(mix(vColB, vColA, 0.35), vec3(1.0), 0.38);
    through = mix(through, envR * glassCol * uThrough * 1.12, uClear * 0.6);
  }
  if (volumetric) {
    vec3 tintAtExit = mix(glassBody, exitTint, 0.68);
    vec3 transmitted = transmittedLight * (0.31 + tintAtExit * 0.69) * uThrough;
    through = mix(through, transmitted, 0.83);
  }
  if (uGloss > 0.0) {
    // 유리구슬은 빛을 모아 반대편 안쪽에 따뜻한 빛 자국을 남긴다
    vec3 Ll = Rt * uLightDir;
    float caus = pow(max(dot(normalize(pe), -Ll), 0.0), 5.0);
    through += uLightColor * mix(glassBody, vec3(1.0, 0.95, 0.86), 0.55) * caus * uGloss * 0.55 * (sealed ? 0.3 : 1.0);
  }
  // 유리 두께감: 비스듬한 시선일수록 껍질 유리를 길게 지나며 살짝 물든다 (가장자리의 색 고리)
  float shellLen = hI > 0.0 ? max(tOut - (tExitIn - max(-bI - sqrt(max(hI, 0.0)), 0.0)), 0.0) : tOut;
  vec3 shellTint = mix(vec3(1.0), exp(-shellLen * (1.0 - mix(vColB, vColA, 0.35)) * 0.9), 0.55);
#ifdef HERO
  if (hasPh && uPhotoMode < 0.5 && uPhotoReveal > 0.001) {
    // 굴절 광선을 쓰면 사진이 뒤집히고 눌린다 → 곧은 시선으로 안쪽 뒷벽에 투영 (정면 투영이라 비율 · 얼굴 왜곡 없음)
    vec3 srd = normalize(Rt * rd);
    float bA = dot(lp, srd);
    float tA = -bA + sqrt(max(bA * bA - (dot(lp, lp) - RIN * RIN), 0.0));
    vec3 hitA = lp + srd * tA;
    vec2 uv = vec2(dot(hitA, uL), dot(hitA, vL)) / (phHalf * 1.15);
    vec2 aa = abs(uv);
    float sd = length(max(aa - 0.84, 0.0)) - 0.16;
    float m = smoothstep(0.0, -0.12, sd) * uPhotoReveal;
    through = mix(through, texture(uPhoto, vPhoto.xy + clamp(uv * 0.5 + 0.5, 0.0, 1.0) * vPhoto.zw).rgb, m);
  }
#endif

  // 외부 유리층
  vec3 rW = reflect(rd, nW);
  vec3 refl = envColor(rW, rough);
  refl += uEnvTop * uEnv * pow(1.0 - cosi, 3.0) * 0.35;
  float ns = texture(uNoise, lp * 0.3 + vSeed.zyx).x;
  float iridMask = smoothstep(0.44 - opal * 0.34, 0.74, ns) * smoothstep(0.1, 0.8, 1.0 - cosi) * uIrid * (sealed ? 0.3 : 1.0);
  float fx = 0.9 * (1.0 - cosi) + vParams.z + ns * 0.7;
  vec3 film = mix(thinFilm(fx), opalFire(fx), 0.6);
  refl = mix(refl, refl * (film * 1.5 + 0.1), iridMask);
  float specPow = mix(1400.0, 90.0, clamp(rough * 3.5, 0.0, 1.0));
  float spec = pow(max(dot(rW, uLightDir), 0.0), specPow) * mix(5.0, 0.8, clamp(rough * 3.5, 0.0, 1.0));
  vec3 sheen = film * iridMask * 0.07;
  vec3 extra = vec3(0.0);
  if (uGloss > 0.0) {
    float kd = max(dot(rW, uLightDir), 0.0);
    // 아주 작고 선명한 햇살 점 + 부드러운 넓은 광택 + 반대쪽 보조광의 작은 푸른 하이라이트
    float s2 = pow(kd, 4200.0) * 14.0 + pow(kd, 160.0) * 0.16;
    float s3 = pow(max(dot(rW, normalize(vec3(-0.92, 0.22, 0.25))), 0.0), 900.0) * 1.1;
    extra += (uLightColor * s2 + vec3(0.86, 0.92, 1.0) * s3) * uGloss;
    // 가장자리의 섬세한 무지갯빛 (시점 · 회전에 따라 흐름, 형광색이 되지 않게 흰빛 쪽으로)
    vec3 rimIr = mix(mix(thinFilm(fx * 1.3 + 0.2), opalFire(fx), 0.5), vec3(1.0), 0.3);
    float rimM = pow(1.0 - cosi, 2.2) * uGloss * 0.3 * (sealed ? 0.3 : 1.0);
    refl = mix(refl, refl * rimIr * 1.5, rimM);
    extra += rimIr * rimM * 0.05;
  }
  if (uGlint > 0.0 && !sealed) {
    // 유리 표면의 작은 반짝임: 미세면 하나하나가 빛을 눈 쪽으로 반사할 때만 → 회전 · 흔들림 · 시점에 따라 나타났다 사라짐
    float gs = 6.0;
    vec3 gc = floor(lp * gs);
    vec3 gh = hash33(gc + vSeed.xyz * 31.0 + 3.1);
    if (gh.x < 0.6) {
      vec3 cpos = normalize((gc + 0.3 + 0.4 * hash33(gc.yzx + 1.7)) / gs);
      vec3 mn = normalize(R * cpos + (gh - 0.5) * 0.55);
      float on = smoothstep(0.94, 0.997, max(dot(reflect(rd, mn), uLightDir), 0.0));
      float szg = (1.0 + 1.4 * gh.y) / max(vRpx, 1.0);
      float qd = dot(lp - cpos, lp - cpos) / (szg * szg);
      float tw = 0.65 + 0.35 * sin(uTime * (1.1 + gh.z * 1.8) + gh.y * 30.0);
      extra += vec3(1.0, 0.97, 0.9) * (exp(-qd) * 3.2 + exp(-qd * 0.25) * 0.3) * on * tw * uGlint;
    }
  }

  float glassForm = 1.0;
  float sweep = 0.0;
#ifdef HERO
  glassForm = uGlassForm;
  sweep = exp(-pow(dot(nW, normalize(vec3(0.75, 0.55, 0.35))) - (uSweep * 2.6 - 1.3), 2.0) * 34.0) * step(0.001, uSweep) * step(uSweep, 0.999);
#endif
  vec3 inside = (acc + T * through * glassForm) * shellTint;
  // 진주 광택: 오팔 디자인에서 각도에 따라 핑크 · 라벤더 · 골드가 몸 전체에 은은하게 흐름
  vec3 pearl = opalFire(fx * 0.8 + ns * 0.5 + 0.15) * (0.25 + pow(1.0 - cosi, 1.3)) * opal * 0.42;
  vec3 col = inside * (1.0 - F * glassForm) + (refl * F + uLightColor * spec + sheen + pearl) * glassForm;
  col += vec3(1.0, 0.93, 0.8) * sweep * 0.6 * (0.3 + 0.7 * (1.0 - cosi));
  col += extra * glassForm;
  col *= mix(1.0, 0.6, uDim * (1.0 - vState.x));
  float alpha = 1.0;
#ifdef HERO
  alpha = mix(clamp(1.0 - T, 0.0, 1.0), 1.0, glassForm);
#endif
  if (volumetric) {
    float peak = max(col.r, max(col.g, col.b));
    col *= 1.0 / (1.0 + 0.25 * max(0.0, peak - 0.78));
  }
#ifdef EMOTION_DEBUG
  if (uEmotionDebug == 7) diagnostic = T * through;
  if (uEmotionDebug == 8) diagnostic = refl * F + uLightColor * spec + sheen + pearl + extra;
  if (uEmotionDebug == 11) diagnostic = col;
  if (uEmotionDebug != 0) {
    gl_FragColor = vec4(max(diagnostic, 0.0), 1.0);
  } else
#endif
  gl_FragColor = vec4(neutralTone(col * uExposure), alpha);
  #include <colorspace_fragment>
}
`;
