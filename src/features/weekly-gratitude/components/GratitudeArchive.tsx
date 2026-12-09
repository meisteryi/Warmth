'use client';

/**
 * 서재 '감사일기' 탭
 * - 주차별 기록 (최신순, 월별 묶음), 두 사람의 노트, 사진, 봉인·공개 상태
 * - 날짜·내용 검색 (보이는 내용만), 월별 조회, 누적 감사 기록 개수
 * - 공개 전 상대 노트는 내용·개수 모두 표시하지 않는다
 */
import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight, Clover, Lock, PencilLine, Search, X } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import type { GratitudeMember } from '../types';
import {
  filterGratitudeArchive,
  listGratitudeMonths,
  summarizeGratitudeArchive,
  type GratitudeArchiveEntry,
} from '../archive';
import { getGratitudeCopy } from '../copy';
import GratitudeEntryNote, { PhotoZoom } from './GratitudeEntryNote';
import { SAGE } from './GratitudeNoteArt';

const PAGE = 20;

function stateLabel(e: GratitudeArchiveEntry, c: ReturnType<typeof getGratitudeCopy>) {
  return {
    REVEALED: c.stateRevealed,
    WAITING_PARTNER: c.stateWaitingPartner,
    WAITING_ME: c.stateWaitingMe,
    EMPTY: c.stateEmpty,
  }[e.state];
}

function MiniList({ entry, emptyText }: { entry: GratitudeArchiveEntry['mine']; emptyText: string }) {
  const { language } = useLanguage();
  const c = getGratitudeCopy(language);
  if (!entry) return <p className="text-[12px] font-serif-warm text-stone-400">{emptyText}</p>;
  const shown = entry.items.slice(0, 3);
  const photos = entry.items.filter((i) => i.photo?.src).slice(0, 3);
  return (
    <div className="space-y-1">
      <ul className="space-y-0.5">
        {shown.map((it) => (
          <li key={it.id} className="flex items-start gap-1.5 text-[12.5px] font-serif-warm text-stone-700 leading-snug">
            <span className="mt-[6px] w-1 h-1 rounded-full shrink-0" style={{ background: SAGE }} />
            <span className="line-clamp-2 break-keep">{it.text}</span>
          </li>
        ))}
      </ul>
      {entry.items.length > 3 && <p className="text-[11px] text-stone-400 font-sans-ui">{c.more(entry.items.length - 3)}</p>}
      {photos.length > 0 && (
        <div className="flex gap-1 pt-0.5">
          {photos.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p.id} src={p.photo!.src} alt="" className="w-9 h-9 object-cover rounded-sm border border-[#E3D8C5]" />
          ))}
        </div>
      )}
    </div>
  );
}

