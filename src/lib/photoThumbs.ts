import { getDownloadURL, ref } from 'firebase/storage';
import { storage } from './firebase';
import { thumbPathFor } from './photoThumbPath';

/**
 * 교환일기 사진 → 기억구슬용 썸네일 주소 (없으면 null = 원본으로 대체)
 *
 * - 새로 올린 사진은 업로드 때 `{photoId}_t.jpg` 썸네일이 같은 폴더에 함께 저장된다 (imageUtils.uploadPhotoIfPossible).
 * - 썸네일 주소는 Storage SDK(getDownloadURL)로 받으므로 원본과 같은 Storage 보안 규칙 · 로그인 상태가 그대로 적용된다.
 *   공개 URL 을 추측해 만들거나 권한을 완화하지 않는다.
 * - 이전에 올린 사진 · data URL 사진 · 외부 URL 은 썸네일이 없으므로 null → 호출 쪽에서 원본을 줄여 쓴다 (일괄 변환 없음).
 * - 같은 사진은 세션 동안 한 번만 확인한다 (메모리 캐시. 주소에 접근 토큰이 들어 있어 localStorage 에는 남기지 않음).
 */
const cache = new Map<string, Promise<string | null>>();
export { thumbPathFor };

export function resolvePhotoThumb(url: string): Promise<string | null> {
  if (!url || !/^https:\/\/firebasestorage\.googleapis\.com\//.test(url) || !storage) return Promise.resolve(null);
  let p = cache.get(url);
  if (!p) {
    p = (async () => {
      try {
        const path = thumbPathFor(ref(storage, url).fullPath);
        if (!path) return null;
        return await getDownloadURL(ref(storage, path));
      } catch {
        return null; // 썸네일 없음(이전 사진) · 권한 없음 · 오프라인 → 원본으로
      }
    })();
    cache.set(url, p);
  }
  return p;
}
