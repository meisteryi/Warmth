'use client';

/**
 * 오늘의 질문 — 밀랍 봉인 봉투와 개봉 연출
 *
 * 봉투(안감 · 질문지 · 앞면 포켓 · 덮개 · 밀랍)를 독립된 레이어로 쌓고,
 * 봉투에서 빠져나오는 질문지가 곧 개봉 후의 질문지 자체가 되도록 구성했다.
 * 연출의 마지막 프레임과 재접속 시의 정적 화면이 같은 레이아웃이라 화면이 튀지 않는다.
 *
 * 한 번의 터치 타임라인 (전체 1.1초)
 *   0.00–0.18  봉투가 살짝 눌렸다가 반동
 *   0.10–0.16  밀랍에 금이 감 (짧은 햅틱)
 *   0.16–0.54  밀랍 조각이 갈라져 떨어짐
 *   0.25–0.50  덮개가 3D로 뒤로 젖혀짐 (세운 뒤 질문지 뒤로)
 *   0.45–0.80  접힌 질문지가 위로 미끄러져 나옴 (종이 소리), 봉투는 아래로 물러남
 *   0.75–1.05  질문지가 펼쳐지고 질문 문구가 나타남
 *   0.66–0.86  빈 봉투가 아래로 내려가며 사라짐
 *   0.84–1.08  진행 상태·답하기 영역이 이어서 나타남
 *
 * - 중복 터치는 무시한다. 개봉 기록(onOpen)은 터치 즉시 저장한다.
 * - 모션 감소 설정에서는 연출 없이 짧은 페이드로 바로 보여준다.
 * - iOS Safari: 3D 회전은 덮개·질문지 접힘에만 쓰고, 각 레이어는 z-index가 지정된 2D 래퍼로 감싸
 *   레이어 순서가 3D 깊이 정렬에 좌우되지 않게 했다. 3D 회전 요소에는 CSS filter/opacity를 직접 걸지 않는다.
 */
import React, { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion, type TargetAndTransition, type Transition } from 'framer-motion';
import WarmthHanjaIcon from '@/components/WarmthHanjaIcon';
import { soundEngine } from '@/lib/audio';
import { hapticFeedback } from '@/lib/haptics';

/** 전체 개봉 연출 길이 (초) */
export const QUESTION_OPEN_DURATION_S = 1.1;
const T = QUESTION_OPEN_DURATION_S;
const at = (sec: number) => Math.min(1, sec / T);

// 봉투 좌표계 (viewBox 280 × 132)
const VB_W = 280;
const VB_H = 132;
const FLAP_H = 78;
const SEAL_CY = 72;
const ENV_LEFT = 'calc(50% - min(140px, 50%))';
const ENV_WIDTH = 'min(280px, 100%)';

const PAPER = '#FFFDF8';
const PAPER_LINES = 'repeating-linear-gradient(to bottom, transparent 0 21px, rgba(214,198,170,0.28) 21px 22px)';
const EASE_STANDARD: [number, number, number, number] = [0.4, 0, 0.2, 1];
const EASE_OUT_SOFT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_GRAVITY: [number, number, number, number] = [0.42, 0, 0.95, 0.6];

// 앞면 포켓: 양옆 날개 + 아래 날개가 겹친 V자 입구 (둥근 외곽 안쪽에서만 그린다)
const POCKET_PATH =
  'M0 7 Q0 0 7 0 C50 26 104 64 140 72 C176 64 230 26 273 0 Q280 0 280 7 L280 125 Q280 132 273 132 L7 132 Q0 132 0 125 Z';
const BOTTOM_FLAP_PATH = 'M0 125 C30 98 88 80 140 78 C192 80 250 98 280 125 Q280 132 273 132 L7 132 Q0 132 0 125 Z';
const BOTTOM_FLAP_EDGE = 'M1 124 C30 98 88 80 140 78 C192 80 250 98 279 124';
const SIDE_LEFT_PATH = 'M0 7 Q0 0 7 0 C50 26 104 64 140 72 L140 78 C88 80 30 98 0 125 Z';
const SIDE_RIGHT_PATH = 'M280 7 Q280 0 273 0 C230 26 176 64 140 72 L140 78 C192 80 250 98 280 125 Z';
const OPENING_EDGE = 'M7 0 C50 26 104 64 140 72 C176 64 230 26 273 0';
// 덮개 (끝이 살짝 둥근 삼각형)
const FLAP_PATH = 'M0 7 Q0 0 7 0 L273 0 Q280 0 280 7 C238 32 182 68 148 76 Q140 78.5 132 76 C98 68 42 32 0 7 Z';
const FLAP_EDGE = 'M0 7 C42 32 98 68 132 76 Q140 78.5 148 76 C182 68 238 32 280 7';

