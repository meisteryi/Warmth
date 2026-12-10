/**
 * 우리의 우주 — 30단계 제작 정의
 *
 * - kind: blueprint/workbench/check/launch 는 실제 우주선 부품이 아닌 '제작 단계'로 따로 관리한다.
 * - partKey: Blender GLB 의 부품 루트 노드(`P{stage}_{partKey}`)와 1:1 로 대응한다.
 * - anim: 단계별 고유 조립·작동 테스트 연출 (src/preview/our-universe/engine/assembly.ts)
 */

export type StageKind = 'blueprint' | 'workbench' | 'part' | 'check' | 'launch';

export type PartKey =
  | 'frame_lower' | 'frame_core' | 'frame_upper' | 'fuel_tank' | 'fuel_lines'
  | 'engine_main' | 'engine_left' | 'engine_right'
  | 'skin_lower' | 'skin_left' | 'skin_right' | 'skin_rear'
  | 'cockpit_floor' | 'seat_1' | 'seat_2' | 'dashboard' | 'canopy' | 'nose'
  | 'wing_left' | 'wing_right' | 'rcs' | 'landing_gear' | 'antenna' | 'lights' | 'solar' | 'emblem';

export type ChunkKey = 'structure' | 'hull' | 'cockpit' | 'systems';

export interface StageDef {
  n: number;
  kind: StageKind;
  partKey: PartKey | null;
  title: string;
  /** 부품 역할 (부품 검사·추억 카드) */
  role: string;
  /** 조립 연출 한 줄 요약 */
  show: string;
  anim: string;
  chunk: ChunkKey | null;
  /** 언박싱 상자 크기 등급 */
  crate: 's' | 'm' | 'l';
}

