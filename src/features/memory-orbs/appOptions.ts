import type { OrbCanvasOptions } from '@/features/memory-jar-3d/MemoryJarCanvas';
import { resolvePhotoThumb } from '@/lib/photoThumbs';
import { tuningOf, DEFAULT_ORB_DESIGN } from './designs';

/**
 * 운영 앱의 기억구슬 설정 · 기능 스위치 (Vercel 환경 변수, 빌드 시 반영)
 *
 *  NEXT_PUBLIC_MEMORY_ORBS_ENABLED=false  → 기억구슬 리뉴얼 끔: [구슬] 화면이 리뉴얼 전 구슬로 돌아감 (데이터 변화 없음)
 *  NEXT_PUBLIC_MEMORY_ORBS_PHOTOS=false   → 병 속 사진 투영 · 썸네일 요청 끔 (꺼낸 구슬의 사진은 유지)
 *
 * 값이 없으면 둘 다 켜짐. 디자인은 C3(사용자 확정값) 고정 — 비교 버튼 · 튜닝 패널 · HUD 는 프리뷰 라우트에만 있다.
 */
export const MEMORY_ORBS_ENABLED = process.env.NEXT_PUBLIC_MEMORY_ORBS_ENABLED !== 'false';
export const MEMORY_ORB_PHOTOS_ENABLED = process.env.NEXT_PUBLIC_MEMORY_ORBS_PHOTOS !== 'false';

export function memoryOrbAppOptions(roomCode: string): OrbCanvasOptions {
  const tuning = tuningOf(DEFAULT_ORB_DESIGN);
  if (!MEMORY_ORB_PHOTOS_ENABLED) tuning.photo = 0;
  return {
    scope: roomCode,
    legacyMarble: !MEMORY_ORBS_ENABLED,
    tuning,
    thumbResolver: MEMORY_ORB_PHOTOS_ENABLED ? resolvePhotoThumb : undefined,
  };
}