// 실제 밀랍처럼 살짝 불규칙한 외곽 (viewBox 100)
const WAX_BLOB =
  'M51 4 C60 3 66 7 73 9 C82 12 90 19 93 29 C97 38 95 45 97 53 C99 63 93 72 88 79 C83 87 74 93 64 95 C55 97 49 99 40 96 C30 93 20 89 13 80 C6 72 4 63 5 53 C6 44 3 36 8 28 C13 19 22 13 31 8 C38 5 44 5 51 4 Z';
// 균열: 중심 근처에서 네 방향으로 지그재그
const CRACKS = ['M52 50 L55 31 L47 19 L46 2', 'M52 50 L70 53 L83 60 L99 61', 'M52 50 L45 66 L38 82 L29 99', 'M52 50 L34 46 L18 40 L1 37'];
const SHARDS: { points: string; dx: number; fall: number; rot: number; end: number }[] = [
  { points: '52,50 55,31 47,19 46,0 100,0 100,61 83,60 70,53', dx: 10, fall: 62, rot: 40, end: 0.5 },
  { points: '52,50 70,53 83,60 100,61 100,100 29,100 38,82 45,66', dx: 5, fall: 72, rot: 66, end: 0.54 },
  { points: '52,50 45,66 38,82 29,100 0,100 0,37 18,40 34,46', dx: -8, fall: 68, rot: -54, end: 0.52 },
  { points: '52,50 34,46 18,40 0,37 0,0 46,0 47,19 55,31', dx: -12, fall: 58, rot: -32, end: 0.48 },
];
const CRUMBS = [
  { x: 50, y: 52, r: 2.2, dx: 3, fall: 46, end: 0.44 },
  { x: 47, y: 48, r: 1.6, dx: -5, fall: 52, end: 0.47 },
  { x: 56, y: 55, r: 1.4, dx: 7, fall: 40, end: 0.42 },
];

type Phase = 'sealed' | 'opening' | 'open';
type Ids = Record<string, string>;
interface Geo {
  envW: number;
  envH: number;
  sheetW: number;
  sheetH: number;
  bodyH: number;
}

/**
 * 키프레임 트랙 생성
 * - 마지막 시점이 1보다 앞이면 마지막 값을 1까지 유지한다.
 * - 이징은 항상 구간별 배열로 넘긴다.
 * (opacity·clip-path는 Web Animations API로 실행되는데, 이징을 하나만 주면 구간이 아니라
 *  전체 타임라인에 적용돼 키프레임 시점이 앞당겨지고, 마지막 오프셋이 1이 아니면 원래 값으로 되돌아간다)
 */
type Ease = NonNullable<Transition['ease']>;
const isBezier = (e: unknown): e is number[] => Array.isArray(e) && e.length === 4 && typeof e[0] === 'number';
function track<V>(values: V[], times: number[], dur: number, ease: Ease | Ease[] = 'linear') {
  const last = times[times.length - 1];
  const v = last < 1 ? [...values, values[values.length - 1]] : values;
  const t = last < 1 ? [...times, 1] : times;
  const segments = v.length - 1;
  const list: Ease[] = Array.isArray(ease) && !isBezier(ease) ? [...(ease as Ease[])] : [];
  const fill: Ease = Array.isArray(ease) && !isBezier(ease) ? 'linear' : (ease as Ease);
  while (list.length < segments) list.push(fill);
  return { values: v, transition: { duration: dur, times: t, ease: list.slice(0, segments) } as Transition };
}

/** 0.22초~0.70초 사이 봉투가 아래로 물러나는 위치 (ease-in-out 근사) */
function envOffsetAt(sec: number, d: number) {
  const p = Math.min(1, Math.max(0, (sec - 0.22) / 0.48));
  return d * p * p * (3 - 2 * p);
}

// ───────────────────────── 질문지 ─────────────────────────

