'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, ChevronLeft, Lock, Undo2, Library, FastForward } from 'lucide-react';
import type { BookModel, ShelfRecord } from '../types';
import { buildBooks, planCompletions, recordsOfBook, yearsOf } from '../books';
import { getKstMonthKey, addMonths, parseMonthKey } from '../month';
import { DESIGN_BY_ID, BOOK_DESIGNS } from '../designs';
import { getShelfCopy, type ShelfLang } from '../copy';
import type { BookshelfScene, SceneEvent, SceneStats } from '../render/BookshelfScene';
import { hapticFeedback } from '@/lib/haptics';
import { soundEngine } from '@/lib/audio';

export interface BookshelfApi {
  select: (id: string) => void;
  open: () => void;
  back: () => void;
  turnTo: (deg: number) => void;
  stats: () => SceneStats | null;
  benchmark: (frames?: number) => number | null;
  bookIds: () => string[];
  screenPositionOf: (id: string) => { x: number; y: number } | null;
  state: () => string;
  finishAll: () => void;
}

export interface BookshelfViewProps {
  coupleId: string;
  records: ShelfRecord[];
  nowMs: number;
  lang?: ShelfLang;
  /** 완성 연출을 이미 본 책 ID */
  seen: string[];
  onMarkSeen: (ids: string[]) => void;
  onOpenArchive?: (book: BookModel) => void;
  timeScale?: number;
  reducedMotion?: boolean;
  /** 테스트 전용: 디자인 갤러리 */
  gallery?: boolean;
  replayCompletionToken?: number;
  replayOpenToken?: number;
  onApi?: (api: BookshelfApi | null) => void;
  onToast?: (msg: string) => void;
}

