# Implementation Plan: follow-group-commands

## Overview

원본 `따라`(`follow`)·`내보내`(`lose`)·`그룹`·`무리`(`group`)·`그룹말`·`무리말`·`=`(`gtalk`) 네 명령과, 추종 관계가 원본에서 영향을 주는 세 지점(대장 이동 때 따르는 사람 이동, 접속 종료 정리, 귀환 그룹 게이트)을 이식한다. 추종 관계는 원본처럼 저장하지 않고 라이브 전용 저장소 `FollowRegistry` 하나가 갖는다. 와이어는 명령 4·이벤트 5를 더해 `PROTOCOL_VERSION`을 70 → 71로 올린다. Story는 와이어·클라이언트 분류(1) → 순수 저장소·판정(2) → 따라·내보내 핸들러와 세션 종료 래퍼·등록(3) → 그룹 목록·그룹말(4) → 따르는 사람 이동 래퍼(5) → 귀환 게이트와 실소켓 통합(6) → 입력란·표시(7) → 기존 기준 문서의 와이어·동사·채널 표(8) 순서다. 앞 Story만으로도 빌드·테스트가 초록이다(와이어만 있으면 `unknown_type`, 서버만 있으면 입력란은 passthrough). 새 기준 문서 `docs/specs/follow-group.md`는 문서 단계에서 쓰므로 Story로 두지 않는다.

## Spec Reference

> Based on: `docs/topics/follow-group-commands/spec.md` (확정 커밋 67d86876, 이 계획에서 수정하지 않는다)
> Decisions: `docs/topics/follow-group-commands/spec-decisions.md`

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행한다. 도구에 넘기는 glob 인자는 모두 작은따옴표로 감싼다. 아래 줄 번호는 develop 67d86876 작업 트리에서 다시 잰 값이다(스펙 실측 0b717d9f 이후 develop에는 `docs/topics/` 커밋만 들어와 코드 줄 번호가 같다). 착수 때 `MB`에서 다시 확인한다.

