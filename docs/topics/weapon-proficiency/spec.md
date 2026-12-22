# 무기 숙련 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #396 (partial, 닫지 않음)

> **Scope**: 원본의 무기 숙련 다섯(`proficiency[5]`, 도·검·봉·창·궁)을 캐릭터에 저장하고, 전투·정보 화면에서 읽고, 공격·임무 보상으로 올린다. 도망·백치술·사망의 숙련 하향은 후속으로 넘기고(D7), 몬스터 처치 임무도 뺀다(D10).

포트의 줄 수와 위치는 develop 707905d8에서 쟀다. 원본 인용은 `legacy/muhan/src/<파일>:<줄>`(EUC-KR 변환본 기준)이다.

## 1. Overview

### 1.1 Background

포트는 무기 숙련을 상수 `UNPERSISTED_PROFICIENCY`(0)로 고정한다(`combat/buildStatContext.ts:30`). 그래서 명중·피해·치명타의 숙련 항이 늘 0이고, 정보 화면의 무기사용능력은 다섯 칸 모두 0%다. 임무 보상은 무기 몫을 버린다(`quest/quests.ts:27`).

#### 1.1.1 환산: `profic`(player.c:1120-1194)과 `mod_profic`(player.c:1032-1062)

`profic(직업, 번호)`는 누적값을 직업별 임계표의 구간에서 선형 보간해 0~100% 값으로 바꾼다. 방식은 마법 영역 `mprofic`과 같고 표만 다르다.

| 직업 | 임계 1~10번 칸 |
|---|---|
| 검사·무적·초인·부운영자·운영자 | 768, 1024, 1440, 1910, 16000, 31214, 167000, 268488, 695000, 934808 |
| 권법가 | 1536, 2048, 2880, 3820, 32000, 62428, 334000, 536976, 1390000, 1869616 |
| 도둑·포졸 | 2304, 3072, 4320, 5730, 48000, 93642, 501000, 805464, 2085000, 2804424 |
| 불제자·무사·자객 | 3072, 4096, **5076**, 7640, 64000, 124856, 668000, 1073952, 2780000, **3939232** |
| 도술사 | 5376, 7168, 10080, 13370, 112000, 218498, 1169000, 1879416, 4865000, 6543656 |

0번 칸은 0, 11번 칸은 모두 500000000이다. 굵은 두 값은 다른 줄의 배수 관계에서 벗어나지만 원본 그대로 옮긴다.

`mod_profic`은 `profic / 나눗수`다. 나눗수는 포트의 `proficDivisorOf`가 이미 갖고 있다(20·25·30·40). 무기를 들고 종류가 0~4면 그 종류, **맨손이면 봉(2)** 숙련을 쓴다(:1057-1061). 포트는 맨손을 0으로 두고 있다(`resolveAttack.ts:127`).

#### 1.1.2 읽는 곳

| 위치 | 쓰임 |
|---|---|
| player.c:1011 | `thaco -= mod_profic` |
| command5.c:240 | 무기 피해에 `profic/10`을 더한다. 도술사·불제자는 이 항 없이 다시 굴린다(:254-262) |
| command5.c:279-306 | 치명타 `1d100 <= mod_profic`, 무기 떨어뜨림 `1d100 <= 5 − mod_profic` |
| command4.c:293-296 | 정보 화면 다섯 칸 |

#### 1.1.3 쓰는 곳

| 위치 | 동작 |
|---|---|
| command1.c:290-298 | 생성 때 고른 무기 한 종을 1024로 둔다. 직업에 따른 초기값은 없다 |
| command5.c:329-338 | 몬스터를 무기로 맞히면 `min(m × 몬스터경험치 / max(최대체력,1), 몬스터경험치)`를 그 종류에 더한다. `m`은 남은 체력으로 자른 피해, 종류는 `min(type, 4)`다. 사람·맨손은 없다 |
| command7.c:488-499, command8.c:646-658 | 기습·맹공도 같은 식이다. 차기·교란에는 없다 |
| command10.c:376-398 `add_prof` | 경험치 ÷ 9(버림)를 무기 다섯·영역 넷에 각각 더한다. 호출: command2.c:802·979, command10.c:784, command8.c:1000, creature.c:605 |
| command10.c:324-372 `lower_prof` | 경험치를 잃은 만큼 아홉 칸에서 나눠 뺀다(§5) |
| creature.c:412-456 | 플레이어 사망. 아홉 칸 합이 `경험치 + 1024`를 넘는 만큼 뺀다. RSUVIV 방과 전쟁 상대는 제외 |

