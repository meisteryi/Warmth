/**
 * 조판용 글꼴 역할 표 (논리 좌표: 쪽 폭 1000)
 * 크기·줄 간격만 정의하고, 실제 서체 이름은 렌더러(브라우저)가 붙인다 → 조판은 Node 에서도 검증 가능
 */
import type { FontRole } from './types';

export interface RoleSpec {
  size: number;
  /** 줄 높이 */
  lh: number;
  weight: 400 | 500 | 600 | 700;
  /** 서체 계열 */
  family: 'body' | 'serif' | 'sans' | 'caps';
  italic?: boolean;
}

export const ROLE_SPECS: Record<FontRole, RoleSpec> = {
  body: { size: 40, lh: 70, weight: 400, family: 'body' },
  item: { size: 40, lh: 68, weight: 400, family: 'body' },
  note: { size: 36, lh: 62, weight: 400, family: 'body' },
  meta: { size: 27, lh: 42, weight: 400, family: 'sans' },
  author: { size: 29, lh: 44, weight: 400, family: 'sans' },
  heading: { size: 54, lh: 76, weight: 700, family: 'serif' },
  question: { size: 46, lh: 70, weight: 700, family: 'serif' },
  section: { size: 31, lh: 50, weight: 700, family: 'serif' },
  caption: { size: 27, lh: 40, weight: 400, family: 'sans' },
  link: { size: 30, lh: 46, weight: 400, family: 'sans' },
  running: { size: 25, lh: 36, weight: 400, family: 'sans' },
  folio: { size: 27, lh: 32, weight: 500, family: 'caps' },
  toc: { size: 33, lh: 64, weight: 400, family: 'serif' },
  tocDate: { size: 27, lh: 64, weight: 400, family: 'sans' },
  titleBig: { size: 96, lh: 124, weight: 700, family: 'serif' },
  titleSub: { size: 36, lh: 56, weight: 400, family: 'serif' },
  sealedTitle: { size: 38, lh: 58, weight: 700, family: 'serif' },
  sealedBody: { size: 30, lh: 48, weight: 400, family: 'body' },
  end: { size: 46, lh: 66, weight: 700, family: 'serif' },
};

/** 쪽 여백 (안쪽 = 책등 쪽) */
export const PAGE_MARGIN = { top: 122, bottom: 150, inner: 112, outer: 86 };

/** 브라우저 서체 이름 */
export const FAMILY_CSS: Record<RoleSpec['family'], string> = {
  body: "'Maru Buri', 'Gowun Batang', 'Noto Serif KR', serif",
  serif: "'Gowun Batang', 'Noto Serif KR', serif",
  sans: "'Gowun Dodum', 'Apple SD Gothic Neo', sans-serif",
  caps: "'Cormorant Garamond', 'Gowun Batang', Georgia, serif",
};

export function cssFont(role: FontRole): string {
  const s = ROLE_SPECS[role];
  return `${s.italic ? 'italic ' : ''}${s.weight} ${s.size}px ${FAMILY_CSS[s.family]}`;
}
