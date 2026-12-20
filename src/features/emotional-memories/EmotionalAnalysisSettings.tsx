'use client';
import { useEffect, useState } from 'react';
import { Sparkles, History, Loader2, CheckCircle2 } from 'lucide-react';
import { soundEngine } from '@/lib/audio';
import { emotionalRequest } from './client';

export function EmotionalAnalysisSettings({ room }: { room: string }) {
  const [consentOn, setConsentOn] = useState<boolean | null>(null);
  const [toggling, setToggling] = useState(false);
  const [runningHistory, setRunningHistory] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; failed: number } | null>(null);
  const [status, setStatus] = useState('');

  // 현재 내 감정 분석 켜짐/꺼짐 상태를 서버에서 로드
  useEffect(() => {
    let active = true;
    emotionalRequest(room, 'consentStatus')
      .then((res: { enabled?: boolean }) => {
        if (active) setConsentOn(Boolean(res?.enabled));
      })
      .catch(() => {
        if (active) setConsentOn(false);
      });
    return () => {
      active = false;
    };
  }, [room]);

  const busy = toggling || runningHistory;
  const isOn = consentOn === true;

  async function handleToggleConsent() {
    if (busy) return;
    const next = !isOn;
    setToggling(true);
    setConsentOn(next);
    soundEngine.playTileSlideSound();
    try {
      await emotionalRequest(room, 'consent', { enabled: next });
      setStatus(next ? '새 일기 자동 감정 분석이 켜졌습니다.' : '새 일기 감정 분석이 꺼졌습니다.');
    } catch {
      setConsentOn(!next);
      setStatus('설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setToggling(false);
    }
  }

  async function handleAnalyzeHistory() {
    if (busy) return;
    setRunningHistory(true);
    setProgress(null);
    setStatus('과거 일기 목록을 확인하는 중...');
    soundEngine.playTileSlideSound();
    try {
      await emotionalRequest(room, 'consent', { enabled: true });
      setConsentOn(true);
      const res: { diaries: string[]; total?: number; alreadyCompleted?: number } = await emotionalRequest(
        room,
        'history',
      );
      const pendingDiaries = Array.isArray(res.diaries) ? res.diaries : [];
      const alreadyCompleted = typeof res.alreadyCompleted === 'number' ? res.alreadyCompleted : 0;
      const total = typeof res.total === 'number' ? res.total : alreadyCompleted + pendingDiaries.length;
      if (total === 0) {
        setStatus('작성자를 확인한 과거 일기가 아직 없어요.');
        return;
      }
      if (pendingDiaries.length === 0) {
        setProgress({ done: total, total, failed: 0 });
        setStatus(`모든 과거 일기(${total}편)가 이미 분석 완료되었어요.`);
        return;
      }
      let completed = alreadyCompleted;
      let failed = 0;
      setProgress({ done: completed, total, failed: 0 });
      setStatus(
        alreadyCompleted > 0
          ? `이미 완료된 ${alreadyCompleted}편은 건너뛰고 남은 ${pendingDiaries.length}편만 분석해요...`
          : `${pendingDiaries.length}편 분석을 시작해요...`,
      );
      for (const [index, diary] of pendingDiaries.entries()) {
        let resultStatus = 'failed';
        try {
          await emotionalRequest(room, 'historical', { diary });
          resultStatus = (await emotionalRequest(room, 'analyze', { diary })).status;
        } catch {
          /* A missing or stale record must not block the rest of the month. */
        }
        if (resultStatus === 'pending') {
          setProgress({ done: completed, total, failed });
          setStatus(
            `${completed}/${total}편 완료 · 대기 중이에요. 잠시 후 다시 누르면 남은 일기만 이어서 분석해요.`,
          );
          return;
        }
        if (resultStatus === 'skipped' || resultStatus === 'completed') completed++;
        else failed++;
        setProgress({ done: completed, total, failed });
        setStatus(`${completed}/${total}편 완료${failed ? ` · 실패 ${failed}편 (다시 누르면 실패분만 재시도)` : ''}`);
        if (resultStatus !== 'skipped' && index + 1 < pendingDiaries.length) {
          await new Promise((resolve) => setTimeout(resolve, 5100));
        }
      }
    } catch {
      setStatus('분석을 진행할 수 없어요. 계정 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setRunningHistory(false);
    }
  }

  const isHistoryDone =
    !runningHistory && progress !== null && progress.total > 0 && progress.done === progress.total && progress.failed === 0;
  const progressPct =
    progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  return (
    <section
      className="bg-[#FDFBF7] rounded-2xl border border-[#E8DFD3] shadow-2xs overflow-hidden divide-y divide-[#E8DFD3]/80"
      data-testid="emotional-analysis-settings"
    >
      <div className="px-4 pt-3 pb-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold tracking-wide text-stone-500">기억구슬 감정 분석</span>
        {consentOn !== null && (
          <span
            className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-full border ${
              isOn
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-stone-100 text-stone-500 border-stone-200'
            }`}
          >
            {isOn ? '켜짐' : '꺼짐'}
          </span>
        )}
      </div>

      {/* 1. 새 일기 자동 감정 분석 토글 (오늘의 질문·감사일기와 동일한 스위치 UX) */}
      <div className="px-4 py-3.5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2.5 text-sm font-medium text-stone-800">
            <Sparkles className="w-4 h-4 text-[#6B1724] shrink-0" />
            <span>새 일기 자동 감정 분석</span>
          </h3>
          <p className="mt-1 pl-[26px] text-[11.5px] text-stone-500 leading-relaxed break-keep">
            켜 두면 내가 쓴 일기 본문을 Google Gemini에 보내 구슬의 색감에 반영해요.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          aria-label="새 일기 자동 감정 분석"
          disabled={busy || consentOn === null}
          onClick={() => void handleToggleConsent()}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer disabled:opacity-50 mt-0.5 ${
            isOn ? 'bg-[#6B1724]' : 'bg-stone-300'
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
              isOn ? 'translate-x-5' : ''
            }`}
          />
        </button>
      </div>

      {/* 2. 내 과거 일기 일괄 분석 */}
      <div className="px-4 py-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 text-sm font-medium text-stone-800">
              {isHistoryDone ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <History className="w-4 h-4 text-[#6B1724] shrink-0" />
              )}
              <span>내 과거 일기 모두 분석</span>
            </div>
            <p className="mt-0.5 pl-[26px] text-[11.5px] text-stone-500 leading-relaxed break-keep">
              아직 분석되지 않은 과거 일기를 순서대로 분석해요. (자동 분석도 함께 켜짐)
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAnalyzeHistory()}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 active:scale-95 transition-all cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap ${
              isHistoryDone
                ? 'bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800'
                : 'bg-[#6B1724] hover:bg-[#831F2E] text-white shadow-xs'
            }`}
          >
            {runningHistory && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{runningHistory ? '분석 중...' : isHistoryDone ? '분석 완료' : '분석 시작'}</span>
          </button>
        </div>

        {/* 진행률 바 */}
        {progress && progress.total > 0 && (
          <div className="pl-[26px] space-y-1">
            <div className="w-full h-1.5 rounded-full bg-[#ECE5D8] overflow-hidden">
              <div
                className={`h-full rounded-full transition-[width] duration-300 ${
                  isHistoryDone ? 'bg-emerald-600' : 'bg-[#6B1724]'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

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
