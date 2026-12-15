import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createGzip } from 'node:zlib';
import { extname, join } from 'node:path';

const root = new URL('../.next-emotional-preview/project/out/', import.meta.url);
const route = '/preview/emotional-memories/';
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/manifest+json',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2',
};
const publicFiles = new Set([
  route + 'manifest.json', '/favicon.ico', '/favicon-32x32.png', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png',
]);
const policy = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com", "connect-src 'self'", "img-src 'self' data: blob:",
  "worker-src 'self' blob:", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'none'",
].join('; ');

http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', policy);
  res.setHeader('Cache-Control', 'no-store');
  const pathname = req.url?.split('?')[0] ?? '';
  const asset = /^\/_next\/static\/(?:[\w.-]+\/)*[\w.-]+\.(?:css|js|woff2)$/.test(pathname) &&
    !pathname.split('/').some((p) => p === '.' || p === '..');
  const safe = (req.method === 'GET' || req.method === 'HEAD') && (pathname === route || asset || publicFiles.has(pathname));
  if (!safe) {
    res.writeHead(404).end();
    return;
  }
  const file = new URL(pathname === route ? join('preview', 'emotional-memories', 'index.html').replaceAll('\\', '/') : pathname.slice(1), root);
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error();
    const type = extname(file.pathname);
    const gzip = ['.html', '.css', '.js', '.json'].includes(type) && req.headers['accept-encoding']?.split(',').some((encoding) => encoding.trim() === 'gzip');
    res.writeHead(200, {
      'Content-Type': contentTypes[type],
      Vary: 'Accept-Encoding',
      ...(gzip ? { 'Content-Encoding': 'gzip' } : { 'Content-Length': info.size }),
    });
    if (req.method === 'HEAD') return res.end();
    const stream = createReadStream(file).on('error', () => res.destroy());
    if (gzip) stream.pipe(createGzip()).on('error', () => res.destroy()).pipe(res);
    else stream.pipe(res);
  } catch {
    res.writeHead(404).end();
  }
}).listen(3199, '127.0.0.1', () => console.log('http://127.0.0.1:3199' + route));
