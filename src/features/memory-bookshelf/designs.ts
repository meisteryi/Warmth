import type { BookKind, MonthKey } from './types';
import { monthIndex } from './month';
import { mulberry32, hashString, shuffle } from './random';

/**
 * 책 디자인 프리셋 — 색만 바꾼 변형이 아니라 표지 재질 · 문양 · 책등 구성 · 단면 · 모서리가 각각 다르다.
 * 문양(pattern)은 render/patterns.ts 의 그리기 함수와 1:1 로 대응한다.
 */
export type CoverMaterial = 'leather' | 'cloth' | 'marbled' | 'printed';
export type Foil = 'gold' | 'silver' | 'rosegold' | 'copper';
export type SpineLayout = 'bands' | 'label' | 'vertical' | 'celestial' | 'minimal';
export type EdgeStyle = 'cream' | 'aged' | 'gilt' | 'sprinkled' | 'marbled' | 'silver';
export type CornerStyle = 'square' | 'rounded' | 'brass' | 'leather';
export type PatternId =
  | 'victorianRose'
  | 'constellation'
  | 'botanical'
  | 'classicPanel'
  | 'lace'
  | 'ditsyFloral'
  | 'crest'
  | 'moonPhases'
  | 'meadow'
  | 'nouveau'
  | 'sunburst'
  | 'marbleQuarter'
  | 'mapleLeaves'
  | 'snowflake'
  | 'filigree'
  | 'waves'
  | 'wildflowers'
  | 'hearts'
  | 'astrolabe'
  | 'minimalRule'
  | 'lattice';

export interface BookDesign {
  id: PatternId;
  name: { ko: string; en: string };
  /** 표지(앞·뒤 판) 재질 */
  cover: CoverMaterial;
  /** 책등 재질 (쿼터 바인딩은 표지와 다름) */
  spine: 'leather' | 'cloth';
  base: string;
  secondary: string;
  /** 인쇄 잉크·보조 장식 색 */
  ink: string;
  foil: Foil;
  pattern: PatternId;
  spineLayout: SpineLayout;
  bands: number;
  edge: EdgeStyle;
  ribbon: string | null;
  /** 기본 높이 (월드 단위, 선반 내부 높이 0.42) */
  height: number;
  /** 기록량에 따라 보간되는 두께 범위 */
  thickness: [number, number];
  corners: CornerStyle;
  /** 표지 폭 비율 (높이 대비) */
  aspect: number;
  /** 대리석 종이 색 (표지 또는 면지) */
  marble: [string, string, string];
  roughness: number;
}

