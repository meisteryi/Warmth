import { randomUUID } from 'node:crypto';
import { authenticatedDatabase } from '@/features/emotional-memories/auth.server';
import { confirmOpening, registerDiary, trustedBinding } from '@/features/emotional-memories/receipts.server';

export async function POST(request: Request) {
  if (process.env.EMOTIONAL_MEMORIES_ACCESS !== 'true') return new Response(null, { status: 404 });
  try {
    const session = await authenticatedDatabase(request);
    if (!session) return new Response(null, { status: 401 });
    const text = await request.text();
    if (text.length > 4096) return new Response(null, { status: 413 });
    const body = JSON.parse(text);
    const { db, caller } = session;
    const { member, partner, reviewed } = trustedBinding(
      process.env.EMOTIONAL_MEMORIES_BINDING_JSON,
      body.room,
      caller.uid,
    );
    const room = db.collection('rooms').doc(body.room);
    const roomData = (await room.get()).data();
    const members = roomData?.members;
    if (roomData?.authMap?.[caller.uid] !== member.authorId || !Array.isArray(members) || !members.includes(member.authorId) || !members.includes(partner.authorId)) {
      return new Response(null,{status:403});
    }
    if (body.action === 'capability') return Response.json({enabled:true}, {headers:{'Cache-Control':'private, no-store'}});
    const pref = room.collection('emotionalConsent').doc(caller.uid);
    if (body.action === 'consentStatus') {
      const snap = await pref.get();
      return Response.json(
        { enabled: snap.data()?.enabled === true },
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    }
    if (body.action === 'consent' && typeof body.enabled === 'boolean') {
      await db.runTransaction(async (tx) => {
        const current = await tx.get(pref);
        if (current.data()?.enabled !== body.enabled)
          tx.set(pref, { enabled: body.enabled, generation: randomUUID() });
      });
    } else if (body.action === 'history') {
      const allIds = reviewed.filter((r) => r.authorId === member.authorId).map((r) => r.diary);
      if (allIds.length === 0) {
        return Response.json({ diaries: [], total: 0, alreadyCompleted: 0 });
      }
      const outputRefs = allIds.map((id) =>
        room.collection('emotionalAccess').doc(id).collection('emotions').doc('current'),
      );
      const outputSnaps = await db.getAll(...outputRefs);
      const pendingIds: string[] = [];
      let alreadyCompleted = 0;
      allIds.forEach((id, idx) => {
        if (outputSnaps[idx]?.exists) {
          alreadyCompleted++;
        } else {
          pendingIds.push(id);
        }
      });
      return Response.json({
        diaries: pendingIds,
        total: allIds.length,
        alreadyCompleted,
      });
    } else {
      if (typeof body.diary !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(body.diary))
        return new Response(null, { status: 400 });
      if (body.action === 'prepare') {
        const approved = reviewed.find((row) => row.diary === body.diary && row.opened === true);
        if (approved) {
          const owner = [member, partner].find((m) => m.authorId === approved.authorId);
          if (!owner) return new Response(null, { status: 403 });
          await registerDiary(db, body.room, body.diary, owner.uid, '', true);
        }
      } else if (body.action === 'register' || body.action === 'historical') {
        await registerDiary(db, body.room, body.diary, caller.uid, body.hash, body.action === 'historical');
      } else if (body.action === 'begin' || body.action === 'mission' || body.action === 'opened') {
        const challenge = await confirmOpening(
          db,
          body.room,
          body.diary,
          caller.uid,
          body.action,
          body.proof,
          body.nonce,
        );
        if (challenge) return Response.json({ challenge });
      } else return new Response(null, { status: 400 });
    }
    return Response.json({ ok: true });
  } catch {
    return new Response(null, { status: 403 });
  }
}
