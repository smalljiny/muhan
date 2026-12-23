# Implementation Plan: monster-kill-quests

## Overview

임무 번호가 붙은 몬스터를 처치하면 임무가 완료되게 한다. Story는 여섯이다. 데이터(1) → 와이어와 문구(2) → 확정(3) → 알림(4) → 남은 코드 LOW(5) → 기준 문서(6). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/monster-kill-quests/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #396

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/monster-kill-quests/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 Story 2에서 한 번만 올린다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘는 파일은 줄 수를 늘리지 않는다. `docs/specs/transport-protocol.md`만 새 이벤트와 버전 이력 때문에 8줄까지 늘 수 있다. 줄 수를 재는 대상에 `data/`는 넣지 않는다.

### P-F 동결

의존성을 더하지 않는다. `data/world`는 Story 1에서 변환기로만 다시 만들고 손으로 고치지 않는다. Story 2부터 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port
```

### P-T 기존 테스트

기존 테스트의 사례를 지우지 않는다. 바꿔도 되는 단언은 프로토콜 번호, 마지막 키를 보는 변환기 단언이 새 키 때문에 깨질 때, 사망 관찰자의 인자 모양, Story 5가 고치는 사례 이름뿐이다. 바꾼 단언은 로컬 폴더에 적는다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, 다른 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 몬스터의 임무 번호를 데이터와 인스턴스에 싣는다

- **Type**: tdd
- **Goal**: 월드 데이터와 살아 있는 몬스터가 원본의 임무 번호를 가진다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the quest number in the converter and factory
    - 스펙 §1.1 표의 여섯 템플릿, 방 1001과 1901의 계석치무, 방 8102의 스폰으로 태어난 라작을 본다.
  - [x] T1.2 — Read the quest number in the creature converter
    - `packages/port/templates.js`의 `readCreature`에 더한다. `carry`는 지금처럼 마지막 키로 남는다.
  - [x] T1.3 — Regenerate the world data
    - `node packages/port/convertWorld.js legacy/muhan data/world`를 돌린다. `--pretty`를 붙이면 형식이 달라져 모든 파일이 바뀐다. 변환기가 만들지 않는 `events.json`은 그대로 둔다. 이 명령이 지금 데이터를 그대로 다시 만드는지 T1.2 전에 먼저 확인한다.
  - [x] T1.4 — Carry the quest number on creature instances
    - `CreatureInstance`에 선택 필드로 더하고 `creatureFactory.ts`가 두 생성 경로에서 옮긴다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] T1.2 전에 변환기를 다시 돌려 `git diff --stat -- data`가 0줄이었거나, 달랐다면 까닭을 확인한 기록이 로컬 폴더에 있다
  - [x] 다시 만든 데이터에서 `questnum` 키를 뺀 값이 이전 데이터와 같다. 견준 스크립트의 출력이 로컬 폴더에 있다
  - [x] 템플릿 엔트리의 마지막 키가 `carry`라는 기존 단언이 그대로 통과한다
  - [x] 0이 아닌 번호를 가진 템플릿이 스펙 §1.1의 여섯과 같다는 실제 데이터 테스트가 있다
  - [x] P-L 통과
- **Done**: 0d3d4aef11de13cb2db8cf917412174930c1fde8
- **Commit**: `feat(world): 몬스터의 임무 번호를 월드 데이터에 싣는다`
  ```
  원본 구조체의 questnum을 변환기가 읽고 월드 데이터를 다시 만든다.
  살아 있는 몬스터도 이 값을 가진다.

  Refs #396
  ```

### [x] Story 2: 처치 임무의 이벤트와 문구

- **Type**: tdd
- **Goal**: 처치 완료와 이미 완료한 안내를 보내고 그릴 수 있다(G2, 스펙 §3.5).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the wire events and their sentences
  - [x] T2.2 — Add the kill source and the already completed event
    - `packages/shared/src/protocol/questEvents.ts`와 `version.ts`(83)를 고친다. 문구는 원본 줄 번호를 적어 둔다.
  - [x] T2.3 — Render the new event in the client
    - `describeQuestEvent.ts`, `combatLogFilter.ts`, `errorLifetime.ts`의 전수 표에 더한다. develop에 로그 분류표가 있으면 알림으로 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 두 문구가 `creature.c:600-607`의 원문과 글자까지 같다
  - [x] `quest:alreadyCompleted`가 일시 오류를 해제하지 않고, `quest:completed`의 규칙은 그대로라는 단언이 있다
  - [x] P-F·P-L 통과
- **Done**: 62857313a3746b0511e45b34d15b4834b6c532f8
- **Commit**: `feat(shared): 처치 임무의 완료와 안내 이벤트를 더한다`
  ```
  프로토콜 번호를 83으로 올린다.

  Refs #396
  ```

### [x] Story 3: 사망 보상에서 임무를 확정한다

- **Type**: tdd
- **Goal**: 정해진 한 사람의 처치 경험치와 임무 보상이 함께 확정된다(G2, 스펙 §3.2·§3.3).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the recipient rule and the commit
    - 스펙 §3.7의 받을 사람 네 경우와 실패 격리 세 경우, 이미 완료한 경우, 번호가 없는 몬스터를 본다.
  - [x] T3.2 — Add the kill quest rule as a separate module
    - `packages/server/src/quest/killQuest.ts`에 둔다. 완료 판정과 보상은 `quests.ts`를 부른다.
  - [x] T3.3 — Apply the rule in the creature death seam
    - 준비 단계에서 적립 문서에 얹고, 등록 뒤 `syncProficiency`로 전투상태에 대입한다. 관찰자에 임무 결과를 넘긴다. 파일 상단 설명의 단계 목록도 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 임무 몬스터 처치에서 받을 사람의 `register`와 `markCharacterDirty`가 각각 한 번이라는 단언이 있다
  - [x] 전투상태 객체의 참조가 처치 앞뒤로 같고 숙련과 영역 값은 새 문서와 같다는 단언이 있다
  - [x] 번호가 없는 몬스터를 다루는 기존 사망 테스트의 단언이 바뀌지 않았다(관찰자 인자 모양 제외)
  - [x] P-F·P-L 통과
- **Done**: 3e2f462a823ca7f056e16bdd7ce9d00b9494fcba
- **Commit**: `feat(server): 임무 몬스터를 처치하면 완료와 보상을 확정한다`
  ```
  경험치를 받은 사람 중 적 목록의 마지막 한 사람이 받는다. 처치
  경험치와 같은 문서로 한 번에 등록한다.

  Refs #396
  ```

### [x] Story 4: 처치 경로마다 임무 결과를 알린다

- **Type**: tdd
- **Goal**: 어느 쪽으로 죽여도 받은 사람이 스탯 바로 뒤에 결과를 한 번 받는다(G2·G3, 스펙 §3.4).
- **Tasks**:
  - [x] T4.1 — Write failing integration tests for every kill path
    - 실제 조립에서 근접, 기습, 맹공, 공격 주문, 자동 라운드로 죽인다. 행위자가 받는 경우와 다른 사람이 받는 경우, 두 번째 처치의 안내를 본다. 파일은 둘로 나눠도 된다.
  - [x] T4.2 — Collect quest results in the award collectors
    - `tickAwardCollector.ts`, `withOpenerAwards.ts`, `liveWorldWiring.ts`를 고친다.
  - [x] T4.3 — Send the quest results after the stats event
    - `notifyContributors.ts`, `handlers/attack.ts`, `handlers/meleeSkillCreature.ts`, `handlers/executeOffensiveSpell.ts`, `combatRoundNotifier.ts`를 고친다. `strikeCreature`를 부르는 다른 기술도 확인한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T4.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 다섯 경로마다 이벤트 순서, 저장 문서의 완료 기록과 경험치를 단언한다
  - [x] 한 tick에서 라운드 보고서가 둘 이상일 때 임무 이벤트가 한 번이라는 사례가 있다
  - [x] 받지 않은 사람에게 임무 이벤트가 가지 않는다는 단언이 있다
  - [x] `fireCreatureDeath`와 `strikeCreature`를 부르는 곳을 모두 찾아 결과가 전달되는지 적은 표가 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: 17d013721855957be3035196ee189552a042bcee
- **Commit**: `feat(server): 처치 임무의 결과를 받은 사람에게 알린다`
  ```
  Refs #396
  ```

### [x] Story 5: 남은 코드 정리

- **Type**: tdd
- **Goal**: 숙련 성장이 던져도 라운드가 끊기지 않고 낡은 설명이 없다(G4, 스펙 §3.6).
- **Tasks**:
  - [x] T5.1 — Write a failing test for a throwing lookup in weapon growth
  - [x] T5.2 — Isolate the live lookup and the growth calculation
    - `packages/server/src/ws/weaponGrowth.ts`를 고친다.
  - [x] T5.3 — Correct the stale comments and the test title
    - `items/equipStats.ts`, `ws/itemCommandDeps.ts`, `meleeSkillCreature.outcome.test.ts`를 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T5.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 조회와 계산이 각각 던질 때 로그 한 건이 남고 등록과 저장 표시가 없다는 단언이 있다
  - [x] `grep -n 'E6 보류' packages/server/src/items/equipStats.ts` 출력 0줄(exit 1)
  - [x] P-F·P-L 통과
- **Done**: 711d431636ed9d897ce169363bc4924fa8d1f54d
- **Commit**: `fix(server): 무기 숙련 성장의 조회와 계산도 예외를 격리한다`
  ```
  Refs #396
  ```

### [ ] Story 6: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 코드와 원본의 사실에 맞는다(G4).
- **Tasks**:
  - [ ] T6.1 — Update the quest reference with kill quests
    - `docs/specs/quests.md`의 머리말, 갈래 표, 데이터 표의 1번 행, 확정 단계, 와이어, 알려진 차이, D3, 범위 밖을 고친다. 스펙 §1.1의 몬스터 표를 옮긴다.
  - [ ] T6.2 — Update the combat and protocol references
    - `combat.md`의 사망 보상 절과 `transport-protocol.md`의 이벤트, 버전 이력을 고치고 `combat:observed` 하위 설명을 제자리로 옮긴다.
  - [ ] T6.3 — Correct the world regeneration command in the readme
    - `README.md`의 재변환 명령에서 `--pretty`를 뺀다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `quests.md`에 계석치무를 처치해 완료한다는 설명이 없고, 라작과 13번, 받을 사람의 규칙이 있다
  - [ ] `transport-protocol.md`의 top-level `fumble` 설명이 `combat:observed` 항목 아래에 있다
  - [ ] `grep -n 'data/world --pretty' README.md` 출력 0줄(exit 1)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
  - [ ] P-F·P-L 통과
- **Commit**: `docs(specs): 몬스터 처치 임무를 기준 문서에 적는다`
  ```
  Refs #396
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 변환기가 지금 데이터를 그대로 만들지 못한다 | T1.3의 사전 확인으로 새 키의 변화와 가른다 |
| 진행 중인 라운드가 옛 전투상태를 쓴다 | 객체를 바꾸지 않고 값만 대입하며 참조가 같음을 단언한다 |
| 어떤 처치 경로에서 알림이 빠진다 | Story 4의 호출 지점 표와 경로별 통합 테스트로 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: 월드 데이터와 인스턴스가 임무 번호를 가진다
- [ ] G2: 한 사람이 한 번만 보상을 받고, 다시 잡으면 안내만 받는다
- [ ] G3: 다섯 처치 경로의 결과가 같다
- [ ] G4: #396의 남은 LOW가 모두 처리됐고 기준 문서가 맞다
