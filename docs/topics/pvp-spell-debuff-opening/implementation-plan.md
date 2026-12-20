# Implementation Plan: pvp-spell-debuff-opening

## Overview

공격 주문과 디버프 6종(혼동·실명·공포·봉합구·이혼대법·백치술)이 사람을 지목하면 지금은 `PLAYER_TARGET_REJECT`로 끊는다. 이 계획은 그 거부를 걷어내고 원본 `offensive_spell`(magic1.c:1020-1132·:1257-1263)과 디버프 함수의 `type == PLAYER` 분기를 CAST·아이템 경로(읽어·zap·사용)에 연결한다. 이혼대법이 사람에게 걸리면 생기는 플레이어 매혹과 그 소비(근접 command5.c:121-128, 공격 주문 magic1.c:1080-1084)도 함께 연다. 순서는 의존 사슬을 따른다. 먼저 순수 코어(PvP 규칙표·매혹 상태)와 와이어(이벤트 3종, `PROTOCOL_VERSION` 44, 클라이언트 문구)를 깔고, 그 위에 공격 주문 CAST → 공격 주문 아이템 경로 → 디버프 → 근접 매혹 거부를 얹는다. 3세션 통합 테스트로 묶어 검증하고, 마지막 Story에서 기준 문서를 갱신한다. 몬스터 대상 `class >= DM → 피해 0`, 디버프 자기 시전, 백스탭 계열, 상태이상 만료 통지는 넣지 않는다(스펙 §5).

## Spec Reference
> Based on: `docs/topics/pvp-spell-debuff-opening/spec.md`

## 공통 구현 지침

모든 Story에 적용한다.

- **프로토콜 버전 규칙**: 이 계획은 `PROTOCOL_VERSION`을 43 → 44로 올린다고 적는다. 병렬 토픽 #129(room-view-visibility-filter)가 42 → 43을 먼저 쓴다. Story 2를 시작할 때 develop의 `packages/shared/src/protocol/version.ts` 값을 다시 확인하고 **"develop 현재값 + 1"**로 매긴다. 이 계획·테스트·문서(Story 8)에 적힌 44는 모두 그 값으로 바꾼다(#129가 아직 병합되지 않아 develop이 42면 43을 쓰고, 나중에 병합하는 쪽이 한 번 더 올린다 — 스펙 D17).
- **포맷**: 기존 파일에 prettier를 파일 전체로 돌리지 않는다(`prettier --write <기존 파일>` 금지, 편집 훅이 파일 전체를 포맷했다면 바꾸지 않은 줄의 변경을 되돌린다). 바꾼 줄만 저장소 스타일(세미콜론 없음, 작은따옴표, 2칸 들여쓰기)에 맞춘다. 신규 파일은 전체 포맷해도 된다. 커밋 전에 `git diff`에서 바꾸지 않은 줄의 포맷 변경이 섞였는지 확인한다.
- **`ws/liveWorldWiring.ts`는 바꾸지 않는다**(779줄, 상한 800). 서버 Story마다 `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts`가 빈 출력인지 확인한다. 같은 이유로 `ws/combatCommandDeps.ts`·`ws/pvpWiring.ts`·`ws/playerDeathNotice.ts`·`ws/assembleDeathSeams.ts`·`world/roomView.ts`·`ws/observerBroadcast.ts`도 바꾸지 않는다(시전·아이템 의존이 `pvp`·`firePvpDeath`를 이미 싣는다 — `ItemUseDeps = CastHandlerDeps & …`, `CastHandlerDeps = AttackHandlerDeps & …`, `AttackHandlerDeps extends DeathSeams`에 `pvp` 필드).
- **#129와 겹치는 파일은 작게 고친다**:
  - `ws/handlers/executeOffensiveSpell.ts`: `projectRoomView` 호출(현재 :242 부근, `offensiveEvents`)과 `broadcastToObservers` 호출 줄은 건드리지 않는다. 사람 대상 갈래는 `register` 직후 한 줄 조기 위임(`if (target.kind === 'player') return …`)과 deps `Pick` 확장으로만 넣는다.
  - `ws/handlers/combatHandlerDeps.ts`: `pvp` 필드 JSDoc(:90-95)의 "시전 핸들러는 spread로 받기만 하고 쓰지 않는다" 한 문장만 고친다. 타입 선언은 바꾸지 않는다.
  - `shared/src/protocol/events.ts`: import 한 블록과 유니온 세 줄만 더한다(`pvpEvents.ts` 선례 :49-52·:525-528).
  - `shared/src/protocol/version.ts`: 숫자 한 줄.
  - #129가 먼저 병합돼 `broadcastToObservers`·`projectRoomView`·`notifyPlayerDeath`의 deps 타입이 `RoomViewSources`(`resolveSightTraits`·`currentHour`)를 요구하게 되면, 이 토픽의 신규 파일(`offensiveAtPlayer.ts`·`debuffAtPlayer.ts`)의 deps `Pick`에 그 필드를 더해 맞춘다(나중에 병합하는 쪽이 호출부를 맞춘다, 스펙 §3.8).
- **파일 크기**: 손대는 파일은 800줄 이하로 유지한다. 함수는 50줄 이하를 목표로 한다. 현재 `attack.ts` 429줄, `itemUseCommon.ts` 573줄, `executeOffensiveSpell.ts` 250줄, `executeDebuffSpell.ts` 209줄이다.
- **가변 carve-out**: 등록 전투상태(`combatRegistry`가 보유한 객체)의 필드 재대입(`charmedPlayers`·`charmedUntil`·`nextAttackAt`·`nextCastAt`·`hpCurrent`)만 허용한다. 배열은 새 배열을 대입한다(`charmList` 선례). 캐릭터 문서는 새 객체로 만들어 `liveRegistry.register`한다.
- **테스트 명령 형식**: 파일 단위는 `pnpm --filter <pkg> exec vitest run <경로>`, 패키지 전체는 `pnpm --filter <pkg> test`. 도구에 넘기는 glob은 작은따옴표로 감싼다. 0건 기대 grep은 "exit 1, 출력 없음"으로 판정한다.
- **주석 언어**: 코드 주석·docstring은 한국어, 식별자는 영어. 원본 근거는 `파일:줄`로 적는다.
- **건드리지 않는 경로**: `legacy/muhan/`, `data/world/`, `packages/port/`.

## 확인한 사실 (스펙이 열어 둔 항목)

스펙 작성자가 확인하지 못한 세 가지를 계획 단계에서 확인했다. 해당 Story의 Tasks·Completion Criteria에 반영했다.