`lower_prof` 호출은 무사 도망(command7.c:112), 백치술의 본인·대상(magic7.c:474·521), 몬스터 경험치 흡수(update.c:434) 넷이다. 이 토픽은 위 표의 앞 네 줄만 옮긴다.

운영자 명령(dm2.c:329, dm3.c:270)과 몬스터의 MMAGIO 시전 확률(update.c:350, 몬스터의 `proficiency[0]`)도 이 필드를 쓰지만 플레이어 숙련이 아니다.

#### 1.1.4 포트의 현재 상태

- 생성 인터뷰가 고른 무기는 `character.weapon`(1~5)에 이미 저장된다. 생성 뒤에 바꾸는 코드는 없다.
- 와이어 `info:result`에는 `weaponProficiency` 다섯 칸이 이미 있고 클라이언트가 그린다(`describeStatusSheet.ts:103`).
- 경험치 흡수는 표시값 `expDrain`만 만들고 실제로 빼지 않는다(`specialAttack.ts`). 사망에는 레벨 강등이 없다(`progression/death.ts`).

### 1.2 Purpose

무기로 싸운 만큼 그 종류가 능숙해져 명중·피해·치명타가 오르고, 정보 화면이 실제 숙련을 보여 준다. 값은 재접속과 재시작 뒤에도 남는다.

### 1.3 Mergeable Unit Check

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 와이어와 클라이언트가 그대로라 서버만 바뀐다 |
| 독립 되돌림 | 된다. 새 필드를 모르는 빌드는 엄격한 스키마가 문서를 거부하므로, 서버를 내린 뒤 `db.characters.updateMany({}, {$unset: {weaponProficiency: ''}})`를 실행한다. 쌓은 숙련은 사라지고, 다시 올리면 시작값부터다 |
| 다른 PR과 독립 | 된다. #405와 배선 파일 둘만 겹치고 서로의 동작에 기대지 않는다. #409와는 코드가 겹치지 않는다(§3.6) |
| Coupling Rationale | 저장·성장·전투 반영은 하나만 있으면 효과가 없거나 값이 어긋난다. 임무 몫은 같은 필드에 더하는 한 줄이라 따로 나눌 까닭이 없다 |

## 2. Goals

- **G1 저장**: 숙련 다섯이 캐릭터 문서에 남는다. 필드가 없는 기존 문서도 읽히고 시작값이 정해진다.
- **G2 전투 반영**: 명중·피해·치명타·떨어뜨림이 원본 식으로 숙련을 읽는다. 맨손은 봉 숙련을 쓴다.
- **G3 성장**: 공격 명령, 자동 반격, 기습, 맹공이 몬스터를 무기로 맞히면 원본 식만큼 오른다. 같은 타격 뒤의 사망 보상·HP·MP 저장이 이 값을 되돌리지 않는다.
- **G4 표시**: `정보`의 무기사용능력이 다섯 칸의 실제 `profic` 값을 보인다.
- **G5 임무 몫**: 임무 완료가 무기 다섯에도 `floor(경험치/9)`를 더한다.

## 3. Architecture

### 3.1 구성 요소

