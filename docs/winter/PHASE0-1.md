# 겨울 시즌 — PHASE 0 분석 · PHASE 1 시안

기준: `origin/main` 481a00e, 브랜치 `feature/winter-edition` (worktree `Warmth-winter`)

## 시안 다시 보기
- `WARMTH_DIST_DIR=.next-winter npx next dev --webpack -p 3100` → `/preview/winter/?view=home&depth=9&melt=0&flakes=1` (`view=splash&variant=A|B|C`, `view=figures`, `tex=natural|craft`)
- `node scripts/shot-winter-design.mjs [이름 일부]` → `.preview-shots/winter/*.png` (3배 해상도, 전체 약 40초, 카드 좌표가 원본과 같은지 함께 검사)
- 라우트는 `*.preview.tsx` 이므로 운영 빌드에는 포함되지 않는다.

## 현재 구조
- 앱 내부 스플래시: `src/app/page.tsx` 두 곳(마운트 전 정적 마크업, `showSplash` 오버레이). 최소 900ms, 최대 4.5초.
- OS 시작 화면: iOS 앱 `LaunchScreen.storyboard` 는 정적 이미지이고 앱 내부 스플래시와 디자인도 다르다. PWA는 `apple-touch-startup-image` 가 없다. 날짜에 따라 바꿀 수 없으므로 그대로 두고 내부 스플래시에만 장식한다.
- 홈: `HomeView`(일수 · 월말 결산 · 교환일기 · 글감 · 서재) + `dailyDiscoverySlot`(오늘의 질문 · 감사일기). 스크롤은 `<main>` 내부.

## 제약과 대응
| 제약 | 대응 |
|---|---|
| 카드 간격 24px, 글감↔서재 16px | 카드별 비율과 최고 높이 제한 (`src/features/winter/config.ts`) |
| 첫 카드 위 여백 32px, `<main>` 이 위쪽을 자름 | 눈사람 최대 29.5px, 카드 테두리 높이에 세움 |
| 일수 · 결산 카드 `overflow-hidden` | 카드 안이 아닌 별도 오버레이에 그림 |
| `space-y-6` 는 마지막 자식이 바뀌면 여백이 변함 | 오버레이를 `HomeView` 루트의 마지막 자식으로 넣지 않음 |
| `.paper-texture` 의 translateZ 와 카드 등장 모션(15px) | 모션이 끝난 뒤 위치 측정, ResizeObserver 로 갱신 |
| 마운트 전 스플래시는 서버 렌더링 | 장식이 뒤늦게 튀어나오지 않도록 첫 페인트 전에 계절 판정 필요 |

## PHASE 3 제안 (승인 전)
- `/api/winter/forecast` 를 `*.server.ts` 로 추가. 키는 서버 환경변수 `KMA_SERVICE_KEY`. 이 프로젝트는 Next.js 이므로 금지할 접두사는 `NEXT_PUBLIC_` 이다.
- 이미 있는 예약 호출(cron-job.org, Vercel Cron)과 firebase-admin 을 재사용해 날짜별 예보 판정을 Firestore 에 한 건씩 저장한다. 추가 유료 인프라는 필요 없을 것으로 보이며, 실제 요금제 한도는 PHASE 3 에서 확인한다.
- 적설량은 저장하지 않고 판정 기록에서 매번 계산한다. 새로고침 횟수나 동시 접속의 영향을 받지 않고 두 사람이 같은 값을 본다.
- 기록이 없는 날은 "눈 예보 없음"으로 처리해 녹는 쪽으로 계산한다.
- Firestore 규칙 변경, Vercel 환경변수 등록이 필요하며 계정 소유자의 작업이다.
- GitHub Pages 정적 배포에는 서버 라우트가 없으므로 눈이 표시되지 않는다.

## 아직 하지 않은 것
- 눈 내림 · 적설 · 융설 애니메이션, 시뮬레이터 (PHASE 2)
- 실제 아이폰 확인과 성능 측정. 카드 눈은 픽셀 단위로 그리므로 PHASE 2 에서 WebGL 또는 미리 계산한 노이즈로 바꿀지 측정 후 결정한다.
