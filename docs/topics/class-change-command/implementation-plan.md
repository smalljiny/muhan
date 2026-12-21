# Implementation Plan: class-change-command

## Overview

이슈 #346의 갈래 B로 `직업전환`(원본 `change_class`, command7.c:1111-1148, 확정 `chg_class_main` :1149-1174, 확인 `change_class_ok` :1175-1196)을 옮긴다. 수련장(RTRAIN) 방에서 진입 판정(C1 실명 → C2 수련장 → C4 직업 상한 → C5 같은 직업 → C6 경험치 10만)을 통과하면 composer `classChange` 갈래가 확인 줄을 받고, 줄이 `예`로 시작하면 확정 명령 하나가 간다. 서버는 대화 상태 없이 확정 때 지금 방·지금 문서로 게이트를 다시 보고, 직업을 바꾼 뒤 경험치 100,000을 빼고 `expToLevel` 아래로 `downLevel`을 반복한다. 결과는 연마와 같은 `commitRefreshedCharacter`(재조립 → register → `markCharacterDirty` 1회)로 확정한다. 저장 스키마는 바꾸지 않는다. Story 순서는 와이어(shared + 클라이언트 분류 표) → 순수 판정·적용(server) → 핸들러 → 등록·실소켓 → 입력란 → composer → 표시 → 기준 문서이고, 커밋마다 build·type-check·lint·test가 통과하도록 나눴다.

## Spec Reference
> Based on: `docs/topics/class-change-command/spec.md` (develop 8eedbbd7, D1~D18, Open Questions 없음)

## Prerequisites

모든 Story가 아래 정의를 쓴다. 명령은 zsh에서 그대로 돌아가게 썼다. 도구에 넘기는 glob 인자를 쓰지 않고, pathspec 마법은 작은따옴표로 감쌌다.

**P-0 merge-base**: `git fetch origin develop` 뒤 `MB=$(git merge-base HEAD origin/develop)`. 각 Story의 검사 전에 다시 계산한다. develop을 토픽 브랜치에 병합하면 MB가 바뀌므로 P-L 기준값을 새 MB에서 다시 기록한다(P-V 재번호 절차).

