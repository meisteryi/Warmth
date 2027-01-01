'use client';

/** [프리뷰 전용] 겨울 PHASE 2 인터랙티브 프로토타입 — 날씨 API · 운영 데이터 · 저장소를 사용하지 않는다 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, EyeOff, Pause, Play, RotateCcw, SlidersHorizontal } from 'lucide-react';
import SampleHome from './SampleHome';
import { HomeScene, SCRIPTS, type SceneInfo, type Script, type SnowState } from '@/features/winter/motion/homeScene';
import { DEFAULT_TUNING, type SnowLevel, type SnowTuning } from '@/features/winter/motion/snowfall';
import { SPLASH_LENGTH, SplashScene } from '@/features/winter/motion/splashScene';
import { SnowGL } from '@/features/winter/render/glRenderer';
import { addSnow, depthAfterSnow, hoursForDepth, remainAfterMelt } from '@/features/winter/snowCurve';
import { SCENARIOS, scenarioLabel, scenarioScript, type Scenario } from './scenarios';

type Tab = 'splash' | 'home';
declare global { interface Window { __winter?: { home?: HomeScene; splash?: SplashScene } } }

function Chip({ on, children, ...p }: { on?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-pressed={on} {...p}
      className={`min-h-[40px] px-3.5 rounded-full border text-[13.5px] whitespace-nowrap active:scale-95 transition ${on ? 'bg-[#6B1724] border-[#6B1724] text-white' : 'bg-white border-[#d9cdbd] text-stone-700'}`}>
      {children}
    </button>
  );
}
const Row = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="space-y-1.5">
    <p className="text-[12.5px] text-stone-500">{title}</p>
    <div className="flex flex-wrap gap-1.5">{children}</div>
  </div>
);
const Round = (p: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...p} className="w-11 h-11 shrink-0 rounded-full border border-[#d9cdbd] bg-white text-[#6B1724] flex items-center justify-center active:scale-95 transition" />
);

/** 접기 · 완전히 숨기기를 지원하는 조절 패널 */
function Panel({ short, bar, status, children, open, setOpen }: { short?: boolean; bar: React.ReactNode; status?: React.ReactNode; children: React.ReactNode; open: boolean; setOpen: (v: boolean) => void }) {
  const [hidden, setHidden] = useState(false);
  if (hidden)
    return (
      <button type="button" aria-label="조절 패널 보이기" data-testid="panel-show" onClick={() => setHidden(false)}
        className="fixed right-3 bottom-[calc(env(safe-area-inset-bottom,0px)+12px)] z-[200] w-11 h-11 rounded-full bg-white/60 border border-[#d9cdbd]/70 text-[#6B1724]/70 flex items-center justify-center">
        <SlidersHorizontal className="w-4 h-4" />
      </button>
    );
  return (
    <div data-testid="panel" className="fixed z-[200] left-2 right-2 bottom-[calc(env(safe-area-inset-bottom,0px)+8px)] lg:left-auto lg:right-4 lg:w-[390px] rounded-3xl border border-[#E8DFD3] bg-[#FFFDF9] shadow-xl font-sans-ui text-stone-800">
      <div className="flex items-center gap-1.5 p-2">
        {bar}
        <Round aria-label={open ? '패널 접기' : '패널 펼치기'} aria-expanded={open} data-testid="panel-toggle" onClick={() => setOpen(!open)}>
          <ChevronDown className={`w-5 h-5 transition-transform ${open ? '' : 'rotate-180'}`} />
        </Round>
        <Round aria-label="패널 숨기기" data-testid="panel-hide" onClick={() => setHidden(true)}><EyeOff className="w-4 h-4" /></Round>
      </div>
      {status}
      {open && <div className={`px-3 pb-3 pt-1 space-y-3 ${short ? 'max-h-[25dvh]' : 'max-h-[42dvh]'} lg:max-h-[70dvh] overflow-y-auto overscroll-contain`}>{children}</div>}
    </div>
  );
}

