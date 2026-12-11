/**
 * 첫 발사 시네마틱(13장면) + 탐험 이벤트 장면
 *
 * 발사 13장면
 *  1 발사 시퀀스 시작 — 완성된 전신, 로봇팔·모니터를 내려 놓음
 *  2 감상 — 엔진 · 날개 · 착륙 장치 · 조종석(돔 바깥에서 두 좌석) · 계기판 · 이름과 엠블럼 → 전신을 천천히 돌아봄
 *  3 격납고 문 개방
 *  4 통로를 지나 발사대로 이동 (뒤 위 크레인 샷)
 *  5 발사대 정렬 — 서비스 타워 암 연결
 *  6 카운트다운 10 → 1
 *  7 점화 — 3기 엔진, 화염·연기
 *  8 리프트오프 — 타워 암 분리, 지면을 벗어나며 착륙 다리 접힘
 *  9 타워 통과 — 올려다보는 로우앵글
 * 10 구름층 돌파
 * 11 최대 동압 — 진동, 기체 주변 응결운
 * 12 대기권 탈출 — 파랑 → 검정, 별이 켜짐, 지구의 둥근 테두리
 * 13 궤도 도착 — 엔진 정지, 태양광 전개, '우리의 첫 여행'
 *
 * 31·32 이벤트(구름층·대기권 기록)는 이 장면을 다시 재생하지 않고 '항해 기록 카드'로만 남긴다.
 */
import * as THREE from 'three';
import type { Director } from './assembly';
import type { World } from './world';
import { SpaceEnv } from './space';
import { SpaceView, locationInfo, type LocationId } from './spaceview';
import { Puffs } from './effects';
import { createHangarEnv } from './materials';
import type { JourneyEvent } from '@/features/our-universe/journey';
import { DESTINATIONS } from '@/features/our-universe/journey';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const smooth = (x: number) => x * x * (3 - 2 * x);

/** 우주 모드 진입: 격납고 숨김, 우주 환경 */
export function enterSpace(w: World): SpaceEnv {
  const sp = new SpaceEnv(w.quality, w.stage.tier);
  w.stage.scene.add(sp.group);
  w.hangar.group.visible = false;
  w.stage.scene.fog = null;
  w.stage.scene.background = null;
  const env = createHangarEnv(w.stage.renderer, 'space');
  const prevEnv = w.stage.scene.environment;
  w.stage.scene.environment = env;
  sp.own({ dispose: () => env.dispose() });
  const off = w.stage.onFrame((dt, t) => {
    sp.follow(w.stage.camera);
    w.stage.camera.updateMatrixWorld();
    sp.syncSun(w.stage.camera);
    sp.update(dt, t);
  });
  sp.own({
    dispose: () => {
      off();
      w.stage.scene.environment = prevEnv;
    },
  });
  return sp;
}

export function exitSpace(w: World, sp: SpaceEnv | null) {
  sp?.dispose();
  w.hangar.group.visible = true;
  w.stage.scene.background = new THREE.Color('#0d0c0b');
  w.stage.scene.fog = new THREE.Fog('#0d0c0b', 14, 34);
  if (w.ship) {
    w.ship.group.position.set(0, 0, 0);
    w.ship.group.rotation.set(0, 0, 0);
  }
  w.stage.controls.maxDistance = 8.2;
  w.stage.camera.far = 400;
  w.stage.camera.updateProjectionMatrix();
}

