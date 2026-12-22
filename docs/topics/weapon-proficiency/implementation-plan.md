# Implementation Plan: weapon-proficiency

## Overview

원본의 무기 숙련 다섯(도·검·봉·창·궁)을 캐릭터에 저장하고, 전투와 정보 화면에서 읽고, 공격과 임무 보상으로 올린다. 지금은 숙련이 늘 0이라 명중·피해·치명타·떨어뜨림이 원본보다 낮다. 와이어와 클라이언트는 바꾸지 않는다.

Story는 다섯이다. 저장과 순수 모듈(1) → 읽기(2) → 타격 성장(3) → 기습·맹공과 임무 몫(4) → 기준 문서(5). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다. 플레이어에게 보이는 변화는 Story 2부터다(시작 숙련 1024가 읽힌다).

## Spec Reference

> Based on: `docs/topics/weapon-proficiency/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #396 (일부만 다루므로 닫지 않는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호와 줄 수는 develop `a41428fb`에서 읽은 값이다. 착수 때 `MB`에서 다시 확인하고, 밀렸으면 함수 이름을 따른다.

### P-0 착수 조건과 도우미

셸을 새로 열 때마다 다시 실행한다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
removed() { git diff -U0 "$MB" -- "$@" | grep -E '^-[^-]' ; }
```

착수 조건은 #405(PR #414)의 병합이다. 아래가 exit 0이 아니면 시작하지 않고 보고한다.

```bash
git show "$MB:packages/server/src/ws/combatCommandDeps.ts" | grep -q 'spellWorld'
```

- 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다.
- 로컬 기록은 `docs/_local/topics/weapon-proficiency/`(git-ignored)에 둔다.

### P-B develop 병합

Story 경계마다 `git fetch origin` 뒤 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`을 하고, 충돌을 정리해 병합 커밋을 만든다. 그 뒤 `MB`와 P-L 기준값을 다시 재고 P-V를 다시 돌린다.

- `combatCommandDeps.ts`·`combatHandlerDeps.ts`: #405의 `spellWorld`와 이 토픽의 필드를 모두 남긴다.
- #409와는 코드가 겹치지 않는다. `persistence.md`·`account-character.md`가 충돌하면 양쪽을 모두 남긴다.
- 프로토콜 번호는 develop의 값을 그대로 받는다. 이 토픽은 번호를 올리지 않는다.

### P-L 줄 수 상한

기존 코드 파일은 800줄을 넘기지 않는다. 새 파일은 테스트를 포함해 400줄 미만이다.

| 파일 | 실측 | N | Story |
|---|---|---|---|
| `shared/src/schema/character.ts` | 237 | +12 | 1 |
| `server/src/world/markCharacterDirty.ts` | 272 | +6 | 1 |
| `server/src/combat/playerState.ts` | 193 | +15 | 2 |
| `server/src/ws/handlers/infoSheetCommand.ts` | 189 | +6 | 2 |
| `server/src/combat/resolveAttack.ts` | 349 | +40 | 2·3 |
| `server/src/combat/combatTick.ts` | 510 | +10 | 3 |
| `server/src/ws/tickHandlerWiring.ts` | 139 | +10 | 3 |
| `server/src/ws/combatCommandDeps.ts` | #405 뒤 90 | +8 | 3 |
| `server/src/ws/handlers/combatHandlerDeps.ts` | 107(#405 앞) | +10 | 3 |
| `server/src/ws/handlers/attack.ts` | 457 | +3 | 3 |
| `server/src/ws/handlers/meleeSkillCreature.ts` | 314 | +20 | 4 |

상한에 가깝거나 넘은 테스트 파일에는 새 사례를 넣지 않는다: `combatTick.test.ts` 954, `resolveAttack.test.ts` 776, `character.test.ts` 739, `attackLiveWorld.e2e.test.ts` 736, `markCharacterDirty.test.ts` 693(P-T의 한 줄만). 새 사례는 새 파일에 쓴다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 고쳐야 할 일이 생기면 P-X대로 멈춘다.

```bash
git diff --exit-code "$MB" -- packages/shared/src/protocol packages/client data \
  "$S/repo" "$S/auth" "$S/progression" "$S/magic" "$S/items/equipStats.ts" "$S/ws/liveWorldWiring.ts"
