'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { WaxPieceData } from '@/features/memory-jar-3d/types';
import BookshelfView, { type BookshelfApi } from '@/features/memory-bookshelf/components/BookshelfView';
import type { BookModel } from '@/features/memory-bookshelf';
import type { ShelfPreview } from './useShelfPreview';
import type { CollectionMode } from './shelfStore';
import { soundEngine } from '@/lib/audio';
import { hapticFeedback } from '@/lib/haptics';

// 기존 추억병 캔버스를 그대로 재사용 (Firestore 를 읽는 MemoryJarView 대신 캔버스만)
const MemoryJarCanvas = dynamic(() => import('@/features/memory-jar-3d/MemoryJarCanvas').then((m) => m.MemoryJarCanvas), {
  ssr: false,
  loading: () => <div className="w-full h-full" />,
});

const MODES: { id: CollectionMode; ko: string; en: string }[] = [
  { id: 'wax', ko: '왁스', en: 'Wax' },
  { id: 'marble', ko: '구슬', en: 'Marble' },
  { id: 'bookshelf', ko: '책장', en: 'Books' },
];

declare global {
  interface Window {
    __bookshelf?: BookshelfApi | null;
  }
}

export default function PreviewCollection({
  shelf,
  nowMs,
  timeScale,
  replayCompletionToken,
  replayOpenToken,
  onOpenArchive,
  onToast,
}: {
  shelf: ShelfPreview;
  nowMs: number;
  timeScale: number;
  replayCompletionToken: number;
  replayOpenToken: number;
  onOpenArchive: (book: BookModel) => void;
  onToast: (msg: string) => void;
}) {
  const st = shelf.state;
  const mode = st?.mode ?? 'bookshelf';
  const lang = shelf.lang;
  const apiRef = useRef<BookshelfApi | null>(null);
  const [stats, setStats] = useState<string>('');
  const [reading, setReading] = useState(false);

  // ── 추억병: 교환일기만, 월별 ──
  const jarMonths = useMemo(() => [...new Set(shelf.jarDiaries.map((d) => d.monthKey))].sort().reverse(), [shelf.jarDiaries]);
  const [jarMonth, setJarMonth] = useState<string | null>(null);
  const shownJarMonth = jarMonth && jarMonths.includes(jarMonth) ? jarMonth : (jarMonths[0] ?? null);
  const pieces: WaxPieceData[] = useMemo(
    () =>
      shelf.jarDiaries
        .filter((d) => d.monthKey === shownJarMonth)
        .map((d, i) => ({
          id: d.id,
          diaryId: d.id,
          color: d.color,
          label: d.sealed ? '봉인' : '실링 왁스',
          title: d.title,
          date: d.date,
          authorName: d.author,
          shapeType: 'SEAL_COIN' as const,
          size: [0.75, 1.03, 1.3][i % 3],
        })),
    [shelf.jarDiaries, shownJarMonth]
  );
  const jarOptions = useMemo(() => ({ itemStyle: mode === 'marble' ? ('marble' as const) : ('wax' as const), isCorkOpen: shownJarMonth === jarMonths[0], autoRotate: false, enableSunlightParticles: false, enableGyroscope: false }), [mode, shownJarMonth, jarMonths]);

  const setMode = (m: CollectionMode) => {
    if (m === mode) return;
    hapticFeedback.light();
    soundEngine.playTileSlideSound();
    shelf.update((s) => ({ ...s, mode: m }));
  };

  // 성능 HUD
  useEffect(() => {
    if (!st?.perfHud) return;
    const t = setInterval(() => {
      const s = apiRef.current?.stats();
      if (s) {
        const r = s.reading as null | { textures: number; mb: number; renders: number; spread: number; spreads: number };
        setStats(
          `${s.fps}fps · ${s.frameMs}ms · calls ${s.calls} · tris ${(s.triangles / 1000).toFixed(0)}k · tex ${s.textureMB}MB · ${s.books}권 · dpr ${s.dpr}` +
            (r ? ` · 쪽텍스처 ${r.textures}장 ${r.mb}MB · 그린 횟수 ${r.renders} · 펼침 ${r.spread + 1}/${r.spreads}` : '')
        );
      }
    }, 500);
    return () => clearInterval(t);
  }, [st?.perfHud]);

  if (!st) return null;

  return (
    <div className="relative w-[calc(100%+1rem)] sm:w-[calc(100%+2rem)] -mx-2 sm:-mx-4 -mt-2 sm:-mt-4 h-[calc(100dvh-4.25rem)] min-h-[460px] overflow-hidden bg-gradient-to-b from-[#F8F5EE] via-[#F3EDE2] to-[#EBE2D4]" data-testid="collection-view" data-mode={mode}>
      <div className="absolute inset-0 pointer-events-none paper-texture opacity-60" />

      {/* 감상 방식: 왁스 | 구슬 | 책장 (같은 기록, 다른 표현) */}
      <div className={`absolute top-3 right-3 z-30 transition-opacity ${reading && mode === 'bookshelf' ? 'opacity-0 pointer-events-none' : ''}`} aria-hidden={reading && mode === 'bookshelf'}>
        <div role="group" aria-label={lang === 'ko' ? '추억 감상 방식' : 'Collection style'} className="relative grid grid-cols-3 w-[168px] p-1 rounded-full bg-white/90 border border-stone-200/90 shadow-sm backdrop-blur-md">
          <span
            aria-hidden="true"
            className="absolute top-1 bottom-1 left-1 w-[calc(33.333%-2.7px)] rounded-full bg-[#6B1724] shadow-sm transition-transform duration-200 ease-out"
            style={{ transform: `translateX(${MODES.findIndex((m) => m.id === mode) * 100}%)` }}
          />
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              data-testid={`collection-mode-${m.id}`}
              aria-pressed={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`relative z-10 py-1.5 text-[11px] font-serif-warm font-bold text-center rounded-full transition-colors ${mode === m.id ? 'text-amber-50' : 'text-stone-600'}`}
            >
              {m[lang]}
            </button>
          ))}
        </div>
      </div>

      {mode === 'bookshelf' ? (
        <div className="absolute inset-0">
          <BookshelfView
            key={`${shelf.coupleId}:${st.gallery ? 'g' : 's'}`}
            coupleId={shelf.coupleId}
            records={shelf.records}
            nowMs={nowMs}
            lang={lang}
            seen={shelf.seen}
            onMarkSeen={shelf.markSeen}
            onOpenArchive={onOpenArchive}
            timeScale={timeScale * (st.readSlow ? 5 : 1)}
            gallery={st.gallery}
            getBookContent={shelf.getBookContent}
            readingPosition={(id) => shelf.state?.readPos?.[id] ?? null}
            onReadingPosition={shelf.setReadPos}
            onReadingChange={setReading}
            replayCompletionToken={replayCompletionToken}
            replayOpenToken={replayOpenToken}
            onToast={onToast}
            onApi={(api) => {
              apiRef.current = api;
              window.__bookshelf = api;
            }}
          />
        </div>
      ) : (
        <div className="absolute inset-0 flex flex-col">
          <div className="relative z-20 flex gap-1.5 overflow-x-auto no-scrollbar px-3 pt-3 pr-48" data-testid="jar-months">
            {jarMonths.slice(0, 8).map((m) => (
              <button key={m} type="button" onClick={() => setJarMonth(m)} className={`shrink-0 px-2.5 py-1 rounded-full text-[11.5px] font-serif-warm border ${m === shownJarMonth ? 'bg-[#6B1724] text-amber-50 border-[#6B1724]' : 'bg-white/85 text-stone-600 border-stone-200'}`}>
                {lang === 'ko' ? `${Number(m.slice(5))}월` : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5)) - 1]}
              </button>
            ))}
          </div>
          <p className="relative z-20 px-4 mt-1 text-[11.5px] font-sans-ui text-stone-500" data-testid="jar-count" data-count={pieces.length}>
            {lang === 'ko'
              ? shownJarMonth
                ? `${shownJarMonth.replace('-', '년 ')}월 · 교환일기 ${pieces.length}통`
                : '아직 교환일기가 없어요'
              : shownJarMonth
                ? `${shownJarMonth} · ${pieces.length} letters`
                : 'No letters yet'}
          </p>
          <div className="relative flex-1 min-h-[380px]">
            {pieces.length > 0 && (
              <MemoryJarCanvas key={`${mode}:${shownJarMonth}`} pieces={pieces} options={jarOptions} showSunlightBadge={false} showHint className="w-full h-full" />
            )}
          </div>
        </div>
      )}

      {st.perfHud && (
        <div className="absolute top-12 left-2 z-30 px-2 py-1 rounded bg-black/70 text-[10px] font-mono text-lime-300 pointer-events-none" data-testid="perf-hud">
          {stats || '측정 중…'}
        </div>
      )}
    </div>
  );
}
