# Implementation Plan: pvp-gate-opening

## Overview

근접 공격(`combat:attack`)이 사람을 지목하면 지금은 `checkPvpGate`에 닿기 전에 `PLAYER_TARGET_REJECT`로 일괄 거부한다. 이 계획은 그 거부를 걷어내고 원본 `attack`·`attack_crt`의 사람 대상 분기를 원본 순서대로 연결한다: 자기·짧은 질의 거부 → 은신·투명 해제와 기본 쿨다운 소모 → 안전지대·선악·패거리 게이트 → 다중공격 타격(피해자 class ≥ DM이면 base 0 → 1) → 피해자 HP 되쓰기 또는 PvP 전용 사망. 순수 규칙(게이트 입력·DM 피해·PvP 사망 규칙)을 먼저 고정하고, 와이어·클라이언트 표시를 더한 뒤, 의존 조립과 핸들러 개방을 마지막에 둔다. 각 Story는 커밋 하나이고, 앞 Story만 있어도 빌드·타입 검사·테스트가 통과한다. 핸들러 개방(Story 8) 전에는 프로덕션 동작이 바뀌지 않는다.

### 모든 Story에 공통인 완료 조건

아래 세 항목은 모든 Story의 Completion Criteria에 다시 적는다.

- `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다.
- `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 `797` 이하다(계획 작성 시점 797줄, 스펙 D14).
- import만 하는 파일 6개가 바뀌지 않는다: `git diff --name-only HEAD -- packages/server/src/ws/playerDeathNotice.ts packages/server/src/ws/moveWiring.ts packages/server/src/ws/healthPulseWiring.ts packages/server/src/ws/handlers/move.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/observerBroadcast.ts` 출력이 비어 있다(스펙 §3.7).

### 계획에서 정한 구현 세부 (스펙 범위 안)

| # | 결정 | 근거 |
|---|---|---|
| P1 | `wireAttackSchema`를 새 모듈 `packages/shared/src/protocol/wireAttack.ts`로 옮기고 `events.ts`가 import한 뒤 다시 export한다 | `pvpEvents.ts`가 `events.ts`에서 import하고 `events.ts`가 `pvpEvents.ts`를 import하면 순환 import가 된다. 모듈 최상위의 `z.array(wireAttackSchema)`가 초기화 전 바인딩을 읽어 TDZ 오류가 날 수 있다. 스펙 §3.6의 "events.ts에서 export해 공유"는 재export로 지킨다. 그래서 `events.ts`의 변경은 "import + 유니온 세 줄"보다 조금 크다(정의 삭제·재export 한 줄 추가) |
| P2 | `eucKrByteLength`를 새 파일 `packages/server/src/world/eucKrByteLength.ts`에 둔다 | 스펙 §3.1이 "roomTargetResolvers.ts 옆 이름 매칭 계층"을 지정했다. 병렬 토픽 `name-ordinal-euckr-collation`이 `roomTargetResolvers.ts`를 고치므로 같은 디렉토리의 별도 파일로 두어 충돌을 피한다 |
| P3 | 클라이언트 PvP 요약은 새 파일 `packages/client/src/components/describePvpEvent.ts`에 두고 `describeEvent.ts`의 `describeCombatEvent`에서 위임한다 | `describeEvent.ts`가 이미 720줄이다. 다른 이벤트 군(`describeDoorEvent.ts` 등)도 같은 방식으로 나뉘어 있다 |
| P4 | 와이어 Story(4)에 클라이언트 분류표 두 개(`errorLifetime.ts`·`combatLogFilter.ts`)의 키 추가를 함께 넣는다 | 두 표 모두 `Record<ServerEvent['type'], boolean>`이라 shared에 variant만 더하면 클라이언트 타입 검사가 실패한다. 커밋마다 `pnpm type-check`가 통과해야 한다 |
| P5 | PvP 타격의 `ResolveContext.ledger`에는 `createDamageLedger()`로 만든 일회용 원장을 넘긴다 | `resolveAttack`은 플레이어 대상 원장을 누적하지 않는다(`resolveAttack.ts:250`). `deps.ledgers.for(victimId)`를 쓰면 몬스터 원장 라우터에 피해자 id로 빈 항목이 남는다 |
| P6 | `firePvpDeath`는 `firePlayerDeathImpl`의 준비·확정 함수에 PvP 모드 인자를 더해 구현한다. 바닥 투입 줄(`room.items.push(...floorItems)`, 현재 :463)은 건드리지 않는다 | 병렬 토픽이 `assembleDeathSeams.ts:285`·`:463`의 push를 `insertFloorItem`으로 바꾼다. 같은 줄을 고치지 않아야 병합 충돌이 작다 |
| P7 | `checkWar`의 세 번째 인자 `atWar`는 원본 `AT_WAR` 정수 인코딩(`family1 * 16 + family2`, 0이면 전쟁 없음)을 그대로 받는다 | command12.c:436-437이 `AT_WAR/16`·`AT_WAR%16`으로 두 패거리를 꺼낸다. 같은 인코딩이면 전쟁 이식 때 값만 주입하면 된다(스펙 D2) |

### 병렬 토픽(`name-ordinal-euckr-collation`)과 겹치는 파일

