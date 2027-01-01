/**
 * 기상청 단기예보 조회서비스(2.0) 호출과 눈 판정.
 * 발표시각 계산 · XML 오류 처리는 기존 날씨 코디 앱(api/weather.ts)의 방식을 따른다.
 *
 * 코드표 (공식 활용가이드 261019, 2027-01-01 실제 응답으로 확인)
 *   단기예보 PTY: 없음0 비1 비/눈2 눈3 소나기4
 *   초단기   PTY: 없음0 비1 비/눈2 눈3 소나기4 빗방울5 빗방울눈날림6 눈날림7
 *   제공 시각: 단기예보 발표 +10분, 초단기실황 매시 +10분. 실황은 최근 24시간까지만 조회된다.
 */
import { HOUR } from '../snowTimeline';

const MIN = 60000;
const KST = 9 * HOUR;
const MARGIN = 3 * MIN;

export class KmaError extends Error { constructor(public code: string) { super(code); } }
export interface KmaItem { category: string; fcstDate?: string; fcstTime?: string; fcstValue?: string; obsrValue?: string }
export type KmaOp = 'getVilageFcst' | 'getUltraSrtNcst';
export interface KmaResult { items: KmaItem[]; /** 오늘 남은 호출 수 (응답 헤더) */ left: number | null }
export type KmaFetch = (op: KmaOp, base: string, nx: number, ny: number) => Promise<KmaResult>;

const pad = (n: number) => String(n).padStart(2, '0');
/** epoch → 한국 시간 'YYYYMMDDHH' */
export const kstStamp = (ms: number) => { const d = new Date(ms + KST); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}`; };
export const stampMs = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10)) - KST;

/** 지금 받을 수 있는 가장 최근 단기예보 발표 (YYYYMMDDHH) */
export function forecastBase(now: number): string {
  const t = now - 10 * MIN - MARGIN;
  const h = Math.floor(((t + KST) % (24 * HOUR)) / HOUR);
  return kstStamp(t - ((h + 1) % 3) * HOUR);
}
/** 지금 받을 수 있는 가장 최근 실황 시각 */
export const observationBase = (now: number) => kstStamp(now - 10 * MIN - MARGIN);

/** 날짜별 판정. 한 시간이라도 눈이면 true, 하루 전체가 있고 눈이 없으면 false, 판단할 수 없으면 넣지 않는다 */
export function judgeForecast(items: KmaItem[], today: string): Record<string, boolean> {
  const hours: Record<string, Set<string>> = {};
  const snow = new Set<string>();
  for (const it of items) {
    if (it.category !== 'PTY' || !it.fcstDate || !it.fcstTime || !/^[0-4]$/.test(String(it.fcstValue))) continue;
    (hours[it.fcstDate] ??= new Set()).add(it.fcstTime);
    if (it.fcstValue === '2' || it.fcstValue === '3') snow.add(it.fcstDate);
  }
  const out: Record<string, boolean> = {};
  for (const [d, h] of Object.entries(hours)) {
    if (d < today) continue;
    if (snow.has(d)) out[d] = true;
    // 오늘 예보에는 지난 시각이 빠져 있으므로 '눈 없음'으로 확정하지 않는다
    else if (d > today && h.size >= 24) out[d] = false;
  }
  return out;
}

export type Observed = 'snow' | 'flurry' | 'none' | null;
export function judgeObservation(items: KmaItem[]): Observed {
  const v = String(items.find((i) => i.category === 'PTY')?.obsrValue ?? '');
  if (v === '2' || v === '3') return 'snow';
  if (v === '6' || v === '7') return 'flurry';
  return /^[0145]$/.test(v) ? 'none' : null;
}

const OFFICIAL = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0';
/** 테스트용 가짜 서버는 에뮬레이터 환경에서만 쓸 수 있다 */
const base = () => (process.env.FIRESTORE_EMULATOR_HOST && process.env.WARMTH_KMA_TEST_URL) || OFFICIAL;

/** 포털에서 받은 키가 인코딩된 형태여도 한 번만 인코딩되도록 맞춘다 */
function serviceKey(): string {
  const raw = (process.env.KMA_SERVICE_KEY || '').trim();
  if (!raw) throw new KmaError('NO_KEY');
  if (!/%[0-9A-Fa-f]{2}/.test(raw)) return encodeURIComponent(raw);
  try { return encodeURIComponent(decodeURIComponent(raw)); } catch { return encodeURIComponent(raw); }
}

/** 오류에는 코드만 담는다. 주소 · 키 · 원문은 로그나 응답에 남기지 않는다 */
export const fetchKma: KmaFetch = async (op, stamp, nx, ny) => {
  const key = serviceKey();
  const page = async (pageNo: number) => {
    const qs = `serviceKey=${key}&pageNo=${pageNo}&numOfRows=1000&dataType=JSON&base_date=${stamp.slice(0, 8)}&base_time=${stamp.slice(8)}00&nx=${nx}&ny=${ny}`;
    let text: string;
    let left: number | null;
    try {
      const r = await fetch(`${base()}/${op}?${qs}`, { signal: AbortSignal.timeout(9000), cache: 'no-store' });
      const h = r.headers.get('x-ratelimit-remaining');
      left = h && Number.isFinite(Number(h)) ? Number(h) : null;
      text = (await r.text()).trim();
      if (r.status === 429) throw new KmaError('LIMIT');
      if (!r.ok && !/^[<{]/.test(text)) throw new KmaError(`HTTP_${r.status}`);
    } catch (e) {
      if (e instanceof KmaError) throw e;
      throw new KmaError((e as Error)?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK');
    }
    if (text.startsWith('<')) {
      const code = text.match(/<returnReasonCode>([^<]*)<|<resultCode>([^<]*)</);
      throw new KmaError(codeName((code?.[1] || code?.[2] || '').trim()));
    }
    let j: { response?: { header?: { resultCode?: string }; body?: { totalCount?: number; items?: { item?: KmaItem[] } } } };
    try { j = JSON.parse(text); } catch { throw new KmaError('PARSE'); }
    const code = j?.response?.header?.resultCode;
    if (code !== '00') throw new KmaError(codeName(String(code ?? '')));
    const items = j.response?.body?.items?.item;
    if (!Array.isArray(items) || !items.length) throw new KmaError('NODATA');
    return { items, left, total: Number(j.response?.body?.totalCount) || items.length };
  };
  const a = await page(1);
  if (a.total <= 1000) return { items: a.items, left: a.left };
  const b = await page(2);
  return { items: [...a.items, ...b.items], left: b.left };
};
const codeName = (c: string) => (c === '03' ? 'NODATA' : c === '22' ? 'LIMIT' : /^(20|21|30|31|32|33)$/.test(c) ? 'KEY' : `RESULT_${c.replace(/\W/g, '').slice(0, 4) || 'UNKNOWN'}`);
