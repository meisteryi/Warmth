# 오늘의 질문 — 운영 설정 가이드 (Firebase · Vercel · cron-job.org)

> **대상:** Warmth의 Firebase 프로젝트와 Vercel 프로젝트에 관리자 권한이 있는 개발자 (meisteryi 계정)
> **소요 시간:** 약 30~40분
> **브랜치:** `feature/daily-discovery` (PR 리뷰 중)
>
> ⚠️ **이 가이드의 설정을 모두 마칠 때까지 PR을 main에 병합하지 마세요.** main 병합 = 운영 자동 배포입니다.
> ⚠️ 서비스 계정 키·CRON_SECRET 같은 **비밀값은 GitHub, 메신저, 이메일에 올리지 마세요.** Vercel 환경 변수와 cron-job.org에만 입력합니다.

---

## 전체 순서 한눈에 보기

| 단계 | 할 일 | 병합 전/후 |
|------|-------|-----------|
| 1 | Firebase: 현재 보안 규칙 백업 | 병합 **전** |
| 2 | Firebase: 새 보안 규칙 배포 | 병합 **전** |
| 3 | Firebase: 서비스 계정 키 발급 | 병합 **전** |
| 4 | Vercel: 환경 변수 2개 추가 | 병합 **전** |
| 5 | cron-job.org: 작업 만들기 (**비활성 상태로**) | 병합 **전** |
| 6 | 완료 알림 → PR 병합 (승인 후) | — |
| 7 | 배포 확인 → cron-job.org 작업 **활성화** | 병합 **후** |

---

## 0. 준비물