**P-S 삽입 자리**: 스펙 §3.8 표의 행 번호는 develop c51d316d 기준이다. 자리는 **행 번호가 아니라 앵커 줄 내용**으로 찾는다. 각 Story Task에 앵커 줄을 그대로 적었다. 모든 자리는 item-rename-stone-memory(#346 갈래 A)의 삽입 지점(제련 항목 바로 뒤, 입력란 `ply_aliases` 분기 뒤·`HANDLERS` 끝)과 변경되지 않은 줄 둘 이상 떨어져 있다.

**P-V 프로토콜 번호(D12)**: `PROTOCOL_VERSION`은 `BASE_V + 1`이다. `BASE_V`는 MB의 값이다 — `git show "$MB":packages/shared/src/protocol/version.ts | grep -E 'PROTOCOL_VERSION = '`. 이 계획 시점 develop은 62이므로 지금은 63이다. 병행 토픽 item-rename-stone-memory(#346 갈래 A)도 63으로 구현 중이다.
- 규칙: 나중에 병합되는 쪽이 `git merge origin/develop`으로 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다(item-rename-stone-memory가 먼저 병합되면 이 토픽은 develop 63 + 1).
- 숫자를 쓰는 곳은 아래 네 파일뿐이다. 재번호 때 고칠 곳:
  - `packages/shared/src/protocol/version.ts` — `export const PROTOCOL_VERSION = NN` 1줄(c51d316d 73행), 이 토픽이 더한 이력 항목의 머리 `NN — class-change-command:`와 문장 안 "병합 직전 develop 값(BASE_V)". develop에서 들어온 이력 항목(예: `63 — item-rename-stone-memory:`)은 그대로 두고 이 토픽 항목을 그 **뒤**에 번호 순서로 둔다.
  - `packages/shared/src/protocol/version.test.ts` — 5행 테스트 이름 `현재 와이어 프로토콜 버전은 NN이다`, 6행 `toBe(NN)`
  - `packages/shared/src/protocol/index.test.ts` — 97행 `expect(PROTOCOL_VERSION).toBe(NN)`
  - `docs/specs/transport-protocol.md`(Story 8 이후에만) — 31행 `` **`version.ts`** — `PROTOCOL_VERSION = NN` `` 문장, 이 토픽이 더한 상단 `- 직전 bump(NN-1 → NN, 프로토콜 vNN)` 행, 하단 bump 요약의 이 토픽 항목 `  - NN-1→NN: #346 …`
- **상단 bump 행 갱신 규칙(이력 보존)**: 기존 `- 직전 bump(…)` 행은 **덮어쓰지 않는다**. 그 행 맨 앞의 `직전` 한 단어만 `그 전`으로 바꾸고(나머지 글자는 develop 원문 그대로), 이 토픽의 새 `- 직전 bump(…)` 행을 그 **바로 위**에 더한다. 재번호 병합에서 `transport-protocol.md` 상단이 충돌하면: develop 쪽 행을 모두 develop 원문대로 둔 뒤, develop의 `직전` 행만 `그 전`으로 단어를 바꾸고, 이 토픽 행을 새 번호(develop + 1)로 고쳐 그 위에 둔다. 하단 요약은 두 항목을 번호 순서로 둔다. (앞 토픽이 행을 덮어써 이력을 잃은 일이 있어 이 규칙을 둔다.)
- **상단 bump 행 검사(P-B)** — 세 줄 모두 `OK`를 출력해야 한다:

  ```bash
  base=$(git show "$MB":docs/specs/transport-protocol.md | grep -cE '^- (직전|그 전) bump\(')
  cur=$(grep -cE '^- (직전|그 전) bump\(' docs/specs/transport-protocol.md)
  [ "$cur" -eq $((base+1)) ] && echo OK || echo "BUMP-COUNT $cur != $((base+1))"
  [ "$(grep -cE '^- 직전 bump\(' docs/specs/transport-protocol.md)" -eq 1 ] && echo OK || echo "LAST-BUMP not unique"
  prev=$(git show "$MB":docs/specs/transport-protocol.md | grep -E '^- 직전 bump\(' | sed 's/^- 직전 bump/- 그 전 bump/')
  grep -nE '^- (직전|그 전) bump\(' docs/specs/transport-protocol.md | sed -n '2p' | cut -d: -f2- | grep -Fxq -- "$prev" && echo OK || echo "PREV-BUMP lost or moved"
  ```

  (첫 줄: 행 수가 MB보다 정확히 1 많다. 둘째 줄: `직전` 행은 하나다. 셋째 줄: 둘째 bump 행이 MB의 `직전` 행에서 단어만 바꾼 원문이다 — 새 행이 그 바로 위에 있다.)
- 재번호 뒤에는 P-0으로 MB를 다시 계산하고, P-L 기준값 B를 새 MB에서 다시 재서 `line-baseline.txt`를 덮어쓴 뒤 P-B·P-A·P-G를 다시 돌리고 build·type-check·lint·test를 다시 돌린다.
- 병합 충돌 해소 규칙(그 밖): `command-line-verbs.md` 남는 passthrough 표 `| #346 성장·개인 설정 | …` 행은 두 토픽이 같은 줄을 고친다 — 최종 형태는 `chg_name`(명명)·`moon_set`(기억)·`change_class`(직업전환)가 모두 빠진 행이다. `growth-personal-commands.md`는 Story 8의 D15 두 갈래 절차를 따른다.
- 다른 문서, 코드 주석, `events.ts`·`classChange*.ts` 주석, `growth-personal-commands.md`, `transport-protocol.md`의 명령·이벤트 줄에는 `(vNN)` 같은 번호 표기를 쓰지 않는다. 커밋 제목에도 버전 숫자를 쓰지 않는다.

**P-L 줄 수 상한 기준값**: Story 1의 첫 편집 전에 `docs/_local/topics/class-change-command/line-baseline.txt`(git-ignored, 커밋하지 않음)에 `<경로> <B> <N>` 형식으로 아래 파일마다 한 줄씩 기록한다. B는 MB에서 실측한다 — `git show "$MB":<경로> | wc -l | tr -d ' '`. 참고 B는 스펙 §3.8의 develop c51d316d 값이다. N은 스펙 §3.8 상한을 그대로 쓴다(좁히지 않는다). 스펙 표에 없는 파일은 이 계획이 정했다.

| 경로 | 참고 B | N | N 근거 |
|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 747 | 4 | import 1 + union 주석 1 + 2 |
| `packages/shared/src/protocol/events.ts` | 755 | 4 | import 1 + union 주석 1 + 2 |
| `packages/shared/src/protocol/index.ts` | 356 | 16 | 명령 export 블록 + 이벤트 export 블록(예상 13) |
| `packages/shared/src/protocol/version.ts` | 73 | 4 | 빈 줄 1 + 이력 3줄, 상수는 수정 |
| `packages/shared/src/protocol/version.test.ts` | 13 | 0 | 수정 2줄 |
| `packages/shared/src/protocol/index.test.ts` | 129 | 0 | 수정 1줄 |
| `packages/shared/src/progression/levelUp.ts` | 89 | 1 | JSDoc 2줄 수정(최대 3줄) |
| `packages/server/src/ws/router.ts` | 521 | 8 | import 1 + 필드 주석·필드 2 + 등록 블록 5 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 135 | 2 | 조립 1 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 163 | 1 | `HANDLERS` 1행 |
| `packages/client/src/commandLine/interpretCoreVerbCommand.ts` | 102 | 6 | 합집합 줄 수정 + 머리 주석 1 + case 2 |
| `packages/client/src/commandLine/interpretCoreVerbCommand.test.ts` | 실측 | 6 | 스펙 상한 없음 — 동사 해석 1행 + 명령 행 최대 4 + 여유 1 |
| `packages/client/src/commandLine/composer.ts` | 113 | 12 | import 5 + 재노출 1 + 머리 주석 1 + 시작 표 1 + 갈래 표 1, 합집합·시작 타입 두 줄은 수정 |
| `packages/client/src/components/describeEvent.ts` | 724 | 3 | import 1 + 분기 2 |
| `packages/client/src/transport/errorLifetime.ts` | 268 | 3 | 주석 1 + 2행 |
| `packages/client/src/components/combatLogFilter.ts` | 185 | 3 | 주석 1 + 2행 |
| `packages/client/src/transport/errorLifetime.test.ts` | 237 | 2 | 아래 산정 |
| `packages/client/src/components/combatLogFilter.test.ts` | 626 | 4 | 아래 산정 |
| `docs/specs/transport-protocol.md` | 935 | 8 | 상수 수정 + 기존 직전 행 단어 수정 + 새 직전 행 1 + 명령 줄 1 + 이벤트 줄 1 + 하단 요약 1 |
| `docs/specs/command-line-verbs.md` | 187 | 2 | 매핑 표 1행 + #346 행 수정 |
| `docs/specs/progression.md` | 실측 | 2 | 두 줄 수정 |
| `docs/specs/growth-personal-commands.md` | 실측(D15 갈래 A만) | 180 | §직업전환 절 + §후속 표 B행 수정(갈래 A일 때만 기록, Story 8 T8.0) |

이벤트 전체 표 테스트 N 산정(실제 파일 확인, develop 8eedbbd7):
- `errorLifetime.test.ts`: `CLEARING_TYPES`(29-100행)와 `NON_CLEARING_TYPES`(102-160행) 배열 두 개가 있고, 223-236행이 `serverEventSchema`의 type 리터럴 전체와 `CLEARS_TRANSIENT_ERROR` 키를, 두 배열 합과 키 전체를 대조한다. 두 새 이벤트는 모두 해제(true)라 `CLEARING_TYPES`의 `  'progress:taught',`(36행) 바로 뒤 `'progress:classChangeComposing',`·`'progress:classChanged',` 2행 = **2**. `NON_CLEARING_TYPES`에는 더하지 않는다. 두 배열에는 주석 줄이 없어 주석을 달지 않는다.
- `combatLogFilter.test.ts`: `EXPECTED: Readonly<Record<EventType, boolean>>`(13-143행)와 매핑 타입 `FIXTURES`(146-608행, 각 타입의 와이어 유효 견본) **두 표**가 있고, 615행이 모든 견본을 `serverEventSchema.safeParse`로 확인한다. `EXPECTED`는 `  'progress:teachObserved': false,`(98행) 바로 뒤 2행. `FIXTURES`는 `'progress:trained'` 블록(476-486행)의 닫는 `  },` 바로 뒤(`  'progress:studied': {` 앞) 견본 2개이고, 두 이벤트가 필드 없는 `{ type }`이라 각각 한 줄(가장 긴 줄 약 79자, printWidth 100 안) = 2. 합계 **4**(스펙 B+4와 같다).

상한 검사(출력 없음이 통과):

```bash
while read p b n; do c=$(wc -l < "$p" | tr -d ' '); [ "$c" -le $((b+n)) ] || echo "OVER $p $c > $((b+n))"; done < docs/_local/topics/class-change-command/line-baseline.txt
```

바꾼 기존 코드 파일은 모두 800줄 미만이어야 한다 — `while read p b n; do c=$(wc -l < "$p" | tr -d ' '); [ "$c" -lt 800 ] || echo "800+ $p $c"; done < docs/_local/topics/class-change-command/line-baseline.txt`의 출력이 `docs/specs/transport-protocol.md` 한 줄뿐이다(이미 800줄 이상이라 B+N만 본다).

**P-N 새 파일 크기**: `git diff --name-only --diff-filter=A "$MB"`가 나열한 새 파일은 테스트 포함 모두 400줄 미만이고 아래 개별 상한(코드 파일은 스펙 §3.1, 테스트는 이 계획이 정함)을 따른다. 검사 전에 새 파일을 `git add`(또는 `git add -N`)로 색인에 올린다.

| 파일 | 상한 |
|---|---|
| `packages/shared/src/protocol/classChangeCommands.ts` | < 90 |
| `packages/shared/src/protocol/classChangeEvents.ts` | < 50 |
| `packages/shared/src/protocol/classChangeCommands.test.ts` | < 150 |
| `packages/shared/src/protocol/classChangeEvents.test.ts` | < 100 |
| `packages/server/src/progression/classChange.ts` | < 150 |
| `packages/server/src/progression/classChange.test.ts` | < 390 |
| `packages/server/src/progression/classChange.realData.test.ts` | < 120 |
| `packages/server/src/progression/classChange.property.test.ts` | < 250 |
| `packages/server/src/ws/handlers/classChange.ts` | < 170 |
| `packages/server/src/ws/handlers/classChange.testutil.ts` | < 220 |
| `packages/server/src/ws/handlers/classChange.test.ts` | < 390 |
| `packages/server/src/ws/handlers/classChange.property.test.ts` | < 250 |
| `packages/server/src/ws/handlers/classChange.markOrder.test.ts` | < 200 |
| `packages/server/src/ws/router.classChange.test.ts` | < 150 |
| `packages/server/src/ws/classChangeLiveWorld.integration.test.ts` | < 390 |
| `packages/client/src/commandLine/interpretCommandLine.changeClass.property.test.ts` | < 120 |
| `packages/client/src/commandLine/composerClassChange.ts` | < 60 |
| `packages/client/src/commandLine/composerClassChange.test.ts` | < 220 |
| `packages/client/src/commandLine/composerClassChange.property.test.ts` | < 150 |
| `packages/client/src/components/describeClassChangeEvent.ts` | < 40 |
| `packages/client/src/components/describeClassChangeEvent.test.ts` | < 100 |
| `docs/specs/growth-personal-commands.md`(D15 갈래 B로 새로 만들 때만) | < 260 |

```bash
git diff --name-only --diff-filter=A "$MB" | while read f; do c=$(wc -l < "$f" | tr -d ' '); [ "$c" -lt 400 ] || echo "BIG $f $c"; done
```

개별 상한은 Story마다 그 Story가 만든 파일을 `wc -l`로 확인한다.

**P-A 추가 전용 검사**: 공유 파일은 P-S 자리에 항목만 더한다. `git diff --numstat "$MB" -- <파일>`의 **둘째 열(삭제 줄 수)** 로 본다. 둘째 열은 0이어야 하고, 아래 예외(스펙이 허용한 기존 줄 수정)만 정해진 값이다.

| 파일 | 기대 삭제(=수정) 줄 수 | 내용 |
|---|---|---|
| `packages/shared/src/protocol/version.ts` | 1 | 상수 줄 |
| `packages/shared/src/protocol/version.test.ts` | 2 | 테스트 이름·`toBe` |
| `packages/shared/src/protocol/index.test.ts` | 1 | `toBe` |
| `packages/shared/src/progression/levelUp.ts` | 4 | `downLevel` JSDoc의 "**현재 프로덕션 호출처는 0건이다** …"·"고정하며, 호출처가 생기면(전직 등) …" 두 줄과 Precondition 단락의 "이 토픽에는 런타임 소비자가"·"없고(… chg_class_main은 Non-goal) …" 두 줄(주석만, 계획 정정 8) |
| `packages/client/src/commandLine/composer.ts` | 2 | 한 줄짜리 `export type ComposerState = …` 합집합과 `type ComposerStartType = …` 합집합에 항 1개씩(스펙 §3.6 "합집합 1항·시작 타입 1항") |
| `packages/client/src/commandLine/composer.test.ts` | 2 | `composer 표 구조` 테스트의 `COMPOSER_START_TABLE` 키 배열에 `'progress:classChangeComposing'`, `COMPOSER_BRANCHES` 키 배열에 `'classChange'` 1항씩(계획 정정 9) |
| `packages/client/src/commandLine/interpretCoreVerbCommand.ts` | 1 | 한 줄짜리 `CoreVerbHandler` 합집합 줄에 `'change_class'` 1항 |
| `docs/specs/transport-protocol.md` | 2 | 31행 상수 문장, 기존 `- 직전 bump(` 행의 첫 단어(`직전`→`그 전`) |
| `docs/specs/command-line-verbs.md` | 1 | 남는 passthrough 표 `#346 성장·개인 설정` 행에서 `` `change_class`(직업전환), `` 제거 |
| `docs/specs/up-damage.md` | 1 | 알려진 한계의 "`downLevel` 프로덕션 호출처 없음" 항목 한 줄(계획 정정 8) |
| `docs/specs/progression.md` | 2 | `downLevel`의 프로덕션 호출처 문장(현 114행)·범위 밖 목록의 직업전환(현 120행) |
| `docs/specs/growth-personal-commands.md`(D15 갈래 A만) | 1 | §후속 표의 직업전환(갈래 B) 행을 "이식됨"으로 |

삭제 0이어야 하는 공유 파일: `commands.ts`·`events.ts`·`index.ts`·`router.ts`·`commandRegistryDeps.ts`·`interpretCommandLine.ts`·`describeEvent.ts`·`errorLifetime.ts`·`combatLogFilter.ts`·`errorLifetime.test.ts`·`combatLogFilter.test.ts`·`interpretCoreVerbCommand.test.ts`.

`levelUp.ts`는 주석만 바뀌었는지 따로 본다(`downLevel` 본문 동결) — 아래가 출력 0, exit 1:

```bash
git diff -U0 "$MB" -- packages/shared/src/progression/levelUp.ts | grep -E '^[+-][^+-]' | grep -vE '^[+-] \*'
```

PostToolUse 훅의 Prettier가 기존 파일 전체를 다시 포맷하면 P-A 삭제 열이 늘어난다. 기존 파일에 `prettier --write`를 파일 단위로 돌리지 않는다. 바꾼 줄만 손으로 맞추고, 훅이 다른 줄을 바꾸었으면 `git diff "$MB" -- <파일>`로 확인해 그 줄을 MB 내용으로 되돌린다. 새 파일은 전체 포맷해도 된다.

**P-F 동결 검사(스펙 §3.8, §3.10)**: 아래 명령이 exit 0이고 출력이 없다. 경로를 모두 적어 glob을 쓰지 않는다. `packages/shared/src/progression`(levelUp.ts 제외)·`stats`·`naming`, `packages/server/src/combat`·`items`·`save`, `data/world`는 디렉토리 경로다.

```bash
git diff --exit-code "$MB" -- packages/shared/src/schema/character.ts packages/server/src/repo/characterBackfill.ts packages/shared/src/progression ':(exclude)packages/shared/src/progression/levelUp.ts' packages/shared/src/stats packages/server/src/progression/train.ts packages/server/src/progression/death.ts packages/server/src/ws/handlers/train.ts packages/server/src/ws/commitRefreshedCharacter.ts packages/server/src/ws/refreshCombatState.ts packages/server/src/ws/characterStatsEvent.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/mongoSocketHarness.testutil.ts packages/server/src/combat packages/server/src/character/flags.ts packages/server/src/world/hexFlags.ts packages/server/src/world/door.ts packages/server/src/items packages/server/src/save packages/client/src/commandLine/composerMail.ts packages/client/src/commandLine/composerBoard.ts packages/client/src/commandLine/composerForge.ts packages/client/src/commandLine/useComposer.ts packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/App.tsx packages/client/src/components/EventLog.tsx packages/client/src/transport/wsClient.ts packages/shared/src/naming data/world docs/specs/save-policy.md
```

item-rename-stone-memory의 새 파일(`renameRemember*`)은 MB에 없을 수도, 병합 뒤 MB에 있을 수도 있어 경로 대신 이름으로 본다 — 아래 명령이 출력 0, exit 1이다.

```bash
git diff --name-only "$MB" | grep -E 'renameRemember'
```

**P-T 기존 테스트 파일 수정 허용 목록**: `version.test.ts`·`index.test.ts`(번호 단언), `errorLifetime.test.ts`·`combatLogFilter.test.ts`(이벤트 2개 행 추가), `interpretCoreVerbCommand.test.ts`(`직업전환` 행 추가), `composer.test.ts`(시작 표·갈래 표 키 집합 고정 배열에 항 1개씩, 계획 정정 9). 그 밖의 기존 `*.test.ts`·`*.test.tsx`·`*.testutil.ts`는 diff 0이다 — `git diff --name-only --diff-filter=M "$MB" | grep -E '\.(test|testutil)\.'`의 출력이 이 여섯 경로의 부분집합이어야 한다. 수정한 파일과 사유는 PR 본문에 적는다(스펙 §3.8).

**P-G 추가 줄 한정 grep**: 완료 기준의 문구·번호 grep은 develop 기존 줄의 오탐을 피하려고 `git diff "$MB"`의 추가 줄(`^\+[^+]`)로 한정하고 `grep -E`를 쓴다. 새 파일은 검사 전에 색인에 올려 diff에 보이게 한다(P-N). 일치 없음이 기대인 검사는 "출력 0, exit 1"이 통과다. 번호 표기 부재 검사:

```bash
git diff "$MB" -- . ':(exclude)packages/shared/src/protocol/version.ts' ':(exclude)packages/shared/src/protocol/version.test.ts' ':(exclude)packages/shared/src/protocol/index.test.ts' ':(exclude)docs/specs/transport-protocol.md' | grep -nE '^\+[^+].*(\(v[0-9]{2}\)|PROTOCOL_VERSION = [0-9])'
```

`transport-protocol.md`는 Story 8에서 상단 bump 행·상수 문장·하단 요약 밖의 추가 줄에 번호가 없는지 따로 본다.

**P-R 원본 대조 표 테스트 규약**: 원본 판정·문구를 고정하는 테스트 행마다 `// command7.c:<줄>`(강등 식은 `// player.c:<줄>`) 주석을 달고 `it.each` 행 이름에도 원본 줄을 넣는다(스펙 §3.10 대조 표의 C1~C7·K1~K7 행). 원문은 리터럴로 단언한다.

**P-Q 검증 공통**: 각 Story 끝에 `pnpm build && pnpm type-check && pnpm lint && pnpm test`가 통과한다.

**기타**: 클라이언트 입력 예시와 문구 설명은 한국어 SOV 어순(`직업전환`, `아무거나 직업전환`)을 쓴다. 라이브 상태 변경은 새 `Character`로 `register`한다(입력 문서를 바꾸지 않는다). 원문 문구는 띄어쓰기·마침표까지 그대로 둔다(D18 — 취소 문구 마침표 없음, C5 "수련하는곳에서는").

## Story List

### [x] Story 1: 직업전환 와이어 명령·이벤트와 원문 문구 표를 추가하고 프로토콜 번호를 올린다
- **Type**: tdd
- **Goal**: `progress:classChangeOpen`·`progress:classChange` 명령과 `progress:classChangeComposing`·`progress:classChanged` 이벤트, 원문 문구 표 `CLASS_CHANGE_TEXT`를 새 파일 두 개에 두고 union·export·`PROTOCOL_VERSION`(BASE_V + 1)을 등록하며, 클라이언트의 `Record<ServerEvent['type'], …>` 분류 표 두 개와 그 테스트를 같은 커밋에서 갱신해 type-check를 통과시킨다.
- **Tasks**:
  - [x] T1.0 — Record merge-base line baselines in line-baseline.txt
    - P-0으로 MB를 계산하고 P-L 표의 21개 경로(`growth-personal-commands.md` 행 제외)를 `git show "$MB":<경로> | wc -l`로 실측해 `<경로> <B> <N>`으로 기록한다(첫 편집 전)
  - [x] T1.1 — Write failing tests for class change command schemas and text table
    - 새 `packages/shared/src/protocol/classChangeCommands.test.ts`: `progress:classChangeOpen{}`·`{id}`·`progress:classChange{}`·`{id}` 통과, 여분 키(`class`·`newClass`·`confirm`) 거부(strict, D8), 두 정상 프레임이 `clientCommandSchema.safeParse` 성공
    - `CLASS_CHANGE_TEXT` 원문 단언(P-R): `blind` `당신은 눈이 멀어 직업전환을 할 수 없습니다!` // command7.c:1119-1124, `notTrainingRoom` `이 곳은 수련장이 아닙니다!` // command7.c:1125-1128, `classLocked` `당신은 직업전환을 할 수 없는 직업을 갖고 있습니다.` // command7.c:1134-1137, `sameClass` `직업전환을 하려면 자신이 수련하는곳에서는 할 수 없습니다.` // command7.c:1138-1141, `insufficientExp` `직업전환을 하려면 경험치 10만이 필요합니다.` // command7.c:1142-1145, `confirmQuestion` `정말로 직업전환을 하시겠습니까?(예/아니오)` // command7.c:1181-1187(프롬프트 끝 `: `는 버림), `cancelled` `직업전환이 되지 않았습니다`(마침표 없음) // command7.c:1193-1194, `changed` `당신의 직업이 전환되었습니다.` // command7.c:1168
  - [x] T1.2 — Implement classChangeCommands.ts with CLASS_CHANGE_TEXT
    - 새 `packages/shared/src/protocol/classChangeCommands.ts`(< 90): `CLASS_CHANGE_TEXT`(as const), `classChangeOpenCommandSchema`·`classChangeCommandSchema`(둘 다 `z.strictObject({ type, id: optional })`, `progress:train` 선례), 타입 2개
    - 머리말: 둘 다 인자가 없고 새 직업은 서버가 지금 방에서 정한다(D8), 거부는 `error{rule_rejected, 원문}`, 결과는 상관 키 없는 상태 이벤트, 저장 스키마 불변(D2). 번호 표기 없음
  - [x] T1.3 — Write failing tests for the two class change event schemas
    - 새 `packages/shared/src/protocol/classChangeEvents.test.ts`: `progress:classChangeComposing{}`·`progress:classChanged{}` 통과, 추가 키·`correlationId` 거부, 두 견본이 `serverEventSchema.safeParse` 성공
  - [x] T1.4 — Implement classChangeEvents.ts with two state event schemas
    - 새 `packages/shared/src/protocol/classChangeEvents.ts`(< 50): 머리말에 성공 응답 순서(`progress:classChanged` → `character:stats`, 직업 값은 싣지 않음 — 클라이언트에 직업 라이브 상태가 없다)
  - [x] T1.5 — Register class change schemas in protocol barrels
    - `commands.ts`: `import * as boardCommands from './boardCommands.js'` 줄 바로 뒤 `import * as classChangeCommands from './classChangeCommands.js'` 1줄, union 끝 `  boardCommands.boardDeleteCommandSchema,` 줄 바로 뒤 주석 1줄 + 2줄
    - `events.ts`: `import * as skillEvents from './skillEvents.js'` 줄 바로 뒤 1줄, union 끝 `  boardEvents.boardObservedEventSchema,` 줄 바로 뒤 주석 1줄 + 2줄
    - `index.ts`: 파일 끝 `} from './boardEvents.js'` 줄 바로 뒤에 명령 export 블록(`CLASS_CHANGE_TEXT`·두 스키마·두 타입)과 이벤트 export 블록
  - [x] T1.6 — Bump PROTOCOL_VERSION to BASE_V + 1 with history entry
    - `version.ts`: 상수 1줄 수정, 마지막 이력 항목(`62 — peek-steal-skills:` 항목, 병합 뒤면 develop의 마지막 항목) 뒤 빈 줄 + 이력 항목(`NN — class-change-command: 직업전환 명령 progress:classChangeOpen·progress:classChange와 이벤트 progress:classChangeComposing·progress:classChanged. 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(BASE_V) + 1이며, 앞서면 develop + 1로 다시 매긴다(D12).`, 3줄 안)
    - `version.test.ts` 5·6행, `index.test.ts` 97행 번호 수정
  - [x] T1.7 — Add two event rows to client classification tables and tests
    - `errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `  'progress:taught': true,` 줄 바로 뒤 주석 1줄 + `'progress:classChangeComposing': true`·`'progress:classChanged': true`(본인 조작 결과)
    - `combatLogFilter.ts` `COMBAT_LOG_TYPES`: `  'progress:teachObserved': false,` 줄 바로 뒤 주석 1줄 + 2행 모두 false
    - `errorLifetime.test.ts`: `CLEARING_TYPES`의 `  'progress:taught',` 줄 바로 뒤 2행(P-L 산정)
    - `combatLogFilter.test.ts`: `EXPECTED`의 `  'progress:teachObserved': false,` 줄 바로 뒤 2행, `FIXTURES`의 `'progress:trained'` 블록 닫는 `  },` 바로 뒤(`  'progress:studied': {` 앞) 견본 2개(각 한 줄 `{ type: … }`)
- **Completion Criteria**:
  - [x] `docs/_local/topics/class-change-command/line-baseline.txt`가 P-L 표의 21개 경로를 담고, `git status --porcelain docs/_local` 출력이 비어 있다(git-ignored)
  - [x] `pnpm --filter shared exec vitest run src/protocol/classChangeCommands.test.ts src/protocol/classChangeEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과
  - [x] `pnpm --filter client exec vitest run src/transport/errorLifetime.test.ts src/components/combatLogFilter.test.ts` 통과(키 집합 비교·FIXTURES 스키마 통과 포함)
  - [x] `grep -nE 'PROTOCOL_VERSION = ' packages/shared/src/protocol/version.ts`의 값이 P-V의 BASE_V + 1
  - [x] `git diff "$MB" -- packages/shared/src/protocol/classChangeCommands.test.ts | grep -cE '^\+[^+].*// command7\.c:(1119|1125|1134|1138|1142|1181|1193|1168)'`가 8 이상
  - [x] `git diff "$MB" -- packages/shared/src/protocol/classChangeCommands.ts | grep -nE "^\+[^+].*'직업전환이 되지 않았습니다'"` 출력 1줄 이상(마침표 없는 원문)
  - [x] P-A: `git diff --numstat "$MB" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts packages/client/src/transport/errorLifetime.test.ts packages/client/src/components/combatLogFilter.test.ts`의 모든 행 둘째 열 0, `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1
  - [x] P-L 상한 검사 출력 없음(`errorLifetime.test.ts` ≤ B+2, `combatLogFilter.test.ts` ≤ B+4 포함), P-N 출력 없음(`classChangeCommands.ts` < 90, `classChangeEvents.ts` < 50)
  - [x] P-F exit 0, `renameRemember` 이름 검사 출력 0·exit 1, P-T 허용 목록 안
  - [x] P-G 번호 표기 검사 출력 0, exit 1
  - [x] P-Q 통과
- **Done**: f63ea29cb111539f518315466e5c253f6973a3da
- **Commit**: `feat(shared): 직업전환 와이어 명령과 이벤트를 더한다`
  ```
  직업전환 열기·확정 명령과 본인 상태 이벤트 두 개, 원문 문구 표를 새
  파일에 두고 union에 등록한다. 두 명령은 인자가 없고 새 직업은 서버가
  지금 방에서 정한다. 판별 union variant 추가로 구버전이 거부하므로
  프로토콜 번호를 merge-base + 1로 올리고, 클라이언트 오류 수명·전투 로그
  분류 표에 두 이벤트를 더한다.

  Refs #346
  Refs #206
  ```

### [x] Story 2: 직업전환 원본 판정과 직업·레벨 적용 순수 규칙을 추가한다
- **Type**: tdd
- **Goal**: 새 `progression/classChange.ts`가 `trainingRoomClass`·`judgeClassChange`·`applyClassChange`를 원본 판정 순서(C1 → C2 → C4 → C5 → C6)와 K3~K6 식대로 두고, 원본 줄 번호 표 테스트·경계·실데이터(수련장 8방)·fast-check property(연마 해석과 같은 사상, 경험치·레벨 관계)로 고정한다.
- **Tasks**:
  - [x] T2.1 — Write failing source-table tests for judgeClassChange order
    - 새 `packages/server/src/progression/classChange.test.ts`(P-R 규약): 상수 `CLASS_CHANGE_EXP_COST === 100000`, `CLASS_CHANGE_MAX_CLASS === 8`
    - C1 // command7.c:1119-1124: 실명(PBLIND) 검사(4)·방 1015·경험치 200,000 → `blind`, 같은 실명 캐릭터가 비수련장(방 1001)에서도 `blind`(실명이 수련장보다 먼저)
    - C2 // command7.c:1125-1128: 방 1001, 실명 아님 → `not-training-room`
    - C4 // command7.c:1134-1137: 직업 9·10·11·12 in 1015 → `class-locked`, 직업 9가 1015의 새 직업과 같지 않아도·경험치 0이어도 `class-locked`(C4가 C5·C6보다 먼저)
    - C5 // command7.c:1138-1141: 권법가(2) in 1015 → `same-class`, 경험치 0이어도 `same-class`(같은 직업 거부가 경험치 검사보다 먼저)
    - C6 // command7.c:1142-1145: 경험치 99,999 → `insufficient-exp`, 100,000·100,001 → `{ ok: true, newClass: 2 }`
    - `judgeClassChange`가 입력 캐릭터·방을 바꾸지 않는다(깊은 비교)
  - [x] T2.2 — Write failing tests for trainingRoomClass bit mapping
    - C3 // command7.c:1129-1133: 방 비트 RTRAIN+1·+2·+3 조합 8가지 → 1~8(MSB부터), RTRAIN 비트가 없어도 계산한다(K3는 RTRAIN을 다시 보지 않음), 다른 비트(0·2·7)는 결과에 영향이 없다
  - [x] T2.3 — Write failing tests for applyClassChange experience and level
    - K4·K6 // command7.c:1163-1167: 레벨 37·경험치 100,000·검사(4) → 새 직업 2 → 경험치 0·레벨 1·직업 2
    - 경험치 120,000 → 레벨 25, 200,000 → 37, 레벨 62·1,000,000 → 61, 레벨 90·5,000,000 → 90(강등 없음)
    - 미뤄진 강등: 사망으로 `level = expToLevel(exp) + 1`인 캐릭터에서 `expToLevel(exp - 100000) = level - 1`이면 정확히 1레벨 내려간다 / `= level`이면 그대로
    - 레벨 1(강등 없음, `downLevel` 미호출 — `vi.spyOn` 대신 결과 `level === 1`·`stats` 참조 비교)·레벨 2 경계
    - K6 능력치 // player.c:842-847: 레벨 40·경험치 200,000 → 레벨 37, `level_cycle[새 직업][(40-2)%10]` 능력치만 −1이고 옛 직업 표 슬롯이 아니다(옛·새 직업 슬롯이 다른 직업 쌍으로 단언)
    - K6 잠력격발 // player.c:826-831: 활성 잠력격발 + 강등 1회 → `upDmg.until === null`(readyAt 유지) / 강등 0회 → 그대로, `hpCurrent`가 유효 최대치(+100) 기준으로만 클램프. 만료 경계 `until === now`
    - 마무리 클램프: 강등 없이 새 직업 최대치가 작아지면 `hpCurrent`·`mpCurrent`가 새 최대치로 내려가고, 최대치보다 작으면 그대로(올리지 않는다, D5)
    - 바뀌지 않는 필드(`spells`·`realm`·`selfBuffs`·`gold`·`alignment`·`currentRoom`·장비)가 참조까지 같다, 입력 객체 불변
  - [x] T2.4 — Implement classChange.ts pure rules and constants
    - 새 `packages/server/src/progression/classChange.ts`(< 150): `CLASS_CHANGE_EXP_COST`·`CLASS_CHANGE_MAX_CLASS`, `trainingRoomClass(room)`(`RTRAIN`은 `./train.js`에서, `hasFlag`는 `../world/door.js`에서 import만), `judgeClassChange(char, room, flags)`(`F_ISSET(flags, PBLIND)`는 `../world/hexFlags.js`에서), `applyClassChange(char, newClass, now)`(K4·K5 → `while (c.level > n) c = downLevel(c, now)` → `resolveEffectiveHpMax`/`MpMax(c, now)`로 클램프). 동결 파일(`train.ts`·`door.ts`·`hexFlags.ts`·shared progression)은 import만 한다
  - [x] T2.5 — Add real-data test for the eight training rooms
    - 새 `packages/server/src/progression/classChange.realData.test.ts`(`loadWorldGraph`): RTRAIN 방이 정확히 8개, 방 번호 → 직업이 1019→1·1015→2·1036→3·1017→4·1034→5·1053→6·1038→7·1055→8, 직업 1~8이 한 번씩, 1001(광장)은 RTRAIN이 없다
  - [x] T2.6 — Add fast-check properties for room mapping and level relation
    - 새 `packages/server/src/progression/classChange.property.test.ts`:
    - 임의 방 플래그 배열과 직업 1~8(실명 아님, 초인 아님, 낮은 레벨)에 대해 "RTRAIN이 있고 `trainingRoomClass(room) === class`"이면 `train()` 결과가 `not-training-room`·`class-mismatch`가 아니고, 아니면 둘 중 하나다(연마 해석과 같은 사상)
    - 임의 캐릭터(직업 1~8, 레벨 1~100, 경험치 ≥ 100,000, 잠력격발 임의)·새 직업 1~8에 대해 `class === newClass`, `experience === old - 100000`, `level === min(old.level, expToLevel(experience))`, 능력치 합 감소량 = 건너간 4의 배수 강등 전 레벨 L 중 `level_cycle[newClass][(L-2)%10] !== 0`인 수, `hpCurrent ≤ resolveEffectiveHpMax(결과, now)`·`mpCurrent` 대칭, `hpCurrent ≤ old.hpCurrent`, 나머지 필드는 참조까지 같다(`stats`·`hpCurrent`·`mpCurrent`·`upDmg`·`level`·`class`·`experience` 제외), 결과가 `characterSchema.safeParse` 통과
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/progression/classChange.test.ts src/progression/classChange.realData.test.ts src/progression/classChange.property.test.ts src/progression/train.test.ts` 통과
  - [x] `git diff "$MB" -- packages/server/src/progression/classChange.test.ts | grep -cE '^\+[^+].*// (command7\.c:(1119|1125|1129|1134|1138|1142|1163)|player\.c:(826|842))'`가 9 이상
  - [x] `git diff "$MB" -- packages/server/src/progression/classChange.realData.test.ts | grep -cE '^\+[^+].*(1019|1015|1036|1017|1034|1053|1038|1055)'`가 8 이상
  - [x] P-L·P-N 출력 없음(`classChange.ts` < 150, 테스트 < 390·< 120·< 250), P-F exit 0(`train.ts`·`door.ts`·`hexFlags.ts`·shared progression·`data/world` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: ff06bb7557b747e0a80d62a3fc9e46c580b6c5c2
- **Commit**: `feat(server): 직업전환 원본 판정과 직업·레벨 적용 규칙을 더한다`
  ```
  수련장 방 비트로 새 직업을 읽고, 실명·수련장·직업 상한·같은 직업·경험치
  순서로 판정하는 순수 함수와, 직업을 바꾼 뒤 경험치 10만을 빼고 새 직업
  표로 레벨을 내리는 적용 함수를 만든다. 체력·도력은 새 최대치로 클램프만
  한다. 원본 줄 번호 표, 수련장 8방 실데이터, 연마 해석과 같은 사상임을
  보이는 property로 고정한다.

  Refs #346
  Refs #206
  ```

### [x] Story 3: 직업전환 열기·확정 명령 핸들러를 추가한다
- **Type**: tdd
- **Goal**: `createClassChangeHandler(deps)`가 스펙 §3.4·§3.5대로 열기 명령은 판정 후 `progress:classChangeComposing`만 보내고, 확정 명령은 지금 방·지금 문서로 다섯 게이트를 다시 본 뒤 적용 결과를 `commitRefreshedCharacter`로 확정하며, 재조립 → register → `markCharacterDirty` 1회 순서를 실 `DirtyTracker` 테스트로 고정한다.
- **Tasks**:
  - [x] T3.1 — Create classChange testutil with rooms, characters and spies
    - 새 `packages/server/src/ws/handlers/classChange.testutil.ts`: 고정 `now`, 방(1015 국술관·1017 검무관·1001 광장, 실데이터와 같은 번호·플래그), 행위자 라이브 엔트리(검사 4·레벨 37·경험치 100,000), 등록 전투상태 유무, `register`·`markCharacterDirty`·`combatRegistry` spy, `TrainHandlerDeps` 모양의 deps
  - [x] T3.2 — Write failing handler tests for open command gates and reply
    - 새 `packages/server/src/ws/handlers/classChange.test.ts`(P-R 규약): C1·C2·C4·C5·C6 거부 → `error{rule_rejected, CLASS_CHANGE_TEXT 원문, correlationId: id}` 1건, register·마킹·전투상태 등록 0회 // command7.c:1119-1145
    - C7 // command7.c:1146·:1181-1187: 통과 → `progress:classChangeComposing` 1건(배열 아님 또는 길이 1), register·마킹 0회, 라이브 문서 참조 불변
    - 입력은 등록 전투상태가 있으면 `applyVitals` 값(전투상태 hp가 문서보다 낮을 때 결과 hp가 전투상태 기준), 없으면 라이브 문서
    - 라이브 없음·방 없음 → `error{internal}`
  - [x] T3.3 — Write failing handler tests for confirm recheck and apply
    - K3 // command7.c:1158-1162: 1015에서 열고 확정 직전 방을 1017로 바꿈(행위자 직업은 2가 아닌 경우) → 새 직업은 확정 시점 방(1017 → 4)으로, 행위자 직업이 4면 C5 문구로 거부
    - 재검사(D7): 열고 나서 실명이 됨 → C1 문구, 수련장 밖으로 이동 → C2 문구, 경험치가 99,999로 줄어듦 → C6 문구, 직업이 9로 바뀜 → C4 문구. 모두 상태·마킹 불변
    - 열기 없이 바로 확정(조작 프레임)도 같은 게이트를 탄다
    - K4·K6·K7 // command7.c:1163-1168: 성공 → 응답 `[progress:classChanged, character:stats]` 순서, stats `level 1`·`experience 0`·`hpMax`·`mpMax`가 새 직업 식(`resolveHpMax({class:2, level:1})`)
    - 은신(PHIDDN) 행위자는 은신 유지, `world:room`·관찰 통지·`chat:notice` 없음(응답 이벤트 타입이 정확히 두 개)
    - 착용 물건·`spells`·`gold`가 그대로(D11)
  - [x] T3.4 — Implement createClassChangeHandler for open and confirm types
    - 새 `packages/server/src/ws/handlers/classChange.ts`(< 170): `ClassChangeHandlerDeps extends RefreshCombatStateDeps`(`liveRegistry: Pick<…, 'get'|'register'>`·`resolveRoom`·`markCharacterDirty`·`now`, `announce`·`rng`·`releaseStealth`·`sendToRoom` 없음, D10), 거부 사유 → 문구 `Record<reason, string>`(`CLASS_CHANGE_TEXT` 참조, 빠짐없이 강제). 한 팩토리가 두 타입을 narrow로 가른다. `now` 1회 → 라이브·방 → 입력(`applyVitals`) → `composeCharacterFlags(입력, now)` → `judgeClassChange` → (확정만) `applyClassChange` → `commitRefreshedCharacter(deps, live, 결과, now)` → `[{type:'progress:classChanged'}, characterStatsEvent(결과, now)]`
  - [x] T3.5 — Add mark-order test with real DirtyTracker for confirm
    - 새 `packages/server/src/ws/handlers/classChange.markOrder.test.ts`(`forgeMarkOrder.test.ts` 모양): 확정 성공에서 전투상태 재조립 → `register` → `markCharacterDirty`를 `invocationCallOrder`로 단언, `markCharacterDirty` 1회, 실 `DirtyTracker`에 캐릭터 키 1개·objects 키 0개, 마킹된 문서가 응답 `character:stats`의 원천 문서와 같은 참조. 재조립이 던지면 예외가 핸들러 밖으로 나가고 register·마킹 0회
  - [x] T3.6 — Add property test for handler side effects and event schema
    - 새 `packages/server/src/ws/handlers/classChange.property.test.ts`(fast-check): 임의 상태(직업 1~12, 레벨, 경험치, 실명 여부, 방 1001·RTRAIN 8방, 명령 두 타입)에서 거부·열기면 register·마킹·전투상태 등록 0회, 확정 성공이면 register 1회·`markCharacterDirty` 1회. 응답 이벤트가 모두 `serverEventSchema` 통과(거부는 `rule_rejected`만, `bad_payload` 없음)
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/classChange.test.ts src/ws/handlers/classChange.markOrder.test.ts src/ws/handlers/classChange.property.test.ts src/ws/handlers/train.test.ts` 통과
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/classChange.test.ts | grep -cE '^\+[^+].*// command7\.c:(1119|1125|1134|1138|1142|1146|1158|1163|1168)'`가 9 이상
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/classChange.ts | grep -nE '^\+[^+].*(markObjectDirty|releaseStealth|sendToRoom|announce|rng)'`가 출력 0, exit 1
  - [x] 마킹 순서 테스트가 `markCharacterDirty` 호출 수 1·`invocationCallOrder` 순서·재조립 실패 시 0회를 단언한다(`git diff "$MB" -- packages/server/src/ws/handlers/classChange.markOrder.test.ts | grep -cE '^\+[^+].*invocationCallOrder'`가 1 이상)
  - [x] P-L·P-N 출력 없음(`classChange.ts` < 170, `classChange.test.ts` < 390), P-F exit 0(`commitRefreshedCharacter.ts`·`refreshCombatState.ts`·`characterStatsEvent.ts`·`handlers/train.ts`·`combat`·`character/flags.ts`·`save` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 72c84bcab871b1cdb6eaf11b28da5140db96793f
- **Commit**: `feat(server): 직업전환 열기·확정 명령 핸들러를 더한다`
  ```
  열기 명령은 판정을 통과하면 확인 질문 이벤트만 보내고 상태를 바꾸지
  않는다. 확정 명령은 대화 상태 없이 지금 방·지금 문서로 다섯 게이트를
  다시 본 뒤 직업·경험치·레벨을 바꾸고, 전투상태를 다시 조립해 라이브
  문서를 교체하고 캐릭터를 한 번 마킹한다. 결과 이벤트 뒤에 갱신된 스탯을
  붙인다.

  Refs #346
  Refs #206
  ```

### [x] Story 4: 직업전환 명령을 등록하고 실소켓으로 검증한다
- **Type**: tdd
- **Goal**: `classChange` 묶음이 있을 때만 두 명령을 등록하고 부팅 조립에서 `wiring.trainDeps`를 참조 그대로 실어, 실소켓에서 확정(본인 응답 순서·관찰자 무통지·라이브 반영·저장·재접속), 같은 직업 거부, 취소(확정 없음), 조작 프레임을 확인한다. `downLevel` JSDoc의 호출처 문장을 고친다.
- **Tasks**:
  - [x] T4.1 — Write failing router test for conditional classChange registration
    - 새 `packages/server/src/ws/router.classChange.test.ts`(`router.forge.test.ts` 모양): 묶음 없으면 `progress:classChangeOpen`·`progress:classChange` 모두 `unknown_type`, 있으면 핸들러로 디스패치. `buildGameCommandDeps`가 싣는 `classChange`가 `wiring.trainDeps`와 `toBe` 동일하고 `announce` 키가 없다(기존 `commandRegistryDeps.test.ts`는 고치지 않는다)
  - [x] T4.2 — Register classChange handler in router and command registry deps
    - `router.ts`: `import { createTrainHandler, type TrainHandlerDeps } from './handlers/train.js'` 줄 바로 뒤 `import { createClassChangeHandler, type ClassChangeHandlerDeps } from './handlers/classChange.js'` 1줄, `  readonly train?: TrainHandlerDeps` 줄 바로 뒤 주석 1줄 + `  readonly classChange?: ClassChangeHandlerDeps`, `registry.set('progress:train', createTrainHandler(deps.train))`를 감싼 블록의 닫는 `  }` 바로 뒤 `if (deps?.classChange !== undefined) { … }` 블록(한 인스턴스를 두 타입에 등록, 5줄)
    - `commandRegistryDeps.ts`: `    train: { ...wiring.trainDeps, announce: createWorldAnnouncer(wiring.castDeps) },` 줄 바로 뒤 `    classChange: wiring.trainDeps,` 1줄. import 없음
  - [x] T4.3 — Update downLevel JSDoc to name class change as production caller
    - `levelUp.ts`: `   * **현재 프로덕션 호출처는 0건이다** — …`·`   * 고정하며, 호출처가 생기면(전직 등) …` 두 줄을 "프로덕션 호출처는 직업전환(`server/src/progression/classChange.ts` `applyClassChange`)이다 — 직업을 바꾼 뒤 `expToLevel` 아래로 반복 호출해 새 직업 `level_cycle`로 내린다. 사망은 레벨을 유지한다." 취지의 주석 2~3줄로 바꾼다. `downLevel` 본문·다른 줄은 바꾸지 않는다
  - [x] T4.4 — Add live-socket integration test for confirm, reject and cancel
    - 새 `packages/server/src/ws/classChangeLiveWorld.integration.test.ts`(`trainUpDmgLiveWorld.integration.test.ts` 모양, `mongoSocketHarness.testutil.ts` 인자 변경 없음)
    - ① 검사(4)·레벨 37·경험치 100,000인 A와 관찰자 B가 방 1015에 있다. A `progress:classChangeOpen` → `progress:classChangeComposing` → A `progress:classChange` → A 소켓 `progress:classChanged` → `character:stats`(레벨 1·경험치 0) 순서. B는 그 뒤 보낸 자기 확인용 명령의 응답을 첫 프레임으로 받는다(관찰 통지·`world:room` 없음). 같은 세션 A `progress:train`이 `이곳은 당신의 수련장이 아닙니다`가 아닌 문구로 거부된다(라이브 반영 — 레벨 1·경험치 0이라 경험 부족). 연결을 닫고 저장 문서 `class 2`·`level 1`·`experience 0` → 재접속 진입 스탯이 같은 값
    - ② 같은 캐릭터를 방 1017(검무관, 직업 4)에 두고 열기 → `error{rule_rejected, '직업전환을 하려면 자신이 수련하는곳에서는 할 수 없습니다.'}`, flush 뒤 저장 문서 불변
    - ③ 열지 않고 바로 `progress:classChange`(조작 프레임)도 게이트를 탄다 — 경험치 99,999 캐릭터는 C6 문구, 문서 불변
    - ④ 취소 흐름(composer가 확정을 보내지 않음): 열기 → composing 뒤 확정 없이 다른 명령을 보내면 정상 처리되고, flush 뒤 저장 문서 불변(서버에 대화 상태 없음)
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/router.classChange.test.ts src/ws/classChangeLiveWorld.integration.test.ts src/ws/commandRegistryDeps.test.ts src/ws/trainUpDmgLiveWorld.integration.test.ts` 통과
  - [x] `git diff "$MB" -- packages/server/src/ws/classChangeLiveWorld.integration.test.ts | grep -cE '^\+[^+].*(1015|1017)'`가 2 이상
  - [x] P-A: `git diff --numstat "$MB" -- packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts` 모든 행 둘째 열 0, `packages/shared/src/progression/levelUp.ts` 둘째 열 4(계획 정정 8)이고 주석 전용 검사(P-A) 출력 0·exit 1
  - [x] P-L·P-N 출력 없음(`router.ts` ≤ B+8, `commandRegistryDeps.ts` ≤ B+2, `levelUp.ts` ≤ B+1, 통합 테스트 < 390), P-F exit 0(`liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`mongoSocketHarness.testutil.ts`·`save`·`data/world` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 5033dac4d787cf5b9fae39a5689a8ba950152a4a
- **Commit**: `feat(server): 직업전환 명령을 등록하고 실소켓 통합 테스트를 더한다`
  ```
  직업전환 묶음이 있을 때만 열기·확정 명령을 라우터에 등록하고 부팅
  조립에서 연마 의존을 그대로 싣는다. 실소켓으로 확정 응답 순서와 관찰자
  무통지, 라이브 반영, 저장과 재접속, 같은 직업 거부, 열기 없는 확정의
  재판정, 확정 없는 취소를 확인한다. 강등 함수 주석의 호출처를 고친다.

  Refs #346
  Refs #206
  ```

### [x] Story 5: 입력란 직업전환 동사를 열기 명령으로 보낸다
- **Type**: tdd
- **Goal**: 입력란 `직업전환`이 인자와 무관하게 `progress:classChangeOpen`을 보내고(D16, 로컬 거부 없음), 어떤 줄도 `bad_payload`가 되지 않음을 property로 고정한다.
- **Tasks**:
  - [x] T5.1 — Add failing change_class rows to core verb table tests
    - `interpretCoreVerbCommand.test.ts`(추가만): `    ['수련', 'train'], // global.c:317` 줄 바로 뒤 `['직업전환', 'change_class'], // global.c:375` 1행, `    ['철수 2 사과 수련', commandOf({ type: 'progress:train' })], // command7.c:529 (인자 버림)` 줄 바로 뒤 `['직업전환', commandOf({ type: 'progress:classChangeOpen' })], // command7.c:1111`·`['아무거나 직업전환', …] // command7.c:1111 (cmnd 인자를 읽지 않음)` 행. describe 제목 줄은 고치지 않는다
  - [x] T5.2 — Add change_class branch to interpretCoreVerbCommand
    - `interpretCoreVerbCommand.ts`: `CoreVerbHandler` 합집합 줄에 `| 'change_class'`(수정 1줄), 머리 주석의 인자 없는 동사 단락(`// 로컬 거부는 없다. 숨어·숨겨(D8)는…` 단락 끝 `// 있으면 원본의 방 바닥 물건 숨기기(:799-832)인데 이식되지 않아 passthrough로 둔다.` 줄) 바로 뒤 `// 직업전환(command7.c:1111)도 cmnd 인자를 읽지 않아 progress:classChangeOpen을 보낸다(확인은 composer).` 1줄, switch의 `    case 'train':`·`      return command({ type: 'progress:train' })` 바로 뒤 `case 'change_class':` + `return command({ type: 'progress:classChangeOpen' })` 2줄
  - [x] T5.3 — Add change_class row after train in HANDLERS
    - `interpretCommandLine.ts`: `  ['train', (parsed) => interpretCoreVerbCommand('train', parsed)],` 줄 바로 뒤 `  ['change_class', (parsed) => interpretCoreVerbCommand('change_class', parsed)],` 1행. import 없음
  - [x] T5.4 — Add property test that change_class lines never yield bad_payload
    - 새 `packages/client/src/commandLine/interpretCommandLine.changeClass.property.test.ts`(fast-check): 임의 인자 조각 0~4개(한글·숫자·공백 섞음, `!`로 시작하지 않음) + ` 직업전환` 줄의 결과가 passthrough·거부가 아닌 `progress:classChangeOpen` 명령이고 `clientCommandSchema.safeParse`를 통과한다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretCoreVerbCommand.test.ts src/commandLine/interpretCommandLine.changeClass.property.test.ts src/commandLine/interpretCommandLine.coreVerbs.property.test.ts` 통과
  - [x] 기존 입력란 테스트가 통과(`pnpm --filter client exec vitest run src/commandLine`), P-T 출력이 허용 목록 안(`interpretCoreVerbCommand.test.ts`만 이 Story에서 새로 수정)
  - [x] P-A: `git diff --numstat "$MB" -- packages/client/src/commandLine/interpretCommandLine.ts` 첫째 열 1·둘째 열 0, `interpretCoreVerbCommand.ts` 둘째 열 1, `interpretCoreVerbCommand.test.ts` 둘째 열 0
  - [x] `git diff "$MB" -- packages/client/src/commandLine/interpretCoreVerbCommand.test.ts | grep -cE '^\+[^+].*(global\.c:375|command7\.c:1111)'`가 3 이상
  - [x] P-L·P-N 출력 없음(`interpretCommandLine.ts` ≤ B+1, `interpretCoreVerbCommand.ts` ≤ B+6, 테스트 ≤ B+6, 새 property < 120), P-F exit 0(`oracleVerbTable.ts`·`tokenizeCommandLine.ts` 포함)
  - [x] P-Q 통과
- **Done**: 94b7d0aa7718ad577ee526319ef84d2b39b3853e
- **Commit**: `feat(client): 입력란 직업전환 동사를 열기 명령으로 보낸다`
  ```
  원본처럼 인자를 읽지 않는 동사로 보고 직업전환 줄을 인자와 무관하게
  열기 명령으로 보낸다. 로컬 거부는 없고 판정은 모두 서버가 한다. 어떤 줄도
  와이어 스키마를 벗어나지 않음을 property로 고정한다.

  Refs #346
  Refs #206
  ```

### [x] Story 6: 직업전환 확인을 받는 composer 갈래를 추가한다
- **Type**: tdd
- **Goal**: `progress:classChangeComposing`이 composer `classChange` 갈래를 열고, 확인 줄이 `예`로 시작하면(`line.startsWith('예')`, D17) `progress:classChange{}` 하나를, 그 밖이면 취소 안내 `직업전환이 되지 않았습니다`를 내고 idle로 돌아가게 한다.
- **Tasks**:
  - [x] T6.1 — Write failing tests for classChange composer branch and full flow
    - 새 `packages/client/src/commandLine/composerClassChange.test.ts`(P-R 규약), `composer.ts`의 `startComposer`·`feedLine`·`composerPrompt`·`composerHint` 경유:
    - 시작: idle에서 `progress:classChangeComposing` → `{ kind: 'classChange' }`, 자리표시 `': '`, hint `''`
    - K1 // command7.c:1189-1190: `예`·`예스`·`예아니오` → effect `[send {type:'progress:classChange'}]`, idle, consumed true
    - K2 // command7.c:1193-1194: ` 예`(앞 공백)·`아니오`·`` (빈 줄)·`네` → effect `[notice '직업전환이 되지 않았습니다']`(마침표 없음), 송신 0, idle
    - 전 흐름: forge 갈래 진행 중 `progress:classChangeComposing`이 갈래를 덮고, classChange 진행 중 `forge:composing`이 덮는다. idle `feedLine`은 consumed false. `resetComposer` 뒤 idle
    - send의 command가 `clientCommandSchema.safeParse` 통과
  - [x] T6.2 — Implement composerClassChange.ts branch handler
    - 새 `packages/client/src/commandLine/composerClassChange.ts`(< 60): `ClassChangeComposerState`(`{ readonly kind: 'classChange' }`), `startClassChangeComposer()`, `classChangeComposerBranch`(`onLine`·`prompt` `': '`·`hint` `''`), 취소 문구는 `CLASS_CHANGE_TEXT.cancelled`. 타입은 `./composer.js`에서 `import type`만(composerForge 선례)
  - [x] T6.3 — Register classChange branch in composer tables
    - `composer.ts`: 머리 주석 마지막 줄(`// 대장간(smithy-forge-commands)은 …composerForge.ts에 둔다.`) 바로 뒤 주석 1줄, `} from './composerForge.js'` import 블록 바로 뒤 import 블록(5줄), `export type { ForgeComposerState } from './composerForge.js'` 바로 뒤 재노출 1줄, `ComposerState` 합집합 줄과 `ComposerStartType` 합집합 줄에 항 1개씩(수정 2줄), `  'forge:composing': (event) => …,` 행 바로 뒤 `  'progress:classChangeComposing': () => startClassChangeComposer(),`, `  forge: forgeComposerBranch,` 행 바로 뒤 `  classChange: classChangeComposerBranch,`
  - [x] T6.4 — Add fast-check property for confirm line decision
    - 새 `packages/client/src/commandLine/composerClassChange.property.test.ts`: 임의 문자열 줄에 대해 `startsWith('예')`면 effect가 `send progress:classChange` 하나, 아니면 notice 하나이고 둘 다 idle·consumed true로 끝나며, send의 command는 `clientCommandSchema`를 통과한다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/composerClassChange.test.ts src/commandLine/composerClassChange.property.test.ts src/commandLine/composerForge.test.ts src/commandLine/composerForge.property.test.ts` 통과
  - [x] `git diff "$MB" -- packages/client/src/commandLine/composerClassChange.test.ts | grep -cE '^\+[^+].*// command7\.c:(1189|1190|1193)'`가 2 이상, `grep -cE "^\+[^+].*' 예'"`(앞 공백 취소 행)가 1 이상
  - [x] P-A: `git diff --numstat "$MB" -- packages/client/src/commandLine/composer.ts` 둘째 열 2, `packages/client/src/commandLine/composer.test.ts` 둘째 열 2(계획 정정 9)
  - [x] P-L·P-N 출력 없음(`composer.ts` ≤ B+12, `composerClassChange.ts` < 60, 테스트 < 220·< 150), P-F exit 0(`composerMail.ts`·`composerBoard.ts`·`composerForge.ts`·`useComposer.ts`·`App.tsx` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 9096b106801a1b4616d6f6531ca3ed53ac9ede52
- **Commit**: `feat(client): 직업전환 확인을 받는 composer 갈래를 더한다`
  ```
  확인 질문 이벤트가 열고 다음 입력 줄 하나를 받는 갈래를 더한다. 원본처럼
  줄이 예로 시작하면(앞 공백 없이) 확정 명령 하나를 보내고, 그 밖의 줄은
  마침표 없는 원문으로 취소를 알린 뒤 대기 상태로 돌아간다.

  Refs #346
  Refs #206
  ```

### [x] Story 7: 직업전환 확인 질문과 결과 문구를 표시한다
- **Type**: tdd
- **Goal**: 두 이벤트가 스펙 §3.7 표의 원문 문구(확인 질문 두 줄은 공백 하나로 잇고 프롬프트 끝 `: `는 버림)로 그려진다.
- **Tasks**:
  - [x] T7.1 — Write failing literal tests for describeClassChangeEvent
    - 새 `packages/client/src/components/describeClassChangeEvent.test.ts`: `progress:classChangeComposing` → `직업전환을 하려면 경험치 10만이 필요합니다. 정말로 직업전환을 하시겠습니까?(예/아니오)` // command7.c:1181-1187, `progress:classChanged` → `당신의 직업이 전환되었습니다.` // command7.c:1168, 그 밖 이벤트 → `undefined`
    - `describeEvent` 경유 결과가 같다
  - [x] T7.2 — Implement describeClassChangeEvent and delegate from describeEvent
    - 새 `packages/client/src/components/describeClassChangeEvent.ts`(< 40, `describeForgeEvent.ts` 모양, 문구는 `CLASS_CHANGE_TEXT`)
    - `describeEvent.ts`: `import { describeAccountEvent } from './describeAccountEvent'` 줄 바로 뒤 import 1줄, `progress:trained` 분기 블록(`    return describeProgressTrained(event)` 다음 닫는 `  }`) 바로 뒤 2줄
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/describeClassChangeEvent.test.ts src/components/describeForgeEvent.test.ts` 통과
  - [x] `git diff "$MB" -- packages/client/src/components/describeClassChangeEvent.test.ts | grep -nE '^\+[^+].*필요합니다\. 정말로 직업전환을 하시겠습니까\?\(예/아니오\)'` 출력 1줄 이상
  - [x] P-A: `git diff --numstat "$MB" -- packages/client/src/components/describeEvent.ts` 첫째 열 3, 둘째 열 0
  - [x] P-L·P-N 출력 없음(`describeEvent.ts` ≤ B+3, `describeClassChangeEvent.ts` < 40), P-F exit 0(`EventLog.tsx`·`wsClient.ts` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: db885febce38d70c9f27751226da4163b3e6f15f
- **Commit**: `feat(client): 직업전환 확인 질문과 결과 문구를 그린다`
  ```
  확인 질문 이벤트는 원문 두 줄을 공백 하나로 이어 한 행으로, 결과
  이벤트는 원문 한 줄로 그린다. 문구는 공유 원문 표에서 가져온다.

  Refs #346
  Refs #206
  ```

### [ ] Story 8: 직업전환 기준 절을 더하고 프로토콜·동사·성장 문서를 갱신한다
- **Type**: config
- **Goal**: `docs/specs/growth-personal-commands.md`에 §직업전환 절을 두고(D15 두 갈래), `transport-protocol.md`(상단 bump 행 이력 보존 규칙 포함)·`command-line-verbs.md`·`progression.md`를 갱신한다.
- **Tasks**:
  - [ ] T8.0 — Choose D15 branch by checking growth doc on origin/develop
    - `git fetch origin develop` 뒤 `git cat-file -e origin/develop:docs/specs/growth-personal-commands.md`
    - **exit 0 → 갈래 A(develop에 있음)**: 먼저 `git merge origin/develop`으로 develop을 병합하고 P-V 재번호 절차(번호·이력·B 재측정)를 끝낸다. 그다음 P-0으로 새 MB를 잡고 `docs/specs/growth-personal-commands.md <B> 180` 한 줄을 `line-baseline.txt`에 더한다. 이 파일은 P-A(삭제 1)·P-L(B+180) 대상이다
    - **exit 0이 아님 → 갈래 B(develop에 없음)**: 새 파일로 만든다. P-N(< 260, < 400) 대상이다. 머리(제목·범위 문단·§후속 자리 표)는 첫 부분 스펙 D15·§1.3(`git show b22bf353:docs/topics/item-rename-stone-memory/spec.md`)에서 가져오고, §후속 표의 직업전환 행은 처음부터 "이식됨"으로 쓴다. 명명·기억 절은 쓰지 않는다. PR 본문에 "item-rename-stone-memory가 나중에 병합되면 add/add 충돌을 풀며 두 절을 합친다"를 적는다. 이 토픽 병합 전에 develop에 그 파일이 생기면(item-rename-stone-memory 먼저 병합) develop 병합 때 develop 파일을 그대로 두고 이 토픽 §직업전환 절을 갈래 A 형태로 다시 더한 뒤 갈래 A 검사를 돌린다
  - [ ] T8.1 — Add class change section to growth-personal-commands.md
    - `## 직업전환` 절(< 180줄): 구성 요소 표(§3.1), 원본 판정 표 C1~C7·K1~K8(원본 줄 번호), 수련장 8방 실데이터·경험치 곡선 요약(§1.1.3), 와이어 요약(번호 표기 없음), 서버 흐름(§3.4·§3.5), 순수 규칙(§3.3), 입력란·composer·표시(§3.6·§3.7), 원본과의 알려진 차이(§3.9), 검증 파일 목록, 유효한 결정(D1~D18 중 유효 항목, 패거리 명단은 §후속 자리 문장으로, D13)
    - 갈래 A: 기존 절 뒤(§후속 자리 절 앞)에 절을 더하고, §후속 표의 직업전환 행만 "이식됨"으로 고친다(삭제 1)
  - [ ] T8.2 — Update transport-protocol.md constant, bump rows and wire lists
    - 31행 `PROTOCOL_VERSION = NN` 문장(수정 1줄)
    - (계획 정정 8) `docs/specs/up-damage.md` 알려진 한계의 "`downLevel` 프로덕션 호출처 없음" 항목을 호출처가 직업전환이라는 사실로 고친다(수정 1줄)
    - 상단 기존 `- 직전 bump(…)` 행: 맨 앞 `직전`만 `그 전`으로(수정 1줄, 나머지 글자 그대로). 그 행 **바로 위**에 새 행 `- 직전 bump(NN-1 → NN, 프로토콜 vNN)는 #346 \`직업전환\`의 명령 \`progress:classChangeOpen\`·\`progress:classChange\`와 이벤트 \`progress:classChangeComposing\`·\`progress:classChanged\` 신설이다(\`protocol/classChangeCommands.ts\`·\`protocol/classChangeEvents.ts\`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(NN-1) + 1이며 상세는 [\`growth-personal-commands.md\`](growth-personal-commands.md)가 소유한다.` 1줄
    - 명령 목록: `progress:train` 항목의 마지막 하위 줄(`  - 기준은 [`progression.md`](progression.md)다.`, 다음 줄이 `- { type: 'progress:study', …`) 바로 뒤 두 명령 형태·응답(거부 `error{rule_rejected}`·열기 성공 `progress:classChangeComposing`·확정 성공 `progress:classChanged` → `character:stats`)·기준 문서 링크 1줄(번호 표기 없음)
    - 이벤트 목록: `progress:trained` 항목의 마지막 하위 줄(`  - 기준은 [`progression.md`](progression.md)다.`, 다음이 빈 줄과 `- { type: 'progress:studied', …`) 바로 뒤 두 이벤트 형태(필드 없음, `correlationId` 없음) 1줄
    - 하단 bump 요약의 마지막 항목(지금 `  - 61→62: #344 …`, 병합 뒤면 develop의 마지막 항목) 바로 뒤 `  - NN-1→NN: #346 progress:classChangeOpen·progress:classChange 명령, progress:classChangeComposing·progress:classChanged 이벤트 신설(classChangeCommands.ts·classChangeEvents.ts)` 1줄(코드 표기는 기존 항목 형식대로 백틱)
  - [ ] T8.3 — Add change_class verb row and trim the #346 row in verbs doc
    - 매핑 표 `` | `train` (수련) | `global.c:317` | `command7.c:529` | 무시 | `progress:train` | `` 행 바로 뒤 `` | `change_class` (직업전환) — 아홉 동사 밖, #346 | `global.c:375` | `command7.c:1111-1148` | 무시 | `progress:classChangeOpen`. 확인 줄은 composer `classChange` 갈래가 받는다(기준은 [`growth-personal-commands.md`](growth-personal-commands.md)) | `` 1행
    - 남는 passthrough 표 `| #346 성장·개인 설정 | …` 행에서 `` `change_class`(직업전환), `` 만 지운다(수정 1줄, 다른 동사 이름은 MB 그대로)
  - [ ] T8.4 — Update downLevel caller and out-of-scope lines in progression.md
    - "오라클 상태 guard" 항목 끝 문장 `` `downLevel`의 프로덕션 호출처는 아직 없다. `` → 호출처가 직업전환(`applyClassChange`, [`growth-personal-commands.md`](growth-personal-commands.md) §직업전환)이라는 문장(수정 1줄)
    - "범위 밖" 항목에서 `` 직업전환(`chg_class_main`), `` 을 지운다(수정 1줄)
- **Completion Criteria**:
  - [ ] `grep -nE '^## 직업전환' docs/specs/growth-personal-commands.md` 출력 1줄, `grep -cE 'command7\.c:(1119|1125|1129|1134|1138|1142|1146|1158|1163|1165|1168|1190|1193)' docs/specs/growth-personal-commands.md`가 13 이상
  - [ ] T8.0 갈래 기록: 갈래 A면 `git diff --numstat "$MB" -- docs/specs/growth-personal-commands.md` 둘째 열 1이고 P-L(B+180) 출력 없음, 갈래 B면 `git diff --name-only --diff-filter=A "$MB"`에 이 파일이 있고 `wc -l` < 260
  - [ ] P-B 상단 bump 행 검사 세 줄 모두 `OK`
  - [ ] `git diff "$MB" -- docs/specs/transport-protocol.md | grep -E '^\+[^+]' | grep -vE '^\+(- 직전 bump\(|- 그 전 bump\(|  - [0-9]+→[0-9]+: |\*\*`version\.ts`\*\*)' | grep -nE 'v[0-9]{2}|PROTOCOL_VERSION = [0-9]'`가 출력 0, exit 1
  - [ ] `grep -nE 'change_class' docs/specs/command-line-verbs.md` 출력이 매핑 표 1행뿐이다(남는 passthrough 표 행에 없음)
  - [ ] `grep -nE '프로덕션 호출처는 아직 없다' docs/specs/progression.md`가 출력 0, exit 1
  - [ ] P-A: `git diff --numstat "$MB" -- docs/specs/transport-protocol.md` 둘째 열 2(첫째 열 6), `docs/specs/command-line-verbs.md` 둘째 열 1(첫째 열 2), `docs/specs/progression.md` 둘째 열 2
  - [ ] P-G 번호 표기 검사 출력 0, exit 1. P-L(`transport-protocol.md` ≤ B+8, `command-line-verbs.md` ≤ B+2, `progression.md` ≤ B+2) 출력 없음, P-F exit 0(`save-policy.md` 포함), P-T 허용 목록 안
  - [ ] P-Q 통과
- **Commit**: `docs(specs): 직업전환 기준 절을 더하고 프로토콜·동사·성장 문서를 고친다`
  ```
  성장·개인 설정 기준 문서에 직업전환의 원본 판정 표, 서버 흐름, 입력란·
  composer·표시, 원본과의 차이를 담은 절을 두고 후속 표의 해당 갈래를
  이식됨으로 고친다. 프로토콜 문서는 기존 직전 bump 행을 그 전으로 내리고
  새 행과 명령·이벤트 줄, 요약 항목을 더한다. 동사 매핑 한 행을 더하고 남는
  passthrough 표에서 직업전환을 지우며, 성장 문서의 강등 호출처와 범위 밖
  목록을 고친다.

  Refs #346
  Refs #206
  ```

## 스펙과 다르게 판단한 점

1. **기존 줄 수정 예외 두 개 추가**: 스펙 §3.6·§3.8은 `composer.ts`의 `ComposerState`·`ComposerStartType` "합집합 1항"과 `interpretCoreVerbCommand.ts`의 `CoreVerbHandler` "합집합에 `'change_class'`"를 추가로 적었다. 세 합집합이 모두 한 줄짜리라 항을 더하면 그 줄이 바뀐다. 줄 바꿈 연속 항(`  | X`)은 Prettier 훅이 다시 접어 더 많은 줄을 바꾸므로, P-A 예외로 `composer.ts` 삭제 2·`interpretCoreVerbCommand.ts` 삭제 1을 둔다. 순증은 스펙 상한(B+12·B+6) 안이다.
2. **`interpretCoreVerbCommand.test.ts` 상한**: 스펙 §3.8 줄 수 표에 이 파일이 없어 B+6(동사 해석 1행 + 명령 행 최대 4 + 여유 1)으로 정했다. 스펙 §3.8이 허용한 "입력란 동사 표 테스트에 `직업전환` 행 추가"에 해당하며 삭제 0이다.
3. **`commandRegistryDeps` 참조 동일성 테스트 위치**: 스펙 §3.10은 "`commandRegistryDeps` 테스트"에서 `classChange`가 `wiring.trainDeps`와 같은 참조인지 보라고 했다. 기존 `commandRegistryDeps.test.ts`는 수정 허용 목록 밖이라 새 `router.classChange.test.ts`에서 확인한다(`router.forge.test.ts` 선례).
4. **실소켓 통합 보강**: 스펙 §3.10의 ①~③에 더해 관찰자 B가 아무 통지도 받지 않음(뒤이은 자기 명령 응답이 첫 프레임)과 ④ 확정 없는 취소(서버 무상태)를 넣었다. composer 확정·취소 자체는 클라이언트 순수 상태기계라 소켓 통합이 아니라 `composerClassChange.test.ts`의 전 흐름 테스트(`composer.ts` 진입점 경유)와 property로 고정한다.
5. **추가 테스트 파일**: 스펙에 이름이 없는 `progression/classChange.property.test.ts`(스펙 property 두 개를 한 파일에), `handlers/classChange.testutil.ts`, `handlers/classChange.property.test.ts`, `interpretCommandLine.changeClass.property.test.ts`(입력란 bad_payload 없음)를 둔다. 모두 400줄 미만이다.
6. **라우터 import 줄 수**: 스펙 §3.8은 router import를 2줄로 적었지만 핸들러와 deps 타입이 한 파일(`handlers/classChange.ts`)이라 1줄(100자 미만)로 쓴다. 필드 2 + 등록 블록 5와 합쳐 상한 B+8에 맞는다(상한은 그대로).
7. **스펙 허용 목록 밖의 낡은 문장(손대지 않음, 확인 필요)**: `levelUp.ts` `downLevel` JSDoc의 Precondition 단락(47-48행, "이 토픽에는 런타임 소비자가 없고 … chg_class_main은 Non-goal")과 `docs/specs/up-damage.md:257`("`downLevel` 프로덕션 호출처 없음 … 전직은 이식되지 않았다")도 직업전환 뒤 낡는다. 스펙이 수정을 허용한 줄은 JSDoc 두 줄과 `progression.md` 두 줄뿐이라 이 계획은 건드리지 않는다. 고치려면 스펙 허용 목록과 P-A 기대 삭제 수를 함께 늘려야 한다.
8. **계획 정정 — 낡은 문장 두 곳 수정(7번 뒤집기)**: 오케스트레이터 지시로 7번의 두 곳도 사실대로 고친다. `levelUp.ts` `downLevel` JSDoc Precondition 단락의 런타임 소비자 문장(두 줄)은 Story 4에서, `docs/specs/up-damage.md`의 "`downLevel` 프로덕션 호출처 없음" 항목(한 줄)은 Story 8에서 고친다. 주석·문서만이고 코드 동작은 바뀌지 않는다. P-A 기대 삭제 수를 `levelUp.ts` 2→4로 늘리고 `up-damage.md` 1을 더했으며, `line-baseline.txt`에 `docs/specs/up-damage.md <B> 0`을 더한다. PR 본문에 명시한다.
9. **계획 정정 — `composer.test.ts` 허용(Story 6)**: 기존 `composer.test.ts`의 `composer 표 구조` 테스트가 시작 표·갈래 표의 키 집합을 고정하고("행을 더할 때 함께 고친다"), 직업전환 행을 더하면 깨진다. 오케스트레이터 승인으로 P-T 허용 목록에 넣고, 범위는 두 배열에 `'progress:classChangeComposing'`·`'classChange'` 항 1개씩(수정 2줄, P-A 기대 삭제 2)으로 한정한다. 대장간(3f724094) 선례와 같다. PR 본문에 명시한다.
