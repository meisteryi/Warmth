/**
 * 오늘의 질문 (Daily Discovery) — 데일리 커플 문답 도메인 타입
 *
 * 규칙 요약
 * - 매일 오전 8시(KST)에 두 사람에게 완전히 동일한 질문 하나가 도착한다.
 * - 답변은 제출 즉시 봉인되며, 개봉 전에는 상대방의 "완료 여부"만 알 수 있다.
 * - 해당 발견 주기(cycle)에 작성된 일기를 수신자가 실제로 개봉하는 순간 두 답변이 동시에 공개된다.
 * - 일기 작성/전송만으로는 공개되지 않는다.
 */

export type DiscoveryCategory =
  | 'TASTE' // 물건·패션·음식·개인 취향 (70)
  | 'ROMANCE' // 연애·설렘·스킨십·성인 취향 (50) — 성인 전용 여부는 질문 단위(isAdult)로 관리
  | 'LIFE_VALUES' // 결혼·경제관념·생활 방식·가치관 (50)
  | 'DREAMS'; // 여행·공간·미래의 로망 (30)

export type DiscoveryLanguage = 'ko' | 'en';

/**
 * 모든 질문은 질문형이며 텍스트만으로 답할 수 있다.
 * 사진·링크는 모든 질문에서 선택적으로만 첨부한다. (사진 필수 미션 없음)
 */
export interface DiscoveryQuestion {
  /** 영구 고유 ID (재사용 금지) */
  id: string;
  /** 확정 질문 목록의 원문 번호 (1~200) */
  no: number;
  category: DiscoveryCategory;
  /** 한국어 문구 */
  prompt: string;
  /** 영어 번역 */
  promptEn: string;
  /** 성인 전용 질문: 두 사람 모두 성인이며 동의한 경우에만 출제 */
  isAdult: boolean;
}

export interface DiscoveryCategoryMeta {
  id: DiscoveryCategory;
  label: string;
  labelEn: string;
  fullLabel: string;
  fullLabelEn: string;
  emoji: string;
  /** 확정 문항 수 */
  targetCount: number;
}

export interface DiscoveryPhoto {
  /** 압축된 data URL 또는 업로드된 스토리지 URL */
  src: string;
  source: 'CAMERA' | 'GALLERY';
}

export type DiscoveryAnswerStatus = 'SEALED' | 'SKIPPED';

export interface DiscoveryAnswer {
  memberId: string;
  status: DiscoveryAnswerStatus;
  text: string;
  photos: DiscoveryPhoto[];
  link: string | null;
  sealedAt: string; // ISO
}

/** 답변 작성 시트에서 넘어오는 초안 */
export interface DiscoveryAnswerDraft {
  text: string;
  photos: DiscoveryPhoto[];
  link: string | null;
}

/**
 * 커플 단위 하루치 발견 기록 (운영 시: rooms/{roomId}/discoveries/{dateKey})
 * 질문은 도착 시점에 확정·저장되어, 이후 동의 상태나 질문 풀이 바뀌어도 두 사람에게 동일하게 유지된다.
 */
/**
 * 출제 당시 질문 문구 스냅샷.
 * 질문 은행의 문구가 나중에 수정되더라도, 서재에는 실제로 출제됐던 문구가 그대로 남는다.
 */
export interface DiscoveryQuestionSnapshot {
  id: string;
  category: DiscoveryCategory;
  prompt: string;
  promptEn: string;
  isAdult: boolean;
}

export interface DiscoveryDayRecord {
  dateKey: string; // 'YYYY-MM-DD' (KST, 질문 도착일)
  questionId: string;
  /** 출제 시점 문구 스냅샷 (이전 기록에는 없을 수 있어 선택 필드) */
  questionSnapshot?: DiscoveryQuestionSnapshot;
  deliveredAt: string; // ISO
  answers: Record<string, DiscoveryAnswer>; // memberId -> answer
  revealedAt: string | null;
  revealedByDiaryId: string | null;
  /**
   * 사용자별 '질문 봉투' 개봉 시각 (memberId -> ISO). 답변 공개(revealedAt)와는 별개의 이벤트이며,
   * 한 사람이 질문을 열어도 상대방의 질문 봉투는 열리지 않는다.
   * 운영 시에도 같은 문서에 `questionOpenedAt.{uid}` 필드로 각자 기록한다.
   */
  questionOpenedAt?: Record<string, string>;
}

/** 시청자(나) 기준 상대방 상태: 개봉 전에는 완료 여부만 노출 (건너뜀도 '완료'로만 보임) */
export type PartnerProgress = 'WAITING' | 'DONE';

export type MyProgress = 'WAITING' | 'SEALED' | 'SKIPPED';
