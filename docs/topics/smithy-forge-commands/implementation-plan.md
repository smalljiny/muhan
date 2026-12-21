# Implementation Plan: smithy-forge-commands

## Overview

이슈 #345 전체(`제련`·`무기만들기`)를 옮긴다. 두 명령은 대장간 방(RFORGE 35)에서 composer `forge` 갈래로 종류·재료·담금질·이름·확인 다섯 단계를 원본 문구로 묻고, 확인 줄에서 확정 명령 `forge:make` 하나를 보낸다. 서버는 대화 상태를 갖지 않고 `forge:open`(진입 게이트 → `forge:composing{variant, classBarred}`)과 `forge:make`(방·611·금강석 직업 재검사 → 템플릿 900~904 복사·덮어쓰기 → 금화 검사 → `applyBuy`)만 처리한다. 생성·차감은 `applyBuy({transition: purchaseTransition, source: 'forge'})`로 "새 문서 먼저, 금화 차감 꼬리" 순서로 영속한다. 와이어(shared) → 순수 판정(server) → 핸들러(server) → 등록·실소켓(server) → 입력란·표시(client) → composer 갈래(client) → 기준 문서 순서로, 커밋마다 build·type-check·lint·test가 통과하게 쪼갠다.

## Spec Reference
> Based on: `docs/topics/smithy-forge-commands/spec.md` (develop cc05c4b5, D1~D15, Open Questions 없음)
> Decision record: `docs/topics/smithy-forge-commands/spec-decisions.md` (R1-1 `objnum` 미저장, R2-1 종류 hint 빈 값)

## Prerequisites

모든 Story가 아래 정의를 쓴다. 명령은 zsh에서 그대로 돌아가게 썼다(glob 인자 없음, pathspec 마법은 작은따옴표).

**P-0 merge-base**: `MB=$(git merge-base HEAD origin/develop)`. 각 Story 검사 전에 `git fetch origin develop` 뒤 다시 계산한다. develop을 토픽 브랜치에 병합하면 MB가 바뀌므로 P-L 기준값을 다시 기록한다.

