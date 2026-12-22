# 몬스터 대화 주문 행동 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #401 (Closes #401 · Refs #347 · Refs #206)

> **Scope**: 원본 `talk_action` case 3(주문, command8.c:928-968)을 옮긴다. 키워드 응답 뒤 몬스터가 대화한 플레이어에게 주문을 거는 행동이다. 몬스터를 시전자로 세워 기존 순수 주문 코어(`castSupport`·`castBuff`·`castDebuff`·`castOffensiveAt`)와 대상 반영기를 다시 쓰고, 결과는 기존 대화 이벤트(`talk:replied`·`talk:observed`)의 행동 variant로 보낸다. 새 이벤트 타입은 없다. 같은 토픽에서 #399 리뷰 LOW 두 건(talk.ts 플래그 재합성, 입력란 property 테스트의 거부 문구 집합)을 정리한다. 프로토콜은 74(develop + 1, 앞선 병합이 있으면 다시 매김)다.

## 1. Overview

### 1.1 Background

#### 1.1.1 지금 상태

- 대화(`talk:ask`, monster-keyword-talk, PROTOCOL 71)는 61개 한국어 대화 파일을 이식했고 응답·공격·사회 행동·주기까지 실행한다. 주문(`CAST`) 행동은 D3에 따라 응답 줄까지만 보내고 행동은 하지 않는다(`packages/server/src/ws/handlers/talk.ts:160` `case 'cast': // 주문 행동은 후속 토픽 몫이다(D3).` → `NO_ACTION`).
- 주문 계층(`packages/server/src/magic/`, `docs/specs/magic.md`)의 플레이어 경로는 시전자가 플레이어다. 몬스터가 시전자인 경로는 전투 AI의 `crtSpell`(MMAGIC, 공격 주문 + 자기 치유 3종)뿐이다.
- `Caster` 추상(`magic/caster.ts` `toCaster(CreatureInstance | PlayerCombatState)`)은 이미 몬스터를 받는다. `mpCurrent` 쓰기는 `creature.mpcur`로 write-through된다. 지원·버프·디버프 코어는 `Caster`만 보고 시전자가 플레이어인지 보지 않는다.
- 대화 이벤트의 행위자 action union(`packages/shared/src/protocol/talkEvents.ts:43` `talkActorActionSchema`)은 `attack | social | given | giveRefused`, 관찰 union(:58 `talkSeenActionSchema`)은 `attack | social | given`이다.
- 몬스터 MP는 이미 재생된다(`world/autonomic.ts:94-98`, 원본 update.c:264-276 `mpmax/6`).

#### 1.1.2 원본 판정 — `talk_action` case 3 (command8.c:928-968)

| 줄 | 동작 |
|---|---|
| 930 | `n = crt_ptr->mpcur` — 시전 전 MP를 기억한다 |
| 931-936 | 명령 구조체를 만든다: `str[0]="주문"`, `str[1]=주문 이름`, `str[2]=플레이어 이름`, `num=3` → 모든 주문 함수가 "다른 대상" 갈래로 간다 |
| 938-946 | `spllist`를 이름으로 찾는다(`splstr` 비교) |
| 947-948 | 못 찾으면 아무것도 하지 않는다(사과도 없다) |
| 949 | `fn = spllist[splno].splfn` |
| 950-955 | `fn == offensive_spell`이면 `ospell`에서 같은 `splno` 행을 찾아 `offensive_spell(crt, &cm, CAST, 이름, &ospell[i])`. **적대 검사를 하지 않는다** |
| 956-959 | 그 밖에 `is_enm_crt(플레이어 이름, crt)`면 "`%M%j 당신에게 어떤 주문을 거는것을 거부했습니다.`"를 플레이어에게만 보내고 끝(MP 비교 없음) |
| 960-961 | 그 밖에 `(*fn)(crt, &cm, CAST)` |
| 964-967 | `spllist[i].splno != SRESTO && crt->mpcur == n`이면 "`%M%j 지금은 당신에게 주문을 걸어줄 수 없다고 사과합니다.`"를 플레이어에게만 보낸다 |

**원본 버그(재현 대상, D7)**: 공격 갈래에서 `i`는 950-952 루프 뒤 `ospell` 인덱스로 끝난다. 964행은 그 `i`로 `spllist[i]`를 읽는다. `spllist` 인덱스는 56행 모두 `splno`와 같으므로(global.c:576-632) 검사 대상은 "`ospell` 인덱스와 같은 번호의 주문"이 된다. `ospell[8]`이 권풍술(SSHOCK)이고 `spllist[8]`이 도력반(SRESTO)이라, **권풍술은 MP가 그대로여도 사과하지 않는다**. 사과 면제 집합은 실제로 {도력반(비공격, 실데이터에 없음), 권풍술(공격)}이다.

#### 1.1.3 몬스터가 시전자일 때 주문 함수가 하는 일

몬스터의 `fd`는 -1이다. 주문 함수가 시전자에게 쓰는 `print(fd, …)` 줄은 모두 보이지 않는다. 보이는 것은 대상 플레이어에게 쓰는 줄과 방 방송뿐이다. `broadcast_rom(-1, …)`은 대화한 플레이어를 포함하고, `broadcast_rom2(-1, 대상 fd, …)`는 대상을 뺀다.

