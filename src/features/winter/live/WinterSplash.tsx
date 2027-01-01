'use client';

/**
 * 스플래시의 눈 쌓인 인장 (C안 · 머리 위로 톡).
 * 첫 페인트에는 미리 그려 둔 첫 장면 그림을 보여 주고, 준비되는 대로 같은 모습에서 움직임을 이어 간다.
 * 스플래시가 보이는 시간에는 영향을 주지 않는다.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { isWinterSplashSeason, WINTER_ENABLED } from '../flags';
import { SplashScene } from '../motion/splashScene';
import { SnowGL } from '../render/glRenderer';
import { winterNow } from './weather';

// 이 파일을 읽는 순간 그래픽 준비를 시작해, 짧은 스플래시에서도 핵심 장면이 보이게 한다
const inSeason = typeof window !== 'undefined' && WINTER_ENABLED && isWinterSplashSeason(Date.now());
if (inSeason) void SnowGL.warm();

export function WinterSeal({ children }: { children: ReactNode }) {
  return (
    <div data-winter-seal="" className="relative" style={{ transformOrigin: '50% 82%' }}>
      {children}
      {WINTER_ENABLED && <div data-winter-poster="" aria-hidden="true" className="winter-poster" />}
    </div>
  );
}

export function WinterSplash({ roomCode }: { roomCode: string }) {
  const air = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = air.current;
    const root = cv?.parentElement;
    const icon = root?.querySelector<HTMLElement>('[data-winter-seal]');
    if (!inSeason || !cv || !root || !icon || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let off = false;
    let scene: SplashScene | null = null;
    const onResize = () => scene?.resize();
    void SnowGL.warm().then(() => {
      if (off || !SnowGL.get()) return;
      try {
        scene = new SplashScene('C', icon, cv, root, { snowing: winterNow(roomCode).snowing, loop: false, lead: 1.5 });
        const poster = icon.querySelector<HTMLElement>('[data-winter-poster]');
        if (poster) poster.style.display = 'none';
        if (process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST || process.env.WARMTH_LAB) (window as unknown as { __winterSplash?: unknown }).__winterSplash = { scene, at: performance.now() };
      } catch (e) { console.warn('[winter] splash skipped', e); }
    });
    window.addEventListener('resize', onResize);
    return () => { off = true; window.removeEventListener('resize', onResize); scene?.dispose(); };
    // 스플래시는 한 번만 뜬다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return WINTER_ENABLED ? <canvas ref={air} aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none" /> : null;
}