| 계층 | 파일 | 변경 |
|---|---|---|
| shared | `schema/character.ts` | 선택 필드 `weaponProficiency` |
| shared | `oracle/generators/proficFixture.ts`, `oracle/fixtures/profic.json`(새 파일) | 독립적으로 옮겨 적은 표로 만든 골든 |
| server | `combat/weaponProficiency.ts`(새 파일) | 순수 `profic`·`weaponProficiencyOf`·`weaponIndexOf`·`growWeaponProficiency`·`addProficiencyShare` |
| server | `combat/buildStatContext.ts`·`assemblePlayerCombatState.ts`·`playerState.ts` | 상수를 지우고 문서 값으로 환산 |
| server | `combat/resolveAttack.ts` | 맨손 봉 숙련, 성장 통지 호출 |
| server | `combat/combatTick.ts`·`ws/tickHandlerWiring.ts`, `ws/handlers/attack.ts`·`meleeSkillCreature.ts`·`combatHandlerDeps.ts`, `ws/combatCommandDeps.ts` | 성장 통지 주입 |
| server | `ws/weaponGrowth.ts`(새 파일) | 성장을 라이브 문서에 확정(§3.4) |
| server | `world/markCharacterDirty.ts` | 배열을 새 참조로 복사 |
| server | `ws/handlers/infoSheetCommand.ts` | 실제 값 |
| server | `quest/quests.ts` | 임무 몫 |

`shared/protocol/`과 `packages/client/`는 고치지 않는다. 새 파일은 테스트를 포함해 400줄 미만으로 둔다.

### 3.2 저장과 시작값

```text
weaponProficiency?: [int≥0, int≥0, int≥0, int≥0, int≥0]     // 도·검·봉·창·궁, 누적값
```

- 선택 필드이고 스키마 버전을 올리지 않는다(`completedQuests` 선례). backfill과 운영 DB 일괄 변경이 없다.
- 읽는 곳은 모두 `weaponProficiencyOf(character)`를 거친다. 필드가 있으면 그 값, 없으면 `weapon`이 1~5일 때 `weapon − 1` 칸만 1024이고 나머지는 0, `weapon`도 없으면 모두 0이다.
- 생성 코드는 고치지 않는다. 새 캐릭터도 필드 없이 만들어지고 같은 함수가 원본 생성값을 준다.
- 처음 값이 오를 때 시작값에 더한 다섯 칸 전체를 쓴다.
- 덧셈은 `Number.MAX_SAFE_INTEGER`에서 멈춘다. 5억 이상은 `mprofic`과 같이 110%로 읽는다(원본은 정의되지 않은 동작).

### 3.3 전투가 읽는 값

- `WeaponDamage.proficiency`는 지금처럼 환산된 % 값이다. 여기에 `profic(class, 값[종류])`를 싣고, 종류 `proficiencyIndex`(`min(template.type, 4)`)를 함께 둔다.
- `PlayerCombatState`에 선택 필드 `bareHandProficiency`(봉 %)를 둔다. `modProfic`은 맨손이면 이 값을 나눗수로 나누고, 없으면 0이다. 그래서 기존 전투 테스트의 상태 리터럴은 그대로 유효하다.
- `buildStatContext`의 `weaponProficiency`도 무기를 들면 그 종류, 맨손이면 봉의 %다. `computeThaco`는 이미 이 값을 나눗수로 나눠 뺀다.
- 피해 항 `profic/10`은 무기를 들었을 때만 붙는다. 맨손 피해식은 그대로다.

### 3.4 성장과 저장 경로

문서가 숙련의 단일 출처이고, 전투상태는 환산값만 갖는다. 누적값을 전투상태에도 두면 HP처럼 되쓰기 순서를 맞춰야 하고, 임무가 바꾼 값을 옛 값으로 덮을 수 있다. 그래서 사망 보상 경험치와 같은 방식을 쓴다.

