import { hashString, rng } from './seed';

/**
 * 기억구슬 물리 (병 내부 프로파일은 기존 marblePhysics 와 동일)
 *
 * 기존 엔진에서 바꾼 점
 *  - 구슬끼리 충돌: 모든 쌍 O(n²) → 공간 해시 격자 O(n) (365개에서도 프레임 내 처리)
 *  - 초기 배치 · 안착: Math.random → 기록 id 로 만든 결정적 난수 (새로고침 · 다른 기기에서도 같은 자리)
 *  - 구른 거리만큼 실제 회전 (쿼터니언), 정착 후 sleep — 잠든 구슬은 연산하지 않는다
 *  - 새 구슬 투입(drop) · 병 흔들기 · 바닥/벽/천장 이탈 방지 재클램프
 *  - 관통 방지: 하위 스텝마다 위치 보정 후 병 경계 재클램프, 속도 상한
 */

export interface OrbBody {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 회전 쿼터니언 (x,y,z,w) */
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  r: number;
  sleeping: boolean;
  restTimer: number;
  /** 물리에서 제외 (선택되어 병 밖에 있거나 탄생 연출 중) */
  frozen: boolean;
  /** 이번 하위 스텝의 접촉 (1 바닥 · 2 벽 · 4 천장) — 내부용 */
  contact: number;
}

const FLOOR_Y = 0.05;
const CEIL_Y = 4.35;
const GRAVITY = -22;
const MAX_SPEED = 14;
const SOLVER_ITERS = 4;

export function jarInnerRadiusAtY(y: number): number {
  if (y < 0.25) return 1.5;
  if (y < 0.55) return 1.5 + ((y - 0.25) / 0.3) * 0.24;
  if (y <= 3.2) return 1.74;
  if (y <= 3.65) return 1.74 - ((y - 3.2) / 0.45) * 0.14;
  if (y <= 4.35) return 1.6 - ((y - 3.65) / 0.7) * 0.48;
  return 1.04;
}

/**
 * 구슬 수에 따른 반지름: 24개까지는 원래 크기, 그 이상은 전체 부피를 유지하도록 줄인다
 * (병 높이의 절반 남짓을 채우는 풍성한 구성, 365개에서도 병 밖으로 넘치지 않음)
 */
export function orbRadiusFor(count: number, id: string): number {
  const base = 0.46 * Math.min(1, Math.cbrt(24 / Math.max(1, count)));
  const v = 0.86 + rng(hashString(`size:${id}`))() * 0.28;
  return base * v;
}

export class OrbPhysics {
  bodies: OrbBody[] = [];
  shakeTimer = 0;
  shakeOffset = { x: 0, y: 0, z: 0 };
  private simTime = 0;
  private grid = new Map<number, number[]>();
  private _prev = new Float64Array(0);
  private cell = 1;
  activeCount = 0;

  /** 기록 목록으로 바디 생성 + 결정적 안착 (기존 위치가 있으면 유지) */
  setBodies(ids: string[], keep?: Map<string, OrbBody>, frozen: Set<string> = new Set()): void {
    const n = ids.length;
    const seed = hashString(ids.join('|'));
    const r = rng(seed);
    const next: OrbBody[] = [];
    let maxR = 0.1;
    ids.forEach((id, i) => {
      const radius = orbRadiusFor(n, id);
      maxR = Math.max(maxR, radius);
      const old = keep?.get(id);
      // 구슬 수가 조금 바뀐 정도(크기 차 10% 미만)면 기존 자리 · 크기 유지 → 새 기록이 생겨도 기존 구슬이 순간이동하지 않음
      if (old && Math.abs(old.r - radius) / radius < 0.1) {
        old.frozen = frozen.has(id);
        next.push(old);
        return;
      }
      // 아래부터 나선형으로 쌓아 둔 뒤 안착 (오래된 기록일수록 아래)
      const perLayer = Math.max(1, Math.floor((Math.PI * 1.45 * 1.45) / (Math.PI * radius * radius * 1.25)));
      const layer = Math.floor(i / perLayer);
      const k = i % perLayer;
      const ang = k * 2.39996 + layer * 0.7 + r() * 0.3;
      const ring = (1.45 - radius) * Math.sqrt((k + 0.5) / perLayer);
      const q = randomQuat(rng(hashString(`rot:${id}`)));
      next.push({
        id,
        x: Math.cos(ang) * ring,
        y: FLOOR_Y + radius + layer * radius * 2.02 + r() * 0.02,
        z: Math.sin(ang) * ring,
        vx: 0,
        vy: 0,
        vz: 0,
        qx: q[0],
        qy: q[1],
        qz: q[2],
        qw: q[3],
        r: radius,
        sleeping: false,
        restTimer: 0,
        frozen: frozen.has(id),
        contact: 0,
      });
    });
    this.bodies = next;
    this.cell = maxR * 2.05;
    this.settle(r);
  }

