# 이혼대법 매혹 목록 이식 Spec

**Status**: Draft
**Date**: 2026-12-19
**Author**: @smalljiny
**Issue**: #257

> **Scope**: 플레이어가 몬스터에게 건 이혼대법(SCHARM)의 효과를 원본 매혹 목록(charm list)으로 이식한다. 플레이어별 매혹 목록의 추가·조회·삭제, 몬스터 라운드에서 "매혹한 시전자"를 표적으로 할 때의 시전·근접 억제, 몬스터 사망 시 목록 정리를 다룬다. 기존 MCHARM 근사(누구에게도 시전하지 않음)를 대체한다.

## 1. Overview

### 1.1 Background

- #230(PR #256)으로 플레이어가 몬스터에게 이혼대법을 걸 수 있게 됐다. 성공하면 몬스터에 MCHARM 플래그와 `charmedUntil` 타이머가 붙고, autonomic이 만료 때 MCHARM을 지운다(`world/autonomic.ts:104-108`, 원본 `update.c:277-278`).
- 원본은 같은 성공 시점에 몬스터 이름을 **시전자의 매혹 목록**에 넣는다(`magic8.c` `charm()` 안 `add_charm_crt(crt_ptr, ply_ptr)`). 목록은 접속 세션 부가 구조 `Ply[fd].extr->first_charm`에 있는 몬스터 이름 연결 리스트다(`creature.c:715-800`). 저장되지 않는다.
- 원본 몬스터 라운드(`update.c:343-383`)는 첫 적(표적)이 방에 있으면 `p = is_charm_crt(crt_ptr->name, att_ptr) && F_ISSET(crt_ptr, MCHARM)`을 계산한다.
  - 시전: `F_ISSET(MMAGIC) && mrand(1,100) <= n && !p` — 확률 굴림은 하고, `p`면 시전하지 않는다.
  - 근접: `mrand(1,20) >= n && !p` — 명중 굴림은 하고, `p`면 빗나감 분기(`당신은 %M의 공격을 피했습니다.`)로 간다.
- 원본 `die(crt_ptr, att_ptr)`(`creature.c:360-361`)는 몬스터가 죽으면 **처치한 플레이어**의 목록에서 그 몬스터 이름을 지운다.
- 포트는 목록이 없어 MCHARM이면 표적과 무관하게 시전을 건너뛰고(굴림 미소비), 근접은 그대로 한다(`combat/combatTick.ts:403-408`). 차이는 `docs/specs/magic.md:471`과 `docs/specs/combat.md:402-404`에 기록돼 있다.

### 1.2 Purpose

매혹된 몬스터가 원본처럼 "자기를 매혹한 사람"에게만 시전·근접을 하지 않게 한다. 다른 플레이어에게는 평소대로 시전·근접한다. 굴림 소비 순서도 원본과 맞춘다.

### 1.3 Coupling Rationale

목록 추가(시전 경로), 목록 소비(몬스터 라운드), 목록 정리(사망)는 한 상태의 생애주기다. 추가만 병합하면 효과가 없고, 소비만 병합하면 목록이 늘 비어 기존 근사보다 약해진다(MCHARM 몬스터가 모두에게 시전). 한 PR로 묶는다.

## 2. Goals

1. 플레이어별 매혹 목록(몬스터 이름 집합)이 라이브 전투 상태에 있고, 접속 세션이 끝나면 사라진다(저장하지 않음).
2. 이혼대법이 몬스터에게 적용되면(전달 경로 CAST·SCROLL·WAND) 시전자 목록에 그 몬스터 이름이 들어간다. 이미 있으면 중복으로 넣지 않는다.
3. 몬스터 라운드에서 표적이 매혹 목록에 그 몬스터 이름을 가진 플레이어이고 몬스터에 MCHARM이 있으면:
   - MMAGIC 시전 확률 굴림을 한 뒤 시전하지 않는다.
   - 근접 명중 굴림을 한 뒤 빗나감으로 처리한다(빗나감 통지는 기존 빗나감 경로와 같다).
4. 표적이 매혹한 사람이 아니면 MCHARM 몬스터도 평소대로 시전·근접한다. 기존 MCHARM blanket no-cast 근사를 제거한다.
5. 몬스터가 플레이어에게 처치되면 그 처치자의 목록에서 그 몬스터 이름을 지운다.
6. `docs/specs/magic.md`·`docs/specs/combat.md`의 미이식 서술(OQ3)을 이식된 동작으로 고친다.

## 3. Architecture

### 3.1 상태 위치

- 매혹 목록은 `PlayerCombatState`에 `charmList: readonly string[]`(몬스터 이름, 추가 순서)로 둔다. 몬스터 라운드의 표적이 `PlayerCombatState`라 소비 지점에서 바로 읽을 수 있다.
- 재조립 이월(`toCarry`/`CombatStateCarry`)에 포함해 HP·MP처럼 세션 동안 유지한다. `Character` 스키마와 저장소에는 넣지 않는다.
- 세션 종결로 전투상태 등록이 사라지면 목록도 사라진다(원본 `extr`는 접속 단위).
- 목록 연산은 순수 함수로 둔다: `addCharm(list, name)`(없을 때만 끝에 추가, 새 배열), `isCharmed(list, name)`, `removeCharm(list, name)`(첫 일치 하나 제거 — 원본 `del_charm_crt`가 첫 일치 노드 하나를 지운다).

### 3.2 추가 — 디버프 실행부

