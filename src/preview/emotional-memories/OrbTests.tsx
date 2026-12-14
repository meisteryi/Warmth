'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MemoryJarCanvas, type MemoryJarCanvasHandle, type OrbCanvasDebug } from '@/features/memory-jar-3d/MemoryJarCanvas';
import type { OrbJarController } from '@/features/memory-orbs/OrbJarController';
import { assignedOrbVariant } from '@/features/memory-orbs/variant';
import { renderIntensities } from '@/features/emotional-memories/intensities';
import EmotionFlow from './EmotionFlow';
import { EMOTIONS, normalizeEmotions, type EmotionId, type EmotionWeight } from '@/features/emotional-memories/emotions';
import { renderSamplePhoto } from '@/preview/memory-orbs/samplePhotos';
import { emotionIds, emotionLabel, photoIds, previewPiece, records, requiredCases, states, type PreviewRecord, type PreviewStatus } from './orbData';
import { fixedSeed, type OrbSample, type RenderStyle } from './OrbGallery';

const OrbGallery = dynamic(() => import('./OrbGallery'), { ssr: false });
const variants = { nebula: 'A · Deep Nebula', ribbon: 'B · Aurora Silk', living: 'C · Living Memory', before: 'Before', c3: 'C3' } as const;
const modes = { jar: '수집병', single: '단일 감정', mixed: '복합 감정', abc: 'A/B/C 비교', compare: 'C3 비교', lab: '실험실', distribution: '분포 비교', analysis: '감정 분석', history: '과거 일기' } as const;
type Mode = keyof typeof modes;
const debugViews = ['최종 합성', '감정 색상 필드', '공간 마스크', '내부 밀도', '성운', '리본', '발광', '투과', '반사', '별가루', '사진', '톤 매핑 이전'];
const stateNames = ['분석 완료', '분석 대기', '분석 실패', '분석 비활성화', '기존 도장', '봉인된 상대 일기'];
const photoNames = ['한강 노을', '인물', '라떼', '벚꽃'];
const jarOptions = { itemStyle: 'marble', isCorkOpen: true, soundEnabled: false } as const;
const loadedPhotos = new Map<string, HTMLCanvasElement | null>();
const defaultCase = 12;

function photoResolver(url: string) {
  if (!url.startsWith('sample:')) return null;
  if (!loadedPhotos.has(url)) loadedPhotos.set(url, renderSamplePhoto(url.slice(7), 512));
  return loadedPhotos.get(url) ?? null;
}

function initialMode(): Mode {
  const requested = new URLSearchParams(window.location.search).get('mode');
  return requested && Object.hasOwn(modes, requested) ? requested as Mode : 'jar';
}