export const BOOK_DESIGNS: BookDesign[] = [
  {
    id: 'victorianRose', name: { ko: '빅토리안 로즈', en: 'Victorian Rose' },
    cover: 'leather', spine: 'leather', base: '#6E1A27', secondary: '#4A0F19', ink: '#2A070C', foil: 'gold',
    pattern: 'victorianRose', spineLayout: 'bands', bands: 4, edge: 'gilt', ribbon: '#C9A86A',
    height: 0.37, thickness: [0.062, 0.135], corners: 'brass', aspect: 0.7, marble: ['#6E1A27', '#D9B98A', '#2B3A55'], roughness: 0.62,
  },
  {
    id: 'constellation', name: { ko: '미드나잇 스카이', en: 'Midnight Sky' },
    cover: 'cloth', spine: 'cloth', base: '#1D2846', secondary: '#121A31', ink: '#0B1022', foil: 'gold',
    pattern: 'constellation', spineLayout: 'celestial', bands: 0, edge: 'gilt', ribbon: '#8C2A3A',
    height: 0.345, thickness: [0.055, 0.12], corners: 'square', aspect: 0.68, marble: ['#1D2846', '#C9B57A', '#4F6390'], roughness: 0.85,
  },
  {
    id: 'botanical', name: { ko: '보태니컬 가든', en: 'Botanical Garden' },
    cover: 'cloth', spine: 'cloth', base: '#E9E0C9', secondary: '#4D6147', ink: '#3E5A3A', foil: 'gold',
    pattern: 'botanical', spineLayout: 'label', bands: 0, edge: 'aged', ribbon: '#5E7A55',
    height: 0.33, thickness: [0.05, 0.11], corners: 'square', aspect: 0.72, marble: ['#E9E0C9', '#7E9A72', '#B8A275'], roughness: 0.88,
  },
  {
    id: 'classicPanel', name: { ko: '앤티크 보르도', en: 'Antique Bordeaux' },
    cover: 'leather', spine: 'leather', base: '#4A1520', secondary: '#2E0B12', ink: '#1C0509', foil: 'gold',
    pattern: 'classicPanel', spineLayout: 'bands', bands: 5, edge: 'sprinkled', ribbon: null,
    height: 0.38, thickness: [0.07, 0.145], corners: 'leather', aspect: 0.69, marble: ['#4A1520', '#C7A15E', '#22303F'], roughness: 0.55,
  },
  {
    id: 'lace', name: { ko: '아이보리 레이스', en: 'Ivory Lace' },
    cover: 'cloth', spine: 'cloth', base: '#EFE6D3', secondary: '#D8C9AA', ink: '#B9A47E', foil: 'gold',
    pattern: 'lace', spineLayout: 'minimal', bands: 0, edge: 'silver', ribbon: '#B98C9A',
    height: 0.31, thickness: [0.045, 0.1], corners: 'rounded', aspect: 0.72, marble: ['#EFE6D3', '#C9B1B8', '#A9B4C2'], roughness: 0.9,
  },
  {
    id: 'ditsyFloral', name: { ko: '파리지앵 플로럴', en: 'Parisian Floral' },
    cover: 'printed', spine: 'cloth', base: '#C99A97', secondary: '#8E5A5C', ink: '#F4E7DC', foil: 'gold',
    pattern: 'ditsyFloral', spineLayout: 'label', bands: 0, edge: 'cream', ribbon: '#8E5A5C',
    height: 0.325, thickness: [0.05, 0.105], corners: 'rounded', aspect: 0.71, marble: ['#C99A97', '#F4E7DC', '#7D8C6A'], roughness: 0.86,
  },
  {
    id: 'crest', name: { ko: '로열 라이브러리', en: 'Royal Library' },
    cover: 'leather', spine: 'leather', base: '#4B2E1C', secondary: '#2F1B0F', ink: '#1A0E07', foil: 'gold',
    pattern: 'crest', spineLayout: 'bands', bands: 5, edge: 'gilt', ribbon: '#2E4A3A',
    height: 0.385, thickness: [0.075, 0.15], corners: 'square', aspect: 0.68, marble: ['#4B2E1C', '#B88A3E', '#2B3D52'], roughness: 0.58,
  },
  {
    id: 'moonPhases', name: { ko: '문릿 포에트리', en: 'Moonlit Poetry' },
    cover: 'cloth', spine: 'cloth', base: '#5A6675', secondary: '#3E4855', ink: '#2A323C', foil: 'silver',
    pattern: 'moonPhases', spineLayout: 'celestial', bands: 0, edge: 'silver', ribbon: '#C9CFD8',
    height: 0.335, thickness: [0.05, 0.11], corners: 'square', aspect: 0.7, marble: ['#5A6675', '#D7DCE3', '#3B4452'], roughness: 0.84,
  },
  {
    id: 'meadow', name: { ko: '잉글리시 가든', en: 'English Garden' },
    cover: 'cloth', spine: 'cloth', base: '#8E9E83', secondary: '#647358', ink: '#F1EAD6', foil: 'gold',
    pattern: 'meadow', spineLayout: 'vertical', bands: 0, edge: 'cream', ribbon: '#C47A7A',
    height: 0.32, thickness: [0.05, 0.11], corners: 'rounded', aspect: 0.72, marble: ['#8E9E83', '#EADFC4', '#C47A7A'], roughness: 0.87,
  },
  {
    id: 'nouveau', name: { ko: '아르누보', en: 'Art Nouveau' },
    cover: 'leather', spine: 'leather', base: '#2F4A42', secondary: '#1E322C', ink: '#12201C', foil: 'gold',
    pattern: 'nouveau', spineLayout: 'vertical', bands: 0, edge: 'gilt', ribbon: '#B8873A',
    height: 0.355, thickness: [0.055, 0.125], corners: 'rounded', aspect: 0.66, marble: ['#2F4A42', '#C9A55E', '#6E3B3B'], roughness: 0.6,
  },
  {
    id: 'sunburst', name: { ko: '골든 아워', en: 'Golden Hour' },
    cover: 'cloth', spine: 'cloth', base: '#C48A3A', secondary: '#8E5B1F', ink: '#5A360F', foil: 'gold',
    pattern: 'sunburst', spineLayout: 'label', bands: 0, edge: 'gilt', ribbon: '#7A2E2A',
    height: 0.34, thickness: [0.05, 0.115], corners: 'square', aspect: 0.71, marble: ['#C48A3A', '#F2DDB0', '#7A2E2A'], roughness: 0.8,
  },
  {
    id: 'marbleQuarter', name: { ko: '마블 아카이브', en: 'Marble Archive' },
    cover: 'marbled', spine: 'leather', base: '#5B2A2A', secondary: '#3A1717', ink: '#2A0F0F', foil: 'gold',
    pattern: 'marbleQuarter', spineLayout: 'bands', bands: 4, edge: 'marbled', ribbon: null,
    height: 0.36, thickness: [0.06, 0.13], corners: 'leather', aspect: 0.69, marble: ['#2F3E5C', '#C9A46A', '#8A2F2F'], roughness: 0.6,
  },
  {
    id: 'mapleLeaves', name: { ko: '어텀 레터스', en: 'Autumn Letters' },
    cover: 'cloth', spine: 'cloth', base: '#A85B3C', secondary: '#7A3C24', ink: '#4F2413', foil: 'copper',
    pattern: 'mapleLeaves', spineLayout: 'vertical', bands: 0, edge: 'aged', ribbon: '#D9A441',
    height: 0.33, thickness: [0.05, 0.11], corners: 'square', aspect: 0.71, marble: ['#A85B3C', '#E9CFA4', '#5B6B3A'], roughness: 0.86,
  },
  {
    id: 'snowflake', name: { ko: '윈터 스토리', en: 'Winter Story' },
    cover: 'cloth', spine: 'cloth', base: '#1F2C4D', secondary: '#EDE6D6', ink: '#EDE6D6', foil: 'silver',
    pattern: 'snowflake', spineLayout: 'label', bands: 0, edge: 'silver', ribbon: '#EDE6D6',
    height: 0.345, thickness: [0.05, 0.115], corners: 'square', aspect: 0.7, marble: ['#1F2C4D', '#EDE6D6', '#7F93B5'], roughness: 0.84,
  },
  {
    id: 'filigree', name: { ko: '라벤더 드림', en: 'Lavender Dreams' },
    cover: 'cloth', spine: 'cloth', base: '#9C8AA8', secondary: '#73637F', ink: '#55475F', foil: 'silver',
    pattern: 'filigree', spineLayout: 'minimal', bands: 0, edge: 'silver', ribbon: '#E3D7E8',
    height: 0.32, thickness: [0.045, 0.1], corners: 'rounded', aspect: 0.72, marble: ['#9C8AA8', '#EDE3F0', '#6F7FA0'], roughness: 0.86,
  },
  {
    id: 'waves', name: { ko: '오션 메모리', en: 'Ocean Memory' },
    cover: 'leather', spine: 'leather', base: '#173A57', secondary: '#0E263A', ink: '#08182A', foil: 'silver',
    pattern: 'waves', spineLayout: 'bands', bands: 3, edge: 'silver', ribbon: '#D7C9A6',
    height: 0.35, thickness: [0.055, 0.125], corners: 'square', aspect: 0.69, marble: ['#173A57', '#D6E1E8', '#5D8AA8'], roughness: 0.6,
  },
  {
    id: 'wildflowers', name: { ko: '와일드플라워 노트', en: 'Wildflower Notes' },
    cover: 'printed', spine: 'cloth', base: '#EDE3CC', secondary: '#7C8B6A', ink: '#B5655B', foil: 'gold',
    pattern: 'wildflowers', spineLayout: 'vertical', bands: 0, edge: 'cream', ribbon: '#B5655B',
    height: 0.315, thickness: [0.045, 0.1], corners: 'rounded', aspect: 0.73, marble: ['#EDE3CC', '#B5655B', '#7C8B6A'], roughness: 0.9,
  },
  {
    id: 'hearts', name: { ko: '빈티지 로맨스', en: 'Vintage Romance' },
    cover: 'leather', spine: 'leather', base: '#7D4A45', secondary: '#5A302C', ink: '#3A1C19', foil: 'rosegold',
    pattern: 'hearts', spineLayout: 'bands', bands: 3, edge: 'gilt', ribbon: '#E3B7B0',
    height: 0.335, thickness: [0.055, 0.12], corners: 'rounded', aspect: 0.7, marble: ['#7D4A45', '#F0D8CC', '#8C6A7A'], roughness: 0.6,
  },
  {
    id: 'astrolabe', name: { ko: '올드 옵저버토리', en: 'Old Observatory' },
    cover: 'leather', spine: 'leather', base: '#203B3A', secondary: '#132524', ink: '#0A1716', foil: 'gold',
    pattern: 'astrolabe', spineLayout: 'celestial', bands: 4, edge: 'gilt', ribbon: '#9E3B2F',
    height: 0.375, thickness: [0.065, 0.14], corners: 'brass', aspect: 0.69, marble: ['#203B3A', '#C9A55E', '#1D2846'], roughness: 0.58,
  },
  {
    id: 'minimalRule', name: { ko: '타임리스 클래식', en: 'Timeless Classic' },
    cover: 'leather', spine: 'leather', base: '#2A1E17', secondary: '#18110C', ink: '#0E0906', foil: 'gold',
    pattern: 'minimalRule', spineLayout: 'minimal', bands: 2, edge: 'aged', ribbon: null,
    height: 0.36, thickness: [0.06, 0.13], corners: 'square', aspect: 0.68, marble: ['#2A1E17', '#B38B4D', '#5C1E23'], roughness: 0.52,
  },
  {
    id: 'lattice', name: { ko: '제오메트릭 아틀리에', en: 'Geometric Atelier' },
    cover: 'leather', spine: 'leather', base: '#6B4A2B', secondary: '#4A311B', ink: '#2C1C0E', foil: 'gold',
    pattern: 'lattice', spineLayout: 'bands', bands: 4, edge: 'sprinkled', ribbon: '#5E1F2A',
    height: 0.35, thickness: [0.06, 0.13], corners: 'leather', aspect: 0.69, marble: ['#6B4A2B', '#E2C690', '#3E5468'], roughness: 0.58,
  },
];

