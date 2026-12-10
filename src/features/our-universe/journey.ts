/**
 * 우리의 우주 — 발사 이후 탐험 (누적 신규 일기 수 기반, 결정적 생성)
 *
 * 실제 비행 시뮬레이터가 아니라 일기로 진행하는 가상의 여행이다.
 * - 지정 마일스톤(달·화성·목성…)은 고정, 그 사이는 구간별 '관측·우주 사진·별자리·업그레이드·장비·항해 기록'으로 채운다.
 * - 같은 제목이 두 번 나오지 않도록 구간별 목록을 소진하며 배정한다 (무의미한 반복 금지).
 * - 31(구름층)·32(대기권)는 첫 발사 시네마틱의 해당 장면과 이어지는 '기록 카드'로, 연출을 다시 반복하지 않는다.
 */

export type BodyId = 'earth' | 'moon' | 'mars' | 'belt' | 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'heliopause' | 'newworld';
export type EventType = 'milestone' | 'observe' | 'photo' | 'constellation' | 'upgrade' | 'gear' | 'log';

export interface JourneyEvent {
  index: number;
  type: EventType;
  title: string;
  desc: string;
  /** 지금 향하고 있는(또는 도착한) 천체 */
  body: BodyId;
  /** 도착 이벤트면 true → 우주 여권 스탬프 */
  arrival?: boolean;
  /** 특별 연출 키 */
  scene?: string;
}

export interface Destination {
  body: BodyId;
  at: number;
  name: string;
  stamp: string;
  special: string;
}

/** 경로 순서대로 */
export const DESTINATIONS: Destination[] = [
  { body: 'earth', at: 30, name: '지구', stamp: '첫 발사', special: '격납고를 떠나 처음으로 하늘을 가르다' },
  { body: 'moon', at: 42, name: '달', stamp: '달 착륙', special: '두 사람의 이니셜이 새겨진 깃발을 꽂다' },
  { body: 'mars', at: 60, name: '화성', stamp: '화성 기지', special: '붉은 모래 위에 작은 탐사 기지를 세우다' },
  { body: 'belt', at: 75, name: '소행성대', stamp: '소행성대', special: '떠다니는 바위 사이를 조심스럽게 지나다' },
  { body: 'jupiter', at: 90, name: '목성', stamp: '목성', special: '대적점을 내려다보며 줄무늬 구름 위를 날다' },
  { body: 'saturn', at: 120, name: '토성', stamp: '토성 고리', special: '얼음 고리 사이의 틈을 비행하다' },
  { body: 'uranus', at: 150, name: '천왕성', stamp: '천왕성', special: '옆으로 누운 청록빛 행성을 스치다' },
  { body: 'neptune', at: 180, name: '해왕성', stamp: '해왕성', special: '가장 먼 푸른 행성에 닿다' },
  { body: 'heliopause', at: 250, name: '태양계 너머', stamp: '헬리오포즈', special: '태양의 바람이 멎는 경계를 넘다' },
  { body: 'newworld', at: 365, name: '새로운 행성', stamp: '우리의 행성', special: '둘만의 행성을 발견하고 이름을 붙이다' },
];

