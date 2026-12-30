# 잠력격발 (up_dmg)

> 무적(9)·초인(10) 이상 클래스가 쓰는 오라클 `up_dmg()` 명령과 PUPDMG 타이머 효과(맨손 주사위 +5, 체력·도력 최대치 +100, 다중공격)의 영속·변환·만료·해제를 한곳에서 안내하는 진입점.

## 개요

오라클의 한글 명령어는 `잠력격발`이다(`global.c:389` `{ "잠력격발", 99, up_dmg }`). "초인"은 CARETAKER(class 10)의 이름이고 명령 이름이 아니다. 무적(INVINCIBLE, class 9)·초인·SUB_DM(11)·DM(12)이 쓸 수 있고 레벨 제한은 없다(`command9.c:196-254`). 도움말(`help/help.99`)은 사용 시 체력·도력이 오르고 주먹 타격치가 상승한다고 적는다.

이 문서는 기능 전체의 진입점이다. 효과의 소비처별 세부는 해당 문서가 담당하고 여기서는 링크로 넘긴다.

| 주제 | 문서 |
|---|---|
| PUPDMG(59) 비트 소유권·`projectBuffFlags`·전투 플래그 재조립 | [character-flags](character-flags.md) |
| 다중공격·맨손 피해 주사위 | [combat](combat.md) |
| `combat:upDmg` 명령·이벤트 3종·`PROTOCOL_VERSION` | [protocol-commands](protocol-commands.md)(명령) · [protocol-events](protocol-events.md)(이벤트) · [transport-protocol](transport-protocol.md)(번호) |
| 연마 guard·`downLevel` 해제 | [progression](progression.md) |
| 유효 최대치 래퍼(`resolveEffectiveHpMax`·`resolveEffectiveMpMax`)와 소비처 | [stats-core](stats-core.md) |
| 오프라인 타이머 보정·저장 정책 | [persistence](persistence.md), [save-policy](save-policy.md), [live-world-foundation](live-world-foundation.md) |
| 골든 fixture 관례 | [golden-fixture-harness](golden-fixture-harness.md) |
| 같은 뼈대를 쓰는 직업 자기 강화 기술 다섯 개(영속 엔트리 `selfBuffs`·만료 루틴 공유) | [class-skills](class-skills.md) |
| 용어(잠력격발·무적·초인) | [glossary](../glossary.md) |

효과 요약은 다음과 같다.

- 성공 시 120초 동안 맨손 기본 주사위 +5, 체력·도력 최대치 +100, 다중공격 입력 비트 PUPDMG가 켜지고, hp·mp가 새 최대치까지 회복된다.
- 성공하면 시전 시각부터 1200초, 실패하면 240초 뒤에 다시 쓸 수 있다.
- 효과는 만료 슬롯이 정리·통지하고, 연마와 `downLevel`이 해제한다.

## 구조 / 스키마

### 영속 필드와 활성 판정

`packages/shared/src/schema/character.ts`의 `characterSchema`에 이름 붙은 선택 필드가 있다.

```ts
upDmg: z
  .strictObject({
    until: z.int().min(0).nullable(), // 효과 만료 틱. null = 꺼짐
    readyAt: z.int().min(0),          // 다음 시도 가능 틱
  })
  .nullable()
  .optional()
```

- 오라클 `LT_UPDMG`(`mtype.h:202`) 한 슬롯이 겸하는 두 의미(효과 만료 `ltime + interval`, 재사용 대기 `ltime + 1200`)를 한 엔트리에 담는다.
- `.default`·backfill·`schemaVersion` bump가 없다. 키가 없거나 null이면 사용 이력 없음(대기 없음, 꺼짐)이다.
- 끄기는 키 삭제가 아니라 `until: null` 대입이다(flush가 `$set`만 쓴다). `readyAt`은 해제·만료 뒤에도 남는다.
- `buffs`는 `SPELL_CATALOG` 주문번호만 키로 받으므로 PUPDMG를 담지 않는다.

활성 판정은 `isUpDmgActive(character, now) = upDmg?.until != null && now <= upDmg.until`이다(`packages/shared/src/progression/upDmg.ts`). 규칙은 다음과 같다.

- `isBuffActive`처럼 `now == until`까지 활성이다(오라클은 `t > ltime + interval`이면 만료).
- `now`는 언제나 소비 시점의 틱이다. 오프라인 보정은 잔여 시간만 보존하고 활성 여부를 정하지 않는다.
- 오라클 `F_ISSET(PUPDMG)`에 대응하는 판정은 모든 소비처에서 이 함수 하나다. 별도의 "켜짐"(`until != null`) 판정은 없다.
- **정리 전 만료값**(`until != null && until < now`)은 만료 루틴이 아직 `until`을 null로 쓰지 않은 저장 상태다. 모든 소비처(비트 변환, 유효 최대치, 명령의 "사용 중" 검사, 연마·`downLevel` 해제)가 비활성과 같게 읽는다.

