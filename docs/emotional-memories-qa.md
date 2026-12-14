# 온기 문장 하이라이트와 복합 감정 기억구슬 검수 보고

## 프리뷰

가상 커플 지우·하린의 일기로 두 기능을 검수할 수 있다. 편지지 7종, 문장 선택, 색상 및 코멘트 변경, 읽는 사람 전환, 모음집 검색·정렬·월 필터, 가상 원문 수정·삭제, 3D 책 열람을 제공한다. 기억구슬 TEST에는 기존 C3와 A Nebula, B Ribbon, C Living Memory, 16종 감정, 1~4종 조합, 비중, 사진, 분석 상태, 봉인, 5~150개 선택이 있다.

정적 프리뷰는 운영 페이지·API 없이 전용 빌드에서 제공한다. `node scripts/build-emotional-memories-preview.mjs` 후 `node scripts/serve-emotional-memories-preview.mjs`로 로컬에서 연다. 개발 서버는 3198, 정적 프리뷰 서버는 3199를 사용한다. 외부 터널은 정적 프리뷰 서버로만 연결한다. 정적 서버는 프리뷰 HTML과 해당 전용 빌드의 JS·CSS·폰트·전용 매니페스트와 아이콘을 응답하며, 홈·API·다른 프리뷰·개발 오버레이·쓰기 요청은 404를 반환한다. 프리뷰의 원격 요청은 기존 Google Fonts를 불러오는 데 사용된다.

## 자료와 코드 경로

| 영역 | 구현 위치 | 변경 |
| --- | --- | --- |
| 문장 | `src/features/emotional-memories/HighlightedText.tsx`, `highlights.ts` | 원문의 UTF-16 오프셋과 SHA-256 버전, 인용문 및 앞뒤 문맥을 저장한다. 같은 버전은 정확한 범위를 사용하며, 수정본에서 문맥 일치가 동률이면 표시하지 않는다. 네이티브 선택 범위에서 좌표를 읽어 색 도구를 배치한다. |
| 모음집 | `src/preview/emotional-memories/EmotionalMemoriesPreview.tsx` | 참가자 전환, 문장 보관 및 재열람. 가상 데이터는 브라우저 저장소에 저장되며 같은 출처의 탭에 동기화된다. |
| 3D 책 | `src/features/memory-bookshelf/reader/paginate.ts`, `render/pageRender.ts` | 글줄 조판 후 표시 범위를 잘라 동일한 페이지 텍스처에 그린다. 기존 페이지 크기 및 끊김을 유지한다. |
| 구슬 | `src/features/memory-orbs` | C3의 22개 튜닝 값과 ID 기반 시드를 사용한다. 인스턴스 속성 하나에 감정 슬롯 네 개를 전달해 내부 성운과 리본을 렌더링한다. 구슬을 확대한 상태에서도 감정 채널을 갱신할 수 있다. |
| 감정 분석 | `src/features/emotional-memories/emotions.ts`, `analysis.server.ts` | 알려진 감정 ID, 양의 유한 가중치, 중복, 최대 4종과 결과 형식을 검사한다. 낮은 확신은 감정 목록을 비우고 기존 도장 표현을 사용할 수 있다. 서버 어댑터는 본문만 별도 데이터로 전달하고 모델 버전과 토큰 집계만 반환한다. |

구슬에 감정 결과가 없으면 기존 도장 또는 오팔을 사용한다. 수신자가 개봉하지 않은 가상 일기는 구슬 레코드에서 제목·사진·감정 채널을 제거한다. 별도의 구슬 레코드나 원문 수정이 필요하지 않다.

## 봉인과 운영 연결

현재 `firestore.rules`는 방 멤버에게 일기 문서의 읽기를 허용하며 개봉 여부로 읽기를 제한하지 않는다. 일기 업데이트 검증 역시 개봉 필드를 전용 경로에 제한하지 않는다. 따라서 기존 `isWaxBroken`을 새 감정 데이터 공개의 신뢰 가능한 근거로 사용할 수 없다. 새 기능을 운영 일기와 연결하기 전에 서버가 확인한 작성자·수신자 및 개봉 상태가 필요하다. 기존 AES-GCM 경로는 새 저장소에서 암호화 실패 시 평문 저장을 막는 `encryptTextStrict`와 함께 검토해야 한다.

제안 저장 모델은 일기와 분리된 하이라이트 문서 및 감정 문서다. 하이라이트는 소유권·일기 ID·타임스탬프 외 인용문, 문맥, 코멘트와 오프셋을 암호화해 저장한다. Firestore 리스너는 접근이 확인된 일기만 구독하며, 삭제된 일기의 조회를 차단하고 서버 정리 작업을 둔다. 감정 결과에는 `schemaVersion`, `status`, `source`, `modelVersion`, `contentVersion`, 작성자 동의 버전과 시각을 저장하고, 개봉 전에는 작성자만 읽는다. 버전 키를 기준으로 내구성 있는 작업에서 원자적으로 중복 실행을 막고, 제한 횟수만 재시도한다. 과거 일기 분석은 작성자가 선택한 레코드만 대상으로 비용과 대상 수를 먼저 표시한 뒤 시작하며 대기 작업을 중단·재개할 수 있도록 한다.

