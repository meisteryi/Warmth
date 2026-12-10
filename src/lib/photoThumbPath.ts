/** 교환일기 사진 썸네일 경로 규칙 (Firebase 의존 없음 — 업로드 · 조회 · 테스트가 같은 규칙을 쓴다) */
export const PHOTO_THUMB_MAX = 256;
export const PHOTO_THUMB_SUFFIX = '_t';
const PHOTO_PATH = /^rooms\/[^/]+\/photos\/([^/]+)\.jpg$/;

/** rooms/{room}/photos/{id}.jpg → rooms/{room}/photos/{id}_t.jpg. 그 외(이미 썸네일 · 다른 폴더)는 null */
export function thumbPathFor(fullPath: string): string | null {
  const m = PHOTO_PATH.exec(fullPath);
  if (!m || m[1].endsWith(PHOTO_THUMB_SUFFIX)) return null;
  return fullPath.replace(/\.jpg$/, `${PHOTO_THUMB_SUFFIX}.jpg`);
}