export async function launchCinematic(d: Director, names: [string, string]) {
  const w = d.world;
  const ship = w.ship;
  if (!ship) return;
  const hg = w.hangar;
  const h = ship.meta.height;
  w.show(30);
  ship.group.position.set(0, 0, 0);
  w.stage.controls.enabled = false;
  const restore = () => {
    w.stage.controls.enabled = true;
  };
  const red = w.mats.get('nav_red') as THREE.MeshStandardMaterial;
  let warn = true;
  const offWarn = w.stage.onFrame((_dt, t) => {
    if (warn) red.emissiveIntensity = 0.6 + 2.6 * (0.5 + 0.5 * Math.sin(t * 8));
  });
  let sp: SpaceEnv | null = null;
  const clouds = new Puffs(w.stage.tier === 'low' ? 60 : 140, '#ffffff', false, 0.85);
  w.stage.scene.add(clouds.points);
  d.own(clouds.points, () => clouds.dispose());
  // 구름 입자 갱신 — 빠져 있어 '구름층 돌파' 캡션 동안 구름이 한 번도 보이지 않았다
  const offClouds = w.stage.onFrame((dt) => clouds.update(dt));
  d.own(new THREE.Object3D(), offClouds);
  try {
    // ── 구도 도우미 ──
    // 발사 시네마틱은 '부품'이 아니라 완성된 우주선을 본다. 조립 때 남은 부품 상자(subject)를 그대로 쓰면
    // 가림 해결기가 그 부품을 맞추느라 엠블럼·링·좌석 사이 바닥을 초근접으로 잡았다(OQ-04) → 전부 직접 계산한 고정 구도.
    d.subject = null;
    const aspect = w.stage.camera.aspect || 0.46;
    const bb = new THREE.Box3().setFromObject(ship.group);
    const R = Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z, ship.meta.radius);
    const top = bb.max.y;
    const tanH = (fov: number) => Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    /** 키 hh, 폭 ww 를 여백 포함해 담는 거리 (세로 화면이면 폭이 기준) */
    const fit = (hh: number, ww: number, fov: number) => Math.max((hh * 1.25) / (2 * tanH(fov)), (ww * 1.2) / (2 * tanH(fov) * aspect));
    const dir = (az: number, el: number) => {
      const a = THREE.MathUtils.degToRad(az);
      const e = THREE.MathUtils.degToRad(el);
      return V(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    };
    /** 격납고 안: 벽(반지름 8.1m)을 넘지 않게 거리를 줄이고 그만큼 화각을 넓힌다 */
    const shot = async (tgt: THREE.Vector3, az: number, el: number, dist: number, fov: number, dur: number, opts: { minY?: number; wall?: boolean; push?: number } = {}) => {
      let dd = dist;
      let ff = fov;
      const dv = dir(az, el);
      if (opts.wall !== false) {
        for (let i = 0; i < 40; i++) {
          const pp = tgt.clone().addScaledVector(dv, dd);
          if (Math.hypot(pp.x, pp.z) <= 8.1 || dd < 2) break;
          dd *= 0.95;
        }
        ff = Math.min(68, THREE.MathUtils.radToDeg(2 * Math.atan((tanH(fov) * dist) / dd)));
      }
      const pos = tgt.clone().addScaledVector(dv, dd);
      if (opts.minY !== undefined && pos.y < opts.minY) pos.y = opts.minY;
      if (opts.push) {
        // 컷 + 느린 밀어 들어가기: 반대편으로 옮겨 갈 때 카메라가 동체를 관통하지 않게 (l07 의 동체 내부 통과)
        // 같은 프레임에 두 번 요청하면 앞의 컷이 덮여 이전 자리에서 날아온다 → 컷이 적용될 한 프레임을 기다림
        d.camAt(pos, tgt, 0.01, ff);
        await d.wait(0.05);
        d.camAt(tgt.clone().lerp(pos, 1 - opts.push), tgt, dur, ff);
      } else d.camAt(pos, tgt, dur, ff);
    };
    const S = ship.group.position;
    const part = (k: Parameters<typeof ship.partCenter>[0]) => ship.partCenter(k).add(S);
    /** 부품이 동체 축에서 바깥으로 향한 방위각 */
    const outAz = (c: THREE.Vector3, fb: number) => (Math.hypot(c.x - S.x, c.z - S.z) < 0.15 ? fb : THREE.MathUtils.radToDeg(Math.atan2(c.x - S.x, c.z - S.z)));
    // 격납고 정리: 로봇팔·현황 모니터를 내려 놓는다 (전경 가림 OQ-04/05). 첫 컷과 함께 바뀌어 튀어 보이지 않게
    const stowed: THREE.Object3D[] = [];
    for (const n of ['monitors', 'arm_L', 'arm_R']) {
      const o = hg.group.getObjectByName(n);
      if (o) stowed.push(o);
    }
    const stowVis = stowed.map((o) => o.visible);
    d.own(new THREE.Object3D(), () => stowed.forEach((o, i) => (o.visible = stowVis[i])));
    stowed.forEach((o) => (o.visible = false));
    ship.initialsK = 1;
    ship.screenBoot = 1;
    ship.bootLevels = [1, 1, 1, 1];
    ship.redrawDecals();

    // 1 발사 시퀀스 시작 — 완성된 전신 (정면 3/4)
    const full = V(0, h * 0.5, 0);
    const fullD = fit(h, 2 * R, 40);
    d.caption('발사 시퀀스 시작', `${names[0]} · ${names[1]}의 첫 여행`);
    d.sfx('power_up');
    await shot(full, 20, 8, fullD * 1.02, 40, 2.4, { push: 0.08 });
    await d.wait(2.4);
    // 2 감상 — 우리가 함께 조립한 부품들을 한 바퀴 (부품 매크로 없이 '부품이 보이는 중간 거리')
    // 2-1 엔진: 뒤쪽 아래에서 노즐 3기
    const eng0 = part('engine_main');
    d.caption('엔진 3기', '함께 맞춘 추진 장치');
    await shot(V(S.x, 0.95, S.z), 200, 2, R * 2 + 1.8, 46, 2.3, { minY: 0.4, push: 0.07 });
    d.sfx('hum_on', { gain: 0.35, delay: 0.5 });
    await d.wait(2.3);
    // 2-2 날개: 날개 바깥쪽 앞에서, 동체와 이어진 뿌리까지
    const wl = part('wing_left');
    const wAz = outAz(wl, -90);
    d.caption('날개', '대기권에서 자세를 잡아요');
    await shot(wl.clone().lerp(V(S.x, wl.y, S.z), 0.15), wAz - 42, 12, R + 4.2, 44, 2.2, { push: 0.07 });
    await d.wait(2.2);
    // 2-3 착륙 장치: 바닥 가까이에서 다리와 발판
    const gear = part('landing_gear');
    d.caption('착륙 장치', '새로운 땅에 내려앉을 다리');
    await shot(V(S.x, Math.max(0.7, gear.y), S.z), wAz + 100, 4, R * 2.5 + 1.2, 46, 2.2, { minY: 0.4, push: 0.07 });
    await d.wait(2.2);
    // 2-4 조종석: 돔 바깥 위·뒤에서 유리 너머로 두 좌석과 계기판 (내부를 지나는 카메라 없음)
    const cp = ship.meta.cockpit.clone().add(S);
    const dash = part('dashboard');
    const seatsMid = part('seat_1').lerp(part('seat_2'), 0.5);
    const cockTgt = seatsMid.clone().lerp(dash, 0.45).setY(Math.max(cp.y, seatsMid.y));
    const aboveD = (tgt: THREE.Vector3, el: number) => Math.max(2.2, (top + 0.45 - tgt.y) / Math.sin(THREE.MathUtils.degToRad(el)));
    d.caption('조종석', '나란히 앉은 두 사람');
    if (ship.design === 'B') await shot(cockTgt, 228, 38, aboveD(cockTgt, 38), 44, 2.0, { push: 0.06 });
    // A·C: 조종석 위가 금속 지붕(노즈)이고 앞 유리 너머는 계기판 뒷면이라 밖에서는 좌석이 보이지 않는다
    //  → 실내 '어깨 너머' 시점으로 컷 (앱 조종석 보기와 같은 눈높이 — 지붕 아래). 이동 경로가 선체를 지나지 않게 컷으로만 들어가고 나온다
    //  눈 위치는 18단계 '어깨 너머' 구도(A·B·C 검증)와 같은 계산: 계기판 뒤 0.85m, 데크 위 1.4m
    const dHome = ship.parts.get('dashboard')?.homePos ?? V(0, cp.y, 0.4);
    const deckY = dHome.y - 0.25;
    //  C는 노즈 안쪽 센서 하우징이 데크+1.4m에 있어 화면을 검은 구로 가렸다 → 눈을 조금 낮추고 당긴다
    const [eUp, eBack] = ship.design === 'C' ? [1.15, 0.75] : [1.4, 0.85];
    const inEye = ship.group.localToWorld(V(0, deckY + eUp, dHome.z - eBack));
    const inLook = ship.group.localToWorld(V(0, deckY + 0.42, dHome.z - 0.06));
    if (ship.design !== 'B') {
      // 실내는 가림 회피 해결기가 카메라를 밖으로 밀어내므로 무대 카메라를 직접 움직인다 (앱 조종석 보기와 동일)
      //  궤도 컨트롤 최소거리(2.2m)가 트윈 뒤 카메라를 노즈콘 안으로 밀어내 아이보리 벽만 보였다 → 실내 컷 동안만 낮춘다 (카운트다운 전에 복구)
      w.stage.controls.minDistance = 0.3;
      w.stage.flyTo(inEye.clone().lerp(inLook, -0.06), inLook, 0.01, 52);
      await d.wait(0.05);
      w.stage.flyTo(inEye, inLook, 2.0, 50);
    }
    await d.wait(2.0);
    // 2-5 계기판: 같은 자리에서 계기판 쪽으로 살짝 밀어 들어가며 화면 4개가 켜진 모습
    d.caption('계기판', '모든 시스템 정상');
    d.sfx('beep_soft', { pitch: 1.2 });
    if (ship.design === 'B') await shot(dash.clone().lerp(cockTgt, 0.25), 136, 42, aboveD(dash, 42), 40, 2.0);
    // A·C: 같은 실내 시점에서 계기판 쪽으로 천천히 밀어 들어가 화면 4개
    else w.stage.flyTo(inEye.clone().lerp(inLook, 0.22), inLook, 2.0, 44);
    await d.wait(2.0);
    // 2-6 이름과 엠블럼: 명판이 읽히는 중간 거리 (초근접 금지)
    const em = part('emblem');
    const emAz = outAz(em, 0);
    d.caption(ship.custom?.shipName ?? '온기호', `${names[0]} ♥ ${names[1]}`);
    await shot(em, emAz + 12, 8, 3.4, 38, 2.2, { push: 0.08 });
    await d.wait(2.2);
    // 2-7 감상: 전신을 천천히 돌아보며 (성취감 — 완성된 실루엣)
    d.caption('우리가 만든 우주선', '30편의 일기가 한 척의 배가 되었어요');
    d.sfx('complete', { gain: 0.5 });
    await shot(full, -50, 12, fullD * 1.1, 40, 0.01);
    await d.wait(0.5);
    await d.tween(4.2, (k) => {
      const az = -50 + smooth(k) * 100; // 조명 타워(±70°, ±130°) 사이 앞쪽 호
      const pp = full.clone().addScaledVector(dir(az, 12 - k * 6), fullD * 1.1);
      const r = Math.hypot(pp.x, pp.z);
      if (r > 8.1) pp.multiplyScalar(8.1 / r).setY(pp.y);
      w.frameReq({ target: full.clone(), distance: pp.distanceTo(full), az: THREE.MathUtils.radToDeg(Math.atan2(pp.x - full.x, pp.z - full.z)), el: THREE.MathUtils.radToDeg(Math.asin((pp.y - full.y) / pp.distanceTo(full))), dur: 0.05, fov: 40 * (fullD * 1.1 > pp.distanceTo(full) ? (fullD * 1.1) / pp.distanceTo(full) : 1) ** 0.6, subject: null, free: true });
    });
    // 3 격납고 개방 — 문 쪽(-Z)을 향한 뒤에서 우주선 너머로 문이 열리는 모습
    d.caption('격납고 개방', undefined);
    await shot(full, 22, 12, fullD * 1.1, 42, 0.01); // 앞에서: 우주선 너머로 열리는 문
    if (hg.doorK < 1) {
      d.sfx('servo_long');
      await d.tween(2.6, (k) => (hg.doorK = Math.max(hg.doorK, k)), smooth);
    } else await d.wait(1.4);
    // 4 통로 이동 (three -Z 방향, 발사대 z=-30) — 뒤 위에서 따라가는 크레인 샷
    d.caption('발사대로 이동', '통로 조명이 하나씩 켜집니다');
    const roll = d.loop('hydraulic_hold');
    await d.tween(6.0, (k) => {
      ship.group.position.z = -30 * k;
      roll.set({ gain: 0.06 * Math.sin(k * Math.PI) + 0.01 });
      const tgt = V(0, h * 0.5, ship.group.position.z);
      w.frameReq({ target: tgt, distance: fullD * (1.25 - k * 0.15), az: 168, el: 18 - k * 6, dur: 0.05, fov: 42, subject: null, free: true });
    }, smooth);
    roll.stop();
    d.sfx('thunk');
    // 5 발사대 정렬 — 옆에서 서비스 타워 암이 붙는다
    d.caption('발사대 정렬', '서비스 타워 연결');
    const padC = V(0, h * 0.5, ship.group.position.z);
    await shot(padC, -62, 8, fullD * 1.3, 40, 1.4, { wall: false }); // 타워(+X 쪽)가 앞을 가리지 않는 쪽
    const arm = hg.towerArm;
    const qa = new THREE.Quaternion();
    if (arm) {
      d.sfx('servo');
      await d.tween(1.4, (k) => arm.node.quaternion.copy(arm.rest).multiply(qa.setFromAxisAngle(V(0, 1, 0), arm.open * (1 - k))));
      d.sfx('clamp');
    } else await d.wait(1.4);
    // 6 카운트다운 — 전신, 살짝 아래에서
    await shot(padC, -28, 5, fullD * 1.35, 38, 2.6, { wall: false, push: 0.05 });
    w.stage.controls.minDistance = 2.2;
    for (let i = 10; i >= 1; i--) {
      d.caption(String(i), i === 10 ? 'T-minus' : i <= 3 ? '점화 준비' : undefined);
      d.sfx('beep_soft', { pitch: i <= 3 ? 1.3 : 1 });
      if (i === 3) {
        ship.spin.on = true;
        d.sfx('ignite', { gain: 0.5 });
        // 점화 직전: 노즐을 옆 아래에서
        await shot(V(0, h * 0.28, ship.group.position.z), -70, 3, h * 1.6, 44, 2.0, { wall: false, minY: 0.5, push: 0.06 });
      }
      await d.wait(0.75);
    }
    // 7 점화
    d.caption('점화', undefined);
    const eng = d.loop('engine');
    const base = V(0, 0.1, ship.group.position.z);
    // 점화 빛: 발사대 바닥을 주황빛으로 물들이는 깜빡이는 광원
    const fire = new THREE.PointLight('#ff9a4a', 0, 26, 1.6);
    fire.position.copy(base).setY(0.4);
    w.stage.scene.add(fire);
    d.own(fire, () => fire.dispose());
    const offFire = w.stage.onFrame((_dt, t) => (fire.intensity = ship.throttle * (90 + 30 * Math.sin(t * 37) * Math.sin(t * 13)) * (ship.group.position.y < 30 ? 1 : 0)));
    d.own(new THREE.Object3D(), offFire);
    await d.tween(1.6, (k) => {
      ship.throttle = k;
      eng.set({ gain: 0.1 + k * 0.3, tone: 0.6 + k });
      w.haptic.engine(k);
      d.shake(0.2 + k * 0.5);
      if (Math.random() < 0.6) w.fx.smoke.billow(base, 1.0 + k * 3, 3, 0.8, 0.3);
    });
    // 8 리프트오프 — 타워 암 분리, 발사대를 벗어나면 착륙 다리를 접는다
    // (다리는 기체를 받치고 있어 이륙 '전'에 접을 수 없다 → 지면을 떠난 직후 접힘)
    d.caption('리프트오프', undefined);
    if (arm) void d.tween(1.2, (k) => arm.node.quaternion.copy(arm.rest).multiply(qa.setFromAxisAngle(V(0, 1, 0), arm.open * k)));
    warn = false;
    void d.slowmo(0.45, 1.6);
    // 9 타워 통과 — 로우앵글로 올려다보며 상승 추적
    let gearSfx = false;
    await d.tween(5.0, (k) => {
      ship.group.position.y = 70 * k * k;
      const g = Math.min(1, Math.max(0, (k - 0.12) / 0.3));
      if (g > 0 && !gearSfx) {
        gearSfx = true;
        d.sfx('servo', { gain: 0.5 });
        d.caption('리프트오프', '착륙 다리 접는 중');
      }
      ship.fold.gear = 1 - smooth(g);
      w.frameReq({ target: V(0, ship.group.position.y + h * 0.5, ship.group.position.z), distance: fullD * 1.05 + k * 8, az: 200 + k * 20, el: 2 - k * 10, dur: 0.05, fov: 44, subject: null, free: true });
      d.shake(0.4);
      if (Math.random() < 0.5) w.fx.smoke.billow(base, 4, 2, 1.0, 0.2);
    }, (x) => x);
    // 10 구름층 — 하늘 돔으로 전환
    sp = enterSpace(w);
    sp.setAltitude(0);
    w.stage.camera.far = 2000;
    w.stage.camera.updateProjectionMatrix();
    ship.group.position.set(0, 0, 0);
    d.caption('구름층 돌파', '고도 12 km');
    w.stage.controls.maxDistance = 30;
    ship.fold.gear = 0;
    d.camFree(V(0, h * 0.5, 0), h * 2.6, 60, -6, 0.01, 44);
    clouds.setViewport(w.stage.renderer.domElement.clientHeight);
    // 구름층: 처음엔 위에서 두꺼운 층이 내려와 기체를 감쌌다가(통과) 점점 옅어진다. 카메라 앞을 스치는 큰 덩어리로 속도감
    const camP = w.stage.camera.position;
    await d.tween(3.6, (k) => {
      const dense = k < 0.55 ? 1 : Math.max(0.15, 1 - (k - 0.55) / 0.45);
      const n = Math.round((w.stage.tier === 'low' ? 2 : 4) * dense);
      for (let i = 0; i < n; i++) {
        const p = V((Math.random() - 0.5) * 18, 14 + Math.random() * 12, (Math.random() - 0.5) * 18);
        clouds.spawn(p, V(0, -24 - k * 10, 0), 1.4, 5 + Math.random() * 7, { grow: 2 });
      }
      if (Math.random() < 0.35 * dense) {
        const p = camP.clone().lerp(V(0, h * 0.5, 0), 0.25 + Math.random() * 0.2);
        p.y += 9;
        p.x += (Math.random() - 0.5) * 5;
        clouds.spawn(p, V(0, -34, 0), 0.7, 7 + Math.random() * 5, { grow: 3 });
      }
      sp?.setAltitude(k * 0.25);
      d.shake(0.25);
    }, (x) => x);
    // 11 최대 동압
    d.caption('최대 동압', '기체 주변에 응결운');
    for (let i = 0; i < 20; i++) {
      w.fx.puffs.billow(V(0, h * 0.45, 0), 0.6, 3, 0.35, 0.05);
      d.shake(0.7);
      sp.setAltitude(0.25 + (i / 20) * 0.25);
      await d.wait(0.1);
    }
    // 12 대기권 탈출 — 파랑에서 검정, 지구의 테두리
    d.caption('대기권 탈출', '하늘이 파랑에서 검정으로');
    sp.setPlanet('earth', V(0, -95, -20));
    await d.tween(4.0, (k) => {
      sp?.setAltitude(0.5 + k * 0.5);
      if (sp?.planet) sp.planet.position.y = -95 - k * 20;
      eng.set({ gain: 0.4 - k * 0.2 });
    });
    // 13 궤도 도착
    eng.stop(1.5);
    await d.tween(1.6, (k) => (ship.throttle = 1 - k));
    ship.spin.on = false;
    w.haptic.engine(0);
    d.sfx('power_down', { gain: 0.6 });
    d.sfx('deploy', { delay: 0.6 });
    ship.fold.solar = 0;
    void d.tween(2.2, (k) => (ship.fold.solar = k));
    d.camFree(V(0, h * 0.45, 0), fullD * 1.05, -30, 14, 3.0, 40);
    await d.wait(1.8);
    d.caption('우리의 첫 여행', `${ship.custom?.shipName ?? '온기호'} · ${ship.custom?.initials.join(' · ') ?? ''}`);
    d.sfx('complete');
    d.hap('success');
    await d.wait(3.6);
  } finally {
    offWarn();
    restore();
    w.haptic.engine(0);
    ship.throttle = 0;
    exitSpace(w, sp);
    if (hg.towerArm) hg.towerArm.node.quaternion.copy(hg.towerArm.rest);
    ship.fold.gear = 1;
    w.show(30);
  }
}

