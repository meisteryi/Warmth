import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = realpathSync('.');
const stage = join(root, '.next-emotional-preview', process.argv.includes('--candidate') ? 'candidate' : 'project');
const source = join(root, 'src');
const dependencies = join(root, 'node_modules');
mkdirSync(join(stage, 'src', 'app', 'preview', 'emotional-memories'), { recursive: true });
for (const entry of readdirSync(source)) {
  if (entry === 'app') continue;
  cpSync(join(source, entry), join(stage, 'src', entry), { recursive: true });
}
cpSync(join(source, 'app', 'globals.css'), join(stage, 'src', 'app', 'globals.css'));
const previewPath = '/preview/emotional-memories/';
const layout = readFileSync(join(source, 'app', 'layout.tsx'), 'utf8')
  .replace('"/manifest.json"', JSON.stringify(previewPath + 'manifest.json'));
writeFileSync(join(stage, 'src', 'app', 'layout.tsx'), layout);
const icons = ['favicon.ico', 'favicon-32x32.png', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
mkdirSync(join(stage, 'public', previewPath), { recursive: true });
for (const icon of icons) cpSync(join(root, 'public', icon), join(stage, 'public', icon));
writeFileSync(join(stage, 'public', previewPath, 'manifest.json'), JSON.stringify({
  name: 'Warmth Preview', short_name: 'Warmth Preview', start_url: previewPath, scope: previewPath,
  display: 'standalone', background_color: '#faf7f2', theme_color: '#faf7f2',
  icons: [192, 512].map((size) => ({ src: '/icon-' + size + '.png', sizes: size + 'x' + size, type: 'image/png' })),
}));
cpSync(join(source, 'app/preview/emotional-memories/page.preview.tsx'), join(stage, 'src/app/preview/emotional-memories/page.tsx'));
for (const entry of ['package.json', 'package-lock.json', 'postcss.config.mjs', 'tsconfig.json']) {
  cpSync(join(root, entry), join(stage, entry));
}
if (!existsSync(join(stage, 'node_modules'))) symlinkSync(dependencies, join(stage, 'node_modules'), 'junction');
writeFileSync(join(stage, 'next.config.mjs'), 'export default { output: "export", trailingSlash: true, devIndicators: false };\n');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(NEXT_|FIREBASE|GEMINI|WARMTH_|GOOGLE_APPLICATION_CREDENTIALS)/i.test(key)));
const result = spawnSync(process.execPath, [join(dependencies, 'next/dist/bin/next'), 'build', '--webpack'], {
  cwd: stage, env, stdio: 'inherit',
});
if (result.status !== 0) process.exit(result.status ?? 1);

const exported = resolve(stage, 'out');
const route = join(exported, 'preview', 'emotional-memories', 'index.html');
const rel = relative(exported, route);
if (rel.startsWith('..') || isAbsolute(rel) || !existsSync(route)) throw new Error('Preview export is missing');
console.log(exported);
