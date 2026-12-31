# Implementation Plan: combat-target-health-bar

## Overview

공격이 맞으면 결과 줄 끝에 대상의 남은 체력 막대를 붙인다. Story 1이 막대의 칸 수와 색 단계를 shared 한 모듈로 모으고, Story 2가 라운드 보고서에 반격마다의 몬스터 체력을 남긴다. Story 3이 다섯 이벤트에 막대 값을 싣고 프로토콜을 95로 올리며, Story 4가 로그 줄에 막대를 그린다. Story마다 빌드, 타입 검사, 린트, 테스트가 통과한다.

## Spec Reference
> Based on: `docs/topics/combat-target-health-bar/spec.md`

## 정한 것

스펙이 정하지 않았거나 코드를 보고 정한 것만 적는다.

| 항목 | 정한 것 | 까닭 |
|---|---|---|
| Story를 나눈 자리 | 와이어 필드, 서버 조립, 전체 fixture를 한 Story(3)에 둔다. 반격 직후 체력의 기록(Story 2)만 앞으로 뺀다 | strict 객체의 필수 필드라 스키마만 넣으면 서버 조립과 클라이언트 fixture의 타입 검사가 깨진다. 이벤트별로 나누면 프로토콜 번호를 여러 번 올려야 한다. 보고서의 필드는 와이어와 무관해 따로 커밋할 수 있다 |
| `healthBarSchema`를 넣는 때 | Story 3 | Story 1에 넣으면 쓰는 곳이 없다 |
| 몬스터 체력을 읽는 자리 | 이벤트를 조립하는 자리에서 `creature.hpcur`를 읽는다 | 근접, 차기, 주문 모두 사망 처리 **뒤**에 조립한다. 하지만 몬스터의 사망 처리는 `hpcur`를 바꾸지 않아 값은 처리 전과 같다. 처치 테스트로 고정한다 |
| 사람 체력을 읽는 자리 | 피해를 뺀 직후의 `victimState.hpCurrent` | 아래 "사람 대상에서 체력을 읽는 자리" 표 |
| 반격의 막대 변환 | `ws/combatRoundProjection.ts`가 한다. 보고서에는 숫자 `creatureHpAfter`만 둔다 | `combat/`에서 `info/`를 가져오는 것을 막는 의존성 규칙은 없지만, 전투 코어가 표시 형식을 알 필요가 없다 |
| 막대가 있는 줄의 들여쓰기 | 이어진 줄을 들이지 않는다(`padding-left: 0`, `text-indent: 0`) | 폭 320px의 `더 크게`(본문 20px)에서 막대는 17글자 × 10px = 170px이다. 문장 칸은 약 192px이고, 2em을 들이면 152px만 남아 넘친다. 들여쓰기는 대화를 흉내 낸 글을 막으려는 것이고 전투 줄에는 자유롭게 쓴 글이 없다 |
| 막대 글을 만드는 함수 | `healthBarParts(cells)`가 `=` 부분과 공백 부분을 돌려준다 | `상태` 줄은 이어 붙여 쓰고, `HealthBar`는 `=`만 따로 칠한다 |

### 사람 대상에서 체력을 읽는 자리

세 경로 모두 체력을 되살리는 것은 `notifyPlayerDeath`가 부르는 `firePvpDeath`다. 막대는 그보다 앞에서 만든다. 최대치는 모두 `resolveEffectiveHpMax(피해자 캐릭터, now)`다.

| 경로 | 막대를 만드는 자리 | 사망 처리 |
|---|---|---|
| 근접 | `ws/handlers/attackPlayer.ts`에서 `strikeVictim` 직후 `attacked`를 짓는 곳 | 같은 함수의 뒤쪽 |
| 차기 | `ws/handlers/meleeSkillPlayer.ts`의 `executePlayerMeleeSkill`에서 `victimState.hpCurrent -= damage` 뒤, `buildMeleeResult`를 부르는 곳 | `pushThenRun`의 마지막 콜백 |
| 주문 | `ws/handlers/offensiveAtPlayer.ts`에서 `castAtVictim` 직후 `execution`을 짓는 곳 | `casterEvents`를 보낸 뒤의 `afterResponse` |

## 기존 테스트에서 바꿀 곳

새 필드 때문에 전체 값을 견주거나 타입이 맞지 않게 되는 곳이다. `toMatchObject`와 `objectContaining`만 쓰는 테스트는 그대로 통과하므로 적지 않는다. 표에 없는 곳은 `pnpm type-check`와 `pnpm test`가 드러낸다. 그때도 단정을 느슨하게 바꾸지 않고 기대값에 새 필드를 더한다.

