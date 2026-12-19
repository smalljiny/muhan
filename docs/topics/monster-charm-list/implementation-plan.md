# Implementation Plan: monster-charm-list

## Overview
플레이어가 몬스터에게 건 이혼대법(SCHARM)의 효과를 원본 매혹 목록(charm list)으로 이식한다. 플레이어 전투상태(`PlayerCombatState`)에 세션 단위 목록 `charmList`를 두고 재조립 이월(`toCarry`)로 유지한다. 이혼대법이 몬스터에게 적용되면 시전자 목록에 몬스터 이름을 넣고(Story 1), 몬스터 라운드에서 표적이 "그 몬스터를 매혹한 사람"이고 몬스터에 MCHARM이 있으면 굴림은 소비한 채 시전·근접을 억제하며 기존 MCHARM blanket no-cast 근사를 없앤다(Story 2). 몬스터가 플레이어에게 처치되면 처치자 목록에서 이름을 지운다(Story 3). 마지막으로 참조 문서의 미이식 서술을 고친다(Story 4). 네 Story는 한 워크트리에서 순서대로 실행하며, 각 Story는 단독 커밋으로 빌드·테스트가 통과한다.

### 처치자 정리 경로 결정 (스펙 §3.4)
`fireCreatureDeath` seam(`(dead, room, now)`)은 확장하지 **않는다**. 처치자를 아는 세 처치 지점에서 공용 헬퍼 `forgetCharmOnKill(killer, dead)`(`combat/charmList.ts`)를 부른다.

| 처치 지점 | 파일 | 처치자 | 호출 위치 |
|---|---|---|---|
| 몬스터 라운드 반격 처치 | `packages/server/src/combat/combatTick.ts` | 반격 루프의 `player`(레지스트리 등록 객체) | `creature.hpcur < 1` 분기에서 `fireDeath` 직전 |
| 플레이어 오프너 처치 | `packages/server/src/combat/initiateAttack.ts` | `attacker.state`(공격 핸들러가 등록한 객체) | 몬스터 경로 `if (outcome.died)`에서 `fireDeath` 직전 |
| 공격 주문 처치(CAST·SCROLL·WAND) | `packages/server/src/ws/handlers/executeOffensiveSpell.ts` | `castAtCreature`의 `state`(등록 객체) | `withOpenerAwards` 반환 뒤 `result.kind === 'hit' && result.outcome.died`일 때, `writeBackCaster` 앞 |

근거:
- 모든 몬스터 사망은 `fireDeath`(`combat/resolveAttack.ts:269`)를 거치고, 그 호출자는 위 세 곳(반격·오프너·`offensiveSpell`)뿐이다(`grep fireDeath(` 결과). 처치자가 없는 몬스터 사망 경로는 현재 없다.
- 공격 주문 경로는 `offensiveSpell`이 `Caster`(전투상태 참조 없음)만 받으므로, seam이나 `fireDeath`에 처치자를 실으려면 `OffensiveSpellRequest`·`castOffensiveAt`까지 전투상태를 새로 꿰어야 한다. 처치 지점 정리는 이미 등록 전투상태를 쥔 곳에서 끝나고 seam 시그니처(`ResolveContext`·`DeathSeams`·테스트 유틸 다수)를 바꾸지 않는다.
- `fireCreatureDeath`는 전투 레지스트리 전투상태를 교체하지 않는다(라이브 레지스트리만 재등록). 등록 객체에 대입한 `charmList`는 이후 `writeBackCaster` → `refreshCombatState`의 `toCarry`로 이어진다.
- 원본 `die()`는 정리를 앞쪽(`creature.c:360-361`)에서 한다. 반격·오프너는 `fireDeath` 직전에 부르고, 공격 주문은 `fireDeath`가 실행 코어 안에서 이미 끝난 뒤 부른다. seam이 `charmList`를 읽지 않으므로 순서 차이는 관측되지 않는다.

## Spec Reference
> Based on: `docs/topics/monster-charm-list/spec.md`

## Story List

