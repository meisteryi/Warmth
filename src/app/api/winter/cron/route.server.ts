/**
 * GET /api/winter/cron — 예보 · 관측 기록 갱신 (매시 15분, cron-job.org)
 * 인증: Authorization: Bearer ${CRON_SECRET} (오늘의 질문 cron 과 같은 값)
 * 몇 번을 불러도 새 발표가 없으면 기상청을 호출하지 않는다.
 */
import { isSnowSeason, WINTER_ENABLED } from '@/features/winter/flags';
import { reply, winterDb } from '@/features/winter/server/session';
import { cleanRooms, isCleanHour, runWinterJob } from '@/features/winter/server/store';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return reply({ error: 'unauthorized' }, 401);
  try {
    const db = winterDb();
    if (!db) return reply({ error: 'admin-not-configured' }, 503);
    // 눈이 오지 않는 철이나 기능을 끈 동안에도 지역 정보 정리는 계속한다
    if (!WINTER_ENABLED || !isSnowSeason(Date.now())) return reply({ skipped: true, ...(isCleanHour(Date.now()) ? await cleanRooms(db) : {}) });
    return reply(await runWinterJob(db));
  } catch {
    console.error('[winter/cron] failed');
    return reply({ error: 'job-failed' }, 500);
  }
}