- Firebase 콘솔(https://console.firebase.google.com) 에서 Warmth 프로젝트 **소유자/편집자** 권한
- Vercel(https://vercel.com) 에서 Warmth 프로젝트 관리 권한 (운영 주소: `https://warmth-swart.vercel.app`)
- 로컬 PC: Git, Node.js 22 이상
- 저장소 받기:
  ```bash
  git clone https://github.com/meisteryi/Warmth.git   # 이미 있으면 생략
  cd Warmth
  git fetch origin
  git checkout feature/daily-discovery
  git pull
  ```

### 0-1. Firebase 프로젝트 ID 확인 (아래 모든 단계에서 사용)

1. Firebase 콘솔 → Warmth 프로젝트 선택 → 왼쪽 위 ⚙️ **프로젝트 설정** → **일반** 탭
2. **프로젝트 ID** 값을 메모 (예: `warmth-xxxxx`)
3. Vercel → Warmth 프로젝트 → **Settings → Environment Variables** 에서 `NEXT_PUBLIC_FIREBASE_PROJECT_ID` 값과 **같은지** 확인
   - 다르면 진행을 멈추고 알려주세요 (운영 앱이 다른 프로젝트를 쓰고 있다는 뜻).

이후 문서의 `<PROJECT_ID>` 는 이 값으로 바꿔 입력합니다.

---

## 1. Firebase — 현재 보안 규칙 백업

새 규칙을 배포하기 전에, 지금 운영 중인 규칙을 그대로 보관합니다 (롤백용).

1. Firebase 콘솔 → **Firestore Database** → 상단 **규칙(Rules)** 탭
2. 편집기 내용을 **전체 복사**해서 로컬 파일로 저장 (예: `firestore.rules.backup-YYYYMMDD`, **커밋하지 않음**)
3. 백업한 내용과 저장소 **main 브랜치**의 `firestore.rules` 를 비교합니다.
   ```bash
   git show origin/main:firestore.rules > /tmp/main.rules
   # 콘솔에서 복사한 백업 파일과 비교 (Windows는 VS Code 비교 기능 등 사용)
   diff firestore.rules.backup-YYYYMMDD /tmp/main.rules
   ```
   - **같으면** → 다음 단계 진행
   - **다르면** → 콘솔에서 누군가 직접 수정한 규칙이 있다는 뜻입니다. 그대로 배포하면 그 수정이 사라지므로 **진행을 멈추고 알려주세요.**

---

## 2. Firebase — 새 보안 규칙 배포

이번 변경은 기존 `rooms` / `diaries` 규칙을 그대로 두고 `dailyQuestions` (질문·답변) 규칙만 **추가**합니다.
인덱스 추가는 필요 없습니다.

1. Firebase CLI 로그인 (설치 없이 npx 사용)
   ```bash
   npx firebase-tools@latest login
   ```
   브라우저가 열리면 meisteryi 계정으로 로그인합니다.
2. 프로젝트 접근 확인
   ```bash
   npx firebase-tools@latest projects:list
   ```
   목록에 `<PROJECT_ID>` 가 보여야 합니다.
3. **규칙만** 배포 (`feature/daily-discovery` 브랜치에서 실행)
   ```bash
   npx firebase-tools@latest deploy --only firestore:rules --project <PROJECT_ID>
   ```
   - 성공 메시지: `✔  firestore: released rules firestore.rules to cloud.firestore`
   - `--only firestore:rules` 를 **반드시** 붙이세요. (다른 리소스는 배포하지 않습니다)
4. 확인: Firebase 콘솔 → Firestore → **규칙** 탭 → 상단 게시 시각이 방금으로 바뀌었고, 본문에 `match /dailyQuestions/{dateKey}` 가 있으면 완료

> 규칙을 먼저 배포해도 **현재 운영 앱에는 영향이 없습니다** (기존 규칙은 그대로, 아직 아무도 쓰지 않는 컬렉션 규칙만 추가).

---

## 3. Firebase — 서비스 계정 키 발급

매일 08:00 푸시를 보내는 서버 함수가 Firestore를 읽기 위해 사용합니다.

1. Firebase 콘솔 → ⚙️ **프로젝트 설정** → **서비스 계정** 탭
2. **Firebase Admin SDK** 항목에서 **새 비공개 키 생성** → **키 생성**
3. `<PROJECT_ID>-firebase-adminsdk-xxxxx.json` 파일이 다운로드됩니다.
   - 파일 안에 `"project_id": "<PROJECT_ID>"`, `"client_email"`, `"private_key"` 가 있는지 확인
4. 이 파일은 **4단계에서 Vercel에 붙여넣은 뒤 PC에서 삭제**합니다. 저장소 폴더 안에 두지 마세요.

---

## 4. Vercel — 환경 변수 추가

Vercel → Warmth 프로젝트 → **Settings** → **Environment Variables**

### 4-1. `FIREBASE_SERVICE_ACCOUNT_JSON`

1. **Add New** (또는 **Add Environment Variable**)
2. Key: `FIREBASE_SERVICE_ACCOUNT_JSON`
3. Value: 3단계 JSON 파일을 메모장/VS Code로 열어 **내용 전체**를 그대로 붙여넣기 (`{` 부터 `}` 까지)
   - 줄바꿈이 있어도 그대로 붙여넣으면 됩니다. `private_key` 안의 `\n` 문자는 **수정하지 마세요.**
4. Environments: **Production 만** 체크 (Preview / Development 체크 해제)
5. **Sensitive** 옵션이 있으면 켜기 → **Save**
6. 저장 후 다운로드한 JSON 파일을 PC에서 삭제

### 4-2. `CRON_SECRET`

1. 임의의 긴 비밀 문자열 만들기 (아래 명령 중 하나)
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   → 64자 문자열 출력 (예시 형태: `3f9a...c71e`)
2. Vercel에 Key `CRON_SECRET`, Value 에 위 문자열, Environments: **Production 만**, Sensitive 켜기 → Save
3. 이 값은 5단계 cron-job.org 설정에도 필요합니다. 비밀번호 관리자 등 **안전한 곳에 잠시 보관**하세요.

### 4-3. 기존 값 확인 (수정하지 않음)

아래 3개가 **Production 에 이미 있는지만** 확인합니다. (기존 웹 푸시 알림에 쓰던 값)

| Key | 확인 |
|-----|------|
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (또는 `VAPID_PUBLIC_KEY`) | 있어야 함 |
| `VAPID_PRIVATE_KEY` | 있어야 함 |
| `VAPID_SUBJECT` | 없어도 됨 (기본값 사용) |

없으면 진행을 멈추고 알려주세요.

### 4-4. 설정하지 말아야 할 것

- `NEXT_PUBLIC_DAILY_QUESTION_ENABLED` — **추가하지 마세요.** (롤백할 때만 `false` 로 추가합니다. 9장 참고)
- `NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST` — 로컬 테스트 전용. **운영에 절대 넣지 마세요.**

> 환경 변수는 **다음 배포부터** 적용됩니다. 지금 Redeploy 할 필요는 없습니다 (PR 병합 시 자동 배포).

---

## 5. cron-job.org — 매일 08:00 호출 작업 만들기 (비활성으로)

cron-job.org 가 매일 08:00(한국 시간)에 푸시 발송 주소를 호출합니다.
Vercel Cron(`vercel.json`)이 08:05~09:05 사이에 한 번 더 호출하는 **백업**이며, 두 번 호출돼도 커플당 하루 1번만 발송됩니다.

1. https://cron-job.org 가입 (무료) → 로그인
2. 계정 시간대 설정: 오른쪽 위 계정 메뉴 → **Settings** → **Timezone** = `Asia/Seoul` → Save
3. **Dashboard** → **CREATE CRONJOB**
4. **COMMON** 탭
   - Title: `Warmth 오늘의 질문 08:00`
   - URL: `https://warmth-swart.vercel.app/api/daily-question/cron/`  ← 끝의 `/` 까지 정확히
   - **Enable job: 끄기** (⚠️ 배포 전에는 주소가 없어 실패 메일이 오므로 7단계에서 켭니다)
   - Execution schedule: **Every day at** `08` : `00`
     (Custom 을 쓰는 경우: Minutes `0`, Hours `8`, Days of month/Months/Days of week 모두 `Every`)
   - 일정 아래 표시되는 시간대가 `Asia/Seoul` 인지 확인 (작업별 Timezone 항목이 있으면 거기서도 `Asia/Seoul`)
5. **ADVANCED** 탭
   - Request method: `GET`
   - Headers → **ADD**: Key `Authorization`, Value `Bearer <CRON_SECRET>`
     - `Bearer` 와 비밀값 사이에 **공백 1칸**, 따옴표 없이
   - Timeout: `30` 초
   - (있다면) Treat redirects with HTTP 3xx status code as success: 끄기
6. **NOTIFICATIONS** 탭: *Execution of the cronjob fails* 켜기 (실패 시 메일)
7. **CREATE** (저장). 목록에서 작업이 **Disabled** 상태인지 확인

---

## 6. 완료 알림 → PR 병합

1~5단계가 끝나면 아래 항목을 알려주세요. (**비밀값 자체는 보내지 마세요**)

- [ ] 1. 규칙 백업 완료, main 규칙과 동일했음
- [ ] 2. 규칙 배포 완료 (게시 시각: ____)
- [ ] 3~4. Vercel `FIREBASE_SERVICE_ACCOUNT_JSON`, `CRON_SECRET` 추가 (Production)
- [ ] 4-3. VAPID 키 존재 확인
- [ ] 5. cron-job.org 작업 생성 (비활성)

최종 승인 후 PR 을 main 에 병합하면 Vercel 이 자동으로 운영 배포합니다.

---

## 7. 병합 후 — 배포 확인과 cron 활성화

### 7-1. 배포 확인
1. Vercel → **Deployments** → 최신 Production 배포가 **Ready**
2. Vercel → **Settings → Cron Jobs** (또는 프로젝트의 Cron Jobs 탭) 에 `/api/daily-question/cron/` · `5 23 * * *` 가 보이면 정상
3. 인증 확인 — 비밀값 **없이** 호출하면 401 이어야 합니다:
   ```bash
   curl -i https://warmth-swart.vercel.app/api/daily-question/cron/
   # HTTP/2 401  {"error":"unauthorized"}
   ```
4. 운영 앱 접속 확인
   - 08:00(KST) 이후: 홈에 **오늘의 질문** 카드
   - 서재 상단에 `교환일기 | 오늘의 질문` 탭, 기존 교환일기 목록·리포트·소책자 정상
   - 설정 화면에 **오늘의 질문** 카드 (질문 도착 알림 / 성인 질문 받기)

### 7-2. cron-job.org 활성화
1. cron-job.org → 작업 편집 → **Enable job: 켜기** → Save
2. 다음날 08:00 이후 작업의 **History** 에서 상태 `200 OK`, 응답 예시:
   ```json
   {"dateKey":"2026-12-11","rooms":12,"claimed":10,"sent":14,"expired":0,"failed":0,"skippedRooms":{"already":0,"inactive":2,"noRecipients":0}}
   ```
   - 같은 날 Vercel Cron 기록은 `"claimed":0`, `"already":N` 이 정상입니다 (중복 발송 방지).

> ⚠️ **TEST RUN / curl 수동 호출 주의:** 08:00 이후에 비밀값을 넣어 호출하면 **실제 사용자에게 그날의 알림이 발송**됩니다 (커플당 하루 1회). 테스트 목적으로 반복 호출해도 추가 발송은 없지만, 08:00 전에 미리 보내지는 않습니다 (`"skipped":"before-arrival"`).

---

## 8. 문제 해결

| 증상 | 원인 | 조치 |
|------|------|------|
| cron 응답 **401** | `Authorization` 헤더 값이 Vercel `CRON_SECRET` 과 다름 | `Bearer ` + 값 정확히, 공백·따옴표 확인. Vercel 값을 바꿨다면 **Redeploy** 필요 |
| cron 응답 **500** `vapid-not-configured` | VAPID 키 누락 | 4-3 확인 후 Redeploy |
| cron 응답 **500** `job-failed` | 서비스 계정 JSON 오류 또는 다른 프로젝트 키 | Vercel → Deployments → 해당 배포 → **Logs** 에서 `[daily-question/cron]` 확인. JSON 을 다시 통째로 붙여넣기, `project_id` 가 `<PROJECT_ID>` 인지 확인 |
| cron 응답 **404** | 배포 전이거나 URL 오타 | 병합·배포 완료 확인, URL 끝 `/` 포함 |
| 홈에 오늘의 질문 카드가 안 보임 | 08:00 이전 / 규칙 미배포 | 08:00 이후 확인. 브라우저 개발자 도구 콘솔에 `permission-denied` 가 보이면 2단계 재확인 |
| 푸시가 안 옴 | 브라우저 알림 권한 없음 / 사용자가 알림 끔 / 14일 이상 미접속 커플 | 정상 동작 (해당 사용자는 발송 제외). 네이티브 앱은 서버 푸시가 아닌 **기기 로컬 알림**으로 08:00 에 울림 |

---

## 9. 긴급 롤백

| 상황 | 방법 |
|------|------|
| 푸시만 멈추기 | cron-job.org 작업 **Disable** + Vercel 에서 `CRON_SECRET` 삭제 → Redeploy |
| **기능 전체 숨기기 (권장)** | Vercel 환경 변수 `NEXT_PUBLIC_DAILY_QUESTION_ENABLED` = `false` (Production) 추가 → **Deployments → 최신 배포 ⋯ → Redeploy**. 데이터는 보존되고, 네이티브 앱의 08:00 알림도 취소됩니다 |
| 규칙 되돌리기 (보통 불필요) | 1단계 백업 파일로 `npx firebase-tools@latest deploy --only firestore:rules --project <PROJECT_ID>` (백업 파일을 `firestore.rules` 로 잠시 바꿔서 실행) |

자세한 데이터 구조·롤백 설명은 같은 폴더의 `OPERATIONS.md` 를 참고하세요.
