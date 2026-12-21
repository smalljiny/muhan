# Implementation Plan: social-actions-and-world-notices

## Overview

이 계획은 에픽 #37 "E7: 소셜·채널"의 두 번째 토픽을 구현한다. (1) 원본 `action`(`global.c:251,390-428`, 40개 항목·35갈래)의 감정표현 동사를 행위자·대상·방 관찰자 3시점 원문과 대상 해석·부사 규칙대로 연결하고, 와이어 `chat:emote`를 허용 목록이 있는 `chat:action`·`chat:acted`로 바꾼다. (2) 포트에 이미 있는 기능의 전 서버 공지(입장·퇴장·플레이어 사망·레벨 상승·초인 승급)를 `chat:notice` 한 이벤트로 보낸다. (3) 일일한도(PBRSND)·`all_broad_time`은 계속 판정·기록하지 않는다는 재검토 결론(D16)을 진입 문서에 남긴다. 순서는 다음과 같다.

1. shared에 40개 정규 동사·갈래·대상 갈래 표를 데이터로 둔다(D1). 와이어는 아직 바꾸지 않는다.
2. 와이어를 교체한다 — `chat:emote` 삭제, `chat:action`·`chat:acted` 신설, `chat:said.channel`·`ChannelDeliveryContext.channel`·`CHANNEL_METADATA`에서 `emote` 삭제. `PROTOCOL_VERSION`을 merge-base develop + 1로 한 번만 올린다(D17). 클라이언트 분류표·채널 머리말의 강제 수정을 같은 커밋에 둔다.
3. 서버 순수 함수(부사·시점·이름 가림·이벤트 빌더) → 핸들러·라우터 등록·실소켓 통합 테스트.
4. 클라이언트 문구(35갈래 원문 전사 데이터) → 입력 해석.
5. **(분할 경계 — 여기까지 2a `social-actions`)**
6. `chat:notice` 와이어와 클라이언트 문구(같은 PR이므로 번호는 다시 올리지 않는다).
7. 공지 fan-out 모듈과 첫 소비자(수련 레벨·초인) → 사망 공지(두 통지 지점) → 입장·퇴장 공지(`withWorldNotices`, `plugin.ts` 한 지점).
8. 기준 문서(새 `docs/specs/social-chat.md`, `transport-protocol.md` 최소 항목, 관련 문서·용어집).

Story 순서의 근거:
- 스펙 §1.3 "자를 자리"대로 감정표현(G1~G3, Story 1~6)을 공지(G4·G5, Story 7~10)보다 앞에 둔다. 리뷰에서 크다고 판정되면 Story 6까지를 2a로 먼저 병합할 수 있다. Story 1~6은 공지 코드를 쓰지 않고, Story 7~10은 감정표현 코드를 쓰지 않는다. 문서 Story 11은 분할 시 두 묶음 몫으로 나눈다(아래 "분할 시 처리").
- 데이터 표(Story 1)를 와이어(Story 2)보다 먼저 둔다. `chat:action.action`의 enum이 이 표에서 나온다.
- 와이어(Story 2)는 `chat:said.channel`과 `ServerEvent` union이 바뀌면 server `channelPort.ts`·`chat.ts`·`router.ts`와 client `chatSaidParts.ts`(`Record<channel, …>`)·`errorLifetime.ts`·`combatLogFilter.ts`(`Record<ServerEvent['type'], boolean>`)가 컴파일되지 않으므로 같은 커밋에 둔다. Story 2와 4 사이에는 서버가 `chat:action`을 `unknown_type`으로 응답하지만 클라이언트가 아직 보내지 않는다(Story 6).
- 서버 순수 함수(Story 3)를 핸들러(Story 4)보다 먼저 두어 부사·시점·가림 규칙을 소켓 없이 고정한다.
- 클라이언트 문구(Story 5)를 입력(Story 6)보다 먼저 둔다. 입력을 열면 바로 행이 그려진다.
- 공지 와이어(Story 7) → fan-out 모듈 + 가장 단순한 소비자 수련(Story 8) → 사망(Story 9) → 입장·퇴장(Story 10). 입장·퇴장은 기존 다중 접속 통합 테스트에 새 프레임을 끼워 넣는 범위가 가장 넓어 마지막에 둔다.

## Spec Reference
> Based on: `docs/topics/social-actions-and-world-notices/spec.md` (develop `6b8d8ec0`, 결정 D1~D20, 미결 OQ1~OQ8 — 이 계획의 "스펙 Open Questions 처리"에서 결정)

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| chat-channels-and-tell이 develop에 병합됨 — `protocol/chatCommands.ts`·`chatEvents.ts`, `ws/globalChatBroadcast.ts`, `ws/chatChannelDeps.ts`, `client/commandLine/interpretChatCommand.ts`(`chatHeadOf` 갈래), `PROTOCOL_VERSION = 47` | #331 | merged (`521d2aa9`) |

- 토픽 브랜치는 이 계획을 확정 커밋한 뒤의 develop에서 만든다. 이 계획의 줄 번호·줄 수는 develop `6b8d8ec0`(코드는 `521d2aa9`와 같다) 기준이다. 위치가 바뀌었으면 각 Task 첫 단계에서 `grep -nE`로 다시 찾는다.
- **병행 토픽 class-self-buff-skills**(구현 중, worktree `muhan.worktrees/class-self-buff-skills`, `PROTOCOL_VERSION` 48 예정)와 겹치는 파일은 항목 추가만 하고 스펙 §3.9 표의 자리에 넣는다.
  - `protocol/commands.ts`: 채팅 블록 안의 `chatEmoteCommandSchema` 줄을 `chatActionCommandSchema`로 **교체**(줄 수 불변). import 줄도 교체.
  - `protocol/events.ts`: 채팅 블록(`chatEvents.chatIgnoreChangedEventSchema` 줄) 바로 뒤에 `chatActedEventSchema`(Story 2)·`chatNoticeEventSchema`(Story 7) 두 줄.
  - `protocol/index.ts`: `chatCommands.js`·`chatEvents.js` export 블록의 이름 교체·추가, 그 블록 바로 뒤에 `socialActions.js` export 블록.
  - `ws/router.ts`: `['chat:emote', chatHandler]` 줄 삭제, import 한 줄, 기존 `if (deps?.cast !== undefined)` 블록 안에 `chat:action` 등록 한 줄(아래 "스펙과 다르게 정한 점" 1).
  - `ws/commandRegistryDeps.ts`: `train:` 줄만 바꾼다(Story 8).
  - `commandLine/interpretCommandLine.ts`: `HANDLERS` 표는 건드리지 않고 함수 본문에 `action` 갈래 한 줄과 import(Story 6).
  - `transport/errorLifetime.ts`·`components/combatLogFilter.ts`: 기존 `chat:*` 행 근처에 `chat:acted`(Story 2)·`chat:notice`(Story 7) 행.
  - `docs/specs/transport-protocol.md`: 버전 줄·직전 bump 문단·이력·bump 표·링크(Story 11).
- **프로토콜 번호**: 이 토픽의 `PROTOCOL_VERSION`은 **브랜치 merge-base의 develop 값 + 1**이다(develop `6b8d8ec0` 기준 48, class-self-buff-skills가 먼저 병합되면 49). 완료 기준은 숫자를 직접 쓰지 않고 공통 지침의 계산식으로 대조한다. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 다시 매긴다(D17). 고칠 곳은 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`social-chat.md`다.

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: shared를 바꾼 Story에서는 server·client 테스트와 타입 검사 전에 `pnpm --filter shared build`를 실행한다. bare `shared` import는 `packages/shared/dist`를 쓴다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다.
- **입력 예시는 SOV**: 마지막 단어가 동사다. `interpretCommandLine`을 거치는 테스트는 `웃어`, `철수 웃어`, `철수 크게 웃어`, `고블린 2 찔러`처럼 인자를 동사 앞에 둔다.
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`(또는 `-rnE`, `-cE`)로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다(`--include='*.ts'`). 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **기준 커밋**: 아래 명령의 `BASE`는 `BASE=$(git merge-base origin/develop HEAD)`다. develop을 병합하면 다시 계산한다.
- **동결 파일 diff 0** (스펙 §3.8·§3.9, 이 계획의 OQ4 결정): 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없어야 한다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/roomChannelAdapter.ts packages/server/src/ws/roomChannelPortAssembly.ts packages/server/src/ws/resolveDisconnect.ts packages/server/src/ws/sessionLifecycle.ts packages/server/src/ws/liveSessionLifecycleAdapter.ts packages/server/src/ws/liveEntryWiring.ts packages/server/src/ws/pvpWiring.ts packages/server/src/ws/moveWiring.ts packages/server/src/ws/healthPulseWiring.ts packages/server/src/ws/handlers/move.ts packages/server/src/ws/handlers/globalChat.ts packages/server/src/ws/chatChannelDeps.ts packages/server/src/character/flags.ts packages/server/src/save packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/components/describeEvent.ts legacy/muhan data/world packages/port
  ```
  - `packages/server/src/ws/plugin.ts`는 Story 1~9에서 위 목록에 함께 넣어 diff 0을 확인하고, Story 10부터는 줄 수 기준(아래)으로만 본다.
- **상한 근접 파일 줄 수** (스펙 §1.1.3·§3.9): Story 1 시작 전에 다음 명령의 값을 파일별 기준값 B로 Story 1 보고서에 적는다(develop `521d2aa9` 기준 예상 672·692·431·747·110·100·214·135·885·77·100·110·228·83·155·275·281·43·123).
  ```bash
  wc -l packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/server/src/ws/router.ts packages/server/src/ws/plugin.ts packages/server/src/ws/commandRegistryDeps.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts docs/specs/transport-protocol.md packages/shared/src/protocol/chatCommands.ts packages/shared/src/protocol/chatEvents.ts packages/server/src/ws/handlers/chat.ts packages/server/src/ws/combatRoundNotifier.ts packages/server/src/ws/playerDeathNotice.ts packages/server/src/ws/handlers/train.ts packages/server/src/ws/handlers/attackPlayer.ts packages/server/src/ws/handlers/offensiveAtPlayer.ts packages/client/src/components/describeChatEvent.ts docs/specs/freechat-permission-seam.md
  ```
  - 모든 Story 끝에서: `commands.ts` ≤ B, `events.ts` ≤ B + 2, `router.ts` ≤ B + 2, `plugin.ts` ≤ B + 3 이면서 750 이하(D13), `commandRegistryDeps.ts` ≤ B + 4, `interpretCommandLine.ts` ≤ B + 4, `errorLifetime.ts` ≤ B + 6, `combatLogFilter.ts` ≤ B + 4, `attackPlayer.ts`·`offensiveAtPlayer.ts` ≤ B + 2, `transport-protocol.md` ≤ B + 8(D18 "+6 안팎"), 그 밖의 위 파일과 이 토픽이 바꾸는 모든 파일은 800 미만이다.
  - 새 파일은 각각 400줄 미만이다.
  - Story 보고서마다 바뀐 파일의 값을 적는다. develop을 병합해 B가 바뀌면 병합 직후 값을 새 B로 보고서에 적는다.