### Story 2 (서버)

`counters`의 원소에 `creatureHpAfter`를 더한다.

| 파일 (`packages/server/src/ws/`) | 바꿀 것 |
|---|---|
| `combatRoundProjection.test.ts` | `counters`를 적은 모든 사례 |
| `combatRoundNotifier.test.ts` | `counters`를 적은 모든 사례 |
| `combatRoundNotifier.expDrain.test.ts` | `counters`를 적은 한 사례 |
| `combatRoundNotifier.weaponDrop.test.ts` | 도우미 `counter()` |
| `combatDebugLog.test.ts` | 입력만. 로그의 기대값은 그대로다 |

`combatRoundNotifier.testutil.ts`와 `statusGrant.test.ts`는 `counters`가 비어 있어 그대로다.

### Story 3 (shared)

| 파일 (`packages/shared/src/protocol/`) | 바꿀 것 |
|---|---|
| `events.combat.test.ts` | `validAttacked`, `validCounter`와 이를 덮어쓰는 빗나감 사례 |
| `events.expDrain.test.ts` | 라운드의 `counter` |
| `events.pvp.test.ts` | `attacked`와 본문에 적은 `combat:attacked` |
| `meleeSkillWire.test.ts` | `skill:meleeResult`의 `valid`(맹공이므로 null) |
| `events.magic.test.ts`, `events.itemUse.test.ts` | `validHit` |
| `events.buff.test.ts`, `events.debuff.test.ts` | 명중 `magic:cast` |
| `version.test.ts`, `index.test.ts` | 94를 95로 |

거부를 보는 기존 사례는 `targetHealth`를 올바르게 채운다. 빠뜨리면 원래 보려던 까닭이 아니라 새 필드 때문에 거부되어 거짓으로 통과한다.

### Story 3 (서버)

| 파일 (`packages/server/src/ws/`) | 바꿀 것 |
|---|---|
| `combatRoundProjection.test.ts` | `counter`를 `toEqual`로 보는 사례 |
| `creatureTickLiveWorld.integration.test.ts` | 라운드 전체를 견주는 두 사례의 `counter`(빗나감은 null) |
| `creatureTickLiveWorld.multiRecipient.integration.test.ts` | `counter`의 `toEqual` 세 곳 |
| `creatureTickLiveWorld.deathCancel.integration.test.ts` | Q의 `counter`를 보는 `toEqual` |
| `meleeSkillLiveWorld.integration.test.ts` | 맹공 결과의 `toEqual`(null) |
| `handlers/castEvents.test.ts` | `playerHit`와 명중의 `toEqual` |
| `handlers/cast.test.ts` | 명중 `magic:cast`의 `toEqual` |
| `handlers/meleeSkillEvents.test.ts` | `buildMeleeResult`의 인자, `toEqual`, 키 목록 |
| `handlers/meleeSkillCreature.test.ts`, `handlers/meleeSkillPlayer.test.ts` | 기습과 맹공 결과의 `toEqual`(null) |

### Story 3 (클라이언트)

| 파일 (`packages/client/`) | 바꿀 것 |
|---|---|
| `src/test/serverEventSamples.combat.testutil.ts` | `combat:attacked`, `combat:pvpAttacked`는 막대, `skill:meleeResult`(맹공)는 null |
| `src/App.channelFilter.test.tsx`, `src/App.panels.test.tsx` | `combat:attacked` |
| `src/components/describeEvent.combat.test.ts` | `COUNTER`와 빗나감 두 사례, `attacked()` 도우미(`hit`에 맞춰 고른다) |
| `src/components/describeEvent.expDrain.test.ts` | `counter` |
| `src/components/describeEvent.itemUse.test.ts`, `describeEvent.magic.test.ts`, `describeEvent.actorParticles.test.ts` | 명중 `magic:cast` |
| `src/components/describeEvent.summary.test.ts` | `attacked()`와 빗나감 사례(null) |
| `src/components/describeMeleeSkillEvent.test.ts` | `result()` 도우미(차기 성공만 막대) |
| `src/components/logCategory.test.ts` | 명중 `magic:cast`. `STRIKE`는 받은 피해와 반격이 함께 쓰므로 반격용 값을 따로 둔다 |
| `src/transport/wsClient.lastError.test.ts`, `wsClient.room.test.ts` | `COMBAT_ATTACKED`, 라운드의 `counter` |
| `e2e/firstTimeTips.spec.ts`, `e2e/unseenTells.spec.ts` | `combat:attacked`. 클라이언트 타입 검사가 `e2e`도 본다 |

