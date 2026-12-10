'use client';

/**
 * [프리뷰 전용] 실제 앱과 같은 MemoryJarCanvas(구슬 모드) 위에서 시나리오 · 애니메이션 · 튜닝 · 성능을 점검하는 화면
 * - 데이터: 가상 커플 지우/하린 (scenarios.ts), 사진: 실제 사진 13장 (realPhotos.ts, same-origin · Unsplash License)
 * - 운영 Firebase 미사용
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MemoryJarCanvas, type MemoryJarCanvasHandle, type OrbCanvasDebug, type OrbCanvasOptions } from '@/features/memory-jar-3d/MemoryJarCanvas';
import type { WaxPieceData } from '@/features/memory-jar-3d/types';
import type { OrbJarController } from '@/features/memory-orbs/OrbJarController';
import { QUALITY_TIERS } from '@/features/memory-orbs/quality';
import { ORB_DESIGNS, TUNING_SLIDERS, tuningOf, type OrbDesignId, type OrbTuning } from '@/features/memory-orbs/designs';
import { PHOTO_MODE_LABEL, type PhotoMode } from '@/features/memory-orbs/render/HeroOrb';
import type { OrbBackdrop } from '@/features/memory-orbs/render/orbMaterial';
import { resetLedger } from '@/features/memory-orbs/birthLedger';
import { renderSamplePhoto } from './samplePhotos';
import { previewThumbResolver } from './realPhotos';
import { SCENARIOS, buildScenario, monthLabel, toPieces, type ScenarioId } from './scenarios';
import { Chip, Row } from './ui';

declare global {
  interface Window {
    __orbJar?: {
      ctrl: OrbJarController | null;
      debug: OrbCanvasDebug | null;
      shake: () => boolean;
      pieces: WaxPieceData[];
    } | null;
  }
}

const TESTS = [
  { id: 'pick', label: '기억 하나 꺼내보기' },
  { id: 'birth', label: '탄생 다시 보기' },
  { id: 'ledger', label: '장부 초기화 · 재진입' },
  { id: 'shake', label: '병 흔들기' },
  { id: 'rapid', label: '연속 탭 ×6' },
  { id: 'midclose', label: '열다가 닫기' },
  { id: 'remount', label: '재진입 시간 측정' },
] as const;
type TestId = (typeof TESTS)[number]['id'];

const PRESET_KEY = 'warmth_orb_tuning_presets';
type Presets = Record<string, { design: OrbDesignId; tuning: OrbTuning }>;

function loadPresets(): Presets {
  try {
    return JSON.parse(localStorage.getItem(PRESET_KEY) || '{}') as Presets;
  } catch {
    return {};
  }
}

const photoCanvasCache = new Map<string, HTMLCanvasElement | null>();
function samplePhotoResolver(url: string) {
  if (!url.startsWith('sample:')) return null;
  const id = url.slice(7);
  if (!photoCanvasCache.has(id)) photoCanvasCache.set(id, renderSamplePhoto(id, 1024));
  return photoCanvasCache.get(id) ?? null;
}

/** 시험용 무작위 구슬 번호 (렌더 밖에서만 호출) */
function randomIndex(c: OrbJarController | null | undefined) {
  if (!c || !c.records.length) return -1;
  return Math.floor(Math.random() * c.records.length);
}

function readQuery() {
  if (typeof window === 'undefined') return new URLSearchParams();
  return new URLSearchParams(window.location.search);
}

interface Props {
  design: OrbDesignId;
  tunings: Record<OrbDesignId, OrbTuning>;
  onTuning: (design: OrbDesignId, t: OrbTuning) => void;
  backdrop: OrbBackdrop;
}

