/**
 * 빈티지 책장(Memory Bookshelf) — 추억병과 같은 기록을 '월간 책'으로 감상하는 수집 방식
 *
 * 원칙
 * - 책은 (커플 ID, 기록 종류, 연월) 단위로 하나. 기록 개수 조건 없이 첫 기록이 생기면 만들어진다.
 * - 책장 모듈은 기록의 '존재'와 시청자에게 이미 공개된 안전한 라벨만 받는다.
 *   공개 전 상대방 내용은 어댑터 단계에서 제거되어 들어오므로 표지·목록·접근성 텍스트에 섞일 수 없다.
 */

export type BookKind = 'DIARY' | 'QUESTION' | 'GRATITUDE';
export const BOOK_KINDS: BookKind[] = ['DIARY', 'QUESTION', 'GRATITUDE'];

/** 'YYYY-MM' (KST) */
export type MonthKey = string;

export interface ShelfRecord {
  /** 원본 기록 ID (교환일기 diaryId · 질문 dateKey · 감사일기 weekKey:memberId 등) */
  id: string;
  kind: BookKind;
  /** 이 기록이 속한 책의 월 (원래 기록 날짜 기준 — 늦게 작성·공개돼도 바뀌지 않음) */
  monthKey: MonthKey;
  /** 'YYYY-MM-DD' 정렬·표시용 */
  dateKey: string;
  /**
   * 시청자에게 보여도 되는 라벨. 공개 전 상대 기록은 어댑터가 일반 문구('봉인된 편지')로 바꿔서 넣는다.
   */
  label: string;
  /** 시청자 기준 아직 공개되지 않은 기록인지 (존재만 표현) */
  sealed: boolean;
  /** 페이지(두께) 기여도 — 사진·긴 글이면 조금 더 두껍게 */
  pages: number;
  hasPhoto?: boolean;
}

export type BookStatus = 'IN_PROGRESS' | 'COMPLETED';

export interface BookModel {
  /** `${coupleId}:${kind}:${YYYY-MM}` — 책의 고유 식별자 */
  id: string;
  kind: BookKind;
  monthKey: MonthKey;
  year: number;
  month: number;
  status: BookStatus;
  /** 기록 수 (봉인된 기록도 '존재'로 포함) */
  recordCount: number;
  sealedCount: number;
  pages: number;
  designId: string;
  /** 생성 시 결정되어 변하지 않는 값 */
  height: number;
  /** 기록량에 따라 보간된 두께 (월드 단위) */
  thickness: number;
  /** 책 고유 seed (0..1 난수 생성용) */
  seed: number;
}

export interface BookshelfInput {
  coupleId: string;
  records: ShelfRecord[];
  nowMs: number;
}
