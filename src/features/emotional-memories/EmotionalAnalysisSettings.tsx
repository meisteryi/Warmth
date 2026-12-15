'use client';
import { useState } from 'react';
import { emotionalRequest } from './client';

export function EmotionalAnalysisSettings({ room }: { room: string }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  async function update(mode: 'history' | 'enable' | 'disable') {
    setBusy(true);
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
    }
  }
  return (
    <section className="space-y-2 text-sm">
      <h3>기억구슬 감정 분석</h3>
      <p>
        동의하면 내 일기 본문을 Google Gemini에 보내 구슬의 색을 정해요. 과거 일기 분석을 선택하면 새 일기
        분석도 켜져요.
      </p>
      <div className="flex flex-wrap gap-3">
        <button disabled={busy} onClick={() => void update('enable')}>
          새 일기 분석 켜기
        </button>
        <button disabled={busy} onClick={() => void update('history')}>
          내 과거 일기 모두 분석
        </button>
        <button disabled={busy} onClick={() => void update('disable')}>
          분석 끄기
        </button>
      </div>
      <p role="status">{status}</p>
    </section>
  );
}
