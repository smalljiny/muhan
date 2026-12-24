# Implementation Plan: talk-combat-log

## Overview

대화의 행동이 공격이나 주문이면 전투 줄로 분류한다. Story 하나다. 기준 문서(스펙 §3.3)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/talk-combat-log/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #407 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/talk-combat-log/`에 둔다.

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

모두 `packages/client/src/components` 아래다.

- 제품 코드: `combatLogFilter.ts`, `logCategory.ts`
- 테스트: `combatLogFilter.test.ts`, `logCategory.test.ts`. 이벤트 견본이 모자라면 `src/test/serverEventSamples.social.testutil.ts`에 더할 수 있다

기존 단언은 두 대화 이벤트의 분류를 본 것만 바꾸고, 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 대화의 공격과 주문을 전투 줄로 분류한다

- **Type**: tdd
- **Goal**: 공격과 걸린 주문의 줄이 전투 탭에 보이고(G1) 결과에 맞는 이름과 색을 쓰며(G2), 나머지 대화 줄은 그대로다(G3).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for every row of the classification table
  - [ ] T1.2 — Classify talk events by their action
    - 스펙 §3.1의 표를 따른다. 갈래가 늘면 컴파일 오류가 나게 한다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [ ] 스펙 §3.1 표의 행마다 본인과 다른 사람의 이름, 탭, 색을 보는 단언이 있다
  - [ ] 공격 주문으로 죽은 경우의 본인(피격)과 다른 사람(처치, 굵게) 단언이 있다
  - [ ] `action`이 없는 대화와 `silent` 응답이 전투 줄이 아니라는 단언이 있다
  - [ ] `action`이나 주문 결과의 종류를 하나 빼면 타입 검사가 실패하는 것을 확인하고 되돌린 기록이 로컬 폴더에 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(client): 몬스터 대화의 공격과 주문을 전투 탭에 보인다`
  ```
  Refs #407
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 분류표와 전투 판정이 어긋난다 | 두 표가 같다고 보는 기존 테스트를 두 대화 이벤트만 빼고 그대로 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 공격과 걸린 주문의 줄이 전투 탭에 보인다
- [ ] G2: 이름과 색이 같은 결과의 전투 줄과 같다
- [ ] G3: 나머지 대화 줄은 알림이다
