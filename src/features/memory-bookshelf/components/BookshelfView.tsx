'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, ChevronLeft, Lock, Undo2, Library, FastForward } from 'lucide-react';
import type { BookModel, ShelfRecord } from '../types';
import { buildBooks, planCompletions, recordsOfBook, yearsOf } from '../books';
import { getKstMonthKey, addMonths, parseMonthKey } from '../month';
import { DESIGN_BY_ID, BOOK_DESIGNS } from '../designs';
import { getShelfCopy, type ShelfLang } from '../copy';
import type { BookshelfScene, SceneEvent, SceneOptions, SceneStats } from '../render/BookshelfScene';
import { hapticFeedback } from '@/lib/haptics';
import { soundEngine } from '@/lib/audio';
import type { BookContent, ReaderPhoto, TextHighlight } from '../reader/types';
import { getReaderCopy } from '../reader/readerCopy';
import type { ReadingState } from '../render/readingSession';
import type { PreparedBook } from '../render/prepareReading';
import BookReaderOverlay from './BookReaderOverlay';
import { perfMark } from '../perf';
import { ensureBookFonts } from '../render/bookFonts';
import FallbackReader from './FallbackReader';

export interface BookshelfApi {
  select: (id: string) => void;
  open: () => void;
  back: () => void;
  turnTo: (deg: number) => void;
  stats: () => SceneStats | null;
  debugPrograms: () => string[];
  benchmark: (frames?: number) => number | null;
  bookIds: () => string[];
  screenPositionOf: (id: string) => { x: number; y: number } | null;
  state: () => string;
  finishAll: () => void;
  /** 꺼낸 책 펼쳐 읽기 (id 를 주면 꺼내서 바로 펼침, recordId 면 그 기록 쪽으로) */
  read: (id?: string, recordId?: string) => void;
  next: () => void;
  prev: () => void;
  goTo: (page: number) => void;
  first: () => void;
  last: () => void;
  closeBook: () => void;
  readingState: () => (ReadingState & { stats: Record<string, unknown> | null; toc: { recordId: string; page: number; sealed: boolean }[] }) | null;
  /** 테스트: 넘기는 중간 장면 고정 / 해제 */
  holdTurn: (dir: 1 | -1, theta: number, v0?: number) => boolean;
  releaseHold: () => void;
  setZoom: (z: number) => void;
  updateDiaryHighlights: (diaryId: string, text: string, highlights: TextHighlight[]) => number;
  /** 테스트: 조판된 모든 쪽의 글자 (텍스처에 그려지는 내용과 같다) */
  readingTexts: () => string[];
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
  /** 책 본문 (주면 '펼쳐 읽기' 가능). 봉인 규칙이 적용된 결과여야 한다 */
  getBookContent?: (book: BookModel) => BookContent | null;
  /** 실제 서비스: 책을 꺼낼 때 본문을 비동기로 불러온다 (책장 진입 시에는 본문을 받지 않음). 봉인 규칙이 적용된 결과여야 한다 */
  loadBookContent?: (book: BookModel) => Promise<BookContent | null>;
  /** 책별 마지막으로 읽던 면 */
  readingPosition?: (bookId: string) => number | null;
  onReadingPosition?: (bookId: string, page: number) => void;
  /** 펼쳐 읽기 화면에 들어가고 나올 때 (바깥 UI 를 잠시 숨기는 데 사용) */
  onReadingChange?: (reading: boolean) => void;
  subscribeReadingHighlights?: (content: BookContent, apply: (id: string, text: string, marks: TextHighlight[]) => void) => (() => void);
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

/** 책 내용이 바뀌었는지 (봉인 해제·기록 추가·삭제) 가볍게 비교하기 위한 서명 */
function contentSignature(c: BookContent): string {
  const json = JSON.stringify(c);
  let h = 2166136261;
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${json.length}:${(h >>> 0).toString(36)}`;
}

// ── 재진입용 장면 보관 (모듈 단위 · 한 개) ──
const KEEP_MS = 3 * 60_000;
let kept: { scene: BookshelfScene; canvas: HTMLCanvasElement; timer: ReturnType<typeof setTimeout> } | null = null;
function keepScene(scene: BookshelfScene, canvas: HTMLCanvasElement) {
  if (kept && kept.scene !== scene) {
    clearTimeout(kept.timer);
    kept.scene.dispose();
  }
  scene.detach();
  canvas.remove();
  const timer = setTimeout(() => {
    if (kept?.scene === scene) {
      kept = null;
      scene.dispose();
    }
  }, KEEP_MS);
  kept = { scene, canvas, timer };
}
function takeKeptScene() {
  const k = kept;
  kept = null;
  if (!k) return null;
  clearTimeout(k.timer);
  if (k.scene.isDisposed) return null;
  return k;
}

export default function BookshelfView(p: BookshelfViewProps) {
  const lang = p.lang ?? 'ko';
  const c = getShelfCopy(lang);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<BookshelfScene | null>(null);
  const [ready, setReady] = useState(false);
  /** 3D 첫 화면이 그려졌는지 (그 전에는 가벼운 책장 그림을 보여 준다) */
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState<null | 'unavailable' | 'lost'>(null);
  const [retry, setRetry] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'busy' | 'presented' | 'open' | 'completing' | 'reading'>('idle');
  const [reader, setReader] = useState<null | { prepared: PreparedBook; bookId: string }>(null);
  const [readState, setReadState] = useState<ReadingState | null>(null);
  const [chrome, setChrome] = useState(true);
  const [photo, setPhoto] = useState<ReaderPhoto | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [resume, setResume] = useState<number | null>(null);
  const [edge, setEdge] = useState<{ dir: 1 | -1; n: number } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [fallbackBook, setFallbackBook] = useState<BookModel | null>(null);
  const [fallbackContent, setFallbackContent] = useState<BookContent | null>(null);
  /** WebGL 없는 환경의 목록 열람: 본문을 (필요하면 비동기로) 불러와 펼친다 */
  const openFallback = (b: BookModel) => {
    const sync = p.getBookContent?.(b) ?? null;
    setFallbackBook(b);
    setFallbackContent(sync);
    if (!sync && p.loadBookContent) {
      p.loadBookContent(b)
        .then((c) => setFallbackContent(c))
        .catch(() => setFallbackBook(null));
    }
  };
  const readerRef = useRef(reader);
  const insetsRef = useRef({ top: 56, bottom: 52 });
  const probeRef = useRef<HTMLDivElement>(null);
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
  const pendingRecord = useRef<string | null>(null);
  const startReadingRef = useRef<(recordId?: string) => Promise<void>>(async () => undefined);
  const warmReadingRef = useRef<(id: string) => void>(() => undefined);
  /** 펼칠 책 준비 결과 (같은 내용이면 다시 열 때 그대로 재사용 · 최근 3권) */
  const prepCache = useRef(new Map<string, { sig: string; promise: Promise<PreparedBook> }>());
  const backRef = useRef<() => void>(() => undefined);
  const pendingCompletion = useRef<string[] | null>(null);
  const labelsRef = useRef({ c, lang });
  const recordsRef = useRef(p.records);
  useEffect(() => {
    labelsRef.current = { c, lang };
    recordsRef.current = p.records;
  });

  // ── 장면 생성 (재진입 때는 보관해 둔 장면을 그대로 다시 붙인다) ──
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let scene: BookshelfScene | null = null;
    perfMark('view.mount');
    // 서체 내려받기는 3D 코드를 불러오는 동안 함께 시작
    const fontsEarly = ensureBookFonts().then(() => perfMark('view.fonts'));
    const makeOpts = (fontsReady?: Promise<unknown>): SceneOptions => ({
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
      readingInsets: () => insetsRef.current,
      fontsReady,
    });
    const keep = takeKeptScene();
    let canvas: HTMLCanvasElement;
    if (keep) {
      canvas = keep.canvas;
      host.appendChild(canvas);
      canvasRef.current = canvas;
      scene = keep.scene;
      scene.setOptions(makeOpts());
      scene.attach();
      sceneRef.current = scene;
      perfMark('view.sceneReady');
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setReady(true);
    } else {
      canvas = document.createElement('canvas');
      canvas.className = 'absolute inset-0 w-full h-full';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('data-testid', 'bookshelf-canvas');
      host.appendChild(canvas);
      canvasRef.current = canvas;
      (async () => {
        try {
          const [{ BookshelfScene }, { SHELF_TILE_JOBS }, { prewarmBases }] = await Promise.all([
            import('../render/BookshelfScene'),
            import('../render/textures'),
            import('../render/basePool'),
          ]);
          perfMark('view.chunks');
          if (disposed) return;
          // 책장 나무결·노멀맵은 워커가 계산하는 동안 장면(환경광)을 만든다
          const tiles = prewarmBases(SHELF_TILE_JOBS, true);
          // 서체는 기다리지 않고 책장부터 만든다 (책등 글자를 그리기 전에만 기다림)
          scene = new BookshelfScene(canvas, makeOpts(fontsEarly));
          await Promise.race([tiles, new Promise((r) => setTimeout(r, 500))]);
          perfMark('view.tiles');
          if (disposed) return;
          sceneRef.current = scene;
          perfMark('view.sceneReady');
          setReady(true);
        } catch (err) {
          console.warn('[bookshelf] WebGL init failed', err);
          if (!disposed) setFailed('unavailable');
        }
      })();
    }
    return () => {
      disposed = true;
      setReady(false);
      setShown(false);
      sceneRef.current = null;
      canvasRef.current = null;
      if (scene && !scene.isDisposed) keepScene(scene, canvas);
      else canvas.remove();
    };
  }, [retry]);

  // ── 장면 이벤트 → 소리·햅틱·UI ──
  useEffect(() => {
    onEventRef.current = (e) => {
      const s = sceneRef.current;
      switch (e.type) {
        case 'shown':
          setShown(true);
          break;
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
        case 'readRequest':
          void startReadingRef.current();
          break;
        case 'readingOpened':
          setPhase('reading');
          setChrome(true);
          break;
        case 'readingState': {
          setReadState(e.state);
          const r = readerRef.current;
          if (r) p.onReadingPosition?.(r.bookId, e.state.page);
          break;
        }
        case 'readingTurn':
          soundEngine.playPageTurn();
          hapticFeedback.light();
          setResume(null);
          break;
        case 'readingEdge':
          hapticFeedback.light();
          setEdge((x) => ({ dir: e.dir, n: (x?.n ?? 0) + 1 }));
          break;
        case 'readingHit':
          if (e.hit.kind === 'photo') setPhoto(e.hit.photo);
          else if (e.hit.kind === 'link') setLink(e.hit.url);
          else if (e.hit.kind === 'toc') {
            hapticFeedback.light();
            sceneRef.current?.reading?.goTo(e.hit.page);
          }
          break;
        case 'readingChrome':
          setChrome((v) => !v);
          break;
        case 'readingClosed':
          setReader(null);
          setReadState(null);
          setPhoto(null);
          setLink(null);
          setResume(null);
          soundEngine.playPaperRustle();
          break;
        case 'presented':
          setPhase('presented');
          // 꺼낸 책이 멈춘 뒤 펼칠 준비(서체·쪽 나누기·종이 바탕)를 미리 — 꺼내는 움직임과 겹치지 않게
          warmReadingRef.current(e.id);
          if (pendingOpen.current) {
            pendingOpen.current = false;
            const rec = pendingRecord.current ?? undefined;
            pendingRecord.current = null;
            setTimeout(() => void startReadingRef.current(rec), 250 * (timeScaleRef.current || 1));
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
      if (s && (s.state === 'presented' || s.state === 'open' || s.state === 'reading')) s.returnBook();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // ── 펼쳐 읽기 ──
  useEffect(() => {
    readerRef.current = reader;
  }, [reader]);
  const isReading = phase === 'reading';
  const subscribeReadingHighlights = p.subscribeReadingHighlights;
  useEffect(() => {
    const session = sceneRef.current?.reading;
    if (!isReading || !reader || !session || !subscribeReadingHighlights) return;
    return subscribeReadingHighlights(reader.prepared.content, (id, text, marks) => {
      session.textures.updateDiaryHighlights(id, text, marks);
    });
  }, [isReading, reader, subscribeReadingHighlights]);
  const onReadingChangeRef = useRef(p.onReadingChange);
  useEffect(() => {
    onReadingChangeRef.current = p.onReadingChange;
  });
  useEffect(() => {
    onReadingChangeRef.current?.(isReading);
  }, [isReading]);
  const preparingRef = useRef(false);
  const measureInsets = () => {
    const el = probeRef.current;
    let top = 0;
    let bottom = 0;
    if (el) {
      const cs = getComputedStyle(el);
      top = parseFloat(cs.paddingTop) || 0;
      bottom = parseFloat(cs.paddingBottom) || 0;
    }
    insetsRef.current = { top: 50 + top, bottom: 46 + bottom };
  };
  useEffect(() => {
    const prepareWith = (id: string, model: BookModel, content: BookContent): Promise<PreparedBook> | null => {
      const s = sceneRef.current;
      if (!s) return null;
      const sig = contentSignature(content);
      const hit = prepCache.current.get(id);
      if (hit && hit.sig === sig) {
        prepCache.current.delete(id);
        prepCache.current.set(id, hit);
        return hit.promise;
      }
      const aspect = s.pageAspectOf(id) ?? 0.65;
      const promise = import('../render/prepareReading').then(({ prepareReading }) => prepareReading(model, content, aspect));
      promise.catch(() => prepCache.current.delete(id));
      prepCache.current.set(id, { sig, promise });
      while (prepCache.current.size > 3) prepCache.current.delete(prepCache.current.keys().next().value as string);
      return promise;
    };
    const preparedFor = (id: string): Promise<PreparedBook> | null => {
      const model = modelOf(id);
      if (!sceneRef.current || !model || p.gallery) return null;
      const content = p.getBookContent?.(model) ?? null;
      if (content) return prepareWith(id, model, content);
      if (!p.loadBookContent) return null;
      // 본문은 이때 처음 불러온다 (꺼내 든 책 한 권만)
      return p.loadBookContent(model).then((c) => {
        const pr = c ? prepareWith(id, model, c) : null;
        if (!pr) throw new Error('NO_CONTENT');
        return pr;
      });
    };
    warmReadingRef.current = (id: string) => {
      const pr = preparedFor(id);
      if (!pr) return;
      void pr.then((pb) => {
        const s = sceneRef.current;
        if (s && s.selectedId === id) s.prewarmReading(id, pb.input);
      });
    };
    startReadingRef.current = async (recordId?: string) => {
      const s = sceneRef.current;
      const id = s?.selectedId;
      const model = id ? modelOf(id) : null;
      if (!s || !id || !model) return;
      if (s.state !== 'presented' && s.state !== 'open') return;
      const content = p.getBookContent?.(model) ?? null;
      if ((!content && !p.loadBookContent) || p.gallery) {
        s.open();
        return;
      }
      if (preparingRef.current) return;
      preparingRef.current = true;
      setPreparing(true);
      try {
        perfMark('read.request');
        const prepared = await (preparedFor(id) ?? Promise.reject(new Error('NO_CONTENT')));
        perfMark('read.prepared');
        const s2 = sceneRef.current;
        if (!s2 || s2.selectedId !== id || (s2.state !== 'presented' && s2.state !== 'open')) return;
        measureInsets();
        setReader({ prepared, bookId: id });
        setChrome(true);
        const target = recordId ? prepared.book.toc.find((t) => t.recordId === recordId)?.page ?? null : null;
        const saved = p.readingPosition?.(id) ?? null;
        if (s2.beginReading(prepared.input, target)) {
          perfMark('read.begun');
          setPhase('reading');
          soundEngine.playPaperRustle();
          hapticFeedback.light();
          setResume(target == null && saved != null && saved > 1 && saved < prepared.book.pages.length ? saved : null);
        }
      } finally {
        preparingRef.current = false;
        setPreparing(false);
      }
    };
  });
  useEffect(() => {
    if (phase !== 'reading') return;
    const onKey = (e: KeyboardEvent) => {
      const r = sceneRef.current?.reading;
      if (!r) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') r.next();
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') r.prev();
      else if (e.key === 'Home') r.goTo(0);
      else if (e.key === 'End') r.goTo(r.n - 1);
      else if (e.key === 'Escape') {
        if (photo) setPhoto(null);
        else if (link) setLink(null);
        else backRef.current();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // 캔버스 접근성 이름 (캔버스는 직접 만들어 붙이므로)
  const canvasLabel = p.gallery ? 'Design gallery' : c.a11yShelf(shownYear, yearBooks.length);
  useEffect(() => {
    canvasRef.current?.setAttribute('aria-label', canvasLabel);
  }, [canvasLabel, ready]);

  // ── 선반 구성 ──
  const shelfKey = useMemo(
    () => (p.gallery ? `gallery:${lang}` : `${shownYear}:${lang}:${yearBooks.map((b) => `${b.id}|${b.thickness}|${b.status}`).join(',')}`),
    [p.gallery, shownYear, lang, yearBooks]
  );
  const firstBuild = useRef(true);
  useEffect(() => {
    const s = sceneRef.current;
    if (!ready || !s) return;
    if (s.shelfKey === shelfKey) return;
    s.shelfKey = shelfKey;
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
      } else if (sceneRef.current?.shelfKey === shelfKey) {
        playIds(plan.animate.map((b) => b.id));
        p.onToast?.(c.completedToast(plan.animate.length));
      } else pendingCompletion.current = plan.animate.map((b) => b.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, books, seenSet, p.nowMs, p.gallery]);
  useEffect(() => {
    if (!ready || !pendingCompletion.current || sceneRef.current?.shelfKey !== shelfKey) return;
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
      debugPrograms: () => sceneRef.current?.debugPrograms() ?? [],
      benchmark: (n) => sceneRef.current?.benchmark(n) ?? null,
      bookIds: () => sceneRef.current?.getBookIds() ?? [],
      screenPositionOf: (id) => sceneRef.current?.screenPositionOf(id) ?? null,
      state: () => sceneRef.current?.state ?? 'none',
      finishAll: () => sceneRef.current?.finishAll(),
      read: (id, recordId) => {
        const s = sceneRef.current;
        if (!s) return;
        if (id && s.selectedId !== id) {
          if (s.state !== 'idle') {
            s.finishAll();
            s.returnBook();
            s.finishAll();
          }
          pendingRecord.current = recordId ?? null;
          pendingOpen.current = true;
          s.select(id);
          return;
        }
        void startReadingRef.current(recordId);
      },
      next: () => sceneRef.current?.reading?.next(),
      prev: () => sceneRef.current?.reading?.prev(),
      goTo: (q) => sceneRef.current?.reading?.goTo(q),
      first: () => sceneRef.current?.reading?.goTo(0),
      last: () => {
        const r = sceneRef.current?.reading;
        if (r) r.goTo(r.n - 1);
      },
      closeBook: () => sceneRef.current?.endReading(true),
      readingState: () => {
        const r = sceneRef.current?.reading;
        const pr = readerRef.current;
        if (!r || !pr) return null;
        const s = r.stats();
        return {
          spread: r.spread,
          spreads: r.S,
          focus: r.focus,
          visible: r.focus === 'left' ? [2 * r.spread - 1] : r.focus === 'right' ? [2 * r.spread] : [2 * r.spread - 1, 2 * r.spread],
          page: r.focus === 'left' ? 2 * r.spread - 1 : 2 * r.spread,
          pages: r.n,
          zoom: r.zoom,
          single: r.single,
          stats: s,
          toc: pr.prepared.book.toc.map((t) => ({ recordId: t.recordId, page: t.page, sealed: t.sealed })),
        };
      },
      holdTurn: (dir, theta, v0) => sceneRef.current?.reading?.holdTurn(dir, theta, v0) ?? false,
      releaseHold: () => sceneRef.current?.reading?.releaseHold(),
      setZoom: (z) => sceneRef.current?.reading?.setZoom(z),
      updateDiaryHighlights: (id, text, highlights) => sceneRef.current?.reading?.textures.updateDiaryHighlights(id, text, highlights) ?? 0,
      readingTexts: () => readerRef.current?.prepared.book.pages.map((pg) => pg.items.map((it) => (it.t === 'text' ? it.text : it.t === 'photo' ? `[photo:${it.photo.src}]` : '')).join('\n')) ?? [],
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
    if (s.state === 'reading') {
      setChrome(false);
      setResume(null);
      s.endReading(true);
      try {
        if (window.history.state?.bookshelfBook) window.history.back();
      } catch {
        // ignore
      }
      return;
    }
    if (s.state === 'presented' || s.state === 'open') {
      s.returnBook();
      try {
        if (window.history.state?.bookshelfBook) window.history.back();
      } catch {
        // ignore
      }
    }
  };

  useEffect(() => {
    backRef.current = back;
  });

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
              {(p.getBookContent || p.loadBookContent) && (
                <button type="button" data-testid="fallback-read" onClick={() => openFallback(b)} className="ml-2 px-2.5 py-1 rounded-full bg-[#6B1724] text-amber-50 text-[11.5px] font-serif-warm">
                  {getReaderCopy(lang).ui.read}
                </button>
              )}
            </li>
          ))}
        </ul>
        {fallbackBook && fallbackContent && <FallbackReader model={fallbackBook} content={fallbackContent} lang={lang} onClose={() => setFallbackBook(null)} />}
      </div>
    );
  }

  const empty = !p.gallery && books.length === 0;

  return (
    <div className="relative w-full h-full overflow-hidden select-none" data-testid="bookshelf-view" data-phase={phase} data-year={shownYear} data-ready={ready ? '1' : '0'}>
      <div ref={hostRef} className="absolute inset-0" />

      {/* 연도 선택 (우측 상단 왁스·구슬·책장 스위치 아래 배치) */}
      {!p.gallery && phase === 'idle' && years.length > 1 && (
        <div className="absolute top-16 right-4 z-10 flex max-w-[calc(100%-2rem)] justify-end gap-1.5 overflow-x-auto no-scrollbar" data-testid="bookshelf-years">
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

      {/* 3D 에셋 첫 프레임 준비 전까지 깔끔한 로딩 화면 유지 → 첫 프레임이 그려지면 부드럽게 걷힌다 */}
      {!failed && (
        <div
          aria-hidden={shown}
          data-testid="bookshelf-placeholder"
          className={`absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-[#F8F5EE] via-[#F3EDE2] to-[#EBE2D4] text-stone-600 transition-opacity duration-300 ${
            shown ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div className="w-8 h-8 border-2 border-[#6B1724] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-serif-warm font-medium">
            {lang === 'ko' ? '3D 책장을 준비하는 중...' : 'Preparing 3D bookshelf…'}
          </span>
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
          className="absolute top-16 right-4 z-20 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/90 border border-stone-200 text-[12px] font-sans-ui text-stone-700 shadow-sm"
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
                    disabled={preparing}
                    onClick={() => {
                      if (p.getBookContent || p.loadBookContent) void startReadingRef.current();
                      else {
                        soundEngine.playPaperRustle();
                        sceneRef.current?.open();
                      }
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-[13px] font-serif-warm font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
                  >
                    <BookOpen className="w-4 h-4" /> {preparing ? getReaderCopy(lang).ui.preparing : p.getBookContent || p.loadBookContent ? getReaderCopy(lang).ui.read : c.open}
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

      {/* 펼쳐 읽기 */}
      {reader && (
        <BookReaderOverlay
          lang={lang}
          book={reader.prepared.book}
          content={reader.prepared.content}
          state={readState}
          chrome={chrome && phase === 'reading'}
          onChrome={setChrome}
          resumePage={phase === 'reading' ? resume : null}
          onResume={() => {
            if (resume != null) sceneRef.current?.reading?.goTo(resume);
            setResume(null);
          }}
          onDismissResume={() => setResume(null)}
          photo={photo}
          onPhoto={setPhoto}
          link={link}
          onLink={setLink}
          onClose={back}
          onNext={() => sceneRef.current?.reading?.next()}
          onPrev={() => sceneRef.current?.reading?.prev()}
          onGoTo={(q) => sceneRef.current?.reading?.goTo(q)}
          onZoom={(z) => sceneRef.current?.reading?.setZoom(z)}
          edge={edge}
          reduced={reduced}
        />
      )}
      <div ref={probeRef} aria-hidden="true" className="absolute pointer-events-none invisible" style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }} />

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
