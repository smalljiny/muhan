# 성향 스칼라 이식 — `-1000..+1000` 값 범위·처치 성향 적립·생성 선악 선택의 PCHAOS 매핑 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: @mario
**Issue**: #123

> **Scope**: `Character.alignment`를 원본과 같은 `-1000..+1000` 성향 스칼라로 바꾼다. 지금 이 필드에 들어 있는 생성 인터뷰의 선/악 선택 코드(1|2)는 스칼라가 아니라 원본의 PCHAOS(선악 PvP 동의) 선택이므로, 신규 캐릭터는 선택을 `chaos`로 옮기고 성향은 0에서 시작한다. 기존 문서는 스키마 v8 backfill이 성향을 0으로 되돌린다. 원본에서 성향을 바꾸는 유일한 게임 규칙인 몬스터 처치 적립(`-trunc(몬스터 성향/5)`, ±1000 클램프)을 라이브 사망 seam에 연결하고, 등록된 전투상태에도 반영한다. 그 결과 이미 원본 임계값으로 이식돼 있던 성향 소비처 7곳(연마·착용·사용 튕김·PALADIN 보정·성향형 선공·봐 광채 2종)이 실제 값으로 동작한다. 와이어 스키마는 바뀌지 않는다.

## 1. Overview

### 1.1 Background

**원본의 성향은 두 개의 독립된 축이다.** 이 구분이 이 토픽의 핵심이다.

| 축 | 원본 표현 | 정하는 곳 | 읽는 곳 |
|---|---|---|---|
| 성향 스칼라 | `creature.alignment` — `short`(mstruct.h:176) | 생성 시 0(`create_ply`가 `zero(Ply[fd].ply, sizeof(creature))`, command1.c:217. `init_ply`도 성향을 건드리지 않는다), 이후 몬스터 처치만 바꾼다(creature.c:305-309) | 아래 "소비처" 표 |
| 선악 동의 | P-flag `PCHAOS`(28, mtype.h:373) | 생성 인터뷰 "악" → `F_SET`, "선" → `F_CLR`(command1.c:302-316), 특수 물약 "성향과"(pdice 2) 토글(magic1.c:548-549) | PvP 동의 게이트(command5.c:181-195 등), `정보`의 "선/악" 표시(command4.c:266-268) |

원본 `create_ply`의 선/악 질문(command1.c:302-307)은 "선한 구성원은 다른사람을 공격하지 못하고 공격 받을수도 없으며 … 악한 구성원은 공격할수도 있고 …"라는 PvP 동의 안내 뒤에 나온다. 즉 이 선택은 **PvP 동의(PCHAOS)**이고, 성향 스칼라는 모든 캐릭터가 0에서 출발한다.

**포트는 두 축을 한 필드에 섞어 두었다.** 생성 FSM은 선택을 `createAlignmentSchema`(1|2, `ws/fsm/sessionFsm.ts:347-348`)로 받아 `Character.alignment`에 그대로 저장한다(`auth/firebaseSessionAuthAdapter.ts:108-113`). backfill은 값이 없는 v5 이하 문서에 0을 넣는다(`repo/characterBackfill.ts:180-192`). 그래서 실제 값 범위는 `[0,2]`이고, 원본 임계값(±50·±100·0·250)으로 이식된 소비처가 전부 동작하지 않는다(각 파일에 known divergence 주석이 있다). 한편 PCHAOS는 #204가 `chaos` 명명 필드로 저장하고(`character.ts:159`) `composeCharacterFlags`가 비트로 합성하며(`character/personalityFlags.ts:79`), 오늘 병합된 PvP 게이트(#248, PR #307)는 **`alignment`가 아니라 PCHAOS 비트**를 읽는다(`combat/pvp.ts:145-150`). 그 토픽은 "생성 인터뷰의 선/악 선택과 PCHAOS 연결"을 "기존 문서의 `alignment` 재해석·backfill이 필요해 #123과 함께 정한다"고 남겼다(pvp-gate-opening spec §5·§6, `docs/specs/character-flags.md:254`). 지금 PCHAOS를 켜는 경로는 특수 물약 하나다.

**성향을 바꾸는 원본 규칙은 하나뿐이다.** `legacy/muhan/src` 전체에서 `->alignment`에 대입하는 곳은 두 곳이다.

| 위치 | 규칙 | 포트 상태 |
|---|---|---|
| creature.c:305-309 (`die`, MONSTER 분기의 기여자 루프 안) | `ply->alignment -= crt->alignment/5`, 이어서 `>1000 → 1000`, `<-1000 → -1000` | `combat/deathDistribution.ts:126-129`가 `alignmentDelta = 0 - trunc(alignment/5)`를 기여자마다 계산해 반환하지만, 라이브 사망 seam이 적용하지 않는다(`ws/assembleDeathSeams.ts:103-107` D7, `:429`). 1|2 인코딩이 깨지기 때문이다 |
| dm3.c:165 (`*set` DM 명령) | `crt->alignment = cmnd->val[3]` (클램프 없음) | 포트에 DM 설정 명령이 없다 |

