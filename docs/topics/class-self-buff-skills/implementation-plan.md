# Implementation Plan: class-self-buff-skills

## Overview

이 계획은 에픽 #206 "명령 어휘 이식"의 직업 스킬 첫 토픽을 구현한다. 시간제 자기 강화 기술 다섯 개(`활보법`·`신원법`·`기공집결`·`살기충전`·`참선`)를 잠력격발(#249) 뼈대 위에 원본 판정대로 연결하고, 포트에 처음으로 **유효 능력치 투영**(base + 활성 기술의 가산, D3)을 들인다. 순서는 다음과 같다.

1. shared에 규칙 표·활성 판정·유효 능력치 계산과 영속 필드 `selfBuffs`를 둔다(D2·D3·D6). 와이어는 아직 바꾸지 않는다.
2. `selfBuffs`를 저장 스냅샷과 오프라인 보정에 싣는다(G5, D11).
3. 다섯 비트를 `projectBuffFlags`가 세우고, 시각 없는 전투 조립 경로(`buildStatContext`·`toPlayerCombatState`)가 비트에서 가산을 고른다(D13, §3.4 flags 경로).
4. `now` 경로의 게임 규칙 지점을 두 묶음으로 전환한다 — 민첩 지점(은신·자물쇠·도망·이동·잠력격발 성공률, D7), 지식·신앙심 지점(재생·DoT·health-pulse·상점 수리).
5. 와이어 `stats`(`character:stats`·`progress:trained`, D4)와 특수 물약 약병(D10, G4)에 유효값을 반영한다.
6. `skill:` 네임스페이스 와이어를 더하고 `PROTOCOL_VERSION`을 merge-base develop + 1로 올린다(D14). 클라이언트 분류표의 강제 수정을 같은 커밋에 둔다.
7. 순수 판정과 명령 핸들러·deps·라우터 등록을 연결한다(G1, D6·D7·D8·D12).
8. 만료 정리 루틴을 넓혀 잠력격발과 다섯 기술을 한 최종 문서·재조립 1회로 정리하고, 실소켓 통합 테스트를 둔다(G3, D9).
9. 클라이언트 입력 해석과 결과·관찰·만료 문구를 더한다(G6, D16).
10. 기준 문서를 고친다(D15).

`liveWorldWiring.ts`·`sessionFsm.ts`·`plugin.ts`·`assembleDeathSeams.ts`·`character/flags.ts`·server `index.ts`·`registerWorldSlots.ts`·`upDmgExpiryBinding.ts`·`upDmgWiring.ts`·`save/*`는 바꾸지 않는다(§3.1·§3.7).

Story 순서의 근거:
- 투영(Story 1~6)을 와이어(Story 7)보다 먼저 둔다. 스펙 §1.3의 "자를 자리"(G2 → G1+G3 → G4)와 같아, 리뷰에서 크다고 판정되면 Story 6까지를 먼저 병합할 수 있다. 이 구간은 활성 기술을 만드는 명령이 없으므로 모든 지점에서 결과가 지금과 같다 — 각 Story의 회귀 기준(기존 테스트 파일 무변경 통과)이 이것을 증명한다.
- 영속(Story 2)을 핸들러(Story 8)보다 먼저 둔다. 핸들러가 처음 쓰는 `selfBuffs`가 처음부터 엔트리 단위 새 참조로 저장되고 오프라인 보정을 탄다.
- 와이어(Story 7)는 클라이언트 분류표가 `Record<ServerEvent['type'], boolean>`이라 같은 커밋에서 세 행을 더해야 컴파일된다. 프로토콜 번호는 Story 7에서 한 번만 올린다.
- 만료(Story 9)는 핸들러(Story 8) 뒤다. Story 8과 9 사이에는 정리 전 만료값이 남을 수 있지만, `isSelfBuffActive`·`projectBuffFlags`가 이미 비활성으로 읽어 효과는 꺼진다(다음 재조립 때 전투상태도 맞는다). Story 9가 통지·재조립을 붙인다.
- 클라이언트 해석(Story 10)은 서버 등록(Story 8) 뒤에 연다.

## Spec Reference
> Based on: `docs/topics/class-self-buff-skills/spec.md` (결정 D1~D17, 미결 OQ1~OQ5 — 이 계획의 "스펙 Open Questions 처리"에서 결정)

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| account-environment-commands가 develop에 병합됨 — `protocol/accountCommands.ts`·`accountEvents.ts`, `client/components/describeAccountEvent.ts`, `client/commandLine/interpretAccountCommand.ts`, `PROTOCOL_VERSION = 46` | #328 | merged |
| 잠력격발 뼈대(`upDmg` 엔트리·`ws/upDmgExpiry.ts`·`ws/upDmgWiring.ts`·`commitRefreshedCharacter`) | #249 | merged |

- 토픽 브랜치는 이 계획을 확정 커밋한 뒤의 develop에서 만든다. 이 계획의 줄 번호·줄 수는 develop `44167676` 기준이다. 위치가 바뀌었으면 각 Task 첫 단계에서 `grep -nE`로 다시 찾는다.
- **병행 토픽 chat-channels-and-tell**(구현 중, worktree `muhan.worktrees/chat-channels-and-tell`)과 겹치는 파일은 스펙 §3.8 표의 자리에만 넣는다: `commands.ts`·`events.ts` union은 계정 명령·이벤트 블록 바로 뒤, `router.ts`는 `upDmg` 등록 블록 바로 뒤, `commandRegistryDeps.ts`는 `upDmg:` 줄 바로 뒤, `interpretCommandLine.ts`는 `special` 줄 바로 뒤, `describeEvent.ts`는 `describeAccountEvent` 위임 바로 뒤, `errorLifetime.ts`·`combatLogFilter.ts`는 `combat:upDmg*` 항목 바로 뒤, `schema/character.ts`는 `upDmg` 블록 바로 뒤.
- **프로토콜 번호**: 이 토픽의 `PROTOCOL_VERSION`은 **브랜치 merge-base의 develop 값 + 1**이다(develop `44167676` 기준 47이지만, chat-channels-and-tell이 먼저 병합되면 48). 완료 기준은 숫자를 직접 쓰지 않고 아래 공통 지침의 계산식으로 대조한다. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 다시 매긴다(D14). 고칠 곳은 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`class-skills.md`다.

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: shared를 바꾼 Story에서는 server·client 테스트와 타입 검사 전에 `pnpm --filter shared build`를 실행한다. bare `shared` import는 `packages/shared/dist`를 쓴다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다.
- **입력 예시는 SOV**: 마지막 단어가 동사다. `interpretCommandLine`을 거치는 테스트는 `활보법`, `아무개 활보법`, `빨리 참선`처럼 인자를 동사 앞에 둔다.
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`(또는 `-rnE`, `-cE`)로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다(`--include='*.ts'`). 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **기준 커밋**: 아래 명령의 `BASE`는 `BASE=$(git merge-base origin/develop HEAD)`다. develop을 병합하면 다시 계산한다.
- **동결 파일 diff 0** (스펙 §3.1·§3.7·§3.9): 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없어야 한다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/plugin.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/character/flags.ts packages/server/src/index.ts packages/server/src/world/registerWorldSlots.ts packages/server/src/world/upDmgExpiryBinding.ts packages/server/src/ws/upDmgWiring.ts packages/server/src/save packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/transport/wsClient.ts legacy/muhan data/world packages/port
  ```
- **상한 근접 파일 줄 수** (스펙 §3.8): Story 1 시작 전에 다음 명령의 값을 파일별 기준값 B로 Story 1 보고서에 적는다(develop `44167676` 기준 예상 691·736·699·412·745·102·82·208·129·147·236·178·186).
  ```bash
  wc -l packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/client/src/components/describeEvent.ts packages/server/src/ws/router.ts packages/server/src/ws/plugin.ts packages/server/src/ws/commandRegistryDeps.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts packages/server/src/ws/upDmgExpiry.ts packages/server/src/magic/buffEffects.ts packages/server/src/combat/playerState.ts packages/shared/src/schema/character.ts
  ```
  - 모든 Story 끝에서: `commands.ts` ≤ B + 4, `events.ts` ≤ B + 6, `describeEvent.ts` ≤ B + 4, `router.ts` ≤ B + 8, `plugin.ts` = B(동결), `interpretCommandLine.ts` ≤ B + 8, `upDmgExpiry.ts` ≤ 200, 그 밖의 위 파일은 800 미만이다.
  - 새 파일은 각각 400줄 미만이다.
  - Story 보고서마다 바뀐 파일의 값을 적는다. develop을 병합해 B가 바뀌면 병합 직후 값을 새 B로 보고서에 적는다.
- **프로토콜 번호 대조**: 다음 두 값을 쓴다.
  ```bash
  BASE_V=$(git show "$BASE":packages/shared/src/protocol/version.ts | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+$')
  CUR_V=$(grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts | grep -oE '[0-9]+$')
  ```
  Story 1~6은 `test "$CUR_V" -eq "$BASE_V"`, Story 7 이후는 `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다.
- **회귀 테스트 원칙** (§3.4 "버프 없음 = 기존 값 동일"): 소비 지점을 바꾸는 Story(3~6)는 새 테스트를 `<module>.selfBuff.test.ts` 새 파일에 두고, 그 모듈의 기존 테스트 파일은 바꾸지 않은 채 통과시킨다. 기존 파일이 바이트 단위로 같고 통과한다는 것이 "활성 기술이 없으면 결과가 지금과 같다"의 증명이다.
- **커밋 메시지**: 본문 끝에 `Refs #206`을 둔다. #206은 에픽이므로 `Closes`는 쓰지 않는다.

## Story List