export default function GratitudeArchive({
  entries,
  me,
  partner,
  onWrite,
}: {
  entries: GratitudeArchiveEntry[];
  me: GratitudeMember;
  partner: GratitudeMember;
  onWrite?: (weekKey: string) => void;
}) {
  const { language } = useLanguage();
  const lang = language === 'en' ? 'en' : 'ko';
  const c = getGratitudeCopy(lang);
  const [query, setQuery] = useState('');
  const [month, setMonth] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  const summary = useMemo(() => summarizeGratitudeArchive(entries), [entries]);
  const months = useMemo(() => listGratitudeMonths(entries), [entries]);
  const filtered = useMemo(() => filterGratitudeArchive(entries, { monthKey: month, query }), [entries, month, query]);
  const visible = filtered.slice(0, limit);
  const groups = useMemo(() => {
    const map = new Map<string, GratitudeArchiveEntry[]>();
    for (const e of visible) map.set(e.monthKey, [...(map.get(e.monthKey) ?? []), e]);
    return [...map.entries()];
  }, [visible]);
  const detail = entries.find((e) => e.weekKey === openKey) ?? null;

  const chip = (on: boolean) =>
    `shrink-0 px-3 py-1.5 rounded-full text-[12px] font-sans-ui border transition ${
      on ? 'bg-[#3F5A3D] border-[#3F5A3D] text-white' : 'bg-white border-[#DDD3BF] text-stone-600 hover:border-[#3F5A3D]/50'
    }`;

  return (
    <div className="space-y-4" data-testid="gratitude-archive">
      {/* 표지 */}
      <div className="relative rounded-2xl border border-[#DCD3BD] bg-[#FDFBF5] paper-texture shadow-xs px-5 py-4 overflow-hidden">
        <span className="absolute left-0 top-0 bottom-0 w-1.5" style={{ background: SAGE }} />
        <p className="text-[11px] font-sans-ui text-stone-500">
          {me.name} · {partner.name}
        </p>
        <h3 className="mt-0.5 font-serif-warm font-bold text-stone-900 text-[18px] flex items-center gap-1.5">
          <Clover className="w-4 h-4" style={{ color: SAGE }} /> {c.bookTitle}
        </h3>
        <div className="mt-1.5 flex items-end justify-between gap-2">
          <p className="font-serif-warm text-stone-700 text-[13.5px]" data-testid="gratitude-total" data-count={summary.totalMoments}>
            {c.totalMoments(summary.totalMoments)}
          </p>
          <p className="text-[11px] font-sans-ui text-stone-400">{c.weeksLine(summary.weeks, summary.revealedWeeks)}</p>
        </div>
      </div>

      {/* 검색 */}
      <label className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#DDD3BF] bg-white focus-within:border-[#3F5A3D]">
        <Search className="w-4 h-4 text-stone-400" />
        <input
          type="text"
          inputMode="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE);
          }}
          placeholder={c.search}
          data-testid="gratitude-search"
          className="flex-1 min-w-0 bg-transparent text-[14px] font-serif-warm focus:outline-none placeholder:text-stone-400"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="clear" className="text-stone-400 hover:text-stone-700">
            <X className="w-4 h-4" />
          </button>
        )}
      </label>

      {/* 월별 */}
      {months.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 touch-pan-x">
          <button type="button" data-testid="gratitude-month-ALL" className={chip(!month)} onClick={() => setMonth(null)}>
            {c.allMonths}
          </button>
          {months.map((m) => (
            <button
              key={m.monthKey}
              type="button"
              data-testid={`gratitude-month-${m.monthKey}`}
              className={chip(month === m.monthKey)}
              onClick={() => setMonth(m.monthKey)}
            >
              {c.monthLabel(m.monthKey)} · {m.count}
            </button>
          ))}
        </div>
      )}

      {entries.length === 0 ? (
        <p className="text-center text-[13px] font-serif-warm text-stone-500 py-10">{c.empty}</p>
      ) : filtered.length === 0 ? (
        <p className="text-center text-[13px] font-serif-warm text-stone-500 py-10" data-testid="gratitude-no-result">
          {c.noResult}
        </p>
      ) : (
        groups.map(([mk, list]) => (
          <section key={mk} className="space-y-2.5">
            <div className="flex items-center gap-3">
              <h4 className="font-serif-warm text-[14px] text-stone-800 shrink-0">{c.monthLabel(mk)}</h4>
              <span className="flex-1 h-px bg-gradient-to-r from-stone-300 to-transparent" />
            </div>
            {list.map((e) => (
              <motion.button
                key={e.weekKey}
                type="button"
                layout
                data-testid="gratitude-entry"
                data-week={e.weekKey}
                data-state={e.state}
                onClick={() => setOpenKey(e.weekKey)}
                className="w-full text-left rounded-2xl border border-[#E3DCC9] bg-[#FFFDF8] shadow-xs hover:border-[#3F5A3D]/40 transition px-4 py-3.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11.5px] font-sans-ui">
                  <span className="text-stone-500">
                    <b className="font-serif-warm text-stone-800 text-[13px]">{e.title}</b> · {e.range}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${
                      e.state === 'REVEALED'
                        ? 'border-[#C9D8C2] bg-[#EEF3EA] text-[#3F5A3D]'
                        : 'border-[#E6DECB] bg-[#F7F3EA] text-stone-500'
                    }`}
                  >
                    {e.state === 'REVEALED' ? <Clover className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                    {stateLabel(e, c)}
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-stone-500 mb-1">{me.name}</p>
                    <MiniList entry={e.mine} emptyText={c.mineNotYet} />
                  </div>
                  <div className="min-w-0 border-l border-dashed border-[#DCCFB8] pl-3">
                    <p className="text-[11px] font-semibold text-stone-500 mb-1">{partner.name}</p>
                    {e.partner ? (
                      <MiniList entry={e.partner} emptyText={c.partnerNotYet} />
                    ) : e.partnerSealed ? (
                      <p className="inline-flex items-start gap-1 text-[12px] font-serif-warm text-stone-500" data-testid="gratitude-sealed-partner">
                        <Lock className="w-3 h-3 mt-0.5 shrink-0" /> {c.partnerSealedHidden}
                      </p>
                    ) : (
                      <p className="text-[12px] font-serif-warm text-stone-400">{c.partnerNotYet}</p>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex justify-end">
                  <ChevronRight className="w-4 h-4 text-stone-300" />
                </div>
              </motion.button>
            ))}
          </section>
        ))
      )}

      {filtered.length > limit && (
        <button
          type="button"
          onClick={() => setLimit((n) => n + PAGE)}
          className="w-full py-2.5 rounded-xl border border-[#DDD3BF] text-[13px] font-serif-warm text-stone-600 bg-white"
        >
          …
        </button>
      )}

      {/* 상세 */}
      <AnimatePresence>
        {detail && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[72] flex items-end sm:items-center justify-center bg-stone-900/55 backdrop-blur-xs"
            onClick={(ev) => ev.target === ev.currentTarget && setOpenKey(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              data-testid="gratitude-detail"
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 30, opacity: 0 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl bg-[#FAF7EF] paper-texture border border-[#E3DCC9] shadow-2xl px-5 pt-5 pb-[max(env(safe-area-inset-bottom,0px),1.25rem)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11.5px] font-sans-ui text-[#3F5A3D]">{detail.range}</p>
                  <h3 className="mt-0.5 font-serif-warm font-bold text-[18px] text-stone-900">{detail.title}</h3>
                  <p className="mt-0.5 text-[12px] font-sans-ui text-stone-500">
                    {stateLabel(detail, c)}
                    {detail.revealedAt ? ` · ${c.revealedOn(new Date(detail.revealedAt).toLocaleDateString(lang === 'en' ? 'en-US' : 'ko-KR', { timeZone: 'Asia/Seoul' }))}` : ''}
                  </p>
                </div>
                <button type="button" onClick={() => setOpenKey(null)} aria-label={c.close} className="p-1.5 -mr-1 rounded-full hover:bg-stone-200/60 text-stone-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-5 grid gap-5 sm:grid-cols-2">
                <GratitudeEntryNote name={me.name} entry={detail.mine} emptyText={c.mineNotYet} tilt={-0.6} onZoom={setZoom} />
                <GratitudeEntryNote
                  name={partner.name}
                  entry={detail.partner}
                  sealedHiddenText={detail.partnerSealed ? c.partnerSealedHidden : null}
                  emptyText={c.partnerNotYet}
                  tilt={0.6}
                  onZoom={setZoom}
                />
              </div>
              {!detail.mine && onWrite && (
                <button
                  type="button"
                  data-testid="gratitude-detail-write"
                  onClick={() => {
                    setOpenKey(null);
                    onWrite(detail.weekKey);
                  }}
                  className="mt-5 w-full py-3 rounded-xl bg-[#6B1724] text-amber-50 text-[13.5px] font-serif-warm font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <PencilLine className="w-4 h-4" /> {c.writeNow}
                </button>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <PhotoZoom src={zoom} onClose={() => setZoom(null)} />
    </div>
  );
}
