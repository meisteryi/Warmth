'use client';

/**
 * 감사일기 작성 시트
 * - 기본 3줄, 자유롭게 추가·삭제, 한 줄만 적어도 봉인 가능
 * - 줄마다 사진 1장 (선택)
 * - 입력 내용은 초안으로 자동 저장 (봉인 전까지 본인만)
 * - 봉인: 줄들이 노트 안으로 접혀 들어가고 클로버 스티커가 '꾹' 붙는 짧은 연출
 */
import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ImagePlus, Leaf, Plus, X } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import { soundEngine } from '@/lib/audio';
import { compressDiscoveryImage } from '../../daily-discovery/imageCompress';
import type { GratitudeItem } from '../types';
import {
  GRATITUDE_MAX_ITEMS,
  GRATITUDE_MAX_PHOTOS,
  GRATITUDE_TEXT_MAX,
  countGratitudeMoments,
  countGratitudePhotos,
  newGratitudeItemId,
  validateGratitudeItems,
} from '../rules';
import { formatWeekRange, formatWeekTitle } from '../schedule';
import { getGratitudeCopy } from '../copy';
import GratitudeNoteArt, { SAGE } from './GratitudeNoteArt';

export interface GratitudeComposerProps {
  isOpen: boolean;
  weekKey: string;
  initialItems: GratitudeItem[];
  partnerName: string;
  /** 봉인하면 곧바로 두 사람 모두 봉인 상태가 되는지 (연출 문구용) */
  partnerAlreadySealed: boolean;
  onDraftChange: (items: GratitudeItem[]) => void;
  onSeal: (items: GratitudeItem[]) => void;
  onClose: () => void;
  timeScale?: number;
}

function AutoTextarea({
  value,
  onChange,
  placeholder,
  label,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);
  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  return (
    <textarea
      ref={ref}
      value={value}
      rows={1}
      aria-label={label}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value.slice(0, GRATITUDE_TEXT_MAX))}
      className="w-full resize-none bg-transparent border-0 border-b border-dashed border-[#DCCFB8] focus:border-[#6B1724] focus:outline-none px-0.5 py-1.5 text-[15px] leading-relaxed font-serif-warm text-stone-800 placeholder:text-stone-400/90"
    />
  );
}

