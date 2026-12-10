/**
 * [프리뷰 전용] 외부 터널용 허용 목록 프록시
 *
 * Cloudflare Quick Tunnel 등으로 로컬 개발 서버를 외부에 열 때, 프리뷰에 필요한 경로만 통과시키고
 * 나머지(특히 /api/gemini, /api/push 등 실제 외부 서비스를 호출하는 API)는 404로 차단한다.
 *
 *   외부(HTTPS 터널) → 이 프록시(기본 :3001) → Next 개발 서버(기본 :3000)
 *
 * 사용법:
 *   node scripts/preview-tunnel-proxy.mjs
 *   cloudflared tunnel --url http://localhost:3001
 *
 * 환경 변수: PROXY_PORT (기본 3001), TARGET_PORT (기본 3000)
 * 운영 코드·빌드에는 포함되지 않는 로컬 도구다.
 */
import http from 'http';
import net from 'net';

const PROXY_PORT = Number(process.env.PROXY_PORT || 3001);
const TARGET_HOST = process.env.TARGET_HOST || 'localhost';
const TARGET_PORT = Number(process.env.TARGET_PORT || 3000);

/** 프리뷰 화면에 필요한 경로만 허용 */
const ALLOW = [
  // 프리뷰 페이지 (PREVIEW_PATHS 로 지정, 기본: 오늘의 질문 · 감사일기)
  ...(process.env.PREVIEW_PATHS || 'daily-discovery,weekly-gratitude')
    .split(',')
    .map((p) => new RegExp(`^/preview/${p.trim().replace(/[^a-z0-9-]/gi, '')}/?$`)),
  /^\/_next\//, // 번들·폰트·이미지·HMR
  /^\/__nextjs_[a-z_-]+$/, // 개발 오버레이(에러 스택 표시)
  /^\/(favicon\.ico|favicon-(16x16|32x32)\.png|apple-touch-icon\.png|icon(-192|-512)?\.png|manifest\.json)$/,
];
/** POST 등 쓰기 요청은 개발 오버레이에만 허용 (API 라우트 호출 불가) */
const ALLOW_WRITE = [/^\/__nextjs_[a-z_-]+$/];

/** 경로 정규화 (../ · 인코딩 우회 차단). 판정 불가하면 null */
function normalizePath(rawUrl) {
  try {
    const u = new URL(rawUrl, 'http://proxy.local');
    const decoded = decodeURIComponent(u.pathname);
    if (decoded.includes('..') || decoded.includes('\\') || /%2f|%5c/i.test(u.pathname)) return null;
    return { pathname: u.pathname, forward: u.pathname + u.search };
  } catch {
    return null;
  }
}

function isAllowed(method, pathname) {
  const list = method === 'GET' || method === 'HEAD' || method === 'OPTIONS' ? ALLOW : ALLOW_WRITE;
  return list.some((re) => re.test(pathname));
}

function deny(res, pathname) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end('Not available in the Warmth preview tunnel.');
  console.log(`[blocked] ${pathname}`);
}

const server = http.createServer((req, res) => {
  const p = normalizePath(req.url || '/');
  if (!p || !isAllowed(req.method || 'GET', p.pathname)) return deny(res, req.url);

  const upstream = http.request(
    { host: TARGET_HOST, port: TARGET_PORT, method: req.method, path: p.forward, headers: req.headers },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    }
  );
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Preview server is not running.');
  });
  req.pipe(upstream);
});

// HMR 웹소켓 (/_next/webpack-hmr 등)만 통과
server.on('upgrade', (req, socket, head) => {
  const p = normalizePath(req.url || '/');
  if (!p || !/^\/_next\//.test(p.pathname)) {
    socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
    return;
  }
  const upstream = net.connect(TARGET_PORT, TARGET_HOST, () => {
    const headerLines = [];
    for (let i = 0; i < req.rawHeaders.length; i += 2) headerLines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    upstream.write(`${req.method} ${p.forward} HTTP/1.1\r\n${headerLines.join('\r\n')}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
});

server.listen(PROXY_PORT, '127.0.0.1', () => {
  console.log(`Warmth preview tunnel proxy: http://127.0.0.1:${PROXY_PORT} → http://${TARGET_HOST}:${TARGET_PORT} (allow-list)`);
});