### [x] Story 1: 매혹 목록 상태와 이혼대법 적용 시 추가
- **Type**: tdd
- **Goal**: `PlayerCombatState.charmList`와 순수 목록 연산을 두고 재조립 이월로 유지하며, 이혼대법이 몬스터에게 적용되면 시전자 등록 전투상태 목록에 몬스터 이름을 넣는다.
- **Tasks**:
  - [x] T1.1 — Add pure charm list operations in combat/charmList.ts
    - 새 파일 `packages/server/src/combat/charmList.ts`: `addCharm(list, name)`(없을 때만 끝에 추가, 항상 새 배열 반환), `isCharmed(list, name)`, `removeCharm(list, name)`(첫 일치 하나만 제거, 새 배열 반환). 입력 배열을 변형하지 않는다.
    - 테스트 `packages/server/src/combat/charmList.test.ts`: 추가·중복 무시·입력 불변·첫 일치 하나만 제거·없는 이름 제거 시 내용 동일.
  - [x] T1.2 — Add charmList to PlayerCombatState and initialize it to []
    - `packages/server/src/combat/playerState.ts`: `charmList: readonly string[]`(재대입 가능한 가변 필드, readonly 배열 — `nextCastAt`과 같은 가변 carve-out 주석, 저장하지 않음 명시). `toPlayerCombatState`는 `charmList: []`.
  - [x] T1.3 — Carry charmList through toCarry and CombatStateCarry
    - `packages/server/src/combat/assemblePlayerCombatState.ts`: `CombatStateCarry`에 `'charmList'` 추가, `toCarry`가 `charmList`를 싣는다. "4필드" 주석을 5필드로 고친다.
    - 플레이어 사망 부활 재조립(`ws/assembleDeathSeams.ts` `{ ...toCarry(dead), hpCurrent, mpCurrent }`)은 코드 변경 없이 목록을 이어받는다(원본 `extr`는 접속 단위라 사망으로 지워지지 않는다).
  - [x] T1.4 — Add charmList: [] to every fixture flagged by server type-check
    - `pnpm --filter server type-check`가 보고하는 모든 `PlayerCombatState`·`CombatStateCarry` 리터럴(테스트·testutil 포함, `nextCastAt:` 보유 파일 약 45개)에 `charmList: []`를 넣는다. 값 의미를 바꾸지 않는다.
  - [x] T1.5 — Add caster charm entry in executeDebuffSpell on applied charm
    - `packages/server/src/ws/handlers/executeDebuffSpell.ts` 2단계(몬스터 반영): `result.kind === 'applied' && rule.effect === 'charm'`이면 등록된 `state`에 `state.charmList = addCharm(state.charmList, creature.name)`. `writeBackCaster` 앞이라 재조립이 목록을 이어받는다. 헤더 주석에 단계 추가.
    - POTION은 대상 없는 지목이라 실행기에 닿지 않는다(헤더 D12) — 별도 분기를 두지 않는다.
  - [x] T1.6 — Test charm entry for cast and item paths in executeDebuffSpell
    - `packages/server/src/ws/handlers/executeDebuffSpell.test.ts`: CAST 적용 → 실행 뒤 `combatRegistry.get(casterId).charmList`에 `creature.name` 1개; 같은 몬스터 재적용 → 여전히 1개; 반탄(`resisted`)·spell_fail → 빈 목록; 혼동(befuddle) 적용 → 빈 목록; SCROLL 또는 WAND 경로 적용 → 목록에 추가.
    - `packages/server/src/combat/assemblePlayerCombatState.test.ts`: 최초 조립 `charmList`가 `[]`, carry로 넘긴 목록이 재조립 뒤 그대로.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/combat/charmList.test.ts src/combat/assemblePlayerCombatState.test.ts src/ws/handlers/executeDebuffSpell.test.ts` 통과
  - [x] 이혼대법 CAST 적용 뒤 시전자 등록 전투상태 `charmList`에 몬스터 이름이 정확히 1개 있다(재적용해도 1개) — 테스트로 확인
  - [x] SCROLL 또는 WAND 경로 적용도 목록에 넣는다 — 테스트로 확인
  - [x] 반탄·spell_fail·혼동 적용은 목록을 바꾸지 않는다 — 테스트로 확인
  - [x] `toCarry`가 `charmList`를 싣고 재조립 뒤 유지된다 — 테스트로 확인
  - [x] `grep -rn 'charmList' packages/shared/src` 가 exit 1, 출력 없음(`Character` 스키마·저장소에 넣지 않음)
  - [x] `pnpm --filter server type-check` 통과
  - [x] `pnpm --filter server test` 전체 통과(기존 동작 보존)
- **Done**: c66387396f92857fbeaaf2bf5f826d7a0b7a732e
- **Commit**: `feat(server): 이혼대법 성공 시 시전자 매혹 목록에 몬스터 이름을 넣는다`
  ```
  PlayerCombatState에 세션 단위 매혹 목록(charmList)을 두고 재조립 이월로
  유지한다. 저장하지 않는다. 원본 magic8.c charm()의 add_charm_crt.
  ```

### [x] Story 2: 몬스터 라운드에서 매혹한 시전자 대상 시전·근접 억제
- **Type**: tdd
- **Goal**: 표적이 그 몬스터 이름을 매혹 목록에 가진 플레이어이고 몬스터에 MCHARM이 있으면 시전 확률·근접 명중 굴림을 소비한 뒤 시전하지 않고 빗나감으로 처리하며, MCHARM blanket no-cast 근사를 없앤다.
- **Depends on**: Story 1 (`charmList`·`isCharmed`)
- **Tasks**:
  - [x] T2.1 — Write failing combatTick tests for charm suppression and roll order
    - `packages/server/src/combat/combatTick.test.ts`(또는 새 `combatTick.charm.test.ts`, 기존 `makeCreature`·testutil 재사용):
      - (a) MMAGIC+MCHARM, 표적 `charmList`에 몬스터 이름: 시전 굴림 `rng(1,100)`이 시전 확률 이하여도 `castSpell` 미호출, 이어 근접 명중 굴림 `rng(1,20)` 1개 소비, `received` 결과 `hit:false, damage:0`, 표적 HP 불변, 특수공격·피해 굴림 없음(rng 호출 열 전체 일치), 반격은 기존대로.
      - (b) MMAGIC+MCHARM, 표적 목록이 비어 있음(또는 다른 이름): 시전 굴림 통과 시 `castSpell` 호출(blanket 근사 제거).
      - (c) 이름은 목록에 있으나 MCHARM 없음: 평소대로 시전·근접.
      - (d) 매혹한 플레이어가 두 번째 적이고 첫 present 적이 다른 플레이어: 첫 적에게 평소대로 근접 명중·피해.
      - (e) 사망 취소 상태 표적(라운드 시작 HP<1) + 매혹: `rollHit` 굴림 1개 소비, 라운드 끝 사망 seam 미실행.
      - (f) `autoFlee` 주입 + 매혹 빗나감: `profile`·`execute` 미호출.
    - 기존 케이스 `MMAGIC + MCHARM이면 시전 억제 (근접 진행, 굴림 미소비)`(combatTick.test.ts:359)를 새 의미(목록 없는 표적 → 시전 굴림 소비)로 고친다.
  - [x] T2.2 — Compute charmed flag once per round in createCombatTick
    - `packages/server/src/combat/combatTick.ts`: `target` 확정 뒤 `const charmed = isCharmed(target.charmList, creature.name) && F_ISSET(creature.flags, MCHARM)` 1회 계산.
  - [x] T2.3 — Roll cast chance first and skip the cast when charmed
    - MMAGIC 분기에서 `!F_ISSET(creature.flags, MCHARM)` 조건 삭제. `deps.rng(1, 100)`을 먼저 굴리고 `roll <= MONSTER_SPELL_CAST_CHANCE && !charmed`일 때만 시전. "MCHARM 단순화" 주석을 이식 동작 서술로 교체.
  - [x] T2.4 — Turn melee into a miss after the hit roll when charmed
    - `targetAction`에 `charmed` 인자 추가: `castIncoming === null`이고 `charmed`면 `rollHit(toCombatant(creature), toCombatant(target), ctx.rng)`를 소비만 하고 `{ incoming: { kind: 'melee', outcome: noDamageOutcome(false) }, pendingTargetDeath: false }` 반환. 일반 표적·사망 취소 표적 두 분기에 같은 규칙. 반격 순서·사망 판정·자동 도주 조건 식은 바꾸지 않는다.
    - 파일 머리 JSDoc에 "매혹 억제" 절 추가(update.c:343-383 근거, 굴림 순서 D4).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/combat/` 통과(T2.1 (a)~(f) 포함)
  - [x] 매혹 표적: 시전 굴림·근접 명중 굴림이 소비되고 시전 미발생·빗나감·피해 0 — rng 호출 열로 확인
  - [x] 목록에 없는 표적에게 MCHARM 몬스터가 시전한다 — 테스트로 확인
  - [x] 매혹 빗나감에서 특수공격 굴림·자동 도주 판정이 없다 — 테스트로 확인
  - [x] 반격 순서·라운드 끝 사망 판정·보고 1회 규칙 보존 — 기존 `combatTick*.test.ts` 전부 통과
  - [x] `grep -n '!F_ISSET(creature.flags, MCHARM)' packages/server/src/combat/combatTick.ts` 가 exit 1, 출력 없음
  - [x] `pnpm --filter server type-check` 통과, `pnpm --filter server test` 전체 통과