### Story 4

| 파일 (`packages/client/src/`) | 바꿀 것 |
|---|---|
| `components/GameLog.rows.test.tsx` | 줄의 글을 `describeEvent`와 견주는 사례. 도우미 `sentenceOf`가 `role="img"` 요소와 끝의 빈칸을 뺀 글을 돌려주게 하고, 마지막 자식의 `textContent`를 직접 보는 곳도 이 도우미를 쓴다 |

`App.panels.test.tsx`의 `getByText`는 요소가 직접 가진 글만 보고 `App.channelFilter.test.tsx`는 포함 여부만 보므로 그대로다.

## Story List

### [x] Story 1: 체력 막대의 칸 수와 색 단계를 한 모듈로 모은다
- **Type**: refactor
- **Goal**: 막대의 칸 수와 색 단계를 `healthBar.ts` 한 곳에서 정하고 서버와 클라이언트가 함께 쓰게 하며, 동작은 바꾸지 않는다.
- **Tasks**:
  - [x] T1.1 — healthBar 모듈로 칸 수와 색 단계 스키마를 옮긴다
    - 새 파일 `packages/shared/src/protocol/healthBar.ts`: `HP_BAR_CELLS_MAX`, `hpBarTierSchema`, `HpBarTier`. `infoEvents.ts`에서 옮기고 `infoEvents.ts`는 가져다 쓴다.
    - `packages/shared/src/protocol/index.ts`: 세 이름을 `./healthBar.js`에서 내보낸다. 밖에서 가져오는 경로는 그대로다.
  - [x] T1.2 — 서버와 클라이언트가 공용 상수를 쓰게 한다
    - `packages/server/src/info/enemyStatus.ts`: 자기 상수를 지우고 `shared`에서 가져온다.
    - `packages/client/src/components/describeInfoEvent.ts`: `HP_BAR_WIDTH`를 지우고 `shared/protocol`에서 가져온다.
  - [x] T1.3 — 기존 테스트를 고치지 않고 통과하는지 확인한다
- **Completion Criteria**:
  - [x] 기존 테스트 파일을 하나도 고치지 않았고 `pnpm --filter shared build` 뒤 다음이 통과한다: `pnpm --filter server exec vitest run src/info/enemyStatus.test.ts`, `pnpm --filter client exec vitest run src/components/GameLog.multiline.test.tsx src/App.info.test.tsx`
  - [x] `grep -rnE '(HP_BAR_CELLS_MAX|HP_BAR_WIDTH) = ' packages/shared/src packages/server/src packages/client/src`의 출력이 `packages/shared/src/protocol/healthBar.ts` 한 줄뿐이다.
  - [x] 저장소 루트에서 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.
- **Done**: d2918ec2f6ea87077297a6adccccefe8129bb72a
- **Commit**: `refactor(shared): 체력 막대의 칸 수와 색 단계를 한 모듈로 모은다`
  ```
  칸 수 15를 스키마, 서버의 계산, 클라이언트의 문장이 따로 적었다. 전투 이벤트도
  같은 막대를 쓸 수 있게 정보 이벤트 모듈에서 떼어 내고 한 상수를 함께 쓴다.

  관련 이슈: #553
  ```

### [x] Story 2: 라운드 보고서에 반격 직후의 몬스터 체력을 남긴다
- **Type**: tdd
- **Goal**: `CombatRoundReport.counters`의 원소마다 그 반격 직후의 몬스터 체력을 `creatureHpAfter`로 기록한다.
- **Tasks**:
  - [x] T2.1 — 반격마다 체력이 다르게 남는 것을 테스트로 적는다
    - 파일: `packages/server/src/combat/combatTick.test.ts`. "counters는 실제 굴린 반격만 굴린 순서대로 담는다" 사례의 준비를 따른다.
    - 두 사람이 차례로 맞히면 첫 원소는 처음 체력에서 첫 피해만, 둘째 원소는 두 피해를 모두 뺀 값이다. 라운드 끝의 `creature.hpcur`와 첫 원소가 다르다.
    - 빗나간 반격은 앞의 체력 그대로이고, 처치한 반격은 1 미만이다.
  - [x] T2.2 — 고치기 전 코드에서 새 사례가 단정 실패로 끝나는지 확인한다
    - 필드가 없어 `undefined`와 견주다 실패하는 것이 맞다.
  - [x] T2.3 — 보고서에 creatureHpAfter를 더한다
    - `packages/server/src/combat/combatTick.ts`: `CombatRoundReport.counters`와 지역 배열의 타입에 `creatureHpAfter: number`를 더한다. 공격 결과를 먼저 받은 뒤 `creature.hpcur`를 읽어 `fireDeath`보다 앞에서 함께 넣는다.
    - 굴림의 횟수와 순서, 쿨다운, 사망 처리의 순서는 그대로 둔다.
  - [x] T2.4 — counters를 적은 서버 fixture에 새 필드를 더한다
    - "기존 테스트에서 바꿀 곳"의 Story 2 표
  - [x] T2.5 — 전투 디버그 로그의 필드가 그대로인지 확인한다
    - `combatRoundNotifier.ts`의 로그에는 체력을 더하지 않는다.
