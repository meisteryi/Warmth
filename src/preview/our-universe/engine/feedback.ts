/**
 * 시청각·촉각 피드백 — 전부 WebAudio 로 실시간 합성 (음원 파일 0개 · 저작권 표기 불필요: 자체 생성)
 *
 * 설계 원칙: 실제 기계 소리의 물리 성분을 흉내 낸다.
 *  - 금속 충격 = 저역 사인 드롭(질량감) + 짧은 노이즈 클릭(접촉) + 비조화 공진 모드(금속 울림)
 *  - 마찰 = 대역통과 노이즈 + 공진 주파수 흔들림
 *  - 유압 = 저역 노이즈 + 서서히 오르는 펌프 휘슬
 *  - 전자 = 짧은 사인 칩 + 하이패스 화이트 틱
 * 연속음(엔진·터빈·흐름·자석 긴장)은 핸들을 받아 실시간 파라미터 제어.
 */
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

type Ctx = AudioContext;

export type SoundId =
  | 'thunk' | 'clunk_light' | 'latch' | 'ratchet' | 'bolt_seat' | 'scrape' | 'slide' | 'servo' | 'servo_long'
  | 'hydraulic' | 'hydraulic_release' | 'pneumatic' | 'hiss' | 'steam' | 'weld' | 'boot' | 'beep_ok' | 'beep_soft'
  | 'relay' | 'switch' | 'lever' | 'glass_seal' | 'ping_signal' | 'power_up' | 'power_down' | 'ignite' | 'valve'
  | 'gear_spin' | 'magnet' | 'engrave' | 'crate_unlock' | 'lid_creak' | 'deploy' | 'complete' | 'tick' | 'whoosh'
  | 'puff' | 'polish' | 'pressure_ok' | 'hum_on' | 'clamp' | 'zap' | 'click_fine';

export interface LoopHandle {
  set(p: { gain?: number; pitch?: number; tone?: number }): void;
  stop(fade?: number): void;
}

const noiseBufs = new WeakMap<Ctx, { white: AudioBuffer; brown: AudioBuffer }>();

function buffers(ctx: Ctx) {
  let b = noiseBufs.get(ctx);
  if (b) return b;
  const len = ctx.sampleRate * 2;
  const white = ctx.createBuffer(1, len, ctx.sampleRate);
  const brown = ctx.createBuffer(1, len, ctx.sampleRate);
  const w = white.getChannelData(0);
  const br = brown.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const r = Math.random() * 2 - 1;
    w[i] = r;
    last = (last + 0.02 * r) / 1.02;
    br[i] = last * 3.5;
  }
  b = { white, brown };
  noiseBufs.set(ctx, b);
  return b;
}

export class SoundKit {
  ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private verb: ConvolverNode | null = null;
  private verbSend: GainNode | null = null;
  enabled = true;
  volume = 0.8;
  /** 슬로모션 시 음정도 함께 낮춘다 */
  rate = 1;
  played: { id: string; t: number }[] = [];

