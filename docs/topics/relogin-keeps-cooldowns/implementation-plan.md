# Implementation Plan: relogin-keeps-cooldowns

## Overview

세션이 끝난 뒤 다시 로그인해도 남은 대기 시간이 이어지게 한다. Story는 셋이다. 숨어·두루마리·자물쇠 저장소를 비우지 않기(1) → 전투상태의 대기를 기억하고 잇기(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/relogin-keeps-cooldowns/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #426 (이 토픽이 닫는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `40035f14`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/relogin-keeps-cooldowns/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다. `$S/ws/liveEntryWiring.ts`(141줄)는 220줄, `$S/ws/liveWorldWiring.ts`(610줄)는 620줄을 넘지 않는다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 병행 토픽이 전투 틱(#396)과 메모 전달(#386)을 고치는 중이라 그 파일을 건드리지 않는다.

```bash
git diff --exit-code "$MB" -- packages/client packages/shared data "$S/save" "$S/repo" "$S/character" "$S/world" "$S/combat/combatTick.ts" "$S/combat/playerState.ts" "$S/ws/fsm/sessionFsm.ts" "$S/ws/sessionLifecycle.ts" "$S/ws/sessionRegistry.ts" "$S/ws/liveSessionLifecycleAdapter.ts"
```

### P-T 기존 테스트

"종결이 대기를 지운다"를 단언하는 아래 사례만 새 규칙에 맞게 뒤집거나 지운다. 그 밖의 기존 단언은 고치거나 지우지 않는다.

- `$S/ws/liveWorldWiring.visibility.test.ts`의 `세션 종결(entry.release)은 숨어 대기를 지운다(#247 D4)`
- `$S/ws/liveWorldWiring.pickCooldowns.test.ts`의 `entry.release가 그 캐릭터의 따기 대기를 지운다`
- `$S/ws/liveWorldWiring.readCooldowns.test.ts`에서 종결 뒤 0을 보는 사례
- `$S/ws/hideCooldowns.test.ts`·`readCooldowns.test.ts`·`pickCooldowns.test.ts`의 `clear` 사례(함수가 없어지므로 지운다)

`$S/ws/fsm/takeoverHarness.testutil.ts`는 래퍼 인자에 맞춰 고친다. `HideCooldowns`를 손으로 만든 테스트 대역에 `clear`가 있어 타입이 깨지면 그 줄만 지운다.

### P-X 계획 밖 변경

위에 없는 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 숨어·두루마리·자물쇠 대기를 비우지 않는다

- **Type**: tdd
- **Goal**: 세 대기가 세션 종결을 넘겨 이어진다(G1, 스펙 §3.2).
- **Tasks**:
  - [x] T1.1 — Flip the tests that expect the cooldowns to be cleared
    - P-T의 세 배선 테스트를 "`entry.release` 뒤에도 남은 초가 그대로"로 바꾸고, 다시 `hydrate`·`place`한 뒤에도 같은지 본다. 시계가 만료 시각에 이르면 0이고, 다른 캐릭터의 남은 초는 0이다.
  - [x] T1.2 — Stop clearing the stores
    - `$S/ws/liveEntryWiring.ts`의 `releaseStores` 인자와 호출, `$S/ws/liveWorldWiring.ts:347`의 전달을 지운다. `HideCooldowns.clear`와 구현, 쓰지 않게 된 테스트 대역을 지운다.
    - `hideCooldowns.ts`·`readCooldowns.ts`·`pickCooldowns.ts`·`hideWiring.ts`·`liveWorldWiring.ts`의 "세션 종결이 지운다" 주석을 "메모리에만 두고 종결을 넘겨 이어진다"로 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -rn 'releaseStores' packages/server/src --include='*.ts'` 출력 0줄
  - [x] P-F·P-L 통과
- **Done**: b7d65f2c3a9dc6cb459717cedbe558616fefdc46
- **Commit**: `fix(server): 다시 로그인해도 숨기·읽기·자물쇠 대기가 이어진다`
  ```
  세션이 끝날 때 세 대기를 비워서, 다시 로그인하면 기다리지 않고 바로 쓸 수 있었다.
  원본은 대기를 저장해 이어 간다. 살펴보기·추적처럼 메모리에 남겨 둔다.

  Refs #426
  ```

### [x] Story 2: 공격·주문·기술 대기와 매혹이 이어진다

- **Type**: tdd
- **Goal**: 전투상태의 다섯 만료 시각이 세션 종결을 넘겨 이어진다(G1·G2·G3, 스펙 §3.1).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the record
    - 새 `$S/combat/combatTimerMemory.test.ts`. 다섯 값 각각이 지금보다 뒤면 돌아오고, 지금과 같거나 앞이면 버려진다. 섞여 있으면 뒤인 것만 온다. 모두 지났으면 기록이 없고, 전에 있던 그 캐릭터의 기록도 지운다. 꺼내면 지워져 두 번째는 없음이다. 기억한 뒤 시간이 지나 만료된 값은 꺼낼 때 빠진다. 캐릭터끼리 섞이지 않는다. 다른 캐릭터를 기억할 때 모두 만료된 기록이 버려진다(크기를 볼 수 있는 읽기 전용 값으로 확인). 기억한 뒤 원래 전투상태를 바꿔도 기록이 바뀌지 않는다. 없던 선택 필드(`nextKickAt`·`nextTurnAt`)는 결과에 키가 없다.
    - `charmedUntil`은 매혹 판정이 `>=`이므로 지금과 같은 값도 살아 있다. 이 필드만 경계가 다르다. 대기 넷은 지금과 같으면 끝난 것이다.
  - [x] T2.2 — Implement the record
    - 새 `$S/combat/combatTimerMemory.ts`. 시각은 인자로 받는다. 다룰 필드는 한 곳에만 적고 타입을 거기서 끌어낸다. `ws`를 import하지 않는다.
  - [x] T2.3 — Write failing tests for the entry wrapper
    - 새 `$S/ws/liveEntryWiring.combatTimers.test.ts`. 실제 진입 코어와 전투 레지스트리를 쓴다.
    - `release` → `hydrate` → `place` 뒤 다섯 값이 끝날 때와 같다. 체력·도력은 문서의 값이고 `charmList`·`charmedPlayers`는 빈 배열이다. 첫 로그인은 0이다. 끊긴 세션의 재연결(등록된 상태가 있음)은 `toCarry` 값을 쓰고 기록이 끼어들지 않는다. 전투상태가 없는 캐릭터의 `release`는 던지지 않는다.
    - 기억하기가 던져도 점유 해제와 전투상태 제거가 끝나고 로그가 한 번 남는다. 꺼내기가 던져도 대기 없이 등록되고 로그가 한 번 남는다.
    - 접속 중 재로그인: `takeoverHarness.testutil.ts`로 새 사례를 `$S/ws/fsm/sessionFsm.takeoverTimers.test.ts`에 둔다. 옛 세션의 `nextAttackAt`·`nextCastAt`·`nextTurnAt`이 새 전투상태에 있고, 몬스터의 적 목록에서는 빠져 있다.
  - [x] T2.4 — Wire the record into the wrapper
    - `$S/ws/liveEntryWiring.ts`: `release`는 전투상태를 지우기 직전에 기억하고, `place`는 등록된 상태가 없을 때만 꺼내 조립 결과에 얹는다. 기록 객체는 `$S/ws/liveWorldWiring.ts`가 한 번 만들어 넘기거나 래퍼가 한 번 만든다. 예외는 `logger`에만 남긴다.
    - 파일의 주석에서 "최초 입장은 `nextAttackAt`이 0"과 `combat/assemblePlayerCombatState.ts`·`combat/playerState.ts`의 관련 설명 가운데 틀리게 된 것을 고친다. `playerState.ts`는 동결이므로 고칠 곳이 있으면 P-X로 보고한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/combat/combatTimerMemory.test.ts src/ws/liveEntryWiring.combatTimers.test.ts src/ws/fsm/sessionFsm.takeoverTimers.test.ts src/ws/fsm/sessionFsm.takeover.test.ts src/ws/pluginLiveWorld.test.ts` exit 0
  - [x] `grep -n "from '../ws" packages/server/src/combat/combatTimerMemory.ts` 출력 0줄
  - [x] P-F·P-L 통과
- **Done**: c71927aa928707c8e202b37bc49e2ce6e59a88c2
- **Commit**: `fix(server): 다시 로그인해도 공격·주문·기술 대기와 매혹이 이어진다`
  ```
  세션이 끝나면 전투상태를 지우면서 대기 시간도 함께 사라져, 긴 기술을 쓴 직후
  다시 로그인하면 바로 또 쓸 수 있었다. 남은 만료 시각만 메모리에 기억했다가
  다시 들어올 때 잇는다. 체력·도력과 적대 정리는 그대로다.

  Refs #426
  ```

### [ ] Story 3: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 대기 시간이 이어진다고 적는다.
- **Tasks**:
  - [ ] T3.1 — Update the reference documents
    - `docs/specs/live-world-foundation.md`의 "재로그인이 지우는 상태"를 매혹한 목록과 적 목록·원장만 남기고 고친다. 결정 표에 스펙 D1~D4 가운데 남길 것을 옮긴다.
    - `docs/specs/combat.md`(:693-695, :705-716), `docs/specs/class-skills.md`(:346, :425, :526, :577), `docs/specs/character-flags.md`(:186), `docs/specs/items-equipment.md`(:517), `docs/specs/door-commands.md`(:150)에서 세션 종결로 대기가 사라진다는 설명을 고친다. 서버를 다시 시작하면 사라진다는 것과 나가 있는 동안에도 대기가 줄어든다는 것을 원본과의 차이로 적는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -c 'combatTimerMemory' docs/specs/combat.md` 출력이 1 이상
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 다시 로그인할 때 이어지는 대기 시간을 문서에 더한다`
  ```
  대기 시간은 세션이 끝나도 메모리에 남아 이어지고, 서버를 다시 시작하면 사라진다.

  Refs #426
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 재연결이 기록으로 덮여 진행 중 대기가 옛 값으로 돌아간다 | 등록된 상태가 없을 때만 꺼낸다. T2.3이 확인한다 |
| 기억하기 실패가 종결을 막아 점유가 남는다 | 예외를 밖으로 내지 않는다. T2.3이 던지는 경우를 본다 |
| 기록이 계속 쌓인다 | 기억할 때 만료된 기록을 버린다. T2.1이 크기를 본다 |
| 매혹의 경계가 대기와 다르다 | T2.1이 같은 시각의 두 경우를 각각 본다 |

## Overall Acceptance Criteria

- [ ] G1: 여덟 값이 세션 종결을 넘겨 같은 만료 시각으로 이어진다
- [ ] G2: 지난 값은 잇지 않고 기록은 숫자만 담는다
- [ ] G3: 재연결·첫 로그인·체력·도력·적대 정리가 그대로다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
