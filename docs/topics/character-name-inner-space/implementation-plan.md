# Implementation Plan: character-name-inner-space

## Overview

새 캐릭터 이름의 안쪽 공백을 이름 단계에서 거부한다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/character-name-inner-space/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/character-name-inner-space/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘은 `sessionFsm.test.ts`는 줄을 늘리지 않는다. `packages`의 파일에만 적용한다.

### P-F 동결

`packages/shared`, `packages/client`, 의존성을 바꾸지 않는다. 아래 출력이 0줄이다(파이프 끝의 `grep`이 exit 1).

```bash
git diff --name-only "$MB" | grep -E '^packages/(shared|client|port)/|package\.json$|pnpm-lock\.yaml$'
```

### P-T 바꿀 파일

모두 `packages/server/src/ws/fsm` 아래다: `sessionDeciders.ts`, `sessionFsm.test.ts`, `createNameRule.cross.test.ts`, `createNameRule.invisible.test.ts`, 새 파일 `createNameRule.space.test.ts`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 새 캐릭터 이름의 안쪽 공백을 거부한다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 규칙을 넣는다(G1).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for names with inner whitespace
  - [ ] T1.2 — Reject inner whitespace after trimming the name
  - [ ] T1.3 — Update the cross checks that expected such names to pass
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 일반 공백, `U+00A0`, `U+1680`, `U+2000`, `U+200A`, `U+202F`, `U+205F`, `U+3000`이 안쪽에 든 이름마다 이름 단계가 `session_state`로 거부한다는 단언이 있다
  - [ ] 같은 문자가 앞뒤에만 있으면 지우고 받는다는 단언이 있다
  - [ ] 확인 단계에서 안쪽 공백이 든 이름의 누적 값을 거부한다는 단언이 있다
  - [ ] 안쪽 공백이 든 이름은 만들 수 없지만 화자 이름의 계약은 통과한다는 단언이 있고, 그 밖의 경우에는 두 판정이 같다는 기존 단언이 남아 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 새 캐릭터 이름의 안쪽 공백을 거부한다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 테스트나 시드가 공백이 든 이름으로 캐릭터를 만든다 | P-V의 전체 테스트로 찾고, 있으면 멈춰 보고한다 |

## Overall Acceptance Criteria

- [ ] G1: 안쪽에 공백이 든 이름으로는 캐릭터를 만들 수 없고, 앞뒤 공백은 지우고 받는다