function SealingStage({ reveal, partnerName, timeScale = 1 }: { reveal: boolean; partnerName: string; timeScale?: number }) {
  const { language } = useLanguage();
  const c = getGratitudeCopy(language);
  const reduce = useReducedMotion();
  const [stage, setStage] = useState<'folding' | 'sealed'>('folding');
  useEffect(() => {
    const t = window.setTimeout(() => {
      setStage('sealed');
      soundEngine.playStampThudSound();
    }, reduce ? 50 : 650 * timeScale);
    return () => window.clearTimeout(t);
  }, [reduce, timeScale]);
  return (
    <div className="py-8 flex flex-col items-center gap-5" data-testid="gratitude-sealing" data-stage={stage}>
      <motion.div
        initial={{ scale: 1.08, y: -6 }}
        animate={{ scale: 1, y: 0 }}
        transition={{ duration: reduce ? 0 : 0.5 * timeScale, ease: [0.16, 1, 0.3, 1] }}
      >
        <GratitudeNoteArt state={stage === 'sealed' ? 'sealed' : 'folded'} width={190} timeScale={timeScale} />
      </motion.div>
      {/* 작은 잎사귀가 위로 흩날림 */}
      {stage === 'sealed' && !reduce && (
        <div className="relative h-0 w-full" aria-hidden="true">
          {[...Array(6)].map((_, i) => (
            <motion.span
              key={i}
              className="absolute left-1/2"
              initial={{ x: 0, y: -40, opacity: 0, rotate: 0 }}
              animate={{ x: (i - 2.5) * 26, y: -110 - (i % 3) * 14, opacity: [0, 1, 0], rotate: (i - 2.5) * 40 }}
              transition={{ duration: 0.9 * timeScale, delay: i * 0.04 * timeScale, ease: 'easeOut' }}
            >
              <Leaf className="w-3.5 h-3.5" style={{ color: SAGE }} />
            </motion.span>
          ))}
        </div>
      )}
      <AnimatePresence mode="wait">
        <motion.div
          key={stage}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="text-center"
        >
          <p className="font-serif-warm font-bold text-stone-900 text-[16px]">
            {stage === 'folding' ? c.sealing : reveal ? c.sealedReveal : c.sealed}
          </p>
          {stage === 'sealed' && !reveal && <p className="mt-1 text-[12.5px] text-stone-500 font-serif-warm">{c.sealedSub(partnerName)}</p>}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export default function GratitudeComposer(props: GratitudeComposerProps) {
  return <AnimatePresence>{props.isOpen && <ComposerBody key={props.weekKey} {...props} />}</AnimatePresence>;
}

function ComposerBody({
  weekKey,
  initialItems,
  partnerName,
  partnerAlreadySealed,
  onDraftChange,
  onSeal,
  onClose,
  timeScale = 1,
}: GratitudeComposerProps) {
  const { language } = useLanguage();
  const lang = language === 'en' ? 'en' : 'ko';
  const c = getGratitudeCopy(lang);
  const reduce = useReducedMotion();
  const [items, setItems] = useState<GratitudeItem[]>(initialItems);
  const [phase, setPhase] = useState<'EDIT' | 'SEALING'>('EDIT');
  const [error, setError] = useState<string | null>(null);
  const [savedTick, setSavedTick] = useState(0);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [busyPhotoId, setBusyPhotoId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoTarget = useRef<string | null>(null);
  const first = useRef(true);
  const onDraftChangeRef = useRef(onDraftChange);
  const latestItemsRef = useRef(items);
  const skipFlushRef = useRef(false);

  useEffect(() => {
    onDraftChangeRef.current = onDraftChange;
  });

  useEffect(() => {
    latestItemsRef.current = items;
  }, [items]);

  // 초안 자동 저장 (입력 멈춘 뒤 250ms)
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (phase === 'SEALING') return;
    const t = window.setTimeout(() => {
      onDraftChangeRef.current(latestItemsRef.current);
      setSavedTick((n) => n + 1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [items, phase]);

  // 닫기 / 백그라운드 전환 / 새로고침 시 마지막 입력까지 누락 없이 즉시 임시저장
  useEffect(() => {
    const flush = () => {
      if (skipFlushRef.current) return;
      onDraftChangeRef.current(latestItemsRef.current);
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

  const count = countGratitudeMoments(items);
  const photos = countGratitudePhotos(items);
  const setText = (id: string, text: string) => {
    setError(null);
    setItems((list) => list.map((it) => (it.id === id ? { ...it, text } : it)));
  };
  const add = () => {
    if (items.length >= GRATITUDE_MAX_ITEMS) return;
    const id = newGratitudeItemId();
    setItems((list) => [...list, { id, text: '', photo: null }]);
    setFocusId(id);
    soundEngine.playTileSlideSound();
  };
  const remove = (id: string) => {
    setItems((list) => (list.length <= 1 ? [{ ...list[0], text: '', photo: null }] : list.filter((it) => it.id !== id)));
  };
  const pickPhoto = (id: string) => {
    photoTarget.current = id;
    fileRef.current?.click();
  };
  const onFile = async (file: File | undefined) => {
    const id = photoTarget.current;
    if (!file || !id) return;
    setBusyPhotoId(id);
    try {
      const src = await compressDiscoveryImage(file);
      setItems((list) => list.map((it) => (it.id === id ? { ...it, photo: { src } } : it)));
    } catch {
      setError('사진을 불러오지 못했어요.');
    } finally {
      setBusyPhotoId(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const seal = () => {
    const v = validateGratitudeItems(items);
    if (!v.ok) {
      setError(v.message ?? null);
      return;
    }
    skipFlushRef.current = true;
    onDraftChange(items);
    setPhase('SEALING');
    soundEngine.playPaperRustle();
    window.setTimeout(() => onSeal(items), reduce ? 400 : 1900 * timeScale);
  };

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
        aria-label={c.composerAria}
        data-testid="gratitude-composer"
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full sm:max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl bg-[#FFFDF8] paper-texture border border-[#E3DCC9] shadow-2xl px-5 pt-5 pb-[max(env(safe-area-inset-bottom,0px),1.25rem)]"
      >
        {phase === 'SEALING' ? (
          <SealingStage reveal={partnerAlreadySealed} partnerName={partnerName} timeScale={timeScale} />
        ) : (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11.5px] font-sans-ui text-[#3F5A3D]">
                  {formatWeekTitle(weekKey, lang)} · {formatWeekRange(weekKey)}
                </p>
                <h2 className="mt-1 font-serif-warm font-bold text-stone-900 text-[18px] leading-snug break-keep">{c.prompt}</h2>
                <p className="mt-1 text-[12px] font-serif-warm text-stone-500 break-keep">{c.subPrompt}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={c.close}
                className="p-1.5 -mr-1 rounded-full hover:bg-stone-200/60 text-stone-400 hover:text-stone-700 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="space-y-2.5" data-testid="gratitude-items">
              <AnimatePresence initial={false}>
                {items.map((it, i) => {
                  const filled = it.text.trim().length > 0;
                  return (
                    <motion.li
                      key={it.id}
                      layout={!reduce}
                      initial={{ opacity: 0, y: -8, rotate: -1.5 }}
                      animate={{ opacity: 1, y: 0, rotate: 0 }}
                      exit={{ opacity: 0, x: 40, rotate: 4, transition: { duration: 0.22 } }}
                      transition={{ duration: 0.28, ease: 'easeOut' }}
                      className="flex items-start gap-2.5"
                      data-testid="gratitude-item"
                    >
                      {/* 번호 + 다 적으면 잎이 돋아남 */}
                      <span className="relative mt-2 w-6 h-6 shrink-0 rounded-full border border-[#C9D8C2] bg-[#F3F7EF] text-[11px] font-mono text-[#3F5A3D] inline-flex items-center justify-center">
                        {i + 1}
                        <AnimatePresence>
                          {filled && (
                            <motion.span
                              initial={{ scale: 0, rotate: -40 }}
                              animate={{ scale: 1, rotate: 0 }}
                              exit={{ scale: 0 }}
                              transition={{ type: 'spring', stiffness: 420, damping: 16 }}
                              className="absolute -top-2 -right-1.5"
                            >
                              <Leaf className="w-3.5 h-3.5 fill-[#8FB287]" style={{ color: SAGE }} />
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </span>
                      <div className="flex-1 min-w-0">
                        <AutoTextarea
                          value={it.text}
                          onChange={(v) => setText(it.id, v)}
                          placeholder={c.placeholder[i] ?? c.placeholderMore}
                          label={`${i + 1}`}
                          autoFocus={focusId === it.id}
                        />
                        <div className="mt-1 flex items-center gap-2">
                          {it.photo?.src ? (
                            <span className="relative inline-block">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={it.photo.src} alt="" className="w-14 h-14 object-cover rounded-md border border-[#E3D8C5] rotate-[-2deg] shadow-xs" />
                              <button
                                type="button"
                                aria-label={c.removePhoto}
                                onClick={() => setItems((list) => list.map((x) => (x.id === it.id ? { ...x, photo: null } : x)))}
                                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-stone-800 text-white inline-flex items-center justify-center"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              data-testid="gratitude-add-photo"
                              disabled={busyPhotoId === it.id || photos >= GRATITUDE_MAX_PHOTOS}
                              onClick={() => pickPhoto(it.id)}
                              className="inline-flex items-center gap-1 text-[11.5px] font-sans-ui text-stone-500 hover:text-[#6B1724] disabled:opacity-40"
                            >
                              <ImagePlus className="w-3.5 h-3.5" />
                              {busyPhotoId === it.id ? '…' : c.addPhoto}
                            </button>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={c.removeItem}
                        data-testid="gratitude-remove-item"
                        onClick={() => remove(it.id)}
                        className="mt-2 p-1 rounded-full text-stone-300 hover:text-stone-600 hover:bg-stone-100"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ol>

            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />

            <button
              type="button"
              data-testid="gratitude-add-item"
              onClick={add}
              disabled={items.length >= GRATITUDE_MAX_ITEMS}
              className="w-full py-2.5 rounded-xl border border-dashed border-[#CBBF9F] text-[13px] font-serif-warm text-[#3F5A3D] hover:bg-[#F6F8F1] disabled:opacity-40 inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> {c.addItem}
            </button>

            <div className="flex items-center justify-between text-[12px] font-sans-ui">
              <motion.span
                key={count}
                initial={{ scale: reduce ? 1 : 1.15 }}
                animate={{ scale: 1 }}
                className="text-[#3F5A3D] font-semibold"
                data-testid="gratitude-composer-count"
                data-count={count}
              >
                {c.countMine(count)}
              </motion.span>
              <span className="text-stone-400">
                {savedTick > 0 ? c.draftSaved : c.optional}
              </span>
            </div>

            {error && (
              <p role="alert" className="text-[12.5px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {error}
              </p>
            )}

            <div className="space-y-1.5">
              <button
                type="button"
                data-testid="gratitude-seal"
                onClick={seal}
                disabled={count === 0}
                className="w-full py-3.5 rounded-xl bg-[#6B1724] hover:bg-[#831D2D] disabled:bg-stone-300 disabled:text-stone-500 text-amber-50 text-[14px] font-serif-warm font-bold shadow-sm active:scale-[0.98] transition"
              >
                {c.seal}
              </button>
              <p className="text-center text-[11px] text-stone-400 font-sans-ui">{c.sealHint}</p>
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
