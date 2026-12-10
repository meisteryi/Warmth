# 오늘의 질문 · 서재 문답집 — 배포 · 운영 · 롤백 안내

> 대상: 배포 담당자 (Firebase · Vercel 소유 계정: meisteryi)
> 상태: `feature/daily-discovery` 브랜치. **최종 승인 전에는 main 병합 · 운영 배포 · 운영 데이터 변경을 하지 않는다.**

---

## 1. 운영 계정 권한이 필요한 작업 (meisteryi)

순서대로 진행한다. 1~3은 main 병합 **전에** 해 두어야 첫날부터 정상 동작한다.

> 👉 클릭 단위 상세 절차: **[SETUP-GUIDE.md](./SETUP-GUIDE.md)**

| # | 작업 | 어디서 | 비고 |
|---|------|--------|------|
| 1 | **Firestore 보안 규칙 배포** | `firebase deploy --only firestore:rules` (Firebase CLI, 운영 프로젝트) | 기존 rooms/diaries 규칙은 그대로이고 `dailyQuestions` 규칙만 추가됨. 배포 전 Firebase 콘솔 › Firestore › 규칙 › 시뮬레이터로 확인 가능 |
| 2 | **Vercel 환경 변수 추가** (Production) | Vercel › Project › Settings › Environment Variables | 아래 표 참고 |
| 3 | **cron-job.org 작업 생성** (무료) | https://cron-job.org | 아래 설정 참고 |
| 4 | PR 리뷰 후 main 병합 | GitHub | 병합 = Vercel 운영 자동 배포 |
| 5 | 배포 후 확인 | 운영 URL | 아래 "배포 후 확인" 참고 |

### 1-1. Vercel 환경 변수

| 이름 | 값 | 신규 여부 |
|------|----|-----------|
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Firebase 콘솔 › 프로젝트 설정 › 서비스 계정 › "새 비공개 키 생성"으로 받은 JSON **전체** (한 줄로 붙여넣기) | 신규 · **비밀** |
| `CRON_SECRET` | 32자 이상 임의 문자열 (예: `openssl rand -hex 32`) | 신규 · **비밀** |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | 기존 웹 푸시와 동일 | 기존 값 확인만 |
| `NEXT_PUBLIC_DAILY_QUESTION_ENABLED` | 설정하지 않음 (기본 켜짐). 롤백 시에만 `false` | 롤백용 |

- 서비스 계정 키는 서버 함수(`/api/daily-question/cron`)에서만 쓰이고 클라이언트 번들에 포함되지 않는다. `NEXT_PUBLIC_` 접두어를 붙이지 말 것.
- Vercel Cron은 `CRON_SECRET`이 설정되어 있으면 자동으로 `Authorization: Bearer <CRON_SECRET>` 헤더를 붙여 호출한다.

### 1-2. cron-job.org (주 스케줄러)

- URL: `https://warmth-swart.vercel.app/api/daily-question/cron/` (끝의 `/` 포함)
- 일정: 매일 **08:00**, 시간대 **Asia/Seoul**
- 메서드: GET · 요청 헤더: `Authorization: Bearer <CRON_SECRET>`
- 타임아웃: 30초, 실패 알림: 켜기 권장

Vercel Cron(`vercel.json`, 매일 23:05 UTC = 08:05 KST, Hobby 플랜은 해당 시간대 안에서 실행)이 **백업**으로 같은 주소를 호출한다.
두 번 호출돼도 방마다 하루 1회만 발송된다 (`rooms/{code}.dailyQuestion.pushSentDateKey`).

### 1-3. 배포 후 확인

1. 운영 URL 접속 → 홈에 "오늘의 질문" 카드 (08:00 이후)
2. 서재 → 상단 `교환일기 | 오늘의 질문` 탭, 기존 교환일기 목록 · 리포트 · 소책자 정상
3. 설정 → "오늘의 질문" 카드 (질문 도착 알림 · 성인 질문 받기)
4. cron 수동 호출 (헤더 포함) → `{"dateKey":"…","rooms":N,…}` 집계 응답. 헤더 없이 호출하면 401
5. Vercel › Logs 에서 `/api/daily-question/cron` 오류 없음

---

## 2. 데이터 구조 변경 (모두 추가만, 기존 필드 변경 · 삭제 없음)

