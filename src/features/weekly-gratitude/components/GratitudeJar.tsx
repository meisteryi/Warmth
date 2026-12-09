'use client';

/**
 * '지난 행복 꺼내보기' — 작은 종이 상자에서 공개된 지난 감사 쪽지 하나를 무작위로 꺼낸다
 * (공개된 주의 기록만 후보. 점수·비교 없음)
 */
import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Shuffle, X } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import { soundEngine } from '@/lib/audio';
import type { GratitudeMember } from '../types';
import { formatWeekRange, formatWeekTitle } from '../schedule';
import { pickRandomMoment, type GratitudeMoment } from '../rules';
import { getGratitudeCopy } from '../copy';
import { CloverSticker, KRAFT, KRAFT_DARK } from './GratitudeNoteArt';
import { PhotoZoom } from './GratitudeEntryNote';

function PaperBox({ shaking }: { shaking: boolean }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className="relative mx-auto w-40 h-28"
      animate={shaking && !reduce ? { rotate: [0, -4, 4, -3, 2, 0], y: [0, -2, 0] } : { rotate: 0 }}
      transition={{ duration: 0.45 }}
      aria-hidden="true"
    >
      {/* 상자 몸통 */}
      <div
        className="absolute inset-x-0 bottom-0 h-20 rounded-b-xl border shadow-sm"
        style={{ background: `linear-gradient(180deg, ${KRAFT} 0%, #D8BF95 100%)`, borderColor: KRAFT_DARK }}
      >
        <span className="absolute left-1/2 -translate-x-1/2 top-5 font-serif-warm text-[11px] tracking-[0.25em] text-[#6B4F2E]/80">HAPPY</span>
        <span className="absolute left-1/2 -translate-x-1/2 bottom-2.5">
          <CloverSticker size={22} />
        </span>
      </div>
      {/* 상자 안쪽 쪽지들 */}
      <div className="absolute inset-x-3 bottom-[4.6rem] h-5 flex justify-center gap-1">
        {['#FFFDF5', '#F4EEDC', '#FFF9EC', '#EEF3EA'].map((bg, i) => (
          <span key={i} className="w-7 h-7 rounded-sm border border-[#E3D8C5]" style={{ background: bg, transform: `rotate(${(i - 1.5) * 9}deg)` }} />
        ))}
      </div>
      {/* 앞쪽 테두리 */}
      <div className="absolute inset-x-0 bottom-[4.7rem] h-2.5 rounded-t-sm border" style={{ background: '#CDB48C', borderColor: KRAFT_DARK }} />
    </motion.div>
  );
}

export default function GratitudeJar({
  isOpen,
  moments,
  members,
  onClose,
}: {
  isOpen: boolean;
  moments: GratitudeMoment[];
  members: Record<string, GratitudeMember>;
  onClose: () => void;
}) {
  const { language } = useLanguage();
  const lang = language === 'en' ? 'en' : 'ko';
  const c = getGratitudeCopy(lang);
  const reduce = useReducedMotion();
  const [picked, setPicked] = useState<GratitudeMoment | null>(null);
  const [draws, setDraws] = useState(0);
  const [shaking, setShaking] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);

  const draw = () => {
    if (moments.length === 0 || shaking) return;
    setShaking(true);
    soundEngine.playPaperRustle();
    window.setTimeout(
      () => {
        setPicked(pickRandomMoment(moments, picked?.item.id));
        setDraws((n) => n + 1);
        setShaking(false);
      },
      reduce ? 0 : 420
    );
  };

  const close = () => {
    setPicked(null);
    setDraws(0);
    onClose();
  };

  return (
    <>
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[72] flex items-end sm:items-center justify-center bg-stone-900/55 backdrop-blur-xs"
            onClick={(e) => e.target === e.currentTarget && close()}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={c.jar}
              data-testid="gratitude-jar"
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 30, opacity: 0 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#FAF7EF] paper-texture border border-[#E3DCC9] shadow-2xl px-5 pt-5 pb-[max(env(safe-area-inset-bottom,0px),1.25rem)]"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="font-serif-warm font-bold text-stone-900 text-[18px]">{c.jar}</h2>
                  <p className="mt-0.5 text-[12px] font-serif-warm text-stone-500">{c.jarHint}</p>
                </div>
                <button type="button" onClick={close} aria-label={c.close} className="p-1.5 -mr-1 rounded-full hover:bg-stone-200/60 text-stone-400">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="relative mt-4 min-h-[15rem] flex flex-col justify-end">
                <AnimatePresence mode="wait">
                  {picked && (
                    <motion.div
                      key={`${picked.item.id}-${draws}`}
                      data-testid="gratitude-jar-moment"
                      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 90, scale: 0.5, rotate: -12 }}
                      animate={{ opacity: 1, y: 0, scale: 1, rotate: -1.5 }}
                      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -20, rotate: 6, transition: { duration: 0.2 } }}
                      transition={{ type: 'spring', stiffness: 170, damping: 15 }}
                      className="relative z-10 mx-auto mb-3 w-full max-w-[19rem] rounded-xl border border-[#E8DFC8] bg-[#FFFDF8] shadow-lg px-4 pt-5 pb-4"
                    >
                      <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-14 h-3.5 bg-[#E3D3B2]/85 rotate-[3deg]" aria-hidden="true" />
                      <p className="font-serif-warm text-[16px] leading-relaxed text-stone-800 break-keep whitespace-pre-wrap">{picked.item.text}</p>
                      {picked.item.photo?.src && (
                        <button type="button" onClick={() => setZoom(picked.item.photo!.src)} className="mt-2 block">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={picked.item.photo.src} alt="" className="w-28 h-28 object-cover rounded-md bg-white p-1 border border-[#E3D8C5] rotate-[2deg]" />
                        </button>
                      )}
                      <p className="mt-3 text-[11.5px] font-sans-ui text-stone-500">
                        {members[picked.memberId]?.name ?? ''} · {formatWeekTitle(picked.weekKey, lang)} ({formatWeekRange(picked.weekKey)})
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
                <PaperBox shaking={shaking} />
              </div>

              {moments.length === 0 ? (
                <p className="mt-4 text-center text-[12.5px] font-serif-warm text-stone-500" data-testid="gratitude-jar-empty">
                  {c.jarEmpty}
                </p>
              ) : (
                <button
                  type="button"
                  data-testid="gratitude-jar-draw"
                  onClick={draw}
                  disabled={shaking}
                  className="mt-4 w-full py-3 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-[13.5px] font-serif-warm font-bold active:scale-[0.98] transition inline-flex items-center justify-center gap-1.5"
                >
                  <Shuffle className="w-4 h-4" /> {picked ? c.jarAgain : c.jarPull}
                </button>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <PhotoZoom src={zoom} onClose={() => setZoom(null)} />
    </>
  );
}