- **Completion Criteria**:
  - [x] T2.1의 새 사례가 고치기 전 코드에서 단정 실패로 끝난 것을 확인했다.
  - [x] 통과한다: `pnpm --filter server exec vitest run src/combat src/ws/combatRoundProjection.test.ts src/ws/combatRoundNotifier.test.ts src/ws/combatRoundNotifier.expDrain.test.ts src/ws/combatRoundNotifier.weaponDrop.test.ts src/ws/combatDebugLog.test.ts`
  - [x] 굴림과 사망 처리의 순서를 보는 기존 `combatTick*.test.ts` 사례를 고치지 않고 통과한다.
  - [x] `combatDebugLog.test.ts`의 로그 기대값을 고치지 않고 통과한다.
  - [x] 저장소 루트에서 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.
- **Done**: e4713268c1c8eb783a9b396ae0110c7d8e5d822d
- **Commit**: `feat(server): 라운드 보고서에 반격 직후의 몬스터 체력을 남긴다`
  ```
  여러 사람이 차례로 반격하면 라운드 끝의 체력에는 뒤에 때린 사람의 피해까지
  섞인다. 각자 자기 반격의 결과를 볼 수 있게 반격마다 체력을 기록한다.

  관련 이슈: #553
  ```

### [x] Story 3: 명중 결과에 대상의 체력 막대 값을 싣는다
- **Type**: tdd
- **Goal**: 공격한 사람이 받는 다섯 이벤트에만 대상의 막대 값을 싣고 프로토콜을 95로 올린다(G1~G5의 와이어와 서버).
- **Tasks**:
  - [x] T3.1 — 스키마가 받을 값과 거부할 값을 테스트로 적는다
    - 새 파일 `packages/shared/src/protocol/events.targetHealth.test.ts`. 모든 사례를 `serverEventSchema`로 본다.
    - 받음: 다섯 이벤트의 명중 + 막대, 빗나감 + null. 차기가 아닌 기술 성공 + null.
    - 거부: 명중 + null, 빗나감 + 막대, 맹공 성공 + 막대, 차기 실패 + 막대, 필드 없음, `magic:cast` 명중 + null.
    - 거부: `cells`가 -1, 16, 1.5인 것, 모르는 `tier`, 막대 안의 여분 필드(`hpcur`).
    - 거부: `combat:round`의 `received`, `combat:observed`, `combat:pvpReceived`, `combat:pvpObserved`, `skill:meleeReceived`, `skill:meleeObserved`, `magic:observed`, `magic:pvpReceived`, `magic:pvpObserved`에 넣은 `targetHealth`. 같은 값에서 `targetHealth`만 빼면 받는 것을 함께 단정한다.
  - [x] T3.2 — 근접 공격의 막대를 테스트로 적는다
    - `packages/server/src/ws/handlers/attack.execution.test.ts`(몬스터), `attack.pvp.test.ts`와 `attack.pvpDeath.test.ts`(사람): 명중은 남은 체력에 맞는 칸과 단계, 빗나감은 null, 처치는 `{ cells: 0, tier: 'red' }`.
    - 사람 처치에서는 되살아난 뒤의 체력이 가득 찬 것도 함께 단정해, 되살아난 값을 읽으면 실패하게 한다.
    - `attack.pvp.test.ts`: 대상이 잠력격발 중이면 최대치에 100이 더해진다. 100을 더한 경우와 아닌 경우의 칸 수가 다른 체력을 고른다.
  - [x] T3.3 — 반격의 막대를 테스트로 적는다
    - `combatRoundProjection.test.ts`: 두 사람의 `creatureHpAfter`가 다르고 `creature.hpcur`도 또 다른 값일 때 각자 자기 값의 막대를 받는다. 빗나감은 null, 처치는 0칸 `red`다. `received`에는 필드가 없다.
    - `creatureTickLiveWorld.multiRecipient.integration.test.ts`: 두 사람이 모두 맞히는 라운드를 더해 실제 조립에서 두 막대가 서로 다른 것을 본다.
  - [x] T3.4 — 차기의 막대를 테스트로 적는다
    - `meleeSkillCreature.test.ts`, `meleeSkillPlayer.test.ts`: 차기 명중, 실패(null), 처치(0칸 `red`), 사람 대상의 잠력격발 최대치. 기습, 교란, 맹공은 성공해도 null이다.
  - [x] T3.5 — 공격 주문의 막대를 테스트로 적는다
    - `cast.test.ts`, `cast.pvp.test.ts`: 명중, 처치, 사람 대상의 잠력격발 최대치. 실패와 자신에게 건 주문에는 필드가 없다.
    - `itemUseRead.test.ts`, `itemUseZap.test.ts`: 두루마리와 지팡이의 명중에도 같은 막대가 있다.
  - [x] T3.6 — 피해자와 구경꾼에게 막대가 새지 않는 것을 테스트로 적는다
    - 근접, 차기, 공격 주문을 몬스터와 사람에게 맞힌 뒤, 다른 사람이 받은 이벤트를 모두 직렬화해 `targetHealth`가 없음을 본다. 같은 사례에서 공격자가 막대를 받았고 다른 사람이 받은 이벤트가 1건 이상임을 함께 단정한다. 파일은 `attack.observers.test.ts`, `attack.pvp.test.ts`, `meleeSkillCreature.test.ts`, `meleeSkillPlayer.test.ts`, `cast.test.ts`, `cast.pvp.test.ts`다.
  - [x] T3.7 — 고치기 전 코드에서 새 사례가 단정 실패로 끝나는지 확인한다
    - 지금도 거부되거나 통과하는 사례(필드 없는 빗나감, 여분 필드라 거부되는 값)는 보존 사례라 세지 않는다. 다섯 이벤트마다 명중과 처치의 막대, 명중 + null 거부는 실패해야 한다. T3.6은 공격자의 막대를 보는 단정에서 실패한다.
    - refine이 없으면 `명중 + null`은 필드를 모르는 지금도 거부된다. 그래서 거부 사례는 짝이 되는 올바른 값이 받아지는 단정과 한 사례로 묶는다.
  - [x] T3.8 — 스키마에 막대를 더하고 프로토콜을 95로 올린다
    - `healthBar.ts`: `healthBarSchema`(strict, `cells` 0~`HP_BAR_CELLS_MAX` 정수, `tier`)와 타입 `HealthBar`. `protocol/index.ts`에서 내보낸다.
    - `combatEvents.ts`: `combat:attacked`에 필드와 refine을 더한다. `strikeResultShape`는 `received`도 쓰므로 고치지 않고, `counter`만 `z.strictObject({ ...strikeResultShape, targetHealth })`에 refine과 `nullable()`을 차례로 붙인다.
    - `pvpEvents.ts`: `pvpAttackedEventSchema`에만 더한다. 세 이벤트가 쓰는 `pvpJudgementShape`는 고치지 않는다.
    - `skillEvents.ts`: `skill:meleeResult`에 더하고 기존 refine(`circleNeverKills`)은 남긴다. `magicEvents.ts`: 명중 갈래에 null 없는 필수 필드를 더한다.
    - `events.ts`의 등록은 그대로다. refine 붙은 객체가 이미 같은 유니온에 있다.
    - `version.ts`: 95의 주석을 앞 번호의 형식으로 적는다. 토픽 이름, 다섯 이벤트의 `targetHealth`, strict 객체의 필수 필드라 구버전과 서로 거부한다는 것, 병합 직전 develop 값 + 1로 다시 매긴다는 규칙을 담는다.
  - [x] T3.9 — 서버의 다섯 경로에서 막대를 조립한다
    - `attack.ts`의 `finishAttack`: `fumble` 옆에 더한다. `judgementFields`에는 넣지 않는다.
    - `attackPlayer.ts`: `attacked`에만 더한다. `pvpJudgement`에는 넣지 않는다.
    - `combatRoundProjection.ts`: `toStrike`는 받은 피해와 반격이 함께 쓰므로 반환 타입에서 `targetHealth`를 빼고, `counter`에만 `computeHpBar(counter.creatureHpAfter, report.creature.hpmax)`를 더한다.
    - `meleeSkillEvents.ts`: `buildMeleeResult`가 막대를 인자로 받는다. 피해자와 관찰자도 쓰는 `MeleeOutcome`에는 넣지 않는다. 두 호출부는 차기가 맞았을 때만 막대를 넘긴다.
    - `castEvents.ts`: `CastExecution`의 `creature`에 `hpcur`와 `hpmax`를, `player`에 `targetHealth`를 더하고 `buildMagicCastEvent`의 명중에만 싣는다. `player`의 값은 `offensiveAtPlayer.ts`가 채운다. `buildMagicObservedEvent`는 그대로다.
    - 두루마리와 지팡이는 `itemUseExecute.ts`의 `stampCast`가 이벤트를 펼쳐 `delivery`만 더하므로 따로 고치지 않는다.
  - [x] T3.10 — shared, 서버, 클라이언트, e2e의 fixture를 고친다
    - "기존 테스트에서 바꿀 곳"의 Story 3 표 셋. shared를 고친 뒤 `pnpm --filter shared build`를 먼저 돌린다.
    - 화면은 이 Story에서 바꾸지 않는다.
