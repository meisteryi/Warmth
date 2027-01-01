/** 스플래시 첫 장면을 정지 그림으로 저장한다: node scripts/build-winter-lab.mjs 뒤에 실행 → public/winter/splash-{96,112}.webp */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIR = path.resolve('.preview-shots/winter-lab');
const server = http.createServer((q, r) => { const f = path.join(DIR, q.url === '/' ? 'index.html' : path.basename(q.url)); if (!fs.existsSync(f)) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(f)] }); fs.createReadStream(f).pipe(r); }).listen(0);
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
fs.mkdirSync('public/winter', { recursive: true });
for (const [icon, width, box] of [[96, 390, 160], [112, 800, 176]]) {
  const p = await b.newPage();
  await p.setViewport({ width, height: 844, deviceScaleFactor: 3 });
  await p.goto(`http://127.0.0.1:${server.address().port}/`);
  await p.waitForFunction(() => window.__winter?.splash, { timeout: 20000 });
  const url = await p.evaluate((box) => {
    const s = window.__winter.splash; s.playing = false; s.restart(); s.render(0.03); s.playing = false;
    const o = document.createElement('canvas'); o.width = o.height = box * 3; const c = o.getContext('2d');
    for (const cv of [...s.icon.querySelectorAll('canvas'), s.fig]) { const q = (k) => parseFloat(cv.style[k]); c.drawImage(cv, (q('left') + 20) * 3, (q('top') + 30) * 3, q('width') * 3, q('height') * 3); }
    return [s.W, o.toDataURL('image/webp', 0.92)];
  }, box);
  if (url[0] !== icon) throw new Error('icon ' + url[0]);
  fs.writeFileSync(`public/winter/splash-${icon}.webp`, Buffer.from(url[1].split(',')[1], 'base64'));
  await p.close();
}
await b.close(); server.close();
console.log(fs.readdirSync('public/winter').map((f) => f + ' ' + fs.statSync('public/winter/' + f).size).join(', '));