export default function OrbTests() {
  const [mode, setMode] = useState(initialMode);
  const [count, setCount] = useState(60);
  const [style, setStyle] = useState<RenderStyle>('living');
  const [jarStyle, setJarStyle] = useState<RenderStyle | 'mixed'>('mixed');
  const [weightInput, setWeightInput] = useState<EmotionWeight[]>(requiredCases[defaultCase]);
  const [chosen, setChosen] = useState(String(defaultCase));
  const [comparisonSingle, setComparisonSingle] = useState('');
  const [distribution, setDistribution] = useState('weights');
  const [photo, setPhoto] = useState('sunset-river');
  const [status, setStatus] = useState<PreviewStatus>('completed');
  const [low, setLow] = useState(false);
  const [metrics, setMetrics] = useState('');
  const [seed, setSeed] = useState(fixedSeed);
  const [debugView, setDebugView] = useState(0);
  const [record, setRecord] = useState<PreviewRecord>();
  const canvas = useRef<MemoryJarCanvasHandle>(null);
  const controller = useRef<OrbJarController | null>(null);
  const debug = useRef<OrbCanvasDebug | null>(null);
  const onController = useCallback((next: OrbJarController | null, info: OrbCanvasDebug | null) => {
    controller.current = next;
    debug.current = info;
  }, []);
  useEffect(() => {
    if (mode !== 'jar') return;
    const timer = window.setInterval(() => {
      const info = debug.current;
      if (!info) return;
      setMetrics(`${info.perf.fps.toFixed(0)} FPS · ${info.perf.frameMs.toFixed(1)} ms · 드로콜 ${info.renderer.info.render.calls} · 텍스처 ${info.renderer.info.memory.textures} · 첫 프레임 ${info.perf.firstFrameMs?.toFixed(0) ?? '–'} ms`);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mode]);

  const weights = useMemo(() => normalizeEmotions(weightInput) ?? [], [weightInput]);
  const pieces = useMemo(() => {
    const list = records.slice(0, count);
    return list.map((item) => previewPiece(item, jarStyle, !!photo, status));
  }, [count, jarStyle, photo, status]);
  const orb = useMemo(() => ({
    scope: 'emotional-memories-preview', autoBirth: false, onController, photoResolver,
    forceTier: low ? 4 : undefined,
  }), [onController, low]);

  const samples = useMemo<OrbSample[]>(() => {
    const make = (key: string, label: string, sampleWeights = weights, candidate = style, sampleSeed = seed): OrbSample =>
      ({ key, label, seed: sampleSeed, weights: sampleWeights, style: candidate });
    if (mode === 'single') return emotionIds.map((id) => make(id, EMOTIONS[id][0], [{ id, weight: 1 }]));
    if (mode === 'mixed') return requiredCases.map((row, index) => make(String(index), emotionLabel(row), row));
    if (mode === 'abc') return (['nebula', 'ribbon', 'living'] as const).map((candidate) => make(candidate, variants[candidate], weights, candidate));
    if (mode === 'compare') {
      const row = comparisonSingle ? [{ id: comparisonSingle as EmotionId, weight: 1 }] : weights;
      return (['c3', 'before', 'living'] as const).map((candidate) => ({
        ...make(candidate, candidate === 'living' ? 'After' : variants[candidate], row, candidate), matchPalette: !!comparisonSingle && candidate !== 'before',
      }));
    }
    if (mode === 'distribution') {
      if (distribution === 'seed') return [0, 1, 2, 3].map((i) => make(String(i), `seed ${i + 1}`, weights, style, `${seed}-${i}`));
      if (distribution === 'emotions') return [0, 1, 2, 3].map((i) => {
        const row = weights.map(({ weight }, j) => ({ id: emotionIds[i * 4 + j], weight }));
        return make(String(i), emotionLabel(row), row);
      });
      return [.5, .6, .7, .9].map((w) => {
        const first = weights[0]?.id ?? 'love';
        const second = weights[1]?.id ?? (first === 'sadness' ? 'happiness' : 'sadness');
        return make(String(w), `${w * 100} : ${Math.round((1 - w) * 100)}`, [{ id: first, weight: w }, { id: second, weight: 1 - w }]);
      });
    }
    return [{ ...make('lab', emotionLabel(weights)), debug: debugView }];
  }, [mode, style, weights, seed, comparisonSingle, distribution, debugView]);

  function choose(value: string) {
    setChosen(value);
    setWeightInput(requiredCases[Number(value)]);
  }
  function changeMode(next: Mode) {
    setMode(next);
    setRecord(undefined);
    const url = new URL(window.location.href);
    url.searchParams.set('mode', next);
    history.replaceState(null, '', url);
  }

  return <section className="space-y-4" data-orb-phase="2">
    <nav aria-label="기억구슬 모드" className="flex flex-wrap gap-2">
      {Object.entries(modes).map(([id, label]) => <button key={id} type="button" className={mode === id ? 'em-tab em-tab-active' : 'em-tab'}
        aria-pressed={mode === id} onClick={() => changeMode(id as Mode)}>{label}</button>)}
    </nav>
    {mode === 'analysis' || mode === 'history' ? <EmotionFlow key={mode} historical={mode === 'history'} /> : mode === 'jar' ? <>
      <div className="relative h-[min(580px,65svh)] min-h-[330px] overflow-hidden rounded-2xl border border-[#e4d6c9]">
        <MemoryJarCanvas ref={canvas} pieces={pieces} options={jarOptions} orb={orb} className="h-full w-full" showHint={false} showSunlightBadge={false}
          onOpenDiaryPiece={(piece) => { if (!piece.sealed) setRecord(records.find(({ id }) => id === piece.id)); }} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="구슬 수" value={count} onChange={(event) => setCount(Number(event.target.value))}>
          {[5, 15, 30, 60, 120, 365].map((n) => <option key={n} value={n}>{n}개</option>)}
        </select>
        <button type="button" className="em-tab" onClick={() => canvas.current?.shake()}>병 흔들기</button>
        <button type="button" className="em-tab" onClick={() => controller.current?.select(0)}>첫 구슬 확대</button>
      </div>
      <p className="text-sm text-[#79584e]">가상 일기와 가상 감정 분석 결과로 채운 수집병이에요.</p>
      {record && <article className="space-y-2 rounded-xl border border-[#dbc9b9] p-4">
        <h2 className="font-semibold">{record.title}</h2>
        <p className="text-sm">{record.author} · {record.date.toISOString().slice(0, 10)}</p>
        <p className="whitespace-pre-wrap">{record.content}</p>
        {status === 'completed' && <details className="text-sm">
          <summary>이날의 마음</summary>
          <p>{emotionLabel(renderIntensities(record.intensities))}</p>
          <p>{Object.entries(record.intensities).map(([id, intensity]) => `${EMOTIONS[id as EmotionId][0]} ${intensity}`).join(' ? ')} (독립 강도)</p>
          <p>TEST ? {variants[assignedOrbVariant(record.id)]} ? {record.id}</p>
        </details>}
        <button type="button" className="em-tab" onClick={() => setRecord(undefined)}>닫기</button>
      </article>}
      <details className="text-sm">
        <summary>감정 색상</summary>
        <div className="mt-2 flex flex-wrap gap-2">{emotionIds.map((id) => <span key={id}><span className="mr-1 inline-block size-2 rounded-full" style={{ backgroundColor: EMOTIONS[id][1] }} />{EMOTIONS[id][0]}</span>)}</div>
      </details>
    </> : <>
      {(mode === 'abc' || mode === 'compare' || mode === 'lab' || mode === 'distribution') && <label className="flex flex-wrap items-center gap-2 text-sm">
        감정 조합 <select className="min-w-0 max-w-full" aria-label="감정 조합" value={chosen} onChange={(event) => choose(event.target.value)}>
          <option value="" disabled>직접 설정</option>
          {requiredCases.map((row, i) => <option key={i} value={i}>{emotionLabel(row)}</option>)}
        </select>
      </label>}
      {mode === 'compare' && <div className="space-y-2 text-sm">
        <select aria-label="단일 감정 기준 팔레트" value={comparisonSingle} onChange={(event) => setComparisonSingle(event.target.value)}>
          <option value="">복합 감정 비교</option>
          {emotionIds.map((id) => <option key={id} value={id}>{EMOTIONS[id][0]} 팔레트</option>)}
        </select>
        <p>{comparisonSingle ? 'C3와 After에 같은 감정 팔레트를 적용했어요.' : 'C3는 기존 설렘 도장, Before와 After는 같은 감정 조합이에요.'} 같은 크기·시드·카메라·조명·시간으로 렌더링해요.</p>
      </div>}
      {mode === 'distribution' && <div className="flex flex-wrap gap-2">
        {Object.entries({ weights: '비중', emotions: '감정 종류', seed: '시드', photo: '사진' }).map(([id, label]) =>
          <button key={id} type="button" className="em-tab" aria-pressed={distribution === id} onClick={() => setDistribution(id)}>{label}</button>)}
      </div>}
      {mode === 'lab' && <div className="space-y-2">
        <div className="flex flex-wrap gap-2">{emotionIds.map((id) => {
          const active = weightInput.some((item) => item.id === id);
          return <button key={id} type="button" aria-pressed={active} className="em-tab" disabled={!active && weightInput.length === 4}
            style={{ backgroundColor: active ? EMOTIONS[id][1] : undefined }} onClick={() => {
              setChosen('');
              setWeightInput((items) => active ? items.filter((item) => item.id !== id) : [...items, { id, weight: .5 }]);
            }}>{EMOTIONS[id][0]}</button>;
        })}</div>
        <div className="grid grid-cols-2 gap-2">{weightInput.map(({ id, weight }, i) => <label key={id} className="grid min-w-0 text-sm">
          {EMOTIONS[id][0]} {Math.round((weights[i]?.weight ?? 0) * 100)}%
          <input className="w-full" type="range" min=".01" max="1" step=".01" value={weight} onChange={(event) => {
            const next = Number(event.target.value); setChosen('');
            setWeightInput((items) => items.map((item) => item.id === id ? { ...item, weight: next } : item));
          }} /></label>)}</div>
        <label className="flex flex-wrap gap-2 text-sm">일기 시드 <input className="max-w-full rounded border px-2" value={seed} onChange={(event) => setSeed(event.target.value)} /></label>
        <button type="button" className="em-tab" onClick={() => { choose(String(defaultCase)); setSeed(fixedSeed); setDebugView(0); }}>초기화</button>
      </div>}
      {mode === 'distribution' && distribution === 'photo' ?
        <div className="grid grid-cols-2 gap-2">
          <OrbGallery samples={[{ ...samples[0], label: '사진 없음' }]} photo="" /><OrbGallery samples={[{ ...samples[0], label: '사진 있음' }]} photo={photo || photoIds[0]} />
        </div> : <OrbGallery samples={samples} photo={photo} />}
    </>}
    <details className="rounded-xl border border-[#e4d6c9] p-3 text-sm">
      <summary>TEST · 렌더링 설정</summary>
      <div className="mt-3 flex flex-wrap gap-3">
        <select aria-label="표현 방식" value={mode === 'jar' ? jarStyle : style} onChange={(event) => {
          if (mode === 'jar') setJarStyle(event.target.value as RenderStyle | 'mixed');
          else setStyle(event.target.value as RenderStyle);
        }}>
          {mode === 'jar' && <option value="mixed">A/B/C 혼합</option>}
          {Object.entries(variants).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <select aria-label="사진" value={photo} onChange={(event) => setPhoto(event.target.value)}>
          <option value="">사진 없음</option>
          {photoIds.map((id, i) => <option key={id} value={id}>{photoNames[i]}</option>)}
        </select>
        {mode === 'jar' && <>
          <select aria-label="분석 상태" value={status} onChange={(event) => { setStatus(event.target.value as PreviewStatus); setRecord(undefined); }}>
            {states.map((id, i) => <option key={id} value={id}>{stateNames[i]}</option>)}
          </select>
          <label><input type="checkbox" checked={low} onChange={(event) => setLow(event.target.checked)} /> 저사양</label>
        </>}
        {mode === 'lab' && <select aria-label="디버그 뷰" value={debugView} onChange={(event) => setDebugView(Number(event.target.value))}>
          {debugViews.map((label, i) => <option key={i} value={i}>{label}</option>)}
        </select>}
      </div>
      {mode === 'jar' && jarStyle === 'mixed' && status === 'completed' && <p>
        {(['nebula', 'ribbon', 'living'] as const).map((variant, index) =>
          `${'ABC'[index]} ${pieces.filter((piece) => piece.emotions?.length && assignedOrbVariant(piece.id) === variant).length}`).join(' ? ')}
      </p>}
      {mode === 'jar' && <p className="mt-2 text-[#79584e]">{metrics || '성능 측정 대기 중'}</p>}
    </details>
  </section>;
}
