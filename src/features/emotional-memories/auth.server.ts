import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
const appName = 'emotional-memories-analysis';
export async function authenticatedDatabase(request: Request) {
  const credentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return null;
  const emulator =
    process.env.FIREBASE_AUTH_EMULATOR_HOST === '127.0.0.1:9297' &&
    process.env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:8297' &&
    process.env.GCLOUD_PROJECT === 'demo-warmth-receipts' &&
    process.env.NODE_ENV === 'test';
  let app = getApps().find(({ name }) => name === appName);
  if (!app) {
    if (emulator) app = initializeApp({ projectId: 'demo-warmth-receipts' }, appName);
    else {
      if (!credentials || process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST)
        return null;
      const account = JSON.parse(credentials);
      app = initializeApp({ credential: cert(account) }, appName);
    }
  }
  const caller = await getAuth(app)
    .verifyIdToken(token, true)
    .catch(() => null);
  return caller ? { db: getFirestore(app), caller } : null;
}
