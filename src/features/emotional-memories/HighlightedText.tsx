'use client';

import { createPortal } from 'react-dom';
import { highlightToolbarPosition } from './highlightPosition';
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

type Selection = { start: number; end: number; left: number; top: number; docked: boolean };

export function HighlightedText({ diaryId, text, viewerId, canHighlight, highlights, names, onSave, onDelete }: Props) {
  const body = useRef<HTMLSpanElement>(null);
  const safeArea = useRef<HTMLSpanElement>(null);
  const pendingChoice = useRef<Selection | null>(null);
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
    const visual = window.visualViewport;
    function updateSelection() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const current = window.getSelection();
        const element = body.current;
        if (!element || !current?.rangeCount || current.isCollapsed) {
          if (!pendingChoice.current) setSelection(null);
          return;
        }
        const range = current.getRangeAt(0);
        if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) return setSelection(null);
        const preceding = document.createRange();
        preceding.selectNodeContents(element);
        preceding.setEnd(range.startContainer, range.startOffset);
        const start = preceding.toString().length;
        const rect = range.getBoundingClientRect();
        const lines = Array.from(range.getClientRects()).filter((line) => line.width > 0 && line.height > 0);
        const lastLine = lines.at(-1) ?? rect;
        const viewport = { left: visual?.offsetLeft ?? 0, top: visual?.offsetTop ?? 0, width: visual?.width ?? window.innerWidth, height: visual?.height ?? window.innerHeight };
        if (rect.bottom < viewport.top || rect.top > viewport.top + viewport.height) return setSelection(null);
        const safe = safeArea.current && getComputedStyle(safeArea.current);
        const inset = { left: parseFloat(safe?.paddingLeft || '0'), right: parseFloat(safe?.paddingRight || '0'), bottom: parseFloat(safe?.paddingBottom || '0') };
        const position = highlightToolbarPosition(lastLine, viewport, { width: 278, height: 54 }, inset);
        setSelection({ start, end: start + range.toString().length, ...position });
      });
    }
    document.addEventListener('selectionchange', updateSelection);
    document.addEventListener('scroll', updateSelection, true);
    window.addEventListener('resize', updateSelection);
    visual?.addEventListener('resize', updateSelection);
    visual?.addEventListener('scroll', updateSelection);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('selectionchange', updateSelection);
      document.removeEventListener('scroll', updateSelection, true);
      window.removeEventListener('resize', updateSelection);
      visual?.removeEventListener('resize', updateSelection);
      visual?.removeEventListener('scroll', updateSelection);
      pendingChoice.current = null;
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
    const selected = pendingChoice.current ?? selection;
    pendingChoice.current = null;
    if (!selected || !canHighlight) return;
    try {
      const anchor = await createAnchor(text, selected.start, selected.end);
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
    <span ref={safeArea} aria-hidden="true" style={{ position: 'fixed', visibility: 'hidden', pointerEvents: 'none', paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)', paddingBottom: 'env(safe-area-inset-bottom)' }} />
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
    {canHighlight && selection && createPortal(<div role="toolbar" aria-label="형광펜 색상" className="flex h-[54px] w-[278px] items-center justify-center rounded-full border border-stone-200 bg-[#fffaf1] text-[#292524] shadow-sm"
      data-docked={selection.docked}
      style={{ position: 'fixed', zIndex: 80, left: selection.left, top: selection.top }}>
      {Object.entries(labels).map(([id, label]) => <button key={id} type="button" aria-label={label} title={label} className="grid size-11 place-items-center rounded-full focus-visible:outline"
        onPointerDown={(event) => {
          pendingChoice.current = selection;
          if (event.pointerType === 'mouse') event.preventDefault();
        }}
        onPointerCancel={() => { pendingChoice.current = null; if (window.getSelection()?.isCollapsed) setSelection(null); }}
        onClick={() => void add(id as HighlightColor)}>
        <span className="size-5 rounded-full border border-stone-400/30" style={{ backgroundColor: HIGHLIGHT_COLORS[id as HighlightColor] }} />
      </button>)}
    </div>, document.body)}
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