| 파일 | 이 토픽 | 병렬 토픽 | 대응 |
|---|---|---|---|
| `packages/server/src/world/roomTargetResolvers.ts` | 바꾸지 않음 | 플레이어 리졸버 순서 | P2로 회피 |
| `packages/server/src/ws/assembleDeathSeams.ts` | `firePvpDeath` 추가(Story 3) | :285·:463 바닥 push 교체 | P6. 늦게 병합하는 쪽이 문맥 충돌만 해소한다 |
| `packages/server/src/ws/handlers/attack.test.ts` | 사람 지목 거부 2케이스만 수정(Story 8) | 서수 회귀 케이스 추가 가능 | 새 PvP 테스트는 새 파일 `attack.pvp.test.ts`·`attack.pvpDeath.test.ts`에 둔다 |
| 사망 바닥 아이템 순서 | 통합 테스트(Story 8)가 장비 바닥 이동을 단언 | 바닥 삽입 순서 변경 | 바닥 아이템 단언은 배열 위치가 아니라 포함 여부(`expect.arrayContaining`)로 쓴다 |
| `PROTOCOL_VERSION` | 41로 올림(Story 4) | 올리지 않음(병렬 스펙 D7) | 충돌 없음 |

### 작업 규칙

- 기존 파일을 통째로 prettier로 포맷하지 않는다. 바꾼 줄만 포맷한다.
- `PROTOCOL_VERSION`은 develop의 현재 값보다 하나 올린다. 계획 작성 시점 develop은 40이라 41이다. Story 4 구현 전에 develop 값을 다시 확인하고, 병렬 토픽이 먼저 올렸으면 develop을 병합한 뒤 그다음 값으로 올린다(스펙 D15).
- 기준 문서(`docs/specs/combat.md`·`transport-protocol.md`·`character-flags.md`·`name-matching.md`·`magic.md`) 갱신과 의도된 차이(요약 표기·은신 해제 위치 변경·피해자 3인칭 문장 생략)의 기록은 구현 이후의 문서 단계가 맡는다. 이 계획의 Story에는 넣지 않는다.

## Spec Reference
> Based on: `docs/topics/pvp-gate-opening/spec.md`

## Story List

### [x] Story 1: PvP 게이트의 check_war 입력을 원본 의미로 고정한다
- **Type**: tdd
- **Goal**: `check_war`를 순수 함수로 이식하고, `InitiateContext.checkWarResult` 기본값을 "전쟁 쌍이 아님(true)"으로 바꿔 패거리원끼리 동의 없이 공격이 허용되는 일을 막는다(스펙 §3.2, D2).
- **Tasks**:
  - [x] T1.1 — Add checkWar table and gate property tests to pvp.test.ts
    - `checkWar(a, b, atWar = 0)` 표(command12.c:430-449 대조, P7 인코딩): 어느 번호가 0이면 true, `atWar === 0`이면 true, `atWar = 2 * 16 + 3`일 때 (2,3)·(3,2)는 false, (2,4)·(1,3)은 true. 인자 2개 호출은 항상 true.
    - fast-check property: `checkPvpGate` 결과가 원본 분기(command5.c:175-204)를 그대로 옮긴 테스트 안 참조 구현과 같다(PCHAOS×2·PFAMIL×2·level 127/128 경계·RNOKIL·RSUVIV·checkWarResult).
  - [x] T1.2 — Implement checkWar in combat/pvp.ts
  - [x] T1.3 — Change InitiateContext.checkWarResult default from false to true
    - `initiateAttack.ts:29-31` JSDoc과 `:61`의 `?? false` → `?? true`.
  - [x] T1.4 — Rewrite checkWarResult JSDoc and gate step 4 comment in pvp.ts
    - `pvp.ts:56-61`·`:104`를 "1(전쟁 쌍이 아님·전쟁 없음)이면 선악 검사 적용, 0(서로 전쟁 중인 두 패거리)이면 선악 검사 생략"으로 고친다. `checkPvpGate` 로직은 바꾸지 않는다.
  - [x] T1.5 — Add initiateAttack tests for default, cooldown and no enmity on PvP
    - 양쪽 PFAMIL + `checkWarResult` 미지정 → 선악 검사가 적용돼 비 PCHAOS 거부.
    - 사람 대상 통과 시 `cooldownIncrement === 3`, 게이트 거부 시 `resolveAttack` 미호출(대상 HP 불변·rng 미소비), 사망 시 `firePlayerDeath` 1회, 적대 미등록.
    - 기존 테스트 중 기본값 false에 기대던 케이스가 있으면 기대값을 새 의미로 바꾼다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/combat/pvp.test.ts src/combat/initiateAttack.test.ts` 통과
  - [x] `checkWar` 표 테스트가 번호 0·`atWar` 0·전쟁 쌍 양방향·비전쟁 쌍 네 경우를 모두 단언한다
  - [x] "양쪽 패거리원 + checkWarResult 미지정 → 선악 검사 적용" 테스트가 있다
  - [x] `checkPvpGate` 로직이 바뀌지 않는다 — `git diff HEAD -- packages/server/src/combat/pvp.ts`에서 `export function checkPvpGate` 블록의 변경이 주석 줄뿐이다
  - [x] `pnpm --filter server type-check` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 `797` 이하다
  - [x] import 전용 6개 파일의 `git diff --name-only HEAD -- …`(Overview 공통 조건) 출력이 비어 있다
- **Done**: e83eaffe688f2e2b82f0cfb0cd2eb2fd16374bdf
- **Commit**: `feat(server): PvP 게이트의 check_war 입력을 원본 의미로 고정한다`
  ```
  check_war를 순수 함수로 옮기고 InitiateContext 기본값을 true로 바꾼다.
  기본값 false는 "서로 전쟁 중"이라 패거리원끼리 선악 동의 없이 공격된다.
  ```

### [x] Story 2: 사람 대상 타격에서 DM 피해자의 base 피해를 1로 만든다
- **Type**: tdd
- **Goal**: `computeStrike` 플레이어 경로에서 대상이 플레이어이고 class ≥ DM(12)이면 base 피해를 0으로 만든 뒤 하한 1을 적용한다(command5.c:264-266, 스펙 §3.3, D5).
- **Tasks**:
  - [x] T2.1 — Add resolveAttack tests for DM player target damage
    - 플레이어 대상 class 12: base 피해 1, 치명타면 배수 적용 결과(1 × 배수), PALADIN 보정은 그 뒤 적용.
    - 플레이어 대상 class 11: 기존 피해와 같다.
    - 몬스터 대상 class 12: 기존 피해와 같다(몬스터는 범위 밖, 스펙 §5).
    - 플레이어 대상 타격 뒤 원장이 비어 있다(PvP 원장 미누적).
  - [x] T2.2 — Zero base damage for DM player defenders before max(1, n)
    - `resolveAttack.ts`의 `computeStrike` 플레이어 경로: `playerBaseDamage` 직후·`Math.max(1, n)` 앞에 `defender.kind === 'player' && defender.state.class >= DM`이면 `n = 0`. `DM`은 `combat/constants.ts`에서 import한다.
    - 파일 머리말의 "의도적 미이식 … `if(crt->class>=DM)n=0`" 문구를 "사람 대상만 이식, 몬스터 대상은 미이식(PvE 1종 영향)"으로 고친다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/combat/resolveAttack.test.ts` 통과
  - [x] class 12 플레이어 대상·class 11 플레이어 대상·class 12 몬스터 대상 세 케이스의 피해 단언이 있다
  - [x] 플레이어 대상 타격 뒤 원장 크기가 0인지 단언하는 테스트가 있다
  - [x] 기존 몬스터 대상 테스트가 기대값 수정 없이 통과한다(`git diff HEAD -- packages/server/src/combat/resolveAttack.test.ts`가 추가 줄만 보인다)
  - [x] `pnpm --filter server type-check` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 `797` 이하다
  - [x] import 전용 6개 파일의 `git diff --name-only HEAD -- …`(Overview 공통 조건) 출력이 비어 있다