**P-V 프로토콜 번호(D12)**: `PROTOCOL_VERSION`은 `BASE_V + 1`이다. `BASE_V`는 MB의 `packages/shared/src/protocol/version.ts` 값(`git show "$MB":packages/shared/src/protocol/version.ts | grep -E 'PROTOCOL_VERSION = '`). 이 계획 시점 develop 58 → 59. 병행 토픽 search-track-skills(#344 일부)가 59로 PR 직전이라 그쪽이 먼저 병합되면 이 토픽은 60이 된다. help-welcome-commands(#347 일부, 스펙 리뷰 중)와도 같은 번호를 다툰다.
- 규칙: 나중에 병합되는 쪽이 `git merge origin/develop`으로 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 양쪽 이력 주석 항목을 모두 보존한다.
- 재번호 때 고칠 곳(이 네 파일 밖에는 숫자가 없다):
  - `packages/shared/src/protocol/version.ts` — 상수 1줄, 이 토픽 이력 주석 항목의 번호·"병합 직전 develop 값(NN)"
  - `packages/shared/src/protocol/version.test.ts` — 테스트 이름과 `toBe(NN)` 2줄
  - `packages/shared/src/protocol/index.test.ts` — `toBe(NN)` 1줄
  - `docs/specs/transport-protocol.md` — 상단 `PROTOCOL_VERSION = NN` 문장, 상단 "직전 bump(NN-1 → NN …)" 문장, 하단 bump 요약의 `NN-1→NN` 항목(Story 7 이후에만 해당)
- 재번호 뒤 P-L 기준값을 새 MB로 다시 기록하고, build·type-check·lint·test를 다시 돌린다.
- 다른 문서·코드 주석·새 기준 문서·`transport-protocol.md` 명령 줄에는 `(vNN)` 같은 번호 표기를 쓰지 않는다(#369).

**P-C composer 유니온 충돌**: #347이 투표(`vote`)를 composer 갈래로 옮기면 `packages/client/src/commandLine/composer.ts`의 `ComposerState`·`ComposerStartType` 한 줄 유니온이 양쪽에서 바뀐다. 나중에 병합하는 쪽이 두 항목을 모두 보존한다. 표 행은 이 토픽이 `board` 행 바로 뒤를 쓴다.

**P-L 줄 수 상한 기준값**: Story 1 시작 때(첫 편집 전) `docs/_local/topics/smithy-forge-commands/line-baseline.txt`(git-ignored, 커밋하지 않음)에 `<경로> <B> <N>` 형식으로 아래 파일마다 한 줄씩 MB에서 실측한 B를 기록한다 — `git show "$MB":<경로> | wc -l | tr -d ' '`.

| 경로 | N |
|---|---|
| `packages/shared/src/protocol/commands.ts` | 4 |
| `packages/shared/src/protocol/events.ts` | 5 |
| `packages/shared/src/protocol/index.ts` | 20 |
| `packages/shared/src/protocol/version.ts` | 4 |
| `packages/shared/src/protocol/version.test.ts` | 0 |
| `packages/shared/src/protocol/index.test.ts` | 0 |
| `packages/server/src/world/roomFlags.ts` | 3 |
| `packages/server/src/ws/handlers/shopTrade.ts` | 1 |
| `packages/server/src/ws/router.ts` | 9 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 3 |
| `packages/client/src/commandLine/composer.ts` | 11 |
| `packages/client/src/commandLine/composer.test.ts` | 0 |
| `packages/client/src/components/describeEvent.ts` | 3 |
| `packages/client/src/transport/errorLifetime.ts` | 4 |
| `packages/client/src/components/combatLogFilter.ts` | 4 |
| `packages/client/src/transport/errorLifetime.test.ts` | 4 |
| `packages/client/src/components/combatLogFilter.test.ts` | 7 |
| `docs/specs/command-line-verbs.md` | 2 |
| `docs/specs/transport-protocol.md` | 4 |
| `docs/specs/save-policy.md` | 1 |
| `docs/specs/mail.md` | 1 |

상한 검사(출력 없음이 통과):

```bash
while read p b n; do c=$(wc -l < "$p" | tr -d ' '); [ "$c" -le $((b+n)) ] || echo "OVER $p $c > $((b+n))"; done < docs/_local/topics/smithy-forge-commands/line-baseline.txt
```

추가로 바꾼 기존 파일은 모두 800줄 미만이어야 한다. 이미 800줄 이상인 `docs/specs/transport-protocol.md`는 B+N만 본다.

**P-N 새 파일 크기**: `git diff --name-only --diff-filter=A "$MB"`가 나열한 새 파일은 모두 400줄 미만(테스트 포함)이고, §3.1 개별 상한을 따른다 — `forgeCommands.ts` < 150, `forgeEvents.ts` < 70, `items/forge.ts` < 180, `forgeDeps.ts` < 70, `handlers/forge.ts` < 220, `interpretForgeCommand.ts` < 40, `composerForge.ts` < 200, `describeForgeEvent.ts` < 60, `App.forge.test.tsx` < 300, `forgeLiveWorld.integration.test.ts` < 350, `docs/specs/smithy-forge.md` < 300.

```bash
git diff --name-only --diff-filter=A "$MB" | while read f; do c=$(wc -l < "$f" | tr -d ' '); [ "$c" -lt 400 ] || echo "BIG $f $c"; done
```

**P-A 추가 전용 검사**: 공유 파일은 스펙 §3.6이 정한 자리에 항목만 더한다. `git diff --numstat "$MB" -- <파일>` 의 둘째 열(삭제 줄 수)로 본다(`grep '^-[^-]'`은 마크다운 목록 줄 삭제를 놓친다). 둘째 열은 0이어야 하고, 아래 예외만 정해진 값이다.

| 파일 | 허용 삭제(=수정) 줄 수 | 내용 |
|---|---|---|
| `packages/shared/src/protocol/version.ts` | 1 | 상수 줄 |
| `packages/shared/src/protocol/version.test.ts` | 2 | 테스트 이름·`toBe` |
| `packages/shared/src/protocol/index.test.ts` | 1 | `toBe` |
| `packages/server/src/ws/handlers/shopTrade.ts` | 1 | `BuySource` 한 줄 유니온 |
| `packages/client/src/commandLine/composer.ts` | 2 | `ComposerState`·`ComposerStartType` 한 줄 유니온 |
| `packages/client/src/commandLine/composer.test.ts` | 2 | 286·287행 키 목록 단언 |
| `docs/specs/transport-protocol.md` | 2 | 상단 상수 문장·직전 bump 문장 |
| `docs/specs/command-line-verbs.md` | 1 | 남는 passthrough 표 `#345 대장간` 행 제거 |

PostToolUse 훅의 Prettier가 기존 파일 전체를 다시 포맷하면 P-A 삭제 열이 늘어난다. 기존 파일은 바꾼 줄만 포맷하고, 훅이 다른 줄을 바꾸었으면 그 줄을 MB 내용으로 되돌린다(`git diff "$MB" -- <파일>`로 확인).

**P-F 동결 검사(D13)**: 아래 명령이 exit 0(출력 없음). 경로를 모두 명시해 glob을 쓰지 않으므로 새 테스트 파일(`App.forge.test.tsx` 등)이 걸리지 않는다.

```bash
git diff --exit-code "$MB" -- packages/server/src/ws/plugin.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/itemCommandDeps.ts packages/server/src/ws/observerBroadcast.ts packages/server/src/ws/merchantDeps.ts packages/server/src/ws/handlers/merchantCommand.ts packages/server/src/items/objectTemplate.ts packages/server/src/items/toOwnedObject.ts packages/server/src/items/flagTransitions.ts packages/server/src/items/flags.ts packages/server/src/combat/constants.ts packages/server/src/world/hexFlags.ts packages/server/src/world/door.ts packages/shared/src/schema/object.ts packages/shared/src/naming/legacyByteWidth.ts packages/shared/src/protocol/chatText.ts packages/client/src/App.tsx packages/client/src/commandLine/useComposer.ts packages/client/src/commandLine/composerMail.ts packages/client/src/commandLine/composerBoard.ts packages/client/src/components/EventLog.tsx packages/client/src/components/CommandInput.tsx packages/client/src/transport/wsClient.ts packages/client/src/commandLine/oracleVerbTable.ts
```

**P-T 기존 테스트 파일 수정 허용 목록**: `version.test.ts`·`index.test.ts`(번호 단언), `errorLifetime.test.ts`·`combatLogFilter.test.ts`(이벤트 3행 추가), `composer.test.ts`(286·287행 키 목록). 그 밖의 기존 `*.test.ts`·`*.test.tsx`는 diff 0이다 — `git diff --name-only --diff-filter=M "$MB"` 중 `.test.`가 든 경로가 이 다섯 파일만이어야 한다. 수정한 파일과 사유는 PR 본문 "Modified Existing Tests" 절에 적는다(#349 선례).

**P-G 추가 줄 한정 grep**: 문구 부재·번호 표기 검사는 develop 기존 코드 오탐을 피하려고 `git diff "$MB"`의 추가 줄(`^\+[^+]`)로 한정하고 `grep -E`를 쓴다. 예 — 번호 표기 부재(exit 1, 출력 없음):

```bash
git diff "$MB" -- . ':(exclude)packages/shared/src/protocol/version.ts' ':(exclude)packages/shared/src/protocol/version.test.ts' ':(exclude)packages/shared/src/protocol/index.test.ts' ':(exclude)docs/specs/transport-protocol.md' | grep -nE '^\+[^+].*\(v[0-9]{2}\)'
```

**기타**: 클라이언트 입력 예시·문구 설명은 한국어 SOV 어순(`제련`, `무기만들기 아무거나`)을 쓴다. 원본 문구 표 테스트는 `// command7.c:<줄>` 주석과 원문 리터럴(겹친 공백 그대로, 안쪽 줄바꿈만 공백 하나, 앞뒤 줄바꿈·끝 공백 제거)로 단언한다.

## Story List

### [x] Story 1: 대장간 와이어 스키마·이벤트를 추가하고 프로토콜 번호를 올린다
- **Type**: tdd
- **Goal**: `forge:open`·`forge:make` 명령과 `forge:composing`·`forge:made`·`forge:observed` 이벤트, 원문 문구 표 `FORGE_TEXT`와 이름 규칙 `forgeNameProblem`을 shared에 두고 union·export·`PROTOCOL_VERSION`(BASE_V + 1)을 등록해, 클라이언트 이벤트 분류 표까지 같은 커밋에서 type-check가 통과하게 한다.
- **Tasks**:
  - [x] T1.0 — Record merge-base line baselines in line-baseline.txt
    - P-0으로 MB 계산, P-L 표의 모든 경로를 `git show "$MB":<경로> | wc -l`로 실측해 기록(첫 편집 전)
  - [x] T1.1 — Write failing tests for forgeCommands text table and name rule
    - 새 `packages/shared/src/protocol/forgeCommands.test.ts`: `FORGE_TEXT` 키마다 `// command7.c:<줄>` + 리터럴 기대값(§3.5 표 전 칸: 종류 질문, 재료 질문 2, 담금질 질문 2, 이름 질문, 확인 질문, 재질문 "하나를 선택하시오:", 금강석 거부 2문장, 괄호·긴·짧은 이름 재질문, 취소, 금화 부족, 성공 본인, 방 관찰, 대장간 아님, 무기 못 만듦), `Object.keys(FORGE_TEXT).length` 단언
    - 겹친 공백 원문 보존: `너무  깁니다`, `훌륭한  무기는  담금질로 내구력이  향상됩니다.`, `2.티타늄 200만냥  3.일루션`, `1. 100번  백만냥`, `   무기를  제련하였습니다.`
    - `forgeNameProblem`: `((((((((((((((((((((((` → `'paren'`(길이보다 괄호 먼저), ASCII 폭 2→`'short'`·3→`null`·20→`null`·21→`'long'`, 한글 `가`(2)→`'short'`·`가나`(4)→`null`·한글 10자(20)→`null`·11자(22)→`'long'`, 공백 3칸 → `null`
  - [x] T1.2 — Implement forgeCommands.ts with schemas, FORGE_TEXT and name rule
    - 새 `packages/shared/src/protocol/forgeCommands.ts`(< 150): `forgeVariantSchema`, `forgeOpenCommandSchema`, `forgeMakeCommandSchema`(§3.2 그대로, `name` refine = `forgeNameProblem(n) === null && !containsForbiddenChatChars(n)`), `FORGE_NAME_MIN_BYTES = 3`, `FORGE_NAME_MAX_BYTES = 20`, `forgeNameProblem`(`legacyByteWidth` 사용, 괄호 → 긴 → 짧은 순), 머리말에 대화·확정 규칙(D2·D4)
  - [x] T1.3 — Implement forgeEvents.ts with composing, made and observed schemas
    - 새 `packages/shared/src/protocol/forgeEvents.ts`(< 70): §3.2의 세 스키마(`actor`는 `occupantRefShape`, `item:incinerateObserved` 선례), 머리말에 응답 순서(§3.3 9단계)
  - [x] T1.4 — Write wire tests for bounds, unknown keys and union membership
    - 새 `packages/shared/src/protocol/forgeWire.test.ts`(`incinerateWire.test.ts` 모양): kind 0·6, material 0·4, temper 0·6, 이름 괄호·2바이트·21바이트·금지 문자 거부, 알 수 없는 키 거부, 정상 프레임이 `clientCommandSchema`·`serverEventSchema`(union) 파싱 성공
  - [x] T1.5 — Register forge schemas in commands, events and index barrels
    - `commands.ts`: import `goCommandSchema` 줄 바로 뒤 1줄, union `itemIncinerateCommandSchema,` 바로 뒤 주석 1줄 + 2줄
    - `events.ts`: import `boardEvents` 줄 바로 뒤 1줄, union `incinerateEvents.itemIncinerateObservedEventSchema,` 바로 뒤 주석 1줄 + 3줄
    - `index.ts`: `} from './incinerateEvents.js'` 블록 바로 뒤 export 블록 2개(스키마·타입·`FORGE_TEXT`·`forgeNameProblem`·상수)
  - [x] T1.6 — Bump PROTOCOL_VERSION to BASE_V + 1 with history comment
    - `version.ts` 상수 1줄 수정 + 맨 끝 이력 항목(번호·"병합 직전 develop 값(BASE_V) + 1이며, 앞서면 다시 매긴다(D12)"), `version.test.ts` 2줄·`index.test.ts` 1줄 번호 수정
  - [x] T1.7 — Add forge rows to client event tables and their tests
    - `errorLifetime.ts`·`combatLogFilter.ts`: `'item:incinerateObserved'` 행 바로 뒤 주석 1줄 + 3행. `CLEARS_TRANSIENT_ERROR`: `forge:composing` true, `forge:made` true, `forge:observed` false. `COMBAT_LOG_TYPES`: 셋 다 false
    - `errorLifetime.test.ts`·`combatLogFilter.test.ts`: 기대표에 같은 3행(+주석)만 추가
- **Completion Criteria**:
  - [x] `docs/_local/topics/smithy-forge-commands/line-baseline.txt`가 P-L 표의 22개 경로를 모두 담고, `git status --porcelain docs/_local` 출력이 비어 있다(git-ignored)
  - [x] `pnpm --filter shared exec vitest run src/protocol/forgeCommands.test.ts src/protocol/forgeWire.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과
  - [x] `pnpm --filter client exec vitest run src/transport/errorLifetime.test.ts src/components/combatLogFilter.test.ts` 통과
  - [x] `PROTOCOL_VERSION` = BASE_V + 1 (`grep -nE 'PROTOCOL_VERSION = ' packages/shared/src/protocol/version.ts`의 값이 P-V 계산값 + 1)
  - [x] P-A: `git diff --numstat "$MB" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts packages/client/src/transport/errorLifetime.test.ts packages/client/src/components/combatLogFilter.test.ts`의 모든 행 둘째 열이 0, `version.ts` 1·`version.test.ts` 2·`index.test.ts` 1
  - [x] P-L 상한 검사 출력 없음, P-N 검사 출력 없음
  - [x] P-F 동결 검사 exit 0, P-T 수정 테스트 파일이 허용 목록 안
  - [x] P-G 번호 표기 검사 exit 1(출력 없음)
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: 6ecf9b65d289b9462e8465edd27dc993e3c27a43
- **Commit**: `feat(shared): 제련·무기만들기 와이어 명령과 이벤트를 더한다`
  ```
  forge:open·forge:make 명령과 forge:composing·forge:made·forge:observed
  이벤트를 새 파일에 두고 union에 등록한다. 원문 문구 표와 이름 바이트 폭
  규칙을 shared 한 곳에 둔다. 판별 union variant 추가로 구버전이 거부하므로
  프로토콜 번호를 merge-base + 1로 올리고, 클라이언트 이벤트 분류 표에 세
  이벤트를 더한다.

  Refs #206
  ```

### [x] Story 2: 대장간 순수 판정·재료 표·무기 제작 함수를 추가한다
- **Type**: tdd
- **Goal**: `RFORGE` 상수와 새 `packages/server/src/items/forge.ts`의 방 게이트·직업 제한·가격·제작 함수를 원본 표대로 만들고, 실데이터로 방 집합과 150조합 스키마 통과를 고정한다.
- **Tasks**:
  - [x] T2.1 — Write failing table tests for forge recipes, cost and gates
    - 새 `packages/server/src/items/forge.test.ts`: `FORGE_RECIPES` 행마다 `// command7.c:<줄>`(제련 재료 :743-764, 담금질 :781-804, 무기만들기 재료 :964-983, 담금질 :1005-1031) — 재료 3 × 2 + 담금질 5 × 2 리터럴
    - `forgeCost` 경계: 제련 (1,1) 100,000·(3,5) 2,300,000, 무기만들기 (1,1) 2,000,000·(3,5) 8,000,000
    - 무기만들기 담금질 2 → `shotsmax = shotscur = 200`(메뉴 "300번"과 다름, D9)
    - `craftForgedItem`: 제련 재료 3 flags 비트가 정확히 {31,32,33,35,38,39} ∪ 템플릿 {41}, 제련 재료 1·2는 템플릿 flags 그대로, 무기만들기는 템플릿 ∪ {14}, `ndice`/`sdice`/`pdice` 표 값, `name` 덮어쓰기, 입력 객체 불변(`Object.freeze` 또는 깊은 비교)
    - `isForgeClassBarred`: 제련은 class 3·5·6만 true, 0~15의 나머지 false. 무기만들기는 0~15 전부 false
    - `judgeForgeRoom`: RFORGE 없음 → 대장간 아님 문구(두 명령), RFORGE + 1042 → 제련 통과·무기만들기 "여기서는 무기를 만들 수가 없습니다.", RFORGE + 611 → 둘 다 통과, RFORGE 없는 611 → 대장간 아님(E1이 E2보다 먼저)
  - [x] T2.2 — Add RFORGE constant to roomFlags after RPMEXT
    - `roomFlags.ts`: `export const RPMEXT = 32` 바로 뒤 빈 줄 + 주석 1줄(`mtype.h:336` "무기 제련소") + `export const RFORGE = 35`
  - [x] T2.3 — Implement forge.ts recipes, gates, cost and craftForgedItem
    - 새 `packages/server/src/items/forge.ts`(< 180): `FORGE_TEMPLATE_BASE = 900`, `NEWFORGE_ROOM_ID = 611`, `FORGE_RECIPES`, `judgeForgeRoom(room, variant)`(문구는 shared `FORGE_TEXT`), `isForgeClassBarred(cls, variant)`(`CLERIC`·`PALADIN`·`MAGE` from `combat/constants.ts`), `forgeCost`, `craftForgedItem(item, variant, choice, name)` — 새 객체, flags는 `F_SET`(`hexFlags.ts`)로 OCLSEL·`OCLSEL + ASSASSIN/BARBARIAN/FIGHTER/RANGER/THIEF` 또는 OENCHA
    - 동결 파일(`flags.ts`·`constants.ts`·`hexFlags.ts`·`objectTemplate.ts`)은 import만 한다
  - [x] T2.4 — Add real-data test for forge rooms and 150 crafted documents
    - 새 `packages/server/src/items/forge.realData.test.ts`: `data/world/rooms.json`에서 RFORGE 방 id 집합이 정확히 {611, 1042}, `objects.json` 900~904가 type 0~4·`ndice 4`·`pdice 3`·ONSHAT(41), 두 명령 × 종류 5 × 재료 3 × 담금질 5 = 150조합의 `craftForgedItem(instantiateObjectTemplate(...))` 결과를 `toOwnedObject`로 바꾼 문서가 모두 `objectSchema.safeParse` 성공(`objnum` 미설정, D8·R1-1)
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/items/forge.test.ts src/items/forge.realData.test.ts` 통과
  - [x] 실데이터 테스트가 150조합을 모두 단언한다(조합 수 `expect(count).toBe(150)`)
  - [x] P-A: `git diff --numstat "$MB" -- packages/server/src/world/roomFlags.ts` 둘째 열 0
  - [x] P-L·P-N 출력 없음, P-F exit 0, P-T 허용 목록 안
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: 19684accfb36f3c27574af28a1db52857b063fbf
- **Commit**: `feat(server): 대장간 무기 제작 판정과 재료·담금질 표를 더한다`
  ```
  RFORGE 방 플래그와 제련·무기만들기의 방 게이트, 금강석 직업 제한, 재료·
  담금질 가격, 템플릿 복사본의 주사위·사용회수·플래그·이름 덮어쓰기를 순수
  함수로 둔다. 무기만들기 담금질은 메뉴 문구와 달리 코드 수치를 따른다.
  실데이터로 대장간 방 두 곳과 150조합 소유 문서 스키마 통과를 고정한다.

  Refs #206
  ```

### [x] Story 3: 대장간 핸들러와 생성 경로를 추가한다
- **Type**: tdd
- **Goal**: `createForgeHandler`가 `forge:open`·`forge:make`를 §3.3 순서로 판정하고, 성공이면 `applyBuy(… {transition: purchaseTransition, source: 'forge'})`로 새 문서 먼저·금화 차감 꼬리로 영속하며 본인·관찰자 이벤트를 낸다.
- **Tasks**:
  - [x] T3.1 — Add forge source to BuySource and convert failure messages
    - `shopTrade.ts`: `BuySource` 한 줄 유니온에 `| 'forge'`(수정 1줄), `BUY_CONVERT_FAILURE_MESSAGES`의 `merchant:` 행 바로 뒤 `forge: '대장간 무기 제작 소유 문서 변환 실패',` 1행
  - [x] T3.2 — Implement assembleForgeDeps passing references unchanged
    - 새 `packages/server/src/ws/forgeDeps.ts`(< 70): `ForgeHandlerDeps`(§3.3 deps 목록, `itemCommandDeps.ts` 타입을 import하지 않고 구조적 필드 — `incinerateDeps.ts` 선례), `assembleForgeDeps(castDeps, itemDeps, objectTemplates)`. `rng`·`releaseStealth`·대기 저장소 없음(D11)
    - 새 `packages/server/src/ws/forgeDeps.test.ts`: 받은 인스턴스를 참조 그대로(`toBe`) 싣는다, `rng`·`releaseStealth` 키 없음
  - [x] T3.3 — Write failing handler tests for gate order, gold and responses
    - 새 `packages/server/src/ws/handlers/forge.testutil.ts`(`merchantCommand`·`incinerate.testutil.ts` 모양, 템플릿 900~904 인덱스 주입)와 `forge.test.ts`
    - `forge:open`: 일반 방 → `error{rule_rejected, "여기는 대장간이 아닙니다.", id}`, 1042 + newforge → "여기서는 무기를 만들 수가 없습니다.", 611 → `forge:composing{variant, classBarred}`(제련·불제자 true, 무기만들기 false), 상태 불변
    - `forge:make` 단계 순서: 방 → 611 → 직업(금강석, 첫 문장만 "당신은 이런 무기를 사용할 능력이 없습니다.") → 템플릿 없음(`error{internal}` + 로그) → 금화(외상 문구, 안쪽 줄바꿈 공백 하나, 겹친 공백 보존)
    - 금화 = 합계면 통과·합계 − 1이면 거부
    - 성공 응답 순서 `[inventory:added, character:stats, forge:made]`, 관찰자 `forge:observed{actor}`, 투명 행위자를 못 보는 관찰자 건너뜀, 행위자 이름 미해석이면 관찰 생략, 은신 플래그 유지, `world:room` 미전송
    - 거부 때 `register`·마킹·`sendToRoom` 호출 0회
  - [x] T3.4 — Implement createForgeHandler for open and make commands
    - 새 `packages/server/src/ws/handlers/forge.ts`(< 220): 한 팩토리가 `type`으로 가른다. `resolveLiveScope`, `judgeForgeRoom`, `isForgeClassBarred`, `objectTemplates.get(900 + kind - 1)`, `forgeCost`, `craftForgedItem(instantiateObjectTemplate(template, 'forge:<objnum>'), …)`, `applyBuy`, 관찰 전송은 `actorObservedFor` + `isolateCall`(`sendItemObservers` 관례)
    - 변환 실패면 `applyBuy`의 `error{internal}`을 그대로 돌려준다
  - [x] T3.5 — Add mark-order test fixing new document before gold tail
    - 새 `packages/server/src/ws/handlers/forgeMarkOrder.test.ts`(`shopMarkOrder.test.ts` 모양): 호출 순서 `register` → `markObjectDirty(새 문서)` → `markCharacterDirtyRelocating`, 앞 명령이 캐릭터 키를 대기시켜도 캐릭터가 꼬리로 간다(D7)
  - [x] T3.6 — Add property test for gold conservation and crafted fields
    - 새 `packages/server/src/ws/handlers/forge.property.test.ts`(fast-check): 임의 금화·직업(0~12 — 13 이상은 `characterStatsEvent`가 거부, 0~15 판정은 Story 2 단위 테스트)·방(611·1042·일반)·variant·kind·material·temper·유효 이름 → 성공이면 금화 차이 = `forgeCost`, 소지품이 새 `_id` 하나만 늘고 다른 항목은 참조 그대로, 새 문서의 주사위·사용회수·flags·이름이 `FORGE_RECIPES`와 같다. 거부면 엔트리 참조 불변·마킹 0회
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/forgeDeps.test.ts src/ws/handlers/forge.test.ts src/ws/handlers/forgeMarkOrder.test.ts src/ws/handlers/forge.property.test.ts src/ws/handlers/shopMarkOrder.test.ts` 통과
  - [x] 마킹 순서 테스트가 `markObjectDirty`가 `markCharacterDirtyRelocating`보다 먼저 호출됨을 `invocationCallOrder`로 단언한다
  - [x] P-A: `git diff --numstat "$MB" -- packages/server/src/ws/handlers/shopTrade.ts` 둘째 열 1(`BuySource` 줄), 첫째 열 2
  - [x] P-L·P-N 출력 없음, P-F exit 0(`merchantDeps.ts`·`merchantCommand.ts`·`flagTransitions.ts`·`toOwnedObject.ts` 포함), P-T 허용 목록 안
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: 9c63c818d80d97989630e4e7e97eaeba210f7aff
- **Commit**: `feat(server): 제련·무기만들기 명령 핸들러와 생성 경로를 더한다`
  ```
  forge:open은 대장간 방 게이트만 보고 쓰기 허락을 돌려주고, forge:make는
  방·611·금강석 직업을 다시 본 뒤 템플릿 복사본을 만들어 금화를 뺀다. 생성과
  차감은 상점 구입과 같은 등록·마킹 경로를 forge 출처로 재사용해 새 문서를
  먼저, 금화 차감 캐릭터를 꼬리로 마킹한다. 무게·개수 검사와 무작위는 원본처럼
  없다.

  Refs #206
  ```

### [x] Story 4: 대장간 명령을 라우터에 등록하고 실소켓으로 검증한다
- **Type**: tdd
- **Goal**: `forge` 묶음이 있을 때만 두 타입을 등록하고 부팅 조립에 연결해, 실소켓에서 본인·관찰자 이벤트와 flush 뒤 저장 문서·금화가 맞음을 확인한다.
- **Tasks**:
  - [x] T4.1 — Write failing router test for conditional forge registration
    - 새 `packages/server/src/ws/router.forge.test.ts`(`router.incinerate.test.ts` 모양): `forge` 있으면 `forge:open`·`forge:make` 등록, 없으면 둘 다 미등록
  - [x] T4.2 — Register forge handlers in router and command registry deps
    - `router.ts`: import `IncinerateHandlerDeps` 줄 바로 뒤 2줄(`createForgeHandler`·`ForgeHandlerDeps`), `incinerate?` 필드 바로 뒤 주석 + `readonly forge?: ForgeHandlerDeps`, `item:incinerate` 등록 블록 바로 뒤 `if (deps?.forge !== undefined) { … }` 블록(핸들러 하나를 두 타입에 set)
    - `commandRegistryDeps.ts`: import `assembleIncinerateDeps` 줄 바로 뒤 1줄, `incinerate: assembleIncinerateDeps(…)` 줄 바로 뒤 `forge: assembleForgeDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates),` 1줄
  - [x] T4.3 — Add live-socket integration test for forge flows
    - 새 `packages/server/src/ws/forgeLiveWorld.integration.test.ts`(< 350, `merchantLiveWorld.integration.test.ts` 모양, 템플릿 900~904 주입)
    - 실소켓·Mongo flush 검증은 `incinerateLiveWorld` 하네스를 쓴다. 템플릿 주입용으로 `mongoSocketHarness.testutil.ts`에 선택 인자 `objectTemplates` 1개(+3줄, 기존 호출 불변)를 더한다
    - 방 611(RFORGE)에 X(검사, 금화 충분)·Z(관찰자): `forge:open{newforge}` → X `forge:composing{newforge, classBarred:false}`; `forge:make{newforge, kind:2, material:3, temper:5, name:'용검'}` → X `inventory:added`·`character:stats`·`forge:made`, Z `forge:observed`
    - 저장 flush 뒤 objects 문서 `ndice 6, sdice 5, pdice 5, shotsmax 500`, OENCHA 비트, 이름 `용검`, 캐릭터 금화 −8,000,000
    - 방 1042 `forge:open{newforge}` → "여기서는 무기를 만들 수가 없습니다.", 일반 방 → "여기는 대장간이 아닙니다.", 금화 부족 → 외상 문구, 불제자 X′의 `forge:make{forge, material:3}` → 직업 문구
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/router.forge.test.ts src/ws/forgeLiveWorld.integration.test.ts src/ws/router.incinerate.test.ts` 통과
  - [x] P-A: `git diff --numstat "$MB" -- packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts` 모든 행 둘째 열 0
  - [x] P-L·P-N 출력 없음(`router.ts` ≤ B+9, `commandRegistryDeps.ts` ≤ B+2), P-F exit 0(`plugin.ts`·`liveWorldWiring.ts`·`liveWorldWiringBundle.ts` 포함), P-T 허용 목록 안
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: 99dddaae2e1f3694f45d42324e0aa82c9b715b7a
- **Commit**: `feat(server): 대장간 명령을 등록하고 실소켓 통합 테스트를 더한다`
  ```
  forge 묶음이 있을 때만 forge:open·forge:make를 라우터에 등록하고 부팅 조립에
  템플릿 인덱스와 함께 연결한다. 실소켓 테스트로 본인·관찰자 이벤트, 저장 뒤
  무기 문서 필드와 금화 차감, 방·직업·금화 거부 문구를 확인한다.

  Refs #206
  ```

### [x] Story 5: 입력란 해석과 대장간 결과 문구를 추가한다
- **Type**: tdd
- **Goal**: `제련`·`무기만들기` 줄이 인자와 무관하게 `forge:open{variant}`로 가고, 세 이벤트가 §3.5 원문 문구로 그려진다.
- **Tasks**:
  - [x] T5.1 — Write failing tests for interpretForgeCommand
    - 새 `packages/client/src/commandLine/interpretForgeCommand.test.ts`: `제련`·`무기만들기`·`아무거나 제련`·`검 하나 무기만들기`(동사는 줄 끝, SOV) → `forge:open{variant}`, 로컬 거부 없음, `interpretCommandLine` 경유 결과도 같음(passthrough 아님)
    - 새 `packages/client/src/commandLine/interpretForgeCommand.property.test.ts`(fast-check): 동사 + 임의 인자 줄은 늘 `forge:open`이고 `clientCommandSchema.safeParse` 성공
  - [x] T5.2 — Implement interpretForgeCommand and add two HANDLERS rows
    - 새 `packages/client/src/commandLine/interpretForgeCommand.ts`(< 40): 인자를 버린다(원본이 `cmnd`를 읽지 않는다)
    - `interpretCommandLine.ts`: import `interpretIncinerateCommand` 줄 바로 뒤 1줄, `['burn', interpretIncinerateCommand],` 바로 뒤 `['forge', …]`·`['newforge', …]` 2행
  - [x] T5.3 — Write failing literal tests for describeForgeEvent
    - 새 `packages/client/src/components/describeForgeEvent.test.ts`: `forge:composing` → `어떤 종류의 무기를 원하십니까? 1. 도 2. 검 3. 봉 4. 창 5. 궁 ?`, `forge:made` → `주인이 당신에게 새로 제작된 무기를 건네줍니다.`, `forge:observed` → `<이름>님이   무기를  제련하였습니다.`(겹친 공백 보존), 그 밖 이벤트 → `undefined`
  - [x] T5.4 — Implement describeForgeEvent and delegate from describeEvent
    - 새 `packages/client/src/components/describeForgeEvent.ts`(< 60): 문구는 shared `FORGE_TEXT`
    - `describeEvent.ts`: import `describeIncinerateEvent` 줄 바로 뒤 1줄, `if (incinerateText !== undefined) return incinerateText` 바로 뒤 2줄
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretForgeCommand.test.ts src/commandLine/interpretForgeCommand.property.test.ts src/components/describeForgeEvent.test.ts` 통과
  - [x] 기존 `interpretCommandLine` 계열 테스트가 수정 없이 통과(`pnpm --filter client exec vitest run src/commandLine`), `제련` passthrough 단언이 기존 테스트에 없음 — `grep -rnE '제련|무기만들기' packages/client/src --include='*.test.ts'`가 이 Story의 새 테스트 파일 밖의 줄을 내지 않는다
  - [x] P-A: `git diff --numstat "$MB" -- packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/components/describeEvent.ts` 모든 행 둘째 열 0
  - [x] P-L·P-N 출력 없음, P-F exit 0(`oracleVerbTable.ts`·`EventLog.tsx` 포함), P-T 허용 목록 안
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: 783c558c12dee6e05b56b47c1067a1a0a8ae9a30
- **Commit**: `feat(client): 제련·무기만들기 입력란 해석과 결과 문구를 더한다`
  ```
  제련·무기만들기 줄을 인자와 무관하게 forge:open으로 보내고, 쓰기 허락·
  제작 결과·관찰 통지를 원문 문구 한 행으로 그린다. 원문의 겹친 공백은 그대로
  둔다.

  Refs #206
  ```

### [x] Story 6: composer 대장간 갈래로 무기 제작 대화를 옮긴다
- **Type**: tdd
- **Goal**: `forge:composing`이 composer `forge` 갈래를 열고, 종류·재료·담금질·이름·확인 다섯 단계를 §3.4 표대로 진행해 확인 줄에서 `forge:make` 하나를 보낸다.
- **Tasks**:
  - [x] T6.1 — Write failing transition table tests for composerForge
    - 새 `packages/client/src/commandLine/composerForge.test.ts`: §3.4 표 전 행을 두 명령 모두(`// command7.c:<줄>` 주석) — 시작 hint `''`·prompt `': '`, `kind` 1~5/그 밖(빈 줄) → notice "하나를 선택하시오:", `material` 3 + 제련 + `classBarred` → notice 2문장·같은 단계, `classBarred` false면 재료 3 통과, 무기만들기는 `classBarred`와 무관, `temper`, `name` 괄호 → 긴 → 짧은 순 notice, 금지 문자 제거 뒤 판정·앞뒤 공백 유지, `confirm` `예`·`예스` → send, `아니오`·빈 줄 → notice "무기 제련을 취소하였습니다."·idle
    - 첫 글자만 판정: `2번` → 2, ` 2` → 재질문
    - 단계별 hint 리터럴(§3.5, 명령별 재료·담금질 문구, 무기만들기 담금질은 메뉴 원문 100·300·500·700·900번)
    - 확정 명령 필드 `{type:'forge:make', variant, kind, material, temper, name}`
  - [x] T6.2 — Add composer property test for a single valid send
    - 새 `packages/client/src/commandLine/composerForge.property.test.ts`(fast-check): `forge:composing` 뒤 임의 줄 수열(금지 문자·괄호·긴 줄을 섞은 이름 생성기 포함)에서 send effect는 많아야 하나이고 마지막 effect이며, 그 명령이 `clientCommandSchema.safeParse`에 성공(`bad_payload` 없음)
  - [x] T6.3 — Implement composerForge branch with stages, hints and notices
    - 새 `packages/client/src/commandLine/composerForge.ts`(< 200): `ForgeComposerState{kind:'forge', variant, classBarred, stage, weaponKind?, material?, temper?, name?}`, `startForgeComposer(variant, classBarred)`, `forgeComposerBranch`(onLine·prompt·hint). 문구는 shared `FORGE_TEXT`, 이름 판정은 `stripForbiddenChatChars` 뒤 `forgeNameProblem`
  - [x] T6.4 — Register forge branch in composer tables and key assertions
    - `composer.ts`: 머리 주석 끝 1줄, `composerBoard.js` import 블록 뒤 import 1블록·`export type { ForgeComposerState }` 1줄, `ComposerState`·`ComposerStartType` 한 줄 유니온에 forge 항목(수정 2줄), `COMPOSER_START_TABLE`·`COMPOSER_BRANCHES`의 `board` 행 바로 뒤 1행씩
    - `composer.test.ts` 286·287행: 키 목록에 `'forge:composing'`·`'forge'` 추가(정렬 순서, 수정 2줄)
  - [x] T6.5 — Add App test for full forge dialog through the input
    - 새 `packages/client/src/App.forge.test.tsx`(< 300, `App.mail.test.tsx` 모양): `제련` 입력 → `forge:open` 송신, `forge:composing` 수신 뒤 다섯 줄이 명령 대기열을 거치지 않고 `forge:make` 하나로 나가며 hint가 단계마다 바뀐다. 재질문 줄은 notice로 보이고 송신이 없다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/composerForge.test.ts src/commandLine/composerForge.property.test.ts src/commandLine/composer.test.ts src/App.forge.test.tsx src/App.mail.test.tsx` 통과
  - [x] P-A: `git diff --numstat "$MB" -- packages/client/src/commandLine/composer.ts` 둘째 열 2, `packages/client/src/commandLine/composer.test.ts` 첫째·둘째 열 2·2
  - [x] P-L·P-N 출력 없음(`composer.ts` ≤ B+11, `composer.test.ts` ≤ B), P-F exit 0(`useComposer.ts`·`composerMail.ts`·`composerBoard.ts`·`App.tsx`·`CommandInput.tsx` 포함), P-T 허용 목록 안
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: 3f724094e30ff39014b7b99cfcf038b6e54eedc6
- **Commit**: `feat(client): composer 대장간 갈래로 무기 제작 대화를 옮긴다`
  ```
  쓰기 허락 이벤트가 대장간 갈래를 열고 종류·재료·담금질·이름·확인을 원문
  문구로 묻는다. 단계 질문은 입력란 힌트로, 재질문·직업 거부·취소는 안내로
  내고, 확인 줄에서 확정 명령 하나만 보낸다. 이름은 금지 문자를 지운 뒤 원본
  바이트 폭으로 판정한다.

  Refs #206
  ```

### [ ] Story 7: 대장간 기준 문서를 추가하고 관련 문서를 잇는다
- **Type**: config
- **Goal**: 새 `docs/specs/smithy-forge.md`를 만들고 `command-line-verbs.md`·`transport-protocol.md`·`save-policy.md`·`mail.md`에 스펙 D14가 정한 항목만 더해 이슈 #345를 닫는다.
- **Tasks**:
  - [ ] T7.1 — Write docs/specs/smithy-forge.md reference document
    - < 300줄: 진입·대화 판정 표(E1~E3, D1~D12 원본 줄 번호), 재료·담금질 표, 와이어 요약(번호 표기 없음), 서버 흐름, composer 단계 표, 마킹 순서(D7), 알려진 차이(§3.7, 담금질 메뉴·수치 불일치 D9), 결정(D1~D15 중 유효 항목), 테스트 위치
  - [ ] T7.2 — Add verb mapping rows and remove the #345 leftover row
    - `command-line-verbs.md`: 매핑 표 `info_obj` 행 뒤에 `forge`(제련)·`newforge`(무기만들기) 2행(링크 `smithy-forge.md`), 남는 passthrough 표의 `#345 대장간` 행 제거(삭제 1줄)
  - [ ] T7.3 — Update transport-protocol.md constant, last bump and summary
    - 상단 `PROTOCOL_VERSION = NN` 문장(수정 1줄), "직전 bump" 문장을 이 토픽 내용으로(수정 1줄), 명령 목록 `item:incinerate` 줄 뒤 `forge:open`·`forge:make` 1줄(번호 표기 없음), 하단 bump 요약에 `NN-1→NN` 항목 1줄
  - [ ] T7.4 — Add save-policy mark-order row and mail composer branch line
    - `save-policy.md`: 마킹 순서 표 `상점 사·몬스터 상점 구입(#278)` 행 바로 뒤 대장간 제작(#345) 1행
    - `mail.md`: §composer 계약의 `**3b가 더할 자리**` 문단 바로 뒤 forge 갈래(`composerForge.ts`, 시작 `forge:composing`, 기준 `smithy-forge.md`) 1줄
- **Completion Criteria**:
  - [ ] `docs/specs/smithy-forge.md`가 존재하고 300줄 미만이며 `grep -nE '\(v[0-9]{2}\)|PROTOCOL_VERSION = [0-9]' docs/specs/smithy-forge.md`가 exit 1(출력 없음)
  - [ ] P-A: `git diff --numstat "$MB" -- docs/specs/command-line-verbs.md` 둘째 열 1, `docs/specs/transport-protocol.md` 둘째 열 2, `docs/specs/save-policy.md docs/specs/mail.md` 모든 행 둘째 열 0
  - [ ] `grep -nE '#345' docs/specs/command-line-verbs.md`의 출력에 남는 passthrough 표 행이 없다(매핑 표 2행만)
  - [ ] P-G 번호 표기 검사 exit 1, P-L·P-N 출력 없음, P-F exit 0, P-T 허용 목록 안
  - [ ] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Commit**: `docs(specs): 대장간 무기 제작 기준 문서를 더하고 관련 문서를 잇는다`
  ```
  제련·무기만들기의 원본 판정·대화 표, 재료·담금질 표, 서버 흐름, 마킹 순서,
  원본과의 차이를 새 기준 문서에 둔다. 동사 매핑 두 행을 더하고 남는
  passthrough 표에서 대장간 행을 지우며, 프로토콜 문서·저장 정책·우편
  composer 계약에 항목을 하나씩 더한다.

  Closes #345
  Refs #206
  ```
