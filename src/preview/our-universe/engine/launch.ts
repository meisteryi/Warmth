/**
 * 첫 발사 시네마틱(13장면) + 탐험 이벤트 장면
 *
 * 발사 13장면
 *  1 발사 시퀀스 시작 — 격납고 경고등, 조명 전환
 *  2 격납고 문 개방
 *  3 통로를 지나 발사대로 이동
 *  4 발사대 정렬 — 서비스 타워 암 연결
 *  5 조종석 — 나란히 앉은 두 좌석, 이니셜 점등
 *  6 카운트다운 10 → 1
 *  7 점화 — 3기 엔진, 화염·연기
 *  8 리프트오프 — 타워 암 분리, 천천히 상승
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
  try {
    // 1
    d.caption('발사 시퀀스 시작', `${names[0]} · ${names[1]}의 첫 여행`);
    d.sfx('power_up');
    d.cam(V(0, h * 0.5, 0), h * 1.9, 25, 8, 1.6);
    await d.wait(2.0);
    // 2
    d.caption('격납고 개방', undefined);
    if (hg.doorK < 1) {
      d.sfx('servo_long');
      await d.tween(2.6, (k) => (hg.doorK = Math.max(hg.doorK, k)), smooth);
    }
    // 3 통로 이동 (three -Z 방향, 발사대 z=-30)
    d.caption('발사대로 이동', '통로 조명이 하나씩 켜집니다');
    const roll = d.loop('hydraulic_hold');
    d.cam(V(0, h * 0.4, -14), 11, 100, 8, 2.0);
    await d.tween(6.0, (k) => {
      ship.group.position.z = -30 * k;
      roll.set({ gain: 0.06 * Math.sin(k * Math.PI) + 0.01 });
      w.frameOn(V(0, h * 0.45, ship.group.position.z), 11 - k * 2, 100 - k * 30, 8, 0.05);
    }, smooth);
    roll.stop();
    d.sfx('thunk');
    // 4 타워 암 연결
    d.caption('발사대 정렬', '서비스 타워 연결');
    const arm = hg.towerArm;
    const qa = new THREE.Quaternion();
    if (arm) {
      d.sfx('servo');
      await d.tween(1.4, (k) => arm.node.quaternion.copy(arm.rest).multiply(qa.setFromAxisAngle(V(0, 1, 0), arm.open * (1 - k))));
      d.sfx('clamp');
    }
    // 5 조종석
    const cp = ship.meta.cockpit.clone().add(ship.group.position);
    d.caption('조종석', '나란히 앉은 두 사람');
    ship.initialsK = 1;
    ship.screenBoot = 1;
    ship.redrawDecals();
    w.stage.controls.minDistance = 0.3;
    d.cam(cp.clone().add(V(0, 0.15, 0)), 1.1, 180, 12, 1.6, 50);
    await d.wait(2.4);
    // 6 카운트다운
    d.cam(V(0, h * 0.5, ship.group.position.z), h * 2.4, 40, 6, 1.6, 36);
    w.stage.controls.minDistance = 2.2;
    for (let i = 10; i >= 1; i--) {
      d.caption(String(i), i === 10 ? 'T-minus' : i <= 3 ? '점화 준비' : undefined);
      d.sfx('beep_soft', { pitch: i <= 3 ? 1.3 : 1 });
      if (i === 3) {
        ship.spin.on = true;
        d.sfx('ignite', { gain: 0.5 });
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
    // 8 리프트오프
    d.caption('리프트오프', undefined);
    if (arm) void d.tween(1.2, (k) => arm.node.quaternion.copy(arm.rest).multiply(qa.setFromAxisAngle(V(0, 1, 0), arm.open * k)));
    warn = false;
    void d.slowmo(0.45, 1.6);
    // 9 타워 통과 — 로우앵글
    d.cam(V(0, 6, ship.group.position.z), 9, 200, -4, 0.8, 44);
    await d.tween(5.0, (k) => {
      ship.group.position.y = 70 * k * k;
      w.frameOn(V(0, ship.group.position.y + h * 0.5, ship.group.position.z), 10 + k * 8, 200 + k * 20, 2 - k * 10, 0.05, 44);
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
    d.cam(V(0, h * 0.5, 0), h * 2.6, 60, -6, 0.01, 44);
    clouds.setViewport(w.stage.renderer.domElement.clientHeight);
    await d.tween(3.6, (k) => {
      for (let i = 0; i < 4; i++) {
        const p = V((Math.random() - 0.5) * 16, 30 + Math.random() * 10, (Math.random() - 0.5) * 16);
        clouds.spawn(p, V(0, -26 - k * 10, 0), 1.6, 3 + Math.random() * 4, { grow: 1 });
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
    d.cam(V(0, h * 0.45, 0), h * 2.2, -30, 14, 3.0, 40);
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
      if (ev.body !== 'heliopause') sp.setPlanet(ev.body, ev.arrival ? V(0, -60, -120) : V(90, -30, -420));
      ship.fold.gear = 0;
      const az = { observe: 30, photo: -50, constellation: 180, upgrade: 90, gear: -120, log: 160, milestone: 20 }[ev.type] ?? 0;
      d.cam(V(0, h * 0.5, 0), h * 2.4, az - 40, ev.type === 'constellation' ? 30 : 8, 0.01);
      d.cam(V(0, h * 0.5, 0), h * 2.4, az, ev.type === 'constellation' ? 30 : 8, 3.0);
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
    if (big) d.cam(c.clone().setY(Math.max(1, sz.y * 0.5)), Math.max(7, sz.length() * 2.2), 30 + i * 9, 14, 1.0, null);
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
    heliopause: [[1.6, 180, 4, 0.01], [6, 200, 10, 6.0]],
    belt: [[2.2, 150, 6, 0.01], [3.0, 60, 10, 3.0], [2.4, -40, 4, 3.0]],
    earth_view: [[1.4, 180, 12, 0.01], [2.6, 200, 20, 4.0]],
    satellite: [[2.6, -40, 8, 0.01], [2.2, 20, 6, 4.0]],
    moon_orbit: [[3.2, 30, 30, 0.01], [2.4, -20, 12, 4.0]],
    rover: [[2.2, 150, 10, 0.01], [2.6, 110, 18, 3.0]],
  };
  const list = shots[scene] ?? [[2.4, 20, 10, 0.01], [2.6, 60, 12, 3.0]];
  for (const [dm, az, el, t] of list) {
    d.cam(C, h * dm, az, el, t, null);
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