PvP 처치(`die`의 PLAYER 분기)·주문·훔치기·명령 어디에도 성향 변동이 없다. 처치 적립에는 문구가 없다(경험치 문구만 출력, creature.c:302-304).

**성향 소비처** (원본 → 포트):

| 소비처 | 원본 | 포트 | 현재 |
|---|---|---|---|
| 연마 게이트 | `OGOODO ∧ <-100` 또는 `OEVILO ∧ >100` → 실패(magic1.c:312-318) | `magic/learning.ts:102-116` | 미발화 |
| 착용·무장·쥐기 게이트 | `OGOODO ∧ <-50`, `OEVILO ∧ >50` (command3.c:143·152·396·402·756·765·917·926) | `items/flags.ts:96-108` `alignmentAllowed` → `items/wear.ts:294·464·519`, `items/equipAll.ts:100-101` | 미발화 |
| 사용 튕김(마셔·읽어·zap) | ±100 (magic1.c:421·616·725) | `ws/handlers/itemUseCommon.ts:205-211` `isAlignmentBounced` | 미발화 |
| PALADIN 피해 보정 | `<0 → n/2`, `>250 → n+mrand(1,3)` (command5.c:268-277) | `combat/attackStats.ts:85-99` → `combat/resolveAttack.ts:207`(`state.alignment`) | 미발화 |
| 성향형 선공 MGAGGR·MEAGGR | `alg==1 ∧ >-100` 제외, `alg==-1 ∧ <100` 제외 (player.c:1494-1495·1514-1515 `low_piety_alg`) | `combat/aggro.ts:88-95` ← `combatTick.ts:290-297`(`state.alignment`) | 미발화(해당 12종이 아무도 선공하지 않음) |
| 봐 — 자신 광채 | `PKNOWA ∧ ≠0` → 음수 붉은/양수 푸른(command2.c:193-200) | `info/lookCreature.ts:63-67` ← `ws/handlers/infoLook.ts:214` | 1|2라 항상 푸른 광채 |
| 봐 — 사람 광채 | `PKNOWA ∧ -100 ≤ a < 101` → 푸른(command2.c:254-261, 안쪽 붉은 갈래 도달 불가) | `info/lookCreature.ts:69-76` ← `infoLook.ts:235` | 항상 푸른 광채 |
| `정보` 성향 문구 | `<-100` "(악합니다)", `<101` "(평범합니다)", 그 밖 "(선합니다)" + PCHAOS "악/선"(command4.c:251-256·266-268) | **`정보` 명령 미연결**(`client/commandLine/oracleVerbTable.ts:103`에 동사만, HANDLERS 없음) | — |
| DM `*정보` | `"성향: %s %d"`(dm2.c:305-307) | DM 명령 없음 | — |

**몬스터 성향 데이터는 이미 있다.** 변환기가 CRT 오프셋 324를 `readInt16LE`로 읽고(`packages/port/templates.js:21·76`), `data/world/creatures.json` 674종 중 537종이 0이 아니며(양수 267·음수 270, 최소 -1000·최대 1000), `world/creatureFactory.ts:174`·`world/spawn.ts:67`이 인스턴스로 옮긴다(`CreatureInstance.alignment?`, `shared/src/worldGraph.ts:150-165`). 처치 1회의 변동 폭은 최대 ±200이다.

**스키마 상태.** `CURRENT_CHARACTER_SCHEMA_VERSION = 7`(`repo/characterBackfill.ts:16`), 조회 경계는 V7∘V6∘…∘V2 합성 체인 뒤 strict parse다(`repo/characterRepository.ts:66-72`). `alignment: z.int()`는 required이고 범위 제약이 없다(`shared/src/schema/character.ts:105-119` — "한시적 인코딩이라 범위를 걸지 않는다, E6(#123) 참조"). `markCharacterDirty`는 전체 문서를 `$set`하므로 첫 flush가 구버전 문서를 현재 버전으로 영구히 올린다(`world/markCharacterDirty.ts:77-80`). dev 시드는 `DEV_SEED_ALIGNMENT = 1`이고 #123에서 갱신하라고 적혀 있다(`auth/devSeedCharacter.ts:11-15·31-32`).

