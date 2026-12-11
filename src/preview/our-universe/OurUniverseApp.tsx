'use client';
/**
 * [프리뷰 전용] 우리의 우주 — 가상 커플(지우·하린) 데이터로 동작하는 전체 흐름
 *  시작 → 일기 봉인(부품 제작) → 상대 개봉(언박싱) → 조립 미니게임 → 감상·작동 테스트 → 발사 → 탐험
 * Firebase·운영 API 호출 없음 (네트워크 가드로 차단·계수).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  assembledUpTo,
  canAssemble,
  canGetReady,
  journeyCount,
  nextAssemblable,
  partMemory,
  pendingShows,
  workbenchQueue,
  type PendingShow,
} from '@/features/our-universe/progress';
import { DESIGNS, STAGES, stageDef, TOTAL_STAGES, type DesignId, type PartKey } from '@/features/our-universe/stages';
import { assemblySpec, CONTROLS } from '@/features/our-universe/assemblySpec';
import { ACCENT_COLORS, EMBLEMS, FINISHES, FLAME_COLORS, HULL_COLORS, SEAT_COLORS, sanitizeCustom } from '@/features/our-universe/customization';
import { journeyEvent, routePosition } from '@/features/our-universe/journey';
import { Passport, RouteMap } from './passport';
import { installPreviewNetworkGuard, getBlockedCallCount, subscribeBlockedCalls } from '@/preview/daily-discovery/networkGuard';
import { detectTier, webglAvailable, type PerfStats, type QualityTier } from './engine/core';
import { World, type ViewMode } from './engine/world';
import { Director } from './engine/assembly';
import { journeyScene, launchCinematic } from './engine/launch';
import { cachedCount } from './engine/assets';
import { LOCATIONS, locationFor, revisitList, type LocationId } from './engine/spaceview';
import {
  actAssemble, actCustom, actDesign, actJourney, actLaunchViewed, actOpen, actReady, actResave, actSimulate, actStart,
  actViewed, actWriteSeal, freshData, HARIN, JIWOO, load, NAMES, partnerOf, save, type PreviewData,
} from './previewStore';
import { Btn, Chip, Label, Panel, Sheet, Swatches, T, Toggle } from './ui';

/** 받침에 따라 '이/가' */
function withIGa(name: string) {
  const c = name.charCodeAt(name.length - 1) - 0xac00;
  if (c < 0 || c > 11171) return `${name}이(가)`;
  return c % 28 === 0 ? `${name}가` : `${name}이`;
}

/** 받침에 따라 '으로/로' (ㄹ 받침은 '로') */
function withRo(name: string) {
  const c = name.charCodeAt(name.length - 1) - 0xac00;
  if (c < 0 || c > 11171) return `${name}(으)로`;
  const j = c % 28;
  return j === 0 || j === 8 ? `${name}로` : `${name}으로`;
}

type Flow =
  | { kind: 'craft'; n: number }
  | { kind: 'unbox'; n: number; thenAssemble: boolean }
  | { kind: 'assemble'; n: number; commit: boolean }
  | { kind: 'replay'; n: number }
  | { kind: 'launch' }
  | { kind: 'journey'; index: number };

type SheetId = null | 'custom' | 'settings' | 'test' | 'memory' | 'controls' | 'journey' | 'spec' | 'start' | 'places';

const MODES: { id: ViewMode; label: string }[] = [
  { id: 'exterior', label: '외관' },
  { id: 'xray', label: '투시' },
  { id: 'exploded', label: '분해도' },
  { id: 'inspect', label: '부품 검사' },
  { id: 'engine', label: '엔진 테스트' },
  { id: 'cockpit', label: '조종석' },
  { id: 'flight', label: '비행 장치' },
];