export default function JarView({ design, tunings, onTuning, backdrop }: Props) {
  const [q] = useState(readQuery);
  const [scenario, setScenario] = useState<ScenarioId>(() => (SCENARIOS.some((s) => s.id === q.get('scenario')) ? (q.get('scenario') as ScenarioId) : 'thirty'));
  const [nowMs] = useState(() => (q.get('now') ? Number(q.get('now')) : Date.now()));
  const diaries = useMemo(() => buildScenario(scenario, nowMs), [scenario, nowMs]);
  const months = useMemo(() => Array.from(new Set(diaries.map((d) => d.monthKey))).sort(), [diaries]);
  const [monthIdx, setMonthIdx] = useState(-1); // -1 = 최신 달
  const curMonth = months.length ? months[monthIdx < 0 ? months.length - 1 : Math.min(monthIdx, months.length - 1)] : null;
  const isLatest = !curMonth || curMonth === months[months.length - 1];
  const pieces = useMemo(() => toPieces(diaries.filter((d) => d.monthKey === curMonth)), [diaries, curMonth]);

  const [speed, setSpeed] = useState(() => Number(q.get('speed')) || 1);
  const [photoMode, setPhotoMode] = useState<PhotoMode>(() => (['A', 'B', 'C', 'D'].includes(q.get('photo') ?? '') ? (q.get('photo') as PhotoMode) : 'A'));
  const [reduced, setReduced] = useState<boolean | undefined>(() => (q.get('reduced') === '1' ? true : undefined));
  const [legacy, setLegacy] = useState(() => q.get('legacy') === '1');
  const [forceTier, setForceTier] = useState<number | null>(() => (q.get('tier') ? Number(q.get('tier')) : null));
  const [autoBirth, setAutoBirth] = useState(() => q.get('birth') !== '0');
  const [panel, setPanel] = useState<'none' | 'tests' | 'tuning'>(() => (q.get('ui') === '0' ? 'none' : 'tests'));
  const [showHud, setShowHud] = useState(() => q.get('hud') !== '0');
  const [mountKey, setMountKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const scope = `preview-${scenario}`;
  const canvasRef = useRef<MemoryJarCanvasHandle>(null);
  const ctrlRef = useRef<OrbJarController | null>(null);
  const debugRef = useRef<OrbCanvasDebug | null>(null);
  const tuning = tunings[design];

  // 첫 진입에서는 탄생 장부를 비워 두어 '마지막 기록' 탄생 연출이 보이도록 (birth=0 이면 생략)
  useState(() => {
    if (typeof window !== 'undefined' && q.get('fresh') === '1') resetLedger(`preview-${scenario}`);
    return 0;
  });

  const onController = useCallback((c: OrbJarController | null, d: OrbCanvasDebug | null) => {
    ctrlRef.current = c;
    debugRef.current = d;
  }, []);

  const orb = useMemo<OrbCanvasOptions>(
    () => ({ tuning, backdrop, photoMode, speed, reducedMotion: reduced, scope, photoResolver: samplePhotoResolver, thumbResolver: previewThumbResolver, legacyMarble: legacy, forceTier, autoBirth, onController }),
    [tuning, backdrop, photoMode, speed, reduced, scope, legacy, forceTier, autoBirth, onController]
  );
  const options = useMemo(() => ({ autoRotate: false, enableSunlightParticles: false, enableGyroscope: false, isCorkOpen: isLatest, itemStyle: 'marble' as const }), [isLatest]);

  useEffect(() => {
    window.__orbJar = {
      get ctrl() {
        return ctrlRef.current;
      },
      get debug() {
        return debugRef.current;
      },
      shake: () => canvasRef.current?.shake() ?? false,
      pieces,
    };
    return () => {
      window.__orbJar = null;
    };
  }, [pieces]);

  const flash = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast((t) => (t === m ? null : t)), 2200);
  };

  // ── 애니메이션 시험 ──
  const runTest = (id: TestId) => {
    const c = ctrlRef.current;
    switch (id) {
      case 'pick':
        if (!debugRef.current?.pickRandom()) flash('꺼낼 수 있는 기억이 없어요');
        break;
      case 'birth': {
        const last = pieces[pieces.length - 1];
        if (!last || !debugRef.current?.startBirth(last.id)) flash('탄생 연출을 시작할 수 없어요');
        break;
      }
      case 'ledger':
        resetLedger(scope);
        setMountKey((k) => k + 1);
        break;
      case 'shake':
        canvasRef.current?.shake();
        break;
      case 'rapid':
        for (let k = 0; k < 6; k++) window.setTimeout(() => ctrlRef.current?.select(randomIndex(ctrlRef.current)), k * 70);
        break;
      case 'midclose':
        c?.select(randomIndex(c));
        window.setTimeout(() => ctrlRef.current?.close(), 380 / speed);
        break;
      case 'remount':
        setMountKey((k) => k + 1);
        break;
    }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="shrink-0 px-3 pb-1 space-y-1.5">
        <div className="flex gap-1.5 overflow-x-auto whitespace-nowrap -mx-3 px-3 pb-0.5 [scrollbar-width:none]">
          {SCENARIOS.map((s) => (
            <Chip
              key={s.id}
              testId={`scn-${s.id}`}
              on={scenario === s.id}
              onClick={() => {
                setScenario(s.id);
                setMonthIdx(-1);
              }}
            >
              {s.label}
            </Chip>
          ))}
        </div>
        {SCENARIOS.find((s) => s.id === scenario)?.note && <p className="text-[10.5px] text-stone-500">{SCENARIOS.find((s) => s.id === scenario)?.note}</p>}
        {months.length > 1 && (
          <div className="flex items-center gap-2 text-[12px]">
            <button type="button" data-testid="month-prev" className="px-2 py-0.5 rounded-full bg-white/85 border border-stone-200 disabled:opacity-40" disabled={curMonth === months[0]} onClick={() => setMonthIdx(Math.max(0, months.indexOf(curMonth!) - 1))}>
              ‹
            </button>
            <span className={`font-serif-warm font-bold ${backdrop === 'night' ? 'text-amber-100' : 'text-[#6B1724]'}`}>{curMonth ? monthLabel(curMonth) : ''}</span>
            <button type="button" data-testid="month-next" className="px-2 py-0.5 rounded-full bg-white/85 border border-stone-200 disabled:opacity-40" disabled={isLatest} onClick={() => setMonthIdx(months.indexOf(curMonth!) + 1)}>
              ›
            </button>
            <span className="text-stone-500 text-[11px]">{pieces.length}개 · {isLatest ? '이번 달 (마개 열림)' : '지난 달 (마개 닫힘)'}</span>
          </div>
        )}
      </div>

      <div className="relative flex-1 min-h-[420px]">
        {pieces.length === 0 ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
            <div className="w-full max-w-[260px] h-[300px] relative opacity-50 grayscale-[0.15]">
              <MemoryJarCanvas key={`empty-${mountKey}`} pieces={[]} options={options} orb={orb} showHint={false} showSunlightBadge={false} />
            </div>
            <div className="p-4 rounded-2xl bg-white/80 border border-stone-200/80 max-w-xs text-center">
              <p className="font-serif-warm font-bold text-sm text-stone-800">아직 병에 담긴 온기가 없습니다</p>
              <p className="text-xs text-stone-500 mt-1">첫 교환일기를 쓰면 첫 번째 기억구슬이 태어나요.</p>
            </div>
          </div>
        ) : (
          <MemoryJarCanvas
            key={`${scenario}-${curMonth}-${mountKey}`}
            ref={canvasRef}
            pieces={pieces}
            options={options}
            orb={orb}
            showHint={false}
            showSunlightBadge={false}
            showInternalShakeButton={false}
            onOpenDiaryPiece={(p) => flash(`(프리뷰) 일기 펼치기 — ${p.title}`)}
          />
        )}
        {showHud && <PerfHud ctrlRef={ctrlRef} debugRef={debugRef} night={backdrop === 'night'} />}
        {toast && (
          <div className="absolute left-1/2 -translate-x-1/2 bottom-4 px-3 py-1.5 rounded-full bg-stone-900/80 text-amber-50 text-[11.5px] pointer-events-none" data-testid="toast">
            {toast}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-stone-200/70 bg-white/80 backdrop-blur-sm text-[11px]">
        <div className="flex items-center gap-1.5 px-3 py-1.5">
          <Chip on={panel === 'tests'} testId="panel-tests" onClick={() => setPanel((p) => (p === 'tests' ? 'none' : 'tests'))}>
            시험 · 옵션
          </Chip>
          <Chip on={panel === 'tuning'} testId="panel-tuning" onClick={() => setPanel((p) => (p === 'tuning' ? 'none' : 'tuning'))}>
            튜닝 ({design})
          </Chip>
          <Chip on={showHud} testId="hud-toggle" onClick={() => setShowHud((v) => !v)}>
            HUD
          </Chip>
        </div>
        {panel === 'tests' && (
          <div className="px-3 pb-2 space-y-1.5 max-h-[34vh] overflow-y-auto">
            <Row>
              {TESTS.map((t) => (
                <Chip key={t.id} testId={`test-${t.id}`} on={false} onClick={() => runTest(t.id)}>
                  {t.label}
                </Chip>
              ))}
            </Row>
            <Row>
              <span className="text-stone-500">속도</span>
              {[0.25, 0.5, 1].map((s) => (
                <Chip key={s} testId={`speed-${s}`} on={speed === s} onClick={() => setSpeed(s)}>
                  {s}x
                </Chip>
              ))}
              <span className="text-stone-500 ml-2">사진</span>
              {(['A', 'B', 'C', 'D'] as PhotoMode[]).map((m) => (
                <Chip key={m} testId={`photo-${m}`} on={photoMode === m} onClick={() => setPhotoMode(m)}>
                  {m} {PHOTO_MODE_LABEL[m]}
                </Chip>
              ))}
            </Row>
            <Row>
              <Chip testId="reduced" on={reduced === true} onClick={() => setReduced((v) => (v ? undefined : true))}>
                동작 줄이기 {reduced ? '켬' : 'OS'}
              </Chip>
              <Chip testId="autobirth" on={autoBirth} onClick={() => setAutoBirth((v) => !v)}>
                자동 탄생 연출
              </Chip>
              <Chip testId="legacy" on={legacy} onClick={() => setLegacy((v) => !v)}>
                기존 구슬 비교
              </Chip>
              <span className="text-stone-500 ml-2">품질</span>
              <Chip on={forceTier === null} onClick={() => setForceTier(null)}>
                자동
              </Chip>
              {QUALITY_TIERS.map((t, i) => (
                <Chip key={t.name} testId={`tier-${i}`} on={forceTier === i} onClick={() => setForceTier(i)}>
                  {t.name}
                </Chip>
              ))}
            </Row>
          </div>
        )}
        {panel === 'tuning' && <TuningPanel design={design} tuning={tuning} onChange={(t) => onTuning(design, t)} />}
      </div>
    </div>
  );
}

