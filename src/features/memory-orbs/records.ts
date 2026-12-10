/**
 * 기억구슬 ↔ 교환일기 연결 (구슬 데이터는 따로 저장하지 않는다: 교환일기 1편 = 구슬 1개)
 *
 * 열람 권한 (기존 MemoryJarView 의 마스킹 정책과 동일)
 *  - 내가 쓴 편지 · 이미 개봉한 상대 편지 → 열람 가능 (색 = 감정 스탬프, 사진 = 첫 번째 사진)
 *  - 아직 개봉하지 않은 상대 편지 → sealed: 감정 · 제목 · 사진을 구슬에 쓰지 않는다
 *    (사진 URL 자체를 레코드에 넣지 않으므로 GPU 텍스처 · HTML · 접근성 트리 · 로그에 들어갈 경로가 없다)
 */
import { moodFromStamp, type OrbMood } from './palette';

export interface OrbRecord {
  /** 안정적인 원본 기록 ID (diaryId) — 무늬 seed · 중복 방지 키 */
  id: string;
  mood: OrbMood;
  sealed: boolean;
  createdAt: string;
  /** YYYY.MM.DD */
  dateLabel: string;
  title: string;
  authorName: string;
  /** 열람 가능할 때만 */
  photoUrl?: string;
  photoCount: number;
}

/** MemoryJarView 가 만드는 WaxPieceData 와 호환되는 최소 형태 */
export interface PieceLike {
  id: string;
  diaryId?: string;
  title: string;
  date: string;
  authorName: string;
  photoUrl?: string;
  sealed?: boolean;
  diary?: { stamp?: { id?: string; symbol?: string } | null; createdAt?: string; photos?: string[]; isWaxBroken?: boolean };
}

export function orbRecordFromPiece(p: PieceLike): OrbRecord {
  const sealed = !!p.sealed;
  return {
    id: p.diaryId || p.id,
    mood: sealed ? 'sealed' : moodFromStamp(p.diary?.stamp ?? null),
    sealed,
    createdAt: p.diary?.createdAt || '',
    dateLabel: p.date,
    title: sealed ? '' : p.title,
    authorName: p.authorName,
    photoUrl: sealed ? undefined : p.photoUrl,
    photoCount: sealed ? 0 : p.diary?.photos?.length ?? (p.photoUrl ? 1 : 0),
  };
}

/** 같은 diaryId 가 두 번 들어와도 구슬은 하나 (오프라인 재시도 · 캐시 병합 중복 방지). 먼저 온 것을 유지 */
export function dedupeRecords(records: OrbRecord[]): OrbRecord[] {
  const seen = new Set<string>();
  const out: OrbRecord[] = [];
  for (const r of records) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out;
}

/** 오래된 기록이 병 아래에 오도록 작성 순 정렬 (같으면 id) */
export function sortForJar(records: OrbRecord[]): OrbRecord[] {
  return [...records].sort((a, b) => {
    const ta = Date.parse(a.createdAt) || 0;
    const tb = Date.parse(b.createdAt) || 0;
    return ta - tb || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
}