### P-0 기준점과 도우미

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
# 추가 줄만 뽑는다(파일 머리 '+++' 제외). 경로 인자를 받는다.
added() { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]' ; }
# 삭제 줄만 뽑는다(파일 머리 '---' 제외).
removed() { git diff -U0 "$MB" -- "$@" | grep -E '^-[^-]' ; }
```

- 새 파일은 만들자마자 `git add -N <path>`로 의도 추가해 `git diff "$MB"`·`--numstat`에 잡히게 한다.
- 로컬 기록은 `docs/_local/topics/follow-group-commands/`(git-ignored)에 둔다.

### P-L 줄 수 상한

- 첫 Story 시작 전에 아래 표의 기존 파일마다 `MB` 시점 줄 수 B를 잰다: `git show "$MB:<path>" | wc -l` → `docs/_local/topics/follow-group-commands/line-baseline.txt`(한 줄에 `<path> <B>`).
- 각 Story 커밋 전 `wc -l <path>`가 B + N 이하인지 확인한다. N은 스펙 §3.10 표를 그대로 쓰고, "조정" 표시 행만 이 계획 값(사유 병기)을 쓴다. 스펙 B는 0b717d9f 실측이다.
- 모든 새 파일(테스트 포함)은 400줄 미만이고, 스펙 §3.1이 적은 상한(예: `followRules.ts` < 220)이 있으면 그 값 미만이다. 기존 코드 파일은 800줄 미만을 유지한다.

| 파일 | 스펙 B | N | Story | 비고 |
|---|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 773 | +6 | 1 | 800 미만 |
| `packages/shared/src/protocol/events.ts` | 783 | +7 | 1 | 800 미만(790) |
| `packages/shared/src/protocol/index.ts` | 442 | +30 | 1 | |
| `packages/shared/src/protocol/version.ts` | 102 | +4 | 1 | 값 줄 교체 + 71 단락(빈 주석 줄 1 + 3줄) |
| `packages/shared/src/protocol/version.test.ts` | 13 | ±0 | 1 | |
| `packages/shared/src/protocol/index.test.ts` | 129 | ±0 | 1 | |
| `packages/client/src/components/combatLogFilter.ts` | 206 | +6 | 1 | |
| `packages/client/src/components/combatLogFilter.test.ts` | 685 | +30 | 1 | |
| `packages/client/src/transport/errorLifetime.ts` | 289 | +6 | 1 | |
| `packages/client/src/transport/errorLifetime.test.ts` | 251 | +5 | 1 | |
| `packages/client/src/components/streamChannel.ts` | 92 | +4 | 1 | 1행 머리 주석은 교체(±0, P-A) |
| `packages/client/src/components/streamChannel.test.ts` | 335 | +6 | 1 | **조정**(스펙 +5). `CHAT_STREAM_CHANNELS` 정확 일치 목록(244-253)에 `group` 행 1줄을 더해야 한다(P-T G3) |
| `packages/client/src/components/ChannelFilter.test.tsx` | (MB 실측) | ±0 | 1 | **조정**(스펙 미기재). `LABELS`(9)가 체크박스 수와 정확 일치(P-T G4) |
| `packages/client/src/App.channelFilter.test.tsx` | 184 | ±0 | 1 | |
| `packages/client/e2e/channelFilter.spec.ts` | (MB 실측) | ±0 | 1 | **조정**(스펙 미기재). `CHANNEL_LABELS`(14)가 체크박스 수와 정확 일치(P-T G5) |
| `packages/server/src/ws/router.ts` | 573 | +14 | 3·4·5 | **조정**(스펙 +13). import가 넷이다(`GroupHandlerDeps` 타입·`follow.js`·`groupTalk.js`·`followMovement.js`). Story 3 +8, Story 4 +3, Story 5 +2, 등록 블록 주석 1줄 여유 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 148 | +8 | 3·6 | **조정**(스펙 +5). `group: assembleGroupDeps(castDeps, combatRegistry, followRegistry, resolveConnection)`은 100자를 넘어 prettier 형태로 6줄(여는 줄 + 인자 4 + 닫는 줄)이다. import 1 + Pick 1 + 6 |
| `packages/server/src/ws/liveWorldWiring.ts` | 583 | +3 | 3 | **조정**(스펙 +2). `FollowRegistry` 타입 import 1줄이 더 든다 |
| `packages/server/src/ws/plugin.ts` | 748 | +1 | 3 | 800 미만(749) |
| `packages/server/src/ws/movementCommandDeps.ts` | 125 | +8 | 6 | |
| `packages/server/src/ws/handlers/recall.ts` | 125 | +6 | 6 | |
| `packages/server/src/world/recall.ts` | 67 | +10 | 6 | |
| `packages/server/src/world/recall.test.ts` | (MB 실측) | +1 | 6 | **조정**(스펙은 고치지 않는다고 적음). `RECALL_MESSAGES` 정확 일치 단언(16-19)에 `inGroup` 1줄을 넣어야 한다(P-T G8) |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 178 | +5 | 7 | |
| `packages/client/src/commandLine/interpretCommandLine.test.ts` | (MB 실측) | +4 | 7 | **조정**(스펙 미기재). 46행 passthrough 단언을 `group:follow` 명령 단언으로 바꾼다(P-T G7, prettier 형태 최대 5줄) |
| `packages/client/src/components/describeEvent.ts` | 745 | +3 | 7 | 800 미만(748) |
| `packages/client/src/components/EventLog.tsx` | (MB 실측) | +1 | 7 | **조정**(스펙 동결). `group:members`는 `"  " + %14s` 정렬 공백과 여러 줄이라 `MULTILINE_EVENT_TYPES`(40-56)에 넣지 않으면 공백이 접혀 D11 표시가 깨진다(`finger:result` 선례, 55행) |
| `docs/specs/transport-protocol.md` | 965 | +2 | 8 | **조정**(스펙 +1). 상단 새 "직전 bump" 행 1 + 변경 이력 목록 `70→71` 행 1(896행 뒤, 선례) |
| `docs/specs/command-line-verbs.md` | 195 | +4 | 8 | |
| `docs/specs/movement-rooms.md` | 491 | +2 | 8 | |
| `docs/specs/social-chat-ui.md` | 131 | +1 | 8 | |
| `docs/glossary.md` | 174 | +3 | 8 | |

### P-A 추가 전용

- 각 Story 커밋 전 `git diff --numstat "$MB"`의 삭제 열(둘째 열)이 아래 표의 파일을 빼고 모두 `0`이다. 표의 파일은 삭제 수가 기대값(또는 상한) 이하이고, 삭제된 줄이 "바뀌는 줄" 범위 안에 있다(`git diff -U0 "$MB" -- <path>`의 hunk 머리 `@@ -a,b`로 확인).
- 바꾼 줄과 새 줄만 prettier 형식(printWidth 100, 세미콜론 없음, 작은따옴표)으로 맞춘다. 기존 파일 전체 포맷은 하지 않는다 — 무관한 줄 삭제가 P-A에 잡힌다.
- 삽입 위치 고정 규칙: 함수 시그니처·객체 리터럴·배열에 항목을 더할 때는 기존 줄을 고치지 않고 새 줄을 **삽입**한다(마지막 항목 뒤 쉼표가 이미 있는 파일 관례).

| 파일 | 기대 삭제 | Story | 바뀌는 줄 (develop 67d86876, MB에서 다시 확인) |
|---|---|---|---|
| `packages/shared/src/protocol/version.ts` | 1 | 1 | 102행 `export const PROTOCOL_VERSION = 70` |
| `packages/shared/src/protocol/version.test.ts` | 2 | 1 | 5행 테스트 이름("…70이다"), 6행 `toBe(70)` |
| `packages/shared/src/protocol/index.test.ts` | 1 | 1 | 97행 `toBe(70)` |
| `packages/client/src/components/streamChannel.ts` | 1 | 1 | 1행 머리 주석 "채팅 채널 8개" → "9개" |
| `packages/client/src/components/streamChannel.test.ts` | 2 | 1 | 243행 테스트 이름 `eight` → `nine`, 262행 `.toBe(8)` → `.toBe(9)` |
| `packages/client/src/components/ChannelFilter.test.tsx` | 2 | 1 | 9행 `LABELS`(`'이야기'` 뒤 `'그룹말'`), 21행 테스트 이름 `eight` → `nine` |
| `packages/client/src/App.channelFilter.test.tsx` | 1 | 1 | 87행 `toHaveLength(8)` → `9` |
| `packages/client/e2e/channelFilter.spec.ts` | 2 | 1 | 14행 `CHANNEL_LABELS`(`'이야기'` 뒤 `'그룹말'`), 28행 단계 이름 "8개" → "9개" |
| `packages/server/src/ws/plugin.ts` | 2 | 3 | 346행 `withWorldNotices(createLiveWorldWiring(liveWorldDeps, {` → `withWorldNotices(withFollowGroups(createLiveWorldWiring(liveWorldDeps, {`, 352행 `}))` → `})))`. 두 줄의 들여쓰기·모양은 기존 그대로 둔다 |
| `packages/server/src/ws/router.ts` | 2 | 5 | 277·278행 `registry.set('world:move'/'world:go', …)` — 감싸기 함수 호출로 바꾼다. 감싸기 함수 정의 1줄은 276행 뒤 삽입(100자 이하) |
| `packages/server/src/ws/commandRegistryDeps.ts` | 1 | 6 | 140행 `recall: assembleRecallDeps(wiring.moveDeps, wiring.attackDeps),` → 셋째 인자 `wiring.followRegistry`(한 줄 유지, 100자 이하) |
| `packages/server/src/world/recall.ts` | ≤4 | 6 | 10-12행(그룹 게이트를 "두지 않는다" 주석 3줄), 60행 `judgeRecall` JSDoc("전투 → 광장 → 박탈") |
| `packages/server/src/ws/handlers/recall.ts` | ≤2 | 6 | 39행 JSDoc("그룹 단계는 없다(D3)"), 79행 주석("전투 → 광장 → 박탈 여부") |
| `packages/client/src/commandLine/interpretCommandLine.test.ts` | 1 | 7 | 46행 `expect(interpretCommandLine('무한도사 따라')).toStrictEqual({ kind: 'passthrough' })` |
| `docs/specs/transport-protocol.md` | 2 | 8 | 31행 `PROTOCOL_VERSION = 70` 값, 33행 `- 직전 bump(69 → 70 …`의 맨 앞 단어 |
| `docs/specs/command-line-verbs.md` | 1 | 8 | 151행 남는 passthrough 표 `#37 E7` 행(끝의 `follow`·`lose`·`group`·`gtalk` 네 항목 삭제) |
| `docs/specs/movement-rooms.md` | ≤4 | 8 | 256행 귀환 2단계 문장, 413행 `go` 원본 차이의 "추종자", 465행 결정 행, 486행 결정 행 |
| `docs/specs/social-chat-ui.md` | ≤3 | 8 | 15행 "체크박스 8개", 30행 "채널 9개"(game 포함 → 10개), 87행 "채팅 채널 8개" |

`movementCommandDeps.ts`·`liveWorldWiring.ts`·`commands.ts`·`events.ts`·`index.ts`·`combatLogFilter.ts`(.test)·`errorLifetime.ts`(.test)·`describeEvent.ts`·`EventLog.tsx`·`interpretCommandLine.ts`·`world/recall.test.ts`·`docs/glossary.md`는 삭제 0이다. 특히 `assembleRecallDeps` 시그니처는 43행 `attackDeps: AttackHandlerDeps,` 뒤에 `followRegistry?: Pick<FollowRegistry, 'groupOf'>,`를 삽입하고, 본문은 56행 `currentHour: …,` 뒤에 `...(followRegistry === undefined ? {} : { followRegistry }),`를 삽입한다.

### P-F 동결

각 Story 커밋 전 아래 경로마다 `git diff --exit-code "$MB" -- <path>`가 exit 0이다. 첫 Story 시작 전 경로마다 `git ls-tree -r --name-only "$MB" -- <path> | head -1`이 한 줄을 내는지 확인하고, 비면 `MISSING <path>`로 기록해 보고한 뒤 멈춘다.

- 스펙 §3.10 동결 목록 전부(아래 한 줄 제외): `packages/shared/src/schema/`, `packages/shared/src/worldGraph.ts`, `packages/shared/src/protocol/chatEvents.ts`·`chatCommands.ts`·`payloads.ts`, `packages/server/src/world/tryMove.ts`·`moveGates.ts`·`markCharacterDirty.ts`·`markCharacterDirty.test.ts`·`hexFlags.ts`·`roomTargetResolvers.ts`·`occupantVisibility.ts`·`liveCharacterRegistry.ts`·`flee.ts`, `packages/server/src/ws/handlers/move.ts`·`go.ts`·`flee.ts`·`tell.ts`·`chat.ts`·`socialAction.ts`, `packages/server/src/ws/moveWiring.ts`·`worldNoticeWiring.ts`·`mailNoticeWiring.ts`·`sessionLifecyclePort.ts`·`resolveDisconnect.ts`·`sessionLifecycle.ts`·`assembleDeathSeams.ts`·`playerDeathNotice.ts`·`chatSessionState.ts`·`chatChannelDeps.ts`·`roomBroadcast.ts`·`observerBroadcast.ts`·`actorContext.ts`·`mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts`, `packages/server/src/ws/fsm/`, `packages/server/src/chat/`, `packages/server/src/combat/`, `packages/server/src/repo/`, `packages/server/src/save/`, `packages/port/`, `data/world/`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`, `packages/client/src/components/legacyPad.ts`·`chatSaidParts.ts`·`ChannelFilter.tsx`·`channelFilterStorage.ts`, `packages/client/src/transport/wsClient.ts`·`presence.ts`, `docs/specs/persistence.md`·`save-policy.md`.
- **동결에서 뺀다**: `packages/client/src/components/EventLog.tsx`(P-L 조정 사유, Story 7에서 1줄 삽입만).
- **계획이 더하는 동결**(P-T 검토 결과 고칠 필요가 없는 가드 테스트): `packages/server/src/ws/movementCommandDeps.test.ts`, `packages/server/src/ws/handlers/recall.test.ts`, `packages/server/src/ws/router.recall.test.ts`, `packages/server/src/ws/recallLiveWorld.integration.test.ts`, `packages/server/src/ws/worldNoticeWiring.test.ts`, `packages/server/src/ws/worldNoticeLiveWorld.integration.test.ts`, `packages/server/src/ws/pluginLiveWorld.test.ts`, `packages/server/src/ws/commandRegistryDeps.test.ts`, `packages/client/src/components/streamChannel.property.test.ts`, `packages/client/src/commandLine/oracleVerbTable.test.ts`, `packages/client/src/commandLine/helpCommandNo.crosscheck.test.ts`, `packages/server/src/ws/reconnectRevert.testutil.ts`.
- `docs/topics/follow-group-commands/spec.md`, `docs/topics/follow-group-commands/spec-decisions.md`.

### P-G 공유 파일 삽입 자리

스펙 §3.10·D19: **우편(mail) 항목 바로 뒤, 게시판(board) 항목 앞**. 병행 `vote-booth-ballot`·`monster-keyword-talk`(#347)의 예상 자리(사용자정보 근처·표 끝)와 변경되지 않은 줄 둘 이상 떨어진다. 첫 Story 전에 아래 "다시 재는 명령"으로 MB의 줄 번호를 확인해 로컬 기록에 남긴다. 줄이 달라졌으면 같은 기준 텍스트 뒤에 넣는다.

| 파일 | 기준 텍스트 (67d86876 줄) | 이 토픽 자리 | Story | 다시 재는 명령 |
|---|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` | `import * as mailCommands` (:19), `mailCommands.mailDeleteCommandSchema,` (:753) | import 뒤 1줄, union 뒤 주석 1 + 4줄 | 1 | `grep -nE 'mailCommands' packages/shared/src/protocol/commands.ts` |
| `packages/shared/src/protocol/events.ts` | `import * as mailEvents` (:58), `mailEvents.mailWaitingEventSchema,` (:745) | import 뒤 1줄, union 뒤 주석 1 + 5줄 | 1 | `grep -nE 'mailEvents' packages/shared/src/protocol/events.ts` |
| `packages/shared/src/protocol/index.ts` | `} from './mailEvents.js'` (:379) | 뒤에 export 블록 셋(문구·명령·이벤트) | 1 | `grep -nE "from './mail(Commands\|Events)\.js'" packages/shared/src/protocol/index.ts` |
| `packages/shared/src/protocol/version.ts` | 70 단락 끝(:100), `*/`(:101), 값(:102) | 100행 뒤 빈 주석 줄 + 71 단락, 값 교체 | 1 | `grep -nE '^ \* 70 —\|PROTOCOL_VERSION' packages/shared/src/protocol/version.ts` |
| `packages/client/src/components/combatLogFilter.ts` | `'mail:waiting': false,` (:193) | 뒤 주석 1 + 5행 | 1 | `grep -n "'mail:waiting'" packages/client/src/components/combatLogFilter.ts` |
| `packages/client/src/transport/errorLifetime.ts` | `'mail:waiting': false,` (:261) | 뒤 주석 1 + 5행 | 1 | `grep -n "'mail:waiting'" packages/client/src/transport/errorLifetime.ts` |
| `packages/client/src/components/streamChannel.ts` | `{ id: 'tell', label: '이야기' },` (:18), `'chat:told': 'tell',` (:46), `case 'chat:tellSent':` + `return true` (:69-70) | 각 뒤 1행·1행·2줄 | 1 | `grep -nE "id: 'tell'\|'chat:told'\|case 'chat:tellSent'" packages/client/src/components/streamChannel.ts` |
| `packages/server/src/ws/router.ts` | `import type { MailHandlerDeps }` (:66), `readonly mail?: MailHandlerDeps` (:226), `mail` 등록 블록 닫는 `}` (:438), 이동 등록 (:276-279) | import 뒤 4줄, 필드 뒤 주석 1 + 1줄, 등록 블록 뒤 6~7줄, 이동 2줄 교체 + 1줄 | 3·4·5 | `grep -nE "MailHandlerDeps\|readonly mail\?\|registry\.set\('mail:delete'\|'world:(move\|go)'" packages/server/src/ws/router.ts` |
| `packages/server/src/ws/commandRegistryDeps.ts` | `import { assembleMailDeps }` (:27), `\| 'mailStore'` (:52), `mail: assembleMailDeps(…),` (:145), `recall:` (:140) | import 뒤 1줄, Pick 뒤 1줄, `mail:` 뒤 6줄, `recall:` 인자 추가 | 3·6 | `grep -nE "assembleMailDeps\|'mailStore'\|recall:" packages/server/src/ws/commandRegistryDeps.ts` |
| `packages/server/src/ws/liveWorldWiring.ts` | `readonly mailStore?: LiveWorldWiringBundle['mailStore']` (:151) | 뒤 JSDoc 1 + 필드 1, import 1(파일 머리 import 묶음 끝) | 3 | `grep -n 'readonly mailStore?' packages/server/src/ws/liveWorldWiring.ts` |
| `packages/server/src/ws/plugin.ts` | `import { withWorldNotices }` (:36), 346·352행 | import 뒤 1줄, 2줄 교체 | 3 | `grep -nE 'withWorldNotices' packages/server/src/ws/plugin.ts` |
| `packages/client/src/commandLine/interpretCommandLine.ts` | `import { interpretMailCommand }` (:29), `['ignore', interpretIgnoreCommand],` (:136), `ply_aliases` 분기 (:171) | import 뒤 1줄, `HANDLERS` 3행, 분기 1줄 | 7 | `grep -nE "interpretMailCommand\|\['ignore'\|ply_aliases" packages/client/src/commandLine/interpretCommandLine.ts` |
| `packages/client/src/components/describeEvent.ts` | `import { describeMailEvent }` (:172), `if (mailText !== undefined) return mailText` (:299) | import 뒤 1줄, 분기 뒤 2줄 | 7 | `grep -nE 'describeMailEvent\|mailText' packages/client/src/components/describeEvent.ts` |
| `packages/client/src/components/EventLog.tsx` | `'finger:result',` (:55) | 뒤 1줄 `'group:members',` | 7 | `grep -n "'finger:result'" packages/client/src/components/EventLog.tsx` |

표 안 명령의 `\|`는 마크다운 표 이스케이프다. 실행할 때는 `|`로 쓴다. 테스트 파일 자리는 P-T 표의 "처리" 열을 따른다.

### P-T 기존 테스트 전수 표와 정확 일치 가드

**가드 전수 grep** — 계획 작성 시 develop 67d86876에서 아래 명령을 모두 돌렸다. 첫 Story 시작 전 MB에서 같은 명령을 다시 돌려 결과를 `docs/_local/topics/follow-group-commands/guard-grep.txt`에 남기고, 아래 G표에 없는 새 적중이 있으면 P-X로 멈춘다.

```bash
# 이벤트·명령 타입 전수 표(Record·mapped type·스키마 옵션 비교)
grep -rnE "Record<\s*(ServerEvent\['type'\]|EventType|Exclude<EventType|ClientCommand\['type'\])" packages --include='*.ts' --include='*.tsx'
grep -rnE "serverEventSchema\.options|clientCommandSchema\.options" packages --include='*.ts'
# 키 목록 정확 일치(EXPECTED_KEYS·SNAPSHOT_KEYS·ALL_TYPES·Object.keys(...).toEqual)
grep -rnE "(EXPECTED_KEYS|SNAPSHOT_KEYS|ALL_TYPES|FLEE_DEPS_KEYS)\b" packages --include='*.ts'
grep -rnE "Object\.keys\([^)]*\)(\.sort\(\))?\)\.toEqual" packages/server/src/ws --include='*.test.ts'
# 채널 체크박스·라벨 수
grep -rnE "toHaveLength\(8\)|\.size\)\.toBe\(8\)|eight|8개" packages/client --include='*.ts' --include='*.tsx'
grep -rnE "'이야기', '잡담'" packages/client --include='*.ts' --include='*.tsx'
# 이 토픽 동사가 passthrough라는 단언
grep -rnE "따라|내보내|그룹말|무리말|gtalk|'follow'|'lose'|'group'" packages/client/src --include='*.test.ts' --include='*.test.tsx'
# 귀환 문구 정확 일치
grep -rnE "RECALL_MESSAGES\)\.toEqual" packages/server/src --include='*.test.ts'
# PROTOCOL 숫자
grep -rnE "toBe\(70\)|버전은 70" packages/shared/src/protocol --include='*.test.ts'
```

**G표 — 적중과 처리**(이 표가 기존 테스트 수정 허용 목록이다. 여기 없는 기존 테스트 파일에는 줄을 더하지도 고치지도 않는다):

| # | 가드 (파일:줄, 67d86876) | 무엇을 정확히 비교하나 | 이 토픽 영향 | 처리 | Story |
|---|---|---|---|---|---|
| G1 | `combatLogFilter.test.ts:13` `EXPECTED: Record<EventType, boolean>`, `:163` `FIXTURES` mapped type, `:672` 모든 픽스처 와이어 유효 | 이벤트 타입 전수(컴파일) | 이벤트 5 추가 | EXPECTED `'mail:waiting'`(:153) 뒤 주석 1 + 5행 모두 `false`. FIXTURES `'mail:waiting'`(:651) 뒤 와이어 유효 객체 5개 | 1 |
| G2 | `errorLifetime.test.ts:243` 키 집합 = `serverEventSchema` 리터럴, `:246` CLEARING ∪ NON_CLEARING = 전체 | 이벤트 타입 전수(런타임) | 이벤트 5 추가 | CLEARING `'mail:deleted',`(:104) 뒤 `group:followed`·`group:lost`·`group:members` 3행, NON_CLEARING `'mail:waiting',`(:164) 뒤 `group:said`·`group:notice` 2행 | 1 |
| G3 | `streamChannel.test.ts:22` `EXPECTED: Record<Exclude<EventType,'chat:said'>, …>`, `:244-253` `CHAT_STREAM_CHANNELS` `toEqual` 8행, `:262` `.size).toBe(8)`, `:243` 이름 `eight` | 이벤트 타입 전수 + 채널 목록 정확 일치 | 이벤트 5, 채널 1 추가 | `'chat:notice': 'notice',`(:28 — 스펙의 :27은 한 줄 어긋남) 뒤 `'group:said': 'group',` 1행, `'mail:waiting': 'game',`(:107) 뒤 4행 `'game'`, 249행(`tell`) 뒤 `{ id: 'group', label: '그룹말' },` 1행, 243·262행 교체 | 1 |
| G4 | `ChannelFilter.test.tsx:9` `LABELS` 8개, `:26` 체크박스 수 = `LABELS.length`, `:27` 자리별 동일 요소, `:21` 이름 `eight` | 체크박스 순서·수 정확 일치 | 채널 1 추가 | 9행 `'이야기'` 뒤 `'그룹말'`, 21행 이름 교체 | 1 |
| G5 | `e2e/channelFilter.spec.ts:14` `CHANNEL_LABELS`, `:31` `toHaveCount(CHANNEL_LABELS.length)`, `:28` 단계 이름 "8개" | 실브라우저 체크박스 수 | 채널 1 추가 | 14행 `'이야기'` 뒤 `'그룹말'`, 28행 "9개". `pnpm test`가 돌리지 않는 Playwright 파일이라 grep 기준으로 확인 | 1 |
| G6 | `App.channelFilter.test.tsx:87` `toHaveLength(8)` | 체크박스 수 | 채널 1 추가 | `9`로 | 1 |
| G7 | `interpretCommandLine.test.ts:46` `'무한도사 따라'` → passthrough | `follow` 동사가 미이식이라는 단언 | Story 7에서 `group:follow` 명령이 된다 | 46행을 `{ kind: 'command', command: { type: 'group:follow', target: '무한도사' } }` 단언으로 교체(같은 `it` 안, 44·45·47-50행 유지) | 7 |
| G8 | `world/recall.test.ts:16-19` `expect(RECALL_MESSAGES).toEqual({ fighting, atPlaza })` | 귀환 문구 상수 정확 일치 | `RECALL_MESSAGES.inGroup` 추가(D16) | 18행 `atPlaza: …,` 뒤 `inGroup: '먼저 그룹에서 나오세요.',` 1줄 **삽입만**(삭제 0) | 6 |
| G9 | `version.test.ts:5-6`, `index.test.ts:97` | PROTOCOL 숫자 | 70 → 71 | 2줄·1줄 교체 | 1 |
| G10 | `movementCommandDeps.test.ts:41-55` `Object.keys(assembleRecallDeps(move, attack))` 11키 정확 일치 | 귀환 deps 키 집합 | 셋째 인자 없이 부르면 키가 생기지 않게 한다(스펙 §3.8 조건부 싣기) | **고치지 않는다**. 2인자 호출의 키 집합이 그대로인지가 회귀 가드다 | 6 |
| G11 | `markCharacterDirty.test.ts:574` `EXPECTED_KEYS`, `reconnectRevert.testutil.ts:123` `SNAPSHOT_KEYS` | 캐릭터 스냅샷 키 | 캐릭터 스키마·`LiveCharacter`를 바꾸지 않는다(D1) | 고치지 않는다(동결) | — |
| G12 | `fleeWiring.test.ts:58` `FLEE_DEPS_KEYS`, `liveWorldWiring.test.ts:297·345`, `*Deps.test.ts`의 `Object.keys(deps)`(account·bank·forge·give·incinerate·info·merchant·peekSteal·renameRemember·shop·trade) | 각 deps 묶음 키 | 이 토픽은 그 조립기를 바꾸지 않는다. `LiveWorldWiring`에 선택 필드가 늘지만 묶음 전체 키를 비교하는 테스트는 없다 | 고치지 않는다 | — |
| G13 | `streamChannel.property.test.ts:24` `SAID_CHANNEL_KEYS: Record<ChatSaidEvent['channel'], true>` | `chat:said` 채널 열거 | `chat:said` 채널을 넓히지 않는다(D12) | 고치지 않는다(동결) | — |
| G14 | `oracleVerbTable.test.ts:7` 길이 345, `helpCommandNo.crosscheck.test.ts`, `interpretCommandLine.coreVerbs.property.test.ts`(handler 필터) | 동사 표 | 동사 표 동결 | 고치지 않는다 | — |
| G15 | `commandRegistryDeps.test.ts:265` `deps?.chat`에 `resolveActorFlags` 없음 | chat 묶음 | 무관 | 고치지 않는다 | — |

**행동 회귀 감시(수정하지 않고 통과해야 하는 테스트)**:
- `pluginLiveWorld.test.ts:108-133` — `wsLifecyclePort.onSessionEnd({reason:'shutdown'})`가 새 래퍼(`withFollowGroups`)를 지나도 내부 어댑터에 닿는다.
- `worldNoticeWiring.test.ts`·`worldNoticeLiveWorld.integration.test.ts` — 추종 관계가 없으면 퇴장 공지 순서·수가 그대로다.
- `buildApp` 경유 이동 통합 테스트(`moveFallLiveWorld.integration.test.ts`·`movementLiveWorld.testutil.ts` 사용처·`roomSightLiveWorld.integration.test.ts` 등) — `mongoSocketHarness`가 `buildApp`(= `plugin.ts`)을 거치므로 프로덕션 경로에서 `world:move`·`world:go`가 감싸진다. 따르는 사람이 없으면 `withFollowers`가 내부 결과를 **같은 참조로** 돌려줘 이벤트가 바뀌지 않는다.
- `recallLiveWorld.integration.test.ts`·`router.recall.test.ts`·`handlers/recall.test.ts`·`world/recall.test.ts`의 다른 케이스 — `inGroup` 미지정은 false다.
- `router.go.test.ts`·`router.test.ts` — `group` 묶음 없이 조립하면 이동 핸들러가 감싸지지 않는다.

**새 테스트 파일 전수 표**(모두 새 파일, 400줄 미만):

| Story | 파일 |
|---|---|
| 1 | `packages/shared/src/protocol/groupText.test.ts`, `groupCommands.test.ts`, `groupEvents.test.ts`, `groupWire.test.ts`, `packages/client/src/components/streamChannel.group.test.ts` |
| 2 | `packages/server/src/group/followRegistry.test.ts`, `followRegistry.property.test.ts`, `followRules.test.ts`, `followRules.property.test.ts` |
| 3 | `packages/server/src/ws/handlers/follow.follow.test.ts`, `follow.lose.test.ts`, `packages/server/src/ws/groupDeps.test.ts`, `followGroupWiring.test.ts`, `router.group.test.ts` |
| 4 | `packages/server/src/ws/handlers/groupTalk.list.test.ts`, `groupTalk.say.test.ts` |
| 5 | `packages/server/src/ws/followMovement.test.ts`, `followMovement.property.test.ts`, `router.followMovement.test.ts`, `followMovementLiveWorld.integration.test.ts` |
| 6 | `packages/server/src/world/recall.group.test.ts`, `packages/server/src/ws/recall.group.test.ts`, `followGroupLiveWorld.integration.test.ts` |
| 7 | `packages/client/src/commandLine/interpretGroupCommand.test.ts`, `interpretGroupCommand.property.test.ts`, `packages/client/src/components/describeGroupEvent.test.ts`, `EventLog.group.test.tsx` |

### P-X 계획 밖 변경이 필요할 때

- P-T G표 밖의 기존 테스트가 실패하면 그 테스트를 고치지 않는다. 구현을 되돌리지도 커밋하지도 않고 멈춘 뒤, 실패한 테스트 이름·단언·원인 추정(특히 이동 래퍼·세션 종료 래퍼가 원인인지)을 보고한다.
- P-F 동결 파일·P-L 상한·P-A 기대 삭제를 넘어야 구현할 수 있으면 같은 방식으로 멈추고 보고한다(파일·줄·필요한 변경·사유).
- 가드 grep(P-T)에 G표에 없는 새 적중이 생기면(develop 병합 등) 멈추고 보고한다.

### P-V 검증 명령

각 Story 커밋 전 루트에서 아래 다섯이 모두 exit 0이다(실 Mongo 테스트 포함).

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
```

- `pnpm knip`은 `--no-exit-code`라 종료 코드로 판정하지 않는다. Story 7·8에서는 출력에 이 토픽 새 파일 경로가 없어야 한다: `pnpm knip | grep -E 'group/|groupText|groupCommands|groupEvents|groupDeps|followMovement|followGroupWiring|handlers/follow|groupTalk|interpretGroupCommand|describeGroupEvent'` → 출력 없음, exit 1. Story 1~6에서는 뒤 Story가 쓸 export가 미사용으로 잡힐 수 있어 결과를 로컬 기록에만 남긴다.
- `deps:check`(dependency-cruiser `no-circular`): 새 서버 모듈은 `router.ts`를 `import type`으로만 참조한다(`handlers/trade.ts:22` 선례).

### P-B PROTOCOL 세 줄 검사와 재번호 (병행 `monster-keyword-talk`·`vote-booth-ballot`)

세 토픽 모두 PROTOCOL 71로 진행한다. **나중에 병합하는 쪽**이 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다(셋째로 병합하는 쪽은 develop + 1 = 73). 고칠 곳은 다음뿐이다.

- `packages/shared/src/protocol/version.ts` — 값, 머리 주석의 이 토픽 단락 번호("71 — follow-group-commands" → develop + 1, "병합 직전 develop 값(70)" → develop 값). 앞선 토픽 단락은 모두 남긴다.
- `packages/shared/src/protocol/version.test.ts` — 테스트 이름·단언 2줄.
- `packages/shared/src/protocol/index.test.ts` — 번호 단언 1줄.
- `docs/specs/transport-protocol.md` — 31행 값. 상단 bump 목록: develop에서 온 상대 토픽의 "직전 bump" 행은 **맨 앞 단어만** "그 전 bump"로 바꾸고, 이 토픽 행을 새 "직전 bump"로 그 **위에** 둔다. 아래 변경 이력 목록은 기존 줄을 모두 보존하고 이 토픽 줄을 맨 끝에 둔다.

develop 병합은 Story 경계(작업 트리 깨끗)에서만 `git merge --no-commit origin/develop`으로 하고 충돌을 정리한 뒤 병합 커밋을 만든다. 병합 뒤 P-0의 `MB`를 다시 계산하고 P-L의 B를 다시 잰다(`line-baseline.txt` 덮어쓰기). 공유 파일 충돌(P-G 자리)은 양쪽 줄을 모두 남긴다. `command-line-verbs.md` 남는 passthrough 표는 #347 행(:149)과 #37 행(:151) 사이가 한 줄이라 충돌할 수 있다 — 나중 병합 쪽이 두 수정을 모두 반영한다.

세 줄 검사(Story 8, 재번호 뒤에도):

```bash
F=docs/specs/transport-protocol.md
# ① 상단 bump 행 수 = MB의 행 수 + 1
[ "$(grep -cE '^- (직전|그 전) bump' "$F")" -eq "$(( $(git show "$MB:$F" | grep -cE '^- (직전|그 전) bump') + 1 ))" ]
# ② '직전' 행은 정확히 1개
[ "$(grep -cE '^- 직전 bump' "$F")" -eq 1 ]
# ③ 둘째 bump 행 = MB의 직전 행에서 맨 앞 단어만 바꾼 원문
[ "$(grep -E '^- (직전|그 전) bump' "$F" | sed -n 2p)" = "$(git show "$MB:$F" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')" ]
```

세 줄 모두 exit 0이다. 값 일치 검사(재번호하면 그 값으로):

```bash
grep -cE 'PROTOCOL_VERSION = 71$' packages/shared/src/protocol/version.ts          # 1
grep -cE 'toBe\(71\)' packages/shared/src/protocol/version.test.ts                 # 1
grep -cE 'toBe\(71\)' packages/shared/src/protocol/index.test.ts                   # 1
grep -c 'PROTOCOL_VERSION = 71' docs/specs/transport-protocol.md                    # 1
```

### P-M 커밋

- 스테이징은 경로를 지정한다: `git add -- <path> …`. `git add -A`·`git add .`·`git commit -a`는 쓰지 않는다(로컬 기록·다른 토픽 파일이 섞이지 않게).
- 커밋 메시지는 각 Story의 `**Commit**` 제목과 본문을 단일 따옴표 HEREDOC으로 넘긴다.

```bash
git commit -F - <<'COMMIT_MSG'
<제목>

<본문>
COMMIT_MSG
```

- 커밋 전 `git diff --cached --name-only`에 이 Story가 만들거나 바꾼 파일과 추적 토픽 폴더의 진행 표시만 있는지 확인한다.

## Story List

### [x] Story 1: 추종·그룹 와이어 명령·이벤트와 클라이언트 전수 분류·그룹말 채널

- **Type**: tdd
- **Goal**: 문구 표 `GROUP_TEXT`, 명령 4·이벤트 5 스키마를 공유 프로토콜에 더해 PROTOCOL을 71로 올리고, 클라이언트 이벤트 전수 표와 채널 표시 필터의 새 채널 `그룹말`에 분류를 넣는다(G5 와이어·채널, §3.4·§3.9 채널, D12·D13·D15).
- **Tasks**:
  - [x] T1.1 — Create groupText.ts with the GROUP_TEXT oracle message table
    - 새 `packages/shared/src/protocol/groupText.ts`(< 90줄): 스펙 §3.4 `GROUP_TEXT` 표의 키 전부(`followNoArgs`~`followerLeft`, 함수형 키는 `(n: string) => string`). 항목마다 원본 줄 번호 주석. 원문 띄어쓰기 차이(`따라 다니지`/`따라다니지`, `속해 있지`/`속해있지`)를 그대로 둔다(D8).
    - 새 테스트 `groupText.test.ts`: 키 집합 정확 일치(`Object.keys(GROUP_TEXT).sort()`), 고정 문구 전부와 함수형 문구(`'가람'`·`'누군가'` 인자)를 스펙 표와 문자 단위 대조(`it.each`, 행 이름에 `// command4.c:<줄>`).
  - [x] T1.2 — Create groupCommands.ts with the four group command schemas
    - 새 `packages/shared/src/protocol/groupCommands.ts`(< 90줄): `group:follow{target 1..32, ordinal? 1..99, id?}`(`item:give` 지목 형태), `group:lose{target?, ordinal?, id?}`(target 없이 ordinal이면 refine 거부), `group:list{id?}`, `group:say{text 0..CHAT_TEXT_MAX, id?}`(빈 문자열 허용, 금지 문자 규칙은 `chatGlobalCommandSchema.shape.text`와 같은 판정에서 최소 길이만 0). 모두 `z.strictObject`.
    - 새 테스트 `groupCommands.test.ts`: 경계(target 1·32·33자, ordinal 0·1·99·100), `나` 통과, `group:lose` 서수 단독 거부, 빈 `group:say.text` 통과, `CHAT_TEXT_MAX`+1 거부, 여분 키 거부.
  - [x] T1.3 — Create groupEvents.ts with the five group event schemas
    - 새 `packages/shared/src/protocol/groupEvents.ts`(< 150줄): 스펙 §3.4 형태. 이름 필드는 `chatEvents.ts`의 이름 규칙(1..`CHARACTER_NAME_MAX` + `containsForbiddenNameChars` refine), 본문은 채팅 본문 규칙(1..`CHAT_TEXT_MAX` + `containsForbiddenChatChars` refine)을 이 파일 안에서 같은 판정으로 만든다(`chatEvents.ts`의 비공개 함수는 동결이라 import하지 않는다). `group:followed`는 둘 다 null이면 refine 거부. `group:said`의 `speakerCharacterId`·`speakerName`은 함께 null이거나 함께 문자열. `group:notice.notice`는 kind 8개 판별 union. 모두 correlationId 없음.
    - 새 테스트 `groupEvents.test.ts`: 이벤트별 정상·여분 키·null 조합·kind 여덟 각각, `group:members`의 hp·mp 정수, `GroupMemberView` strict.
  - [x] T1.4 — Register group schemas in unions, re-export, bump PROTOCOL to 71
    - `commands.ts`: import 1(:19 뒤) + union 주석 1 + 4(:753 뒤). `events.ts`: import 1(:58 뒤) + union 주석 1 + 5(:745 뒤). `index.ts` :379 뒤 export 블록 셋.
    - `version.ts`: 100행 뒤 ` *` + 71 단락("71 — follow-group-commands: 추종·그룹 명령 group:follow·group:lose·group:list·group:say와 이벤트 group:followed·group:lost·group:members·group:said·group:notice. 판별 union variant 아홉 추가로 구버전이 거부한다. 병합 직전 develop 값(70) + 1이며, 앞서면 develop + 1로 다시 매긴다(D13).") 삽입, 102행 값 71. `version.test.ts` 5·6행, `index.test.ts:97`.
    - 새 테스트 `groupWire.test.ts`: 명령 넷이 `clientCommandSchema`, 이벤트 다섯이 `serverEventSchema`를 통과·거부(기존 union 테스트는 고치지 않는다).
  - [x] T1.5 — Classify group events in client exhaustive tables and add 그룹말 channel
    - `combatLogFilter.ts` :193 뒤 주석 1 + 5행 모두 `false`. `errorLifetime.ts` :261 뒤 주석 1 + 5행(`group:followed`·`group:lost`·`group:members` true, `group:said`·`group:notice` false).
    - `streamChannel.ts`: 1행 주석 "9개", `CHAT_STREAM_CHANNELS` `tell` 뒤 `{ id: 'group', label: '그룹말' }`, `CHAT_TYPE_CHANNEL` `'chat:told'` 뒤 `'group:said': 'group'`, `isSelfAuthored`의 `chat:tellSent` 갈래 뒤 `case 'group:said': return selfCharacterId !== null && event.speakerCharacterId === selfCharacterId`.
    - 기존 테스트는 G1~G6·G9 행만 고친다. 새 테스트 `streamChannel.group.test.ts`: `group:said` → `group`, 나머지 넷 → `game`, `isSelfAuthored`(본인 id·타인·가려진 화자·본인 id 모름), `group` 채널을 끄면 남의 그룹말만 빠지고 본인 그룹말·게임 줄은 남음.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] P-B 값 일치 검사 중 `version.ts`·`version.test.ts`·`index.test.ts` 세 줄이 각각 1을 출력한다
  - [x] 버전 이력 보존 검증: `removed packages/shared/src/protocol/version.ts` 출력이 `-export const PROTOCOL_VERSION = 70` 한 줄뿐(69·70 단락 삭제 없음)
  - [x] 채널 수 검증: `grep -c "id: '" packages/client/src/components/streamChannel.ts` 출력 9, `grep -cE 'toHaveLength\(9\)' packages/client/src/App.channelFilter.test.tsx` 출력 1
  - [x] e2e 라벨 검증: `sed -n 14p packages/client/e2e/channelFilter.spec.ts | grep -c "'이야기', '그룹말', '잡담'"` 출력 1
  - [x] 서버에는 아직 등록되지 않는다: `grep -rnE "'group:(follow|lose|list|say)'" packages/server/src --include='*.ts'` exit 1, 출력 없음
  - [x] `chat:said` 채널 열거 보존 검증: `git diff --exit-code "$MB" -- packages/shared/src/protocol/chatEvents.ts packages/client/src/components/streamChannel.property.test.ts` exit 0
  - [x] P-A: `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1, `streamChannel.ts` 1, `streamChannel.test.ts` 2, `ChannelFilter.test.tsx` 2, `App.channelFilter.test.tsx` 1, `e2e/channelFilter.spec.ts` 2, 그 밖 삭제 0
  - [x] P-L(Story 1 행)·P-F·P-G·P-T(G1~G6·G9만)·P-X 통과
- **Done**: e5068a167891ae9b8b1a2d676ccbda5399868081
- **Commit**: `feat(shared): 추종·그룹 명령과 이벤트를 와이어에 더하고 그룹말 채널을 둔다`
  ```
  따라·내보내·그룹·그룹말 명령 넷과 결과·통지 이벤트 다섯, 원문 문구 표
  GROUP_TEXT를 공유 프로토콜에 더한다. 판별 union variant가 늘어 구버전이
  거부하므로 프로토콜 버전을 71로 올린다. 클라이언트 이벤트 전수 표에
  분류를 넣고, 채널 표시 필터에 이야기 뒤 그룹말 채널을 더한다.

  Refs #37
  ```

### [x] Story 2: 라이브 추종 저장소와 따라·내보내·그룹·그룹말 순수 판정

- **Type**: tdd
- **Goal**: 원본 `following`·`first_fol`을 옮긴 라이브 전용 `FollowRegistry`와 F1~F10·L1~L8·R1~R4·G1~G6 순수 판정을 만든다(G1·G3 판정, §3.2·§3.3, D1·D3·D8·D9·D10).
- **Tasks**:
  - [x] T2.1 — Implement createFollowRegistry with leader and follower maps
    - 새 `packages/server/src/group/followRegistry.ts`(< 150줄): 스펙 §3.2 인터페이스 그대로(`leaderOf`·`followersOf`·`groupOf`·`follow`·`unfollow`·`release`). `follow`는 옛 대장 목록에서 빼고 새 대장 목록 맨 앞에 넣는다(같은 대장이면 맨 앞으로). `follower === leader`는 던진다. 반환 배열은 복사본. 2-순환 방지는 하지 않는다(판정 몫).
    - 새 테스트 `followRegistry.test.ts`: 최근 순, 갈아타기, 같은 대장 재등록, `unfollow` 반환값, `groupOf`(대장·따르는 사람·혼자 → undefined), `release`(양방향, 반환 `{leaderId, followerIds}`), 반환 배열 변경이 저장소에 영향 없음, 3-순환(A→B, B→C, C→A) 등록 허용(테스트 이름에 `3-순환`).
    - 새 테스트 `followRegistry.property.test.ts`: 스펙 §3.12 저장소 불변식 다섯(임의 `follow`·`unfollow`·`release` 연산 열, 자기 추종 연산은 생성기에서 뺀다).
  - [x] T2.2 — Implement pure rules for follow, lose, group list, and group say
    - 새 `packages/server/src/group/followRules.ts`(< 220줄): 스펙 §3.3 시그니처와 반환 union 그대로. `planGroupSay` 순서 G1 → G2(`normalizeChatText` 뒤 빈 본문) → G3(PSILNC) → G5(대장 제외 그룹원 중 PDMINV 아닌 사람 0이면 `none`) → 수신자(그룹원 목록 순서, 그다음 대장; 화자 늘 포함). 거부자 판정은 화자가 아닌 사람이 `noTells`이고 화자 class < `CARETAKER`이고 그 사람이 PDMINV가 아닐 때(D9). `resolveFollowerByName`은 `matchTarget`(접두·서수)을 목록 순서로, 관찰자 PDINVI가 없으면 투명한 사람을 뺀다. rng·시계 미사용, 입력 불변.
    - 새 테스트 `followRules.test.ts`: 스펙 §3.12 원본 줄 번호 대조 표 F2~F10·L1~L8·R1~R4·G1~G6 행(`it.each`, 행 이름에 `// command4.c:<줄>`·`// command10.c:<줄>`), 대명사 남·여·미설정(F6), 서수 1·99, 이름 32자.
    - 새 테스트 `followRules.property.test.ts`: 스펙 §3.12 그룹말 수신자 성질 셋(수신자 ∪ 거부자 = 그룹(화자 포함, PDMINV 거부 제외)이고 서로소, 화자는 늘 수신자, 운영진 화자면 거부자 0).
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] `git diff --name-only --diff-filter=A "$MB" -- packages/server/src/group`이 `followRegistry.ts`·`followRules.ts`와 테스트 넷, 여섯 줄을 낸다
  - [x] 순수성 검증: `added packages/server/src/group | grep -E 'Math\.random|Date\.now\(\)|/ws/'` exit 1, 출력 없음
  - [x] 3-순환 허용 검증: `grep -c '3-순환' packages/server/src/group/followRegistry.test.ts` 출력 1 이상이고 그 테스트가 통과
  - [x] P-A: 이 Story는 기존 파일을 바꾸지 않는다(`git diff --numstat "$MB"`의 기존 파일 행이 Story 1 기대값 그대로)
  - [x] P-L·P-F·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: 461f8b03bce84082023c18fd5c12ef5e45aad541
