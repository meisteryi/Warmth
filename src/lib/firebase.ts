import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getFirestore, 
  initializeFirestore, 
  persistentLocalCache, 
  persistentMultipleTabManager,
  connectFirestoreEmulator
} from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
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

export { doc, setDoc, updateDoc, collection, getDoc, getDocs } from 'firebase/firestore';

export default app;
