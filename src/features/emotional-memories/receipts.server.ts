import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { decryptText } from '@/lib/crypto';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
type Member = { uid: string; authorId: string };
type Reviewed = {
  diary: string;
  cipherHash: string;
  authorId: string;
  sourceAuthorId?: string;
  opened: boolean;
};
type Binding = { room: string; members: Member[]; reviewed: Reviewed[] };

/** Operator-confirmed deployment configuration. Never derive identity from mutable room metadata. */
export function trustedBinding(raw: string | undefined, room: string, uid: string) {
  if (!raw || typeof room !== 'string' || !/^\d{6}$/.test(room) || room === '777777') throw Error('denied');
  const b: Binding = JSON.parse(raw);
  if (
    b.room !== room ||
    !Array.isArray(b.members) ||
    b.members.length !== 2 ||
    !b.members.every(
      (m) => typeof m.uid === 'string' && m.uid.length && typeof m.authorId === 'string' && m.authorId.length,
    ) ||
    b.members[0].uid === b.members[1].uid ||
    b.members[0].authorId === b.members[1].authorId ||
    !Array.isArray(b.reviewed)
  )
    throw Error('denied');
  const member = b.members.find((m) => m.uid === uid);
  if (!member) throw Error('denied');
  return { member, partner: b.members.find((m) => m !== member)!, reviewed: b.reviewed };
}

export async function registerDiary(
  db: Firestore,
  room: string,
  diary: string,
  uid: string,
  expectedHash: string,
  legacy: boolean,
) {
  const { member, partner, reviewed } = trustedBinding(
    process.env.EMOTIONAL_MEMORIES_BINDING_JSON,
    room,
    uid,
  );
  const root = db.collection('rooms').doc(room);
  const receipt = root.collection('emotionalAccess').doc(diary);
  await db.runTransaction(async (tx) => {
    const [r, source, prior] = await tx.getAll(root, root.collection('diaries').doc(diary), receipt);
    const d = source.data(),
      salt = r.data()?.roomSalt;
    if (
      !d ||
      d.diaryId !== diary ||
      !r.data()?.members?.includes(member.authorId) ||
      !r.data()?.members?.includes(partner.authorId) ||
      typeof salt !== 'string' ||
      !salt ||
      typeof d.content !== 'string' ||
      !d.content.startsWith('e2ee:v1:')
    )
      throw Error('denied');
    const cipherHash = digest(d.content);
    const historical = reviewed.find(
      (entry) =>
        entry.diary === diary && entry.authorId === member.authorId && entry.cipherHash === cipherHash,
    );
    const expectedSourceAuthorId =
      legacy && historical?.sourceAuthorId ? historical.sourceAuthorId : member.authorId;
    if (d.authorId !== expectedSourceAuthorId) throw Error('denied');
    const sendHash = digest(JSON.stringify([d.content, d.mission?.type, d.mission?.quizAnswer ?? null]));
    if (legacy ? !historical : expectedHash !== sendHash) throw Error('denied');
    if (
      !legacy &&
      !prior.exists &&
      (!source.createTime || Date.now() - source.createTime.toMillis() > 120000 || d.isWaxBroken !== false)
    )
      throw Error('denied');
    if (prior.exists) {
      if (prior.data()?.cipherHash !== cipherHash || prior.data()?.authorUid !== uid) throw Error('denied');
      if (legacy && historical?.opened === true && d.isWaxBroken === true && !prior.data()?.opened) {
        tx.update(receipt, { opened: true, legacyUnverified: false });
      }
      return;
    }
    const plain = await decryptText(room, d.content, salt);
    if (!plain || plain.startsWith('[🔒') || plain === d.content) throw Error('denied');
    tx.create(receipt, {
      authorUid: uid,
      recipientUid: partner.uid,
      cipherHash,
      sourceCipher: d.content,
      authorId: member.authorId,
      sourceAuthorId: d.authorId,
      recipientId: partner.authorId,
      contentVersion: digest(plain),
      legacyUnverified: legacy && !historical?.opened,
      opened: legacy && historical?.opened === true && d.isWaxBroken === true,
      missionType: d.mission?.type ?? '',
      answerCipher: d.mission?.quizAnswer ?? null,
      createdAt: new Date(),
    });
  });
}

