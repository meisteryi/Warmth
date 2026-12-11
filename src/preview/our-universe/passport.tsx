'use client';
/**
 * 우주 지도(세로 경로) + 우주 여권(도장) — 모바일 세로 화면 기준
 *
 * - 지도: 10개 목적지를 위→아래로 지그재그 배치. 라벨은 노드 바깥쪽(좌/우)에 두어 겹치지 않고,
 *   viewBox 가 모든 라벨을 포함하도록 높이를 목적지 수로 계산한다(가로 340 기준 → 390px 화면에서 글자 ≈13px).
 * - 여권: 장소마다 모양·잉크색·문양이 다른 도장. 새로 얻은 도장은 시트를 열 때 '쾅' 하고 찍힌다(0.45s).
 *   어느 도장을 이미 봤는지는 사람별로 기기에 기억한다(진행 상태와 무관 — 프리뷰 전용 로컬 기록).
 */
import { useEffect, useMemo, useState } from 'react';
import { DESTINATIONS, routePosition, type BodyId } from '@/features/our-universe/journey';
import { T } from './ui';


/** 여권 종이(크림색) 위 잉크색 — 지도 노드에도 같은 색을 밝게 쓴다 */
const INK: Record<BodyId, string> = {
  earth: '#2f6fb0', moon: '#5e5a55', mars: '#b4482a', belt: '#6f604d', jupiter: '#a4642c',
  saturn: '#9a7a2a', uranus: '#2c8a7f', neptune: '#3450b0', heliopause: '#7044a8', newworld: '#b0542f',
};
const NODE: Record<BodyId, string> = {
  earth: '#6aa8e6', moon: '#c9c4ba', mars: '#e0825a', belt: '#b5a48c', jupiter: '#e0aa72',
  saturn: '#e8c98a', uranus: '#86d8cc', neptune: '#7d97ea', heliopause: '#bd9ae6', newworld: '#e8b27e',
};
type Shape = 'circle' | 'hex' | 'rect' | 'oct' | 'scallop';
const SHAPE: Record<BodyId, Shape> = {
  earth: 'circle', moon: 'scallop', mars: 'hex', belt: 'rect', jupiter: 'circle',
  saturn: 'oct', uranus: 'hex', neptune: 'scallop', heliopause: 'rect', newworld: 'oct',
};

function poly(n: number, r: number, rot = 0) {
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    pts.push(`${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`);
  }
  return pts.join(' ');
}
function scallop(r: number, n = 18, d = 3) {
  let s = '';
  for (let i = 0; i <= n * 4; i++) {
    const a = (i / (n * 4)) * Math.PI * 2;
    const rr = r + Math.cos(a * n) * d * 0.5;
    s += `${i ? 'L' : 'M'}${(50 + Math.cos(a) * rr).toFixed(1)} ${(50 + Math.sin(a) * rr).toFixed(1)}`;
  }
  return s + 'Z';
}

function Outline({ shape, r, w, dash }: { shape: Shape; r: number; w: number; dash?: string }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: w, strokeDasharray: dash };
  if (shape === 'circle') return <circle cx={50} cy={50} r={r} {...p} />;
  if (shape === 'hex') return <polygon points={poly(6, r, Math.PI / 6)} {...p} />;
  if (shape === 'oct') return <polygon points={poly(8, r, Math.PI / 8)} {...p} />;
  if (shape === 'scallop') return <path d={scallop(r)} {...p} />;
  return <rect x={50 - r} y={50 - r * 0.78} width={r * 2} height={r * 1.56} rx={6} {...p} />;
}

