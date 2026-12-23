# 직업 기술 (자기 강화 기술 다섯 개 · 전투 기술 네 개 · 대기 공유 기술 네 개)

> 클래스별로 쓰는 시간제 자기 강화 기술 다섯 개(활보법·신원법·기공집결·살기충전·참선, 오라클 `command9.c` `haste`·`pray`·`power`·`accurate`·`meditate`)의 판정·효과·유효 능력치 투영·만료·와이어를 한곳에서 안내하는 진입점. 대상을 지목하는 전투 기술 네 개(기습·교란·맹공·차기)는 아래 "직업 전투 기술" 절이 받는다. 몬스터 한 마리를 지목하고 대기 슬롯 LT_TURNS를 공유하는 대기 공유 기술 네 개(혈도봉쇄·독살포·방혼술·흡성대법)는 "직업 대기 공유 기술" 절이 받는다. 세 토픽 모두 같은 `skill:` 네임스페이스를 쓴다.

## 개요

에픽 #206 "명령 어휘 이식"의 직업 스킬 줄 15개 동사 중 `숨어`([movement-rooms](movement-rooms.md))와 `잠력격발`([up-damage](up-damage.md))은 먼저 이식됐다. 남은 13개는 설계 면이 달라 세 토픽으로 나눴고, 세 토픽 모두 이 문서가 받는다.

| 순서 | 토픽 | 동사 | 상태 |
|---|---|---|---|
| 1 | `class-self-buff-skills` | 활보법·신원법·기공집결·살기충전·참선 | 이식됨(이 문서) |
| 2 | `melee-attack-skills` | 기습·교란·맹공·차기 | 이식됨(아래 "직업 전투 기술" 절). 대상 지목·PvP 게이트·대기 슬롯(LT_ATTCK/LT_KICK) |
| 3 | `turn-cooldown-skills` | 혈도봉쇄·독살포·방혼술·흡성대법 | 이식됨(아래 "직업 대기 공유 기술" 절). 네 기술이 LT_TURNS 한 슬롯을 공유, 몬스터만 대상 |

다섯 기술은 잠력격발([up-damage](up-damage.md))과 같은 뼈대(클래스 → 사용 중 → 대기 → 굴림 → 시간제 효과 → 만료 통지)를 쓴다. 대상이 없고 전투와 무관하며(전투 중에도 쓴다) 마나·실명·침묵 검사와 은신 해제가 없다. 효과는 능력치(민첩·신앙심·힘·지식)와 THAC0를 바꾼다. 포트에는 능력치 수정 항이 없었으므로 이 토픽이 **유효 능력치 투영**(영속 base + 활성 기술의 가산)을 처음 들였고, 뒤 토픽이 그대로 읽는다.

| 주제 | 문서 |
|---|---|
| 비트 소유권 파티션(`projectBuffFlags`의 PHASTE·PPRAYD·PPOWER·PSLAYE·PMEDIT)·소비 지점 | [character-flags](character-flags.md) |
| `effectiveStat` 합성·유효 능력치 절 | [stats-core](stats-core.md) |
| 전투 조립(`buildStatContext`·`toPlayerCombatState`)의 수정 항·THAC0 −3 | [combat](combat.md) |
| 특수 물약(약병)·소지 한도의 유효 힘 | [items-equipment](items-equipment.md) |
| 잠력격발 뼈대(영속 엔트리·만료 루틴·슬롯 순서·오프라인 보정) | [up-damage](up-damage.md) |
| 탐색 기술 검색·찾아·추적(포졸 전용 추적, LT_SERCH·LT_TRACK) | [thief-search-skills](thief-search-skills.md) |
| `selfBuffs` 영속·스냅샷 복사·오프라인 보정 | [persistence](persistence.md), [save-policy](save-policy.md) |
| 프로토콜 버전·이력(`skill:` 요약) | [transport-protocol](transport-protocol.md) · [protocol-history](protocol-history.md)(요약은 [protocol-commands](protocol-commands.md)·[protocol-events](protocol-events.md)) |
| 용어(활보법·신원법·기공집결·살기충전·참선·유효 능력치) | [glossary](../glossary.md) |

## 구조 / 스키마

### 기술 표

`packages/shared/src/progression/selfBuffs.ts`의 `SELF_BUFF_RULES`(`Record<SelfBuffSkill, SelfBuffRule>`)가 다섯 기술의 차이를 한 표로 가진다. 키는 원본 함수 이름이고 클라이언트 동사 표의 handler 값과 같다. `circle = trunc((level+3)/4)`(C 정수 나눗셈)다.

| 기술 | 키 | 허용 클래스 | 비트 | 성공률 능력치 | 효과 | 지속(초) | 성공 대기 | 실패 대기 | 오라클 함수 |
|---|---|---|---|---|---|---|---|---|---|
| 활보법 | `haste` | 포졸(7) | PHASTE(19) | 민첩 | 민첩 +15 | `120 + 60*trunc(circle/5)` | 600 | 10 | `haste` command9.c:89-138 |
| 신원법 | `pray` | 불제자(3)·무사(6) | PPRAYD(22) | 신앙심 | 신앙심 +5 | 300 고정 | 600 | 10 | `pray` :147-195 |
| 기공집결 | `power` | 검사(4) | PPOWER(52) | 민첩 | 힘 +3 | `120 + 60*trunc(circle/5)` | 600 | 10 | `power` :261-310 |
| 살기충전 | `accurate` | 자객(1)·도둑(8) | PSLAYE(53) | 민첩 | THAC0 −3 | `150 + 60*trunc(circle/5)` | 700 | 110 | `accurate` :319-372 |
| 참선 | `meditate` | 무사(6)·불제자(3) | PMEDIT(54) | 신앙심 | 지식 +3 | `150 + 60*trunc(circle/5)` | 700 | 110 | `meditate` :380-429 |

- 무적(9) 이상(무적·초인·운영자·관리자)은 클래스와 무관하게 쓸 수 있다(`class >= INVINCIBLE`).
- 실패 대기 = 쿨다운 − 590초다(원본 실패 `ltime = t - 590`). 살기충전·참선은 쿨다운이 700이라 실패 대기가 110초다.
- 표시 문구는 이 표에 두지 않는다. 거부 문구는 server `combat/selfBuff.ts`, 결과·관찰·만료 문구는 client `components/describeSkillEvent.ts`의 `Record<SelfBuffSkill, …>`가 가진다(잠력격발 선례, 키가 빠지면 컴파일 오류).
- `SELF_BUFF_EXPIRY_ORDER`는 잠력격발을 뺀 원본 만료 순서(활보법 → 기공집결 → 살기충전 → 참선 → 신원법)다. 잠력격발을 합친 순서는 server `ws/timedSkillExpiry.ts`의 `TIMED_EFFECT_EXPIRY_ORDER`(활보법 → 기공집결 → 잠력격발 → 살기충전 → 참선 → 신원법)가 가진다.

### 영속 엔트리 `selfBuffs`

`packages/shared/src/schema/character.ts`의 `characterSchema`에 선택 필드가 있다(`upDmg` 블록 바로 뒤).

```ts
selfBuffs: z
  .strictObject({
    haste: entry.optional(), pray: entry.optional(), power: entry.optional(),
    accurate: entry.optional(), meditate: entry.optional(),
  })
  .optional()
// entry = z.strictObject({ until: z.int().min(0).nullable(), readyAt: z.int().min(0) })
```

- 엔트리 모양과 규칙은 `upDmg`와 같다. 한 슬롯이 겸하는 두 의미(효과 만료 `ltime + interval`, 재사용 대기 `ltime + 쿨다운`)를 `{ until, readyAt }`에 나눠 담는다. 둘 다 절대 틱이다.
- 키·엔트리 부재 = 사용 이력 없음(꺼짐, 대기 없음). `.default`·backfill·`schemaVersion` bump가 없다.
- 끄기는 키 삭제가 아니라 `until: null` 대입이다(flush가 `$set`만 쓴다). `readyAt`은 정리·만료 뒤에도 남는다.
- `buffs`는 `SPELL_CATALOG` 주문번호만 키로 받으므로 다섯 기술을 담지 않는다. 키 하나로 모은 것은 최상위 필드 다섯보다 스키마·보정·복사 코드가 한 곳에 모이기 때문이다.
- 활성 판정은 `isSelfBuffActive(character, skill, now) = selfBuffs?.[skill]?.until != null && now <= until` 하나다(`isUpDmgActive`와 같다). **정리 전 만료값**(`until != null && until < now`)은 모든 소비처에서 비활성과 같게 읽는다. `activeSelfBuffs(character, now)`는 활성 기술을 `SELF_BUFF_EXPIRY_ORDER` 순서로 돌려준다.

### shared 헬퍼 (`progression/selfBuffs.ts`)

| 이름 | 역할 |
|---|---|
| `SELF_BUFF_SKILLS`·`SelfBuffSkill` | 다섯 키(`haste`·`pray`·`power`·`accurate`·`meditate`) |
| `SELF_BUFF_RULES` | 위 기술 표. 클래스·성공률 능력치·가산(`statDelta`·`thacoDelta`)·쿨다운·실패 대기·지속 식 |
| `SELF_BUFF_EXPIRY_ORDER` | 잠력격발을 뺀 만료 순서 |
| `isSelfBuffActive`·`activeSelfBuffs` | 활성 판정 |
| `selfBuffDuration(skill, level)` | `baseSec + perFiveCirclesSec * trunc(circle/5)` |
| `selfBuffStatModifiers(skills)` | 능력치 가산을 `StatModifier`(`source: 'selfBuff:<skill>'`)로 만든다. 살기충전은 건너뛴다 |
| `effectiveStatsAt(character, now)` | 유효 능력치 5-튜플(아래 "유효 능력치 투영") |
| `selfBuffEffectOff({ readyAt })` | `{ until: null, readyAt }` 값(`TimedSkillOff`, 잠력격발과 함께 쓰는 타입)을 만든다(`upDmgEffectOff`와 같다). 입력은 변이하지 않는다 |

### 서버 모듈 지도

| 파일 | 역할 |
|---|---|
| `packages/server/src/combat/selfBuff.ts` | 순수 판정 `judgeSelfBuff`(거부 문구 또는 성공률), 거부 문구 상수 `SELF_BUFF_CLASS_REJECT`·`SELF_BUFF_IN_USE_REJECT`·`SELF_BUFF_NO_WEAPON_REJECT` |
| `packages/server/src/combat/selfBuffModifiers.ts` | 기술 ↔ 비트 매핑 `SELF_BUFF_FLAG`, flags → 가산(`selfBuffStatModifiersFromFlags`·`effectiveStatFromFlags`·`selfBuffThacoDelta`) |
| `packages/server/src/ws/handlers/selfBuff.ts` | `createSelfBuffHandler` — `skill:selfBuff` 핸들러 |
| `packages/server/src/ws/selfBuffDeps.ts` | `SelfBuffHandlerDeps`, `assembleSelfBuffDeps(upDmgDeps)` — 잠력격발 deps에서 레지스트리·마킹·시계·방·이름·송신·투명 필터·로거·굴림(`upDmgRng` = `mrand(1,100)`)·만료 루틴을 같은 참조로 고른다. `liveWorldWiring.ts`를 고치지 않기 위해서다 |
| `packages/server/src/ws/upDmgExpiry.ts` | 만료 정리 루틴. 잠력격발과 다섯 기술을 함께 정리한다 |
| `packages/server/src/ws/timedSkillExpiry.ts` | 만료의 순수 계산 — `pendingTimedExpiries`(정리 전 만료값 수집)·`clearTimedExpiries`(대상 엔트리만 끈 새 문서)·`timedExpiryEvent`(효과 → 이벤트) |
| `packages/server/src/magic/buffEffects.ts` | `projectBuffFlags`가 활성 기술의 비트를 세운다 |
| `packages/server/src/character/timerShift.ts`·`world/markCharacterDirty.ts` | 오프라인 보정·스냅샷 복사 |

