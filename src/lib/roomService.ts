import { emotionalAccessEnabled, registerSentDiary } from '@/features/emotional-memories/client';
import { getDiaryDiscoveryKey } from '@/features/daily-discovery/schedule';
import { DAILY_QUESTION_ENABLED } from '@/features/daily-discovery/flags';
import { 
  doc, 
  setDoc, 
  getDoc, 
  getDocs,
  updateDoc, 
  deleteDoc,
  collection, 
  onSnapshot, 
  serverTimestamp,
  runTransaction,
  query,
  orderBy,
  limit,
  Unsubscribe 
} from 'firebase/firestore';
import { db, ensureFirebaseAuth, isGoogleUser } from './firebase';
import type { User } from 'firebase/auth';
import { DiaryData, DiaryReaction, MonthlyRecapData, RoomData, sanitizeDiaryReaction, sortDiariesWithAlternatingAuthors } from '@/types/diary';
import { 
  encryptDiaryData, 
  decryptDiaryData, 
  encryptText,
  decryptText,
  generateRoomSalt 
} from './crypto';
import { analyzeWarmthTemperature } from './gemini';

// 방 고유 솔트 메모리 캐시 (불필요한 Firestore 반복 조회 방지)
const roomSaltCache = new Map<string, string>();

export function setCachedRoomSalt(roomCode: string, salt: string) {
  if (salt) roomSaltCache.set(roomCode, salt);
}

// 방별 최근 일기 메모리 캐시 (오프라인 회복력 및 Stale-While-Revalidate 지원)
const roomDiariesCache = new Map<string, DiaryData[]>();

export function setCachedRoomDiaries(roomCode: string, diaries: DiaryData[]) {
  if (roomCode && Array.isArray(diaries)) {
    roomDiariesCache.set(roomCode, diaries);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(`warmth_room_diaries_cache_${roomCode}`, JSON.stringify(diaries));
      } catch {}
    }
  }
}

export function invalidateRoomDiariesCache(roomCode: string) {
  if (!roomCode) return;
  roomDiariesCache.delete(roomCode);
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.removeItem(`warmth_room_diaries_cache_${roomCode}`);
    } catch {}
  }
}

export function getCachedRoomDiaries(roomCode: string): DiaryData[] | undefined {
  if (roomDiariesCache.has(roomCode)) {
    return roomDiariesCache.get(roomCode);
  }
  if (typeof window !== 'undefined') {
    try {
      const saved = sessionStorage.getItem(`warmth_room_diaries_cache_${roomCode}`);
      if (saved) {
        const parsed = JSON.parse(saved) as DiaryData[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          roomDiariesCache.set(roomCode, parsed);
          return parsed;
        }
      }
    } catch {}
  }
  return undefined;
}

export async function getOrFetchRoomSalt(roomCode: string): Promise<string | undefined> {
  if (roomSaltCache.has(roomCode)) {
    return roomSaltCache.get(roomCode);
  }
  try {
    // Phase 2 보안 규칙(request.auth != null) 하에서 초기 마운트 시 PERMISSION_DENIED 방지
    await ensureFirebaseAuth();
    const roomRef = doc(db, 'rooms', roomCode);
    // 소켓 정체 시 무한 대기를 막는 3.5초 안전 타임아웃
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('getDoc roomSalt timeout')), 3500)
    );
    const snap = await Promise.race([getDoc(roomRef), timeoutPromise]);
    if (snap.exists()) {
      const data = snap.data() as RoomData;
      if (data.roomSalt) {
        roomSaltCache.set(roomCode, data.roomSalt);
        return data.roomSalt;
      }
    }
  } catch (e) {
    console.warn('Failed to fetch roomSalt:', e);
  }
  return undefined;
}

// ===============================================================
// 클라이언트 브루트포스 스캐닝 방지용 레이트 리미터 (MEDIUM 3.2)
// 5회 연속 실패 시 30초간 코드 입력 잠금
// ===============================================================
const RATE_LIMIT_KEY_ATTEMPTS = 'warmth_join_failed_count';
const RATE_LIMIT_KEY_LOCKOUT = 'warmth_join_lockout_until';
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 30 * 1000; // 30초 쿨다운

export function checkJoinRateLimit(): { isBlocked: boolean; remainingSec: number } {
  if (typeof window === 'undefined') return { isBlocked: false, remainingSec: 0 };
  const lockoutUntilStr = sessionStorage.getItem(RATE_LIMIT_KEY_LOCKOUT);
  if (lockoutUntilStr) {
    const lockoutUntil = parseInt(lockoutUntilStr, 10);
    const now = Date.now();
    if (now < lockoutUntil) {
      const remainingSec = Math.ceil((lockoutUntil - now) / 1000);
      return { isBlocked: true, remainingSec };
    } else {
      sessionStorage.removeItem(RATE_LIMIT_KEY_LOCKOUT);
      sessionStorage.setItem(RATE_LIMIT_KEY_ATTEMPTS, '0');
    }
  }
  return { isBlocked: false, remainingSec: 0 };
}

export function recordFailedJoinAttempt(): { isNowBlocked: boolean; remainingSec: number } {
  if (typeof window === 'undefined') return { isNowBlocked: false, remainingSec: 0 };
  const count = parseInt(sessionStorage.getItem(RATE_LIMIT_KEY_ATTEMPTS) || '0', 10) + 1;
  sessionStorage.setItem(RATE_LIMIT_KEY_ATTEMPTS, count.toString());

  if (count >= MAX_FAILED_ATTEMPTS) {
    const lockoutUntil = Date.now() + LOCKOUT_DURATION_MS;
    sessionStorage.setItem(RATE_LIMIT_KEY_LOCKOUT, lockoutUntil.toString());
    return { isNowBlocked: true, remainingSec: Math.ceil(LOCKOUT_DURATION_MS / 1000) };
  }
  return { isNowBlocked: false, remainingSec: 0 };
}

export function resetJoinRateLimit(): void {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(RATE_LIMIT_KEY_ATTEMPTS);
  sessionStorage.removeItem(RATE_LIMIT_KEY_LOCKOUT);
}

// 사용자 고유 클라이언트 ID 명시적 동기화 (방에 등록된 본인 실제 UID 바인딩)
export function setExplicitUserId(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    sessionStorage.setItem('warmth_active_uid', uid);
    sessionStorage.setItem('warmth_user_uid', uid);
    localStorage.setItem('warmth_user_uid', uid);
  } catch {}
}

// 사용자 고유 클라이언트 ID 신규 발급 (동일 브라우저 탭 격리 및 신규 세션 생성용)
export function createNewTabUserId(role: string = 'default'): string {
  if (typeof window === 'undefined') return 'user_ssr';
  const newUid = `user_${role}_` + Math.random().toString(36).substring(2, 9) + '_' + Date.now().toString(36);
  try {
    sessionStorage.setItem('warmth_active_uid', newUid);
    sessionStorage.setItem('warmth_user_uid', newUid);
    sessionStorage.setItem(`warmth_user_uid_${role}`, newUid);
    localStorage.setItem('warmth_user_uid', newUid);
    localStorage.setItem(`warmth_user_uid_${role}`, newUid);
  } catch {}
  return newUid;
}

