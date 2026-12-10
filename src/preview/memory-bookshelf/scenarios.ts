/**
 * 책장 프리뷰용 가상 커플 기록 (실제 Firebase 미사용)
 * 시나리오는 선택한 순간의 달(anchor)을 '이번 달'로 고정해 생성한다 → 가상 시계를 다음 달로 옮기면 anchor 달의 책이 완성된다.
 */
import type { BookKind, MonthKey, ShelfRecord } from '@/features/memory-bookshelf';
import { addMonths, monthIndex, kstMonthStartMs } from '@/features/memory-bookshelf';
import { rngFor } from '@/features/memory-bookshelf/random';
import { getKstDateKey } from '@/features/daily-discovery/schedule';
import { formatWeekTitle, getWeekKeyForDate, getWeekSundayKey } from '@/features/weekly-gratitude/schedule';
import { WAX_COLORS } from '@/types/diary';

export type ScenarioId = 'reading' | 'live' | 'empty' | 'first' | 'current3' | 'm3' | 'm6' | 'm12' | 'gaps' | 'y3' | 'y5' | 'special';

export const SCENARIOS: { id: ScenarioId; label: string; books?: number }[] = [
  { id: 'empty', label: '0권', books: 0 },
  { id: 'first', label: '1권 (첫 기록)', books: 1 },
  { id: 'current3', label: '3권 (이번 달)', books: 3 },
  { id: 'm3', label: '9권 · 3개월', books: 9 },
  { id: 'm6', label: '18권 · 6개월', books: 18 },
  { id: 'm12', label: '36권 · 12개월', books: 36 },
  { id: 'y5', label: '180권 · 5년', books: 180 },
  { id: 'gaps', label: '6개월 · 빈 종류' },
  { id: 'y3', label: '3년 (빈 달 포함)' },
  { id: 'special', label: '특수 상태' },
  { id: 'reading', label: '📖 읽기 샘플' },
  { id: 'live', label: '현재 프리뷰 데이터' },
];

/** 프리뷰 기록: 공개 전 원문(secret)을 따로 들고 있다가 어댑터 단계에서만 노출 여부를 정한다 */
export interface PreviewShelfRecord extends Omit<ShelfRecord, 'label' | 'sealed'> {
  author: 'A' | 'B' | 'BOTH';
  /** 공개된 뒤의 라벨 (교환일기 제목 · 질문 문구 · 감사 주차) */
  secret: string;
  /** anchor 달 기준으로 상대가 아직 공개하지 않은 기록 */
  pendingReveal: boolean;
  waxColor?: string;
}

const DIARY_TITLES = [
  '비 오는 날의 우산 하나', '퇴근길에 산 붕어빵', '네가 골라준 노래', '첫눈 오던 저녁', '주말 아침 빵집 산책', '오래된 사진첩을 넘기며',
  '작은 화분에 물을 주다가', '늦은 밤 통화 끝에', '한강 노을 아래서', '서툰 요리의 날', '고마웠던 한마디', '오늘의 작은 다툼과 화해',
  '편지지를 고르다', '같이 걷던 골목', '감기 걸린 너에게', '우리만 아는 농담', '도서관 창가 자리', '바다 냄새가 나던 날',
  '새로 산 머그컵', '기차 창밖 풍경', '오래 기다린 택배', '네 생일 준비', '달이 유난히 밝던 밤', '아무 일 없던 평범한 하루',
];
const QUESTIONS = [
  '요즘 가장 자주 떠오르는 장면은?', '서로에게 고마웠던 작은 순간은?', '함께 가보고 싶은 여행지는?', '어릴 적 좋아했던 간식은?',
  '최근에 웃음이 터졌던 일은?', '내일 아침 무엇을 먹고 싶어?', '우리만의 기념일을 하나 만든다면?', '오늘 하루를 색으로 표현하면?',
  '가장 편안한 장소는 어디야?', '요즘 듣는 노래 한 곡은?', '첫 만남에서 기억나는 것은?', '서로 닮아가는 점이 있다면?',
];

