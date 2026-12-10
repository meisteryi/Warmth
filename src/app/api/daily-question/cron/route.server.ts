/**
 * GET /api/daily-question/cron — 오늘의 질문(매일) · 감사 노트(일요일) 08:00(KST) 도착 알림 발송
 *
 * 호출자: cron-job.org(주, 매일 08:00 KST) + Vercel Cron(백업, vercel.json)
 * 인증: Authorization: Bearer ${CRON_SECRET}  (Vercel Cron은 CRON_SECRET 설정 시 자동으로 이 헤더를 붙인다)
 * 중복 호출 안전: 방마다 하루 1회만 발송 (pushJob 참고)
 *
 * 이 파일은 `.server.ts` 확장자라서 서버 배포(Vercel) 빌드에서만 라우트로 포함된다.
 * GitHub Pages 정적 내보내기(output: export)에서는 next.config 의 pageExtensions 에서 제외된다.
 */
import { NextResponse } from 'next/server';
import webpush from 'web-push';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { runDailyQuestionPushJob, type PushSender } from '@/features/daily-discovery/server/pushJob';

export const runtime = 'nodejs';
export const maxDuration = 60;

function getAdminApp(): App {
  const existing = getApps().find((a) => a.name === 'daily-question-cron');
  if (existing) return existing;
  // 에뮬레이터: FIRESTORE_EMULATOR_HOST 가 있으면 firebase-admin 이 자동으로 에뮬레이터에 연결된다
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    return initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-warmth' }, 'daily-question-cron');
  }
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not configured');
  const sa = JSON.parse(raw) as { project_id: string; client_email: string; private_key: string };
  return initializeApp(
    {
      credential: cert({
        projectId: sa.project_id,
        clientEmail: sa.client_email,
        privateKey: sa.private_key.replace(/\\n/g, '\n'),
      }),
      projectId: sa.project_id,
    },
    'daily-question-cron'
  );
}

function configureVapid(): boolean {
  const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:yjh020701@gmail.com').trim();
  if (!publicKey || !privateKey) return false;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return true;
}

const sendWebPush: PushSender = async (subscription, message) => {
  try {
    await webpush.sendNotification(
      subscription as unknown as webpush.PushSubscription,
      JSON.stringify({ ...message, icon: '/icon-192.png', badge: '/icon-192.png' }),
      { TTL: 6 * 60 * 60 }
    );
    return 'sent';
  } catch (error) {
    const status = (error as { statusCode?: number })?.statusCode;
    return status === 404 || status === 410 ? 'expired' : 'failed';
  }
};

function isAuthorized(req: Request): boolean {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret) return false;
  return req.headers.get('authorization') === `Bearer ${secret}`;
}

export async function GET(req: Request) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  // 롤백 스위치: 기능별로 끌 수 있다 (둘 다 꺼져 있으면 아무것도 보내지 않는다)
  const daily = process.env.NEXT_PUBLIC_DAILY_QUESTION_ENABLED !== 'false';
  const gratitude = process.env.NEXT_PUBLIC_WEEKLY_GRATITUDE_ENABLED !== 'false';
  if (!daily && !gratitude) {
    return NextResponse.json({ skipped: 'disabled' }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (!configureVapid()) {
    return NextResponse.json({ error: 'vapid-not-configured' }, { status: 500 });
  }
  try {
    const db = getFirestore(getAdminApp());
    const result = await runDailyQuestionPushJob({ db, nowMs: Date.now(), send: sendWebPush, daily, gratitude });
    // 개인 식별 정보 없이 집계만 반환
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[daily-question/cron] failed:', error);
    return NextResponse.json({ error: 'job-failed' }, { status: 500 });
  }
}
