'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { MailQuestionMark, Clock, ChevronRight, Check, Sparkles } from 'lucide-react';
import type { DiscoveryDayRecord, DiscoveryQuestion } from '../types';
import { DISCOVERY_CATEGORIES, getCategoryLabel, getQuestionText } from '../questions';
import { useLanguage } from '@/lib/i18n';
import { formatDiscoveryDateLabel, formatTimeUntilArrival, DISCOVERY_ARRIVAL_HOUR_KST } from '../schedule';
import { canAnswerDiscovery, getMyProgress, getPartnerProgress, isDiscoveryRevealed, isQuestionOpenedBy } from '../rules';
import { soundEngine } from '@/lib/audio';
import { getDiscoveryCopy } from '../copy';
import QuestionReveal from './QuestionEnvelope';

export interface DiscoveryDayEntry {
  day: DiscoveryDayRecord;
  question: DiscoveryQuestion;
}

interface DailyDiscoveryCardProps {
  nowMs: number;
  todayKey: string;
  /** 오늘 질문(08:00 KST) 도착 여부 */
  arrived: boolean;
  /** 오늘 질문 기록 (도착 후) */
  today: DiscoveryDayEntry | null;
  /** 오전 8시 이전: 아직 진행 중인 전날 주기 */
  previous?: DiscoveryDayEntry | null;
  myId: string;
  partnerId: string;
  userName: string;
  partnerName: string;
  onAnswer: (dateKey: string) => void;
  onViewReveal: (dateKey: string) => void;
  /**
   * 질문 봉투 개봉 (사용자별 기록). 넘기지 않으면 봉투 없이 질문을 바로 보여준다.
   * 질문 개봉은 답변 공개와 별개이며 상대방 답변은 여전히 일기 개봉 시에만 공개된다.
   */
  onOpenQuestion?: (dateKey: string) => void;
  /** 값이 바뀌면 개봉 연출을 처음부터 다시 보여준다 (프리뷰 테스트용, 기록은 변경하지 않음) */
  replayToken?: number;
  /** true면 이미 연 질문도 봉투 상태로 보여준다 (연출 다시 보기용) */
  forceSealed?: boolean;
  /** 개봉 연출 속도 배율 (프리뷰 슬로 모션용, 기본 1) */
  openTimeScale?: number;
}

/** 봉인된 쪽지 미니 일러스트 */
export function SealedNoteIcon({ className = '' }: { className?: string }) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} aria-hidden="true">
      <span className="block w-11 h-8 rounded-[3px] bg-[#FBF6EC] border border-[#DECDBB] shadow-xs -rotate-3" />
      <span className="absolute inset-x-0 top-[45%] h-px bg-[#DECDBB]" />
      <span
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full shadow-sm"
        style={{ background: 'radial-gradient(circle at 35% 35%, #9E2A3C 0%, #6B1724 55%, #3D0B14 100%)' }}
      />
    </span>
  );
}

