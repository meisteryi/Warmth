'use client';

import { useEmotionalRoom } from '@/features/emotional-memories/useEmotionalRoom';
import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { DiaryData, DiaryReaction, sanitizeDiaryReaction, isDiaryWrittenByMe } from '@/types/diary';
import { generateFallbackWarmth } from '@/lib/gemini';
import { Feather, Calendar, Heart, MessageSquareQuote, PenLine, ThermometerSun, ThermometerSnowflake, X, Flag, ShieldAlert } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import { updateDiaryReactionInFirestore, getOrCreateUserId, getOrFetchRoomSalt } from '@/lib/roomService';
import { decryptText } from '@/lib/crypto';
import { soundEngine } from '@/lib/audio';
import { forceScrollToTop } from '@/lib/scrollUtils';
import { LiveHighlightedText } from '@/features/emotional-memories/LiveHighlightedText';
import ReportModal from '@/components/ReportModal';

interface OpenedLetterProps {
  diary: DiaryData;
  onWriteReply: () => void;
  onResetView?: () => void;
  userName?: string;
  partnerName?: string;
  canWriteReply?: boolean;
  roomCode?: string;
  onUpdateDiaryReaction?: (diaryId: string, reaction: DiaryReaction | null, diaryTitle?: string) => void | Promise<void>;
  onBlockPartner?: () => void;
  /** 편지 본문 카드 아래에 붙는 확장 영역 (예: 이날의 발견 답변) */
  afterLetterSlot?: React.ReactNode;
}

