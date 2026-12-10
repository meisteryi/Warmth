/**
 * 감사일기 기능 스위치 (롤백용)
 * NEXT_PUBLIC_WEEKLY_GRATITUDE_ENABLED=false 로 재배포하면 홈 카드 · 서재 감사일기 탭 · 일요일 알림이 모두 꺼진다.
 * 저장된 감사일기는 그대로 보존되고, 교환일기 · 오늘의 질문은 영향을 받지 않는다.
 */
export const WEEKLY_GRATITUDE_ENABLED = process.env.NEXT_PUBLIC_WEEKLY_GRATITUDE_ENABLED !== 'false';