// 사용자 고유 클라이언트 ID 생성/가져오기 (통합 키 warmth_user_uid 우선)
export function getOrCreateUserId(userRoleKey?: string): string {
  if (typeof window === 'undefined') return 'user_ssr';
  let uid: string | null = null;
  try {
    uid = sessionStorage.getItem('warmth_active_uid') || sessionStorage.getItem('warmth_user_uid');
  } catch {}

  if (!uid) {
    try {
      uid = localStorage.getItem('warmth_user_uid');
    } catch {}

    // 레거시 롤 기반 키 마이그레이션 fallback
    if (!uid) {
      try {
        uid = localStorage.getItem('warmth_user_uid_CREATOR') || 
              localStorage.getItem('warmth_user_uid_PARTNER') || 
              localStorage.getItem('warmth_user_uid_default');
      } catch {}
    }

    if (!uid) {
      const role = userRoleKey || 'user';
      uid = `user_${role}_` + Math.random().toString(36).substring(2, 9) + '_' + Date.now().toString(36);
    }
    try {
      localStorage.setItem('warmth_user_uid', uid);
      sessionStorage.setItem('warmth_user_uid', uid);
      sessionStorage.setItem('warmth_active_uid', uid);
    } catch {}
  }
  return uid;
}

// 0. 특정 일기 실시간 구독 (onSnapshot + E2EE 복호화)
export function subscribeDiary(
  roomCode: string,
  diaryId: string,
  onUpdate: (diary: DiaryData) => void
): Unsubscribe {
  const diaryRef = doc(db, 'rooms', roomCode, 'diaries', diaryId);
  return onSnapshot(diaryRef, async (snapshot) => {
    if (snapshot.exists()) {
      const raw = snapshot.data() as DiaryData;
      const roomSalt = await getOrFetchRoomSalt(roomCode);
      const decrypted = await decryptDiaryData(roomCode, raw, roomSalt);
      const sanitized = sanitizeDiaryReaction({
        ...decrypted,
        diaryId: decrypted.diaryId || raw.diaryId || snapshot.id,
      });

      onUpdate(sanitized);
    }
  });
}

/**
 * 방이 24시간 동안 매칭되지 않고 방치된 미연결 방인지 엄격하게 검증하는 안전 함수
 * 
 * [절대 안전 규칙]
 * 1. status가 'MATCHED'인 연결된 방은 절대 만료되지 않음 (영구 보존)
 * 2. members가 2명 이상인 방은 절대 만료되지 않음
 * 3. latestDiaryId나 일기가 존재하는 방은 절대 만료되지 않음
 * 4. 테스트 전용 방(#777777)은 절대 만료되지 않음
 * 5. 오직 status === 'WAITING_PARTNER'이고, 멤버가 1명 이하이며, 일기가 없고, 생성 후 24시간이 경과한 방만 만료 판정
 */
export function isRoomUnmatchedExpired(room: Partial<RoomData> | null | undefined): boolean {
  if (!room) return false;
  if (room.roomCode === '777777' || room.roomId === '777777') return false;
  // 연결된 방(MATCHED)은 절대 만료 대상이 아님
  if (room.status !== 'WAITING_PARTNER') return false;
  if (room.members && room.members.length >= 2) return false;
  if (room.latestDiaryId) return false;
  if (room.matchedAt) return false;

  if (!room.createdAt) return false;
  const createdMs = new Date(room.createdAt).getTime();
  if (isNaN(createdMs)) return false;

  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
  return Date.now() - createdMs > TWENTY_FOUR_HOURS_MS;
}

// 1. 방 생성 (6자리 난수 코드 발급, 128비트 암호학적 솔트 발급 및 충돌 방지 루프)
export async function createRoomInFirestore(creatorNickname: string): Promise<string> {
  // Phase 2 보안 규칙(request.auth != null) 호환을 위해 익명 인증 선행 보장
  const authUser = await ensureFirebaseAuth();
  // 방 생성 시 이 탭의 고유 UID를 신규 발급하여 동일 브라우저의 다른 창과 충돌 방지
  const myUid = createNewTabUserId('CREATOR');
  
  // 6자리 난수 코드 생성 (충돌 방지 최대 10회 검증 루프 - MEDIUM 3.2 해결)
  let roomCode = '';
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = Math.floor(100000 + Math.random() * 900000).toString();
    const snap = await getDoc(doc(db, 'rooms', candidate));
    if (!snap.exists()) {
      roomCode = candidate;
      break;
    } else {
      const existing = snap.data() as RoomData;
      // 연결된 방은 절대 건드리지 않고, 24시간 동안 파트너 없이 방치된 미연결 방만 재활용 허용
      if (isRoomUnmatchedExpired(existing)) {
        roomCode = candidate;
        break;
      }
    }
  }

  if (!roomCode) {
    roomCode = (Math.floor(100000 + Math.random() * 800000) + (Date.now() % 100000)).toString().substring(0, 6);
  }

  // 방 고유 128-bit E2EE 솔트 생성 (레인보우 테이블 무력화)
  const roomSalt = generateRoomSalt();
  setCachedRoomSalt(roomCode, roomSalt);

  const newRoomData: RoomData = {
    roomId: roomCode,
    roomCode: roomCode,
    status: 'WAITING_PARTNER',
    currentTurn: '', // 파트너 입장 시 파트너(방장이 아닌 사람)에게 첫 턴 부여
    members: [myUid],
    ...(authUser?.uid ? { authMap: { [authUser.uid]: myUid } } : {}),
    memberInfo: {
      [myUid]: {
        nickname: creatorNickname || '나',
        role: 'CREATOR',
      },
    },
    roomSalt,
  };

  // Firestore rooms/{roomCode} 위치에 저장
  await setDoc(doc(db, 'rooms', roomCode), {
    ...newRoomData,
    createdAt: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });

  return roomCode;
}

