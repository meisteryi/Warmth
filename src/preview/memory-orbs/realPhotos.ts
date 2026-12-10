/**
 * [프리뷰 전용] 가상 커플(지우 · 하린)의 교환일기 사진 — 실제 사진 13장 (Unsplash License, picsum.photos 경유).
 * 출처 · 작가: photos/CREDITS.json. 프리뷰 빌드에만 번들된다 (운영 라우트는 이 파일을 import 하지 않음).
 * 같은 출처(same-origin)라 CORS 제약 없이 텍스처로 쓸 수 있다.
 */
export type PhotoKind = 'portrait' | 'couple' | 'food' | 'travel' | 'night';

export interface PreviewPhoto {
  id: string;
  label: string;
  kind: PhotoKind;
  src: string;
  /** 256px 썸네일 (운영의 `_t.jpg` 와 같은 역할). 없으면 '썸네일 없는 기존 사진' → 원본 대체 경로 */
  thumb?: string;
  /** 가로/세로 */
  aspect: number;
  author: string;
}

export const PREVIEW_PHOTOS: PreviewPhoto[] = [
  { id: 'portrait-face', label: '인물 · 얼굴', kind: 'portrait', src: new URL('./photos/portrait-face.jpg', import.meta.url).href, thumb: new URL('./photos/thumbs/portrait-face_t.jpg', import.meta.url).href, aspect: 768/1024, author: 'Roksolana Zasiadko' },
  { id: 'portrait-field', label: '인물 · 들판', kind: 'portrait', src: new URL('./photos/portrait-field.jpg', import.meta.url).href, aspect: 1024/683, author: 'Alexander Shustov' },
  { id: 'couple-bench', label: '커플 · 노을 벤치', kind: 'couple', src: new URL('./photos/couple-bench.jpg', import.meta.url).href, thumb: new URL('./photos/thumbs/couple-bench_t.jpg', import.meta.url).href, aspect: 1024/678, author: 'Charlie Foster' },
  { id: 'couple-night', label: '커플 · 밤 산책', kind: 'couple', src: new URL('./photos/couple-night.jpg', import.meta.url).href, thumb: new URL('./photos/thumbs/couple-night_t.jpg', import.meta.url).href, aspect: 1024/683, author: 'Greg Rakozy' },
  { id: 'food-latte', label: '음식 · 라떼', kind: 'food', src: new URL('./photos/food-latte.jpg', import.meta.url).href, thumb: new URL('./photos/thumbs/food-latte_t.jpg', import.meta.url).href, aspect: 1024/683, author: 'Carli Jean' },
  { id: 'food-berries', label: '음식 · 라즈베리', kind: 'food', src: new URL('./photos/food-berries.jpg', import.meta.url).href, aspect: 1024/576, author: 'Glen Carrie' },
  { id: 'food-yogurt', label: '음식 · 딸기 요거트', kind: 'food', src: new URL('./photos/food-yogurt.jpg', import.meta.url).href, thumb: new URL('./photos/thumbs/food-yogurt_t.jpg', import.meta.url).href, aspect: 1024/685, author: 'Jeffrey Deng' },
  { id: 'travel-santorini', label: '여행 · 산토리니', kind: 'travel', src: new URL('./photos/travel-santorini.jpg', import.meta.url).href, thumb: new URL('./photos/thumbs/travel-santorini_t.jpg', import.meta.url).href, aspect: 1024/634, author: 'Margaret Barley' },
  { id: 'travel-fjord', label: '여행 · 피오르', kind: 'travel', src: new URL('./photos/travel-fjord.jpg', import.meta.url).href, aspect: 1024/683, author: 'Alexey Topolyanskiy' },
  { id: 'travel-tram', label: '여행 · 트램 거리', kind: 'travel', src: new URL('./photos/travel-tram.jpg', import.meta.url).href, thumb: new URL('./photos/thumbs/travel-tram_t.jpg', import.meta.url).href, aspect: 1024/683, author: 'POR7O' },
  { id: 'night-bridge', label: '야경 · 다리', kind: 'night', src: new URL('./photos/night-bridge.jpg', import.meta.url).href, thumb: new URL('./photos/thumbs/night-bridge_t.jpg', import.meta.url).href, aspect: 1024/683, author: 'Anders Jildén' },
  { id: 'night-skyline', label: '야경 · 스카이라인', kind: 'night', src: new URL('./photos/night-skyline.jpg', import.meta.url).href, thumb: new URL('./photos/thumbs/night-skyline_t.jpg', import.meta.url).href, aspect: 1024/683, author: 'Hide Obara' },
  { id: 'night-lights', label: '야경 · 전구 거리', kind: 'night', src: new URL('./photos/night-lights.jpg', import.meta.url).href, aspect: 768/1024, author: 'Matthew Skinner' },
];

/** 프리뷰용 썸네일 찾기 (운영 resolvePhotoThumb 와 같은 약속: 없으면 null) */
const THUMB_BY_SRC = new Map(PREVIEW_PHOTOS.filter((p) => p.thumb).map((p) => [p.src, p.thumb!]));
export const previewThumbResolver = (url: string) => Promise.resolve(THUMB_BY_SRC.get(url) ?? null);

export const PREVIEW_PHOTO_BY_ID = new Map(PREVIEW_PHOTOS.map((p) => [p.id, p]));
