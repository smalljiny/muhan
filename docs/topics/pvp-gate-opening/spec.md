# PvP 게이트 개방 — 근접 공격의 선악 동의·패거리 판정 연결 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #248

> **Scope**: 근접 공격(`combat:attack`)이 사람을 지목하면 지금은 일괄 `rule_rejected`로 끊는다. 이 거부를 걷어내고 원본 `attack`·`attack_crt`의 사람 대상 분기(자기·짧은 질의 거부 → 은신·투명 해제 → 안전지대·선악 동의·패거리 판정 → 다중공격 타격 → 피해자 사망)를 원본 순서·문구대로 연결한다. 피해자 쪽 전투상태·HP 되쓰기, 원본의 PvP 전용 사망 규칙(경험치 무손실·도력 하한 회복·장비 바닥 낙하), 공격자·피해자·관찰자 세 시점의 방 통지를 함께 다룬다. 공격 주문·디버프·특수 기술의 PvP 경로는 다루지 않는다.

## 1. Overview

### 1.1 Background

#204가 성격 플래그를 명명 필드로 저장해 `composeCharacterFlags`가 PCHAOS(28)·PFAMIL(55)을 생산한다(`character/personalityFlags.ts:79-80`, `chaos === true`·`family != null`). PCHAOS를 켜는 경로도 생겼다 — 특수 물약 "성향과"(pdice 2)가 `chaos`를 토글한다(`ws/handlers/itemUseSpecialPotion.ts:85`, 원본 magic1.c:548-549). 그런데 공격 핸들러는 사람이 지목되면 `checkPvpGate`에 닿기 전에 `PLAYER_TARGET_REJECT`("아직 사람은 공격할 수 없습니다")로 끊는다(`ws/handlers/attack.ts:39-40`, `:76-79`, 헤더 `:181-185`). 그래서 `combat/pvp.ts`의 `checkPvpGate`와 `initiateAttack`의 사람 대상 분기(`combat/initiateAttack.ts:56-68`)는 프로덕션에서 한 번도 호출되지 않는다.

원본 대조(`legacy/muhan/src`, EUC-KR):

| 단계 | 원본 | 판정·문구 |
|---|---|---|
| 대상 해석 | `attack` command5.c:71-83 | 몬스터 먼저(:71), 없으면 사람(:76). 사람이 없거나 **자기 자신**이거나 질의 `strlen < 2`면 "그런건 여기 없습니다."(:79-80) |
| DM 투명 해제 | :86 | `PDMINV`면 끈다 — 몬스터 대상도 같다 |
| 매혹 거부 | `attack_crt` :121-128 | 대상이 사람이고 공격자가 `PCHARM`이며 대상의 매혹 목록에 공격자가 있으면 "당신은 %S%j 너무 좋아해서 그럴수 없습니다." |
| 은신·투명 해제 | :130-136 | `PHIDDN` 해제, `PINVIS`면 해제 문구(본인·방) |
| 쿨다운 소모 | :138-145 | `LT_ATTCK` 기본 1초(실명 6초) — 아래 게이트에 막혀도 소모 |
| 안전지대 | :175-178 | 공격자 방 `RNOKIL`(11) → "이 곳에서는 싸울 수 없습니다." |
| 선악 동의 | :180-199 | 양쪽이 모두 `PFAMIL`이 아니거나, 모두 `PFAMIL`이고 `check_war(…)`가 1이면 선악 검사: `level < 128 ∧ ¬RSUVIV`일 때 공격자 ¬PCHAOS → "당신은 선하다는걸 아세요.", 대상 ¬PCHAOS → "그 사용자는 선해서 공격할 수 없습니다." (두 검사 모두 **공격자** level) |
| 통과 | :201-204 | `interval += 3`, 대상 "%M%j 당신을 공격합니다!", 방(공격자·대상 제외 `broadcast_rom2`) "%M%j %M%j 공격합니다!" |
| 다중공격 | :207-216 | PUPDMG 무적(level>100)·초인 이상 count 증가 — 대상 종류와 무관 |
| 명중·피해 | :231-266 | `n = thaco − 대상 armor/8`(:231), 피해 산출 뒤 `if(crt->class >= DM) n = 0`(:264) → `n = MAX(1,n)`(:266) |
| 타격 문구 | :284-318, :352-353 | 치명타·무기 떨굼·피해 문구는 `broadcast_rom`(공격자만 제외 — 대상도 받음). 대상 전용 "당신은 %M에게서 %d 만큼의 피해를 입었습니다."(:317), 빗맞음 대상 "%M%j 허공을 쳤습니다."(:353) |
| 숙련·원장 | :330-339 | `crt->type != PLAYER`일 때만 — PvP는 원장·숙련 적립 없음 |
| 처치 | :341-346 | 공격자 "당신은 %M%j 죽였습니다.", 방(공격자·대상 제외) "%M%j %M%j 죽였습니다.", `die(crt, ply)` |
| `check_for_flee` | creature.c:631 | 첫 줄 `return;` — 무동작 |

`check_war`(command12.c:430-449): 어느 쪽 번호가 0이거나 `AT_WAR == 0`이면 **1**, 두 번호가 전쟁 중인 두 패거리 쌍이면 **0**이다. `AT_WAR`는 패거리 전쟁 선포(special1.c:221-242)가 켜고 문주 사망(creature.c:509-516)이 끈다. 포트에는 전쟁 선포가 없다.

`die()` PLAYER 분기의 PvP 차이(creature.c:371-526):

| 항목 | 몬스터·자기 사망 | 사람에게 사망 |
|---|---|---|
| 경험치 손실 | `att->type != PLAYER ∨ att == crt`일 때만(:378-399) | 없음 |
| 회복 | hp 풀, mp 풀(:465-466) | hp 풀, `mp = MAX(mpcur, mpmax/10)`(:461-462) |
| 장비 | 무기 바닥 temp_perm, 나머지 소지품으로 내림(:490) | 무기 바닥 temp_perm, 나머지 **바닥**(:485-487) |
| 공통 | `!RSUVIV ∧ check_war(…)`일 때만 장비 처리(:471-472), 독·질병 해제(:468-469), 부활 방 1008(:520) | 같음 |
| 처치자 | — | `!RSUVIV`면 `LT_PLYKL` 7~14일(:405-410), 아니면 `del_enm_crt`(:413) |
| 전체 방송 | "### 애석하게도 %s님이 죽었습니다."(:501) | "### 애석하게도 %s님이 %1m에게 죽었습니다."(:503), RSUVIV면 없음 |

