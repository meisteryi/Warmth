# 우리의 우주 — 개발 노트 (프리뷰 단계)

> 상태: **가상 데이터 기반 프리뷰 전용.** 운영 Firebase·실제 데이터·운영 배포와 연결되어 있지 않습니다.
> 운영 연동은 사용자 승인 후 별도 작업으로 진행합니다. 이 문서의 Firestore 구조와 보안 규칙은 **제안(초안)** 이며 `firestore.rules` 에는 아직 반영하지 않았습니다.

## 1. 구성

| 위치 | 내용 |
|---|---|
| `src/features/our-universe/stages.ts` | 30단계 정의, 디자인 A/B/C (B 기본·추천) |
| `src/features/our-universe/assemblySpec.ts` | 30단계 조립 명세 (조작 · 연출 · 사운드 · 햅틱 · 작동 테스트) — 단일 진실 원천 |
| `src/features/our-universe/progress.ts` | 진행 규칙 (기준점, 신규 교환일기만 인정, 개봉 해제, 순서 조립, 개인별 감상, 발사, 탐험, 봉인 보호) |
| `src/features/our-universe/journey.ts` | 31~365+ 탐험 이벤트, 목적지, 우주 지도 |
| `src/features/our-universe/customization.ts` | 꾸미기 (유료 재화·뽑기 없음) |
| `src/preview/our-universe/engine/*` | three.js 엔진: 격납고, 우주선, 제스처, 30단계 연출 감독, 사운드 합성, 햅틱, 발사·탐험 |
| `src/preview/our-universe/OurUniverseApp.tsx` | 프리뷰 앱 (가상 커플 지우·하린, TEST 패널) |
| `src/app/preview/our-universe/page.preview.tsx` | 라우트 `/preview/our-universe/` — 개발 서버 또는 `WARMTH_ENABLE_PREVIEW=true` 빌드에서만 존재 |
| `blender/our-universe/*.py` | Blender 자동화 (모델링 · 재질 · 렌더 · 검증 · GLB 내보내기). 사용자가 Blender 를 직접 조작할 필요 없음 |
| `docs/our-universe/ASSEMBLY_SPEC.md` | 30단계 명세 문서 (자동 생성) |

## 2. 실행 · 검증

```bash
# 개발 서버 (운영 Firebase 와 연결된 :3000 은 사용하지 않음)
npx next dev -p 3417            # → http://localhost:3417/preview/our-universe/

node scripts/test-our-universe-logic.mjs      # 진행 규칙 · 30단계 명세 고유성 (46항목)
node scripts/test-our-universe-stages.mjs     # 30단계 연출 런타임 (DESIGN=A|B|C, SKIP=1)
node scripts/test-our-universe-preview.mjs    # 브라우저: 외부 요청 0건 · 터치 결합 · 분해도 원위치 · 발사/탐험 · 메모리
node scripts/gen-our-universe-spec.mjs        # ASSEMBLY_SPEC.md 재생성

# 모델 재생성 (Blender 5.x, 백그라운드)
blender -b --factory-startup -P blender/our-universe/build.py -- --design B --export --validate --render
```

### 외부(아이폰) 임시 프리뷰

`scripts/our-universe-preview-proxy.mjs` 는 허용 목록 프록시입니다. 다음만 통과시키고 나머지는 모두 404 입니다.

- `/preview/our-universe/`, `/our-universe/**`(모델·썸네일), `/_next/static/**`, 파비콘·매니페스트
- 차단: `/api/**`(운영 API), 다른 프리뷰 경로, 앱 본 화면, 웹소켓, GET/HEAD 외 메서드, 쿠키·인증 헤더

```bash
WARMTH_ENABLE_PREVIEW=true WARMTH_DIST_DIR=.next-ou npx next build   # .next 를 건드리지 않음
WARMTH_ENABLE_PREVIEW=true WARMTH_DIST_DIR=.next-ou npx next start -p 3419
node scripts/our-universe-preview-proxy.mjs 3418 3419
cloudflared tunnel --url http://127.0.0.1:3418                       # 임시 주소, 종료하면 사라짐
```

## 3. 진행 규칙 요약

- "시작하기" 시점의 기존 일기 ID 전부를 **기준점**으로 고정 → 이전 일기(예: 72개)는 제외.
- 인정: 시작 이후 작성·봉인된 **교환일기**만. 감사일기·오늘의 질문 제외. 같은 diaryId 는 한 번만 (수정·재저장 중복 없음).
- 봉인 → 작성자는 부품 제작·포장 연출. 상대가 **개봉하면 해제** → 받는 사람은 언박싱 연출.
- 조립은 두 사람 누구나, 순서대로. 조립 상태는 공유, **감상 여부는 개인별** — 상대가 조립한 단계는 다시 보기로 감상.
- 쓰지 않은 날의 불이익 없음 (시간이 아니라 일기 수 기준).
- 30단계 완성 → 두 사람 모두 "발사 준비 완료" → 발사 13비트 연출 (각자 한 번씩 감상).
- 31번째 일기부터 탐험 이벤트 (달 착륙·기지, 화성 기지, 소행성대, 토성 고리, …, 365 새 행성 이름 짓기).
- 부품 카드: 봉인된 상대 일기의 제목·내용·사진은 **절대 노출하지 않음** (`partMemory`).