// 2. 방 참여 (6자리 초대코드 입력하여 1:1 매칭, iOS PWA 세션 복구 및 레이트 리밋)
export async function joinRoomInFirestore(
  roomCode: string, 
  partnerNickname: string
): Promise<{ success: boolean; message: string; room?: RoomData }> {
  // 0) 브루트포스 스캐닝 방지 검사 (연속 5회 실패 시 30초 차단)
  const rateLimit = checkJoinRateLimit();
  if (rateLimit.isBlocked) {
    return {
      success: false,
      message: `연속된 코드 입력 실패로 보안 잠금 상태입니다. ${rateLimit.remainingSec}초 후에 다시 시도해주세요.`,
    };
  }

  // Phase 2 보안 규칙(request.auth != null) 호환을 위해 익명 인증 선행 보장
  const authUser = await ensureFirebaseAuth();

  let myUid = getOrCreateUserId();
  const roomRef = doc(db, 'rooms', roomCode);
  const snap = await getDoc(roomRef);

  if (!snap.exists()) {
    const failStatus = recordFailedJoinAttempt();
    if (failStatus.isNowBlocked) {
      return {
        success: false,
        message: `존재하지 않는 코드입니다. 5회 연속 실패하여 보안을 위해 ${failStatus.remainingSec}초간 입장이 제한됩니다.`,
      };
    }
    return { success: false, message: '존재하지 않는 초대코드입니다. 코드를 다시 확인해주세요.' };
  }

  const room = snap.data() as RoomData;
  if (room.roomSalt) {
    setCachedRoomSalt(roomCode, room.roomSalt);
  }

  // 🍎 절대 연결된 방(MATCHED)은 건드리지 않고, 24시간 지난 미연결(WAITING_PARTNER) 방만 만료 처리
  if (isRoomUnmatchedExpired(room)) {
    deleteDoc(roomRef).catch(() => {});
    return {
      success: false,
      message: '초대코드의 유효기간(24시간)이 만료되었습니다. 방장에게 새 코드를 발급해달라고 요청해주세요.',
    };
  }

  const normalizedNick = (partnerNickname || '').trim().toLowerCase();

  // 1) 이미 현재 UID가 members에 속해 있는 경우:
  // 등록된 닉네임과 지금 입력한 닉네임이 일치할 때만 정상 재입장으로 인정.
  // 만약 닉네임이 다르면(동일 브라우저 2개 창 테스트 등으로 방장 UID를 공유받은 경우),
  // 이 참여자 창을 위한 고유 UID를 신규 발급하여 정상적인 신규 매칭 진행!
  if (room.members.includes(myUid)) {
    const existingMemberInfo = room.memberInfo ? room.memberInfo[myUid] : null;
    const existingNick = (existingMemberInfo?.nickname || '').trim().toLowerCase();

    if (existingNick === normalizedNick) {
      resetJoinRateLimit();
      return { success: true, message: '기존 방에 재입장했습니다.', room };
    } else {
      myUid = createNewTabUserId('PARTNER');
    }
  }

  // 2) iOS Safari ↔ PWA(홈 화면 추가) 세션 분리(LocalStorage 파티셔닝) 대응:
  // 입력한 닉네임이 기존 방 참여자 중 일치하는 슬롯이 있으면, 해당 슬롯의 UID를 현재 myUid로 자동 갱신 및 복구
  const matchedOldUid = Object.keys(room.memberInfo || {}).find(
    (uid) => (room.memberInfo[uid]?.nickname || '').trim().toLowerCase() === normalizedNick
  );

  if (matchedOldUid) {
    const oldMemberData = room.memberInfo[matchedOldUid];
    const updatedMembers = room.members.map((id) => (id === matchedOldUid ? myUid : id));
    const updatedMemberInfo = { ...room.memberInfo };
    delete updatedMemberInfo[matchedOldUid];
    updatedMemberInfo[myUid] = oldMemberData;

    const updatedTurn = room.currentTurn === matchedOldUid ? myUid : room.currentTurn;

    await updateDoc(roomRef, {
      members: updatedMembers,
      memberInfo: updatedMemberInfo,
      ...(authUser?.uid ? { [`authMap.${authUser.uid}`]: myUid } : {}),
      currentTurn: updatedTurn,
      status: 'MATCHED',
      lastDisconnection: null,
      updatedAt: serverTimestamp(),
    });

    const recoveredRoom: RoomData = {
      ...room,
      members: updatedMembers,
      memberInfo: updatedMemberInfo,
      currentTurn: updatedTurn,
    };

    resetJoinRateLimit();
    return {
      success: true,
      message: `${oldMemberData.nickname} 님의 일기장 세션이 성공적으로 복구되었습니다!`,
      room: recoveredRoom,
    };
  }

  // 3) 닉네임 불일치 및 이미 2명 매칭이 완료된 경우 무단 입장 차단
  if (room.members.length >= 2) {
    recordFailedJoinAttempt();
    return { success: false, message: '이미 2명의 매칭이 완료된 일기장입니다.' };
  }

  // 4) 아직 매칭 대기 중인 경우 파트너로 신규 등록
  const updatedMembers = [...room.members, myUid];
  // 방에 현재 남아있는 활성 멤버들의 memberInfo만 유지하여 최대 2명 정원 엄수
  const activeMemberInfo: RoomData['memberInfo'] = {};
  for (const mId of room.members) {
    if (room.memberInfo && room.memberInfo[mId]) {
      activeMemberInfo[mId] = room.memberInfo[mId];
    }
  }
  const updatedMemberInfo = {
    ...activeMemberInfo,
    [myUid]: {
      nickname: partnerNickname || '상대방',
      role: 'PARTNER' as const,
    },
  };

  await updateDoc(roomRef, {
    status: 'MATCHED',
    members: updatedMembers,
    memberInfo: updatedMemberInfo,
    ...(authUser?.uid ? { [`authMap.${authUser.uid}`]: myUid } : {}),
    currentTurn: myUid, // 코드로 입장한 방장이 아닌 사람이 첫 편지 작성 턴을 가짐
    lastDisconnection: null,
    matchedAt: room.matchedAt || new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });

  resetJoinRateLimit();
  return {
    success: true,
    message: '매칭이 완료되었습니다!',
    room: {
      ...room,
      status: 'MATCHED',
      members: updatedMembers,
      memberInfo: updatedMemberInfo,
    },
  };
}

// 3. 방 실시간 구독 (onSnapshot)
export function subscribeRoom(
  roomCode: string, 
  onUpdate: (room: RoomData) => void
): Unsubscribe {
  const roomRef = doc(db, 'rooms', roomCode);
  return onSnapshot(roomRef, (snapshot) => {
    if (snapshot.exists()) {
      const room = snapshot.data() as RoomData;
      if (room.roomSalt) {
        setCachedRoomSalt(roomCode, room.roomSalt);
      }
      onUpdate(room);
    }
  });
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        result[k] = stripUndefinedDeep(v);
      }
    }
    return result as T;
  }
  return value;
}

