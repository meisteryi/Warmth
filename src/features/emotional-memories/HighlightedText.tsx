'use client';

import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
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
  const asideRef = useRef<HTMLElement>(null);
  const pendingChoice = useRef<Selection | null>(null);
  const [resolved, setResolved] = useState<Awaited<ReturnType<typeof resolveHighlights>>>([]);
  const resolvedRef = useRef(resolved);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [opened, setOpened] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const openedHighlights = highlights.filter((item) => opened.includes(item.id));

  useEffect(() => {
    resolvedRef.current = resolved;
  }, [resolved]);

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
    if (opened.length > 0) {
      asideRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [opened]);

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
        const end = start + range.toString().length;
        const rect = range.getBoundingClientRect();
        const lines = Array.from(range.getClientRects()).filter((line) => line.width > 0 && line.height > 0);
        const lastLine = lines.at(-1) ?? rect;
        const viewport = { left: visual?.offsetLeft ?? 0, top: visual?.offsetTop ?? 0, width: visual?.width ?? window.innerWidth, height: visual?.height ?? window.innerHeight };
        if (rect.bottom < viewport.top || rect.top > viewport.top + viewport.height) return setSelection(null);
        const safe = safeArea.current && getComputedStyle(safeArea.current);
        const inset = { left: parseFloat(safe?.paddingLeft || '0'), right: parseFloat(safe?.paddingRight || '0'), bottom: parseFloat(safe?.paddingBottom || '0') };
        const hasOverlap = resolvedRef.current.some(
          (item) => item.highlight.creatorId === viewerId && item.start < end && item.end > start,
        );
        const position = highlightToolbarPosition(lastLine, viewport, { width: hasOverlap ? 328 : 278, height: 54 }, inset);
        setSelection({ start, end, ...position });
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
  }, [canHighlight, viewerId]);

  const segments = useMemo(() => {
    const points = [...new Set([0, text.length, ...resolved.flatMap(({ start, end }) => [start, end])])].sort((a, b) => a - b);
    return points.slice(0, -1).map((start, index) => {
      const end = points[index + 1];
      const marks = resolved.filter((range) => range.start <= start && range.end >= end).map((range) => range.highlight);
      return { start, value: text.slice(start, end), marks };
    });
  }, [text, resolved]);

  const overlappingOwnIds = useMemo(() => {
    if (!selection || !canHighlight) return [];
    const ids = new Set<string>();
    for (const range of resolved) {
      if (range.highlight.creatorId === viewerId && range.start < selection.end && range.end > selection.start) {
        ids.add(range.highlight.id);
      }
    }
    return [...ids];
  }, [selection, canHighlight, resolved, viewerId]);

  function handleDelete(id: string) {
    onDelete(id);
    setOpened((prev) => prev.filter((item) => item !== id));
  }

  function removeOverlapping() {
    const selected = pendingChoice.current ?? selection;
    pendingChoice.current = null;
    if (!selected || !canHighlight) return;
    const ids = new Set<string>();
    for (const range of resolved) {
      if (range.highlight.creatorId === viewerId && range.start < selected.end && range.end > selected.start) {
        ids.add(range.highlight.id);
      }
    }
    for (const id of ids) handleDelete(id);
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }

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
        return <mark key={start} role="button" tabIndex={0} aria-label={marks.some((item) => item.comment) ? '코멘트가 있는 하이라이트' : '마음에 담은 문장 (눌러서 수정 또는 취소)'}
          onClick={() => {
            const sel = window.getSelection();
            if (!sel || sel.isCollapsed) setOpened(marks.map((item) => item.id));
          }}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpened(marks.map((item) => item.id)); } }}
          style={{ background: `linear-gradient(transparent 15%, ${color} 24% 86%, transparent 96%)`, color: 'inherit', borderRadius: '0.18em', boxDecorationBreak: 'clone', cursor: 'pointer', textDecoration: marks.some((item) => item.comment) ? 'underline dotted' : undefined }}>
          {value}
        </mark>;
      })}
    </span>
    {canHighlight && selection && createPortal(<div role="toolbar" aria-label="형광펜 색상"
      className={`flex h-[54px] items-center justify-center rounded-full border border-stone-200 bg-[#fffaf1] text-[#292524] shadow-md ${overlappingOwnIds.length > 0 ? 'w-[328px]' : 'w-[278px]'}`}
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
      {overlappingOwnIds.length > 0 && <>
        <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-stone-200" />
        <button type="button" aria-label="마음에 담기 취소" title="마음에 담기 취소"
          className="grid size-11 place-items-center rounded-full text-rose-600 hover:bg-rose-50 focus-visible:outline"
          onPointerDown={(event) => {
            pendingChoice.current = selection;
            if (event.pointerType === 'mouse') event.preventDefault();
          }}
          onPointerCancel={() => { pendingChoice.current = null; if (window.getSelection()?.isCollapsed) setSelection(null); }}
          onClick={removeOverlapping}>
          <X className="size-4.5" />
        </button>
      </>}
    </div>, document.body)}
    {error && <p role="status">문장을 담지 못했어요. 다시 선택해 주세요.</p>}
    {openedHighlights.length > 0 && <aside ref={asideRef} aria-label="문장 하이라이트" className="my-4 rounded-xl border border-stone-300 bg-[#fffaf1] p-4 text-sm text-[#292524] shadow-xs font-sans-ui">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-medium text-stone-500">마음에 담은 문장</span>
        <button type="button" className="text-xs text-stone-500 hover:text-stone-800 underline cursor-pointer" onClick={() => setOpened([])}>닫기</button>
      </div>
      {openedHighlights.map((item) => <HighlightNote key={item.id} item={item} name={names[item.creatorId]} editable={item.creatorId === viewerId && canHighlight} onSave={onSave} onDelete={handleDelete} />)}
    </aside>}
  </>;
}

function HighlightNote({ item, name, editable, onSave, onDelete }: {
  item: DiaryHighlight; name?: string; editable: boolean; onSave: Props['onSave']; onDelete: Props['onDelete'];
}) {
  const [comment, setComment] = useState(item.comment ?? '');
  return <section className="my-2 space-y-2 border-t border-stone-200/80 pt-2.5 first:border-t-0 first:pt-1">
    <p className="text-xs font-medium text-stone-600">{name ?? '상대방'} 님이 담은 문장</p>
    <blockquote className="border-l-3 pl-2.5 text-xs text-stone-700 font-serif-warm line-clamp-2" style={{ borderColor: HIGHLIGHT_COLORS[item.color] }}>
      {item.anchor.quote}
    </blockquote>
    {editable ? <form className="grid gap-2" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      onSave({ ...item, color: form.get('color') as HighlightColor, comment: comment.trim() || undefined, updatedAt: new Date().toISOString() });
    }}>
      <select name="color" aria-label="형광펜 색상 수정" defaultValue={item.color} className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs">
        {Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <input className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs" aria-label="코멘트" placeholder="짧은 코멘트 남기기" maxLength={200} value={comment} onChange={(event) => setComment(event.target.value)} />
      <div className="flex items-center justify-between pt-0.5">
        <button type="submit" className="rounded-lg bg-stone-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-700 cursor-pointer">저장</button>
        <button type="button" onClick={() => onDelete(item.id)} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 cursor-pointer">담기 취소</button>
      </div>
    </form> : item.comment && <p className="text-xs text-stone-700">{item.comment}</p>}
  </section>;
}
