/** POST /api/winter/state — 우리 온기의 강설 구간. 기상청을 기다리지 않고 저장된 기록으로 바로 답한다 */
import { after } from 'next/server';
import { isSnowSeason, WINTER_ENABLED } from '@/features/winter/flags';
import { reply, winterSession } from '@/features/winter/server/session';
import { refreshGrid, roomSpans } from '@/features/winter/server/store';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(req: Request) {
  if (!WINTER_ENABLED) return reply({ error: 'disabled' }, 404);
  try {
    const s = await winterSession(req, (await req.json().catch(() => null))?.room);
    if (typeof s === 'number') return reply({ error: 'denied' }, s);
    const now = Date.now();
    const { spans, grids } = await roomSpans(s.db, s.room, now, s.present);
    // 예약 작업이 늦었을 때의 예비 수단. 새 발표가 없으면 기상청을 부르지 않는다
    if (isSnowSeason(now)) after(() => Promise.all(grids.map((g) => refreshGrid(s.db, g).catch(() => null))).then(() => {}));
    return reply({ now, spans: spans.map((x) => [x.from, x.to, x.kind === 'day' ? 1 : 0]) });
  } catch {
    console.warn('[winter] state failed');
    return reply({ error: 'failed' }, 500);
  }
}