`LT_PLYKL`은 쓰기만 있고 읽는 곳이 없다(creature.c:402-407, command6.c:861).

포트 현황:

- `initiateAttack`의 사람 대상 분기는 `checkWarResult: ctx.checkWarResult ?? false`로 게이트를 부른다(`initiateAttack.ts:61`). `checkPvpGate`는 `consentApplies = !bothInFamily || checkWarResult`(`pvp.ts:117-118`)라 매핑은 원본과 같지만, 기본값 `false`는 "두 사람이 전쟁 중인 쌍"이라는 뜻이다. 전쟁이 없는 포트에서 원본 값은 항상 1이므로, 기본값 그대로 연결하면 **양쪽이 패거리원이기만 하면 선악 동의를 건너뛰고 공격이 허용된다**. `pvp.ts:56-61` JSDoc과 `:104` 주석의 "true면 전쟁 중 교전 허용, false면 평시 보호"도 의미가 거꾸로다.
- `resolveAttack`은 `if(crt->class>=DM) n=0`을 의도적으로 뺐다(`resolveAttack.ts:37-38`). 몬스터 대상만 있던 때의 결정이다.
- 피해자 전투상태는 진입 래퍼가 라이브 엔트리와 짝으로 등록·제거한다(`liveWorldWiring.ts:525-540`·`553-554`). 세션 중 HP 권위는 전투상태 `hpCurrent`다(health-pulse 입력, `healthPulseWiring.ts` 헤더 3단계).
- 플레이어 사망 seam은 `killer?: CreatureInstance` 4인자다(`combat/playerDeathSeam.ts:21-26`). `killer`가 없으면 장비 낙하 원인을 `'player'`(자기 사망)로 본다(`assembleDeathSeams.ts:617-620`, `items/deathDrop.ts:16`·`:69-73`). 경험치 손실은 원인과 무관하게 항상 적용한다(`progression/death.ts:74-97`).
- 관찰자 공용 전송 `broadcastToObservers`는 `alsoExclude`·`subjectIds`로 대상 제외와 투명 필터를 지원한다(`ws/observerBroadcast.ts:119-`).
- `liveWorldWiring.ts`는 797줄로 800줄 상한에 닿아 있다.

### 1.2 Purpose

근접 공격의 사람 대상 경로를 원본대로 열어 #248을 닫는다. 이 PR만으로 PCHAOS 동의자끼리 실제로 싸우고, 피해자가 맞은 사실과 사망을 알고, 방 사람들이 교전을 본다.

### 1.3 Mergeable Unit Check

| Criterion | 판단 |
|---|---|
| Independently deployable | 예. 근접 공격의 사람 대상 갈래만 바뀐다. 몬스터 대상 경로와 공격 주문·디버프의 사람 거부는 그대로다 |
| Independently revertible | 예. 되돌리면 사람 지목이 다시 일괄 거부된다. 새 사망 seam·이벤트는 이 경로만 쓴다 |
| Independent of other PRs | 예. 재사용하는 `ws/playerDeathNotice.ts`의 `notifyPlayerDeath`는 #199(PR #306)로 develop에 이미 병합됐다(§3.7). 진행 중인 다른 토픽과는 `PROTOCOL_VERSION`·`events.ts` 유니온 목록만 겹칠 수 있다 |
| Coupling Rationale | 목표 1(게이트)만 열면 피해자 HP가 조용히 깎이고(통지 없음) 피해자 사망에 PvE 경험치 손실이 잘못 적용된다. 목표 2~4는 게이트를 연 순간 관측되는 결과라 나누면 중간 상태가 오동작한다 |

## 2. Goals

1. **게이트 개방**: 공격 핸들러의 사람 일괄 거부를 걷어내고, 원본 순서대로 자기·짧은 질의 거부 → 은신·투명 해제·쿨다운 소모 → `checkPvpGate`(안전지대·선악·패거리)를 거친다. 거부 문구는 원본 그대로이고, 통과하면 쿨다운 +3이 실제로 더해진다. `check_war` 값은 전쟁 미이식 포트의 원본 값(항상 1)으로 넣는다.
2. **PvP 타격**: 기존 `resolveAttack`(다중공격·명중·피해·치명타·떨굼)을 사람 대상에 그대로 쓰고, 피해자 class ≥ DM이면 base 피해를 0으로 만든 뒤 하한 1을 적용한다(command5.c:264-266). 원장·숙련 적립·적대 등록은 하지 않는다.
3. **피해자 처리**: 피해자 전투상태를 공격 직전 재조립해(현재 flags·armor) 타격 대상으로 쓰고, 생존이면 HP를 라이브 문서에 되써 마킹·통지한다. 사망이면 PvP 전용 사망 seam으로 원본 규칙(경험치 무손실, hp 풀·mp 하한 `max(mp, 최대mp/10)`, 장비 전부 바닥, RSUVIV면 장비 유지)을 적용하고 #199의 사망 통지 헬퍼로 알린다.
4. **와이어·통지**: 공격자 `combat:pvpAttacked`, 피해자 `combat:pvpReceived`, 관찰자(공격자·피해자 제외) `combat:pvpObserved`를 더하고, 클라이언트는 기존 전투 로그 관례인 `[전투]` 한 줄 요약 형식으로 그린다(§3.8 표). `PROTOCOL_VERSION`을 develop의 현재 값보다 하나 올린다.

## 3. Architecture

### 3.1 핸들러 흐름 (`ws/handlers/attack.ts` + 신규 `ws/handlers/attackPlayer.ts`)

대상 해석 결과를 판별 유니온으로 넓힌다: `{ok:true, kind:'creature', creature} | {ok:true, kind:'player', victimId} | {ok:false, reason:'not-found'|'bad-payload'}`. `'player-target'` 거부 사유와 `REJECT_MESSAGES['player-target']`은 지운다.

