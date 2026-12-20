# Implementation Plan: chat-channels-and-tell

## Overview

이 계획은 에픽 #37 "E7: 소셜·채널"의 첫 토픽을 구현한다. 플레이어끼리 실시간으로 말을 주고받는 채널을 원본 판정대로 라이브 세션에 연결한다. 순서는 다음과 같다.

1. 상한에 가까운 와이어·표시 파일에서 채팅 스키마와 `chat:said` 표시를 채팅 모듈로 먼저 옮긴다(D15).
2. 채팅 와이어를 develop+1로 올린다. `chat:message.channel`에서 `broadcast`를 빼고 `pose`를 더하며, 새 명령 4개와 새 이벤트 5개를 둔다(D1·D13).
3. 수신 거부 설정 키 `이야기듣기`·`잡담듣기`·`환호듣기`를 shared·server·client에 끝까지 잇는다(G5, D11·D12).
4. 방 채팅에 침묵·빈 본문 거부를 넣는다(D19).
5. 외침을 인접 방에 1홉 전파한다(D6).
6. 잡담·환호를 HP 비용 곡선·레벨·침묵·수신 필터와 함께 전 서버로 보낸다(D2~D5).
7. 이야기·대답·듣기거부를 연결한다(D9·D16·D17).
8. 클라이언트 표시를 고친다(D8).
9. 클라이언트 입력을 해석한다(D20).
10. 기준 문서를 고친다.

`liveWorldWiring.ts`·`sessionFsm.ts`·`assembleDeathSeams.ts`·`roomChannelAdapter.ts`·`character/flags.ts`·`save/*`는 바꾸지 않는다(§3.8).

Story 순서의 근거:
- 클라이언트 분류표(`errorLifetime.ts`·`combatLogFilter.ts`)는 `Record<ServerEvent['type'], …>`이다. 서버 `ChannelDeliveryContext.channel` 비교식과 `options.ts`의 `assertNeverOption`도 와이어와 같은 커밋에서 고쳐야 컴파일된다. 그래서 채팅 와이어는 Story 2, 옵션 와이어는 Story 3에 각각 그 강제 수정과 함께 둔다.
- 프로토콜 번호는 Story 2에서 한 번만 올린다. Story 3의 옵션 와이어 확장은 같은 PR 안이라 다시 올리지 않는다(D13은 PR 단위 규칙이다).
- 수신 거부 필드(`noTells`·`noBroadcast`·`noCheer`)를 Story 3에서 먼저 두므로, 전역 채널(Story 6)과 이야기(Story 7)는 필터를 처음부터 실데이터 필드로 읽는다.
- 서버 기능 Story(4~7)가 클라이언트 Story(8·9)보다 앞선다. 클라이언트가 보내는 명령이 서버에 등록된 뒤에 입력 해석을 연다.

## Spec Reference
> Based on: `docs/topics/chat-channels-and-tell/spec.md` (결정 기록 `docs/topics/chat-channels-and-tell/spec-decisions.md`)

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| account-environment-commands가 develop에 병합됨 — `protocol/accountCommands.ts`·`accountEvents.ts`, `client/components/describeAccountEvent.ts`, `client/commandLine/interpretAccountCommand.ts`, `server/ws/handlers/options.ts`, `PROTOCOL_VERSION = 46`(D14) | #328 | merged (69c34a72) |