### [x] Story 1: shared 규칙 표·활성 판정·유효 능력치와 selfBuffs 필드
- **Type**: tdd
- **Goal**: 다섯 기술의 차이를 담은 규칙 표, 활성 판정, 지속 식, 유효 능력치 계산을 shared `progression/selfBuffs.ts`에 두고, 캐릭터 문서에 optional `selfBuffs` 필드를 더한다(D2·D3·D6·D8·D17). 와이어와 서버 동작은 바뀌지 않는다.
- **Tasks**:
  - [x] T1.1 — Record baseline line counts and protocol version in the Story report
    - 공통 지침의 `wc -l` 결과(B)와 `BASE_V`를 Story 1 보고서에 적는다.
  - [x] T1.2 — Write failing schema tests for the selfBuffs field
    - `schema/character.test.ts`에 더한다. 통과: 필드 부재, `{}`, `{ haste: { until: 10, readyAt: 20 } }`, `{ pray: { until: null, readyAt: 0 } }`, 다섯 키 모두 있는 값.
    - 거부: 모르는 키(`{ upDmg: {...} }`), 엔트리의 추가 필드, `readyAt: -1`, `until: -1`, `until: 1.5`, `readyAt` 누락.
  - [x] T1.3 — Write failing tests for rules, duration, activity, and effective stats
    - 새 `progression/selfBuffs.test.ts`:
      - 규칙 표: 클래스(활보법 `[7]`, 신원법 `[3, 6]`, 기공집결 `[4]`, 살기충전 `[1, 8]`, 참선 `[6, 3]`), 성공률 능력치(활보법·기공집결·살기충전 `dexterity`, 신원법·참선 `piety`), 효과(민첩 +15, 신앙심 +5, 힘 +3, THAC0 −3, 지식 +3), 쿨다운(600·600·600·700·700), 실패 대기(10·10·10·110·110, D8).
      - `selfBuffDuration`: 레벨 16 → 120·150(circle 4, +0), 레벨 17 → 180·210(circle 5, +60), 레벨 37 → 240·270(circle 10, +120), 신원법은 레벨과 무관하게 300.
      - `isSelfBuffActive`: `now == until` 활성, `now == until + 1` 비활성(정리 전 만료값), `until: null`·엔트리 부재·`selfBuffs` 부재 비활성. 다른 기술 엔트리는 영향이 없다.
      - `activeSelfBuffs`는 `SELF_BUFF_EXPIRY_ORDER` 순서로 활성 기술만 돌려준다.
      - `effectiveStatsAt`: 활성 없음 → base와 같은 값의 **새** 배열(참조 다름), 활보법+기공집결+참선+신원법 동시 활성 → `[s0+3, s1+15, s2, s3+3, s4+5]`, 살기충전만 활성 → base와 같은 값(능력치 가산 없음), 입력 문서 불변(`Object.freeze`한 입력으로 확인).
      - `selfBuffEffectOff({ until: 5, readyAt: 9 })` → `{ until: null, readyAt: 9 }`, 입력 불변.
      - `SELF_BUFF_EXPIRY_ORDER`는 `['haste', 'power', 'accurate', 'meditate', 'pray']`다(원본 `update_ply` 순서에서 잠력격발을 뺀 것).
  - [x] T1.4 — Implement progression/selfBuffs.ts and the selfBuffs schema field
    - `SELF_BUFF_SKILLS = ['haste', 'pray', 'power', 'accurate', 'meditate'] as const`, `type SelfBuffSkill`. 규칙 표 `SELF_BUFF_RULES: Readonly<Record<SelfBuffSkill, SelfBuffRule>>`의 필드는 `classes`(mtype.h 클래스 인덱스 리터럴 — `buffCatalog.ts` 관례), `chanceStat: StatKey`, `statDelta?: { stat: StatKey; delta: number }`, `thacoDelta?: number`, `cooldownSec`, `failWaitSec`, `duration: { baseSec; perFiveCirclesSec }`이다. 문구는 이 표에 두지 않는다(아래 "스펙과 다르게 정한 점").
    - 함수: `isSelfBuffActive(character, skill, now)`, `activeSelfBuffs(character, now)`, `selfBuffDuration(skill, level)`(`circle = trunc((level+3)/4)`), `selfBuffStatModifiers(skills): readonly StatModifier[]`(source `selfBuff:<skill>`), `effectiveStatsAt(character, now): Character['stats']`(`effectiveStat`을 stat별로 적용한 5-튜플), `selfBuffEffectOff(entry)`.
    - `schema/character.ts`: `upDmg` 블록 바로 뒤에 `selfBuffs: z.strictObject({ haste: entry, pray: entry, power: entry, accurate: entry, meditate: entry }).partial().optional()`. 엔트리는 `z.strictObject({ until: z.int().min(0).nullable(), readyAt: z.int().min(0) })`다. `.default`·backfill·`schemaVersion` 변경 없음. 주석은 `upDmg` 블록 형식(끄기 = `until: null`, 키 부재 = 사용 이력 없음)을 따른다.
  - [x] T1.5 — Add the self_buff_duration golden fixture and approve it
    - 생성기 `oracle/generators/selfBuffDurationFixture.ts`(`upDmgChanceFixture.ts` 형식, manual 오라클, `command9.c:125-126·184·297-298·359-360·416-417`). 지속 식을 독립 리터럴로 옮겨 적고 `progression/`·server를 import하지 않는다. 케이스: 다섯 기술 × 레벨 1·16·17·20·21·36·37·40.
    - `oracle/generators/selfBuffDurationFixture.test.ts`(다른 생성기 테스트 형식)와 산출물 `oracle/fixtures/self_buff_duration.json`.
    - approve는 `progression/selfBuffs.test.ts`가 한다. 음성 대조로 `selfBuffDuration(...) + 1`을 쓰는 가짜 SUT가 적어도 한 케이스에서 불일치함을 단언한다.
  - [x] T1.6 — Export the selfBuffs module from the shared barrel
    - `shared/src/index.ts`의 `progression/upDmg.js` export 블록 바로 뒤에 export 블록을 더한다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`가 exit 0이고, `progression/selfBuffs.test.ts`·`schema/character.test.ts`·`oracle/generators/selfBuffDurationFixture.test.ts`의 새 케이스가 포함돼 통과한다
  - [x] 독립 옮겨 적기 — `grep -nE "^import .*(progression/|server)" packages/shared/src/oracle/generators/selfBuffDurationFixture.ts`가 exit 1이고 출력이 없다
  - [x] `test -f packages/shared/src/oracle/fixtures/self_buff_duration.json`이 exit 0이다
  - [x] `grep -nE "selfBuffs" packages/shared/src/index.ts`가 1줄 이상이다
  - [x] 프로토콜 번호 무변경 — 공통 지침의 `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter client type-check`가 exit 0이다
  - [x] `pnpm --filter shared lint`가 exit 0이다
  - [x] `pnpm --filter server test`·`pnpm --filter client test`가 exit 0이다(서버·클라이언트 동작 무변경)
  - [x] `wc -l packages/shared/src/schema/character.ts`가 800 미만이고, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: af8e35259251cc4dce98b1cdb49671e03f48c2ef
- **Commit**: `feat(shared): 자기 강화 기술 규칙 표와 유효 능력치 계산을 더한다`
  ```
  활보법·신원법·기공집결·살기충전·참선의 클래스·성공률 능력치·가산·쿨다운·
  실패 대기·지속 식을 한 규칙 표에 두고, 활성 판정과 base + 활성 가산으로
  유효 능력치를 계산하는 순수 함수를 더한다. 캐릭터 문서에 optional
  selfBuffs 필드를 두고 지속 식을 골든 fixture로 고정한다.

  Refs #206
  ```

### [x] Story 2: selfBuffs 저장 스냅샷과 오프라인 보정
- **Type**: tdd
- **Goal**: `markCharacterDirty` 스냅샷이 `selfBuffs`를 엔트리마다 새 객체로 복사하고, `shiftCharacterTimers`가 엔트리별 `until`(null 아님)·`readyAt`을 오프라인 delta만큼 민다(G5, D11, §3.6).
- **Tasks**:
  - [x] T2.1 — Write failing timerShift tests for selfBuffs entries
    - `character/timerShift.test.ts`에 더한다: 엔트리별 `until`·`readyAt`이 delta만큼 밀린다, `until: null`은 null로 남고 `readyAt`만 밀린다, `selfBuffs` 키 부재는 결과에도 없다, 없는 엔트리는 만들지 않는다, 입력 불변. `MIN(t, ltime)` 클램프가 없음을 미래 `readyAt` 케이스로 고정한다(D11).
  - [x] T2.2 — Write failing markCharacterDirty tests for the two-level selfBuffs copy
    - `world/markCharacterDirty.test.ts`에 더한다: 스냅샷 `selfBuffs`가 원본과 다른 참조이고 각 엔트리도 다른 참조이며 값은 같다, 원본 엔트리를 나중에 바꿔도 스냅샷이 바뀌지 않는다, 키 부재는 키 없음이다.
  - [x] T2.3 — Implement selfBuffs shift in timerShift.ts and copy in markCharacterDirty.ts
    - `timerShift.ts`: `upDmg` 블록 바로 뒤에 같은 형식의 `selfBuffs` 블록. 엔트리 순회는 `Object.entries`로 하고 값이 `undefined`인 엔트리는 결과에 넣지 않는다. 머리 주석의 대상 목록에 `selfBuffs`를 더한다.
    - `markCharacterDirty.ts`: `:188`(`upDmg` 복사) 바로 뒤에 `selfBuffs` 2단 복사 한 블록. 머리 주석에 `selfBuffs`가 `upDmg`보다 한 단 깊게 복사된다는 줄을 더한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T2.1·T2.2의 새 케이스가 통과한다
  - [x] 기존 케이스 삭제 없음 — `git diff -U0 "$BASE" -- packages/server/src/character/timerShift.test.ts packages/server/src/world/markCharacterDirty.test.ts | grep -cE '^-[^-]'`이 `0`을 출력한다
  - [x] `git diff --exit-code --name-only "$BASE" -- packages/server/src/save`가 exit 0이고 출력이 없다(저장 계층 무변경)
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: fdbea583448ae8cb2ae3ce5e375276f7508a93d1
- **Commit**: `feat(server): selfBuffs를 저장 스냅샷과 오프라인 보정에 싣는다`
  ```
  자기 강화 기술 엔트리를 저장 스냅샷에서 엔트리마다 새 객체로 복사하고,
  재접속 때 잠력격발과 같은 규칙으로 효과 만료 시각과 재사용 시각을
  오프라인 시간만큼 민다.

  Refs #206
  ```

### [x] Story 3: 비트 투영과 전투 조립 능력치(flags 경로)
- **Type**: tdd
- **Goal**: `projectBuffFlags`가 PHASTE(19)·PPRAYD(22)·PPOWER(52)·PSLAYE(53)·PMEDIT(54)를 세우고, `buildStatContext`·`toPlayerCombatState`가 비트에서 가산을 골라 AC·THAC0·소지 한도·힘·지식·신앙심·민첩에 반영한다. 살기충전 −3은 `computeThaco` 클램프 뒤에 더한다(D3·D5·D13, §3.4 flags 행).
- **Tasks**:
  - [x] T3.1 — Add the five self-buff bit constants to world/hexFlags.ts
    - `PHASTE = 19`·`PPRAYD = 22`·`PPOWER = 52`·`PSLAYE = 53`·`PMEDIT = 54`(`mtype.h:364·367·397-399`). P-flag 상수 구역(`PUPDMG = 59` 근처)에 둔다. `hexFlags.test.ts`가 P-flag 값을 열거하면 다섯 값을 더한다.
  - [x] T3.2 — Write failing tests for the self-buff bits and the ownership partition
    - 새 `magic/buffEffects.selfBuff.test.ts`: 기술마다 활성이면 대응 비트만 서고, `until: null`·정리 전 만료값이면 서지 않는다. 다섯 개 동시 활성에서 다섯 비트가 모두 선다.
    - `character/flags.test.ts`(테스트 파일만 수정, `flags.ts`는 동결): buff 변환 소유 비트 목록에 19·22·52·53·54를 더하고, "전체 활성" 픽스처에 `selfBuffs` 다섯 개 활성을 더해 파티션(서로소) 단언이 새 비트를 포함하게 한다. "selfBuffs만 뺀 전체 활성"에서 다섯 비트가 서지 않는 케이스를 더한다(PUPDMG 선례).
  - [x] T3.3 — Write failing projection tests for stat context, combat state, and carry
    - 새 `combat/selfBuffProjection.test.ts`. 같은 캐릭터·장비로 flags만 바꿔 비교한다.
      - PHASTE: `buildStatContext(...).effectiveDexterity` = base + 15, `armor`가 `computeAc(유효 민첩 컨텍스트)`와 같고 base 컨텍스트 값과 다르다(민첩 보너스가 달라지는 base를 고른다), `state.dexterity` = base + 15.
      - PPOWER: `effectiveStrength` = base + 3, `thaco`가 `computeThaco(유효 힘 컨텍스트)`와 같다, `carryState(live, flags)`의 최대 소지 무게가 유효 힘의 `maxWeight`와 같다.
      - PMEDIT: `state.effectiveIntelligence` = base + 3. PPRAYD: `state.piety` = base + 5.
      - PSLAYE: `state.thaco` = `computeThaco(ctx) − 3`. `computeThaco`가 하한 클램프에 걸리는 캐릭터에서도 결과가 클램프 값 − 3이다(D5, 원본 c9:357).
      - flags `''`(활성 없음): 모든 필드가 지금 구현과 같다 — base 값으로 만든 기대 객체와 `toEqual`.
  - [x] T3.4 — Implement combat/selfBuffModifiers.ts
    - `SELF_BUFF_FLAG: Readonly<Record<SelfBuffSkill, number>>`(기술 → 비트), `selfBuffSkillsFromFlags(flags)`, `selfBuffStatModifiers(flags): readonly StatModifier[]`(shared `selfBuffStatModifiers`에 위임 — 가산 값은 shared 규칙 표 단일 출처), `selfBuffThacoDelta(flags)`, `effectiveStatFromFlags(base, stat, flags)`. import는 `shared`와 `world/hexFlags.js`만 쓴다(`magic/`을 import하지 않아 순환이 없다).
  - [x] T3.5 — Project the bits in buffEffects and compose modifiers in the assembly path
    - `magic/buffEffects.ts` `projectBuffFlags`: PUPDMG 줄 바로 뒤에 `SELF_BUFF_FLAG`를 순회해 `isSelfBuffActive`면 비트를 세운다. JSDoc에 한 줄을 더한다.
    - `combat/buildStatContext.ts:41-42`: `effectiveStat`로 힘·민첩을 합성한다. 머리 주석 D1("수정 항 0개")을 "자기 강화 기술 비트에서 가산을 고른다(class-self-buff-skills D3)"로 고친다.
    - `combat/playerState.ts:160-163`: `effectiveIntelligence`·`piety`를 같은 방식으로, `thaco: computeThaco(effectiveContext) + selfBuffThacoDelta(flags)`. `:33`·`:65`·`:159`의 "base == effective" 주석을 고친다.
    - `combat/assemblePlayerCombatState.ts` 머리 D1 주석을 같은 내용으로 고친다(코드 변경 없음).
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 `buffEffects.selfBuff.test.ts`·`selfBuffProjection.test.ts`·`flags.test.ts`의 새 케이스가 통과한다
  - [x] 회귀(버프 없음 = 기존 값) — `git diff --exit-code --name-only "$BASE" -- packages/server/src/combat/buildStatContext.test.ts packages/server/src/combat/playerState.test.ts packages/server/src/combat/assemblePlayerCombatState.test.ts packages/server/src/combat/assemblePlayerCombatState.upDmg.test.ts packages/server/src/items/carryState.test.ts packages/server/src/magic/buffEffects.test.ts`가 exit 0이고 출력이 없으며, 이 파일들은 모두 통과한다
  - [x] `git diff --exit-code --name-only "$BASE" -- packages/server/src/character/flags.ts`가 exit 0이고 출력이 없다(비트는 `buffEffects.ts`가 세운다)
  - [x] `grep -nE "from '\.\./magic/" packages/server/src/combat/selfBuffModifiers.ts`가 exit 1이고 출력이 없다
  - [x] `wc -l packages/server/src/magic/buffEffects.ts packages/server/src/combat/playerState.ts`의 두 값이 각각 800 미만이다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: 7eaeb4e0696e60946852dfd6a2bf6383c4ab3fe1
- **Commit**: `feat(server): 자기 강화 기술을 비트와 전투 조립 능력치로 투영한다`
  ```
  활성 기술마다 PHASTE·PPRAYD·PPOWER·PSLAYE·PMEDIT 비트를 세우고, 시각을
  읽지 않는 전투 조립 경로가 비트에서 가산을 골라 AC·THAC0·소지 한도·
  힘·지식·신앙심·민첩에 반영한다. 살기충전의 THAC0 −3은 클램프 뒤에
  더한다. 활성 기술이 없으면 모든 값이 이전과 같다.

  Refs #206
  ```

### [x] Story 4: now 경로 전환 ① — 민첩 지점
- **Type**: tdd
- **Goal**: 은신(`hide.ts:140`)·자물쇠(`doorPick.ts:53`)·도망(`flee.ts:192`)·이동 등반 낙상(`move.ts:198`)·잠력격발 성공률(`upDmg.ts:194`, D7)이 `effectiveStatsAt(character, now)`의 민첩을 읽는다(§3.4 now 행).
- **Tasks**:
  - [x] T4.1 — Write failing tests showing an active haste changes each dexterity roll
    - 새 테스트 파일 다섯 개. 각 파일은 base 민첩에서 실패하고 활보법 활성(민첩 +15)에서 성공하는 경계 굴림 하나를 고른다(보너스 표가 달라지는 base 민첩을 고르고, 굴림값을 유효 성공률과 같게 둔다).
      - `ws/handlers/hide.selfBuff.test.ts` — 은신 성공 여부.
      - `ws/handlers/doorPick.selfBuff.test.ts` — 따기 성공 여부.
      - `ws/handlers/flee.selfBuff.test.ts` — `runFlee`의 출구 선택에 넘기는 `dexterity`가 유효값이다(선택 결과 또는 주입 rng로 관찰).
      - `ws/handlers/move.selfBuff.test.ts` — 등반 출구의 낙상 판정과 `fallResistance`가 유효 민첩을 쓴다.
      - `ws/handlers/upDmg.selfBuff.test.ts` — 잠력격발 성공률이 유효 민첩 보너스를 쓴다(D7).
    - 각 파일에 정리 전 만료값(`until < now`)이면 base 민첩 결과와 같다는 케이스를 하나씩 둔다.
  - [x] T4.2 — Read effective dexterity in hide, doorPick, flee, and upDmg handlers
    - 네 곳 모두 그 함수에 이미 있는 `now`를 쓴다 — `hide.ts`의 `:120` `now`, `doorPick.ts`의 `prepared.scene.now`, `flee.ts` `runFlee(deps, characterId, now)`, `upDmg.ts`의 `:176` `now`.
    - 머리 주석의 "기본 스탯 `stats[dexterity]`" 서술(`hide.ts:92`, `upDmg.ts:158`, `combat/upDmg.ts:14`, `world/stealth.ts:18`, `world/door.ts:197`의 해당 줄)을 "유효 민첩(`effectiveStatsAt`)"으로 고친다.
  - [x] T4.3 — Thread now into buildMoveActor and read effective dexterity in move.ts
    - `buildMoveActor(characterId, live, flags, state)`에 `now` 인자를 더하고 호출부(`:151`)가 `:138`의 `now`를 넘긴다. `dexterity = effectiveStatsAt(live.character, now)[StatIndex.dexterity]`. `world/tryMove.ts:67` 주석을 고친다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T4.1의 새 파일 다섯 개가 통과한다
  - [x] 회귀 — `git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/handlers/hide.test.ts packages/server/src/ws/handlers/doorPick.test.ts packages/server/src/ws/handlers/flee.test.ts packages/server/src/ws/handlers/flee.runFlee.test.ts packages/server/src/ws/handlers/move.test.ts packages/server/src/ws/handlers/move.climb.test.ts packages/server/src/ws/handlers/upDmg.test.ts packages/server/src/combat/upDmg.test.ts packages/server/src/ws/upDmgLiveWorld.integration.test.ts`가 exit 0이고 출력이 없으며, 이 파일들은 모두 통과한다
  - [x] `grep -nE "stats\[StatIndex\.dexterity\]" packages/server/src/ws/handlers/hide.ts packages/server/src/ws/handlers/doorPick.ts packages/server/src/ws/handlers/flee.ts packages/server/src/ws/handlers/move.ts packages/server/src/ws/handlers/upDmg.ts`가 exit 1이고 출력이 없다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: aa87c8b052cf33a2da22ca14fad4b69ec1b00a2f
- **Commit**: `feat(server): 은신·자물쇠·도망·이동·잠력격발이 유효 민첩을 읽는다`
  ```
  원본은 활보법이 민첩 필드 자체를 올려 그 시점의 모든 판정이 오른 값을
  읽는다. 은신·문 따기·도망 출구 선택·등반 낙상·잠력격발 성공률이 base
  대신 활성 기술 가산이 들어간 유효 민첩을 읽게 한다. 활성 기술이 없으면
  결과가 이전과 같다.

  Refs #206
  ```

### [x] Story 5: now 경로 전환 ② — 지식·신앙심 지점
- **Type**: tdd
- **Goal**: 도력 재생(`progression/regen.ts:63`, `combat/dot.ts:177`), 해로운 방 재생 주기(`combat/healthPulse.ts:53`), 상점 수리(`shopCommand.ts:288`)가 유효 지식·신앙심을 읽는다(§3.4 now 행). 맷집만 읽는 지점은 그대로 둔다.
- **Tasks**:
  - [x] T5.1 — Write failing tests: meditate and pray change regen, DoT, pulse, repair
    - 새 `progression/regen.selfBuff.test.ts`: base 지식 15·참선 활성(18) → 도력 재생에 `int > 17`의 +1이 붙는다. 비활성은 붙지 않는다.
    - 새 `combat/dot.selfBuff.test.ts`: RPHARM 방(무저항 아님, 질병·독 없음)에서 같은 조건의 +1.
    - 새 `combat/healthPulse.selfBuff.test.ts`: RPHARM 방에서 `intervalSec = 5 − 3*bonus[piety]`가 신원법 활성(+5)으로 달라진다(보너스 표가 바뀌는 base 신앙심을 고른다).
    - 새 `ws/handlers/shopCommand.repair.selfBuff.test.ts`: 수리 규칙 입력 `piety`가 유효값이다(신원법 활성에서 결과가 달라지는 사례, 결정적 rng).
  - [x] T5.2 — Read effective intelligence and piety at the four points
    - 네 곳 모두 이미 있는 `now`를 쓴다 — `regenVitals(char, room, now)`, `resolvePlayerDot`의 `ctx.now`, `resolveHealthPulse`의 `ctx.now`, `runRepair`의 `scene.now`. `dot.ts:139`·`regen.ts:62`·`healthPulse.ts:54`·`autoFleeWiring.ts:65`(맷집)는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T5.1의 새 파일 네 개가 통과한다
  - [x] 회귀 — `git diff --exit-code --name-only "$BASE" -- packages/server/src/progression/regen.test.ts packages/server/src/combat/dot.test.ts packages/server/src/combat/healthPulse.test.ts packages/server/src/ws/handlers/shopCommand.repair.test.ts packages/server/src/ws/autoFleeWiring.ts`가 exit 0이고 출력이 없으며, 테스트 파일은 모두 통과한다
  - [x] `grep -nE "stats\[StatIndex\.(intelligence|piety)\]|stats\[4\]" packages/server/src/progression/regen.ts packages/server/src/combat/dot.ts packages/server/src/combat/healthPulse.ts packages/server/src/ws/handlers/shopCommand.ts`가 exit 1이고 출력이 없다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: 10f1602561856cc9713601f30ddc746252b164ae
- **Commit**: `feat(server): 재생·해로운 방·상점 수리가 유효 지식·신앙심을 읽는다`
  ```
  참선의 지식 +3과 신원법의 신앙심 +5가 도력 재생, 해로운 방의 재생 주기,
  상점 수리 계산에 들어가도록 base 대신 유효 능력치를 읽는다. 맷집만 읽는
  지점은 바뀌지 않는다.

  Refs #206
  ```

### [x] Story 6: 스탯 통지와 특수 물약 약병
- **Type**: tdd
- **Goal**: `character:stats.stats`·`progress:trained.stats`에 유효 능력치를 싣고(D4, OQ2), 특수 물약 약병의 `pstat`을 유효 합으로, `total_st`에 활성 활보법 15·기공집결 3·참선 3·신원법 3을 더한다(D10, G4 — 스펙 OQ2 닫기). 능력치 성장(+1)은 base에 쓴다.
- **Tasks**:
  - [x] T6.1 — Write failing tests for effective stats on the wire
    - 새 `ws/characterStatsEvent.selfBuff.test.ts`: 활보법·기공집결 활성 → `stats`가 `[s0+3, s1+15, …]`, 이벤트 배열이 문서 배열과 다른 참조, 통지 시점 `now`가 `until + 1`이면 base 값.
    - 새 `ws/handlers/train.selfBuff.test.ts`: 참선 활성 중 연마 성공 → `progress:trained.stats`와 뒤이은 `character:stats.stats`가 둘 다 유효값이고 서로 같다. 확정 문서(`liveRegistry`)의 `stats`는 base(+성장분)다.
  - [x] T6.2 — Write failing tests for the special potion cap with active self-buffs
    - 새 `ws/handlers/itemUseSpecialPotion.selfBuff.test.ts`. 기준 `T = 54 + trunc(level/4) + (class > THIEF ? 25 : 0)`, base 합 `S`.
      - 활보법 활성, `S = T + 3`: 원본(`pstat = S+15`, 상한 `T+15+3`)과 같이 통과하고 base 다섯 능력치가 1씩 오른다.
      - 신원법 활성, `S = T + 2`: 원본(`pstat = S+5 = T+7 > T+3+3`)과 같이 효과 없음. 같은 `S`에서 활성 기술이 없으면 통과한다(+5 대 +3 차이).
      - 살기충전 활성: 가산이 없어 활성 없음과 같은 판정.
      - 결과 문서의 `stats`는 base + 1이고 유효값으로 쓰지 않는다.
  - [x] T6.3 — Put effective stats in characterStatsEvent and progress:trained
    - `characterStatsEvent.ts:50`: `stats: effectiveStatsAt(character, now)`(새 튜플이라 복사가 따로 필요 없다). 머리 주석 "문서 값과 파생 값"에 `stats`가 유효값이라는 줄을 더한다.
    - `train.ts:148`: `stats: effectiveStatsAt(result.character, now)`. `:137`의 "참조 그대로" 주석을 "유효값 5-튜플(`Character['stats']` 타입 그대로)"로 고친다.
  - [x] T6.4 — Apply effective stats and self-buff cap bonuses in raisedStats
    - `raisedStats(character)`에 `now` 인자를 더하고 호출부(`case 4`)가 `input.now`를 넘긴다. `pstat = sum(effectiveStatsAt(character, now))`, `totalSt += Σ SPECIAL_POTION_CAP_BONUS[skill]`(활성 기술만). `SPECIAL_POTION_CAP_BONUS = { haste: 15, power: 3, meditate: 3, pray: 3 }`를 이 파일에 둔다(원본 `magic1.c:554-575`, 가산 표와 값이 다르다 — 신원법 3).
    - 머리 주석 "OQ2" 절(`:30-32`)과 `raisedStats` JSDoc(`:139`)의 "가산 0" 서술을 닫힘으로 고친다(class-self-buff-skills D10).
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T6.1·T6.2의 새 파일 세 개가 통과한다
  - [x] 회귀 — `git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/characterStatsEvent.test.ts packages/server/src/ws/handlers/train.test.ts packages/server/src/ws/handlers/train.upDmg.test.ts packages/server/src/ws/handlers/itemUseSpecialPotion.realData.test.ts`가 exit 0이고 출력이 없으며, 이 파일들은 모두 통과한다
  - [x] `grep -nE "플래그 가산 0|모두 0으로" packages/server/src/ws/handlers/itemUseSpecialPotion.ts`가 exit 1이고 출력이 없다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] `pnpm --filter client test`가 exit 0이다(와이어 형태 무변경)
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: 75a314e821b3c56f21550f50446d3b27059f378e
- **Commit**: `feat(server): 스탯 통지와 약병 판정에 유효 능력치를 반영한다`
  ```
  원본은 기술이 능력치 필드 자체를 바꿔 점수 화면이 가산된 값을 보인다.
  character:stats와 연마 결과의 능력치를 유효값으로 싣는다. 특수 물약
  약병은 유효 능력치 합과 활성 기술별 상한 가산으로 판정해 원본과 같은
  결과를 내고, 성장분은 base 능력치에 쓴다.

  Refs #206
  ```

### [x] Story 7: skill 네임스페이스 와이어와 프로토콜 develop+1
- **Type**: tdd
- **Goal**: 명령 `skill:selfBuff{skill}`과 이벤트 `skill:selfBuffResult`·`skill:selfBuffObserved`·`skill:selfBuffExpired`를 새 파일 `skillCommands.ts`·`skillEvents.ts`에 두고 union에 등록하며, `PROTOCOL_VERSION`을 merge-base develop + 1로 올린다. 클라이언트 분류표 두 개에 세 행을 더한다(G6, §3.2, D14).
- **Tasks**:
  - [x] T7.1 — Write failing shared contract tests for the skill wire
    - 새 `protocol/skillCommands.test.ts`: 다섯 skill 값 통과, `upDmg`·빈 문자열·누락 거부, `id` 선택, 모르는 키 거부(strict). `selfBuffSkillSchema.options`가 shared `SELF_BUFF_SKILLS`와 같은 배열이다.
    - 새 `protocol/skillEvents.test.ts`: 세 이벤트 통과 사례, `skill` 범위 밖 거부, `succeeded` 누락 거부, `selfBuffObserved.actor` 이름에 ZWJ(`\u200d`)·빈 이름 거부(`occupantRefShape` 규칙), 세 이벤트 모두 `correlationId`와 모르는 키 거부.
    - `version.test.ts`·`index.test.ts`의 버전 단언을 `BASE_V + 1` 값으로 바꾸고, 새 스키마 이름 4개의 `toBeDefined`를 더한다.
  - [x] T7.2 — Create and register skillCommands.ts, skillEvents.ts; bump PROTOCOL_VERSION
    - `skillCommands.ts`: `selfBuffSkillSchema = z.enum(['haste', 'pray', 'power', 'accurate', 'meditate'])`, `selfBuffCommandSchema = z.strictObject({ type: z.literal('skill:selfBuff'), skill: selfBuffSkillSchema, id: … })`(기존 명령의 `id` 정의를 따른다). 머리말은 `accountCommands.ts` 형식(스펙·결정 근거, 등록 방식, 토픽 2·3이 이 파일에 얹는다는 줄).
    - `skillEvents.ts`: 세 이벤트 `strictObject`. `actor`는 `z.strictObject(occupantRefShape)`(`./occupantRef.js`).
    - `commands.ts`: import 한 줄, union의 계정 명령 블록(`:675` 주석 블록) 바로 뒤에 이름 한 줄과 주석 한 줄. `events.ts`: import 한 줄, union의 `accountEvents` 블록(`:560-565`) 바로 뒤에 주석 한 줄과 이름 세 줄. `protocol/index.ts`: `accountCommands`·`accountEvents` export 블록 옆에 두 블록.
    - `version.ts`: `BASE_V + 1`. 주석에 이 토픽 사유와 D14 재번호 규칙을 적는다.
  - [x] T7.3 — Write failing client table tests for the three skill events
    - `errorLifetime.test.ts`·`combatLogFilter.test.ts`의 기대표와 표본 이벤트에 세 행을 더한다.
  - [x] T7.4 — Classify the three skill events in errorLifetime and combatLogFilter
    - `errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `skill:selfBuffResult: true`(본인 결과, `combat:upDmgResult` 줄 바로 뒤), `skill:selfBuffObserved: false`·`skill:selfBuffExpired: false`(`combat:upDmgObserved`·`combat:upDmgExpired` 줄 바로 뒤).
    - `combatLogFilter.ts`: 세 이벤트 모두 `true`(`combat:upDmg*` 세 줄 바로 뒤). 머리 주석의 열거 줄에 세 이름을 더한다.
  - [x] T7.5 — Assert skill:selfBuff is unregistered without deps
    - 새 `ws/router.skill.test.ts`: 무-deps 레지스트리에서 `skill:selfBuff`가 `unknown_type`이다(등록은 Story 8).
