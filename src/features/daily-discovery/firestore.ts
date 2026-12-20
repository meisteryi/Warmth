/**
 * 오늘의 질문 — 운영 Firestore 연결 (앱 전역 db + 기존 방 키 암호화)
 * 저장 로직은 store.ts에 있고, 이 파일은 실제 앱 인스턴스를 주입만 한다.
 */
import { db } from '@/lib/firebase';
import { decryptText, encryptTextStrict } from '@/lib/crypto';
import { getOrFetchRoomSalt } from '@/lib/roomService';
import { createDailyQuestionStore, type DailyQuestionStore } from './store';

const stores = new Map<string, Promise<DailyQuestionStore>>();

export function getDailyQuestionStore(roomCode: string): Promise<DailyQuestionStore> {
  let p = stores.get(roomCode);
  if (!p) {
    p = getOrFetchRoomSalt(roomCode).then((salt) => {
      // roomSalt 조회에 일시 실패(인증 대기·네트워크 등)한 경우 undefined 솔트로 영구 캐시하지 않는다
      if (!salt) {
        stores.delete(roomCode);
      }
      return createDailyQuestionStore({
        db,
        roomCode,
        encrypt: (t) => encryptTextStrict(roomCode, t, salt),
        decrypt: (t) => decryptText(roomCode, t, salt),
      });
    });
    // 실패(네트워크 등) 시 다음 호출에서 다시 시도
    p.catch(() => stores.delete(roomCode));
    stores.set(roomCode, p);
  }
  return p;
}

/** 일기 개봉 시 호출 (roomService.unsealDiaryInFirestore에서 사용). 실패해도 일기 개봉에는 영향 없음 */
export async function revealDailyQuestionsOnDiaryOpen(
  roomCode: string,
  diary: { diaryId: string; discoveryDateKey?: string | null; createdAt?: string },
  openedAtIso: string
) {
  try {
    const store = await getDailyQuestionStore(roomCode);
    return await store.revealForDiaryOpen(diary, openedAtIso);
  } catch (e) {
    console.warn('[DailyQuestion] reveal on diary open failed:', e);
    return { linked: null, carryOver: [] as string[] };
  }
}