## 4. Firestore 구조 (제안 · 미적용)

```
rooms/{roomCode}/universe/state            # 단일 공유 문서 (UniverseState)
  version: 1
  members: [uidA, uidB]
  startedAt, startedBy
  baseline: { count, hash }                # 기존 일기 ID 목록 대신 개수 + 정렬된 ID 해시 (문서 크기 제한 대비)
  credits: [{ diaryId, index, authorId, sealedAt, unlockedAt, assembledAt, assembledBy }]   # 30개 + 탐험분
  launch: { ready: {uid: ts|null}, launchedAt, viewed: {uid: bool} }
  design: 'A'|'B'|'C', custom: {...}, planetName, rev

rooms/{roomCode}/universe/state/viewed/{uid}    # 개인별 감상 상태 (상대 문서는 수정 불가)
  flags: { [index]: { crafted, unboxed, assembled, journey } }
```

- **부품 획득(credit)은 클라이언트가 임의로 만들지 않는다**: 교환일기 봉인 트랜잭션 안에서 `onDiarySealed` 와 같은 규칙으로 추가하고, 규칙은 `diaries/{diaryId}` 가 실제로 존재·봉인·교환일기·기준점 이후인지 `get()` 으로 확인한다.
- 해제(`unlockedAt`)는 기존 실링왁스 개봉 업데이트와 같은 트랜잭션에서만 설정 (작성자 본인 개봉 무시).
- 조립은 `rev` 낙관적 잠금 트랜잭션 (두 사람이 동시에 눌러도 한 번만 기록).
- 기존 `diaries` 문서·규칙은 **수정하지 않음**. 우주 상태는 별도 하위 컬렉션이라 기존 책장·감사일기·오늘의 질문·기억구슬·실링왁스와 독립.

### 보안 규칙 초안 (미적용)

```
match /rooms/{roomCode}/universe/{docId} {
  allow read: if isValidRoomCode(roomCode);
  allow create: if isValidRoomCode(roomCode) && docId == 'state'
                && request.resource.data.version == 1
                && request.resource.data.credits.size() == 0;
  allow update: if isValidRoomCode(roomCode) && docId == 'state'
                && request.resource.data.rev == resource.data.rev + 1
                && request.resource.data.members == resource.data.members
                && request.resource.data.startedAt == (resource.data.startedAt == null ? request.resource.data.startedAt : resource.data.startedAt)
                && request.resource.data.credits.size() >= resource.data.credits.size()
                && request.resource.data.credits.size() <= resource.data.credits.size() + 1;
  allow delete: if false;

  match /viewed/{uid} {
    allow read: if isValidRoomCode(roomCode);
    allow write: if isValidRoomCode(roomCode) && uid.size() <= 100;
  }
}
```

> 현재 앱은 Firebase Auth 없이 방 코드 기반이므로 "본인만 자기 감상 문서 수정" 같은 주체 검증은 앱 계층의 한계가 있습니다 (`docs/integration/SECURITY.md` 와 같은 전제). 인증 도입 시 `request.auth.uid` 로 강화합니다.

## 5. 에셋 · 라이선스

| 종류 | 출처 | 비고 |
|---|---|---|
| 우주선 3종 · 격납고 3D 모델 | `blender/our-universe/*.py` 로 절차적 생성 (자체 제작) | GLB + meshopt 압축, 품질 hi/mobile × 청크 4개 |
| 재질 · 브러시드 결 · 태양전지 셀 · 연료 흐름 | 셰이더 코드 (텍스처 없음) | 텍스처 메모리 0 |
| 우주 하늘 · 행성 · 고리 · 별 | 절차적 셰이더 | 외부 이미지 없음 |
| 사운드 약 45종 | WebAudio 실시간 합성 (자체 제작) | 음원 파일·저작권 표기 불필요 |
| 디자인 썸네일 | Blender 렌더 (`public/our-universe/designs/*.webp`) | 자체 제작 |
| 라이브러리 | three (MIT), meshoptimizer 디코더 (MIT, three 포함) | 기존 의존성 |

유료 API·유료 에셋 사용 없음.

## 6. 모델 용량

| 파일 | 크기 |
|---|---|
| 격납고 hi / mobile | 약 1.0 MB / 0.9 MB |
| 우주선 1종 hi (4청크 합) | A 약 3.2 MB · B 약 1.8 MB · C 약 1.5 MB |
| 우주선 1종 mobile | A 약 1.8 MB · B 약 1.1 MB · C 약 1.1 MB |

첫 화면은 현재 단계에 필요한 청크만 받고, 나머지는 유휴 시간에 미리 받습니다.