- **Completion Criteria**:
  - [x] 프로토콜 번호 — 공통 지침의 `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이고, `grep -cE "toBe\($((BASE_V + 1))\)" packages/shared/src/protocol/version.test.ts packages/shared/src/protocol/index.test.ts`가 두 파일 각각 1 이상이다
  - [x] `grep -nE "z.literal\('skill:selfBuff'\)" packages/shared/src/protocol/skillCommands.ts`가 1줄이고, `grep -nE "z.literal\('skill:" packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts`는 exit 1이고 출력이 없다(본문은 새 파일에만)
  - [x] `wc -l` 기준 `commands.ts` ≤ B + 4, `events.ts` ≤ B + 6이다. 두 값을 Story 보고서에 적는다
  - [x] `git diff -U0 "$BASE" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts`의 hunk가 import와 union 등록·주석 줄뿐이다(전체 포맷 변경 없음)
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter client type-check`가 exit 0이다
  - [x] `pnpm --filter shared lint`·`pnpm --filter client lint`·`pnpm --filter server lint`가 exit 0이다
  - [x] `pnpm --filter shared test`·`pnpm --filter server test`·`pnpm --filter client test`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: df4fc1ecead8f7e5f0a91ce7a4fb8f053a90c052
- **Commit**: `feat(shared): skill 네임스페이스 와이어를 더하고 프로토콜 번호를 올린다`
  ```
  직업 기술용 skill: 네임스페이스에 자기 강화 기술 명령 하나와 본인 결과·
  관찰자 통지·만료 통지 이벤트 셋을 새 파일로 두고 union에 등록한다.
  구버전 서버·클라이언트가 새 variant를 거부하므로 프로토콜 번호를 기준
  develop 값보다 하나 올린다. 클라이언트 오류 수명·전투 로그 분류표에 세
  이벤트를 더한다.

  Refs #206
  ```