const MILESTONES: Record<number, Omit<JourneyEvent, 'index'>> = {
  30: { type: 'milestone', title: '첫 발사', desc: '함께 만든 우주선이 처음으로 하늘을 날았어요.', body: 'earth', arrival: true, scene: 'launch' },
  31: { type: 'log', title: '구름층 돌파 기록', desc: '발사 날 뚫고 지나온 구름층의 고도와 온도를 항해 일지에 남겼어요.', body: 'earth', scene: 'record_clouds' },
  32: { type: 'log', title: '대기권 통과 기록', desc: '하늘이 파랑에서 검정으로 바뀌던 순간을 기록했어요.', body: 'earth', scene: 'record_atmo' },
  33: { type: 'observe', title: '지구 관측', desc: '창밖으로 둥근 지구와 얇은 대기의 빛을 처음 내려다봤어요.', body: 'earth', scene: 'earth_view' },
  35: { type: 'observe', title: '인공위성 발견', desc: '반짝이는 태양전지판을 펼친 인공위성이 곁을 지나갔어요.', body: 'moon', scene: 'satellite' },
  37: { type: 'observe', title: '별똥별 관측', desc: '대기에 스치는 유성이 긴 빛줄기를 그렸어요.', body: 'moon', scene: 'meteor' },
  40: { type: 'milestone', title: '달 궤도 진입', desc: '달의 회색 바다와 크레이터가 창을 가득 채웠어요.', body: 'moon', scene: 'moon_orbit' },
  42: { type: 'milestone', title: '달 착륙', desc: '착륙 장치를 펴고 고요의 바다에 사뿐히 내려앉았어요.', body: 'moon', arrival: true, scene: 'moon_landing' },
  45: { type: 'milestone', title: '달 기지 설치', desc: '두 사람의 이니셜을 새긴 깃발과 작은 기지를 세웠어요.', body: 'moon', scene: 'moon_base' },
  50: { type: 'gear', title: '새로운 탐험 장비 획득', desc: '여섯 바퀴 탐사 로버가 화물칸에 실렸어요. 이제 행성 표면을 달릴 수 있어요.', body: 'mars', scene: 'rover' },
  60: { type: 'milestone', title: '화성 도착', desc: '붉은 모래 언덕 위에 탐사 기지를 세웠어요.', body: 'mars', arrival: true, scene: 'mars_base' },
  75: { type: 'milestone', title: '소행성대 탐험', desc: '천천히 회전하는 바위들 사이로 길을 찾아 지나갔어요.', body: 'belt', arrival: true, scene: 'belt' },
  90: { type: 'milestone', title: '목성 도착', desc: '거대한 줄무늬 구름과 대적점이 발아래 펼쳐졌어요.', body: 'jupiter', arrival: true, scene: 'jupiter' },
  120: { type: 'milestone', title: '토성 도착', desc: '얼음 고리 사이의 카시니 간극을 따라 비행했어요.', body: 'saturn', arrival: true, scene: 'saturn_rings' },
  150: { type: 'milestone', title: '천왕성 근접 비행', desc: '옆으로 누워 도는 청록빛 행성을 스쳐 지나갔어요.', body: 'uranus', arrival: true, scene: 'uranus' },
  180: { type: 'milestone', title: '해왕성 도착', desc: '가장 먼 푸른 행성에서 지구를 작은 점으로 바라봤어요.', body: 'neptune', arrival: true, scene: 'neptune' },
  250: { type: 'milestone', title: '태양계 너머 탐험', desc: '태양풍이 멎는 경계를 넘어 별들 사이로 나아갔어요.', body: 'heliopause', arrival: true, scene: 'heliopause' },
  365: { type: 'milestone', title: '둘만의 새로운 행성 발견', desc: '아무도 이름 붙이지 않은 행성을 찾았어요. 이제 두 사람이 이름을 지어 줄 차례예요.', body: 'newworld', arrival: true, scene: 'newworld' },
};

