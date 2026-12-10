/**
 * 적응형 품질 (병 속 구슬만 조정, 꺼낸 구슬은 항상 최고 품질 유지)
 * 색 · 디자인은 그대로 두고 DPR → 스텝 수 → 두 번째 별가루 층 → 그림자 순으로 줄인다.
 *
 * 안정화(hysteresis)
 *  - 하향: 최근 2초 평균 프레임 > 24ms (≈ 41fps 미만)
 *  - 상향: 최근 6초 평균 < 13ms 이고, 마지막 변경 후 8초 경과
 *  - 같은 두 단계 사이를 오간 횟수가 2회를 넘으면 낮은 쪽에 고정 (화면이 계속 바뀌지 않게)
 */
export interface QualityTier {
  name: string;
  dprCap: number;
  maxSteps: number;
  minSteps: number;
  starLayers: number;
  shadowSize: number;
}

export const QUALITY_TIERS: QualityTier[] = [
  { name: '최고', dprCap: 2, maxSteps: 16, minSteps: 5, starLayers: 1, shadowSize: 1024 },
  { name: '높음', dprCap: 1.75, maxSteps: 12, minSteps: 5, starLayers: 1, shadowSize: 1024 },
  { name: '보통', dprCap: 1.5, maxSteps: 9, minSteps: 4, starLayers: 0.6, shadowSize: 512 },
  { name: '절약', dprCap: 1.25, maxSteps: 7, minSteps: 4, starLayers: 0, shadowSize: 512 },
  { name: '최소', dprCap: 1, maxSteps: 5, minSteps: 3, starLayers: 0, shadowSize: 256 },
];

export class AdaptiveQuality {
  tier: number;
  locked = false;
  forced: number | null = null;
  private samples: { t: number; ms: number }[] = [];
  private lastChange = 0;
  private flips = new Map<string, number>();
  onChange?: (tier: QualityTier, index: number) => void;

  constructor(initial: number) {
    this.tier = initial;
  }

  static initialFor(isMobile: boolean, cores = 4): number {
    if (!isMobile) return 0;
    return cores >= 6 ? 1 : 2;
  }

  get current(): QualityTier {
    return QUALITY_TIERS[this.forced ?? this.tier];
  }

  force(i: number | null) {
    this.forced = i;
    this.onChange?.(this.current, this.forced ?? this.tier);
  }

  /** 측정은 '움직이는 장면'에서만 (애니메이션 중 프레임 드랍 판단). paused 면 기록하지 않음 */
  sample(nowMs: number, frameMs: number) {
    if (this.forced !== null) return;
    this.samples.push({ t: nowMs, ms: Math.min(frameMs, 100) });
    while (this.samples.length && nowMs - this.samples[0].t > 6000) this.samples.shift();
    const avg = (win: number) => {
      const s = this.samples.filter((x) => nowMs - x.t <= win);
      if (s.length < 20) return null;
      return s.reduce((a, b) => a + b.ms, 0) / s.length;
    };
    const a2 = avg(2000);
    if (a2 !== null && a2 > 24 && this.tier < QUALITY_TIERS.length - 1 && nowMs - this.lastChange > 2000) {
      this.change(this.tier + 1, nowMs);
      return;
    }
    const a6 = avg(6000);
    if (!this.locked && a6 !== null && a6 < 13 && this.tier > 0 && nowMs - this.lastChange > 8000) {
      this.change(this.tier - 1, nowMs);
    }
  }

  private change(next: number, nowMs: number) {
    const key = `${Math.min(next, this.tier)}-${Math.max(next, this.tier)}`;
    const f = (this.flips.get(key) ?? 0) + 1;
    this.flips.set(key, f);
    this.tier = next;
    this.lastChange = nowMs;
    this.samples = [];
    if (f > 2) this.locked = true;
    this.onChange?.(this.current, this.tier);
  }
}
