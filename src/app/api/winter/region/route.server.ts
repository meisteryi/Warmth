/** POST /api/winter/region — 내 날씨 지역 조회 · 저장 · 초기화. 상대방의 지역은 어떤 응답에도 담지 않는다 */
import { after } from 'next/server';
import { isSnowSeason, WINTER_ENABLED } from '@/features/winter/flags';
import { toRegion, type RegionRow } from '@/features/winter/regions';
import { reply, winterSession } from '@/features/winter/server/session';
import { refreshGrid, setMemberRegion, type WinterRoom } from '@/features/winter/server/store';
import rows from '@/features/winter/data/regions.json';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(req: Request) {
  if (!WINTER_ENABLED) return reply({ error: 'disabled' }, 404);
  try {
    const body = await req.json().catch(() => null);
    const s = await winterSession(req, body?.room);
    if (typeof s === 'number') return reply({ error: 'denied' }, s);
    if (body.action === 'get') {
      const r = (await s.db.collection('winterRooms').doc(s.room).get()).data() as WinterRoom | undefined;
      return reply({ region: r?.members?.[s.member]?.full ?? null });
    }
    if (body.action !== 'set' && body.action !== 'clear') return reply({ error: 'bad-request' }, 400);
    // 좌표나 격자를 그대로 믿지 않고, 공식 목록에 있는 행정구역 코드만 받는다
    const row = body.action === 'set' ? (rows as RegionRow[]).find((r) => r[0] === body.code) : null;
    if (body.action === 'set' && !row) return reply({ error: 'unknown-region' }, 400);
    const r = row ? toRegion(row) : null;
    await setMemberRegion(s.db, s.room, s.member, r && { code: r.code, full: r.full, grid: `${r.nx}_${r.ny}` }, s.present);
    if (r && isSnowSeason(Date.now())) after(() => refreshGrid(s.db, `${r.nx}_${r.ny}`).then(() => {}, () => {}));
    return reply({ region: r?.full ?? null });
  } catch {
    console.warn('[winter] region failed');
    return reply({ error: 'failed' }, 500);
  }
}
