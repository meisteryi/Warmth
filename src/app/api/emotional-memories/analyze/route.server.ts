import { decryptText } from '@/lib/crypto';
import { getSecureGeminiKey } from '@/lib/secureKeys';
import {
  runDiaryIntensityJob,
  encryptedContentVersion,
} from '@/features/emotional-memories/analysisJobs.server';

export const maxDuration = 15;
import { authenticatedDatabase } from '@/features/emotional-memories/auth.server';
import { trustedBinding } from '@/features/emotional-memories/receipts.server';

export async function POST(request: Request) {
  const key = process.env.GEMINI_API_KEY || getSecureGeminiKey();
  if (process.env.EMOTIONAL_MEMORIES_ENABLE_AI !== 'true' || !key) return new Response(null, { status: 404 });
  try {
    const session = await authenticatedDatabase(request);
    if (!session) return new Response(null, { status: 401 });
    const { db, caller } = session;
    if (Number(request.headers.get('content-length')) > 1024) return new Response(null, { status: 413 });
    const text = await request.text();
    if (text.length > 1024) return new Response(null, { status: 413 });
    const body = JSON.parse(text);
    if (
      typeof body?.room !== 'string' ||
      !/^\d{6}$/.test(body.room) ||
      body.room === '777777' ||
      typeof body.diary !== 'string' ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(body.diary)
    )
      return new Response(null, { status: 400 });

    const { member, partner } = trustedBinding(
      process.env.EMOTIONAL_MEMORIES_BINDING_JSON,
      body.room,
      caller.uid,
    );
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
    if (
      roomDoc.data()?.authMap?.[caller.uid] !== member.authorId ||
      !roomDoc.data()?.members?.includes(member.authorId) ||
      !roomDoc.data()?.members?.includes(partner.authorId) ||
      receiptData?.recipientUid !== partner.uid ||
      !receiptData ||
      receiptData.authorUid !== caller.uid ||
      (source.data()?.authorId !== member.authorId &&
        (!receiptData.sourceAuthorId || source.data()?.authorId !== receiptData.sourceAuthorId)) ||
      receiptData.cipherHash !== encryptedContentVersion(source) ||
      consent?.enabled !== true ||
      typeof consent.generation !== 'string' ||
      typeof salt !== 'string' ||
      !salt ||
      typeof cipher !== 'string' ||
      !cipher.startsWith('e2ee:v1:')
    )
      return new Response(null, { status: 403 });

    const plain = await decryptText(body.room, cipher, salt);
    const result = await runDiaryIntensityJob(
      db,
      {
        room: body.room,
        diary: body.diary,
        uid: caller.uid,
        body: plain,
        salt,
        consentGeneration: consent.generation,
        diaryVersion: encryptedContentVersion(source),
      },
      key,
    );
    return Response.json(
      { status: result },
      { status: result === 'pending' ? 202 : result === 'superseded' ? 409 : 200 },
    );
  } catch {
    return new Response(null, { status: 503 });
  }
}
