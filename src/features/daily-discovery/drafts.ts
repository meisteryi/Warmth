/**
 * 오늘의 질문 답변 임시저장 — 봉인 전 작성 중인 내용(글 · 사진 · 링크)을 본인 기기에만 보관한다.
 * 사진까지 저장하다가 브라우저 저장 공간이 부족하면 글과 링크만이라도 안전하게 남긴다.
 */
import type { DiscoveryAnswerDraft } from './types';

const PREFIX = 'warmth_discovery_draft_v1';
const keyOf = (roomCode: string, dateKey: string, uid: string) => `${PREFIX}:${roomCode}:${dateKey}:${uid}`;

interface StoredDiscoveryDraft extends DiscoveryAnswerDraft {
  updatedAt: string;
}

export function hasDiscoveryDraftContent(draft: DiscoveryAnswerDraft | null | undefined): boolean {
  if (!draft) return false;
  return (
    draft.text.trim().length > 0 ||
    (Array.isArray(draft.photos) && draft.photos.length > 0) ||
    Boolean(draft.link && draft.link.trim().length > 0)
  );
}

export function loadDiscoveryDraft(roomCode: string, dateKey: string, uid: string): DiscoveryAnswerDraft | null {
  if (typeof window === 'undefined' || !roomCode || !dateKey || !uid) return null;
  try {
    const raw = window.localStorage.getItem(keyOf(roomCode, dateKey, uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDiscoveryDraft>;
    const draft: DiscoveryAnswerDraft = {
      text: typeof parsed.text === 'string' ? parsed.text : '',
      photos: Array.isArray(parsed.photos) ? parsed.photos : [],
      link: typeof parsed.link === 'string' ? parsed.link : null,
    };
    return hasDiscoveryDraftContent(draft) ? draft : null;
  } catch {
    return null;
  }
}

export function saveDiscoveryDraft(
  roomCode: string,
  dateKey: string,
  uid: string,
  draft: DiscoveryAnswerDraft
): boolean {
  if (typeof window === 'undefined' || !roomCode || !dateKey || !uid) return false;
  const k = keyOf(roomCode, dateKey, uid);
  if (!hasDiscoveryDraftContent(draft)) {
    try {
      window.localStorage.removeItem(k);
    } catch {}
    return true;
  }
  const updatedAt = new Date().toISOString();
  try {
    window.localStorage.setItem(k, JSON.stringify({ ...draft, updatedAt } satisfies StoredDiscoveryDraft));
    return true;
  } catch {
    // 사진 용량으로 localStorage 한도를 초과하면 글과 링크만이라도 보존
    try {
      window.localStorage.setItem(
        k,
        JSON.stringify({ ...draft, photos: [], updatedAt } satisfies StoredDiscoveryDraft)
      );
    } catch {}
    return false;
  }
}

export function clearDiscoveryDraft(roomCode: string, dateKey: string, uid: string): void {
  if (typeof window === 'undefined' || !roomCode || !dateKey || !uid) return;
  try {
    window.localStorage.removeItem(keyOf(roomCode, dateKey, uid));
  } catch {}
}