- **프로토콜 번호 대조**: 다음 두 값을 쓴다.
  ```bash
  BASE_V=$(git show "$BASE":packages/shared/src/protocol/version.ts | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+$')
  CUR_V=$(grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts | grep -oE '[0-9]+$')
  ```
  Story 1은 `test "$CUR_V" -eq "$BASE_V"`, Story 2 이후는 `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다. Story 7은 와이어를 더하지만 같은 PR이라 번호를 다시 올리지 않는다.
- **기존 테스트 파일 원칙**: 기존 테스트 파일은 그 Story의 "허용 목록"에 적힌 파일만, 적힌 사유로만 바꾼다. 허용 목록 밖 기존 테스트 파일은 `git diff --exit-code "$BASE" -- <file>`이 exit 0이다. 허용 목록 안 파일은 Story 보고서에 `파일 | 바꾼 줄 수 | 사유` 표로 남긴다. 새 동작의 테스트는 새 테스트 파일에 둔다.
- **커밋 메시지**: 본문 끝에 `Refs #37`을 둔다. #37은 에픽이므로 `Closes`는 쓰지 않는다.

## Story List

### [x] Story 1: shared 감정표현 동사 표
- **Type**: tdd
- **Goal**: 원본 순서의 40개 정규 동사, 별칭 → 갈래 매핑, 대상 갈래 32개·부사 없는 갈래·대상을 쓰지 않는 갈래를 shared `protocol/socialActions.ts`에 데이터로 둔다(D1). 와이어와 동작은 바뀌지 않는다.
- **Tasks**:
  - [x] T1.1 — Record baseline line counts and protocol version in the Story report
    - 공통 지침의 `wc -l` 결과(B)와 `BASE_V`를 Story 1 보고서에 적는다.
  - [x] T1.2 — Write failing tests for the social action verb table
    - 새 `protocol/socialActions.test.ts`:
      - `SOCIAL_ACTION_VERBS`가 다음 40개를 이 순서로 담는다(원본 `global.c:251`의 `보아`, `:390-428`의 39개 — 클라이언트 `oracleVerbTable.ts:78,212-250`과 같은 순서): `보아, 감정표현, 노려봐, 끄덕, 응, 아니, 감, 감사, 미소, 청혼, 떨어, 해, 하품, 웃어, 미안, 악수, 하이파이브, 박수, 흡연, 담배, 절, 찔러, 춤, 노래, 울어, 달래, 당황, 생각, 부끄러, 놀려, 설레, 잘가, 바이, 안녕, 뽀뽀, 윙크, 구걸, 구박, 안아, 껴안아`. 기대값은 테스트에 리터럴로 적는다(표를 import해 비교하지 않는다).
      - 모든 동사가 `SOCIAL_ACTION_GROUP`에 있고 값 집합이 35개다. 별칭 다섯 쌍: `응→끄덕`, `감사→감`, `담배→흡연`, `잘가→바이`, `껴안아→안아`. 나머지 35개 동사는 자기 자신이 갈래다.
      - `TARGETED_GROUPS`는 32개이고 `감정표현`·`생각`·`부끄러`를 담지 않는다. `NO_MODIFIER_GROUPS`는 `['감정표현']`, `NEVER_TARGET_GROUPS`는 `['생각']`이다.
      - `socialActionSchema`가 40개를 모두 통과하고 `"춤춰"`·`""`·`"emote"`를 거부한다.
  - [x] T1.3 — Implement protocol/socialActions.ts with verbs, groups, and schema
    - `SOCIAL_ACTION_VERBS = [...] as const`, `type SocialActionVerb`, `socialActionSchema = z.enum(SOCIAL_ACTION_VERBS)`, `type SocialActionGroup`, `SOCIAL_ACTION_GROUP: Readonly<Record<SocialActionVerb, SocialActionGroup>>`, `TARGETED_GROUPS: ReadonlySet<SocialActionGroup>`, `NO_MODIFIER_GROUPS`, `NEVER_TARGET_GROUPS`. 문구는 두지 않는다(D1). 머리 주석에 원본 위치(`global.c:251,390-428`, `action.c:43-276`)와 "문구는 client `socialActionPhrases.ts`"를 적는다.
  - [x] T1.4 — Export the socialActions module from the protocol barrel
    - `protocol/index.ts`의 `chatEvents.js` export 블록 바로 뒤에 export 블록. `index.test.ts`는 바꾸지 않는다(새 export 단언은 `socialActions.test.ts`가 `../index.js`에서 import해 확인한다).
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`가 exit 0이고 `protocol/socialActions.test.ts`의 새 케이스가 통과한다
  - [x] `grep -nE "socialActions" packages/shared/src/protocol/index.ts`가 1줄 이상이다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter client type-check`가 exit 0이다
  - [x] `pnpm --filter shared lint`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --exit-code --name-only "$BASE" -- packages/shared/src/protocol/index.test.ts packages/shared/src/protocol/commands.test.ts packages/shared/src/protocol/chatEvents.test.ts`가 exit 0이고 출력이 없다
  - [x] 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 28f6245a76bd2f18e56890a175d31691971f4c52
- **Commit**: `feat(shared): 감정표현 40개 동사와 갈래 표를 더한다`
  ```
  원본 감정표현 명령의 40개 항목을 원본 순서의 정규 동사 목록으로 두고,
  별칭 다섯 쌍을 35갈래로 묶는 매핑과 대상 갈래 유무, 부사를 쓰지 않는
  갈래, 대상을 쓰지 않는 갈래를 데이터로 둔다. 문구는 두지 않는다.

  Refs #37
  ```

### [x] Story 2: chat:emote를 chat:action·chat:acted 와이어로 교체
- **Type**: tdd
- **Goal**: `chat:emote`를 지우고 `chat:action{action, target?, ordinal?, text?, id?}`과 `chat:acted`를 신설하며, `chat:said.channel`·서버 `ChannelDeliveryContext.channel`·`CHANNEL_METADATA`에서 `emote`를 뺀다. `PROTOCOL_VERSION`을 `BASE_V + 1`로 올린다(G1, D2·D3·D17).
- **Tasks**:
  - [x] T2.1 — Write failing schema tests for chat:action and chat:acted
    - `protocol/commands.test.ts`(허용 목록): `chat:emote` 케이스를 `chat:action` 케이스로 바꾼다 — 40개 동사 통과, `action: "춤춰"` 거부, `ordinal`만 있고 `target` 없음 거부, `ordinal: 0`·`1.5` 거부, `target` `CHAT_TARGET_MAX + 1` 거부, `text` `CHAT_TEXT_MAX + 1` 거부, 모르는 키 거부, `{ type: 'chat:emote', emote: '웃음' }`이 `clientCommandSchema`에서 거부.
    - `protocol/chatEvents.test.ts`(허용 목록): `chat:said{channel:'emote'}` 거부로 바꾸고, `chat:acted` 케이스를 더한다 — 세 시점 통과, `actorCharacterId`·`actorName` 한쪽만 null 거부, `perspective: 'actor'`에 `actorName: null` 거부, `target: { kind: 'creature', name: null }` 거부, `target: { kind: 'player', name: null }` 통과, `modifier`에 제어문자 거부, 이름 금지 문자 거부.
    - `protocol/events.test.ts`·`index.test.ts`·`version.test.ts`(허용 목록): `emote` 채널 단언 교체, `chatEmoteCommandSchema` export 단언을 `chatActionCommandSchema`·`chatActedEventSchema`로 교체, 버전 단언을 `BASE_V + 1`로.
  - [x] T2.2 — Replace the chat:emote schema with chat:action and add chat:acted
    - `chatCommands.ts`: `CHAT_EMOTE_MAX`·`chatEmoteCommandSchema`를 지우고 `chatActionCommandSchema = z.strictObject({ type: z.literal('chat:action'), action: socialActionSchema, target: z.string().min(1).max(CHAT_TARGET_MAX).optional(), ordinal: z.int().min(1).optional(), text: chatText.optional(), id: z.string().optional() }).refine(ordinal이 있으면 target도 있음)`. 머리 주석의 `chat:emote` 줄을 `chat:action`(target은 대상 질의일 뿐 표시에 쓰지 않는다 — D3)으로 바꾼다.
    - `chatEvents.ts`: `chatSaidEventSchema.channel`에서 `'emote'` 삭제. `chatActedEventSchema` 추가 — `action`, `perspective: z.enum(['actor','target','observer'])`, `actorCharacterId: z.string().min(1).nullable()`, `actorName: characterNameSchema(...).nullable()`, `target?: z.strictObject({ kind: z.enum(['player','creature']), name })`(player면 `characterNameSchema` nullable, creature면 `chatTextSchema` 계열 + `CHAT_TARGET_MAX` 상한 non-null — `superRefine`), `modifier?: chatTextSchema(...)`. refine: null 쌍 일치, `actor` 시점 이름 non-null.
    - `commands.ts`: import·union의 `chatEmoteCommandSchema` 줄을 `chatActionCommandSchema`로 교체(줄 수 불변). `events.ts`: 채팅 블록 끝에 `chatEvents.chatActedEventSchema,` 한 줄. `index.ts`: export 이름 교체·추가. `payloads.ts`: `CHAT_TEXT_MAX` 주석의 `chat:emote`를 `chat:action`으로.
    - `version.ts`: `PROTOCOL_VERSION`을 `BASE_V + 1`로, 머리 주석에 한 줄(`chat:emote` 삭제·`chat:said.channel` 축소 — 하위 비호환, `chat:action`·`chat:acted` 신설).
  - [x] T2.3 — Remove the emote branch from the server chat handler, channel port, and router
    - `ws/handlers/chat.ts`: `chat:emote` 갈래와 `toDeliveryContext`의 감정표현 분기·주석을 지운다. `chat:message`만 남는다. `ROOM_CHAT_MESSAGES.emoteSilenced`는 지우지 않는다(Story 4가 쓴다).
    - `ws/channelPort.ts`: `channel` 유니언과 `CHANNEL_METADATA`에서 `emote`를 지운다. `ws/router.ts`: `['chat:emote', chatHandler]` 줄과 주석의 `chat:emote` 언급을 지운다.
  - [x] T2.4 — Update client channel labels and event classification tables
    - `components/chatSaidParts.ts`: `CHANNEL_LABEL`의 `emote` 행과 머리 주석의 "감정"을 지운다. `describeChatEvent.ts` 머리 주석의 채널 목록에서 "감정"을 지운다.
    - `transport/errorLifetime.ts`: `'chat:yellEchoed': false,` 바로 뒤에 `'chat:acted': false,`. `components/combatLogFilter.ts`: `'chat:ignoreChanged': false,` 바로 뒤에 `'chat:acted': false,`.
  - [x] T2.5 — Update existing tests that used chat:emote or the emote channel
    - 허용 목록(사유: `chat:emote` 삭제·`emote` 채널 삭제): server `ws/handlers/chat.test.ts`, `ws/router.test.ts`, `ws/permissivePermissionAdapter.test.ts`, `ws/invisibleNameMasking.integration.test.ts`, `ws/channelPort.test.ts`, `ws/noopChannelAdapter.test.ts`, `ws/roomChannelAdapter.test.ts`, `ws/roomChannelPortAssembly.test.ts`, `ws/liveWorldWiring.test.ts`; client `components/describeChatEvent.test.ts`, `components/describeEvent.chat.test.ts`, `components/describeEvent.test.ts`.
    - 바꾸는 방법: `chat:emote` 전송 케이스는 `chat:emote`가 `bad_payload`로 거부됨을 보는 케이스로, `channel: 'emote'` 픽스처는 `pose`로 바꾼다(가림·fan-out 단언은 그대로). 감정표현 침묵 순서 케이스(`chat.test.ts`)는 지우고 Story 4 새 테스트가 같은 규칙을 고정한다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`·`pnpm --filter server test`·`pnpm --filter client test`가 exit 0이다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `grep -rnE "chat:emote|chatEmoteCommandSchema|CHAT_EMOTE_MAX" packages/shared/src packages/server/src packages/client/src --include='*.ts' --include='*.tsx'`의 출력이 `.test.ts` 파일의 "거부" 단언 줄뿐이고, 비테스트 파일은 `grep -rnE "chat:emote|chatEmoteCommandSchema|CHAT_EMOTE_MAX" packages/shared/src packages/server/src packages/client/src --include='*.ts' --include='*.tsx' --exclude='*.test.ts'`가 exit 1이고 출력이 없다
  - [x] `grep -nE "'emote'" packages/server/src/ws/channelPort.ts packages/shared/src/protocol/chatEvents.ts packages/client/src/components/chatSaidParts.ts`가 exit 1이고 출력이 없다
  - [x] `git diff -U0 "$BASE" -- packages/shared/src/protocol/commands.ts | grep -cE '^[-+][^-+]'`이 `4`를 출력한다(import 한 줄·union 한 줄 교체)
  - [x] 허용 목록 밖 기존 테스트 파일 무변경 — Story 보고서의 `git diff --name-only "$BASE" -- '*.test.ts'` 목록이 T2.1·T2.5 허용 목록의 부분집합이다
  - [x] `pnpm --filter shared build` 뒤 세 패키지 `type-check`·`lint`가 exit 0이다
  - [x] 공통 지침의 줄 수 기준(`commands.ts` ≤ B, `events.ts` ≤ B + 2, `router.ts` ≤ B + 2, `errorLifetime.ts` ≤ B + 6, `combatLogFilter.ts` ≤ B + 4)을 지킨다
  - [x] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 10d826123fd74e1116f92f2cc250bdc793cc9b3f
