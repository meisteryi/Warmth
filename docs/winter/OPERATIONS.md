# 겨울 기능 배포 · 운영

main 에 병합하면 Vercel 이 바로 운영 배포하므로, 아래 설정을 먼저 끝낸 뒤 병합한다.

## 병합 전에 확인할 것
1. **개인정보 처리방침**: v1.1 로 고쳐 두었다(앱 안 페이지, `PRIVACY.md`, `docs/privacy.html`). 시행일이 2027년 1월 1일로 적혀 있으니 실제 배포일에 맞춘다.
2. 서비스 계정(`FIREBASE_SERVICE_ACCOUNT_JSON`)이 Vercel 에 설정되어 있는지 확인한다.

## Vercel 환경변수 (Production, 서버 전용)
| 이름 | 값 | 상태 |
|---|---|---|
| `KMA_SERVICE_KEY` | 날씨 앱과 같은 공공데이터포털 키(디코딩된 값) | 새로 추가 |
| `FIREBASE_SERVICE_ACCOUNT_JSON`, `CRON_SECRET` | 오늘의 질문에서 쓰는 값 | 그대로 사용 |
| `NEXT_PUBLIC_WINTER_ENABLED` | `false` 로 두면 겨울 기능만 꺼짐 | 선택 |

`NEXT_PUBLIC_` 이 붙은 이름에는 키를 넣지 않는다.

## Firebase
- 보안 규칙 변경 없음. 새 컬렉션 3개는 기존 기본 차단 규칙으로 앱에서 읽고 쓸 수 없다.
- 색인 · 기존 데이터 이전 없음.

## 예약 작업
- cron-job.org 설정은 아래 표대로 한다. **배포 전에는 꺼 둔다.**
- 사용자가 아무도 접속하지 않아도 이 작업만으로 기록이 쌓인다 (`scripts/test-winter-hourly.mjs`).
- Vercel Cron: 매일 00:10(한국 시간) 예비용 1회. `vercel.json` 에 포함되어 있다.
- 11~4월 밖에는 기상청을 부르지 않는다. 자정대의 지역 정보 정리는 1년 내내 필요하므로 작업을 켜 둔다.
- 예약 작업이 멈춰도 앱을 여는 사람이 있으면 그때 갱신된다.

### cron-job.org 입력값
| 항목 | 값 |
|---|---|
| Title | `Warmth 겨울 날씨 매시 15분` |
| URL | `https://warmth-swart.vercel.app/api/winter/cron/` (끝의 `/` 까지) |
| Enable job | 배포 전 **끔**, 배포 확인 뒤 켬 |
| 일정 | Custom: Minutes `15`, Hours · Days · Months · Weekdays 모두 `Every` |
| Timezone | `Asia/Seoul` |
| Request method | `GET` |
| Header | Key `Authorization`, Value `Bearer ` + Vercel 의 `CRON_SECRET` 과 같은 값 |
| Timeout | `30` 초 |
| 실패 알림 | *Execution of the cronjob fails* 켬 |
| 응답 저장 | 끔 |

15분인 이유: 기상청 예보와 관측은 정시 뒤 10여 분이 지나야 나온다.

정상 응답은 `{"grids":2,"left":0,"removed":0,"tidied":0,"updated":2}` 꼴이다. `fresh` 는 새 발표가 없었다는 뜻, `failed` 는 기상청 호출 실패(키 확인 필요, 이때도 상태는 200)라는 뜻, `left` 가 계속 0보다 크면 지역이 많아 한 번에 다 돌지 못한다는 뜻이다. 401 은 비밀값, 503 은 서비스 계정 문제다.

누락 한계: 놓친 관측은 같은 날 안에서 최대 6시간 전까지만 되찾는다. 예보에 없던 눈이 왔고 그날 자정까지 작업이 복구되지 않으면 그 눈은 기록되지 않는다.

## 배포 직후 확인
1. 예약 작업 주소를 헤더 없이 열면 401
2. cron-job.org 에서 한 번 실행해 200 이고 `updated` 나 `fresh` 가 있으며 `failed` 가 없는지 확인
3. 설정 → 내 날씨 지역 저장, 상대방 화면에 지역이 보이지 않는지 확인
4. 편지 · 오늘의 질문 · 감사일기 정상 동작

## 끄기 · 되돌리기
- 겨울 기능만 끄기: `NEXT_PUBLIC_WINTER_ENABLED=false` 로 바꾸고 다시 배포한다. 시작 화면 · 홈 · 설정 · 서버 호출이 함께 꺼진다.
- 이전 버전으로: Vercel 에서 직전 배포로 되돌리고, 예약 작업을 끄고, GitHub 에서 PR 을 Revert 한다. 기존 데이터는 바뀌지 않았으므로 복구 작업이 없다.
- 기록 삭제가 필요하면 `winterGrids`, `winterRooms`, `winterMeta` 만 지운다.

## 아이폰 · 안드로이드 앱
위치 권한 문구(`Info.plist`)와 권한(`AndroidManifest.xml`)은 앱을 새로 만들어 스토어에 올려야 적용된다. 그전에도 이름 검색은 된다.