  /** 사용자 제스처 안에서 호출 (iOS 오디오 잠금 해제) */
  unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.ratio.value = 4;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.comp.connect(this.master).connect(this.ctx.destination);
      // 격납고 잔향: 짧게 감쇠하는 노이즈 임펄스 (금속 공간감)
      this.verb = this.ctx.createConvolver();
      const len = Math.floor(this.ctx.sampleRate * 1.6);
      const ir = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 400 ? i / 400 : 1);
      }
      this.verb.buffer = ir;
      this.verbSend = this.ctx.createGain();
      this.verbSend.gain.value = 0.22;
      this.verbSend.connect(this.verb).connect(this.comp);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  private out(wet = 0.25): AudioNode {
    const ctx = this.ctx as Ctx;
    const g = ctx.createGain();
    g.connect(this.comp as AudioNode);
    if (wet > 0 && this.verbSend) {
      const s = ctx.createGain();
      s.gain.value = wet;
      g.connect(s).connect(this.verbSend);
    }
    return g;
  }

  private ready() {
    return this.enabled && this.ctx && this.ctx.state !== 'closed';
  }

  // ── 합성 원자 ──
  private tone(type: OscillatorType, f0: number, f1: number, t0: number, dur: number, gain: number, dst: AudioNode, attack = 0.004) {
    const ctx = this.ctx as Ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0 * this.rate, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1 * this.rate), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(dst);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  private noise(kind: 'white' | 'brown', t0: number, dur: number, gain: number, dst: AudioNode, filter?: { type: BiquadFilterType; f0: number; f1?: number; q?: number }, attack = 0.003) {
    const ctx = this.ctx as Ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffers(ctx)[kind];
    src.playbackRate.value = this.rate;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node: AudioNode = src;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type;
      f.Q.value = filter.q ?? 1;
      f.frequency.setValueAtTime(filter.f0 * this.rate, t0);
      if (filter.f1) f.frequency.exponentialRampToValueAtTime(filter.f1 * this.rate, t0 + dur);
      node.connect(f);
      node = f;
    }
    node.connect(g).connect(dst);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.05);
  }

  /** 금속 울림: 비조화 공진 모드 묶음 */
  private ring(f: number, t0: number, dur: number, gain: number, dst: AudioNode) {
    for (const [m, a] of [[1, 1], [2.76, 0.5], [5.4, 0.25], [8.93, 0.12]] as const) this.tone('sine', f * m, f * m * 0.995, t0, dur / Math.sqrt(m), gain * a, dst, 0.002);
  }

  /** 금속 충격 (무게 w: 0 가벼움 ~ 1 묵직) */
  private impact(t0: number, w: number, dst: AudioNode, ringF = 900) {
    this.tone('sine', 140 - w * 80, 38, t0, 0.18 + w * 0.3, 0.5 + w * 0.5, dst);
    this.noise('white', t0, 0.03 + w * 0.03, 0.5, dst, { type: 'bandpass', f0: 2600 - w * 1400, q: 0.8 });
    this.ring(ringF * (1.3 - w * 0.5), t0 + 0.002, 0.5 + w * 0.6, 0.07 + w * 0.04, dst);
  }

  play(id: SoundId, opts: { delay?: number; gain?: number; pitch?: number } = {}) {
    this.played.push({ id, t: performance.now() });
    if (this.played.length > 60) this.played.shift();
    if (!this.ready()) return;
    const ctx = this.ctx as Ctx;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const k = opts.gain ?? 1;
    const p = opts.pitch ?? 1;
    const o = this.out(0.25);
    (o as GainNode).gain.value = k;
    switch (id) {
      case 'thunk':
        this.impact(t, 1, o, 700 * p);
        this.noise('brown', t, 0.35, 0.6, o, { type: 'lowpass', f0: 300 });
        break;
      case 'clunk_light':
        this.impact(t, 0.35, o, 1300 * p);
        break;
      case 'clamp':
        this.impact(t, 0.7, o, 980 * p);
        this.impact(t + 0.07, 0.4, o, 1250 * p);
        break;
      case 'latch':
        this.noise('white', t, 0.02, 0.6, o, { type: 'highpass', f0: 3000 });
        this.impact(t + 0.035, 0.45, o, 1800 * p);
        break;
      case 'ratchet':
        for (let i = 0; i < 4; i++) this.noise('white', t + i * 0.045, 0.018, 0.4, o, { type: 'bandpass', f0: 3800 * p, q: 3 });
        break;
      case 'click_fine':
        this.noise('white', t, 0.012, 0.35, o, { type: 'bandpass', f0: 5200 * p, q: 4 });
        break;
      case 'tick':
        this.tone('sine', 2400 * p, 2300 * p, t, 0.03, 0.12, o);
        break;
      case 'bolt_seat':
        this.impact(t, 0.55, o, 2100 * p);
        this.tone('triangle', 420 * p, 380 * p, t, 0.25, 0.12, o);
        break;
      case 'scrape':
        this.noise('white', t, 0.5, 0.35, o, { type: 'bandpass', f0: 1800 * p, f1: 2600 * p, q: 6 }, 0.05);
        this.noise('white', t, 0.5, 0.2, o, { type: 'bandpass', f0: 4100 * p, f1: 3300 * p, q: 9 }, 0.05);
        break;
      case 'slide':
        this.noise('white', t, 0.35, 0.25, o, { type: 'bandpass', f0: 900 * p, f1: 1600 * p, q: 2 }, 0.04);
        break;
      case 'servo':
        this.tone('sawtooth', 180 * p, 260 * p, t, 0.4, 0.05, o, 0.05);
        this.tone('sine', 360 * p, 520 * p, t, 0.4, 0.06, o, 0.05);
        break;
      case 'servo_long':
        this.tone('sawtooth', 150 * p, 300 * p, t, 1.1, 0.05, o, 0.1);
        this.tone('sine', 300 * p, 600 * p, t, 1.1, 0.05, o, 0.1);
        break;
      case 'hydraulic':
        this.noise('brown', t, 1.0, 0.5, o, { type: 'lowpass', f0: 500, f1: 900 }, 0.08);
        this.tone('sine', 240 * p, 470 * p, t, 1.0, 0.07, o, 0.1);
        this.impact(t + 0.95, 0.6, o, 800);
        break;
      case 'hydraulic_release':
        this.noise('white', t, 0.5, 0.25, o, { type: 'highpass', f0: 2500 }, 0.01);
        this.tone('sine', 400 * p, 200 * p, t, 0.6, 0.06, o, 0.05);
        break;
      case 'pneumatic':
        this.noise('white', t, 0.25, 0.4, o, { type: 'bandpass', f0: 3000, q: 1.2 }, 0.005);
        break;
      case 'hiss':
        this.noise('white', t, 0.9, 0.18 * k, o, { type: 'highpass', f0: 4200 }, 0.05);
        break;
      case 'steam':
        this.noise('white', t, 1.6, 0.3, o, { type: 'bandpass', f0: 2200, f1: 900, q: 0.6 }, 0.02);
        break;
      case 'puff':
        this.noise('white', t, 0.16, 0.35, o, { type: 'bandpass', f0: 1600 * p, q: 0.9 }, 0.004);
        break;
      case 'weld':
        for (let i = 0; i < 10; i++) this.noise('white', t + Math.random() * 0.25, 0.02 + Math.random() * 0.04, 0.25 + Math.random() * 0.3, o, { type: 'highpass', f0: 2500 });
        this.noise('white', t, 0.3, 0.12, o, { type: 'bandpass', f0: 6000, q: 2 }, 0.01);
        break;
      case 'zap':
        this.tone('square', 1800 * p, 120, t, 0.12, 0.05, o);
        this.noise('white', t, 0.08, 0.3, o, { type: 'highpass', f0: 5000 });
        break;
      case 'boot':
        [0, 0.09, 0.18, 0.34].forEach((d, i) => this.tone('sine', [660, 880, 990, 1320][i] * p, [660, 880, 990, 1320][i] * p, t + d, 0.14, 0.08, o));
        this.tone('sine', 55, 60, t, 0.9, 0.08, o, 0.1);
        break;
      case 'beep_ok':
        this.tone('sine', 1320 * p, 1320 * p, t, 0.09, 0.08, o);
        this.tone('sine', 1760 * p, 1760 * p, t + 0.1, 0.14, 0.08, o);
        break;
      case 'beep_soft':
        this.tone('sine', 990 * p, 990 * p, t, 0.08, 0.05, o);
        break;
      case 'relay':
        this.noise('white', t, 0.01, 0.4, o, { type: 'highpass', f0: 2000 });
        this.noise('white', t + 0.012, 0.01, 0.25, o, { type: 'highpass', f0: 2600 });
        break;
      case 'switch':
        this.noise('white', t, 0.015, 0.5, o, { type: 'bandpass', f0: 3200 * p, q: 2 });
        this.tone('sine', 1900 * p, 1700 * p, t, 0.05, 0.05, o);
        break;
      case 'lever':
        this.noise('white', t, 0.25, 0.2, o, { type: 'bandpass', f0: 1200, f1: 700, q: 4 }, 0.02);
        this.impact(t + 0.24, 0.8, o, 760);
        break;
      case 'glass_seal':
        this.noise('white', t, 0.6, 0.25, o, { type: 'bandpass', f0: 600, f1: 3500, q: 3 }, 0.1);
        this.ring(2400 * p, t + 0.6, 1.2, 0.05, o);
        this.impact(t + 0.58, 0.3, o, 2400);
        break;
      case 'ping_signal':
        this.tone('sine', 1560 * p, 1540 * p, t, 0.6, 0.1, o, 0.003);
        this.tone('sine', 1560 * p, 1540 * p, t + 0.24, 0.5, 0.035, o, 0.003);
        break;
      case 'power_up':
        this.tone('sawtooth', 60, 240, t, 1.2, 0.05, o, 0.2);
        this.tone('sine', 120, 480, t, 1.2, 0.09, o, 0.2);
        this.relayAt(t + 1.15, o);
        break;
      case 'power_down':
        this.tone('sine', 480, 60, t, 1.0, 0.08, o, 0.02);
        break;
      case 'hum_on':
        this.tone('sine', 50, 50, t, 1.5, 0.12, o, 0.1);
        this.tone('sine', 100, 100, t, 1.5, 0.05, o, 0.1);
        break;
      case 'ignite':
        this.noise('white', t, 0.06, 0.8, o, { type: 'highpass', f0: 1500 });
        this.noise('brown', t, 1.4, 0.9, o, { type: 'lowpass', f0: 250, f1: 600 }, 0.02);
        this.tone('sine', 70, 40, t, 1.2, 0.5, o, 0.02);
        break;
      case 'valve':
        this.noise('white', t, 0.4, 0.15, o, { type: 'bandpass', f0: 2600 * p, f1: 1900 * p, q: 8 }, 0.04);
        this.impact(t + 0.38, 0.3, o, 1500);
        break;
      case 'gear_spin':
        for (let i = 0; i < 8; i++) this.noise('white', t + i * 0.03, 0.012, 0.25, o, { type: 'bandpass', f0: 2900 * p + i * 40, q: 5 });
        this.tone('triangle', 300 * p, 520 * p, t, 0.3, 0.05, o, 0.02);
        break;
      case 'magnet':
        this.tone('sine', 220 * p, 660 * p, t, 0.22, 0.12, o, 0.02);
        this.noise('white', t, 0.2, 0.12, o, { type: 'bandpass', f0: 800, f1: 3000, q: 2 }, 0.02);
        break;
      case 'engrave':
        this.noise('white', t, 0.7, 0.18, o, { type: 'bandpass', f0: 5200, f1: 4400, q: 10 }, 0.03);
        this.tone('sine', 4100, 3900, t, 0.7, 0.012, o, 0.05);
        break;
      case 'polish':
        this.noise('white', t, 0.6, 0.16, o, { type: 'bandpass', f0: 2400, f1: 3400, q: 1.4 }, 0.15);
        break;
      case 'crate_unlock':
        this.impact(t, 0.4, o, 1600);
        this.noise('white', t + 0.05, 0.4, 0.2, o, { type: 'highpass', f0: 3200 }, 0.01);
        break;
      case 'lid_creak':
        this.tone('sawtooth', 110, 90, t, 0.6, 0.04, o, 0.1);
        this.noise('white', t, 0.6, 0.12, o, { type: 'bandpass', f0: 900, f1: 1300, q: 12 }, 0.1);
        break;
      case 'deploy':
        this.tone('sawtooth', 120 * p, 220 * p, t, 0.7, 0.045, o, 0.05);
        this.noise('white', t, 0.7, 0.08, o, { type: 'bandpass', f0: 900, q: 1 }, 0.1);
        this.impact(t + 0.68, 0.55, o, 1000);
        break;
      case 'pressure_ok':
        this.tone('sine', 880, 880, t, 0.25, 0.06, o);
        this.noise('white', t, 0.4, 0.12, o, { type: 'highpass', f0: 3000 }, 0.02);
        break;
      case 'whoosh':
        this.noise('white', t, 0.6, 0.3, o, { type: 'bandpass', f0: 400, f1: 2400, q: 1.2 }, 0.2);
        break;
      case 'complete': {
        // 과한 팡파르 대신 기계식 '확인' — 묵직한 결합 + 낮은 종 같은 울림 2음
        const w = this.out(0.6);
        this.tone('sine', 392 * p, 390 * p, t + 0.05, 1.8, 0.08, w, 0.01);
        this.tone('sine', 587 * p, 585 * p, t + 0.22, 1.8, 0.06, w, 0.01);
        this.tone('sine', 784 * p, 782 * p, t + 0.22, 1.2, 0.025, w, 0.01);
        break;
      }
    }
  }

  private relayAt(t: number, o: AudioNode) {
    this.noise('white', t, 0.012, 0.3, o, { type: 'highpass', f0: 2000 });
  }

  /** 연속음 */
  loop(kind: 'engine' | 'turbine' | 'flow' | 'tension' | 'room' | 'grind' | 'hydraulic_hold' | 'charge'): LoopHandle {
    if (!this.ready()) return { set() {}, stop() {} };
    const ctx = this.ctx as Ctx;
    const o = this.out(kind === 'room' ? 0 : 0.2) as GainNode;
    o.gain.value = 0;
    const nodes: AudioScheduledSourceNode[] = [];
    const src = (k: 'white' | 'brown') => {
      const s = ctx.createBufferSource();
      s.buffer = buffers(ctx)[k];
      s.loop = true;
      nodes.push(s);
      return s;
    };
    const osc = (type: OscillatorType, f: number) => {
      const s = ctx.createOscillator();
      s.type = type;
      s.frequency.value = f;
      nodes.push(s);
      return s;
    };
    const filt = (type: BiquadFilterType, f: number, q = 1) => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    let pitchTargets: { p: AudioParam; base: number }[] = [];
    let toneTargets: { p: AudioParam; base: number }[] = [];
    switch (kind) {
      case 'engine': {
        const lp = filt('lowpass', 180, 0.7);
        src('brown').connect(lp).connect(o);
        const hp = filt('bandpass', 1200, 0.5);
        const g2 = ctx.createGain();
        g2.gain.value = 0.25;
        src('white').connect(hp).connect(g2).connect(o);
        const sub = osc('sine', 42);
        const g3 = ctx.createGain();
        g3.gain.value = 0.4;
        sub.connect(g3).connect(o);
        toneTargets = [{ p: lp.frequency, base: 180 }, { p: hp.frequency, base: 1200 }];
        pitchTargets = [{ p: sub.frequency, base: 42 }];
        break;
      }
      case 'turbine': {
        const a = osc('sine', 380);
        const b = osc('triangle', 760);
        const g2 = ctx.createGain();
        g2.gain.value = 0.3;
        a.connect(o);
        b.connect(g2).connect(o);
        const bp = filt('bandpass', 2500, 3);
        const g3 = ctx.createGain();
        g3.gain.value = 0.4;
        src('white').connect(bp).connect(g3).connect(o);
        pitchTargets = [{ p: a.frequency, base: 380 }, { p: b.frequency, base: 760 }, { p: bp.frequency, base: 2500 }];
        break;
      }
      case 'flow': {
        const bp = filt('bandpass', 700, 2);
        src('white').connect(bp).connect(o);
        const lfo = osc('sine', 3);
        const lg = ctx.createGain();
        lg.gain.value = 250;
        lfo.connect(lg).connect(bp.frequency);
        toneTargets = [{ p: bp.frequency, base: 700 }];
        break;
      }
      case 'tension': {
        // 자석에 끌려가는 긴장감: 낮은 하모닉 드론 + 거리 따라 오르는 음정
        const a = osc('sine', 110);
        const b = osc('sine', 165.5);
        const g2 = ctx.createGain();
        g2.gain.value = 0.5;
        a.connect(o);
        b.connect(g2).connect(o);
        pitchTargets = [{ p: a.frequency, base: 110 }, { p: b.frequency, base: 165.5 }];
        break;
      }
      case 'grind': {
        const bp = filt('bandpass', 3000, 4);
        src('white').connect(bp).connect(o);
        toneTargets = [{ p: bp.frequency, base: 3000 }];
        break;
      }
      case 'hydraulic_hold': {
        const lp = filt('lowpass', 400, 1);
        src('brown').connect(lp).connect(o);
        const w = osc('sine', 260);
        const g2 = ctx.createGain();
        g2.gain.value = 0.15;
        w.connect(g2).connect(o);
        pitchTargets = [{ p: w.frequency, base: 260 }];
        break;
      }
      case 'charge': {
        const a = osc('sawtooth', 80);
        const lp = filt('lowpass', 600, 4);
        a.connect(lp).connect(o);
        pitchTargets = [{ p: a.frequency, base: 80 }];
        toneTargets = [{ p: lp.frequency, base: 600 }];
        break;
      }
      case 'room': {
        const lp = filt('lowpass', 220, 0.5);
        src('brown').connect(lp).connect(o);
        const h = osc('sine', 60);
        const g2 = ctx.createGain();
        g2.gain.value = 0.12;
        h.connect(g2).connect(o);
        break;
      }
    }
    for (const n of nodes) n.start();
    let stopped = false;
    return {
      set: ({ gain, pitch, tone }) => {
        if (stopped) return;
        const now = ctx.currentTime;
        if (gain !== undefined) o.gain.setTargetAtTime(Math.max(0, gain), now, 0.06);
        if (pitch !== undefined) for (const tp of pitchTargets) tp.p.setTargetAtTime(tp.base * pitch * this.rate, now, 0.08);
        if (tone !== undefined) for (const tt of toneTargets) tt.p.setTargetAtTime(tt.base * tone, now, 0.08);
      },
      stop: (fade = 0.3) => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        o.gain.cancelScheduledValues(now);
        o.gain.setTargetAtTime(0, now, fade / 3);
        for (const n of nodes) n.stop(now + fade + 0.1);
        setTimeout(() => o.disconnect(), (fade + 0.3) * 1000);
      },
    };
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}

