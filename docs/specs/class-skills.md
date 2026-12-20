# 직업 기술 (자기 강화 기술 다섯 개)

> 클래스별로 쓰는 시간제 자기 강화 기술 다섯 개(활보법·신원법·기공집결·살기충전·참선, 오라클 `command9.c` `haste`·`pray`·`power`·`accurate`·`meditate`)의 판정·효과·유효 능력치 투영·만료·와이어를 한곳에서 안내하는 진입점. 이후 직업 기술 토픽(전투 기술, 대기 공유 기술)도 같은 `skill:` 네임스페이스로 이 문서에 절을 더한다.

## 개요

에픽 #206 "명령 어휘 이식"의 직업 스킬 줄 15개 동사 중 `숨어`([movement-rooms](movement-rooms.md))와 `잠력격발`([up-damage](up-damage.md))은 먼저 이식됐다. 남은 13개는 설계 면이 달라 세 토픽으로 나눈다. 이 문서가 받는 범위는 첫 토픽이다.

| 순서 | 토픽 | 동사 | 상태 |
|---|---|---|---|
| 1 | `class-self-buff-skills` | 활보법·신원법·기공집결·살기충전·참선 | 이식됨(이 문서) |
| 2 | `melee-attack-skills` | 기습·교란·맹공·차기 | 미이식. 대상 지목·PvP 게이트·대기 슬롯(LT_ATTCK/LT_KICK) |
| 3 | `turn-cooldown-skills` | 혈도봉쇄·독살포·방혼술·흡성대법 | 미이식. 네 기술이 LT_TURNS 한 슬롯을 공유, 몬스터만 대상 |

다섯 기술은 잠력격발([up-damage](up-damage.md))과 같은 뼈대(클래스 → 사용 중 → 대기 → 굴림 → 시간제 효과 → 만료 통지)를 쓴다. 대상이 없고 전투와 무관하며(전투 중에도 쓴다) 마나·실명·침묵 검사와 은신 해제가 없다. 효과는 능력치(민첩·신앙심·힘·지식)와 THAC0를 바꾼다. 포트에는 능력치 수정 항이 없었으므로 이 토픽이 **유효 능력치 투영**(영속 base + 활성 기술의 가산)을 처음 들였고, 뒤 토픽이 그대로 읽는다.

| 주제 | 문서 |
|---|---|
| 비트 소유권 파티션(`projectBuffFlags`의 PHASTE·PPRAYD·PPOWER·PSLAYE·PMEDIT)·소비 지점 | [character-flags](character-flags.md) |
| `effectiveStat` 합성·유효 능력치 절 | [stats-core](stats-core.md) |
| 전투 조립(`buildStatContext`·`toPlayerCombatState`)의 수정 항·THAC0 −3 | [combat](combat.md) |
| 특수 물약(약병)·소지 한도의 유효 힘 | [items-equipment](items-equipment.md) |
| 잠력격발 뼈대(영속 엔트리·만료 루틴·슬롯 순서·오프라인 보정) | [up-damage](up-damage.md) |
| `selfBuffs` 영속·스냅샷 복사·오프라인 보정 | [persistence](persistence.md), [save-policy](save-policy.md) |
| 프로토콜 버전·이력(`skill:` 요약) | [transport-protocol](transport-protocol.md) |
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
| `selfBuffEffectOff({ readyAt })` | `{ until: null, readyAt }` 값을 만든다(`upDmgEffectOff`와 같다). 입력은 변이하지 않는다 |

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

거부 문구는 server `combat/selfBuff.ts`, 나머지는 client `describeSkillEvent.ts`가 가진다. 성공 본인 문구가 두 줄인 것은 원문이 `\n`으로 나뉜 것이고 클라이언트는 공백 하나로 이어 한 행으로 쓴다. 관찰 문구의 `%M이`는 `<이름>이(가)`로 쓴다(받침 판정 없이 병기).

| 기술 | 클래스 거부 | 사용 중 | 성공 본인 | 성공 관찰 | 실패 본인 | 실패 관찰 | 만료 |
|---|---|---|---|---|---|---|---|
| 활보법 | 포졸만 사용할 수 있는 기술입니다. | 당신은 지금 활보법을 사용중입니다. | 당신의 동작이 좀더 민첩해진것 같습니다. | `<이름>`이(가) 활보법을 사용하였습니다. | 활보법이 실패하였습니다. | `<이름>`이(가) 활보법을 써봅니다. | 당신의 몸이 느려졌습니다. |
| 신원법 | 불제자와 무사만이 신께 기원할 수 있습니다. | 당신은 이미 신에게 빌었습니다. | 당신은 매우 신앙심이 깊어지는 것을 느낄 수 있습니다. | `<이름>`이(가) 신에게 기원합니다. | 당신의 기원에 대한 신의 응답이 없습니다. | `<이름>`이(가) 신에게 기원합니다. | 당신의 믿음이 약해졌습니다. |
| 기공집결 | 검사만 사용할 수 있는 기술입니다. | 당신은 지금 기공집결을 사용중입니다. | 당신은 가부좌를 틀고 기를 모으기 시작합니다. 온몸으로 기가 퍼져나가는것을 느낍니다. | `<이름>`이(가) 가부좌를 틀고 앉아 기를 모읍니다. | 기공집결이 실패하였습니다. | `<이름>`이(가) 기공집결을 시도합니다. | 당신의 힘이 약해졌습니다. |
| 살기충전 | 자객 도둑만 사용할 수 있는 기술입니다. | 당신은 지금 살기충전을 사용중입니다. | 당신은 당신의 무기에 피를 먹입니다. 무기에 살기가 감도는 것을 느낍니다. | `<이름>`이(가) 그의 무기에 피를 먹입니다. | 살기충전이 실패하였습니다. | `<이름>`이(가) 그의 무기에 살기충전을 시도합니다. | 당신의 무기가 살기를 잃었습니다. |
| 참선 | 무사 불제자만 사용할 수 있는 기술입니다. | 당신은 벌써 참선을 했습니다. | 당신은 자리에 앉아 참선에 들어갑니다. 새롭게 사물을 바라보는 눈이 뜨였습니다. | `<이름>`이(가) 자리에 앉아 참선을 행합니다. | 참선도중 주화입마에 빠졌습니다. | `<이름>`이(가) 참선을 하다가 주화입마에 빠졌습니다. | 참선의 영향력이 떨어졌습니다. |

