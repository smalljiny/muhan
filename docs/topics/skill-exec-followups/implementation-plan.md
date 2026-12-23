# Implementation Plan: skill-exec-followups

## Overview

직업 기술의 공통 실행 단계를 중립 모듈로 옮기고, 자기 강화의 두 투영 경로를 테스트로 견주고, 이름과 문구를 맞춘다. Story는 넷이다. 중립 모듈(1) → 결과 타입과 이름(2) → 자기 강화의 대조 테스트와 이름(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/skill-exec-followups/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #357, #334

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/skill-exec-followups/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
H=packages/server/src/ws/handlers
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘는 파일은 줄 수를 늘리지 않는다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- data packages/client packages/shared/src/protocol packages/shared/src/schema "$S/combat/meleeSkill.ts" "$S/combat/turnCooldownSkill.ts" "$S/combat/selfBuffModifiers.ts" "$S/magic/buffEffects.ts" "$H/attack.ts" "$H/attackPlayer.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 테스트 파일의 이름, import 경로, 바뀐 식별자, 주석은 고칠 수 있다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 공통 실행 단계를 중립 모듈로 옮긴다

- **Type**: refactor
- **Goal**: 대기 공유 기술 핸들러가 `ws/handlers/meleeSkill*.ts`에서 아무것도 가져오지 않는다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Rename the shared execution module and its names
    - `git mv`로 `$H/meleeSkillExecCommon.ts`를 `$H/skillExecCommon.ts`로, `$H/meleeSkillExecCommon.generic.test.ts`를 `$H/skillExecCommon.test.ts`로 옮긴다. 함수와 타입 이름은 스펙 §3.1 표대로 바꾸고 본문은 바꾸지 않는다. 타입 매개변수 기본값(D1)과 `skillAttacker`의 자리(D6)는 그대로 둔다.
  - [x] T1.2 — Move the creature strike step into its own module
    - `$H/skillStrike.ts`를 만들어 `strikeCreature`와 `CreatureStrike`를 본문 그대로 옮긴다. `notifyWeaponGrowth`는 `$H/meleeSkillCreature.ts`에 남긴다.
  - [x] T1.3 — Update every import and comment that names the old module
    - 가져오는 쪽과 `packages/server/src`의 주석을 모두 새 이름에 맞춘다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/skillExecCommon.test.ts src/ws/handlers/meleeSkill src/ws/handlers/turnCooldownSkill src/ws/meleeSkill` exit 0
  - [x] `grep -rnE 'meleeSkillExecCommon|startMeleeSkill|rejectMeleeSkill|respondMeleeSkill|PreparedMeleeSkill|MeleeSkillAttacker' packages/server/src --include='*.ts'` 출력 0줄(exit 1)
  - [x] `grep -nE "from '\./meleeSkill" packages/server/src/ws/handlers/turnCooldownSkill.ts packages/server/src/ws/handlers/skillExecCommon.ts packages/server/src/ws/handlers/skillStrike.ts` 출력 0줄(exit 1)
  - [x] `grep -rln 'export function strikeCreature' packages/server/src` 출력이 `packages/server/src/ws/handlers/skillStrike.ts` 한 줄이다(exit 0)
  - [x] `git diff -M "$MB"`에서 옮긴 함수의 본문은 식별자 이름만 다르다
  - [x] P-F·P-L 통과
- **Done**: 10fc95e26ba53127883df10be7fac5f312457fee
- **Commit**: `refactor(server): 직업 기술의 공통 실행 단계를 중립 모듈로 옮긴다`
  ```
  대기 공유 기술이 근접 기술 이름의 모듈에서 실행 단계와 타격 단계를
  가져오고 있었다.

  Refs #357
  ```

### [x] Story 2: 기술 응답의 결과 타입을 좁힌다

- **Type**: refactor
- **Goal**: 응답 함수가 두 기술 결과만 받고, `TurnCooldownTarget`이 판정 입력만 가리킨다(G2, G3, G5의 라우터 설명, 스펙 §3.2·§3.3·§3.5).
- **Tasks**:
  - [x] T2.1 — Narrow the result parameter to the two skill result events
    - `$H/skillExecCommon.ts`의 `respondSkill`을 스펙 §3.2대로 고친다. `$H/skillExecCommon.test.ts`에 다른 이벤트를 넘기면 타입 오류인 사례를 `@ts-expect-error`로 더한다.
  - [x] T2.2 — Rename the wire target type and document the router field
    - `$H/turnCooldownSkillEvents.ts`의 타입을 `TurnCooldownWireTarget`으로 바꾼다. `$S/ws/router.ts`의 `turnCooldownSkill`에 한 줄 설명을 단다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/skillExecCommon.test.ts src/ws/handlers/turnCooldownSkill` exit 0
  - [x] `result`의 타입을 `ServerEvent`로 잠시 되돌리면 `pnpm --filter server type-check`가 `@ts-expect-error` 줄에서 실패한 기록이 로컬 폴더에 있다. 바꾼 코드는 되돌렸다
  - [x] `grep -rn 'TurnCooldownTarget' packages/server/src/ws --include='*.ts'` 출력 0줄(exit 1)
  - [x] `grep -B1 'readonly turnCooldownSkill?' packages/server/src/ws/router.ts | head -1` 출력이 주석 줄이다(exit 0)
  - [x] P-F·P-L 통과
- **Done**: 64f5708f5d6f3eba2ced5dbd68f1e35ce117a47f
- **Commit**: `refactor(server): 기술 응답이 두 기술의 결과만 받게 한다`
  ```
  아무 서버 이벤트나 결과로 넘길 수 있었다. 판정 입력과 이름이 같던
  와이어 대상 타입도 구분한다.

  Refs #357
  ```

### [x] Story 3: 자기 강화의 두 투영 경로를 견준다

- **Type**: refactor
- **Goal**: 시각 경로와 플래그 경로가 같은 능력치를 내는 것을 property 테스트가 확인하고, 이름과 로그 문구가 여섯 효과를 함께 가리킨다(G4, G5, 스펙 §3.4·§3.5).
- **Tasks**:
  - [x] T3.1 — Add a property test comparing both projection paths
    - `$S/combat/selfBuffProjection.property.test.ts`를 스펙 §3.4대로 만든다. 고치기 전에도 통과하는 회귀 확인용이다.
  - [x] T3.2 — Rename the switched-off effect type
    - `packages/shared/src/progression/upDmg.ts`의 `UpDmgOff`를 `TimedSkillOff`로 바꾸고 주석을 맞춘다. `packages/shared/src/progression/selfBuffs.ts`의 사용처를 고친다.
  - [x] T3.3 — Generalize the expiry log messages and the flag table
    - `$S/ws/upDmgExpiry.ts`와 `$S/ws/upDmgExpiryWiring.ts`의 로그 문구를 `시한 기술 만료`로 시작하게 한다. `$S/character/flags.ts` 머리 주석의 비트 소유 표에 자기 강화 다섯 비트와 출처 `selfBuffs`를 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/combat/selfBuffProjection src/ws/upDmgExpiry src/character/flags` exit 0
  - [x] `isSelfBuffActive`의 `now <= until`을 `now < until`로 바꾼 것만으로는 두 경로가 함께 바뀌어 통과한다. `SELF_BUFF_FLAG`의 두 비트를 맞바꾸는 것도 쓰는 쪽과 읽는 쪽이 같은 표를 보아 통과한다(실측). 그래서 쓰는 쪽 `projectBuffFlags`에서만 두 비트를 맞바꾼 코드에서 property 테스트가 실패한 기록이 로컬 폴더에 있다. 바꾼 코드는 되돌렸다(P-F 통과)
  - [x] `grep -rn 'upDmg 만료' packages/server/src --include='*.ts'` 출력 0줄(exit 1)
  - [x] `grep -rnw 'UpDmgOff' packages --include='*.ts' --exclude-dir=node_modules --exclude-dir=dist` 출력 0줄(exit 1)
  - [x] `git diff "$MB" -- packages/server/src/character/flags.ts`에서 바뀐 줄이 모두 주석이고, 다섯 비트 이름(PHASTE·PPRAYD·PPOWER·PSLAYE·PMEDIT)이 표에 있다
  - [x] P-F·P-L 통과
- **Done**: 905c417e83e87b68f948d45649cc54cc9ecf7a54
- **Commit**: `refactor(server): 자기 강화의 두 능력치 경로를 견주고 이름을 맞춘다`
  ```
  시각으로 읽는 경로와 플래그로 읽는 경로가 같은 값을 내는지 직접 보는
  테스트가 없었다. 만료 로그와 타입 이름은 잠력격발만 가리키고 있었다.

  Refs #334
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 모듈 위치와 이름을 적는다(G5, 스펙 §3.5).
- **Tasks**:
  - [ ] T4.1 — Update the module tables and the reuse decision
    - `docs/specs/class-skills.md`: 두 모듈 표의 `meleeSkillExecCommon.ts`를 `skillExecCommon.ts`로 고치고 `skillStrike.ts` 행이나 언급을 더한다. D14 행과 테스트 행의 파일 이름도 맞춘다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -rnE 'meleeSkillExecCommon|respondMeleeSkill|startMeleeSkill|rejectMeleeSkill' docs/specs` 출력 0줄(exit 1)
  - [ ] `grep -c 'skillStrike' docs/specs/class-skills.md` 출력이 1 이상이다(exit 0)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 직업 기술 공통 모듈의 위치를 맞춘다`
  ```
  Refs #357
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 이름을 바꾸다 근접 기술의 동작이 달라진다 | 본문을 바꾸지 않고 기존 단언을 고치지 않는다. 옮긴 diff를 식별자 단위로 확인한다 |
| 타격 단계를 옮기다 순환 의존이 생긴다 | 새 모듈은 `meleeSkill*.ts`를 가져오지 않는다. `pnpm deps:check`가 본다 |
| 라우터를 함께 고치는 다른 브랜치와 충돌한다 | 한 줄 주석만 더하고 P-B로 받아 정리한다 |

## Overall Acceptance Criteria

- [ ] G1: 대기 공유 기술 핸들러가 중립 모듈만 가져온다
- [ ] G2: 응답 함수에 다른 이벤트를 넘기면 타입 오류다
- [ ] G3: `TurnCooldownTarget`은 판정 입력만 가리킨다
- [ ] G4: 두 경로 대조 property 테스트가 있고 한쪽 경로의 비트만 맞바꾸면 실패한다
- [ ] G5: 로그 문구, 타입 이름, 라우터 설명, 기준 문서가 고쳐졌다