- **Completion Criteria**:
  - [x] T3.7에서 실패해야 한다고 적은 사례가 고치기 전 코드에서 단정 실패로 끝난 것을 확인했다.
  - [x] 통과한다: `pnpm --filter shared exec vitest run src/protocol`
  - [x] 통과한다: `pnpm --filter server exec vitest run src/ws src/combat src/info`
  - [x] 다섯 이벤트마다 명중, 빗나감(주문은 실패), 처치의 사례가 있다.
  - [x] 두 사람이 반격한 라운드에서 막대가 서로 다르고 각자 자기 반격 직후의 값이다.
  - [x] 사람 대상의 근접, 차기, 주문 모두 잠력격발의 +100이 최대치에 든다.
  - [x] 피해자와 구경꾼이 받은 이벤트에 `targetHealth`가 없다(T3.6).
  - [x] `grep -rnE 'toBe\(94\)' packages/shared/src/protocol`이 출력 없이 exit 1이고, `grep -n 'PROTOCOL_VERSION = 95' packages/shared/src/protocol/version.ts`가 한 줄을 낸다.
  - [x] 저장소 루트에서 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.
- **Done**: 667fc11c3b27f1c0d240172ff0f9e877a6b2ca7a
- **Commit**: `feat(server): 명중 결과에 대상의 체력 막대 값을 싣는다`
  ```
  근접 공격, 라운드의 반격, 차기, 공격 주문이 맞으면 공격한 사람의 결과 이벤트에
  대상의 남은 체력을 칸 수와 색 단계로 싣는다. 체력 숫자는 보내지 않고, 피해자와
  구경꾼의 이벤트는 바꾸지 않는다. 필수 필드가 늘어 프로토콜을 95로 올린다.

  관련 이슈: #553
  ```

