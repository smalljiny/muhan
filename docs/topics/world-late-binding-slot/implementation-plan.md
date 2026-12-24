# Implementation Plan: world-late-binding-slot

## Overview

지연 바인딩의 공통 코드를 새 파일에 만들고 여섯 파일이 쓰게 한다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/world-late-binding-slot/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #404 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/world-late-binding-slot/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

`packages/shared`, `packages/client`, 의존성을 바꾸지 않는다. 아래 출력이 0줄이다(파이프 끝의 `grep`이 exit 1).

```bash
git diff --name-only "$MB" | grep -E '^packages/(shared|client|port)/|package\.json$|pnpm-lock\.yaml$'
```

### P-T 바꿀 파일

모두 `packages/server/src/world` 아래다: 새 파일 `lateBinding.ts`와 `lateBinding.test.ts`, `combatTickBinding.ts`, `creatureRemovedBinding.ts`, `roomChangedBinding.ts`, `healthPulseBinding.ts`, `upDmgExpiryBinding.ts`, `playTimeBinding.ts`. 여섯 파일의 기존 테스트는 바꾸지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 지연 바인딩 슬롯의 공통 부분을 모은다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 파일을 만들고 §3.2대로 여섯 파일이 쓰게 한다(G1, G2).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for the shared late binding and the tick slot binding
  - [ ] T1.2 — Add the shared late binding module
  - [ ] T1.3 — Build the six bindings on the shared module
  - [ ] T1.4 — Move the common explanation to the shared module
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] `lateBinding.test.ts`에 바인딩 전 no-op, 소급 전달 없음, 인자 여러 개의 전달, 두 번째 `bind`의 오류 글과 첫 처리기 유지, 바인딩 전후의 같은 참조, 처리기가 던진 것이 그대로 나옴, 슬롯의 이름과 1초 주기의 단언이 있다
  - [ ] 여섯 파일의 두 번째 `bind`가 내는 오류 글이 고치기 전과 글자까지 같다는 기록이 로컬 폴더에 있다
  - [ ] `git diff --name-only "$MB" -- 'packages/server/src/world/*Binding.test.ts'`의 출력이 새 파일 `lateBinding.test.ts` 하나다
  - [ ] `grep -lE 'let bound' packages/server/src/world/*Binding.ts`의 출력이 `lateBinding.ts` 하나다(exit 0)
  - [ ] 여섯 파일의 주석에 그 슬롯만의 내용(부르는 쪽, 전용 슬롯인 까닭, 등록 순서, 예외를 막는 곳)이 남아 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `refactor(server): 지연 바인딩 슬롯의 공통 부분을 모은다`
  ```
  Refs #404
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 참조가 바뀌어 월드 틱이 처리기에 닿지 않는다 | 기존 여섯 테스트와 라이브 월드 테스트를 고치지 않고 통과시킨다 |

## Overall Acceptance Criteria

- [ ] G1: 바인딩의 상태를 가진 코드가 `lateBinding.ts`에만 있다
- [ ] G2: 기존 테스트와 부르는 쪽 코드를 바꾸지 않고 모든 검증이 통과한다