- **Commit**: `feat(server): 라이브 추종 저장소와 따라·내보내·그룹말 순수 판정을 더한다`
  ```
  원본 following·first_fol 포인터를 캐릭터 id 두 Map으로 옮긴 라이브 전용
  저장소를 둔다. 새로 따르는 사람이 목록 앞에 오고 저장하지 않는다.
  따라·내보내·그룹 목록·그룹말의 원본 판정 순서를 순수 함수로 옮기고,
  그룹말은 듣기 거부 그룹원에게 전달하지 않는다.

  Refs #37
  ```

### [x] Story 3: 따라·내보내 핸들러와 접속 종료 추종 정리, 서버 등록

- **Type**: tdd
- **Goal**: `group:follow`·`group:lose` 핸들러와 deps 조립, 저장소를 소유하는 세션 종료 래퍼 `withFollowGroups`를 만들고 plugin → 묶음 → 명령 deps → 라우터로 연결한다(G1·G4 세션 종료, §3.5 follow·lose, §3.7, D2·D7·D8).
- **Tasks**:
  - [x] T3.1 — Create assembleGroupDeps and GroupHandlerDeps
    - 새 `packages/server/src/ws/groupDeps.ts`(< 70줄): 스펙 §3.5 `GroupHandlerDeps` 타입, `assembleGroupDeps(castDeps, combatRegistry, followRegistry | undefined, resolveConnection)` — `followRegistry`가 없으면 `undefined`, 있으면 받은 인스턴스를 참조 그대로 싣는다.
    - 새 테스트 `groupDeps.test.ts`: 모든 필드 참조 동일(`toBe`), 키 집합 정확 일치, 저장소 없으면 `undefined`.
  - [x] T3.2 — Implement createFollowHandler and createLoseHandler
    - 새 `packages/server/src/ws/handlers/follow.ts`(< 250줄): 스펙 §3.5 `group:follow` 0~7단계, `group:lose` 0~4단계. 0단계 narrow → `now` 1회 → 라이브 엔트리·방(없으면 `error{internal}`) → 행위자 flags 1회 합성. 거부는 `error{rule_rejected, GROUP_TEXT 원문, correlationId: id}` 1건이고 상태·통지 없음. 통지 이름 가림은 수신자 시점(`isInvisibleTo`), 방 관찰자 `followObserved`는 수신자별 가림으로 본인·대장 제외. `group:followed` 이름은 가리지 않는다. L8 방 통지는 보내지 않는다. 송신은 `isolateCall`로 격리. `CommandHandler` 타입은 `import type`.
    - 새 테스트 `follow.follow.test.ts`·`follow.lose.test.ts`: 스펙 §3.12 F2~F10·L1~L8 행(핸들러 수준 — 은신 해제 호출 횟수, 송신 대상·순서·이벤트, 거부 시 상태 불변), PDMINV 본인이면 대장·방 통지 0, 투명 대상 + 관찰자 PDINVI 없음 → `followNotHere`, 가린 이름은 `name: null`, 라이브 미등록 `error{internal}`, `id` 반향, L7·L8에서 방 송신 0건.
  - [x] T3.3 — Create withFollowGroups owning the registry and session-end cleanup
    - 새 `packages/server/src/ws/followGroupWiring.ts`(< 120줄): 스펙 §3.7. `createFollowRegistry()` 1회, `{ ...wiring, followRegistry, lifecyclePort: { onSessionEnd } }`. `onSessionEnd`: ① 내부 호출 **전**에 떠나는 사람 이름·PDMINV, 따르는 사람 목록·대장을 읽고 `release(id)` → ② 내부 `onSessionEnd` → ③ `finally`에서 사유가 `shutdown`이 아니면 따르는 사람마다 `group:notice{leaderLeft, name}`(대장 PDMINV여도), 대장이 있고 떠나는 사람이 PDMINV가 아니면 대장에게 `group:notice{followerLeft, name}`. 송신 격리. 내부 예외는 그대로 전파.
    - 새 테스트 `followGroupWiring.test.ts`(세션 종료 정리 순서): (a) 같은 저장소 참조가 묶음 필드로 나온다, (b) 통지가 내부 `onSessionEnd` 호출 **뒤**에 나간다(호출 순서 기록 배열로 단언), (c) `withWorldNotices(withFollowGroups(w))` 조립에서 추종 통지가 퇴장 공지(`chat:notice`)보다 **먼저** 수신자에게 간다, (d) 내부가 던져도 통지하고 예외를 전파한다, (e) `shutdown`은 관계를 정리하고 통지 0, (f) `quit`·`graceExpired`·`idleTimeout`·`evictedByNewLogin` 각각 정리 + 통지, (g) 대장 종료 / 따르는 사람 종료 / PDMINV 종료(대장 통지 없음), (h) `onSessionEnd`가 불리지 않으면(rebind) 관계가 남는다, (i) 송신 하나가 던져도 나머지 통지가 나간다.
  - [x] T3.4 — Wire followRegistry through plugin, wiring type, command deps, router
    - `liveWorldWiring.ts`: `FollowRegistry` 타입 import 1, `mailStore?`(:151) 뒤 JSDoc 1 + `readonly followRegistry?: FollowRegistry`(타입만, 조립 본문 불변).
    - `plugin.ts`: import 1(:36 뒤), 346·352행 교체(P-A).
    - `commandRegistryDeps.ts`: import 1(:27 뒤), Pick `'followRegistry'`(:52 뒤), `mail:`(:145) 뒤 `group: assembleGroupDeps(wiring.castDeps, wiring.attackDeps.combatRegistry, wiring.followRegistry, resolveConnection),`(prettier 6줄).
    - `router.ts`: import 2(:66 뒤 — `GroupHandlerDeps` 타입, `createFollowHandler`·`createLoseHandler`), 필드 `mail?`(:226) 뒤 JSDoc 1 + `readonly group?: GroupHandlerDeps`, `mail` 등록 블록(:438) 뒤 `if (deps?.group !== undefined) { … 'group:follow' … 'group:lose' … }`.
    - 새 테스트 `router.group.test.ts`: 묶음이 없으면 `group:*` 넷 미등록(`unknown_type`), 있으면 `group:follow`·`group:lose`가 등록되고 같은 deps 참조로 동작.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] `grep -cE "registry\.set\('group:(follow|lose)'" packages/server/src/ws/router.ts` 출력 2
  - [x] `grep -cE 'withWorldNotices\(withFollowGroups\(createLiveWorldWiring' packages/server/src/ws/plugin.ts` 출력 1
  - [x] 세션 종료 정리 순서 검증: `followGroupWiring.test.ts`에 (b)·(c)·(d) 케이스가 있고 `pnpm --filter server exec vitest run src/ws/followGroupWiring.test.ts` exit 0
  - [x] 퇴장 공지 회귀 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/worldNoticeWiring.ts packages/server/src/ws/worldNoticeWiring.test.ts packages/server/src/ws/pluginLiveWorld.test.ts` exit 0이고 테스트 통과
  - [x] L8 비재현 검증: `added packages/server/src/ws/handlers/follow.ts | grep -E '못따라 오도록 하였습니다'` exit 1, 출력 없음(방 문구를 만들지 않는다)
  - [x] P-A: `plugin.ts` 2, 그 밖 이 Story 기존 파일 삭제 0
  - [x] P-L(`router.ts` +8 이하, `commandRegistryDeps.ts` +8 이하, `liveWorldWiring.ts` +3 이하, `plugin.ts` +1 이하)·P-F·P-G·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: 2637596339e49696f8aa55635ac98762761bf7b7
- **Commit**: `feat(server): 따라·내보내 명령과 접속 종료 추종 정리를 연결한다`
  ```
  따라·내보내를 원본 판정 순서와 문구대로 처리하는 핸들러를 더한다.
  추종 저장소는 세션 종료 래퍼가 한 번 만들어 묶음 필드로 내보내고,
  접속이 끝나면 관계를 양방향으로 끊고 남은 사람에게 원문 통지를 보낸다.
  통지는 퇴장 공지보다 먼저 나가며 shutdown은 정리만 한다.

  Refs #37
  ```

### [x] Story 4: 그룹 목록과 그룹말 핸들러

- **Type**: tdd
- **Goal**: `group:list`·`group:say`를 원본 순서·문구로 처리하고 라우터에 등록한다(G3, §3.5 list·say, D9·D10·D11).
- **Tasks**:
  - [x] T4.1 — Implement createGroupListHandler with combat-state hp and mp
    - 새 `packages/server/src/ws/handlers/groupTalk.ts`(< 220줄): `judgeGroupList(groupOf(self), …)` → `none`이면 `error{rule_rejected, groupNone}`, 아니면 `group:members`. hp·mp는 `combatRegistry.get(id)`의 `hpCurrent`·`mpCurrent`, 없으면 문서 값. `invisible`은 그 사람 합성 flags의 PINVIS, 대장 `name`은 대장 PDMINV이고 관찰자 class < DM이면 null. 은신을 풀지 않는다.
    - 새 테스트 `groupTalk.list.test.ts`: R1~R4(혼자·대장·따르는 사람·전원 PDMINV), 최근 순, 다른 방 그룹원 포함, 전투상태 우선·없으면 문서, `invisible` 플래그, DM 관찰자에게 PDMINV 대장 이름 노출, 대장의 대장·사슬 아래쪽 미포함.
  - [x] T4.2 — Implement createGroupSayHandler with per-recipient masking
    - 같은 파일: `planGroupSay` → `none`·`empty`·`silenced` 거부(`gtalkNone`·`gtalkEmpty`·`gtalkSilenced`). `deliver`면 화자 제외 수신자마다 `sendToCharacter(id, group:said)`(수신자 시점 `isInvisibleTo` 가림, 수신자마다 `isolateCall`), 반환은 `[...refusals → group:notice{refusing}, group:said(화자 본인, 가리지 않음)]`. 본문 `normalizeChatText`. 은신 미해제, 도청 미이식.
    - 새 테스트 `groupTalk.say.test.ts`: G1~G6 순서(그룹 없음이 빈 본문보다 먼저), 거부 그룹원·거부 대장 미수신 + `refusing{leader:false|true}`, 화자 class ≥ CARETAKER면 거부자 0, PDMINV 그룹원뿐이면 전달 전 거부, 다른 방 수신, 듣기거부 목록(`ignore`) 무시, 송신 하나가 던져도 나머지 전달.
  - [x] T4.3 — Register group:list and group:say in the router group block
    - `router.ts`: import 1(`createGroupListHandler`·`createGroupSayHandler`), Story 3 `group` 블록 안에 `registry.set` 2줄 삽입.
    - `router.group.test.ts`(Story 3에서 만든 새 파일)에 넷 모두 등록 케이스를 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] `grep -cE "registry\.set\('group:(follow|lose|list|say)'" packages/server/src/ws/router.ts` 출력 4
  - [x] D9 검증: `grep -c 'refusing' packages/server/src/ws/handlers/groupTalk.say.test.ts` 출력 1 이상이고 테스트 통과
  - [x] 은신 미해제 검증: `added packages/server/src/ws/handlers/groupTalk.ts | grep -E 'releaseStealth'` exit 1, 출력 없음
  - [x] P-A: 이 Story 기존 파일(`router.ts`) 삭제 0
  - [x] P-L(`router.ts` 누적 +11 이하)·P-F·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: a91fb0e21f0cd9641f59dc4730f2e40bb835543e
- **Commit**: `feat(server): 그룹 목록과 그룹말 명령을 원본 순서대로 연결한다`
  ```
  그룹 목록은 대장과 최근 순 그룹원의 체력·도력을 전투상태 기준으로
  돌려준다. 그룹말은 대장과 대장의 목록에 화자 포함 전달하고 수신자마다
  화자 이름을 가린다. 듣기 거부 그룹원에게는 보내지 않고 화자에게만
  거부 문구를 알린다.

  Refs #37
  ```

### [x] Story 5: 따르는 사람 이동 래퍼 withFollowers

- **Type**: tdd
- **Goal**: 대장의 `world:move`·`world:go`가 방을 바꾸면 출발 방에 남아 접속 중인 따르는 사람마다 같은 명령을 그 사람의 행위로 재귀 실행하고, 연쇄가 반드시 끝나게 한다(G2, §3.6, D3·D4·D5·D6).
- **Tasks**:
  - [x] T5.1 — Implement withFollowers wrapping move and go handlers
    - 새 `packages/server/src/ws/followMovement.ts`(< 150줄): 스펙 §3.6 1~7단계. deps `Pick<GroupHandlerDeps, 'followRegistry' | 'liveRegistry' | 'resolveConnection' | 'sendToCharacter' | 'logger'>`. "이동함" = 결과에 `world:room`이 있고 엔트리 `currentRoom`이 출발 방과 다름. 아니면 결과를 **같은 참조로** 반환. 따르는 사람이 없어도 같은 참조로 반환. 이동했고 따르는 사람이 있으면 대장 이벤트를 순서대로 `sendToCharacter(leader, …)`로 먼저 보내고, 목록 순서로 처리 표시 집합(명령 1회당 1개, 재귀 호출이 공유)·라이브 엔트리·출발 방·`resolveConnection` 조건을 보고 `buildActorContext(connection)`로 감싼 핸들러를 `id`를 뺀 같은 명령으로 실행, 결과를 그 사람에게 보낸다. 사람마다 `isolateCall` + 로그 1건. `undefined` 반환. `router.ts`는 `import type`만.
    - 새 테스트 `followMovement.test.ts`(가짜 inner): 따르는 사람 0 → 같은 참조·inner 1회, 대장 거부·XCLIMB 부상(같은 방)·낙상 사망(`undefined`) → 따르는 사람 정지, 최근 순 실행, 다른 방·라이브 없음·link-dead(연결 없음) 건너뜀, 따르는 사람 실패 → 그 사람만 상관 id 없는 `error{rule_rejected}`·관계 유지·대장 알림 없음, 사슬 A←B←C → C까지 이동, **3-순환 A→B→C→A에서 A 이동 → B·C 각 1회, A 재처리 없음, inner 호출 3회**, 따르는 사람 inner가 던져도 다음 사람 계속 + 로그 1건, 대장 이벤트 송신이 따르는 사람 이벤트보다 먼저, 따르는 사람 명령에 `id` 없음.
    - 새 테스트 `followMovement.property.test.ts`: 스펙 §3.12 이동 연쇄 성질 ①~④(임의 추종 그래프 — 3-순환 포함 — × 임의 통과/거부 표; 가짜 inner는 통과면 엔트리 `currentRoom`을 바꾸고 `world:room`을 낸다).
  - [x] T5.2 — Wrap world:move and world:go in the router when group deps exist
    - `router.ts`: import 1(`withFollowers`), 276행 뒤 감싸기 함수 1줄(`deps.group`이 있으면 `withFollowers(h, deps.group)`, 없으면 `h`, 100자 이하), 277·278행을 감싸기 호출로 교체(P-A 2). 도망·귀환·순간이동은 감싸지 않는다.
    - 새 테스트 `router.followMovement.test.ts`: `group` 없으면 이동 결과가 감싸지 않은 핸들러와 같음, 있으면 따르는 사람이 움직임, `combat:flee`·`world:recall`은 따르는 사람을 데려가지 않음.
  - [x] T5.3 — Add real-socket integration for follower chain and cycle termination
    - 새 `packages/server/src/ws/followMovementLiveWorld.integration.test.ts`(`buildMongoSocketApp` — 하네스 동결, `tradeLiveWorld.integration.test.ts` 선례): 방 두 개(출구 북). ① 사슬: B `group:follow{A}`, C `group:follow{B}` → A `world:move 북` → A의 새 방 `world:room`이 B의 도착 presence보다 먼저, B·C가 각각 새 방 `world:room` 1건, 셋 모두 새 방. ② 순환: A `group:follow{C}`, B `group:follow{A}`, C `group:follow{B}`(3-순환) → A 이동 → 셋 모두 새 방에 정확히 1번 도착(각자 `world:room` 1건), 소켓이 응답을 계속 받는다(뒤이은 `debug:echo` 응답 수신). ③ 따르는 사람만 게이트 거부(레벨 제한 방) → 그 사람만 `error{rule_rejected}`, 관계 유지(`group:list`로 확인).
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 연쇄 종료 검증: `followMovement.property.test.ts`에 "핸들러 호출 횟수 ≤ 출발 방 점유자 수"와 "같은 캐릭터 처리 ≤ 1회" 단언이 있고 통과
  - [x] 순환 실소켓 검증: `pnpm --filter server exec vitest run src/ws/followMovementLiveWorld.integration.test.ts` exit 0
  - [x] 이동 판정 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/handlers/move.ts packages/server/src/ws/handlers/go.ts packages/server/src/world/tryMove.ts packages/server/src/ws/moveWiring.ts` exit 0
  - [x] 이동 회귀 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/moveFallLiveWorld.integration.test.ts packages/server/src/ws/router.go.test.ts` exit 0이고 두 테스트가 통과
  - [x] P-A: `router.ts` 2(277·278), 그 밖 이 Story 기존 파일 삭제 0
  - [x] P-L(`router.ts` 누적 +14 이하)·P-F·P-T·P-X 통과
- **Done**: 182c43b56a21baf724b4752f737bbd9349cc9599
- **Commit**: `feat(server): 대장이 움직이면 같은 방의 따르는 사람이 같은 명령으로 따라온다`
  ```
  방향 이동과 가 명령을 감싸, 대장이 방을 바꾸면 출발 방에 남아 접속
  중인 따르는 사람마다 최근 순으로 같은 명령을 그 사람의 행위로 실행한다.
  대장 응답을 먼저 보내고, 처리 표시 집합으로 같은 캐릭터를 두 번
  움직이지 않아 순환 추종에서도 연쇄가 끝난다.

  Refs #37
  ```

### [x] Story 6: 귀환 그룹 게이트와 추종·그룹 실소켓 통합

- **Type**: tdd
- **Goal**: 귀환 3단계 그룹 게이트 "먼저 그룹에서 나오세요."를 넣고, 따라 → 이동 → 그룹 → 그룹말 → 귀환 → 접속 종료를 실소켓으로 관통한다(G4 귀환, §3.8, §3.12 실소켓, D16).
- **Tasks**:
  - [x] T6.1 — Add the inGroup stage to judgeRecall and RECALL_MESSAGES
    - `world/recall.ts`: 10-12행 주석을 "3. 그룹(대장이 있거나 따르는 사람이 있음, PDMINV 포함)이면 `inGroup`"으로 교체, `RECALL_MESSAGES`에 `inGroup: '먼저 그룹에서 나오세요.',`(command1.c:794 주석), `RecallInput`에 `readonly inGroup?: boolean` + JSDoc, `judgeRecall` 순서 전투 → 광장 → 그룹 → 박탈(60행 JSDoc 교체).
    - `world/recall.test.ts` G8 1줄 삽입만. 새 테스트 `world/recall.group.test.ts`: 전투 + 그룹 → 전투, 광장 + 그룹 → 광장, 그룹 → `inGroup`, `inGroup` 미지정 → 기존 결과.
  - [x] T6.2 — Pass group membership from the recall handler via optional followRegistry
    - `movementCommandDeps.ts`: `RecallHandlerDeps`에 `readonly followRegistry?: Pick<FollowRegistry, 'groupOf'>` + JSDoc, `assembleRecallDeps`에 셋째 선택 인자(시그니처·본문 삽입만, P-A 0) — 있을 때만 키를 싣는다.
    - `handlers/recall.ts`: 84행 뒤 `inGroup: deps.followRegistry?.groupOf(characterId) !== undefined,` 삽입, 39·79행 주석 교체.
    - `commandRegistryDeps.ts` 140행 셋째 인자 `wiring.followRegistry`.
    - 새 테스트 `ws/recall.group.test.ts`: 핸들러 — 대장·따르는 사람·PDMINV 따르는 사람만 있는 대장 → `error{rule_rejected, '먼저 그룹에서 나오세요.'}` + `id` 반향 + 상태 불변, 저장소 없음 → 기존 동작. `assembleRecallDeps` — 셋째 인자 있으면 `followRegistry` 참조 그대로, 없으면 키 없음(`'followRegistry' in deps` false).
  - [x] T6.3 — Add real-socket integration for follow, move, group, say, recall, quit
    - 새 `packages/server/src/ws/followGroupLiveWorld.integration.test.ts`(스펙 §3.12 실소켓 ①~⑥): 방 두 개(출구 북)에 A·B·C. ① B `group:follow{A}` → B `group:followed`, A `followStarted`, C `followObserved` ② A `world:move 북` → A 새 방 `world:room`이 B 도착 presence보다 먼저, B 새 방 `world:room`, C 남음 ③ B `group:list` → 대장 A·그룹원 B ④ A `group:say{안녕}` → A·B `group:said`, C 미수신 ⑤ A `world:recall` → `error{rule_rejected, '먼저 그룹에서 나오세요.'}` ⑥ A `session:quit` → B가 `group:notice{leaderLeft}`를 퇴장 `chat:notice`보다 먼저 받고, B `group:list` → `error{rule_rejected, groupNone}`.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] `grep -cE "inGroup: '먼저 그룹에서 나오세요\.'" packages/server/src/world/recall.ts` 출력 1
  - [x] 귀환 deps 키 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/movementCommandDeps.test.ts packages/server/src/ws/handlers/recall.test.ts packages/server/src/ws/router.recall.test.ts` exit 0이고 세 테스트 통과
  - [x] G8 삽입 전용 검증: `removed packages/server/src/world/recall.test.ts` exit 1, 출력 없음, `added packages/server/src/world/recall.test.ts | wc -l` 출력 1
  - [x] 실소켓 통합 검증: `pnpm --filter server exec vitest run src/ws/followGroupLiveWorld.integration.test.ts` exit 0, ⑥에 `leaderLeft` 수신 인덱스 < 퇴장 공지 수신 인덱스 단언이 있다
  - [x] P-A: `world/recall.ts` ≤4(10-12·60), `handlers/recall.ts` ≤2(39·79), `commandRegistryDeps.ts` 1(140), `movementCommandDeps.ts`·`world/recall.test.ts` 0
  - [x] P-L(Story 6 행)·P-F·P-T(G8만)·P-X 통과