// 4. 일기 저장 (rooms/{roomCode}/diaries/{diaryId} - 종단간 암호화 & 동시 작성 충돌 방지 트랜잭션)
export async function saveDiaryToFirestore(
  roomCode: string,
  diary: DiaryData
): Promise<void> {
  // 새 일기 저장 시 이전 일기의 반응(reaction)이 누출되지 않도록 원천 격리
  const safeDiary: DiaryData = {
    ...diary,
    reaction: diary.isWaxBroken ? (diary.reaction || null) : null,
  };
  const roomSalt = await getOrFetchRoomSalt(roomCode);
  const encryptedDiary = stripUndefinedDeep(await encryptDiaryData(roomCode, safeDiary, roomSalt));

  const roomRef = doc(db, 'rooms', roomCode);
  const diaryRef = doc(db, 'rooms', roomCode, 'diaries', diary.diaryId);

  // Firestore runTransaction을 통한 원자적(Atomic) 턴 검증 및 Race Condition 방지 (MEDIUM 3.3 해결)
  await runTransaction(db, async (transaction) => {
    const roomSnap = await transaction.get(roomRef);
    if (roomSnap.exists()) {
      const roomData = roomSnap.data() as RoomData;

      // 작성자의 UID를 memberInfo에서 닉네임으로 우선 정확히 매칭 (PWA/브라우저 세션 재접속 시 UID 불일치 방지)
      let authorUid = diary.authorId;
      if (roomData.memberInfo) {
        const matchedMemberEntry = Object.entries(roomData.memberInfo).find(
          ([, info]) => info?.nickname && info.nickname.trim().toLowerCase() === (diary.authorName || '').trim().toLowerCase()
        );
        if (matchedMemberEntry) {
          authorUid = matchedMemberEntry[0];
        }
      }

      // 턴 일치 여부 검사: UID 또는 닉네임 일치 시 정상 턴으로 통과 (777777 심사위원 방은 항상 작성 가능)
      let isAuthorTurn = roomCode === '777777';
      if (!roomData.currentTurn) {
        isAuthorTurn = true;
      } else if (roomData.currentTurn === authorUid || roomData.currentTurn === diary.authorId) {
        isAuthorTurn = true;
      } else if (roomData.memberInfo && roomData.memberInfo[roomData.currentTurn]) {
        const turnOwnerNickname = (roomData.memberInfo[roomData.currentTurn]?.nickname || '').trim().toLowerCase();
        if (turnOwnerNickname === (diary.authorName || '').trim().toLowerCase()) {
          isAuthorTurn = true;
        }
      }

      // 추가 안전망: 상대방이 마지막으로 일기를 작성했거나 내가 아직 답장을 안 쓴 상태라면 무조건 내 턴으로 인정
      if (!isAuthorTurn && roomData.lastWrittenByUser) {
        const myTimeStr = (
          roomData.lastWrittenByUser[authorUid] ||
          roomData.lastWrittenByUser[diary.authorId] ||
          roomData.lastWrittenByUser[diary.authorName]
        );
        const myTime = myTimeStr ? new Date(myTimeStr as string).getTime() : 0;

        const partnerTimes = Object.entries(roomData.lastWrittenByUser)
          .filter(([key]) => key !== authorUid && key !== diary.authorId && key !== diary.authorName)
          .map(([, val]) => new Date(val as string).getTime())
          .filter((t) => !isNaN(t));

        const latestPartnerTime = partnerTimes.length > 0 ? Math.max(...partnerTimes) : 0;
        if (latestPartnerTime > myTime) {
          isAuthorTurn = true;
        }
      }

      // 2차 안전망: latestDiaryId 문서의 작성자가 상대방이라면 stale currentTurn이어도 내 턴으로 인정
      if (!isAuthorTurn && roomData.latestDiaryId) {
        const latestDiarySnap = await transaction.get(
          doc(db, 'rooms', roomCode, 'diaries', roomData.latestDiaryId)
        );
        if (latestDiarySnap.exists()) {
          const latestData = latestDiarySnap.data() as Partial<DiaryData>;
          const latestName = (latestData.authorName || '').trim().toLowerCase();
          const myName = (diary.authorName || '').trim().toLowerCase();
          const isSameAuthor =
            latestData.authorId === authorUid ||
            latestData.authorId === diary.authorId ||
            (Boolean(myName) && latestName === myName);
          if (!isSameAuthor) {
            isAuthorTurn = true;
          }
        }
      }

      // 두 명 모두 입장해 있고, 명백하게 상대방의 턴인 경우만 차단
      if (!isAuthorTurn && (roomData.members?.length || 0) >= 2 && roomData.status === 'MATCHED') {
        throw new Error('현재 상대방의 작성 턴이거나 이미 새 일기가 전송되었습니다.');
      }

      // 파트너 UID 결정 (턴을 넘겨줄 상대방)
      const partnerUid = (roomData.members || []).find((id: string) => id !== authorUid && id !== diary.authorId) || diary.recipientId || 'partner';
      const nowIso = new Date().toISOString();
      const writtenTime = diary.createdAt || nowIso;
      const existingLastWritten = roomData.lastWrittenByUser || {};

      transaction.set(diaryRef, {
        ...encryptedDiary,
        authorId: authorUid,
        createdAt: writtenTime,
        // 오늘의 질문 연결 날짜 (기존 04:00 일기 주기 기준, 이후 날짜 수정과 무관하게 고정)
        discoveryDateKey: diary.discoveryDateKey || getDiaryDiscoveryKey(Date.parse(writtenTime) || Date.now()),
      });

      transaction.update(roomRef, {
        latestDiaryId: diary.diaryId,
        currentTurn: partnerUid,
        lastWrittenByUser: {
          ...existingLastWritten,
          ...(authorUid ? { [authorUid]: writtenTime } : {}),
          ...(diary.authorId ? { [diary.authorId]: writtenTime } : {}),
          ...(diary.authorName ? { [diary.authorName]: writtenTime } : {}),
        },
        updatedAt: serverTimestamp(),
      });
    } else {
      const nowIso = new Date().toISOString();
      const writtenTime = diary.createdAt || nowIso;
      transaction.set(diaryRef, {
        ...encryptedDiary,
        createdAt: writtenTime,
        discoveryDateKey: diary.discoveryDateKey || getDiaryDiscoveryKey(Date.parse(writtenTime) || Date.now()),
      });
      transaction.set(roomRef, {
        roomId: roomCode,
        roomCode: roomCode,
        latestDiaryId: diary.diaryId,
        currentTurn: diary.recipientId || 'partner',
        lastWrittenByUser: {
          ...(diary.authorId ? { [diary.authorId]: writtenTime } : {}),
          ...(diary.authorName ? { [diary.authorName]: writtenTime } : {}),
        },
        updatedAt: serverTimestamp(),
      }, { merge: true });
    }
  });

  // 새 일기 작성 완료 시 캐시 무효화 (서재 즉시 갱신 보장)
  if (emotionalAccessEnabled && roomCode !== '777777') {
    void registerSentDiary(roomCode, diary.diaryId, encryptedDiary.content, encryptedDiary.mission).catch(() => {});
  }
  invalidateRoomDiariesCache(roomCode);
}