/** 장소별 가운데 문양 (단순한 선화 — 도장 잉크 느낌) */
function Glyph({ body }: { body: BodyId }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round' as const };
  switch (body) {
    case 'earth':
      return <g {...s}><circle cx={50} cy={48} r={11} /><path d="M41 44c4 2 7-3 10 0s2 6 6 5M43 55c3-2 6 1 9-1" /><path d="M50 30l0-6M47 27l3-3 3 3" /></g>;
    case 'moon':
      return <g {...s}><path d="M56 37a12 12 0 1 0 0 22a9 9 0 1 1 0-22z" /><path d="M58 40v14M58 40l7 3-7 3" /></g>;
    case 'mars':
      return <g {...s}><circle cx={50} cy={48} r={11} /><path d="M40 52c5-3 9 2 14-1s5 1 6 0" /><path d="M44 62h12M47 62v-4h6v4" /></g>;
    case 'belt':
      return <g {...s}><path d="M36 50c6-5 22-5 28 0" /><circle cx={40} cy={45} r={3} /><circle cx={52} cy={42} r={4} /><circle cx={62} cy={47} r={2.5} /><circle cx={47} cy={55} r={2} /></g>;
    case 'jupiter':
      return <g {...s}><circle cx={50} cy={48} r={12} /><path d="M39 44h22M38.5 49h23M40 54h20" /><ellipse cx={55} cy={51.5} rx={3} ry={1.6} /></g>;
    case 'saturn':
      return <g {...s}><circle cx={50} cy={48} r={9} /><ellipse cx={50} cy={49} rx={19} ry={5.5} transform="rotate(-14 50 49)" /></g>;
    case 'uranus':
      return <g {...s}><circle cx={50} cy={48} r={10} /><ellipse cx={50} cy={48} rx={4} ry={16} transform="rotate(8 50 48)" /></g>;
    case 'neptune':
      return <g {...s}><circle cx={50} cy={48} r={11} /><path d="M42 46c3-2 6 2 9 0s6-2 8 0" /><circle cx={68} cy={36} r={1.4} fill="currentColor" /></g>;
    case 'heliopause':
      return <g {...s}><circle cx={38} cy={50} r={4} /><path d="M50 36c8 6 8 22 0 28M58 33c10 8 10 26 0 34" /></g>;
    default:
      return <g {...s}><circle cx={50} cy={50} r={9} /><path d="M50 32v6M50 62v6M32 50h6M62 50h6" /><path d="M45 48l3 3 7-7" /></g>;
  }
}

export function Stamp({ body, name, label, no, has, fresh, delay = 0 }: { body: BodyId; name: string; label: string; no: number; has: boolean; fresh?: boolean; delay?: number }) {
  const ink = has ? INK[body] : 'rgba(60,50,40,0.28)';
  const rot = has ? ((no * 37) % 17) - 8 : 0;
  const shape = SHAPE[body];
  const fid = `ink-${body}`;
  return (
    <div
      style={{
        width: '100%', aspectRatio: '1', color: ink, position: 'relative',
        transform: `rotate(${rot}deg)`,
        animation: fresh ? `ouStamp .5s cubic-bezier(.2,1.4,.4,1) ${delay}s both` : undefined,
      }}
      aria-label={has ? `${name} 도장` : `${name} — 아직 도착 전`}
    >
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block', overflow: 'visible' }}>
        <defs>
          {/* 잉크가 종이에 덜 묻은 듯한 거친 질감 */}
          <filter id={fid} x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={no} />
            <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.1 1.45" />
            <feComposite in="SourceGraphic" operator="in" />
          </filter>
        </defs>
        <g filter={has ? `url(#${fid})` : undefined} opacity={has ? 0.92 : 1}>
          <Outline shape={shape} r={44} w={has ? 3.2 : 1.4} dash={has ? undefined : '4 5'} />
          {has && <Outline shape={shape} r={38} w={1.2} />}
          {has ? (
            <>
              <Glyph body={body} />
              <text x={50} y={27} fontSize={11.5} fontWeight={800} textAnchor="middle" fill="currentColor">{label}</text>
              <text x={50} y={79} fontSize={9.5} fontWeight={700} textAnchor="middle" fill="currentColor">{no}편 · 도착</text>
            </>
          ) : (
            <>
              <text x={50} y={50} fontSize={12} textAnchor="middle" fill="currentColor">{name}</text>
              <text x={50} y={65} fontSize={9.5} textAnchor="middle" fill="currentColor">{no}편</text>
            </>
          )}
        </g>
      </svg>
    </div>
  );
}

const seenKey = (me: string) => `ou-passport-seen-${me}`;

