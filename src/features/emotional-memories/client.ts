import { auth } from '@/lib/firebase';

export const emotionalAccessEnabled =
  process.env.NEXT_PUBLIC_SENTENCE_HIGHLIGHTS === 'true' ||
  process.env.NEXT_PUBLIC_COMPLEX_EMOTION_ORBS === 'true';

export async function emotionalRequest(room: string, action: string, fields: Record<string, unknown> = {}) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw Error('UNAUTHENTICATED');
  const analysis = action === 'analyze';
  const response = await fetch('/api/emotional-memories/' + (analysis ? 'analyze/' : 'access/'), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ room, action, ...fields }),
    cache: 'no-store',
  });
  if (!response.ok) throw Error('EMOTIONAL_REQUEST_FAILED');
  if (action === 'opened' && typeof window !== 'undefined')
    window.dispatchEvent(new CustomEvent('warmth-emotional-open', { detail: { room, diary: fields.diary } }));
  return response.json();
}

let capability: {uid: string; room: string; until: number; allowed: Promise<boolean>} | undefined;

export async function canUseEmotionalRoom(room: string) {
  const uid = auth.currentUser?.uid;
  if (!emotionalAccessEnabled || !uid || !/^\d{6}$/.test(room) || room === '777777') return false;
  if (!capability || capability.room !== room || capability.uid !== uid || Date.now() >= capability.until) {
    const allowed = emotionalRequest(room,'capability').then(result => result.enabled === true).catch(() => false);
    capability = {uid, room, until:Date.now()+60_000, allowed};
  }
  return await capability.allowed && auth.currentUser?.uid === uid;
}

export async function registerSentDiary(
  room: string,
  diary: string,
  ciphertext: string,
  mission: { type: string; quizAnswer?: string | null },
) {
  if (!(await canUseEmotionalRoom(room))) return;
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify([ciphertext, mission.type, mission.quizAnswer ?? null])),
  );
  const hash = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
  await emotionalRequest(room, 'register', { diary, hash });
  if (process.env.NEXT_PUBLIC_COMPLEX_EMOTION_ORBS === 'true')
    await emotionalRequest(room, 'analyze', { diary });
}

export async function confirmDiaryMission(room: string, diary: string, proof: string) {
  const { challenge } = await emotionalRequest(room, 'begin', { diary });
  await emotionalRequest(room, 'mission', { diary, proof, nonce: challenge });
}

export async function confirmDiaryOpening(room: string, diary: string) {
  try {
    await emotionalRequest(room, 'opened', { diary });
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 3100));
    await emotionalRequest(room, 'opened', { diary });
  }
}
