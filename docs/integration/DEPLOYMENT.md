# 오늘의 질문 · 감사일기 · 책장 — 통합 배포 계획

> 대상: 배포 담당자 (Firebase · Vercel 소유 계정: meisteryi), 승인자 (youra)
> 브랜치: `feature/journal-integration` (로컬 전용, 아직 push 하지 않음)
> 상태: **승인 전. main 병합 · 운영 배포 · Firestore 규칙 배포 · 운영 데이터 변경은 하지 않았다.**

---

## 1. 브랜치와 변경 범위

main ← `feature/daily-discovery` (PR #1, +2) ← `feature/weekly-gratitude` (+1) ← `feature/memory-bookshelf` (+4, feefa00 포함) ← **`feature/journal-integration`** (+2)

- 일직선 구조라 충돌이 없다. origin/main(94b1133)에 공동작업자의 새 커밋은 없다.
- PR #1 과 `feature/weekly-gratitude` 브랜치 자체는 건드리지 않았다. 통합 브랜치가 그 위에 쌓인다.
- 이 브랜치를 병합하면 세 기능이 한 번에 들어간다. PR #1 을 먼저 병합하고, 그다음 통합 브랜치로 새 PR 을 여는 순서를 권장한다.

| 커밋 | 내용 |
|------|------|
| d2cd1b5 | 감사일기 Firestore 저장소 · 보안 규칙 · 일요일 알림 (기존 08:00 cron 에 합침) |
| 028c94b | 감사일기 운영 화면 · 책장 실제 기록 연결 · 기능별 스위치 · 오류 격리 |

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
| 2 | **Firestore 규칙 배포** — 기존 rooms/diaries 규칙은 그대로, `dailyQuestions` · `gratitudeWeeks` 블록만 추가 | `firebase deploy --only firestore:rules` | 무료 |
| 3 | Vercel 환경 변수: `FIREBASE_SERVICE_ACCOUNT_JSON`, `CRON_SECRET` (PR #1 과 같음, 감사 알림도 같은 값 사용) | Vercel › Settings › Environment Variables | 무료 |
| 4 | cron-job.org 매일 08:00 KST 작업 (PR #1 과 같음 — **일요일 감사 알림도 이 호출 하나로 처리**, 추가 작업 불필요) | cron-job.org | 무료 |
| 5 | (선택) Storage 버킷 CORS 설정 — 교환일기 사진이 Storage 주소로 저장된 경우 책 속 사진을 그리기 위함 | `gsutil cors set` | 무료 |

- 규칙의 백업본: 저장소 main 기준은 `docs/integration/firestore.rules.main-backup`. **콘솔의 실제 운영 규칙이 이것과 다를 수 있으므로 1번 백업은 꼭 콘솔에서 해야 한다.**
- 현재 내 계정(youra)은 Firebase CLI 로그인이 안 되어 있고 Vercel 의 Warmth 프로젝트 접근 권한도 없다. 위 작업은 모두 meisteryi 계정이 필요하다.
- 5번을 하지 않으면: Storage 주소 사진은 책(3D) 페이지에서 '🖼' 자리표시로 보이고, 눌러서 크게 보기는 정상. 앱 안에 저장된 사진(data URL)은 영향 없음.

## 5. 배포 순서 (승인 후)

1. 운영 규칙 콘솔 백업 (§4-1)
2. 규칙 배포 (§4-2). 이 시점에는 새 컬렉션을 쓰는 코드가 아직 없으므로 기존 앱에 영향 없음
3. Vercel 환경 변수 확인 (§4-3) — 이미 PR #1 용으로 넣었다면 그대로
4. **PR #1 병합 → 운영 배포 확인** (오늘의 질문만)
5. 통합 브랜치 PR (감사일기 · 책장) 병합 → 운영 배포
6. 배포 후 확인: 홈 감사 카드(일요일 08:00 이후 도착), 서재 감사 탭, 유리병 [책장], 기존 교환일기 쓰기 · 개봉 · 서재 · 유리병
7. cron 수동 호출 1회 → 집계 응답 확인 (일요일이면 `gratitudeClaimed` 포함)

한 번에 하고 싶다면 4~5 를 합쳐 통합 브랜치 하나만 병합해도 된다 (PR #1 의 커밋을 포함).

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
