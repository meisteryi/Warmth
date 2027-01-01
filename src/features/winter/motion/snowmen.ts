/** 홈 눈사람의 생성 · 대기 · 융설 자세 */
import { HEART, SNOWMEN } from '../config';
import { clamp, smooth } from '../render/noise';
import { basePose, type Heart, type ManPose } from '../render/glRenderer';

/** 만들어지는 정도 b(0~1) → 부품별 진행 */
function applyBuild(m: ManPose, b: number) {
  const body = smooth(0, 0.3, b) * 0.62 + smooth(0.3, 0.46, b) * 0.38;
  m.body = body;
  m.head = smooth(0.14, 0.36, b) * 0.66 + smooth(0.34, 0.48, b) * 0.34;
  m.arc = clamp((b - 0.48) / 0.18);
  m.eyes = smooth(0.67, 0.74, b);
  m.nose = smooth(0.71, 0.79, b);
  m.scarf = clamp((b - 0.74) / 0.17);
  m.buttons = smooth(0.8, 0.87, b);
  m.armL *= smooth(0.82, 0.92, b);
  m.armR *= smooth(0.84, 0.94, b);
}

const RATE = 0.36; // 완성까지 약 2.8초

export class SnowmanDirector {
  b = [0, 0];
  private latched = [false, false];
  private heart = 0;
  private t = 0;
  private blinkAt = [2.2, 3.7];
  private blink = [9, 9];
  private gustAt = 1.5;
  private gust = 9;
  private nodAt = 6;
  private nod = 9;
  private key = '';

  reset() { this.b = [0, 0]; this.latched = [false, false]; this.heart = 0; this.key = ''; }

  private want(depth: number, i: 0 | 1): number {
    const [from, full] = SNOWMEN[i];
    if (depth >= full) this.latched[i] = true;
    if (this.latched[i]) return 1;
    return depth < from ? 0 : 0.12 + 0.32 * clamp((depth - from) / (full - from));
  }

  /** 구간 이동: 연출 없이 해당 상태로 */
  snap(depth: number, melt: number, peak: number) {
    this.reset();
    // 이번에 가장 높이 쌓였을 때까지 만들어진 눈사람을 그대로 둔다
    if (depth >= 0.15) this.b = [this.want(peak, 0), this.want(peak, 1)];
    this.heart = depth >= HEART[0] && melt <= 0.02 && this.b[1] >= 1 ? 1 : 0;
  }

  /** @returns 다시 그릴 자세 또는 변화가 없으면 null */
  step(dt: number, depth: number, melt: number, remain: number, snowing: boolean, peak: number): { men: ManPose[]; heart: Heart | null; empty: boolean } | null {
    this.t += dt;
    if (depth < 0.15) { peak = 0; if (this.b[0] || this.b[1]) this.reset(); }
    for (const i of [0, 1] as const) {
      const melting = melt > 0.02 && !snowing;
      const w = melting ? (this.latched[i] ? 1 : Math.min(this.b[i], this.want(peak, i))) : this.want(peak, i);
      this.b[i] += clamp(w - this.b[i], -RATE * dt, RATE * dt);
    }
    const [b1, b2] = this.b;
    const wantHeart = melt <= 0.02 && b2 >= 1 && depth >= HEART[this.heart > 0 ? 1 : 0] ? 1 : 0;
    this.heart = clamp(this.heart + (wantHeart ? 1.1 : -1.6) * dt * (wantHeart === this.heart ? 0 : 1));

    // 대기 동작: 드문 깜빡임 · 약한 바람 · 아주 가끔 고개
    for (const i of [0, 1]) {
      this.blink[i] += dt;
      if (this.t > this.blinkAt[i]) { this.blink[i] = 0; this.blinkAt[i] = this.t + 3.6 + Math.random() * 4.5; }
    }
    this.gust += dt; this.nod += dt;
    if (this.t > this.gustAt) { this.gust = 0; this.gustAt = this.t + 5 + Math.random() * 4; }
    if (this.t > this.nodAt) { this.nod = 0; this.nodAt = this.t + 11 + Math.random() * 7; }
    const bl = (i: number) => { const u = this.blink[i]; return u < 0.22 ? smooth(0, 0.08, u) * (1 - smooth(0.12, 0.22, u)) : 0; };
    const env = this.gust < 2.4 ? Math.sin((this.gust / 2.4) * Math.PI) : 0;
    const sway = (ph: number) => env * Math.sin(this.gust * 6.2 + ph) * 0.55;
    const nod = this.nod < 2.2 ? Math.sin((this.nod / 2.2) * Math.PI) * 0.07 : 0;

    const pair = smooth(0.86, 1, b2) * (1 - smooth(0.1, 0.4, melt));
    const near = smooth(0.05, 0.3, b2);
    const late = smooth(0.03, 0.42, remain);
    const shrink = (1 - 0.12 * melt) * (melt > 0 ? late : 1);
    const settle = (b: number) => smooth(0.9, 1, b);
    const m1 = basePose({
      x: 21, height: 26.5 * shrink, seed: 3, side: 1, melt,
      tilt: (0.12 + 0.07 * pair + nod) * settle(b1), turn: -0.12 + 0.34 * smooth(0.5, 0.95, b2), lean: 0.05 * pair,
      armR: 1 - near, blink: bl(0), sway: sway(0),
    });
    const m2 = basePose({
      x: 43.5, height: 29.5 * shrink, seed: 8, side: 1, melt,
      tilt: (-0.1 - 0.06 * pair - nod * 0.8) * settle(b2), turn: -0.32, lean: -0.045 * pair,
      armL: 0, blink: bl(1), sway: sway(0.9),
    });
    applyBuild(m1, b1);
    applyBuild(m2, b2);
    const men = [m1, m2].filter((m) => m.body > 0.02 && m.height > 1.5);
    const hs = this.heart * this.heart * (3 - 2 * this.heart);
    const heart = hs > 0.02 ? { x: 32, y: 8 - (1 - hs) * 2.5, size: 7.4 * hs } : null;
    const key = men.map((m) => Object.values(m).map((v) => v.toFixed(2)).join()).join('|') + hs.toFixed(2);
    if (key === this.key) return null;
    this.key = key;
    return { men, heart, empty: !men.length };
  }
}
