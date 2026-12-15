import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { cert, initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

async function prepare() {
  // Read-only preflight for an operator with independent, per-diary confirmations.
  if (!process.argv[2] || !process.env.FIREBASE_SERVICE_ACCOUNT_JSON)
    throw Error('Review file and server credentials required');
  const review = JSON.parse(await readFile(process.argv[2], 'utf8'));
  const { room, members, reviewed, projectId } = review;
  const account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (
    projectId !== account.project_id ||
    !/^\d{6}$/.test(room) ||
    room === '777777' ||
    members.length !== 2 ||
    members[0].uid === members[1].uid ||
    members[0].authorId === members[1].authorId ||
    !Array.isArray(reviewed) ||
    new Set(reviewed.map((row) => row.diary)).size !== reviewed.length
  )
    throw Error('Invalid review');
  const app = initializeApp({ credential: cert(account) });
  try {
    const root = getFirestore(app).collection('rooms').doc(room);
    const roomData = (await root.get()).data();
    for (const member of members) {
      const user = await getAuth(app).getUser(member.uid);
      if (user.disabled || !roomData?.members?.includes(member.authorId))
        throw Error('Account or membership unavailable');
    }
    const records = [];
    for (const row of reviewed) {
      if (
        !/^[A-Za-z0-9_-]{1,100}$/.test(row.diary) ||
        !members.some((m) => m.authorId === row.authorId) ||
        typeof row.opened !== 'boolean'
      )
        throw Error('Invalid reviewed record');
      const d = (await root.collection('diaries').doc(row.diary).get()).data();
      if (
        !d ||
        d.diaryId !== row.diary ||
        d.authorId !== row.authorId ||
        !d.content?.startsWith('e2ee:v1:') ||
        (row.opened && !d.isWaxBroken)
      )
        throw Error('Reviewed record differs from stored record');
      records.push({ ...row, cipherHash: createHash('sha256').update(d.content).digest('hex') });
    }
    await writeFile(
      '.env.emotional-binding.local',
      'EMOTIONAL_MEMORIES_BINDING_JSON=' +
        JSON.stringify({
          room,
          members: members.map(({ uid, authorId }) => ({ uid, authorId })),
          reviewed: records.map(({ diary, authorId, opened, cipherHash }) => ({
            diary,
            authorId,
            opened,
            cipherHash,
          })),
        }) +
        '\n',
      { flag: 'wx', mode: 0o600 },
    );
    console.log('Created ignored server configuration for', records.length, 'reviewed records.');
  } finally {
    await deleteApp(app);
  }
}
prepare().catch(() => {
  console.error('Binding preparation failed. Verify the review, project, credentials, and output path.');
  process.exitCode = 1;
});