export default function OurUniverseApp() {
  const [data, setData] = useState<PreviewData>(() => load());
  const dataRef = useRef(data);
  dataRef.current = data;
  useEffect(() => save(data), [data]);
  const me = data.me;
  const st = data.state;
  const upTo = assembledUpTo(st);
  const started = st.startedAt !== null;

  const hostRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<World | null>(null);
  const dirRef = useRef<Director | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [flow, setFlow] = useState<Flow | null>(null);
  const flowRef = useRef<Flow | null>(null);
  flowRef.current = flow;
  const [step, setStep] = useState<{ i: number; total: number; label: string } | null>(null);
  const [caption, setCaption] = useState<{ title: string; sub?: string | null } | null>(null);
  const [phase, setPhase] = useState<string>('');
  const [mode, setMode] = useState<ViewMode>('exterior');
  const [sheet, setSheet] = useState<SheetId>(null);
  const [memIdx, setMemIdx] = useState<number | null>(null);
  const [stats, setStats] = useState<PerfStats | null>(null);
  const [blocked, setBlocked] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [shipLoading, setShipLoading] = useState(false);
  const [lost, setLost] = useState(false);
  const [tierKey, setTierKey] = useState(0);
  const [practice, setPractice] = useState<number | null>(null);
  /** 화면만 보기 (UI 숨김 전체화면) */
  const [hideUi, setHideUi] = useState(false);
  /** 재방문 중인 장소 (진행도 변경 없음) */
  const [visiting, setVisiting] = useState<LocationId | null>(null);
  const [autoOrbit, setAutoOrbit] = useState(true);
  const busy = useRef(false);

  const tier: QualityTier = data.settings.quality === 'auto' ? detectTier() : data.settings.quality;

  const say = useCallback((t: string) => {
    setToast(t);
    window.setTimeout(() => setToast((x) => (x === t ? null : x)), 2600);
  }, []);

  // ───────── 네트워크 가드 (Firebase·운영 API 차단) ─────────
  useEffect(() => {
    installPreviewNetworkGuard();
    setBlocked(getBlockedCallCount());
    return subscribeBlockedCalls((n) => setBlocked(n));
  }, []);

  // ───────── 3D 세계 생성/정리 ─────────
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!webglAvailable()) {
      setFatal('이 기기에서는 3D(WebGL)를 사용할 수 없어요. 진행 상황은 아래 목록으로 확인할 수 있어요.');
      return;
    }
    let w: World;
    try {
      w = new World(host, dataRef.current.state.design, tier);
    } catch {
      setFatal('3D 화면을 시작하지 못했어요.');
      return;
    }
    worldRef.current = w;
    w.reduced = dataRef.current.settings.reducedMotion;
    w.sound.enabled = dataRef.current.settings.sound;
    w.haptic.enabled = dataRef.current.settings.haptic;
    const dir = new Director(w, {
      onStep: (i, total, label) => setStep({ i, total, label }),
      caption: (title, sub) => setCaption(title ? { title, sub } : null),
      onPhase: (p) => setPhase(p),
    });
    dirRef.current = dir;
    w.stage.onContextLost = () => setLost(true);
    const prevRestored = w.stage.onContextRestored;
    w.stage.onContextRestored = () => {
      prevRestored?.();
      setLost(false);
    };
    const offHaptic = (() => {
      const fn = (_id: string, s: number) => {
        const el = flashRef.current;
        if (!el || !dataRef.current.settings.hapticVisual) return;
        el.style.transition = 'none';
        el.style.opacity = String(0.25 + s * 0.6);
        requestAnimationFrame(() => {
          el.style.transition = 'opacity .35s ease-out';
          el.style.opacity = '0';
        });
      };
      w.haptic.listeners.add(fn);
      return () => w.haptic.listeners.delete(fn);
    })();
    let alive = true;
    const t0 = performance.now();
    w.init(dataRef.current.state.custom)
      .then(() => {
        if (!alive) return;
        w.timing['첫 화면 전체'] = Math.round(performance.now() - t0);
        w.show(assembledUpTo(dataRef.current.state));
        // 발사 전 = 격납고, 발사 후 = 저장된 진행도의 장소 (새로고침·재진입 복원)
        void w.goHome(factsOf(dataRef.current), 0.01);
        setLoaded(true);
      })
      .catch((e) => {
        console.error(e);
        if (alive) setFatal('우주선 모델을 불러오지 못했어요. 새로고침해 주세요.');
      });
    // 탭(드래그 아님)으로 부품 선택 → 부품 추억 카드
    let down: { x: number; y: number; t: number } | null = null;
    const pd = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY, t: performance.now() });
    const pu = (e: PointerEvent) => {
      if (!down || flowRef.current) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved > 8 || performance.now() - down.t > 350) return;
      const r = w.stage.canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, w.stage.camera);
      const key = w.ship?.pick(rc);
      if (key) {
        const s = STAGES.find((x) => x.partKey === key);
        if (s) {
          setMemIdx(s.n);
          setSheet('memory');
          w.ship?.setGhost(key);
          w.stage.wake(400);
        }
      }
    };
    w.stage.canvas.addEventListener('pointerdown', pd);
    w.stage.canvas.addEventListener('pointerup', pu);
    return () => {
      alive = false;
      offHaptic();
      w.stage.canvas.removeEventListener('pointerdown', pd);
      w.stage.canvas.removeEventListener('pointerup', pu);
      dir.dispose();
      w.dispose();
      worldRef.current = null;
      dirRef.current = null;
      setLoaded(false);
    };
    // tierKey 변경(저사양 모드 전환) 시 세계를 다시 만든다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tierKey]);

  // 설정 반영
  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    w.sound.enabled = data.settings.sound;
    w.haptic.enabled = data.settings.haptic;
    w.reduced = data.settings.reducedMotion;
    dirRef.current?.setAuto(data.settings.autoAssemble);
    w.stage.timeScale = data.settings.slowmo ? 0.4 : 1;
    w.sound.rate = data.settings.slowmo ? 0.8 : 1;
  }, [data.settings]);

  // 디자인 변경 → 모델 교체
  useEffect(() => {
    const w = worldRef.current;
    if (!w || !loaded || w.design === st.design) return;
    setShipLoading(true);
    const tryLoad = (left: number): Promise<void> =>
      w.loadShip(st.design, st.custom, assembledUpTo(dataRef.current.state)).catch((e) => {
        if (left <= 0) throw e;
        return new Promise<void>((r) => setTimeout(r, 1500)).then(() => tryLoad(left - 1));
      });
    void tryLoad(1)
      .then(() => w.overview(0.8), () => say('우주선 모델을 받지 못했어요. 연결을 확인한 뒤 디자인을 다시 골라 주세요'))
      .finally(() => setShipLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.design, loaded]);

  // 커스터마이징 → 실시간 반영
  useEffect(() => {
    const w = worldRef.current;
    if (!w?.ship || !loaded) return;
    w.ship.applyCustom(st.custom);
    w.stage.wake(300);
  }, [st.custom, loaded]);

  // 정적 진행도 표시 (연출 중이 아닐 때)
  const jCount0 = journeyCount(st);
  const launched0 = st.launch.launchedAt !== null;
  useEffect(() => {
    const w = worldRef.current;
    if (!w || !loaded || flow) return;
    w.show(upTo);
    // 새 일기(개봉)로 진행도가 바뀌면 장소도 그에 맞게 — 시간 경과로는 절대 바뀌지 않는다
    if (launched0) void w.goHome(factsOf(dataRef.current), 1.0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upTo, loaded, flow, jCount0, launched0, st.custom.shipName, st.custom.initials[0], st.custom.initials[1], st.planetName]);

  // UI 가 가리지 않는 '보이는 영역' → 카메라 투영 중심·프레이밍 기준
  useEffect(() => {
    const w = worldRef.current;
    const host = hostRef.current;
    if (!w || !host) return;
    const H = host.clientHeight;
    let top = 0;
    let bot = 0;
    if (!hideUi || flow) {
      document.querySelectorAll('[data-ui="top"]').forEach((e) => {
        const r = e.getBoundingClientRect();
        if (r.height > 0) top = Math.max(top, r.bottom);
      });
      document.querySelectorAll('[data-ui="bottom"]').forEach((e) => {
        const r = e.getBoundingClientRect();
        if (r.height > 0) bot = Math.max(bot, H - r.top);
      });
    }
    w.stage.setSafeInsets(Math.min(top, H * 0.32), Math.min(bot, H * 0.4));
  });

  // 성능 표시
  useEffect(() => {
    if (!data.settings.showStats && sheet !== 'test') return;
    const id = window.setInterval(() => worldRef.current && setStats(worldRef.current.stage.stats()), 800);
    return () => window.clearInterval(id);
  }, [data.settings.showStats, sheet]);

  // ───────── 감상 모드 ─────────
  const applyMode = useCallback((m: ViewMode) => {
    const w = worldRef.current;
    const ship = w?.ship;
    if (!w || !ship) return;
    setMode(m);
    ship.setXray(m === 'xray');
    ship.setExplode(m === 'exploded' ? 1 : 0);
    if (m !== 'inspect') ship.setGhost(null);
    w.stage.controls.minDistance = m === 'cockpit' ? 0.05 : 2.2;
    const h = ship.meta.height;
    if (m === 'cockpit') {
      const cp = ship.meta.cockpit.clone();
      const vis = ship.meta.visor.clone();
      // 좌석 뒤·위에서 계기판과 앞 유리를 함께 보는 시점 (돔 안쪽)
      // 디자인마다 조종실 천장 높이가 달라 시점 높이를 맞춘다 (C 는 낮은 각면 지붕)
      const [up, back] = ({ A: [0.6, -0.55], B: [0.78, -0.62], C: [0.42, -0.45] } as const)[ship.design];
      const eye = cp.clone().add(new THREE.Vector3(0, up, back));
      const look = new THREE.Vector3(0, cp.y - 0.25, vis.z * 0.55);
      w.stage.flyTo(eye, look, 1.4, 70);
      ship.screenBoot = ship.isInstalled('dashboard') ? 1 : 0;
      ship.redrawDecals('screen');
    } else if (m === 'engine') {
      w.frameOn(new THREE.Vector3(0, 0.7, 0), 4.2, 150, 4, 1.2);
    } else if (m === 'exploded') {
      w.frameOn(new THREE.Vector3(0, h * 0.55, 0), h * 2.4, 16, 12, 1.2);
    } else if (w.space) {
      void w.goHome(factsOf(dataRef.current), 1.0);
    } else {
      w.overview(1.0);
    }
    w.stage.wake(1500);
  }, []);

  const visitPlace = useCallback((id: LocationId | null) => {
    const w = worldRef.current;
    if (!w) return;
    setVisiting(id);
    w.visiting = id;
    void w.goHome(factsOf(dataRef.current), 1.0);
  }, []);

  // ───────── 흐름 실행 ─────────
  const unlockAudio = () => worldRef.current?.sound.unlock();

  const runFlow = useCallback(async (f: Flow) => {
    const w = worldRef.current;
    const dir = dirRef.current;
    if (!w || !dir || busy.current) return;
    busy.current = true;
    w.sound.unlock();
    // 연출은 격납고(또는 장면 고유 환경)에서 — 지속 환경은 끝난 뒤 다시 복원
    w.leaveHome();
    w.visiting = null;
    setVisiting(null);
    applyMode('exterior');
    setSheet(null);
    setFlow(f);
    setStep(null);
    setCaption(null);
    const auto = dataRef.current.settings.autoAssemble;
    try {
      if (f.kind === 'craft') {
        const r = await dir.runCraft(f.n, { auto });
        if (r === 'done') setData((d) => actViewed(d, d.me, f.n, 'crafted'));
      } else if (f.kind === 'unbox') {
        const r = await dir.runUnbox(f.n, { auto });
        if (r === 'done') {
          setData((d) => actViewed(d, d.me, f.n, 'unboxed'));
          if (f.thenAssemble) {
            setFlow({ kind: 'assemble', n: f.n, commit: true });
            const r2 = await dir.runStage(f.n, { auto });
            if (r2 === 'done') setData((d) => actAssemble(d, f.n, d.me));
          }
        }
      } else if (f.kind === 'assemble') {
        const r = await dir.runStage(f.n, { auto });
        if (r === 'done' && f.commit) setData((d) => actAssemble(d, f.n, d.me));
      } else if (f.kind === 'replay') {
        const r = await dir.runStage(f.n, { auto: true });
        if (r === 'done') setData((d) => actViewed(d, d.me, f.n, 'assembled'));
      } else if (f.kind === 'launch') {
        const names: [string, string] = [NAMES[JIWOO], NAMES[HARIN]];
        const r = await dir.runCustom((d) => launchCinematic(d, names), { auto: true });
        if (r === 'done') setData((d) => actLaunchViewed(d, d.me));
      } else if (f.kind === 'journey') {
        const ev = journeyEvent(f.index);
        if (ev) {
          const c = dataRef.current.state.custom;
          const r = await dir.runCustom((d) => journeyScene(d, ev, { initials: c.initials, shipName: c.shipName, planetName: dataRef.current.state.planetName }), { auto: true });
          if (r === 'done') setData((d) => actViewed(d, d.me, f.index, 'journey'));
        }
      }
    } catch (e) {
      console.error(e);
      // 대부분 느린 네트워크에서 부품 모델을 받지 못한 경우 — 원인에 맞게, 겁주지 않는 말로
      const net = /fetch|network|load|404|Failed/i.test(String((e as Error)?.message ?? e));
      say(net ? '부품 모델을 받는 중 연결이 끊겼어요. 진행은 그대로예요 — 잠시 후 다시 볼 수 있어요' : '이번 연출은 건너뛸게요. 진행은 그대로예요');
    } finally {
      busy.current = false;
      setFlow(null);
      setStep(null);
      setCaption(null);
      setPhase('');
      const w2 = worldRef.current;
      if (w2) {
        w2.clearHandoff();
        const upTo = assembledUpTo(dataRef.current.state);
        w2.show(upTo);
        // 연출 중 모델 받기가 실패했으면 완성 상태가 비어 보이지 않도록 다시 받아 채운다
        void w2.ensureChunksFor(Math.max(1, upTo)).then(() => w2.show(assembledUpTo(dataRef.current.state)), () => undefined);
        void w2.goHome(factsOf(dataRef.current), 1.2);
      }
    }
  }, [applyMode, say]);

  const skip = () => dirRef.current?.skip();
  const cancelFlow = () => dirRef.current?.cancel();

  // 체험 모드: 진행 상태를 바꾸지 않고 아무 단계나 조립해 보기
  const practiceStage = useCallback(async (n: number) => {
    setPractice(n);
    await runFlow({ kind: 'assemble', n, commit: false });
    setPractice(null);
  }, [runFlow]);

  // 자동 테스트용 디버그 핸들 (프리뷰 전용)
  useEffect(() => {
    (window as unknown as { __ou: unknown }).__ou = {
      THREE,
      get world() { return worldRef.current; },
      get director() { return dirRef.current; },
      get data() { return dataRef.current; },
      get flow() { return flowRef.current; },
      loaded,
      setData,
      runFlow,
      practice: practiceStage,
      applyMode,
      simulate: (k: number, a: number) => setData((d) => actSimulate(d, k, a)),
      journeyTo: (k: number) => setData((d) => actJourney(d, k)),
      design: (id: DesignId) => setData((d) => actDesign(d, id)),
      reset: () => setData((d) => ({ ...freshData(), settings: d.settings, me: d.me })),
      settings: (p: Partial<PreviewData['settings']>) => setData((d) => ({ ...d, settings: { ...d.settings, ...p } })),
    };
  }, [loaded, runFlow, practiceStage, applyMode]);

  // ───────── 파생 정보 ─────────
  const queue = workbenchQueue(st);
  const nextN = nextAssemblable(st, me);
  const pend: PendingShow[] = useMemo(() => pendingShows(st, me), [st, me]);
  const jCount = journeyCount(st);
  const launched = st.launch.launchedAt !== null;
  const nextBlock = upTo < TOTAL_STAGES ? canAssemble(st, upTo + 1, me) : 'beyond';
  const credit = st.credits[upTo] ?? null;
  const myUnboxPending = nextN && credit && credit.authorId !== me && !st.viewed[me]?.[nextN]?.unboxed;

  const primary = (() => {
    if (!started) return { label: '우리의 우주 프로젝트 시작하기', act: () => setSheet('start') };
    if (pend[0]?.type === 'launch') return { label: '첫 발사 영상 보기', act: () => runFlow({ kind: 'launch' }) };
    if (nextN) return { label: myUnboxPending ? `${nextN}단계 상자 열고 조립하기` : `${nextN}단계 · ${stageDef(nextN).title} 조립하기`, act: () => runFlow(myUnboxPending ? { kind: 'unbox', n: nextN, thenAssemble: true } : { kind: 'assemble', n: nextN, commit: true }) };
    if (upTo >= TOTAL_STAGES && !launched) {
      if (canGetReady(st, me) && !st.launch.ready[me]) return { label: '발사 준비 완료', act: () => setData((d) => actReady(d, d.me)) };
      return { label: `${NAMES[partnerOf(me)]}의 발사 준비를 기다리는 중`, act: undefined };
    }
    if (launched) return { label: '우주 지도 열기', act: () => setSheet('journey') };
    if (nextBlock === 'locked') return { label: `${withIGa(NAMES[partnerOf(me)])} 일기를 열면 조립할 수 있어요`, act: undefined };
    return { label: '새 교환일기를 쓰면 다음 부품이 만들어져요', act: undefined };
  })();

  // ───────── 렌더 ─────────
  const inFlow = !!flow;
  const showHud = loaded && !inFlow;
  const curStageDef = flow && 'n' in flow ? stageDef(flow.n) : null;

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 100000, background: T.bg, color: T.text, fontFamily: T.font, overflow: 'hidden', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
    >
      <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} />
      {/* 햅틱 시각 표시 (iOS Safari 는 진동 API 가 없어 프리뷰에서 대신 보여 줌) */}
      <div ref={flashRef} aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none', boxShadow: 'inset 0 0 0 3px rgba(232,178,126,0.9), inset 0 0 40px rgba(232,178,126,0.45)', opacity: 0, zIndex: 30 }} />

      {!loaded && !fatal && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', zIndex: 20 }}>
          <div style={{ textAlign: 'center', color: T.dim }}>
            <div style={{ fontSize: 15, marginBottom: 10 }}>격납고 불을 켜는 중…</div>
            <div style={{ width: 160, height: 2, background: 'rgba(255,255,255,0.1)', borderRadius: 1, overflow: 'hidden', margin: '0 auto' }}>
              <div style={{ width: '40%', height: '100%', background: T.amber, animation: 'ouLoad 1.2s ease-in-out infinite' }} />
            </div>
          </div>
        </div>
      )}
      {fatal && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24, zIndex: 20 }}>
          <Panel style={{ padding: 20, maxWidth: 360 }}>
            <div style={{ fontSize: 16, marginBottom: 8 }}>{fatal}</div>
            <div style={{ fontSize: 13, color: T.dim }}>조립 단계 {upTo} / 30 · 새 일기 {st.credits.length}편</div>
          </Panel>
        </div>
      )}
      {lost && (
        <div style={{ position: 'absolute', top: '40%', left: 0, right: 0, textAlign: 'center', zIndex: 25, color: T.dim }}>그래픽을 복구하는 중…</div>
      )}

      {/* 상단 바 */}
      {/* 대비용 그라데이션 (UI 뒤에만, 피사체 영역은 비움) */}
      {!(hideUi && !inFlow) && (
        <>
          <div aria-hidden style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 'calc(env(safe-area-inset-top) + 120px)', background: 'linear-gradient(rgba(8,7,6,0.62), rgba(8,7,6,0))', pointerEvents: 'none', zIndex: 9 }} />
          <div aria-hidden style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 'calc(env(safe-area-inset-bottom) + 230px)', background: 'linear-gradient(rgba(8,7,6,0), rgba(8,7,6,0.7))', pointerEvents: 'none', zIndex: 9 }} />
        </>
      )}
      {hideUi && !inFlow && (
        <button aria-label="화면 UI 다시 보기" onClick={() => setHideUi(false)} style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 10px)', right: 12, zIndex: 40, width: 40, height: 40, borderRadius: 20, border: `1px solid ${T.edge}`, background: 'rgba(0,0,0,0.35)', color: T.dim, fontSize: 16 }}>◱</button>
      )}
      {!(hideUi && !inFlow) && (
      <div data-ui="top" style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: 'calc(env(safe-area-inset-top) + 8px) 14px 0', zIndex: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, color: T.faint, letterSpacing: 1, whiteSpace: 'nowrap' }}>우리의 우주 · 프리뷰</div>
            <div style={{ fontSize: 17, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {st.custom.shipName} <span style={{ color: T.amber, fontWeight: 600, fontSize: 14 }}>{launched ? `탐험 ${jCount}` : `${upTo} / 30`}</span>
            </div>
          </div>
          {/* 좁은 화면: 짧은 라벨 + 44px 터치 영역 */}
          <Chip onClick={() => setData((d) => ({ ...d, me: partnerOf(d.me) }))} ariaLabel={`${withRo(NAMES[me])} 보는 중 — 눌러서 ${NAMES[partnerOf(me)]} 시점으로`}>{NAMES[me]} 시점 ⇄</Chip>
          <Btn small onClick={() => setSheet('settings')} ariaLabel="설정" style={{ minWidth: 44, minHeight: 44, padding: 0, fontSize: 18 }}>⚙</Btn>
          <Btn small kind="soft" onClick={() => setSheet('test')} ariaLabel="테스트 패널" style={{ minHeight: 44 }}>TEST</Btn>
        </div>
        {launched && !inFlow && (
          <div style={{ fontSize: 12, color: visiting ? T.cool : T.dim, textShadow: '0 1px 8px rgba(0,0,0,0.8)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
            {visiting ? `다시 방문 · ${LOCATIONS.find((l) => l.id === visiting)?.name}` : `${locationFor(jCount, launched)?.name ?? ''} · ${journeyEvent(jCount)?.title ?? ''}`}
          </div>
        )}
        {/* 진행 막대 — 발사 전: 30단계 / 발사 후: 다음 목적지까지 (부제 아래, 겹치지 않게 흐름 안에 둔다) */}
        {started && (() => {
          const rp = routePosition(jCount);
          const frac = launched ? (rp.next ? rp.t : 1) : Math.min(upTo, 30) / 30;
          return (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
              <div style={{ flex: 1, height: 3, background: 'rgba(255,255,255,0.1)', borderRadius: 2 }}>
                <div style={{ width: `${frac * 100}%`, height: '100%', background: T.amber, borderRadius: 2, transition: 'width .6s' }} />
              </div>
              {launched && !inFlow && rp.next && <div style={{ fontSize: 11, color: T.amber, whiteSpace: 'nowrap' }}>{rp.next.name}까지 {rp.remaining}편</div>}
            </div>
          );
        })()}
      </div>
      )}

      {/* 성능 */}
      {data.settings.showStats && stats && (
        <div style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 72px)', right: 14, fontSize: 11, fontFamily: 'monospace', color: T.dim, background: 'rgba(0,0,0,0.4)', padding: '4px 8px', borderRadius: 8, zIndex: 11, pointerEvents: 'none' }}>
          {stats.fps}fps · {stats.frameMs}ms · dpr {stats.dpr} · {stats.calls} calls · {Math.round(stats.triangles / 1000)}k tris{stats.jsHeapMB ? ` · ${stats.jsHeapMB}MB` : ''} · {stats.tier}
          <br />
          p95 {stats.frames.p95}ms · 1% low {stats.frames.low1Fps}fps · &gt;33ms {stats.frames.long33} · 조작중 p95 {stats.frames.interact.p95}ms · DPR변경 {stats.frames.dprChanges}
        </div>
      )}

      {/* 연출 자막 */}
      {caption && (
        <div data-ui="top" style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 84px)', left: 0, right: 0, textAlign: 'center', zIndex: 12, pointerEvents: 'none', padding: '0 24px' }}>
          {/* 뒤 장면(모니터 글자·케이지 링)과 겹쳐도 읽히게 옅은 딤 (OQ-07/19) */}
          <div style={{ display: 'inline-block', padding: '10px 26px 12px', borderRadius: 999, background: 'radial-gradient(ellipse at center, rgba(10,8,6,0.55) 0%, rgba(10,8,6,0.32) 55%, rgba(10,8,6,0) 78%)' }}>
            <div style={{ fontFamily: T.serif, fontSize: caption.title.length <= 2 ? 56 : 24, fontWeight: 700, textShadow: '0 2px 20px rgba(0,0,0,0.6)' }}>{caption.title}</div>
            {caption.sub && <div style={{ fontSize: 14, color: 'rgba(245,236,222,0.86)', marginTop: 6, textShadow: '0 1px 10px rgba(0,0,0,0.7)', wordBreak: 'keep-all' }}>{caption.sub}</div>}
          </div>
        </div>
      )}

      {/* 조립 중 오버레이 */}
      {inFlow && (
        <>
          {step && phase === 'interact' && (
            <div data-ui="top" style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 74px)', left: 14, right: 14, zIndex: 12, pointerEvents: 'none' }}>
              <Panel style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  {Array.from({ length: step.total }).map((_, i) => (
                    <span key={i} style={{ width: 7, height: 7, borderRadius: 4, background: i < step.i ? T.ok : i === step.i ? T.amber : 'rgba(255,255,255,0.18)' }} />
                  ))}
                </div>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{step.label}</div>
              </Panel>
            </div>
          )}
          {curStageDef && (
            <div style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 12px)', left: 14, zIndex: 11, pointerEvents: 'none' }} />
          )}
          <div data-ui="bottom" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '0 14px calc(env(safe-area-inset-bottom) + 12px)', display: 'flex', gap: 8, justifyContent: 'center', zIndex: 12 }}>
            {(flow?.kind === 'launch' || flow?.kind === 'journey' || flow?.kind === 'craft' || flow?.kind === 'unbox') ? null : (
            <>
            <Chip active={data.settings.autoAssemble} onClick={() => setData((d) => ({ ...d, settings: { ...d.settings, autoAssemble: !d.settings.autoAssemble } }))}>
              자동 조립
            </Chip>
            <Chip active={data.settings.slowmo} onClick={() => setData((d) => ({ ...d, settings: { ...d.settings, slowmo: !d.settings.slowmo } }))}>
              슬로모션
            </Chip>
            </>
            )}
            <Chip onClick={skip}>{flow?.kind === 'launch' || flow?.kind === 'journey' ? '끝으로 건너뛰기' : '건너뛰기'}</Chip>
            {(practice || flow?.kind === 'replay' || flow?.kind === 'journey' || flow?.kind === 'launch') && <Chip onClick={cancelFlow}>나가기</Chip>}
          </div>
          {practice && (
            <div style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 64px)', right: 14, fontSize: 11, color: T.amber, zIndex: 12 }}>체험 모드 · 진행 저장 안 함</div>
          )}
        </>
      )}

      {/* 기본 HUD */}
      {showHud && !hideUi && (
        <>
          {/* 새 소식 (사람별 미감상 연출) */}
          {started && pend.length > 0 && (
            <div style={{ position: 'absolute', top: `calc(env(safe-area-inset-top) + ${launched ? 96 : 78}px)`, left: 14, right: 14, zIndex: 10 }}>
              <Panel style={{ padding: '10px 12px' }}>
                <div style={{ fontSize: 12, color: T.faint, marginBottom: 6 }}>{NAMES[me]}에게 도착한 소식 {pend.length}</div>
                {pend.slice(0, 2).map((p, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '4px 0' }}>
                    <div style={{ fontSize: 14 }}>{describePending(p)}</div>
                    <Btn small kind="soft" onClick={() => { unlockAudio(); void runFlow(pendingFlow(p)); }}>
                      보기
                    </Btn>
                  </div>
                ))}
              </Panel>
            </div>
          )}

          {/* 하단 주요 동작 */}
          <div data-ui="bottom" style={{ position: 'absolute', left: 14, right: 14, bottom: 'calc(env(safe-area-inset-bottom) + 12px)', zIndex: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {/* 작업대 대기열 (가로 스크롤) */}
            {started && queue.length > 0 && !launched && (
              <div style={{ display: 'flex', gap: 6, overflowX: 'auto', touchAction: 'pan-x', WebkitOverflowScrolling: 'touch', margin: '0 -14px', padding: '0 14px' }}>
                {queue.map((c) => (
                  <div key={c.diaryId} style={{ flex: '0 0 auto', padding: '6px 10px', borderRadius: 12, border: `1px solid ${c.unlockedAt ? T.amber : T.edge}`, background: 'rgba(20,17,15,0.7)', fontSize: 12 }}>
                    <div style={{ color: c.unlockedAt ? T.amber : T.faint }}>
                      {c.index <= 30 ? `${c.index}. ${stageDef(c.index).title}` : `탐험 ${c.index}`}
                    </div>
                    <div style={{ color: T.faint, fontSize: 11 }}>{c.unlockedAt ? '조립 가능' : `${NAMES[partnerOf(c.authorId)]} 개봉 대기`}</div>
                  </div>
                ))}
              </div>
            )}
            {/* 감상 칩 — 390px 폭에서도 모두 닿도록 줄바꿈 (가로 스크롤 뒤에 숨기지 않는다) */}
            {launched && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                {visiting && <Chip active onClick={() => visitPlace(null)}>현재 위치로</Chip>}
                <Chip active={mode === 'exterior' && autoOrbit} onClick={() => { const w = worldRef.current; if (!w) return; const on = !autoOrbit; setAutoOrbit(on); w.stage.controls.autoRotate = on && !!w.space && w.location?.kind !== 'surface'; w.stage.wake(400); }}>천천히 돌기</Chip>
                <Chip onClick={() => applyMode('exterior')}>처음 시점</Chip>
                <Chip active={mode === 'cockpit'} onClick={() => applyMode(mode === 'cockpit' ? 'exterior' : 'cockpit')}>조종석</Chip>
                <Chip onClick={() => setSheet('places')}>지나온 장소</Chip>
                <Chip onClick={() => setSheet('journey')}>항해 기록</Chip>
                <Chip onClick={() => setHideUi(true)}>화면만 보기</Chip>
              </div>
            )}
            {started && upTo >= 3 && !launched && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                <Chip onClick={() => setHideUi(true)}>화면만 보기</Chip>
                {MODES.map((m) => (
                  <Chip key={m.id} active={mode === m.id} onClick={() => applyMode(m.id)}>
                    {m.label}
                  </Chip>
                ))}
              </div>
            )}
            {/* 발사 이후의 '우주 지도 열기'는 상시 내비게이션이라 금빛 주 버튼 대신 낮은 비중으로 (E-26) — 장면 감상이 우선 */}
            <Btn kind={launched && !pend.length ? 'soft' : 'primary'} disabled={!primary.act} onClick={() => { unlockAudio(); primary.act?.(); }} style={launched && !pend.length ? { width: '100%', minHeight: 46, fontSize: 15, border: '1px solid rgba(240,200,150,0.45)', color: '#f3d3ad' } : { width: '100%', minHeight: 54, fontSize: 16 }}>
              {primary.label}
            </Btn>
            {started && (
              <div style={{ display: 'flex', gap: 8 }}>
                <Btn style={{ flex: 1, whiteSpace: 'nowrap', padding: '10px 6px', fontSize: 14 }} onClick={() => { unlockAudio(); const r = actWriteSeal(dataRef.current, me); setData(r.data); const n = r.data.state.credits.length; if (n > st.credits.length && n <= 30) void runFlow({ kind: 'craft', n }); else if (n > 30) say('탐험 일기가 기록됐어요'); }}>
                  일기 봉인
                </Btn>
                <Btn style={{ flex: 1, whiteSpace: 'nowrap', padding: '10px 6px', fontSize: 14 }} disabled={upTo < 8} onClick={() => setSheet('controls')}>
                  작동 테스트
                </Btn>
                <Btn style={{ flex: 1, whiteSpace: 'nowrap', padding: '10px 6px', fontSize: 14 }} onClick={() => setSheet('custom')}>
                  꾸미기
                </Btn>
              </div>
            )}
          </div>
        </>
      )}

      {shipLoading && (
        <div style={{ position: 'absolute', top: '42%', left: 0, right: 0, textAlign: 'center', zIndex: 25, color: T.dim, fontSize: 14, pointerEvents: 'none' }}>우주선 모델을 불러오는 중…</div>
      )}
      {toast && (
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 'calc(env(safe-area-inset-bottom) + 220px)', textAlign: 'center', zIndex: 50, pointerEvents: 'none' }}>
          <span style={{ display: 'inline-block', maxWidth: 'calc(100vw - 40px)', background: 'rgba(0,0,0,0.75)', padding: '8px 14px', borderRadius: 12, fontSize: 13, wordBreak: 'keep-all', lineHeight: 1.45 }}>{toast}</span>
        </div>
      )}

      {/* ───────── 시트 ───────── */}
      <StartSheet open={sheet === 'start'} onClose={() => setSheet(null)} existing={Object.values(data.diaries).filter((x) => x.kind === 'exchange').length}
        onStart={(design) => { unlockAudio(); setData((d) => actStart(d, design)); setSheet(null); say('시작했어요. 이제부터 쓰는 교환일기 한 편이 부품 하나가 돼요'); }} />

      <Sheet open={sheet === 'custom'} onClose={() => setSheet(null)} title="우주선 꾸미기" tall>
        <Label>우주선 이름</Label>
        <input value={st.custom.shipName} maxLength={12} onChange={(e) => setData((d) => actCustom(d, sanitizeCustom({ shipName: e.target.value })))} style={inputStyle} />
        <Label>이니셜 (두 사람)</Label>
        <div style={{ display: 'flex', gap: 8 }}>
          {[0, 1].map((i) => (
            <input key={i} value={st.custom.initials[i]} maxLength={2} onChange={(e) => {
              const ini = [...st.custom.initials] as [string, string];
              ini[i] = e.target.value;
              setData((d) => actCustom(d, sanitizeCustom({ initials: ini })));
            }} style={{ ...inputStyle, width: 70, textAlign: 'center' }} />
          ))}
        </div>
        <Label>동체 색</Label>
        <Swatches items={HULL_COLORS} value={st.custom.hullColor} onChange={(id) => setData((d) => actCustom(d, { hullColor: id }))} />
        <Label>금속 마감</Label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {FINISHES.map((f) => (
            <Chip key={f.id} active={st.custom.finish === f.id} onClick={() => setData((d) => actCustom(d, { finish: f.id }))}>{f.label}</Chip>
          ))}
        </div>
        <Label>날개 포인트</Label>
        <Swatches items={ACCENT_COLORS} value={st.custom.accentColor} onChange={(id) => setData((d) => actCustom(d, { accentColor: id }))} />
        <Label>엔진 불꽃</Label>
        <Swatches items={FLAME_COLORS} value={st.custom.flameColor} onChange={(id) => { setData((d) => actCustom(d, { flameColor: id })); const w = worldRef.current; if (w?.ship && w.ship.isInstalled('engine_main')) { w.ship.throttle = 0.6; w.stage.wake(1600); window.setTimeout(() => { if (w.ship) w.ship.throttle = 0; }, 1400); } }} />
        <Label>엠블럼</Label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {EMBLEMS.map((e) => (
            <Chip key={e.id} active={st.custom.emblem === e.id} onClick={() => setData((d) => actCustom(d, { emblem: e.id }))}>{e.label}</Chip>
          ))}
        </div>
        <Label>좌석</Label>
        <Swatches items={SEAT_COLORS} value={st.custom.seatColor} onChange={(id) => setData((d) => actCustom(d, { seatColor: id }))} />
        <div style={{ fontSize: 12, color: T.faint, marginTop: 8 }}>모든 꾸미기는 무료이며 언제든 바꿀 수 있어요. (유료 재화·뽑기 없음)</div>
      </Sheet>

      <Sheet open={sheet === 'settings'} onClose={() => setSheet(null)} title="설정">
        <Toggle label="소리" value={data.settings.sound} onChange={(v) => setData((d) => ({ ...d, settings: { ...d.settings, sound: v } }))} hint="모든 효과음은 실시간 합성 (음원 파일 없음)" />
        <Toggle label="햅틱" value={data.settings.haptic} onChange={(v) => setData((d) => ({ ...d, settings: { ...d.settings, haptic: v } }))} hint="앱(네이티브)에서는 Taptic Engine, 안드로이드 웹은 진동" />
        <Toggle label="햅틱 시각 표시" value={data.settings.hapticVisual} onChange={(v) => setData((d) => ({ ...d, settings: { ...d.settings, hapticVisual: v } }))} hint="iOS Safari 는 진동 API 가 없어 화면 테두리로 햅틱 순간을 표시" />
        <Toggle label="동작 줄이기" value={data.settings.reducedMotion} onChange={(v) => setData((d) => ({ ...d, settings: { ...d.settings, reducedMotion: v } }))} hint="카메라 흔들림·슬로모션 끄기" />
        <Toggle label="자동 조립" value={data.settings.autoAssemble} onChange={(v) => setData((d) => ({ ...d, settings: { ...d.settings, autoAssemble: v } }))} hint="손을 떼고 조립 과정을 감상" />
        <Toggle label="성능 표시" value={data.settings.showStats} onChange={(v) => setData((d) => ({ ...d, settings: { ...d.settings, showStats: v } }))} />
        <Label>그래픽 품질</Label>
        <div style={{ display: 'flex', gap: 6 }}>
          {(['auto', 'high', 'mid', 'low'] as const).map((q) => (
            <Chip key={q} active={data.settings.quality === q} onClick={() => { setData((d) => ({ ...d, settings: { ...d.settings, quality: q } })); setTierKey((k) => k + 1); }}>
              {q === 'auto' ? '자동' : q === 'high' ? '높음' : q === 'mid' ? '보통' : '저사양'}
            </Chip>
          ))}
        </div>
      </Sheet>

      <Sheet open={sheet === 'memory'} onClose={() => { setSheet(null); worldRef.current?.ship?.setGhost(null); }} title={memIdx ? `${memIdx}. ${stageDef(memIdx).title}` : ''}>
        {memIdx && <MemoryCard idx={memIdx} data={data} onReplay={() => { setSheet(null); worldRef.current?.ship?.setGhost(null); void runFlow({ kind: 'replay', n: memIdx }); }} onInspect={() => {
          const w = worldRef.current;
          const key = stageDef(memIdx).partKey;
          if (w?.ship && key) {
            const c = w.ship.partCenter(key);
            w.frameOn(c, 2.6, 30, 14, 1.0);
          }
        }} />}
      </Sheet>

      <Sheet open={sheet === 'controls'} onClose={() => setSheet(null)} title="작동 테스트">
        <ControlsPanel world={worldRef.current} />
      </Sheet>

      <Sheet open={sheet === 'journey'} onClose={() => setSheet(null)} title="우주 지도 · 여권" tall>
        <JourneyPanel data={data} onStamp={() => { const w = worldRef.current; w?.sound.play('thunk', { gain: 0.7, pitch: 1.25 }); w?.haptic.fire('snap'); }} onPlay={(i) => void runFlow({ kind: 'journey', index: i })} onName={(name) => setData((d) => ({ ...d, state: { ...d.state, planetName: name.trim().slice(0, 16) || d.state.planetName, rev: d.state.rev + 1 } }))} />
      </Sheet>

      <Sheet open={sheet === 'places'} onClose={() => setSheet(null)} title="지나온 장소 다시 보기">
        <div style={{ fontSize: 13, color: T.dim, marginBottom: 8 }}>진행도는 바뀌지 않아요. 둘이 세운 기지·깃발·장비가 그대로 있어요.</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Chip active={!visiting} onClick={() => { setSheet(null); visitPlace(null); }}>현재 위치 · {locationFor(jCount, launched)?.name ?? '격납고'}</Chip>
          {revisitList(jCount, launched).map((l) => (
            <Chip key={l.id} active={visiting === l.id} onClick={() => { setSheet(null); visitPlace(l.id); }}>{l.name}</Chip>
          ))}
        </div>
        {revisitList(jCount, launched).length === 0 && <div style={{ fontSize: 13, color: T.faint, marginTop: 10 }}>아직 지나온 장소가 없어요.</div>}
        <div style={{ fontSize: 11, color: T.faint, marginTop: 14 }}>행성·은하수 지도: Solar System Scope (CC BY 4.0) 를 보정해 사용</div>
      </Sheet>

      <Sheet open={sheet === 'spec'} onClose={() => setSheet(null)} title="30단계 조립 명세" tall>
        <SpecTable onTry={(n) => { setSheet(null); void practiceStage(n); }} />
      </Sheet>

      <Sheet open={sheet === 'test'} onClose={() => setSheet(null)} title="테스트 패널 (가상 데이터)" tall>
        <TestPanel
          data={data}
          setData={setData}
          stats={stats}
          blocked={blocked}
          world={worldRef.current}
          onRun={(f) => void runFlow(f)}
          onPractice={(n) => { setSheet(null); void practiceStage(n); }}
          onSpec={() => setSheet('spec')}
          onReconnect={() => { setTierKey((k) => k + 1); setData(load()); say('저장된 상태에서 다시 연결했어요'); }}
          onLowEnd={() => { setData((d) => ({ ...d, settings: { ...d.settings, quality: d.settings.quality === 'low' ? 'auto' : 'low' } })); setTierKey((k) => k + 1); }}
          onQuality={(q) => { setData((d) => ({ ...d, settings: { ...d.settings, quality: q } })); setTierKey((k) => k + 1); }}
          onVisit={(id) => { setSheet(null); visitPlace(id); }}
          say={say}
        />
      </Sheet>
      <style>{`@keyframes ouLoad { 0% { transform: translateX(-100%) } 100% { transform: translateX(260%) } } @keyframes ouStamp { 0% { transform: scale(1.9) rotate(-18deg); opacity: 0 } 55% { opacity: 1 } 70% { transform: scale(0.94) } 100% { transform: scale(1) } }`}</style>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%', minHeight: 44, borderRadius: 12, border: `1px solid ${T.edge}`, background: 'rgba(255,255,255,0.05)', color: T.text,
  padding: '8px 12px', fontSize: 16, fontFamily: T.font, userSelect: 'text', WebkitUserSelect: 'text', touchAction: 'manipulation',
};