  /** 보이지 않는 사전 시뮬레이션으로 자연스럽게 안착 (결정적) */
  private settle(r: () => number, maxSteps = 220): void {
    const fresh = this.bodies.filter((b) => !b.sleeping && !b.frozen);
    if (fresh.length === 0) return;
    for (const b of fresh) {
      b.vx = (r() - 0.5) * 0.8;
      b.vz = (r() - 0.5) * 0.8;
      b.vy = 0;
    }
    for (let i = 0; i < maxSteps; i++) {
      this.step(1 / 60, false);
      if (this.activeCount === 0) break;
    }
    // 남은 미세한 겹침을 위치만으로 풀어 줌 (중력 없이, 잠든 구슬도 포함)
    this.relax(24);
    for (const b of this.bodies) {
      this.clamp(b);
      b.vx = b.vy = b.vz = 0;
      b.sleeping = true;
      b.restTimer = 0;
    }
    this.activeCount = 0;
  }

  triggerShake(intensity = 1): void {
    this.shakeTimer = 1.15;
    const r = rng((Date.now() & 0xffffffff) >>> 0);
    for (const b of this.bodies) {
      if (b.frozen) continue;
      const a = r() * Math.PI * 2;
      const hs = (1.5 + r() * 3.2) * intensity;
      b.vx = Math.cos(a) * hs;
      b.vz = Math.sin(a) * hs;
      b.vy = (8 + r() * 9) * intensity;
      b.sleeping = false;
      b.restTimer = 0;
    }
  }

  /** 새 구슬을 병 입구에서 떨어뜨림 */
  drop(id: string, x: number, y: number, z: number, vy = -2.5): void {
    const b = this.bodies.find((o) => o.id === id);
    if (!b) return;
    b.frozen = false;
    b.x = x;
    b.y = Math.min(y, CEIL_Y - b.r);
    b.z = z;
    b.vx = 0;
    b.vy = vy;
    b.vz = 0;
    b.sleeping = false;
    b.restTimer = 0;
  }

  get isActive(): boolean {
    return this.shakeTimer > 0 || this.bodies.some((b) => !b.sleeping && !b.frozen);
  }

  update(dt: number): boolean {
    // 흔들기 동안 병 자체의 탄성 진동 (기존과 동일한 느낌)
    if (this.shakeTimer > 0) {
      this.simTime += dt;
      this.shakeTimer -= dt * 1.35;
      const p = Math.max(0, this.shakeTimer / 0.85);
      const amp = p * p * 0.16;
      this.shakeOffset.x = Math.sin(this.simTime * 28) * amp;
      this.shakeOffset.y = Math.cos(this.simTime * 34) * amp * 0.35;
      this.shakeOffset.z = Math.sin(this.simTime * 22.4) * amp * 0.7;
    } else {
      this.shakeOffset.x *= 0.85;
      this.shakeOffset.y *= 0.85;
      this.shakeOffset.z *= 0.85;
    }
    if (!this.isActive) return false;
    const elapsed = Math.min(dt, 1 / 30);
    const steps = Math.ceil(elapsed * 60);
    for (let i = 0; i < steps; i++) this.step(elapsed / steps, true);
    return true;
  }