export default function OpenedLetter({
  diary,
  onWriteReply,
  onResetView,
  userName,
  partnerName,
  canWriteReply,
  roomCode,
  onUpdateDiaryReaction,
  onBlockPartner,
  afterLetterSlot,
}: OpenedLetterProps) {
  const { language, t } = useLanguage();
  const currentUserId = typeof window !== 'undefined' ? getOrCreateUserId() : '';
  const isAuthor = isDiaryWrittenByMe(diary, userName || '', currentUserId, partnerName);

  // 포스트잇 이모티콘 + 공백 포함 100자 코멘트 반응 상태 (해당 일기만의 독립된 반응 동기화)
  const emotionalRoom = useEmotionalRoom(roomCode);
  const [currentReaction, setCurrentReaction] = useState<DiaryReaction | null>(() => {
    return sanitizeDiaryReaction(diary).reaction || null;
  });

  // 내가 등록한 포스트잇 반응인지 여부 판별 (닉네임 또는 UID 기준)
  const isReactionOwner = Boolean(
    currentReaction &&
    ((userName && currentReaction.reactorName && currentReaction.reactorName.trim().toLowerCase() === userName.trim().toLowerCase()) ||
     (currentReaction.reactorId && currentUserId && currentReaction.reactorId === currentUserId))
  );

  // "내"가 "이 일기"에 작성 중이던 포스트잇만 1:1로 식별하는 독립 키 (방, 일기 ID, 내 식별자 귀속 -> 다른 일기/상대방에 절대 미노출)
  const postitDraftKey = useMemo(() => {
    if (!diary.diaryId || !roomCode) return '';
    const myId = currentUserId || userName || 'me';
    return `warmth_postit_draft_${roomCode}_${diary.diaryId}_${myId}`;
  }, [roomCode, diary.diaryId, currentUserId, userName]);

  const [hasDraftRestored, setHasDraftRestored] = useState(false);
  const [isReactionModalOpen, setIsReactionModalOpen] = useState(false);
  const [reactionEmoji, setReactionEmoji] = useState(() => diary.reaction?.emoji || '❤️');
  const [reactionComment, setReactionComment] = useState(() => diary.reaction?.comment || '');
  const [isSavingReaction, setIsSavingReaction] = useState(false);

  // 애플 심사 지침 1.2(UGC): 콘텐츠 신고 및 가리기 상태
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [reportTargetType, setReportTargetType] = useState<'DIARY' | 'REACTION' | 'USER'>('DIARY');
  const [reportTargetAuthorName, setReportTargetAuthorName] = useState('');
  const [isContentHiddenAfterReport, setIsContentHiddenAfterReport] = useState(false);
  const [isReactionHiddenAfterReport, setIsReactionHiddenAfterReport] = useState(false);

  const handleConfirmReport = (reason: string, blockPartner: boolean) => {
    if (reportTargetType === 'REACTION') {
      setIsReactionHiddenAfterReport(true);
    } else {
      setIsContentHiddenAfterReport(true);
    }
    if (blockPartner) {
      onBlockPartner?.();
    }
  };

  // 일기(편지) 화면 열람 시 외부/이전 화면의 스크롤 위치가 승계되지 않도록 상단(0px)으로 초기화
  useEffect(() => {
    const cleanup = forceScrollToTop();
    return cleanup;
  }, [diary.diaryId]);


  // 일기가 전환(diaryId 변경)되거나 해당 일기의 반응 prop이 변경되었을 때만 동기화
  useEffect(() => {
    const sanitized = sanitizeDiaryReaction(diary);
    const comment = sanitized.reaction?.comment;

    // 만약 반응 코멘트가 아직 암호문(e2ee:v1:...) 상태라면 즉시 E2EE 복호화 수행
    if (comment && comment.startsWith('e2ee:v1:') && roomCode) {
      getOrFetchRoomSalt(roomCode)
        .then((roomSalt) => decryptText(roomCode, comment, roomSalt))
        .then((decrypted) => {
          const fixedReaction = {
            ...sanitized.reaction!,
            comment: decrypted,
          };
          setCurrentReaction(fixedReaction);
          setReactionEmoji(fixedReaction.emoji || '❤️');
          setReactionComment(decrypted || '');
        })
        .catch(() => {
          setCurrentReaction(sanitized.reaction || null);
        });
      return;
    }

    queueMicrotask(() => {
      setCurrentReaction(sanitized.reaction || null);
      if (sanitized.reaction) {
        setReactionEmoji(sanitized.reaction.emoji || '❤️');
        setReactionComment(sanitized.reaction.comment || '');
      } else {
        // "내"가 이 일기에 쓰다 만 임시저장본이 있으면 복원
        let draftEmoji = '❤️';
        let draftComment = '';
        if (typeof window !== 'undefined' && postitDraftKey) {
          try {
            const raw = localStorage.getItem(postitDraftKey);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed && (parsed.comment !== undefined || parsed.emoji)) {
                draftEmoji = parsed.emoji || '❤️';
                draftComment = parsed.comment || '';
              }
            }
          } catch {}
        }
        setReactionEmoji(draftEmoji);
        setReactionComment(draftComment);
      }
    });
  }, [diary, diary.diaryId, diary.reaction, roomCode, postitDraftKey]);

  // 포스트잇 작성 중 실시간 자동 임시저장 (핸드폰이 꺼지거나 앱이 닫혀도 "내" 작성본 1:1 보존)
  useEffect(() => {
    if (!postitDraftKey || typeof window === 'undefined' || !isReactionModalOpen) return;
    try {
      const isContentPresent = reactionComment.trim().length > 0 || (reactionEmoji && reactionEmoji !== '❤️');
      if (isContentPresent) {
        localStorage.setItem(
          postitDraftKey,
          JSON.stringify({
            emoji: reactionEmoji,
            comment: reactionComment,
            savedAt: Date.now(),
          })
        );
      } else {
        localStorage.removeItem(postitDraftKey);
      }
    } catch {}
  }, [isReactionModalOpen, reactionEmoji, reactionComment, postitDraftKey]);

  const handleSaveReaction = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!diary.isWaxBroken || !reactionEmoji.trim() || isSavingReaction) return;
    // 상대방이 등록한 포스트잇인 경우 수정/덮어쓰기 차단
    if (currentReaction && !isReactionOwner) return;
    const prevReaction = currentReaction;
    setIsSavingReaction(true);
    const newReaction: DiaryReaction = {
      emoji: reactionEmoji.trim(),
      reactorName: userName || (language === 'en' ? 'Partner' : '상대방'),
      reactorId: currentUserId || undefined,
      reactedAt: new Date().toISOString(),
      ...(reactionComment.trim() ? { comment: reactionComment.trim().slice(0, 100) } : {}),
    };

    try {
      setCurrentReaction(newReaction);
      setIsReactionModalOpen(false);
      soundEngine.playMissionPassChime();

      let savedOk = true;
      if (roomCode && diary.diaryId) {
        const res = await updateDiaryReactionInFirestore(roomCode, diary.diaryId, newReaction);
        savedOk = res.success;
      }

      if (!savedOk) {
        setCurrentReaction(prevReaction);
        alert(language === 'en' ? 'Failed to save your note. Please try again.' : '포스트잇 저장에 실패했습니다. 네트워크 상태를 확인 후 다시 시도해주세요.');
        return;
      }

      // "내" 임시 저장본 정상 저장 완료 후 즉시 정리
      try {
        if (postitDraftKey && typeof window !== 'undefined') {
          localStorage.removeItem(postitDraftKey);
        }
      } catch {}
      setHasDraftRestored(false);

      // Firestore 저장 성공 후 부모 상태(diary / selectedArchiveDiary) 동기화 및 알림 발송
      void onUpdateDiaryReaction?.(diary.diaryId, newReaction, diary.title);
    } catch (err) {
      console.warn('Failed to update diary reaction:', err);
      setCurrentReaction(prevReaction);
    } finally {
      setIsSavingReaction(false);
    }
  };

  const handleRemoveReaction = async () => {
    if (!diary.isWaxBroken || isSavingReaction) return;
    // 상대방이 등록한 포스트잇인 경우 삭제 차단
    if (currentReaction && !isReactionOwner) return;
    const prevReaction = currentReaction;
    setIsSavingReaction(true);
    try {
      setCurrentReaction(null);
      setIsReactionModalOpen(false);
      soundEngine.playPaperRustle();

      let removedOk = true;
      if (roomCode && diary.diaryId) {
        const res = await updateDiaryReactionInFirestore(roomCode, diary.diaryId, null);
        removedOk = res.success;
      }

      if (!removedOk) {
        setCurrentReaction(prevReaction);
        alert(language === 'en' ? 'Failed to remove your note. Please try again.' : '포스트잇 삭제에 실패했습니다. 잠시 후 다시 시도해주세요.');
        return;
      }

      // "내" 임시 저장본도 함께 삭제
      try {
        if (postitDraftKey && typeof window !== 'undefined') {
          localStorage.removeItem(postitDraftKey);
        }
      } catch {}
      setHasDraftRestored(false);

      void onUpdateDiaryReaction?.(diary.diaryId, null, diary.title);
    } catch (err) {
      console.warn('Failed to remove diary reaction:', err);
      setCurrentReaction(prevReaction);
    } finally {
      setIsSavingReaction(false);
    }
  };

  const handleOpenReactionModal = () => {
    // 아직 개봉되지 않은 편지이거나 상대방이 등록한 포스트잇인 경우 수정 모달 진입 차단
    if (!diary.isWaxBroken) return;
    if (currentReaction && !isReactionOwner) return;

    // 1. "내"가 "이 일기"에 쓰다 만 임시저장본이 있는지 우선 복원 확인
    let restored = false;
    if (typeof window !== 'undefined' && postitDraftKey) {
      try {
        const raw = localStorage.getItem(postitDraftKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && (parsed.comment !== undefined || parsed.emoji)) {
            setReactionEmoji(parsed.emoji || '❤️');
            setReactionComment(parsed.comment || '');
            restored = Boolean(parsed.comment?.trim());
          }
        }
      } catch {}
    }

    // 2. 임시저장본이 없는 경우 기존 등록된 반응 또는 기본값
    if (!restored) {
      if (currentReaction) {
        setReactionEmoji(currentReaction.emoji || '❤️');
        setReactionComment(currentReaction.comment || '');
      } else {
        setReactionEmoji('❤️');
        setReactionComment('');
      }
    }

    setHasDraftRestored(restored);
    setIsReactionModalOpen(true);
    soundEngine.playTileSlideSound();
  };

  const formatReactionTime = (iso?: string) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      const m = d.getMonth() + 1;
      const day = d.getDate();
      const h = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${m}월 ${day}일 ${h}:${min}`;
    } catch {
      return '';
    }
  };


  const warmth = (diary.warmthScore && typeof diary.warmthScore.temperature === 'number')
    ? diary.warmthScore
    : generateFallbackWarmth(diary.title, diary.content);
  const theme = diary.paperTheme || 'IVORY';

  return (
    <motion.div
      initial={{ opacity: 0, y: 30, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 20, scale: 0.96 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="w-full max-w-2xl mx-auto px-4 py-6"
    >
      {/* 양장 다이어리 내지 카드 (선택된 편지지 스킨 테마 적용) */}
      <div className={`relative rounded-2xl p-6 sm:p-10 shadow-2xl overflow-hidden transition-all ${
        theme === 'KRAFT'
          ? 'paper-theme-kraft border border-[#C8A882]'
          : theme === 'GRID'
          ? 'paper-theme-grid border border-[#BFD3C1]'
          : theme === 'AIRMAIL'
          ? 'paper-theme-airmail'
          : theme === 'MIDNIGHT'
          ? 'paper-theme-midnight border border-[#324058]'
          : theme === 'CHERRY'
          ? 'paper-theme-cherry border border-[#E8B8C6]'
          : theme === 'SAGE'
          ? 'paper-theme-sage border border-[#B3CBB5]'
          : 'paper-theme-ivory paper-texture border border-[#E8DFC8]'
      }`}>
        {/* 장식용 종이 가장자리 바인딩 라인 (좌측 가죽 스티치) */}
        {theme !== 'AIRMAIL' && (
          <div className={`absolute top-0 bottom-0 left-0 w-3 border-r flex flex-col justify-around py-4 ${
            theme === 'MIDNIGHT'
              ? 'bg-[#121720] border-[#2A3548]'
              : theme === 'KRAFT'
              ? 'bg-[#E5D4BE] border-[#C8A882]'
              : theme === 'GRID'
              ? 'bg-[#EAF0EB] border-[#BFD3C1]'
              : theme === 'CHERRY'
              ? 'bg-[#FCE6EC] border-[#E8B8C6]'
              : theme === 'SAGE'
              ? 'bg-[#E2ECE1] border-[#B3CBB5]'
              : 'bg-[#EFE6DA] border-[#DECDBB]'
          }`}>
            <div className={`w-1.5 h-1.5 rounded-full mx-auto ${theme === 'MIDNIGHT' ? 'bg-[#3A4A62]' : 'bg-[#B8A692]'}`} />
            <div className={`w-1.5 h-1.5 rounded-full mx-auto ${theme === 'MIDNIGHT' ? 'bg-[#3A4A62]' : 'bg-[#B8A692]'}`} />
            <div className={`w-1.5 h-1.5 rounded-full mx-auto ${theme === 'MIDNIGHT' ? 'bg-[#3A4A62]' : 'bg-[#B8A692]'}`} />
            <div className={`w-1.5 h-1.5 rounded-full mx-auto ${theme === 'MIDNIGHT' ? 'bg-[#3A4A62]' : 'bg-[#B8A692]'}`} />
          </div>
        )}

        <div className="pl-4 sm:pl-6">
          {/* 헤더: 날짜와 작성자 */}
          <div className={`pb-4 border-b text-xs sm:text-sm font-serif-warm ${
            theme === 'MIDNIGHT'
              ? 'border-stone-700/60 text-[#D5CEBE]'
              : 'border-[#EADCCB] text-stone-600'
          }`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <Calendar className={`w-4 h-4 ${theme === 'MIDNIGHT' ? 'text-amber-300' : 'text-amber-800'}`} />
                  <span suppressHydrationWarning className={theme === 'MIDNIGHT' ? 'text-stone-200' : ''}>{new Date(diary.createdAt).toLocaleDateString(language === 'en' ? 'en-US' : 'ko-KR', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                    weekday: 'long',
                  })}</span>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {diary.stamp && diary.stamp.style !== 'EMOJI_TITLE' && (
                  <div
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-dashed text-xs font-serif-warm select-none rotate-[-2deg] shadow-2xs"
                    style={theme === 'MIDNIGHT' ? {
                      borderColor: 'rgba(253, 230, 138, 0.55)',
                      color: '#FDE68A',
                      backgroundColor: 'rgba(255, 255, 255, 0.12)',
                    } : {
                      borderColor: diary.stamp.color || '#A83232',
                      color: diary.stamp.color || '#A83232',
                      backgroundColor: `${diary.stamp.color || '#A83232'}10`,
                    }}
                    title={`오늘의 날씨·기분 도장: ${diary.stamp.name}`}
                  >
                    <span className="text-xs">{diary.stamp.symbol}</span>
                    <span className="font-semibold text-[10px] tracking-wide">{diary.stamp.name}</span>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <div className={`flex items-center gap-1.5 font-sans-ui text-xs ${
                    theme === 'MIDNIGHT' ? 'text-stone-300' : 'text-stone-500'
                  }`}>
                    <Feather className={`w-3.5 h-3.5 ${theme === 'MIDNIGHT' ? 'text-amber-300' : 'text-stone-600'}`} />
                    <span>{language === 'en' ? 'By ' : '작성자 '}<strong className={theme === 'MIDNIGHT' ? 'text-white' : ''}>{diary.authorName}</strong></span>
                  </div>
                  {!isAuthor && (
                    <button
                      type="button"
                      onClick={() => {
                        setReportTargetType('DIARY');
                        setReportTargetAuthorName(diary.authorName || (language === 'en' ? 'Partner' : '상대방'));
                        setIsReportModalOpen(true);
                        soundEngine.playTileSlideSound();
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer border border-transparent hover:border-rose-200"
                      title={language === 'en' ? 'Report inappropriate diary or photos' : '부적절한 편지 및 사진 신고'}
                    >
                      <Flag className="w-3 h-3 text-rose-500" />
                      <span>{language === 'en' ? 'Report' : '신고'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 제목 및 스티커 */}
          <div className="my-6 relative">
            {diary.stamp && diary.stamp.style === 'EMOJI_TITLE' && (
              <motion.div
                initial={{ scale: 0, rotate: -20, opacity: 0 }}
                animate={{ scale: 1, rotate: -10, opacity: 1 }}
                transition={{ type: 'spring', damping: 14, stiffness: 200 }}
                className="absolute -top-7 -left-3 sm:-top-8 sm:-left-4 text-4xl sm:text-5xl select-none pointer-events-none z-10 filter drop-shadow-md"
                title={`오늘의 감정 스티커: ${diary.stamp.name}`}
              >
                <span>{diary.stamp.symbol}</span>
              </motion.div>
            )}
            <h1 className={`font-serif-warm text-2xl sm:text-3xl font-bold tracking-tight leading-snug ${diary.stamp?.style === 'EMOJI_TITLE' ? 'pt-2 sm:pt-1 pl-8 sm:pl-9' : ''
              } ${theme === 'MIDNIGHT' ? 'text-[#F4EDE2]' : 'text-stone-900'}`}>
              {diary.title}
            </h1>
          </div>

          {/* 사진 갤러리 및 본문 (신고 시 즉시 가림 처리) */}
          {isContentHiddenAfterReport ? (
            <div className="my-8 p-6 rounded-2xl bg-stone-100/90 border border-stone-200 text-center space-y-2 font-serif-warm">
              <ShieldAlert className="w-7 h-7 text-stone-400 mx-auto" />
              <p className="text-sm font-bold text-stone-700">
                {language === 'en' ? 'This diary has been reported and hidden.' : '신고가 접수되어 화면에서 가려진 편지입니다.'}
              </p>
              <p className="text-xs text-stone-500 font-sans-ui">
                {language === 'en' ? 'Reviewed and actioned within 24 hours.' : '운영팀의 24시간 이내 검토를 거쳐 조치됩니다.'}
              </p>
            </div>
          ) : (
            <>
              {/* 사진 갤러리 (폴라로이드 스타일) */}
              {diary.photos && diary.photos.length > 0 && (
                <div className="my-6 flex flex-wrap gap-4 justify-center sm:justify-start">
                  {diary.photos.map((imgUrl, idx) => (
                    <motion.div
                      key={idx}
                      whileHover={{ scale: 1.03, rotate: 0 }}
                      className={`polaroid-frame w-48 sm:w-56 transition-transform ${idx % 2 === 0 ? '-rotate-1' : 'rotate-2'
                        }`}
                    >
                      <div className="w-full aspect-[4/3] bg-stone-200 overflow-hidden rounded-xs relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={imgUrl}
                          alt={`편지 사진 ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <p 
                        className="mt-1.5 text-center font-serif-warm text-[11px] !text-black font-medium px-1 break-words [overflow-wrap:anywhere] leading-snug"
                        style={{ color: '#1C1917' }}
                      >
                        {(diary.photoCaptions && diary.photoCaptions[idx]) ||
                          (idx === 0 && diary.photoCaption ? diary.photoCaption : null) ||
                          `그날의 한 컷 #${idx + 1}`}
                      </p>
                    </motion.div>
                  ))}
                </div>
              )}

              {/* 편지 본문 텍스트 (줄노트/테마 감성) */}
              <div className={`my-6 font-serif-warm text-base sm:text-lg leading-relaxed whitespace-pre-line tracking-normal ${
                theme === 'MIDNIGHT' ? 'text-[#F4EDE2]' : 'text-stone-800'
              }`}>
                {emotionalRoom && process.env.NEXT_PUBLIC_SENTENCE_HIGHLIGHTS === 'true' && roomCode && roomCode !== '777777' && diary.isWaxBroken
                  ? <LiveHighlightedText key={roomCode + '/' + diary.diaryId} room={roomCode} diaryId={diary.diaryId}
                    text={diary.content} canWrite={!isAuthor} partnerName={partnerName} />
                  : diary.content}
              </div>
            </>
          )}

          {/* =============================================================== */}
          {/* 포스트잇 반응 표시 (일기 본문과 온기 온도 사이) */}
          {/* =============================================================== */}
          {currentReaction && !isReactionHiddenAfterReport && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95, rotate: -2 }}
              animate={{ opacity: 1, scale: 1, rotate: -1 }}
              className="postit-note relative my-6 max-w-sm ml-auto mr-1 sm:mr-3 p-4 sm:p-4.5 rounded-xs bg-gradient-to-br from-[#FFFDE6] via-[#FEF9C3] to-[#FEF08A]/90 border border-[#FDE68A] shadow-md shadow-amber-950/10 transition-transform hover:rotate-0"
            >
              {/* 포스트잇 상단 반투명 마스킹 테이프 효과 */}
              <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-16 h-3.5 bg-white/75 border border-white/90 shadow-2xs backdrop-blur-2xs rotate-1 pointer-events-none" />

              <div className="flex items-start gap-3">
                {/* 이모티콘 */}
                <span className="text-3xl sm:text-4xl shrink-0 select-none leading-none pt-0.5">
                  {currentReaction.emoji}
                </span>

                {/* 코멘트 및 서명 */}
                <div className="min-w-0 flex-1 overflow-hidden">
                  {currentReaction.comment ? (
                    <p 
                      className="text-sm font-serif-warm font-semibold !text-[#1C1917] leading-relaxed break-words [overflow-wrap:anywhere] [word-break:break-word] select-text whitespace-pre-wrap"
                      style={{ color: '#1C1917' }}
                    >
                      {currentReaction.comment}
                    </p>
                  ) : (
                    <p className="text-xs font-serif-warm !text-[#1C1917]" style={{ color: '#1C1917' }}>
                      {currentReaction.reactorName}님의 마음 반응
                    </p>
                  )}
                  <div className="mt-2 flex items-center justify-between text-[11px] font-sans-ui !text-stone-700" style={{ color: '#44403C' }}>
                    <span className="truncate !text-stone-700" style={{ color: '#44403C' }}>
                      — {currentReaction.reactorName}
                      {currentReaction.reactedAt && ` · ${formatReactionTime(currentReaction.reactedAt)}`}
                    </span>
                    {isReactionOwner ? (
                      <div className="flex items-center gap-2 shrink-0 ml-2">
                        <button
                          type="button"
                          onClick={handleOpenReactionModal}
                          className="text-[11px] !text-stone-600 hover:!text-stone-900 underline cursor-pointer"
                          style={{ color: '#57534E' }}
                        >
                          {language === 'en' ? 'Edit' : '수정'}
                        </button>
                        <button
                          type="button"
                          onClick={handleRemoveReaction}
                          disabled={isSavingReaction}
                          className="text-[11px] !text-stone-600 hover:!text-rose-600 underline cursor-pointer"
                          style={{ color: '#57534E' }}
                        >
                          {language === 'en' ? 'Remove' : '떼기'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setReportTargetType('REACTION');
                          setReportTargetAuthorName(currentReaction.reactorName || (language === 'en' ? 'Partner' : '상대방'));
                          setIsReportModalOpen(true);
                          soundEngine.playTileSlideSound();
                        }}
                        className="text-[11px] !text-stone-600 hover:!text-rose-600 underline cursor-pointer shrink-0 ml-2"
                        style={{ color: '#57534E' }}
                        title={language === 'en' ? 'Report inappropriate note' : '부적절한 포스트잇 신고'}
                      >
                        {language === 'en' ? 'Report' : '신고'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* 온도 위에 눈에 띄지 않게 조용한 텍스트로 '반응 추가하기+' (개봉된 편지 + 내가 쓴 반응일 때만 수정 가능, 상대방 반응이면 버튼 숨김) */}
          {diary.isWaxBroken && (!currentReaction || isReactionOwner) && (
            <div className="flex justify-end items-center mb-1.5 -mt-2">
              <button
                type="button"
                onClick={handleOpenReactionModal}
                className={`text-xs transition-colors font-serif-warm cursor-pointer select-none py-0.5 ${
                  theme === 'MIDNIGHT'
                    ? 'text-amber-200/90 hover:text-amber-100 font-medium'
                    : 'text-stone-400 hover:text-stone-600'
                }`}
              >
                {currentReaction ? (language === 'en' ? 'Edit reaction' : '반응 수정하기') : (language === 'en' ? 'Add reaction +' : '반응 추가하기+')}
              </button>
            </div>
          )}

          {/* AI 온기 온도계 & 감정 날씨 배지 (편지 내용 밑으로 이동) */}
          {warmth && typeof warmth.temperature === 'number' && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className={`my-6 p-3.5 sm:p-4 rounded-xl border shadow-xs ${
                theme === 'MIDNIGHT'
                  ? (warmth.temperature <= 0
                      ? 'bg-[#1C2536] border-[#2C3B55] text-stone-200'
                      : 'bg-[#20293A] border-[#364460] text-stone-200')
                  : (warmth.temperature <= 0
                      ? 'bg-gradient-to-r from-[#F0F7FF] via-[#F8FBFF] to-[#FAF7F2] border-[#D0E2F5]'
                      : 'bg-gradient-to-r from-[#FFF7ED] via-[#FDF8F3] to-[#F7EDE2] border-[#ECDCCB]')
              }`}
            >
              <div className={`flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b ${
                theme === 'MIDNIGHT' ? 'border-[#364460]' : 'border-[#EBD6C2]/60'
              }`}>
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-full border flex items-center justify-center shadow-2xs shrink-0 ${warmth.temperature <= 0
                      ? 'bg-sky-100/90 border-sky-200/80 text-sky-800'
                      : 'bg-rose-100/90 border-rose-200/80 text-rose-800'
                      }`}
                  >
                    {warmth.temperature <= 0 ? (
                      <ThermometerSnowflake className="w-4 h-4" />
                    ) : (
                      <ThermometerSun className="w-4 h-4" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-sans-ui font-semibold tracking-wider ${
                        theme === 'MIDNIGHT' ? 'text-stone-300' : 'text-stone-500'
                      }`}>
                        {language === 'en' ? "Today's Temperature" : '오늘의 온도'}
                      </span>
                      <span
                        className={`text-xs font-serif-warm font-bold px-2.5 py-0.5 rounded-full border shadow-2xs ${warmth.temperature <= 0
                          ? 'text-sky-900 bg-sky-50 border-sky-200'
                          : 'text-rose-900 bg-rose-50 border-rose-200'
                          }`}
                      >
                        {warmth.temperature > 0 ? `+${warmth.temperature}` : warmth.temperature}°C
                      </span>
                    </div>
                    {warmth.comment && (
                      <p className={`text-xs sm:text-sm font-serif-warm mt-0.5 font-medium ${
                        theme === 'MIDNIGHT' ? 'text-[#F4EDE2]' : 'text-stone-700'
                      }`}>
                        &ldquo;{warmth.comment}&rdquo;
                      </p>
                    )}
                  </div>
                </div>
              </div>
              {warmth.keywords && warmth.keywords.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2.5 items-center">
                  <span className={`text-[10px] font-sans-ui ${
                    theme === 'MIDNIGHT' ? 'text-stone-300' : 'text-stone-400'
                  }`}>{language === 'en' ? 'Keywords:' : '마음 키워드:'}</span>
                  {warmth.keywords.map((kw, idx) => (
                    <span
                      key={idx}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-serif-warm shadow-2xs ${
                        theme === 'MIDNIGHT'
                          ? 'bg-[#2A374E] border-[#3D4F70] text-[#F4EDE2]'
                          : 'bg-white/90 border-[#DFCEBA] text-stone-600'
                      }`}
                    >
                      {kw.startsWith('#') ? kw : `#${kw}`}
                    </span>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* 서로 공유한 미션 & 답변 카드 */}
          {diary.mission && (
            <div className={`mt-10 p-5 rounded-xl border font-serif-warm ${
              theme === 'MIDNIGHT'
                ? 'bg-[#1E2636] border-[#324058] text-[#F4EDE2]'
                : 'bg-[#F8F3EA] border-[#E5DAC8] text-stone-800'
            }`}>
              <div className={`flex items-center gap-2 mb-2 text-xs font-sans-ui font-semibold ${
                theme === 'MIDNIGHT' ? 'text-amber-300' : 'text-amber-900'
              }`}>
                <MessageSquareQuote className="w-4 h-4" />
                <span>{language === 'en' ? 'Mission' : '오늘의 미션'}</span>
              </div>
              <p className={`text-xs sm:text-sm mb-2 italic ${
                theme === 'MIDNIGHT' ? 'text-stone-300' : 'text-stone-600'
              }`}>
                Q. {diary.mission.prompt}
              </p>
              {diary.mission.submission && (
                <div className={`p-3 rounded-lg border text-xs sm:text-sm font-medium ${
                  theme === 'MIDNIGHT'
                    ? 'bg-[#273248] border-[#3B4A6A] text-[#F4EDE2]'
                    : 'bg-white/80 border-[#E0D3BF] text-stone-800'
                }`}>
                  &ldquo;{diary.mission.submission.text}&rdquo;
                  <span className={`block text-right text-[10px] mt-1 ${
                    theme === 'MIDNIGHT' ? 'text-stone-300' : 'text-stone-400'
                  }`}>
                    {language === 'en' ? `— By ${diary.recipientName}` : `— ${diary.recipientName} 작성`}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* 하단 서명 */}
          <div className={`mt-8 pt-4 border-t flex items-center justify-between text-xs font-serif-warm ${
            theme === 'MIDNIGHT'
              ? 'border-stone-700/60 text-[#D5CEBE]'
              : 'border-[#EADCCB] text-stone-500'
          }`}>
            <span className={`flex items-center gap-1.5 font-medium ${
              theme === 'MIDNIGHT' ? 'text-rose-300' : 'text-rose-800/80'
            }`}>
              <Heart className="w-3.5 h-3.5 fill-current" />
              <span>{language === 'en' ? 'A Day Connected in Warmth' : '우리의 온기가 이어진 날'}</span>
            </span>
            <span className={`tracking-widest ${
              theme === 'MIDNIGHT' ? 'text-amber-200/80' : 'text-stone-400'
            }`}>溫氣</span>
          </div>
        </div>
      </div>

      {afterLetterSlot}

      {/* 하단 턴 액션 버튼 (iOS 하단 제스처 여백 확보) */}
      <div className="mt-8 mb-6 pb-[max(env(safe-area-inset-bottom,0px),1rem)] flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
        {onResetView && (
          <button
            onClick={onResetView}
            className="w-full sm:w-auto px-6 py-3.5 rounded-full bg-white hover:bg-stone-50 active:scale-95 text-stone-700 font-serif-warm text-sm font-semibold border border-stone-300 shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <span>{t('opened.backHome')}</span>
          </button>
        )}
        {(canWriteReply !== undefined ? canWriteReply : !isAuthor) ? (
          <button
            onClick={onWriteReply}
            className="w-full sm:w-auto px-8 py-3.5 rounded-full bg-[#6B1724] hover:bg-[#831D2D] active:scale-95 text-amber-50 font-serif-warm text-base font-semibold shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <PenLine className="w-5 h-5 text-amber-200" />
            <span>{t('opened.replyBtn')}</span>
          </button>
        ) : (
          <div className="w-full sm:w-auto px-6 py-3.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200 font-serif-warm text-sm font-medium flex items-center justify-center gap-2 select-none shadow-xs whitespace-nowrap">
            <span className="truncate">
              {t('opened.waitingReply', {
                name: partnerName || (isAuthor ? diary.recipientName : diary.authorName),
              })}
            </span>
          </div>
        )}
      </div>

      {/* =============================================================== */}
      {/* 포스트잇 반응 입력 모달 (이모티콘 하나 + 공백 포함 100자 이내 코멘트) */}
      {/* =============================================================== */}
      <AnimatePresence>
        {isReactionModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-2xs"
            onClick={() => setIsReactionModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 12, rotate: -1.5 }}
              animate={{ opacity: 1, scale: 1, y: 0, rotate: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 12 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="postit-modal relative w-full max-w-sm bg-gradient-to-br from-[#FFFDE6] via-[#FEF9C3] to-[#FEF08A]/95 rounded-xs border border-[#FDE68A] shadow-2xl p-5 sm:p-6 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* 포스트잇 상단 반투명 마스킹 테이프 장식 */}
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 w-24 h-4 bg-white/80 border border-white/90 shadow-2xs backdrop-blur-2xs rotate-0.5 pointer-events-none" />

              {/* 헤더 */}
              <div className="flex items-center justify-between mb-4 pb-2 border-b border-[#FDE68A]/80">
                <div className="flex items-center gap-2">
                  <span className="text-lg">📌</span>
                  <h3 className="font-serif-warm font-bold !text-[#1C1917] text-base" style={{ color: '#1C1917' }}>
                    {language === 'en' ? 'Stick a Note' : '포스트잇 남기기'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsReactionModalOpen(false)}
                  className="p-1 rounded-full text-stone-400 hover:text-stone-700 hover:bg-black/5 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveReaction} className="space-y-4">
                {/* 1. 이모티콘 입력 (직접 입력 가능 + 빠른 추천 칩) */}
                <div>
                  <label className="block text-xs font-serif-warm font-semibold !text-stone-800 mb-1.5" style={{ color: '#292524' }}>
                    {language === 'en' ? 'Emoji' : '이모티콘 하나'}
                  </label>
                  <div className="flex items-center gap-3">
                    {/* 직접 이모티콘 입력 필드 */}
                    <input
                      type="text"
                      value={reactionEmoji}
                      onChange={(e) => setReactionEmoji(e.target.value.trim())}
                      placeholder="❤️"
                      className="w-14 h-14 text-3xl text-center bg-white/95 border border-[#FDE68A] rounded-xl shadow-inner focus:outline-none focus:ring-2 focus:ring-[#8A5A44]/40 !text-stone-900 shrink-0 font-sans"
                      style={{ color: '#1C1917' }}
                    />
                    {/* 빠른 1-클릭 추천 이모지 칩 */}
                    <div className="flex flex-wrap gap-1.5 flex-1">
                      {['❤️', '🥰', '🥹', '😊', '🌿', '☕', '🍰', '💌'].map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => setReactionEmoji(emoji)}
                          className={`w-8 h-8 rounded-lg text-lg flex items-center justify-center transition-all cursor-pointer ${
                            reactionEmoji === emoji
                              ? 'bg-amber-200 border border-amber-400 scale-110 shadow-xs'
                              : 'bg-white/80 hover:bg-white border border-[#FDE68A]/80'
                          }`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-stone-500 font-sans-ui mt-1">
                    {language === 'en' ? 'Type any emoji or pick one above' : '원하는 이모티콘을 직접 입력하거나 선택하세요'}
                  </p>
                </div>

                {/* 2. 공백 포함 100자 이내의 코멘트 */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-serif-warm font-semibold !text-stone-800 flex items-center gap-1.5" style={{ color: '#292524' }}>
                      <span>{language === 'en' ? 'Short Note (within 100 chars)' : '한 줄 코멘트 (공백 포함 100자 이내)'}</span>
                      {hasDraftRestored && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-900 border border-amber-300 font-sans-ui font-medium">
                          {language === 'en' ? 'Draft Restored' : '작성 중이던 메모'}
                        </span>
                      )}
                    </label>
                    <span className={`text-[11px] font-sans-ui ${reactionComment.length >= 100 ? 'text-rose-500 font-bold' : '!text-stone-500'}`} style={{ color: reactionComment.length >= 100 ? '#F43F5E' : '#78716C' }}>
                      {reactionComment.length}/100자
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={reactionComment}
                    maxLength={100}
                    onChange={(e) => setReactionComment(e.target.value.slice(0, 100))}
                    placeholder={language === 'en' ? 'e.g. Reading your letter warmed my heart so much today! Let’s have a cup of warm tea together.' : '예: 오늘도 고생 많았어 토닥토닥. 편지 읽고 마음이 몽글몽글해졌어. 내일도 다정한 하루 보내자!'}
                    className="w-full px-3.5 py-2.5 bg-white/95 border border-[#FDE68A] rounded-xl !text-stone-900 placeholder-stone-400 font-serif-warm text-sm focus:outline-none focus:ring-2 focus:ring-[#8A5A44]/40 shadow-inner resize-none leading-relaxed"
                    style={{ color: '#1C1917' }}
                  />
                </div>

                {/* 하단 액션 버튼 */}
                <div className="pt-2 flex items-center justify-between">
                  {currentReaction && isReactionOwner ? (
                    <button
                      type="button"
                      onClick={handleRemoveReaction}
                      disabled={isSavingReaction}
                      className="text-xs text-rose-500 hover:text-rose-700 underline font-serif-warm cursor-pointer"
                    >
                      {language === 'en' ? 'Remove note' : '포스트잇 떼기'}
                    </button>
                  ) : <div />}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsReactionModalOpen(false)}
                      className="px-3.5 py-1.5 rounded-full text-xs font-serif-warm text-stone-600 hover:bg-black/5 border border-stone-300 transition-all cursor-pointer"
                    >
                      {language === 'en' ? 'Cancel' : '취소'}
                    </button>
                    <button
                      type="submit"
                      disabled={!reactionEmoji.trim() || isSavingReaction}
                      className="px-4 py-1.5 rounded-full bg-[#6B1724] hover:bg-[#831D2D] disabled:opacity-40 text-amber-50 font-serif-warm text-xs font-semibold shadow-xs transition-all cursor-pointer"
                    >
                      {language === 'en' ? 'Attach Note' : '포스트잇 붙이기'}
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 유해 콘텐츠 및 사용자 신고 모달 (Apple Review Guideline 1.2 UGC) */}
      <ReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        targetType={reportTargetType}
        targetAuthorName={reportTargetAuthorName}
        onConfirmReport={handleConfirmReport}
      />
    </motion.div>
  );
}