```

도망·백치술·사망의 숙련 하향은 만들지 않는다(스펙 D7).

### P-T 고칠 수 있는 기존 테스트

| # | 파일 | 단언 | 수정 | Story |
|---|---|---|---|---|
| G1 | `server/src/world/markCharacterDirty.test.ts:574-625` | 스키마 키 목록 정확 일치 | `'weapon',` 뒤에 `'weaponProficiency',` 한 줄 | 1 |
| G2 | `server/src/combat/assemblePlayerCombatState.test.ts:104-111·159-166` | 무기 서술자 정확 일치 | `proficiencyIndex: 0` 한 줄씩 | 2 |
| G3 | `server/src/quest/quests.test.ts:76-81` | 완료 문서 정확 일치 | `weaponProficiency: [13, 13, 13, 13, 13]` 한 줄 | 4 |
| G4 | `server/src/ws/handlers/questCommit.test.ts:73-78` | 완료 문서 정확 일치 | 다섯 칸 `share` 한 줄 | 4 |

G3·G4는 픽스처에 `weapon`이 없다는 전제의 값이다. 있으면 그 칸에 1024를 더한다.

**고치지 않고 통과해야 하는 가드**: `buildStatContext.test.ts:37`, `infoCommand.sheet.test.ts:205-229`, `infoSheetLiveWorld.integration.test.ts`(모두 `weapon` 없는 픽스처라 0), `resolveAttack.test.ts`·`attackStats.test.ts`·`combatTick*.test.ts`(% 값을 직접 넣는다), `equipLiveWorld.integration.test.ts`, `meleeSkillCreature.outcome.test.ts:209`, 임무 테스트 중 `toMatchObject`를 쓰는 `{get,getAll,trade,talk}.quest.test.ts`와 `questLiveWorld.integration.test.ts`.

**가짜 구현**: `ResolveContext`·`CombatTickDeps`·`AttackHandlerDeps`의 새 필드 `growWeaponProficiency`와 `WeaponDamage.proficiencyIndex`·`PlayerCombatState.bareHandProficiency`는 선택 필드다. 그래서 `attack.testutil.ts`, `combatTick.testutil.ts`, `creatureTickLiveWorld.testutil.ts`와 상태 리터럴은 고치지 않는다. 실제 배선이 빠지는 것은 타입이 잡지 못하므로 Story 3의 배선 테스트가 잡는다.

첫 Story 전에 다시 돌려 `guard-grep.txt`에 남긴다. 표에 없는 정확 일치가 나오면 P-X를 따른다.

```bash
grep -rnE 'proficiency|weaponProficiency|UNPERSISTED_PROFICIENCY' packages/server/src --include='*.test.ts' --include='*.testutil.ts'
grep -rln 'completedQuests' packages/server/src --include='*.test.ts'
grep -rnE 'Object\.keys\(characterSchema|SNAPSHOT_KEYS' packages --include='*.ts' --exclude-dir=node_modules --exclude-dir=dist
```

### P-X 계획 밖 변경

- P-T 밖의 테스트가 **컴파일만** 깨지고 필수 의존 한 줄로 풀리면 그 한 줄만 더하고 로컬 기록에 남긴다.
- 단언이 깨지면 고치지 않는다. 구현으로 풀리지 않으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.
- P-F 파일을 고쳐야 하거나 P-L을 넘으면 같은 방식으로 멈춘다.

### P-V 검증 명령

각 Story 커밋 전 아래 다섯이 모두 exit 0이다. 실 Mongo 통합 테스트가 포함된다.

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
```

### P-M 커밋