1. **원본 `die()`는 사람 매혹을 정리하지 않는다.** `creature.c:262` `die()`의 PLAYER 분기(:371-526)는 경험치·숙련 손실, `LT_PLYKL`, `F_CLR(PPOISN)`·`F_CLR(PDISEA)`(:468-469), 장비 낙하, 부활 방 이동만 한다. PCHARM·`LT_CHRMD`를 지우지 않고, 사망자·처치자의 매혹 목록(`Ply[fd].extr`)도 건드리지 않는다. 매혹 목록 정리 `del_charm_crt(crt_ptr, att_ptr)`(:360-361)는 **MONSTER 분기에만** 있다. PBLIND·PFEARS·PSILNC도 지우지 않는다.
2. **포트의 매혹 carry는 사망·부활을 건넌다.** `assembleDeathSeams.ts` `preparePlayerRevival`(:651-657)은 부활 전투상태를 `assemblePlayerCombatState(revived, flags, { ...toCarry(dead), hpCurrent, mpCurrent })`로 다시 조립한다(`firePvpDeath`도 같은 경로, :343). 따라서 `charmedPlayers`·`charmedUntil`을 `CombatStateCarry`·`toCarry`에 넣기만 하면 피해자의 매혹 만료 시각과 시전자의 매혹 목록이 원본처럼 사망 뒤에도 남는다. `assembleDeathSeams.ts`는 바꿀 필요가 없다. 재접속은 carry 없이 조립하므로 둘 다 초기값이 된다(스펙 D12). → Story 1 T1.6, Story 7 T7.4.
   - 덧붙여: 스펙 §3.3 표의 실명 "개안술(SRMBLD)·사망으로만 풀린다"는 사실과 다르다. `progression/death.ts:98-99` `applyPlayerDeath`는 원본대로 실명을 지우지 않는다. 계획은 사망 시 실명을 지우지 않는 현행 동작을 유지하고, Story 8에서 기준 문서에 "개안술로만 풀린다"로 적는다.
3. **아이템 핸들러의 처치 시 직접 push 구조.**
   - 읽어·zap은 `castWithCommandSpellFail`(`itemUseExecute.ts:199-213`)이 `executeItemSpell` 결과 이벤트 뒤에 소비 이벤트(`item:consumed`·`inventory:removed` 또는 충전 델타)를 붙여 `readonly ServerEvent[]`로 돌려준다. 이 함수가 처치 응답의 최외곽 조립 지점이다 — 결과에 `afterResponse`가 있으면 `[...결과 이벤트, ...소비 이벤트]`를 `deps.sendToCharacter(casterId, e)`로 순서대로 push하고 `afterResponse()`를 부른 뒤 `undefined`를 돌려주게 바꾼다. 반환 타입은 `readonly ServerEvent[] | undefined`, `readScroll`(`itemUseRead.ts:80`)·`zapWand`(`itemUseZap.ts:91`)는 `HandlerResult | undefined`로 넓힌다(외부 팩토리는 이미 `| undefined`).
   - **스펙에 없던 지점**: 사용 명령(`itemUse.ts`)은 두루마리·막대를 `item:read`·`item:zap`으로 위임하는데, `delegateTo`(:209-218)가 위임 결과 `undefined`를 `error{internal}`("사용 명령 위임 대상이 명령을 처리하지 않았습니다")로 바꾼다. 처치 갈래가 `undefined`를 돌려주면 시전자가 처치 결과 뒤에 가짜 internal 오류를 받는다. `useItem`·`delegateTo`의 반환 타입을 `HandlerResult | undefined`로 넓히고 이 폴백을 지운다(위임 표가 명령 type을 키로 고르므로 "처리하지 않음"은 구조적으로 도달하지 않는다). → Story 4 T4.5.
   - 물약(`itemUseDrink.ts`)은 대상 지목이 없어(공격 물약은 자기 대상) 사람 대상이 나오지 않는다. 바꾸지 않는다.
   - CAST 경로는 `cast.ts`의 `createCastHandler`가 이미 `| undefined`를 돌려줄 수 있어 `castOffensive.ts` 팩토리 반환 타입만 넓힌다.

## Story List

### [x] Story 1: 전투 코어 — PvP 규칙표와 플레이어 매혹 상태
- **Type**: tdd
- **Goal**: `checkPvpGate`가 근접·주문 규칙표를 받아 원본 두 분기를 모두 판정하고, 전투상태가 비영속 플레이어 매혹 필드(`charmedPlayers`·`charmedUntil`)를 재조립·사망 부활을 건너 이어받게 한다(G1 판정부·G4 상태부, D1·D12).
- **Tasks**:
  - [x] T1.1 — Write failing tests for melee and spell PvP rule tables
    - `packages/server/src/combat/pvp.test.ts`에 `describe('checkPvpGate — 규칙표')`:
      - fast-check property 두 개(규칙표별): 원본 분기 참조 구현(테스트 안 함수, command5.c:175-201·magic1.c:1048-1077)과 결과(ok·reason·cooldownIncrement)가 같다. 생성기 축: 양측 PCHAOS·PFAMIL, `checkWarResult`, RNOKIL, RSUVIV, 공격자 level {12, 13, 127, 128}, 대상 level {20, 21}.
      - 예시 테스트: 근접 기본값 회귀(문구 '이 곳에서는 싸울 수 없습니다.'·'당신은 선하다는걸 아세요.'·'그 사용자는 선해서 공격할 수 없습니다.', 통과 시 +3, 공격자 level 128은 선악 검사 생략). 주문 규칙: 문구 '이 방에선 전투가 금지되있습니다.'·'!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!'·'미안하지만 당신은 선합니다.'·'미안하지만 그사람은 선합니다.', 증분 0, level 128 시전자도 선악 검사, 저레벨 보호 경계(시전자 12·대상 21 거부, 13·21 통과, 12·20 통과), 판정 순서 RNOKIL → 저레벨 → 선악.
  - [x] T1.2 — Add PvpRules tables and a rules parameter to checkPvpGate
    - `packages/server/src/combat/pvp.ts`: `PvpRules { messages: { noKill, attackerGood, defenderGood, lowLevel? }, alignmentLevelCap?: number, lowLevelGuard: boolean, cooldownIncrement: number }`, `MELEE_PVP_RULES`(cap 128, 저레벨 끔, `PVP_COOLDOWN_INCREMENT`), `SPELL_PVP_RULES`(cap 없음, 저레벨 켬, 0). `checkPvpGate(input, rules = MELEE_PVP_RULES)`.
    - `PvpGateInput.defender`에 `level: number`를 더한다. 저레벨 판정은 `Math.trunc((attacker.level + 3) / 4) < 4 && Math.trunc((defender.level + 3) / 4) > 5`.
    - `combat/initiateAttack.ts:63`의 근접 호출부에 `level: defender.state.level` 한 필드만 더한다(스펙 §3.1 표에 없던 파일 — 입력 타입 확장의 유일한 기존 호출부).
    - `PLAYER_TARGET_REJECT`는 이 Story에서 지우지 않는다(Story 5가 마지막 사용처와 함께 지운다).
  - [x] T1.3 — Write failing tests for player charm predicate and list operations
    - `packages/server/src/combat/charmList.test.ts`에 `describe('플레이어 매혹')`: `isPlayerCharmRefused(attacker, victim, now)` 표 — `charmedUntil = now`는 매혹(참), `now - 1`은 아님, 피해자 `charmedPlayers`에 공격자 id 없음·다른 id만 있음은 거짓, 공격자 `charmedUntil = 0`은 거짓. `addPlayerCharm`(중복 없이 끝에 추가, 새 배열)·`removePlayerCharm`(첫 일치 하나 제거, 새 배열), 입력 배열 불변(`Object.freeze` 입력).
  - [x] T1.4 — Implement isPlayerCharmRefused, addPlayerCharm, removePlayerCharm
    - `packages/server/src/combat/charmList.ts`: 기존 `addCharm`·`removeCharm`·`isCharmed`를 재사용한다. 입력은 `Pick<PlayerCombatState, 'charmedUntil' | 'characterId'>`와 `Pick<PlayerCombatState, 'charmedPlayers'>`처럼 최소 구조로 받는다. 헤더에 원본 대응(`is_charm_crt`·`add_charm_crt`·`del_charm_crt`, creature.c:715-800, 목록 방향 "매혹한 사람이 매혹당한 사람을 담는다")을 적는다.
  - [x] T1.5 — Add charmedPlayers and charmedUntil to PlayerCombatState and carry
    - `combat/playerState.ts`: `charmedPlayers: readonly string[]`(내가 매혹한 사람 characterId), `charmedUntil: number`(0 = 매혹 아님, 절대 틱). JSDoc에 비영속·carve-out·몬스터 `charmList`와 분리(D12)를 적는다. `toPlayerCombatState` 초기값 `[]`·`0`.
    - `combat/assemblePlayerCombatState.ts`: `CombatStateCarry`의 `Pick`과 `toCarry`에 두 필드를 더한다(JSDoc의 "5필드"를 "7필드"로).
    - 전투상태 리터럴을 직접 만드는 testutil(`combat/combatTick.testutil.ts`, `magic/offensiveSpell.testutil.ts`, `ws/combatRoundNotifier.testutil.ts`, `ws/handlers/castSupport.testutil.ts`, `ws/handlers/trainHandler.testutil.ts` 등 type-check가 가리키는 곳)에 두 필드 초기값을 더한다.
  - [x] T1.6 — Verify charm carry survives reassembly and PvP death revival
    - `combat/assemblePlayerCombatState.test.ts`: carry가 두 필드를 이어받고 carry 없는 최초 조립은 `[]`·`0`.
    - `ws/assembleDeathSeams.pvp.test.ts`: `firePvpDeath` 부활 뒤 등록 전투상태가 사망 전 `charmedUntil`·`charmedPlayers`를 그대로 가진다(원본 `die()` PLAYER 분기가 PCHARM·매혹 목록을 지우지 않음, creature.c:371-526 — 테스트 이름에 근거를 적는다). 몬스터 사망 경로(`firePlayerDeath`)도 1건.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/combat/pvp.test.ts src/combat/charmList.test.ts src/combat/assemblePlayerCombatState.test.ts src/ws/assembleDeathSeams.pvp.test.ts` 통과, 위 property 2개·저레벨 경계·만료 경계·사망 부활 carry 케이스 포함
  - [x] 근접 기본값 회귀 없음: `pnpm --filter server exec vitest run src/ws/handlers/attack.pvp.test.ts src/ws/handlers/attack.pvpDeath.test.ts src/ws/pvpLiveWorld.integration.test.ts` 기존 기댓값 수정 없이 통과
  - [x] `grep -n 'charmedPlayers' packages/server/src/combat/assemblePlayerCombatState.ts`가 2줄 이상(타입·`toCarry`)
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/liveWorldWiring.ts` 빈 출력
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 918bfeff60bc286671c9f2654634ba3ff795274b
- **Commit**: `feat(server): PvP 규칙표와 플레이어 매혹 상태를 전투 코어에 더한다`
  ```
  checkPvpGate가 근접·주문 규칙표를 받아 원본 두 분기(문구, level<128
  조건, 저레벨 보호, 쿨다운 증분)를 판정한다. 전투상태에 비영속 필드
  charmedPlayers·charmedUntil을 더하고 재조립·사망 부활에서 이어받게
  한다. 원본 die()도 사람 매혹을 지우지 않는다.
  ```