function StatusPill({ name, done, label }: { name: string; done: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 min-w-0 px-2 py-1 rounded-full border text-[11px] font-sans-ui ${
        done ? 'bg-[#6B1724]/[0.06] border-[#6B1724]/25 text-[#6B1724]' : 'bg-stone-50 border-stone-200 text-stone-500'
      }`}
    >
      {done ? <Check className="w-3 h-3 shrink-0" /> : <span className="w-1.5 h-1.5 rounded-full bg-stone-300 shrink-0" />}
      <span className="font-semibold truncate max-w-[5.5rem]">{name}</span>
      <span className="shrink-0">{label}</span>
    </span>
  );
}

function DayBody({
  entry,
  myId,
  partnerId,
  userName,
  partnerName,
  onAnswer,
  onViewReveal,
  onOpenQuestion,
  replayToken = 0,
  forceSealed = false,
  openTimeScale = 1,
}: {
  entry: DiscoveryDayEntry;
  myId: string;
  partnerId: string;
  userName: string;
  partnerName: string;
  onAnswer: (dateKey: string) => void;
  onViewReveal: (dateKey: string) => void;
  onOpenQuestion?: (dateKey: string) => void;
  replayToken?: number;
  forceSealed?: boolean;
  openTimeScale?: number;
}) {
  const { day, question } = entry;
  const { language } = useLanguage();
  const copy = getDiscoveryCopy(language);
  const meta = DISCOVERY_CATEGORIES[question.category];
  const mine = getMyProgress(day, myId);
  const partner = getPartnerProgress(day, partnerId);
  const revealed = isDiscoveryRevealed(day);
  const canAnswer = canAnswerDiscovery(day, myId);

  // 아직 내 봉투를 열지 않았다면 질문 내용·카테고리 대신 봉투만 보여준다.
  // (이미 답변이 공개된 날은 편지에서 질문이 함께 열렸으므로 봉투를 다시 보여주지 않는다)
  const needsEnvelope = Boolean(onOpenQuestion) && canAnswer && !revealed && !isQuestionOpenedBy(day, myId);
  const sealed = needsEnvelope || (forceSealed && !revealed);

  const sheetContent = (
    <>
      <span className="inline-flex items-center gap-1 text-[10.5px] font-sans-ui text-amber-900 bg-amber-50/80 border border-amber-200/70 px-2 py-0.5 rounded-full">
        <span>{meta.emoji}</span>
        <span>{getCategoryLabel(question.category, language)}</span>
      </span>
      <p className="mt-2 font-serif-warm font-bold text-stone-900 text-[15px] sm:text-base leading-snug break-keep">
        {getQuestionText(question, language)}
      </p>
    </>
  );

  const rest = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusPill
          name={userName}
          done={mine !== 'WAITING'}
          label={mine === 'SEALED' ? '봉인 완료' : mine === 'SKIPPED' ? '건너뜀' : '아직'}
        />
        <StatusPill name={partnerName} done={partner === 'DONE'} label={partner === 'DONE' ? '답변 완료' : '아직'} />
      </div>

      {revealed ? (
        <button
          type="button"
          onClick={() => {
            soundEngine.playPaperRustle();
            onViewReveal(day.dateKey);
          }}
          className="w-full py-2.5 rounded-xl bg-[#FAF6EE] hover:bg-amber-50 border border-[#E8DFC8] text-stone-800 text-xs font-serif-warm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-700" />
          <span>{copy.viewReveal}</span>
          <ChevronRight className="w-3.5 h-3.5 text-stone-400" />
        </button>
      ) : canAnswer ? (
        <button
          type="button"
          onClick={() => {
            soundEngine.playTileSlideSound();
            onAnswer(day.dateKey);
          }}
          className="w-full py-2.5 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-xs font-serif-warm font-bold shadow-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
        >
          <span>{copy.answer}</span>
          <ChevronRight className="w-3.5 h-3.5 text-amber-200" />
        </button>
      ) : (
        <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[#FBF8F2] border border-dashed border-[#DECDBB]">
          <SealedNoteIcon />
          <p className="text-[11.5px] text-stone-600 font-serif-warm leading-relaxed min-w-0">
            {mine === 'SKIPPED' ? '이번 질문은 건너뛰었어요. ' : '내 답을 봉인했어요. '}
            <span className="text-stone-500">이날의 편지가 개봉되는 순간 두 사람의 답이 함께 열려요.</span>
          </p>
        </div>
      )}
    </div>
  );

  return (
    <QuestionReveal
      key={`${day.dateKey}:${day.questionId}:${replayToken}`}
      sealed={sealed}
      onOpen={() => onOpenQuestion?.(day.dateKey)}
      sheetContent={sheetContent}
      rest={rest}
      arrivedText={copy.envelopeArrived}
      openAriaLabel={`${copy.featureName} · ${copy.envelopeOpenAria}`}
      timeScale={openTimeScale}
    />
  );
}

export default function DailyDiscoveryCard({
  nowMs,
  todayKey,
  arrived,
  today,
  previous,
  myId,
  partnerId,
  userName,
  partnerName,
  onAnswer,
  onViewReveal,
  onOpenQuestion,
  replayToken,
  forceSealed,
  openTimeScale,
}: DailyDiscoveryCardProps) {
  const { language } = useLanguage();
  const copy = getDiscoveryCopy(language);
  return (
    <motion.section
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.15, ease: 'easeOut' }}
      aria-label={copy.featureName}
      data-testid="daily-question-card"
      className="rounded-3xl p-4 sm:p-5 bg-white border border-[#E8DFD3] shadow-sm paper-texture space-y-3"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#E8DFD3]/70 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-amber-100/70 border border-amber-200 flex items-center justify-center text-amber-900 shrink-0">
            <MailQuestionMark className="w-3.5 h-3.5" />
          </div>
          <h3 className="font-serif-warm font-bold text-stone-900 text-sm sm:text-base truncate">{copy.featureName}</h3>
        </div>
        <span className="text-[11px] font-sans-ui text-stone-500 whitespace-nowrap shrink-0">
          {formatDiscoveryDateLabel(todayKey)}
        </span>
      </div>

      {arrived && today ? (
        <DayBody
          entry={today}
          myId={myId}
          partnerId={partnerId}
          userName={userName}
          partnerName={partnerName}
          onAnswer={onAnswer}
          onViewReveal={onViewReveal}
          onOpenQuestion={onOpenQuestion}
          replayToken={replayToken}
          forceSealed={forceSealed}
          openTimeScale={openTimeScale}
        />
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#FBF8F2] border border-dashed border-[#DECDBB]">
            <div className="w-9 h-9 rounded-full bg-white border border-[#E8DFC8] flex items-center justify-center shrink-0 shadow-2xs">
              <Clock className="w-4 h-4 text-amber-800" />
            </div>
            <div className="min-w-0">
              <p className="font-serif-warm font-bold text-stone-800 text-sm">{copy.notArrivedTitle}</p>
              <p className="text-[11.5px] text-stone-500 font-serif-warm mt-0.5">
                오전 {DISCOVERY_ARRIVAL_HOUR_KST}시에 두 사람에게 같은 질문이 도착해요 ·{' '}
                <span className="font-mono text-[#6B1724] font-semibold">{formatTimeUntilArrival(nowMs)}</span> 남음
              </p>
            </div>
          </div>

          {previous && (
            <div className="pt-1 space-y-2">
              <p className="text-[11px] font-sans-ui text-stone-500">
                {copy.yesterdayFeatureName} · {formatDiscoveryDateLabel(previous.day.dateKey)}
              </p>
              <DayBody
                entry={previous}
                myId={myId}
                partnerId={partnerId}
                userName={userName}
                partnerName={partnerName}
                onAnswer={onAnswer}
                onViewReveal={onViewReveal}
                onOpenQuestion={onOpenQuestion}
                replayToken={replayToken}
                forceSealed={forceSealed}
                openTimeScale={openTimeScale}
              />
            </div>
          )}
        </div>
      )}
    </motion.section>
  );
}