1. `performStrike`가 피해를 적용하고 원장을 쌓은 직후, 방어자가 몬스터이고 공격자가 무기를 들었고 떨어뜨리지 않았으면 성장량을 계산한다. 식은 기존 `realmGrowthAmount(m, exp, hpmax)`와 같으므로 그 함수를 쓴다.
2. 성장량이 0보다 크면 `ctx.growWeaponProficiency?.(characterId, index, amount)`를 부른다. 다중 공격은 타격마다 한 번이다.
3. 연결 계층 구현(`ws/weaponGrowth.ts`)은 한 동기 구간에서 라이브 엔트리를 **다시 읽고**, 더한 새 문서를 `register`하고, `markCharacterDirty`를 부르고, 등록된 전투상태의 환산값(`weapon.proficiency`·`bareHandProficiency`)을 같은 객체에 대입한다. 전투상태를 새 객체로 바꾸지 않는다(`syncCombatAlignment` 선례 — 진행 중인 라운드가 옛 객체를 쥐고 있다).
4. 라이브 엔트리가 없으면 아무것도 하지 않는다. 구현은 상태가 없어 공격 명령 조립과 라운드 조립이 각각 만든다. 예외는 기록하고 삼켜 라운드를 끊지 않는다.

순서는 원본처럼 성장 → 사망 보상이다. 뒤이은 사망 보상(`prepareCredits`), 공격 되쓰기(`writeBackAttacker`), 라운드 되쓰기(`combatRoundNotifier`), 도망(`persistChange`), 시전(`writeBackCaster`), 임무는 모두 라이브 문서를 다시 읽고 자기 필드만 얹으므로 숙련이 남는다. 공격 명령의 전투상태 조립은 타격 **전에** 끝나므로 성장을 덮지 않는다.

**라운드 되쓰기에 기대지 않는 이유**: 라운드 통지기는 HP·MP가 바뀐 사람만 되쓴다(`combatRoundProjection.ts`). 맞지 않고 때리기만 한 사람은 빠지므로 성장 쪽에서 직접 저장 표시를 한다.

**저장 빈도**: `markCharacterDirty`는 캐릭터별로 마지막 스냅샷 하나만 남기고 120초마다 한 번 쓴다. 타격마다 불러도 캐릭터당 DB 쓰기는 주기마다 최대 1회다. 늘어나는 것은 타격당 스냅샷 복사 한 번이다.

기습과 맹공은 `resolveAttack`을 거치지 않는다. `executeCreatureMeleeSkill`이 기술이 `backstab`·`bash`이고 피해가 있으며 무기를 들었을 때, `strikeCreature` 앞에서 원장 값 `strike.damage.ledger`를 `m`으로 같은 통지를 부른다. `strikeCreature`는 대기 공유 기술도 함께 쓰므로 그 안에 넣지 않는다.

THAC0는 성장할 때마다 다시 계산하지 않는다. 원본도 착용·해제·레벨 변화 때만 `compute_thaco`를 부른다. 포트는 공격 명령과 문서 변경 때 전투상태를 다시 조립하므로 원본보다 일찍 반영될 수 있다.

### 3.5 수치 변화

숙련 %(누적값별, 원본 표로 계산):

| 누적값 | 검사·무적·초인 | 권법가 | 도둑·포졸 | 자객·불제자·무사 | 도술사 |
|---|---|---|---|---|---|
| 0 | 0 | 0 | 0 | 0 | 0 |
| 1024 (시작) | 20 | 6 | 4 | 3 | 1 |
| 16,000 | 50 | 44 | 42 | 41 | 40 |
| 100,000 | 65 | 61 | 60 | 55 | 48 |
| 1,000,000 | 100 | 85 | 81 | 78 | 68 |

`mod_profic` 값 `p`가 바꾸는 것(지금은 모두 `p = 0`):

| p | THAC0 | 명중률(1d30) | 치명타 | 떨어뜨림 | 치명타·떨어뜨림의 기대 피해 배수 | 0 대비 |
|---|---|---|---|---|---|---|
| 0 | 0 | — | 0% | 5% | 0.950 | — |
| 1 | −1 | +3.3%p | 1% | 4% | 0.995 | +4.8% |
| 2 | −2 | +6.7%p | 2% | 3% | 1.041 | +9.5% |
| 3 | −3 | +10.0%p | 3% | 2% | 1.086 | +14.3% |
| 4 | −4 | +13.3%p | 4% | 1% | 1.130 | +19.0% |
| 5 | −5 | +16.7%p | 5% | 0% | 1.175 | +23.7% |