### [x] Story 2: 와이어 이벤트 3종·프로토콜 v44·클라이언트 문구
- **Type**: tdd
- **Goal**: `magic:pvpReceived`·`magic:pvpObserved`·`magic:debuffReceived`를 서버 이벤트 유니온에 더하고 `PROTOCOL_VERSION`을 44로 올리며, 클라이언트가 세 이벤트를 원본 문장으로 그리게 한다(G5, D14·D17·D18).
- **Tasks**:
  - [x] T2.1 — Write failing schema tests for the three PvP magic events
    - 신규 `packages/shared/src/protocol/events.pvpMagic.test.ts`: 세 스키마 strict(여분 키 거부), `magic:pvpReceived`·`magic:debuffReceived`의 `actor: null` 수락, `magic:pvpObserved` actor·target null 거부, `damage` 정수, `debuffReceived`의 `resisted:true`는 `effect:'charm'`만, `expLoss`는 `effect:'drainExp' ∧ resisted:false`일 때 필수·그 밖에는 금지, `serverEventSchema`로 세 타입 파싱.
    - `packages/shared/src/protocol/version.test.ts` 기댓값 44, `packages/shared/src/protocol/index.test.ts`에 세 스키마 export.
  - [x] T2.2 — Add pvpMagicEvents module and wire it into events and index
    - 신규 `packages/shared/src/protocol/pvpMagicEvents.ts`: 스펙 §3.5 정의 그대로(`occupantRefShape`, `debuffEffectKindSchema` 재사용). 머리말에 수신 범위(피해자 1명·관찰자는 시전자·피해자 제외)와 correlationId 없음을 적는다.
    - `events.ts`: import 한 블록 + 유니온 세 줄(공통 지침). `index.ts`: 세 스키마 재노출.
  - [x] T2.3 — Bump PROTOCOL_VERSION to develop current value plus one
    - `packages/shared/src/protocol/version.ts`. 공통 지침의 버전 규칙.
  - [x] T2.4 — Write failing client tests for PvP magic event sentences
    - 신규 `packages/client/src/components/describePvpMagicEvent.test.ts`: 스펙 §3.7 표가 기대값 — `pvpReceived`(null이면 "누군가"), `pvpObserved` 생존·died(두 문장 잇기), `debuffReceived` effect 6종 대상 문구(magic3.c:799, magic8.c:280·:412·:545·:764), 반탄 "…이혼대법을 걸으려 합니다.", 백치술은 "당신은 <N>만큼의 경험들이 생각나지 않습니다."를 잇는다.
    - `combatLogFilter.test.ts`(세 타입 true), `errorLifetime.test.ts`(세 타입 false).
  - [x] T2.5 — Implement describePvpMagicEvent and route the three events
    - 신규 `packages/client/src/components/describePvpMagicEvent.ts`(`describeEvent.ts`가 709줄이라 분리). `describeEvent.ts`의 `describeMagicEvent`에 위임 한 줄. `combatLogFilter.ts`·`errorLifetime.ts`의 `Record`에 세 키. 효과별 대상 문구 원문은 legacy 소스에서 옮기고 출처 줄을 주석으로 단다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.pvpMagic.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과
  - [x] `pnpm --filter client exec vitest run src/components/describePvpMagicEvent.test.ts src/components/combatLogFilter.test.ts src/transport/errorLifetime.test.ts` 통과
  - [x] `grep -n 'PROTOCOL_VERSION = 44' packages/shared/src/protocol/version.ts` 1줄(버전 규칙으로 다시 매겼으면 그 값)
  - [x] `git diff -U0 "$(git merge-base origin/develop HEAD)" -- packages/shared/src/protocol/events.ts`의 추가 줄이 import 블록과 유니온 세 줄(필요하면 주석 한 줄)뿐이다
  - [x] `pnpm --filter shared test`·`pnpm --filter client test`·`pnpm --filter shared type-check`·`pnpm --filter client type-check`·`pnpm --filter server type-check`·`pnpm --filter shared lint`·`pnpm --filter client lint` 통과
