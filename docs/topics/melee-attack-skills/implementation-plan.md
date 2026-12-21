# Implementation Plan: melee-attack-skills

## Overview

이 계획은 에픽 #206 "명령 어휘 이식"의 직업 스킬 줄 두 번째 토픽을 구현한다. 대상을 지목하는 전투 기술 네 개(`기습`·`교란`·`맹공`·`차기`, 원본 `backstab`·`circle`·`bash`·`kick`)를 원본의 판정 순서·성공률·명중 임계(1d20)·피해 식·대기 슬롯·상태 효과(몬스터 혼동)·문구대로 옮긴다. 근접 공격이 쓰는 대상 해석·은신/투명 해제·전투상태 재조립·사망 seam·통지 헬퍼를 그대로 쓰고, 기술별 차이는 순수 규칙 모듈(`combat/meleeSkill.ts`)과 규칙표 모듈(`combat/meleeSkillRules.ts`)에 모은다. 와이어에는 명령 `skill:melee` 하나와 이벤트 셋(`skill:meleeResult`·`skill:meleeReceived`·`skill:meleeObserved`)을 더하고, `world:unveiled.cause`에 `'skill'`을 더하며, `PROTOCOL_VERSION`을 merge-base develop 값(BASE_V) + 1로 한 번 올린다(D15). 순서는 다음과 같다.

**분할 경계(스펙 §1.3)**: Story 1~7은 **2a(몬스터 대상)**, Story 8~9는 **2b(사람 대상)**, Story 10은 문서다. 스펙 권고대로 한 PR로 내지만, 리뷰에서 나누라는 판정이 나면 Story 7 끝을 2a PR로 자르고 Story 8~9(와 Story 4의 2b 와이어 요소 — 아래 "스펙과 다르게 정한 점" 2번)를 2b PR로 옮긴다.

1. 순수 규칙 — 성공률·임계·피해·지속·대기 간격(2a·2b 공통).
2. 골든 fixture — 세 성공률 식과 기습 배수·맹공 피해 보정을 독립 옮겨 적기로 대조.
3. 규칙표 — 거부·문구 상수, 기술별 사전 단계 순서표, 기술용 PvP 규칙표, LT_KICK(`nextKickAt`) carry.
4. 와이어 등록과 프로토콜 번호, 컴파일러가 강제하는 클라이언트 망라 표.
5. 몬스터 대상 실행 모듈(해제·등록·대기·적대·굴림·피해·혼동·처치·통지).
6. 사전 단계 핸들러(몬스터 해석)·라우터·deps 등록과 몬스터 실소켓 통합 테스트.
7. 클라이언트 입력 해석(SOV)과 결과 문구.
8. **(2b)** 사람 대상 실행 모듈(피해자 재조립·피해·통지·되쓰기·PvP 사망·처치자 공지).
9. **(2b)** 사람 대상 사전 단계(해석·PvP 관문·매혹 거부) 연결과 PvP 실소켓 통합 테스트.
10. 기준 문서.

Story 순서의 근거:
- 순수 규칙(Story 1)과 fixture(Story 2)를 먼저 두어 원본 수치를 핸들러·소켓 없이 고정한다.
- 규칙표(Story 3)는 단계 순서·문구를 데이터로 고정하고(D3), 핸들러(Story 6·9)가 그 표를 읽기만 한다. `nextKickAt`은 실행 모듈(Story 5)이 쓰므로 그보다 앞에 둔다.
- 와이어(Story 4)를 실행 모듈보다 먼저 둔다 — 실행 모듈이 이벤트 타입을 `ServerEvent`에서 파생한다. 등록 Story는 union·버전·망라 표만 바꿔 공유 파일 hunk가 작다.
- 실행 모듈(Story 5·8)을 사전 단계 연결(Story 6·9)보다 먼저 둔다(아래에서 위로). 실행 모듈은 준비된 입력을 받는 함수라 라우터 없이 테스트하고, 연결 Story가 라우터 경로를 연다. Story 4~5 사이에는 서버가 `skill:melee`를 `unknown_type`으로 응답하지만 클라이언트가 아직 보내지 않는다(Story 7 전).
- Story 6~8 사이(2a 상태)에는 사람 이름 질의가 기술별 "그런 …없습니다" 문구로 거부된다(스펙 §1.3 2a 정의). Story 9가 사람 해석을 연다.

