'use client';

/**
 * 홈 화면 '감사일기' 카드
 * - 일요일 08:00(KST)에 접힌 감사 노트가 도착 → 눌러 펼치면 안내 문구와 작성 버튼
 * - 이번 주 감사한 순간 개수(내 것), 두 사람 봉인 상태(개수 비교 없음)
 * - 두 사람 모두 봉인하면 '함께 열린 감사일기 보기'
 * - '지난 행복 꺼내보기'
 */
import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, ChevronRight, Clover, Feather, Lock, PackageOpen, PencilLine } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import { soundEngine } from '@/lib/audio';
import { formatKstClock } from '../../daily-discovery/schedule';
import type { GratitudeMember, GratitudeWeek } from '../types';
import { formatWeekRange, formatWeekTitle, getNextGratitudeArrivalMs, isArrivalSunday } from '../schedule';
import { isGratitudeOpenedBy, isGratitudeRevealed, isGratitudeSealedBy } from '../rules';
import { getGratitudeCopy } from '../copy';
import GratitudeNoteArt, { SAGE } from './GratitudeNoteArt';

export interface GratitudeHomeCardProps {
  nowMs: number;
  week: GratitudeWeek | null;
  me: GratitudeMember;
  partner: GratitudeMember;
  /** 내 이번 주 감사한 순간 수 (봉인했으면 봉인본, 아니면 초안) */
  myCount: number;
  hasDraft: boolean;
  /** 아직 내가 봉인하지 않은 지난 주들 (오래된 순) */
  olderPendingWeekKeys: string[];
  revealedMomentCount: number;
  onOpenNote: (weekKey: string) => void;
  onWrite: (weekKey: string) => void;
  onViewReveal: (weekKey: string) => void;
  onOpenJar: () => void;
  /** 일요일 오전 8시(KST) 전까지 메인 화면 편지 잠금 */
  lockedUntilSunday?: boolean;
  onLockedClick?: () => void;
  /** 테스트 패널: 접힌 노트부터 다시 재생 */
  replayToken?: number;
  forceFolded?: boolean;
  timeScale?: number;
}

function nextArrivalLabel(ms: number, lang: 'ko' | 'en') {
  const next = getNextGratitudeArrivalMs(ms);
  const days = Math.ceil((next - ms) / 86400000);
  if (lang === 'en') return days <= 1 ? 'tomorrow 8 AM' : `Sunday 8 AM (in ${days} days)`;
  return days <= 1 ? '내일 오전 8시' : `일요일 오전 8시 (${days}일 후)`;
}

