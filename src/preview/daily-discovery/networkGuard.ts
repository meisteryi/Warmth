/**
 * [프리뷰 전용] 외부 서비스 호출 차단기
 *
 * 프리뷰에서 재사용하는 기존 컴포넌트(HomeView의 추천 글감, MissionModal의 유연 채점 등)는
 * 내부적으로 Gemini/푸시/Firebase 엔드포인트를 호출할 수 있다.
 * 프리뷰에서는 이 호출들을 네트워크로 내보내지 않고 즉시 실패시켜, 각 컴포넌트의 오프라인 폴백이 동작하게 한다.
 */

const BLOCKED_PATTERNS: RegExp[] = [
  /\/api\/gemini/i,
  /\/api\/push/i,
  /generativelanguage\.googleapis\.com/i,
  /firestore\.googleapis\.com/i,
  /firebasestorage\.googleapis\.com/i,
  /identitytoolkit\.googleapis\.com/i,
  /securetoken\.googleapis\.com/i,
  /firebaseinstallations\.googleapis\.com/i,
  /firebase(app)?\.com/i,
];

type Listener = (count: number, lastUrl: string) => void;

let installed = false;
let blockedCount = 0;
const listeners = new Set<Listener>();

function isBlocked(url: string): boolean {
  return BLOCKED_PATTERNS.some((re) => re.test(url));
}

function notify(url: string) {
  blockedCount += 1;
  console.info(`[Warmth Preview] 외부 호출 차단: ${url}`);
  listeners.forEach((l) => l(blockedCount, url));
}

export function installPreviewNetworkGuard() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (isBlocked(url)) {
      notify(url);
      return Promise.reject(new TypeError('[Warmth Preview] 프리뷰에서는 외부 서비스 호출이 차단됩니다.'));
    }
    return originalFetch(input, init);
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function patchedOpen(
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    const href = typeof url === 'string' ? url : url.href;
    if (isBlocked(href)) {
      notify(href);
      throw new TypeError('[Warmth Preview] 프리뷰에서는 외부 서비스 호출이 차단됩니다.');
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (originalOpen as any).call(this, method, url, ...rest);
  } as typeof XMLHttpRequest.prototype.open;
}

export function subscribeBlockedCalls(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getBlockedCallCount() {
  return blockedCount;
}
