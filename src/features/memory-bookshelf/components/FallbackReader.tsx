'use client';

/**
 * WebGL 을 쓸 수 없을 때의 대체 읽기 화면
 * 같은 조판 · 같은 쪽 그림을 평면으로 보여 준다 (넘기기 연출 없이 쪽 단위 이동).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, X, List } from 'lucide-react';
import type { BookModel } from '../types';
import type { BookContent } from '../reader/types';
import { getReaderCopy } from '../reader/readerCopy';
import { DESIGN_BY_ID } from '../designs';
import { prepareReading, type PreparedBook } from '../render/prepareReading';
import { renderPageCanvas } from '../render/pageRender';

export default function FallbackReader({ model, content, lang, onClose }: { model: BookModel; content: BookContent; lang: 'ko' | 'en'; onClose: () => void }) {
  const c = getReaderCopy(lang);
  const [prep, setPrep] = useState<PreparedBook | null>(null);
  const [page, setPage] = useState(0);
  const [toc, setToc] = useState(false);
  const [, setTick] = useState(0);
  const [w, setW] = useState(360);
  useEffect(() => {
    let alive = true;
    prepareReading(model, content, DESIGN_BY_ID[model.designId].aspect * 0.94).then((p) => alive && setPrep(p));
    return () => {
      alive = false;
    };
  }, [model, content]);
  useEffect(() => {
    const on = () => setW(Math.min(window.innerWidth, 1100));
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const two = w >= 760;
  const n = prep?.book.pages.length ?? 0;
  const shown = useMemo(() => (two ? (page % 2 === 0 ? [page - 1, page] : [page, page + 1]) : [page]).filter((q) => q >= 0 && q < n), [two, page, n]);
  const urls = useMemo(() => {
    if (!prep) return [];
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const cssW = two ? w / 2 - 16 : w - 24;
    return shown.map((q) => {
      const cv = renderPageCanvas(prep.book.pages[q], prep.input.theme, { widthPx: Math.round(cssW * dpr), pageW: prep.book.pageW, pageH: prep.book.pageH, photos: prep.input.photos });
      return { q, url: cv.toDataURL('image/png') };
    });
  }, [prep, shown, w, two]);
  // 사진이 늦게 오면 다시 그림
  useEffect(() => {
    if (!prep) return;
    const srcs = shown.flatMap((q) => prep.book.pages[q].items.flatMap((it) => (it.t === 'photo' ? [it.photo.src] : [])));
    Promise.all(srcs.map((s) => prep.input.photos.load(s))).then(() => setTick((t) => t + 1));
  }, [prep, shown]);
  const step = two ? 2 : 1;
  const go = (d: number) => setPage((p0) => Math.max(0, Math.min(n - 1, p0 + d * step)));
  return (
    <div className="fixed inset-0 z-50 bg-[#2A1D14] flex flex-col" data-testid="fallback-reader">
      <div className="flex items-center gap-2 px-3 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] pb-2 text-amber-50">
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/10 text-[12.5px]">
          <X className="w-4 h-4" /> {c.ui.close}
        </button>
        <p className="flex-1 truncate text-center text-[12.5px] font-serif-warm">{c.ui.fallbackTitle} · {content.monthTitle} · {content.title}</p>
        <button type="button" onClick={() => setToc((t) => !t)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/10 text-[12.5px]">
          <List className="w-4 h-4" /> {c.toc}
        </button>
      </div>
      {toc && prep && (
        <ul className="mx-3 mb-2 max-h-[40vh] overflow-y-auto rounded-xl bg-[#FBF6EA] divide-y divide-[#E8DFCB]">
          {prep.book.toc.map((e) => (
            <li key={e.recordId}>
              <button type="button" onClick={() => { setPage(e.page); setToc(false); }} className="w-full flex gap-3 px-3 py-2 text-left text-[13px] font-serif-warm text-stone-700">
                <span className="w-16 text-stone-500 text-[11.5px]">{e.date}</span>
                <span className="flex-1 truncate">{e.title}</span>
                <span className="text-stone-400 text-[11.5px]">{e.folio}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex-1 min-h-0 flex items-center justify-center gap-1 px-2 overflow-auto">
        {!prep && <div className="w-7 h-7 border-2 border-amber-200 border-t-transparent rounded-full animate-spin" />}
        {urls.map(({ q, url }) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={q} src={url} alt={prep?.book.pages[q].plain ?? ''} className="max-h-full shadow-xl" style={{ width: two ? w / 2 - 16 : w - 24 }} />
        ))}
      </div>
      <div className="flex items-center justify-center gap-3 py-2 pb-[calc(env(safe-area-inset-bottom,0px)+0.6rem)] text-white/90">
        <button type="button" onClick={() => go(-1)} aria-label={c.ui.prev} className="p-2 rounded-full bg-white/10">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <span className="text-[12px] tabular-nums">{c.ui.pages(shown.map((q) => q + 1).join('–') || '–', n)}</span>
        <button type="button" onClick={() => go(1)} aria-label={c.ui.next} className="p-2 rounded-full bg-white/10">
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}