### [ ] Story 4: 공격이 맞은 줄 끝에 대상의 체력 막대를 그린다
- **Type**: tdd
- **Goal**: 명중한 결과 줄의 문장 끝에 막대를 그리고, 좁은 화면과 스크린 리더에서도 온전히 전한다(G1~G4의 화면).
- **Tasks**:
  - [ ] T4.1 — 막대의 글과 고르는 함수를 테스트로 적는다
    - 새 파일 `packages/client/src/components/targetHealth.test.ts`: 다섯 이벤트의 명중은 그 막대를, 빗나감과 반격 없는 라운드와 나머지 이벤트 표본은 null을 돌려준다.
    - 새 파일 `packages/client/src/components/HealthBar.test.tsx`: 0, 8, 15칸의 글이 대괄호까지 17글자다. `=`를 담은 요소만 `HEALTH_TIER_COLOR`의 색이고 대괄호에는 색이 없다(다섯 단계). `role="img"`의 이름이 `남은 체력 15칸 중 8칸`이다.
  - [ ] T4.2 — 로그 줄의 막대를 테스트로 적는다
    - 새 파일 `packages/client/src/components/GameLog.healthBar.test.tsx`: 다섯 이벤트의 명중 줄은 `문장 + 빈칸 하나 + 막대`이고, 빗나간 줄에는 `img`가 없다. 처치 줄은 빈 막대다.
    - 보존: 막대가 있어도 분류 이름, 색 클래스, 굵기는 같은 이벤트의 규칙 그대로다. `상태` 줄의 글과 줄 전체의 색도 그대로다.
    - `GameLog.rows.test.tsx`: "기존 테스트에서 바꿀 곳"의 Story 4 표
  - [ ] T4.3 — 폭 320px의 막대를 e2e로 적는다
    - 새 파일 `packages/client/e2e/healthBar.spec.ts`. `fakeGameServer.ts`의 `serveGame`을 쓰고 준비는 `chatLine.spec.ts`를 따른다. 공용 도우미는 고치지 않는다.
    - 폭 320px에서 글자 크기 세 단계(`screenFit.ts`의 `saveTextSize`)마다 짧은 줄, 문장 뒤에 막대가 들지 않는 긴 줄, 0칸 막대인 처치 줄, 문장이 긴 공격 주문 줄을 본다.
    - 막대의 모든 글자가 한 줄에 있다(글자마다 `Range` 상자의 위쪽이 같다). 긴 줄에서는 막대가 문장의 마지막 줄보다 아래에 있다. 문장, 로그, 문서의 `scrollWidth`가 `clientWidth`를 넘지 않고 막대의 오른쪽 끝이 문장 칸 안이다.
    - 0칸과 15칸 막대의 폭이 같다(공백이 접히지 않는다).
  - [ ] T4.4 — 기존 공격 e2e에 막대를 더한다
    - `packages/client/e2e/attack.spec.ts`: 지금 단정을 남기고 그 뒤에 단계를 더한다. 첫 공격은 빗나갈 수 있으므로, 로그에 이름이 `/^남은 체력 15칸 중 \d+칸$/`인 `img`가 보일 때까지 `expect(async () => …).toPass()`로 `공격`을 다시 누른다. 버튼이 없으면 누르지 않는다. 반격이 맞아 나온 라운드 줄의 막대도 인정한다.
  - [ ] T4.5 — 고치기 전 코드에서 새 사례가 단정 실패로 끝나는지 확인한다
    - 새 모듈은 빈 껍데기(null을 돌려주는 함수, 빈 요소)를 먼저 만들어 import 실패가 아닌 단정 실패를 본다. `healthBar.spec.ts`도 막대가 없어 실패해야 한다. 보존 사례와 빗나간 줄은 세지 않는다.
  - [ ] T4.6 — 막대 글과 고르는 함수를 구현한다
    - `packages/client/src/components/healthBarParts.ts`: `healthBarParts(cells)`가 `=` 부분과 공백 부분을 돌려준다. `describeInfoEvent.ts`의 `describeStatus`도 이 함수를 쓴다.
    - `packages/client/src/components/targetHealth.ts`: `targetHealthOf(event)`. `GameLogRow`가 다섯 이벤트를 따로 알지 않게 한다.
  - [ ] T4.7 — HealthBar를 만들어 로그 줄에 붙인다
    - `HealthBar.tsx`, `HealthBar.module.css`: `display: inline-block; white-space: pre`로 두고 `=`만 인라인 색으로 칠한다. 이름의 15는 `HP_BAR_CELLS_MAX`로 만든다.
    - `GameLogRow.tsx`: `<code>` 안에서 문장 뒤에 빈칸 하나와 막대를 붙인다. 파일 머리의 주석에 막대를 더하고, `상태` 줄은 줄 전체를 칠하고 전투 줄은 `=`만 칠하는 차이를 적는다.
    - `GameLog.module.css`: 막대가 있는 줄의 문장은 이어진 줄을 들이지 않는다. 까닭(320px `더 크게`에서 막대가 들지 않음)을 주석에 남긴다.
    - `describeEvent`, `logCategory.ts`, 탭을 거르는 코드는 고치지 않는다.
