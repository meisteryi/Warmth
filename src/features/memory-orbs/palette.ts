/**
 * 감정 스탬프 → 기억구슬 색감 · 기록 ID → 고유 변주
 *
 * 온기의 실제 감정 체계는 일기 작성 시 고르는 7가지 날씨 스탬프(WEATHER_STAMPS)다.
 * 새 감정을 추가하지 않고, 스탬프 id 그대로 색감 가족에 대응시킨다.
 *  - 슬픔·지친 날도 똑같이 아름답고 소중한 기억으로 표현한다 (희귀도 · 가치 차등 없음)
 *  - 스탬프가 없는 옛 기록 → 투명한 오팔
 *  - 아직 열어 보지 않은 상대의 봉인 편지 → 감정을 드러내지 않는 서리 진주 (스포일러 방지)
 *
 * 색은 스탬프에서 '렌더 시점'에 계산하고, 무늬(흐름 · 입자 · 빛의 핵 모양 · 위상)는 diaryId 로만 정한다.
 * → 스탬프가 바뀌는 일이 생겨도 색 가족만 따라 바뀌고 그 기억 고유의 무늬는 유지된다 (저장되는 구슬 데이터 없음).
 */
import { EMOTIONS, type EmotionStyle, type EmotionWeight } from '../emotional-memories/emotions';
import { hashString, rng } from './seed';

export type OrbMood = 'sunny' | 'flutter' | 'starry' | 'rainy' | 'snowy' | 'cloudy' | 'tired' | 'none' | 'sealed';

export const ORB_MOODS: OrbMood[] = ['flutter', 'sunny', 'tired', 'cloudy', 'starry', 'rainy', 'snowy', 'none'];

export interface MoodPalette {
  /** 화면 표시용 (스탬프 이름 그대로) */
  label: string;
  symbol: string;
  /** 아트 디렉션 메모 */
  note: string;
  /** 색이 풍부한 중심부 */
  core: string;
  /** 반투명 중간층 */
  mid: string;
  /** 보조 색 후보 (기록마다 하나 선택) */
  accents: string[];
}

export const MOOD_PALETTES: Record<OrbMood, MoodPalette> = {
  flutter: { label: '두근두근 설렘', symbol: '🌸', note: '딸기빛 핑크 · 피치 · 샴페인 골드', core: '#EE5F8A', mid: '#FFB7C8', accents: ['#FFC3A6', '#F3D49C', '#FF9FB8'] },
  sunny: { label: '맑고 화창한 날', symbol: '☀️', note: '꿀빛 · 버터 옐로우 · 따뜻한 골드', core: '#F0A436', mid: '#FFE18E', accents: ['#FFCB8F', '#FFE9AE', '#F7B58C'] },
  tired: { label: '수고한 지친 하루', symbol: '☕', note: '카라멜 라떼 · 로즈 골드 · 크림 (토닥이는 온기)', core: '#CF8463', mid: '#F3D3B5', accents: ['#E9A39C', '#F6C99A', '#E6B6A6'] },
  cloudy: { label: '나른한 뭉게구름', symbol: '⛅', note: '솜사탕 라일락 · 파우더 블루 · 진주', core: '#C695D8', mid: '#F5D7E8', accents: ['#B6CBEE', '#F2C8DA', '#D9C6F2'] },
  starry: { label: '고요한 밤하늘', symbol: '🌙', note: '라벤더 · 연보라 · 푸른 별빛', core: '#8670D6', mid: '#CBBAF4', accents: ['#8DB3F2', '#B7A6F0', '#E3C9F2'] },
  rainy: { label: '촉촉한 빗소리', symbol: '🌧️', note: '스카이블루 · 페일 블루 · 은빛', core: '#5B9BD8', mid: '#B9DBF3', accents: ['#CCD6E4', '#A9C9F0', '#BFE3EC'] },
  snowy: { label: '포근한 하얀 눈', symbol: '❄️', note: '민트 · 아이보리 · 진주빛', core: '#72C9B2', mid: '#F2EEE0', accents: ['#BEE4EF', '#DDF1E4', '#F4E7D2'] },
  none: { label: '감정 미지정', symbol: '✧', note: '투명한 오팔 · 은은한 무지갯빛', core: '#E4B2D6', mid: '#F5F0F6', accents: ['#B6E2E4', '#F4DDB4', '#CBC2F0'] },
  sealed: { label: '봉인된 편지', symbol: '🔒', note: '열기 전 · 서리 낀 진주', core: '#D9CFC4', mid: '#F4EFE8', accents: ['#E9DCCB'] },
};

const STAMP_TO_MOOD: Record<string, OrbMood> = {
  sunny: 'sunny',
  flutter: 'flutter',
  starry: 'starry',
  rainy: 'rainy',
  snowy: 'snowy',
  cloudy: 'cloudy',
  tired: 'tired',
};

