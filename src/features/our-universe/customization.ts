/**
 * 우주선 커스터마이징 — 유료 재화·가챠·희귀도 없음. 모든 옵션은 처음부터 자유롭게 고를 수 있다.
 * 색은 과한 네온·과한 핑크를 피한 절제된 팔레트.
 */

export interface Swatch {
  id: string;
  label: string;
  hex: string;
}

/** 동체 색 (hull 재질). 'native' = 디자인 기본 재질 */
export const HULL_COLORS: Swatch[] = [
  { id: 'native', label: '디자인 기본', hex: '' },
  { id: 'steel', label: '스테인리스', hex: '#c9c7c2' },
  { id: 'ivory', label: '아이보리', hex: '#d9cfb8' },
  { id: 'graphite', label: '그래파이트', hex: '#4a4c50' },
  { id: 'midnight', label: '미드나이트 블루', hex: '#2c3646' },
  { id: 'sage', label: '세이지', hex: '#8b978a' },
  { id: 'terracotta', label: '테라코타', hex: '#a46a52' },
];

export const FINISHES = [
  { id: 'brushed', label: '브러시드', roughness: 0.3, metalness: 1 },
  { id: 'polished', label: '폴리시드', roughness: 0.08, metalness: 1 },
  { id: 'satin', label: '새틴', roughness: 0.45, metalness: 0.85 },
  { id: 'enamel', label: '에나멜 도장', roughness: 0.28, metalness: 0 },
] as const;
export type FinishId = (typeof FINISHES)[number]['id'];

/** 날개 포인트 (accent 재질) */
export const ACCENT_COLORS: Swatch[] = [
  { id: 'native', label: '디자인 기본', hex: '' },
  { id: 'rosegold', label: '로즈골드', hex: '#d29a84' },
  { id: 'champagne', label: '샴페인 골드', hex: '#cfb27a' },
  { id: 'bronze', label: '브론즈', hex: '#a37a52' },
  { id: 'copper', label: '코퍼', hex: '#c27a55' },
  { id: 'silver', label: '실버', hex: '#c8ccd2' },
  { id: 'navy', label: '네이비', hex: '#2f3c5a' },
];

/** 엔진 불꽃 */
export const FLAME_COLORS: Swatch[] = [
  { id: 'amber', label: '앰버', hex: '#ffb066' },
  { id: 'white', label: '화이트 플라스마', hex: '#f4f1ff' },
  { id: 'blue', label: '메탄 블루', hex: '#8fb8ff' },
  { id: 'violet', label: '라벤더', hex: '#c3a6ff' },
  { id: 'rose', label: '로즈', hex: '#ff9aa6' },
];

/** 좌석 가죽 */
export const SEAT_COLORS: Swatch[] = [
  { id: 'cognac', label: '코냑 가죽', hex: '#8a5a3c' },
  { id: 'cream', label: '크림 가죽', hex: '#d8c7a6' },
  { id: 'charcoal', label: '차콜', hex: '#34343a' },
  { id: 'burgundy', label: '버건디', hex: '#6b2a33' },
  { id: 'forest', label: '포레스트', hex: '#2f4a3d' },
];

/** 커플 엠블럼 (명판 중앙 각인 도안) */
export const EMBLEMS = [
  { id: 'star', label: '두 별' },
  { id: 'orbit', label: '맞물린 궤도' },
  { id: 'heart', label: '온기 하트' },
  { id: 'moon', label: '초승달과 별' },
  { id: 'seal', label: '실링 왁스' },
] as const;
export type EmblemId = (typeof EMBLEMS)[number]['id'];

export interface Customization {
  shipName: string;
  initials: [string, string];
  hullColor: string;
  finish: FinishId;
  accentColor: string;
  flameColor: string;
  emblem: EmblemId;
  seatColor: string;
}

export const DEFAULT_CUSTOM: Customization = {
  shipName: '온기호',
  initials: ['J', 'H'],
  hullColor: 'native',
  finish: 'brushed',
  accentColor: 'native',
  flameColor: 'amber',
  emblem: 'star',
  seatColor: 'cognac',
};

export function swatch(list: Swatch[], id: string): Swatch {
  return list.find((s) => s.id === id) ?? list[0];
}

/** 입력 정리: 이름 12자, 이니셜 2자(영문·숫자·한글 1글자) */
export function sanitizeCustom(c: Partial<Customization>): Partial<Customization> {
  const out: Partial<Customization> = { ...c };
  if (typeof out.shipName === 'string') out.shipName = out.shipName.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12) || DEFAULT_CUSTOM.shipName;
  if (out.initials !== undefined) {
    // 저장 데이터가 손상돼 배열이 아니면 무시 (기본값 유지)
    if (!Array.isArray(out.initials) || out.initials.length !== 2) delete out.initials;
    else out.initials = out.initials.map((s) => (s || '').replace(/[^0-9A-Za-z가-힣]/g, '').slice(0, 2).toUpperCase() || '?') as [string, string];
  }
  return out;
}