export const STAGES: StageDef[] = [
  { n: 1, kind: 'blueprint', partKey: null, title: '설계도', role: '우리 우주선의 모든 부품과 결합 순서를 담은 설계도예요.', show: '홀로그램 설계도 생성', anim: 'blueprint', chunk: null, crate: 's' },
  { n: 2, kind: 'workbench', partKey: null, title: '제작 작업대', role: '우주선을 받쳐 줄 원형 플랫폼과 조립 지그예요.', show: '원형 플랫폼 상승 및 조명 점등', anim: 'workbench', chunk: null, crate: 's' },
  { n: 3, kind: 'part', partKey: 'frame_lower', title: '하부 프레임', role: '엔진의 추력을 받아 동체 전체로 전달하는 추력 링이에요.', show: '로봇팔로 골격 고정', anim: 'arm_place_clamp', chunk: 'structure', crate: 'l' },
  { n: 4, kind: 'part', partKey: 'frame_core', title: '중앙 골격', role: '동체를 지탱하는 롱거론과 링 프레임이에요.', show: '금속 기둥 결합 및 볼트 체결', anim: 'pillars_bolt', chunk: 'structure', crate: 'l' },
  { n: 5, kind: 'part', partKey: 'frame_upper', title: '상부 골격', role: '조종석을 받쳐 주는 데크 링과 기둥이에요.', show: '레이저 정렬 및 용접', anim: 'laser_weld', chunk: 'structure', crate: 'm' },
  { n: 6, kind: 'part', partKey: 'fuel_tank', title: '연료 탱크', role: '긴 여행에 필요한 추진제를 담는 압력 탱크예요.', show: '탱크 삽입 및 압력 테스트', anim: 'tank_pressure', chunk: 'structure', crate: 'l' },
  { n: 7, kind: 'part', partKey: 'fuel_lines', title: '연료 공급관', role: '탱크의 연료를 엔진까지 보내는 배관이에요.', show: '배관 연결 및 내부 빛 흐름', anim: 'pipe_flow', chunk: 'structure', crate: 'm' },
  { n: 8, kind: 'part', partKey: 'engine_main', title: '중앙 엔진', role: '우주선을 밀어 올리는 주 엔진이에요.', show: '터빈 회전 및 첫 점화', anim: 'engine_ignite', chunk: 'structure', crate: 'l' },
  { n: 9, kind: 'part', partKey: 'engine_left', title: '왼쪽 보조 엔진', role: '방향을 잡고 추력을 보태는 왼쪽 엔진이에요.', show: '로봇팔 장착 및 회전 테스트', anim: 'aux_spin', chunk: 'structure', crate: 'm' },
  { n: 10, kind: 'part', partKey: 'engine_right', title: '오른쪽 보조 엔진', role: '왼쪽 엔진과 짝을 이루는 오른쪽 엔진이에요.', show: '엔진 3개 동시 작동', anim: 'triple_fire', chunk: 'structure', crate: 'm' },
  { n: 11, kind: 'part', partKey: 'skin_lower', title: '하부 외장', role: '엔진 주변을 감싸는 내열 스커트예요.', show: '금속 패널 밀착 및 잠금', anim: 'panel_lock', chunk: 'hull', crate: 'l' },
  { n: 12, kind: 'part', partKey: 'skin_left', title: '왼쪽 동체', role: '동체 왼쪽을 덮는 곡면 외장판이에요.', show: '곡면 외장판 용접', anim: 'curved_weld', chunk: 'hull', crate: 'l' },
  { n: 13, kind: 'part', partKey: 'skin_right', title: '오른쪽 동체', role: '동체 오른쪽을 덮는 곡면 외장판이에요.', show: '외장판 결합 및 광택', anim: 'panel_polish', chunk: 'hull', crate: 'l' },
  { n: 14, kind: 'part', partKey: 'skin_rear', title: '후면 외장', role: '내부 배관을 보호하는 후면 보호판이에요.', show: '내부 배관 보호판 장착', anim: 'shield_cover', chunk: 'hull', crate: 'l' },
  { n: 15, kind: 'part', partKey: 'cockpit_floor', title: '조종석 바닥', role: '두 사람이 함께 설 조종석의 바닥판이에요.', show: '내부 전력 공급 시작', anim: 'power_on', chunk: 'cockpit', crate: 'm' },
  { n: 16, kind: 'part', partKey: 'seat_1', title: '첫 번째 좌석', role: '한 사람을 위한 조종석 좌석이에요.', show: '좌석 설치 및 안전벨트 작동', anim: 'seat_belt', chunk: 'cockpit', crate: 'm' },
  { n: 17, kind: 'part', partKey: 'seat_2', title: '두 번째 좌석', role: '나란히 놓일 또 한 사람의 좌석이에요.', show: '두 좌석에 각자 이니셜 표시', anim: 'seat_initials', chunk: 'cockpit', crate: 'm' },
  { n: 18, kind: 'part', partKey: 'dashboard', title: '조종 계기판', role: '우주선의 상태를 보여 주는 계기판이에요.', show: '화면 부팅 및 시스템 진단', anim: 'dash_boot', chunk: 'cockpit', crate: 'm' },
  { n: 19, kind: 'part', partKey: 'canopy', title: '조종석 유리창', role: '두 사람이 함께 우주를 바라볼 유리창이에요.', show: '유리 장착 및 밀폐 테스트', anim: 'glass_seal', chunk: 'cockpit', crate: 'l' },
  { n: 20, kind: 'part', partKey: 'nose', title: '우주선 머리', role: '조종석을 덮는 머리 외장이에요.', show: '상단 외장 결합', anim: 'head_join', chunk: 'cockpit', crate: 'l' },
  { n: 21, kind: 'part', partKey: 'wing_left', title: '왼쪽 날개', role: '대기권에서 자세를 잡는 왼쪽 날개예요.', show: '날개 전개 테스트', anim: 'wing_deploy', chunk: 'systems', crate: 'l' },
  { n: 22, kind: 'part', partKey: 'wing_right', title: '오른쪽 날개', role: '왼쪽 날개와 함께 움직이는 오른쪽 날개예요.', show: '양쪽 날개 동기화', anim: 'wing_sync', chunk: 'systems', crate: 'l' },
  { n: 23, kind: 'part', partKey: 'rcs', title: '방향 조절 추진기', role: '우주에서 자세를 미세하게 바꾸는 작은 추진기예요.', show: '짧은 추진 불꽃 테스트', anim: 'rcs_puffs', chunk: 'systems', crate: 's' },
  { n: 24, kind: 'part', partKey: 'landing_gear', title: '착륙 장치', role: '새로운 땅에 사뿐히 내려앉을 다리예요.', show: '접힘 및 펼침 테스트', anim: 'gear_cycle', chunk: 'systems', crate: 'l' },
  { n: 25, kind: 'part', partKey: 'antenna', title: '통신 안테나', role: '먼 곳에서도 서로의 신호를 주고받는 안테나예요.', show: '신호 송수신', anim: 'antenna_signal', chunk: 'systems', crate: 's' },
  { n: 26, kind: 'part', partKey: 'lights', title: '외부 조명', role: '어두운 우주에서 우리 우주선을 밝히는 조명이에요.', show: '우주선 전체 조명 점등', anim: 'lights_on', chunk: 'systems', crate: 's' },
  { n: 27, kind: 'part', partKey: 'solar', title: '태양광 발전 장치', role: '별빛을 전기로 바꾸는 접이식 패널이에요.', show: '패널 전개 및 충전', anim: 'solar_deploy', chunk: 'systems', crate: 'm' },
  { n: 28, kind: 'part', partKey: 'emblem', title: '이름과 엠블럼', role: '우주선 이름과 우리 이니셜이 새겨질 명판이에요.', show: '금속 표면에 이름 각인', anim: 'engrave_name', chunk: 'systems', crate: 's' },
  { n: 29, kind: 'check', partKey: null, title: '최종 시스템 점검', role: '모든 장치가 함께 움직이는지 확인하는 통합 점검이에요.', show: '모든 주요 장치 통합 테스트', anim: 'system_check', chunk: null, crate: 's' },
  { n: 30, kind: 'launch', partKey: null, title: '발사 승인', role: '두 사람의 첫 여행을 허가하는 발사 승인서예요.', show: '격납고 개방 및 발사대 이동', anim: 'launch_approval', chunk: null, crate: 's' },
];

