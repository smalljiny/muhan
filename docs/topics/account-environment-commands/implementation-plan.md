# Implementation Plan: account-environment-commands

## Overview

이슈 #206 "명령 어휘 이식"의 계정·환경 줄 중 `끝`·`저장`·`설정`·`해제`·`암호`·`목매달기`를 라이브 세션에 연결한다(`줄임말`·`줄`은 하위 토픽 `command-aliases`로 분리, D15). 계획은 (1) 상한에 가까운 와이어·표시 파일에서 옵션 스키마와 표시를 계정 모듈로 먼저 옮기고(D13), (2) 패거리귀환 상태(`familyRecall`)와 귀환 목적지 분기를 넣고(D7·D8), (3) 프로토콜을 46으로 올리며 설정·해제 서버 분기를 넓히고(D6·D9·D10·D12), (4) `끝`의 전투 직후 게이트와 서버 주도 종결(D1~D3), (5) `저장`의 라이브 문서 재마킹(D4)을 서버에 연결한 뒤, (6) 클라이언트 표시와 (7) 입력 해석(D11·D16)을 더하고, (8) 기준 문서를 고친다. `liveWorldWiring.ts`·`sessionFsm.ts`·`assembleDeathSeams.ts`·`save/*`는 바꾸지 않는다(D14).

Story 순서의 근거: 클라이언트 분류표(`errorLifetime.ts`·`combatLogFilter.ts`)와 해제 문구 맵이 `Record<ServerEvent['type'] | 옵션 키, …>`라 이벤트·옵션 키가 늘면 같은 커밋에서 채워야 컴파일된다. 서버 `options.ts`도 `assertNeverOption`과 `character:options` 필드 때문에 와이어와 같은 커밋에서 바뀌어야 한다. 그래서 와이어 확장은 Story 3 하나에 모으고(버전 46도 여기서 한 번만 올린다), 끝·저장 서버 핸들러, 클라이언트 표시·입력은 그 뒤에 둔다. 패거리귀환 상태(Story 2)는 와이어와 무관해 Story 1 바로 뒤에 둔다.

## Spec Reference
> Based on: `docs/topics/account-environment-commands/spec.md`

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: shared를 바꾼 Story에서 server·client 테스트·타입 검사 전에 `pnpm --filter shared build`를 실행한다(bare `shared` import는 `packages/shared/dist`를 쓴다).
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <file>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인해 손대지 않은 영역의 hunk가 있으면 되돌린다.
- **입력 예시는 SOV**: 토크나이저(`tokenizeCommandLine.ts`)는 마지막 단어를 동사로 본다. `interpretCommandLine`을 거치는 테스트는 `도망수치 30 설정`·`패거리귀환 해제`·`아무거나 끝` 순서로 쓴다.
- **동결 파일 diff 0** (D14, 스펙 §3.8): 각 Story 커밋 전 다음 명령이 exit 0, 출력 없음이어야 한다.
  ```bash
  git diff --exit-code --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/liveSessionLifecycleAdapter.ts packages/server/src/ws/resolveDisconnect.ts packages/server/src/save packages/server/src/world/tryMove.ts packages/server/src/world/presence.ts packages/client/src/components/OptionsForm.tsx legacy/muhan data/world packages/port
  ```
