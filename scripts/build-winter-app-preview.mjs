/**
 * 검수용: 실제 앱 화면(src/app/page.tsx)을 메모리 안의 가상 데이터로 묶은 정적 페이지.
 * Firebase · AI · 서버 · 인증키를 포함하지 않는다. 기상청 예보는 묶는 시점의 판정 결과(날짜별 눈 여부)만 담는다.
 *   KMA_SERVICE_KEY=… WARMTH_ESBUILD=<esbuild 폴더> node scripts/build-winter-app-preview.mjs [출력 폴더]
 *   키가 없으면 이전에 받아 둔 결과(actual.json)를 다시 쓴다.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { createJiti } from 'jiti';

const root = process.cwd();
const out = path.resolve(process.argv[2] || '.preview-shots/winter-app');
const req = createRequire(path.join(path.resolve(process.env.WARMTH_ESBUILD || root), 'package.json'));
const here = createRequire(path.join(root, 'package.json'));
fs.mkdirSync(out, { recursive: true });
const snapFile = path.join(root, '.preview-shots/actual.json');

// ── 실제 예보 (전국 대표 지점, 지점당 1회 호출)
const WANT = ['서울특별시 중구 소공동', '서울특별시 마포구 대흥동', '경기도 수원시 팔달구', '인천광역시 남동구', '강원특별자치도 춘천시', '강원특별자치도 강릉시', '강원특별자치도 평창군 대관령면', '충청북도 청주시 상당구', '대전광역시 중구', '충청남도 서산시', '전북특별자치도 전주시 완산구', '전북특별자치도 군산시', '전남광주통합특별시 동구', '전남광주통합특별시 목포시', '대구광역시 중구', '부산광역시 해운대구', '울산광역시 중구', '경상북도 울릉군', '제주특별자치도 제주시', '제주특별자치도 서귀포시'];
if (process.env.KMA_SERVICE_KEY) {
  const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });
  const load = (f) => jiti.import(path.join(root, 'src/features/winter', f));
  const [K, R] = [await load('server/kma.ts'), await load('regions.ts')];
  const all = JSON.parse(fs.readFileSync(path.join(root, 'src/features/winter/data/regions.json'), 'utf8')).map(R.toRegion);
  const now = Date.now();
  const base = K.forecastBase(now);
  const today = K.kstStamp(now).slice(0, 8);
  const places = [];
  const seen = new Map();
  let calls = 0;
  for (const w of WANT) {
    const r = all.find((x) => x.full === w) ?? all.find((x) => x.full.startsWith(w));
    if (!r) { console.log('목록에 없음:', w); continue; }
    const g = `${r.nx}_${r.ny}`;
    if (!seen.has(g)) { calls++; seen.set(g, await K.fetchKma('getVilageFcst', base, r.nx, r.ny).then((x) => K.judgeForecast(x.items, today), (e) => { console.log(w, '실패', e.code); return null; })); }
    const verdict = seen.get(g);
    if (!verdict) continue;
    const at = K.stampMs(base) + 10 * 60000;
    places.push({ code: r.code, name: w, verdict, days: Object.entries(verdict).map(([d, snow]) => ({ date: d, forecast: [{ at, snow }] })) });
  }
  if (places.length) fs.writeFileSync(snapFile, JSON.stringify({ fetchedAt: now, base, real: true, calls, places }));
}
const actual = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
for (const p of actual.places) for (const d of p.days) d.date = d.date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
console.log(`기상청 ${actual.base} 발표 · ${actual.places.length}곳 · 호출 ${actual.calls}회`);
for (const p of actual.places) console.log(`  ${p.name}: ${Object.entries(p.verdict).filter(([, v]) => v).map(([d]) => d).join(', ') || '눈 없음'}`);

const dir = path.join(root, 'src/preview/winter-app');
const at = (f) => ({ path: path.join(dir, f) });
const result = await req('esbuild').build({
  entryPoints: [path.join(dir, 'entry.tsx')],
  bundle: true, minify: true, format: 'iife', target: 'safari15', jsx: 'automatic', outfile: path.join(out, 'app.js'), metafile: true, logLevel: 'error',
  loader: { '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.WARMTH_LAB': '"1"', 'process.env': '{}' },
  plugins: [{
    name: 'stubs',
    setup(b) {
      b.onResolve({ filter: /^firebase\/firestore$/ }, () => at('memoryFirestore.ts'));
      b.onResolve({ filter: /^(firebase\/(app|auth|storage|messaging)|@\/lib\/firebase|\.{1,2}\/(lib\/)?firebase)$/ }, () => at('stubs.ts'));
      b.onResolve({ filter: /secureKeys$/ }, () => at('stubs.ts'));
      b.onResolve({ filter: /^virtual:actual$/ }, () => ({ path: 'actual', namespace: 'v' }));
      b.onLoad({ filter: /.*/, namespace: 'v' }, () => ({ contents: JSON.stringify(actual), loader: 'json' }));
    },
  }],
});
const leaked = Object.keys(result.metafile.inputs).filter((f) => /node_modules\/@?firebase|secureKeys|src\/lib\/firebase\.|\.server\.|winter\/server|(^|\/)\.env/i.test(f));
if (leaked.length) throw new Error('운영 모듈이 포함됨: ' + leaked.join(', '));

