# Implementation Plan: marriage-sequence-reach

## Overview

결혼 순서 property 테스트가 확인하는 여섯 경로를 정해진 순서로 반드시 밟게 한다. 테스트 파일 하나를 고치는 일이라 Story는 하나다. 기준 문서(스펙 §3.4)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/marriage-sequence-reach/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #473

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/marriage-sequence-reach/`에 둔다.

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

`packages`에서는 `packages/server/src/ws/handlers/marriageSequence.property.test.ts` 하나만 바꾼다. 다섯 불변식(`checkInvariants`), 명령 열 종류, 최대 명령 수 40, 무작위 200회는 바꾸지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 도달 확인을 예시로 보장한다

- **Type**: tdd
- **Goal**: 여섯 경로를 정해진 순서가 모두 밟고(G1), 무작위 탐색과 불변식 검사는 그대로다(G2).
- **Tasks**:
  - [ ] T1.1 — Record the failing seed before the change
    - `packages/server`에서 `FC_SEED=698454477 pnpm exec vitest run src/ws/handlers/marriageSequence.property.test.ts`가 `spouseOffline`으로 실패하는 출력을 로컬 폴더에 남긴다. 먼저 `pnpm --filter shared build`를 돌린다.
  - [ ] T1.2 — Let the step helper build a step with a fixed pick
    - 무작위 쪽과 예시 쪽이 같은 선택지와 실행 코드를 쓴다.
  - [ ] T1.3 — Add example sequences that cover the six paths
    - 스펙 §3.1의 표대로다. 예시마다 밟는 경로를 이름이나 주석으로 적는다. `numRuns`는 `200 + examples.length`다.
  - [ ] T1.4 — Assert the counters with the shared helper
    - 여섯 이름을 0으로 시작하는 `type`으로 두고 `expectAllSeen`을 쓴다. `requestedAfterLookup`을 세는 방법은 그대로다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T1.1의 실패 기록이 로컬 폴더에 있고, 같은 seed가 지금 통과한다
  - [ ] 예시만 돌렸을 때(`numRuns: examples.length`) 여섯 카운터가 모두 1 이상인 기록이 로컬 폴더에 있다. 확인한 뒤 `numRuns`를 되돌렸다
  - [ ] 예시마다 밟는 경로가 이름이나 주석에 있고, 여섯 경로가 모두 적혀 있다
  - [ ] 예시 하나를 빼면 그 경로가 빠지는지 예시만 돌려 확인한 기록이 있다. 한 예시가 여러 경로를 밟으면 그 예시의 명령을 빼서 본다
  - [ ] seed 1~30으로 돌려 모두 통과한 기록이 로컬 폴더에 있다
  - [ ] 선택지와 실행 코드가 두 벌이 아니다
  - [ ] `expectAllSeen`을 쓰고 카운터를 따로 단언하는 코드가 남지 않았다
  - [ ] `requestedAfterLookup`은 지금처럼 `finishLookups`에서 `divorceRequested`가 늘었는지로 센다
  - [ ] 쓰이지 않는 카운터가 남지 않았다
  - [ ] `git diff --name-only HEAD -- packages`가 P-T의 파일 하나뿐이다(커밋 전)
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `test(server): 결혼 순서 테스트가 확인하는 경로를 반드시 밟게 한다`
  ```
  Closes #473
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 예시의 명령이 `check`에서 조용히 걸러져 경로를 놓친다 | 예시만 돌려 카운터를 확인하고, 예시를 빼면 비는지도 본다 |
| 예시를 넣다가 무작위 탐색이 줄어든다 | 무작위 200회를 유지하고 예시 수를 더한다 |

## Overall Acceptance Criteria

- [ ] G1: seed 698454477에서 통과하고, 예시만으로 여섯 경로에 닿는다
- [ ] G2: 불변식, 명령 종류, 무작위 200회가 그대로다
