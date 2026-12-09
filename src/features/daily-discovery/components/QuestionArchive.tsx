'use client';

/**
 * 서재 · 오늘의 질문 — 두 사람의 문답집
 *
 * - 입력은 buildQuestionArchive()로 시청자 기준 마스킹이 끝난 entries만 받는다.
 *   (봉인된 상대 답변은 entry에 존재하지 않으므로 목록·상세·검색 어디에도 나타날 수 없다)
 * - Firestore 등 저장소와 무관한 순수 UI 컴포넌트라 운영 서재(ArchiveModal)와 프리뷰에서 함께 쓴다.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookHeart, ChevronRight, Link2, Lock, MailOpen, MailQuestionMark, Search, X } from 'lucide-react';
import type { DiscoveryAnswer, DiscoveryCategory } from '../types';
import { DISCOVERY_CATEGORIES, DISCOVERY_CATEGORY_ORDER, getCategoryLabel, getQuestionText } from '../questions';
import { getKstDateKey, getKstParts, kstTimestamp } from '../schedule';
import { getLinkHostLabel } from '../rules';
import {
  filterQuestionArchive,
  listArchiveMonths,
  summarizeQuestionArchive,
  type QuestionArchiveEntry,
} from '../archive';
import { getArchiveCopy, getDiscoveryCopy, type ArchiveCopy } from '../copy';
import type { RevealMember } from './DiscoveryReveal';
import { useLanguage } from '@/lib/i18n';
import { soundEngine } from '@/lib/audio';

const PAGE = 20;
const BURGUNDY = '#6B1724';
const EN_WEEKDAYS: Record<string, string> = { 일: 'Sun', 월: 'Mon', 화: 'Tue', 수: 'Wed', 목: 'Thu', 금: 'Fri', 토: 'Sat' };

function dateLabel(dateKey: string, lang: 'ko' | 'en'): string {
  const p = getKstParts(kstTimestamp(dateKey, 12));
  if (lang === 'en') {
    const month = new Date(p.year, p.month - 1, 1).toLocaleDateString('en-US', { month: 'short' });
    return `${month} ${p.day} (${EN_WEEKDAYS[p.weekday] ?? p.weekday})`;
  }
  return `${p.month}월 ${p.day}일 (${p.weekday})`;
}

const isLong = (a: DiscoveryAnswer | null) => Boolean(a && a.status === 'SEALED' && (a.text.length > 90 || a.photos.length > 0));

/* ------------------------------------------------------------------ */
/* 작은 조각들                                                           */
/* ------------------------------------------------------------------ */

