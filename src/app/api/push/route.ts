import { NextResponse } from 'next/server';
import webpush from 'web-push';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

export const runtime = 'nodejs';

const ALLOWED_PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'push.apple.com',
  'notify.windows.com',
];

function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_PUSH_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
  } catch {
    return false;
  }
}

function isAllowedOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // 네이티브/동일 출처 서버 호출 허용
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

function getAdminAppIfConfigured(): App | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  const existing = getApps().find((a) => a.name === 'warmth-push-verify');
  if (existing) return existing;
  try {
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
      'warmth-push-verify'
    );
  } catch (err) {
    console.warn('[WebPush] Admin init skipped:', err);
    return null;
  }
}

async function isRegisteredRoomEndpoint(roomCode: string, endpoint: string): Promise<boolean> {
  if (!/^[0-9]{6}$/.test(roomCode)) return false;
  const adminApp = getAdminAppIfConfigured();
  if (!adminApp) return true; // 로컬 개발(Admin 키 미설정) 시에만 통과
  try {
    const db = getFirestore(adminApp);
    const snap = await db.collection('rooms').doc(roomCode).get();
    if (!snap.exists) return false;
    const data = snap.data() as {
      memberInfo?: Record<string, { pushSubscription?: string | { endpoint?: string } }>;
    };
    const members = Object.values(data.memberInfo || {});
    for (const member of members) {
      if (!member?.pushSubscription) continue;
      try {
        const sub =
          typeof member.pushSubscription === 'string'
            ? (JSON.parse(member.pushSubscription) as { endpoint?: string })
            : member.pushSubscription;
        if (sub?.endpoint === endpoint) return true;
      } catch {
        // ignore malformed entry
      }
    }
    return false;
  } catch (err) {
    console.warn('[WebPush] Room endpoint verification error:', err);
    return false;
  }
}

function getVapidConfig() {
  const publicKey = (
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    process.env.VAPID_PUBLIC_KEY ||
    ''
  ).trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (
    process.env.VAPID_SUBJECT ||
    'mailto:yjh020701@gmail.com'
  ).trim();

  return { publicKey, privateKey, subject };
}

let isVapidConfigured = false;

function ensureVapidConfigured(): boolean {
  if (isVapidConfigured) return true;

  const { publicKey, privateKey, subject } = getVapidConfig();
  if (!publicKey || !privateKey) {
    console.warn('[WebPush] VAPID keys missing in runtime env. hasPublicKey:', Boolean(publicKey), 'hasPrivateKey:', Boolean(privateKey));
    return false;
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    isVapidConfigured = true;
    return true;
  } catch (err) {
    console.error('[WebPush] Failed to configure VAPID details:', err);
    return false;
  }
}

// 1. GET /api/push: 클라이언트가 VAPID Public Key를 동적으로 획득 (Vercel 환경변수 접두어 누락 대응)
export async function GET() {
  const { publicKey, privateKey } = getVapidConfig();
  const configured = Boolean(publicKey && privateKey);

  return NextResponse.json(
    {
      configured,
      publicKey: publicKey || '',
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );
}

// 2. POST /api/push: 웹 푸시 발송 (Origin · 공식 Push 도메인 · 등록된 방 멤버 구독 검증으로 오픈 릴레이 차단)
export async function POST(req: Request) {
  try {
    if (!isAllowedOrigin(req)) {
      return NextResponse.json({ error: '허용되지 않은 요청 출처입니다.' }, { status: 403 });
    }

    const configured = ensureVapidConfigured();
    if (!configured) {
      const { publicKey, privateKey } = getVapidConfig();
      return NextResponse.json(
        {
          error: '서버에 Web Push VAPID 키가 올바르게 설정되지 않았습니다.',
          details: {
            hasPublicKey: Boolean(publicKey),
            hasPrivateKey: Boolean(privateKey),
          },
        },
        { status: 500 }
      );
    }

    const { subscription, title, body, icon, url, tag, roomCode } = await req.json();

    if (!subscription || typeof subscription.endpoint !== 'string' || !isAllowedPushEndpoint(subscription.endpoint)) {
      return NextResponse.json(
        { error: '유효한 Web Push 구독 정보(subscription)가 필요합니다.' },
        { status: 400 }
      );
    }

    // 운영 환경(FIREBASE_SERVICE_ACCOUNT_JSON 설정됨)에서는 실제 방 멤버의 등록된 구독 endpoint만 발송 허용
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      const cleanCode = typeof roomCode === 'string' ? roomCode.trim() : '';
      const verified = await isRegisteredRoomEndpoint(cleanCode, subscription.endpoint);
      if (!verified) {
        return NextResponse.json(
          { error: '등록된 방 멤버의 구독 정보가 아닙니다.' },
          { status: 403 }
        );
      }
    }

    const safeTitle = String(title || '온기 (Warmth)').slice(0, 120);
    const safeBody = String(body || '둘만의 일기장에 새로운 소식이 도착했습니다.').slice(0, 300);
    const safeUrl = typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? url.slice(0, 200) : '/';
    const safeTag = typeof tag === 'string' ? tag.slice(0, 80) : 'warmth-notification';

    const payload = JSON.stringify({
      title: safeTitle,
      body: safeBody,
      icon: typeof icon === 'string' && icon.startsWith('/') ? icon : '/icon-192.png',
      badge: '/icon-192.png',
      tag: safeTag,
      url: safeUrl,
    });

    await webpush.sendNotification(subscription, payload);

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error('[WebPush] 발송 에러:', error);
    const pushError = error as { statusCode?: number; message?: string };
    if (pushError?.statusCode === 410 || pushError?.statusCode === 404) {
      return NextResponse.json(
        { error: '구독이 만료되었거나 취소되었습니다.', expired: true },
        { status: pushError.statusCode }
      );
    }
    return NextResponse.json(
      { error: pushError?.message || '푸시 알림 전송에 실패했습니다.' },
      { status: 500 }
    );
  }
}