export const DESIGN_BY_ID: Record<string, BookDesign> = Object.fromEntries(BOOK_DESIGNS.map((d) => [d.id, d]));

export const FOIL_COLORS: Record<Foil, { base: string; light: string; dark: string }> = {
  gold: { base: '#C9A253', light: '#F3DDA0', dark: '#8A6A2A' },
  silver: { base: '#C4C7CC', light: '#F4F5F7', dark: '#7F848C' },
  rosegold: { base: '#D19A86', light: '#F6D3C4', dark: '#8E5A4B' },
  copper: { base: '#C27A48', light: '#EDB58A', dark: '#7E4522' },
};

// ─────────────────────────────────────────────────────────────
// 디자인 배정
//   슬롯 s = (월 인덱스 − 기준월) × 3 + 종류 순번. 슬롯 20개(=프리셋 수)가 한 '순환'이다.
//   순환마다 커플별 고정 순열을 쓰고, 다음 순환의 앞 9칸에는 직전 순환의 마지막 9칸을 넣지 않는다.
//   → 같은 달 3권은 항상 서로 다르고, 같은 디자인은 최소 3개월 이상 떨어져서만 다시 나온다.
//   다른 책의 존재 여부와 무관한 순수 함수라 기록이 늘거나 기기가 바뀌어도 디자인이 변하지 않는다.
// ─────────────────────────────────────────────────────────────
const KIND_SLOT: Record<BookKind, number> = { DIARY: 0, QUESTION: 1, GRATITUDE: 2 };
const EPOCH = 2020 * 12; // 2020-01
const GUARD = 9;
const cycleCache = new Map<string, string[][]>();

