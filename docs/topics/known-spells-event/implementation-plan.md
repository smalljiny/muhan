# Implementation Plan: known-spells-event

## Overview

와이어에 이벤트를 더하고 클라이언트가 받아들이게 한다(Story 1). 서버에서 목록을 만들어 입장할 때 보내고(Story 2), 배울 때 보낸다(Story 3). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/known-spells-event/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #507 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/known-spells-event/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. develop의 프로토콜 번호가 앞서면 develop 값 + 1로 다시 매긴다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml
```

### P-T 바꿀 파일

- Story 1, `packages/shared/src/protocol`: 새 파일 `spellListEvents.ts`와 그 테스트, `index.ts`, 이벤트 union을 모으는 파일, `version.ts`, 이벤트 목록이나 번호를 고정한 기존 테스트
- Story 1, `packages/client/src`: `transport/errorLifetime.ts`, `components`의 `combatLogFilter.ts`, `logCategory.ts`, `describeEvent.ts`, `test/serverEventSamples.world.testutil.ts`, 이들의 테스트
- Story 2, `packages/server/src/ws`: 새 파일 `characterSpellsEvent.ts`와 그 테스트, `fsm/liveWorldEntry.ts`와 그 테스트
- Story 3, `packages/server/src/ws/handlers`: `study.ts`, `teach.ts`와 이들의 테스트
- Story 2, 3 공통: 이벤트의 차례나 개수를 그대로 고정한 `packages/server/src/ws`의 기존 테스트. 새 이벤트를 기대값에 더하기만 하고 다른 단언을 지우거나 느슨하게 하지 않는다

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 배운 주문 목록 이벤트를 와이어에 더한다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 이벤트를 양쪽이 알고, 클라이언트가 받아도 화면이 바뀌지 않는다(§3.4).
- **Tasks**:
  - [x] T1.1 — Write failing schema tests for the known spells event
  - [x] T1.2 — Add the event schema and raise the protocol version
  - [x] T1.3 — Write failing client tests for the silent event
  - [x] T1.4 — Register the event in the client event tables
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1과 T1.3의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 빈 목록과 56개는 통과하고 57개, 빈 이름, 음수 도력, 빈 `targets`, 겹친 `targets`, 모르는 `group`, 모르는 키, `correlationId`는 거부한다는 단언이 있다
  - [x] `PROTOCOL_VERSION`이 develop 값 + 1이고 `version.ts`의 설명에 까닭이 있다
  - [x] 클라이언트가 이벤트를 받아도 로그에 줄이 생기지 않고 표시 중인 오류가 남는다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: afb35c327a31c4d121b9fc5795f846060765c71c
- **Commit**: `feat(shared): 배운 주문 목록 이벤트를 더한다`
  ```
  Refs #507
  ```

### [x] Story 2: 입장할 때 배운 주문의 목록을 보낸다

- **Type**: tdd
- **Goal**: 표에서 목록을 만들고(G3, G4) 입장할 때 보낸다(G1).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the list built from the spell tables
  - [x] T2.2 — Build the event from the known spells of a character
  - [x] T2.3 — Write a failing test for the entry view order
  - [x] T2.4 — Send the list before the stats in the entry view
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T2.1과 T2.3의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 주문을 모두 배운 캐릭터의 목록이 50개이고 빙의, 귀환, 소환, 추적, 천리안, 전송이 없다는 단언이 있다
  - [x] 스펙 §3.2 표의 일곱 줄마다 `group`과 `targets`를 적은 단언이 있다
  - [x] 목록의 모든 주문에서 `manaCost`가 `spellFamilyOf`가 준 행의 값과 같고, 새 파일에 도력의 숫자를 적지 않는다
  - [x] 배운 주문이 없으면 빈 목록이라는 단언이 있다
  - [x] 입장과 이어서 들어오기에서 차례가 스펙 §3.3의 표와 같다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 7611d72427c5a5f192e3ab78c785e7f723bed353
- **Commit**: `feat(server): 입장할 때 배운 주문의 목록을 보낸다`
  ```
  Refs #507
  ```

### [ ] Story 3: 주문을 배우면 새 목록을 보낸다

- **Type**: tdd
- **Goal**: 연마와 전수로 배운 사람이 새 목록을 받는다(G2).
- **Tasks**:
  - [ ] T3.1 — Write failing tests for studying and teaching a spell
  - [ ] T3.2 — Send the new list after a spell is studied
  - [ ] T3.3 — Send the new list to the character who was taught
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 연마, 남에게 전수, 자신에게 전수의 차례가 스펙 §3.3의 표와 같고, 목록에 방금 배운 주문이 있다는 단언이 있다
  - [ ] 가르친 사람과 지켜본 사람은 `character:spells`를 받지 않는다는 단언이 있다
  - [ ] 거절된 연마와 전수에서는 보내지 않는다는 단언이 있다
  - [ ] `progress:learned`나 `character:spells`를 보내다 실패해도 나머지를 보내고 전수가 남는다는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(server): 주문을 배우면 새 주문 목록을 보낸다`
  ```
  Refs #507
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 입장 이벤트가 늘어 받은 이벤트를 세는 테스트가 깨진다 | `character:stats`를 마지막에 두고, 기대값에 새 이벤트만 더한다 |
| 표와 목록의 값이 갈린다 | 도력은 표의 행에서만 읽고 테스트로 견준다 |
| 디버프 저장이나 투명 상태가 이벤트로 샌다 | 이벤트는 본인에게만 보내고 배운 주문만 싣는다 |

## Overall Acceptance Criteria

- [ ] G1: 입장하면 목록을 받고, 배운 주문이 없으면 빈 목록을 받는다
- [ ] G2: 연마와 전수로 배운 사람이 새 목록을 받는다
- [ ] G3: 걸 수 있는 50종만 네 필드와 함께 나온다
- [ ] G4: 도력과 대상이 시전 판정의 표에서 나온다
