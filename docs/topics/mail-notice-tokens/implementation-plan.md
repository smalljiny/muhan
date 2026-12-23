# Implementation Plan: mail-notice-tokens

## Overview

접속마다 새 토큰을 만들어 표에 적고, 그 접속의 메모 전달과 편지 조회가 끝나면 제 토큰일 때만 지운다. 표를 다루는 작은 모듈을 떼어 내고 `withMailNotice`가 그것을 쓰게 한다. 둘은 함께 있어야 뜻이 있어 Story 하나로 끝낸다. 기준 문서(스펙 §3.4)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/mail-notice-tokens/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #356 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/mail-notice-tokens/`에 둔다.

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

모두 `packages/server/src/ws` 아래다.

- 제품 코드: `mailNoticeWiring.ts`, 새 파일 `placementTokens.ts`
- 테스트: 새 파일 `placementTokens.test.ts`, 새 파일 `mailNoticeWiring.tokens.test.ts`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 끝난 접속의 항목을 표에서 지운다

- **Type**: tdd
- **Goal**: 메모 전달과 편지 조회가 끝나면 항목이 남지 않고(G1), 나갔다 다시 들어와도 알림은 한 번이며(G2), 순서와 조건과 오류 기록은 그대로다(G3).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for a table of placement tokens
    - `placementTokens.test.ts`: 시작하면 이전 것과 다른 토큰을 주고, 제 토큰일 때만 지금 접속으로 보며, 제 토큰일 때만 지운다. 남은 항목의 수를 읽을 수 있다.
  - [ ] T1.2 — Write failing tests for entries left after each notice finishes
    - `mailNoticeWiring.tokens.test.ts`: `withMailNotice`의 선택 인자로 표를 넣어 스펙 §3.3의 경우마다 끝난 뒤 남은 수를 본다. 앞 조회가 먼저 끝나는 순서와 새 조회가 먼저 끝나는 순서를 나눈다.
  - [ ] T1.3 — Replace the per-character counter with the token table
    - 표는 `withMailNotice`가 기본으로 만들고, 제품의 부르는 쪽은 고치지 않는다. 끝난 뒤 지우는 일은 `place`가 기다리지 않는다. `mailNoticeWiring.ts`의 주석을 맞춘다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T1.1과 T1.2의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [ ] 편지 있음, 편지 없음, 조회 거부, 조회의 동기 던짐, 편지 알림 보내기의 던짐, 메모만 있음, 메모 조회 거부, 메모를 기다리는 사이 나감의 각 경우에 끝난 뒤 남은 항목이 0이라는 단언이 있다
  - [ ] 메모를 지우는 요청이 끝나기 전에는 항목이 남아 있고 끝나면 없다는 단언이 있다
  - [ ] 조회 중 나갔다 다시 들어온 두 순서 모두에서 `mail:waiting`이 한 번이고, 둘 다 끝난 뒤 항목이 0이라는 단언이 있다. 앞 조회만 끝났을 때 새 접속의 항목이 남아 있다는 단언이 있다
  - [ ] 새 접속의 일이 모두 끝나 항목이 없어진 뒤 앞 조회가 풀려도 알림을 보내지 않는다는 단언이 있다
  - [ ] 내부 `place`가 던지면 항목이 생기지 않는다는 단언이 있다
  - [ ] `mailNoticeWiring.test.ts`를 고치지 않고 통과한다
  - [ ] `grep -n 'generation' "$S/ws/mailNoticeWiring.ts"`의 출력이 0줄이다(종료 코드 1)
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 접속 편지 알림이 끝나면 접속 표시를 지운다`
  ```
  Refs #356
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 끝나는 경로 하나를 빠뜨려 항목이 남는다 | 경로마다 남은 수가 0인지 단언한다 |
| 지우는 일을 이어 붙이다 알림의 순서나 조회의 시작 시점이 바뀐다 | 기존 테스트를 고치지 않는다. `memoStore`가 없을 때 `place` 안에서 바로 조회하는 단언이 그 안에 있다 |

## Overall Acceptance Criteria

- [ ] G1: 접속의 일이 끝나면 표에 항목이 남지 않는다
- [ ] G2: 나갔다 다시 들어와도 메모와 편지 알림이 한 번만 간다
- [ ] G3: 알림의 순서, 조건, 오류 기록이 그대로다
