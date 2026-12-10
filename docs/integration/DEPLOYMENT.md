# 오늘의 질문 · 감사일기 · 책장 — 통합 배포 계획

> 대상: 배포 담당자 (Firebase · Vercel 소유 계정: meisteryi), 승인자 (youra)
> 브랜치: `feature/journal-integration` → `main` PR (2026-12-10 기준 origin/main `bb32750`)
> 상태: **배포 전. main 병합 · 운영 배포 · Firestore 규칙 배포 · 운영 데이터 변경은 하지 않았다.** 배포는 meisteryi 쪽에서 진행한다.

---

## 1. 브랜치와 변경 범위

main(`bb32750`, PR #1 병합 = 오늘의 질문 운영 배포됨) ← `feature/weekly-gratitude` (+1) ← `feature/memory-bookshelf` (+4, feefa00 포함) ← **`feature/journal-integration`** (+3)

- **오늘의 질문(PR #1)은 이미 main 에 병합 · 운영 배포됐다.** 이 브랜치와 main 의 공통 조상은 PR #1 의 마지막 커밋 `c414693` 이고, 병합 커밋 `bb32750` 의 내용은 `c414693` 과 완전히 같다. 그래서 **충돌이 없고 오늘의 질문 변경이 이 PR 에 중복으로 다시 들어가지 않는다.** (`git merge-tree` 로 충돌 0 확인)
- 이 PR 이 오늘의 질문 코드에서 바꾸는 것은 두 곳뿐이다: cron 라우트에 일요일 감사 알림 호출 추가(`route.server.ts`, 6줄), 질문 저장소에 책장용 메타데이터 구독 함수 `subscribeDays` 추가.
- 기억구슬 리뉴얼(`feature/memory-orbs`)은 **포함하지 않는다.** 다만 두 브랜치 모두 `MemoryJarView.tsx` 를 고치므로, 나중에 기억구슬을 병합할 때 그 파일에서 충돌이 날 수 있다. 이 PR 의 변경은 선택 prop 3개와 전환 버튼 3칸 표시뿐이다.

| 커밋 | 내용 |
|------|------|
| 5294c7b | 감사일기 주간 프리뷰 (가상 데이터 전용) |
| ef233bd · 9510088 · 296aefb · feefa00 | 3D 책장 프리뷰 · 읽기 화면 · 성능 최적화 |
| d2cd1b5 | 감사일기 Firestore 저장소 · 보안 규칙 · 일요일 알림 (기존 08:00 cron 에 합침) |
| 028c94b | 감사일기 운영 화면 · 책장 실제 기록 연결 · 기능별 스위치 · 오류 격리 |
| a2fbb7f 외 | 배포 계획 · 보안 점검 문서 (main 최신화 · CORS 안내 포함) |

## 2. 데이터 구조 변경 (추가만 — 기존 필드 변경 · 삭제 · 이동 없음, 마이그레이션 없음)

| 위치 | 추가 내용 | 본문 |
|------|-----------|------|
| `rooms/{code}/gratitudeWeeks/{주 월요일}` | 주 상태: 도착 · 개봉 · 봉인 시각, 사람별 항목 수 · 사진 수, 공개 시각 | 없음 |
| `…/entries/{uid}` | 감사 항목 (E2EE 암호문만 허용) | 암호문 |
| `…/entries/{uid}/photos/{항목}` | 사진 (E2EE 암호문만 · 900KB 이하, 문서 1MB 한도 회피용으로 분리) | 암호문 |
| `rooms/{code}.gratitude` | `pushSentWeekKey` (일요일 알림 중복 방지) | 없음 |
| `rooms/{code}.memberInfo.{uid}.gratitudePrefs` | `notify` | 없음 |
| `rooms/{code}.memberInfo.{uid}.bookshelf` | `mode` · `seen`(책 ID) · `readPos`(책 ID → 쪽 번호) · `updatedAt` | 없음 |

- 책장은 기록을 **복제 저장하지 않는다.** 책은 열 때마다 원본(교환일기 · 질문 · 감사)에서 다시 만든다. 그래서 수정 · 삭제가 바로 반영된다.
- 오늘의 질문 데이터 구조는 PR #1 과 같다 (`docs/daily-question/OPERATIONS.md` §2).
- 색인 추가 없음 (모든 조회가 단일 컬렉션 전체 · 문서 단건).

## 3. 기능별 끄기 (재배포만으로, 데이터는 보존)

| 환경 변수 (Vercel, Production) | `false` 일 때 |
|------|------|
| `NEXT_PUBLIC_DAILY_QUESTION_ENABLED` | 질문 카드 · 서재 질문 탭 · 설정 · 08:00 질문 알림이 모두 꺼짐 |
| `NEXT_PUBLIC_WEEKLY_GRATITUDE_ENABLED` | 감사 카드 · 서재 감사 탭 · 설정 · 일요일 알림 · 앱 로컬 알림이 꺼짐 |
| `NEXT_PUBLIC_MEMORY_BOOKSHELF_ENABLED` | 유리병의 [책장] 버튼이 사라지고 기존 [왁스 · 구슬] 화면과 같아짐 |

- 기본값은 셋 다 켜짐(설정하지 않음). `NEXT_PUBLIC_` 값은 빌드 때 들어가므로 바꾼 뒤 **재배포**해야 한다.
- 새 기능 화면에서 오류가 나면 그 영역만 숨겨진다(FeatureBoundary). 책장 오류 시 기존 유리병으로 돌아간다. 교환일기 화면에는 영향이 없다.
- 에뮬레이터에서 '모두 끔' 빌드를 확인했다: 기존 화면 · 기존 데이터 정상, 새 문서 생성 없음 (7/7).

## 4. 필요한 권한과 설정 (meisteryi 계정에서만 가능)

| # | 작업 | 어디서 | 비용 |
|---|------|--------|------|
| 1 | **현재 운영 Firestore 규칙 백업** (콘솔 › Firestore › 규칙 › 내용 복사 보관) | Firebase 콘솔 | 무료 |
| 2 | **Firestore 규칙 배포** — main 규칙(rooms · diaries · dailyQuestions)은 그대로, `gratitudeWeeks` 블록만 추가 (+95줄) | `firebase deploy --only firestore:rules` | 무료 |
| 3 | Vercel 환경 변수: `FIREBASE_SERVICE_ACCOUNT_JSON`, `CRON_SECRET` (PR #1 과 같음, 감사 알림도 같은 값 사용) | Vercel › Settings › Environment Variables | 무료 |
| 4 | cron-job.org 매일 08:00 KST 작업 (PR #1 과 같음 — **일요일 감사 알림도 이 호출 하나로 처리**, 추가 작업 불필요) | cron-job.org | 무료 |
| 5 | (선택) Storage 버킷 CORS 설정 — 아래 §4.1 | Google Cloud Shell 또는 gcloud CLI | 무료 |

- 규칙의 백업본: 저장소 main 기준은 `docs/integration/firestore.rules.main-backup`. **콘솔의 실제 운영 규칙이 이것과 다를 수 있으므로 1번 백업은 꼭 콘솔에서 해야 한다.**
- 현재 내 계정(youra)은 Firebase CLI 로그인이 안 되어 있고 Vercel 의 Warmth 프로젝트 접근 권한도 없다. 위 작업은 모두 meisteryi 계정이 필요하다.
- 5번을 하지 않으면: Storage 주소 사진은 책(3D) 페이지에서 '🖼' 자리표시로 보이고, 눌러서 크게 보기는 정상. 앱 안에 저장된 사진(data URL)은 영향 없음.

### 4.1 Storage CORS 설정 (선택, 무료)

책 페이지는 사진을 WebGL 텍스처로 그리기 때문에 `crossOrigin='anonymous'` 로 불러온다 (`render/pageRender.ts`). Storage 버킷이 CORS 헤더를 주지 않으면 브라우저가 그리기를 막는다.

1. `cors.json` 작성 — `origin` 에 **운영 도메인**(그리고 필요하면 Vercel 미리보기 도메인)을 넣는다:
   ```json
   [
     {
       "origin": ["https://<운영 도메인>"],
       "method": ["GET"],
       "responseHeader": ["Content-Type"],
       "maxAgeSeconds": 3600
     }
   ]
   ```
2. 적용 (버킷 이름 = Vercel 의 `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` 값):
   `gcloud storage buckets update gs://<버킷> --cors-file=cors.json`
   (구 방식: `gsutil cors set cors.json gs://<버킷>`)
3. 확인: `gcloud storage buckets describe gs://<버킷> --format="default(cors_config)"`
4. 되돌리기: `gcloud storage buckets update gs://<버킷> --clear-cors`

- CORS 는 '어느 사이트의 스크립트가 응답을 읽을 수 있는지'만 정한다. 접근 권한(누가 파일을 받을 수 있는지)은 바꾸지 않는다. Storage 다운로드 주소의 공개성 문제(S5)는 그대로다.
- 앱 배포와 순서 상관없이 언제든 해도 된다.

## 5. 배포 순서 (승인 후)

1. 운영 규칙 콘솔 백업 (§4-1)
2. 규칙 배포 (§4-2). 이 시점에는 새 컬렉션을 쓰는 코드가 아직 없으므로 기존 앱에 영향 없음
3. Vercel 환경 변수 확인 (§4-3) — 이미 PR #1 용으로 넣었다면 그대로
4. ~~PR #1 병합~~ — 완료 (오늘의 질문 운영 중)
5. 이 PR (감사일기 · 책장) 병합 → Vercel 운영 배포
6. 배포 후 확인: 홈 감사 카드(일요일 08:00 이후 도착), 서재 감사 탭, 유리병 [책장], 기존 교환일기 쓰기 · 개봉 · 서재 · 유리병
7. cron 수동 호출 1회 → 집계 응답 확인 (일요일이면 `gratitudeClaimed` 포함)

- 감사일기를 쓰는 코드가 배포되기 전에 2번(규칙)이 먼저 나가야 한다. 규칙이 없으면 감사 저장이 권한 오류로 실패한다(데이터 손상은 없음).
- 문제가 보이면 §6 롤백. 기능 하나만 문제면 그 기능 스위치만 끈다.

## 6. 롤백

| 상황 | 조치 | 데이터 |
|------|------|--------|
| 특정 기능 문제 | 해당 `NEXT_PUBLIC_*_ENABLED=false` → 재배포 | 보존 |
| 앱 전체 문제 | Vercel › Deployments › 이전 배포 "Promote to Production" (즉시) | 보존 |
| 규칙 문제 | §4-1 백업본으로 규칙 재배포 | 보존 |
| 알림 문제 | cron-job.org 작업 비활성 + `CRON_SECRET` 제거 → Vercel cron 401 | 보존 |

새로 생긴 문서(`gratitudeWeeks`, `memberInfo.*.bookshelf` 등)는 기존 화면이 읽지 않으므로 이전 버전으로 돌아가도 남아 있어도 무해하다. 삭제하지 않는다.

## 7. 비용 추정 (Firestore 무료 한도: 읽기 5만 · 쓰기 2만 / 일)

| 동작 | 읽기 | 쓰기 |
|------|------|------|
| 감사일기 홈 카드 (주 문서 구독) | 누적 주 수 (1년 ≈ 52) | 주 1회 생성 |
| 감사 봉인 | 2~3 | 항목 문서 1 + 사진 수 + 주 문서 1 |
| 책장 열기 | 일기(유리병과 같은 캐시) + 질문 날짜 문서(1년 ≈ 365) + 주 문서(≈52) | 0 |
| 책 한 권 펼치기 | 그 달의 답변 · 항목 문서 (최대 ≈ 60) | 0 |
| 책장 설정 저장 | 0 | 방식 변경 · 책 덮을 때 1 |

- 한 커플이 하루에 책장을 5번 열어도 1년 차 기준 약 2천 읽기. 현재 규모에서는 **무료 한도 안**으로 예상한다.
- 책장의 질문 날짜 문서 읽기는 기록이 쌓일수록 늘어난다. 사용자가 많아지면 '달별 요약 문서'로 줄이는 개선이 필요하다 (지금은 하지 않음).
- 유료 플랜 · 유료 서비스는 사용하지 않았다. Vercel Hobby cron 1개(기존), cron-job.org 무료.
- 운영 프로젝트가 Spark(무료) 인지 Blaze(종량제) 인지 확인 필요. Spark 면 한도 초과 시 그날 읽기가 막힌다(과금 없음).

## 8. 테스트 결과 (모두 로컬 · 에뮬레이터 · 운영 데이터 미사용)

| 테스트 | 결과 |
|--------|------|
| 앱 E2E (감사일기 + 책장, 두 사용자 · 모바일/데스크톱 · 기기 변경) | 33/33 |
| 앱 E2E (기능 모두 끔) | 7/7 |
| 앱 E2E (오늘의 질문, 기존) | 30/30 |
| 규칙 · 저장소 에뮬레이터 (질문 59 · 감사 35) | 94/94 |
| 책장 논리 32 · 본문 35 · 읽기 34 · 프리뷰 41 · 기본 칠 동일성 | 모두 통과 |
| 감사 프리뷰 45 · 질문 프리뷰 79 · 질문 데이터 48 | 모두 통과 |
| `tsc --noEmit` · ESLint(오류 0) · 운영 빌드 | 통과 |

실행 방법: `scripts/test-journal-app-e2e.mjs` 머리말 참고.
