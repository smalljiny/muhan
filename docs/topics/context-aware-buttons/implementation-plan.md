# Implementation Plan: context-aware-buttons

## Overview

쓸 수 없는 `공격`, `수련`, `잠력격발` 버튼을 보이지 않게 한다. Story 1~4가 서버와 `shared`에서 화면에 필요한 사실과 지목 방법을 차례로 더하고, Story 5~6이 `이야기 상대`를, Story 7~9가 `수련`과 `잠력격발`을 화면에 반영한다. Story 10은 실제 브라우저로 확인한다.

목표와 Story의 대응은 다음과 같다.

| 목표 | 채우는 Story |
|---|---|
| G1 `이야기 상대` 목록 | 2(사실), 5(화면), 10(e2e) |
| G2 누른 행과 대화 | 4(서버), 5(화면), 10(e2e) |
| G3 추천과 주문 대상 | 2(사실), 6(화면) |
| G4 `수련`의 조건 | 3(사실), 7(규칙), 9(화면), 10(e2e) |
| G5 `잠력격발`의 조건 | 1(사실), 7(규칙), 9(화면), 10(e2e) |
| G6 접속 중의 직업 변경 | 1(사실), 9(화면), 10(e2e) |
| G7 옮겨 온 버튼의 누름 | 8 |
| G8 직접 친 명령 | 7(서버 판정 보존), 6과 9(화면에서 보내는 것 보존) |

모든 Story에 적용하는 규칙:

