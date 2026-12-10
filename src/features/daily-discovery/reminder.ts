/**
 * 네이티브 앱(iOS/Android) 오전 8시(KST) 질문 도착 로컬 알림
 *
 * 네이티브 앱은 원격 푸시(APNs/FCM)가 없으므로, 기기에 매일 반복 로컬 알림을 예약한다.
 * (앱이 꺼져 있어도 OS가 울려준다. 서버·유료 플랜 불필요, 앱 스토어 업데이트 불필요: 기존 플러그인 사용)
 * 웹(PWA)은 서버 웹 푸시(/api/daily-question/cron)로 전달된다.
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { DISCOVERY_ARRIVAL_HOUR_KST } from './schedule';

export const DAILY_QUESTION_REMINDER_ID = 80800;

/** KST 08:00이 기기 현지 시각으로 몇 시 몇 분인지 */
export function kstArrivalInLocalTime(date = new Date()): { hour: number; minute: number } {
  const localOffsetMin = -date.getTimezoneOffset();
  const total = (((DISCOVERY_ARRIVAL_HOUR_KST * 60 - 9 * 60 + localOffsetMin) % 1440) + 1440) % 1440;
  return { hour: Math.floor(total / 60), minute: total % 60 };
}

export async function syncDailyQuestionReminder(enabled: boolean, language: 'ko' | 'en' = 'ko'): Promise<boolean> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return false;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: DAILY_QUESTION_REMINDER_ID }] }).catch(() => {});
    if (!enabled) return false;
    const perm = await LocalNotifications.checkPermissions();
    // 권한 요청은 기존 알림 설정 흐름에 맡기고, 이미 허용된 경우에만 예약한다
    if (perm.display !== 'granted') return false;
    const { hour, minute } = kstArrivalInLocalTime();
    await LocalNotifications.schedule({
      notifications: [
        {
          id: DAILY_QUESTION_REMINDER_ID,
          title: language === 'en' ? "Today's Question" : '오늘의 질문',
          body: language === 'en' ? 'A new question has arrived. Open the envelope together.' : '새로운 질문이 도착했어요. 봉투를 열어보세요 ✉️',
          sound: 'default',
          schedule: { on: { hour, minute }, allowWhileIdle: true },
          extra: { tag: 'warmth-daily-question', url: '/' },
        },
      ],
    });
    return true;
  } catch (e) {
    console.warn('[DailyQuestion] reminder schedule failed:', e);
    return false;
  }
}