// 5. 미션 통과 업데이트 (답변 텍스트 암호화)
export async function updateMissionInFirestore(
  roomCode: string,
  diaryId: string,
  submissionText: string
): Promise<void> {
  const diaryRef = doc(db, 'rooms', roomCode, 'diaries', diaryId);
  const roomRef = doc(db, 'rooms', roomCode);
  const roomSalt = await getOrFetchRoomSalt(roomCode);
  const encryptedSubmission = await encryptText(roomCode, submissionText, roomSalt);

  await updateDoc(diaryRef, {
    'mission.isPassed': true,
    'mission.submission': {
      text: encryptedSubmission,
      submittedAt: new Date().toISOString(),
    },
  });

  await updateDoc(roomRef, {
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  invalidateRoomDiariesCache(roomCode);
}

// 6. 실링 왁스 개봉 완료 업데이트
export async function unsealDiaryInFirestore(
  roomCode: string,
  diaryId: string
): Promise<{ linked: string | null; carryOver: string[] } | null> {
  const diaryRef = doc(db, 'rooms', roomCode, 'diaries', diaryId);
  const roomRef = doc(db, 'rooms', roomCode);
  const openedAt = new Date().toISOString();

  await updateDoc(diaryRef, {
    isWaxBroken: true,
    openedAt,
  });

  // 방 문서에도 실링 해제 시간 업데이트 (상대방 기기에 즉각 실시간 동기화)
  await updateDoc(roomRef, {
    lastUnsealedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    console.warn('Failed to update room unseal status:', err);
  });

  // 개봉 상태 갱신 시 캐시 무효화
  invalidateRoomDiariesCache(roomCode);

  // 오늘의 질문: 일기 개봉 순간 연결된 날짜(및 봉인돼 있던 지난 날짜)의 답변 공개. 실패해도 개봉 흐름에는 영향 없음
  if (!DAILY_QUESTION_ENABLED) return null;
  try {
    const snap = await getDoc(diaryRef);
    const data = snap.data() as { discoveryDateKey?: string; createdAt?: string } | undefined;
    const { revealDailyQuestionsOnDiaryOpen } = await import('@/features/daily-discovery/firestore');
    return await revealDailyQuestionsOnDiaryOpen(
      roomCode,
      { diaryId, discoveryDateKey: data?.discoveryDateKey ?? null, createdAt: data?.createdAt },
      openedAt
    );
  } catch (err) {
    console.warn('Daily question reveal skipped:', err);
    return null;
  }
}

// 7. 상대방에게 은은한 노크 전송 (메시지 암호화)
export async function sendKnockInFirestore(
  roomCode: string,
  senderName: string,
  message?: string
): Promise<void> {
  const myUid = getOrCreateUserId();
  const roomRef = doc(db, 'rooms', roomCode);
  const rawMsg = message || '오늘의 교환일기를 기다리고 있어요 ✉️';
  const roomSalt = await getOrFetchRoomSalt(roomCode);
  const encryptedMsg = await encryptText(roomCode, rawMsg, roomSalt);

  await updateDoc(roomRef, {
    latestKnock: {
      senderUid: myUid,
      senderName: senderName || '나',
      message: encryptedMsg,
      knockedAt: new Date().toISOString(),
    },
    updatedAt: serverTimestamp(),
  });
}


// 8. 둘만의 서재(아카이브) 일기 목록 전체 가져오기 및 복호화 (limitCount 생략 시 전체 일기 모두 조회)
export async function getRoomDiariesFromFirestore(
  roomCode: string,
  limitCount?: number
): Promise<DiaryData[]> {
  try {
    const colRef = collection(db, 'rooms', roomCode, 'diaries');
    let snapshot;
    try {
      const q = limitCount
        ? query(colRef, orderBy('createdAt', 'desc'), limit(limitCount))
        : query(colRef, orderBy('createdAt', 'desc'));
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Firestore getDocs timeout')), 8000)
      );
      snapshot = await Promise.race([getDocs(q), timeoutPromise]);
    } catch (queryErr) {
      console.warn('Ordered query fallback or timeout:', queryErr);
      try {
        const fallbackTimeout = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Firestore fallback timeout')), 5000)
        );
        snapshot = await Promise.race([getDocs(colRef), fallbackTimeout]);
      } catch (fallbackErr) {
        console.warn('Firestore getDocs fallback also failed/timed out:', fallbackErr);
        // 네트워크 타임아웃 발생 시 기존 메모리 캐시가 있다면 즉시 반환하여 무한 로딩 차단
        if (roomDiariesCache.has(roomCode)) {
          const cached = roomDiariesCache.get(roomCode)!;
          return limitCount ? cached.slice(0, limitCount) : cached;
        }
        return [];
      }
    }

    const roomSalt = await getOrFetchRoomSalt(roomCode);
    const list: DiaryData[] = [];
    
    for (const docSnap of snapshot.docs) {
      const data = docSnap.data() as DiaryData;
      const raw: DiaryData = {
        ...data,
        diaryId: data.diaryId || docSnap.id,
      };
      const decrypted = await decryptDiaryData(roomCode, raw, roomSalt);
      const sanitized = sanitizeDiaryReaction({
        ...decrypted,
        diaryId: decrypted.diaryId || raw.diaryId || docSnap.id,
      });

      list.push(sanitized);
    }

    // 최신 날짜 순으로 정렬 (서재 전체 조회 시 동일 날짜 내 작성자 교차 배치 적용)
    const sorted = limitCount
      ? list.sort((a, b) => {
          const timeDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          if (timeDiff !== 0) return timeDiff;
          return (b.diaryId || '').localeCompare(a.diaryId || '');
        })
      : sortDiariesWithAlternatingAuthors(list);
    const result = limitCount ? sorted.slice(0, limitCount) : sorted;

    if (!limitCount && result.length > 0) {
      setCachedRoomDiaries(roomCode, result);
    }

    return result;
  } catch (error) {
    console.warn('Failed to fetch room diaries for archive:', error);
    if (roomDiariesCache.has(roomCode)) {
      const cached = roomDiariesCache.get(roomCode)!;
      return limitCount ? cached.slice(0, limitCount) : cached;
    }
    return [];
  }
}