### [x] Story 8: 순수 판정과 명령 핸들러·deps·등록
- **Type**: tdd
- **Goal**: `judgeSelfBuff`가 §1.1.1 판정 순서(클래스 → 사용 중 → (살기충전) 무기 → 대기)와 성공률을 담고, `createSelfBuffHandler`가 §3.3 흐름(만료 우선 → 판정 → 굴림 → 성공/실패 확정 → 관찰 통지)을 따르며, `assembleSelfBuffDeps(wiring.upDmgDeps)`로 조립해 `skill:selfBuff`를 등록한다(G1, D6·D7·D8·D12, OQ5).
- **Tasks**:
  - [x] T8.1 — Write failing tests for judgeSelfBuff order, class table, and chance
    - 새 `combat/selfBuff.test.ts`:
      - 순서: 클래스 거부가 사용 중보다, 사용 중이 무기보다, 무기가 대기보다 먼저다(두 조건을 함께 만족하는 입력으로 앞 문구가 나옴을 확인).
      - 클래스 표: 기술마다 허용 클래스 통과, 허용 밖(예: 활보법의 검사 4) 거부, 무적 9·초인 10·클래스 12 통과(`class >= INVINCIBLE`).
      - 무기: 살기충전만 WIELD 슬롯 무기 없음을 거부한다. 다른 네 기술은 무기 없이 통과한다.
      - 대기: `now < readyAt`이면 `upDmgWaitMessage(readyAt − now)`(예: 600초 → `10분 00초 기다리세요.`, 110초 → `1분 50초 기다리세요.`), `now == readyAt`이면 통과.
      - 성공률: `upDmgChance({ level, dexBonus: bonusOf(유효 능력치[chanceStat]) })`와 같다. 활보법 활성 중 기공집결·살기충전의 성공률이 오른다(D7). 신원법·참선은 유효 신앙심을 쓴다.
      - 문구: 기술별 클래스 거부·사용 중 문구가 스펙 §1.1.1 표와 글자 단위로 같다.
  - [x] T8.2 — Implement combat/selfBuff.ts
    - `judgeSelfBuff({ skill, character, hasWeapon, now }): { kind: 'rejected'; message } | { kind: 'roll'; chance }`. 서버 원문 상수 `SELF_BUFF_CLASS_REJECT`·`SELF_BUFF_IN_USE_REJECT`(기술별 Record)와 `SELF_BUFF_NO_WEAPON_REJECT = '장비하고 있는 무기가 없습니다!'`를 이 파일에 둔다. 성공률은 `combat/upDmg.ts`의 `upDmgChance`를 그대로 쓴다(D7). 머리 주석에 원본 줄 번호(`command9.c:89-429`)를 기술별로 적는다.
  - [x] T8.3 — Write failing handler tests for success, failure, rejection, and observers
    - 새 `ws/handlers/selfBuff.test.ts`(테스트 하네스는 `upDmg.test.ts` 형식):
      - 성공: 반환이 `[skill:selfBuffResult{skill, succeeded: true}, character:stats]`, 라이브 문서 `selfBuffs[skill] = { until: now + selfBuffDuration, readyAt: now + cooldown }`, 다른 기술 엔트리는 보존, `refreshCombatState` 1회, 마킹 1회. 등록 전투상태 hp·mp가 문서와 다르면 확정 문서 hp·mp가 전투상태 값이다(`applyVitals` 기준 문서). `character:stats.stats`가 가산된 유효값이다.
      - 재조립이 던지면: 라우터 격리로 `error{internal}`, 라이브 문서·등록 전투상태·마킹 호출 모두 불변.
      - 실패: 반환이 `[skill:selfBuffResult{succeeded: false}]`, `selfBuffs[skill] = { until: null, readyAt: now + failWait }`(10 또는 110), 재조립 0회, 확정 문서의 hp·mp는 `live.character` 값 그대로다(OQ5).
      - 거부(클래스·사용 중·무기·대기): `error{rule_rejected, 원문}` 1개, `id` 반향, rng 0회, register·마킹 0회.
      - 만료 우선: `upDmgExpiry`가 같은 `now`로 1회 불리고, `'failed'`면 `error{internal}`이며 rng 0회.
      - 라이브 미등록·방 미해석: `error{internal}`.
      - 은신(`hidden`)이 성공·실패 뒤에도 그대로다. 전투상태가 등록된(전투 중) 캐릭터도 사용할 수 있다.
    - 새 `ws/handlers/selfBuff.invisibility.test.ts`(`upDmg.invisibility.test.ts` 형식): 관찰 이벤트가 본인을 뺀 방 점유자에게 가고, 투명 행위자는 PDINVI 없는 관찰자에게 가지 않는다. 이름 미해석이면 관찰 이벤트를 생략한다. 관찰 송신이 던져도 본인 응답은 나간다.
  - [x] T8.4 — Implement ws/handlers/selfBuff.ts
    - `createSelfBuffHandler(deps: SelfBuffHandlerDeps)`. §3.3 1~11단계. 무기 판정은 `findWieldedPair(pairObjects(live.inventory)) !== undefined`. 성공 확정은 `commitRefreshedCharacter`, 실패 확정은 `register` → `markCharacterDirty`(`upDmg.ts` `commitFailure` 형식, 재조립 없음). 관찰 통지는 `isolateCall` + `actorObservedFor`. 내부 오류 문구는 이 파일 상수(`자기 강화 기술 만료 정리에 실패했습니다` 등)로 둔다.
  - [x] T8.5 — Assemble selfBuff deps and register skill:selfBuff
    - 새 `ws/selfBuffDeps.ts`: `SelfBuffHandlerDeps`(`liveRegistry`·`combatRegistry` 등 `RefreshCombatStateDeps`, `resolveRoom`, `now`, `markCharacterDirty`, `selfBuffRng`, `upDmgExpiry`, `resolveCharacterName`, `resolveActorFlags`, `sendToRoom`, `logger`)와 `assembleSelfBuffDeps(upDmgDeps: UpDmgHandlerDeps)`. 모든 필드는 `upDmgDeps`의 참조를 그대로 고른다(`selfBuffRng: upDmgDeps.upDmgRng`, D12).
    - `router.ts`: import 한 줄, `GameCommandDeps.selfBuff?` 필드(`upDmg?` 줄 바로 뒤, 한 줄 JSDoc), 등록 블록(`upDmg` 블록 바로 뒤).
    - `commandRegistryDeps.ts`: `selfBuff: assembleSelfBuffDeps(wiring.upDmgDeps),`(`upDmg:` 줄 바로 뒤)와 import 한 줄. 머리 주석의 명령 목록에 `selfBuff`를 더한다.
    - 테스트: `ws/router.skill.test.ts`에 deps가 있으면 `skill:selfBuff`가 등록되는 케이스, 새 `ws/selfBuffDeps.test.ts`(필드마다 `upDmgDeps`와 같은 참조), `commandRegistryDeps.test.ts`에 `deps.selfBuff` 조립과 `deps.selfBuff.upDmgExpiry === deps.upDmg.upDmgExpiry` 단언.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 `combat/selfBuff.test.ts`·`handlers/selfBuff.test.ts`·`handlers/selfBuff.invisibility.test.ts`·`selfBuffDeps.test.ts`·`router.skill.test.ts`·`commandRegistryDeps.test.ts`의 새 케이스가 통과한다
  - [x] 잠력격발 무변경 — `git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/handlers/upDmg.test.ts packages/server/src/ws/handlers/upDmg.invisibility.test.ts packages/server/src/ws/upDmgWiring.ts packages/server/src/ws/upDmgWiring.test.ts`가 exit 0이고 출력이 없다
  - [x] `wc -l packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts`가 각각 B + 8 이하이고, 새 파일(`combat/selfBuff.ts`·`handlers/selfBuff.ts`·`selfBuffDeps.ts`)은 각각 400줄 미만이다
  - [x] `git diff -U0 "$BASE" -- packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts`의 hunk가 import, 필드, 등록 블록, 조립 줄, 주석뿐이다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다(`liveWorldWiring.ts`·`plugin.ts` 포함)
