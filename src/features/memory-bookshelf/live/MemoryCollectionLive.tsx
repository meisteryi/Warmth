'use client';

/**
 * 추억 감상 화면 — [왁스 | 구슬 | 책장]
 *
 * - 왁스 · 구슬: 기존 MemoryJarView 를 그대로 쓴다 (교환일기만 수집 — 변경 없음).
 * - 책장: 교환일기 · 오늘의 질문 · 감사일기를 월별 책으로 (이 화면에서만 세 종류를 모은다).
 * - NEXT_PUBLIC_MEMORY_BOOKSHELF_ENABLED=false 면 책장 버튼 자체가 없고 기존 화면과 같다.
 * - 책장 쪽에서 오류가 나면 이 영역만 접고 기존 유리병으로 돌아간다 (교환일기에는 영향 없음).
 */
import { useEmotionalRoom } from '@/features/emotional-memories/useEmotionalRoom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { RoomData } from '@/types/diary';
import type { JarItemStyle } from '@/features/memory-jar-3d/types';
import { db } from '@/lib/firebase';
import { getOrCreateUserId } from '@/lib/roomService';
import { useLanguage } from '@/lib/i18n';
import { hapticFeedback } from '@/lib/haptics';
import { soundEngine } from '@/lib/audio';
import FeatureBoundary from '@/components/FeatureBoundary';
import BookshelfView, { type BookshelfApi } from '../components/BookshelfView';
import LiveHighlightCollection from '@/features/emotional-memories/LiveHighlightCollection';
import { bookIdOf } from '../books';
import { watchReadingHighlights } from '@/features/emotional-memories/watchReadingHighlights';
import type { BookshelfViewProps } from '../components/BookshelfView';
import { useLiveShelf } from './useLiveShelf';
import { emptyPrefs, loadLocalPrefs, mergePrefs, saveLocalPrefs, saveRemotePrefs, type BookshelfPrefs, type CollectionMode } from './prefs';

export const MEMORY_BOOKSHELF_ENABLED = process.env.NEXT_PUBLIC_MEMORY_BOOKSHELF_ENABLED !== 'false';

const MODES: { id: CollectionMode; ko: string; en: string }[] = [
  { id: 'wax', ko: '왁스', en: 'Wax' },
  { id: 'marble', ko: '구슬', en: 'Marble' },
  { id: 'bookshelf', ko: '책장', en: 'Books' },
];

export interface JarSlotProps {
  initialItemStyle?: JarItemStyle;
  onItemStyleChange: (s: JarItemStyle) => void;
  bookshelfOption?: { label: string; onSelect: () => void };
}

interface Props {
  roomCode: string;
  roomData: RoomData | null | undefined;
  userName: string;
  partnerName: string;
  /** 기존 MemoryJarView 를 그리는 함수 (page.tsx 의 dynamic import 를 그대로 사용) */
  renderJar: (p: JarSlotProps) => React.ReactNode;
  onToast?: (msg: string) => void;
}

declare global {
  interface Window {
    __bookshelf?: BookshelfApi | null;
  }
}

function useClock(ms = 60000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    const onVis = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [ms]);
  return now;
}

/** 개인 설정: 로컬 즉시 + 방 문서에 가끔 (기기 변경 대비) */
function usePrefs(roomCode: string, uid: string, roomData: RoomData | null | undefined) {
  const remoteRaw = (roomData?.memberInfo?.[uid] as { bookshelf?: unknown } | undefined)?.bookshelf;
  const [prefs, setPrefs] = useState<BookshelfPrefs>(() => {
    const local = uid ? loadLocalPrefs(roomCode, uid) : emptyPrefs();
    return remoteRaw !== undefined ? mergePrefs(local, remoteRaw) : local;
  });
  const merged = useRef(remoteRaw !== undefined);
  useEffect(() => {
    if (merged.current || !uid || remoteRaw === undefined) return;
    merged.current = true;
    setPrefs((p) => mergePrefs(p, remoteRaw));
  }, [remoteRaw, uid]);

  const lastRemote = useRef<string>('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(prefs);
  useEffect(() => {
    latest.current = prefs;
    if (uid) saveLocalPrefs(roomCode, uid, prefs);
  }, [prefs, roomCode, uid]);

  const flushRemote = useCallback(
    (delayMs = 2000) => {
      if (!uid) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const p = latest.current;
        const sig = JSON.stringify([p.mode, p.seen, p.readPos]);
        if (sig === lastRemote.current) return;
        lastRemote.current = sig;
        saveRemotePrefs(db, roomCode, uid, p).catch((e) => {
          lastRemote.current = '';
          console.warn('[Bookshelf] prefs sync skipped:', e);
        });
      }, delayMs);
    },
    [roomCode, uid]
  );
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        const p = latest.current;
        if (uid && JSON.stringify([p.mode, p.seen, p.readPos]) !== lastRemote.current) saveRemotePrefs(db, roomCode, uid, p).catch(() => {});
      }
    },
    [roomCode, uid]
  );

  const update = useCallback(
    (fn: (p: BookshelfPrefs) => BookshelfPrefs, sync: 'now' | 'later' | 'local' = 'later') => {
      setPrefs((p) => ({ ...fn(p), updatedAt: Date.now() }));
      if (sync !== 'local') flushRemote(sync === 'now' ? 300 : 2000);
    },
    [flushRemote]
  );
  return { prefs, update, flushRemote };
}