`executeDebuffSpell`(`ws/handlers/executeDebuffSpell.ts`)의 "몬스터 반영" 단계에서 결과가 `applied`이고 효과가 `charm`이면, 시전자 전투상태의 `charmList`에 `addCharm(…, creature.name)`을 적용해 등록 상태를 갱신한다. 원본은 `how`가 CAST·SCROLL·WAND일 때만 목록에 넣는다. POTION은 원본에서 자기 전용이라 몬스터 대상 경로가 없다.

### 3.3 소비 — 몬스터 라운드

`combat/combatTick.ts`의 MMAGIC 분기와 근접 단계에서:

1. 라운드마다 `p = isCharmed(target.charmList, creature.name) && F_ISSET(creature.flags, MCHARM)`을 1회 계산한다.
2. 시전: `F_ISSET(MMAGIC)`이면 `rng(1, 100)`을 굴리고, `roll <= 확률 && !p`일 때만 시전한다(`!MCHARM` 조건 삭제).
3. 근접: 명중 굴림을 그대로 한 뒤, `p`면 명중 결과를 빗나감으로 바꾼다. `targetAction`의 두 근접 분기(일반 표적의 `resolveAttack`, 사망 취소 상태 표적의 `rollHit`)에 똑같이 적용한다. 빗나감이면 피해·특수공격(브레스·경험치 흡수·중독·질병·실명 등) 굴림을 하지 않는다. 원본에서 이 굴림들은 모두 명중 블록 안에 있다.
4. 반격 순서·사망 판정·자동 도주 판정 등 나머지 라운드 진행은 바꾸지 않는다.

### 3.4 정리 — 몬스터 사망

원본 `die(crt, att)`처럼 몬스터가 플레이어에게 처치될 때 **그 처치자**의 `charmList`에서 몬스터 이름을 `removeCharm`한다. 처치자를 아는 지점(플레이어 근접·반격 처치, 시전 처치)에서 정리하고, 처치자가 없는 사망(자연 소멸 등)은 목록을 건드리지 않는다. 현재 `fireCreatureDeath` seam은 `(dead, room, now)`로 처치자를 받지 않는다. seam을 확장할지, 처치 지점(근접·반격·시전)에서 정리할지는 기존 사망 seam의 구조를 따라 구현 계획에서 정한다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 키 | 몬스터 이름(문자열) | 원본 목록 노드는 몬스터 포인터를 담지만 조회(`is_charm_crt`)는 `strcmp(cp->crt->name, charmed)`로 이름을 비교한다. 같은 이름의 다른 개체도 MCHARM이면 억제된다 — 원본 조회 동작 그대로 둔다. 원본 삭제(`del_charm_crt`)는 포인터 일치 노드를 지우는데, 이름 키에서는 같은 이름 항목 하나를 지우는 것으로 근사한다. 포인터를 담지 않으므로 다른 경로로 사라진 몬스터를 가리키는 노드(원본의 댕글링 포인터)는 생기지 않는다 |
| D2 저장 | 저장하지 않음(라이브 전투상태) | 원본 목록은 `Ply[fd].extr`(접속 단위 부가 구조)에 있고 플레이어 파일에 쓰지 않는다 |
| D3 위치 | `PlayerCombatState.charmList` + 재조립 이월 | 소비 지점(몬스터 라운드)의 표적 타입이고, 세션 동안 유지되는 다른 라이브 전투값과 같은 이월 경로를 쓴다 |
| D4 굴림 소비 | 시전 확률·근접 명중 굴림은 억제 여부와 무관하게 한다 | 원본은 굴림 뒤 `!p`로 막는다. 굴림 순서가 같아야 같은 시드에서 이후 굴림 결과가 원본과 맞는다 |
| D5 근사 제거 | MCHARM blanket no-cast 삭제 | 원본은 매혹한 사람 아닌 표적에게는 MCHARM이어도 시전한다 |
| D6 정리 범위 | 처치자 목록에서만 삭제, 만료 때는 삭제하지 않음 | 원본은 `die()`에서 처치자 목록만 지우고, MCHARM 만료(`update.c:277`)는 플래그만 지운다. 억제는 MCHARM을 함께 요구하므로 남은 이름은 MCHARM이 없으면 효과가 없다 |
| D7 플레이어 대상 매혹 | 범위 밖 | PCHARM(플레이어 매혹)과 그 소비(`command5.c:122-127` 등)는 PvP(#248) 범위다 |

## 5. Non-goals

- 플레이어 대상 이혼대법·PCHARM과 그 소비(#248).
- DM 매혹 목록 조회 명령(`*charm`·`*최면`, `dm6.c` `list_charm`) — DM 명령 트랙(A13).
- 매혹 목록의 클라이언트 표시.
- 이혼대법 판정 자체(반탄 조건·지속시간) 변경 — #230에서 이식됨.

## 6. Open Questions

- 없음. 사망 seam에 처치자가 전달되지 않는 경로가 구현 중 확인되면, 그 경로는 정리를 생략하고 참조 문서 제약사항에 적는다(D6에 따라 남은 이름은 MCHARM 없이는 효과가 없다).

## 7. Related Documents

- 원본: `legacy/muhan/src/magic8.c` `charm()`, `legacy/muhan/src/creature.c:360-361`(die)·`:715-800`(목록 함수), `legacy/muhan/src/update.c:277-278`·`:343-383`·miss 분기
- `packages/server/src/combat/combatTick.ts`, `packages/server/src/combat/playerState.ts`, `packages/server/src/combat/assemblePlayerCombatState.ts`
- `packages/server/src/ws/handlers/executeDebuffSpell.ts`, `packages/server/src/magic/castDebuff.ts`, `packages/server/src/world/autonomic.ts`
- `docs/specs/magic.md`(§디버프 주문 매혹 목록 미이식), `docs/specs/combat.md`(MMAGIC 분기)
- 이슈 #257, PR #256(#230), 관련 #248