| 주문 함수 (원본) | MP | 몬스터 시전자에게 실제로 걸리는 게이트 | 대상 탐색 | 결과 |
|---|---|---|---|---|
| `offensive_spell` (magic1.c:820-1265) | `osp->mp` | MP(:1083 부족이면 차감 없이 0), 습득(`S_ISSET`), `spell_fail`(:1089, 클래스 무관), 마법사 전용 4종(동설주·파천풍·지옥패·태양안: `class != MAGE && < INVINCIBLE`이면 **MP 차감 뒤** 0) | `find_crt(first_mon, 이름)` 먼저(:1026), 다음 `first_ply`(이름 2바이트 미만이면 실패) | 피해 `hpcur -= dmg`, 대상 "`%M이 %s 주술로 당신에게 %d만큼의 피해를 주었습니다.`"(:1250), 방 "`%M이 %s 주문을 %M에게 외웁니다.`", 사망이면 `die(플레이어, 몬스터)`(:1261). 시전자 PINVIS(= 몬스터 MINVIS 비트 2)를 풀고 "`%M이 모습이 나타납니다.`" 방송(:846). PvP 검사·RNOKIL 검사는 시전자가 PLAYER일 때만이라 건너뛴다. 플레이어 대상에는 적대·진영 처리 없음 |
| `vigor` 회복 (magic2.c:22) | 2 | 클래스 CLERIC·PALADIN·≥INVINCIBLE, 습득, BARBARIAN·FIGHTER면 `spell_fail` | `first_ply` → `first_mon` | 대상 HP 회복 |
| `curepoison` 해독 (magic2.c:176) | 6 | 클래스 게이트 없음, 습득, `spell_fail`(모든 클래스, 실패해도 MP 6 차감) | `first_ply` | PPOISN 해제 |
| `light` 발광 (magic2.c:284) | 5 | 습득, `spell_fail` | 대상 무시(시전자 자신) | 시전자에 PLIGHT(17) 설정 — 몬스터에서는 같은 번호의 **MMAGIC**. 방 전체(대화한 플레이어 포함)에 "`%M이 한쪽 손에 발광 주문을 걸었습니다…`" |
| `protection` 수호진 (magic2.c:336), `bless` 성현진 (magic3.c:20) | 10 | 습득, `spell_fail` | `first_ply` | 대상 버프, 지속은 시전자의 int·class로 계산 |
| `mend` 원기회복 (magic2.c:463) | 4 | 습득, BARBARIAN·FIGHTER·ASSASSIN만 `spell_fail`(실패해도 MP 4 차감) | `first_ply` → `first_mon` | 대상 HP 회복 |
| `rm_disease` 치료 (magic7.c:532) | 12 | 클래스 CLERIC·≥INVINCIBLE | `first_ply` | — (실데이터 시전자는 항상 거부) |
| `rm_blind` 개안술 (magic8.c:80) | 12 | 클래스 CLERIC·PALADIN·≥INVINCIBLE | `first_ply` | — (항상 거부) |
| `befuddle` 혼동 (magic3.c:667) | 10 | 습득, 시전자 PINVIS 해제, `spell_fail` | `first_mon` 먼저, 다음 `first_ply`(이름 3바이트 미만 거부) | 플레이어 LT_ATTCK·LT_SPELL = min(9, dur). 적대 없음 |
| `blind` 실명 (magic8.c:182) | 15 | **`class < SUB_DM`이면 거부**(실데이터 시전자 전원) | — | 항상 거부 → 사과 |
| `fear` 공포 (magic8.c:299) | 15 | 습득, **MP를 `spell_fail` 전에 차감**(:330→:337) | `first_mon` 먼저, 이름 3바이트 미만 거부(:377) | PFEARS + LT_FEARS |
| `teleport` 축지법 (magic4.c:262) | 20 | 습득, `spell_fail`, 대상 PRMAGI 저항 | `first_ply` | 시전자 레벨대 무작위 방(RNOTEL 제외)으로 대상 이동 |
| `remove_curse` 저주해소 (magic6.c:216) | 18 | 습득 | `first_ply` | 장착 아이템 OCURSE 해제 + PFEARS 해제 |
| 버프 12종(은둔법 magic3.c:407 외) | 표대로 | 습득, `spell_fail`(선악감지 제외). 은둔법 전투 중 검사는 `is_enm_crt(시전자 이름, 방 몬스터)`라 몬스터 시전자는 사실상 거짓 | `first_ply` | 대상 버프 |

`spell_fail`(magic8.c:791-897)은 class 0(ZONEMAKER)·≥INVINCIBLE이면 실패하지 않는다. ASSASSIN(문주)은 실패 확률이 100을 넘어 실패하지 않지만 굴림은 소비한다. `spell_fail`에 실패하면 MP가 이미 줄었으므로 사과도 보이는 줄도 없다.

#### 1.1.4 데이터 측정 (`data/talk/talk.json`, scratchpad `cast.mjs`·`classify.mjs`·`mons.mjs`)

CAST 행동 54건, 서로 다른 주문 31종. 파일별: 문주-99 23, 타이-5 22, 아미타불-25 4, 떠돌이_검객-60 2, 묘봉-71 2, 포도대장-70 1.

