# 기억구슬 리뉴얼 (C3) — 배포 · 설정 · 롤백 안내

> 대상: 운영 배포를 맡은 쪽 (PR #2 감사일기 · 책장과 보안 개선을 함께 진행 중)
> 브랜치: `feature/memory-orbs` · 이 문서의 작업은 main 병합 · 운영 Firebase 변경 · Vercel 배포를 하지 않았다.

## 1. 무엇이 바뀌나

- 유리병 [구슬] 화면이 기억구슬 C3로 바뀐다. 디자인 값은 사용자가 iPhone에서 직접 조정해 확정한 값이다 (`src/features/memory-orbs/designs.ts` C3).
- 데이터는 기존 교환일기 그대로다. 교환일기 1편이 구슬 1개이고, 구슬용 저장 데이터는 없다.
  - 색: 감정 스탬프
  - 무늬: 기록 ID
  - 사진: 일기 사진
  - 오늘의 질문과 감사일기는 구슬에 들어가지 않는다 (`diaries` 컬렉션만 읽음).
- 병 속 구슬에 대표 사진이 은은하게 비친다. 꺼내면 선명해지고, 사진이 여러 장이면 넘겨 볼 수 있다.
- 봉인된 상대 편지는 사진 주소 자체를 구슬에 넘기지 않는다. 요청, 미리 불러오기, 투영 모두 없다.
- 새로 올리는 사진은 256px 썸네일(`{photoId}_t.jpg`)을 원본 옆에 하나 더 저장한다. 기존 사진은 그대로 두고 원본을 줄여 쓴다.
- [왁스] 화면, 실링왁스, 월별 병, 책장 전환은 그대로다.
- 비교 버튼(C1/C2/C3), 튜닝 패널, HUD는 프리뷰 라우트(`/preview/memory-orbs`)에만 있다. 프리뷰는 `WARMTH_ENABLE_PREVIEW=true`일 때만 빌드되며, 운영 빌드에는 들어가지 않는 것을 확인했다.

## 2. 기능 스위치 (Vercel 환경 변수, 빌드 시 반영 → 바꾸면 재배포)

| 변수 | 기본 | `false`로 두면 |
|---|---|---|
| `NEXT_PUBLIC_MEMORY_ORBS_ENABLED` | 켜짐 | [구슬] 화면이 리뉴얼 전 구슬로 돌아감. 데이터 변화 없음 |
| `NEXT_PUBLIC_MEMORY_ORBS_PHOTOS` | 켜짐 | 병 속 사진 투영과 썸네일 요청을 끔. 꺼낸 구슬의 사진은 유지 |

새로 추가할 필수 환경 변수는 없다.

## 3. Firebase

### Firestore
- 규칙, 인덱스, 스키마 변경이 없다.
- 구슬은 기존 `rooms/{room}/diaries`를 읽기만 하고, 쓰지 않는다.

### Storage: 썸네일 쓰기 경로
- 업로드할 때 원본 `rooms/{room}/photos/{photoId}.jpg`가 저장된 뒤, 같은 폴더에 `{photoId}_t.jpg`를 백그라운드로 저장한다.
  - 실패해도 일기 저장과 원본에는 영향이 없고, 구슬은 원본으로 대체한다.
- 현재 Storage 규칙은 저장소에 없다 (콘솔에서 관리, 보안 점검 S5).
  - 콘솔 규칙이 `rooms/{room}/photos/{file}` 쓰기를 파일 이름과 관계없이 허용하면 따로 할 일이 없다.
  - 파일 이름을 제한한다면 `_t.jpg`도 허용해야 한다.
- 썸네일 주소는 Storage SDK(`getDownloadURL`)로 받는다. 그래서 원본과 똑같은 Storage 규칙이 적용되고, 공개 URL을 추측하거나 권한을 완화하지 않는다.
- 로그인 기반 규칙이 도입되면 원본과 썸네일이 같은 폴더라 함께 보호된다. 아래는 예시이며, 실제 규칙은 보안 개선 작업과 맞춰 정한다.

```
match /rooms/{roomId}/photos/{file} {
  allow read, write: if request.auth != null
    && firestore.get(/databases/(default)/documents/rooms/$(roomId)).data.members.hasAny([request.auth.uid]);
}
```

### Storage: CORS (선택, 무료)
- 구슬은 사진을 WebGL 텍스처로 그리므로 PR #2의 책장 페이지와 같은 조건이다. 설정 방법은 `docs/integration/DEPLOYMENT.md` §4.1과 같다.
  - 같은 `cors.json`, 운영 도메인의 `GET` 허용
- 설정하지 않았을 때 (오류 없이 대체):
  - 병 속 구슬: 그 사진은 비치지 않고 C3의 빛과 성운만 보인다.
  - 꺼낸 구슬: 카드 안에 작은 사진으로 보여 준다. 에뮬레이터 E2E에서 확인했다.
  - data URL로 저장된 사진은 CORS와 관계없이 정상이다.
- CORS는 '어느 사이트의 스크립트가 응답을 읽는지'만 정하며, 접근 권한을 넓히지 않는다.

## 4. 보안 (숨기지 않고)

- **봉인 사진의 서버 수준 보호는 아직 없다.** 앱은 봉인 편지의 사진 주소를 구슬에 넘기지 않는다 (E2E에서 요청 0건 확인). 하지만 이것은 앱이 지키는 약속이다.
  - 로그인이 없고 방 코드로 복호화할 수 있는 구조(보안 점검 ①, S5)가 남아 있는 한 서버가 막지 못한다.
  - 보안 개선(로그인 · 멤버 규칙)이 들어오면 원본과 썸네일은 위 규칙 예시로 함께 보호된다.
  - 다만 '개봉 전 상대가 원본 주소를 아예 받지 못하게' 하려면 저장 구조 변경이 필요하다. 예: 봉인 해제 시점에 사진 주소를 공개하는 방식. 이는 보안 개선 작업에서 결정할 사항이다.
- 썸네일 주소(접근 토큰 포함)는 메모리에만 캐시하고, localStorage와 로그에 남기지 않는다.
- 서비스 계정 키나 비밀 정보는 추가하지 않았다. 테스트는 에뮬레이터(`demo-` 프로젝트)에서만 돈다.

## 5. 기존 사용자 · 기록 호환

- 마이그레이션은 없다. 기존 일기, 사진, 왁스, 설정을 바꾸거나 지우지 않는다. E2E로 확인했다.
- 기존 사진에는 썸네일이 없으므로 원본(최대 1080px)을 한 번 받아 줄여 쓴다. 일괄 변환은 하지 않는다.
- 구슬 탄생 연출 기록은 기기별 localStorage(`warmth_orb_seen_{방코드}`)에 남는다.
  - 업데이트 후 처음 열 때는 기존 기록 전체가 '이미 본 것'으로 처리되어 연출이 없다.
  - 그 뒤 새로 쓴 일기에만 연출이 나온다.
- 병 화면이 처음에 가장 오래된 달을 한 프레임 보여 주던 문제를 고쳤다. 이제 첫 렌더부터 최신 달이 보인다.
  - 이 문제 때문에 구슬이 이전 달 사진을 받거나 잘못된 탄생 연출을 하던 현상도 함께 사라졌다.

## 6. 배포 순서

1. PR #2(감사일기 · 책장)와 보안 개선을 main에 먼저 병합한다.
2. 이 브랜치를 최신 main에 맞춰 통합한다.
   - 예상 충돌은 `MemoryJarView.tsx` 한 파일이다.
   - PR #2는 prop 3개와 책장 버튼을, 이 브랜치는 구슬 옵션 한 줄과 최신 달 선택을 바꾼다. 서로 다른 줄이다.
   - 2026-12-10 기준 `git merge-tree`로 PR #2 head(67b0acc)와 main 모두 충돌 없음을 확인했다.
   - **PR #2 병합 뒤 반드시 직접 다시 확인할 것. GitHub가 base를 main으로 자동으로 바꿔 준다고 가정하지 않는다.**
     - 이 PR은 base가 `feature/journal-integration`인 스택 PR로 열려 있다.
     - base 브랜치가 지워지지 않았거나, squash · rebase로 병합되었거나, 저장소 설정이 다르면 base가 그대로 남는다. 그러면 PR이 이미 병합된 브랜치를 가리키거나 PR #2 커밋을 중복으로 보여 줄 수 있다.
   - 확인 · 조치 순서:
     1. PR 화면이나 `gh pr view <번호> --json baseRefName,mergeable,mergeStateStatus`로 base를 확인한다. main이 아니면 PR 편집에서 base를 `main`으로 직접 바꾼다.
     2. `git fetch origin && git merge-tree --write-tree origin/main origin/feature/memory-orbs`로 최신 main과의 충돌 여부를 확인한다.
     3. 최신 main을 `feature/memory-orbs`에 병합(또는 rebase)한다. 충돌이 나면 PR #2 · 보안 개선 쪽 변경과 구슬 쪽 변경을 모두 살린다.
     4. 그 뒤 PR의 변경 파일 목록에 구슬 관련 파일만 남았는지 본다. PR #2나 보안 작업 커밋이 섞여 있으면 안 된다.
   - 보안 개선 작업이 `MemoryJarView.tsx`의 일기 로딩 · 봉인 처리나 사진 업로드(`imageUtils.ts`) 경로를 바꿨다면 아래 두 가지를 다시 확인한다.
     - 봉인 마스킹(`photos: []`, `sealed: true`)
     - 썸네일 업로드(`uploadThumbnail`)
3. 통합 뒤 아래 검증을 다시 돌린다.
4. (선택) Storage CORS를 설정하고 썸네일 쓰기 규칙을 확인한다.
5. Vercel 미리보기 배포를 iPhone에서 확인한 뒤 운영으로 승격한다.

### 검증 명령

```
npx tsc --noEmit -p . && npx eslint src scripts
node scripts/test-memory-orbs-logic.mjs
WARMTH_ENABLE_PREVIEW=true WARMTH_DIST_DIR=.next-orbs-prod npx next build
WARMTH_ENABLE_PREVIEW=true WARMTH_DIST_DIR=.next-orbs-prod npx next start -H 127.0.0.1 -p 3022
PREVIEW_URL=http://127.0.0.1:3022/preview/memory-orbs/ node scripts/test-memory-orbs-preview.mjs
WARMTH_DIST_DIR=.next-orbs-emu NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 npx next build
npx firebase-tools emulators:exec --only firestore --project demo-warmth "node scripts/test-memory-orbs-app-e2e.mjs"
```

## 7. 롤백

- **빠른 끔 (권장):** Vercel에서 `NEXT_PUBLIC_MEMORY_ORBS_ENABLED=false`로 두고 재배포한다. [구슬] 화면이 리뉴얼 전으로 돌아간다.
- **사진 투영만 끔:** `NEXT_PUBLIC_MEMORY_ORBS_PHOTOS=false`로 두고 재배포한다.
- **코드 되돌리기:** 병합 커밋을 `git revert` 한다. 데이터 변경이 없으므로 되돌릴 데이터도 없다.
  - 이미 저장된 `_t.jpg` 썸네일은 남아도 무해하다. 원본을 덮어쓰지 않는다.
- Vercel 이전 배포로 즉시 되돌리기(Instant Rollback)도 가능하다.

## 8. 비용

- 유료 서비스나 확장을 도입하지 않았다.
- 썸네일 저장은 사진 1장당 약 10~20KB가 늘어나는 정도다.
- 썸네일 주소 확인(`getDownloadURL`)은 구슬 화면을 열 때 사진 1장당 1회이며, 세션 동안 캐시한다.
  - 두 사람이 쓰는 규모에서는 Firebase 무료 한도 안이다.
- 기존 사진은 원본을 한 번 내려받는다.
  - 병 30개, 사진 18장 기준으로 프리뷰 실측 13건 · 380KB였다 (썸네일 9장 + 원본 4장).
  - 이후에는 브라우저 HTTP 캐시를 쓴다.
