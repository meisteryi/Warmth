'use client';

import React, { useMemo } from 'react';
import { buildBooks, getKstMonthKey, nextMonthStartMs, kstMonthStartMs, addMonths, type BookKind } from '@/features/memory-bookshelf';
import { kstTimestamp } from '@/features/daily-discovery/schedule';
import type { ShelfPreview } from './useShelfPreview';
import { SCENARIOS } from './scenarios';
import type { BookshelfApi } from '@/features/memory-bookshelf/components/BookshelfView';

const api = (): BookshelfApi | null => (typeof window !== 'undefined' ? ((window as unknown as { __bookshelf?: BookshelfApi | null }).__bookshelf ?? null) : null);
import { COUPLES } from './shelfStore';

const btn = 'px-2 py-1.5 rounded-md border text-[10.5px] leading-tight transition border-slate-500 bg-slate-800 hover:bg-slate-700 text-slate-100';
const on = 'px-2 py-1.5 rounded-md border text-[10.5px] leading-tight transition border-amber-300 bg-amber-400 text-slate-900 font-bold';

function Sec({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1.5 border-t border-slate-700 pt-2">
      <h4 className="text-[10px] uppercase tracking-widest text-amber-300/90 font-mono">{title}</h4>
      {children}
    </section>
  );
}