- 배수는 치명타 평균 4.5배로 `4.5c + (1−c)(1−f)`이다. 자동 치명타(OALCRT)·저주(OCURSE) 무기는 다르다. 떨어뜨림 굴림은 치명타가 아닐 때만 한다.
- 명중률은 THAC0 하한(0·−5·−10)이나 명중 상한에 걸리지 않을 때의 값이다. 이미 하한인 고레벨은 명중이 변하지 않는다.
- 피해에는 `trunc(숙련%/10)`이 더해진다. 20%면 +2, 65%면 +6, 100%면 +10이다. 도술사·불제자는 이 항이 없다.
- 예: 시작 무기를 든 새 검사는 THAC0 −1, 피해 +2, 치명타 1%, 떨어뜨림 4%다. 다른 직업의 시작값은 `p = 0`이고 피해 항도 0이라 지금과 같다. 100,000이면 검사 `p = 3`·피해 +6, 권법가 `p = 3`·+6, 포졸 `p = 2`·+6, 도둑 `p = 2`·+6, 무사 `p = 2`·+5, 자객 `p = 1`·+5다.
- 혼자 몬스터의 체력을 모두 깎으면 그 몬스터의 경험치에 가까운 양이 오른다(타격마다 버림).
- 기습·맹공은 THAC0로만 영향을 받는다(1d20이라 1마다 5%p). 피해식에는 숙련이 없다. 사람 대상 공격도 같은 식으로 강해진다.

### 3.6 공유 파일과 병행 토픽

- **와이어**: 바꾸지 않는다. `PROTOCOL_VERSION`은 그대로다. #405가 79로 먼저 병합돼도 다시 매길 것이 없다. `events.ts`(799줄)도 건드리지 않는다.
- **#409 `character-name-case-uniqueness`**: 코드가 겹치지 않는다. 그쪽은 `repo/characterRepository.ts`·`auth/firebaseSessionAuthAdapter.ts`·`repo/types.ts`를 고치고 `shared/src/schema/character.ts`·`characterBackfill.ts`·`characterSchemas.ts`는 고치지 않는다. 이 토픽은 앞의 셋을 고치지 않는다(생성 코드와 backfill이 그대로다). 문서는 `persistence.md`·`account-character.md`가 겹치며, 서로 다른 절이라 양쪽을 모두 남긴다.
- **#405(PR #414)**: 먼저 병합된다. 코드는 `ws/combatCommandDeps.ts`와 `ws/handlers/combatHandlerDeps.ts`가 겹친다. 그쪽은 시전 의존 `spellWorld`를 더하고 이 토픽은 공격 의존에 필드 하나를 더한다. 병합한 develop 위에서 더하고, 충돌하면 양쪽을 모두 남긴다. 문서는 `items-equipment.md`·`monster-talk.md`가 겹친다.
- **기준 문서**: 상세는 `combat.md`에 새 절로 둔다. `quests.md`(D4·범위 밖), `info-commands.md`(H-D5), `class-skills.md`(D11), `items-equipment.md`(숙련 어댑터 보류), `persistence.md`·`account-character.md`(필드), `item-trade.md`·`monster-talk.md`(임무 몫)는 해당 줄만 고친다.

### 3.7 테스트 전략

**새 테스트**

- `profic`: 골든으로 직업 1~12의 각 임계 바로 앞·경계와 5억 이상을 비교한다. 표 5076·3939232를 고정한다. 단조 증가 property를 둔다.
- 시작값: 필드 있음, `weapon` 1~5, `weapon` 없음. 스키마는 네 칸·여섯 칸·음수·소수를 거부하고 필드 없는 문서를 통과시킨다.
- 성장: 오버킬 자름, 경험치 상한, 최대체력 0, 떨어뜨림, 맨손, 사람 대상, 다중 공격, 차기·교란·대기 공유 기술은 오르지 않음.
- 저장: 처치 타격에서 성장과 사망 보상 경험치가 둘 다 남는다. 피해를 받지 않고 반격만 한 사람도 저장 표시된다. 성장 뒤 도망·시전·임무·라운드 되쓰기를 해도 값이 남는다. 스냅샷 배열은 라이브와 다른 참조다.
- 통합 1개: 무기로 몬스터를 때리고 `정보`의 해당 칸이 오르며, 저장·재접속 뒤에도 같다.

