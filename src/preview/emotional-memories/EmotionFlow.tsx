'use client';

import { useEffect, useState } from 'react';
import { EMOTIONS, type EmotionId } from '@/features/emotional-memories/emotions';
import { renderIntensities, type EmotionIntensities } from '@/features/emotional-memories/intensities';
import { assignedOrbVariant } from '@/features/memory-orbs/variant';
import { fixedSeed } from './OrbGallery';
import OrbGallery from './OrbGallery';
import { records } from './orbData';

const history = records.filter(({ author }) => author === records[0].author).slice(0, 12);
const example = history[0];
const ids = Object.keys(EMOTIONS) as EmotionId[];
type PreviewJob = { id: string; state: 'pending' | 'completed' | 'failed' };
const key = 'warmth-emotional-demo-jobs-v1';

export default function EmotionFlow({ historical }: { historical: boolean }) {
  const [text, setText] = useState(example.content);
  const [sent, setSent] = useState(false);
  const [consent, setConsent] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [jobs, setJobs] = useState<PreviewJob[]>([]);
  const [paused, setPaused] = useState(true);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [approved, setApproved] = useState<EmotionIntensities>(example.intensities);
  const [draft, setDraft] = useState<EmotionIntensities>();
  const [enabled, setEnabled] = useState(true);
  const pending = jobs.find((job) => job.state === 'pending');
  const completed = jobs.filter((job) => job.state === 'completed').length;
  const failed = jobs.filter((job) => job.state === 'failed').length;

  useEffect(() => {
    if (!historical) return;
    const frame = requestAnimationFrame(() => {
      try {
        const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
        if (Array.isArray(saved)) setJobs(saved.filter((job): job is PreviewJob =>
          job && history.some(({ id }) => id === job.id) && ['pending', 'completed', 'failed'].includes(job.state)));
      } catch { /* Demo jobs can be restarted without storage. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, [historical]);

  function updateJobs(next: PreviewJob[]) {
    setJobs(next);
    if (historical) {
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* The running demo still works in memory. */ }
    }
  }

  useEffect(() => {
    if (paused || !consent || !pending) return;
    const timer = window.setTimeout(() => {
      const next = jobs.map((job): PreviewJob => job === pending ? { ...job, state: simulateFailure ? 'failed' : 'completed' } : job);
      setJobs(next);
      if (historical) {
        try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* The running demo still works in memory. */ }
      }
      if (simulateFailure) {
        setSimulateFailure(false);
        setPaused(true);
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [paused, pending, consent, simulateFailure, jobs, historical]);

  function start() {
    const wanted = historical ? selected : [example.id];
    const next = [...jobs, ...wanted.filter((id) => !jobs.some((job) => job.id === id)).map((id): PreviewJob => ({ id, state: 'pending' }))];
    updateJobs(next);
    setPaused(false);
  }

  const weights = renderIntensities(draft ?? approved);
  const active = sent && enabled && jobs.some((job) => job.state === 'completed');
  return <div className="space-y-3 rounded-xl border border-[#e4d6c9] p-4 text-sm">
    <h2 className="text-lg font-semibold">{historical ? '과거 일기 분석' : '일기 전송과 감정 분석'}</h2>
    <p>가상 일기와 미리 정한 분석 결과를 사용해요. 외부 AI에는 전송하지 않아요.</p>
    {historical ? <>
      <label>월별 선택 <select value="" onChange={(event) => {
        const month = event.target.value;
        setSelected(history.filter(({ date, id }) => date.toISOString().startsWith(month) && !jobs.some((job) => job.id === id)).map(({ id }) => id));
      }}><option value="">월 선택</option>{[...new Set(history.map(({ date }) => date.toISOString().slice(0, 7)))].map((month) => <option key={month}>{month}</option>)}</select></label>
      <button type="button" className="ml-2 em-tab" onClick={() => setSelected(history.filter(({ id }) => !jobs.some((job) => job.id === id)).map(({ id }) => id))}>미분석 선택</button>
      <ul className="max-h-60 space-y-1 overflow-y-auto">{history.map((item) => {
        const job = jobs.find(({ id }) => id === item.id);
        return <li key={item.id}><label className="flex gap-2">
          <input type="checkbox" disabled={!!job} checked={selected.includes(item.id) && !job} onChange={(event) =>
            setSelected((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />
          <span>{item.date.toISOString().slice(0, 10)} · {item.title} {job && <small>({{ pending: '대기', completed: '완료', failed: '실패' }[job.state]})</small>}</span>
        </label></li>;
      })}</ul>
      <p>선택 {selected.filter((id) => !jobs.some((job) => job.id === id)).length}개 · 프리뷰 실제 API 호출 0건</p>
    </> : <>
      <textarea aria-label="가상 일기" className="min-h-28 w-full rounded border p-2" value={text} disabled={sent} onChange={(event) => setText(event.target.value)} />
      {sent && <p role="status">가상 일기를 전송했어요.</p>}
    </>}
    <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={(event) => {
      setConsent(event.target.checked);
      if (!event.target.checked) setPaused(true);
    }} />{historical ? '선택한 가상 과거 일기 분석에 동의해요' : '전송 후 가상 감정 분석에 동의해요'}</label>
    <label className="flex gap-2"><input type="checkbox" checked={simulateFailure} onChange={(event) => setSimulateFailure(event.target.checked)} /> 다음 분석 실패 재현</label>
    <div className="flex flex-wrap gap-2">
      {historical ? <button type="button" className="em-tab" disabled={!consent || !selected.some((id) => !jobs.some((job) => job.id === id))} onClick={start}>선택한 일기 분석</button>
        : <button type="button" className="em-tab" disabled={sent || !text.trim()} onClick={() => { setSent(true); if (consent) start(); }}>가상 일기 전송</button>}
      {pending && <button type="button" className="em-tab" disabled={paused && !consent} onClick={() => setPaused(!paused)}>{paused ? '재개' : '중단'}</button>}
      {failed > 0 && <button type="button" className="em-tab" disabled={!consent} onClick={() => {
        updateJobs(jobs.map((job) => job.state === 'failed' ? { ...job, state: 'pending' } : job));
        setPaused(false);
      }}>실패 항목 재시도</button>}
    </div>
    {jobs.length > 0 && <p role="status">분석 {completed}/{jobs.length} 완료 · 실패 {failed}</p>}
    {!historical && sent && <>
      <OrbGallery photo="" samples={[{
        key: 'flow', label: active ? '분석된 구슬' : '기존 도장 구슬', seed: example.id || fixedSeed,
        weights: active ? weights : [], style: active ? assignedOrbVariant(example.id) : 'c3',
      }]} />
      {completed > 0 && <>
        <p>감정 강도는 표현용 추정치이고 색상 비율은 합계 100%예요.</p>
        <ul>{weights.map(({ id, weight }) => <li key={id}>{EMOTIONS[id][0]} · 강도 {(draft ?? approved)[id]} · 색상 {(weight * 100).toFixed(1)}%</li>)}</ul>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="em-tab" onClick={() => { setEnabled(!enabled); setDraft(undefined); }}>{enabled ? '도장 색상 복원' : '분석 색상 사용'}</button>
          {!draft && enabled && <button type="button" className="em-tab" onClick={() => setDraft({ ...approved })}>감정 수정</button>}
        </div>
        {draft && <div className="grid grid-cols-2 gap-2">
          {ids.map((id) => <label className="grid min-w-0" key={id}>{EMOTIONS[id][0]} {draft[id] ?? 0}
            <input type="range" className="w-full" min="0" max="100" value={draft[id] ?? 0} onChange={(event) => {
              const intensity = Number(event.target.value);
              setDraft((current) => ({ ...current, [id]: intensity }));
            }} /></label>)}
          <button type="button" className="em-tab" onClick={() => { setApproved(draft); setDraft(undefined); }}>저장</button>
          <button type="button" className="em-tab" onClick={() => setDraft(undefined)}>취소</button>
        </div>}
      </>}
    </>}
  </div>;
}
