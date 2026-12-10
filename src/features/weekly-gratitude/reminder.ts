/**
 * 네이티브 앱(iOS/Android) 일요일 08:00(KST) 감사 노트 도착 로컬 알림 (매주 반복)
 * 웹(PWA)은 서버 웹 푸시(/api/daily-question/cron, 일요일엔 질문 알림과 합쳐서 하나)로 전달된다.
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { GRATITUDE_ARRIVAL_HOUR_KST } from './schedule';

export const GRATITUDE_REMINDER_ID = 80807;

/** KST 일요일 08:00 을 기기 현지 요일 · 시각으로 (Capacitor weekday: 1=일 ~ 7=토) */
export function kstSundayArrivalInLocal(date = new Date()): { weekday: number; hour: number; minute: number } {
  const localOffsetMin = -date.getTimezoneOffset();
  const total = GRATITUDE_ARRIVAL_HOUR_KST * 60 - 9 * 60 + localOffsetMin; // 일요일 0시 기준 분
  const dayShift = Math.floor(total / 1440);
  const minutes = ((total % 1440) + 1440) % 1440;
  return { weekday: ((0 + dayShift) % 7 + 7) % 7 + 1, hour: Math.floor(minutes / 60), minute: minutes % 60 };
}

export async function syncGratitudeReminder(enabled: boolean, language: 'ko' | 'en' = 'ko'): Promise<boolean> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return false;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: GRATITUDE_REMINDER_ID }] }).catch(() => {});
    if (!enabled) return false;
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return false;
    const { weekday, hour, minute } = kstSundayArrivalInLocal();
    await LocalNotifications.schedule({
      notifications: [
        {
          id: GRATITUDE_REMINDER_ID,
          title: language === 'en' ? 'Gratitude note' : '감사 노트',
          body: language === 'en' ? "This week's gratitude note has arrived." : '이번 주 감사 노트가 도착했어요 🍀',
          sound: 'default',
          schedule: { on: { weekday, hour, minute }, allowWhileIdle: true },
          extra: { tag: 'warmth-weekly-gratitude', url: '/' },
        },
      ],
    });
    return true;
  } catch (e) {
    console.warn('[Gratitude] reminder schedule failed:', e);
    return false;
  }
}