- **Completion Criteria**:
  - [ ] 새 사례(보존 제외)와 `healthBar.spec.ts`가 고치기 전 코드에서 단정 실패로 끝난 것을 확인했다.
  - [ ] 통과한다: `pnpm --filter client exec vitest run src/components src/App.panels.test.tsx src/App.channelFilter.test.tsx src/App.info.test.tsx`
  - [ ] `describeEvent*.test.ts`, `logCategory.test.ts`, `GameLog.multiline.test.tsx`를 이 Story에서 고치지 않고 통과한다. 문장, 분류, 굵기, `상태` 줄이 그대로다.
  - [ ] 5173 포트를 다른 Vite가 쓰지 않는다. `lsof -nP -iTCP:5173 -sTCP:LISTEN`이 출력 없이 exit 1이다. 로컬의 Playwright는 떠 있는 서버를 다시 쓰므로 다른 worktree의 코드를 확인하게 될 수 있다.
  - [ ] 가짜 서버만 쓰는 e2e가 compose 없이 통과한다: `pnpm --filter client exec playwright test e2e/healthBar.spec.ts e2e/chatLine.spec.ts e2e/firstTimeTips.spec.ts e2e/unseenTells.spec.ts e2e/errorOverlay.spec.ts`
  - [ ] `attack.spec.ts`는 타입 검사와 린트를 통과한다. 실행은 PR의 e2e job으로 확인한다.
  - [ ] 저장소 루트에서 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.