  /**
   * 위치 기반(PBD) 적분: 예측 이동 → 위치 제약(구슬끼리 · 병) 반복 해소 → 실제 이동량으로 속도 재계산.
   * 쌓인 더미가 중력에 눌려 서로 파고들지 않고, 멈춘 구슬은 속도가 0 이 되어 바로 잠든다.
   */
  private step(dt: number, live: boolean): void {
    const sub = 3;
    const h = dt / sub;
    const awake = this.bodies.filter((b) => !b.sleeping && !b.frozen);
    if (awake.length === 0) {
      this.activeCount = 0;
      return;
    }
    const prev = this._prev.length >= this.bodies.length * 6 ? this._prev : (this._prev = new Float64Array(this.bodies.length * 6));
    for (let s = 0; s < sub; s++) {
      for (let k = 0; k < this.bodies.length; k++) {
        const b = this.bodies[k];
        if (b.sleeping || b.frozen) {
          prev[k * 6] = NaN; // 이 하위 스텝에서 적분하지 않음 (도중에 깨어나면 정지 상태에서 시작)
          continue;
        }
        b.vy += GRAVITY * h;
        const damp = 0.996;
        b.vx *= damp;
        b.vy *= damp;
        b.vz *= damp;
        const sp = Math.hypot(b.vx, b.vy, b.vz);
        if (sp > MAX_SPEED) {
          const f = MAX_SPEED / sp;
          b.vx *= f;
          b.vy *= f;
          b.vz *= f;
        }
        prev[k * 6] = b.x;
        prev[k * 6 + 1] = b.y;
        prev[k * 6 + 2] = b.z;
        prev[k * 6 + 3] = b.vx;
        prev[k * 6 + 4] = b.vy;
        prev[k * 6 + 5] = b.vz;
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.z += b.vz * h;
        b.contact = 0;
        b.contact |= this.clamp(b);
      }
      for (let it = 0; it < SOLVER_ITERS; it++) {
        const worst = this.collide(live && it === 0, false);
        for (const b of this.bodies) if (!b.frozen && !b.sleeping) b.contact |= this.clamp(b);
        if (worst < 0.002) break;
      }
      for (let k = 0; k < this.bodies.length; k++) {
        const b = this.bodies[k];
        if (b.sleeping || b.frozen) continue;
        const px = prev[k * 6];
        if (Number.isNaN(px)) {
          b.vx = b.vy = b.vz = 0;
          continue;
        }
        const pz = prev[k * 6 + 2];
        const ovy = prev[k * 6 + 4];
        b.vx = (b.x - px) / h;
        b.vy = (b.y - prev[k * 6 + 1]) / h;
        b.vz = (b.z - pz) / h;
        // 바닥: 빠르게 떨어졌으면 '톡' 하고 낮게 튐 + 마찰
        if (b.contact & 1) {
          if (ovy < -0.6) {
            b.vy = -ovy * 0.3;
            if (live) this.onImpact?.(-ovy);
          }
          b.vx *= 0.9;
          b.vz *= 0.9;
        }
        // 벽: 흔들 때 출렁이도록 약간 되튕김
        if (b.contact & 2) {
          const d = Math.hypot(b.x, b.z) || 1;
          const nx = b.x / d;
          const nz = b.z / d;
          const vn = prev[k * 6 + 3] * nx + prev[k * 6 + 5] * nz;
          if (vn > 0.4) {
            b.vx -= 0.45 * vn * nx;
            b.vz -= 0.45 * vn * nz;
          }
        }
        // 구른 만큼 회전 (축 = up × 이동)
        const dx = b.x - px;
        const dz = b.z - pz;
        const dist = Math.hypot(dx, dz);
        if (dist > 1e-5) rotate(b, dz / dist, 0, -dx / dist, dist / b.r);
      }
    }
    // sleep 판정
    let active = 0;
    for (const b of this.bodies) {
      if (b.sleeping || b.frozen) continue;
      const v2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz;
      if (v2 < 0.05) {
        b.restTimer += dt;
        if (b.restTimer > 0.3) {
          b.sleeping = true;
          b.vx = b.vy = b.vz = 0;
          continue;
        }
      } else b.restTimer = 0;
      active++;
    }
    // 모두 잠드는 순간 한 번: 깊은 더미에 남은 미세한 겹침을 위치만으로 정리 (움직임이 끝난 뒤라 눈에 띄지 않음)
    if (active === 0 && this.activeCount > 0) this.relax(this.bodies.length >= 120 ? 32 : 12);
    this.activeCount = active;
  }

  private relax(passes: number) {
    for (let k = 0; k < passes; k++) {
      if (this.collide(false, true) < 1e-3) break;
      for (const b of this.bodies) if (!b.frozen) this.clamp(b);
    }
  }

  private key(ix: number, iy: number, iz: number): number {
    return ((ix + 64) * 131 + (iy + 64)) * 131 + (iz + 64);
  }

