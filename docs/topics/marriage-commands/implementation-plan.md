# Implementation Plan: marriage-commands

## Overview

원본 `결혼`(`marriage`, 청혼·성혼)·`이혼`(`divorce`, 신청·수락)·`사랑말`(`m_send`)(`command11.c:1112-1339`)과, 기혼 상태를 읽는 두 소비처(결혼 전용 방어구 착용 게이트, 봐 기혼자 줄)를 이식한다. 기혼 상태는 캐릭터 선택 필드 `spouseName` 하나에 저장하고, 청혼 대기·이혼 신청은 프로세스 메모리 원장에 둔다. 와이어는 명령 3·이벤트 3·`chat:notice` kind 2·봐 선택 키 1을 더해 `PROTOCOL_VERSION`을 병합 직전 develop + 1로 올린다.

Story는 저장 필드·상수(1) → 원장·순수 판정(2) → 와이어·클라이언트 분류·채널(3) → 서버 조립과 결혼(4) → 이혼·사랑말(5) → 소비처와 실소켓·Mongo 통합(6) → 입력란·표시(7) → 기존 기준 문서(8) 순서다. 앞 Story만으로도 빌드·테스트가 초록이다(와이어만 있으면 `unknown_type`, 서버만 있으면 입력란은 passthrough). 새 기준 문서 `docs/specs/marriage.md`는 문서 단계에서 쓰므로 Story로 두지 않는다.

## Spec Reference