function describePending(p: PendingShow) {
  switch (p.type) {
    case 'crafted':
      return `${p.index}단계 부품 제작 연출`;
    case 'unbox':
      return `${p.index}단계 상자가 도착했어요`;
    case 'assembled':
      return `${withIGa(NAMES[p.by])} 조립한 ${p.index}단계 · 처음부터 보기`;
    case 'launch':
      return '첫 발사 영상';
    case 'journey':
      return `탐험 ${p.index} · ${journeyEvent(p.index)?.title ?? ''}`;
  }
}

function pendingFlow(p: PendingShow): Flow {
  switch (p.type) {
    case 'crafted':
      return { kind: 'craft', n: p.index };
    case 'unbox':
      return { kind: 'unbox', n: p.index, thenAssemble: false };
    case 'assembled':
      return { kind: 'replay', n: p.index };
    case 'launch':
      return { kind: 'launch' };
    case 'journey':
      return { kind: 'journey', index: p.index };
  }
}

// ───────────────────────── 시작 시트 (디자인 선택) ─────────────────────────
function StartSheet({ open, onClose, onStart, existing }: { open: boolean; onClose: () => void; onStart: (d: DesignId) => void; existing: number }) {
  const [pick, setPick] = useState<DesignId>('B');
  return (
    <Sheet open={open} onClose={onClose} title="우리의 우주 프로젝트" tall>
      <div style={{ fontFamily: T.serif, fontSize: 17, lineHeight: 1.6, marginBottom: 10 }}>
        지금까지 주고받은 교환일기 {existing}편은 우리의 소중한 시작점으로 남겨 둘게요.
        <br />
        오늘부터 쓰는 교환일기 한 편마다 우주선 부품이 하나씩 만들어져요.
      </div>
      <div style={{ fontSize: 13, color: T.dim, marginBottom: 12 }}>쉬는 날이 있어도 괜찮아요. 진행은 줄어들지 않아요. 감사일기·오늘의 질문은 따로 셉니다.</div>
      <Label>함께 만들 우주선</Label>
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 6, touchAction: 'pan-x' }}>
        {DESIGNS.map((d) => (
          <button key={d.id} type="button" onClick={() => setPick(d.id)} style={{ flex: '0 0 150px', background: pick === d.id ? 'rgba(232,178,126,0.12)' : 'rgba(255,255,255,0.03)', border: `1px solid ${pick === d.id ? T.amber : T.edge}`, borderRadius: 16, padding: 8, color: T.text, textAlign: 'left', touchAction: 'manipulation' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/our-universe/designs/${d.id}.webp`} alt={d.title} width={134} height={167} style={{ width: '100%', height: 'auto', borderRadius: 10, display: 'block' }} />
            <div style={{ fontSize: 14, fontWeight: 700, marginTop: 6 }}>
              {d.title} {d.id === 'B' && <span style={{ color: T.amber, fontSize: 11 }}>추천</span>}
            </div>
            <div style={{ fontSize: 11, color: T.dim }}>{d.tagline}</div>
          </button>
        ))}
      </div>
      <div style={{ fontSize: 12, color: T.dim, margin: '6px 0 14px' }}>{DESIGNS.find((d) => d.id === pick)?.desc}</div>
      <Btn kind="primary" style={{ width: '100%', minHeight: 54 }} onClick={() => onStart(pick)}>
        이 우주선으로 시작하기
      </Btn>
    </Sheet>
  );
}

// ───────────────────────── 부품 추억 카드 ─────────────────────────
function MemoryCard({ idx, data, onReplay, onInspect }: { idx: number; data: PreviewData; onReplay: () => void; onInspect: () => void }) {
  const def = stageDef(idx);
  const mem = partMemory(data.state, idx, data.me, data.diaries);
  const fmt = (t: number | null) => (t ? new Date(t).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }) : '—');
  const spec = assemblySpec(idx);
  return (
    <div style={{ fontSize: 14, lineHeight: 1.6 }}>
      <div style={{ color: T.dim, marginBottom: 8 }}>{def.role}</div>
      {!mem ? (
        <div style={{ color: T.faint }}>아직 획득하지 않은 부품이에요.</div>
      ) : (
        <>
          <Row k="부품 번호" v={`${idx} / 30`} />
          <Row k="획득" v={`${fmt(mem.acquiredAt)} · ${NAMES[mem.authorId]}의 일기`} />
          <Row k="조립" v={mem.assembledAt ? `${fmt(mem.assembledAt)} · ${NAMES[mem.assembledBy ?? ''] ?? ''}` : '작업대에서 대기 중'} />
          <Row k="조립 방법" v={spec.method} />
          <div style={{ marginTop: 10, padding: 12, borderRadius: 14, background: 'rgba(255,255,255,0.04)', border: `1px solid ${T.edge}` }}>
            {mem.sealed ? (
              <div style={{ color: T.faint }}>🔒 아직 봉인된 일기예요. 상대가 열기 전까지 내용은 보이지 않아요.</div>
            ) : (
              <>
                <div style={{ fontWeight: 700 }}>{mem.title}</div>
                <div style={{ color: T.dim, fontFamily: T.serif }}>{mem.content}</div>
              </>
            )}
          </div>
        </>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <Btn style={{ flex: 1 }} onClick={onInspect}>부품 확대</Btn>
        <Btn style={{ flex: 1 }} kind="soft" disabled={!mem?.assembledAt} onClick={onReplay}>조립 연출 다시 보기</Btn>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: 'flex', gap: 10, padding: '4px 0', borderBottom: `1px solid ${T.edge}` }}>
      <div style={{ width: 70, flex: '0 0 auto', color: T.faint }}>{k}</div>
      <div style={{ wordBreak: 'keep-all', minWidth: 0 }}>{v}</div>
    </div>
  );
}

// ───────────────────────── 작동 테스트 (조립된 장치 직접 조작) ─────────────────────────
function ControlsPanel({ world }: { world: World | null }) {
  const [, force] = useState(0);
  const loops = useRef<Record<string, ReturnType<World['sound']['loop']>>>({});
  useEffect(() => () => {
    for (const l of Object.values(loops.current)) l.stop(0.3);
    if (world?.ship) {
      world.ship.throttle = 0;
      world.ship.spin.on = false;
    }
    world?.haptic.engine(0);
  }, [world]);
  const ship = world?.ship;
  if (!world || !ship) return null;
  const has = (k: PartKey) => ship.isInstalled(k);
  const wake = () => world.stage.wake(2000);
  const slider = (label: string, value: number, on: (v: number) => void, disabled: boolean) => (
    <div style={{ padding: '8px 0', opacity: disabled ? 0.35 : 1 }}>
      <div style={{ fontSize: 13, color: T.dim, marginBottom: 4 }}>{label}</div>
      <input type="range" min={0} max={100} defaultValue={value * 100} disabled={disabled} onChange={(e) => on(Number(e.target.value) / 100)} style={{ width: '100%', accentColor: T.amber, height: 30, touchAction: 'pan-x' }} />
    </div>
  );
  return (
    <div>
      <div style={{ fontSize: 12, color: T.faint, marginBottom: 6 }}>설치된 부품만 작동해요. 뒤에 설치한 부품이 앞선 부품과 연결되면 기능이 넓어져요.</div>
      {slider(`엔진 추력 ${has('engine_right') ? '(3기 동시)' : has('engine_main') ? '(중앙 엔진)' : ''}`, 0, (v) => {
        world.sound.unlock();
        ship.throttle = v;
        ship.spin.on = v > 0.02;
        loops.current.engine ??= world.sound.loop('engine');
        loops.current.engine.set({ gain: v * 0.3, tone: 0.6 + v });
        world.haptic.engine(v);
        world.mats.uniforms.uFlow.value = ship.isInstalled('fuel_lines') ? 0.35 + v * 0.65 : 0;
        world.shake(v * 0.2);
        wake();
      }, !has('engine_main'))}
      {slider('날개 접기 ↔ 펼치기', 1, (v) => { ship.fold.wings = v; world.sound.play('servo', { gain: 0.3 }); wake(); }, !has('wing_left'))}
      {slider('태양광 패널', 1, (v) => { ship.fold.solar = v; wake(); }, !has('solar'))}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        {CONTROLS.filter((c) => ['gear', 'rcs', 'antenna', 'lights', 'turbine'].includes(c.id)).map((c) => (
          <Btn key={c.id} small disabled={!has(c.needs as PartKey)} onClick={() => {
            world.sound.unlock();
            const t0 = performance.now();
            if (c.id === 'gear') {
              const to = ship.fold.gear > 0.5 ? 0 : 1;
              world.sound.play('hydraulic');
              const from = ship.fold.gear;
              const off = world.stage.onFrame(() => {
                const k = Math.min(1, (performance.now() - t0) / 1100);
                ship.fold.gear = from + (to - from) * k;
                if (k >= 1) off();
              });
            } else if (c.id === 'rcs') {
              const p = ship.parts.get('rcs');
              const j = p?.jets[Math.floor(Math.random() * (p?.jets.length ?? 1))];
              if (j) world.fx.puffs.jet(j.node.getWorldPosition(new THREE.Vector3()), j.dir, 12, 2, j.size);
              world.sound.play('puff');
              world.haptic.fire('snap');
            } else if (c.id === 'antenna') {
              world.sound.play('ping_signal');
              world.fx.rings.emit(ship.partCenter('antenna'), new THREE.Vector3(0, 1, 0));
              world.haptic.fire('tick');
            } else if (c.id === 'lights') {
              const on = (world.mats.get('glow_light') as THREE.MeshStandardMaterial).emissiveIntensity < 1;
              world.mats.setLightsOn(on ? 1 : 0);
              world.sound.play('switch');
            } else if (c.id === 'turbine') {
              ship.spin.on = !ship.spin.on;
              world.sound.play('gear_spin');
            }
            wake();
            force((x) => x + 1);
          }}>
            {c.label}
          </Btn>
        ))}
      </div>
    </div>
  );
}

// ───────────────────────── 우주 지도 · 여권 ─────────────────────────
function JourneyPanel({ data, onPlay, onName, onStamp }: { data: PreviewData; onPlay: (i: number) => void; onName: (s: string) => void; onStamp?: () => void }) {
  const n = journeyCount(data.state);
  const pos = routePosition(n);
  const [name, setName] = useState(data.state.planetName ?? '');
  const evs = [] as { i: number; title: string; type: string }[];
  for (let i = Math.max(31, n - 11); i <= n; i++) {
    const e = journeyEvent(i);
    if (e) evs.push({ i, title: e.title, type: e.type });
  }
  return (
    <div style={{ fontSize: 14 }}>
      {/* 경로 지도 (세로) */}
      <RouteMap count={n} />
      <Row k="현재 위치" v={`${pos.prev.name}${pos.next ? ` → ${pos.next.name} ${Math.round(pos.t * 100)}%` : ''}`} />
      <Row k="다음 목적지" v={pos.next ? `${pos.next.name} · ${pos.remaining}편 남음` : '새로운 여정'} />
      <Label>우주 여권</Label>
      <Passport count={n} me={data.me} shipName={data.state.custom.shipName} onStamp={onStamp} />
      <Label>최근 탐험 기록 (다시 보기)</Label>
      {evs.length === 0 && <div style={{ color: T.faint }}>발사 후 새 교환일기마다 탐험이 이어져요.</div>}
      {evs.reverse().map((e) => (
        <div key={e.i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: `1px solid ${T.edge}` }}>
          <div>
            <span style={{ color: T.faint, marginRight: 6 }}>{e.i}</span>
            {e.title}
          </div>
          <Btn small kind="soft" onClick={() => onPlay(e.i)}>보기</Btn>
        </div>
      ))}
      {n >= 365 && (
        <>
          <Label>우리의 행성 이름 짓기</Label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} style={inputStyle} />
            <Btn kind="primary" onClick={() => onName(name)}>저장</Btn>
          </div>
        </>
      )}
    </div>
  );
}

// ───────────────────────── 30단계 명세표 ─────────────────────────
function SpecTable({ onTry }: { onTry: (n: number) => void }) {
  return (
    <div style={{ fontSize: 13 }}>
      {STAGES.map((s) => {
        const a = assemblySpec(s.n);
        return (
          <div key={s.n} style={{ padding: '10px 0', borderBottom: `1px solid ${T.edge}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ fontWeight: 700 }}>
                {s.n}. {s.title}
              </div>
              <Btn small kind="soft" onClick={() => onTry(s.n)}>체험</Btn>
            </div>
            <div style={{ color: T.amber, margin: '4px 0' }}>{a.steps.map((x) => GESTURE_LABEL[x.kind]).join(' → ')}</div>
            <div style={{ color: T.dim }}>{a.anim}</div>
            <div style={{ color: T.faint, marginTop: 4 }}>
              소리 {a.sounds.join(', ')} · 햅틱 {a.haptics.join(', ')}
            </div>
            <div style={{ color: T.faint }}>테스트 {a.test}{a.synergy ? ` · 연결 ${a.synergy}` : ''}</div>
          </div>
        );
      })}
    </div>
  );
}