| 시전 몬스터 | 템플릿 / 배치 | class | lvl | mp | 습득 | 주요 플래그 |
|---|---|---|---|---|---|---|
| 아미타불 | 302 / 방 1008 치료소(RNOKIL) | 0 | 25 | 9999 | 0-55 | MUNKIL |
| 떠돌이 검객 | 457 / 방 542·598 | 0 | 60 | 100 | {0, 13 뇌전, 25 권풍술} | MMAGIC, **MINVIS**, MDINVI 없음 |
| 포도대장 | 460 / 방 617 | 7 RANGER | 70 | 100 | {36, 40 태양안} | MDINVI |
| 묘봉 | 488 / 방 604 | 0 | 71 | 200 | {33 화풍술, 34, 38 파천풍, 39} | MDINVI |
| 타이 | 506 / 방 1057(방 내장 mp 9898) | 0 | 5 | 9999 | 0-55 | MDINVI, MUNKIL |
| 문주 | 611 / **배치 없음** | 1 ASSASSIN | 99 | 200 | 0-55 | MMAGIC |

여섯 모두 MBLNDR(45)·MTLKAG가 없다. 실데이터 시전자는 모두 각자 쓰는 주문을 습득하고 있어 습득 게이트로 막히는 경우는 없다.

| 결과 분류 | 주문 (건수) | 54건 | 배치 몬스터만(문주 제외 31건) |
|---|---|---|---|
| 공격 명중 | 지동술(2), 권풍술(1), 뇌전(1), 화풍술(1) | 5 | 4 |
| 공격 마법사 전용(무출력, MP만 소비) | 동설주(2), 파천풍(1), 태양안(1) | 4 | 3 |
| 직업 게이트 사과 | 회복(1), 치료(1), 개안술(3), 실명(2) | 7 | 5 |
| 지원 성공 | 해독(1), 원기회복(1) | 2 | 1 |
| 버프(대상 플레이어) | 버프 13종 × 2 | 26 | 13 |
| 발광(시전자 자신) | 발광(2) | 2 | 1 |
| 디버프 | 혼동(2), 공포(2) | 4 | 2 |
| 미이식 주문 | 축지법(2), 저주해소(2) | 4 | 2 |

버프 14종은 포트 버프 표(`BUFF_CAST_RULES`)의 14종 전부(발광 포함)다. 지원 5종(회복·원기회복·해독·치료·개안술)은 `SUPPORT_SPELLS`, 디버프 3종(혼동·실명·공포)은 `DEBUFF_CAST_RULES`, 공격 7종은 `OSPELL_GRID`에 있다. 축지법·저주해소는 플레이어 시전도 미이식이다(`docs/specs/items-equipment.md:128` 미이식 8종).

### 1.2 Purpose

키워드 응답 뒤 몬스터의 주문 행동을 원본 판정 순서 그대로 실행한다. 실데이터 54건이 원본과 같은 결과(효과·사과·거부·무출력)를 내게 하고, 대상 플레이어·관찰자가 원본과 같은 줄을 보게 한다. 시전자 추상을 새로 만들지 않고 기존 코어를 몬스터 `Caster`로 다시 쓴다.

### 1.3 Mergeable Unit Check

- 한 PR로 병합 가능하다. 서버 계획 모듈·실행기 2개, 와이어 variant 추가(talkEvents.ts 한 파일), 클라이언트 문구 모듈 1개, 기준 문서 절 1개, LOW 2건이다.
- 새 이벤트 타입·명령 타입·라우터 등록이 없다. 동결 파일(§3.9)을 건드리지 않는다.
- 미이식 2종(축지법·저주해소)은 응답 줄까지만 두고 후속 이슈로 넘겨도 나머지 52건이 완결된다. 플레이어 쪽도 미이식이라 이 토픽에서 먼저 만들 이유가 없다(D5).

## 2. Goals

1. 대화 행동 `CAST`가 원본 case 3 순서대로 실행된다: 주문 이름 조회 → 공격/비공격 분기 → 비공격의 적대 거부 → 주문 실행 → MP 비교 사과(권풍술 면제 포함).
2. 실데이터 31종 중 29종(미이식 2종 제외)이 원본과 같은 게이트 순서·MP 차감·효과를 낸다. 결과 분류 집계가 §1.1.4 표와 일치한다(실데이터 전수 테스트).
3. 대상 플레이어는 효과 줄·거부 줄·사과 줄을, 관찰자는 원본 방송에 대응하는 줄을 본다. 몬스터 시전자에게만 가는 원본 줄은 보내지 않는다.
4. 대상 플레이어의 HP·버프·상태 변경은 기존 반영기로 라이브 상태·전투 상태·저장 표시에 반영되고 `character:stats`가 필요한 경우 나간다. 공격 주문 사망은 몬스터 처치와 같은 사망 경로를 탄다.
5. 새 이벤트 타입 없이 `talk:replied`·`talk:observed`의 action variant만 늘린다. `events.ts`(794줄)를 건드리지 않는다.
6. LOW 1: `talk.ts`가 은신 해제 뒤 P-flag를 다시 합성한다. LOW 2: `interpretCommandLine.property.test.ts`의 허용 거부 문구 집합이 입력란의 모든 지역 거부 문구를 덮는다.
7. `docs/specs/monster-talk.md`에 주문 절을 더하고 D3 "범위 밖" 줄을 갱신한다.

## 3. Architecture

### 3.1 흐름

```
talk(handler) → judgeTalk → outcome.action.kind === 'cast'
  → planTalkCast(pure)            주문 조회·분기·적대 거부·게이트·대상 가시성·사과 규칙
  → executeTalkCast(ws)           코어 호출(몬스터 Caster) → 대상 반영 → 통지 → (사망) 사망 경로
  → talk:replied{action: cast…}   대화한 플레이어
  → talk:observed{action: cast…}  방의 다른 플레이어(원본 방송 대상만)
```