- `git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다.
- 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.
- 커밋 전 `git diff --cached --name-only`에 이 Story의 파일과 토픽 폴더의 진행 표시만 있는지 본다.

## Story List

### [x] Story 1: 숙련 필드와 순수 모듈

- **Type**: tdd
- **Goal**: 숙련 다섯을 문서에 담을 수 있게 하고, 시작값·환산·증가를 순수 함수로 원본과 같게 만든다(G1, 스펙 §3.2, D1·D2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the schema field and snapshot copy
    - 새 `packages/shared/src/schema/character.weaponProficiency.test.ts`: 필드 없는 문서와 다섯 칸 통과. 네 칸·여섯 칸·음수·소수 거부. 파싱 결과에 키를 새로 만들지 않는다.
    - 새 `packages/server/src/world/markCharacterDirty.weaponProficiency.test.ts`(선례 `markCharacterDirty.quests.test.ts`): 스냅샷 배열이 라이브와 다른 참조이고 라이브 변이에 변하지 않는다. 필드가 없으면 스냅샷에도 키가 없다. G1을 고친다.
  - [x] T1.2 — Add the optional weaponProficiency field and copy it in snapshots
    - `character.ts`의 `completedQuests` 뒤에 선택 튜플을 둔다. 스키마 버전·backfill·생성 코드는 고치지 않는다. `snapshotCharacter`에 복사를 더한다.
  - [x] T1.3 — Write the independent profic oracle generator and its fixture
    - 새 `packages/shared/src/oracle/generators/proficFixture.ts`와 `.test.ts`(선례 `mproficFixture`), `packages/shared/src/oracle/fixtures/profic.json`. 원본 `player.c:1120-1196`의 표를 server 코드를 보지 않고 옮겨 적는다. 직업 1~12마다 0, 각 임계의 바로 앞·경계, 5억, 5억 초과를 담는다.
  - [x] T1.4 — Write failing tests for the pure proficiency module
    - 새 `packages/server/src/combat/weaponProficiency.test.ts`: 골든 전 사례. 임계 5076(불제자·무사·자객)과 3939232를 리터럴로 고정. 1024에서 검사 20·권법가 6·도둑 4·무사 3·도술사 1. 시작값은 필드 우선, `weapon` 1~5, 없음. `weaponIndexOf`는 0~4 그대로이고 5 이상은 4. 덧셈은 `Number.MAX_SAFE_INTEGER`에서 멈춘다. 입력을 바꾸지 않는다.
    - 새 `packages/server/src/combat/weaponProficiency.property.test.ts`: 누적값이 늘면 환산값이 줄지 않고 0~110이다.
  - [x] T1.5 — Implement the pure proficiency module
    - 새 `packages/server/src/combat/weaponProficiency.ts`: `profic(class, value)`, `weaponProficiencyOf(character)`, `weaponIndexOf(type)`, `growWeaponProficiency(character, index, amount)`(양이 0이면 같은 참조), `addProficiencyShare(character, share)`(다섯 칸에 더한 새 튜플).
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter shared exec vitest run src/schema/character.weaponProficiency.test.ts src/oracle/generators/proficFixture.test.ts` exit 0
  - [x] `pnpm --filter server exec vitest run src/combat/weaponProficiency.test.ts src/combat/weaponProficiency.property.test.ts src/world/markCharacterDirty.weaponProficiency.test.ts src/world/markCharacterDirty.test.ts` exit 0
  - [x] 하향 함수 없음: `grep -rnE 'lowerProficiency|capProficiencyOnDeath' packages/server/src` 출력 0줄, exit 1
  - [x] G1 보존: `removed packages/server/src/world/markCharacterDirty.test.ts` 출력 0줄, exit 1
  - [x] P-L·P-F·P-T(G1만) 통과
- **Done**: 71f689df871be4194c0260be72b1cbd829f3859c
- **Commit**: `feat(server): 무기 숙련 필드와 환산식을 더한다`
  ```
  캐릭터 문서에 무기 숙련 다섯을 선택 필드로 더하고 원본의 직업별 환산표를
  순수 모듈로 옮긴다. 필드가 없는 문서는 생성 때 고른 무기 칸을 1024로 읽어
  운영 데이터를 바꾸지 않는다. 전투는 아직 이 값을 읽지 않는다.

  Refs #396
  ```

### [x] Story 2: 전투상태와 정보 화면이 숙련을 읽는다

