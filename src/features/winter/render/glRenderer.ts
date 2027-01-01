/**
 * 눈사람 전용 실시간 렌더러.
 * 화면 밖 버퍼에 그린 뒤 픽셀을 읽어 검증하고, 정상일 때만 화면 캔버스를 한 번에 바꾼다.
 * (화면을 먼저 지우고 GPU 캔버스를 복사하면, 복사가 늦거나 비었을 때 그대로 깜빡임이 된다)
 */
import { FIG_FRAG, VERT } from './glsl';
import { clamp } from './noise';

export interface ManPose {
  x: number;
  height: number;
  seed: number;
  lean: number;
  tilt: number;
  turn: number;
  melt: number;
  squash: number;
  body: number;
  head: number;
  arc: number;
  blink: number;
  eyes: number;
  nose: number;
  scarf: number;
  buttons: number;
  armL: number;
  armR: number;
  raiseL: number;
  raiseR: number;
  sway: number;
  headSnow: number;
  side: number;
  nod: number;
}

export const basePose = (p: Partial<ManPose>): ManPose => ({
  x: 0, height: 27, seed: 3, lean: 0, tilt: 0, turn: 0, melt: 0, squash: 0, body: 1, head: 1, arc: 1, blink: 0,
  eyes: 1, nose: 1, scarf: 1, buttons: 1, armL: 1, armR: 1, raiseL: 0, raiseR: 0, sway: 0, headSnow: 0, side: 1, nod: 0, ...p,
});

export interface Heart { x: number; y: number; size: number }
const UNIT = 1.92;
interface Program { p: WebGLProgram; names: string[]; u: Record<string, WebGLUniformLocation | null>; shaders: WebGLShader[] }

export class SnowGL {
  private gl: WebGL2RenderingContext;
  private cv: HTMLCanvasElement;
  private fig: Program;
  private tex: WebGLTexture;
  private tw = 0;
  private th = 0;
  private buf = new Uint8Array(0);
  lost = false;

  private static shared: SnowGL | null | undefined;
  private static warming: Promise<void> | null = null;

  /** 셰이더를 백그라운드에서 준비한다 (화면이 멈추지 않는다) */
  static warm(): Promise<void> {
    if (SnowGL.shared && !SnowGL.shared.lost) return Promise.resolve();
    return (SnowGL.warming ??= SnowGL.build().finally(() => { SnowGL.warming = null; }));
  }
  private static async build(): Promise<void> {
    try {
      const r = new SnowGL();
      const ext = r.gl.getExtension('KHR_parallel_shader_compile');
      while (ext && !r.lost && !r.gl.getProgramParameter(r.fig.p, ext.COMPLETION_STATUS_KHR)) await new Promise((q) => setTimeout(q, 16));
      r.finish(r.fig);
      SnowGL.shared = r;
    } catch (e) {
      console.warn('[winter] WebGL2 사용 불가', e);
      SnowGL.shared = null;
    }
  }

  /** warm() 으로 준비된 공용 렌더러. 컨텍스트를 잃었으면 뒤에서 다시 준비한다 (그동안 화면은 마지막 그림을 유지) */
  static get(): SnowGL | null {
    const r = SnowGL.shared;
    if (r?.lost) { void SnowGL.warm(); return null; }
    return r ?? null;
  }