### 3.2 몬스터 시전자 (D1)

- 시전자는 `toCaster(creature)`다. `mpCurrent` 차감은 `creature.mpcur`에 바로 쓰인다(전투 AI와 같은 라이브 가변 예외).
- 사과 판정은 원본처럼 시전 전 `creature.mpcur`를 기억하고 실행 뒤 비교한다. 경로별로 "MP를 썼는가"를 따로 계산하지 않는다. 원본의 MP 차감 위치(게이트 전·후, `spell_fail` 전·후)는 각 코어가 이미 원본 순서로 갖고 있다.
- 게이트는 포트 표(`SUPPORT_SPELLS.gateOrder/allowedClasses/failClasses`, `DEBUFF_CAST_RULES.gateOrder/minClass`, `BUFF_CAST_RULES`, 공격 `evaluateGate`)를 그대로 평가한다. 몬스터 `Caster.class`가 들어가면 원본 클래스 게이트(회복·치료·개안술·실명)가 그대로 걸린다. 게이트에 막히면 MP가 그대로이므로 사과가 나간다.
- 거부 문구(게이트 문구·`notFound` 문구)는 시전자에게 가는 줄이라 보내지 않는다(원본 fd -1).

### 3.3 주문 갈래 (D2)

| 갈래 | 코어 | 대상 반영 | 비고 |
|---|---|---|---|
| 공격 7종 | `castOffensiveAt(toCaster(creature), creature.instanceId, toCombatant(피해자 전투 상태), spellNo, osp, castContextOf(ctx,'cast'))` | `refreshCombatState` → 결과 HP를 `writeBackVitals`(`character:stats`) / 사망이면 `firePlayerDeath(dead, room, now, creature)` + `notifyPlayerDeath` | `offensiveAtPlayer.ts`의 피해자 쪽 순서를 따른다. 원장은 일회용. 적대 추가 없음(원본 플레이어 대상 무적대) |
| 지원 5종 | `castSupport(caster, pietyBonus, spell, ctx, selfCast=false)` | `applySupportEffect(deps, targetId, effect, now, creature.instanceId)` — 대상 ≠ 시전자라 마킹 + `character:stats` | |
| 버프 13종 | `castBuff(caster, rule, target.character, {now, delivery:'cast', room, rng, inCombat:false})` | `applyBuffEffect(deps, targetId, next, now, creature.instanceId)`. 은둔법이면 `presence.broadcastVisibility(… 'concealed' …)`(executeBuffSpell 선례) | 은둔법 전투 중 거부는 몬스터 시전자에게 사실상 걸리지 않으므로 `inCombat:false` 고정(원본 `is_enm_crt(시전자 이름, …)`) |
| 발광 | `castBuff`의 selfOnly 경로로 MP·`spell_fail`만 소비 | 몬스터에 아무것도 쓰지 않는다(D10) | 방 전체 통지 |
| 디버프 혼동·공포 | `castDebuff(caster, rule, toCombatant(피해자), {rng, delivery:'cast'})` | `applyDebuffToPlayer`(`magic/debuffPlayerEffects.ts`)와 `debuffAtPlayer.ts`의 피해자 되쓰기 순서 | 혼동의 시전자 PINVIS 해제는 몬스터 MINVIS 해제라 재현하지 않는다(D9) |
| 실명 | 게이트(`minClass: SUB_DM`)에서 거부 | — | 항상 사과 |
| 미이식 2종 | 실행하지 않는다 | — | 행동 없음(사과도 없음), 디버그 로그(D5) |

`debuffAtPlayer.ts`의 피해자 되쓰기가 export되지 않았으면 동작을 바꾸지 않는 범위에서 export만 한다(파일 330줄, 상한 여유 있음).

### 3.4 대상 탐색과 가시성 (D4)

- 대상은 항상 대화한 플레이어다. 원본의 공격·혼동·공포·실명이 몬스터 목록을 먼저 이름으로 찾는 동작(같은 이름 몬스터가 있으면 그 몬스터가 맞는다)은 재현하지 않는다. 사회 행동 선례(monster-keyword-talk)와 같다.
- 몬스터가 플레이어를 못 보면(`canCreatureSee`: 운영진 투명 PDMINV, 또는 PINVIS인데 몬스터 MDINVI 없음) 대상 없음 → MP 그대로 → 사과(권풍술은 무출력). `talkActions.ts`의 `canCreatureSee`를 export해 같이 쓴다.
- 이름 길이 거부(공격 2바이트 미만, 혼동·공포 3바이트 미만, EUC-KR 기준)는 재현한다. 한글 한 글자 이름(2바이트)은 혼동·공포에서 대상 없음 → 사과다. 바이트 길이는 기존 EUC-KR 길이 헬퍼로 잰다(계획 단계에서 헬퍼 위치 확정).
- 원본 모든 사용 주문에서 대상 탐색은 MP 차감보다 앞선다(공격 :1026 → :1087, 공포 :311 검사 → :330 차감 전 탐색). 실행기도 탐색 실패를 코어 호출 전에 판정한다.

### 3.5 적대 거부 (D3)

비공격 갈래에서 `creature.enemies`에 대화한 플레이어 id가 있으면 `castRefused`를 대화한 플레이어에게만 보내고 끝낸다(사과 비교 없음). 공격 갈래는 이 검사를 하지 않는다(원본 950-955).

### 3.6 와이어 (D6, PROTOCOL 74)

`packages/shared/src/protocol/talkEvents.ts`만 바꾼다.