/** 구간별 이벤트 재료 (다음 목적지 기준) */
const LEG_POOL: Partial<Record<BodyId, Partial<Record<EventType, string[]>>>> = {
  moon: {
    photo: ['궤도 위 첫 일출', '낮과 밤의 경계선', '지구의 도시 불빛'],
    upgrade: ['장거리 통신기 보정', '항법 별 추적기'],
    constellation: ['오리온자리', '카시오페이아자리'],
    log: ['무중력 첫 식사'],
  },
  mars: {
    observe: ['달의 뒷면', '지구돋이', '태양 흑점', '혜성의 꼬리', '포보스의 그림자'],
    photo: ['멀어지는 지구와 달', '황도광', '은하수의 띠', '화성의 첫 붉은 점'],
    constellation: ['큰곰자리', '백조자리', '거문고자리', '독수리자리'],
    upgrade: ['이온 부스터', '방사선 차폐막', '물 재활용 장치'],
    log: ['전이 궤도 진입', '중간 궤도 수정', '항해 100일 축하'],
  },
  belt: {
    observe: ['포보스', '데이모스', '올림푸스 화산', '화성의 일몰', '세레스'],
    photo: ['푸른 화성 노을', '먼지 폭풍의 소용돌이', '소행성 베스타'],
    constellation: ['전갈자리', '궁수자리', '사자자리'],
    upgrade: ['충돌 감지 레이더', '로봇팔 원격 제어'],
    gear: ['소행성 시료 채취기'],
    log: ['바위 사이 항로 설정'],
  },
  jupiter: {
    observe: ['팔라스', '이오의 화산', '유로파의 얼음', '가니메데'],
    photo: ['목성의 오로라', '줄무늬 구름대', '칼리스토의 크레이터'],
    constellation: ['처녀자리', '쌍둥이자리', '황소자리'],
    upgrade: ['자기장 실드', '고출력 태양광 패널'],
    log: ['목성 중력 도움 계산'],
  },
  saturn: {
    observe: ['대적점의 소용돌이', '아말테아', '토성의 육각형 폭풍', '타이탄의 메탄 호수', '엔켈라두스의 물기둥', '미마스', '레아', '디오네', '테티스', '이아페투스의 두 얼굴'],
    photo: ['목성 뒤로 뜨는 태양', '고리의 그림자', '토성의 낮과 밤', '고리 너머의 별', '타이탄의 안개', '얼음 알갱이의 반짝임'],
    constellation: ['양자리', '물고기자리', '물병자리', '염소자리', '천칭자리', '게자리'],
    upgrade: ['극저온 연료 탱크', '고리 입자 방어막', '심우주 항법 컴퓨터'],
    gear: ['얼음 드릴', '대기 탐사 기구'],
    log: ['목성 중력 도움 통과', '항해 1주년'],
  },
  uranus: {
    observe: ['히페리온', '판', '판도라', '프로메테우스', '포이베', '천왕성의 희미한 고리', '미란다의 절벽', '아리엘', '움브리엘', '티타니아', '오베론', '퍽'],
    photo: ['멀어지는 토성 고리', '청록빛 행성의 첫 모습', '작아진 태양', '얼음 위성의 그림자', '태양계 행성 정렬'],
    constellation: ['페르세우스자리', '안드로메다자리', '페가수스자리', '목동자리', '헤르쿨레스자리', '용자리'],
    upgrade: ['원자력 전지', '장거리 레이저 통신'],
    log: ['태양까지 20 AU'],
  },
  neptune: {
    observe: ['코델리아', '오필리아', '비앙카', '크레시다', '데스데모나', '줄리엣', '포샤', '로절린드', '벨린다', '트리톤의 질소 간헐천', '네레이드', '해왕성의 대흑점', '프로테우스', '라리사', '갈라테아'],
    photo: ['옆으로 누운 천왕성의 고리', '푸른 행성의 구름띠', '창백한 푸른 점', '해왕성의 고리 호', '멀어진 태양', '트리톤의 분홍빛 극관'],
    constellation: ['북쪽왕관자리', '마차부자리', '큰개자리', '작은개자리', '외뿔소자리', '바다뱀자리', '까마귀자리', '컵자리'],
    upgrade: ['심우주 안테나 확장', '동면 대신 별빛 정원', '고효율 이온 엔진'],
    gear: ['혜성 샘플 캡슐', '우주 망원경'],
    log: ['태양까지 30 AU', '항해 2주년'],
  },
  heliopause: {
    observe: ['명왕성', '카론', '에리스', '하우메아', '마케마케', '세드나', '카이퍼 벨트 천체', '오르트 구름의 혜성', '보이저의 항적', '태양풍 말단 충격', '플루토의 하트', '혜성 핵'],
    photo: ['태양계 가족사진', '명왕성의 얼음 산맥', '카론에서 본 명왕성', '빛이 닿기까지 4시간', '희미해진 태양', '은하수 중심', '마젤란 성운', '안드로메다 은하'],
    constellation: ['켄타우루스자리', '남십자자리', '이리자리', '제단자리', '공작자리', '극락조자리', '날치자리', '용골자리', '돛자리', '고물자리', '비둘기자리', '토끼자리', '에리다누스자리', '고래자리', '조각실자리', '화로자리'],
    upgrade: ['성간 플라스마 감지기', '별빛 항법', '자기 수리 외장', '광자 돛'],
    gear: ['성간 먼지 수집기', '심우주 기록 캡슐', '두 사람의 골든 레코드'],
    log: ['태양까지 50 AU', '태양까지 80 AU', '항해 3주년'],
  },
  newworld: {
    observe: ['알파 센타우리', '프록시마 b', '시리우스', '베가', '견우성 알타이르', '직녀성', '북극성', '베텔게우스', '리겔', '알데바란', '아크투루스', '카펠라', '프로키온', '스피카', '안타레스', '데네브', '레굴루스', '카노푸스', '폴룩스', '포말하우트', '게자리 벌집 성단', '플레이아데스 성단', '오리온 대성운', '고리 성운', '독수리 성운', '창조의 기둥', '말머리 성운', '게 성운', '헬릭스 성운', '나비 성운'],
    photo: ['두 개의 태양이 뜨는 하늘', '쌍성의 춤', '푸른 거성', '붉은 왜성의 빛', '이중 성단', '성간 구름의 빛', '빛나는 성운의 가장자리', '처음 보는 은하', '새 행성의 첫 신호', '새 행성의 고리', '바다가 있는 행성', '새 행성의 두 달'],
    constellation: ['시계자리', '그물자리', '화가자리', '황새치자리', '큰부리새자리', '물뱀자리', '인디언자리', '두루미자리', '봉황새자리', '남쪽물고기자리', '현미경자리', '망원경자리', '방패자리', '화살자리', '여우자리', '돌고래자리', '조랑말자리', '도마뱀자리', '삼각형자리', '살쾡이자리', '작은사자자리', '사냥개자리', '머리털자리', '뱀주인자리', '육분의자리', '나침반자리', '공기펌프자리', '팔분의자리', '카멜레온자리', '파리자리', '컴퍼스자리', '남쪽삼각형자리', '남쪽왕관자리', '조각칼자리', '작은물뱀자리', '기린자리', '작은곰자리'],
    upgrade: ['워프 없는 느린 여행 모드', '항성 에너지 수확기', '두 사람의 관측 돔', '장거리 생명 유지 장치'],
    gear: ['행성 착륙선', '대기 분석기', '씨앗 보관함'],
    log: ['항해 4주년', '지구까지 빛으로 4년', '새 행성 접근 경로 계산'],
  },
};

