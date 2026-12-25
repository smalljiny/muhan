# Implementation Plan: google-login

## Overview

검증의 강화와 부팅 점검(Story 1) → 세 HTTP 라우트(Story 2) → 클라이언트의 세션 게이트와 로그아웃(Story 3) → 구글 로그인 화면과 안내 문서(Story 4) 순서로 나눈다. Story 3까지는 개발용 로그인만으로 모두 확인할 수 있다. 기준 문서(`docs/specs`)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/google-login/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #208 (병합하면 닫는다). #89는 같은 구현이 채우며 병합한 뒤 따로 닫는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/google-login/`에 둔다. 실제 자격증명은 쓰지 않는다. 서비스 계정 키, 토큰, 쿠키 값을 코드, 테스트, 기록에 넣지 않는다.

### P-B develop 병합

Story 경계마다 `git fetch origin`과 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한 뒤 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port legacy packages/server/src/repo packages/server/src/ops packages/shared/src/protocol/version.ts packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts docker-compose.yml
```

예외는 `packages/server/src/repo/accountRepository.ts`의 주석 하나뿐이다. `setStatus`의 "연결 게이트가 보지 않는다"는 설명이 Story 1에서 틀린 말이 되므로 그 주석만 고친다. 의존성은 Story 4에서 클라이언트에 `firebase` 하나만 더하고, `pnpm-lock.yaml`은 그때만 바뀐다.

### P-T 기존 테스트에서 고쳐도 되는 곳

| 파일 | 고칠 것 | Story |
|---|---|---|
| `packages/server/src/auth/sessionAuthAssembly.integration.test.ts` | 설정과 의존의 새 필드, 실 로그인 경로의 필수 설정 | 1, 2 |
| `packages/server/src/auth/firebaseSessionAuthAdapter.test.ts`, `packages/server/src/ws/sessionAuthFlow.integration.test.ts` | 검증이 던질 때 모두 `null`이던 단언을 오류 구분에 맞춤 | 1 |
| `packages/server/src/config/env.test.ts` | 새 환경 변수 | 1 |
| `packages/server/src/auth/devLoginRoute.test.ts` | 쿠키 속성을 함께 쓰게 옮긴 이름 | 2 |
| `packages/client/e2e/fakeGameServer.ts`, `packages/client/e2e/textSize.spec.ts` | `GET /auth/session`을 로그인한 것으로 답함 | 3 |
| `packages/client/src/components/Header.test.tsx`, `packages/client/src/App.narrow.test.tsx`, `packages/client/src/App.optionsButton.test.tsx`, `packages/client/e2e/layout.spec.ts`, `packages/client/e2e/tightScreens.spec.ts` | 버튼 목록에 `로그아웃` | 3 |

그 밖의 새 사례는 새 테스트 파일에 둔다. `App`의 로그아웃 속성은 선택으로 두어 `App.*.test.tsx`를 고치지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, P-F의 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름, 단언, 원인을 보고한다. 컴파일만 깨지고 이 토픽의 새 필드 한 줄로 풀리는 테스트 도우미는 그 한 줄만 고치고 로컬 기록에 남긴다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다. Story 3과 4는 `fakeGameServer.ts`를 쓰는 브라우저 테스트도 로컬에서 exit 0이다. compose 스택이 필요한 스펙은 DB를 초기화하므로 로컬에서 돌리지 않고 PR의 CI에서 확인한다. 실행 전에 5173 포트를 다른 작업이 쓰고 있지 않은지 본다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`와 `git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 취소된 세션과 정지된 계정을 거부하고 부팅에서 설정을 본다

- **Type**: tdd
- **Goal**: 스펙 §3.2의 검증과 §3.3의 부팅 점검을 넣는다(G4, G5).
- **Tasks**:
  - [x] T1.1 — Write failing tests for error sorting, banned accounts, and boot checks
  - [x] T1.2 — Check revocation and sort verification failures into null or throw
    - 오류 코드를 나누는 함수는 firebase-admin을 부르지 않는 새 파일에 두어 단위 테스트한다. `firebaseVerifier.ts`는 커버리지에서 빠지므로 연결만 남긴다.
  - [x] T1.3 — Reject banned accounts on every validation
    - 업서트의 중복 방지 캐시와 떼어 놓는다.
  - [x] T1.4 — Initialize with default credentials and fail fast on bad settings
    - `FIREBASE_WEB_API_KEY`와 `FIREBASE_AUTH_DOMAIN`을 환경 스키마에 선택 값으로 더하고, 실 로그인 조립에서 필수로 본다. 접근 토큰 확인은 주입받은 함수로 부른다.
- **Completion Criteria**:
  - [x] P-V 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 무효, 만료, 취소, 중지, 삭제의 오류 코드마다 `null`이고, 네트워크 오류와 코드 없는 오류는 던진다는 단언이 있다
  - [x] 검증이 던지면 `/game` 업그레이드가 401이 아니라 500이고, 다음 접속은 성공한다는 단언이 있다
  - [x] 한 번 들어왔던 계정을 `banned`로 바꾸면 같은 어댑터의 다음 검증이 `null`이라는 단언이 있다
  - [x] 실 로그인 경로에서 설정 셋이 하나씩 빠질 때, 접근 토큰을 받지 못할 때, 에뮬레이터 변수가 있을 때 조립이 실패한다는 단언이 있다
  - [x] 개발용 경로는 새 설정과 자격증명 없이 조립되고 접근 토큰 확인을 부르지 않는다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 2e8c289504702e0f6e755afd35c233e0478e2689
- **Commit**: `feat(server): 취소된 세션과 정지된 계정의 접속을 거부한다`
  ```
  Refs #208, #89
  ```

### [x] Story 2: 세션 쿠키를 발급하고 지우는 라우트

- **Type**: tdd
- **Goal**: 스펙 §3.1의 세 라우트를 넣는다(G2, G3, G4).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the three session routes
  - [x] T2.2 — Add the request and response schemas to shared
  - [x] T2.3 — Share the origin check with the game socket gate
  - [x] T2.4 — Add the session issuer seam and its Firebase implementation
  - [x] T2.5 — Add the three routes with the per-account issue limit
    - 제한은 주입한 시계로 세는 순수 모듈로 둔다. 1분이 지난 계정의 기록은 지워 기억이 끝없이 늘지 않게 한다.
- **Completion Criteria**:
  - [x] P-V 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 스펙 §3.1 표의 L1~L8마다 앞의 조건을 모두 통과한 입력으로 상태 코드와 본문을 보는 단언이 있다
  - [x] ID 토큰 검증이 취소까지 보고, 취소, 중지, 삭제는 401 `invalid_token`, 그 밖의 오류는 500이라는 단언이 있다
  - [x] 발급한 쿠키의 속성 여섯이 스펙과 같고, 그 쿠키로 `/game` 업그레이드가 통과한다는 단언이 있다
  - [x] `DELETE`가 쿠키가 없을 때와 무효일 때도 204이고, 개발용과 실 로그인의 삭제 쿠키 속성이 스펙과 같다는 단언이 있다
  - [x] `GET`이 쿠키가 없거나 무효면 `authenticated: false`, 유효하면 `true`를 주고, 검증이 던지면 500이라는 단언이 있다
  - [x] 개발용 서버에서 `POST`가 404이고 `GET`의 `login`이 `{ kind: 'dev' }`라는 단언이 있다
  - [x] 세 라우트의 응답에 `Cache-Control: no-store`가 있고, 로그에 ID 토큰과 쿠키 값이 없다는 단언이 있다
  - [x] 발급 제한이 11번째를 막고 1분 뒤 풀리며, 다른 계정에 영향이 없고, 지난 기록을 지운다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 588f5fd23710a3daadee90374e2ec7f2ac61461b
- **Commit**: `feat(server): 구글 로그인의 세션 쿠키를 발급하고 지운다`
  ```
  Refs #208
  ```

### [x] Story 3: 세션을 묻고 게임을 붙이며 로그아웃한다

- **Type**: tdd
- **Goal**: 스펙 §3.4의 게이트, 개발용 로그인 버튼, 로그아웃을 넣는다(G1의 새로고침, G2, G5).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the session gate and logout
  - [x] T3.2 — Add the session gate above the app and the dev login button
    - `main.tsx`는 게이트를 붙인다. `/auth/session`은 `/dev/login`처럼 Vite 프록시에 더한다. 화면은 `DESIGN.md`와 `tokens.css`를 따른다.
  - [x] T3.3 — Add the logout button to the header and the narrow button row
  - [x] T3.4 — Ask for the session again when the socket never opened
  - [x] T3.5 — Answer the session request in the fake game server
- **Completion Criteria**:
  - [x] P-V 명령과 브라우저 테스트가 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 스펙 §3.4 상태 표의 다섯 행마다(구글 행은 버튼이 있는지까지) 단언이 있고, 로그인하기 전에는 소켓을 만들지 않는다는 단언이 있다
  - [x] `/auth/session`의 응답이 스키마에 맞지 않으면 묻지 못한 것으로 본다는 단언이 있다
  - [x] 로그아웃하면 소켓이 닫히고, 다시 로그인했을 때 앞의 로그, 밀려난 대화, 명령 기록이 없다는 단언이 있다
  - [x] 로그아웃 요청이 실패하면 게임이 그대로이고 스펙의 문구가 나온다는 단언이 있다
  - [x] 소켓이 열린 적 없이 닫힐 때만 세션을 다시 묻고, 열렸다가 끊기면 묻지 않는다는 단언이 있다
  - [x] 다시 물은 결과가 로그인 안 함이면 로그인 화면으로, 로그인함이거나 실패면 `끊김`에 머문다는 단언이 있다
  - [x] StrictMode의 이중 마운트에서도 화면이 멈추지 않는다는 단언이 있다
  - [x] 새 브라우저 테스트가 가짜 게임 서버와 가짜 `/auth/session` 위에서 개발용 로그인 → 입장 → 새로고침 → 로그아웃 → 로그인 화면을 잇고, 너비 360px에서 `로그아웃`이 가로로 넘치지 않고 눌린다
  - [x] P-F·P-L·P-T 통과
- **Done**: 9159bb37ac2d3a3c3fe65830b1fb0f873ab12460
- **Commit**: `feat(client): 로그인 여부를 먼저 묻고 로그아웃할 수 있게 한다`
  ```
  Refs #208
  ```

### [ ] Story 4: 구글로 로그인한다

- **Type**: tdd
- **Goal**: 스펙 §3.4의 구글 로그인과 실 로그인의 설정 안내를 넣는다(G1).
- **Tasks**:
  - [ ] T4.1 — Write failing tests for the Google login screen
  - [ ] T4.2 — Wrap the Firebase web SDK in one lazily loaded module
    - `firebase`를 import하는 파일은 이 하나다. SDK를 부르는 줄만 두고 판정은 밖에 둔다.
  - [ ] T4.3 — Sign in with the popup and exchange the token for the cookie
  - [ ] T4.4 — Describe the Firebase setup and the manual check in the README
- **Completion Criteria**:
  - [ ] P-V 명령과 브라우저 테스트가 모두 exit 0
  - [ ] T4.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] SDK를 다 불러오기 전에는 버튼이 꺼져 있고, 불러오지 못하면 스펙의 `그 밖` 문구가 나오며 다시 시도할 수 있다는 단언이 있다
  - [ ] 로그인이 되면 토큰을 보내고, 204 뒤에 Firebase에서 로그아웃하고, 세션을 다시 물어 게임을 붙인다는 단언이 있다
  - [ ] 팝업을 닫으면 문구가 없고, 스펙 문구 표의 네 행마다 `role="alert"`의 글을 보는 단언이 있다
  - [ ] 로그인하는 동안 버튼을 다시 눌러도 요청이 하나라는 단언이 있다
  - [ ] 상태를 메모리에만 두는 설정으로 SDK를 만들고, 개발용 로그인에서는 SDK를 불러오지 않는다는 단언이 있다
  - [ ] 빌드 산출물에서 Firebase SDK가 첫 화면의 청크와 다른 파일에 있다(로컬 기록에 파일 이름을 남긴다)
  - [ ] README에 콘솔에서 할 일 넷, 환경 변수 넷(`GOOGLE_APPLICATION_CREDENTIALS` 포함), 키 파일을 저장소 밖에 두라는 말, 사람이 확인할 순서와 브라우저(Chrome이나 Firefox)가 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 구글 계정으로 로그인한다`
  ```
  Closes #208
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 실제 Firebase를 거치지 않아 연결 코드의 잘못이 남는다 | 연결 파일을 짧게 두고, 병합한 뒤 README의 순서로 사람이 확인한다. PR 본문에 확인하지 않았다고 적는다 |
| 게이트가 앞에 서면서 기존 브라우저 테스트가 게임에 들어가지 못한다 | 공용 가짜 서버 한곳에서 `/auth/session`에 답한다 |
| Firebase 장애를 로그아웃으로 잘못 본다 | 오류를 둘로 나누고, 묻지 못한 때에는 로그인 화면으로 보내지 않는다 |
| 좁은 화면의 버튼 줄이 넘친다 | 너비 360px 브라우저 테스트를 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 구글 계정으로 들어가고 새로고침해도 로그인이 남는다
- [ ] G2: 로그아웃하면 로그인 화면으로 가고 앞 사람의 기록이 남지 않는다
- [ ] G3: 쿠키는 허용한 Origin에서만 발급, 삭제되고 스크립트가 읽을 수 없다
- [ ] G4: 취소된 세션, 중지되거나 지워진 사용자, 정지된 계정은 새로 접속하지 못한다
- [ ] G5: 실 로그인 설정이 모자라면 서버가 뜨지 않고, 개발용 로그인은 자격증명 없이 돈다
