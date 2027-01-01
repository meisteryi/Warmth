/**
 * 겨울 기능 스위치. NEXT_PUBLIC_WINTER_ENABLED=false 로 재배포하면
 * 스플래시 장식 · 홈의 눈 · 지역 설정 · 예보 수집이 모두 꺼지고 기존 화면으로 돌아간다 (저장된 기록은 그대로 둔다).
 */
export const WINTER_ENABLED = process.env.NEXT_PUBLIC_WINTER_ENABLED !== 'false';

/** 겨울 스플래시: 12월 1일 ~ 2월 마지막 날 (한국 시간) */
export const isWinterSplashSeason = (ms: number) => [12, 1, 2].includes(new Date(ms + 9 * 3600000).getUTCMonth() + 1);
/** 예보를 모으는 기간: 11월 ~ 4월 (늦은 눈까지 포함, 그 밖에는 기상청을 호출하지 않는다) */
export const isSnowSeason = (ms: number) => [11, 12, 1, 2, 3, 4].includes(new Date(ms + 9 * 3600000).getUTCMonth() + 1);

/** <head> 에 넣는 계절 판정. 정적으로 만들어진 첫 화면에서도 장식이 뒤늦게 튀어나오지 않게 한다 */
export const WINTER_HEAD_SCRIPT = WINTER_ENABLED
  ? "try{var m=new Date(Date.now()+324e5).getUTCMonth();if(m===11||m<2)document.documentElement.dataset.winter='1'}catch(e){}"
  : '';