function MiniSeal({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block w-3.5 h-3.5 rounded-full shadow-[0_1px_1.5px_rgba(61,11,20,0.35)] ${className}`}
      style={{ background: 'radial-gradient(circle at 35% 35%, #9E2A3C 0%, #6B1724 55%, #3D0B14 100%)' }}
    />
  );
}

function CategoryTag({ category, lang }: { category: DiscoveryCategory; lang: 'ko' | 'en' }) {
  const meta = DISCOVERY_CATEGORIES[category];
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-sans-ui text-stone-600 whitespace-nowrap">
      <span aria-hidden="true">{meta.emoji}</span>
      {getCategoryLabel(category, lang)}
    </span>
  );
}

/** 목록용 답변 미리보기 (줄 수 제한) */
function AnswerPreview({
  name,
  answer,
  sealedState,
  isMine,
  copy,
}: {
  name: string;
  answer: DiscoveryAnswer | null;
  /** 상대방 봉인 상태 (공개 전에만 전달) */
  sealedState?: 'SEALED_DONE' | 'SEALED_WAITING';
  isMine: boolean;
  copy: ArchiveCopy;
}) {
  let body: React.ReactNode;
  if (sealedState) {
    body = (
      <div className="flex items-start gap-1.5 pt-0.5" data-testid="archive-sealed-partner">
        <MiniSeal className="mt-0.5 shrink-0" />
        <div className="min-w-0">
          <p className="text-[12.5px] font-serif-warm font-bold text-stone-700">{copy.sealedAnswer}</p>
          <p className="text-[11px] font-sans-ui text-stone-500">
            {sealedState === 'SEALED_DONE' ? copy.partnerDone : copy.partnerWaiting}
          </p>
        </div>
      </div>
    );
  } else if (!answer) {
    body = <p className="text-[12.5px] font-serif-warm text-stone-400 italic">{isMine ? copy.myWaiting : copy.noAnswer}</p>;
  } else if (answer.status === 'SKIPPED') {
    body = <p className="text-[12.5px] font-serif-warm text-stone-400 italic">{copy.skipped}</p>;
  } else {
    body = (
      <>
        {answer.text && (
          <p className="text-[13.5px] leading-[1.65] font-serif-warm text-stone-800 whitespace-pre-wrap break-words line-clamp-4">
            {answer.text}
          </p>
        )}
        {(answer.photos.length > 0 || answer.link) && (
          <div className="mt-2 flex items-center gap-1.5 flex-wrap">
            {answer.photos.slice(0, 2).map((p, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={i}
                src={p.src}
                alt=""
                className={`w-9 h-9 object-cover bg-stone-100 border-2 border-white shadow-[0_1px_3px_rgba(0,0,0,0.18)] ${i % 2 ? 'rotate-2' : '-rotate-2'}`}
              />
            ))}
            {answer.photos.length > 2 && (
              <span className="text-[10.5px] font-sans-ui text-stone-500">+{answer.photos.length - 2}</span>
            )}
            {answer.link && (
              <span className="inline-flex items-center gap-0.5 max-w-full text-[10.5px] font-sans-ui text-amber-900/80">
                <Link2 className="w-3 h-3 shrink-0" />
                <span className="truncate max-w-[6.5rem]">{getLinkHostLabel(answer.link)}</span>
              </span>
            )}
          </div>
        )}
      </>
    );
  }
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[10.5px] font-sans-ui tracking-wide text-stone-500 flex items-center gap-1">
        <span className="font-semibold text-stone-600 truncate">{name}</span>
      </p>
      {body}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 목록 카드 (문답집 한 쪽)                                                */
/* ------------------------------------------------------------------ */

function EntryCard({
  entry,
  me,
  partner,
  lang,
  copy,
  onOpen,
}: {
  entry: QuestionArchiveEntry;
  me: RevealMember;
  partner: RevealMember;
  lang: 'ko' | 'en';
  copy: ArchiveCopy;
  onOpen: () => void;
}) {
  const sealed = !entry.revealed;
  const showMore = isLong(entry.mine) || isLong(entry.partner);
  return (
    <motion.li layout="position" initial={false}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${copy.detailAria} · ${dateLabel(entry.dateKey, lang)}`}
        data-testid="archive-entry"
        data-date={entry.dateKey}
        data-state={sealed ? 'sealed' : 'revealed'}
        className={`group relative w-full text-left rounded-2xl border transition-[border-color,box-shadow] cursor-pointer overflow-hidden
          ${sealed ? 'bg-[#FBF7EF] border-[#E6D9C6] border-dashed' : 'paper-texture border-[#E8DFD3] hover:border-[#6B1724]/35 hover:shadow-md'}`}
      >
        {/* 문답집 제본선 */}
        <span aria-hidden="true" className="absolute left-0 top-3 bottom-3 w-[3px] rounded-r-full" style={{ background: sealed ? '#D9C7AE' : `${BURGUNDY}B3` }} />
        <div className="pl-4 pr-3.5 pt-3 pb-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-sans-ui text-stone-500 whitespace-nowrap">{dateLabel(entry.dateKey, lang)}</span>
              {entry.question && (
                <>
                  <span className="w-px h-2.5 bg-stone-300" aria-hidden="true" />
                  <CategoryTag category={entry.question.category} lang={lang} />
                </>
              )}
            </div>
            {sealed ? (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-sans-ui text-[#6B1724]/80 whitespace-nowrap">
                <Lock className="w-3 h-3" />
                {copy.sealedBadge}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-sans-ui text-amber-900/70 whitespace-nowrap">
                <MailOpen className="w-3 h-3" />
                {copy.revealedBadge}
              </span>
            )}
          </div>

          <p className="mt-2 flex gap-1.5 font-serif-warm font-bold text-[15px] leading-snug break-keep text-stone-900">
            <span className="shrink-0 text-[#6B1724]" aria-hidden="true">Q.</span>
            {entry.question ? (
              <span data-testid="archive-question">{getQuestionText(entry.question, lang)}</span>
            ) : (
              <span className="inline-flex items-center gap-1 text-stone-400 font-normal">
                <MailQuestionMark className="w-3.5 h-3.5" />
                {getDiscoveryCopy(lang).unopenedQuestion}
              </span>
            )}
          </p>

          {/* 두 사람의 답을 나란히 */}
          <div className="mt-3 grid grid-cols-2 gap-0">
            <div className="pr-3 min-w-0">
              <AnswerPreview name={me.name} answer={entry.mine} isMine copy={copy} />
            </div>
            <div className="pl-3 min-w-0 border-l border-dashed border-[#DDCDB8]">
              <AnswerPreview
                name={partner.name}
                answer={entry.partner}
                sealedState={entry.revealed ? undefined : entry.partnerState === 'SEALED_DONE' ? 'SEALED_DONE' : 'SEALED_WAITING'}
                isMine={false}
                copy={copy}
              />
            </div>
          </div>

          {showMore && (
            <p className="mt-2.5 flex justify-end items-center gap-0.5 text-[11px] font-sans-ui text-stone-500 group-hover:text-[#6B1724]">
              {copy.readMore}
              <ChevronRight className="w-3 h-3" />
            </p>
          )}
        </div>
      </button>
    </motion.li>
  );
}