- **Done**: a2d73b67fe38b4c6d0ccd37f548eb76f8691b332
- **Commit**: `feat(server): 활보법·신원법·기공집결·살기충전·참선 명령을 연결한다`
  ```
  다섯 기술이 원본 순서대로 클래스·사용 중·무기(살기충전)·재사용 대기를
  검사하고, 그 시점의 유효 능력치로 성공률을 굴린다. 성공하면 효과와
  쿨다운을 기록하고 전투상태를 다시 조립하며, 실패하면 실패 대기만 남긴다.
  같은 방 다른 플레이어에게 관찰 통지를 보내고, 의존성은 잠력격발 묶음에서
  참조 그대로 고른다.

  Refs #206
  ```

### [x] Story 9: 만료 정리 확장과 실소켓 통합 테스트
- **Type**: tdd
- **Goal**: 기존 만료 정리 루틴(`createUpDmgExpiry`)이 잠력격발과 다섯 기술의 정리 전 만료값을 한 최종 문서·재조립 1회로 정리하고, 원본 순서(활보법 → 기공집결 → 잠력격발 → 살기충전 → 참선 → 신원법)로 만료 이벤트를 보낸 뒤 `character:stats` 1개를 보낸다. 함수·결과 타입·슬롯 이름은 유지한다(G3, D9, §3.5).
- **Tasks**:
  - [x] T9.1 — Write failing tests for the pure timed-effect expiry helpers
    - 새 `ws/timedSkillExpiry.test.ts`:
      - `TIMED_EFFECT_EXPIRY_ORDER`는 `['haste', 'power', 'upDmg', 'accurate', 'meditate', 'pray']`이고, `upDmg`를 뺀 순서가 shared `SELF_BUFF_EXPIRY_ORDER`와 같다.
      - `pendingTimedExpiries(character, now)`: 정리 전 만료값(`until != null && now > until`)인 효과만 순서대로. 활성·`until: null`·부재는 빠진다.
      - `clearTimedExpiries(character, keys)`: 대상 엔트리만 `{ until: null, readyAt: 유지 }`로 바꾼 새 문서, 나머지 엔트리·hp·mp 불변, 입력 불변.
      - `timedExpiryEvent(key)`: `upDmg` → `combat:upDmgExpired`, 기술 → `skill:selfBuffExpired{skill}`.
  - [x] T9.2 — Write failing routine tests for combined expiry
    - 새 `ws/upDmgExpiry.selfBuff.test.ts`(기존 `upDmgExpiry.test.ts`는 고치지 않는다):
      - 같은 틱에 활보법·잠력격발·신원법이 만료 → 송신 순서 `skill:selfBuffExpired{haste}` → `combat:upDmgExpired` → `skill:selfBuffExpired{pray}` → `character:stats` 1개, 재조립 1회, register 1회, 마킹 1회, 결과 `'expired'`.
      - 일부만 만료 → 활성 엔트리 유지, `readyAt` 보존, 이미 꺼진 엔트리 그대로.
      - `upDmg`가 없고 `selfBuffs`만 만료된 캐릭터도 정리된다.
      - 대상이 없으면 `'none'`이고 송신 0회.
      - 재조립이 던지면 `'failed'`, 라이브 문서·등록 전투상태·마킹 불변, 연속 실패 로그 억제(60회마다 1번)가 그대로다.
      - 마지막 `character:stats.stats`가 base 값이다(만료 뒤 유효값).
  - [x] T9.3 — Implement ws/timedSkillExpiry.ts and extend createUpDmgExpiry
    - `timedSkillExpiry.ts`에 T9.1의 순수 함수를 둔다. `upDmgExpiry.ts`의 `pendingExpiryReadyAt`·(a)·(e)를 이 함수들로 바꾼다. (b)~(d)·(f)와 실패 경계·로그 억제·`sweepDeparted`는 그대로 둔다. `UpDmgExpiryOutcome`·`UpDmgExpire`·`createUpDmgExpiry` 이름과 시그니처는 바꾸지 않는다.
    - 머리 주석에 "잠력격발과 자기 강화 기술 다섯을 함께 정리한다(class-self-buff-skills D9)"와 순서를 적는다.
  - [x] T9.4 — Add live-socket integration tests for self-buff success, expiry, and restore
    - 새 `ws/selfBuffLiveWorld.integration.test.ts`(`upDmgExpiryLiveWorld.integration.test.ts`·`upDmgRestore.integration.test.ts` 형식):
      - 포졸 캐릭터가 `skill:selfBuff{haste}` 성공(rng 고정) → 본인 `skill:selfBuffResult{true}`·`character:stats`(민첩 +15), 같은 방 관찰자가 `skill:selfBuffObserved`를 받는다.
      - 시계를 `until + 1`로 → 1Hz 슬롯이 `skill:selfBuffExpired{haste}`와 `character:stats`(base 민첩)를 보낸다.
      - 활성 중 접속을 끊고 재접속 → `selfBuffs`가 복원되고 오프라인 보정이 적용된다(활성 판정이 보정된 `until`을 따른다).
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 `timedSkillExpiry.test.ts`·`upDmgExpiry.selfBuff.test.ts`·`selfBuffLiveWorld.integration.test.ts`가 통과한다
  - [x] 잠력격발 단독 동작 무변경 — `git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/upDmgExpiry.test.ts packages/server/src/ws/upDmgExpiryWiring.test.ts packages/server/src/ws/upDmgExpiryLiveWorld.integration.test.ts packages/server/src/ws/upDmgRestore.integration.test.ts packages/server/src/world/upDmgExpiryBinding.test.ts`가 exit 0이고 출력이 없으며, 이 파일들은 모두 통과한다
  - [x] `grep -nE "export (type UpDmgExpiryOutcome|type UpDmgExpire|function createUpDmgExpiry)" packages/server/src/ws/upDmgExpiry.ts`가 3줄이다(이름 유지)
  - [x] `wc -l packages/server/src/ws/upDmgExpiry.ts`가 200 이하이고, `ws/timedSkillExpiry.ts`는 400줄 미만이다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다(`index.ts`·`registerWorldSlots.ts`·`upDmgExpiryBinding.ts`·`upDmgWiring.ts`·`liveWorldWiring.ts` 포함)
