/**
 * 감사일기 규칙 (순수 함수)
 */
import type { GratitudeEntry, GratitudeItem, GratitudeWeek } from './types';
import { getGratitudeArrivalMs } from './schedule';

export const GRATITUDE_DEFAULT_SLOTS = 3;
export const GRATITUDE_MAX_ITEMS = 12;
export const GRATITUDE_TEXT_MAX = 300;
export const GRATITUDE_MAX_PHOTOS = 6;

let seq = 0;
export function newGratitudeItemId(): string {
  seq += 1;
  return `g${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function emptyGratitudeItems(n = GRATITUDE_DEFAULT_SLOTS): GratitudeItem[] {
  return Array.from({ length: n }, () => ({ id: newGratitudeItemId(), text: '', photo: null }));
}

/** 봉인할 항목만 추리기: 글이 있는 줄만 (사진만 있는 줄은 제외), 앞뒤 공백 제거 */
export function cleanGratitudeItems(items: GratitudeItem[]): GratitudeItem[] {
  return items
    .map((it) => ({ ...it, text: it.text.trim().slice(0, GRATITUDE_TEXT_MAX) }))
    .filter((it) => it.text.length > 0)
    .slice(0, GRATITUDE_MAX_ITEMS)
    .map((it) => ({ id: it.id, text: it.text, photo: it.photo?.src ? { src: it.photo.src } : null }));
}

/** 이번 주 감사한 순간 개수 (글이 있는 줄) */
export function countGratitudeMoments(items: GratitudeItem[] | null | undefined): number {
  return (items ?? []).filter((it) => it.text.trim().length > 0).length;
}

export function countGratitudePhotos(items: GratitudeItem[] | null | undefined): number {
  return (items ?? []).filter((it) => it.photo?.src).length;
}

export function validateGratitudeItems(items: GratitudeItem[]): { ok: boolean; message?: string } {
  if (countGratitudeMoments(items) === 0) return { ok: false, message: '감사한 순간을 하나 이상 적어주세요.' };
  if (countGratitudePhotos(cleanGratitudeItems(items)) > GRATITUDE_MAX_PHOTOS)
    return { ok: false, message: `사진은 최대 ${GRATITUDE_MAX_PHOTOS}장까지 담을 수 있어요.` };
  return { ok: true };
}

export function createGratitudeWeek(weekKey: string, nowMs: number): GratitudeWeek {
  return {
    weekKey,
    deliveredAt: new Date(Math.max(nowMs, getGratitudeArrivalMs(weekKey))).toISOString(),
    openedAt: {},
    entries: {},
    revealedAt: null,
  };
}

export const isGratitudeSealedBy = (week: GratitudeWeek | null | undefined, memberId: string) =>
  Boolean(week?.entries[memberId]);

export const isGratitudeRevealed = (week: GratitudeWeek | null | undefined) => Boolean(week?.revealedAt);

export function isGratitudeOpenedBy(week: GratitudeWeek | null | undefined, memberId: string): boolean {
  return Boolean(week?.openedAt[memberId]) || isGratitudeSealedBy(week, memberId);
}

export function markGratitudeOpened(week: GratitudeWeek, memberId: string, iso: string): GratitudeWeek {
  if (week.openedAt[memberId]) return week;
  return { ...week, openedAt: { ...week.openedAt, [memberId]: iso } };
}

/**
 * 봉인: 한 번 봉인하면 수정할 수 없다. 두 사람이 모두 봉인하면 그 순간 공개된다.
 * memberIds: 커플 두 사람의 ID
 */
export function sealGratitude(
  week: GratitudeWeek,
  memberId: string,
  items: GratitudeItem[],
  nowMs: number,
  memberIds: [string, string]
): { week: GratitudeWeek; error?: string; revealedNow?: boolean } {
  if (nowMs < getGratitudeArrivalMs(week.weekKey)) return { week, error: '아직 이번 주 감사 노트가 도착하지 않았어요.' };
  if (week.entries[memberId]) return { week, error: '이미 봉인한 감사일기예요.' };
  const v = validateGratitudeItems(items);
  if (!v.ok) return { week, error: v.message };
  const iso = new Date(nowMs).toISOString();
  const entry: GratitudeEntry = { memberId, items: cleanGratitudeItems(items), sealedAt: iso };
  const entries = { ...week.entries, [memberId]: entry };
  const bothSealed = memberIds.every((id) => Boolean(entries[id]));
  return {
    week: {
      ...week,
      entries,
      openedAt: week.openedAt[memberId] ? week.openedAt : { ...week.openedAt, [memberId]: iso },
      revealedAt: week.revealedAt ?? (bothSealed ? iso : null),
    },
    revealedNow: bothSealed && !week.revealedAt,
  };
}

/** 시청자에게 보여도 되는 상대 감사일기 (공개 전에는 절대 내용 없음) */
export function getVisiblePartnerEntry(week: GratitudeWeek | null | undefined, partnerId: string): GratitudeEntry | null {
  if (!week?.revealedAt) return null;
  return week.entries[partnerId] ?? null;
}

export interface GratitudeMoment {
  weekKey: string;
  memberId: string;
  item: GratitudeItem;
}

/** '지난 행복 꺼내보기' 후보: 공개된 주의 두 사람 감사한 순간 전부 */
export function listRevealedMoments(weeks: GratitudeWeek[]): GratitudeMoment[] {
  const out: GratitudeMoment[] = [];
  for (const w of weeks) {
    if (!w.revealedAt) continue;
    for (const e of Object.values(w.entries)) for (const item of e.items) out.push({ weekKey: w.weekKey, memberId: e.memberId, item });
  }
  return out;
}

/** 무작위로 하나 꺼내기 (직전에 본 것은 가능하면 피함) */
export function pickRandomMoment(
  moments: GratitudeMoment[],
  avoidItemId?: string | null,
  rand: () => number = Math.random
): GratitudeMoment | null {
  if (moments.length === 0) return null;
  const pool = moments.length > 1 && avoidItemId ? moments.filter((m) => m.item.id !== avoidItemId) : moments;
  return pool[Math.floor(rand() * pool.length)] ?? pool[0];
}
