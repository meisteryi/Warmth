/**
 * 겨울 프로토타입을 정적 페이지 하나로 묶는다 (Firebase · 날씨 API · 환경변수 미포함).
 *   WARMTH_ESBUILD=<esbuild 가 설치된 폴더> node scripts/build-winter-lab.mjs [출력 폴더]
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const out = path.resolve(process.argv[2] || '.preview-shots/winter-lab');
const req = createRequire(path.join(path.resolve(process.env.WARMTH_ESBUILD || root), 'package.json'));
const here = createRequire(path.join(root, 'package.json'));
const esbuild = req('esbuild');
fs.mkdirSync(out, { recursive: true });

const stub = path.join(root, 'src/preview/winter/stubs.ts');
const result = await esbuild.build({
  entryPoints: [path.join(root, 'src/preview/winter/standalone.tsx')],
  bundle: true, minify: true, format: 'iife', target: 'safari15', jsx: 'automatic',
  outfile: path.join(out, 'app.js'), metafile: true, logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  plugins: [{
    name: 'stubs',
    setup(b) {
      b.onResolve({ filter: /^(@\/lib\/(roomService|firebase|aiClient)|firebase\/.*)$/ }, () => ({ path: stub }));
    },
  }],
});
const inputs = Object.keys(result.metafile.inputs);
const leaked = inputs.filter((f) => /^src\/.*(firebase|gemini|roomService)|node_modules\/@?firebase|(^|\/)\.env/i.test(f));
if (leaked.length) throw new Error('운영 모듈이 포함됨: ' + leaked.join(', '));

const postcss = here('postcss');
const css = path.join(root, 'src/app/globals.css');
const r = await postcss([here('@tailwindcss/postcss')({ optimize: true })]).process(fs.readFileSync(css, 'utf8'), { from: css });
fs.writeFileSync(path.join(out, 'app.css'), r.css);
fs.copyFileSync('public/icon-512.png', path.join(out, 'icon-512.png'));
fs.writeFileSync(path.join(out, 'index.html'), `<!DOCTYPE html>
<html lang="ko" class="h-full overflow-hidden antialiased"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">
<title>온기 겨울 움직임 시안</title>
<meta name="claude:search" content="온기 앱의 겨울 애니메이션을 직접 조작해 보는 프로토타입. 시작 화면의 눈사람 움직임과, 홈 화면 카드 위에 눈이 예보 전날부터 당일까지 쌓이고 녹는 과정을 상황별로 재생하고 조절한다. 아이보리 종이 배경의 모바일 화면.">
<link rel="stylesheet" href="app.css"></head>
<body class="h-full overflow-hidden flex flex-col font-serif-warm bg-[#FAF7F2] text-[#2C2A29]" style="color-scheme:light"><div id="root"></div><script src="app.js"></script></body></html>
`);
for (const f of fs.readdirSync(out)) console.log(f, Math.round(fs.statSync(path.join(out, f)).size / 1024) + 'KB');