const GESTURE_LABEL: Record<string, string> = {
  drag: '밀어 넣기', twist: '회전 체결', torque: '볼트 토크', weld: '용접', trace: '각인', pipe: '배관·핀 연결', valve: '밸브', lever: '레버',
  switches: '스위치', hold: '길게 눌러 가압', flick: '튕겨 돌리기', tap: '탭', scrub: '문지르기', slider: '슬라이더', tune: '신호 튜닝', key: '열쇠',
};

// ───────────────────────── 테스트 패널 ─────────────────────────
function TestPanel({
  data, setData, stats, blocked, world, onRun, onPractice, onSpec, onReconnect, onLowEnd, onQuality, onVisit, say,
}: {
  onQuality: (q: 'high' | 'mid') => void;
  onVisit: (id: LocationId | null) => void;
  data: PreviewData;
  setData: (f: (d: PreviewData) => PreviewData) => void;
  stats: PerfStats | null;
  blocked: number;
  world: World | null;
  onRun: (f: Flow) => void;
  onPractice: (n: number) => void;
  onSpec: () => void;
  onReconnect: () => void;
  onLowEnd: () => void;
  say: (s: string) => void;
}) {
  const st = data.state;
  const up = assembledUpTo(st);
  const [k, setK] = useState(Math.max(0, st.credits.length));
  const [a, setA] = useState(up);
  const [stageN, setStageN] = useState(Math.max(1, Math.min(30, up + 1)));
  const [jn, setJn] = useState(42);
  const last = st.credits[st.credits.length - 1];
  const row = { display: 'flex', gap: 6, flexWrap: 'wrap' as const, margin: '6px 0' };
  return (
    <div style={{ fontSize: 13 }}>
      <Label>사용자 · 시작</Label>
      <div style={row}>
        <Chip active={data.me === JIWOO} onClick={() => setData((d) => ({ ...d, me: JIWOO }))}>지우</Chip>
        <Chip active={data.me === HARIN} onClick={() => setData((d) => ({ ...d, me: HARIN }))}>하린</Chip>
        <Btn small onClick={() => setData((d) => ({ ...freshData(), settings: d.settings, me: d.me }))}>시작 전으로 (기존 72편)</Btn>
        <Btn small onClick={() => setData((d) => actStart(d, d.state.design))}>시작 후 (0편)</Btn>
      </div>
      <div style={{ color: T.faint }}>
        기준점 {st.baseline?.count ?? 0}편 · 새 일기 {st.credits.length}편 · 조립 {up}/30 · 시작 {st.startedAt ? new Date(st.startedAt).toLocaleDateString('ko-KR') : '전'}
      </div>

      <Label>새 교환일기 수 (0~30+) / 조립 완료 단계</Label>
      <input type="range" min={0} max={40} value={k} onChange={(e) => setK(Number(e.target.value))} style={{ width: '100%', accentColor: T.amber }} />
      <input type="range" min={0} max={30} value={a} onChange={(e) => setA(Number(e.target.value))} style={{ width: '100%', accentColor: T.cool }} />
      <div style={row}>
        <span>새 일기 {k}편 · 조립 {Math.min(a, k)}단계</span>
        <Btn small kind="soft" onClick={() => setData((d) => actSimulate(d, k, a))}>적용</Btn>
        <Btn small onClick={() => setData((d) => actSimulate(d, k, a, { lastLocked: true }))}>마지막만 미개봉</Btn>
      </div>

      <Label>교환 흐름</Label>
      <div style={row}>
        <Btn small onClick={() => setData((d) => actWriteSeal(d, d.me).data)}>{NAMES[data.me]} 일기 봉인</Btn>
        <Btn small onClick={() => setData((d) => actWriteSeal(d, partnerOf(d.me)).data)}>{NAMES[partnerOf(data.me)]} 일기 봉인</Btn>
        <Btn small disabled={!last} onClick={() => last && setData((d) => actOpen(d, last.diaryId, partnerOf(last.authorId)))}>상대가 마지막 일기 개봉</Btn>
        <Btn small disabled={!last} onClick={() => last && setData((d) => actOpen(d, last.diaryId, last.authorId))}>작성자 본인 개봉(무효)</Btn>
        <Btn small disabled={!last} onClick={() => { if (!last) return; const before = st.credits.length; setData((d) => actResave(d, last.diaryId)); say(`중복 저장 → 부품 ${before}개 유지`); }}>같은 일기 수정·재저장</Btn>
        <Btn small onClick={() => { const before = st.credits.length; setData((d) => actWriteSeal(d, d.me, 'gratitude').data); say(`감사일기 → 부품 ${before}개 (제외)`); }}>감사일기 작성(제외)</Btn>
        <Btn small onClick={() => setData((d) => actWriteSeal(d, d.me, 'question').data)}>오늘의 질문(제외)</Btn>
      </div>

      <Label>단계 체험 (진행 저장 안 함) · 연출</Label>
      <div style={row}>
        <select value={stageN} onChange={(e) => setStageN(Number(e.target.value))} style={{ ...selectStyle }}>
          {STAGES.map((s) => (
            <option key={s.n} value={s.n}>{s.n}. {s.title}</option>
          ))}
        </select>
        <Btn small kind="soft" onClick={() => onPractice(stageN)}>조립 체험</Btn>
        <Btn small onClick={() => onRun({ kind: 'unbox', n: stageN, thenAssemble: false })}>언박싱</Btn>
        <Btn small onClick={() => onRun({ kind: 'craft', n: stageN })}>제작·포장</Btn>
        <Btn small onClick={() => onRun({ kind: 'replay', n: stageN })}>상대 조립 다시보기</Btn>
        <Btn small onClick={onSpec}>30단계 명세표</Btn>
      </div>

      <Label>디자인 · 재질 · 조명 비교</Label>
      <div style={row}>
        {DESIGNS.map((d) => (
          <Chip key={d.id} active={st.design === d.id} onClick={() => setData((x) => actDesign(x, d.id))}>{d.id} {d.title}</Chip>
        ))}
      </div>
      <div style={row}>
        {FINISHES.map((f) => (
          <Chip key={f.id} active={st.custom.finish === f.id} onClick={() => setData((x) => actCustom(x, { finish: f.id }))}>{f.label}</Chip>
        ))}
      </div>
      <div style={row}>
        <Btn small onClick={() => { if (!world) return; world.hangar.lights.key.intensity = 2.6; world.hangar.lights.rim.intensity = 60; world.stage.wake(500); }}>밝은 격납고</Btn>
        <Btn small onClick={() => { if (!world) return; world.hangar.lights.key.intensity = 0.6; world.hangar.lights.rim.intensity = 70; world.stage.wake(500); }}>야간 림라이트</Btn>
        <Btn small onClick={() => { if (!world) return; world.show(up); world.stage.wake(500); }}>기본 조명</Btn>
        <Btn small onClick={() => { if (!world) return; world.overview(0.6); }}>360° 정면 복귀</Btn>
        <Btn small onClick={() => { if (!world) return; const s = world.stage; s.controls.autoRotate = !s.controls.autoRotate; s.controls.autoRotateSpeed = 3; s.wake(60000); }}>360° 자동 회전</Btn>
      </div>

      <Label>발사 · 탐험</Label>
      <div style={row}>
        <Btn small onClick={() => setData((d) => actSimulate(d, 30, 30))}>30단계 완성</Btn>
        <Btn small onClick={() => setData((d) => actReady(d, JIWOO))}>지우 준비 {st.launch.ready[JIWOO] ? '✓' : ''}</Btn>
        <Btn small onClick={() => setData((d) => actReady(d, HARIN))}>하린 준비 {st.launch.ready[HARIN] ? '✓' : ''}</Btn>
        <Btn small kind="soft" onClick={() => onRun({ kind: 'launch' })}>발사 시네마틱</Btn>
      </div>
      <div style={row}>
        <input type="range" min={31} max={400} value={jn} onChange={(e) => setJn(Number(e.target.value))} style={{ flex: 1, accentColor: T.amber }} />
        <span style={{ width: 120 }}>{jn} · {journeyEvent(jn)?.title}</span>
      </div>
      <div style={row}>
        <Btn small onClick={() => setData((d) => actJourney(d, jn))}>탐험 {jn}편 상태로</Btn>
        <Btn small kind="soft" onClick={() => onRun({ kind: 'journey', index: jn })}>이 장면 보기</Btn>
        {[42, 60, 75, 120, 365].map((x) => (
          <Btn key={x} small onClick={() => onRun({ kind: 'journey', index: x })}>{x}</Btn>
        ))}
      </div>

      <Label>Phase 2 검사</Label>
      <div style={row}>
        <Btn small onClick={() => {
          if (!world) return;
          const cam = world.stage.camera.position;
          const occ = world.cam.currentOcclusion(cam);
          const au = world.cam.audit(cam);
          say(`가림 프록시 ${Math.round(occ * 100)}% · 실제 메시 ${Math.round(au.frac * 100)}%${au.names.length ? ` (${au.names.join(', ')})` : ''} · 반투명 ${world.cam.fadedCount}`);
        }}>현재 카메라 가림 측정</Btn>
        <Btn small onClick={() => { if (!world) return; say(world.cam.toggleLog() ? '카메라 기록 시작' : '카메라 기록 끔'); }}>카메라 기록 {world?.cam.logEnabled ? '끄기' : '켜기'}</Btn>
        <Btn small onClick={() => { if (!world) return; const L = world.cam.log; const bad = L.filter((x) => x.occl > 0.2 && !x.faded.length).length; say(`카메라 이동 ${L.length}회 · 회피 ${L.filter((x) => x.moved > 0).length} · 반투명 ${L.filter((x) => x.faded.length).length} · 가림 남음 ${bad}`); }}>카메라 기록 요약</Btn>
        <Btn small onClick={() => { const c = world?.lastCase; if (!c) { say('최근 케이스 없음 (제작·언박싱 실행 후)'); return; } const cargo = c.cargo.children[0]; say(cargo ? `케이스 ${c.kind} ${c.outer.toArray().map((v) => v.toFixed(2)).join('×')}m · 포함 ${c.contains(cargo).ok ? 'OK' : '초과'}` : `케이스 ${c.kind} (비어 있음)`); }}>케이스 포함 검사</Btn>
      </div>
      <div style={row}>
        <select defaultValue="" onChange={(e) => { const l = LOCATIONS.find((x) => x.id === e.target.value); if (l) setData((d) => actJourney(actSimulate(d, 30, 30), l.from)); }} style={{ ...selectStyle }}>
          <option value="" disabled>장소 바로가기 (진행 상태 설정)</option>
          {LOCATIONS.map((l) => (
            <option key={l.id} value={l.id}>{l.from} · {l.name}</option>
          ))}
        </select>
        <Btn small onClick={() => onVisit(null)}>현재 위치로</Btn>
        {LOCATIONS.filter((l) => l.revisit).map((l) => (
          <Btn key={l.id} small onClick={() => onVisit(l.id)}>{l.name}</Btn>
        ))}
      </div>
      <div style={row}>
        <Btn small onClick={() => onQuality('high')}>고품질(hi)</Btn>
        <Btn small onClick={() => onQuality('mid')}>모바일(mobile)</Btn>
        <Btn small onClick={() => { world?.stage.frameLog.reset(); say('프레임 통계 초기화'); }}>프레임 통계 초기화</Btn>
      </div>

      <Label>성능 · 안정성</Label>
      <div style={{ fontFamily: 'monospace', fontSize: 11, color: T.dim, lineHeight: 1.6 }}>
        {stats ? (
          <>
            FPS {stats.fps} · 프레임 {stats.frameMs}ms · DPR {stats.dpr} · 품질 {stats.tier}
            <br />
            draw calls {stats.calls} · 삼각형 {stats.triangles.toLocaleString()} · geo {stats.geometries} · tex {stats.textures}
            <br />
            JS 메모리 {stats.jsHeapMB ?? '측정 불가(Safari)'}MB · GLB 캐시 {cachedCount()}개
            <br />
            로딩(ms) {Object.entries(stats.loads).map(([k2, v]) => `${k2} ${v}`).join(' · ')}
            <br />
            프레임 {stats.frames.n}개 · 평균 {stats.frames.avgMs} · p50 {stats.frames.p50} · p95 {stats.frames.p95} · p99 {stats.frames.p99}ms · 1% low {stats.frames.low1Fps}fps · &gt;33ms {stats.frames.long33} · &gt;50ms {stats.frames.long50}
            <br />
            조작 중 프레임 {stats.frames.interact.n}개 · p95 {stats.frames.interact.p95}ms · 1% low {stats.frames.interact.low1Fps}fps · DPR 변경 {stats.frames.dprChanges}회
          </>
        ) : (
          '측정 중…'
        )}
        <br />
        차단된 외부 호출(Firebase 등): {blocked}회
      </div>
      <div style={row}>
        <Btn small onClick={onLowEnd}>저사양 모드 {data.settings.quality === 'low' ? '해제' : '켜기'}</Btn>
        <Btn small onClick={onReconnect}>재접속 복구 테스트</Btn>
        <Btn small onClick={() => { const gl = world?.stage.renderer.getContext(); const ext = gl?.getExtension('WEBGL_lose_context'); if (ext) { ext.loseContext(); window.setTimeout(() => ext.restoreContext(), 1200); } }}>컨텍스트 손실 시뮬레이션</Btn>
        <Btn small onClick={() => setData((d) => ({ ...d, settings: { ...d.settings, showStats: !d.settings.showStats } }))}>FPS 표시</Btn>
      </div>
    </div>
  );
}

const selectStyle: React.CSSProperties = { minHeight: 34, borderRadius: 10, background: '#2a2522', color: T.text, border: `1px solid ${T.edge}`, padding: '4px 8px', fontSize: 13 };

/** 지속 환경 결정에 쓰는 사실 (진행도는 개봉된 새 일기 수로만) */
function factsOf(d: PreviewData) {
  const s = d.state;
  return { count: journeyCount(s), launched: s.launch.launchedAt !== null, initials: s.custom.initials as [string, string], shipName: s.custom.shipName, planetName: s.planetName ?? null };
}
