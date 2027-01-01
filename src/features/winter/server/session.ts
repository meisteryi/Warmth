/** 겨울 API 공통: 관리자 연결과 본인 확인 (기존 authMap 구조를 그대로 쓴다) */
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { presentOf } from './store';

const NAME = 'warmth-winter';
const emulator = () => Boolean(process.env.FIRESTORE_EMULATOR_HOST) && (process.env.GCLOUD_PROJECT || 'demo-warmth').startsWith('demo-');

function adminApp(): App | null {
  const cur = getApps().find((a) => a.name === NAME);
  if (cur) return cur;
  if (emulator()) return initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-warmth' }, NAME);
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  const sa = JSON.parse(raw) as { project_id: string; client_email: string; private_key: string };
  return initializeApp({ credential: cert({ projectId: sa.project_id, clientEmail: sa.client_email, privateKey: sa.private_key.replace(/\\n/g, '\n') }), projectId: sa.project_id }, NAME);
}
export function winterDb(): Firestore | null { const a = adminApp(); return a && getFirestore(a); }

interface RoomShape { members?: string[]; authMap?: Record<string, string>; memberInfo?: Record<string, { authUid?: string }> }
export interface Session { db: Firestore; room: string; /** 내 멤버 ID */ member: string; /** 현재 방에 있는 사람 */ present: string[] }

/** 로그인한 본인이 그 방의 멤버일 때만 통과한다 */
export async function winterSession(req: Request, room: unknown): Promise<Session | 401 | 403 | 503> {
  if (typeof room !== 'string' || !/^\d{6}$/.test(room) || room === '777777') return 403;
  const app = adminApp();
  if (!app) return 503;
  const db = getFirestore(app);
  let uid = '';
  let testMember = '';
  const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  if (token) uid = await getAuth(app).verifyIdToken(token).then((t) => t.uid, () => '');
  // 에뮬레이터 앱에는 로그인 과정이 없어 테스트에서만 멤버 ID 를 직접 받는다
  else if (emulator()) testMember = req.headers.get('x-warmth-test-member') ?? '';
  if (!uid && !testMember) return 401;
  const data = (await db.collection('rooms').doc(room).get()).data() as RoomShape | undefined;
  if (!data) return 403;
  const present = [...new Set([...(data.members ?? []), ...Object.keys(data.memberInfo ?? {})])];
  const member = testMember || data.authMap?.[uid] || Object.entries(data.memberInfo ?? {}).find(([, m]) => m?.authUid === uid)?.[0] || '';
  return member && present.includes(member) ? { db, room, member, present: presentOf(data) } : 403;
}
export const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