  private constructor() {
    this.cv = document.createElement('canvas');
    this.cv.width = this.cv.height = 1;
    const gl = this.cv.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, depth: false });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.cv.addEventListener('webglcontextlost', () => { this.lost = true; });
    this.fig = this.program(FIG_FRAG, ['uSize', 'uS', 'uH', 'uCount', 'A', 'B', 'C', 'D', 'E', 'F', 'uHeart']);
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.bindVertexArray(gl.createVertexArray());
  }

  private program(frag: string, names: string[]): Program {
    const gl = this.gl;
    const p = gl.createProgram()!;
    const shaders = ([[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const).map(([type, src]) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      return s;
    });
    gl.linkProgram(p);
    return { p, names, u: {}, shaders };
  }

  private finish(q: Program) {
    const gl = this.gl;
    if (!gl.getProgramParameter(q.p, gl.LINK_STATUS)) throw new Error([gl.getProgramInfoLog(q.p), ...q.shaders.map((s) => gl.getShaderInfoLog(s))].filter(Boolean).join(' '));
    q.u = Object.fromEntries(q.names.map((n) => [n, gl.getUniformLocation(q.p, n)]));
  }

  private begin(w: number, h: number) {
    const gl = this.gl;
    if (this.tw !== w || this.th !== h) {
      this.tw = w; this.th = h;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
      this.buf = new Uint8Array(w * h * 4);
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /** @returns 화면을 바꿨으면 true. 결과가 비정상이면 이전 그림을 그대로 둔다 */
  drawFigures(ctx: CanvasRenderingContext2D, width: number, height: number, S: number, men: ManPose[], heart: Heart | null, floor = false, AA = 2): boolean {
    const gl = this.gl;
    if (this.lost || !men.length) return false;
    const w = Math.round(width * S), h = Math.round(height * S);
    const cw = w * AA, ch = h * AA;
    this.begin(cw, ch);
    const { p, u } = this.fig;
    gl.useProgram(p);
    gl.uniform2i(u.uSize, cw, ch);
    gl.uniform1f(u.uS, S * AA);
    gl.uniform1f(u.uH, height);
    gl.uniform1i(u.uCount, men.length);
    const v = (n: string, fn: (m: ManPose) => number[]) => gl.uniform4fv(u[n], men.flatMap(fn));
    v('A', (m) => [m.x, m.height / UNIT, m.lean, m.seed]);
    v('B', (m) => [m.tilt, m.turn, m.melt, m.squash]);
    v('C', (m) => [m.body, m.head, m.arc, m.blink]);
    v('D', (m) => [m.eyes, m.nose, m.scarf, m.buttons]);
    v('E', (m) => [m.armL, m.armR, m.raiseL, m.raiseR]);
    v('F', (m) => [m.sway, m.headSnow, m.side, m.nod]);
    gl.uniform4f(u.uHeart, heart?.x ?? 0, heart?.y ?? 0, heart?.size ?? 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, this.buf);
    if (gl.isContextLost()) { this.lost = true; return false; }

    // 축소 (premultiplied)
    const N = w * h;
    const C = new Float32Array(N * 4);
    const k = 1 / (AA * AA * 255);
    let solid = 0;
    for (let j = 0; j < ch; j++) {
      const row = Math.floor((ch - 1 - j) / AA) * w;
      for (let i = 0; i < cw; i++) {
        const q = (j * cw + i) * 4;
        if (!this.buf[q + 3]) continue;
        const o = (row + Math.floor(i / AA)) * 4;
        C[o] += this.buf[q] * k; C[o + 1] += this.buf[q + 1] * k; C[o + 2] += this.buf[q + 2] * k; C[o + 3] += k * 255;
        solid++;
      }
    }
    if (!solid) return false;

    // 바닥 그림자 → 윤곽 음영 → 눈사람
    const sh = new Float32Array(N), tmp = new Float32Array(N);
    const sig = 0.65 * S, R = Math.ceil(sig * 3);
    const G = Array.from({ length: R * 2 + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * sig * sig)));
    const gs = G.reduce((a, b) => a + b);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = C[(j * w + i) * 4 + 3];
      if (a > 0) for (let q = Math.max(0, i - R), e = Math.min(w - 1, i + R); q <= e; q++) tmp[j * w + q] += (a * G[q - i + R]) / gs;
    }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = tmp[j * w + i];
      if (a > 0) for (let q = Math.max(0, j - R), e = Math.min(h - 1, j + R); q <= e; q++) sh[q * w + i] += (a * G[q - j + R]) / gs;
    }
    const img = new ImageData(w, h);
    const px = img.data;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const n = j * w + i, o = n * 4;
        let r = 0, g = 0, b = 0, a = 0;
        if (floor) for (const m of men) {
          const rx = m.height * 0.46 * S;
          const d = Math.hypot(i + 0.5 - m.x * S - rx * 0.08, (j + 0.5 - (height - 4.4) * S) / 0.17) / rx;
          const fa = 0.4 * (1 - clamp((d - 0.3) / 0.7));
          r = 92 * fa + r * (1 - fa); g = 96 * fa + g * (1 - fa); b = 108 * fa + b * (1 - fa); a = fa + a * (1 - fa);
        }
        const s = 0.42 * sh[n];
        r = 104 * s + r * (1 - s); g = 130 * s + g * (1 - s); b = 152 * s + b * (1 - s); a = s + a * (1 - s);
        // 두 번 겹쳐 그려 가장자리를 또렷하게 (승인된 시안과 같은 처리)
        const ia = 1 - C[o + 3];
        for (let t = 0; t < 2; t++) { r = C[o] * 255 + r * ia; g = C[o + 1] * 255 + g * ia; b = C[o + 2] * 255 + b * ia; a = C[o + 3] + a * ia; }
        if (a <= 0) continue;
        px[o] = r / a; px[o + 1] = g / a; px[o + 2] = b / a; px[o + 3] = a * 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return true;
  }
}