- **Done**: 460051bf94e73c272c90415bb198072d999614ee
- **Commit**: `feat(server): 만료 루틴이 자기 강화 기술을 잠력격발과 함께 정리한다`
  ```
  1Hz 만료 슬롯과 명령의 만료 우선 정리가 쓰는 기존 루틴이 잠력격발과
  다섯 기술의 만료값을 한 최종 문서와 한 번의 재조립으로 정리한다. 원본
  update_ply 순서대로 효과마다 만료 통지를 보내고 마지막에 스탯 스냅샷
  하나를 보낸다. 루틴·결과 타입·슬롯 이름은 그대로라 부팅과 조립 코드는
  바뀌지 않는다.

  Refs #206
  ```

### [x] Story 10: 클라이언트 입력 해석과 결과 문구
- **Type**: tdd
- **Goal**: 입력란의 `활보법`·`신원법`·`기공집결`·`살기충전`·`참선`이 인자를 버리고 `skill:selfBuff{skill}`로 해석되며, 결과·관찰·만료 이벤트가 원본 문구로 보인다(G6, D16).
- **Tasks**:
  - [x] T10.1 — Write failing tests for interpretSkillCommand and the five verbs
    - 새 `commandLine/interpretSkillCommand.test.ts`: 다섯 handler가 각자의 `skill`로 명령을 만든다.
    - `interpretCommandLine` 경유(새 `commandLine/interpretCommandLine.skill.test.ts`): `활보법` → `{ type: 'skill:selfBuff', skill: 'haste' }`, `아무개 활보법` → 같음(인자 버림, SOV), `빨리 참선` → `meditate`, `신원법`·`기공집결`·`살기충전` 각각 `pray`·`power`·`accurate`.
  - [x] T10.2 — Implement interpretSkillCommand.ts and add five handler entries
    - 새 `commandLine/interpretSkillCommand.ts`: `SkillHandler = SelfBuffSkill`(동사 표 handler 값과 같다), `interpretSkillCommand(handler, _parsed)` → `command({ type: 'skill:selfBuff', skill: handler })`. 머리 주석은 `interpretMovementCommand.ts` 형식(인자를 받지 않는다, D16).
    - `interpretCommandLine.ts`: import 한 줄, `HANDLERS`의 `special` 줄 바로 뒤에 다섯 줄(`['haste', (parsed) => interpretSkillCommand('haste', parsed)]` 형식).
  - [x] T10.3 — Write failing tests for describeSkillEvent texts
    - 새 `components/describeSkillEvent.test.ts`. 스펙 §1.1.1 문구 표 전체를 고정한다.
      - 결과 성공: 두 줄 원문은 공백 하나로 잇는다(`joinSentences`, `combat:upDmgResult` 선례). 예: 기공집결 `당신은 가부좌를 틀고 기를 모으기 시작합니다. 온몸으로 기가 퍼져나가는것을 느낍니다.`
      - 결과 실패: 다섯 문구(예: 참선 `참선도중 주화입마에 빠졌습니다.`).
      - 관찰: `%M이`를 `<이름>이(가)`로 바꾼다(예: `철수이(가) 그의 무기에 피를 먹입니다.`). 신원법은 성공·실패 문구가 같다.
      - 만료: 다섯 문구(예: `당신의 몸이 느려졌습니다.`).
      - `skill:` 밖의 이벤트는 `undefined`.
    - `describeEvent` 경유 단언 하나(`skill:selfBuffExpired{haste}` → 만료 문구).
  - [x] T10.4 — Implement describeSkillEvent.ts and delegate from describeEvent
    - 새 `components/describeSkillEvent.ts`: `describeSkillEvent(event: ServerEvent): string | undefined`, 문구 표는 `Record<SelfBuffSkill, …>`(키 누락이 컴파일 오류로 드러난다).
    - `describeEvent.ts`: import 한 줄, `describeAccountEvent` 위임(`:223-224`) 바로 뒤에 위임 두 줄, 머리말에 "직업 기술 결과·관찰·만료 문구는 describeSkillEvent.ts가 맡는다" 한 줄.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T10.1·T10.3의 새 케이스가 통과한다
  - [x] `wc -l` 기준 `describeEvent.ts` ≤ B + 4, `interpretCommandLine.ts` ≤ B + 8이고, 새 파일은 각각 400줄 미만이다
  - [x] `git diff -U0 "$BASE" -- packages/client/src/components/describeEvent.ts packages/client/src/commandLine/interpretCommandLine.ts`의 hunk가 import, 위임 줄, 핸들러 표 다섯 줄, 머리말 한 줄뿐이다
  - [x] `git diff --exit-code --name-only "$BASE" -- packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/transport/wsClient.ts packages/client/src/components/ActionBar.tsx`가 exit 0이고 출력이 없다(D16 — 버튼 없음)
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: c730e5994f69acfacd35c9c9a430ae38c19b7626
- **Commit**: `feat(client): 자기 강화 기술 동사 해석과 결과 문구를 더한다`
  ```
  입력란의 활보법·신원법·기공집결·살기충전·참선을 인자 없이 자기 강화
  기술 명령으로 해석하고, 본인 결과·관찰자 통지·만료 통지를 원본 문구로
  이벤트 로그에 쓴다.

  Refs #206
  ```