현재 산출물은 가상 데이터 프리뷰다. Firebase 저장·실시간 공유·코멘트 암호화와 접근 제어, 운영 서재·일기 화면 연결, 지속성 있는 동의·분석 큐, 과거 일기 선택·중단·재개, 작성자 전용 감정 편집, 열린 3D 책에서 변경된 페이지만 무효화하는 처리는 남아 있다. 공유 UI와 브라우저 저장소를 사용한 프리뷰이며 동기화 충돌은 검증하지 않았다. 프리뷰의 두 스위치는 독립적으로 UI를 숨긴다. 운영 연결 시 예정 환경 변수는 `NEXT_PUBLIC_SENTENCE_HIGHLIGHTS`, `NEXT_PUBLIC_COMPLEX_EMOTION_ORBS`다. 두 변수를 각각 기본 꺼짐으로 두고, 서버 측 접근 제어를 도입한 후 기능별로 활성화한다. 운영 롤백은 해당 플래그를 내려 재배포하고 서버 분석 작업의 신규 접수를 멈추는 방식으로 설계한다. 이번 작업에서는 운영 Firebase, 운영 보안 규칙, 배포와 main 병합을 수행하지 않았다.

## 분석 비용

기존 온기 API와 같은 `gemini-3.5-flash-lite`를 후보로 사용한다. Gemini 유료 Standard 요금은 100만 토큰당 입력 USD 0.30, 출력과 추론 USD 2.50이다. 일기 1건당 입력 1,500토큰과 출력·추론 220토큰이라면 약 USD 0.001, 1,000건은 약 USD 1이다. 토큰 수는 예시이며 실제 Gemini 호출과 비용은 0이다. 어댑터 응답 형식 검증은 모의 모델 응답으로 수행했다. [Gemini API 가격표](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite)

## QA 자료

스크린샷은 `.preview-shots/emotional-memories`에 저장된다. `paper-*.png`는 편지지별 비교, `archive.png`는 모음집, `book.png`는 3D 페이지, `orb-c3.png`와 `orb-nebula.png`, `orb-ribbon.png`, `orb-living.png`는 같은 가상 일기에서의 비교이며 `orb-detail.png`는 확대 상태다.

| 검수 영역 | 스크린샷 |
| --- | --- |
| 편지지 | [아이보리](../.preview-shots/emotional-memories/paper-IVORY.png) · [크라프트](../.preview-shots/emotional-memories/paper-KRAFT.png) · [원고지](../.preview-shots/emotional-memories/paper-GRID.png) · [에어메일](../.preview-shots/emotional-memories/paper-AIRMAIL.png) · [별밤](../.preview-shots/emotional-memories/paper-MIDNIGHT.png) · [벚꽃](../.preview-shots/emotional-memories/paper-CHERRY.png) · [세이지](../.preview-shots/emotional-memories/paper-SAGE.png) |
| 모음집 및 책 페이지 | [모음집](../.preview-shots/emotional-memories/archive.png) · [3D 책](../.preview-shots/emotional-memories/book.png) |
| 구슬 외관 | [C3](../.preview-shots/emotional-memories/orb-c3.png) · [A](../.preview-shots/emotional-memories/orb-nebula.png) · [B](../.preview-shots/emotional-memories/orb-ribbon.png) · [C](../.preview-shots/emotional-memories/orb-living.png) · [확대](../.preview-shots/emotional-memories/orb-detail.png) |
| 감정별 예시 | [행복 + 사랑](../.preview-shots/emotional-memories/emotions-01.png) · [행복 + 슬픔](../.preview-shots/emotional-memories/emotions-05.png) · [안도](../.preview-shots/emotional-memories/emotions-26.png) · [봉인](../.preview-shots/emotional-memories/orb-state-sealed.png) |

사진을 끈 상태에서 단일 감정 16종과 복합 조합 14종을 캡처했다. 분석 대기·실패·봉인 상태도 별도로 캡처했으며, 사진을 켠 상태에서 C3/A/B/C와 확대 보기를 확인했다.

- 새 로직 테스트는 UTF-16 및 이모지 경계, 문맥 복원, 모호한 앵커 차단, 가중치 검증, 모의 Gemini 응답, 봉인 마스킹, 여러 쪽 표시와 페이지 분할 보존을 통과했다.
- 기존 3D 책 조판 테스트는 35/35 통과했다. 기억구슬 로직은 52/52 재실행 통과했다. 첫 실행에서 365개 흔들기 겹침이 7.1%로 기준 6%를 넘겼다. 같은 시간에 반복해도 흔들기 시드가 바뀔 수 있으며 기반 커밋에서는 3.1%, 작업 트리 재실행에서는 3.8%가 나왔다. 물리 코드는 변경하지 않았다.
- 데스크톱 Chrome SwiftShader의 모바일 뷰포트에서 테스트했다. 실제 iPhone Safari/PWA의 네이티브 텍스트 선택, 스크롤과 길게 누르기의 충돌, GPU 성능·텍스처 메모리·반복 진입 누수는 미검증이다.
- 브랜치는 `feature/emotional-memories`, 시작점은 최신 `origin/main`의 `8885dd7`이다. 별도 worktree에서 작업했다.


### 성능 비교

430×885 Chrome SwiftShader에서 사진 포함, 같은 장면·시드로 각 설정을 짧게 샘플링했다. 이 환경에서는 브라우저 CPU가 WebGL을 에뮬레이션하므로 수치를 기기 성능으로 해석할 수 없다. 프레임 편차가 크며 30개 이상에서 두 방식 모두 느렸다.

| 구슬 수 | 기존 C3 FPS / 프레임 시간 | Living Memory FPS / 프레임 시간 |
| ---: | ---: | ---: |
| 5 | 19 / 52.0 ms | 22 / 44.9 ms |
| 30 | 4 / 249.0 ms | 6 / 156.6 ms |
| 60 | 6 / 155.6 ms | 5 / 182.7 ms |
| 120 | 5 / 214.2 ms | 4 / 235.7 ms |

비교 샘플의 드로콜은 9회였다. 병 진입 첫 프레임은 약 2.66초였고 텍스처는 7~8개였다. GPU 시간, JS heap, 텍스처 바이트, 선택 지연, 재진입 메모리는 이번 샘플에서 수집하지 않았다.