사람 대상 순서(번호는 기존 핸들러 단계):

| 단계 | 동작 | 실패 응답 |
|---|---|---|
| (2)~(6) | 시각·라이브·flags 합성·방·쿨다운 — 지금과 같다 | 기존 그대로 |
| (7) 대상 해석 | 몬스터 먼저, 없으면 `resolveRoomPlayer`. 사람이 해석돼도 `victimId === attackerId`이거나 질의의 EUC-KR 바이트 길이가 2 미만이면 `not-found` | `error{rule_rejected, '그런 것이 여기에 없습니다'}` — 은신·쿨다운 불변 |
| (7') 피해자 조회 | `liveRegistry.get(victimId)`·`combatRegistry.get(victimId)` 읽기만 한다 | 둘 중 하나라도 없으면 `error{internal}`(불변식 위반, 부작용 없음) |
| (7b)(7c) | 은신·투명 해제 — 지금 몬스터 경로와 같은 헬퍼·같은 위치 | — |
| (8)(9) | 공격자 전투상태 재조립·등록, 기본 쿨다운 소모 — 지금과 같다 | — |
| (9') 피해자 재조립 | `refreshCombatState(deps, victimLive, now)` — flags(PCHAOS·PFAMIL·PINVIS 등)·armor를 현재 문서로 다시 파생하고 hp·mp·쿨다운은 carry | 반환 undefined면 `error{internal}`(쿨다운은 이미 소모, 해제 선두 유지) |
| (10) 오프너 | `initiateAttack(공격자, toCombatant(피해자 상태), {…, checkWarResult: true, firePlayerDeath: 지연 기록})` | 게이트 거부 → `withLead(lead, error{rule_rejected, 게이트 문구})`. 쿨다운 기본값은 소모, +3은 없음 |
| (10') 통지·되쓰기 | §3.5 순서 | — |
| (11)(12) | 쿨다운 +3, 공격자 재조회·되쓰기 | 기존 그대로 |

- 짧은 질의 판정은 원본 `strlen(cmnd->str[1]) < 2`(command5.c:79)의 바이트 의미를 따른다. 포트에 EUC-KR 바이트 길이 헬퍼가 없으므로 순수 함수 `eucKrByteLength(query)`(코드 포인트 ≤ 0x7F는 1바이트, 그 밖은 2바이트 — KS X 1001 완성형 기준)를 `world/roomTargetResolvers.ts` 옆 이름 매칭 계층에 둔다. 한글 한 글자(2바이트)는 통과하고, 빈 문자열과 ASCII 한 글자만 거부된다.
- 자기 지목은 은신 해제보다 앞에서 끊긴다(원본 `attack`의 :79가 `attack_crt` 전). 몬스터 경로의 not-found와 같은 문구를 쓴다(#121이 정한 포트 문구, 원본 "그런건 여기 없습니다."와의 차이는 기존 기록 그대로).
- 은신 해제 위치는 기존 known divergence(attack.ts 헤더 `:161-163`, combat.md 은신 해제 (a))가 예고한 대로 PvP 게이트 앞이 된다 — 안전지대·선악 거부에도 은신·투명이 풀리고 쿨다운이 소모된다(원본 :130-145가 :175보다 앞).
- `firePlayerDeath` 지연 기록: `initiateAttack`의 사람 대상 분기는 `resolveAttack` 직후 `fireDeath`를 부르고 바로 반환한다(`initiateAttack.ts:65-67`). 핸들러는 이 자리에 `{dead, room, now}`를 기록만 하는 클로저를 넘기고, 반환 뒤 §3.5 순서로 통지한 다음 실제 사망 seam을 부른다. 사이에 다른 상태 변경이 없어 관측 동작은 즉시 실행과 같다. `combat/` 모듈의 `fireDeath` 계약(주문 공유)은 바꾸지 않는다.
- `attack.ts`(434줄)에는 대상 종류 분기만 두고, 사람 대상의 (9')~(10') 실행은 `ws/handlers/attackPlayer.ts`(신규)의 `executePlayerAttack`으로 뺀다. 공통 단계(prepare·register·finish)는 지금 함수를 export해 재사용한다.

### 3.2 게이트 입력 (`combat/pvp.ts`, `combat/initiateAttack.ts`)

- `checkPvpGate` 로직은 바꾸지 않는다. 오라클 대조 결과 매핑이 맞다.
- `checkWarResult`에는 원본 `check_war(공격자 패거리, 대상 패거리)`의 값을 넣는다. 포트에 `AT_WAR`가 없으므로(전쟁 선포 미이식) 원본 값은 항상 1이다. 이를 순수 함수 `checkWar(attackerFamilyId, defenderFamilyId, atWar = 0)`로 `pvp.ts`에 두어 command12.c:430-449를 그대로 옮기고, 핸들러는 `atWar` 없이 부른다(결과 `true`). 패거리 번호는 `family?.id ?? 0`(#199 D5와 같은 출처).
- `InitiateContext.checkWarResult` 기본값을 `false` → `true`로 바꾼다. 미지정 호출이 "전쟁 중"으로 해석돼 패거리원끼리 동의 없이 싸우는 사고를 막는다.
- `pvp.ts`의 `PvpGateInput.checkWarResult` JSDoc(`:56-61`)과 `checkPvpGate` 4) 주석(`:104`)을 원본 의미로 고친다: "1(전쟁 쌍이 아님·전쟁 없음)이면 선악 검사 적용, 0(서로 전쟁 중인 두 패거리)이면 선악 검사 생략".
- `PLAYER_TARGET_REJECT`는 남긴다 — 공격 주문(`castGates.ts:338`)·디버프(`debuffCastGates.ts:172·232·236`)가 계속 쓴다. JSDoc에서 근접 공격 언급만 뺀다.

### 3.3 PvP 타격 (`combat/resolveAttack.ts`)

- `computeStrike`의 플레이어 경로에서 `playerBaseDamage` 직후·`Math.max(1, n)` 앞에 "대상이 플레이어이고 `class >= DM`(12)이면 `n = 0`"을 넣는다(command5.c:264). 결과적으로 DM 대상 base 피해는 1이고, PALADIN 보정·치명타 배수는 그 뒤 그대로 적용된다.
- 몬스터 대상에는 넣지 않는다 — 원본은 모든 대상에 적용하지만 실데이터에 class ≥ 12 몬스터가 1종 있어 PvE 결과가 바뀐다. 후속 후보로 남긴다(§5).
- 다중공격(`multiAttackCount`, PUPDMG)·명중 임계(`hitThreshold`, 대상 `armor`)·치명타·떨굼·내구도는 대상 종류와 무관한 기존 구현을 그대로 쓴다(#249 반영본). `accumulateDamage`는 이미 몬스터 대상에만 적용된다(`resolveAttack.ts:250`) — PvP 원장 없음과 같다.

### 3.4 PvP 사망 (`ws/assembleDeathSeams.ts`, `progression/death.ts`)

- `DeathSeams`에 `firePvpDeath(dead, room, now, killerId)`를 더한다. 기존 `firePlayerDeath`의 `killer?: CreatureInstance`를 넓히지 않는다 — `killer === undefined ? 'player' : 'creature'` 같은 기존 판정이 플레이어 처치자를 조용히 몬스터 원인으로 읽게 된다.
- `firePvpDeath`는 `firePlayerDeathImpl`의 준비·확정 단계를 공유하고 세 가지만 다르다:
  1. 부활 문서: 라이브 문서에 `applyVitals(live.character, dead)`로 전투상태 hp·mp를 먼저 얹고(mp 하한 계산이 세션 권위 값을 보게), `applyPlayerDeath(…, {reviveRoom, killedBy: 'player'})`를 적용한다. `killedBy: 'player'`면 경험치 손실·하한 클램프를 건너뛰고 `mpCurrent = max(현재 mp, trunc(유효 최대 mp / 10))`, hp는 유효 최대치다. 독·질병 해제·부활 방은 같다.
  2. 장비 낙하 원인은 `'player'`(무기 바닥 temp_perm, 나머지 바닥). RSUVIV면 장비 유지 — `planDeathEquipmentDrop`이 이미 처리한다. `check_war`는 기존 결정(deathDrop.ts:12)대로 항상 참이다.
  3. `forgetEnemy`를 부르지 않는다(처치자가 몬스터가 아님). 원본 RSUVIV 갈래의 `del_enm_crt(피해자, 처치자 플레이어)`는 플레이어에게 적 목록이 없어 무동작이다. `killerId`는 로그 context에만 싣는다.
- 처치자 보상 없음: 원본 `die()` PLAYER 분기는 처치자에게 경험치·성향을 주지 않는다. `LT_PLYKL`은 읽는 곳이 없어 옮기지 않는다.
- seam은 지금처럼 아무것도 보내지 않는다(seam 헤더 D10).

### 3.5 통지 순서 (`ws/handlers/attackPlayer.ts`)

게이트 통과 뒤, 소켓별 순서:

1. **피해자** `combat:pvpReceived` — `sendToCharacter(victimId, …)`. 공격자 참조는 `actorRefFor`(투명 공격자면 null — 실제로는 (7c)에서 이미 풀린다).
2. **관찰자** `combat:pvpObserved` — `broadcastToObservers(deps, room, attackerId, {alsoExclude: [victimId], subjectIds: [victimId], killed: false, …})`. 공격자·피해자를 못 보는(투명, PDINVI 없음) 관찰자는 건너뛴다(스펙 §3.9 선례). `killed`는 항상 false다 — 사망한 방 `world:room`은 4의 헬퍼가 보낸다.
3. 생존이면 **피해자 되쓰기**: 라이브 재조회 → `applyVitals(victimLive.character, victimState)` 등록 → `markCharacterDirty` → `sendToCharacter(victimId, character:stats)`. 전투상태만 깎으면 다음 pulse가 문서로 되쓰지만, 즉시 되써야 피해자 화면과 영속 스냅샷이 맞는다.
4. 사망이면 **공격자 선송신 후 사망 통지**: 핸들러 반환은 핸들러가 끝난 뒤 송신되므로(router.ts) 반환에 두면 공격자가 피해자 퇴장·방 뷰를 처치 문구보다 먼저 받는다. 그래서 사망 갈래는 #199 D10과 같은 방식으로 모든 이벤트를 push하고 `undefined`를 반환한다. 순서와 실패 처리:
   1. (11) 쿨다운 +3.
   2. (12) 공격자 재조회 `liveRegistry.get(attackerId)`. 있으면 되쓰기·마킹하고 `sendToCharacter(attackerId, …)`로 `[...lead, combat:pvpAttacked{died:true}, character:stats]`를 보낸다. **없으면**(불변식 위반) 로그 1건을 남기고 `[...lead, error{internal}]`을 push한다 — 이 경우에도 다음 단계로 간다.
   3. `notifyPlayerDeath({…, firePlayerDeath: (d, r, n) => deps.firePvpDeath(d, r, n, attackerId)}, {characterId: victimId, state: 기록된 dead, room, now}, logError, 'pvp')`. 헬퍼가 사망 seam → 부활 이동 알림 → `inventory:snapshot{death}` → 사망한 방 `world:room`(사망자 제외 — 공격자 포함) → 피해자 `character:stats`를 순서대로 격리해 보낸다.
   - 피해자 사망 처리는 공격자 쪽 실패와 무관하게 **항상** 실행한다. 피해자 HP는 이미 1 미만이라 seam을 건너뛰면 HP 0 이하로 방에 남는다. 2의 송신·되쓰기는 각각 격리해(던져도 로그만) 3이 반드시 실행되게 한다. 피해자·관찰자 통지(1·2단계)는 공격자 재조회보다 앞이라 영향을 받지 않는다(기존 관찰자 전송 D10과 같은 원칙).
5. 생존 갈래는 기존처럼 `[...lead, combat:pvpAttacked, character:stats]`를 반환한다.

| 수신자 | 생존 | 사망 |
|---|---|---|
| 공격자 | (`world:unveiled`) → `combat:pvpAttacked` → `character:stats` (반환) | (`world:unveiled`) → `combat:pvpAttacked{died}` → `character:stats` → 피해자 퇴장 presence → `world:room` (전부 push) |
| 피해자 | `combat:pvpReceived` → `character:stats` | `combat:pvpReceived{died}` → 부활 알림 → `inventory:snapshot{death}` → `character:stats` |
| 관찰자 | `combat:pvpObserved` | `combat:pvpObserved{died}` → 피해자 퇴장 presence → `world:room` |

게이트 거부는 피해자·관찰자에게 아무것도 보내지 않는다(원본도 거부 문구는 공격자에게만). 은신·투명 해제의 `revealed`·방 몫 해제 문구는 기존 헬퍼가 그대로 보낸다.

### 3.6 와이어 (`packages/shared/src/protocol/pvpEvents.ts` 신규)

세 variant가 판정 필드 한 shape을 공유한다(`combat:attacked`·`combat:observed`와 같은 `wireAttackSchema` 원소):

```ts
const pvpJudgement = { hit, damage: z.int(), critical, died, attacks: z.array(wireAttackSchema) }

combat:pvpAttacked  { target: occupantRef, ...pvpJudgement, fumble: z.boolean() }   // 공격자 본인(반환·push)
combat:pvpReceived  { attacker: occupantRef.nullable(), ...pvpJudgement }           // 피해자
combat:pvpObserved  { attacker: occupantRef, target: occupantRef, ...pvpJudgement } // 공격자·피해자 제외 방 점유자
```

- 셋 다 상태 이벤트라 correlationId가 없다. 거부는 기존처럼 `error{rule_rejected}`가 상관 키를 반향한다.
- `wireAttackSchema`를 `events.ts`에서 export해 공유한다(드리프트 방지). `events.ts`는 import와 유니온 항목 세 줄만 바뀐다(#199 `fallEvents.ts` 선례).
- 기존 `combat:attacked`·`combat:observed`는 바꾸지 않는다 — 대상 필드를 유니온으로 넓히면 기존 소비처(클라이언트 요약·몬스터 목록 갱신·테스트)가 전부 바뀐다.
- 서버의 판정 필드 생성은 `attack.ts`의 `judgementFields`와 같은 방식으로 한 함수에서 짓는다(`toWireAttack` 재사용).

### 3.7 조립과 병렬 토픽 경계

- `ws/pvpWiring.ts`(신규) `createPvpAttackDeps(attackBase, moveBase)`가 `notifyPlayerDeath`에 필요한 의존(`liveRegistry`, `resolveRoomById = moveBase.tryMoveDeps.resolveRoom`, `sendToCharacter`, `sendToRoom`, `revival.{resolveCharacterName, resolveActorFlags, presence: {broadcastLeave, broadcastJoin}}`)을 기존 인스턴스로 묶는다(#199 `createMoveDeps`의 revival 조립과 같은 출처). `AttackHandlerDeps`에 필수 필드 `pvp: PvpAttackDeps`를 더한다.
- 호출 위치는 `ws/combatCommandDeps.ts`의 `assembleCombatCommands`다 — `moveDeps`·`deathSeams`를 이미 받는다. `createCastDeps(attackDeps)`는 spread라 영향이 없다.
- `liveWorldWiring.ts`는 바꾸지 않는다. `firePvpDeath`는 `assembleDeathSeams`가 반환 객체에 더하므로 wiring 줄이 늘지 않는다.
- **#199와의 경계**: #199(`movement-gate-climb-family`)는 PR #306으로 develop에 병합됐다(`3761fcb1`, PROTOCOL_VERSION 40). 그 토픽이 만든 `ws/playerDeathNotice.ts`·`ws/moveWiring.ts`와 함께 고친 `healthPulseWiring.ts`·`handlers/move.ts`·`observerBroadcast.ts`·`commandRegistryDeps.ts`는 이 토픽이 **수정하지 않고 import만** 한다. `combatCommandDeps.ts`(이제 `moveDeps: MoveBaseDeps`)에는 `assembleCombatCommands` 안에 한 줄 조립만 더한다. `PROTOCOL_VERSION`은 구현 시점 develop의 현재 값보다 하나 올리고, 진행 중인 다른 토픽과 충돌하면 나중에 병합하는 쪽이 한 번 더 올린다.

### 3.8 클라이언트

- **출력 형식은 세 이벤트 모두 포트의 `[전투]` 한 줄 요약 형식 하나로 통일한다.** 원본 문장(command5.c의 "%M%j 당신을 공격합니다!"·"당신은 %M에게서 %d 만큼의 피해를 입었습니다." 등)은 쓰지 않는다. 근거: 현재 `describeEvent.ts`는 전투 로그 패널(`combatLogFilter.ts`)에 들어가는 근접 전투 이벤트 `combat:attacked`·`combat:observed`·`combat:round`를 모두 `[전투] <행위자> → <대상>` + ` · ` 세그먼트로 요약한다(파일 헤더 1~22행). 원본 문장을 쓰면 같은 패널 안에서 몬스터 전투와 PvP 전투의 표기가 갈리고, 원본은 다중공격 타격마다 문장을 내지만 요약은 집계 한 줄이라 대응이 맞지 않는다. 원본 문장 대신 요약을 쓰는 것은 기존 근접 전투 이벤트와 같은 의도된 차이로 기준 문서에 적는다.
- 세그먼트 어휘는 기존 것만 쓴다. 공격자·관찰자 시점은 `combat:attacked`·`combat:observed` 규칙(결과 `피해 N`/`피해 N 치명`/`빗나감` → `무기 떨굼` → `실수`(본인만) → `처치`), 피해자 시점은 `combat:round`의 피격 어휘(`피격 N`/`피격 N 치명`/`피격 빗나감`)와 `사망`이다. 공격자가 null(투명)이면 이름 자리에 `누군가`를 쓴다(`chat:said` null 쌍 선례).

| 이벤트 | 수신자 | 형식 | 예시 |
|---|---|---|---|
| `combat:pvpAttacked` | 공격자 | `[전투] 당신 → <대상>` · 결과 · 무기 떨굼 · 실수 · 처치 | `[전투] 당신 → 홍길동 · 피해 34 치명` / `[전투] 당신 → 홍길동 · 빗나감 · 무기 떨굼 · 실수` / `[전투] 당신 → 홍길동 · 피해 12 · 처치` |
| `combat:pvpReceived` | 피해자 | `[전투] <공격자> → 당신` · 피격 결과 · 무기 떨굼 · 사망 | `[전투] 임꺽정 → 당신 · 피격 34 치명` / `[전투] 임꺽정 → 당신 · 피격 빗나감` / `[전투] 누군가 → 당신 · 피격 12 · 사망` |
| `combat:pvpObserved` | 관찰자 | `[전투] <공격자> → <대상>` · 결과 · 무기 떨굼 · 처치 | `[전투] 임꺽정 → 홍길동 · 피해 34 치명` / `[전투] 임꺽정 → 홍길동 · 피해 12 · 처치` |

- 피해자의 `무기 떨굼`은 공격자의 무기가 떨어졌다는 뜻이다(원본 `broadcast_rom` "%M이 무기를 떨어뜨렸습니다."를 피해자도 받는 것에 대응). 피해자 시점에는 `실수` 세그먼트를 두지 않는다(본인 정보가 아님, `combat:observed`와 같다).
- 세 이벤트 모두 방 상태를 고치지 않는다 — 피해자 퇴장은 뒤이어 오는 presence·`world:room`이 반영한다(D12 선례).
- `transport/errorLifetime.ts`: `combat:pvpAttacked` true(본인 조작 결과, `combat:attacked` 선례), 나머지 둘 false. `components/combatLogFilter.ts`에 세 타입을 더한다(두 표 모두 `Record`라 누락이 컴파일 오류).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | 근접 공격(`combat:attack`)의 사람 대상만 연다. 공격 주문·디버프·백스탭·후려치기 계열은 거부 유지 | 이슈 작업 3항목이 근접 경로다. 공격 주문 PvP 게이트는 원본이 다르다(magic1.c:1048-1079 — level 조건 없음, 저레벨→고레벨 차단 `(lv+3)/4<4 ∧ >5`, 문구 "이 방에선 전투가 금지되있습니다."·"미안하지만 당신은 선합니다.") — 묶으면 PR이 두 배가 된다 |
| D2 check_war 값 | `checkWar(a, b, atWar = 0)` 순수 이식, 호출은 결과 `true`. `InitiateContext` 기본값도 `true` | 포트에 전쟁 선포가 없어 원본 값이 항상 1이다. 현재 기본값 `false`는 "서로 전쟁 중"이라 패거리원끼리 동의 없이 공격된다. 함수로 두면 전쟁 이식 때 `atWar`만 주입하면 된다 |
| D3 자기·짧은 질의 | 사람 해석 뒤 `victimId === attackerId` 또는 질의 EUC-KR 바이트 < 2면 not-found, 은신·쿨다운 불변 | 원본 `attack`(command5.c:79)이 `attack_crt` 진입 전에 끊는다. name-matching.md가 이 조건을 attack 소비처 몫으로 남겨 두었다 |
| D4 해제·쿨다운 위치 | 은신·투명 해제와 기본 쿨다운 소모는 PvP 게이트 앞, +3은 통과 뒤 | 원본 :130-145 → :175-201 순서. 기존 known divergence(사람 지목 시 은신 유지)를 이 토픽에서 없앤다 |
| D5 DM 대상 피해 | 사람 대상만 `class >= DM → n = 0` 뒤 `max(1, n)` | 원본 :264-266. 몬스터에 적용하면 실데이터 1종의 PvE 결과가 바뀌어 범위 밖이다 |
| D6 피해자 전투상태 | 등록 상태가 없으면 internal, 있으면 공격 직전 `refreshCombatState`로 재조립 | 상태 등록·제거는 진입 래퍼 몫이다(refreshCombatState.ts 헤더). 재조립하지 않으면 물약으로 바꾼 PCHAOS·벗은 장비 armor가 스냅샷에 남아 게이트·명중이 옛 값을 본다 |
| D7 피해자 즉시 되쓰기 | 생존 피해자의 hp를 즉시 라이브 문서에 되쓰고 마킹·stats 통지 | 공격자 되쓰기와 같은 규칙. 다음 pulse까지 미루면 피해자 화면이 맞은 사실을 모르고, 그사이 종료되면 피해가 영속되지 않는다 |
| D8 PvP 사망 seam | 별도 `firePvpDeath(dead, room, now, killerId)`, 기존 `firePlayerDeath` 시그니처 불변 | `killer`를 유니온으로 넓히면 기존 `killer === undefined ? 'player' : 'creature'` 판정이 플레이어 처치자를 몬스터 원인으로 읽고 타입 검사도 통과한다. 분리하면 #199의 `notifyPlayerDeath`에 클로저로 꽂을 수 있어 그 파일을 고치지 않는다 |
| D9 PvP 사망 규칙 | 경험치 무손실, hp 풀, `mp = max(mp, trunc(유효 최대 mp/10))`, 장비 전부 바닥(RSUVIV면 유지), 처치자 보상·`LT_PLYKL` 없음 | creature.c:378·405-413·461-462·485-487. `LT_PLYKL`은 읽는 곳이 없다 |
| D10 사망 통지 순서 | 사망 갈래는 공격자 이벤트를 먼저 push하고 `notifyPlayerDeath`를 부른 뒤 반환 없음 | 반환 이벤트는 핸들러 종료 뒤 송신되어(router.ts) 공격자가 피해자 퇴장을 처치 문구보다 먼저 보게 된다. #199 D10과 같은 해법이다 |
| D11 사망 seam 실행 시점 | `initiateAttack`에는 기록 클로저를 넘기고, 피해자·관찰자 통지 뒤 실제 seam을 부른다 | 피해자·관찰자가 타격 결과(`died`)를 퇴장·부활 알림보다 먼저 받아야 한다. 사람 대상 분기는 `fireDeath` 직후 반환해 지연이 관측되지 않고, `combat/`의 `fireDeath` 계약(주문 공유)을 바꾸지 않는다 |
| D12 와이어 형태 | 새 variant 3개(`pvpAttacked`·`pvpReceived`·`pvpObserved`), 기존 `combat:attacked`·`combat:observed` 불변 | 기존 이벤트의 대상 필드는 몬스터 `instanceId`가 계약이다. 유니온으로 넓히면 소비처 전부가 바뀐다. 본인·피해자·관찰자를 타입으로 나누는 것은 `combat:observed` D2 선례다 |
| D13 관찰자 수신 범위 | 공격자·피해자 제외, `subjectIds`로 피해자를 못 보는 관찰자 제외 | 원본 `broadcast_rom2`(공격자·대상 제외)와 포트 투명 필터 관례(#229 §3.9). 원본 `broadcast_rom` 문장(치명타·떨굼·피해)을 피해자도 받던 부분은 피해자 전용 이벤트의 `attacks[]`가 같은 정보를 싣는다 |
| D14 조립 위치 | `ws/pvpWiring.ts` + `assembleCombatCommands` 한 줄, `liveWorldWiring.ts` 불변 | wiring이 800줄 상한에 닿았다. `assembleCombatCommands`가 이미 `moveDeps`·`deathSeams`를 받는다 |
| D15 PROTOCOL_VERSION | develop의 현재 값보다 하나 올린다 | 서버 이벤트 유니온에 세 갈래가 생긴다. 진행 중인 다른 토픽과 충돌하면 나중에 병합하는 쪽이 한 번 더 올린다 |
| D16 선행 조건 | 충족 — #199가 PR #306으로 develop에 병합됐다. 이 토픽은 develop의 `notifyPlayerDeath`를 수정 없이 재사용한다 | 같은 사망 통지 순서를 health-pulse·낙상·PvP가 한 헬퍼로 공유해야 사망 처리 순서가 갈리지 않는다 |
| D17 클라이언트 출력 형식 | 세 이벤트 모두 `[전투]` 한 줄 요약(§3.8 표). 원본 문장은 쓰지 않는다 | 전투 로그 패널의 근접 전투 이벤트(`combat:attacked`·`combat:observed`·`combat:round`)가 모두 요약 형식이다. 원본 문장을 섞으면 같은 패널에서 표기가 갈리고, 타격별 문장과 집계 한 줄이 대응하지 않는다 |
| D18 사망 갈래 실패 순서 | 공격자 재조회 실패(internal)·송신 실패와 무관하게 피해자 `notifyPlayerDeath`를 항상 실행 | 피해자 HP는 이미 1 미만이다. seam을 건너뛰면 사망 처리 없이 방에 남는다. 관찰자 전송 D10(공격자 쪽 실패가 방 갱신을 막지 않는다)과 같은 원칙이다 |

## 5. Non-goals

후속 후보는 괄호 안에 적는다.

- **공격 주문의 사람 대상**(magic1.c:1048-1084 — 저레벨 보호·다른 문구·PCHARM 영문 문구 포함)과 **아이템 경로 공격 주문**(후속: "PvP 공격 주문 개방").
- **디버프 6종의 사람 대상**(magic3/7/8.c `type == PLAYER` 분기, PRMAGI 반감, 이혼대법·백치술의 사람 우선 해석)(후속: "PvP 디버프 개방" — #248 2026-12-10 댓글).
- **백스탭·서클·후려치기·발차기의 사람 대상**(command7.c:393, command8.c:387·540·1205) — 포트에 명령 자체가 없다(E14 #206).
- **플레이어 매혹(PCHARM) 거부**(command5.c:121-128) — 사람 대상 이혼대법이 막혀 있어 PCHARM이 켜질 수 없다. 사람 대상 디버프 후속과 함께 연다.
- **DM 투명(PDMINV) 해제**(command5.c:86) — 몬스터 대상에도 해당하고 `dmInvisible`을 켜는 명령이 없다(#129).
- **몬스터 대상 `class >= DM → n = 0`**(command5.c:264) — PvE 1종 영향(후속: 전투 충실도 정리).
- **패거리 전쟁 선포·`AT_WAR`·문주 사망 패전**(special1.c:221-242, creature.c:509-516)과 패거리 가입 명령(E7 #37).
- **사망 전체 방송** "### 애석하게도 …님이 …에게 죽었습니다."(creature.c:501-505) — 전역 채널 없음(E7 #37, 기존 알려진 차이).
- **사망 숙련 하향 `profloss`**(creature.c:415-454) — PvE·PvP 공통 미이식(combat.md 기존 기록).
- **생성 인터뷰의 선/악 선택과 PCHAOS 연결** — 원본 `create_ply`는 "악"을 고르면 PCHAOS를 켠다(command1.c:302-316). 포트 인터뷰는 이 선택을 `alignment` 1|2로 저장하고(`ws/fsm/sessionFsm.ts:449-452`) `chaos`를 켜지 않는다. 기존 문서의 `alignment` 재해석·backfill이 필요해 #123(성향 스칼라 재매핑)과 함께 정한다(후속 후보: "생성 성향 선택 → chaos 매핑", #123 연계). 이 토픽 병합 뒤 PCHAOS 경로는 특수 물약 하나다.
- 지속 PvP 라운드·피해자 자동 반격 — 원본에도 없다(플레이어는 명령마다 1회 공격, `add_enm_crt`는 몬스터 분기만).
- `packages/port`·`data/world` 변경.

## 6. Open Questions

없음. 초안에서 나온 질문은 다음과 같이 정했다.

- **생성 선/악 선택 매핑을 이 토픽에 넣을지** → 넣지 않는다(§5). 저장된 `alignment` 2를 `chaos`로 옮기는 backfill은 기존 캐릭터를 본인 확인 없이 PvP 대상으로 만드는 일이라(`character-flags.md` `setChaos` 주의) 성향 체계(#123)와 함께 결정해야 한다. 이 토픽의 기본값은 "PCHAOS는 물약으로만 켜진다"이다.
- **피해자 전용 이벤트에 원본의 3인칭 피해 문장(`broadcast_rom`)까지 따로 실을지** → 싣지 않는다. 피해자 이벤트의 `attacks[]`가 치명타·떨굼·피해량을 모두 담고, 클라이언트는 §3.8 표의 피해자 요약 한 줄(`[전투] <공격자> → 당신 · 피격 N …`)로 그린다. 원본은 피해자가 3인칭·2인칭 문장을 모두 받는데, 이를 요약 한 줄로 대신하는 것은 의도된 차이로 기준 문서에 적는다.
- **관찰자 통지를 빗맞음에도 보낼지** → 보낸다. 원본 `broadcast_rom2` "공격합니다!"는 게이트 통과마다 나가고(:203), 포트 `combat:observed` D4도 빗맞음을 보낸다.
- **PvP 쿨다운 +3이 피해자 쪽 쿨다운에도 영향을 주는지** → 주지 않는다. 원본 :201은 공격자 `LT_ATTCK`만 바꾼다.

## 7. Related Documents

- 원본 `legacy/muhan/src/command5.c:36-93`(attack)·`:103-357`(attack_crt), `creature.c:262-528`(die)·`:624-658`(check_for_flee)·`:721-800`(charm list), `command12.c:430-461`(check_war), `magic1.c:540-600`(특수 물약)·`:1048-1084`(공격 주문 PvP), `command1.c:302-316`(생성 성향), `mtype.h:105·172·312·337·355·373·390·400`
- `docs/specs/combat.md`(개시 게이트·은신 해제 known divergence·사망 seam), `docs/specs/character-flags.md`(PCHAOS·PFAMIL 명명 필드, `setChaos` 주의), `docs/specs/items-equipment.md`(플레이어 사망 장비 처리), `docs/specs/name-matching.md`(자기 제외·strlen 경계), `docs/specs/magic.md`(PvP 거부 경로), `docs/specs/transport-protocol.md`
- `packages/server/src/ws/handlers/attack.ts`·`combatHandlerDeps.ts`, `combat/pvp.ts`·`initiateAttack.ts`·`resolveAttack.ts`·`combatant.ts`·`playerDeathSeam.ts`, `ws/assembleDeathSeams.ts`, `progression/death.ts`, `items/deathDrop.ts`, `ws/refreshCombatState.ts`·`observerBroadcast.ts`·`combatCommandDeps.ts`·`liveWorldWiring.ts`, `character/personalityFlags.ts`, `ws/handlers/itemUseSpecialPotion.ts`, `packages/shared/src/protocol/events.ts`·`version.ts`, `packages/client/src/components/describeEvent.ts`·`combatLogFilter.ts`, `packages/client/src/transport/errorLifetime.ts`
- #199(PR #306)로 develop에 병합된 `ws/playerDeathNotice.ts`(`notifyPlayerDeath`)·`ws/moveWiring.ts`
- GitHub #248, #204, #186, #199, #123, #257, #129, #37

## 8. Test Strategy

- **단위 `pvp.test.ts`**: `checkWar` 표(번호 0, `atWar` 0, 전쟁 쌍 양방향, 비전쟁 쌍)를 command12.c와 대조한다. `checkPvpGate`를 원본 분기의 참조 구현과 비교하는 fast-check property(PCHAOS×2·PFAMIL×2·level 경계 127/128·RNOKIL·RSUVIV·checkWar)로 고정한다. 기본값 변경으로 "양쪽 패거리원 + 미지정 → 선악 검사 적용"을 단언한다.
- **단위 `initiateAttack.test.ts`**: 사람 대상 통과 시 `cooldownIncrement` 3, 거부 시 `resolveAttack` 미호출, 사망 시 `firePlayerDeath` 1회, 적대 미등록.
- **단위 `resolveAttack.test.ts`**: 사람 대상 class 12에서 base 0 → 1(치명타 배수 적용), class 11은 불변, 몬스터 대상 class 12는 불변. PvP 원장 미누적.
- **단위 `death.test.ts`**: `killedBy: 'player'`면 경험치 불변·hp 유효 최대·mp `max(현재, trunc(최대/10))` 경계(현재가 더 큰 경우·작은 경우)·독질병 해제. 기본 경로 회귀.
- **단위 `assembleDeathSeams` (PvP)**: `firePvpDeath`가 전투상태 mp를 쓰는지, 장비 전부 바닥(무기만 temp_perm), RSUVIV면 장비 유지, `forgetEnemy` 미호출(같은 방 몬스터의 적 목록 유지), 부활 방·레지스트리 등록·마킹 1회.
- **핸들러 `attack.pvp.test.ts`**: 자기 지목·ASCII 한 글자 질의 → not-found(은신 유지·쿨다운 불변), 한글 한 글자는 통과, 피해자 미등록 → internal, 안전지대·공격자 선·대상 선 거부 문구와 은신·투명 해제·기본 쿨다운 소모, RSUVIV에서 선악 생략, 통과 시 +3, 생존 응답 `[(unveiled), pvpAttacked, stats]`과 피해자 `pvpReceived → stats`·관찰자 `pvpObserved`, 피해자 문서·마킹 동기화(다음 pulse가 피해를 되돌리지 않음), 사망 갈래 반환 없음, 사망 갈래에서 공격자 재조회 실패 시 `[lead, error{internal}]` push 뒤에도 피해자 사망 seam·통지가 실행됨.
- **통합 `pvpLiveWorld.integration.test.ts`**: 세션 3개(A 공격자·B 피해자·C 관찰자, 같은 방). A·B에 `chaos: true`. 통과·거부(RNOKIL 방)·처치를 검증하고, 처치는 소켓별 순서 — A `pvpAttacked{died} → stats → presence → world:room`, B `pvpReceived{died} → 부활 알림 → inventory:snapshot{death} → stats`, C `pvpObserved{died} → presence → world:room` — 와 B의 부활 방·경험치 불변·장비 바닥 이동을 단언한다. 모든 송신 프레임이 와이어 스키마를 통과하는지 `expectAllSentWireValid`로 확인한다. 투명 관찰자 필터 1케이스.
- **프로토콜·클라이언트**: 세 이벤트 스키마 테스트(strict, `attacker` null 허용은 `pvpReceived`만), `PROTOCOL_VERSION`·index 테스트 갱신, `describeEvent` 문구 테스트(§3.8 표의 예시를 그대로 기대값으로 — 세 시점·치명·처치/사망·빗맞음·떨굼·실수·공격자 null `누군가`), `errorLifetime`·`combatLogFilter` 표 갱신.
- **회귀**: 기존 `attack.test.ts`의 사람 지목 거부 케이스를 PvP 기대값으로 바꾸고, 공격 주문·디버프의 `PLAYER_TARGET_REJECT` 테스트는 그대로 통과해야 한다.
