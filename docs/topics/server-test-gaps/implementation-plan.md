# Implementation Plan: server-test-gaps

## Overview

서버 테스트의 빈틈을 채우고 큰 테스트 파일을 나눈다. Story는 넷이다. 재연결과 귀환의 사례(1) → 근접 기술 테스트 분할(2) → 관측 카운터 단언과 export(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/server-test-gaps/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #322, #325(일부), #327, #340

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/server-test-gaps/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일과 Story 2가 나눈 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘는 파일은 줄 수를 늘리지 않는다.

### P-F 동결

제품 코드는 `$S/ws/handlers/shopTrade.ts` 한 줄만 바뀐다. 각 Story 커밋 전 아래 출력이 그 파일이거나 0줄이다.

```bash
git diff --name-only "$MB" -- data packages | grep -vE '\.(test|testutil)\.ts$'
```

### P-T 기존 테스트

기존 테스트의 단언과 이름은 고치거나 지우지 않는다. 옮기기, import, 도우미 호출, 카운터 단언의 교체(Story 3)만 한다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, 다른 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 재연결과 귀환의 빠진 사례를 더한다

- **Type**: refactor
- **Goal**: 재연결의 조립 출처와 귀환의 시야를 테스트가 고정한다(G1, G2, 스펙 §3.1·§3.2). 모두 고치기 전에도 통과하는 회귀 확인용이다.
- **Tasks**:
  - [x] T1.1 — Cover the combat state source on reconnect
    - `$S/ws/liveEntryWiring.combatTimers.test.ts`에 스펙 §3.1의 사례를 더한다.
  - [x] T1.2 — Extract the recall harness and cover the sight gate
    - `$S/ws/handlers/recall.test.ts`의 하네스를 `$S/ws/handlers/recall.testutil.ts`로 옮기고, `$S/ws/handlers/recall.sight.test.ts`에 스펙 §3.2의 두 사례를 둔다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/liveEntryWiring src/ws/handlers/recall` exit 0
  - [x] `$S/ws/liveEntryWiring.ts`가 `authoritative` 대신 인자 `live`로 조립하도록 잠시 바꾼 코드에서 새 사례가 실패한 기록이 로컬 폴더에 있다. 바꾼 코드는 되돌렸다
  - [x] `$S/world/roomSight.ts`의 `judgeSight`가 늘 `'clear'`를 돌려주도록 잠시 바꾼 코드에서 귀환의 두 사례가 실패한 기록이 로컬 폴더에 있다. 바꾼 코드는 되돌렸다
  - [x] `recall.test.ts`의 `it` 이름과 수가 옮기기 전과 같다
  - [x] P-F·P-L 통과
- **Done**: 822834dd69e1d40275223a5f84b26f0d9248af51
- **Commit**: `test(server): 재연결의 전투상태 출처와 귀환의 시야를 고정한다`
  ```
  Refs #322
  Refs #325
  ```

### [x] Story 2: 근접 기술 규칙 테스트를 나눈다

- **Type**: refactor
- **Goal**: 순수 규칙 테스트 파일이 모두 400줄 미만이고 사례는 그대로다(G3, 스펙 §3.3).
- **Tasks**:
  - [x] T2.1 — Record the test names before splitting
    - 나누기 전에 `pnpm --filter server exec vitest list src/combat/meleeSkill.test.ts src/combat/meleeSkillRules.test.ts`의 출력을 로컬 폴더에 남긴다.
  - [x] T2.2 — Split both files by describe block
    - 스펙 §3.3 표대로 `describe` 블록을 통째로 옮긴다. 도우미는 스펙 §3.3대로 쓰는 파일에 두고 공용 파일을 만들지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] 나눈 다섯 파일의 `vitest list` 출력에서 파일 경로를 지우고 정렬한 것이 T2.1의 것과 같다(`diff` exit 0)
  - [x] `wc -l packages/server/src/combat/meleeSkill.test.ts packages/server/src/combat/meleeSkill.damage.test.ts packages/server/src/combat/meleeSkill.property.test.ts packages/server/src/combat/meleeSkillRules.test.ts packages/server/src/combat/meleeSkillRules.text.test.ts`에서 파일마다 400 미만이다
  - [x] P-F·P-L 통과
- **Done**: c5cdd0c85fae3a45c20f3cc87e4738c22e30d4f3
- **Commit**: `test(server): 근접 기술 규칙 테스트를 주제별 파일로 나눈다`
  ```
  새 파일의 줄 수 상한을 넘은 두 파일을 나눈다. 사례는 그대로다.

  Refs #340
  ```

### [x] Story 3: 관측 카운터 단언을 한곳에 둔다

- **Type**: tdd
- **Goal**: 0인 카운터를 모두 seed와 함께 알려 주고, 쓰이지 않는 export를 뺀다(G4, G5의 export, 스펙 §3.4·§3.5).
- **Tasks**:
  - [x] T3.1 — Write the helper tests and the shared assertion
    - `$S/property/expectAllSeen.testutil.ts`와 `$S/property/expectAllSeen.test.ts`를 스펙 §3.4대로 만든다.
  - [x] T3.2 — Use the shared assertion in the three property tests
    - `$S/bank/bankVault.property.test.ts`, `$S/bank/bankGoldCoordinator.property.test.ts`, `$S/vote/agendaText.property.test.ts`의 반복문을 바꾼다. 은행 두 테스트의 `interface Stats`는 같은 내용의 `type`으로 바꾼다.
  - [x] T3.3 — Drop the unused export
    - `$S/ws/handlers/shopTrade.ts`의 `BuySource`에서 `export`만 뺀다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] 도우미 테스트가 도우미를 만들기 전에 실패한 기록이 로컬 폴더에 있다
  - [x] `pnpm --filter server exec vitest run src/property src/vote/agendaText.property.test.ts src/bank/bankVault.property.test.ts src/bank/bankGoldCoordinator.property.test.ts` exit 0
  - [x] `grep -rn 'Object.entries(stats)' packages/server/src --include='*.property.test.ts'` 출력 0줄(exit 1)
  - [x] `grep -rln 'function expectAllSeen' packages/server/src` 출력이 `packages/server/src/property/expectAllSeen.testutil.ts` 한 줄이다(exit 0)
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/shopTrade.ts`에서 바뀐 것이 `export` 하나다
  - [x] P-F·P-L 통과
- **Done**: 58f15ce599b5ea37b6a8cf170ef4aff74c31243f
- **Commit**: `test(server): 관측 카운터 단언을 한곳에 두고 빈 카운터를 모두 알린다`
  ```
  세 property 테스트가 같은 반복문을 따로 두었고, 0인 카운터가 여럿이어도
  첫 번째만 알려 주었다. 쓰이지 않는 export도 뺀다.

  Refs #327
  Refs #322
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 구조 트리와 카운터 규약이 실제 파일과 맞는다(G5, 스펙 §3.5).
- **Tasks**:
  - [ ] T4.1 — Update the property testing reference
    - `docs/specs/property-testing.md`: 구조 트리에 `bankGoldCoordinator.testutil.test.ts`와 `property/` 두 파일을 더하고, "CI 비-vacuity 카운터" 절에 도우미 위치와 0인 카운터를 모두 알려 준다는 것을 적는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -c 'bankGoldCoordinator.testutil.test.ts' docs/specs/property-testing.md` 출력이 1 이상이다(exit 0)
  - [ ] `grep -c 'expectAllSeen' docs/specs/property-testing.md` 출력이 2 이상이다(exit 0)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): property 테스트 문서의 구조와 카운터 규약을 맞춘다`
  ```
  Refs #327
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 나누다 사례가 빠지거나 겹친다 | 나누기 전후의 사례 목록을 `diff`로 견준다 |
| 카운터 단언을 바꾸다 은행 테스트가 빈 카운터를 놓친다 | 도우미의 단위 테스트가 0인 카운터 둘을 보고, 은행 테스트는 메모리 replset으로 그대로 돌린다 |

## Overall Acceptance Criteria

- [ ] G1: 새로 읽은 문서로 조립하면 실패하는 사례가 있다
- [ ] G2: 실명과 어두운 도착 방의 귀환 사례가 있다
- [ ] G3: 규칙 테스트 파일이 모두 400줄 미만이고 사례 목록이 같다
- [ ] G4: 카운터 단언이 한 함수이고 빈 카운터를 모두 알린다
- [ ] G5: export가 빠지고 기준 문서가 맞다