- 토픽 브랜치는 그 병합 뒤의 develop에서 만든다. 이 계획의 줄 번호·줄 수는 그 브랜치의 worktree(HEAD `493ba8fc`) 기준이며, 병합본(PR #328, head `2cde64ed`, develop `69c34a72`)과 다를 수 있다. 병합본에서 위치가 바뀌었으면 각 Task의 첫 단계에서 `grep -nE`로 다시 찾는다.
- 이 토픽의 `PROTOCOL_VERSION`은 **브랜치 기준 develop 값 + 1**(예상 47)이다. 병합 전에 develop이 다시 올라가면 D13대로 develop을 병합한 뒤 develop + 1로 고친다. 고칠 곳은 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`다.

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: shared를 바꾼 Story에서는 server·client 테스트와 타입 검사 전에 `pnpm --filter shared build`를 실행한다. bare `shared` import는 `packages/shared/dist`를 쓴다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <file>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다.
- **입력 예시는 SOV**: 마지막 단어가 동사다. `interpretCommandLine`을 거치는 테스트는 `안녕 잡담`·`철수 안녕 얘기`·`철수 듣기거부`·`이야기듣기 설정` 순서로 쓴다.
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`(또는 `-rnE`, `-cE`) 형태로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다(`--include='*.ts'`). 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **동결 파일 diff 0** (스펙 §3.8): 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없어야 한다.
  ```bash
  git diff --exit-code --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/roomChannelAdapter.ts packages/server/src/character/flags.ts packages/server/src/save legacy/muhan data/world packages/port
  ```
- **상한 근접 파일 줄 수** (스펙 §3.9): Story 1 시작 전에 다음 명령의 값을 기준값 B로 Story 1 보고서에 적는다(worktree 기준 예상 736·691·699·745·412).
  ```bash
  wc -l packages/shared/src/protocol/events.ts packages/shared/src/protocol/commands.ts packages/client/src/components/describeEvent.ts packages/server/src/ws/plugin.ts packages/server/src/ws/router.ts
  ```
  - Story 1에서 앞의 세 파일은 엄격히 줄어든다. 그 뒤 Story마다 세 파일이 Story 1 직후 값 + 6을 넘지 않는다. Story 2에서 union 이름이 commands 4개, events 5개 늘어난다.
  - `plugin.ts`는 B + 4 이하이고 750 이하, `router.ts`는 460 이하다.
  - 새 파일은 각각 400줄 미만이다.
  - Story 보고서마다 다섯 값을 적는다.
- **커밋 메시지**: 본문 끝에 `Refs #37`을 둔다. #37은 에픽이므로 `Closes`는 쓰지 않는다.

## Story List

### [x] Story 1: 채팅 와이어·표시를 채팅 모듈로 분리
- **Type**: refactor
- **Goal**: `chat:message`·`chat:emote` 스키마와 `CHAT_EMOTE_MAX`를 `chatCommands.ts`로, `chat:said`를 `chatEvents.ts`로, 클라이언트 `chat:said` 표시를 `describeChatEvent.ts`로 옮겨 상한 근접 파일 세 개를 줄인다. 와이어와 동작은 바뀌지 않는다(D15, 프로토콜 값 유지).
- **Tasks**:
  - [x] T1.1 — Create protocol/chatCommands.ts with chat:message and chat:emote schemas
    - 옮길 것: `commands.ts:19-25`(`CHAT_EMOTE_MAX`와 주석), `:319-337`(두 variant와 주석). export 이름은 `chatMessageCommandSchema`·`chatEmoteCommandSchema`·`CHAT_EMOTE_MAX`다. `channel`은 이 Story에서 `['say', 'yell', 'broadcast']` 그대로 둔다.
    - 새 파일은 `zod`와 `./payloads.js`만 import한다. 머리말 주석은 `accountCommands.ts` 형식(스펙·결정 근거, 등록 방식)을 따른다.
    - `commands.ts` union에는 두 이름만 나열한다. 옮긴 뒤 `commands.ts`에서 쓰이지 않는 import(`CHAT_TEXT_MAX`·`CHAT_TARGET_MAX` 등)를 `grep -nE 'CHAT_(TEXT|TARGET)_MAX' packages/shared/src/protocol/commands.ts`로 확인하고, 남는 사용처가 없으면 지운다.
  - [x] T1.2 — Create protocol/chatEvents.ts with the chat:said schema
    - `events.ts:274-319`의 variant와 주석을 `chatSaidEventSchema`로 옮긴다. `containsForbiddenChatChars`·`containsForbiddenNameChars`와 상한 상수는 새 파일이 import한다. `events.ts`에 남는 사용처를 `grep -nE`로 확인하고, 없으면 import를 지운다.
    - `events.ts` union에는 이름만 나열한다(`accountEvents` 선례).
  - [x] T1.3 — Export the moved schemas from protocol/index.ts
    - `accountCommands`·`accountEvents` export 블록 옆에 두 블록을 더한다. `index.test.ts`에 새 이름 3개(`chatMessageCommandSchema`·`chatEmoteCommandSchema`·`chatSaidEventSchema`)의 `toBeDefined` 단언을 더한다.
  - [x] T1.4 — Move chat:said rendering to components/describeChatEvent.ts and delegate
    - 옮길 것: `describeEvent.ts:102-106`(머리 주석)과 `describeChatSaid`(:679-682)를 옮기고, `chatSaidParts` import를 새 파일로 옮긴다. 새 함수 `describeChatEvent(event: ServerEvent): string | undefined`를 둔다(`describeAccountEvent` 선례).
    - `describeEvent`의 `chat:said` if(:338-340)를 `const chatText = describeChatEvent(event); if (chatText !== undefined) return chatText` 한 묶음으로 바꾼다. 머리말에 "채팅 발화·채널 결과 문구는 describeChatEvent.ts가 맡는다" 한 줄을 남긴다. `chatSaidParts.ts`·`ChatSaidLine.tsx`는 바꾸지 않는다.
  - [x] T1.5 — Run existing chat tests unchanged and verify line counts
    - `events.chat.test.ts`·`commands.test.ts`·`describeEvent.chat.test.ts`·`describeEvent.test.ts`·`EventLog.test.tsx`·`server/src/ws/handlers/chat.test.ts`를 고치지 않고 통과시킨다. 이것이 동작 보존의 증명이다.
- **Completion Criteria**:
  - [x] `grep -nE "z.literal\('chat:message'\)" packages/shared/src/protocol/commands.ts`가 exit 1이고 출력이 없다. 같은 패턴이 `packages/shared/src/protocol/chatCommands.ts`에서는 1줄 나온다
  - [x] `grep -nE "z.literal\('chat:said'\)" packages/shared/src/protocol/events.ts`가 exit 1이고 출력이 없다. 같은 패턴이 `packages/shared/src/protocol/chatEvents.ts`에서는 1줄 나온다
  - [x] 와이어 무변경 — `git diff --exit-code "$(git merge-base origin/develop HEAD)" -- packages/shared/src/protocol/version.ts`가 exit 0이다
  - [x] 기존 채팅 테스트 무변경 — `git diff --exit-code --name-only HEAD -- packages/shared/src/protocol/events.chat.test.ts packages/shared/src/protocol/commands.test.ts packages/client/src/components/describeEvent.chat.test.ts packages/client/src/components/describeEvent.test.ts packages/client/src/components/EventLog.test.tsx packages/server/src/ws/handlers/chat.test.ts`가 exit 0이고 출력이 없다. 이 파일들은 모두 통과한다
  - [x] `wc -l` 기준으로 `events.ts`·`commands.ts`·`describeEvent.ts`가 각각 B보다 작다(엄격히 감소). 세 값을 Story 보고서에 적는다
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter client type-check`가 exit 0이다
  - [x] `pnpm --filter shared lint`·`pnpm --filter client lint`가 exit 0이다
  - [x] `pnpm --filter shared test`·`pnpm --filter server test`·`pnpm --filter client test`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
  - [x] `git diff -U0` 기준으로 `commands.ts`·`events.ts`·`describeEvent.ts`의 hunk는 옮긴 블록 삭제, import, union 이름, 위임 줄뿐이다(전체 포맷 변경 없음)
- **Done**: 2d70e506905070efab25b86f1995c8c4787d7dee
- **Commit**: `refactor(shared): 채팅 와이어와 표시를 채팅 모듈로 옮긴다`
  ```
  commands.ts·events.ts·describeEvent.ts가 800줄 상한에 가까워 방 채팅 명령,
  감정표현 명령, 채팅 발화 이벤트와 그 표시를 chatCommands.ts·chatEvents.ts·
  describeChatEvent.ts로 옮긴다. 원래 파일에는 union 등록과 위임만 남는다.
  와이어와 동작은 그대로다.

  Refs #37
  ```

### [x] Story 2: 채팅 와이어 확장과 프로토콜 develop+1
- **Type**: tdd
- **Goal**: 와이어와 함께 강제되는 서버·클라이언트 수정을 한 커밋에 둔다.
  - `chat:message.channel`을 `say|yell|pose`로 바꾼다(`broadcast` 삭제).
  - `chat:said.channel`에 `pose`·`cheer`를 더한다.
  - 명령 `chat:global`·`chat:tell`·`chat:reply`·`chat:ignore`와 이벤트 `chat:yellEchoed`·`chat:tellSent`·`chat:told`·`chat:ignoreList`·`chat:ignoreChanged`를 둔다.
  - `PROTOCOL_VERSION`을 develop + 1로 올린다.
  - 강제 수정: 서버 방 채널의 `broadcast` 갈래 삭제와 `pose` 매핑, 클라이언트 분류표 5행(D1·D4·D7·D13).
- **Tasks**:
  - [x] T2.1 — Write failing shared contract tests for the chat wire
    - 새 `chatCommands.test.ts`:
      - `chat:message`는 `say`·`yell`·`pose`를 통과시키고 `broadcast`를 거부한다.
      - `chat:global`은 `broadcast`·`cheer`를 통과시키고, `shout`, 빈 text, `CHAT_TEXT_MAX + 1`자 text를 거부한다.
      - `chat:tell`은 `target`이 `CHARACTER_NAME_MAX`이면 통과, + 1이면 거부, 빈 target·빈 text도 거부한다.
      - `chat:reply`는 text가 필수다. `chat:ignore`는 `{type}`·`{type, target}`을 통과시킨다.
      - 네 명령 모두 모르는 키(`{…, extra: 1}`)를 거부한다(strict).
    - `git mv packages/shared/src/protocol/events.chat.test.ts packages/shared/src/protocol/chatEvents.test.ts`로 옮기고 기존 단언은 그대로 둔다. 다음 단언을 더한다.
      - `chat:said`의 `pose`·`cheer`가 통과한다.
      - `chat:told`의 `speakerName: null`이 통과한다.
      - `chat:yellEchoed.text`·`chat:tellSent.text`·`chat:told.text`에 제어문자(`\u0007`)가 있으면 거부한다.
      - `chat:tellSent.targetName`·`chat:ignoreChanged.name`·`chat:ignoreList.names[i]`에 ZWJ(`\u200d`)가 있으면 거부한다.
      - `chat:ignoreChanged.change`는 `added`·`removed`만 받는다.
      - `chat:ignoreList{names: []}`가 통과한다.
      - 다섯 이벤트 모두 `correlationId`와 모르는 키를 거부한다.
    - `commands.test.ts`의 `chat:message` broadcast 통과 케이스를 거부 케이스로 바꾼다(D1 근거 주석).
    - `version.test.ts`·`index.test.ts`의 버전 단언을 develop + 1로 바꾸고, 새 스키마 이름 9개의 `toBeDefined` 단언을 더한다.
  - [x] T2.2 — Extend chat schemas, register them, and bump PROTOCOL_VERSION
    - `chatCommands.ts`: `chatMessageCommandSchema.channel = z.enum(['say', 'yell', 'pose'])`. 새 스키마 네 개를 둔다. `chatGlobalCommandSchema{channel: z.enum(['broadcast', 'cheer']), text, id?}`, `chatTellCommandSchema{target: 1..CHARACTER_NAME_MAX, text, id?}`, `chatReplyCommandSchema{text, id?}`, `chatIgnoreCommandSchema{target?, id?}`. 모두 strict이고 text는 1..`CHAT_TEXT_MAX`다.
    - `chatEvents.ts`: `chat:said.channel = ['say', 'yell', 'pose', 'emote', 'broadcast', 'cheer']`. 이벤트 다섯 개를 더한다. 본문 refine(`containsForbiddenChatChars`)과 이름 refine(`containsForbiddenNameChars`)은 파일 내부 빌더 두 개로 모아 중복을 줄인다(`chat:said` 기존 메시지 문구는 유지).
    - `commands.ts`·`events.ts` union에 이름만 등록한다. `index.ts`에서 export한다.
    - `version.ts`를 develop + 1로 올린다. 주석에 이 토픽 사유와 D13 재번호 규칙을 적는다.
  - [x] T2.3 — Write failing server tests for the narrowed room channel set
    - `handlers/chat.test.ts`: `chat:message{pose}`가 deliver 컨텍스트 `channel: 'pose'`가 되고 `releaseStealth`가 1회 불린다(D7, say와 같다). broadcast 전용 케이스(은신 해제 안 함)는 지운다.
    - `channelPort.test.ts`: `CHANNEL_METADATA`의 키가 정확히 `say`·`yell`·`pose`·`emote`이다(`broadcast`의 `dailyLimit: 10` 선언 삭제, D4).
    - `roomChannelPortAssembly.test.ts`: `pose` 발화가 투명 화자를 가린다(say와 같다). broadcast 가림 예외 케이스는 지운다. 전역 채널의 가림 없음은 Story 6이 `globalChatBroadcast.test.ts`에서 고정한다.
    - `permissivePermissionAdapter.test.ts`·`invisibleNameMasking.integration.test.ts`: `chat:message{broadcast}`를 쓰는 케이스를 `say`·`yell`로 바꾸거나, broadcast 전용 단언이면 지운다. 지운 단언과 그 대체 위치(Story 6)를 Story 보고서에 적는다.
    - 기존 `router` 테스트 파일에 단언을 더한다. 무-deps 레지스트리에서 `chat:global`·`chat:tell`·`chat:reply`·`chat:ignore`는 `unknown_type`이다(등록은 Story 6·7).
  - [x] T2.4 — Narrow ChannelDeliveryContext and remove the broadcast branches
    - `channelPort.ts`: `channel: 'say' | 'yell' | 'pose' | 'emote'`. `CHANNEL_METADATA`에서 `broadcast`를 지우고 `pose: { audience: 'room', … }`를 더한다. 주석의 "broadcast.gate.minLevel=20" 문단은 "전역 채널은 ChannelPort를 거치지 않는다(D1·D2)"로 바꾼다.
    - `handlers/chat.ts`: `releasesStealth`를 "모든 `chat:message`와 `chat:emote`"로 단순화한다. 머리 주석의 broadcast 문단을 지운다. 매핑에서 `chat:message.channel`을 그대로 싣는다(`pose` 포함).
    - `roomChannelPortAssembly.ts`: `createSpeakerMask`의 `ctx.channel === 'broadcast'` 갈래와 머리 주석의 잡담 문단을 지운다.
  - [x] T2.5 — Classify the five new events in client tables
    - `transport/errorLifetime.ts`: `chat:tellSent`·`chat:ignoreList`·`chat:ignoreChanged`는 본인 조작 결과라 `true`, `chat:told`·`chat:yellEchoed`는 남이 일으킨 통지라 `false`다(`chat:said: false` 선례).
    - `components/combatLogFilter.ts`: 다섯 개 모두 `false`다. 두 테스트의 열거와 fixture를 갱신한다.
- **Completion Criteria**:
  - [x] T2.1·T2.3 테스트를 구현 전에 실행해 실패(RED)를 확인했다. 구현 뒤 `pnpm --filter shared exec vitest run src/protocol`과 `pnpm --filter server exec vitest run src/ws/handlers/chat.test.ts src/ws/channelPort.test.ts src/ws/roomChannelPortAssembly.test.ts src/ws/permissivePermissionAdapter.test.ts src/ws/invisibleNameMasking.integration.test.ts`가 exit 0이다
  - [x] 버전이 기준 develop 값 + 1이다 — 다음 두 줄이 1줄을 출력한다
    ```bash
    base=$(git show "$(git merge-base origin/develop HEAD)":packages/shared/src/protocol/version.ts | sed -nE 's/^export const PROTOCOL_VERSION = ([0-9]+)$/\1/p')
    grep -nE "^export const PROTOCOL_VERSION = $((base + 1))$" packages/shared/src/protocol/version.ts
    ```
  - [x] `grep -nE "channel: z.enum\(\['say', 'yell', 'pose'\]\)" packages/shared/src/protocol/chatCommands.ts`가 1줄이다
  - [x] 방 채널 서버 코드에 broadcast가 없다 — `grep -nE "'broadcast'" packages/server/src/ws/channelPort.ts packages/server/src/ws/handlers/chat.ts packages/server/src/ws/roomChannelPortAssembly.ts`가 exit 1이고 출력이 없다
  - [x] 새 명령은 아직 등록되지 않았다 — `grep -nE "'chat:(global|tell|reply|ignore)'" packages/server/src/ws/router.ts`가 exit 1이고 출력이 없다
  - [x] `pnpm --filter shared build` 뒤 shared·server·client 세 패키지의 type-check·lint·test가 모두 exit 0이다
  - [x] 공통 지침의 줄 수 기준과 동결 파일 diff 0 명령을 만족한다
  - [x] `git diff -U0` 기준으로 기존 파일의 hunk가 위 Task 범위뿐이다(전체 포맷 변경 없음)
- **Done**: 717452c5224d0d6d02c8e6d8ebd64aa4df3f8c85
- **Commit**: `feat(shared): 전역·개인 채팅 와이어를 추가하고 프로토콜을 올린다`
  ```
  방 채팅 채널에서 잡담(broadcast)을 빼고 표현(pose)을 더하며, 잡담·환호
  명령, 이야기·대답·듣기거부 명령과 그 결과 이벤트, 외침 인접 전파 이벤트를
  신설한다. 채팅 발화 이벤트 채널에 표현·환호를 더한다. 방 채팅 채널 축소가
  하위 비호환이라 프로토콜을 올린다.

  서버 방 채널 포트와 채팅 핸들러에서 잡담 갈래와 그 가림 예외를 지우고,
  클라이언트 오류 수명·전투 로그 분류표에 새 이벤트를 넣는다.

  Refs #37
  ```

### [x] Story 3: 수신 거부 설정 키 — 이야기듣기·잡담듣기·환호듣기
- **Type**: tdd
- **Goal**: 캐릭터 문서에 optional `noTells`·`noBroadcast`·`noCheer`를 둔다. 동작은 다음과 같다(G5, D11·D12, 리뷰 노트 b).
  - `설정 이야기듣기|잡담듣기|환호듣기`는 필드를 토글하고, 설정 목록에 세 줄을 더한다.
  - `해제 이야기듣기거부|잡담듣기거부`는 필드를 끈다.
  - 클라이언트 키 해석은 `interpretAccountCommand.ts`에 더한다.
- **Tasks**:
  - [x] T3.1 — Confirm original flag_list and set/clear texts with iconv
    - `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command5.c | sed -n '843,1066p'`로 원문을 확인한다. 확인할 것은 다음과 같다.
      - `flag_list`에서 세 줄의 위치(도망수치·패거리귀환 줄과의 상대 순서)와 서식(머리 공백, 콜론 위치, `" 설정 "`/`"미설정"`).
      - 설정 키 비교 방식(완전 일치인지 접두인지).
      - `해제 잡담듣기거부`(c5:993-996)·`해제 이야기듣기거부`(c5:1045-1048) 문구, 환호 해제 미지정(c5:1062).
    - 확인한 원문 줄을 Story 보고서에 적는다.
  - [x] T3.2 — Write failing shared tests for refusal keys and fields
    - `commands.options.test.ts`:
      - `optionKeySchema`가 6키를 받는다.
      - setOption `tells`·`broadcast`·`cheer`는 통과하고 `{option: 'tells', value: 1}`은 거부한다(기존 refine).
      - clearOption `tells`·`broadcast`는 통과하고 `cheer`는 거부한다.
    - `events.options.test.ts`:
      - `character:options`에 `tells`·`broadcast`·`cheer` boolean이 필수다. 누락이나 문자열이면 거부한다.
      - `character:optionCleared`는 `tells`·`broadcast`를 통과시키고 `cheer`를 거부한다.
      - `character:optionSet{option: 'tells', outcome: 'set'}`은 거부한다(option 고정).
    - `schema/character.test.ts`: 세 필드는 true·false·키 부재를 통과시키고 `'yes'`·`1`을 거부한다.
  - [x] T3.3 — Add refusal keys, list fields, and character fields to shared schemas
    - `accountCommands.ts`:
      - `optionKeySchema = z.enum(['wimpy', 'familyRecall', 'manualAttack', 'tells', 'broadcast', 'cheer'])`. 주석에 PIGNOR(35)·PNOBRD(3)·PNOBR2(50) 대응과 토글 의미(D12)를 적는다.
      - `export const clearableOptionKeySchema = optionKeySchema.exclude(['cheer'])`(환호 해제 키 없음, c5:1062)를 두고 `clearOptionCommandSchema.option`이 이를 쓴다.
    - `accountEvents.ts`:
      - `character:options`에 `tells`·`broadcast`·`cheer: z.boolean()`을 더한다. 듣는 중이면 true, 즉 필드가 꺼져 있으면 true다.
      - `character:optionCleared.option`은 `clearableOptionKeySchema`다.
      - `character:optionSet.option`은 `z.enum(['familyRecall', 'manualAttack'])`로 고정한다. 기존 `exclude(['wimpy'])`는 새 키까지 받아들이기 때문이다.
    - `schema/character.ts`: `familyRecall` 아래에 세 필드를 optional boolean으로 둔다. 주석은 "PIGNOR/PNOBRD/PNOBR2 — 키 부재 = 꺼짐(듣는다), D11"이다. `schemaVersion`은 그대로이고 backfill도 하지 않는다.
  - [x] T3.4 — Write failing server tests for toggle and clear branches
    - `ws/handlers/options.test.ts`에 더한다.
      - `tells` 설정을 두 번 하면 키 부재 → `noTells: true` → `false`로 토글한다. 매번 register·마킹이 각 1회이고, 응답은 `[character:options{…, tells: false, …}]`(첫 번째), `tells: true`(두 번째)다.
      - `broadcast`·`cheer`도 같은 토글이다.
      - `tells`·`broadcast` 해제는 키 부재와 `true` 두 경우 모두 확정 1회이고, 문서는 `false`, 응답은 `[character:optionCleared{option}]`이다.
      - 기존 케이스의 `character:options` 기대값에 세 필드를 반영한다.
    - `character/personalityFlags.test.ts`: `setChannelRefusal(c, 'noTells', true)`가 새 객체를 돌려주고 원본은 불변이다. `false`는 키를 `false`로 남긴다.
    - `repo/characterSchemas.test.ts`: patch에 세 필드를 boolean으로 통과시키고 문자열은 거부한다(`dmInvisible` it.each 행 추가).
    - `world/markCharacterDirty.test.ts`: 스냅샷이 세 필드를 싣는다(코드 변경 없이 rest spread로 통과해야 한다).
    - `ws/liveWorldWiring.options.test.ts`의 `character:options` 기대값에 세 필드를 더한다. 파일명만 같고 `liveWorldWiring.ts`는 동결이다.
  - [x] T3.5 — Implement refusal setters and option branches in options.ts
    - `character/personalityFlags.ts`: `setChannelRefusal(c, field: 'noTells' | 'noBroadcast' | 'noCheer', on: boolean): Character`. JSDoc에 호출처가 설정·해제 핸들러이고 읽는 곳이 전역 채널·이야기 핸들러이며 `composeCharacterFlags`에 넣지 않는다는 점(§3.8)을 적는다.
    - `repo/characterSchemas.ts`: patch 스키마에 세 필드를 더한다.
    - `ws/handlers/options.ts`:
      - `optionsEvent`에 `tells: c.noTells !== true`, `broadcast: c.noBroadcast !== true`, `cheer: c.noCheer !== true`를 더한다.
      - setOption switch에 세 case(토글 + `commit` + `[optionsEvent(updated)]`)를 더한다.
      - clearOption switch에 `tells`·`broadcast` case를 더한다.
      - `assertNeverOption`은 유지한다. 머리 주석의 출력 범위 문단에 세 키를 더한다.
  - [x] T3.6 — Render the three list lines and two cleared texts on the client
    - `components/describeAccountEvent.ts`:
      - `describeCharacterOptions`에 세 줄을 T3.1에서 확인한 원본 순서·서식으로 더한다. 꺼져 있으면(듣는 중, true) `" 설정 "`, 켜져 있으면 `"미설정"`이다.
      - `OPTION_CLEARED_TEXT`에 `tells: '이제부터 개인적인 이야기를 듣습니다.'`, `broadcast: '이제부터 잡담을 듣습니다.'`를 더한다.
      - 머리 주석에 원문 위치를 적는다.
    - `describeAccountEvent.test.ts`: 세 줄(정렬 공백 포함)과 해제 문구 두 개를 단언한다.
    - 기존 `character:options` fixture에 `tells: true, broadcast: true, cheer: true`를 더한다(`grep -rnE "type: 'character:options'" packages/client/src --include='*.ts' --include='*.tsx'`로 찾는다). 새 스키마는 세 필드가 없는 프레임을 거부한다.
  - [x] T3.7 — Map the refusal keys in interpretAccountCommand
    - `interpretAccountCommand.ts`의 단일 `OPTION_KEYS`를 둘로 나눈다.
      - `SET_OPTION_KEYS`: 도망수치·패거리귀환·수동공격, `이야기듣기 → tells`, `잡담듣기 → broadcast`, `환호듣기 → cheer`.
      - `CLEAR_OPTION_KEYS`: 도망수치·패거리귀환·수동공격, `이야기듣기거부 → tells`, `잡담듣기거부 → broadcast`. 타입은 `character:clearOption`의 option이다.
    - `interpretAccountCommand.test.ts`를 다음처럼 바꾼다.
      - `이야기듣기 설정` → `{setOption, option: 'tells'}`, `잡담듣기 설정` → `broadcast`, `환호듣기 설정` → `cheer`.
      - `잡담듣기거부 해제` → `{clearOption, option: 'broadcast'}`, `이야기듣기거부 해제` → `tells`.
      - `환호듣기거부 해제`·`잡담듣기 해제` → `reject('잘못 지정되었습니다.')`.
      - `이야기듣기거부 설정` → `{setOption}`(option 없음, 미지정 키 = 목록).
      - `색 설정`·`색 해제` 케이스는 유지한다.
- **Completion Criteria**:
  - [x] T3.2·T3.4 테스트를 구현 전에 실행해 실패(RED)를 확인했다. 구현 뒤 `pnpm --filter shared exec vitest run src/protocol src/schema/character.test.ts`, `pnpm --filter server exec vitest run src/ws/handlers/options.test.ts src/character/personalityFlags.test.ts src/repo/characterSchemas.test.ts src/world/markCharacterDirty.test.ts src/ws/liveWorldWiring.options.test.ts`, `pnpm --filter client exec vitest run src/components/describeAccountEvent.test.ts src/commandLine`가 exit 0이다
  - [x] T3.1 원문 확인 결과(세 줄 서식·위치, 키 비교 방식, 해제 문구)를 Story 보고서에 적었다
  - [x] `grep -nE "exclude\(\['cheer'\]\)" packages/shared/src/protocol/accountCommands.ts`가 1줄이다. `grep -nE "z.enum\(\['familyRecall', 'manualAttack'\]\)" packages/shared/src/protocol/accountEvents.ts`도 1줄이다
  - [x] `markCharacterDirty.ts` 무변경 — `git diff --exit-code --name-only HEAD -- packages/server/src/world/markCharacterDirty.ts`가 exit 0이고 출력이 없다. `flags.ts`는 동결 명령이 확인한다
  - [x] 낡은 fixture 없음 — `grep -rnE "type: 'character:options', wimpy: [^,}]+, familyRecall: (true|false) \}" packages --include='*.ts' --include='*.tsx'`가 exit 1이고 출력이 없다
  - [x] 버전은 Story 2 값 그대로다 — `git diff --exit-code HEAD -- packages/shared/src/protocol/version.ts`가 exit 0이다
  - [x] `pnpm --filter shared build` 뒤 shared·server·client 세 패키지의 type-check·lint·test가 모두 exit 0이다
  - [x] 공통 지침의 줄 수 기준과 동결 파일 diff 0 명령을 만족한다
  - [x] `git diff -U0` 기준으로 기존 파일의 hunk가 위 Task 범위뿐이다(전체 포맷 변경 없음)
- **Done**: bdd06a3c7b419a5c4faa3d2ed0b8fac66fe2b559
- **Commit**: `feat(server): 이야기·잡담·환호 듣기 설정과 해제를 연결한다`
  ```
  캐릭터 문서에 이야기·잡담·환호 수신 거부 필드(원본 PIGNOR·PNOBRD·PNOBR2)를
  두고, 설정 키 이야기듣기·잡담듣기·환호듣기는 원본처럼 토글하며 설정 목록에
  세 줄을 원문 서식으로 더한다. 해제 키 이야기듣기거부·잡담듣기거부는 끄고
  원문 문구를 낸다. 환호는 원본처럼 해제 키가 없다.

  Refs #37
  ```

### [x] Story 4: 방 채팅의 침묵·빈 본문 거부
- **Type**: tdd
- **Goal**: `말`·`외쳐`·`표현`은 빈 본문이면 원문으로 거부하고, PSILNC면 은신 해제 **전에** 원문으로 거부한다. `감정표현`은 은신 해제 **뒤에** PSILNC를 원문으로 거부한다. `ChatCommandDeps.resolveActorFlags`는 optional이고, 미주입이면 플래그 없음으로 폴백한다(G2, D19, 리뷰 노트 c).
- **Tasks**:
  - [x] T4.1 — Create chat/chatMessages.ts with room chat rejection texts
    - `packages/server/src/chat/chatMessages.ts`(신규): `ROOM_CHAT_MESSAGES`에 빈 본문 원문(말 `뭘 말하고 싶으세요?`, 외쳐 `무슨말을 외치려구요?`, 표현 `무슨말을 표현하시려구요?`)과 침묵 원문을 둔다. 침묵 원문은 말 `말을 해 보았지만 이 방 밖의 사람들은 들리지 않는듯 하군요.`, 외쳐 `당신의 목소리가 너무 약해서 외칠수 없습니다.`, 표현 `당신은 지금당장 그것을 할 수 없습니다.`, 감정표현 `한마디도 할수 없습니다!`다. 각 상수 주석에 원본 줄(§1.1.1)을 적는다. Story 6·7이 같은 파일에 상수를 더한다.
  - [x] T4.2 — Write failing chat handler tests for empty body and silence
    - `ws/handlers/chat.test.ts`에 더한다.
      - `say`·`yell`·`pose`가 정규화 뒤 빈 본문이면 `error{rule_rejected, <채널별 원문>, correlationId: id}`이고, `releaseStealth`와 deliver는 0회다.
      - PSILNC 플래그를 내는 `resolveActorFlags`이면 채널별 침묵 원문이고, `releaseStealth`와 deliver는 0회다.
      - 빈 본문이면서 침묵이면 빈 본문 원문이 먼저 나온다(§3.3 1).
      - `chat:emote`이고 침묵이면 `releaseStealth` 1회 뒤 `한마디도 할수 없습니다!`이고, deliver는 0회다.
      - `chat:emote` 빈 별칭은 지금처럼 조용히 버린다(`undefined`, D19 감정표현 예외).
      - 클래스 예외는 없다. class 12 캐릭터도 PSILNC면 거부한다.
      - `resolveActorFlags` 미주입(3-인자 팩토리)이면 침묵 판정 없이 전달한다.
      - 화자 이름 미해석은 지금처럼 응답 없이 전달하지 않는다.
  - [x] T4.3 — Implement judgments in createChatHandler with optional flag resolver
    - `createChatHandler(channelPort, resolveSpeakerName, releaseStealth = noReleaseStealth, resolveActorFlags = noActorFlags)`. `export const noActorFlags: ResolveActorFlags = () => ''`를 같은 파일에 둔다(`noReleaseStealth` 선례). 반환 타입은 `ServerEvent | undefined`다.
    - 흐름은 §3.3 1이다. say·yell·pose는 정규화 → 빈 본문 → PSILNC → 은신 해제 → 이름 해석 → 전달 순서다. emote는 은신 해제 → PSILNC → 정규화·이름 해석 → 전달 순서다. 머리 주석의 "포트 chat에는 침묵 검사가 없어" 문단과 "fire-and-forget이라 항상 undefined" 문장을 새 흐름으로 고친다.
    - `router.ts`: `ChatCommandDeps.resolveActorFlags?: ResolveActorFlags`(JSDoc "미주입이면 `noActorFlags`")를 두고, `createChatHandler`에 `deps?.chat?.resolveActorFlags ?? noActorFlags`를 넘긴다.
    - `commandRegistryDeps.ts`의 wiring 갈래 `chat`에 `resolveActorFlags: wiring.castDeps.resolveActorFlags`를 더한다(시전 deps와 같은 참조). 묶음 없는 갈래는 그대로 둔다.
  - [x] T4.4 — Pin the flag resolver wiring with reference-equality tests
    - `commandRegistryDeps` 테스트(없으면 `ws/commandRegistryDeps.test.ts` 신설): 반환 `chat.resolveActorFlags`가 입력 `castDeps.resolveActorFlags`와 `toBe`다. 묶음 없는 갈래(`wiring === undefined`)의 `chat`에는 `resolveActorFlags` 키가 없다.
    - 기존 router 테스트 파일: `chat` deps 없이 만든 레지스트리에서 PSILNC 판정 없이 `chat:message{say}`가 `handled`로 끝난다(이름 미해석이라 이벤트 0개).
- **Completion Criteria**:
  - [x] T4.2 테스트를 구현 전에 실행해 실패(RED)를 확인했다. 구현 뒤 `pnpm --filter server exec vitest run src/ws/handlers/chat.test.ts src/ws/commandRegistryDeps.test.ts`와 기존 router 테스트 파일이 exit 0이다
  - [x] `grep -nE 'resolveActorFlags\?: ResolveActorFlags' packages/server/src/ws/router.ts`가 1줄이다(optional 의존)
  - [x] `grep -nE 'export const noActorFlags' packages/server/src/ws/handlers/chat.ts`가 1줄이다
  - [x] `pnpm --filter server type-check`·`lint`·`test`가 exit 0이다
  - [x] 공통 지침의 줄 수 기준과 동결 파일 diff 0 명령을 만족한다
- **Done**: 41ebc6eb4c71aeae5d1d90d5aab30427c7be37db
- **Commit**: `feat(server): 방 채팅이 침묵과 빈 본문을 원문으로 거부한다`
  ```
  말·외쳐·표현은 빈 본문과 침묵 상태를 원본 문구로 거부하고, 침묵이면 은신도
  풀지 않는다. 감정표현은 원본처럼 은신을 먼저 푼 뒤 침묵을 거부한다. 침묵은
  다른 명령과 같은 캐릭터 플래그 합성으로 읽고, 플래그 출처가 없는 조립에서는
  침묵이 아닌 것으로 본다.

  Refs #37
  ```

### [x] Story 5: 외침 인접 방 1홉 전파
- **Type**: tdd
- **Goal**: `yell` 발화를 방에 fan-out한 뒤, 발화자 방의 출구가 가리키는 방 중에서 중복과 현재 방을 뺀 인접 방의 점유자에게 `chat:yellEchoed{text}`를 보낸다. 닫힌 문도 포함한다. 못 찾은 방은 건너뛴다(G2, D6).
- **Tasks**:
  - [x] T5.1 — Write failing tests for the adjacent-room yell echo
    - `ws/roomChannelPortAssembly.test.ts`:
      - 출구 3개(2개는 같은 방 B, 1개는 현재 방 A)가 있으면 B의 점유자 각자에게 `{type: 'chat:yellEchoed', text}`가 정확히 1회 간다.
      - A의 점유자는 `chat:said`만 받고 `chat:yellEchoed`는 받지 않는다.
      - 닫힌 문 플래그가 있는 출구의 방도 받는다.
      - `resolveRoomById`가 `undefined`인 방은 건너뛰고 나머지 방은 받는다.
      - `say`·`pose`·`emote`는 인접 전파가 없다.
      - 발화자 방이 미해석이면 아무것도 보내지 않는다.
      - 투명 화자의 외침도 인접 방에는 익명 이벤트 그대로다(화자 필드 없음).
  - [x] T5.2 — Implement the yell echo with resolveRoomById in assembleRoomChannelPort
    - `RoomChannelPortDeps.resolveRoomById: (roomId: number) => RoomNode | undefined`를 필수로 더한다. 먼저 `grep -rnE 'assembleRoomChannelPort|RoomChannelPortDeps' packages/server/src --include='*.ts'`로 호출처를 모두 찾고 테스트 fixture를 갱신한다. `liveWorldWiring.ts`는 재노출만 하므로 바꾸지 않는다.
    - `deliver`: 기존 방 fan-out 뒤 `ctx.channel === 'yell'`이면 `adjacentRoomIds(room)`을 계산한다. 이 값은 `room.exits`의 `targetRoomId`에서 `room.roomId`를 빼고 `Set`으로 중복을 지운 결과다. 각 방의 `occupants`(발화자 제외)에게 `sendToCharacter`로 보낸다. 머리 주석에 원본 c6:56-63과 D6(중복·되돌이 출구 제외, 문 상태 무시)을 적는다.
    - `plugin.ts`의 `assembleRoomChannelPort<WebSocket>({ … })` 인자에 `resolveRoomById: wiring.resolveRoomById,` 한 줄을 더한다.
  - [x] T5.3 — Add a live-world yell integration test on the real room graph
    - 새 `ws/yellLiveWorld.integration.test.ts` — `pluginLiveWorld.test.ts` 하네스(`buildApp({ liveWorldDeps })`·`injectAuthedWS`·`enterCommandState`)를 쓴다.
      - "데이터 전제"에 `loadWorldGraph()`에서 고른 방 A와 그 출구 대상 방 B를 고정한다.
      - A의 화자가 `chat:message{yell, text: '도와줘'}`를 보내면 B의 소켓은 `chat:yellEchoed{text: '도와줘'}`를 받고, A의 다른 소켓은 `chat:said{channel: 'yell'}`을 받는다.
      - 침묵 상태(`statusEffects.silence`가 활성인 fixture)의 외침은 `error{rule_rejected, '당신의 목소리가 너무 약해서 외칠수 없습니다.'}`이고 B는 아무것도 받지 않는다.
    - 하네스가 두 번째 계정을 열 수 없으면 방 송신 seam 스파이로 단언하고, 그 사유를 Story 보고서에 적는다.
- **Completion Criteria**:
  - [x] T5.1 테스트를 구현 전에 실행해 실패(RED)를 확인했다. 구현 뒤 `pnpm --filter server exec vitest run src/ws/roomChannelPortAssembly.test.ts src/ws/yellLiveWorld.integration.test.ts`가 exit 0이다
  - [x] `git diff -U0 "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/plugin.ts`의 추가 줄이 이 Story에서 `resolveRoomById: wiring.resolveRoomById,` 1줄 늘었다. 삭제 줄은 없다
  - [x] `grep -nE "chat:yellEchoed" packages/server/src/ws/roomChannelPortAssembly.ts`가 1줄 이상이다
  - [x] `pnpm --filter server type-check`·`lint`·`test`가 exit 0이다
  - [x] 공통 지침의 줄 수 기준(`plugin.ts` ≤ 750)과 동결 파일 diff 0 명령(`roomChannelAdapter.ts`·`liveWorldWiring.ts` 포함)을 만족한다
- **Done**: 5d4e67d9e0c7727292a80076f16c41ee42dfc832
- **Commit**: `feat(server): 외침을 인접 방에 익명으로 전한다`
  ```
  외침은 방 안 사람에게 발화로 가고, 현재 방의 출구가 가리키는 인접 방
  사람에게는 화자 없이 "누군가가 외쳤다"는 이벤트로 간다. 같은 방으로 가는
  출구가 여럿이어도 한 번만 보내고 현재 방으로 돌아오는 출구는 뺀다. 문이
  닫혀 있어도 들린다.

  Refs #37
  ```

### [x] Story 6: 잡담·환호 전역 채널 — 비용 곡선·레벨·침묵·수신 필터
- **Type**: tdd
- **Goal**: `chat:global{channel}`이 §1.1.1 잡담·환호 1·3~9를 판정한다.
  - 접속 단위 `lastGlobalAt`으로 비용 곡선을 고르고, 전투상태 hp에서 차감해 `commitRefreshedCharacter`로 확정한다.
  - 라이브 접속자 중 수신 거부가 아닌 전원(발화자 포함)에게 가림 없는 `chat:said`를 보낸다(G3, D2·D3·D5·D8·D9).
- **Tasks**:
  - [x] T6.1 — Write failing tests for globalChatCost
    - `chat/globalChatCost.test.ts`(스펙 §3.10):
      - class 0 기준으로 t = 0 → 60, 29 → 2, 30 → 2, 31 → 2, −1 → 2다.
      - class 9·level 60·t 0 → 120, class 10·level 30·t 10 → 51이다.
      - class 8은 가중이 없고, class 11은 함수가 값만 돌려준다(면제는 호출자 몫).
      - `DC_TABLE`은 길이 31이고 원문 값과 같다.
  - [x] T6.2 — Implement chat/globalChatCost.ts
    - `DC_TABLE`(c4:501-504)과 `globalChatCost({ secondsSinceLast, level, classId }): number`를 둔다. `t < 0 || t > 30`이면 2, 아니면 `DC_TABLE[t]`다. `INVINCIBLE <= classId < SUB_DM`이면 `cost + Math.floor(cost * level / 60)`이다. 상수는 `combat/constants.ts`에서 import한다.
  - [x] T6.3 — Write failing tests for the chat session store and connection resolver
    - `ws/chatSessionState.test.ts`:
      - 새 연결의 상태는 `{ ignored: [], replyTo: null, lastGlobalAt: null }`이다.
      - `update(ctx, patch)`는 새 객체를 저장하고 이전 객체는 불변이다.
      - 서로 다른 `ConnectionContext`는 상태를 공유하지 않는다.
      - 같은 캐릭터라도 새 연결 객체이면 빈 상태다(D9).
    - `createResolveLiveConnection(registry)`: live 바인딩이면 `connection`을, link-dead나 미등록이면 `undefined`를 돌려준다.
  - [x] T6.4 — Implement ws/chatSessionState.ts
    - `ChatSessionState`(readonly 세 필드)와 `createChatSessionStore(): { get(ctx); update(ctx, patch) }`를 둔다. 내부는 `WeakMap<ConnectionContext, ChatSessionState>`이다. `ResolveConnection = (characterId: string) => ConnectionContext | undefined`, `noConnection`, `createResolveLiveConnection(registry: Pick<SessionRegistry, 'get'>)`도 둔다. 머리 주석에 D9 근거(원본 접속 구조체, GC로 수명이 맞음, link-dead 재연결은 새 연결)를 적는다.
  - [x] T6.5 — Write failing tests for global chat handler, fan-out, deps, routing
    - `ws/globalChatBroadcast.test.ts`:
      - `broadcast`는 `noBroadcast: true` 캐릭터를 빼고, `cheer`는 `noCheer: true`를 뺀다.
      - 발화자도 필터를 통과하면 받는다. `noBroadcast`인 발화자 본인은 받지 않는다.
      - 수신자 하나의 `sendToCharacter`가 던지면 logger.error 1회 뒤 나머지 수신자는 받는다.
      - 투명 화자도 이름 그대로다(가림 없음).
    - `ws/handlers/globalChat.test.ts`(스펙 §3.10 목록 전부):
      - 판정 순서별 원문: 빈 본문 → 침묵(class < SUB_DM) → 레벨 < 20(class < CARETAKER) → hp ≤ 비용(class < SUB_DM). 잡담·환호 각각이다.
      - SUB_DM은 침묵·hp·비용을 면제받지만 `lastGlobalAt`은 갱신된다.
      - CARETAKER 레벨 1은 통과한다.
      - 차감 뒤 전투상태·라이브 문서·`markCharacterDirty` 문서의 hp가 같고, 응답은 `[character:stats]`(차감 뒤 hp)다.
      - SUB_DM 통과는 응답 이벤트가 없다.
      - hp = 비용이면 거부한다.
      - 직전 발화 10틱 뒤 비용은 34다. 잡담 뒤 환호가 같은 `lastGlobalAt`을 쓴다.
      - 연결 없음은 비용 2다(`lastGlobalAt` null → 31).
      - 거부는 `lastGlobalAt`을 바꾸지 않는다. 은신을 풀지 않는다(deps에 해제 헬퍼가 없다).
      - 라이브 미등록은 `error{internal}`이다.
      - link-dead 수신자는 건너뛴다(`sendToCharacter`가 바인딩 없음으로 스킵).
    - `ws/chatChannelDeps.test.ts`: `assembleSocialChatDeps`의 castDeps 유래 필드가 입력과 `toBe`이고, `resolveConnection`도 `toBe`다.
    - 새 `ws/router.social.test.ts`: `social`이 있으면 `chat:global`이 등록되고, 없으면 `unknown_type`이다.
  - [x] T6.6 — Implement global chat handler, fan-out, social deps, and registration
    - `chat/chatMessages.ts`에 `GLOBAL_CHAT_MESSAGES`를 더한다. 빈 본문, 채널별 침묵·레벨·목숨 원문이다. 일일한도 문구는 두지 않는다(D4).
    - `ws/chatChannelDeps.ts`(신규):
      - `SocialChatDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'combatRegistry' | 'resolveActorFlags' | 'resolveCharacterName' | 'now' | 'markCharacterDirty' | 'sendToCharacter' | 'logger'> & { resolveConnection; chatSessions }`.
      - `assembleSocialChatDeps(castDeps, resolveConnection)`은 참조를 그대로 싣고 `createChatSessionStore()`를 1회 만든다.
      - 라우터 모듈은 `import type`만 한다(`teachDeps.ts` 선례).
    - `ws/globalChatBroadcast.ts`(신규): `broadcastGlobalChat(deps, event)`다. 수신자별 try/catch와 `safeLogError`를 둔다.
    - `ws/handlers/globalChat.ts`(신규): §3.4의 1~9단계다.
      - `t = Math.floor(now − lastGlobalAt)`(null이면 31)를 쓴다.
      - hp는 `combatRegistry.get(id)?.hpCurrent ?? live.character.hpCurrent`다.
      - 차감은 `applyVitals` → `commitRefreshedCharacter`다. 응답은 `characterStatsEvent(updated, now)`다.
      - 화자 이름은 `resolveCharacterName`이다. 미해석이면 차감 전에 `error{internal}`이다.
    - `ws/router.ts`: `GameCommandDeps.social?: SocialChatDeps`(JSDoc)와 등록 블록(`chat:global`)을 둔다.
    - `ws/commandRegistryDeps.ts`:
      - `buildGameCommandDeps(wiring, liveWorld, bankInputs?, resolveConnection: ResolveConnection = noConnection)`.
      - wiring 갈래에 `social: assembleSocialChatDeps(wiring.castDeps, resolveConnection)`을 더한다.
    - `ws/plugin.ts`: `buildGameCommandDeps(wiring, effectiveLiveWorld, bankWiringInputs, createResolveLiveConnection(registry))`. import 1줄을 더한다. 그 밖의 줄은 바꾸지 않는다.
  - [x] T6.7 — Add a live-world global chat integration test
    - 새 `ws/globalChatLiveWorld.integration.test.ts`(pluginLiveWorld 하네스):
      - 레벨 20 캐릭터 A의 `chat:global{broadcast}`가 다른 방 캐릭터 B에게 `chat:said{channel: 'broadcast', speakerName: A}`로 도착하고, A는 `character:stats.hpCurrent`가 비용 2만큼 준 값을 받는다.
      - 레벨 19는 `error{rule_rejected, '당신의 레벨로는 잡담을 할 수 없습니다.'}`이다.
      - B가 `character:setOption{option: 'broadcast'}` 뒤에는 A의 잡담을 받지 않고, 환호는 받는다.
    - 두 번째 계정 제약이 있으면 Story 5와 같은 대체 단언을 쓰고 보고서에 적는다.
- **Completion Criteria**:
  - [x] T6.1·T6.3·T6.5 테스트를 구현 전에 실행해 실패(RED)를 확인했다. 구현 뒤 `pnpm --filter server exec vitest run src/chat/globalChatCost.test.ts src/ws/chatSessionState.test.ts src/ws/globalChatBroadcast.test.ts src/ws/handlers/globalChat.test.ts src/ws/chatChannelDeps.test.ts src/ws/router.social.test.ts src/ws/globalChatLiveWorld.integration.test.ts`가 exit 0이다
  - [x] `grep -nE "registry.set\('chat:global'" packages/server/src/ws/router.ts`가 1줄이다
  - [x] 일일한도를 판정하지 않는다 — `grep -rnE 'dailyLimit: [1-9]|한계를 넘겼습니다' packages/server/src --include='*.ts'`가 exit 1이고 출력이 없다
  - [x] 은신을 풀지 않는다 — `grep -nE 'releaseStealth' packages/server/src/ws/handlers/globalChat.ts packages/server/src/ws/chatChannelDeps.ts`가 exit 1이고 출력이 없다
  - [x] `git diff -U0 "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/plugin.ts`에서 이 Story가 더한 줄은 import 1줄과 바뀐 `buildGameCommandDeps(` 호출 줄뿐이다. `wc -l < packages/server/src/ws/plugin.ts`는 750 이하다
  - [x] `pnpm --filter server type-check`·`lint`·`test`가 exit 0이다
  - [x] 공통 지침의 줄 수 기준과 동결 파일 diff 0 명령(`liveWorldWiring.ts`·`sessionFsm.ts` 포함)을 만족한다
- **Done**: 62509709bb22575bde7dcb008d5e34996fd97b2a
- **Commit**: `feat(server): 잡담·환호를 HP 비용과 레벨 자격으로 전 서버에 보낸다`
  ```
  잡담·환호는 레벨 20 이상만 쓸 수 있고, 침묵이면 거부하며, 직전 전역 발화
  뒤 지난 시간에 따른 원본 비용 곡선과 무적·초인 가중으로 체력을 깎는다.
  체력이 비용 이하이면 거부한다. 운영자급은 침묵·비용을 면제받는다.
  통과하면 수신 거부하지 않은 모든 접속자에게 화자 이름을 가리지 않고 보낸다.

  비용 기준 시각은 접속 단위로 두어 재접속하면 처음부터 센다. 원본에서 게임
  경로로 켤 수 없는 일일 한도는 판정하지 않는다.

  Refs #37
  ```

### [x] Story 7: 이야기·대답·듣기거부
- **Type**: tdd
- **Goal**: `chat:tell`·`chat:reply`가 §1.1.1 이야기 1~9·대답 1~7을 판정하고, 대상에게 `chat:told`, 발신자에게 `chat:tellSent`를 낸다. `chat:ignore`가 듣기거부 1~4를 한다. 대답 상대와 거부 목록은 접속 단위 상태에 둔다(G4, D9·D16·D17·D18).
- **Tasks**:
  - [x] T7.1 — Write failing tests for tellTarget, ignoreList, and registry order
    - `chat/tellTarget.test.ts`(스펙 §3.10):
      - 완전 일치가 앞선 접두 일치보다 우선한다.
      - 접두 일치가 둘이면 뒤 항목이다.
      - PDMINV 대상은 class 11 발신자에게 안 보이고 class 12에게는 보인다.
      - 영문 대소문자를 무시한다(`kim` → `Kim`).
      - 빈 후보이면 `undefined`다.
    - `chat/ignoreList.test.ts`:
      - 추가는 앞에 붙는다.
      - 포함 검사와 삭제는 대소문자를 무시한다.
      - 입력 배열은 불변이다.
      - 목록 문자열 두 형태(`듣기 거부된 사용자: a, b.`·`… 없음.`)는 이벤트가 `names`만 싣기 때문에 서버에 두지 않고, Story 8 `describeChatEvent.test.ts`가 단언한다.
    - `world/liveCharacterRegistry.test.ts`(OQ1 고정): 같은 키를 다시 `register`해도 `list()` 순서가 유지된다. `remove` 뒤 `register`하면 끝으로 간다.
  - [x] T7.2 — Implement chat/tellTarget.ts and chat/ignoreList.ts
    - `findTellTarget<T>(entries, query, senderClass, view: (e) => { name; dmInvisible })`. 이름 비교는 `info/whoList.ts`의 ASCII fold 규칙과 같다. 그 fold 함수를 export해 재사용하고, 새 비교 함수를 만들지 않는다. 머리 주석에 c4:409-420과 D16(이름 규칙을 통합하지 않는 이유)을 적는다.
    - `ignoreList.ts`: `toggleIgnored`·`isIgnored`, 순수 함수다.
  - [x] T7.3 — Write failing tests for tell, reply, ignore handlers and routing
    - `ws/handlers/tell.test.ts`:
      - 판정 순서별 원문: 대상 없음/빈 target → 투명(class < DM, 발신자 PDINVI 없음) → `noTells`(class < DM) → 거부 목록 → 빈 본문 → 침묵. 문구는 `누구에게 말을 전하시려구요?` → 같은 문구 → `<대상>님은 이야기 듣기 거부 상태입니다.` → `<대상>님은 이야기 거부중입니다.`(D17) → `무슨 말을 전하시려구요?` → `당신은 말을 할 수 없습니다.`이다.
      - DM 발신자는 투명·`noTells`를 통과한다.
      - link-dead 대상은 후보에서 빠져 `누구에게…`가 된다(OQ2).
      - 자기 자신에게 이야기할 수 있다.
      - 통과하면 대상에게 `chat:told{speakerName, text}` 1회, 발신자 응답은 `[chat:tellSent{targetName, text}]`이고, 대상 연결의 `replyTo`가 발신자 이름이 된다.
      - 투명 발신자이고 PDINVI 없는 대상이면 `chat:told.speakerName === null`이다(OQ4).
      - 은신을 풀지 않는다.
    - 대답(`createReplyHandler`):
      - `replyTo` 없음·미접속 → `누구에게…`.
      - 그 뒤 투명 → noTells → 거부 목록 → 빈 본문 → 침묵 순서다.
      - PDMINV 대상에게도 대답이 간다(PDMINV 미검사).
      - 통과하면 대상의 `replyTo`가 대답한 사람이 된다.
    - `ws/handlers/ignore.test.ts`:
      - target 생략 → `[chat:ignoreList{names}]`(최근 추가가 앞).
      - 목록에 있는 이름(대소문자 무시)은 삭제하고 `[chat:ignoreChanged{name, removed}]`를 돌려준다.
      - 접속 중인 대상은 캐릭터 이름을 앞에 넣고 `[chat:ignoreChanged{name, added}]`를 돌려준다.
      - 미접속·`dmInvisible` 대상은 `error{rule_rejected, '그 사용자는 접속중이 아닙니다.'}`이다.
      - 연결 없음은 `error{internal}`이다.
      - 새 연결(같은 캐릭터 재로그인) 뒤에는 목록이 비어 있다.
    - `ws/router.social.test.ts`: `chat:tell`·`chat:reply`·`chat:ignore` 등록/미등록을 확인한다.
  - [x] T7.4 — Implement tell, reply, and ignore handlers and register them
    - `chat/chatMessages.ts`에 `TELL_MESSAGES`·`IGNORE_MESSAGES`를 더한다.
    - `ws/handlers/tell.ts`(신규):
      - `createTellHandler`·`createReplyHandler`를 둔다. 후보는 `liveRegistry.list()`에서 `resolveConnection(id) !== undefined`인 엔트리다.
      - 공통 2~7단계를 파일 내부 함수 하나로 모은다. 대답은 PDMINV 검사를 하지 않는다.
      - 가림은 `isInvisibleTo(senderFlags, targetFlags, senderId, targetId)`다.
      - 머리 주석에 도청(순서 10) 미이식(D10)과 에코 고정(D18)을 적는다.
    - `ws/handlers/ignore.ts`(신규): §3.5 듣기거부.
    - `ws/router.ts` 등록 블록(`social` 아래)에 세 명령을 더한다.
  - [x] T7.5 — Add a live-world tell and reply integration test
    - 새 `ws/tellLiveWorld.integration.test.ts`(pluginLiveWorld 하네스):
      - A가 `chat:tell{target: B 이름의 소문자 접두, text}`를 보내면 B는 `chat:told{speakerName: A}`를 받고 A는 `chat:tellSent`를 받는다.
      - B의 `chat:reply`는 A에게 `chat:told`로 간다.
      - B가 `chat:ignore{target: A}` 뒤 A의 이야기는 `<B>님은 이야기 거부중입니다.`이다.
      - B가 `character:setOption{option: 'tells'}` 뒤에는 `<B>님은 이야기 듣기 거부 상태입니다.`이다.
    - 두 번째 계정 제약이 있으면 Story 5와 같은 대체 단언을 쓰고 보고서에 적는다.
- **Completion Criteria**:
  - [x] T7.1·T7.3 테스트를 구현 전에 실행해 실패(RED)를 확인했다. 구현 뒤 `pnpm --filter server exec vitest run src/chat/tellTarget.test.ts src/chat/ignoreList.test.ts src/world/liveCharacterRegistry.test.ts src/ws/handlers/tell.test.ts src/ws/handlers/ignore.test.ts src/ws/router.social.test.ts src/ws/tellLiveWorld.integration.test.ts`가 exit 0이다
  - [x] `grep -cE "registry.set\('chat:(global|tell|reply|ignore)'" packages/server/src/ws/router.ts`가 `4`를 출력한다
  - [x] 영문 거부 문구를 쓰지 않는다(D17) — `grep -rnE 'is ignoring you' packages/server/src --include='*.ts'`가 exit 1이고 출력이 없다
  - [x] 도청을 이식하지 않는다(D10) — `grep -nE 'eaves|PEAVES' packages/server/src/ws/handlers/tell.ts`가 exit 1이고 출력이 없다
  - [x] `liveCharacterRegistry.ts` 무변경 — `git diff --exit-code --name-only HEAD -- packages/server/src/world/liveCharacterRegistry.ts`가 exit 0이고 출력이 없다
  - [x] `pnpm --filter server type-check`·`lint`·`test`가 exit 0이다
  - [x] 공통 지침의 줄 수 기준(`router.ts` ≤ 460)과 동결 파일 diff 0 명령을 만족한다
- **Done**: bfc218c67a3964ec7c1509224a335b2fc62559f7
- **Commit**: `feat(server): 이야기·대답·듣기거부를 연결한다`
  ```
  이야기는 접속 중인 사람을 이름 완전 일치 우선, 없으면 마지막 접두 일치로
  찾아 원본 판정 순서대로 투명·수신 거부·개인 거부 목록·빈 본문·침묵을 거른 뒤
  전한다. 받는 사람에게 투명한 발신자는 이름을 가린다. 대답은 마지막으로
  이야기한 사람에게 같은 판정으로 전한다. 듣기거부는 접속 중인 사람을 개인
  거부 목록에 넣거나 빼고, 목록은 접속이 끝나면 사라진다.

  Refs #37
  ```

### [x] Story 8: 클라이언트 — 채널 머리말과 채팅 결과 표시
- **Type**: tdd
- **Goal**: `chat:said` 머리말을 말·외침·표현·감정·잡담·환호로 바꾸고, `describeChatEvent`가 새 이벤트 다섯 개를 원문 문장으로 그린다(D8).
- **Tasks**:
  - [x] T8.1 — Write failing describeChatEvent and label tests
    - 새 `components/describeChatEvent.test.ts`:
      - `chat:tellSent` → `당신은 철수에게 "안녕"라고 이야기합니다.`
      - `chat:told` → `철수이(가) 당신에게 "안녕"라고 이야기합니다.`, `speakerName: null` → `누군가이(가) 당신에게 "안녕"라고 이야기합니다.`(D8 표기, `누군가`는 #259 관례)
      - `chat:yellEchoed` → `누군가가 "도와줘!"라고 외쳤습니다.`
      - `chat:ignoreList{names: ['a', 'b']}` → `듣기 거부된 사용자: a, b.`, 빈 배열 → `듣기 거부된 사용자: 없음.`
      - `chat:ignoreChanged` added → `철수님을 이야기 듣기 거부 대상에 추가합니다.`, removed → `철수님을 이야기 듣기 거부 대상에서 삭제합니다.`
    - `chatSaidParts` 머리말: say → `말`, yell → `외침`, pose → `표현`, emote → `감정`, broadcast → `잡담`, cheer → `환호`.
  - [x] T8.2 — Implement new renderings and channel labels
    - `chatSaidParts.ts`: `CHANNEL_LABEL: Readonly<Record<ChatSaidEvent['channel'], string>>`. 채널 enum이 늘면 누락이 컴파일 오류가 된다. 머리 주석을 갱신한다.
    - `describeChatEvent.ts`: 다섯 이벤트 분기를 더한다. 머리 주석에 원문 위치(c4:460-469, c6:56-63, c9:577-637)를 적는다.
  - [x] T8.3 — Update existing label expectations in client tests
    - `describeEvent.chat.test.ts`·`describeEvent.test.ts`·`EventLog.test.tsx`·`App.test.tsx`·`App.panels.test.tsx`의 `[yell]`·`[broadcast]`·`[emote]` 기대값을 새 머리말로 바꾼다(`grep -rnE '\[(yell|broadcast|emote)\]' packages/client/src`로 찾는다). `ChatSaidLine.tsx` 주석의 예시 머리말도 고친다.
- **Completion Criteria**:
  - [x] T8.1 테스트를 구현 전에 실행해 실패(RED)를 확인했다. 구현 뒤 `pnpm --filter client exec vitest run src/components/describeChatEvent.test.ts src/components/describeEvent.chat.test.ts src/components/describeEvent.test.ts src/components/EventLog.test.tsx src/App.test.tsx src/App.panels.test.tsx`가 exit 0이다
  - [x] 낡은 머리말 없음 — `grep -rnE '\[(yell|broadcast|emote)\]' packages/client/src --include='*.ts' --include='*.tsx'`가 exit 1이고 출력이 없다
  - [x] `pnpm --filter client type-check`·`lint`·`test`가 exit 0이다
  - [x] 공통 지침의 줄 수 기준(`describeEvent.ts`)과 동결 파일 diff 0 명령을 만족한다
- **Done**: d4737f3f07aaae0be142e2e17fc195ba7cb4a3ad
- **Commit**: `feat(client): 채팅 채널 머리말과 이야기·외침 문구를 표시한다`
  ```
  채팅 발화 행의 머리말을 말·외침·표현·감정·잡담·환호로 바꾸고, 이야기
  보냄·받음, 인접 방 외침, 듣기거부 목록·추가·삭제를 원본 문장으로 그린다.
  받는 사람에게 투명한 발신자의 이야기는 누군가로 그린다.

  Refs #37
  ```

### [x] Story 9: 클라이언트 — 채팅 동사 입력 해석
- **Type**: tdd
- **Goal**: 자유 텍스트 채팅 동사(잡담·잡·환호·외쳐·표현·얘기·이야기·대답·/)는 토크나이저 결과 대신 동사 앞 원문을 `interpretChatCommand`에 넘겨 구조화 명령으로 보낸다. 빈 본문과 상한 초과는 로컬 거부한다. `HANDLERS`에는 `듣기거부`(`ignore`)만 더한다(G6, D20, 리뷰 노트 a).
- **Tasks**:
  - [x] T9.1 — Write failing interpretation tests in SOV order
    - 새 `commandLine/interpretChatCommand.test.ts`(모두 `interpretCommandLine` 경유):

      | 입력 | 결과 |
      |---|---|
      | `안녕 잡담`, `안녕 잡` | `command{chat:global, channel: 'broadcast', text: '안녕'}` |
      | `만세 환호` | `command{chat:global, channel: 'cheer', text: '만세'}` |
      | `잡담`, `환호` | `reject('무슨 말을 하시려구요?')` |
      | `도와줘 외쳐` / `외쳐` | `command{chat:message, channel: 'yell', text: '도와줘'}` / `reject('무슨말을 외치려구요?')` |
      | `웃는다 표현` / `표현` | `command{chat:message, channel: 'pose', text: '웃는다'}` / `reject('무슨말을 표현하시려구요?')` |
      | `철수 안녕 얘기`, `철수 안녕 이야기` | `command{chat:tell, target: '철수', text: '안녕'}` |
      | `철수 얘기` / `얘기` | `reject('무슨 말을 전하시려구요?')` / `reject('누구에게 말을 전하시려구요?')` |
      | `고마워 대답`, `고마워 /` / `대답` | `command{chat:reply, text: '고마워'}` / `reject('무슨 말을 전하시려구요?')` |
      | `듣기거부` / `철수 듣기거부` | `command{chat:ignore}` / `command{chat:ignore, target: '철수'}` |
      | `Hello World 123 #1 a b c 잡담` | `text: 'Hello World 123 #1 a b c'`(원문 보존) |
      | `Kim Hi There 얘기` | `target: 'Kim', text: 'Hi There'` |
      | `  안녕  하세요 잡담` | `text: '안녕  하세요'`(앞뒤 공백만 제거, 가운데 공백 보존) |
      | 513자 본문 + ` 잡담`, 41자 대상 + ` 안녕 얘기` | `reject('너무 깁니다.')`, 송신 없음 |
      | `안녕 잡담 `(끝 공백), `안녕.` | 말하기 줄 passthrough(기존 판정이 앞선다) |

    - `interpretCommandLine.test.ts`: `!잡담`은 passthrough로 고정한다.
  - [x] T9.2 — Implement interpretChatCommand and the raw-line branch
    - 새 `commandLine/interpretChatCommand.ts`:
      - `ChatHandler = 'broadsend' | 'broadsend2' | 'yell' | 'emote' | 'sendman' | 'resend'`, `CHAT_LOCAL_REJECT` 상수(빈 본문 4종, 대상 없음, 너무 깁니다), `interpretChatCommand(handler, head: string)`를 둔다.
      - 상한은 shared 스키마로 판정한다(`chatGlobalCommandSchema.shape.text` 등 `safeParse`). 서버와 같은 기준(UTF-16 길이)을 쓰기 위해서다.
      - `interpretIgnoreCommand(parsed)`: 토크나이저 경로이며 `args[0]?.word`가 있으면 `target`, 없으면 목록 요청이다.
    - `interpretCommandLine.ts`:
      - `!` 검사 → `tokenizeCommandLine` → 말하기 줄 passthrough 순서는 그대로 둔다.
      - 그 다음 `resolveVerb(parsed.verb)`가 위 6개 handler이면, 원문 줄을 trim하고 마지막 공백 앞 부분(앞뒤 공백 제거)을 `head`로 `interpretChatCommand`에 넘긴다. 토크나이저 결과는 쓰지 않는다.
      - `HANDLERS`에는 `['ignore', interpretIgnoreCommand]` 한 항목만 더한다.
    - 먼저 `grep -nE "'(broadsend|broadsend2|yell|emote|sendman|resend|ignore)'" packages/client/src/commandLine/oracleVerbTable.ts`로 handler 이름이 표와 같은지 확인한다.
  - [x] T9.3 — Update the interpretCommandLine property test if it lists handled verbs
    - `interpretCommandLine.property.test.ts`가 처리 동사나 passthrough 동사 집합을 열거하면, 채팅 handler 6개와 `ignore`를 처리 집합에 더한다. 열거가 없으면 그대로 두고 판단을 Story 보고서에 적는다.
  - [x] T9.4 — Verify App sends interpreted chat frames and shows local rejects
    - `App.test.tsx`(또는 새 `App.chat.test.tsx`): 입력란에 `안녕 잡담`을 제출하면 `{type: 'chat:global', channel: 'broadcast', text: '안녕'}` 프레임이 나간다. `잡담`을 제출하면 프레임 없이 오류 배너에 `무슨 말을 하시려구요?`가 뜬다. `철수 안녕 얘기`는 `chat:tell` 프레임이다. 새 파일을 쓰면 완료 기준의 `vitest run` 대상에 함께 넣는다.
- **Completion Criteria**:
  - [x] T9.1 테스트를 구현 전에 실행해 실패(RED)를 확인했다. 구현 뒤 `pnpm --filter client exec vitest run src/commandLine src/App.test.tsx`가 exit 0이다
  - [x] `HANDLERS`에는 `ignore`만 더했다 — `grep -nE "\['ignore'" packages/client/src/commandLine/interpretCommandLine.ts`가 1줄이고, `grep -nE "\['(broadsend|broadsend2|yell|emote|sendman|resend)'" packages/client/src/commandLine/interpretCommandLine.ts`가 exit 1이고 출력이 없다
  - [x] 말하기(`say`)는 계속 passthrough다 — `grep -nE "'say'" packages/client/src/commandLine/interpretChatCommand.ts`가 exit 1이고 출력이 없다(#194 범위)
  - [x] `pnpm --filter client type-check`·`lint`·`test`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령을 만족한다
- **Done**: d950c64671297083da5b3fc5b91392fcba3250d1
- **Commit**: `feat(client): 채팅 동사 입력을 원문 그대로 해석한다`
  ```
  명령 입력란의 잡담·환호·외쳐·표현·얘기·이야기·대답은 동사 앞 원문을
  대소문자·숫자·기호와 단어 수를 잃지 않고 구조화 명령으로 보낸다. 얘기는 첫
  단어를 대상으로 본다. 빈 본문은 원본 문구로, 상한을 넘는 본문은 자르지 않고
  송신 없이 거부한다. 듣기거부는 대상 유무에 따라 추가·삭제 또는 목록을 요청한다.

  Refs #37
  ```

### [ ] Story 10: 기준 문서 갱신
- **Type**: config
- **Goal**: `transport-protocol.md`·`freechat-permission-seam.md`·`character-flags.md`·`account-character.md`·`name-matching.md`가 이 토픽의 동작을 담는다. 대상은 프로토콜 develop+1, 채팅 명령·이벤트, 전역 채널 게이트, 침묵 판정, 수신 거부 필드, 이야기 대상 규칙이다(G6).
- **Tasks**:
  - [ ] T10.1 — Record the protocol bump and chat messages in transport-protocol.md
    - `PROTOCOL_VERSION`을 develop + 1로 고친다. "직전 bump" 문단을 신설하고(기존 직전 문단은 "그 전 bump"로 바꾼다), 이력 목록에 `<develop>→<develop+1>` 줄을 더한다.
    - 명령·이벤트 절:
      - `chat:message`(`broadcast` 삭제, `pose`)와 `chat:global`·`chat:tell`·`chat:reply`·`chat:ignore`.
      - `chat:said`(`pose`·`cheer`, 전역 채널 무가림)와 이벤트 다섯 개.
      - `character:options`(세 boolean)·`character:clearOption`(`cheer` 없음).
      - 오류 수명·전투 로그 분류, 방 채팅 거부(`rule_rejected`), 클라이언트 로컬 거부(빈 본문·상한).
      - `GameCommandDeps.social`, `ChatCommandDeps.resolveActorFlags`(optional).
      - 기존 "웹 로그 표시 분리" 항목의 `say → 말` 서술을 새 머리말 표로 바꾼다.
    - 파일이 이미 800줄을 넘으므로 새 내용은 기존 절 형식의 최소 항목으로 쓰고, 분리는 하지 않는다(범위 밖). 변경 전·후 줄 수를 Story 보고서에 적는다.
  - [ ] T10.2 — Update freechat-permission-seam.md for gated global fan-out
    - §제약사항의 "broadcast·yell이 발화자 방에만 간다", "전역 fan-out 시점에 게이트를 강제하라"를 다음 내용으로 바꾼다.
      - 전역 채널은 `chat:global` 핸들러가 레벨·침묵·비용을 판정한 뒤 fan-out한다(D1·D2).
      - `CHANNEL_METADATA`는 `say`·`yell`·`pose`·`emote`이고 `broadcast`의 `dailyLimit: 10` 선언은 지웠다(D4).
      - 외침은 1홉 전파한다(D6).
      - 방 채팅 침묵 판정을 넣었다(D19).
    - 감정표현 허용 목록·`target` 검증이 뒤 토픽이라는 문장은 유지한다.
  - [ ] T10.3 — Add the refusal fields to character-flags.md
    - 필드 표에 `noTells`/PIGNOR(35), `noBroadcast`/PNOBRD(3), `noCheer`/PNOBR2(50) 행을 더한다. 각 행은 optional boolean이고 `=== true`가 켜짐이다. 갱신 seam 표에 `setChannelRefusal`(설정은 토글, 해제는 false)을 더한다. `composeCharacterFlags`에 넣지 않는 이유(읽는 곳이 전역 채널·이야기 핸들러)와 `markCharacterDirty` rest spread를 적는다. 파일 요약 표의 seam·필드 수를 고친다.
  - [ ] T10.4 — Record the refusal fields and settings lines in account-character.md
    - 캐릭터 문서 필드 절에 세 필드(optional, `schemaVersion` 무변경, backfill 없음 — §3.7)를 더한다. 설정 목록의 세 줄과 해제 키 두 개(환호 해제 없음)를 적는다.
  - [ ] T10.5 — Add the tell target rule to name-matching.md
    - 이야기 대상 규칙(완전 일치 우선 → 등록 순서의 마지막 접두 일치, ASCII 대소문자 무시, PDMINV 제외 — D16)을 세 번째 규칙으로 더하고, 비통합 원칙과의 관계를 적는다. 대답·듣기거부는 `findWhoTarget`(완전 일치)을 쓴다는 점도 적는다.
  - [ ] T10.6 — Sweep other reference docs for stale chat descriptions
    - `grep -rnE "chat:message.*broadcast|broadcast 채널|전역 잡담|방 밖 채널|E7\(#37\)" docs/specs --include='*.md'` 결과를 읽고 낡은 서술을 맞춘다(예: `live-world-foundation.md`·`architecture.md`·`transport-shell.md`).
- **Completion Criteria**:
  - [ ] `grep -nE "PROTOCOL_VERSION = [0-9]+" docs/specs/transport-protocol.md`가 `packages/shared/src/protocol/version.ts`의 값과 같은 숫자를 출력한다. `grep -nE "chat:(global|tell|reply|ignore|yellEchoed|tellSent|told|ignoreList|ignoreChanged)" docs/specs/transport-protocol.md`는 9개 이름을 모두 포함한다
  - [ ] `grep -nE "chat:global" docs/specs/freechat-permission-seam.md`가 1줄 이상이고, 같은 파일에서 `grep -nE "dailyLimit: 10"`이 나오는 줄은 모두 "지웠다"는 이력 서술이다(현행 선언으로 서술한 줄 없음, 판정을 Story 보고서에 적는다)
  - [ ] `grep -nE "noTells|noBroadcast|noCheer" docs/specs/character-flags.md`와 `docs/specs/account-character.md`가 각각 1줄 이상이다
  - [ ] `grep -nE "findTellTarget|이야기 대상" docs/specs/name-matching.md`가 1줄 이상이다
  - [ ] T10.6 확인 결과로 grep이 출력한 각 줄과 판정(수정함 / 해당 없음)을 Story 보고서에 적었다
  - [ ] `git diff --name-only HEAD`가 `docs/specs/` 아래 파일만 출력한다(코드 무변경)
  - [ ] 공통 지침의 동결 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Commit**: `docs(specs): 채팅 채널과 이야기의 기준 문서를 갱신한다`
  ```
  잡담·환호 전역 채널의 자격·비용·수신 필터, 외침 인접 전파, 방 채팅 침묵
  판정, 이야기·대답·듣기거부의 와이어와 대상 찾기 규칙, 수신 거부 필드와 설정
  키, 올린 프로토콜 번호를 기준 문서에 적는다. 전역 방송이 게이트 없이
  열려 있다던 자유채팅 seam 문서의 제약 서술을 바로잡는다.

  Refs #37
  ```

## 스펙 Open Questions 처리

| # | 결정 | 근거 |
|---|---|---|
| OQ1 라이브 레지스트리 순서와 fd 순서 | D16을 그대로 둔다. "마지막 접두 일치"는 `liveRegistry.list()` 순서이고, Story 7 T7.1이 순서 규칙을 테스트로 고정한다. 같은 키 재등록은 순서 유지, remove 뒤 재등록은 끝으로 이동한다 | `createLiveCharacterRegistry`는 `Map`이다(`world/liveCharacterRegistry.ts:57`). writer들의 문서 교체 `register`는 `Map.set` 기존 키라 삽입 위치가 바뀌지 않는다. 세션 재연결 `rebind`는 세션 레지스트리(`ws/sessionRegistry.ts:125-139`)만 바꾸고 라이브 레지스트리를 건드리지 않는다. 순서가 바뀌는 때는 새 로그인으로 엔트리가 지워졌다가 다시 들어갈 때뿐이다. 원본도 재접속하면 새 fd를 받는다. 원본 fd는 "가장 작은 빈 번호"라 진입 순서와 다를 수 있지만, 완전 일치 우선 규칙 때문에 차이는 접두 일치가 둘 이상 겹칠 때만 난다 |
| OQ2 `resolveConnection`의 link-dead 처리 | link-dead 바인딩은 "연결 없음"으로 본다. 이야기·대답 후보에서 빠지고(`누구에게 말을 전하시려구요?`), 듣기거부 추가 대상도 아니며(`그 사용자는 접속중이 아닙니다.`), 전역 fan-out에서도 건너뛴다(`sendToCharacter`가 정리된 소켓을 스킵). Story 7 T7.3·Story 6 T6.5가 고정한다 | 원본 `sendman`은 `fd == -1` 항목을 건너뛰고 `find_who`도 연결 있는 접속자만 찾는다(player.c:1291-1302). link-dead 유예가 원본에 없어 재접속과 같게 본다(D9). link-dead 대상에게 보낸 이야기는 어차피 받을 소켓이 없으니 거부가 사용자에게 더 정확하다 |
| OQ3 수신 필터의 저장 타이밍 | 기존 옵션 경로를 그대로 쓴다. 라이브 `register` → `markCharacterDirty` 1회이고 동기 저장(`saveNow`)은 하지 않는다 | 병합본 `ws/handlers/options.ts:79-82` `commit()`이 도망수치·패거리귀환과 같은 write-behind다. 저장 전 크래시면 되돌아가는 범위는 다른 설정 키·HP 차감과 같고, 원본도 저장은 `update_ply` 주기에 맡긴다. 이 키만 동기 저장하면 저장 경로가 둘로 갈린다 |
| OQ4 `chat:told`의 대상 쪽 PDINVI | 수신자(대상) 기준으로 확정한다. `isInvisibleTo(발신자 flags, 대상 flags, 발신자 id, 대상 id)`가 true면 `speakerName: null`이다 | 원본 `print(fd, …)`는 출력 대상 접속 `Ply[fd].ply`의 PDINVI로 `INV` 플래그를 세우고, 그 수신자가 DM이면 `DMF`를 세운다(io.c:613-620). `%M`의 가림은 받는 사람 기준이다. #259 방 채팅 가림과 같은 규칙이다 |
| OQ5 거부 목록 크기 상한 | 별도 상한을 두지 않는다. `chat:ignoreList.names`에도 배열 상한을 걸지 않는다 | 목록에 넣을 수 있는 이름은 추가 시점에 접속 중인 캐릭터뿐이고(`findWhoTarget`), 대소문자 무시로 중복이 없으며, 이름 하나는 `CHARACTER_NAME_MAX` 이하다. 추가 한 번이 인바운드 프레임 하나라 `ws-rate-limit.md` 토큰 버킷이 증가 속도를 묶는다. 목록은 연결과 함께 사라진다(WeakMap, D9). `ws-resource-guard.md`가 막는 자원(연결 수·아웃바운드 큐 1MB)에 비해 이름 수백 개 목록 프레임은 작다. 새 거부 문구를 원본에 없는 상한으로 만들 근거가 없다 |

## 스펙과 다르게(또는 더 구체적으로) 정한 점

| 항목 | 스펙 | 계획 | 이유 |
|---|---|---|---|
| 와이어 Story 분할 | §1.3이 "와이어 버전이 한 번만 바뀐다"고 하고 G1·G5 와이어를 묶어 서술 | 채팅 와이어는 Story 2, 옵션 와이어는 Story 3에 각자의 강제 수정과 함께 둔다. 버전은 Story 2에서 한 번만 올린다 | 버전은 PR(배포) 단위 규칙이다. 옵션 와이어는 서버 `options.ts`·클라이언트 표시·fixture를 같은 커밋에서 고쳐야 해서 채팅 와이어와 합치면 단일 커밋 크기를 넘는다 |
| `character:optionSet.option` | §3.2에 언급 없음 | `z.enum(['familyRecall', 'manualAttack'])`로 고정한다 | 병합본은 `optionKeySchema.exclude(['wimpy'])`라 키가 늘면 `tells` 등도 받아들여 와이어가 조용히 넓어진다 |
| 환호 해제 거부 방식 | §3.2 "`character:clearOption`은 `cheer`를 refine으로 거부" | `clearableOptionKeySchema = optionKeySchema.exclude(['cheer'])`를 `clearOption.option`과 `optionCleared.option`이 쓴다 | 와이어에서의 결과(`bad_payload`)는 같다. 타입이 좁아져 서버 `assertNeverOption` 망라 검사와 클라이언트 `Record<…>` 맵에 도달 불가능한 `cheer` 갈래가 생기지 않는다 |
| 자유 텍스트 동사 판별 | §3.11 1 "마지막 단어가 채팅 동사(목록)이면" | 마지막 단어를 기존 `resolveVerb`로 해석해 handler가 `broadsend`·`broadsend2`·`yell`·`emote`·`sendman`·`resend`이면 원문 갈래로 보낸다 | 원본 `process_cmd`는 동사를 접두 해석한 뒤 함수가 `fullstr`을 읽는다. 같은 해석기를 쓰면 다른 동사와 약어 규칙이 같고 동사 목록을 두 번 두지 않는다. 목록 9개는 모두 정확 일치로 같은 handler가 된다 |
| `resolveConnection` 전달 | §3.1 "plugin `buildGameCommandDeps`에 resolveConnection(registry.get → live 바인딩의 connection) 한 줄" | `chatSessionState.ts`에 `createResolveLiveConnection(registry)`를 두고, `buildGameCommandDeps`의 4번째 optional 인자(기본 `noConnection`)로 넘긴다. plugin 변경은 import 1줄과 호출 인자다 | plugin에 람다를 펼치면 상한 파일이 여러 줄 늘고, 해석 규칙(live만)을 단위 테스트할 수 없다 |
| `RoomChannelPortDeps.resolveRoomById` | §3.1 "deps 추가" | 필수 필드로 둔다 | 선택이면 주입을 빠뜨렸을 때 외침 전파가 조용히 꺼진다. 호출처는 plugin 하나와 테스트 fixture뿐이다 |
| 접속 단위 상태 저장소 소유 | §3.1 `WeakMap<ConnectionContext, ChatSessionState>` | `assembleSocialChatDeps`가 `createChatSessionStore()`를 1회 만든다(모듈 전역 WeakMap 아님) | 전역 싱글턴 금지 관례(`roomChannelAdapter.ts`·`liveCharacterRegistry.ts`)이고, 테스트마다 격리된다. 명령 레지스트리는 `registerWebsocket`에서 1회 조립되므로 서버당 저장소는 하나다 |
| 전역 비용 경과 시간 | §3.4 5 `t = now − lastGlobalAt` | `Math.floor`로 정수화한다 | `dc_table` 인덱스가 정수여야 하고, 시계는 1Hz 틱이지만 소수가 들어와도 표 밖 접근이 없게 한다 |
| 전역 채널 화자 이름 출처 | §3.4 8 `speakerName` | 방 채팅과 같은 `resolveCharacterName` 인스턴스를 쓰고, 미해석이면 차감 전에 `error{internal}` | 이름 출처 단일화(불변식 #3). 이름 없는 방송이 비용만 깎는 일을 막는다 |
| 거부 목록 문자열 위치 | §3.1 `chat/ignoreList.ts` "목록 문자열" | 서버 `ignoreList.ts`는 토글·포함 검사만 하고, 목록 문자열은 클라이언트 `describeChatEvent`가 만든다 | `chat:ignoreList`는 `names`만 싣는다. 서버에 문자열 함수를 두면 쓰이지 않는 코드가 된다 |
| 서버 원문 상수 범위 | §3.1 `chat/chatMessages.ts` | 방 채팅(Story 4) → 전역(Story 6) → 이야기·듣기거부(Story 7) 순서로 Story마다 그 Story가 쓰는 상수만 더한다. 클라이언트 로컬 거부 문구는 클라이언트 상수로 따로 둔다 | 각 커밋에 쓰이지 않는 상수를 남기지 않는다. 클라이언트는 server 패키지를 import할 수 없다 |
| `chat:said` cheer 문구 | 원본 환호는 `X님이 "…"라고 환호를 합니다.` | D8대로 `[환호] X: …` 행으로 그린다 | D8이 `chat:said` 행 형식을 유지하라고 정했다. 화자 요소 분리 규칙(#237)도 함께 지킨다 |