- **Commit**: `feat(shared): chat:emote를 허용 목록이 있는 chat:action으로 바꾼다`
  ```
  자유 별칭과 확인되지 않은 대상 이름을 싣던 chat:emote를 지우고, 40개
  정규 동사 enum과 대상 질의·서수·부사 원문을 싣는 chat:action, 시점별
  감정표현 결과 chat:acted를 둔다. chat:said와 방 채널 메타에서 emote
  채널을 빼고, 클라이언트 채널 머리말·이벤트 분류표를 맞춘다. 하위
  비호환이라 프로토콜 버전을 올린다.

  Refs #37
  ```

### [x] Story 3: 서버 감정표현 순수 판정(부사·시점·이름 가림)
- **Type**: tdd
- **Goal**: 새 `server/src/chat/socialAction.ts`에 부사 결정(§1.1.1 5·6), 수신자 시점 판정, 수신자별 이름 가림을 적용한 `chat:acted` 빌더를 순수 함수로 둔다(G2, D5·D6·D7·D19 아님·D20).
- **Tasks**:
  - [x] T3.1 — Write failing tests for modifier resolution
    - 새 `chat/socialAction.test.ts`, `resolveModifier({ text, targetResolved, group })`:
      - 대상 찾음 `철수 크게` → `크게`, 대상 못 찾음 `철수 크게` → `철수 크게`, 대상 찾음 `철수` → `undefined`, `생각` + 대상 찾음 `철수 조용히` → `철수 조용히`, `감정표현` + 어떤 text → `undefined`, `text` 없음 → `undefined`, 공백만 → `undefined`, 서수 숫자 보존 `고블린 2` + 대상 찾음 → `2`, 줄바꿈·제어문자는 `normalizeChatText`로 정규화된 결과.
  - [x] T3.2 — Write failing tests for perspective and name masking
    - `perspectiveOf(recipientId, actorId, target)`: 행위자 → `actor`, 플레이어 대상 → `target`, 그 밖 → `observer`, 몬스터 대상일 때 행위자 외 전원 `observer`.
    - `buildActedEvent(input, recipientId)`: 대상 갈래면 `target` 필드를 싣고 무대상 갈래면 싣지 않는다(`부끄러` + 대상 찾음 → `target` 없음). 투명(PINVIS) 행위자는 PDINVI 없는 관찰자에게 `actorCharacterId`·`actorName` null 쌍, PDINVI 관찰자·행위자 본인에게 이름. 투명 플레이어 대상은 PDINVI 없는 관찰자에게 `name: null`, 행위자·대상 본인에게 이름. 몬스터 대상 이름은 가리지 않는다. 가림 판정(`resolveActorFlags`)이 던지면 그 수신자에게만 null(fail-closed). `modifier`가 없으면 키가 없다.
    - 빌더 결과가 `chatActedEventSchema.parse`를 통과한다(세 시점 모두).
  - [x] T3.3 — Implement chat/socialAction.ts pure functions
    - `resolveModifier`, `perspectiveOf`, `buildActedEvent`. 입력 타입 `ActedInput = { action, group, actor: { characterId, name, flags }, target?: { kind: 'player', characterId, name, flags } | { kind: 'creature', name }, modifier?, targeted: boolean }`. 가림은 `isInvisibleTo`(`world/occupantVisibility.ts`)를 쓰고 행위자 flags는 입력으로 1회 받는다(`createSpeakerMask` 선례). 수신자 flags 조회 실패 처리는 기존 `maskOrFailClosed` 선례를 따른다(위치는 `grep -rnE "maskOrFailClosed" packages/server/src`로 찾는다).
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 `chat/socialAction.test.ts`의 새 케이스가 통과한다
  - [x] `grep -nE "^import .*from '\.\./ws/" packages/server/src/chat/socialAction.ts`가 exit 1이고 출력이 없다(도메인 순수 모듈이 ws를 import하지 않는다)
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — Story 보고서의 `git diff --name-only HEAD -- '*.test.ts'`가 새 파일 `chat/socialAction.test.ts`만 보인다(`git status --porcelain`의 `??` 항목)
  - [x] 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: a73608eed90f85b4f4dfce8011c30fcfdccf88fa
- **Commit**: `feat(server): 감정표현 부사·시점·이름 가림 판정을 더한다`
  ```
  원본 감정표현의 부사 시작점 규칙(대상 해석 결과와 생각·감정표현
  예외)과 수신자별 행위자·대상·관찰자 시점, 투명 행위자·대상의 이름
  가림을 순수 함수로 두고 수신자마다 chat:acted를 만드는 빌더를 둔다.

  Refs #37
  ```

### [x] Story 4: chat:action 핸들러와 라우터 등록
- **Type**: tdd
- **Goal**: 새 `ws/handlers/socialAction.ts`가 은신 해제 → 침묵 거부 → 방·이름 해석 → 대상 해석(몬스터 → 플레이어, 서수, 지목 가시성) → 부사 → 방 점유자별 `chat:acted` 송신을 하고, 라우터가 시전 deps가 있을 때 `chat:action`을 등록한다(G2, D3·D4·D6·D8·D20).
- **Tasks**:
  - [x] T4.1 — Write failing handler tests for order, targeting, and delivery
    - 새 `ws/handlers/socialAction.test.ts`(시전 deps 테스트 헬퍼 재사용 — `ws/handlers/teach.testutil.ts` 또는 `attack.testutil.ts`의 fake 패턴):
      - 은신 해제가 침묵 거부보다 먼저 — PSILNC여도 `releaseStealth` 1회 호출 후 `error{rule_rejected, "한마디도 할수 없습니다!", correlationId}`.
      - 몬스터 우선 — 같은 이름 몬스터와 플레이어가 함께 있으면 몬스터 대상. 서수 2는 두 번째 몬스터. 몬스터가 없으면 플레이어.
      - 자기 자신 지목 → 무대상 갈래, 부사에 자기 이름 포함(`철수 크게` → `modifier: '철수 크게'`).
      - `부끄러` + 대상 찾음 → `target` 없음, `modifier`에서 첫 단어 제거.
      - 대상 못 찾음 → 거부가 아니고 무대상 갈래(부사 = text 전체).
      - 방 미해석·행위자 이름 미해석 → 송신 0, 반환 `undefined`.
      - 다른 방 점유자는 받지 않는다. 몬스터 대상은 수신자가 아니다. 같은 방 투명 점유자도 받는다(D20 — 시야·은신·듣기거부를 보지 않는다).
      - `chat:said`가 나가지 않는다(`ChannelPort.deliver` 0회).
  - [x] T4.2 — Implement the social action handler
    - `createSocialActionHandler(deps: SocialActionDeps): CommandHandler`. `SocialActionDeps = Pick<CastHandlerDeps, 'resolveRoom' | 'resolveRoomCreature' | 'resolveRoomPlayer' | 'resolveActorFlags' | 'resolveCharacterName' | 'sendToRoom' | 'releaseStealth'>` — 시전 deps가 그대로 만족한다. 흐름은 스펙 §3.3 1~8. 대상 질의는 `normalizeChatText(command.target)` 뒤 비면 대상 없음. 플레이어 대상 flags는 `resolveActorFlags(targetId)`.
  - [x] T4.3 — Register chat:action in the router cast block
    - `ws/router.ts`: import 한 줄, 기존 `if (deps?.cast !== undefined)` 블록 안에 `registry.set('chat:action', createSocialActionHandler(deps.cast))` 한 줄. `createCommandRegistry` 주석의 항상 등록 목록에서 `chat:emote`가 빠졌는지 확인한다.
    - 새 `ws/router.socialAction.test.ts`: `deps.cast` 없으면 `chat:action`이 `unknown_type`, 있으면 핸들러가 호출된다. `chat:emote` 프레임은 스키마 단계(`bad_payload`)에서 거부된다.
  - [x] T4.4 — Add a live-world integration test for chat:action perspectives
    - 새 `ws/socialActionLiveWorld.integration.test.ts`(`multiAccountLiveWorld.testutil.ts` 하네스, 실소켓 3개 — 행위자·대상·관찰자 같은 방, 다른 방 1개는 선택): `철수 웃어`(대상 갈래) → 행위자 `perspective: 'actor'`, 대상 `target`, 관찰자 `observer`이고 세 이벤트의 `action`·`target.name`이 같다. 다른 방 접속자는 받지 않는다. 무대상 `웃어` → 행위자·관찰자 2시점. 몬스터 대상(방에 몬스터가 있는 월드 방을 쓴다) → 행위자·관찰자에 `target.kind: 'creature'`.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T4.1·T4.3·T4.4의 새 케이스가 통과한다
  - [x] `grep -nE "'chat:action'" packages/server/src/ws/router.ts`가 1줄이다
  - [x] `git diff -U0 "$BASE" -- packages/server/src/ws/router.ts`의 hunk가 Story 2의 삭제와 이 Story의 import·등록 줄, 주석 줄뿐이다(Story 보고서에 hunk 목록)
  - [x] `git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/chatChannelDeps.ts packages/server/src/ws/chatChannelDeps.test.ts packages/server/src/ws/commandRegistryDeps.ts`가 exit 0이고 출력이 없다(소셜 채팅 묶음 무변경)
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `router.ts` ≤ B + 2, 새 파일은 각각 400줄 미만이다
  - [x] 기존 테스트 파일 무변경 — Story 보고서의 변경 테스트 파일 목록이 이 Story의 새 파일 세 개뿐이다
  - [x] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: cda7d0301aa6184fe9fc405624a61a25cde3bfc3
