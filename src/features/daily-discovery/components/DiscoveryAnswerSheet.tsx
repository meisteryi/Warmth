'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ImagePlus, Link2, Trash2, Lock, Paperclip } from 'lucide-react';
import type { DiscoveryAnswerDraft, DiscoveryPhoto, DiscoveryQuestion } from '../types';
import { DISCOVERY_CATEGORIES, getCategoryLabel, getQuestionText } from '../questions';
import { formatDiscoveryDateLabel } from '../schedule';
import { DISCOVERY_MAX_PHOTOS, DISCOVERY_TEXT_MAX, normalizeDiscoveryLink, validateDiscoveryDraft } from '../rules';
import { compressDiscoveryImage } from '../imageCompress';
import { soundEngine } from '@/lib/audio';
import { useLanguage } from '@/lib/i18n';
import { getDiscoveryCopy } from '../copy';

interface DiscoveryAnswerSheetProps {
  isOpen: boolean;
  dateKey: string;
  question: DiscoveryQuestion | null;
  partnerName: string;
  /** 이전에 작성하던 임시저장 초안 (자동 복원용) */
  initialDraft?: DiscoveryAnswerDraft | null;
  /** 작성 중 변경사항 자동 임시저장 콜백 */
  onDraftChange?: (draft: DiscoveryAnswerDraft) => void;
  onClose: () => void;
  /** 봉인 애니메이션이 끝난 뒤 호출 */
  onSeal: (draft: DiscoveryAnswerDraft) => void;
  onSkip: () => void;
}

type Phase = 'FORM' | 'CONFIRM_SKIP' | 'SEALING';

export default function DiscoveryAnswerSheet(props: DiscoveryAnswerSheetProps) {
  return (
    <AnimatePresence>
      {props.isOpen && props.question && (
        <SheetBody key={`${props.dateKey}-${props.question.id}`} {...props} question={props.question} />
      )}
    </AnimatePresence>
  );
}

