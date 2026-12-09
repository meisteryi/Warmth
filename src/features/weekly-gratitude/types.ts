/**
 * 감사일기 (Weekly Gratitude) — 데이터 모델
 *
 * - 한 주 = 월요일 ~ 일요일 (KST). 주 키(weekKey)는 그 주 월요일 날짜 'YYYY-MM-DD'.
 * - 그 주 일요일 오전 8시(KST)에 감사 노트가 도착하고, 이후 언제든 작성·봉인할 수 있다 (마감·불이익 없음).
 * - 두 사람이 모두 봉인한 순간 서로의 감사일기가 공개된다.
 * - 교환일기·오늘의 질문과 완전히 독립적이다.
 */

export interface GratitudePhoto {
  src: string;
}

/** 감사한 순간 한 줄 (사진은 선택, 한 줄에 최대 1장) */
export interface GratitudeItem {
  id: string;
  text: string;
  photo?: GratitudePhoto | null;
}

export interface GratitudeEntry {
  memberId: string;
  items: GratitudeItem[];
  sealedAt: string;
}

/** 한 주의 감사 노트 (커플 공용) */
export interface GratitudeWeek {
  weekKey: string;
  /** 노트 도착 시각 (해당 주 일요일 08:00 KST) */
  deliveredAt: string;
  /** 사용자별 노트 펼침 시각 (도착 애니메이션은 사람마다 한 번) */
  openedAt: Record<string, string>;
  /** 봉인된 감사일기 (봉인 후 수정 불가) */
  entries: Record<string, GratitudeEntry>;
  /** 두 사람 모두 봉인한 시각 = 공개 시각 */
  revealedAt: string | null;
}

/** 작성 중(봉인 전) 초안 — 본인 기기에만 보관 */
export interface GratitudeDraft {
  items: GratitudeItem[];
  updatedAt: string;
}

export interface GratitudeMember {
  id: string;
  name: string;
}