// 8-1. 내가 작성한 일기의 날짜 사후 수정 (Firestore 일기 및 방 메타데이터 실시간 갱신)
export async function updateDiaryDateInFirestore(
  roomCode: string,
  diaryId: string,
  newDateStr: string,
  authorName?: string
): Promise<{ success: boolean; newIsoDate: string }> {
  try {
    const diaryRef = doc(db, 'rooms', roomCode, 'diaries', diaryId);
    const roomRef = doc(db, 'rooms', roomCode);

    // 날짜를 YYYY-MM-DD 기반으로 정오(12:00:00) 로컬 타임으로 변환하여 타임존 왜곡 방지
    let targetDate = new Date();
    if (newDateStr.includes('-')) {
      const parts = newDateStr.split('T')[0].split('-').map(Number);
      if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
        targetDate = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
      }
    } else {
      const parsed = new Date(newDateStr);
      if (!isNaN(parsed.getTime())) targetDate = parsed;
    }
    const newIsoDate = targetDate.toISOString();

    // 1) 일기 문서의 createdAt 갱신
    await updateDoc(diaryRef, {
      createdAt: newIsoDate,
      updatedAt: serverTimestamp(),
    });

    // 2) 만약 이 일기가 방의 latestDiaryId인 경우, room 문서의 lastWrittenByUser도 함께 갱신
    const roomSnap = await getDoc(roomRef);
    if (roomSnap.exists()) {
      const room = roomSnap.data() as RoomData;
      if (room.latestDiaryId === diaryId) {
        const myUid = getOrCreateUserId();
        const existingLastWritten = room.lastWrittenByUser || {};
        await updateDoc(roomRef, {
          lastWrittenByUser: {
            ...existingLastWritten,
            ...(myUid ? { [myUid]: newIsoDate } : {}),
            ...(authorName ? { [authorName]: newIsoDate } : {}),
          },
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }

    // 3) 서재 메모리 캐시 무효화
    invalidateRoomDiariesCache(roomCode);

    return { success: true, newIsoDate };
  } catch (e) {
    console.warn('Failed to update diary date in Firestore:', e);
    return { success: false, newIsoDate: new Date().toISOString() };
  }
}

// 8-2. 상대방이 작성한 일기에 유니코드 이모티콘 반응 등록 / 수정 / 삭제
export async function updateDiaryReactionInFirestore(
  roomCode: string,
  diaryId: string,
  reaction: DiaryReaction | null
): Promise<{ success: boolean }> {
  try {
    // 1) 서재 메모리 및 sessionStorage 캐시를 즉시 낙관적(Optimistic) 갱신하여 화면 이동 시에도 포스트잇 유지 보장
    const existingCache = getCachedRoomDiaries(roomCode);
    if (existingCache && existingCache.length > 0) {
      const updatedCache = existingCache.map((item) =>
        item.diaryId === diaryId ? { ...item, reaction } : item
      );
      setCachedRoomDiaries(roomCode, updatedCache);
    }

    const diaryRef = doc(db, 'rooms', roomCode, 'diaries', diaryId);
    let sanitizedReaction: Record<string, unknown> | null = null;
    if (reaction) {
      sanitizedReaction = {
        emoji: reaction.emoji || '❤️',
        reactorName: reaction.reactorName || '상대방',
        reactedAt: reaction.reactedAt || new Date().toISOString(),
      };
      if (reaction.reactorId) {
        sanitizedReaction.reactorId = reaction.reactorId;
      }
      if (reaction.comment && reaction.comment.trim()) {
        const roomSalt = await getOrFetchRoomSalt(roomCode);
        const rawComment = reaction.comment.trim().slice(0, 100);
        sanitizedReaction.comment = await encryptText(roomCode, rawComment, roomSalt);
      }
    }

    await updateDoc(diaryRef, {
      reaction: sanitizedReaction,
      updatedAt: serverTimestamp(),
    });

    // 2) Firestore 반영 완료 후에도 최신 캐시 재확인 및 동기화
    const afterCache = getCachedRoomDiaries(roomCode);
    if (afterCache && afterCache.length > 0) {
      const updatedCache = afterCache.map((item) =>
        item.diaryId === diaryId ? { ...item, reaction } : item
      );
      setCachedRoomDiaries(roomCode, updatedCache);
    }

    return { success: true };
  } catch (e) {
    console.warn('Failed to update diary reaction in Firestore:', e);
    return { success: false };
  }
}

// 9. "내가 쓴 일기 중" 상대방이 이미 실링 왁스를 개봉해서 읽은 가장 최근 편지 1건 조회
export async function getLatestReadDiaryForPartner(
  roomCode: string,
  myUserName: string,
  _partnerName?: string
): Promise<DiaryData | null> {
  void _partnerName;
  try {
    // 최근 10건 내에서 내가 작성했고 상대방이 이미 읽은 일기 탐색
    const list = await getRoomDiariesFromFirestore(roomCode, 10);
    // 내가 작성한 일기(authorName === myUserName) 중 상대방이 이미 실링 왁스를 개봉(isWaxBroken)해서 읽은 편지만 필터
    const myReadDiaries = list.filter(
      (d) => d.authorName === myUserName && Boolean(d.isWaxBroken)
    );

    return myReadDiaries.length > 0 ? myReadDiaries[0] : null;
  } catch (e) {
    console.warn('Failed to get latest read diary for partner:', e);
    return null;
  }
}

// 10. 방 나가기 / 일기장 연결 해제 (Firestore 실시간 알림 전송 및 상태 전이)
export async function leaveRoomInFirestore(
  roomCode: string,
  leaverUid: string,
  leaverNickname: string
): Promise<void> {
  try {
    // 🍎 애플 심사위원 및 테스트 전용 방(#777777)은 영구적으로 MATCHED 및 데모 일기 보존
    if (roomCode === '777777') {
      invalidateRoomDiariesCache(roomCode);
      return;
    }

    const roomRef = doc(db, 'rooms', roomCode);
    const snap = await getDoc(roomRef);
    if (!snap.exists()) return;
    const room = snap.data() as RoomData;

    const updatedMembers = (room.members || []).filter((id) => id !== leaverUid);

    await updateDoc(roomRef, {
      status: 'WAITING_PARTNER',
      members: updatedMembers,
      lastDisconnection: {
        leaverUid,
        leaverNickname: leaverNickname || '상대방',
        disconnectedAt: new Date().toISOString(),
      },
      updatedAt: serverTimestamp(),
    });

    invalidateRoomDiariesCache(roomCode);
    roomSaltCache.delete(roomCode);
  } catch (e) {
    console.warn('Failed to leave room in firestore:', e);
  }
}

// 11. 커플 기념일 / 이어진 시작일 수정 저장
export async function updateAnniversaryDateInFirestore(
  roomCode: string,
  anniversaryDate: string
): Promise<void> {
  try {
    const roomRef = doc(db, 'rooms', roomCode);
    await updateDoc(roomRef, {
      anniversaryDate,
      updatedAt: serverTimestamp(),
    });
  } catch (e) {
    console.warn('Failed to update anniversary date in Firestore:', e);
  }
}

// 12. 웹 푸시 구독 정보 저장 (백그라운드 Web Push 알림용)
// 닉네임과 UID 복합 매칭을 통해 세션 재접속/LocalStorage 파티셔닝 후에도 정확한 멤버 슬롯에 저장합니다.
export async function savePushSubscriptionToRoom(
  roomCode: string,
  uid: string,
  subscription: PushSubscription | null,
  userNickname?: string
): Promise<void> {
  if (!roomCode || !uid || !subscription) return;
  try {
    const roomRef = doc(db, 'rooms', roomCode);
    const snap = await getDoc(roomRef);
    if (!snap.exists()) return;
    const room = snap.data() as RoomData;
    const subString = JSON.stringify(subscription);
    const updates: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };

    const memberInfo = room.memberInfo || {};
    const existingKeys = Object.keys(memberInfo);
    let targetMatched = false;

    // 1. 전달된 uid가 이미 방의 memberInfo 슬롯에 존재하는 경우 업데이트
    if (memberInfo[uid]) {
      if (memberInfo[uid]?.pushSubscription === subString) {
        return; // 이미 동일한 최신 구독 정보가 동기화되어 있음
      }
      updates[`memberInfo.${uid}.pushSubscription`] = subString;
      targetMatched = true;
    }

    // 2. 닉네임이 일치하는 기존 방 멤버 슬롯이 있으면 해당 슬롯에 저장 (UID 불일치 및 3번째 멤버 키 생성으로 인한 보안 규칙 거부 방지)
    if (userNickname) {
      const cleanNick = userNickname.trim().toLowerCase();
      const matchedEntry = Object.entries(memberInfo).find(
        (entry) => (entry[1]?.nickname || '').trim().toLowerCase() === cleanNick
      );
      if (matchedEntry) {
        if (matchedEntry[1]?.pushSubscription === subString) {
          return; // 이미 동일한 최신 구독 정보가 동기화되어 있음
        }
        updates[`memberInfo.${matchedEntry[0]}.pushSubscription`] = subString;
        targetMatched = true;
      }
    }

    // 3. 아직 방 정원(2명) 미만이고 매칭된 슬롯이 없을 때만 현재 uid 슬롯에 저장
    if (!targetMatched && existingKeys.length < 2) {
      updates[`memberInfo.${uid}.pushSubscription`] = subString;
      targetMatched = true;
    }

    if (!targetMatched) return;

    await updateDoc(roomRef, updates);
  } catch (e) {
    console.warn('Failed to save push subscription to room:', e);
  }
}

/**
 * 방 데이터에서 내 정보를 제외한 실제 상대방(파트너)의 memberInfo 엔트리를 정확히 조회
 */
export function getPartnerMemberInfo(
  room: RoomData,
  myUid: string,
  myNickname?: string
): { uid: string; info: NonNullable<RoomData['memberInfo']>[string] } | null {
  if (!room.memberInfo) return null;
  const entries = Object.entries(room.memberInfo);
  const normalizedMyNick = (myNickname || '').trim().toLowerCase();

  // 1. 닉네임이 다른 엔트리 우선 탐색 (가장 정확)
  if (normalizedMyNick) {
    const partnerByNick = entries.find((entry) => {
      const nick = (entry[1]?.nickname || '').trim().toLowerCase();
      return Boolean(nick) && nick !== normalizedMyNick;
    });
    if (partnerByNick) {
      return { uid: partnerByNick[0], info: partnerByNick[1] };
    }
  }

  // 2. UID가 다른 엔트리 탐색
  const partnerByUid = entries.find(([uid, info]) => {
    const isMe =
      uid === myUid ||
      (Boolean(info?.nickname && normalizedMyNick) &&
        info.nickname.trim().toLowerCase() === normalizedMyNick);
    return !isMe;
  });
  if (partnerByUid) {
    return { uid: partnerByUid[0], info: partnerByUid[1] };
  }

  return null;
}


// 13. 방 내 사용자 프로필 (이름, 생년월일) 실시간 업데이트 및 기존 편지 작성자명/수신자명 동기화
export async function updateUserProfileInFirestore(
  roomCode: string,
  uid: string,
  newNickname: string,
  newBirthDate?: string,
  oldNickname?: string
): Promise<boolean> {
  if (!roomCode || !uid || !newNickname.trim()) return false;
  const trimmedNew = newNickname.trim();
  const trimmedOld = (oldNickname || '').trim();
  try {
    const roomRef = doc(db, 'rooms', roomCode);
    const snap = await getDoc(roomRef);
    let targetUid = uid;
    let detectedOldNick = trimmedOld;

    if (snap.exists()) {
      const room = snap.data() as RoomData;
      const memberInfo = room.memberInfo || {};
      if (memberInfo[uid]) {
        targetUid = uid;
        if (!detectedOldNick && memberInfo[uid]?.nickname) {
          detectedOldNick = memberInfo[uid].nickname.trim();
        }
      } else if (trimmedOld) {
        const matched = Object.entries(memberInfo).find(
          ([, info]) => (info?.nickname || '').trim() === trimmedOld
        );
        if (matched) {
          targetUid = matched[0];
        }
      }

      const updates: Record<string, unknown> = {
        [`memberInfo.${targetUid}.nickname`]: trimmedNew,
        updatedAt: serverTimestamp(),
      };
      if (newBirthDate !== undefined) {
        updates[`memberInfo.${targetUid}.birthDate`] = newBirthDate.trim();
      }
      if (room.currentTurn && detectedOldNick && room.currentTurn === detectedOldNick) {
        updates.currentTurn = trimmedNew;
      }
      if (room.lastWrittenByUser && detectedOldNick && room.lastWrittenByUser[detectedOldNick]) {
        updates[`lastWrittenByUser.${trimmedNew}`] = room.lastWrittenByUser[detectedOldNick];
      }
      await updateDoc(roomRef, updates);
    } else {
      const updates: Record<string, unknown> = {
        [`memberInfo.${uid}.nickname`]: trimmedNew,
        updatedAt: serverTimestamp(),
      };
      if (newBirthDate !== undefined) {
        updates[`memberInfo.${uid}.birthDate`] = newBirthDate.trim();
      }
      await updateDoc(roomRef, updates);
    }

    // 기존 편지들의 작성자명(authorName) 및 수신자명(recipientName)도 새 닉네임으로 안전하게 동기화 (본문·포스트잇 등 다른 필드는 절대 건드리지 않음)
    if (detectedOldNick && detectedOldNick !== trimmedNew) {
      try {
        const diariesRef = collection(db, 'rooms', roomCode, 'diaries');
        const dSnap = await getDocs(diariesRef);
        const updatePromises: Promise<void>[] = [];
        dSnap.forEach((docSnap) => {
          const data = docSnap.data() as DiaryData;
          const diaryUpdates: Record<string, unknown> = {};
          if (data.authorId === targetUid || data.authorId === uid || data.authorName === detectedOldNick) {
            diaryUpdates.authorName = trimmedNew;
          }
          if (data.recipientId === targetUid || data.recipientId === uid || data.recipientName === detectedOldNick) {
            diaryUpdates.recipientName = trimmedNew;
          }
          if (Object.keys(diaryUpdates).length > 0) {
            updatePromises.push(updateDoc(docSnap.ref, diaryUpdates).catch(() => {}));
          }
        });
        if (updatePromises.length > 0) {
          await Promise.all(updatePromises);
        }
        invalidateRoomDiariesCache(roomCode);
      } catch (syncErr) {
        console.warn('Non-critical diary authorName sync warning:', syncErr);
      }
    }

    return true;
  } catch (e) {
    console.warn('Failed to update user profile in Firestore:', e);
    return false;
  }
}

const activeWarmthBackfillRooms = new Set<string>();

// 14. 기존 저장된 편지들에 대해 1회 한정 Gemini AI 온기 온도·코멘트·해시태그 일괄 적용
export async function backfillRoomDiariesWarmthOnce(
  roomCode: string,
  onUpdated?: (updatedDiaries: DiaryData[]) => void
): Promise<void> {
  if (!roomCode || roomCode === '777777' || typeof window === 'undefined') return;

  const storageKey = `warmth_gemini_warmth_backfill_v1_${roomCode}`;
  try {
    if (localStorage.getItem(storageKey) === 'done') return;
  } catch {}

  if (activeWarmthBackfillRooms.has(roomCode)) return;
  activeWarmthBackfillRooms.add(roomCode);

  try {
    const diaries = await getRoomDiariesFromFirestore(roomCode);
    if (!diaries || diaries.length === 0) {
      try {
        localStorage.setItem(storageKey, 'done');
      } catch {}
      return;
    }

    let anyUpdated = false;
    const updatedList = [...diaries];

    for (let i = 0; i < updatedList.length; i++) {
      const d = updatedList[i];
      if (!d.diaryId) continue;

      const titleText = (d.title || '').trim();
      const contentText = (d.content || '').trim();
      if (
        !contentText ||
        contentText.startsWith('e2ee:v1:') ||
        contentText.startsWith('[🔒')
      ) {
        continue;
      }

      try {
        const aiScore = await analyzeWarmthTemperature(
          titleText,
          contentText,
          d.authorName || '',
          d.recipientName || ''
        );
        if (aiScore && typeof aiScore.temperature === 'number') {
          const diaryRef = doc(db, 'rooms', roomCode, 'diaries', d.diaryId);
          await updateDoc(diaryRef, { warmthScore: aiScore });
          updatedList[i] = { ...d, warmthScore: aiScore };
          anyUpdated = true;
        }
      } catch (err) {
        console.warn('Warmth backfill item skipped:', d.diaryId, err);
      }
    }

    if (anyUpdated) {
      setCachedRoomDiaries(roomCode, updatedList);
      onUpdated?.(updatedList);
    }

    try {
      localStorage.setItem(storageKey, 'done');
    } catch {}
  } catch (e) {
    console.warn('Warmth backfill error:', e);
  } finally {
    activeWarmthBackfillRooms.delete(roomCode);
  }
}

// 15. 월간 온기 결산(Monthly Warmth Recap) E2EE 암호화 조회 및 저장
export async function getSavedMonthlyRecap(
  roomCode: string,
  monthKey: string
): Promise<MonthlyRecapData | null> {
  if (!roomCode || !monthKey) return null;

  const localKey = `warmth_monthly_recap_${roomCode}_${monthKey}`;

  // 1) Firestore 방 문서의 monthlyRecaps[monthKey] 우선 조회 (상대방과 결산 결과 실시간 공유)
  try {
    const roomRef = doc(db, 'rooms', roomCode);
    const snap = await getDoc(roomRef);
    if (snap.exists()) {
      const room = snap.data() as RoomData;
      const encrypted = room.monthlyRecaps?.[monthKey];
      if (encrypted) {
        const decryptedJson = await decryptText(roomCode, encrypted, room.roomSalt);
        if (decryptedJson && !decryptedJson.startsWith('[🔒')) {
          const parsed = JSON.parse(decryptedJson) as MonthlyRecapData;
          if (parsed && parsed.summary) {
            if (typeof window !== 'undefined') {
              try {
                localStorage.setItem(localKey, JSON.stringify(parsed));
              } catch {}
            }
            return parsed;
          }
        }
      }
    }
  } catch (e) {
    console.warn('Failed to fetch monthly recap from Firestore:', e);
  }

  // 2) 로컬 스토리지 캐시 폴백
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(localKey);
      if (raw) {
        const parsed = JSON.parse(raw) as MonthlyRecapData;
        if (parsed && parsed.summary) return parsed;
      }
    } catch {}
  }

  return null;
}