const css = path.join(root, 'src/app/globals.css');
const r = await here('postcss')([here('@tailwindcss/postcss')({ optimize: true })]).process(fs.readFileSync(css, 'utf8'), { from: css });
fs.writeFileSync(path.join(out, 'app.css'), r.css.replace(/url\((['"]?)\/winter\//g, 'url($1winter/'));
fs.mkdirSync(path.join(out, 'winter'), { recursive: true });
for (const f of fs.readdirSync('public/winter')) fs.copyFileSync(`public/winter/${f}`, path.join(out, 'winter', f));
fs.copyFileSync('public/icon-512.png', path.join(out, 'icon-512.png'));
// 바닥글의 처리방침 링크
fs.mkdirSync(path.join(out, 'privacy'), { recursive: true });
// 보안 헤더가 문서 안 스크립트를 막으므로 언어 단추 없이 한국어만 보여 준다
fs.writeFileSync(path.join(out, 'privacy/index.html'), fs.readFileSync('docs/privacy.html', 'utf8').replace(/<button class="lang-btn[\s\S]*?<\/button>/g, '').replace(/<script>[\s\S]*?<\/script>/g, ''));
// 절대 경로 그림(/icon-512.png 등)은 이 페이지 옆의 파일로 바꾼다
const js = path.join(out, 'app.js');
fs.writeFileSync(js, fs.readFileSync(js, 'utf8').replace(/(["'`])\/icon-512\.png/g, '$1icon-512.png'));
fs.writeFileSync(path.join(out, 'index.html'), `<!DOCTYPE html>
<html lang="ko" class="h-full overflow-hidden antialiased" data-winter="1"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">
<title>온기 겨울 앱 검수</title>
<meta name="claude:search" content="온기 앱의 실제 화면에 겨울 눈을 연결한 검수용 페이지. 시작 화면의 눈사람, 홈 카드 적설과 융설, 내 날씨 지역 설정을 가상 커플 데이터로 써 보고, 기상청 실제 예보와 두 사람 지역 조합, 12시간 뒤 다시 열기 같은 상황을 재생한다.">
<link rel="stylesheet" href="app.css"></head>
<body class="h-full overflow-hidden flex flex-col font-serif-warm bg-[#FAF7F2] text-[#2C2A29]" style="color-scheme:light"><div id="root"></div><script src="app.js"></script></body></html>
`);
const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? size(path.join(d, f.name)) : fs.statSync(path.join(d, f.name)).size), 0);
console.log('크기', Math.round(size(out) / 1024) + 'KB');