- **Done**: 1173f0057a17d71b537712a584d84adb12a98f56
- **Commit**: `feat(server): DM 피해자를 친 사람 대상 타격의 기본 피해를 1로 만든다`

### [x] Story 3: PvP 사망 규칙과 전용 사망 seam을 더한다
- **Type**: tdd
- **Goal**: 사람에게 죽은 플레이어에게 원본 `die()` PvP 규칙(경험치 무손실, hp 풀, mp 하한 회복, 장비 전부 바닥, RSUVIV면 장비 유지)을 적용하는 `firePvpDeath(dead, room, now, killerId)`를 `DeathSeams`에 더한다(스펙 §3.4, D8·D9).
- **Tasks**:
  - [x] T3.1 — Add death.test.ts cases for killedBy player
    - 경험치 불변, hp = 유효 최대치, mp = `max(현재 mp, trunc(유효 최대 mp / 10))` — 현재가 더 큰 경우·작은 경우 두 경계, 독·질병 해제, 부활 방 이동, 실명 유지.
    - 옵션 미지정(기본 경로) 회귀: 경험치 손실·하한 클램프·mp 풀회복이 그대로다.
  - [x] T3.2 — Add killedBy option to applyPlayerDeath
    - `PlayerDeathOptions`에 `killedBy?: 'player'`. `'player'`면 경험치 손실·하한 클램프를 건너뛰고 mp 하한식을 쓴다. 머리말에 PvP 갈래(creature.c:378·461-462)를 적는다.
  - [x] T3.3 — Add assembleDeathSeams.pvp.test.ts for firePvpDeath
    - 전투상태 mp를 쓴다: 라이브 문서 mp와 다른 `dead.mpCurrent`를 주고 부활 mp가 `max(dead.mpCurrent, trunc(최대/10))`인지.
    - 장비 전부 바닥(무기만 temp_perm, 나머지 바닥), RSUVIV 방이면 장비 유지.
    - `forgetEnemy` 미호출: 같은 방 몬스터의 `enemies`·원장 항목이 그대로 남는다.
    - 부활 방 이동·라이브/전투 레지스트리 등록·`markCharacterDirty` 1회, 경험치 불변.
    - 격리 로그 context에 `killerId`가 실린다. seam은 아무것도 송신하지 않는다(deps에 송신 함수 없음 유지).
  - [x] T3.4 — Implement firePvpDeath sharing firePlayerDeathImpl prepare and commit
    - `DeathSeams`에 `firePvpDeath(dead, room, now, killerId: string)`. 기존 `firePlayerDeath`의 시그니처와 `killer === undefined ? 'player' : 'creature'` 판정은 바꾸지 않는다.
    - PvP 모드 차이 세 가지만 둔다: (1) `applyVitals(live.character, dead)`를 먼저 얹은 문서에 `applyPlayerDeath(…, {reviveRoom, killedBy: 'player'})`, (2) 낙하 원인 `'player'`, (3) `forgetEnemy` 미호출.
    - 바닥 투입 줄(`room.items.push(...floorItems)`)은 수정하지 않는다(P6).
  - [x] T3.5 — Wire firePvpDeath into the attack test harness deps
    - `AttackHandlerDeps extends DeathSeams`라 필수 필드가 된다. `ws/handlers/attack.testutil.ts`의 deps에 `firePvpDeath: seams.firePvpDeath`를 더한다. 프로덕션 `combatCommandDeps.ts`는 `...deathSeams` spread라 바뀌지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/progression/death.test.ts src/ws/assembleDeathSeams.pvp.test.ts src/ws/assembleDeathSeams.test.ts src/ws/assembleDeathSeams.deathDrop.test.ts src/ws/assembleDeathSeams.killerScope.test.ts src/ws/assembleDeathSeams.playerAtomicity.test.ts src/ws/assembleDeathSeams.atomicity.test.ts` 통과
  - [x] mp 하한 두 경계(현재 > 최대/10, 현재 < 최대/10) 단언이 있다
  - [x] `git diff HEAD -- packages/server/src/ws/assembleDeathSeams.ts`에서 기존 `room.items.push(...floorItems)` 줄이 바뀌지 않았다(P6, 병렬 토픽 충돌 회피)
  - [x] `forgetEnemy` 미호출(같은 방 몬스터 적 목록·원장 유지) 단언이 있다
  - [x] RSUVIV 방 장비 유지 단언이 있다
  - [x] 기존 사망 seam 테스트가 수정 없이 통과한다: `git diff --name-only HEAD -- packages/server/src/ws/assembleDeathSeams.test.ts packages/server/src/ws/assembleDeathSeams.deathDrop.test.ts packages/server/src/ws/assembleDeathSeams.killerScope.test.ts packages/server/src/ws/assembleDeathSeams.playerAtomicity.test.ts packages/server/src/ws/assembleDeathSeams.atomicity.test.ts` 출력이 비어 있다
  - [x] `grep -n 'killer?: CreatureInstance' packages/server/src/combat/playerDeathSeam.ts`가 1줄을 출력한다(기존 seam 시그니처 유지)
  - [x] `pnpm type-check` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 `797` 이하다
  - [x] import 전용 6개 파일의 `git diff --name-only HEAD -- …`(Overview 공통 조건) 출력이 비어 있다
- **Done**: 09e166c44ccb045a68aed9d561b4f9f9b8e6d64d
- **Commit**: `feat(server): 사람에게 죽은 플레이어의 사망 규칙과 전용 사망 seam을 더한다`
  ```
  경험치를 잃지 않고 hp는 최대치, mp는 max(현재, 최대/10)로 회복한다.
  장비는 전부 바닥에 떨어지고 RSUVIV 방이면 유지한다.
  기존 플레이어 사망 seam의 시그니처와 원인 판정은 그대로 둔다.
  ```

### [x] Story 4: PvP 와이어 이벤트 3종을 더하고 프로토콜 버전을 올린다
- **Type**: tdd
- **Goal**: `combat:pvpAttacked`·`combat:pvpReceived`·`combat:pvpObserved` 스키마를 shared에 더하고 `PROTOCOL_VERSION`을 develop 값 + 1로 올리며, 클라이언트 분류표 두 개에 새 타입을 넣어 전 패키지 타입 검사를 유지한다(스펙 §3.6, §3.8 마지막 항목, D12·D15).
- **Tasks**:
  - [x] T4.1 — Add events.pvp.test.ts with strict schema cases for the three events
    - 세 이벤트 정상 파싱, 추가 필드 거부(strict), `attacker: null`은 `combat:pvpReceived`만 허용, `fumble`은 `combat:pvpAttacked`에만 있음, `attacks` 원소가 `combat:attacked`와 같은 6필드.
  - [x] T4.2 — Move wireAttackSchema to protocol/wireAttack.ts and re-export it from events.ts
    - 순환 import를 피한다(P1). `combat:attacked`·`combat:observed`는 같은 상수를 계속 참조한다.
  - [x] T4.3 — Create protocol/pvpEvents.ts with the three strict schemas
    - 공유 판정 필드 `{hit, damage: z.int(), critical, died, attacks}`. 대상·공격자는 `z.strictObject(occupantRefShape)`, 피해자 이벤트의 공격자만 `.nullable()`. 머리말에 수신 범위(공격자 본인·피해자·공격자와 피해자를 뺀 관찰자), correlationId 없음, 투명 관찰자 필터를 적는다(`fallEvents.ts` 선례).
  - [x] T4.4 — Add the three schemas to the server event union and protocol index exports
    - `events.ts` 유니온에 세 줄, `protocol/index.ts` export, `index.test.ts` 목록 갱신.
  - [x] T4.5 — Bump PROTOCOL_VERSION to develop value plus one and update version test
    - 구현 전 `git show develop:packages/shared/src/protocol/version.ts`로 현재 값을 확인한다. 계획 작성 시점 값 40 → 41.
  - [x] T4.6 — Classify the new types in client errorLifetime and combatLogFilter tables
    - `errorLifetime.ts`: `combat:pvpAttacked` true(본인 조작 결과, `combat:attacked` 선례), `combat:pvpReceived`·`combat:pvpObserved` false.
    - `combatLogFilter.ts`: 세 타입 모두 true, 머리말의 타입 수·목록 갱신.
    - 각 테스트 표(`errorLifetime.test.ts`·`combatLogFilter.test.ts`) 갱신.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.pvp.test.ts src/protocol/events.combat.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과
  - [x] `pnpm --filter client exec vitest run src/transport/errorLifetime.test.ts src/components/combatLogFilter.test.ts` 통과
  - [x] `grep -n 'PROTOCOL_VERSION = ' packages/shared/src/protocol/version.ts` 출력 값이 Story 시작 시점 develop 값 + 1이다(계획 작성 시점 기준 41)
  - [x] `grep -n "from './events.js'" packages/shared/src/protocol/pvpEvents.ts packages/shared/src/protocol/wireAttack.ts`가 exit 1로 아무것도 출력하지 않는다(순환 import 없음)
  - [x] `attacker: null` 허용이 `combat:pvpReceived`에만 있는지 단언하는 테스트가 있다
  - [x] `combat:attacked`·`combat:observed` 기존 스키마 테스트가 수정 없이 통과한다(`git diff --name-only HEAD -- packages/shared/src/protocol/events.combat.test.ts` 출력이 비어 있다)
  - [x] `pnpm type-check` 통과(server·client 포함)
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 `797` 이하다
  - [x] import 전용 6개 파일의 `git diff --name-only HEAD -- …`(Overview 공통 조건) 출력이 비어 있다
- **Done**: b9dc85345861f0d1c56fcf9da70b1b629fdfdb12
- **Commit**: `feat(shared): PvP 공격·피격·관찰 이벤트를 더하고 프로토콜 버전을 올린다`
  ```
  combat:pvpAttacked·combat:pvpReceived·combat:pvpObserved를 더한다.
  타격 원소 스키마는 별도 모듈로 옮겨 기존 전투 이벤트와 공유한다.
  클라이언트 오류 수명·전투 로그 분류표에 새 타입을 넣는다.
  ```

### [x] Story 5: 클라이언트가 PvP 이벤트를 전투 요약 한 줄로 그린다
- **Type**: tdd
- **Goal**: 세 PvP 이벤트를 기존 `[전투]` 한 줄 요약 형식과 기존 세그먼트 어휘로 그린다(스펙 §3.8 표, D17).
- **Tasks**:
  - [x] T5.1 — Add describeEvent tests using the spec 3.8 examples as expected values
    - 표의 예시 8개를 그대로 기대값으로 쓴다: 공격자(`피해 34 치명`·`빗나감 · 무기 떨굼 · 실수`·`피해 12 · 처치`), 피해자(`피격 34 치명`·`피격 빗나감`·공격자 null → `누군가 → 당신 · 피격 12 · 사망`), 관찰자(`피해 34 치명`·`피해 12 · 처치`).
    - 피해자 시점에 `실수` 세그먼트가 없다(fumble 타격이 있어도). 피해자 `무기 떨굼`은 `attacks[].weaponDropped`로 나온다.
  - [x] T5.2 — Create describePvpEvent.ts and delegate from describeCombatEvent
    - 세그먼트 함수(`describeAttackOutcome`·`describeWeaponDropped`·피격 문구)는 기존 것을 재사용한다 — 필요한 함수만 export하거나 새 파일로 옮긴다(동작 불변).
    - `describeEvent.ts` 머리말에 PvP 요약 규칙 위치를 한 줄로 적는다. 세 이벤트 모두 방 상태를 고치지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/describeEvent.test.ts` 통과
  - [x] 스펙 §3.8 표의 예시 문자열 8개가 테스트 기대값에 그대로 있다
  - [x] 기존 `combat:attacked`·`combat:observed`·`combat:round` 요약 테스트가 기대값 수정 없이 통과한다
  - [x] `wc -l < packages/client/src/components/describeEvent.ts` 출력이 `800` 미만이다
  - [x] `pnpm --filter client type-check` 통과, `pnpm --filter client lint` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 `797` 이하다
  - [x] import 전용 6개 파일의 `git diff --name-only HEAD -- …`(Overview 공통 조건) 출력이 비어 있다
