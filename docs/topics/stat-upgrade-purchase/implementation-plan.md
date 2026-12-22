# Implementation Plan: stat-upgrade-purchase

## Overview
원본 `향상`(`buy_states`, `legacy/muhan/src/command11.c:942-1105`)을 이식한다. 초인(직업 10)이 경험치 1억 초과분과 금화로 최대 체력·도력을 영구히 올리거나 능력치 다섯 중 하나를 1 올린다. 저장 선택 필드 `hpMaxBonus`·`mpMaxBonus`와 초인 최대치 resolver 가산(Story 1), 와이어 명령·이벤트·공지 kind와 `PROTOCOL_VERSION` 66 → 67(Story 2), 서버 순수 규칙·핸들러·deps·등록(Story 3), 입력란·표시(Story 4), 기준 문서(Story 5) 순서로 쌓는다. 각 Story는 그 시점까지 build·type-check·test가 통과하는 단독 커밋이다. 이 PR이 #346의 마지막 갈래라 마지막 Story 커밋이 `Closes #346`을 싣는다.

## Spec Reference
> Based on: `docs/topics/stat-upgrade-purchase/spec.md` (커밋 726a040c, 결정 기록 `spec-decisions.md` R1-1·R1-2 반영본)

## Prerequisites (모든 Story 공통)

모든 셸 명령은 저장소 루트에서 zsh로 실행한다. 도구에 넘기는 glob·pathspec은 작은따옴표로 감싼다.

- **P-0 기준점**: Story 시작마다 다음을 실행한다.
  ```bash
  MB=$(git merge-base origin/develop HEAD)
  added() { git diff "$MB" -- "$@" | grep -E '^\+' | grep -vE '^\+\+\+ '; }
  ```
  새 파일은 검사 전에 `git add -N <새 파일 경로들>`로 의도 추가해 `git diff "$MB"`에 나타나게 한다.
- **P-L 줄 수**: Story 1 시작 때 스펙 §3.8 줄 수 표의 모든 기존 파일에 대해 B를 MB에서 잰다 — `git show "$MB:<path>" | wc -l` — 결과를 `docs/_local/topics/stat-upgrade-purchase/line-baseline.txt`(`<path> <B>` 한 줄씩)에 기록한다. 각 Story 끝에 그 Story가 바꾼 기존 파일마다 `wc -l < <path>` ≤ B + N(스펙 표 그대로)을 확인한다. 상한 N은 토픽 전체 누적치다. 새 파일(테스트 포함)은 모두 400줄 미만, 코드 파일은 800줄 이하.
- **P-A 추가 전용**: 기존 파일은 줄 추가만 한다. 각 Story 끝에 `git diff --numstat "$MB" -- <바꾼 기존 파일>`의 삭제 열이 아래 기대 삭제 수와 같아야 한다(표에 없는 기존 파일은 0).

  | 파일 | 기대 삭제(누적) | 사유 |
  |---|---|---|
  | `packages/shared/src/progression/maxResolvers.ts` | 6 | `resolveHpMax`·`resolveMpMax` 시그니처 2·초인 갈래 2, `resolveEffectiveHpMax`·`resolveEffectiveMpMax`의 `Pick` 줄 2 |
  | `packages/shared/src/protocol/version.ts` | 1 | `PROTOCOL_VERSION = 66` 줄 |
  | `packages/shared/src/protocol/version.test.ts` | 2 | 테스트 이름 줄 + 단언 줄 |
  | `packages/shared/src/protocol/index.test.ts` | 1 | :97 번호 단언 |
  | `docs/specs/transport-protocol.md` | 3 | 기존 "직전 bump" 행의 맨 앞 단어 → "그 전 bump", `version.ts` 문단의 `PROTOCOL_VERSION = 66`과 `chat:notice` kind 목록(구현으로 틀어진 사실, 계획 정정) |
  | `docs/specs/growth-personal-commands.md` | 4 | 머리글 :3 문단, §후속 자리 표 5행, §후속 자리 도입 문장(:645 "#346의 나머지 동사는 아래 갈래로 나눠…" — 이식 완료로 낡은 문장, hub 결정), 같은 절의 "향상과 칭호·묘사는 … 동시에 진행하지 않거나" 조언(이식 완료로 낡은 문장, 계획 정정) |
  | `docs/specs/command-line-verbs.md` | 1 | 남는 passthrough 표의 #346 행 삭제 |
  | `docs/specs/up-damage.md` 1·`docs/specs/social-chat.md` 4 | 1·4 | "향상 명령이 포트에 없다", "능력치 향상 공지는 범위 밖"과 거르지 않는 공지 나열 셋(구현으로 틀어진 사실, 계획 정정) |
  | `docs/specs/progression.md`·`docs/specs/stats-core.md` | 1·2 | "800/600 고정" 문장에 가산분 1구, stats-core 유효 최대치 소비처 나열(계획 정정) |