- **Type**: tdd
- **Goal**: 명중·피해·치명타·떨어뜨림과 `정보`가 실제 숙련 %를 쓴다(G2·G4, 스펙 §3.3).
- **Tasks**:
  - [x] T2.1 — Write failing tests for assembled proficiency values
    - 새 `packages/server/src/combat/assemblePlayerCombatState.weaponProficiency.test.ts`: 무기 종류 0~4가 그 칸을 읽고 6·7·8은 궁 칸을 읽는다. 맨손은 `weapon`이 null이고 `bareHandProficiency`가 봉 %다. 필드 없는 검사(`weapon: 1`)가 도를 들면 20이고 THAC0가 `weapon` 없는 같은 문서보다 1 낮다. `buildStatContext`도 같은 값을 낸다.
    - 새 `packages/server/src/combat/resolveAttack.bareHand.test.ts`: 맨손 치명타·떨어뜨림 판정이 봉 숙련을 쓰고, 필드가 없으면 0과 같고, 맨손 피해식에는 숙련 항이 없다.
    - 새 `packages/server/src/ws/handlers/infoCommand.weaponProficiency.test.ts`: 다섯 칸이 각각 다른 값을 순서대로 보이고, 필드 없는 `weapon: 2` 검사는 둘째 칸만 20이다.
  - [x] T2.2 — Assemble proficiency into the combat state and stat context
    - `WeaponDamage`에 선택 `proficiencyIndex`, `PlayerCombatState`에 선택 `bareHandProficiency`. `UNPERSISTED_PROFICIENCY`를 지우고 divergence D2 주석을 고친다. `resolveAttack.ts`의 `modProfic` null 갈래가 `bareHandProficiency ?? 0`을 나눗수로 나눈다.
    - G2를 고친다.
  - [x] T2.3 — Show the real proficiency values in the info sheet
    - `infoSheetCommand.ts`의 다섯 칸에 `profic(class, 값[i])`를 싣는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/combat/assemblePlayerCombatState.weaponProficiency.test.ts src/combat/resolveAttack.bareHand.test.ts src/ws/handlers/infoCommand.weaponProficiency.test.ts` exit 0
  - [x] `grep -rn 'UNPERSISTED_PROFICIENCY' packages --include='*.ts' --exclude-dir=node_modules --exclude-dir=dist` 출력 0줄, exit 1
  - [x] 기존 0 단언 보존: `git diff --exit-code "$MB" -- "$S/combat/buildStatContext.test.ts" "$S/ws/handlers/infoCommand.sheet.test.ts" "$S/combat/resolveAttack.test.ts"` exit 0
  - [x] P-L·P-F·P-T(G1·G2만) 통과
- **Done**: a94c75f730144447901c7dd8d10345441b251019
- **Commit**: `feat(server): 전투와 정보 화면이 무기 숙련을 읽는다`
  ```
  늘 0이던 숙련 자리에 캐릭터의 값을 직업별로 환산해 싣는다. 맨손은 원본처럼
  봉 숙련으로 명중과 치명타를 판정한다. 정보의 무기 사용 능력도 같은 값을
  보인다. 새 검사는 시작 무기로 명중과 피해가 조금 오른다.

  Refs #396
  ```

### [x] Story 3: 몬스터를 무기로 맞히면 숙련이 오른다

- **Type**: tdd
- **Goal**: 공격 명령과 자동 반격의 타격마다 원본 식만큼 올리고, 뒤따르는 저장이 그 값을 되돌리지 않게 한다(G3, 스펙 §3.4, D3~D6).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the growth notice in resolveAttack
    - 새 `packages/server/src/combat/resolveAttack.weaponGrowth.test.ts`: 성장량이 `min(trunc(m·경험치/최대체력), 경험치)`이고 `m`은 남은 체력에서 잘린다. 다중 공격은 타격마다 한 번. 빗맞음·떨어뜨림·맨손·사람 대상·몬스터 공격자·성장량 0은 부르지 않는다. 통지는 사망 seam보다 먼저다.
  - [x] T3.2 — Notify growth from performStrike through an optional seam
    - `ResolveContext`에 `growWeaponProficiency?: (characterId, index, amount) => void`. `accumulateDamage` 바로 뒤에서 부르고 식은 `magic/realmGrowth.ts`의 `realmGrowthAmount`를 쓴다.
  - [x] T3.3 — Write failing tests for committing growth to the live document
    - 새 `packages/server/src/ws/weaponGrowth.test.ts`: 부를 때마다 라이브를 다시 읽는다. 새 문서를 등록하고 저장 표시를 한 번 한다. 등록된 전투상태는 **같은 객체**로 남고 환산값만 바뀐다. 든 무기와 다른 칸이 오르면 그 무기의 %는 그대로다. 봉 칸이 오르면 `bareHandProficiency`도 바뀐다. 라이브 없음은 무동작. 등록·저장 표시가 던지면 기록하고 밖으로 던지지 않는다.
  - [x] T3.4 — Implement and wire the growth committer
    - 새 `packages/server/src/ws/weaponGrowth.ts`의 `createWeaponGrowth({ liveRegistry, combatRegistry, markCharacterDirty, logger })`. 내부 상태가 없으므로 두 곳에서 만들어도 된다. `playerState.ts`의 `weapon`은 `readonly`를 풀거나 `proficiency`만 가변으로 두고 까닭을 적는다(`alignment` 선례).
    - `combatHandlerDeps.ts`에 선택 필드, `combatCommandDeps.ts`의 `base`에서 생성, `attack.ts`의 `initiateAttack` 문맥에 전달. `combatTick.ts`의 의존과 틱 문맥에 더하고 `tickHandlerWiring.ts`가 `parts.notifierDeps`와 묶음 logger로 만들어 넘긴다. `liveWorldWiring.ts`는 고치지 않는다.
  - [x] T3.5 — Prove growth survives every later write in the real wiring
    - 새 `packages/server/src/ws/weaponProficiencyLiveWorld.integration.test.ts`(실제 조립, 소켓 없음. 선례 `equipLiveWorld.integration.test.ts`·`creatureTickLiveWorld.testutil.ts`): 공격 명령 처치 뒤 성장과 사망 보상 경험치가 함께 남는다. **피해를 받지 않고 반격만 한 라운드**에서도 저장 표시된 스냅샷에 새 값이 있다. 성장 뒤 피해를 받은 라운드·도망·시전·임무 완료를 지나도 값이 남는다. `정보`의 칸이 오른다.
    - 새 `packages/server/src/ws/weaponProficiencyLiveWorld.save.integration.test.ts`(실 Mongo. 선례 `castLiveWorld.save.integration.test.ts`): 필드 없는 캐릭터로 들어와 때리고 나가 저장한 문서가 `시작값 + 성장량`이고, 다시 들어와도 같다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/combat/resolveAttack.weaponGrowth.test.ts src/ws/weaponGrowth.test.ts src/ws/weaponProficiencyLiveWorld.integration.test.ts src/ws/weaponProficiencyLiveWorld.save.integration.test.ts` exit 0
  - [x] 두 배선: `grep -l 'createWeaponGrowth(' "$S/ws/combatCommandDeps.ts" "$S/ws/tickHandlerWiring.ts" | wc -l` 출력 2
  - [x] 배선 검출력: 두 파일의 전달 줄을 하나씩 지우면 통합 테스트가 실패하는 것을 확인하고 되돌린다. 결과를 로컬 기록에 남긴다
  - [x] 기존 전투 테스트 보존: `git diff --exit-code "$MB" -- "$S/combat/resolveAttack.test.ts" "$S/combat/combatTick.test.ts" "$S/combat/initiateAttack.test.ts" "$S/ws/handlers/attack.test.ts"` exit 0
  - [x] P-L·P-F·P-T(새 수정 없음) 통과
