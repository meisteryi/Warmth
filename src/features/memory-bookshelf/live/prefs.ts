/**
 * 책장 개인 설정 — 마지막 감상 방식 · 완성 연출을 본 책 · 책별 읽던 면
 *
 * - 즉시 반영: localStorage (기기별)
 * - 기기 변경 대비: rooms/{code}.memberInfo.{uid}.bookshelf 에 가끔(닫을 때 · 바꿀 때) 요약을 남긴다.
 *   기록 본문은 전혀 담지 않는다 (책 ID 와 쪽 번호만).
 */
import type { Firestore } from 'firebase/firestore';

export type CollectionMode = 'wax' | 'marble' | 'bookshelf';

export interface BookshelfPrefs {
  mode: CollectionMode | null;
  seen: string[];
  readPos: Record<string, number>;
  updatedAt: number;
}

const KEY = (room: string, uid: string) => `warmth_bookshelf_prefs_v1:${room}:${uid}`;
const MAX_SEEN = 400;
const MAX_POS = 120;

export const emptyPrefs = (): BookshelfPrefs => ({ mode: null, seen: [], readPos: {}, updatedAt: 0 });

function sanitize(raw: unknown): BookshelfPrefs {
  const p = emptyPrefs();
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Record<string, unknown>;
  if (r.mode === 'wax' || r.mode === 'marble' || r.mode === 'bookshelf') p.mode = r.mode;
  if (Array.isArray(r.seen)) p.seen = r.seen.filter((s): s is string => typeof s === 'string' && s.length < 80).slice(-MAX_SEEN);
  if (r.readPos && typeof r.readPos === 'object') {
    for (const [k, v] of Object.entries(r.readPos as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && k.length < 80) p.readPos[k] = Math.floor(v);
    }
  }
  if (typeof r.updatedAt === 'number') p.updatedAt = r.updatedAt;
  return p;
}

export function loadLocalPrefs(room: string, uid: string): BookshelfPrefs {
  if (typeof window === 'undefined') return emptyPrefs();
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY(room, uid)) || 'null'));
  } catch {
    return emptyPrefs();
  }
}

export function saveLocalPrefs(room: string, uid: string, p: BookshelfPrefs) {
  try {
    localStorage.setItem(KEY(room, uid), JSON.stringify(p));
  } catch {
    /* 저장 공간 부족 등: 무시 (다음 실행 시 기본값) */
  }
}

/** 기기 간 합치기: 본 책은 합집합(연출이 다시 나오지 않게), 방식 · 읽던 면은 더 최근 쪽 */
export function mergePrefs(local: BookshelfPrefs, remoteRaw: unknown): BookshelfPrefs {
  const remote = sanitize(remoteRaw);
  const newer = remote.updatedAt > local.updatedAt ? remote : local;
  const older = newer === remote ? local : remote;
  return {
    mode: newer.mode ?? older.mode,
    seen: [...new Set([...local.seen, ...remote.seen])].slice(-MAX_SEEN),
    readPos: { ...older.readPos, ...newer.readPos },
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
  };
}

export function trimPrefs(p: BookshelfPrefs): BookshelfPrefs {
  const pos = Object.entries(p.readPos);
  return { ...p, seen: p.seen.slice(-MAX_SEEN), readPos: pos.length > MAX_POS ? Object.fromEntries(pos.slice(-MAX_POS)) : p.readPos };
}

export async function saveRemotePrefs(db: Firestore, room: string, uid: string, p: BookshelfPrefs): Promise<void> {
  const { doc, updateDoc, FieldPath } = await import('firebase/firestore');
  const t = trimPrefs(p);
  await updateDoc(doc(db, 'rooms', room), new FieldPath('memberInfo', uid, 'bookshelf'), {
    mode: t.mode,
    seen: t.seen,
    readPos: t.readPos,
    updatedAt: t.updatedAt,
  });
}
