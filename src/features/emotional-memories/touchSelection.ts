export interface TextBounds {
  start: number;
  end: number;
}

export interface MeasuredSelectionRects {
  firstLine: DOMRect;
  lastLine: DOMRect;
  boundingRect: DOMRect;
}

const SENTENCE_BREAK = /[\n.!?。！？]/;
const SENTENCE_PUNCTUATION = /[.!?。！？]/;

/**
 * Resolves the character offset inside `root` closest to viewport coordinates (x, y).
 * Works reliably on iOS Safari even when `user-select: none` is applied.
 */
export function offsetFromPoint(root: HTMLElement, x: number, y: number): number | null {
  const doc = document as Document & {
    caretRangeFromPoint?: (px: number, py: number) => Range | null;
    caretPositionFromPoint?: (px: number, py: number) => { offsetNode: Node; offset: number } | null;
  };

  let node: Node | null = null;
  let offset = 0;

  if (typeof doc.caretRangeFromPoint === 'function') {
    const r = doc.caretRangeFromPoint(x, y);
    if (r && root.contains(r.startContainer)) {
      node = r.startContainer;
      offset = r.startOffset;
    }
  } else if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(x, y);
    if (pos && root.contains(pos.offsetNode)) {
      node = pos.offsetNode;
      offset = pos.offset;
    }
  }

  if (node) {
    try {
      const preceding = document.createRange();
      preceding.selectNodeContents(root);
      preceding.setEnd(node, offset);
      return preceding.toString().length;
    } catch {
      // Fall through to TreeWalker measurement
    }
  }

  // Fallback: scan text nodes and binary-search the exact character rect
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let bestOffset: number | null = null;
  let bestDist = Infinity;

  while (walker.nextNode()) {
    const textNode = walker.currentNode as Text;
    const len = textNode.data.length;
    if (len === 0) continue;

    const nodeRange = document.createRange();
    nodeRange.selectNodeContents(textNode);
    const rects = Array.from(nodeRange.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
    if (!rects.length) {
      pos += len;
      continue;
    }

    let nodeMinDist = Infinity;
    for (const r of rects) {
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const d = dx * dx + dy * dy * 4;
      if (d < nodeMinDist) nodeMinDist = d;
    }

    if (nodeMinDist < bestDist && nodeMinDist < 48 * 48 * 4) {
      for (let i = 0; i < len; i++) {
        const charRange = document.createRange();
        charRange.setStart(textNode, i);
        charRange.setEnd(textNode, i + 1);
        const r = charRange.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const cx = (r.left + r.right) / 2;
        const cy = (r.top + r.bottom) / 2;
        const d = (x - cx) * (x - cx) + (y - cy) * (y - cy) * 4;
        if (d < bestDist) {
          bestDist = d;
          bestOffset = pos + (x > cx ? i + 1 : i);
        }
      }
    }
    pos += len;
  }

  return bestOffset;
}

/**
 * Expands a character index to the enclosing sentence (trimmed of outer whitespace).
 */
export function sentenceBoundsAt(text: string, index: number): TextBounds | null {
  if (!text.length) return null;
  const clamped = Math.max(0, Math.min(text.length - 1, index));

  let start = clamped;
  while (start > 0 && !SENTENCE_BREAK.test(text[start - 1])) start--;
  while (start < text.length && /\s/.test(text[start])) start++;

  let end = clamped;
  while (end < text.length && !SENTENCE_BREAK.test(text[end])) end++;
  while (end < text.length && SENTENCE_PUNCTUATION.test(text[end])) end++;
  while (end > start && /\s/.test(text[end - 1])) end--;

  if (end <= start) return null;
  return { start, end };
}

/**
 * Measures client rects for character range [start, end) inside `root`.
 */
export function measureRangeRects(root: HTMLElement, start: number, end: number): MeasuredSelectionRects | null {
  if (end <= start) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let startNode: Node | null = null;
  let startOff = 0;
  let endNode: Node | null = null;
  let endOff = 0;

  while (walker.nextNode()) {
    const node = walker.currentNode;
    const len = node.textContent?.length ?? 0;
    if (!startNode && pos + len >= start) {
      startNode = node;
      startOff = Math.max(0, start - pos);
    }
    if (pos + len >= end) {
      endNode = node;
      endOff = Math.max(0, end - pos);
      break;
    }
    pos += len;
  }

  if (!startNode || !endNode) return null;
  try {
    const range = document.createRange();
    range.setStart(startNode, startOff);
    range.setEnd(endNode, endOff);
    const boundingRect = range.getBoundingClientRect();
    const lines = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
    if (!lines.length && boundingRect.width === 0 && boundingRect.height === 0) return null;
    return {
      firstLine: lines[0] ?? boundingRect,
      lastLine: lines.at(-1) ?? boundingRect,
      boundingRect,
    };
  } catch {
    return null;
  }
}