- **P-F 동결**: 스펙 §3.8 동결 파일은 MB 대비 diff 0이다. 먼저 경로 존재를 확인한다(없는 경로는 diff가 조용히 통과하므로).
  ```bash
  for p in packages/server/src/repo/characterBackfill.ts packages/server/src/repo/characterSchemas.ts \
    packages/server/src/world/markCharacterDirty.ts packages/server/src/world/liveCharacterEntry.ts \
    packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts \
    packages/server/src/ws/worldNotice.ts packages/server/src/ws/characterStatsEvent.ts \
    packages/server/src/ws/commitRefreshedCharacter.ts packages/server/src/ws/handlers/train.ts \
    packages/server/src/ws/handlers/classChange.ts packages/server/src/ws/handlers/upDmg.ts \
    packages/server/src/ws/handlers/memo.ts packages/server/src/ws/handlers/titleDescription.ts \
    packages/server/src/ws/handlers/renameRemember.ts packages/server/src/ws/handlers/infoSheetCommand.ts \
    packages/server/src/ws/handlers/infoLook.ts packages/server/src/progression/train.ts \
    packages/server/src/progression/classChange.ts packages/server/src/progression/death.ts \
    packages/server/src/progression/regen.ts packages/server/src/combat packages/shared/src/progression/levelUp.ts \
    packages/shared/src/progression/prestige.ts packages/shared/src/progression/upDmg.ts \
    packages/shared/src/progression/selfBuffs.ts packages/shared/src/stats packages/shared/src/protocol/chatText.ts \
    packages/shared/src/protocol/payloads.ts packages/client/src/commandLine/oracleVerbTable.ts \
    packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts \
    packages/client/src/commandLine/interpretCoreVerbCommand.ts packages/client/src/commandLine/useComposer.ts \
    packages/client/src/components/streamChannel.ts packages/client/src/components/EventLog.tsx \
    packages/client/src/App.tsx packages/client/src/transport/wsClient.ts data/world docs/specs/save-policy.md; do
    git ls-tree -r --name-only "$MB" -- "$p" | grep -q . || echo "MISSING $p"; done
  ```
  `MISSING` 줄이 나오면 그 경로를 스펙과 대조해 실제 경로로 고친 뒤 보고한다(이름이 바뀐 파일을 조용히 빼지 않는다). 이어서 위 경로 전부 + `':(glob)packages/shared/src/protocol/memo*'` `':(glob)packages/shared/src/protocol/titleDescription*'` `':(glob)packages/shared/src/protocol/renameRemember*'` `':(glob)packages/shared/src/protocol/classChange*'` `':(glob)packages/client/src/commandLine/composer*.ts'`로 `git diff --exit-code "$MB" -- <경로 나열>`이 출력 없이 exit 0이어야 한다.
- **P-G 금지 패턴**: 추가 줄 한정 `-E` grep. 일치가 없어야 하는 검사는 "출력 0, exit 1"로 판정한다.
  - `added -- packages | grep -nE 'console\.log|: any\b|as any\b|@ts-ignore|\.only\('` → 출력 0, exit 1
  - `added -- packages | grep -nE 'Math\.random'` → 출력 0, exit 1(굴림은 `WorldMrand` seam만)
