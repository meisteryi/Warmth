import { NextResponse } from 'next/server';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export const runtime = 'nodejs';

function isAllowedOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (host === 'warmth-swart.vercel.app' || host.endsWith('.vercel.app')) return true;
    if (host === 'localhost' || host === '127.0.0.1') return true;
    if (parsed.protocol === 'capacitor:' || parsed.protocol === 'ionic:') return true;
    return false;
  } catch {
    return false;
  }
}

function getAdminApp(): App | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  const existing = getApps().find((a) => a.name === 'warmth-auth-lookup');
  if (existing) return existing;
  const sa = JSON.parse(raw) as { project_id: string; client_email: string; private_key: string };
  return initializeApp(
    {
      credential: cert({
        projectId: sa.project_id,
        clientEmail: sa.client_email,
        privateKey: sa.private_key.replace(/\\n/g, '\n'),
      }),
      projectId: sa.project_id,
    },
    'warmth-auth-lookup'
  );
}

interface RoomDocShape {
  roomCode?: string;
  status?: string;
  authMap?: Record<string, string>;
  memberInfo?: Record<
    string,
    {
      nickname?: string;
      role?: 'CREATOR' | 'PARTNER';
      authUid?: string;
    }
  >;
  updatedAt?: { toMillis?: () => number };
  matchedAt?: string;
}

/**
 * POST /api/auth/my-room/
 * Google 로그인된 사용자의 Firebase ID Token을 서버에서 검증한 뒤,
 * 본인의 UID가 연결된(authMap 또는 memberInfo.authUid) 온기 방 메타정보만 반환한다.
 * (rooms 컬렉션 list 권한을 클라이언트에 열지 않고도 브라우저/기기 변경 시 자동 재연결 지원)
 */
export async function POST(req: Request) {
  try {
    if (!isAllowedOrigin(req)) {
      return NextResponse.json({ error: 'forbidden-origin' }, { status: 403 });
    }

    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      return NextResponse.json({ error: 'missing-token' }, { status: 401 });
    }

    const adminApp = getAdminApp();
    if (!adminApp) {
      return NextResponse.json({ error: 'admin-not-configured' }, { status: 503 });
    }

    let decodedUid = '';
    try {
      const decoded = await getAuth(adminApp).verifyIdToken(idToken);
      decodedUid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'invalid-token' }, { status: 401 });
    }

    const db = getFirestore(adminApp);
    const snap = await db.collection('rooms').get();

    const matches: {
      roomCode: string;
      memberUid: string;
      userName: string;
      partnerName: string;
      role: 'CREATOR' | 'PARTNER';
      score: number;
    }[] = [];

    for (const docSnap of snap.docs) {
      if (docSnap.id === '777777') continue;
      const room = docSnap.data() as RoomDocShape;
      const memberInfo = room.memberInfo || {};

      let myMemberUid: string | undefined = room.authMap?.[decodedUid];
      if (!myMemberUid) {
        const entry = Object.entries(memberInfo).find(([, info]) => info?.authUid === decodedUid);
        if (entry) myMemberUid = entry[0];
      }
      if (!myMemberUid || !memberInfo[myMemberUid]) continue;

      const myInfo = memberInfo[myMemberUid];
      const partnerEntry = Object.entries(memberInfo).find(([uid]) => uid !== myMemberUid);
      const partnerName = partnerEntry?.[1]?.nickname || '상대방';
      const updatedMs =
        typeof room.updatedAt?.toMillis === 'function'
          ? room.updatedAt.toMillis()
          : room.matchedAt
          ? Date.parse(room.matchedAt) || 0
          : 0;

      matches.push({
        roomCode: room.roomCode || docSnap.id,
        memberUid: myMemberUid,
        userName: myInfo.nickname || '나',
        partnerName,
        role: myInfo.role === 'PARTNER' ? 'PARTNER' : 'CREATOR',
        score: (room.status === 'MATCHED' ? 1e15 : 0) + updatedMs,
      });
    }

    if (matches.length === 0) {
      return NextResponse.json({ found: false }, { headers: { 'Cache-Control': 'no-store' } });
    }

    matches.sort((a, b) => b.score - a.score);
    const best = matches[0];
    return NextResponse.json(
      {
        found: true,
        roomCode: best.roomCode,
        memberUid: best.memberUid,
        userName: best.userName,
        partnerName: best.partnerName,
        role: best.role,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[api/auth/my-room] error:', err);
    return NextResponse.json({ error: 'lookup-failed' }, { status: 500 });
  }
}
