'use client';

/**
 * 펼쳐 읽기 화면의 최소 UI (3D 책 위에 얹힘)
 * - 위: 책 덮기 · 제목 · 차례 · 처음으로 (필요할 때만 나타나고 몇 초 뒤 사라짐)
 * - 아래: 현재 쪽 / 전체 (항상 작게)
 * - 차례 패널 · 읽던 곳 이어 읽기 · 사진 크게 보기 · 링크 확인
 * - 스크린 리더: 지금 보이는 쪽의 평문 (봉인된 내용은 조판 단계에서 이미 빠져 있다)
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, List, ChevronsLeft, ChevronLeft, ChevronRight, Lock, ExternalLink, Copy, ZoomIn } from 'lucide-react';
import type { PaginatedBook, ReaderPhoto, BookContent } from '../reader/types';
import { getReaderCopy } from '../reader/readerCopy';
import type { ReadingState } from '../render/readingSession';
import { drawPreviewPhoto } from '../render/pageRender';

export interface ReaderOverlayProps {
  lang: 'ko' | 'en';
  book: PaginatedBook;
  content: BookContent;
  state: ReadingState | null;
  chrome: boolean;
  onChrome: (v: boolean) => void;
  resumePage: number | null;
  onResume: () => void;
  onDismissResume: () => void;
  photo: ReaderPhoto | null;
  onPhoto: (p: ReaderPhoto | null) => void;
  link: string | null;
  onLink: (u: string | null) => void;
  onClose: () => void;
  onNext: () => void;
  onPrev: () => void;
  onGoTo: (page: number) => void;
  onZoom: (z: number) => void;
  edge: { dir: 1 | -1; n: number } | null;
  reduced: boolean;
}

function safeUrl(u: string): string | null {
  try {
    const x = new URL(u);
    return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : null;
  } catch {
    return null;
  }
}

function photoSrc(src: string): string {
  if (src.startsWith('preview-photo://')) return drawPreviewPhoto(src, 1400).toDataURL('image/jpeg', 0.9);
  return src;
}

export default function BookReaderOverlay(p: ReaderOverlayProps) {
  const c = getReaderCopy(p.lang);
  const u = c.ui;
  const [toc, setToc] = useState(false);
  const [copied, setCopied] = useState(false);
  const [bigZoom, setBigZoom] = useState(false);
  const n = p.book.pages.length;
  const st = p.state;
  const visible = (st?.visible ?? []).filter((q) => q >= 0 && q < n);
  const label = visible.length ? visible.map((q) => q + 1).join('–') : u.cover;
  const plain = visible.map((q) => p.book.pages[q]?.plain ?? '').join('\n\n');
  const curRecord = p.book.pages[visible[visible.length - 1] ?? 0]?.recordIds[0] ?? null;

  // 메뉴는 몇 초 뒤 사라진다 (차례·시트가 열려 있으면 유지)
  const hideTimer = useRef(0);
  const onChromeRef = useRef(p.onChrome);
  useEffect(() => {
    onChromeRef.current = p.onChrome;
  });
  useEffect(() => {
    window.clearTimeout(hideTimer.current);
    if (p.chrome && !toc) hideTimer.current = window.setTimeout(() => onChromeRef.current(false), 3600);
    return () => window.clearTimeout(hideTimer.current);
  }, [p.chrome, toc]);

  // 끝·처음 알림: 같은 알림 번호(n)는 1.3초 뒤 숨김
  const [hiddenEdge, setHiddenEdge] = useState(0);
  useEffect(() => {
    if (!p.edge) return;
    const n0 = p.edge.n;
    const t = window.setTimeout(() => setHiddenEdge(n0), 1300);
    return () => window.clearTimeout(t);
  }, [p.edge]);
  const edgeMsg = p.edge && p.edge.n !== hiddenEdge ? (p.edge.dir === 1 ? u.lastEdge : u.firstEdge) : null;

  const photoUrl = useMemo(() => (p.photo ? photoSrc(p.photo.src) : null), [p.photo]);
  const link = p.link ? safeUrl(p.link) : null;
  const fade = { duration: p.reduced ? 0 : 0.22 };

  return (
    <div className="absolute inset-0 z-30 pointer-events-none" data-testid="reader" data-spread={st?.spread ?? -1} data-pages={n} data-focus={st?.focus ?? ''}>
      {/* 위 메뉴 */}
      <AnimatePresence>
        {p.chrome && (
          <motion.div
            key="top"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={fade}
            className="absolute inset-x-0 top-0 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] px-3 pointer-events-auto"
            data-testid="reader-chrome"
          >
            <div className="mx-auto max-w-xl flex items-center gap-2 rounded-full bg-[#1E150F]/70 backdrop-blur-md border border-white/10 px-2 py-1.5 text-amber-50 shadow-lg">
              <button type="button" data-testid="reader-close" onClick={p.onClose} aria-label={u.close} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full hover:bg-white/10 text-[12.5px] font-serif-warm">
                <X className="w-4 h-4" /> {u.close}
              </button>
              <p className="flex-1 min-w-0 truncate text-center text-[12.5px] font-serif-warm opacity-90">
                {p.content.monthTitle} · {p.content.title}
              </p>
              <button type="button" data-testid="reader-first" onClick={() => p.onGoTo(0)} aria-label={u.first} className="p-2 rounded-full hover:bg-white/10">
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button type="button" data-testid="reader-toc" onClick={() => setToc(true)} aria-label={u.toc} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full hover:bg-white/10 text-[12.5px] font-serif-warm">
                <List className="w-4 h-4" /> {u.toc}
              </button>
            </div>
            <p className="mt-2 mx-auto w-fit px-3 py-1 rounded-full bg-black/35 text-white/80 text-[10.5px] font-sans-ui">{u.hint}</p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 아래: 쪽 표시 + (데스크톱·접근성) 넘기기 버튼 */}
      <div className={`absolute inset-x-0 bottom-0 pb-[calc(env(safe-area-inset-bottom,0px)+0.6rem)] flex items-center justify-center gap-2 pointer-events-none transition-opacity ${st ? 'opacity-100' : 'opacity-0'}`}>
        <button type="button" data-testid="reader-prev" onClick={p.onPrev} aria-label={u.prev} className={`pointer-events-auto p-1.5 rounded-full bg-black/30 text-white/85 transition ${p.chrome ? 'opacity-100' : 'opacity-0 sm:opacity-60'}`}>
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          data-testid="reader-page"
          onClick={() => p.onChrome(!p.chrome)}
          className="pointer-events-auto px-3 py-1 rounded-full bg-black/35 text-white/90 text-[11.5px] font-sans-ui tabular-nums tracking-wide"
          aria-live="off"
        >
          {u.pages(label, n)}
        </button>
        <button type="button" data-testid="reader-next" onClick={p.onNext} aria-label={u.next} className={`pointer-events-auto p-1.5 rounded-full bg-black/30 text-white/85 transition ${p.chrome ? 'opacity-100' : 'opacity-0 sm:opacity-60'}`}>
          <ChevronRight className="w-4 h-4" />
        </button>
        {st && st.zoom > 1.1 && (
          <button type="button" data-testid="reader-fit" onClick={() => p.onZoom(1)} className="pointer-events-auto absolute right-3 px-2.5 py-1 rounded-full bg-black/35 text-white/90 text-[11px] font-sans-ui">
            {u.zoomOut}
          </button>
        )}
        {st && st.zoom <= 1.1 && p.chrome && (
          <button type="button" data-testid="reader-zoom" onClick={() => p.onZoom(2)} aria-label={u.zoomIn} className="pointer-events-auto absolute right-3 p-1.5 rounded-full bg-black/30 text-white/85">
            <ZoomIn className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* 끝·처음 알림 */}
      <AnimatePresence>
        {edgeMsg && (
          <motion.p key="edge" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} className="absolute left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom,0px)+3.2rem)] px-3 py-1.5 rounded-full bg-black/55 text-white text-[12px] font-sans-ui" data-testid="reader-edge">
            {edgeMsg}
          </motion.p>
        )}
      </AnimatePresence>

      {/* 읽던 곳 */}
      <AnimatePresence>
        {p.resumePage != null && (
          <motion.div key="resume" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={fade} className="absolute left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom,0px)+3.1rem)] pointer-events-auto flex items-center gap-1 rounded-full bg-[#FDFBF5] border border-[#E3DCC9] shadow-lg pl-3 pr-1 py-1">
            <button type="button" data-testid="reader-resume" onClick={p.onResume} className="text-[12.5px] font-serif-warm text-[#6B1724] font-bold">
              {u.resume(p.resumePage + 1)}
            </button>
            <button type="button" onClick={p.onDismissResume} aria-label={u.dismiss} className="p-1 rounded-full text-stone-400 hover:text-stone-600">
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 차례 */}
      <AnimatePresence>
        {toc && (
          <motion.div key="toc" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} className="absolute inset-0 pointer-events-auto bg-black/40" onClick={() => setToc(false)} data-testid="reader-toc-panel">
            <motion.div
              initial={{ y: 30 }}
              animate={{ y: 0 }}
              exit={{ y: 30 }}
              transition={fade}
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-x-0 bottom-0 max-h-[72%] overflow-y-auto rounded-t-2xl bg-[#FBF6EA] border-t border-[#E3DCC9] px-4 pt-4 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] shadow-2xl"
            >
              <div className="mx-auto max-w-md">
                <h3 className="text-center font-serif-warm font-bold text-[16px] text-stone-800">{c.toc}</h3>
                <p className="text-center text-[11.5px] font-sans-ui text-stone-500 mb-3">
                  {p.content.monthTitle} · {p.content.title}
                </p>
                <ul className="divide-y divide-[#E8DFCB]">
                  {p.book.toc.map((e) => (
                    <li key={e.recordId}>
                      <button
                        type="button"
                        data-testid="reader-toc-item"
                        data-page={e.page}
                        data-sealed={e.sealed ? '1' : '0'}
                        onClick={() => {
                          setToc(false);
                          p.onGoTo(e.page);
                        }}
                        className={`w-full flex items-center gap-3 py-2.5 text-left ${curRecord === e.recordId ? 'text-[#6B1724]' : 'text-stone-700'}`}
                      >
                        <span className="w-[4.4rem] shrink-0 text-[11.5px] font-sans-ui text-stone-500 tabular-nums">{e.date}</span>
                        {e.sealed && <Lock className="w-3.5 h-3.5 text-stone-400 shrink-0" />}
                        <span className={`flex-1 min-w-0 truncate font-serif-warm text-[14px] ${e.sealed ? 'text-stone-400' : ''}`}>{e.title}</span>
                        <span className="text-[11.5px] font-sans-ui text-stone-400 tabular-nums">{e.folio}</span>
                      </button>
                    </li>
                  ))}
                  {!p.book.toc.length && <li className="py-6 text-center text-[13px] text-stone-500 font-serif-warm">{c.colophonEmpty}</li>}
                </ul>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" data-testid="reader-toc-first" onClick={() => { setToc(false); p.onGoTo(0); }} className="py-2 rounded-xl border border-stone-300 bg-white text-[12.5px] font-serif-warm text-stone-700">
                    {u.first}
                  </button>
                  <button type="button" data-testid="reader-toc-last" onClick={() => { setToc(false); p.onGoTo(n - 1); }} className="py-2 rounded-xl border border-stone-300 bg-white text-[12.5px] font-serif-warm text-stone-700">
                    {u.last}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 사진 크게 보기 */}
      <AnimatePresence>
        {p.photo && photoUrl && (
          <motion.div key="photo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} className="absolute inset-0 pointer-events-auto bg-black/90 flex flex-col" data-testid="reader-photo" onClick={() => { setBigZoom(false); p.onPhoto(null); }}>
            <div className="flex justify-end p-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)]">
              <button type="button" aria-label={u.dismiss} className="p-2 rounded-full bg-white/10 text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center" onClick={(e) => { e.stopPropagation(); setBigZoom((z) => !z); }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photoUrl} alt={p.photo.caption ?? u.photoTitle} className={bigZoom ? 'max-w-none w-[220%]' : 'max-w-full max-h-full object-contain'} draggable={false} />
            </div>
            {p.photo.caption && <p className="px-5 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] text-center text-white/85 text-[13px] font-serif-warm">{p.photo.caption}</p>}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 링크 확인 */}
      <AnimatePresence>
        {p.link && (
          <motion.div key="link" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} className="absolute inset-0 pointer-events-auto bg-black/40" onClick={() => p.onLink(null)} data-testid="reader-link">
            <div onClick={(e) => e.stopPropagation()} className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-[#FBF6EA] px-4 pt-4 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] shadow-2xl">
              <div className="mx-auto max-w-md">
                <p className="text-[11.5px] font-sans-ui text-stone-500">{u.linkTitle}</p>
                <p className="mt-1 text-[13px] font-mono text-stone-800 break-all" data-testid="reader-link-url">{p.link}</p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <button type="button" onClick={() => p.onLink(null)} className="py-2 rounded-xl border border-stone-300 bg-white text-[12.5px] font-serif-warm text-stone-700">
                    {u.dismiss}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(p.link ?? '');
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1400);
                      } catch {
                        // 복사 불가 환경
                      }
                    }}
                    className="py-2 rounded-xl border border-stone-300 bg-white text-[12.5px] font-serif-warm text-stone-700 inline-flex items-center justify-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" /> {copied ? u.copied : u.copy}
                  </button>
                  <button
                    type="button"
                    disabled={!link}
                    data-testid="reader-link-open"
                    onClick={() => link && window.open(link, '_blank', 'noopener,noreferrer')}
                    className="py-2 rounded-xl bg-[#6B1724] text-amber-50 text-[12.5px] font-serif-warm font-bold inline-flex items-center justify-center gap-1 disabled:opacity-40"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> {u.openLink}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 스크린 리더: 지금 보이는 쪽 */}
      <div className="sr-only" aria-live="polite" data-testid="reader-a11y">
        {u.pages(label, n)}
        {'\n'}
        {plain}
      </div>
    </div>
  );
}
