/**
 * 오늘의 질문 서재(문답집) — 시청자 기준으로 '볼 수 있는 것만' 담은 기록을 만든다.
 *
 * 노출 규칙 (목록·상세·검색·미리보기가 모두 이 결과만 사용한다)
 * - 상대방 답변은 공개(revealedAt) 이후에만 entry.partner에 담긴다. 공개 전에는 완료 여부만 알 수 있다.
 * - 질문 문구·카테고리는 내가 질문 봉투를 열었거나 공개된 경우에만 담긴다.
 * - 내 답변은 언제나 나에게 보인다.
 * - 검색은 entry에 담긴 내용만 대상으로 하므로, 봉인된 상대 답변은 구조적으로 검색될 수 없다.
 *
 * 원본 기록(DiscoveryDayRecord)은 읽기만 하며 수정·삭제하지 않는다.
 */
import type {
  DiscoveryAnswer,
  DiscoveryCategory,
  DiscoveryDayRecord,
  DiscoveryQuestion,
  DiscoveryQuestionSnapshot,
} from './types';
import { getDiscoveryQuestion } from './questions';
import { isDiscoveryRevealed, isQuestionOpenedBy } from './rules';

/** 출제 시점 문구 스냅샷 생성 (질문 확정 시 함께 저장) */
export function snapshotQuestion(q: DiscoveryQuestion): DiscoveryQuestionSnapshot {
  return { id: q.id, category: q.category, prompt: q.prompt, promptEn: q.promptEn, isAdult: q.isAdult };
}

/** 기록에 저장된 스냅샷을 우선 사용하고, 없으면(이전 기록) 질문 은행에서 찾는다 */
export function resolveDayQuestion(day: DiscoveryDayRecord | null | undefined): DiscoveryQuestion | null {
  if (!day) return null;
  const bank = getDiscoveryQuestion(day.questionId);
  const snap = day.questionSnapshot;
  if (snap) {
    return { id: snap.id, no: bank?.no ?? 0, category: snap.category, prompt: snap.prompt, promptEn: snap.promptEn, isAdult: snap.isAdult };
  }
  return bank;
}

export type ArchivePartnerState = 'REVEALED' | 'SEALED_DONE' | 'SEALED_WAITING';

export interface QuestionArchiveEntry {
  dateKey: string;
  /** 'YYYY-MM' */
  monthKey: string;
  /** 내가 볼 수 있는 질문 (아직 봉투를 열지 않았고 공개 전이면 null) */
  question: DiscoveryQuestion | null;
  revealed: boolean;
  revealedAt: string | null;
  /** 공개를 일으킨 교환일기 (공개된 경우에만) */
  linkedDiaryId: string | null;
  mine: DiscoveryAnswer | null;
  /** 공개된 경우에만 채워진다 */
  partner: DiscoveryAnswer | null;
  partnerState: ArchivePartnerState;
  /** 공개되었고 두 사람 모두 실제로 답한(건너뛰지 않은) 질문 */
  answeredTogether: boolean;
}

export interface ArchiveViewer {
  myId: string;
  partnerId: string;
}

const copyAnswer = (a: DiscoveryAnswer | undefined | null): DiscoveryAnswer | null =>
  a ? { ...a, photos: a.photos.map((p) => ({ ...p })) } : null;

export function buildQuestionArchive(
  days: Record<string, DiscoveryDayRecord> | DiscoveryDayRecord[],
  viewer: ArchiveViewer
): QuestionArchiveEntry[] {
  const list = Array.isArray(days) ? days : Object.values(days);
  return list
    .filter((d): d is DiscoveryDayRecord => Boolean(d && d.dateKey && d.questionId))
    .map((day) => {
      const revealed = isDiscoveryRevealed(day);
      const mine = copyAnswer(day.answers[viewer.myId]);
      const partnerRaw = day.answers[viewer.partnerId];
      const questionVisible = revealed || isQuestionOpenedBy(day, viewer.myId);
      const partner = revealed ? copyAnswer(partnerRaw) : null;
      return {
        dateKey: day.dateKey,
        monthKey: day.dateKey.slice(0, 7),
        question: questionVisible ? resolveDayQuestion(day) : null,
        revealed,
        revealedAt: revealed ? day.revealedAt : null,
        linkedDiaryId: revealed ? day.revealedByDiaryId ?? null : null,
        mine,
        partner,
        partnerState: revealed ? 'REVEALED' : partnerRaw ? 'SEALED_DONE' : 'SEALED_WAITING',
        answeredTogether: revealed && mine?.status === 'SEALED' && partner?.status === 'SEALED',
      } satisfies QuestionArchiveEntry;
    })
    .sort((a, b) => (a.dateKey < b.dateKey ? 1 : a.dateKey > b.dateKey ? -1 : 0));
}

export interface ArchiveFilter {
  category?: DiscoveryCategory | null;
  monthKey?: string | null;
  query?: string;
}

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** 검색 대상 텍스트: 볼 수 있는 질문 + 공개된 답변만 */
export function getArchiveSearchText(e: QuestionArchiveEntry): string {
  const parts: string[] = [];
  if (e.question) parts.push(e.question.prompt, e.question.promptEn);
  if (e.revealed) {
    if (e.mine?.status === 'SEALED') parts.push(e.mine.text);
    if (e.partner?.status === 'SEALED') parts.push(e.partner.text);
  }
  return parts.join('\n');
}

export function filterQuestionArchive(entries: QuestionArchiveEntry[], f: ArchiveFilter): QuestionArchiveEntry[] {
  const q = f.query ? normalize(f.query) : '';
  return entries.filter((e) => {
    if (f.category && e.question?.category !== f.category) return false;
    if (f.monthKey && e.monthKey !== f.monthKey) return false;
    if (q && !normalize(getArchiveSearchText(e)).includes(q)) return false;
    return true;
  });
}

export interface ArchiveSummary {
  total: number;
  answeredTogether: number;
  revealed: number;
  sealed: number;
}

export function summarizeQuestionArchive(entries: QuestionArchiveEntry[]): ArchiveSummary {
  let answeredTogether = 0;
  let revealed = 0;
  for (const e of entries) {
    if (e.answeredTogether) answeredTogether += 1;
    if (e.revealed) revealed += 1;
  }
  return { total: entries.length, answeredTogether, revealed, sealed: entries.length - revealed };
}

/** 기록이 있는 달 (최신순) */
export function listArchiveMonths(entries: QuestionArchiveEntry[]): { monthKey: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.monthKey, (counts.get(e.monthKey) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([monthKey, count]) => ({ monthKey, count }));
}