function StatusChip({ name, label, done }: { name: string; label: string; done: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-sans-ui border ${
        done ? 'bg-[#EEF3EA] border-[#C9D8C2] text-[#3F5A3D]' : 'bg-white border-[#E8DFD3] text-stone-500'
      }`}
    >
      {done && <Check className="w-3 h-3" />}
      <b className="font-semibold">{name}</b> {label}
    </span>
  );
}

export default function GratitudeHomeCard(p: GratitudeHomeCardProps) {
  const { language } = useLanguage();
  const lang = language === 'en' ? 'en' : 'ko';
  const c = getGratitudeCopy(lang);
  const reduce = useReducedMotion();
  const week = p.week;
  const opened = Boolean(week && isGratitudeOpenedBy(week, p.me.id)) && !p.forceFolded;
  const [phase, setPhase] = useState<'idle' | 'opening'>('idle');

  // 리플레이: 펼침 상태 초기화
  useEffect(() => {
    if (p.replayToken) queueMicrotask(() => setPhase('idle'));
  }, [p.replayToken]);

  const mineSealed = isGratitudeSealedBy(week, p.me.id);
  const partnerSealed = isGratitudeSealedBy(week, p.partner.id);
  const revealed = isGratitudeRevealed(week);
  // 공개 후에는 두 사람이 함께 모은 개수 (사람별 비교는 하지 않음)
  const shownCount = revealed && week ? Object.values(week.entries).reduce((n, e) => n + e.items.length, 0) : p.myCount;

  const unfold = () => {
    if (!week || phase === 'opening') return;
    setPhase('opening');
    soundEngine.playPaperRustle();
    window.setTimeout(
      () => {
        p.onOpenNote(week.weekKey);
        setPhase('idle');
      },
      reduce ? 150 : 820 * (p.timeScale ?? 1)
    );
  };

  const showFolded = week && (!opened || phase === 'opening');
  const isLocked = Boolean(p.lockedUntilSunday);

  return (
    <section
      data-testid="gratitude-card"
      aria-label={c.featureName}
      className="rounded-3xl p-4 sm:p-5 bg-white border border-[#E8DFD3] shadow-sm paper-texture space-y-3"
    >
      <header className="flex items-center justify-between gap-2 border-b border-[#E8DFD3]/70 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#EEF3EA] border border-[#C9D8C2] flex items-center justify-center shrink-0">
            <Clover className="w-3.5 h-3.5" style={{ color: SAGE }} />
          </div>
          <h3 className="font-serif-warm font-bold text-stone-900 text-sm sm:text-base truncate">{c.featureName}</h3>
        </div>
        {!isLocked && week && (
          <span className="text-[11px] font-sans-ui text-stone-500 whitespace-nowrap shrink-0" data-testid="gratitude-week-label">
            {formatWeekTitle(week.weekKey, lang)} · {formatWeekRange(week.weekKey)}
          </span>
        )}
        {isLocked && (
          <span className="inline-flex items-center gap-1 text-[11px] font-sans-ui text-stone-500 bg-[#F4EFE4] border border-[#E3DAC6] px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
            <Lock className="w-3 h-3 text-stone-400" />
            {lang === 'en' ? 'Sun 8 AM' : '일요일 오전 8시'}
          </span>
        )}
      </header>

      <AnimatePresence mode="wait" initial={false}>
        {isLocked ? (
          <motion.button
            key="locked"
            type="button"
            data-testid="gratitude-note-locked"
            onClick={() => p.onLockedClick?.()}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            className="w-full pt-5 pb-2 flex flex-col items-center gap-3 cursor-pointer focus:outline-none select-none"
            aria-label={lang === 'en' ? 'Opens every Sunday at 8 AM (KST)' : '매주 일요일 오전 8시에 열려요'}
          >
            <div className="relative opacity-85">
              <GratitudeNoteArt state="folded" width={176} timeScale={p.timeScale} />
              <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-stone-800/85 text-amber-50 text-[10.5px] font-sans-ui shadow-sm whitespace-nowrap">
                <Lock className="w-2.5 h-2.5" />
                {lang === 'en' ? 'Locked until Sun 8 AM' : '일요일 오전 8시 오픈'}
              </span>
            </div>
            <div className="text-center pt-1">
              <p className="font-serif-warm font-bold text-stone-700 text-[14.5px]">
                {lang === 'en'
                  ? 'Your gratitude letter opens every Sunday at 8 AM'
                  : '감사 편지는 매주 일요일 오전 8시에 열려요'}
              </p>
              <p className="mt-0.5 text-[12px] text-stone-500 font-sans-ui">
                {c.nextArrival(nextArrivalLabel(p.nowMs, lang))}
              </p>
            </div>
          </motion.button>
        ) : showFolded ? (
          <motion.button
            key="folded"
            type="button"
            data-testid="gratitude-note"
            data-phase={phase}
            onClick={unfold}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            className="w-full pt-5 pb-2 flex flex-col items-center gap-3 cursor-pointer focus:outline-none group"
            aria-label={c.tapToOpen}
          >
            <motion.div
              animate={phase === 'opening' || reduce ? { rotate: 0, y: 0 } : { rotate: [0, -2.5, 2, -1, 0], y: [0, -3, 0] }}
              transition={phase === 'opening' || reduce ? { duration: 0.2 } : { duration: 1.6, repeat: Infinity, repeatDelay: 2.2 }}
            >
              <GratitudeNoteArt state={phase === 'opening' ? 'opening' : 'folded'} width={176} timeScale={p.timeScale} />
            </motion.div>
            <div className="text-center">
              <p className="font-serif-warm font-bold text-stone-800 text-[15px]">
                {isArrivalSunday(p.nowMs) ? c.arrivedToday : c.arrivedLater(formatWeekTitle(week!.weekKey, lang))}
              </p>
              <p className="mt-0.5 text-[12px] text-stone-500 font-sans-ui">{c.tapToOpen}</p>
            </div>
          </motion.button>
        ) : week ? (
          <motion.div
            key="open"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduce ? 0 : 0.35, ease: 'easeOut' }}
            className="pt-4 space-y-3"
          >
            <div
              className="relative rounded-2xl border border-[#E8DFC8] px-4 py-3.5 overflow-hidden"
              style={{ background: 'repeating-linear-gradient(180deg,#FFFDF8 0,#FFFDF8 27px,#F1E8D8 28px)' }}
            >
              <div className="absolute left-3 top-0 bottom-0 w-px bg-rose-200/60" />
              <p className="pl-2 font-serif-warm font-bold text-stone-900 text-[16.5px] leading-snug break-keep" data-testid="gratitude-prompt">
                {c.prompt}
              </p>
              <p className="pl-2 mt-1.5 text-[12px] text-stone-500 font-serif-warm leading-relaxed break-keep">{c.subPrompt}</p>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <motion.span
                key={shownCount}
                initial={{ scale: reduce ? 1 : 1.12 }}
                animate={{ scale: 1 }}
                className="inline-flex items-center gap-1.5 text-[13px] font-serif-warm text-[#3F5A3D]"
                data-testid="gratitude-count"
                data-count={shownCount}
              >
                <Feather className="w-3.5 h-3.5" />
                {revealed ? c.countTogether(shownCount) : c.countMine(shownCount)}
              </motion.span>
              <div className="flex gap-1.5">
                <StatusChip
                  name={p.me.name}
                  label={mineSealed ? c.statusSealed : p.hasDraft ? c.statusDrafting : c.statusNotYet}
                  done={mineSealed}
                />
                <StatusChip name={p.partner.name} label={partnerSealed ? c.statusSealed : c.statusNotYet} done={partnerSealed} />
              </div>
            </div>

            {revealed ? (
              <button
                type="button"
                data-testid="gratitude-view-reveal"
                onClick={() => p.onViewReveal(week.weekKey)}
                className="w-full py-3 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-[13.5px] font-serif-warm font-bold shadow-xs active:scale-[0.98] transition flex items-center justify-center gap-1.5"
              >
                <Clover className="w-4 h-4" /> {c.viewReveal}
              </button>
            ) : mineSealed ? (
              <p className="text-[12.5px] font-serif-warm text-stone-600 bg-[#F6F3EA] border border-[#E6DECB] rounded-xl px-3 py-2.5 break-keep" data-testid="gratitude-waiting">
                {c.waitingPartner(p.partner.name)}
              </p>
            ) : (
              <>
                {partnerSealed && (
                  <p className="text-[12.5px] font-serif-warm text-[#3F5A3D] bg-[#EEF3EA] border border-[#C9D8C2] rounded-xl px-3 py-2 break-keep">
                    {c.waitingMe(p.partner.name)}
                  </p>
                )}
                <button
                  type="button"
                  data-testid="gratitude-write"
                  onClick={() => p.onWrite(week.weekKey)}
                  className="w-full py-3 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-[13.5px] font-serif-warm font-bold shadow-xs active:scale-[0.98] transition flex items-center justify-center gap-1.5"
                >
                  <PencilLine className="w-4 h-4" /> {p.hasDraft ? c.continueWrite : c.write}
                </button>
              </>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {p.olderPendingWeekKeys.length > 0 && (
        <button
          type="button"
          data-testid="gratitude-older"
          onClick={() => p.onWrite(p.olderPendingWeekKeys[p.olderPendingWeekKeys.length - 1])}
          className="mt-3 w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-dashed border-[#D9CDB5] text-[12px] font-sans-ui text-stone-600 hover:bg-[#F8F4EA]"
        >
          <span>{c.olderPending(p.olderPendingWeekKeys.length)}</span>
          <ChevronRight className="w-3.5 h-3.5 text-stone-400" />
        </button>
      )}

      <div className="mt-3 pt-3 border-t border-dashed border-[#DCD3BD] flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <button
          type="button"
          data-testid="gratitude-jar-open"
          onClick={p.onOpenJar}
          className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#D8CBB0] bg-white hover:bg-[#FAF5EA] text-[12.5px] font-serif-warm text-[#6B4F2E] active:scale-95 transition"
        >
          <PackageOpen className="w-3.5 h-3.5" /> {c.jar}
          {p.revealedMomentCount > 0 && <span className="text-[11px] text-stone-400 font-sans-ui">· {p.revealedMomentCount}</span>}
        </button>
        <span className="ml-auto text-[11px] text-stone-400 font-sans-ui text-right whitespace-nowrap" title={formatKstClock(getNextGratitudeArrivalMs(p.nowMs))}>
          {c.nextArrival(nextArrivalLabel(p.nowMs, lang))}
        </span>
      </div>
    </section>
  );
}
