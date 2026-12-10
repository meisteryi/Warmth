/**
 * 조립 제스처 엔진 — 한 손 엄지 조작 · 실패 없음 · 자석 흡착 · 디텐트 저항 · 자동 조립 · 건너뛰기
 *
 * 각 제스처는 같은 인터페이스(down/move/up/tick/draw/autoStep)를 구현한다.
 * 화면 위 2D 캔버스(HUD)에 목표 표시·게이지·콘솔 위젯(레버·스위치·버튼·다이얼·슬라이더·열쇠)을 그린다.
 * 3D 기준점은 매 프레임 카메라로 투영하므로 카메라가 움직여도 목표가 따라간다.
 */
import * as THREE from 'three';
import type { GestureStep } from '@/features/our-universe/assemblySpec';
import type { HapticKit, LoopHandle, SoundKit } from './feedback';

export interface StepCtx {
  from?: () => THREE.Vector3;
  to?: () => THREE.Vector3;
  center?: () => THREE.Vector3;
  points?: () => THREE.Vector3[];
  /** 진행도 0..1 (+ 보조 정보) */
  onProgress?: (k: number, info?: { point?: THREE.Vector3; item?: number; value?: number }) => void;
  onItem?: (i: number) => void;
  onDetent?: (i: number) => void;
  /** 제스처 중 연속음 종류 */
  loop?: 'tension' | 'grind' | 'turbine' | 'hydraulic_hold' | 'charge' | 'flow';
  /** slider: 왕복 횟수(동기화 보정) / tune: 최고점 위치(0..1) */
  trips?: number;
  peak?: number;
  /** 결합 소리 (기본 thunk) */
  lockSound?: Parameters<SoundKit['play']>[0];
}

export interface GestureEnv {
  camera: THREE.Camera;
  sound: SoundKit;
  haptic: HapticKit;
  /** CSS px 단위 화면 크기 */
  size: () => { w: number; h: number; bottom: number };
  wake: () => void;
  /** 손가락이 화면에 닿아 있는 동안 true (해상도 조정 보류·프레임 통계용) */
  interact?: (on: boolean) => void;
}

type P = { x: number; y: number };
const v2 = (x = 0, y = 0): P => ({ x, y });
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => 1 - Math.pow(1 - x, 3);

const C = {
  panel: 'rgba(20,17,15,0.74)',
  edge: 'rgba(255,232,205,0.16)',
  text: '#f4efe6',
  dim: 'rgba(244,239,230,0.55)',
  amber: '#e8b27e',
  amberGlow: 'rgba(232,178,126,0.55)',
  ok: '#a6e8bf',
  cool: '#9fd3ff',
};

abstract class Gesture {
  done = false;
  /** 자석 흡착 등 사용자의 손을 떠나 진행 중 */
  locked = false;
  progress = 0;
  pointer: P | null = null;
  idle = 0;
  protected loopH: LoopHandle | null = null;
  constructor(protected step: GestureStep, protected ctx: StepCtx, protected env: GestureEnv) {}
  protected proj(v: THREE.Vector3): P {
    const p = v.clone().project(this.env.camera);
    const { w, h } = this.env.size();
    return v2((p.x * 0.5 + 0.5) * w, (-p.y * 0.5 + 0.5) * h);
  }
  protected finish(sound: Parameters<SoundKit['play']>[0] | null = 'thunk', haptic: Parameters<HapticKit['fire']>[0] = 'heavy_lock') {
    if (this.done) return;
    this.done = true;
    this.loopH?.stop(0.25);
    if (sound) this.env.sound.play(sound);
    this.env.haptic.fire(haptic);
  }
  down(_p: P) {}
  move(_p: P) {}
  up(_p: P) {}
  abstract tick(dt: number): void;
  abstract autoStep(dt: number): void;
  abstract draw(g: CanvasRenderingContext2D, t: number): void;
  /** 유휴 시 보여 줄 손가락 힌트 위치 (주기 t 0..1) */
  hint(_t: number): P | null {
    return null;
  }
  /** 화면 하단 콘솔 영역 사용 여부 */
  console = false;
  dispose() {
    this.loopH?.stop(0.2);
  }
  /** 건너뛰기: 즉시 완료 상태로 */
  skip() {
    this.progress = 1;
    this.ctx.onProgress?.(1);
    this.done = true;
    this.loopH?.stop(0.1);
  }
}