`talkActorActionSchema`(대화한 플레이어)에 추가:

| variant | 필드 | 원본 |
|---|---|---|
| `castRefused` | — | 957-958 |
| `castApology` | — | 964-967 |
| `cast` | `spellName`, `result` | 각 주문 함수의 대상 줄 |

`result` 판별 union:

| kind | 필드 | 출처 스키마 |
|---|---|---|
| `support` | `effect` | `supportEffectSchema`(magicEvents.ts) |
| `buff` | `effect` | `buffEffectKindSchema` |
| `light` | — | 방 전체 줄 |
| `debuff` | `effect: 'befuddle' \| 'fear'` | `debuffEffectKindSchema`의 부분 |
| `offensive` | `damage`(int ≥ 0), `died`(boolean) | |

`talkSeenActionSchema`(관찰자)에 `cast{spellName, result}`를 추가한다. 관찰자 `result`는 효과 수치를 싣지 않는다: `support | buff{effect} | light | debuff{effect} | offensive{died}`. 관찰자 목록은 원본 방송 대상과 같다 — 대상 플레이어 제외 방송(`broadcast_rom2`)은 대화한 플레이어를 빼고, 발광(`broadcast_rom`)만 대화한 플레이어도 `talk:replied` 쪽에서 같은 줄을 본다.