/** 이벤트 장면 → 지속 환경 장소 (같은 장소·자산을 그대로 써서 '연출에서 본 것 = 나중에 머무는 곳') */
const SCENE_LOC: Record<string, { id: LocationId; build?: boolean; land?: boolean }> = {
  earth_view: { id: 'earth_orbit' },
  satellite: { id: 'to_moon' },
  moon_orbit: { id: 'moon_orbit' },
  moon_landing: { id: 'moon_surface', land: true },
  moon_base: { id: 'moon_base', build: true },
  rover: { id: 'to_mars' },
  mars_base: { id: 'mars_base', build: true, land: true },
  belt: { id: 'belt' },
  jupiter: { id: 'jupiter' },
  saturn_rings: { id: 'saturn' },
  uranus: { id: 'uranus' },
  neptune: { id: 'neptune' },
  heliopause: { id: 'deep_space' },
  newworld: { id: 'newworld', build: true, land: true },
};

/**
 * 탐험 이벤트 장면 — 이벤트 종류마다 다른 연출 (같은 장면 반복 없음)
 * 도착·건설 장면은 지속 환경(SpaceView)을 그 자리에서 만들어 착륙 → 모듈 운반·연결 → 조명 점등 순으로 보여 준다.
 */
export async function journeyScene(d: Director, ev: JourneyEvent, opts: { initials: [string, string]; shipName: string; planetName?: string | null }) {
  const w = d.world;
  const ship = w.ship;
  if (!ship) return;
  const h = ship.meta.height;
  w.leaveHome();
  w.show(30);
  const scene = ev.scene ?? ev.type;
  const map = SCENE_LOC[scene];
  const dest = DESTINATIONS.find((x) => x.body === ev.body);
  w.stage.controls.maxDistance = 60;
  let sv: SpaceView | null = null;
  let sp: SpaceEnv | null = null;
  try {
    d.caption(ev.title, ev.desc);
    if (map) {
      sv = new SpaceView(w, locationInfo(map.id), { count: ev.index, initials: opts.initials, shipName: opts.shipName, planetName: opts.planetName ?? null }, { building: !!map.build });
      await sv.ready;
      if (map.land) await landing(d, sv, h);
      if (map.build) await construct(d, sv, scene, h);
      if (!map.land && !map.build) await flyby(d, sv, scene, ev.type, h);
      if (scene === 'newworld' && opts.planetName) {
        d.caption(opts.planetName, '우리가 이름 붙인 행성');
        d.sfx('complete');
        await d.wait(2.4);
      }
    } else {
      // 사이 이벤트(관측·사진·별자리·장비·기록): 지금 항해 중인 구간의 하늘에서 짧고 서로 다른 카메라
      sp = enterSpace(w);
      sp.setAltitude(1);
      w.stage.camera.far = 3000;
      w.stage.camera.updateProjectionMatrix();
      const planetAt = ev.arrival ? V(0, -60, -120) : V(90, -30, -420);
      if (ev.body !== 'heliopause') sp.setPlanet(ev.body, planetAt);
      ship.fold.gear = 0;
      const C = V(0, h * 0.5, 0);
      if ((ev.type === 'observe' || ev.type === 'photo') && ev.body !== 'heliopause') {
        // 관측·사진: 피사체(행성, 일출·노을이면 태양)를 우주선 어깨 너머로 프레임에 넣는다 (E-11)
        const sunny = /일출|일몰|노을|태양|황도광/.test(ev.title);
        const dir = sunny ? sp.sunDir.clone() : planetAt.clone().sub(C).normalize();
        const sAz = THREE.MathUtils.radToDeg(Math.atan2(dir.x, dir.z));
        const sEl = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)));
        // 세로 화면은 가로 시야가 좁아(약 24°) 피사체를 우주선 위·아래로 12° 떼어 세로로 쌓는다
        const side = ev.type === 'photo' ? -7 : 7;
        const tgt = C.clone().addScaledVector(dir, h * 0.8);
        const el = THREE.MathUtils.clamp(-sEl + (sEl > -2 ? 12 : -12), -30, 40);
        d.cam(tgt, h * 3.6, sAz + 180 + side * 2.2, el, 0.01, 50);
        d.cam(tgt, h * 3.1, sAz + 180 + side, el, 3.0, 50);
      } else {
        const az = { observe: 30, photo: -50, constellation: 180, upgrade: 90, gear: -120, log: 160, milestone: 20 }[ev.type] ?? 0;
        d.cam(C, h * 2.4, az - 40, ev.type === 'constellation' ? 30 : 8, 0.01);
        d.cam(C, h * 2.4, az, ev.type === 'constellation' ? 30 : 8, 3.0);
      }
      if (scene === 'record_clouds' || scene === 'record_atmo') {
        ship.screenBoot = 1;
        ship.redrawDecals('screen');
        d.sfx('beep_soft');
        await d.wait(3.2);
      } else if (ev.type === 'photo') {
        await d.wait(1.0);
        d.sfx('click_fine');
        d.sfx('relay', { delay: 0.05 });
        const flash = new THREE.PointLight('#ffffff', 40, 10);
        flash.position.set(2, h * 0.6, 3);
        w.stage.scene.add(flash);
        await d.tween(0.4, (k) => (flash.intensity = 40 * (1 - k)));
        flash.removeFromParent();
        flash.dispose();
        await d.wait(1.8);
      } else if (ev.type === 'upgrade' || ev.type === 'gear') {
        d.sfx('servo_long');
        await d.tween(1.6, (k) => (ship.fold.solar = 1 - Math.sin(k * Math.PI) * 0.7));
        d.sfx('beep_ok');
        await d.wait(1.6);
      } else {
        d.sfx(ev.type === 'constellation' ? 'hum_on' : 'beep_soft', { gain: 0.4 });
        await d.wait(2.8);
      }
    }
    if (dest && ev.arrival) {
      d.caption(`${dest.name} 도착`, `여권 스탬프 · ${dest.stamp}`);
      d.sfx('complete');
      await d.wait(2.0);
    }
  } finally {
    ship.fold.gear = 1;
    ship.throttle = 0;
    sv?.dispose();
    if (sp) exitSpace(w, sp);
    else exitSpace(w, null);
    ship.group.position.set(0, 0, 0);
    ship.group.rotation.set(0, 0, 0);
    w.show(30);
  }
}

