# Implementation Plan: monster-experience-drain

## Overview

굴리기만 하던 몬스터의 경험치 흡수가 실제로 경험치와 숙련을 빼고, 본인과 방에 알려지게 한다. Story는 셋이다. 전투 틱과 차감(1) → 와이어·통지·클라이언트(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/monster-experience-drain/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #396 (이 토픽이 닫지 않는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `6735a0e4`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/monster-experience-drain/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다. `client/src/components/describeEvent.ts`(777줄)는 800줄을 넘지 않는다. 이미 700줄을 넘은 `combatTick.test.ts`, `combatRoundNotifier.test.ts`, `describeEvent.test.ts`, `combatLogFilter.test.ts`, `events.test.ts`에는 새 사례 묶음을 더하지 않고 새 파일에 둔다. 새 필드 때문에 고치는 기대값은 그 자리에서 고친다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 패거리와 진입 파일은 병행 토픽 #411·#421이 고치는 중이라 건드리지 않는다. 특수공격의 굴림도 바꾸지 않는다.

```bash
git diff --exit-code "$MB" -- data "$S/save" "$S/repo" "$S/family" "$S/ws/fsm" "$S/world/liveCharacterEntry.ts" "$S/ws/familyEntryWiring.ts" "$S/progression/proficiencyLoss.ts" "$S/combat/specialAttack.test.ts" "$S/combat/resolveAttack.test.ts"
```

`$S/combat/specialAttack.ts`와 `$S/combat/resolveAttack.ts`는 주석만 고친다.

### P-T 기존 테스트

기존 단언을 지우지 않는다. `combat:round`의 `melee` 리터럴과 라운드 보고서 리터럴에는 `expDrained: null`만 더한다. 버전을 고정한 단언은 새 번호로 고친다. `ServerEvent` 타입을 모두 나열한 분류표에 새 타입 키를 추가한다. 이때 기존 키와 값은 바꾸지 않는다.

### P-X 계획 밖 변경

그 밖의 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

### P-W 프로토콜 번호

`PROTOCOL_VERSION`은 develop 값 + 1이다(지금 79라서 80). 병합 전에 develop이 앞서면 develop을 받은 뒤 다시 매긴다.

## Story List

### [x] Story 1: 흡수가 경험치와 숙련을 뺀다

- **Type**: tdd
- **Goal**: 흡수가 반격과 사망보다 먼저 라이브 문서에 반영된다(G1·G2, 스펙 §3.1·§3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the combat tick seam
    - 새 `$S/combat/combatTick.expDrain.test.ts`. `makeDeps`에 선택 `drainExperience`를 더해 쓴다.
    - 발동하면 표적 id와 굴린 양으로 한 번, 반격 굴림보다 먼저 불린다. 보고서의 `expDrained`가 반환값이다(양수와 0). 반격으로 몬스터가 죽은 라운드와 표적이 죽는 라운드에서도 불리고, 사망 seam보다 먼저다.
    - 게이트 실패·빗맞음·브레스·시전·매혹·사망 취소 표적에서는 불리지 않고 `expDrained`가 `null`이다. seam이 없으면 발동해도 `null`이고, 있을 때와 없을 때의 굴림 횟수와 인자가 같다.
  - [x] T1.2 — Add the seam to the combat tick
    - `$S/combat/combatTick.ts`: `CombatTickDeps`의 선택 `drainExperience(characterId, rolled) => number`, `CombatRoundReport`의 필수 `expDrained: number | null`. 표적 행동이 정해진 뒤 반격 루프 앞에서 부른다. 시전 치사 분기는 `null`로 보고한다. 파일이 길어지므로 판정은 작은 함수로 뗀다.
    - `specialAttack.ts`와 `resolveAttack.ts`의 "차감은 후속"·"substrate gap" 주석을 지금 동작으로 고친다. 큰 수 상한은 그대로 두고 실제 상한이 seam에 있음을 적는다.
  - [x] T1.3 — Write failing tests for the deduction
    - 새 `$S/ws/experienceDrain.test.ts`: 경험치가 충분할 때, 굴린 양보다 적을 때, 0일 때(문서·저장 표시 불변). 줄어든 숙련이 `lowerProficiency` 결과와 같고, 등록돼 있던 같은 전투상태 객체에 환산값과 영역이 들어가며 THAC0와 HP는 그대로다. 라이브 엔트리가 없으면 0이다. 등록이 던지면 0이고 저장 표시가 없다. 동기화가 던져도 저장 표시를 하고 실제로 뺀 양을 돌려준다. 어떤 경우에도 던지지 않는다.
  - [x] T1.4 — Implement and wire the deduction
    - 새 `$S/ws/experienceDrain.ts`의 `createExperienceDrain`. 라이브 읽기와 계산도 예외 격리 안에 둔다. 단계 순서는 `weaponGrowth.ts`처럼 등록 → 전투상태 동기화 → 저장 표시다. `$S/ws/tickHandlerWiring.ts`가 `createWeaponGrowth`와 같은 재료로 꽂는다.
  - [x] T1.5 — Prove the order through the real wiring
    - 새 `$S/ws/creatureTickLiveWorld.expDrain.integration.test.ts`. 기존 testutil로 흡수와 치사 타격이 한 라운드에 나게 굴림을 정한다. 사망 뒤 경험치와 숙련이 "흡수 → 사망 손실" 순서로 직접 계산한 값과 같고, 반대 순서로 계산한 값과는 다른 입력을 고른다. 저장 표시한 문서와 라이브 문서의 경험치·숙련이 같다. 죽지 않은 라운드도 본다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/combat/combatTick.expDrain.test.ts src/ws/experienceDrain.test.ts src/ws/creatureTickLiveWorld.expDrain.integration.test.ts src/combat/combatTick.test.ts src/combat/specialAttack.test.ts src/combat/resolveAttack.test.ts` exit 0
  - [x] P-F·P-L 통과, `specialAttack.ts`·`resolveAttack.ts`의 diff가 주석 줄뿐이다
- **Done**: d0ce66232cdc0505d072221608ea1c462a39c3b5
- **Commit**: `feat(server): 몬스터의 흡수가 경험치와 숙련을 뺀다`
  ```
  흡수 능력이 있는 몬스터가 때리면 원본처럼 9% 확률로 경험치를 잃고, 같은 양으로
  무기 숙련과 마법 영역이 줄어든다. 반격과 사망보다 먼저 반영하므로 같은 라운드에
  죽으면 줄어든 경험치에서 사망 손실을 센다. 화면 알림은 다음 변경에서 더한다.

  Refs #396
  ```

### [x] Story 2: 흡수를 본인과 방에 알린다

- **Type**: tdd
- **Goal**: 본인은 잃은 양과 새 경험치를, 방의 다른 사람은 흡수 사실을 본다(G3, 스펙 §3.3~§3.5).
- **Tasks**:
  - [x] T2.1 — Write failing schema tests, then extend the protocol
    - 새 `packages/shared/src/protocol/events.expDrain.test.ts`: `melee`의 `expDrained`는 필수이고 `null`·0·양의 정수를 받으며 음수·소수·누락을 거부한다. `cast`에는 이 필드가 없다. `combat:drainObserved`는 `creature`·`target` 모양을 받고 빈 이름과 모르는 키를 거부한다.
    - `combatEvents.ts`와 `events.ts`의 union, `version.ts`(P-W)와 버전 설명 한 문단.
  - [x] T2.2 — Write failing server notice tests, then implement
    - 새 `$S/ws/combatRoundNotifier.expDrain.test.ts`. 순서는 되쓰기 → `combat:drainObserved` → `combat:round` → `character:stats`다. 표적은 관찰 이벤트를 받지 않는다. 피해 0이고 경험치만 줄어도 표적이 `character:stats`를 한 번 받고 새 경험치가 실린다. HP도 줄었으면 역시 한 번이다. 잃은 양이 0이면 이 이유로는 보내지 않는다. 발동하지 않으면 관찰 이벤트가 없다. 몬스터나 표적 이름이 비면 생략한다. 투명한 표적은 감지하는 관찰자에게만 간다. 관찰 전송이 던져도 나머지 단계가 이어진다. 표적이 죽어 다른 방에서 부활해도 관찰 이벤트는 싸운 방에 간다.
    - `$S/ws/combatRoundProjection.ts`가 `expDrained`를 `received`에 싣고 `statsRecipients`에 실제로 잃은 표적을 더한다. 반격만 한 수신자의 이벤트에는 흡수가 나타나지 않는다.
    - `$S/ws/combatRoundNotifier.ts`는 `observerBroadcast.ts`의 `broadcastToObservers`를 표적을 행위자로, `killed: false`로 부른다. 투명 판정을 새로 만들지 않는다.
  - [x] T2.3 — Write failing client tests, then implement
    - 새 `packages/client/src/components/describeEvent.expDrain.test.ts`: `[전투] 이시스 · 피격 30 · 경험치 200 흡수당함`, 0일 때, `null`일 때 기존과 같은 문장, `사망`이 함께 있을 때의 조각 순서, 방 문구 `이시스이(가) 홍길동의 경험치를 갉아먹습니다!`. 전투 로그 분류와 오류 표시 수명도 이 파일에서 확인한다.
    - `describeEvent.ts`, `combatLogFilter.ts`, `transport/errorLifetime.ts`. 방 문구는 P-L을 지키도록 필요하면 새 파일에 둔다. 머리말의 타입 개수와 규칙 설명을 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.expDrain.test.ts src/protocol/events.combat.test.ts` exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/combatRoundNotifier.expDrain.test.ts src/ws/combatRoundNotifier.test.ts src/ws/combatRoundProjection.test.ts` exit 0
  - [x] `pnpm --filter client exec vitest run src/components/describeEvent.expDrain.test.ts src/components/combatLogFilter.test.ts src/transport/errorLifetime.test.ts` exit 0
  - [x] `PROTOCOL_VERSION`이 `origin/develop`의 값 + 1이다
  - [x] P-F·P-L 통과, 고친 기존 테스트의 diff가 P-T의 세 경우뿐이다
- **Done**: 6d826ff903c70daa646d2815581abb1fcade05bf
- **Commit**: `feat(shared): 경험치 흡수를 본인과 같은 방에 알린다`
  ```
  맞은 사람은 전투 요약에서 잃은 경험치를 보고, 같은 방 사람은 흡수당했다는 사실을
  본다. 투명한 사람이 맞은 일은 그 사람을 볼 수 있는 이에게만 보인다.

  Refs #396
  ```

### [ ] Story 3: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 동작과 와이어를 설명한다.
- **Tasks**:
  - [ ] T3.1 — Update the combat reference
    - `docs/specs/combat.md`: 특수공격 표의 에너지드레인 줄, 라운드 보고서와 통지기 순서, §무기 숙련의 하향 목록에 흡수를 더한다. "후속 — 경험치 흡수" 문단과 D5 "후속으로 둔다" 줄, :766의 후속 표시를 지금 동작으로 바꾼다. 스펙 D1~D4 가운데 남길 것을 결정 표에 옮긴다.
  - [ ] T3.2 — Update the wire and equipment references
    - `docs/specs/transport-protocol.md`: `combat:round`의 `expDrained`, `combat:drainObserved`, 버전 이력. `docs/specs/transport-shell.md`: 요약 조각과 로그 분류. `docs/specs/items-equipment.md`: 사망 재조립 폴백에서 숙련 환산값과 영역도 사망 전 값이 남는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -c 'combat:drainObserved' docs/specs/combat.md docs/specs/transport-protocol.md docs/specs/transport-shell.md`의 세 값이 모두 1 이상
  - [ ] `grep -nE '후속 — 경험치 흡수|흡수량 계산만 함' docs/specs/combat.md` 출력 0줄, exit 1
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 몬스터의 경험치 흡수를 문서에 더한다`
  ```
  차감 순서, 숙련 하향, 본인과 방의 알림을 적는다.

  Refs #396
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 난수 순서가 바뀌어 기존 전투가 달라진다 | 굴림 코드는 주석만 고친다. T1.1이 굴림 횟수와 인자를 비교한다 |
| 사망 손실이 흡수 전 경험치에서 계산된다 | T1.5가 두 순서의 값이 다른 입력으로 확인한다 |
| 경험치만 바뀐 라운드에서 화면이 옛 값을 보인다 | T2.2가 피해 0 사례로 `character:stats`를 확인한다 |
| 투명한 사람의 이름이 방에 샌다 | 기존 관찰 통지 필터를 그대로 쓴다(T2.2) |
| 병행 토픽과 프로토콜 번호가 겹친다 | P-W가 병합 전에 다시 매긴다. 지금 진행 중인 두 토픽은 와이어를 바꾸지 않는다 |

## Overall Acceptance Criteria

- [ ] G1: 흡수가 발동하면 가진 만큼까지 경험치가 줄고, 준 양으로 숙련이 준다. 난수 소비가 그대로다
- [ ] G2: 실제 조립에서 흡수가 반격과 사망보다 먼저 반영된다
- [ ] G3: 본인은 양과 새 경험치를, 방의 다른 사람은 사실을 본다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