function TuningPanel({ design, tuning, onChange }: { design: OrbDesignId; tuning: OrbTuning; onChange: (t: OrbTuning) => void }) {
  const [presets, setPresets] = useState<Presets>(loadPresets);
  const [name, setName] = useState('');
  const [exported, setExported] = useState<string | null>(null);
  const save = () => {
    const key = name.trim() || `${design}-${new Date().toISOString().slice(5, 16).replace('T', ' ')}`;
    const next = { ...presets, [key]: { design, tuning } };
    localStorage.setItem(PRESET_KEY, JSON.stringify(next));
    setPresets(next);
    setName('');
  };
  const remove = (k: string) => {
    const next = { ...presets };
    delete next[k];
    localStorage.setItem(PRESET_KEY, JSON.stringify(next));
    setPresets(next);
  };
  return (
    <div className="px-3 pb-2 max-h-[40vh] overflow-y-auto space-y-2">
      <p className="text-stone-500">{ORB_DESIGNS[design].name} — 값은 실시간 반영 (갤러리와 공유)</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
        {TUNING_SLIDERS.map((s) => (
          <label key={s.key} className="flex items-center gap-2">
            <span className="w-24 shrink-0 text-stone-600">{s.label}</span>
            <input
              type="range"
              min={s.min}
              max={s.max}
              step={s.step}
              value={tuning[s.key]}
              data-testid={`tune-${s.key}`}
              onChange={(e) => onChange({ ...tuning, [s.key]: Number(e.target.value) })}
              className="flex-1 accent-[#6B1724]"
            />
            <span className="w-10 text-right tabular-nums text-stone-700">{tuning[s.key].toFixed(2)}</span>
          </label>
        ))}
      </div>
      <Row>
        <Chip on={false} onClick={() => onChange(tuningOf(design))}>
          기본값으로
        </Chip>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="프리셋 이름" className="px-2 py-1 rounded-full border border-stone-300 bg-white text-[11px] w-28" />
        <Chip on={false} onClick={save}>
          저장
        </Chip>
        <Chip
          on={false}
          onClick={() => {
            const json = JSON.stringify({ design, tuning }, null, 1);
            setExported(json);
            navigator.clipboard?.writeText(json).catch(() => {});
          }}
        >
          내보내기
        </Chip>
      </Row>
      {Object.keys(presets).length > 0 && (
        <Row>
          {Object.entries(presets).map(([k, p]) => (
            <span key={k} className="inline-flex items-center rounded-full border border-stone-300 bg-white">
              <button type="button" className="px-2 py-1" onClick={() => p.design === design && onChange({ ...tuningOf(design), ...p.tuning })} title={p.design !== design ? `${p.design} 디자인용 프리셋` : undefined}>
                {k} <span className="text-stone-400">({p.design})</span>
              </button>
              <button type="button" className="pr-2 text-stone-400" onClick={() => remove(k)} aria-label={`${k} 삭제`}>
                ×
              </button>
            </span>
          ))}
        </Row>
      )}
      {exported && <textarea readOnly value={exported} className="w-full h-20 text-[10px] font-mono p-1 border border-stone-300 rounded" />}
    </div>
  );
}