**깨지거나 고칠 기존 테스트**(`proficiency`·`weaponProficiency`·`UNPERSISTED_PROFICIENCY`·`completedQuests`로 grep)

| 파일 | 까닭 |
|---|---|
| `combat/assemblePlayerCombatState.test.ts:104-111·159-166` | 무기 서술자의 정확 일치. `proficiencyIndex: 0`이 더해진다 |
| `ws/creatureTickLiveWorld*.integration.test.ts`, `ws/equipLiveWorld.integration.test.ts` | 고치지 않는다. 픽스처에 `weapon`이 없어 시작값이 0이다 |
| `ws/handlers/infoCommand.sheet.test.ts:227`, `combat/buildStatContext.test.ts:37` | 고치지 않는다. 같은 까닭으로 0이 유지된다. 숙련이 있는 사례는 새 파일에 둔다 |
| `quest/quests.test.ts:76`, `ws/handlers/questCommit.test.ts:73` | 완료 문서 정확 일치에 무기 몫을 더한다 |
| `world/markCharacterDirty.test.ts:571-630` | 스키마 키 목록 정확 일치. `weaponProficiency` 한 줄을 더한다. 복사 사례는 새 파일에 둔다 |

`resolveAttack.test.ts`·`attackStats.test.ts`·`combatTick*.test.ts`는 % 값을 직접 넣고 성장 통지를 주입하지 않으므로 기대값이 유지된다. `WeaponDamage` 리터럴이 타입 오류를 내지 않도록 `proficiencyIndex`는 선택 필드로 두고 조립기가 늘 채운다. 위 목록은 grep 결과이며 실제로 돌려 확인한 것은 아니다.

### 3.8 예상 Story

| # | 내용 |
|---|---|
| 1 | 스키마 필드, `profic`·시작값 순수 모듈, 골든, 스냅샷 복사 |
| 2 | 전투상태 조립·맨손 봉 숙련·정보 화면 |
| 3 | 성장: 타격 통지, 라이브 확정, 공격 명령·라운드 배선, 통합 |
| 4 | 기습·맹공 성장, 임무 몫 |

기준 문서는 구현 Story 뒤에 따로 커밋한다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 저장 모양 | 선택 필드 `weaponProficiency` 다섯 칸, 스키마 버전 유지 | `completedQuests` 선례. 기존 문서를 바꾸지 않고 읽는다. 칸 순서는 원본 배열과 와이어가 같다 |
| D2 시작값 | 필드가 없으면 `weapon`으로 원본 생성값(한 칸 1024)을 계산한다. 레벨·경험치로 소급하지 않는다 | 원본에서 모든 캐릭터는 이 값으로 시작한다. 어떤 무기로 싸웠는지 기록이 없어 경험치를 나누면 지어낸 값이 된다. `weapon`이 없는 문서는 고른 무기를 알 수 없어 0이다 |
| D3 단일 출처 | 누적값은 문서에만 둔다. 타격 직후 라이브 문서에 확정한다 | 사망 보상 경험치와 같은 경로라 되쓰기가 옛 값으로 덮지 않는다(§3.4) |
| D4 맨손 | 명중·치명타에 봉 숙련을 쓴다 | 원본 player.c:1061. 무기만 옮기면 봉에 익숙한 권법가의 맨손이 원본보다 약하다 |
| D5 종류가 4를 넘는 무기 | 읽기와 쓰기 모두 `min(type, 4)` | WIELD 자리 물건 가운데 월드 데이터에 29번 나온다(type 6·7·8). 원본은 쓸 때 궁으로 자르고, 피해 계산은 배열 밖을 읽고, 명중은 봉을 쓴다. 배열 밖 읽기는 옮길 수 없어 쓰기 규칙으로 통일한다 |
| D6 THAC0 갱신 | 성장 때 바로 다시 계산하지 않는다 | 원본도 그렇다. 피해·치명타는 원본처럼 다음 타격부터 새 값이다 |
| D7 숙련 하향 | 무사 도망·백치술의 `lower_prof`와 사망 하향을 이 토픽에서 옮기지 않는다 | 아홉 칸을 함께 줄이므로 이미 쌓은 마법 영역까지 내려간다. 포트에는 레벨 강등이 없고 직업 전환·향상이 경험치를 쓴 뒤라 첫 사망의 감소가 클 수 있다. 있는 캐릭터의 값을 줄이는 변경은 따로 결정한다(§5) |
| D8 임무 몫의 소급 | PR #412 이후 받은 임무의 무기 몫은 소급하지 않는다 | 배포 간격이 짧고, 완료 번호로 다시 계산하는 코드는 한 번만 쓰인다 |
| D9 와이어 | 그대로 둔다. 성장 알림을 만들지 않는다 | `info:result`에 자리가 이미 있고 원본에도 성장 문구가 없다 |
| D10 처치 임무 | 뺀다 | 임무 번호를 가진 몬스터가 월드 데이터에 없다. #396에 남긴다 |

