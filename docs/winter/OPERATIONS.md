# 겨울 기능 배포 · 운영

승인 전에는 병합 · 배포 · 운영 설정 변경을 하지 않는다.

## 배포 전에 정할 것
1. **개인정보 처리방침**: 지금은 "위치 정보를 일체 수집하거나 저장하지 않습니다"라고 되어 있다. 동네 이름을 저장하게 되므로 문구를 고쳐야 한다.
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
- cron-job.org: 매시 15분, `GET https://<운영 주소>/api/winter/cron/`, 헤더 `Authorization: Bearer <CRON_SECRET>`
- Vercel Cron: 매일 00:10(한국 시간) 예비용 1회. `vercel.json` 에 포함되어 있다.
- 11~4월 밖에는 아무것도 부르지 않는다.
- 예약 작업이 멈춰도 앱을 여는 사람이 있으면 그때 갱신된다.

## 배포 직후 확인
1. 예약 작업 주소를 헤더 없이 열면 401
2. cron-job.org 에서 한 번 실행해 200 과 `updated` 확인
3. 설정 → 내 날씨 지역 저장, 상대방 화면에 지역이 보이지 않는지 확인
4. 편지 · 오늘의 질문 · 감사일기 정상 동작

## 끄기 · 되돌리기
- 겨울 기능만 끄기: `NEXT_PUBLIC_WINTER_ENABLED=false` 로 바꾸고 다시 배포한다. 시작 화면 · 홈 · 설정 · 서버 호출이 함께 꺼진다.
- 이전 버전으로: Vercel 에서 직전 배포로 되돌린다. 기존 데이터는 바뀌지 않았으므로 복구 작업이 없다.
- 기록 삭제가 필요하면 `winterGrids`, `winterRooms`, `winterMeta` 만 지운다.

## 아이폰 · 안드로이드 앱
위치 권한 문구(`Info.plist`)와 권한(`AndroidManifest.xml`)은 앱을 새로 만들어 스토어에 올려야 적용된다. 그전에도 이름 검색은 된다.