function Tabs({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  return (
    <div className="flex rounded-full bg-[#F1EAE0] p-1 shrink-0">
      {([['splash', '시작 화면'], ['home', '홈 화면']] as const).map(([k, t]) => (
        <button key={k} type="button" data-testid={`tab-${k}`} aria-pressed={tab === k} onClick={() => setTab(k)}
          className={`min-h-[36px] px-2 min-[390px]:px-3 rounded-full text-[13px] whitespace-nowrap ${tab === k ? 'bg-[#6B1724] text-white' : 'text-stone-600'}`}>{t}</button>
      ))}
    </div>
  );
}

const NOTE = '확정안 C. 인장이 살짝 흔들려 눈덩이가 미끄러지고, 오른쪽 눈사람 머리에 톡 떨어집니다. 옆 눈사람이 바라봅니다.';

function SplashTab({ iconSrc, tab, setTab }: { iconSrc: string; tab: Tab; setTab: (t: Tab) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const icon = useRef<HTMLDivElement>(null);
  const air = useRef<HTMLCanvasElement>(null);
  const bar = useRef<HTMLInputElement>(null);
  const scene = useRef<SplashScene | null>(null);
  const real = useRef(false);
  const [forecast, setForecast] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [loop, setLoop] = useState(true);
  const [realLen, setRealLen] = useState(false);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const img = icon.current!.querySelector('img')!;
    let s: SplashScene | null = null;
    let off = false;
    void Promise.all([img.decode().catch(() => {}), document.fonts.ready, SnowGL.warm()]).then(() => {
      if (off) return;
      s = new SplashScene('C', icon.current!, air.current!, root.current!);
      scene.current = s;
      window.__winter = { splash: s };
      s.onTime = (t) => {
        if (bar.current) bar.current.value = String(Math.min(t, SPLASH_LENGTH));
        // 실제 앱에서 로딩이 가장 빨리 끝났을 때: 약 1.05초 뒤 0.35초 동안 사라진다
        if (root.current) root.current.style.opacity = real.current ? String(1 - Math.min(1, Math.max(0, (t - 1.05) / 0.35))) : '1';
      };
    });
    const onResize = () => s?.resize();
    window.addEventListener('resize', onResize);
    return () => { off = true; window.removeEventListener('resize', onResize); s?.dispose(); scene.current = null; };
  }, []);
  const apply = (f: boolean) => { setForecast(f); setPlaying(true); scene.current?.set('C', f); };
  const replay = () => { setPlaying(true); scene.current?.restart(); };

  return (
    <div className="fixed inset-0 bg-[#FDFBF7]">
      {/* 아래 마크업은 src/app/page.tsx 의 스플래시와 같다 (장식 레이어만 추가) */}
      <div ref={root} data-testid="splash" className="fixed inset-0 z-[100] flex flex-col items-center justify-between bg-[#FDFBF7] text-[#2C2A29] pt-[max(env(safe-area-inset-top,0px),2.5rem)] pb-[max(env(safe-area-inset-bottom,0px),2.5rem)] px-6 select-none pointer-events-none">
        <div className="w-full h-8" />
        <div className="flex flex-col items-center text-center space-y-4">
          <div className="relative">
            <div ref={icon} className="relative" style={{ transformOrigin: '50% 82%' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={iconSrc} alt="온기" className="w-24 h-24 sm:w-28 sm:h-28 rounded-[24px] sm:rounded-[28px] object-cover shadow-xl shadow-stone-900/15 border border-[#E6DDD0]/80" />
            </div>
          </div>
          <div className="space-y-1.5 pt-1">
            <h1 className="font-serif-warm font-bold text-3xl sm:text-4xl text-stone-900 tracking-wider">온기</h1>
            <p className="font-serif-warm text-xs sm:text-sm text-stone-400 tracking-[0.3em] uppercase">W A R M T H</p>
          </div>
        </div>
        <div className="text-center"><p className="font-serif-warm text-xs text-stone-400/90 tracking-widest">둘만의 다정한 아날로그 교환일기</p></div>
        <canvas ref={air} aria-hidden="true" className="absolute inset-0 w-full h-full" />
      </div>
      <Panel short open={open} setOpen={setOpen}
        bar={<><Tabs tab={tab} setTab={setTab} /><span className="flex-1" />
          <Round aria-label={playing ? '일시정지' : '재생'} data-testid="splash-play" onClick={() => { const s = scene.current; if (s) { s.playing = !s.playing; setPlaying(s.playing); } }}>{playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}</Round>
          <Round aria-label="다시보기" data-testid="splash-replay" onClick={replay}><RotateCcw className="w-4 h-4" /></Round></>}>
        <p className="text-[13px] leading-relaxed text-stone-600">{NOTE}</p>
        <input ref={bar} type="range" aria-label="재생 위치" min={0} max={SPLASH_LENGTH} step={0.02} defaultValue={0} className="w-full accent-[#6B1724] h-8" onInput={(e) => { scene.current?.seek(Number(e.currentTarget.value)); setPlaying(false); }} />
        <Row title="보기 방식">
          <Chip on={loop} onClick={() => { const v = !loop; setLoop(v); if (scene.current) scene.current.loop = v; }}>반복 재생</Chip>
          <Chip on={!forecast} data-testid="splash-noforecast" onClick={() => apply(!forecast)}>눈 예보 없는 날</Chip>
          <Chip on={realLen} data-testid="splash-real" onClick={() => { real.current = !realLen; setRealLen(!realLen); replay(); }}>로딩이 빠를 때 (약 1초)</Chip>
        </Row>
      </Panel>
    </div>
  );
}

const SNOWY = (depth: number): SnowState => ({ depth, remain: 1, snowing: true });
const MELTED = (h: number): SnowState => ({ depth: 18 * remainAfterMelt(h), remain: remainAfterMelt(h), snowing: false, peak: 18 });
const PLAYS: [string, string, Script | null][] = [
  ['live', 'A 실제 속도', null], ['build', 'B 10초 적설', SCRIPTS.build], ['full', 'C 30초 전체', SCRIPTS.full],
  ['melt', '10초 융설', SCRIPTS.melt], ['snowmen', '눈사람 만들기', SCRIPTS.snowmen],
];
const SLIDERS: [keyof SnowTuning, string, number, number][] = [
  ['size', '크기', 0.5, 2], ['density', '밀도', 0.2, 2], ['speed', '속도', 0.3, 2], ['sway', '좌우 흔들림', 0, 2.5], ['opacity', '투명도', 0.2, 1.2],
];

function describe(i: SceneInfo) {
  if (i.remain < 1) {
    let h = 0;
    while (h < 24 && remainAfterMelt(h) > i.remain) h += 0.25;
    return `녹은 지 약 ${Math.round(h)}시간`;
  }
  if (i.depth < 0.05) return i.snowing ? '눈이 내리기 시작' : '눈 없음';
  const h = Math.round(hoursForDepth(i.depth));
  return `${h < 24 ? '전날' : '당일'} ${h < 24 ? h : h - 24}시 무렵${i.snowing ? '' : ' · 눈 그침'}`;
}

function HomeTab({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const scene = useRef<HomeScene | null>(null);
  const seekBar = useRef<HTMLInputElement>(null);
  const depthBar = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const perf = useRef<HTMLSpanElement>(null);
  const scenario = useRef<Scenario | null>(null);
  const [level, setLevel] = useState<SnowLevel>('normal');
  const [mode, setMode] = useState('live');
  const [playing, setPlaying] = useState(true);
  const [snowing, setSnowing] = useState(true);
  const [tune, setTune] = useState<SnowTuning>(DEFAULT_TUNING);
  const [drops, setDrops] = useState(true);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // 카드 등장 모션(최대 0.75초)이 끝난 뒤 위치를 잰다
    let off = false;
    void Promise.all([new Promise((r) => setTimeout(r, 850)), SnowGL.warm()]).then(() => {
      if (off) return;
      const s = new HomeScene(main.current!, wrap.current!);
      scene.current = s;
      window.__winter = { home: s };
      s.live(SNOWY(3));
      s.start();
      let shown = true;
      s.onInfo = (i) => {
        if (status.current) status.current.textContent = `${i.depth.toFixed(1)}px · ${scenario.current && i.duration ? scenarioLabel(scenario.current, i.t) : describe(i)}`;
        if (perf.current) perf.current.textContent = `초당 ${Math.round(i.fps)}장${i.low ? ' · 절약 모드' : ''}`;
        if (seekBar.current) { seekBar.current.max = String(i.duration || 1); seekBar.current.disabled = !i.duration; if (document.activeElement !== seekBar.current || i.playing) seekBar.current.value = String(i.t); }
        if (depthBar.current && document.activeElement !== depthBar.current) depthBar.current.value = String(i.depth);
        if (i.snowing !== shown) { shown = i.snowing; setSnowing(i.snowing); }
      };
    });
    return () => { off = true; scene.current?.dispose(); scene.current = null; };
  }, []);

  const run = useCallback((k: string) => {
    const s = scene.current;
    if (!s) return;
    scenario.current = SCENARIOS.find((x) => x.id === k) ?? null;
    const script = scenario.current ? scenarioScript(scenario.current) : PLAYS.find((p) => p[0] === k)?.[2] ?? null;
    if (script) s.play(script);
    else s.live(SNOWY(s.current.remain < 1 || s.current.depth < 0.5 ? 3 : s.current.depth));
    setMode(k);
    setPlaying(true);
    if (window.innerWidth < 1024) setOpen(false);
  }, []);
  const go = (to: SnowState, sec = 2.2) => {
    const s = scene.current;
    if (!s) return;
    scenario.current = null;
    // 이전 시각으로 돌아갈 때는 녹는 연출 없이 그때 모습으로
    if (to.remain >= 1 && !to.peak && (s.current.remain < 1 || to.depth < s.current.depth)) s.live(to);
    else s.glide(to, sec);
    setMode('jump'); setPlaying(true);
  };
  const setT = (k: keyof SnowTuning, v: number) => { const n = { ...tune, [k]: v }; setTune(n); if (scene.current) scene.current.snow.tuning = n; };
  const pickLevel = (l: SnowLevel) => { setLevel(l); setSnowing(true); const s = scene.current; if (s) { s.snow.level = l; if (!s.current.snowing) s.live(SNOWY(s.current.depth), false); } };

  return (
    <div ref={wrap} className="relative">
      <SampleHome mainRef={main} />
      <Panel open={open} setOpen={setOpen}
        status={<p ref={status} data-testid="status" className="px-4 pb-2 min-h-[24px] text-[12.5px] text-stone-600 tabular-nums" />}
        bar={<><Tabs tab={tab} setTab={setTab} /><span className="flex-1" />
          <Round aria-label={playing ? '일시정지' : '재생'} data-testid="home-play" onClick={() => { const s = scene.current; if (s) { s.playing = !s.playing; setPlaying(s.playing); } }}>{playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}</Round>
          {mode !== 'live' && mode !== 'jump' && <Round aria-label="다시보기" data-testid="home-replay" onClick={() => run(mode)}><RotateCcw className="w-4 h-4" /></Round>}</>}>
        <Row title="재생">
          {PLAYS.map(([k, t]) => <Chip key={k} on={mode === k} data-testid={`play-${k}`} onClick={() => run(k)}>{t}</Chip>)}
        </Row>
        <input ref={seekBar} type="range" aria-label="재생 위치" min={0} max={1} step={0.05} defaultValue={0} disabled className="w-full accent-[#6B1724] h-8 disabled:opacity-40" onInput={(e) => scene.current?.seek(Number(e.currentTarget.value))} />
        <Row title="예보 상황별 재생 (1초에 5시간)">
          {SCENARIOS.map((s) => <Chip key={s.id} on={mode === s.id} data-testid={`scn-${s.id}`} onClick={() => run(s.id)}>{s.label}</Chip>)}
        </Row>
        {SCENARIOS.some((s) => s.id === mode) && <p data-testid="scn-note" className="text-[13px] leading-relaxed text-stone-600">{SCENARIOS.find((s) => s.id === mode)!.note}</p>}
        <Row title="눈의 세기">
          {([['light', '약한 눈'], ['normal', '일반적인 눈'], ['heavy', '풍성한 함박눈']] as const).map(([k, t]) => <Chip key={k} on={snowing && level === k} data-testid={`level-${k}`} onClick={() => pickLevel(k)}>{t}</Chip>)}
          <Chip on={!snowing} data-testid="level-off" onClick={() => { scenario.current = null; scene.current?.setSnowing(false); setSnowing(false); }}>그침</Chip>
        </Row>
        <label className="block"><span className="text-[12.5px] text-stone-500">적설량 0~18px</span>
          <input ref={depthBar} type="range" data-testid="depth" min={0} max={18} step={0.1} defaultValue={3} className="w-full accent-[#6B1724] h-8" onInput={(e) => { scenario.current = null; scene.current?.setDepth(Number(e.currentTarget.value)); setMode('live'); setPlaying(true); }} /></label>
        <Row title="눈 오기 전날로 이동">
          {[0, 6, 12, 18].map((h) => <Chip key={h} data-testid={`eve-${h}`} onClick={() => go(SNOWY(depthAfterSnow(h)))}>{h}시</Chip>)}
        </Row>
        <Row title="눈 오는 날로 이동">
          {[0, 6, 12, 18, 24].map((h) => <Chip key={h} data-testid={`day-${h}`} onClick={() => go(SNOWY(depthAfterSnow(24 + h)))}>{h}시</Chip>)}
          <Chip data-testid="reopen" onClick={() => { const c = scene.current?.current; if (c) go(SNOWY(addSnow(c.depth, 12))); }}>12시간 뒤 다시 열기</Chip>
        </Row>
        <Row title="녹기 시작한 뒤로 이동">
          {[6, 12, 18, 24].map((h) => <Chip key={h} data-testid={`melt-${h}`} onClick={() => go(MELTED(h), 3)}>{h === 24 ? '완전히 녹음' : `${h}시간`}</Chip>)}
          <Chip data-testid="resnow" onClick={() => { const s = scene.current; if (!s) return; const c = s.current.remain < 1 ? s.current : MELTED(12); if (s.current.remain >= 1) s.live(c); go({ depth: Math.min(18, c.depth + 9), remain: 1, snowing: true, peak: 18 }, 6); }}>녹는 중 다시 눈</Chip>
        </Row>
        <div className="space-y-1">
          <div className="flex items-center justify-between"><p className="text-[12.5px] text-stone-500">눈송이 조절</p>
            <button type="button" className="min-h-[36px] px-2 text-[13px] text-[#6B1724] underline underline-offset-4" onClick={() => { setTune(DEFAULT_TUNING); if (scene.current) scene.current.snow.tuning = { ...DEFAULT_TUNING }; }}>기본값으로</button></div>
          {SLIDERS.map(([k, t, lo, hi]) => (
            <label key={k} className="grid grid-cols-[76px_1fr_44px] items-center gap-2 text-[13px]"><span>{t}</span>
              <input type="range" data-testid={`tune-${k}`} min={lo} max={hi} step={0.05} value={tune[k]} onChange={(e) => setT(k, Number(e.target.value))} className="w-full accent-[#6B1724] h-8" />
              <span className="text-right text-stone-500 tabular-nums">{Math.round(tune[k] * 100)}%</span></label>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2"><Chip on={drops} onClick={() => { setDrops(!drops); if (scene.current) scene.current.drops = !drops; }}>가장자리 눈덩이 떨어짐</Chip><span ref={perf} data-testid="perf" className="text-[12px] text-stone-500" /></div>
      </Panel>
    </div>
  );
}

export default function WinterLab({ iconSrc }: { iconSrc: string }) {
  const [tab, setTab] = useState<Tab>('splash');
  return tab === 'splash' ? <SplashTab iconSrc={iconSrc} tab={tab} setTab={setTab} /> : <HomeTab tab={tab} setTab={setTab} />;
}