- **Done**: fb8a77c5bd0a6eca430ef9153573ccadcfb2a755
- **Commit**: `feat(server): 귀환에 그룹 게이트를 더하고 추종·그룹 흐름을 실소켓으로 검증한다`
  ```
  귀환 판정에 원본 3단계 그룹 게이트를 넣어 대장이 있거나 따르는 사람이
  있으면 먼저 그룹에서 나오라고 거부한다. 추종 저장소가 있을 때만 귀환
  deps에 싣는다. 따라·이동·그룹 목록·그룹말·귀환·접속 종료를 한 흐름으로
  관통하는 실소켓 통합 테스트를 더한다.

  Refs #37
  ```

### [x] Story 7: 입력란 따라·내보내·그룹·그룹말 해석과 결과 표시

- **Type**: tdd
- **Goal**: 입력란 네 동사가 와이어 명령을 보내고(정상 줄은 `bad_payload` 없음), 결과·통지 이벤트를 `GROUP_TEXT` 원문으로 그린다(G5, §3.9, D14).
- **Tasks**:
  - [x] T7.1 — Add interpretGroupCommand and interpretGroupSay with local rejects
    - 새 `packages/client/src/commandLine/interpretGroupCommand.ts`(< 100줄): 스펙 §3.9 표. `GROUP_LOCAL_REJECT`(`followNoArgs`·`followNotHere`·`loseNotFollower`는 `GROUP_TEXT` 참조, 상한 초과는 `CHAT_LOCAL_REJECT.tooLong`과 같은 문구). `follow`·`lose`는 첫 인자만 `toArgNameForm`, 서수 범위 밖 로컬 거부, `나`는 그대로. `interpretGroupSay(head)`는 빈 문자열도 `group:say{text: ''}`, 상한 판정은 `groupSayCommandSchema.shape.text.safeParse`.
    - `interpretCommandLine.ts`: import 1(:29 뒤), `HANDLERS` `['ignore', …]`(:136) 뒤 `follow`·`lose`·`group` 3행, `ply_aliases` 분기(:171) 뒤 `if (handlerName === 'gtalk') return interpretGroupSay(chatHeadOf(line))`.
    - `interpretCommandLine.test.ts` G7(46행 교체).
    - 새 테스트 `interpretGroupCommand.test.ts`(동사 넷 × 인자 0·1·2개, `따라`·`내보내`·`그룹`·`무리`·`그룹말`·`무리말`·`=` 각각, 서수 0·1·99·100, `나`, 빈 그룹말, `CHAT_TEXT_MAX`·+1)와 `interpretGroupCommand.property.test.ts`(동사가 일곱 입력 중 하나인 임의 줄은 passthrough가 아니고, 명령이면 `clientCommandSchema` 통과 — `bad_payload` 없음, 거부면 문구가 `GROUP_LOCAL_REJECT` 값 안).
  - [x] T7.2 — Render group events with describeGroupEvent and preserve alignment
    - 새 `packages/client/src/components/describeGroupEvent.ts`(< 130줄): 스펙 §3.9 표. `m` = `name`이 있으면 `${name}님`, null이면 `누군가`. `group:members`는 `groupHeader` 뒤 대장 줄 `'  ' + padLegacyStart(label, 14) + '  체력:' + String(hp).padStart(4) + ' 도력:' + String(mp).padStart(4) + ' (대장)'`, 그룹원 줄은 꼬리표 없이, `label` = `이름(*)님`/`이름님`/`누군가`. 줄은 `\n`으로 잇는다. 다른 이벤트는 `undefined`.
    - `describeEvent.ts`: import 1(:172 뒤), `mailText` 분기(:299) 뒤 2줄. `EventLog.tsx`: `'finger:result',`(:55) 뒤 `'group:members',`.
    - 새 테스트 `describeGroupEvent.test.ts`: 모든 이벤트·notice kind 여덟·갈래 문구가 `GROUP_TEXT`와 같음, `group:followed` 두 갈래·둘 다, 14바이트 맞춤(한글 이름·ASCII 이름·14바이트 초과 미절단), `%4d`(4자리 초과), `(*)`·`누군가`·가림 조사(`누군가이`). 새 테스트 `EventLog.group.test.tsx`: `group:members` 행 `code` 요소 `style.whiteSpace === 'pre-wrap'`, `group:said` 행은 style 없음.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] `grep -cE "\['(follow|lose|group)'," packages/client/src/commandLine/interpretCommandLine.ts` 출력 3, `grep -cE "handlerName === 'gtalk'" packages/client/src/commandLine/interpretCommandLine.ts` 출력 1
  - [x] 동사 표·토크나이저 보존 검증: `git diff --exit-code "$MB" -- packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/argForms.ts packages/client/src/components/legacyPad.ts` exit 0
  - [x] `wc -l < packages/client/src/components/describeEvent.ts` 출력이 800 미만
  - [x] knip 검증: P-V knip 명령이 출력 없음, exit 1
  - [x] P-A: `interpretCommandLine.test.ts` 1(46), 그 밖 이 Story 기존 파일 삭제 0
  - [x] P-L(Story 7 행)·P-F(`EventLog.tsx` 제외)·P-G·P-T(G7만)·P-X 통과