const TYPE_ORDER: EventType[] = ['observe', 'photo', 'constellation', 'observe', 'upgrade', 'photo', 'log', 'observe', 'gear', 'constellation'];

const DESC: Record<EventType, (t: string) => string> = {
  milestone: (t) => t,
  observe: (t) => `창밖으로 ${t}을(를) 관측하고 항해 일지에 남겼어요.`,
  photo: (t) => `우주 사진첩에 '${t}' 사진이 추가됐어요.`,
  constellation: (t) => `${t}의 별들을 이어 보며 별자리 지도를 채웠어요.`,
  upgrade: (t) => `우주선에 ${t}을(를) 달았어요. 여행이 조금 더 든든해졌어요.`,
  gear: (t) => `새 탐험 장비 '${t}'을(를) 화물칸에 실었어요.`,
  log: (t) => `항해 기록: ${t}.`,
};

const NEW_WORLD_LIFE = ['첫 정원', '첫 오두막', '두 사람의 관측소', '별빛 산책로', '첫 수확', '작은 호수의 이름', '새 행성의 첫 계절', '두 번째 달의 이름', '행성 일주 여행', '첫 눈', '별 지도 완성', '우리만의 기념일'];

function legOf(index: number): BodyId {
  for (const d of DESTINATIONS) if (index <= d.at) return d.body;
  return 'newworld';
}

