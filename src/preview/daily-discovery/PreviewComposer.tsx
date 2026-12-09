'use client';

/**
 * [프리뷰 전용] 간이 편지 작성기
 * 운영 WriteDiaryModal은 AI 관문 퀴즈·온기 온도·Firestore 조회와 강하게 결합되어 있어,
 * 프리뷰에서는 같은 편지지 감성의 최소 작성기로 '일기 작성 및 전송' 흐름만 재현한다.
 */
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Send, X } from 'lucide-react';
import { WAX_COLORS } from '@/types/diary';

export interface ComposerSubmit {
  title: string;
  content: string;
  waxColor: string;
  quizPrompt: string;
  quizAnswer: string;
}

export default function PreviewComposer({
  authorName,
  partnerName,
  onSubmit,
  onClose,
}: {
  authorName: string;
  partnerName: string;
  onSubmit: (v: ComposerSubmit) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [waxColor, setWaxColor] = useState(WAX_COLORS[0].hex);
  const [quizPrompt, setQuizPrompt] = useState('우리 둘만의 암호는?');
  const [quizAnswer, setQuizAnswer] = useState('온기');
  const [error, setError] = useState('');

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      className="w-full max-w-xl mx-auto px-4 py-6"
    >
      <div className="relative rounded-2xl p-5 sm:p-8 shadow-2xl paper-theme-ivory border border-[#DECDBB] space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] text-stone-500 font-serif-warm">To. {partnerName}</p>
            <h2 className="font-serif-warm font-bold text-stone-900 text-lg">오늘의 편지 쓰기</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="닫기" className="p-1.5 rounded-full hover:bg-stone-200/60 text-stone-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          value={title}
          onChange={(e) => setTitle(e.target.value.slice(0, 40))}
          placeholder="편지 제목"
          className="w-full bg-transparent border-b border-[#DECDBB] py-2 font-serif-warm font-bold text-stone-900 text-base focus:outline-none focus:border-[#6B1724] placeholder:text-stone-400"
        />
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={8}
          placeholder="오늘 하루를 다정하게 적어보세요"
          className="w-full bg-transparent resize-none font-serif-warm text-stone-800 text-[15px] leading-8 focus:outline-none placeholder:text-stone-400"
        />

        <div className="space-y-2 p-3 rounded-xl bg-white/70 border border-[#E8DFC8]">
          <p className="text-xs font-sans-ui font-semibold text-stone-700">봉인 관문 (깜짝 퀴즈)</p>
          <input
            value={quizPrompt}
            onChange={(e) => setQuizPrompt(e.target.value)}
            placeholder="질문"
            className="w-full px-3 py-2 rounded-lg border border-stone-200 bg-white text-sm font-serif-warm focus:outline-none focus:border-[#6B1724]"
          />
          <input
            value={quizAnswer}
            onChange={(e) => setQuizAnswer(e.target.value)}
            placeholder="정답"
            className="w-full px-3 py-2 rounded-lg border border-stone-200 bg-white text-sm font-serif-warm focus:outline-none focus:border-[#6B1724]"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-sans-ui text-stone-600">실링 왁스</span>
          {WAX_COLORS.map((w) => (
            <button
              key={w.hex}
              type="button"
              onClick={() => setWaxColor(w.hex)}
              aria-label={w.label}
              className={`w-7 h-7 rounded-full border-2 transition-transform ${waxColor === w.hex ? 'border-stone-800 scale-110' : 'border-white'}`}
              style={{ background: w.hex }}
            />
          ))}
        </div>

        {error && <p className="text-xs text-rose-700 font-sans-ui">{error}</p>}

        <button
          type="button"
          onClick={() => {
            if (!title.trim() || !content.trim()) {
              setError('제목과 내용을 적어주세요.');
              return;
            }
            onSubmit({ title: title.trim(), content: content.trim(), waxColor, quizPrompt, quizAnswer });
          }}
          className="w-full py-3 rounded-full bg-[#6B1724] hover:bg-[#831D2D] text-amber-50 font-serif-warm font-bold shadow-lg flex items-center justify-center gap-2 active:scale-[0.98]"
        >
          <Send className="w-4 h-4 text-amber-200" />
          왁스로 봉인해서 보내기
        </button>
        <p className="text-center text-[11px] text-stone-400 font-serif-warm">From. {authorName}</p>
      </div>
    </motion.div>
  );
}
