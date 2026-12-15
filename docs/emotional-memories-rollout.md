# 기억구슬·하이라이트 운영 적용

두 사람의 기존 Firebase 로그인 세션과 일기의 기존 authorId를 그대로 사용한다. 아래 운영 조회, 규칙 배포, 환경변수 적용은 최종 승인 후 운영자가 진행한다.

## 계정과 과거 기록 확인

1. 각 사용자가 평소 사용하는 기기와 로그인 계정을 확인한다. Firebase Console의 Authentication → Users에서 그 계정의 UID를 확인한다. 익명 계정이면 기존 기기의 현재 로그인 UID와 콘솔 항목을 대조한다. 신원을 독립적으로 확인할 수 없으면 해당 계정 연결을 보류한다. 로그인 방식을 변경하거나 새 계정을 만들 필요가 없다.
2. 각 작성자가 자신의 기록을 확인하고, 운영자가 기존 일기 문서의 authorId 및 diaryId와 대조한다. 각자가 실제로 개봉했다고 확인한 기록만 opened를 true로 서명용 목록에 포함한다. 확인이 부족한 기록은 목록에서 제외하거나 opened를 false로 둔다. 닉네임, authMap, 기존 isWaxBroken만으로 목록을 자동 확정하지 않는다.
3. 저장소 밖의 개인 파일에 아래 구조를 준비한다. 두 경우 모두 식별자는 예시다. 운영자가 관리하는 위치에서만 취급한다.

~~~json
{"projectId":"PROJECT","room":"123456","members":[{"uid":"AUTH_A","authorId":"MEMBER_A"},{"uid":"AUTH_B","authorId":"MEMBER_B"}],"reviewed":[{"diary":"DIARY_ID","authorId":"MEMBER_A","opened":true}]}
~~~

4. 서버 전용 FIREBASE_SERVICE_ACCOUNT_JSON을 사용 가능한 운영자 셸에서 프로젝트 루트를 기준으로 다음을 실행한다. 이 도구는 두 계정의 존재와 방 멤버십, 작성자와 개봉 상태의 일치 여부를 읽기 전용으로 확인한다. 승인된 일기의 저장된 암호문 지문을 계산해 Git 제외 파일에 기록한다. 실제 UID나 키를 채팅, PR, 로그에 붙이지 않는다.

~~~powershell
node scripts/prepare-emotional-binding.mjs C:\private\review.json
~~~

5. 생성된 .env.emotional-binding.local의 EMOTIONAL_MEMORIES_BINDING_JSON 값을 Vercel Production 서버 환경에 등록한다. 암호문이 아니거나 작성자를 확인할 수 없는 기록은 일괄 분석에서 제외한다. 기존 일기 자체는 계속 보존된다. 나중에 기존 기록의 개봉을 독립 확인하면 목록을 다시 생성하고 서버 환경을 갱신한다. 도구는 기존 로컬 출력 파일을 덮어쓰지 않는다.

## 환경과 적용 순서

| 변수 | 적용 위치와 값 |
|---|---|
| FIREBASE_SERVICE_ACCOUNT_JSON | Vercel 서버. 기존 운영 Firebase 프로젝트의 Admin 자격 증명. Firebase Auth 사용자 조회와 Firestore 트랜잭션 권한이 필요하다. |
| EMOTIONAL_MEMORIES_BINDING_JSON | Vercel 서버. 위에서 검토한 두 계정과 과거 일기 지문 목록 |
| GEMINI_API_KEY | 기존 Vercel 서버 키 재사용. 모델 gemini-3.5-flash-lite |
| EMOTIONAL_MEMORIES_ACCESS | 서버에서 true로 설정하면 확인 기록 경로가 동작한다. |
| EMOTIONAL_MEMORIES_ENABLE_AI | 서버에서 true로 설정하면 작성자의 명시적 동의가 있는 분석을 허용한다. |
| NEXT_PUBLIC_SENTENCE_HIGHLIGHTS | 앱 빌드 시 true로 설정하면 하이라이트 사용 |
| NEXT_PUBLIC_COMPLEX_EMOTION_ORBS | 앱 빌드 시 true로 설정하면 감정 분석 설정과 복합 구슬 사용 |

Firebase Emulator 관련 변수 및 개인 테스트 키는 Production 변수에 추가하지 않는다. 먼저 정확한 Firebase 프로젝트를 선택하고 운영 규칙과 이 브랜치 firestore.rules를 대조한다. 콘솔에만 있는 변경은 병합 검토 후 적용한다. 이 파일은 기존 규칙에 emotionalAccess 하위 규칙을 추가한다. 기존 방과 일기 규칙은 유지된다. 승인 후 규칙만 배포하는 명령은 다음과 같다.

~~~powershell
firebase deploy --only firestore:rules --project 실제프로젝트ID
~~~

그다음 Vercel 서버 빌드를 배포한다. 두 사용자가 설정의 ‘새 일기 분석 켜기’ 또는 ‘내 과거 일기 모두 분석’을 직접 선택한다. 일괄 분석은 화면을 열어 둔 동안 순차 실행하고, 중단 시 같은 버튼으로 재개한다. 동일 작성자·동의 세대·본문 버전의 완료 결과는 재사용한다. 한 사용자 기준 하루 최대 100회, 동일 버전은 최대 두 번 시도한다. 서버에서 Google Gemini로 보내는 사용자 자료는 일기 본문이다. Firestore의 emotions/current는 암호화된 파생 데이터이며, 구슬 ID는 기존 diaryId다.

## 권한과 복구

새 전송에서는 기존 앱 트랜잭션이 먼저 일기를 저장한다. 고정한 두 계정, 방 멤버, 문서 생성 시각(2분 이내), 작성자, 암호문·미션 지문을 서버에서 확인한다. 늦은 요청은 거부되고 원래 전송은 유지된다. 장기간 오프라인으로 확인 기록을 놓친 일기는 과거 기록 검토 목록을 통해 복구한다.

수신자가 미션을 마치면 서버가 발급한 해당 일기 전용 도전 식별자로 답 또는 퍼즐 기록을 확인한다. 기존 퍼즐의 ‘도와줘!’ 자동 완성도 지원한다. 서버는 완료 기록 후 3초가 지났고 일기가 실제 개봉 상태인 경우 공유를 허용한다. 물리적으로 화면을 누른 제스처 자체는 서버에서 증명할 수 없다. 기존 보호 수준과 별도로 신규 하위 문서 읽기는 확정 UID, 방 멤버 목록, 작성자와 본문 암호문 일치 여부를 확인한다.

문제 발생 시 서버 분석 플래그를 끄고 Vercel에 반영한다. 신규 읽기까지 즉시 차단하려면 Firebase에서 emotionalAccess 규칙만 제거하고, 다른 배포의 변경을 보존한 채 재배포한다. 클라이언트 플래그도 끄고 앱을 재빌드한다. 계정 교체·연결 해제 시에는 먼저 이 읽기 차단을 적용하고 기존 확인 기록의 UID를 재검토한다. 환경변수만 교체하면 이미 발급된 Firestore 읽기 권한은 철회되지 않는다. 원문이나 구슬 삭제는 롤백에 필요하지 않다.

## 로컬 검증

격리된 Auth·Firestore Emulator에서 다음 명령을 실행한다. 확인 기록은 앱의 실제 전송 함수와 인증된 API 핸들러를 통해 생성된다. 테스트에서 Gemini만 가짜 제공자를 사용한다.

~~~powershell
firebase emulators:exec --only auth,firestore --project demo-warmth-receipts --config firebase.receipts-test.json "node scripts/test-emotional-memories-receipts.mjs"
~~~
