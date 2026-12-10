/**
 * 감사일기 초안 — 봉인 전 작성 중인 내용은 본인 기기에만 보관한다 (승인된 정책).
 * 사진까지 담다가 저장 공간이 부족하면 글만이라도 남긴다.
 */
import type { GratitudeDraft, GratitudeItem } from './types';

const PREFIX = 'warmth_gratitude_draft_v1';
const keyOf = (roomCode: string, weekKey: string, uid: string) => `${PREFIX}:${roomCode}:${weekKey}:${uid}`;

export function loadGratitudeDraft(roomCode: string, weekKey: string, uid: string): GratitudeDraft | null {
  try {
    const raw = localStorage.getItem(keyOf(roomCode, weekKey, uid));
    if (!raw) return null;
    const d = JSON.parse(raw) as GratitudeDraft;
    return Array.isArray(d?.items) ? d : null;
  } catch {
    return null;
  }
}

export function saveGratitudeDraft(roomCode: string, weekKey: string, uid: string, items: GratitudeItem[]): boolean {
  const k = keyOf(roomCode, weekKey, uid);
  const updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(k, JSON.stringify({ items, updatedAt } satisfies GratitudeDraft));
    return true;
  } catch {
    try {
      localStorage.setItem(k, JSON.stringify({ items: items.map((i) => ({ ...i, photo: null })), updatedAt } satisfies GratitudeDraft));
    } catch {}
    return false;
  }
}

export function clearGratitudeDraft(roomCode: string, weekKey: string, uid: string) {
  try {
    localStorage.removeItem(keyOf(roomCode, weekKey, uid));
  } catch {}
}