let cache: JourneyEvent[] | null = null;

/** 30 ~ upTo 까지의 이벤트 (결정적, 중복 제목 없음) */
export function journeyEvents(upTo = 400): JourneyEvent[] {
  if (cache && cache.length >= upTo - 29) return cache.slice(0, upTo - 29);
  const out: JourneyEvent[] = [];
  const used = new Set<string>();
  const cursors = new Map<string, number>();
  let k = 0;
  for (let i = 30; i <= Math.max(upTo, 400); i++) {
    const m = MILESTONES[i];
    if (m) {
      out.push({ index: i, ...m });
      used.add(m.title);
      continue;
    }
    if (i > 365) {
      const n = i - 366;
      const name = NEW_WORLD_LIFE[n % NEW_WORLD_LIFE.length];
      const round = Math.floor(n / NEW_WORLD_LIFE.length);
      const title = round === 0 ? name : `${name} · ${round + 1}번째 해`;
      out.push({ index: i, type: 'log', title, desc: `우리의 행성에서 ${title}을(를) 함께 기록했어요.`, body: 'newworld' });
      continue;
    }
    const body = legOf(i);
    const pool = LEG_POOL[body] ?? {};
    let ev: JourneyEvent | null = null;
    for (let tries = 0; tries < TYPE_ORDER.length && !ev; tries++) {
      const type = TYPE_ORDER[(k + tries) % TYPE_ORDER.length];
      const list = pool[type] ?? [];
      const key = `${body}:${type}`;
      let c = cursors.get(key) ?? 0;
      while (c < list.length && used.has(list[c])) c++;
      if (c < list.length) {
        cursors.set(key, c + 1);
        used.add(list[c]);
        ev = { index: i, type, title: list[c], desc: DESC[type](list[c]), body };
      }
    }
    if (!ev) {
      // 구간 재료가 모두 소진되면 다음 구간 재료를 앞당겨 쓴다 (그래도 중복 없음)
      outer: for (const d of DESTINATIONS) {
        const p2 = LEG_POOL[d.body] ?? {};
        for (const type of TYPE_ORDER) {
          for (const t of p2[type] ?? []) {
            if (!used.has(t)) {
              used.add(t);
              ev = { index: i, type, title: t, desc: DESC[type](t), body };
              break outer;
            }
          }
        }
      }
    }
    if (!ev) ev = { index: i, type: 'log', title: `항해 ${i - 29}일째 기록`, desc: '조용한 항해가 이어졌어요.', body };
    out.push(ev);
    k++;
  }
  cache = out;
  return out.slice(0, upTo - 29);
}

export function journeyEvent(index: number): JourneyEvent | null {
  if (index < 30) return null;
  return journeyEvents(Math.max(index, 400))[index - 30] ?? null;
}

/** 현재 위치: 지난 목적지, 다음 목적지, 구간 진행률(0~1), 남은 일기 수 */
export function routePosition(count: number) {
  let prev = DESTINATIONS[0];
  for (const d of DESTINATIONS) {
    if (count >= d.at) {
      prev = d;
      continue;
    }
    const t = (count - prev.at) / (d.at - prev.at);
    return { prev, next: d, t: Math.max(0, Math.min(1, t)), remaining: d.at - count };
  }
  return { prev, next: null as Destination | null, t: 1, remaining: 0 };
}

export function visited(count: number): Destination[] {
  return DESTINATIONS.filter((d) => count >= d.at);
}