/** 질문지: 봉투에서 나온 그 종이. 접혔던 자국이 가운데 은은하게 남는다. */
function QuestionSheetPaper({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="relative rounded-[10px] px-4 pt-3 pb-3.5"
      style={{
        background: PAPER,
        backgroundImage: PAPER_LINES,
        backgroundPosition: '0 10px',
        boxShadow: '0 0 0 1px rgba(222,205,180,0.7), 0 1px 2px rgba(70,45,25,0.06), 0 8px 16px -10px rgba(70,45,25,0.28)',
      }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2"
        style={{ background: 'linear-gradient(to bottom, rgba(120,90,55,0.07), rgba(255,255,255,0.7) 55%, rgba(120,90,55,0.03))' }}
      />
      <div className="relative">{children}</div>
    </div>
  );
}

// ───────────────────────── 봉투 그래픽 ─────────────────────────

function EnvelopeDefs({ ids }: { ids: Ids }) {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute" style={{ overflow: 'hidden' }}>
      <defs>
        <filter id={ids.grain} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix type="matrix" values="0 0 0 0 0.32  0 0 0 0 0.22  0 0 0 0 0.12  0 0 0 0.16 0" />
        </filter>
        <filter id={ids.soft} x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <linearGradient id={ids.pocket} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F2E9DA" />
          <stop offset="1" stopColor="#EDE2D0" />
        </linearGradient>
        <linearGradient id={ids.sideL} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.32" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={ids.sideR} x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#6B4A28" stopOpacity="0.07" />
          <stop offset="1" stopColor="#6B4A28" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={ids.bottom} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F8F2E7" />
          <stop offset="1" stopColor="#F1E8D8" />
        </linearGradient>
        <linearGradient id={ids.flapFront} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F5EDE0" />
          <stop offset="1" stopColor="#EDE2CF" />
        </linearGradient>
        <linearGradient id={ids.flapBack} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E4D5BC" />
          <stop offset="1" stopColor="#DAC8AB" />
        </linearGradient>
        <pattern id={ids.liner} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="#8C6A42" strokeOpacity="0.07" strokeWidth="1.2" />
        </pattern>
        <radialGradient id={ids.wax} cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#B83A50" />
          <stop offset="0.42" stopColor="#7C1B2C" />
          <stop offset="0.82" stopColor="#5C1121" />
          <stop offset="1" stopColor="#3A0912" />
        </radialGradient>
        <g id={ids.waxArt}>
          <path d={WAX_BLOB} fill={`url(#${ids.wax})`} />
          <path d={WAX_BLOB} fill="none" stroke="#2A050B" strokeOpacity="0.35" strokeWidth="1.2" />
          {/* 눌러 찍은 인장의 둥근 테두리 (양각·음각) */}
          <circle cx="50" cy="51" r="29" fill="none" stroke="#FFD9CF" strokeOpacity="0.16" strokeWidth="2.2" />
          <circle cx="50" cy="50" r="29" fill="none" stroke="#24040A" strokeOpacity="0.38" strokeWidth="1.3" />
          {/* 溫 각인: 밝은 하이라이트 위에 어두운 음각 */}
          <g transform="translate(31.5 32.6)">
            <WarmthHanjaIcon className="" size={37} fill="#F6C9BE" />
          </g>
          <g transform="translate(31.5 31.6)" opacity="0.92">
            <WarmthHanjaIcon className="" size={37} fill="#4A0C17" />
          </g>
          <ellipse cx="35" cy="26" rx="15" ry="6.5" fill="#FFFFFF" opacity="0.14" transform="rotate(-28 35 26)" />
        </g>
      </defs>
    </svg>
  );
}