- 거부·사과·무출력(마법사 전용·`spell_fail` 실패·미이식)은 관찰자에게 아무것도 보내지 않는다.
- variant가 늘어 구버전 클라이언트가 거부하므로 `PROTOCOL_VERSION`을 올린다. 기준은 병합 직전 develop + 1이다. 지금 develop은 73(#400 투표 병합)이므로 이 토픽은 74로 둔다. 늦게 병합되는 쪽이 다시 매긴다.
- 방 사망 줄(`… 죽여버렸습니다`)은 클라이언트가 `died` 필드로 그린다. 전 서버 사망 공지(`chat:notice`)·부활 이동·사망 인벤·사망 방 `world:room`·`character:stats`는 기존 플레이어 사망 통지(`notifyPlayerDeath`)가 보낸다. `died`는 문구 선택에도 쓴다.

### 3.7 클라이언트 문구 (D8)

- 새 모듈 `packages/client/src/components/describeTalkCast.ts`(≤ 200줄)가 cast·castRefused·castApology를 그린다. `describeTalkEvent.ts`는 위임만 한다.
- 문구 출처: 거부·사과는 `TALK_TEXT`에 `castRefused(creature)`·`castApology(creature)`를 더한다(원본 문구, `%j` 조사는 기존 대화 문구처럼 `이(가)`). 효과 줄은 기존 함수를 다시 쓴다 — 지원은 `describeSupportEffect`(describeEvent.ts, export만 추가), 버프는 `describeBuffReceived(effect, {name})`·`describeBuffObserved`(buffMessages.ts, 이미 export), 디버프는 `DEBUFF_RECEIVED_TEXT`(describePvpMagicEvent.ts, export만 추가), 공격은 원본 :1250 문구("`<몬스터>이(가) <주문> 주술로 당신에게 <n>만큼의 피해를 주었습니다.`")와 관찰자 "`<몬스터>이(가) <주문> 주문을 <플레이어>에게 외웁니다.`".
- 주문별 묘사 줄(양손의 검지… 류)은 포트 어디에도 없으므로 넣지 않는다(magic.md D9 선례).

### 3.8 서버 모듈

| 파일 | 상태 | 예상 줄 | 내용 |
|---|---|---|---|
| `packages/server/src/talk/monsterCast.ts` | 신규 | ≤ 300 | 순수 계획: 주문 이름 → `SPELL_CATALOG` 조회, 갈래 분류, 적대 거부, 대상 가시성·이름 길이, 사과 판정(`shouldApologize(spellNo, branch, mpBefore, mpAfter)`, 권풍술 면제 포함), 미이식 판정 |
| `packages/server/src/ws/handlers/talkCast.ts` | 신규 | ≤ 350 | 실행기: 갈래별 코어 호출 → 반영기 → 통지 이벤트 조립 → 사망 경로 |
| `packages/server/src/ws/handlers/talk.ts` | 수정 | 247 → ≈ 270 | `case 'cast'`가 실행기를 부른다. LOW 1 |
| `packages/server/src/ws/talkDeps.ts` | 수정 | 61 → ≈ 75 | `Pick<CastHandlerDeps, …>`에 `combatRegistry`·`markCharacterDirty`·`sendToCharacter`·`firePlayerDeath`·`fireCreatureDeath`·`presence`·`pvp`·`resolveRoomById` 등 실행기가 쓰는 키를 더한다. `assembleTalkDeps`는 이미 `CastHandlerDeps` 전체를 받으므로 조립부는 그대로다 |
| `packages/server/src/talk/talkActions.ts` | 수정 | 100 → ≈ 100 | `canCreatureSee` export |

### 3.9 공유 파일 삽입 자리

| 파일 | 자리 | 내용 | 겹치는 토픽 |
|---|---|---|---|
| `packages/shared/src/protocol/version.ts` | 이력 주석 끝(:105-107 72 단락 뒤, #400 병합 시 73 단락 뒤) + 상수 | 74 단락, `PROTOCOL_VERSION = 74` | #400 투표(73), #37 가문·길드 후보 |
| `packages/shared/src/protocol/version.test.ts` | 버전 단언 | 74 | #400 |
| `packages/shared/src/protocol/index.test.ts` | 대화 스키마 파싱 단언 부근 | cast variant 파싱 | — |
| `packages/shared/src/protocol/talkEvents.ts` | :43 actor union, :58 seen union | variant 추가(91 → ≈ 150줄) | — |
| `packages/shared/src/protocol/talkCommands.ts` | `TALK_TEXT`(:40-76) 끝 | `castRefused`·`castApology` | — |
| `packages/shared/src/protocol/index.ts` | :230-240 대화 export 묶음 | 필요하면 `TalkCastResult` 타입 export(새 줄 1-2) | #400이 :302 부근에 vote export를 넣음 — 자리가 다르다 |
| `docs/specs/transport-protocol.md` | 프로토콜 버전 이력 표 끝 | 74 행 | #400 |
| `docs/specs/monster-talk.md` | `## 와이어`(:134) 뒤 새 `## 주문 행동` 절, `## 원본과의 알려진 차이`(:192)·`## 범위 밖`(:206)·`## Decisions`(:213)·`## 테스트`(:235) | | — |
| `packages/client/src/components/describeEvent.ts` | `describeSupportEffect` 선언에 `export`만 | 줄 수 변화 없음(751) | #400은 import·디스패치 줄만 더함 |
| `packages/client/src/components/describePvpMagicEvent.ts` | `DEBUFF_RECEIVED_TEXT` 선언에 `export` | — | — |
| `packages/client/src/commandLine/interpretCommandLine.property.test.ts` | 허용 거부 문구 집합(:31-42) | LOW 2 | 거부 문구 표를 추가하는 모든 토픽(새 `*_LOCAL_REJECT`가 생기면 집합에 넣어야 함) |
| `docs/glossary.md` | 필요하면 "사과"·"주문 거부" 용어 | | — |

**동결 파일**(이 토픽은 바꾸지 않는다): `packages/shared/src/protocol/events.ts`(794줄), `commands.ts`, `packages/server/src/ws/router.ts`, `ws/commandRegistryDeps.ts`, 클라이언트 `combatLogFilter`·`errorLifetime`, `magic/castOffensive.ts`·`castSupport.ts`·`castBuff.ts`·`castDebuff.ts`·`spellFamily.ts`·주문 표들·`crtSpell.ts`, `combat/combatTick.ts`.

**줄 상한**: 새 파일 ≤ 400줄(목표 300 내외). 800줄에 가까운 파일(events.ts 794, describeEvent.ts 751, buffMessages.ts 532)은 `export` 키워드 외에 줄을 늘리지 않는다.

**병렬 토픽**:

| 토픽 | 겹침 | 처리 |
|---|---|---|
| #400 vote-booth-ballot (PROTOCOL 73, OPEN) | version.ts·version.test.ts·transport-protocol.md·index.ts·describeEvent.ts | 먼저 병합되면 74 유지, 이 토픽이 먼저면 #400이 74로 다시 매김. 다른 파일은 자리가 달라 충돌 없음 |
| #37 family-guild-commands(예정) | version.ts, 그룹 부근 등록 | 같은 번호를 잡을 수 있음 — 늦게 병합되는 쪽이 develop + 1 |
| room-view-visibility-filter(계획 단계) | 가시성 판정(`canCreatureSee`)과 겹칠 수 있음 | 이 토픽은 기존 함수를 export만 한다. 상대가 판정을 옮기면 병합 시 import 경로만 맞춘다 |

### 3.10 원본과의 알려진 차이

| 원본 | 포트 | 이유 |
|---|---|---|
| 공격·혼동·공포·실명이 플레이어 이름으로 몬스터를 먼저 찾는다 | 항상 대화한 플레이어 | 사회 행동 선례(D4). 같은 이름 몬스터를 노리는 동작은 원본 의도가 아니다 |
| 공격·혼동 시전 때 몬스터 MINVIS 해제 + "모습이 나타납니다" 방송(떠돌이 검객) | 해제·방송 없음 | 전투 AI `crtSpell`도 해제하지 않는다(D9). 몬스터 투명 표시 상태를 대화가 바꾸지 않게 한다 |
| 발광이 몬스터에 PLIGHT(17) = MMAGIC을 켠다 | 몬스터 플래그를 바꾸지 않는다 | 실데이터 발광 시전자(타이·문주) 중 타이는 MUNKIL이라 전투가 없고 문주는 이미 MMAGIC이며 배치되지 않았다. 관찰 가능한 차이가 없다(D10) |
| 주문별 묘사 줄 | 없음 | magic.md D9 |
| 축지법·저주해소 실행 | 응답 줄만, 행동 없음 | 플레이어 시전도 미이식(D5) |
| 버프 지속은 시전자 int·class로 계산 | 같음(`toCaster(creature)`의 `intBonus`·`class`) | — |
| `spell_fail` 실패·마법사 전용 거부의 시전자 줄 | 보내지 않음 | 원본도 fd -1이라 아무도 못 본다 — 차이 아님 |

### 3.11 테스트 계획

| 층 | 파일 | 내용 |
|---|---|---|
| 단위(원본 표) | `talk/monsterCast.test.ts` | §1.1.2 줄 번호 표를 행마다 1 케이스: 미등록 주문 무동작, 공격 갈래 적대 무검사, 비공격 적대 거부, MP 그대로 → 사과, 권풍술 사과 면제, 도력반 면제 |
| 단위(게이트) | 같은 파일 | 회복·치료·개안술·실명 class 0/1/7 → 사과, 해독 class 0 성공, 원기회복 ASSASSIN `spell_fail` 굴림 소비, 공포 MP 선차감, 마법사 전용 3종 MP 소비·무출력, 이름 2바이트 혼동 → 사과 |
| 실데이터 전수 | `talk/talkCast.realData.test.ts` | talk.json CAST 54건을 각 시전 몬스터 템플릿으로 실행해 §1.1.4 분류 집계(5/4/7/2/26/2/4/4)와 31종을 단언 |
| property | `talk/monsterCast.property.test.ts` | 임의 MP·클래스·가시성에서: 사과 ⇔ (MP 불변 ∧ 면제 아님 ∧ 거부 아님 ∧ 미이식 아님); 관찰자 이벤트는 효과가 있을 때만 |
| 실행기 | `ws/handlers/talkCast.test.ts` | 갈래별 반영(HP·버프·상태·`character:stats`·마킹), 사망 경로 호출, 은둔법 concealed 방송 |
| 와이어 | `protocol/index.test.ts`·talkEvents 단언 | 새 variant 파싱·거부 |
| 클라이언트 | `describeTalkCast.test.ts` | variant별 문구, 관찰자 문구 |
| 실소켓 통합 | `ws/talkCast.integration.test.ts` | 아미타불 "독치료"(중독 상태) → 해독 + `character:stats`; "치료" → 사과; 떠돌이 검객 "이놈" → 피해 줄 + 관찰자 줄; 투명 플레이어 → 사과; 적대 목록에 든 플레이어 → 거부(픽스처 몬스터) |
| LOW 2 | `interpretCommandLine.property.test.ts` | 아래 D15 |

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| D1 시전자 추상 | 기존 순수 코어를 `toCaster(creature)`로 다시 쓰고, 대화 전용 계획 모듈(`monsterCast.ts`)과 실행기(`talkCast.ts`)만 새로 만든다. 대화 전용 효과 경로를 따로 만들지 않는다 | 코어가 이미 `Caster`만 보고 MP write-through를 지원한다(crtSpell 선례). 게이트·MP 순서·효과 공식이 원본과 한 곳에서 맞춰져 있어 중복 구현보다 범위가 작고 어긋날 위험이 없다 |
| D2 지원 주문 범위 | 실데이터가 쓰는 31종만 다룬다. 그중 축지법·저주해소를 뺀 29종을 실행한다 | 이슈 범위. 데이터에 없는 주문을 열면 시험할 실데이터가 없다 |
| D3 적대 거부 | 비공격 갈래만 `creature.enemies`에 대화한 플레이어 id가 있으면 `castRefused`. 공격 갈래는 검사하지 않는다 | 원본 950-959 |
| D4 대상 | 항상 대화한 플레이어. 몬스터 시야(`canCreatureSee`)와 원본 이름 바이트 길이 거부는 재현 | 사회 행동 선례. 이름 우선 몬스터 탐색은 의도 아닌 부작용 |
| D5 미이식 주문 | 축지법·저주해소는 응답 줄만 보내고 행동·사과 없음. 후속 이슈로 넘긴다 | 플레이어 쪽도 미이식(items-equipment 미이식 8종). 무작위 방 이동·저주 해제 코어를 이 토픽에서 만들면 범위가 두 배가 된다. 사과를 보내면 원본이 성공하는 경우와 어긋난다 |
| D6 와이어 | `talk:replied`·`talk:observed`의 action union에 variant 추가. 새 이벤트 타입 없음. PROTOCOL 74 | events.ts 794줄(상한 근접). 대화 결과는 이미 대화 이벤트가 나른다. 응답 줄과 행동이 한 이벤트라 순서가 보장된다 |
| D7 사과 규칙 | 시전 전후 몬스터 MP 비교. 면제는 도력반과 권풍술(원본 ospell 인덱스 버그 재현) | 원본 964-967. 권풍술 면제는 보이는 결과(침묵)가 원본과 같아야 하고, 실데이터(떠돌이 검객 "미안")에서 일어날 수 있다 |
| D8 클라이언트 | 새 `describeTalkCast.ts`, 기존 효과 문구 함수는 export만 추가 | describeEvent.ts 751줄. 효과 문구를 복제하지 않는다 |
| D9 몬스터 투명 해제 | 하지 않는다 | crtSpell 선례. 대화가 몬스터 상태를 바꾸는 범위를 MP로 한정 |
| D10 발광 자기 플래그 | 몬스터 플래그를 바꾸지 않고 방 통지만 | 실데이터에서 관찰 가능한 차이 없음(§3.10) |
| D11 저장 | 대상 플레이어 변경은 기존 반영기가 마킹한다(지원·버프·디버프·피해). 몬스터 MP는 라이브 전용(저장 없음, 재생은 autonomic). 혼동 대기 시각은 기존 PvP 디버프처럼 저장하지 않는다 | 기존 저장 정책(save-policy)과 같은 경로 |
| D12 공격 주문 부수효과 | 적대·전투 시작 없음, 안전 방(RNOKIL) 검사 없음, 사망은 `firePlayerDeath(…, creature)` | 원본은 시전자가 PLAYER일 때만 PvP·RNOKIL 검사를 하고 플레이어 대상에 적대를 올리지 않는다. 실데이터 공격 시전자 방은 모두 RNOKIL이 아니다 |
| D13 공유 등록 자리 | version.ts 이력 끝, talkEvents.ts 두 union, TALK_TEXT 끝, monster-talk.md 새 절 | 대화 영역에 모아 다른 토픽(투표 export·그룹 등록)과 자리가 겹치지 않게 한다 |
| D14 LOW 1 | `releaseStealth`가 새 엔트리를 돌려주면 `composeCharacterFlags(live.character, now)`를 다시 부른다(cast.ts `casterFlags` 선례) | 은신 해제 뒤 PHIDDN이 남은 플래그로 사회 행동·주문 가시성을 판정하지 않게 한다 |
| D15 LOW 2 | 허용 거부 문구 집합을 export된 모든 `*_LOCAL_REJECT` 표(BANK·BANK_VAULT·DOOR·ITEM_USE·TEACH·TRADE·WHO·INFO 추가)와 공용 문구 거부(FINGER_TEXT 등)로 넓히고, `reject()`를 부르는 해석기의 문구가 집합에 모두 들었는지 확인하는 가드 테스트를 더한다 | 지금은 16개 한 글자 접두 동사만 덮어 다글자 동사 거부가 property 실패를 놓친다 |
| D16 이슈 처리 | Closes #401. 축지법·저주해소는 PR 때 후속 이슈로 만든다 | #401 체크리스트(비공격 경로·거부·사과·직업 게이트·관찰 방송·실데이터 테스트·문서·LOW 2건)를 모두 덮는다 |
| D17 기준 문서 | `docs/specs/monster-talk.md`에 `## 주문 행동` 절(원본 표·분류 집계·와이어·알려진 차이)과 Decisions 행을 더하고, magic.md에는 "몬스터 시전 경로: crtSpell(전투)·talkCast(대화)" 한 줄만 더한다 | 대화 행동의 단일 기준 문서는 monster-talk.md |

## 5. Non-goals

- 축지법·저주해소의 효과 구현(플레이어 시전 포함).
- 데이터에 없는 주문의 대화 시전.
- 몬스터 투명 해제, 몬스터 발광 플래그, 주문별 묘사 줄.
- 몬스터 시전자 관련 전투 AI(`crtSpell`) 변경.
- 대화 남용 대비 속도 제한(기존 대화 경로와 같다).
- 문주(템플릿 611) 배치 — 원본에도 배치되지 않았다.

## 6. Open Questions

| # | 질문 | 결론 |
|---|---|---|
| Q1 | 권풍술 사과 면제 버그를 고칠까 | 재현한다(D7). 결과가 침묵 하나라 플레이 영향이 작고, 원본 판정과 실데이터 전수 테스트를 일치시킨다. 알려진 차이에 버그로 적는다 |
| Q2 | 공격 주문이 안전 방에서 플레이어를 죽일 수 있는데 막을까 | 막지 않는다(D12). 실데이터 공격 시전자(떠돌이 검객·묘봉·포도대장·문주) 방에는 RNOKIL이 없어 지금 데이터로는 일어나지 않는다 |
| Q3 | 미이식 주문에 사과를 보낼까 | 보내지 않는다(D5). 원본은 대개 성공하므로 사과는 원본과 다른 줄이 된다 |
| Q4 | 혼동·공포의 시전자 투명 해제 | 하지 않는다(D9) |
| Q5 | 관찰자 이벤트에 피해량을 실을까 | 싣지 않는다. 원본 방송(`… 주문을 …에게 외웁니다.`)에 수치가 없다 |
| Q6 | `debuffAtPlayer.ts`의 되쓰기를 재사용할 수 있는가 | 계획 단계에서 export 범위를 확정한다. export만으로 안 되면 되쓰기 함수를 같은 파일 안에서 분리한다(동작 불변) |
| Q7 | 이름 바이트 길이 헬퍼 위치 | 계획 단계에서 기존 EUC-KR 길이 헬퍼를 찾아 쓴다. 없으면 `monsterCast.ts` 안에 둔다 |
| Q8 | 몬스터 처치 사망을 기존 사망 통지로 어떻게 태울까 | 계획 단계에서 확정한다: `notifyPlayerDeath`가 내부에서 `firePlayerDeath`를 부르므로 `offensiveAtPlayer.ts`처럼 `creature` 클로저로 감싸 중복 호출을 피하고, `PlayerDeathTarget`이 몬스터 처치자 이름을 받아 `sendDeathNotice`의 `{ kind: 'creature', name }` 경로를 쓰게 하며, `talk:replied`가 부활·방·스탯 이벤트보다 먼저 가도록 송신 순서를 정한다 |

## 7. Related Documents

- `docs/specs/monster-talk.md` — 대화 기준 문서(D3 "범위 밖" 갱신 대상)
- `docs/specs/magic.md` — 주문 코어·`Caster`·crtSpell·알려진 차이(D9)
- `docs/specs/items-equipment.md:128` — 미이식 주문 8종
- `docs/specs/transport-protocol.md` — 프로토콜 버전 이력
- `docs/specs/save-policy.md` — 저장 마킹
- 이전 스펙 `git show a5da4fdc:docs/topics/monster-keyword-talk/spec.md` §1.1.6(D3 근거)
- 원본: `legacy/muhan/src/command8.c:928-968`, `global.c:576-659`(spllist·ospell), `magic1.c:820-1265`, `magic2.c:22-607`, `magic3.c:20-800`, `magic4.c:262-391`, `magic6.c:216-308`, `magic7.c:532-`, `magic8.c:80-431`·`791-897`, `update.c:264-276`
- 이슈 #401, #347, #206, PR #399(대화), PR #400(투표, PROTOCOL 73)