/** 여권 — 새 도장은 한 번만 '쾅' */
export function Passport({ count, me, shipName, onStamp }: { count: number; me: string; shipName: string; onStamp?: () => void }) {
  const earned = useMemo(() => DESTINATIONS.filter((d) => count >= d.at).map((d) => d.body), [count]);
  const [fresh] = useState<BodyId[]>(() => {
    let seen: string[] = [];
    try {
      seen = JSON.parse(localStorage.getItem(seenKey(me)) || '[]');
    } catch {
      /* 무시 */
    }
    return earned.filter((b) => !seen.includes(b));
  });
  useEffect(() => {
    try {
      localStorage.setItem(seenKey(me), JSON.stringify(earned));
    } catch {
      /* 무시 */
    }
    if (!fresh.length) return;
    const ids = fresh.map((_, i) => window.setTimeout(() => onStamp?.(), 180 + i * 420));
    return () => ids.forEach((id) => window.clearTimeout(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      style={{
        // 여권 속지: 크림색 종이 + 가는 보안 무늬
        background: 'repeating-linear-gradient(135deg, rgba(120,90,60,0.05) 0 2px, transparent 2px 9px), linear-gradient(180deg,#f3ead9,#e9dcc5)',
        border: '1px solid rgba(120,90,60,0.35)', borderRadius: 12, padding: '12px 12px 14px', color: '#5b4632',
        boxShadow: '0 6px 20px rgba(0,0,0,0.35), inset 0 0 30px rgba(120,90,60,0.12)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#7a6248', marginBottom: 10, letterSpacing: 0.6, fontWeight: 700 }}>
        <span>SPACE PASSPORT · {shipName}</span>
        <span>{earned.length} / {DESTINATIONS.length}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
        {DESTINATIONS.map((d) => {
          const has = earned.includes(d.body);
          const k = fresh.indexOf(d.body);
          return <Stamp key={d.body} body={d.body} name={d.name} label={d.stamp} no={d.at} has={has} fresh={k >= 0} delay={0.18 + Math.max(0, k) * 0.42} />;
        })}
      </div>
    </div>
  );
}

/** 세로 경로 지도 */
export function RouteMap({ count }: { count: number }) {
  const pos = routePosition(count);
  const N = DESTINATIONS.length;
  const gap = 46;
  const H = 30 + (N - 1) * gap + 30;
  const at = (i: number) => ({ x: 170 + (i % 2 ? 62 : -62) * (i === 0 || i === N - 1 ? 0.4 : 1), y: 26 + i * gap });
  const pts = DESTINATIONS.map((_, i) => at(i));
  let d = `M${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < N; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    d += ` C${a.x} ${a.y + gap * 0.55}, ${b.x} ${b.y - gap * 0.55}, ${b.x} ${b.y}`;
  }
  const iPrev = DESTINATIONS.indexOf(pos.prev);
  const a = pts[iPrev];
  const b = pts[Math.min(N - 1, iPrev + 1)];
  // 현재 위치(구간 비율) — 같은 베지어 위의 점
  const t = pos.next ? pos.t : 0;
  const u = 1 - t;
  const c1 = { x: a.x, y: a.y + gap * 0.55 };
  const c2 = { x: b.x, y: b.y - gap * 0.55 };
  const sx = u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x;
  const sy = u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y;
  return (
    <svg viewBox={`0 0 340 ${H}`} style={{ width: '100%', height: 'auto', display: 'block', marginBottom: 8 }} role="img" aria-label="우주 항로 지도">
      <path d={d} fill="none" stroke="rgba(255,232,205,0.22)" strokeWidth={1.4} strokeDasharray="3 5" />
      {DESTINATIONS.map((dst, i) => {
        const p = pts[i];
        const reached = count >= dst.at;
        const left = p.x < 170 || (i === 0 && false);
        return (
          <g key={dst.body}>
            <circle cx={p.x} cy={p.y} r={reached ? 8 : 6} fill={reached ? NODE[dst.body] : 'rgba(255,255,255,0.12)'} stroke={reached ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.25)'} strokeWidth={1} />
            <text x={left ? p.x - 16 : p.x + 16} y={p.y - 1} fontSize={13.5} fontWeight={reached ? 700 : 500} fill={reached ? T.text : T.faint} textAnchor={left ? 'end' : 'start'}>{dst.name}</text>
            <text x={left ? p.x - 16 : p.x + 16} y={p.y + 14} fontSize={10.5} fill={T.faint} textAnchor={left ? 'end' : 'start'}>{dst.at}편</text>
          </g>
        );
      })}
      {/* 우주선 위치 */}
      <g transform={`translate(${sx} ${sy})`}>
        <circle r={13} fill="rgba(232,178,126,0.16)" />
        <path d="M0 -8 L5 5 L0 2.5 L-5 5 Z" fill={T.amber} stroke="#2c2018" strokeWidth={0.8} />
      </g>
    </svg>
  );
}