## Spec Reference
> Based on: `docs/topics/melee-attack-skills/spec.md` (develop `b79df008`, 결정 D1~D19, 미결 OQ1~OQ9 — 이 계획의 "스펙 Open Questions 처리"에서 결정)

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| 병행 토픽 social-actions-and-world-notices(#37)의 PR이 develop에 병합됨 — `ws/playerDeathNotice.ts`의 `PlayerDeathTarget.killerId?`와 부활 알림 앞 `chat:notice{died}`, `PROTOCOL_VERSION` 49(예정) | (소셜 PR, 미생성) | pending — 구현 중 |

- **착수 조건(D16·OQ9)**: 이 토픽의 브랜치는 **소셜 PR 병합 후**의 develop에서 만든다. Story 1 T1.1이 `killerId`가 develop에 있는지 확인하고, 없으면 Story 1을 시작하지 않고 멈춘다.
- **command-aliases와는 병행 가능**하다. 두 토픽이 함께 바꾸는 공유 파일은 항목 추가만 하고 스펙 §3.7의 자리에 넣는다.
  - `protocol/commands.ts`: 기존 `import { selfBuffCommandSchema } from './skillCommands.js'`에 `meleeSkillCommandSchema`를 더하고, union의 `selfBuffCommandSchema,` 줄 **바로 뒤**에 `meleeSkillCommandSchema,` 한 줄.
  - `protocol/events.ts`: union의 `skillEvents.selfBuffExpiredEventSchema,` 줄 **바로 뒤**에 세 줄, `unveilCauseSchema`의 `'attack',` 뒤에 `'skill',` 한 값.
  - `protocol/index.ts`: 기존 `./skillCommands.js`·`./skillEvents.js` export 블록 **안**에 이름 추가.
  - `ws/router.ts`: `if (deps?.selfBuff !== undefined)` 블록 **바로 뒤**에 새 블록.
  - `ws/commandRegistryDeps.ts`: `selfBuff:` 줄 **바로 뒤**에 `meleeSkill: wiring.attackDeps,` 한 줄(D13).
  - `commandLine/interpretCommandLine.ts`: `HANDLERS`의 `['meditate', …]` 줄 **바로 뒤**에 네 항목과 import 한 줄. 함수 본문은 바꾸지 않는다.
  - `transport/errorLifetime.ts`·`components/combatLogFilter.ts`: 기존 `skill:selfBuff*` 행 **뒤**에 세 행.
  - `components/describeEvent.ts`: `UNVEIL_TEXT`의 `attack` 항목 **뒤**에 `skill` 항목.
- 이 계획의 줄 번호·줄 수는 develop `b79df008` 기준이다. 소셜·줄임말 병합으로 줄 번호가 바뀌므로 각 Task 첫 단계에서 `grep -nE`로 위치를 다시 찾는다.
- **프로토콜 번호**: `PROTOCOL_VERSION`은 **merge-base develop 값(BASE_V) + 1**이다. 완료 기준은 숫자를 직접 쓰지 않고 아래 공통 지침의 계산식으로 대조한다. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 다시 매긴다(D15). 고칠 곳은 `version.ts`·`version.test.ts`(제목 문자열과 단언)·`index.test.ts`·`transport-protocol.md`·`class-skills.md`와, `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol`가 찾는 다른 버전 단언이다.

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: shared를 바꾼 Story에서는 server·client 테스트와 타입 검사 전에 `pnpm --filter shared build`를 실행한다. bare `shared` import는 `packages/shared/dist`를 쓴다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다.
- **입력 예시는 SOV**: 마지막 단어가 동사다. `interpretCommandLine`을 거치는 테스트는 `고블린 기습`, `고블린 2 맹공`, `철수 차기`, `기습`(인자 없음)처럼 인자를 동사 앞에 둔다.
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`(또는 `-rnE`, `-cE`)로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다(`--include='*.ts'`, `-- '*.test.ts'`). 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **기준 커밋**: 아래 명령의 `BASE`는 `BASE=$(git merge-base origin/develop HEAD)`다. develop을 병합하면 다시 계산한다.
- **프로토콜 번호 대조**:
  ```bash
  BASE_V=$(git show "$BASE":packages/shared/src/protocol/version.ts | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+$')
  CUR_V=$(grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts | grep -oE '[0-9]+$')
  ```
  Story 1~3은 `test "$CUR_V" -eq "$BASE_V"`, Story 4 이후는 `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다.
- **무변경 파일 diff 0** (스펙 §3.6·§3.8·D13): 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없어야 한다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/plugin.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/handlers/attack.ts packages/server/src/ws/handlers/attackPlayer.ts packages/server/src/ws/handlers/attackCommon.ts packages/server/src/ws/handlers/combatHandlerDeps.ts packages/server/src/combat/initiateAttack.ts packages/server/src/combat/resolveAttack.ts packages/server/src/combat/pvp.ts packages/server/src/combat/combatTick.ts packages/server/src/combat/enmity.ts packages/server/src/combat/charmList.ts packages/server/src/ws/combatRoundNotifier.ts packages/server/src/ws/playerDeathNotice.ts packages/server/src/ws/refreshCombatState.ts packages/server/src/ws/observerBroadcast.ts packages/server/src/ws/invisibilityRelease.ts packages/server/src/ws/withOpenerAwards.ts packages/server/src/ws/notifyContributors.ts packages/server/src/magic/castDebuff.ts packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts legacy/muhan data/world packages/port
  ```
- **상한 근접 파일 줄 수** (스펙 §3.7): Story 1 T1.1에서 다음 명령의 값을 파일별 기준값 B로 Story 1 보고서에 적는다. develop `b79df008` 기준 값은 스펙 §3.7에 있으나 소셜 병합으로 바뀌므로 반드시 착수 시점에 잰다.
  ```bash
  wc -l packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/shared/src/protocol/version.ts packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/combat/playerState.ts packages/server/src/combat/assemblePlayerCombatState.ts packages/server/src/combat/attackStats.ts packages/server/src/world/hexFlags.ts packages/server/src/world/quitGate.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/components/describeEvent.ts packages/client/src/components/describeSkillEvent.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts docs/specs/class-skills.md docs/specs/combat.md docs/specs/transport-protocol.md docs/specs/magic.md docs/glossary.md
  ```
  - 모든 Story 끝에서: `commands.ts` ≤ B + 5, `events.ts` ≤ B + 6, `protocol/index.ts` ≤ B + 10, `version.ts` ≤ B + 8, `router.ts` ≤ B + 6, `commandRegistryDeps.ts` ≤ B + 2, `playerState.ts` ≤ B + 12, `assemblePlayerCombatState.ts` ≤ B + 6, `attackStats.ts` ≤ B + 15, `hexFlags.ts` ≤ B + 6, `quitGate.ts` ≤ B + 2, `interpretCommandLine.ts` ≤ B + 6, `describeEvent.ts` ≤ B + 5, `describeSkillEvent.ts` ≤ B + 8, `errorLifetime.ts` ≤ B + 5, `combatLogFilter.ts` ≤ B + 5, `combat.md` ≤ B + 6, `transport-protocol.md` ≤ B + 8, `magic.md` ≤ B + 3, `glossary.md` ≤ B + 8, `class-skills.md` < 800. 그 밖에 이 토픽이 바꾸는 모든 파일은 800줄 미만이다(이미 800을 넘은 `combat.md`·`transport-protocol.md`는 위 증분 상한만 적용).
  - 새 파일은 각각 400줄 미만이다(`combat/meleeSkill.ts` < 300, `combat/meleeSkillRules.ts` < 200, `ws/handlers/meleeSkillEvents.ts` < 200, `commandLine/interpretMeleeSkillCommand.ts` < 120, `components/describeMeleeSkillEvent.ts` < 250 — 스펙 §3.1).
  - Story 보고서마다 바뀐 파일의 값을 적는다. develop을 병합해 B가 바뀌면 병합 직후 값을 새 B로 보고서에 적는다.
- **기존 테스트 파일 원칙**: 기존 테스트 파일은 그 Story의 "허용 목록"에 적힌 파일만, 적힌 사유로만 바꾼다. 커밋 직전 `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 그 Story 허용 목록의 부분집합이다(허용 목록이 없으면 출력이 없다). 허용 목록 안 파일은 Story 보고서에 `파일 | 바꾼 줄 수 | 사유` 표로 남긴다. 새 동작의 테스트는 새 테스트 파일에 둔다.
- **원본 대조 표 테스트**: 원문 문구·판정 순서·수치를 단언하는 표 테스트는 행마다 원본 줄 번호(`line: 'command8.c:1174'` 형식)를 두고 기대 문자열·수치를 리터럴로 적는다(구현 상수를 import해 기대값을 만들지 않는다). 원문은 다음 출력에서 옮기고, 그 출력 중 쓴 구간을 해당 Story 보고서에 붙인다.
  ```bash
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command7.c | sed -n '342,522p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command8.c | sed -n '340,477p;487,703p;1157,1336p'
  ```
- **확률·피해 테스트 방식**: 굴림은 `CombatRng`(`(min, max) => number`) 주입으로 고정한다. 스크립트 rng(정해진 값 목록을 순서대로 돌려주고 호출마다 `[min, max]`를 기록)로 굴림 개수·순서·범위를 단언하고, 경계값은 임계 `n`에 대해 `n`·`n − 1`(1d20), 성공률 `c`에 대해 `c`·`c + 1`(1d100)을 쓴다. 피해 배수·상한은 fast-check property로 고정한다.
- **커밋 메시지**: 본문 끝에 `Refs #206`을 둔다. #206은 에픽이므로 `Closes`는 쓰지 않는다.

## Story List

### [x] Story 1: 직업 전투 기술 순수 규칙(성공률·임계·피해·지속·대기)
- **Type**: tdd
- **Goal**: 새 `combat/meleeSkill.ts`에 네 기술의 클래스 자격·대기 슬롯·성공률·명중 임계·피해·교란/맹공 혼동 지속·대기 간격을 원본 식대로 두고, `attackStats.ts`에서 자기 주사위(`playerSelfDice`)를 행위 불변으로 추출하며, `hexFlags.ts`에 `MUNDED`·`MNOCIR`를 더한다(G1, D4·D5·D6, 스펙 §1.1.1·§3.1).
- **Tasks**:
  - [x] T1.1 — Verify social merge, record baselines B and BASE_V
    - OQ9: `grep -nE 'readonly killerId\?: string' packages/server/src/ws/playerDeathNotice.ts`가 1줄 이상이고 `grep -nE "killerId: attackerId" packages/server/src/ws/handlers/attackPlayer.ts`가 1줄 이상인지 확인한다. 둘 중 하나라도 exit 1이면 Story 1을 시작하지 않고 멈춰 알린다(소셜 PR 미병합).
    - 공통 지침의 `wc -l` 결과(B)와 `BASE_V`를 Story 1 보고서에 적는다. `ls docs/topics`와 `ls ../muhan.worktrees`로 진행 중인 토픽을 찾고, 각 계획의 동결(diff 0) 목록에 이 토픽이 바꾸는 파일이 있는지 표로 적는다. command-aliases의 동결 목록 중 겹치는 파일은 `commandRegistryDeps.ts` 한 줄이며 스펙 §3.7 근거대로 진행한다. 그 밖에 겹치면 멈추고 알린다.
  - [x] T1.2 — Write failing tests for melee skill chances and thresholds
    - 새 `combat/meleeSkill.test.ts`(원본 대조 표 + 경계값):
      - 클래스 자격(`command7.c:352`·`command8.c:361`·`:508`·`:1174`): 기습 1·8, 교란·맹공 2·4, 차기 2 허용, 그 밖 클래스 거부, 9·10·11·12는 네 기술 모두 허용(`class >= INVINCIBLE`).
      - 대기 슬롯: 기습·교란·맹공 `'attack'`, 차기 `'kick'`.
      - `circleLevel(level) = trunc((level + 3)/4)`: 1 → 1, 4 → 1, 5 → 2.
      - 교란 성공률(`command8.c:430-436`): `50 + Δcircle*10 + Δbonus[민첩]*2`, 몬스터 MUNDED면 `−(5 + circle(대상)*2)`, `min(80, ·)`, MNOCIR 또는 공격자 실명이면 1. 음수 하한 없음(큰 레벨 차에서 음수 그대로).
      - 맹공 성공률(`:608-614`): `50 + Δcircle*10 + bonus[힘]*3 + Δbonus[민첩]*2 + (권법가 5)`, `min(85, ·)`. 검사는 +5 없음.
      - 차기 성공률(`:1273-1280`): 맹공 식 + `class > INVINCIBLE`이면 +5, `min(85, ·)`.
      - 임계 `skillHitThreshold`: `thaco − trunc(armor/8)`, 기습 +2, 기습 비은신 21. armor −9 → `trunc(−9/8) = −1`(floor −2와 다름), armor 15 → 1.
      - 1d20 경계: 임계 `n`에서 굴림 `n` 명중, `n − 1` 빗맞음. 기습 비은신(21)은 굴림 20에서도 빗맞음.
      - 1d100 경계: 성공률 `c`에서 굴림 `c` 성공, `c + 1` 실패. 성공률 1이면 굴림 1만 성공.
  - [x] T1.3 — Write failing tests for melee skill damage and durations
    - 같은 파일(피해·지속, 스크립트 rng로 굴림 순서·개수 단언):
      - 기습(`command7.c:480-514`): 굴림 순서 `1d20 → mdice(무기) → (도둑) mrand(20,35)`. 도둑 배수 `trunc(r/10)` — r 20·29 → 2, 30·35 → 3. 자객·≥무적 ×5(배수 굴림 없음).
      - 맹공(`command8.c:616-683`): 굴림 순서 `1d100 → (성공) 1d20 → (명중) mrand(5,8) → mdice → (권법가·검사) 1d100`. 무기 `trunc(mdice(무기)*1.5)`, 맨손 `mdice(자기)*3`. 권법가 굴림 51 → `trunc(n*1.5)`, 50 → 그대로. 검사 51 → `n*3`, 50 → 그대로. 원장 `m = min(hpcur, n)`을 **검사 보정 전** 값으로 돌려주고, 검사면 `n = max(trunc(hpcur/4), n)`.
      - 차기(`:1282-1317`): 굴림 순서 `1d100 → (성공) 1d20 → (명중) mdice(자기)`, 피해 `mdice(자기)*8`(무기·힘 무관).
      - 교란 지속(`:447-471`): 권법가 `mrand(6,9)`, 그 외 `mrand(6,12)`. 맹공 혼동 지속 `mrand(5,8)`.
      - `capCaretakerTarget(n, targetClass)`: `targetClass > CARETAKER`면 1, 아니면 n.
      - 대기 간격: 기습 `dexterity > 18 ? 1 : 2`(18 → 2, 19 → 1), 기습 빗맞음 ×3, 교란 성공 2·실패 3, 맹공 1, 차기 2·명중 3.
    - fast-check property(같은 파일 `describe('property')`):
      - 기습: 임의 주사위·클래스·rng에 대해 도둑 피해 ∈ {2d, 3d}, 자객·≥무적 피해 = 5d(d = 그 굴림의 `mdice`).
      - 맹공: 검사 최종 피해 ≥ `trunc(hpcur/4)`이고 원장 `m` ≤ hpcur, 무기 피해는 `trunc(1.5·d)` 또는 그 보정 값의 집합 안.
      - 차기: 피해 = 8·d, 범위 `[8·(ndice + pdice), 8·(ndice·sdice + pdice)]`.
      - 세 성공률: 결과 ≤ 상한(80/85), MNOCIR·실명 교란은 항상 1.
  - [x] T1.4 — Write failing test for playerSelfDice extraction
    - 새 `combat/attackStats.selfDice.test.ts`: `playerSelfDice(state)`가 `class_stats[class]`를 돌려주고, PUPDMG면 pdice +5(`UP_DMG_DICE_BONUS`), 범위 밖 클래스는 `class_stats[0]`. 기존 `attackStats.test.ts`는 바꾸지 않는다(행위 불변 확인).
  - [x] T1.5 — Extract playerSelfDice and add MUNDED and MNOCIR flags
    - `attackStats.ts`: `playerBaseDamage` 안의 `classDice`·`selfDice` 계산을 `export function playerSelfDice(state: PlayerCombatant['state']): DiceSpec`로 빼고 `playerBaseDamage`가 부른다. 굴림 순서·횟수는 그대로다.
    - `hexFlags.ts`: `MUNDED = 14`(mtype.h:425)·`MNOCIR = 44`(mtype.h:455)와 원본 위치 주석.
  - [x] T1.6 — Implement combat/meleeSkill.ts pure rules
    - `MELEE_SKILLS = ['backstab','circle','bash','kick'] as const`, `type MeleeSkill`, `MELEE_SKILL_CLASSES`, `canUseMeleeSkill(skill, cls)`, `MELEE_SKILL_SLOT`, `circleLevel`, `circleChance`·`bashChance`·`kickChance`(입력은 공격자 `{level, dexterity, effectiveStrength, class, blind}`·대상 `{level, dexterity, flags?}` 최소 shape), `skillHitThreshold`, `rollSkillHit(rng, n)`, `backstabDamage`·`bashDamage`(→ `{ damage, ledgerAmount }`)·`kickDamage`, `capCaretakerTarget`, `circleDuration`·`bashBefuddleDuration`, 대기 간격 상수. 모든 `/`는 `Math.trunc`. 부작용 없음. 머리 주석에 원본 위치(`command7.c:342-522`, `command8.c:340-703·1157-1336`)와 D4·D5를 적는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T1.2·T1.3·T1.4의 새 케이스(property 포함)가 통과한다
  - [x] 원본 대조 — `grep -cE "line: 'command[78]\.c:[0-9]+'" packages/server/src/combat/meleeSkill.test.ts`가 12 이상이다
  - [x] property — `grep -cE "fc\.(assert|property)" packages/server/src/combat/meleeSkill.test.ts`가 4 이상이다
  - [x] 행위 불변 — 기존 `attackStats.test.ts`가 수정 없이 통과하고 `git diff --exit-code --name-only HEAD -- packages/server/src/combat/attackStats.test.ts`가 exit 0이다
  - [x] `grep -nE "MUNDED = 14|MNOCIR = 44" packages/server/src/world/hexFlags.ts`가 2줄이다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] Story 1 보고서에 T1.1의 `killerId` 확인 결과, B, `BASE_V`, 병행 토픽 동결 목록 대조 표가 있다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `attackStats.ts` ≤ B + 15, `hexFlags.ts` ≤ B + 6, `combat/meleeSkill.ts` < 300
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: 20c52ca0a3367cbd06dadff2b4b73e31c958e759
- **Commit**: `feat(server): 직업 전투 기술의 성공률·명중·피해 규칙을 더한다`
  ```
  기습·교란·맹공·차기의 클래스 자격, 대기 슬롯, 성공률 식, 1d20 명중
  임계, 피해 식(기습 배수·맹공 보정·차기 8배), 혼동 지속과 대기 간격을
  원본 식대로 옮긴 순수 규칙을 둔다. 근접 공격의 자기 주사위 계산을
  행위 변경 없이 함수로 빼서 함께 쓰고, 몬스터 비트 두 개를 더한다.

  Refs #206
  ```

### [x] Story 2: 직업 전투 기술 골든 fixture
- **Type**: tdd
- **Goal**: shared에 server를 import하지 않는 독립 옮겨 적기 생성기 `oracle/generators/meleeSkillFixture.ts`와 체크인 `oracle/fixtures/melee_skill.json`을 두고, server 순수 규칙이 그 fixture와 전 케이스 일치함을 approve 테스트로 고정한다(G3, 스펙 §3.8).
- **Tasks**:
  - [x] T2.1 — Write failing generator tests with hand-computed locks
    - 새 `oracle/generators/meleeSkillFixture.test.ts`(`selfBuffDurationFixture.test.ts` 구조): `buildCases` 손계산 lock(교란·맹공·차기 성공률 각 3행 이상 — 상한 도달·MUNDED·음수 결과 포함, 기습 배수 r 20·29·30·35, 맹공 보정 권법가·검사 50/51·검사 `max(trunc(hp/4), n)`), `+1` 음성 대조(옮겨 적기 식에 1을 더하면 lock이 깨짐), `buildFixture`의 `fn === 'melee_skill'`, `writeFixtureFile` 왕복, 체크인 json과 `buildFixture` 결과 일치.
  - [x] T2.2 — Implement meleeSkillFixture generator and check in the json
    - `meleeSkillFixture.ts`: server를 import하지 않고 원본 식을 다시 옮겨 적는다(`bonusOf`는 shared에서). 머리 주석에 재생성 명령(`selfBuffDurationFixture.ts:30` 형식)과 원본 줄 번호. 생성한 `fixtures/melee_skill.json`을 커밋한다.
  - [x] T2.3 — Approve server melee skill rules against the fixture
    - 새 `combat/meleeSkill.fixture.test.ts`: `new URL('../../../shared/src/oracle/fixtures/melee_skill.json', import.meta.url)`로 읽어(`upDmg.test.ts:87` 선례) 전 케이스를 `combat/meleeSkill.ts` 함수에 넣어 일치를 단언한다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`·`pnpm --filter server test`가 exit 0이고 T2.1·T2.3의 새 케이스가 통과한다
  - [x] 독립성 — `grep -nE "from ['\"](server|\.\./\.\./\.\./server)" packages/shared/src/oracle/generators/meleeSkillFixture.ts`가 exit 1이고 출력이 없다
  - [x] `test -f packages/shared/src/oracle/fixtures/melee_skill.json`가 exit 0이고 `grep -cE '"fn": "melee_skill"' packages/shared/src/oracle/fixtures/melee_skill.json`가 1이다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter shared lint`가 exit 0이다
  - [x] 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: ba4342b0947e2e471d56207d2d1cf1022d43a168
- **Commit**: `test(shared): 직업 전투 기술 성공률·피해 골든 fixture를 더한다`
  ```
  교란·맹공·차기 성공률 식과 기습 배수, 맹공 피해 보정을 서버 코드와
  독립으로 다시 옮겨 적은 생성기와 체크인 fixture를 두고, 서버 순수
  규칙이 전 케이스에서 같은 값을 내는지 대조한다.

  Refs #206
  ```

### [x] Story 3: 기술 규칙표·단계 순서표와 차기 대기 슬롯
- **Type**: tdd
- **Goal**: 새 `combat/meleeSkillRules.ts`에 기술별 거부·문구 상수, 사전 단계 순서표 `MELEE_SKILL_STEPS`, 기술용 PvP 규칙표 `SKILL_PVP_RULES`를 데이터로 두고, `PlayerCombatState.nextKickAt?`(LT_KICK)을 더해 재조립 carry로 넘기며, `quitGate.ts` 주석을 고친다(G1, D3·D7·D17, OQ8).
- **Tasks**:
  - [x] T3.1 — Write failing tests for step order and reject texts
    - 새 `combat/meleeSkillRules.test.ts`:
      - 사전 단계 순서표(행마다 `line`, 리터럴 배열): 기습 `['class','blind','weapon','wait','target','fighting','pvp','munkil','charm2']`(`command7.c:352-427`), 교란 `['class','target','pvp','wait']`(`command8.c:361-420`, 인자 없음은 클라이언트), 맹공 `['blind','class','target','fighting','pvp','wait']`(`:499-573`), 차기 `['blind','class','target','pvp','wait']`(`:1169-1238`). 규칙: 교란에 `blind` 없음, 교란·차기에 `fighting` 없음, `munkil`·`charm2`는 기습만.
      - 대상 질의 규칙: 차기만 EUC-KR 2바이트 미만 허용(`:1184-1197`), 나머지는 2바이트 미만 미해석.
      - 거부 문구 표(리터럴, 원본 줄): 클래스 3종(`command7.c:354` "도둑과 자객만 사용할 수 있는 기술입니다.", `command8.c:363` "권법가와 검사만 쓸수 있는 기술입니다.", `:1176` "권법가만 쓸수 있는 기술입니다."), 실명·인자 없음 4종, 무기(`command7.c:363`), 대상 없음 3종, 이미 적대(기습 "싸울 수 없습니다"·맹공 "싸우는 중입니다", MMALES 대명사 그/그녀), MUNKIL·MMGONL·MENONL 문구(기술별), 매혹2(`command7.c:425`), 플레이어 매혹 3종(§1.1.3). 대명사 행은 남성·여성 두 행씩.
      - `SKILL_PVP_RULES`: 네 기술 모두 `noKill` "이 방에서는 싸울 수 없습니다.", `defenderGood` "그 사용자는 선해서 보호받고 있습니다.", `attackerGood` 기습 "…다른 사람을 공격할 수 없습니다." / 그 외 "…다른 사용자를 공격할 수 없습니다.", `alignmentLevelCap` 없음, `lowLevelGuard: false`, `cooldownIncrement: 0`(D7).
      - `checkPvpGate(input, SKILL_PVP_RULES.kick)`에 공격자 level 200·선함 → `attackerGood` 거부(레벨 128 조건 없음 — 근접은 통과).
  - [x] T3.2 — Implement meleeSkillRules.ts with texts, step table, and PvP rules
    - `type MeleeSkillStep`, `MELEE_SKILL_STEPS: Record<MeleeSkill, readonly MeleeSkillStep[]>`, `MELEE_SKILL_TEXT: Record<MeleeSkill, …>`(대명사 문구는 `(male: boolean) => string`, 이름 문구는 `(name: string) => string`, 조사는 `을(를)`·`이(가)` 병기), `SKILL_PVP_RULES: Record<MeleeSkill, PvpRules>`. `pvp.ts`는 바꾸지 않는다(타입 `PvpRules`만 import). 각 문구 위에 `// command8.c:<줄>` 주석.
  - [x] T3.3 — Write failing tests for nextKickAt carry across reassembly
    - 새 `combat/assemblePlayerCombatState.kick.test.ts`: 최초 조립 결과에 `nextKickAt` 키 없음(부재 = 0), 등록 상태 `nextKickAt: 105`를 `toCarry` → 재조립하면 105 유지, `nextKickAt` 없는 상태의 `toCarry` 결과에 `nextKickAt` 키가 없음(`Object.keys`로 7개 단언), `nextAttackAt` 변경이 `nextKickAt`을 바꾸지 않음.
  - [x] T3.4 — Add optional nextKickAt to combat state and carry
    - `playerState.ts`: `nextKickAt?: number` — 원본 LT_KICK, 부재 = 0, 저장하지 않음, `nextCastAt`과 같은 가변 carve-out 주석. `createPlayerCombatState` 초기값에는 넣지 않는다(기존 리터럴 무변경).
    - `assemblePlayerCombatState.ts`: `CombatStateCarry`의 `Pick`에 `'nextKickAt'`, `toCarry`에 `...(state.nextKickAt !== undefined && { nextKickAt: state.nextKickAt })`(부재면 키를 만들지 않는다), 7필드 주석을 "가변 필드"로 고친다.
    - `world/quitGate.ts`: OQ1 대조 주석의 미이식 writer 목록에 기습·교란·맹공이 `nextAttackAt` writer임을 한 줄로 더한다(주석만).
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T3.1·T3.3의 새 케이스가 통과한다
  - [x] 원본 대조 — `grep -cE "line: 'command[78]\.c:[0-9]+'" packages/server/src/combat/meleeSkillRules.test.ts`가 15 이상이고, `grep -cE "도둑과 자객만 사용할 수 있는 기술입니다\.|권법가만 쓸수 있는 기술입니다\.|이 방에서는 싸울 수 없습니다\." packages/server/src/combat/meleeSkillRules.test.ts`가 3 이상이다
  - [x] `pvp.ts` 무변경 — 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
  - [x] `quitGate.ts`는 주석만 — `git diff -U0 HEAD -- packages/server/src/world/quitGate.ts | grep -E '^[-+][^-+]' | grep -vE '^[-+]\s*(\*|//)'`가 exit 1이고 출력이 없다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다(`PlayerCombatState`·`CombatStateCarry` 리터럴을 쓰는 기존 테스트가 수정 없이 통과)
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `playerState.ts` ≤ B + 12, `assemblePlayerCombatState.ts` ≤ B + 6, `quitGate.ts` ≤ B + 2, `combat/meleeSkillRules.ts` < 200
- **Done**: dcf28fe8de35ac7b9b2e178c1c2c5c6b592a795d
- **Commit**: `feat(server): 직업 전투 기술 규칙표와 차기 대기 슬롯을 더한다`
  ```
  네 기술의 사전 판정 순서, 거부·결과 문구, 기술용 PvP 규칙표(안전지대
  문구, 레벨 조건 없는 선악 검사, 대기 증분 없음)를 데이터로 둔다.
  차기 전용 대기 시각을 전투상태 선택 필드로 더해 재조립에도 이어지게
  하고, 일반 공격 대기 시각을 쓰는 원본 명령 목록 주석을 고친다.

  Refs #206
  ```

### [x] Story 4: 직업 전투 기술 와이어 등록과 프로토콜 번호
- **Type**: tdd
- **Goal**: shared에 `skill:melee` 명령과 세 이벤트 스키마를 두고 판별 union에 등록하며 `world:unveiled.cause`에 `'skill'`을 더하고 `PROTOCOL_VERSION`을 `BASE_V + 1`로 올리며, 컴파일러가 강제하는 클라이언트 망라 표(`errorLifetime`·`combatLogFilter`·`UNVEIL_TEXT`)에 행을 더한다(G2, D2·D9·D14·D15, 스펙 §3.2).
- **Tasks**:
  - [x] T4.1 — Write failing schema tests for melee skill command and events
    - 새 `protocol/meleeSkillWire.test.ts`(스키마는 `../index.js`에서 import):
      - 명령: 네 `skill` 값 통과, `'trip'` 거부, `target` 누락·빈 문자열 거부, `ordinal` 0·1.5 거부, `instanceId` 키 거부(D14), `id` 선택, 모르는 키 거부.
      - `skill:meleeResult`: `target` 판별 union(`creature{instanceId,name}`·`player{characterId,name}`) 통과, `damage` 음수·소수 거부, `skill: 'circle'`에 `died: true` 거부(refine), `correlationId` 키 거부.
      - `skill:meleeReceived`: `attacker: null` 통과, 이름 금지 문자 거부(`skill:selfBuffObserved` 선례), `attackerMale` 필수.
      - `skill:meleeObserved`: 피해 수치 키(`damage`) 거부, `actorMale` 필수, 교란 `died: true` 거부.
      - `clientCommandSchema`·`serverEventSchema`가 위 값을 통과시키고, `world:unveiled{cause:'skill'}` 통과.
    - 새 서버 테스트 `combat/meleeSkill.wire.test.ts`: shared `meleeSkillSchema.options`가 server `MELEE_SKILLS`와 같은 배열이다(키 목록 단일 출처 확인, selfBuff 선례).
    - 허용 목록(사유: 프로토콜 번호 bump): `protocol/version.test.ts`의 제목 문자열과 단언, `protocol/index.test.ts`의 버전 단언을 `BASE_V + 1`로. `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol`가 찾는 다른 버전 단언이 있으면 같은 사유로 허용 목록에 더하고 보고서에 적는다.
  - [x] T4.2 — Add melee skill schemas to skillCommands.ts and skillEvents.ts
    - `skillCommands.ts`: `meleeSkillSchema = z.enum(['backstab','circle','bash','kick'])`, `meleeSkillCommandSchema = z.strictObject({ type: z.literal('skill:melee'), skill: meleeSkillSchema, ...targetOrdinalPayloadSchema.shape, id: z.string().optional() })`(대상 필수, `progress:teach` 선례). 머리 주석에 이 토픽 항목 한 문단.
    - `skillEvents.ts`: `meleeTargetSchema`(판별 union), `meleeSkillResultEventSchema`·`meleeSkillReceivedEventSchema`·`meleeSkillObservedEventSchema`(`actorSchema` 재사용, `damage: z.number().int().nonnegative()`, 교란 `died` refine). 필드는 스펙 §3.2 표 그대로.
  - [x] T4.3 — Register melee skill wire in unions and bump the protocol version
    - `commands.ts`·`events.ts`·`protocol/index.ts`: "Implementation Prerequisites"의 자리에 항목만 더한다. `unveilCauseSchema`에 `'skill'`과 주석(기습·교란·맹공·차기, "드러납니다" 시제).
    - `version.ts`: `PROTOCOL_VERSION`을 `BASE_V + 1`로, 머리 주석에 이 토픽 항목(명령 1·이벤트 3·`unveil 'skill'`, D15 재번호 규칙) 한 문단.
  - [x] T4.4 — Classify new events in client exhaustive tables
    - `transport/errorLifetime.ts`: `skill:meleeResult`만 `true`(본인 요청의 결과), `skill:meleeReceived`·`skill:meleeObserved`는 `false`. `components/combatLogFilter.ts`: 셋 다 `true`(전투 로그), 머리 주석 목록에 세 이름. `components/describeEvent.ts`: `UNVEIL_TEXT.skill = { self: '당신의 모습이 서서히 드러납니다.', room: (actor) => \`${actor}의 모습이 서서히 드러납니다.\` }`(D9).
    - 허용 목록(사유: `Record<ServerEvent['type'], …>` 망라 표 — 이벤트 타입 추가): `transport/errorLifetime.test.ts`의 해제/비해제 이벤트 목록 세 줄, `components/combatLogFilter.test.ts`의 `EXPECTED` 표 세 줄과 표본 이벤트 표 세 항목.
    - 새 `components/describeEvent.unveiledSkill.test.ts`: `cause: 'skill'` 본인·방 문구 리터럴 단언. 기존 `describeEvent.unveiled.test.ts`는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`·`pnpm --filter server test`·`pnpm --filter client test`가 exit 0이고 T4.1·T4.4의 새 케이스가 통과한다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `grep -cE "meleeSkillCommandSchema" packages/shared/src/protocol/commands.ts`가 2 이상이고, `grep -cE "skillEvents\.meleeSkill(Result|Received|Observed)EventSchema" packages/shared/src/protocol/events.ts`가 3이다
  - [x] 항목 추가만 — `git diff -U0 HEAD -- packages/shared/src/protocol/events.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/describeEvent.ts | grep -cE '^-[^-]'`가 0을 출력한다
  - [x] 허용 목록 준수 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 `version.test.ts`·`index.test.ts`·`errorLifetime.test.ts`·`combatLogFilter.test.ts`(와 T4.1에서 보고서에 더한 버전 단언 파일)의 부분집합이다
  - [x] `pnpm --filter shared build` 뒤 세 패키지 `type-check`·`lint`가 exit 0이다
  - [x] 줄 수 기준 `commands.ts` ≤ B + 5, `events.ts` ≤ B + 6, `protocol/index.ts` ≤ B + 10, `version.ts` ≤ B + 8, `errorLifetime.ts` ≤ B + 5, `combatLogFilter.ts` ≤ B + 5, `describeEvent.ts` ≤ B + 5, `skillCommands.ts`·`skillEvents.ts`는 각각 400 미만
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: b5d22edb5cd1e088fd93937ca6a4c02de38066a0
- **Commit**: `feat(shared): 직업 전투 기술 명령·이벤트를 와이어에 등록한다`
  ```
  기습·교란·맹공·차기를 지목하는 명령 하나와 본인 결과·사람 피해자·
  같은 방 관찰 이벤트 셋, 투명 해제 원인 값 하나를 판별 유니온에 넣고,
  새 type을 모르는 상대와 섞이지 않도록 프로토콜 버전을 병합 직전
  develop 값보다 하나 올린다. 클라이언트 이벤트 분류표와 투명 해제
  문구표에 행을 더한다.

  Refs #206
  ```

### [x] Story 5: (2a) 몬스터 대상 실행 모듈
- **Type**: tdd
- **Goal**: 새 `ws/handlers/meleeSkillCreature.ts`의 `executeCreatureMeleeSkill(deps, prepared)`가 스펙 §3.3 실행 순서표대로 해제·전투상태 재조립·대기 소모·몬스터 거부·적대 등록·굴림·피해·원장·혼동·처치·통지·되쓰기를 하고, 새 `ws/handlers/meleeSkillEvents.ts`가 세 이벤트를 한 함수씩으로 짓는다(G1, D4·D5·D10·D11·D18, OQ1·OQ4·OQ7).
- **Tasks**:
  - [x] T5.1 — Write failing executor tests for order, waits, and rejects
    - 새 `ws/handlers/meleeSkillCreature.test.ts`(`selfBuff.testutil.ts`·`attack` 테스트의 fake deps 패턴, 스크립트 rng). 입력은 사전 단계를 모두 통과한 준비값(`{ actor, command, now, room, live, flags, registered, creature }`)이다(다층 guard 원칙 — 실행 단계 거부는 사전 단계 통과 입력으로).
      - 기습: 투명 해제 → 재조립·등록 → `nextAttackAt = now + (민첩 > 18 ? 1 : 2)` → `registerEnemy` → MMGONL·MENONL(클래스 조건 없음, 무기 adjustment < 1) 거부 시 응답 `[...lead, error{rule_rejected}]`만, 적대 등록됨·대기 소모·**은신 유지**(`releaseStealth` 미호출), 관찰자 송신 없음(OQ1). 통과 시 은신 해제 → 굴림. 비은신이면 1d20 20에서도 빗맞음·`nextAttackAt = now + interval*3`.
      - 교란: 은신 → 투명 해제 → 재조립 → MUNKIL 거부 시 응답 `[world:unveiled{cause:'skill'}, error]`, `revealed` presence 송신됨, `nextAttackAt`은 등록 전 값 그대로, 적대 미등록(OQ4). 성공 → MBEFUD·`befuddledUntil = now + 지속`(`applyDebuffToCreature` 경유), `nextAttackAt = now + 2`, 실패 → 3. 교란은 `damage: 0`·`died: false`.
      - 맹공: 재조립 → `nextAttackAt = now + 1` → 해제 → MUNKIL·MMGONL·MENONL 거부 시 적대 **미등록**·대기 소모. 명중 → MBEFUD(`mrand(5,8)`)·피해·원장 `m`(검사 보정 전).
      - 차기: `nextKickAt = now + 2`(`nextAttackAt` 불변) → 해제 → MENONL은 `class < CARETAKER`일 때만 → 명중이면 `nextKickAt = now + 3`.
      - 피해 적용: `applyCombatantDamage`·`accumulateDamage(ledgers.for(instanceId), id, m)`, 대상 `class > CARETAKER`면 1, 대상 hp < 1(사망 취소 상태)이면 피해·원장·사망 없이 빗맞음 응답(D10).
      - 처치: `forgetCharmOnKill` → `fireCreatureDeath` 1회(`withOpenerAwards` 안) → 기여자 통지(공격자 제외) → 관찰자 `skill:meleeObserved{died:true}` → `world:room`. 공격자 응답 `[...lead, skill:meleeResult{died:true}, character:stats, world:room]`이고 `character:stats`의 경험치가 사망 seam이 등록한 문서 값이다(재조회 선례).
      - OQ7: 굴림까지 간 모든 결과(교란 실패 포함)에 `character:stats`가 붙고, 실행 단계 거부(MMGONL 등)에는 붙지 않는다.
      - 관찰자: `actorMale = gender === 1`, 성별 미설정 → false(OQ3).
      - 무기 마모·숙련 미적립(D11): 착용 무기 `shotscur`·숙련 필드가 실행 뒤 그대로.
  - [x] T5.2 — Write failing tests for melee skill event builders
    - 새 `ws/handlers/meleeSkillEvents.test.ts`: 세 빌더 결과가 `serverEventSchema.safeParse` 통과, 관찰자 이벤트에 `damage` 키 없음, 교란 `died` 항상 false, 키 집합 완전 일치(`Object.keys(...).sort()`).
  - [x] T5.3 — Implement meleeSkillEvents.ts and meleeSkillCreature.ts
    - `meleeSkillEvents.ts`: `buildMeleeResult`·`buildMeleeReceived`·`buildMeleeObserved` — 이벤트 타입은 `Extract<ServerEvent, …>`로 파생, 반환 타입 명시(`attackCommon.ts` `toWireAttack` 선례).
    - `meleeSkillCreature.ts`: 기술별 실행 순서를 `Record<MeleeSkill, …>` 함수 표로 두고 공통 단계(해제·재조립·처치·되쓰기)는 함수로 공유한다. 재조립은 `assemblePlayerCombatState(current, combatFlags, toCarry(registered))` + `combatRegistry.register`. 투명 해제는 `releaseInvisibility(id, 'skill')`, 해제 문구 선두는 `unveiledLead(..., 'skill', ...)`. 기습 은신 판정은 사전 단계 `flags`의 PHIDDN 스냅샷. 되쓰기는 `writeBackVitals`(attackCommon export)로 하고, 재조회 실패는 `[...lead, error{internal}]`. 머리 주석에 실행 순서표와 원본 줄(`command7.c:428-520`, `command8.c:422-473·575-699·1240-1332`)을 적는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T5.1·T5.2의 새 케이스가 통과한다
  - [x] 대기 소모 표 — `grep -cE "nextKickAt|nextAttackAt" packages/server/src/ws/handlers/meleeSkillCreature.test.ts`가 10 이상이다
  - [x] `grep -nE "applyDebuffToCreature" packages/server/src/ws/handlers/meleeSkillCreature.ts`가 1줄 이상이고 `grep -nE "releaseInvisibility\([^)]*'skill'" packages/server/src/ws/handlers/meleeSkillCreature.ts`가 1줄 이상이다
  - [x] 라우터 미등록 — `grep -nE "skill:melee" packages/server/src/ws/router.ts`가 exit 1이고 출력이 없다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 새 파일은 각각 400줄 미만, `meleeSkillEvents.ts` < 200
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`attack.ts`·`attackCommon.ts`·`castDebuff.ts`·`invisibilityRelease.ts`·`withOpenerAwards.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 7846454c968fa5657ae269b3b07686ff9a8f5c87
- **Commit**: `feat(server): 직업 전투 기술의 몬스터 대상 실행을 더한다`
  ```
  기습·교란·맹공·차기가 몬스터를 지목했을 때 원본 순서대로 은신·투명을
  풀고 전투상태를 다시 세워 대기 시각을 쓰며, 무적 몬스터 거부, 적대
  등록, 명중·피해·원장, 교란·맹공의 혼동, 처치 보상과 기여자·관찰자
  통지, 체력 되쓰기를 하는 실행 모듈과 이벤트 빌더를 둔다. 무기 마모와
  숙련은 근접 공격처럼 옮기지 않는다.

  Refs #206
  ```

### [x] Story 6: (2a) 사전 단계 핸들러와 라우터 등록
- **Type**: tdd
- **Goal**: 새 `ws/handlers/meleeSkill.ts`의 `createMeleeSkillHandler(deps: AttackHandlerDeps)`가 공통 전처리 뒤 `MELEE_SKILL_STEPS[skill]` 순서로 부작용 없는 사전 단계를 실행하고 몬스터 대상을 실행 모듈에 넘기며, 라우터·deps가 `skill:melee`를 등록하고, 실소켓 통합 테스트가 몬스터 경로를 고정한다(G1·G2, D3·D12·D13, OQ8). 이 Story에서 사람 이름 질의는 기술별 "그런 …없습니다" 문구로 거부된다(2a 상태, Story 9가 연다).
- **Tasks**:
  - [x] T6.1 — Write failing handler tests for per-skill step order
    - 새 `ws/handlers/meleeSkill.test.ts`(fake deps). 각 거부 케이스는 앞 단계를 모두 통과하는 입력으로 쓰고(다층 guard 원칙), 거부 응답은 `error{rule_rejected, 원문, correlationId: id}`이며 은신·투명·대기·적대·등록 전투상태가 바뀌지 않는다(부작용 없음 단언).
      - 기습: 클래스 거부가 실명보다 먼저(실명 + 비자격 → 클래스 문구), 실명 → "누구를 기습하시려구요?", 무기 없음·type 2(둔기) → 무기 문구, 대기 미도래 → `pleaseWaitMessage`(대상 해석 앞 — 없는 대상이어도 대기 문구), 몬스터 이미 적대 → "싸울 수 없습니다"(대명사), MUNKIL → 해칠수 없습니다(해제 앞, `world:unveiled` 없음), 매혹2(공격자 매혹 중 ∧ 몬스터 이름이 `charmList`에 있음) 거부.
      - 교란: 클래스, 대상 없음 "그런것은 여기 없습니다.", 대기 미도래가 대상 해석 **뒤**(없는 대상 → 대상 문구), 이미 적대여도 통과(전투 중 사용), 실명이어도 사전 단계 통과.
      - 맹공: 실명이 클래스보다 먼저, 이미 적대 → "싸우는 중입니다", 대기 미도래가 대상 뒤.
      - 차기: 대기 슬롯이 `nextKickAt`(`nextAttackAt` 미도래여도 통과, `nextKickAt` 미도래면 거부), 한 바이트 질의 `a`가 몬스터를 해석(2바이트 검사 없음).
      - 질의 2바이트 미만(기습·교란·맹공)·자기 이름 → 기술별 대상 없음 문구.
      - 2a 상태: 같은 방 사람 이름 → 기술별 대상 없음 문구(Story 9가 이 행을 사람 실행으로 바꾼다 — 이 행은 Story 9 허용 목록에 있다).
      - 라이브 미등록·방 미해석 → `error{internal}`. 다른 `type` → `undefined`.
      - 미등록 전투상태(첫 사용) → 대기 게이트 없음.
  - [x] T6.2 — Implement createMeleeSkillHandler pre-stage in meleeSkill.ts
    - 공통 전처리(`now` 1회 → 라이브 → `composeCharacterFlags` 1회 → 방 → 등록 전투상태) 뒤 단계 함수 표 `Record<MeleeSkillStep, StepFn>`를 `MELEE_SKILL_STEPS[skill]` 순서로 실행한다. 단계는 읽기만 한다. 대상 해석은 `resolveRoomCreature`(공격자 flags로 가시성)·`eucKrByteLength`. 무기 종류는 `findWieldedPair(pairObjects(live.inventory))?.template.type ∈ {0,1}`. 대기 슬롯은 `MELEE_SKILL_SLOT`으로 `nextAttackAt` 또는 `nextKickAt ?? 0`, 남은 초는 `Math.ceil`. 사전 단계 통과 시 `executeCreatureMeleeSkill`에 준비값을 넘긴다. 머리 주석에 사전/실행 경계(OQ8)와 원본 줄을 적는다.
  - [x] T6.3 — Register skill:melee in router and command registry deps
    - `ws/router.ts`: import 한 줄, `GameCommandDeps.meleeSkill?: AttackHandlerDeps`(문서 주석 한 줄), `selfBuff` 블록 바로 뒤 `if (deps?.meleeSkill !== undefined) registry.set('skill:melee', createMeleeSkillHandler(deps.meleeSkill))` 블록.
    - `ws/commandRegistryDeps.ts`: `selfBuff:` 줄 바로 뒤 `meleeSkill: wiring.attackDeps,` 한 줄. 머리 주석의 규칙 명령 목록에 `meleeSkill`을 같은 줄 안에서 더한다.
    - 새 `ws/router.meleeSkill.test.ts`: deps 없으면 `rejected{unknown_type}`, 있으면 디스패치, `skill:melee{skill:'trip', id:'x'}` → `rejected{bad_payload, correlationId:'x'}`.
  - [x] T6.4 — Add live-world integration tests for creature targets
    - 새 `ws/meleeSkillLiveWorld.integration.test.ts`(`selfBuffLiveWorld.integration.test.ts`·`upDmgLiveWorld.testutil.ts` 하네스, 고정 rng):
      - 권법가 `고블린 맹공` 명중 → 응답 `[skill:meleeResult, character:stats]`, 몬스터 `enemies`에 공격자, MBEFUD·`befuddledUntil` 설정 → 다음 `combatTick`의 몬스터 반격 피해가 `monsterDamage` 1/3 규칙으로 줄어든다.
      - 도둑(은신 상태) `기습` 처치 → `fireCreatureDeath` 경로로 경험치 증가가 공격자 `character:stats`에 보이고, 같은 방 관찰자가 `skill:meleeObserved{died:true}` → `world:room`을 받는다.
      - 같은 연결에서 차기 직후 `combat:attack`이 대기 거부 없이 통과(슬롯 독립).
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T6.1·T6.3·T6.4의 새 케이스가 통과한다
  - [x] 단계 순서 원문 — `grep -cE "누구를 기습하시려구요\?|그런것은 여기 없습니다\.|싸우는 중입니다|권법가만 쓸수 있는 기술입니다\." packages/server/src/ws/handlers/meleeSkill.test.ts`가 4 이상이다
  - [x] `grep -cE "'skill:melee'" packages/server/src/ws/router.ts`가 1이고, `git diff -U0 HEAD -- packages/server/src/ws/commandRegistryDeps.ts | grep -cE '^\+[^+]'`가 2 이하다
  - [x] `git diff -U0 HEAD -- packages/server/src/ws/router.ts`의 hunk가 import 한 줄, deps 필드·주석, `selfBuff` 블록 뒤 새 블록뿐이다(Story 보고서에 hunk 목록)
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `router.ts` ≤ B + 6, `commandRegistryDeps.ts` ≤ B + 2, `meleeSkill.ts` < 400
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`plugin.ts`·`liveWorldWiring.ts`·`sessionFsm.ts`·`combatHandlerDeps.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 5f838778683c8c87c87a5d02b89ee0fe021d50cb
- **Commit**: `feat(server): 직업 전투 기술 명령을 몬스터 대상으로 연결한다`
  ```
  기습·교란·맹공·차기 명령이 원본 기술별 순서로 클래스·실명·무기·대기·
  대상·이미 싸우는 중·무적 몬스터·매혹 판정을 부작용 없이 먼저 하고,
  통과하면 몬스터 대상 실행으로 넘긴다. 라우터와 명령 의존성 묶음에
  근접 공격 의존성을 그대로 연결한다. 사람 대상은 아직 대상 없음으로
  답한다.

  Refs #206
  ```

### [x] Story 7: (2a) 클라이언트 입력 해석과 결과 문구
- **Type**: tdd
- **Goal**: 입력란 `<대상>[ 서수] <동사>`(SOV)로 친 네 동사가 `skill:melee`로 해석되고(인자 없음·서수 범위 밖은 기술별 원문 로컬 거부), 세 이벤트가 스펙 §1.1.2 원문으로 보인다(G2, D12).
- **Tasks**:
  - [x] T7.1 — Write failing tests for interpretMeleeSkillCommand
    - 새 `commandLine/interpretMeleeSkillCommand.test.ts`(원본 줄 + 리터럴): `고블린 기습` → `{type:'skill:melee', skill:'backstab', target:'고블린'}`, `고블린 2 맹공` → `ordinal: 2`, `철수 차기` → `kick`, 인자 없음 → 기습 "누구를 기습하시려구요?"(`command7.c:358`), 교란 "누구를 교란시키려구요?"(`command8.c:353`), 맹공 "누굴 때립니까?"(`:500`), 차기 "누굴 공격합니까?"(`:1170`). 와이어 범위 밖 서수 → 기습 "그런건 여기 없어요.", 교란 "그런것은 여기 없습니다.", 맹공·차기 "그런 것은 여기 없습니다.". 모든 `command` 결과가 `clientCommandSchema` 통과(fast-check: 임의 대상 단어·서수).
    - 새 `commandLine/interpretCommandLine.melee.test.ts`: `interpretCommandLine('고블린 기습')` 등 네 동사가 passthrough가 아니다. 기존 `interpretCommandLine.test.ts`는 바꾸지 않는다.
  - [x] T7.2 — Implement interpretMeleeSkillCommand and register four verbs
    - `interpretMeleeSkillCommand(skill, parsed)`: `toArgNameForm`·`truncateTarget`(`interpretTeachCommand.ts` 선례), 로컬 거부 상수 `MELEE_LOCAL_REJECT: Record<MeleeSkill, { missingTarget; targetNotFound }>`. 머리 주석에 D12 알려진 차이(기습 비자격 사용자가 인자 없이 치면 원본은 클래스 문구).
    - `interpretCommandLine.ts`: `['meditate', …]` 줄 바로 뒤 `['backstab', …]`·`['circle', …]`·`['bash', …]`·`['kick', …]`와 import 한 줄.
  - [x] T7.3 — Write failing tests for describeMeleeSkillEvent texts
    - 새 `components/describeMeleeSkillEvent.test.ts`: §1.1.2 표 전체(기술 × 본인/피해자/관찰자 × 명중/실패, 리터럴, 원본 줄), 기습 선행 문구가 명중·빗맞음 문구 앞에 붙음(본인·피해자·관찰자), 기습 빗맞음 대명사 `attackerMale`·`actorMale` true "그가" / false "그녀가", 처치 줄 "당신은 X을(를) 죽였습니다."·"A이(가) X을(를) 죽였습니다.", `attacker: null`의 이름 표기는 `combat:pvpReceived` 문구의 미해석 선례와 같다. `describeEvent(event)`가 세 이벤트에 `undefined`가 아닌 문구를 돌려준다.
  - [x] T7.4 — Implement describeMeleeSkillEvent and delegate from describeSkillEvent
    - 새 `components/describeMeleeSkillEvent.ts`: `Record<MeleeSkill, …>` 문구 표, 두 줄 원문은 `describeSkillEvent.ts` 선례대로 공백으로 잇는다. `describeSkillEvent.ts`의 `switch`에 세 `case`가 새 함수로 위임한다.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T7.1·T7.3의 새 케이스가 통과한다
  - [x] 원문 — `grep -cE "누구를 교란시키려구요\?|누굴 때립니까\?|누굴 공격합니까\?|그런건 여기 없어요\." packages/client/src/commandLine/interpretMeleeSkillCommand.test.ts`가 4 이상이고, `grep -cE "옆구리를 쿡~ 찌릅니다\.|발차기로|맹공을 가했습니다\.|교란시킵니다\." packages/client/src/components/describeMeleeSkillEvent.test.ts`가 4 이상이다
  - [x] `grep -cE "\['(backstab|circle|bash|kick)'," packages/client/src/commandLine/interpretCommandLine.ts`가 4이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 줄 수 기준 `interpretCommandLine.ts` ≤ B + 6, `describeSkillEvent.ts` ≤ B + 8, `interpretMeleeSkillCommand.ts` < 120, `describeMeleeSkillEvent.ts` < 250
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: b439b3677d20e4179692145d70cc9b7a31e08d84
- **Commit**: `feat(client): 기습·교란·맹공·차기 입력과 결과 문구를 더한다`
  ```
  입력란에서 대상과 서수를 앞에 두고 친 네 동사를 직업 전투 기술
  명령으로 풀고, 대상 없이 치거나 서수가 범위 밖이면 기술별 원문으로
  바로 알린다. 본인 결과·사람 피해자·같은 방 관찰 이벤트를 원본 문구로
  보여 준다.

  Refs #206
  ```

### [x] Story 8: (2b) 사람 대상 실행 모듈
- **Type**: tdd
- **Goal**: 새 `ws/handlers/meleeSkillPlayer.ts`의 `executePlayerMeleeSkill(deps, prepared)`가 피해자 재조립(`refreshCombatState`)으로 시작해 기술별 실행 순서대로 해제·공격자 재조립·대기 소모·굴림·피해를 하고, 피해자 `skill:meleeReceived` → 관찰자 `skill:meleeObserved` → 생존 되쓰기 또는 PvP 사망(`firePvpDeath` → `notifyPlayerDeath{killerId}`)을 처리한다(G1, D7·D8·D10·D16, OQ6·OQ8).
- **Tasks**:
  - [x] T8.1 — Write failing executor tests for player targets
    - 새 `ws/handlers/meleeSkillPlayer.test.ts`(fake deps, 스크립트 rng, 사전 단계 통과 준비값):
      - 실행 시작에 피해자 `refreshCombatState` 1회, 결과 없음 → `[...lead, error{internal}]`(대기는 기술 순서상 이미 소모됐을 수 있음).
      - 명중 임계가 재조립된 피해자 `armor`를 쓴다. PvP 증분 0 — 성공 뒤 `nextAttackAt`이 기술 간격 그대로(근접 +3 없음).
      - 생존: 피해자 `skill:meleeReceived{attackerMale, damage}` → 피해자 `character:stats`, 관찰자 `skill:meleeObserved`(공격자·피해자 제외, 피해자를 못 보는 관찰자 제외), 공격자 반환 `[...lead, skill:meleeResult, character:stats]`. 피해자 문서 hp가 `hpCurrent`로 되쓰인다.
      - 교란 사람 대상: 성공·실패 모두 `nextAttackAt = now + 2 / 3`(OQ6), 피해자 `befuddledUntil`·flags·`nextAttackAt` 불변(혼동 없음).
      - 사망: 공격자 이벤트 push(반환 `undefined`) → `notifyPlayerDeath`가 `killerId: attackerId`로 호출되고 `firePvpDeath(dead, room, now, attackerId)` 1회. 공격자 재조회 실패(라이브 제거)여도 피해자 사망 처리가 실행된다(격리).
      - 피해자 hp < 1(사망 취소 상태) → 피해·사망 없이 빗맞음(D10).
      - 피해자에게 투명한 공격자 → `attacker: null`(실제로는 해제 뒤라 대상 아님을 주석으로).
  - [x] T8.2 — Implement meleeSkillPlayer.ts executor
    - `attackPlayer.ts`의 구조(`notifyVictimAndObservers`·`finishSurvivedPvp`·`pushAttackerDeathEvents`)를 따르되 파일을 import하지 않고 `writeBackVitals`·`refreshCombatState`·`broadcastToObservers`·`actorRefFor`·`isolateCall`·`notifyPlayerDeath`를 직접 쓴다. 공격자 쪽 해제·재조립·대기 단계는 Story 5와 공유하는 함수로 부른다(필요하면 `meleeSkillCreature.ts`의 공통 단계를 새 `meleeSkillExecCommon.ts`로 옮긴다 — 행위 불변, Story 5 테스트 무변경). 머리 주석에 사망 갈래 push 순서(스펙 §3.2 수신자별 순서표)와 D16을 적는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T8.1의 새 케이스가 통과한다
  - [x] `grep -nE "killerId: attackerId|killerId: actor" packages/server/src/ws/handlers/meleeSkillPlayer.ts`가 1줄 이상이다
  - [x] 사람 대상 혼동 없음 — `grep -nE "applyDebuffToCreature|MBEFUD" packages/server/src/ws/handlers/meleeSkillPlayer.ts`가 exit 1이고 출력이 없다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다(Story 5·6 테스트 포함)
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 새 파일은 각각 400줄 미만이고, 공통 단계를 옮겼으면 `meleeSkillCreature.ts`도 400 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`attackPlayer.ts`·`playerDeathNotice.ts`·`refreshCombatState.ts`·`assembleDeathSeams.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: f13e6cb2ff99077006ad27c3d85abb8e602066f0
- **Commit**: `feat(server): 직업 전투 기술의 사람 대상 실행을 더한다`
  ```
  사람을 지목한 기술이 피해자 전투상태를 다시 세운 뒤 원본 순서대로
  은신·투명 해제, 대기 소모, 명중·피해를 하고, 피해자·관찰자에게 결과를
  알린다. 피해자가 살면 체력을 되쓰고, 죽으면 사람에게 죽은 사망 처리와
  처치자를 담은 사망 통지를 공격자 쪽 실패와 무관하게 실행한다. 사람
  대상에는 혼동을 남기지 않는다.

  Refs #206
  ```

### [x] Story 9: (2b) 사람 대상 사전 단계 연결과 PvP 통합 테스트
- **Type**: tdd
- **Goal**: 사전 단계 핸들러의 대상 해석에 사람 2단을 더하고 `pvp` 단계(피해자 조회 → 합성 flags로 `checkPvpGate(…, SKILL_PVP_RULES[skill])` → 플레이어 매혹 거부)와 기습 `charm2`의 사람 갈래를 실행한 뒤 사람 실행 모듈로 넘기며, 실소켓 통합 테스트가 PvP 처치와 사망 공지 처치자 이름을 고정한다(G1·G3, D7·D8·D16, OQ2·OQ8·OQ9).
- **Tasks**:
  - [x] T9.1 — Write failing handler tests for player pre-stage gates
    - 새 `ws/handlers/meleeSkill.pvp.test.ts`(부작용 없음 단언 — 거부 시 공격자 은신·투명·대기, 피해자 등록 전투상태 객체가 그대로):
      - 해석: 몬스터 먼저, 없으면 사람(공격자에게 투명한 사람 제외), 자기 → 대상 없음, 차기는 1바이트 사람 질의 허용.
      - PvP: RNOKIL "이 방에서는 싸울 수 없습니다."(네 기술), 공격자 선함 → 기습 "…다른 사람을…", 교란·맹공·차기 "…다른 사용자를…", 피해자 선함 "그 사용자는 선해서 보호받고 있습니다.", 공격자 level 200도 선악 검사(레벨 128 조건 없음), RSUVIV 방은 선악 생략.
      - 피해자 PCHAOS 판정은 `composeCharacterFlags(victim.character, now)` 기준 — 피해자 등록 전투상태 flags가 옛 값이어도 문서 값으로 판정하고, 사전 단계에서 `combatRegistry.register`가 호출되지 않는다(OQ8).
      - 매혹(D8·OQ2): 기습은 **공격자** `charmedUntil >= now` ∧ 피해자 `charmedPlayers`에 공격자 → "당신은 X을(를) 아끼기 때문에 그를 해칠 수 없습니다."; 교란·맹공·차기는 **피해자** `charmedUntil >= now` ∧ 피해자 `charmedPlayers`에 공격자 → 기술별 문구. 같은 상황에서 반대 쪽이 매혹 중이면 통과함을 기술마다 한 행씩. 매혹 목록 정리(`removePlayerCharm`)가 일어나지 않는다.
      - 기습 `charm2` 사람 갈래: 공격자 매혹 중 ∧ 공격자 `charmedPlayers`에 피해자 → "당신은  X를  너무 좋아해서   그렇게 할 용기가   나지 않는군요."(원문 공백 그대로).
      - 순서: 교란 대기 미도래 + PvP 거부 → PvP 문구(대기는 PvP 뒤), 기습 대기 미도래 + PvP 거부 → 대기 문구(대기가 대상 앞).
      - 피해자 라이브·전투상태 미등록 → `error{internal}`.
    - 허용 목록(사유: 2a 상태 행 교체 — Story 6이 예고): `ws/handlers/meleeSkill.test.ts`의 "같은 방 사람 이름 → 대상 없음" 한 행을 삭제한다(사람 해석 행은 새 파일에 있다).
  - [x] T9.2 — Add player resolution and PvP pre-stage to meleeSkill.ts
    - `target` 단계에 `resolveRoomPlayer(room, query, { characterId, flags }, ordinal)`, `pvp` 단계(피해자 `liveRegistry.get`·`combatRegistry.get` → `checkPvpGate({ attacker: { flags, level }, defender: { flags: composeCharacterFlags(victim.character, now), level: victim.character.level }, room, checkWarResult: checkWar(...) }, SKILL_PVP_RULES[skill])` → 매혹), `charm2` 사람 갈래를 더하고, 사람 대상이면 `executePlayerMeleeSkill`로 넘긴다. 사전 단계에서 등록·되쓰기를 하지 않는다.
  - [x] T9.3 — Add PvP live-world tests including the death notice killer
    - 새 `ws/meleeSkillPvpLiveWorld.integration.test.ts`(`pvpLiveWorld.integration.test.ts`·`multiAccountLiveWorld.testutil.ts` 하네스, 세 계정, 고정 rng, 대련장 아닌 PCHAOS 양측):
      - 권법가가 `철수 차기`로 처치 → 공격자 `skill:meleeResult{died:true}` → `character:stats` → 피해자 퇴장 presence → `world:room`(push 순서), 피해자 `skill:meleeReceived{died:true}` → `chat:notice{died}`의 처치자 이름이 공격자 이름(`killer: { kind: 'player', name: <공격자 이름> }`) → 부활 알림 → `inventory:snapshot{death}` → `character:stats`, 관찰자 `skill:meleeObserved{died:true}` → 피해자 퇴장 presence → `world:room`. 관찰자도 같은 처치자 이름의 사망 공지를 받는다(소셜 공지 수신 범위대로).
      - 검사 `맹공` 생존 → 피해자 체력이 줄어든 `character:stats`, 피해자에게 혼동 없음.
      - 안전지대 방에서 `기습` → 공격자만 `error{rule_rejected, "이 방에서는 싸울 수 없습니다."}`, 피해자·관찰자 수신 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T9.1·T9.3의 새 케이스가 통과한다
  - [x] OQ9 — `grep -nE "killer" packages/server/src/ws/meleeSkillPvpLiveWorld.integration.test.ts`가 1줄 이상이고, 그 단언이 공격자 캐릭터 이름 리터럴과 비교한다(Story 보고서에 단언 줄 인용)
  - [x] PvP 원문 — `grep -cE "이 방에서는 싸울 수 없습니다\.|다른 사람을 공격할 수 없습니다\.|다른 사용자를 공격할 수 없습니다\.|선해서 보호받고 있습니다\." packages/server/src/ws/handlers/meleeSkill.pvp.test.ts`가 4 이상이다
  - [x] 허용 목록 준수 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 `packages/server/src/ws/handlers/meleeSkill.test.ts` 하나이거나 없고, 그 파일의 diff는 삭제 줄만 있다(`git diff -U0 HEAD -- packages/server/src/ws/handlers/meleeSkill.test.ts | grep -cE '^\+[^+]'`가 0)
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `meleeSkill.ts` < 400, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`pvp.ts`·`charmList.ts`·`playerDeathNotice.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: de2056689465aab9dcaa4d105d12329fb57495d2
- **Commit**: `feat(server): 직업 전투 기술 명령을 사람 대상으로 연결한다`
  ```
  기습·교란·맹공·차기가 같은 방 사람도 지목하게 하고, 원본 순서대로
  안전지대·선악(레벨 조건 없음)·패거리 판정과 기술별 매혹 거부를 대기
  소모와 은신 해제 전에 부작용 없이 한 뒤 사람 대상 실행으로 넘긴다.
  사람을 처치하면 사망 공지에 처치자 이름이 실리는지 실소켓으로
  확인한다.

  Refs #206
  ```

### [ ] Story 10: 직업 전투 기술 기준 문서
- **Type**: config
- **Goal**: 진입 문서 `docs/specs/class-skills.md`에 "직업 전투 기술" 절을 더하고, `combat.md`·`transport-protocol.md`·`magic.md`·`glossary.md`에 최소 항목만 더한다(G3, D19, 스펙 §7).
- **Tasks**:
  - [ ] T10.1 — Add the melee attack skills section to class-skills.md
    - 개요 표 순서 2 행을 "구현"으로 고치고 새 절: 네 기술 클래스·명령 표(원본 `global.c:316·321·322·387`), 기술별 판정 순서표(§1.1.1 요약 + 사전/실행 경계, OQ8), 성공률·임계·피해·지속·대기 식, 대기 슬롯(`nextAttackAt`·`nextKickAt`), 혼동 재사용(D18), 와이어(`skill:melee`·세 이벤트·`unveil 'skill'`, 버전 `BASE_V + 1` 실제 값), 수신자별 순서표, 알려진 차이(OQ1 기습 거부 시 찌르기 문구·관찰 통지 없음, OQ2 교란·맹공·차기의 피해자 매혹 조건 as-shipped, OQ3 성별 미설정 → "그녀가", D11 무기 마모·숙련 미이식, 차기 체력 막대 없음, D12 기습 인자 없음 문구, 사람 대상 혼동 없음), 소스 위치 표.
  - [ ] T10.2 — Update combat, transport-protocol, magic, and glossary docs
    - `combat.md`: "근접 공격의 사람 대상" 절의 "백스탭·서클·후려치기·발차기 … 명령 자체가 없다" 문장을 class-skills 절 링크로 교체, 라이브 전투상태 필드 목록에 `nextKickAt` 한 줄.
    - `transport-protocol.md`: 버전 줄을 `version.ts` 값으로, 이력 한 줄(병합 순서대로 소셜·줄임말 줄 뒤), class-skills 링크.
    - `magic.md`: 혼동(MBEFUD) 절에 교란·맹공이 같은 필드를 쓴다는 한 줄과 링크.
    - `docs/glossary.md`: 직업 전투 기술(기습·교란·맹공·차기, 코드 `backstab`·`circle`·`bash`·`kick`, 와이어 `skill:melee`).
- **Completion Criteria**:
  - [ ] `grep -cE "skill:melee(Result|Received|Observed)?" docs/specs/class-skills.md`가 4 이상이고 `grep -nE "nextKickAt" docs/specs/class-skills.md docs/specs/combat.md`가 파일마다 1줄 이상이다
  - [ ] 알려진 차이 — `grep -cE "OQ1|OQ2|OQ3|D11" docs/specs/class-skills.md`가 4 이상이다
  - [ ] `grep -oE "PROTOCOL_VERSION = [0-9]+" docs/specs/transport-protocol.md`의 숫자가 `packages/shared/src/protocol/version.ts`의 값과 같고, `grep -nE "class-skills\.md" docs/specs/transport-protocol.md docs/specs/combat.md docs/specs/magic.md`가 파일마다 1줄 이상이다
  - [ ] `grep -nE "명령 자체가 없다" docs/specs/combat.md`가 exit 1이고 출력이 없다
  - [ ] `grep -nE "기습|backstab" docs/glossary.md`가 1줄 이상이다
  - [ ] 줄 수 기준 `combat.md` ≤ B + 6, `transport-protocol.md` ≤ B + 8, `magic.md` ≤ B + 3, `glossary.md` ≤ B + 8, `class-skills.md` < 800
  - [ ] `git diff --name-only HEAD`가 `docs/specs/` 아래 파일과 `docs/glossary.md`만 출력한다(코드 무변경). 직전 Story 진행 표시로 `docs/topics/melee-attack-skills/implementation-plan.md`가 함께 나올 수 있으며 이는 허용한다
  - [ ] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Commit**: `docs(specs): 직업 전투 기술 절을 더하고 관련 문서를 갱신한다`
  ```
  직업 기술 진입 문서에 기습·교란·맹공·차기의 판정 순서, 성공률·명중·
  피해·대기 식, 대기 슬롯, 와이어와 수신자별 순서, 원본과의 차이를
  적는다. 전투 문서의 범위 밖 문장을 링크로 바꾸고, 프로토콜 문서에
  올린 번호와 이력을, 마법 문서와 용어집에 관련 항목을 더한다.

  Refs #206
  ```

## 스펙 Open Questions 처리

| # | 결정 | 근거 |
|---|---|---|
| OQ1 기습 선행 문구의 위치 | 알려진 차이로 둔다(스펙 기본값). 기습 MMGONL/MENONL 거부는 `[...lead, error{rule_rejected}]` 하나로 답하고 찌르기 문구·관찰 통지를 보내지 않는다. 적대 등록·대기 소모·은신 유지는 원본대로다. Story 5 T5.1이 "관찰자 송신 없음"을 고정하고 Story 10이 알려진 차이로 적는다 | 포트의 실행 단계 거부는 근접 공격 무적 게이트(`attack.ts` `executeAttack` → `withLead(lead, error)`)와 같이 error 하나로 끝난다. `skill:meleeObserved`는 `succeeded`·`died`로 결과를 표현하는 이벤트라 "찔렀으나 거부" 상태를 담으려면 variant나 필드를 더해야 하고(와이어 확장), 원본에서도 그 방 문구 뒤에 결과가 오지 않아 관찰자에게는 의미가 작다 |
| OQ2 피해자 PCHARM 조건 | 원본대로 옮긴다(D8 as-shipped). 교란·맹공·차기의 플레이어 매혹 거부는 **피해자** `charmedUntil >= now` ∧ 피해자 `charmedPlayers`에 공격자다. 기습은 공격자 매혹 상태를 본다. Story 9 T9.1이 기술마다 "반대 쪽 매혹이면 통과" 행으로 고정하고 Story 10이 알려진 차이(원본 오기로 보임)로 적는다 | `command8.c:407`·`:560`·`:1225`가 모두 `is_charm_crt(ply_ptr->name, crt_ptr) && F_ISSET(crt_ptr, PCHARM)`(crt_ptr = 피해자)이고, 기습 `command7.c`와 근접 `command5.c:121-125`는 공격자 PCHARM이다. 도달 가능한 게이트 조건이라 포팅 원칙(원본 충실)대로 콘텐츠로 분류한다. 포트 `isPlayerCharmRefused`(`charmList.ts:50`)는 공격자 방향이므로 교란·맹공·차기는 같은 두 필드를 피해자 쪽으로 읽는 판정을 `meleeSkillRules.ts`에 따로 둔다(`charmList.ts` 무변경) |
| OQ3 기습 빗맞음 대명사 | 원본대로 둔다. `actorMale`·`attackerMale`은 서버가 `character.gender === 1`로 계산하고 미설정은 false("그녀가")다. Story 5 T5.1·Story 7 T7.3이 고정하고 Story 10이 알려진 차이로 적는다 | 포트 관례가 이미 같다 — `world/moveGates.ts:112`("미설정 undefined는 남성 아님 — 원본 PMALES 미세팅과 같다"), `items/wear.ts:143-144`, `items/wearActor.ts:9`, `handlers/infoWhoCommand.ts:85`. 한 곳만 바꾸면 대명사 규칙이 갈린다 |
| OQ4 교란 MUNKIL 거부 위치 | 해제 뒤 거부(스펙 기본값). 응답은 `[world:unveiled{cause:'skill'}, error{rule_rejected}]`, 방에는 `revealed` presence가 나가고, `nextAttackAt`은 재조립 carry로 등록 전 값 그대로, 적대 미등록. Story 5 T5.1이 고정한다 | 원본 `command8.c:422-428` 해제 → `:438-445` MUNKIL 거부, `ltime` 대입은 `:473`이라 거부 갈래에서 실행되지 않는다. 해제 문구 선두는 근접 공격 무적 게이트 거부와 같은 `withLead` 구조다 |
| OQ5 와이어 번호 실제 값 | 계획은 숫자를 쓰지 않고 `BASE_V + 1`로 대조한다(공통 지침 계산식). 소셜 49 병합 뒤 착수하므로 줄임말이 먼저 병합되면 51, 아니면 50이 된다. 병합 직전 develop이 앞서 있으면 develop을 병합해 다시 매기고 Story 10 문서 값도 맞춘다 | D15, command-aliases 계획 공통 지침과 같은 규칙 |
| OQ6 사람 대상 교란의 대기 소모 | 원본대로 2/3초를 쓴다. 피해자에게는 아무 상태도 남기지 않는다. Story 8 T8.1이 고정한다 | `command8.c:447-473`은 대상 종류와 무관하게 `interval`을 대입하고 `ltime = t`를 한다. 사람의 `LT_BEFUD`는 읽는 곳이 없다(`update.c:259`는 활성 몬스터 순회, `debuffPlayerEffects.ts:16` 혼동 행과 같은 판단) |
| OQ7 `character:stats` 송신 | 굴림까지 간 모든 결과(교란·실패 포함)에 붙인다. 실행 단계 거부(MMGONL·MENONL·교란/맹공/차기 MUNKIL)와 사전 단계 거부에는 붙이지 않는다. Story 5 T5.1이 고정한다 | 근접 공격은 게이트 통과 결과에서만 `writeBackAttacker` → `characterStatsEvent`를 하고(`attack.ts` `finishAttack`), 게이트 거부는 error만 돌려준다. 결과 경로를 하나로 두면 몬스터 처치 경험치 반영(사망 seam 재조회 문서)과 같은 코드가 된다. 자기 강화 실패 경로의 생략은 재조립이 없는 경우라 해당하지 않는다(이 기술은 늘 재조립·등록한다) |
| OQ8 사전 단계와 사람 대상 실행의 경계 | **사전 단계(`ws/handlers/meleeSkill.ts`, 부작용 없음)** = `class`·`blind`·`weapon`·`wait`·`target`·`fighting`·`pvp`·`munkil`(기습만)·`charm2`(기습만)이며, `MELEE_SKILL_STEPS[skill]` 순서로 실행한다. `pvp` 단계는 피해자 라이브·등록 전투상태를 **읽기만** 하고, 피해자 flags는 `composeCharacterFlags(victim.character, now)`, level은 `victim.character.level`로 `checkPvpGate`에 넘기며, 매혹은 등록 피해자 상태의 `charmedUntil`·`charmedPlayers`를 읽는다. **실행 단계(`meleeSkillCreature.ts`·`meleeSkillPlayer.ts`)** = 해제부터 끝까지이고, 사람 실행은 첫 단계로 피해자 `refreshCombatState`(재조립·등록)를 한다. Story 3 T3.1이 순서표를, Story 6 T6.1·Story 9 T9.1이 "거부 시 부작용 없음"과 "사전 단계에서 `register` 미호출"을 고정한다 | 원본 네 함수 모두 사람 게이트(`command7.c:388-418`, `command8.c:381-412`·`:529-565`·`:1199-1230`)가 해제·`ltime` 앞이라 PvP 관문은 사전 단계여야 한다(스펙 §3.1 그림과 달리). `refreshCombatState`는 `combatRegistry.register`를 부르는 부작용이라(`refreshCombatState.ts:34-35`) 사전 단계에 두면 "부작용 없는 거부"가 깨진다. `checkPvpGate`가 읽는 것은 `{flags, level}`뿐이고(`pvp.ts:42-47`), 등록 전투상태의 flags도 같은 `composeCharacterFlags` 결과라(`refreshCombatState.ts:33`) 합성 flags로 판정해도 결과가 같다 |
| OQ9 소셜 병합 기준선 | 착수 조건으로 둔다("Implementation Prerequisites"). Story 1 T1.1이 `PlayerDeathTarget.killerId?`와 `attackPlayer.ts`의 `killerId: attackerId`를 grep으로 확인하고 없으면 멈춘다. Story 9 T9.3의 실소켓 테스트가 사망 공지 `chat:notice`의 처치자 이름을 공격자 이름 리터럴로 단언한다 | `killerId`는 선택 필드라 빠뜨려도 컴파일된다(D16). 소셜 worktree의 `playerDeathNotice.ts:44`(`readonly killerId?: string`)·`:92`와 `worldNotice.ts:137-147`(처치자 이름 해석·가림)이 그 경로다 |

## 스펙과 다르게(또는 더 구체적으로) 정한 점

| 항목 | 스펙 | 계획 | 이유 |
|---|---|---|---|
| 1. 피해자 재조립 위치 | §3.3 `pvp` 단계 "피해자 재조립 → `checkPvpGate`", §3.1 그림은 `checkPvpGate`를 `meleeSkillPlayer.ts` 아래에 둠 | PvP 관문은 사전 단계에서 합성 flags로 판정하고, 피해자 `refreshCombatState`는 사람 실행 모듈의 첫 단계로 옮긴다 | OQ8 근거 — 사전 단계 무부작용을 지키면서 판정 결과는 같다 |
| 2. 2b 와이어 요소의 Story 위치 | §1.3 분할안은 `skill:meleeReceived`·`target.player`를 2b 와이어로 둠 | 한 PR이므로 Story 4가 세 이벤트와 판별 union 두 variant를 모두 등록하고 번호를 한 번 올린다. 분할 판정 시 이 둘을 Story 4에서 빼고 2b 첫 Story로 옮긴다 | 같은 PR에서 번호를 두 번 올리지 않는다(D15). 공유 파일 hunk도 한 번에 끝난다 |
| 3. Story 순서(아래에서 위로) | §3.1 핸들러 → 종류 분기 | 실행 모듈(Story 5·8)을 사전 단계 연결(Story 6·9)보다 먼저 둔다 | 실행 모듈을 라우터·사전 단계 없이 준비값으로 테스트하고, 연결 Story가 경로를 연다. 각 Story가 독립 커밋 단위가 된다 |
| 4. 2a 중간 상태 | 언급 없음 | Story 6~8 동안 사람 이름 질의는 기술별 대상 없음 문구로 거부되고, Story 9가 그 테스트 한 행을 지운다(허용 목록) | 스펙 §1.3 2a 정의와 같은 동작이며 PR 안 중간 상태다 |
| 5. `toCarry`의 `nextKickAt` | D17 "`CombatStateCarry`·`toCarry`에 `nextKickAt`" | 부재면 키를 만들지 않는 조건부 spread로 넣는다 | 기존 테스트가 `toCarry` 결과·`CombatStateCarry` 리터럴을 키 단위로 다뤄도 바뀌지 않는다(기존 테스트 diff 0) |
| 6. 단계 표의 범위 | D3 "기술별 처리 순서를 `MELEE_SKILL_STEPS` 데이터로" | `MELEE_SKILL_STEPS`는 사전 단계 순서만 담고, 실행 순서(§3.3 표)는 실행 모듈의 기술별 함수 표로 두며 각각 테스트로 고정한다 | 실행 단계는 해제·등록·대기·적대·굴림이 기술마다 섞여 단계 이름 나열로 표현하기 어렵고 단계 간 데이터 의존(은신 스냅샷·재등록)이 있다 |
| 7. 피해자 매혹 판정 함수 | D8 판정만 정의 | 교란·맹공·차기용 피해자 방향 판정을 `meleeSkillRules.ts`에 두고 `charmList.ts`는 바꾸지 않는다 | 근접 `isPlayerCharmRefused`(공격자 방향)를 넓히면 동결 파일이 바뀐다 |
| 8. fixture 승인 위치 | §3.8 shared 생성기·json | 생성기 테스트는 shared, 서버 규칙 approve는 server `meleeSkill.fixture.test.ts`가 shared json을 읽는다 | `upDmg.test.ts:87`·`wimpyThreshold.test.ts:85` 선례 — 규칙 구현이 server에 있다 |
| 9. 클라이언트 피해자 문구 | §1.3 2b 와이어 | Story 7(2a)이 `skill:meleeReceived` 문구까지 함께 둔다 | 와이어가 Story 4에 이미 있고 문구 표가 한 파일(`describeMeleeSkillEvent.ts`)이다. 분할 시 피해자 행만 2b로 옮긴다 |
| 10. 기존 테스트 변경 범위 | §3.8 "리터럴이 바뀌지 않는다" | Story 4(버전 단언·망라 표 테스트 2개)와 Story 9(이 토픽이 Story 6에서 만든 2a 행 1개 삭제)만 허용 목록으로 둔다 | `errorLifetime.test.ts`·`combatLogFilter.test.ts`는 `Record<ServerEvent['type']>` 표라 이벤트 추가 시 반드시 바뀐다(소셜 S2 보고와 같은 상황) |
| 11. `magic.md` 갱신 | §7 관련 문서로만 나열 | 혼동 절에 한 줄과 링크를 더한다 | 같은 MBEFUD 필드의 writer가 늘어 혼동 문서만 읽는 사람이 놓치지 않게 한다 |
