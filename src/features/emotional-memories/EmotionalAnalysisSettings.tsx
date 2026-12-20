'use client';
import { useState } from 'react';
import { Sparkles, History, Loader2 } from 'lucide-react';
import { soundEngine } from '@/lib/audio';
import { emotionalRequest } from './client';

export function EmotionalAnalysisSettings({ room }: { room: string }) {
  const [busy, setBusy] = useState(false);
  const [busyMode, setBusyMode] = useState<'history' | 'enable' | 'disable' | null>(null);
  const [status, setStatus] = useState('');
  async function update(mode: 'history' | 'enable' | 'disable') {
    setBusy(true);
    setBusyMode(mode);
    soundEngine.playTileSlideSound();
    try {
      await emotionalRequest(room, 'consent', { enabled: mode !== 'disable' });
      if (mode !== 'history') {
        setStatus(mode === 'enable' ? '새 일기 분석을 켰어요.' : '감정 분석을 껐어요.');
        return;
      }
      const { diaries }: { diaries: string[] } = await emotionalRequest(room, 'history');
      let completed = 0;
      let failed = 0;
      for (const [index, diary] of diaries.entries()) {
        let status = 'failed';
        try {
          await emotionalRequest(room, 'historical', { diary });
          status = (await emotionalRequest(room, 'analyze', { diary })).status;
        } catch {
          /* A missing or stale record must not block the rest of the month. */
        }
        if (status === 'pending') {
          setStatus(
            `${completed}/${diaries.length}편 완료 · 대기 중이에요. 잠시 후 다시 누르면 이어서 분석해요.`,
          );
          return;
        }
        if (status === 'skipped' || status === 'completed') completed++;
        else failed++;
        setStatus(`${completed}/${diaries.length}편 완료${failed ? ' · 확인 필요 ' + failed + '편' : ''}`);
        if (status !== 'skipped' && index + 1 < diaries.length)
          await new Promise((resolve) => setTimeout(resolve, 5100));
      }
      if (!diaries.length) setStatus('작성자를 확인한 과거 일기가 아직 없어요.');
    } catch {
      setStatus('분석을 진행할 수 없어요. 계정 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setBusy(false);
      setBusyMode(null);
    }
  }
  return (
    <section
      className="bg-[#FDFBF7] rounded-2xl border border-[#E8DFD3] shadow-2xs overflow-hidden divide-y divide-[#E8DFD3]/80"
      data-testid="emotional-analysis-settings"
    >
      <div className="px-4 pt-3 pb-2 text-[11px] font-semibold tracking-wide text-stone-500">
        기억구슬 감정 분석
      </div>
      <div className="px-4 py-3.5 space-y-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2.5 text-sm font-medium text-stone-800">
            <Sparkles className="w-4 h-4 text-[#6B1724] shrink-0" />
            <span>복합 감정 구슬 · AI 색감 분석</span>
          </h3>
          <p className="mt-1 pl-[26px] text-[11.5px] text-stone-500 leading-relaxed break-keep">
            동의하면 내 일기 본문을 Google Gemini에 보내 구슬의 색을 정해요. 과거 일기 분석을 선택하면 새 일기
            분석도 함께 켜져요.
          </p>
        </div>

        <div className="pl-[26px] flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void update('enable')}
            className="px-3 py-1.5 rounded-xl bg-[#6B1724] hover:bg-[#831F2E] text-white text-xs font-semibold shadow-xs active:scale-95 transition-all cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {busyMode === 'enable' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>새 일기 분석 켜기</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void update('history')}
            className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100/80 border border-amber-300/80 text-amber-950 text-xs font-semibold active:scale-95 transition-all cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {busyMode === 'history' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-800" />
            ) : (
              <History className="w-3.5 h-3.5 text-amber-800" />
            )}
            <span>내 과거 일기 모두 분석</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void update('disable')}
            className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 border border-stone-200 text-stone-600 text-xs font-medium active:scale-95 transition-all cursor-pointer disabled:opacity-50"
          >
            분석 끄기
          </button>
        </div>

        <p
          role="status"
          className={
            status
              ? 'ml-[26px] px-3 py-2 rounded-xl bg-stone-100/80 border border-[#E8DFD3] text-[12px] text-stone-700 leading-relaxed'
              : 'sr-only'
          }
        >
          {status}
        </p>
      </div>
    </section>
  );
}