// ───────────────────────── 부품 밀어 넣기 (자석 흡착) ─────────────────────────
class DragG extends Gesture {
  private start: P | null = null;
  private base = 0;
  private magnet = false;
  private hitch = 0;
  /** 저항 구간을 한 번만 거치도록 (진동 중 93% 아래로 내려가도 다시 걸리지 않게) */
  private hitched = false;
  private lastDetent = 0;
  /** 출발점 - 결합점 (3D, 제스처 시작 시 한 번 기록) — 결합 경로는 직선이라 진행 중에도 불변 */
  private full3: THREE.Vector3 | null = null;
  /**
   * 화면 매핑: 출발점(a) → 결합점(b) 을 '고정된 3D 직선'의 투영으로 계산.
   * 예전엔 현재 부품 위치→결합점을 매 프레임 재서, 부품이 다가올수록 길이가 줄고
   * 24px 미만이면 기본 방향(아래)으로 바뀌어 힌트·조작 방향이 반대로 뒤집혔다.
   */
  private screenDir() {
    const to = (this.ctx.to as () => THREE.Vector3)();
    if (!this.full3) this.full3 = (this.ctx.from as () => THREE.Vector3)().clone().sub(to).divideScalar(Math.max(0.05, 1 - this.progress));
    const a = this.proj(to.clone().add(this.full3));
    const b = this.proj(to);
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len = Math.hypot(dx, dy);
    // 카메라 쪽으로 다가오는 방향이면 화면상 길이가 짧다 → 최소 길이·기본 방향 보정
    if (len < 24) {
      dx = 0;
      dy = 1;
      len = 1;
    }
    const L = Math.max(140, Math.min(320, len));
    return { a, b, ux: dx / len, uy: dy / len, L };
  }
  /** 터치 동안 고정되는 화면 매핑 (손 아래에서 방향·길이가 바뀌지 않게) */
  private grip: { ux: number; uy: number; L: number } | null = null;
  down(p: P) {
    if (this.magnet) return;
    this.start = p;
    this.base = this.progress;
    // 손을 뗄 때까지 화면 매핑 고정
    const d = this.screenDir();
    this.grip = { ux: d.ux, uy: d.uy, L: d.L };
    this.env.sound.play('clunk_light', { gain: 0.4 });
    this.env.haptic.fire('tick');
    this.loopH ??= this.env.sound.loop(this.ctx.loop ?? 'tension');
  }
  move(p: P) {
    if (!this.start || this.magnet) return;
    const d = this.grip ?? this.screenDir();
    const along = (p.x - this.start.x) * d.ux + (p.y - this.start.y) * d.uy;
    this.setP(clamp01(this.base + along / d.L));
  }
  up() {
    this.start = null;
    this.grip = null;
    if (!this.magnet) this.loopH?.set({ gain: 0.0 });
  }
  private setP(k: number) {
    this.progress = k;
    this.ctx.onProgress?.(k);
    this.loopH?.set({ gain: 0.05 + k * 0.12, pitch: 1 + k * 0.6 });
    const det = Math.floor(k * 6);
    if (det > this.lastDetent) {
      this.lastDetent = det;
      this.env.haptic.fire('tick');
    }
    // 자석 구간: 72% 를 넘으면 스스로 빨려 들어간다
    if (k >= 0.72 && !this.magnet) {
      this.magnet = true;
      this.locked = true;
      this.env.sound.play('magnet');
      this.env.haptic.fire('snap');
    }
  }
  tick(dt: number) {
    if (this.done) return;
    if (this.magnet) {
      // 흡착 → 결합 직전(93%) 짧은 저항 → 묵직한 결합
      if (!this.hitched) {
        this.progress = Math.min(0.93, this.progress + dt * (0.5 + (this.progress - 0.7) * 3));
        if (this.progress >= 0.93) {
          this.hitched = true;
          this.hitch = 0.16;
          this.env.haptic.fire('resist');
          this.env.sound.play('scrape', { gain: 0.5 });
        }
      } else if (this.hitch > 0) {
        this.hitch -= dt;
        // 결합 직전 한 번의 묵직한 저항: 살짝 밀렸다가(0.4%) 다시 들어가는 단일 곡선 (10Hz 진동 대신)
        const u = 1 - Math.max(0, this.hitch) / 0.16;
        this.progress = 0.93 - 0.004 * Math.sin(u * Math.PI);
      } else {
        this.progress = Math.min(1, this.progress + dt * 1.6);
        if (this.progress >= 1) {
          this.ctx.onProgress?.(1);
          this.finish(this.ctx.lockSound ?? 'thunk', 'heavy_lock');
          return;
        }
      }
      this.ctx.onProgress?.(this.progress);
      this.loopH?.set({ gain: 0.18, pitch: 1.6 + this.progress * 0.5 });
    } else if (!this.start && this.progress > 0) {
      // 손을 떼면 살짝만 되돌아온다(관성) — 처음부터 다시 할 필요 없음
      const rest = Math.max(0, this.base - 0.04);
      if (this.progress > rest) {
        this.progress = Math.max(rest, this.progress - dt * 0.15);
        this.ctx.onProgress?.(this.progress);
      }
    }
  }
  autoStep(dt: number) {
    if (!this.magnet) {
      this.loopH ??= this.env.sound.loop(this.ctx.loop ?? 'tension');
      this.setP(Math.min(1, this.progress + dt * 0.55));
    }
    this.tick(dt);
  }
  hint(t: number) {
    const d = this.screenDir();
    const k = ease(Math.min(1, t * 1.4));
    // 트랙 위 현재 진행 지점에서 남은 길이만큼 (자석 구간까지 넉넉히)
    const s = d.L * (this.progress + Math.min(0.8, 1 - this.progress + 0.05) * k);
    return v2(d.a.x + d.ux * s, d.a.y + d.uy * s);
  }
  draw(g: CanvasRenderingContext2D, t: number) {
    const d = this.screenDir();
    const b = d.b;
    // 목표 결합 위치: 맥동하는 링 + 자석 구간 표시
    const pulse = 0.5 + 0.5 * Math.sin(t * 4);
    g.save();
    g.strokeStyle = this.magnet ? C.ok : C.amber;
    g.globalAlpha = 0.5 + pulse * 0.4;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(b.x, b.y, 22 + pulse * 6, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 0.9;
    // 진행 화살표 트랙
    const a = d.a;
    const ex = a.x + d.ux * d.L;
    const ey = a.y + d.uy * d.L;
    g.setLineDash([4, 7]);
    g.strokeStyle = C.dim;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(ex, ey);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = this.magnet ? C.ok : C.amber;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(a.x + d.ux * d.L * this.progress, a.y + d.uy * d.L * this.progress);
    g.stroke();
    // 자석 구간 눈금
    const mx = a.x + d.ux * d.L * 0.72;
    const my = a.y + d.uy * d.L * 0.72;
    g.fillStyle = C.ok;
    g.beginPath();
    g.arc(mx, my, 3, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}

// ───────────────────────── 회전 체결 (래칫) — 3D 위치 또는 콘솔 다이얼 ─────────────────────────
class RotaryG extends Gesture {
  private last: number | null = null;
  private acc = 0;
  private det = 0;
  private resist = 0;
  /** tune: 신호 세기 유지 시간 */
  private hold = 0;
  constructor(step: GestureStep, ctx: StepCtx, env: GestureEnv, private mode: 'twist' | 'valve' | 'tune' | 'key') {
    super(step, ctx, env);
    this.console = mode !== 'twist';
  }
  private target() {
    return ((this.step.angle ?? (this.mode === 'tune' ? 300 : 90)) * Math.PI) / 180;
  }
  center(): P {
    if (this.mode === 'twist' && this.ctx.center) return this.proj(this.ctx.center());
    const { w, h, bottom } = this.env.size();
    return v2(w / 2, h - bottom - 96);
  }
  radius() {
    return this.mode === 'twist' ? 74 : 60;
  }
  down(p: P) {
    const c = this.center();
    this.last = Math.atan2(p.y - c.y, p.x - c.x);
    this.loopH ??= this.mode === 'valve' ? this.env.sound.loop('flow') : this.mode === 'tune' ? this.env.sound.loop('tension') : null;
    this.env.haptic.fire('tick');
  }
  move(p: P) {
    if (this.last === null || this.done) return;
    const c = this.center();
    if (dist(p, c) < 14) return;
    const a = Math.atan2(p.y - c.y, p.x - c.x);
    let d = a - this.last;
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    this.last = a;
    this.turn(d);
  }
  up() {
    this.last = null;
  }
  private turn(d: number) {
    const T = this.target();
    if (this.mode === 'tune') {
      this.acc = Math.max(0, Math.min(T, this.acc + d));
      this.progress = this.acc / T;
      const s = this.signal();
      this.ctx.onProgress?.(this.progress, { value: s });
      this.loopH?.set({ gain: 0.03 + s * 0.12, pitch: 0.8 + s * 0.9 });
      const step = Math.floor((this.acc * 180) / Math.PI / 8);
      if (step !== this.det) {
        this.det = step;
        this.env.sound.play('click_fine', { gain: 0.3 + s * 0.6, pitch: 0.8 + s * 0.5 });
        if (s > 0.5) this.env.haptic.fire('tick');
      }
      return;
    }
    // 시계 방향 우선이지만 반대로 돌려도 인정 (헷갈림 방지)
    let dd = Math.abs(d);
    const near = this.acc / T > 0.85;
    if (near) {
      // 결합 직전 저항: 손 움직임의 55% 만 반영
      dd *= 0.55;
      this.resist += dd;
      if (this.resist > 0.12) {
        this.resist = 0;
        this.env.haptic.fire('resist');
      }
    }
    this.acc = Math.min(T, this.acc + dd);
    this.progress = this.acc / T;
    this.ctx.onProgress?.(this.progress);
    this.loopH?.set({ gain: 0.08 + this.progress * 0.1, tone: 0.8 + this.progress });
    const det = ((this.step.detent ?? 15) * Math.PI) / 180;
    const i = Math.floor(this.acc / det);
    if (i > this.det) {
      this.det = i;
      this.ctx.onDetent?.(i);
      this.env.sound.play(this.mode === 'key' ? 'click_fine' : 'ratchet', { pitch: 0.9 + this.progress * 0.25, gain: 0.7 });
      this.env.haptic.fire('detent');
    }
    if (this.progress >= 1) this.finish(this.mode === 'valve' ? 'valve' : this.mode === 'key' ? 'latch' : 'thunk', 'heavy_lock');
  }
  private signal() {
    const peak = this.ctx.peak ?? 0.68;
    const x = this.progress - peak;
    return Math.exp(-(x * x) / (2 * 0.07 * 0.07)) * 0.97 + 0.03 * Math.random();
  }
  tick(dt: number) {
    if (this.mode === 'tune' && !this.done) {
      const s = this.signal();
      if (s > 0.86) {
        this.hold += dt;
        if (this.hold > 0.55) {
          this.ctx.onProgress?.(this.progress, { value: 1 });
          this.finish('ping_signal', 'success');
        }
      } else this.hold = 0;
    }
  }
  autoStep(dt: number) {
    if (this.mode === 'tune') {
      const peak = (this.ctx.peak ?? 0.68) * this.target();
      const d = peak - this.acc;
      if (Math.abs(d) > 0.01) this.turn(Math.sign(d) * Math.min(Math.abs(d), dt * 1.4));
      this.tick(dt);
      return;
    }
    this.turn(dt * (this.mode === 'valve' ? 3.2 : 2.0));
  }
  hint(t: number) {
    const c = this.center();
    if (this.mode === 'tune') {
      // 현재 손잡이 각도 → 신호 최고점까지 돌린 뒤 잠시 멈춤 (고정 원호는 최고점을 지나쳐 버렸다)
      const peak = (this.ctx.peak ?? 0.68) * this.target();
      const a0 = -Math.PI / 2 + this.acc;
      const a1 = -Math.PI / 2 + peak;
      const a = a0 + (a1 - a0) * ease(Math.min(1, t * 1.6));
      return v2(c.x + Math.cos(a) * this.radius(), c.y + Math.sin(a) * this.radius());
    }
    const a = -Math.PI / 2 + t * Math.PI * 1.2;
    return v2(c.x + Math.cos(a) * this.radius(), c.y + Math.sin(a) * this.radius());
  }
  draw(g: CanvasRenderingContext2D, t: number) {
    const c = this.center();
    const R = this.radius();
    g.save();
    if (this.console) {
      g.fillStyle = C.panel;
      g.strokeStyle = C.edge;
      g.beginPath();
      g.arc(c.x, c.y, R + 22, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    // 트랙
    g.lineWidth = this.console ? 10 : 6;
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.beginPath();
    g.arc(c.x, c.y, R, 0, Math.PI * 2);
    g.stroke();
    if (this.mode === 'tune') {
      // 신호 세기 막대
      const s = this.signal();
      for (let i = 0; i < 10; i++) {
        g.fillStyle = i / 10 < s ? (s > 0.86 ? C.ok : C.cool) : 'rgba(255,255,255,0.1)';
        g.fillRect(c.x - 50 + i * 10, c.y - R - 44 - i * 1.5, 7, 6 + i * 1.5);
      }
    }
    const T = this.target();
    const a0 = -Math.PI / 2;
    g.strokeStyle = this.done ? C.ok : C.amber;
    g.shadowColor = C.amberGlow;
    g.shadowBlur = 12;
    g.beginPath();
    g.arc(c.x, c.y, R, a0, a0 + (this.mode === 'tune' ? this.progress * Math.PI * 2 * 0.9 : Math.PI * 2 * this.progress * Math.min(1, T / (Math.PI * 2)) + 0.0001));
    g.stroke();
    g.shadowBlur = 0;
    // 디텐트 눈금
    if (this.mode !== 'tune') {
      const det = ((this.step.detent ?? 15) * Math.PI) / 180;
      const n = Math.round(T / det);
      const span = Math.PI * 2 * Math.min(1, T / (Math.PI * 2));
      g.strokeStyle = C.dim;
      g.lineWidth = 1.5;
      for (let i = 0; i <= n; i++) {
        const a = a0 + (span * i) / n;
        g.beginPath();
        g.moveTo(c.x + Math.cos(a) * (R + 9), c.y + Math.sin(a) * (R + 9));
        g.lineTo(c.x + Math.cos(a) * (R + 15), c.y + Math.sin(a) * (R + 15));
        g.stroke();
      }
    }
    // 손잡이 (휠/열쇠)
    const ang = a0 + this.acc;
    if (this.mode === 'valve' || this.mode === 'tune') {
      g.strokeStyle = this.mode === 'valve' ? '#d9a574' : '#cfd8de';
      g.lineWidth = 5;
      for (let k = 0; k < 3; k++) {
        const a = ang + (k * Math.PI * 2) / 3;
        g.beginPath();
        g.moveTo(c.x, c.y);
        g.lineTo(c.x + Math.cos(a) * (R - 8), c.y + Math.sin(a) * (R - 8));
        g.stroke();
      }
      g.fillStyle = '#2b2622';
      g.beginPath();
      g.arc(c.x, c.y, 10, 0, Math.PI * 2);
      g.fill();
    } else if (this.mode === 'key') {
      g.translate(c.x, c.y);
      g.rotate(this.acc);
      g.fillStyle = '#d8b48a';
      g.beginPath();
      g.roundRect(-9, -R + 6, 18, R * 1.1, 6);
      g.fill();
      g.beginPath();
      g.arc(0, -R + 4, 20, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#2b2622';
      g.beginPath();
      g.arc(0, -R + 4, 7, 0, Math.PI * 2);
      g.fill();
    } else {
      g.fillStyle = C.text;
      g.beginPath();
      g.arc(c.x + Math.cos(ang) * R, c.y + Math.sin(ang) * R, 9 + Math.sin(t * 5) * 1.5, 0, Math.PI * 2);
      g.fill();
      // 회전 방향 화살표
      g.strokeStyle = C.dim;
      g.lineWidth = 2;
      const aa = ang + 0.5;
      g.beginPath();
      g.arc(c.x, c.y, R + 24, ang + 0.15, aa);
      g.stroke();
      g.beginPath();
      g.moveTo(c.x + Math.cos(aa) * (R + 24), c.y + Math.sin(aa) * (R + 24));
      g.lineTo(c.x + Math.cos(aa - 0.12) * (R + 30), c.y + Math.sin(aa - 0.12) * (R + 30));
      g.stroke();
    }
    g.restore();
  }
}

// ───────────────────────── 볼트 토크 체결 ─────────────────────────
class TorqueG extends Gesture {
  private boltDone: boolean[] = [];
  private active = -1;
  private torque = 0;
  private tickAcc = 0;
  private pts() {
    return (this.ctx.points?.() ?? []).map((v) => this.proj(v));
  }
  private nextIdx() {
    return this.boltDone.findIndex((d) => !d);
  }
  constructor(step: GestureStep, ctx: StepCtx, env: GestureEnv) {
    super(step, ctx, env);
    this.boltDone = new Array(step.n ?? 4).fill(false);
  }
  down(p: P) {
    const pts = this.pts();
    let best = -1;
    let bd = 64;
    pts.forEach((q, i) => {
      if (!this.boltDone[i] && dist(p, q) < bd) {
        bd = dist(p, q);
        best = i;
      }
    });
    // 볼트에서 조금 벗어나도 다음 볼트를 조인다 (헛손질 방지)
    this.active = best >= 0 ? best : this.nextIdx();
    this.torque = 0;
    this.loopH ??= this.env.sound.loop('grind');
    this.loopH.set({ gain: 0.06, tone: 0.8 });
  }
  up() {
    this.active = -1;
    this.loopH?.set({ gain: 0 });
  }
  tick(dt: number) {
    if (this.active < 0 || this.done) return;
    this.torque = Math.min(1, this.torque + dt * 1.45);
    this.loopH?.set({ gain: 0.05 + this.torque * 0.08, tone: 0.8 + this.torque * 0.8 });
    this.tickAcc += dt;
    if (this.tickAcc > 0.09 - this.torque * 0.03) {
      this.tickAcc = 0;
      this.env.sound.play('click_fine', { gain: 0.5, pitch: 0.8 + this.torque * 0.5 });
      this.env.haptic.fire(this.torque > 0.8 ? 'resist' : 'tick');
    }
    const i = this.active;
    this.ctx.onProgress?.((this.boltDone.filter(Boolean).length + this.torque) / this.boltDone.length, { item: i, value: this.torque });
    if (this.torque >= 1) {
      this.boltDone[i] = true;
      this.env.sound.play('bolt_seat');
      this.env.haptic.fire('lock');
      this.ctx.onItem?.(i);
      this.torque = 0;
      const nx = this.nextIdx();
      this.active = -1;
      this.progress = this.boltDone.filter(Boolean).length / this.boltDone.length;
      if (nx < 0) this.finish(null, 'heavy_lock');
    }
  }
  autoStep(dt: number) {
    if (this.active < 0) {
      this.active = this.nextIdx();
      this.loopH ??= this.env.sound.loop('grind');
    }
    this.tick(dt);
  }
  hint(t: number) {
    const i = this.nextIdx();
    const p = this.pts()[i];
    return p ? v2(p.x, p.y + (t < 0.3 ? 20 * (1 - t / 0.3) : 0)) : null;
  }
  draw(g: CanvasRenderingContext2D, t: number) {
    const pts = this.pts();
    g.save();
    pts.forEach((p, i) => {
      const done = this.boltDone[i];
      const act = i === this.active;
      const next = i === this.nextIdx();
      g.lineWidth = 3;
      g.strokeStyle = done ? C.ok : 'rgba(255,255,255,0.2)';
      g.beginPath();
      g.arc(p.x, p.y, 20, 0, Math.PI * 2);
      g.stroke();
      if (act) {
        g.strokeStyle = this.torque > 0.82 ? C.ok : C.amber;
        g.shadowColor = C.amberGlow;
        g.shadowBlur = 10;
        g.beginPath();
        g.arc(p.x, p.y, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * this.torque);
        g.stroke();
        g.shadowBlur = 0;
        // 토크 녹색 구간 표시
        g.strokeStyle = 'rgba(166,232,191,0.45)';
        g.lineWidth = 6;
        g.beginPath();
        g.arc(p.x, p.y, 28, -Math.PI / 2 + Math.PI * 2 * 0.82, Math.PI * 1.5);
        g.stroke();
      } else if (next && !done) {
        g.strokeStyle = C.amber;
        g.globalAlpha = 0.5 + 0.5 * Math.sin(t * 5);
        g.beginPath();
        g.arc(p.x, p.y, 26, 0, Math.PI * 2);
        g.stroke();
        g.globalAlpha = 1;
      }
      // 육각 볼트 아이콘
      g.fillStyle = done ? C.ok : C.text;
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + (done ? 0.5 : 0) + (act ? this.torque * 4 : 0);
        g.lineTo(p.x + Math.cos(a) * 7, p.y + Math.sin(a) * 7);
      }
      g.closePath();
      g.fill();
    });
    g.restore();
  }
}

// ───────────────────────── 경로 따라가기: 용접 · 각인 ─────────────────────────
class PathG extends Gesture {
  private active = false;
  private sparkAcc = 0;
  constructor(step: GestureStep, ctx: StepCtx, env: GestureEnv, private mode: 'weld' | 'trace') {
    super(step, ctx, env);
  }
  private path() {
    const pts = (this.ctx.points?.() ?? []).map((v) => this.proj(v));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i], pts[i - 1]));
    return { pts, cum, L: cum[cum.length - 1] || 1 };
  }
  private at(path: ReturnType<PathG['path']>, k: number): P {
    const s = k * path.L;
    for (let i = 1; i < path.pts.length; i++) {
      if (path.cum[i] >= s) {
        const u = (s - path.cum[i - 1]) / Math.max(1e-6, path.cum[i] - path.cum[i - 1]);
        return v2(path.pts[i - 1].x + (path.pts[i].x - path.pts[i - 1].x) * u, path.pts[i - 1].y + (path.pts[i].y - path.pts[i - 1].y) * u);
      }
    }
    return path.pts[path.pts.length - 1] ?? v2();
  }
  private worldAt(k: number) {
    const w = this.ctx.points?.() ?? [];
    if (!w.length) return undefined;
    const f = k * (w.length - 1);
    const i = Math.min(w.length - 2, Math.floor(f));
    return w[i].clone().lerp(w[i + 1] ?? w[i], f - i);
  }
  down(p: P) {
    this.active = true;
    this.loopH ??= this.env.sound.loop('grind');
    this.move(p);
  }
  up() {
    this.active = false;
    this.loopH?.set({ gain: 0 });
  }
  move(p: P) {
    if (!this.active || this.done) return;
    const path = this.path();
    // 현재 진행점 근처(뒤 2% ~ 앞 14%)에서만 손가락을 경로에 투영 — 관대한 54px 허용
    const tol = 54;
    let best = -1;
    for (let k = Math.max(0, this.progress - 0.02); k <= Math.min(1, this.progress + 0.14); k += 0.004) {
      if (dist(this.at(path, k), p) < tol) best = Math.max(best, k);
    }
    if (best > this.progress) this.advance(best - this.progress);
  }
  private advance(dk: number) {
    this.progress = Math.min(1, this.progress + dk);
    const pt = this.worldAt(this.progress);
    this.ctx.onProgress?.(this.progress, { point: pt });
    this.loopH?.set({ gain: this.mode === 'weld' ? 0.12 : 0.07, tone: this.mode === 'weld' ? 1.6 : 2.0 });
    this.sparkAcc += dk;
    if (this.sparkAcc > 0.03) {
      this.sparkAcc = 0;
      this.env.sound.play(this.mode === 'weld' ? 'weld' : 'click_fine', { gain: 0.6 });
      this.env.haptic.fire(this.mode === 'weld' ? 'weld' : 'tick');
    }
    if (this.progress >= 0.985) {
      this.progress = 1;
      this.ctx.onProgress?.(1, { point: this.worldAt(1) });
      this.finish(this.mode === 'weld' ? 'steam' : 'complete', 'heavy_lock');
    }
  }
  tick(dt: number) {
    if (!this.active && this.loopH) this.loopH.set({ gain: 0 });
    void dt;
  }
  autoStep(dt: number) {
    this.loopH ??= this.env.sound.loop('grind');
    this.advance(dt * 0.32);
  }
  hint(t: number) {
    const path = this.path();
    return this.at(path, Math.min(1, this.progress + t * 0.3));
  }
  draw(g: CanvasRenderingContext2D, t: number) {
    const path = this.path();
    if (path.pts.length < 2) return;
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // 남은 경로: 점선 맥동
    g.setLineDash([2, 9]);
    g.lineDashOffset = -t * 30;
    g.strokeStyle = this.mode === 'weld' ? 'rgba(255,190,120,0.8)' : 'rgba(255,230,200,0.8)';
    g.lineWidth = 3;
    g.beginPath();
    path.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke();
    g.setLineDash([]);
    // 완료된 부분
    g.strokeStyle = C.amber;
    g.shadowColor = C.amberGlow;
    g.shadowBlur = 14;
    g.lineWidth = 5;
    g.beginPath();
    const n = 60;
    for (let i = 0; i <= n * this.progress; i++) {
      const q = this.at(path, i / n);
      if (i) g.lineTo(q.x, q.y);
      else g.moveTo(q.x, q.y);
    }
    g.stroke();
    // 진행 머리
    const h = this.at(path, this.progress);
    g.fillStyle = '#fff2dc';
    g.beginPath();
    g.arc(h.x, h.y, 7 + Math.sin(t * 9) * 1.5, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}

// ───────────────────────── 배관·핀·버클 연결 ─────────────────────────
class PipeG extends Gesture {
  private idx = 0;
  private hand: P | null = null;
  private snapT = -1;
  private pairs() {
    const f = this.ctx.points?.() ?? [];
    // points = [from0, to0, from1, to1, ...]
    const out: { a: P; b: P }[] = [];
    for (let i = 0; i + 1 < f.length; i += 2) out.push({ a: this.proj(f[i]), b: this.proj(f[i + 1]) });
    return out;
  }
  private cur() {
    return this.pairs()[this.idx];
  }
  down(p: P) {
    const c = this.cur();
    if (!c || this.snapT >= 0) return;
    // 손잡이 근처(70px) 또는 어디든 눌러 끌기 시작 — 손잡이가 손가락으로 순간 이동하지 않고 상대 이동
    this.hand = p;
    this.env.haptic.fire('tick');
    this.env.sound.play('slide', { gain: 0.4 });
  }
  private off = v2();
  move(p: P) {
    if (!this.hand || this.snapT >= 0) return;
    const c = this.cur();
    if (!c) return;
    this.off.x += p.x - this.hand.x;
    this.off.y += p.y - this.hand.y;
    this.hand = p;
    const pos = v2(c.a.x + this.off.x, c.a.y + this.off.y);
    const total = Math.max(1, dist(c.a, c.b));
    const k = clamp01(1 - dist(pos, c.b) / total);
    this.report(k);
    if (dist(pos, c.b) < 70) this.startSnap();
  }
  up() {
    this.hand = null;
  }
  private report(k: number) {
    const n = this.pairs().length || 1;
    this.progress = (this.idx + k) / n;
    this.ctx.onProgress?.(this.progress, { item: this.idx, value: k });
  }
  private startSnap() {
    this.snapT = 0;
    this.env.sound.play('magnet', { pitch: 1.3 });
    this.env.haptic.fire('snap');
  }
  tick(dt: number) {
    if (this.snapT < 0 || this.done) return;
    const c = this.cur();
    if (!c) return;
    this.snapT += dt * 3.2;
    const pos = v2(c.a.x + this.off.x, c.a.y + this.off.y);
    const k0 = clamp01(1 - dist(pos, c.b) / Math.max(1, dist(c.a, c.b)));
    const k = k0 + (1 - k0) * ease(Math.min(1, this.snapT));
    this.off.x += (c.b.x - pos.x) * Math.min(1, dt * 10);
    this.off.y += (c.b.y - pos.y) * Math.min(1, dt * 10);
    this.report(k);
    if (this.snapT >= 1) {
      this.ctx.onItem?.(this.idx);
      this.env.sound.play('latch');
      this.env.haptic.fire('lock');
      this.idx++;
      this.snapT = -1;
      this.off = v2();
      this.hand = null;
      if (this.idx >= this.pairs().length) {
        this.progress = 1;
        this.ctx.onProgress?.(1);
        this.finish(null, 'heavy_lock');
      }
    }
  }
  autoStep(dt: number) {
    const c = this.cur();
    if (!c) return;
    if (this.snapT < 0) {
      const d = v2(c.b.x - c.a.x, c.b.y - c.a.y);
      const L = Math.hypot(d.x, d.y) || 1;
      const sp = 260 * dt;
      this.off.x += (d.x / L) * sp;
      this.off.y += (d.y / L) * sp;
      const pos = v2(c.a.x + this.off.x, c.a.y + this.off.y);
      this.report(clamp01(1 - dist(pos, c.b) / L));
      if (dist(pos, c.b) < 70) this.startSnap();
    }
    this.tick(dt);
  }
  hint(t: number) {
    const c = this.cur();
    if (!c) return null;
    const k = ease(Math.min(1, t * 1.3));
    return v2(c.a.x + (c.b.x - c.a.x) * k * 0.8, c.a.y + (c.b.y - c.a.y) * k * 0.8);
  }
  draw(g: CanvasRenderingContext2D, t: number) {
    const c = this.cur();
    if (!c) return;
    const pos = v2(c.a.x + this.off.x, c.a.y + this.off.y);
    g.save();
    // 소켓
    g.strokeStyle = C.ok;
    g.lineWidth = 2;
    g.globalAlpha = 0.6 + 0.4 * Math.sin(t * 5);
    g.beginPath();
    g.arc(c.b.x, c.b.y, 18, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(c.b.x, c.b.y, 70, 0, Math.PI * 2);
    g.setLineDash([3, 8]);
    g.globalAlpha = 0.25;
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
    // 케이블(베지어) + 커넥터
    g.strokeStyle = '#c98f63';
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(c.a.x, c.a.y);
    g.quadraticCurveTo((c.a.x + pos.x) / 2, Math.max(c.a.y, pos.y) + 40, pos.x, pos.y);
    g.stroke();
    g.fillStyle = C.text;
    g.beginPath();
    g.arc(pos.x, pos.y, 12, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#3a332d';
    g.beginPath();
    g.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}

// ───────────────────────── 콘솔: 레버 ─────────────────────────
class LeverG extends Gesture {
  console = true;
  private y0: number | null = null;
  private base = 0;
  private v = 0;
  private notch = 0;
  private geom() {
    const { w, h, bottom } = this.env.size();
    const x = w - 70;
    const top = h - bottom - 250;
    return { x, top, len: 180 };
  }
  down(p: P) {
    this.y0 = p.y;
    this.base = this.progress;
    this.env.haptic.fire('tick');
    this.loopH ??= this.env.sound.loop('hydraulic_hold');
  }
  move(p: P) {
    if (this.y0 === null || this.done) return;
    const g = this.geom();
    let k = this.base + (p.y - this.y0) / g.len;
    // 끝으로 갈수록 무거워지는 저항 (스프링)
    if (k > 0.6) k = 0.6 + (k - 0.6) * 0.62;
    this.set(clamp01(k));
  }
  up() {
    this.y0 = null;
    // 70% 이상 당겼으면 스스로 끝까지 넘어간다 (토글 레버)
    if (this.progress > 0.7) this.v = 2.4;
  }
  private set(k: number) {
    this.progress = k;
    this.ctx.onProgress?.(k);
    this.loopH?.set({ gain: 0.04 + k * 0.1, pitch: 0.8 + k * 0.6 });
    const n = Math.floor(k * 5);
    if (n > this.notch) {
      this.notch = n;
      this.env.haptic.fire('resist');
      this.env.sound.play('click_fine', { gain: 0.5, pitch: 0.7 });
    }
    if (k >= 1 && !this.done) this.finish('lever', 'heavy_lock');
  }
  tick(dt: number) {
    if (this.done || this.y0 !== null) return;
    if (this.v > 0) this.set(Math.min(1, this.progress + this.v * dt));
    else if (this.progress > 0) this.set(Math.max(0, this.progress - dt * 1.2)); // 스프링 복귀
  }
  autoStep(dt: number) {
    this.loopH ??= this.env.sound.loop('hydraulic_hold');
    this.set(Math.min(1, this.progress + dt * 0.8));
  }
  hint(t: number) {
    const g = this.geom();
    return v2(g.x, g.top + g.len * ease(Math.min(1, t * 1.3)) * 0.9);
  }
  draw(g: CanvasRenderingContext2D) {
    const G = this.geom();
    g.save();
    g.fillStyle = C.panel;
    g.strokeStyle = C.edge;
    g.beginPath();
    g.roundRect(G.x - 34, G.top - 30, 68, G.len + 60, 18);
    g.fill();
    g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.beginPath();
    g.roundRect(G.x - 6, G.top, 12, G.len, 6);
    g.fill();
    // 눈금
    for (let i = 0; i <= 5; i++) {
      g.fillStyle = i / 5 <= this.progress ? C.amber : 'rgba(255,255,255,0.2)';
      g.fillRect(G.x + 14, G.top + (G.len * i) / 5 - 1, 10, 2);
    }
    const y = G.top + G.len * this.progress;
    g.fillStyle = '#d8b48a';
    g.shadowColor = C.amberGlow;
    g.shadowBlur = this.progress > 0 ? 14 : 0;
    g.beginPath();
    g.roundRect(G.x - 24, y - 14, 48, 28, 10);
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = '#2b2622';
    g.fillRect(G.x - 14, y - 2, 28, 4);
    g.restore();
  }
}

// ───────────────────────── 콘솔: 토글 스위치 / 점검 목록 ─────────────────────────
class SwitchesG extends Gesture {
  console = true;
  private on: boolean[];
  private anim: number[];
  constructor(step: GestureStep, ctx: StepCtx, env: GestureEnv, private list = false) {
    super(step, ctx, env);
    const n = step.n ?? step.names?.length ?? 3;
    this.on = new Array(n).fill(false);
    this.anim = new Array(n).fill(0);
  }
  private rects() {
    const { w, h, bottom } = this.env.size();
    const n = this.on.length;
    if (this.list) {
      const cols = 3;
      const cw = Math.min(118, (w - 40) / cols - 8);
      const rows = Math.ceil(n / cols);
      return this.on.map((_, i) => ({
        x: w / 2 - (cols * (cw + 8)) / 2 + (i % cols) * (cw + 8) + 4,
        y: h - bottom - 40 - rows * 62 + Math.floor(i / cols) * 62,
        w: cw,
        h: 52,
      }));
    }
    const sw = Math.min(84, (w - 40) / n - 10);
    return this.on.map((_, i) => ({ x: w / 2 - (n * (sw + 10)) / 2 + i * (sw + 10) + 5, y: h - bottom - 190, w: sw, h: 150 }));
  }
  private next() {
    return this.on.findIndex((x) => !x);
  }
  down(p: P) {
    const r = this.rects();
    const i = r.findIndex((q) => p.x > q.x - 6 && p.x < q.x + q.w + 6 && p.y > q.y - 10 && p.y < q.y + q.h + 10);
    if (i < 0) return;
    if (i !== this.next()) {
      // 순서가 아니면 다음 스위치를 살짝 흔들어 알려 준다 (실패 아님)
      this.env.haptic.fire('tick');
      this.anim[this.next()] = -0.6;
      return;
    }
    this.flip(i);
  }
  private flip(i: number) {
    this.on[i] = true;
    this.env.sound.play(this.list ? 'beep_ok' : 'switch', { pitch: 1 + i * 0.06 });
    if (!this.list) setTimeout(() => this.env.sound.play('relay'), 90);
    this.env.haptic.fire(this.list ? 'snap' : 'detent');
    this.ctx.onItem?.(i);
    this.progress = this.on.filter(Boolean).length / this.on.length;
    this.ctx.onProgress?.(this.progress, { item: i });
    if (this.next() < 0) this.finish(null, this.list ? 'success' : 'lock');
  }
  private autoT = 0;
  autoStep(dt: number) {
    this.autoT += dt;
    if (this.autoT > (this.list ? 1.6 : 0.55)) {
      this.autoT = 0;
      const i = this.next();
      if (i >= 0) this.flip(i);
    }
  }
  tick(dt: number) {
    for (let i = 0; i < this.anim.length; i++) {
      const tgt = this.on[i] ? 1 : 0;
      if (this.anim[i] < 0) this.anim[i] = Math.min(0, this.anim[i] + dt * 3);
      else this.anim[i] += (tgt - this.anim[i]) * Math.min(1, dt * 18);
    }
  }
  hint(t: number) {
    const r = this.rects()[this.next()];
    return r ? v2(r.x + r.w / 2, r.y + r.h * (this.list ? 0.5 : 0.75 - 0.4 * ease(Math.min(1, t * 2)))) : null;
  }
  draw(g: CanvasRenderingContext2D, t: number) {
    const R = this.rects();
    const names = this.step.names ?? [];
    g.save();
    g.font = '600 12px "Pretendard", system-ui, sans-serif';
    g.textAlign = 'center';
    if (!this.list) {
      const x0 = R[0].x - 14;
      const x1 = R[R.length - 1].x + R[R.length - 1].w + 14;
      g.fillStyle = C.panel;
      g.strokeStyle = C.edge;
      g.beginPath();
      g.roundRect(x0, R[0].y - 14, x1 - x0, R[0].h + 28, 18);
      g.fill();
      g.stroke();
    }
    R.forEach((r, i) => {
      const on = this.on[i];
      const isNext = i === this.next();
      const a = this.anim[i];
      if (this.list) {
        g.fillStyle = on ? 'rgba(166,232,191,0.16)' : C.panel;
        g.strokeStyle = on ? C.ok : isNext ? C.amber : C.edge;
        g.lineWidth = isNext ? 2 : 1;
        g.beginPath();
        g.roundRect(r.x + (a < 0 ? Math.sin(a * 30) * 4 : 0), r.y, r.w, r.h, 14);
        g.fill();
        g.stroke();
        g.fillStyle = on ? C.ok : C.text;
        g.fillText((on ? '✓ ' : '') + (names[i] ?? `#${i + 1}`), r.x + r.w / 2, r.y + r.h / 2 + 4);
        return;
      }
      const cx = r.x + r.w / 2;
      // 보호 커버 + 토글
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.beginPath();
      g.roundRect(cx - 16, r.y + 26, 32, 74, 10);
      g.fill();
      const k = Math.max(0, a);
      const ty = r.y + 84 - 46 * k + (a < 0 ? Math.sin(a * 30) * 3 : 0);
      g.fillStyle = on ? C.amber : isNext ? '#e9dccb' : '#8d857c';
      if (isNext && !on) {
        g.shadowColor = C.amberGlow;
        g.shadowBlur = 8 + Math.sin(t * 5) * 6;
      }
      g.beginPath();
      g.roundRect(cx - 12, ty - 12, 24, 24, 8);
      g.fill();
      g.shadowBlur = 0;
      // 상태 램프
      g.fillStyle = on ? C.ok : 'rgba(255,255,255,0.12)';
      g.beginPath();
      g.arc(cx, r.y + 12, 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = on ? C.text : C.dim;
      g.fillText(names[i] ?? `#${i + 1}`, cx, r.y + r.h - 18);
    });
    g.restore();
  }
}

// ───────────────────────── 콘솔: 길게 눌러 충전/가압 ─────────────────────────
class HoldG extends Gesture {
  console = true;
  private pressing = false;
  private vent = 0;
  private tickAcc = 0;
  private geom() {
    const { w, h, bottom } = this.env.size();
    return { x: w / 2, y: h - bottom - 100, r: 46 };
  }
  down(p: P) {
    const G = this.geom();
    if (dist(p, G) > G.r + 60) return;
    this.pressing = true;
    this.loopH ??= this.env.sound.loop(this.ctx.loop ?? 'charge');
    this.env.haptic.fire('tick');
  }
  up() {
    if (!this.pressing) return;
    this.pressing = false;
    const [a, b] = this.step.zone ?? [0.7, 1];
    if (this.progress >= a && this.progress <= b + 0.001) this.complete();
  }
  private complete() {
    this.progress = Math.max(this.progress, (this.step.zone ?? [0.7, 1])[0]);
    this.ctx.onProgress?.(this.progress, { value: 1 });
    this.finish('pressure_ok', 'heavy_lock');
  }
  tick(dt: number) {
    if (this.done) return;
    const [a, b] = this.step.zone ?? [0.7, 1];
    if (this.vent > 0) {
      // 안전밸브: 초과 압력을 빼서 녹색 구간 중앙으로 — 실패 없음
      this.vent -= dt;
      this.progress += ((a + b) / 2 - this.progress) * Math.min(1, dt * 5);
      this.ctx.onProgress?.(this.progress);
      if (this.vent <= 0) this.complete();
      return;
    }
    if (this.pressing) {
      this.progress = Math.min(1, this.progress + dt * 0.55);
      if (b < 1 && this.progress > b + 0.04) {
        this.vent = 0.7;
        this.pressing = false;
        this.env.sound.play('hydraulic_release');
        this.env.haptic.fire('warn');
      }
      if (b >= 1 && this.progress >= 1) {
        this.pressing = false;
        this.complete();
        return;
      }
      this.tickAcc += dt;
      if (this.tickAcc > 0.12) {
        this.tickAcc = 0;
        this.env.haptic.fire(this.progress >= a ? 'resist' : 'tick');
      }
    } else if (this.progress > 0) {
      this.progress = Math.max(0, this.progress - dt * 0.25);
    }
    this.loopH?.set({ gain: this.pressing ? 0.06 + this.progress * 0.14 : 0.02, pitch: 0.7 + this.progress * 1.2, tone: 0.6 + this.progress * 2 });
    this.ctx.onProgress?.(this.progress);
  }
  autoStep(dt: number) {
    this.loopH ??= this.env.sound.loop(this.ctx.loop ?? 'charge');
    this.pressing = true;
    const [a, b] = this.step.zone ?? [0.7, 1];
    this.tick(dt);
    if (this.progress >= (a + Math.min(b, 1)) / 2) {
      this.pressing = false;
      this.complete();
    }
  }
  hint() {
    const G = this.geom();
    return v2(G.x, G.y);
  }
  draw(g: CanvasRenderingContext2D, t: number) {
    const G = this.geom();
    const [a, b] = this.step.zone ?? [0.7, 1];
    g.save();
    g.fillStyle = C.panel;
    g.strokeStyle = C.edge;
    g.beginPath();
    g.arc(G.x, G.y, G.r + 30, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    const a0 = Math.PI * 0.75;
    const span = Math.PI * 1.5;
    g.lineWidth = 8;
    g.strokeStyle = 'rgba(255,255,255,0.1)';
    g.beginPath();
    g.arc(G.x, G.y, G.r + 16, a0, a0 + span);
    g.stroke();
    g.strokeStyle = 'rgba(166,232,191,0.55)';
    g.beginPath();
    g.arc(G.x, G.y, G.r + 16, a0 + span * a, a0 + span * Math.min(1, b));
    g.stroke();
    const inZone = this.progress >= a && this.progress <= b;
    g.strokeStyle = inZone ? C.ok : C.amber;
    g.shadowColor = C.amberGlow;
    g.shadowBlur = 12;
    g.beginPath();
    g.arc(G.x, G.y, G.r + 16, a0, a0 + span * this.progress + 0.0001);
    g.stroke();
    g.shadowBlur = 0;
    // 바늘
    const na = a0 + span * this.progress;
    g.strokeStyle = C.text;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(G.x + Math.cos(na) * (G.r + 4), G.y + Math.sin(na) * (G.r + 4));
    g.lineTo(G.x + Math.cos(na) * (G.r + 26), G.y + Math.sin(na) * (G.r + 26));
    g.stroke();
    // 버튼
    const pressed = this.pressing ? 3 : 0;
    const grd = g.createRadialGradient(G.x, G.y - 10, 4, G.x, G.y, G.r);
    grd.addColorStop(0, this.vent > 0 ? '#f0c27e' : '#efd8bd');
    grd.addColorStop(1, '#b98f68');
    g.fillStyle = grd;
    g.shadowColor = C.amberGlow;
    g.shadowBlur = this.pressing ? 26 : 10 + Math.sin(t * 3) * 6;
    g.beginPath();
    g.arc(G.x, G.y + pressed, G.r - pressed, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = '#3a2c22';
    g.font = '700 13px "Pretendard", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(this.vent > 0 ? '안전밸브' : inZone ? '놓기' : '길게', G.x, G.y + 5 + pressed);
    g.restore();
  }
}

// ───────────────────────── 튕겨 돌리기 (터빈) ─────────────────────────
class FlickG extends Gesture {
  private last: { p: P; t: number } | null = null;
  rpm = 0;
  private hits = 0;
  private center(): P {
    return this.ctx.center ? this.proj(this.ctx.center()) : v2(this.env.size().w / 2, this.env.size().h / 2);
  }
  down(p: P) {
    this.last = { p, t: performance.now() };
    this.loopH ??= this.env.sound.loop('turbine');
  }
  move(p: P) {
    if (!this.last) return;
    const now = performance.now();
    const dt = Math.max(1, now - this.last.t) / 1000;
    const v = dist(p, this.last.p) / dt;
    if (v > 300) {
      this.rpm = Math.min(1.2, this.rpm + (v / 9000) * (1 - this.rpm * 0.5));
      if (now - (this.hits || 0) > 90) {
        this.hits = now;
        this.env.sound.play('gear_spin', { pitch: 0.8 + this.rpm * 0.6, gain: 0.5 });
        this.env.haptic.fire('tick');
      }
    }
    this.last = { p, t: now };
  }
  up() {
    this.last = null;
  }
  tick(dt: number) {
    if (this.done) return;
    // 마찰 감속 — 목표(85%) 넘으면 자립 회전
    this.rpm = Math.max(0, this.rpm - dt * (this.rpm > 0.85 ? 0 : 0.12));
    this.progress = Math.min(1, this.rpm / 0.85);
    this.ctx.onProgress?.(this.progress, { value: this.rpm });
    this.loopH?.set({ gain: 0.03 + this.rpm * 0.12, pitch: 0.4 + this.rpm * 1.4 });
    if (this.rpm >= 0.85) {
      this.ctx.onProgress?.(1, { value: this.rpm });
      this.finish('beep_ok', 'success');
      // 터빈 소리는 연출 쪽에서 이어받는다
    }
  }
  autoStep(dt: number) {
    this.loopH ??= this.env.sound.loop('turbine');
    this.rpm = Math.min(1, this.rpm + dt * 0.45);
    this.tick(dt);
  }
  hint(t: number) {
    const c = this.center();
    return v2(c.x - 80 + 160 * ease(Math.min(1, t * 2.2)), c.y + 30);
  }
  draw(g: CanvasRenderingContext2D) {
    const c = this.center();
    g.save();
    g.strokeStyle = 'rgba(255,255,255,0.15)';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(c.x, c.y, 54, Math.PI * 0.8, Math.PI * 2.2);
    g.stroke();
    g.strokeStyle = this.progress >= 1 ? C.ok : C.cool;
    g.beginPath();
    g.arc(c.x, c.y, 54, Math.PI * 0.8, Math.PI * 0.8 + Math.PI * 1.4 * this.progress + 0.001);
    g.stroke();
    g.fillStyle = C.text;
    g.font = '600 12px "Pretendard", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(`${Math.round(this.rpm * 9400)} RPM`, c.x, c.y + 76);
    g.restore();
  }
}

// ───────────────────────── 3D 지점 탭 (잠금쇠·리벳·추진기) ─────────────────────────
class TapG extends Gesture {
  private hit: boolean[];
  private flash: number[];
  constructor(step: GestureStep, ctx: StepCtx, env: GestureEnv) {
    super(step, ctx, env);
    this.hit = new Array(step.n ?? 4).fill(false);
    this.flash = new Array(step.n ?? 4).fill(0);
  }
  private pts() {
    return (this.ctx.points?.() ?? []).map((v) => this.proj(v));
  }
  private next() {
    return this.hit.findIndex((h) => !h);
  }
  down(p: P) {
    const pts = this.pts();
    let best = -1;
    let bd = 70;
    pts.forEach((q, i) => {
      if (!this.hit[i] && dist(p, q) < bd) {
        bd = dist(p, q);
        best = i;
      }
    });
    if (best < 0) {
      // 빗나가도 가장 가까운 남은 지점을 알려 줌
      const n = this.next();
      if (n >= 0) this.flash[n] = 1;
      return;
    }
    this.press(best);
  }
  private press(i: number) {
    this.hit[i] = true;
    this.flash[i] = 1;
    this.ctx.onItem?.(i);
    this.progress = this.hit.filter(Boolean).length / this.hit.length;
    this.ctx.onProgress?.(this.progress, { item: i });
    if (this.next() < 0) this.finish(null, 'heavy_lock');
  }
  private autoT = 0;
  autoStep(dt: number) {
    this.autoT += dt;
    if (this.autoT > 0.55) {
      this.autoT = 0;
      const i = this.next();
      if (i >= 0) this.press(i);
    }
  }
  tick(dt: number) {
    for (let i = 0; i < this.flash.length; i++) this.flash[i] = Math.max(0, this.flash[i] - dt * 2.5);
  }
  hint() {
    return this.pts()[this.next()] ?? null;
  }
  draw(g: CanvasRenderingContext2D, t: number) {
    g.save();
    this.pts().forEach((p, i) => {
      const done = this.hit[i];
      g.strokeStyle = done ? C.ok : C.amber;
      g.lineWidth = 2.5;
      g.globalAlpha = done ? 0.7 : 0.6 + 0.4 * Math.sin(t * 5 + i);
      g.beginPath();
      g.arc(p.x, p.y, 18 + this.flash[i] * 14, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = done ? C.ok : C.text;
      g.beginPath();
      g.arc(p.x, p.y, done ? 5 : 4, 0, Math.PI * 2);
      g.fill();
    });
    g.restore();
  }
}

// ───────────────────────── 문질러 광택·닦기 ─────────────────────────
class ScrubG extends Gesture {
  private last: P | null = null;
  private acc = 0;
  private center(): P {
    return this.ctx.center ? this.proj(this.ctx.center()) : v2(this.env.size().w / 2, this.env.size().h / 2);
  }
  down(p: P) {
    this.last = p;
    this.loopH ??= this.env.sound.loop('grind');
  }
  move(p: P) {
    if (!this.last || this.done) return;
    const c = this.center();
    const d = dist(p, this.last);
    this.last = p;
    if (dist(p, c) > 150) return;
    this.add(d / 1800);
  }
  up() {
    this.last = null;
    this.loopH?.set({ gain: 0 });
  }
  private add(k: number) {
    this.progress = Math.min(1, this.progress + k);
    this.ctx.onProgress?.(this.progress);
    this.loopH?.set({ gain: 0.05 + Math.min(0.08, k * 8), tone: 0.9 + this.progress * 0.5 });
    this.acc += k;
    if (this.acc > 0.06) {
      this.acc = 0;
      this.env.haptic.fire('tick');
    }
    if (this.progress >= 1) this.finish('beep_ok', 'success');
  }
  tick() {}
  autoStep(dt: number) {
    this.loopH ??= this.env.sound.loop('grind');
    this.add(dt * 0.45);
  }
  hint(t: number) {
    const c = this.center();
    return v2(c.x + Math.sin(t * Math.PI * 4) * 70, c.y + Math.cos(t * Math.PI * 2) * 12);
  }
  draw(g: CanvasRenderingContext2D, t: number) {
    const c = this.center();
    g.save();
    g.strokeStyle = 'rgba(255,240,220,0.35)';
    g.setLineDash([3, 7]);
    g.lineDashOffset = -t * 20;
    g.beginPath();
    g.ellipse(c.x, c.y, 130, 90, 0, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    // 광택 게이지
    g.fillStyle = 'rgba(255,255,255,0.1)';
    g.fillRect(c.x - 60, c.y + 108, 120, 6);
    g.fillStyle = this.progress >= 1 ? C.ok : C.amber;
    g.fillRect(c.x - 60, c.y + 108, 120 * this.progress, 6);
    g.restore();
  }
}

// ───────────────────────── 콘솔 슬라이더 (좌석 레일·날개 동기화·패널 전개) ─────────────────────────
class SliderG extends Gesture {
  console = true;
  value = 0;
  private x0: number | null = null;
  private base = 0;
  private dir = 1;
  private trips = 0;
  private det = 0;
  private geom() {
    const { w, h, bottom } = this.env.size();
    return { x: 40, y: h - bottom - 80, len: w - 80 };
  }
  down(p: P) {
    this.x0 = p.x;
    this.base = this.value;
    this.loopH ??= this.env.sound.loop('hydraulic_hold');
    this.env.haptic.fire('tick');
  }
  move(p: P) {
    if (this.x0 === null || this.done) return;
    const G = this.geom();
    this.set(clamp01(this.base + (p.x - this.x0) / G.len));
  }
  up() {
    this.x0 = null;
    this.loopH?.set({ gain: 0 });
    // 끝 근처에서 놓으면 끝까지 (패널 전개·좌석 레일)
    if (!this.ctx.trips && this.value > 0.8) this.set(1);
  }
  private set(v: number) {
    const prev = this.value;
    this.value = v;
    this.loopH?.set({ gain: Math.min(0.14, Math.abs(v - prev) * 6), pitch: 0.8 + v * 0.5 });
    const detN = this.step.detent ?? 6;
    const d = Math.round(v * detN);
    if (d !== this.det) {
      this.det = d;
      this.env.sound.play('click_fine', { gain: 0.5 });
      this.env.haptic.fire('detent');
    }
    const T = this.ctx.trips ?? 0;
    if (T) {
      // 끝점을 찍고 돌아올 때마다 1왕복
      if (this.dir > 0 && v > 0.92) {
        this.dir = -1;
        this.trips += 0.5;
        this.env.haptic.fire('snap');
        this.env.sound.play('clunk_light');
      } else if (this.dir < 0 && v < 0.08) {
        this.dir = 1;
        this.trips += 0.5;
        this.env.haptic.fire('snap');
        this.env.sound.play('clunk_light');
      }
      this.progress = Math.min(1, this.trips / T);
    } else {
      this.progress = v;
    }
    this.ctx.onProgress?.(this.progress, { value: v });
    if (this.progress >= 1) this.finish(T ? 'beep_ok' : 'thunk', T ? 'success' : 'heavy_lock');
  }
  tick() {}
  private autoDir = 1;
  autoStep(dt: number) {
    this.loopH ??= this.env.sound.loop('hydraulic_hold');
    let v = this.value + this.autoDir * dt * 0.9;
    if (this.ctx.trips) {
      if (v >= 1) this.autoDir = -1;
      if (v <= 0) this.autoDir = 1;
      v = clamp01(v);
    }
    this.set(clamp01(v));
  }
  hint(t: number) {
    const G = this.geom();
    const k = ease(Math.min(1, t * 1.4));
    // 왕복 단계에서 돌아오는 차례면 왼쪽 끝으로 안내 (예전엔 항상 오른쪽만 가리켜 멈춰 있었다)
    if (this.ctx.trips && this.dir < 0) return v2(G.x + G.len * this.value * (1 - k), G.y);
    const reach = this.ctx.trips ? 1 : 0.8;
    return v2(G.x + G.len * (this.value + (1 - this.value) * k * reach), G.y);
  }
  draw(g: CanvasRenderingContext2D) {
    const G = this.geom();
    g.save();
    g.fillStyle = C.panel;
    g.strokeStyle = C.edge;
    g.beginPath();
    g.roundRect(G.x - 24, G.y - 38, G.len + 48, 76, 20);
    g.fill();
    g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.beginPath();
    g.roundRect(G.x, G.y - 5, G.len, 10, 5);
    g.fill();
    const n = this.step.detent ?? 6;
    for (let i = 0; i <= n; i++) {
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(G.x + (G.len * i) / n - 1, G.y + 12, 2, 8);
    }
    g.fillStyle = C.amber;
    g.beginPath();
    g.roundRect(G.x, G.y - 5, G.len * this.value, 10, 5);
    g.fill();
    const x = G.x + G.len * this.value;
    g.fillStyle = '#efd8bd';
    g.shadowColor = C.amberGlow;
    g.shadowBlur = 12;
    g.beginPath();
    g.roundRect(x - 18, G.y - 20, 36, 40, 12);
    g.fill();
    g.shadowBlur = 0;
    if (this.ctx.trips) {
      g.fillStyle = C.dim;
      g.font = '600 11px "Pretendard", system-ui, sans-serif';
      g.textAlign = 'left';
      g.fillText(`SYNC ${Math.min(this.ctx.trips, Math.floor(this.trips))}/${this.ctx.trips}`, G.x, G.y - 22);
    }
    g.restore();
  }
}

export function createGesture(step: GestureStep, ctx: StepCtx, env: GestureEnv): Gesture {
  switch (step.kind) {
    case 'drag':
      return new DragG(step, ctx, env);
    case 'twist':
      return new RotaryG(step, ctx, env, 'twist');
    case 'valve':
      return new RotaryG(step, ctx, env, 'valve');
    case 'tune':
      return new RotaryG(step, ctx, env, 'tune');
    case 'key':
      return new RotaryG(step, ctx, env, 'key');
    case 'torque':
      return new TorqueG(step, ctx, env);
    case 'weld':
      return new PathG(step, ctx, env, 'weld');
    case 'trace':
      return new PathG(step, ctx, env, 'trace');
    case 'pipe':
      return new PipeG(step, ctx, env);
    case 'lever':
      return new LeverG(step, ctx, env);
    case 'switches':
      return new SwitchesG(step, ctx, env, false);
    case 'tap':
      return ctx.points ? new TapG(step, ctx, env) : new SwitchesG(step, ctx, env, true);
    case 'hold':
      return new HoldG(step, ctx, env);
    case 'flick':
      return new FlickG(step, ctx, env);
    case 'scrub':
      return new ScrubG(step, ctx, env);
    case 'slider':
      return new SliderG(step, ctx, env);
  }
}

export type { Gesture };

/**
 * HUD 레이어: 오버레이 캔버스 + 포인터 이벤트. 제스처 단계 동안만 입력을 받는다
 * (그 외에는 pointer-events:none → 3D 궤도 조작이 그대로 동작).
 */
export class GestureLayer {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  current: Gesture | null = null;
  private resolve: ((r: 'done' | 'skipped') => void) | null = null;
  auto = false;
  private t = 0;
  private dpr = 1;
  label = '';
  bottomInset = 0;
  onChange?: () => void;

  /** 진행도 스무딩 상태 — 제스처가 보낸 목표값을 프레임마다 지수 보간해 3D 에 전달 */
  private sm: { target: number; value: number; info?: { point?: THREE.Vector3; item?: number; value?: number }; real?: StepCtx['onProgress']; dirty: boolean } | null = null;
  /** 초당 수렴 속도 (높을수록 즉각적). 손가락 떨림·불균일 이벤트 간격을 흡수할 정도만 */
  smoothRate = 26;

  constructor(private host: HTMLElement, private env: Omit<GestureEnv, 'size'>) {
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', touchAction: 'none', zIndex: '5' });
    host.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onUp);
    this.canvas.addEventListener('pointerleave', this.onUp);
  }

  private fullEnv(): GestureEnv {
    return { ...this.env, size: () => ({ w: this.host.clientWidth, h: this.host.clientHeight, bottom: this.bottomInset }) };
  }

  private pos(e: PointerEvent): P {
    const r = this.canvas.getBoundingClientRect();
    return v2(e.clientX - r.left, e.clientY - r.top);
  }
  private activePointer: number | null = null;
  private onDown = (e: PointerEvent) => {
    if (!this.current || this.auto) return;
    if (this.activePointer !== null) return; // 한 손가락만
    this.activePointer = e.pointerId;
    this.env.interact?.(true);
    this.canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
    this.current.idle = 0;
    this.current.pointer = this.pos(e);
    this.current.down(this.pos(e));
    this.env.wake();
  };
  private onMove = (e: PointerEvent) => {
    if (!this.current || e.pointerId !== this.activePointer) return;
    e.preventDefault();
    this.current.idle = 0;
    this.current.pointer = this.pos(e);
    this.current.move(this.pos(e));
  };
  private onUp = (e: PointerEvent) => {
    if (!this.current || e.pointerId !== this.activePointer) return;
    this.activePointer = null;
    this.env.interact?.(false);
    this.current.pointer = null;
    this.current.up(this.pos(e));
  };

  run(step: { kind: GestureStep['kind'] } & GestureStep, ctx: StepCtx): Promise<'done' | 'skipped'> {
    this.cancel();
    // 진행도 스무딩: 손가락 입력은 이벤트 간격이 고르지 않고 미세 떨림이 있어, 그대로 3D 에 쓰면 부품이 떨린다.
    // 제스처는 목표값만 기록하고, frame() 에서 프레임 시간 기반 지수 보간으로 한 번만 3D 에 쓴다.
    const real = ctx.onProgress;
    const sm = { target: 0, value: 0, info: undefined as { point?: THREE.Vector3; item?: number; value?: number } | undefined, real, dirty: false };
    this.sm = real ? sm : null;
    const wrapped: StepCtx = real
      ? {
          ...ctx,
          onProgress: (k, info) => {
            // 항목(볼트·스위치 등) 이 바뀌면 이전 항목 값을 정확히 마무리하고 넘어간다
            if (info?.item !== undefined && sm.info?.item !== undefined && info.item !== sm.info.item) this.flush();
            sm.target = k;
            sm.info = info;
            sm.dirty = true;
            // 완료(1) 나 건너뛰기는 즉시 정확한 값으로
            if (k >= 1 || this.auto) this.flush();
          },
        }
      : ctx;
    this.current = createGesture(step, wrapped, this.fullEnv());
    this.label = step.label;
    this.canvas.style.pointerEvents = 'auto';
    this.onChange?.();
    return new Promise((res) => {
      this.resolve = res;
    });
  }

  /** 현재 단계 건너뛰기 */
  skip() {
    if (!this.current) return;
    this.current.skip();
    this.end('skipped');
  }

  cancel() {
    if (this.current) {
      this.current.dispose();
      this.end('skipped');
    }
  }

  /** 스무딩 중인 진행도를 목표값으로 즉시 확정 */
  private flush() {
    const sm = this.sm;
    if (!sm || !sm.dirty) return;
    sm.value = sm.target;
    sm.dirty = false;
    sm.real?.(sm.value, sm.info);
  }

  private end(r: 'done' | 'skipped') {
    this.flush();
    this.sm = null;
    if (this.activePointer !== null) this.env.interact?.(false);
    this.current?.dispose();
    this.current = null;
    this.activePointer = null;
    this.canvas.style.pointerEvents = 'none';
    this.label = '';
    const res = this.resolve;
    this.resolve = null;
    this.clear();
    this.onChange?.();
    res?.(r);
  }

  private clear() {
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Stage3D onFrame 에서 호출 (dt 는 슬로모션 반영) */
  frame(dt: number, rawDt: number) {
    const W = this.host.clientWidth;
    const H = this.host.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr) || dpr !== this.dpr) {
      this.dpr = dpr;
      this.canvas.width = Math.round(W * dpr);
      this.canvas.height = Math.round(H * dpr);
    }
    const cur = this.current;
    if (!cur) return;
    this.t += rawDt;
    if (this.auto) cur.autoStep(dt);
    else cur.tick(dt);
    cur.idle += rawDt;
    // 진행도 스무딩 적용 (프레임 시간 독립: 1 - e^(-rate·dt))
    const sm = this.sm;
    if (sm && sm.dirty) {
      const d = sm.target - sm.value;
      if (Math.abs(d) < 0.0008 || cur.done) {
        this.flush();
      } else {
        sm.value += d * (1 - Math.exp(-this.smoothRate * Math.max(rawDt, 1 / 240)));
        sm.real?.(sm.value, sm.info);
      }
    }
    this.clear();
    const g = this.g;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    cur.draw(g, this.t);
    // 유휴 2.2초 이상이면 손가락 힌트 (자동 모드에서는 항상 '보이지 않는 손' 위치 표시)
    if (!cur.done && (this.auto || cur.idle > 2.2) && !cur.pointer) {
      const ht = ((this.auto ? this.t * 0.5 : cur.idle - 2.2) % 1.6) / 1.6;
      const hp = cur.hint(ht);
      if (hp) drawFinger(g, hp, this.auto ? 0.5 : 0.85);
    }
    if (cur.pointer) {
      g.fillStyle = 'rgba(255,240,220,0.18)';
      g.beginPath();
      g.arc(cur.pointer.x, cur.pointer.y, 26, 0, Math.PI * 2);
      g.fill();
    }
    if (cur.done) this.end('done');
  }

  dispose() {
    this.cancel();
    this.canvas.remove();
  }
}

function drawFinger(g: CanvasRenderingContext2D, p: P, alpha: number) {
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(255,248,240,0.9)';
  g.shadowColor = 'rgba(255,200,150,0.8)';
  g.shadowBlur = 16;
  g.beginPath();
  g.arc(p.x, p.y, 13, 0, Math.PI * 2);
  g.fill();
  g.shadowBlur = 0;
  g.strokeStyle = 'rgba(255,248,240,0.5)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(p.x, p.y, 22, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}