function useReducedMotionPref(explicit?: boolean) {
  const [sys, setSys] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setSys(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return Boolean(explicit) || sys;
}

export default function BookshelfView(p: BookshelfViewProps) {
  const lang = p.lang ?? 'ko';
  const c = getShelfCopy(lang);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<BookshelfScene | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<null | 'unavailable' | 'lost'>(null);
  const [retry, setRetry] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'busy' | 'presented' | 'open' | 'completing'>('idle');
  const [selected, setSelected] = useState<string | null>(null);
  const reduced = useReducedMotionPref(p.reducedMotion);
  const timeScaleRef = useRef(p.timeScale ?? 1);
  const reducedRef = useRef(reduced);
  useEffect(() => {
    timeScaleRef.current = p.timeScale ?? 1;
    reducedRef.current = reduced;
  }, [p.timeScale, reduced]);

  const currentMonth = getKstMonthKey(p.nowMs);
  const currentYear = parseMonthKey(currentMonth).year;
  const books = useMemo(() => buildBooks({ coupleId: p.coupleId, records: p.records, nowMs: p.nowMs }), [p.coupleId, p.records, p.nowMs]);
  const years = useMemo(() => yearsOf(books, p.nowMs), [books, p.nowMs]);
  const [year, setYear] = useState(currentYear);
  const shownYear = years.includes(year) ? year : currentYear;
  const yearBooks = useMemo(() => books.filter((b) => b.year === shownYear), [books, shownYear]);
  const byId = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const galleryModels = useMemo<BookModel[]>(() => {
    if (!p.gallery) return [];
    const { year: y, month: m } = parseMonthKey(currentMonth);
    return BOOK_DESIGNS.map((d, i) => ({
      id: `gallery:${d.id}`,
      kind: (['DIARY', 'QUESTION', 'GRATITUDE'] as const)[i % 3],
      monthKey: currentMonth,
      year: y,
      month: m,
      status: 'COMPLETED' as const,
      recordCount: 12,
      sealedCount: 0,
      pages: 20,
      designId: d.id,
      height: d.height,
      thickness: (d.thickness[0] + d.thickness[1]) / 2,
      seed: (i + 1) / 23,
    }));
  }, [p.gallery, currentMonth]);
  const modelOf = useCallback((id: string) => byId.get(id) ?? galleryModels.find((g) => g.id === id) ?? null, [byId, galleryModels]);

  const onEventRef = useRef<(e: SceneEvent) => void>(() => undefined);
  const pendingOpen = useRef(false);
  const pendingCompletion = useRef<string[] | null>(null);
  const labelsRef = useRef({ c, lang });
  const recordsRef = useRef(p.records);
  useEffect(() => {
    labelsRef.current = { c, lang };
    recordsRef.current = p.records;
  });

  // ── 장면 생성 ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let scene: BookshelfScene | null = null;
    (async () => {
      try {
        const [{ BookshelfScene }, { ensureBookFonts }] = await Promise.all([import('../render/BookshelfScene'), import('../render/textures')]);
        await ensureBookFonts();
        if (disposed) return;
        scene = new BookshelfScene(canvas, {
          labels: (b) => ({ kindLabel: labelsRef.current.c.kind(b.kind), lang: labelsRef.current.lang }),
          titlePage: (b) => {
            const cc = labelsRef.current.c;
            const recs = recordsOfBook(b, recordsRef.current);
            return {
              kind: b.kind,
              kindLabel: cc.kind(b.kind),
              year: b.year,
              month: b.month,
              lang: labelsRef.current.lang,
              monthTitle: cc.monthTitle(b.year, b.month),
              subtitle: cc.titlePage,
              countLine: cc.records(b.recordCount || recs.length),
              sealedLine: b.sealedCount ? cc.sealedNote(b.sealedCount) : null,
              designName: DESIGN_BY_ID[b.designId]?.name.en ?? '',
            };
          },
          timeScale: () => timeScaleRef.current,
          reducedMotion: () => reducedRef.current,
          onEvent: (e) => onEventRef.current(e),
          onBackgroundTap: () => sceneRef.current?.returnBook(),
        });
        sceneRef.current = scene;
        setReady(true);
      } catch (err) {
        console.warn('[bookshelf] WebGL init failed', err);
        if (!disposed) setFailed('unavailable');
      }
    })();
    return () => {
      disposed = true;
      setReady(false);
      sceneRef.current = null;
      scene?.dispose();
    };
  }, [retry]);

  // ── 장면 이벤트 → 소리·햅틱·UI ──
  useEffect(() => {
    onEventRef.current = (e) => {
      const s = sceneRef.current;
      switch (e.type) {
        case 'picked':
          setSelected(e.id);
          setPhase('busy');
          hapticFeedback.light();
          soundEngine.playTileSlideSound();
          try {
            window.history.pushState({ bookshelfBook: e.id }, '');
          } catch {
            // ignore
          }
          break;
        case 'presented':
          setPhase('presented');
          if (pendingOpen.current) {
            pendingOpen.current = false;
            setTimeout(() => sceneRef.current?.open(), 250 * (timeScaleRef.current || 1));
          }
          break;
        case 'opened':
          setPhase('open');
          break;
        case 'returned':
          setSelected(null);
          setPhase('idle');
          break;
        case 'gathered':
          soundEngine.playPaperRustle();
          break;
        case 'settled':
          soundEngine.playTileSlideSound();
          hapticFeedback.light();
          break;
        case 'completionDone':
          setPhase('idle');
          break;
        case 'contextLost':
          setFailed('lost');
          break;
      }
      void s;
    };
  });


  // 뒤로가기 = 책 다시 꽂기
  useEffect(() => {
    const onPop = () => {
      const s = sceneRef.current;
      if (s && (s.state === 'presented' || s.state === 'open')) s.returnBook();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // ── 선반 구성 ──
  const shelfKey = useMemo(
    () => (p.gallery ? `gallery:${lang}` : `${shownYear}:${lang}:${yearBooks.map((b) => `${b.id}|${b.thickness}|${b.status}`).join(',')}`),
    [p.gallery, shownYear, lang, yearBooks]
  );
  const firstBuild = useRef(true);
  const builtKey = useRef('');
  useEffect(() => {
    const s = sceneRef.current;
    if (!ready || !s) return;
    if (builtKey.current === shelfKey) return;
    builtKey.current = shelfKey;
    if (p.gallery) {
      s.setGallery(galleryModels, 'DESIGNS');
    } else {
      s.setShelf({
        books: yearBooks,
        completed: yearBooks.filter((b) => b.status === 'COMPLETED'),
        inProgress: yearBooks.filter((b) => b.status === 'IN_PROGRESS'),
        year: shownYear,
        isCurrentYear: shownYear === currentYear,
        plateText: c.year(shownYear),
        displayLabel: shownYear === currentYear ? (lang === 'ko' ? '이번 달' : 'THIS MONTH') : null,
        intro: firstBuild.current,
      });
    }
    firstBuild.current = false;
    setSelected(null);
    setPhase('idle');
  }, [ready, shelfKey, p.gallery, galleryModels, yearBooks, shownYear, currentYear, c, lang]);

  // ── 월간 완성 ──
  const seenSet = useMemo(() => new Set(p.seen), [p.seen]);
  const playIds = useCallback(
    (ids: string[]) => {
      const s = sceneRef.current;
      if (!s || !ids.length) return;
      setPhase('completing');
      // 장면 구성 직후 한 프레임 뒤에 시작
      requestAnimationFrame(() => s.playCompletion(ids));
    },
    []
  );
  useEffect(() => {
    if (!ready || p.gallery) return;
    const plan = planCompletions(books, seenSet, p.nowMs);
    if (plan.quiet.length) {
      p.onMarkSeen(plan.quiet.map((b) => b.id));
      p.onToast?.(c.quietToast(plan.quiet.length));
    }
    if (plan.animate.length) {
      const y = plan.animate[0].year;
      p.onMarkSeen(plan.animate.map((b) => b.id));
      if (y !== shownYear) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setYear(y);
        pendingCompletion.current = plan.animate.map((b) => b.id);
      } else if (builtKey.current === shelfKey) {
        playIds(plan.animate.map((b) => b.id));
        p.onToast?.(c.completedToast(plan.animate.length));
      } else pendingCompletion.current = plan.animate.map((b) => b.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, books, seenSet, p.nowMs, p.gallery]);
  useEffect(() => {
    if (!ready || !pendingCompletion.current || builtKey.current !== shelfKey) return;
    const ids = pendingCompletion.current.filter((id) => yearBooks.some((b) => b.id === id));
    pendingCompletion.current = null;
    if (ids.length) {
      playIds(ids);
      p.onToast?.(c.completedToast(ids.length));
    }
  });

  // 테스트 패널: 완성 연출 다시 보기 (지난달 책)
  useEffect(() => {
    if (!p.replayCompletionToken || !ready) return;
    const prev = addMonths(currentMonth, -1);
    const ids = books.filter((b) => b.monthKey === prev).map((b) => b.id);
    if (!ids.length) {
      p.onToast?.(lang === 'ko' ? '지난달에 완성된 책이 없어요.' : 'No books from last month.');
      return;
    }
    const y = parseMonthKey(prev).year;
    pendingCompletion.current = ids;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (y !== shownYear) setYear(y);
    else {
      sceneRef.current?.returnBook();
      pendingCompletion.current = null;
      playIds(ids);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.replayCompletionToken]);

  // 테스트 패널: 꺼내기·펼치기 다시 보기
  useEffect(() => {
    if (!p.replayOpenToken || !ready) return;
    const s = sceneRef.current;
    if (!s) return;
    const ids = s.getBookIds();
    const target = ids.find((id) => modelOf(id)?.status === 'IN_PROGRESS') ?? ids[ids.length - 1];
    if (!target) return;
    if (s.state !== 'idle') {
      s.finishAll();
      s.returnBook();
      s.finishAll();
    }
    pendingOpen.current = true;
    s.select(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.replayOpenToken]);

  // ── 테스트 API ──
  useEffect(() => {
    if (!p.onApi) return;
    if (!ready) {
      p.onApi(null);
      return;
    }
    p.onApi({
      select: (id) => sceneRef.current?.select(id),
      open: () => sceneRef.current?.open(),
      back: () => sceneRef.current?.returnBook(),
      turnTo: (deg) => sceneRef.current?.turnTo(deg),
      stats: () => sceneRef.current?.stats() ?? null,
      benchmark: (n) => sceneRef.current?.benchmark(n) ?? null,
      bookIds: () => sceneRef.current?.getBookIds() ?? [],
      screenPositionOf: (id) => sceneRef.current?.screenPositionOf(id) ?? null,
      state: () => sceneRef.current?.state ?? 'none',
      finishAll: () => sceneRef.current?.finishAll(),
    });
    return () => p.onApi?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const sel = selected ? modelOf(selected) : null;
  const selDesign = sel ? DESIGN_BY_ID[sel.designId] : null;
  const selRecords = useMemo(() => (sel && !p.gallery ? recordsOfBook(sel, p.records) : []), [sel, p.records, p.gallery]);

  const back = () => {
    const s = sceneRef.current;
    if (!s) return;
    if (s.state === 'presented' || s.state === 'open') {
      s.returnBook();
      try {
        if (window.history.state?.bookshelfBook) window.history.back();
      } catch {
        // ignore
      }
    }
  };

  // ── WebGL 미지원 대체 화면 ──
  if (failed) {
    return (
      <div className="w-full h-full overflow-y-auto px-4 py-5" data-testid="bookshelf-fallback">
        <p className="text-[12.5px] font-sans-ui text-stone-500 mb-3">{c.webglFallback}</p>
        <button type="button" onClick={() => { setFailed(null); setRetry((n) => n + 1); }} className="mb-4 px-3 py-1.5 rounded-full border border-stone-300 text-[12px] font-sans-ui">
          {c.retry}
        </button>
        <ul className="space-y-1.5">
          {books.slice().reverse().map((b) => (
            <li key={b.id} className="flex items-center gap-3 rounded-lg bg-white/70 border border-stone-200 px-3 py-2">
              <span className="w-2 h-8 rounded-sm" style={{ background: DESIGN_BY_ID[b.designId].base }} />
              <span className="font-serif-warm text-[13.5px] text-stone-800">{c.monthTitle(b.year, b.month)} · {c.kind(b.kind)}</span>
              <span className="ml-auto text-[11.5px] font-sans-ui text-stone-500">{c.records(b.recordCount)}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const empty = !p.gallery && books.length === 0;

  return (
    <div className="relative w-full h-full overflow-hidden select-none" data-testid="bookshelf-view" data-phase={phase} data-year={shownYear} data-ready={ready ? '1' : '0'}>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full"
        role="img"
        aria-label={p.gallery ? 'Design gallery' : c.a11yShelf(shownYear, yearBooks.length)}
        data-testid="bookshelf-canvas"
      />

      {/* 연도 선택 */}
      {!p.gallery && years.length > 1 && (
        <div className="absolute top-3 left-3 right-28 z-10 flex gap-1.5 overflow-x-auto no-scrollbar" data-testid="bookshelf-years">
          {years.map((y) => (
            <button
              key={y}
              type="button"
              data-testid={`bookshelf-year-${y}`}
              disabled={phase !== 'idle'}
              onClick={() => setYear(y)}
              className={`shrink-0 px-3 py-1 rounded-full text-[12px] font-serif-warm border transition ${
                y === shownYear ? 'bg-[#6B1724] text-amber-50 border-[#6B1724]' : 'bg-white/85 text-stone-600 border-stone-200'
              }`}
            >
              {c.year(y)}
            </button>
          ))}
        </div>
      )}

      {/* 비어 있을 때 */}
      {empty && ready && (
        <div className="absolute inset-x-6 top-[18%] z-10 text-center pointer-events-none" data-testid="bookshelf-empty">
          <p className="font-serif-warm font-bold text-[16px] text-stone-800 drop-shadow-sm">{c.emptyTitle}</p>
          <p className="mt-1.5 text-[12.5px] font-sans-ui text-stone-600 whitespace-pre-line leading-relaxed">{c.emptyBody}</p>
        </div>
      )}

      {!ready && !failed && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-7 h-7 border-2 border-[#6B1724] border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {/* 안내 */}
      {ready && phase === 'idle' && !empty && (
        <p className="absolute bottom-[calc(env(safe-area-inset-bottom,0px)+0.9rem)] inset-x-0 mx-auto w-fit max-w-[92%] px-3 py-1.5 rounded-full bg-stone-900/55 text-white/90 text-[11px] font-sans-ui backdrop-blur-sm pointer-events-none text-center">
          {c.hintIdle}
        </p>
      )}

      {/* 완성 연출 건너뛰기 */}
      {phase === 'completing' && (
        <button
          type="button"
          data-testid="bookshelf-skip"
          onClick={() => sceneRef.current?.finishAll()}
          className="absolute top-3 right-3 z-20 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/90 border border-stone-200 text-[12px] font-sans-ui text-stone-700 shadow-sm"
        >
          <FastForward className="w-3.5 h-3.5" /> {c.skip}
        </button>
      )}

      {/* 꺼낸 책 정보 */}
      <AnimatePresence>
        {sel && (phase === 'presented' || phase === 'open') && (
          <motion.div
            key="sheet"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: reduced ? 0 : 0.28, ease: 'easeOut' }}
            className="absolute inset-x-0 bottom-0 z-20 px-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)]"
            data-testid="bookshelf-sheet"
            data-book={sel.id}
          >
            <div className="mx-auto max-w-md rounded-2xl bg-[#FDFBF5]/95 border border-[#E3DCC9] shadow-[0_10px_30px_-12px_rgba(60,40,20,0.45)] backdrop-blur px-4 pt-3 pb-3 paper-texture">
              <div className="flex items-start gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-sans-ui text-stone-500">
                    {sel.status === 'IN_PROGRESS' ? c.inProgress : c.completed}
                    {selDesign ? ` · ${c.designLabel} ${selDesign.name[lang]}` : ''}
                  </p>
                  <h3 className="font-serif-warm font-bold text-[17px] text-stone-900 leading-snug" data-testid="bookshelf-title">
                    {c.monthTitle(sel.year, sel.month)} · {c.kind(sel.kind)}
                  </h3>
                  {!p.gallery && (
                    <p className="mt-0.5 text-[12.5px] font-sans-ui text-[#3F5A3D]" data-testid="bookshelf-count">
                      {c.records(sel.recordCount)}
                      {sel.sealedCount > 0 && (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 text-stone-500">
                          <Lock className="w-3 h-3" /> {c.sealedNote(sel.sealedCount)}
                        </span>
                      )}
                    </p>
                  )}
                </div>
              </div>

              {p.gallery && phase === 'presented' && (
                <div className="mt-2.5 grid grid-cols-4 gap-1.5" data-testid="bookshelf-turns">
                  {[
                    [lang === 'ko' ? '앞표지' : 'Front', 0],
                    [lang === 'ko' ? '책등' : 'Spine', 90],
                    [lang === 'ko' ? '뒷표지' : 'Back', 180],
                    [lang === 'ko' ? '단면' : 'Edge', 270],
                  ].map(([label, deg]) => (
                    <button key={String(deg)} type="button" data-testid={`bookshelf-turn-${deg}`} onClick={() => sceneRef.current?.turnTo(Number(deg))} className="py-1.5 rounded-lg border border-stone-200 bg-white text-[11.5px] font-sans-ui text-stone-700">
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {phase === 'open' && !p.gallery && (
                <div className="mt-2.5 max-h-[26vh] overflow-y-auto pr-1" data-testid="bookshelf-records">
                  <p className="text-[11px] font-sans-ui text-stone-400 mb-1">{c.listTitle}</p>
                  <ul className="space-y-1">
                    {selRecords.map((r) => (
                      <li key={r.id} className="flex items-center gap-2 text-[12.5px] font-serif-warm text-stone-700" data-testid="bookshelf-record" data-sealed={r.sealed ? '1' : '0'}>
                        <span className="text-[10.5px] font-sans-ui text-stone-400 w-10 shrink-0">{r.dateKey.slice(5).replace('-', '.')}</span>
                        {r.sealed && <Lock className="w-3 h-3 text-stone-400 shrink-0" />}
                        <span className={`truncate ${r.sealed ? 'text-stone-400' : ''}`}>{r.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-3 flex gap-2">
                <button type="button" data-testid="bookshelf-back" onClick={back} className="flex-1 py-2.5 rounded-xl border border-stone-300 bg-white text-[13px] font-serif-warm text-stone-700 inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
                  <Undo2 className="w-4 h-4" /> {c.close}
                </button>
                {phase === 'presented' && !p.gallery && (
                  <button
                    type="button"
                    data-testid="bookshelf-open"
                    onClick={() => {
                      soundEngine.playPaperRustle();
                      sceneRef.current?.open();
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-[13px] font-serif-warm font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
                  >
                    <BookOpen className="w-4 h-4" /> {c.open}
                  </button>
                )}
                {phase === 'open' && p.onOpenArchive && (
                  <button
                    type="button"
                    data-testid="bookshelf-to-archive"
                    onClick={() => p.onOpenArchive?.(sel)}
                    className="flex-1 py-2.5 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-[12.5px] font-serif-warm font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
                  >
                    <Library className="w-4 h-4" /> {c.toArchive}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 접근성·키보드: 책 목록 (봉인 내용 없이 월·종류·개수만) */}
      <ul className="sr-only" data-testid="bookshelf-a11y">
        {(p.gallery ? galleryModels : yearBooks).map((b) => (
          <li key={b.id}>
            <button type="button" data-testid="shelf-book" data-id={b.id} data-design={b.designId} data-status={b.status} data-thickness={b.thickness} onClick={() => sceneRef.current?.select(b.id)}>
              {c.a11yBook(b.year, b.month, b.kind, b.recordCount, b.status === 'COMPLETED')}
            </button>
          </li>
        ))}
      </ul>
      {phase !== 'idle' && sel && (
        <button type="button" className="sr-only" onClick={back}>
          <ChevronLeft /> {c.close}
        </button>
      )}
    </div>
  );
}
