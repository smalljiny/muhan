# Implementation Plan: http-error-log

## Overview

오류 처리기의 로그에 요청을 더하고, 로그와 응답 훅의 동작을 테스트로 고정한다. 제품 코드는 한 줄이라 Story 하나로 끝낸다. 기준 문서(스펙 §3.3)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/http-error-log/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #474 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/http-error-log/`에 둔다.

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
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/shared packages/client
```

### P-T 바꿀 파일

모두 `packages/server/src` 아래다. 기존 단언은 고치지 않는다.

- 제품 코드: `httpErrorHandler.ts`
- 테스트: `httpErrorHandler.test.ts`에 사례 추가

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 오류 로그에 요청을 남긴다

- **Type**: tdd
- **Goal**: 오류 로그 한 줄에 요청의 메서드와 주소가 있고(G1), 비밀 값은 없으며(G2), 응답과 나머지 기록은 그대로다(G3). 문서가 기댈 훅의 동작을 테스트로 확인한다(G4).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for the request in the error log
    - 지금 있는 로그 묶음에 더해 직렬화된 줄을 본다.
  - [ ] T1.2 — Add the request to the logged object
  - [ ] T1.3 — Pin how response hooks reach the error handlers
    - 제품 코드를 바꾸지 않는 확인용 테스트다. `onSend`와 `preSerialization`을 각각 본다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [ ] Error와 Error가 아닌 값을 던진 두 경우 모두 로그의 `req`에 메서드와 주소가 있다는 단언이 있다
  - [ ] 쿠키와 `authorization` 헤더를 단 요청의 로그 줄에 그 값이 없다는 단언이 있다
  - [ ] 훅이 한 번 던지면 응답이 고정 본문이고, 500 응답을 보내는 중에 다시 던지면 기본 처리기가 답한다는 단언이 훅마다 있다. 실제 동작이 스펙 §1.1과 다르면 고치지 말고 P-X로 보고한다
  - [ ] 기존 사례의 단언을 고치지 않고 통과한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 처리하지 못한 오류의 로그에 요청 주소를 남긴다`
  ```
  Refs #474
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 로그에 비밀 값이 실린다 | 값이 줄 어디에도 없다는 단언을 둔다 |
| 훅의 동작이 Fastify를 올릴 때 바뀐다 | T1.3의 테스트가 알린다 |

## Overall Acceptance Criteria

- [ ] G1: 오류 로그에 요청의 메서드와 주소가 있다
- [ ] G2: 쿠키와 인증 헤더의 값이 없다
- [ ] G3: 응답과 로그의 수준, 문구, 오류 기록이 그대로다
- [ ] G4: 훅의 동작이 테스트로 확인되어 기준 문서에 옮길 수 있다
