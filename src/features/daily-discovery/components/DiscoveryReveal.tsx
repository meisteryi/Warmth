'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BookHeart, MailOpen, Link2, X } from 'lucide-react';
import type { DiscoveryAnswer, DiscoveryDayRecord, DiscoveryQuestion } from '../types';
import { DISCOVERY_CATEGORIES, getCategoryLabel, getQuestionText } from '../questions';
import { useLanguage } from '@/lib/i18n';
import { formatDiscoveryDateLabel } from '../schedule';
import { getLinkHostLabel, isDiscoveryRevealed } from '../rules';
import { SealedNoteIcon } from './DailyDiscoveryCard';
import { getArchiveCopy, getDiscoveryCopy } from '../copy';

export interface RevealMember {
  id: string;
  name: string;
}

interface DiscoveryRevealProps {
  day: DiscoveryDayRecord;
  question: DiscoveryQuestion;
  /** 왼쪽: 나 / 오른쪽: 상대방 */
  left: RevealMember;
  right: RevealMember;
  /** 개봉 직후 두 쪽지가 동시에 펼쳐지는 연출 */
  animateReveal?: boolean;
}

const POLAROID_TILTS = ['-rotate-2', 'rotate-[1.5deg]', '-rotate-1'];

function Polaroids({ answer, onZoom }: { answer: DiscoveryAnswer; onZoom: (src: string) => void }) {
  if (answer.photos.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2.5 pt-0.5">
      {answer.photos.map((p, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onZoom(p.src)}
          aria-label="사진 크게 보기"
          className={`w-[calc(50%-0.35rem)] min-w-[4.5rem] max-w-[7.5rem] bg-white p-1 pb-3.5 shadow-md border border-stone-200/80 ${POLAROID_TILTS[i % POLAROID_TILTS.length]} active:scale-[0.98] transition-transform cursor-zoom-in`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.src} alt="" className="w-full aspect-square object-cover bg-stone-100 sepia-[0.08] contrast-[1.02]" />
        </button>
      ))}
    </div>
  );
}

function AnswerColumn({
  member,
  answer,
  onZoom,
}: {
  member: RevealMember;
  answer: DiscoveryAnswer | null;
  onZoom: (src: string) => void;
}) {
  return (
    <div className="min-w-0 flex flex-col gap-2.5 p-3 rounded-2xl bg-[#FFFDF9] border border-[#E8DFC8] shadow-2xs">
      <p className="text-[11px] font-sans-ui text-stone-500 flex items-center gap-1">
        <span className="w-1.5 h-1.5 rounded-full bg-[#6B1724]/70" />
        <span className="font-semibold text-stone-700 truncate">{member.name}</span>
      </p>
      {!answer ? (
        <p className="text-[13px] font-serif-warm text-stone-400 italic">이 질문에는 답하지 않았어요.</p>
      ) : answer.status === 'SKIPPED' ? (
        <p className="text-[13px] font-serif-warm text-stone-400 italic">이번 질문은 건너뛰었어요.</p>
      ) : (
        <>
          {answer.text && (
            <p className="text-[14px] sm:text-[15px] font-serif-warm text-stone-800 leading-relaxed whitespace-pre-wrap break-words">
              {answer.text}
            </p>
          )}
          <Polaroids answer={answer} onZoom={onZoom} />
          {answer.link && (
            <a
              href={answer.link}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="self-start max-w-full inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11.5px] font-sans-ui hover:bg-amber-100"
            >
              <Link2 className="w-3 h-3 shrink-0" />
              <span className="truncate">{getLinkHostLabel(answer.link)}</span>
            </a>
          )}
        </>
      )}
    </div>
  );
}

