# Implementation Plan: queue-full-notice

## Overview

마지막 오류에 성공 이벤트로 지우지 않는 표시를 두고, 대기열이 찼다는 배너에 쓴다. `WsClient`와 `App`이 함께 바뀌어야 뜻이 있어 Story 하나로 끝낸다. 기준 문서(스펙 §3.4)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/queue-full-notice/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #472

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/queue-full-notice/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
C=packages/client/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `App.test.tsx`는 이미 800줄을 넘었으므로 줄을 늘리지 않고 새 사례는 새 파일에 둔다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port packages/shared packages/server
```

### P-T 바꿀 파일

모두 `packages/client/src` 아래다. 기존 단언은 고치지 않는다.

- 제품 코드: `transport/wsClient.ts`, `App.tsx`. 수명 규칙을 `transport/errorLifetime.ts`에 두는 편이 나으면 그 파일도 된다
- 테스트: `App.commandQueueFull.test.tsx`에 사례 추가, 새 파일 `transport/wsClient.heldNotice.test.ts`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 대기열이 찼다는 배너를 남긴다

- **Type**: tdd
- **Goal**: 배너가 앞선 명령의 성공으로 사라지지 않고(G1), 다음 줄이나 닫기로 사라지며(G2), 다른 오류의 수명은 그대로이고(G3), 주석이 지금 스키마와 맞는다(G4).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for the lifetime of the held notice
    - `wsClient.heldNotice.test.ts`에서 스펙 §3.1 표의 줄마다 본다.
  - [ ] T1.2 — Write failing tests for the overflow flow in the app
    - `App.commandQueueFull.test.tsx`에 더한다.
  - [ ] T1.3 — Keep the notice across success events
    - 표시는 클라이언트의 상태에만 둔다. `packages/shared`를 고치지 않는다.
  - [ ] T1.4 — Clear the notice when the queue accepts a new line
  - [ ] T1.5 — Correct the comment on the echo command
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T1.1과 T1.2의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [ ] 스펙 §3.1 표의 일곱 줄마다 이 배너와 보통의 일시 오류를 함께 보는 단언이 있다
  - [ ] 다시 연결한 뒤 `session:prompt`로는 배너가 남고 `session:entered`와 `session:resumed`로 지워진다는 단언이 있다
  - [ ] 넘친 뒤 기다리던 명령의 성공 이벤트가 와도 배너가 남는다는 `App` 수준의 단언이 있다
  - [ ] 자리가 난 뒤 친 줄이 받아들여지면 배너가 사라지고, 빈 줄과 줄임말이 펼친 조각으로는 사라지지 않는다는 단언이 있다
  - [ ] `sendEcho`의 주석이 `text` 1~512자를 적고, `grep -n 'freeText' "$C/transport/wsClient.ts"`의 출력이 0줄이다(종료 코드 1)
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(client): 명령이 너무 많다는 배너가 읽기 전에 사라지지 않게 한다`
  ```
  Refs #472
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 표시가 남아 다음의 보통 오류까지 지워지지 않는다 | 새 오류로 바뀐 뒤 성공 이벤트로 지워진다는 단언을 둔다 |
| 배너가 영영 남는다 | 닫기, 다음 줄, 새 세션으로 지워진다는 단언을 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 앞서 기다리던 명령이 성공해도 배너가 남는다
- [ ] G2: 다음 줄이 받아들여지거나 닫으면 사라진다
- [ ] G3: 다른 오류의 수명이 그대로다
- [ ] G4: `sendEcho`의 주석이 지금 스키마와 맞는다
