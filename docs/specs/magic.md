# magic — 마법 코어 (카탈로그·시전·공격 데미지)

> 무한의 단일 주문 함수를 effect(순수 효과)와 delivery(진입 경로 어댑터)로 분리하고, 주문 카탈로그를 선언 데이터로 외부화하며, CAST 시전 게이트·공격 주문 20종 데미지·몬스터 시전 확장 지점(seam)을 확정하는 마법 계층(E6b-1, 이슈 #84).

## 개요

무한의 마법은 **단일 주문 함수 집합을 네 진입 경로(CAST·SCROLL·POTION·WAND)가 공유**하는 구조다. 원본은 주문 하나가 `int fn(caster, cmnd, how)`이고 `how`만 바꿔 재사용하며, 시전자가 플레이어든 몬스터든 같은 함수를 탄다 — 몬스터 마법조차 `crt_spell`이 몬스터를 시전자 자리에 넣어 동일 함수를 CAST 경로로 호출한다. 핵심 비대칭은 **마나·클래스·주문지식 게이트가 전부 `how==CAST` 조건**이라는 점이다. 아이템 경로는 이 게이트를 우회하고 대신 소모·`spell_fail` 굴림으로 게이트된다.

이 계층은 그 구조를 **effect/delivery 분리**(ADR 전역 불변식 3)로 재설계한다. `how==CAST` 4중 조건 분기는 `CastContext.gated` 단일 boolean으로 접히고, 주문 원본(`global.c`의 `spllist`·`ospell` 정적 테이블)은 선언 카탈로그로 외부화된다. 공식·수치·게이트 *의미*는 콘텐츠로 충실히 이식하고, 함수 포인터 테이블·인라인 게이트·선형 탐색은 원작의 구현 방식이므로 재설계한다.

**#84의 범위**는 마법 시스템의 핵심 절반이다:
- CAST delivery 경로 + 공격 계열 effect 20종 + 시전 게이트 + 몬스터 시전 seam.
- 카탈로그는 **전체 56+20 메타데이터**를 확정하되, 비-offensive 36주문의 effect 본체는 후속(#85)으로 미룬다(엔트리는 존재).
- delivery **추상 인터페이스**(`gated` 플래그)로 정의하고, scroll/potion/wand **아이템** 경로(`delivery`)는 #205가 연결했다(§아이템 경로 (delivery) 분기).

결과는 이미 머지된 전투 코드([combat](combat.md)) 위에서 **cast → 공격 데미지 → 사망**이 end-to-end로 동작하는 독립 배포 단위다.

## 구조

카탈로그(선언 데이터)는 몬스터·플레이어·향후 클라이언트가 공유하므로 `shared`에, effect·게이트·데미지 산술은 라이브 인스턴스·RNG를 소비하므로 `server`에 둔다. 골든 fixture는 E8 오라클 하네스에 둔다.

| 위치 | 모듈 | 책임 |
|------|------|------|
| `packages/shared/src/magic/` | `catalog.ts` | 주문 카탈로그 선언 테이블 — `SPELL_CATALOG`(56)·`OSPELL_GRID`(20)·`REALM`/`SPELL_NO` 상수·`spellByNo`/`ospellOf` O(1) 조회. read-only 메타데이터 단일 출처. |
| `packages/server/src/magic/` | `caster.ts` | `Caster` 추상(몬스터·플레이어 공유 6필드) + `toCaster` 오버로드 어댑터. |
| | `castContext.ts` | `CastContext` — `ResolveContext` + 판별 유니온 `DeliveryFields`(전달 경로 `delivery`와 거기서 파생한 `gated`, `delivery === 'cast'`일 때만 `true`). `castContextOf(base, delivery)`가 파생 규칙의 단일 지점이다. |
| | `dispatch.ts` | `SpellDispatch<H>` — 주문번호 → 핸들러 O(1) 디스패처. 비-offensive는 `NOT_IMPLEMENTED` 마커. |
| | `gate.ts` | 시전 게이트 — `evaluateGate`(순수)·`applyCastGate`(마나 소비). |
| | `castSteps.ts` | 지원·디버프·버프 주문의 한 단계 판정 `passesSupportStep`·`passesDebuffStep`·`passesBuffStep`(순수). 플레이어 게이트 ⑧, 아이템 사전 게이트, 몬스터 대화 주문(`talk/monsterCast.ts`)이 함께 쓴다. 단계 순회와 거부 문구는 호출부가 맡는다. |
| | `spellFail.ts` | 클래스별 `spell_fail` chance 테이블·굴림 + `rollsSpellFail` 전사계 집합 predicate. |
| | `mprofic.ts` | realm 원시 누적경험치 → 0-110 숙련 백분율(read-only). |
| | `offensiveSpell.ts` | 공격 주문 20종 데미지 effect — bns·방상성·마법저항·death 실행. |
| | `crtSpell.ts` | MMAGIC 몬스터 시전 seam — 주문 선택·게이트(`evaluateGate`)·offensive 시전(`castOffensiveAt` 위임). |
| | `castOffensive.ts` | 몬스터·플레이어 공통 공격 주문 시전 코어(#122) — `castOffensiveAt`(대상 시전)·`castOffensiveSelf`(자기대상). |
| | `castCooldown.ts` | `spellCooldownSeconds(class)` — 시전 성공 뒤 재시전 대기시간 간격(3/0/5초). |
| | `supportSpells.ts` | `SUPPORT_SPELLS` — 플레이어 지원 주문 10종(회복·치유 8, 저주해소, 축지법)의 시전 규칙 표(#228·#405). 마나·판정 순서·허용 클래스·spell_fail 적용·대상 지정 방식·거부 문구. |
| | `castSupport.ts` | 지원 주문 순수 실행 `castSupport(caster, pietyBonus, spell, ctx, selfCast)`(#228) — 마나 차감 → spell_fail → 효과 굴림. |
| | `debuffSpells.ts` | `DEBUFF_CAST_RULES` — 플레이어 디버프 6종의 시전 규칙 표(#230). 마나·판정 순서·클래스 하한·spell_fail 위치·대상 탐색 순서·MUNKIL 문구 종류·적대 등록 여부·거부 문구. |
| | `castDebuff.ts` | 디버프 순수 실행 `castDebuff`(마나 차감 → spell_fail·효과 핸들러 → `failed`·`resisted`·`applied`)와 몬스터 반영 `applyDebuffToCreature`(#230). |
| | `buffSpells.ts` | `BUFF_CAST_RULES` — 플레이어 버프 14종의 시전 규칙 표(#229). 마나·spell_fail 유무·대상 방식·전투 중 거부 문구·효과 종류·습득·대상 없음 거부 문구. |
| | `castBuff.ts` | 버프 순수 실행 `castBuff`(spell_fail → 은둔법 전투 검사 → 마나 차감 → 효과 핸들러 → `failed`·`rejected`·`applied`, #229). 효과 핸들러는 `buffEffects.ts`의 저항 4종·타이머 10종을 한 번 등록한 디스패치에서 꺼낸다. |
| `packages/server/src/world/` | `occupantVisibility.ts` | 점유자 가시성 판정 `isInvisibleTo`(투명)·`isHiddenFrom`(은신 또는 투명)·`detectsInvisible`(PDINVI)과 flags 리졸버 타입(#229). 방 표시·presence·리졸버·관찰자 통지가 같은 판정을 쓴다. |
| `packages/server/src/ws/` | `castGates.ts` | 플레이어 시전 사전 게이트 ①~⑥(`checkSpellGates`)·공격 ⑦·⑧(`checkCasterGates`)·지원 ⑧(`checkSupportGates`), 공격 경로 합성 `checkCastGates`, 대상 해석(`resolveCastTarget`·`resolveSupportTarget`). 부작용 없음. |
| | `debuffCastGates.ts` | 디버프 ⑧(`checkDebuffGates`)과 대상 해석(`resolveDebuffTarget`, #230). 부작용 없음. |
| | `buffCastGates.ts` | 버프 ⑧(`checkBuffGates`)과 대상 해석(`resolveBuffTarget`, #229). 부작용 없음. |
| | `playerTargetGates.ts` | 같은 방 플레이어 지목 규칙(`resolveNamedPlayer`·`selfIfAlive`)의 공유 모듈. 지원 경로와 버프 경로가 같은 코드를 쓰고 대상 없음 문구만 인자로 받는다(#229). |
| | `handlers/cast.ts` | `progress:cast` 핸들러 — 공통 준비(시각·플래그 1회 읽기, 게이트 ①~⑥, 은신 해제)를 마치고 게이트 ⑥의 `kind`로 공격·지원·디버프·버프 경로에 위임한다. |
| | `handlers/castOffensive.ts` | 공격 주문 경로 — 전투상태 조립·게이트 ⑦·⑧·투명 해제·대상 해석·실행·기여자와 관찰자 통지·반영·응답. |
| | `handlers/combatHandlerDeps.ts` | 공격·시전 핸들러가 함께 쓰는 의존성 타입(`AttackHandlerDeps`·`CastHandlerDeps`). 시전 하위 경로와 효과 반영 모듈은 핸들러가 아니라 이 모듈을 참조한다. |
| | `handlers/castSupport.ts` | 지원 주문 경로(#228) — 게이트·대상 해석·실행·대상 반영·응답·송신. |
| | `handlers/castDebuff.ts` | 디버프 주문 경로(#230) — 게이트·대상 해석·실행·몬스터 반영·적대 등록·관찰자 통지·응답. |
| | `handlers/castBuff.ts` | 버프 주문 경로(#229) — 게이트·대상 해석·실행·반영 전 통지·대상 반영·응답. |
| | `handlers/castUnveil.ts` | 공격 주문과 디버프 4종이 같은 자리에서 쓰는 투명 해제 단계(#229). 해제 뒤 flags·전투상태를 다시 조립하고 응답 선두 이벤트를 돌려준다. |
| | `handlers/castEvents.ts` | 시전 결과·관찰자·대상 통지 이벤트 빌더. |
| | `applySupportEffect.ts` | 지원 효과 하나를 대상 플레이어에게 반영(#228) — 전투상태·문서 기준 HP·MP, 상태 해제, 플래그 재합성, 마킹·`character:stats`. |
| | `applyBuffEffect.ts` | 버프 효과 하나를 대상 플레이어에게 반영(#229) — `buffs`만 옮겨 쓰고 전투상태를 다시 조립한다. `character:stats`는 보내지 않는다. |
| | `invisibilityRelease.ts` | 투명 해제 헬퍼 `createInvisibilityRelease`(#229) — `buffs[SINVIS]`를 지우고 활성 투명이었으면 방에 `world:unveiled`·`revealed`를 보낸다. 응답 선두 이벤트 조립(`unveiledLead`·`withLead`)도 여기 있다. |
| `packages/shared/src/oracle/` | `generators/*Fixture.ts` + `fixtures/*.json` | 골든 fixture 4종 — `mprofic`·`offensive_spell`·`ospell`(격자)·`spell_fail`. |

## 카탈로그 스키마

주문 기준은 두 선언 테이블이다. 오라클 byte 원본은 `global.c:575-659`(spllist·ospell)·`mtype.h:233-289`(주문번호)다.

### `SPELL_CATALOG` — spllist 56 엔트리

`SpellEntry`는 effect 본체 없이 **메타데이터 5필드만** 담는다(함수 참조 유입 차단, #85 보류 경계):

```
SpellEntry { spellNo, koreanName, family, spllv, offensive }
```

- 활성 행은 spellNo 0-55 = **56개**다. 상위 태스크 문구의 "55"는 최대 인덱스(SCHARM=55)를 개수로 오독한 off-by-one이며, byte 원본에 따라 56을 기준으로 삼는다(SCURSE=56은 spllist 미등록).
- `family`는 splfn(C effect 함수 포인터)을 도메인 카테고리로 추상화한 것이다: `healing`·`cure`·`buff`·`resistBuff`·`detect`·`movement`·`debuff`·`utility`·`offensive`(+ union 보존용 `antiUndead`). offensive 20종은 `family='offensive'`·`offensive=true`로 `OSPELL_GRID`에 대응한다.

### `OSPELL_GRID` — ospell 공격주문 20 엔트리

`OspellEntry`는 C `struct osp_t` 필드를 그대로 옮긴다:

```
OspellEntry { spellNo, realm, mp, ndice, sdice, pdice, bonusType }
```

- **realm 1-4 × tier 1-5 격자**로 생성한다. tier별 공통 기본 셀(`TIER_BASE`)에서 벗어나는 4개 셀만 `OSPELL_EXCEPTIONS`로 sdice/pdice를 오버라이드한다(FIRE tier1·FIRE tier2·WATER tier2·EARTH tier4 — 전부 global.c 관찰 근거 주석 명시). 20행을 하드코딩하지 않고 격자 규칙으로 압축한다.
- `REALM` = { EARTH:1, WIND:2, FIRE:3, WATER:4 } — 값은 C `osp_t.realm` 바이트와 일치한다.

### 조회

`spellByNo(n)`·`ospellOf(n)`은 모듈 로드 시 1회 빌드하는 `ReadonlyMap` 기반 O(1) 조회다(cast는 per-round hot path라 선형 탐색 금지). 카탈로그 밖 번호는 `undefined`를 반환한다. 카탈로그의 offensive 집합 === `OSPELL_GRID` 집합이 테스트로 고정돼(`catalog.test.ts`), `ospellOf(n)===undefined`는 `!offensive`와 동치다.

`spellByName(query)`는 한글 주문명 조회이며 `{kind:'found'|'ambiguous'|'notFound'}`를 돌려준다. 매칭 규칙 본체(완전일치 리셋·즉시 종료·접두 누적·모호 거부)는 `naming/matchSpellName`이 단독 담당하고 여기서는 `SPELL_CATALOG`를 바인딩해 **호출만** 한다 — 기준은 [`name-matching.md`](name-matching.md). `SPELL_BY_NO`처럼 완전일치 이름 인덱스를 두고 앞질러 반환하면 오라클 규칙의 절반을 이 모듈에 복제하는 셈이라 두지 않는다. 번호 조회와 달리 이름 조회는 hot path가 아니고(명령 입력 경로, 라운드당 최대 1회) 카탈로그는 56행 정적 테이블이다. 순회 순서는 `SPELL_CATALOG` 선언 순서 = 오라클 `spllist` 배열 순서지만, 결과는 순서에 독립이다(모호는 거부, 유일 접두는 순서 무관).

## 동작

### effect/delivery 분리

```
CAST 명령 ─┐
SCROLL ────┤   delivery 어댑터              effect 순수 함수
POTION ────┼─▶ (gated 결정·소모·spell_fail) ─▶ offensiveSpell(caster, target, ctx)
WAND ──────┘    ctx = { delivery, gated, room, rng, now, death seam, ledger }
```

- **`CastContext`** = `ResolveContext`(전투 해석 컨텍스트) + `delivery`(`'cast' | 'scroll' | 'potion' | 'wand'`, shared `SpellDelivery`) + 파생 `gated`. rng·room·now·death seam·ledger를 전투와 공유해 컨텍스트 표류를 막는다. `gated`는 `castContextOf(base, delivery)`가 `delivery === 'cast'`로 만든다. 타입이 어긋난 조합(예: scroll인데 `gated=true`)을 막는다.
- `gated=true`(CAST)면 마나·클래스·knowledge 게이트가 활성화되고, `gated=false`(아이템)면 세 게이트를 전부 우회한다 — 콘텐츠(아이템 효과)를 규칙(시전 자격)으로 막지 않는다는 A6 §1 의미를 보존한다.
- 실행 코어 5개(`castOffensiveAt`·`castOffensiveSelf`·`castSupport`·`castBuff`·`castDebuff`)는 `delivery !== 'cast'`면 마나를 차감하지 않는다(`spendCastMana`). 주문 안쪽 `spell_fail`·`inCombatReject`는 경로와 무관하게 코어가 처리한다.
- #84는 CAST delivery + offensive effect 20 + 몬스터 seam을 구현했고, 아이템 delivery는 #205가 구현했다(아래 §아이템 경로 (delivery) 분기).

### `Caster` 추상

몬스터(`CreatureInstance`)·플레이어(`PlayerCombatState`)를 시전자로 통일하는 **정확히 6필드** 계약이다(그 이상 노출 금지 — 하위 토픽 #85·#86의 결합 인터페이스를 최소화):

```
Caster { mpCurrent, level, realm[], class, intBonus, knows(spellNo) }
```

- `mpCurrent`만 가변이다. `toCaster`가 get/set을 라이브 소스(`creature.mpcur` / `state.mpCurrent`)에 **write-through 바인딩**해, 게이트의 마나 소비가 실 MP를 감소시킨다(스냅샷이면 소비가 유실). worldGraph 승인 가변 carve-out과 동류다.
- 플레이어는 #84 단독으로는 spell store가 없어 `realm=[0,0,0,0]`·`knows=false` forward-compat seam을 반환했다. **#85(magic-progression)가 이 stub을 실 플레이어 spell store로 대체**해 knowledge 게이트·realm 숙련을 라이브화한다(→ [magic-progression.md](magic-progression.md)). `intBonus`는 `bonusOf(intelligence)` 사전 계산값이다.

### 디스패치

`SpellDispatch<H>`는 주문번호 → 핸들러 O(1) 조회다. 입력 키는 주문번호이며, 한글 주문명 → 번호 해석은 command router 담당(범위 밖)이다. 분기는 카탈로그(`spellByNo(n).offensive`)를 데이터 원천으로 소비한다(하드코딩 20/36 금지):

- **offensive 20** → 등록 가능한 핸들러 슬롯.
- **비-offensive 36** → #84 단계에서는 `NOT_IMPLEMENTED` 심볼 마커였고, **#85(magic-progression)가 실 핸들러로 대체**한다(buff/debuff/instant 디스패치, → [magic-progression.md](magic-progression.md)).
- `register`는 카탈로그 밖 주문을 throw로 거부한다. offensive 디스패처는 offensive 20종만 등록하고, 비-offensive effect 디스패치는 #85가 별도 디스패처로 담당한다.

핸들러 형태 `H`는 제네릭으로 열어 소비자(offensiveSpell·crtSpell)가 결정한다.

### 시전 게이트

`gated` 플래그가 `how==CAST` 4중 조건을 단일화한다. `evaluateGate`는 순수 평가(마나 미소비)로, `gated=false`면 즉시 통과하고 `gated=true`면 **마나 → 클래스 → knowledge** 순으로 첫 실패에서 멈춘다:

1. **마나**: `mpCurrent < manaCost`면 실패(`==`는 통과, `<`만 실패).
2. **클래스**: `requiredClasses`가 있고 그 안에 없으며 `class < INVINCIBLE`이면 실패. INVINCIBLE↑(운영진·초인)는 클래스 게이트를 우회한다. `requiredClasses` 미지정이면 무제한.
3. **knowledge**: 주문 미보유(`knows(spellNo)===false`)면 실패.

`applyCastGate`는 평가를 `evaluateGate`에 위임하고, **gated=true 통과 경로에서만** 마나를 소비한다(`mpCurrent -= manaCost`). 게이트 실패·아이템 경로는 미소비다. 유일한 부수효과는 마나 write-through다.

### `spell_fail` 굴림

magic8.c의 클래스별 시전 실패 굴림을 chance 테이블과 호출조건 predicate **두 개념으로 분리**한다:

- **chance 테이블**(`spellFailChance`): `chance = base*mult + add`, `base = trunc((level+3)/4) + intBonus`(= L4 + bonus[int], C 정수 나눗셈=`Math.trunc`). 8클래스 계수를 `CHANCE_COEFFS` Map에 데이터화한다(MAGE·CLERIC **포함**, 배수는 대부분 5·RANGER만 4·THIEF만 6). 미등록 클래스는 `null`(magic8.c `default: return 0` = 굴림 없이 무조건 성공)을 반환한다. 오라클은 굴림(`mrand(1,100)`)을 먼저 소비한 뒤 `return 0`하지만 포트는 굴림을 소비하지 않는다(D6).
- **굴림**(`spellFail`): `n = rng(1,100)`을 굴려 `n > chance`면 실패. **chance에 cap 없음** — 고레벨·고지능은 chance>100이 되어 어떤 n에서도 실패하지 않는다(as-shipped 무cap 재현, P1 태그).
- **호출조건**: 주문 fn마다 호출 조건이 다르다. `offensive_spell`은 클래스와 무관하게 굴리고(magic1.c:1089), mend는 BARBARIAN·FIGHTER·ASSASSIN일 때만 굴린다. `rollsSpellFail`은 전사계 6클래스(FIGHTER·BARBARIAN·RANGER·PALADIN·ASSASSIN·THIEF) 집합 predicate로 남아 있으나, 몬스터 시전 경로는 이 predicate를 쓰지 않는다(D10).

이 모듈은 fixture-lock돼 있으며, 몬스터 offensive 시전은 `crtSpell`이 게이트 통과(마나 소비) 뒤 `spellFail`을 굴려 연결한다(아래 `crtSpell` 참조).

### 숙련 (`mprofic`)

realm별 원시 누적경험치(`realm[]`)를 0-110 숙련 백분율로 환산한다(player.c byte 원본). 클래스마다 12칸 임계 테이블(`prof_array`)이 다르며, `n=realm[index-1]`이 드는 십분위 구간(10*i)에 구간 내 선형 보간(`Math.trunc`)을 더한다. `index`는 realm 번호(1-4)다.

- **read-only** — realm 성장(`addrealm` write)은 #85 담당이라 이 포트는 realm[]을 절대 write하지 않는다. 전 몬스터 realm=0이라 #84 라이브 입력은 항상 prof=0이다.
- **OOB port 결정**: 오라클은 n≥5억이면 미초기화 + 배열 OOB 읽기(C UB)다. realm=0이라 라이브 도달은 불가하나, 정의된 동작으로 **prof=110 clamp**한다.

### 공격 데미지 (`offensiveSpell`)

offensive effect는 **명중 굴림을 하지 않는다**(주문은 auto-hit). 따라서 combat `resolveAttack`의 hit path가 아니라 **데미지 적용·사망 부분만** 재사용한다. 마나 소비·`spell_fail`은 공통 코어 `castOffensiveAt`이 처리하고(아래 §공통 시전 코어), `offensiveSpell`은 그 **이후**의 데미지 산술과 tier5 도술사 검사를 담당한다.

**bns 계산**(`computeBns`): 지능·숙련 항 `intBonus + trunc(mprofic(class, realm, osp.realm) / K)`은 gated(CAST)에서만 더하고 아이템 경로는 0으로 둔다. 방 상성 보정은 경로와 무관하게 그 뒤에 적용한다(#205 D9). `K`는 `bonusType`별 나눗수(1→10, 2→6, 3→4). 방 상성은 osp.realm과 방 realm 플래그(RWATER/RFIRER/RWINDR/REARTH)를 대조해 동일 realm이면 강화(`×2`), 상극(물↔불·바람↔땅)이면 약화(`min(-bns, -5)`)한다.

**데미지 적용 순서**(`applySpellDamage`, magic1.c:1096-1170 원본):

1. `dmg = max(1, dice(ndice, sdice, pdice+bns))` — `max(1)`은 저항 전.
2. **마법저항 감산** — 대상이 마법저항(몬스터 MRMAGI, 사람 PRMAGI)을 가졌을 때만: `dmg -= trunc(dmg*2*min(50, piety+int)/100)`. `piety+int≥50`이면 완전 무효(dmg 0). 재-clamp 금지(0 데미지 보존). 사람 대상은 `PlayerCombatState.piety + effectiveIntelligence`를 쓴다(magic1.c:1117-1121, pvp-spell-debuff-opening D4). 자기 대상은 감산이 없다.
3. no-op 가드 — `hpBefore < 1`(이미 사망)이면 차감·death·ledger 없이 반환(재진입 death 재실행 방지).
4. 오버킬 캡 `m = min(hpBefore, dmg)`(저항 후·차감 전).
5. ledger 누적 `accumulateDamage(casterId, m)` — creature 대상만.
6. `hp -= dmg`(원본 참조 in-place — 스냅샷이 아니라 `instance.hpcur`/`state.hpCurrent`).
7. `hp < 1`이면 death seam(`fireDeath`) **정확히 1회** — combat 근접과 공유하는 death seam을 재사용해 사망 경로가 갈라지는 것을 막는다.

`registerOffensiveSpells`가 `OSPELL_GRID` 20종을 순회하며 각 spellNo에 osp를 캡처한 핸들러를 디스패처에 등록한다.

### 몬스터 시전 seam (`crtSpell`)

MMAGIC 몬스터의 시전 seam으로, combat `CastSpellSeam` 시그니처 `(caster, target, ctx) => 'cast'|'none'`를 직접 만족해 `createCombatTick`의 `castSpell` 의존에 주입된다. 반환값은 오라클 라운드 재현이다 — `'cast'`=이번 라운드 근접을 주문이 대체(`doMelee=false`), `'none'`=주문 미발동으로 근접 진행.

1. **한 pick**(`selectSpell`): 아는 주문을 비트 순서로 최대 10개 수집해 `rng(1, knowctr)`로 **한 번만** 선택한다(재추첨 금지). 빈 경우 SHURTS(1) 폴백(rng 미호출). spells 비트폭은 128비트(16바이트)다.
2. **offensive 판정**: `ospellOf(spellNo)`가 곧 offensive 게이트다. 비-offensive면 `'none'`으로 접힌다. 단 **self-target 치유 3종(SVIGOR/SMENDW/SFHEAL)은 #85(magic-progression)가 실구현**해 자기 대상(num=2)으로 G7 healing effect를 재사용하고 `'cast'`로 접는다(→ [magic-progression.md](magic-progression.md)). 이때 주문별 게이트를 먼저 통과해야 한다 — SVIGOR·SFHEAL은 CLERIC·PALADIN·class ≥ INVINCIBLE만, SMENDW는 BARBARIAN·FIGHTER·ASSASSIN일 때 `spellFail`을 굴려 실패하면 회복 없이 `'none'`이다.
3. **시전 게이트**: `evaluateGate`(mana → knowledge, `requiredClasses` 없음)만 평가한다. 실패는 곧 `'none'`(오라클 `return 0`과 동치). tier5 공격주문 4종(SICEBL·STHUND·SEQUAK·SFLFIL)의 도술사 전용 검사("도술사만 쓸 수 있는 마법", magic1.c:900)는 게이트가 아니라 `offensiveSpell`이 주사위 직후에 한다(아래 §공통 시전 코어). 비-MAGE·비-INVINCIBLE 몬스터(88종이 오탑재)는 마나·`spell_fail`·주사위를 소비한 뒤 피해 없이 `'none'`(근접 진행)으로 끝난다.
4. **공통 코어 위임**: 게이트 통과 시 `castOffensiveAt`이 마나 소비 → `spell_fail`(클래스 필터 없음, magic1.c:1086-1091 — MAGE·CLERIC 몬스터도 실패 가능) → `offensiveSpell`을 수행한다. `failed`·`mage-only`는 마나 소비를 유지한 채 `'none'`이고, `hit`이면 `'cast'`다.

몬스터 시전 경로는 전투 AI `crtSpell`과 대화 주문 행동 `ws/handlers/talkCast.ts` 둘이다. 대화 경로는 같은 코어를 `toCaster(creature)`로 부르며 상세는 [`monster-talk.md`](monster-talk.md) §주문 행동이 담당한다.

### 공통 시전 코어 (`castOffensive`)

몬스터(`crtSpell`)와 플레이어(`progress:cast` 핸들러)가 같은 코어를 쓴다(#122). 호출자가 `evaluateGate`(mana·knowledge)를 먼저 끝내고 코어는 게이트를 다시 검사하지 않는다. CAST는 `delivery: 'cast'`(`gated=true`)로, 아이템 경로(#205)는 `scroll`·`potion`·`wand`로 이 코어를 거치며 비CAST는 마나를 차감하지 않는다(아래 2단계).

**`castOffensiveAt(caster, casterId, target, spellNo, osp, ctx)`** — 순서가 계약이다(magic1.c:1086-1132).

1. 불변식 검사(`osp.spellNo === spellNo`, 핸들러 존재)를 부수효과 전에 끝낸다. 위반이면 마나·난수를 건드리지 않고 throw한다.
2. 마나 소비 `mpCurrent -= osp.mp`(write-through). `delivery`가 `cast`일 때만 한다.
3. `spellFail` 굴림. 실패하면 `{kind:'failed'}`(마나 소비 유지).
4. `offensiveSpell` — 피해 주사위 → tier5 도술사 검사(gated 한정) → 마법저항 → 오버킬 캡 → 장부 누적(`accumulateDamage`) → 적대 등록(`registerEnemy`) → HP 차감 → 사망 seam. 도술사 검사에 걸리면 `{kind:'mage-only'}`, 아니면 `{kind:'hit', outcome}`이다.

`registerEnemy`는 creature 대상 명중에서 장부 누적 직후·HP 차감과 사망 seam 전에 시전자를 적대 리스트에 올린다.

**`castOffensiveSelf(caster, spellNo, osp, selfState, ctx)`** — 플레이어 자기대상(magic1.c:894-1015). 대상 경로와 같은 `computeBns`(방 상성 포함)·도술사 판정을 쓰되 `spell_fail`·마법저항·장부·성장·사망이 없다. 순서는 피해 주사위(`max(1)`) → 도술사 검사(걸리면 `{kind:'mage-only'}`, HP·MP 불변) → HP 차감 → **마나 소비(피해 뒤)** → HP가 1 미만이면 1로 클램프(`{kind:'self', dmg, clampedToOne}`)다. 자기대상은 사망하지 않는다.

### 플레이어 시전 (`progress:cast`)

`ws/handlers/cast.ts`와 종류별 경로 모듈(`castOffensive.ts`·`castSupport.ts`·`castDebuff.ts`·`castBuff.ts`)이 공통 코어를 라이브 월드에 연결한다. 마나·`spell_fail`·피해·적대 등록·사망은 코어가 맡고 핸들러는 라이브 상태 조회·결과 사상·되쓰기만 한다.

**사전 게이트 ①~⑧**(`ws/castGates.ts`, 부작용 없음, 첫 실패에서 멈춘다). ①~⑥은 `checkSpellGates`가 플래그·방·등록 상태의 `nextCastAt`만으로 판정하고, 통과하면 `kind`(`'offensive'`·`'support'`·`'debuff'`·`'buff'`)로 공격·지원·디버프·버프를 가른다. 공격 경로의 ⑦·⑧은 `checkCasterGates`가, 지원 경로의 ⑧은 `checkSupportGates`가, 디버프 경로의 ⑧은 `checkDebuffGates`가, 버프 경로의 ⑧은 `checkBuffGates`가 조립된 `Caster`로 판정한다. 핸들러는 ⑥을 통과한 뒤에야 `assemblePlayerCombatState`로 전투상태를 조립하므로, 앞 단계에서 거부되는 시전은 장비 페어링·스탯 변환 비용을 치르지 않는다. 표의 ⑦·⑧은 공격 경로 기준이고 지원 경로는 아래 §지원 주문 경로를, 디버프 경로는 §디버프 주문 경로를, 버프 경로는 §버프 주문 경로를 따른다:

| # | 게이트 | 거부 문구 |
|---|--------|----------|
| ① | 실명(PBLIND) | 아무것도 보이지 않습니다! |
| ② | 침묵(PSILNC) | 한마디도 할수 없습니다! |
| ③ | 주문명 해석(`spellByName` — 완전일치 우선·유일 접두) | 그런 주문은 존재하지 않습니다. / 펼치실 주문의 이름이 이상하군요. |
| ④ | 방 RNOMAG | 주술을 출수 하는데 실패 하셨습니다. |
| ⑤ | 재시전 대기시간(`now < nextCastAt`만 거부) | N초동안 기다리세요. (1초면 "1초만") |
| ⑥ | 공격·지원·디버프·버프 어느 표에도 없는 주문(`ospellOf === undefined`이고 `SUPPORT_SPELLS`·`DEBUFF_CAST_RULES`·`BUFF_CAST_RULES`에도 없음, D16). 찾는 순서는 공격 → 지원 → 디버프 → 버프다. 공격이면 `kind: 'offensive'`, 지원이면 `kind: 'support'`, 디버프면 `kind: 'debuff'`, 버프면 `kind: 'buff'`로 통과. 네 표는 서로 겹치지 않는다(테스트) | 아직 쓸 수 없는 주문입니다. |
| ⑦ | class 0(D8) — **공격 경로 한정**(#228 D17). 디버프·버프 경로도 거치지 않는다 | 당신은 공격주문을 쓸 수 없는 직업을 갖고 있습니다. |
| ⑧ | 마나 → 습득(`evaluateGate`, 마나 미소비) — 공격 경로. 지원·디버프·버프 경로는 주문별 `gateOrder`(아래, 버프는 14종 모두 마나 → 습득) | 당신의 도력이 부족합니다. / 당신은 아직 그런 주문을 터득하지 못했습니다. |

⑥은 ⑦·⑧보다 앞이다 — 공격도 지원도 아닌 주문은 마나 비용이 정의되지 않아 ⑧을 평가할 수 없다. 오라클의 대기시간 통과 뒤 PHIDDN 해제(magic1.c:86)는 게이트 함수가 아니라 핸들러가 한다(#247). 게이트가 ①~⑥을 한 번에 평가하므로 결과의 `passedWait`(⑤ 통과)로 구분하고, `ok` 또는 `passedWait`이면 `releaseStealth`로 시전자의 은신을 푼다. ①~⑤ 거부는 풀지 않는다. ⑦ class 0 거부는 오라클 `cast()`에서 `fn == offensive_spell` 분기 안에만 있어(magic1.c:90-94) 지원 경로는 거치지 않는다. class 0은 클래스 제한이 있는 지원 주문에서는 클래스 단계로 걸러지고, 원기회복·해독·저주해소·축지법은 시전할 수 있다.

**대상 해석**(`resolveCastTarget`): 와이어의 대상 필드(`target`·`instanceId`·`characterId`, 최대 하나)를 `castTargetSelectorOf`가 `CastTargetSelector`(`name`·`creature`·`player`·`none`)로 접는다. 스키마가 막는 조합(대상 필드 둘 이상, `target` 없는 `ordinal`)이 오면 `undefined`를 돌려 핸들러가 라우터와 같은 문구(`BAD_PAYLOAD_MESSAGE`)의 `bad_payload`로 끊는다. 공격 경로는 selector 종류로 해석한다.

| selector | 해석 |
|----------|------|
| `none` | 자기대상(리졸버를 부르지 않는다) |
| `name`(`target`) | 몬스터를 **먼저** 찾고(MUNKIL이면 "당신은 그것을 공격할 수 없습니다."), 없으면 플레이어를 찾는다 |
| `creature`(`instanceId`) | 몬스터 id 리졸버만 부른다. MUNKIL이면 같은 거부 문구, 미해석이면 "그런 것은 여기에 존재하지 않습니다."이며 플레이어 해석으로 넘어가지 않는다 |
| `player`(`characterId`) | 사람 id 리졸버만 부른다. 해석 뒤 판정은 `name` 경로의 플레이어 갈래와 같다 |

플레이어가 해석되면 자기 자신 지목은 없음("그런 것은 여기에 존재하지 않습니다.")으로 처리하고(D15), 다른 플레이어는 `{kind: 'player', characterId}`로 돌려 PvP 게이트로 넘긴다(pvp-spell-debuff-opening). 이름 질의는 EUC-KR 바이트 길이가 2 미만이면 사람 후보를 없음으로 처리한다(magic1.c:1035, [name-matching.md](name-matching.md) §주문 대상 이름 질의 길이 경계). id 지목은 길이 검사가 없다. 미해석 사람도 없음이다. 사람 대상의 게이트·실행·통지는 아래 §공격 주문의 사람 대상을 따른다. id 리졸버는 이름 리졸버의 가시성 게이트·후보 자격을 쓰고, 몬스터 id 리졸버는 숨은 몬스터(`MHIDDN`)도 거른다([name-matching.md](name-matching.md) §id 지목).

**재시전 대기시간**(`spellCooldownSeconds`): CLERIC·MAGE·CARETAKER 3초, DM·SUB_DM 0초, 그 외(INVINCIBLE 포함) 5초(magic1.c:103-112). **`hit`·`self`·`restored`·`debuffed`(적용)·`buffed`에만** 걸고 `failed`·`mage-only`·반탄·면역·거부에는 걸지 않는다(`restored`는 §지원 주문 경로, `debuffed`는 §디버프 주문 경로, `buffed`는 §버프 주문 경로). 시각은 등록 전투상태의 `nextCastAt`에 두며 **영속하지 않는다**(D6) — 다시 로그인하면 이어지고(#426) 서버를 다시 시작하면 사라진다.

**반영 순서**: 라이브 엔트리 재조회(사망 seam이 엔트리를 교체했을 수 있다) → `applyVitals`(HP·MP) → (`hit`) `applyRealmGrowth`([magic-progression.md](magic-progression.md) §G3, D13) → (`hit`·`self`) `nextCastAt` 갱신 → `liveRegistry.register` → `refreshCombatState` → `markCharacterDirty` 1회. 와이어 형태·응답 순서는 [protocol-events.md](protocol-events.md)를 따른다.

**공격 주문의 사람 대상 (pvp-spell-debuff-opening)**: CAST와 아이템 경로(읽어·zap·사용)의 공격 주문은 다른 사람을 해석하면 원본 `offensive_spell`의 사람 분기(magic1.c:1020-1132·:1257-1263)를 같은 순서로 따른다. 게이트는 `ws/spellPvpGate.ts`의 `checkSpellPlayerTarget`이 읽기만 하며 판정하고(재조립·등록은 실행 단계의 몫, D6), 실행은 `ws/handlers/offensiveAtPlayer.ts`가 맡는다. 두 경로는 시전자 문서를 `caster`로 넘기고, 레벨과 패거리 번호는 게이트가 꺼낸다. 시전자 flags와 전투상태는 경로마다 시점이 달라 부르는 쪽이 넘긴다.

| 순서 | 동작 | 거부 응답 |
|---|---|---|
| 1 | 투명 해제(기존) → 대상 해석. 사람 미해석·자기·이름 질의 2바이트 미만이면 없음 | `error{rule_rejected}` "그런 것은 여기에 존재하지 않습니다." |
| 2 | 피해자 라이브·등록 전투상태 조회 | 하나라도 없으면 `error{internal}`(부작용 없음) |
| 3 | `checkPvpGate(…, SPELL_PVP_RULES)` — 안전지대(RNOKIL) → 저레벨 보호(`(시전자 lv+3)/4 < 4 ∧ (대상 lv+3)/4 > 5`) → 선악·패거리 | "이 방에선 전투가 금지되있습니다." / "!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!" / "미안하지만 당신은 선합니다." / "미안하지만 그사람은 선합니다." |
| 4 | 매혹 거부 — 시전자가 매혹 중(`charmedUntil >= now`)이고 피해자 `charmedPlayers`에 시전자가 있음. 피해자 목록은 지우지 않는다(원본 magic1.c:1080-1084에 `del` 갈래가 없다) | "You just can't bring yourself to do that."(원문 영어, D15) |
| 5 | 실행 — 피해자 전투상태 재조립(`ws/handlers/spellVictim.ts`의 `prepareSpellVictim`, PRMAGI·레벨 최신화) → `castOffensiveAt`(마나 차감 → spell_fail → 피해 → 마법저항) | spell_fail은 기존 `magic:cast{failed}` |
| 6 | 통지·반영 — 피해자 `magic:pvpReceived` → `character:stats`, 관찰자 `magic:pvpObserved`. 생존이면 피해자 되쓰기, 처치면 #248의 `firePvpDeath`·`notifyPlayerDeath` 재사용 | 송신은 격리 |

- **규칙표**: 근접과 달리 `level < 128` 조건이 없어 레벨과 무관하게 선악을 검사하고, 저레벨 보호가 있으며, 쿨다운 증분이 없다(+3 없음, [combat.md](combat.md) §근접 공격의 사람 대상). 게이트 거부 4종은 원본 `return(0)`·값 없는 `return;`이라 마나·쿨다운·아이템이 모두 그대로다(D3).
- **spell_fail은 마나를 차감한다**: 사람 대상 spell_fail은 원본처럼 마나만 차감하고 쿨다운을 걸지 않는다. 게이트 거부는 마나 차감 앞이라 다르다.
- **마법저항**: 피해자 PRMAGI(보마진 버프가 합성)면 `piety + effectiveIntelligence`로 감산한다(위 §데미지 적용 순서 2). 원장·영역 성장·적대 등록은 없다(원본 :1127-1132는 `type != PLAYER`일 때만).
- **쿨다운**: 피해가 적용된 `hit`에만 기존 `stampSpellCooldown`이 걸린다.
- **처치**: 시전자 응답(`magic:cast hit`, `killed: true`)을 먼저 push한 뒤 사망 통지를 실행한다(`afterResponse` — 반환 이벤트는 핸들러 종료 뒤 송신되기 때문, D11). 처치자 보상은 없다. 시전자 재조회가 실패해도 피해자 사망 처리는 실행한다. 사망은 매혹·실명을 지우지 않는다([combat.md](combat.md) §PvP 사망).
- **아이템 경로**: 게이트(3~4)는 `resolveOffensiveTarget`에서 대상 해석 직후·사전 게이트 앞에 부른다. 거부면 대기 기록·은신 해제·튕김·명령 단계 spell_fail·소비 같은 부수효과가 모두 없다(D7). 실행·통지·사망은 CAST와 같은 `offensiveAtPlayer`이고, 처치면 소비 이벤트까지 push한 뒤 사망 통지를 실행한다. 이때 핸들러는 `undefined`를 돌려주고 사용 명령도 그대로 돌려준다([items-equipment.md](items-equipment.md) §소비 아이템 사용 명령).

**투명 해제(#229)**: 은둔법이 거는 투명(PINVIS, `buffs[SINVIS]`에서 파생)은 오라클이 푸는 지점에서만 푼다. 해제는 `ws/invisibilityRelease.ts`의 `releaseInvisibility(characterId, cause)` 하나가 하고, 지점마다 `cause`가 달라 방·본인 문구를 클라이언트가 고른다.

| 지점 | `cause` | 해제 시점 | 오라클 |
|------|---------|----------|--------|
| 공격 주문 | `offensive` | ⑦·⑧ 통과 직후, 대상 해석 전 | magic1.c:846-851 |
| 혼동 | `befuddle` | ⑧ 통과 직후, 대상 해석 전 | magic3.c:691-698 |
| 실명 | `blind` | 같음 | magic8.c:209-214 |
| 공포 | `fear` | 같음 | magic8.c:321-326 |
| 봉합구 | `silence` | 같음 | magic8.c:459-464 |
| 근접 공격 | `attack` | 대상 해석 뒤, 은신 해제 바로 뒤(`attack.ts` (7c)) | command5.c:131 |

- 지원 10종·이혼대법·백치술·버프 14종은 풀지 않는다. 오라클 함수에도 `F_CLR(ply_ptr, PINVIS)`가 없다. 디버프 표는 `revealsInvisible` 열이 혼동·실명·공포·봉합구에만 true다.
- 해제는 대상 해석 앞이라 대상 없음 같은 거부 응답에도 투명은 풀려 있고, 활성 투명이었으면 `world:unveiled`가 응답 첫 자리에 붙는다. ①~⑧ 거부와 근접 공격의 쿨다운·대상 미해석·사람 지목 거부는 풀지 않는다. 근접 공격의 무적 몬스터 게이트 거부는 푼다.
- 활성 투명이면 키를 뺀 새 문서를 등록·마킹하고 전투상태를 다시 조립한 뒤(전투상태 flags는 조립 시점 스냅샷이라 PINVIS가 남는다), 본인을 뺀 방 점유자 전원에게 `world:unveiled`를, 투명을 못 보던 관찰자(PDINVI 없음)에게 `world:presence revealed`를 보낸다. 만료된 엔트리는 키만 지우고 `world:unveiled`는 보내지 않는다. `revealed`는 만료 뒤 다음 스냅샷 전까지 목록에서 빠져 있던 사람을 돌려놓는다. 키가 없으면 아무것도 하지 않아 연속 호출의 둘째는 무동작이다.
- 공격 주문과 디버프 4종은 `handlers/castUnveil.ts`의 한 단계로 푼다. 해제로 라이브 엔트리가 바뀌면 같은 `now`로 flags를 다시 합성하고 같은 carry로 전투상태를 다시 조립해 이어지는 단계가 PINVIS 없는 상태를 본다.
- 투명 점유자가 보이는 범위(방 점유자·`world:presence`·플레이어 지목·관찰자 통지)는 [movement-rooms.md](movement-rooms.md) §방 표시 가시성 필터와 [world-view.md](world-view.md)를 따른다.

#### 지원 주문 경로 (#228)

게이트 ⑥이 `kind: 'support'`로 통과시킨 지원 10종(회복·치유 8, 저주해소, 축지법)은 `ws/handlers/castSupport.ts`가 처리한다. 대상은 자기 자신과 같은 방 플레이어다(몬스터 지목은 이름이든 `instanceId`든 "대상 없음"으로 거부). 규칙은 `magic/supportSpells.ts`의 `SUPPORT_SPELLS` 표가 데이터로 고정한다. 거부 문구는 오라클 원문에서 앞뒤 개행만 뺀 것이라 마침표 누락·오타(완치의 "존재하지 습니다" 등)도 그대로다.

| 주문 | 마나 | 판정 순서 | 허용 클래스(INVINCIBLE↑ 통과) | spell_fail | 대상 | 효과 |
|------|------|----------|------------------------------|------------|------|------|
| 회복 SVIGOR | 2 | 마나→클래스→습득 | CLERIC·PALADIN | 없음 | single | `heal` |
| 원기회복 SMENDW | 4 | 마나→습득 | 제한 없음 | BARBARIAN·FIGHTER·ASSASSIN | single | `heal` |
| 완치 SFHEAL | 20 | 마나→클래스→습득 | CLERIC·PALADIN | 없음 | single | `fullHeal`¹ |
| 해독 SCUREP | 6 | 마나→습득 | 제한 없음 | 모든 클래스 | single | `cure` poison |
| 치료 SRMDIS | 12 | 마나→클래스→습득 | CLERIC | 모든 클래스 | single | `cure` disease |
| 개안술 SRMBLD | 12 | 마나→클래스→습득 | CLERIC·PALADIN | 모든 클래스 | single | `cure` blind |
| 전회복 SRVIGO | 12 | 습득→클래스→마나 | CLERIC | 모든 클래스 | room | `heal` |
| 도력반 SRESTO | 0 | 클래스만 | INVINCIBLE↑ 전용(허용 클래스 없음) | 없음 | restore | `restore` |
| 저주해소 SREMOV | 18 | 마나→습득 | 제한 없음 | 모든 클래스 | single | `uncurse` |
| 축지법 STELEP | 20 | 마나→습득 | 제한 없음 | 모든 클래스 | single | `teleport` |

¹ class < CARETAKER는 하루 `fullHealDailyMax(level)`회(최소 10)만 시전한다. 카운터는 `dailyUses.fullHeal`에 영속한다(#232).

- **표 읽는 법**: `gateOrder`에 없는 단계는 판정하지 않는다. 원기회복·해독·저주해소·축지법은 클래스 단계가 없고, 도력반은 마나·습득 단계가 없다. `allowedClasses`는 미지정(제한 없음)과 빈 배열(INVINCIBLE↑ 우회로만 통과)을 구분한다. spell_fail 적용 클래스가 "모든 클래스"여도 `spellFail`의 chance 표 밖 클래스(INVINCIBLE↑)는 굴림 없이 성공한다.
- **대상 없음 문구의 예외(P8)**: 각 항목은 마나·클래스·습득 문구를 싣고, 대상 없음 문구(`noTarget`)는 `targeting`이 `single`·`restore`인 행에만 있다. 전회복(`room`)은 대상 인자를 읽지 않는 오라클 room_vigor(magic8.c:15-74)처럼 대상 인자를 무시하므로 대상 없음 분기가 없고 `noTarget` 키도 없다. 도력반은 자기 시전 불가 문구(`selfForbidden`)를 추가로 싣는다.
- **게이트 ⑧**(`checkSupportGates`): `gateOrder` 순서로 `passesSupportStep`을 불러 첫 실패 문구를 돌려준다(순수, MP 불변). 클래스 단계의 INVINCIBLE↑ 우회는 `gate.ts`의 `passesClassGate`와 같은 규칙이다.
- **대상 해석**(`resolveSupportTarget`, 부작용 없음, 게이트 ⑧ 뒤): 거부는 레지스트리·문서를 건드리지 않고 `error{rule_rejected}`로 끝난다.
  - 사람 지목은 이름(`target`)이든 id(`characterId`)든 같은 단계를 탄다. `resolveNamedPlayer`는 첫 단계(후보 characterId 찾기)만 selector에 따라 이름 리졸버와 id 리졸버 중 하나를 고르고, 이후 자기 판정 → 라이브 → 이름 해석 단계는 같은 코드를 탄다. 방을 떠난 사람의 id는 후보로 찾히지 않아 대상 없음으로 거부한다. 몬스터 id(`instanceId`)는 `room`을 뺀 모든 종류에서 대상 없음이다(자기 시전으로 바뀌지 않는다).
  - `single`: 대상이 없으면 자기 시전. 이름 또는 id를 주면 같은 방 플레이어 리졸버로 찾고, 찾은 id가 시전자면 자기 시전, 다른 플레이어면 타인 시전이다. 못 찾으면(몬스터 이름·몬스터 id 포함) 주문별 대상 없음 문구로 거부한다.
  - `room`(전회복): 대상 인자를 무시하고(떠난 사람의 id나 몬스터 id여도) 방 점유자 중 라이브 플레이어 전원(시전자 포함, 도착 순서)을 대상으로 한다. HP 0 점유자는 목록에서 뺀다(아래 HP 0 대상).
  - `restore`(도력반): 대상이 없으면 class ≥ CARETAKER(10)만 자기 시전을 허용하고 그보다 낮으면 "자신에게 외울수 없습니다."(`selfForbidden`)로 거부한다. 도력반의 클래스 게이트가 INVINCIBLE(9) 이상만 통과시키므로 이 거부에 실제로 닿는 클래스는 INVINCIBLE뿐이다. 대상을 주면 다른 플레이어만 허용하고 자기 자신(이름이든 id든)이나 찾지 못한 경우는 대상 없음으로 거부한다.
  - **HP 0 대상(#234)**: 시전 시점에 실효 HP가 0 이하인 라이브 플레이어는 지원 주문 10종(해제 3종 포함) 모두에서 지목할 수 없는 상태로 다룬다. 사망 처리 중인 대상을 회복·해제하지 않기 위해서다. 실효 HP는 등록된 전투상태의 `hpCurrent`가 있으면 그것, 없으면 라이브 문서 `hpCurrent`다(D10, `applySupportEffect` 기준값과 같은 출처). 판정은 `SupportTargetDeps.hasPositiveHp(characterId)`가 맡고 `isLive`와 분리한다.
    - `single`: 자기 시전(대상 없음·자기 지목)에서 시전자 HP가 0이거나, 타인 지목에서 대상 HP가 0이면(`isLive` 검사 바로 뒤) 주문별 `noTarget` 문구로 거부한다.
    - `restore`: 대상 없음 + class < CARETAKER는 기존대로 `selfForbidden`이 우선한다. 대상 없음 + class ≥ CARETAKER에서 시전자 HP가 0이면 `noTarget`으로 거부한다. 자기 지목은 기존대로 `noTarget`이다.
    - `room`(전회복): 거부 없이 HP 0 점유자(시전자 포함)를 대상 목록에서 뺀다. 목록이 비어도 거부하지 않고 통상 실행한다(D13). 마나 12를 차감한 뒤 `restored`면 대기시간을 걸고 `failed`면 걸지 않는다. 두 결과 모두 대상 반영·`magic:received`·`magic:observed`가 없다.
    - 거부 분기는 게이트 뒤·일일 판정 앞이라 마나·대기시간·일일 카운터가 바뀌지 않는다.
    - HP 0 라이브 대상이 생기는 경로(`hp-zero-findings` 조사, 테스트로 고정): 정상 사망 취소(근접 명중으로 HP<1이어도 마지막 반격 처치면 사망이 취소되는 오라클 D8 동작 — 등록 상태 HP가 음수로 남고 방을 점유), 저장 문서 `hpCurrent: 0` 로드(사망 취소 뒤 저장 스냅샷이 0이라 재접속으로 도달, hydrate → place), 사망 seam 조립 오류 분기(부활 방 미해석 — 몬스터 전투 tick·health-pulse 양쪽). 정상 근접 치사·MMAGIC 시전 치사·독 DoT 치사는 부활 뒤 HP가 0 이하로 남지 않는다. 사망 seam의 "라이브 엔트리 없음" 분기는 대상 해석의 `isLive`가 걸러 HP 0 라이브 대상을 남기지 않는다. 부활 방 미해석 분기의 seam 결함은 별도 이슈로 다룬다.
- **실행**(`castSupport(caster, pietyBonus, spell, ctx, selfCast)`, 순수): 마나 차감(`caster.mpCurrent -= manaCost`, 실행에 들어서면 spell_fail 실패여도 차감, D8) → `failClasses`에 해당하면 `spellFail` 굴림, 실패면 `{kind:'failed'}` → 효과. 회복 4종은 `instantEffects`의 report 디스패치를 거쳐 굴리고, 해제 3종은 굴림 없이 표의 상태를 돌려준다. 회복식이 읽는 컨텍스트는 `HealContext = Pick<CastContext, 'rng' | 'room'>`뿐이다. `pietyBonus`는 `Caster` 6필드가 piety를 노출하지 않아 호출부가 `bonusOf(piety)`를 미리 계산해 넘긴다. 전회복은 한 번 굴린 값을 방 전원에 쓴다.
- **효과 `amount`는 상한 적용 전 굴림값이다.** `heal`·`restore`의 `amount`는 `max(0, 굴림)`이고 최대 HP로 자르기 전 값이라, 클라이언트에 표시되는 값과 실제 HP 증가량이 다를 수 있다. 실제 증가량은 `min(hpMax, hp + amount) - hp`다.
- **대상 반영**(`applySupportEffect(deps, targetId, effect, now, casterId)`, 스펙 시그니처에 `casterId`가 더해졌다): 대상마다 한 번 부른다. 시전자 본인이 대상이어도 같은 함수를 쓴다.
  - 기준값은 등록된 전투상태의 HP·MP가 있으면 그것, 없으면 라이브 문서 값이다(D14). 상한은 `resolveHpMax`·`resolveMpMax`다. `heal`·`restore`는 가산 뒤 상한으로 자르고, `fullHeal`은 `hp = hpMax`, `restore`의 `manaRestored`는 `mp = mpMax`, `cure`는 `clearPoison`·`clearDisease`·`clearBlind`(자원 불변)다.
  - 쓰기 순서는 (전투상태 in-place 갱신) → `applyVitals`로 새 문서 → `liveRegistry.register` → `refreshCombatState`(플래그 재합성 — 개안술이면 PBLIND가 꺼진다, D15) → (대상 ≠ 시전자) `markCharacterDirty` 1회 → 대상 `character:stats` 송신이다. 시전자가 대상이면 마킹·stats는 시전자 응답 단계가 1회씩 맡는다.
  - 반환값은 반영 여부 boolean이다. 라이브 미등록 대상(시전 사이 이탈)은 아무것도 쓰지 않고 로그만 남기고 `false`를 돌려준다. 호출부는 `true`인 대상(시전자 제외)만 `magic:received` 수신자 목록으로 삼는다.
- **핸들러 순서**(`createCastSupport`): ① 전투상태 순수 조립 → `checkSupportGates` → `resolveSupportTarget`(거부 갈래는 부작용 없이 `error{rule_rejected}`, id 반향) → 일일 판정(`spell.dailyLimit`이 있고 class < CARETAKER일 때만, 거부면 부작용 없이 `error{rule_rejected}`) → ② `combatRegistry.register` → `castSupport` → ③ 시전자 마나·일일 카운터를 문서에 되쓰기(`applyVitals` → 같은 `register` 호출에 `dailyUses` 포함) → ④ `restored`이면 대상 반영 → ⑤ 시전자 재조회·`refreshCombatState`·`markCharacterDirty` 1회 → ⑥ 송신. ②~⑥은 `executeSupportSpell`이 `delivery`와 함께 맡고 `{ succeeded, events }`를 돌려준다. 대기시간은 실행기 밖이다 — CAST 래퍼(`createCastSupport`)가 `succeeded`일 때 `stampSpellCooldown`으로 쓴다(공격·버프·디버프 래퍼도 같다). 시전자 = 대상일 때 ③이 ④보다 먼저라 마나 차감 뒤에 회복이 적용된다.
- **재시전 대기시간**: `restored`일 때만 걸고, ④의 `refreshCombatState`가 등록 객체를 교체했을 수 있어 `combatRegistry`에서 **다시 읽은** 상태에 `nextCastAt = now + spellCooldownSeconds(class)`를 쓴다. `failed`와 모든 거부는 걸지 않는다(D11). 효과가 반영됐어도 ⑤의 시전자 재조회가 실패하면(`error{internal}`) `succeeded`가 거짓이라 대기시간을 걸지 않는다. 도력반의 "아무 반응 없음"(`manaRestored: false`)도 성공이라 건다.
- **송신과 응답**: 시전자는 `[magic:cast, character:stats]`를 핸들러 반환으로 받는다(`failed`면 `magic:cast failed`가 첫 항목). 대상 플레이어는 **`character:stats` → `magic:received`** 순서로 받는다(④의 stats가 ⑥의 received보다 먼저). `magic:observed`는 `broadcastToObservers`로 보내되 `alsoExclude`에 received 수신자를 넣어 중복을 막는다. 자기 시전은 시전자 외 방 전원에게 target self, 타인 시전은 시전자·대상을 뺀 방 전원에게 target player, 전회복은 보내지 않는다(시전자 외 전원이 `magic:received`를 받는다). `failed`는 시전자에게만 알린다. 와이어 형태는 [protocol-events.md](protocol-events.md)를 따른다.
- **송신 격리**: 대상 stats 송신(`applySupportEffect`)과 `magic:received`(수신자별)는 `isolateCall`로 감싸고, `magic:observed`는 `broadcastToObservers`가 하위 단계별로 격리한다. 어느 송신이 던져도 남은 대상 반영·대기시간·응답은 이어진다.
- **완치 일일 제한(#232)**: 오라클 `dec_daily(DL_FHEAL)`(misc.c:495)를 `magic/dailyLimit.ts`가 순수 이식한다. `SUPPORT_SPELLS`의 완치 행이 `dailyLimit: 'fullHeal'`과 `messages.daily`를 싣는다(표가 규칙의 단일 출처).
  - **함수**: `fullHealDailyMax(level) = max(10, 10 + trunc((trunc((level+3)/4) - 5)/3))`(C 정수 나눗셈 = 0 쪽 버림). `seoulDayKey(epochSec)`는 Asia/Seoul `YYYY-MM-DD` 키다(D1). `consumeDaily(counter, max, nowEpochSec)`는 날짜 키가 다르면 `{cur: max, lastReset: now}`로 리셋하고, `cur == 0`이면 `allowed: false`, 아니면 `cur - 1`로 `allowed: true`를 돌려준다. 입력 객체를 변형하지 않고 새 객체를 `next`로 돌려준다.
  - **아이템 경로**: 원본이 `dec_daily`를 `how`와 무관하게 먼저 부르고 거부만 CAST에 걸므로, 아이템 경로(마셔·읽어·zap)는 거부 없이 실행기가 시전자 반영 단계에서 카운터를 1 줄인다(`allowed`와 무관하게 `next`를 쓴다). CARETAKER↑는 줄이지 않는다.
  - **판정 위치**: 대상 해석 뒤·마나 차감 전이다(D5). 대상 없음이 일일 거부보다 먼저이고, 일일 거부면 마나·대기시간·카운터가 불변이다. class < CARETAKER에만 적용한다. CARETAKER↑는 판정도 차감도 하지 않는다(D6).
  - **거부 문구**: `당신의 몸이 너무 피곤해 이 주술을 더 이상 펼칠 수 없습니다.`(오라클 원문, `error{rule_rejected}`). 프로토콜 변경은 없다.
  - **벽시계**: 날짜 판정은 핸들러 deps의 `wallClockSec: () => number`(epoch 초)만 읽는다(D8). 프로덕션 기본은 `ws/castWiring.ts` `createCastDeps`의 `systemWallClockSec`이다. 대기시간·플래그 합성에 쓰는 단조 틱 `now`는 날짜 판정에 쓰지 않는다.
  - **영속**: 통과하면 `next` 카운터를 3단계 `applyVitals`와 같은 `liveRegistry.register`로 문서에 쓰고, 5단계 `markCharacterDirty` 1회가 영속한다. 필드는 `dailyUses.fullHeal {cur, lastReset}`(Character 스키마 v7, [persistence.md](persistence.md))이고 최대치는 저장하지 않고 리셋 시점 `level`로 계산한다(D3). 같은 날 레벨이 바뀌어도 잔여 횟수는 유지된다.

#### 저주해소·축지법 (#405)

두 주문은 지원 주문 표의 행이고 게이트·대상 해석·대기시간은 위와 같다. 저항한 축지법만 `restored`여도 대기시간을 걸지 않는다. 시전, 두루마리·물약·막대, 몬스터 대화([`monster-talk.md`](monster-talk.md) §주문 행동)가 같은 규칙을 쓴다. 원본은 `remove_curse`(magic6.c:216-308)와 `teleport`(magic4.c:262-386)다.

**저주해소**는 지원 주문의 순서를 그대로 탄다. `applySupportEffect`의 `uncurse` 갈래가 대상의 **착용품** 가운데 OCURSE인 물건만 그 비트를 끄고(`items/uncurse.ts`) 공포를 지운다. 들고만 있는 물건과 컨테이너 안은 그대로다. 새 소지품과 문서를 한 번에 `register`하고, 바뀐 물건마다 `markObjectDirty`를 1회 부른다. 소지품 화면은 저주 여부를 싣지 않으므로 소지품 이벤트는 보내지 않는다.

**축지법**은 `executeSupportSpell`이 `ws/handlers/executeTeleport.ts`로 넘긴다. 목적지와 저항 규칙은 [`movement-rooms.md`](movement-rooms.md) §공간이동 목적지가 갖는다.

1. 시전자 레벨로 갈 수 있는 방을 모은다. 없으면 도력을 쓰기 전에 `error{internal}`이다.
2. 전투상태 등록 → `castSupport`(도력 → `spell_fail`) → 시전자 도력 반영. 실패는 다른 지원 주문과 같은 `failed` 응답이다.
3. 대상이 다른 사람이면 저항을 본다. 저항하면 대상에게 `magic:received`, 시전자에게 `magic:cast`를 `teleport{resisted: true}`로 보낸다. 도력은 쓰지만 이동·관찰 통지·대기시간·아이템 소비가 없다.
4. 성공하면 목적지를 뽑고 시전자를 확정한 뒤, 대상 `magic:received` → 출발 방 `magic:observed` → 이동(`ws/relocateByTeleport.ts`) 순으로 처리한다. 관찰 통지가 이동보다 앞이라야 관찰자가 이미 나간 사람의 주문을 보지 않는다.
5. 시전자 응답은 `[magic:cast, character:stats]`이고 자기 시전이면 도착 방 `world:room`이 뒤따른다. 옮겨진 다른 사람은 `world:room`을 따로 받는다.

옮기는 데 동의·안전 방·선악·전투 중 판정이 없고, 막는 것은 보마진 저항뿐이다. 출발 방 몬스터의 적 목록과 추종 관계는 지우지 않는다. 모두 원본과 같다.

| 차이 | 원본 | 포트 |
|---|---|---|
| 목적지 추첨 | 될 때까지 다시 뽑는다. 후보가 없으면 서버가 멈춘다 | 후보에서 한 번 뽑는다. 확률은 같다 |
| 대상 없음 | 실패 굴림 뒤라 실패하면 도력을 쓴다 | 대상 해석이 먼저라 도력을 쓰지 않는다(지원 주문 공통) |
| 자기 이름 지목 | 타인 시전 문구가 두 줄 나온다 | 자기 시전이다(지원 주문 공통) |
| 주문별 묘사 줄 | 있음 | 공통 줄(D9) |
| 자기 시전의 도착 순서 | 시전 문구 → 이동 | 도착 방 사람은 같고, 본인은 결과·능력치·새 방 순으로 받는다 |
| 다른 사람을 옮긴 시전자 화면 | 시전 문구가 먼저 | 대상이 나갔다는 방 이벤트가 시전 결과보다 먼저 온다. 반환 이벤트는 핸들러가 끝난 뒤 나가기 때문이다 |
| 대화 시전의 이름 탐색 | 플레이어 이름으로 찾는다 | 늘 대화한 플레이어다(`monster-talk.md` D23) |

#### 디버프 주문 경로 (#230)

게이트 ⑥이 `kind: 'debuff'`로 통과시킨 혼동·실명·이혼대법·백치술·공포·봉합구 6종은 `ws/handlers/castDebuff.ts`(`createCastDebuff`)가 처리한다. 대상은 몬스터와 다른 사람이다(자기 시전은 미연결). 규칙은 `magic/debuffSpells.ts`의 `DEBUFF_CAST_RULES` 표가 데이터로 고정한다. 거부 문구는 오라클 원문에서 앞뒤 개행만 뺀 것이라 마침표 누락(실명·이혼대법 마나)과 띄어쓰기 오타(공포 "존재 하지", 백치술 "않습니다 .")도 그대로다.

| 주문 | 마나 | 판정 순서 | 클래스 하한 | spell_fail | 탐색 | MUNKIL | 적대 | 효과 |
|------|------|----------|------------|------------|------|--------|------|------|
| 혼동 SBEFUD | 10 | 마나→습득 | — | 효과 굴림 전 | 몬스터 → 사람 | "해칠수 없습니다" | 등록 | `befuddle` |
| 실명 SBLIND | 15 | 마나→습득→클래스 | SUB_DM↑ | 효과 굴림 전 | 몬스터 → 사람 | "주술을 걸 수 없습니다" | 등록 | `blind` |
| 공포 SFEARS | 15 | 마나→습득 | — | 효과 굴림 뒤 | 몬스터 → 사람 | "주술을 걸 수 없습니다" | 등록 | `fear` |
| 봉합구 SSILNC | 12 | 마나→습득→클래스 | SUB_DM↑ | 효과 굴림 뒤 | 몬스터 → 사람 | "주술을 걸 수 없습니다" | 등록 | `silence` |
| 이혼대법 SCHARM | 15 | 마나→습득→대련장(방 RSUVIV) | — | 없음 | 사람 → 몬스터 | 검사 없음 | 없음 | `charm` |
| 백치술 SDREXP | 0 | 습득→클래스 | DM↑ | 없음 | 사람 → 몬스터 | 검사 없음 | 없음 | `drainExp` |

- **표 읽는 법**: `gateOrder`에 없는 단계는 판정하지 않는다(백치술은 마나 단계가 없어 마나 0이어도 통과한다). 클래스 하한(`minClass`)은 "그 값 이상이면 통과"이고, 지원 주문의 "허용 클래스 나열 + INVINCIBLE↑ 우회"와 의미가 달라 별도 필드다. 표 단위 테스트가 행마다 리터럴로 대조한다.
- **게이트 ⑧**(`checkDebuffGates`): `gateOrder` 순서로 `passesDebuffStep`을 불러 첫 실패 문구를 돌려준다(순수, MP 불변). 공격 경로의 ⑦ class 0 거부는 거치지 않는다.
- **대상 해석**(`resolveDebuffTarget`, 부작용 없음): 와이어 지목(`target`·`instanceId`·`characterId`)을 `castTargetSelectorOf`가 접은 selector로 판정한다. 모든 거부는 `error{rule_rejected}`이고 마나·rng·대기시간·몬스터를 바꾸지 않는다.

  | selector | 몬스터 먼저(혼동·실명·공포·봉합구) | 사람 먼저(이혼대법·백치술) |
  |----------|-----------------------------------|---------------------------|
  | `none` | 거부 "아직 쓸 수 없는 주문입니다." | 같음 |
  | `name` | 몬스터 리졸버 → 있으면 MUNKIL 검사 → 대상. 없으면 사람 리졸버: 미해석·자기·이름 질의 3바이트 미만이면 주문별 없음 문구, 다른 사람이면 `player` | 사람 리졸버 → 다른 사람이면 `player`(strlen 검사 없음), 자기면 "아직 쓸 수 없는 주문입니다."(D9). 없으면 몬스터 리졸버 → 있으면 대상(MUNKIL 무시), 없으면 주문별 없음 문구 |
  | `creature`(`instanceId`) | id 몬스터 리졸버만. 미해석이면 없음 문구, 있으면 MUNKIL 검사 | id 몬스터 리졸버만. 미해석이면 없음 문구 |
  | `player`(`characterId`) | 미해석·자기면 없음 문구, 다른 사람이면 `player`(길이 검사 없음) | 다른 사람이면 `player`, 자기면 "아직 쓸 수 없는 주문입니다.", 미해석이면 없음 문구 |

  - **안전지대(#319)**: 두 갈래 모두 다른 사람이 대상으로 정해지면 `player`를 돌려주기 직전에 방의 RNOKIL을 본다(`otherPlayerTarget`). 켜져 있으면 공격 주문과 같은 문구 "이 방에선 전투가 금지되있습니다."(`SPELL_PVP_RULES`)로 거부한다. 위 표의 없음·자기 지목 문구가 먼저이고, 몬스터 대상은 이 판정을 하지 않는다. CAST와 읽어·zap·사용이 모두 이 함수로 대상을 정하므로 함께 막힌다. 레벨·선악·패거리는 보지 않는다. 이전의 사람 일괄 거부 상수는 지웠다(D16). 공격 주문 경로의 사람 갈래(`playerTarget`)는 미해석·자기·2바이트 미만이면 주문별 원문(`messages.notFound`), 다른 사람이면 `player`를 돌려준다.
  - **strlen 경계(D8)**: 몬스터 먼저 4종의 이름 질의 사람 탐색은 `eucKrByteLength < 3`이면 없음이다(magic3.c:751, magic8.c:256·377·515 `strlen(cmnd->str[2]) < 3`). 한글 한 글자(2바이트)는 거부된다. 사람 먼저 2종(이혼대법·백치술)과 모든 id 지목(`characterId`)은 길이 검사가 없다(magic8.c:727-740, magic7.c:491-504). 몬스터 리졸버의 가시성 게이트(PDINVI·MINVIS)는 기존 그대로다.
  - MUNKIL 문구는 몬스터 MMALES 비트(`hexFlags.ts`, mtype.h:423)로 대명사 "그"·"그녀"를 고른다(`그를 해칠수 없습니다`·`그에게 주술을 걸 수 없습니다`).
- **실행**(`castDebuff(caster, rule, target, rng)`, 순수 — 유일한 부작용은 시전자 `mpCurrent` write-through): 마나를 차감하고 `failRoll`별 순서로 spell_fail과 효과 핸들러(`debuffEffects.ts`, pure-report)를 부른다. 결과는 `failed`·`resisted`·`applied` 중 하나다.

  | `failRoll` | 순서 |
  |-----------|------|
  | `beforeEffect`(혼동·실명) | 마나 차감 → spell_fail → 실패면 `failed` → 효과 핸들러 → `applied` |
  | `afterEffect`(공포·봉합구) | 마나 차감 → 효과 핸들러(dur 굴림·면역 판정) → spell_fail → 실패면 `failed` → 핸들러 `applied: false`면 `resisted`, 아니면 `applied` |
  | `none`(이혼대법·백치술) | 마나 차감(백치술 0) → 효과 핸들러 → `applied: false`면 `resisted`, 아니면 `applied` |

  공포는 오라클이 dur을 굴린 뒤 spell_fail을 부르므로(magic8.c:329 → :337) 핸들러를 spell_fail보다 먼저 불러 rng 순서를 지킨다. 핸들러가 pure-report라 spell_fail 실패 때 결과를 버려도 상태가 남지 않는다. spell_fail은 기존 `spellFail`이라 chance 표 밖 클래스(INVINCIBLE 이상)는 굴리지 않고 성공한다(D6). 그래서 SUB_DM↑ 전용인 실명·봉합구는 사실상 실패하지 않는다. 굴림 순서·마나 차감 위치는 골든 fixture `debuff_cast.json`이 고정한다.
- **결과별 마나·대기시간·적대**: 마나는 실행에 들어서면 `failed`·`resisted`여도 이미 차감돼 있다. 재시전 대기시간은 `applied`에만 건다(오라클 `cast()`는 주문 함수가 1을 돌려줄 때만 건다, magic1.c:104-112). 적대 등록(`registerEnemy`)은 혼동·실명·공포·봉합구의 `applied`만 한다. 이혼대법·백치술의 `applied`와 모든 `failed`·`resisted`는 등록하지 않는다.
- **몬스터 반영**(`applyDebuffToCreature(creature, outcome, now)`): `applied` 결과를 라이브 `CreatureInstance`에 in-place로 쓴다. 같은 효과를 다시 걸면 flag는 그대로이고 타이머·경험치는 새 값으로 덮어쓴다. 몬스터는 저장 대상이 아니라 마킹이 없다.

  | 효과 | 쓰는 값 | 소비처 |
  |------|--------|--------|
  | `befuddle` | `flags \|= MBEFUD`, `befuddledUntil = now + dur` | 몬스터 근접 피해 `/3`, autonomic 만료. 교란·맹공(직업 전투 기술)도 같은 필드를 쓴다([class-skills.md](class-skills.md)) |
  | `charm` | `flags \|= MCHARM`, `charmedUntil = now + dur`, 시전자 `charmList`에 몬스터 이름 추가(CAST·SCROLL·WAND) | 그 시전자를 표적으로 한 몬스터의 시전·근접 억제([combat](combat.md) §MMAGIC 분기), autonomic 만료 |
  | `fear`·`silence`·`blind` | `flags \|= MFEARS`·`MSILNC`·`MBLIND` | 없음(오라클도 읽는 곳이 없다) |
  | `drainExp` | `experience = (experience ?? 0) - expLoss` (핸들러가 `MIN(loss, exp)`로 잘라 0 미만이 되지 않는다) | 처치 경험치 분배 |

  공포·봉합구의 dur, 혼동의 몬스터 LT_SPELL(`MIN(9, dur)`), 백치술의 `lower_prof`는 쓰지 않는다. 오라클 몬스터 LT_FEARS·LT_SILNC는 아무도 읽지 않고 `CreatureInstance`에 대응 필드가 없으며, 나머지 둘은 포트에 소비처가 없다.
- **관찰자 통지**: 적용 전부와 이혼대법 반탄에 `magic:debuffObserved`를 `broadcastToObservers`로 보낸다(처치가 없어 `killed: false`). spell_fail과 공포 면역은 오라클도 시전자에게만 출력하므로 보내지 않는다. 와이어 형태는 [protocol-events.md](protocol-events.md)를 따른다.
- **핸들러 순서**(`createCastDebuff`): ① 전투상태 순수 조립 → `checkDebuffGates` → (혼동·실명·공포·봉합구) 투명 해제 → 주문명 조회 → ② `resolveDebuffTarget`(거부는 부작용 없이 `error{rule_rejected}`, id 반향) → ③ `combatRegistry.register` → `castDebuff` → ④ `applied`면 `applyDebuffToCreature` → `rule.enmity`면 `registerEnemy` → ⑤ 관찰자 통지 → ⑥ 라이브 엔트리 재조회 → `applyVitals`(MP) → (`applied`) 등록 상태에서 다시 읽어 `nextCastAt = now + spellCooldownSeconds(class)` → `liveRegistry.register` → `refreshCombatState` → `markCharacterDirty` 1회 → ⑦ `[magic:cast(debuffed 또는 failed), character:stats]` 반환. 영역 성장(`applyRealmGrowth`)과 `world:room`은 없다. 디버프는 `offensive_spell`의 `addrealm`을 거치지 않고 처치가 없다.
- **시계**: `now`는 cast 핸들러가 명령당 1회 읽은 절대 틱(`deps.now()`)이다. autonomic이 `befuddledUntil`·`charmedUntil`을 비교하는 월드 틱과 같은 출처라 타이머가 같은 단위로 만료된다.
- **사람 대상 효과**(`ws/handlers/debuffAtPlayer.ts`, `magic/debuffPlayerEffects.ts`의 `applyDebuffToPlayer`): 안전지대(RNOKIL) 방이면 위 대상 해석이 이미 거부해 여기에 오지 않는다(#319). 레벨·선악·패거리는 원본 여섯 함수에 판정이 없어 보지 않는다(D5, 레벨이 낮거나 선한 사람에게도 걸린다). 기존 제한(실명·봉합구 SUB_DM↑, 백치술 DM↑, 이혼대법 대련장 거부)은 그대로다. 시전자 등록 뒤 공격 주문과 같은 `prepareSpellVictim`으로 피해자 전투상태를 재조립해 PRMAGI·레벨을 최신 문서에서 읽고, 라이브 엔트리나 등록 상태가 없으면 효과 전에 `error{internal}`이다. 몬스터와 같은 `failRoll` 순서(위 표)를 쓴다.

  | 효과 | dur·값 | PRMAGI(사람) | 반영 |
  |------|--------|-------------|------|
  | `befuddle` | CAST `intBonus + dice(2,6)`, 아이템 `dice(2,5)` | dur = 3, 아니면 max(5, dur) | 피해자 `nextAttackAt = nextCastAt = now + min(9, dur)` — 덮어쓰기(D10, magic3.c:784-789). `LT_BEFUD`는 사람에게 읽는 곳이 없어 저장하지 않는다 |
  | `blind` | 없음 | 없음 | `grantBlind(INDEFINITE_UNTIL)` — **개안술(SRMBLD)로만 풀린다**. 사망은 풀지 않는다(원본 `die()`가 PBLIND를 지우지 않는다, creature.c:371-526) |
  | `fear` | `computeDebuffDur(SFEARS)` | dur/2 | `grantFear(now + dur)` |
  | `silence` | `computeDebuffDur(SSILNC)`(CAST 3600) | dur/2 | `grantSilence(now + dur)` |
  | `charm` | `computeDebuffDur(SCHARM)` 굴림 뒤 `시전자 level < 피해자 level`이면 반탄(사람은 레벨만 본다) | dur/2 | 피해자 `charmedUntil = now + dur`, 피해자 class < DM이면 시전자 `charmedPlayers`에 피해자 characterId 추가 |
  | `drainExp` | `min(loss, 피해자 experience)` | 없음 | `experience -= loss`. 레벨은 바꾸지 않는다. 같은 양으로 무기 숙련과 마법 영역도 줄인다(`lowerProficiency`, 원본 `lower_prof`, [combat.md](combat.md) §무기 숙련의 하향) |

  문서가 바뀐 효과(실명·공포·봉합구·백치술)는 `liveRegistry.register` → `refreshCombatState`(PBLIND·PFEARS·PSILNC 합성) → `markCharacterDirty`로 반영한다. 혼동·이혼대법은 등록 전투상태 필드만 대입한다. 이혼대법 반탄의 MNOCHA 비트는 사람에게 SUICD와 겹치므로 포트는 의도적으로 사람 반탄 판정에서 뺀다(레벨만 본다, magic8.c:748-756).
- **플레이어 매혹(PCHARM) 비저장(D12, 의도된 차이)**: 사람에게 이혼대법이 걸리면 PCHARM 비트가 아니라 전투상태의 `charmedUntil`(만료 절대 틱, 0 = 매혹 아님)과 시전자 `charmedPlayers`(characterId 목록)로 표현한다. 둘 다 `toCarry`로 재조립·사망 부활을 넘어 이어지고 저장하지 않는다. 원본 목록은 접속 단위(`Ply[fd].extr`)라 재접속하면 사라지고 PCHARM만 남는다. 포트도 다시 로그인하면 `charmedUntil`만 잇고 `charmedPlayers`는 비운다(#426). 서버를 다시 시작하면 둘 다 사라진다. 몬스터 이름 목록 `charmList`와 섞지 않는다. 거부 판정은 `isPlayerCharmRefused`(근접: [combat.md](combat.md) §근접 공격의 사람 대상, 공격 주문: 위 §공격 주문의 사람 대상)다.
- **사람 대상 통지 순서**: 피해자 `magic:debuffReceived` → (문서가 바뀌었으면) `character:stats`, 관찰자 `magic:debuffObserved`(시전자·피해자 제외). 반탄은 시전자 `magic:cast{debuffed, resisted:true}`·피해자 `magic:debuffReceived{resisted:true}`·관찰자 `magic:debuffObserved{resisted:true}`다. spell_fail은 시전자에게만 알린다.
- **범위 밖**: 자기 시전(`none`)과 사람 먼저 2종의 자기 지목은 미연결이다(D9). 이 절의 핸들러 순서는 CAST 경로이고, 아이템(scroll·wand·potion) 경로는 같은 실행기(`executeDebuffSpell`)를 공유한다(아래 §아이템 경로 (delivery) 분기). 투명(PINVIS) 해제는 혼동·실명·공포·봉합구가 오라클대로 하고(위 §투명 해제), 이혼대법·백치술은 오라클도 풀지 않는다.

#### 버프 주문 경로 (#229)

게이트 ⑥이 `kind: 'buff'`로 통과시킨 버프 14종(발광·수호진·성현진·은둔법·은둔감지술·주문감지술·부양술·방열진·비상술·보마진·선악감지·방한진·수생술·지방호)은 `ws/handlers/castBuff.ts`(`createCastBuff`)가 처리한다. 대상은 자기 자신과 같은 방 플레이어다. 몬스터 지목은 이름이든 `instanceId`든 주문별 대상 없음 문구로 거부한다(오라클 14종이 방 플레이어 목록만 찾는다). 규칙은 `magic/buffSpells.ts`의 `BUFF_CAST_RULES` 표가 데이터로 고정한다. 거부 문구는 오라클 원문에서 앞뒤 개행만 뺀 것이라 방한진·수생술의 "존재하지 않습니다 ." 띄어쓰기 오타도 그대로다.

| 주문 | 마나 | spell_fail | 대상 | 전투 중 거부 | 효과 종류 | 습득 문구 | 대상 없음 문구 |
|------|------|-----------|------|-------------|----------|----------|--------------|
| 발광 SLIGHT | 5 | 굴림 | `selfOnly` | — | `light` | 그 주술 | 포트 문구(아래) |
| 수호진 SPROTE | 10 | 굴림 | `selfOrPlayer` | — | `protection` | 그 주술 | 은 |
| 성현진 SBLESS | 10 | 굴림 | `selfOrPlayer` | — | `bless` | 그런 주술 | 이 |
| 은둔법 SINVIS | 15 | 굴림 | `selfOrPlayer` | 있음 | `invisibility` | 그 주술 | 은 |
| 은둔감지술 SDINVI | 10 | 굴림 | `selfOrPlayer` | — | `detectInvisible` | 그런 주술 | 이 |
| 주문감지술 SDMAGI | 10 | 굴림 | `selfOrPlayer` | — | `detectMagic` | 그런 주술 | 이 |
| 부양술 SLEVIT | 10 | 굴림 | `selfOrPlayer` | — | `levitate` | 그런 주술 | 은 |
| 방열진 SRFIRE | 12 | 굴림 | `selfOrPlayer` | — | `resistFire` | 그런 주술 | 이 |
| 비상술 SFLYSP | 15 | 굴림 | `selfOrPlayer` | — | `fly` | 그런 주술 | 이 |
| 보마진 SRMAGI | 12 | 굴림 | `selfOrPlayer` | — | `resistMagic` | 그런 주문 | 은 |
| 선악감지 SKNOWA | 6 | **없음** | `selfOrPlayer` | — | `knowAlignment` | 그런 주문 | 이 |
| 방한진 SRCOLD | 12 | 굴림 | `selfOrPlayer` | — | `resistCold` | 그런 주문 | 이(띄어쓰기 오타) |
| 수생술 SBRWAT | 12 | 굴림 | `selfOrPlayer` | — | `breatheWater` | 그런 주문 | 이(띄어쓰기 오타) |
| 지방호 SSSHLD | 12 | 굴림 | `selfOrPlayer` | — | `earthShield` | 그런 주문 | 이 |

- **표 읽는 법**: 습득 문구 열의 "그 주술"·"그런 주술"·"그런 주문"은 "당신은 아직 ~을 터득하지 못했습니다." 앞의 말이다. 대상 없음 열의 "은"·"이"는 "그런 사람{은|이} 존재하지 않습니다."의 조사다. 마나 부족 문구는 14종 모두 "당신의 도력이 부족합니다."다. 전투 중 거부 문구는 "지금 싸우고 있잖아요..!!."(은둔법)다. 표 단위 테스트가 행마다 리터럴로 대조하고, `effect`·`spellNo`가 `buffEffects.ts`의 등록 14종과 1:1인지 확인한다.
- **게이트 ⑧**(`checkBuffGates`): 14종 모두 마나 → 습득 순서(`BUFF_GATE_ORDER`)로 `passesBuffStep`을 불러 첫 실패 문구를 돌려준다(순수, MP 불변). 클래스 게이트는 없다. 오라클 14종이 클래스를 보지 않고, ⑦ class 0 거부는 공격 경로에만 있다(magic1.c:90-94). 이슈가 적은 `requiredClasses`는 원본 근거가 없어 쓰지 않는다.
- **대상 해석**(`resolveBuffTarget`, 부작용 없음): 지원 경로와 같은 플레이어 지목 규칙을 `ws/playerTargetGates.ts`로 옮겨 공유한다. 모든 거부는 `error{rule_rejected}`이고 마나·rng·대기시간·버프를 바꾸지 않는다.

  | selector | `selfOrPlayer`(13종) | `selfOnly`(발광) |
  |----------|---------------------|-----------------|
  | `none` | 자기 | 자기 |
  | `name`·`player` | 플레이어 리졸버 → 자기면 자기 시전, 라이브 HP > 0인 다른 플레이어면 타인 시전, 아니면 주문별 대상 없음 | 대상을 무시하고 자기 |
  | `creature`(`instanceId`) | 대상 없음 | 대상을 무시하고 자기 |

  - 시전자에게 투명한 사람은 플레이어 리졸버가 후보에서 빼므로(PDINVI 없음) 대상 없음이다. 서수 슬롯도 쓰지 않는다.
  - 은신(PHIDDN) 플레이어는 원본 find_crt처럼 지목 후보에서 빼지 않는다 — 이름·id로 지목되면 버프가 걸리고 관찰 통지에 대상 이름이 실린다(지원 경로와 같은 원본 충실 결정).
  - 자기로 끝나는 모든 분기(대상 없음·자기 이름·자기 id, 발광의 모든 selector)는 시전자 HP가 0 이하이면 거부한다. 사망 처리 중인 대상과의 쓰기 경합을 막는 #234 D9와 같은 이유다. 13종은 주문별 대상 없음 문구로, 발광은 원본에 대상 없음 문구가 없어 포트 문구 `지금은 주문을 외울 수 없습니다.`로 거부한다.
  - 자기 이름·id 지목은 자기 시전이다(오라클은 타인 분기로 들어가 타인용 문구를 낸다. 효과는 같다). 오라클 `strlen < 3` 길이 거부는 두지 않는다.
- **실행**(`castBuff(caster, rule, target, ctx)`, 순수 — 유일한 부작용은 시전자 `mpCurrent` write-through): ① `failRoll`이면 spell_fail을 굴리고 실패면 마나를 차감한 뒤 `failed` ② `inCombatReject`가 있고(은둔법) 전투 중이면 마나 불변으로 `rejected` ③ 마나를 차감 ④ 효과 핸들러가 `until = now + dur`을 기록한 새 `Character`를 만들어 `applied`(`dur`, 시전 방 RPMEXT 여부 `extended` 포함). 은둔법의 전투 중 검사는 spell_fail 뒤라 spell_fail이 실패하면 전투 중이어도 `failed`다. 전투 중 여부(`inCombat`)는 핸들러가 방 몬스터의 `enemies`에 시전자가 있는지(`isFightingInRoom`)로 미리 계산한다. 같은 버프를 다시 걸면 `until`을 새 값으로 덮어쓴다. 굴림 순서·차감 위치는 골든 fixture `buff_cast.json`이 고정한다.
- **지속시간**: `computeBuffDur`(표준 11종)와 `computeSpecialBuffDur`(발광·은둔법·부양술)를 그대로 쓴다. 특수 3종은 오라클 식이 아니라 A6 §11 복원값이다(아래 차이 목록, [magic-progression.md](magic-progression.md) §G7).
- **결과별 마나·대기시간**: 마나는 `failed`에서도 잃고 `rejected`·모든 거부에서는 그대로다. 재시전 대기시간은 `applied`에만 건다(오라클 `cast()`가 1을 돌려받을 때만 건다, magic1.c:104-112). `failed`와 은둔법 전투 중 거부는 걸지 않는다.
- **대상 반영**(`applyBuffEffect(deps, targetId, next, now, casterId)`): 라이브 문서를 재조회해 `buffs`만 옮겨 쓴다(핸들러 입력은 해석 시점 스냅샷이라 다른 필드를 덮지 않는다). 쓰기 순서는 `liveRegistry.register` → `refreshCombatState`(전투상태 flags와 AC 재합성 — 수호진을 받은 전투 중 대상은 다음 판정부터 AC가 바뀐다) → 등록 전투상태의 HP·MP를 `applyVitals`로 반영해 다시 등록 → (대상 ≠ 시전자) `markCharacterDirty` 1회다. `character:stats`는 보내지 않는다. 버프가 스탯 스냅샷 필드(HP·MP·경험치·레벨·스탯·금화)를 바꾸지 않기 때문이다. 라이브 미등록 대상(시전 사이 이탈)은 쓰지 않고 로그만 남기고 `false`를 돌려준다.
- **핸들러 순서**(`createCastBuff`): ① 전투상태 순수 조립(등록 상태 carry) → `checkBuffGates` → 주문명 조회 → ② `resolveBuffTarget`(거부는 부작용 없이 `error{rule_rejected}`, id 반향) → ③ `combatRegistry.register` → `castBuff` → ④ `rejected`면 `error{rule_rejected}` → ⑤ `applied`면 통지(**효과 반영 전**) → ⑥ `applyBuffEffect` → (은둔법) `concealed` → ⑦ 라이브 엔트리 재조회 → `applyVitals`(MP) → (`applied`) 등록 상태에서 다시 읽어 `nextCastAt = now + spellCooldownSeconds(class)` → `liveRegistry.register` → `refreshCombatState` → `markCharacterDirty` 1회 → ⑧ `[magic:cast(buffed 또는 failed), character:stats]` 반환. 영역 성장·적대 등록·`world:room`은 없다. 시전자 = 대상이면 ⑥과 ⑦이 같은 엔트리를 차례로 갱신한다(⑦이 ⑥ 결과를 재조회해 그 위에 MP를 쓴다). 버프 시전은 시전자의 투명을 풀지 않는다(D9).
- **통지**: 반영 전에 보내는 이유는 오라클 은둔법이 문구를 낸 뒤 PINVIS를 켜기 때문이다(magic3.c:472→480, :528→531). 이 시점의 시전자·대상은 아직 투명이 아니라 은둔법 자신의 시전 통지는 걸러지지 않는다. 수신자는 [protocol-events.md](protocol-events.md)의 버프 수신자 표를 따른다.
  - 관찰자 `magic:buffObserved`는 `broadcastToObservers`로 시전자 외 점유자에게 보내되, 시전자 또는 플레이어 대상이 그 관찰자에게 투명(`isInvisibleTo`)이면 그 관찰자를 뺀다. 타인 시전의 대상은 `alsoExclude`로 빼고 따로 받는다.
  - 대상 `magic:buffReceived`는 타인 시전의 대상에게 항상 보낸다. 시전자가 그 대상에게 투명이면 `actor: null`을 싣고 클라이언트가 "누군가"로 그린다.
  - 은둔법이 반영되면 대상의 `world:presence concealed`를 투명을 못 보던 관찰자(PDINVI 없음)에게만 보낸다. 반영 전 대상이 이미 활성 투명이었거나(재시전) 은신(PHIDDN) 중이면 보내지 않는다 — 그 관찰자 목록에 이미 없는 사람의 이름을 내지 않는다.
  - 송신은 격리되어 어느 송신이 던져도 반영·대기시간·응답은 이어진다.
- **클라이언트 문구**: 거부 문구는 서버 표의 원문이고, 성공 묘사·RPMEXT 줄·줄 순서는 클라이언트 `buffMessages.ts` 표가 `effect`별 원문으로 그린다. 오타와 부양술 타인 시전의 "걸 수 없습니다"(오라클은 실제로 걸리는데 반대 문구를 낸다)도 원문 그대로다.
- **효과 소비처**: 버프는 `buffs`와 P-flag만 쓴다. 이미 있는 소비처(수호진 AC·저항·수생·지방호의 위험 방 DoT·브레스 반감·투명 선공 면제·경비 통과·은둔감지의 몬스터·아이템 지목)는 그대로 읽는다. 새 소비처는 만들지 않는다([magic-progression.md](magic-progression.md) §G7).
- **범위 밖(미이식·후속)**: 비행 출구(XFLYSP)·부양 낙하·등반(#199), 주문감지·선악감지의 표시, 보마진의 플레이어 대상 주문 반감(PvP #248), 만료 통지와 DM 만료 예외. 아이템(scroll·wand·potion) 경로는 #205가 연결했다. 투명의 관찰자 이름 가리기("누군가")는 대상 통지(`actor: null`)와 채팅 화자(`chat:said` null 쌍)에만 있고 관찰자 이벤트·presence에는 노출 차단만 한다. 아이템 줍기 관찰 통지 `item:observed`와 잠력격발 관찰 통지 `combat:upDmgObserved`도 같은 필터를 지나 행위자가 투명이면 PDINVI 없는 관찰자에게 보내지 않는다(#259). 방 채팅 `chat:said`의 say·yell·pose 채널은 화자가 수신자에게 투명이면 `speakerCharacterId`·`speakerName`을 둘 다 `null`로 보내고 클라이언트가 `[채널] 누군가: 본문`으로 그린다(#259, 프로토콜 v25). 판정 실패 시에는 가림 쪽으로 처리한다.
  - **바꾸지 않는 경로(#259)**: 잡담 `broadcast` 채널은 원본 command4.c:550이 이름을 `%s`로 찍어 가리지 않는다. 몬스터 선공 `combat:aggro`는 원본 update.c:611-613이 표적을 `%S`로 찍어 이름을 가리지 않으며(io.c:669-671) MDINVI 게이트가 이미 있다(aggro.ts:78). `combat:round`는 플레이어 이름을 싣지 않는다.
  - **원본과 다른 점(#259)**: 줍기·잠력격발은 원본이 "누군가가 …"로 알리지만 포트는 송신을 생략한다(#229 D13과 같음). 채팅은 원본 문장형 대신 `[채널] 누군가: 본문` 한 줄이다.
  - DM 투명(PDMINV)과 감지 관찰자에게 붙이는 "(*)" 표식은 이 경로 범위 밖으로 남는다. 광원·실명 게이트는 방 뷰 변환기에 구현됐고(#129, [world-view.md](world-view.md) §광원·실명 게이트) 이 경로의 관찰 이벤트는 거르지 않는다.

**후속 이슈**: 공격·지원·디버프·버프 어느 표에도 없는 주문(빙의·귀환·소환·추적·천리안·전송)은 이 경로에서 ⑥으로 거부한다. 축지법·저주해소는 **#405 완료**(위 §저주해소·축지법)다. 회복·치유 8종(해독·개안술=영구 실명 해제 포함)은 **#228 완료**(위 §지원 주문 경로), 완치 일일 제한과 HP 0 대상 거부는 **#232·#234 완료**, 디버프 6종은 **#230 완료**(위 §디버프 주문 경로), 버프 14종과 투명 해제·가시성 필터는 **#229 완료**(위 §버프 주문 경로).

### 아이템 경로 (delivery) 분기 (#205)

물약·두루마리·막대는 `마셔`·`읽어`·`zap`·`사용` 명령([items-equipment.md](items-equipment.md) §소비 아이템 사용 명령)이 담긴 주문을 `delivery` `potion`·`scroll`·`wand`로 실행한다. 대상은 플레이어 시전이 연결된 4계열 50종(공격 20·지원 10·버프 14·디버프 6)이고, 미이식 6종(빙의·귀환·소환·추적·천리안·전송)을 담은 아이템은 부수효과 전에 거부한다.

계열별 실행부는 게이트 뒤 단계를 `delivery`와 함께 실행하는 실행기 4개(`ws/handlers/executeOffensiveSpell.ts`·`executeSupportSpell.ts`·`executeBuffSpell.ts`·`executeDebuffSpell.ts`)로 나뉜다. 실행기는 `{ succeeded, events }`를 돌려주고(`succeeded`가 원본 반환 `n`), 대기시간 기록·일일 판정은 CAST 래퍼가, 소비는 아이템 명령 핸들러가 맡는다. 아이템 경로 호출은 `itemUseExecute.ts`가 모은다. 본인 `magic:cast`에는 `delivery`가 실리고, 통지 키가 `cast`가 아니면 `notice`가 실린다([protocol-events.md](protocol-events.md)).

**`spell_fail`**: 원본을 따른다. 읽어·zap은 명령 단계 굴림에 주문 안쪽 굴림이 더해지고(이중), 마셔는 안쪽 굴림만 있다. 안쪽 굴림에서 물약은 회복(SVIGOR)·원기회복(SMENDW)·해독(SCUREP) 3종만 면제된다(`potionFailExempt`). 회복의 야만인·무사 굴림은 비물약 경로에서 복원한다(`itemFailClasses: [BARBARIAN, FIGHTER]`).

| 계열 | 아이템 경로 분기 |
|------|-----------------|
| 공격 | 마나 차감 없음. bns는 지능·숙련 없이 방 상성만 적용한다(상극 방 −5, 같은 realm 방 0, `computeBns`). 대상 없음은 자기 피해(HP 1 클램프, 성공). 물약 자기 대상은 본인 문구만 있고 관찰 통지가 없다. 영역 성장·적대 등록은 경로와 무관하다. 투명(PINVIS)은 실행 직전에 푼다 |
| 회복·치유 | 회복 `max(1, mrand(1,6))`·원기회복 `max(1, dice(2,6))`(보너스 없음), 전회복·도력반·완치는 `how` 무관 식. 완치의 일일 카운터는 아이템 경로에서 거부 없이 줄어든다. 도력반은 클래스 게이트가 없고 대상 없음 자기 시전을 허용하며 이름 지목은 다른 플레이어만 허용한다. 통지 키 `item`·`itemAfflicted`는 본인 문구만 있고 대상·관찰자 통지를 보내지 않으며, `silent`(도력반 두루마리)는 문구가 없다 |
| 저주해소·축지법 | 마나 차감 없음, `spell_fail`은 경로와 무관하게 굴린다(물약 면제 없음). 축지법은 모든 경로가 `cast` 통지라 물약도 방에 알린다(원본 magic4.c:300이 경로를 보지 않는다). 저주해소 물약만 본인 문구 `item`이다. 물약의 소비 관찰 통지는 효과 뒤의 방으로 간다. 저항한 축지법은 소비하지 않는다 |
| 버프 | 마나 차감 없음, 지속시간은 비CAST 고정(`spellDuration.ts`). RPMEXT 강화 표시 `extended`는 CAST에서만 참이다. `spell_fail`·은둔법 전투 중 거부(`inCombatReject`)는 경로와 무관하다. 통지 키 `item`은 물약 문구만 있고 방·대상 통지가 없으며(A군: 수호진·성현진·은둔법·은둔감지술·주문감지술), `itemAnnounced`는 시전자 문구만 비CAST이고 방·대상 통지는 CAST와 같다(B군) |
| 디버프 | 혼동 `dice(2,5)`, 공포 두루마리 `600+mrand(1,15)*10+B*50`·막대 `600+mrand(1,30)*10`, 봉합구 두루마리 `300+mrand(1,15)*10+B*75`·막대 `300+mrand(1,15)*10`, 이혼대법 두루마리 `100+mrand(1,15)*10+B*30`·막대 `100+mrand(1,15)*10`(로컬 표 `ITEM_DEBUFF_DUR_META`, 물약도 막대와 같은 식). 백치술은 두루마리 거부, 막대는 아이템 주사위(`dice(ndice, sdice, pdice)`)로 손실량을 정한다. 대상 없는 디버프는 거부한다(D12) |

**아이템 사전 게이트**: 경로와 무관하게 무작위 없이 거부되는 주문 안쪽 게이트는 `checkItemPreGates(family, delivery, caster, room)`가 부수효과(대기 기록·은신 해제·튕김·명령 단계 `spell_fail`) 전에 판정하고 소비하지 않는다. 지원 표는 행 필드 `itemPreGates`로(전회복: 물약 "주문이 실패했습니다." → 습득 → 직업 → 마나 12, 마나는 읽기만 하고 차감하지 않는다), 디버프 표는 `itemPreGates`로(실명·봉합구 `class`, 이혼대법 `arena`, 백치술 `scrollReject` "그런 주문을 외울수 없습니다.") 표현한다. 공격·버프 계열은 항상 통과한다. CAST 경로는 이 함수를 부르지 않는다(계열별 게이트 ⑧이 맡는다).

### combatTick 연결

combat `createCombatTick`의 `castSpell?` 의존에 `crtSpell`을 주입한다. 프로덕션에서는 `ws/liveWorldWiring.ts`가 조립하는 몬스터 전투 tick의 `castSpell`이 `crtSpell`이며, boot가 그 tick을 `onCombatTick`에 연결한다([live-world-foundation.md](live-world-foundation.md) §몬스터 전투 tick 조립). 트리거(`MMAGIC`이고 `rng(1,100) <= 20`이며 시전 굴림 뒤 `!p` — 매혹 억제)·라운드 순서는 [combat](combat.md)이 담당하며, 이 계층은 seam 반환값(`'cast'`=근접 대체 / `'none'`)만 결정한다. `'cast'`면 그 라운드 근접만 스킵하고 반격은 유지한다.

- **rng 소비 순서**: offensive 실패 경로는 `[시전 확률] → [selectSpell] → [spellFail] → [근접 hit+dice]`다. 성공 경로는 `[시전 확률] → [selectSpell] → [spellFail](chance 행이 있는 클래스만 굴림 소비) → [피해 굴림]`이고 근접은 없다.
- **시전 피해는 시전 전후 표적 HP 차이다.** 라운드 보고의 시전 피해는 `castSpell` 호출 전후의 표적 HP를 비교해 산출한다. `crtSpell`의 반환 계약(`'cast' | 'none'`)은 바뀌지 않는다.
- **시전 치사 시 라운드가 끝난다.** `castSpell` 안에서 표적의 사망 seam이 실행되면(`offensiveSpell`이 사망 seam을 즉시 실행하는 경로), 그 라운드는 근접·반격 없이 끝나고 보고서를 넘긴다. 오라클 `update.c`가 `crt_spell` 뒤 표적 재조회에 실패하면 `end_enm_crt` 후 `continue`하는 것과 같다. 다른 적의 반격도 없다.

## 제약사항 / 범위 밖

- **비-offensive effect 본체**(치유·해독·버프·감지·이동·디버프·유틸 36주문) → **#85 완료**([magic-progression.md](magic-progression.md)). #84는 카탈로그 엔트리(메타데이터)만 확정했다.
- **지속효과 타이머**(protection/bless/invisibility/fear/silence/charm dur) → **#85 완료**(절대-틱 `until` polling 모델).
- **realm 숙련 성장 write**(`addrealm`) → **#85 완료**(PvE 한정 순수 함수). #84는 `mprofic` 읽기만.
- **저항 버프 effect**(resist_fire/cold/magic 등 플래그를 *켜는* 주문) → **#85 완료**. #84는 대상 기존 MRMAGI 플래그에 대한 감산만.
- **학습·전수**(study/teach, `spells[16]` 획득·`spllv` 전수등급) → **#85 완료**. #84는 knowledge 게이트 읽기(`S_ISSET`)만.
- **scroll/potion/wand 아이템 delivery** → **#205 완료**(위 §아이템 경로 (delivery) 분기). 미이식 주문 6종(빙의·귀환·소환·추적·천리안·전송)을 담은 아이템은 연결되지 않았다. 플레이어 대상 공격·디버프 아이템은 pvp-spell-debuff-opening에서 연결됐다(위 §공격 주문의 사람 대상).
- **라이브 플레이어 `cast` 명령 라우팅(공격 주문)** → **#122 완료**(`progress:cast`, 위 §플레이어 시전). **회복·치유 8종** → **#228 완료**(위 §지원 주문 경로). **디버프 6종** → **#230 완료**(위 §디버프 주문 경로). **버프 14종** → **#229 완료**(위 §버프 주문 경로). **축지법·저주해소** → **#405 완료**(위 §저주해소·축지법). 빙의·귀환·소환·추적·천리안·전송 주문의 플레이어 시전은 연결되지 않았다.
- **완치 일일 제한**(`dec_daily(DL_FHEAL)`) → 플레이어 경로 **#232 완료**(위 §지원 주문 경로). 몬스터 자기 치유 경로(`crtSpell`)의 일일 제한은 #106이 담당한다.
- **라이브 플레이어 `read`/`drink`/`zap`/`use` 명령 라우팅** → **#205 완료**([items-equipment.md](items-equipment.md) §소비 아이템 사용 명령).
- **MMAGIO proficiency 기반 시전 확률** → 미이식.

### 오라클과 다른 구현 (as-built)

- **tier5 MAGE 전용 검사 시점(D5) — #221 해소**: 과거 포트는 `applyCastGate`가 마나 소비 전에 class로 막아 마나·굴림 소비가 오라클과 달랐다. 이제 몬스터·플레이어 모두 공통 코어 `castOffensiveAt`에서 오라클 순서(마나 소비 → `spell_fail` → 피해량 주사위(magic1.c:1093) → `class != MAGE && class < INVINCIBLE`이면 차단(1096-1115))를 따른다. 구 `applyCastGate` 기반 class 게이트는 공격 주문 경로에서 쓰지 않는다. #221은 이 변경으로 종결된다.
- **적대 등록 순서(D5 표현 주의)**: 오라클은 적을 등록한 뒤 피해 장부를 누적하고, 포트는 장부 누적 뒤 `registerEnemy`한다. 둘 다 HP 차감·사망 전이고 서로 독립이라 관찰상 동등하다.
- **명중한 대상의 체력 막대(#553)**: 남에게 건 공격 주문이 맞으면 원본(magic1.c:1252)처럼 시전자에게만 막대를 보인다. `magic:cast{hit}`의 `targetHealth`이고 두루마리와 지팡이도 같다. 자신에게 건 공격 주문과 독약의 막대(magic1.c:1000, :1006)는 그리지 않는다. 기준은 [combat.md](combat.md) §대상의 체력 막대다.
- **주문별 묘사 미이식(D9)**: 오라클은 주문별로 다른 시전·피격 묘사를 출력하나, 포트는 `magic:cast`·`magic:observed` 공통 구조 이벤트 하나로 표현하고 문구는 클라이언트 `describeEvent`가 만든다.
- **대명사(D12)**: 성별 플래그(MMALES·PMALES)가 없어 공격 경로 MUNKIL 거부 문구의 대상은 "그것"(근접 공격과 같은 결), 관찰자에게 보이는 자기대상 문구는 "자신에게"로 고정한다. 디버프 경로는 다르다(아래 #230 대명사 항목).
- **MMGONL·MENONL 미적용(D14)**: 마법/비마법 한정 몬스터 플래그를 공격 주문 경로에서 검사하지 않는다. 오라클 `offensive_spell`도 검사하지 않으며, 마법만 통하는 몬스터에 주문이 통하는 것이 원 의도다.
- **공격 주문의 PINVIS 해제(#122 D11 → #229)**: 오라클은 공격 주문 시전 시 시전자의 투명(PINVIS)을 푼다(magic1.c:846-851). 이 경로도 ⑧ 통과 직후에 푼다(위 §투명 해제). PHIDDN은 대기시간 통과 뒤 해제한다(#247, 위 §게이트).
- **default 클래스 spell_fail 굴림 미소비(D6)**: chance 행이 없는 클래스는 포트가 굴림을 소비하지 않는다. 오라클은 `mrand(1,100)`을 먼저 굴린 뒤 `return 0`한다.
- **방 상성은 아이템 경로에도 적용(#205 D9)**: 오라클은 방 상성 블록을 `how`와 무관하게 적용한다(magic1.c:868-891). 포트도 아이템 경로의 bns를 0으로 두고 방 상성만 적용해 상극 방에서 −5로 약화한다.
- **아이템 사전 게이트(#205 D13 확장)**: 오라클은 실명·봉합구 직업, 이혼대법 대련장, 전회복 습득·직업·마나 거부를 주문 함수 안(대기 기록·`spell_fail` 뒤)에서 하므로 아이템이 소비될 수 있다. 포트는 부수효과 전에 원본 문구로 판정하고 소비하지 않는다. 전회복 비불제자의 원본 `return(PROMPT)`(성공 처리되어 소비)는 소비 없는 거부로 바꾼다.
- **아이템 경로 대상 거부 시점(#205 D13)**: 오라클은 대상을 효과 함수 안에서 찾아 대기·`spell_fail` 뒤에 거부한다. 포트는 대상 해석을 부수효과 전에 한다(CAST와 같다). 대상 없는 디버프는 거부하고(D12) 소비하지 않는다.
- **아이템 경로 세부 차이(#205)**: 백치술은 막대에서 ODDICE 여부와 무관하게 항상 아이템 주사위를 쓴다(ODDICE 막대가 데이터에 없다). 공격 주문의 주문별 연출 문구(`magic1.c:930-990`·`:1144-1200`)는 이식하지 않는다. 완치 일일 카운터는 아이템 경로에서 거부 없이 줄고 CARETAKER↑는 줄이지 않는다. 치료·개안술 물약 통지는 원본 비트 AND가 항상 거짓이라 상태와 무관하게 기본 문구다.
- **몬스터 시전의 PINVIS 해제 미이식**: 오라클은 시전 시 caster PINVIS를 해제하나, #84 caster는 몬스터이고 flags가 immutable hex라 cosmetic no-op다. 플레이어 시전 경로는 핸들러가 푼다(위 §투명 해제, `offensiveSpell.ts`는 푸는 일을 하지 않는다).
- **지원 주문: 자기 이름 지목은 자기 시전(#228 D3)**: 오라클은 자기 이름을 타인 분기로 보내 시전자 본인에게 "자신에게"와 "당신에게" 두 문구를 모두 출력한다. 포트는 `single` 주문에서 자기 이름을 자기 시전으로 처리해 같은 결과를 구조화 이벤트 하나(`magic:cast restored` target self)로 표현한다. 도력반만 오라클이 자기 지목을 명시적으로 거부하므로 자기 이름을 대상 없음으로 처리한다. 대상 탐색은 플레이어만 대상으로 하고 몬스터 이름은 대상 없음 거부다(오라클 개안술은 몬스터에 걸면 MBLIND(49) 대신 MMAGIO(42)를 지우는 버그가 있다, magic8.c:158). 이 처리는 D12와 겹쳐 의도한 편차를 하나 만든다. INVINCIBLE이 원기회복에 자기 이름을 지목하면 오라클은 타인 공식(INVINCIBLE 항 없음)으로 굴리지만 포트는 자기 시전 공식(`2*L4 + mrand` 보너스 포함)으로 굴려 회복량이 더 크다. 영향은 INVINCIBLE 한 클래스의 원기회복 한 주문뿐이다.
- **지원 주문: 묘사 문구 미이식(#228 D5)**: 오라클의 주문별 시전·수신 묘사문은 이식하지 않고, 클라이언트 `describeEvent`가 효과별 공통 한 줄(`heal`·`fullHeal`·`restore`·`cure`·`uncurse`·`teleport`)만 만든다. 거부 문구는 주문별 원문을 쓴다(D6).
- **지원 주문: spell_fail과 대상 해석의 순서(#228 D10)**: 오라클은 원기회복·해독 등에서 대상 해석 전에 spell_fail을 굴리나, 포트는 대상 해석(부작용 없음)을 먼저 하고 실행 단계에서 굴린다. 포트 핸들러는 거부 갈래에 부작용을 두지 않는 불변식을 지킨다. 그래서 대상 없음으로 거부되는 시전은 마나·rng를 소비하지 않는다.
- **지원 주문: 재시전 대기시간 거부 갈래(#228 D11)**: 대기시간은 `restored`에만 건다. 오라클은 반환값이 0이 아닐 때 걸어서(magic1.c:103-112) 전회복의 클래스 거부(PROMPT 반환)에도 걸리지만, 포트는 거부 갈래에 부작용이 없어 걸지 않는다. 도력반의 "아무 반응 없음"(마나 미회복)은 성공이라 건다.
- **지원 주문: 전회복 회복량 하한(#228 D13)**: 오라클 room_vigor에는 `MAX(1)`이 없어 신앙 보너스가 음수면 HP가 줄지만, 포트는 `amount = max(0, 굴림)`으로 HP가 줄지 않게 한다.
- **지원 주문: 원기회복 INVINCIBLE 보너스(#228 D12)**: 자기 시전에만 붙인다(`mendHeal`의 `selfCast`). 오라클 타인 시전 공식에는 `class >= INVINCIBLE` 항이 없다. 몬스터 자기치유는 `selfCast`가 미지정(= true)이라 동작이 바뀌지 않는다.
- **지원 주문: PINVIS 해제 없음(#228 D16)**: 지원 시전은 투명을 해제하지 않는다. 오라클 지원 10종 함수에도 `F_CLR(ply_ptr, PINVIS)`가 없어 같다. 은신(PHIDDN)은 공격 주문과 같이 대기시간 통과 뒤 해제한다(#247). 지원 대상 거부여도 풀린다.
- **완치 일일 제한: 최대치 계산 시점(#232 D3)**: 오라클은 접속 초기화(`player.c:61-67`)에서 접속 시 레벨로 `max`를 계산해 두고 리셋이 그 값을 쓴다. 포트는 `max`를 저장하지 않고 리셋 시점의 `level`로 계산한다. 세션 중 레벨이 바뀐 채 자정을 넘기면 포트는 새 레벨 기준으로, 오라클은 재접속 전까지 옛 레벨 기준으로 리셋한다. 같은 날 안의 레벨 변경은 잔여 횟수를 바꾸지 않는다.
- **완치 일일 제한: CARETAKER↑ 카운터(#232 D6)**: 오라클은 `dec_daily`를 먼저 호출해 CARETAKER↑도 카운터가 움직이지만(거부만 안 된다) 그 `max`는 접속 시 재계산되지 않는 저장 잔존 값이다. 포트는 CARETAKER↑에서 판정도 차감도 하지 않아 카운터가 불변이다. 거부에는 영향이 없어 관찰 결과가 같다(관찰 불가 차이).
- **완치 일일 제한: 날짜 비교(#232 D7)**: 오라클은 `tm_yday`만 비교해 정확히 1년 뒤 같은 날을 같은 날로 본다. 포트는 Asia/Seoul 연-월-일을 비교해 이 1년 주기 오판을 이식하지 않는다. 시간대는 서버 로컬이 아니라 Asia/Seoul로 고정한다(D1).
- **지원 주문: HP 0 대상 거부(#234 D9)**: 오라클 회복 주문은 대상 hp를 검사하지 않는다. 포트는 실효 HP 0 이하의 대상을 주문별 대상 없음으로 거부하고(단일·자기·도력반), 전회복은 거부 없이 대상 목록에서 뺀다. 사망 처리 중인 대상(정상 사망 취소·저장 문서 hp 0·조립 오류 분기로 방에 남은 대상)과 회복이 경합하지 않게 하는 가드다. 거부 분기는 마나·대기시간·일일 카운터가 불변이다.
- **디버프 주문: 대상 해석이 먼저(#230, #228 D10 승계)**: 오라클 혼동·실명·공포·봉합구는 모두 대상 탐색 전에 spell_fail을 굴린다(magic3.c:699-703, magic8.c:215-219·337-339·475-477). 실명·공포·봉합구는 마나도 탐색 전에 잃고(magic8.c:215-223·328-330·466-468), 혼동은 spell_fail 실패 때만 탐색 전에 잃는다. 공포는 dur까지 탐색 전에 굴린다(magic8.c:328-336). 이혼대법·백치술은 탐색 전에 dur·loss를 굴린다(magic8.c:688-690, magic7.c:483-484). 포트는 부작용 없는 대상 해석을 먼저 하므로 대상 거부는 마나·rng를 쓰지 않고, 이혼대법 dur·백치술 loss도 대상 해석 뒤에 굴린다. 대상이 정해진 뒤의 굴림 순서는 오라클과 같다.
- **디버프 주문: 백치술 몬스터 탐색 버그 수정(#230 D5, loud divergence)**: 오라클 백치술은 몬스터 탐색에서 `find_crt(…, cmnd->str[2], cmnd->str[2])`로 서수 인자 자리에 문자열 포인터를 넘긴다(magic7.c:497-498). `find_crt`는 `match == val`일 때만 찾으므로 as-shipped 백치술은 몬스터를 찾지 못하고 항상 "그런 사람이 존재하지 않습니다 ."를 낸다. 포트는 형제 함수 다섯 곳(`cmnd->val[2]`)처럼 서수를 넘겨 몬스터를 찾는다. DM 전용 주문이라 일반 플레이어에게 영향이 없다.
- **디버프 주문: 자기 시전 미연결(#230 D3)**: 오라클은 대상 없이 시전하면 6종 모두 자기에게 건다(`cmnd->num == 2`). 포트는 자기 시전을 다루지 않아 "아직 쓸 수 없는 주문입니다."로 거부한다. 이 거부는 대상 해석 단계라 은신은 풀리고 마나·대기시간은 불변이다. 이혼대법·백치술에서 자기 이름·id 지목도 같은 문구로 거부한다(오라클은 자기 검사 없이 자신에게 건다, pvp-spell-debuff-opening D9).
- **디버프 주문: 안전지대의 사람 대상 거부(#319)**: 오라클 여섯 함수에는 안전지대 판정이 없어 근접 공격과 공격 주문이 막히는 방에서도 디버프는 걸린다. 포트는 운영 정책(2026-12-25)에 따라 RNOKIL 방에서 다른 사람에게 거는 여섯 종을 CAST와 아이템 모두 거부한다. 운영자도 예외가 아니다. 거부하면 도력·대기시간·아이템·대상이 그대로이고 대상과 관찰자에게 알리지 않는다. CAST는 대상 해석 전에 은신을 풀고 혼동·실명·공포·봉합구는 투명도 푸므로 거부돼도 풀린 채다(다른 대상 거부와 같다). 아이템 경로는 대상 해석이 사전 게이트보다 먼저라 직업·대련장·백치술 두루마리 거부보다 안전지대 문구가 먼저 나온다. 몬스터가 거는 대화 주문은 그대로다.
- **디버프 주문: PINVIS 해제(#230 → #229)**: 오라클 혼동·실명·공포·봉합구는 탐색 전에 시전자 투명을 풀고, 이 경로도 ⑧ 통과 직후 대상 해석 전에 푼다(위 §투명 해제). 이혼대법·백치술은 오라클도 풀지 않는다. 은신(PHIDDN)은 ⑥을 통과한 모든 시전에서 대기시간 통과 뒤 푼다.
- **디버프 주문: 매혹 목록(#257, #230 OQ3 해소)**: 오라클 이혼대법은 시전자의 매혹 목록에 몬스터를 넣고(`add_charm_crt`), 그 몬스터는 시전자를 표적으로 할 때 시전·근접을 모두 하지 않는다. 포트는 `PlayerCombatState.charmList`로 이식한다. 목록은 세션 단위이고 저장하지 않으며(재조립 넘김 `toCarry`로 유지, 사망 부활에도 이어짐), 몬스터 이름을 키로 쓴다. 이혼대법 적용 시(CAST·SCROLL·WAND) 추가하고, 몬스터가 처치되면 처치자 목록에서 그 이름 하나를 지운다. 정리는 사망 seam을 넓히지 않고 처치자를 쥔 세 처치 지점(반격·오프너·공격 주문)에서 `forgetCharmOnKill`로 한다([combat](combat.md) §MMAGIC 분기). MCHARM 만료 때는 지우지 않는다(오라클과 같다). 플레이어 대상 매혹(PCHARM)은 별도 필드(`charmedPlayers`·`charmedUntil`)로 이식했다(위 §사람 대상 효과). DM 매혹 목록 조회(`*charm`)는 범위 밖이다.
- **디버프 주문: 대명사(#230 D7)**: 공격 경로는 "그것"으로 고정하지만(위 D12), 디버프 MUNKIL 문구는 몬스터 `flags`의 MMALES 비트로 "그"/"그녀"를 고른다. 인스턴스 `flags`가 디스크 hex를 그대로 싣고, "그것를"로는 문장이 깨지기 때문이다.
- **디버프 주문: 혼동 "혼비백산합니다." 문구 없음(#230)**: MBEFUD 몬스터 근접의 피해 `/3`은 이미 있지만 라운드 통지에 오라클의 문구가 없다. 이 토픽은 추가하지 않는다.
- **디버프 주문: 묘사 문구(#230 D13)**: 거부 문구는 서버 표의 오라클 원문이고, 적용·반탄·면역 묘사는 클라이언트 `describeEvent`가 주문별 오라클 원문으로 그린다. 백치술 손실량은 오라클도 대상에게만 출력하므로 시전자 문구에 싣지 않는다.
- **버프 주문: 대상 해석이 먼저(#229, #228 D10 승계)**: 오라클 13종은 대상 탐색 전에 spell_fail을 굴려 마나를 잃으므로, spell_fail 실패가 대상 없음보다 먼저 나오는 경우가 있다. 포트는 부작용 없는 대상 해석을 먼저 하므로 대상 거부는 마나·rng를 쓰지 않는다. 대상이 정해진 뒤의 굴림·차감 순서는 오라클과 같다. 대상 해석은 은둔법의 전투 중 검사보다도 먼저다(오라클은 전투 중 검사가 대상 탐색 앞, magic3.c:439-447·:495). 그래서 전투 중에 없는 대상을 지목해 은둔법을 걸면 원본의 "지금 싸우고 있잖아요..!!." 대신 대상 없음 문구가 나온다. 대상 통지는 반영 전에 보내므로(magic3.c:472→480), 해석과 반영 사이에 대상이 라이브 레지스트리에서 빠지면 통지는 이미 나간 상태다. 동기 경로라 사실상 도달할 수 없지만, 이때 "대상 통지도 보내지 않는다"는 토픽 스펙 §3.7 문구와는 다르다.
- **버프 주문: 자기 이름 지목은 자기 시전(#229 D4)**: 오라클은 타인 분기로 들어가 시전자 본인에게 타인용 문구를 낸다. 효과는 같다.
- **버프 주문: 특수 지속시간 3종(#229 D6, A6 §11)**: 발광은 오라클 연산자 우선순위 때문에 항상 600초이고, 은둔법(`1200+B*600`)·부양술(`2400+B*600`)은 MAX 하한이 없다. 포트는 발광을 레벨 스케일식으로, 은둔법·부양술에 MAX(300) 하한을 복원한 값을 쓴다([magic-progression.md](magic-progression.md) §G7). 골든 fixture `buff_cast.json`은 두 값이 다른 행의 note에 오라클 값을 남긴다.
- **버프 주문: 투명 행위자·대상의 관찰자 통지(#229 D13)**: 오라클은 투명을 못 보는 관찰자(PDINVI 없음)에게 "누군가 …"로 알린다. 포트는 시전자 또는 플레이어 대상이 투명이면 그 관찰자에게 관찰자 이벤트를 보내지 않는다(이름을 가리지 않고 노출만 막는다). 투명 이동자의 `moved-in`·`moved-out` presence도 같다. 공격·공격 주문·지원·디버프의 관찰자 통지가 같은 필터를 지난다.
- **버프 주문: 대상 통지의 "누군가"(#229 D20)**: `magic:buffReceived`·`magic:received`는 시전자가 수신자에게 투명이면 `actor: null`로 보내 클라이언트가 "누군가"로 그린다. 오라클이 PDINVI 수신자에게 이름 뒤에 붙이는 "(*)" 표지는 싣지 않는다.
- **버프 주문: 발광 HP 0 시전자 거부(#229 D21)**: 발광은 대상 탐색이 없어 원본에 거부 문구가 없다. 포트는 사망 처리와의 쓰기 경합을 막으려고 포트 문구로 거부한다.
- **버프 주문: 은둔감지 획득·상실의 목록 갱신(#229)**: 오라클은 방을 표시할 때마다 판정하므로 은둔감지술을 받는 즉시 투명 점유자·MINVIS 몬스터·OINVIS 아이템·XINVIS 출구가 보인다. 포트는 다음 `world:room` 스냅샷에서 반영된다. 은둔감지 만료도 같다.
- **버프 주문: 은둔법 자기 관찰자 문구(#229 D16)**: 오라클은 `%M`에 이름 문자열을 넘겨 출력이 정의되지 않는다(magic3.c:472-474). 포트는 시전자 이름으로 그린다.
- **버프 주문: 만료 통지 없음·DM 예외 없음·투명 만료의 목록 복귀(#229)**: 오라클은 만료 때 본인 문구(발광은 방에도)를 내고 DM은 투명·감지·비행 등이 만료되지 않는다. 포트는 `isBuffActive` polling으로 만료되어 통지가 없고 DM 예외도 없다. 투명이 만료되어도 관찰자 목록 델타가 없어 다음 `world:room` 스냅샷에서 목록에 돌아온다(PHIDDN 만료와 같다). 만료 통지는 후속이다.

### 확정 스펙과 달라진 점 (#405)

| 스펙 | 구현 | 이유 |
|---|---|---|
| 와이어 변경은 공유 패키지와 클라이언트만 바꾼다 | 서버 `applySupportEffect.ts`의 `nextVitals`에도 두 kind 갈래를 함께 넣었다 | 빠짐없는 switch라 union만 넓히면 서버 타입 검사가 깨진다 |
| 고칠 테스트 표에 없던 전수 단언 | `events.magic.test.ts`의 kind 정확 일치, `monsterCast.gates.test.ts`의 주문 수(31·24), `talkDeps.test.ts`의 키 목록, `talk.cast.test.ts`의 주문 상수와 의존 fixture를 고쳤다 | 전체 목록을 고정하는 테스트라 두 주문이 들어오면 바뀐다 |
| 대화 `afterResponse`는 HP가 1보다 작을 때만 있다고 보는 property 테스트를 언급하지 않음 | 축지법 성공도 허용하도록 고쳤다 | 대화 축지법은 응답 뒤에 이동한다 |
| 실데이터 대화 분류의 `nothing`을 0으로 단언한다 | 그 줄을 지웠다 | 집계 함수가 없는 갈래의 키를 만들지 않는다 |
| `TalkHandlerDeps`의 `spellWorld`는 대화 시전과 함께 넣는다 | 이동 의존을 만들 때 먼저 조립했다 | 대화 실행기도 `applySupportEffect`를 부르고 그 함수가 `spellWorld`를 요구한다 |
| `executeTeleport.ts`는 파일이 커지면 뺀다 | 처음부터 빼고, 공통 단계 함수를 `supportSpellSteps.ts`로 옮겼다 | 두 실행기가 서로 import하면 순환이 생긴다 |
| `liveWorldWiring.ts`·`describeEvent.ts`의 기준 줄 수 | 실측 값으로 바로잡았다 | 상한 800줄에는 여유가 있다 |
| 통합 테스트와 문서를 한 단위로 묶는다 | 둘로 나눴다 | 작업 유형이 다르다 |

## 관련 문서

- 오라클: `docs/notes/game-analysis-20260625/a6-magic.md`(§1~4·§10), `legacy/muhan/src/magic1.c`(offensive_spell)·`magic8.c`(spell_fail)·`update.c:654`(crt_spell)·`global.c:571-659`(spllist·ospell)
- 의존 스펙: [combat.md](combat.md)(`CastSpellSeam`·death seam·`CreatureInstance` operand) · [stats-core.md](stats-core.md)(파생 스탯·`bonusOf`) · [progression.md](progression.md)(MP 재생 — #84는 소비만) · [golden-fixture-harness.md](golden-fixture-harness.md)(오라클 fixture 규약)
- 아이템 사용 명령(마셔·읽어·zap·사용): [items-equipment.md](items-equipment.md) §소비 아이템 사용 명령
- 이름 조회: [name-matching.md](name-matching.md)(`spellByName` 규칙 본체 — 완전일치 우선·모호 거부)
- 확장 계층: [magic-progression.md](magic-progression.md)(E6b-2 #85 — spell store·학습·성장·타이머·비-offensive effect·몬스터 self-heal)
- 플레이어 시전 와이어: [protocol-commands.md](protocol-commands.md)(`progress:cast`)·[protocol-events.md](protocol-events.md)(`magic:cast`·`magic:observed`·`magic:received`·`magic:debuffObserved`·`magic:pvpReceived`·`magic:pvpObserved`·`magic:debuffReceived`·`magic:buffReceived`·`magic:buffObserved`·`world:unveiled`)
- 완료: #122(공격 주문 라이브 시전) · #228(회복·치유 8종 라이브 시전, 프로토콜 v15) · #232(완치 일일 제한, Character 스키마 v7) · #234(지원 시전 HP 0 대상 거부) · #230(디버프 6종 몬스터 대상 라이브 시전, 프로토콜 v22) · #229(플레이어 버프 시전 14종·투명 해제·투명 가시성 필터, 프로토콜 v24) · #405(축지법·저주해소, 프로토콜 v79)
- 후속: #106(라이브 command 라우팅, 몬스터 자기 치유 일일 제한) · DM 투명 방 표시 게이트(#533 트랙, 광원·실명 몫은 #129 완료)

## Decisions

| Decision | Rationale |
|---|---|
| 매혹 목록 키: 몬스터 이름(문자열) | 원본 조회(`is_charm_crt`)가 `strcmp`로 이름을 비교한다. 같은 이름의 다른 개체도 MCHARM이면 억제된다. 원본 삭제(`del_charm_crt`)는 포인터 일치 노드를 지우는데, 이름 키에서는 같은 이름 항목 하나를 지우는 것으로 근사한다. 포인터를 담지 않으므로 댕글링 노드는 생기지 않는다 |
| 매혹 목록 저장: 저장하지 않음(라이브 전투상태) | 원본 목록은 `Ply[fd].extr`(접속 단위 부가 구조)에 있고 플레이어 파일에 쓰지 않는다 |
| 매혹 목록 위치: `PlayerCombatState.charmList` + 재조립 넘김 | 소비 지점(몬스터 라운드)의 표적 타입이고, 세션 동안 유지되는 다른 라이브 전투값과 같은 넘김 경로를 쓴다 |
| 굴림 소비: 시전 확률·근접 명중 굴림은 억제 여부와 무관하게 한다 | 원본은 굴림 뒤 `!p`로 막는다. 굴림 순서가 같아야 같은 시드에서 이후 굴림 결과가 원본과 맞는다 |
| 근사 제거: MCHARM blanket no-cast 삭제 | 원본은 매혹한 사람이 아닌 표적에게는 MCHARM이어도 시전한다 |
| 정리 범위: 처치자 목록에서만 삭제하고 만료 때는 삭제하지 않음 | 원본은 `die()`에서 처치자 목록만 지우고, MCHARM 만료(`update.c:277`)는 플래그만 지운다. 억제는 MCHARM을 함께 요구하므로 남은 이름은 MCHARM이 없으면 효과가 없다 |
| 플레이어 매혹: 시전자 `charmedPlayers`(characterId) + 피해자 `charmedUntil`, 저장하지 않음(pvp-spell-debuff-opening D12) | 원본 목록은 접속 단위라 재접속하면 사라지고 목록 없이는 거부가 일어나지 않는다. 이름 키로 몬스터 `charmList`와 섞으면 동명 몬스터·사람이 충돌하므로 분리한다. 소비는 근접(`command5.c:121-128`)·공격 주문(`magic1.c:1080-1084`) 거부다. 사망이 매혹을 지우지 않는다(`creature.c:371-526`) — `toCarry`가 부활 너머로 잇는다 |
| 디버프 사람 대상의 안전지대: 막는다(#319 D1) | 2026-12-25 운영 정책이고 원본과 다르다. 전투가 금지된 방에서는 해로운 주문도 걸 수 없어야 한다 |
| 디버프 사람 대상의 레벨: 낮은 사람에게도 허용한다(#319 D2) | 2026-12-25 운영 정책이고 원본과 같다 |
| 디버프 사람 대상의 선악·패거리: 보지 않는다(#319 D3) | 정책으로 정한 것이 안전지대뿐이고 원본 여섯 함수에도 판정이 없다 |
| 디버프 안전지대 판정의 자리: 대상 해석 안(#319 D4) | 부르는 곳마다 두면 새 경로가 빠뜨릴 수 있다. 부작용이 일어나기 전이기도 하다 |
| 운영자의 디버프 시전: 안전지대에서 똑같이 막는다(#319 D5) | 공격 주문의 안전지대 판정에도 예외가 없다 |
| 이혼대법 사람 반탄은 레벨만 본다 | 원본 MNOCHA 비트는 사람에게 SUICD로 겹치므로 포트가 뺐다 |
| 사람 spell_fail은 마나를 차감한다(쿨다운 없음) | 원본 `offensive_spell` 순서(magic1.c:1086-1091)대로 게이트 뒤에서 마나를 차감한다 |
| 사람 일괄 거부 상수 삭제(D16) | 사람 대상이 모두 열려 소비처가 없다 |
| 공격 주문 PvP 게이트: `checkPvpGate`에 주문 규칙표(`SPELL_PVP_RULES`)를 넘긴다(D1) | 원본 판정이 근접과 다르다(magic1.c:1048-1077 vs command5.c:175-201). 패거리·`check_war` 구조는 같으니 한 함수에서 차이만 표로 둔다 |
| 공격 주문 게이트 위치: 투명 해제·대상 해석 뒤, 마나 차감·spell_fail 앞(D2·D3) | 원본 :846 → :1020 → :1048 → :1086 순서. 안전지대·저레벨 보호 거부도 반환 0으로 보고 쿨다운을 걸지 않는다 |
| 사람 대상 마법저항: PRMAGI면 `dmg -= trunc(dmg*2*min(50, piety + effectiveIntelligence)/100)`, 재-clamp 없음(D4) | magic1.c:1117-1121 |
| PvP 게이트는 읽기만 하고 재조립·등록은 실행 단계에서 한다(D6) | 아이템 경로가 부수효과 전에 같은 판정을 써야 하고, 거부 갈래가 피해자 레지스트리를 바꾸지 않아야 한다 |
| 아이템 경로 게이트: 대상 해석 직후·부수효과 전, 거부면 미소비(D7) | 원본도 반환 0이라 소비하지 않는다 |
| 이름 질의 길이: 공격 주문 `eucKrByteLength < 2`, 몬스터 먼저 디버프 `< 3`이면 없음, 사람 먼저 2종·id 지목은 검사 없음(D8) | 원본 magic1.c:1035, magic3.c:751, magic8.c:256·377·515 |
| 사람 먼저 디버프 2종의 자기 지목: 미연결 문구로 거부(D9) | 자기 대상 디버프가 범위 밖이므로 같은 문구로 묶는다 |
| 혼동 사람 효과: 공격·시전 대기를 `now + min(9, dur)`로 덮어쓴다(D10) | magic3.c:784-789가 덮어쓴다. `LT_BEFUD`는 사람에게 읽는 곳이 없어 저장하지 않는다 |
| 처치 시 응답 순서: 실행기 결과의 `afterResponse`를 최외곽 핸들러가 자기 응답(소비 포함) push 뒤 실행(D11) | 반환 이벤트는 핸들러 종료 뒤 송신되므로 사망 통지가 앞서지 않게 한다 |
| 와이어: 새 이벤트 3종, `magic:cast`·`magic:observed`·`magic:debuffObserved`는 불변(D14) | `magic:observed`의 `player` 대상은 지원 주문용으로 killed를 금지하므로 넓히지 않는다 |
| 영어 매혹 거부 문구 "You just can't bring yourself to do that."를 그대로 싣는다(D15) | 원문 충실 |
| 클라이언트는 PvP 마법 이벤트를 원본 문장으로 그린다(D18) | `magic:*` 이벤트는 원본 문장 관례다 |
| 근접 매혹 거부: 피해자 조회 뒤·은신 해제 전, "당신은 {이름}을/를 너무 좋아해서 그럴수 없습니다.", 거부되지 않으면 피해자 목록에서 공격자 제거(D13) | command5.c:121-128. `%S%j`는 [이름의 받침으로 고른다](transport-shell.md#이름-뒤-조사) |
| PROTOCOL_VERSION 44(D17) | 서버 이벤트 유니온에 세 갈래가 생긴다. 병렬 토픽(room-view-visibility-filter)이 43을 먼저 썼다 |
| 저주해소·축지법은 지원 주문 표의 행이다(#405 D1·D2) | 대상, 도력 차감, 실패 굴림, 통지 구조가 지원 주문과 같다. 시전·아이템·대화가 같은 표를 읽는다 |
| 축지법 추첨: 조건을 통과한 방에서 균등하게 한 번 뽑고, 후보가 없으면 도력을 쓰기 전에 내부 오류(#405 D3) | 다시 뽑기와 확률이 같다. 원본의 상한 없는 반복은 단일 스레드 서버를 멈출 수 있다 |
| 축지법 목적지: RNOTEL과 레벨만 보고, 타인 시전도 시전자(몬스터 포함) 레벨로 거른다(#405 D4·D5) | magic4.c:306-317·364-370. 사적인 방은 데이터에서 모두 RNOTEL이다 |
| 축지법 타인 시전: 동의·안전 방·선악·전투 중 판정이 없고 보마진 저항만 막는다(#405 D6) | 원본에 없다. 귀환의 전투 거부는 귀환 명령의 규칙이다 |
| 축지법 저항: 시전자와 대상에게만 `teleport.resisted`로 알린다. 도력은 쓰고 대기시간·소비·관찰 통지는 없다(#405 D7·D11) | magic4.c:341-347이 문구 둘을 내고 0을 돌려준다. 도력이 줄어 능력치를 함께 보내야 해서 오류로 싣지 않는다 |
| 저주해소 저장: 착용품 개체의 플래그를 끄고 물건 문서를 저장 표시한다. 원형과 미착용품은 그대로다(#405 D8) | 원본은 `ready[]`의 개체만 바꾸고 개체는 플레이어 파일에 저장된다 |
| 축지법 통지: 모든 경로가 `cast`다(#405 D9) | magic4.c:300이 경로를 보지 않고 방에 알린다. `item`으로 두면 방 통지가 사라진다 |
| 와이어: `supportEffectSchema`에 kind `uncurse`·`teleport`를 더하고 새 이벤트는 두지 않는다(#405 D10) | 이 union 하나가 시전·대상·대화 이벤트에 모두 실린다 |
| 축지법 이동: 귀환과 같은 출구 없는 `relocateOccupant`를 쓰고, 관찰 통지를 이동보다 먼저 보낸다(#405 D12·D13) | 숨은 사람의 도착을 알리지 않는 규칙을 방 출입 방송이 갖고 있다. 순서를 뒤집으면 관찰자가 이미 나간 사람의 주문을 본다 |
| 대화 축지법은 `afterResponse`에서 이동한다(#405 D14) | 대화 응답 줄이 새 방 화면보다 먼저여야 한다 |
| 축지법은 출발 방 몬스터의 적 목록과 추종 관계를 지우지 않는다(#405 D15) | 원본에 정리 코드가 없다. 도망과 같다 |
| 대화 시전 계획의 `unported` 갈래를 남긴다(#405 D16) | 자원에 없는 카탈로그 주문이 데이터로 들어올 때의 방어선이다 |
| 단계 판정의 위치(#407): `magic/castSteps.ts`에 둔다 | 규칙 표와 기본 판정이 이미 `magic/`에 있고, `ws/`와 `talk/`가 모두 import할 수 있다 |
| 단계 판정을 합치는 범위(#407): 한 단계의 판정까지만 합친다 | 플레이어는 첫 실패의 문구가, 몬스터는 통과 여부만 필요하다. 순회까지 합치면 쓰지 않는 결과를 만든다 |
| 공격 주문의 마나·습득 단계(#407): 공용 단계 판정에 넣지 않는다 | 이미 기본 판정을 함께 쓰고 표에 `gateOrder`가 없다 |
| 사람 대상 주문의 공용 단계: 게이트 입력과 피해자 준비만 한 곳에 둔다 | 통지와 되쓰기는 원본부터 차례가 달라, 합치면 갈래를 나누는 인자만 는다 |
| `사용`이 읽어·zap에서 받은 `undefined`는 로그 없이 그대로 돌려준다 | 처치 응답을 이미 보낸 정상 결과다 |
| `사용`이 그 밖의 명령에서 `undefined`를 받으면 `error{internal}`로 답한다 | 빈 응답이면 기다리던 명령이 끝나지 않은 것처럼 보인다 |