function SheetBody({
  dateKey,
  question,
  partnerName,
  initialDraft,
  onDraftChange,
  onClose,
  onSeal,
  onSkip,
}: DiscoveryAnswerSheetProps & { question: DiscoveryQuestion }) {
  const { language } = useLanguage();
  const meta = DISCOVERY_CATEGORIES[question.category];

  const [text, setText] = useState(() => initialDraft?.text ?? '');
  const [photos, setPhotos] = useState<DiscoveryPhoto[]>(() => initialDraft?.photos ?? []);
  const [showLink, setShowLink] = useState(() => Boolean(initialDraft?.link));
  const [linkInput, setLinkInput] = useState(() => initialDraft?.link ?? '');
  const [error, setError] = useState('');
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [phase, setPhase] = useState<Phase>('FORM');
  const [savedNotice, setSavedNotice] = useState(() =>
    Boolean(initialDraft && (initialDraft.text.trim() || initialDraft.photos.length > 0 || initialDraft.link))
  );
  const photoInputRef = useRef<HTMLInputElement>(null);

  const onDraftChangeRef = useRef(onDraftChange);
  const latestDraftRef = useRef<DiscoveryAnswerDraft>({
    text,
    photos,
    link: linkInput.trim() ? linkInput : null,
  });
  const skipFlushRef = useRef(false);
  const isFirstRenderRef = useRef(true);

  useEffect(() => {
    onDraftChangeRef.current = onDraftChange;
  });

  useEffect(() => {
    latestDraftRef.current = {
      text,
      photos,
      link: linkInput.trim() ? linkInput : null,
    };
  }, [text, photos, linkInput]);

  // 입력 멈춘 뒤 250ms 자동 임시저장
  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    if (phase === 'SEALING') return;
    const t = window.setTimeout(() => {
      onDraftChangeRef.current?.(latestDraftRef.current);
      const hasContent =
        latestDraftRef.current.text.trim().length > 0 ||
        latestDraftRef.current.photos.length > 0 ||
        Boolean(latestDraftRef.current.link);
      setSavedNotice(hasContent);
    }, 250);
    return () => window.clearTimeout(t);
  }, [text, photos, linkInput, phase]);

  // 닫기 / 백그라운드 전환 / 새로고침 시 마지막 입력까지 누락 없이 즉시 임시저장
  useEffect(() => {
    const flush = () => {
      if (skipFlushRef.current) return;
      onDraftChangeRef.current?.(latestDraftRef.current);
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVis);
      flush();
    };
  }, []);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError('');
    const room = DISCOVERY_MAX_PHOTOS - photos.length;
    if (room <= 0) {
      setError(`사진은 최대 ${DISCOVERY_MAX_PHOTOS}장까지 담을 수 있어요.`);
      return;
    }
    setIsProcessingPhoto(true);
    try {
      const picked = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, room);
      if (picked.length === 0) {
        setError('이미지 파일만 첨부할 수 있어요.');
        return;
      }
      const next: DiscoveryPhoto[] = [];
      for (const f of picked) next.push({ src: await compressDiscoveryImage(f), source: 'GALLERY' });
      setPhotos((prev) => [...prev, ...next].slice(0, DISCOVERY_MAX_PHOTOS));
      soundEngine.playTileSlideSound();
    } catch (e) {
      setError(e instanceof Error ? e.message : '사진을 불러오지 못했어요.');
    } finally {
      setIsProcessingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleSeal = () => {
    setError('');
    let link: string | null = null;
    if (linkInput.trim()) {
      link = normalizeDiscoveryLink(linkInput);
      if (!link) {
        setError('링크 형식을 확인해주세요. (예: https://...)');
        return;
      }
    }
    const draft: DiscoveryAnswerDraft = { text, photos, link };
    const result = validateDiscoveryDraft(question, draft);
    if (!result.ok) {
      setError(result.message || '답변을 확인해주세요.');
      return;
    }
    skipFlushRef.current = true;
    setPhase('SEALING');
    soundEngine.playPaperRustle();
    window.setTimeout(() => soundEngine.playStampThudSound(), 620);
    window.setTimeout(() => onSeal(draft), 1650);
  };

  const attachBtn =
    'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2D5C3] bg-white hover:bg-amber-50/60 text-stone-600 text-[11.5px] font-sans-ui disabled:opacity-50 cursor-pointer';

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-stone-900/55 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && phase !== 'SEALING') onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={getDiscoveryCopy(language).answerSheetAria}
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full sm:max-w-md max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl bg-[#FFFDF9] paper-texture border border-[#E8DFC8] shadow-2xl px-5 pt-5 pb-[max(env(safe-area-inset-bottom,0px),1.25rem)]"
      >
        {phase === 'SEALING' ? (
          <SealingAnimation partnerName={partnerName} />
        ) : (
          <div className="space-y-3.5">
            {/* 헤더 */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-sans-ui text-stone-500">
                  <span className="inline-flex items-center gap-1 text-amber-900 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-full">
                    {meta.emoji} {getCategoryLabel(question.category, language)}
                  </span>
                  <span>{formatDiscoveryDateLabel(dateKey)}</span>
                  {savedNotice && (
                    <span className="text-[10.5px] text-emerald-700/90 font-sans-ui">
                      · {language === 'en' ? 'Draft saved' : '임시저장됨'}
                    </span>
                  )}
                </div>
                <h2 className="mt-2 font-serif-warm font-bold text-stone-900 text-[17px] leading-snug break-keep">
                  {getQuestionText(question, language)}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="닫기"
                className="p-1.5 -mr-1 rounded-full hover:bg-stone-200/60 text-stone-400 hover:text-stone-700 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {question.isAdult && (
              <p className="text-[11.5px] font-serif-warm text-stone-600 bg-rose-50/70 border border-rose-200/70 rounded-xl px-3 py-2 leading-relaxed">
                두 사람 모두 동의한 질문이에요. 편한 만큼만 적어도 괜찮고, 언제든 건너뛸 수 있어요.
              </p>
            )}

            {/* 텍스트 답변 (기본) */}
            <div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, DISCOVERY_TEXT_MAX))}
                rows={3}
                placeholder="마음 가는 대로 짧게 적어줘"
                aria-label="답변"
                className="w-full resize-none px-3.5 py-3 rounded-xl border border-[#DECDBB] bg-white text-stone-800 text-[15px] leading-relaxed font-serif-warm focus:outline-none focus:border-[#6B1724] placeholder:text-stone-400"
              />
              <div className="flex items-center justify-between mt-1">
                {/* 보조 첨부 (선택) */}
                <div className="flex items-center gap-1.5">
                  <Paperclip className="w-3 h-3 text-stone-400" aria-hidden="true" />
                  {photos.length < DISCOVERY_MAX_PHOTOS && (
                    <button
                      type="button"
                      disabled={isProcessingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className={attachBtn}
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-[#6B1724]" />
                      {isProcessingPhoto ? '담는 중...' : '사진'}
                    </button>
                  )}
                  {!showLink && (
                    <button type="button" onClick={() => setShowLink(true)} className={attachBtn}>
                      <Link2 className="w-3.5 h-3.5 text-[#6B1724]" />
                      링크
                    </button>
                  )}
                  <span className="text-[10.5px] text-stone-400 font-sans-ui">선택</span>
                </div>
                <span className="text-[11px] font-mono text-stone-400">
                  {text.length}/{DISCOVERY_TEXT_MAX}
                </span>
              </div>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </div>

            {photos.length > 0 && (
              <div className="flex gap-2.5">
                {photos.map((p, i) => (
                  <div key={i} className="relative shrink-0 bg-white p-1 pb-3 shadow-sm border border-stone-200 rotate-[-1deg]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.src} alt={`첨부 사진 ${i + 1}`} className="w-16 h-16 object-cover bg-stone-100" />
                    <button
                      type="button"
                      onClick={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                      aria-label={`사진 ${i + 1} 삭제`}
                      className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-stone-900/80 text-white flex items-center justify-center shadow-md active:scale-95"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {showLink && (
              <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[#DECDBB] bg-white focus-within:border-[#6B1724]">
                <Link2 className="w-4 h-4 text-stone-400 shrink-0" />
                <input
                  type="url"
                  inputMode="url"
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  placeholder="상품·장소 링크"
                  className="flex-1 min-w-0 bg-transparent text-sm font-sans-ui text-stone-800 focus:outline-none placeholder:text-stone-400"
                />
                <button
                  type="button"
                  aria-label="링크 삭제"
                  onClick={() => {
                    setLinkInput('');
                    setShowLink(false);
                  }}
                  className="p-0.5 text-stone-400 hover:text-stone-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </label>
            )}

            {error && <p className="text-xs text-rose-700 font-sans-ui">{error}</p>}

            <p className="flex items-start gap-1.5 text-[11px] text-stone-500 font-serif-warm leading-relaxed">
              <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-800" />
              <span>
                봉인하면 고칠 수 없어요. {partnerName} 님은 내가 답했다는 것만 알 수 있고, 이날의 편지가 개봉되는 순간 두 사람의 답이 함께 열려요.
              </span>
            </p>

            {phase === 'CONFIRM_SKIP' ? (
              <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-2.5">
                <p className="text-xs font-serif-warm text-stone-700">
                  이번 질문을 건너뛸까요? 건너뛰어도 편지는 평소처럼 주고받을 수 있어요.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPhase('FORM')}
                    className="flex-1 py-2 rounded-lg border border-stone-300 bg-white text-stone-700 text-xs font-semibold"
                  >
                    돌아가기
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      skipFlushRef.current = true;
                      onSkip();
                    }}
                    className="flex-1 py-2 rounded-lg bg-stone-700 hover:bg-stone-800 text-white text-xs font-semibold"
                  >
                    건너뛰기
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPhase('CONFIRM_SKIP')}
                  className="px-4 py-2.5 rounded-xl border border-stone-300 hover:bg-stone-100 text-stone-600 text-xs font-sans-ui font-semibold cursor-pointer"
                >
                  건너뛰기
                </button>
                <button
                  type="button"
                  onClick={handleSeal}
                  disabled={isProcessingPhoto}
                  className="flex-1 py-2.5 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 text-sm font-serif-warm font-bold shadow-xs active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer"
                >
                  쪽지 봉인하기
                </button>
              </div>
            )}
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}

/** 쪽지가 반으로 접히고 실링 왁스가 찍히는 간결한 봉인 애니메이션 (~1.6s) */
function SealingAnimation({ partnerName }: { partnerName: string }) {
  return (
    <div className="py-10 flex flex-col items-center justify-center text-center select-none" aria-live="polite">
      <div className="relative w-40 h-28" style={{ perspective: 600 }}>
        <div className="absolute inset-x-0 bottom-0 h-1/2 rounded-b-md bg-[#FBF6EC] border border-[#DECDBB] shadow-md" />
        <motion.div
          initial={{ rotateX: 0 }}
          animate={{ rotateX: -178 }}
          transition={{ duration: 0.55, ease: [0.65, 0, 0.35, 1] }}
          style={{ transformOrigin: 'bottom center', transformStyle: 'preserve-3d' }}
          className="absolute inset-x-0 top-0 h-1/2 rounded-t-md bg-[#FFFDF9] border border-[#DECDBB]"
        >
          <div className="mt-3 mx-4 space-y-1.5 opacity-60">
            <div className="h-px bg-[#DECDBB]" />
            <div className="h-px bg-[#DECDBB] w-3/4" />
          </div>
        </motion.div>
        <motion.div
          initial={{ scale: 2.2, opacity: 0, rotate: -20 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{ delay: 0.58, duration: 0.32, ease: [0.34, 1.56, 0.64, 1] }}
          className="absolute left-1/2 top-[72%] -translate-x-1/2 -translate-y-1/2 w-11 h-11 rounded-full shadow-lg flex items-center justify-center"
          style={{ background: 'radial-gradient(circle at 35% 35%, #9E2A3C 0%, #6B1724 55%, #3D0B14 100%)' }}
        >
          <span className="font-serif-warm text-amber-100/90 text-sm font-bold">溫</span>
        </motion.div>
      </div>
      <motion.p
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.9, duration: 0.35 }}
        className="mt-6 font-serif-warm font-bold text-stone-900"
      >
        쪽지를 봉인했어요
      </motion.p>
      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.05, duration: 0.35 }}
        className="mt-1 text-xs text-stone-500 font-serif-warm"
      >
        편지가 개봉되면 {partnerName} 님의 답과 함께 열려요
      </motion.p>
    </div>
  );
}