- **Commit**: `feat(server): 감정표현 명령을 방 사람·몬스터 대상으로 판정한다`
  ```
  chat:action이 은신을 먼저 풀고 침묵을 거부한 뒤, 방 몬스터·방 사람
  순서로 대상을 지목 규칙과 서수로 해석하고, 부사를 정해 방 점유자마다
  시점과 이름 가림이 다른 chat:acted를 보낸다. 대상 이름은 서버가 해석한
  표시 이름만 싣는다. 시전 의존이 있을 때 라우터에 등록한다.

  Refs #37
  ```

### [x] Story 5: 클라이언트 감정표현 문구(35갈래 원문 전사)
- **Type**: tdd
- **Goal**: 새 `components/socialActionPhrases.ts`에 `action.c:106-274`의 35갈래 3시점(무대상 2시점) 문구·기본 부사·`%j` 조사 코드를 원문 그대로 전사하고, 새 `components/describeSocialEvent.ts`가 `chat:acted`를 그 문구로 그린다(G3, D7).
- **Tasks**:
  - [x] T5.1 — Transcribe action.c phrases into a reference excerpt for the Story report
    - `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/action.c | sed -n '106,274p'` 출력을 Story 보고서에 붙인다. 테스트 기대값(T5.2)은 이 출력에서 직접 옮기고, 문구 표(T5.3)를 import해 만들지 않는다.
  - [x] T5.2 — Write a 40-row table test for chat:acted rendering against action.c lines
    - 새 `components/describeSocialEvent.test.ts`. 40개 동사마다 한 행(`verb`, `line`(예: `':109-113'`), 대상 갈래 행위자·대상·관찰자 문구, 무대상 갈래 행위자·관찰자 문구)을 두는 표 주도 테스트(`it.each`). 고정 입력: 행위자 `철수`, 플레이어 대상 `영희`, 기본 부사(`modifier` 없음). 대상 갈래가 없는 `감정표현`·`생각`·`부끄러`는 무대상 두 문구만. 별칭(`응`·`감사`·`담배`·`잘가`·`껴안아`)은 정규 갈래와 같은 문구가 나오는지 같은 표에서 본다.
    - 원문 결함 유지(D7) 단언: `아니`·`하이파이브` 대상 갈래 관찰자 문구에 사용자 부사가 없다, `떨어`·`하품` 관찰자 문구가 `영희님를`, `설레` 대상 문구가 "당황해합니다", `흡연` 무대상 관찰자 꼬리 `푸우~~`.
    - 규칙 단언: 사용자 부사 `modifier: '크게'` → `{s}` 자리 `크게 `, 행위자 null → `누군가가`, 플레이어 대상 null → `누군가를`(`%j` "3")·`누군가와`(`%j` "2"), 플레이어 대상 이름 → `영희님을`·`영희님과`, 몬스터 대상 `고블린` → `고블린을(를)`·`고블린과(와)`, 고정 조사 `{대}에게` → `영희님에게`, 앞뒤 줄바꿈 제거(`노래`·`웃어`).
  - [x] T5.3 — Implement socialActionPhrases.ts as transcription data
    - `SOCIAL_ACTION_PHRASES: Readonly<Record<SocialActionGroup, Phrase>>`(키 누락은 컴파일 오류). `Phrase = { targeted?: { actor, target, observer, defaultModifier, josa?: 'object' | 'with' }, untargeted: { actor, observer, defaultModifier } }`. 토큰: `{행이}`(행위자 `%M이`), `{대}`(대상 `%M`), `{j}`(`%j`), `{s}`(부사). 각 갈래 위에 원본 줄 번호 주석(`// action.c:109-113`).
  - [x] T5.4 — Implement describeSocialEvent.ts and delegate from describeChatEvent
    - `describeSocialEvent(event: ServerEvent): string | undefined` — `chat:acted`만 다루고 나머지는 `undefined`. 갈래는 `SOCIAL_ACTION_GROUP[event.action]`, 대상 갈래 여부는 `event.target !== undefined`.
    - `describeChatEvent.ts`: import 한 줄, `default:` 앞에 `case 'chat:acted': return describeSocialEvent(event)` 두 줄, 머리 주석에 한 줄. `describeEvent.ts`는 바꾸지 않는다(기존 위임이 받는다).
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 `describeSocialEvent.test.ts`의 40행 표와 규칙 단언이 통과한다
  - [x] 40행 전수 — `grep -cE "line: '\:[0-9]+-[0-9]+'" packages/client/src/components/describeSocialEvent.test.ts`가 `40` 이상이다
  - [x] 독립 기대값 — `grep -nE "socialActionPhrases" packages/client/src/components/describeSocialEvent.test.ts`가 exit 1이고 출력이 없다
  - [x] `wc -l packages/client/src/components/socialActionPhrases.ts packages/client/src/components/describeSocialEvent.ts`가 각각 400 미만이다
  - [x] `git diff --exit-code --name-only "$BASE" -- packages/client/src/components/describeEvent.ts`가 exit 0이고 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — Story 보고서의 변경 테스트 파일 목록이 새 파일 `describeSocialEvent.test.ts`뿐이다
  - [x] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: fdb6fc52e10f961d0c0bf6c281f7266971f8bb49
- **Commit**: `feat(client): 감정표현 결과를 원본 3시점 문구로 그린다`
  ```
  원본 감정표현 35갈래의 행위자·대상·관찰자 문구와 기본 부사, 조사
  코드를 원문 그대로 데이터로 옮기고, chat:acted를 시점과 갈래에 맞는
  문구로 로그에 쓴다. 원본 문구의 결함도 그대로 둔다.

  Refs #37
  ```

### [x] Story 6: 클라이언트 감정표현 입력 해석 (2a 끝)
- **Type**: tdd
- **Goal**: 입력란의 40개 동사(접두 포함)를 `chat:action`으로 보낸다 — 정규 동사, 첫 단어 대상 질의·서수, 동사 앞 원문 부사(G3, D9).
- **Tasks**:
  - [x] T6.1 — Write failing tests for resolveVerbEntry and the verb table parity
    - 새 `commandLine/resolveVerb.entry.test.ts`: `resolveVerbEntry('웃')` → `{ verb: '웃어', handler: 'action' }`, `resolveVerbEntry('응')` → `응` 항목, `resolveVerbEntry('')` → null, 일치 없음 → null. 기존 `resolveVerb.test.ts`는 바꾸지 않는다.
    - 같은 파일: `ORACLE_VERB_TABLE`의 `handler: 'action'` 항목 동사 목록이 shared `SOCIAL_ACTION_VERBS`와 같은 순서·같은 집합이다(스펙 §3.10 shared 케이스를 클라이언트로 옮김 — "스펙과 다르게 정한 점" 4).
  - [x] T6.2 — Write failing SOV tests for interpretSocialAction
    - 새 `commandLine/interpretSocialAction.test.ts`(`interpretCommandLine` 경유): `웃어` → `{type:'chat:action', action:'웃어'}`, `철수 웃어` → `{action:'웃어', target:'철수', text:'철수'}`, `철수 크게 웃어` → `{target:'철수', text:'철수 크게'}`, `고블린 2 찔러` → `{action:'찔러', target:'고블린', ordinal:2, text:'고블린 2'}`, `응` → `{action:'응'}`, `웃` → `{action:'웃어'}`, `Kim Big Smile 웃어` → `{target:'kim', text:'Kim Big Smile'}`(대상 질의는 토크나이저 소문자, 부사 원문 보존), 대상 단어가 `CHAT_TARGET_MAX` 초과 → `target`·`ordinal` 없음·`text` 유지, 본문이 `CHAT_TEXT_MAX` 초과 → 로컬 거부 `너무 깁니다.`, `고블린 0 찔러`(서수 1 미만) → `target`·`ordinal` 없음, `웃어.` → passthrough(말하기).
  - [x] T6.3 — Implement resolveVerbEntry and interpretSocialAction
    - `resolveVerb.ts`: `resolveVerbEntry(verb): OracleVerbEntry | null`를 내보내고 `resolveVerb`는 `resolveVerbEntry(verb)?.handler ?? null`로 바꾼다(해석 규칙 무변경).
    - 새 `commandLine/interpretSocialAction.ts`: `interpretSocialAction(verb: SocialActionVerb, parsed, head)`. 대상 단어·본문 상한은 shared `chatActionCommandSchema` 필드 스키마로 판정한다. 거부 문구는 `CHAT_LOCAL_REJECT.tooLong`을 import해 쓴다. 결과 명령은 `chatActionCommandSchema.parse`로 한 번 더 검증한다.
    - `interpretCommandLine.ts`: import 두 줄, `resolveVerb` 호출을 `resolveVerbEntry`로 바꾸고, `isChatHandler` 갈래 앞에 `if (entry?.handler === 'action') return interpretSocialAction(entry.verb as SocialActionVerb, parsed, chatHeadOf(line))` 한 줄(정규 동사 타입 좁힘은 `socialActionSchema.safeParse`로 하고 실패하면 passthrough). `HANDLERS` 표는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T6.1·T6.2의 새 케이스가 통과한다
  - [x] `git diff --exit-code --name-only "$BASE" -- packages/client/src/commandLine/resolveVerb.test.ts packages/client/src/commandLine/interpretCommandLine.test.ts packages/client/src/commandLine/oracleVerbTable.ts`가 exit 0이고 출력이 없다(기존 해석 회귀 무변경)
  - [x] `git diff -U0 "$BASE" -- packages/client/src/commandLine/interpretCommandLine.ts`의 hunk가 import, `resolveVerbEntry` 호출 줄, `action` 갈래 한 줄뿐이다(`HANDLERS` 표 무변경)
  - [x] 줄 수 기준 `interpretCommandLine.ts` ≤ B + 4, 새 파일은 각각 400줄 미만이다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 2a 묶음 점검 — `pnpm --filter shared test`·`pnpm --filter server test`·`pnpm --filter client test`가 모두 exit 0이다(분할 병합 단위)
  - [x] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: bb317ddae138ba58303482e5969a527b2cc6980f