### [ ] Story 11: 기준 문서 갱신
- **Type**: config
- **Goal**: 새 진입 문서 `docs/specs/class-skills.md`가 다섯 기술의 판정·효과·투영·만료·와이어를 담고, 관련 기준 문서가 이 토픽의 동작에 맞으며, `transport-protocol.md`에는 버전·이력·링크만 더한다(D15, 스펙 §7).
- **Tasks**:
  - [ ] T11.1 — Write docs/specs/class-skills.md as the class skill entry document
    - 절: 개요(세 토픽 분할과 이 문서가 받는 범위), 판정 순서·기술별 값·문구 표, 성공률(D7), 영속 엔트리 `selfBuffs`(D2·D11), 유효 능력치 투영(두 진입점과 지점 표, D3·D4·D5), 비트(D13), 만료(D9·D17 — 원본과의 0~20초 차이), 특수 물약(D10), 와이어(명령 1·이벤트 3, 응답 순서, `PROTOCOL_VERSION` 값과 D14 재번호 규칙), 결정 표(이 토픽의 유효한 결정 이전), 원본과의 알려진 차이.
  - [ ] T11.2 — Record the protocol bump and a link in transport-protocol.md
    - `PROTOCOL_VERSION` 줄(`:31`)을 새 값으로, "직전 bump" 문단을 이 토픽으로 바꾸고 기존 문단은 "그 전 bump"로, 이력 목록(`:807` 근처)과 bump 표(`:837` 근처)에 한 줄씩, 명령·이벤트 절에 `skill:` 세 줄 요약과 `class-skills.md` 링크. 새 상세는 쓰지 않는다. 변경 전·후 줄 수를 Story 보고서에 적는다.
  - [ ] T11.3 — Add the five bits and consumers to character-flags.md
    - 비트 소유권 표의 `projectBuffFlags` 행에 PHASTE(19)·PPRAYD(22)·PPOWER(52)·PSLAYE(53)·PMEDIT(54), 소비 지점(전투 조립 가산·특수 물약)을 더한다.
  - [ ] T11.4 — Update up-damage, stats-core, combat, items-equipment, persistence, save-policy
    - `up-damage.md`: 만료 루틴이 다섯 기술을 함께 정리한다(D9), 성공률 민첩이 유효값이다(D7).
    - `stats-core.md`: `effectiveStat`의 첫 소비자와 "유효 능력치" 절(HP/MP 유효 최대치 래퍼 옆).
    - `combat.md`: `buildStatContext`·`toPlayerCombatState` D1 갱신, THAC0 −3(클램프 뒤).
    - `items-equipment.md`: 특수 물약 OQ2 닫힘, 소지 한도의 유효 힘.
    - `persistence.md`·`save-policy.md`: `selfBuffs` 2단 스냅샷 복사와 오프라인 보정.
  - [ ] T11.5 — Add the skill names and effective stats to the glossary
    - `docs/glossary.md`: 직업 자기 강화 기술 다섯 이름과 코드 이름(`selfBuffs`, `haste`·`pray`·`power`·`accurate`·`meditate`), "유효 능력치".
- **Completion Criteria**:
  - [ ] `test -f docs/specs/class-skills.md`가 exit 0이고, `grep -cE "skill:selfBuff(Result|Observed|Expired)?" docs/specs/class-skills.md`가 4 이상이다
  - [ ] `grep -oE "PROTOCOL_VERSION = [0-9]+" docs/specs/transport-protocol.md`의 숫자가 `packages/shared/src/protocol/version.ts`의 값과 같고, `grep -nE "class-skills\.md" docs/specs/transport-protocol.md`가 1줄 이상이다
  - [ ] `grep -nE "PHASTE|PMEDIT" docs/specs/character-flags.md`가 1줄 이상이다
  - [ ] `grep -nE "selfBuffs" docs/specs/persistence.md docs/specs/save-policy.md docs/specs/up-damage.md`가 파일마다 1줄 이상이다
  - [ ] `grep -nE "유효 능력치" docs/specs/stats-core.md docs/glossary.md`가 파일마다 1줄 이상이다
  - [ ] `git diff --name-only HEAD`가 `docs/specs/` 아래 파일과 `docs/glossary.md`만 출력한다(코드 무변경). 직전 Story 진행 표시로 `docs/topics/class-self-buff-skills/implementation-plan.md`가 함께 나올 수 있으며 이는 허용한다
  - [ ] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Commit**: `docs(specs): 직업 자기 강화 기술 기준 문서를 더하고 갱신한다`
  ```
  직업 기술 진입 문서에 다섯 기술의 판정 순서·효과·유효 능력치 투영·
  만료·와이어를 적고, 비트 소유권·잠력격발 만료 루틴·능력치 합성·전투
  조립·특수 물약·저장 스냅샷 문서를 맞춘다. 프로토콜 문서에는 올린 번호와
  이력, 진입 문서 링크만 더한다.

  Refs #206
  ```