function LiveBookshelf({ roomCode, roomData, userName, partnerName, lang, prefs, update, flushRemote, onMode, onToast }: {
  roomCode: string;
  roomData: RoomData | null | undefined;
  userName: string;
  partnerName: string;
  lang: 'ko' | 'en';
  prefs: BookshelfPrefs;
  update: ReturnType<typeof usePrefs>['update'];
  flushRemote: ReturnType<typeof usePrefs>['flushRemote'];
  onMode: (m: CollectionMode) => void;
  onToast?: (msg: string) => void;
}) {
  const nowMs = useClock();
  const shelf = useLiveShelf({ roomCode, roomData, userName, partnerName, lang });
  const [reading, setReading] = useState(false);
  const [showHighlights, setShowHighlights] = useState(false);
  const readingApi = useRef<BookshelfApi | null>(null);
  const emotionalRoom = useEmotionalRoom(roomCode);
  const highlightsEnabled = emotionalRoom && process.env.NEXT_PUBLIC_SENTENCE_HIGHLIGHTS === 'true' && roomCode !== '777777';
  const subscribeReadingHighlights = useCallback<NonNullable<BookshelfViewProps['subscribeReadingHighlights']>>(
    (book, apply) => watchReadingHighlights(roomCode, book, apply), [roomCode],
  );

  const markSeen = useCallback((ids: string[]) => update((p) => ({ ...p, seen: [...new Set([...p.seen, ...ids])] })), [update]);
  const setReadPos = useCallback((id: string, page: number) => update((p) => ({ ...p, readPos: { ...p.readPos, [id]: page } }), 'local'), [update]);
  const readingPosition = useCallback((id: string) => prefs.readPos[id] ?? null, [prefs.readPos]);
  const onReadingChange = useCallback(
    (r: boolean) => {
      setReading(r);
      if (!r) flushRemote(1000); // 책을 덮을 때 읽던 면을 한 번에 남긴다
    },
    [flushRemote]
  );

  return (
    <div className="relative w-full h-[calc(100dvh-4.25rem)] sm:h-[calc(100vh-4.5rem)] min-h-[480px] overflow-hidden bg-gradient-to-b from-[#F8F5EE] via-[#F3EDE2] to-[#EBE2D4]" data-testid="collection-view" data-mode="bookshelf">
      {/* 표지 영문 서체 (Cinzel · Cormorant Garamond — SIL OFL). App Router: React 가 head 로 올려 한 번만 불러온다 */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link
        rel="stylesheet"
        precedence="default"
        href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;600;700&family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&display=swap"
      />
      <div className="absolute inset-0 pointer-events-none paper-texture opacity-60" />
      <ModePill mode="bookshelf" lang={lang} hidden={reading} onMode={onMode} />
      {shelf.ready ? (
        <div className="absolute inset-0">
          <BookshelfView
            coupleId={roomCode}
            records={shelf.records}
            nowMs={nowMs}
            lang={lang}
            seen={prefs.seen}
            onMarkSeen={markSeen}
            loadBookContent={shelf.loadBookContent}
            readingPosition={readingPosition}
            onReadingPosition={setReadPos}
            onReadingChange={onReadingChange}
            subscribeReadingHighlights={highlightsEnabled ? subscribeReadingHighlights : undefined}
            onToast={onToast}
            onApi={(api) => {
              readingApi.current = api;
              if (process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST) window.__bookshelf = api;
            }}
          />
          {highlightsEnabled && !reading && <button type="button"
            className="absolute left-4 top-4 z-30 rounded-full border border-stone-300 bg-[#faf7f2] px-3 py-2 text-sm shadow-xs cursor-pointer"
            onClick={() => setShowHighlights(true)}>마음에 담은 문장</button>}
          <AnimatePresence>
            {highlightsEnabled && showHighlights && shelf.diaries && (
              <motion.div
                key={`highlights-overlay-${roomCode}`}
                initial={{ opacity: 0, y: 14, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.99 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-0 z-40"
              >
                <LiveHighlightCollection
                  room={roomCode}
                  diaries={shelf.diaries}
                  onClose={() => setShowHighlights(false)}
                  onRead={(diary, month) => {
                    setShowHighlights(false);
                    readingApi.current?.read(bookIdOf(roomCode, 'DIARY', month), diary);
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-stone-500" data-testid="bookshelf-loading">
          <div className="w-8 h-8 border-2 border-[#6B1724] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-serif-warm font-medium">{lang === 'ko' ? '책장을 정리하는 중...' : 'Arranging the shelf…'}</span>
        </div>
      )}
    </div>
  );
}

function ModePill({ mode, lang, hidden, onMode }: { mode: CollectionMode; lang: 'ko' | 'en'; hidden?: boolean; onMode: (m: CollectionMode) => void }) {
  return (
    <div className={`absolute top-4 right-4 z-30 transition-opacity ${hidden ? 'opacity-0 pointer-events-none' : ''}`} aria-hidden={hidden}>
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
            onClick={() => {
              if (m.id === mode) return;
              hapticFeedback.light();
              soundEngine.playTileSlideSound();
              onMode(m.id);
            }}
            className={`relative z-10 py-1.5 text-[11px] font-serif-warm font-bold text-center rounded-full transition-colors cursor-pointer ${mode === m.id ? 'text-amber-50' : 'text-stone-600 hover:text-stone-900'}`}
          >
            {m[lang]}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function MemoryCollectionLive({ roomCode, roomData, userName, partnerName, renderJar, onToast }: Props) {
  const { language } = useLanguage();
  const lang: 'ko' | 'en' = language === 'en' ? 'en' : 'ko';
  // 기기 UID (책장 설정을 사람별로 나눈다)
  const uid = useMemo(() => (typeof window === 'undefined' ? '' : getOrCreateUserId()), []);
  const { prefs, update, flushRemote } = usePrefs(roomCode, uid, roomData);
  const [crashed, setCrashed] = useState(false);
  const mode: CollectionMode = MEMORY_BOOKSHELF_ENABLED && !crashed ? (prefs.mode ?? 'wax') : prefs.mode === 'marble' ? 'marble' : 'wax';

  const setMode = useCallback(
    (m: CollectionMode) => {
      update((p) => ({ ...p, mode: m }), 'later');
    },
    [update]
  );

  if (mode !== 'bookshelf') {
    return (
      <>
        {renderJar({
          // 마지막으로 고른 왁스 · 구슬 (없으면 설정의 기본값)
          initialItemStyle: prefs.mode === 'marble' || prefs.mode === 'wax' ? prefs.mode : undefined,
          onItemStyleChange: (s) => setMode(s),
          bookshelfOption: MEMORY_BOOKSHELF_ENABLED && !crashed ? { label: lang === 'ko' ? '책장' : 'Books', onSelect: () => setMode('bookshelf') } : undefined,
        })}
      </>
    );
  }
  return (
    <FeatureBoundary name="MemoryBookshelf" fallback={<CrashToJar onCrash={() => setCrashed(true)} />}>
      <LiveBookshelf
        roomCode={roomCode}
        roomData={roomData}
        userName={userName}
        partnerName={partnerName}
        lang={lang}
        prefs={prefs}
        update={update}
        flushRemote={flushRemote}
        onMode={setMode}
        onToast={onToast}
      />
    </FeatureBoundary>
  );
}

function CrashToJar({ onCrash }: { onCrash: () => void }) {
  useEffect(() => {
    onCrash();
  }, [onCrash]);
  return null;
}