export async function confirmOpening(
  db: Firestore,
  room: string,
  diary: string,
  uid: string,
  phase: string,
  proof: unknown,
  nonce?: string,
) {
  const { member, partner } = trustedBinding(process.env.EMOTIONAL_MEMORIES_BINDING_JSON, room, uid);
  const root = db.collection('rooms').doc(room);
  const ref = root.collection('emotionalAccess').doc(diary);
  return db.runTransaction(async (tx) => {
    const [source, receipt, roomDoc] = await tx.getAll(root.collection('diaries').doc(diary), ref, root);
    const d = source.data(),
      r = receipt.data(),
      salt = roomDoc.data()?.roomSalt;
    if (
      !d ||
      !r ||
      r.recipientUid !== member.uid ||
      r.authorUid !== partner.uid ||
      d.authorId !== partner.authorId ||
      !roomDoc.data()?.members?.includes(member.authorId) ||
      !roomDoc.data()?.members?.includes(partner.authorId) ||
      typeof d.content !== 'string' ||
      digest(d.content) !== r.cipherHash ||
      !salt
    )
      throw Error('denied');
    if (r.opened) return;
    if (phase === 'begin') {
      if (r.legacyUnverified === true) throw Error('denied');
      if (r.challengeUntil?.toMillis() > Date.now()) return r.challenge as string;
      const challenge = randomUUID();
      tx.update(ref, { challenge, challengeUntil: new Date(Date.now() + 30 * 60_000) });
      return challenge;
    }
    if (phase === 'mission') {
      if (!nonce || r.challenge !== nonce || !(r.challengeUntil?.toMillis() >= Date.now()))
        throw Error('denied');
      const answer = r.answerCipher ? await decryptText(room, r.answerCipher, salt) : '';
      if (answer.startsWith('[🔒')) throw Error('denied');
      if (r.missionType === 'TELEPATHY') {
        if (proof !== (answer === 'B' ? 'B' : 'A')) throw Error('denied');
      } else if (['QUIZ', 'TEXT'].includes(r.missionType)) {
        const normalize = (value: string) => value.trim().replace(/\s+/g, '').toLowerCase();
        if (typeof proof !== 'string' || normalize(proof) !== normalize(answer || '너랑 통화할 때'))
          throw Error('denied');
      } else if (proof !== 'assisted' && !validPuzzle(r.missionType, proof)) throw Error('denied');
      if (!r.missionAt) tx.update(ref, { missionAt: new Date() });
      return;
    }
    if (!d.isWaxBroken || !d.mission?.isPassed || !r.missionAt || Date.now() - r.missionAt.toMillis() < 3000)
      throw Error('denied');
    tx.update(ref, { opened: true });
  });
}

function validPuzzle(type: string, proof: unknown) {
  if (typeof proof !== 'string' || proof.length > 3500) return false;
  const value = JSON.parse(proof);
  if (type === 'PUZZLE_STAMP') {
    return (
      Array.isArray(value) &&
      value.length === 4 &&
      new Set(value.map((p) => p.piece)).size === 4 &&
      value.every(
        (p) =>
          Number.isInteger(p.piece) &&
          p.piece >= 0 &&
          p.piece < 4 &&
          Number.isFinite(p.distance) &&
          p.distance >= 0 &&
          p.distance < 55 &&
          Number.isInteger(p.rotation) &&
          p.rotation % 360 === 0,
      )
    );
  }
  const { tiles, moves } = value;
  if (
    !Array.isArray(tiles) ||
    tiles.length !== 9 ||
    new Set(tiles).size !== 9 ||
    !tiles.every((v) => Number.isInteger(v) && v >= 0 && v < 9) ||
    !Array.isArray(moves) ||
    !moves.length
  )
    return false;
  for (const next of moves) {
    const empty = tiles.indexOf(8);
    if (
      !Number.isInteger(next) ||
      next < 0 ||
      next > 8 ||
      Math.abs(Math.floor(next / 3) - Math.floor(empty / 3)) + Math.abs((next % 3) - (empty % 3)) !== 1
    )
      return false;
    [tiles[next], tiles[empty]] = [tiles[empty], tiles[next]];
  }
  return tiles.every((v, i) => i === v);
}