/** WeatherStamp(id 또는 symbol) → mood. 알 수 없거나 없으면 'none' */
export function moodFromStamp(stamp?: { id?: string; symbol?: string } | null): OrbMood {
  if (!stamp) return 'none';
  if (stamp.id && STAMP_TO_MOOD[stamp.id]) return STAMP_TO_MOOD[stamp.id];
  if (stamp.symbol) {
    const found = (Object.keys(MOOD_PALETTES) as OrbMood[]).find((m) => MOOD_PALETTES[m].symbol === stamp.symbol && m !== 'none' && m !== 'sealed');
    if (found) return found;
  }
  return 'none';
}

// ── 색 변환 (three 없이 계산 → 로직 테스트 가능) ──

export type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function rgbToHsl([r, g, b]: RGB): RGB {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb([h, s, l]: RGB): RGB {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** sRGB hex 에 색상 · 채도 · 명도 미세 변주를 준 뒤 선형 RGB 로 */
function varied(hex: string, dh: number, ds: number, dl: number): RGB {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  const rgb = hslToRgb([(h + dh + 1) % 1, clamp01(s * (1 + ds)), clamp01(l + dl)]);
  return [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
}

export function hexToLinear(hex: string): RGB {
  const [r, g, b] = hexToRgb(hex);
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
}

/**
 * 셰이더에 넘기는 기억구슬 한 개의 고유한 모습
 * - seed: 내부 흐름 · 별가루 배치 오프셋 · 애니메이션 위상
 * - shape: 0 = 부드러운 성운, 0.5 = 빛의 리본, 1 = 작은 별빛 덩어리 (사이 값은 혼합)
 */
const emotionIds = Object.keys(EMOTIONS);
const emotionStyleCode = { nebula: 1, ribbon: 2, living: 3, before: 4 };

export function emotionChannels(emotions: readonly EmotionWeight[] | undefined, style: EmotionStyle = 'living'): [number, number, number, number] {
  const channels: [number, number, number, number] = [0, 0, 0, 0];
  if (!emotions?.length) return channels;
  // Integer portion carries the palette index, fractional portion carries its weight.
  emotions.forEach(({ id, weight }, index) => {
    channels[index] = emotionIds.indexOf(id) + weight * 0.9;
  });
  channels[0] += emotionStyleCode[style] * 32;
  return channels;
}

// Body glass and the brightest accent are authored separately from the core swatch.
const emotionGlass: Record<keyof typeof EMOTIONS, readonly [string, string]> = {
  happiness: ['#E1A82B', '#FFE48B'], love: ['#CF4985', '#FFC0D5'],
  flutter: ['#E98568', '#FFD1A9'], longing: ['#9673C9', '#DAC2F6'],
  sadness: ['#4C7ECA', '#9ED7F2'], serenity: ['#4FAE99', '#C0F1DD'],
  gratitude: ['#C79968', '#FFE0B6'], anxiety: ['#725BAC', '#C0A7E6'],
  anger: ['#B84958', '#FFAB9B'], tired: ['#937465', '#D9B7A2'],
  loneliness: ['#596F9B', '#B1C6E0'], anticipation: ['#D9B772', '#FFF1BE'],
  relief: ['#7AAB81', '#DAF1C9'], pride: ['#CA873E', '#FFD584'],
  joy: ['#DC7939', '#FFBD7D'], moved: ['#C384C7', '#F7D1EB'],
};

export function emotionPalette(id: keyof typeof EMOTIONS) {
  const [body, accent] = emotionGlass[id];
  return { core: hexToLinear(EMOTIONS[id][1]), body: hexToLinear(body), accent: hexToLinear(accent) };
}

export interface OrbLook {
  emotions?: [number, number, number, number];
  mood: OrbMood;
  seed: [number, number, number, number];
  colA: RGB; // core
  colB: RGB; // mid
  colC: RGB; // accent
  /** x: shape(0..1), y: 별가루 밀도 배율, z: 무지갯빛 각도, w: 내부 색 밀도 배율 */
  params: [number, number, number, number];
  accentIndex: number;
}

export function orbLook(recordId: string, mood: OrbMood): OrbLook {
  const r = rng(hashString(`orb:${recordId}`));
  const pal = MOOD_PALETTES[mood];
  const seed: [number, number, number, number] = [r(), r(), r(), r()];
  // 색상 ±7°, 채도 ±10%, 명도 ±4% — 같은 감정 안에서 '형제' 같은 차이
  const dh = (r() - 0.5) * (14 / 360);
  const ds = (r() - 0.5) * 0.2;
  const dl = (r() - 0.5) * 0.08;
  const accentIndex = Math.floor(r() * pal.accents.length) % pal.accents.length;
  const colA = varied(pal.core, dh, ds, dl * 0.6);
  const colB = varied(pal.mid, dh * 0.6, ds * 0.5, dl * 0.4);
  const colC = varied(pal.accents[accentIndex], dh * 0.5, 0, 0);
  const shape = r();
  const starMul = 0.7 + r() * 0.6;
  const iridAngle = r();
  const densityMul = 0.85 + r() * 0.3;
  return { mood, seed, colA, colB, colC, params: [shape, starMul, iridAngle, densityMul], accentIndex };
}