function PerfHud({ ctrlRef, debugRef, night }: { ctrlRef: React.RefObject<OrbJarController | null>; debugRef: React.RefObject<OrbCanvasDebug | null>; night: boolean }) {
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    const id = window.setInterval(() => {
      const d = debugRef.current;
      const c = ctrlRef.current;
      if (!d) {
        setLines(['(구슬 컨트롤러 없음)']);
        return;
      }
      const info = d.renderer.info;
      const st = c?.stats();
      const tier = QUALITY_TIERS[d.quality.tier];
      const mb = st ? (st.photoBytes / 1048576).toFixed(1) : '0';
      setLines([
        `${d.perf.fps.toFixed(0)} fps · ${d.perf.frameMs.toFixed(1)} ms`,
        `draw ${info.render.calls} · tri ${(info.render.triangles / 1000).toFixed(1)}k`,
        `geo ${info.memory.geometries} · tex ${info.memory.textures} · 사진 ${st?.photoTextures ?? 0}장 ${mb}MB`,
        `구슬 ${st?.orbs ?? 0} · 물리 활성 ${st?.physicsActive ?? 0}`,
        `DPR ${d.renderer.getPixelRatio().toFixed(2)} · 품질 ${tier?.name}${d.quality.locked ? ' (고정)' : ''}`,
        `첫 프레임 ${d.perf.firstFrameMs != null ? `${Math.round(d.perf.firstFrameMs)} ms` : '—'} · 선택 준비 ${st?.selectReadyMs != null ? `${Math.round(st.selectReadyMs)} ms` : '—'}`,
        `long task ${d.perf.longTasks} (${Math.round(d.perf.longTaskMs)} ms) · ${st?.phase ?? ''}`,
      ]);
    }, 500);
    return () => window.clearInterval(id);
  }, [ctrlRef, debugRef]);
  return (
    <div
      data-testid="perf-hud"
      className={`absolute right-2 top-2 px-2 py-1.5 rounded-lg text-[10px] leading-[1.45] font-mono pointer-events-none ${night ? 'bg-black/45 text-amber-50/90' : 'bg-white/70 text-stone-700 border border-stone-200/70'}`}
    >
      {lines.map((l, i) => (
        <div key={i}>{l}</div>
      ))}
    </div>
  );
}