- **Commit**: `feat(client): 공격이 맞은 줄 끝에 대상의 체력 막대를 그린다`
  ```
  때린 피해량만 나와 얼마나 더 때려야 하는지 알기 어려웠다. 원본처럼 공격이
  맞을 때마다 대상의 남은 체력을 15칸 막대로 보인다. 스크린 리더에는 기호 대신
  남은 칸 수를 알리고, 좁은 화면에서는 막대를 쪼개지 않고 다음 줄로 넘긴다.

  관련 이슈: #553
  ```

## CI로 확인하는 e2e

`attack.spec.ts`는 `resetStack`으로 compose 스택과 DB를 새로 만들므로 로컬 완료 기준에 넣지 않는다. PR의 e2e job이 확인한다. `healthBar.spec.ts`는 가짜 서버만 써서 로컬에서도 돈다. 브라우저가 없으면 먼저 `pnpm --filter client exec playwright install chromium`을 돌린다.

## 문서 단계 인계

스펙 §3.4의 참조 문서는 Story에서 고치지 않고 문서 단계에서 한꺼번에 고친다. 문서를 읽는 테스트는 찾지 못했다. 스펙에 없는 다음 내용도 함께 적는다.

- `docs/specs/combat.md`: 라운드 보고서의 `creatureHpAfter`
- `docs/specs/transport-shell.md`, `DESIGN.md`: 막대가 있는 줄은 이어진 줄을 들이지 않는다는 것과 까닭

`PROTOCOL_VERSION`의 코드 주석은 Story 3에서 적는다.

## 함께 진행 중인 토픽

- `mobile-header-vitals`: 머리글, `VitalsSummary`, 연결 아이콘과 e2e `composeBox`, `textSize`, `sessionGate`, `tightScreens`, `errorOverlay`, `brokenText`를 고친다. 이 계획이 고치는 파일과 겹치지 않는다. `firstTimeTips.spec.ts`와 `unseenTells.spec.ts`는 그 토픽이 실행만 한다.
- `hidden-item-id-guard`(#572)는 PR #574로 develop에 병합됐다. 고친 파일은 물건 지목의 판정과 그 테스트라 이 계획과 겹치지 않는다.

다른 토픽이 먼저 프로토콜 번호를 올리면 병합 직전에 develop 값 + 1로 다시 매기고, `version.ts`의 주석과 두 테스트의 숫자를 함께 고친다.

## 위험과 대응

| 위험 | 대응 |
|---|---|
| 받은 피해와 반격, 본인과 관찰자가 모양을 함께 써서 막대가 다른 사람에게 샌다 | 함께 쓰는 모양과 함수에는 넣지 않는다. strict 스키마의 거부(T3.1)와 실제로 보낸 이벤트(T3.6)로 확인한다 |
| 사람을 처치했을 때 되살아난 체력을 읽어 가득 찬 막대가 나온다 | 사망 처리 앞에서 막대를 만들고, 처치 사례에서 0칸을 단정한다 |
| 뒤에 때린 사람의 피해가 앞사람의 막대에 섞인다 | 반격마다 체력을 기록하고 두 막대가 다른 라운드로 확인한다 |
| 글꼴을 내려받지 못하면 대체 글꼴의 글자 폭이 넓어 320px `더 크게`에서 막대가 넘칠 수 있다 | 계산은 앱에 든 Nanum Gothic Coding 기준이다. e2e는 `document.fonts.ready`를 기다린 뒤 잰다. 대체 글꼴은 확인 범위에 넣지 않는다 |
| Story 3이 많은 파일을 고친다 | 제품 코드는 스키마와 다섯 조립 자리뿐이고 나머지는 fixture다. 화면 변경은 Story 4로 미룬다 |