const PocketArt = memo(function PocketArt({
  ids,
  arrivedText,
  flapShadow,
}: {
  ids: Ids;
  arrivedText: string;
  flapShadow: { animate?: TargetAndTransition; transition?: Transition };
}) {
  return (
    <>
      <svg viewBox={`0 0 ${VB_W} ${VB_H}`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
        <clipPath id={ids.pocketClip}>
          <path d={POCKET_PATH} />
        </clipPath>
        <g clipPath={`url(#${ids.pocketClip})`}>
          <rect width={VB_W} height={VB_H} fill={`url(#${ids.pocket})`} />
          <path d={SIDE_LEFT_PATH} fill={`url(#${ids.sideL})`} />
          <path d={SIDE_RIGHT_PATH} fill={`url(#${ids.sideR})`} />
          {/* 아래 날개 가장자리가 옆 날개 위에 드리우는 그림자 */}
          <path
            d={BOTTOM_FLAP_EDGE}
            fill="none"
            stroke="#5A3A1C"
            strokeOpacity="0.22"
            strokeWidth="3"
            filter={`url(#${ids.soft})`}
            transform="translate(0 -1)"
          />
          <path d={BOTTOM_FLAP_PATH} fill={`url(#${ids.bottom})`} />
          <path d={BOTTOM_FLAP_EDGE} fill="none" stroke="#8C6A42" strokeOpacity="0.28" strokeWidth="0.8" />
          {/* 덮개가 닫혀 있을 때 포켓에 지는 그림자 (덮개가 열리면 사라짐) */}
          <motion.path
            d={FLAP_EDGE}
            fill="none"
            stroke="#4A2E14"
            strokeOpacity="0.3"
            strokeWidth="4"
            filter={`url(#${ids.soft})`}
            transform="translate(0 2.5)"
            initial={false}
            animate={flapShadow.animate}
            transition={flapShadow.transition}
          />
          <rect width={VB_W} height={VB_H} filter={`url(#${ids.grain})`} />
        </g>
        <path d={OPENING_EDGE} fill="none" stroke="#8C6A42" strokeOpacity="0.3" strokeWidth="0.8" />
      </svg>
      <span className="absolute inset-x-3 top-[84%] -translate-y-1/2 text-center text-[12.5px] leading-tight font-serif-warm font-semibold text-[#6A5440] break-keep pointer-events-none">
        {arrivedText}
      </span>
    </>
  );
});

const FlapFace = memo(function FlapFace({ ids, side }: { ids: Ids; side: 'front' | 'back' }) {
  const isBack = side === 'back';
  const clipId = `${ids.flapClip}-${side}`;
  return (
    <svg
      viewBox={`0 0 ${VB_W} ${FLAP_H}`}
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full"
      style={{
        backfaceVisibility: 'hidden',
        WebkitBackfaceVisibility: 'hidden',
        transform: isBack ? 'rotateX(180deg)' : undefined,
      }}
    >
      {/* 안감 면은 젖혀졌을 때 끝이 위를 향하도록 상하 반전해 그린다 */}
      <g transform={isBack ? `translate(0 ${FLAP_H}) scale(1 -1)` : undefined}>
        <clipPath id={clipId}>
          <path d={FLAP_PATH} />
        </clipPath>
        <path d={FLAP_PATH} fill={`url(#${isBack ? ids.flapBack : ids.flapFront})`} />
        {isBack && <path d={FLAP_PATH} fill={`url(#${ids.liner})`} />}
        <rect width={VB_W} height={FLAP_H} filter={`url(#${ids.grain})`} clipPath={`url(#${clipId})`} />
        <path d={FLAP_EDGE} fill="none" stroke="#7A5A36" strokeOpacity={isBack ? 0.2 : 0.3} strokeWidth="0.8" />
        {!isBack && <path d="M8 0.8 L272 0.8" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1" />}
      </g>
    </svg>
  );
});

const WaxSealArt = memo(function WaxSealArt({ ids, running, dur }: { ids: Ids; running: boolean; dur: number }) {
  return (
    <span
      aria-hidden="true"
      className="absolute w-[15%] aspect-square -translate-x-1/2 -translate-y-1/2"
      style={{
        left: '50%',
        top: `${(SEAL_CY / VB_H) * 100}%`,
        filter: 'drop-shadow(0 1.5px 1.2px rgba(45,8,14,0.45)) drop-shadow(0 0 0.5px rgba(45,8,14,0.3))',
      }}
    >
      {SHARDS.map((s, i) => {
        // 0.10~0.16 금 → 0.16~0.19 살짝 벌어짐 → 중력 가속으로 낙하
        const times = [0, at(0.16), at(0.19), at(s.end)];
        const ease: Ease[] = ['linear', 'easeOut', EASE_GRAVITY];
        const x = track([0, 0, s.dx * 0.12, s.dx], times, dur, ease);
        const y = track([0, 0, -1.2, s.fall], times, dur, ease);
        const r = track([0, 0, s.rot * 0.08, s.rot], times, dur, ease);
        const o = track([1, 1, 1, 0], [0, at(0.19), at(s.end - 0.1), at(s.end)], dur);
        return (
          <motion.svg
            key={i}
            viewBox="0 0 100 100"
            className="absolute inset-0 w-full h-full overflow-visible"
            initial={false}
            animate={running ? { x: x.values, y: y.values, rotate: r.values, opacity: o.values } : { x: 0, y: 0, rotate: 0, opacity: 1 }}
            transition={running ? { x: x.transition, y: y.transition, rotate: r.transition, opacity: o.transition } : { duration: 0 }}
          >
            <clipPath id={`${ids.shard}-${i}`}>
              <polygon points={s.points} />
            </clipPath>
            <g clipPath={`url(#${ids.shard}-${i})`}>
              <use href={`#${ids.waxArt}`} />
            </g>
          </motion.svg>
        );
      })}
      <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full overflow-visible pointer-events-none">
        {CRACKS.map((d, i) => {
          const len = track([0, 0, 1], [0, at(0.1 + i * 0.01), at(0.16)], dur, 'easeOut');
          const op = track([0, 1, 1, 0], [0, at(0.1), at(0.18), at(0.22)], dur);
          return (
            <motion.path
              key={i}
              d={d}
              fill="none"
              stroke="#22040A"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={false}
              animate={running ? { pathLength: len.values, opacity: op.values } : { pathLength: 0, opacity: 0 }}
              transition={running ? { pathLength: len.transition, opacity: op.transition } : { duration: 0 }}
            />
          );
        })}
      </svg>
      {running &&
        CRUMBS.map((c, i) => {
          const times = [0, at(0.18), at(c.end)];
          const ease: Ease[] = ['linear', EASE_GRAVITY];
          const x = track([0, 0, c.dx], times, dur, ease);
          const y = track([0, 0, c.fall], times, dur, ease);
          const o = track([0, 1, 0], times, dur);
          const r = track([0, 0, 90], times, dur);
          return (
            <motion.span
              key={i}
              className="absolute rounded-[40%]"
              style={{ left: `${c.x}%`, top: `${c.y}%`, width: c.r * 2, height: c.r * 2, background: '#6E1626' }}
              initial={{ opacity: 0 }}
              animate={{ x: x.values, y: y.values, opacity: o.values, rotate: r.values }}
              transition={{ x: x.transition, y: y.transition, opacity: o.transition, rotate: r.transition }}
            />
          );
        })}
    </span>
  );
});

// ───────────────────────── 개봉 스테이지 ─────────────────────────

export interface QuestionRevealProps {
  /** 처음 마운트될 때 봉투 상태로 시작할지. 이후 변경은 무시한다 (연출 도중 기록이 바뀌어도 끊기지 않게) */
  sealed: boolean;
  /** 개봉 기록 저장 (터치 즉시 1회) */
  onOpen: () => void;
  /** 질문지 내용 (카테고리·질문 문구). 개봉 전에는 렌더링하지 않는다 */
  sheetContent: React.ReactNode;
  /** 질문지 아래로 이어지는 영역 (진행 상태·답하기) */
  rest: React.ReactNode;
  arrivedText: string;
  openAriaLabel: string;
  /** 연출 속도 배율 (1 = 기본 1.1초, 프리뷰의 슬로 모션 확인용) */
  timeScale?: number;
}

export default function QuestionReveal({
  sealed,
  onOpen,
  sheetContent,
  rest,
  arrivedText,
  openAriaLabel,
  timeScale = 1,
}: QuestionRevealProps) {
  const reduceMotion = useReducedMotion();
  const dur = T * timeScale;
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ids: Ids = useMemo(
    () =>
      Object.fromEntries(
        ['grain', 'soft', 'pocket', 'sideL', 'sideR', 'bottom', 'flapFront', 'flapBack', 'liner', 'wax', 'waxArt', 'pocketClip', 'flapClip', 'shard'].map(
          (k) => [k, `qe-${rawId}-${k}`]
        )
      ),
    [rawId]
  );

  const [phase, setPhase] = useState<Phase>(sealed ? 'sealed' : 'open');
  const [geo, setGeo] = useState<Geo | null>(null);
  const [flapBehind, setFlapBehind] = useState(false);
  const [sheetFront, setSheetFront] = useState(false);
  const [fadeIn, setFadeIn] = useState(false);
  const lock = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const envRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = timers.current;
    return () => list.forEach(clearTimeout);
  }, []);

  const later = (ms: number, fn: () => void) => timers.current.push(setTimeout(fn, ms * timeScale));

  const start = () => {
    if (lock.current || phase !== 'sealed') return; // 중복 터치 방지
    lock.current = true;
    onOpen();
    if (reduceMotion) {
      setFadeIn(true);
      setPhase('open');
      soundEngine.playPaperRustle();
      return;
    }
    const env = envRef.current?.getBoundingClientRect();
    setGeo({ envW: env?.width ?? VB_W, envH: env?.height ?? VB_H, sheetW: 0, sheetH: 0, bodyH: 0 });
    setPhase('opening');
    later(120, () => void hapticFeedback.medium()); // 밀랍이 깨지는 순간
    later(370, () => setFlapBehind(true)); // 덮개가 세워진 뒤 질문지 뒤로
    later(450, () => soundEngine.playPaperRustle()); // 종이가 빠져나오는 소리
    later(780, () => setSheetFront(true)); // 봉투를 빠져나온 질문지는 봉투 앞으로
    later(T * 1000, () => setPhase('open'));
  };

  // 개봉 시작 직후(페인트 전) 질문지·본문 크기를 측정해 연출 좌표를 정한다
  useLayoutEffect(() => {
    if (phase !== 'opening' || !geo || geo.bodyH) return;
    const sheet = sheetRef.current;
    const body = bodyRef.current;
    if (!sheet || !body) return;
    setGeo({ ...geo, sheetW: sheet.offsetWidth, sheetH: sheet.offsetHeight, bodyH: body.offsetHeight });
  }, [phase, geo]);

  const ready = phase === 'opening' && Boolean(geo?.bodyH);

  // ── 연출 좌표·타임라인 (부모가 다시 렌더링돼도 애니메이션이 재시작되지 않도록 메모이즈) ──
  const g = geo ?? { envW: VB_W, envH: VB_H, sheetW: 0, sheetH: 0, bodyH: 0 };
  const d = Math.max(0, g.bodyH - g.envH); // 봉투가 아래로 물러나는 거리 = 최종 높이와의 차이
  const s0 = g.sheetW ? Math.min(1, (g.envW * 0.86) / g.sheetW) : 1;
  const inside = g.envH * 0.5; // 봉투 안에서 질문지 윗변 위치
  const yMid = envOffsetAt(0.45, d) + inside;

  const A = useMemo(() => {
    const still: Transition = { duration: 0 };
    const envY = track([0, 0, d, d + 14], [0, at(0.22), at(0.7), at(0.88)], dur, ['linear', EASE_STANDARD, 'easeIn']);
    const envOpacity = track([1, 1, 0], [0, at(0.66), at(0.86)], dur, 'easeIn');
    const flapOpacity = track([1, 1, 0], [0, at(0.42), at(0.58)], dur);
    const press = track([1, 0.965, 1.012, 1], [0, 0.45, 0.8, 1], 0.18 * timeScale, 'easeOut');
    const stageH = track([g.envH, g.envH, g.bodyH], [0, at(0.22), at(0.7)], dur, ['linear', EASE_STANDARD]);
    const sheetY = track([inside, inside, yMid, 0], [0, at(0.22), at(0.45), at(0.8)], dur, ['linear', 'linear', EASE_OUT_SOFT]);
    // 봉투 폭으로 유지하다가, 질문지가 주머니를 빠져나오고 봉투가 사라지기 시작할 때 넓힌다
    // (넓은 화면에서 질문지가 봉투 밖으로 삐져나오지 않도록).
    const sheetS = track([s0, s0, 1], [0, at(0.64), at(0.9)], dur, ['linear', EASE_OUT_SOFT]);
    const clip = track(['inset(0% 0% 50% 0%)', 'inset(0% 0% 50% 0%)', 'inset(0% 0% 0% 0%)'], [0, at(0.9), at(0.905)], dur);
    const text = track([0, 0, 1], [0, at(0.86), at(1.05)], dur, 'easeOut');
    const fold = track([180, 180, 0], [0, at(0.75), at(1.05)], dur, ['linear', EASE_OUT_SOFT]);
    const foldShade = track([1, 1, 0], [0, at(0.8), at(1.05)], dur);
    const restO = track([0, 0, 1], [0, at(0.84), at(1.08)], dur, 'easeOut');
    const restY = track([8, 8, 0], [0, at(0.84), at(1.08)], dur, 'easeOut');
    const flapR = track([0, 0, 180], [0, at(0.25), at(0.5)], dur, ['linear', [0.45, 0.05, 0.25, 1]]);
    const flapShadow = track([1, 1, 0], [0, at(0.25), at(0.36)], dur);
    const envTransition: Transition = { y: envY.transition, scale: press.transition, opacity: envOpacity.transition };
    return {
      env: (ready
        ? { y: envY.values, scale: press.values, opacity: envOpacity.values }
        : { y: 0, scale: 1, opacity: 1 }) as TargetAndTransition,
      envTransition: ready ? envTransition : still,
      flapTransition: ready ? { ...envTransition, opacity: flapOpacity.transition } : still,
      flapLayer: (ready
        ? { y: envY.values, scale: press.values, opacity: flapOpacity.values }
        : { y: 0, scale: 1, opacity: 1 }) as TargetAndTransition,
      stage: (ready ? { height: stageH.values } : { height: g.envH }) as TargetAndTransition,
      stageTransition: ready ? { height: stageH.transition } : still,
      sheet: (ready ? { y: sheetY.values, scale: sheetS.values } : { y: inside, scale: s0 }) as TargetAndTransition,
      sheetTransition: ready ? { y: sheetY.transition, scale: sheetS.transition } : still,
      clip: (ready ? { clipPath: clip.values } : { clipPath: 'inset(0% 0% 50% 0%)' }) as TargetAndTransition,
      clipTransition: ready ? clip.transition : still,
      text: (ready ? { opacity: text.values } : { opacity: 0 }) as TargetAndTransition,
      textTransition: ready ? text.transition : still,
      fold: (ready ? { rotateX: fold.values } : { rotateX: 180 }) as TargetAndTransition,
      foldTransition: ready ? fold.transition : still,
      foldShade: (ready ? { opacity: foldShade.values } : { opacity: 1 }) as TargetAndTransition,
      foldShadeTransition: ready ? foldShade.transition : still,
      rest: (ready ? { opacity: restO.values, y: restY.values } : { opacity: 0, y: 8 }) as TargetAndTransition,
      restTransition: ready ? { opacity: restO.transition, y: restY.transition } : still,
      flap: (ready ? { rotateX: flapR.values } : { rotateX: 0 }) as TargetAndTransition,
      flapRotateTransition: ready ? flapR.transition : still,
      flapShadow: ready ? { animate: { opacity: flapShadow.values } as TargetAndTransition, transition: flapShadow.transition } : {},
    };
  }, [ready, d, s0, inside, yMid, g.envH, g.bodyH, dur, timeScale]);

  // ── 개봉 완료(또는 재접속): 정적 레이아웃 ──
  if (phase === 'open') {
    return (
      <motion.div
        key="stage-open"
        data-testid="question-stage"
        data-phase="open"
        style={{ height: 'auto' }}
        initial={fadeIn ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
      >
        <div className="space-y-3" data-testid="question-body">
          <QuestionSheetPaper>{sheetContent}</QuestionSheetPaper>
          {rest}
        </div>
      </motion.div>
    );
  }

  const layer = (
    key: string,
    z: number,
    children: React.ReactNode,
    extra?: { animate?: TargetAndTransition; transition?: Transition; style?: React.CSSProperties; ref?: React.Ref<HTMLDivElement> }
  ) => (
    <motion.div
      key={key}
      ref={extra?.ref}
      aria-hidden="true"
      className="absolute top-0"
      style={{ left: ENV_LEFT, width: ENV_WIDTH, aspectRatio: `${VB_W} / ${VB_H}`, zIndex: z, ...extra?.style }}
      initial={false}
      animate={extra?.animate ?? A.env}
      transition={extra?.transition ?? A.envTransition}
    >
      {children}
    </motion.div>
  );

  return (
    <motion.div
      key="stage-envelope"
      data-testid="question-stage"
      data-phase={phase}
      className="relative isolate"
      initial={false}
      style={phase === 'opening' ? { height: g.envH } : undefined}
      animate={phase === 'opening' ? A.stage : undefined}
      transition={A.stageTransition}
    >
      <EnvelopeDefs key="defs" ids={ids} />

      {/* 봉인 상태에서 높이를 잡는 자리 */}
      {phase === 'sealed' && <div key="placeholder" className="mx-auto" style={{ width: ENV_WIDTH, aspectRatio: `${VB_W} / ${VB_H}` }} />}

      {/* 1. 봉투 안쪽 (덮개가 열리면 V자 입구로 보이는 그늘진 면) + 바닥 그림자 */}
      {layer(
        'back',
        0,
        <div
          className="absolute inset-0 rounded-[7px]"
          style={{
            background: 'linear-gradient(to bottom, #D5C3A5 0%, #E0D1B8 45%, #E6D9C3 100%)',
            boxShadow: 'inset 0 10px 14px -10px rgba(70,42,18,0.45), 0 1px 2px rgba(70,45,25,0.12), 0 12px 20px -14px rgba(70,45,25,0.5)',
          }}
        />,
        { ref: envRef }
      )}

      {/* 2. 질문지 (실제 질문 레이아웃) — 개봉을 시작해야 렌더링된다 */}
      {phase === 'opening' && (
        <div
          key="body"
          ref={bodyRef}
          className="space-y-3 relative"
          data-testid="question-body"
          style={{ visibility: geo?.bodyH ? 'visible' : 'hidden' }}
        >
          <motion.div
            ref={sheetRef}
            className="relative"
            style={{ zIndex: sheetFront ? 6 : 2, transformOrigin: '50% 0%', perspective: 900 }}
            initial={false}
            animate={A.sheet}
            transition={A.sheetTransition}
          >
            {/* 접혀 있는 동안 아래 절반은 가려 둔다 */}
            <motion.div
              initial={false}
              animate={A.clip}
              transition={A.clipTransition}
            >
              <QuestionSheetPaper>
                <motion.div
                  initial={false}
                  animate={A.text}
                  transition={A.textTransition}
                >
                  {sheetContent}
                </motion.div>
              </QuestionSheetPaper>
            </motion.div>

            {/* 접힌 아래 절반: 가운데 접힘선을 축으로 펼쳐진다 */}
            <motion.div
              className="absolute inset-x-0 bottom-0 h-1/2"
              style={{ transformOrigin: '50% 0%', transformStyle: 'preserve-3d' }}
              initial={false}
              animate={A.fold}
              transition={A.foldTransition}
            >
              <div
                className="absolute inset-0 rounded-b-[10px] overflow-hidden"
                style={{
                  background: PAPER,
                  backgroundImage: PAPER_LINES,
                  boxShadow: '0 0 0 1px rgba(222,205,180,0.7)',
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                }}
              >
                {/* 펼쳐지는 동안 접힌 면의 그늘이 걷힌다 */}
                <motion.div
                  className="absolute inset-0"
                  style={{ background: 'linear-gradient(to bottom, rgba(110,78,44,0.05), rgba(110,78,44,0.22))' }}
                  initial={false}
                  animate={A.foldShade}
                  transition={A.foldShadeTransition}
                />
              </div>
              <div
                className="absolute inset-0 rounded-t-[10px]"
                style={{
                  background: 'linear-gradient(to top, #F4ECDF, #EFE5D4)',
                  boxShadow: '0 0 0 1px rgba(214,195,166,0.7), 0 2px 4px -2px rgba(70,45,25,0.25)',
                  transform: 'rotateX(180deg)',
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                }}
              />
            </motion.div>
          </motion.div>

          <motion.div
            className="relative"
            style={{ zIndex: 7, pointerEvents: 'none' }}
            initial={false}
            animate={A.rest}
            transition={A.restTransition}
          >
            {rest}
          </motion.div>
        </div>
      )}

      {/* 3. 앞면 포켓 + 안내 문구 */}
      {layer(
        'pocket',
        3,
        <PocketArt
          ids={ids}
          arrivedText={arrivedText}
          flapShadow={A.flapShadow}
        />
      )}

      {/* 4. 덮개: 3D로 뒤로 젖혀진다 (세워진 뒤에는 질문지 뒤로 내려가며 옅어진다) */}
      {layer(
        'flap',
        flapBehind ? 1 : 4,
        <motion.div
          className="absolute inset-x-0 top-0"
          style={{ height: `${(FLAP_H / VB_H) * 100}%`, transformOrigin: '50% 0%', transformStyle: 'preserve-3d' }}
          initial={false}
          animate={A.flap}
          transition={A.flapRotateTransition}
        >
          <FlapFace ids={ids} side="front" />
          <FlapFace ids={ids} side="back" />
        </motion.div>,
        { style: { perspective: 520 }, animate: A.flapLayer, transition: A.flapTransition }
      )}

      {/* 5. 밀랍 봉인 */}
      {layer('seal', 5, <WaxSealArt ids={ids} running={ready} dur={dur} />)}

      {/* 터치 영역: 봉투나 밀랍 어디든 한 번 */}
      {phase === 'sealed' && (
        <button
          key="tap"
          type="button"
          onClick={start}
          aria-label={openAriaLabel}
          data-testid="question-envelope"
          className="absolute top-0 z-10 rounded-[8px] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#6B1724]/40 focus-visible:ring-offset-2"
          style={{
            left: ENV_LEFT,
            width: ENV_WIDTH,
            aspectRatio: `${VB_W} / ${VB_H}`,
            WebkitTapHighlightColor: 'transparent',
            touchAction: 'manipulation',
          }}
        />
      )}
    </motion.div>
  );
}
