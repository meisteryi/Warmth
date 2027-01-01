/** [검수 전용] Firebase 로그인 · 저장소 · AI 자리를 대신하는 빈 구현. 외부로 아무것도 보내지 않는다 */
export const app = { options: { projectId: 'demo-warmth' } };
export const db = { type: 'db' };
export const auth = { currentUser: null, authStateReady: async () => {} };
export const storage = {};
export const ensureFirebaseAuth = async () => null;
export const isGoogleUser = () => false;
export const waitForAuthReady = async () => null;
export const signInWithGoogle = async () => ({ user: null, redirected: false, cancelled: true });
export const signOutUser = async () => {};
export const subscribeAuthUser = (f: (u: null) => void) => { queueMicrotask(() => f(null)); return () => {}; };
// firebase/storage
export const ref = () => ({});
export const getDownloadURL = async () => { throw new Error('preview'); };
export const uploadString = async () => { throw new Error('preview'); };
export const completeGoogleRedirectIfNeeded = async () => null;
export const signOutGoogle = async () => {};
export const getSecureGeminiKey = () => '';
export const getSecureFirebaseConfig = () => ({});