명령 등록 경로는 `ws/commandRegistryDeps.ts`(`selfBuff: assembleSelfBuffDeps(wiring.upDmgDeps)`) → `ws/router.ts`(`GameCommandDeps.selfBuff?`, `skill:selfBuff` 등록)다. `ws/liveWorldWiring.ts`·`ws/fsm/sessionFsm.ts`·`ws/plugin.ts`·`ws/assembleDeathSeams.ts`·부팅 `index.ts`·`world/registerWorldSlots.ts`·`save/*`는 바꾸지 않는다.

## 동작

### 명령 처리 순서

`ws/handlers/selfBuff.ts`가 명령당 `now`를 1회 읽고 다음 순서로 처리한다. 다섯 함수가 같은 틀이다(오라클 `command9.c`).

1. **라이브·방 해석**: 라이브 캐릭터 또는 현재 방이 없으면 `error{internal}`.
2. **만료 우선**: 판정 전에 공유 만료 정리 루틴을 같은 `now`로 부른다. `'failed'`면 판정 없이 `error{internal}`이고 다음 슬롯이 재시도한다. 확정된 정리는 이후 판정과 무관하게 남고, 판정은 루틴이 등록한 문서를 다시 읽어 한다.
3. **클래스**: `rule.classes`에 없고 `class < INVINCIBLE`이면 클래스 거부 문구.
4. **사용 중**: `isSelfBuffActive`이면 사용 중 문구.
5. **무기**(살기충전만): WIELD 슬롯에 착용한 무기가 없으면 "장비하고 있는 무기가 없습니다!". 판정은 전투 조립과 같은 `findWieldedPair(pairObjects(live.inventory))`다. 사용 중 검사 뒤, 대기 검사 앞이다.
6. **대기**: 엔트리가 있고 `now < readyAt`이면 `"${분}분 ${NN}초 기다리세요."`(`upDmgWaitMessage(readyAt - now)` 재사용).
7. 3~6 거부는 문서를 바꾸지 않고 굴리지 않으며 대기를 소모하지 않는다. 응답은 `error{rule_rejected, 원문}` 1개이고 `id`를 `correlationId`로 반향한다.
8. **굴림**: `chance = min(85, circle*20 + bonusOf(effectiveStatsAt(character, now)[chanceStat]))`, `rng() <= chance`면 성공. 성공률 식은 잠력격발 `upDmgChance`를 그대로 쓴다(D7). 능력치는 **그 시점의 유효값**이라 활보법 중에는 기공집결·살기충전·잠력격발의 성공률이 오른다.
9. **성공**: 기준 문서는 등록 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`, 없으면 `live.character`다(연마 선례 — 재조립이 문서 hp·mp를 전투상태에 덮어쓰므로 낡은 문서 값이 들어가지 않게 한다). 여기에 `selfBuffs[skill] = { until: now + selfBuffDuration(skill, level), readyAt: now + cooldownSec }`를 얹어 `commitRefreshedCharacter`(재조립 → 새 전투상태 hp·mp 동기 → register → 마킹)로 확정한다. 재조립이 던지면 register·마킹 없이 전파되어 라우터가 `error{internal}`로 격리한다(라이브 문서·전투상태·저장 대기열 불변, 굴림 난수는 소비됐을 수 있다). 반환 `[skill:selfBuffResult{succeeded:true}, character:stats]`.
10. **실패**: `selfBuffs[skill] = { until: null, readyAt: now + failWaitSec }` → register → 마킹. 효과·비트가 바뀌지 않아 재조립하지 않는다. 기준 문서는 `live.character`이고 `applyVitals`를 적용하지 않는다 — 잠력격발 실패·은신과 같은 의도된 동작이다(등록 전투상태가 세션 중 hp·mp의 진실로 남고, 현재치 되쓰기는 라운드 통지·health-pulse·세션 종료·만료 정리의 몫이다). 반환 `[skill:selfBuffResult{succeeded:false}]`. `character:stats`를 붙이지 않는다.
11. 9·10 모두 같은 방 다른 플레이어에게 `skill:selfBuffObserved`를 보낸다(`isolateCall`로 격리 — 실패해도 본인 응답은 나간다. 이름이 해석되지 않으면 생략).

마나 소모, 실명·전투·침묵 검사, 은신 해제(`F_CLR(PHIDDN)`)는 없다. 숨은 플레이어가 쓰면 은신은 유지되지만 관찰 이벤트에 이름이 실려 알려진다(원본 `broadcast_rom`과 같다).

### 문구

거부 문구는 server `combat/selfBuff.ts`, 나머지는 client `describeSkillEvent.ts`가 가진다. 성공 본인 문구가 두 줄인 것은 원문이 `\n`으로 나뉜 것이고 클라이언트는 공백 하나로 이어 한 행으로 쓴다. 관찰 문구의 `%M이`는 `<이름>이/가`로 쓴다([조사 규칙](transport-shell.md#이름-뒤-조사)).

| 기술 | 클래스 거부 | 사용 중 | 성공 본인 | 성공 관찰 | 실패 본인 | 실패 관찰 | 만료 |
|---|---|---|---|---|---|---|---|
| 활보법 | 포졸만 사용할 수 있는 기술입니다. | 당신은 지금 활보법을 사용중입니다. | 당신의 동작이 좀더 민첩해진것 같습니다. | `<이름>`이/가 활보법을 사용하였습니다. | 활보법이 실패하였습니다. | `<이름>`이/가 활보법을 써봅니다. | 당신의 몸이 느려졌습니다. |
| 신원법 | 불제자와 무사만이 신께 기원할 수 있습니다. | 당신은 이미 신에게 빌었습니다. | 당신은 매우 신앙심이 깊어지는 것을 느낄 수 있습니다. | `<이름>`이/가 신에게 기원합니다. | 당신의 기원에 대한 신의 응답이 없습니다. | `<이름>`이/가 신에게 기원합니다. | 당신의 믿음이 약해졌습니다. |
| 기공집결 | 검사만 사용할 수 있는 기술입니다. | 당신은 지금 기공집결을 사용중입니다. | 당신은 가부좌를 틀고 기를 모으기 시작합니다. 온몸으로 기가 퍼져나가는것을 느낍니다. | `<이름>`이/가 가부좌를 틀고 앉아 기를 모읍니다. | 기공집결이 실패하였습니다. | `<이름>`이/가 기공집결을 시도합니다. | 당신의 힘이 약해졌습니다. |
| 살기충전 | 자객 도둑만 사용할 수 있는 기술입니다. | 당신은 지금 살기충전을 사용중입니다. | 당신은 당신의 무기에 피를 먹입니다. 무기에 살기가 감도는 것을 느낍니다. | `<이름>`이/가 그의 무기에 피를 먹입니다. | 살기충전이 실패하였습니다. | `<이름>`이/가 그의 무기에 살기충전을 시도합니다. | 당신의 무기가 살기를 잃었습니다. |
| 참선 | 무사 불제자만 사용할 수 있는 기술입니다. | 당신은 벌써 참선을 했습니다. | 당신은 자리에 앉아 참선에 들어갑니다. 새롭게 사물을 바라보는 눈이 뜨였습니다. | `<이름>`이/가 자리에 앉아 참선을 행합니다. | 참선도중 주화입마에 빠졌습니다. | `<이름>`이/가 참선을 하다가 주화입마에 빠졌습니다. | 참선의 영향력이 떨어졌습니다. |

살기충전의 무기 없음 거부는 "장비하고 있는 무기가 없습니다!"다. 신원법은 성공·실패 관찰 문구가 같다(`command9.c:180·188`).

### 유효 능력치 투영

원본은 능력치 필드에 직접 `+=`하고 만료 때 `-=`한다. 포트는 잠력격발처럼 저장하지 않고 읽을 때 파생한다: `effective = base + Σ(활성 기술의 가산)`. 영속 `stats`는 base만 담고(D3), 능력치 성장(레벨업·승급·약병 +1)도 base에 쓴다. 가산 표는 `SELF_BUFF_RULES` 하나이고 진입점은 둘이다.

- **시각 없는 조립 경로** — `buildStatContext(live, flags)`·`toPlayerCombatState(..., flags)`는 시각을 읽지 않는 규약이라 flags 비트에서 가산을 고른다(`effectiveStatFromFlags(base, stat, flags)`). 비트는 `projectBuffFlags(character, now)`가 `isSelfBuffActive`로 세우므로 두 경로의 활성 판정은 같은 함수다.
- **그 밖의 지점** — `effectiveStatsAt(character, now)`가 `isSelfBuffActive`로 직접 계산한다. 활성 기술이 없어도 base와 같은 값의 **새** 튜플을 돌려주고 입력은 변이하지 않는다.

두 진입점이 같은 값을 내는 것은 `combat/selfBuffProjection.property.test.ts`가 임의 능력치·엔트리·시각으로 견준다. 두 경로가 함께 틀리는 경우는 이 테스트가 잡지 못하므로, 가산 값과 기술별 비트는 `combat/selfBuffProjection.test.ts`가, 비트 번호는 `magic/buffEffects.selfBuff.test.ts`가 고정한다.

| 지점 | 읽는 능력치 | 바뀌는 것 | 경로 |
|---|---|---|---|
| `combat/buildStatContext.ts` → `computeAc`·`computeThaco`·`maxWeight`(`items/carryState`) | 민첩·힘 | AC(활보법), THAC0·소지 한도(기공집결) | flags |
| `combat/playerState.ts` `effectiveStrength` → `attackStats.ts` 피해 `bonus[str]` | 힘 | 근접 피해(기공집결) | flags |
| `combat/playerState.ts` `effectiveIntelligence` → `magic/caster.ts` `intBonus` | 지식 | 주문 실패·버프 지속·디버프(참선) | flags |
| `combat/playerState.ts` `piety` → 선공 가중치(`aggro.ts`)·지원 주문(`executeSupportSpell.ts`)·PRMAGI 저항(`offensiveSpell.ts`) | 신앙심 | 신원법 | flags |
| `combat/playerState.ts` `dexterity` → 선공 회피(`aggro.ts`) | 민첩 | 활보법 | flags |
| `combat/playerState.ts` `thaco` | — | 살기충전 −3. `computeThaco`의 클램프 **뒤에** 더한다(원본 c9:357이 이미 클램프된 필드에서 뺀다) — 하한에 걸린 THAC0도 3 더 낮아진다 | flags |
| `ws/handlers/hide.ts`·`doorPick.ts`·`flee.ts`·`move.ts`·`upDmg.ts` | 민첩 | 은신·자물쇠·도망·이동(등반 낙상)·잠력격발 성공률 | `effectiveStatsAt` |
| `progression/regen.ts`·`combat/dot.ts` | 지식 | 도력 재생·해로운 방 도력 회복(참선) | `effectiveStatsAt` |
| `combat/healthPulse.ts` | 신앙심 | 해로운 방 재생 주기(신원법) | `effectiveStatsAt` |
| `ws/handlers/shopCommand.ts` | 신앙심 | 상점 계산(신원법) | `effectiveStatsAt` |
| `ws/handlers/itemUseSpecialPotion.ts` | 합계 | 약병 판정(아래 "특수 물약") | `effectiveStatsAt` |
| `ws/characterStatsEvent.ts`·`ws/handlers/train.ts` | 다섯 | 와이어 `stats`(D4) | `effectiveStatsAt` |

- 맷집만 읽는 지점(`dot.ts`·`regen.ts`·`healthPulse.ts`·`autoFleeWiring.ts`)은 다섯 기술이 맷집을 바꾸지 않으므로 base 그대로다.
- `move.ts`의 `buildMoveActor`와 `itemUseSpecialPotion.ts`의 `raisedStats`는 `now` 인자를 받는다(내부 함수라 시그니처 변경이 파일 밖에 퍼지지 않는다).
- **신원법 활성 시 해로운 방 재생 주기**: 유효 신앙심으로 `5 − 3*bonus[piety]`를 계산하므로 값이 음수(예: −1)가 될 수 있다. 원본 `player.c:736`이 클램프 없이 대입하는 것과 같아 클램프하지 않는다.
- **전투상태는 조립 시점 스냅샷**이다. 다섯 기술 모두 AC·THAC0·힘·지식·신앙심·민첩·flags를 바꾸므로 성공과 만료에서 `refreshCombatState`로 다시 조립한다. 만료 시각과 다음 슬롯 사이(1초 미만)에는 `effectiveStatsAt`이 이미 비활성으로 읽고 전투상태는 아직 활성 스냅샷일 수 있다. 잠력격발과 같은 정리 전 만료값 구간이고, 만료 슬롯이 creatureTick 앞이라 몬스터 자동 반격은 재조립된 상태로 판정된다.
- **살기충전 원본 THAC0 버그**: 원본은 무기를 바꾸면 `compute_thaco`가 −3을 덮고 만료 때 +3을 더해 THAC0가 3 나빠진다. 재현하지 않고 활성 동안 −3, 만료 뒤 0이다(필드 직접 변형 모델의 부작용이라 구현 방식으로 분류).
- **기공집결 힘 가산의 THAC0 반영 시점**: 원본 `power()`(`command9.c:295`)는 `strength += 3` 뒤에 `compute_ac`만 불러 힘 가산이 다음 `compute_thaco`(착용 등) 때에야 THAC0에 들어가고, 만료(`player.c:376`)도 `strength -= 3`만 해 THAC0가 낡은 값으로 남는다. 포트는 성공·만료마다 전투상태를 다시 조립하므로 즉시 반영하고 즉시 되돌린다(필드 직접 변형 모델의 부작용이라 구현 방식으로 분류).

### 비트

PHASTE(19)·PPRAYD(22)·PPOWER(52)·PSLAYE(53)·PMEDIT(54)(`mtype.h:364·367·397-399`)를 `projectBuffFlags`가 활성 기술마다 세운다. 다른 writer가 없어 소유권이 서로소다([character-flags](character-flags.md)). 비트 번호는 server `world/hexFlags.ts`가 소유하고 기술 ↔ 비트 매핑 `SELF_BUFF_FLAG`는 `combat/selfBuffModifiers.ts`에 있다(`buffEffects.ts`가 이를 import하므로 반대 방향이 생기면 순환). 원본 소비처 중 공격 대기의 PHASTE 분기(`command5.c:139-142`)는 두 갈래가 같아 효과가 없으므로 옮기지 않았다.

### 만료

만료 정리 루틴 하나(`ws/upDmgExpiry.ts`)가 잠력격발과 다섯 기술을 함께 맡는다. 원본 `update_ply`(`player.c:348-422`)도 한 함수에서 차례로 처리한다. 대상·단계·실패 경계의 기본 규칙은 [up-damage](up-damage.md) "만료 루틴"을 그대로 따르고, 차이는 다음과 같다.

| 단계 | 내용 |
|---|---|
| 대상 | `upDmg` 또는 `selfBuffs`의 어느 엔트리든 `until != null && now > until`이면 대상. 아니면 `'none'` |
| (a) 최종 문서 | 기준 문서(`applyVitals(live.character, 등록 상태)` 또는 `live.character`)에 정리 전 만료값인 엔트리만 `{ until: null, readyAt: 유지 }`로 바꾼다. 활성 엔트리와 이미 꺼진 엔트리는 그대로다. hp·mp는 클램프하지 않는다 |
| (b) 재조립 | 등록 전투상태가 있으면 1회 |
| (c) register | 만료 확정 |
| (d) 마킹 | 같은 최종 문서 |
| (e) 만료 이벤트 | 정리한 효과마다 원본 순서(활보법 → 기공집결 → 잠력격발 → 살기충전 → 참선 → 신원법)로 `skill:selfBuffExpired{skill}` 또는 `combat:upDmgExpired`. **효과별로 송신을 격리한다** — 한 효과의 송신 실패가 다른 효과의 통지를 막지 않는다 |
| (f) 스탯 | `characterStatsEvent(최종 문서, now)` 1개 |

- 실패 경계(재조립 실패 시 `'failed'`·연속 실패 60회마다 1번 로그·라이브 미등록 정리·플레이어 단위 격리)와 결과 타입 `'none' | 'expired' | 'failed'`, 함수·슬롯 이름(`upDmgExpiry`)은 잠력격발 때 그대로다. 부팅·`liveWorldWiring.ts`·`registerWorldSlots.ts`를 고치지 않기 위해서다. 로그 문구는 여섯 효과를 함께 가리키도록 `시한 기술 만료`로 시작하고, 효과별 송신 실패는 구조화 필드 `effect`로 구분한다.
- 잠력격발 명령의 만료 우선 정리도 다섯 기술을 함께 정리한다.
- 슬롯은 1Hz이고 활성은 `now <= until`이다.
- 사망·연마·강등은 다섯 기술을 풀지 않는다(원본이 PUPDMG만 푼다, `command7.c:557`·`player.c:826`).

### 오프라인 보정과 재시작 복원

`character/timerShift.ts`의 `shiftCharacterTimers`는 `selfBuffs`의 엔트리마다 `until`(null이 아닐 때)과 `readyAt`을 오프라인 `delta`만큼 민다(원본 `player.c:121-126`). 키가 없으면 만들지 않는다. 원본의 `MIN(t, ltime)` 클램프는 잠력격발처럼 옮기지 않는다. 진입 뒤 활성 판정·정리 전 만료값 처리·퇴장 시 미통지·정리 저장 전 종료의 재통지는 [up-damage](up-damage.md) "오프라인 보정과 재시작 복원"의 표를 그대로 따른다. `world/markCharacterDirty.ts`의 `snapshotCharacter`는 `selfBuffs`를 컨테이너와 엔트리마다 새 객체로 복사한다(`upDmg`의 1단 복사보다 한 단 깊다, [save-policy](save-policy.md)).

### 특수 물약

약병(`pdice` 4, `magic1.c:554-575`)은 원본 `pstat`이 가산이 들어간 필드의 합이라 포트도 유효 능력치 합으로 판정한다(OQ2 닫힘).

- `pstat = effectiveStatsAt(character, now)` 다섯 값의 합.
- `total_st = 54 + trunc(level/4) + (class > 도둑 ? 25 : 0) + 활성 기술의 상한 가산`. 상한 가산은 활보법 15·기공집결 3·참선 3·신원법 3이고 살기충전은 능력치가 아니라 가산이 없다. 효과 가산(신원법 +5)과 값이 달라 약병 전용 표(`SPECIAL_POTION_CAP_BONUS`)로 둔다.
- `pstat > total_st + 3`이면 효과 없음, 아니면 **base** 다섯 능력치 +1이다.
- 활보법 활성이면 `pstat`과 `total_st`가 모두 15 늘어 상쇄되고, 신원법은 +5 대 +3이라 합이 2 차이 난다(원본과 같다).

### 와이어

| 항목 | 내용 |
|---|---|
| 명령 | `skill:selfBuff { skill: 'haste'\|'pray'\|'power'\|'accurate'\|'meditate', id? }` — 인자 없음. `protocol/skillCommands.ts`의 `selfBuffSkillSchema`가 키 목록의 단일 출처이고 shared `SELF_BUFF_SKILLS`와 같은 배열임을 테스트가 고정한다 |
| 이벤트 | `skill:selfBuffResult { skill, succeeded }`(본인) |
| | `skill:selfBuffObserved { skill, actor: { characterId, name }, succeeded }`(같은 방 다른 플레이어) |
| | `skill:selfBuffExpired { skill }`(본인, 만료 1건마다) |
| 거부 | 새 이벤트 없이 `error{rule_rejected, 원문}`. `id`를 반향한다 |
| 버전 | 이 토픽이 올린 번호는 `PROTOCOL_VERSION` 48(현재 값은 [transport-protocol](transport-protocol.md), 이력은 [protocol-history](protocol-history.md)) |

- 세 이벤트는 상태 이벤트라 `correlationId`를 싣는 필드가 없다. 정의는 `protocol/skillEvents.ts`다.
- `skill:` 네임스페이스는 직업 기술용이다. 잠력격발(`combat:upDmg*`)은 옮기지 않는다. 후속 토픽의 명령도 `skillCommands.ts`·`skillEvents.ts`와 클라이언트 `interpretSkillCommand.ts`·`describeSkillEvent.ts`에 얹는다.
- 관찰 이벤트의 `actor.name`은 `occupantRefShape`에 이름 금지 문자(ZWJ 등) 거부 refine(`containsForbiddenNameChars`)을 더한 스키마를 쓴다(`chat:said.speakerName` 선례).
- 응답 순서: 성공 `[skill:selfBuffResult{true}, character:stats]`, 실패 `[skill:selfBuffResult{false}]`, 만료 `skill:selfBuffExpired`(원본 순서로 0~5개, 잠력격발 만료가 함께면 그 순서 자리에 `combat:upDmgExpired`) → `character:stats` 1개.
- 관찰 이벤트는 `actorObservedFor`로 보낸다 — 행위자가 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 관찰자에게는 보내지 않는다(잠력격발 #259 선례).
- `character:stats.stats`와 `progress:trained.stats`는 **유효 능력치**를 싣는다(D4). 와이어 형태는 그대로다. 스탯 패널은 가산된 숫자만 보이고 base와 가산을 나눠 보이지 않는다(원본 점수 화면과 같다). 만료 때 숫자가 줄어드는 순간에는 같은 응답 순서로 `skill:selfBuffExpired`가 먼저 로그에 찍혀 이유가 보인다. 클라이언트는 `progress:trained.stats`를 읽지 않는다(`character:stats` 스냅샷만 읽는다).
- **번호 규칙(D14)**: `PROTOCOL_VERSION`은 브랜치 기준 develop + 1이다. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop + 1로 다시 매긴다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·이 문서). 병행 토픽 chat-channels-and-tell이 먼저 47을 써서 이 토픽이 48이 됐다.

### 클라이언트

| 파일 | 내용 |
|---|---|
| `commandLine/interpretSkillCommand.ts`·`interpretCommandLine.ts` | `haste`·`pray`·`power`·`accurate`·`meditate` 다섯 handler를 `skill:selfBuff{ skill: handler }`로 푼다. 입력된 인자는 버린다(D16 — 원본 함수가 `cmnd`를 읽지 않는다). handler 값이 그대로 와이어 `skill` 값이라 해석이 동사 표 조회 한 번이다 |
| `components/describeSkillEvent.ts`·`describeEvent.ts` | 세 이벤트를 위 문구 표대로 그린다. `describeEvent`는 `describeAccountEvent` 선례대로 위임만 한다. `skill:` 밖의 이벤트는 `undefined` |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | `skill:selfBuffResult`는 transient 오류를 해제하고, 관찰·만료 이벤트는 해제하지 않는다. 세 이벤트 모두 전투 탭 대상이다 |
| `commandLine/oracleVerbTable.ts`·`transport/wsClient.ts`·`components/SuggestionBar.tsx` | 변경 없음. 버튼 줄의 버튼은 더하지 않는다(D16 — 클래스별 기술이라 모든 사용자에게 버튼 다섯 개를 보이는 것은 맞지 않다) |

### 골든 fixture

성공률 식은 잠력격발과 같아 기존 `up_dmg_chance.json`이 덮는다(D7). 지속 식은 `packages/shared/src/oracle/fixtures/self_buff_duration.json`으로 고정한다. 생성기는 `oracle/generators/selfBuffDurationFixture.ts`이고 server 구현을 import하지 않는 독립 옮겨 적기다.

## 결정

| 항목 | 결정 | 근거 |
|---|---|---|
| D1 분할 | 남은 13개를 세 토픽으로 나누고 이 문서는 첫 토픽 | 설계 면이 다르다(대상 없음 / 대상 지목+PvP / LT_TURNS 공유). 첫 토픽이 유효 능력치 투영을 만들어 뒤 토픽이 쓴다 |
| D2 영속 형태 | `selfBuffs` 한 필드, 엔트리 `{ until, readyAt }` | 잠력격발 `upDmg` 엔트리와 같은 모양이라 만료·보정·스냅샷 규칙을 그대로 쓴다 |
| D3 투영 | 능력치·THAC0를 저장하지 않고 읽을 때 파생. 영속 `stats`는 base만 | 원본의 필드 직접 변형은 구현 방식이다. 만료·해제가 값 되돌리기 없이 `until = null` 하나로 끝난다 |
| D4 와이어 `stats` | `character:stats.stats`·`progress:trained.stats`에 유효 능력치 | 원본은 능력치 필드 자체가 바뀌어 모든 표시가 가산된 값을 보인다. 한 응답 안의 두 `stats`가 서로 다르지 않게 한다 |
| D5 원본 THAC0 버그 | 재현하지 않는다. 활성 동안 −3, 만료 뒤 0 | 필드 직접 변형 모델의 부작용이다 |
| D6 규칙 표 | 다섯 기술의 차이를 `SELF_BUFF_RULES` 한 표에 두고 핸들러 하나가 쓴다 | 다섯 함수가 같은 틀이다. 기술별 핸들러는 같은 코드의 다섯 사본이 된다 |
| D7 성공률 | `min(85, circle*20 + bonus[유효 능력치])`. 잠력격발도 민첩을 유효값으로 읽는다 | 원본이 그 시점 필드를 읽는다(as-shipped). 식이 `upDmgChance`와 같아 함수를 공유한다 |
| D8 대기 문구·값 | `upDmgWaitMessage` 재사용. 성공 대기 = 쿨다운, 실패 대기 = 쿨다운 − 590 | 원본 `t - ltime < 쿨다운` 검사와 실패 `ltime = t - 590`의 결과다 |
| D9 만료 | 잠력격발 만료 루틴·슬롯을 넓혀 여섯 효과를 한 최종 문서·재조립 1회로 정리. 이름·결과 타입·슬롯 유지 | 원본 `update_ply` 한 함수와 같다. 별도 슬롯은 부팅·배선을 고쳐야 하고 같은 틱에 재조립이 두 번 일어난다 |
| D10 특수 물약 | `pstat` = 유효 능력치 합, `total_st` += 활성 기술 상한 가산 | 이렇게 해야 원본 판정과 동치다 |
| D11 오프라인 보정 | 엔트리별 `until`·`readyAt`을 `delta`만큼 민다. `MIN(t, ltime)` 미이식 | 잠력격발 선례 |
| D12 deps 조립 | `assembleSelfBuffDeps(wiring.upDmgDeps)`로 참조를 그대로 고른다 | `liveWorldWiring.ts`를 고치지 않는다. 만료 루틴이 같은 참조여야 두 경로가 같은 만료를 따로 처리하지 않는다 |
| D13 비트 투영 | PHASTE·PPRAYD·PPOWER·PSLAYE·PMEDIT를 `projectBuffFlags`가 세운다 | 시각을 읽지 않는 전투 조립 경로가 flags로 가산을 고른다. 다른 writer가 없다 |
| D14 와이어 번호 | 브랜치 기준 develop + 1, 병합 시 다시 매긴다 | 병행 토픽끼리 번호 충돌을 병합 순서로 푼다 |
| D15 문서 | 진입 문서 `class-skills.md`를 두고 `transport-protocol.md`에는 버전·이력·요약·링크만 | `transport-protocol.md`가 이미 크다(잠력격발 `up-damage.md` 선례) |
| D16 입력 | 다섯 동사는 인자를 받지 않고 버린다. 버튼 줄의 버튼 없음 | 원본 함수가 `cmnd`를 읽지 않는다. 클래스별 기술이라 버튼 다섯 개는 맞지 않다 |
| D17 만료 해상도 | 1Hz, `now <= until` 활성 | 잠력격발과 같다. 원본은 20초 주기라 지속이 0~20초 길다 |
| OQ1 스탯 패널 | `character:stats.stats`는 유효값만 싣고 base·가산 분리 표시와 효과 표시는 비목표 | 원본 점수 화면도 가산된 필드를 보인다. 별도 와이어 필드가 없다 |
| OQ4 `now` 인자 | 유효값 전환 11지점 중 `move.ts` `buildMoveActor`와 `itemUseSpecialPotion.ts` `raisedStats`에만 `now` 인자를 더했다 | 나머지는 그 함수가 이미 `now`를 가졌다. 둘 다 export되지 않은 내부 함수다 |
| OQ5 실패 vitals | 전투 중 실패 확정은 `live.character`에 `selfBuffs[skill]`만 얹고 `applyVitals`를 적용하지 않는다 | `upDmg` 선례. 현재치 되쓰기 지점이 갈리지 않게 한다 |
| 투영 캐시 없음 | `effectiveStatsAt`과 `composeCharacterFlags`는 부를 때마다 다시 계산한다 | 느리다는 측정이 없다. 캐시는 만료 경계에서 옛 값을 돌려줄 수 있다 |
| 만료 파일 이름 | `upDmgExpiry*`를 유지하고 로그 문구만 넓힌다 | 부르는 곳이 많다 |

## 원본과의 알려진 차이

- **만료 해상도**: 원본 `update_ply`는 20초 주기(`update.c:49`)라 효과가 지속 + 0~20초 유지된다. 포트는 1Hz와 `now <= until` 투영이라 정확히 `until + 1`초째에 꺼진다. 퇴장 직전 만료 통지(원본 `uninit_ply` → `update_ply`)도 하지 않고 접속 뒤 첫 슬롯이 통지한다.
- **필드 직접 변형 대신 투영**: 원본은 능력치를 직접 바꿔 살기충전 중 무기 교체 THAC0 버그가 있다. 포트는 재현하지 않는다(D5).
- **약병 판정**: 원본과 동치로 만들었다. 활보법은 상쇄, 신원법은 +5 대 +3의 2 차이가 남는다(원본 그대로).
- **관찰 문구**: 조사는 이름의 받침으로 고르고, 색상은 클라이언트 표시 규칙에 맡긴다.
- **공격 대기의 PHASTE 분기**(`command5.c:139-142`): 두 갈래가 같아 효과가 없으므로 옮기지 않는다.
- **로그인 보정 상한**: 원본 `MIN(t, ltime)` 클램프를 옮기지 않는다.
- **DM 상태 표시·설정 목록 효과 줄**(`dm2.c:362-369`·`command5.c:873-877`): 범위 밖이다.

## 제약사항

- **비목표**
  - 토픽 2·3의 동사(기습·교란·맹공·차기·혈도봉쇄·독살포·방혼술·흡성대법)와 숨어의 물건 숨기기.
  - 잠력격발 와이어를 `skill:` 네임스페이스로 옮기는 일, 잠력격발 판정·문구 변경(D7의 민첩 유효값 제외).
  - 활성 기술의 상태 표시(스탯 패널의 효과 표시, base·가산 분리 표시). `character:stats`의 능력치 값 변화만 범위 안이다.
  - 다른 주문·장비의 능력치 수정 항(저주 장비 등). 투영 구조는 그것들을 받을 수 있게 두지만 다섯 기술만 넣었다.
  - 만료 감지 주기를 원본 20초에 맞추는 일, 클래스 이름 표시나 도움말(`help/`) 연결.
- **전달 보장 없음**: 만료 이벤트의 보장은 "만료 1건당 서버 통지 시도 1회"까지이고 소켓 부재·송신 실패로 누락될 수 있다. 재전송·수신 확인은 없다([up-damage](up-damage.md) 제약과 같다).
- **정리 전 만료값 지연**: 진입 경로와 세션 종료 경로에서 미리 정리하지 않는다. 다음 만료 슬롯이 정리하고, 그 사이 명령은 비활성으로 읽는다(`skill:selfBuff`·`combat:upDmg` 명령만 판정 전에 먼저 정리한다).
- **재조립 실패 틱의 반격**: 만료 재조립이 실패한 틱의 자동 반격은 낡은 비트로 판정될 수 있다. 다음 틱 재시도에 맡긴다.
- **현재치 > 최대치 구간**: 잠력격발이 함께 만료되면 hpCurrent·mpCurrent가 줄어든 최대치를 넘은 채 남을 수 있다. 다음 재생·DoT 클램프가 깎는다.
- **용어**: 기술 이름은 활보법·신원법·기공집결·살기충전·참선이다. 주문 효과(`buffs`)와 섞어 부르지 않고, 읽을 때 파생한 값은 "유효 능력치"라 부른다.

## 직업 전투 기술 (기습·교란·맹공·차기)

> 토픽 `melee-attack-skills`(#206 partial). 이 절의 D·OQ 번호는 이 토픽 스펙의 번호이며 위 자기 강화 절의 D·OQ와 별개다.

### 개요

네 기술은 대상을 지목해 몬스터 또는 같은 방 사람에게 쓴다. 명령은 `skill:melee { skill, target, ordinal? }` 하나이고 `skill` 값이 원본 함수 이름이다(D2). 몬스터 대상은 적대 등록·피해 원장·처치 보상을, 사람 대상은 기술용 PvP 규칙표·매혹 거부·PvP 사망을 탄다. 대상 해석·해제·재조립·사망 seam·통지 헬퍼는 근접 공격([combat](combat.md))을 그대로 재사용하고, 기술별 차이(순서·성공률·피해·대기·문구)는 순수 규칙 모듈 두 개에 모았다. 근접 공격의 `rollHit`(1d30·PFEARS·PBLIND 보정)는 쓰지 않는다 — 네 기술은 1d20이고 보정이 없다(D4).

| 기술 | 키 | 허용 클래스(`class >= INVINCIBLE`은 모두) | 슬롯 | 오라클 | 명령 테이블 |
|---|---|---|---|---|---|
| 기습 | `backstab` | 도둑(8)·자객(1) | `nextAttackAt` | `command7.c:342-522` | `global.c:316` |
| 교란 | `circle` | 권법가(2)·검사(4) | `nextAttackAt` | `command8.c:340-477` | `global.c:321` |
| 맹공 | `bash` | 권법가(2)·검사(4) | `nextAttackAt` | `command8.c:487-703` | `global.c:322` |
| 차기 | `kick` | 권법가(2) | `nextKickAt` | `command8.c:1157-1336` | `global.c:387` |

`circle(x) = trunc((x.level + 3)/4)`이고 모든 `/`는 C 정수 나눗셈(`Math.trunc`, 음수 armor에서 floor와 갈린다)이다.

### 사전 단계와 실행 단계 (OQ8)

`ws/handlers/meleeSkill.ts`가 명령당 `now`를 1회 읽고 `composeCharacterFlags`를 1회 합성한 뒤 `MELEE_SKILL_STEPS[skill]` 순서로 **사전 단계**를 돈다. 사전 단계는 읽기만 해서 거부되면 은신·투명·대기·적대·등록 전투상태가 그대로다(`register` 미호출). 모두 통과하면 대상 종류에 따라 **실행 단계**(`meleeSkillCreature.ts`·`meleeSkillPlayer.ts`)로 넘어간다. 사람 대상 PvP 관문·매혹 거부도 사전 단계다(원본 사람 게이트가 해제·`ltime` 앞이다). 인자 없음은 클라이언트가 먼저 거부한다(D12).

| 기술 | 사전 단계 순서 | 비고 |
|---|---|---|
| 기습 | class → blind → weapon → wait → target → fighting → pvp → munkil → charm2 | blind는 실명 거부(인자 없음 문구). weapon은 착용 무기 종류가 SHARP(0)·THRUST(1)가 아니면 거부. charm2는 공격자 매혹 중 ∧ 대상이 공격자 매혹 목록에 있음(몬스터는 이름, 사람은 characterId) |
| 교란 | class → target → pvp → wait | 실명 검사 없음. 대기가 대상·PvP 뒤 |
| 맹공 | blind → class → target → fighting → pvp → wait | |
| 차기 | blind → class → target → pvp → wait | 사람 질의 2바이트 미만 검사 없음(자기만 미해석). "이미 싸우는 중" 검사 없음 |

- **target**: 몬스터를 먼저 해석한다(질의 길이 검사 없음). 없으면 같은 방 사람이며 자기·EUC-KR 2바이트 미만(차기 제외)은 미해석이다. 사람이면 피해자 라이브·등록 전투상태를 읽고 둘 중 하나라도 없으면 `error{internal}`이다.
- **fighting**: 몬스터 `enemies`에 공격자가 있으면 거부(기습·맹공은 개시 전용). 교란·차기는 전투 중에도 쓴다.
- **pvp**: `checkPvpGate(…, SKILL_PVP_RULES[skill])` — RNOKIL "이 방에서는 싸울 수 없습니다.", 선악 레벨 조건 없음, 저레벨 보호 없음, 대기 증분 0, 선함 문구만 기습이 "다른 사람을"이다(D7). 피해자 flags는 문서 기준 `composeCharacterFlags(victim.character, now)`다.
- **매혹**: 기습은 공격자 방향(`charmList.ts` `isPlayerCharmRefused`), 교란·맹공·차기는 **피해자** 방향 `isVictimCharmRefused`(`meleeSkillRules.ts`)다(D8·OQ2). 어느 쪽도 매혹 목록을 지우지 않는다.

**실행 단계 순서** (몬스터 대상. 사람 대상은 앞에 피해자 `refreshCombatState`가 붙고 적대 등록·무적 거부·원장이 없다):

| 기술 | 순서 |
|---|---|
| 기습 | 투명 해제 → 재조립·등록 → `nextAttackAt = now + (민첩 > 18 ? 1 : 2)` → `registerEnemy` → MMGONL/MENONL(클래스 조건 없음) 거부(은신 **유지**) → 은신 스냅샷 → 은신 해제 → 1d20 → 빗맞음이면 `nextAttackAt = now + interval*3` |
| 교란 | 은신 해제 → 투명 해제 → 재조립·등록 → MUNKIL 거부(**대기 미소모**, 해제는 이미 일어남, OQ4) → `registerEnemy` → 1d100 → (성공) 지속 → `nextAttackAt = now + (성공 2 / 실패 3)` |
| 맹공 | 재조립·등록 → `nextAttackAt = now + 1` → 은신·투명 해제 → MUNKIL·MMGONL·MENONL(클래스 조건 없음) 거부(**적대 미등록**) → `registerEnemy` → 1d100 → 1d20 → 혼동 지속 → 피해 |
| 차기 | 재조립·등록 → `nextKickAt = now + 2` → 은신·투명 해제 → MUNKIL·MMGONL·MENONL(`class < CARETAKER`일 때만) 거부 → `registerEnemy` → 1d100 → 1d20 → 피해 → 명중이면 `nextKickAt = now + 3` |

- 실행 단계 거부는 `[...lead, error{rule_rejected}]` 하나다(`lead` = 투명 해제 `world:unveiled`). 관찰자 통지와 `character:stats`는 없다(OQ7). `MELEE_SKILL_STEPS`는 사전 단계 순서만 담고, 실행 순서는 실행 모듈의 기술별 함수 표 `CREATURE_FLOWS`·`PLAYER_FLOWS`가 가진다(D3 적용 범위).
- 투명 해제는 `releaseInvisibility(id, 'skill')`이고 해제 문구가 근접 공격("드러났습니다")과 시제가 달라 `world:unveiled.cause`에 `'skill'`을 더했다(D9). 은신·투명 해제가 엔트리를 바꾸면 flags를 다시 합성하고 이미 등록했으면 다시 조립·등록한다(소모한 대기는 carry로 이어받는다).
- 피해 기술(기습·맹공·차기)은 대상 HP가 이미 1 미만(사망 취소 상태)이면 굴림·피해·원장·사망 없이 빗맞음이다(D10). 교란에는 이 가드가 없다.
- 재조립 carry의 `nextKickAt`은 부재면 키를 만들지 않는다(조건부 spread).

### 성공률·임계·피해·지속

| 기술 | 식 |
|---|---|
| 공통 머리 | `50 + (circle(나) − circle(대상))*10 + (bonus[나 민첩] − bonus[대상 민첩])*2`. 능력치는 유효값(D6) |
| 교란 성공률 | 머리 − (몬스터 대상이 MUNDED(14)면 `5 + circle(대상)*2`) → `min(80, ·)` → 대상 MNOCIR(44) 또는 내가 PBLIND면 `1`. MNOCIR는 사람이어도 같은 비트를 읽는다 |
| 맹공 성공률 | 머리 + `bonus[나 힘]*3` + (권법가 5) → `min(85, ·)`. 실명 상한 20은 앞 단계가 막아 도달하지 않는다 |
| 차기 성공률 | 맹공 식 + (`class > INVINCIBLE` 5) |
| 명중 | `mrand(1,20) >= thaco − trunc(armor/8)`. 기습은 `+2`, **은신이 아니면 21**(불가능, 해제 전 PHIDDN 스냅샷). `thaco`는 등록 전투상태 값이라 살기충전 −3이 들어 있다 |
| 기습 피해 | `mdice(착용 무기)` × (도둑 `trunc(mrand(20,35)/10)` = 2 또는 3, 그 외 5) |
| 맹공 피해 | 무기 있으면 `trunc(mdice(무기)*1.5)`, 맨손이면 `mdice(자기)*3` → 권법가 `1d100 > 50`이면 `trunc(n*1.5)`, 검사 `1d100 > 50`이면 `n*3` → 원장 `m = min(hp, n)` → **검사면 `n = max(trunc(hp/4), n)`**(원장 뒤) |
| 차기 피해 | `mdice(자기)*8`(무기·힘 무관) |
| 공통 | 대상 `class > CARETAKER`면 피해 1(원장 `m`은 상한 전 값). 힘 보너스·숙련·치명타·불발·PALADIN 보정·다중공격 없음(D5) |
| 교란 혼동 지속 | 권법가 `mrand(6,9)`, 그 외 `mrand(6,12)` |
| 맹공 혼동 지속 | `mrand(5,8)`(명중 시) |

"자기 주사위"는 클래스 성장 주사위이고 잠력격발(PUPDMG) 중에는 pdice +5다. `attackStats.ts`의 `playerSelfDice`가 근접 공격 맨손 분기와 한 함수로 쓴다(행위 불변 추출). 굴림 순서(시드 고정 테스트의 기준)는 기습 `1d20 → mdice → (도둑) mrand(20,35)`, 교란 `1d100 → (성공) 지속`, 맹공 `1d100 → 1d20 → mrand(5,8) → mdice → (권법가·검사) 1d100`, 차기 `1d100 → 1d20 → mdice(자기)`다. 성공률·기습 배수·맹공 피해 보정은 골든 fixture(`oracle/fixtures/melee_skill.json`, 생성기 `oracle/generators/meleeSkillFixture.ts`는 server를 import하지 않는 독립 옮겨 적기, 서버 `meleeSkill.fixture.test.ts`가 읽는다)로 고정한다.

### 대기 슬롯

| 원본 | 포트 | writer |
|---|---|---|
| LT_ATTCK | `PlayerCombatState.nextAttackAt`(기존) | 기습(1/2, 빗맞음 ×3)·교란(2/3)·맹공(1). 근접 공격·자동 반격(`combatTick`)과 같은 필드라 기술 뒤 반격 박자와 `끝` 게이트(`world/quitGate.ts`)가 그대로 따라온다 |
| LT_KICK | `PlayerCombatState.nextKickAt?`(신규, 선택, 부재 = 0, D17) | 차기(2, 명중 3)만. 저장하지 않고 `toCarry`로 재조립을, `combatTimerMemory`로 세션 종결을 넘긴다(`nextCastAt`과 같다, #426). 차기는 `nextAttackAt`을 건드리지 않아 일반 공격과 서로 독립이다 |

대기 판정은 사전 단계 `wait`가 `castWaitMessage`(= 원본 `please_wait`, 남은 초 올림)로 한다. 등록 전투상태가 없으면(첫 사용) 대기가 없다.

### 혼동 재사용 (D18)

교란 성공·맹공 명중의 몬스터 대상은 `applyDebuffToCreature(creature, { applied: true, flag: MBEFUD, dur }, now)`로 혼동술과 같은 필드(MBEFUD·`befuddledUntil`)·만료(`world/autonomic.ts`)·몬스터 근접 피해 1/3을 쓴다([magic](magic.md) 혼동 절). 사람 대상에는 효과를 남기지 않는다(원본 LT_BEFUD를 사람에게 읽는 곳이 없다). 원본처럼 지속 굴림은 하고 버려 굴림 순서를 보존한다. 사람 대상 교란도 대기 2/3초는 쓴다(OQ6).

### 와이어

| 항목 | 내용 |
|---|---|
| 명령 | `skill:melee { skill: 'backstab'\|'circle'\|'bash'\|'kick', target: string, ordinal?: int, id? }` — `target`·`ordinal`은 `targetOrdinalPayloadSchema`를 spread. `instanceId` 지목은 두지 않는다(D14). `meleeSkillSchema`가 키 목록의 단일 출처이고 server `MELEE_SKILLS`와 같은 배열임을 `meleeSkill.wire.test.ts`가 고정한다 |
| 본인 | `skill:meleeResult { skill, target, succeeded, damage, died }` |
| 사람 피해자 | `skill:meleeReceived { skill, attacker: { characterId, name } \| null, attackerMale, succeeded, damage, died }` — 피해자에게 투명한 공격자면 `attacker`가 null |
| 관찰자 | `skill:meleeObserved { skill, actor: { characterId, name }, actorMale, target, succeeded, died }` — 피해 수치를 싣지 않는다(원본 방 문구에 수치가 없다) |
| `target` | `{ kind: 'creature', instanceId, name } \| { kind: 'player', characterId, name }` 판별 union |
| 투명 해제 | `world:unveiled.cause`에 `'skill'` |
| 거부 | 새 이벤트 없이 `error{rule_rejected, 원문}`(`id` 반향). 조립 오류는 `error{internal}` |
| 버전 | `PROTOCOL_VERSION` 51(병합 직전 develop 50 + 1, D15). 이력은 [protocol-history](protocol-history.md) |

- `succeeded`는 기습·맹공·차기는 명중(성공률·임계 모두 통과), 교란은 성공률 통과다. `damage`는 정수 ≥ 0이고 실패·교란이면 0이다. `died`는 교란이면 항상 false(스키마 refine). 처치 문구는 별도 이벤트 없이 `died: true`로 표현한다.
- `actor.name`·`attacker.name`은 금지 문자 refine을 거친 스키마를 쓴다(`skill:selfBuffObserved` 선례). 세 이벤트 모두 상태 이벤트라 `correlationId`가 없다. 정의는 `protocol/skillEvents.ts`·`protocol/skillCommands.ts`다.
- `actorMale`·`attackerMale`은 서버가 `character.gender === 1`로 계산하며 기습 빗맞음의 "그가/그녀가"에만 쓴다.
- **수신자별 순서**

  | 수신자 | 몬스터 대상 | 사람 대상 생존 | 사람 대상 사망 |
  |---|---|---|---|
  | 본인 | (`world:unveiled`) → `skill:meleeResult` → `character:stats` → (처치 임무를 받았으면) `quest:*` → (처치면) `world:room` — 핸들러 반환 | (`world:unveiled`) → `skill:meleeResult` → `character:stats` — 반환 | 같은 세 이벤트 → 피해자 퇴장 presence → `world:room` — **전부 push, 반환 없음**(`attackPlayer.ts` D10 선례) |
  | 피해자 | — | `skill:meleeReceived` → `character:stats` | `skill:meleeReceived{died}` → `chat:notice{died}`(RSUVIV 제외) → 부활 알림 → `inventory:snapshot{death}` → `character:stats` |
  | 관찰자 | `skill:meleeObserved` → (처치면) `world:room` | `skill:meleeObserved` | `skill:meleeObserved{died}` → 피해자 퇴장 presence → `world:room` |

- 관찰자 범위·가림은 `broadcastToObservers` 그대로다 — 공격자(사람 대상이면 피해자도)를 뺀 방 점유자, 공격자나 피해자를 보지 못하는(투명·PDINVI 없음) 관찰자는 건너뛴다. 투명은 결과 통지 전에 이미 풀려 실제로는 은신 중이던 공격자의 이름이 해제 뒤에 나간다.
- `character:stats`는 굴림까지 간 모든 결과(교란·빗맞음 포함)에 붙고 실행 단계·사전 단계 거부에는 붙지 않는다(OQ7). 몬스터 처치 경험치는 사망 seam 재조회 문서에서 읽는다(`attack.ts` 선례).
- 사람 사망은 `firePvpDeath(dead, room, now, attackerId)` → `notifyPlayerDeath(…, { killerId: attackerId })`다. `killerId`가 선택 필드라 빠뜨려도 컴파일되므로 통합 테스트가 사망 공지의 처치자 이름을 단언한다(D16). 공격자 쪽 단계 실패와 무관하게 피해자 사망 처리를 항상 실행한다(`attackPlayer.ts` D18).

### 클라이언트

| 파일 | 내용 |
|---|---|
| `commandLine/interpretMeleeSkillCommand.ts`·`interpretCommandLine.ts` | `<대상>[ 서수] 동사`(SOV)를 `skill:melee`로 푼다. 로컬 거부는 인자 없음(기술별 원문)과 와이어 범위 밖 서수("그런 …없습니다")뿐이다. 둘째 이후 인자는 버린다. 버튼 줄의 버튼은 더하지 않는다(D12) |
| `components/describeMeleeSkillEvent.ts`·`describeSkillEvent.ts`·`describeEvent.ts` | 세 이벤트를 `Record<MeleeSkill, …>` 문구 표로 그린다(원문 공백 보존, `%M이`·`%j`는 이름의 받침으로 고른 조사, 사람 대상 기습 선행은 피해자에게 두 줄). `UNVEIL_TEXT`에 `skill` |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | `skill:meleeResult`만 transient 오류를 해제하고 세 이벤트 모두 전투 탭 대상이다 |

### 결정 (이 토픽 스펙의 번호)

| 결정 | 근거 |
|---|---|
| D1 범위: 네 기술을 한 묶음으로, 대상은 몬스터·사람 모두 | 한 뼈대(사전 단계 표·실행 공통 단계)를 공유하고 와이어 기술 키 enum이 하나다 |
| D2·D3 명령·단계 표: 명령 하나(`skill:melee`)에 네 기술. 사전 단계 순서는 `MELEE_SKILL_STEPS` 데이터, 실행 순서는 기술별 함수 표 | 단계 집합은 같고 순서만 달라 순서 차이가 거부 문구·대기 소모·은신 해제를 바꾼다. 실행 단계는 데이터 의존(은신 스냅샷·재등록)이 있어 함수 표가 읽기 쉽다 |
| D4·D5·D6 명중·피해·능력치: 명중 1d20(기습 +2)·PFEARS·PBLIND 보정 없음, 기술 피해에 힘·숙련·치명타 없음, 성공률·기습 대기 능력치는 유효값 | 원본 네 함수의 식 그대로다. 자기 주사위는 `playerSelfDice`로 근접 공격과 한 함수를 쓴다 |
| D7·D8 PvP·매혹: `SKILL_PVP_RULES` 규칙표(`pvp.ts` 무변경), 매혹 조건은 원본 그대로(기습은 공격자, 나머지는 피해자 방향) | `checkPvpGate`의 규칙표 seam을 그대로 쓴다. 매혹 방향은 도달 가능한 원본 조건이라 콘텐츠로 옮긴다(OQ2) |
| D9 투명 해제 문구: `world:unveiled.cause skill` | 기술 문구가 근접 공격과 시제가 달라 원인별 문구를 클라이언트가 고른다 |
| D10 사망 취소 상태 대상: 피해 기술(기습·맹공·차기)은 대상 HP < 1이면 굴림 없이 빗맞음(교란은 가드 없음) | 사망 seam 재실행·음수 원장을 막는 `resolveAttack` 진입 가드와 같은 이유다 |
| D12·D14 입력·지목: 입력란 `<대상>[ 서수] <동사>`(SOV), 인자 없음·서수 범위 밖은 클라이언트가 원문으로 거부, 이름 지목만(`instanceId` 없음) | 버튼 줄의 버튼이 없어 id 지목 송신자가 없다. 자기 강화 입력 선례와 같다 |
| D13 deps: `meleeSkill: wiring.attackDeps` — `liveWorldWiring.ts`·`plugin.ts`·`assembleDeathSeams.ts`·`sessionFsm.ts` 무변경 | 필요한 레지스트리·리졸버·사망 seam·원장·해제 헬퍼·`pvp` 묶음이 모두 근접 공격 deps에 있다 |
| D15·D16·D17·D18 번호·처치자·대기·혼동: 번호는 develop + 1(51), PvP 사망 공지에 `killerId`, `nextKickAt` 선택 필드, MBEFUD는 `applyDebuffToCreature` 재사용 | 병렬 토픽과 번호 충돌을 병합 시점에 푼다. 처치자 이름은 선택 필드라 빠뜨려도 컴파일되므로 명시한다. 선택 필드는 기존 테스트 리터럴을 바꾸지 않는다. 혼동술과 같은 필드·만료·피해 감소를 쓴다 |
| D19 문서: 상세는 이 문서에 두고 `combat.md`·`transport-protocol.md`에는 링크·버전·이력만 | 두 문서가 이미 800줄을 넘는다 |
| OQ8 사전/실행 경계: PvP 관문은 사전 단계에서 합성 flags로 판정하고 피해자 재조립은 사람 실행의 첫 단계 | `refreshCombatState`는 등록 부작용이 있어 사전 단계에 두면 무부작용 거부가 깨진다. 판정 입력(`{flags, level}`)은 같다 |

### 원본과의 알려진 차이 (전투 기술)

| 번호 | 차이 | 포트 동작 |
|---|---|---|
| OQ1 | 기습 몬스터 MMGONL/MENONL 거부 앞의 찌르기 문구(본인·방, `command7.c:441-447`) | `[...lead, error{rule_rejected}]` 하나만 낸다. 찌르기 문구·관찰 통지 없음. 적대 등록·대기 소모·은신 유지는 원본대로 |
| OQ2 | 교란·맹공·차기의 사람 매혹 거부가 **피해자** PCHARM을 본다(`command8.c:407`·`:560`·`:1225`, 원본 오기로 보임) | 그대로 옮긴다(as-shipped). 피해자가 매혹 중 ∧ 피해자 목록에 공격자일 때 거부하고 반대 쪽 매혹이면 통과한다. 기습은 공격자 방향 |
| OQ3 | 기습 빗맞음 대명사는 공격자 PMALES | 서버가 `gender === 1`만 남성으로 보고 미설정은 "그녀가"다(원본 미세팅과 같고 `moveGates.ts` 관례) |
| D11 | 기습·맹공의 무기 부서짐(`shotscur < 1`), 기습 처치의 `shotscur--` | 옮기지 않는다. 근접 공격도 무기 아이템을 옮기지 않아 마모 모델을 맞춘다. 기습·맹공의 숙련 성장은 #396이 옮겼다([combat.md](combat.md) §무기 숙련) |
| §1.1.2 | 차기 명중 뒤 본인에게 붙는 대상 체력 막대(`display_status`, `:1301`) | 없다. `combat:attacked`도 체력 막대를 싣지 않는다 |
| D12 | 기습은 원본이 클래스를 인자보다 먼저 본다 — 비자격자가 인자 없이 치면 클래스 문구 | 인자 없음은 클라이언트가 먼저 "누구를 기습하시려구요?"로 거부한다. 교란은 원본도 인자가 먼저라 같다 |
| OQ6 | 사람 대상 교란·맹공의 혼동(`LT_BEFUD`) | 원본에도 읽는 곳이 없어 효과가 없고, 포트는 지속 굴림만 하고 상태를 남기지 않는다 |
| D10 | 대상 HP < 1이면 원본은 굴린 뒤 판정한다 | 피해 기술(기습·맹공·차기)은 굴림 전에 가드해 굴림 없이 빗맞음이다. 사람 대상도 같다 |
| D8·OQ1 | 기습 사람 대상: 원본은 피해자에게 선행 문구(`command7.c:415`)를 보낸 뒤 charm2(`:424`)를 검사 — charm2 거부 시에도 피해자가 문구를 받는다 | 사전 단계가 무부작용이라 charm2 거부 시 피해자는 아무것도 받지 않는다 |
| 표시 | `%M이`·`%j`·`%s를` 조사 | 원문에 박힌 조사까지 이름의 받침으로 고른다. 대명사 뒤는 그대로. 색상은 클라이언트 표시 규칙에 맡긴다 |

### 제약사항 (전투 기술)

- **비목표**: 토픽 3의 동사(혈도봉쇄·독살포·방혼술·흡성대법), 무기 마모(D11), 차기 체력 막대, 사람 대상 혼동 효과, 피해자 자동 반격·지속 PvP 라운드(근접 공격과 같다), 버튼 줄의 버튼, `instanceId` 지목, DM 투명(PDMINV)·패거리 전쟁 선포(`checkWar`는 근접 공격처럼 항상 통과).
- **동결**: `attack.ts`·`attackPlayer.ts`·`initiateAttack.ts`·`resolveAttack.ts`·`pvp.ts`·`combatTick.ts`·`combatRoundNotifier.ts`·`playerDeathNotice.ts`·`plugin.ts`·`assembleDeathSeams.ts`·`liveWorldWiring.ts`·`sessionFsm.ts`는 바꾸지 않는다. 근접 공격 와이어(`combat:attacked`·`combat:pvp*`)와 문구도 그대로다.
- **상태 비저장**: `nextKickAt`은 저장하지 않는다. 다시 로그인하면 이어지고 재부팅하면 0이다. 원본과 달리 나가 있는 동안에도 줄어든다.

### 소스 위치 (전투 기술)

| 파일 | 역할 |
|---|---|
| `packages/server/src/combat/meleeSkill.ts` | 순수 규칙 — 클래스 표·슬롯·성공률·임계·피해·지속·간격 상수. 굴림은 `CombatRng` 주입 |
| `packages/server/src/combat/meleeSkillRules.ts` | 사전 단계 순서 `MELEE_SKILL_STEPS`·거부 문구 `MELEE_SKILL_TEXT`·`SKILL_PVP_RULES`·`isVictimCharmRefused` |
| `packages/server/src/ws/handlers/meleeSkill.ts` | `createMeleeSkillHandler` — 사전 단계·대상 해석·종류 분기 |
| `packages/server/src/ws/handlers/meleeSkillCreature.ts`·`meleeSkillPlayer.ts` | 몬스터·사람 대상 실행(기술별 함수 표) |
| `packages/server/src/ws/handlers/skillExecCommon.ts`·`skillStrike.ts` | 대기 공유 기술과 함께 쓰는 단계 — 해제·재조립·거부·응답, 몬스터 타격 `strikeCreature` |
| `packages/server/src/ws/handlers/meleeSkillEvents.ts` | 세 이벤트 빌더 |
| `packages/server/src/combat/playerState.ts`·`assemblePlayerCombatState.ts`·`attackStats.ts` | `nextKickAt`, `toCarry`, `playerSelfDice` |
| `packages/server/src/world/hexFlags.ts` | MUNDED(14)·MNOCIR(44) |
| `packages/server/src/ws/router.ts`·`commandRegistryDeps.ts` | `skill:melee` 등록, `meleeSkill: wiring.attackDeps` |
| `packages/shared/src/protocol/skillCommands.ts`·`skillEvents.ts`·`version.ts` | 명령·이벤트 스키마, 버전 51 |
| `packages/client/src/commandLine/interpretMeleeSkillCommand.ts`·`components/describeMeleeSkillEvent.ts` | 입력 해석, 문구 표 |

## 직업 대기 공유 기술 (혈도봉쇄·독살포·방혼술·흡성대법)

> 토픽 `turn-cooldown-skills`(#348, #206 마지막 토픽). 이 절의 D 번호는 이 토픽 스펙의 번호이며 위 두 절의 D·OQ와 별개다. 근접 공격 기술의 실행 공통 단계·사망 경로·클라이언트 구조를 재사용한다.

### 개요

네 기술은 같은 방 **몬스터 한 마리**만 대상으로 하고(사람 해석 없음, D1) 원본 대기 슬롯 LT_TURNS 하나를 공유한다. 명령은 `skill:turnCooldown { skill, target, ordinal? }` 하나이고 `skill` 값이 원본 함수 이름이다(D2). 적대 등록·피해 원장·처치 보상·기여자 통지·관찰자 `world:room`은 근접 기술과 같은 `strikeCreature`를 탄다(D14). 기술별 차이(클래스·간격·성공률·결과 갈래·문구)는 순수 규칙 모듈 `combat/turnCooldownSkill.ts`에 모았다. `circle(x) = trunc((x.level+3)/4)`, 모든 `/`는 C 정수 나눗셈이다.

| 기술 | 키 | 허용 클래스(`class >= INVINCIBLE`은 모두) | 간격(초) | 성공률 기술 항 | 오라클 | 간격 줄 |
|---|---|---|---|---|---|---|
| 혈도봉쇄 | `magic_stop` | 포졸(7) | 20 | `bonus[민첩]*6`, 상한 뒤 포졸 +10 | `command7.c:1203-1304` | :1253 |
| 독살포 | `poison_mon` | 자객(1) | 15 | `bonus[민첩]*6` | `command7.c:1308-1411` | :1360 |
| 방혼술 | `turn` | 불제자(3)·무사(6) | 30 | `bonus[신앙심]*5 + (무사 15, 그 외 25)` | `magic3.c:155-274` | :223 |
| 흡성대법 | `absorb` | 도술사(5) | 30 | `bonus[지식]*5` | `magic3.c:283-398` | :344 |

- 성공률은 `min(80, (circle(나) − circle(대상))*20 + 기술 항)`이고 하한이 없다. 능력치는 전투상태의 유효값이다(D4, 신원법·참선·활보법 가산 반영). **혈도봉쇄를 포졸(RANGER)이 쓰면 80 상한 뒤 +10**(최대 90, `command7.c:1257`)이고 1d100 판정과 급소 판정 `mrand(25,100) <= chance`에 같은 값을 쓴다. 무적 이상은 +10이 없다.
- 없는 것: 마나 소모, 은신(PHIDDN) 해제, 실명·침묵 검사, PvP·사람 대상, "이미 싸우는 중" 검사, 무기 조건.

### 와이어

| 항목 | 내용 |
|---|---|
| 명령 | `skill:turnCooldown { skill: 'magic_stop'\|'poison_mon'\|'turn'\|'absorb', target: string, ordinal?: int, id? }` — `target`·`ordinal`은 `targetOrdinalPayloadSchema` spread, `instanceId` 지목 없음. `turnCooldownSkillSchema`(`protocol/skillCommands.ts`)가 키 목록의 단일 출처이고 server `TURN_COOLDOWN_SKILLS`와 같은 배열임을 `turnCooldownSkill.wire.test.ts`가 고정한다 |
| 본인 | `skill:turnCooldownResult { skill, target: { instanceId, name }, outcome, damage, died }` |
| 관찰자 | `skill:turnCooldownObserved { skill, actor: { characterId, name }, target, outcome, damage, died }` — 본인을 뺀 같은 방 사람에게 1건씩. 대명사 필드 없음(원문 "그의" 고정) |
| 투명 해제 | `world:unveiled.cause`에 `'turnCooldown'`(D11) |
| 거부 | 새 이벤트 없이 `error{rule_rejected, 원문}`(`id` 반향). 조립 오류는 `error{internal}` |
| 버전 | `PROTOCOL_VERSION` 53(병합 직전 develop 52 + 1, D15 — 우편 v52 뒤 다시 매김). 이력은 [protocol-history](protocol-history.md) |

`outcome`은 `'resisted'|'applied'|'damaged'|'destroyed'|'backlash'`이고 기술별 허용 집합을 `protocol/skillEvents.ts` refine이 고정한다.

| 기술 | resisted | applied | damaged | destroyed | backlash |
|---|---|---|---|---|---|
| 혈도봉쇄 | 실패 | 성공(급소 없음) | 성공 + 급소 | — | — |
| 독살포 | 실패 | 성공(중독만) | 성공 + 피해 | — | — |
| 방혼술 | 실패 | — | 피해(처치 포함) | 소멸 | — |
| 흡성대법 | 실패 | — | 흡수(처치 포함) | — | 언데드 반동 |

- `damage`는 정수 ≥ 0이고 `damaged`일 때만 0보다 클 수 있다(혈도봉쇄 급소가 hp 1이면 0). 방혼술 소멸은 내부 보고 피해가 `hpcur`여도 와이어 `damage`는 0이다(D6, `outcome === 'damaged' ? amount : 0`). `died`는 `damaged`·`destroyed`에서만 true이고 `destroyed`면 항상 true다.
- 두 이벤트 모두 상태 이벤트라 `correlationId`가 없고 `actor.name`은 금지 문자 refine을 거친다. 관찰자 `damage`는 혈도봉쇄·독살포 방 문구에만 그린다(D16).
- **`world:unveiled.cause`는 8값**이다(`'turnCooldown'` 추가). 원인별 문구는 client `describeEvent.ts` `UNVEIL_TEXT`가 가진다("당신의 모습이 나타나기 시작합니다." / "`<나>`의 모습이 보이기 시작합니다.").
- **수신자별 순서**: 본인(핸들러 반환) 생존 `(world:unveiled) → skill:turnCooldownResult → character:stats`, 처치면 뒤에 (처치 임무를 받았으면) `quest:*`와 `world:room`. 관찰자 생존 `skill:turnCooldownObserved`, 처치면 `skill:turnCooldownObserved{died} → world:room`. 관찰자 범위·투명 가림은 `broadcastToObservers` 그대로다.

### 흐름

`ws/handlers/turnCooldownSkill.ts`가 명령당 `now`를 1회 읽고 `composeCharacterFlags`를 1회 합성한다.

**사전 단계(읽기만, D3)** — 거부되면 투명·은신·대기·적대·등록 전투상태가 그대로다.

| 순서 | 단계 | 거부 문구 |
|---|---|---|
| 1 | class — `canUseTurnCooldownSkill` | 기술별: "포졸만이 혈도봉쇄를 사용할수 있습니다."·"자객만이 가능합니다."·"불제자와 무사만이 방혼술을 사용할수 있습니다."·"도술사만이 흡성대법을 사용할수 있습니다." |
| 2 | target — `resolveRoomCreature`만(사람 이름이면 미해석) | "그런 괴물은 존재하지 않습니다." |
| 3 | undead — 방혼술만, 대상 MUNDED(14)가 아니면 | "죽은 괴물에게만 사용가능합니다." |

**실행 단계**(원본 순서):

| 순서 | 내용 |
|---|---|
| 1 | 투명 해제 `releaseSkillInvisibility(…, 'turnCooldown')` — 은신은 풀지 않는다(D11). 활성 투명이면 응답 선두에 `world:unveiled` |
| 2 | 대기 — 등록 전투상태의 `nextTurnAt ?? 0`으로 `castWaitMessage`. 거부면 `[...lead, error]`. 미등록(첫 사용)은 대기 없음 |
| 3 | MUNKIL — 대기 미소모·적대 미등록·전투상태 미등록. "당신은 그/그녀의 혈도를 봉쇄할수 없습니다."(독살포 "…그/그녀를 중독시킬수…", 방혼술 "…혼을 소멸시킬 수…", 흡성대법 "…기를 흡수할수…", 그/그녀는 대상 MMALES) |
| 4 | `registerSkillState` → `registerEnemy` → `nextTurnAt = now + 간격` → `nextAttackAt = max(기존, now + 1)`(D8·D9) |
| 5 | `resolveTurnCooldownSkill(rng, …)` — 대상 `hpcur < 1`이면 굴림 없이 `resisted`(D10) |
| 6 | 적용: 독살포 성공이면 MPOISN(16) → 흡성대법 반동이면 본인 MP 0, 흡수면 본인 HP `+= max(1, dmg)` → 피해가 있으면 `strikeCreature`(원장 → 피해 → 처치면 매혹 정리·`fireCreatureDeath`·기여자 통지) |
| 7 | 관찰자 통지 → 재조회 되쓰기 → `[...lead, result, character:stats, (처치 임무) quest:*, (처치) world:room]`(D17) |

- 실행 단계 거부(대기·MUNKIL)는 `[...lead, error{rule_rejected}]`뿐이고 관찰자 통지·`character:stats`가 없다. 투명 해제가 대기 판정보다 앞이라 대기 거부에도 `world:unveiled`가 붙는다(원본 순서).
- **굴림 순서**(시드 고정 테스트의 기준): 혈도봉쇄 `1d100 → (성공) mrand(25,100) → dice(2,6)`, 독살포 `1d100 → (성공) mrand(10,100) → dice(2,6)`, 방혼술 `1d100 → (성공) 1d100`, 흡성대법 `1d100`. 혈도봉쇄·독살포는 처치 갈래가 원본에서 return하지 않아 **성공이면 굴림 4개를 늘 소비**한다(지속 굴림 값은 버린다). 대상 hp < 1은 0개다.
- **피해 식**(원장은 모두 차감 전 `min(hpcur, dmg)`, 운영진 상한 없음):

| 기술 | 갈래 | 피해 |
|---|---|---|
| 혈도봉쇄 | 급소 `mrand(25,100) <= chance` | `trunc(hpcur/2)` — hp ≥ 1이면 처치하지 않는다 |
| 독살포 | `mrand(10,100) <= chance` | `trunc(hpmax/3)` — 처치할 수 있다 |
| 방혼술 | 소멸 `1d100 > 90 − bonus[신앙심]` | 원장·피해 모두 `hpcur`(원본은 hp를 깎지 않으나 포트는 피해로 hp 0을 만들어 같은 사망 경로로 처치) |
| 방혼술 | 그 외 | `max(1, trunc(hpcur/2))` — hp 1이면 1로 처치 |
| 흡성대법 | 비언데드 | `trunc((레벨+73)/4)*10`(레벨 1이면 180), 본인 `hpCurrent += max(1, dmg)` — 최대치 상한 없음(원본 `:380-382` 주석 처리). 다음 재생 틱이 최대치로 자른다 |
| 흡성대법 | 언데드 대상 | 피해 없음, 본인 MP 0 |

### 대기 슬롯

| 원본 | 포트 | writer |
|---|---|---|
| LT_TURNS | `PlayerCombatState.nextTurnAt?`(신규, 선택, 부재 = 0, D8) | 네 기술 공유 — 혈도봉쇄 20·독살포 15·방혼술 30·흡성대법 30초. 한 기술을 쓰면 네 기술 모두 기다린다. 저장하지 않고 `toCarry`(조건부 spread)로 재조립을, `combatTimerMemory`로 세션 종결을 넘긴다(`nextKickAt`과 같다, #426) |
| LT_ATTCK | `nextAttackAt`(기존) | 네 기술 — `max(현재, now + 1)`(D9). 근접 공격·자동 반격(`combatTick`)과 `끝` 게이트(`quitGate.ts`)가 그대로 따라온다 |

### 결정 (이 토픽 스펙의 번호)

| 결정 | 근거 |
|---|---|
| D1 범위: 네 기술을 한 토픽으로, 대상은 몬스터만 | 원본 네 함수가 `find_crt(first_mon)`만 쓰고 LT_TURNS 공유로 대기 판정이 하나다 |
| D2 와이어 분리: `skill:turnCooldown`과 이벤트 2개, 결과는 기술별 허용 집합 `outcome` | `skill:melee`를 넓히면 사람 대상이 없는 기술에 도달 불가 칸이 생기고 동결 파일을 고쳐야 한다. 갈래가 성공/실패 둘이 아니다(소멸·반동·급소) |
| D3 단계 구조: 사전(클래스 → 대상 → 방혼술 언데드) / 실행(해제 → 대기 → MUNKIL → 등록·적대 → 대기 소모 → 굴림), 규칙표 `requiresUndead` 플래그 | 네 함수 순서가 같고 방혼술만 한 단계가 더 있다 |
| D4 성공률: `min(80, Δc*20 + 기술 항)`, 하한 없음, 능력치는 유효값 | 원본 식 그대로, 근접 기술 D6 선례 |
| D7 흡성대법 본인: 흡수면 HP `+= max(1, dmg)`(상한 없음), 반동이면 MP 0 | 포트가 최대치 초과 HP를 이미 허용한다(잠력격발 만료 선례) |
| D8 LT_TURNS: `nextTurnAt?` 선택 필드, 네 기술 공유, 저장하지 않음 | `nextKickAt` 선례. 선택 필드라 기존 테스트 리터럴이 바뀌지 않는다 |
| D11 해제: 투명만 푼다(`cause 'turnCooldown'`), 은신은 풀지 않는다 | 원본 네 함수에 `F_CLR(PHIDDN)`이 없고 문구가 기존 원인과 다르다 |
| D12 입력: 입력란 `<대상>[ 서수] <동사>`(SOV). 로컬 거부는 인자 없음(기술별 원문)과 범위 밖 서수뿐, 버튼 줄의 버튼·`instanceId` 지목 없음 | 근접 기술 D12·D14 선례 |
| D13 deps: `turnCooldownSkill: wiring.attackDeps` — `plugin.ts`·`assembleDeathSeams.ts`·`liveWorldWiring.ts`·`sessionFsm.ts` 무변경 | 필요한 deps가 모두 근접 공격 묶음에 있다 |
| D14 재사용: 실행 공통 단계는 `skillExecCommon.ts`(명령 타입 매개변수·기본값 `MeleeSkillCommand`, 해제 `cause` 인자·기본 `'skill'`), 몬스터 타격 `strikeCreature`는 `skillStrike.ts`를 근접 기술과 함께 쓴다. 두 모듈과 이 기술의 핸들러는 `ws/handlers/meleeSkill*.ts`를 가져오지 않는다 | 해제 뒤 재합성·등록·carry와 사망 경로를 복제하면 두 벌이 갈라진다 |
| 공통 단계의 명령 타입 매개변수는 기본값 `MeleeSkillCommand`를 둔다 | 근접 기술 호출처 여러 곳이 기본값에 기댄다. 지우면 주석만 늘고 막아 주는 오류가 없다 |
| 응답 함수 `respondSkill`의 `result`는 두 기술의 결과 이벤트 합집합(`SkillResultEvent`)으로 고정하고 타입 매개변수로 두지 않는다 | 매개변수로 두면 넘긴 값에서 타입이 추론되어 아무 이벤트나 통과한다. 좁힌 것은 `skillExecCommon.test.ts`의 `@ts-expect-error`가 지킨다 |
| 성공률 입력을 뽑는 `skillAttacker`는 `skillExecCommon.ts`에 둔다 | 몬스터·사람 대상 실행이 함께 쓴다. 규칙 모듈 `combat/meleeSkill.ts`의 타입을 가져오는 것은 핸들러 사이의 결합이 아니다 |
| D15 번호: merge-base develop + 1(52 → 우편 병합 뒤 53), 병합 직전 develop이 앞서면 다시 매긴다 | 병행 토픽과 병합 순서로 푼다. 다시 매길 때 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·이 문서를 함께 고친다 |
| D17 응답: 굴림까지 간 결과(`resisted` 포함)에만 본인 결과 + `character:stats` + 관찰자 통지 | 근접 기술 OQ7 선례. 흡성대법 HP/MP 변화와 처치 경험치를 한 경로로 알린다 |
| D18 문서: 상세는 이 절, `combat.md`·`transport-protocol.md`는 링크·버전·이력, `glossary.md` 1행 | 두 문서가 이미 800줄을 넘는다 |
| D19 골든 fixture 없음: 줄 번호 표 테스트와 property로 고정 | 식이 닫힌 한 줄 식이고 분기 상수가 적다 |

### 원본과의 알려진 차이 (대기 공유 기술)

스펙 §3.9 7행이다. 결정 번호는 같다.

| 번호 | 차이 | 포트 동작 |
|---|---|---|
| D9 | LT_ATTCK는 원본이 `ltime = t`만 바꾸고 직전 `interval`을 유지한다 → 다음 공격 = `t + 직전 간격` | 간격을 저장하지 않으므로 `max(현재 nextAttackAt, now + 1)`. 직전 간격이 1(몬스터 일반 공격)이면 같고, 더 큰 간격이 이미 끝났으면 포트가 더 짧다 |
| D6 | 독살포 원장이 차감 **뒤** `min(hpcur, dmg)` — 처치하면 음수 원장(처치자 경험치가 음수, `creature.c:292`) | 차감 전 `min(hpcur, dmg)`(다른 세 기술·근접 기술과 같다). 혈도봉쇄는 두 식이 같은 값이다 |
| D5 | 혈도봉쇄·독살포의 대상 LT_SPELL 쓰기 | 쓰지 않는다(원본 몬스터 시전 `crt_spell`이 LT_SPELL을 읽지 않아 관측 차이 없음). 지속 굴림은 소비한다 |
| D5 | 독살포 MPOISN은 원본 DM 상태 화면(`dm2.c:404`)만 읽는다 | 비트(16)는 세우나 포트에 그 화면이 없어 관측되지 않는다. 만료 없음 |
| D10 | 대상 HP < 1(사망 취소 상태)이면 원본은 굴린 뒤 판정한다(방혼술 `m` 음수·`die` 재호출 가능) | 굴림 없이 `resisted`. 대기는 소모한다 |
| D16 | `%M이`·`%M가`·`%m을`·`%M%j` 조사 | 이름의 받침으로 고른다. 원문 겹공백·오타(빙글비글·혼을소멸·모든기·"그러나  `<대상>`")는 보존하고 줄바꿈은 줄 끝 공백을 지운 뒤 공백 하나로 잇는다. **흡성대법 흡수 생존**(`damaged`, `died` false)은 원문에 수치 문구가 없어 성공 줄만 그린다 |
| D11 | 투명 해제 방 문구가 기존 원인과 다르다 | 새 원인 `turnCooldown` — 차이 없음(표시만 정리) |

- 스펙 §1.1.1 초안에서 빠졌던 원본 사실을 구현이 바로잡았다: 포졸 혈도봉쇄 +10(`command7.c:1257`)과 혈도봉쇄·독살포 처치 갈래가 return하지 않아 성공 때 굴림 4개를 늘 소비하는 점.
- 혈도봉쇄의 "주문 봉쇄"와 독살포의 "중독"은 원본에서 몬스터 행동을 바꾸지 않는다. 이 토픽이 옮기는 효과는 피해·처치·원장·본인 HP/MP·MPOISN 비트뿐이다.

### 클라이언트

| 파일 | 내용 |
|---|---|
| `commandLine/interpretTurnCooldownSkillCommand.ts`·`interpretCommandLine.ts` | `magic_stop`·`poison_mon`·`turn`·`absorb` 네 handler를 `skill:turnCooldown`으로 푼다. 로컬 거부는 인자 없음(기술별 원문 "누구의 혈도를 봉쇄하실려구요?"·"누구를 중독시키시려고요?"·"누구에게 주문을 거실려고요?")과 범위 밖 서수("그런 괴물은 존재하지 않습니다.")뿐이고 둘째 이후 인자는 버린다 |
| `components/describeTurnCooldownSkillEvent.ts`·`describeSkillEvent.ts`·`describeEvent.ts` | 두 이벤트를 `Record<TurnCooldownSkill, …>` 문구 표로 그린다(갈래 → 처치 문구 순, 한 이벤트 = 한 행). `UNVEIL_TEXT`에 `turnCooldown` |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | `skill:turnCooldownResult`만 transient 오류를 해제하고 두 이벤트 모두 전투 탭 대상이다 |

### 제약사항 (대기 공유 기술)

- **비목표**: 사람 대상·PvP, 혈도봉쇄의 실제 침묵 효과·몬스터 독 주기 피해(원본에 없다), DM 몬스터 상태 화면, 버튼 줄의 버튼, `instanceId` 지목, 근접 기술 판정·문구 변경(D14는 타입 일반화만), LT_ATTCK 간격 필드 신설(D9).
- **동결**: `attack.ts`·`attackPlayer.ts`·`initiateAttack.ts`·`resolveAttack.ts`·`pvp.ts`·`combatTick.ts`·`castDebuff.ts`·`debuffEffects.ts`·`plugin.ts`·`assembleDeathSeams.ts`·`liveWorldWiring.ts`·`sessionFsm.ts`는 바꾸지 않는다. 근접 기술 와이어·문구도 그대로다.
- **상태 비저장**: `nextTurnAt`·대상 MPOISN은 저장하지 않는다(재부팅 시 0). `nextTurnAt`은 다시 로그인하면 이어지고, 원본과 달리 나가 있는 동안에도 줄어든다. 흡성대법 HP가 최대치를 넘은 채 남을 수 있고 다음 재생 틱이 자른다.

### 소스 위치 (대기 공유 기술)

| 파일 | 역할 |
|---|---|
| `packages/server/src/combat/turnCooldownSkill.ts`·`turnCooldownSkillText.ts` | 순수 규칙(`TURN_COOLDOWN_SKILLS`·`TURN_COOLDOWN_SKILL_RULES`·`turnCooldownChance`·`resolveTurnCooldownSkill`, 굴림은 `CombatRng` 주입), 서버 거부 문구 |
| `packages/server/src/ws/handlers/turnCooldownSkill.ts`·`turnCooldownSkillEvents.ts` | `createTurnCooldownSkillHandler` — 사전·실행 단계, 두 이벤트 빌더 |
| `packages/server/src/ws/handlers/skillExecCommon.ts`·`skillStrike.ts` | 근접 기술과 함께 쓰는 실행 공통 단계와 몬스터 타격 `strikeCreature`(D14) |
| `packages/server/src/combat/playerState.ts`·`assemblePlayerCombatState.ts`·`world/hexFlags.ts` | `nextTurnAt`, `toCarry`, `MPOISN = 16` |
| `packages/server/src/ws/router.ts`·`commandRegistryDeps.ts` | `skill:turnCooldown` 등록, `turnCooldownSkill: wiring.attackDeps` |
| `packages/shared/src/protocol/skillCommands.ts`·`skillEvents.ts`·`version.ts` | 명령·이벤트 스키마·refine, 버전 53 |
| `packages/client/src/commandLine/interpretTurnCooldownSkillCommand.ts`·`components/describeTurnCooldownSkillEvent.ts` | 입력 해석, 문구 표 |
| 테스트 | 각 파일 옆 `*.test.ts` — `combat/turnCooldownSkill.{test,rolls.test,spellRolls.test,property.test,wire.test}.ts`·`turnCooldownSkillText.test.ts`·`assemblePlayerCombatState.turn.test.ts`, `ws/handlers/skillExecCommon.test.ts`, `ws/handlers/turnCooldownSkill.{test,flow.test,outcome.test}.ts`·`turnCooldownSkillEvents.test.ts`, `ws/router.turnCooldownSkill.test.ts`·`commandRegistryDeps.turnCooldown.test.ts`, 실소켓 `ws/turnCooldownSkillLiveWorld.integration.test.ts`, shared `protocol/turnCooldownSkillWire.test.ts`·`turnCooldownSkillUnion.test.ts`, client `interpretTurnCooldownSkillCommand.test.ts`·`interpretCommandLine.turnCooldown.test.ts`·`describeTurnCooldownSkillEvent.test.ts`·`describeTurnCooldownSkillEvent.spell.test.ts`·`describeEvent.unveiledTurnCooldown.test.ts` |