/** 착륙: 원경 → 하강(착륙장치 전개·역추진) → 접지 먼지 고리 → 저각 클로즈업 */
async function landing(d: Director, sv: SpaceView, h: number) {
  const w = d.world;
  const ship = w.ship;
  if (!ship) return;
  const H0 = 16;
  ship.group.position.y = H0;
  ship.fold.gear = 0;
  // 1) 원경: 지형·행성·하늘 전체 (스케일 감)
  d.cam(V(0, H0 * 0.4, 0), 46, 35, 8, 0.01, 40);
  await d.wait(0.4);
  d.cam(V(0, H0 * 0.6, 0), 30, 20, 6, 3.0, 40);
  const eng = d.loop('engine');
  await d.tween(3.2, (k) => {
    ship.group.position.y = H0 - k * (H0 - 7);
    ship.throttle = 0.4;
    eng.set({ gain: 0.12 });
  }, (x) => x);
  // 2) 착륙장치 전개
  d.sfx('hydraulic');
  void d.tween(1.2, (k) => (ship.fold.gear = k));
  d.cam(V(0, 2.4, 0), h * 2.8, -30, 4, 2.2, null);
  // 3) 감속 하강 + 접지 직전 먼지
  await d.tween(4.2, (k) => {
    ship.group.position.y = 7 * (1 - THREE.MathUtils.smootherstep(k, 0, 1));
    ship.throttle = 0.35 * (1 - k * 0.5);
    eng.set({ gain: 0.15 * (1 - k * 0.5) });
    if (k > 0.55 && Math.random() < 0.7) {
      const a = Math.random() * Math.PI * 2;
      w.fx.smoke.spawn(V(Math.cos(a) * 1.2, 0.08, Math.sin(a) * 1.2), V(Math.cos(a) * (3 + k * 4), 0.3, Math.sin(a) * (3 + k * 4)), 1.6, 0.6 + k, { grow: 2.4 });
    }
  });
  ship.group.position.y = 0;
  eng.stop(0.6);
  ship.throttle = 0;
  d.sfx('thunk');
  d.hap('heavy_lock');
  d.shake(0.45);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    w.fx.smoke.spawn(V(Math.cos(a) * 1.4, 0.06, Math.sin(a) * 1.4), V(Math.cos(a) * 2.2, 0.15, Math.sin(a) * 2.2), 2.4, 0.9, { grow: 2.8 });
  }
  // 4) 저각에서 올려다보기 → 고요
  d.cam(V(0, h * 0.4, 0), h * 2.0, 60, 2, 2.6, null);
  await d.wait(2.4);
  void sv;
}

