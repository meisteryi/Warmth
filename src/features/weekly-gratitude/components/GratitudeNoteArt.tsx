'use client';

/**
 * 작은 감사 노트 그림 — 오늘의 질문 '봉투'와 구별되는 크라프트지 카드 + 노끈 리본 + 클로버 스티커
 *
 * state:
 *  - 'folded'  : 접힌 노트 (도착 직후). 살짝 흔들리며 눌러달라고 신호
 *  - 'opening' : 노끈이 풀리고 표지가 위로 젖혀지며 펼쳐짐 (~0.8s)
 *  - 'sealed'  : 봉인된 노트 (클로버 스티커가 눌려 붙음)
 */
import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export const KRAFT = '#E7D5B5';
export const KRAFT_DARK = '#CDB48C';
export const SAGE = '#5E7D5A';
export const SAGE_DARK = '#3F5A3D';

export function CloverSticker({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden="true">
      <circle cx="20" cy="20" r="19" fill="#FFFDF7" stroke={SAGE} strokeWidth="1.5" strokeDasharray="2.5 2" />
      <g fill={SAGE} opacity="0.95">
        <circle cx="15.5" cy="15.5" r="5.2" />
        <circle cx="24.5" cy="15.5" r="5.2" />
        <circle cx="15.5" cy="24.5" r="5.2" />
        <circle cx="24.5" cy="24.5" r="5.2" />
      </g>
      <path d="M20 20 Q23 27 27 31" stroke={SAGE_DARK} strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <circle cx="20" cy="20" r="2" fill="#FFFDF7" />
    </svg>
  );
}

/** 접힌 노트 (홈 카드·서재 장식 공용) */
export default function GratitudeNoteArt({
  state,
  width = 168,
  timeScale = 1,
}: {
  state: 'folded' | 'opening' | 'sealed';
  width?: number;
  timeScale?: number;
}) {
  const reduce = useReducedMotion();
  const h = Math.round(width * 0.66);
  const t = (s: number) => (reduce ? 0 : s * timeScale);
  const opening = state === 'opening';
  return (
    <div className="relative mx-auto" style={{ width, height: h, perspective: 700 }} aria-hidden="true">
      {/* 바닥 그림자 */}
      <div className="absolute -bottom-2 left-3 right-3 h-3 rounded-full bg-stone-900/10 blur-md" />
      {/* 속지 (펼쳐지면 보이는 줄 노트) */}
      <div
        className="absolute inset-0 rounded-[10px] border border-[#E8DFC8] overflow-hidden"
        style={{
          background: 'repeating-linear-gradient(180deg, #FFFDF8 0px, #FFFDF8 15px, #EFE4D2 16px)',
        }}
      >
        <div className="absolute left-4 top-0 bottom-0 w-px bg-rose-200/70" />
        <motion.div
          className="absolute inset-x-6 top-4 space-y-2"
          initial={false}
          animate={{ opacity: opening ? 1 : 0 }}
          transition={{ delay: t(0.45), duration: t(0.3) }}
        >
          {[0.8, 0.6, 0.7].map((w, i) => (
            <div key={i} className="h-1.5 rounded-full bg-[#5E7D5A]/25" style={{ width: `${w * 100}%` }} />
          ))}
        </motion.div>
      </div>
      {/* 표지 (위로 젖혀짐) */}
      <motion.div
        className="absolute inset-0 rounded-[10px] border shadow-sm"
        style={{
          transformOrigin: 'top center',
          background: `linear-gradient(160deg, ${KRAFT} 0%, #DCC59F 100%)`,
          borderColor: KRAFT_DARK,
          backfaceVisibility: 'hidden',
        }}
        initial={false}
        animate={opening ? { rotateX: 178, opacity: [1, 1, 0] } : { rotateX: 0, opacity: 1 }}
        transition={{ duration: t(0.75), ease: [0.6, 0, 0.3, 1], opacity: { times: [0, 0.85, 1], duration: t(0.75) } }}
      >
        {/* 종이 결 */}
        <div
          className="absolute inset-0 rounded-[10px] opacity-40 mix-blend-multiply"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 30%, rgba(120,90,50,0.10) 0 1px, transparent 1.5px), radial-gradient(circle at 70% 60%, rgba(120,90,50,0.08) 0 1px, transparent 1.5px)',
            backgroundSize: '9px 9px, 13px 13px',
          }}
        />
        {/* 손글씨 제목 */}
        <span className="absolute left-4 top-3 font-serif-warm text-[11px] tracking-[0.2em] text-[#6B4F2E]/80">THANKS</span>
        {/* 노끈 */}
        <motion.div
          className="absolute top-0 bottom-0"
          style={{ left: '62%', width: 3, background: '#B08C5A', boxShadow: '0 0 0 0.5px rgba(80,55,25,0.25)' }}
          initial={false}
          animate={opening ? { y: [0, 6, 30], opacity: [1, 1, 0] } : { y: 0, opacity: 1 }}
          transition={{ duration: t(0.35) }}
        />
        <motion.div
          className="absolute left-0 right-0"
          style={{ top: '56%', height: 3, background: '#B08C5A' }}
          initial={false}
          animate={opening ? { x: [0, 10, 60], opacity: [1, 1, 0] } : { x: 0, opacity: 1 }}
          transition={{ duration: t(0.35) }}
        />
        {/* 클로버 스티커 */}
        <motion.div
          className="absolute"
          style={{ left: 'calc(62% - 16px)', top: 'calc(56% - 16px)' }}
          initial={false}
          animate={
            state === 'sealed'
              ? { scale: [1.6, 0.92, 1], rotate: [-18, 4, -6], opacity: 1 }
              : opening
                ? { scale: 0.6, opacity: 0, y: -8 }
                : { scale: 1, rotate: -6, opacity: 1 }
          }
          transition={{ duration: t(state === 'sealed' ? 0.45 : 0.25) }}
        >
          <CloverSticker size={34} />
        </motion.div>
      </motion.div>
    </div>
  );
}
