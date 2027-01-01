'use client';

/**
 * 홈 화면의 눈. React 로는 아무것도 그리지 않고, 카드 위치를 읽어 별도 레이어에만 그린다.
 * 카운트다운 · Firebase 갱신으로 홈이 다시 렌더링되어도 이 컴포넌트의 장면은 그대로 유지된다.
 */
import { memo, useEffect, type RefObject } from 'react';
import FeatureBoundary from '@/components/FeatureBoundary';
import { WINTER_ENABLED } from '../flags';
import type { HomeScene } from '../motion/homeScene';
import { refreshWinter, reopenFrom, saveSeen, winterNow } from './weather';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(r));

/** 카드 등장 모션이 끝나 위치가 멈출 때까지 기다린다 */
async function settled(main: HTMLElement, off: () => boolean): Promise<boolean> {
  let same = 0;
  let prev = '';
  for (let i = 0; i < 300 && !off(); i++) {
    const cards = [...main.querySelectorAll<HTMLElement>('[data-snow-card]')];
    const key = cards.map((c) => { const r = c.getBoundingClientRect(); return `${r.left.toFixed(1)},${r.top.toFixed(1)},${getComputedStyle(c).opacity}`; }).join('|');
    same = key && key === prev ? same + 1 : 0;
    if (same >= 4 && cards.every((c) => getComputedStyle(c).opacity === '1')) return true;
    prev = key;
    await frame();
  }
  return false;
}

const Inner = memo(function WinterHomeInner({ mainRef, roomCode, active }: { mainRef: RefObject<HTMLElement | null>; roomCode: string; active: boolean }) {
  // 예보 기록: 홈이 아니어도 받아 둔다
  useEffect(() => {
    if (!roomCode) return;
    const go = () => { if (!document.hidden) void refreshWinter(roomCode); };
    // 로그인 · 편지 동기화가 먼저 끝나도록 조금 뒤에 받는다
    const first = setTimeout(go, 1200);
    const timer = setInterval(go, 5 * 60000);
    document.addEventListener('visibilitychange', go);
    return () => { clearTimeout(first); clearInterval(timer); document.removeEventListener('visibilitychange', go); };
  }, [roomCode]);

  useEffect(() => {
    const main = mainRef.current;
    if (!active || !roomCode || !main?.parentElement) return;
    let off = false;
    let scene: HomeScene | null = null;
    let making = false;
    let sawAt = 0;
    const started = performance.now();

    const check = async () => {
      if (off || making) return;
      const now = winterNow(roomCode);
      if (scene) {
        if (!now.snowing && now.depth <= 0 && scene.current.depth <= 0 && scene.calm) { scene.dispose(); scene = null; }
        else if (!document.hidden && performance.now() - sawAt > 8000) { sawAt = performance.now(); saveSeen(roomCode, scene.current); }
        return;
      }
      if (document.hidden || (!now.snowing && now.depth <= 0)) return;
      making = true;
      try {
        const [{ HomeScene: Scene }, { SnowGL }] = await Promise.all([import('../motion/homeScene'), import('../render/glRenderer')]);
        const [ok] = await Promise.all([settled(main, () => off), Promise.race([SnowGL.warm(), wait(2500)])]);
        if (off || !ok || !main.parentElement) return;
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const at = winterNow(roomCode);
        const s = new Scene(main, main.parentElement, still);
        s.show(false, 0);
        s.follow(() => winterNow(roomCode), still ? null : reopenFrom(roomCode, at));
        s.start();
        // 스플래시 아래에서 준비됐으면 바로, 아니면 살짝 스며들듯 나타난다
        void main.offsetHeight;
        s.show(true, performance.now() - started < 900 ? 0 : 280);
        scene = s;
        sawAt = performance.now();
        if (process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST || process.env.WARMTH_LAB) (window as unknown as { __winterApp?: unknown }).__winterApp = s;
      } catch (e) {
        console.warn('[winter] scene skipped', e);
      } finally { making = false; }
    };
    void check();
    const timer = setInterval(() => void check(), 1000);
    const onHide = () => { if (document.hidden && scene) saveSeen(roomCode, scene.current); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      off = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      if (!scene) return;
      const s = scene;
      saveSeen(roomCode, s.current);
      s.show(false, 160);
      setTimeout(() => s.dispose(), 180);
    };
  }, [active, roomCode, mainRef]);
  return null;
});

export function WinterHome(p: { mainRef: RefObject<HTMLElement | null>; roomCode: string; active: boolean }) {
  return WINTER_ENABLED ? <FeatureBoundary name="Winter"><Inner {...p} /></FeatureBoundary> : null;
}