### shared 헬퍼와 상수 (`packages/shared/src/progression/upDmg.ts`)

| 이름 | 값 · 역할 |
|---|---|
| `UP_DMG_EFFECT_SEC` | 120 — 효과 지속(오라클 `interval = 120`) |
| `UP_DMG_SUCCESS_COOLDOWN_SEC` | 1200 — 성공 대기 |
| `UP_DMG_FAIL_COOLDOWN_SEC` | 240 — 실패 대기(오라클 `ltime = t - 960`) |
| `UP_DMG_VITAL_BONUS` | 100 — 체력·도력 최대치 보너스 |
| `UP_DMG_DICE_BONUS` | 5 — 맨손 주사위 보너스(`pdice += 5`) |
| `UP_DMG_CHANCE_CAP` | 85 — 성공률 상한 |
| `isUpDmgActive(character, now)` | 활성 판정 |
| `upDmgEffectOff({ readyAt })` | `{ until: null, readyAt }` 값을 만든다. 입력은 변이하지 않는다 |
| `releaseUpDmgIfActive(character, now)` | 활성이면 효과만 끈 새 문서, 아니면 입력과 **같은 참조**를 돌려준다. 호출처는 참조 동일성으로 해제 여부를 판정한다. 정리 전 만료값·`until: null`·null·키 없음은 해제 대상이 아니다 |

유효 최대치 래퍼는 `packages/shared/src/progression/maxResolvers.ts`의 `resolveEffectiveHpMax(char, now)`·`resolveEffectiveMpMax(char, now)`다. 기존 `resolveHpMax`·`resolveMpMax`에 활성이면 `UP_DMG_VITAL_BONUS`를 더하고, 기존 함수의 시그니처는 바꾸지 않는다. 교체·비교체 소비처 목록은 [stats-core](stats-core.md)가 담당한다.

### 효과 투영

포트는 hpmax·pdice를 저장하지 않으므로 오라클처럼 "+=, 만료 시 −="를 하지 않고 읽을 때마다 `isUpDmgActive`에서 파생한다.

| 효과 | 위치 |
|---|---|
| PUPDMG(59) 비트 | `packages/server/src/magic/buffEffects.ts` `projectBuffFlags`가 활성이면 세운다 |
| 맨손 주사위 +5 | `packages/server/src/combat/attackStats.ts` `playerBaseDamage`가 PUPDMG면 self 주사위 `pdice`에 5를 더한다. 무기 분기는 바뀌지 않는다 |
| 다중공격 | `combat/resolveAttack.ts`의 `multiAttackCount`가 PUPDMG를 읽는다(오라클 `command5.c:207-216`). 비트가 켜지면 수정 없이 동작한다 |
| 체력·도력 최대치 +100 | 위 유효 최대치 래퍼 |

전투상태 `flags`는 조립 시점 스냅샷이므로 활성화·만료·해제 때 `ws/refreshCombatState.ts`로 다시 조립한다.

### 서버 모듈 지도

| 파일 | 역할 |
|---|---|
| `packages/server/src/combat/upDmg.ts` | 순수 판정. `upDmgChance`, `upDmgSucceeds`, `upDmgWaitMessage`, 거부 문구 상수, `createUpDmgRng(mrand)`(굴림 seam, 생성 시 굴리지 않음). 직업 판정 `canUseUpDmg`(class ≥ 9)는 화면과 함께 쓰는 `packages/shared/src/progression/eligibility.ts`에 있다 |
| `packages/server/src/ws/handlers/upDmg.ts` | `createUpDmgHandler` — `combat:upDmg` 핸들러 |
| `packages/server/src/ws/upDmgExpiry.ts` | `createUpDmgExpiry` — 플레이어 한 명의 정리 전 만료값을 정리하는 **만료 정리 루틴**. 결과 `'none'`·`'expired'`·`'failed'`. 잠력격발과 직업 자기 강화 기술 다섯 개(`selfBuffs`)를 함께 정리한다(아래 "만료 루틴"). 대상 수집·정리·이벤트 매핑의 순수 함수는 `ws/timedSkillExpiry.ts` |
| `packages/server/src/ws/upDmgExpiryWiring.ts` | `createUpDmgExpiryHandler` — 1Hz 슬롯 처리기. 틱당 `now`를 1회 읽고 라이브 플레이어를 순회해 루틴을 부른다 |
| `packages/server/src/world/upDmgExpiryBinding.ts` | `createUpDmgExpiryBinding` — 전용 지연 바인딩 슬롯(`name: 'upDmgExpiry'`, 1Hz). 바인딩 전 no-op, `bind`는 1회만 허용(2회째는 throw), `slot` 참조는 바인딩 전후로 같다. 이 계약은 `world/lateBinding.ts`의 `createTickSlotBinding`이 구현한다 |
| `packages/server/src/ws/upDmgWiring.ts` | `assembleUpDmg` — 루틴을 1회 만들어 슬롯 처리기와 명령 deps에 같은 참조로 싣는다 |
| `packages/server/src/ws/commitRefreshedCharacter.ts` | 결과 문서 확정 헬퍼. 잠력격발 성공과 연마가 공유한다 |
| `packages/server/src/world/registerWorldSlots.ts` | 월드 슬롯 등록 순서를 고정한다 |

