/**
 * 감사일기 — 운영 Firestore 연결 (앱 전역 db + 기존 방 키 암호화)
 */
import { db } from '@/lib/firebase';
import { decryptText, encryptTextStrict } from '@/lib/crypto';
import { getOrFetchRoomSalt } from '@/lib/roomService';
import { createGratitudeStore, type GratitudeStore } from './store';

const stores = new Map<string, Promise<GratitudeStore>>();

export function getGratitudeStore(roomCode: string): Promise<GratitudeStore> {
  let p = stores.get(roomCode);
  if (!p) {
    p = getOrFetchRoomSalt(roomCode).then((salt) => {
      // roomSalt 조회에 일시 실패한 경우 undefined 솔트로 영구 캐시하지 않는다
      if (!salt) {
        stores.delete(roomCode);
      }
      return createGratitudeStore({
        db,
        roomCode,
        encrypt: (t) => encryptTextStrict(roomCode, t, salt),
        decrypt: (t) => decryptText(roomCode, t, salt),
      });
    });
    p.catch(() => stores.delete(roomCode));
    stores.set(roomCode, p);
  }
  return p;
}
