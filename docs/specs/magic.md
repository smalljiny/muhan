# magic — 마법 코어 (카탈로그·시전·공격 데미지)

> 무한의 단일 주문 함수를 effect(순수 효과)와 delivery(진입 경로 어댑터)로 분리하고, 주문 카탈로그를 선언 데이터로 외부화하며, CAST 시전 게이트·공격 주문 20종 데미지·몬스터 시전 확장 지점(seam)을 확정하는 마법 계층(E6b-1, 이슈 #84).

## 개요

무한의 마법은 **단일 주문 함수 집합을 네 진입 경로(CAST·SCROLL·POTION·WAND)가 공유**하는 구조다. 원본은 주문 하나가 `int fn(caster, cmnd, how)`이고 `how`만 바꿔 재사용하며, 시전자가 플레이어든 몬스터든 같은 함수를 탄다 — 몬스터 마법조차 `crt_spell`이 몬스터를 시전자 자리에 넣어 동일 함수를 CAST 경로로 호출한다. 핵심 비대칭은 **마나·클래스·주문지식 게이트가 전부 `how==CAST` 조건**이라는 점이다. 아이템 경로는 이 게이트를 우회하고 대신 소모·`spell_fail` 굴림으로 게이트된다.

이 계층은 그 구조를 **effect/delivery 분리**(ADR 전역 불변식 3)로 재설계한다. `how==CAST` 4중 조건 분기는 `CastContext.gated` 단일 boolean으로 접히고, 주문 원본(`global.c`의 `spllist`·`ospell` 정적 테이블)은 선언 카탈로그로 외부화된다. 공식·수치·게이트 *의미*는 콘텐츠로 충실히 이식하고, 함수 포인터 테이블·인라인 게이트·선형 탐색은 원작의 구현 방식이므로 재설계한다.

**#84의 범위**는 마법 시스템의 핵심 절반이다:
- CAST delivery 경로 + 공격 계열 effect 20종 + 시전 게이트 + 몬스터 시전 seam.
- 카탈로그는 **전체 56+20 메타데이터**를 확정하되, 비-offensive 36주문의 effect 본체는 후속(#85)으로 미룬다(엔트리는 존재).
- delivery **추상 인터페이스**(`gated` 플래그)는 정의하되 scroll/potion/wand **아이템** 어댑터 본체는 #86이 담당한다.

결과는 이미 머지된 전투 코드([combat](combat.md)) 위에서 **cast → 공격 데미지 → 사망**이 end-to-end로 동작하는 독립 배포 단위다.

## 구조

카탈로그(선언 데이터)는 몬스터·플레이어·향후 클라이언트가 공유하므로 `shared`에, effect·게이트·데미지 산술은 라이브 인스턴스·RNG를 소비하므로 `server`에 둔다. 골든 fixture는 E8 오라클 하네스에 둔다.

| 위치 | 모듈 | 책임 |
|------|------|------|
| `packages/shared/src/magic/` | `catalog.ts` | 주문 카탈로그 선언 테이블 — `SPELL_CATALOG`(56)·`OSPELL_GRID`(20)·`REALM`/`SPELL_NO` 상수·`spellByNo`/`ospellOf` O(1) 조회. read-only 메타데이터 단일 출처. |
| `packages/server/src/magic/` | `caster.ts` | `Caster` 추상(몬스터·플레이어 공유 6필드) + `toCaster` 오버로드 어댑터. |
| | `castContext.ts` | `CastContext` — `ResolveContext` + `gated` 한 필드. |
| | `dispatch.ts` | `SpellDispatch<H>` — 주문번호 → 핸들러 O(1) 디스패처. 비-offensive는 `NOT_IMPLEMENTED` 마커. |
| | `gate.ts` | 시전 게이트 — `evaluateGate`(순수)·`applyCastGate`(마나 소비). |
| | `spellFail.ts` | 클래스별 `spell_fail` chance 테이블·굴림 + `rollsSpellFail` 전사계 집합 predicate. |
| | `mprofic.ts` | realm 원시 누적경험치 → 0-110 숙련 백분율(read-only). |
| | `offensiveSpell.ts` | 공격 주문 20종 데미지 effect — bns·방상성·마법저항·death 실행. |
| | `crtSpell.ts` | MMAGIC 몬스터 시전 seam — 주문 선택·게이트(`evaluateGate`)·offensive 시전(`castOffensiveAt` 위임). |
| | `castOffensive.ts` | 몬스터·플레이어 공통 공격 주문 시전 코어(#122) — `castOffensiveAt`(대상 시전)·`castOffensiveSelf`(자기대상). |
| | `castCooldown.ts` | `spellCooldownSeconds(class)` — 시전 성공 뒤 재시전 대기시간 간격(3/0/5초). |
| `packages/server/src/ws/` | `castGates.ts` | 플레이어 시전 사전 게이트 ①~⑥(`checkSpellGates`)·⑦·⑧(`checkCasterGates`), 둘을 합친 `checkCastGates`, 대상 해석(`resolveCastTarget`). 부작용 없음. |
| | `handlers/cast.ts` | `progress:cast` 핸들러 — 게이트·대상 해석·실행·관찰자 통지·반영·응답. |
| | `index.ts` | server magic 공개 배럴(카탈로그는 shared 소유라 재노출 안 함). |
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
WAND ──────┘    ctx = { gated, room, rng, now, death seam, ledger }
```

- **`CastContext`** = `ResolveContext`(전투 해석 컨텍스트) + `gated` boolean. rng·room·now·death seam·ledger를 전투와 공유해 컨텍스트 표류를 막는다.
- `gated=true`(CAST)면 마나·클래스·knowledge 게이트가 활성화되고, `gated=false`(아이템)면 세 게이트를 전부 우회한다 — 콘텐츠(아이템 효과)를 규칙(시전 자격)으로 막지 않는다는 A6 §1 의미를 보존한다.
- **#84 구현**은 CAST delivery + offensive effect 20 + 몬스터 seam이다. 아이템 delivery 본체는 #86.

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

**bns 계산**(`computeBns`, gated 한정): `intBonus + trunc(mprofic(class, realm, osp.realm) / K)` 뒤 방 상성 보정. `K`는 `bonusType`별 나눗수(1→10, 2→6, 3→4). 방 상성은 osp.realm과 방 realm 플래그(RWATER/RFIRER/RWINDR/REARTH)를 대조해 동일 realm이면 강화(`×2`), 상극(물↔불·바람↔땅)이면 약화(`min(-bns, -5)`)한다.

**데미지 적용 순서**(`applySpellDamage`, magic1.c:1096-1170 원본):

1. `dmg = max(1, dice(ndice, sdice, pdice+bns))` — `max(1)`은 저항 前.
2. **마법저항 감산** — creature 대상이 MRMAGI 플래그 보유 시만: `dmg -= trunc(dmg*2*min(50, piety+int)/100)`. `piety+int≥50`이면 완전 무효(dmg 0). 재-clamp 금지(0 데미지 보존). 플레이어 대상은 piety store가 없어 미발동(dead branch 회피).
3. no-op 가드 — `hpBefore < 1`(이미 사망)이면 차감·death·ledger 없이 반환(재진입 death 재실행 방지).
4. 오버킬 캡 `m = min(hpBefore, dmg)`(저항 後·차감 前).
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

### 공통 시전 코어 (`castOffensive`)

몬스터(`crtSpell`)와 플레이어(`progress:cast` 핸들러)가 같은 코어를 쓴다(#122). 호출자가 `evaluateGate`(mana·knowledge)를 먼저 끝내고 코어는 게이트를 다시 검사하지 않는다. CAST(`gated=true`) 전용이며 아이템 delivery(#86)는 이 코어를 거치지 않는다.

**`castOffensiveAt(caster, casterId, target, spellNo, osp, ctx)`** — 순서가 계약이다(magic1.c:1086-1132).

1. 불변식 검사(`osp.spellNo === spellNo`, 핸들러 존재)를 부수효과 前에 끝낸다. 위반이면 마나·난수를 건드리지 않고 throw한다.
2. 마나 소비 `mpCurrent -= osp.mp`(write-through).
3. `spellFail` 굴림. 실패하면 `{kind:'failed'}`(마나 소비 유지).
4. `offensiveSpell` — 피해 주사위 → tier5 도술사 검사(gated 한정) → 마법저항 → 오버킬 캡 → 장부 누적(`accumulateDamage`) → 적대 등록(`registerEnemy`) → HP 차감 → 사망 seam. 도술사 검사에 걸리면 `{kind:'mage-only'}`, 아니면 `{kind:'hit', outcome}`이다.

`registerEnemy`는 creature 대상 명중에서 장부 누적 직후·HP 차감과 사망 seam 前에 시전자를 적대 리스트에 올린다.

**`castOffensiveSelf(caster, spellNo, osp, selfState, ctx)`** — 플레이어 자기대상(magic1.c:894-1015). 대상 경로와 같은 `computeBns`(방 상성 포함)·도술사 판정을 쓰되 `spell_fail`·마법저항·장부·성장·사망이 없다. 순서는 피해 주사위(`max(1)`) → 도술사 검사(걸리면 `{kind:'mage-only'}`, HP·MP 불변) → HP 차감 → **마나 소비(피해 뒤)** → HP가 1 미만이면 1로 클램프(`{kind:'self', dmg, clampedToOne}`)다. 자기대상은 사망하지 않는다.

### 플레이어 시전 (`progress:cast`)

`ws/handlers/cast.ts`가 공통 코어를 라이브 월드에 연결한다. 마나·`spell_fail`·피해·적대 등록·사망은 코어가 맡고 핸들러는 라이브 상태 조회·결과 사상·되쓰기만 한다.

**사전 게이트 ①~⑧**(`ws/castGates.ts`, 부작용 없음, 첫 실패에서 멈춘다). ①~⑥은 `checkSpellGates`가 플래그·방·등록 상태의 `nextCastAt`만으로 판정하고, ⑦·⑧은 `checkCasterGates`가 조립된 `Caster`로 판정한다. 핸들러는 ⑥을 통과한 뒤에야 `assemblePlayerCombatState`로 전투상태를 조립하므로, 앞 단계에서 거부되는 시전은 장비 페어링·스탯 변환 비용을 치르지 않는다:

| # | 게이트 | 거부 문구 |
|---|--------|----------|
| ① | 실명(PBLIND) | 아무것도 보이지 않습니다! |
| ② | 침묵(PSILNC) | 한마디도 할수 없습니다! |
| ③ | 주문명 해석(`spellByName` — 완전일치 우선·유일 접두) | 그런 주문은 존재하지 않습니다. / 펼치실 주문의 이름이 이상하군요. |
| ④ | 방 RNOMAG | 주술을 출수 하는데 실패 하셨습니다. |
| ⑤ | 재시전 대기시간(`now < nextCastAt`만 거부) | N초동안 기다리세요. (1초면 "1초만") |
| ⑥ | 비-공격 주문(`ospellOf === undefined`, D16) | 아직 쓸 수 없는 주문입니다. |
| ⑦ | class 0(D8) | 당신은 공격주문을 쓸 수 없는 직업을 갖고 있습니다. |
| ⑧ | 마나 → 습득(`evaluateGate`, 마나 미소비) | 당신의 도력이 부족합니다. / 당신은 아직 그런 주문을 터득하지 못했습니다. |

⑥은 ⑦·⑧보다 앞이다 — 비-공격 주문은 마나 비용이 정의되지 않아 ⑧을 평가할 수 없다. 오라클의 대기시간 통과 뒤 PHIDDN 해제(magic1.c:86)는 게이트에서 하지 않는다(#122 D10).

**대상 해석**(`resolveCastTarget`): `target` 없음 → 자기대상. 있으면 몬스터를 **먼저** 찾고(MUNKIL이면 "당신은 그것을 공격할 수 없습니다."), 없으면 플레이어를 찾는다. 자기 자신 지목은 없음("그런 것은 여기에 존재하지 않습니다.")으로 처리하고(D15), 다른 플레이어는 PvP 경로가 없어 근접 공격과 같은 문구로 거부한다(D2).

**재시전 대기시간**(`spellCooldownSeconds`): CLERIC·MAGE·CARETAKER 3초, DM·SUB_DM 0초, 그 외(INVINCIBLE 포함) 5초(magic1.c:103-112). **`hit`·`self`에만** 걸고 `failed`·`mage-only`·거부에는 걸지 않는다. 시각은 등록 전투상태의 `nextCastAt`에 두며 **영속하지 않는다**(D6) — 재접속하면 초기화된다.

**반영 순서**: 라이브 엔트리 재조회(사망 seam이 엔트리를 교체했을 수 있다) → `applyVitals`(HP·MP) → (`hit`) `applyRealmGrowth`([magic-progression.md](magic-progression.md) §G3, D13) → (`hit`·`self`) `nextCastAt` 갱신 → `liveRegistry.register` → `refreshCombatState` → `markCharacterDirty` 1회. 와이어 형태·응답 순서는 [transport-protocol.md](transport-protocol.md)를 따른다.

**후속 이슈**: 비-공격 주문 36종은 이 경로에서 ⑥으로 거부한다. 회복·치유 8종(해독·개안술=영구 실명 해제 포함, v0.2.0)은 #228, 버프 14종과 PINVIS 해제는 #229, 디버프 6종은 #230이 담당한다.

### combatTick 연결

combat `createCombatTick`의 `castSpell?` 의존에 `crtSpell`을 주입한다. 프로덕션에서는 `ws/liveWorldWiring.ts`가 조립하는 몬스터 전투 tick의 `castSpell`이 `crtSpell`이며, boot가 그 tick을 `onCombatTick`에 연결한다([live-world-foundation.md](live-world-foundation.md) §몬스터 전투 tick 조립). 트리거(`MMAGIC && !MCHARM && rng(1,100) <= 20`)·라운드 순서는 [combat](combat.md)이 담당하며, 이 계층은 seam 반환값(`'cast'`=근접 대체 / `'none'`)만 결정한다. `'cast'`면 그 라운드 근접만 스킵하고 반격은 유지한다.

- **rng 소비 순서**: offensive 실패 경로는 `[시전 확률] → [selectSpell] → [spellFail] → [근접 hit+dice]`다. 성공 경로는 `[시전 확률] → [selectSpell] → [spellFail](chance 행이 있는 클래스만 굴림 소비) → [피해 굴림]`이고 근접은 없다.
- **시전 피해는 시전 전후 표적 HP 차이다.** 라운드 보고의 시전 피해는 `castSpell` 호출 전후의 표적 HP를 비교해 산출한다. `crtSpell`의 반환 계약(`'cast' | 'none'`)은 바뀌지 않는다.
- **시전 치사 시 라운드가 끝난다.** `castSpell` 안에서 표적의 사망 seam이 실행되면(`offensiveSpell`이 사망 seam을 즉시 실행하는 경로), 그 라운드는 근접·반격 없이 끝나고 보고서를 넘긴다. 오라클 `update.c`가 `crt_spell` 뒤 표적 재조회에 실패하면 `end_enm_crt` 후 `continue`하는 것과 같다. 다른 적의 반격도 없다.

## 제약사항 / 범위 밖

- **비-offensive effect 본체**(치유·해독·버프·감지·이동·디버프·유틸 36주문) → **#85 완료**([magic-progression.md](magic-progression.md)). #84는 카탈로그 엔트리(메타데이터)만 확정했다.
- **지속효과 타이머**(protection/bless/invisibility/fear/silence/charm dur) → **#85 완료**(절대-틱 `until` polling 모델).
- **realm 숙련 성장 write**(`addrealm`) → **#85 완료**(PvE 한정 순수 함수). #84는 `mprofic` 읽기만.
- **저항 버프 effect**(resist_fire/cold/magic 등 플래그를 *켜는* 주문) → **#85 완료**. #84는 대상 기존 MRMAGI 플래그에 대한 감산만.
- **학습·전수**(study/teach, `spells[16]` 획득·`spllv` 전수등급) → **#85 완료**. #84는 knowledge 게이트 읽기(`S_ISSET`)만.
- **scroll/potion/wand 아이템 delivery** → **#86**. #84는 `gated` 추상 인터페이스만 정의.
- **라이브 플레이어 `cast` 명령 라우팅(공격 주문)** → **#122 완료**(`progress:cast`, 위 §플레이어 시전). 비-공격 주문 36종의 플레이어 시전은 #228(회복·치유 8종)·#229(버프 14종)·#230(디버프 6종)이 담당한다.
- **라이브 플레이어 `read`/`drink`/`zap` 명령 라우팅** → 별도 command dispatcher 토픽(#86). #84는 순수 seam만 제공.
- **MMAGIO proficiency 기반 시전 확률** → 미이식.

### 오라클과 다른 구현 (as-built)

- **tier5 MAGE 전용 검사 시점(D5) — #221 해소**: 과거 포트는 `applyCastGate`가 마나 소비 前에 class로 막아 마나·굴림 소비가 오라클과 달랐다. 이제 몬스터·플레이어 모두 공통 코어 `castOffensiveAt`에서 오라클 순서(마나 소비 → `spell_fail` → 피해량 주사위(magic1.c:1093) → `class != MAGE && class < INVINCIBLE`이면 차단(1096-1115))를 따른다. 구 `applyCastGate` 기반 class 게이트는 공격 주문 경로에서 쓰지 않는다. #221은 이 변경으로 종결된다.
- **적대 등록 순서(D5 표현 주의)**: 오라클은 적을 등록한 뒤 피해 장부를 누적하고, 포트는 장부 누적 뒤 `registerEnemy`한다. 둘 다 HP 차감·사망 前이고 서로 독립이라 관찰상 동등하다.
- **주문별 묘사 미이식(D9)**: 오라클은 주문별로 다른 시전·피격 묘사를 출력하나, 포트는 `magic:cast`·`magic:observed` 공통 구조 이벤트 하나로 표현하고 문구는 클라이언트 `describeEvent`가 만든다.
- **대명사(D12)**: 성별 플래그(MMALES·PMALES)가 없어 MUNKIL 거부 문구의 대상은 "그것"(근접 공격과 같은 결), 관찰자에게 보이는 자기대상 문구는 "자신에게"로 고정한다.
- **MMGONL·MENONL 미적용(D14)**: 마법/비마법 한정 몬스터 플래그를 공격 주문 경로에서 검사하지 않는다. 오라클 `offensive_spell`도 검사하지 않으며, 마법만 통하는 몬스터에 주문이 통하는 것이 원 의도다.
- **PHIDDN·PINVIS 해제 없음(#122 D10·D11)**: 오라클은 시전 시 시전자의 은신(PHIDDN, 대기시간 통과 뒤)·투명(PINVIS)을 해제하나, 이 경로는 해제하지 않는다. PHIDDN·PINVIS 해제는 buff 계열과 함께 #229로 이월한다.
- **default 클래스 spell_fail 굴림 미소비(D6)**: chance 행이 없는 클래스는 포트가 굴림을 소비하지 않는다. 오라클은 `mrand(1,100)`을 먼저 굴린 뒤 `return 0`한다.
- **방 상성 gated 접기**: 오라클은 방 상성 블록을 게이트 밖에 둬 아이템 경로에도 약화(-5)를 적용하나, 이 포트는 상성까지 gated로 접는다. #84엔 아이템 caster가 없어(realm=[0,0,0,0] seam) 그 edge는 관측 불가하며, 아이템-경로 상성은 #86이 실 delivery와 함께 정밀화한다.
- **PINVIS 해제 미이식**: 오라클은 시전 시 caster PINVIS를 해제하나, #84 caster는 몬스터이고 flags가 immutable hex라 cosmetic no-op다. 플레이어 시전 경로(#122)도 해제하지 않으며 #229로 이월한다(위 #122 D10·D11).

## 관련 문서

- 오라클: `docs/notes/game-analysis-20260625/a6-magic.md`(§1~4·§10), `legacy/muhan/src/magic1.c`(offensive_spell)·`magic8.c`(spell_fail)·`update.c:654`(crt_spell)·`global.c:571-659`(spllist·ospell)
- 의존 스펙: [combat.md](combat.md)(`CastSpellSeam`·death seam·`CreatureInstance` operand) · [stats-core.md](stats-core.md)(파생 스탯·`bonusOf`) · [progression.md](progression.md)(MP 재생 — #84는 소비만) · [golden-fixture-harness.md](golden-fixture-harness.md)(오라클 fixture 규약)
- 이름 조회: [name-matching.md](name-matching.md)(`spellByName` 규칙 본체 — 완전일치 우선·모호 거부)
- 확장 계층: [magic-progression.md](magic-progression.md)(E6b-2 #85 — spell store·학습·성장·타이머·비-offensive effect·몬스터 self-heal)
- 플레이어 시전 와이어: [transport-protocol.md](transport-protocol.md)(`progress:cast`·`magic:cast`·`magic:observed`)
- 후속: #86(E6d-1 아이템 delivery) · #106(라이브 command 라우팅) · #228(회복·치유 8종) · #229(버프 14종·PINVIS 해제) · #230(디버프 6종)
