# Implementation Plan: http-error-response

## Overview

처리하지 못한 오류가 HTTP 응답으로 나갈 때 고정 문구로 답하게 한다. 앱에 오류 처리기 하나를 두는 일이라 Story는 하나다. 기준 문서(스펙 §3.4)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/http-error-response/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #474 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/http-error-response/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/shared/src/protocol/version.ts
```

### P-T 바꿀 파일

제품 코드는 `packages/server/src/app.ts`와 새 파일 `packages/server/src/httpErrorHandler.ts`만 바꾼다. 테스트는 새 파일 `packages/server/src/httpErrorHandler.test.ts`와 `packages/server/src/ws/upgradeError.gate.test.ts`에 둔다. 지금 있는 테스트의 단언과 `ws/gameAuthPreValidation.ts`, `auth/firebaseSessionAuthAdapter.ts`는 바꾸지 않는다. 테스트 도우미 `ws/wsTestClient.testutil.ts`에는 응답 본문을 읽는 데 필요할 때만 더하고, 있는 것은 바꾸지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 처리하지 못한 오류를 고정 문구로 답한다

- **Type**: tdd
- **Goal**: 서버 오류의 응답에 내부 문구가 없고(G1), 원인은 로그에 남으며(G2), 다른 응답은 그대로다(G3).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for errors thrown before the upgrade
    - `ws/upgradeError.gate.test.ts`. 내부 문구를 담은 오류를 던지는 세션 인증 포트를 주입하고 실제 서버에 `ws` 클라이언트로 접속한다. 스펙 §3.3의 첫 항목을 본다.
  - [ ] T1.2 — Write failing tests for errors thrown by plain HTTP routes
    - `httpErrorHandler.test.ts`. `buildApp`이 만든 앱에 테스트용 라우트를 더해 스펙 §3.3의 둘째와 셋째 항목을 본다. 오류에는 `message`와 `code`에 서로 다른 내부 문구를 둔다.
  - [ ] T1.3 — Register one error handler before any route
    - 처리기는 `httpErrorHandler.ts`, 거는 곳은 `buildApp`이다. 상태 400~499는 `reply.send(error)`로 기본 처리에 넘기고 나머지는 로그를 남긴 뒤 500과 `{ error: 'internal_error' }`로 답한다. 던진 값은 `unknown`으로 다룬다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T1.1과 T1.2의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 실제 업그레이드에서 상태가 500이고 본문이 `{"error":"internal_error"}`와 정확히 같다는 단언이 있다
  - [ ] 업그레이드가 실패해도 정원이 줄지 않고, 오류가 그치면 다음 접속이 성공한다는 단언이 있다. 정원이 줄지 않음은 계정별 상한을 1로 두고 확인한다
  - [ ] 일반 오류, 500 이상의 `statusCode`를 단 오류, `Error`가 아닌 값이 모두 500과 고정 본문이라는 단언이 있다
  - [ ] 응답 본문과 헤더에 오류의 `message`와 `code`가 없다는 단언이 있다
  - [ ] 상태 400을 단 오류의 응답이 기본 응답(상태, `message`) 그대로라는 단언이 있다
  - [ ] 원래 오류가 error 수준 로그에 스택과 함께 남는다는 단언이 있다
  - [ ] `git grep -n 'setErrorHandler' -- packages/server/src`의 제품 코드가 한 곳이고, `buildApp`에서 첫 라우트보다 앞이다
  - [ ] 지금 있는 401, 403, 429, 503 테스트를 고치지 않고 통과한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 처리하지 못한 오류의 내부 문구를 응답에 담지 않는다`
  ```
  Refs #474
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 처리기를 바꾸면서 기본 처리기가 남기던 로그가 사라진다 | 처리기가 직접 남기고 테스트로 확인한다 |
| 캡슐 안의 `/game` 라우트에 처리기가 닿지 않는다 | 실제 업그레이드로 확인한다 |
| 던진 값이 `Error`가 아니어서 처리기가 다시 실패한다 | `unknown`으로 받아 상태를 확인하고 테스트한다 |

## Overall Acceptance Criteria

- [ ] G1: 서버 오류의 응답이 상태 500과 고정 본문이고 내부 문구가 없다
- [ ] G2: 원래 오류가 error 수준 로그에 스택과 함께 남는다
- [ ] G3: 상태 400~499의 기본 응답과 지금의 401, 403, 429, 503 응답이 그대로다