- **Done**: c680aa8d39ebd0b44782b02f2c625c7071c19973
- **Commit**: `feat(server): 몬스터를 무기로 맞히면 숙련이 오른다`
  ```
  공격 명령과 자동 반격의 타격마다 원본 식만큼 든 무기의 숙련을 올린다.
  사망 보상처럼 라이브 문서에 바로 확정해 뒤이은 저장이 옛 값으로 덮지 않는다.
  라운드 되쓰기는 체력이 바뀐 사람만 다루므로 성장 쪽에서 저장 표시를 한다.

  Refs #396
  ```

### [x] Story 4: 기습·맹공 성장과 임무 몫

- **Type**: tdd
- **Goal**: 공통 타격을 거치지 않는 두 기술과 임무 완료도 원본처럼 무기 숙련을 올린다(G3·G5, 스펙 §3.4, D8).
- **Tasks**:
  - [x] T4.1 — Write failing tests for backstab and bash growth
    - 새 `packages/server/src/ws/handlers/meleeSkillCreature.weaponGrowth.test.ts`: 기습·맹공이 맞으면 `strike.damage.ledger`로 계산한 양을 한 번 통지하고 사망 seam보다 먼저다. 빗맞음·맨손·성장량 0·교란·차기는 통지하지 않는다. 대기 공유 기술도 통지하지 않는다.
  - [x] T4.2 — Notify growth before strikeCreature for backstab and bash
    - `executeCreatureMeleeSkill`에서 `strikeCreature` 앞에 둔다. `strikeCreature` 안에는 넣지 않는다. 머리 주석의 "숙련은 옮기지 않는다(D11)"를 고친다.
  - [x] T4.3 — Write failing tests for the quest share of weapon proficiency
    - 새 `packages/server/src/quest/quests.weaponShare.test.ts`: 필드 없는 `weapon: 3` 문서는 셋째 칸이 `1024 + 몫`이고 나머지는 몫이다. 필드가 있으면 그 값에 더한다. 두 임무를 이어 완료하면 두 몫이 쌓인다. 입력을 바꾸지 않는다. G3·G4를 고친다.
  - [x] T4.4 — Add the weapon share to completeQuest
    - `addProficiencyShare`를 쓰고 "그 몫은 버리고" 주석을 고친다. 완료 뒤 전투상태는 기존 재조립 경로가 새 값을 싣는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/meleeSkillCreature.weaponGrowth.test.ts src/quest/quests.weaponShare.test.ts src/quest/quests.test.ts src/ws/handlers/questCommit.test.ts` exit 0
  - [x] 기존 단언 보존: `removed "$S/quest/quests.test.ts" "$S/ws/handlers/questCommit.test.ts"` 출력 0줄, exit 1
  - [x] P-L·P-F·P-T(G1~G4만) 통과
- **Done**: df653f07a6c4ae4ad903d20776abb8fb9d8e4cb1
- **Commit**: `feat(server): 기습과 맹공, 임무 보상으로 무기 숙련을 올린다`
  ```
  기습과 맹공은 공통 타격을 거치지 않아 따로 성장을 알린다. 임무 완료는 마법
  영역 넷에만 주던 몫을 원본대로 무기 다섯에도 준다. 이미 받은 임무의 몫은
  소급하지 않는다.

  Refs #396
  ```

### [ ] Story 5: 기준 문서

- **Type**: config
- **Goal**: 숙련의 저장·읽기·성장과 남은 후속을 기준 문서에 적고 "숙련이 없다"는 옛 문장을 고친다(스펙 §3.6).
- **Tasks**:
  - [ ] T5.1 — Add the weapon proficiency section to combat.md
    - `### 알려진 차이·후속(#189)` 앞에 새 절: 환산표, 시작값, 읽는 자리, 성장 식과 순서, 라이브 확정 까닭, 저장 빈도. 후속으로 하향의 원본 식 요약과 위험(스펙 §5)을 옮긴다. `:771`의 숙련 미이식 문장을 고치고 `:340`·`:763`의 하향 미이식은 새 절을 가리키게 한다.
  - [ ] T5.2 — Fix the lines that say proficiency is missing
    - `quests.md`(:5·:76·:114·D4·:149. `:150` 하향은 후속으로 남긴다), `info-commands.md`(:193·:327·H-D5), `class-skills.md`(D11 :413·:423), `items-equipment.md`(:605), `item-trade.md`(:139·:151), `monster-talk.md`(:274·:286).
  - [ ] T5.3 — Document the field, start value, and rollback
    - `persistence.md`의 캐릭터 필드 표와 `account-character.md`의 생성 설명. 되돌리기는 스펙의 절차대로 서버를 내리고 `db.characters.updateMany({}, { $unset: { weaponProficiency: '' } })`를 돌린 뒤 옛 빌드를 올리는 것이며, 쌓은 숙련이 사라진다고 적는다. 배포 때 실행하는 명령은 없다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -rn 'UNPERSISTED_PROFICIENCY' docs/specs` 출력 0줄, exit 1
  - [ ] `for f in combat quests info-commands persistence account-character; do grep -q 'weaponProficiency' "docs/specs/$f.md" || echo "$f"; done` 출력 0줄
  - [ ] `grep -c 'unset: { weaponProficiency' docs/specs/persistence.md` 출력 1, exit 0
  - [ ] 코드 불변: `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 무기 숙련 기준을 문서에 더한다`
  ```
  전투 문서에 숙련의 환산과 성장, 저장 경로를 더하고 숙련이 없다고 적은
  문장들을 고친다. 도망·백치술·사망의 숙련 감소와 몬스터 처치 임무는 후속으로
  남긴다.

  Refs #396
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 뒤이은 저장이 성장을 옛 값으로 덮는다 | 라이브 문서를 단일 출처로 두고 T3.5가 사망 보상·라운드·도망·시전·임무를 하나씩 확인한다 |
| 선택 seam이라 배선이 빠져도 컴파일된다 | 실제 조립 통합 테스트와 배선 제거 확인(Story 3) |
| 시작 숙련 때문에 기존 전투 기대값이 바뀐다 | 픽스처에 `weapon`이 없는 전제를 첫 전체 테스트로 확인하고, 깨지면 P-X대로 멈춘다 |
| 필드를 모르는 빌드로 되돌리면 문서가 거부된다 | Story 5의 되돌리기 절차 |

## Overall Acceptance Criteria

- [ ] G1: 필드 없는 문서가 읽히고 시작값이 정해지며, 저장·재접속 뒤 값이 같다
- [ ] G2: 전투가 원본 환산값을 읽고 골든 전 사례가 통과한다
- [ ] G3: 공격·반격·기습·맹공으로 오르고 뒤이은 저장이 되돌리지 않는다
- [ ] G4: `정보`의 다섯 칸이 실제 값이다
- [ ] G5: 임무 완료가 무기 다섯에 몫을 더한다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