## 스펙 Open Questions 처리

| # | 결정 | 근거 |
|---|---|---|
| OQ1 스탯 패널 표시 | 기본값으로 확정한다. `character:stats.stats`는 유효값만 싣고, 스탯 패널은 가산된 숫자만 보인다. base·가산 분리 표시와 효과 표시는 비목표로 둔다 | 원본 점수 화면도 능력치 필드 자체(가산된 값)를 보인다(D4). 별도 와이어 필드는 스펙 §5 비목표다. 만료 때 숫자가 줄어드는 순간에는 만료 문구(`skill:selfBuffExpired`)가 같은 응답 순서로 먼저 로그에 찍혀 이유가 보인다 |
| OQ2 `progress:trained.stats` | D4대로 유효값으로 바꾼다(Story 6). 그 이벤트만 base로 두지 않는다 | 클라이언트는 `progress:trained.stats`를 읽지 않는다. `describeEvent.ts:225-226`의 `describeProgressTrained`는 `level`·`levelsGained`·`prestige`만 쓰고, 스탯 패널(`App.tsx:174` → `StatsPanel.tsx:64`)은 `character:stats` 스냅샷만 읽으며, `wsClient.ts:160`이 "출처는 character:stats 하나"라고 못박았다(클라이언트 `.stats` 사용처 grep 결과). 연마 응답은 `progress:trained` 뒤에 `character:stats`를 함께 보내므로(`train.ts:139-153`), 한 응답 안의 두 `stats`가 서로 다르지 않게 같은 유효값을 싣는다 |
| OQ3 와이어 번호 | 숫자를 계획에 고정하지 않는다. 완료 기준은 `BASE_V`(merge-base의 develop 값) + 1을 계산해 대조한다. develop `44167676` 기준이면 47, chat-channels-and-tell이 먼저 병합되면 48이다 | D14. 병합 직전 develop이 앞서 있으면 develop을 병합해 `BASE`가 바뀌고, 같은 계산식이 새 값을 요구한다. 고칠 파일 다섯 개는 Prerequisites에 적었다 |
| OQ4 유효값 전환 지점의 시각 인자 | 열한 지점 중 아홉은 그 함수가 이미 `now`를 갖는다. 두 곳만 내부 함수에 `now` 인자를 더한다 — `move.ts`의 `buildMoveActor`(호출부 `createMoveHandler`의 `:138` `now`를 넘긴다)와 `itemUseSpecialPotion.ts`의 `raisedStats`(호출부의 `input.now`를 넘긴다). 둘 다 export되지 않은 내부 함수라 시그니처 변경이 파일 밖에 퍼지지 않는다 | 확인 결과: `hide.ts:120` `const now = deps.now()`, `doorPick.ts:42` `prepared.scene.now`, `flee.ts:172` `runFlee(deps, characterId, now)`, `upDmg.ts:176` `now`, `regen.ts:60` `regenVitals(char, room, now)`, `dot.ts:137` `ctx.now`, `healthPulse.ts:39` `ctx.now`, `shopCommand.ts:75` `ShopScene.now`(`runRepair`가 `scene`을 받는다), `characterStatsEvent(character, now)`·`train.ts:103` `now`. `move.ts:192` `buildMoveActor`만 `now`가 없고, `itemUseSpecialPotion.ts:141` `raisedStats(character)`도 없다. 호출부가 유효 능력치를 계산해 넘기는 방식보다 인자를 더하는 편이 지점마다 같은 함수(`effectiveStatsAt`)를 부르는 형태로 맞는다 |
| OQ5 전투 중 실패 확정의 vitals | `upDmg` 선례를 유지한다. 실패 확정은 `live.character`에 `selfBuffs[skill]`만 얹어 register·마킹하고 `applyVitals`를 적용하지 않는다(Story 8 T8.3이 고정) | 실패는 효과·비트를 바꾸지 않아 재조립하지 않으므로 등록 전투상태가 세션 중 hp·mp의 진실로 그대로 남는다. 전투상태의 현재치를 문서에 되쓰는 지점은 라운드 통지·health-pulse·세션 종료·만료 정리로 정해져 있고, `upDmg.ts:128-135`와 `hide.ts`가 이를 "의도된 동작"으로 문서화했다. 이 핸들러만 되쓰기 지점으로 만들면 같은 모양의 명령(잠력격발 실패·은신·설정)과 저장 경로 규칙이 갈린다. 저장 전 크래시 때 hp·mp가 직전 되쓰기 값으로 돌아가는 범위는 그 명령들과 같다. 성공 경로는 재조립이 문서 hp·mp를 전투상태에 덮으므로 스펙대로 `applyVitals` 기준 문서를 쓴다 |

## 스펙과 다르게(또는 더 구체적으로) 정한 점

| 항목 | 스펙 | 계획 | 이유 |
|---|---|---|---|
| 문구 위치 | §3.1 `SELF_BUFF_RULES`가 "문구 키"를 가진다 | 규칙 표에는 문구를 두지 않는다. 거부 문구(클래스·사용 중·무기)는 server `combat/selfBuff.ts` 상수, 결과·관찰·만료 문구는 client `describeSkillEvent.ts`의 `Record<SelfBuffSkill, …>`에 둔다. 키는 기술 이름 자체다 | 잠력격발 선례(`combat/upDmg.ts` 거부 상수, client `describeEvent` 결과 문구)와 같다. shared에 표시 문구를 두면 server·client 어느 쪽도 쓰지 않는 필드가 생긴다 |
| `judgeSelfBuff` 시그니처 | §3.1 `judgeSelfBuff(rule, character, flags, wielded, now)` | `judgeSelfBuff({ skill, character, hasWeapon, now })` | 판정에 flags가 필요 없다(성공률은 `effectiveStatsAt`, 사용 중은 `isSelfBuffActive`). 무기는 착용 여부 boolean이면 충분하다 |
| 기술 ↔ 비트 매핑 위치 | §3.1에 명시 없음 | server `combat/selfBuffModifiers.ts`의 `SELF_BUFF_FLAG`를 `buffEffects.ts`가 import한다 | 비트 번호는 server `hexFlags.ts` 소유라 shared 규칙 표에 둘 수 없다. 이 모듈은 `magic/`을 import하지 않아 순환이 없다 |
| 만료 순서 상수 | §3.1 shared `SELF_BUFF_EXPIRY_ORDER` | shared에는 다섯 기술 순서, server `ws/timedSkillExpiry.ts`에 잠력격발을 포함한 여섯 순서를 두고 테스트로 둘의 정합을 고정한다 | shared `upDmg`와 `selfBuffs`는 다른 필드라 합친 순서는 만료 루틴(server) 소관이다 |
| 만료 순수 계산 분리 | §3.1 "필요하면 `ws/timedSkillExpiry.ts`로 뺀다" | 분리를 확정한다(Story 9) | 여섯 효과의 대상 수집·정리·이벤트 매핑을 넣으면 `upDmgExpiry.ts`(147줄)가 200줄을 넘고, 순수 부분을 따로 테스트하는 편이 기존 `upDmgExpiry.test.ts`를 무변경으로 둘 수 있다 |
| 약병 상한 가산 표 위치 | §3.1 언급 없음 | `itemUseSpecialPotion.ts`에 `SPECIAL_POTION_CAP_BONUS`를 둔다 | 원본 `total_st` 가산(신원법 3)이 효과 가산(신원법 5)과 값이 달라 shared 규칙 표를 재사용하면 틀린다. 약병 전용 규칙이다 |
| 회귀 테스트 배치 | §3.9 "지점 전환 — 지점마다 활성 기술이 결과를 바꾸는 테스트 1개" | 새 테스트는 `<module>.selfBuff.test.ts` 새 파일에 두고 기존 테스트 파일은 `git diff --exit-code`로 무변경을 확인한다 | "버프 없음 = 기존 값 동일"을 기존 테스트가 바이트 단위로 그대로 통과한다는 객관 기준으로 증명한다 |
| Story 분할 | §1.3이 한 토픽 한 PR, 자를 자리로 G2 → G1+G3 → G4 | 11개 Story. 투영(1~6) → 와이어(7) → 명령(8) → 만료(9) → 클라이언트(10) → 문서(11). G4(약병)는 표시 지점과 함께 Story 6에 둔다 | 투영 지점이 많아 묶음별 커밋으로 나눈다. 와이어 앞까지(Story 6)가 스펙의 "G2만 먼저 병합" 단위와 같다. 약병은 몇 줄이고 같은 `now` 경로 지점이라 표시 지점과 함께 둔다 |
| `progress:trained.stats` 타입 | §3.4 표에 "와이어 `stats`(D4)" | `effectiveStatsAt`가 `Character['stats']` 5-튜플을 돌려주게 한다 | `train.ts:137` 주석대로 map/spread는 `number[]`로 넓혀 와이어 스키마(`wireStatsSchema` 5-튜플) 타입을 깬다 |
| `commandRegistryDeps.test.ts` | §3.9에 언급 없음 | `deps.selfBuff` 조립과 만료 루틴 참조 동일성을 단언한다 | D12 "만료 루틴은 같은 참조여야 한다"를 조립 수준에서 고정한다 |
