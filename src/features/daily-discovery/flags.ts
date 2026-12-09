/**
 * 오늘의 질문 기능 스위치 (롤백용)
 * NEXT_PUBLIC_DAILY_QUESTION_ENABLED=false 로 재배포하면
 *  - 홈 카드·편지 속 문답·서재 탭·설정이 모두 숨겨지고
 *  - 네이티브 앱의 08:00 로컬 알림이 취소되며
 *  - 08:00 푸시 cron 이 아무것도 보내지 않는다.
 * 저장된 질문·답변 데이터는 그대로 보존된다.
 */
export const DAILY_QUESTION_ENABLED = process.env.NEXT_PUBLIC_DAILY_QUESTION_ENABLED !== 'false';