export default function DiscoveryReveal({ day, question, left, right, animateReveal = false }: DiscoveryRevealProps) {
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  const { language } = useLanguage();
  const meta = DISCOVERY_CATEGORIES[question.category];
  const columns = [
    { member: left, answer: day.answers[left.id] ?? null },
    { member: right, answer: day.answers[right.id] ?? null },
  ];

  return (
    <div className="rounded-3xl p-4 sm:p-5 bg-[#FAF6EE] border border-[#E8DFD3] shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-serif-warm font-bold text-stone-800">
          <MailOpen className="w-3.5 h-3.5 text-amber-800" />
          {getDiscoveryCopy(language).dayFeatureName}
        </span>
        <span className="text-[11px] font-sans-ui text-stone-500 whitespace-nowrap">
          {meta.emoji} {getCategoryLabel(question.category, language)} · {formatDiscoveryDateLabel(day.dateKey)}
        </span>
      </div>
      <p className="font-serif-warm font-bold text-stone-900 text-base leading-snug break-keep">{getQuestionText(question, language)}</p>

      {/* 두 사람의 답을 같은 질문 아래 나란히 (아주 좁은 화면에서만 세로로) */}
      <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2.5 items-start" style={{ perspective: 800 }}>
        {columns.map(({ member, answer }) => (
          <motion.div
            key={member.id}
            initial={animateReveal ? { rotateX: -80, opacity: 0, y: -8 } : false}
            animate={{ rotateX: 0, opacity: 1, y: 0 }}
            // 두 쪽지가 같은 순간에 펼쳐진다 (동시 공개)
            transition={{ delay: animateReveal ? 0.35 : 0, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            style={{ transformOrigin: 'top center' }}
            className="min-w-0"
          >
            <AnswerColumn member={member} answer={answer} onZoom={setZoomSrc} />
          </motion.div>
        ))}
      </div>

      <AnimatePresence>
        {zoomSrc && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] bg-stone-950/85 flex items-center justify-center p-5"
            onClick={() => setZoomSrc(null)}
          >
            <button
              type="button"
              aria-label="닫기"
              className="absolute top-[max(env(safe-area-inset-top,0px),1rem)] right-4 w-9 h-9 rounded-full bg-white/15 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="bg-white p-2.5 pb-8 shadow-2xl max-w-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={zoomSrc} alt="" className="max-h-[70dvh] max-w-[85vw] object-contain" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * 편지(일기) 본문 아래에 붙는 '이날의 질문' 영역
 * - 공개 전: 봉인된 쪽지 안내만 표시 (답변 비노출). 내가 질문 봉투를 아직 열지 않았다면 질문 내용도 숨긴다.
 * - 공개 후: 두 사람의 답을 나란히 표시
 */
export function DiscoveryLetterSection({
  day,
  question,
  me,
  partner,
  animateReveal,
  questionOpened = true,
  onOpenArchive,
}: {
  day: DiscoveryDayRecord | null;
  question: DiscoveryQuestion | null;
  me: RevealMember;
  partner: RevealMember;
  animateReveal?: boolean;
  /** 시청자가 이 날의 질문 봉투를 열었는지 (기본 true) */
  questionOpened?: boolean;
  /** 공개된 문답을 서재 '오늘의 질문' 문답집에서 보기 */
  onOpenArchive?: () => void;
}) {
  const { language } = useLanguage();
  const copy = getDiscoveryCopy(language);
  if (!day || !question) return null;
  if (!isDiscoveryRevealed(day)) {
    return (
      <div className="mt-6 flex items-center gap-3 p-3.5 rounded-2xl bg-[#FBF8F2] border border-dashed border-[#DECDBB]">
        <SealedNoteIcon />
        <div className="min-w-0">
          <p className="text-xs font-serif-warm font-bold text-stone-800 break-keep">
            {copy.dayFeatureName} · {questionOpened ? getQuestionText(question, language) : copy.unopenedQuestion}
          </p>
          <p className="text-[11.5px] font-serif-warm text-stone-500 mt-0.5">
            {partner.name} 님이 이 편지를 개봉하는 순간 두 사람의 답이 함께 열려요.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="mt-6">
      <DiscoveryReveal day={day} question={question} left={me} right={partner} animateReveal={animateReveal} />
      {onOpenArchive && (
        <div className="mt-2.5 flex justify-end">
          <button
            type="button"
            data-testid="letter-open-archive"
            onClick={onOpenArchive}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[12px] font-serif-warm text-[#6B1724] hover:bg-[#6B1724]/[0.06] transition-colors"
          >
            <BookHeart className="w-3.5 h-3.5" />
            {getArchiveCopy(language).openInArchive}
          </button>
        </div>
      )}
    </div>
  );
}

/** 홈에서 '두 사람의 답 보기'를 눌렀을 때 뜨는 시트 */
export function DiscoveryRevealSheet({
  isOpen,
  onClose,
  day,
  question,
  me,
  partner,
}: {
  isOpen: boolean;
  onClose: () => void;
  day: DiscoveryDayRecord | null;
  question: DiscoveryQuestion | null;
  me: RevealMember;
  partner: RevealMember;
}) {
  return (
    <AnimatePresence>
      {isOpen && day && question && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-stone-900/55 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 30, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl bg-[#FFFDF9] border border-[#E8DFC8] shadow-2xl p-3 sm:p-4 pb-[max(env(safe-area-inset-bottom,0px),1rem)]"
          >
            <div className="flex justify-end mb-1">
              <button
                type="button"
                onClick={onClose}
                aria-label="닫기"
                className="p-1.5 rounded-full hover:bg-stone-200/60 text-stone-400 hover:text-stone-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <DiscoveryReveal day={day} question={question} left={me} right={partner} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