- **Commit**: `feat(client): 감정표현 동사 입력을 chat:action으로 해석한다`
  ```
  입력란의 감정표현 40개 동사를 원본 동사 해석 순서(정확 일치 우선,
  첫 접두 일치)로 정규 동사로 고르고, 첫 단어를 대상 질의·서수로,
  동사 앞 원문을 부사 원문으로 실어 보낸다. 상한을 넘는 대상 단어는
  빼고 보내며 본문은 송신 없이 거부한다.

  Refs #37
  ```

> **분할 경계** — 여기까지가 2a `social-actions`(G1~G3)다. 리뷰에서 분할이 결정되면 Story 11의 감정표현 몫(T11.1의 감정표현 절, T11.2, T11.3, T11.6의 감정표현 용어)을 이 뒤 별도 커밋으로 2a에 붙이고, Story 7~10과 Story 11 나머지를 2b `world-notices`로 옮긴다. 2b는 2a 병합 뒤 develop에서 시작하며 Story 7에서 `PROTOCOL_VERSION`을 그때의 develop + 1로 다시 올린다.

### [x] Story 7: chat:notice 와이어와 공지 문구
- **Type**: tdd
- **Goal**: `chat:notice`(`arrived`·`departed`·`died`·`levelUp`·`prestige` 판별 union)를 shared에 두고, 클라이언트 분류표에 행을 더하며 `describeSocialEvent`가 원문 공지 문구를 그린다(G4 와이어, D10·D19).
- **Tasks**:
  - [x] T7.1 — Write failing schema tests for chat:notice kinds
    - 새 `protocol/chatNotice.test.ts`: 다섯 kind 통과(`died.killer`의 `null`·`{kind:'creature', name}`·`{kind:'player', name: null}`·`{kind:'player', name: '철수'}`), `levelsGained: 0` 거부, `level: 0` 거부, `characterClass: 13`·`-1` 거부, 모르는 kind 거부, `creature` 처치자 `name: null` 거부, 이름 금지 문자 거부, `serverEventSchema`가 `chat:notice`를 받는다.
  - [x] T7.2 — Add chatNoticeEventSchema to chatEvents and register it
    - `chatEvents.ts`: `chatNoticeEventSchema = z.strictObject({ type: z.literal('chat:notice'), notice: z.discriminatedUnion('kind', [...]) })` — kind 판별 union을 `notice` 안에 두어 토픽 4가 kind를 더할 때 바깥 variant를 늘리지 않는다. 필드는 스펙 §3.2 표대로, 이름은 `characterNameSchema`, 몬스터 이름은 금지 문자 refine + `CHAT_TARGET_MAX`.
    - `events.ts`: 채팅 블록 끝에 한 줄. `index.ts`: export 한 이름. `version.ts`·버전 테스트는 바꾸지 않는다(같은 PR).
  - [x] T7.3 — Classify chat:notice in client event tables
    - `errorLifetime.ts`: `'chat:acted': false,` 바로 뒤에 `'chat:notice': false,`. `combatLogFilter.ts`: 같은 자리 한 줄.
  - [x] T7.4 — Write failing tests and implement notice texts in describeSocialEvent
    - `describeSocialEvent.test.ts`에 공지 표(다섯 kind, 일곱 문구): `### 전사 철수님이 들어오셨습니다.`(`classLabel` 사용, 직업 코드 표 두 개 이상), `### 철수님이 나가셨습니다.`, `### 애석하게도 철수님이 죽었습니다.`, `### 애석하게도 철수님이 고블린에게 죽었습니다.`, `### 애석하게도 철수님이 영희에게 죽었습니다.`(플레이어 처치자 "님" 없음), 처치자 null 플레이어 → `누군가에게`, `### 철수님이 12레벨로 올랐습니다!`, `### 철수님이 12레벨로 3단계 올랐습니다!`, `### 철수님께서 초인이 되셨습니다!!`.
    - `describeSocialEvent.ts`에 `chat:notice` 갈래, `describeChatEvent.ts`에 `case 'chat:notice'` 위임 한 줄.
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`·`pnpm --filter client test`가 exit 0이고 T7.1·T7.4의 새 케이스가 통과한다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다(재증가 없음)
  - [x] `git diff --exit-code --name-only HEAD~1 -- packages/shared/src/protocol/version.ts packages/shared/src/protocol/version.test.ts packages/shared/src/protocol/index.test.ts`가 exit 0이고 출력이 없다(이 Story는 번호를 바꾸지 않는다)
  - [x] `pnpm --filter shared build` 뒤 세 패키지 `type-check`·`lint`가 exit 0이고 `pnpm --filter server test`가 exit 0이다
  - [x] 줄 수 기준 `events.ts` ≤ B + 2, `errorLifetime.ts` ≤ B + 6, `combatLogFilter.ts` ≤ B + 4, `chatEvents.ts` < 400
  - [x] 기존 테스트 파일 무변경 — Story 보고서의 변경 테스트 파일 목록이 새 파일 `chatNotice.test.ts`와 Story 5에서 만든 `describeSocialEvent.test.ts`뿐이다
  - [x] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 4d5454c0ce2db7a319944bf6a875cabf7f4c31f9
- **Commit**: `feat(shared): 전 서버 공지 chat:notice 와이어와 문구를 더한다`
  ```
  입장·퇴장·사망·레벨 상승·초인 승급 공지를 kind 판별 union 하나로 싣는
  chat:notice를 두고, 클라이언트가 원본 공지 문구로 그린다. 처치자는
  몬스터 이름 또는 수신자 기준으로 가린 플레이어 이름이다.

  Refs #37
  ```

### [x] Story 8: 공지 fan-out 모듈과 수련 레벨·초인 공지
- **Type**: tdd
- **Goal**: 새 `ws/worldNotice.ts`가 공지 빌더와 수신자 단위 격리 fan-out을 두고, 수련 성공이 `levelUp`·`prestige` 공지를 보낸다(G4, D11·D15, OQ1).
- **Tasks**:
  - [x] T8.1 — Write failing tests for the world notice fan-out
    - 새 `ws/worldNotice.test.ts`: `broadcastWorldNotice(deps, build, { refuseNoBroadcast, exclude })` — `liveRegistry.list()` 전원에게 보낸다, `refuseNoBroadcast: true`면 `noBroadcast === true` 캐릭터를 뺀다(입장·퇴장용), `false`면 `noBroadcast`도 받는다(사망·레벨·초인용), `exclude` id는 받지 않는다, 수신자 하나의 송신 예외가 나머지를 막지 않고 `logError` 1건, `build`가 수신자 id를 받아 수신자별 이벤트를 만든다. 빌더 다섯 개가 `chatNoticeEventSchema.parse`를 통과한다.
    - `createWorldAnnouncer(castDeps)` — 조립 시점에 `liveRegistry`·`sendToCharacter`를 읽지 않는다(호출 때 읽는다).
  - [x] T8.2 — Implement ws/worldNotice.ts builders and broadcastWorldNotice
    - `WorldNoticeDeps = { liveRegistry: Pick<LiveCharacterRegistry, 'list'>, sendToCharacter, logError: SafeLogError }`. 빌더 `arrivedNotice(character)`·`departedNotice(name)`·`diedNotice(name, killer)`·`levelUpNotice(name, level, levelsGained)`·`prestigeNotice(name)`. 순회·격리는 `globalChatBroadcast.ts`와 같은 형태(`isolateCall`·`safeLogError`).
    - `createWorldAnnouncer(source: Pick<CastHandlerDeps, 'liveRegistry' | 'sendToCharacter' | 'logger'>)` → `(event, excludeCharacterId) => void`(필터 없음).
  - [x] T8.3 — Write failing train handler tests for level and prestige announcements
    - 새 `ws/handlers/train.announce.test.ts`(기존 `trainHandler.testutil.ts` 재사용): 1단계 → 다른 접속자에게 `levelUp{level, levelsGained: 1}`, 응답 끝에 같은 공지 이벤트(응답 순서 `progress:trained → character:stats → chat:notice`), 여러 단계 → `levelsGained: n`, 초인 승급(`prestige: 'caretaker'`) → `prestige` 공지, 무적 전환(`prestige: 'invincible'`, `levelsGained: 0`) → 공지 0(OQ1), 거부·해제 동반 거부 → 공지 0, `announce` 미주입이면 응답이 지금과 같은 두 이벤트.
  - [x] T8.4 — Add optional announce to the train handler and wire it in command deps
    - `train.ts`: `TrainHandlerDeps.announce?: (event: ChatNoticeEvent, excludeCharacterId: string) => void`. 성공 확정 뒤 `prestige === 'caretaker'`면 `prestigeNotice`, 아니면 `levelsGained >= 1`이면 `levelUpNotice`, 그 밖 없음. 공지가 있고 `announce`가 있으면 `announce(notice, actor.characterId)`를 부르고 응답 배열 끝에 공지를 붙인다("스펙과 다르게 정한 점" 3). 헤더 주석에 한 문단.
    - `commandRegistryDeps.ts`: `train: wiring.trainDeps` 줄을 `train: { ...wiring.trainDeps, announce: createWorldAnnouncer(wiring.castDeps) }`로(import 한 줄).
    - 허용 목록(사유: D15 감싸기로 참조 동일성 단언이 필드 단언으로 바뀜): `ws/commandRegistryDeps.test.ts`의 `expect(deps?.train).toBe(wiring.trainDeps)` 한 줄을 `trainDeps` 필드가 같은 참조이고 `announce`가 함수인지 보는 단언으로 바꾼다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T8.1·T8.3의 새 케이스가 통과한다
  - [x] 기존 수련 테스트 무변경 — `git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/handlers/train.test.ts packages/server/src/ws/trainUpDmgLiveWorld.integration.test.ts packages/server/src/progression`이 exit 0이고 출력이 없다
  - [x] `git diff -U0 "$BASE" -- packages/server/src/ws/commandRegistryDeps.test.ts | grep -cE '^-[^-]'`이 `1`을 출력한다
  - [x] 줄 수 기준 `commandRegistryDeps.ts` ≤ B + 4, `train.ts` < 800, 새 파일은 각각 400줄 미만이다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 756556d1c4b0f5c2d648f7d43e8748dc04839b1d
- **Commit**: `feat(server): 전 서버 공지 송신과 수련 레벨·초인 공지를 더한다`
  ```
  라이브 접속자 전원에게 수신자 단위로 격리해 공지를 보내는 모듈을 두고,
  잡담듣기 거부 필터를 공지 종류별로 고를 수 있게 한다. 수련으로 레벨이
  오르거나 초인이 되면 다른 접속자에게 공지하고 본인 응답 끝에도 싣는다.
  무적 전환은 레벨이 1에서 끝나 공지하지 않는다.

  Refs #37
  ```

### [x] Story 9: 플레이어 사망 공지
- **Type**: tdd
- **Goal**: 라운드 통지기 5단계와 `notifyPlayerDeath`가 부활 알림 앞에 사망 공지를 보낸다 — 대련장(RSUVIV) 제외, 처치자는 라운드 = 몬스터, PvP = 플레이어(수신자별 가림), DoT·낙상 = 없음(G4, D14·D19, OQ4·OQ6·OQ7).
- **Tasks**:
  - [x] T9.1 — Write failing tests for death notices in both notification paths
    - 새 `ws/combatRoundNotifier.deathNotice.test.ts`: 사망자마다 `chat:notice{died}`가 `revival`보다 먼저, 처치자 `{kind:'creature', name: report.creature.name}`, 다른 방·`noBroadcast` 접속자도 받는다, RSUVIV 방 사망 → 공지 0, 공지 송신 예외가 부활 알림을 막지 않는다, `liveRegistry.list`가 없는 deps → 공지 0·나머지 단계 그대로.
    - 새 `ws/playerDeathNotice.deathNotice.test.ts`: `killerId` 없음 → `killer: null`, 있음 → `{kind:'player', name}`, PINVIS 처치자는 PDINVI 없는 수신자에게 `name: null`·PDINVI 수신자에게 이름, RSUVIV → 공지 0, 순서 `death-notice → revival`.
  - [x] T9.2 — Send death notices from the round notifier and notifyPlayerDeath
    - `worldNotice.ts`에 `sendDeathNotice(deps, { deadName, room, killer })` — `room.flags`에 `RSUVIV`(`world/moveGates.ts`)가 있으면 아무것도 하지 않는다. 플레이어 처치자는 수신자별 빌더에서 `isInvisibleTo(resolveActorFlags(killerId), resolveActorFlags(recipientId), killerId, recipientId)`로 가린다(판정 예외 → 가림).
    - `combatRoundNotifier.ts`: deps 타입의 `liveRegistry`를 `Pick<LiveCharacterRegistry, 'get' | 'register'> & Partial<Pick<LiveCharacterRegistry, 'list'>>`로, 5단계 루프의 `revival` 앞에 `isolate(ctx, id, 'death-notice', …)` 한 단계.
    - `playerDeathNotice.ts`: 같은 타입 확장, `PlayerDeathTarget.killerId?: string`, `firePlayerDeath` 뒤 `revival` 앞에 `isolate('death-notice', …)`. `list`가 없으면 건너뛴다(OQ4).
    - `attackPlayer.ts`·`offensiveAtPlayer.ts`: `notifyPlayerDeath` 대상 객체에 `killerId: attackerId`·`killerId: casterId` 한 필드.
  - [x] T9.3 — Add death notice integration tests and update strict frame assertions
    - 새 `ws/worldNoticeDeathLiveWorld.integration.test.ts`: 몬스터에게 죽은 플레이어의 사망 공지가 다른 방 접속자에게 도착한다(`creatureTickLiveWorld` 하네스 패턴), PvP 사망 공지의 처치자 이름(`pvpLiveWorld` 하네스 패턴).
    - `pnpm --filter server test`를 돌려 새 `chat:notice{died}` 프레임 때문에 실패하는 기존 테스트를 찾는다. 허용 목록(사유: 사망 공지 프레임 추가 — 와이어 변경): 사망 경로의 통합·단위 테스트(`creatureTickLiveWorld.*`, `healthPulseLiveWorld*`, `moveFallLiveWorld`, `pvpLiveWorld`, `pvpSpellLiveWorld`, `combatRoundNotifier.test.ts` 등) 중 실패한 파일. 고치는 방법은 (a) 기대 프레임 순서에 `chat:notice` 한 항목을 그 자리에 넣거나 (b) 새 헬퍼 `ws/worldNotice.testutil.ts`의 `skipWorldNotices(reader)`로 공지 프레임을 건너뛰는 것 둘뿐이다. 다른 단언은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T9.1·T9.3의 새 케이스가 통과한다
  - [x] `git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/handlers/move.ts packages/server/src/ws/pvpWiring.ts packages/server/src/ws/healthPulseWiring.ts packages/server/src/ws/liveWorldWiring.ts`가 exit 0이고 출력이 없다(OQ4·OQ6)
  - [x] T9.3 허용 목록 준수 — Story 보고서에 바뀐 기존 테스트 파일마다 `파일 | 바꾼 줄 수 | (a)/(b)` 표가 있고, `git diff -U0 "$BASE" -- <그 파일들> | grep -E '^-[^-]' | grep -vE 'chat:notice|reader|next\('`가 exit 1이고 출력이 없다
  - [x] 줄 수 기준 `attackPlayer.ts`·`offensiveAtPlayer.ts` ≤ B + 2, `combatRoundNotifier.ts`·`playerDeathNotice.ts`·`worldNotice.ts` < 400
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 49a77227ddc722b94be2847a34a78366a4ceda9c
- **Commit**: `feat(server): 플레이어 사망을 전 서버에 공지한다`
  ```
  몬스터 라운드 사망과 DoT·낙상·PvP 사망의 두 통지 지점에서 부활 알림
  앞에 사망 공지를 보낸다. 대련장 사망은 공지하지 않고, 처치자는 몬스터
  이름 또는 수신자 기준으로 가린 플레이어 이름이다. 사망 seam 조립은
  바꾸지 않는다.

  Refs #37
  ```

### [x] Story 10: 입장·퇴장 공지
- **Type**: tdd
- **Goal**: 새 `ws/worldNoticeWiring.ts`의 `withWorldNotices(wiring)`가 라이브 배치(새 배치만)와 세션 종결(`shutdown` 제외)을 감싸 입장·퇴장 공지를 보내고, `plugin.ts`는 `createLiveWorldWiring` 결과를 감싸는 한 지점만 바뀐다(G4, D11·D12·D13, OQ3·OQ8).
- **Tasks**:
  - [x] T10.1 — Write failing tests for withWorldNotices
    - 새 `ws/worldNoticeWiring.test.ts`: 레지스트리에 없던 캐릭터의 `place` → 입장 공지 1(입장자 본인은 제외 — "스펙과 다르게 정한 점" 2), 이미 등록된 캐릭터의 `place`(rebind) → 0, DM(class 12)·`dmInvisible` → 0, CARETAKER(10)·SUB_DM(11) → 공지, `noBroadcast` 수신자 제외. 퇴장: 사유 `shutdown` → 0, `quit`·`graceExpired`·`idleTimeout`·`evictedByNewLogin` → 각 1, SUB_DM → 공지·DM → 0, `dmInvisible` → 0, 라이브 엔트리 없는 종결 → 0, 내부 `onSessionEnd`가 던지면 공지 여부는 같고 예외는 전파된다. 감싼 묶음의 다른 필드(`castDeps`·`resolveRoom`·`getDeps` 등)와 `liveWorldBinding`의 `entry` 외 필드가 입력과 같은 참조(`toBe`), `entry.hydrate`·`entry.release`도 같은 참조.
  - [x] T10.2 — Implement withWorldNotices around entry.place and onSessionEnd
    - `withWorldNotices(wiring: LiveWorldWiring): LiveWorldWiring` — `{ ...wiring, liveWorldBinding: { ...binding, entry: { ...binding.entry, place } }, lifecyclePort: { onSessionEnd } }`(`wrapLiveEntryWithCombat`의 스프레드 선례). 입장: 호출 전 `liveRegistry.get(id) === undefined`면 새 배치, 내부 `place` 뒤 공지(`refuseNoBroadcast: true`, `exclude: id`). 퇴장: 내부 호출 전에 엔트리의 이름·class·`dmInvisible`을 읽고 `try/finally`로 내부 호출 뒤 공지(`refuseNoBroadcast: true`). 공지 deps는 `wiring.castDeps`(`liveRegistry`·`sendToCharacter`·`logger`).
  - [x] T10.3 — Wrap createLiveWorldWiring with withWorldNotices in plugin.ts
    - `plugin.ts`: import 한 줄, `: createLiveWorldWiring(liveWorldDeps, {…})`를 `withWorldNotices(createLiveWorldWiring(…))`로(줄 수 +1~3). `app.decorate('wsLifecyclePort', …)`·`createResolveDisconnect`·셧다운 조율기가 감싼 포트를 받는다(OQ3).
  - [x] T10.4 — Add live-world integration tests for arrival and departure
    - 새 `ws/worldNoticeLiveWorld.integration.test.ts`(`multiAccountLiveWorld.testutil.ts`): 두 번째 접속의 입장 공지가 첫 접속에 도착하고 두 번째 접속 자신에게는 오지 않는다, `설정 잡담듣기` 뒤에는 도착하지 않는다, `끝`(quit) 퇴장 공지, link-dead 뒤 유예 안 재연결은 입장·퇴장 공지 0, 같은 캐릭터 새 로그인(evict)은 퇴장·입장 공지 각 1(순서 퇴장 → 입장), 서버 종료 일괄 종결은 퇴장 공지 0.
  - [x] T10.5 — Fix strict frame sequences broken by arrival and departure notices
    - `pnpm --filter server test`를 돌려 새 입장·퇴장 공지 프레임 때문에 실패하는 기존 다중 접속 테스트를 찾는다. 허용 목록·고치는 방법은 T9.3과 같다((a) 기대 순서에 `chat:notice` 삽입, (b) `skipWorldNotices`). 다른 단언은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T10.1·T10.4의 새 케이스가 통과한다
  - [x] `git diff -U0 "$BASE" -- packages/server/src/ws/plugin.ts`의 hunk가 import 한 줄과 `withWorldNotices(` 감싸기뿐이고, `wc -l packages/server/src/ws/plugin.ts`가 B + 3 이하이면서 750 이하다(D13)
  - [x] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 제외)이 exit 0이고 출력이 없다(`liveWorldWiring.ts`·`sessionFsm.ts`·`resolveDisconnect.ts`·`sessionLifecycle.ts`·`liveSessionLifecycleAdapter.ts`·`liveEntryWiring.ts` 포함)
  - [x] T10.5 허용 목록 준수 — Story 보고서 표와 `git diff -U0 "$BASE" -- <그 파일들> | grep -E '^-[^-]' | grep -vE 'chat:notice|reader|next\('`가 exit 1이고 출력이 없다
  - [x] G5 무변경 — `git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/handlers/globalChat.ts packages/server/src/ws/globalChatBroadcast.ts`가 exit 0이고 출력이 없다(D16)
  - [x] 새 파일은 각각 400줄 미만이다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이고 `pnpm --filter client test`가 exit 0이다
- **Done**: 7a30e683db8fb030e63f97b087ecb2854c9cc5e4
- **Commit**: `feat(server): 월드 입장·퇴장을 전 서버에 공지한다`
  ```
  라이브 월드에 새로 배치된 캐릭터의 입장과 세션 종결의 퇴장을 잡담듣기
  거부자를 뺀 접속자에게 알린다. 유예 안 재연결은 공지하지 않고 같은
  캐릭터 새 로그인은 퇴장·입장을 모두 알리며, 서버 종료는 공지하지
  않는다. 진입 배치와 종결 포트를 감싸는 한 지점만 연결에 더한다.

  Refs #37
  ```

### [ ] Story 11: 기준 문서 갱신
- **Type**: config
- **Goal**: 새 진입 문서 `docs/specs/social-chat.md`가 감정표현·전역 공지 판정과 와이어·일일한도 재검토 결론을 담고, 관련 기준 문서·용어집이 이 토픽의 동작에 맞으며, `transport-protocol.md`에는 버전·이력·링크만 더한다(G5·G6, D16·D18, 스펙 §3.11).
- **Tasks**:
  - [ ] T11.1 — Write docs/specs/social-chat.md as the social chat entry document
    - 절: 개요(E7 분할과 이 문서가 받는 범위, 2a/2b 경계), 감정표현(판정 흐름·40개 동사와 35갈래 표·부사 규칙·시점·가림·수신자), 전역 공지(종류·조건·필터·훅 지점 표, 입장자 본인 제외와 수련 본인 응답 끝 공지), 일일한도 재검토 결론(D16 — "공지는 서버 전역 시각을 기록하지 않는다 — PBRSND 생산자(운영자 플래그 명령)를 이식할 때 공지 송신 지점 다섯 곳에서 시각을 기록하고 `globalChat.ts` 판정 2를 더한다"), 와이어(`chat:action`·`chat:acted`·`chat:notice`, `PROTOCOL_VERSION` 값과 D17 재번호 규칙), 결정 표(이 토픽의 유효한 결정 D1~D20과 이 계획의 OQ 결정 이전), 원본과의 알려진 차이(문구 결함 유지, "(*)" 미표기, PDMINV 가림 없음(#325), 무적 전환 공지 없음(OQ1), 퇴장 공지가 link-dead 유예(기본 30초) 뒤(OQ8), 입장자 본인 미수신, PvP 처치자 가림이 투명 해제로 사실상 일어나지 않음(OQ7)).
  - [ ] T11.2 — Record the protocol bump and a link in transport-protocol.md
    - `PROTOCOL_VERSION` 줄(`:31`)을 새 값으로, "직전 bump" 문단(`:33`)을 이 토픽으로 바꾸고 기존 문단은 "그 전 bump"로, 이력 목록·bump 표에 한 줄씩, `chat:*` 절에 세 줄 요약과 `social-chat.md` 링크. 기존 v47 채팅 상세는 옮기지 않는다(D18). 변경 전·후 줄 수를 Story 보고서에 적는다.
  - [ ] T11.3 — Resolve the emote allowlist constraints in freechat-permission-seam.md
    - `ChannelDeliveryContext.channel`·`CHANNEL_METADATA`에서 `emote` 삭제, 채팅 핸들러 절의 `chat:emote` 갈래 삭제, §제약사항의 "감정표현 허용 목록·`target` 검증은 뒤 토픽"과 "40개 별칭 allowlist 값 검증 보류"를 `chat:action`(`social-chat.md`)으로 해소했다는 문장으로 교체.
  - [ ] T11.4 — Update combat, items-equipment, progression, session-lifecycle docs
    - `combat.md:555,620`·`items-equipment.md:594`: 사망 전체 방송 알려진 차이를 해소로(통지 지점 두 곳, `assembleDeathSeams.ts` 헤더 :199-202 문장은 파일 동결로 남아 있음을 한 줄 — OQ6).
    - `progression.md`: 레벨 상승·초인 공지, 무적 전환 무공지(OQ1, `:115` 근처).
    - `session-lifecycle.md`: 입장·퇴장 공지 시점(새 배치·종결, rebind 무공지, evict 퇴장 → 입장, shutdown 무공지).
  - [ ] T11.5 — Replace chat:emote references in character-flags and magic docs
    - `character-flags.md`·`magic.md`의 `chat:emote` 언급을 `chat:action`으로 고친다(`grep -nE "chat:emote" docs/specs/character-flags.md docs/specs/magic.md`로 위치 확인).
  - [ ] T11.6 — Add social action and world notice terms to the glossary
    - `docs/glossary.md`: 감정표현(원본 `action`, 와이어 `chat:action`·`chat:acted`, 갈래·부사), 전 서버 공지(`chat:notice`, kind 다섯 개). 기존 "표현"(pose) 항목과 구분하는 한 줄.
- **Completion Criteria**:
  - [ ] `test -f docs/specs/social-chat.md`가 exit 0이고, `grep -cE "chat:(action|acted|notice)" docs/specs/social-chat.md`가 3 이상이다
  - [ ] `grep -oE "PROTOCOL_VERSION = [0-9]+" docs/specs/transport-protocol.md`의 숫자가 `packages/shared/src/protocol/version.ts`의 값과 같고, `grep -nE "social-chat\.md" docs/specs/transport-protocol.md`가 1줄 이상이다
  - [ ] `wc -l docs/specs/transport-protocol.md`가 B + 8 이하다(D18)
  - [ ] `grep -nE "chat:emote" docs/specs/character-flags.md docs/specs/magic.md`가 exit 1이고 출력이 없다
  - [ ] `grep -nE "chat:emote" docs/specs/freechat-permission-seam.md | grep -vE "chat:action|삭제"`가 exit 1이고 출력이 없다
  - [ ] `grep -nE "PBRSND" docs/specs/social-chat.md`가 1줄 이상이다(D16 결론)
  - [ ] `grep -nE "감정표현" docs/glossary.md`와 `grep -nE "chat:notice" docs/glossary.md docs/specs/session-lifecycle.md docs/specs/progression.md docs/specs/combat.md`가 파일마다 1줄 이상이다
  - [ ] `git diff --name-only HEAD`가 `docs/specs/` 아래 파일과 `docs/glossary.md`만 출력한다(코드 무변경). 직전 Story 진행 표시로 `docs/topics/social-actions-and-world-notices/implementation-plan.md`가 함께 나올 수 있으며 이는 허용한다
  - [ ] 공통 지침의 동결 파일 diff 0 명령(`plugin.ts` 제외)이 exit 0이고 출력이 없다
- **Commit**: `docs(specs): 감정표현과 전 서버 공지 기준 문서를 더하고 갱신한다`
  ```
  소셜 채팅 진입 문서에 감정표현 판정·동사 표·부사·시점·가림과 전 서버
  공지의 조건·필터·송신 지점, 일일한도 재검토 결론, 와이어를 적는다.
  자유채팅 권한 문서의 감정표현 제약을 해소하고 사망·수련·세션 문서와
  용어집을 맞춘다. 프로토콜 문서에는 올린 번호와 이력, 링크만 더한다.

  Refs #37
  ```

## 스펙 Open Questions 처리

| # | 결정 | 근거 |
|---|---|---|
| OQ1 무적 전환 공지의 레벨 값 | (b) 공지하지 않는다. 수련 공지 규칙은 `prestige === 'caretaker'` → `prestige`, 그 밖 `levelsGained >= 1` → `levelUp`, 나머지 없음이다. 알려진 차이로 `social-chat.md`·`progression.md`에 적는다(Story 8 T8.3이 고정) | `progression/train.ts:181-185`는 prestige 분기에서 `levelsGained: 0`을 돌려주고, `shared/progression/prestige.ts:62-69`의 `invinciblePrestige`는 `level: 1`로 끝난다. (a) "1레벨로 올랐습니다!"는 레벨이 오르지 않은 값을 "올랐다"고 알리고, `chat:notice.levelUp.levelsGained`의 하한(≥ 1)을 맞추려면 없는 값을 지어내야 한다. 원본의 "2레벨" 공지는 포트가 재현하지 않는 fall-through(`progression.md:115`)의 결과라 그 fall-through를 이식할 때 함께 넣는다 |
| OQ2 `resolveRoomPlayer`와 `find_crt` | 같은 규칙으로 보고 그대로 쓴다. 차이 하나(CARETAKER+ PDMINV 플레이어)는 알려진 차이로 둔다 | `world/roomTargetResolvers.ts:214-230`(`resolveTargetableOccupantName`)은 이름이 해석되는 점유자 중 관찰자에게 투명(`isInvisibleTo` — PINVIS이고 관찰자 PDINVI 없음)한 점유자만 빼고 서수 슬롯을 소모하지 않는다(`:299-300`). 은신(PHIDDN)은 거르지 않는다(`:300`) — 원본·glossary "은신 — 이름으로는 지목된다"와 같다. 플레이어 PDMINV 제외는 포트에 PDMINV를 켜는 명령이 없어(#325) 관측되지 않는다. 몬스터 경로 `isCreatureTargetable`(`:183-187`)은 원본 결합 조건 그대로다 |
| OQ3 `withWorldNotices` 감싸기 안전성 | 안전하다. 스프레드로 `entry.place`와 `lifecyclePort`만 바꾼다 | `liveEntryWiring.ts:93-141`의 `wrapLiveEntryWithCombat`이 이미 `{ ...entryCore, place, release }` 스프레드로 감싼다 — `entry`는 `this`에 의존하지 않는 클로저 객체다. `liveSessionLifecycleAdapter.ts:122-146`은 `liveRegistry.get`으로 엔트리를 읽은 뒤 마지막 단계에서 `release`하므로, 내부 호출 **전** 조회가 엔트리를 돌려준다. evict는 "hydrate → 형제 evict(`onSessionEnd`) → place" 순서(`:133-135` 주석)라 퇴장 → 입장 순으로 공지된다. `plugin.ts:371-372`의 `effectiveLifecyclePort`가 `wiring?.lifecyclePort`를 고르므로 `app.decorate('wsLifecyclePort')`(`:387`)·`createResolveDisconnect`(`:395-405`)·셧다운 조율기(`reason: 'shutdown'`)가 모두 감싼 포트를 받고, 감싼 포트는 `shutdown`을 공지하지 않는다. 명시 `lifecyclePort` 인자(테스트 스파이)는 그대로 우선한다 |
| OQ4 통지기 deps 타입 확장 | `CombatRoundNotifierDeps.liveRegistry`·`PlayerDeathNoticeDeps.liveRegistry`에 `list`를 **선택(`Partial`)** 으로 더한다. `list`가 없는 deps는 사망 공지를 건너뛴다. 실소켓 통합 테스트(Story 9 T9.3)가 프로덕션 조립에서 공지가 나감을 고정한다 | 프로덕션 조립은 모두 전체 레지스트리를 넘긴다 — `liveWorldWiring.ts:474-475`(`notifierDeps.liveRegistry: bundle.liveRegistry`), `moveWiring.ts:18-19`(`attackDeps.liveRegistry`), `pvpWiring.ts:37`(`attack.liveRegistry`), `healthPulseWiring.ts:77`(`'get' \| 'register' \| 'list'`). 필수로 넓히면 `handlers/move.ts:59-60`의 `MoveFallDeps extends PlayerDeathNoticeDeps`가 `liveRegistry: Pick<'get' \| 'register'>`로 좁혀 타입 오류가 나 동결 파일 `move.ts`를 고쳐야 하고, `playerDeathNotice.test.ts:39`의 fake(`{ get }`)도 바꿔야 한다. 선택이면 두 파일 모두 무변경이다. 스펙의 대안("`castDeps`에서 송신기를 꺼냄")은 필요 없다 |
| OQ5 감정표현 문구 결함 유지 | 기본값(D7, 원문 그대로)으로 확정한다. Story 5 T5.2가 결함 네 종류를 단언으로 고정한다 | 문구 결함 수정은 스펙 §5 비목표다. 고치기로 하면 `socialActionPhrases.ts` 데이터와 T5.2 기대값만 바뀐다 |
| OQ6 `assembleDeathSeams.ts` 헤더 문장 | 스펙 기본값대로 `assembleDeathSeams.ts`는 바꾸지 않는다. 해소는 `social-chat.md`·`combat.md`·`items-equipment.md`에만 적고, `combat.md`에 "헤더 :199-202 문장은 파일 동결로 남아 있다"를 한 줄 둔다(Story 11 T11.4) | D14 — 사망 공지는 통지 지점에서 보내 seam은 전송하지 않는다. 파일 줄 수(737)와 병행 토픽 동결 목록을 건드리지 않는다. 공통 지침의 동결 diff 0 명령이 매 Story 확인한다 |
| OQ7 PvP 처치자 가림 시점 | 가림 코드는 그대로 둔다(수신자별 `isInvisibleTo`, 판정 예외 → 가림). 실제로는 거의 일어나지 않음을 알려진 차이로 적는다 | 근접 PvP는 `handlers/attack.ts:343`에서 `releaseInvisibility(actor.characterId, 'attack')`을 타격 전에 부르고, 공격 주문 PvP도 `executeOffensiveSpell.ts:117`의 deps `releaseInvisibility`(→ `castUnveil.ts:77`)로 시전 전에 푼다. 사망 공지는 그 뒤 `notifyPlayerDeath`에서 나가므로 처치자는 보통 이미 보인다. 투명 해제가 없는 미래 경로(예: 투명 유지 DoT 처치자)를 위해 원본 `%1m` 경로를 유지한다 |
| OQ8 퇴장 공지 지연 | 원본과 다른 시점을 유지하고 알려진 차이로 적는다. `quit`(`끝`)은 즉시, 끊김은 유예 만료 뒤다 | `config/env.ts:49` `WS_RECONNECT_GRACE_MS` 기본 30000ms(30초). 유예 안 재연결은 월드를 떠난 적이 없어 공지하지 않는 것이 D12의 의미에 맞고, 즉시 퇴장 공지를 내면 재연결 때 입장 공지가 필요해 rebind 무공지 규칙과 충돌한다 |

## 스펙과 다르게(또는 더 구체적으로) 정한 점

| 항목 | 스펙 | 계획 | 이유 |
|---|---|---|---|
| 1. 감정표현 핸들러 deps·등록 위치 | §3.1 `SocialChatDeps`에 `resolveRoom`·`resolveRoomCreature`·`resolveRoomPlayer`·`sendToRoom`·`releaseStealth`를 더하고, 라우터 `deps.social` 블록에 등록 | `SocialChatDeps`·`chatChannelDeps.ts`·`commandRegistryDeps.ts`는 바꾸지 않는다. 핸들러 deps는 `Pick<CastHandlerDeps, …>`이고 라우터의 기존 `deps.cast` 블록에서 `createSocialActionHandler(deps.cast)`로 등록한다 | `chatChannelDeps.test.ts:53-56`이 "소셜 채팅 묶음은 은신 해제 헬퍼를 싣지 않는다(잡담·환호는 은신을 풀지 않는다)"를 단언한다. 필요한 필드는 모두 시전 deps에 이미 있어(`combatHandlerDeps.ts:56-74`) 묶음을 넓힐 이유가 없고, 기존 테스트·조립 파일이 무변경이다. 라우터 hunk는 class-self-buff-skills의 `upDmg` 뒤 블록과도 떨어진다 |
| 2. 입장 공지 수신자 | §1.1.2 메모·§3.5 "입장 공지는 본인도 받는다(본인 포함)" | 입장자 본인은 받지 않는다(`exclude: 입장자 id`). 알려진 차이로 `social-chat.md`에 적는다 | `sessionFsm.ts:111-121`은 `place`를 `session:entered` emit **앞에서** 부른다. 감싼 `place`에서 본인에게 보내면 본인 소켓의 첫 프레임이 `chat:notice`가 되어 `transport-protocol.md` 진입 이벤트 순서(`session:* → world:room → inventory:snapshot → character:stats`, `sessionFsm.ts:103-104`) 계약을 깬다. `sessionFsm.ts`는 동결이라 emit 뒤로 옮길 수 없고, `queueMicrotask` 지연은 순서를 지키지만 모든 라이브 월드 통합 테스트의 진입 직후 프레임에 공지를 끼워 넣는다 |
| 3. 수련 공지의 본인 전달 | §3.5 "`deps.announce?.(…)`" — 공지가 라이브 접속자 전원에게 | `announce(notice, actorId)`는 수련한 본인을 빼고 보내고, 핸들러가 같은 공지를 응답 배열 끝에 붙인다(`progress:trained → character:stats → chat:notice`) | 핸들러 안에서 `sendToCharacter`로 본인에게 보내면 반환 응답보다 먼저 도착해 "수련 성공 응답과 함께"(§3.5)의 순서가 뒤집히고, 기존 `train.test.ts`·`trainUpDmgLiveWorld.integration.test.ts`의 첫 프레임 단언을 깬다. 원본도 본인 결과 문구 뒤에 `broadcast_all`한다(command7.c:640-660) |
| 4. 동사 표 ↔ 오라클 동사 표 일치 테스트 위치 | §3.10 shared `socialActions.test.ts`가 `oracleVerbTable`과 대조 | shared 테스트는 40개 리터럴로 고정하고, `oracleVerbTable`과의 같은 순서·집합 대조는 client `resolveVerb.entry.test.ts`에 둔다(Story 6 T6.1) | shared는 client를 import할 수 없다(의존 방향 client → shared) |
| 5. 통지기 `liveRegistry.list` | §3.1 "deps `liveRegistry` 타입에 `list`를 더한다(타입만)" | 선택(`Partial<Pick<…,'list'>>`)으로 더하고 없으면 사망 공지를 건너뛴다 | OQ4 근거. `handlers/move.ts`·`pvpWiring.ts`·`healthPulseWiring.ts`와 기존 fake 테스트를 무변경으로 둔다 |
| 6. 서수 1 미만 | §3.4 3 "`ordinal`(1이면 생략)" | `ordinal`이 1 미만(`고블린 0 찔러`)이면 `target`·`ordinal`을 함께 뺀다 | 와이어 `ordinal`은 `int ≥ 1`이다. 원본 `find_crt`는 `match`가 1부터 세어 서수 0 이하와 맞는 대상이 없으므로 서버 결과(무대상, 부사 = 줄 전체)가 같다 — 상한 초과 대상 단어 생략(D9)과 같은 이유 |
| 7. `chat:notice` 형태 | §3.2 "`kind`로 갈리는 판별 union" | 바깥은 `{ type: 'chat:notice', notice: <kind 판별 union> }` 한 variant | `serverEventSchema`는 `type` 판별 union이라 같은 `type`의 variant를 여러 개 둘 수 없다. 안쪽 union에 토픽 4가 kind를 더해도 바깥 variant·분류표는 그대로다(D10 의도) |
| 8. 문구 토큰 | §3.4 `{행}`·`{대}`·`{s}`·`{j}` | 행위자는 `{행이}` 토큰 하나(원본 `%M이`)로 전사한다 | 모든 행위자 자리가 고정 조사 "이"와 붙어 있고 D7이 `<이름>님이`/`누군가가`로 조사째 바꾸므로, 토큰을 조사째 두면 치환 규칙이 한 줄이다 |
| 9. 와이어 Story 분리 | §1.3 한 PR, 번호 한 번 | `chat:action`·`chat:acted`(Story 2, 번호 +1)와 `chat:notice`(Story 7, 번호 그대로)를 나눈다 | 분할 경계(2a/2b)에서 앞 묶음만 병합할 수 있게 한다. 한 PR이면 번호는 한 번만 오르고, 분할되면 2b가 Story 7에서 다시 올린다 |
| 10. `roomChannelPortAssembly.ts` 주석 | §3.8 무변경 | 무변경. 머리 주석(`:14`, `:154`)의 "say·yell·pose·emote" 표기는 남는다 | 동결 목록 유지. 주석만 낡고 동작은 `ChannelDeliveryContext.channel` 타입을 따른다. 다음 정리 토픽이나 #332에서 고친다 |
| 11. 기존 테스트 변경 범위 | §3.10에 언급 없음 | Story 2(와이어 삭제)·Story 8(`commandRegistryDeps.test.ts` 한 줄)·Story 9·10(새 공지 프레임)에 허용 목록과 고치는 방법 두 가지를 정한다 | 새 공지는 라이브 접속자 전원에게 가므로 다중 접속·사망 경로의 엄격한 프레임 순서 단언에 끼어든다. 고치는 방법을 "기대 순서에 삽입" 또는 "공지 건너뛰기 헬퍼"로 묶어 다른 단언이 함께 바뀌지 않게 한다 |