**전투상태 스냅샷.** `PlayerCombatState.alignment`는 조립 시점에 `character.alignment`를 복사한 `readonly` 필드다(`combat/playerState.ts:68-69·151-153`). PALADIN 보정과 선공 후보가 이 값을 읽으므로, 처치로 라이브 문서의 성향만 바꾸면 다음 재조립(공격 명령 `registerAttack`, `refreshCombatState`) 전까지 자동 전투 라운드가 옛 값을 본다. 같은 객체의 `hpCurrent`·`mpCurrent`·`nextAttackAt`·`nextCastAt`은 이미 in-place 가변 carve-out이다(`playerState.ts:12-23·76-94`). 사망 seam 호출자(공격 핸들러의 `state.nextAttackAt += …`, `ws/handlers/attack.ts:389`, combatTick 라운드)는 등록 객체 참조를 쥐고 계속 쓰므로, seam 안에서 새 객체로 교체하면 그 뒤의 in-place 갱신이 유실된다.

**와이어.** 어떤 와이어 스키마도 `alignment`를 싣지 않는다(`shared/src/protocol/` 안의 `alignment`는 버프 종류 `knowAlignment`뿐). 생성 단계 `create:alignment`의 응답 값 1|2와 의미(선/악 선택)는 그대로다.

### 1.2 Purpose

성향 스칼라를 원본 값 범위로 바로잡고 처치 적립을 켜서 #123을 닫는다. 이 PR만으로 선한 몬스터를 잡으면 성향이 내려가고 악한 몬스터를 잡으면 올라가며, 그 값에 따라 연마·착용·사용 튕김·PALADIN 보정·성향형 선공·광채가 원본대로 갈린다. 생성 인터뷰의 선/악 선택은 원본대로 PvP 동의(PCHAOS)가 된다.

### 1.3 Mergeable Unit Check

