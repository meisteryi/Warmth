import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getFirestore, 
  initializeFirestore, 
  persistentLocalCache, 
  persistentMultipleTabManager,
  connectFirestoreEmulator
} from 'firebase/firestore';
import { getAuth, signInAnonymously, type User } from 'firebase/auth';
import { getStorage } from 'firebase/storage';
import { getSecureFirebaseConfig } from './secureKeys';

// 로컬 통합 테스트 전용: NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST(예: 127.0.0.1:8080)가 있으면 Firebase Emulator에 연결한다.
// 운영 빌드에는 이 값을 설정하지 않는다. 'demo-' 프로젝트 ID는 실제 Firebase 프로젝트에 절대 접근하지 않는다.
const EMULATOR_HOST = process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST || '';
const firebaseConfig = EMULATOR_HOST
  ? { ...getSecureFirebaseConfig(), projectId: process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_PROJECT_ID || 'demo-warmth' }
  : getSecureFirebaseConfig();

// Next.js SSR 환경에서 중복 초기화 방지
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// 모바일 웹/PWA 오프라인 회복력 및 다중 탭 동기화를 위한 IndexedDB 영구 캐시 활성화
let firestoreDb;
try {
  firestoreDb = typeof window !== 'undefined'
    ? initializeFirestore(app, {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      })
    : getFirestore(app);
} catch {
  firestoreDb = getFirestore(app);
}

if (EMULATOR_HOST) {
  const [host, port] = EMULATOR_HOST.split(':');
  try {
    connectFirestoreEmulator(firestoreDb, host, Number(port) || 8080);
  } catch (e) {
    console.warn('[Firebase] emulator connect skipped:', e);
  }
}

export const db = firestoreDb;
export const auth = getAuth(app);
export const storage = getStorage(app);

let authInitPromise: Promise<User | null> | null = null;

/**
 * 무중단 Firebase 익명 인증 보장 헬퍼
 * - 이미 로그인된 세션이 있으면 즉시 반환
 * - 에뮬레이터 환경이거나 콘솔에서 익명 로그인이 아직 비활성 상태면 null을 반환해 기존 사용자 접근을 차단하지 않음
 */
export async function ensureFirebaseAuth(): Promise<User | null> {
  if (typeof window === 'undefined' || EMULATOR_HOST) return null;
  if (auth.currentUser) return auth.currentUser;
  if (authInitPromise) return authInitPromise;

  authInitPromise = signInAnonymously(auth)
    .then((cred) => cred.user)
    .catch((err) => {
      console.warn('[Firebase Auth] anonymous sign-in skipped:', err?.code || err);
      return null;
    })
    .finally(() => {
      authInitPromise = null;
    });

  return authInitPromise;
}

export { doc, setDoc, updateDoc, collection, getDoc, getDocs } from 'firebase/firestore';

export default app;
