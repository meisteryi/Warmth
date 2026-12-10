/**
 * 30단계 조립 명세 문서 생성: src/features/our-universe/assemblySpec.ts → docs/our-universe/ASSEMBLY_SPEC.md
 * 사용법: node scripts/gen-our-universe-spec.mjs
 */
import { createJiti } from 'jiti';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });
const A = await jiti.import(path.join(root, 'src/features/our-universe/assemblySpec.ts'));
const S = await jiti.import(path.join(root, 'src/features/our-universe/stages.ts'));

const KIND = {
  drag: '밀어 넣기', twist: '회전 체결', torque: '볼트 토크', weld: '용접', trace: '각인', pipe: '배관 연결',
  valve: '밸브', lever: '레버', switches: '스위치', hold: '길게 누르기', flick: '튕기기', tap: '탭',
  scrub: '문지르기', slider: '슬라이더', tune: '튜닝 다이얼', key: '열쇠',
};
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

let md = `# 우리의 우주 — 30단계 조립 명세

> 이 문서는 \`scripts/gen-our-universe-spec.mjs\` 가 \`src/features/our-universe/assemblySpec.ts\` 에서 자동 생성합니다. 직접 수정하지 마세요.

## 조작 원칙

- 모든 제스처는 한 손 엄지로 가능하며 **실패 판정이 없습니다.** 손을 떼면 살짝만 되돌아오고 이어서 하면 됩니다.
- 결합 지점 72% 에 들어오면 **자석처럼 빨려 들어가고**, 93% 에서 짧은 **저항(디텐트)** 을 거친 뒤 **묵직하게 결합**됩니다 (애니메이션 · 사운드 · 햅틱 동시).
- 2.2초 동안 손을 대지 않으면 손가락 힌트가 나타납니다.
- **자동 조립**(손 떼고 감상), **슬로모션**, **건너뛰기**(최종 상태로 즉시), **그만 보기**를 언제든 쓸 수 있습니다.
- 모든 사운드는 WebAudio 로 실시간 합성합니다 (외부 음원·유료 에셋 없음).
- 햅틱: 네이티브 앱은 Capacitor Haptics, 안드로이드 웹은 \`navigator.vibrate\`, 진동 API 가 없는 iOS Safari 는 화면 가장자리 빛 번쩍임으로 대신합니다.

## 요약표

| 단계 | 부품 | 조립 방법 (제스처) | 작동 테스트 | 조립 후 조작 |
|---:|---|---|---|---|
`;
for (const s of A.ASSEMBLY) {
  const def = S.stageDef(s.stage);
  const g = s.steps.map((st) => KIND[st.kind] ?? st.kind).join(' → ');
  md += `| ${s.stage} | ${esc(def.title)} | ${esc(g)} | ${esc(s.test)} | ${esc(s.control ?? '—')} |\n`;
}

md += `\n## 단계별 상세\n`;
for (const s of A.ASSEMBLY) {
  const def = S.stageDef(s.stage);
  md += `\n### ${s.stage}. ${def.title}\n\n`;
  md += `- **조립 방법**: ${s.method}\n`;
  md += `- **인터랙션 단계**:\n`;
  s.steps.forEach((st, i) => {
    const extra = [st.n && `${st.n}개`, st.angle && `${st.angle}°`, st.names && st.names.join('·')].filter(Boolean).join(', ');
    md += `  ${i + 1}. ${KIND[st.kind] ?? st.kind} — ${st.label}${extra ? ` (${extra})` : ''}\n`;
  });
  md += `- **고유 연출**: ${s.anim}\n`;
  md += `- **카메라**: ${s.camera}\n`;
  md += `- **사운드**: ${s.sounds.join(', ')}\n`;
  md += `- **햅틱**: ${s.haptics.join(', ')}\n`;
  md += `- **작동 테스트**: ${s.test}\n`;
  if (s.control) md += `- **조립 후 조작**: ${s.control}\n`;
  if (s.synergy) md += `- **이전 부품과의 연결**: ${s.synergy}\n`;
}

const out = path.join(root, 'docs/our-universe/ASSEMBLY_SPEC.md');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, md);
console.log(`wrote ${path.relative(root, out)} (${A.ASSEMBLY.length} stages)`);