| Criterion | 판단 |
|---|---|
| Independently deployable | 예. 스키마 v8 backfill·생성 매핑·처치 적립이 한 번에 들어간다. 와이어가 바뀌지 않아 클라이언트와 서버의 배포 순서 제약이 없다 |
| Independently revertible | 조건부 예. 코드는 되돌릴 수 있지만 **v8로 올라간 문서는 되돌리지 않는다**(1|2 선택 코드는 v8 backfill이 0으로 지운다). 되돌린 v7 코드는 schemaVersion 8 문서를 backfill 없이 읽고, 범위 밖 값이 없으므로 parse는 통과한다(§3.1 D3). 되돌린 뒤 처치 적립된 성향(예 -340)은 옛 소비처가 원본 임계값으로 읽는다 — 이것이 원래 의도된 동작이다 |
| Independent of other PRs | 예. 선행 PR이 없다. 병렬 토픽과는 `ws/assembleDeathSeams.ts`(#137, 다른 hunk)와 `CURRENT_CHARACTER_SCHEMA_VERSION`(다른 토픽이 올리면 나중 병합 쪽이 다시 올림)만 겹칠 수 있다(§3.7) |
| Coupling Rationale | 목표 1(값 범위·v8)만 넣으면 생성 선택이 갈 곳이 없어 신규 캐릭터의 선/악 선택이 조용히 버려지거나 스칼라에 1|2가 다시 섞인다 → 목표 2가 같은 변경에 필요하다. 목표 3(처치 적립)은 목표 1 없이는 1|2 인코딩을 깨고(D7이 막아 둔 이유), 목표 1은 목표 3 없이는 모든 성향이 영원히 0이라 이슈 목적(게이트 실발화)과 #195 성향형 선공이 그대로 죽어 있다. 목표 4는 1+3의 회귀 검증·주석 정리라 따로 낼 수 없다. 프로덕션 로직 변경은 6파일 안팎이고 나머지는 주석·테스트라, 나누면 검증 비용만 두 배가 된다 |

## 2. Goals

1. **값 범위와 마이그레이션**: `alignment`를 `z.int().min(-1000).max(1000)`으로 제약하고 범위 상수를 `shared`에 둔다. 스키마를 v8로 올리고 `backfillCharacterV8`이 v7 이하 문서의 `alignment`를 **무조건 0**으로 되돌린다(1|2·0은 모두 스칼라가 아닌 선택 코드·sentinel이다). `chaos`는 backfill이 건드리지 않는다. dev 시드 성향을 0으로 바꾼다.
2. **생성 선택 매핑**: 생성 인터뷰의 선/악 선택(1|2, 응답 계약 불변)을 `chaos`로 옮긴다 — 2(악)면 `chaos: true`, 1(선)이면 `chaos: false`. 신규 캐릭터의 `alignment`는 0이다. 웹 클라이언트의 `create:alignment` 안내 문구에 원본 동의 안내(command1.c:302-306)를 싣는다.
3. **처치 성향 적립**: 라이브 사망 seam의 기여자 적립에 `alignment = clamp(alignment + alignmentDelta, -1000, 1000)`을 더하고(D7 해제), 같은 기여자의 등록 전투상태 `alignment`를 in-place로 맞춘다. PvP 처치·주문 등 다른 경로는 원본대로 성향을 바꾸지 않는다.
4. **소비처 실발화 검증**: 성향 소비처 7곳의 코드는 바꾸지 않고(원본 임계값 그대로), known divergence 주석을 걷어내고 경계 테스트(연마 ±100, 착용 ±50, 사용 ±100, PALADIN 0/250, 선공 ±100, 광채)로 실제 값에서의 동작을 고정한다. 기준 문서의 known divergence 서술을 고친다.

## 3. Architecture

### 3.1 값 범위·스키마 (`shared/src/schema/character.ts`, `repo/characterBackfill.ts`)

- `shared`에 `ALIGNMENT_MIN = -1000`, `ALIGNMENT_MAX = 1000`을 두고 `characterSchema.alignment`를 `z.int().min(ALIGNMENT_MIN).max(ALIGNMENT_MAX)`로 바꾼다. 주석은 "생성 인터뷰 1=선/2=악 … 한시적 인코딩"을 걷어내고 "원본 `short alignment`(mstruct.h:176), 생성 시 0, 처치 적립이 ±1000으로 클램프(creature.c:305-309)"로 고친다.
- `CURRENT_CHARACTER_SCHEMA_VERSION`을 8로 올린다. `backfillCharacterV8(raw)`: 진입 가드·출구 스탬프는 리터럴 8(stepwise 규약), `schemaVersion >= 8`이면 그대로 반환, 아니면 `{ ...raw, alignment: 0, schemaVersion: 8 }`. 조회 경계 체인을 V8∘V7∘…∘V2로 늘린다(`characterRepository.ts:66-72`).
- **무조건 0인 이유**: v7 이하에서 `alignment`의 출처는 생성 선택(1|2), backfill sentinel(0), dev 시드(1)뿐이고, 처치 적립은 D7로 꺼져 있었다. 어떤 v7 문서에도 스칼라 의미의 값이 없다. 조건부로 두면 1·2가 "거의 중립인 선"으로 살아남아 의미가 섞인다.
- `chaos`를 backfill하지 않는 이유는 D4.
- 생성 경로(`firebaseSessionAuthAdapter.createCharacter`)와 dev 시드는 `CURRENT_CHARACTER_SCHEMA_VERSION`을 공유하므로 자동으로 v8 문서를 만든다.

### 3.2 생성 매핑 (`auth/firebaseSessionAuthAdapter.ts`, `ws/fsm/sessionFsm.ts`, `auth/sessionAuthPort.ts`, 클라이언트)

- FSM의 단계 키·`CREATE_PROMPT_IDS.alignment = 'create:alignment'`·`createAlignmentSchema`(1|2)·`CreateCollected.alignment`·`CreateCharacterInput.alignment`는 **이름과 값을 바꾸지 않는다**(D5). JSDoc만 "선악 선택 코드(1=선/2=악) — PCHAOS 동의 선택이고 성향 스칼라가 아니다(command1.c:302-316)"로 고친다.
- 어댑터는 `alignment: 0`, `chaos: dto.alignment === 2`를 저장한다. 원본 `F_SET`/`F_CLR`에 맞춰 선도 `false`를 명시한다. 생성 매핑을 `character/personalityFlags.ts`의 `setChaos` 주의 문구("오라클 경로(물약)에서만 켠다")에 원본 경로로 추가한다 — `create_ply`도 원본 경로이고, 아래 안내 문구가 동의를 받는다.
- `InMemorySessionAuthAdapter`는 원래 alignment·flags를 영속하지 않으므로 바뀌지 않는다.
- **클라이언트** `components/SessionPrompt.tsx` `STEP_GUIDANCE`에 `'create:alignment'` 안내를 더한다. 원문(command1.c:302-306)을 그대로 쓰고 응답 형식만 포트 계약(정수)으로 바꾼다:
  > 선한 구성원은 다른사람을 공격하지 못하고 공격 받을수도 없으며 그 구성원에게서 물건을 훔칠수도 없습니다. 그러나 악한 구성원은 공격할수도 있고 물건을 훔칠수도 있으며 다른 악한 구성원들에게 공격을 받을 수도 있습니다. 성향을 고르십시요(1=선함, 2=악함).
- 와이어 변경 없음 — 응답 값 도메인(1|2)과 promptId가 같다.

### 3.3 처치 성향 적립 (`ws/assembleDeathSeams.ts`, 신규 `character/alignment.ts`)

- 신규 순수 모듈 `character/alignment.ts`: `applyAlignmentDelta(current, delta)` = `Math.min(ALIGNMENT_MAX, Math.max(ALIGNMENT_MIN, current + delta))`. 원본 순서(더한 뒤 상·하한)와 같다. `-0`을 만들지 않는다(`deathDistribution.ts:128` 관례).
- `prepareCredits`(`assembleDeathSeams.ts:416-433`)의 적립 문서에 `alignment: applyAlignmentDelta(live.character.alignment, award.alignmentDelta)`를 더한다. `// alignmentDelta는 싣지 않는다(D7)` 줄과 헤더 D7 절(`:103-107`)을 "적용한다"로 바꾼다. 경험치와 같은 문서·같은 `register`·같은 `markCharacterDirty`로 확정되므로 원자성 규칙(#197 D3·D4 — register가 던진 기여자는 둘 다 미적용)이 그대로 성향에도 적용된다.
- `commitCredits`(`:444-462`)에서 `register`가 성공한 기여자마다 격리 단계 `syncCombatAlignment`를 더한다: 등록 전투상태가 있으면 그 객체의 `alignment`를 적립 문서 값으로 **in-place 대입**하고, 없으면 아무것도 하지 않는다(전투상태 등록·제거는 진입 래퍼 몫, `refreshCombatState.ts` 헤더와 같은 규칙). 실패는 로그 1건이고 다음 단계를 계속한다.
- 이를 위해 `PlayerCombatState.alignment`의 `readonly`를 떼고 가변 carve-out 목록에 넣는다(`playerState.ts` 헤더). 새 객체로 교체하지 않는 이유는 §1.1 "전투상태 스냅샷"과 D6.
- 전투상태 조회 의존: `PlayerDeathDeps.combatRegistry`의 타입을 `Pick<CombatRegistry, 'register'>`에서 `Pick<CombatRegistry, 'get' | 'register'>`로 넓히고, 몬스터 사망 적립도 이 인스턴스를 쓴다. 프로덕션 조립(`liveWorldWiring.ts:656-658`)은 이미 같은 `combatRegistry` 인스턴스를 넘기므로 **`liveWorldWiring.ts`는 바꾸지 않는다**(D8).
- `deathDistribution.ts`의 "누적·클램프는 #99" 주석(`:11·37·65·76·128`)을 이 토픽으로 고친다. 기여자 축(damage>0, 원본은 present) divergence는 그대로 둔다(§5).

### 3.4 소비처 (코드 불변, 주석·테스트만)

| 파일 | 변경 |
|---|---|
| `magic/learning.ts:102-116` | known divergence 주석 삭제. 원본 줄 번호를 magic1.c:312로 바로잡는다(현재 :305로 적혀 있음) |
| `items/flags.ts:96-104`, `ws/handlers/itemUseCommon.ts:205-207`, `combat/attackStats.ts:85-95`, `combat/aggro.ts:91-93` | known divergence 주석 삭제 |
| `ws/handlers/study.ts:37·102-107` | ① "현 값 범위가 [0,2]라 관측되지 않는다" 문장 삭제. 성향 실패 시 비법서를 인벤에 남기는 차이는 **이제 관측된다**고 고쳐 적고 후속 이슈로 돌린다(D9). room owner 서술은 #196 이후 사실과 맞춘다(사용 튕김은 `bounceUsedItem`으로 바닥 이동을 이미 한다) |
| `combat/playerState.ts:68-69·117·151-153` | §3.3의 가변 carve-out, "v6 required" 주석 정리 |
| `info/lookCreature.ts` | 변경 없음(값만 실제가 된다) |

### 3.5 문서

`docs/specs/` 다음 문서의 성향 서술을 고친다: `combat.md`(:141·155-159·301·714-715·775-777 — PALADIN·선공 known divergence 해제, 성향 적립 연결), `magic-progression.md:66`, `items-equipment.md:90`, `character-flags.md`(:148 `setChaos` 표에 생성 경로 추가, :254 "생성 인터뷰의 선/악 선택은 `chaos`를 켜지 않는다" 정정, :256 E6 미포함 삭제), `account-character.md:40`(생성 매핑·범위), `persistence.md:47·75`(V8 단계, 필드 설명), `transport-shell.md:47`(dev 시드). 대표 문서는 `character-flags.md` 또는 `persistence.md` 중 문서 단계에서 정한다.

### 3.6 와이어·`PROTOCOL_VERSION`

와이어 스키마가 바뀌지 않으므로 `PROTOCOL_VERSION`(develop 41)을 **올리지 않는다**. `character:stats`·`info:result{look}`의 필드는 그대로이고, `glow` 값만 실제 성향을 반영한다. 성향을 와이어에 싣는 표시(`정보` 명령)는 이 토픽 범위가 아니다(§5).

### 3.7 병렬 토픽 경계

| 토픽 | 겹침 | 처리 |
|---|---|---|
| `name-ordinal-euckr-collation` (#137) | `ws/assembleDeathSeams.ts` — 그쪽은 `placeDrops`의 floor push(삽입 순서), 이쪽은 헤더 D7 절·`prepareCredits`·`commitCredits`·`PlayerDeathDeps` 타입. 다른 hunk라 텍스트 충돌은 작다. `docs/specs/combat.md`(사망 seam 절)도 둘 다 고칠 수 있다 | 나중 병합 쪽이 rebase로 정리. `world/spawn.ts`·`liveCharacterEntry.ts`·`items/*` 순서 파일은 이쪽이 건드리지 않는다 |
| `bank-command-wiring` (#275) | 예상 파일 겹침 없음. 그쪽은 `PROTOCOL_VERSION`을 올리지만 이쪽은 올리지 않으므로 번호 충돌이 없다. 그쪽이 `CURRENT_CHARACTER_SCHEMA_VERSION`을 올린다면(예상하지 않음) 나중 병합 쪽이 다음 번호로 다시 올린다 | `liveWorldWiring.ts`를 바꾸지 않아(D8) 그쪽 조립 변경과 부딪히지 않는다 |

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 값 범위 | `-1000..+1000`, 스키마에 `.min(-1000).max(1000)` | 원본 클램프(creature.c:306-309)가 유일한 쓰기 규칙의 범위다. 인코딩이 확정됐으므로 #117 때 범위를 걸지 않은 이유("한시적 인코딩", `character.ts:113-118`)가 사라졌다. DM `*set`(dm3.c:165)은 클램프 없이 int16을 쓰지만 포트에 없다. 범위 밖 값은 적립 버그이므로 저장 전에 드러나야 한다 |
| D2 중립값 | 0 | 원본 생성은 구조체를 0으로 채운다(command1.c:217). #117이 고른 sentinel 0이 그대로 원본 중립값이다 |
| D3 기존 1\|2 마이그레이션 | v8 backfill이 v7 이하 문서의 `alignment`를 **무조건** 0으로 | v7 이하의 값은 전부 선택 코드·sentinel이었다(처치 적립 D7 꺼짐). 조건부로 두면 1·2가 스칼라로 오인된다. 되돌린 코드도 v8 문서를 parse할 수 있다(0은 옛 스키마에서도 유효) |
| D4 기존 "악"(2) 캐릭터의 `chaos` | backfill이 `chaos`를 **켜지 않는다**(기존 값 유지) | 포트의 생성 화면은 PvP 동의 안내 없이 "값을 입력하세요."만 보여 줬다(`SessionPrompt.tsx:9-16`, `create:alignment` 안내 없음). 그 선택을 `chaos`로 옮기면 본인 동의 없이 PvP 대상이 된다(`setChaos` 주의, pvp-gate-opening §6). 원하면 물약으로 켤 수 있다 |
| D5 생성 선택 필드 이름 | `create:alignment`·`CreateCharacterInput.alignment` 이름 유지, JSDoc으로 의미 명시 | promptId는 와이어 문자열이라 바꾸면 `PROTOCOL_VERSION`이 오른다. DTO 이름만 바꾸면 FSM 단계 키와 어긋나고 이득이 문서뿐이다 |
| D6 전투상태 반영 | 등록 전투상태의 `alignment`를 seam이 in-place 대입(가변 carve-out) | 원본은 매 판정에 `ply->alignment`를 읽는다. 새 객체로 교체하면 호출자가 쥔 옛 참조의 `nextAttackAt`·`hpCurrent` in-place 갱신이 유실된다(`attack.ts:389`). `refreshCombatState`는 `now`와 flags 재합성이 필요한데 처치는 flags를 바꾸지 않는다 |
| D7 처치 적립 순서·원자성 | 경험치와 같은 적립 문서·같은 register·같은 markDirty | 원본은 같은 루프에서 경험치와 성향을 함께 바꾼다(creature.c:300-309). register 실패 시 둘 다 미적용인 #197 규칙을 그대로 받는다 |
| D8 조립 | `PlayerDeathDeps.combatRegistry`를 `get \| register`로 넓혀 재사용, `liveWorldWiring.ts` 무변경 | 프로덕션은 이미 같은 인스턴스를 넘긴다. wiring 파일을 키우지 않고 #275와의 충돌면을 없앤다 |
| D9 연마 성향 실패의 비법서 처리 | 이 토픽은 거부(아이템 잔류)를 유지하고, 원본의 바닥 이동·화염 문구(magic1.c:314-316)는 후속 이슈로 | 바닥 이동 표현은 생겼지만(사용 튕김의 `bounceUsedItem`) 연마용 튕김 통지는 `item:bounced.action`에 `study`가 없어 와이어 변경이 필요하다. #137이 바닥 삽입 순서를 바꾸는 중이라 겹친다. 게이트 판정 자체는 이 토픽에서 원본대로 동작한다 |
| D10 PALADIN 문구 | 피해 보정만 동작, 원본 문구("당신의 악행이 양심을 괴롭힙니다." / "당신의 선행이 능력을 배가시킵니다.", command5.c:271·275)는 후속 | 공격 결과 이벤트에 대응 필드가 없어 와이어 변경이 필요하다. 이슈 범위 4항목은 보정 "재확인"이다 |
| D11 클라이언트 안내 문구 | 원문 동의 안내 + 정수 응답 형식 | 신규 "악" 선택이 PCHAOS가 되므로 원본과 같은 동의를 받아야 한다. 다른 단계의 안내 형식(`STEP_GUIDANCE`)을 따른다 |

## 5. Non-goals

- **`정보`(info) 명령과 성향 표시** — 원본 `정보`는 "[성  향] 선/악 (악합니다/평범합니다/선합니다)"를 보여 주지만(command4.c:251-256·266-268) 포트에 명령이 없다. 명령 전체를 연결하는 후속 이슈로 둔다(성향 문구 경계 −100/101 포함).
- **연마 성향 실패의 바닥 이동·화염 문구**(D9), **PALADIN 보정 문구**(D10) — 와이어 변경이 필요한 후속.
- **기존 "악" 캐릭터의 `chaos` 자동 설정**(D4).
- **기여자 축**(원본 present, 포트 damage>0, `deathDistribution.ts:29-37`) — 처치 적립 대상은 경험치 수령자와 같다. 재검토는 별도 토픽.
- **DM 성향 설정·DM `*정보`**(dm3.c:165, dm2.c:305-307) — DM 명령 미이식.
- **방 보기의 몬스터 광채**(room.c:688-692, PKNOWA면 몬스터 목록에 "(붉은 광채)"/"(푸른 광채)") — 플레이어 성향과 무관한 몬스터 표시이고 포트 방 보기에 PKNOWA 소비가 없다. 필요하면 별도 이슈.
- **PvP 처치의 성향 변동** — 원본에 없다(combat.md:618 "처치자 보상 없음").
- **숙련(proficiency) 배열** — E6 에픽의 다른 조각, 이 이슈 범위 아님.

## 6. Open Questions

- **기존 "악"(2) 캐릭터에 `chaos`를 켤지** → 켜지 않는다(D4, 권장). 운영 데이터에 동의를 확인할 방법이 없다. 사용자 확인이 필요하면 스펙 리뷰에서 뒤집을 수 있고, 뒤집을 경우 v8 backfill에 `alignment === 2 → chaos: true`(기존 `chaos` 키가 있으면 유지) 한 줄이 늘 뿐이다.
- **연마 성향 실패 처리**를 이 토픽에 넣을지 → 넣지 않는다(D9, 권장). 후속 이슈 "연마 성향 실패의 비법서 바닥 이동"을 연다.
- **`정보` 명령** 후속 이슈를 새로 열지 → 연다(권장). 현재 담당 이슈가 없다.
- **범위 상수 위치** → `shared` 스키마 모듈에서 내보낸다(권장). 서버 클램프 헬퍼와 스키마가 같은 출처를 쓴다.
- 미해결 항목 없음.

## 7. Related Documents

- 원본 `legacy/muhan/src` (EUC-KR): `mstruct.h:176`(필드), `mtype.h:373`(PCHAOS)·`:378`(PKNOWA), `command1.c:217·302-316`(생성), `creature.c:262`(`die`)·`:300-309`(처치 적립), `command2.c:193-200·254-261`(봐 광채), `command3.c:143·152·396·402·756·765·917·926`(착용 게이트), `command4.c:251-256·266-268`(정보), `command5.c:181-195`(PvP 동의)·`:268-277`(PALADIN), `magic1.c:312-318`(연마)·`:421·616·725`(사용 튕김)·`:548-549`(성향과 물약), `player.c:1473-1515`(`low_piety_alg`), `room.c:688-692`, `dm2.c:305-307`, `dm3.c:165`
- `docs/specs/character-flags.md`, `docs/specs/persistence.md`, `docs/specs/account-character.md`, `docs/specs/combat.md`, `docs/specs/magic-progression.md`, `docs/specs/items-equipment.md`, `docs/specs/info-commands.md`, `docs/specs/transport-shell.md`
- `docs/research/issue-review-20261201.md` §3.2(#123 흡수 — D7 성향 델타)
- 병합된 pvp-gate-opening 스펙(`git show 7dbe110:docs/topics/pvp-gate-opening/spec.md` §5·§6)
- GitHub #123, #117, #204, #248, #195, #197, #196, #137, #275

## 8. Test Strategy

**단위**
- `character/alignment.test.ts`: `applyAlignmentDelta` 표 — `(0, +200) → 200`, `(950, +100) → 1000`, `(1000, +1) → 1000`, `(-950, -100) → -1000`, `(-1000, -1) → -1000`, `(1000, -200) → 800`, `(0, 0) → 0`이고 `Object.is(result, -0)`가 거짓. fast-check: 임의 시작값(범위 안)과 임의 델타 열(각 ±200 안)을 fold한 결과가 항상 `[-1000, 1000]`이고, 매 단계 클램프 참조 구현과 같다.
- `repo/characterBackfill.test.ts`: V8 — v7 문서 `alignment` 1·2·0 → 0, `schemaVersion` 8, `chaos` 부재는 부재 그대로·`true`는 `true` 그대로·`false`는 `false`, 다른 필드 불변, 입력 비변형. v8 문서(`alignment: -500`)는 그대로 반환. v5 문서(alignment 없음) → 체인 전체 후 0·v8. stepwise 규약: V6·V7이 v8 문서를 통과시킨다.
- `shared/src/schema/character.test.ts`: `-1000`·`1000` 통과, `-1001`·`1001`·`1.5` 거부.
- `ws/fsm/sessionFsm.test.ts`: 응답 계약 불변(1·2 통과, 0·3 거부) 회귀.
- `auth/firebaseSessionAuthAdapter.test.ts`: 선택 2 → 저장 문서 `alignment 0`·`chaos true`, 선택 1 → `alignment 0`·`chaos false`. `composeCharacterFlags` 결과에 PCHAOS 비트가 선택 2에서만 선다.
- `auth/devSeedCharacter.test.ts`: 시드 성향 0.
- **경계(소비처, 코드 불변 — 실제 값 고정)**:
  - 연마 `learning.test.ts`: OGOODO 비법서 `-101` 실패·`-100` 통과, OEVILO `101` 실패·`100` 통과, 두 플래그 없는 비법서는 `±1000` 통과.
  - 착용 `items/flags.test.ts`: OGOODO `-51` 거부·`-50` 허용, OEVILO `51` 거부·`50` 허용.
  - 사용 튕김 `itemUseCommon.test.ts`: `-101`/`-100`, `101`/`100`.
  - PALADIN `attackStats.test.ts`: `-1 → trunc(n/2)`, `0 → n`, `250 → n`, `251 → n + rng(1,3)`.
  - 선공 `aggro.test.ts`: MGAGGR `99` 제외·`100` 후보, MEAGGR `-99` 제외·`-100` 후보.
  - 광채 `lookCreature.test.ts`: 자신 `-1` red·`0` null·`1` blue, 사람 `-101` null·`-100` blue·`100` blue·`101` null.
- `assembleDeathSeams.test.ts`: 몬스터 성향 `-500` 처치 → 기여자 성향 `+100`, `+1000` → `-200`, `0` → 불변. 시작 `950` + 델타 `+200` → `1000`(클램프). 기여자 2명 모두 같은 델타. register가 던진 기여자는 경험치·성향 모두 미적용, markDirty만 던진 기여자는 라이브 성향이 올라 있다. 등록 전투상태가 있으면 **같은 객체**의 `alignment`가 바뀌고(참조 동일성 단언), 없으면 등록이 생기지 않는다. `syncCombatAlignment`가 던져도 다음 기여자·drops 투입이 계속된다.

**통합**
- `characterRepository` 실제 MongoDB: v7 raw 문서(`alignment: 2`, `chaos` 없음) 삽입 → `findById`가 `alignment 0`·`schemaVersion 8`·`chaos` 부재. markDirty flush 뒤 저장 문서가 v8로 올라 있다.
- 라이브 월드(`combatWiring` 또는 기존 공격 통합 테스트 확장): PALADIN 캐릭터가 성향 200으로 시작해(픽스처) 성향 -500인 몬스터를 처치해 성향이 300이 된 뒤, **같은 전투 등록 상태로** 다음 자동 라운드의 피해가 `+rng(1,3)` 갈래를 탄다(rng 주입). 공격 명령 재조립 없이도 반영되는 것이 D6의 회귀 테스트다.
- 성향형 선공: MEAGGR 몬스터가 있는 방에서 처치 적립으로 성향이 `-100` 이하가 된 플레이어를 다음 tick 선공 후보로 고른다.
- 생성 E2E(`plugin.e2e`/`sessionAuthFlow.integration` 확장): 인터뷰 선택 2로 만든 캐릭터가 PvP 동의 게이트를 통과하는 쪽(PCHAOS)으로 판정된다.

**클라이언트**
- `SessionPrompt.test.tsx`: `create:alignment` 프롬프트가 원문 동의 안내와 `(1=선함, 2=악함)`을 보여 준다.

**검증 게이트**: 기존 테스트의 `alignment: 1`/`2` 픽스처는 범위 안 정수라 스키마 변경으로 깨지지 않는다. 깨지는 테스트는 "1=선" 의미에 기대는 단언(dev 시드, 생성 어댑터, 자신 광채 blue)뿐이어야 하며, 그 밖의 실패는 회귀로 본다.
