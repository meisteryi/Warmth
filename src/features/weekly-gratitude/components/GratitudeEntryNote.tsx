'use client';

/**
 * 한 사람의 감사일기 노트 (공개 시트 · 서재 상세 공용) + 사진 확대
 */
import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Leaf, Lock, X } from 'lucide-react';
import type { GratitudeEntry } from '../types';
import { SAGE } from './GratitudeNoteArt';

export function PhotoZoom({ src, onClose }: { src: string | null; onClose: () => void }) {
  return (
    <AnimatePresence>
      {src && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[95] bg-stone-950/85 flex items-center justify-center p-5"
          onClick={onClose}
          data-testid="gratitude-photo-zoom"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" className="max-w-full max-h-[80dvh] rounded-lg shadow-2xl bg-white p-2" />
          <button type="button" aria-label="close" className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white">
            <X className="w-5 h-5" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default function GratitudeEntryNote({
  name,
  entry,
  sealedHiddenText,
  emptyText,
  tilt = 0,
  animate = false,
  delay = 0,
  onZoom,
  testId,
}: {
  name: string;
  entry: GratitudeEntry | null;
  /** 상대가 봉인했지만 아직 공개 전일 때 문구 */
  sealedHiddenText?: string | null;
  emptyText: string;
  tilt?: number;
  animate?: boolean;
  delay?: number;
  onZoom?: (src: string) => void;
  testId?: string;
}) {
  const reduce = useReducedMotion();
  const play = animate && !reduce;
  return (
    <motion.article
      data-testid={testId}
      initial={play ? { opacity: 0, y: 24, rotateX: -70, scale: 0.96 } : false}
      animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
      transition={{ duration: 0.6, delay, ease: [0.16, 1, 0.3, 1] }}
      style={{ transformOrigin: 'top center', rotate: tilt }}
      className="relative rounded-2xl border border-[#E8DFC8] shadow-[0_6px_16px_-10px_rgba(70,60,30,0.45)] overflow-hidden"
    >
      {/* 노트 상단 마스킹테이프 */}
      <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-16 h-4 rotate-[-2deg] bg-[#E3D3B2]/80 border border-[#D5C29A]/60" aria-hidden="true" />
      <div
        className="px-4 pt-5 pb-4"
        style={{ background: 'repeating-linear-gradient(180deg,#FFFDF8 0,#FFFDF8 29px,#F1E8D8 30px)' }}
      >
        <p className="font-serif-warm font-bold text-[14px] text-stone-800 flex items-center gap-1.5">
          <Leaf className="w-3.5 h-3.5" style={{ color: SAGE }} /> {name}
        </p>
        {entry ? (
          <ul className="mt-2 space-y-2">
            {entry.items.map((it, i) => (
              <motion.li
                key={it.id}
                initial={play ? { opacity: 0, x: -6 } : false}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: delay + 0.35 + i * 0.07, duration: 0.3 }}
                className="flex items-start gap-2"
              >
                <span className="mt-[7px] w-1.5 h-1.5 rounded-full shrink-0" style={{ background: SAGE }} />
                <div className="min-w-0 flex-1">
                  <p className="font-serif-warm text-[14.5px] leading-relaxed text-stone-800 break-keep whitespace-pre-wrap">{it.text}</p>
                  {it.photo?.src && (
                    <button type="button" onClick={() => onZoom?.(it.photo!.src)} className="mt-1.5 block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={it.photo.src}
                        alt=""
                        className="w-24 h-24 object-cover rounded-md bg-white p-1 border border-[#E3D8C5] shadow-xs rotate-[-1.5deg]"
                      />
                    </button>
                  )}
                </div>
              </motion.li>
            ))}
          </ul>
        ) : sealedHiddenText ? (
          <p className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] font-serif-warm text-stone-500" data-testid="gratitude-sealed-partner">
            <Lock className="w-3.5 h-3.5" /> {sealedHiddenText}
          </p>
        ) : (
          <p className="mt-3 text-[12.5px] font-serif-warm text-stone-400">{emptyText}</p>
        )}
      </div>
    </motion.article>
  );
}