- **Done**: 442d9124f353d03e8feda30c53df699a47d51c63
- **Commit**: `feat(client): PvP 공격·피격·관찰을 전투 요약 한 줄로 표시한다`

### [x] Story 6: 공격 질의의 EUC-KR 바이트 길이 헬퍼를 더한다
- **Type**: tdd
- **Goal**: 원본 `strlen(cmnd->str[1]) < 2`(command5.c:79)의 바이트 의미를 재현하는 순수 함수 `eucKrByteLength(query)`를 더한다(스펙 §3.1, D3).
- **Tasks**:
  - [x] T6.1 — Add eucKrByteLength tests for empty, ASCII, Hangul and mixed queries
    - 빈 문자열 0, ASCII 한 글자 1, 한글 한 글자 2, `a가` 3, 한자·전각 한 글자 2, 서로게이트 쌍(이모지 1자)은 코드 포인트 1개로 세어 2.
  - [x] T6.2 — Implement eucKrByteLength in world/eucKrByteLength.ts
    - 코드 포인트 단위 순회(`for…of`), ≤ 0x7F는 1, 그 밖은 2(KS X 1001 완성형 기준). 파일 머리말에 원본 근거와 "공격 대상 질의의 짧은 질의 판정 전용"을 적는다. `roomTargetResolvers.ts`는 고치지 않는다(P2).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/eucKrByteLength.test.ts` 통과
  - [x] 빈 문자열·ASCII 한 글자·한글 한 글자 세 경계 단언이 있다
  - [x] `git diff --name-only HEAD -- packages/server/src/world/roomTargetResolvers.ts` 출력이 비어 있다
  - [x] `pnpm --filter server type-check` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 `797` 이하다
  - [x] import 전용 6개 파일의 `git diff --name-only HEAD -- …`(Overview 공통 조건) 출력이 비어 있다
- **Done**: a0995ede7b9b63408788d87676b9f443d303e122
- **Commit**: `feat(server): 공격 질의의 EUC-KR 바이트 길이 헬퍼를 더한다`

### [x] Story 7: PvP 공격 사망 통지 의존을 조립한다
- **Type**: tdd
- **Goal**: `notifyPlayerDeath`에 필요한 의존을 기존 인스턴스로 묶는 `createPvpAttackDeps`를 만들고 `AttackHandlerDeps.pvp`로 싣는다. `liveWorldWiring.ts`는 바꾸지 않는다(스펙 §3.7, D14).
- **Tasks**:
  - [x] T7.1 — Add pvpWiring.test.ts asserting every field reuses the given instances
    - `liveRegistry`·`sendToCharacter`·`sendToRoom`은 공격 의존과 같은 참조, `resolveRoomById`는 `moveBase.tryMoveDeps.resolveRoom`, `revival.resolveCharacterName`·`resolveActorFlags`는 `moveBase`의 참조, `revival.presence.broadcastLeave`·`broadcastJoin`은 `moveBase.tryMoveDeps`의 참조(`toBe` 단언). `createMoveDeps`의 revival 조립과 같은 출처다.
  - [x] T7.2 — Create ws/pvpWiring.ts with PvpAttackDeps and createPvpAttackDeps
    - `PvpAttackDeps`는 `PlayerDeathNoticeDeps`에서 `firePlayerDeath`를 뺀 형태로 파생한다(`Omit`). 사망 seam은 핸들러가 `deps.firePvpDeath`를 클로저로 감싸 넘긴다.
  - [x] T7.3 — Add required pvp field to AttackHandlerDeps
    - `combatHandlerDeps.ts` JSDoc에 필드 계약(같은 인스턴스 재사용, 근접 공격 사람 대상 사망 통지 전용)을 적는다.
  - [x] T7.4 — Assemble pvp deps inside assembleCombatCommands
    - `combatCommandDeps.ts`의 `assembleCombatCommands` 안에서만 조립한다. 예: 기존 필드 객체를 만든 뒤 `{ ...base, pvp: createPvpAttackDeps(base, moveDeps) }`. `createCastDeps`·`createFleeDeps`는 spread라 바뀌지 않는다.
  - [x] T7.5 — Provide pvp deps in the attack test harness
    - `attack.testutil.ts`에 하네스의 레지스트리·송신기로 만든 `pvp`를 넣는다. `SetupOptions`에 부활 방 옵션(`reviveRoom?: RoomNode`)을 더해 사망 seam의 `playerDeathDeps.resolveRoom`과 `pvp.resolveRoomById`가 같은 방을 해석하게 한다(Story 8 사망 테스트용). 미지정이면 지금처럼 부활 방 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/pvpWiring.test.ts` 통과
  - [x] 기존 공격·시전·도망 핸들러 테스트 통과: `pnpm --filter server exec vitest run src/ws/handlers/` 통과
  - [x] `git diff --name-only HEAD -- packages/server/src/ws/liveWorldWiring.ts` 출력이 비어 있다
  - [x] `combatCommandDeps.ts`의 변경이 import와 `assembleCombatCommands` 안 조립에 한정된다(`git diff HEAD -- packages/server/src/ws/combatCommandDeps.ts`로 확인)
  - [x] `pnpm type-check` 통과, `pnpm deps:check` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 `797` 이하다
  - [x] import 전용 6개 파일의 `git diff --name-only HEAD -- …`(Overview 공통 조건) 출력이 비어 있다
