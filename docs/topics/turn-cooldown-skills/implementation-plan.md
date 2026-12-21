# Implementation Plan: turn-cooldown-skills

## Overview

이 계획은 에픽 #206 "명령 어휘 이식" 직업 스킬 줄의 마지막 토픽 "직업 대기 공유 기술"을 구현하고 이슈 #348을 닫는다. 몬스터 한 마리를 지목하는 원본 기술 네 개 — 혈도봉쇄 `magic_stop`(command7.c:1203-1304)·독살포 `poison_mon`(command7.c:1308-1411)·방혼술 `turn`(magic3.c:155-274)·흡성대법 `absorb`(magic3.c:283-398) — 를 원본 판정 순서·성공률·피해·대기·상태·문구대로 옮긴다. 네 기술은 원본 대기 슬롯 LT_TURNS 하나를 공유하며(새 `PlayerCombatState.nextTurnAt?`, D8), 대상은 몬스터뿐이다(D1). 기술별 차이(클래스·간격·성공률 항·결과 갈래·피해 식)는 순수 규칙 모듈 `combat/turnCooldownSkill.ts` 하나에 모으고, 해제·재조립·거부·되쓰기·몬스터 사망 경로는 근접 공격 기술(PR #339)의 `meleeSkillExecCommon.ts`·`strikeCreature`를 행위 불변으로 일반화해 재사용한다(D14). 와이어는 `skill:turnCooldown` 명령 1개, `skill:turnCooldownResult`·`skill:turnCooldownObserved` 이벤트 2개, `world:unveiled.cause`의 `'turnCooldown'`을 더하고 `PROTOCOL_VERSION`을 merge-base develop 값(BASE_V) + 1로 한 번 올린다(D15). 순서는 다음과 같다.

1. 서버 순수 규칙(규칙표·성공률·굴림 순서·결과 보고)과 거부 문구·MPOISN 비트.
2. shared 명령·이벤트 스키마(데이터만, union 미등록).
3. union 등록·프로토콜 번호·투명 해제 원인과, 컴파일러가 강제하는 클라이언트 망라 표 행.
4. 실행 공통 단계 일반화(D14)와 LT_TURNS 슬롯(D8).
5. 서버 핸들러(사전·실행 단계)와 이벤트 빌더, `quitGate.ts` 주석.
6. 라우터·deps 등록과 실소켓 통합 테스트.
7. 클라이언트 입력 해석(SOV).
8. 클라이언트 결과 문구.
9. 기준 문서.

Story 순서의 근거:
- 순수 규칙(Story 1)을 가장 먼저 두어 원본 식·굴림 순서를 와이어·핸들러와 무관하게 고정한다. server `TURN_COOLDOWN_SKILLS`가 Story 2의 shared enum 동일성 테스트의 한쪽 출처가 된다.
- 스키마 데이터(Story 2)를 union 등록(Story 3)과 나눠 공유 파일(`commands.ts`·`events.ts`·`version.ts`) hunk를 작게 한다(post-office-mail 선례). union 등록은 `Record<ServerEvent['type'], …>`·`Record<UnveilCause, …>`인 클라이언트 표(`errorLifetime.ts`·`combatLogFilter.ts`·`describeEvent.ts` `UNVEIL_TEXT`)를 컴파일러가 강제하므로 같은 커밋에 둔다.
- 핸들러의 명령 타입 `Extract<ClientCommand, { type: 'skill:turnCooldown' }>`과 해제 원인 `'turnCooldown'`이 Story 3 뒤에 존재하므로 공통 단계 일반화(Story 4)·핸들러(Story 5)가 그 뒤에 온다.
- 라우터 등록(Story 6)을 핸들러 뒤에 두어 등록 즉시 실소켓 통합 테스트로 관통을 검증한다. Story 3~5 사이에 서버는 `skill:turnCooldown`을 `unknown_type`으로 답하지만 클라이언트가 아직 보내지 않는다.
- 클라이언트 해석(Story 7)을 문구(Story 8)보다 먼저 둔다. 그 사이 결과 이벤트는 기술 문구 위임이 없어 기본 표시로 간다 — 배포 단위는 PR이라 사용자에게 노출되지 않는다.

