# Implementation Plan: dark-room-sight-cost

## Overview

어두운 방의 방 뷰를 만들 때 되풀이하는 계산과 쓰이지 않는 계산을 없앤다. Story는 둘이다. 코드(1) → 기준 문서(2). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/dark-room-sight-cost/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #317 (일부). 이슈를 닫지 않는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/dark-room-sight-cost/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/shared packages/client data "$S/ops" "$S/bank" "$S/repo" "$S/family" "$S/combat" "$S/db" "$S/world/presence.ts" "$S/world/hexFlags.ts" "$S/character/flags.ts"
```

### P-T 기존 테스트

기존 테스트가 기대하는 방 뷰와 시야 결과는 고치거나 지우지 않는다. `judgeSight`와 `resolveSightTraits`를 부르는 인자 모양, 그리고 구하지 않게 된 시야 특성의 호출 횟수 단언만 바꿀 수 있다. 바꾼 단언과 까닭을 Story 보고서에 적는다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 어두운 방에서 되풀이하는 계산을 없앤다

- **Type**: tdd
- **Goal**: 한 번의 전송에서 캐릭터마다 P-flag를 한 번만 합성하고, 결과에 쓰이지 않는 시야 특성과 점유자 빛을 구하지 않는다. 방 뷰는 그대로다(G1~G5, 스펙 §3.1~§3.3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the number of evaluations
    - 새 파일 `$S/world/roomView.sightCost.test.ts`: 어두운 방에 여러 명이 있을 때 한 투영기로 모든 관찰자의 뷰를 만들면 캐릭터마다 P-flag 리졸버가 한 번만 불리고, 시야 특성 리졸버가 그 값을 받는다. 실명 관찰자만 있으면 시야 특성을 구하지 않는다. 엘프, 드워프, 초인 관찰자만 있으면 다른 점유자의 시야 특성을 구하지 않는다. 밝은 방에서는 아무도 구하지 않는다.
    - `$S/ws/roomViewSources.test.ts`: 시야 특성이 넘겨받은 P-flag의 빛 비트로 정해진다. 등록되지 않은 캐릭터의 결과는 그대로다.
    - 조립한 리졸버로 확인하는 사례 하나: 실제 `createRoomViewSources`와 투영기를 이어, 어두운 방의 캐릭터마다 시계 함수(`now`)가 한 번만 불린다.
  - [x] T1.2 — Prove that the views stay the same
    - `$S/world/roomView.property.test.ts`나 새 파일: 고치기 전 판정 순서를 테스트 안에 그대로 옮긴 기준 함수와 `judgeSight`의 결과가 모든 종족·직업·빛·실명·어둠·다른 점유자의 빛 조합에서 같다. 조합은 전부 열거한다.
  - [x] T1.3 — Pass flags in and reorder the judgement
    - `$S/world/roomView.ts`, `$S/world/roomSight.ts`, `$S/ws/roomViewSources.ts`를 스펙 §3.1과 §3.2대로 고친다. 쓰이지 않게 된 빈 특성 값은 지운다. 주석에 원본의 순서와 바꾼 까닭을 적는다.
    - `$S/world/door.ts`의 `hasFlag`가 `readonly number[]`를 받게 하고 `roomSight.ts`의 같은 함수를 지운다. `roomView.ts` 주석의 DM 투명 항목을 #206으로 고치고, 머리 주석과 `createRoomViewProjector` 주석의 판정 순서를 새 순서로 맞춘다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/world src/ws/roomViewSources.test.ts` exit 0
  - [x] `grep -n 'composeCharacterFlags(' packages/server/src/ws/roomViewSources.ts` 출력 1줄(exit 0)
  - [x] `grep -rn 'roomHasFlag' packages/server/src` 출력 0줄(exit 1)
  - [x] `roomSight.ts`와 `roomView.ts`의 주석에 적힌 판정 순서가 새 순서와 같다
  - [x] `grep -n 'PDMINV 몫은 #129' packages/server/src/world/roomView.ts` 출력 0줄(exit 1)
  - [x] T1.1의 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례(T1.2, 밝은 방, 미등록)는 구분해 적었다
  - [x] 바꾼 기존 단언의 목록과 까닭이 로컬 폴더에 있다(없으면 없다고 적는다)
  - [x] P-F·P-L 통과
- **Done**: 77c1826a13d39aebb7431989ea5d73e700705924
- **Commit**: `perf(server): 어두운 방을 그릴 때 되풀이하는 계산을 없앤다`
  ```
  어두운 방에서는 캐릭터마다 P-flag를 두 번 합성하고, 실명이거나 어둠을 보는
  관찰자에게도 쓰지 않을 빛을 구했다. 보이는 내용은 같다.

  Refs #317
  ```

### [ ] Story 2: 기준 문서

- **Type**: config
- **Goal**: 기준 문서의 시야 판정 순서와 가려진 방 표시가 코드와 맞다(G5, 스펙 §3.3).
- **Tasks**:
  - [ ] T2.1 — Update the reference documents
    - `docs/specs/world-view.md`의 광원·실명 게이트 절과 결정 표: 판정 순서, 원본과 순서가 다른 까닭, P-flag를 넘겨받는다는 것. `EventLog` 항목: 가려진 방은 이름과 번호 대신 어둠이나 실명 문구로 표시된다는 것.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 `docs/specs/world-view.md`가 있다(커밋 직전 기준, exit 0)
  - [ ] 그 diff에 세 곳이 모두 있다: 광원·실명 게이트 절(새 순서, 원본과 다른 까닭, P-flag 전달), 결정 표의 판정 순서, `EventLog` 항목의 가려진 방 표시
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 방 시야 판정 순서와 가려진 방의 기록 표시를 맞춘다`
  ```
  Refs #317
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 순서를 바꾸다 보이는 방이 달라진다 | T1.2가 모든 조합을 고치기 전 순서와 견준다 |
| 넘겨받은 P-flag가 오래된 값이다 | 투영기는 한 전송 안에서만 쓰므로 은신·투명 판정과 같은 순간의 값이다. 전송을 넘겨 기억하지 않는다 |
| `door.ts`를 가져오며 순환 의존이 생긴다 | P-V의 `deps:check`가 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: 한 전송에서 캐릭터마다 P-flag를 한 번만 합성한다
- [ ] G2: 실명 관찰자의 시야 특성을 구하지 않는다
- [ ] G3: 어둠을 보는 관찰자 때문에 점유자를 돌아보지 않는다
- [ ] G4: 모든 관찰자의 방 뷰가 그대로다
- [ ] G5: 비트 판정 함수가 하나이고 주석과 기준 문서가 맞다