export async function saveMonthlyRecapToRoom(
  roomCode: string,
  monthKey: string,
  recap: MonthlyRecapData
): Promise<void> {
  if (!roomCode || !monthKey || !recap) return;

  const localKey = `warmth_monthly_recap_${roomCode}_${monthKey}`;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(localKey, JSON.stringify(recap));
    } catch {}
  }

  if (roomCode === '777777') return;

  try {
    const roomSalt = await getOrFetchRoomSalt(roomCode);
    const encrypted = await encryptText(roomCode, JSON.stringify(recap), roomSalt);
    const roomRef = doc(db, 'rooms', roomCode);
    await updateDoc(roomRef, {
      [`monthlyRecaps.${monthKey}`]: encrypted,
      updatedAt: serverTimestamp(),
    });
  } catch (e) {
    console.warn('Failed to save monthly recap to Firestore:', e);
  }
}

/**
 * 16. 무중단 Firebase Auth UID ↔ 방 멤버 슬롯 바인딩 (Phase 1)
 * - Firebase 콘솔에서 익명 로그인이 활성화된 경우, 현재 기기의 Firebase Auth UID를
 *   방 문서의 authMap[authUid] = memberUid 로 안전하게 연결한다.
 * - 기존 멤버 슬롯(최대 2명) 외의 외부인 등록은 차단한다.
 * - 익명 로그인이 아직 비활성 상태이면 조용히 no-op 으로 종료해 기존 앱 동작에 영향이 없다.
 */
