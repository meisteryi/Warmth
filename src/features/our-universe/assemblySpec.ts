/**
 * 30단계 조립 명세 — 조립 방법(인터랙션 단계) · 고유 연출 · 사운드 · 햅틱 · 작동 테스트 · 이전 부품과의 연결
 *
 * 이 표가 단일 진실 원천이다:
 *  - 런타임(src/preview/our-universe/engine/assembly.ts)이 steps 를 순서대로 실행한다.
 *  - 문서(docs/our-universe/ASSEMBLY_SPEC.md)는 scripts/gen-our-universe-spec.mjs 가 이 표에서 생성한다.
 *  - 테스트(scripts/test-our-universe-logic.mjs)가 '30단계 모두 서로 다른 조합'인지 검증한다.
 *
 * 조작 원칙
 *  - 모든 제스처는 한 손 엄지로 가능. 실패 판정 없음: 놓치면 부드럽게 되돌아오고 다시 시도.
 *  - 목표 근처(자석 구간)에 들어오면 스스로 빨려 들어가 정확히 결합 → 결합 직전 저항(디텐트) → 묵직한 결합.
 *  - 자동 조립(손 떼고 감상)과 연출 건너뛰기를 언제든 지원.
 */

export type GestureKind =
  | 'drag'      // 부품을 결합 방향으로 끌어 장착 (자석 흡착)
  | 'twist'     // 원형 제스처로 회전 체결 (바요넷·나사 링) — 래칫 디텐트
  | 'torque'    // 볼트를 길게 눌러 토크 체결 — 토크 게이지 녹색 구간에서 '딸깍'
  | 'weld'      // 이음선을 손가락으로 따라가며 용접 — 불꽃이 손끝을 따른다
  | 'trace'     // 각인 경로 따라 그리기 (이니셜·이름)
  | 'pipe'      // 배관 끝을 소켓으로 끌어다 연결
  | 'valve'     // 밸브 휠 돌리기 (다이얼)
  | 'lever'     // 레버를 당겨 내리기 (스프링 저항)
  | 'switches'  // 토글 스위치를 순서대로 올리기
  | 'hold'      // 길게 눌러 충전·가압 — 녹색 구간에서 놓기 (넘쳐도 안전밸브가 맞춰 준다)
  | 'flick'     // 튕겨서 회전 (터빈 스핀업)
  | 'tap'       // 지점을 순서대로 탭 (잠금쇠·추진기)
  | 'scrub'     // 문질러 광택 내기
  | 'slider'    // 슬라이더로 장치 구동 (날개 동기화)
  | 'tune'      // 다이얼을 돌려 신호 세기 최고점 찾기
  | 'key';      // 열쇠 돌리기 (발사 승인)

export interface GestureStep {
  kind: GestureKind;
  /** 화면 안내 문구 */
  label: string;
  /** 세부 파라미터 (런타임 해석) */
  n?: number;            // 볼트·스위치·탭 개수
  angle?: number;        // twist/valve/key 목표 각도(도)
  detent?: number;       // 디텐트 간격(도)
  names?: string[];      // 스위치 이름 등
  target?: string;       // 3D 대상 (pivot 이름 / 'part')
  zone?: [number, number]; // hold 녹색 구간 (0..1)
}

export interface AssemblySpec {
  stage: number;
  /** 조립 방법 요약 */
  method: string;
  steps: GestureStep[];
  /** 부품 고유 연출 */
  anim: string;
  /** 카메라 연출 */
  camera: string;
  sounds: string[];
  haptics: string[];
  /** 조립 직후 작동 테스트 */
  test: string;
  /** 조립 후 감상 모드에서 직접 조작 가능한 기능 (없으면 null) */
  control: string | null;
  /** 이전 부품과 연결되며 확장되는 기능 */
  synergy: string | null;
}

const D = (kind: GestureKind, label: string, extra: Partial<GestureStep> = {}): GestureStep => ({ kind, label, ...extra });