/** 기지 건설: 모듈이 하나씩 운반돼 내려앉고 연결된 뒤 조명이 켜진다 */
async function construct(d: Director, sv: SpaceView, scene: string, h: number) {
  const w = d.world;
  d.caption(scene === 'newworld' ? '기념지 짓기' : '기지 건설', '모듈을 하나씩 내려 연결해요');
  const mods = sv.modules;
  const flag = sv.flag;
  // 기지 중심: 큰 모듈 카메라는 이 중심에서 바깥쪽에 서서 모듈을 바라본다 (다른 모듈 안으로 들어가지 않게)
  const baseC = new THREE.Vector3();
  {
    const bb = new THREE.Box3();
    for (const m of mods) if (!/pad/.test(m.name)) bb.expandByObject(m);
    if (!bb.isEmpty()) bb.getCenter(baseC);
  }
  if (flag) flag.visible = false;
  // 원경 설정 샷
  d.cam(V(4, 1.5, -1), 22, 40, 16, 2.0, null);
  await d.wait(1.0);
  for (let i = 0; i < mods.length; i++) {
    const m = mods[i];
    const bb = new THREE.Box3().setFromObject(m);
    if (bb.isEmpty()) {
      m.visible = true;
      continue;
    }
    const c = bb.getCenter(new THREE.Vector3());
    const sz = bb.getSize(new THREE.Vector3());
    const big = Math.max(sz.x, sz.z) > 1.4;
    const home = m.position.clone();
    m.visible = true;
    const isTunnel = /tunnel/.test(m.name);
    // 큰 모듈만 카메라가 따라간다 (작은 등·패널은 원경에서 연속으로)
    if (big) {
      const out = new THREE.Vector2(c.x - baseC.x, c.z - baseC.z);
      const oAz = out.lengthSq() > 0.5 ? THREE.MathUtils.radToDeg(Math.atan2(out.x, out.y)) : 30 + i * 9;
      const tgt = c.clone().setY(Math.max(1, sz.y * 0.5));
      const dist = Math.max(9, sz.length() * 2.4);
      // 이미 세운 모듈·우주선이 카메라를 품거나 시선을 가리지 않는 방위를 고른다 (모듈 속 카메라 방지)
      const blockers = mods.slice(0, i).filter((o) => o.visible && !/pad|path/.test(o.name)).map((o) => new THREE.Box3().setFromObject(o).expandByScalar(0.4));
      if (w.ship) blockers.push(new THREE.Box3().setFromObject(w.ship.group).expandByScalar(0.3));
      const ray = new THREE.Ray();
      const hit = new THREE.Vector3();
      const pick = [0, 18, -18, 40, -40, 65, -65, 100, -100, 150].map((o) => oAz + (i % 2 ? o : -o)).find((az) => {
        const a = THREE.MathUtils.degToRad(az);
        const e = THREE.MathUtils.degToRad(24);
        const cp = tgt.clone().add(V(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)).multiplyScalar(dist));
        ray.set(cp, tgt.clone().sub(cp).normalize());
        const len = cp.distanceTo(tgt) - Math.max(sz.x, sz.z) * 0.5;
        return blockers.every((b) => !b.containsPoint(cp) && !(ray.intersectBox(b, hit) && hit.distanceTo(cp) < len));
      });
      d.cam(tgt, dist, pick ?? oAz, 24, 1.0, null);
    }
    if (isTunnel) {
      // 통로: 두 모듈 사이로 늘어나며 연결
      const s0 = m.scale.clone();
      await d.tween(1.0, (k) => m.scale.set(s0.x * Math.max(0.02, k), s0.y, s0.z * Math.max(0.02, k)));
      d.sfx('clamp');
      d.hap('snap');
      continue;
    }
    const drop = big ? 7 : 3;
    d.sfx('servo', { gain: big ? 0.6 : 0.3 });
    await d.tween(big ? 1.3 : 0.45, (k) => {
      m.position.copy(home).setY(home.y + drop * (1 - k) * (1 - k));
      m.rotation.y = (1 - k) * 0.15;
    }, (x) => x);
    m.position.copy(home);
    m.rotation.y = 0;
    if (big) {
      d.sfx('thunk', { gain: 0.8 });
      d.shake(0.2);
      w.fx.smoke.billow(c.clone().setY(0.05), Math.max(sz.x, sz.z) * 0.5, 8, 0.3, 0.06);
      await d.wait(0.25);
    } else d.sfx('clunk_light', { gain: 0.4 });
  }
  if (flag) {
    d.caption('깃발', '두 사람의 이니셜');
    flag.visible = true;
    const fp = flag.position.clone();
    d.cam(fp.clone().setY(1.2), 4.0, 25, 10, 1.4, null);
    await d.wait(0.6);
    d.sfx('servo');
    await d.tween(1.0, (k) => (flag.position.y = fp.y + 1.2 * (1 - k * k)), (x) => x);
    flag.position.copy(fp);
    d.sfx('thunk');
    w.fx.smoke.billow(fp.clone().setY(0.04), 0.35, 6, 0.18, 0.04);
    await d.wait(1.2);
  }
  // 조명 점등 → 따뜻한 창
  d.caption('불이 켜져요', undefined);
  d.cam(V(4, 1.6, -1), 18, 28, 12, 1.6, null);
  d.sfx('power_up', { gain: 0.5 });
  await d.tween(2.2, (k) => sv.setLights(k));
  d.sfx('hum_on', { gain: 0.4 });
  d.hap('success');
  d.cam(V(3, h * 0.3, -1), 26, 50, 18, 3.0, null);
  await d.wait(2.6);
}