> Based on: `docs/topics/marriage-commands/spec.md` (확정 커밋 289649f2, 이 계획에서 수정하지 않는다)
> Decisions: 스펙 §4 (D0~D18)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행한다. 도구에 넘기는 glob 인자는 모두 작은따옴표로 감싼다. 줄 번호는 develop eac36f0f(패거리·#401 미병합) 작업 트리에서 읽은 값이다. 코드는 스펙 실측 713817e8과 같다. 착수 때 `MB`에서 다시 확인한다.

### P-0 기준점과 도우미

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
L=docs/_local/topics/marriage-commands
mkdir -p "$L"
# 추가 줄만 뽑는다(파일 머리 '+++' 제외). 경로 인자를 받는다.
added() { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]' ; }
# 삭제 줄만 뽑는다(파일 머리 '---' 제외).
removed() { git diff -U0 "$MB" -- "$@" | grep -E '^-[^-]' ; }
# 이 토픽의 프로토콜 번호 = MB의 develop 값 + 1
N=$(( $(git show "$MB:packages/shared/src/protocol/version.ts" | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+') + 1 ))
```

- 새 파일은 만들자마자 `git add -N <path>`로 의도 추가해 `git diff "$MB"`·`--numstat`에 잡히게 한다.
- 로컬 기록은 `docs/_local/topics/marriage-commands/`(git-ignored)에 둔다.
- 아래에서 `N`은 이 값이다. develop이 73이면 74, #401과 패거리 중 하나가 먼저 병합됐으면 75, 둘 다면 76이다.

### P-C 스펙과 달리 정한 점

| # | 스펙 | 이 계획 | 사유 |
|---|---|---|---|
| C1 | §3.9 테스트 수정 예외에 `streamChannel.test.ts` 채널 목록만 있다 | `ChannelFilter.test.tsx`·`App.channelFilter.test.tsx`·`packages/client/e2e/channelFilter.spec.ts`도 고친다 | 채널이 9 → 10이 되어 체크박스 수·라벨 정확 일치 단언이 깨진다(P-T G4~G6) |
| C2 | `streamChannel.ts`·`social-chat-ui.md`는 추가만 적었다 | `streamChannel.ts` 1행 머리 주석의 "9개"와 `social-chat-ui.md` :15·:30·:88의 채널 수를 고친다 | 채널 수를 적은 문장이 틀린 값이 된다 |
| C3 | `commandRegistryDeps.ts` B + 3, `marriage:` 1줄 | B + 6, `marriage:` 블록 5줄 + import 1줄 | 한 줄로 쓰면 104자라 printWidth 100을 넘는다. `group:` 블록과 같은 prettier 형태다 |
| C4 | `gtalk` 분기 :178 | :180 | 실측 |
| C5 | `interpretCommandLine.property.test.ts`가 예외 목록에 없다 | 3줄 삽입(삭제 0) | 로컬 거부 문구 허용 집합에 `MARRIAGE_LOCAL_REJECT`가 없으면 긴 `결혼`·`사랑말` 줄에서 실패한다(P-T G9) |
| C6 | `version.test.ts` "숫자만" | 이름·단언 2줄을 함께 고친다(기대 삭제 2) | 테스트 이름에도 번호가 있다 |
| C7 | `info-commands.md` 1줄 추가 | 추가 1 + :368 결정 행 수정 | 그 행이 "PMARRI 문구 없음 … 결혼 상태는 없다"라 틀린 문장이 된다 |
| C8 | `social-chat.md` kind 표 두 행 | 추가 2 + :14·:102·:184 문장 수정 | :102는 잡담듣기 거부를 따르는 공지 목록, :14·:184는 결혼·이혼 공지를 후속·범위 밖으로 적었다 |
| C9 | `spouse`가 `characterName` | `marriageEvents.ts`가 이름 스키마 `marriageNameSchema`를 내보내고 `infoEvents.ts`가 import한다 | 금지 문자 refine까지 같은 규칙을 쓰면서 B + 3을 지킨다. `chatEvents.ts`의 이름 함수는 비공개다 |
| C10 | V4 조회 뒤 "존재함/없음 입력으로만 쓴다" | 조회한 이름과 재판정 때의 `spouseName`이 다르면 "존재함"으로 보고 V5 거부한다 | 다른 이름의 조회 결과로 해제하면 살아 있는 배우자와의 결혼이 풀린다 |

### P-L 줄 수 상한

- 첫 Story 시작 전에 아래 표의 기존 파일마다 `MB` 시점 줄 수 B를 잰다: `git show "$MB:<path>" | wc -l` → `$L/line-baseline.txt`(한 줄에 `<path> <B>`).
- 각 Story 커밋 전 `wc -l <path>`가 B + 상한 이하인지 확인한다.
- 모든 새 파일(테스트 포함)은 400줄 미만이고, 기존 코드 파일은 800줄 이하를 유지한다.
- "실측 → 패거리 뒤"의 뒤쪽 값은 스펙 §3.9의 예상이다. 판정은 늘 다시 잰 B로 한다.

| 파일 | B (실측 → 패거리 뒤) | 상한 | Story | 비고 |
|---|---|---|---|---|
| `packages/shared/src/schema/character.ts` | 231 | +3 | 1 | |
| `packages/shared/src/progression/playTime.ts` | 26 | +2 | 1 | |
| `packages/server/src/world/roomFlags.ts` | MB 실측 | +3 | 1 | |
| `packages/server/src/world/markCharacterDirty.test.ts` | MB 실측 | +1 | 1 | |
| `packages/shared/src/protocol/events.ts` | 798 → 800 | +2, 대체 발동 시 −3 | 3 | P-E |
| `packages/shared/src/protocol/commands.ts` | 786 → 788 | +2 | 3 | 800 이하(790) |
| `packages/shared/src/protocol/index.ts` | 482 → 512 | +25 | 3 | |
| `packages/shared/src/protocol/chatEvents.ts` | 197 → 209 | +12 | 3 | |
| `packages/shared/src/protocol/infoEvents.ts` | 229 → 232 | +3 | 3 | import 1 + 주석 1 + 키 1 |
| `packages/shared/src/protocol/version.ts` | 112 → 116 | +4 | 3 | |
| `packages/shared/src/protocol/version.test.ts` | 13 | ±0 | 3 | |
| `packages/shared/src/protocol/index.test.ts` | MB 실측 | ±0 | 3 | |
| `packages/shared/src/protocol/mailEvents.ts`(또는 `boardEvents.ts`) | 42 | +12 | 3 | 대체 발동 때만. 아니면 동결 |
| `packages/client/src/components/describeSocialEvent.ts` | 89 → 99 | +8 | 3 | |
| `packages/client/src/components/streamChannel.ts` | 96 | +4 | 3 | |
| `packages/client/src/components/combatLogFilter.ts` | 218 → 224 | +4 | 3 | |
| `packages/client/src/transport/errorLifetime.ts` | 301 → 307 | +4 | 3 | |
| `packages/client/src/components/combatLogFilter.test.ts` | 729 | +12 | 3 | 800 이하 |
| `packages/client/src/transport/errorLifetime.test.ts` | 260 | +12 | 3 | |
| `packages/client/src/components/streamChannel.test.ts` | 345 | +12 | 3 | |
| `packages/client/src/components/ChannelFilter.test.tsx` | MB 실측 | ±0 | 3 | C1 |
| `packages/client/src/App.channelFilter.test.tsx` | MB 실측 | ±0 | 3 | C1 |
| `packages/client/e2e/channelFilter.spec.ts` | MB 실측 | ±0 | 3 | C1 |
| `packages/server/src/ws/router.ts` | 601 → 606 | +5 | 4 | |
| `packages/server/src/ws/commandRegistryDeps.ts` | 161 → 166 | +6 | 4 | C3 |
| `packages/server/src/items/wearActor.ts` | 39 | +3 | 6 | |
| `packages/server/src/items/wearActor.test.ts` | MB 실측 | +8 | 6 | |
| `packages/server/src/items/equip.wear.test.ts` | 248 | +16 | 6 | OMARRI 기혼 1케이스 |
| `packages/server/src/ws/handlers/infoLook.ts` | 315 | +10 | 6 | |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 187 → 190 | +4 | 7 | |
| `packages/client/src/commandLine/interpretCommandLine.property.test.ts` | MB 실측 | +3 | 7 | C5 |
| `packages/client/src/components/describeEvent.ts` | 754 → 757 | +3 | 7 | 800 이하 |
| `packages/client/src/components/describeLookEvent.ts` | 181 | +4 | 7 | |
| `docs/specs/transport-protocol.md` | 971 → 972 | +2 | 8 | 상단 행 1 + 이력 목록 1 |
| `docs/specs/command-line-verbs.md` | 199 → 207 | +5 | 8 | |
| `docs/specs/persistence.md` | 223 | +1 | 8 | |
| `docs/specs/play-time-age.md` | MB 실측 | ±0 | 8 | |
| `docs/specs/items-equipment.md` | 610 | ±0 | 8 | |
| `docs/specs/info-commands.md` | 402 → 404 | +1 | 8 | |
| `docs/specs/social-chat.md` | MB 실측 | +2 | 8 | |
| `docs/specs/social-chat-ui.md` | MB 실측 | +1 | 8 | |
| `docs/specs/character-flags.md` | MB 실측 | +1 | 8 | |
| `docs/glossary.md` | 178 → 183 | +4 | 8 | |

### P-A 추가 전용

- 각 Story 커밋 전 `git diff --numstat "$MB"`의 삭제 열(둘째 열)이 아래 표의 파일을 빼고 모두 `0`이다. 표의 파일은 삭제 수가 기대값(또는 상한) 이하이고, 삭제된 줄이 "바뀌는 줄" 안에 있다(`git diff -U0 "$MB" -- <path>`의 hunk 머리로 확인).
- 바꾼 줄과 새 줄만 prettier 형식(printWidth 100, 세미콜론 없음, 작은따옴표)으로 맞춘다. 기존 파일 전체 prettier 포맷은 하지 않는다.
- 배열·객체에 항목을 더할 때는 기존 줄을 고치지 않고 새 줄을 삽입한다.
- 토픽 폴더의 계획 진행 표시(`docs/topics/marriage-commands/implementation-plan.md`)는 이 검사에서 뺀다.

| 파일 | 기대 삭제 | Story | 바뀌는 줄 (eac36f0f, MB에서 다시 확인) |
|---|---|---|---|
| `packages/shared/src/protocol/version.ts` | 1 | 3 | :112 값 줄 |
| `packages/shared/src/protocol/version.test.ts` | 2 | 3 | :5 테스트 이름, :6 `toBe(<develop 값>)` |
| `packages/shared/src/protocol/index.test.ts` | 1 | 3 | :97 `toBe(<develop 값>)` |
| `packages/shared/src/protocol/events.ts` | 0. 대체 발동 시 6(우편) 또는 7(게시판) | 3 | 우편 :749-754 또는 게시판 :761-767 |
| `packages/client/src/components/describeSocialEvent.ts` | 1 | 3 | :14 import에 `MARRIAGE_TEXT` 추가 |
| `packages/client/src/components/streamChannel.ts` | 1 | 3 | :1 "9개" → "10개" |
| `packages/client/src/components/streamChannel.test.ts` | 2 | 3 | :252 이름 `nine` → `ten`, :272 `.toBe(9)` → `.toBe(10)` |
| `packages/client/src/components/ChannelFilter.test.tsx` | 2 | 3 | :9 `LABELS`, :21 이름 `nine` → `ten` |
| `packages/client/src/App.channelFilter.test.tsx` | 1 | 3 | :87 `toHaveLength(9)` → `10` |
| `packages/client/e2e/channelFilter.spec.ts` | 2 | 3 | :14 `CHANNEL_LABELS`, :28 "9개" → "10개" |
| `packages/server/src/items/wearActor.ts` | ≤ 3 | 6 | :10 머리 주석, :15 Pick, :23 `married: false` |
| `packages/server/src/items/wearActor.test.ts` | ≤ 3 | 6 | :30-32 "married는 항상 false" 테스트 |
| `packages/client/src/components/describeLookEvent.ts` | 1 | 7 | :10 `import type { ServerEvent }` |
| `docs/specs/transport-protocol.md` | 2 | 8 | :31 값, :33 직전 행의 맨 앞 단어 |
| `docs/specs/command-line-verbs.md` | 1 | 8 | :155 passthrough 표 #37 행 |
| `docs/specs/play-time-age.md` | 1 | 8 | :79 상태 칸 |
| `docs/specs/items-equipment.md` | 2 | 8 | :40, :604 |
| `docs/specs/info-commands.md` | 1 | 8 | :368 |
| `docs/specs/social-chat.md` | 3 | 8 | :14, :102, :184 |
| `docs/specs/social-chat-ui.md` | 3 | 8 | :15, :30, :88 |

### P-F 동결

각 Story 커밋 전 아래 경로마다 `git diff --exit-code "$MB" -- <path>`가 exit 0이다. 첫 Story 시작 전 경로마다 `git ls-tree -r --name-only "$MB" -- <path> | head -1`이 한 줄을 내는지 확인하고, 비면 `MISSING <path>`로 기록한다. `packages/server/src/family/`는 패거리 병합 전이면 비어 있는 것이 정상이고, 그 밖이 비면 P-X로 멈춘다.

- 서버 월드·전투: `packages/server/src/world/moveGates.ts`·`goGates.ts`·`recall.ts`·`hexFlags.ts`·`markCharacterDirty.ts`(모두 `packages/server/src/world/`), `packages/server/src/combat/`
- 서버 조립: `packages/server/src/ws/plugin.ts`·`worldNoticeWiring.ts`·`followGroupWiring.ts`·`mailNoticeWiring.ts`·`playTimeWiring.ts`·`liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`sessionLifecycle.ts`·`worldNotice.ts`(모두 `packages/server/src/ws/`), `packages/server/src/ws/fsm/`, `packages/server/src/index.ts`
- 서버 저장·도메인: `packages/server/src/repo/`, `packages/server/src/save/`, `packages/server/src/mail/`, `packages/server/src/group/`, `packages/server/src/family/`, `packages/server/src/vote/`, `packages/server/src/character/personalityFlags.ts`, `packages/server/src/character/flags.ts`, `packages/server/src/info/whoList.ts`
- 서버 아이템·핸들러: `packages/server/src/items/wear.ts`·`equipAll.ts`·`flags.ts`(모두 `packages/server/src/items/`), `packages/server/src/ws/handlers/tell.ts`·`groupTalk.ts`·`groupSubject.ts`·`statUpgrade.ts`(모두 `packages/server/src/ws/handlers/`)
- 되돌림 가드: `packages/server/src/ws/reconnectRevert.testutil.ts`, `packages/server/src/ws/reconnectRevert.regression.test.ts`
- shared: `packages/shared/src/protocol/chatText.ts`·`socialActions.ts`·`groupEvents.ts`·`mailEvents.ts`(모두 `packages/shared/src/protocol/`). `mailEvents.ts`는 P-E 우편 대체가 발동할 때만 예외다
- 데이터: `packages/port/`, `data/world/`
- client: `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`composer.ts`(모두 `packages/client/src/commandLine/`), `packages/client/src/components/ChannelFilter.tsx`·`legacyPad.ts`·`EventLog.tsx`(모두 `packages/client/src/components/`)
- 문서: `docs/specs/save-policy.md`, `docs/topics/marriage-commands/spec.md`

### P-G 공유 파일 삽입 자리

기준은 **패거리(family) 항목 바로 뒤**다. 패거리가 `MB`에 없으면 **group 항목 바로 뒤**에 둔다(아래 "group 기준" 열). 첫 Story 전에 다음 명령으로 갈래를 정하고 `$L/anchor.txt`에 결과와 실제 줄 번호를 남긴다.

```bash
git cat-file -e "$MB:packages/shared/src/protocol/familyEvents.ts" 2>/dev/null && echo family || echo group
```

| 파일 | group 기준 (eac36f0f 줄) | 이 토픽이 넣는 것 | Story |
|---|---|---|---|
| `packages/shared/src/schema/character.ts` | `playedSeconds` :228 뒤(패거리 무관) | 주석 2 + 필드 1 | 1 |
| `packages/shared/src/progression/playTime.ts` | `VOTING_AGE` :13 뒤(패거리 무관) | 주석 1 + 상수 1 | 1 |
| `packages/server/src/world/roomFlags.ts` | `RONMAR` :93 파일 끝 | 주석 1 + 상수 1 | 1 |
| `packages/server/src/world/markCharacterDirty.test.ts` | `'spells',` :609 뒤 | `'spouseName',` 1 | 1 |
| `packages/shared/src/protocol/commands.ts` | import :20 뒤, `groupCommands.groupSayCommandSchema,` :766 뒤 | import 1, 펼침 1(끝 주석) | 3 |
| `packages/shared/src/protocol/events.ts` | import :60 뒤, `groupEvents.groupNoticeEventSchema,` :760 뒤 | import 1, 펼침 1(끝 주석) | 3 |
| `packages/shared/src/protocol/index.ts` | `} from './groupEvents.js'` :419 뒤 | export 블록 셋 | 3 |
| `packages/shared/src/protocol/chatEvents.ts` | `statUpgrade` kind :192-195 뒤 | kind 2(5줄씩 + 주석) | 3 |
| `packages/shared/src/protocol/infoEvents.ts` | import :6 뒤, `equipment` :146-148 뒤 | import 1, 주석 1 + 키 1 | 3 |
| `packages/shared/src/protocol/version.ts` | 마지막 이력 문단 끝 :110 뒤 | 빈 주석 줄 1 + 문단 3 | 3 |
| `packages/client/src/components/describeSocialEvent.ts` | `case 'statUpgrade'` :80-81 뒤 | case 2 | 3 |
| `packages/client/src/components/streamChannel.ts` | `group` 채널 :19, `'group:said'` :48, `case 'group:said':` 분기 :73-74 뒤 | 1행 · 1행 · 2행 | 3 |
| `packages/client/src/components/combatLogFilter.ts` | `'group:notice'` :205 뒤 | 주석 1 + 3행 | 3 |
| `packages/client/src/transport/errorLifetime.ts` | `'group:notice'` :273 뒤 | 주석 1 + 3행 | 3 |
| `packages/server/src/ws/router.ts` | import :73, `group?` :239-240, `group` 등록 블록 :461-466 뒤 | import 2, 주석 1 + 필드 1, 등록 1 | 4 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import :30, `group:` 블록 :153-158 뒤 | import 1, 블록 5 | 4 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import :32, `['group', …]` :144, `gtalk` 분기 :180 뒤 | import 1, 행 2, 분기 1 | 7 |
| `packages/client/src/components/describeEvent.ts` | import :175, `groupText` 분기 :307-308 뒤 | import 1, 분기 2 | 7 |

테스트 파일 자리는 P-T "처리" 열을 따른다.

### P-E `events.ts` 800줄 대체 규칙

Story 3 착수 때(그리고 develop 병합 뒤마다) 판정한다.

```bash
E=packages/shared/src/protocol/events.ts
B=$(git show "$MB:$E" | wc -l)
if [ "$((B + 2))" -le 800 ]; then echo none
elif git show "$MB:$E" | grep -q 'mailEvents.mailComposingEventSchema'; then echo mail
elif git show "$MB:$E" | grep -q 'boardEvents.boardListingEventSchema'; then echo board
else echo stop; fi
```

| 결과 | 처리 | `events.ts` 줄 수 |
|---|---|---|
| `none` | 대체하지 않는다 | B + 2 |
| `mail` | 우편 주석과 다섯 스키마 행(:749-754)을 `...mailEvents.MAIL_EVENT_SCHEMAS, // …` 1줄로 바꾼다. `mailEvents.ts`에 다섯 스키마를 같은 순서로 담은 `as const` 배열을 더한다 | B − 3 |
| `board` | 우편이 이미 대체됐을 때다. 게시판 주석과 여섯 스키마 행(:761-767)을 `...boardEvents.BOARD_EVENT_SCHEMAS, // …` 1줄로 바꾸고 `boardEvents.ts`에 배열을 더한다 | B − 4 |
| `stop` | P-X로 멈춘다 | — |

대체해도 union 구성원과 순서는 같다. 실행한 갈래를 `$L/events-budget.txt`에 적는다.

### P-T 기존 테스트 전수 표와 정확 일치 가드

**기준선**: 첫 Story 시작 전 `MB`에서 `pnpm test`를 돌려 패키지별 통과 수를 `$L/test-baseline.txt`에 남긴다. 참고값은 패거리 계획이 적은 shared 4971·client 4233·server 13292이고, 판정은 다시 잰 값으로 한다. 각 Story 뒤 통과 수는 기준선 이상, 실패는 0이다.

**가드 전수 grep** — 첫 Story 시작 전 MB에서 다시 돌려 `$L/guard-grep.txt`에 남긴다. G표에 없는 새 적중이 있으면 P-X로 멈춘다.

```bash
# 이벤트·명령 타입 전수 표
grep -rnE "Record<\s*(ServerEvent\['type'\]|EventType|Exclude<EventType|ClientCommand\['type'\])" packages --include='*.ts' --include='*.tsx'
grep -rnE "serverEventSchema\.options|clientCommandSchema\.options" packages --include='*.ts'
# 키 목록 정확 일치
grep -rnE "(EXPECTED_KEYS|SNAPSHOT_KEYS|ALL_TYPES|FLEE_DEPS_KEYS)\b" packages --include='*.ts'
grep -rnE "Object\.keys\([^)]*\)(\.sort\(\))?\)\.toEqual" packages --include='*.test.ts'
# 채널 체크박스·라벨 수
grep -rnE "toHaveLength\(9\)|\.size\)\.toBe\(9\)|\bnine\b|9개" packages/client --include='*.ts' --include='*.tsx'
grep -rnE "'그룹말', '잡담'" packages/client --include='*.ts' --include='*.tsx'
# 로컬 거부 문구 허용 집합
grep -rnE "LOCAL_REJECT" packages/client/src --include='*.test.ts'
# 이 토픽 동사가 passthrough라는 단언
grep -rnE "결혼|사랑말|이혼'" packages/client/src --include='*.test.ts' --include='*.test.tsx'
# 미혼 고정 단언
grep -rnE "\.married\)\.toBe" packages/server/src --include='*.test.ts'
# PROTOCOL 숫자
grep -rnE "toBe\([0-9]+\)" packages/shared/src/protocol/version.test.ts packages/shared/src/protocol/index.test.ts
```

**G표 — 적중과 처리.** 이 표의 "고친다" 행이 기존 테스트 수정 허용 목록이다. 여기 없는 기존 테스트 파일은 고치지 않는다.

| # | 가드 (파일:줄, eac36f0f) | 정확히 비교하는 것 | 처리 | Story |
|---|---|---|---|---|
| G1 | `packages/client/src/components/combatLogFilter.test.ts` `EXPECTED` :13, `FIXTURES`, `ALL_TYPES` :713-719 | 이벤트 타입 전수(컴파일)와 픽스처 유효성 | 고친다. `'group:notice'`(:164, 패거리 뒤면 그 다음) 뒤 3행 `false`, 픽스처(:695) 뒤 유효 객체 3개 | 3 |
| G2 | `packages/client/src/transport/errorLifetime.test.ts` `CLEARING_TYPES` :29, `NON_CLEARING_TYPES` :118, 키 집합 :251-252 | 갱신·비갱신 합집합 = 전체 | 고친다. `'group:members'`(:110) 뒤 `'marriage:result'`, `'group:notice'`(:172) 뒤 `'marriage:notice'`·`'marriage:said'` | 3 |
| G3 | `packages/client/src/components/streamChannel.test.ts` `EXPECTED` :22, 목록 :253-263, 이름 :252, `.size` :272 | 이벤트 전수, 채널 목록 | 고친다. `'group:said'`(:29) 뒤 `'marriage:said': 'marriage'`, `'group:notice'`(:116) 뒤 2행 `'game'`, 목록 :259 뒤 1행, :252·:272 교체 | 3 |
| G4 | `packages/client/src/components/ChannelFilter.test.tsx` `LABELS` :9, 이름 :21 | 체크박스 순서·수 | 고친다. `'그룹말'` 뒤 `'사랑말'`, `ten` | 3 |
| G5 | `packages/client/src/App.channelFilter.test.tsx:87` | 체크박스 수 | 고친다. `10` | 3 |
| G6 | `packages/client/e2e/channelFilter.spec.ts` :14·:28 | 실브라우저 체크박스 라벨 | 고친다. `pnpm test`가 돌리지 않는 파일이라 grep으로 확인한다 | 3 |
| G7 | `packages/shared/src/protocol/version.test.ts` :5-6, `packages/shared/src/protocol/index.test.ts:97` | PROTOCOL 숫자 | 고친다. `N`으로 2줄·1줄 | 3 |
| G8 | `packages/server/src/world/markCharacterDirty.test.ts` `EXPECTED_KEYS` :574-618, 단언 :620-623 | `characterSchema` 키 전수(캐릭터 스키마 키 집합 테스트) | 고친다. `'spells'` 뒤 `'spouseName'` 1줄 | 1 |
| G9 | `packages/client/src/commandLine/interpretCommandLine.property.test.ts` import :13, 집합 :32, 판정 :132 | 로컬 거부 문구 허용 집합 | 고친다. import 1·집합 1·`\|\|` 갈래 1(삭제 0) | 7 |
| G10 | `packages/server/src/items/wearActor.test.ts:30-32` | `married`가 늘 false | 고친다. 기혼 `true`, 키 부재·`null` `false`로 교체. :8-18 `toEqual`은 미혼이라 그대로 | 6 |
| G11 | `packages/server/src/items/equip.wear.test.ts` | — (케이스 추가) | 기혼 OMARRI 착용 1케이스 삽입(삭제 0) | 6 |
| G12 | `packages/server/src/ws/reconnectRevert.testutil.ts:123` `SNAPSHOT_KEYS`, 회귀 테스트 :185·:372·:391 | 시드가 싣는 스냅샷 키 | 시드에 `spouseName`이 없다. 고치지 않는다(동결) | — |
| G13 | 봐 결과 `toEqual` — `packages/server/src/ws/handlers/infoLook.test.ts`, `packages/server/src/ws/handlers/infoLook.board.test.ts`, shared `infoEvents` 테스트 | 봐 결과 키 | 미혼·몬스터는 `spouse` 키가 없다. 고치지 않는다. `spouse: undefined`도 싣지 않는다 | — |
| G14 | `packages/client/src/components/describeGroupEvent.test.ts`, `groupText.test.ts` | 그룹 통지·문구 키 | 무관. 고치지 않는다 | — |
| G15 | `chat:notice` kind 전수 — `packages/client/src/components/describeSocialEvent.ts:65` `switch` | kind 전수(컴파일, 반환 타입 `string`) | 테스트가 아니라 소스다. 같은 Story에서 case 2를 더해야 컴파일된다. `worldNotice.test.ts`의 단일 kind 테스트는 고치지 않는다 | 3 |
| G16 | `describeEvent` 전수 | 문구 없는 이벤트는 기본 갈래로 간다 | Story 7 전에는 결혼 이벤트의 전용 문구가 없다. 새 테스트가 세 이벤트 문구를 고정한다. 기존 테스트는 고치지 않는다 | 7 |
| G17 | `packages/client/src/components/EventLog.tsx` `MULTILINE_EVENT_TYPES` :40-60 | 여러 줄 이벤트 | 결혼 이벤트는 한 줄이다. 봐는 이미 들어 있다. 고치지 않는다(동결) | — |
| G18 | `packages/client/src/components/streamChannel.property.test.ts` | `chat:said` 채널 열거 | 열거를 넓히지 않는다. 고치지 않는다 | — |
| G19 | `packages/server/src/ws/fleeWiring.test.ts:58`, `packages/server/src/ws/liveWorldWiring.test.ts` :297·:345, `packages/server/src/ws`의 `*Deps.test.ts` `Object.keys` 단언 | 각 deps 묶음 키 | 그 조립기를 바꾸지 않는다. 고치지 않는다 | — |
| G20 | `packages/client/src/commandLine/oracleVerbTable.test.ts` 길이 345, `packages/client/src/commandLine/composer.test.ts:286-287` | 동사 표, 대화형 단계 | 동사 행이 이미 있고 단계를 더하지 않는다. 고치지 않는다 | — |

**행동 회귀 감시(고치지 않고 통과해야 한다)**: `packages/server/src/ws/router.mail.test.ts`와 `mailStore`를 싣는 통합 테스트(결혼 묶음이 함께 조립된다), `packages/server/src/world/moveGates.family.test.ts`·`goGates.test.ts`(RONMAR 게이트 불변), `packages/server/src/items/wear.test.ts`·`equip.wearAll.test.ts`(게이트 본체 불변).

**새 테스트 파일**(모두 400줄 미만):

| Story | 파일 |
|---|---|
| 1 | `packages/shared/src/schema/character.spouseName.test.ts`, `packages/shared/src/progression/playTime.marriageAge.test.ts` |
| 2 | `packages/server/src/marriage/marriageLedger.test.ts`, `packages/server/src/marriage/marriageRules.test.ts`, `packages/server/src/marriage/marriageRules.property.test.ts` |
| 3 | `packages/shared/src/protocol/marriageText.test.ts`, `packages/shared/src/protocol/marriageCommands.test.ts`, `packages/shared/src/protocol/marriageEvents.test.ts`, `packages/shared/src/protocol/marriageWire.test.ts`, `packages/client/src/components/streamChannel.marriage.test.ts`, `packages/client/src/components/describeSocialEvent.marriage.test.ts` |
| 4 | `packages/server/src/ws/marriageDeps.test.ts`, `packages/server/src/ws/router.marriage.test.ts`, `packages/server/src/ws/handlers/marriageMarry.test.ts`, `packages/server/src/ws/handlers/marriageCommit.test.ts` |
| 5 | `packages/server/src/ws/handlers/marriageDivorce.test.ts`, `packages/server/src/ws/handlers/marriageSay.test.ts`, `packages/server/src/ws/handlers/marriageSequence.property.test.ts` |
| 6 | `packages/server/src/ws/handlers/infoLook.marriage.test.ts`, `packages/server/src/ws/marriageLiveWorld.integration.test.ts`, `packages/server/src/ws/marriageDivorceGone.integration.test.ts` |
| 7 | `packages/client/src/commandLine/interpretMarriageCommand.test.ts`, `packages/client/src/commandLine/interpretMarriageCommand.property.test.ts`, `packages/client/src/components/describeMarriageEvent.test.ts`, `packages/client/src/components/describeLookEvent.marriage.test.ts` |

### P-X 계획 밖 변경이 필요할 때

- G표 밖의 기존 테스트가 실패하면 그 테스트를 고치지 않는다. 커밋하지 않고 멈춘 뒤 실패한 테스트 이름·단언·원인 추정을 보고한다.
- P-F 동결 파일·P-L 상한·P-A 기대 삭제를 넘어야 구현할 수 있으면 같은 방식으로 멈추고 보고한다(파일·줄·필요한 변경·사유).
- 가드 grep에 G표에 없는 새 적중이 생기면(develop 병합 등) 멈추고 보고한다. 패거리 병합으로 같은 가드의 줄 번호만 밀린 것은 새 적중이 아니다.

### P-V 검증 명령

각 Story 커밋 전 루트에서 아래 다섯이 모두 exit 0이다(실 Mongo 테스트 포함).

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
```

- `pnpm knip`은 종료 코드로 판정하지 않는다. Story 7·8에서는 `pnpm knip | grep -iE 'marriage'`가 출력 0·exit 1이다. Story 1~6에서는 뒤 Story가 쓸 export가 잡힐 수 있어 결과를 `$L`에만 남긴다.
- `deps:check`(`no-circular`): 새 서버 모듈은 `packages/server/src/ws/router.ts`를 `import type`으로만 참조한다.

### P-B PROTOCOL 검사

세 줄 검사(Story 8, 재번호 뒤에도). 세 줄 모두 exit 0이다.

```bash
F=docs/specs/transport-protocol.md
# ① 상단 bump 행 수 = MB의 행 수 + 1
[ "$(grep -cE '^- (직전|그 전) bump' "$F")" -eq "$(( $(git show "$MB:$F" | grep -cE '^- (직전|그 전) bump') + 1 ))" ]
# ② '직전' 행은 정확히 1개
[ "$(grep -cE '^- 직전 bump' "$F")" -eq 1 ]
# ③ 둘째 bump 행 = MB의 직전 행에서 맨 앞 단어만 바꾼 원문
[ "$(grep -E '^- (직전|그 전) bump' "$F" | sed -n 2p)" = "$(git show "$MB:$F" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')" ]
```

값 일치 검사(각각 1을 출력한다. 앞 셋은 Story 3, 넷째는 Story 8):

```bash
grep -cE "PROTOCOL_VERSION = $N\$" packages/shared/src/protocol/version.ts
grep -cE "toBe\($N\)" packages/shared/src/protocol/version.test.ts
grep -cE "toBe\($N\)" packages/shared/src/protocol/index.test.ts
grep -c "PROTOCOL_VERSION = $N" docs/specs/transport-protocol.md
```

### P-M 병합 순서와 커밋

**병행 토픽**: `monster-talk-cast`(#401, talk 근처, `events.ts` 불변)와 `family-guild-membership`(#37 패거리, group 뒤, `events.ts` +2)이 각각 develop + 1을 가정한다. 이 토픽이 마지막에 병합될 가능성이 높다. 어떤 순서든 **나중에 병합하는 쪽**이 아래를 한다.

1. Story 경계에서 작업 트리가 깨끗할 때 `git merge --no-commit origin/develop`으로 병합한다.
2. 공유 파일 충돌은 양쪽 줄을 모두 남기고 "패거리 → 결혼" 순서로 둔다. 패거리가 나중에 병합되면 패거리 쪽이 같은 순서로 푼다.
3. **재번호**: `N = develop + 1`로 다시 매긴다.
   - `packages/shared/src/protocol/version.ts` — 값과 이 토픽 문단의 번호. 앞선 토픽 문단은 모두 남긴다.
   - `packages/shared/src/protocol/version.test.ts` 2줄, `packages/shared/src/protocol/index.test.ts` 1줄.
   - `docs/specs/transport-protocol.md` :31 값. 상단 "직전 bump" 행은 **맨 앞 단어만** "그 전 bump"로 바꾸고 새 "직전 bump" 행을 그 **위에** 둔다. 아래 변경 이력 목록은 기존 줄을 보존하고 이 토픽 줄을 맨 끝에 더한다.
4. **`events.ts`**: P-E를 다시 판정한다. 패거리 병합 뒤에는 B가 800이라 우편 묶음 대체(`mail`)가 발동하고, 다른 토픽이 우편을 이미 대체했으면 `board`다. 결과를 이 토픽 커밋에 반영한다.
5. `docs/specs/command-line-verbs.md` passthrough 표 #37 행은 패거리도 고친다. 남은 handler 목록으로 다시 쓴다(`invite`와 그때 남아 있는 패거리 handler는 보존).
6. `docs/specs/play-time-age.md`·`docs/glossary.md` 충돌도 양쪽을 남긴다.
7. 병합 커밋 뒤 `MB`·`N`을 다시 계산하고 `line-baseline.txt`·`guard-grep.txt`·`test-baseline.txt`를 다시 만든 다음 P-V·P-B를 다시 돌린다.

**커밋**

- 스테이징은 경로를 지정한다: `git add -- <path> …`. `git add -A`·`git add .`·`git commit -a`는 쓰지 않는다.
- 커밋 메시지는 각 Story의 `**Commit**` 제목과 본문을 작은따옴표 HEREDOC으로 넘긴다(`git commit -F - <<'COMMIT_MSG'`).
- 커밋 전 `git diff --cached --name-only`에 이 Story가 만들거나 바꾼 파일과 추적 토픽 폴더의 진행 표시만 있는지 확인한다.
- PR 본문에 되돌림 안내를 적는다: 서버를 내린 뒤 `db.characters.updateMany({}, {$unset: {spouseName: ''}})`를 실행하고, 그다음 되돌린 빌드를 띄운다. 고친 기존 테스트 파일과 사유도 적는다.

## Story List

### [x] Story 1: 배우자 저장 필드와 결혼 나이·결혼식장 상수

- **Type**: tdd
- **Goal**: 캐릭터 선택 필드 `spouseName`과 상수 `MARRIAGE_AGE`·`RMARRI`를 더한다(G1, §3.2, D1).
- **Tasks**:
  - [x] T1.1 — Add optional nullable spouseName to characterSchema
    - `packages/shared/src/schema/character.ts` `playedSeconds` 뒤 주석 2줄(원본 `key[2]`, `null`·키 부재 = 미혼)과 `spouseName: z.string().min(1).max(CHARACTER_NAME_MAX).nullable().optional(),`.
    - 새 테스트 `packages/shared/src/schema/character.spouseName.test.ts`: 키 부재·`null`·1자·40자 통과, 빈 문자열·41자·숫자 거부, 키가 없는 문서를 parse해도 키가 생기지 않음.
  - [x] T1.2 — Add spouseName to the characterSchema EXPECTED_KEYS guard
    - `packages/server/src/world/markCharacterDirty.test.ts` `'spells',` 뒤 `'spouseName',`(정렬 순서 유지). 먼저 스키마만 바꿔 이 가드가 실패하는 것을 확인한다.
  - [x] T1.3 — Add MARRIAGE_AGE and RMARRI constants
    - `packages/shared/src/progression/playTime.ts` `VOTING_AGE` 뒤 `/** 결혼 최소 나이(command11.c:1134·1169). */`와 `export const MARRIAGE_AGE = 25`. 배럴은 `export *`라 고치지 않는다.
    - `packages/server/src/world/roomFlags.ts` 끝에 주석(`mtype.h:342`, 기준 월드 3299 `예식장`)과 `export const RMARRI = 41`.
    - 새 테스트 `packages/shared/src/progression/playTime.marriageAge.test.ts`: `ageFromPlayedSeconds(7 * 86400 - 1) < MARRIAGE_AGE`, `ageFromPlayedSeconds(7 * 86400) === MARRIAGE_AGE`.
  - [x] T1.4 — Verify snapshot code and persistence schemas need no change
    - `packages/server/src/world/markCharacterDirty.ts`·`packages/server/src/repo/`·`packages/server/src/ws/reconnectRevert.testutil.ts` 불변.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0, 통과 수가 기준선 이상
  - [x] `grep -c "'spouseName'" packages/server/src/world/markCharacterDirty.test.ts` 출력 1
  - [x] `grep -cE '^export const MARRIAGE_AGE = 25$' packages/shared/src/progression/playTime.ts`와 `grep -cE '^export const RMARRI = 41$' packages/server/src/world/roomFlags.ts`가 각각 1을 출력
  - [x] T1.4 검증: `git diff --exit-code "$MB" -- packages/server/src/world/markCharacterDirty.ts packages/server/src/repo packages/server/src/ws/reconnectRevert.testutil.ts` exit 0
  - [x] P-A: 이 Story의 기존 파일은 모두 삭제 0
  - [x] P-L(Story 1 행)·P-F·P-G·P-T(G8만)·P-X 통과
- **Done**: 407816f82c914d2ad9d491762b01d8d4bc9ccbf8
- **Commit**: `feat(shared): 캐릭터에 배우자 이름 필드와 결혼 나이 상수를 더한다`
  ```
  원본 key[2]와 PMARRI를 캐릭터 선택 필드 spouseName 하나로 옮긴다. 키
  부재와 null은 미혼이고 backfill은 없다. 결혼 최소 나이 25와 결혼식장
  방 플래그 RMARRI(41) 상수를 함께 둔다.

  Refs #37
  ```

### [x] Story 2: 청혼·이혼 신청 원장과 결혼·이혼·사랑말 순수 판정

- **Type**: tdd
- **Goal**: 프로세스 메모리 원장과 M1~M13·V1~V7·S1~S3 순수 판정을 원본 순서대로 만든다(G2~G4 판정, §3.3·§3.4, D2·D3·D6).
- **Tasks**:
  - [x] T2.1 — Implement createMarriageLedger for proposals and divorce requests
    - 새 `packages/server/src/marriage/marriageLedger.ts`: 스펙 §3.3 인터페이스 그대로. 키는 캐릭터 id. 세션 종료 훅을 두지 않는다.
    - 새 테스트 `packages/server/src/marriage/marriageLedger.test.ts`: 청혼·재청혼 덮어쓰기·취소 반환값, 이혼 신청·취소 반환값, `clear`가 둘 다 지움, 다른 id에 영향 없음, 원장 두 개가 서로 독립.
  - [x] T2.2 — Implement isMarried, judgeMarry, judgeDivorce, and judgeMarriageSay
    - 새 `packages/server/src/marriage/marriageRules.ts`: 문구 없이 판별 union 결과만 돌려준다. `isMarried`는 `spouseName: string`으로 좁히는 타입 가드다.
    - `judgeMarry` 입력은 방 flags, 행위자·대상의 `{ id, age, male, married, flags }`, 행위자·대상의 청혼 상대 id, `target` 빈 여부. 가시성은 `isFoundByWhois`를 쓴다.
    - `judgeDivorce` 입력은 행위자 기혼·청혼·이혼 신청 여부와 배우자 상태 `live(내 이름과 일치) | live(불일치) | absent(unknown | exists | gone)`. `absent(unknown)`이면 `lookup` 결과를 돌려 핸들러가 조회하게 한다. 불일치와 `gone`은 V4다(D6).
  - [x] T2.3 — Pin the oracle line table for M1-M13, V1-V7, and S1-S3
    - 새 테스트 `packages/server/src/marriage/marriageRules.test.ts`: `it.each`로 행마다 한 케이스, 행 이름에 `M1 command11.c:1129`처럼 번호와 줄을 적는다. 각 행의 입력은 앞선 판정을 모두 통과한다.

      | 묶음 | 행과 원본 줄 |
      |---|---|
      | 결혼 | M1 :1129, M2 :1134, M3 :1138, M4 :1143, M5 :1148, M6 :1153, M7 :1160, M8 :1164, M9 :1169, M10 :1173, M11 :1178, M12 :1201, M13 :1221 |
      | 이혼 | V1 :1289, V2 :1294, V3 :1298, V4 :1304, V5 :1313, V6 :1318, V7 :1325 |
      | 사랑말 | S1 :1246, S2 :1251, S3 :1258 (S4 :1264·S5 :1271은 전달이라 Story 5·7이 고정한다) |

    - 겹친 조건의 우선순위: M3이 M4·M5보다 먼저, V1이 V2보다 먼저, V3이 V4보다 먼저, S2가 S3보다 먼저.
    - 경계: 나이 `7 * 86400 - 1`초와 `7 * 86400`초(본인·대상), 자기 자신 지목(남 M7, 여 M8), 성별 키 부재 = 여성, M6의 네 조건(대상 없음·PDMINV·본인 실명·투명)과 PDINVI 예외.
  - [x] T2.4 — Add property tests for marriage and divorce judgments
    - 새 테스트 `packages/server/src/marriage/marriageRules.property.test.ts`: 성혼이 나오면 이성·둘 다 25세 이상·둘 다 미혼·행위자 청혼 대기 없음. V7이 나오면 상대가 이혼 신청 상태이고 배우자 이름이 서로 일치. 같은 입력은 같은 결과(입력 불변).
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0, 통과 수가 기준선 이상
  - [x] 줄 대조 검증: `grep -oE '(M(1[0-3]|[1-9])|V[1-7]|S[1-3]) command11\.c:[0-9]+' packages/server/src/marriage/marriageRules.test.ts | cut -d' ' -f1 | sort -u | wc -l`이 23
  - [x] 순수성 검증: `grep -rnE "Math\.random|Date\.now|from '\.\./ws/" packages/server/src/marriage --include='*.ts'` 출력 0·exit 1
  - [x] 문구 부재 검증: `grep -nE "습니다|시려고요" packages/server/src/marriage/marriageRules.ts packages/server/src/marriage/marriageLedger.ts` 출력 0·exit 1
  - [x] P-A: 이 Story는 기존 파일을 바꾸지 않는다
  - [x] P-L·P-F·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: dc901a4651f94031396eeabe99f50c6e96380ff1
- **Commit**: `feat(server): 결혼·이혼·사랑말 순수 판정과 청혼 원장을 더한다`
  ```
  command11.c의 결혼 13단계, 이혼 7단계, 사랑말 판정을 원본 순서 그대로
  순수 함수로 옮긴다. 청혼 대기와 이혼 신청은 캐릭터 id를 키로 한 메모리
  원장에 두어 재접속에는 남고 서버 재시작에는 사라진다.

  Refs #37
  ```

### [x] Story 3: 결혼 와이어와 클라이언트 전수 분류·사랑말 채널

- **Type**: tdd
- **Goal**: 문구 표·명령 3·이벤트 3·공지 kind 2·봐 `spouse` 키를 더하고 PROTOCOL을 `N`으로 올리며, 클라이언트 전수 표와 채널 `사랑말`을 맞춘다(G4 채널, §3.5·§3.6·§3.7 채널, D10·D12·D13·D14).
- **Tasks**:
  - [x] T3.1 — Create marriageText.ts with the oracle message table
    - 새 `packages/shared/src/protocol/marriageText.ts`: 스펙 §3.6 키 전부(마지막 착용 거부 행 제외). 항목마다 원본 줄 번호 주석. 원문 띄어쓰기를 그대로 둔다.
    - 새 테스트 `packages/shared/src/protocol/marriageText.test.ts`: 키 집합 정확 일치, 문구를 스펙 표와 문자 단위로 대조(행 이름에 줄 번호).
  - [x] T3.2 — Create marriageCommands.ts with three schemas and a tuple
    - 새 `packages/shared/src/protocol/marriageCommands.ts`: `marriage:marry{target 0..CHARACTER_NAME_MAX, id?}`·`marriage:divorce{id?}`·`marriage:say{text 0..CHAT_TEXT_MAX, id?}`, `MARRIAGE_COMMAND_SCHEMAS`(`as const`).
    - 새 테스트 `packages/shared/src/protocol/marriageCommands.test.ts`: 빈 문자열 통과, 상한과 상한 + 1, 여분 키 거부.
  - [x] T3.3 — Create marriageEvents.ts with three schemas and a tuple
    - 새 `packages/shared/src/protocol/marriageEvents.ts`: `marriageNameSchema`(길이 + `containsForbiddenNameChars` refine, export — C9), 본문 스키마(1..`CHAT_TEXT_MAX` + `containsForbiddenChatChars` refine), `marriage:result` kind 7, `marriage:notice` kind 4, `marriage:said`, `MARRIAGE_EVENT_SCHEMAS`(`as const`). correlationId는 없다.
    - 새 테스트 `packages/shared/src/protocol/marriageEvents.test.ts`: kind 11개 각각의 정상·여분 키, 이름이 없는 kind에 `name`을 실으면 거부, `marriage:said.name` null 허용, 금지 문자 거부.
  - [x] T3.4 — Register marriage schemas in unions and apply the events.ts budget rule
    - `packages/shared/src/protocol/commands.ts`·`events.ts`(P-G 자리): import 1줄과 `...marriageCommands.MARRIAGE_COMMAND_SCHEMAS, // …`·`...marriageEvents.MARRIAGE_EVENT_SCHEMAS, // …` 1줄. P-E 판정 결과를 적용한다.
    - `packages/shared/src/protocol/index.ts`: 문구·명령·이벤트 export 블록 셋.
    - 새 테스트 `packages/shared/src/protocol/marriageWire.test.ts`: 명령 셋·이벤트 셋·`chat:notice` 새 kind 둘이 union을 통과한다. `spouse`가 있는 봐·없는 봐가 모두 통과한다. 우편 이벤트 다섯과 게시판 이벤트 여섯의 `type`이 union에 남아 있다(대체 회귀 가드).
  - [x] T3.5 — Add married and divorced notice kinds and the look spouse key
    - `packages/shared/src/protocol/chatEvents.ts`: `married{first, second}`·`divorced{first, second}`(`characterNameSchema('chat:notice.first')` 형태).
    - `packages/shared/src/protocol/infoEvents.ts`: 생물 결과 `equipment` 뒤 `spouse: marriageNameSchema.optional(),`.
    - `packages/client/src/components/describeSocialEvent.ts`: case 둘을 `MARRIAGE_TEXT.marriedNotice`·`divorcedNotice`로 그린다(이 case가 없으면 컴파일되지 않는다, G15). 새 테스트 `packages/client/src/components/describeSocialEvent.marriage.test.ts`.
  - [x] T3.6 — Bump PROTOCOL_VERSION to develop + 1
    - `packages/shared/src/protocol/version.ts` 이력 끝에 빈 주석 줄과 문단("N — marriage-commands: 명령 `marriage:marry`·`marriage:divorce`·`marriage:say`, 이벤트 `marriage:result`·`marriage:notice`·`marriage:said`, `chat:notice` kind 둘, 봐 선택 키 `spouse`. 병합 직전 develop + 1.")을 더하고 값을 바꾼다. G7 세 줄을 고친다.
  - [x] T3.7 — Classify marriage events in client tables and add the 사랑말 channel
    - `packages/client/src/components/combatLogFilter.ts` 3행 `false`. `packages/client/src/transport/errorLifetime.ts` `marriage:result` true, 나머지 false.
    - `packages/client/src/components/streamChannel.ts`: 1행 주석 "10개", `{ id: 'marriage', label: '사랑말' }`, `'marriage:said': 'marriage'`, `case 'marriage:said': return event.direction === 'sent'`.
    - 기존 테스트는 G1~G7만 고친다. 새 테스트 `packages/client/src/components/streamChannel.marriage.test.ts`: `marriage:said` → `marriage`, 나머지 둘 → `game`, 보낸 줄만 본인 작성, 채널을 끄면 받은 사랑말만 빠지고 보낸 줄·게임 줄은 남음, 새 채널이 없는 옛 숨김 집합에서는 보임.
  - [x] T3.8 — Verify existing look fixtures and union members stay valid
    - G13 테스트를 고치지 않고 통과시킨다. 우편·게시판 union 구성원은 T3.4 테스트로 확인한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0, 통과 수가 기준선 이상
  - [x] P-B 값 일치 검사의 `version.ts`·`version.test.ts`·`index.test.ts` 세 줄이 각각 1을 출력
  - [x] 버전 이력 보존: `removed packages/shared/src/protocol/version.ts`가 옛 값 줄 하나만 출력
  - [x] `events.ts` 예산: `wc -l < packages/shared/src/protocol/events.ts`가 800 이하이고 `$L/events-budget.txt`의 갈래와 P-E 표의 줄 수가 일치
  - [x] 채널 수: `grep -c "id: '" packages/client/src/components/streamChannel.ts` 출력 10, `grep -cE 'toHaveLength\(10\)' packages/client/src/App.channelFilter.test.tsx` 출력 1
  - [x] e2e 라벨: `grep -c "'그룹말', '사랑말', '잡담'" packages/client/e2e/channelFilter.spec.ts` 출력 1, `grep -c '9개' packages/client/e2e/channelFilter.spec.ts` 출력 0·exit 1
  - [x] T3.8 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/handlers/infoLook.test.ts packages/server/src/ws/handlers/infoLook.board.test.ts` exit 0, `marriageWire.test.ts`의 우편·게시판 구성원 테스트 통과
  - [x] 서버 미등록: `grep -rnE "'marriage:(marry|divorce|say)'" packages/server/src --include='*.ts'` 출력 0·exit 1
  - [x] P-A(Story 3 행)·P-L(Story 3 행)·P-F·P-G·P-E·P-T(G1~G7만)·P-X 통과
- **Done**: 81b5dc3f6c14cfc30911b4b139f055ec3debc2c0
- **Commit**: `feat(shared): 결혼·이혼·사랑말 명령과 이벤트를 와이어에 더한다`
  ```
  명령 셋과 결과·통지·사랑말 이벤트 셋, 원문 문구 표를 더하고 전 서버
  공지에 결혼·이혼 종류를, 봐 생물 결과에 배우자 선택 키를 더한다. 구버전이
  거부하므로 프로토콜 버전을 하나 올린다. 이벤트 전수 표에 분류를 넣고
  채널 표시 필터에 그룹말 뒤 사랑말 채널을 둔다.

  Refs #37
  ```

### [x] Story 4: 결혼 묶음 조립·등록과 청혼·성혼 처리

- **Type**: tdd
- **Goal**: 결혼 deps 조립과 라우터 등록 한 줄, 배우자 반영 `commitSpouse`, 결혼 핸들러를 만든다(G1 쓰기, G2, §3.4 결혼, D4·D5·D11·D13).
- **Tasks**:
  - [x] T4.1 — Implement commitSpouse with vitals write-back and one dirty mark
    - 새 `packages/server/src/ws/handlers/marriageCommit.ts`: 등록 전투상태가 있으면 `applyVitals`로 현재 hp·mp를 얹고 `spouseName`을 대입해 `liveRegistry.register`, `markCharacterDirty` 1회. 선례는 `packages/server/src/ws/playTimeWiring.ts:86-93`.
    - 새 테스트 `packages/server/src/ws/handlers/marriageCommit.test.ts`: 전투상태 hp가 문서에 되쓰임, 전투상태가 없으면 문서 값 유지, `null` 대입, 마킹 1회, 입력 문서 불변, 소지품 유지.
  - [x] T4.2 — Implement assembleMarriageDeps sharing one ledger
    - 새 `packages/server/src/ws/marriageDeps.ts`: `assembleMarriageDeps(castDeps, combatRegistry, mailStore)`. `mailStore`가 없으면 `undefined`. 원장 1개, `createWorldAnnouncer(castDeps)`, 이름 조회는 `Pick<MailStore, 'findActiveByName'>`.
    - 새 테스트 `packages/server/src/ws/marriageDeps.test.ts`: `mailStore` 없음 → `undefined`, 있음 → 원장과 조회 함수가 있음.
  - [x] T4.3 — Implement the marriage:marry handler in oracle order
    - 새 `packages/server/src/ws/handlers/marriageMarry.ts`: 스펙 §3.4 결혼 1~4단계. 전 구간 동기(await 없음). 거부는 `MARRIAGE_TEXT` 원문 `error{rule_rejected}` 1건과 `id` 반향. 은신을 풀지 않는다.
    - 새 테스트 `packages/server/src/ws/handlers/marriageMarry.test.ts`: M1·M2·M4~M10·M13 거부 문구, M3 취소(인자가 있어도), M11 통지 → 결과와 원장, M12 순서(본인 반환 `[accepted, chat:notice{married}]`, 상대 통지가 전체 공지보다 먼저), 공지의 first = 청혼자·second = 수락자, `noBroadcast` 수신자도 공지를 받음, 행위자는 공지를 한 번만 받음, 청혼자가 결혼식장 밖에 있어도 성혼, 상대 송신 실패가 성혼을 막지 않음, 두 사람 `spouseName`과 마킹, 원장 해제.
  - [x] T4.4 — Register the marriage bundle in router and command deps
    - 새 `packages/server/src/ws/marriageRegistration.ts`: `registerMarriageHandlers(registry, deps)`. 이 Story에서는 `marriage:marry`만 등록한다.
    - `packages/server/src/ws/router.ts`(+5)·`packages/server/src/ws/commandRegistryDeps.ts`(+6, C3).
    - 새 테스트 `packages/server/src/ws/router.marriage.test.ts`: 묶음이 없으면 `unknown_type`, 있으면 결혼 핸들러에 닿음.
  - [x] T4.5 — Verify plugin and live world wiring stay untouched
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0, 통과 수가 기준선 이상
  - [x] 동기 검증: `grep -nE '\b(await|async)\b' packages/server/src/ws/handlers/marriageMarry.ts` 출력 0·exit 1
  - [x] 등록 한 줄 검증: `grep -c 'registerMarriageHandlers(registry, deps.marriage)' packages/server/src/ws/router.ts` 출력 1
  - [x] 문구 단일 출처: `grep -nE "습니다|시려고요" packages/server/src/ws/handlers/marriageMarry.ts` 출력 0·exit 1
  - [x] T4.5 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/plugin.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/index.ts` exit 0
  - [x] P-A: `router.ts`·`commandRegistryDeps.ts` 삭제 0
  - [x] P-L(Story 4 행)·P-F·P-G·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: 38a1b8905c2a3953d53597b7bc531f64848498ca
- **Commit**: `feat(server): 결혼 청혼과 성혼을 원본 순서대로 처리한다`
  ```
  결혼식장에서 청혼하고 상대가 같은 명령으로 받으면 두 사람의 배우자
  이름을 한 동기 구간에서 서로 맞춘다. 상대 통지 뒤 전 서버에 알리고
  본인 공지는 응답에 실어 원본 순서를 지킨다. 배우자를 쓸 때 전투 중
  체력·도력을 문서에 되써 낡은 값이 저장되지 않게 한다.

  Refs #37
  ```

### [x] Story 5: 이혼과 사랑말 처리

- **Type**: tdd
- **Goal**: 이혼 신청·수락·배우자 부재 해제와 사랑말을 처리한다(G3·G4, §3.4 이혼·사랑말, D5·D6·D7·D13).
- **Tasks**:
  - [x] T5.1 — Implement the marriage:divorce handler with re-judgment after lookup
    - 새 `packages/server/src/ws/handlers/marriageDivorce.ts`: 스펙 §3.4 이혼 1~5단계. 배우자가 라이브에 없을 때만 `findActiveByName`을 await하고, 뒤에 라이브를 다시 읽어 1단계부터 동기로 재판정한다. 조회한 이름이 달라졌으면 V5다(C10). 조회가 실패하거나 본인이 라이브에서 사라졌으면 상태를 바꾸지 않고 `error{internal}`이다.
    - V7 공지는 `broadcastWorldNotice(…, { refuseNoBroadcast: true, exclude: 행위자 })`. 본인이 `noBroadcast`면 응답에도 싣지 않는다.
    - 새 테스트 `packages/server/src/ws/handlers/marriageDivorce.test.ts`: V1~V7 각 결과·문구, V1은 방·나이와 무관, V7 순서와 first = 수락자·second = 신청자, `noBroadcast` 수신자·본인 제외, 라이브 불일치 → 본인만 해제하고 상대 문서 불변, 조회 중 배우자 접속 → V6, 조회 중 본인 해제 → V2, 조회 중 배우자 이름 변경 → V5, 조회 거절 → 상태 불변, 라이브 배우자면 조회 0회.
  - [x] T5.2 — Implement the marriage:say handler without chat filters
    - 새 `packages/server/src/ws/handlers/marriageSay.ts`: S1 → S2 → S3(`normalizeChatText`) → 배우자 `received` → 본인 `sent`. 이름은 `nameSeenBy(subject, observerId, observerFlags)` 순서로 구한다.
    - 새 테스트 `packages/server/src/ws/handlers/marriageSay.test.ts`: S1~S5(S4 :1264, S5 :1271), 침묵·실명·이야기 듣기 거부·듣기거부 목록이 있어도 전달, 투명한 화자·투명한 배우자의 이름 null과 PDINVI 예외, 공백만 있는 본문 거부, 유예 중 배우자는 거부 없이 송신만 사라짐, 다른 접속자에게 가지 않음.
  - [x] T5.3 — Register divorce and say on the shared ledger
    - `packages/server/src/ws/marriageRegistration.ts`에 두 행. `packages/server/src/ws/router.marriage.test.ts`에 세 핸들러가 같은 원장을 쓰는 케이스(결혼으로 청혼 → 이혼으로 취소 → 결혼이 다시 청혼)를 더한다. 두 파일은 Story 4가 만든 새 파일이다.
  - [x] T5.4 — Add a model-based sequence property for the marriage relation
    - 새 테스트 `packages/server/src/ws/handlers/marriageSequence.property.test.ts`: fast-check `commands`로 3~6명의 결혼·이혼·사랑말·재접속(저장 문서로 라이브 재등록, 원장 유지) 순서를 실제 핸들러에 돌린다. 매 단계 불변식: 기혼 대칭(`a.spouseName = b.name ⇔ b.spouseName = a.name`), 자기 자신이 배우자가 아님, 한 사람이 둘의 배우자가 아님, 원장 청혼은 미혼자에게만 있음, 이혼 신청은 기혼자에게만 있음.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0, 통과 수가 기준선 이상
  - [x] 조회 1곳 검증: `grep -cE '\bawait\b' packages/server/src/ws/handlers/marriageDivorce.ts` 출력 1
  - [x] 필터 미사용 검증: `grep -nE 'PSILNC|noTells|ignore' packages/server/src/ws/handlers/marriageSay.ts` 출력 0·exit 1
  - [x] 등록 검증: `grep -cE "'marriage:(marry|divorce|say)'" packages/server/src/ws/marriageRegistration.ts` 출력 3
  - [x] `marriageSequence.property.test.ts`의 다섯 불변식 통과
  - [x] P-A: 이 Story는 `MB`에 있던 파일을 새로 바꾸지 않는다
  - [x] P-L·P-F·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: 1e01e61846a35781864de114e0cfe611e148460f
- **Commit**: `feat(server): 이혼과 사랑말을 원본 순서대로 처리한다`
  ```
  이혼은 신청과 수락 두 단계이고, 배우자가 삭제됐거나 나를 배우자로 보지
  않으면 본인만 해제한다. 접속하지 않은 배우자와는 원본처럼 이혼할 수
  없다. 이름 조회를 기다린 뒤에는 처음부터 다시 판정한다. 사랑말은 침묵과
  듣기 거부를 보지 않고 배우자에게만 간다.

  Refs #37
  ```

### [x] Story 6: 착용 게이트·봐 배우자 연결과 실소켓·Mongo 통합

- **Type**: tdd
- **Goal**: 기혼 상태를 착용 게이트와 봐 결과에 연결하고, 청혼부터 재접속·이혼까지 실소켓과 실 Mongo로 고정한다(G1 저장, G5, §3.4 소비처, §3.10, D9·D10).
- **Tasks**:
  - [x] T6.1 — Read real marital status in toWearActor
    - `packages/server/src/items/wearActor.ts`: Pick에 `'spouseName'`, `married: isMarried(character)`, 머리 주석. `packages/server/src/items/wearActor.test.ts` G10, `packages/server/src/items/equip.wear.test.ts` 기혼 OMARRI 1케이스(G11).
  - [x] T6.2 — Emit the spouse key for married self and player looks
    - `packages/server/src/ws/handlers/infoLook.ts`: 도우미 `spouseOf(character)`와 `selfResult`·`playerResult` 끝 펼침 1줄씩. 몬스터 갈래는 그대로.
    - 새 테스트 `packages/server/src/ws/handlers/infoLook.marriage.test.ts`: 기혼 자신·기혼 사람은 `spouse`, 미혼·`null`·몬스터는 `'spouse' in result === false`.
  - [x] T6.3 — Add the live world marriage integration test on real Mongo
    - 새 테스트 `packages/server/src/ws/marriageLiveWorld.integration.test.ts`: `buildMongoSocketApp`에 mail 인자(`createMailStore`)를 넘긴다. 하네스는 고치지 않는다. 시드는 스펙 §3.10(A 남·B 여 `playedSeconds` 604800, C 남 0초 `noBroadcast`, D 여 0초, 방 3299, A·D 소지품에 물건 559).
    - 흐름: D `A 결혼` → `tooYoung` → A `B 결혼` → B `proposalReceived` → B `A 결혼` → A `proposalAccepted`, A·B·C·D 모두 `married` 공지 한 번 → B가 A를 봐 → `spouse` → A 사랑말 → B만 `received` → A 결혼반지 착용 성공, D는 `married-only` 거부 → A 접속 종료·flush 뒤 Mongo 문서의 `spouseName` 확인 → A 재접속 뒤 유지 → A `이혼` → B `divorceReceived` → B `이혼` → 두 문서 `spouseName: null`, D는 `divorced`를 받고 C는 받지 않음 → 착용 중인 반지는 그대로.
  - [x] T6.4 — Add the missing-spouse divorce integration test
    - 새 테스트 `packages/server/src/ws/marriageDivorceGone.integration.test.ts`: 삭제된 배우자 → `spouseGone`과 저장 문서 `spouseName: null`. 존재하는 오프라인 배우자 → `spouseOffline` 거부와 양쪽 문서 불변.
  - [x] T6.5 — Verify wear gate body and monster look stay unchanged
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0(실 Mongo 통합 둘 포함, skip 0), 통과 수가 기준선 이상
  - [x] 고정값 제거: `grep -n 'married: false' packages/server/src/items/wearActor.ts` 출력 0·exit 1
  - [x] T6.5 검증: `git diff --exit-code "$MB" -- packages/server/src/items/wear.ts packages/server/src/items/equipAll.ts packages/server/src/ws/handlers/infoLook.test.ts` exit 0, `infoLook.marriage.test.ts`의 몬스터 케이스 통과
  - [x] P-A: `wearActor.ts` ≤ 3, `wearActor.test.ts` ≤ 3, `equip.wear.test.ts`·`infoLook.ts` 0
  - [x] P-L(Story 6 행)·P-F·P-T(G10·G11만)·P-X 통과
- **Done**: 2373e8454a2fc589f9d59ace5a214e6af62604da
- **Commit**: `feat(server): 기혼 상태를 착용 게이트와 봐 결과에 연결한다`
  ```
  결혼 전용 방어구 게이트가 늘 미혼으로 보던 값을 배우자 이름으로
  판정하고, 봐가 기혼자의 배우자 이름을 싣는다. 이혼해도 입은 반지는
  벗기지 않는다. 청혼부터 성혼 공지, 사랑말, 재접속 뒤 유지, 이혼까지를
  실소켓과 MongoDB 통합 테스트로 고정한다.

  Refs #37
  ```

### [x] Story 7: 입력란 결혼·이혼·사랑말과 결과 표시

- **Type**: tdd
- **Goal**: 입력란 동사 셋을 와이어 명령으로 바꾸고 결과·통지·사랑말·기혼자 줄을 원문으로 그린다(G5 표시, G6, §3.7, D15).
- **Tasks**:
  - [x] T7.1 — Interpret 결혼, 이혼, and 사랑말 in the command line
    - 새 `packages/client/src/commandLine/interpretMarriageCommand.ts`: `interpretMarriageCommand`(두 handler)·`interpretMarriageSay`(`chatHeadOf` 원문)·`MARRIAGE_LOCAL_REJECT`(`notFound`는 `MARRIAGE_TEXT.notFound`, `tooLong`은 "너무 깁니다.").
    - `packages/client/src/commandLine/interpretCommandLine.ts` import 1, `HANDLERS` 2행, `m_send` 분기 1줄(P-G 자리).
    - 새 테스트 `packages/client/src/commandLine/interpretMarriageCommand.test.ts`: 스펙 §3.7 표의 여섯 행, 서수가 붙은 대상은 첫 인자만, 대상 40·41자, 본문 `CHAT_TEXT_MAX`와 + 1, `이혼`은 인자를 무시, 본문의 안쪽 공백 보존.
  - [x] T7.2 — Extend command line properties for the new verbs
    - `packages/client/src/commandLine/interpretCommandLine.property.test.ts` 3줄(G9).
    - 새 테스트 `packages/client/src/commandLine/interpretMarriageCommand.property.test.ts`: 임의 인자와 동사(`결혼`·`이혼`·`사랑말`)의 결과는 로컬 거부이거나 `clientCommandSchema`를 통과한다. 새 동사로 풀리는 접두를 전수로 고정한다: `결` → `marriage:marry{target:''}`, `사랑` → `marriage:say`. 한 글자 `사`·`이`는 이 토픽 명령이 아니다(원본 표에서 `사`와 `이야기`가 먼저다).
  - [x] T7.3 — Render marriage events with the oracle text
    - 새 `packages/client/src/components/describeMarriageEvent.ts`: 결과 7·통지 4·사랑말 2를 `MARRIAGE_TEXT`로 그린다. 이름 null은 `누군가`.
    - `packages/client/src/components/describeEvent.ts` import 1 + 분기 2줄.
    - 새 테스트 `packages/client/src/components/describeMarriageEvent.test.ts`: kind 전수 문구, 가려진 이름, 다른 이벤트는 `undefined`, `describeEvent`를 거쳐도 같은 문구.
  - [x] T7.4 — Show the spouse line right after the look header
    - `packages/client/src/components/describeLookEvent.ts`: `describeCreature`의 첫 줄(:126) 바로 뒤에 `spouse`가 있으면 `MARRIAGE_TEXT.spouseLine(he, event.spouse)`.
    - 새 테스트 `packages/client/src/components/describeLookEvent.marriage.test.ts`: 거울·사람 갈래에서 둘째 줄, `그`/`그녀`, `spouse`가 없으면 기존 줄과 같음.
  - [x] T7.5 — Verify the oracle verb table and existing interpretation stay unchanged
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0, 통과 수가 기준선 이상
  - [x] `pnpm knip | grep -iE 'marriage'` 출력 0·exit 1
  - [x] 원문 단일 출처: `grep -nE "습니다" packages/client/src/components/describeMarriageEvent.ts` 출력 0·exit 1
  - [x] T7.5 검증: `git diff --exit-code "$MB" -- packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts packages/client/src/commandLine/interpretCommandLine.test.ts packages/client/src/components/describeLookEvent.test.ts` exit 0
  - [x] P-A: `describeLookEvent.ts` 1, 그 밖의 이 Story 파일 삭제 0
  - [x] P-L(Story 7 행)·P-F·P-G·P-T(G9만)·P-X 통과
- **Done**: 4d174af7974a6020580a5a97a1acd62d86d5280c
- **Commit**: `feat(client): 입력란 결혼·이혼·사랑말을 보내고 결과를 원문으로 그린다`
  ```
  결혼과 사랑말은 빈 인자도 보내 서버가 원본 순서로 판정하게 하고, 상한을
  넘는 입력만 입력란에서 거부한다. 청혼·성혼·이혼 결과와 통지, 사랑말을
  원문 문구로 그리고, 봐 결과의 첫 줄 뒤에 기혼자 줄을 더한다.

  Refs #37
  ```

### [ ] Story 8: 기존 기준 문서의 와이어·동사·필드·채널 표

- **Type**: config
- **Goal**: 바뀐 계약을 기존 기준 문서의 표에 반영한다(§3.11). 상세 문서 `docs/specs/marriage.md`는 문서 단계에서 쓰고, 이 Story는 그 문서로 가는 링크만 둔다.
- **Tasks**:
  - [ ] T8.1 — Record the protocol bump in transport-protocol.md
    - `docs/specs/transport-protocol.md` :31 값, 상단 새 "직전 bump" 행, 옛 직전 행의 맨 앞 단어, 변경 이력 목록(현재 :902 뒤) 1행. P-M 3을 따른다.
  - [ ] T8.2 — Move three verbs out of the passthrough table
    - `docs/specs/command-line-verbs.md`: `gtalk` 행(:29, 패거리 뒤면 그 다음) 뒤 `marriage`·`divorce`·`m_send` 행 셋. :155 행에서 세 handler를 지우고 `invite`와 남은 handler는 보존한다.
  - [ ] T8.3 — Document the spouseName field and marital status readers
    - `docs/specs/persistence.md` 캐릭터 필드 표 `playedSeconds`(:51) 뒤 `spouseName` 행(되돌리기 `$unset` 포함). `docs/specs/character-flags.md` PMARRI(60)·PRDMAR(61)·PRDDIV(40) 대응 1줄. `docs/specs/play-time-age.md:79` 상태 칸. `docs/specs/items-equipment.md` :40·:604의 "항상 false"·"늘 미혼"을 `spouseName` 판정으로.
    - `docs/specs/info-commands.md`: 봐 생물 결과의 `spouse` 선택 키 1줄, :368 결정 행을 현재 동작으로(C7).
  - [ ] T8.4 — Update notice kinds, channel tables, and glossary
    - `docs/specs/social-chat.md`: `statUpgrade` 행(:86) 뒤 `married`(`broadcast_all`)·`divorced`(`broadcast`) 두 행, :14·:102·:184 문장(C8). :102는 이혼이 `noBroadcast`를 따르고 결혼은 거르지 않는다고 적는다.
    - `docs/specs/social-chat-ui.md`: `group` 행(:39) 뒤 `marriage` 행, :15·:88의 "9개" → "10개", :30의 "10개" → "11개".
    - `docs/glossary.md`: `그룹말` 행(:54, 패거리 뒤면 그 다음) 뒤 결혼·배우자·사랑말·결혼식장 행. `이혼`(divorce)과 기술 `이혼대법`(charm)의 구분을 적는다.
  - [ ] T8.5 — Verify bump history and frozen documents are preserved
- **Completion Criteria**:
  - [ ] P-V 다섯 명령 모두 exit 0
  - [ ] P-B 세 줄 검사 모두 exit 0, 값 일치 검사 네 줄이 각각 1을 출력
  - [ ] passthrough 정리: `grep -E '^\| #37 E7 — family-marriage-follow' docs/specs/command-line-verbs.md | grep -cE '\((결혼|이혼|사랑말)\)'` 출력 0·exit 1, 같은 행에서 `grep -c 'invite'` 출력 1
  - [ ] 낡은 서술 제거: `grep -nE '늘 미혼|항상 false' docs/specs/items-equipment.md` 출력 0·exit 1
  - [ ] 공지·채널 행: `grep -cE '^\| .(married|divorced). \|' docs/specs/social-chat.md` 출력 2, `grep -c '사랑말' docs/specs/social-chat-ui.md` 출력 1 이상
  - [ ] T8.5 검증: `git diff --exit-code "$MB" -- docs/specs/save-policy.md docs/topics/marriage-commands/spec.md` exit 0, 이력 보존은 P-B ①·③으로 확인
  - [ ] `pnpm knip | grep -iE 'marriage'` 출력 0·exit 1
  - [ ] P-A(Story 8 행)·P-L(Story 8 행)·P-F·P-X 통과
- **Commit**: `docs(specs): 결혼 와이어·동사·필드·채널 표를 반영한다`
  ```
  프로토콜 이력, 입력란 동사 표, 캐릭터 필드와 원본 플래그 대응, 전 서버
  공지 종류, 채널 표에 결혼·이혼·사랑말을 더한다. 결혼 상태가 없다고 적은
  착용·봐 서술을 현재 동작으로 고치고 용어집에 결혼 용어를 넣는다.

  Refs #37
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 셋 중 마지막 병합이라 번호·`events.ts`·공유 자리가 모두 움직인다 | 번호는 변수 `N`, 줄 예산은 P-E 판정, 자리는 P-G 기준 텍스트로 정한다. 병합 뒤 P-M 7을 다시 돈다 |
| 이혼 이름 조회 중 상태가 바뀐다 | await 뒤 처음부터 재판정하고, 다른 이름의 조회 결과로는 해제하지 않는다(C10). Story 5 테스트가 네 경합을 고정한다 |
| 배우자 반영이 낡은 체력을 저장한다 | `commitSpouse`가 전투상태를 되쓴다. Story 4 단위 테스트로 고정한다 |
| 한쪽 문서만 저장된 채 서버가 죽는다 | 라이브 불일치면 V4처럼 본인만 해제한다(D6). 원자 저장은 이 토픽 범위가 아니다 |
| 되돌린 빌드가 `spouseName`을 거부한다 | PR 본문과 `docs/specs/persistence.md`에 `$unset` 순서를 적는다 |

## Goal Coverage

| 스펙 목표 | Story |
|---|---|
| G1 기혼 저장 필드·원장 | 1·2·4·6 |
| G2 결혼 | 2·3·4·6 |
| G3 이혼 | 2·3·5·6 |
| G4 사랑말·채널 | 2·3·5·7 |
| G5 착용 게이트·봐 | 3·6·7 |
| G6 입력란·표시 | 7 |
