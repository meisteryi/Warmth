/**
 * 국내 지역 검색 · 가장 가까운 지역 (기상청 공식 격자 목록 3,839개).
 * 목록은 기상청 단기예보 활용가이드 첨부(격자_위경도 2610)이며 기존 날씨 코디 앱에서 변환한 것을 그대로 쓴다.
 */
export type RegionRow = [code: string, sido: string, sigungu: string, dong: string, nx: number, ny: number, lon: number, lat: number];
export interface Region { code: string; full: string; nx: number; ny: number; lat: number; lon: number; depth: number; key: string }

/** '성남시분당구' → '성남시 분당구' */
const spaced = (s: string) => s.replace(/^(.+시)(.+구)$/, '$1 $2');
/** 행정동을 흔히 부르는 이름으로: '우제1동' → '우동', '정자1동' → '정자동' */
const plainDong = (s: string) => s.replace(/제?\d+(?:[.·]\d+)*(동|가동)$/, '$1');

export function toRegion([code, a, b, c, nx, ny, lon, lat]: RegionRow): Region {
  const parts = [a, spaced(b), c].filter(Boolean);
  const full = parts.join(' ');
  return { code, full, nx, ny, lat, lon, depth: parts.length, key: `${full.replace(/\s/g, '')}|${[a, b, plainDong(c)].join('')}` };
}

export function searchRegions(all: Region[], q: string, limit = 40): Region[] {
  const words = q.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const last = words[words.length - 1];
  const score = (r: Region) => {
    const end = r.full.split(' ').pop()!;
    return end === last || plainDong(end) === last ? 0 : end.startsWith(last) ? 1 : 2;
  };
  return all.filter((r) => words.every((w) => r.key.includes(w)))
    .map((r, i) => ({ r, i, s: score(r) }))
    .sort((x, y) => x.s - y.s || x.r.depth - y.r.depth || x.i - y.i)
    .slice(0, limit).map((x) => x.r);
}

/** 좌표에서 가장 가까운 읍면동. 30km 안에 없으면(바다 · 해외) null */
export function nearestRegion(all: Region[], lat: number, lon: number): Region | null {
  let best: Region | null = null;
  let bd = Infinity;
  const k = Math.cos((lat * Math.PI) / 180);
  for (const r of all) {
    if (r.depth < 3) continue;
    const d = (r.lat - lat) ** 2 + ((r.lon - lon) * k) ** 2;
    if (d < bd) { bd = d; best = r; }
  }
  return best && Math.sqrt(bd) * 111 < 30 ? best : null;
}

/** 아무도 지역을 정하지 않았을 때: 서울특별시 중구 소공동 */
export const DEFAULT_GRID = '60_127';
