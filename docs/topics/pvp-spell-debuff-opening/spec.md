# PvP 주문·디버프 개방 — 공격 주문·디버프 6종의 사람 대상과 플레이어 매혹 거부 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #310

> **Scope**: 공격 주문과 디버프 6종(혼동·실명·공포·봉합구·이혼대법·백치술)이 사람을 지목하면 지금은 일괄 `PLAYER_TARGET_REJECT`("아직 사람은 공격할 수 없습니다")로 끊는다. 이 거부를 걷어내고 원본 `offensive_spell`(magic1.c:1020-1132·:1257-1263)과 디버프 함수(magic3.c:667-810, magic8.c:182-291·299-423·432-556·662-781, magic7.c:423-526)의 `type == PLAYER` 분기를 원본 순서·문구대로 연결한다. CAST와 아이템 경로(읽어·zap·사용)를 함께 다룬다. 이혼대법이 사람에게 걸리면 생기는 플레이어 매혹(PCHARM)과 그 소비(근접 command5.c:121-128, 공격 주문 magic1.c:1080-1084)도 이 토픽이 연다. 피해자·관찰자 통지, 사람 대상 처치(#248의 PvP 사망 seam 재사용), 와이어 이벤트(`PROTOCOL_VERSION` 43 → 44, D17)와 클라이언트 문구를 포함한다. 몬스터 대상 `class >= DM → 피해 0`, 디버프의 자기 시전, 백스탭 계열은 다루지 않는다.

## 1. Overview

### 1.1 Background

#248(PR #307)이 근접 공격의 사람 대상 경로를 열었고, 그 스펙 §5가 공격 주문·디버프·PCHARM을 후속 후보로 남겼다(`git show 7dbe110:docs/topics/pvp-gate-opening/spec.md`). 지금 포트에서 사람 지목이 막히는 자리는 세 곳이다.

| 자리 | 현재 동작 | 근거 |
|---|---|---|
| 공격 주문 대상 해석 | 다른 사람이면 `PLAYER_TARGET_REJECT`, 자기·미해석은 "그런 것은 여기에 존재하지 않습니다." | `ws/castGates.ts:353-358`(`playerTarget`), `:338` |
| 디버프 대상 해석 | 몬스터 먼저 4종은 다른 사람이면 거부, 사람 먼저 2종(이혼대법·백치술)은 자기 포함 거부 | `ws/debuffCastGates.ts:168-173`·`:224-237` |
| 아이템 경로 | 같은 두 리졸버를 부른다 | `ws/handlers/itemUseCommon.ts:433`·`:490` |

그 뒤 실행층도 사람 대상을 모른다. `executeOffensiveSpell`의 대상은 몬스터·자기뿐이고(`executeOffensiveSpell.ts:52`), `offensiveSpell`의 마법저항 감산은 몬스터 MRMAGI만 본다(`magic/offensiveSpell.ts:208-213`). 디버프 효과 6종은 사람 대상이면 모두 `applied:false`다(`magic/debuffEffects.ts` 헤더 "player 대상 … 전 계열 보류", 각 핸들러 첫 줄). `executeDebuffSpell`의 입력은 `creature` 하나다. PCHARM 비트 상수(mtype.h:390, 45)와 플레이어 매혹 상태는 포트에 없다. 몬스터 매혹 목록 `PlayerCombatState.charmList`(#257)는 몬스터 이름만 담는다(`combat/charmList.ts`).

원본 대조 — 공격 주문 사람 분기(`offensive_spell`, 시전자·대상이 모두 PLAYER):

| 단계 | 원본 | 판정·문구 |
|---|---|---|
| 투명 해제 | magic1.c:846-851 | 대상 탐색 전. 포트는 이미 같은 자리(`castOffensive.ts` `castUnveil`) |
| 대상 해석 | :1020-1039 | 몬스터 먼저, 없으면 사람. 사람이 없거나 자기이거나 `strlen(str[2]) < 2`면 "그런 것은 여기에 존재하지 않습니다." |
| 안전지대 | :1049-1052 | 방 RNOKIL → "이 방에선 전투가 금지되있습니다." (`return;` — 반환값 없음) |
| 저레벨 보호 | :1053-1056 | `(시전자 lv+3)/4 < 4 ∧ (대상 lv+3)/4 > 5` → "!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!" (`return;`) |
| 선악 동의 | :1058-1077 | 근접과 같은 패거리 구조(한쪽이라도 비패거리 → 검사, 둘 다 패거리 → `check_war`가 1이면 검사). 검사는 `¬RSUVIV`일 때 시전자 ¬PCHAOS → "미안하지만 당신은 선합니다.", 대상 ¬PCHAOS → "미안하지만 그사람은 선합니다." **level < 128 조건이 없다**(근접 :180-199와 다름) |
| 매혹 거부 | :1080-1084 | 대상이 사람이고 대상의 매혹 목록에 시전자가 있고 시전자가 PCHARM → "You just can't bring yourself to do that." |
| 마나·실패 | :1086-1091 | 게이트를 모두 지난 뒤 마나 차감(CAST), spell_fail |
| 마법저항 | :1117-1121 | 대상 PRMAGI면 `dmg -= dmg*2*min(50, piety+intelligence)/100` |
| 원장·성장·적대 | :1127-1132 | `type != PLAYER`일 때만 — 사람 대상은 없음 |
| 통지 | :1134-1252 | 시전자 "당신은 %s 주문을 %s에게 걸었습니다."·피해, 방(시전자·대상 제외) "%M이 %s 주문을 %M에게 외웁니다.", 대상 "%M이 %s 주술로 당신에게 %d만큼의 피해를 주었습니다." |
| 처치 | :1257-1263 | 시전자 "당신은 %M을 죽였습니다.", 방(시전자·대상 제외) "%M이 %M을 죽여버렸습니다.", `die(대상, 시전자)` |
| 쿨다운 | `cast` :101-112 | 반환이 참이면 `LT_SPELL`. PvP 쿨다운 +3은 없다 |

원본 대조 — 디버프 사람 분기. **여섯 함수 모두 안전지대·선악·패거리 판정이 없다.** 사람 대상에만 걸리는 차이는 다음이다.

| 주문 | 대상 해석(사람) | 사람 대상 효과 | PRMAGI | 대상 통지 |
|---|---|---|---|---|
| 혼동 magic3.c | 몬스터 먼저, 자기·`strlen < 3` 거부(:742-757) | `LT_SPELL`·`LT_ATTCK` = `now + min(9, dur)`(:784-789). `LT_BEFUD`는 사람에게 읽는 곳이 없다 | dur = 3(:772-776) | :799 |
| 실명 magic8.c | 같음(:247-261) | PBLIND, 타이머 없음(:269-270) | 없음 | :280 |
| 공포 magic8.c | 같음(:368-382, MPERMT는 몬스터만 :390) | PFEARS, `LT_FEARS` = dur(:399-402) | dur/2(:395-397) | :412 |
| 봉합구 magic8.c | 같음(:506-520) | PSILNC, `LT_SILNC` = dur(:532-535) | dur/2(:528-530) | :545 |
| 이혼대법 magic8.c | **사람 먼저**, 자기 검사·strlen 없음(:727-740) | 레벨 반탄(`시전자 lv < 대상 lv`, :748-756 — MNOCHA는 몬스터 비트). 적용이면 시전자 매혹 목록에 대상 추가(`add_charm_crt`, 대상 class < DM일 때만 creature.c:762), 대상 PCHARM, `LT_CHRMD` = dur(:765-771) | dur/2(:745-747) | 적용 :764, 반탄 :754 |
| 백치술 magic7.c | **사람 먼저**, 자기 검사·strlen 없음(:491-504) | `experience -= min(loss, 대상 exp)`, `lower_prof`(:507·:520-521) | 없음 | :512-516(손실량 포함) |

PCHARM 소비(원본): 근접 `attack_crt`는 쿨다운 검사 직후·은신 해제 전에 "대상의 매혹 목록에 공격자가 있고 공격자가 PCHARM이면" "당신은 %S%j 너무 좋아해서 그럴수 없습니다."로 끊고, 아니면 `del_charm_crt`로 대상 목록에서 공격자를 지운다(command5.c:121-128 — 첫 인자가 이름 포인터지만 `name`이 구조체 첫 필드라 공격자 자신을 가리켜 동작한다, mstruct.h:165). PCHARM은 `LT_CHRMD` 만료로 풀린다(player.c:572-577). 매혹 목록은 접속 단위(`Ply[fd].extr`)라 저장되지 않는다.

포트 현황(재사용할 것):

- `checkPvpGate`(`combat/pvp.ts:130-155`)는 근접 문구·`level < 128`·`+3`을 고정으로 담는다. `checkWar`(:108)는 그대로 쓸 수 있다.
- 근접 사람 대상 실행(`ws/handlers/attackPlayer.ts`)이 피해자 재조립(`refreshCombatState`)·일회용 원장·사망 기록 클로저·피해자 되쓰기(`writeBackVitals`)·사망 통지(`notifyPlayerDeath` + `firePvpDeath`)의 선례다. 시전 의존(`CastHandlerDeps`)은 공격 의존 spread라 `pvp`·`firePvpDeath`를 이미 갖는다(`combatCommandDeps.ts:79`, `combatHandlerDeps.ts` `pvp` JSDoc).
- 사람 상태이상: 실명·공포·봉합구는 `statusEffects`의 `{until}`과 `grantBlind`·`grantFear`·`grantSilence`가 있다(`combat/statusEffects.ts`, `INDEFINITE_UNTIL`). 혼동·매혹은 사람 표현이 없다.
- PRMAGI는 보마진 버프가 `projectResistFlags`로 합성한다(`magic/buffEffects.ts:70`). `PlayerCombatState`에 `piety`·`effectiveIntelligence`가 있다(`playerState.ts:35`·`:67`).
- EUC-KR 바이트 길이 헬퍼 `world/eucKrByteLength.ts`(#248)가 있다. 공격 주문·디버프 리졸버는 "근접과 같은 경계"를 근거로 strlen 검사를 뺐는데(`castGates.ts:371-372`, `debuffCastGates.ts` 헤더), 근접은 #248에서 `< 2` 검사를 넣었다(`attack.ts:91`).
- `liveWorldWiring.ts`는 779줄(상한 800)이다.

### 1.2 Purpose

공격 주문·디버프의 사람 대상 경로와 플레이어 매혹을 원본대로 열어 #310을 닫는다. 이 PR이 병합되면 PCHAOS 동의자끼리 주문으로 싸우고, 디버프는 원본처럼 동의 없이 사람에게 걸리며, 이혼대법에 걸린 사람은 매혹한 사람을 공격하지 못한다.

### 1.3 Mergeable Unit Check

| Criterion | 판단 |
|---|---|
| Independently deployable | 예. 사람 대상 갈래만 바뀐다. 몬스터 대상·자기 대상·근접의 기존 판정은 그대로다(근접은 매혹 거부 한 단계만 더해진다) |
| Independently revertible | 예. 되돌리면 공격 주문·디버프의 사람 지목이 다시 일괄 거부되고 PCHARM이 생기지 않는다. 새 이벤트 3종은 이 경로만 쓴다 |
| Independent of other PRs | 예. #248(PR #307)·#257은 develop에 병합됐다. 병렬 #129와는 import만 겹친다(§3.8) |
| Coupling Rationale | 목표가 다섯이지만 한 의존 사슬이다. G4(PCHARM)는 G3의 사람 대상 이혼대법 없이는 켜질 수 없다(이슈 본문). G1·G3은 같은 두 리졸버와 `PLAYER_TARGET_REJECT` 제거를 공유해, 한쪽만 열면 상수와 거부 문구가 반쪽으로 남는다. G2·G3의 피해자 통지·되쓰기와 G5의 와이어는 한 번의 프로토콜 증가와 한 벌의 3세션 통합 하네스로 검증한다 — 나누면 프로토콜 증가와 하네스가 두 번이다. 리뷰가 크기를 문제 삼으면 자르는 선은 "A: G1·G2·G5의 공격 주문 몫 / B: G3·G4·G5의 디버프 몫"이다 |

## 2. Goals

1. **G1 공격 주문 게이트**: CAST·아이템 경로의 공격 주문이 다른 사람을 해석하면(이름 질의는 EUC-KR 2바이트 이상) 원본 순서대로 안전지대 → 저레벨 보호 → 선악·패거리 → 매혹 거부를 거친다. 거부 문구는 원본 그대로이고, 거부되면 마나·쿨다운·아이템이 그대로다. 판정은 `checkPvpGate`에 주문 규칙표를 넘겨 한다.
2. **G2 공격 주문 실행**: 게이트를 지나면 피해자 전투상태를 재조립해 기존 실행 코어로 피해를 준다. 피해자 PRMAGI면 `piety + 유효 지능`으로 감산하고, 원장·영역 성장·적대 등록은 없다. 생존 피해자는 즉시 되쓰고, 처치면 #248의 `firePvpDeath`·`notifyPlayerDeath`로 처리한다. 성공이면 시전 쿨다운이 걸리고 +3은 없다.
3. **G3 디버프 6종 사람 대상**: 동의 게이트 없이 사람에게 건다. 혼동은 피해자 공격·시전 대기를 `now + min(9, dur)`로 덮어쓰고, 실명·공포·봉합구는 `statusEffects`에, 백치술은 경험치에 반영한다. PRMAGI면 혼동 dur 3, 공포·봉합구·이혼대법 dur/2다. 이혼대법·백치술은 사람을 먼저 찾는다. 대상 해석의 strlen 경계(몬스터 먼저 4종 3바이트)를 원본대로 둔다.
4. **G4 플레이어 매혹**: 사람에게 이혼대법이 걸리면 시전자 전투상태의 매혹 사람 목록에 피해자를(피해자 class < DM일 때만), 피해자 전투상태에 매혹 만료 시각을 기록한다. 매혹된 사람이 매혹한 사람을 근접 공격하면 한국어 문구로, 공격 주문으로 치면 영어 원문으로 거부한다. 거부되지 않은 근접 사람 공격은 대상 목록에서 공격자를 지운다.
5. **G5 와이어·클라이언트**: 공격 주문 피해자 `magic:pvpReceived`, 관찰자 `magic:pvpObserved`, 디버프 피해자 `magic:debuffReceived`를 더하고 `PROTOCOL_VERSION`을 44로 올린다(D17). 시전자 결과는 기존 `magic:cast`(hit·debuffed), 디버프 관찰은 기존 `magic:debuffObserved`를 쓴다. 클라이언트는 원본 문장으로 그린다.

## 3. Architecture

### 3.1 구성 요소와 변경 파일

| 파일 | 변경 |
|---|---|
| `combat/pvp.ts` | `PvpRules`(문구 4종·`alignmentLevelCap?`·`lowLevelGuard`·`cooldownIncrement`), `MELEE_PVP_RULES`·`SPELL_PVP_RULES`, `checkPvpGate(input, rules = MELEE_PVP_RULES)`. `PvpGateInput.defender`에 `level`을 더한다(저레벨 보호용). `PLAYER_TARGET_REJECT` 삭제 |
| `combat/charmList.ts` | `isPlayerCharmRefused(attacker, victim, now)`(공격자 `charmedUntil >= now` ∧ 피해자 `charmedPlayers`에 공격자 id), `addPlayerCharm`·`removePlayerCharm`(기존 `addCharm`·`removeCharm` 재사용) |
| `combat/playerState.ts`·`assemblePlayerCombatState.ts` | `charmedPlayers: readonly string[]`(내가 매혹한 사람 characterId), `charmedUntil: number`(0 = 매혹 아님). 둘 다 `CombatStateCarry`에 넣는다(비영속) |
| `ws/castGates.ts` | `CastTargetResult`에 `{kind:'player', characterId}`. 이름 질의는 `eucKrByteLength < 2`면 없음 |
| `ws/debuffCastGates.ts` | `DebuffTargetResult`에 `{kind:'player', characterId}`. 몬스터 먼저는 자기·`eucKrByteLength < 3` 거부, 사람 먼저가 자기를 해석하면 미연결 문구(D9) |
| `ws/spellPvpGate.ts`(신규) | `checkSpellPlayerTarget(deps, input)` — 피해자 라이브·전투상태 조회, `composeCharacterFlags(피해자, now)`로 `checkPvpGate(…, SPELL_PVP_RULES)`, 이어서 매혹 거부. 읽기만 하는 순수 단계(D6) |
| `magic/offensiveSpell.ts` | 마법저항에 사람 대상 갈래(PRMAGI, `state.piety + state.effectiveIntelligence`) |
| `magic/debuffEffects.ts` | 6 핸들러의 사람 갈래. `targetHasPrmagi`가 사람 PRMAGI도 본다. 이혼대법 레벨은 `state.level`, 백치술은 요청의 `targetExperience`(사람 대상 필수) |
| `magic/debuffPlayerEffects.ts`(신규) | `applyDebuffToPlayer(outcome, effect, {character, state, now})` — 새 Character(실명·공포·봉합구·경험치)와 전투상태 필드 대입(혼동 대기, 매혹 만료)을 순수 함수로 계산 |
| `ws/handlers/offensiveAtPlayer.ts`(신규) | 공격 주문 사람 대상 실행 — 재조립 → 실행 코어(일회용 원장, 사망 기록 클로저) → 피해자·관찰자 통지 → 되쓰기 또는 지연 사망 |
| `ws/handlers/debuffAtPlayer.ts`(신규) | 디버프 사람 대상 실행 — 재조립 → `castDebuff` → 반영 → 매혹 목록 → 피해자·관찰자 통지 → 피해자 되쓰기 |
| `ws/handlers/executeOffensiveSpell.ts`·`executeDebuffSpell.ts` | 대상 판별 유니온에 사람 갈래를 더하고 위 두 파일로 위임. 결과에 `afterResponse?: () => void`(지연 사망, D11) |
| `ws/handlers/castOffensive.ts`·`castDebuff.ts`·`itemUseCommon.ts`·`itemUseExecute.ts` | 사람 대상이면 실행 전에 `checkSpellPlayerTarget`(공격 주문만). `afterResponse`가 있으면 응답을 직접 push한 뒤 실행하고 `undefined`를 반환 |
| `ws/handlers/itemUseRead.ts`(`readScroll`)·`itemUseZap.ts`(`zapWand`) | 내부 함수 반환 타입을 `HandlerResult \| undefined`로 넓힌다(`castWithCommandSpellFail`이 처치 시 `undefined`를 반환하므로). 외부 팩토리 반환 타입은 이미 `HandlerResult \| undefined`다 |
| `ws/handlers/attack.ts` | (7') 피해자 조회 뒤·(7b) 은신 해제 전에 매혹 거부, 거부되지 않으면 피해자 목록에서 공격자 제거(D13) |
| `ws/handlers/castEvents.ts` | `CastExecution`에 `player` 갈래 — 시전자 `magic:cast hit`의 `targetName`은 피해자 이름 |
| `shared/src/protocol/pvpMagicEvents.ts`(신규)·`events.ts`·`version.ts` | 이벤트 3종, 유니온 세 줄, 44 |
| `client/src/components/describePvpMagicEvent.ts`(신규)·`describeEvent.ts`·`combatLogFilter.ts`, `client/src/transport/errorLifetime.ts` | 문구, 분기 한 줄, 두 `Record` 표 |

`liveWorldWiring.ts`·`combatCommandDeps.ts`·`pvpWiring.ts`·`playerDeathNotice.ts`·`assembleDeathSeams.ts`는 바꾸지 않는다 — 시전·아이템 의존이 `pvp`·`firePvpDeath`를 이미 싣는다.

### 3.2 공격 주문 흐름 (G1·G2)

CAST 순서(번호는 `castOffensive.ts` 단계):

| 단계 | 동작 | 실패 응답 |
|---|---|---|
| ①~⑧, 투명 해제 | 지금과 같다 | 기존 그대로 |
| 대상 해석 | 몬스터 먼저 → 사람. 사람이 미해석·자기·이름 질의 2바이트 미만이면 없음. 다른 사람이면 `player` | `error{rule_rejected}` "그런 것은 여기에 존재하지 않습니다." |
| PvP 게이트 | `checkSpellPlayerTarget` — 피해자 라이브·등록 상태 조회(없으면 internal) → `checkPvpGate(SPELL_PVP_RULES)` → 매혹 거부 | `withLead(unveil.lead, error{rule_rejected, 원문})`. 마나·쿨다운 불변 |
| 실행 | `executeOffensiveSpell` → `offensiveAtPlayer`: 시전자 등록 → `refreshCombatState(피해자)` → `castOffensiveAt`(마나 차감·spell_fail·피해·PRMAGI) | spell_fail은 기존 `magic:cast{failed}` |
| 통지 | 피해자 `magic:pvpReceived` → 관찰자 `magic:pvpObserved`(시전자·피해자 제외, `subjectIds: [피해자]`) | 송신은 격리 |
| 반영 | 생존: 피해자 `writeBackVitals` → `character:stats`(격리), 시전자 되쓰기, 쿨다운. 처치: 시전자 되쓰기·쿨다운 뒤 응답 push → `notifyPlayerDeath({…pvp, firePlayerDeath: firePvpDeath 클로저})` | 시전자 재조회 실패는 기존 internal, 피해자 사망 처리는 그와 무관하게 실행(#248 D18) |

- 실행 코어에는 `createDamageLedger()` 일회용 원장과 `{dead, room, now}`를 기록만 하는 `firePlayerDeath`를 넘긴다(#248 P5·D11). `offensiveSpell`은 사람 대상에서 원장·적대·성장을 이미 건너뛴다(`offensiveSpell.ts:227`).
- 아이템 경로는 `resolveOffensiveTarget`(itemUseCommon.ts)에서 대상이 `player`면 `checkSpellPlayerTarget`을 부르고 거부면 기존 `reject`로 끝낸다 — 부수효과(대기 기록·은신 해제·튕김·명령 단계 spell_fail·소비) 전이다(D7). 실행·통지·사망은 CAST와 같은 `offensiveAtPlayer`다. bns는 기존대로 경로가 가른다.
- 쿨다운: 성공(피해 적용)이면 기존 `stampSpellCooldown`. 게이트 거부·spell_fail·tier5 차단은 걸지 않는다.

### 3.3 디버프 흐름 (G3)

대상 해석 표(이름·id 공통, 투명 가시성은 기존 리졸버):

| 갈래 | 몬스터 먼저(혼동·실명·공포·봉합구) | 사람 먼저(이혼대법·백치술) |
|---|---|---|
| 몬스터 해석 | 지금과 같다(MUNKIL 검사) | 사람이 없을 때만, MUNKIL 무시 |
| 사람 해석 · 다른 사람 | 이름 질의 3바이트 이상이면 `player`, 미만이면 주문별 없음 문구 | `player`(strlen 검사 없음) |
| 사람 해석 · 자기 | 주문별 없음 문구 | `SPELL_NOT_WIRED_MESSAGE`(D9) |
| `none` | 미연결 문구(지금과 같다 — 자기 시전은 범위 밖) | 같음 |

실행(`debuffAtPlayer`)은 몬스터 실행과 같은 failRoll 순서(`magic/castDebuff.ts` 표)를 쓴다. 다른 점:

1. 시전자 등록 뒤 `refreshCombatState(피해자)`로 PRMAGI·레벨을 최신 문서에서 읽는다. 등록 상태가 없으면 internal(부작용 전).
2. 효과 핸들러의 사람 갈래:

| 효과 | dur·값 | PRMAGI | 반영(`applyDebuffToPlayer`) |
|---|---|---|---|
| 혼동 | CAST `intBonus + dice(2,6)`, 아이템 `dice(2,5)` | dur = 3, 아니면 max(5, dur) | 피해자 `nextAttackAt = nextCastAt = now + min(9, dur)` (덮어쓰기, D10) |
| 실명 | 없음 | 없음 | `grantBlind(INDEFINITE_UNTIL)` — 개안술(SRMBLD)·사망으로만 풀린다 |
| 공포 | `computeDebuffDur(SFEARS)` | dur/2 | `grantFear(now + dur)` |
| 봉합구 | `computeDebuffDur(SSILNC)`(CAST 3600) | dur/2 | `grantSilence(now + dur)` |
| 이혼대법 | `computeDebuffDur(SCHARM)` 굴림 뒤 `시전자 level < 피해자 level`이면 반탄 | dur/2 | 피해자 `charmedUntil = now + dur`, 피해자 class < DM이면 시전자 `charmedPlayers`에 추가 |
| 백치술 | `min(loss, 피해자 experience)` | 없음 | `experience -= loss`. 레벨은 바꾸지 않는다(원본도 즉시 강등 없음), `lower_prof`는 기존 보류(magic.md) |

3. 피해자 문서가 바뀐 효과(실명·공포·봉합구·백치술)는 재조회한 최신 문서에 반영해 `liveRegistry.register` → `refreshCombatState`(PBLIND·PFEARS·PSILNC 합성) → `markCharacterDirty` → `character:stats`(격리). 혼동·이혼대법은 등록 전투상태 필드만 대입한다.
4. 통지: 행의 `itemNotice`가 `silent`가 아니면 피해자 `magic:debuffReceived`, 관찰자 `magic:debuffObserved`(시전자·피해자 제외 — 원본 `broadcast_rom2`). 이혼대법 반탄은 시전자 `magic:cast{debuffed, resisted:true}`, 피해자 `magic:debuffReceived{resisted:true}`, 관찰자 `magic:debuffObserved{resisted:true}`다(magic8.c:748-756).
5. 투명 해제는 기존 행 값(`revealsInvisible`)대로, 대기시간은 applied일 때만 기존 `stampSpellCooldown`이다. 아이템 사전 게이트(`checkDebuffItemPreGates`)는 그대로다.

### 3.4 플레이어 매혹 (G4)

- 상태: 원본 목록은 "매혹한 사람(시전자)이 매혹당한 사람을 담는" 구조다(`add_charm_crt(대상, 시전자)`). 포트도 시전자 `charmedPlayers`에 피해자 characterId를 넣는다. 몬스터 이름 목록 `charmList`와 섞지 않는다(D12).
- 근접(`attack.ts`): (6) 쿨다운 검사 → (7) 대상 해석 → (7') 피해자 조회 뒤, (7b) 은신 해제 전에 `isPlayerCharmRefused(공격자 상태, 피해자 상태, now)`면 `error{rule_rejected, "당신은 {피해자}을(를) 너무 좋아해서 그럴수 없습니다."}` — 은신·쿨다운 불변. 아니면 피해자 `charmedPlayers`에서 공격자를 지우고(게이트 거부와 무관) 기존 흐름을 잇는다.
- 공격 주문: `checkSpellPlayerTarget`의 마지막 단계로 같은 술어를 쓰고 "You just can't bring yourself to do that."로 거부한다. 목록은 지우지 않는다(원본에 `del` 갈래가 없다).
- 만료: `charmedUntil < now`면 매혹 아님(절대 틱, `statusEffects` 관례). 만료 통지("당신의 행동이 정상적으로 되었습니다.")는 다른 상태이상 만료 통지와 함께 범위 밖이다.

### 3.5 와이어 (`packages/shared/src/protocol/pvpMagicEvents.ts`, v44)

```ts
// 공격 주문 피해자 — 보이지 않는 시전자는 null(magic:received 선례)
magic:pvpReceived   { actor: occupantRef.nullable(), spellName, damage: z.int(), died: z.boolean() }
// 공격 주문 관찰자 — 시전자·피해자 제외, 둘 중 하나라도 못 보는 관찰자 제외. 원본 방 문구에 피해량이 없다
magic:pvpObserved   { actor: occupantRef, target: occupantRef, spellName, died: z.boolean() }
// 디버프 피해자 — resisted:true는 charm만, expLoss는 drainExp ∧ ¬resisted일 때만 필수
magic:debuffReceived { actor: occupantRef.nullable(), spellName, effect: debuffEffectKindSchema,
                       resisted: z.boolean(), expLoss: z.int().min(0).optional() }
```

- 셋 다 상태 이벤트라 correlationId가 없다. 거부는 기존 `error{rule_rejected}`가 상관 키를 반향한다.
- `magic:observed`의 `player` 대상(지원 주문, killed 금지 refine)과 `magic:cast` 스키마는 바꾸지 않는다(D14). 시전자의 사람 대상 결과는 `magic:cast{hit, targetName, damage, killed}`·`{debuffed, targetName, …}`가 이미 담는다.
- `events.ts`는 import와 유니온 세 줄만 바뀐다(`pvpEvents.ts`·`fallEvents.ts` 선례).

### 3.6 통지 순서

| 수신자 | 공격 주문 생존 | 공격 주문 처치 | 디버프 |
|---|---|---|---|
| 시전자 | (`world:unveiled`) → `magic:cast hit` → `character:stats` (반환) | 같은 이벤트를 push(`killed:true`) → 피해자 퇴장 presence → `world:room` | (`world:unveiled`) → `magic:cast debuffed\|failed` → `character:stats` (반환) |
| 피해자 | `magic:pvpReceived` → `character:stats` | `magic:pvpReceived{died}` → 부활 알림 → `inventory:snapshot{death}` → `character:stats` | `magic:debuffReceived` → (문서 변경 시) `character:stats` |
| 관찰자 | `magic:pvpObserved` | `magic:pvpObserved{died}` → presence → `world:room` | `magic:debuffObserved` |

아이템 경로는 시전자 몫 뒤에 기존 소비 이벤트(`item:consumed`·소지품 델타)가 붙고, 처치면 그것까지 push한 뒤 사망 통지를 실행한다(D11). 게이트 거부는 피해자·관찰자에게 아무것도 보내지 않는다.

### 3.7 클라이언트

`magic:*`는 원본 문장으로 그리는 관례다(`describeEvent.ts` 53-72행 주석). 새 파일 `describePvpMagicEvent.ts`에 둔다(`describeEvent.ts` 709줄).

| 이벤트 | 문구(원본, 조사는 병기) |
|---|---|
| `magic:pvpReceived` | `<시전자>이(가) <주문> 주술로 당신에게 <N>만큼의 피해를 주었습니다.` (magic1.c:1249-1250), null이면 `누군가` |
| `magic:pvpObserved` | `<시전자>이(가) <주문> 주문을 <대상>에게 외웁니다.`, died면 `<시전자>이(가) <대상>을(를) 죽여버렸습니다.`를 잇는다(:1138-1139·:1259-1260) |
| `magic:debuffReceived` | effect별 대상 문구 원문(magic3.c:799, magic8.c:280·:412·:545·:764), 반탄 `<시전자>이(가) 당신에게 이혼대법을 걸으려 합니다.`(:754), 백치술은 `당신은 <N>만큼의 경험들이 생각나지 않습니다.`(magic7.c:516)를 잇는다 |

`combatLogFilter`에 세 타입을 true로, `errorLifetime`에 셋 다 false로 더한다(둘 다 `Record`라 누락이 컴파일 오류).

### 3.8 병렬 토픽 경계

- **#129**(world:room 수신자 가시성 필터): `projectRoomView`·`broadcastToObservers`를 이 토픽은 **수정하지 않고 import만** 한다(`executeOffensiveSpell.ts`의 처치 방 뷰, 관찰자 송신). #129가 시그니처를 바꾸면 나중에 병합하는 쪽이 호출부를 맞춘다. 이 토픽이 병합되면 사람 실명이 PvP로도 생겨 #129의 실명 방 뷰 게이트가 더 자주 도달한다 — 동작 충돌은 없다.
- `PROTOCOL_VERSION`·`events.ts` 유니온: 진행 중인 토픽과 충돌하면 나중에 병합하는 쪽이 한 번 더 올린다(#248 D15).
- `liveWorldWiring.ts`는 바꾸지 않는다(779줄 유지).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 공격 주문 게이트 형태 | `checkPvpGate`에 규칙표 인자(`MELEE_PVP_RULES` 기본값, `SPELL_PVP_RULES`)를 더한다. 주문 규칙: 문구 4종 원문, `level < 128` 조건 없음, 저레벨 보호 켬, 증분 0 | 이슈가 "근접과 같은 `checkPvpGate`"를 요구하지만 원본 판정이 다르다(magic1.c:1048-1077 vs command5.c:175-201). 패거리·`check_war` 구조는 같으니 한 함수에서 차이만 표로 둔다. 기본값이라 근접 호출부는 그대로다 |
| D2 공격 주문 게이트 위치 | 투명 해제·대상 해석 뒤, 마나 차감·spell_fail 앞 | 원본 :846 → :1020 → :1048 → :1086 순서 |
| D3 `return;` 갈래 | 안전지대·저레벨 보호 거부도 반환 0으로 보고 쿨다운을 걸지 않는다 | 원본은 값 없는 `return;`이라 `cast`의 `if(n)`이 미정의 값을 읽는다. 같은 함수의 다른 거부(선악)가 `return(0)`이고 마나 차감 전이라 0이 의도로 보인다 |
| D4 사람 대상 마법저항 | PRMAGI면 `dmg -= trunc(dmg*2*min(50, piety + effectiveIntelligence)/100)`, 재-clamp 없음 | magic1.c:1117-1121. 기존 "piety store 없음" 보류(`offensiveSpell.ts:208`)는 `PlayerCombatState.piety`가 생겨 근거가 사라졌다. 지능은 시전자 bns와 같은 유효값을 쓴다 |
| D5 디버프 동의 게이트 | 디버프 6종에는 안전지대·선악·패거리 판정을 두지 않는다 | 원본 여섯 함수 어디에도 없다(§1.1 표). 기존 제한(실명·봉합구 SUB_DM↑, 백치술 DM↑, 이혼대법 대련장 거부·레벨 반탄)은 그대로다. 동의 없는 디버프가 거슬리면 포트 신규 규칙이므로 별도 결정이 필요하다(§6) |
| D6 PvP 게이트 순수성 | `checkSpellPlayerTarget`은 피해자 문서로 flags를 합성해 읽기만 하고 재조립·등록은 실행 단계에서 한다 | 아이템 경로가 부수효과 전에 같은 판정을 써야 한다(D7). 재조립(등록)을 게이트에 두면 거부 갈래가 피해자 레지스트리를 바꾼다 |
| D7 아이템 경로 게이트 위치 | 아이템 경로의 PvP 게이트는 대상 해석 직후·부수효과 전, 거부면 아이템 미소비 | 기존 D13 확장(무작위 없는 how 무관 거부를 부수효과 앞으로)과 같다. 원본도 반환 0이라 소비하지 않는다 |
| D8 strlen 경계 | 공격 주문 이름 질의 `eucKrByteLength < 2`, 몬스터 먼저 디버프 `< 3`이면 사람 후보를 없음으로. 사람 먼저 2종·id 지목은 검사 없음 | 원본 magic1.c:1035, magic3.c:751, magic8.c:256·377·515. 뺐던 근거("근접과 같은 경계")가 #248에서 근접이 `< 2`를 넣어 사라졌다. 한글 한 글자(2바이트)는 디버프 사람 지목에서 거부된다 |
| D9 사람 먼저 2종의 자기 해석 | 미연결 문구("아직 쓸 수 없는 주문입니다.")로 거부, 부작용 없음 | 원본은 자기 검사가 없어 대상 분기로 자신에게 건다. 자기 대상 디버프(`none`, #230 D3)가 범위 밖이므로 같은 문구로 묶어 후속에 넘긴다 |
| D10 혼동 사람 효과 | 피해자 공격·시전 대기를 `now + min(9, dur)`로 덮어쓴다(늘리기만 하지 않는다) | magic3.c:784-789가 `ltime = now, interval = dur`로 덮어쓴다. `LT_BEFUD`는 사람에게 읽는 곳이 없어 저장하지 않는다 |
| D11 처치 시 응답 순서 | 실행기 결과에 `afterResponse`를 두고, 최외곽 핸들러가 자기 응답(아이템 소비 포함)을 먼저 push한 뒤 실행하고 `undefined`를 반환 | 반환 이벤트는 핸들러 종료 뒤 송신된다(router.ts). #248 D10과 같은 문제를 아이템 경로까지 한 방식으로 푼다 |
| D12 매혹 사람 목록 | 시전자 `charmedPlayers`(characterId)와 피해자 `charmedUntil`을 전투상태 carry로 둔다. 몬스터 `charmList`와 분리, 저장하지 않는다 | 원본 목록은 접속 단위다. 이름 키로 섞으면 동명 몬스터·사람이 충돌하고 `combatTick`의 몬스터 소비처가 사람 이름을 본다. 거부 판정에 목록이 필수라 PCHARM만 저장해도 재접속 뒤 효과가 없다 |
| D13 근접 매혹 거부 위치·문구 | 피해자 조회 뒤·은신 해제 전, "당신은 {이름}을(를) 너무 좋아해서 그럴수 없습니다.", 거부되지 않으면 피해자 목록에서 공격자 제거 | command5.c:121-128(쿨다운 검사 뒤·:130 은신 해제 앞). `%S%j`는 서버에 받침 판정이 없어 병기한다(doorGates 선례) |
| D14 와이어 | 새 이벤트 3종, `magic:cast`·`magic:observed`·`magic:debuffObserved` 불변 | `magic:observed`의 `player` 대상은 지원 주문용으로 killed를 금지한다. 넓히면 기존 refine·타입 가드·클라이언트 분기가 바뀐다. 시전자·디버프 관찰은 기존 이벤트가 같은 정보를 담는다 |
| D15 영어 문구 | "You just can't bring yourself to do that."를 그대로 싣는다 | 원문 충실(#228 D6 — 원문 띄어쓰기·마침표 보존 선례) |
| D16 `PLAYER_TARGET_REJECT` | 상수와 두 리졸버의 사용처를 지운다 | 사람 대상이 모두 열려 소비처가 없다. 남기면 죽은 문구가 된다 |
| D17 PROTOCOL_VERSION | 43 → 44 | 서버 이벤트 유니온에 세 갈래가 생긴다. 병렬 토픽 #129(room-view-visibility-filter)가 43을 먼저 쓴다(42 → 43). 병합 순서가 바뀌면 나중에 병합하는 쪽이 develop 현재값 + 1로 다시 매긴다 |
| D18 클라이언트 문구 | 원본 문장 | `magic:*` 이벤트는 원본 문장 관례다(근접 PvP의 `[전투]` 요약은 근접 전투 패널 관례라 해당하지 않는다) |

## 5. Non-goals

후속 후보는 괄호 안에 적는다.

- **몬스터 대상 `class >= DM → 피해 0`**(command5.c:264) — PvE 1종 결과가 바뀐다(후속: 전투 충실도 정리).
- **생성 선악 선택과 PCHAOS 연결** — #123이 끝냈다.
- **디버프 자기 시전**(`cmnd->num == 2`)과 사람 먼저 2종의 자기 지목(D9)(후속: "디버프 자기 시전").
- **백스탭·서클·후려치기·발차기**의 사람 대상과 그 PCHARM 판정(command7.c:413-424, command8.c:407·560·1225) — 명령 자체가 없다(E14 #206).
- **상태이상 만료 통지**("당신의 목소리를 되찾았습니다!"·"당신의 행동이 정상적으로 되었습니다." 등, player.c:538-577) — 실명·공포·봉합구도 지금 통지가 없다.
- **PCHARM 표시**(점수판 "*최면*", command4.c:62)와 DM 매혹 목록 조회.
- **백치술 `lower_prof`** — 몬스터 대상과 같은 기존 보류(magic.md).
- **몬스터의 사람 대상 디버프·주문**(MMAGIC) — 기존 PvE 경로이고 바꾸지 않는다.
- 주문별 연출 문구(magic1.c:1140-1245)·DM 투명 해제(command5.c:86, #129)·패거리 전쟁 선포.
- `packages/port`·`data/world` 변경.

## 6. Open Questions

없음. 초안에서 나온 질문은 다음과 같이 정했다.

- **디버프에 동의 게이트를 둘지** → 두지 않는다(D5). 원본에 없고, 이슈 범위도 "`type == PLAYER` 분기·PRMAGI"다. 결과로 선(¬PCHAOS)한 사람도 혼동·공포·이혼대법을 맞을 수 있다 — 실명·봉합구는 SUB_DM↑, 백치술은 DM↑ 전용이라 일반 플레이어 사이에서는 세 주문만 해당한다. 운영상 막아야 하면 포트 신규 규칙으로 별도 이슈를 연다. 리뷰에서 이 결정을 먼저 확인받는다.
- **"근접과 같은 `checkPvpGate`"를 문자 그대로 쓸지** → 같은 함수에 규칙표를 넘긴다(D1). 근접 규칙을 그대로 쓰면 문구 4종이 바뀌고 `level ≥ 128` 시전자가 선악 검사를 건너뛰며 저레벨 보호가 빠진다.
- **PCHARM을 저장할지** → 저장하지 않는다(D12). 재접속하면 원본은 PCHARM이 남지만 매혹 목록이 비어 거부가 일어나지 않는다. 관측 차이는 만료 전 재접속 뒤 상태 표시뿐인데 표시는 범위 밖이다. 기준 문서에 의도된 차이로 적는다.
- **백치술로 경험치가 레벨 기준 아래로 내려가면 강등할지** → 하지 않는다. 원본 `drain_exp`는 경험치만 깎는다.

## 7. Related Documents

- 원본 `legacy/muhan/src/magic1.c:23-115`(cast)·`:820-1265`(offensive_spell), `magic3.c:667-810`(befuddle), `magic7.c:423-526`(drain_exp), `magic8.c:182-291`(blind)·`:299-423`(fear)·`:432-556`(silence)·`:662-781`(charm), `command5.c:103-145`(attack_crt 매혹·은신), `creature.c:712-800`(charm list), `player.c:538-577`(만료), `mtype.h:377·390`, `mstruct.h:165`
- `docs/specs/combat.md`(근접 사람 대상·PvP 사망·PvP 3중), `docs/specs/magic.md`(대상 해석 표·디버프 범위 밖·매혹 목록·보마진 PvP 반감), `docs/specs/character-flags.md`, `docs/specs/name-matching.md`(strlen 경계), `docs/specs/transport-protocol.md`
- `packages/server/src/combat/pvp.ts`·`charmList.ts`·`playerState.ts`·`assemblePlayerCombatState.ts`·`statusEffects.ts`, `magic/offensiveSpell.ts`·`debuffEffects.ts`·`debuffSpells.ts`·`castDebuff.ts`·`spellDuration.ts`, `ws/castGates.ts`·`debuffCastGates.ts`·`refreshCombatState.ts`·`pvpWiring.ts`·`playerDeathNotice.ts`, `ws/handlers/attack.ts`·`attackPlayer.ts`·`castOffensive.ts`·`castDebuff.ts`·`executeOffensiveSpell.ts`·`executeDebuffSpell.ts`·`itemUseCommon.ts`·`itemUseExecute.ts`·`castEvents.ts`, `packages/shared/src/protocol/magicEvents.ts`·`pvpEvents.ts`·`events.ts`·`version.ts`, `packages/client/src/components/describeEvent.ts`·`describePvpEvent.ts`·`combatLogFilter.ts`, `packages/client/src/transport/errorLifetime.ts`
- 선행 스펙 `git show 7dbe110:docs/topics/pvp-gate-opening/spec.md` §5
- GitHub #310, #248(12-10 댓글), #257, #230, #129, #123, #206

## 8. Test Strategy

- **단위 `pvp.test.ts`**: `checkPvpGate`를 원본 두 분기의 참조 구현과 비교하는 fast-check property를 규칙표별로 둔다(PCHAOS×2·PFAMIL×2·checkWar·RNOKIL·RSUVIV·공격자 level 127/128·저레벨 경계 — 시전자 level 12/13 × 대상 level 20/21, 즉 `(lv+3)/4`가 3/4와 5/6으로 바뀌는 값). 근접 기본값 회귀(문구·+3), 주문 규칙은 증분 0·level 128 시전자도 선악 검사.
- **단위 `charmList.test.ts`**: 거부 술어 표(만료 경계 `charmedUntil = now`는 매혹, `now-1`은 아님, 목록 없음·다른 id), 추가·제거 불변성. `assemblePlayerCombatState` carry에 두 필드가 실리는지.
- **단위 리졸버**: `castGates.test.ts`·`debuffCastGates.test.ts`에 §3.3 표의 각 칸(몬스터 우선·사람 우선, 자기, ASCII 1자·한글 1자·한글 2자 질의, id 지목은 길이 무관, 투명 사람 미해석)을 판정 순서 표 테스트로 고정한다.
- **단위 효과**: `offensiveSpell.test.ts` 사람 PRMAGI 감산(piety+int 0·25·50 이상 → 0 피해, 재-clamp 없음)·원장 미누적. `debuffEffects.test.ts` 사람 갈래 6종(PRMAGI 유무 dur, 혼동 3·min 5, 이혼대법 동레벨 성공·하위 레벨 반탄과 굴림 소비 수, 백치술 경험치 상한). `debuffPlayerEffects.test.ts` 반영 표(혼동 덮어쓰기 — 기존 대기가 더 길어도 줄어듦, 실명 무기한, 매혹 class DM 피해자는 목록 미추가, 입력 불변).
- **핸들러 `cast.pvp.test.ts`**: 게이트 거부 4종 문구와 마나·쿨다운·피해자 불변, 매혹 영어 거부, 생존 응답과 피해자 `pvpReceived → stats`·관찰자 `pvpObserved`(피해자 제외, 투명 관찰자 필터), 처치 시 반환 없음·push 순서·`firePvpDeath` 1회·경험치 무손실, 시전자 재조회 실패에도 피해자 사망 처리, 성공 쿨다운·거부 무쿨다운.
- **핸들러 `castDebuff.pvp.test.ts`**: 6종 각각 피해자 반영·통지·관찰자 제외, 안전지대·선한 대상에서도 적용(D5), 이혼대법 반탄 3시점 통지, 사람 먼저의 자기 지목 미연결 문구, 피해자 미등록 internal.
- **핸들러 `attack.charm.test.ts`**: 매혹 거부(은신·쿨다운 불변, 피해자·관찰자 무통지), 만료 뒤 통과, 비거부 공격이 피해자 목록에서 공격자를 지움(PvP 게이트 거부여도).
- **아이템 경로**: `itemUseRead`·`itemUseZap` 테스트에 사람 대상 공격 주문·디버프 — 게이트 거부 시 아이템·대기 기록·은신 불변, 성공 시 소비, 처치 시 소비 이벤트가 사망 통지보다 앞.
- **통합 `pvpSpellLiveWorld.integration.test.ts`**: 세션 3개(A 시전자·B 피해자·C 관찰자, 같은 방, A·B `chaos: true`). 공격 주문 생존·RNOKIL 거부·처치(소켓별 순서 §3.6 표, B 부활 방·경험치 불변), 이혼대법 적용 뒤 B의 A 근접 거부·A 주문 거부, 공포·실명 피해자 문서·다음 pulse가 상태를 되돌리지 않음을 단언한다. 모든 송신 프레임은 `expectAllSentWireValid`로 스키마 검사.
- **프로토콜·클라이언트**: 세 스키마 테스트(strict, null actor, `expLoss` refine, `resisted` charm 한정), `PROTOCOL_VERSION`·index 테스트, `describePvpMagicEvent` 문구 테스트(§3.7 표를 기대값으로), `combatLogFilter`·`errorLifetime` 표.
- **회귀**: 기존 리졸버·핸들러 테스트의 `PLAYER_TARGET_REJECT` 기대값을 새 판정으로 바꾸고, 몬스터 대상 골든 fixture(`debuff_cast.json` 등)는 그대로 통과해야 한다.