export const ASSEMBLY: AssemblySpec[] = [
  {
    stage: 1,
    method: '발광기를 길게 눌러 설계도 홀로그램을 투사 → 위로 쓸어 올려 설계도를 펼친다',
    steps: [D('hold', '발광기를 길게 눌러 설계도를 투사하세요', { zone: [0.7, 1] }), D('drag', '위로 밀어 올려 설계도를 펼치세요', { target: 'blueprint' })],
    anim: '바닥 발광기 3개에서 빛기둥 → 아래에서 위로 스캔 라인이 지나가며 선택된 디자인의 홀로그램 우주선이 그려지고, 펼치면 30개 부품이 분해도로 흩어졌다 제자리로 모인다',
    camera: '낮은 앵글에서 홀로그램을 올려다보다 정면 전체 샷으로 상승',
    sounds: ['power_up', 'hum_on', 'beep_soft ×3', 'whoosh', 'complete'],
    haptics: ['tick(충전 중)', 'snap(투사 완료)', 'success'],
    test: '설계도 360° 회전 + 부품 위치 하이라이트 순환',
    control: null,
    synergy: null,
  },
  {
    stage: 2,
    method: '격납고 차단기 3개를 순서대로 올림 → 메인 레버를 당겨 작업대 상승',
    steps: [D('switches', '격납고 전원 차단기를 순서대로 올리세요', { n: 3, names: ['조명', '유압', '로봇팔'] }), D('lever', '레버를 끝까지 당겨 작업대를 올리세요')],
    anim: '차단기마다 천장 조명이 구역별로 켜짐 → 유압 펌프 소리와 함께 원형 작업대가 바닥 피트에서 상승, 지그 기둥이 디자인 높이로 솟음 → 양쪽 로봇팔이 깨어나 보정 동작(손목 회전·그리퍼 개폐)',
    camera: '어두운 격납고 와이드 → 상승하는 작업대 측면 로우앵글 → 로봇팔 클로즈업',
    sounds: ['relay', 'hum_on', 'hydraulic', 'servo_long', 'clamp', 'complete'],
    haptics: ['detent(스위치)', 'resist(레버)', 'heavy_lock(상승 완료)'],
    test: '로봇팔 2기 보정 동작 + 지그 높이 확인',
    control: null,
    synergy: null,
  },
  {
    stage: 3,
    method: '하부 프레임을 지그 위로 끌어내려 안착 → 클램프 4개를 탭해 고정',
    steps: [D('drag', '프레임을 아래로 끌어 지그 위에 올리세요', { target: 'part' }), D('tap', '클램프 4개를 눌러 고정하세요', { n: 4 })],
    anim: '로봇팔이 프레임을 집어 들고 따라옴 → 자석 구간에서 지그 기둥 위로 미끄러지며 안착 → 클램프가 하나씩 물리며 프레임이 미세하게 가라앉음',
    camera: '지그 높이 3/4 앵글, 클램프마다 짧은 초점 이동',
    sounds: ['servo', 'tension(접근)', 'thunk', 'clamp ×4'],
    haptics: ['resist(결합 직전)', 'heavy_lock', 'lock ×4'],
    test: '하중 테스트: 지그 압력계 바늘이 오르고 프레임이 1mm 가라앉았다 안정',
    control: null,
    synergy: null,
  },
  {
    stage: 4,
    method: '중앙 골격을 위에서 끼워 내림 → 결합 볼트 4개를 길게 눌러 토크 체결',
    steps: [D('drag', '골격을 아래로 밀어 하부 프레임에 끼우세요', { target: 'part' }), D('torque', '볼트를 길게 눌러 조이세요', { n: 4 })],
    anim: '기둥 끝이 하부 링의 소켓에 정렬 가이드 빛을 따라 들어감 → 볼트마다 로봇팔 렌치가 회전, 토크 게이지 상승 후 \'딸깍\' 안착',
    camera: '볼트마다 매크로 클로즈업 + 피사계 심도',
    sounds: ['slide', 'thunk', 'ratchet(연속)', 'bolt_seat ×4'],
    haptics: ['tick(래칫)', 'lock(볼트마다)', 'heavy_lock'],
    test: '비틀림 테스트: 골격 전체에 파란 응력 라인이 흐르고 정상 표시',
    control: null,
    synergy: '하부 프레임과 연결되어 추력 경로(빛 라인)가 위로 확장',
  },
  {
    stage: 5,
    method: '상부 골격을 내려 정렬 → 원형 이음선을 손가락으로 따라 레이저 용접',
    steps: [D('drag', '상부 골격을 내려 정렬하세요', { target: 'part' }), D('weld', '빛나는 이음선을 따라 문질러 용접하세요')],
    anim: '정렬 레이저 3줄이 교차하며 위치 보정 → 손끝을 따라 로봇팔 레이저가 이동, 불꽃이 튀고 용접 비드가 주황→회색으로 식음 + 증기',
    camera: '용접 지점 추적 클로즈업, 불꽃 순간 슬로모션',
    sounds: ['servo', 'zap', 'weld(연속)', 'steam', 'complete'],
    haptics: ['weld(지속 미세 진동)', 'heavy_lock(이음선 완성)'],
    test: '냉각 확인: 열화상처럼 주황 → 회색으로 식는 띠',
    control: null,
    synergy: '골격 3단이 하나로 이어져 상단 데크 조명이 켜짐',
  },
  {
    stage: 6,
    method: '탱크를 골격 안으로 내려 넣기 → 고정 링 90° 회전 체결 → 길게 눌러 가압',
    steps: [D('drag', '탱크를 골격 안으로 내려 넣으세요', { target: 'part' }), D('twist', '고정 링을 돌려 잠그세요', { angle: 90, detent: 15 }), D('hold', '길게 눌러 압력을 녹색 구간까지 올리세요', { zone: [0.62, 0.86] })],
    anim: '탱크가 골격 가이드 레일을 따라 천천히 하강 → 링이 돌며 래칫 → 가압 중 탱크 표면에 압력 게이지 홀로그램, 녹색 구간 도달 시 밸브가 닫히며 쉬익 소리 멈춤',
    camera: '골격 내부를 내려다보는 탑 앵글 → 압력계 클로즈업',
    sounds: ['slide', 'thunk', 'ratchet', 'hiss', 'pressure_ok'],
    haptics: ['detent(15°마다)', 'resist(가압)', 'heavy_lock'],
    test: '누설 검사: 압력 바늘이 3초간 흔들림 없이 유지',
    control: null,
    synergy: '연료량 표시가 이후 계기판에 나타남',
  },
  {
    stage: 7,
    method: '배관 끝 2개를 탱크·엔진 소켓으로 끌어 연결 → 밸브 휠을 돌려 개방',
    steps: [D('drag', '배관 묶음을 뒤에서 밀어 넣으세요', { target: 'part' }), D('pipe', '배관 끝을 빛나는 소켓으로 끌어 연결하세요', { n: 2 }), D('valve', '밸브 휠을 돌려 여세요', { angle: 270, detent: 30 })],
    anim: '배관 커넥터가 소켓에 \'철컥\' 물림 → 밸브가 열리면 배관 내부 빛이 탱크에서 아래로 흘러감',
    camera: '배관 따라 아래로 팬',
    sounds: ['slide', 'latch ×2', 'valve', 'flow(연속)'],
    haptics: ['snap(커넥터)', 'detent(밸브)', 'lock'],
    test: '유량 확인: 빛의 흐름 속도가 밸브 개방량에 비례',
    control: null,
    synergy: '탱크(6)의 연료가 실제로 흘러 다음 엔진 점화에 쓰임',
  },
  {
    stage: 8,
    method: '엔진을 아래에서 밀어 올려 장착 → 짐벌 링 회전 체결 → 연료펌프·점화기 스위치 → 점화 버튼 길게 누르기',
    steps: [
      D('drag', '엔진을 위로 밀어 올려 장착하세요', { target: 'part' }),
      D('twist', '짐벌 링을 돌려 고정하세요', { angle: 60, detent: 10 }),
      D('switches', '연료 펌프와 점화기를 켜세요', { n: 2, names: ['연료 펌프', '점화기'] }),
      D('hold', '점화 버튼을 길게 눌러 엔진을 깨우세요', { zone: [0.55, 1] }),
    ],
    anim: '터빈이 스풀업(회전 가속, 휘슬 상승) → 점화 섬광 → 불꽃이 짧게 분출되며 충격 다이아몬드, 우주선·카메라 미세 진동, 손을 떼면 서서히 꺼짐',
    camera: '엔진 벨 아래 로우앵글 → 점화 순간 슬로모션 0.4x → 측면 와이드',
    sounds: ['servo', 'thunk', 'ratchet', 'switch ×2', 'turbine(연속)', 'ignite', 'engine(연속)'],
    haptics: ['heavy_lock', 'detent', 'engine(추력 비례 맥동)'],
    test: '점화 시험: 추력 게이지·터빈 RPM 표시',
    control: '엔진 테스트: 스로틀 슬라이더로 추력 조절',
    synergy: '연료 공급관(7)의 빛 흐름이 엔진까지 이어지고 점화 시 빨라짐',
  },
  {
    stage: 9,
    method: '보조 엔진을 측면에서 밀어 장착 → 연료 커넥터 연결 → 흡입 터빈을 튕겨 회전',
    steps: [D('drag', '보조 엔진을 측면에서 밀어 붙이세요', { target: 'part' }), D('pipe', '연료 커넥터를 연결하세요', { n: 1 }), D('flick', '터빈을 손가락으로 튕겨 돌리세요')],
    anim: '로봇팔이 엔진을 받쳐 들고 측면 접근 → 커넥터 연결 → 튕긴 속도만큼 터빈이 돌다 감속, 충분히 빠르면 자립 회전',
    camera: '흡입구 정면 클로즈업 (터빈 블레이드 디테일)',
    sounds: ['servo', 'thunk', 'latch', 'gear_spin', 'turbine'],
    haptics: ['heavy_lock', 'snap', 'tick(회전 속도에 비례)'],
    test: '회전 테스트: 목표 RPM 도달 시 녹색 링',
    control: '터빈 회전 테스트',
    synergy: null,
  },
  {
    stage: 10,
    method: '오른쪽 엔진 장착 → 볼트 2개 체결 → 스로틀 레버를 밀어 3기 동시 점화',
    steps: [D('drag', '오른쪽 엔진을 밀어 붙이세요', { target: 'part' }), D('torque', '고정 볼트를 조이세요', { n: 2 }), D('lever', '스로틀 레버를 끝까지 당기세요')],
    anim: '좌·중·우 엔진이 0.15초 간격으로 순차 점화 후 동시 연소, 바닥 먼지가 방사형으로 밀려남',
    camera: '후방 로우앵글 와이드 → 진동하는 카메라',
    sounds: ['thunk', 'ratchet', 'bolt_seat ×2', 'lever', 'ignite ×3', 'engine'],
    haptics: ['heavy_lock', 'lock', 'engine(강)'],
    test: '3기 동기 점화 — 추력 균형 표시',
    control: '엔진 3기 스로틀 테스트',
    synergy: '중앙(8)·왼쪽(9) 엔진과 연결되어 3기 동시 점화로 확장',
  },
  {
    stage: 11,
    method: '하부 스커트를 아래에서 들어 올려 끼움 → 잠금쇠 4개를 순서대로 탭',
    steps: [D('drag', '스커트를 위로 밀어 엔진을 감싸세요', { target: 'part' }), D('tap', '잠금쇠를 눌러 잠그세요', { n: 4 })],
    anim: '패널 테두리가 프레임과 맞닿으며 미끄러져 밀착 → 잠금쇠가 차례로 회전해 물림, 패널 사이 틈이 0으로 닫힘',
    camera: '스커트 하단 둘레를 따라 도는 궤도 샷',
    sounds: ['scrape', 'thunk', 'latch ×4'],
    haptics: ['resist', 'heavy_lock', 'lock ×4'],
    test: '밀착 확인: 이음선 틈 측정 라인이 녹색',
    control: null,
    synergy: '엔진 점화 시 스커트 안쪽이 불빛을 반사',
  },
  {
    stage: 12,
    method: '곡면 외장판을 옆에서 밀어 붙임 → 세로 이음선을 따라 용접',
    steps: [D('drag', '외장판을 옆에서 밀어 붙이세요', { target: 'part' }), D('weld', '세로 이음선을 따라 용접하세요')],
    anim: '로봇팔 2기가 판을 양쪽에서 받쳐 곡면에 맞춰 밀착 → 용접 불꽃이 세로로 이어지고 비드가 식음',
    camera: '판 측면 접선 방향 앵글 (곡면 하이라이트 강조)',
    sounds: ['servo', 'scrape', 'thunk', 'weld', 'steam'],
    haptics: ['resist', 'heavy_lock', 'weld'],
    test: '표면 마감: 반사광이 이음선을 넘어 끊김 없이 흐름',
    control: null,
    synergy: null,
  },
  {
    stage: 13,
    method: '오른쪽 외장판 밀어 붙임 → 리벳 3개 탭 → 표면을 문질러 광택',
    steps: [D('drag', '외장판을 옆에서 밀어 붙이세요', { target: 'part' }), D('tap', '리벳 자리를 눌러 박으세요', { n: 3 }), D('scrub', '표면을 문질러 광택을 내세요')],
    anim: '리벳마다 짧은 공압음과 함께 박힘 → 문지를수록 브러시드 결이 살아나고 하이라이트 스윕 조명이 지나감',
    camera: '하이라이트가 잘 보이는 사선 클로즈업',
    sounds: ['scrape', 'thunk', 'pneumatic ×3', 'polish(연속)'],
    haptics: ['heavy_lock', 'snap ×3', 'tick(문지르기)'],
    test: '광택 측정: 반사 게이지 100%',
    control: null,
    synergy: '좌·우 외장판이 이어져 동체 원통이 완성 — 이음선 반사광이 한 바퀴 이어짐',
  },
  {
    stage: 14,
    method: '후면 보호판을 뒤에서 밀어 장착 → 점검 해치 회전 잠금 → 열차폐 가열 테스트',
    steps: [D('drag', '보호판을 뒤에서 밀어 덮으세요', { target: 'part' }), D('twist', '점검 해치를 돌려 잠그세요', { angle: 120, detent: 20 }), D('hold', '가열 램프를 길게 눌러 내열 테스트를 하세요', { zone: [0.6, 1] })],
    anim: '보호판이 내부 배관을 덮으며 미끄러져 들어감 → 해치 잠금 → 가열 시 타일이 붉게 달아올랐다 식으며 무늬가 드러남',
    camera: '후방 사선 → 타일 클로즈업',
    sounds: ['slide', 'thunk', 'ratchet', 'charge(연속)', 'steam'],
    haptics: ['heavy_lock', 'detent', 'resist(가열)'],
    test: '열차폐 테스트: 열 분포 표시 후 냉각',
    control: null,
    synergy: '배관(7)이 보호판 아래로 가려지며 흐름 빛이 틈새로만 비침',
  },
  {
    stage: 15,
    method: '조종석 바닥판을 위에서 내려 장착 → 전력 차단기 3개 순서대로 켬',
    steps: [D('drag', '바닥판을 내려 데크에 올리세요', { target: 'part' }), D('switches', '전원 버스를 순서대로 켜세요', { n: 3, names: ['주 전원', '버스 A', '버스 B'] })],
    anim: '바닥판 안착 → 스위치마다 바닥 배선 홈에 빛이 한 구간씩 흐르며 조종석 내부에 첫 불이 켜짐',
    camera: '조종석 위에서 내려다보는 탑 앵글',
    sounds: ['slide', 'thunk', 'switch ×3', 'power_up', 'hum_on'],
    haptics: ['heavy_lock', 'detent ×3', 'success'],
    test: '전력 확인: 전압계 바늘 정상',
    control: null,
    synergy: '이후 좌석·계기판이 이 전력으로 작동',
  },
  {
    stage: 16,
    method: '좌석을 내려 레일에 얹음 → 레일 따라 밀어 위치 고정 → 안전벨트 버클을 끌어 채움',
    steps: [D('drag', '좌석을 레일 위로 내리세요', { target: 'part' }), D('slider', '좌석을 앞으로 밀어 위치를 맞추세요', { detent: 5 }), D('pipe', '안전벨트 버클을 끌어 채우세요', { n: 1, target: 'belt' })],
    anim: '좌석 레일 디텐트마다 딸깍 → 버클이 철컥 채워지며 벨트가 팽팽해짐',
    camera: '좌석 옆 눈높이 클로즈업',
    sounds: ['thunk', 'click_fine ×5', 'latch'],
    haptics: ['heavy_lock', 'detent(레일)', 'snap(버클)'],
    test: '벨트 장력 테스트: 버클 잠금 표시',
    control: null,
    synergy: '조종석 전력(15)으로 좌석 조명이 켜짐',
  },
  {
    stage: 17,
    method: '두 번째 좌석 장착 → 헤드레스트에 이니셜을 따라 그려 각인',
    steps: [D('drag', '두 번째 좌석을 나란히 내리세요', { target: 'part' }), D('trace', '빛나는 글자를 따라 그려 이니셜을 새기세요')],
    anim: '각인 툴 끝에서 작은 불빛이 글자를 따라감 → 두 좌석의 이니셜이 동시에 은은하게 빛남',
    camera: '두 좌석 정면 → 이니셜 매크로',
    sounds: ['thunk', 'engrave(연속)', 'complete'],
    haptics: ['heavy_lock', 'tick(각인)', 'success'],
    test: '두 좌석 이니셜 점등',
    control: null,
    synergy: '첫 좌석(16)과 나란히 — 두 이니셜이 함께 켜짐',
  },
  {
    stage: 18,
    method: '계기판을 데크 앞쪽에 내려 장착 → 부팅 스위치 3개 → 진단 화면 확인',
    steps: [D('drag', '계기판을 내려 장착하세요', { target: 'part' }), D('switches', '시스템을 차례로 부팅하세요', { n: 3, names: ['항법', '추진', '생명유지'] })],
    anim: '화면마다 ONGI OS 부팅 로고 → 파형·레이더·체크리스트가 차례로 켜지고 게이지 바늘이 끝까지 갔다 돌아옴(스윕 테스트)',
    camera: '좌석 시점 1인칭 → 화면 클로즈업',
    sounds: ['thunk', 'switch ×3', 'boot', 'beep_ok'],
    haptics: ['heavy_lock', 'detent ×3', 'success'],
    test: '진단: 이미 설치된 장치(엔진·연료·전력)의 상태가 화면에 실제로 표시',
    control: '조종석 카메라에서 계기판 화면 전환',
    synergy: '연료(6)·엔진(8~10)·전력(15) 상태를 계기판이 읽어 표시',
  },
  {
    stage: 19,
    method: '유리창을 앞에서 끼움 → 길게 눌러 진공 밀폐 → 김 서림을 문질러 닦기',
    steps: [D('drag', '유리창을 앞에서 끼우세요', { target: 'part' }), D('hold', '길게 눌러 밀폐하세요', { zone: [0.7, 1] }), D('scrub', '유리를 문질러 닦으세요')],
    anim: '가스켓이 눌리며 유리가 \'쉬익\' 밀착 → 유리 가장자리에 링 반사광이 돎 → 닦을수록 김이 걷히고 조종석이 선명해짐',
    camera: '유리 정면, 반사광 스윕',
    sounds: ['slide', 'glass_seal', 'polish'],
    haptics: ['resist', 'heavy_lock', 'tick'],
    test: '밀폐 테스트: 내부 압력 유지',
    control: null,
    synergy: null,
  },
  {
    stage: 20,
    method: '머리 외장을 위에서 덮음 → 바요넷 링 120° 회전 잠금',
    steps: [D('drag', '머리 외장을 위에서 덮으세요', { target: 'part' }), D('twist', '머리를 돌려 잠그세요', { angle: 120, detent: 20 })],
    anim: '머리가 내려와 유리창 위에 맞물림 → 회전하며 걸쇠가 하나씩 물리고 마지막에 깊은 결합음',
    camera: '머리 위에서 측면으로 내려오는 크레인 샷',
    sounds: ['servo', 'tension', 'ratchet', 'thunk'],
    haptics: ['detent ×6', 'heavy_lock'],
    test: '강성 테스트: 머리를 살짝 눌렀다 놓으면 단단히 되돌아옴',
    control: null,
    synergy: '선체 외형 완성 — 이제부터 감상 모드 외관 샷이 완전한 실루엣',
  },
  {
    stage: 21,
    method: '왼쪽 날개를 힌지에 끼움 → 힌지 핀을 밀어 넣기 → 레버로 전개',
    steps: [D('drag', '날개를 힌지에 끼우세요', { target: 'part' }), D('pipe', '힌지 핀을 밀어 넣으세요', { n: 1, target: 'pin' }), D('lever', '레버를 당겨 날개를 펼치세요')],
    anim: '날개가 접힌 채 장착 → 핀이 들어가며 고정 → 유압으로 천천히 펼쳐지고 끝에서 묵직하게 멈춤',
    camera: '날개 뿌리 클로즈업 → 전개를 따라 넓어지는 줌아웃',
    sounds: ['servo', 'thunk', 'latch', 'hydraulic', 'deploy'],
    haptics: ['heavy_lock', 'snap', 'resist', 'lock'],
    test: '전개 각도 확인',
    control: '날개 접기/펼치기',
    synergy: null,
  },
  {
    stage: 22,
    method: '오른쪽 날개 장착 → 핀 체결 → 슬라이더로 양 날개 동기화 보정',
    steps: [D('drag', '날개를 힌지에 끼우세요', { target: 'part' }), D('pipe', '힌지 핀을 밀어 넣으세요', { n: 1, target: 'pin' }), D('slider', '슬라이더를 움직여 두 날개를 함께 움직여 보세요')],
    anim: '슬라이더를 따라 양쪽 날개가 거울처럼 움직임 → 2번 왕복하면 \'SYNC\' 잠금',
    camera: '정면 대칭 구도',
    sounds: ['thunk', 'latch', 'servo(연속)', 'beep_ok'],
    haptics: ['heavy_lock', 'snap', 'detent(끝점)', 'success'],
    test: '좌우 동기 오차 0° 표시',
    control: '양쪽 날개 동기 조작',
    synergy: '왼쪽 날개(21)와 연결되어 단독 → 동기 제어로 확장',
  },
  {
    stage: 23,
    method: '추진기 묶음을 장착 → 추진기 4방향을 탭해 짧게 분사',
    steps: [D('drag', '추진기를 내려 장착하세요', { target: 'part' }), D('tap', '추진기를 눌러 분사해 보세요', { n: 4 })],
    anim: '탭한 방향으로 하얀 분사 연기 → 우주선이 지그 위에서 그 반대 방향으로 아주 미세하게 기울었다 복원',
    camera: '추진기 근접 → 반응 보이는 와이드',
    sounds: ['thunk', 'puff ×4', 'hiss'],
    haptics: ['heavy_lock', 'snap(분사마다)'],
    test: '자세 제어 반응 확인',
    control: 'RCS 분사 테스트',
    synergy: null,
  },
  {
    stage: 24,
    method: '착륙장치를 아래에서 끼움 → 유압 라인 연결 → 레버로 수납/전개 사이클',
    steps: [D('drag', '착륙장치를 아래에서 끼우세요', { target: 'part' }), D('pipe', '유압 라인을 연결하세요', { n: 1 }), D('lever', '레버를 당겨 수납·전개를 시험하세요')],
    anim: '유압 피스톤이 늘어나며 다리가 접힘 → 다시 펼쳐지며 발판이 바닥에 닿아 우주선이 살짝 들림',
    camera: '다리 옆 로우앵글',
    sounds: ['thunk', 'latch', 'hydraulic', 'hydraulic_release', 'thunk'],
    haptics: ['heavy_lock', 'snap', 'resist', 'heavy_lock'],
    test: '수납/전개 사이클 완료',
    control: '착륙장치 접기/펼치기',
    synergy: null,
  },
  {
    stage: 25,
    method: '안테나를 장착 → 다이얼을 돌려 신호가 가장 강한 방향 찾기',
    steps: [D('drag', '안테나를 끼우세요', { target: 'part' }), D('tune', '다이얼을 돌려 신호가 가장 강한 곳을 찾으세요')],
    anim: '마스트가 펼쳐지고 접시가 회전 → 신호 막대가 최고점에서 잠기며 통신 링이 퍼져 나가고 짧은 응답 신호가 돌아옴',
    camera: '안테나 뒤에서 바라보는 어깨 너머 샷',
    sounds: ['deploy', 'servo(다이얼)', 'ping_signal ×2', 'beep_ok'],
    haptics: ['heavy_lock', 'tick(신호 세기 비례)', 'success'],
    test: '송수신 확인: 왕복 신호',
    control: '안테나 회전·신호 보내기',
    synergy: '계기판(18) 통신 화면에 신호 표시',
  },
  {
    stage: 26,
    method: '조명 링을 장착 → 항법등·점멸등·탐조등 스위치',
    steps: [D('drag', '조명 장치를 장착하세요', { target: 'part' }), D('switches', '조명을 차례로 켜세요', { n: 3, names: ['항법등', '점멸등', '탐조등'] })],
    anim: '격납고 조명이 어두워지고 우주선 조명이 하나씩 켜짐 — 좌현 빨강 / 우현 초록 / 점멸 / 탐조등 빔',
    camera: '어둑한 격납고 와이드 → 조명 따라 이동',
    sounds: ['thunk', 'switch ×3', 'hum_on'],
    haptics: ['heavy_lock', 'detent ×3'],
    test: '조명 점검 시퀀스',
    control: '조명 켜기/끄기',
    synergy: '태양광(27) 장착 후에는 조명이 태양광 전력으로 표시',
  },
  {
    stage: 27,
    method: '태양광 장치 장착 → 접힌 패널을 바깥으로 끌어 펼치기 → 충전 확인',
    steps: [D('drag', '태양광 장치를 장착하세요', { target: 'part' }), D('slider', '패널을 바깥으로 끌어 펼치세요')],
    anim: '패널이 2~3단으로 차례차례 펼쳐짐 → 격납고 천장 조명이 태양처럼 비추고 셀 격자가 반짝이며 전력 게이지가 차오름',
    camera: '패널 끝을 따라가는 측면 샷',
    sounds: ['thunk', 'deploy ×2', 'charge', 'beep_ok'],
    haptics: ['heavy_lock', 'detent(단마다)', 'success'],
    test: '충전 확인: 전력 게이지 100%',
    control: '태양광 패널 접기/펼치기',
    synergy: '조명(26)·계기판(18)이 태양광 전력으로 전환',
  },
  {
    stage: 28,
    method: '명판을 동체 앞면에 붙임 → 이름을 따라 그려 각인',
    steps: [D('drag', '명판을 동체에 붙이세요', { target: 'part' }), D('trace', '우주선 이름을 따라 새기세요')],
    anim: '각인 불빛이 이름을 한 획씩 새기고 금속 가루가 흩날림 → 엠블럼과 이니셜이 따뜻하게 빛남',
    camera: '명판 정면 매크로 → 전체 샷',
    sounds: ['thunk', 'engrave(연속)', 'complete'],
    haptics: ['heavy_lock', 'tick', 'success'],
    test: '각인 완료 — 커스터마이징한 이름 표시',
    control: null,
    synergy: '커스터마이징 화면과 연결: 이름을 바꾸면 각인도 바뀜',
  },
  {
    stage: 29,
    method: '점검표 항목을 하나씩 탭하면 해당 장치가 실제로 작동',
    steps: [D('tap', '점검 항목을 차례로 눌러 확인하세요', { n: 6, names: ['엔진', '날개', '착륙장치', '안테나', '조명', '태양광'] })],
    anim: '항목마다 그 장치의 작동 장면이 짧게 재생 → 모두 완료되면 우주선 전체 시스템 라인이 한 번에 점등',
    camera: '장치마다 자동 카메라 이동',
    sounds: ['beep_ok ×6', 'power_up', 'complete'],
    haptics: ['snap ×6', 'success'],
    test: '통합 점검 리포트',
    control: null,
    synergy: '설치된 모든 부품이 연결되어 한 번에 작동',
  },
  {
    stage: 30,
    method: '발사 승인 열쇠를 돌림 → 격납고 문 개방',
    steps: [D('key', '열쇠를 돌려 발사를 승인하세요', { angle: 90 })],
    anim: '경고등 회전 → 격납고 대형 문이 열리며 통로 조명이 차례로 켜짐 → 우주선이 발사대 방향으로 정렬',
    camera: '조종석 → 문 바깥 통로를 향한 롱샷',
    sounds: ['latch', 'servo_long', 'hydraulic', 'hum_on', 'complete'],
    haptics: ['detent', 'heavy_lock', 'success'],
    test: '발사 준비 완료 표시 (두 사람의 준비 버튼으로 이어짐)',
    control: null,
    synergy: null,
  },
];

export function assemblySpec(stage: number): AssemblySpec {
  const s = ASSEMBLY[stage - 1];
  if (!s || s.stage !== stage) throw new Error(`no assembly spec for stage ${stage}`);
  return s;
}

/** 조립 이후 감상 모드에서 직접 조작할 수 있는 장치 (설치된 부품만 활성) */
export const CONTROLS = [
  { id: 'engine', label: '엔진', needs: 'engine_main' },
  { id: 'turbine', label: '터빈', needs: 'engine_left' },
  { id: 'wings', label: '날개', needs: 'wing_left' },
  { id: 'gear', label: '착륙장치', needs: 'landing_gear' },
  { id: 'rcs', label: '추진기', needs: 'rcs' },
  { id: 'antenna', label: '안테나', needs: 'antenna' },
  { id: 'lights', label: '조명', needs: 'lights' },
  { id: 'solar', label: '태양광', needs: 'solar' },
  { id: 'dash', label: '계기판', needs: 'dashboard' },
] as const;
