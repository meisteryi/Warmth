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
import { makeAsteroids, makeBase, makeFlag, SpaceEnv } from './space';
import { Puffs } from './effects';
import { createHangarEnv } from './materials';
import type { JourneyEvent } from '@/features/our-universe/journey';
import { DESTINATIONS } from '@/features/our-universe/journey';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const smooth = (x: number) => x * x * (3 - 2 * x);

/** 우주 모드 진입: 격납고 숨김, 우주 환경 */
export function enterSpace(w: World): SpaceEnv {
  const sp = new SpaceEnv();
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

/**
 * 탐험 이벤트 장면 — 이벤트 종류마다 다른 연출 (같은 장면 반복 없음)
 * 도착 마일스톤: 행성 접근 + 특별 장면 / 사이 이벤트: 관측·사진·별자리·장비 등 짧은 장면
 */
export async function journeyScene(d: Director, ev: JourneyEvent, opts: { initials: [string, string]; shipName: string; planetName?: string | null }) {
  const w = d.world;
  const ship = w.ship;
  if (!ship) return;
  const h = ship.meta.height;
  w.show(30);
  const sp = enterSpace(w);
  sp.setAltitude(1);
  w.stage.camera.far = 2400;
  w.stage.camera.updateProjectionMatrix();
  w.stage.controls.maxDistance = 40;
  ship.fold.gear = 0;
  const bob = w.stage.onFrame((_dt, t) => {
    ship.group.position.y = Math.sin(t * 0.6) * 0.06;
    ship.group.rotation.z = Math.sin(t * 0.4) * 0.02;
  });
  const props: { dispose: () => void }[] = [];
  try {
    const body = ev.body;
    const scene = ev.scene ?? ev.type;
    d.caption(ev.title, ev.desc);
    const dest = DESTINATIONS.find((x) => x.body === body);
    // 행성은 목적지에 가까울수록 크게
    if (body !== 'heliopause') sp.setPlanet(body, ev.arrival ? V(0, -40, -60) : V(60, -20, -260));
    if (scene === 'record_clouds' || scene === 'record_atmo') {
      // 시네마틱을 반복하지 않는다 — 고요한 궤도에서 기록 화면만
      d.cam(V(0, h * 0.5, 0), h * 2.2, 160, 10, 1.6);
      ship.screenBoot = 1;
      ship.redrawDecals('screen');
      d.sfx('beep_soft');
      await d.wait(3.2);
    } else if (scene === 'moon_landing' || scene === 'moon_base' || scene === 'mars_base') {
      // 지표에 착륙: 큰 행성 표면을 바닥처럼 + 착륙장치 전개
      sp.setPlanet(body, V(0, -(body === 'moon' ? 18 : 28) - 0.02, 0));
      ship.group.position.y = 8;
      bob();
      d.cam(V(0, 3, 0), h * 2.6, 40, 8, 1.2);
      d.sfx('hydraulic');
      ship.fold.gear = 0;
      await d.tween(1.2, (k) => (ship.fold.gear = k));
      const eng = d.loop('engine');
      await d.tween(5.0, (k) => {
        ship.group.position.y = 8 * (1 - smooth(k));
        ship.throttle = 0.35 * (1 - k * 0.6);
        eng.set({ gain: 0.15 * (1 - k) });
        if (k > 0.7) w.fx.smoke.billow(V(0, 0.05, 0), 1.5, 1, 0.5, 0.05);
      });
      eng.stop();
      ship.throttle = 0;
      d.sfx('thunk');
      d.shake(0.4);
      if (scene === 'mars_base') {
        const base = makeBase();
        base.position.set(4, 0, 1.5);
        w.stage.scene.add(base);
        props.push({ dispose: () => (base.removeFromParent(), base.userData.dispose()) });
        d.cam(V(2, 1, 0.5), 7, 60, 14, 2.0);
        base.scale.setScalar(0.01);
        await d.tween(2.4, (k) => base.scale.setScalar(Math.max(0.01, k)), (x) => 1 - Math.pow(1 - x, 3));
      } else {
        const flag = makeFlag(opts.initials, opts.shipName);
        flag.position.set(1.8, 0, 1.6);
        w.stage.scene.add(flag);
        const off = w.stage.onFrame((_dt, t) => flag.userData.wave(t, scene === 'moon_base' ? 1 : 0.3));
        props.push({ dispose: () => (off(), flag.removeFromParent(), flag.userData.dispose()) });
        d.cam(V(1.8, 1.0, 1.6), 3.2, 30, 10, 2.0);
        flag.position.y = 1.2;
        d.sfx('servo');
        await d.tween(1.4, (k) => (flag.position.y = 1.2 * (1 - k)), (x) => x * x);
        d.sfx('thunk');
        w.fx.smoke.billow(flag.position, 0.4, 6, 0.2, 0.05);
      }
      d.hap('success');
      await d.wait(2.6);
    } else if (scene === 'belt') {
      const rocks = makeAsteroids(w.stage.tier === 'low' ? 90 : 220, 24);
      w.stage.scene.add(rocks);
      const off = w.stage.onFrame((_dt, t) => rocks.userData.update(t, 6));
      props.push({ dispose: () => (off(), rocks.removeFromParent(), rocks.userData.dispose()) });
      d.cam(V(0, h * 0.5, 0), h * 2.4, 150, 6, 1.4);
      for (let i = 0; i < 4; i++) {
        const dir = i % 2 ? -1 : 1;
        d.sfx('puff');
        w.fx.puffs.jet(V(dir * 0.9, h * 0.75, 0), V(dir, 0, 0), 10, 2, 0.05);
        await d.tween(1.0, (k) => (ship.group.rotation.y = dir * 0.15 * Math.sin(k * Math.PI)));
      }
      await d.wait(1.2);
    } else if (body === 'saturn' && ev.arrival) {
      // 고리 사이를 비행
      sp.setPlanet('saturn', V(0, -30, -220));
      d.cam(V(0, h * 0.5, 0), h * 2.8, 120, 4, 1.4);
      await d.tween(6.0, (k) => {
        if (sp.planet) {
          sp.planet.position.z = -220 + k * 260;
          sp.planet.position.y = -30 + k * 26;
        }
        ship.throttle = 0.25;
      });
      ship.throttle = 0;
    } else if (body === 'newworld' && ev.arrival) {
      d.cam(V(0, h * 0.5, 0), h * 3, 30, 12, 2.0);
      await d.tween(4.0, (k) => {
        if (sp.planet) sp.planet.position.set(0, -40 - (1 - k) * 30, -60 - (1 - k) * 200);
      });
      if (opts.planetName) d.caption(opts.planetName, '우리가 이름 붙인 행성');
      d.sfx('complete');
      await d.wait(3.0);
    } else {
      // 관측·사진·별자리·업그레이드·장비·기록: 짧고 서로 다른 카메라 연출
      const az = { observe: 30, photo: -50, constellation: 180, upgrade: 90, gear: -120, log: 160, milestone: 20 }[ev.type] ?? 0;
      d.cam(V(0, h * 0.5, 0), h * 2.4, az, ev.type === 'constellation' ? 30 : 8, 1.8);
      if (ev.type === 'photo') {
        await d.wait(1.0);
        d.sfx('click_fine');
        d.sfx('relay', { delay: 0.05 });
        const flash = new THREE.PointLight('#ffffff', 40, 10);
        flash.position.set(2, h * 0.6, 3);
        w.stage.scene.add(flash);
        await d.tween(0.4, (k) => (flash.intensity = 40 * (1 - k)));
        flash.removeFromParent();
        flash.dispose();
      } else if (ev.type === 'upgrade' || ev.type === 'gear') {
        d.sfx('servo_long');
        await d.tween(1.6, (k) => (ship.fold.solar = 1 - Math.sin(k * Math.PI) * 0.7));
        d.sfx('beep_ok');
      } else if (ev.type === 'constellation') {
        d.sfx('hum_on', { gain: 0.4 });
      } else {
        d.sfx('beep_soft');
      }
      await d.wait(2.8);
    }
    if (dest && ev.arrival) {
      d.caption(`${dest.name} 도착`, `여권 스탬프 · ${dest.stamp}`);
      d.sfx('complete');
      await d.wait(2.0);
    }
  } finally {
    bob();
    for (const p of props) p.dispose();
    ship.fold.gear = 1;
    ship.throttle = 0;
    exitSpace(w, sp);
    w.show(30);
  }
}