/* ------------------------------------------------------------------ */
/* 상세 화면                                                             */
/* ------------------------------------------------------------------ */

function FullAnswer({
  name,
  answer,
  sealedState,
  isMine,
  revealed,
  copy,
  onZoom,
}: {
  name: string;
  answer: DiscoveryAnswer | null;
  sealedState?: 'SEALED_DONE' | 'SEALED_WAITING';
  isMine: boolean;
  revealed: boolean;
  copy: ArchiveCopy;
  onZoom: (src: string) => void;
}) {
  return (
    <section className="min-w-0 rounded-2xl bg-[#FFFDF9] border border-[#EADFCF] px-4 pt-3 pb-4">
      <header className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[12px] font-sans-ui font-semibold text-stone-600">{name}</span>
        {isMine && !revealed && answer && (
          <span className="text-[10.5px] font-sans-ui text-stone-400">{copy.onlyMeNote}</span>
        )}
      </header>
      {sealedState ? (
        <div className="flex items-center gap-2.5 py-2" data-testid="archive-sealed-partner">
          <MiniSeal className="w-5 h-5" />
          <div>
            <p className="text-[13.5px] font-serif-warm font-bold text-stone-700">{copy.sealedAnswer}</p>
            <p className="text-[11.5px] font-sans-ui text-stone-500">{sealedState === 'SEALED_DONE' ? copy.partnerDone : copy.partnerWaiting}</p>
          </div>
        </div>
      ) : !answer ? (
        <p className="text-[14px] font-serif-warm text-stone-400 italic">{isMine && !revealed ? copy.myWaiting : copy.noAnswer}</p>
      ) : answer.status === 'SKIPPED' ? (
        <p className="text-[14px] font-serif-warm text-stone-400 italic">{copy.skipped}</p>
      ) : (
        <div className="space-y-3">
          {answer.text && (
            <p className="text-[15px] sm:text-[15.5px] leading-[1.8] font-serif-warm text-stone-800 whitespace-pre-wrap break-words">
              {answer.text}
            </p>
          )}
          {answer.photos.length > 0 && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              {answer.photos.map((p, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => onZoom(p.src)}
                  aria-label={copy.zoomPhoto}
                  className={`bg-white p-1.5 pb-5 shadow-md border border-stone-200/80 cursor-zoom-in active:scale-[0.98] transition-transform ${i % 2 ? 'rotate-[1.2deg]' : '-rotate-[1.5deg]'}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.src} alt="" className="w-full aspect-square object-cover bg-stone-100 sepia-[0.08]" />
                </button>
              ))}
            </div>
          )}
          {answer.link && (
            <a
              href={answer.link}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[12px] font-sans-ui hover:bg-amber-100"
            >
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{getLinkHostLabel(answer.link)}</span>
            </a>
          )}
        </div>
      )}
    </section>
  );
}

function EntryDetail({
  entry,
  me,
  partner,
  lang,
  copy,
  onClose,
  onOpenDiary,
}: {
  entry: QuestionArchiveEntry;
  me: RevealMember;
  partner: RevealMember;
  lang: 'ko' | 'en';
  copy: ArchiveCopy;
  onClose: () => void;
  onOpenDiary?: (diaryId: string) => void;
}) {
  const [zoom, setZoom] = useState<string | null>(null);
  const revealedDate = entry.revealedAt ? dateLabel(getKstDateKey(Date.parse(entry.revealedAt)), lang) : null;
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-stone-900/50 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.article
        role="dialog"
        aria-modal="true"
        aria-label={copy.detailAria}
        data-testid="archive-detail"
        initial={{ y: 36, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 28, opacity: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full sm:max-w-2xl max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-3xl paper-texture border border-[#E8DFC8] shadow-2xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between px-4 sm:px-6 py-3 bg-[#FFFDF9]/95 backdrop-blur-sm border-b border-[#EFE6D8]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 text-[12px] font-sans-ui text-stone-600 hover:text-stone-900"
          >
            <ChevronRight className="w-3.5 h-3.5 rotate-180" />
            {copy.back}
          </button>
          <button type="button" onClick={onClose} aria-label={copy.close} className="p-1.5 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-200/60">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 sm:px-6 pt-4 pb-[max(env(safe-area-inset-bottom,0px),1.5rem)] space-y-4">
          <div className="flex items-center gap-2 text-[12px] font-sans-ui text-stone-500">
            <span>{dateLabel(entry.dateKey, lang)}</span>
            {entry.question && (
              <>
                <span className="w-px h-3 bg-stone-300" aria-hidden="true" />
                <CategoryTag category={entry.question.category} lang={lang} />
              </>
            )}
            <span className="ml-auto inline-flex items-center gap-1 text-[11px]">
              {entry.revealed ? (
                <>
                  <MailOpen className="w-3 h-3 text-amber-800" />
                  {copy.revealedBadge}
                </>
              ) : (
                <>
                  <Lock className="w-3 h-3 text-[#6B1724]" />
                  {copy.sealedBadge}
                </>
              )}
            </span>
          </div>

          <h3 className="flex gap-2 font-serif-warm font-bold text-[18px] sm:text-[19px] leading-snug break-keep text-stone-900">
            <span className="shrink-0 text-[#6B1724]" aria-hidden="true">Q.</span>
            {entry.question ? getQuestionText(entry.question, lang) : <span className="text-stone-400 font-normal">{getDiscoveryCopy(lang).unopenedQuestion}</span>}
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <FullAnswer name={me.name} answer={entry.mine} isMine revealed={entry.revealed} copy={copy} onZoom={setZoom} />
            <FullAnswer
              name={partner.name}
              answer={entry.partner}
              sealedState={entry.revealed ? undefined : entry.partnerState === 'SEALED_DONE' ? 'SEALED_DONE' : 'SEALED_WAITING'}
              isMine={false}
              revealed={entry.revealed}
              copy={copy}
              onZoom={setZoom}
            />
          </div>

          {entry.revealed ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
              {revealedDate && <p className="text-[11.5px] font-sans-ui text-stone-500">{copy.revealedOn(revealedDate)}</p>}
              {entry.linkedDiaryId && onOpenDiary && (
                <button
                  type="button"
                  data-testid="archive-open-diary"
                  onClick={() => onOpenDiary(entry.linkedDiaryId as string)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6B1724] hover:bg-[#851E2E] text-white text-[13px] font-serif-warm font-semibold shadow-sm active:scale-[0.98] transition-all"
                >
                  <BookHeart className="w-4 h-4" />
                  {copy.openDiary}
                </button>
              )}
            </div>
          ) : (
            <p className="text-[12px] font-serif-warm text-stone-500 text-center py-1">
              {entry.question ? copy.sealedHint : copy.unopenedHint}
            </p>
          )}
        </div>
      </motion.article>

      <AnimatePresence>
        {zoom && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] bg-stone-950/85 flex items-center justify-center p-5"
            onClick={() => setZoom(null)}
          >
            <button
              type="button"
              aria-label={copy.close}
              className="absolute top-[max(env(safe-area-inset-top,0px),1rem)] right-4 w-9 h-9 rounded-full bg-white/15 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="bg-white p-2.5 pb-8 shadow-2xl max-w-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={zoom} alt="" className="max-h-[70dvh] max-w-[85vw] object-contain" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* 본체                                                                 */
/* ------------------------------------------------------------------ */

export interface QuestionArchiveProps {
  /** buildQuestionArchive() 결과 (시청자 기준 마스킹 완료) */
  entries: QuestionArchiveEntry[];
  me: RevealMember;
  partner: RevealMember;
  /** 공개된 문답 → 연결된 교환일기로 이동 */
  onOpenDiary?: (diaryId: string) => void;
  /** 교환일기 → 문답 이동 시 바로 열 날짜 */
  focusDateKey?: string | null;
}

export default function QuestionArchive({ entries, me, partner, onOpenDiary, focusDateKey }: QuestionArchiveProps) {
  const { language } = useLanguage();
  const lang: 'ko' | 'en' = language === 'en' ? 'en' : 'ko';
  const copy = getArchiveCopy(lang);

  const [category, setCategory] = useState<DiscoveryCategory | null>(null);
  const [monthKey, setMonthKey] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [openKey, setOpenKey] = useState<string | null>(focusDateKey ?? null);

  // 일기 → 문답 이동: 대상 날짜가 바뀌면 그 문답을 바로 연다
  useEffect(() => {
    if (focusDateKey) queueMicrotask(() => setOpenKey(focusDateKey));
  }, [focusDateKey]);

  const summary = useMemo(() => summarizeQuestionArchive(entries), [entries]);
  const months = useMemo(() => listArchiveMonths(entries), [entries]);
  const filtered = useMemo(() => filterQuestionArchive(entries, { category, monthKey, query }), [entries, category, monthKey, query]);
  const visible = filtered.slice(0, limit);
  const groups = useMemo(() => {
    const out: { monthKey: string; items: QuestionArchiveEntry[] }[] = [];
    for (const e of visible) {
      const last = out[out.length - 1];
      if (last && last.monthKey === e.monthKey) last.items.push(e);
      else out.push({ monthKey: e.monthKey, items: [e] });
    }
    return out;
  }, [visible]);
  const monthTotals = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of filtered) m.set(e.monthKey, (m.get(e.monthKey) ?? 0) + 1);
    return m;
  }, [filtered]);

  const openEntry = entries.find((e) => e.dateKey === openKey) ?? null;
  const hasFilter = Boolean(category || monthKey || query.trim());

  const resetPaging = () => setLimit(PAGE);
  const pickCategory = (c: DiscoveryCategory | null) => {
    setCategory(c);
    resetPaging();
    soundEngine.playTileSlideSound();
  };
  const pickMonth = (m: string | null) => {
    setMonthKey(m);
    resetPaging();
    soundEngine.playTileSlideSound();
  };

  const chip = (active: boolean) =>
    `shrink-0 px-3 py-1.5 rounded-full border text-[12px] font-sans-ui whitespace-nowrap transition-colors cursor-pointer ${
      active ? 'bg-[#6B1724] border-[#6B1724] text-white' : 'bg-white/70 border-[#E3D8C8] text-stone-600 hover:border-[#6B1724]/40 hover:text-stone-900'
    }`;

  return (
    <div className="space-y-4" data-testid="question-archive">
      {/* 문답집 표지 */}
      <div className="relative rounded-2xl paper-texture border border-[#E8DFD3] px-5 py-4 overflow-hidden">
        <span aria-hidden="true" className="absolute left-0 inset-y-0 w-1.5" style={{ background: `linear-gradient(90deg, ${BURGUNDY}, #8E2A3A)` }} />
        <p className="text-[11px] font-sans-ui tracking-[0.2em] text-stone-400">
          {me.name} · {partner.name}
        </p>
        <h3 className="mt-0.5 font-serif-warm font-extrabold text-[19px] text-stone-900">{copy.bookTitle}</h3>
        <div className="mt-2 flex items-end justify-between gap-3 flex-wrap">
          <p className="font-serif-warm text-stone-700 text-[14px]" data-testid="archive-together-count" data-count={summary.answeredTogether}>
            {lang === 'ko' ? (
              <>
                함께 답한 질문 <strong className="text-[22px] leading-none text-[#6B1724] font-extrabold align-[-2px]">{summary.answeredTogether}</strong>개
              </>
            ) : (
              <>
                <strong className="text-[22px] leading-none text-[#6B1724] font-extrabold align-[-2px]">{summary.answeredTogether}</strong> answered together
              </>
            )}
          </p>
          <p className="text-[11px] font-sans-ui text-stone-500">{copy.totals(summary.total, summary.sealed)}</p>
        </div>
      </div>

      {entries.length > 0 && (
        <div className="space-y-2.5">
          {/* 검색 */}
          <label className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/80 border border-[#E3D8C8] focus-within:border-[#6B1724]/50 transition-colors">
            <Search className="w-4 h-4 text-stone-400 shrink-0" />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                resetPaging();
              }}
              placeholder={copy.searchPlaceholder}
              data-testid="archive-search"
              className="flex-1 min-w-0 bg-transparent outline-none text-[14px] font-serif-warm text-stone-800 placeholder:text-stone-400"
            />
            {query && (
              <button type="button" aria-label={copy.clearSearch} onClick={() => setQuery('')} className="text-stone-400 hover:text-stone-700">
                <X className="w-4 h-4" />
              </button>
            )}
          </label>

          {/* 카테고리 */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar touch-pan-x -mx-1 px-1" role="tablist" aria-label="category">
            <button type="button" className={chip(!category)} onClick={() => pickCategory(null)} data-testid="archive-cat-ALL">
              {copy.allCategories}
            </button>
            {DISCOVERY_CATEGORY_ORDER.map((c) => (
              <button key={c} type="button" className={chip(category === c)} onClick={() => pickCategory(c)} data-testid={`archive-cat-${c}`}>
                <span aria-hidden="true">{DISCOVERY_CATEGORIES[c].emoji}</span> {getCategoryLabel(c, lang)}
              </button>
            ))}
          </div>

          {/* 월별 */}
          {months.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar touch-pan-x -mx-1 px-1">
              <button type="button" className={chip(!monthKey)} onClick={() => pickMonth(null)} data-testid="archive-month-ALL">
                {copy.allMonths}
              </button>
              {months.map((m) => (
                <button
                  key={m.monthKey}
                  type="button"
                  className={chip(monthKey === m.monthKey)}
                  onClick={() => pickMonth(m.monthKey)}
                  data-testid={`archive-month-${m.monthKey}`}
                >
                  {copy.monthLabel(m.monthKey)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {entries.length === 0 ? (
        <div className="py-14 px-4 text-center">
          <div className="w-14 h-14 rounded-full bg-amber-100/70 text-[#6B1724] flex items-center justify-center mx-auto mb-3 shadow-inner">
            <BookHeart className="w-7 h-7 opacity-80" />
          </div>
          <h4 className="font-serif-warm font-bold text-stone-800 text-base mb-1">{copy.emptyTitle}</h4>
          <p className="text-xs text-stone-500 max-w-xs mx-auto leading-relaxed font-serif-warm">{copy.emptySub}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-12 text-center space-y-3" data-testid="archive-no-result">
          <p className="font-serif-warm text-stone-600 text-sm">{copy.noResult}</p>
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setCategory(null);
                setMonthKey(null);
                setQuery('');
              }}
              className="px-3.5 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-sans-ui text-stone-700 hover:bg-stone-50"
            >
              {copy.resetFilters}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map((g) => (
            <section key={g.monthKey} aria-label={copy.monthLabel(g.monthKey)}>
              <div className="flex items-center gap-3 mb-2.5 px-0.5">
                <h4 className="font-serif-warm font-bold text-[14px] text-stone-800 whitespace-nowrap">{copy.monthLabel(g.monthKey)}</h4>
                <span className="flex-1 h-px bg-gradient-to-r from-[#D9C9B3] to-transparent" aria-hidden="true" />
                <span className="text-[11px] font-sans-ui text-stone-400">{copy.countSuffix(monthTotals.get(g.monthKey) ?? g.items.length)}</span>
              </div>
              <ul className="space-y-3">
                {g.items.map((e) => (
                  <EntryCard
                    key={e.dateKey}
                    entry={e}
                    me={me}
                    partner={partner}
                    lang={lang}
                    copy={copy}
                    onOpen={() => {
                      soundEngine.playPaperRustle();
                      setOpenKey(e.dateKey);
                    }}
                  />
                ))}
              </ul>
            </section>
          ))}
          {filtered.length > limit && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => setLimit((l) => l + PAGE)}
                className="px-4 py-2 rounded-xl border border-[#E3D8C8] bg-white text-[12px] font-sans-ui text-stone-700 hover:border-[#6B1724]/40"
              >
                {copy.loadMore} ({filtered.length - limit})
              </button>
            </div>
          )}
        </div>
      )}

      <AnimatePresence>
        {openEntry && (
          <EntryDetail
            key={openEntry.dateKey}
            entry={openEntry}
            me={me}
            partner={partner}
            lang={lang}
            copy={copy}
            onClose={() => setOpenKey(null)}
            onOpenDiary={
              onOpenDiary
                ? (id) => {
                    setOpenKey(null);
                    onOpenDiary(id);
                  }
                : undefined
            }
          />
        )}
      </AnimatePresence>
    </div>
  );
}