export async function bindAuthUidToRoom(
  roomCode: string,
  memberUid: string,
  explicitUser?: User | null
): Promise<boolean> {
  if (!roomCode || !memberUid || roomCode === '777777' || typeof window === 'undefined') {
    return false;
  }
  try {
    const user = explicitUser ?? (await ensureFirebaseAuth());
    if (!user?.uid) return false;

    const roomRef = doc(db, 'rooms', roomCode);
    const snap = await getDoc(roomRef);
    if (!snap.exists()) return false;

    const room = snap.data() as RoomData;
    const isKnownMember =
      Boolean(room.memberInfo?.[memberUid]) ||
      (Array.isArray(room.members) && room.members.includes(memberUid));
    if (!isKnownMember) return false;

    const currentAuthMap = room.authMap || {};
    const isGoogle = isGoogleUser(user);
    const alreadyBound =
      currentAuthMap[user.uid] === memberUid &&
      (!isGoogle || room.memberInfo?.[memberUid]?.authUid === user.uid);
    if (alreadyBound) return true;

    // 다른 authUid가 이미 2개 슬롯을 모두 점유 중이면 외부인 무단 등록 차단
    const distinctBoundSlots = new Set(Object.values(currentAuthMap));
    if (distinctBoundSlots.size >= 2 && !distinctBoundSlots.has(memberUid)) {
      return false;
    }

    const updates: Record<string, unknown> = {
      [`authMap.${user.uid}`]: memberUid,
    };
    if (isGoogle) {
      updates[`memberInfo.${memberUid}.authUid`] = user.uid;
      if (user.email) {
        updates[`memberInfo.${memberUid}.authEmail`] = user.email;
      }
    }

    await updateDoc(roomRef, updates);
    return true;
  } catch (e) {
    console.warn('[Firebase Auth] bindAuthUidToRoom skipped:', e);
    return false;
  }
}

export interface MyGoogleRoomResult {
  found: boolean;
  roomCode?: string;
  memberUid?: string;
  userName?: string;
  partnerName?: string;
  role?: 'CREATOR' | 'PARTNER';
}

/**
 * 17. Google 로그인된 사용자의 ID Token으로 서버(/api/auth/my-room/)에서
 * 본인 계정에 연결된 기존 온기 방을 안전하게 조회 (브라우저/기기 변경 시 자동 재연결)
 */
export async function lookupMyRoomByGoogleAuth(user: User): Promise<MyGoogleRoomResult> {
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/auth/my-room/', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
    });
    if (!res.ok) return { found: false };
    return (await res.json()) as MyGoogleRoomResult;
  } catch (err) {
    console.warn('[Firebase Auth] lookupMyRoomByGoogleAuth error:', err);
    return { found: false };
  }
}



