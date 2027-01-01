'use client';

/**
 * [프리뷰 전용] 겨울 시즌 디자인 시안 (PHASE 1, 정적)
 * 운영 컴포넌트(RoomHeader · HomeView · 질문/감사 카드)를 수정 없이 그대로 렌더링하고 눈만 별도 레이어로 얹는다.
 *
 * ?view=home&depth=9&melt=0&flakes=1&tex=natural
 * ?view=splash&variant=A|B|C|none
 * ?view=texture&tex=natural|craft  /  ?view=figures
 */
import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import SampleHome from './SampleHome';
import WinterLab from './WinterLab';
import { installPreviewNetworkGuard } from '../daily-discovery/networkGuard';
import { SNOW_CARDS, type SnowCardId } from '@/features/winter/config';
import { figuresForDepth, FIGURE_H, FIGURE_W } from '@/features/winter/figures';
import { hash2, hashSeed } from '@/features/winter/render/noise';
import { renderSnowCap, type SnowTexture } from '@/features/winter/render/snowCap';
import { GROUND, renderFigures, type FigureScene } from '@/features/winter/render/snowman';

if (typeof window !== 'undefined') installPreviewNetworkGuard();

function mount(host: HTMLElement, cv: HTMLCanvasElement, left: number, top: number, w: number, h: number) {
  Object.assign(cv.style, { position: 'absolute', left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px` });
  host.appendChild(cv);
}

/** 화면의 카드 위치를 읽어 적설 레이어를 얹는다 (카드 DOM · 스타일은 건드리지 않음) */
function paintHome(main: HTMLElement, host: HTMLElement, depth: number, melt: number, tex: SnowTexture, flakes: boolean) {
  host.replaceChildren();
  const root = main.querySelector<HTMLElement>('.max-w-xl');
  if (!root) return;
  const grid = root.querySelector<HTMLElement>(':scope > .grid');
  const kids = [...root.children] as HTMLElement[];
  const recap = root.querySelector<HTMLElement>(':scope > button');
  const cards: [SnowCardId, HTMLElement | null | undefined][] = [
    ['days', kids[0]],
    ['recap', recap],
    ['diary', kids[recap ? 2 : 1]],
    ['question', root.querySelector<HTMLElement>('[data-testid="daily-question-card"]')],
    ['gratitude', root.querySelector<HTMLElement>('[data-testid="gratitude-card"]')],
    ['prompt', grid?.children[0] as HTMLElement],
    ['archive', grid?.children[1] as HTMLElement],
  ];
  const mr = main.getBoundingClientRect();
  const rects: DOMRect[] = [];
  for (const [id, el] of cards) {
    if (!el) continue;
    const r = el.getBoundingClientRect();
    rects.push(r);
    const x = r.left - mr.left;
    const y = r.top - mr.top + main.scrollTop;
    const c = SNOW_CARDS[id];
    const cap = renderSnowCap({
      width: r.width,
      radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 24,
      depth: depth * c.factor,
      melt,
      seed: hashSeed(`warmth-snow-v1:${id}`),
      texture: tex,
      maxPeak: c.maxPeak,
    });
    if (cap) {
      cap.canvas.dataset.snow = `${id} cov=${Math.round(cap.coverage * 100)}% h=${cap.meanHeight.toFixed(1)}`;
    }
    if (cap) mount(host, cap.canvas, x + cap.left, y + cap.top, cap.cssWidth, cap.cssHeight);
    if (id === 'days') {
      const scene = figuresForDepth(depth, melt);
      if (scene) mount(host, renderFigures(scene), x + r.width - FIGURE_W - 22, y - FIGURE_H + GROUND + 1, FIGURE_W, FIGURE_H);
    }
  }
  if (flakes) {
    const cv = document.createElement('canvas');
    cv.width = mr.width * 3;
    cv.height = mr.height * 3;
    drawFlakes(cv.getContext('2d')!, mr.width, mr.height, 38, (px, py) =>
      rects.some((r) => px > r.left - mr.left && px < r.right - mr.left && py > r.top - mr.top && py < r.bottom - mr.top)
    );
    mount(host, cv, 0, main.scrollTop, mr.width, mr.height);
  }
}

/** 강설 한 장면 (움직임은 PHASE 2) — 원경 45% · 중경 40% · 근경 15% */
function drawFlakes(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, overCard: (x: number, y: number) => boolean) {
  ctx.scale(3, 3);
  for (let i = 0; i < count; i++) {
    const u = (k: number) => hash2(i, k, 4242);
    const layer = i / count < 0.45 ? 0 : i / count < 0.85 ? 1 : 2;
    const d = layer === 0 ? 0.8 + u(1) * 1.2 : layer === 1 ? 2 + u(1) * 1.5 : 3.5 + u(1) * 2;
    let a = layer === 0 ? 0.4 + u(2) * 0.25 : layer === 1 ? 0.7 + u(2) * 0.2 : 0.78 + u(2) * 0.17;
    const x = ((i * 0.61803 + u(3) * 0.12) % 1) * w;
    const y = ((i * 0.7549 + u(4) * 0.12) % 1) * h;
    if (overCard(x, y)) a *= 0.55;
    const r = d / 2;
    const soft = layer === 2 ? 1.55 : 1.3;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x, y);
    ctx.rotate(u(5) * 3);
    ctx.scale(1, 0.82 + u(6) * 0.18);
    const halo = ctx.createRadialGradient(0, r * 0.3, 0, 0, r * 0.3, r * soft * 1.35);
    halo.addColorStop(0, 'rgba(146,174,198,0.44)');
    halo.addColorStop(1, 'rgba(150,178,200,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, r * 0.15, r * soft * 1.35, 0, 7);
    ctx.fill();
    const g = ctx.createRadialGradient(-r * 0.2, -r * 0.25, 0, 0, 0, r * (layer === 2 ? 1.12 : 1));
    g.addColorStop(0, '#fff');
    g.addColorStop(0.55, '#FFFFFF');
    g.addColorStop(1, 'rgba(250,252,254,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * (layer === 2 ? 1.12 : 1), 0, 7);
    ctx.fill();
    ctx.restore();
  }
}

function Home({ q }: { q: URLSearchParams }) {
  const mainRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const depth = Number(q.get('depth') ?? 9);
  const melt = Number(q.get('melt') ?? 0);
  const flakes = q.get('flakes') === '1';
  const tex = (q.get('tex') as SnowTexture) || 'natural';
  const scroll = q.get('scroll');
  useEffect(() => {
    let off = false;
    const run = async () => {
      await document.fonts.ready;
      await new Promise((r) => setTimeout(r, 1300)); // 카드 등장 모션 종료 후 측정
      if (off || !mainRef.current || !hostRef.current) return;
      if (scroll) mainRef.current.scrollTop = scroll === 'end' ? 99999 : Number(scroll);
      paintHome(mainRef.current, hostRef.current, depth, melt, tex, flakes);
      document.body.dataset.ready = '1';
    };
    void run();
    return () => { off = true; };
  }, [depth, melt, tex, flakes, scroll]);
  return <SampleHome mainRef={mainRef} hostRef={hostRef} />;
}

function Splash({ q }: { q: URLSearchParams }) {
  const variant = q.get('variant') ?? 'B';
  const tex = (q.get('tex') as SnowTexture) || 'natural';
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    const icon = host?.parentElement?.querySelector('img');
    if (!host || !icon) return;
    let off = false;
    void Promise.all([document.fonts.ready, icon.decode()]).then(() => {
      if (off) return;
      host.replaceChildren();
      if (variant !== 'none') {
        const W = icon.offsetWidth;
        const cap = renderSnowCap({ width: W, radius: W / 4, depth: 7.4, seed: hashSeed('warmth-snow-v1:splash'), texture: tex, maxPeak: 10.5, grain: 0.5, scale: 4 });
        if (cap) mount(host, cap.canvas, cap.left, cap.top, cap.cssWidth, cap.cssHeight);
        // 왁스 윗면에 살짝 앉은 눈 (원본 인장 윤곽: 중심 48/96, 반지름 38.6/96)
        const k = W / 96;
        const dust = renderSnowCap({ width: 77 * k, radius: 38.5 * k, depth: 2.7, seed: hashSeed('warmth-snow-v1:seal'), texture: tex, maxPeak: 4.5, grain: 0.3, crown: 0.82, scale: 4 });
        if (dust) mount(host, dust.canvas, 9.5 * k + dust.left, 9.6 * k + dust.top, dust.cssWidth, dust.cssHeight);
        const figs: FigureScene['figures'] =
          variant === 'B'
            ? [{ kind: 'snowman', x: 28, height: 33, scarf: 'burgundy', tilt: -0.14, turn: -0.22, lean: -0.1, seed: 3 }]
            : variant === 'C'
              ? [
                  { kind: 'snowman', x: 21, height: 27, scarf: 'burgundy', arms: 'left', tilt: 0.12, turn: 0.2, seed: 3 },
                  { kind: 'snowman', x: 44, height: 33, scarf: 'khaki', arms: 'right', tilt: -0.12, turn: -0.3, seed: 8 },
                ]
              : [];
        if (figs.length) {
          const w = variant === 'B' ? 56 : 68;
          const cv = renderFigures({ width: w, height: 42, figures: figs, scale: 4, floor: true });
          mount(host, cv, W - (variant === 'B' ? 27 : 38), W - 42 + GROUND + 2, w, 42);
        }
      }
      document.body.dataset.ready = '1';
    });
    return () => { off = true; };
  }, [variant, tex]);
  // 아래 마크업은 src/app/page.tsx 의 스플래시와 동일하다 (장식 레이어 한 줄만 추가)
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-between bg-[#FDFBF7] text-[#2C2A29] pt-[max(env(safe-area-inset-top,0px),2.5rem)] pb-[max(env(safe-area-inset-bottom,0px),2.5rem)] px-6 select-none pointer-events-none">
      <div className="w-full h-8" />
      <div className="flex flex-col items-center text-center space-y-4">
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon-512.png" alt="온기" className="w-24 h-24 sm:w-28 sm:h-28 rounded-[24px] sm:rounded-[28px] object-cover shadow-xl shadow-stone-900/15 border border-[#E6DDD0]/80" />
          <div ref={hostRef} aria-hidden="true" className="absolute inset-0" />
        </div>
        <div className="space-y-1.5 pt-1">
          <h1 className="font-serif-warm font-bold text-3xl sm:text-4xl text-stone-900 tracking-wider">온기</h1>
          <p className="font-serif-warm text-xs sm:text-sm text-stone-400 tracking-[0.3em] uppercase">W A R M T H</p>
        </div>
      </div>
      <div className="text-center">
        <p className="font-serif-warm text-xs text-stone-400/90 tracking-widest">둘만의 다정한 아날로그 교환일기</p>
      </div>
    </div>
  );
}

/** 눈사람 단계 시트 (실제 크기의 5배로 다시 렌더링) */
function Figures() {
  const ref = useRef<HTMLDivElement>(null);
  const cells: [string, number, number][] = [
    ['7px · 눈덩이', 7, 0], ['9px · 한 마리', 9, 0], ['13px · 두 마리', 13, 0], ['18px · 하트', 18, 0],
    ['융설 6시간', 14.4, 0.4], ['융설 12시간', 9.9, 0.7], ['융설 18시간', 4.5, 1],
  ];
  useEffect(() => {
    const hosts = ref.current!.querySelectorAll<HTMLElement>('[data-i]');
    void document.fonts.ready.then(() => {
      cells.forEach(([, d, m], i) => {
        hosts[i].replaceChildren();
        const cap = renderSnowCap({ width: 382, radius: 24, depth: d, melt: m, seed: hashSeed('warmth-snow-v1:days'), maxPeak: 22, scale: 5 });
        if (cap) mount(hosts[i], cap.canvas, cap.left - 382 + 110, cap.top, cap.cssWidth, cap.cssHeight);
        const s = figuresForDepth(d, m);
        if (s) mount(hosts[i], renderFigures({ ...s, scale: 5 }), 110 - FIGURE_W - 22, -FIGURE_H + GROUND + 1, FIGURE_W, FIGURE_H);
      });
      document.body.dataset.ready = '1';
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className="h-dvh overflow-auto bg-[#FAF7F2] p-6 grid grid-cols-4 gap-6 content-start">
      {cells.map(([t], i) => (
        <figure key={t} className="font-serif-warm text-stone-600 text-sm">
          <div className="relative overflow-hidden w-[300px] h-[170px]">
            <div style={{ transform: 'scale(2.6)', transformOrigin: '0 0' }}>
              <div className="absolute border border-[#E8DFD3] bg-[#FDFAF4] rounded-3xl" style={{ left: 110 - 382, top: 42, width: 382, height: 200 }} />
              <div data-i={i} className="absolute left-0" style={{ top: 42 }} />
            </div>
          </div>
          <figcaption className="pt-2 flex items-center"><ChevronRight className="w-3 h-3" />{t}</figcaption>
        </figure>
      ))}
    </div>
  );
}

export default function WinterDesign() {
  const [q] = useState(() => new URLSearchParams(window.location.search));
  const view = q.get('view') ?? 'home';
  if (view === 'lab') return <WinterLab iconSrc="/icon-512.png" />;
  if (view === 'splash') return <Splash q={q} />;
  if (view === 'figures') return <Figures />;
  return <Home q={q} />;
}
