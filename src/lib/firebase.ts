import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getFirestore, 
  initializeFirestore, 
  persistentLocalCache, 
  persistentMultipleTabManager,
  connectFirestoreEmulator
} from 'firebase/firestore';
import {
  getAuth,
  signInAnonymously,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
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
 * 무중단 Firebase 인증 보장 헬퍼
 * - 앱 재시작 시 IndexedDB/localStorage에 저장된 기존 Google/익명 세션 복원(`authStateReady`)을 먼저 기다린다.
 * - 이미 로그인된 세션(특히 Google 계정)이 있으면 절대 덮어쓰지 않고 그대로 반환한다.
 * - 복원된 세션이 전혀 없을 때만 익명 로그인으로 폴백한다.
 */
export async function ensureFirebaseAuth(): Promise<User | null> {
  if (typeof window === 'undefined' || EMULATOR_HOST) return null;
  if (auth.currentUser) return auth.currentUser;
  if (authInitPromise) return authInitPromise;

  authInitPromise = (async () => {
    try {
      await auth.authStateReady();
    } catch {
      // authStateReady 실패 시에도 아래 로직으로 안전하게 폴백
    }

    if (auth.currentUser) {
      return auth.currentUser;
    }

    try {
      const cred = await signInAnonymously(auth);
      return cred.user;
    } catch (err: unknown) {
      console.warn('[Firebase Auth] anonymous sign-in skipped:', (err as { code?: string })?.code || err);
      return null;
    }
  })().finally(() => {
    authInitPromise = null;
  });

  return authInitPromise;
}

/** 현재 사용자가 Google 계정으로 정식 로그인되어 있는지 여부 */
export function isGoogleUser(user: User | null | undefined): boolean {
  if (!user || user.isAnonymous) return false;
  return user.providerData.some((p) => p?.providerId === 'google.com');
}

/**
 * Google 로그인 (팝업 우선, 팝업 차단·window.open 불가 환경에서는 리다이렉트 자동 폴백)
 */
export async function signInWithGoogle(): Promise<{ user: User | null; redirected: boolean; cancelled?: boolean; error?: string }> {
  if (typeof window === 'undefined') return { user: null, redirected: false };
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const fallbackToRedirect = async () => {
    try {
      await signInWithRedirect(auth, provider);
      return { user: null, redirected: true };
    } catch (redirErr: unknown) {
      return {
        user: null,
        redirected: false,
        error: (redirErr as { message?: string })?.message || 'Google 로그인 리다이렉트에 실패했습니다.',
      };
    }
  };

  if (typeof window.open !== 'function') {
    return fallbackToRedirect();
  }

  try {
    const result = await signInWithPopup(auth, provider);
    return { user: result.user, redirected: false };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    const message = (err as { message?: string })?.message || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return { user: null, redirected: false, cancelled: true };
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      /window\.open/i.test(message)
    ) {
      return fallbackToRedirect();
    }
    return {
      user: null,
      redirected: false,
      error: message || 'Google 로그인에 실패했습니다.',
    };
  }
}

/** 리다이렉트 Google 로그인 복귀 시 결과 완료 처리 */
export async function completeGoogleRedirectIfNeeded(): Promise<User | null> {
  if (typeof window === 'undefined' || EMULATOR_HOST) return null;
  try {
    const result = await getRedirectResult(auth);
    return result?.user || null;
  } catch (err) {
    console.warn('[Firebase Auth] redirect result skipped:', err);
    return null;
  }
}

export async function signOutGoogle(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await signOut(auth);
  } catch (err) {
    console.warn('[Firebase Auth] signOut error:', err);
  }
}

export function subscribeAuthUser(callback: (user: User | null) => void): () => void {
  if (typeof window === 'undefined' || EMULATOR_HOST) return () => {};
  return onAuthStateChanged(auth, callback);
}

/**
 * 스플래시 화면 유지 동안 저장된 Firebase Auth(Google/익명) 세션 복원 완료를 대기한다.
 * 오프라인/저속 환경에서도 앱 진입이 멈추지 않도록 최대 timeoutMs 후 안전하게 반환한다.
 */
export async function waitForAuthReady(timeoutMs: number = 2000): Promise<User | null> {
  if (typeof window === 'undefined' || EMULATOR_HOST) return null;
  if (auth.currentUser) return auth.currentUser;
  try {
    await Promise.race([
      auth.authStateReady(),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch {
    // 복원 대기 실패 시에도 앱 진입을 막지 않음
  }
  return auth.currentUser;
}

export { doc, setDoc, updateDoc, collection, getDoc, getDocs } from 'firebase/firestore';

export default app;
