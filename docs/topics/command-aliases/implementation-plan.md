# Implementation Plan: command-aliases

## Overview

이 계획은 에픽 #206 "E14: 명령 어휘 이식"의 하위 항목 "줄임말 — 줄임말·줄"을 구현한다. 원본 `ply_aliases`(`alias.c:153-228`)의 정의·목록·삭제 판정을 원본 순서·문구·바이트 상한대로 옮기고, 정의는 서버 캐릭터 문서의 선택 필드 `aliases`에 저장하며(D2), 입력란 줄의 동사가 줄임말 이름이면 클라이언트가 `$*`·`$1`~`$16` 치환과 `;` 분할을 거쳐 조각을 100ms 간격으로 기존 입력 해석에 넘긴다(D1·D10·D12). 와이어에 명령 3개(`alias:list`·`alias:define`·`alias:delete`)와 이벤트 1개(`alias:table`)를 더하므로 `PROTOCOL_VERSION`을 merge-base develop 값 + 1로 한 번 올린다(D5). 순서는 다음과 같다.

1. shared에 원본 바이트 폭 계산과 줄임말 스키마·상한·원문 문구를 데이터로 둔다. 와이어 union에는 아직 넣지 않는다.
2. 명령·이벤트를 union에 등록하고 프로토콜 번호를 올린다. 컴파일러가 강제하는 클라이언트 망라 표 행을 같은 커밋에 둔다.
3. 캐릭터 스키마에 `aliases` 선택 필드를 더하고 스냅샷 복사를 맞춘다.
4. 서버 핸들러(판정 순서 중복 → 70바이트 → 50개)와 라우터 등록, 실소켓·영속 통합 테스트.
5. 클라이언트 표 동기화(`WsClient` 스냅샷·진입 sync)와 결과 문구.
6. 클라이언트 `줄`·`줄임말` 입력 해석(로컬 거부 포함).
7. 클라이언트 치환 순수 함수(`expandAlias`)와 property 테스트.
8. 클라이언트 명령 대기열과 입력란 연결(실행 간격·대기 사용자 줄).
9. 기준 문서.

Story 순서의 근거:
- 데이터(Story 1)를 와이어 등록(Story 2)보다 먼저 둔다. 등록 Story는 union·버전·망라 표만 바꿔 hunk가 작다.
- 캐릭터 필드(Story 3)가 서버 핸들러(Story 4)보다 먼저다. 핸들러는 `Character.aliases` 타입과 스냅샷 복사를 쓴다.
- 서버(Story 4)를 클라이언트 송신(Story 5·6)보다 먼저 둔다. Story 2~3 사이에는 서버가 `alias:*`를 `unknown_type`으로 응답하지만 클라이언트가 아직 보내지 않는다.
- 표 동기화(Story 5)를 입력 해석(Story 6)보다 먼저 둔다. 정의 결과 `alias:table{set}`이 바로 그려지고 스냅샷에 들어간다.
- 치환 순수 함수(Story 7)를 대기열·연결(Story 8)보다 먼저 두어 원본 치환 규칙을 React·타이머 없이 고정한다.

