'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createAnchor, HIGHLIGHT_COLORS, resolveHighlights, type DiaryHighlight, type HighlightColor } from './highlights';

const labels: Record<HighlightColor, string> = {
  butter: '버터 옐로우', rose: '로즈 핑크', sage: '세이지 그린',
  blue: '파우더 블루', lavender: '라벤더', peach: '피치',
};

interface Props {
  diaryId: string;
  text: string;
  viewerId: string;
  canHighlight: boolean;
  highlights: DiaryHighlight[];
  names: Record<string, string>;
  onSave: (highlight: DiaryHighlight) => void;
  onDelete: (id: string) => void;
}

type Selection = { start: number; end: number; x: number; y: number; bottom: number };

export function HighlightedText({ diaryId, text, viewerId, canHighlight, highlights, names, onSave, onDelete }: Props) {
  const body = useRef<HTMLSpanElement>(null);
  const [resolved, setResolved] = useState<Awaited<ReturnType<typeof resolveHighlights>>>([]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [opened, setOpened] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const openedHighlights = highlights.filter((item) => opened.includes(item.id));

  useEffect(() => {
    let active = true;
    resolveHighlights(text, highlights).then((result) => {
      if (active) setResolved(result);
    }).catch(() => {
      if (active) setResolved([]);
    });
    return () => { active = false; };
  }, [text, highlights]);

  useEffect(() => {
    if (!canHighlight) return;
    let frame = 0;
    function updateSelection() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const current = window.getSelection();
        const element = body.current;
        if (!element || !current?.rangeCount || current.isCollapsed) return setSelection(null);
        const range = current.getRangeAt(0);
        if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) return setSelection(null);
        const preceding = document.createRange();
        preceding.selectNodeContents(element);
        preceding.setEnd(range.startContainer, range.startOffset);
        const start = preceding.toString().length;
        const rect = range.getBoundingClientRect();
        setSelection({ start, end: start + range.toString().length, x: (rect.left + rect.right) / 2, y: rect.top, bottom: rect.bottom });
      });
    }
    document.addEventListener('selectionchange', updateSelection);
    document.addEventListener('scroll', updateSelection, true);
    window.addEventListener('resize', updateSelection);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('selectionchange', updateSelection);
      document.removeEventListener('scroll', updateSelection, true);
      window.removeEventListener('resize', updateSelection);
    };
  }, [canHighlight]);

  const segments = useMemo(() => {
    const points = [...new Set([0, text.length, ...resolved.flatMap(({ start, end }) => [start, end])])].sort((a, b) => a - b);
    return points.slice(0, -1).map((start, index) => {
      const end = points[index + 1];
      const marks = resolved.filter((range) => range.start <= start && range.end >= end).map((range) => range.highlight);
      return { start, value: text.slice(start, end), marks };
    });
  }, [text, resolved]);

  async function add(color: HighlightColor) {
    if (!selection || !canHighlight) return;
    try {
      const anchor = await createAnchor(text, selection.start, selection.end);
      if (!anchor) return;
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      onSave({ id, diaryId, creatorId: viewerId, anchor, color, createdAt: now, updatedAt: now });
      setOpened([id]);
      window.getSelection()?.removeAllRanges();
      setSelection(null);
      setError(false);
    } catch {
      setError(true);
    }
  }

  return <>
    <span ref={body} style={{ userSelect: 'text', WebkitUserSelect: 'text' }}>
      {segments.map(({ start, value, marks }) => {
        const mark = marks.at(-1);
        if (!mark) return <span key={start}>{value}</span>;
        const color = HIGHLIGHT_COLORS[mark.color];
        return <mark key={start} role="button" tabIndex={0} aria-label={marks.some((item) => item.comment) ? '코멘트가 있는 하이라이트' : undefined}
          onClick={() => { if (window.getSelection()?.isCollapsed) setOpened(marks.map((item) => item.id)); }}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpened(marks.map((item) => item.id)); } }}
          style={{ background: `linear-gradient(transparent 15%, ${color} 24% 86%, transparent 96%)`, color: 'inherit', borderRadius: '0.18em', boxDecorationBreak: 'clone', cursor: 'pointer', textDecoration: marks.some((item) => item.comment) ? 'underline dotted' : undefined }}>
          {value}
        </mark>;
      })}
    </span>
    {canHighlight && selection && <div role="toolbar" aria-label="형광펜 색상" className="flex gap-1 rounded-full border border-stone-200 bg-[#fffaf1] p-1.5 text-[#292524] shadow-sm"
      style={{ position: 'fixed', zIndex: 80, left: Math.min(window.innerWidth - 116, Math.max(116, selection.x)), top: selection.y > 150 ? selection.y - 49 : Math.min(window.innerHeight - 45, selection.bottom + 8), transform: 'translateX(-50%)' }}>
      {Object.entries(labels).map(([id, label]) => <button key={id} type="button" aria-label={label} title={label} className="grid size-8 place-items-center rounded-full focus-visible:outline"
        onPointerDown={(event) => event.preventDefault()} onClick={() => void add(id as HighlightColor)}>
        <span className="size-5 rounded-full border border-stone-400/30" style={{ backgroundColor: HIGHLIGHT_COLORS[id as HighlightColor] }} />
      </button>)}
    </div>}
    {error && <p role="status">문장을 담지 못했어요. 다시 선택해 주세요.</p>}
    {openedHighlights.length > 0 && <aside aria-label="문장 하이라이트" className="my-4 rounded-xl border border-stone-300 bg-[#fffaf1] p-4 text-sm text-[#292524]">
      {openedHighlights.map((item) => <HighlightNote key={item.id} item={item} name={names[item.creatorId]} editable={item.creatorId === viewerId && canHighlight} onSave={onSave} onDelete={onDelete} />)}
      <button type="button" className="mt-2 underline" onClick={() => setOpened([])}>닫기</button>
    </aside>}
  </>;
}

function HighlightNote({ item, name, editable, onSave, onDelete }: {
  item: DiaryHighlight; name?: string; editable: boolean; onSave: Props['onSave']; onDelete: Props['onDelete'];
}) {
  const [comment, setComment] = useState(item.comment ?? '');
  return <section className="my-2">
    <p>{name ?? '상대방'} 님이 담은 문장</p>
    {editable ? <form className="grid gap-2" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      onSave({ ...item, color: form.get('color') as HighlightColor, comment: comment.trim() || undefined, updatedAt: new Date().toISOString() });
    }}>
      <select name="color" aria-label="형광펜 색상 수정" defaultValue={item.color}>
        {Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <input className="rounded border border-stone-300 px-2 py-1" aria-label="코멘트" placeholder="짧은 코멘트 남기기" maxLength={200} value={comment} onChange={(event) => setComment(event.target.value)} />
      <div className="flex gap-4"><button type="submit">저장</button><button type="button" onClick={() => onDelete(item.id)}>삭제</button></div>
    </form> : item.comment && <p>{item.comment}</p>}
  </section>;
}
