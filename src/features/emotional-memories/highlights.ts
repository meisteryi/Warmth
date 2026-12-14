export const HIGHLIGHT_COLORS = {
  butter: '#e9bf3180',
  rose: '#e76c9980',
  sage: '#72ab7780',
  blue: '#70aeee80',
  lavender: '#a284e680',
  peach: '#eb936080',
} as const;

export type HighlightColor = keyof typeof HIGHLIGHT_COLORS;

export interface TextAnchor {
  start: number;
  end: number;
  quote: string;
  before: string;
  after: string;
  version: string;
}

export interface DiaryHighlight {
  id: string;
  diaryId: string;
  creatorId: string;
  anchor: TextAnchor;
  color: HighlightColor;
  comment?: string;
  createdAt: string;
  updatedAt: string;
}

async function versionOf(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function createAnchor(text: string, start: number, end: number): Promise<TextAnchor | null> {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > text.length || end <= start) return null;
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const segments = segmenter.segment(text);
  if (segments.containing(start)?.index !== start) return null;
  if (end < text.length && segments.containing(end)?.index !== end) return null;
  const quote = text.slice(start, end);
  if (!quote.trim()) return null;
  return { start, end, quote, before: text.slice(Math.max(0, start - 40), start), after: text.slice(end, end + 40), version: await versionOf(text) };
}

export function resolveAnchor(text: string, anchor: TextAnchor, version: string): { start: number; end: number } | null {
  if (!anchor.quote) return null;
  if (version === anchor.version && text.slice(anchor.start, anchor.end) === anchor.quote) {
    return { start: anchor.start, end: anchor.end };
  }
  const matches = [];
  for (let start = text.indexOf(anchor.quote); start !== -1; start = text.indexOf(anchor.quote, start + 1)) {
    const end = start + anchor.quote.length;
    const before = anchor.before ? text.slice(0, start).endsWith(anchor.before) : start === 0;
    const after = anchor.after ? text.startsWith(anchor.after, end) : end === text.length;
    if (before || after) matches.push({ start, end, score: Number(before) + Number(after) });
  }
  matches.sort((a, b) => b.score - a.score);
  return matches.length && matches[0].score !== matches[1]?.score ? { start: matches[0].start, end: matches[0].end } : null;
}

export async function resolveHighlights(text: string, highlights: readonly DiaryHighlight[]) {
  const version = await versionOf(text);
  return highlights.flatMap((highlight) => {
    const range = resolveAnchor(text, highlight.anchor, version);
    return range ? [{ ...range, highlight }] : [];
  });
}

export function decodeDiaryHighlight(diaryId: string, value: unknown, owner: string, id?: string): DiaryHighlight | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as DiaryHighlight;
  const anchor = item.anchor;
  if (item.id !== id || item.diaryId !== diaryId || item.creatorId !== owner ||
      !Object.hasOwn(HIGHLIGHT_COLORS, item.color) || !anchor ||
      !['quote', 'before', 'after', 'version'].every((field) => typeof anchor[field as keyof typeof anchor] === 'string') ||
      !Number.isInteger(anchor.start) || !Number.isInteger(anchor.end) ||
      anchor.start < 0 || anchor.end <= anchor.start || anchor.quote.length !== anchor.end - anchor.start ||
      typeof item.createdAt !== 'string' || !Number.isFinite(Date.parse(item.createdAt)) ||
      typeof item.updatedAt !== 'string' || !Number.isFinite(Date.parse(item.updatedAt)) ||
      (item.comment !== undefined && typeof item.comment !== 'string')) return null;
  return item;
}