- **Done**: 4e4bf9aa175c36b7fda4c24aa283c5912fc981eb
- **Commit**: `feat(client): 입력란 따라·내보내·그룹·그룹말을 보내고 결과를 원문으로 그린다`
  ```
  입력란의 따라·내보내·그룹·그룹말 동사를 와이어 명령으로 해석하고,
  와이어가 받지 못하는 형태만 원문으로 로컬 거부한다. 빈 그룹말은 서버
  판정 순서를 지키려 그대로 보낸다. 결과와 통지는 원문 문구로 그리고,
  그룹 목록은 이름을 바이트 폭 14칸 오른쪽 맞춤해 정렬 공백을 보존한다.

  Refs #37
  ```

### [ ] Story 8: 전송 프로토콜·동사·채널·귀환 기준 문서 표 갱신

- **Type**: config
- **Goal**: 기존 기준 문서의 프로토콜 bump 행, 동사 매핑·남는 passthrough 표, 채널 표, 귀환 그룹 게이트 서술, 용어를 구현과 맞춘다(D13·D20 중 기존 문서 부분). 새 기준 문서 `docs/specs/follow-group.md`는 문서 단계가 만든다.
- **Tasks**:
  - [ ] T8.1 — Add the PROTOCOL 71 bump rows to transport-protocol.md
    - 31행 값 71. 33행 `- 직전 bump(69 → 70 …)`의 맨 앞 단어만 `그 전`으로 바꾸고 그 위에 새 행: "- 직전 bump(70 → 71, 프로토콜 v71)는 #37 추종·그룹의 명령 `group:follow`·`group:lose`·`group:list`·`group:say`와 이벤트 `group:followed`·`group:lost`·`group:members`·`group:said`·`group:notice` 신설이다(`protocol/groupCommands.ts`·`protocol/groupEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(70) + 1이며 상세는 [`follow-group.md`](follow-group.md)가 소유한다."
    - 변경 이력 896행(`69→70`) 뒤 한 줄: "  - 70→71: #37 `group:*` 명령 넷, 이벤트 다섯 신설(`groupCommands.ts`·`groupEvents.ts`)".
  - [ ] T8.2 — Update command-line-verbs, social-chat-ui, movement-rooms, glossary
    - `command-line-verbs.md`: 동사별 매핑 표 `trade`(교환) 행(:25) 뒤 `follow`·`lose`·`group`·`gtalk` 4행(원본 위치·인자·와이어·로컬 거부, 기준은 `follow-group.md`), 151행 #37 행에서 네 handler 삭제.
    - `social-chat-ui.md`: 채널 표 `tell` 행(:38) 뒤 `group`·`그룹말`·`group:said` 1행, 15·87행 "8개" → "9개", 30행 "9개" → "10개".
    - `movement-rooms.md`: 256행 2단계 문장에 원본 3단계 그룹 게이트(`command1.c:787-796`, 문구 `먼저 그룹에서 나오세요.`, 링크 `follow-group.md`)를 넣고, 465행 결정 행을 게이트 도입으로, 413·486행 "추종자"를 `follow-group.md` 링크로(추격·함정·`PDMINV`는 그대로 미이식).
    - `docs/glossary.md` 용어 표에 `대장`(`following`·`leaderOf`)·`따르는 사람`(`first_fol`·`followersOf`)·`그룹말`(`gtalk`·`group:say`) 3행.
