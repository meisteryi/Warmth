'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MemoryJarCanvas, type MemoryJarCanvasHandle, type OrbCanvasDebug } from '@/features/memory-jar-3d/MemoryJarCanvas';
import type { WaxPieceData } from '@/features/memory-jar-3d/types';
import type { OrbJarController } from '@/features/memory-orbs/OrbJarController';
import { EMOTIONS, normalizeEmotions, type EmotionId, type EmotionStyle, type EmotionWeight } from '@/features/emotional-memories/emotions';
import { renderSamplePhoto } from '@/preview/memory-orbs/samplePhotos';

const combinations: EmotionId[][] = [
  ['tired', 'gratitude', 'relief'], ['happiness', 'love'], ['love', 'longing'],
  ['sadness', 'love'], ['flutter', 'anxiety', 'anticipation'], ['happiness', 'sadness'],
  ['serenity', 'loneliness'], ['anger', 'sadness'], ['anger', 'love', 'relief'],
  ['gratitude', 'moved', 'love'], ['joy', 'pride', 'anticipation'],
  ['love', 'serenity'], ['anticipation', 'anxiety'], ['tired', 'gratitude', 'relief', 'love'],
];
const ids = Object.keys(EMOTIONS) as EmotionId[];
const presets = [...combinations, ...ids.map((id) => [id])];
const styles = { c3: '기존 C3', nebula: 'A · Nebula', ribbon: 'B · Ribbon', living: 'C · Living Memory' } as const;
const options = { itemStyle: 'marble', isCorkOpen: true, soundEnabled: false } as const;
let sample: HTMLCanvasElement | null = null;
function photoResolver(url: string) {
  if (url !== 'sample:sunset-river') return null;
  return sample ??= renderSamplePhoto('sunset-river', 384);
}

export default function OrbTests() {
  const [count, setCount] = useState(5);
  const [style, setStyle] = useState<keyof typeof styles>('living');
  const [weights, setWeights] = useState<EmotionWeight[]>([{ id: 'tired', weight: 0.4 }, { id: 'gratitude', weight: 0.35 }, { id: 'relief', weight: 0.25 }]);
  const [status, setStatus] = useState('completed');
  const [photo, setPhoto] = useState(true);
  const [metrics, setMetrics] = useState('');
  const canvas = useRef<MemoryJarCanvasHandle>(null);
  const controller = useRef<OrbJarController | null>(null);
  const debug = useRef<OrbCanvasDebug | null>(null);
  const onController = useCallback((next: OrbJarController | null, info: OrbCanvasDebug | null) => {
    controller.current = next;
    debug.current = info;
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const info = debug.current;
      if (!info) return;
      setMetrics(`${info.perf.fps.toFixed(0)} FPS · ${info.perf.frameMs.toFixed(1)} ms · 드로콜 ${info.renderer.info.render.calls} · 텍스처 ${info.renderer.info.memory.textures} · 첫 프레임 ${info.perf.firstFrameMs?.toFixed(0) ?? '–'} ms`);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  const normalized = normalizeEmotions(weights) ?? [];
  const pieces = useMemo<WaxPieceData[]>(() => Array.from({ length: count }, (_, index) => ({
    id: `emotion-preview-${index}`,
    color: '#6B1724', label: '버건디', title: status === 'sealed' ? '' : '비가 그친 저녁',
    date: '2026.12.12', authorName: '하린', shapeType: 'SEAL_COIN', size: 1,
    photoUrl: photo && status !== 'sealed' ? 'sample:sunset-river' : undefined,
    sealed: status === 'sealed',
    emotions: style !== 'c3' && status === 'completed' ? normalizeEmotions(weights) ?? undefined : undefined,
    emotionStyle: style === 'c3' ? undefined : style as EmotionStyle,
  })), [count, style, status, photo, weights]);
  const orb = useMemo(() => ({ scope: 'emotional-memories-preview', autoBirth: false, onController, photoResolver }), [onController]);
  function choose(ids: EmotionId[]) {
    setWeights(ids.map((id) => ({ id, weight: 1 })));
    setStatus('completed');
  }

  return <section className="space-y-4">
    <div className="relative h-[min(580px,70svh)] min-h-96 overflow-hidden rounded-2xl border border-[#e4d6c9]">
      <MemoryJarCanvas ref={canvas} pieces={pieces} options={options} orb={orb} className="h-full w-full" showHint={false} showSunlightBadge={false} />
    </div>
    <fieldset className="space-y-3 rounded-xl border border-[#e4d6c9] p-3 text-sm">
      <legend>TEST · 기억구슬</legend>
      <div className="flex flex-wrap gap-3">
        <select aria-label="표현 방식" value={style} onChange={(event) => setStyle(event.target.value as keyof typeof styles)}>
          {Object.entries(styles).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <select aria-label="구슬 수" value={count} onChange={(event) => setCount(Number(event.target.value))}>
          {[5, 30, 60, 120, 150].map((n) => <option key={n} value={n}>{n}개</option>)}
        </select>
        <select aria-label="분석 상태" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="completed">분석 완료</option><option value="pending">분석 대기</option><option value="failed">분석 실패</option><option value="sealed">봉인된 상대 일기</option>
        </select>
        <label><input type="checkbox" checked={photo} onChange={(event) => setPhoto(event.target.checked)} /> 사진</label>
        <button type="button" className="underline" onClick={() => controller.current?.select(0)}>첫 구슬 확대</button>
        <button type="button" className="underline" onClick={() => canvas.current?.shake()}>병 흔들기</button>
      </div>
      <label>감정 조합 <select aria-label="감정 조합" value="" onChange={(event) => choose(presets[Number(event.target.value)])}>
        <option value="" disabled>조합 선택</option>
        {presets.map((group, index) => <option key={index} value={index}>{group.map((id) => EMOTIONS[id][0]).join(' + ')}</option>)}
      </select></label>
      <div className="flex flex-wrap gap-2">
        {ids.map((id) => {
          const active = weights.some((item) => item.id === id);
          return <button key={id} type="button" aria-pressed={active} className="em-tab" disabled={!active && weights.length === 4}
            style={{ backgroundColor: active ? EMOTIONS[id][1] : undefined }}
            onClick={() => setWeights((items) => active ? items.filter((item) => item.id !== id) : [...items, { id, weight: 0.5 }])}>{EMOTIONS[id][0]}</button>;
        })}
      </div>
      <div className="flex flex-wrap gap-3">
        {weights.map(({ id, weight }, index) => <label key={id} className="grid">{EMOTIONS[id][0]} {Math.round((normalized[index]?.weight ?? 0) * 100)}%
          <input type="range" aria-label={EMOTIONS[id][0] + ' 비중'} min=".01" max="1" step=".01" value={weight}
            onChange={(event) => { const value = Number(event.target.value); setWeights((items) => items.map((item) => item.id === id ? { ...item, weight: value } : item)); }} />
        </label>)}
      </div>
      <p className="text-[#79584e]">{metrics || '성능 측정 대기 중'}</p>
      <p className="text-[#79584e]">“오늘 회사에서 힘들었는데 네가 전화해 줘서 마음이 놓였어.” · 지침, 감사, 안도</p>
    </fieldset>
  </section>;
}
