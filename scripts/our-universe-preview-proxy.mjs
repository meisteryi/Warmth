#!/usr/bin/env node
/**
 * '우리의 우주' 프리뷰 전용 허용 목록 프록시 (feature/our-universe 브랜치 전용, 운영 미사용)
 *
 * 외부 임시 터널(cloudflared quick tunnel)은 이 프록시만 바라본다.
 * 프록시는 아래 경로만 로컬 프리뷰 서버로 전달하고 나머지는 모두 404 로 막는다.
 *   - /preview/our-universe/            (프리뷰 페이지, RSC 요청 포함)
 *   - /our-universe/**                  (이 프리뷰의 모델·썸네일 정적 파일)
 *   - /_next/static/**                  (페이지 실행에 필요한 번들)
 *   - /favicon.ico, /manifest.json, 아이콘 PNG
 * 막는 것: /api/** (운영 API), 다른 프리뷰(/preview/daily-discovery 등), 앱 본 화면, 웹소켓, GET/HEAD 외 메서드.
 *
 * 사용법: node scripts/our-universe-preview-proxy.mjs [listenPort=3418] [upstreamPort=3419]
 */
import http from 'node:http';

const LISTEN = Number(process.argv[2] || 3418);
const UPSTREAM = Number(process.argv[3] || 3419);
const ENTRY = '/preview/our-universe/';

const ALLOW = [
  /^\/preview\/our-universe\/?$/,
  /^\/our-universe\/[A-Za-z0-9_\-./]+$/,
  /^\/_next\/static\/[A-Za-z0-9_\-./~%]+$/,
  /^\/(favicon\.ico|favicon-32x32\.png|icon-192\.png|apple-touch-icon\.png|manifest\.json)$/,
];

export function isAllowed(method, rawUrl) {
  if (method !== 'GET' && method !== 'HEAD') return false;
  let u;
  try {
    u = new URL(rawUrl, 'http://x');
  } catch {
    return false;
  }
  const p = decodeURIComponent(u.pathname);
  if (p.includes('..') || p.includes('\\')) return false;
  return ALLOW.some((re) => re.test(p));
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (url === '/' || url === '') {
    res.writeHead(302, { Location: ENTRY, 'X-Robots-Tag': 'noindex, nofollow' });
    return res.end();
  }
  if (!isAllowed(req.method || 'GET', url)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' });
    return res.end('not available in this preview');
  }
  // 쿠키·인증 헤더는 넘기지 않는다
  const headers = { ...req.headers, host: `127.0.0.1:${UPSTREAM}` };
  delete headers.cookie;
  delete headers.authorization;
  const up = http.request({ host: '127.0.0.1', port: UPSTREAM, method: req.method, path: url, headers }, (ur) => {
    const h = { ...ur.headers, 'x-robots-tag': 'noindex, nofollow' };
    delete h['set-cookie'];
    res.writeHead(ur.statusCode || 502, h);
    ur.pipe(res);
  });
  up.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('preview server unavailable');
  });
  req.pipe(up);
});
// 웹소켓 업그레이드(HMR 등)는 받지 않는다
server.on('upgrade', (_req, socket) => socket.destroy());

// 테스트에서 isAllowed 만 가져다 쓸 때는 OU_PROXY_NO_LISTEN=1
if (!process.env.OU_PROXY_NO_LISTEN) {
  server.listen(LISTEN, '127.0.0.1', () => console.log(`our-universe proxy :${LISTEN} → :${UPSTREAM} (allow-list only)`));
}
