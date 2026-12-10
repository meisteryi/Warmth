'use client';

/**
 * 함께 열린 감사일기 — 두 사람의 노트가 위에서 아래로 펼쳐지며 등장
 */
import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Clover, X } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import type { GratitudeMember, GratitudeWeek } from '../types';
import { formatWeekRange, formatWeekTitle } from '../schedule';
import { getVisiblePartnerEntry } from '../rules';
import { getGratitudeCopy } from '../copy';
import GratitudeEntryNote, { PhotoZoom } from './GratitudeEntryNote';
import { SAGE } from './GratitudeNoteArt';

export default function GratitudeRevealSheet({
  isOpen,
  week,
  me,
  partner,
  animate,
  onClose,
}: {
  isOpen: boolean;
  week: GratitudeWeek | null;
  me: GratitudeMember;
  partner: GratitudeMember;
  /** 방금 공개된 경우에만 펼침 연출 */
  animate: boolean;
  onClose: () => void;
}) {
  const { language } = useLanguage();
  const lang = language === 'en' ? 'en' : 'ko';
  const c = getGratitudeCopy(lang);
  const reduce = useReducedMotion();
  const [zoom, setZoom] = useState<string | null>(null);
  const mine = week?.entries[me.id] ?? null;
  const theirs = getVisiblePartnerEntry(week, partner.id);
  const total = (mine?.items.length ?? 0) + (theirs?.items.length ?? 0);

  return (
    <>
      <AnimatePresence>
        {isOpen && week && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[72] flex items-end sm:items-center justify-center bg-stone-900/55 backdrop-blur-xs"
            onClick={(e) => e.target === e.currentTarget && onClose()}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={c.revealTitle}
              data-testid="gratitude-reveal"
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 30, opacity: 0 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl bg-[#FAF7EF] paper-texture border border-[#E3DCC9] shadow-2xl px-5 pt-5 pb-[max(env(safe-area-inset-bottom,0px),1.25rem)]"
            >
              {/* 공개 순간 클로버가 톡 터짐 */}
              {animate && !reduce && (
                <div className="pointer-events-none absolute inset-x-0 top-10 h-0" aria-hidden="true">
                  {[...Array(8)].map((_, i) => (
                    <motion.span
                      key={i}
                      className="absolute left-1/2"
                      initial={{ x: 0, y: 0, scale: 0, opacity: 0 }}
                      animate={{ x: Math.cos((i / 8) * Math.PI * 2) * 120, y: Math.sin((i / 8) * Math.PI * 2) * 50 + 20, scale: 1, opacity: [0, 1, 0] }}
                      transition={{ duration: 1.1, delay: 0.1 + i * 0.03, ease: 'easeOut' }}
                    >
                      <Clover className="w-4 h-4" style={{ color: SAGE }} />
                    </motion.span>
                  ))}
                </div>
              )}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11.5px] font-sans-ui text-[#3F5A3D]">
                    {formatWeekTitle(week.weekKey, lang)} · {formatWeekRange(week.weekKey)}
                  </p>
                  <h2 className="mt-1 font-serif-warm font-bold text-stone-900 text-[18px]">{c.revealTitle}</h2>
                  <p className="mt-0.5 text-[12.5px] font-serif-warm text-stone-500" data-testid="gratitude-reveal-count" data-count={total}>
                    {c.countTogether(total)}
                  </p>
                </div>
                <button type="button" onClick={onClose} aria-label={c.close} className="p-1.5 -mr-1 rounded-full hover:bg-stone-200/60 text-stone-400 hover:text-stone-700">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-5 grid gap-5 sm:grid-cols-2" style={{ perspective: 900 }}>
                <GratitudeEntryNote
                  testId="gratitude-reveal-mine"
                  name={me.name}
                  entry={mine}
                  emptyText={c.partnerNotYet}
                  tilt={-0.8}
                  animate={animate}
                  delay={0.05}
                  onZoom={setZoom}
                />
                <GratitudeEntryNote
                  testId="gratitude-reveal-partner"
                  name={partner.name}
                  entry={theirs}
                  emptyText={c.partnerNotYet}
                  tilt={0.8}
                  animate={animate}
                  delay={0.25}
                  onZoom={setZoom}
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <PhotoZoom src={zoom} onClose={() => setZoom(null)} />
    </>
  );
}