- **Completion Criteria**:
  - [ ] P-B 세 줄 검사가 모두 exit 0이고 값 일치 검사 네 줄이 각각 1을 출력한다
  - [ ] 변경 이력 보존 검증: `removed docs/specs/transport-protocol.md` 출력이 31행 값 줄과 33행 직전 행 두 줄뿐
  - [ ] passthrough 표 정리 검증: `grep -E '^\| #37 E7' docs/specs/command-line-verbs.md | grep -cE '따라|내보내|그룹말|gtalk'` 출력 0
  - [ ] 동사 매핑 검증: `grep -cE 'group:(follow|lose|list|say)' docs/specs/command-line-verbs.md` 출력 4 이상
  - [ ] 채널 표 검증: `grep -cE '^\| .group. \| 그룹말 \|' docs/specs/social-chat-ui.md` 출력 1
  - [ ] 귀환 게이트 서술 검증: `grep -c '먼저 그룹에서 나오세요' docs/specs/movement-rooms.md` 출력 1 이상, `grep -c '두지 않는다 — 포트에 그룹 상태가 없다' docs/specs/movement-rooms.md` 출력 0
  - [ ] P-A: `transport-protocol.md` 2, `command-line-verbs.md` 1, `movement-rooms.md` ≤4, `social-chat-ui.md` ≤3, `glossary.md` 0, 그 밖 삭제 0
  - [ ] P-V 다섯 명령 exit 0, knip 검증 통과
  - [ ] P-L(Story 8 행)·P-F(`docs/topics/follow-group-commands/` 포함)·P-X 통과
- **Commit**: `docs(specs): 추종·그룹 와이어·동사·채널 표와 귀환 그룹 게이트를 반영한다`
  ```
  전송 프로토콜 문서에 이번 bump 행과 변경 이력을 더하고, 명령 줄 동사
  문서의 매핑 표와 남는 passthrough 표를 정리한다. 채널 표시 필터 문서에
  그룹말 채널을, 이동 문서에 귀환 그룹 게이트를 반영하고 용어를 더한다.

  Refs #37
  ```