- **Done**: 99c77af9580b2875b1cbb01155480abdfb59dc30
- **Commit**: `feat(server): 근접 공격의 사람 대상 사망 통지 의존을 조립한다`

### [ ] Story 8: 근접 공격의 사람 대상 경로를 연다
- **Type**: tdd
- **Goal**: 공격 핸들러의 사람 일괄 거부를 걷어내고, 원본 순서대로 자기·짧은 질의 거부 → 피해자 조회 → 은신·투명 해제·기본 쿨다운 소모 → 피해자 전투상태 재조립 → `checkPvpGate` → 타격 → 피해자·관찰자 통지 → 생존 되쓰기 또는 PvP 사망 통지 → 쿨다운 +3 → 공격자 되쓰기를 실행한다(스펙 §3.1, §3.5, D3·D4·D6·D7·D10·D11·D13·D18).
- **Tasks**:
  - [ ] T8.1 — Add attack.pvp.test.ts for pre-gate, gate and survival paths
    - 자기 지목·ASCII 한 글자 질의 → `error{rule_rejected, '그런 것이 여기에 없습니다'}`, 은신 유지·쿨다운 불변·`releaseInvisibility` 미호출. 한글 한 글자 질의는 통과.
    - 피해자 라이브 또는 전투상태 미등록 → `error{internal}`, 은신·쿨다운 불변(부작용 없음). 재조립 결과 undefined → `world:unveiled` 선두를 유지한 `error{internal}`, 쿨다운은 소모.
    - 안전지대(RNOKIL)·공격자 선(¬PCHAOS)·대상 선 거부 문구 3종이 원본 그대로이고, 거부에도 은신·투명이 풀리고 기본 쿨다운(1초, 실명 6초)이 소모되며 +3은 더해지지 않는다. 피해자·관찰자에게는 PvP 이벤트를 보내지 않는다.
    - RSUVIV 방에서 선악 검사 생략 통과. 양쪽 PFAMIL + 비 PCHAOS는 거부(check_war 1).
    - 피해자 재조립: 물약으로 바꾼 `chaos`(PCHAOS)·벗은 장비 armor가 공격 직전 문서에서 반영된다.
    - 통과 시 `nextAttackAt = now + 기본 + 3`. 생존 응답 `[(world:unveiled), combat:pvpAttacked, character:stats]`, 피해자 `combat:pvpReceived → character:stats`, 관찰자 `combat:pvpObserved`(공격자·피해자 제외). 빗맞음도 관찰자 통지.
    - 피해자 문서·마킹 동기화: 피해자 라이브 문서 hp가 전투상태 hp와 같고 `markCharacterDirty(victimId, …)` 1회.
    - 투명 관찰자 필터: 피해자를 못 보는(PDINVI 없음) 관찰자는 `combat:pvpObserved`를 받지 않는다.
    - 원장 라우터에 피해자 id 항목이 생기지 않는다(P5).
  - [ ] T8.2 — Add attack.pvpDeath.test.ts for the victim death path
    - 핸들러 반환이 빈 배열(undefined 정규화). 공격자 소켓 순서 `(world:unveiled) → combat:pvpAttacked{died:true} → character:stats → 피해자 퇴장 presence → world:room`.
    - 피해자 순서 `combat:pvpReceived{died:true} → 부활 알림 → inventory:snapshot{death} → character:stats`, 관찰자 `combat:pvpObserved{died:true} → presence → world:room`.
    - 피해자 경험치 불변·부활 방 이동·장비 바닥 이동(포함 여부로 단언).
    - 공격자 재조회 실패(`liveGet` 재조회 지점 `mockReturnValueOnce(undefined)`): 로그 1건, 공격자에게 `[...lead, error{internal}]` push, 그 뒤에도 피해자 사망 seam·통지가 실행된다.
    - 공격자 송신이 던져도(공격자 대상 `sendToCharacter` 호출 throw) 피해자 사망 처리가 실행된다.
  - [ ] T8.3 — Widen target resolution to a creature or player discriminated union
    - `{ok:true, kind:'creature', creature} | {ok:true, kind:'player', victimId} | {ok:false, reason:'not-found'|'bad-payload'}`. `'player-target'` 사유와 `REJECT_MESSAGES['player-target']`, `PLAYER_TARGET_REJECT` import를 지운다.
    - 사람이 해석돼도 `victimId === attackerId`이거나 `eucKrByteLength(selector.query) < 2`면 `not-found`. 몬스터 경로·`instanceId` 경로는 바꾸지 않는다.
  - [ ] T8.4 — Look up victim live and combat state before stealth release
    - (7') `liveRegistry.get`·`combatRegistry.get` 읽기만. 하나라도 없으면 `error{internal}`. `prepareAttack`·`registerAttack`·`finishAttack`처럼 공통 단계는 export해 재사용한다.
  - [ ] T8.5 — Create attackPlayer.ts with executePlayerAttack for steps 9' to 12
    - (9') `refreshCombatState(deps, victimLive, now)`, (10) `initiateAttack(toCombatant(state), toCombatant(victimState), {rng, room, now, fireCreatureDeath, firePlayerDeath: {dead, room, now}를 기록만 하는 클로저, ledger: createDamageLedger(), checkWarResult: checkWar(공격자 family?.id ?? 0, 피해자 family?.id ?? 0)})`.
    - 판정 필드는 한 함수로 짓고 `toWireAttack`를 재사용한다(attack.ts에서 export).
    - 통지 순서(§3.5): 피해자 `combat:pvpReceived`(`actorRefFor`) → 관찰자 `broadcastToObservers(…, {alsoExclude:[victimId], subjectIds:[victimId], killed:false})` → 생존이면 피해자 되쓰기(재조회 → `applyVitals` → register → `markCharacterDirty` → `character:stats`) → (11) +3 → (12) 공격자 되쓰기 후 반환.
    - 사망이면 (11) +3 → (12) 공격자 재조회·되쓰기·push(각각 격리, 실패 시 로그 + `[...lead, error{internal}]` push) → `notifyPlayerDeath({...deps.pvp, firePlayerDeath: (d, r, n) => deps.firePvpDeath(d, r, n, attackerId)}, {characterId: victimId, state: 기록된 dead, room, now}, logError, 'pvp')` → `undefined` 반환. 피해자 사망 처리는 공격자 쪽 실패와 무관하게 항상 실행한다(D18).
  - [ ] T8.6 — Update attack.ts header, PLAYER_TARGET_REJECT JSDoc and existing tests
    - `attack.ts` 머리말의 D5 절, 은신·투명 해제 절의 "사람 지목 거부" 문구, (11) 주석("항상 0")을 새 동작으로 고친다.
    - `pvp.ts`의 `PLAYER_TARGET_REJECT` JSDoc에서 근접 공격 언급을 뺀다(공격 주문·디버프 전용).
    - `attack.test.ts`(:133·:153)·`attack.invisibleTarget.test.ts`(:54)의 사람 지목 거부 케이스를 PvP 기대값(비 PCHAOS 거부 문구 또는 not-found)으로 바꾼다.
  - [ ] T8.7 — Add pvpLiveWorld.integration.test.ts with three sessions in one room
    - `creatureTickLiveWorld.testutil.ts` 하네스(ARENA·REVIVE)와 `wiring.attackDeps`로 만든 공격 핸들러(`moveFallLiveWorld.integration.test.ts` 선례). A 공격자·B 피해자·C 관찰자, A·B `chaos: true`.
    - 통과·거부(RNOKIL 방)·처치. 처치는 소켓별 순서(T8.2와 같은 순서)와 B의 부활 방·경험치 불변·장비 바닥 이동(포함 여부)을 단언한다.
    - 모든 송신 프레임이 와이어 스키마를 통과한다(`expectAllSentWireValid`). 투명 관찰자 필터 1케이스.
- **Completion Criteria**:
  - [ ] `pnpm --filter server exec vitest run src/ws/handlers/attack.pvp.test.ts src/ws/handlers/attack.pvpDeath.test.ts src/ws/pvpLiveWorld.integration.test.ts` 통과
  - [ ] `pnpm --filter server exec vitest run src/ws/handlers/` 통과(기존 공격·시전·디버프 핸들러 테스트 포함)
  - [ ] 공격 주문·디버프의 사람 거부 테스트가 수정 없이 통과한다: `pnpm --filter server exec vitest run src/ws/castTarget.test.ts src/ws/debuffCastGates.test.ts src/ws/castDebuffLiveWorld.integration.test.ts src/ws/castBuffInvisibility.integration.test.ts` 통과, 그리고 `git diff --name-only HEAD -- packages/server/src/ws/castTarget.test.ts packages/server/src/ws/debuffCastGates.test.ts packages/server/src/ws/castDebuffLiveWorld.integration.test.ts packages/server/src/ws/castBuffInvisibility.integration.test.ts packages/server/src/ws/handlers/cast.gates.test.ts packages/server/src/ws/handlers/cast.invisibility.test.ts packages/server/src/ws/handlers/castDebuff.test.ts` 출력이 비어 있다
  - [ ] `grep -n "player-target" packages/server/src/ws/handlers/attack.ts`가 exit 1로 아무것도 출력하지 않는다
  - [ ] `grep -n 'PLAYER_TARGET_REJECT' packages/server/src/ws/handlers/attack.ts`가 exit 1로 아무것도 출력하지 않는다
  - [ ] 자기 지목·ASCII 한 글자 질의에서 은신 유지·쿨다운 불변 단언이 있다
  - [ ] 게이트 거부 3종에서 은신·투명 해제와 기본 쿨다운 소모, +3 미적용 단언이 있다
  - [ ] 사망 갈래에서 공격자 재조회 실패 뒤에도 피해자 사망 seam·통지가 실행되는 단언이 있다
  - [ ] 피해자 생존 시 라이브 문서 hp와 전투상태 hp가 같은지 단언이 있다
  - [ ] 투명 관찰자 필터 단언이 핸들러 테스트와 통합 테스트에 각각 1개 이상 있다
  - [ ] `wc -l < packages/server/src/ws/handlers/attack.ts`와 `wc -l < packages/server/src/ws/handlers/attackPlayer.ts` 출력이 각각 `800` 미만이다
  - [ ] `pnpm build`·`pnpm type-check`·`pnpm lint`·`pnpm test` 통과
  - [ ] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [ ] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 `797` 이하다
  - [ ] import 전용 6개 파일의 `git diff --name-only HEAD -- …`(Overview 공통 조건) 출력이 비어 있다
- **Commit**: `feat(server): 근접 공격의 사람 대상 경로를 선악 동의·패거리 판정으로 연다`
  ```
  사람 지목 일괄 거부를 지우고 원본 순서대로 자기·짧은 질의 거부,
  은신·투명 해제와 쿨다운 소모, 안전지대·선악·패거리 판정을 거친다.
  피해자 hp를 즉시 되쓰고, 사망하면 PvP 사망 규칙과 사망 통지를 적용한다.
  공격자·피해자·관찰자에게 각각 PvP 이벤트를 보낸다.

  Closes #248
  ```