function cyclesFor(coupleId: string, upto: number): string[][] {
  let list = cycleCache.get(coupleId);
  if (!list) {
    list = [];
    cycleCache.set(coupleId, list);
  }
  const ids = BOOK_DESIGNS.map((d) => d.id);
  while (list.length <= upto) {
    const c = list.length;
    const rnd = mulberry32(hashString(`${coupleId}|cycle|${c}`));
    if (c === 0) {
      list.push(shuffle(ids, rnd));
      continue;
    }
    const prev = list[c - 1];
    const banned = new Set(prev.slice(-GUARD));
    const allowed = shuffle(ids.filter((id) => !banned.has(id)), rnd);
    const head = allowed.slice(0, GUARD);
    const tail = shuffle([...allowed.slice(GUARD), ...prev.slice(-GUARD)], rnd);
    list.push([...head, ...tail]);
  }
  return list;
}

export function assignDesign(coupleId: string, kind: BookKind, monthKey: MonthKey): BookDesign {
  const n = BOOK_DESIGNS.length;
  const rel = Math.max(0, monthIndex(monthKey) - EPOCH);
  const slot = rel * 3 + KIND_SLOT[kind];
  const cycle = Math.floor(slot / n);
  const perm = cyclesFor(coupleId, cycle)[cycle];
  return DESIGN_BY_ID[perm[slot % n]];
}