- **전체 검사**: Story마다 커밋 전에 저장소 루트에서 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm knip`, `pnpm deps:check`가 모두 종료 코드 0으로 끝난다. 아래 완료 기준의 "전체 검사 통과"는 이 여섯 명령을 뜻한다.
- **프로토콜 버전**: `PROTOCOL_VERSION`은 Story 1에서 92 → 93으로 한 번만 올린다. Story 2~4는 숫자를 그대로 두고 `version.ts`의 93 주석과 `protocol-history.md`의 93 항목에 내용을 더한다. 병합 직전에 develop이 앞서 있으면 다시 매긴다.
- **새 필수 필드**: 필드를 더하는 Story가 서버 송신과 모든 픽스처를 함께 고친다. 선택 필드로 두지 않는다. 아래에 적은 파일 수는 어림이고, 빠진 곳은 `pnpm type-check`와 `pnpm test`의 실패로 찾는다. 와이어 JSON을 손으로 적은 테스트는 type-check에 걸리지 않을 수 있다.
- **서버 판정**: 공격, 수련, 잠력격발의 판정과 문구는 고치지 않는다.
- **파일 크기와 포맷**: 파일은 800줄 이하로 둔다. 기존 파일 전체를 다시 포맷하지 않고 바꾼 줄만 맞춘다.
- **문서**: 동작을 바꾸는 Story가 그 문서도 함께 고친다.

## Spec Reference
> Based on: `docs/topics/context-aware-buttons/spec.md`

## Story List

### [x] Story 1: 상시 스탯에 직업을 싣는다
- **Type**: tdd
- **Goal**: `character:stats`가 지금의 직업을 실어, 화면이 접속 중의 직업 변경을 알 수 있다.
- **Tasks**:
  - [x] T1.1 — Add required class field to character stats event schema
    - `packages/shared/src/protocol/progressEvents.ts`의 `characterStatsEventSchema`에 `class`를 더한다. `schema/character.ts`의 `characterSchema.class`와 같은 정수이고, 이벤트의 설명 주석도 고친다.
    - `events.test.ts`에 `class`가 없거나 정수가 아니면 거부하는 테스트를 먼저 쓴다.
  - [x] T1.2 — Bump protocol version to 93
    - `packages/shared/src/protocol/version.ts`의 값과 버전 주석, `version.test.ts`, `index.test.ts`의 기대값을 고친다.
  - [x] T1.3 — Send character class from the single stats producer
    - `packages/server/src/ws/characterStatsEvent.ts`에서 `character.class`를 싣는다. 새 송신 지점은 만들지 않는다.
    - `characterStatsEvent.test.ts`에 값 테스트를 더한다.
  - [x] T1.4 — Test stats class after class change and prestige
    - 직업전환은 `packages/server/src/ws/handlers/classChange.test.ts`, 승급은 `packages/server/src/ws/handlers/train.test.ts`에서 뒤따르는 `character:stats`의 `class`가 새 직업인지 본다.
  - [x] T1.5 — Add class to every stats fixture
    - 클라이언트는 `packages/client/src/test/statsFixtures.testutil.ts`의 `makeStats`를 고친다.
    - 스탯을 손으로 적은 파일은 `mpMax:`로 찾는다. 약 31개 파일에 나오며, 정보 줄처럼 `character:stats`가 아닌 것은 고치지 않는다.
  - [x] T1.6 — Update docs and comments for the class field
    - `docs/specs/protocol-events.md`의 `character:stats`, `docs/specs/protocol-history.md`의 새 항목 `92 → 93`(#557, #560), `docs/specs/transport-protocol.md`의 현재 버전.
    - `packages/shared/src/protocol/classChangeEvents.ts`의 "클라이언트에 직업 라이브 상태가 없다"는 주석(두 줄에 걸쳐 있다). 새 직업은 뒤따르는 `character:stats`로 안다고 적는다.
    - `docs/specs/growth-personal-commands.md`에도 같은 설명이 있어 함께 고친다.
    - `DESIGN.md`의 「지금 데이터와의 차이」 표에서 직업과 칭호 줄. 직업은 번호로 오지만 화면에 적지 않고, 이름과 칭호는 오지 않는다고 적는다.
    - `docs/specs/transport-shell.md` Decisions의 수련 안내 줄에서 "이벤트에 직업이 없어 가를 수 없다"는 근거. 안내의 동작은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] shared 테스트가 `class`가 없는 `character:stats`와 정수가 아닌 `class`를 거부하는 것을 확인한다
  - [x] 서버 테스트가 직업전환과 승급 뒤의 `character:stats.class`가 새 직업인 것을 확인한다
  - [x] `grep -n 'PROTOCOL_VERSION = 93' packages/shared/src/protocol/version.ts`가 한 줄을 출력한다
  - [x] `grep -n '직업 라이브' packages/shared/src/protocol/classChangeEvents.ts docs/specs/growth-personal-commands.md`가 출력 없이 종료 코드 1로 끝난다
  - [x] 전체 검사 통과
- **Done**: c16a94dea29bf4cb766fb301fc33c52ac6922e4c
- **Commit**: `feat(shared): 상시 스탯에 직업을 싣는다`
  ```
  화면이 접속 중에 바뀐 직업을 알 수 있게 character:stats에 class를 더한다.
  PROTOCOL_VERSION을 93으로 올린다.
  ```

### [x] Story 2: 방의 몬스터에 해칠 수 없는 대상인지를 싣는다
- **Type**: tdd
- **Goal**: `world:room`과 방을 본 결과의 `creatures`가 `unkillable`을 실어, 화면이 공격할 수 없는 대상을 가릴 수 있다.
- **Tasks**:
  - [x] T2.1 — Add required unkillable flag to room creatures schema
    - `packages/shared/src/protocol/roomView.ts`의 `roomViewShape.creatures[]`에 `unkillable: z.boolean()`을 더한다. `world:room`과 `info:result{action:'look', kind:'room'}`이 함께 바뀐다.
    - 두 이벤트 모두에서 필드가 없으면 거부하는 테스트를 먼저 쓴다.
  - [x] T2.2 — Project unkillable from the MUNKIL bit
    - `packages/server/src/world/roomView.ts`의 `projectRoomBase`에서 `F_ISSET(creature.flags, MUNKIL)`로 만든다. `MUNKIL`은 `world/hexFlags.ts`에 있다. 관찰자마다 계산하지 않는다.
    - `roomView.test.ts`에 비트가 있는 몬스터와 없는 몬스터, 이름이 같고 비트만 다른 두 몬스터를 더한다.
  - [x] T2.3 — Add unkillable to every room creature fixture
    - `packages/client/src/test/roomFixtures.testutil.ts`의 `makeRoom`은 `false`를 쓴다.
    - 몬스터를 손으로 적은 파일은 약 26개이고, `packages/client/e2e/`의 `suggestionBar.spec.ts`, `textSize.spec.ts`, `overflowFade.spec.ts`를 포함한다.
  - [x] T2.4 — Document the unkillable field
    - `docs/specs/world-view.md`의 페이로드, `docs/specs/protocol-events.md`의 `world:room`, `docs/specs/protocol-history.md`와 `version.ts`의 93 항목.
    - `DESIGN.md`의 「지금 데이터와의 차이」 표에서 "몬스터에는 이름과 레벨만 있다"는 설명. 해칠 수 없는지는 오지만 교전 중인지는 오지 않는다고 적는다.
- **Completion Criteria**:
  - [x] shared 테스트가 `unkillable`이 없는 몬스터를 `world:room`과 봐 결과에서 모두 거부하는 것을 확인한다
  - [x] 서버 테스트가 `MUNKIL` 비트가 있으면 `true`, 없으면 `false`인 것을 확인한다
  - [x] 전체 검사 통과
- **Done**: e0140d6c11b628f8e4f41176e6a966e5a1ec3fa2
- **Commit**: `feat(server): 방의 몬스터에 해칠 수 없는 대상인지를 싣는다`
  ```
  world:room과 방을 본 결과의 creatures에 unkillable을 더한다.
  ```

### [x] Story 3: 방 정보에 수련장의 직업을 싣는다
- **Type**: tdd
- **Goal**: 방 정보가 `trainingClass`를 실어, 화면이 지금 방이 어느 직업의 수련장인지 안다.
- **Tasks**:
  - [x] T3.1 — Add required trainingClass to the room view schema
    - `packages/shared/src/protocol/roomView.ts`의 `roomViewShape`에 1~8의 정수 또는 `null`로 더한다. 필드 없음, 0, 9, 소수를 거부하는 테스트를 먼저 쓴다.
    - `obscured` 주석의 비는 필드 목록에 `trainingClass`를 더한다.
  - [x] T3.2 — Project trainingClass from the room bits
    - `packages/server/src/world/roomView.ts`의 `projectRoomBase`에서 방에 `RTRAIN`(`progression/train.ts`)이 있으면 `trainingRoomClass(room)`(`progression/classChange.ts`), 없으면 `null`이다. `trainingRoomClass`는 `RTRAIN`을 보지 않으므로 먼저 확인한다.
    - `obscuredView`는 `null`을 싣는다.
    - `world/`가 `progression/`을 처음 가져온다. 순환이 생기지 않는지 `pnpm deps:check`로 확인한다.
  - [x] T3.3 — Test all eight training rooms and obscured views
    - `progression/train.testutil.ts`의 `trainingFlagsForClass`로 1~8을 모두 본다. 직업 비트만 있고 `RTRAIN`이 없는 방은 `null`이다.
    - 어두운 방과 실명한 관찰자가 보는 수련장도 `null`이다.
  - [x] T3.4 — Add trainingClass to every room fixture
    - `makeRoom`은 `null`을 쓴다. 방을 통째로 적은 파일은 `exitPlaces:`로 찾으며 약 31개다. `packages/client/e2e/`의 `exitMap.spec.ts`, `leakCheck.spec.ts`를 포함한다.
  - [x] T3.5 — Document the trainingClass field
    - `docs/specs/world-view.md`의 페이로드와 가려진 방의 규칙, `docs/specs/protocol-events.md`, `docs/specs/protocol-history.md`와 `version.ts`의 93 항목.
- **Completion Criteria**:
  - [x] shared 테스트가 필드 없음과 범위 밖의 값을 거부하고 `null`과 1~8을 받는 것을 확인한다
  - [x] 서버 테스트가 수련장 8종의 값, 수련장이 아닌 방의 `null`, 가려진 방의 `null`을 확인한다
  - [x] 전체 검사 통과
- **Done**: 4bdb674f26001f20348b5f9e9c27f802e2a636d3
- **Commit**: `feat(server): 방 정보에 수련장의 직업을 싣는다`
  ```
  수련장이면 1~8, 아니면 null이다. 어둡거나 눈이 멀어 가려진 방도 null이다.
  ```

### [x] Story 4: 대화할 대상을 instanceId로 지목한다
- **Type**: tdd
- **Goal**: `talk:ask`가 `instanceId`를 받아, 이름이 같은 대상이 여럿이어도 지목한 대상과 대화한다.
- **Tasks**:
  - [x] T4.1 — Move room target predicates to a module both command files import
    - `packages/shared/src/protocol/commands.ts` 안의 `RoomTargetFields`, `hasExactlyOneRoomTarget`, `hasOrdinalOnlyWithTarget`을 `payloads.ts`로 옮긴다. `commands.ts`가 `talkCommands.ts`를 가져오므로 그대로 두고 쓰면 순환이 된다. 복사하지 않는다.
  - [x] T4.2 — Accept instanceId in the talk ask command
    - `packages/shared/src/protocol/talkCommands.ts`에서 `target`을 선택으로 바꾸고 `instanceId`(`commandIdSchema`)를 더한다. `commands.ts`의 `combat:attack`과 같은 두 규칙을 건다. `keyword`는 둘 다와 쓸 수 있다.
    - `talkCommands.test.ts`: 둘 다 있음, 둘 다 없음, `instanceId`와 `ordinal`은 거부하고, `instanceId`만, `instanceId`와 `keyword`, 기존의 이름 지목은 받는다.
  - [x] T4.3 — Resolve talk target by instanceId in the server handler
    - `packages/server/src/ws/handlers/talk.ts`에서 대상 찾기를 작은 함수로 뺀다. `toRoomTargetSelector`(`ws/targetSelector.ts`)로 가르고 `instanceId`는 `resolveRoomCreatureById`(`world/roomTargetResolvers.ts`)로 찾는다. 모양은 `handlers/attack.ts`를 따른다.
    - 찾지 못하면 이름으로 찾지 못한 때와 같은 `rule_rejected`와 `TALK_TEXT.notHere`이고 은신을 풀지 않는다. 찾은 뒤의 순서는 고치지 않는다.
  - [x] T4.4 — Test instanceId talk against same-named creatures
    - `talk.test.ts`: 이름이 같고 대답이 다른 두 몬스터 가운데 둘째를 `instanceId`로 지목하면 둘째가 답한다. 없는 id, 다른 방의 몬스터, 보이지 않는 몬스터는 같은 문구로 거부한다. 거부하면 은신이 남고, 성공하면 은신 해제와 관찰자 통지가 이름 지목과 같다.
    - `talk.testutil.ts`의 `ask()`에는 `instanceId`로 묻는 길을 더한다.
  - [x] T4.5 — Verify existing name-based talk tests still pass unchanged
    - 이름 지목의 기대값은 고치지 않는다.
  - [x] T4.6 — Document talk by instanceId
    - `docs/specs/monster-talk.md`의 서버 흐름과 와이어, `docs/specs/protocol-commands.md`의 `talk:*`, `docs/specs/protocol-history.md`와 `version.ts`의 93 항목.
- **Completion Criteria**:
  - [x] shared 테스트가 "`target`과 `instanceId` 가운데 정확히 하나"와 "`ordinal`은 `target`과만"을 확인한다
  - [x] 서버 테스트가 이름이 같은 둘 가운데 지목한 대상이 답하는 것, 찾지 못한 때의 문구와 은신 유지를 확인한다
  - [x] 이름 지목을 보는 기존 대화 테스트가 기대값을 고치지 않고 통과한다
  - [x] `grep -rn 'function hasExactlyOneRoomTarget' packages/shared/src --include='*.ts'`가 한 줄만 출력한다
  - [x] 전체 검사 통과
- **Done**: 1daf225cd3f5c4eb203b2223bd1c4e118d8b71d7
- **Commit**: `feat(server): 대화할 대상을 instanceId로 지목할 수 있게 한다`
  ```
  talk:ask가 combat:attack처럼 target과 instanceId 가운데 하나를 받는다.
  이름과 번호로는 숨은 몬스터나 별칭 때문에 다른 대상에게 갈 수 있다.
  ```

### [x] Story 5: 방 패널에 이야기 상대를 따로 묶는다
- **Type**: tdd
- **Goal**: 해칠 수 없는 대상이 `이야기 상대` 목록에 이름과 `대화` 버튼으로 나오고, 버튼은 누른 행의 대상과 대화한다.
- **Tasks**:
  - [x] T5.1 — Add talk command text to the verb table
    - `packages/client/src/commandLine/commandText.ts`의 `COMMAND_TYPES`에 `대화: 'talk:ask'`를 더한다.
    - `callsTarget`은 `talk:ask`에 `keyword`가 있으면 거짓이어야 한다. 이름의 뒷말이 키워드로 읽힌 글을 맞는 글로 보지 않게 한다.
    - `commandText.test.ts`의 동사 표와 `commandText.property.test.ts`의 `VERBS`에도 더한다.
  - [x] T5.2 — Add talk method to the websocket client
    - `packages/client/src/transport/wsClient.ts`에 `talk(instanceId)`를 `attack` 옆에 두고 `talk:ask{instanceId}`를 보낸다. `wsClient.commands.test.ts`에서 프레임과 미연결일 때의 `false`를 본다.
  - [x] T5.3 — Add talk action that logs a retypable command
    - `packages/client/src/useGameActions.ts`에 `attack`과 같은 모양으로 더한다. 로그의 글은 `계석치무 대화`이고 번호는 나누기 전의 `creatures` 전체에서 센다.
    - `useGameActions.test.ts`의 `CASES`와 `MISSING`에 더한다. 이름이 같은 `몬스터` 뒤에 있는 이야기 상대의 글은 `계석치무 2 대화`다.
  - [x] T5.4 — Split unkillable creatures into a talk section in RoomPanel
    - `packages/client/src/components/RoomPanel.tsx`에 `onTalk`를 더하고, `몬스터`와 `사람` 사이에 제목과 `aria-label`이 `이야기 상대`인 목록을 둔다. 대상이 없으면 제목도 그리지 않는다. `몬스터`도 같다.
    - 행은 이름과 `대화`뿐이다. 이름에는 `--color-monster`를 쓰지 않는다. `data-instance-id`는 둔다.
    - 연결이 `ready`가 아니면 누를 수 없다.
    - `GameScreen.tsx`에서 `actions.talk`를 넘긴다.
    - `RoomPanel.test.tsx`와 `App.panels.test.tsx`에 테스트를 더한다.
  - [x] T5.5 — Document the talk section
    - `docs/glossary.md`의 "게임 대상의 이름"에 `이야기 상대`(코드 `unkillable`, 비트 `MUNKIL`).
    - `DESIGN.md`의 게임 화면 표에서 `오른쪽: 방`의 차례와 이야기 상대의 행.
    - `docs/specs/transport-shell.md`의 `RoomPanel` 설명과 버튼의 글 표, `docs/specs/world-view.md`의 클라이언트 렌더와 표시 규칙.
- **Completion Criteria**:
  - [x] `RoomPanel.test.tsx`가 두 목록의 나눔과 차례, 이야기 상대 행에 레벨과 `공격`이 없는 것, 한쪽만 있을 때 다른 제목이 없는 것, 미연결일 때 `대화`가 비활성인 것을 확인한다
  - [x] 이름이 같은 이야기 상대 둘 가운데 둘째 행을 누르면 둘째의 `instanceId`를 보내는 것을 테스트가 확인한다
  - [x] 로그의 글에 붙는 번호를 `creatures` 전체에서 세는 것을 테스트가 확인한다
  - [x] `commandText` 테스트가 `keyword`로 읽히는 글을 맞는 글로 보지 않는 것을 확인한다
  - [x] `grep -c '이야기 상대' docs/glossary.md DESIGN.md docs/specs/transport-shell.md docs/specs/world-view.md`가 네 파일 모두 1 이상을 출력한다
  - [x] 전체 검사 통과
- **Done**: e393a9a9300260f50291babdfdb7ea8bc2ffe293
- **Commit**: `feat(client): 해칠 수 없는 몬스터를 이야기 상대로 묶고 대화 버튼을 둔다`
  ```
  공격할 수 없는 대상의 행에서 레벨과 공격 버튼을 빼고, 누른 행의 대상과
  기본 대화를 하는 버튼을 둔다.
  ```

### [x] Story 6: 이야기 상대의 추천을 대화와 봐로 바꾼다
- **Type**: tdd
- **Goal**: 추천에서 이야기 상대를 고르면 `대화`, `봐`가 나오고, 주문의 대상 버튼에는 나오지 않는다.
- **Tasks**:
  - [x] T6.1 — Offer talk and look for unkillable creatures
    - `packages/client/src/commandLine/suggestionTargets.ts`의 `creatureTargets`에서 `unkillable`이면 `['대화', '봐']`, 아니면 `['공격', '봐']`다. 번호는 `creatures` 전체에서 센다.
    - 빈 입력줄에 이름을 셋까지 보이는 규칙과 차례는 고치지 않는다.
  - [x] T6.2 — Exclude unkillable creatures from cast receivers
    - 같은 파일의 `castReceivers`에서 이름표와 번호를 전체 목록으로 만든 뒤에 이야기 상대를 뺀다.
  - [x] T6.3 — Test suggestions, numbering and cast targets
    - `suggestionTargets.test.ts`, `suggestions.test.ts`, `suggestions.property.test.ts`, `App.castSuggestions.test.tsx`에 더한다.
    - 차례가 이야기 상대, 같은 이름의 몬스터이면 주문 버튼은 `계석치무 2에게 주문` 하나이고 그 몬스터의 `instanceId`를 쓴다.
    - 이야기 상대만 있는 방에서 몬스터에게만 거는 주문을 고르면 `걸 수 있는 상대가 없습니다`가 나온다.
  - [x] T6.4 — Verify typed casts and attacks on talk partners are still sent
    - `<주문> 계석치무 주문`과 `계석치무 공격`을 직접 치면 전과 같은 명령이 나간다.
  - [x] T6.5 — Document suggestion changes for talk partners
    - `docs/specs/transport-shell.md` §추천의 대상 표와 주문 대상, `DESIGN.md` 「추천 버튼」.
- **Completion Criteria**:
  - [x] 테스트가 이야기 상대의 동작이 `대화`, `봐`의 순서이고 `공격`이 없는 것을 확인한다
  - [x] 테스트가 빈 입력줄의 이름 추천에 이야기 상대가 전과 같은 차례로 나오는 것을 확인한다
  - [x] 테스트가 주문 대상에서 이야기 상대가 빠지고 남은 몬스터의 번호가 그대로인 것을 확인한다
  - [x] 테스트가 직접 친 `<주문> 계석치무 주문`과 `계석치무 공격`이 전과 같은 명령으로 나가는 것을 확인한다
  - [x] 전체 검사 통과
- **Done**: d357e443cbf701dcd1ef577aa807137296263102
- **Commit**: `feat(client): 이야기 상대에게는 대화와 봐만 권한다`
  ```
  공격은 권하지 않고 주문의 대상 버튼에서도 뺀다. 직접 친 명령은 그대로 보낸다.
  ```

### [x] Story 7: 수련과 잠력격발의 자격 규칙을 shared에 둔다
- **Type**: tdd
- **Goal**: 화면과 서버가 함께 쓸 두 자격 규칙이 `shared`에 있고, 수련 규칙이 서버의 `train()`과 같은 것을 테스트가 고정한다.
- **Tasks**:
  - [x] T7.1 — Add training and up-damage eligibility rules to shared
    - `packages/shared/src/progression/`에 새 파일(예: `eligibility.ts`)을 두고 `canTrainHere(cls, trainingClass)`와 `canUseUpDmg(cls)`를 만든다. 무적 9와 초인 10은 이 파일의 이름 있는 상수로 둔다.
    - `canTrainHere`는 `trainingClass`가 `null`이 아니고, 직업이 10이 아니며, 직업이 9 이상이거나 `trainingClass`와 같을 때 참이다.
    - `canUseUpDmg`는 직업이 9 이상일 때 참이다.
  - [x] T7.2 — Export the rules from shared progression and root
    - 화면이 쓸 `progression/index.ts`와 서버가 쓰는 루트 `src/index.ts`에서 내보낸다. `progression/index.test.ts`는 내보내는 이름의 목록과 루트와 같은 함수인지를 보므로 함께 고친다.
  - [x] T7.3 — Replace the server up-damage class check with the shared rule
    - `packages/server/src/combat/upDmg.ts`의 `canUseUpDmg`를 지우고 `ws/handlers/upDmg.ts`가 `shared`에서 가져온다. 쓰이지 않게 된 import도 지운다. 함수의 테스트는 `shared`로 옮긴다.
  - [x] T7.4 — Test the shared training rule against the server train function
    - `packages/server/src/progression/`에 새 테스트 파일을 둔다. 직업 1~12와 수련장 8종, 수련장이 아닌 방의 모든 조합(108개)을 본다.
    - 캐릭터는 실명이 아니고 경험치와 돈이 충분해야 한다. 그래야 거부의 까닭이 직업과 방뿐이다. 방은 `trainingFlagsForClass`로 만들고, `trainingClass`는 서버의 방 투영과 같은 식으로 구한다.
    - `canTrainHere`의 값과 `train()`의 `ok`가 같다.
  - [x] T7.5 — Preserve server train and up-damage rejection behavior
    - `progression/train.ts`는 고치지 않는다. `ws/handlers/upDmg.ts`는 가져오는 곳만 바꾼다. 거부 문구를 보는 기존 테스트의 기대값은 고치지 않는다.
  - [x] T7.6 — Update the location of the class rule in the up-damage doc
    - `docs/specs/up-damage.md`에서 `canUseUpDmg`의 위치. 버튼의 설명은 Story 9에서 고친다.
- **Completion Criteria**:
  - [x] shared 테스트가 두 규칙의 경계(직업 8, 9, 10, 11과 `null`)를 확인한다
  - [x] 서버 테스트가 108개 조합에서 `canTrainHere`와 `train()`의 결과가 같은 것을 확인한다
  - [x] `grep -rn 'function canUseUpDmg' packages/shared/src packages/server/src --include='*.ts'`가 `packages/shared` 아래의 한 줄만 출력한다
  - [x] 수련과 잠력격발의 거부를 보는 기존 서버 테스트가 기대값을 고치지 않고 통과하고, 커밋 전에 `git diff HEAD --stat -- packages/server/src/progression/train.ts`의 출력이 비어 있다
  - [x] 전체 검사 통과
- **Done**: 03478496a78462a24c9dae2292c22aabbfe5b8ae
- **Commit**: `feat(shared): 수련과 잠력격발의 자격 규칙을 함께 쓴다`
  ```
  서버의 잠력격발 직업 판정을 shared로 옮기고, 수련할 수 있는 자리의 규칙을
  더한다. 수련 규칙이 서버 판정과 같은지는 테스트로 고정한다.
  ```

### [x] Story 8: 막 옮겨 온 수련과 잠력격발의 누름을 막는다
- **Type**: tdd
- **Goal**: `수련`과 `잠력격발`을 숨길 수 있게 하고, 둘 가운데 하나가 누르던 자리로 옮겨 온 뒤 700ms 안의 누름은 보내지 않는다.
- **Tasks**:
  - [x] T8.1 — Let the suggestion bar hide train and up-damage buttons
    - `packages/client/src/components/SuggestionBar.tsx`에 두 버튼을 보일지 정하는 필수 속성(예: `canTrain`, `canUpDmg`)을 더한다. `숨어`는 `idle`이면 늘 있다.
    - 이 Story에서 `InputArea.tsx`는 둘 다 `true`를 넘긴다. 실제 조건은 Story 9에서 잇는다. 막는 규칙 없이 버튼이 나타나고 사라지는 커밋을 만들지 않으려는 순서다.
  - [x] T8.2 — Track arrivals of the fixed buttons
    - `useArrivals`를 추천의 배열이 아니라 줄에 그린 것의 키 목록을 받게 바꾼다. 고정 버튼 앞의 폭을 바꾸는 것(`주문` 버튼, 추천, 안내)과 `숨어`, `수련`, `잠력격발`을 그린 차례대로 넣는다.
    - 글이 바뀐 때와 처음 그린 때는 막 온 것으로 보지 않는 지금의 규칙을 그대로 쓴다. 주문 버튼은 `idle`이 아닐 때만 있으므로 동작이 바뀌지 않아야 한다.
    - 시각은 `event.timeStamp`를 쓰고, 막힌 누름은 그때부터 700ms를 다시 잰다. `lastSent` 예외는 주문에만 쓴다.
    - `수련`과 `잠력격발`에만 건다. `숨어`와 `도망`에는 걸지 않는다. 막힌 누름은 알리지 않는다.
  - [x] T8.3 — Keep scroll when only the fixed buttons change
    - 스크롤을 되돌리는 `content`에는 두 버튼을 넣지 않는다. `useOverflowFade`에 넘기는 값에는 넣는다.
    - 지금은 effect가 돌 때 스크롤이 0보다 크면 줄이 되돌아간 것으로 본다. 이제 `content`가 바뀐 때만 그렇게 본다. 고치지 않으면 밀어 둔 줄에서 `잠력격발`이 뒤에 나타날 때 그 자리에 있던 `수련`까지 막힌다.
    - 줄 끝까지 밀어 둔 채 버튼이 사라지면 브라우저가 스크롤을 줄여 남은 버튼이 옮겨진다. 그린 뒤의 `scrollLeft`가 마지막으로 알린 값보다 작으면 옮겨진 것으로 본다.
  - [x] T8.4 — Test arrivals and scroll with fake time
    - 새 파일 `SuggestionBar.fixedArrival.test.tsx`에 둔다. 가짜 시각은 `SuggestionBar.arrival.test.tsx`의 방식을 따른다.
    - `수련`이 사라지고 `잠력격발`이 그 자리로 온 직후, 699ms, 700ms의 누름.
    - 막힌 누름 뒤 다시 700ms.
    - `잠력격발`이 `수련` 뒤에 나타날 때 `수련`은 계속 눌린다. 줄을 밀어 둔 때도 같다.
    - 앞의 이름이나 안내가 바뀐 때, 스크롤이 줄어든 때.
    - `숨어`는 막지 않는다.
    - 둘만 바뀌면 `scrollLeft`가 그대로이고 흐림은 다시 판정한다.
  - [x] T8.5 — Preserve cast button arrival behavior
    - `SuggestionBar.arrival.test.tsx`의 기대값을 고치지 않는다.
  - [x] T8.6 — Fix app tests that press fixed buttons right after a room event
    - 방 정보를 보낸 직후 `수련`이나 `잠력격발`을 누르는 테스트는 700ms를 지난 뒤 누르게 고친다. 후보는 `App.coreVerbs`, `App.panels`, `App.suggestions`, `App.unknownCommand`, `App.test.tsx`다. 규칙에 예외를 두어 맞추지 않는다.
  - [x] T8.7 — Document the arrival rule for fixed buttons
    - `docs/specs/transport-shell.md`의 막 온 대상과 스크롤의 규칙, `SuggestionBar` 설명. `DESIGN.md` 「추천 버튼」의 스크롤 규칙.
- **Completion Criteria**:
  - [x] 새 테스트가 옮겨 온 뒤 699ms의 누름은 보내지 않고 700ms의 누름은 보내는 것, 막힌 누름이 시간을 다시 재는 것을 확인한다
  - [x] 새 테스트가 같은 자리에 남은 `수련`을 스크롤과 상관없이 이어 누를 수 있는 것을 확인한다
  - [x] 새 테스트가 `숨어`를 막지 않는 것, 두 버튼만 바뀌면 스크롤이 그대로이고 흐림을 다시 판정하는 것을 확인한다
  - [x] `SuggestionBar.arrival.test.tsx`가 기대값을 고치지 않고 통과한다
  - [x] 전체 검사 통과
- **Done**: 0db08f0429e8807f07ff19b546b01429afd844d7
- **Commit**: `feat(client): 막 옮겨 온 수련과 잠력격발의 누름을 700ms 동안 막는다`
  ```
  앞의 버튼이 바뀌어 누르던 자리로 온 버튼이 명령을 보내지 않게 한다.
  두 버튼만 나타나거나 사라지면 줄의 스크롤을 그대로 둔다.
  ```

### [x] Story 9: 수련과 잠력격발을 쓸 수 있을 때만 보인다
- **Type**: tdd
- **Goal**: `수련`은 수련할 수 있는 직업과 방에서만, `잠력격발`은 무적 이상에서만 보이고, 접속 중에 직업이 바뀌면 바로 따라 바뀐다.
- **Tasks**:
  - [x] T9.1 — Show the buttons by class and training room
    - `packages/client/src/components/GameScreen.tsx`가 `stats?.class ?? null`을 `InputArea`에 넘긴다.
    - `InputArea.tsx`는 `shared/progression`의 `canTrainHere`, `canUseUpDmg`와 `room?.trainingClass ?? null`로 정한다. 직업을 모르면 둘 다 보이지 않는다.
  - [x] T9.2 — Test button visibility and live class changes
    - 새 파일 `App.classButtons.test.tsx`에 둔다.
    - 맞는 수련장, 다른 직업의 수련장, 수련장이 아닌 방, 무적과 초인, 스탯이 오기 전.
    - 경험치나 돈이 모자라도 `수련`이 보인다.
    - 새 `character:stats`만 와도 두 버튼이 바뀐다.
  - [x] T9.3 — Give existing app tests a class and training room
    - 두 버튼을 누르거나 버튼의 차례를 보는 테스트의 픽스처에 직업과 `trainingClass`를 준다. 후보는 T8.6의 파일과 `App.layout.test.tsx`다.
    - `SuggestionBar.test.tsx`의 `잠력격발은 직업을 몰라도 쓸 수 있다`는 뜻이 없어져 지운다.
  - [x] T9.4 — Verify typed commands are sent without the buttons
    - 버튼이 없는 상태에서 `계석치무 공격`, `수련`, `잠력격발`을 치면 각각 `combat:attack`, `progress:train`, `combat:upDmg`가 나간다.
  - [x] T9.5 — Document button conditions
    - `DESIGN.md` 「추천 버튼」의 표와 설명.
    - `docs/specs/transport-shell.md`의 고정 버튼 설명과 Decisions.
    - `docs/specs/up-damage.md`에서 버튼을 클래스와 무관하게 노출한다는 설명.
    - `SuggestionBar.tsx` 머리 주석 가운데 자격을 서버가 가린다는 설명.
- **Completion Criteria**:
  - [x] `App.classButtons.test.tsx`가 직업과 방의 조건, 스탯이 오기 전의 숨김, 경험치와 돈이 모자란 때의 표시를 확인한다
  - [x] 같은 파일이 방을 다시 보내지 않고 `character:stats`만 바꿔도 두 버튼이 바뀌는 것을 확인한다
  - [x] 테스트가 버튼이 없을 때 직접 친 세 명령이 전과 같은 형태로 나가는 것을 확인한다
  - [x] `grep -n '클래스와 무관하게' docs/specs/up-damage.md`가 출력 없이 종료 코드 1로 끝난다
  - [x] 전체 검사 통과
- **Done**: bcf67d51b6ba5fcc389be651a199f2a00c2c78bb
- **Commit**: `feat(client): 수련과 잠력격발을 쓸 수 있을 때만 보인다`
  ```
  수련은 직업에 맞는 수련장에서, 잠력격발은 무적 이상에서 보인다.
  직접 친 명령은 전과 같이 서버가 판정한다.
  ```

### [ ] Story 10: 이야기 상대와 버튼의 조건을 브라우저로 확인한다
- **Type**: tdd
- **Goal**: 실제 서버의 광장에서 대화가 되고, 직업과 방이 바뀔 때 두 버튼이 나타나고 사라지는 것을 e2e가 확인한다.
- **실행 전제**: 실제 서버를 쓰는 e2e는 3000과 27017 포트에 자기 compose 스택을 띄우고 DB를 새로 만든다. 다른 체크아웃의 스택이 포트를 쓰고 있으면 실행하기 전에 멈추고 사용자에게 알린다. 그 스택에는 사용자가 테스트하던 캐릭터가 있을 수 있으므로 확인 없이 내리거나 다시 만들지 않는다.
- **Tasks**:
  - [ ] T10.1 — Add real-server e2e for talking in the plaza
    - 새 파일 `packages/client/e2e/talkPartner.spec.ts`. 시드 캐릭터의 위치가 저장되므로 `suggestions.spec.ts`처럼 `resetStack`으로 시작한다.
    - 1번 방에서 출구 `밑`을 누르면 1001번 방이다. `이야기 상대` 목록에 `계석치무`가 있고 그 행에 `공격`이 없다. `몬스터` 목록에는 없다.
    - `대화`를 누르면 명령 줄 `계석치무 대화`와 `li[data-event-type="talk:replied"]`가 로그에 나오고, 그 줄에 `계석치무`가 있다.
  - [ ] T10.2 — Add fake-server e2e for the conditional buttons
    - 새 파일 `packages/client/e2e/classButtons.spec.ts`. `fakeGameServer.ts`의 `serveGame`과 `makeRoom`, `makeStats`를 쓴다.
    - 직업 1로 보통 방(둘 다 없음) → 직업 1의 수련장(`수련`) → 직업 9(둘 다) → 직업 10(`잠력격발`만) → 보통 방으로 바꿔 본다. `숨어`는 늘 있다.
  - [ ] T10.3 — Preserve existing e2e specs that use the changed panels
    - `suggestions.spec.ts`, `attack.spec.ts`, `suggestionBar.spec.ts`, `overflowFade.spec.ts`를 함께 돌린다. 두 고정 버튼이 빠지면 줄이 짧아져 넘침을 전제로 한 단언이 깨질 수 있다. 가짜 서버를 쓰는 스펙은 픽스처의 직업과 방으로 맞춘다. 실제 서버를 쓰는 `suggestions.spec.ts`의 빈 입력줄 경우는 버튼이 많은 방으로 옮겨 재는 등 넘치는 상태를 다시 만든다. 단언을 약하게 하지 않는다.
  - [ ] T10.4 — List the new e2e specs in the shell doc
    - `docs/specs/transport-shell.md`의 e2e 목록.
- **Completion Criteria**:
  - [ ] compose 스택을 띄우고 `/health`가 `ok`인 상태에서 `pnpm --filter client e2e e2e/talkPartner.spec.ts e2e/classButtons.spec.ts`가 종료 코드 0으로 끝난다. 이 명령은 로컬 개발 스택의 DB를 초기화한다
  - [ ] 같은 상태에서 `pnpm --filter client e2e e2e/suggestions.spec.ts e2e/attack.spec.ts e2e/suggestionBar.spec.ts e2e/overflowFade.spec.ts`가 종료 코드 0으로 끝난다
  - [ ] `grep -nE 'talkPartner|classButtons' docs/specs/transport-shell.md`가 두 파일의 줄을 출력한다
  - [ ] 전체 검사 통과
- **Commit**: `test(client): 이야기 상대와 직업에 따른 버튼을 e2e로 확인한다`
