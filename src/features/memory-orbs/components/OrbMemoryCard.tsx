'use client';

import React, { useEffect, useRef } from 'react';
import type { OrbRecord } from '../records';
import type { PhotoStatus } from '../OrbJarController';
import { EMOTIONS } from '../../emotional-memories/emotions';
import { MOOD_PALETTES } from '../palette';

/**
 * 꺼낸 기억구슬 아래의 기억 정보 (구슬을 가리지 않도록 구슬 아래에 배치)
 * - 봉인된 상대 편지: 제목 · 감정 · 사진 없이 '아직 열지 않은 편지'만
 * - 사진을 구슬 안에 담을 수 없는 경우(저장소 CORS 등) 카드 안 작은 사진으로 대체
 */
export default function OrbMemoryCard({
  record,
  visible,
  top,
  photoStatus,
  photoIndex,
  onPhotoStep,
  onOpenDiary,
  onClose,
}: {
  record: OrbRecord;
  visible: boolean;
  top: number;
  photoStatus: PhotoStatus;
  /** 구슬에 담긴 사진 번호 (여러 장일 때 넘김) */
  photoIndex?: { index: number; count: number };
  onPhotoStep?: (step: 1 | -1) => void;
  onOpenDiary?: () => void;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!visible) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, onClose]);

  const mood = MOOD_PALETTES[record.mood];
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={record.sealed ? `${record.dateLabel} 봉인된 편지` : `${record.dateLabel} 기억`}
      data-testid="orb-memory-card"
      className="absolute inset-x-0 z-30 flex items-start justify-center px-5 pointer-events-none"
      style={{
        top,
        bottom: 'max(16px, env(safe-area-inset-bottom))',
        opacity: visible ? 1 : 0,
        transform: `translateY(${visible ? 0 : 10}px)`,
        transition: 'opacity 320ms cubic-bezier(0.16,1,0.3,1), transform 420ms cubic-bezier(0.16,1,0.3,1)',
        visibility: visible ? 'visible' : 'hidden',
      }}
    >
      <div
        className="w-full max-w-[320px] flex flex-col items-center text-center pointer-events-auto rounded-[26px] px-5 pt-3.5 pb-4 bg-[#2B1A15]/58 border border-white/10 shadow-[0_12px_40px_-12px_rgba(20,10,6,0.55)] backdrop-blur-md"
        onPointerDown={stop}
        onPointerUp={stop}
        onPointerMove={stop}
        onClick={stop}
      >
        <p className="font-serif-warm text-[11px] tracking-[0.32em] text-[#F6E7D2]/85">{record.dateLabel}</p>
        {record.sealed ? (
          <>
            <h3 className="mt-2 font-serif-warm font-bold text-[17px] leading-snug text-[#FFF7EC] break-keep">아직 열지 않은 편지예요</h3>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#F3E3CF]/75 break-keep">
              {record.authorName}님이 보낸 편지를 열면
              <br />이 구슬에 그날의 감정과 사진이 담겨요
            </p>
          </>
        ) : (
          <>
            <p className="mt-1.5 text-[11px] text-[#F3E3CF]/80">
              <span aria-hidden="true">{mood.symbol}</span> {mood.label}
            </p>
            <h3 className="mt-1.5 font-serif-warm font-bold text-[17px] leading-snug text-[#FFF7EC] break-keep line-clamp-2">{record.title}</h3>
            <p className="mt-1 text-[11px] text-[#F3E3CF]/70">{record.authorName}의 기록</p>
            {!!record.emotions?.length && (
              <div className="mt-2 text-[11px] text-[#F3E3CF]/85">
                <p>이날의 마음</p>
                <ul className="mt-1 flex flex-wrap justify-center gap-x-2 gap-y-1">
                  {record.emotions.map(({ id }) => <li key={id} className="flex items-center gap-1">
                    <span className="size-2 rounded-full" style={{ backgroundColor: EMOTIONS[id][1] }} />
                    {EMOTIONS[id][0]}
                  </li>)}
                </ul>
                <p className="mt-1">AI가 추정한 감정은 실제 마음과 다를 수 있어요.</p>
              </div>
            )}
            {photoStatus === 'fallback' && record.photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={record.photoUrl} alt="" className="mt-3 h-20 w-28 object-cover rounded-xl border border-white/25 shadow-lg" />
            )}
            {photoIndex && photoIndex.count > 1 && onPhotoStep ? (
              <div className="mt-2.5 flex items-center gap-1" data-testid="orb-photo-pager">
                <button
                  type="button"
                  aria-label="이전 사진"
                  onClick={() => onPhotoStep(-1)}
                  className="h-8 w-8 rounded-full text-[#F3E3CF]/75 text-sm active:scale-90 transition-transform"
                >
                  ‹
                </button>
                <div className="flex items-center gap-1.5" aria-label={`사진 ${photoIndex.count}장 중 ${photoIndex.index + 1}번째`} role="status">
                  {Array.from({ length: photoIndex.count }, (_, k) => (
                    <span
                      key={k}
                      aria-hidden="true"
                      className={`block h-1.5 rounded-full transition-all duration-300 ${k === photoIndex.index ? 'w-3.5 bg-[#FFF1DE]/90' : 'w-1.5 bg-[#FFF1DE]/35'}`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  aria-label="다음 사진"
                  onClick={() => onPhotoStep(1)}
                  className="h-8 w-8 rounded-full text-[#F3E3CF]/75 text-sm active:scale-90 transition-transform"
                >
                  ›
                </button>
              </div>
            ) : (
              record.photoCount > 1 && <p className="mt-2 text-[10.5px] text-[#F3E3CF]/60">사진 {record.photoCount}장 · 모든 사진은 일기에서</p>
            )}
          </>
        )}
        <div className="mt-4 flex items-center gap-2">
          <button
            ref={closeRef}
            type="button"
            data-testid="orb-close"
            onClick={onClose}
            className="h-10 px-4 rounded-full bg-white/12 border border-white/25 text-[#FFF4E6] text-xs font-serif-warm backdrop-blur-md active:scale-95 transition-transform"
          >
            닫기
          </button>
          {onOpenDiary && (
            <button
              type="button"
              data-testid="orb-open-diary"
              onClick={onOpenDiary}
              className="h-10 px-5 rounded-full bg-[#6B1724] border border-[#8A2333] text-amber-50 text-xs font-serif-warm font-bold shadow-lg shadow-black/20 active:scale-95 transition-transform"
            >
              일기 펼쳐보기 →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
