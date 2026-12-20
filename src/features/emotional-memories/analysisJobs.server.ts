import { createHash, randomUUID } from 'node:crypto';
import { FieldValue, type Firestore, type DocumentSnapshot } from 'firebase-admin/firestore';
import { encryptTextStrict } from '@/lib/crypto';
import { analyzeDiaryIntensities, EMOTION_MODEL, INTENSITY_PROMPT_VERSION } from './analysis.server';

const MAX_ATTEMPTS = 5;
const LEASE_MS = 30_000;
const COOLDOWN_MS = 5_000;

interface Request {
  room: string;
  diary: string;
  uid: string;
  body: string;
  salt: string;
  consentGeneration: string;
  diaryVersion?: string;
}

export function encryptedContentVersion(snapshot: DocumentSnapshot): string {
  const content = snapshot.data()?.content;
  return typeof content === 'string' ? createHash('sha256').update(content).digest('hex') : '';
}

function snapshotVersion(snapshot: DocumentSnapshot): string {
  const time = snapshot.updateTime;
  return time ? `${time.seconds}:${time.nanoseconds}` : '';
}

type JobResult = 'completed' | 'pending' | 'skipped' | 'failed' | 'superseded';

/**
 * uid and salt must come from the authenticated server context. Access records are
 * written only by the authoritative diary/consent service. No plaintext enters Firestore.
 */
export async function runDiaryIntensityJob(
  db: Firestore, input: Request, apiKey: string, provider: typeof fetch = fetch,
): Promise<JobResult> {
  if (!input.salt || !apiKey || !input.body.trim() || input.body.length > 6000) throw new Error('EMOTIONAL_ANALYSIS_INPUT_UNAVAILABLE');
  const contentVersion = createHash('sha256').update(input.body).digest('hex');
  const room = db.collection('rooms').doc(input.room);
  const diary = room.collection('diaries').doc(input.diary);
  const access = room.collection('emotionalAccess').doc(input.diary);
  const consent = room.collection('emotionalConsent').doc(input.uid);
  const job = access.collection('analysisJobs').doc('current');
  const output = access.collection('emotions').doc('current');
  const quota = db.collection('emotionalRateLimits').doc(input.uid);
  const attempt = randomUUID();
  const cacheKey = JSON.stringify([contentVersion, input.consentGeneration, EMOTION_MODEL, INTENSITY_PROMPT_VERSION]);

  function eligible(diaryExists: boolean, receipt?: FirebaseFirestore.DocumentData, preference?: FirebaseFirestore.DocumentData) {
    return diaryExists && receipt?.authorUid === input.uid && receipt.contentVersion === contentVersion &&
      receipt.manual !== true && preference?.enabled === true && preference.generation === input.consentGeneration;
  }

  const claim = await db.runTransaction(async (tx) => {
    const [diaryDoc, acl, pref, current, limit, previousOutput] = await tx.getAll(diary, access, consent, job, quota, output);
    if (!eligible(diaryDoc.exists, acl.data(), pref.data()) || previousOutput.data()?.source === 'MANUAL' ||
        (input.diaryVersion && input.diaryVersion !== encryptedContentVersion(diaryDoc))) return 'superseded';
    const previous = current.data();
    const now = Date.now();
    const currentDiaryVer = encryptedContentVersion(diaryDoc);
    // 이미 같은 일기 본문에 대한 분석 결과(emotions/current)가 저장되어 있으면 재분석하지 않음
    if (previousOutput.exists && (!previous?.diaryVersion || previous.diaryVersion === currentDiaryVer)) {
      return 'skipped';
    }
    if (previous?.state === 'pending' && previous.leaseUntil > now) return 'pending';
    const sameVersion = previous?.cacheKey === cacheKey;
    if (sameVersion && previous.state === 'completed') return 'skipped';
    if (sameVersion && previous.state === 'failed' && previous.attempts >= MAX_ATTEMPTS) return 'failed';
    const day = new Date(now).toISOString().slice(0, 10);
    const rate = limit.data();
    const dailyCount = rate?.day === day ? rate.count : 0;
    if ((rate?.nextAt ?? 0) > now || dailyCount >= 100) return 'pending';
    tx.set(quota, { nextAt: now + COOLDOWN_MS, day, count: dailyCount + 1 });
    tx.set(job, { cacheKey, attempt, attempts: sameVersion ? previous.attempts + 1 : 1, state: 'pending', leaseUntil: now + LEASE_MS, outputVersion: snapshotVersion(previousOutput), diaryVersion: encryptedContentVersion(diaryDoc) });
    return 'claimed';
  });
  if (claim !== 'claimed') return claim;

  let ciphertext: string;
  try {
    const analysis = await analyzeDiaryIntensities(input.body, apiKey, provider);
    const { result, modelVersion } = analysis;
    ciphertext = await encryptTextStrict(input.room, JSON.stringify({
      ...result, source: 'AI', modelVersion, promptVersion: INTENSITY_PROMPT_VERSION, contentVersion, analyzedAt: new Date().toISOString(),
    }), input.salt);
  } catch {
    return db.runTransaction(async (tx) => {
      const current = await tx.get(job);
      if (current.data()?.attempt !== attempt) return 'superseded';
      tx.update(job, { state: 'failed', leaseUntil: 0 });
      return 'failed';
    });
  }

  return db.runTransaction(async (tx) => {
    const [diaryDoc, acl, pref, current, existingOutput] = await tx.getAll(diary, access, consent, job, output);
    if (current.data()?.attempt !== attempt) return 'superseded';
    if (!eligible(diaryDoc.exists, acl.data(), pref.data()) ||
        current.data()?.outputVersion !== snapshotVersion(existingOutput) ||
        current.data()?.diaryVersion !== encryptedContentVersion(diaryDoc)) {
      tx.update(job, { state: 'superseded', leaseUntil: 0 });
      return 'superseded';
    }
    tx.set(output, { schemaVersion: 2, ownerUid: input.uid, source: 'AI', ciphertext, updatedAt: FieldValue.serverTimestamp() });
    tx.update(job, { state: 'completed', leaseUntil: 0 });
    return 'completed';
  });
}