function daysInMonth(k: MonthKey): number {
  const y = Number(k.slice(0, 4));
  const m = Number(k.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
const dk = (k: MonthKey, d: number) => `${k}-${String(d).padStart(2, '0')}`;

interface MonthPlan {
  offset: number; // anchor 기준 (0 = 이번 달, −1 = 지난달)
  kinds: BookKind[];
  scale?: number;
}

function plansFor(id: ScenarioId): MonthPlan[] {
  const all: BookKind[] = ['DIARY', 'QUESTION', 'GRATITUDE'];
  const range = (n: number, kinds: (o: number) => BookKind[]) => Array.from({ length: n }, (_, i) => ({ offset: -(n - 1) + i, kinds: kinds(-(n - 1) + i) }));
  switch (id) {
    case 'empty':
      return [];
    case 'first':
      return [{ offset: 0, kinds: ['DIARY'], scale: 0.1 }];
    case 'current3':
      return [{ offset: 0, kinds: all }];
    case 'm3':
      return range(3, () => all);
    case 'm6':
      return range(6, () => all);
    case 'm12':
      return range(12, () => all);
    case 'y5':
      return range(60, () => all);
    case 'gaps':
      return range(6, (o) => (o === -4 ? ['DIARY'] : o === -2 ? ['DIARY', 'GRATITUDE'] : o === -1 ? ['QUESTION'] : all));
    case 'y3':
      return range(36, (o) => {
        const r = rngFor(`y3:${o}`)();
        if (o > -3) return all;
        if (r < 0.12) return [];
        if (r < 0.3) return ['DIARY'];
        if (r < 0.45) return ['DIARY', 'QUESTION'];
        return all;
      });
    case 'special':
      return [
        { offset: -2, kinds: ['DIARY'], scale: 0.05 },
        { offset: -1, kinds: all, scale: 2.6 },
        { offset: 0, kinds: all },
      ];
    default:
      return [];
  }
}

/** anchorMonth 와 오늘 날짜(이번 달이면 그날까지만 기록)를 기준으로 생성 */
export function generateScenario(id: ScenarioId, anchor: MonthKey, anchorDay: number, coupleSeed: string): PreviewShelfRecord[] {
  if (id === 'reading') return readingScenario(anchor, anchorDay, coupleSeed);
  const out: PreviewShelfRecord[] = [];
  for (const plan of plansFor(id)) {
    const mk = addMonths(anchor, plan.offset);
    const maxDay = plan.offset === 0 ? Math.max(1, anchorDay) : daysInMonth(mk);
    for (const kind of plan.kinds) {
      const rnd = rngFor(`${coupleSeed}:${id}:${mk}:${kind}`);
      const scale = plan.scale ?? 1;
      if (kind === 'DIARY') {
        const n = Math.max(1, Math.round((5 + rnd() * 9) * scale * (plan.offset === 0 ? Math.min(1, anchorDay / 20) : 1)));
        for (let i = 0; i < n; i++) {
          const day = Math.max(1, Math.min(maxDay, Math.round(((i + 0.5) / n) * maxDay)));
          const author: 'A' | 'B' = i % 2 ? 'B' : 'A';
          const photos = rnd() < 0.3 ? 1 + Math.floor(rnd() * 3) : 0;
          const long = id === 'special' && plan.offset === -1 && i % 3 === 0;
          out.push({
            id: `${id}:${mk}:D${i}`,
            kind,
            monthKey: mk,
            dateKey: dk(mk, day),
            author,
            secret: DIARY_TITLES[Math.floor(rnd() * DIARY_TITLES.length)] + (long ? ' — 긴 편지와 사진 세 장' : ''),
            // 이번 달 마지막 두 통의 상대 편지는 아직 미개봉
            pendingReveal: plan.offset === 0 && i >= n - 2,
            pages: 2 + Math.min(3, photos) + (long ? 2 : 0),
            hasPhoto: photos > 0,
            waxColor: WAX_COLORS[Math.floor(rnd() * WAX_COLORS.length)].hex,
          });
        }
      } else if (kind === 'QUESTION') {
        const n = Math.max(1, Math.round((8 + rnd() * 18) * scale * (plan.offset === 0 ? Math.min(1, anchorDay / 25) : 1)));
        const days = Array.from({ length: maxDay }, (_, i) => i + 1).sort(() => rnd() - 0.5).slice(0, Math.min(n, maxDay)).sort((a, b) => a - b);
        days.forEach((day, i) => {
          out.push({
            id: `${id}:${mk}:Q${day}`,
            kind,
            monthKey: mk,
            dateKey: dk(mk, day),
            author: 'BOTH',
            secret: QUESTIONS[Math.floor(rnd() * QUESTIONS.length)],
            pendingReveal: plan.offset === 0 && i >= days.length - 2,
            pages: 2,
          });
        });
        if (id === 'special' && plan.offset === -1) {
          // 지난달 질문이 이번 달에 늦게 공개된 경우: 기록 날짜는 지난달 그대로
          out.push({ id: `${id}:${mk}:Qlate`, kind, monthKey: mk, dateKey: dk(mk, daysInMonth(mk)), author: 'BOTH', secret: '늦게 공개된 지난달 마지막 질문', pendingReveal: false, pages: 2 });
        }
      } else {
        // 감사일기: 일요일이 이 달에 속한 주 (월 경계 주는 일요일 기준)
        const weeks = new Set<string>();
        for (let d = 1; d <= daysInMonth(mk); d++) {
          const wk = getWeekKeyForDate(dk(mk, d));
          const sun = getWeekSundayKey(wk);
          if (sun.slice(0, 7) === mk && (plan.offset !== 0 || Number(sun.slice(8)) <= maxDay)) weeks.add(wk);
        }
        const list = [...weeks];
        list.forEach((wk, i) => {
          const items = Math.round((2 + rnd() * 4) * Math.max(0.5, scale));
          out.push({
            id: `${id}:${mk}:G${wk}`,
            kind,
            monthKey: mk,
            dateKey: getWeekSundayKey(wk),
            author: 'BOTH',
            secret: `${formatWeekTitle(wk)} 감사 노트`,
            pendingReveal: plan.offset === 0 && i === list.length - 1,
            pages: items,
          });
        });
      }
    }
  }
  return out;
}

/**
 * 읽기 샘플: 지난달 책에 짧은 일기 · 여러 쪽 긴 일기 · 사진 많은 일기 · 한영 혼합 · 미개봉 편지,
 * 답변 길이가 크게 다른 질문 · 링크 답변 · 건너뛴 답변, 감사일기 여러 주(마지막 주 봉인)를 모았다.
 * 이번 달 책에도 짧은 일기 · 링크 답변 · 아직 공개 전인 기록이 있다.
 */
function readingScenario(anchor: MonthKey, anchorDay: number, coupleSeed: string): PreviewShelfRecord[] {
  const out: PreviewShelfRecord[] = [];
  const prev = addMonths(anchor, -1);
  const last = daysInMonth(prev);
  const day = (n: number) => Math.max(1, Math.min(anchorDay, n));
  const D = (mk: MonthKey, d: number, tail: string, author: 'A' | 'B', title: string, opts: Partial<PreviewShelfRecord> = {}) =>
    out.push({ id: `reading:${mk}:${tail}`, kind: 'DIARY', monthKey: mk, dateKey: dk(mk, d), author, secret: title, pendingReveal: false, pages: 2, hasPhoto: false, waxColor: WAX_COLORS[out.length % WAX_COLORS.length].hex, ...opts });
  const Q = (mk: MonthKey, d: number, tail: string, q: string, opts: Partial<PreviewShelfRecord> = {}) =>
    out.push({ id: `reading:${mk}:${tail}`, kind: 'QUESTION', monthKey: mk, dateKey: dk(mk, d), author: 'BOTH', secret: q, pendingReveal: false, pages: 2, ...opts });
  // 지난달 (완성된 책)
  D(prev, 2, 'Dshort', 'A', '짧은 안부');
  D(prev, 5, 'Dnormal1', 'B', '퇴근길에 산 붕어빵', { hasPhoto: true });
  D(prev, 9, 'Dlong', 'A', '조금 긴 편지 — 계절이 바뀌는 날', { hasPhoto: true, pages: 6 });
  D(prev, 13, 'Dphotos', 'B', '주말 여행 사진첩', { hasPhoto: true, pages: 5 });
  D(prev, 18, 'Dmixed', 'A', 'A softer kind of day', {});
  D(prev, 22, 'Dnormal2', 'A', '도서관 창가 자리');
  D(prev, 27, 'Dsealed', 'B', '아직 열지 않은 편지', { pendingReveal: true });
  Q(prev, 3, 'Qgap', '요즘 가장 자주 떠오르는 장면은?', { pages: 4 });
  Q(prev, 8, 'Qlink', '요즘 듣는 노래 한 곡은?');
  Q(prev, 14, 'Qskip', '어릴 적 좋아했던 간식은?');
  Q(prev, 20, 'Qnormal', '함께 가보고 싶은 여행지는?');
  Q(prev, last, 'Qsealed', '서로 닮아가는 점이 있다면?', { pendingReveal: true });
  // 지난달 감사 주차 (일요일이 지난달에 속한 주)
  const weeks: string[] = [];
  for (let d = 1; d <= last; d++) {
    const wk = getWeekKeyForDate(dk(prev, d));
    const sun = getWeekSundayKey(wk);
    if (sun.slice(0, 7) === prev && !weeks.includes(wk)) weeks.push(wk);
  }
  weeks.forEach((wk, i) =>
    out.push({ id: `reading:${prev}:G${wk}`, kind: 'GRATITUDE', monthKey: prev, dateKey: getWeekSundayKey(wk), author: 'BOTH', secret: `${formatWeekTitle(wk)} 감사 노트`, pendingReveal: i === weeks.length - 1, pages: 3 + (i % 3) })
  );
  // 이번 달 (만들어지는 중)
  D(anchor, day(1), 'Dshort', 'B', '오늘의 한 줄');
  D(anchor, day(4), 'Dnormal1', 'A', '첫눈 오던 저녁', { hasPhoto: true });
  D(anchor, day(anchorDay), 'Dsealed', 'B', '아직 열지 않은 편지', { pendingReveal: true });
  Q(anchor, day(2), 'Qlink', '요즘 듣는 노래 한 곡은?');
  Q(anchor, day(anchorDay), 'Qsealed', '오늘 하루를 색으로 표현하면?', { pendingReveal: true });
  for (let d = 1; d <= anchorDay; d++) {
    const wk = getWeekKeyForDate(dk(anchor, d));
    const sun = getWeekSundayKey(wk);
    if (sun.slice(0, 7) === anchor && Number(sun.slice(8)) <= anchorDay && !out.some((r) => r.id === `reading:${anchor}:G${wk}`))
      out.push({ id: `reading:${anchor}:G${wk}`, kind: 'GRATITUDE', monthKey: anchor, dateKey: sun, author: 'BOTH', secret: `${formatWeekTitle(wk)} 감사 노트`, pendingReveal: true, pages: 3 });
  }
  void coupleSeed;
  return out;
}

/** 늦게 쓴 지난달 기록 (예: 말일에 쓴 편지를 다음 달에 보냄) — 원래 달의 책에 들어간다 */
export function makeLateRecord(nowMs: number, n: number): PreviewShelfRecord {
  const mk = addMonths(getKstDateKey(nowMs).slice(0, 7) as MonthKey, -1);
  const d = daysInMonth(mk);
  return { id: `late:${mk}:${n}`, kind: 'DIARY', monthKey: mk, dateKey: dk(mk, d), author: 'A', secret: '늦게 보낸 지난달 마지막 편지', pendingReveal: false, pages: 2, hasPhoto: true, waxColor: WAX_COLORS[n % WAX_COLORS.length].hex };
}

/** 봉인 경계: 공개 전 상대 기록은 원문 대신 일반 라벨 */
export function toShelfRecords(list: PreviewShelfRecord[], viewer: 'A' | 'B', revealAll: boolean, sealedLabel: (k: BookKind) => string): ShelfRecord[] {
  return list.map((r) => {
    const partnerOwned = r.author !== viewer;
    const sealed = r.pendingReveal && !revealAll && partnerOwned;
    // 질문 문구는 원래 둘 다 볼 수 있는 정보 (답변은 담지 않음)
    const label = sealed ? (r.kind === 'QUESTION' ? r.secret : sealedLabel(r.kind)) : r.secret;
    return { id: r.id, kind: r.kind, monthKey: r.monthKey, dateKey: r.dateKey, label, sealed, pages: sealed ? Math.min(2, r.pages) : r.pages, hasPhoto: sealed ? false : r.hasPhoto };
  });
}

export function makeExtraRecord(kind: BookKind, nowMs: number, n: number): PreviewShelfRecord {
  const dateKey = getKstDateKey(nowMs);
  const mk = dateKey.slice(0, 7);
  const rnd = rngFor(`extra:${n}`);
  return {
    id: `extra:${kind}:${dateKey}:${n}`,
    kind,
    monthKey: mk,
    dateKey: kind === 'GRATITUDE' ? getWeekSundayKey(getWeekKeyForDate(dateKey)) : dateKey,
    author: 'A',
    secret: kind === 'DIARY' ? DIARY_TITLES[Math.floor(rnd() * DIARY_TITLES.length)] : kind === 'QUESTION' ? QUESTIONS[Math.floor(rnd() * QUESTIONS.length)] : '방금 적은 감사 한 줄',
    pendingReveal: false,
    pages: kind === 'DIARY' ? 3 : 2,
    waxColor: WAX_COLORS[n % WAX_COLORS.length].hex,
  };
}

export const anchorDayOf = (nowMs: number) => Number(getKstDateKey(nowMs).slice(8));
export { monthIndex, kstMonthStartMs };