- **Done**: 87d8c2aa8db63b885e7819ca5d867843a181b595
- **Commit**: `feat(shared): 주문·디버프 PvP 이벤트 3종과 클라이언트 문구를 더한다`
  ```
  공격 주문 피해자·관찰자 통지와 디버프 피해자 통지를 서버 이벤트에
  더하고 프로토콜 버전을 올린다. 클라이언트는 세 이벤트를 원본
  문장으로 그리고, 전투 로그 필터·오류 수명 표에 등록한다.
  ```

### [x] Story 3: 공격 주문 CAST의 사람 대상 — 게이트·피해·처치
- **Type**: tdd
- **Goal**: CAST 공격 주문이 다른 사람을 해석하면 `checkSpellPlayerTarget`(안전지대 → 저레벨 → 선악·패거리 → 매혹 거부)를 거쳐, 통과 시 피해자 전투상태를 재조립해 피해를 주고 생존 되쓰기 또는 PvP 사망을 처리한다(G1·G2, D2·D3·D4·D6·D8·D11·D15).
- **Tasks**:
  - [x] T3.1 — Write failing resolver tests for player offensive targets
    - `packages/server/src/ws/castGates.test.ts`·`castTarget.test.ts`: 다른 사람 → `{kind:'player', characterId}`, 자기·미해석·투명 사람 → '그런 것은 여기에 존재하지 않습니다.', 이름 질의 ASCII 1자(1바이트) → 없음, 한글 1자(2바이트) → `player`, id 지목은 길이 검사 없음, 몬스터 먼저 순서 유지.
    - `PLAYER_TARGET_REJECT`를 기대하던 공격 주문 기존 케이스(`cast.gates.test.ts`·`cast.invisibility.test.ts`·`castBuffInvisibility.integration.test.ts`의 공격 주문 몫)를 새 판정으로 바꾼다.
  - [x] T3.2 — Return player targets from resolveCastTarget with the 2-byte bound
    - `ws/castGates.ts`: `CastTargetResult`에 `{kind:'player', characterId}`. `playerTarget`이 이름 질의일 때 `eucKrByteLength(query) < 2`면 없음(magic1.c:1034-1035). `CAST_TARGET_MESSAGES.playerTarget` 키와 `PLAYER_TARGET_REJECT` import를 지운다. 헤더의 "strlen 검사를 두지 않는다" 문단을 D8로 고친다.
  - [x] T3.3 — Write failing tests for checkSpellPlayerTarget
    - 신규 `packages/server/src/ws/spellPvpGate.test.ts`: 피해자 라이브·전투상태 없음 → internal 판정, RNOKIL·저레벨·시전자 선·대상 선 4종 원문, 매혹 거부 "You just can't bring yourself to do that."(시전자 `charmedUntil >= now` ∧ 피해자 `charmedPlayers`에 시전자 id), 거부 순서(RNOKIL이 매혹보다 먼저), 통과 시 레지스트리·피해자 문서 불변(호출 전후 참조 동일), PCHAOS를 피해자 문서 `chaos`에서 `composeCharacterFlags(victim, now)`로 합성.
  - [x] T3.4 — Implement checkSpellPlayerTarget in ws/spellPvpGate.ts
    - 신규 `packages/server/src/ws/spellPvpGate.ts`: 입력 `{ casterFlags, casterLevel, casterFamilyId, casterState, room, victimId, now }`, 결과 `{ok:true, victim, victimState} | {ok:false, code:'rule_rejected'|'internal', message}`. `checkPvpGate(…, SPELL_PVP_RULES)`(`checkWar(casterFamilyId, victim.character.family?.id ?? 0)`) → `isPlayerCharmRefused`. 읽기만 한다(D6). 매혹 거부 갈래는 목록을 지우지 않는다(원본 :1080-1084에 `del` 없음).
  - [x] T3.5 — Add the player PRMAGI branch to offensiveSpell damage
    - `magic/offensiveSpell.test.ts` 먼저: 사람 대상 PRMAGI면 `dmg -= trunc(dmg*2*min(50, piety + effectiveIntelligence)/100)` — piety+int 0(감산 없음)·25(절반)·50 이상(0 피해, 재-clamp 없음), PRMAGI 없음 감산 없음, 원장 미누적·적대 미등록·성장 0.
    - `magic/offensiveSpell.ts:208-213`에 사람 갈래(`target.kind === 'player' && F_ISSET(target.flags, PRMAGI)`). 주석의 "piety store 없음" 문구를 D4 근거로 고친다.
  - [x] T3.6 — Add a player branch to CastExecution and magic:cast builder
    - `ws/handlers/castEvents.ts`: `CastExecution`에 `{kind:'player', victim: {characterId, name}, result}`. `buildMagicCastEvent`는 `hit`의 `targetName`에 피해자 이름, `killed`는 `died`. `buildMagicObservedEvent`는 player 갈래에서 `undefined`(관찰자는 `magic:pvpObserved`를 받는다, D14). `castEvents.test.ts`에 케이스.
  - [x] T3.7 — Write failing handler tests in cast.pvp.test.ts
    - 신규 `packages/server/src/ws/handlers/cast.pvp.test.ts`(`attack.testutil.ts`·`castFixtures.testutil.ts` 재사용, 두 사람을 같은 방에 등록):
      - 게이트 거부 4종 + 매혹 거부: 응답 `[(world:unveiled), error{rule_rejected, 원문, id}]`, 시전자 MP·`nextCastAt`·피해자 hp 불변, 피해자·관찰자 송신 0건.
      - 생존: 응답 `[magic:cast{hit, targetName, damage, killed:false}, character:stats]`, 피해자 `magic:pvpReceived → character:stats` 순서, 관찰자 `magic:pvpObserved`(피해자 제외, 피해자를 못 보는 관찰자 제외), 피해자 라이브 문서 hp 반영·`markCharacterDirty`, 시전자 `nextCastAt = now + spellCooldownSeconds(class)`(+3 없음).
      - 처치: 핸들러 반환 `undefined`, 시전자 push 순서 `magic:cast{killed:true} → character:stats → (presence) → world:room`, `firePvpDeath` 정확히 1회(처치자 id), 피해자 경험치 무손실, `magic:pvpReceived{died:true}`가 부활 알림보다 앞.
      - 시전자 라이브 재조회 실패(모의)에도 피해자 사망 처리 실행(#248 D18).
      - spell_fail: `magic:cast{failed}`, 피해자 불변, 쿨다운 없음.
  - [x] T3.8 — Implement offensiveAtPlayer and delegate from executeOffensiveSpell
    - 신규 `packages/server/src/ws/handlers/offensiveAtPlayer.ts`(`attackPlayer.ts` 구조 재사용): `refreshCombatState(피해자)`(없으면 `[...lead, error{internal}]`) → `castOffensiveAt(caster, casterId, toCombatant(victimState), …, ctx)` — ctx의 `ledger`는 `createDamageLedger()`, `firePlayerDeath`는 `{dead, room, now}` 기록 클로저 → 피해자 `magic:pvpReceived`(actor는 `actorRefFor`)·관찰자 `magic:pvpObserved`(`broadcastToObservers`, `alsoExclude:[victimId]`, `subjectIds:[victimId]`, `killed:false`) → 생존이면 피해자 `writeBackVitals` + `character:stats`(격리) → 시전자 `writeBackCaster`. 처치면 결과에 `afterResponse: () => notifyPlayerDeath({ ...deps.pvp, firePlayerDeath: (d, r, n) => deps.firePvpDeath(d, r, n, casterId) }, …, 'pvp')`.
    - `executeOffensiveSpell.ts`: `OffensiveTarget`에 player 갈래가 들어오고, `register` 직후 `if (target.kind === 'player') return executeOffensiveAtPlayer(deps, input, unveil)` 한 줄. `ExecuteOffensiveSpellDeps`의 `Pick`에 `'pvp' | 'firePvpDeath'`와 피해자 재조립·되쓰기에 필요한 키(type-check가 가리키는 것)를 더하고, `OffensiveExecutionResult`에 `afterResponse?: () => void`. `projectRoomView`·`broadcastToObservers` 기존 호출 줄은 그대로 둔다.
  - [x] T3.9 — Gate player targets and push the kill response in castOffensive
    - `ws/handlers/castOffensive.ts`: 대상 해석 뒤 `target.kind === 'player'`면 `checkSpellPlayerTarget` → 거부면 `withLead(unveil.lead, makeErrorEvent(code, message, command.id))`. 실행 뒤 `afterResponse`가 있으면 `stampSpellCooldown` → 이벤트를 `deps.sendToCharacter(casterId, e)`로 push → `afterResponse()` → `undefined` 반환. 팩토리 반환 타입에 `| undefined`.
  - [x] T3.10 — Keep item-path player offensive targets rejected until Story 4
    - `ws/handlers/itemUseCommon.ts` `resolveOffensiveTarget`: `target.kind === 'player'`면 임시로 `reject(PLAYER_TARGET_REJECT)`(Story 4가 지운다). 이 Story가 끝난 커밋에서 아이템 경로가 게이트 없이 사람을 치지 않게 한다.
  - [x] T3.11 — Update the pvp JSDoc sentence in combatHandlerDeps
    - `ws/handlers/combatHandlerDeps.ts:94` 한 문장: 시전·아이템 핸들러도 공격 주문 PvP 처치에서 `notifyPlayerDeath`에 쓴다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/castGates.test.ts src/ws/castTarget.test.ts src/ws/spellPvpGate.test.ts src/magic/offensiveSpell.test.ts src/ws/handlers/castEvents.test.ts src/ws/handlers/cast.pvp.test.ts` 통과, 위 거부 5종·생존·처치·D18·spell_fail 케이스 포함
  - [x] 몬스터·자기 대상 회귀 없음: `pnpm --filter server exec vitest run src/ws/handlers/cast.test.ts src/ws/castLiveWorld.integration.test.ts src/magic/castOffensive.test.ts` 기존 기댓값 수정 없이 통과
  - [x] `grep -n 'PLAYER_TARGET_REJECT' packages/server/src/ws/castGates.ts`가 exit 1, 출력 없음
  - [x] T3.10 임시 거부 유지: `pnpm --filter server exec vitest run src/ws/handlers/itemUseRead.test.ts src/ws/handlers/itemUseZap.test.ts` 통과(사람 대상 공격 주문이 아직 `PLAYER_TARGET_REJECT`로 거부되는 케이스 포함), `grep -n 'PLAYER_TARGET_REJECT' packages/server/src/ws/handlers/itemUseCommon.ts`가 1줄 이상
  - [x] `git diff -U0 "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/handlers/executeOffensiveSpell.ts`에 `projectRoomView` 호출 줄의 삭제·변경이 없다
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/combatCommandDeps.ts packages/server/src/ws/pvpWiring.ts packages/server/src/ws/playerDeathNotice.ts packages/server/src/ws/observerBroadcast.ts` 빈 출력
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: d534e8b7f206b039c0d98e01c819157dddeb6524
- **Commit**: `feat(server): 공격 주문 CAST가 사람에게 PvP 판정과 피해를 준다`
  ```
  공격 주문이 다른 사람을 해석하면 안전지대·저레벨 보호·선악·패거리·
  매혹 순서로 판정하고, 통과하면 피해자 전투상태를 재조립해 피해를
  준다. 사람 대상 마법저항(PRMAGI)을 신앙심과 지능으로 감산한다.
  처치면 시전자 응답을 먼저 보낸 뒤 PvP 사망을 처리한다.
  ```

### [x] Story 4: 두루마리·막대·사용 공격 주문의 사람 대상과 처치 응답 순서
- **Type**: tdd
- **Goal**: 아이템 경로 공격 주문이 부수효과 전에 같은 PvP 게이트를 거치고, 처치 시 시전자 결과와 소비 이벤트를 먼저 보낸 뒤 사망 통지를 실행하게 한다(G1·G2 아이템 몫, D7·D11).
- **Tasks**:
  - [x] T4.1 — Write failing item-path PvP offensive tests
    - 신규 `packages/server/src/ws/handlers/itemUse.pvp.test.ts`(`itemUse.testutil.ts` 재사용):
      - 읽어·zap 게이트 거부(RNOKIL·선한 대상·매혹): 응답 `error{rule_rejected, 원문}`, 아이템 수량·충전·읽기 대기(`readCooldowns`)·zap 대기(`nextCastAt`)·은신 상태 불변, 성향 튕김 없음.
      - 성공 생존: 소비 이벤트가 붙고 피해자 `magic:pvpReceived`·관찰자 `magic:pvpObserved`.
      - 처치: 핸들러 반환 `undefined`, 시전자 push 순서 `magic:cast{hit, killed:true, delivery}` → `character:stats` → 소비 이벤트(읽어 `item:consumed`·`inventory:removed`, zap 충전 델타) → 사망 통지 이벤트, `firePvpDeath` 1회.
      - 사용 명령 위임(`item:use`로 두루마리·막대) 처치: 반환 `undefined`, `error{internal}` 송신 0건.
      - 명령 단계 spell_fail: 피해자 불변, 아이템 소비(기존 규칙).
  - [x] T4.2 — Gate player targets in resolveOffensiveTarget before side effects
    - `ws/handlers/itemUseCommon.ts`: Story 3의 임시 거부를 지우고 `checkSpellPlayerTarget`을 부른다(시전자 flags·level·가문은 `scene`과 조립한 시전자 상태에서). 거부면 기존 `reject(message, code)`. 위치는 대상 해석 직후·`checkItemPreGates` 앞(D7).
  - [x] T4.3 — Carry afterResponse through executeItemSpell
    - `ws/handlers/itemUseExecute.ts`: `ItemSpellResult`에 `afterResponse?: () => void`, `executeOffensiveItem`이 실행기 결과의 값을 싣는다(`stampCast`는 이벤트만 바꾼다).
  - [x] T4.4 — Push events and consumption before death in castWithCommandSpellFail
    - 같은 파일 `castWithCommandSpellFail`: `afterResponse`가 있으면 `[...result.events, ...consume(...)]`를 `deps.sendToCharacter(casterId, e)`로 순서대로 push → `afterResponse()` → `undefined`. 반환 타입 `readonly ServerEvent[] | undefined`. JSDoc 16·17단계 설명에 처치 갈래를 더한다.
  - [x] T4.5 — Widen read, zap, and use handler return types to allow undefined
    - `itemUseRead.ts` `readScroll`, `itemUseZap.ts` `zapWand` → `HandlerResult | undefined`.
    - `itemUse.ts` `useItem`·`delegateTo` → `HandlerResult | undefined`, `delegateTo`의 `?? makeErrorEvent('internal', …)` 폴백을 지운다. JSDoc에 "위임 대상이 `undefined`를 돌려주면 처치 응답을 이미 push한 것이다"를 적는다(확인한 사실 3).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/itemUse.pvp.test.ts src/ws/handlers/itemUseRead.test.ts src/ws/handlers/itemUseZap.test.ts src/ws/handlers/itemUse.test.ts src/ws/handlers/itemUseCommon.test.ts src/ws/handlers/itemUseDrink.test.ts` 통과, 위 게이트 거부 불변·처치 push 순서·사용 위임 internal 0건 케이스 포함
  - [x] `grep -n '사용 명령 위임 대상이 명령을 처리하지 않았습니다' packages/server/src/ws/handlers/itemUse.ts`가 exit 1, 출력 없음
  - [x] `grep -n 'PLAYER_TARGET_REJECT' packages/server/src/ws/handlers/itemUseCommon.ts`가 exit 1, 출력 없음
  - [x] 아이템 몬스터 대상 회귀 없음: `pnpm --filter server exec vitest run src/ws/itemUseLiveWorld.integration.test.ts` 기존 기댓값 수정 없이 통과
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 3681f5b8993de4af7e21df499bef10d4b354ab6d
- **Commit**: `feat(server): 두루마리·막대 공격 주문을 사람에게 쓰고 처치 응답 순서를 맞춘다`
  ```
  아이템 경로 공격 주문도 대상 해석 직후 같은 PvP 판정을 거쳐, 거부면
  대기 기록·은신 해제·소비 없이 끝난다. 처치면 시전 결과와 소비
  이벤트를 먼저 보낸 뒤 사망을 처리한다. 사용 명령 위임이 빈 응답을
  내부 오류로 바꾸지 않게 한다.
  ```

### [x] Story 5: 디버프 6종의 사람 대상과 이혼대법 매혹 기록
- **Type**: tdd
- **Goal**: 디버프 6종이 동의 게이트 없이 사람에게 걸려 원본 효과(혼동 대기 덮어쓰기, 실명·공포·봉합구 상태이상, 백치술 경험치, 이혼대법 매혹)를 CAST·아이템 경로에서 반영하고, `PLAYER_TARGET_REJECT`를 지운다(G3·G4 생성부, D5·D8·D9·D10·D12·D16).
- **Tasks**:
  - [x] T5.1 — Write failing resolver tests for player debuff targets
    - `packages/server/src/ws/debuffCastGates.test.ts`에 스펙 §3.3 표의 각 칸을 표 테스트로: 몬스터 먼저 4종 — 다른 사람 이름 ASCII 2자·한글 1자(2바이트) → 주문별 없음 문구, ASCII 3자·한글 2자 → `player`, id 지목은 길이 무관 `player`, 자기 → 없음. 사람 먼저 2종 — 다른 사람 → `player`(길이 검사 없음), 자기 → `SPELL_NOT_WIRED_MESSAGE`(D9), 사람 없으면 몬스터(MUNKIL 무시). 투명 사람 미해석. `none` → 미연결 문구(기존).
    - `PLAYER_TARGET_REJECT`를 기대하던 디버프 기존 케이스(`castDebuff.test.ts`·`castDebuffLiveWorld.integration.test.ts`·`castBuffInvisibility.integration.test.ts`의 디버프 몫)를 새 판정으로 바꾼다.
  - [x] T5.2 — Return player targets from resolveDebuffTarget and delete the constant
    - `ws/debuffCastGates.ts`: `DebuffTargetResult`에 `{kind:'player', characterId}`, 몬스터 먼저 이름 질의 `eucKrByteLength < 3`이면 없음(magic3.c:751, magic8.c:256·377·515), 사람 먼저 자기 → 미연결 문구. 헤더의 strlen·자기 PvP 거부 문단을 고친다.
    - `combat/pvp.ts`의 `PLAYER_TARGET_REJECT`와 JSDoc을 지운다(D16).
  - [x] T5.3 — Write failing tests for player branches of the six debuff effects
    - `magic/debuffEffects.test.ts`에 `describe('사람 대상')`: 혼동 PRMAGI dur 3·아니면 `max(5, dur)`, 공포·봉합구·이혼대법 PRMAGI dur/2(홀수 dur 내림), 실명 dur 없음, 이혼대법 동레벨 성공·하위 레벨 반탄과 굴림 소비 수(반탄도 dur 굴림 소비), 공포 사람은 MPERMT 면역 없음, 백치술 `min(loss, targetExperience)`, 사람 대상인데 `targetExperience` 없음 → 던짐. 몬스터 대상 기존 케이스 불변.
  - [x] T5.4 — Implement player branches in debuffEffects and castDebuff
    - `magic/debuffEffects.ts`: 6 핸들러의 `NOT_APPLIED` 첫 줄을 사람 갈래로 바꾼다. `targetHasPrmagi`는 사람이면 `F_ISSET(target.flags, PRMAGI)`. 이혼대법 레벨은 `target.state.level`. `DebuffEffectRequest`에 `targetExperience?: number`. 헤더 "player 대상 … 전 계열 보류"를 고친다.
    - `magic/castDebuff.ts`: 옵션에 `targetExperience?`를 받아 요청에 싣는다. 몬스터 골든 fixture(`debuff_cast.json`) 결과는 바뀌지 않아야 한다.
  - [x] T5.5 — Write failing tests for applyDebuffToPlayer
    - 신규 `packages/server/src/magic/debuffPlayerEffects.test.ts`: 혼동 → `{nextAttackAt, nextCastAt} = now + min(9, dur)`(기존 대기가 더 길어도 줄어드는 덮어쓰기, D10), 실명 → `grantBlind(INDEFINITE_UNTIL)`, 공포 → `grantFear(now + dur)`, 봉합구 → `grantSilence(now + dur)`, 백치술 → `experience - loss`(레벨 불변), 이혼대법 → 피해자 `charmedUntil = now + dur`·피해자 class < DM이면 시전자 목록 추가 지시, class DM 피해자는 미추가, 입력 Character·state 불변.
  - [x] T5.6 — Implement applyDebuffToPlayer as a pure function
    - 신규 `packages/server/src/magic/debuffPlayerEffects.ts`: 반환 `{ character?: Character, victimState?: Partial<Pick<PlayerCombatState,'nextAttackAt'|'nextCastAt'|'charmedUntil'>>, addCasterCharm: boolean }`. DM 비교값은 `combat/constants.ts`의 상수를 쓴다(creature.c:762).
  - [x] T5.7 — Write failing handler tests in castDebuff.pvp.test.ts
    - 신규 `packages/server/src/ws/handlers/castDebuff.pvp.test.ts`: 6종 각각 피해자 반영(문서·전투상태)·피해자 `magic:debuffReceived`·관찰자 `magic:debuffObserved`(시전자·피해자 제외)·시전자 `magic:cast{debuffed, targetName}`. RNOKIL 방·선한(¬PCHAOS) 피해자에게도 적용(D5). 실명·공포·봉합구·백치술은 피해자 `character:stats` 송신과 `markCharacterDirty`, 혼동·이혼대법은 문서 불변. 이혼대법 반탄 3시점 통지(시전자·피해자·관찰자 모두 `resisted:true`). 백치술 피해자 `expLoss`. 피해자 미등록 → internal, 피해자 송신 0건. 실명 적용 뒤 피해자 등록 전투상태 flags에 PBLIND.
    - 아이템 경로 몫은 `itemUse.pvp.test.ts`에 막대 혼동·두루마리 공포 각 1건(적용·소비, `itemNotice`가 `silent`인 행은 관찰자 통지 없음).
  - [x] T5.8 — Implement debuffAtPlayer and delegate from executeDebuffSpell
    - 신규 `packages/server/src/ws/handlers/debuffAtPlayer.ts`: 시전자 등록 뒤 `refreshCombatState(피해자)`(없으면 `[...lead, error{internal}]`) → `castDebuff(toCaster(state), rule, toCombatant(victimState), { …, targetExperience: victim.character.experience })` → `applyDebuffToPlayer` → 문서가 바뀌면 재조회한 최신 문서로 `liveRegistry.register` → `refreshCombatState` → `markCharacterDirty` → 피해자 `character:stats`(격리) / 전투상태 필드는 등록 객체에 대입 → `addCasterCharm`이면 시전자 `charmedPlayers = addPlayerCharm(…)`(되쓰기 앞) → 통지 → `writeBackCaster`.
    - `executeDebuffSpell.ts`: 입력 `creature`를 `target: {kind:'creature', creature} | {kind:'player', characterId}`로 바꾸고 `register` 직후 사람 갈래 위임. deps `Pick`에 `sendToCharacter` 등 부족한 키를 더한다.
    - 호출부 `ws/handlers/castDebuff.ts`, `itemUseCommon.ts` `resolveDebuffFamilyTarget`(계획 `creature` → `target`), `itemUseExecute.ts` `executeDebuffItem`을 맞춘다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/debuffCastGates.test.ts src/magic/debuffEffects.test.ts src/magic/debuffPlayerEffects.test.ts src/ws/handlers/castDebuff.pvp.test.ts src/ws/handlers/itemUse.pvp.test.ts` 통과, 위 strlen 경계·자기 지목·6종 반영·D5·반탄 3시점·DM 피해자 케이스 포함
  - [x] 몬스터 대상 골든 회귀 없음: `pnpm --filter server exec vitest run src/magic/castDebuff.test.ts src/ws/castDebuffLiveWorld.integration.test.ts src/ws/castDebuffEffects.integration.test.ts` 통과, `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/shared/src/oracle` 빈 출력
  - [x] `grep -rn 'PLAYER_TARGET_REJECT' packages/server/src --include='*.ts'`가 exit 1, 출력 없음
  - [x] `grep -rn '아직 사람은 공격할 수 없습니다' packages --include='*.ts'`가 exit 1, 출력 없음
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 590864407beee7cc0179f71fa87777e2fc80a786
- **Commit**: `feat(server): 디버프 6종을 사람에게 걸고 이혼대법 매혹을 기록한다`
  ```
  혼동·실명·공포·봉합구·이혼대법·백치술이 동의 판정 없이 사람에게
  걸린다(원본에 동의 판정이 없다). 혼동은 공격·시전 대기를 덮어쓰고,
  실명·공포·봉합구는 상태이상, 백치술은 경험치에 반영한다. 이혼대법은
  피해자 매혹 만료 시각과 시전자 매혹 목록을 남긴다. 사람 지목 일괄
  거부 문구를 지운다.
  ```

### [x] Story 6: 근접 공격의 플레이어 매혹 거부
- **Type**: tdd
- **Goal**: 매혹된 사람이 자신을 매혹한 사람을 근접 공격하면 은신·쿨다운을 건드리지 않고 한국어 원문으로 거부하고, 거부되지 않은 근접 사람 공격은 피해자 목록에서 공격자를 지운다(G4 소비부, D13).
- **Tasks**:
  - [x] T6.1 — Write failing melee charm tests in attack.charm.test.ts
    - 신규 `packages/server/src/ws/handlers/attack.charm.test.ts`. 전제: B가 A에게 이혼대법을 걸어 매혹한 상태 — 피해자 B의 `charmedPlayers`에 A id, A의 `charmedUntil >= now`.
      - A가 B를 공격 → `error{rule_rejected, '당신은 <B 이름>을(를) 너무 좋아해서 그럴수 없습니다.', id}`, A 은신·투명·`nextAttackAt` 불변, B·관찰자 송신 0건, B 목록 유지.
      - 만료(`charmedUntil = now - 1`) 뒤 → 거부 없이 진행하고 B 목록에서 A 제거.
      - 목록에는 있으나 A가 매혹 상태가 아님(`charmedUntil = 0`) → 진행하고 제거.
      - 진행했으나 PvP 게이트(RNOKIL)에 거부돼도 목록에서 제거됨(원본 command5.c:126-127이 게이트 :176보다 앞).
      - 몬스터 대상 공격은 어느 목록도 건드리지 않음. 미등록 공격자(첫 공격)는 거부되지 않음.
  - [x] T6.2 — Refuse charmed melee attacks after victim lookup in prepareAttack
    - `ws/handlers/attack.ts` (7') 피해자 조회 직후: `isPlayerCharmRefused(공격자 등록 상태(없으면 매혹 아님), 피해자 등록 상태, now)`면 거부 이벤트. `prepareAttack`은 부작용 없음을 유지한다.
  - [x] T6.3 — Remove the attacker from the victim charm list before stealth release
    - `ws/handlers/attack.ts` `registerAttack` 첫 단계(7b 은신 해제 앞): 대상이 사람이면 피해자 등록 전투상태 `charmedPlayers = removePlayerCharm(…, attackerId)`. 헤더 순서 설명에 이 단계를 더한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/attack.charm.test.ts` 통과, 위 거부·만료·비매혹·게이트 거부 후 제거·몬스터 무관·미등록 공격자 케이스 포함
  - [x] 근접 회귀 없음: `pnpm --filter server exec vitest run src/ws/handlers/attack.test.ts src/ws/handlers/attack.pvp.test.ts src/ws/handlers/attack.pvpDeath.test.ts src/ws/handlers/attack.invisibility.test.ts src/ws/handlers/attack.nameOrder.test.ts` 기존 기댓값 수정 없이 통과
  - [x] `wc -l < packages/server/src/ws/handlers/attack.ts` 출력이 800 이하
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 04c47c27f7bd5282e1a38048f3306f1baaca8054
- **Commit**: `feat(server): 매혹된 사람이 매혹한 사람을 근접 공격하지 못하게 한다`
  ```
  근접 공격이 피해자를 확인한 뒤 은신 해제 전에, 공격자가 매혹 중이고
  피해자 매혹 목록에 있으면 원본 문구로 거부한다. 거부되지 않은 사람
  공격은 피해자 목록에서 공격자를 지운다(command5.c:121-128).
  ```

### [x] Story 7: 주문·디버프 PvP 세 세션 통합 테스트
- **Type**: tdd
- **Goal**: 실제 조립(라우터 디스패치)과 세 세션(A 시전자·B 피해자·C 관찰자)으로 공격 주문 생존·거부·처치, 디버프 반영, 플레이어 매혹 거부의 소켓별 순서와 와이어 유효성을 고정한다(G1~G5 통합, 스펙 §3.6·§8).
- **Tasks**:
  - [x] T7.1 — Build a three-session harness reusing the PvP live-world setup
    - 신규 `packages/server/src/ws/pvpSpellLiveWorld.integration.test.ts`. `pvpLiveWorld.integration.test.ts`의 조립과 `creatureTickLiveWorld.testutil.ts`의 `expectAllSentWireValid`를 재사용한다. A·B `chaos: true`, 같은 방, A에게 공격 주문·이혼대법·공포·실명 습득(실명은 SUB_DM↑ 클래스).
  - [x] T7.2 — Cover offensive spell survive, safe-room refusal, and kill
    - 생존: 소켓별 순서가 스펙 §3.6 표와 같다(A `magic:cast hit → character:stats`, B `magic:pvpReceived → character:stats`, C `magic:pvpObserved`).
    - RNOKIL 방: A만 `error{rule_rejected}`, B·C 수신 0건, A MP 불변.
    - 처치: A `magic:cast{killed:true}`가 B 퇴장 presence보다 먼저, B 부활 방 이동, B 경험치 불변, C `magic:pvpObserved{died:true}` → presence → `world:room`.
  - [x] T7.3 — Cover debuff application and pulse stability
    - 공포·실명: B 라이브 문서 `statusEffects`에 반영, 다음 health pulse(틱 진행) 뒤에도 등록 전투상태 flags가 PFEARS·PBLIND를 유지.
    - 혼동: B 다음 공격이 대기 문구로 거부됨.
  - [x] T7.4 — Cover charm refusal and its survival across the victim death
    - A가 B에게 이혼대법 적용(A level ≥ B level) → B가 A를 근접 공격하면 한국어 거부, 공격 주문이면 "You just can't bring yourself to do that.".
    - B가 사망·부활한 뒤에도 매혹 만료 전이면 B의 A 근접 공격이 계속 거부됨(확인한 사실 1·2 — 원본 `die()`가 매혹을 지우지 않음). 실명도 부활 뒤 유지(확인한 사실 2 덧붙임).
    - 모든 송신 프레임에 `expectAllSentWireValid`.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/pvpSpellLiveWorld.integration.test.ts` 통과, T7.2~T7.4 케이스 포함
  - [x] RED 확인 기록: 매혹 거부 술어를 임시로 늘 `false`로 바꾼 상태에서 T7.4 단언이 실패하는 것을 한 번 확인하고 되돌린다(Story 보고에 실패한 테스트 이름을 남긴다)
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- data/world legacy/muhan packages/port packages/server/src/ws/liveWorldWiring.ts` 빈 출력
  - [x] `pnpm --filter server test`·`pnpm --filter server lint` 통과
- **Done**: 5af300a9e1e54d13253e3757290f2ac88d6af08e
- **Commit**: `test(server): 주문·디버프 PvP 세 세션 통합 테스트를 더한다`
  ```
  시전자·피해자·관찰자 세 세션으로 공격 주문 생존·안전지대 거부·처치,
  공포·실명·혼동 반영, 이혼대법 뒤 근접·주문 거부와 사망 뒤 유지를
  전체 조립에서 고정한다. 모든 송신 프레임을 스키마로 검사한다.
  ```

### [ ] Story 8: 기준 문서 갱신
- **Type**: config
- **Goal**: `docs/specs/`의 전투·마법·플래그·이름 해석·프로토콜 문서가 공격 주문·디버프의 사람 대상, 플레이어 매혹, 프로토콜 v44를 반영하게 한다.
- **Tasks**:
  - [ ] T8.1 — Update combat.md for spell PvP, player charm, and carry fields
    - `docs/specs/combat.md`: :618 범위 밖 항목(`PLAYER_TARGET_REJECT`, PCHARM 거부)을 구현됨으로, 근접 사람 대상 절에 매혹 거부 단계(D13), :413의 "플레이어 대상 매혹 범위 밖"을 정리, :682 carry 필드 목록에 `charmedPlayers`·`charmedUntil`, `checkPvpGate` 규칙표(D1)와 PvP 사망 seam 재사용을 적는다. 사망이 매혹·실명을 지우지 않는다는 원본 근거(creature.c:371-526)를 적는다.
  - [ ] T8.2 — Update magic.md target tables, debuff player effects, and decisions
    - `docs/specs/magic.md`: :226·:322 대상 해석 서술을 사람 대상 갈래와 strlen 경계(D8)로, :324의 "`strlen < 3` 거부는 두지 않는다"를 고치고(:384 자기 시전 행은 범위 밖이므로 그대로 두되 사람 먼저 2종의 자기 지목 D9를 적는다), 디버프 사람 효과 표(스펙 §3.3), PRMAGI 감산(D4), 동의 게이트 없음(D5), :506 "플레이어 대상 매혹: 범위 밖"을 구현됨으로 바꾸고 PCHARM 비저장(D12)을 의도된 차이로 적는다. 실명은 "개안술로만 풀린다"로 적는다(스펙 §3.3의 "사망으로" 서술을 바로잡음).
  - [ ] T8.3 — Update character-flags.md and name-matching.md
    - `docs/specs/character-flags.md`: 사람 실명·공포·봉합구가 PvP로도 생긴다는 점과 매혹은 플래그가 아니라 전투상태 `charmedUntil`로 표현한다는 점.
    - `docs/specs/name-matching.md` :141 부근: 공격 주문 이름 질의 2바이트, 몬스터 먼저 디버프 3바이트, 사람 먼저 디버프·id 지목은 검사 없음.
  - [ ] T8.4 — Update transport-protocol.md for the three events and v44
    - `docs/specs/transport-protocol.md:31`: `PROTOCOL_VERSION = 44`(버전 규칙으로 다시 매겼으면 그 값)와 직전 bump 설명. 이벤트 표에 `magic:pvpReceived`·`magic:pvpObserved`·`magic:debuffReceived`(수신 범위·null actor·refine).
- **Completion Criteria**:
  - [ ] `grep -rn 'PLAYER_TARGET_REJECT' docs/specs --include='*.md'`가 exit 1, 출력 없음
  - [ ] `grep -n 'PROTOCOL_VERSION = 44' docs/specs/transport-protocol.md` 1줄 이상(다시 매겼으면 그 값)
  - [ ] `grep -cE 'magic:pvpReceived|magic:pvpObserved|magic:debuffReceived' docs/specs/transport-protocol.md`가 3 이상
  - [ ] `grep -n 'charmedUntil' docs/specs/combat.md docs/specs/magic.md` 각 파일 1줄 이상
  - [ ] 커밋 전 `git diff --name-only HEAD`의 모든 경로가 `docs/specs/`로 시작한다(이 Story는 `docs/specs/`만 바꾼다)
- **Commit**: `docs(specs): 주문·디버프 PvP와 플레이어 매혹을 기준 문서에 반영한다`
  ```
  combat·magic·character-flags·name-matching·transport-protocol에
  공격 주문·디버프의 사람 대상 판정, 디버프 사람 효과, 플레이어 매혹
  거부와 비저장, 이름 질의 길이 경계, 새 이벤트 3종과 프로토콜 버전을
  적는다.
  ```