- **Done**: a00ed132c194bd52c9efa540f215b27216a68c66
- **Commit**: `feat(server): 매혹한 시전자를 표적으로 한 몬스터의 시전·근접을 억제한다`
  ```
  원본 update.c의 p = is_charm_crt && MCHARM을 라운드마다 계산한다.
  시전 확률·근접 명중 굴림은 소비하고 시전하지 않거나 빗나감으로 처리한다.
  MCHARM이면 누구에게도 시전하지 않던 근사를 없앤다.
  ```

### [x] Story 3: 몬스터 처치 시 처치자 매혹 목록 정리
- **Type**: tdd
- **Goal**: 몬스터가 플레이어에게 처치되면(반격·오프너·공격 주문) 처치자 등록 전투상태의 `charmList`에서 그 몬스터 이름 하나를 지우고, 다른 플레이어 목록과 MCHARM 만료 경로는 건드리지 않는다.
- **Depends on**: Story 1 (`charmList`·`removeCharm`). Story 2와 독립이나 순서상 뒤에 둔다.
- **Tasks**:
  - [x] T3.1 — Add forgetCharmOnKill helper to combat/charmList.ts
    - `forgetCharmOnKill(killer: PlayerCombatState, dead: Pick<CreatureInstance, 'name'>): void` — `killer.charmList = removeCharm(killer.charmList, dead.name)`(등록 객체 가변 carve-out). `charmList.test.ts`에 단위 테스트(이름 하나 제거, 없는 이름은 내용 동일).
  - [x] T3.2 — Clear killer charm entry on counter kill in combatTick
    - `combatTick.ts` 반격 루프 `if (creature.hpcur < 1)` 분기에서 `fireDeath` 직전 `forgetCharmOnKill(player, creature)`.
    - 테스트: 반격으로 몬스터를 죽인 플레이어 A의 목록에서 이름 제거, 같은 라운드 다른 플레이어 B 목록은 그대로.
  - [x] T3.3 — Clear attacker charm entry on opener kill in initiateAttack
    - `initiateAttack.ts` 몬스터 경로 `if (outcome.died)`에서 `fireDeath` 직전 `forgetCharmOnKill(attacker.state, defender.instance)`. PvP 경로는 바꾸지 않는다.
    - `initiateAttack.test.ts`: 처치 시 제거, 비처치 명중 시 유지.
  - [x] T3.4 — Clear caster charm entry on spell kill in executeOffensiveSpell
    - `castAtCreature`에서 `withOpenerAwards` 반환 뒤 `result.kind === 'hit' && result.outcome.died`이면 `forgetCharmOnKill(state, creature)`. `writeBackCaster` 앞이라 재조립이 정리된 목록을 이어받는다.
    - 테스트(`executeOffensiveSpell` 기존 테스트 파일 또는 새 파일): CAST 처치 뒤 `combatRegistry.get(casterId).charmList`에서 이름 제거, 비처치 시 유지.
  - [x] T3.5 — Verify MCHARM expiry leaves the charm list untouched
    - `world/autonomic.ts`는 수정하지 않는다(D6). 기존 autonomic 테스트가 그대로 통과하는지 확인.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/combat/charmList.test.ts src/combat/initiateAttack.test.ts src/combat/` 통과
  - [x] 반격·오프너·공격 주문 처치 각각에서 처치자 목록의 그 이름이 지워진다 — 테스트 3건으로 확인
  - [x] 처치자가 아닌 플레이어의 목록은 바뀌지 않는다 — 테스트로 확인
  - [x] 비처치 공격·주문은 목록을 바꾸지 않는다 — 테스트로 확인
  - [x] MCHARM 만료 경로 보존: `grep -n 'charmList' packages/server/src/world/autonomic.ts` 가 exit 1, 출력 없음
  - [x] `fireCreatureDeath` seam 시그니처 보존: `grep -n 'fireCreatureDeath: (dead: CreatureInstance, room: RoomNode, now: number) => void' packages/server/src/combat/resolveAttack.ts` 가 1줄 출력
  - [x] `pnpm --filter server type-check` 통과, `pnpm --filter server test` 전체 통과
- **Done**: 813438b4d4c37e672f007f370cde8b584a842e32
- **Commit**: `feat(server): 몬스터 처치 시 처치자 매혹 목록에서 그 이름을 지운다`
  ```
  원본 creature.c die()의 del_charm_crt. 처치자를 아는 반격·오프너·공격
  주문 처치 지점에서 정리하고 사망 seam 시그니처는 그대로 둔다.
  ```

### [ ] Story 4: 참조 문서의 매혹 목록 미이식 서술 정정
- **Type**: config
- **Goal**: `docs/specs/magic.md`·`docs/specs/combat.md`의 MCHARM 근사·미이식(OQ3) 서술을 이식된 매혹 목록 동작으로 고친다.
- **Depends on**: Story 1~3 (서술 대상 동작)
- **Tasks**:
  - [ ] T4.1 — Rewrite the MMAGIC branch charm note in docs/specs/combat.md
    - 398행 트리거 `MMAGIC && !MCHARM` → `MMAGIC`이고 시전 굴림 뒤 `!p`. 401-404행 "MCHARM 근사(#230)" 문단을 매혹 억제(시전·근접, 굴림 소비, 빗나감 통지 동일)와 처치자 목록 정리(반격·오프너·공격 주문 지점)로 교체.
  - [ ] T4.2 — Update charm rows and limitation note in docs/specs/magic.md
    - 340행 `charm` 행 "몬스터 시전 차단 근사(blanket)" → 시전자 매혹 목록 추가(CAST·SCROLL·WAND). 348행 범위 밖 문장에서 "매혹 목록과 그 소비" 제거. 423행 트리거 표기를 combat.md와 맞춘다. 471행 "매혹 목록 미이식(#230 OQ3)" 항목을 이식 상태(세션 단위·저장 안 함·이름 키·만료 때 삭제 안 함)로 바꾼다. DM `*charm` 조회와 PCHARM은 범위 밖으로 남긴다.
- **Completion Criteria**:
  - [ ] `grep -rn '매혹 목록 미이식' docs/specs` 가 exit 1, 출력 없음
  - [ ] `grep -rn 'MMAGIC && !MCHARM' docs/specs` 가 exit 1, 출력 없음
  - [ ] `grep -n 'charmList' docs/specs/combat.md docs/specs/magic.md` 가 두 파일 모두에서 1줄 이상 출력
  - [ ] 두 문서가 PCHARM·DM 매혹 목록 조회를 범위 밖으로 남긴다 — 문서 확인
- **Commit**: `docs(specs): 매혹 목록 이식을 마법·전투 참조 문서에 반영한다`