- **P-T 기존 테스트 수정 허용 목록**(스펙 §3.8 그대로): `packages/shared/src/protocol/version.test.ts`(이름·단언 2줄), `packages/shared/src/protocol/index.test.ts`(:97 1줄), `packages/server/src/world/markCharacterDirty.test.ts` `EXPECTED_KEYS` 2행(`'hpMaxBonus'`는 `'hpCurrent'` 뒤, `'mpMaxBonus'`는 `'mpCurrent'` 뒤 — `Array.prototype.sort` 코드 단위 순서), `packages/client/src/transport/errorLifetime.test.ts` `CLEARING_TYPES` 1행(`'memo:written',` 뒤), `packages/client/src/components/combatLogFilter.test.ts` `EXPECTED` 주석 1 + 1행(`'memo:delivered': false,` 뒤)·`FIXTURES` 1행(`'memo:delivered'` 객체 뒤), `packages/client/src/components/streamChannel.test.ts` `EXPECTED` 1행(`'progress:classChanged': 'game',` 뒤 — 표의 `progress:` 묶음 자리). 실제 파일 대조 결과 스펙 목록 밖에 고쳐야 할 기존 전수 표는 없다(계획 추가 0건).
- **P-X 목록 밖 기존 테스트**: P-T 밖의 기존 테스트가 깨지면 그 테스트를 고치지 않는다. 커밋하지 않고 멈춰 깨진 테스트·원인을 보고한다.
- **P-V 재번호**: 병행 토픽 `name-invisible-char-hardening`(#304)도 PROTOCOL 67을 쓴다. 나중에 병합하는 쪽이 develop 병합 뒤 68로 다시 매긴다 — `version.ts` 이력 문단과 상수, `version.test.ts` 이름·단언 2줄, `index.test.ts` 번호 단언, `transport-protocol.md` 상단 bump 행(먼저 병합된 쪽의 "직전 bump" 행은 맨 앞 단어만 "그 전 bump"로 바꾸고 새 "직전 bump" 행을 그 위에 둔다), 아래 변경 이력 목록은 기존 줄을 모두 보존하고 새 줄을 더한다.
- **P-B bump 행 세 줄 검사**(Story 5 끝, P-V 재번호 뒤):
  1. `grep -cE '^- (직전|그 전) bump' docs/specs/transport-protocol.md` = `git show "$MB:docs/specs/transport-protocol.md" | grep -cE '^- (직전|그 전) bump'` + 1
  2. `grep -cE '^- 직전 bump' docs/specs/transport-protocol.md` = 1
  3. 파일의 둘째 bump 행이 MB의 "직전 bump" 행에서 맨 앞 `직전`만 `그 전`으로 바꾼 원문과 바이트 단위로 같다: `diff <(grep -E '^- (직전|그 전) bump' docs/specs/transport-protocol.md | sed -n 2p) <(git show "$MB:docs/specs/transport-protocol.md" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')` 출력 0, exit 0
- **P-M develop 병합**: develop이 앞서면 Story 경계(작업 트리 깨끗)에서만 `git merge --no-commit origin/develop`로 병합하고, 충돌은 두 쪽 내용을 모두 남긴 뒤 병합 커밋을 만든다. 병합 뒤 P-0으로 MB를 다시 구하고 P-L의 B를 다시 재서 `line-baseline.txt`를 덮어쓴다. 번호가 겹치면 P-V를 따른다.
- **공통 검증**: 각 Story 끝에 `pnpm build`, `pnpm type-check`, `pnpm lint`, 그 Story가 바꾼 패키지의 `pnpm --filter <pkg> test`가 통과한다. 기존 파일은 바꾼 줄만 포맷한다(파일 전체 prettier 금지).

## Story List

### [x] Story 1: 최대 체력·도력 가산분 저장 필드와 초인 최대치 가산
- **Type**: tdd
- **Goal**: 캐릭터 선택 필드 `hpMaxBonus`·`mpMaxBonus`를 저장 스키마에 더하고, 초인 최대치 resolver가 그 값을 800·600에 더한다(G2).
- **Tasks**:
  - [x] T1.1 — Write failing schema and resolver tests in new files
    - `packages/shared/src/schema/character.statUpgrade.test.ts`: 키 부재·0·큰 값(예 1,000,000) 통과, 음수·소수 거부, `schemaVersion` 8 기존 픽스처 그대로 파싱
    - `packages/shared/src/progression/maxResolvers.statUpgrade.test.ts`: 초인 `hpMaxBonus` 1200 → `resolveHpMax` 2000, `resolveEffectiveHpMax`는 잠력격발 활성 시 +100, 키 부재와 0이 같음, 초인 아닌 직업(1·9·11)에 가산분 키가 있어도 최대치 불변, Mp 대칭
    - fast-check property: 가산분 없는 임의 `{class, level}`에서 `computeHpMax`/`computeMpMax` 닫힌 식(초인은 800/600)과 같다, 초인이면 800/600 + 가산분
  - [x] T1.2 — Add optional hpMaxBonus and mpMaxBonus to characterSchema
    - `packages/shared/src/schema/character.ts` `description` 필드 뒤 주석 2줄 + `hpMaxBonus: z.int().min(0).optional()`·`mpMaxBonus` 2줄(스펙 §3.2 원문). `schemaVersion` 8 유지, backfill 없음
  - [x] T1.3 — Add the bonus to the CARETAKER branch of resolveHpMax and resolveMpMax
    - `packages/shared/src/progression/maxResolvers.ts`: 두 resolver의 `Pick`에 `'hpMaxBonus'`/`'mpMaxBonus'`, 초인 갈래 `CARETAKER_HP_MAX + (char.hpMaxBonus ?? 0)`, 두 유효 resolver의 `Pick`에도 같은 키, 머리말 주석 1줄. 초인 밖 갈래는 바꾸지 않는다
  - [x] T1.4 — Add hpMaxBonus and mpMaxBonus rows to EXPECTED_KEYS
    - `packages/server/src/world/markCharacterDirty.test.ts` `EXPECTED_KEYS`에 2행(P-T 자리)
- **Completion Criteria**:
  - [x] T1.1의 새 테스트가 T1.2·T1.3 전에 실패하고 후에 통과한다: `pnpm --filter shared exec vitest run src/schema/character.statUpgrade.test.ts src/progression/maxResolvers.statUpgrade.test.ts` exit 0
  - [x] `pnpm --filter server exec vitest run src/world/markCharacterDirty.test.ts` exit 0
  - [x] `pnpm --filter shared test`·`pnpm --filter server test` 통과, 목록 밖 기존 테스트 수정 0(P-X)
  - [x] `git diff --numstat "$MB" -- packages/shared/src/progression/maxResolvers.ts`의 삭제 6, `character.ts`·`markCharacterDirty.test.ts` 삭제 0(P-A)
  - [x] `character.ts` ≤ B + 4, `maxResolvers.ts` ≤ B + 8, `markCharacterDirty.test.ts` ≤ B + 2(P-L)
  - [x] `added -- packages/shared/src/schema/character.ts | grep -nE 'schemaVersion'` 출력 0, exit 1(버전 유지)
  - [x] P-F 동결 diff 0(특히 `characterBackfill.ts`·`characterSchemas.ts`·`markCharacterDirty.ts`), P-G 출력 0
- **Done**: d1f866e3c7ee86af34039855c33219b3d419d385
- **Commit**: `feat(shared): 초인 최대 체력·도력 영구 가산분 필드와 최대치 가산을 더한다`
  ```
  캐릭터 선택 필드 hpMaxBonus·mpMaxBonus(0 이상 정수)를 더하고
  resolveHpMax·resolveMpMax 초인 갈래가 800·600에 가산분을 더한다.
  schemaVersion 8 유지, backfill 없음. 키 부재는 0과 같고 초인이 아닌
  직업의 최대치는 바뀌지 않는다.

  Refs #346
  Refs #206
  ```

### [x] Story 2: 향상 와이어 명령·이벤트·공지 kind와 프로토콜 번호
- **Type**: tdd
- **Goal**: `progress:statUpgrade`·`progress:statUpgraded`·`chat:notice` kind `statUpgrade`와 문구 표 `STAT_UPGRADE_TEXT`를 공유 프로토콜에 더하고 `PROTOCOL_VERSION`을 67로 올린다(G1·G3 와이어, D8·D12).
- **Tasks**:
  - [x] T2.1 — Write failing protocol tests for the new command, event, and notice kind
    - `packages/shared/src/protocol/statUpgradeCommands.test.ts`: target 일곱 단어 열거 + `unknown`, target 키 없음 통과, 열거 밖 값·여분 키 거부(strict), `STAT_UPGRADE_WORDS` 일곱 단어 → 열거 사상, `STAT_UPGRADE_TEXT` 원문(U1·U2(큰따옴표 포함)·U3·U4·U5·U7·U9·U10·U12·U14·U15)
    - `packages/shared/src/protocol/statUpgradeEvents.test.ts`: `{type:'progress:statUpgraded'}` 통과, 여분 키 거부
    - `packages/shared/src/protocol/chatNotice.statUpgrade.test.ts`: `{kind:'statUpgrade', name}` 통과·strict
  - [x] T2.2 — Create statUpgradeCommands.ts and statUpgradeEvents.ts
    - 스펙 §3.1·§3.3. 각 < 90줄·< 30줄
  - [x] T2.3 — Register the schemas in commands.ts, events.ts, and index.ts
    - 스펙 §3.8 자리(메모 항목 바로 뒤). `index.ts` 블록은 `memoEvents.js` 줄과 `chatText.js` 줄 **사이**, `chatText.js` 줄은 바꾸지 않는다
  - [x] T2.4 — Add the statUpgrade notice kind after prestige in chatEvents.ts
  - [x] T2.5 — Bump PROTOCOL_VERSION to 67 with a history paragraph
    - `version.ts` 이력 주석 67 문단 + 상수. `version.test.ts` 테스트 이름 `'현재 와이어 프로토콜 버전은 67이다'`와 단언 `toBe(67)` 2줄을 함께 바꾼다. `index.test.ts` :97 단언 1줄
  - [x] T2.6 — Add client classification rows required by the exhaustive tables
    - `packages/client/src/transport/errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `'memo:delivered': false,` 뒤 주석 1 + `'progress:statUpgraded': true`
    - `packages/client/src/components/combatLogFilter.ts` `COMBAT_LOG_TYPES`: `'memo:delivered': false,` 뒤 주석 1 + `'progress:statUpgraded': false`
    - `packages/client/src/components/describeSocialEvent.ts` `describeNotice`: `case 'prestige'` 뒤 `case 'statUpgrade'` 2줄(문구 `### ${notice.name}님의 능력치가 향상이 되었습니다!`)
    - P-T의 클라이언트 전수 표 테스트 4곳(`errorLifetime.test.ts`·`combatLogFilter.test.ts` EXPECTED·FIXTURES·`streamChannel.test.ts`)에 1행씩
    - 새 `packages/client/src/components/describeSocialEvent.statUpgrade.test.ts`: 공지 문구가 `STAT_UPGRADE_TEXT.notice` 템플릿(이름 치환)과 같다
- **Completion Criteria**:
  - [x] T2.1 새 테스트가 구현 전 실패, 후 통과: `pnpm --filter shared exec vitest run src/protocol/statUpgradeCommands.test.ts src/protocol/statUpgradeEvents.test.ts src/protocol/chatNotice.statUpgrade.test.ts` exit 0
  - [x] `pnpm --filter shared exec vitest run src/protocol/version.test.ts src/protocol/index.test.ts` exit 0, `grep -n '67' packages/shared/src/protocol/version.test.ts`가 이름 줄과 단언 줄 2줄을 출력한다
  - [x] `pnpm --filter client exec vitest run src/transport/errorLifetime.test.ts src/components/combatLogFilter.test.ts src/components/streamChannel.test.ts src/components/describeSocialEvent.statUpgrade.test.ts` exit 0
  - [x] `pnpm type-check` 통과(`describeNotice` 전수 switch·Record 표 누락 없음)
  - [x] `pnpm --filter shared test`·`pnpm --filter client test`·`pnpm --filter server test` 통과, P-T 밖 기존 테스트 수정 0(P-X)
  - [x] 삭제 수: `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1, 그 밖에 이 Story가 바꾼 기존 파일 0(P-A)
  - [x] 줄 수: `commands.ts` ≤ B+3, `events.ts` ≤ B+3, `index.ts` ≤ B+16, `chatEvents.ts` ≤ B+5, `version.ts` ≤ B+4, `version.test.ts`·`index.test.ts` = B, `errorLifetime.ts`·`combatLogFilter.ts`·`describeSocialEvent.ts` ≤ B+2, `combatLogFilter.test.ts` ≤ B+3, `errorLifetime.test.ts`·`streamChannel.test.ts` ≤ B+1(P-L)
  - [x] `git diff "$MB" -- packages/shared/src/protocol/index.ts | grep -E '^-.*chatText'` 출력 0, exit 1(`chatText.js` 줄 불변)
  - [x] `streamChannel.ts`·`chatText.ts`·`payloads.ts` 포함 P-F 동결 diff 0, P-G 출력 0
- **Done**: bfae738f2fb4ea0777c230d0735b73304e479aeb
- **Commit**: `feat(shared): 향상 명령·이벤트와 전 서버 공지 kind를 와이어에 더한다`
  ```
  progress:statUpgrade(target 열거 일곱 단어 + unknown), progress:statUpgraded,
  chat:notice kind statUpgrade와 원문 문구 표 STAT_UPGRADE_TEXT를 더한다.
  판별 union variant와 공지 kind로 구버전이 거부해 PROTOCOL_VERSION을 올린다.
  클라이언트 오류 해제·전투 로그 분류와 공지 문구를 함께 더한다.

  Refs #346
  Refs #206
  ```

### [x] Story 3: 향상 판정·적용 규칙과 서버 핸들러·등록
- **Type**: tdd
- **Goal**: 순수 규칙 `judgeStatUpgrade`·`applyStatUpgrade`가 U1~U12 순서·비용·증가량을 원문대로 재현하고, 핸들러가 확정·공지·응답을 내며 라이브 서버에 등록된다(G1·G2·G3 서버, D5·D6·D10·D11·D13·D16).
- **Tasks**:
  - [x] T3.1 — Write the origin-line table tests for judgeStatUpgrade and applyStatUpgrade
    - `packages/server/src/progression/statUpgrade.test.ts`: 스펙 §3.10 대조 표 U1~U12 행을 `it.each`로(행 이름에 원본 줄 번호), §3.10 경계 전부(units 경계 1e8+1e6−1·1e8+1e6, 금화 정확히 units·1e6, 유효 최대치 1999·2000·잠력격발 +100, 능력치 44·45·기공집결 +3, 경험치 1e8+2e6). 거부는 `mrand` 호출 0회, U6 굴림 `mrand(0,3)` units회 순서대로, U11 `mrand(0,1)` 1회
    - `packages/server/src/progression/statUpgrade.property.test.ts`: units 1~3000·임의 굴림열 → 증가량 ∈ [3·units−1, 6·units−1], 적용 뒤 경험치 ∈ [1e8, 1e8+1e6), 금화 = 전 − units·1e6, 바뀐 키는 `experience`·`gold`·가산분 하나·현재치 하나뿐(나머지 참조 동일), 입력 불변
  - [x] T3.2 — Implement progression/statUpgrade.ts with constants and pure rules
    - 스펙 §3.4. `units = Math.trunc((experience − 1e8) / 1e6)`, U5·U7은 `resolveEffectiveHpMax/MpMax(char, now) >= 2000 && level < 128`, U10은 `effectiveStatsAt(char, now)[index] > 44`, 체력 구입 뒤 현재치 = 새 유효 최대치(D6), U13 미이식(D9). < 170줄
  - [x] T3.3 — Write handler tests for rejection, success order, and marking
    - `packages/server/src/ws/handlers/statUpgrade.test.ts`: 거부 → `error{rule_rejected, 원문, correlationId}` 1건, register·마킹·공지·굴림 0회. 라이브 미등록 → `error{internal}`. 성공 → 본인 `[chat:notice{statUpgrade,name}, progress:statUpgraded, character:stats]`, `announce` 1회(본인 id 제외), 등록 전투상태가 있으면 `applyVitals` 입력
    - `packages/server/src/ws/handlers/statUpgrade.property.test.ts`: 거부면 register·마킹 0회, 통과면 각 1회이고 마킹 문서 = register 문서
    - `packages/server/src/ws/handlers/statUpgrade.markOrder.test.ts`(실 `DirtyTracker`): 재조립 → register → `markCharacterDirty` 1회 → 공지
  - [x] T3.4 — Implement createStatUpgradeHandler and StatUpgradeHandlerDeps
    - `packages/server/src/ws/handlers/statUpgrade.ts`, 스펙 §3.5 단계 0~6, 확정은 `commitRefreshedCharacter`(동결 파일, 호출만). < 140줄
  - [x] T3.5 — Add assembleStatUpgradeDeps and register the handler in the router
    - 새 `packages/server/src/ws/statUpgradeDeps.ts`(`trainDeps` 참조 + `createWorldAnnouncer(castDeps)` + `mrand: defaultCombatRng`, `memoDeps.ts` 선례, < 40줄)
    - `router.ts` import 2줄·선택 묶음 `statUpgrade?` 주석 1 + 1줄·등록 3줄(메모 자리 뒤), `commandRegistryDeps.ts` import 1줄·`statUpgrade:` 1줄
    - 새 `packages/server/src/ws/router.statUpgrade.test.ts`: 묶음이 있을 때만 `progress:statUpgrade` 등록
  - [x] T3.6 — Add the live-world integration test over a real socket
    - 새 `packages/server/src/ws/statUpgradeLiveWorld.integration.test.ts`(`classChangeLiveWorld.integration.test.ts` 선례, 하네스 testutil 동결): 스펙 §3.10 ①~④ 순서 그대로 — ① 초인 A(경험치 103,000,000·금화 10,000,000) `strength` → 능력치 +1, 경험치 101,000,000·금화 9,000,000, B 공지 1건 ② `hp` → 잔여 경험치 100,000,000, `hpMax > 800` ③ 연결 종료 뒤 저장 문서 `hpMaxBonus`·`stats`·`experience`·`gold` 확인, 재접속 `hpMax` = 800 + `hpMaxBonus` ④ 무적 B `{}` → "초인만이 가능합니다.". 굴림은 주입하지 않고 굴림 비의존 불변식으로 단언(R1-2)
- **Completion Criteria**:
  - [x] T3.1·T3.3 새 테스트가 구현 전 실패, 후 통과: `pnpm --filter server exec vitest run src/progression/statUpgrade.test.ts src/progression/statUpgrade.property.test.ts src/ws/handlers/statUpgrade.test.ts src/ws/handlers/statUpgrade.property.test.ts src/ws/handlers/statUpgrade.markOrder.test.ts src/ws/router.statUpgrade.test.ts` exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/statUpgradeLiveWorld.integration.test.ts` exit 0
  - [x] 대조 표 테스트 행 이름에 U1~U12의 원본 줄 번호(`:951`·`:956`·`:961`·`:968`·`:973`·`:978`·`:993`·`:998`·`:1012`·`:1017`·`:1021`·`:1094`)가 모두 있다: 각 번호마다 `grep -c '<번호>' packages/server/src/progression/statUpgrade.test.ts` ≥ 1
  - [x] `pnpm --filter server test` 통과, 새 파일 커버리지 80% 이상, P-T 밖 기존 테스트 수정 0(P-X)
  - [x] 줄 수: `router.ts` ≤ B+7, `commandRegistryDeps.ts` ≤ B+2, 새 파일 각 < 400줄(P-L), 두 기존 파일 삭제 0(P-A)
  - [x] `liveWorldWiring.ts`·`worldNotice.ts`·`commitRefreshedCharacter.ts`·`train.ts`·`combat/` 포함 P-F 동결 diff 0, P-G 출력 0
- **Done**: cbf50d3326280563cbf29b48cd59b9d248b51948
- **Commit**: `feat(server): 향상 판정·적용 규칙과 핸들러를 더해 라우터에 등록한다`
  ```
  judgeStatUpgrade·applyStatUpgrade가 원본 buy_states의 판정 순서·비용·
  증가량을 재현한다(최대치·능력치 상한은 잠력격발·자기 강화 기술을 포함한
  유효값). 핸들러는 재조립·등록·마킹 1회 뒤 다른 접속자에게 공지하고 본인에게
  공지·축하·스탯을 보낸다. 굴림은 부팅 전투 RNG를 deps로 받는다.

  Refs #346
  Refs #206
  ```

### [x] Story 4: 입력란 `향상`과 축하 문구 표시
- **Type**: tdd
- **Goal**: 입력란 `<단어> 향상`이 로컬 거부 없이 `progress:statUpgrade`를 보내고, `progress:statUpgraded`가 축하 문구로 보인다(G3, D14).
- **Tasks**:
  - [x] T4.1 — Write failing input-line tests for interpretStatUpgradeCommand
    - `packages/client/src/commandLine/interpretStatUpgradeCommand.test.ts`: 일곱 단어 각각 → 열거, 그 밖 단어(`체`·`힘센`) → `unknown`, 인자 없음 → target 키 없음, 둘째 인자 무시, `향` 한 글자는 `향로`(move)로 풀림
    - `packages/client/src/commandLine/interpretStatUpgradeCommand.property.test.ts`: 동사가 `향상`인 임의 줄(유니코드·공백·금지 문자, `!` 시작 제외) → `clientCommandSchema` 통과 `progress:statUpgrade`, passthrough·로컬 거부 없음
  - [x] T4.2 — Implement interpretStatUpgradeCommand and add the buy_states HANDLERS row
    - 새 `interpretStatUpgradeCommand.ts`(< 40줄), `interpretCommandLine.ts` import 1줄·`['change_class', …]` 뒤 `['buy_states', …]` 1행
  - [x] T4.3 — Add describeStatUpgradeEvent and wire it into describeEvent
    - 새 `packages/client/src/components/describeStatUpgradeEvent.ts`(< 30줄)·`describeStatUpgradeEvent.test.ts`(문구가 `STAT_UPGRADE_TEXT.congrats` 원문에서 앞 줄바꿈을 뺀 값)
    - `describeEvent.ts` import 1줄·`memoText` 분기 뒤 2줄
- **Completion Criteria**:
  - [x] T4.1·T4.3 새 테스트가 구현 전 실패, 후 통과: `pnpm --filter client exec vitest run src/commandLine/interpretStatUpgradeCommand.test.ts src/commandLine/interpretStatUpgradeCommand.property.test.ts src/components/describeStatUpgradeEvent.test.ts` exit 0
  - [x] `pnpm --filter client test` 통과, P-T 밖 기존 테스트 수정 0(P-X)
  - [x] 줄 수: `interpretCommandLine.ts` ≤ B+2, `describeEvent.ts` ≤ B+3, 두 파일 삭제 0(P-A, P-M 재측정 B 기준)
  - [x] `oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`streamChannel.ts`·`EventLog.tsx`·`App.tsx`·`wsClient.ts` 포함 P-F 동결 diff 0, P-G 출력 0
- **Done**: c912a1916752bf55d73ac0db6facfd9a26b2b182
- **Commit**: `feat(client): 입력란 향상을 와이어 명령으로 보내고 축하 문구를 표시한다`
  ```
  buy_states 동사가 첫 인자 단어를 열거(일곱 단어·unknown)로 바꿔
  progress:statUpgrade를 보낸다. 직업 판정이 인자 판정보다 먼저라
  로컬 거부를 두지 않는다. progress:statUpgraded는 축하 문구로 보인다.

  Refs #346
  Refs #206
  ```

### [ ] Story 5: 기준 문서 §향상과 #346 완료 기록
- **Type**: config
- **Goal**: 기준 문서·관련 스펙·용어집에 향상을 기록하고 #346 여덟 동사 이식 완료를 반영한다(D17·D18).
- **Tasks**:
  - [ ] T5.1 — Add the §향상 section before §후속 자리 in growth-personal-commands.md
    - 구성 요소·판정 표(U1~U15)·와이어·서버 흐름·저장·알려진 차이(스펙 §3.9 표 + 되돌림 `$unset` 절차)·결정·테스트 위치
    - 머리글 :3을 "여덟 동사가 모두 이식돼 있다"로(#380 머리글 항목), §후속 자리 표 5행을 "이식됨 — §향상"으로
  - [ ] T5.2 — Record the 67 bump in transport-protocol.md
    - 기존 "직전 bump" 행 맨 앞 단어만 "그 전 bump", 그 위에 새 "직전 bump(66 → 67)" 행, 아래 변경 이력 목록에 1줄(기존 줄 보존)
  - [ ] T5.3 — Update related spec docs and glossary for stat upgrade
    - `persistence.md` 필드 2행, `progression.md`·`stats-core.md` "800/600 고정" 문장에 가산분 1구, `social-chat.md` 공지 표 1행, `command-line-verbs.md` 남는 표에서 #346 행 삭제, `docs/glossary.md` `향상` 1행
- **Completion Criteria**:
  - [ ] `grep -n '^## 향상' docs/specs/growth-personal-commands.md`가 1줄이고 그 줄 번호가 `grep -n '^## 후속 자리'`보다 작다
  - [ ] `grep -n '여섯 동사' docs/specs/growth-personal-commands.md` 출력 0, exit 1
  - [ ] `grep -n 'buy_states' docs/specs/command-line-verbs.md`가 남는 passthrough 표 행을 출력하지 않는다(#346 행 삭제 확인)
  - [ ] `grep -c 'hpMaxBonus' docs/specs/persistence.md` ≥ 1, `grep -c 'statUpgrade' docs/specs/social-chat.md` ≥ 1, `grep -c '향상' docs/glossary.md` ≥ 1
  - [ ] P-B 세 줄 검사 통과
  - [ ] 삭제 수: `transport-protocol.md` 3, `growth-personal-commands.md` 4, `command-line-verbs.md` 1, `progression.md`·`up-damage.md` 각 1, `stats-core.md` 2, `social-chat.md` 4, `persistence.md`·`glossary.md` 0(P-A)
  - [ ] 줄 수: `growth-personal-commands.md` ≤ B+110, `transport-protocol.md` ≤ B+3, `command-line-verbs.md`·`persistence.md`·`social-chat.md` ≤ B+2, `progression.md`·`stats-core.md`·`glossary.md` ≤ B+1(P-L)
  - [ ] `docs/specs/save-policy.md` diff 0(P-F), `pnpm build`·`pnpm type-check`·`pnpm lint`·`pnpm test` 통과
- **Commit**: `docs(specs): 향상 절을 더하고 #346 여덟 동사 이식 완료를 기록한다`
  ```
  성장·개인 설정 명령 기준 문서에 향상(buy_states) 절을 더하고 머리글과
  후속 자리 표를 여덟 동사 이식 완료로 고친다. 프로토콜 이력, 저장 필드,
  초인 최대치 문장, 전 서버 공지 표, 남는 passthrough 표, 용어집을 함께
  맞춘다.

  Closes #346
  Refs #206
  ```