| 위치 | 추가 내용 |
|------|-----------|
| `rooms/{code}` | `dailyQuestion.{usedQuestionIds, lastAssignedDateKey, pushSentDateKey, pushSentAt}` |
| `rooms/{code}.memberInfo.{uid}` | `questionPrefs.{notify, adultConsent, adultConsentAt, language}`, `lastActiveAt` |
| `rooms/{code}/dailyQuestions/{YYYY-MM-DD}` | 신규 서브컬렉션: 질문 ID · 출제 당시 문구 스냅샷 · 사용자별 개봉/답변 상태 · 공개 정보 |
| `rooms/{code}/dailyQuestions/{date}/answers/{uid}` | 신규: 답변 본문 · 사진 · 링크 (기존 일기와 같은 방 키로 암호화) |
| `rooms/{code}/diaries/{id}` | `discoveryDateKey` (새로 쓰는 일기만. 기존 일기는 작성 시각으로 계산) |

- 마이그레이션 불필요. 기존 커플은 다음 접속 때부터 자연스럽게 시작된다.
- 질문은 08:00 이후 **커플 중 먼저 앱을 연 기기**가 트랜잭션으로 한 번만 출제한다 (아무도 열지 않은 날은 출제되지 않음).

---

## 3. 롤백 계획

| 상황 | 조치 | 데이터 |
|------|------|--------|
| 푸시만 멈추기 | cron-job.org 작업 일시정지 + Vercel `CRON_SECRET` 삭제 (cron 이 401 반환) | 영향 없음 |
| **기능 전체 숨기기 (권장 롤백)** | Vercel 환경 변수 `NEXT_PUBLIC_DAILY_QUESTION_ENABLED=false` 설정 후 **Redeploy** | 보존. 홈 카드 · 편지 속 문답 · 서재 탭 · 설정이 숨겨지고, 네이티브 앱에 예약된 08:00 로컬 알림도 취소됨, cron 은 아무것도 보내지 않음 |
| 코드 되돌리기 | main 에서 병합 커밋 `git revert -m 1 <merge-sha>` → 자동 재배포 | 보존 (추가 필드는 기존 코드가 무시) |
| 규칙 되돌리기 | 보통 불필요 (추가 규칙만 있음). 필요 시 이전 `firestore.rules` 로 `firebase deploy --only firestore:rules` | 보존 (새 컬렉션 접근만 차단됨) |

> ⚠️ 코드 되돌리기(revert)만 하면 **이미 앱을 연 네이티브 기기의 08:00 로컬 알림이 남는다** (이전 코드는 이 알림을 모른다).
> 먼저 기능 스위치를 끈 버전을 배포해 사용자들이 한 번씩 앱을 열게 한 뒤 revert 하거나, 스위치만 끈 상태로 두는 것을 권장한다.

---

## 4. 네이티브 앱 (App Store / Play Store) 업데이트

**필요 없음.** 네이티브 앱은 `capacitor.config` 의 `server.url` 로 운영 웹을 불러오므로 웹 배포만으로 반영된다.
08:00 알림은 이미 포함된 `@capacitor/local-notifications` 플러그인으로 기기에서 예약한다 (새 네이티브 플러그인 없음).
웹/PWA 사용자는 서버 웹 푸시(cron)로 알림을 받는다.

---

## 5. 비용

- Firestore: 커플당 하루 문서 쓰기 수 회 + 읽기 수십 회 수준 → 무료 한도 내 예상
- Vercel: Hobby 플랜 Cron 1개 사용 (무료 한도 2개)
- cron-job.org: 무료

---

## 6. 테스트 (모두 로컬 · 운영 데이터 미사용)

| 테스트 | 명령 | 결과 |
|--------|------|------|
| 질문 데이터 · 규칙 · 문답집 로직 | `node scripts/test-daily-discovery-data.mjs` | 48/48 |
| Firebase Emulator 통합 (두 기기 · 보안 규칙 · 공개/이월 · 성인 · 소진 · 푸시 중복 방지) | `npx firebase-tools emulators:exec --only firestore --project demo-warmth "node scripts/test-daily-discovery-emulator.mjs"` | 59/59 |
| 실제 앱 E2E (모바일 + 데스크톱, 에뮬레이터, 운영 요청 차단) | 파일 상단 주석 참고: `scripts/test-daily-discovery-app-e2e.mjs` | 30/30 |
| 기능 스위치 OFF 빌드 E2E | `E2E_EXPECT_DISABLED=1 E2E_DIST_DIR=…` | 5/5 |
| 로컬 프리뷰 E2E | `node scripts/test-daily-discovery-preview.mjs` (dev 서버) | 79/79 |
| tsc · eslint · `next build` (Vercel) · static export (GitHub Pages) | | 통과 |

에뮬레이터 실행에는 Java 21 이 필요하다. `demo-` 프로젝트 ID 는 실제 Firebase 에 연결되지 않는다.