- **상한 근접 파일 줄 수** (스펙 §3.9): 각 Story 커밋 전 `wc -l packages/shared/src/protocol/events.ts packages/shared/src/protocol/commands.ts packages/client/src/components/describeEvent.ts packages/server/src/ws/plugin.ts`의 값이 각각 743 이하, 707 이하, 718 이하, 750 이하다. Story 1 뒤부터는 앞의 세 파일이 Story 1 직후 값보다 3줄 넘게 늘지 않는다(각 Story 보고서에 네 값을 적는다). 새 파일은 각각 400줄 미만이다.
- **커밋 메시지**: 본문 끝에 `Refs #206`을 둔다(`Closes` 금지 — #206은 에픽이다).

## Story List

### [x] Story 1: 옵션 와이어·표시를 계정 모듈로 분리
- **Type**: refactor
- **Goal**: `optionKeySchema`·옵션 명령 두 개·옵션 이벤트 두 개·클라이언트 옵션 표시를 `accountCommands.ts`·`accountEvents.ts`·`describeAccountEvent.ts`로 옮겨 상한 근접 파일 세 개를 줄인다. 와이어·동작은 바뀌지 않는다(D13, 프로토콜 45 유지).
- **Tasks**:
  - [x] T1.1 — Create protocol/accountCommands.ts with option key and option command schemas
    - `commands.ts:22-26`(`optionKeySchema`와 주석), `:77-79`(`INT32_MIN`·`INT32_MAX` — `grep -n 'INT32_M' packages/shared/src/protocol/commands.ts`로 setOption 외 사용처가 없음을 확인한 뒤 옮긴다. 있으면 상수는 남기고 새 파일에서 따로 둔다), `:680-695`(setOption·clearOption variant와 주석)를 옮긴다.
    - 새 파일은 `zod`만 import한다(`commands.ts`를 import하지 않아 순환이 없다). export 이름: `optionKeySchema`, `setOptionCommandSchema`, `clearOptionCommandSchema`. 머리말 주석은 `movementCommands.ts` 형식(스펙·결정 근거, 등록 방식)을 따른다.
    - `commands.ts`는 세 이름을 import하고 `export { optionKeySchema } from './accountCommands.js'`로 재노출하며, union에는 `setOptionCommandSchema`·`clearOptionCommandSchema` 이름만 나열한다(`bankCommandSchema` 선례). `doorActionSchema` 주석의 "optionKeySchema 선례" 문구는 그대로 둔다.
  - [x] T1.2 — Create protocol/accountEvents.ts with option list and cleared event schemas
    - `events.ts:706-718`의 두 variant와 주석을 `characterOptionsEventSchema`·`characterOptionClearedEventSchema`로 옮긴다. `accountEvents.ts`는 `./accountCommands.js`에서 `optionKeySchema`를 import한다.
    - `events.ts:10`의 `import { optionKeySchema } from './commands.js'`를 지우고, union에는 두 이름만 나열한다(`movementEvents` 선례).
  - [x] T1.3 — Export the moved schemas from protocol/index.ts
    - `movementCommands`·`movementEvents` export 블록 옆에 두 블록을 더한다. `index.test.ts`에 새 이름 4개 `toBeDefined` 단언을 더한다.
  - [x] T1.4 — Move option rendering to components/describeAccountEvent.ts and delegate
    - `describeEvent.ts:140-145`(머리말 주석), `:189-190`(타입), `:213-215`(`OPTION_CLEARED_TEXT`), `describeCharacterOptions` 함수를 옮긴다. 새 함수 `describeAccountEvent(event: ServerEvent): string | undefined`(`describeBankEvent` 선례).
    - `describeEvent`의 `character:options`·`character:optionCleared` 두 if를 `const accountText = describeAccountEvent(event); if (accountText !== undefined) return accountText` 한 묶음으로 바꾸고, 머리말에 "계정 명령 결과·설정 목록 문구는 describeAccountEvent.ts가 맡는다" 한 줄을 남긴다.
  - [x] T1.5 — Run existing option tests unchanged and verify line counts
    - `commands.options.test.ts`·`events.options.test.ts`·`describeEvent.options.test.ts`·`App.options.test.tsx`·`EventLog.test.tsx`를 고치지 않고 통과시킨다(동작 보존 증명).
- **Completion Criteria**:
  - [x] `grep -n "z.literal('character:setOption')" packages/shared/src/protocol/commands.ts`가 exit 1·출력 없음이고, 같은 패턴이 `packages/shared/src/protocol/accountCommands.ts`에서 1줄 나온다
  - [x] `grep -n "z.literal('character:options')" packages/shared/src/protocol/events.ts`가 exit 1·출력 없음이고, 같은 패턴이 `packages/shared/src/protocol/accountEvents.ts`에서 1줄 나온다
  - [x] `grep -n 'PROTOCOL_VERSION = 45' packages/shared/src/protocol/version.ts`가 1줄을 출력한다(와이어 무변경)
  - [x] 기존 옵션 테스트 무변경 — `git diff --exit-code --name-only HEAD -- packages/shared/src/protocol/commands.options.test.ts packages/shared/src/protocol/events.options.test.ts packages/client/src/components/describeEvent.options.test.ts packages/client/src/App.options.test.tsx packages/client/src/components/EventLog.test.tsx`가 exit 0·출력 없음이고 이 파일들이 모두 통과한다
  - [x] `wc -l`로 `events.ts` < 743, `commands.ts` < 707, `describeEvent.ts` < 718(엄격히 감소), 세 값을 Story 보고서에 적는다
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter client type-check`가 exit 0
  - [x] `pnpm --filter shared lint`·`pnpm --filter client lint`가 exit 0
  - [x] `pnpm --filter shared test`·`pnpm --filter server test`·`pnpm --filter client test`가 exit 0
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0·출력 없음
  - [x] `git diff -U0`으로 `commands.ts`·`events.ts`·`describeEvent.ts`의 hunk가 이동한 블록 삭제·import·union 이름·위임 줄뿐이다(전체 포맷 변경 없음)
- **Done**: 0faae61f16485c358da5c2051d23f3a92daf6ef3
- **Commit**: `refactor(shared): 설정·해제 와이어와 표시를 계정 모듈로 옮긴다`
  ```
  commands.ts·events.ts·describeEvent.ts가 800줄 상한에 가까워 옵션 키,
  설정·해제 명령, 설정 목록·해제 결과 이벤트와 그 표시를 accountCommands.ts·
  accountEvents.ts·describeAccountEvent.ts로 옮긴다. 원래 파일에는 union
  등록과 재노출만 남는다. 와이어와 동작은 그대로다(프로토콜 45).

  Refs #206
  ```

### [x] Story 2: 패거리귀환 상태와 귀환 목적지 분기
- **Type**: tdd
- **Goal**: 캐릭터 문서에 optional `familyRecall`을 두고, 귀환이 `familyRecall`이면 `3300 + (family?.id ?? 0)`으로 가게 한다. "이미 광장" 판정이 먼저이고, 미해석 목적지는 상태 변화 전 `error{internal}`이다(D7·D8, OQ2·OQ5).
- **Tasks**:
  - [x] T2.1 — Write failing tests for familyRecall schema, updater, snapshot, recall target
    - `shared/src/schema/character.test.ts`: `familyRecall` true·false·키 부재 통과, `'yes'`·`1` 거부. `server/src/repo/characterSchemas.test.ts`: patch `{ familyRecall: false }` 통과, 문자열·숫자 거부(기존 `dmInvisible` it.each에 행 추가).
    - `server/src/character/personalityFlags.test.ts`: `setFamilyRecall(c, true)`가 새 객체를 돌려주고 원본 불변, `setFamilyRecall(c, false)`가 키를 `false`로 남긴다(삭제하지 않는다).
    - `server/src/world/markCharacterDirty.test.ts`: 스냅샷이 `familyRecall: false`·`true`를 싣고 키 부재면 키를 만들지 않는다(코드 변경 없이 rest spread로 통과해야 한다).
    - `server/src/world/recall.test.ts`: `recallDestination` — `{familyRecall: true, family: {id: 3}}` → 3303, `{familyRecall: true, family: null}` → 3300, `{familyRecall: false, family: {id: 3}}`·키 부재 → 1001. `judgeRecall`은 바뀌지 않음을 고정한다(1001에서 패거리귀환이 켜져 있어도 `atPlaza`).
  - [x] T2.2 — Add familyRecall to characterSchema and setFamilyRecall to personalityFlags
    - `schema/character.ts`의 `family` 아래: `// PFRTUN(58) 패거리 귀환 — 키 부재 = 꺼짐, 끄기는 false 대입(D7). 귀환 목적지만 읽는다.` + `familyRecall: z.boolean().optional()`. `schemaVersion`을 올리지 않고 backfill하지 않는다.
    - `character/personalityFlags.ts`: `setFamilyRecall(c: Character, on: boolean): Character` → `{ ...c, familyRecall: on }`. JSDoc: 호출처는 설정·해제 핸들러, 켜기 자격(`family != null`)은 호출자 책임, 패거리 탈퇴·해체 때 끄지 않는다(원본 player.c:72-76).
    - `character/flags.ts`(`composeCharacterFlags`)에는 PFRTUN을 넣지 않는다(스펙 §3.7).
  - [x] T2.3 — Add recallDestination to world/recall.ts
    - `export const FAMILY_RECALL_BASE_ROOM = 3300`, `export function recallDestination(c: Pick<Character, 'familyRecall' | 'family'>): number`. 머리말의 "목적지는 항상 1001이다 … 이식하지 않는다(D2)" 문단을 원본 `command1.c:811-814` 분기와 이 토픽 D8로 바꾼다.
  - [x] T2.4 — Resolve the recall destination through recallDestination in the handler
    - `ws/handlers/recall.ts` (3)단계: `const destination = deps.tryMoveDeps.resolveRoom(recallDestination(character))`, undefined면 박탈 전에 `error{internal}`(문구 상수 이름을 `DESTINATION_MISSING`으로 바꾸고 문구는 그대로). (8)단계 `currentRoom: destination.roomId`, (9)단계 `world:room`은 `destination` 투영. `relocateOccupant`·관찰 통지 인자도 `destination`. 머리 주석 단계 설명을 고친다.
    - `ws/handlers/recall.test.ts` 추가: family 3 + 패거리귀환 → `world:room.roomId === 3303`, `markCharacterDirty` 문서 `currentRoom: 3303`; 목적지 미해석(family 16 → 3316을 fixture에 두지 않음, 레벨 21) → `error{internal}`, mp·문서·점유 불변, 마킹 0회; 같은 방 귀환(OQ2) — 3301에 있는 family 1 + 패거리귀환 캐릭터가 귀환하면 `world:recalled` 뒤 3301 점유가 유지되고, 관찰자에게 `vanished`·`appeared`와 presence `exited`·`entered`가 가며, `onRoomLeft`·`onRoomEntered`가 각 1회 그 순서로 불린다.
  - [x] T2.5 — Pin real family rooms in the recall live-world integration test
    - `ws/recallLiveWorld.integration.test.ts` "데이터 전제"에 `loadWorldGraph()`가 3300~3315를 모두 갖고 3316이 없음을 고정한다.
    - fixture `family: { id: 1 }, familyRecall: true` 캐릭터가 1002에서 귀환하면 응답 `world:room.roomId === 3301`이고 라이브 엔트리 `currentRoom === 3301`이다.
- **Completion Criteria**:
  - [x] T2.1 테스트를 구현 전에 실행해 실패(RED)를 확인했다 — 구현 뒤 `pnpm --filter shared exec vitest run src/schema/character.test.ts`와 `pnpm --filter server exec vitest run src/character/personalityFlags.test.ts src/world/markCharacterDirty.test.ts src/world/recall.test.ts src/ws/handlers/recall.test.ts src/ws/recallLiveWorld.integration.test.ts src/repo/characterSchemas.test.ts`가 exit 0
  - [x] `markCharacterDirty.ts`·`flags.ts` 무변경 — `git diff --exit-code --name-only HEAD -- packages/server/src/world/markCharacterDirty.ts packages/server/src/character/flags.ts`가 exit 0·출력 없음
  - [x] `grep -n 'export function recallDestination' packages/server/src/world/recall.ts`가 1줄, `grep -n 'RECALL_ROOM_ID)' packages/server/src/ws/handlers/recall.ts`가 exit 1·출력 없음(목적지를 상수로 해석하지 않는다)
  - [x] `grep -n 'PROTOCOL_VERSION = 45' packages/shared/src/protocol/version.ts`가 1줄(와이어 무변경)
  - [x] `pnpm --filter shared build` 뒤 shared·server type-check와 lint가 exit 0, `pnpm --filter shared test`·`pnpm --filter server test`가 exit 0
  - [x] 공통 지침의 동결 파일 diff 0 명령과 줄 수 기준을 만족한다
- **Done**: a94a81f60fae459322a69ad776e37752831c423d
- **Commit**: `feat(server): 패거리귀환이 켜진 캐릭터의 귀환을 패거리 방으로 보낸다`
  ```
  캐릭터 문서에 optional familyRecall(원본 PFRTUN)을 두고 귀환 목적지를
  familyRecall이면 3300 + 패거리 번호, 아니면 광장 1001로 정한다. "이미 광장"
  판정이 목적지 계산보다 먼저이고, 목적지 방을 못 찾으면 상태를 바꾸기 전에
  내부 오류로 막는다. 이미 자기 패거리 방이면 원본처럼 같은 방에 다시 들어간다.

  Refs #206
  ```

### [x] Story 3: 프로토콜 46 계정 와이어와 설정·해제 서버 분기
- **Type**: tdd
- **Goal**: 명령 `session:quit`·`character:save`, 이벤트 `session:farewell`·`character:saved`·`character:optionSet`을 더하고, 옵션 키를 `wimpy`·`familyRecall`·`manualAttack`으로 늘리고 `setOption.option`을 생략 가능하게 하며 `character:options`에 `familyRecall`을 더해 `PROTOCOL_VERSION`을 46으로 올린다. 서버 설정·해제 핸들러가 무인자 목록·패거리귀환·수동공격 분기를 원본대로 처리한다(D6·D7·D9·D10·D12).
- **Tasks**:
  - [x] T3.1 — Write failing shared contract tests for the v46 account schemas
    - `commands.options.test.ts`: `optionKeySchema` 3키 통과·`'color'` 거부; setOption `{type}`·`{type, id}` 통과(기존 "option이 없으면 거부한다" 케이스를 D6 근거와 함께 "목록 요청으로 통과한다"로 바꾼다), `{type, value: 3}`·`{option: 'familyRecall', value: 1}`·`{option: 'manualAttack', value: 1}` 거부(refine), wimpy+value 기존 범위 케이스 유지; clearOption 3키 통과·option 생략 거부.
    - 새 `commands.account.test.ts`: `session:quit`·`character:save`가 `{type}`·`{type, id}` 통과, 다른 필드(`{type, reason: 'x'}`) 거부(strict).
    - `events.options.test.ts`: `character:options`에 `familyRecall` boolean 필수(누락·문자열 거부), `character:optionCleared` 3키. 새 `events.account.test.ts`: `session:farewell`·`character:saved` strict·`correlationId` 거부; `character:optionSet` — `{familyRecall, set}`·`{familyRecall, notInFamily}`·`{manualAttack, set}` 통과, `{manualAttack, notInFamily}`·`{wimpy, set}` 거부.
    - `version.test.ts`·`index.test.ts`의 버전 단언을 46으로, 새 스키마 이름 `toBeDefined`.
  - [x] T3.2 — Extend account schemas, register them, and bump PROTOCOL_VERSION to 46
    - `accountCommands.ts`: `optionKeySchema = z.enum(['wimpy', 'familyRecall', 'manualAttack'])`; setOption `option: optionKeySchema.optional()` + `.refine((c) => c.value === undefined || c.option === 'wimpy', { path: ['value'], message })`(판별 union 안 refine 선례 `item:drink`); `quitCommandSchema`(`session:quit`)·`saveCommandSchema`(`character:save`) strict, `id` 선택.
    - `accountEvents.ts`: `sessionFarewellEventSchema`, `characterSavedEventSchema`, `characterOptionSetEventSchema`(`option: z.enum(['familyRecall', 'manualAttack'])`, `outcome: z.enum(['set', 'notInFamily'])`, refine `outcome !== 'notInFamily' || option === 'familyRecall'`), `character:options`에 `familyRecall: z.boolean()`.
    - `commands.ts`·`events.ts` union에 이름만 등록, `index.ts` export, `version.ts` 46(주석에 이 토픽 사유). 머리말 주석에 D12 재번호 규칙(병합 직전 develop + 1, 나중에 병합하는 쪽이 고친다)을 적는다.
  - [x] T3.3 — Write failing handler tests for list, familyRecall, and manualAttack branches
    - `ws/handlers/options.test.ts` 추가: option 생략 → `register`·마킹 0회, `[character:options{wimpy, familyRecall}]`; 패거리귀환 설정 + `family: {id: 2}` → register·마킹 각 1회, 문서 `familyRecall: true`, `[optionSet{familyRecall, set}, options{familyRecall: true}]`(순서 고정); `family: null` → 확정 0회, `[optionSet{familyRecall, notInFamily}, options]`; `family: null`·`familyRecall: true`(해체 잔존, D7) → notInFamily이고 목록 `familyRecall: true`; 수동공격 설정 → 확정 0회, `[optionSet{manualAttack, set}, options]`; 수동공격 해제 → 확정 0회, `[optionCleared{manualAttack}]`; 패거리귀환 해제 → 키 부재·`false`·`true` 세 경우 모두 확정 1회, 문서 `familyRecall: false`, `[optionCleared{familyRecall}]`; 기존 도망수치 케이스의 `character:options`에 `familyRecall` 반영.
  - [x] T3.4 — Implement option branches in ws/handlers/options.ts
    - `optionsEvent(c)` 헬퍼: `{ type: 'character:options', wimpy: c.wimpy?.threshold ?? null, familyRecall: c.familyRecall === true }`. setOption switch에 `undefined`(목록)·`familyRecall`(`family != null`이면 `setFamilyRecall(c, true)` + `commit`)·`manualAttack`(확정 없음) case, clearOption switch에 `familyRecall`(`setFamilyRecall(c, false)` + `commit`)·`manualAttack`(확정 없음) case. `assertNeverOption` 망라 검사 유지.
    - `OptionsHandlerDeps`는 그대로다(패거리 번호는 라이브 문서에서 읽는다). 머리 주석 "출력 범위(D8)" 문단을 이 토픽의 D6·D7·D9·D10으로 고친다.
  - [x] T3.5 — Update live-world option tests and add the set-then-recall scenario
    - `ws/liveWorldWiring.options.test.ts`의 `character:options` 기대값에 `familyRecall`을 더한다(파일명이 같을 뿐 `liveWorldWiring.ts`는 바꾸지 않는다).
    - `ws/recallLiveWorld.integration.test.ts`: fixture `family: { id: 1 }` 캐릭터가 `{type: 'character:setOption', option: 'familyRecall'}` 뒤 `world:recall` → `world:room.roomId === 3301`(스펙 §3.10 실데이터 시나리오).
  - [x] T3.6 — Classify new events in client tables, widen OptionKey, and add cleared texts
    - `transport/errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `session:farewell`·`character:saved`·`character:optionSet` → `true`(본인 조작 결과). `components/combatLogFilter.ts`: 셋 다 `false`. 두 테스트의 열거·fixture를 갱신한다.
    - `transport/wsClient.ts:40`: `export type OptionKey = NonNullable<Extract<ClientCommand, { type: 'character:setOption' }>['option']>`(option이 optional이 되어 `undefined`가 섞이지 않게 한다). 메서드는 더하지 않는다.
    - `components/describeAccountEvent.ts` `OPTION_CLEARED_TEXT`에 `familyRecall: '광장으로 귀환합니다.'`, `manualAttack: '이제부터 자동으로 공격합니다.'`(원본 c5:1057-1060·1049-1052). `describeEvent.options.test.ts`에 두 문구 단언.
    - 기존 클라이언트 fixture `{ type: 'character:options', wimpy: … }`에 `familyRecall: false`를 더한다(`App.options.test.tsx:69`, `EventLog.test.tsx:203`, `combatLogFilter.test.ts:392`, `describeEvent.options.test.ts` 3곳 — 새 스키마는 `familyRecall` 누락 프레임을 거부한다).
- **Completion Criteria**:
  - [x] T3.1·T3.3 테스트를 구현 전에 실행해 실패(RED)를 확인했다 — 구현 뒤 `pnpm --filter shared exec vitest run src/protocol`과 `pnpm --filter server exec vitest run src/ws/handlers/options.test.ts src/ws/liveWorldWiring.options.test.ts src/ws/recallLiveWorld.integration.test.ts`가 exit 0
  - [x] `grep -n 'PROTOCOL_VERSION = 46' packages/shared/src/protocol/version.ts`가 1줄
  - [x] 낡은 fixture 없음 — `grep -rnE "type: 'character:options', wimpy: [^,}]+ \}" packages --include='*.ts' --include='*.tsx'`가 exit 1·출력 없음
  - [x] `grep -n 'NonNullable' packages/client/src/transport/wsClient.ts`가 `OptionKey` 줄을 출력한다
  - [x] `session:quit`·`character:save`는 아직 라우터에 등록되지 않았다 — `grep -n "'session:quit'\|'character:save'" packages/server/src/ws/router.ts`가 exit 1·출력 없음(핸들러는 Story 4·5)
  - [x] `pnpm --filter shared build` 뒤 shared·server·client 세 패키지의 type-check·lint·test가 모두 exit 0
  - [x] 공통 지침의 줄 수 기준(특히 `events.ts`·`commands.ts`가 Story 1 직후 값 + 3 이하)과 동결 파일 diff 0 명령을 만족한다
  - [x] `git diff -U0`으로 기존 파일의 hunk가 위 Task 범위뿐이다(전체 포맷 변경 없음)
- **Done**: db858f74bbba3b395b5e0b371d01e46259404a06
- **Commit**: `feat(shared): 계정 명령 와이어를 프로토콜 46으로 올리고 설정·해제를 넓힌다`
  ```
  끝·저장 명령과 작별·저장 완료·설정 결과 이벤트를 신설하고, 설정 키에
  패거리귀환·수동공격을 더하며, 키 없는 설정을 목록 요청으로 받고 설정
  목록에 패거리귀환을 싣는다. 구 클라이언트가 새 필드와 타입을 모르므로
  프로토콜을 46으로 올린다.

  설정·해제 핸들러는 원본 분기대로 목록만 돌려주거나, 패거리원일 때만
  패거리귀환을 켜고, 수동공격은 문구만 내며 상태를 남기지 않는다.

  Refs #206
  ```

### [x] Story 4: 끝 — 전투 직후 게이트와 서버 주도 세션 종결
- **Type**: tdd
- **Goal**: `session:quit`이 방 안 몬스터와 전투 중이고 `now < nextAttackAt + 20`이면 대기 문구로 거부하고, 통과하면 `session:farewell`을 보낸 뒤 plugin이 `resolveDisconnect(binding, 'quit')`로 grace 없이 종결한다(D1·D2·D3, OQ1).
- **Tasks**:
  - [x] T4.1 — Write failing tests for judgeQuit
    - `world/quitGate.test.ts`: 전투 아님 → 통과(`nextAttackAt`이 미래여도); 전투 중 `now === nextAttackAt + 20` → 통과; `now === nextAttackAt + 19` → `{ ok: false, waitSeconds: 1 }`; `now === nextAttackAt + 10.5` → `waitSeconds: 10`(올림); `nextAttackAt === 0`·전투 중·`now >= 20` → 통과.
  - [x] T4.2 — Implement world/quitGate.ts
    - `QUIT_COMBAT_GRACE_SECONDS = 20`, `judgeQuit({ fighting, now, nextAttackAt }): { ok: true } | { ok: false; waitSeconds: number }`. 문구는 만들지 않는다(world가 ws의 `pleaseWaitMessage`를 import하지 않게 한다 — 핸들러가 조립). 머리말에 원본 c5:1085-1091과 OQ1 대조 결과(아래 "스펙 Open Questions 처리" 표)를 적는다.
  - [x] T4.3 — Write failing tests for quit handler, endSessionOnFarewell, deps, routing
    - `ws/handlers/quit.test.ts`: 거부 → `error{rule_rejected, '10초동안 기다리세요.', correlationId: id}`, 라이브·전투상태 불변, 마킹 0회; 1초 남음 → `'1초만 기다리세요.'`; 통과 → 정확히 `[{ type: 'session:farewell' }]`, register·마킹 0회; 전투상태 없음 → `nextAttackAt` 0으로 보고 통과; 라이브 미등록·방 미해석 → `error{internal}`.
    - `ws/sessionQuit.test.ts`: 이벤트에 `session:farewell`이 있으면 `terminate(binding, 'quit')` 1회·`true` 반환, 없으면 0회·`false`.
    - `ws/accountCommandDeps.test.ts`: `assembleQuitDeps`의 각 필드가 입력 deps와 같은 인스턴스(`toBe`, `movementCommandDeps.test.ts` 선례). `ws/router.account.test.ts`: deps가 있으면 `session:quit` 등록, 없으면 `unknown_type`(`router.recall.test.ts` 선례).
  - [x] T4.4 — Implement quit handler, deps assembly, quit reason, and the plugin hook
    - `ws/accountCommandDeps.ts`(신규): `QuitHandlerDeps { liveRegistry: Pick<…, 'get'>; combatRegistry: Pick<…, 'get'>; tryMoveDeps: Pick<TryMoveBaseDeps, 'resolveRoom'>; now }`, `assembleQuitDeps(moveDeps, attackDeps)`(참조 그대로, D14). 라우터 모듈은 `import type`만.
    - `ws/handlers/quit.ts`(신규): 스펙 §3.3 1~3단계. 거부 문구는 `pleaseWaitMessage(judgement.waitSeconds)`(`ws/castGates.ts:172`).
    - `ws/sessionQuit.ts`(신규): `endSessionOnFarewell(events: readonly ServerEvent[], binding: SessionBinding, terminate: TerminateCallback): boolean`. 주석에 "바인딩 신원 가드를 통과한 binding으로만 부른다"(스펙 §3.9 위험)를 적는다.
    - `ws/sessionRegistry.ts:27`: `DisconnectReason`에 `'quit'`과 한 줄 주석.
    - `ws/router.ts`: `GameCommandDeps.quit?: QuitHandlerDeps`와 등록 블록. `ws/commandRegistryDeps.ts`: `quit: assembleQuitDeps(wiring.moveDeps, wiring.attackDeps)`.
    - `ws/plugin.ts:628` 다음 줄에 `endSessionOnFarewell(result.events, binding, resolveDisconnect)`, import 한 줄. 그 밖의 줄은 바꾸지 않는다.
  - [x] T4.5 — Add socket-path quit integration tests
    - 새 `ws/quitLiveWorld.integration.test.ts` — `pluginLiveWorld.test.ts` 하네스(`buildApp({ liveWorldDeps })`·`injectAuthedWS`·`enterCommandState`)로 실제 plugin 경로를 지난다:
      - 통과: A가 `session:quit` → `session:farewell` 수신 뒤 소켓 close; `app.wsSessionRegistry.get(A)` undefined(close 이벤트 뒤에도 link-dead 바인딩 없음 — grace 미진입); 방 점유에서 A 제거; `markDirty`가 전투상태 hp(사전에 등록한 전투상태 hp가 문서 hp와 다름)를 실은 문서로 호출됨.
      - 관찰자: 같은 방 B 소켓이 `world:presence{exited}`(subject A)를 받는다. 하네스가 두 번째 계정을 열 수 없으면 묶음의 방 송신 seam 스파이로 `exited` 1회를 단언하고 그 사유를 Story 보고서에 적는다.
      - 재진입: 같은 계정이 다시 접속해 선택하면 `session:entered`(`session:resumed` 아님).
      - 거부: 방 몬스터의 적 목록에 A가 있고 `nextAttackAt = now`인 상태에서 `session:quit` → `error{rule_rejected}`, 소켓 유지, 레지스트리 유지.
      - 밀려난 소켓: evict 뒤 옛 ctx로 `session:quit` 프레임을 넣어도(`pluginLiveWorld.test.ts:279-326` 방식) 새 바인딩이 남는다.
      - 순서: 수신 프레임 목록에서 `session:farewell`이 close보다 먼저다. injectWS에서 같은 tick close가 프레임을 앞지르면(`plugin.ts:589-595` 주석의 reload 사례) 이 순서 단언만 실 TCP 하네스(`plugin.e2e.test.ts` 방식)로 옮기고, 프로덕션 순서(송신 → 동기 종결)는 바꾸지 않는다.
  - [x] T4.6 — Confirm no consumer branches on DisconnectReason
    - `grep -rn "DisconnectReason\|reason ===\|case 'shutdown'" packages/server/src --include='*.ts'` 결과를 읽어 사유를 망라 분기하는 코드가 없음을 확인하고 Story 보고서에 적는다(스펙 §3.9 위험). `liveSessionLifecycleAdapter.ts`는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] T4.1·T4.3 테스트를 구현 전에 실행해 실패(RED)를 확인했다 — 구현 뒤 `pnpm --filter server exec vitest run src/world/quitGate.test.ts src/ws/handlers/quit.test.ts src/ws/sessionQuit.test.ts src/ws/accountCommandDeps.test.ts src/ws/router.account.test.ts src/ws/quitLiveWorld.integration.test.ts`가 exit 0
  - [x] `wc -l < packages/server/src/ws/plugin.ts`가 750 이하이고, `git diff -U0 packages/server/src/ws/plugin.ts`의 추가 줄이 import 1줄과 `endSessionOnFarewell(` 호출 1줄뿐이다(삭제 줄 없음)
  - [x] `grep -n "'quit'" packages/server/src/ws/sessionRegistry.ts`가 `DisconnectReason` 줄을 출력한다
  - [x] grace 미진입 — 통합 테스트의 통과 시나리오가 close 이벤트 뒤 `wsSessionRegistry.get(A) === undefined`를 단언한다
  - [x] 저장 경로 보존 — 통합 테스트가 종결 뒤 `markDirty` 문서 hp가 전투상태 hp임을 단언한다(핸들러는 마킹하지 않는다 — `quit.test.ts`가 마킹 0회를 단언)
  - [x] farewell 선도착 — injectWS 또는 실 TCP 하네스 중 한 곳에서 `session:farewell`이 close보다 먼저임을 단언하고, 어느 하네스인지 Story 보고서에 적는다
  - [x] T4.6 확인 결과를 Story 보고서에 적었다
  - [x] `pnpm --filter server type-check`·`lint`·`test`가 exit 0
  - [x] 공통 지침의 동결 파일 diff 0 명령(`resolveDisconnect.ts`·`liveSessionLifecycleAdapter.ts`·`liveWorldWiring.ts`·`sessionFsm.ts` 포함)과 줄 수 기준을 만족한다
- **Done**: 8dd19e77fc765cde0f53f6c605fb03580bdb75cc
- **Commit**: `feat(server): 끝 명령이 전투 직후 대기 뒤 세션을 바로 종결한다`
  ```
  방 안 몬스터와 싸우는 중이고 마지막 공격 대기 끝에서 20초가 지나지 않았으면
  원본 대기 문구로 거부한다. 통과하면 작별 이벤트를 보낸 뒤 서버가 새 종결
  사유 quit으로 세션을 끝낸다. 전투상태 hp·mp 되쓰기, 저장 마킹, 방 점유
  해제, 관찰자 퇴장 통지는 기존 종결 경로가 하고 link-dead 유예는 없다.

  Refs #206
  ```

### [x] Story 5: 저장 — 라이브 문서 재마킹
- **Type**: tdd
- **Goal**: `character:save`가 전투상태 hp·mp를 얹은 라이브 문서를 register·마킹 1회하고 `[character:saved]`를 돌려준다. `saveNow`는 쓰지 않는다(D4·D5).
- **Tasks**:
  - [x] T5.1 — Write failing tests for the save handler, deps assembly, and routing
    - `ws/handlers/save.test.ts`: 전투상태 hp·mp가 문서와 다르면 등록 엔트리와 `markCharacterDirty` 문서 모두 전투상태 값(`applyVitals` 하한 0 클램프 포함 — 음수 hp 전투상태 케이스), 마킹 1회, 응답 `[{ type: 'character:saved' }]`; 전투상태 없음 → 문서 값 그대로 마킹 1회; 라이브 미등록 → `error{internal}`, 마킹 0회.
    - `ws/accountCommandDeps.test.ts`: `assembleSaveDeps` 필드 동일 인스턴스. `ws/router.account.test.ts`: `character:save` 등록/미등록.
  - [x] T5.2 — Implement the save handler and register it
    - `ws/accountCommandDeps.ts`: `SaveHandlerDeps { liveRegistry: Pick<…, 'get' | 'register'>; combatRegistry: Pick<…, 'get'>; markCharacterDirty }`, `assembleSaveDeps(moveDeps, attackDeps)`.
    - `ws/handlers/save.ts`(신규): 스펙 §3.4 1~3단계. 원문 "저장하였습니다."는 이벤트에 싣지 않으므로 서버에 두지 않고 클라이언트 표시(Story 6)에 둔다. 머리 주석에 D4(`saveNow` 미사용 이유)·D5(`update_ply` 미호출)와 원본 c8:715-752를 적는다.
    - `ws/router.ts` `GameCommandDeps.save?`·등록 블록, `ws/commandRegistryDeps.ts` 한 줄.
  - [x] T5.3 — Add a live-world save integration test
    - `movementLiveWorld.testutil.ts`의 `buildLiveWorld`(저장 대기열 흉내 포함)로: 전투상태 hp를 바꾼 뒤 `character:save` → 저장 대기열 흉내의 A 문서 hp가 전투상태 hp이고 라이브 엔트리도 같다. 새 파일 `ws/saveLiveWorld.integration.test.ts`.
- **Completion Criteria**:
  - [x] T5.1 테스트를 구현 전에 실행해 실패(RED)를 확인했다 — 구현 뒤 `pnpm --filter server exec vitest run src/ws/handlers/save.test.ts src/ws/accountCommandDeps.test.ts src/ws/router.account.test.ts src/ws/saveLiveWorld.integration.test.ts`가 exit 0
  - [x] 동기 쓰기 미사용 — `grep -n 'saveNow' packages/server/src/ws/handlers/save.ts packages/server/src/ws/accountCommandDeps.ts`가 exit 1·출력 없음
  - [x] `grep -n "registry.set('character:save'" packages/server/src/ws/router.ts`가 1줄
  - [x] `pnpm --filter server type-check`·`lint`·`test`가 exit 0
  - [x] 공통 지침의 동결 파일 diff 0 명령(`save/*` 포함)과 줄 수 기준을 만족한다
- **Done**: 7b7b1a4de01a02c3a3556d6ee993d875cc2cdb53
- **Commit**: `feat(server): 저장 명령이 라이브 상태를 저장 대기열에 싣는다`
  ```
  전투상태 hp·mp를 얹은 라이브 문서를 다시 등록하고 저장 마킹한 뒤 저장 완료
  이벤트를 돌려준다. 동기 저장은 수락 대기 엔트리를 막지 못하는 틈이 있어
  쓰지 않고, 다른 상태와 같은 write-behind 주기로 영속된다.

  Refs #206
  ```

### [x] Story 6: 클라이언트 — 계정 명령 결과와 설정 목록 표시
- **Type**: tdd
- **Goal**: `describeAccountEvent`가 작별·저장 완료·설정 결과 원문을 내고, 설정 목록에 패거리귀환 줄을 원본 서식으로 더한다(스펙 §3.5 클라이언트 표시, D10).
- **Tasks**:
  - [x] T6.1 — Confirm original flag_list and message bytes with iconv
    - `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command5.c | sed -n '843,971p'`과 `sed -n '1076,1095p'`, `command8.c`의 `:748`, `command1.c:473-476`으로 원문을 확인한다. 특히 `flag_list`의 패거리귀환 줄 서식(머리 공백·콜론 위치·`" 설정 "`/`"미설정"`)과 도망수치 줄 서식을 그대로 옮긴다. 확인한 원문 줄을 Story 보고서에 적는다.
  - [x] T6.2 — Write failing describeAccountEvent tests
    - 새 `components/describeAccountEvent.test.ts`: `session:farewell` → `안녕히 가십시요!`; `character:saved` → `저장하였습니다.`; `optionSet` familyRecall/set → `패거리 존으로 귀환을 합니다.`, familyRecall/notInFamily → `당신은 패거리에 가입되어 있지 않습니다.`, manualAttack/set → `수동으로 공격합니다.`; `character:options{wimpy: 30, familyRecall: true}` → 머리·도망수치 줄·패거리귀환 줄 세 줄(T6.1에서 확인한 서식, 정렬 공백 포함), `familyRecall: false` → `미설정`; 끝의 `[설정 도움말]…` 줄과 다른 14줄이 없음.
    - `describeEvent.options.test.ts`의 기존 두 줄 기대값을 세 줄로 고친다.
  - [x] T6.3 — Implement the new renderings in describeAccountEvent.ts
    - `OPTION_SET_TEXT`를 `option`·`outcome` 조합 표로 두고, `describeCharacterOptions`에 패거리귀환 줄을 더한다. 머리 주석에 원문 위치(c5:943-949·962-965, c8:748, c1:473-476)를 적는다.
  - [x] T6.4 — Verify farewell and options rows in the event log
    - `EventLog.test.tsx`: 세 줄 `character:options` 행이 pre-wrap으로 줄바꿈·공백을 보존한다(기존 `MULTILINE` 목록 그대로). `App.options.test.tsx`(또는 새 `App.account.test.tsx`): `session:farewell` 수신 뒤 소켓 close를 흉내 내면 로그에 `안녕히 가십시요!`가 남고 상태가 `disconnected`가 된다. 새 파일을 만들면 이 Story 완료 기준의 개별 `vitest run` 대상에 그 파일을 함께 넣는다.
- **Completion Criteria**:
  - [x] T6.2 테스트를 구현 전에 실행해 실패(RED)를 확인했다 — 구현 뒤 `pnpm --filter client exec vitest run src/components/describeAccountEvent.test.ts src/components/describeEvent.options.test.ts src/components/EventLog.test.tsx src/App.options.test.tsx`가 exit 0
  - [x] T6.1 원문 확인 결과(패거리귀환·도망수치 줄 원문 서식)를 Story 보고서에 적었다
  - [x] `grep -n '설정 도움말' packages/client/src/components/describeAccountEvent.ts`가 exit 1·출력 없음(D10)
  - [x] `pnpm --filter client type-check`·`lint`·`test`가 exit 0
  - [x] 공통 지침의 줄 수 기준(`describeEvent.ts`)과 동결 파일 diff 0 명령(`OptionsForm.tsx` 포함)을 만족한다
- **Done**: dd7ed1c32b3e89c0587535842a25b531ad497354
- **Commit**: `feat(client): 계정 명령 결과와 설정 목록의 패거리귀환 줄을 표시한다`
  ```
  작별·저장 완료·패거리귀환·수동공격 설정 결과를 원본 문구로 보이고, 설정
  목록에 원본 서식의 패거리귀환 줄을 더한다. 이식하지 않은 설정 줄과 도움말
  줄은 그리지 않는다.

  Refs #206
  ```

### [x] Story 7: 클라이언트 — 끝·저장·설정·해제·암호·목매달기 입력 해석
- **Type**: tdd
- **Goal**: 명령 입력란의 여섯 동사를 해석한다. `해제` 무인자·미지정 키와 `암호`·`목매달기`는 송신하지 않고 로컬 거부하며, `줄임말`·`줄`은 passthrough로 남긴다(D6·D11·D15·D16, OQ3·OQ4).
- **Tasks**:
  - [x] T7.1 — Write failing interpretation tests in SOV order
    - 새 `commandLine/interpretAccountCommand.test.ts`(모두 `interpretCommandLine` 경유):

      | 입력 | 결과 |
      |---|---|
      | `끝`, `아무거나 끝` | `command{session:quit}` |
      | `저장`, `아무거나 저장` | `command{character:save}` |
      | `설정`, `색 설정`, `이야기듣기 설정` | `command{character:setOption}`(option 없음) |
      | `도망수치 설정`, `도망수치 1 설정` | `{setOption, option: 'wimpy'}`(value 없음) |
      | `도망수치 30 설정` / `도망수치 0 설정` / `도망수치 - 설정` / `도망수치 -5 설정` | value 30 / 0 / 0 / -5 |
      | `도망수치 2147483648 설정`, `도망수치 99999999999999999999 설정` | `reject('정수를 입력하세요.')` |
      | `패거리귀환 설정`, `패거리귀환 3 설정` / `수동공격 설정` | `{option: 'familyRecall'}` / `{option: 'manualAttack'}`(서수 무시, value 없음) |
      | `해제` | `reject('[해제 도움말]이라고 치시면 모든 설정사항들을 볼 수 있습니다.')` |
      | `도망수치 해제` / `패거리귀환 해제` / `수동공격 해제` | `command{clearOption, option}` |
      | `색 해제`, `잡담듣기거부 해제` | `reject('잘못 지정되었습니다.')` |
      | `암호`, `새암호 암호` | `reject(OQ3 암호 문구)` |
      | `목매달기`, `찐짜로 목매달기` | `reject(OQ3 목매달기 문구)` |

    - `interpretCommandLine.test.ts`: `줄임말`·`줄`·`ls 줄임말`이 passthrough임을 고정한다.
  - [x] T7.2 — Implement interpretAccountCommand and register six handlers
    - 새 `commandLine/interpretAccountCommand.ts`: `AccountHandler = 'quit' | 'savegame' | 'set' | 'clear' | 'passwd' | 'ply_suicide'`, `ACCOUNT_LOCAL_REJECT` 상수(해제 도움말, 잘못 지정, 정수 입력, 암호 안내, 목매달기 안내 — 문구는 "스펙 Open Questions 처리" OQ3·OQ4 행). 키는 `parsed.args[0]?.word` 정확 일치. 도망수치 값은 `args[0].ordinal` — `1`이면 value 생략(원본 `val == 1 → 10`과 동치), 그 밖은 `Number.isSafeInteger`이고 int32 범위면 value, 아니면 로컬 거부(OQ4).
    - `interpretCommandLine.ts` `HANDLERS`에 여섯 항목을 더한다. 먼저 `grep -nE "'(quit|savegame|set|clear|passwd|ply_suicide)'" packages/client/src/commandLine/oracleVerbTable.ts`로 handler 이름이 표와 같음을 확인한다.
  - [x] T7.3 — Update the interpretCommandLine property test if it lists handled verbs
    - `interpretCommandLine.property.test.ts`가 처리 동사 집합이나 passthrough 동사를 열거하면 여섯 handler를 처리 집합에 더한다. 열거가 없으면 그대로 둔다(판정을 Story 보고서에 적는다).
  - [x] T7.4 — Verify App sends interpreted frames and shows local rejects
    - `App.options.test.tsx`(또는 `App.account.test.tsx`): 입력란 `도망수치 30 설정` 제출 → `{type: 'character:setOption', option: 'wimpy', value: 30}` 프레임; `해제` 제출 → 프레임 없음, 오류 배너에 도움말 문구; `끝` 제출 → `{type: 'session:quit'}` 프레임. 새 파일을 쓰면 이 Story 완료 기준의 개별 `vitest run` 대상에 함께 넣는다.
- **Completion Criteria**:
  - [x] T7.1 테스트를 구현 전에 실행해 실패(RED)를 확인했다 — 구현 뒤 `pnpm --filter client exec vitest run src/commandLine src/App.options.test.tsx`가 exit 0
  - [x] `grep -nE "\['(quit|savegame|set|clear|passwd|ply_suicide)'" packages/client/src/commandLine/interpretCommandLine.ts`가 6줄을 출력한다
  - [x] 줄임말 passthrough 유지 — `grep -n "ply_aliases" packages/client/src/commandLine/interpretCommandLine.ts`가 exit 1·출력 없음이고 T7.1의 passthrough 단언이 통과한다
  - [x] 클라이언트에 비밀번호·삭제 송신 경로가 없다 — `grep -rnE "passwd|ply_suicide" packages/shared/src/protocol --include='*.ts'`가 exit 1·출력 없음
  - [x] `pnpm --filter client type-check`·`lint`·`test`가 exit 0
  - [x] 공통 지침의 동결 파일 diff 0 명령(`OptionsForm.tsx` 포함)을 만족한다
- **Done**: 138701bb9207cd8a1bf3600079bcb5982c8a550d
- **Commit**: `feat(client): 끝·저장·설정·해제·암호·목매달기 입력을 해석한다`
  ```
  명령 입력란에서 끝·저장·설정·해제를 와이어 명령으로 보낸다. 해제의 무인자·
  미지정 키는 원본 문구로, 암호·목매달기는 계정·캐릭터 선택 화면으로 안내하는
  문구로 송신 없이 거부한다. 줄임말은 아직 해석하지 않는다.

  Refs #206
  ```

### [ ] Story 8: 기준 문서 갱신
- **Type**: config
- **Goal**: `session-lifecycle.md`·`transport-protocol.md`·`character-flags.md`·`movement-rooms.md`·`account-character.md`가 이 토픽의 동작(끝 종결 사유, 프로토콜 46, `familyRecall`, 귀환 목적지 분기, 암호·목매달기 안내)을 담는다(G5).
- **Tasks**:
  - [ ] T8.1 — Correct session-lifecycle.md for the quit command
    - `:195`의 "명시적 logout 없음 — 원작 무한에 quit 명령이 없어…"를 "`끝`(`session:quit`) → 핸들러가 `session:farewell` 반환 → plugin `endSessionOnFarewell` → `resolveDisconnect(binding, 'quit')`, grace 없음, 재접속은 `session:entered`"로 바꾼다. `DisconnectReason` 목록과 서버 주도 종료·close 판정 표에 `quit`을 더한다. 라이브 수명 어댑터 머리 주석의 사유 목록이 넷인 것은 파일 동결(D14) 때문이며 어댑터가 사유를 읽지 않아 동작에 영향이 없음을 한 줄 적는다.
  - [ ] T8.2 — Record protocol v46 and the account messages in transport-protocol.md
    - `:31` `PROTOCOL_VERSION = 46`, `:33` "직전 bump(45 → 46)" 문단 신설(기존 44→45 문단은 "그 전 bump"로), 이력 목록(`:794` 부근)에 `45→46` 줄.
    - 명령·이벤트 절: `session:quit`·`character:save`, `character:setOption`(option 생략 = 목록, value는 wimpy만)·`character:clearOption`(3키), `session:farewell`·`character:saved`·`character:optionSet`, `character:options`(`familyRecall` 필수), 오류 수명·전투 로그 분류, `해제` 무인자·미지정 키와 `암호`·`목매달기`의 로컬 거부. `GameCommandDeps` 필드 목록에 `quit`·`save`.
    - 파일이 이미 800줄을 넘으므로(현재 823줄) 새 내용은 기존 절 형식의 최소 항목으로 쓰고, 분리는 하지 않는다(범위 밖). 변경 전·후 줄 수를 Story 보고서에 적는다.
  - [ ] T8.3 — Add familyRecall to character-flags.md
    - 필드 표에 `familyRecall` optional boolean / PFRTUN(58) / `familyRecall === true` 행, 갱신 seam 표에 `setFamilyRecall`(켜기 자격은 호출자 — 설정 핸들러가 `family != null`일 때만), `composeCharacterFlags`에 넣지 않는 이유(읽는 곳이 귀환 하나), 패거리 해체 때 남는 점(D7), `markCharacterDirty`가 원시값을 rest spread로 싣는 점. 파일 요약 표(`:29`·`:33`·`:48`)의 seam·필드 수를 고친다.
  - [ ] T8.4 — Update the recall destination rules in movement-rooms.md
    - `:265`·`:434`의 "목적지는 항상 1001" 서술을 `recallDestination`(familyRecall이면 `3300 + (family?.id ?? 0)`), "이미 광장" 판정 선행, 같은 방 귀환(OQ2), 3316 미해석 internal(OQ5)로 바꾼다.
  - [ ] T8.5 — Record the in-game password and suicide guidance in account-character.md
    - 게임 비밀번호 없음(`:118` 부근)과 삭제 흐름(`:97-101` 부근)에 `암호`·`목매달기` 입력의 로컬 안내 문구(OQ3 확정 문구)와 이유(D11)를 더한다.
  - [ ] T8.6 — Sweep other reference docs for stale option and quit descriptions
    - `grep -rn "character:options\|quit 명령\|명시적 logout" docs/specs --include='*.md'` 결과를 읽어 `{wimpy}`만 싣는다는 서술(예: 자동 도주 절)과 logout 서술을 맞춘다.
- **Completion Criteria**:
  - [ ] `grep -n '원작 무한에 quit 명령이 없어' docs/specs/session-lifecycle.md`가 exit 1·출력 없음이고, `grep -n "'quit'" docs/specs/session-lifecycle.md`가 1줄 이상
  - [ ] `grep -n 'PROTOCOL_VERSION = 46' docs/specs/transport-protocol.md`가 1줄, `grep -n '45→46' docs/specs/transport-protocol.md`가 1줄, `grep -n 'session:farewell' docs/specs/transport-protocol.md`가 1줄 이상
  - [ ] `grep -n 'familyRecall' docs/specs/character-flags.md`·`docs/specs/movement-rooms.md`가 각각 1줄 이상, `grep -n '목적지는 항상 1001이다' docs/specs/movement-rooms.md`가 exit 1·출력 없음
  - [ ] `docs/specs/account-character.md`에 OQ3 두 문구가 글자 그대로 있다(`grep -nF`로 각 1줄 이상), 클라이언트 상수와 같다(`grep -nF`로 `packages/client/src/commandLine/interpretAccountCommand.ts`에서도 각 1줄)
  - [ ] T8.6 확인 결과 — grep이 출력한 각 줄과 판정(수정함 / 해당 없음)을 Story 보고서에 기록한다
  - [ ] `git diff --name-only HEAD`가 `docs/specs/` 아래 파일만 출력한다(코드 무변경)
  - [ ] 공통 지침의 동결 파일 diff 0 명령이 exit 0·출력 없음
- **Commit**: `docs(specs): 계정·환경 명령의 기준 문서를 갱신한다`
  ```
  끝 명령의 종결 사유 quit과 유예 없는 종결, 프로토콜 46의 계정 명령·이벤트,
  패거리귀환 필드와 귀환 목적지 분기, 암호·목매달기 안내 문구를 기준 문서에
  적는다. 원작에 quit 명령이 없다던 세션 수명 문서의 서술을 바로잡는다.

  Refs #206
  ```

## 스펙 Open Questions 처리

| # | 결정 | 근거 |
|---|---|---|
| OQ1 `nextAttackAt` ≡ `LT(LT_ATTCK)` | D1을 그대로 둔다 — 이식된 모든 경로에서 두 값이 같다. Story 4 `quitGate.ts` 머리말에 대조 결과를 적는다 | 원본 플레이어 LT_ATTCK writer: 공격(c5:138-144) → 포트 `attack.ts:365`; 맞기만 하는 플레이어도 매 라운드 자동 반격 `attack_crt`(update.c:501-530)가 같은 c5 경로로 갱신 → 포트 `combatTick.ts:475`(반격 뒤 재설정); 질병(player.c:626-629·670-673)·RPBEFU 방(player.c:653-654) → 포트 `combat/dot.ts` `attackCooldownSec` → `healthPulseWiring.ts:218`; 혼동 피해자(magic3.c:788-789) → `debuffAtPlayer.ts:255`. 대응이 없는 곳은 `turn`(magic3.c:222)·`absorb`(magic3.c:343)뿐인데 포트에 미이식이다(`grep`으로 확인) — 그 명령을 이식하는 토픽이 `nextAttackAt`을 함께 쓴다 |
| OQ2 같은 방 귀환 | 특례를 두지 않는다. `relocateOccupant(source === target)`를 그대로 쓰고 Story 2 T2.4 테스트로 결과(점유 유지, 사라짐·나타남·exited·entered 통지, `onRoomLeft` → `onRoomEntered` 각 1회)를 고정한다 | 원본도 `del_ply_rom` → `add_ply_rom`(c1:810-815)으로 같은 방에 다시 들어가 문구가 모두 나가고 `add_ply_rom`이 상주 몬스터를 채운다. 포트 순서(leave 방송 → delete → onRoomLeft → add → join 방송 → onRoomEntered, `tryMove.ts:313-327`)가 같은 관찰 결과를 낸다 |
| OQ3 대체 안내 문구 | 암호: `암호가 변경되지 않았습니다. 암호는 로그인 계정에서 바꾸십시요.` / 목매달기: `삭제되지 않았습니다. 캐릭터 삭제는 캐릭터 선택 화면에서 하십시요.` (대안 a — 원본 첫 질문은 내지 않고 안내만) | 각 문구를 원본의 미변경·미삭제 종결 문장(c11:124-135 "암호가 변경되지 않았습니다.", c5:727-729 "삭제되지 않았습니다.")으로 시작하고, 원본 어미 "~십시요"(c11:118 "입력하십시요" 등)를 그대로 써 원본 어휘에 가깝게 했다. 대안 b(FSM 전이)는 D11대로 배제 |
| OQ4 도망수치 입력값 | 토크나이저 `args[0].ordinal` 기준: `1`(숫자 없음 포함) → value 생략, `-` 단독 → `0`(토크나이저가 이미 0으로 바꿈) 그대로 송신, 안전 정수이고 −2147483648~2147483647이면 그 값 송신, 그 밖(int32 밖·±Infinity) → `정수를 입력하세요.` 로컬 거부 | 와이어 `value`는 int32만 받는다(#198 D9). 폼(`OptionsForm.tsx`)이 범위 밖을 같은 문구로 로컬 거부하므로 입력란도 같은 규칙을 쓴다. 숫자 없음과 `1`은 서버 해석(`val == 1 → 10`)이 같아 구분할 필요가 없다. 0·음수의 해석(최소 2, 16비트 잘림)은 서버 `resolveWimpyThreshold` 몫이다 |
| OQ5 패거리 16 | 미해석 목적지 `error{internal}`로 둔다(D8). Story 2가 3316 부재와 internal을 테스트로 고정한다 | `family.id` 상한은 family writer 토픽의 사실이다 |

## 스펙과 다르게(또는 더 구체적으로) 정한 점

| 항목 | 스펙 | 계획 | 이유 |
|---|---|---|---|
| 와이어 Story 범위 | §3.1에 파일 목록만 있다 | Story 3이 shared 와이어와 함께 server `options.ts`, client 분류표·`OptionKey`·해제 문구 맵·기존 fixture를 같은 커밋에서 고친다 | `Record<ServerEvent['type'], …>`·`Record<옵션 키, …>`·`assertNeverOption`·`character:options` 필수 필드 때문에 나누면 타입 검사가 깨진다 |
| `judgeQuit` 반환 | §3.3 2단계가 문구 조립을 판정에 섞어 서술 | `judgeQuit`은 `waitSeconds`만 돌려주고 핸들러가 `pleaseWaitMessage`로 문구를 만든다 | `world/`가 `ws/castGates.ts`를 import하면 레이어가 뒤집힌다 |
| 저장 원문 상수 위치 | §3.1 `ws/handlers/save.ts` "원문 상수" | 서버에 두지 않고 클라이언트 `describeAccountEvent.ts`에 둔다 | `character:saved`는 문구 필드가 없어 서버 상수가 쓰이지 않는다 |
| `OptionKey` 타입 | §3.1 "늘어난 키를 따른다(메서드 추가 없음)" | `NonNullable<…['option']>`로 바꾼다 | `option`이 optional이 되어 `undefined`가 섞인다 |
| farewell 선도착 검증 | §3.3 4단계는 ws가 순서를 지킨다고 본다 | 통합 테스트로 순서를 단언하고, injectWS가 같은 tick close로 프레임을 앞지르면(`plugin.ts:589-595`) 실 TCP 하네스로 단언한다. 프로덕션 순서는 바꾸지 않는다 | reload 경로에 injectWS 특이 동작 기록이 있다 |
| 대체 안내 문구 | §3.6 제안 문구 | OQ3 행의 원본 어휘 문구로 확정 | OQ3이 계획에서 확정하라고 했다 |
| 라이브 수명 어댑터 주석 | §3.8 무변경 | 무변경 유지. 머리 주석의 사유 목록(넷)이 낡는 점은 `session-lifecycle.md`에 적는다 | D14 동결과 문서 정확성을 함께 지킨다 |
