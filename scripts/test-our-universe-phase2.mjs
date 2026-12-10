/**
 * 우리의 우주 — Phase 2 검증 (가상 데이터 전용, 운영 Firebase 접근 없음)
 *
 * 사용법: (프리뷰 서버 실행 후) node scripts/test-our-universe-phase2.mjs [url]
 *   env DESIGNS=A,B,C (기본 B) · FROM=1 · TO=30 · PART=stages,case,space (기본 전부)
 * 검증
 *   1) 30단계 수동 조작 — 자동 조립 끔, 화면의 손가락 힌트 경로를 실제 터치 이벤트로 따라가 완료
 *   2) 흔들림 — 조작 중 매 프레임 부품·카메라 위치를 기록해 방향 반전(지터) 횟수 측정
 *   3) 가림 — 카메라가 멈춰 있는 동안 실제 메시 레이캐스트(cam.audit)로 대상 가림률 측정
 *   4) 상자 — 제작 후 부품이 상자 안에 완전히 들어가고, 상자와 함께 움직이며, 개봉 후 조립 시작점으로 이어짐
 *   5) 지속 공간 — 진행도별 기본 장소 · 새로고침 복원 · 재방문 후 현재 위치 복귀 · 미획득 자산 비표시
 */
import puppeteer from 'puppeteer-core';

const URL = process.argv[2] || 'http://localhost:3417/preview/our-universe/';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const DESIGNS = (process.env.DESIGNS || 'B').split(',');
const FROM = +(process.env.FROM || 1);
const TO = +(process.env.TO || 30);
const PART = (process.env.PART || 'stages,case,space').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const ev = (fn, ...a) => page.evaluate(fn, ...a);
const startFlow = (expr) => ev((x) => { window.__done = false; Promise.resolve(eval(x)).then(() => (window.__done = true), (e) => { window.__done = true; window.__err = String(e); }); }, expr);

async function boot() {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__ou?.loaded, { timeout: 120000 });
  await sleep(1200);
}