## Spec Reference
> Based on: `docs/topics/turn-cooldown-skills/spec.md` (develop `cc01386e`, 결정 D1~D19, Open Questions 없음)

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| melee-attack-skills(#206) 병합 — `meleeSkillExecCommon.ts`·`meleeSkillCreature.ts`·`skill:melee` 와이어·`PROTOCOL_VERSION` 51 | #339 | merged |
| command-aliases(#206) 병합 — `alias:*` 와이어(v50) | #337 | merged |

- **병행 토픽**: post-office-mail(#37 3a, 구현 중, 52 예정)과 command-line-core-verbs(#342, 스펙 확정)는 공유 파일의 서로 다른 자리에 항목만 더한다(스펙 §3.7). 이 토픽의 자리:
  - `protocol/commands.ts`: `meleeSkillCommandSchema,` 줄 바로 뒤 union 1줄, line 14 import 줄 바로 뒤 별도 import 1줄(기존 import 줄을 바꾸지 않는다). post-office-mail은 union 마지막 항목 뒤.
  - `protocol/events.ts`: `skillEvents.meleeSkillObservedEventSchema,` 줄 바로 뒤 2줄, `unveilCauseSchema`의 `'skill',` 줄 바로 뒤 주석 1줄 + 값 1줄. post-office-mail은 union 마지막 항목 뒤.
  - `protocol/index.ts`: 기존 `./skillCommands.js`·`./skillEvents.js` export 블록 안에 이름 추가. post-office-mail은 파일 끝.
  - `ws/router.ts`: import는 `createMeleeSkillHandler` import 줄 바로 뒤, deps 필드는 `readonly meleeSkill?: AttackHandlerDeps` 줄 바로 뒤, 등록 블록은 `if (deps?.meleeSkill !== undefined) { … }` 블록 바로 뒤. post-office-mail은 `save` 블록 뒤.
  - `ws/commandRegistryDeps.ts`: `meleeSkill: wiring.attackDeps,` 줄 바로 뒤 1줄. post-office-mail은 `save:` 뒤.
  - `commandLine/interpretCommandLine.ts`: import는 `interpretMeleeSkillCommand` import 줄 바로 뒤, `HANDLERS`의 `['meditate', …]` 행 바로 뒤(`['backstab', …]` 앞) 4행. post-office-mail은 `['ignore', …]` 뒤, command-line-core-verbs는 `['kick', …]` 뒤.
  - `transport/errorLifetime.ts`·`components/combatLogFilter.ts`: `skill:meleeResult`·`skill:meleeObserved` 행 바로 뒤. post-office-mail은 표 마지막 행 뒤.
  - `components/describeEvent.ts`: `UNVEIL_TEXT`의 `skill` 항목 바로 뒤(표 끝) 1항목.
- **프로토콜 번호(D15)**: `PROTOCOL_VERSION` = BASE_V + 1. 완료 기준은 숫자를 직접 쓰지 않고 공통 지침의 계산식으로 대조한다. post-office-mail이 먼저 병합되면 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 고칠 곳: `version.ts`·`version.test.ts`·`index.test.ts`·`docs/specs/transport-protocol.md`·`docs/specs/class-skills.md`, 그리고 `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol`가 찾는 단언.
- 이 계획의 줄 번호·줄 수는 develop `cc01386e`(코드는 `c2f310c6`과 같다) 기준이다. 각 Task 첫 단계에서 `grep -nE`로 위치를 다시 찾는다.

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: shared를 바꾼 Story에서는 server·client 테스트·타입 검사 전에 `pnpm --filter shared build`를 실행한다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다.
- **입력 예시는 SOV**: 마지막 단어가 동사다 — `해골 방혼술`, `해골 2 흡성대법`, `고블린 혈도봉쇄`, `방혼술`(인자 없음).
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`·`-rnE`·`-cE`로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다(`--include='*.ts'`, `-- '*.test.ts'`). 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **기준 커밋**: `BASE=$(git merge-base origin/develop HEAD)`. develop을 병합하면 다시 계산한다.
- **프로토콜 번호 대조**:
  ```bash
  BASE_V=$(git show "$BASE":packages/shared/src/protocol/version.ts | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+$')
  CUR_V=$(grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts | grep -oE '[0-9]+$')
  ```
  Story 1·2는 `test "$CUR_V" -eq "$BASE_V"`, Story 3 이후는 `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다.
- **동결 파일 diff 0** (D13, 스펙 §3.6): 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/plugin.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/handlers/attack.ts packages/server/src/ws/handlers/attackPlayer.ts packages/server/src/combat/initiateAttack.ts packages/server/src/combat/resolveAttack.ts packages/server/src/combat/pvp.ts packages/server/src/combat/combatTick.ts packages/server/src/magic/castDebuff.ts packages/server/src/magic/debuffEffects.ts packages/server/src/combat/meleeSkill.ts packages/server/src/combat/meleeSkillRules.ts packages/server/src/ws/handlers/meleeSkill.ts packages/server/src/ws/handlers/meleeSkillPlayer.ts packages/server/src/ws/handlers/meleeSkillEvents.ts packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/interpretMeleeSkillCommand.ts packages/client/src/components/describeMeleeSkillEvent.ts legacy/muhan data/world packages/port
  ```
- **공유 파일은 항목 추가만**: 각 Story 끝에서 다음 명령이 0을 출력한다(지운·바꾼 줄 없음). `meleeSkillExecCommon.ts`·`meleeSkillCreature.ts`·`version.ts`·`quitGate.ts`·`docs/` 파일은 이 검사에서 뺀다(각 Story 기준으로 따로 본다).
  ```bash
  git diff -U0 "$BASE" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/shared/src/protocol/skillCommands.ts packages/shared/src/protocol/skillEvents.ts packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/world/hexFlags.ts packages/server/src/combat/playerState.ts packages/server/src/combat/assemblePlayerCombatState.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/components/describeSkillEvent.ts packages/client/src/components/describeEvent.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts | grep -cE '^-[^-]'
  ```
  (`combatLogFilter.ts`·`errorLifetime.ts` 머리 주석의 이벤트 나열 줄에 이름을 덧붙이려면 기존 줄을 바꾸지 말고 새 주석 줄을 더한다.)
- **D14 행위 불변**: 근접 기술 기존 테스트는 수정 없이 통과한다. 모든 Story 끝에서 다음이 exit 0이다.
  ```bash
  pnpm --filter server exec vitest run src/combat/meleeSkill src/ws/handlers/meleeSkill src/ws/meleeSkill src/ws/router.meleeSkill
  git diff --exit-code --name-only "$BASE" -- 'packages/server/src/**/meleeSkill*.test.ts' 'packages/server/src/**/meleeSkill*.testutil.ts' 'packages/server/src/ws/router.meleeSkill.test.ts'
  ```
- **상한 근접 파일 줄 수** (스펙 §3.1·§3.7): T1.1에서 다음 명령의 값을 파일별 기준값 B로 Story 1 보고서에 적는다.
  ```bash
  wc -l packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/shared/src/protocol/version.ts packages/shared/src/protocol/skillCommands.ts packages/shared/src/protocol/skillEvents.ts packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/handlers/meleeSkillExecCommon.ts packages/server/src/ws/handlers/meleeSkillCreature.ts packages/server/src/combat/playerState.ts packages/server/src/combat/assemblePlayerCombatState.ts packages/server/src/world/hexFlags.ts packages/server/src/world/quitGate.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/components/describeSkillEvent.ts packages/client/src/components/describeEvent.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts docs/specs/class-skills.md docs/specs/combat.md docs/specs/transport-protocol.md docs/glossary.md
  ```
  - 모든 Story 끝에서: `commands.ts` ≤ B + 2, `events.ts` ≤ B + 4, `protocol/index.ts` ≤ B + 6, `version.ts` ≤ B + 5, `skillCommands.ts` ≤ B + 19, `skillEvents.ts` ≤ 150, `router.ts` ≤ B + 5, `commandRegistryDeps.ts` ≤ B + 1, `meleeSkillExecCommon.ts` ≤ B + 15, `meleeSkillCreature.ts` ≤ B + 3, `playerState.ts` ≤ B + 7, `assemblePlayerCombatState.ts` ≤ B + 3, `hexFlags.ts` ≤ B + 2, `quitGate.ts` ≤ B + 3, `interpretCommandLine.ts` ≤ B + 5, `describeSkillEvent.ts` ≤ B + 5, `describeEvent.ts` ≤ B + 4, `errorLifetime.ts` ≤ B + 3, `combatLogFilter.ts` ≤ B + 3, `class-skills.md` < 600, `combat.md` ≤ B + 3, `transport-protocol.md` ≤ B + 3, `glossary.md` ≤ B + 3.
  - 이 토픽이 바꾸는 모든 파일은 800줄 미만이다(이미 800을 넘은 `combat.md`·`transport-protocol.md`는 위 증분 상한만 적용).
  - **새 파일은 테스트·testutil 포함 각각 400줄 미만**이다(PR #339 리뷰 LOW 1). 새 구현 파일은 스펙 §3.1 상한을 따른다 — `turnCooldownSkill.ts` < 250, `turnCooldownSkillText.ts` < 100, `ws/handlers/turnCooldownSkill.ts` < 350, `turnCooldownSkillEvents.ts` < 100, `interpretTurnCooldownSkillCommand.ts` < 70, `describeTurnCooldownSkillEvent.ts` < 250. 테스트가 400줄에 가까워지면 기술별 파일로 나눈다.
  - 새 파일 점검: `git diff --name-only --diff-filter=A "$BASE" | xargs wc -l`의 각 값이 400 미만이다.
  - Story 보고서마다 바뀐 파일의 값을 적는다. develop을 병합해 B가 바뀌면 병합 직후 값을 새 B로 적는다.
- **기존 테스트 파일 원칙**: 기존 테스트 파일은 그 Story의 "허용 목록"에 적힌 파일만, 적힌 사유로만 바꾼다. 커밋 직전 `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 그 Story 허용 목록의 부분집합이다(허용 목록이 없으면 출력이 없다). 허용 목록 안 파일은 Story 보고서에 `파일 | 바꾼 줄 수 | 사유` 표로 남긴다. 기존 `*.testutil.ts`는 바꾸지 않고 import만 한다.
- **원본 대조 표 테스트**: 원문 문구·판정 순서·식을 단언하는 표 테스트는 행마다 원본 위치(`// command7.c:<줄>`·`// magic3.c:<줄>` 주석 또는 `line: 'command7.c:1259'` 열)를 두고 기대값을 리터럴로 적는다(구현 상수를 import해 기대값을 만들지 않는다). 원문은 다음 출력에서 옮기고, 쓴 구간을 해당 Story 보고서에 붙인다.
  ```bash
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command7.c | sed -n '1203,1411p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/magic3.c | sed -n '155,398p'
  ```
- **커밋 메시지**: 본문 끝에 `Refs #206`을 둔다. 마지막 Story는 `Closes #348`을 더한다. #206은 에픽이므로 `Closes`를 쓰지 않는다.

## Story List

### [x] Story 1: 서버 순수 판정 규칙·거부 문구·MPOISN 비트
- **Type**: tdd
- **Goal**: `combat/turnCooldownSkill.ts`에 네 기술의 규칙표·성공률·굴림 순서·결과 보고를, `combat/turnCooldownSkillText.ts`에 서버 거부 문구를, `hexFlags.ts`에 `MPOISN`을 두어 원본 식과 굴림 순서를 와이어와 무관하게 고정한다(G1·G3, D3·D4·D5·D6·D7·D10).
- **Tasks**:
  - [x] T1.1 — Record line baselines, BASE_V, and the parallel-topic overlap table
    - 공통 지침의 `wc -l` 결과(B)와 `BASE_V`를 Story 1 보고서에 적는다.
    - 병행 토픽 대조: `ls docs/topics`와 `git worktree list`로 진행 중 토픽을 찾고, 각 계획·스펙의 동결(diff 0) 목록에 이 토픽이 바꾸는 파일(공통 지침 줄 수 목록 + 새 파일 경로)이 있는지 `파일 | 토픽 | 그쪽 처리 | 이 토픽 처리` 표로 적는다. 스펙 §3.7 표 밖의 겹침이 있으면 멈추고 알린다.
    - 공통 지침의 iconv 출력에서 네 함수의 문구·식 줄을 확정해 보고서에 붙인다. 특히 (a) 흡성대법 피해 식 `(레벨+73)/4`의 레벨 주체(magic3.c:376 부근), (b) 독살포·혈도봉쇄 처치 갈래가 지속 굴림(:1291-1301·:1398-1408) 전에 `return`하는지를 확인해 보고서에 적는다.
  - [x] T1.2 — Write failing rule-table and chance tests with oracle line refs
    - 새 `combat/turnCooldownSkill.test.ts`(< 400):
      - 규칙표: `TURN_COOLDOWN_SKILLS`가 `['magic_stop', 'poison_mon', 'turn', 'absorb']`, 간격 20·15·30·30(`command7.c:1251`·`:1358`, `magic3.c:221`·`:342` — 정확한 줄은 T1.1 출력), `requiresUndead`는 `turn`만 true.
      - `canUseTurnCooldownSkill`: 혈도봉쇄 포졸(7)만, 독살포 자객(1)만, 방혼술 불제자(3)·무사(6), 흡성대법 도술사(5), 네 기술 모두 무적(9)·초인(10)·DM(12) 통과, 그 밖의 클래스 거부.
      - `turnCooldownChance` 표(행마다 원본 줄): 혈도봉쇄·독살포 `Δc*20 + bonus[민첩]*6`, 방혼술 `Δc*20 + bonus[신앙심]*5 + (무사 15, 그 외 25)` — `class >= INVINCIBLE`이면 25, 흡성대법 `Δc*20 + bonus[지식]*5`. `c(x) = trunc((level+3)/4)`.
      - 경계: 상한 80(계산값 79·80·81·200 → 79·80·80·80), 하한 없음(레벨 차가 큰 대상에서 음수 그대로 반환).
      - 유효 능력치: 입력이 전투상태의 `dexterity`·`piety`·`effectiveIntelligence`를 쓴다 — 같은 기본 능력치에 가산값만 다른 두 입력의 결과가 다르다(신원법·참선·활보법 반영, D4).
  - [x] T1.3 — Write failing roll-order tests for magic_stop and poison_mon
    - 새 `combat/turnCooldownSkill.rolls.test.ts`(< 400). 스크립트 rng(호출마다 `(min, max)`를 기록하고 정해진 값을 돌려준다)로 소비 개수·순서·범위를 단언한다.
      - 혈도봉쇄: 실패(`1d100 > chance`) → `resisted`, 굴림 1개 `(1,100)`. 성공·급소 실패 → `applied`, 굴림 `(1,100)`·`(25,100)`·`(1,6)`·`(1,6)`. 성공·급소(`mrand(25,100) <= chance`) → `damaged`, `damage = { amount: trunc(hp/2), ledger: min(hp, trunc(hp/2)) }`, hp 1 → amount 0. chance 24 이하면 급소 굴림이 25 이상이라 급소가 나지 않는다(경계 24/25). 처치 불가(hp ≥ 1이면 amount < hp).
      - 독살포: 실패 1개. 성공 → `poison: true`, 피해 굴림 `(10,100)`, 피해 갈래 `damage.amount = trunc(hpmax/3)`(hpmax 2 → 0), `ledger = min(hp(차감 전), amount)`(D6 — 원본 차감 뒤 식과 다른 값을 내는 입력 1행 포함, 행 주석에 "D6 정정"), `amount >= hp`면 처치 가능한 값. 지속 굴림 `(1,6)`×2 소비는 T1.1 확인 결과(처치 갈래 `return` 여부)를 따른다.
      - 공통: 대상 `hpcur < 1`이면 굴림 0개, `resisted`(D10).
      - 지속 굴림 값은 결과에 싣지 않는다(D5) — 결과 객체 키에 `dur`가 없다.
  - [x] T1.4 — Write failing roll-order tests for turn and absorb
    - 새 `combat/turnCooldownSkill.spellRolls.test.ts`(< 400):
      - 방혼술: 실패 1개 `(1,100)`. 성공 → 두 번째 `(1,100)`. `> 90 − bonus[신앙심]`이면 `destroyed`, `damage = { amount: hpcur, ledger: hpcur }`(D6). 경계: 신앙심 보너스 0에서 90 → 피해, 91 → 소멸. 아니면 `damaged`, `amount = max(1, trunc(hp/2))`(hp 1 → 1), `ledger = min(hp, amount)`.
      - 흡성대법: 굴림 1개뿐. 실패 → `resisted`. 성공·대상 MUNDED → `backlash`, `damage` 없음, `drainSelfMp: true`. 성공·비언데드 → `damaged`, `amount = trunc((레벨+73)/4)*10`(레벨 1 → 180, T1.1에서 확정한 주체), `ledger = min(hp, amount)`, `selfHpGain = max(1, amount)`(상한 없음 — 결과에 최대치 클램프 필드가 없다, D7).
  - [x] T1.5 — Write failing fast-check properties for resolveTurnCooldownSkill
    - 새 `combat/turnCooldownSkill.property.test.ts`(< 400), 임의 기술·클래스·레벨·능력치·대상 hp/hpmax/MUNDED·rng 값:
      - `turnCooldownChance ≤ 80`.
      - `damage.ledger ∈ [0, 차감 전 hpcur]`.
      - 혈도봉쇄는 hp ≥ 1이면 `damage.amount < hpcur`(처치하지 않음).
      - 방혼술 `damaged`면 `amount ≥ 1`.
      - `outcome`이 기술별 허용 집합 안: 혈도봉쇄·독살포 {resisted, applied, damaged}, 방혼술 {resisted, damaged, destroyed}, 흡성대법 {resisted, damaged, backlash}.
      - `damage.amount > 0 ⇒ outcome ∈ {damaged, destroyed}`, `destroyed ⇒ amount = ledger = hpcur`.
  - [x] T1.6 — Implement turnCooldownSkill.ts rules, chance, and resolver
    - 공개 API: `TURN_COOLDOWN_SKILLS`(as const)·`type TurnCooldownSkill`·`TURN_COOLDOWN_SKILL_RULES: Readonly<Record<TurnCooldownSkill, { classes: readonly number[]; interval: number; requiresUndead: boolean }>>`·`canUseTurnCooldownSkill(skill, cls)`(허용 클래스 또는 `cls >= INVINCIBLE`)·`turnCooldownChance(skill, attacker, targetLevel)`·`type TurnCooldownOutcome`·`interface TurnCooldownResolution { outcome; damage?: { amount; ledger }; selfHpGain?; drainSelfMp?: true; poison?: true }`·`resolveTurnCooldownSkill(rng: CombatRng, input)`.
    - `circleLevel`(combat/meleeSkill.ts, 같은 식)·`dice`(combat/dice.ts)·`bonusOf`(shared)·클래스 상수(combat/constants.ts `ASSASSIN`·`CLERIC`·`MAGE`·`PALADIN`·`RANGER`·`INVINCIBLE`)를 import한다. 동결 파일은 import만 하고 바꾸지 않는다.
    - 머리 주석에 원본 위치 표(스펙 §1.1.1 요약)와 pure-report 원칙(`debuffEffects` 선례 — 부작용 없이 보고만)을 적는다.
  - [x] T1.7 — Implement server reject texts and the MPOISN flag constant
    - 새 `combat/turnCooldownSkillText.ts`(< 100): `TURN_COOLDOWN_SKILL_TEXT: Readonly<Record<TurnCooldownSkill, { classOnly: string; noCreature: string; notUndead?: string; unkillable: (male: boolean) => string }>>`. 항목 위에 `// command7.c:<줄>`·`// magic3.c:<줄>` 주석. 문구는 스펙 §1.1.1 표 그대로("포졸만이 혈도봉쇄를 사용할수 있습니다.", "자객만이 가능합니다.", "불제자와 무사만이 방혼술을 사용할수 있습니다.", "도술사만이 흡성대법을 사용할수 있습니다.", "그런 괴물은 존재하지 않습니다.", "죽은 괴물에게만 사용가능합니다.", MUNKIL 그/그녀 문구 넷).
    - `world/hexFlags.ts`에 `MPOISN = 16`(주석 `mtype.h:427`, 몬스터 비트 — 같은 번호의 PPOISN은 사람 비트) 추가.
    - 새 `combat/turnCooldownSkillText.test.ts`(< 400): 기술별 문구 리터럴 표(행마다 원본 줄), `unkillable(true)`는 "그", `unkillable(false)`는 "그녀", `MPOISN === 16`.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/combat/turnCooldownSkill` 가 exit 0이고 T1.2~T1.5·T1.7의 새 케이스가 통과한다
  - [x] 원본 줄 표 — `grep -cE "(command7|magic3)\.c:[0-9]+" packages/server/src/combat/turnCooldownSkill.test.ts packages/server/src/combat/turnCooldownSkill.rolls.test.ts packages/server/src/combat/turnCooldownSkill.spellRolls.test.ts packages/server/src/combat/turnCooldownSkillText.test.ts`의 합이 30 이상이다
  - [x] 경계 — 성공률 79/80/81, 혈도봉쇄 급소 chance 24/25, 방혼술 소멸 90/91, hp 1(혈도봉쇄 0·방혼술 1), hpmax 2(독살포 0), 흡성대법 레벨 1 → 180 케이스가 있다(Story 보고서에 케이스 이름 목록)
  - [x] 굴림 순서·개수 — 기술·갈래별 소비 개수(혈도봉쇄·독살포 실패 1, 성공 4 또는 T1.1 확인 결과, 방혼술 실패 1·성공 2, 흡성대법 1, 대상 hp < 1은 0)를 단언하는 케이스가 있다
  - [x] D6 독살포 원장 정정 행 — `grep -nE "D6" packages/server/src/combat/turnCooldownSkill.rolls.test.ts`가 1줄 이상이다
  - [x] D7 흡성대법 반동 MP 0·회복 상한 없음 케이스가 `turnCooldownSkill.spellRolls.test.ts`에 있다
  - [x] property — `grep -cE "fc\.(assert|property)" packages/server/src/combat/turnCooldownSkill.property.test.ts`가 6 이상이다
  - [x] `grep -nE "MPOISN = 16" packages/server/src/world/hexFlags.ts`가 1줄이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 줄 수 — `hexFlags.ts` ≤ B + 2, 새 파일 각각 400줄 미만(`turnCooldownSkill.ts` < 250, `turnCooldownSkillText.ts` < 100)
  - [x] Story 1 보고서에 B·`BASE_V`·병행 토픽 대조 표·iconv 확인 결과(흡성대법 레벨 주체, 처치 갈래 `return` 여부)가 있다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
  - [x] 공통 지침의 D14 행위 불변 명령이 exit 0이다
- **Done**: c08a50c2123afbf7ec11155d84de9813bb818f09
- **Commit**: `feat(server): 대기 공유 기술 네 종의 순수 판정 규칙을 더한다`
  ```
  혈도봉쇄·독살포·방혼술·흡성대법의 허용 클래스·간격·성공률·굴림 순서·
  결과 갈래·피해·원장을 순수 규칙 모듈로 옮기고, 서버 거부 문구와 몬스터
  MPOISN 비트를 더한다. 원본 줄 번호 표 테스트와 property로 고정한다.

  Refs #206
  ```

### [x] Story 2: shared 대기 공유 기술 명령·이벤트 스키마
- **Type**: tdd
- **Goal**: `skillCommands.ts`에 `turnCooldownSkillSchema`·`turnCooldownSkillCommandSchema`를, `skillEvents.ts`에 결과·관찰 이벤트 스키마와 기술별 `outcome` refine을 데이터로 두고 배럴에서 내보낸다. union과 프로토콜 번호는 바뀌지 않는다(G2, D2, 스펙 §3.2).
- **Tasks**:
  - [x] T2.1 — Write failing wire schema tests for the turn-cooldown command and events
    - 새 `packages/shared/src/protocol/turnCooldownSkillWire.test.ts`(< 400, 스키마는 `./index.js`에서 import해 배럴 export를 함께 확인):
      - 명령: `{ type: 'skill:turnCooldown', skill, target: '해골' }` 네 기술 통과, `ordinal` 범위(`targetOrdinalPayloadSchema`와 같은 경계 — 기존 `meleeSkillWire.test.ts`의 서수 경계값과 같은 값), 모르는 키·`instanceId` 거부(strict), `target` 누락 거부, 모르는 `skill` 거부, `id` 선택.
      - 결과·관찰 이벤트: 스펙 §3.2 허용 표의 칸마다 통과(혈도봉쇄·독살포 resisted/applied/damaged, 방혼술 resisted/damaged/destroyed, 흡성대법 resisted/damaged/backlash), 도달 불가 칸 거부(예: 혈도봉쇄 `destroyed`, 방혼술 `applied`, 흡성대법 `destroyed`).
      - 일관성 refine: `damage > 0`이면 `outcome === 'damaged'`(방혼술 `destroyed`에 `damage: 5` 거부, D6), `died: true`는 `damaged`·`destroyed`만, `destroyed`면 `died: true` 필수, `damage` 음수·실수 거부, `damaged`에 `damage: 0` 통과(혈도봉쇄 hp 1).
      - 관찰자 `actor.name`에 금지 문자(`'a\u200Db'`) 거부(`actorSchema`), 두 이벤트 모두 `correlationId` 키 거부, 관찰 이벤트에 대명사 필드(`actorMale`) 거부.
    - 새 `packages/server/src/combat/turnCooldownSkill.wire.test.ts`(< 400): `turnCooldownSkillSchema.options`가 server `TURN_COOLDOWN_SKILLS`와 같은 배열, `turnCooldownOutcomeSchema.options`가 server `TurnCooldownOutcome` 값 집합과 같다(근접 기술 `meleeSkill.wire.test.ts` 선례).
  - [x] T2.2 — Implement turn-cooldown schemas in skillCommands.ts and skillEvents.ts
    - `skillCommands.ts` 파일 끝(기존 줄 뒤)에 `turnCooldownSkillSchema = z.enum(['magic_stop', 'poison_mon', 'turn', 'absorb'])`와 `turnCooldownSkillCommandSchema`(`type: z.literal('skill:turnCooldown')`, `...targetOrdinalPayloadSchema.shape`, `id: z.string().optional()`), 머리 주석 대신 각 스키마 위 문서 주석(원본 `command7.c magic_stop·poison_mon`, `magic3.c turn·absorb`, D2·D12).
    - `skillEvents.ts` 파일 끝에 `turnCooldownOutcomeSchema`, 기술별 허용 집합 표, 몬스터 대상 `{ instanceId, name }` strict 스키마, `turnCooldownSkillResultEventSchema`·`turnCooldownSkillObservedEventSchema`(`.refine` 3종: 허용 집합·`damage > 0 ⇒ damaged`·`died` 일관성). 파일 import 줄은 `meleeSkillSchema` import 줄을 바꾸지 않고 별도 import 줄로 더한다.
  - [x] T2.3 — Export turn-cooldown schemas from the protocol barrel
    - `protocol/index.ts`의 기존 `./skillCommands.js` 블록 안 `meleeSkillCommandSchema,` 뒤에 `turnCooldownSkillSchema,`·`turnCooldownSkillCommandSchema,`, `./skillEvents.js` 블록 안 `meleeSkillObservedEventSchema,` 뒤에 `turnCooldownOutcomeSchema,`·`turnCooldownSkillResultEventSchema,`·`turnCooldownSkillObservedEventSchema,`. `commands.ts`·`events.ts`·`version.ts`는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter shared test`와 `pnpm --filter server exec vitest run src/combat/turnCooldownSkill.wire.test.ts`가 exit 0이고 T2.1의 새 케이스가 통과한다
  - [x] 허용 표 — `turnCooldownSkillWire.test.ts`에 스펙 §3.2 허용 표의 통과 칸 12개와 도달 불가 칸 거부가 기술마다 1개 이상 있다(Story 보고서에 케이스 목록)
  - [x] `grep -cE "turnCooldown" packages/shared/src/protocol/index.ts`가 5 이상이다
  - [x] union 미등록 — `grep -nE "turnCooldown" packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts`가 exit 1이고 출력이 없다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter client type-check`·`pnpm --filter shared lint`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 줄 수 — `skillCommands.ts` ≤ B + 19, `skillEvents.ts` ≤ 150, `protocol/index.ts` ≤ B + 6, 새 파일 각각 400줄 미만
  - [x] 공통 지침의 공유 파일 항목 추가 검사가 0을 출력한다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
  - [x] 공통 지침의 D14 행위 불변 명령이 exit 0이다
- **Done**: 73d83e97ea60469362747c70ec2beb8b8ce6ed23
- **Commit**: `feat(shared): 대기 공유 기술 명령·이벤트 스키마를 더한다`
  ```
  skill:turnCooldown 명령과 skill:turnCooldownResult·skill:turnCooldownObserved
  이벤트 스키마를 더한다. 결과 갈래 outcome은 기술별 허용 집합과 피해·처치
  일관성을 refine으로 고정한다. 와이어 union 등록은 아직 하지 않는다.

  Refs #206
  ```

### [x] Story 3: 와이어 등록·프로토콜 번호·투명 해제 원인과 클라이언트 망라 표
- **Type**: tdd
- **Goal**: 명령·이벤트를 판별 union에 등록하고 `unveilCauseSchema`에 `'turnCooldown'`을 더하며 `PROTOCOL_VERSION`을 BASE_V + 1로 올리고, 컴파일러가 강제하는 클라이언트 표(`errorLifetime`·`combatLogFilter`·`UNVEIL_TEXT`) 행을 같은 커밋에 둔다(G2, D11·D15).
- **Tasks**:
  - [x] T3.1 — Write failing union and unveil-cause tests
    - 새 `packages/shared/src/protocol/turnCooldownSkillUnion.test.ts`(< 400): `clientCommandSchema`가 `skill:turnCooldown`을 파싱, `serverEventSchema`가 두 이벤트를 파싱, `world:unveiled{cause:'turnCooldown'}` 통과.
    - 새 `packages/client/src/components/describeEvent.unveiledTurnCooldown.test.ts`(< 400): `world:unveiled{cause:'turnCooldown'}` 본인 → "당신의 모습이 나타나기 시작합니다.", 관찰자 → "`<나>`의 모습이 보이기 시작합니다."(행 주석 `command7.c:1230-1237`·`magic3.c:195-202` 등 네 함수의 해제 줄, D11).
  - [x] T3.2 — Register the command, events, and unveil cause in the protocol unions
    - `commands.ts`: line 14 import 줄 바로 뒤에 `import { turnCooldownSkillCommandSchema } from './skillCommands.js'`, union의 `meleeSkillCommandSchema,` 줄 바로 뒤에 `turnCooldownSkillCommandSchema,`.
    - `events.ts`: `skillEvents.meleeSkillObservedEventSchema,` 바로 뒤에 `skillEvents.turnCooldownSkillResultEventSchema,`·`skillEvents.turnCooldownSkillObservedEventSchema,`. `unveilCauseSchema`의 `'skill',` 줄 바로 뒤에 주석 1줄(대기 공유 기술 — "나타나기 시작합니다" 문구, turn-cooldown-skills D11) + `'turnCooldown',`.
  - [x] T3.3 — Bump PROTOCOL_VERSION to BASE_V + 1 with a header paragraph
    - `version.ts`: 값 = BASE_V + 1, 머리 주석에 한 문단(직업 대기 공유 기술 와이어 추가, 판별 union variant·열거 확대로 구버전 거부, 번호는 merge-base develop + 1이고 develop이 앞서면 병합 뒤 재번호 — D15).
  - [x] T3.4 — Add client exhaustive-table rows for the new events and cause
    - `transport/errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `'skill:meleeResult': true,` 바로 뒤 `'skill:turnCooldownResult': true,`, `'skill:meleeObserved': false,` 바로 뒤 `'skill:turnCooldownObserved': false,`(결과만 transient 해제, 스펙 §3.1).
    - `components/combatLogFilter.ts` `COMBAT_LOG_TYPES`: `'skill:meleeObserved': true,` 바로 뒤 두 행 `true`(둘 다 전투 로그). 머리 주석 나열이 필요하면 새 주석 줄 1개.
    - `components/describeEvent.ts` `UNVEIL_TEXT`: `skill` 항목 바로 뒤 `turnCooldown: { self: '당신의 모습이 나타나기 시작합니다.', room: (a) => \`${a}의 모습이 보이기 시작합니다.\` }`(4줄 이하).
  - [x] T3.5 — Update allow-listed exhaustive tests for the new version and types
    - 허용 목록의 다섯 파일만 바꾼다(아래 Completion Criteria). `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol`가 찾는 단언을 `BASE_V + 1`로 고친다.
- **허용 목록(기존 테스트 수정)**:
  - `packages/shared/src/protocol/events.buff.test.ts` — `CAUSES`에 `'turnCooldown'`(unveil 원인 망라 7 → 8)
  - `packages/shared/src/protocol/version.test.ts` — `PROTOCOL_VERSION` 단언 BASE_V → BASE_V + 1
  - `packages/shared/src/protocol/index.test.ts` — 같은 단언
  - `packages/client/src/transport/errorLifetime.test.ts` — 망라 목록에 두 이벤트 타입
  - `packages/client/src/components/combatLogFilter.test.ts` — `Record<ServerEvent['type'], boolean>` 기대표 두 행과 표본 이벤트 두 개
- **Completion Criteria**:
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter shared test`·`pnpm --filter client test`가 exit 0이고 T3.1의 새 케이스가 통과한다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol`가 exit 1이고 출력이 없다
  - [x] `grep -cE "'turnCooldown'" packages/shared/src/protocol/events.ts`가 1이다
  - [x] `grep -cE "turnCooldownSkill(Command|ResultEvent|ObservedEvent)Schema" packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts`의 합이 4(commands 2·events 2)이다
  - [x] 기존 테스트 파일 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 위 허용 목록 다섯 파일의 부분집합이고, Story 보고서에 `파일 | 바꾼 줄 수 | 사유` 표가 있다
  - [x] `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter client type-check`·`pnpm --filter shared lint`·`pnpm --filter client lint`가 exit 0이다
  - [x] 줄 수 — `commands.ts` ≤ B + 2, `events.ts` ≤ B + 4, `version.ts` ≤ B + 5, `describeEvent.ts` ≤ B + 4, `errorLifetime.ts` ≤ B + 3, `combatLogFilter.ts` ≤ B + 3, 새 파일 각각 400줄 미만
  - [x] 공통 지침의 공유 파일 항목 추가 검사가 0을 출력한다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
  - [x] 공통 지침의 D14 행위 불변 명령이 exit 0이다
- **Done**: 42d8723f9101f8a77e254a92e36dfaf041a77560
- **Commit**: `feat(shared): 대기 공유 기술 와이어를 등록하고 프로토콜 번호를 올린다`
  ```
  skill:turnCooldown 명령과 결과·관찰 이벤트를 판별 union에 등록하고
  world:unveiled 원인에 turnCooldown을 더한다. 판별 union variant가 늘어
  구버전이 거부하므로 프로토콜 번호를 기준 develop + 1로 올린다.
  클라이언트 오류 수명·전투 로그 분류·투명 해제 문구 표에 새 값을 더한다.

  Refs #206
  ```

### [x] Story 4: 실행 공통 단계 일반화와 LT_TURNS 대기 슬롯
- **Type**: tdd
- **Goal**: `meleeSkillExecCommon.ts`를 명령 타입 매개변수·해제 원인 인자·`ServerEvent` 결과 타입으로 행위 불변 일반화하고 `strikeCreature`·`CreatureStrike`를 export하며(D14), `PlayerCombatState.nextTurnAt?`와 `toCarry` 조건부 spread를 더한다(D8).
- **Tasks**:
  - [x] T4.1 — Write failing tests for the turnCooldown unveil cause in the common step
    - 새 `ws/handlers/meleeSkillExecCommon.generic.test.ts`(< 400, 기존 `meleeSkillCreature.testutil.ts`를 import만 한다):
      - `releaseSkillInvisibility(deps, attacker, 'turnCooldown')`가 활성 투명이면 `lead`가 `world:unveiled{cause:'turnCooldown'}` 하나이고 `deps.releaseInvisibility`가 `'turnCooldown'`으로 불린다.
      - 원인을 생략하면 지금처럼 `'skill'`이다(기본값 보존).
      - `respondMeleeSkill`이 임의의 `ServerEvent`(예: `skill:turnCooldownResult`)를 결과로 받아 `[...lead, result, character:stats, ...tail]`을 돌려준다.
      - `strikeCreature`가 export되어 `{ succeeded: true, damage: { amount, ledger } }`로 원장·피해·처치(`fireCreatureDeath` 1회)를 수행하고, `damage`가 없으면 false·무동작이다.
  - [x] T4.2 — Write failing tests for nextTurnAt carry across reassembly
    - 새 `combat/assemblePlayerCombatState.turn.test.ts`(< 400): `nextTurnAt`이 있는 상태의 `toCarry` 결과에 `nextTurnAt`이 있고 재조립 상태에 이어진다, 없는 상태의 `toCarry` 결과에는 `nextTurnAt` 키가 없다(`'nextTurnAt' in carry`가 false), `nextKickAt`·`nextAttackAt`과 서로 독립이다.
  - [x] T4.3 — Generalize meleeSkillExecCommon with a command type parameter and cause
    - `PreparedMeleeSkill<C = MeleeSkillCommand>`·`MeleeSkillAttacker<C = …>`·`RegisteredSkillAttacker<C = …>`·`startMeleeSkill`·`registerSkillState`·`adopt`·`releaseSkillStealth`·`releaseSkillInvisibility`·`rejectMeleeSkill`·`respondMeleeSkill`에 `C extends { readonly id?: string }` 형태의 타입 매개변수를 두고 기본값을 `MeleeSkillCommand`로 한다.
    - `releaseSkillInvisibility(deps, attacker, cause: UnveilCause = 'skill')` — `deps.releaseInvisibility(id, cause)`·`unveiledLead(…, cause, …)`.
    - `respondMeleeSkill`의 `result` 타입을 `ServerEvent`로 바꾸고 `MeleeResultEvent` import가 쓰이지 않으면 지운다.
    - 함수 본문 흐름은 바꾸지 않는다. 머리 주석에 일반화 한 문장(turn-cooldown-skills D14).
  - [x] T4.4 — Export strikeCreature and CreatureStrike with a generic attacker
    - `meleeSkillCreature.ts`: `interface CreatureStrike` → `export interface`, `function strikeCreature(…attacker: RegisteredSkillAttacker…)` → `export function strikeCreature<C extends { readonly id?: string }>(…attacker: RegisteredSkillAttacker<C>…)`. 본문 무변경, 증분 ≤ 3줄.
  - [x] T4.5 — Add the optional nextTurnAt slot and its conditional carry
    - `combat/playerState.ts`: `nextKickAt?` 바로 뒤에 `nextTurnAt?: number` + 문서 주석(LT_TURNS `mtype.h:176`, 네 기술 공유 20/15/30/30초, 부재 = 0, 저장하지 않음 — D8).
    - `combat/assemblePlayerCombatState.ts`: `CombatStateCarry` Pick의 `| 'nextKickAt'` 바로 뒤 `| 'nextTurnAt'`, `toCarry`의 `nextKickAt` spread 줄 바로 뒤 `...(state.nextTurnAt !== undefined && { nextTurnAt: state.nextTurnAt }),`.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/meleeSkillExecCommon.generic.test.ts src/combat/assemblePlayerCombatState.turn.test.ts`가 exit 0이고 T4.1·T4.2의 새 케이스가 통과한다
  - [x] D14 행위 불변 — 공통 지침의 D14 명령(근접 기술 테스트 실행 exit 0, 근접 기술 테스트·testutil diff 0)이 통과한다
  - [x] `pnpm --filter server test`가 exit 0이다(`PlayerCombatState` 리터럴을 쓰는 기존 테스트가 수정 없이 통과)
  - [x] `grep -nE "^export (function strikeCreature|interface CreatureStrike)" packages/server/src/ws/handlers/meleeSkillCreature.ts`가 2줄이다
  - [x] `grep -nE "cause: UnveilCause = 'skill'" packages/server/src/ws/handlers/meleeSkillExecCommon.ts`가 1줄이다
  - [x] `grep -cE "nextTurnAt" packages/server/src/combat/assemblePlayerCombatState.ts`가 2 이상이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 줄 수 — `meleeSkillExecCommon.ts` ≤ B + 15, `meleeSkillCreature.ts` ≤ B + 3, `playerState.ts` ≤ B + 7, `assemblePlayerCombatState.ts` ≤ B + 3, 새 파일 각각 400줄 미만
  - [x] 공통 지침의 공유 파일 항목 추가 검사가 0을 출력한다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: 6176ca7ebaf8102bf3d3fe640b62e71bee35885f
- **Commit**: `feat(server): 직업 기술 실행 공통 단계를 일반화하고 LT_TURNS 슬롯을 더한다`
  ```
  직업 기술 실행 공통 단계에 명령 타입 매개변수(기본값 근접 기술)와 투명
  해제 원인 인자(기본값 skill)를 두고 응답 결과 타입을 ServerEvent로 넓힌다.
  몬스터 타격 단계를 내보내 다른 직업 기술이 같은 사망 경로를 쓰게 한다.
  근접 기술 동작은 바뀌지 않는다. 전투상태에 선택 필드 nextTurnAt을 더하고
  재조립 carry로 잇는다(저장하지 않음).

  Refs #206
  ```

### [x] Story 5: 대기 공유 기술 핸들러와 이벤트 빌더
- **Type**: tdd
- **Goal**: `createTurnCooldownSkillHandler(deps: AttackHandlerDeps)`가 스펙 §3.3의 사전 단계(읽기만)와 실행 단계(투명 해제 → 대기 → MUNKIL → 등록·적대 → 대기 소모 → 굴림 → 적용 → 통지 → 응답)를 원본 순서대로 수행하고, 이벤트 빌더가 와이어 `damage`를 D6대로 매핑한다(G1, D1·D3·D5~D11·D17).
- **Tasks**:
  - [x] T5.1 — Add a turn-cooldown handler test harness under 400 lines
    - 새 `ws/handlers/turnCooldownSkill.testutil.ts`(< 400): 기존 `meleeSkillCreature.testutil.ts`·`attack.testutil.ts`를 import해 라이브 캐릭터(클래스·레벨·능력치·hp/mp·투명/은신 flags 지정)·같은 방 몬스터(MUNDED·MUNKIL·MMALES·hp 지정)·관찰자·스크립트 rng·`skill:turnCooldown` 명령 빌더를 만든다. 기존 testutil은 바꾸지 않는다.
  - [x] T5.2 — Write failing pre-stage and ordering tests for the handler
    - 새 `ws/handlers/turnCooldownSkill.test.ts`(< 400). 다층 guard 원칙 — 각 거부 케이스는 앞 단계를 모두 통과하는 입력으로 쓴다.
      - 클래스가 대상보다 먼저(허용되지 않는 클래스 + 없는 대상 → 클래스 문구).
      - 대상: 사람 이름만 맞으면 "그런 괴물은 존재하지 않습니다."(D1), 서수 지정 대상.
      - 방혼술 언데드 검사: 비언데드 → "죽은 괴물에게만 사용가능합니다.", 이 거부에서 투명이 유지된다(사전 단계 = 읽기만, D3).
      - 사전 거부는 `error{rule_rejected}` 하나이고 `id`를 반향, 투명·대기·적대·전투상태 등록 무변화, 관찰자 통지·`character:stats` 없음(D17).
      - 라이브 미등록 → `error{internal}`.
  - [x] T5.3 — Write failing cooldown-sharing and slot tests for the handler
    - 새 `ws/handlers/turnCooldownSkill.flow.test.ts`(< 400):
      - 투명 해제가 대기보다 먼저: 대기 중 + 투명 → `[world:unveiled{cause:'turnCooldown'}, error{please_wait}]`(D11).
      - 대기 공유: 한 기술 직후 다른 세 기술이 남은 초 문구(`castWaitMessage`)로 거부, 첫 사용(미등록)은 대기 없음, 간격 20/15/30/30이 `nextTurnAt = now + 간격`으로 기록(D8).
      - MUNKIL은 대기 뒤: 대기 미소모(`nextTurnAt` 무변화)·적대 미등록·전투상태 미등록, 문구 그/그녀(MMALES).
      - LT_ATTCK: 소모 때 `nextAttackAt = max(기존, now + 1)` — 기존 값이 더 크면 줄이지 않는다(D9).
      - `nextKickAt`·`nextCastAt` 무변화, 은신(PHIDDN) 유지(D11).
      - 재조립 carry: 투명 해제가 재조립해도 소모한 `nextTurnAt`이 이어진다.
  - [x] T5.4 — Write failing outcome and kill tests for the handler
    - 새 `ws/handlers/turnCooldownSkill.outcome.test.ts`(< 400):
      - 독살포 성공 → 대상 flags에 MPOISN(16) 비트, 실패면 없음(D5). 혈도봉쇄 성공 → 대상 flags·타이머 무변화(LT_SPELL 미기록, D5).
      - 흡성대법 흡수 → 본인 hp가 최대치를 넘어 되쓰이고 `character:stats.hpCurrent > hpMax`(D7), 반동 → 본인 mp 0·대상 hp 무변화.
      - 대상 hp < 1 → 굴림·피해·원장·사망 없이 `resisted`, 대기는 소모(D10).
      - 처치(흡성대법·방혼술 소멸·독살포 피해): `fireCreatureDeath` 1회, 기여자 통지, 관찰자 `skill:turnCooldownObserved{died:true}` → `world:room`, 본인 `[…, skill:turnCooldownResult{died:true}, character:stats, world:room]`, 경험치가 재조회 문서에서 읽힌다.
      - 와이어 `damage`: 방혼술 소멸은 `outcome:'destroyed', damage:0`(D6), 혈도봉쇄 급소 hp 1은 `damaged, damage:0`.
      - 수신자별 순서(스펙 §3.2 표): 생존 시 관찰자는 `skill:turnCooldownObserved` 하나.
  - [x] T5.5 — Write failing tests for the turn-cooldown event builders
    - 새 `ws/handlers/turnCooldownSkillEvents.test.ts`(< 400): 빌더 출력이 shared 스키마를 통과, `wireDamage`가 `outcome === 'damaged' ? amount : 0`(소멸 → 0, 반동 → 0, 피해 → amount), 관찰 이벤트에 `actor{characterId, name}`, 대명사 필드 없음.
  - [x] T5.6 — Implement turnCooldownSkillEvents.ts builders with D6 damage mapping
    - 새 `ws/handlers/turnCooldownSkillEvents.ts`(< 100): `buildTurnCooldownResult`·`buildTurnCooldownObserved`·`wireDamage`. `strike.damage?.amount ?? 0`을 그대로 싣지 않는다(D6).
  - [x] T5.7 — Implement createTurnCooldownSkillHandler pre-stage and execution
    - 새 `ws/handlers/turnCooldownSkill.ts`(< 350). `now` 1회, `composeCharacterFlags` 1회. 사전: 라이브 → 방 → `canUseTurnCooldownSkill` → `resolveRoomCreature(room, target, flags, ordinal)` → `requiresUndead`면 MUNDED.
    - 실행: `startMeleeSkill` → `releaseSkillInvisibility(deps, attacker, 'turnCooldown')` → `castWaitMessage(now, combatRegistry.get(id)?.nextTurnAt ?? 0)` → MUNKIL → `registerSkillState` → `registerEnemy` → `nextTurnAt = now + interval` → `nextAttackAt = Math.max(nextAttackAt, now + ATTACK_COOLDOWN_INTERVAL)` → `resolveTurnCooldownSkill(deps.rng, …)`(대상 hp < 1 가드는 규칙 모듈) → `poison`이면 `applyDebuffToCreature(creature, { applied: true, flag: MPOISN }, now)` → `drainSelfMp`면 `state.mpCurrent = 0`, `selfHpGain`이면 `state.hpCurrent += selfHpGain` → `strikeCreature(deps, attacker, creature, { succeeded: true, damage })` → `broadcastToObservers(observed, killed)` → `respondMeleeSkill(…, result, killed ? [world:room] : [])`. 처치 꼬리·관찰자 순서는 `executeCreatureMeleeSkill`(meleeSkillCreature.ts)과 같은 방식으로 만든다.
    - 실행 단계 거부는 `rejectMeleeSkill(attacker, 문구)` → `[...lead, error]`.
  - [x] T5.8 — Update the quitGate LT_ATTCK writer note for the four skills
    - `world/quitGate.ts` 머리 주석의 "대응이 없는 writer는 `turn`·`absorb`뿐" 문단을 네 기술(`magic_stop` command7.c:1252, `poison_mon` :1359, `turn` magic3.c:222, `absorb` :343) → `ws/handlers/turnCooldownSkill.ts`(`max(nextAttackAt, now + 1)`, D9)로 고친다. 주석만, ±3줄.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/turnCooldownSkill`이 exit 0이고 T5.2~T5.5의 새 케이스가 통과한다
  - [x] 순서 — 클래스→대상, 언데드 거부 시 투명 유지, 대기 거부 선두 `world:unveiled`, MUNKIL 미소모·미등록·미적대 케이스가 있다(Story 보고서에 케이스 이름 목록)
  - [x] 대기 공유 — 네 기술 × 다른 세 기술 거부 케이스(12조합 또는 `it.each` 1개)가 있다
  - [x] D6 — `grep -nE "destroyed" packages/server/src/ws/handlers/turnCooldownSkillEvents.test.ts`가 1줄 이상이고 그 케이스가 `damage: 0`을 단언한다
  - [x] D7 — `character:stats.hpCurrent > hpMax` 단언과 반동 `mpCurrent === 0` 단언이 `turnCooldownSkill.outcome.test.ts`에 있다
  - [x] D9 — `nextAttackAt`이 이미 `now + 1`보다 클 때 줄지 않는 케이스가 `turnCooldownSkill.flow.test.ts`에 있다
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] `git diff -U0 "$BASE" -- packages/server/src/world/quitGate.ts | grep -E '^[-+][^-+]' | grep -vE '^[-+] \*'`가 exit 1이고 출력이 없다(주석 줄만 바뀜)
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 줄 수 — `quitGate.ts` ≤ B + 3, `turnCooldownSkill.ts` < 350, `turnCooldownSkillEvents.ts` < 100, 새 테스트·testutil 각각 400줄 미만
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
  - [x] 공통 지침의 D14 행위 불변 명령이 exit 0이다
- **Done**: 876b475b070b22f8de5141a4c360ed6c4e7c8ad4
- **Commit**: `feat(server): 혈도봉쇄·독살포·방혼술·흡성대법 핸들러를 더한다`
  ```
  몬스터만 지목하는 대기 공유 기술 네 개의 사전 단계(클래스·대상·언데드)와
  실행 단계(투명 해제·대기·무적·적대·대기 소모·굴림·효과·처치·통지)를 원본
  순서대로 옮긴다. 네 기술은 nextTurnAt 하나를 공유하고 nextAttackAt을 줄이지
  않는다. 몬스터 처치는 근접 기술과 같은 사망 경로를 탄다. 끝 게이트 주석의
  공격 대기 writer 목록을 갱신한다.

  Refs #206
  ```

### [x] Story 6: 라우터·deps 등록과 실소켓 통합 테스트
- **Type**: tdd
- **Goal**: `skill:turnCooldown`을 `wiring.attackDeps`로 라우터에 등록하고(D13), 실소켓으로 Zod → FSM → 라우터 → 송신 관통을 검증한다(G1·G3).
- **Tasks**:
  - [x] T6.1 — Write failing router and registry-deps tests for skill:turnCooldown
    - 새 `ws/router.turnCooldownSkill.test.ts`(< 400, `router.meleeSkill.test.ts` 형식): `turnCooldownSkill` deps가 있으면 네 기술이 핸들러로 디스패치(라이브 미등록 → `error{internal}`, `outcome: 'handled'`), deps 없이 만든 레지스트리에서는 `unknown_type`.
    - 새 `ws/commandRegistryDeps.turnCooldown.test.ts`(< 400): 조립 결과의 `turnCooldownSkill`이 `wiring.attackDeps`와 같은 객체다.
  - [x] T6.2 — Register skill:turnCooldown in router and command registry deps
    - `router.ts`: `createMeleeSkillHandler` import 줄 바로 뒤 import 1줄, `readonly meleeSkill?: AttackHandlerDeps` 줄 바로 뒤 `readonly turnCooldownSkill?: AttackHandlerDeps`, `meleeSkill` 등록 블록 바로 뒤 3줄 블록. 합계 ≤ 5줄.
    - `commandRegistryDeps.ts`: `meleeSkill: wiring.attackDeps,` 바로 뒤 `turnCooldownSkill: wiring.attackDeps,`. 머리 주석 명령 나열은 바꾸지 않는다(증분 1줄).
  - [x] T6.3 — Write a live-socket integration test for turn-cooldown skills
    - 새 `ws/turnCooldownSkillLiveWorld.integration.test.ts`(< 400, `meleeSkillLiveWorld.integration.test.ts`·`meleeSkillPvpSocket.integration.test.ts`와 같은 하네스를 import만): (a) 도술사 흡성대법 처치 — 본인 `skill:turnCooldownResult{died:true}`·`character:stats`(hp 증가)·`world:room`, 관찰자 소켓 `skill:turnCooldownObserved{died:true}` → `world:room`, 경험치 증가, (b) 불제자 방혼술 비언데드 → `error{rule_rejected, "죽은 괴물에게만 사용가능합니다."}`, (c) 대기 공유 — 한 클래스로는 네 기술을 모두 쓸 수 없으므로 무적(9) 캐릭터로 혈도봉쇄 직후 독살포를 보내 남은 초 문구로 거부되는지 확인. 스크립트 rng는 하네스의 rng 주입 경로를 쓴다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/router.turnCooldownSkill.test.ts src/ws/commandRegistryDeps.turnCooldown.test.ts src/ws/turnCooldownSkillLiveWorld.integration.test.ts`가 exit 0이다
  - [x] `grep -cE "turnCooldownSkill" packages/server/src/ws/router.ts`가 3 이상이고 `grep -cE "turnCooldownSkill: wiring\.attackDeps" packages/server/src/ws/commandRegistryDeps.ts`가 1이다
  - [x] D13 — `git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/plugin.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts`가 exit 0이고 출력이 없다
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 줄 수 — `router.ts` ≤ B + 5, `commandRegistryDeps.ts` ≤ B + 1, 새 파일 각각 400줄 미만
  - [x] 공통 지침의 공유 파일 항목 추가 검사가 0을 출력한다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
  - [x] 공통 지침의 D14 행위 불변 명령이 exit 0이다
- **Done**: 14f8a63fd77c82d7f58290b5640ce30999d32166
- **Commit**: `feat(server): skill:turnCooldown 명령을 라우터에 등록한다`
  ```
  대기 공유 기술 명령을 근접 공격 deps 그대로 라우터에 등록한다. 플러그인·
  사망 seam 조립·라이브 월드 배선·세션 FSM은 바꾸지 않는다. 실소켓 통합
  테스트로 처치·언데드 거부·대기 공유 거부의 관통을 확인한다.

  Refs #206
  ```

### [x] Story 7: 클라이언트 입력 해석(SOV)
- **Type**: tdd
- **Goal**: 입력란 `<대상>[ 서수] <동사>`로 친 네 동사가 `skill:turnCooldown` 명령으로 해석되고, 로컬 거부는 인자 없음(기술별 원문)과 와이어 범위 밖 서수뿐이다(G2, D12).
- **Tasks**:
  - [x] T7.1 — Write failing tests for interpretTurnCooldownSkillCommand
    - 새 `commandLine/interpretTurnCooldownSkillCommand.test.ts`(< 400):
      - 인자 없음 원문 표(행마다 원본 줄): 혈도봉쇄 "누구의 혈도를 봉쇄하실려구요?"(`command7.c:1213-1217`), 독살포 "누구를 중독시키시려고요?"(`:1318-1322`), 방혼술·흡성대법 "누구에게 주문을 거실려고요?"(`magic3.c:167-171`·`:295-299`) — 정확한 줄은 iconv 출력.
      - 대상: `{ target: '해골' }`, 서수 `{ target: '해골', ordinal: 2 }`, 둘째 이후 인자는 버림, 와이어 범위 밖 서수 → "그런 괴물은 존재하지 않습니다.", 32자 절단(`toArgNameForm` 경유).
    - 새 `commandLine/interpretCommandLine.turnCooldown.test.ts`(< 400, SOV): `해골 방혼술` → `skill:turnCooldown{skill:'turn', target:'해골'}`, `해골 2 흡성대법` → `ordinal: 2`, `고블린 혈도봉쇄`·`고블린 독살포` → 각 기술, `방혼술` → 로컬 거부. 회귀: `고블린 기습`은 `skill:melee`, `참선`은 `skill:selfBuff` 그대로.
  - [x] T7.2 — Implement interpretTurnCooldownSkillCommand with local rejects
    - 새 `commandLine/interpretTurnCooldownSkillCommand.ts`(< 70): `type TurnCooldownSkill = Extract<ClientCommand, { type: 'skill:turnCooldown' }>['skill']`, `TURN_COOLDOWN_LOCAL_REJECT: Readonly<Record<TurnCooldownSkill, string>>`(항목 위 원본 줄 주석), `interpretTurnCooldownSkillCommand(skill, parsed)` — 첫 인자만, `toArgNameForm`이 null이면 "그런 괴물은 존재하지 않습니다.". 머리 주석에 `interpretMeleeSkillCommand` 선례와 D12.
  - [x] T7.3 — Add four HANDLERS rows after the meditate row
    - `interpretCommandLine.ts`: `interpretMeleeSkillCommand` import 줄 바로 뒤에 import 1줄, `['meditate', …]` 행 바로 뒤 `['magic_stop', …]`·`['poison_mon', …]`·`['turn', …]`·`['absorb', …]` 4행.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T7.1의 새 케이스가 통과한다
  - [x] `grep -nE "\['(magic_stop|poison_mon|turn|absorb)'" packages/client/src/commandLine/interpretCommandLine.ts`가 4줄이고, 첫 줄 번호가 `['meditate'` 줄 번호 + 1이다
  - [x] 원본 줄 표 — `grep -cE "(command7|magic3)\.c:[0-9]+" packages/client/src/commandLine/interpretTurnCooldownSkillCommand.test.ts`가 4 이상이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 줄 수 — `interpretCommandLine.ts` ≤ B + 5, `interpretTurnCooldownSkillCommand.ts` < 70, 새 테스트 각각 400줄 미만
  - [x] 공통 지침의 공유 파일 항목 추가 검사가 0을 출력한다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: ed0ca6b36e2ec3ca79cbedd975b5abfc9aaa7f64
- **Commit**: `feat(client): 대기 공유 기술 동사 네 개를 명령으로 해석한다`
  ```
  입력란의 혈도봉쇄·독살포·방혼술·흡성대법을 대상·서수를 실은 직업 기술
  명령으로 해석한다. 인자가 없으면 기술별 원문으로, 서수가 와이어 범위
  밖이면 대상 없음 원문으로 로컬에서 거부한다.

  Refs #206
  ```

### [x] Story 8: 클라이언트 결과 문구
- **Type**: tdd
- **Goal**: `skill:turnCooldownResult`·`skill:turnCooldownObserved`가 스펙 §1.1.3 원문을 D16 표시 규칙(조사 병기·겹공백·오타 보존·줄바꿈 공백 하나)으로 그린다(G2, D16).
- **Tasks**:
  - [x] T8.1 — Write failing text-table tests for magic_stop and poison_mon events
    - 새 `components/describeTurnCooldownSkillEvent.test.ts`(< 400), 행마다 원본 줄, 기대값 리터럴. 본인·관찰자 × 갈래:
      - 혈도봉쇄 실패 본인 "당신은 적의 혈도를 재빨리 봉쇄했습니다. 그러나 적이 살짝 피해 빗나갔습니다.", 관찰자 "철수이(가) 적의 혈도를 재빨리 봉쇄했습니다. 그러나 해골이(가) 살짝 피했습니다."(`command7.c:1259-1264`).
      - 혈도봉쇄 `applied`(성공 줄만), `damaged`(성공 줄 + "해골의 급소를 짚어서 0의 피해를 입혔습니다." — 관찰자는 수치 포함).
      - 독살포 실패 관찰자 겹공백 "그러나  해골이(가) 살짝 피했습니다."(`:1365-1370`), 피해 줄 "해골을(를) 중독을  시켜서 N의  피해를 입혔습니다."(겹공백 두 곳, `:1382-1384`), 처치 본인 "당신은 해골을(를) 죽였습니다.", 관찰자 "철수이(가)    해골을(를)    죽였습니다."(공백 넷 보존, `%j` 인자는 T1.1 iconv 출력으로 확정).
  - [x] T8.2 — Write failing text-table tests for turn and absorb events
    - 새 `components/describeTurnCooldownSkillEvent.spell.test.ts`(< 400):
      - 방혼술 실패 본인 "…방혼술의 주문을 외쳤습니다.하지만 …"(원문 줄 끝 공백 + `\n`은 공백 하나, D16), 소멸 본인 "빙글비글" 오타·관찰자 "빙글빙글"·"혼을소멸시켜" 보존, 피해 본인 "N만큼의 타격을 입혔습니다"(마침표 없음 보존)·관찰자 수치 없음, 처치 관찰자 빈 줄 버림.
      - 흡성대법 실패·성공·반동("윽! 악령의 사악한 기운이 당신에게 흘러듭니다." 본인만, 관찰자는 성공 줄만)·처치("모든기" 보존, 관찰자 `' <대상>'` 앞 공백과 `<나> 의` 보존).
      - 관찰자 `damage`는 방혼술·흡성대법 문구에 그리지 않는다(`damage: 999`를 넣어도 문자열에 999가 없다).
      - `describeSkillEvent`가 두 이벤트를 이 모듈로 위임한다(타입 2개 각 1케이스).
  - [x] T8.3 — Implement describeTurnCooldownSkillEvent with per-skill text tables
    - 새 `components/describeTurnCooldownSkillEvent.ts`(< 250): `Record<TurnCooldownSkill, …>` 문구 표(본인·관찰자 × 갈래 줄 배열), 한 이벤트 = 한 행(갈래 줄을 원본 출력 순서대로 공백 하나로 잇는다: 성공 → 급소/피해 → 처치). 머리 주석에 D16 규칙.
  - [x] T8.4 — Delegate the two turn-cooldown events in describeSkillEvent
    - `describeSkillEvent.ts`: import 1줄, `case 'skill:meleeObserved':` 블록 뒤에 `case 'skill:turnCooldownResult':`·`case 'skill:turnCooldownObserved':`·`return describeTurnCooldownSkillEvent(event)`.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T8.1·T8.2의 새 케이스가 통과한다
  - [x] 전체 표 — 기술 × 허용 갈래 × 본인/관찰자 조합(스펙 §3.2 허용 표 12칸 × 2, 처치 변형 포함)이 두 테스트 파일에 모두 있다(Story 보고서에 조합 표)
  - [x] 원본 줄 표 — 두 테스트 파일의 `grep -cE "(command7|magic3)\.c:[0-9]+"` 합이 20 이상이다
  - [x] 보존 확인 — `grep -cE "빙글비글|혼을소멸|모든기" packages/client/src/components/describeTurnCooldownSkillEvent.spell.test.ts`가 3 이상이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 줄 수 — `describeSkillEvent.ts` ≤ B + 5, `describeTurnCooldownSkillEvent.ts` < 250, 새 테스트 각각 400줄 미만
  - [x] 공통 지침의 공유 파일 항목 추가 검사가 0을 출력한다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: d4c7bd92c43ede9d0c8ce2913bedcf5b13107ab8
- **Commit**: `feat(client): 대기 공유 기술 결과를 원문 문구로 그린다`
  ```
  혈도봉쇄·독살포·방혼술·흡성대법의 본인 결과와 관찰자 이벤트를 원본 문구
  표로 그린다. 조사는 병기하고 원문의 겹공백·오타는 보존하며 줄바꿈은 공백
  하나로 잇는다. 관찰자 피해 수치는 혈도봉쇄·독살포 문구에만 그린다.

  Refs #206
  ```

### [ ] Story 9: 기준 문서
- **Type**: config
- **Goal**: `docs/specs/class-skills.md`에 "직업 대기 공유 기술" 절을 더하고 개요 표 3행을 이식 완료로 고치며, `combat.md`·`transport-protocol.md`·`glossary.md`에 링크·버전·이력·용어만 더한다(G3, D18).
- **Tasks**:
  - [ ] T9.1 — Add the turn-cooldown skills section to class-skills.md
    - 문서 끝(또는 "직업 전투 기술" 절 뒤)에 "## 직업 대기 공유 기술 (혈도봉쇄·독살포·방혼술·흡성대법)" 절: 개요·와이어(명령·이벤트·outcome 허용 표·`unveiled` 원인·프로토콜 번호)·흐름(사전·실행 순서 표)·대기 슬롯(`nextTurnAt` 공유, `nextAttackAt` max)·결정(스펙 D1~D19 중 유효한 결정)·원본과의 알려진 차이(스펙 §3.9 표)·제약(파일 위치·테스트 위치).
    - 개요 표 3행(`turn-cooldown-skills`)을 이식 완료로, 도입부 문장 "이후 직업 기술 토픽(대기 공유 기술)도 …"를 현재 상태로 고친다.
    - 프로토콜 번호는 실제 `CUR_V` 값을 적는다(D15 — 재번호 시 함께 고친다).
  - [ ] T9.2 — Add version, history, and link lines to combat.md and transport-protocol.md
    - `transport-protocol.md`: `version.ts` 값 줄을 `CUR_V`로, 직전 bump 문단 앞에 새 bump 한 줄(BASE_V → CUR_V, 대기 공유 기술), 명령 목록에 `skill:turnCooldown` 1줄, 이벤트 목록에 두 이벤트·`'turnCooldown'` 1줄. 증분 ≤ 3줄(기존 "직전 bump" 줄은 "그 전 bump"로 표현만 바꾸는 것을 허용).
    - `combat.md`: 전투상태 대기 슬롯 서술에 `nextTurnAt`(LT_TURNS) 1줄과 `class-skills.md` 링크. ≤ 3줄.
  - [ ] T9.3 — Add the glossary row for turn-cooldown skills
    - `docs/glossary.md`: 직업 전투 기술 행 근처에 "대기 공유 기술" 1행(혈도봉쇄·독살포·방혼술·흡성대법, LT_TURNS 공유).
- **Completion Criteria**:
  - [ ] `grep -nE "^## 직업 대기 공유 기술" docs/specs/class-skills.md`가 1줄이다
  - [ ] `grep -nE "turn-cooldown-skills" docs/specs/class-skills.md`의 개요 표 행에 "미이식"이 없다(`grep -nE "turn-cooldown-skills.*미이식" docs/specs/class-skills.md`가 exit 1이고 출력이 없다)
  - [ ] `grep -cE "nextTurnAt" docs/specs/class-skills.md docs/specs/combat.md`의 각 값이 1 이상이다
  - [ ] `grep -nE "PROTOCOL_VERSION = $CUR_V" docs/specs/transport-protocol.md`가 1줄이고 `grep -cE "skill:turnCooldown" docs/specs/transport-protocol.md`가 2 이상이다
  - [ ] `grep -cE "대기 공유 기술" docs/glossary.md`가 1 이상이다
  - [ ] 스펙 §3.9 알려진 차이 7행(D9·D6·D5×2·D10·D16·D11)이 `class-skills.md` 새 절에 있다(Story 보고서에 행 대조 표)
  - [ ] 줄 수 — `class-skills.md` < 600, `combat.md` ≤ B + 3, `transport-protocol.md` ≤ B + 3, `glossary.md` ≤ B + 3
  - [ ] 코드 무변경 — `git diff --name-only HEAD -- packages`의 출력이 없다
  - [ ] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
  - [ ] `pnpm test`가 exit 0이다(문서 Story 뒤 전체 회귀)
- **Commit**: `docs(specs): 직업 대기 공유 기술 기준 문서를 더한다`
  ```
  class-skills.md에 혈도봉쇄·독살포·방혼술·흡성대법 절(와이어·흐름·대기 공유·
  결정·원본과의 알려진 차이)을 더하고 개요 표를 갱신한다. combat.md·
  transport-protocol.md에는 링크·프로토콜 번호·이력만, 용어집에는 대기 공유
  기술 한 행을 더한다.

  Closes #348
  Refs #206
  ```