## Spec Reference
> Based on: `docs/topics/command-aliases/spec.md` (develop `0fa47dc0`, 결정 D1~D20, 미결 OQ1~OQ10 — 이 계획의 "스펙 Open Questions 처리"에서 결정)

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| 병행 토픽 social-actions-and-world-notices(#37)의 PR이 develop에 병합됨 — `interpretCommandLine.ts`의 `resolveVerbEntry`·`action` 갈래, `chat:action`·`chat:acted`·`chat:notice`, `PROTOCOL_VERSION` 49(예정) | (소셜 PR, 미생성) | pending — 구현 중 |

- **착수 조건(D17)**: 소셜 토픽은 감정표현 묶음과 공지 묶음을 한 PR로 낸다. 이 토픽의 브랜치는 **소셜 PR 병합 후**의 develop에서 만든다. 소셜 PR이 병합되기 전에는 Story 1을 시작하지 않는다.
- 이 계획의 줄 번호·줄 수는 develop `4b4318f7`(코드는 `0fa47dc0`과 같다) 기준이다. 소셜 병합으로 `commands.ts`·`events.ts`·`protocol/index.ts`·`router.ts`·`interpretCommandLine.ts`·`errorLifetime.ts`·`combatLogFilter.ts`·`transport-protocol.md`의 줄 번호가 바뀐다. 각 Task 첫 단계에서 `grep -nE`로 위치를 다시 찾는다.
- **`interpretCommandLine.ts` 갈래 위치**: 소셜 PR이 함수 본문에 넣는 `action` 갈래 줄(`… === 'action') return interpretSocialAction(…)`) **바로 뒤**, `isChatHandler(…)` 갈래 줄 **바로 앞**에 `ply_aliases` 갈래 한 줄을 둔다(스펙 §3.9·D17). `HANDLERS` 표는 바꾸지 않는다.
- **공유 파일은 항목 추가만** 하고 스펙 §3.9의 자리에 넣는다.
  - `protocol/commands.ts`: `import * as aliasCommands from './aliasCommands.js'` 한 줄, union의 계정 블록 `saveCommandSchema,` 줄 바로 뒤에 주석 1줄 + 3줄.
  - `protocol/events.ts`: `import * as aliasEvents from './aliasEvents.js'` 한 줄(기존 `skillEvents` import 바로 뒤), union의 계정 이벤트 블록 `accountEvents.characterSavedEventSchema,` 줄 바로 뒤에 주석 1줄 + 1줄.
  - `protocol/index.ts`: `accountEvents.js` export 블록 바로 뒤에 `aliasCommands.js`·`aliasEvents.js`·`../naming/legacyByteWidth.js` export 블록 세 개.
  - `ws/router.ts`: import 한 줄, 기존 `if (deps?.options !== undefined)` 블록 안에 등록 세 줄(D20).
  - `transport/errorLifetime.ts`·`components/combatLogFilter.ts`: 기존 `'character:options'` 행 바로 뒤에 `'alias:table'` 행.
- **프로토콜 번호**: 이 토픽의 `PROTOCOL_VERSION`은 **브랜치 merge-base의 develop 값(BASE_V) + 1**이다. 완료 기준은 숫자를 직접 쓰지 않고 아래 공통 지침의 계산식으로 대조한다. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 다시 매긴다(D5). 고칠 곳은 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`command-aliases.md`와, `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol`가 찾는 스키마 테스트 단언이다.

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: shared를 바꾼 Story에서는 server·client 테스트와 타입 검사 전에 `pnpm --filter shared build`를 실행한다. bare `shared` import는 `packages/shared/dist`를 쓴다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다.
- **입력 예시는 SOV**: 마지막 단어가 동사다. `interpretCommandLine`·대기열을 거치는 테스트는 `줄`, `공 줄`, `공 $1 때려 줄`, `고블린 공`, `사과 배 ㅂ`처럼 인자를 동사 앞에 둔다.
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`(또는 `-rnE`, `-cE`)로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다(`--include='*.ts'`, `-- '*.test.ts'`). 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **기준 커밋**: 아래 명령의 `BASE`는 `BASE=$(git merge-base origin/develop HEAD)`다. develop을 병합하면 다시 계산한다.
- **프로토콜 번호 대조**:
  ```bash
  BASE_V=$(git show "$BASE":packages/shared/src/protocol/version.ts | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+$')
  CUR_V=$(grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts | grep -oE '[0-9]+$')
  ```
  Story 1은 `test "$CUR_V" -eq "$BASE_V"`, Story 2 이후는 `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다.
- **무변경 파일 diff 0** (스펙 §3.8·D3·D20, 이 계획의 OQ2·OQ6 결정): 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없어야 한다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/plugin.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/fsm/liveWorldEntry.ts packages/server/src/ws/handlers/options.ts packages/server/src/ws/messageRateLimiter.ts packages/server/src/config/env.ts packages/server/src/repo packages/server/src/save packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts packages/client/src/components/legacyPad.ts packages/client/src/components/SayInput.tsx packages/client/src/components/ActionBar.tsx packages/client/src/components/RoomPanel.tsx legacy/muhan data/world packages/port
  ```
- **상한 근접 파일 줄 수** (스펙 §3.9): Story 1 시작 전에 다음 명령의 값을 파일별 기준값 B로 Story 1 보고서에 적는다. develop `4b4318f7` 기준 값은 675·697·178·211·438·260·106·244·608·692·97·219·140·890이지만 소셜 병합으로 바뀌므로 반드시 착수 시점에 잰다.
  ```bash
  wc -l packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/shared/src/schema/character.ts packages/server/src/ws/router.ts packages/server/src/world/markCharacterDirty.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/App.tsx packages/client/src/transport/wsClient.ts packages/client/src/components/describeEvent.ts packages/client/src/components/EventLog.tsx packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts docs/specs/transport-protocol.md
  ```
  - 모든 Story 끝에서: `commands.ts` ≤ B + 5, `events.ts` ≤ B + 3, `protocol/index.ts` ≤ B + 16, `character.ts` ≤ B + 8, `router.ts` ≤ B + 5, `markCharacterDirty.ts` ≤ B + 6, `interpretCommandLine.ts` ≤ B + 3, `App.tsx` ≤ B + 25, `wsClient.ts` ≤ B + 25, `describeEvent.ts` ≤ B + 3, `EventLog.tsx` ≤ B + 2, `errorLifetime.ts` ≤ B + 3, `combatLogFilter.ts` ≤ B + 2, `transport-protocol.md` ≤ B + 12, 그 밖에 이 토픽이 바꾸는 모든 파일은 800 미만이다.
  - 새 파일은 각각 400줄 미만이다.
  - Story 보고서마다 바뀐 파일의 값을 적는다. develop을 병합해 B가 바뀌면 병합 직후 값을 새 B로 보고서에 적는다.
- **기존 테스트 파일 원칙**: 기존 테스트 파일은 그 Story의 "허용 목록"에 적힌 파일만, 적힌 사유로만 바꾼다. 커밋 직전 `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 그 Story 허용 목록의 부분집합이다(허용 목록이 없으면 출력이 없다). 허용 목록 안 파일은 Story 보고서에 `파일 | 바꾼 줄 수 | 사유` 표로 남긴다. 새 동작의 테스트는 새 테스트 파일에 둔다.
- **원본 대조 표 테스트**: 원문 문구·판정 순서·상한을 단언하는 표 테스트는 행마다 원본 줄 번호(`line: ':206'` 형식)를 두고 기대 문자열을 리터럴로 적는다(구현 상수를 import해 기대값을 만들지 않는다). 원문은 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/alias.c | sed -n '133,228p'`(문구), `sed -n '97,131p;269,320p'`(치환·분할) 출력에서 옮기고, 그 출력을 해당 Story 보고서에 붙인다.
- **커밋 메시지**: 본문 끝에 `Refs #206`을 둔다. #206은 에픽이므로 `Closes`는 쓰지 않는다.

## Story List

### [x] Story 1: shared 원본 바이트 폭과 줄임말 스키마
- **Type**: tdd
- **Goal**: 새 `naming/legacyByteWidth.ts`(원본 바이트 폭·글자 경계 절단, D7)와 `protocol/aliasCommands.ts`·`protocol/aliasEvents.ts`(상한 상수·원문 문구·이름/본문/엔트리 스키마·명령 3종·`alias:table` 스키마, D4·D18)를 데이터로 두고 배럴에서 내보낸다. 와이어 union과 동작은 바뀌지 않는다.
- **Tasks**:
  - [x] T1.1 — Record baseline line counts, BASE_V, and parallel freeze lists
    - 공통 지침의 `wc -l` 결과(B)와 `BASE_V`를 Story 1 보고서에 적는다.
    - OQ7: `ls docs/topics` 와 `ls ../muhan.worktrees`로 진행 중인 토픽을 찾고, 각 계획의 동결(diff 0) 목록에 이 토픽이 바꾸는 파일(공통 지침 줄 수 목록 + 새 파일 경로)이 있는지 보고서에 표로 적는다. 겹치면 Story 1을 멈추고 알린다.
  - [x] T1.2 — Write failing tests for legacy byte width and truncation
    - 새 `naming/legacyByteWidth.test.ts`: `legacyByteWidth('')` → 0, `'abc'` → 3, `'공격'` → 4, `'a공'` → 3, `'😀'` → 2(코드 포인트 단위, client `legacyPad.ts` `legacyWidth`와 같은 규칙), `truncateLegacyBytes('가나다', 5)` → `'가나'`(반쪽 글자 없음), `truncateLegacyBytes('abc가', 4)` → `'abc'`, `truncateLegacyBytes('abc', 255)` → `'abc'`.
    - 같은 파일 fast-check: 임의 문자열 `s`·상한 `n`(0~300)에 대해 결과가 `s`의 접두이고 폭 ≤ `n`이며, 결과가 `s`보다 짧으면 다음 코드 포인트를 붙인 폭이 `n`을 넘는다.
  - [x] T1.3 — Implement naming/legacyByteWidth.ts
    - `legacyByteWidth(text)`: `for…of` 코드 포인트마다 `< 0x80`이면 1, 그 밖 2. `truncateLegacyBytes(text, maxBytes)`: 폭을 넘기는 글자를 통째로 버린다. 머리 주석에 원본 EUC-KR 바이트 상한(`alias.c:200`·`:211-212`·`:295`)과 client `legacyPad.ts`와 같은 규칙임을 적는다.
  - [x] T1.4 — Write failing schema tests for alias commands and the table event
    - 새 `protocol/aliasCommands.test.ts`:
      - 상수: `ALIAS_MAX_COUNT` 50, `ALIAS_NAME_MAX_BYTES` 14, `ALIAS_LINE_MAX_BYTES` 70, `ALIAS_EXPANDED_MAX_BYTES` 255, `ALIAS_SEGMENT_MAX` 64, `ALIAS_BODY_MAX` 256, `ALIAS_DELETE_NAME_MAX` 64.
      - 원문 문구 표(11행, `line` 열 + 리터럴 기대값): `:139` "더이상 줄임말을 설정할 수 없습니다.", `:165` "설정된 줄임말이 없습니다.", `:168` "줄임말:", `:187` "줄임말이 삭제되었습니다.", `:191` "그 이름으로 설정된 줄임말이 없습니다.", `:197` "그 코드로는 줄임말로 설정할 수 없습니다.", `:201` "줄임말의 길이가 너무 깁니다.", `:206` "그 줄임말은 이미 설정되어 있습니다.", `:213` "줄임말의 전체적 길이가 너무 깁니다.", `:225` "줄임말이 설정되었습니다.", `:170` 목록 행 이름 칸 폭 14.
      - `alias:list`: `purpose` `show`·`sync` 통과, 누락·`'all'` 거부, `id` 선택.
      - `alias:define` 이름: `ㄱ`·한글 7자·ASCII 14자 통과, 한글 8자·ASCII 15자·`''`·`'~!'`·`'a b'`·`'a#b'`·`'a\u200Bb'`·`'a\u200Db'`(ZWJ, 이름 금지) 거부. 본문: 256자 통과, 257자·`''`·`'\u0007'` 포함 거부, ZWJ 포함 통과. 모르는 키 거부.
      - `alias:delete`: 이름 64자 통과, 65자·이름 금지 문자 거부, `'~!'` 통과(서버가 "없습니다"로 답한다).
    - 새 `protocol/aliasEvents.test.ts`: `reason` 네 값 통과, 모르는 `reason` 거부, `entries` 50개 통과·51개 거부, 엔트리 모르는 키 거부, 엔트리 이름 한글 8자 거부, `correlationId` 키 거부(상태 이벤트, strict).
    - 두 테스트 파일은 스키마를 `../index.js`에서 import해 배럴 export를 함께 확인한다. `index.test.ts`는 바꾸지 않는다.
  - [x] T1.5 — Implement aliasCommands.ts and aliasEvents.ts with limits and texts
    - `aliasCommands.ts`: 상수 7개, `ALIAS_TEXT`(원문 문구 11개, 각 항목 위에 `// alias.c:<줄>` 주석), `aliasNameSchema`(1자 이상, 폭 ≤ 14, 공백·`#` 없음, `'~!'` 아님, `containsForbiddenNameChars` 거부), `aliasBodySchema`(1~256자, `containsForbiddenChatChars` 거부), `aliasEntrySchema = z.strictObject({ name: aliasNameSchema, body: aliasBodySchema })`, `type AliasEntry`, `aliasListCommandSchema`·`aliasDefineCommandSchema`·`aliasDeleteCommandSchema`(`id: z.string().optional()`). 70바이트 판정은 넣지 않는다(D6 — 핸들러 몫). 머리 주석에 원본 위치(`global.c:367-368`, `alias.c:10-23,153-228`)와 판정 분담(D6)을 적는다.
    - `aliasEvents.ts`: `aliasTableEventSchema = z.strictObject({ type: z.literal('alias:table'), reason: z.enum(['sync','list','set','deleted']), entries: z.array(aliasEntrySchema).max(ALIAS_MAX_COUNT) })`.
  - [x] T1.6 — Export alias schemas and byte width from the protocol barrel
    - `protocol/index.ts`의 `accountEvents.js` export 블록 바로 뒤에 `aliasCommands.js`(스키마·상수·`ALIAS_TEXT`·`type AliasEntry`), `aliasEvents.js`, `../naming/legacyByteWidth.js`(`legacyByteWidth`·`truncateLegacyBytes` — `characterLabels` 재노출 선례) 세 블록. `commands.ts`·`events.ts`·`version.ts`는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`가 exit 0이고 T1.2·T1.4의 새 케이스가 통과한다
  - [x] 원문 문구 표 — `grep -cE "line: ':[0-9]+'" packages/shared/src/protocol/aliasCommands.test.ts`가 11 이상이고, `grep -cE "더이상 줄임말을 설정할 수 없습니다\." packages/shared/src/protocol/aliasCommands.test.ts`가 1 이상이다
  - [x] `grep -cE "aliasCommands|aliasEvents|legacyByteWidth" packages/shared/src/protocol/index.ts`가 3 이상이다
  - [x] union 미등록 — `grep -nE "alias" packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts`가 exit 1이고 출력이 없다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter client type-check`·`pnpm --filter shared lint`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] Story 1 보고서에 B·`BASE_V`·OQ7 동결 목록 대조 표가 있다
  - [x] 줄 수 기준 `protocol/index.ts` ≤ B + 16, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: b0f43b4eab0683e9026004ca1d2139a6d6200f36
- **Commit**: `feat(shared): 줄임말 스키마와 원본 바이트 폭 계산을 더한다`
  ```
  원본 줄임말의 이름 14바이트·본문 70바이트·펼친 결과 255바이트 상한을
  EUC-KR 바이트 폭(ASCII 1, 그 밖 2)으로 재는 함수와, 목록·설정·삭제
  명령과 줄임말 표 이벤트 스키마, 50개·64조각 상한, 원문 문구를 둔다.
  이름·본문의 금지 문자를 스키마에서 막는다. 와이어에는 아직 넣지 않는다.

  Refs #206
  ```

### [x] Story 2: 줄임말 명령·이벤트 와이어 등록과 프로토콜 번호
- **Type**: tdd
- **Goal**: `clientCommandSchema`에 `alias:list`·`alias:define`·`alias:delete`를, `serverEventSchema`에 `alias:table`을 등록하고 `PROTOCOL_VERSION`을 `BASE_V + 1`로 올리며, 컴파일러가 강제하는 클라이언트 망라 표에 행을 더한다(D4·D5).
- **Tasks**:
  - [x] T2.1 — Write failing tests for alias commands and events in the unions
    - 새 `protocol/aliasWire.test.ts`: `clientCommandSchema`가 세 명령을 통과시키고 `alias:define{name:'abcdefghijklmno'}`(15바이트)·`alias:list{}`를 거부한다. `serverEventSchema`가 `alias:table` 네 `reason`을 통과시키고 모르는 `reason`을 거부한다.
    - 허용 목록(사유: 프로토콜 번호 bump): `protocol/version.test.ts`의 제목 문자열과 단언, `protocol/index.test.ts`의 버전 단언을 `BASE_V + 1`로. `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol`가 찾는 다른 버전 단언이 있으면 같은 사유로 허용 목록에 더하고 보고서에 적는다.
  - [x] T2.2 — Register alias schemas in the command and event unions
    - `commands.ts`: `import * as aliasCommands from './aliasCommands.js'` 한 줄. union의 `saveCommandSchema,` 줄 바로 뒤에 `// 줄임말 목록·설정·삭제 명령(command-aliases D4) — 규칙은 aliasCommands.ts 머리말이 담당한다.` 주석 한 줄과 `aliasCommands.aliasListCommandSchema,`·`aliasCommands.aliasDefineCommandSchema,`·`aliasCommands.aliasDeleteCommandSchema,` 세 줄.
    - `events.ts`: `import * as aliasEvents from './aliasEvents.js'` 한 줄(`skillEvents` import 바로 뒤). union의 `accountEvents.characterSavedEventSchema,` 줄 바로 뒤에 주석 한 줄과 `aliasEvents.aliasTableEventSchema,` 한 줄.
    - `version.ts`: `PROTOCOL_VERSION`을 `BASE_V + 1`로, 머리 주석에 이 토픽 항목(줄임말 명령 3종·`alias:table`, 병합 직전 develop + 1 재번호 규칙 D5) 한 문단.
  - [x] T2.3 — Classify alias:table in the client event tables and their tests
    - `transport/errorLifetime.ts`: `'character:options': true,` 줄 바로 뒤에 `// 줄임말 표 — 본인 요청(목록·설정·삭제·동기화)의 성공.` 주석과 `'alias:table': true,`. `components/combatLogFilter.ts`: `'character:options': false,` 줄 바로 뒤에 `'alias:table': false,`.
    - 허용 목록(사유: `Record<ServerEvent['type'], …>` 망라 표 — 이벤트 타입 추가): `transport/errorLifetime.test.ts`의 해제 이벤트 목록에 `'alias:table'` 한 줄, `components/combatLogFilter.test.ts`의 `EXPECTED` 표 한 줄과 표본 이벤트 표 한 항목(`{ type: 'alias:table', reason: 'list', entries: [] }`).
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`·`pnpm --filter client test`·`pnpm --filter server test`가 exit 0이고 T2.1의 새 케이스가 통과한다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `grep -cE "aliasCommands\.alias(List|Define|Delete)CommandSchema" packages/shared/src/protocol/commands.ts`가 3이고, `grep -cE "aliasEvents\.aliasTableEventSchema" packages/shared/src/protocol/events.ts`가 1이다
  - [x] 항목 추가만 — `git diff -U0 HEAD -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts | grep -cE '^-[^-]'`가 0을 출력한다(삭제 줄 없음)
  - [x] 허용 목록 준수 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 `version.test.ts`·`index.test.ts`·`errorLifetime.test.ts`·`combatLogFilter.test.ts`(와 T2.1에서 보고서에 더한 버전 단언 파일)의 부분집합이다
  - [x] `pnpm --filter shared build` 뒤 세 패키지 `type-check`·`lint`가 exit 0이다
  - [x] 줄 수 기준 `commands.ts` ≤ B + 5, `events.ts` ≤ B + 3, `errorLifetime.ts` ≤ B + 3, `combatLogFilter.ts` ≤ B + 2
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: 676cea2d4129bc9e69d6c0dab81dab5c0b40cb4c
- **Commit**: `feat(shared): 줄임말 명령·이벤트를 와이어에 등록한다`
  ```
  줄임말 목록·설정·삭제 명령과 줄임말 표 이벤트를 명령·이벤트 판별
  유니온에 넣고, 새 type을 모르는 상대와 섞이지 않도록 프로토콜 버전을
  병합 직전 develop 값보다 하나 올린다. 클라이언트 이벤트 분류표에
  줄임말 표 행을 더한다.

  Refs #206
  ```

### [x] Story 3: 캐릭터 문서 aliases 필드와 스냅샷 복사
- **Type**: tdd
- **Goal**: `characterSchema`에 순서 있는 선택 필드 `aliases`(최대 50개, 엔트리는 와이어와 같은 `aliasEntrySchema`)를 backfill·`schemaVersion` 변경 없이 더하고, `snapshotCharacter`가 배열과 각 엔트리를 새 참조로 복사한다(G1, D2·D14, 스펙 §3.7).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the aliases character field
    - 새 `schema/character.aliases.test.ts`: 키 부재 문서 통과(파싱 결과에 키 없음), `[]` 통과, 50개 통과·51개 거부, 엔트리 모르는 키 거부, 엔트리 이름 ASCII 15자 거부, 본문 제어문자 거부, 순서 보존. 기존 `character.test.ts`는 바꾸지 않는다.
  - [x] T3.2 — Add the optional aliases field to characterSchema
    - `lastSeenTick` 필드 바로 앞에 주석(원본 `alias/<이름>` 별도 파일 대신 캐릭터 문서 선택 필드, 키 부재 = 빈 목록, 모두 지우면 `[]` 대입 — hidden D3 선례)과 `aliases: z.array(aliasEntrySchema).max(ALIAS_MAX_COUNT).optional(),`. import 한 줄(`../protocol/aliasCommands.js` — 순환 없음: `aliasCommands.ts`는 `chatText.ts`·`legacyByteWidth.ts`만 import한다).
  - [x] T3.3 — Write failing snapshot copy tests for aliases
    - 새 `world/markCharacterDirty.aliases.test.ts`(기존 테스트의 하네스 헬퍼 패턴을 복사해 쓴다): 키 부재 → 스냅샷에 키 없음, `[]` → `[]`이고 새 참조, 엔트리 2개 → 배열·각 엔트리 모두 새 참조이고 값 같음, 마킹 뒤 원본 배열에 push·엔트리 `body` 변경 → 스냅샷 불변, 스냅샷이 `characterPatchSchema.safeParse` 통과.
  - [x] T3.4 — Copy aliases array and entries in snapshotCharacter
    - `markCharacterDirty.ts`: `trapPrepare` 줄 뒤에 `if (character.aliases !== undefined) snapshot.aliases = character.aliases.map((entry) => ({ ...entry }))`와 주석 한 줄, 파일 머리 복사 깊이 목록에 `aliases` 한 항목(2줄 이내).
    - 허용 목록(사유: 새 스키마 키 — 스펙 §3.10이 허용): `world/markCharacterDirty.test.ts`의 `EXPECTED_KEYS`에 `'aliases',` 한 줄(알파벳 순서 자리, `'alignment'` 앞).
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`·`pnpm --filter server test`가 exit 0이고 T3.1·T3.3의 새 케이스가 통과한다
  - [x] `git diff -U0 HEAD -- packages/server/src/world/markCharacterDirty.test.ts | grep -cE '^[-+][^-+]'`가 1을 출력한다(`'aliases',` 추가 한 줄)
  - [x] 허용 목록 준수 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 `packages/server/src/world/markCharacterDirty.test.ts` 하나뿐이다
  - [x] backfill·버전 무변경 — `git diff -U0 HEAD -- packages/shared/src/schema/character.ts | grep -nE 'schemaVersion|backfill'`가 exit 1이고 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter shared build` 뒤 세 패키지 `type-check`, `pnpm --filter shared lint`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `character.ts` ≤ B + 8, `markCharacterDirty.ts` ≤ B + 6, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: 17c092a4eb6cac94bcceae071a885dfafe40ec0c
- **Commit**: `feat(shared): 캐릭터 문서에 줄임말 목록 필드를 더한다`
  ```
  원본이 캐릭터별 별도 파일에 두던 줄임말을 캐릭터 문서의 순서 있는
  선택 필드로 둔다. 최대 50개이고 엔트리는 와이어와 같은 이름·본문
  규칙으로 검증한다. 기존 문서는 그대로 읽히며, 쓰기 스냅샷은 배열과
  각 엔트리를 새 참조로 복사한다.

  Refs #206
  ```

### [x] Story 4: 서버 줄임말 핸들러와 라우터 등록
- **Type**: tdd
- **Goal**: 새 `ws/handlers/aliases.ts`의 `createAliasHandler(deps: OptionsHandlerDeps)`가 목록·정의(중복 → 70바이트 → 50개)·삭제를 원문 거부와 함께 처리하고 성공 시 라이브 `register` → `markCharacterDirty` 1회로 확정하며, 라우터가 기존 `deps.options` 블록에서 세 명령을 등록한다(G1·G2, D4·D6·D14·D20, OQ1).
- **Tasks**:
  - [x] T4.1 — Write failing handler tests for list, define, and delete
    - 새 `ws/handlers/aliases.test.ts`(`handlers/options.test.ts`의 fake `liveRegistry`·`markCharacterDirty` 패턴):
      - 목록: `purpose: 'show'` → `[alias:table{reason:'list', entries}]`, `'sync'` → `reason:'sync'`, `aliases` 키 부재 → `entries: []`. 확정 0회.
      - 정의 성공: 끝에 붙인 새 배열로 `register` → `markCharacterDirty` 순서 각 1회(호출 순서 단언), 응답 `alias:table{reason:'set'}`의 `entries`가 저장 값과 같다, 라이브 원본 배열은 변하지 않는다.
      - 거부 판정 순서 표(행마다 `line`, 기대 문구 리터럴, `error{code:'rule_rejected', correlationId: id}`, 확정 0회): 같은 이름 + 70바이트 초과 + 50개 → `:206` 중복, 70바이트 초과 + 50개 → `:213`, 50개만 → `:139`.
      - 70바이트 경계: 이름 `a`(1) + 1 + 본문 68바이트 = 70 통과, 본문 69바이트 거부. 이름 `공`(2) + 1 + 본문 한글 33자 + ASCII 1자(67바이트) = 70 통과.
      - 삭제: 가운데 항목 삭제 시 나머지 순서 유지·확정 1회·`alias:table{reason:'deleted'}`, 마지막 하나 삭제 시 저장 값이 `[]`(키 삭제 아님), 없는 이름 → `:191` 거부·확정 0회.
      - 라이브 미등록 → 세 명령 모두 `error{internal}`(id 있으면 correlationId), 확정 0회. 다른 `type` → `undefined`.
  - [x] T4.2 — Implement createAliasHandler in ws/handlers/aliases.ts
    - 한 팩토리가 `command.type`으로 세 갈래를 나눈다(채팅 핸들러가 두 type을 공유하는 선례). deps는 `OptionsHandlerDeps`를 그대로 받는다(D20). 70바이트는 `legacyByteWidth(name) + 1 + legacyByteWidth(body) > ALIAS_LINE_MAX_BYTES`. 거부 문구는 `ALIAS_TEXT`, 오류는 `makeErrorEvent('rule_rejected', …, command.id)`. 머리 주석에 원본 대응(`alias.c:162-228`, `:138-141`)과 즉시 파일 쓰기 대신 write-behind(D14)를 적는다.
  - [x] T4.3 — Register alias commands in the router options block
    - `ws/router.ts`: `import { createAliasHandler } from './handlers/aliases.js'` 한 줄, `if (deps?.options !== undefined)` 블록 안에 `const aliasHandler = createAliasHandler(deps.options)`와 `registry.set('alias:list' | 'alias:define' | 'alias:delete', aliasHandler)` 세 줄. `GameCommandDeps.options` 문서 주석 한 줄을 줄임말 명령 포함으로 고친다.
    - 새 `ws/router.aliases.test.ts`: `options` deps 없으면 세 명령이 `rejected{unknown_type}`, 있으면 핸들러로 디스패치, `alias:define{name: 'abcdefghijklmno', id: 'x'}`는 `rejected{bad_payload, correlationId: 'x'}`.
  - [x] T4.4 — Add live-world integration tests for alias sync and persistence
    - 새 `ws/aliasLiveWorld.integration.test.ts`:
      - (실소켓, `multiAccountLiveWorld.testutil.ts` 하네스, 시드 `aliases: [{ name: 'ㄱ', body: '북' }]`) `session:selectCharacter`를 보내고 `session:entered`가 도착하는 즉시(`character:stats`를 기다리지 않고) `alias:list{purpose:'sync'}`를 보낸다 → `alias:table{reason:'sync', entries:[ㄱ]}`가 도착하고 그 위치가 `character:stats` 뒤다(OQ1). 이어 `alias:define{name:'ㅂ', body:'$1 버려'}` → `alias:table{reason:'set'}`(두 항목), `markDirty`가 `characters` 스냅샷에 같은 `aliases`를 싣는다.
      - (실소켓, 재개) `quitLiveWorld.integration.test.ts`의 유예 안 재연결 패턴으로 같은 쿠키 재접속 → `session:resumed` 도착 즉시 sync → `alias:table{reason:'sync'}`가 두 항목을 싣는다.
      - (영속, `upDmgLiveWorld.testutil.ts`의 `buildUpDmgHarness` + `buildGameCommandDeps` + `dispatch`) 정의 → `flush()` → `enter` → `alias:list{sync}` 응답이 같은 표, 모두 삭제 → `flush()` → `enter` → 라이브 문서 `aliases`가 `[]`.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T4.1·T4.3·T4.4의 새 케이스가 통과한다
  - [x] 거부 문구 리터럴 — `grep -cE "그 줄임말은 이미 설정되어 있습니다\.|줄임말의 전체적 길이가 너무 깁니다\.|더이상 줄임말을 설정할 수 없습니다\.|그 이름으로 설정된 줄임말이 없습니다\." packages/server/src/ws/handlers/aliases.test.ts`가 4 이상이다
  - [x] `grep -cE "'alias:(list|define|delete)'" packages/server/src/ws/router.ts`가 3이다
  - [x] `git diff -U0 HEAD -- packages/server/src/ws/router.ts`의 hunk가 import 한 줄, `options` 블록 안 네 줄, 문서 주석 한 줄뿐이다(Story 보고서에 hunk 목록)
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `router.ts` ≤ B + 5, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`handlers/options.ts`·`commandRegistryDeps.ts`·`liveWorldWiring.ts`·`sessionFsm.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 04ccfac202cf9d1161c4bc911d7292010215aee8
- **Commit**: `feat(server): 줄임말 목록·설정·삭제 명령을 처리한다`
  ```
  줄임말 목록은 표 전체를 돌려주고, 설정은 같은 이름·이름과 본문
  70바이트·50개 순서로 원문 거부한 뒤 끝에 붙이며, 삭제는 순서를
  유지해 지운다. 바뀐 문서는 라이브 등록 뒤 한 번 저장 대상으로
  표시한다. 설정 명령과 같은 의존으로 라우터에 등록한다.

  Refs #206
  ```

### [x] Story 5: 클라이언트 줄임말 표 동기화와 결과 문구
- **Type**: tdd
- **Goal**: `WsClient`가 진입·재개 직후 `alias:list{purpose:'sync'}`를 한 번 보내고 `alias:table`마다 스냅샷 `aliases`를 통째로 바꾸며(진입 시 `[]` 초기화), 새 `describeAliasEvent.ts`가 목록·설정·삭제를 원문 문구로 그린다(G2·G3, D3·D15).
- **Tasks**:
  - [x] T5.1 — Write failing tests for describeAliasEvent against alias.c lines
    - 새 `components/describeAliasEvent.test.ts` 표(`line` 열, 리터럴 기대값): `:165` 빈 목록 → "설정된 줄임말이 없습니다.", `:168`·`:170` 목록 `[{ㄱ, 북}, {abcdefghijklmn, x}, {공격, $1 때려}]` → `"줄임말:\n  ㄱ            : 북\n  abcdefghijklmn: x\n  공격          : $1 때려"`(한글 1칸 = 2바이트 폭), `:225` `set` → "줄임말이 설정되었습니다.", `:187` `deleted` → "줄임말이 삭제되었습니다.", `sync` → `null`, 다른 이벤트 → `undefined`. `describeEvent`를 거쳐도 같은 결과(`sync`는 `null`).
    - 새 `components/EventLog.aliases.test.tsx`: `alias:table{list}` 행의 `code`가 기존 `character:options` 행과 같은 공백 보존 style이고 줄 4개가 보인다, `alias:table{sync}` 행은 렌더되지 않는다.
  - [x] T5.2 — Implement describeAliasEvent and delegate from describeEvent
    - `describeAliasEvent(event): string | null | undefined` — 목록 행은 `'  ' + padLegacy(name, ALIAS_NAME_MAX_BYTES) + ': ' + body`(`legacyPad.ts` 재사용, D15). 문구는 `ALIAS_TEXT`.
    - `describeEvent.ts`: import 한 줄, `skillText` 위임 두 줄 바로 뒤에 `const aliasText = describeAliasEvent(event)` / `if (aliasText !== undefined) return aliasText` 두 줄. `EventLog.tsx`: `MULTILINE_EVENT_TYPES`에 `'alias:table',` 한 줄.
  - [x] T5.3 — Write failing WsClient tests for alias table sync
    - 새 `transport/wsClient.aliases.test.ts`(`wsHarness.testutil.ts`): 초기 `aliases`는 `[]`, `session:entered` 수신 뒤 송신 프레임 중 `alias:list{purpose:'sync'}`가 정확히 1개이고 `aliases`가 `[]`로 초기화, `session:resumed`도 같다, `alias:table`(네 `reason` 모두) 수신 시 `entries`로 교체(새 배열), 표가 있는 상태에서 다른 캐릭터 `session:entered` → 응답 전 `aliases`가 `[]`, `session:characterList`·`session:prompt`에는 sync를 보내지 않는다.
    - 새 `transport/aliasState.test.ts`: `aliasesFromTable(event)`가 `entries`와 같은 값의 새 배열을 돌려준다.
  - [x] T5.4 — Add aliases to the WsClient snapshot and send sync on entry
    - 새 `transport/aliasState.ts`(`aliasesFromTable`). `wsClient.ts`: `WsClientSnapshot.aliases: readonly AliasEntry[]`(문서 주석), 초기값 `[]`, `session:entered`·`session:resumed` 갈래에서 `setAliases([])` 뒤 `this.send({ type: 'alias:list', purpose: 'sync' })`, `alias:table` 갈래 `setAliases(aliasesFromTable(event))`, private `setAliases`. 파일 머리 주석 한 줄.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T5.1·T5.3의 새 케이스가 통과한다
  - [x] 원문 표 — `grep -cE "line: ':[0-9]+'" packages/client/src/components/describeAliasEvent.test.ts`가 4 이상이고, `grep -nE "padLegacy" packages/client/src/components/describeAliasEvent.ts`가 1줄 이상이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다(기존 `wsClient*.test.ts`·`App*.test.tsx`가 진입 직후 sync 프레임에도 그대로 통과한다)
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 줄 수 기준 `describeEvent.ts` ≤ B + 3, `EventLog.tsx` ≤ B + 2, `wsClient.ts` ≤ B + 25, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: acab74b2b6fb430b0d92cd3f72e50e91453ef939
- **Commit**: `feat(client): 줄임말 표를 동기화하고 결과 문구를 그린다`
  ```
  월드에 진입하거나 재개하면 줄임말 표를 한 번 요청하고, 줄임말 표
  이벤트가 올 때마다 클라이언트 표를 통째로 바꾼다. 진입할 때 표를
  비워 다른 캐릭터의 표가 남지 않게 한다. 목록은 원본처럼 이름 칸을
  14바이트 폭으로 맞춰 여러 줄로, 설정·삭제는 원문 한 줄로 그린다.

  Refs #206
  ```

### [x] Story 6: 줄·줄임말 입력 해석
- **Type**: tdd
- **Goal**: 입력란의 `줄`·`줄임말`(접두 포함)을 원본 갈래(인자 0개 목록, 1개 삭제, 2개 이상 정의)·`숫자` 접두·판정 순서대로 해석해 `alias:*` 명령 또는 원문 로컬 거부로 바꾼다(G2, D6·D8·D19, OQ8·OQ9).
- **Tasks**:
  - [x] T6.1 — Write failing SOV tests for alias listing, deletion, and definition
    - 새 `commandLine/interpretAliasCommand.test.ts`(`interpretCommandLine` 경유):
      - 목록: `줄`·`줄임말`·`줄임` → `{type:'alias:list', purpose:'show'}`.
      - 삭제: `공 줄` → `{type:'alias:delete', name:'공'}`, `숫자1 줄` → `name:'1'`, `숫자 줄` → `name:'숫자'`, `1 북 줄` → `name:'북'`, `ㄱ 2 줄` → `name:'ㄱ'`, `KIM 줄` → `name:'kim'`.
      - 정의: `공 $1 때려 줄` → `{name:'공', body:'$1 때려'}`, `숫자1 북;북 줄` → `{name:'1', body:'북;북'}`, `ㅈ $* 잡담 줄` → `{name:'ㅈ', body:'$* 잡담'}`, `철수 Kim 2 #x 때려 줄` → `{name:'철수', body:'Kim 2 #x 때려'}`(본문 원문 보존), `  공   $1  때려  줄` → `{name:'공', body:'$1  때려'}`, `2 공 $1 줄` → `{name:'공', body:'공 $1'}`(parse 부산물, 스펙 §1.1.1), OQ9 `ㄱ#때려 줄` → `{name:'ㄱ', body:'때려'}`, `ㄱ#때려#북 줄` → `{name:'ㄱ', body:'때려#북'}`.
      - 로컬 거부 순서 표(`line`, 리터럴 문구): `~! 북 줄`·`숫자~! 북 줄` → `:197`, `a\u200Bb 북 줄` → `:197`(OQ8), 이름 금지 문자 + 15바이트 → `:197`(금지 문자가 길이보다 먼저), `가나다라마바사아 북 줄`·`abcdefghijklmno x 줄` → `:201`, 한글 7자·ASCII 14자 이름은 정의, 본문 257자 → `:213`, 본문 256자 → 정의, 본문 `'a\u0007b'` → `:197`(OQ8). 삭제: `abcdefghijklmno 줄`·`a\u200Bb 줄` → `:191`(OQ8).
      - `줄.` → passthrough(말하기).
  - [x] T6.2 — Write property tests for alias interpretation results
    - 새 `commandLine/interpretAliasCommand.property.test.ts`(fast-check): 한글·ASCII 대소문자·숫자·`#`·`$`·`;`·공백·`~`·`!`·`\u200B`·`\u0007`로 만든 단어 0~6개 + ` 줄` 줄에 대해 결과가 `command`이면 `clientCommandSchema.safeParse` 성공(정상 입력에서 `bad_payload` 없음, OQ8), `reject`이면 메시지가 `:191`·`:197`·`:201`·`:213` 문구 중 하나, `alias:define`이면 `body.length ≥ 1`.
  - [x] T6.3 — Implement interpretAliasCommand and branch it in interpretCommandLine
    - 새 `commandLine/interpretAliasCommand.ts`: `interpretAliasCommand(parsed, head)` — `head`는 원문 줄(앞뒤 공백 제거)의 마지막 공백 앞부분이다. 흐름은 스펙 §3.3 + OQ8·OQ9 결정: 인자 0개 목록 → 이름 `args[0].word`, `숫자` 접두이고 더 길면 뗀다 → 인자 1개 삭제(폭 > 14 또는 이름 금지 문자면 `:191` 로컬 거부) → 정의: `~!` 또는 이름 금지 문자 `:197` → 폭 > 14 `:201` → 본문 = `head`의 첫 공백 뒤(공백이 없으면 첫 `#` 뒤), 앞뒤 공백 제거 → 256자 초과 `:213` → 본문 금지 문자 `:197` → `alias:define`. 결과 명령은 shared 명령 스키마 `safeParse`로 한 번 더 확인하고 실패하면 `:197`로 거부한다.
    - `interpretCommandLine.ts`: import 한 줄, 소셜 `action` 갈래 줄 바로 뒤·`isChatHandler` 줄 바로 앞에 `if (<동사 해석 결과 handler> === 'ply_aliases') return interpretAliasCommand(parsed, chatHeadOf(line))` 한 줄(소셜 병합 후 그 함수의 변수 이름을 쓴다).
    - 허용 목록(사유: `줄임말`·`줄`이 더는 passthrough가 아님): `commandLine/interpretCommandLine.test.ts`의 passthrough 표에서 `// 줄임말(ply_aliases)은 …` 주석 줄과 `['줄임말']`·`['줄']`·`['ls 줄임말']` 세 줄을 지운다.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T6.1·T6.2의 새 케이스가 통과한다
  - [x] `git diff -U0 HEAD -- packages/client/src/commandLine/interpretCommandLine.ts`에서 `grep -cE '^\+[^+]'`가 2, `grep -cE '^-[^-]'`가 0을 출력한다(import 한 줄·갈래 한 줄, `HANDLERS` 표 무변경)
  - [x] `git diff -U0 HEAD -- packages/client/src/commandLine/interpretCommandLine.test.ts`에서 `grep -cE '^\+[^+]'`가 0, `grep -cE '^-[^-]'`가 4를 출력한다
  - [x] 허용 목록 준수 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 `packages/client/src/commandLine/interpretCommandLine.test.ts` 하나뿐이다
  - [x] 로컬 거부 리터럴 — `grep -cE "line: ':(191|197|201|213)'" packages/client/src/commandLine/interpretAliasCommand.test.ts`가 6 이상이다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 줄 수 기준 `interpretCommandLine.ts` ≤ B + 3, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 9012c1d2256320051576049b957306fdc5822d4a
- **Commit**: `feat(client): 줄·줄임말 입력을 줄임말 명령으로 해석한다`
  ```
  입력란의 줄·줄임말을 인자 수로 목록·삭제·정의로 가르고, 이름의
  숫자 접두를 떼며, 본문은 동사 앞 원문에서 첫 공백 뒤를 쓴다. 파일
  구분자 이름, 14바이트를 넘는 이름, 256자를 넘는 본문, 금지 문자는
  보내지 않고 원문 문구로 거부한다.

  Refs #206
  ```

### [x] Story 7: 줄임말 치환 순수 함수
- **Type**: tdd
- **Goal**: 새 `commandLine/expandAlias.ts`의 `expandAlias(table, line)`가 동사-이름 완전 일치 → `$*`·`$1`~`$16` 치환 → 255바이트 절단 → `;` 분할(64칸, 빈 조각 제외)을 원본 `alias_cmd`·`command_separate` 규칙대로 하는 순수 함수가 된다(G3, D9·D10, OQ3·OQ4).
- **Tasks**:
  - [x] T7.1 — Write failing table tests for expandAlias against alias.c rules
    - 새 `commandLine/expandAlias.test.ts`, 행마다 `line` 열(원본 위치):
      - 일치(`:106-107`): 표가 비면 `null`, 이름 불일치 `null`, `!`로 시작하는 줄은 이름 `!`이 있어도 `null`(D9), 대문자 줄 `X`가 이름 `x`와 일치(OQ4), 말하기 줄 `안녕 하세요 `는 이름 `말`과 일치, 이름 `줄`도 일치(OQ3 — 내장 동사보다 먼저), 일치하지 않는 앞 항목을 건너뛰고 첫 일치 항목 하나만 쓴다.
      - 인자 머리(`:279`, `command1.c:670-685`): `Hello World ㅈ`(`$* 잡담`) → `['Hello World 잡담']`, `ㅈ` 단독 → `[' 잡담']`, 말하기 `안녕 하세요 `(`말` = `$* 잡담`) → `['안녕 하세요 잡담']`, `안녕.` → `[' 잡담']`.
      - `$N`(`:282-290`, `:303-311`): `고블린 공`(`$1 때려`) → `['고블린 때려']`, `공` 단독 → `[' 때려']`, 단어 16개 + `$16` → 16번째, `$17`·`$0` → 버림, `$007` → 7번째, `$99999999999999999999` → 버림, `a  b ㅈ` + `$2` → `b`(연속 공백), 단어 부족 → `''`.
      - `$` 버림(`:303-309`): `$a` → `a`, 끝 `$` → 버림, `$$1` → 첫 단어, 치환 값은 다시 읽지 않는다(`$2 공` + `$1 x` → `['$2 x']`).
      - 255바이트(`:295`, `:299`): `$*` + 한글 130자 머리 → 한글 127자(254바이트, 반쪽 글자 없음), ASCII 300자 머리 → 255자.
      - 분할(`:112-123`): `북;남` → `['북','남']`, `a;;b` → `['a','b']`, `;a` → `['a']`, `a;` → `['a']`, `;` → `[]`(일치했지만 조각 없음), `북 ;남` → `['북 ','남']`(조각 공백 보존), `ㅈ`(`$*`) + 머리 `1;2;…;70` → 64개(마지막 `'64'`), 머리 `;` 10개 + `1;…;60` → `'1'`~`'54'`(빈 칸도 64칸에 센다).
  - [x] T7.2 — Write property tests for expandAlias invariants with fast-check
    - 새 `commandLine/expandAlias.property.test.ts`(`fc.assert` 6개 이상): 빈 표면 늘 `null` / 결과가 `null`이 아니면 길이 ≤ 64, 모든 조각이 비지 않고 `;`가 없으며 `legacyByteWidth(join(';')) ≤ 255` / `$`가 없는 줄이면 결과 어디에도 `$`가 없다 / 본문에 `$`·`;`가 없으면 일치 시 `[body]` / 본문이 `$N`(1~16)이면 결과가 `[aliasArgHead(line)의 N번째 단어]` 또는 그 단어가 없을 때 `[]` / 표에 줄의 동사와 같은 이름이 없으면 `null`. 같은 파일에 shared `legacyByteWidth`와 client `legacyWidth`가 임의 문자열에서 같다는 property 하나.
  - [x] T7.3 — Implement expandAlias as a pure substitution and split function
    - `expandAlias(table: readonly AliasEntry[], line: string): readonly string[] | null`, `aliasArgHead(line)`(마지막 `' '` 앞부분, 공백이 없으면 `''`, 앞뒤 공백 제거 — `chatHeadOf`와 달리 줄을 먼저 trim하지 않는다), `substituteAliasBody(body, head)`. 동사는 `tokenizeCommandLine(line).verb`. 절단은 `truncateLegacyBytes(…, ALIAS_EXPANDED_MAX_BYTES)`, 분할은 `split(';')` → 앞 `ALIAS_SEGMENT_MAX`칸 → 빈 문자열 제외. 머리 주석에 원본 위치와 `$` 숫자열은 값으로 읽고 16 초과(오버플로 포함)는 버린다는 점을 적는다.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T7.1·T7.2의 새 케이스가 통과한다
  - [x] `grep -cE "line: '[^']+'" packages/client/src/commandLine/expandAlias.test.ts`가 10 이상이고, `grep -cE "fc\.assert" packages/client/src/commandLine/expandAlias.property.test.ts`가 6 이상이다
  - [x] 순수 모듈 — `grep -nE "from 'react'|from '\.\./(transport|components)/" packages/client/src/commandLine/expandAlias.ts`가 exit 1이고 출력이 없다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: 6f737676adeea924f211d3ab323defdf4492eaae
- **Commit**: `feat(client): 줄임말 본문 인자 치환과 명령 분할을 더한다`
  ```
  입력 줄의 동사가 줄임말 이름과 같으면 본문의 $*를 동사 앞 원문으로,
  $1~$16을 그 단어로 바꾸고 그 밖의 $는 원본처럼 버린다. 결과를 원본
  바이트 폭 255에서 글자 경계로 자르고 세미콜론으로 나눠 앞 64칸만
  남기며 빈 조각은 뺀다.

  Refs #206
  ```

### [x] Story 8: 명령 대기열과 입력란 연결
- **Type**: tdd
- **Goal**: 새 순수 대기열 `commandLine/commandQueue.ts`와 훅 `commandLine/useCommandQueue.ts`로 입력란 줄을 줄임말 검사 → 조각 실행(첫 조각 즉시, 이후 100ms 간격) → 대기 사용자 줄 순서로 처리하고, 연결·세션 단계가 바뀌면 비운다. `App`은 입력란 제출만 이 대기열로 보낸다(G3, D11·D12·D13, OQ2·OQ10).
- **Tasks**:
  - [x] T8.1 — Write failing tests for the pure command queue
    - 새 `commandLine/commandQueue.test.ts`: `ALIAS_SEGMENT_INTERVAL_MS`는 100, `enqueueTyped`는 끝에 붙인다, 빈 대기열 `takeNext` → `{ run: null }`, 일치 없는 사용자 줄 → 그 줄 실행, 일치하는 사용자 줄 → 첫 조각 실행·나머지 조각이 다른 대기 사용자 줄보다 앞, 펼친 조각은 다시 펼치지 않는다(A = `B`, B = `북`일 때 `A` → 실행 `B`, 그 뒤 `북` 없음 — D11, 자기참조 A = `A`도 한 번), `!`로 시작하는 사용자 줄은 펼치지 않는다, 조각이 0개인 줄임말(`;`)은 사용자 줄만 소비하고 실행 없음, 줄임말 표는 `takeNext` 호출 시점 값을 쓴다(대기 중 표가 바뀌면 새 표로 검사).
  - [x] T8.2 — Write failing timing tests for useCommandQueue with fake timers
    - 새 `commandLine/useCommandQueue.test.tsx`(`renderHook`, `vi.useFakeTimers`): 빈 대기열의 사용자 줄은 타이머 진행 없이 동기로 한 번 실행, 3조각 줄임말은 t=0·100·200에 하나씩(99ms에는 둘째 없음), OQ10 — t=50에 친 사용자 줄은 마지막 조각(200) 뒤 100ms인 t=300에 실행(200에 실행하지 않음), 대기열이 빈 뒤 t=250에 친 줄은 즉시 실행, 대기 사용자 줄이 줄임말이면 그 차례에 첫 조각·다음 조각은 100ms 뒤, `active`가 false가 되면 남은 줄과 타이머를 비우고(1000ms 진행해도 실행 0) 다시 true가 돼도 되살리지 않음, 언마운트 시 타이머 정리.
  - [x] T8.3 — Implement commandQueue.ts and the useCommandQueue hook
    - `commandQueue.ts`(순수): `QueuedLine = { line, expanded }`, `enqueueTyped`, `takeNext(queue, aliases) → { queue, run }`(사용자 줄이면 `expandAlias` → 일치 시 조각을 `expanded: true`로 앞에 넣는다). 상수 `ALIAS_SEGMENT_INTERVAL_MS = 100`(OQ2 고정 상수, 머리 주석에 `ws-rate-limit.md` 기본 리필 10/초와 같은 값임을 적는다).
    - `useCommandQueue({ aliases, active, run }) → submit(line)`: 대기열이 비고 타이머가 없으면 즉시 `takeNext`·`run`, 남으면 100ms 타이머. 타이머가 돌 때마다 하나씩 처리하고 남으면 다시 100ms. `aliases`·`run`은 ref로 최신값을 읽는다. `active`가 false가 되면 대기열과 타이머를 비운다.
  - [x] T8.4 — Route command input submissions through the queue in App
    - `App.tsx`: 기존 `submitCommandLine`의 switch를 `runCommandLine(line)`(`passthrough`면 `sendEcho(line)`)으로 바꾸고, `const submitCommandLine = useCommandQueue({ aliases: snapshot.aliases, active, run: runCommandLine })`. `active`는 `snapshot.status === 'ready'`이고 `phase`가 `entered`·`resumed`일 때 참. `SayInput`·`ActionBar`·`RoomPanel` 경로는 바꾸지 않는다.
  - [x] T8.5 — Add App tests for alias expansion from the command input
    - 새 `App.aliases.test.tsx`(`appHarness.testutil.ts`, `vi.useFakeTimers` + `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`): `alias:table{sync, entries:[{ㅂ, '$1 버려;$2 버려'}]}` 수신 뒤 `사과 배 ㅂ` 입력 → 즉시 `item:drop{target:'사과'}` 한 프레임, 100ms 뒤 `item:drop{target:'배'}`. `ㅈ` = `$* 잡담`일 때 `Hello World ㅈ` → `interpretCommandLine('Hello World 잡담')`이 만드는 명령과 같은 프레임 하나(채팅 원문 머리 D20). 줄임말 없는 `사과 버려`는 지금과 같은 한 프레임. 펼치는 중 소켓 `onclose` → 이후 타이머를 진행해도 프레임 없음. 말하기 입력란 송신은 대기열을 거치지 않는다(조각 대기 중에도 즉시 송신).
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T8.1·T8.2·T8.5의 새 케이스가 통과한다
  - [x] 기존 App·입력 테스트 회귀 없음 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다(`App.commandLine.test.tsx`·`App.door.test.tsx` 등이 동기 즉시 처리로 그대로 통과한다)
  - [x] `grep -nE "ALIAS_SEGMENT_INTERVAL_MS = 100" packages/client/src/commandLine/commandQueue.ts`가 1줄이다
  - [x] 순수 모듈 — `grep -nE "from 'react'|setTimeout" packages/client/src/commandLine/commandQueue.ts`가 exit 1이고 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 줄 수 기준 `App.tsx` ≤ B + 25, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`SayInput.tsx`·`ActionBar.tsx`·`RoomPanel.tsx`·`env.ts`·`messageRateLimiter.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 705dba42ba24a46806f7c9287e5d2817df4b22e2
- **Commit**: `feat(client): 입력란 줄을 줄임말로 펼쳐 차례로 실행한다`
  ```
  입력란 줄의 동사가 줄임말이면 펼친 조각을 첫 조각은 바로, 다음부터
  100ms 간격으로 기존 입력 해석에 넘긴다. 펼친 조각은 다시 펼치지
  않고, 그동안 친 줄은 뒤에서 기다렸다가 차례가 오면 줄임말 검사부터
  받는다. 연결이나 세션 단계가 바뀌면 남은 줄을 버린다.

  Refs #206
  ```

### [ ] Story 9: 기준 문서 갱신
- **Type**: config
- **Goal**: 새 기준 문서 `docs/specs/command-aliases.md`가 줄임말 판정·저장·와이어·치환·실행 간격과 이 토픽의 결정·OQ 결정·알려진 차이를 담고, 관련 기준 문서와 용어집이 구현에 맞는다(스펙 §7).
- **Tasks**:
  - [ ] T9.1 — Write docs/specs/command-aliases.md as the alias reference document
    - 절: 개요(#206 하위 항목, 칭호·`!` 반복 범위 밖), 정의·목록·삭제 판정 표(원본 줄 번호·문구, 클라이언트·서버 분담 D6, OQ8 로컬 거부 확장, OQ9 `#` 경계), 저장(`aliases` 선택 필드, write-behind, 스냅샷 2단 복사, **되돌림 절차** — 되돌린 빌드를 배포하기 전에 `db.characters.updateMany({ aliases: { $exists: true } }, { $unset: { aliases: '' } })`로 필드를 지운다(OQ6)), 와이어(명령 3종·`alias:table`, `PROTOCOL_VERSION` 값과 D5 재번호 규칙), 치환·분할 규칙 표, 실행(대기열·100ms·OQ10·비우기 조건·행동 막대 등 제외), 감정표현·채팅과의 순서(D13), 진입 동기화(D3·OQ1), 결정 표(유효한 D1~D20과 이 계획의 OQ 결정 이전), 원본과의 알려진 차이(즉시 파일 쓰기 대신 write-behind, 빈 조각 미송신, ASCII 대문자 동사 소문자화(OQ4), `숫자` 접두·여분 공백 시 70바이트 판정이 최대 4바이트 너그러움, `$` 숫자열 오버플로 미재현, 첫 조각 즉시 실행, 펼친 줄 줄바꿈 미출력, `줄`·`줄임말` 가림 허용과 접두 `줄임`으로 우회 가능(OQ3)).
  - [ ] T9.2 — Record the protocol bump and alias wire in transport-protocol.md
    - `PROTOCOL_VERSION` 줄을 새 값으로, "직전 bump" 문단을 이 토픽으로 바꾸고 기존 문단은 "그 전 bump"로, `줄임말`·`줄` passthrough 문장(develop `4b4318f7` 기준 `:209`)을 해석 경로와 `command-aliases.md` 링크로, 결정 표의 하위 토픽 행(`:872`)에 이 토픽에서 이식했다는 한 줄. 변경 전·후 줄 수를 보고서에 적는다.
  - [ ] T9.3 — Update items-equipment, persistence, save-policy, ws-rate-limit docs
    - `items-equipment.md`: "원본과 다른 점"(`:576`)의 `alias_cmd` 문장을 `command-aliases.md` 링크로, "표시 경로"(`:578`)에 입력란 제출이 명령 대기열을 거친다는 한 문장.
    - `persistence.md`: `aliases` 필드 항목. `save-policy.md`: 스냅샷 복사 목록에 `aliases`(배열 + 엔트리) 한 항목.
    - `ws-rate-limit.md`: 클라이언트 줄임말 조각 간격 100ms가 기본 리필률(초당 10)과 같고, `WS_MSG_RATE_REFILL_PER_SEC`를 10 아래로 낮추면 긴 줄임말의 뒤 조각이 폐기될 수 있다는 한 문단(OQ2).
  - [ ] T9.4 — Add the alias term to the glossary
    - `docs/glossary.md`: 줄임말(원본 `ply_aliases`·`alias_cmd`, 동사 `줄임말`·`줄`, 와이어 `alias:*`, 조각·인자 치환) 항목.
- **Completion Criteria**:
  - [ ] `test -f docs/specs/command-aliases.md`가 exit 0이고 `grep -cE "alias:(list|define|delete|table)" docs/specs/command-aliases.md`가 4 이상이다
  - [ ] `grep -nE '\$unset' docs/specs/command-aliases.md`와 `grep -nE "OQ10" docs/specs/command-aliases.md`가 각각 1줄 이상이다
  - [ ] `grep -oE "PROTOCOL_VERSION = [0-9]+" docs/specs/transport-protocol.md`의 숫자가 `packages/shared/src/protocol/version.ts`의 값과 같고, `grep -nE "command-aliases\.md" docs/specs/transport-protocol.md`가 1줄 이상이다
  - [ ] `grep -nE "줄임말.*passthrough" docs/specs/transport-protocol.md`가 exit 1이고 출력이 없다
  - [ ] `grep -nE "command-aliases\.md" docs/specs/items-equipment.md`가 1줄 이상이고, `grep -nE "aliases" docs/specs/persistence.md docs/specs/save-policy.md`가 파일마다 1줄 이상이다
  - [ ] `grep -nE "100ms" docs/specs/ws-rate-limit.md`와 `grep -nE "줄임말" docs/glossary.md`가 각각 1줄 이상이다
  - [ ] `wc -l docs/specs/transport-protocol.md`가 B + 12 이하다
  - [ ] `git diff --name-only HEAD`가 `docs/specs/` 아래 파일과 `docs/glossary.md`만 출력한다(코드 무변경). 직전 Story 진행 표시로 `docs/topics/command-aliases/implementation-plan.md`가 함께 나올 수 있으며 이는 허용한다
  - [ ] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Commit**: `docs(specs): 줄임말 기준 문서를 더하고 관련 문서를 갱신한다`
  ```
  줄임말 기준 문서에 정의·목록·삭제 판정과 원문 문구, 저장 필드와
  되돌림 절차, 와이어, 인자 치환·분할 규칙, 조각 실행 간격과 대기 줄
  순서, 원본과의 차이를 적는다. 프로토콜 문서에 올린 번호와 이력,
  링크를 더하고 아이템·저장·유량 문서와 용어집을 맞춘다.

  Refs #206
  ```

## 스펙 Open Questions 처리

| # | 결정 | 근거 |
|---|---|---|
| OQ1 진입 직후 명령 수락 | 수락된다. `session:entered`·`session:resumed`를 받자마자 보낸 `alias:list`는 `command` 상태로 라우터에 간다. 첫 `character:stats`로 옮기지 않는다. Story 4 T4.4가 실소켓으로 고정한다 | `fsm/sessionFsm.ts:106-123` `enterCommand`는 `enterWorld`(바인딩 등록, :111) → `place` → `session:*` emit → 진입 뷰 emit 뒤 `ConnectionState.command`를 돌려주고, `handleSessionFrame`(:420-427)이 같은 프레임 처리 안에서 전이를 확정한다. 셸은 연결별 프레임 큐(`plugin.ts` `ctx.frameTail`, :690)가 앞 프레임 완결 뒤에만 다음 프레임을 태우므로, 클라이언트가 `session:entered`를 받은 뒤 보낸 프레임은 전이 뒤에 처리되고 `plugin.ts:604`의 `ctx.state === command` 분기와 바인딩 가드(:617-625)를 통과한다. 재개도 같은 `enterCommand`를 쓴다. 응답은 큐 순서상 `character:stats` 뒤에 온다 |
| OQ2 간격과 유량 env | 고정 상수 `ALIAS_SEGMENT_INTERVAL_MS = 100`(client `commandQueue.ts`). `system:hello`에 리필률을 싣지 않는다. 리필률을 낮춘 운영의 폐기 가능성은 `ws-rate-limit.md`에 적는다 | `config/env.ts:94` `WS_MSG_RATE_REFILL_PER_SEC` 기본 10(버스트 20, :92). 100ms는 기본 리필률과 같아 버스트를 소모하지 않는다. hello 확장은 와이어·핸드셰이크 계약을 넓히는데 운영값을 바꾼 사례가 없다. `env.ts`·`messageRateLimiter.ts`는 무변경 목록에 둔다 |
| OQ3 `줄`·`줄임말` 가림 | 원본대로 허용한다(Story 7 T7.1이 이름 `줄` 일치를 고정) | 원본 `alias_cmd`가 `process_cmd`보다 먼저 완전 일치로 비교한다(`command1.c:469`). 두 이름을 모두 정의해도 접두 `줄임`(예: `공 줄임`)은 줄임말 이름과 완전 일치하지 않아 `resolveVerb` 접두 일치로 `ply_aliases`에 가므로 스스로 지울 수 있다 — 원본 `process_cmd` 접두 일치(`command1.c:602-607`)와 같다. 기준 문서에 우회 방법을 적는다 |
| OQ4 대문자 동사 | 차이를 받아들인다. 펼친 조각은 `interpretCommandLine`의 토크나이저가 소문자화한다(T7.1·T8.5) | `tokenizeCommandLine.ts:78`이 늘 ASCII 소문자화한다. 원본은 펼친 줄을 소문자화하지 않아(`io.c:773-778`) ASCII 대문자 동사가 명령표에 맞지 않는 결함이 있으나 재현 이득이 없다. 치환 값은 호출 줄 원문에서 와 대소문자가 산다 |
| OQ5 원본 데이터 | 마이그레이션 없음(스펙 기본값) | 저장소 `legacy/muhan/player/`에 `alias/`가 없고 포트는 플레이어 세이브를 가져오지 않는다 |
| OQ6 되돌림과 strictObject | 되돌리면 `aliases`가 저장된 캐릭터는 로드에 실패한다. 이 PR에 스크립트를 두지 않고, 기준 문서에 되돌림 절차(`$unset`)를 적는다(Story 9 T9.1) | `repo/characterRepository.ts:57-72`가 backfill 체인 뒤 `characterSchema.parse`(strict)로 검증하고, `repo/characterSchemas.ts:27-29`의 `characterPatchSchema`도 모르는 키를 거부한다. 모르는 키를 무시하는 로드 경로는 없다. `selfBuffs`·`trapPrepare` 등 앞선 선택 필드도 같은 처지이고 스크립트를 두지 않았다. `repo`·`save`는 무변경 목록에 둔다 |
| OQ7 동결 파일 목록 | develop `0fa47dc0` 기준 진행 중 병행 토픽은 social-actions-and-world-notices 하나다. 그 계획의 동결 목록에 `describeEvent.ts`·`oracleVerbTable.ts`가 있으나 착수 조건이 소셜 PR 병합 뒤라 그 동결은 끝난다. `EventLog.tsx`·`wsClient.ts`·`App.tsx`·`markCharacterDirty.ts`는 그 목록에 없다. Story 1 T1.1이 착수 시점에 다시 대조한다 | `muhan.worktrees/social-actions-and-world-notices/docs/topics/social-actions-and-world-notices/implementation-plan.md` "공통 지침"의 동결 diff 0 명령. 다른 worktree 계획 없음 |
| OQ8 로컬 거부 범위 | 정상 입력에서 `bad_payload`가 나지 않도록 `interpretAliasCommand`가 스키마 위반을 모두 로컬 거부한다. 정의: `~!`·이름 금지 문자 → `:197` "그 코드로는 줄임말로 설정할 수 없습니다.", 이름 > 14바이트 → `:201`, 본문 > 256자 → `:213`, 본문 금지 문자 → `:197`. 삭제: 이름 > 14바이트·이름 금지 문자 → `:191` "그 이름으로 설정된 줄임말이 없습니다.". 기준: T6.1 표(문구·순서)와 T6.2 property(모든 `command` 결과가 `clientCommandSchema` 통과, `reject`는 네 문구 중 하나) | 삭제 대상 이름은 서버 스키마가 14바이트·금지 문자 없음으로 저장하므로 그 밖의 이름은 서버에서도 "없습니다"가 된다(원본도 20바이트에서 자른 이름이 맞지 않아 같은 문구, `alias.c:181,191`). 금지 문자는 원본에 없는 포트 규칙이라 원문 문구 중 "그 코드로는"이 뜻이 가장 가깝다. `WsClient.send` 검증에 맡기면 `send-validation`만 기록되고 배너에 아무것도 보이지 않는다 |
| OQ9 `#` 구분자 정의 입력 | 동사 앞 원문에 공백이 없으면 본문은 첫 `#` 뒤(앞뒤 공백 제거)다. `ㄱ#때려 줄` → 이름 `ㄱ`, 본문 `때려`(T6.1) | 원본은 `strcpy(buf, strchr(cmnd->fullstr,' ')+1)`(`alias.c:217`)인데 `cut_command`(:211)가 마지막 공백을 지운 뒤라 공백이 없으면 `strchr`이 NULL이고 NULL+1을 읽는 미정의 동작이다. 토크나이저가 `#`를 구분자로 쓰므로(`tokenizeCommandLine.ts:84`) 이름 경계와 본문 경계가 같은 문자에서 나뉜다. 공백이 있는 줄은 원본 규칙(첫 공백) 그대로다 |
| OQ10 대기 사용자 줄의 실행 시점 | 마지막 조각 실행 뒤 100ms(한 간격)에 실행한다. 대기열이 빈 뒤에 친 줄은 즉시 실행한다. 기준: T8.2 — 조각 t=0·100·200, t=50에 친 줄 t=300, t=250에 친 줄 t=250 | 원본 `handle_commands`(`io.c:771-781`)는 대기열 칸마다 `continue`로 입력 읽기를 건너뛰고, 대기열이 빈 다음 루프 바퀴에서야 사용자 입력을 읽는다. 마지막 조각 직후 바로 보내면 펼친 조각과 같은 간격 규칙이 깨져 유량 계산이 달라진다 |

## 스펙과 다르게(또는 더 구체적으로) 정한 점

| 항목 | 스펙 | 계획 | 이유 |
|---|---|---|---|
| 1. 서버 핸들러 형태 | §3.1 "세 명령 핸들러" | 팩토리 하나 `createAliasHandler`가 `type`으로 세 갈래를 나누고 같은 인스턴스를 세 type에 등록한다 | `router.ts` import를 한 줄로 유지한다(이름 셋이면 prettier가 5줄로 편다). 채팅 핸들러가 두 type을 공유하는 선례가 있다 |
| 2. `interpretAliasCommand` 인자 | §3.3 `interpretAliasCommand(parsed, line)` | `interpretAliasCommand(parsed, chatHeadOf(line))` — 동사 앞 원문(trim 뒤)을 받는다 | 본문 추출(D8 "원문 줄(앞뒤 공백 제거)의 마지막 공백 앞부분")이 채팅 원문 머리와 같은 경계다. 분리 기준을 한 함수에 둔다 |
| 3. 인자 머리 함수 | §3.4 2 | `expandAlias`는 `chatHeadOf`를 쓰지 않고 `aliasArgHead`(줄을 먼저 trim하지 않음)를 쓴다 | 말하기 줄 `안녕 하세요 `의 `$*`가 원본 `cut_command`처럼 `안녕 하세요`가 되려면 끝 공백을 마지막 공백으로 봐야 한다. `chatHeadOf`는 먼저 trim해 `안녕`만 남긴다 |
| 4. 대기열 타이머 위치 | §3.1 `App.tsx` 타이머 effect | 새 훅 `commandLine/useCommandQueue.ts`에 두고 `App.tsx`는 훅 호출만 한다 | 가짜 시계 테스트를 `renderHook`으로 App 없이 하고, `App.tsx` 증가를 줄인다 |
| 5. 원문 문구 위치 | 언급 없음 | shared `ALIAS_TEXT`(aliasCommands.ts)에 11개를 두고 서버 거부·클라이언트 로컬 거부·표시가 함께 쓴다 | 같은 문구(`:191`·`:197`·`:213`)를 서버와 클라이언트가 모두 낸다. 테스트는 각 패키지에서 리터럴로 대조한다 |
| 6. 바이트 폭 노출 | §3.1 `naming/legacyByteWidth.ts` | 같은 파일에 `truncateLegacyBytes`도 두고, `protocol/index.ts`가 재노출한다(export 블록 3개, `characterLabels` 선례) | 클라이언트는 `shared/protocol` 경로로만 값을 import하고 서버는 루트 `shared`(protocol 재노출)를 쓴다 |
| 7. 저장 엔트리 검증 | §3.7 `z.strictObject({ name, body })` | 캐릭터 스키마가 와이어의 `aliasEntrySchema`(이름 14바이트·금지 문자, 본문 256자·금지 문자)를 그대로 쓴다 | 핸들러는 검증된 값만 저장하므로 같은 규칙이 저장 단계 위생(D18)을 겸한다 |
| 8. 70바이트 판정 차이 | D6 `폭(name) + 1 + 폭(body) > 70` | 그대로 두고 차이를 기준 문서에 적는다 | 원본은 `cut_command(fullstr)` = 동사 앞 원문 전체 길이로 잰다(`alias.c:211-212`). `숫자` 접두(4바이트)를 뗀 이름이나 이름·본문 사이 여분 공백이 있으면 포트가 최대 4바이트(공백은 그만큼) 너그럽다. 와이어에 원문 길이를 싣지 않는 D4를 지킨다 |
| 9. 로컬 거부 확장 | §3.3 `~!`·14바이트·256자 | OQ8 결정대로 금지 문자(정의 `:197`)·삭제 이름(`:191`)도 로컬 거부한다 | OQ8 근거 |
| 10. `$` 숫자열 | §3.4 3 "1~16이면 그 단어, 그 밖 숫자면 버림" | 숫자열을 값으로 읽어(`$007` → 7) 16을 넘으면 길이와 무관하게 버린다 | 원본 `num = num*10 + …`(`alias.c:304-307`)은 값으로 읽고, 긴 숫자열의 `int` 오버플로는 미정의 동작이라 재현하지 않는다 |
| 11. 조각 0개 줄임말 | 언급 없음 | 일치했지만 조각이 없으면(본문이 `;`뿐 등) 사용자 줄만 소비하고 아무것도 보내지 않는다 | 원본도 `alias_buf_num`이 0이라 실행할 명령이 없고 `process_cmd`도 부르지 않는다(`alias.c:113,126`) |
| 12. `alias:table` 오류 해제 | 언급 없음 | `CLEARS_TRANSIENT_ERROR['alias:table'] = true` | 목록·설정·삭제·동기화 모두 본인 요청의 성공 응답이다(`character:options` 선례) |
| 13. 와이어 Story 분리 | §1.3 한 PR | 스키마 데이터(Story 1, 번호 그대로)와 union 등록(Story 2, 번호 +1)을 나눈다 | 등록 Story의 hunk를 union·버전·망라 표로 한정해 공유 파일 병합 충돌 범위를 줄인다. 번호는 PR에서 한 번만 오른다 |
| 14. 기존 테스트 변경 범위 | §3.10 `markCharacterDirty.test.ts`와 망라 표 | Story 2(버전 단언·망라 표 테스트 2개), Story 3(`EXPECTED_KEYS` 한 줄), Story 6(`interpretCommandLine.test.ts`의 `줄임말` passthrough 3행·주석 삭제)만 허용 목록으로 둔다 | `interpretCommandLine.test.ts:21-24`가 `줄임말`·`줄`·`ls 줄임말`을 passthrough로 고정하고 있어 해석을 열면 반드시 바뀐다. 기존 `wsClient*.test.ts`·`App*.test.tsx`는 진입 sync 프레임에도 통과함을 확인했다(`toContainEqual`·`send.mockClear()`·타입 필터 단언) |
