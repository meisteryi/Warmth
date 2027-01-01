'use client';
/** [검수 전용] 실제 앱 위에 띄우는 시뮬레이션 패널 */
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, EyeOff, SlidersHorizontal, Square } from 'lucide-react';
import { HOUR } from '@/features/winter/snowTimeline';
import type { SnowLevel } from '@/features/winter/motion/snowfall';
import { ACTUAL, CASES, goStage, label, leaveFor, nearestPlace, PLACES, playing, playTour, runCase, scene, setFixed, setSpeed, sim, simNow, STAGES, stopAt, showActual, setPlace, toggleFail, playActual, type Speed } from './sim';

const Chip = ({ on, ...p }: { on?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" aria-pressed={on} {...p} className={`min-h-[40px] px-3.5 rounded-full border text-[13.5px] whitespace-nowrap active:scale-95 transition ${on ? 'bg-[#6B1724] border-[#6B1724] text-white' : 'bg-white border-[#d9cdbd] text-stone-700'}`} />
);
const Row = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="space-y-1.5"><p className="text-[12.5px] text-stone-500">{title}</p><div className="flex flex-wrap gap-1.5">{children}</div></div>;
const Icon = (p: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" {...p} className="w-11 h-11 shrink-0 rounded-full border border-[#d9cdbd] bg-white text-[#6B1724] flex items-center justify-center active:scale-95 transition" />;
const day = (d: string) => `${Number(d.slice(4, 6))}/${Number(d.slice(6, 8))}`;

export default function Panel({ restart }: { restart: () => void }) {
  const [open, setOpen] = useState(false);
  const [, bump] = useState(0);
  const [tab, setTab] = useState<'tour' | 'actual' | 'case' | 'fixed'>('tour');
  const [hidden, setHidden] = useState(false);
  const [tip, setTip] = useState(false);
  const [level, setLevel] = useState<SnowLevel>('normal');
  const line = useRef<HTMLParagraphElement>(null);
  const redraw = () => bump((n) => n + 1);
  useEffect(() => { const t = setInterval(() => { if (line.current) line.current.textContent = label(); const s = scene(); if (s && s.snow.level !== level) s.snow.level = level; }, 120); return () => clearInterval(t); }, [level]);
  // 숨긴 동안: 화면 맨 위를 빠르게 세 번 누르면 다시 나온다
  useEffect(() => {
    if (!hidden) return;
    let taps: number[] = [];
    const t = setTimeout(() => setTip(false), 4000);
    const f = (e: PointerEvent) => {
      if (e.clientY > 90) { taps = []; return; }
      taps = [...taps.filter((x) => e.timeStamp - x < 1200), e.timeStamp];
      if (taps.length >= 3) { setHidden(false); setTip(false); }
    };
    window.addEventListener('pointerdown', f, true);
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', f, true); };
  }, [hidden]);
  const hide = () => { setOpen(false); setHidden(true); setTip(true); };
  const act = (f: () => void, close = true) => () => { f(); redraw(); if (close) setOpen(false); };
  const reopen = (h: number) => act(() => { leaveFor(h); restart(); });
  const speeds = <Row title="시간이 흐르는 속도">{([['real', '실제 속도'], ['slow', '1초에 1시간'], ['lapse', '타임랩스']] as [Speed, string][]).map(([k, t]) => <Chip key={k} on={sim.speed === k} data-testid={`speed-${k}`} onClick={act(() => setSpeed(k), false)}>{t}</Chip>)}</Row>;

  if (hidden) return tip ? <p data-testid="sim-tip" className="fixed z-[300] left-4 right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+16px)] mx-auto max-w-[360px] rounded-2xl bg-[#2C2A29]/90 px-4 py-3 text-center text-[13.5px] leading-relaxed text-white font-sans-ui pointer-events-none break-keep">패널을 숨겼어요. 화면 맨 위를 빠르게 세 번 누르면 다시 나와요.</p> : null;
  if (!open) return (
    <div className="fixed z-[300] right-2 bottom-[calc(env(safe-area-inset-bottom,0px)+8px)] flex items-center gap-1.5 rounded-full border border-[#E8DFD3] bg-[#FFFDF9]/95 pl-3.5 pr-1 py-1 shadow-lg font-sans-ui max-w-[calc(100vw-16px)]">
      <p ref={line} data-testid="sim-line" className="text-[12px] text-stone-600 tabular-nums whitespace-nowrap overflow-hidden text-ellipsis" />
      <Icon aria-label="검수 패널 숨기기" data-testid="sim-hide" onClick={hide}><EyeOff className="w-4 h-4" /></Icon>
      <Icon aria-label="검수 패널 열기" data-testid="sim-open" onClick={() => setOpen(true)}><SlidersHorizontal className="w-4 h-4" /></Icon>
    </div>
  );
  return (
    <div data-testid="sim-panel" className="fixed z-[300] left-2 right-2 bottom-[calc(env(safe-area-inset-bottom,0px)+8px)] lg:left-auto lg:right-4 lg:w-[400px] rounded-3xl border border-[#E8DFD3] bg-[#FFFDF9] shadow-xl font-sans-ui text-stone-800">
      <div className="flex items-center gap-1.5 p-2">
        <div className="flex rounded-full bg-[#F1EAE0] p-1 flex-1">
          {([['tour', '체험'], ['case', '상황별'], ['fixed', '높이'], ['actual', '예보']] as const).map(([k, t]) => <button key={k} type="button" data-testid={`sim-tab-${k}`} aria-pressed={tab === k} onClick={() => setTab(k)} className={`flex-1 min-h-[36px] rounded-full text-[13px] whitespace-nowrap ${tab === k ? 'bg-[#6B1724] text-white' : 'text-stone-600'}`}>{t}</button>)}
        </div>
        <Icon aria-label="검수 패널 닫기" data-testid="sim-close" onClick={() => setOpen(false)}><ChevronDown className="w-5 h-5" /></Icon>
      </div>
      <p ref={line} className="px-4 pb-2 min-h-[24px] text-[12.5px] text-stone-600 tabular-nums" />
      <div className="px-3 pb-3 space-y-3 max-h-[46dvh] lg:max-h-[70dvh] overflow-y-auto overscroll-contain">
        {tab === 'tour' && <>
          <p className="text-[13px] leading-relaxed text-stone-600 break-keep">가상 커플의 온기예요. 무엇을 눌러도 실제 기록은 바뀌지 않아요.</p>
          <button type="button" data-testid="tour-play" onClick={act(playTour)} className="w-full min-h-[46px] rounded-full bg-[#6B1724] text-white text-[14.5px] active:scale-[0.99] transition">눈 내림부터 녹을 때까지 한 번에 보기</button>
          <Row title="보고 싶은 순간으로">{STAGES.map((s) => <Chip key={s.id} data-testid={`stage-${s.id}`} onClick={act(() => goStage(s.id))}>{s.label}</Chip>)}</Row>
          {speeds}
        </>}
        {tab === 'actual' && <>
          <p className="text-[13px] leading-relaxed text-stone-600">{new Date(ACTUAL.fetchedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}에 기상청에서 받은 실제 예보입니다. 전국 {PLACES.length}곳을 담아 두었고, 설정에서 다른 동네를 고르면 가장 가까운 곳의 예보를 씁니다.</p>
          {([['me', '내 날씨 지역 (A)'], ['partner', '상대방 지역 (B)']] as const).map(([k, t]) => (
            <label key={k} className="block space-y-1"><span className="text-[12.5px] text-stone-500">{t}</span>
              <select data-testid={`sim-${k}`} value={sim[k] ? nearestPlace(sim[k]!).code : ''} onChange={(e) => { setPlace(k, e.target.value); redraw(); }} className="w-full min-h-[44px] rounded-xl border border-[#d9cdbd] bg-white px-3 text-[16px]">
                <option value="">설정하지 않음</option>
                {PLACES.map((p) => { const d = Object.entries(p.verdict).filter(([, v]) => v).map(([x]) => day(x)); return <option key={p.code} value={p.code}>{p.name} · {d.length ? `눈 ${d.join(', ')}` : '눈 없음'}</option>; })}
              </select></label>
          ))}
          <Row title="시각"><Chip on={sim.mode === 'actual' && !playing()} data-testid="sim-now" onClick={act(showActual)}>지금 실제 상태</Chip><Chip data-testid="sim-actual-play" onClick={act(playActual)}>앞으로 5일 빨리 보기</Chip></Row>
        </>}
        {tab === 'case' && <>
          <p className="text-[13px] leading-relaxed text-stone-600">가상 예보입니다. 누르면 아래에서 고른 속도로 흐릅니다.</p>
          {speeds}
          {([['one', '예보 상황'], ['two', '두 사람의 지역'], ['etc', '지역 변경과 장애']] as const).map(([g, t]) => <Row key={g} title={t}>{CASES.filter((c) => c.group === g).map((c) => <Chip key={c.id} data-testid={`case-${c.id}`} on={sim.mode === 'case' && sim.case?.id === c.id} onClick={act(() => runCase(c), false)}>{c.label}</Chip>)}</Row>)}
          {sim.mode === 'case' && sim.case && <>
            <p data-testid="case-note" className="text-[13px] leading-relaxed text-stone-700">{sim.case.note}</p>
            <label className="block"><span className="text-[12.5px] text-stone-500">시각 옮기기</span><input type="range" data-testid="case-time" min={sim.case.from} max={sim.case.to} step={HOUR / 2} defaultValue={simNow()} key={sim.case.id} className="w-full accent-[#6B1724] h-8" onInput={(e) => stopAt(Number(e.currentTarget.value))} /></label>
            <Chip onClick={act(() => stopAt(simNow()), false)}><Square className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />여기서 멈추기</Chip>
          </>}
        </>}
        {tab === 'fixed' && <>
          <label className="block"><span className="text-[12.5px] text-stone-500">쌓인 높이 0~18px</span><input type="range" data-testid="fixed-depth" min={0} max={18} step={0.1} defaultValue={sim.fixed.depth} className="w-full accent-[#6B1724] h-8" onInput={(e) => setFixed({ depth: Number(e.currentTarget.value), melt: 0 })} /></label>
          <Row title="눈"><Chip on={sim.fixed.snowing} onClick={act(() => setFixed({ snowing: !sim.fixed.snowing, melt: 0 }), false)}>{sim.fixed.snowing ? '내리는 중' : '그침'}</Chip></Row>
          <Row title="녹기 시작한 뒤">{[1, 6, 12, 18, 24].map((h) => <Chip key={h} data-testid={`fixed-melt-${h}`} on={sim.mode === 'fixed' && sim.fixed.melt === h} onClick={act(() => setFixed({ depth: 18, melt: h }), false)}>{h === 24 ? '모두 녹음' : `${h}시간`}</Chip>)}</Row>
        </>}
        <Row title="눈의 세기">{([['light', '약한 눈'], ['normal', '보통'], ['heavy', '함박눈']] as const).map(([k, t]) => <Chip key={k} on={level === k} data-testid={`sim-level-${k}`} onClick={() => setLevel(k)}>{t}</Chip>)}</Row>
        <Row title="앱 다시 열기">
          <Chip data-testid="sim-restart" onClick={act(restart)}>시작 화면부터</Chip><Chip data-testid="sim-12h" onClick={reopen(12)}>12시간 뒤</Chip><Chip data-testid="sim-3d" onClick={reopen(72)}>3일 뒤</Chip>
        </Row>
        <Row title="날씨 서버"><Chip on={sim.fail} data-testid="sim-fail" onClick={act(toggleFail, false)}>{sim.fail ? '응답 없음' : '정상'}</Chip></Row>
      </div>
    </div>
  );
}