## 5. Non-goals

- **숙련 하향**(D7) — #396의 후속. 다음 작업이 쓸 원본 요약:
  - `lower_prof(잃은 경험치)`(command10.c:324-372): 남은 양 `min(잃은 경험치, 아홉 칸 합)`이 9보다 크고 직전 회차에 바닥난 칸이 9개 미만인 동안, 무기 다섯·영역 넷에서 차례로 `trunc(남은 양/(9−n))`을 뺀다. 음수가 된 칸은 0으로 두고 모자란 만큼 남은 양에 돌려놓는다. 끝나면 가장 큰 무기 칸을 1024 이상으로 올린다.
  - 사망(creature.c:412-456): 남은 양을 `max(0, 합 − 경험치 − 1024)`로 두고 같은 일을 한다. RSUVIV 방과 전쟁 상대는 제외한다.
  - 위험: 경험치를 크게 쓴 직업 전환·향상 뒤 첫 사망에서 합이 `경험치 + 1024`로 줄어 주술 숙련까지 크게 내려간다.
  - 경험치 흡수(update.c:434)는 포트가 경험치를 실제로 빼지 않으므로 흡수를 이식할 때 함께 정한다.
- 몬스터 처치 임무(creature.c:598, D10), 레벨 강등.
- 몬스터의 MMAGIO 시전 확률, 운영자 숙련 편집·보기 명령.
- 치명타의 무기 파괴, 떨어뜨림의 실제 물건 이동, 기습·맹공의 무기 마모.
- 임무 몫과 옛 캐릭터 숙련의 소급, 운영 DB 일괄 변경(D2·D8).
- 와이어·클라이언트 화면 변경, 성장 알림.

## 6. Open Questions

없다. 갈림길은 모두 §4에서 정했다.

**알려진 한계**: 하향이 없으므로 숙련과 영역은 오르기만 한다. 하향이 들어올 때까지 사망·도망으로 줄지 않는다.

## 7. Related Documents

- 원본: `player.c:1001-1194`, `command1.c:290-298`, `command4.c:291-296`, `command5.c:236-338`, `command7.c:104-113·488-499`, `command8.c:646-658`, `command10.c:324-398`, `creature.c:412-456`, `magic7.c:473-521`, `update.c:426-436`
- [`combat.md`](../../specs/combat.md), [`class-skills.md`](../../specs/class-skills.md) — 전투와 기습·맹공
- [`quests.md`](../../specs/quests.md) — 임무 보상과 D4
- [`magic.md`](../../specs/magic.md), [`magic-progression.md`](../../specs/magic-progression.md) — `mprofic`과 영역 성장 선례
- [`info-commands.md`](../../specs/info-commands.md), [`persistence.md`](../../specs/persistence.md), [`items-equipment.md`](../../specs/items-equipment.md)
