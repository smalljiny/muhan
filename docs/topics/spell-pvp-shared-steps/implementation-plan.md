# Implementation Plan: spell-pvp-shared-steps

## Overview

사람 대상 주문에서 겹친 단계를 합치고(Story 1), `사용`의 빈 응답을 드러내고 부팅의 `init()`을 묶는다(Story 2). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/spell-pvp-shared-steps/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #319 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/spell-pvp-shared-steps/`에 둔다.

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

모두 `packages/server/src` 아래다.

- Story 1 제품 코드: `ws/spellPvpGate.ts`, `ws/handlers`의 `castOffensive.ts`, `itemUseCommon.ts`, `offensiveAtPlayer.ts`, `debuffAtPlayer.ts`, 새 파일 `spellVictim.ts`
- Story 1 테스트: `ws/spellPvpGate.test.ts`, 새 파일 `ws/handlers/spellVictim.test.ts`. 시그니처를 맞추는 데 필요하면 게이트의 입력을 만드는 다른 테스트 파일
- Story 2 제품 코드: `ws/handlers/itemUse.ts`, `index.ts`
- Story 2 테스트: `ws/handlers`의 `itemUse.test.ts`, `itemUse.testutil.ts`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 사람 대상 주문의 겹친 단계를 합친다

- **Type**: refactor
- **Goal**: 게이트 입력과 피해자 준비를 저마다 한 곳에만 둔다(G1, G2). 동작은 바뀌지 않는다.
- **Tasks**:
  - [x] T1.1 — Let the gate read level and family from the caster document
  - [x] T1.2 — Add the shared victim step with its unit tests
  - [x] T1.3 — Use the shared victim step in both executors
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] `git grep -nE "casterLevel|casterFamilyId" -- packages/server/src/ws/spellPvpGate.ts packages/server/src/ws/handlers/castOffensive.ts packages/server/src/ws/handlers/itemUseCommon.ts`가 0줄이다(exit 1)
  - [x] `git grep -nE "refreshCombatState\(deps, (live|victim), " -- packages/server/src/ws/handlers/offensiveAtPlayer.ts packages/server/src/ws/handlers/debuffAtPlayer.ts`가 0줄이다(exit 1)
  - [x] `spellVictim.test.ts`가 둘 다 있음, 라이브 엔트리 없음, 전투상태 없음을 저마다 단언한다
  - [x] 두 실행기와 두 시전 경로의 기존 단언을 바꾸지 않는다. 게이트 테스트는 입력의 모양만 바꾼다
  - [x] P-F·P-L·P-T 통과
- **Done**: 500140923c828eca11e97eb33872858c2538f492
- **Commit**: `refactor(server): 사람 대상 주문의 게이트 입력과 피해자 준비를 한 곳에 둔다`
  ```
  Refs #319
  ```

### [ ] Story 2: 사용 명령의 빈 응답을 드러내고 부팅의 준비를 묶는다

- **Type**: tdd
- **Goal**: 결함으로 응답이 사라지지 않고(G3), 저장소의 `init()`을 한꺼번에 기다린다(G4).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for an empty delegated response
  - [ ] T2.2 — Log and answer internal when equip or drink returns nothing
  - [ ] T2.3 — Wait for all repository inits together at boot
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 무장, 착용, `모두`, 쥐기마다 `undefined`를 받으면 `error{internal}`(상관 키 반향)과 오류 로그 한 번이라는 단언이 있다
  - [ ] 로거가 던져도 `error{internal}`이 나간다는 단언이 있다
  - [ ] 마셔도 같은 규칙을 따른다는 것을 테스트로 보이거나, 테스트로 만들 수 없으면 까닭을 로컬 폴더에 적는다
  - [ ] 읽어와 zap으로 처치하면 추가 응답과 오류 로그가 없다는 단언이 있다
  - [ ] 로그에 명령 type과 캐릭터 id만 있고 이름과 메일 주소가 없다
  - [ ] `index.ts`의 아홉 `init()`이 한 `Promise.all`에 있고, 패거리 저장소를 읽는 코드가 그 뒤에 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 사용 명령이 응답을 잃으면 로그와 오류로 알린다`
  ```
  부팅 때 저장소 아홉의 init()도 한꺼번에 기다린다.

  Refs #319
  Refs #361
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 합치다가 판정이나 되쓰기의 차례가 바뀐다 | 실행기와 시전 경로의 기존 단언을 바꾸지 않는다 |
| 처치 응답 뒤에 가짜 오류가 간다 | 읽어와 zap은 그대로 돌려주고 단언으로 지킨다 |

## Overall Acceptance Criteria

- [ ] G1, G2: 게이트 입력과 피해자 준비가 한 곳에만 있다
- [ ] G3: 결함으로 빈 응답이 오면 로그와 오류가 남는다
- [ ] G4: 저장소의 `init()`을 한꺼번에 기다린다