명령 등록 경로는 `ws/liveWorldWiring.ts`(`upDmgDeps`·`upDmgExpiry` 노출) → `ws/commandRegistryDeps.ts` → `ws/router.ts`(`registry.set('combat:upDmg', ...)`)다. `world/markCharacterDirty.ts`의 `snapshotCharacter`는 `upDmg`를 1단 복사한다(키가 없으면 키 없음, null은 null, 객체는 `{ ...upDmg }` 새 참조). `until: null` 객체도 그대로 실려 정리 상태가 `$set`으로 저장된다. `character/timerShift.ts`의 `shiftCharacterTimers`는 `upDmg.until`(null 아님)과 `readyAt`을 오프라인 `delta`만큼 민다(키가 없으면 만들지 않는다).

### 프로토콜과 클라이언트

| 항목 | 내용 |
|---|---|
| 명령 | `combat:upDmg { id? }` — 인자 없음. 전투(맨손 피해·다중공격)와 체력·도력에 걸리는 효과라 `combat` 네임스페이스 |
| 이벤트 | `combat:upDmgResult { succeeded }`(본인), `combat:upDmgObserved { actor: { characterId, name }, succeeded }`(같은 방 관찰자), `combat:upDmgExpired {}`(본인 만료 통지). 모두 상태 이벤트라 `correlationId`가 없다 |
| 거부 | 새 이벤트 없이 `error{rule_rejected, message}` |
| 버전 | `PROTOCOL_VERSION` 21 |
| `packages/client/src/transport/wsClient.ts` | `upDmg()` → `send({ type: 'combat:upDmg' })` |
| `packages/client/src/useGameActions.ts`·`packages/client/src/components/InputArea.tsx` | `upDmg` 콜백과 `SuggestionBar` 연결 |
| `packages/client/src/components/SuggestionBar.tsx` | 입력줄이 비었을 때 `canUpDmg`가 참이면 `잠력격발` 버튼을 보이고 `disabled`를 다른 버튼과 공유한다. `InputArea.tsx`가 `character:stats`의 직업과 `shared/progression`의 `canUseUpDmg`로 정해 무적 이상에게만 보인다. 사용 중·대기는 보지 않으며, 거부는 직접 친 명령의 자격까지 모두 서버가 한다 |
| `packages/client/src/components/describeEvent.ts` | 이벤트 3종을 오라클 문구로 그린다(아래 "동작 / 클라이언트 문구") |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | 세 이벤트를 기존 분류(본인 결과·관찰 이벤트·시스템 통지)에 넣는다 |

### 골든 fixture

성공률 식은 `packages/shared/src/oracle/fixtures/up_dmg_chance.json`으로 고정한다. 생성기는 `packages/shared/src/oracle/generators/upDmgChanceFixture.ts`이고, 입력 `{ level, dexBonus, n }`에 기대 불리언을 담는다. server 구현을 import하지 않는 독립 옮겨 적기이며, `combat/upDmg.ts`의 approve 테스트가 소비한다.

## 동작

### 명령 처리 순서

`ws/handlers/upDmg.ts`가 명령당 `now`를 1회 읽고 다음 순서로 처리한다. 오라클 근거는 `command9.c:196-254`다.

