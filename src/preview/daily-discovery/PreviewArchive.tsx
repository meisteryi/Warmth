'use client';

/**
 * [프리뷰 전용] 둘만의 서재 간이 목록
 * 운영 ArchiveModal은 Firestore에서 직접 일기를 불러오므로, 프리뷰에서는 같은 톤의 목록으로
 * '일기를 다시 열었을 때 당시 질문과 두 사람의 답변 확인' 흐름을 재현한다.
 */
import React from 'react';
import { motion } from 'framer-motion';
import { BookOpen, Lock, ChevronRight, MailOpen, MailQuestionMark } from 'lucide-react';
import {
  formatDiscoveryDateLabel,
  getDiscoveryCopy,
  getQuestionText,
  isDiscoveryRevealed,
  isQuestionOpenedBy,
  resolveDayQuestion,
  LibrarySectionTabs,
  QuestionArchive,
  type DiscoveryDayRecord,
  type LibrarySectionExtended,
  type QuestionArchiveEntry,
  type RevealMember,
} from '@/features/daily-discovery';
import { useLanguage } from '@/lib/i18n';
import type { PreviewDiary } from './previewStore';
import { GratitudeArchive, type GratitudeArchiveEntry } from '@/features/weekly-gratitude';

export default function PreviewArchive({
  diaries,
  days,
  myName,
  myId,
  onSelect,
  onClose,
  section,
  onSectionChange,
  questionEntries,
  me,
  partner,
  focusDateKey,
  onOpenDiaryById,
  gratitude,
}: {
  diaries: PreviewDiary[];
  days: Record<string, DiscoveryDayRecord>;
  myName: string;
  myId: string;
  onSelect: (diary: PreviewDiary) => void;
  onClose: () => void;
  section: LibrarySectionExtended;
  onSectionChange: (s: LibrarySectionExtended) => void;
  /** buildQuestionArchive() 결과 (시청자 기준 마스킹 완료) */
  questionEntries: QuestionArchiveEntry[];
  me: RevealMember;
  partner: RevealMember;
  focusDateKey: string | null;
  onOpenDiaryById: (diaryId: string) => void;
  /** 감사일기 프리뷰: 세 번째 탭 */
  gratitude?: { entries: GratitudeArchiveEntry[]; label: string; onWrite: (weekKey: string) => void };
}) {
  const { language } = useLanguage();
  const copy = getDiscoveryCopy(language);
  const list = [...diaries].reverse();
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-xl mx-auto px-4 py-6 space-y-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="font-serif-warm font-bold text-stone-900 text-lg flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-[#6B1724]" />
          둘만의 서재
        </h2>
        <button type="button" onClick={onClose} className="text-xs text-stone-500 hover:text-stone-800 font-serif-warm">
          ← 홈으로
        </button>
      </div>

      <LibrarySectionTabs<LibrarySectionExtended>
        value={section}
        onChange={onSectionChange}
        questionCount={gratitude ? undefined : questionEntries.length}
        gratitudeLabel={gratitude?.label}
      />

      {section === 'GRATITUDE' && gratitude ? (
        <GratitudeArchive entries={gratitude.entries} me={me} partner={partner} onWrite={gratitude.onWrite} />
      ) : section === 'QUESTION' ? (
        <QuestionArchive
          entries={questionEntries}
          me={me}
          partner={partner}
          focusDateKey={focusDateKey}
          onOpenDiary={onOpenDiaryById}
        />
      ) : (
      <>

      {list.length === 0 && (
        <p className="text-sm text-stone-500 font-serif-warm text-center py-10">아직 주고받은 편지가 없어요.</p>
      )}

      <ul className="space-y-3">
        {list.map((d) => {
          const day = days[d.discoveryDateKey];
          const question = resolveDayQuestion(day);
          const sealedForMe = !d.isWaxBroken && d.recipientName === myName;
          const revealed = isDiscoveryRevealed(day);
          // 내가 아직 질문 봉투를 열지 않았다면 서재에서도 질문 내용을 숨긴다
          const showPrompt = revealed || isQuestionOpenedBy(day, myId);
          return (
            <li key={d.diaryId}>
              <button
                type="button"
                onClick={() => onSelect(d)}
                className="w-full text-left rounded-2xl p-4 bg-white border border-[#E8DFD3] paper-texture shadow-xs hover:border-[#6B1724]/40 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-sans-ui text-stone-500">
                  <span>
                    {formatDiscoveryDateLabel(d.discoveryDateKey)} · {d.authorName} → {d.recipientName}
                  </span>
                  {!d.isWaxBroken ? (
                    <span className="inline-flex items-center gap-1 text-amber-900">
                      <Lock className="w-3 h-3" /> 미개봉
                    </span>
                  ) : (
                    <span className="text-stone-400">개봉됨</span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <p className="font-serif-warm font-bold text-stone-900 truncate">
                    {sealedForMe ? '봉인된 편지가 기다리고 있어요' : d.title}
                  </p>
                  <ChevronRight className="w-4 h-4 text-stone-300 shrink-0" />
                </div>
                {question && day && (
                  <p className="mt-2 inline-flex items-center gap-1.5 max-w-full text-[11.5px] font-serif-warm text-stone-600 bg-[#FAF6EE] border border-[#E8DFC8] rounded-lg px-2 py-1">
                    {revealed ? (
                      <MailOpen className="w-3 h-3 text-amber-800 shrink-0" />
                    ) : (
                      <MailQuestionMark className="w-3 h-3 text-amber-800 shrink-0" />
                    )}
                    <span className="truncate">
                      {revealed ? copy.revealedChip : copy.sealedChip} ·{' '}
                      {showPrompt ? getQuestionText(question, language) : copy.unopenedQuestion}
                    </span>
                  </p>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      </>
      )}
    </motion.div>
  );
}