export const TOTAL_STAGES = STAGES.length;

export function stageDef(n: number): StageDef {
  const s = STAGES[n - 1];
  if (!s) throw new Error(`unknown stage ${n}`);
  return s;
}

export function stageForPart(key: PartKey): StageDef {
  const s = STAGES.find((x) => x.partKey === key);
  if (!s) throw new Error(`unknown part ${key}`);
  return s;
}

/** 단계 n 까지 조립되었을 때 필요한 GLB 청크 (지연 로딩) — 다음 단계 청크를 미리 준비한다 */
export function chunksNeeded(assembledUpTo: number, lookahead = 1): ChunkKey[] {
  const out = new Set<ChunkKey>();
  for (const s of STAGES) {
    if (s.chunk && s.n <= assembledUpTo + lookahead) out.add(s.chunk);
  }
  return [...out];
}

/** B(온기 레트로)가 기본·추천 디자인. A·C 도 프로젝트 시작 시 선택 가능하며 모두 실제 조립을 지원한다. */
export const DESIGNS = [
  { id: 'B', title: '온기 레트로', tagline: '아이보리 에나멜 · 샴페인 골드', desc: '물방울 동체와 유리 돔 조종석, 늘어진 후퇴 핀과 어뢰형 엔진의 레트로 퓨처.' },
  { id: 'A', title: '온기 스테인리스', tagline: '새틴 스테인리스 · 블랙 타일 · 로즈골드', desc: '원통 동체를 감싸는 넓은 파노라마 바이저와 로즈골드 띠, 블랙 내열 스커트의 우아한 로켓.' },
  { id: 'C', title: '온기 익스플로러', tagline: '웜 티타늄 · 네이비 · 골드 포일', desc: '8각 면 동체에 골드 포일 띠를 두른 투톤 탐사선. 에어로스파이크 링 엔진과 이온 포드, 대형 접시 안테나.' },
] as const;

export const DEFAULT_DESIGN = 'B' as const;

export type DesignId = (typeof DESIGNS)[number]['id'];