export default function BookshelfPanelSection({
  shelf,
  nowMs,
  setNow,
  replayCompletion,
  replayOpen,
  openCollection,
}: {
  shelf: ShelfPreview;
  nowMs: number;
  setNow: (ms: number) => void;
  replayCompletion: () => void;
  replayOpen: () => void;
  openCollection: () => void;
}) {
  const st = shelf.state;
  const books = useMemo(() => buildBooks({ coupleId: shelf.coupleId, records: shelf.records, nowMs }), [shelf.coupleId, shelf.records, nowMs]);
  if (!st) return null;
  const month = getKstMonthKey(nowMs);
  const current = books.filter((b) => b.status === 'IN_PROGRESS');
  const kinds: [BookKind, string][] = [
    ['DIARY', '교환일기'],
    ['QUESTION', '질문'],
    ['GRATITUDE', '감사일기'],
  ];

  return (
    <div className="space-y-2" data-testid="shelf-panel">
      <Sec title="📚 책장 · 감상 방식">
        <div className="grid grid-cols-3 gap-1.5">
          {(['wax', 'marble', 'bookshelf'] as const).map((m) => (
            <button key={m} type="button" data-testid={`sp-mode-${m}`} className={st.mode === m ? on : btn} onClick={() => { shelf.update((s) => ({ ...s, mode: m })); openCollection(); }}>
              {m === 'wax' ? '실링왁스' : m === 'marble' ? '구슬' : '책장'}
            </button>
          ))}
        </div>
        <p className="text-[10px] text-slate-400">
          책 {books.length}권 · 이번 달 {current.length}권 · {COUPLES[st.couple].label}
        </p>
      </Sec>

      <Sec title="샘플">
        <div className="grid grid-cols-3 gap-1.5">
          {SCENARIOS.map((s) => (
            <button key={s.id} type="button" data-testid={`sp-scenario-${s.id}`} className={st.scenario === s.id ? on : btn} onClick={() => { shelf.chooseScenario(s.id); openCollection(); }}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(['A', 'B'] as const).map((k) => (
            <button key={k} type="button" data-testid={`sp-couple-${k}`} className={st.couple === k ? on : btn} onClick={() => shelf.chooseCouple(k)}>
              {COUPLES[k].label}
            </button>
          ))}
        </div>
      </Sec>

      <Sec title="날짜">
        <div className="flex gap-1.5 items-center">
          <input
            type="date"
            data-testid="sp-date"
            value={`${month}-${String(new Date(nowMs + 9 * 3600e3).getUTCDate()).padStart(2, '0')}`}
            onChange={(e) => e.target.value && setNow(kstTimestamp(e.target.value, 12, 0))}
            className="flex-1 min-w-0 bg-slate-800 border border-slate-500 rounded-md text-[11px] px-1.5 py-1"
          />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" data-testid="sp-month-end" className={btn} onClick={() => setNow(nextMonthStartMs(nowMs) - 8000)}>
            월말 23:59:52
          </button>
          <button type="button" data-testid="sp-next-month" className={btn} onClick={() => setNow(nextMonthStartMs(nowMs) + 9 * 3600e3)}>
            다음 달 1일 09:00
          </button>
          <button type="button" data-testid="sp-skip-months" className={btn} onClick={() => setNow(kstMonthStartMs(addMonths(month, 3)) + 9 * 3600e3)}>
            3개월 뒤 (오랜만에 접속)
          </button>
          <button type="button" data-testid="sp-reveal" className={st.revealAll ? on : btn} onClick={() => shelf.update((s) => ({ ...s, revealAll: !s.revealAll }))}>
            {st.revealAll ? '🔓 모두 공개됨' : '🔒 봉인 유지'}
          </button>
        </div>
      </Sec>

      <Sec title="기록 추가 · 두께">
        <div className="grid grid-cols-3 gap-1.5">
          {kinds.map(([k, label]) => {
            const b = current.find((x) => x.kind === k);
            return (
              <button key={k} type="button" data-testid={`sp-add-${k}`} className={btn} onClick={() => shelf.addRecord(k)}>
                + {label}
                <span className="block text-[9.5px] text-slate-400">{b ? `${b.recordCount}개 · ${(b.thickness * 100).toFixed(1)}` : '책 없음'}</span>
              </button>
            );
          })}
        </div>
      </Sec>

      <Sec title="📖 책 읽기">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="sp-read-open"
            className={btn}
            onClick={() => {
              openCollection();
              const target = books.filter((b) => b.monthKey === addMonths(month, -1)).find((b) => b.kind === 'DIARY') ?? books.find((b) => b.status === 'IN_PROGRESS') ?? books[books.length - 1];
              if (target) setTimeout(() => api()?.read(target.id), 120);
            }}
          >
            책 펼쳐 읽기
          </button>
          <button
            type="button"
            data-testid="sp-read-replay"
            className={btn}
            onClick={() => {
              const a = api();
              const r = a?.readingState();
              if (!a || !r) return;
              if (r.spread < r.spreads - 1) a.next();
              else a.prev();
            }}
          >
            넘기기 다시 보기
          </button>
          <button type="button" data-testid="sp-read-slow" className={st.readSlow ? on : btn} onClick={() => shelf.update((s) => ({ ...s, readSlow: !s.readSlow }))}>
            {st.readSlow ? '느리게 (5배) 켜짐' : '느리게 보기'}
          </button>
          <button type="button" data-testid="sp-read-first" className={btn} onClick={() => api()?.first()}>
            첫 쪽으로
          </button>
          <button type="button" data-testid="sp-read-last" className={btn} onClick={() => api()?.last()}>
            마지막 쪽으로
          </button>
          <button
            type="button"
            data-testid="sp-read-long"
            className={btn}
            onClick={() => {
              const prev = addMonths(month, -1);
              const go = () => {
                const b = buildBooks({ coupleId: shelf.coupleId, records: shelf.records, nowMs }).find((x) => x.kind === 'DIARY' && x.monthKey === prev);
                if (b) api()?.read(b.id, `reading:${prev}:Dlong`);
              };
              if (st.scenario !== 'reading') {
                shelf.chooseScenario('reading');
                openCollection();
                return;
              }
              openCollection();
              setTimeout(go, 120);
            }}
          >
            긴 글 샘플
          </button>
          <button
            type="button"
            data-testid="sp-read-photos"
            className={btn}
            onClick={() => {
              const prev = addMonths(month, -1);
              const b = books.find((x) => x.kind === 'DIARY' && x.monthKey === prev);
              if (st.scenario !== 'reading') {
                shelf.chooseScenario('reading');
                openCollection();
                return;
              }
              openCollection();
              if (b) setTimeout(() => api()?.read(b.id, `reading:${prev}:Dphotos`), 120);
            }}
          >
            사진 샘플
          </button>
          <button type="button" data-testid="sp-add-late" className={btn} onClick={() => shelf.addLateRecord()}>
            + 지난달 늦은 기록
          </button>
          <button type="button" data-testid="sp-remove-latest" className={btn} onClick={() => shelf.removeLatest('DIARY')}>
            − 이번 달 마지막 일기 삭제
          </button>
        </div>
        <p className="text-[10px] text-slate-400 leading-snug">
          긴 글·사진 샘플은 &lsquo;📖 읽기 샘플&rsquo;의 지난달 교환일기 책에 있어요. (다른 샘플이면 먼저 전환 후 한 번 더 누르기)
        </p>
      </Sec>

      <Sec title="연출">
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" data-testid="sp-replay-completion" className={btn} onClick={() => { openCollection(); replayCompletion(); }}>
            월간 완성 다시 보기
          </button>
          <button type="button" data-testid="sp-replay-open" className={btn} onClick={() => { openCollection(); replayOpen(); }}>
            꺼내기·펼치기 다시 보기
          </button>
          <button type="button" data-testid="sp-gallery" className={st.gallery ? on : btn} onClick={() => { shelf.update((s) => ({ ...s, gallery: !s.gallery, mode: 'bookshelf' })); openCollection(); }}>
            {st.gallery ? '갤러리 닫기' : '디자인 갤러리 (21)'}
          </button>
          <button type="button" data-testid="sp-perf" className={st.perfHud ? on : btn} onClick={() => shelf.update((s) => ({ ...s, perfHud: !s.perfHud }))}>
            성능 HUD
          </button>
          <button type="button" data-testid="sp-lang" className={btn} onClick={() => shelf.update((s) => ({ ...s, lang: s.lang === 'ko' ? 'en' : 'ko' }))}>
            {st.lang === 'ko' ? 'English' : '한국어'}
          </button>
          <button
            type="button"
            data-testid="sp-reset"
            className={`${btn} !border-rose-400 !text-rose-200`}
            onClick={() => {
              if (window.confirm('책장 프리뷰 데이터만 초기화할까요?')) shelf.reset();
            }}
          >
            책장 초기화
          </button>
        </div>
      </Sec>
    </div>
  );
}