1. **라이브·방 해석**: 라이브 캐릭터 또는 현재 방이 없으면 `error{internal}`.
2. **만료 우선**: 판정 전에 공유 만료 정리 루틴을 같은 `now`로 이 캐릭터에 실행한다. 정리 전 만료값이 없으면 루틴은 `'none'`으로 끝난다. 루틴이 확정 전에 실패하면(`'failed'`) 판정 없이 `error{internal}`을 반환하고 문서·대기는 바뀌지 않으며 다음 슬롯이 재시도한다. 정리가 확정됐으면 그 정리와 통지 시도는 이후 판정 결과와 무관하게 남고, 판정은 루틴이 등록한 문서를 다시 읽어 한다.
3. **클래스**(`command9.c:211-214`): `class < INVINCIBLE`이면 `error{rule_rejected, "무적만 사용할 수 있는 기술입니다."}`.
4. **사용 중**(`:216-219`): `isUpDmgActive`이면 `"당신은 지금 잠력격발을 사용중입니다."`.
5. **대기**(검사 `:224`, 문구 `:225-226`): `upDmg != null && now < readyAt`이면 남은 초 `r = readyAt - now`로 `"${trunc(r/60)}분 ${pad2(r%60)}초 기다리세요."`. 공용 대기 문구 헬퍼와 초 형식이 달라 쓰지 않는다.
6. 3~5단계 거부는 만료 우선 정리 이후의 문서를 바꾸지 않고 굴리지 않으며 대기를 소모하지 않는다. 응답은 `error` 1개다. 마나 소모, 실명·전투·침묵 검사, 은신 해제는 없다.
7. **굴림**(성공률 `:230`, 굴림 `:232`): `chance = min(85, trunc((level+3)/4)*20 + bonusOf(effectiveStatsAt(character, now)[dexterity]))`, `rng(1,100) <= chance`면 성공. dex는 **유효 민첩**이다 — 원본이 그 시점의 능력치 필드를 읽으므로 활보법 중에는 민첩 +15가 성공률에 들어간다([class-skills](class-skills.md) D7). 실명 상한은 없다.

**성공** (`:233-243`)

- 문서: `upDmg = { until: now+120, readyAt: now+1200 }`, `hpCurrent = resolveEffectiveHpMax(새 문서, now)`, `mpCurrent = resolveEffectiveMpMax(새 문서, now)`.
- 확정 순서: `commitRefreshedCharacter`가 (등록된 전투상태가 있으면) 새 문서로 `refreshCombatState` → 돌려받은 **새** 전투상태의 hp·mp를 문서 값으로 in-place 갱신 → 라이브 `register` → `markCharacterDirty`를 차례로 한다.
- 재조립이 던지면 register·마킹을 하지 않는다. 라이브 문서(`upDmg`·hp·mp)·등록 전투상태·저장 대기열이 바뀌지 않고 대기도 소모되지 않으며 결과·관찰자 이벤트도 나가지 않는다. 라우터가 `error{internal}`로 격리한다. 7단계 굴림의 난수는 이미 소비됐을 수 있고, 2단계 만료 우선 정리는 확정된 채 남는다.
- 반환: `[combat:upDmgResult{true}, character:stats]`.

**실패** (`:244-249`)

- 문서: `upDmg = { until: null, readyAt: now+240 }` → `register` → `markCharacterDirty`. 스탯과 PUPDMG가 바뀌지 않아 재조립하지 않고 기준 문서는 `live.character`다.
- 반환: `[combat:upDmgResult{false}]`. `character:stats`를 붙이지 않는다.

