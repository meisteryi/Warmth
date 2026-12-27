'use client';

import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { highlightToolbarPosition } from './highlightPosition';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createAnchor, HIGHLIGHT_COLORS, resolveHighlights, type DiaryHighlight, type HighlightColor } from './highlights';
import { hapticFeedback } from '@/lib/haptics';
import { measureRangeRects, offsetFromPoint, sentenceBoundsAt, type TextBounds } from './touchSelection';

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
type HandleCoords = {
  startX: number; startTop: number; startBottom: number;
  endX: number; endTop: number; endBottom: number;
};

const LONG_PRESS_MS = 320;
const MOVE_CANCEL_PX = 10;

export function HighlightedText({ diaryId, text, viewerId, canHighlight, highlights, names, onSave, onDelete }: Props) {
  const body = useRef<HTMLSpanElement>(null);
  const safeArea = useRef<HTMLSpanElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const handlesRef = useRef<HTMLDivElement>(null);
  const pendingChoice = useRef<Selection | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const touchOrigin = useRef<{ x: number; y: number } | null>(null);
  const justLongPressed = useRef(false);
  const draggingHandle = useRef<'start' | 'end' | null>(null);

  const isTouchMode = useSyncExternalStore(
    (onStoreChange) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {};
      const mq = window.matchMedia('(pointer: coarse)');
      mq.addEventListener('change', onStoreChange);
      return () => mq.removeEventListener('change', onStoreChange);
    },
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window),
    () => false,
  );
  const [resolved, setResolved] = useState<Awaited<ReturnType<typeof resolveHighlights>>>([]);
  const resolvedRef = useRef(resolved);
  const [customRange, setCustomRange] = useState<TextBounds | null>(null);
  const [handles, setHandles] = useState<HandleCoords | null>(null);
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

  // Desktop / fine-pointer: native selectionchange listener
  useEffect(() => {
    if (!canHighlight || isTouchMode) return;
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
  }, [canHighlight, isTouchMode, viewerId]);

  // Mobile / coarse-pointer: measure customRange rects & keep toolbar/handles synced on scroll/resize
  useEffect(() => {
    if (!canHighlight || !isTouchMode || !customRange) return;
    let frame = 0;
    const visual = window.visualViewport;
    function syncCustomSelection() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const element = body.current;
        if (!element || !customRange) return;
        const measured = measureRangeRects(element, customRange.start, customRange.end);
        if (!measured) {
          setSelection(null);
          setHandles(null);
          return;
        }
        const viewport = { left: visual?.offsetLeft ?? 0, top: visual?.offsetTop ?? 0, width: visual?.width ?? window.innerWidth, height: visual?.height ?? window.innerHeight };
        if (measured.boundingRect.bottom < viewport.top || measured.boundingRect.top > viewport.top + viewport.height) {
          setSelection(null);
          setHandles(null);
          return;
        }
        const safe = safeArea.current && getComputedStyle(safeArea.current);
        const inset = { left: parseFloat(safe?.paddingLeft || '0'), right: parseFloat(safe?.paddingRight || '0'), bottom: parseFloat(safe?.paddingBottom || '0') };
        const hasOverlap = resolvedRef.current.some(
          (item) => item.highlight.creatorId === viewerId && item.start < customRange.end && item.end > customRange.start,
        );
        const position = highlightToolbarPosition(measured.lastLine, viewport, { width: hasOverlap ? 328 : 278, height: 54 }, inset);
        setSelection({ start: customRange.start, end: customRange.end, ...position });
        setHandles({
          startX: measured.firstLine.left,
          startTop: measured.firstLine.top,
          startBottom: measured.firstLine.bottom,
          endX: measured.lastLine.right,
          endTop: measured.lastLine.top,
          endBottom: measured.lastLine.bottom,
        });
      });
    }
    syncCustomSelection();
    document.addEventListener('scroll', syncCustomSelection, true);
    window.addEventListener('resize', syncCustomSelection);
    visual?.addEventListener('resize', syncCustomSelection);
    visual?.addEventListener('scroll', syncCustomSelection);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('scroll', syncCustomSelection, true);
      window.removeEventListener('resize', syncCustomSelection);
      visual?.removeEventListener('resize', syncCustomSelection);
      visual?.removeEventListener('scroll', syncCustomSelection);
    };
  }, [canHighlight, isTouchMode, customRange, viewerId, resolved]);

  // Dismiss custom touch selection when tapping outside toolbar/handles
  useEffect(() => {
    if (!isTouchMode || !customRange) return;
    function onOutsideTouch(event: TouchEvent) {
      if (justLongPressed.current) return;
      const target = event.target as Node | null;
      if (!target) return;
      if (toolbarRef.current?.contains(target) || handlesRef.current?.contains(target)) return;
      setCustomRange(null);
      setHandles(null);
      setSelection(null);
    }
    document.addEventListener('touchstart', onOutsideTouch, { passive: true });
    return () => document.removeEventListener('touchstart', onOutsideTouch);
  }, [isTouchMode, customRange]);

  // Cleanup long-press timer on unmount
  useEffect(() => () => {
    if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current);
  }, []);

  const clearLongPressTimer = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleBodyTouchStart = (event: React.TouchEvent<HTMLSpanElement>) => {
    if (!canHighlight || !isTouchMode || event.touches.length !== 1) return;
    const touch = event.touches[0];
    touchOrigin.current = { x: touch.clientX, y: touch.clientY };
    justLongPressed.current = false;
    clearLongPressTimer();
    const x = touch.clientX;
    const y = touch.clientY;
    longPressTimer.current = window.setTimeout(() => {
      longPressTimer.current = null;
      const element = body.current;
      if (!element) return;
      const offset = offsetFromPoint(element, x, y);
      if (offset === null) return;
      const bounds = sentenceBoundsAt(text, offset);
      if (!bounds) return;
      justLongPressed.current = true;
      hapticFeedback.light();
      setCustomRange(bounds);
    }, LONG_PRESS_MS);
  };

  const handleBodyTouchMove = (event: React.TouchEvent<HTMLSpanElement>) => {
    if (!touchOrigin.current || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - touchOrigin.current.x;
    const dy = touch.clientY - touchOrigin.current.y;
    if (dx * dx + dy * dy > MOVE_CANCEL_PX * MOVE_CANCEL_PX) {
      clearLongPressTimer();
    }
  };

  const handleBodyTouchEnd = () => {
    clearLongPressTimer();
    touchOrigin.current = null;
    if (justLongPressed.current) {
      window.setTimeout(() => { justLongPressed.current = false; }, 250);
    }
  };

  const handleStartHandleTouchStart = (event: React.TouchEvent) => {
    event.stopPropagation();
    draggingHandle.current = 'start';
  };

  const handleEndHandleTouchStart = (event: React.TouchEvent) => {
    event.stopPropagation();
    draggingHandle.current = 'end';
  };

  const handleDragMove = (event: React.TouchEvent) => {
    const side = draggingHandle.current;
    const element = body.current;
    if (!side || !element || !customRange || event.touches.length !== 1) return;
    event.stopPropagation();
    const touch = event.touches[0];
    const offset = offsetFromPoint(element, touch.clientX, touch.clientY - 16);
    if (offset === null) return;
    setCustomRange((prev) => {
      if (!prev) return prev;
      if (side === 'start') {
        const nextStart = Math.max(0, Math.min(prev.end - 1, offset));
        return nextStart === prev.start ? prev : { start: nextStart, end: prev.end };
      }
      const nextEnd = Math.min(text.length, Math.max(prev.start + 1, offset));
      return nextEnd === prev.end ? prev : { start: prev.start, end: nextEnd };
    });
  };

  const handleDragEnd = (event: React.TouchEvent) => {
    event.stopPropagation();
    draggingHandle.current = null;
  };

  const segments = useMemo(() => {
    const extra = customRange ? [customRange.start, customRange.end] : [];
    const points = [...new Set([0, text.length, ...resolved.flatMap(({ start, end }) => [start, end]), ...extra])].sort((a, b) => a - b);
    return points.slice(0, -1).map((start, index) => {
      const end = points[index + 1];
      const marks = resolved.filter((range) => range.start <= start && range.end >= end).map((range) => range.highlight);
      const inCustom = Boolean(customRange && customRange.start <= start && customRange.end >= end);
      return { start, value: text.slice(start, end), marks, inCustom };
    });
  }, [text, resolved, customRange]);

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
    setCustomRange(null);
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
      setCustomRange(null);
      setHandles(null);
      setSelection(null);
      setError(false);
    } catch {
      setError(true);
    }
  }

  const suppressNativeSelection = canHighlight && isTouchMode;

  return <>
    <span ref={safeArea} aria-hidden="true" style={{ position: 'fixed', visibility: 'hidden', pointerEvents: 'none', paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)', paddingBottom: 'env(safe-area-inset-bottom)' }} />
    <span
      ref={body}
      onTouchStart={handleBodyTouchStart}
      onTouchMove={handleBodyTouchMove}
      onTouchEnd={handleBodyTouchEnd}
      onTouchCancel={handleBodyTouchEnd}
      onContextMenu={(event) => { if (suppressNativeSelection) event.preventDefault(); }}
      style={suppressNativeSelection
        ? { userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }
        : { userSelect: 'text', WebkitUserSelect: 'text' }}
    >
      {segments.map(({ start, value, marks, inCustom }) => {
        const mark = marks.at(-1);
        const customBg = inCustom ? 'rgba(107, 23, 36, 0.16)' : undefined;
        if (!mark) {
          return inCustom
            ? <span key={start} style={{ backgroundColor: customBg, borderRadius: '0.18em' }}>{value}</span>
            : <span key={start}>{value}</span>;
        }
        const color = HIGHLIGHT_COLORS[mark.color];
        return <mark key={start} role="button" tabIndex={0} aria-label={marks.some((item) => item.comment) ? '코멘트가 있는 하이라이트' : '마음에 담은 문장 (눌러서 수정 또는 취소)'}
          onClick={() => {
            if (justLongPressed.current) return;
            const sel = window.getSelection();
            if (!sel || sel.isCollapsed) setOpened(marks.map((item) => item.id));
          }}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpened(marks.map((item) => item.id)); } }}
          style={{
            background: inCustom
              ? `linear-gradient(rgba(107, 23, 36, 0.16), rgba(107, 23, 36, 0.16)), linear-gradient(transparent 15%, ${color} 24% 86%, transparent 96%)`
              : `linear-gradient(transparent 15%, ${color} 24% 86%, transparent 96%)`,
            color: 'inherit',
            borderRadius: '0.18em',
            boxDecorationBreak: 'clone',
            cursor: 'pointer',
            textDecoration: marks.some((item) => item.comment) ? 'underline dotted' : undefined,
          }}>
          {value}
        </mark>;
      })}
    </span>
    {canHighlight && isTouchMode && customRange && handles && createPortal(
      <div ref={handlesRef} aria-hidden="true" style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 79 }}>
        <div
          className="touch-none"
          onTouchStart={handleStartHandleTouchStart}
          onTouchMove={handleDragMove}
          onTouchEnd={handleDragEnd}
          onTouchCancel={handleDragEnd}
          style={{
            position: 'fixed',
            left: handles.startX - 18,
            top: handles.startTop,
            width: 36,
            height: Math.max(24, handles.startBottom - handles.startTop) + 22,
            pointerEvents: 'auto',
          }}
        >
          <span
            style={{
              position: 'absolute',
              left: 17,
              top: 0,
              width: 2,
              height: Math.max(16, handles.startBottom - handles.startTop),
              backgroundColor: '#6B1724',
            }}
          />
          <span
            style={{
              position: 'absolute',
              left: 12,
              top: Math.max(16, handles.startBottom - handles.startTop) - 2,
              width: 12,
              height: 12,
              borderRadius: '9999px',
              backgroundColor: '#6B1724',
              border: '2px solid #fffaf1',
              boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
            }}
          />
        </div>
        <div
          className="touch-none"
          onTouchStart={handleEndHandleTouchStart}
          onTouchMove={handleDragMove}
          onTouchEnd={handleDragEnd}
          onTouchCancel={handleDragEnd}
          style={{
            position: 'fixed',
            left: handles.endX - 18,
            top: handles.endTop,
            width: 36,
            height: Math.max(24, handles.endBottom - handles.endTop) + 22,
            pointerEvents: 'auto',
          }}
        >
          <span
            style={{
              position: 'absolute',
              left: 17,
              top: 0,
              width: 2,
              height: Math.max(16, handles.endBottom - handles.endTop),
              backgroundColor: '#6B1724',
            }}
          />
          <span
            style={{
              position: 'absolute',
              left: 12,
              top: Math.max(16, handles.endBottom - handles.endTop) - 2,
              width: 12,
              height: 12,
              borderRadius: '9999px',
              backgroundColor: '#6B1724',
              border: '2px solid #fffaf1',
              boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
            }}
          />
        </div>
      </div>,
      document.body,
    )}
    {canHighlight && selection && createPortal(<div ref={toolbarRef} role="toolbar" aria-label="형광펜 색상"
      className={`flex h-[54px] items-center justify-center rounded-full border border-stone-200 bg-[#fffaf1] text-[#292524] shadow-md ${overlappingOwnIds.length > 0 ? 'w-[328px]' : 'w-[278px]'}`}
      data-docked={selection.docked}
      style={{ position: 'fixed', zIndex: 80, left: selection.left, top: selection.top }}>
      {Object.entries(labels).map(([id, label]) => <button key={id} type="button" aria-label={label} title={label} className="grid size-11 place-items-center rounded-full focus-visible:outline"
        onPointerDown={(event) => {
          pendingChoice.current = selection;
          if (event.pointerType === 'mouse') event.preventDefault();
        }}
        onPointerCancel={() => { pendingChoice.current = null; if (!isTouchMode && window.getSelection()?.isCollapsed) setSelection(null); }}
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
          onPointerCancel={() => { pendingChoice.current = null; if (!isTouchMode && window.getSelection()?.isCollapsed) setSelection(null); }}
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