  /** 구슬끼리 겹침 해소. 반환: 이번 회차의 최대 겹침 (반지름 대비) */
  private collide(live: boolean, relax: boolean): number {
    let worst = 0;
    const g = this.grid;
    g.clear();
    const c = this.cell;
    const list = this.bodies;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.frozen) continue;
      const k = this.key(Math.floor(b.x / c), Math.floor(b.y / c), Math.floor(b.z / c));
      const arr = g.get(k);
      if (arr) arr.push(i);
      else g.set(k, [i]);
    }
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.frozen) continue;
      const ix = Math.floor(a.x / c);
      const iy = Math.floor(a.y / c);
      const iz = Math.floor(a.z / c);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) {
            const arr = g.get(this.key(ix + dx, iy + dy, iz + dz));
            if (!arr) continue;
            for (const j of arr) {
              if (j <= i) continue;
              const b = list[j];
              if (a.sleeping && b.sleeping && !relax) continue;
              const ddx = b.x - a.x;
              const ddy = b.y - a.y;
              const ddz = b.z - a.z;
              const min = a.r + b.r;
              const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
              if (d2 >= min * min || d2 < 1e-10) continue;
              const d = Math.sqrt(d2);
              const nx = ddx / d;
              const ny = ddy / d;
              const nz = ddz / d;
              const overlap = min - d;
              worst = Math.max(worst, overlap / Math.min(a.r, b.r));
              // 질량 ∝ r³, 잠든 구슬은 무겁게 취급 (쌓인 더미가 쉽게 무너지지 않게). 정리(relax) 단계에서는 동등
              const ma = a.sleeping && !relax ? 1e6 : a.r ** 3;
              const mb = b.sleeping && !relax ? 1e6 : b.r ** 3;
              const wa = mb / (ma + mb);
              const wb = ma / (ma + mb);
              a.x -= nx * overlap * wa;
              a.y -= ny * overlap * wa;
              a.z -= nz * overlap * wa;
              b.x += nx * overlap * wb;
              b.y += ny * overlap * wb;
              b.z += nz * overlap * wb;
              // 부딪힘 감지(소리 · 잠든 구슬 깨우기)만. 속도는 step 에서 실제 이동량으로 다시 계산
              if (!live) continue;
              const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz;
              if (rv < -0.6) {
                if (a.sleeping) wake(a);
                if (b.sleeping) wake(b);
                this.onImpact?.(-rv);
              }
            }
          }
    }
    return worst;
  }

  onImpact?: (speed: number) => void;

  /** 병 경계로 되돌림. 반환: 1 바닥 · 2 벽 · 4 천장 접촉 */
  private clamp(b: OrbBody): number {
    let c = 0;
    const minY = FLOOR_Y + b.r;
    if (b.y < minY) {
      b.y = minY;
      c |= 1;
    }
    const maxY = CEIL_Y - b.r;
    if (b.y > maxY) {
      b.y = maxY;
      c |= 4;
    }
    const maxR = Math.max(0.05, jarInnerRadiusAtY(b.y) - b.r);
    const dXZ = Math.hypot(b.x, b.z);
    if (dXZ > maxR) {
      b.x = (b.x / dXZ) * maxR;
      b.z = (b.z / dXZ) * maxR;
      c |= 2;
    }
    return c;
  }

  /** 정착 상태 검증용 (테스트): 겹침 최대치 · 병 밖 이탈 여부 */
  diagnostics(): { maxOverlap: number; outside: number; sleeping: number } {
    let maxOverlap = 0;
    let outside = 0;
    let sleeping = 0;
    const live = this.bodies.filter((b) => !b.frozen);
    for (let i = 0; i < live.length; i++) {
      const a = live[i];
      if (a.sleeping) sleeping++;
      if (a.y < FLOOR_Y + a.r - 1e-3 || a.y > CEIL_Y - a.r + 1e-3 || Math.hypot(a.x, a.z) > jarInnerRadiusAtY(a.y) - a.r + 1e-3) outside++;
      for (let j = i + 1; j < live.length; j++) {
        const b = live[j];
        const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        maxOverlap = Math.max(maxOverlap, (a.r + b.r - d) / Math.min(a.r, b.r));
      }
    }
    return { maxOverlap, outside, sleeping };
  }
}

function wake(b: OrbBody) {
  b.sleeping = false;
  b.restTimer = 0;
}

function randomQuat(r: () => number): [number, number, number, number] {
  const u1 = r();
  const u2 = r() * Math.PI * 2;
  const u3 = r() * Math.PI * 2;
  const a = Math.sqrt(1 - u1);
  const b = Math.sqrt(u1);
  return [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
}

/** 세계 축 (ax,ay,az) 기준 angle 만큼 회전을 앞에 곱함 */
function rotate(b: OrbBody, ax: number, ay: number, az: number, angle: number) {
  const s = Math.sin(angle / 2);
  const rx = ax * s;
  const ry = ay * s;
  const rz = az * s;
  const rw = Math.cos(angle / 2);
  const { qx, qy, qz, qw } = b;
  b.qx = rw * qx + rx * qw + ry * qz - rz * qy;
  b.qy = rw * qy - rx * qz + ry * qw + rz * qx;
  b.qz = rw * qz + rx * qy - ry * qx + rz * qw;
  b.qw = rw * qw - rx * qx - ry * qy - rz * qz;
  const n = Math.hypot(b.qx, b.qy, b.qz, b.qw) || 1;
  b.qx /= n;
  b.qy /= n;
  b.qz /= n;
  b.qw /= n;
}
