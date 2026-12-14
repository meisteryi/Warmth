import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { decryptText } from '@/lib/crypto';
import { runDiaryIntensityJob, encryptedContentVersion } from '@/features/emotional-memories/analysisJobs.server';

export const maxDuration = 15;
const appName = 'emotional-memories-analysis';

export async function POST(request: Request) {
  const key = process.env.GEMINI_API_KEY;
  if (process.env.EMOTIONAL_MEMORIES_ENABLE_AI !== 'true' || !key) return new Response(null, { status: 404 });
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return new Response(null, { status: 401 });
  const credentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!credentials) return new Response(null, { status: 503 });

  try {
    const account = JSON.parse(credentials) as { project_id: string; client_email: string; private_key: string };
    const app = getApps().find(({ name }) => name === appName) ?? initializeApp({
      credential: cert({ projectId: account.project_id, clientEmail: account.client_email, privateKey: account.private_key.replace(/\\n/g, '\n') }),
    }, appName);
    const caller = await getAuth(app).verifyIdToken(token, true).catch(() => null);
    if (!caller) return new Response(null, { status: 401 });
    const length = Number(request.headers.get('content-length'));
    if (!Number.isSafeInteger(length) || length <= 0 || length > 1024) return new Response(null, { status: 413 });
    const body = await request.json().catch(() => null);
    if (typeof body?.room !== 'string' || !/^\d{6}$/.test(body.room) || body.room === '777777' ||
        typeof body.diary !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(body.diary)) return new Response(null, { status: 400 });

    const db = getFirestore(app);
    const room = db.collection('rooms').doc(body.room);
    const [receipt, preference, source, roomDoc] = await db.getAll(
      room.collection('emotionalAccess').doc(body.diary),
      room.collection('emotionalConsent').doc(caller.uid),
      room.collection('diaries').doc(body.diary),
      room,
    );
    const receiptData = receipt.data();
    const consent = preference.data();
    const cipher = source.data()?.content;
    const salt = roomDoc.data()?.roomSalt;
    if (!receiptData || receiptData.authorUid !== caller.uid || roomDoc.data()?.authMap?.[caller.uid] !== source.data()?.authorId ||
        consent?.enabled !== true || typeof consent.generation !== 'string' || typeof salt !== 'string' || !salt ||
        typeof cipher !== 'string' || !cipher.startsWith('e2ee:v1:')) return new Response(null, { status: 403 });

    const plain = await decryptText(body.room, cipher, salt);
    const result = await runDiaryIntensityJob(db, {
      room: body.room, diary: body.diary, uid: caller.uid, body: plain, salt,
      consentGeneration: consent.generation, diaryVersion: encryptedContentVersion(source),
    }, key);
    return Response.json({ status: result }, { status: result === 'pending' ? 202 : result === 'superseded' ? 409 : 200 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
