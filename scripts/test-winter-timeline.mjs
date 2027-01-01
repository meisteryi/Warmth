/**
 * 겨울 적설 일정 — 순수 로직 검증 (브라우저 · 날씨 API 없이 실행)
 * 사용법: node scripts/test-winter-timeline.mjs
 */
import { createJiti } from 'jiti';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });
const { snowAt, snowAtSpans, mergeSpans, kstDay, HOUR, kstDayStart, dayOfDate } = await jiti.import(path.join(root, 'src/features/winter/snowTimeline.ts'));
const { depthAfterSnow, hoursForDepth } = await jiti.import(path.join(root, 'src/features/winter/snowCurve.ts'));
const { SCENARIOS } = await jiti.import(path.join(root, 'scripts/fixtures/winter-scenarios.ts'));

let bad = 0;
const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? '✅' : '❌'} ${n}${d ? ' — ' + d : ''}`); };
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const at = (d, h = 0) => kstDayStart(dayOfDate('2027-01-01')) + ((d - 1) * 24 + h) * HOUR;
const dateOf = (d) => new Date(Date.UTC(2027, 0, d)).toISOString().slice(0, 10);
const fc = (d, ...log) => ({ date: dateOf(d), forecast: (log.length ? log : [[at(d - 2, 17), true]]).map(([a, s]) => ({ at: a, snow: s })) });
const obs = (d, h) => ({ date: dateOf(d), forecast: [], observedAt: at(d, h) });
const D = (days, d, h = 0) => snowAt(days, at(d, h));
const f1 = (x) => x.depth.toFixed(2);

{ // 1) 기간과 지정 수치
  const s = [fc(6)];
  const want = [[5, 0, 0], [5, 6, 2], [5, 12, 4], [5, 18, 6], [6, 0, 9], [6, 6, 12], [6, 12, 15], [6, 18, 16]];
  check('전날·당일 지정 수치 그대로', want.every(([d, h, v]) => near(D(s, d, h).depth, v)), want.map(([d, h]) => f1(D(s, d, h))).join(' '));
  check('당일 24시 18px', near(D(s, 7, 0).depth, 18));
  check('전날 0시 정각 강설 시작, 1초 전에는 없음', D(s, 5, 0).snowing && !snowAt(s, at(5) - 1000).snowing);
  check('당일 23:59:59 강설, 다음 날 0시 종료', snowAt(s, at(7) - 1000).snowing && !D(s, 7, 0).snowing);
  check('자정에 끊김 없음', Math.abs(snowAt(s, at(6) - 1000).depth - snowAt(s, at(6) + 1000).depth) < 0.001);
  let maxKink = 0;
  for (let h = 1; h < 47; h += 0.05) maxKink = Math.max(maxKink, Math.abs(depthAfterSnow(h + 0.01) - 2 * depthAfterSnow(h) + depthAfterSnow(h - 0.01)) / 0.01);
  check('구간 이음새에서 꺾이지 않음', maxKink < 0.01, `기울기 최대 변화 ${maxKink.toFixed(4)}px/h`);
  check('역함수 일치', [0.5, 3, 9, 13.3, 17.5].every((v) => near(depthAfterSnow(hoursForDepth(v)), v)));
  check('한국 자정은 기기 시간대와 무관', new Date(at(5)).toISOString() === '2027-01-04T15:00:00.000Z');
}
{ // 2) 늦은 예보 · 관측
  const s = [fc(6, [at(6, 15), true])];
  check('당일 15시 추가: 확인 전 0, 확인 순간 0px 부터', !D(s, 6, 14.99).snowing && D(s, 6, 15).snowing && near(D(s, 6, 15).depth, 0));
  check('당일 15시 추가: 1시간 1.5px, 자정 13.5px', near(D(s, 6, 16).depth, 1.5) && near(D(s, 7, 0).depth, 13.5));
  const n = [fc(6, [at(6, 12), true])];
  check('정오 추가면 자정에 18px', D(n, 7, 0).depth > 17.9, f1(D(n, 7, 0)));
  const e = [fc(6, [at(5, 20), true])];
  check('전날 20시 추가: 당일 곡선에 합류', near(D(e, 6, 0).depth, 6) && near(D(e, 6, 12).depth, 15));
  const o = [obs(6, 10)];
  check('예보 없이 관측: 관측 시각부터 그날 밤까지', !D(o, 6, 9.9).snowing && D(o, 6, 10).snowing && D(o, 6, 23.99).snowing && !D(o, 7, 0).snowing);
  check('관측이 강설 중 예보를 바꾸지 않음', near(D([{ ...fc(6), observedAt: at(6, 10) }], 6, 15).depth, D([fc(6)], 6, 15).depth));
}
{ // 3) 연속 · 겹침
  const c = [fc(6), fc(7), fc(8)];
  check('사흘 연속: 18px 유지', [[7, 0], [7, 12], [8, 23.9]].every(([d, h]) => near(D(c, d, h).depth, 18) && D(c, d, h).snowing));
  const g = [fc(6), fc(8)];
  check('하루 건너: 7일도 이어서 강설, 18px 유지', D(g, 7, 12).snowing && near(D(g, 7, 12).depth, 18));
  const two = [fc(6), fc(9)];
  check('이틀 비면 하루만 녹고 다시 쌓임', !D(two, 7, 12).snowing && D(two, 8, 0).snowing);
}
{ // 4) 취소 · 융설 · 재강설
  const x = [fc(6, [at(4, 17), true], [at(5, 14), false])];
  check('전날 14시 취소: 그날 밤까지 강설, 0시부터 융설', D(x, 5, 20).snowing && D(x, 5, 23).depth > D(x, 5, 14).depth && !D(x, 6, 0).snowing);
  const y = [fc(6, [at(4, 17), true], [at(6, 3), false])];
  check('당일 취소: 당일 끝까지 유지', D(y, 6, 23.9).snowing && near(D(y, 7, 0).depth, 18));
  const s = [fc(6)];
  check('융설 6·12·18·24시간 = 80·55·25·0%', [[6, 0.8], [12, 0.55], [18, 0.25], [24, 0]].every(([h, r]) => near(D(s, 7, h).depth, 18 * r)));
  const r = [fc(6), fc(8, [at(7, 12), true])];
  const a = snowAt(r, at(7, 12) - 1000), b = D(r, 7, 12);
  check('융설 중 재강설: 남은 눈에서 이어짐', near(a.depth, b.depth, 0.01) && near(a.remain, b.remain, 0.01) && near(b.depth, 9.9) && D(r, 7, 18).depth > 11.8, `${f1(b)} → ${f1(D(r, 7, 18))} → ${f1(D(r, 8, 0))}`);
  check('눈사람은 이미 만들어진 만큼 유지', near(b.peak, 18) && near(D(x, 6, 6).peak, D(x, 6, 0).depth));
}
{ // 5) 기록이 갱신되지 않을 때
  check('기록이 끊기면 마지막 대상 날짜까지만 내리고 융설', !D([fc(6)], 7, 1).snowing && D([fc(6)], 9).depth === 0);
  check('기록 없음 = 눈 없음', D([], 6).depth === 0 && !D([], 6).snowing);
}
{ // 6) 무작위 기록 400벌: 불변 조건
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let down = 0, over = 0, jump = 0, up = 0, look = 0;
  for (let k = 0; k < 400; k++) {
    const days = [];
    for (let d = 2; d <= 22; d++) {
      const u = rnd();
      if (u < 0.22) days.push(fc(d));
      else if (u < 0.38) { const t = at(d - 2, rnd() * 72); days.push(fc(d, [t, true], ...(rnd() < 0.5 ? [[t + rnd() * 30 * HOUR, false]] : []))); }
      else if (u < 0.45) days.push(obs(d, rnd() * 24));
    }
    let p = null;
    const spans = mergeSpans([{ days }], kstDay(at(1)) - 30, kstDay(at(23)) + 1);
    for (let h = 0; h <= 22 * 24; h += 0.5) {
      const t = at(1, h);
      const s = snowAtSpans(spans, t);
      if (s.depth < 0 || s.depth > 18 + 1e-9 || s.remain < 0 || s.remain > 1) over++;
      if (p) {
        if (s.snowing && p.snowing && s.depth < p.depth - 1e-9) down++;
        if (s.depth - p.depth > 0.75 + 1e-9 || p.depth - s.depth > 0.5) jump++;
        // 표본 사이에 자정 직전의 짧은 강설이 있었던 경우는 융설 구간이 아니다
        if (!s.snowing && !p.snowing && s.depth > p.depth + 1e-9 && !snowAt(days, t - 1000, 30).snowing) up++;
      }
      if (h % 6 === 0 && Math.abs(snowAt(days, t).depth - s.depth) > 1e-6) look++;
      p = s;
    }
  }
  check('강설 중 감소 0회', down === 0, String(down));
  check('0~18px 범위 벗어남 0회', over === 0, String(over));
  check('30분에 0.75px 넘는 급변 0회', jump === 0, String(jump));
  check('융설 중 증가 0회', up === 0, String(up));
  check('최근 7일 기록만으로 같은 결과', look === 0, String(look));
}
{ // 7) 시뮬레이터 상황
  for (const s of SCENARIOS) check(`상황 '${s.label}' 끝에서 눈 없음`, snowAt(s.days, s.to).depth === 0 && !snowAt(s.days, s.to).snowing);
}
process.exit(bad ? 1 : 0);