/** 페이지 안 프레임 기록기: 지정 부품·카메라 위치를 매 프레임 저장 */
const installProbe = () => ev(() => {
  const st = (window.__probe = { on: true, parts: [], cam: [], audit: [], keys: [] });
  const V = window.__ou.world.stage.camera.position.constructor;
  const tmp = new V();
  let lastAudit = 0;
  const loop = (now) => {
    if (!st.on) return;
    const w = window.__ou.world;
    const row = [];
    for (const k of st.keys) {
      const p = w.ship?.parts.get(k);
      if (p) { p.node.getWorldPosition(tmp); row.push(tmp.x, tmp.y, tmp.z); }
    }
    st.parts.push(row);
    (st.kinds ||= []).push(w.gestures.current ? w.gestures.current.step.kind + (w.gestures.current.done ? '.done' : w.gestures.current.locked ? '.lock' : '') : '-');
    const c = w.stage.camera.position;
    st.cam.push([c.x, c.y, c.z, now]);
    if (now - lastAudit > 450 && !w.stage.flying && w.gestures.current && !w.gestures.current.done) {
      lastAudit = now;
      const a = w.cam.audit(c);
      st.audit.push({ frac: a.frac, names: a.names });
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});

/** 방향 반전 횟수: 연속 두 프레임 이동 벡터의 내적이 음수 (둘 다 의미 있는 크기일 때) */
function reversals(rows, stride, minStep, kinds) {
  let n = 0, moving = 0;
  const at = [];
  for (let j = 0; j + 2 < (rows[0]?.length ?? 0) + 1; j += stride) {
    let prev = null;
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      if (a.length <= j || b.length <= j) { prev = null; continue; }
      const d = [b[j] - a[j], b[j + 1] - a[j + 1], b[j + 2] - a[j + 2]];
      const L = Math.hypot(...d);
      if (L < minStep) { prev = null; continue; }
      moving++;
      if (prev) {
        const dot = (d[0] * prev[0] + d[1] * prev[1] + d[2] * prev[2]) / (L * Math.hypot(...prev));
        if (dot < -0.2) { n++; at.push(`f${i}:${kinds?.[i] ?? ''}:${(L * 1000).toFixed(1)}mm`); }
      }
      prev = d;
    }
  }
  return { n, moving, at };
}

/** 현재 제스처의 손가락 힌트 경로를 실제 터치로 따라가기 */
async function driveManual(maxMs = 90000) {
  const t0 = Date.now();
  const cycles = {};
  while (!(await ev(() => window.__done))) {
    if (Date.now() - t0 > maxMs) return { ok: false, cycles, why: 'timeout' };
    const h = await ev(() => {
      const g = window.__ou.world.gestures.current;
      if (!g || g.done || g.locked) return null;
      const pts = [];
      for (let i = 0; i <= 30; i++) { const p = g.hint(i / 30); if (p) pts.push({ x: p.x, y: p.y }); }
      return { kind: g.step.kind, pts, progress: g.progress };
    });
    if (!h || !h.pts.length) { await sleep(120); continue; }
    cycles[h.kind] = (cycles[h.kind] || 0) + 1;
    if (cycles[h.kind] > 40) return { ok: false, cycles, why: `${h.kind} 진행 안 됨 (progress ${h.progress.toFixed(2)})` };
    const cl = (p) => ({ x: Math.min(386, Math.max(4, p.x)), y: Math.min(840, Math.max(4, p.y)) });
    const s = cl(h.pts[0]);
    await page.touchscreen.touchStart(s.x, s.y);
    // 튕기기는 실제 엄지처럼 빠르게 (≈160px 을 0.1초 안에)
    const fast = h.kind === 'flick';
    const path = fast ? h.pts.slice(1, 15).filter((_, i) => i % 2 === 0) : h.pts.slice(1);
    for (const p of path) {
      const q = cl(p);
      await page.touchscreen.touchMove(q.x, q.y);
      if (!fast) await sleep(22);
    }
    await sleep(60);
    await page.touchscreen.touchEnd();
    await sleep(80);
  }
  return { ok: !(await ev(() => window.__err)), cycles };
}

await boot();

// ───────── 1~3) 30단계 수동 조작 · 흔들림 · 가림 ─────────
if (PART.includes('stages')) {
  for (const D of DESIGNS) {
    await ev((d) => { window.__ou.reset(); window.__ou.design(d); window.__ou.settings({ autoAssemble: false }); }, D);
    await sleep(800);
    await ev(() => window.__ou.simulate(30, 30));
    await sleep(2500);
    const fails = [];
    let worstOcc = { frac: 0 }, partRev = 0, partMoving = 0, camRev = 0, camMoving = 0;
    const perStage = [];
    for (let n = FROM; n <= TO; n++) {
      await ev(() => window.__ou.world.ensureChunksFor(30));
      await startFlow(`window.__ou.practice(${n})`);
      await page.waitForFunction(() => window.__ou.world.gestures.current || window.__done, { timeout: 30000 }).catch(() => {});
      await ev((n) => {
        const keys = [...window.__ou.world.ship.parts.values()].filter((p) => p.stage === n).map((p) => p.key);
        return keys;
      }, n).then((keys) => ev((k) => { window.__probe = null; window.__keys = k; }, keys));
      await installProbe();
      await ev(() => { window.__probe.keys = window.__keys; });
      const r = await driveManual();
      const pr = await ev(() => { const p = window.__probe; p.on = false; return { kinds: p.kinds, parts: p.parts, cam: p.cam.map((c) => c.slice(0, 3)), audit: p.audit, frames: p.cam.length }; });
      const rp = reversals(pr.parts, 3, 0.0004, pr.kinds);
      if (process.env.DUMP) console.log(pr.parts.slice(+process.env.DUMP, +process.env.DUMP + 25).map((r, i) => `${i + +process.env.DUMP}:${pr.kinds[i + +process.env.DUMP]} ` + r.map((v) => v.toFixed(3)).join(',')).join('\n'));
      if (process.env.VERBOSE && rp.at.length) console.log(`   ${n} 반전:`, rp.at.slice(0, 12).join(' '));
      const rc = reversals(pr.cam, 3, 0.0015);
      partRev += rp.n; partMoving += rp.moving; camRev += rc.n; camMoving += rc.moving;
      const occ = pr.audit.reduce((m, a) => (a.frac > m.frac ? a : m), { frac: 0, names: [] });
      const occMean = pr.audit.length ? pr.audit.reduce((s, a) => s + a.frac, 0) / pr.audit.length : 0;
      if (occ.frac > worstOcc.frac) worstOcc = { ...occ, n };
      perStage.push(`${n}:${Object.keys(r.cycles).join('+') || '-'} 지터${rp.n}/${rc.n} 가림${(occ.frac * 100) | 0}%`);
      if (!r.ok) fails.push(`${n}(${r.why})`);
      if (!r.ok) { await ev(() => window.__ou.director?.skip()); await page.waitForFunction(() => window.__done, { timeout: 30000 }).catch(() => {}); }
      if (occMean > 0.34) fails.push(`${n}(평균 가림 ${(occMean * 100) | 0}%)`);
      await ev(() => { window.__err = null; });
      await sleep(400);
    }
    console.log(`   [${D}] ${perStage.join(' · ')}`);
    check(`디자인 ${D} ${FROM}~${TO}단계 실제 터치 조작으로 완료`, fails.filter((f) => !f.includes('가림')).length === 0, fails.join(', ') || '전부 완료');
    const pRate = partMoving ? partRev / partMoving : 0;
    const cRate = camMoving ? camRev / camMoving : 0;
    check(`디자인 ${D} 부품 흔들림(방향 반전) < 1%`, pRate < 0.01, `${partRev}/${partMoving} 이동 프레임 (${(pRate * 100).toFixed(2)}%)`);
    check(`디자인 ${D} 카메라 흔들림(방향 반전) < 2%`, cRate < 0.02, `${camRev}/${camMoving} (${(cRate * 100).toFixed(2)}%) · 결합 순간 진동 연출 포함`);
    check(`디자인 ${D} 조작 중 대상 가림 평균 ≤ 34%`, !fails.some((f) => f.includes('가림')), `최대 ${(worstOcc.frac * 100) | 0}% @${worstOcc.n ?? '-'} ${worstOcc.names?.join(',') || ''}`);
  }
}

// ───────── 4) 상자 제작 · 운반 · 개봉 ─────────
if (PART.includes('case')) {
  await ev(() => { window.__ou.reset(); window.__ou.design('B'); window.__ou.settings({ autoAssemble: true }); });
  await sleep(800);
  await ev(() => window.__ou.simulate(12, 11));
  await sleep(2000);
  for (const n of [4, 12, 17, 27]) {
    await ev(() => window.__ou.world.ensureChunksFor(30));
    // 제작: 상자에 담기는 순간부터 끝까지 매 프레임 포함 여부 + 상자와 동행 확인
    await startFlow(`window.__ou.runFlow({ kind: 'craft', n: ${n} })`);
    const craft = await ev(async (n) => {
      const w = window.__ou.world;
      const keys = [...w.ship.parts.values()].filter((p) => p.stage === n).map((p) => p.key);
      let inside = 0, outside = 0, together = 0, apart = 0, seen = false;
      let prev = null;
      const V = w.stage.camera.position.constructor;
      const a = new V(), b = new V();
      await new Promise((res) => {
        const loop = () => {
          if (window.__done) return res();
          const c = w.lastCase;
          if (c && keys.length) {
            // 상자에 담기는 것은 실제 크기 부품 표시본(holder_<key>) — 케이스 cargo 의 자식인지 확인
            const nodes = [];
            c.root.traverse((o) => { if (o.name.startsWith('holder_')) nodes.push(o); });
            const packed = nodes.length > 0 && nodes.every((o) => isChild(o, c.root));
            if (packed) {
              seen = true;
              window.__ck = c.kind;
              window.__co = [c.outer.x, c.outer.y, c.outer.z].map((v) => +v.toFixed(2));
              const all = nodes.every((o) => c.contains(o).ok);
              if (!all) window.__over = Math.max(window.__over || 0, ...nodes.map((o) => c.contains(o).over));
              if (all) inside++; else outside++;
              c.root.getWorldPosition(a);
              nodes[0].getWorldPosition(b);
              const rel = b.sub(a);
              if (prev) { if (rel.distanceTo(prev) < 1e-4) together++; else apart++; }
              prev = rel.clone();
            }
          }
          requestAnimationFrame(loop);
        };
        const isChild = (o, r) => { for (let p = o; p; p = p.parent) if (p === r) return true; return false; };
        requestAnimationFrame(loop);
      });
      return { inside, outside, together, apart, seen, kind: window.__ck, outer: window.__co };
    }, n);
    check(`${n}단계 제작: 부품 전체가 상자 안 · 상자와 함께 이동`, craft.seen && craft.outside === 0 && craft.apart === 0,
      `${craft.kind} ${craft.outer?.join('×')}m · 포함 ${craft.inside}/${craft.inside + craft.outside}프레임 · 상대위치 고정 ${craft.together}/${craft.together + craft.apart}`);

    // 크기: 부품을 줄이지 않음
    const scale = await ev((n) => {
      const w = window.__ou.world;
      return [...w.ship.parts.values()].filter((p) => p.stage === n).map((p) => { const s = p.node.getWorldScale(p.node.position.clone()); return Math.max(Math.abs(s.x - 1), Math.abs(s.y - 1), Math.abs(s.z - 1)); });
    }, n);
    check(`${n}단계 부품 실제 크기 유지 (축소 없음)`, scale.every((d) => d < 1e-3), `최대 편차 ${Math.max(0, ...scale).toExponential(1)}`);

    // 개봉 → 조립 시작점으로 연결
    await startFlow(`window.__ou.runFlow({ kind: 'unbox', n: ${n}, thenAssemble: false })`);
    const unbox = await ev(async (n) => {
      const w = window.__ou.world;
      const keys = [...w.ship.parts.values()].filter((p) => p.stage === n).map((p) => p.key);
      let maxJump = 0, last = null;
      const V = w.stage.camera.position.constructor;
      const b = new V();
      await new Promise((res) => {
        const loop = () => {
          if (window.__done) return res();
          // 화면에 보이는 쪽을 추적: 운반 중 표시본(holder) → 인계 후 실제 부품. 둘 다 '중심' 기준
          let vis = null;
          w.stage.scene.traverse((o) => { if (o.name === 'holder_' + keys[0]) { let v = true; for (let q = o; q; q = q.parent) if (!q.visible) v = false; if (v) vis = o; } });
          const p = w.ship.parts.get(keys[0]);
          if (vis) vis.getWorldPosition(b);
          else if (p && p.node.visible) w.ship.partCenter(keys[0], b);
          else { requestAnimationFrame(loop); return; }
          if (last) maxJump = Math.max(maxJump, b.distanceTo(last));
          last = b.clone();
          requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });
      return { maxJump, handoff: !!w.handoff };
    }, n);
    check(`${n}단계 개봉: 부품이 순간이동 없이 꺼내짐`, unbox.maxJump < 0.25, `프레임당 최대 이동 ${unbox.maxJump.toFixed(3)}m`);
    await sleep(500);
  }
  // 취소·건너뛰기 후 상태 정리
  await startFlow(`window.__ou.runFlow({ kind: 'craft', n: 9 })`);
  await sleep(2500);
  await ev(() => window.__ou.director?.cancel());
  await page.waitForFunction(() => window.__done, { timeout: 20000 }).catch(() => {});
  await sleep(600);
  const clean = await ev(() => {
    const w = window.__ou.world;
    let stray = 0;
    w.stage.scene.traverse((o) => { if (/^(transport_case|spreader)$/.test(o.name) && o.visible) stray++; });
    return { stray, handoff: !!w.handoff, held: [...w.ship.parts.values()].some((p) => p.node.parent && p.node.parent !== w.ship.group && !w.ship.group.getObjectById(p.node.id)) };
  });
  check('제작 도중 나가기 후 상자·크레인·부품 상태 정리', clean.stray === 0 && !clean.handoff && !clean.held, JSON.stringify(clean));
}

// ───────── 5) 지속 공간 ─────────
if (PART.includes('space')) {
  await ev(() => { window.__ou.reset(); window.__ou.design('B'); window.__ou.settings({ autoAssemble: true }); });
  await sleep(600);
  // 두 사람 모두 '발사 준비 완료' 한 상태(발사 시각 기록) — 발사 연출은 그 뒤 각자 감상
  await ev(() => window.__ou.journeyTo(30));
  await sleep(1500);
  await startFlow(`window.__ou.runFlow({ kind: 'launch' })`);
  await sleep(1500);
  await ev(() => window.__ou.director?.skip());
  await page.waitForFunction(() => window.__done, { timeout: 60000 }).catch(() => {});
  await sleep(2500);
  const probeSpace = () => ev(() => {
    const w = window.__ou.world;
    const names = new Set();
    w.space?.group.traverse((o) => { const m = o.name.match(/^(MB_|MS_|NW_|ROVER|FLAG|SAT)/); if (m && o.visible) names.add(m[1]); });
    return { loc: w.location?.id ?? null, hangar: w.hangar.group.visible, names: [...names], visiting: w.visiting };
  });
  const s30 = await probeSpace();
  check('발사 직후 기본 화면 = 지구 궤도 (격납고 아님)', s30.loc === 'earth_orbit' && !s30.hangar, JSON.stringify(s30));

  const expect = [
    [42, 'moon_surface', [], ['MB_', 'FLAG', 'ROVER', 'MS_', 'NW_']],
    [45, 'moon_base', ['MB_', 'FLAG'], ['ROVER', 'MS_', 'NW_']],
    [60, 'mars_base', ['MS_', 'ROVER'], ['MB_', 'NW_']],
    [120, 'saturn', [], ['MB_', 'MS_', 'NW_', 'ROVER']],
    [365, 'newworld', ['NW_'], ['MB_', 'MS_', 'ROVER']],
  ];
  for (const [k, loc, must, never] of expect) {
    await ev((k) => window.__ou.journeyTo(k), k);
    await page.waitForFunction((loc) => window.__ou.world.location?.id === loc && window.__ou.world.space, { timeout: 30000 }, loc).catch(() => {});
    await sleep(3500);
    const s = await probeSpace();
    const okMust = must.every((m) => s.names.includes(m));
    const okNever = never.every((m) => !s.names.includes(m));
    check(`진행도 ${k} → ${loc} · 획득 자산만 표시`, s.loc === loc && okMust && okNever, `${s.loc} [${s.names.join(',')}]`);
  }
  // 시간 경과로 진행 안 됨
  const before = await ev(() => JSON.stringify(window.__ou.data.journey ?? window.__ou.data.launch));
  await sleep(6000);
  const after = await ev(() => JSON.stringify(window.__ou.data.journey ?? window.__ou.data.launch));
  check('실제 시간이 흘러도 진행도·장소 불변', before === after && (await probeSpace()).loc === 'newworld');

  // 재방문 → 현재 위치 복귀
  await ev(() => window.__ou.world.visit('moon_base'));
  await sleep(3500);
  const v1 = await probeSpace();
  await ev(() => window.__ou.world.visit(null));
  await sleep(3500);
  const v2 = await probeSpace();
  check('지나온 장소 재방문 후 현재 위치로 복귀', v1.loc === 'moon_base' && v1.names.includes('MB_') && v2.loc === 'newworld' && !v2.visiting, `${v1.loc} → ${v2.loc}`);

  // 새로고침 복원
  await ev(() => window.__ou.journeyTo(60));
  await sleep(3000);
  await boot();
  await page.waitForFunction(() => window.__ou.world?.space && window.__ou.world.location, { timeout: 30000 }).catch(() => {});
  await sleep(3000);
  const r = await probeSpace();
  check('새로고침 후 같은 장소로 복원', r.loc === 'mars_base' && !r.hangar, JSON.stringify(r));
  const fps = await ev(() => null);
  if (fps) console.log('   지속 공간 프레임:', JSON.stringify(fps).slice(0, 300));
}

check('페이지 오류 없음', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} 통과`);
process.exit(pass === results.length ? 0 : 1);