/** 궤도·항해 장소: 장면마다 다른 카메라 */
async function flyby(d: Director, sv: SpaceView, scene: string, type: string, h: number) {
  const w = d.world;
  const ship = w.ship;
  if (!ship) return;
  const C = V(0, h * 0.5, 0);
  const shots: Record<string, [number, number, number, number][]> = {
    // [거리배수, az, el, 시간]
    jupiter: [[6, 160, 40, 0.01], [3.2, 200, 25, 4.0], [2.4, 250, 8, 3.0]],
    saturn_rings: [[5, 90, 2, 0.01], [2.6, 140, 1, 4.5], [3.2, 210, 12, 3.0]],
    uranus: [[4, -60, 10, 0.01], [2.4, 10, 5, 4.0]],
    neptune: [[4, 120, 14, 0.01], [2.6, 60, 6, 4.0]],
    heliopause: [[1.6, 10, 4, 0.01], [6, 32, 10, 6.0]],
    belt: [[2.2, 150, 6, 0.01], [3.0, 60, 10, 3.0], [2.4, -40, 4, 3.0]],
    earth_view: [[1.8, 25, 26, 0.01], [2.8, -15, 34, 4.0]],
    // 위성(-16, 4, -30) 반대편(az ≈ 28)에서 우주선 어깨 너머로
    satellite: [[2.8, 44, 8, 0.01], [2.4, 22, 5, 4.0]],
    moon_orbit: [[3.2, 30, 30, 0.01], [2.4, -20, 12, 4.0]],
    rover: [[2.2, 150, 10, 0.01], [2.6, 110, 18, 3.0]],
  };
  const list = shots[scene] ?? [[2.4, 20, 10, 0.01], [2.6, 60, 12, 3.0]];
  // 피사체 쪽으로 조준점을 옮기는 장면 (지구를 내려다보기)
  const aim = scene === 'earth_view' ? C.clone().add(V(0, -h * 0.6, -h * 1.2)) : scene === 'satellite' ? C.clone().add(V(-h * 0.5, h * 0.1, -h * 0.95)) : C;
  let n = 0;
  for (const [dm, az, el, t] of list) {
    d.cam(aim, h * dm, az, el, t, null);
    if (scene === 'heliopause' && n++ === 1 && sv.helioMat) {
      // 경계 통과: 껍질이 한 번 밝게 번쩍였다가 가라앉는다
      const u = sv.helioMat.uniforms.uFlash;
      d.sfx('whoosh', { gain: 0.5 });
      void d.tween(2.4, (k) => (u.value = Math.sin(Math.min(1, k * 2.2) * Math.PI) * (1 - k * 0.4)));
    }
    if (scene === 'belt') {
      const dir = Math.random() < 0.5 ? -1 : 1;
      d.sfx('puff');
      w.fx.puffs.jet(V(dir * 0.9, h * 0.75, 0), V(dir, 0, 0), 10, 2, 0.05);
    }
    if (type === 'gear') {
      d.sfx('servo_long');
      void d.tween(1.6, (k) => (ship.fold.solar = 1 - Math.sin(k * Math.PI) * 0.7));
    }
    await d.wait(Math.max(0.3, t));
  }
  void sv;
}