성공·실패 모두 같은 방 다른 플레이어에게 `combat:upDmgObserved`를 보낸다(`isolateCall`로 격리 — 실패해도 본인 응답은 나간다. 이름이 해석되지 않으면 생략). 단 행위자가 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 관찰자에게는 보내지 않는다(#259, 계약은 [protocol-events.md](protocol-events.md)).

은신(PHIDDN)은 풀지 않는다(원본 `up_dmg`에 `F_CLR(PHIDDN)`이 없다). 그래서 숨은 플레이어가 쓰면 은신은 유지되지만 관찰자 이벤트에 이름이 실려 알려진다(원본 `broadcast_rom`과 같다).

### 클라이언트 문구

이름 뒤 조사는 [이름의 받침으로 고른다](transport-shell.md#이름-뒤-조사).

| 이벤트 | 문구 |
|---|---|
| `combat:upDmgResult` 성공 | "당신은 자신의 혈도를 짚으며 몸의 잠력을 격발시킵니다." + "온몸으로 기가 퍼져나가는것을 느낍니다."(원본 두 줄을 한 행으로 잇는다) |
| `combat:upDmgResult` 실패 | "힘을 격발시키는데 실패했습니다." |
| `combat:upDmgObserved` 성공 | "X이/가 자신의 혈도를 짚으며 힘을 끌어들입니다." |
| `combat:upDmgObserved` 실패 | "X이/가 잠력격발을 시도합니다." |
| `combat:upDmgExpired` | "당신의 기가 빠져나갑니다." |

### 만료 루틴

오라클 근거는 `player.c:380-390`(`update_ply`)이다. 만료되면 PUPDMG·pdice·hpmax·mpmax를 되돌리고 hpcur·mpcur는 건드리지 않는다. 포트는 읽을 때 계산하는 방식이라 `until`을 null로 쓰는 것이 곧 해제이고, 그 값이 "처리함" 표시를 겸한다. 루틴은 상태를 갖지 않는다(로그 억제용 연속 실패 수만 예외).

대상은 `upDmg` 또는 `selfBuffs`의 어느 엔트리든 `until != null && now > until`인 라이브 캐릭터다. 이 루틴이 잠력격발과 직업 자기 강화 기술 다섯 개([class-skills](class-skills.md))를 함께 정리한다(원본 `update_ply`가 한 함수에서 차례로 처리하는 것과 같다). 같은 틱에 만료된 효과들은 최종 문서 하나·재조립 1회로 정리한다. 최종 문서 하나를 만들어 모든 단계에 쓴다. 아래 표의 `upDmg`·(e) 만료 이벤트는 만료된 효과마다 적용되며, 활성 엔트리와 이미 꺼진 엔트리는 그대로 둔다.

| 단계 | 내용 |
|---|---|
| (a) 최종 문서 | 기준 문서는 등록된 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`(세션 중 hp·mp의 진실은 전투상태), 없으면 `live.character`. 여기에 `upDmg = { until: null, readyAt: 유지 }`를 반영한다. hp·mp는 기준 문서 값 그대로이고 새 최대치로 클램프하지 않는다. 전투상태 hp가 음수면 문서는 `applyVitals`로 0이 되지만 (b)에서 재조립된 전투상태는 `toCarry`로 원래 음수를 이어받는다 |
| (b) 재조립 | 등록된 전투상태가 있으면 최종 문서를 담은 라이브 값으로 `refreshCombatState`를 불러 PUPDMG가 꺼진 flags로 다시 조립·등록한다 |
| (c) register | 최종 문서로 라이브 `register`. **만료 확정** 시점이며, 이후 라이브 `until`이 null이라 다음 호출은 이 캐릭터를 처리하지 않는다 |
| (d) 마킹 | 같은 최종 문서로 `markCharacterDirty` |
| (e) 만료 이벤트 | 본인에게 만료된 효과마다 원본 순서(활보법 → 기공집결 → 잠력격발 → 살기충전 → 참선 → 신원법)로 `combat:upDmgExpired` 또는 `skill:selfBuffExpired{skill}`. 효과별로 `isolateCall`로 격리해 한 효과의 송신 실패가 다른 효과의 통지를 막지 않는다 |
| (f) 스탯 | 본인에게 `characterStatsEvent(최종 문서, now)`(줄어든 최대치·유효 능력치) 1개 |

실패 경계는 다음과 같다.

- **(b)가 던지면** (c) 이후를 하지 않고 `'failed'`를 반환한다. 전투상태 등록은 조립이 끝난 뒤에만 일어나므로 전투상태도 라이브 문서도 바뀌지 않고, 라이브 `until`이 정리 전 값으로 남아 다음 틱이 같은 캐릭터를 처음부터 다시 처리한다. 그 틱의 자동 반격은 낡은 PUPDMG를 읽을 수 있고, 재시도가 성공한 틱부터 PUPDMG 없이 판정된다. 반격에서 비트를 따로 빼는 장치는 없다.
- **오류 로그 억제**: 캐릭터별 연속 실패 수를 세어 첫 실패와 이후 60회마다 1번만 error 로그를 남긴다(`step: 'rebuild'`, `consecutiveFailures`). 재시도는 억제하지 않는다. `'failed'`가 아닌 결과(확정·대상 아님·라이브 미등록)에서 카운트를 지우고, 매 호출 첫머리에 라이브에서 빠진 캐릭터의 카운트를 쓸어 낸다.
- **(c)** 는 Map 교체라 실패를 가정하지 않는다.
- **(d)** 는 던지지 않는다는 기존 계약에 기댄다. 던지면 로그를 남기고 (e)·(f)를 이어 간다(만료는 (c)에서 확정됐으므로 재시도하지 않는다).
- **(e)·(f)** 는 각각 `isolateCall`로 격리해 한쪽이 던져도 다른 쪽 송신이 호출된다. (e)는 효과별로도 격리한다. 재전송하지 않는다.
- 슬롯 처리기가 플레이어 단위로 예외를 다시 격리하고(한 플레이어의 실패가 다른 플레이어 처리를 막지 않음), 슬롯 전체 예외는 `WorldClock.onTick`이 슬롯 단위로 격리한다. 틱 시각 읽기·라이브 순회가 실패하면 그 틱을 건너뛴다.

### 1Hz 슬롯 등록 순서

`registerWorldSlots`가 월드 시계에 **gameTime → upDmgExpiry → runtime 슬롯(creatureTick 포함) → healthPulse → playTime** 순으로 등록한다. `WorldClock`은 등록 순으로 슬롯을 동기 호출하고 한 틱 안의 `now`가 같다.

- 만료 슬롯이 creatureTick 앞이라, `now = until + 1` 틱에 전투상태를 먼저 재조립해야 같은 틱의 몬스터 자동 반격(등록 전투상태를 그대로 읽는다)이 PUPDMG 없이 판정된다. 이 보장은 재조립이 성공한 틱에 한한다.
- 재생·DoT(healthPulse)는 만료 뒤에 돌아 줄어든 유효 최대치로 클램프한다. 만료 통지의 `character:stats`는 pulse 이전 현재치를 싣고, pulse가 현재치를 바꾸면 pulse가 자기 `character:stats`를 따로 보낸다.
- 순서는 `registerWorldSlots.test.ts`가 고정한다. 슬롯은 부팅(`index.ts`)이 지연 바인딩 슬롯으로 만들고, 처리기는 전송 함수가 갖춰진 뒤 `assembleUpDmg`가 `bind`로 꽂는다.

### 명령과 슬롯의 루틴 공유

`assembleUpDmg`가 만료 정리 루틴을 **1회** 만들어 슬롯 처리기(`bindUpDmgExpiry`)와 명령 deps(`upDmgExpiry`)에 같은 참조로 싣는다. 같은 참조여야 같은 만료를 두 경로가 따로 처리하지 않는다. 라이브 `until`이 null로 확정되면 이후 슬롯은 같은 만료를 다시 처리하지 않으므로, 만료 1건당 통지 시도는 만료 이벤트·`character:stats` 각 1회다. 재시전에서는 명령이 판정 전에 먼저 이전 효과를 정리·통지한다. 이 루틴을 부르는 곳은 슬롯과 명령 핸들러(잠력격발·직업 자기 강화 기술)뿐이다. 그래서 잠력격발 명령의 만료 우선 정리도 다섯 기술의 정리 전 만료값을 함께 정리한다. 진입 경로와 세션 종료 경로는 정리하지 않는다.

### 해제: 연마와 downLevel

**연마** (오라클 `command7.c:530-565`) — `packages/server/src/progression/train.ts`와 `ws/handlers/train.ts`.

- 판정 순서는 CARETAKER 거부 → PBLIND 거부(`blind`, "당신은 눈이 멀어 수련할 수 없습니다!") → 잠력격발 해제 → RTRAIN·클래스 비트·exp·gold 게이트다.
- 해제는 활성(`isUpDmgActive`)일 때만 일어난다. `upDmg = { until: null, readyAt: 유지 }`, `hpCurrent`·`mpCurrent`는 기본 최대치로 **대입**한다(클램프 아님). 메시지가 없고 대기는 유지된다. 해제는 뒤 게이트의 성패와 무관하게 남는다.
- 정리 전 만료값이면 해제 분기를 건너뛴다. 뒤 게이트가 거부하면 `upDmg`·hp·mp가 그대로이고 `error` 1개만 나간다. 성공하면 기존 성장 처리를 따른다(`upLevel`의 `resync`가 현재치를 새 기본 최대치로 클램프, 승급은 새 기본 최대치 대입). `upDmg`는 정리 전 값으로 남아 다음 슬롯이 정리·통지한다.
- PBLIND 입력: 핸들러가 명령당 `now`를 1회 읽고 같은 `now`로 입력 문서에서 `composeCharacterFlags`를 합성해 `train(input, room, flags, now)`에 넘긴다. `train()`은 플래그로 PBLIND만 검사한다. 실명이면 활성 잠력격발도 풀지 않고 거부한다.
- `TrainResult` 거부 갈래는 `{ ok: false, reason, released? }`다. 해제가 일어난 거부는 해제 문서를 `released`에 싣고 핸들러가 `[character:stats, error{rule_rejected}]`를 반환한다.
- `train()`은 마킹하지 않고 결과 문서만 돌려준다. 입력은 등록된 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`, 없으면 `live.character`다. 문서가 바뀌는 모든 경우(성공, 활성 해제를 동반한 거부)에 핸들러가 `commitRefreshedCharacter`로 재조립 → 새 전투상태 hp·mp 갱신 → register → 마킹 순서로 확정한다. 재조립이 던지면 라이브 문서·등록 전투상태·저장 대기열이 바뀌지 않고 `error{internal}`이 반환된다.
- 해제 통지 문구는 없다(오라클 그대로).

**downLevel** (오라클 `player.c:826-831`) — `packages/shared/src/progression/levelUp.ts`의 `downLevel(char, now)`가 `releaseUpDmgIfActive`로 활성일 때 `upDmg = { until: null, readyAt: 유지 }`로 만든다. 메시지가 없고 대기는 유지되며, 이어지는 `resync` 클램프가 현재치를 기본 최대치로 맞춘다. 정리 전 만료값이면 해제를 건너뛴다.

**사망**은 해제하지 않는다. 포트는 사망 시 레벨을 유지하므로 잠력격발도 유지되고, 부활 풀회복은 유효 최대치까지다.

### 오프라인 보정과 재시작 복원

원본 로그인 루프는 LT_UPDMG까지 민다(`player.c:121-126`). 포트는 `shiftCharacterTimers`가 `delta = now - lastSeenTick > 0`일 때 `upDmg.until`(null 아님)과 `readyAt`을 함께 `delta`만큼 민다. 원본의 `MIN(t, ltime)` 상한 클램프(미래 시각을 `t` 이하로 제한)는 옮기지 않았다.

보정은 저장 시점의 잔여 시간 `until - lastSeenTick`을 보존할 뿐 활성 여부를 정하지 않는다. 틱 단조 증가(`now >= lastSeenTick`, 부팅 틱을 epoch 초에서 복원)를 전제로 다음 경우로 나뉜다.

| 저장본 | 진입 뒤 |
|---|---|
| `until >= lastSeenTick`(활성 상태로 저장) | 잔여 시간이 복원되어 소비 시점에 잔여가 남은 동안 효과가 다시 활성이다. 예: `lastSeenTick=1000, until=1120, readyAt=2200`, 틱 2000 진입 → `until=2120, readyAt=3200`, 진입 스탯 최대치 +100·PUPDMG |
| `until < lastSeenTick`(정리 전 만료값으로 저장 — 퇴장, 진입 도중 만료 뒤 마킹 등) | 보정 뒤에도 비활성이다. 예: `lastSeenTick=1121, until=1120, readyAt=2200`, 틱 2000 진입 → `until=1999, readyAt=3079`. 접속 뒤 첫 만료 슬롯이 정리하고 통지 |
| `until: null`(정리 상태 저장) | 비활성이고 `readyAt`만 밀린다. 만료 통지는 없다 |

- **진입 도중 만료**: hydrate의 오프라인 보정과 라이브 `place` 사이에 인벤토리 조회 await가 있다. 예: 저장 `until=lastSeenTick=1120`, 틱 2000 hydrate → `until=2000`, 틱 2001 배치. 배치 시점 `now=2001 > until`이므로 place가 배치 시점 `now`로 합성한 진입 스탯과 전투 플래그가 이미 비활성이고, 다음 만료 슬롯이 정리·통지한다. 진입 경로는 따로 정리하지 않는다. 그 사이 연마는 해제를 건너뛰고, 잠력격발 명령은 먼저 정리한다.
- **퇴장**: 세션 종료(`ws/liveSessionLifecycleAdapter.ts`)는 전투상태 hp·mp를 되쓴 문서를 `markCharacterDirty`한 뒤 라이브 엔트리를 제거한다. 만료 루틴을 부르지 않고 통지도 하지 않아 정리 전 만료값이 그대로 저장되고, 다음 접속 뒤 첫 만료 슬롯이 통지한다.
- **정리 저장 전 종료**: 저장은 write-behind라 정리가 저장되기 전에 프로세스가 끝나면 (i) 활성 저장본은 재접속 때 효과가 다시 활성화되고 재만료 때 통지가 늦게 한 번 더 나오며, (ii) 만료 저장본은 이미 라이브에서 통지됐더라도 접속 뒤 첫 슬롯이 같은 통지를 다시 시도한다. 즉시 영속하는 장치는 없다.
- 재접속하면 진입 경로가 현재 상태로 `character:stats`를 보내므로 최대치는 통지 누락과 무관하게 맞춰진다.

### 원본과 다른 점

- 만료 해상도: 원본 `update_ply`는 20초 주기라 효과가 120~140초(`update.c:49·102`) 유지된다. 직업 자기 강화 기술 다섯 개도 같은 루틴이라 같은 차이가 있다([class-skills](class-skills.md)). 포트는 1Hz로 돌고 `now <= until`을 읽을 때 계산하는 방식이라 정확히 121초째에 꺼진다.
- 만료 통지는 퇴장 경로가 아니라 접속 뒤 첫 슬롯이 보낸다(원본 `uninit_ply`는 `update_ply`를 불러 `player.c:325` 퇴장 직전에 처리한다).
- 원본은 만료(`player.c:380-390`)를 재생(`:603`) 앞에서 처리하고, 포트도 만료 → 몬스터 라운드 → 재생·DoT 순이다. 원본의 몬스터 라운드와 `update_ply`의 상대 순서는 맞추지 않는다.
- 사망 시 원본 `down_level`은 PUPDMG를 풀지만 포트는 레벨을 유지하므로 풀지 않는다.
- 원본 `up_level`(`player.c:770-778`)의 pdice 덮어쓰기 버그는 읽을 때 계산하는 방식이라 재현되지 않는다.
- 관찰자 문구 조사는 이름의 받침으로 고르고, 색상(원본 만료 문구는 ANSI 녹색)은 클라이언트 표시 규칙에 맡긴다.
- `downLevel`은 해제 뒤 `hpcur = hpmax` 대입이 아니라 기존 `resync` 클램프를 유지한다.

## 제약사항

- **비목표**
  - DM 상태 표시 `"Up-dmg, "`(`dm2.c:366`)와 상태창·스탯 패널의 잠력격발 표시. `character:stats`의 hpMax·mpMax 증가만 범위 안이다.
  - backstab·bash·kick(`command7.c:484`, `command8.c:639·1286`)의 자기 주사위 소비: 뒤에 이식됐고 [`class-skills.md`](class-skills.md)가 기준이다.
  - 초인 주사위 값 차이(원본 pdice 4, 포트 `class_stats` 5).
  - `compute_ac` 호출(효과 없음).
  - 만료 감지 주기를 원본 20초에 맞추는 일.
  - 다른 버프의 만료 통지 일반화: 잠력격발 만료만 통지한다.
  - `decideFlee`(`combat/flee.ts`) 연결과 그 hpMax 출처.
- **전달 보장 없음**: 보장은 "만료 1건당 서버 통지 시도 1회"까지이고 라이브 정리 상태(`until=null`)가 유지되는 동안에 한한다. 소켓이 없거나 닫혔거나 송신이 실패하면 통지가 누락될 수 있고, 영속 이벤트 식별자·재전송·수신 확인·클라이언트 중복 제거는 없다. 누락된 만료 문구를 재접속 때 다시 보내지 않는다.
- **세션 인계·진입 경합**: 같은 캐릭터의 중첩 진입이나 세션 교체 경합에서 지연된 두 번째 hydrate가 첫 세션의 변경을 덮는 문제는 `upDmg`만이 아니라 모든 캐릭터 필드에 이미 있는 라이브 진입 인프라의 기존 경합이다. 통지 시도 1회 보장은 이 경합이 개입하지 않는 정상 라이브 생명주기를 전제로 한다.
- **시계 역행**: 진입 틱이 저장 `lastSeenTick`보다 작으면 기존 hydrate가 보정 없이 원래 `until`로 판정하므로 이미 만료된 효과가 다시 활성화될 수 있다. 기존 동작을 그대로 두고 검증하지 않는다.
- **정리 저장 전 종료의 재통지**: 같은 만료의 재통지를 막는 장치가 없고, 정리 상태를 즉시 영속하는 장치(즉시 flush 등)도 없다.
- **정리 전 만료값 지연**: 진입 경로와 세션 종료 경로에서 정리 전 만료값을 미리 정리하지 않는다. 다음 만료 슬롯이 정리하고, 그 사이 명령은 비활성으로 읽는다(잠력격발 명령만 판정 전에 먼저 정리한다).
- **재조립 실패 틱의 반격**: 만료 재조립이 실패한 틱의 자동 반격은 낡은 PUPDMG로 판정될 수 있다. 비트를 빼는 장치 없이 다음 틱 재시도에 맡긴다.
- **현재치 > 최대치 구간**: 시간이 지나 만료되면 hpCurrent·mpCurrent가 줄어든 최대치를 넘은 채 남는다(해제 경로는 기본 최대치로 맞춘다). `character:stats`는 교차 필드 불변식이 없어 그대로 보내고, 다음 재생·DoT 틱의 클램프가 깎는다.
- **`downLevel`의 프로덕션 호출처는 직업전환뿐이다**: 사망은 레벨을 유지하고, 직업전환(`applyClassChange`, `command7.c:1165-1167`)이 직업을 바꾼 뒤 강등 루프에서 `downLevel`을 부르며 이때 잠력격발 해제가 일어난다. 강등이 없는 전환은 잠력격발을 해제하지 않는다.
- **용어**: 명령 이름은 `잠력격발`이다. 클래스 이름인 "초인"으로 부르지 않는다.