살기충전의 무기 없음 거부는 "장비하고 있는 무기가 없습니다!"다. 신원법은 성공·실패 관찰 문구가 같다(`command9.c:180·188`).

### 유효 능력치 투영

원본은 능력치 필드에 직접 `+=`하고 만료 때 `-=`한다. 포트는 잠력격발처럼 저장하지 않고 읽을 때 파생한다: `effective = base + Σ(활성 기술의 가산)`. 영속 `stats`는 base만 담고(D3), 능력치 성장(레벨업·승급·약병 +1)도 base에 쓴다. 가산 표는 `SELF_BUFF_RULES` 하나이고 진입점은 둘이다.

- **시각 없는 조립 경로** — `buildStatContext(live, flags)`·`toPlayerCombatState(..., flags)`는 시각을 읽지 않는 규약이라 flags 비트에서 가산을 고른다(`effectiveStatFromFlags(base, stat, flags)`). 비트는 `projectBuffFlags(character, now)`가 `isSelfBuffActive`로 세우므로 두 경로의 활성 판정은 같은 함수다.
- **그 밖의 지점** — `effectiveStatsAt(character, now)`가 `isSelfBuffActive`로 직접 계산한다. 활성 기술이 없어도 base와 같은 값의 **새** 튜플을 돌려주고 입력은 변이하지 않는다.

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

- 실패 경계(재조립 실패 시 `'failed'`·연속 실패 60회마다 1번 로그·라이브 미등록 정리·플레이어 단위 격리)와 결과 타입 `'none' | 'expired' | 'failed'`, 함수·슬롯 이름(`upDmgExpiry`)은 잠력격발 때 그대로다. 부팅·`liveWorldWiring.ts`·`registerWorldSlots.ts`를 고치지 않기 위해서다.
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
| 버전 | `PROTOCOL_VERSION` 48 |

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
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | `skill:selfBuffResult`는 transient 오류를 해제하고, 관찰·만료 이벤트는 해제하지 않는다. 세 이벤트 모두 전투 로그 대상이다 |
| `commandLine/oracleVerbTable.ts`·`transport/wsClient.ts`·`components/ActionBar.tsx` | 변경 없음. 행동 막대 버튼은 더하지 않는다(D16 — 클래스별 기술이라 모든 사용자에게 버튼 다섯 개를 보이는 것은 맞지 않다) |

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
| D16 입력 | 다섯 동사는 인자를 받지 않고 버린다. 행동 막대 버튼 없음 | 원본 함수가 `cmnd`를 읽지 않는다. 클래스별 기술이라 버튼 다섯 개는 맞지 않다 |
| D17 만료 해상도 | 1Hz, `now <= until` 활성 | 잠력격발과 같다. 원본은 20초 주기라 지속이 0~20초 길다 |
| OQ1 스탯 패널 | `character:stats.stats`는 유효값만 싣고 base·가산 분리 표시와 효과 표시는 비목표 | 원본 점수 화면도 가산된 필드를 보인다. 별도 와이어 필드가 없다 |
| OQ4 `now` 인자 | 유효값 전환 11지점 중 `move.ts` `buildMoveActor`와 `itemUseSpecialPotion.ts` `raisedStats`에만 `now` 인자를 더했다 | 나머지는 그 함수가 이미 `now`를 가졌다. 둘 다 export되지 않은 내부 함수다 |
| OQ5 실패 vitals | 전투 중 실패 확정은 `live.character`에 `selfBuffs[skill]`만 얹고 `applyVitals`를 적용하지 않는다 | `upDmg` 선례. 현재치 되쓰기 지점이 갈리지 않게 한다 |

## 원본과의 알려진 차이

- **만료 해상도**: 원본 `update_ply`는 20초 주기(`update.c:49`)라 효과가 지속 + 0~20초 유지된다. 포트는 1Hz와 `now <= until` 투영이라 정확히 `until + 1`초째에 꺼진다. 퇴장 직전 만료 통지(원본 `uninit_ply` → `update_ply`)도 하지 않고 접속 뒤 첫 슬롯이 통지한다.
- **필드 직접 변형 대신 투영**: 원본은 능력치를 직접 바꿔 살기충전 중 무기 교체 THAC0 버그가 있다. 포트는 재현하지 않는다(D5).
- **약병 판정**: 원본과 동치로 만들었다. 활보법은 상쇄, 신원법은 +5 대 +3의 2 차이가 남는다(원본 그대로).
- **관찰 문구**: 조사를 `이(가)`로 병기하고, 색상은 클라이언트 표시 규칙에 맡긴다.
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
