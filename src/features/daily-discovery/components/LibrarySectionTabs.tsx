'use client';

/**
 * 서재 최상단 구획 전환: '교환일기' | '오늘의 질문'
 * 기존 서재(ArchiveModal)의 인라인 세그먼트 컨트롤과 같은 톤을 사용한다.
 */
import React from 'react';
import { BookOpen, Clover, MailOpen } from 'lucide-react';
import { getArchiveCopy } from '../copy';
import { useLanguage } from '@/lib/i18n';
import { soundEngine } from '@/lib/audio';

export type LibrarySection = 'DIARY' | 'QUESTION';
/** 감사일기 탭 포함 (프리뷰) */
export type LibrarySectionExtended = LibrarySection | 'GRATITUDE';

export default function LibrarySectionTabs<S extends LibrarySectionExtended = LibrarySection>({
  value,
  onChange,
  questionCount,
  gratitudeLabel,
  hideQuestion,
}: {
  value: S;
  onChange: (next: S) => void;
  /** 오늘의 질문 기록 수 (선택) */
  questionCount?: number;
  /** 주어지면 세 번째 '감사일기' 탭을 표시 (프리뷰) */
  gratitudeLabel?: string;
  /** 오늘의 질문 기능이 꺼져 있을 때 */
  hideQuestion?: boolean;
}) {
  const { language } = useLanguage();
  const copy = getArchiveCopy(language === 'en' ? 'en' : 'ko');
  const tabs: { id: LibrarySectionExtended; label: string; icon: React.ReactNode }[] = [
    { id: 'DIARY', label: copy.tabDiary, icon: <BookOpen className="w-4 h-4" /> },
    ...(hideQuestion
      ? []
      : [
          {
            id: 'QUESTION' as const,
            label: questionCount != null ? `${copy.tabQuestion} ${questionCount}` : copy.tabQuestion,
            icon: <MailOpen className="w-4 h-4" />,
          },
        ]),
    ...(gratitudeLabel ? [{ id: 'GRATITUDE' as const, label: gratitudeLabel, icon: <Clover className="w-4 h-4" /> }] : []),
  ];
  return (
    <div role="tablist" aria-label="library" className={`grid ${tabs.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} gap-1 p-1 rounded-2xl bg-stone-200/55 border border-stone-200/70`}>
      {tabs.map((t) => {
        const active = value === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-testid={`library-tab-${t.id}`}
            onClick={() => {
              if (active) return;
              soundEngine.playTileSlideSound();
              onChange(t.id as S);
            }}
            className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-[13px] font-serif-warm transition-all cursor-pointer ${
              active ? 'bg-white text-[#6B1724] font-bold shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {t.icon}
            <span className="whitespace-nowrap">{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}