// ───────────────────────── 햅틱 ─────────────────────────
export type HapticId = 'tick' | 'detent' | 'resist' | 'snap' | 'lock' | 'heavy_lock' | 'success' | 'engine' | 'rumble_soft' | 'warn' | 'weld';

/**
 * 네이티브 앱(Capacitor)에서는 Taptic Engine, Android 웹은 navigator.vibrate.
 * iOS Safari(웹 프리뷰)는 진동 API 가 없어 실제 진동은 없다 → 프리뷰에서는 화면 테두리 '햅틱 표시'로 대신 확인.
 */
export class HapticKit {
  enabled = true;
  listeners = new Set<(id: HapticId, strength: number) => void>();
  log: { id: HapticId; t: number }[] = [];
  private lastAt = 0;
  private engineTimer: ReturnType<typeof setInterval> | null = null;

  fire(id: HapticId) {
    if (!this.enabled) return;
    const now = performance.now();
    // 과도한 연속 진동 방지 (tick 류는 45ms 간격)
    if ((id === 'tick' || id === 'detent' || id === 'weld') && now - this.lastAt < 45) return;
    this.lastAt = now;
    this.log.push({ id, t: now });
    if (this.log.length > 80) this.log.shift();
    const strength = { tick: 0.2, detent: 0.35, resist: 0.3, snap: 0.7, lock: 0.8, heavy_lock: 1, success: 0.9, engine: 0.6, rumble_soft: 0.3, warn: 0.6, weld: 0.25 }[id];
    for (const l of this.listeners) l(id, strength);
    const vib = (p: number | number[]) => {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(p);
    };
    const impact = (style: ImpactStyle, fallback: number | number[]) => {
      Haptics.impact({ style }).catch(() => vib(fallback));
    };
    switch (id) {
      case 'tick':
      case 'weld':
        impact(ImpactStyle.Light, 8);
        break;
      case 'detent':
      case 'resist':
        impact(ImpactStyle.Light, 14);
        break;
      case 'snap':
        impact(ImpactStyle.Medium, 30);
        break;
      case 'lock':
        impact(ImpactStyle.Heavy, 45);
        break;
      case 'heavy_lock':
        // 결합 순간: 짧고 강한 두 번 (충격 + 안착)
        impact(ImpactStyle.Heavy, [55, 35, 25]);
        setTimeout(() => Haptics.impact({ style: ImpactStyle.Medium }).catch(() => undefined), 70);
        break;
      case 'success':
        Haptics.notification({ type: NotificationType.Success }).catch(() => vib([30, 50, 60]));
        break;
      case 'warn':
        Haptics.notification({ type: NotificationType.Warning }).catch(() => vib([40, 40, 40]));
        break;
      case 'engine':
      case 'rumble_soft':
        impact(id === 'engine' ? ImpactStyle.Medium : ImpactStyle.Light, id === 'engine' ? 25 : 12);
        break;
    }
  }

  /** 엔진 작동 중 맥동 진동: 추력에 따라 간격이 짧아짐 */
  engine(throttle: number) {
    if (this.engineTimer) {
      clearInterval(this.engineTimer);
      this.engineTimer = null;
    }
    if (throttle <= 0.05 || !this.enabled) return;
    const period = Math.round(260 - throttle * 170);
    this.engineTimer = setInterval(() => this.fire(throttle > 0.6 ? 'engine' : 'rumble_soft'), period);
  }

  dispose() {
    this.engine(0);
    this.listeners.clear();
  }
}
