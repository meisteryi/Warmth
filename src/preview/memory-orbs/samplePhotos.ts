/**
 * [프리뷰 전용] 가상 커플(지우 · 하린)의 '사진' — 외부 이미지 없이 캔버스로 직접 그린 일러스트
 * (저작권 · 네트워크 의존 없음). 얼굴 왜곡 검수를 위해 인물 정면 일러스트를 포함한다.
 */
export interface SamplePhoto {
  id: string;
  label: string;
  aspect: number; // w/h
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

function sky(ctx: CanvasRenderingContext2D, w: number, h: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function grain(ctx: CanvasRenderingContext2D, w: number, h: number, seed = 7) {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  ctx.globalAlpha = 0.05;
  for (let i = 0; i < (w * h) / 90; i++) {
    ctx.fillStyle = r() > 0.5 ? '#fff' : '#000';
    ctx.fillRect(r() * w, r() * h, 1.5, 1.5);
  }
  ctx.globalAlpha = 1;
}

export const SAMPLE_PHOTOS: SamplePhoto[] = [
  {
    id: 'sunset-river',
    label: '한강 노을 · 두 사람',
    aspect: 4 / 3,
    draw(ctx, w, h) {
      sky(ctx, w, h, [[0, '#F7B48A'], [0.45, '#F59A8B'], [0.62, '#C98AA6'], [0.63, '#6D5A86'], [1, '#3E3858']]);
      const sun = ctx.createRadialGradient(w * 0.62, h * 0.56, 0, w * 0.62, h * 0.56, w * 0.22);
      sun.addColorStop(0, 'rgba(255,240,200,1)');
      sun.addColorStop(0.25, 'rgba(255,214,160,0.9)');
      sun.addColorStop(1, 'rgba(255,190,150,0)');
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,220,180,0.35)';
      for (let i = 0; i < 14; i++) ctx.fillRect(w * 0.48 + Math.sin(i) * 30, h * (0.66 + i * 0.022), w * (0.28 - i * 0.012), 3);
      // 다리
      ctx.fillStyle = '#4A3B5C';
      ctx.fillRect(0, h * 0.6, w, h * 0.025);
      for (let i = 0; i < 9; i++) ctx.fillRect(i * w * 0.125, h * 0.6, w * 0.018, h * 0.07);
      // 두 사람 실루엣
      const person = (x: number, s: number) => {
        ctx.fillStyle = '#2E2238';
        ctx.beginPath();
        ctx.arc(x, h * 0.66 - s * 1.9, s * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(x, h * 0.66 - s * 0.6, s * 0.55, s * 1.05, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x - s * 0.35, h * 0.66 - s * 0.2, s * 0.7, s * 1.4);
      };
      ctx.save();
      ctx.translate(0, h * 0.2);
      person(w * 0.3, h * 0.1);
      person(w * 0.39, h * 0.092);
      ctx.fillStyle = '#2E2238';
      ctx.fillRect(w * 0.32, h * 0.66 - h * 0.06, w * 0.06, h * 0.012);
      ctx.restore();
      grain(ctx, w, h);
    },
  },
  {
    id: 'portrait',
    label: '하린 정면 (얼굴 왜곡 검수)',
    aspect: 3 / 4,
    draw(ctx, w, h) {
      sky(ctx, w, h, [[0, '#F6E7D7'], [1, '#E9C9B7']]);
      // 창빛 보케
      for (let i = 0; i < 18; i++) {
        const g = ctx.createRadialGradient((i * 97) % w, ((i * 53) % (h * 0.5)), 0, (i * 97) % w, ((i * 53) % (h * 0.5)), 40);
        g.addColorStop(0, 'rgba(255,250,235,0.55)');
        g.addColorStop(1, 'rgba(255,250,235,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      const cx = w * 0.5;
      const cy = h * 0.44;
      // 머리카락 (뒤)
      ctx.fillStyle = '#3B2A26';
      ctx.beginPath();
      ctx.ellipse(cx, cy - h * 0.02, w * 0.3, h * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - w * 0.3, cy, w * 0.6, h * 0.3);
      // 어깨 · 니트
      ctx.fillStyle = '#C9707C';
      ctx.beginPath();
      ctx.ellipse(cx, h * 1.0, w * 0.48, h * 0.26, 0, Math.PI, 0);
      ctx.fill();
      // 목
      ctx.fillStyle = '#EFC4A8';
      ctx.fillRect(cx - w * 0.07, cy + h * 0.15, w * 0.14, h * 0.12);
      // 얼굴
      ctx.fillStyle = '#F6D3BA';
      ctx.beginPath();
      ctx.ellipse(cx, cy, w * 0.2, h * 0.19, 0, 0, Math.PI * 2);
      ctx.fill();
      // 앞머리
      ctx.fillStyle = '#3B2A26';
      ctx.beginPath();
      ctx.ellipse(cx - w * 0.06, cy - h * 0.15, w * 0.2, h * 0.07, -0.3, 0, Math.PI * 2);
      ctx.fill();
      // 눈 (정확한 원 → 왜곡 판단용)
      ctx.fillStyle = '#2B1E1C';
      for (const dx of [-0.075, 0.075]) {
        ctx.beginPath();
        ctx.arc(cx + w * dx, cy - h * 0.005, w * 0.022, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(cx + w * dx + w * 0.007, cy - h * 0.011, w * 0.007, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2B1E1C';
      }
      // 볼 · 입
      ctx.fillStyle = 'rgba(240,140,140,0.35)';
      for (const dx of [-0.11, 0.11]) {
        ctx.beginPath();
        ctx.ellipse(cx + w * dx, cy + h * 0.055, w * 0.04, h * 0.02, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#B85C5C';
      ctx.lineWidth = w * 0.012;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy + h * 0.07, w * 0.05, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
      grain(ctx, w, h, 3);
    },
  },
  {
    id: 'latte',
    label: '창가 카페 라떼',
    aspect: 1,
    draw(ctx, w, h) {
      sky(ctx, w, h, [[0, '#E8D2B8'], [0.55, '#D9B896'], [0.56, '#8A5A3E'], [1, '#6E4430']]);
      // 창
      ctx.fillStyle = 'rgba(255,250,240,0.55)';
      ctx.fillRect(w * 0.08, h * 0.06, w * 0.38, h * 0.4);
      ctx.fillRect(w * 0.5, h * 0.06, w * 0.38, h * 0.4);
      // 컵
      ctx.fillStyle = '#FBF6EF';
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.66, w * 0.3, h * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#C08A5C';
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.64, w * 0.24, h * 0.095, 0, 0, Math.PI * 2);
      ctx.fill();
      // 하트 라떼아트
      ctx.fillStyle = '#F6E9D8';
      ctx.beginPath();
      const hx = w * 0.5;
      const hy = h * 0.645;
      ctx.moveTo(hx, hy + h * 0.05);
      ctx.bezierCurveTo(hx - w * 0.16, hy - h * 0.02, hx - w * 0.06, hy - h * 0.08, hx, hy - h * 0.025);
      ctx.bezierCurveTo(hx + w * 0.06, hy - h * 0.08, hx + w * 0.16, hy - h * 0.02, hx, hy + h * 0.05);
      ctx.fill();
      grain(ctx, w, h, 11);
    },
  },
  {
    id: 'cherry',
    label: '벚꽃길 (세로 사진)',
    aspect: 9 / 16,
    draw(ctx, w, h) {
      sky(ctx, w, h, [[0, '#CFE3F4'], [0.5, '#F6DDE6'], [1, '#E7C7B0']]);
      ctx.fillStyle = '#C9A98E';
      ctx.beginPath();
      ctx.moveTo(w * 0.42, h);
      ctx.lineTo(w * 0.49, h * 0.5);
      ctx.lineTo(w * 0.51, h * 0.5);
      ctx.lineTo(w * 0.58, h);
      ctx.fill();
      let s = 5;
      const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 260; i++) {
        const side = r() > 0.5 ? 1 : -1;
        const y = r() * h * 0.75;
        const x = w * 0.5 + side * (w * 0.08 + r() * w * 0.45) * (0.4 + (y / h) * 0.9);
        ctx.fillStyle = `rgba(${240 + r() * 15},${170 + r() * 40},${190 + r() * 30},${0.55 + r() * 0.4})`;
        ctx.beginPath();
        ctx.arc(x, y, 6 + r() * 16, 0, Math.PI * 2);
        ctx.fill();
      }
      grain(ctx, w, h, 9);
    },
  },
];

const cache = new Map<string, HTMLCanvasElement>();

/** 긴 변 maxSide 로 그린 캔버스 (같은 id 는 재사용) */
export function renderSamplePhoto(id: string, maxSide = 768): HTMLCanvasElement | null {
  const p = SAMPLE_PHOTOS.find((x) => x.id === id);
  if (!p || typeof document === 'undefined') return null;
  const key = `${id}@${maxSide}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = p.aspect >= 1 ? maxSide : Math.round(maxSide * p.aspect);
  c.height = p.aspect >= 1 ? Math.round(maxSide / p.aspect) : maxSide;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  p.draw(ctx, c.width, c.height);
  cache.set(key, c);
  return c;
}
