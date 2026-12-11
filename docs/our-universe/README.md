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
node scripts/test-our-universe-phase2.mjs     # Phase 2: 30단계 실제 터치 조작 · 흔들림 · 카메라 가림 · 상자 포함/동행 · 지속 공간
                                              #   (DESIGNS=A,B,C · FROM/TO · PART=stages,case,space)
node scripts/capture-our-universe.mjs         # 모바일 화면 캡처 (전/후 비교용)
node scripts/gen-our-universe-spec.mjs        # ASSEMBLY_SPEC.md 재생성

# 모델 재생성 (Blender 5.x, 백그라운드)
blender -b --factory-startup -P blender/our-universe/build.py -- --design B --export --validate --render
blender -b --factory-startup -P blender/our-universe/env_assets.py -- --render        # 기지·로버·깃발·암석·케이스 등
python blender/our-universe/textures.py <Solar System Scope 원본 폴더>                 # 행성·하늘 텍스처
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
| 행성 표면 · 구름 · 밤 조명 · 토성 고리 · 은하수 | [Solar System Scope](https://www.solarsystemscope.com/textures/) 2K/8K 맵 — **CC BY 4.0** | `blender/our-universe/textures.py` 로 톤 보정·축소 → `public/our-universe/space/*_{hi,mobile}.webp`. 앱 '지나온 장소' 화면에 출처 표기 |
| 365편 새 행성 · 달 레골리스 · 화성 모래 (알베도+노멀) | `textures.py` 절차적 생성 (자체 제작) | 타일링 |
| 하늘 셰이더 (별 반짝임 · 대기 · 태양 원반) · 행성 셰이더 (낮밤 경계 · 대기 림 · 바다 반사 · 고리 그림자) | 셰이더 코드 (자체 제작) | |
| 달 기지 · 화성 기지 · 6륜 로버 · 깃발 · 위성 · 새 행성 기지 · 암석 · 운반 케이스 키트 | `blender/our-universe/env_assets.py` 절차적 모델링 (자체 제작) | `public/our-universe/models/env-*-{hi,mobile}.glb` |
| 사운드 약 45종 | WebAudio 실시간 합성 (자체 제작) | 음원 파일·저작권 표기 불필요 |
| 디자인 썸네일 | Blender 렌더 (`public/our-universe/designs/*.webp`) | 자체 제작 |
| 라이브러리 | three (MIT), meshoptimizer 디코더 (MIT, three 포함) | 기존 의존성 |

유료 API·유료 에셋 사용 없음.

## 6. 모델 용량

| 파일 | 크기 |
|---|---|
| 격납고 hi / mobile | 약 1.3 MB / 1.2 MB (Phase 3: 배관·환기 그릴·용접기·케이블 릴 추가) |
| 우주선 1종 hi (4청크 합) | A 약 3.7 MB · B 약 2.3 MB · C 약 1.8 MB |
| 우주선 1종 mobile | A 약 2.1 MB · B 약 1.5 MB · C 약 1.3 MB |

| 환경 모델 mobile (케이스·암석·달 기지·깃발·화성 기지·로버·위성·새 행성) | 46 · 30 · 262 · 39 · 449 · 231 · 51 · 87 KB |
| 우주 텍스처 (하늘·행성·지면) | mobile 합 약 1.1 MB · hi 합 약 4.0 MB |

첫 화면은 현재 단계에 필요한 청크만 받고, 나머지는 유휴 시간에 미리 받습니다.
환경 모델·텍스처는 그 장소에 있을 때만 받고, 장소를 떠나면 해제합니다.

## 7. Phase 2 — 카메라 · 운반 · 흔들림 · 지속 공간

| 주제 | 구현 | 위치 |
|---|---|---|
| 가림 회피 카메라 | 격납고 장애물(모니터·기둥·작업대·랙·로봇팔 실시간 링크)을 캡슐/원기둥 근사로 두고, 피사체 상자 15점 가림률을 방위·고도·거리 후보로 탐색. 경로 중간도 표본 검사. 안 되면 마지막 수단으로 반투명 처리 후 복원 | `engine/camera.ts` |
| UI 안전 영역 프레이밍 | 상·하단 UI 높이를 재서 `setViewOffset` 으로 주점 이동, 피사체 상자가 남은 영역에 들어오는 거리 계산 | `core.ts` `world.ts` |
| 자동 연출 ↔ 사용자 조작 분리 | 연출 중 OrbitControls 비활성, 손가락이 닿아 있는 동안 재구도 금지 | `core.ts` `world.ts` |
| 운반 케이스 | 부품 경계 상자로 24개 직각 자세 중 가장 납작한 자세 선택 → 소형/장형/대형 장비 케이스, 실제 크기 유지(축소 없음). 금속 프레임·순차 잠금 래치·라벨·폼 | `engine/case.ts` |
| 상자와 부품의 부모 관계 | 포장 시 부품을 케이스 `cargo` 에 attach → 케이스가 움직이면 함께 이동. 개봉 시 호이스트 캐리어로 꺼내 실제 부품을 조립 시작점으로 인계 | `assembly.ts` |
| 흔들림 원인 제거 | 리사이즈 때 FOV 초기화 · DPR 진동 · 포인터 원시 입력 직결 · 프레임 순서(팔↔부품) · 61Hz 카메라 흔들기 · 10Hz 결합 진동 · 드래그 화면 매핑이 부품 이동 중 바뀜 · 경계 상자 계산의 오래된 월드 행렬 | `core.ts` `gestures.ts` `hangar.ts` `assembly.ts` |
| 지속 공간 | 발사 후 기본 화면 = 진행도에 맞는 장소 (지구 궤도 → … → 새 행성). 새로고침 복원, 실제 시간으로 진행 안 함, 지나온 장소 재방문 후 현재 위치 복귀, 미획득 자산 비표시 | `engine/spaceview.ts` |


## 8. Phase 3 — 외부 QA(피클) 반영

| 주제 | 원인 → 수정 | 위치 |
|---|---|---|
| 케이스 내부가 '통짜'로 보임 | 금속 띠가 내부 전체를 덮는 꽉 찬 상자였다 → 4면 링. 폼(플럭·에그크레이트)·포켓 그늘·조립 안내 카드·그물·스트랩·볼트 파우치·공구 말이 | `engine/case.ts` |
| 발사 시네마틱 좌석·팔걸이 초근접 | 대상이 격납고 밖일 때 벽 클램프가 카메라를 대상 위로 접었다 → 클램프 조건 수정, 컷+프레임 대기로 선체 관통 제거, 순서: 엔진→날개→착륙 장치→조종석→계기판→엠블럼→전신 감상 | `engine/camera.ts` `engine/launch.ts` |
| 달 착륙·기지 건설 지면 암전 | 격납고 안개(14~34m)가 탐험 장면에 남아 있었다 → 장소 진입 시 안개 초기화 | `engine/spaceview.ts` |
| 비행 중 착륙장치 전개 | `world.show()` 가 fold 를 1로 되돌린 뒤 장소 자세를 다시 적용하지 않았다 → `SpaceView.applyRest()` | `spaceview.ts` `world.ts` |
| 로버 미노출 | 원형 경로가 보관 창고·에어록을 관통하고 세로 화면 밖 → 패드 뒤 빈 구역 왕복 슬롯 | `spaceview.ts` |
| 소행성 검은 실루엣 · 화성 청회색 조명 | 바위 알베도 상향 + 반구광 보강 / 화성 키광·반구광을 따뜻하게 | `spaceview.ts` |
| 지면 단조로움 | 저폴리 바위·자갈 인스턴스 산포(패드·기지 구역 제외) | `spaceview.ts` |
| 250 빈 별밭 | 헬리오포즈 껍질(프레넬·오로라 띠·통과 섬광) + 태양풍 입자 | `spaceview.ts` `launch.ts` |
| 365 디오라마 | 지평선 위 고리 거대행성 · 무광 세라믹 돔 · 낮은 기본 앵글 | `spaceview.ts` |
| 관측·사진 리플레이 피사체 이탈 | 피사체(행성/태양) 방향을 계산해 우주선 위·아래로 세로 배치 | `launch.ts` |
| 기지 건설 카메라가 모듈 속으로 | 이미 세운 모듈·우주선 상자와 시선 교차 검사로 방위 선택 | `launch.ts` |
| 용접 '직선 2개' | 두 팔의 빔이 동시에 남아 있었다 → 쉬는 팔 빔 끄기 | `assembly.ts` |
| 홀로그램 과노출 · 탱크 디스코볼 · 엠블럼 계단 · 유리 부재감 | HDR 상한 1.6 / 탱크 새틴 금속 / 데칼 1024px / 유리 프레넬 알파 | `materials.ts` `ship.ts` |
| 18단계 좌석이 계기판 가림 · 흰 판 | 3/4 구도에서 어깨 너머로 보간하는 경로가 계기판 덮개를 관통 → 컷 후 천천히 밀기 (A·B·C 확인) | `assembly.ts` |
| 발사 조종석·계기판 컷이 아이보리 벽 (A·C) | 궤도 컨트롤 최소거리 2.2m 가 트윈 뒤 카메라를 노즈콘 안으로 밀어냄 → 실내 컷 동안 0.3m, C는 노즈 센서 하우징을 피해 눈높이 데크+1.15m | `launch.ts` |
| 화성 기지 에어록이 떠 보임 | 에어록 받침대·문턱 판 추가 후 GLB 재출력 (mobile 40,572 삼각형) | `blender/our-universe/env_assets.py` |

성능 (헤드리스 Chrome, 393×852 DPR2 기준 실측): mid 등급(아이폰 기본) 격납고 30단계 약 24만 삼각형·262 드로콜, 탐험 장면 16~24만 삼각형·170~225 드로콜.
