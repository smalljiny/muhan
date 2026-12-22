# Implementation Plan: offline-memo-notes

## Overview

이슈 #346 갈래 E — `메모`(원본 `memo`, `legacy/muhan/src/command12.c:84-149`)와 받는 사람의 다음 접속 때 한 번 보여 주고 지우는 전달(원본 `init_ply` R3, `player.c:243-248`)을 옮긴다. 먼저 와이어 계약(명령 `memo:write`, 이벤트 `memo:written`·`memo:delivered`, `PROTOCOL_VERSION` 올림)과 클라이언트 분류·표시를 깔고, 서버 쪽을 저장소(`memos` 컬렉션) → 쓰기 판정 → 명령 핸들러·등록 → 접속 전달 사슬(메모 → 편지 알림) → 부팅·실소켓 통합 순서로 붙인 뒤, 입력란 해석과 기준 문서를 마무리한다. 캐릭터 저장 스키마와 `mails`는 바꾸지 않고, 접속 실패 기록(`log_fl`)·실시간 알림·색은 옮기지 않는다(스펙 §5).

## Spec Reference
> Based on: `docs/topics/offline-memo-notes/spec.md` (develop 51138a3c, 줄 번호 실측 기준 00aafe65 — 그 사이 커밋은 토픽 문서뿐이라 코드 줄 번호가 같다)

## Prerequisites

모든 Story의 완료 기준이 아래 항목을 이름(P-…)으로 참조한다. 명령은 저장소 루트에서 zsh로 실행한다.

### P-0 기준점과 검사 시점

```bash
git fetch origin develop
MB="$(git merge-base origin/develop HEAD)"
added() { git diff "$MB" -- "$@" | grep -E '^\+' | grep -vE '^\+\+\+ ' ; }
```

- 검사는 Story 커밋 직전에 실행한다. 새 파일은 먼저 `git add -N <새 파일>`(intent-to-add)로 알려 `git diff "$MB"`에 나오게 한다. 커밋 뒤에 다시 실행해도 결과가 같아야 한다.
- `added <경로…>`는 merge-base 대비 **추가된 줄만** 출력한다. grep 검사는 모두 `added … | grep -E '<패턴>'` 형태이고, "일치 없어야 함" 검사의 기대값은 **출력 0, exit 1**이다. 경로는 모두 리터럴이라 zsh glob이 끼지 않는다.

### P-T 테스트 실행 형식과 멈춤 규칙

- 단일 파일: `pnpm --filter <shared|server|client> exec vitest run <패키지 기준 경로>`. 전체: `pnpm -r type-check`·`pnpm -r lint`·`pnpm -r test`.
- **멈춤 규칙(P-S)**: P-A 허용 목록 밖의 기존 테스트 파일이 실패하면 그 테스트를 고치지 않는다. 작업을 멈추고 실패한 파일·테스트 이름·메시지·원인 추정을 보고한다. 줄 수 상한(P-L) 초과, 기대 삭제 수(P-A) 불일치, 동결 검사(P-F) 실패도 같은 방식으로 멈추고 보고한다.

### P-L 줄 수 기준값 B와 상한

B는 `git show "$MB:<경로>" | wc -l`로 측정한다. 아래 표의 B는 스펙 §3.9 값이고 develop 51138a3c에서 실제 파일을 읽어 모두 같음을 확인했다. 상한은 **B + N**이다(N은 스펙 표 그대로). develop 병합(P-D)으로 merge-base가 바뀌면 B를 다시 재고 상한을 새 B + N으로 다시 계산해 Story 보고서에 적는다. 상한 검사는 `wc -l < <경로>`가 상한 이하인지 본다.

| 파일 | B (확인) | N | 상한 | Story |
|---|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 755 | 3 | 758 | S1 |
| `packages/shared/src/protocol/events.ts` | 765 | 4 | 769 | S1 |
| `packages/shared/src/protocol/index.ts` | 388 | 14 | 402 | S1 |
| `packages/shared/src/protocol/version.ts` | 81 | 3 | 84 (정확히 84) | S1 |
| `packages/client/src/components/combatLogFilter.ts` | 193 | 3 | 196 | S1 |
| `packages/client/src/transport/errorLifetime.ts` | 276 | 3 | 279 | S1 |
| `packages/client/src/components/combatLogFilter.test.ts` | 645 | 12 | 657 | S1 |
| `packages/client/src/transport/errorLifetime.test.ts` | 243 | 2 | 245 | S1 |
| `packages/client/src/components/describeEvent.ts` | 730 | 3 | 733 | S2 |
| `packages/client/src/components/describeMailEvent.ts` | 55 | 0 | 55 (정확히 55) | S2 |
| `packages/client/src/components/EventLog.tsx` | 102 | 1 | 103 | S2 |
| `packages/server/src/ws/router.ts` | 538 | 8 | 546 | S5 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 138 | 3 | 141 | S5 |
| `packages/server/src/ws/liveWorldWiringBundle.ts` | 176 | 7 | 183 | S5 |
| `packages/server/src/ws/liveWorldWiring.ts` | 572 | 3 | 575 | S5 |
| `packages/server/src/ws/mailNoticeWiring.ts` | 59 | — | 84 (스펙 "< 85") | S6 |
| `packages/server/src/index.ts` | 306 | 5 | 311 | S7 |
| `packages/server/src/ws/mongoSocketHarness.testutil.ts` | 285 | 8 | 293 | S7 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 167 | 2 | 169 | S8 |

새 파일 상한은 스펙 §3.1(`memoCommands.ts` < 100, `memoEvents.ts` < 60, `memoRepository.ts` < 140, `memoStore.ts` < 60, `memoService.ts` < 120, `memoDeps.ts` < 60, `handlers/memo.ts` < 130, `memoNoticeWiring.ts` < 90, `interpretMemoCommand.ts` < 90, `describeMemoEvent.ts` < 50)이고, 새 테스트 파일은 400줄 미만이다. `mailNoticeWiring.test.ts`(B 276)는 블록을 더한 뒤 450줄 미만으로 둔다.

### P-A 추가 전용 검사 — 기존 파일 수정 허용 목록과 기대 삭제 수

토픽 전체에서 수정할 수 있는 기존 파일은 아래뿐이다. 계획 진행 표시 때문에 바뀌는 토픽 계획 파일을 함께 넣는다.

```bash
ALLOW_RE='^(docs/topics/offline-memo-notes/implementation-plan\.md|packages/shared/src/protocol/(commands|events|index|version|version\.test|index\.test)\.ts|packages/client/src/components/(combatLogFilter|combatLogFilter\.test|streamChannel\.test|describeEvent|describeMailEvent)\.ts|packages/client/src/components/EventLog\.tsx|packages/client/src/transport/(errorLifetime|errorLifetime\.test)\.ts|packages/client/src/commandLine/interpretCommandLine\.ts|packages/server/src/index\.ts|packages/server/src/ws/(router|commandRegistryDeps|liveWorldWiringBundle|liveWorldWiring|mailNoticeWiring|mailNoticeWiring\.test|roomChannelPortAssembly|mongoSocketHarness\.testutil)\.ts|docs/specs/(growth-personal-commands|transport-protocol|command-line-verbs|save-policy|persistence|mail)\.md)$'
git diff --name-only --diff-filter=M "$MB" | grep -vE "$ALLOW_RE"     # 기대: 출력 0, exit 1
git diff --name-only --diff-filter=DR "$MB"                           # 기대: 출력 0
```

기대 삭제 수는 `git diff --numstat "$MB" -- <경로>`의 둘째 열(삭제)이다. 삭제 0인 파일은 한 번에 `git diff --numstat "$MB" -- <경로…> | awk '$2 != 0'`가 **출력 0**인지 본다.

| 파일 | 기대 삭제 | 사유 |
|---|---|---|
| `packages/shared/src/protocol/version.ts` | 1 | `PROTOCOL_VERSION` 값 줄 |
| `packages/shared/src/protocol/version.test.ts` | 2 | 테스트 이름 줄(`:5`)과 값 단언 줄(`:6`). 계획 정정(2026-12-22, hub 지시): 처음에는 단언 줄 1로 적었으나 이름에도 번호가 있어 2로 고쳤다. 이름 줄 수정은 Story 2 커밋에 싣는다 |
| `packages/shared/src/protocol/index.test.ts` | 1 | 값 단언 줄(`:97`) |
| `packages/client/src/components/describeMailEvent.ts` | 1 | `:24` `function` → `export function` |
| `packages/server/src/ws/mailNoticeWiring.ts` | 3 (상한 6) | `:15` JSDoc 참조 보존 문장, `:19` 조기 반환 조건, `:53` 알림 호출. 3을 넘으면 넘는 줄마다 사유를 Story 보고서에 적고, 6을 넘으면 P-S로 멈춘다 |
| `packages/server/src/ws/roomChannelPortAssembly.ts` | 3 | 계획 정정(2026-12-22, hub 승인): `createSendToCharacter`의 반환 타입 줄과 조기 반환 두 줄. 바인딩·소켓이 없으면 false, 소켓에 넘겼으면 true를 돌려준다(기존 호출부는 값을 쓰지 않아 동작이 같다). 이 토픽의 변경은 이 함수에만 둔다 |
| `docs/specs/growth-personal-commands.md` | 1 | §후속 자리 `:343` 메모 행 |
| `docs/specs/transport-protocol.md` | 2 | `:31` `PROTOCOL_VERSION = <값>`, 기존 "직전 bump" 행의 맨 앞 단어 |
| `docs/specs/command-line-verbs.md` | 1 | `:143` #346 남는 passthrough 행에서 `memo`(메모) 제거 |
| `docs/specs/persistence.md` | 1 | `:194` 부팅 순서 문장에 `MemoRepository` 추가 |
| 그 밖의 허용 목록 파일 전부 | 0 | 추가 전용 |
| (조건부) `packages/client/src/components/streamChannel.test.ts` | 0 | `chat-channel-stream-filter`가 이 토픽보다 먼저 병합된 경우에만 바뀐다. 새 이벤트마다 `'<type>': 'game',` 1행씩, 2행 추가 |

### P-F 동결 검사

```bash
git diff --exit-code "$MB" -- \
  packages/server/src/ws/plugin.ts packages/server/src/ws/fsm/sessionFsm.ts \
  packages/server/src/ws/worldNoticeWiring.ts \
  packages/server/src/repo/mailRepository.ts packages/server/src/mail/mailService.ts \
  packages/server/src/mail/mailStore.ts packages/server/src/ws/handlers/mail.ts \
  packages/server/src/ws/mailDeps.ts packages/server/src/bank/bankLane.ts \
  packages/shared/src/schema/character.ts packages/shared/src/protocol/chatText.ts \
  packages/shared/src/naming/legacyByteWidth.ts \
  packages/client/src/transport/wsClient.ts packages/client/src/commandLine/composer.ts \
  packages/client/src/commandLine/useComposer.ts packages/client/src/App.tsx \
  packages/client/src/commandLine/oracleVerbTable.ts \
  packages/client/src/commandLine/interpretMailCommand.ts \
  packages/client/src/components/streamChannel.ts \
  legacy/muhan data/world packages/port
```

기대: **출력 0, exit 0**. `sessionFsm.ts`의 실제 경로는 `ws/fsm/sessionFsm.ts`다. `streamChannel.ts`는 #62가 만들 소스이며 이 토픽은 그 테스트 표만 고친다.

### P-W 공백·포맷

- 기존 파일에 prettier를 파일 전체로 적용하지 않는다. 바꾼 줄만 포맷한다(새 파일은 전체 포맷해도 된다).
- 검사: `git diff --stat "$MB" | tail -1`과 `git diff -w --stat "$MB" | tail -1`의 출력이 같다.
- `added <이 Story의 새·수정 소스 경로…> | grep -E 'console\.'` — 출력 0, exit 1.

### P-V 프로토콜 번호와 재번호

- `<V>` = `git show origin/develop:packages/shared/src/protocol/version.ts`의 `PROTOCOL_VERSION` 값 + 1(계획 작성 시점 64 → **65**). S1에서 정하고, 완료 기준의 `<V>`는 그 숫자로 바꿔 실행한다.
- 숫자는 `version.ts`(값·이력 주석)·`version.test.ts`·`index.test.ts`·`docs/specs/transport-protocol.md`에만 둔다. 새 테스트 파일·커밋 메시지에 번호를 쓰지 않는다.
- `version.ts` 이력 주석은 기존 마지막 항목(64) 뒤, `*/` 앞에 ` *` 빈 줄 1 + 항목 2줄을 더한다: `<V> — offline-memo-notes: 메모 명령 memo:write와 이벤트 memo:written·memo:delivered. 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(<V-1>) + 1이며, 앞서면 develop + 1로 다시 매긴다(D12).`
- **재번호**(P-D에서 develop의 값이 `<V>` 이상이 된 경우): 새 `<V>` = develop 값 + 1. ① `version.ts` 값과 이 토픽 이력 항목의 번호·"develop 값(…)"을 고치고, 이력 항목은 develop의 마지막 항목 뒤에 둔다. ② `version.test.ts`의 테스트 이름과 단언, `index.test.ts` 단언. ③ `transport-protocol.md` `:31` 값. ④ `transport-protocol.md` 상단 bump 행: develop이 가져온 "직전 bump" 행은 **맨 앞 단어 "직전"만 "그 전"으로** 바꾸고(나머지 글자 그대로), 이 토픽의 "직전 bump(<V-1> → <V>, 프로토콜 v<V>)" 행을 그 위에 새로 둔다. 기존 행을 덮어쓰지 않는다. S9 전이면 ③④는 S9에서 한다. ⑤ (계획 정정) 같은 문서 아래쪽 "지금까지의 변경 이력" 목록의 이 토픽 줄(`<V-1>→<V>`)도 고치고 develop의 마지막 줄 뒤에 둔다.

### P-B bump 행 세 줄 검사 (S9 이후, 재번호 뒤마다)

```bash
grep -nE '^- (직전|그 전) bump' docs/specs/transport-protocol.md | head -3
grep -cE '^- 직전 bump' docs/specs/transport-protocol.md
grep -nE 'PROTOCOL_VERSION = [0-9]+' docs/specs/transport-protocol.md
```

기대: 첫 명령의 세 줄이 차례로 `- 직전 bump(<V-1> → <V>, 프로토콜 v<V>)는 #346 \`메모\`…`, `- 그 전 bump(<V-2> → <V-1>, …`, `- 그 전 bump(<V-3> → <V-2>, …`다(번호가 1씩 이어진다). 둘째 명령 출력 `1`. 셋째 명령의 값이 `<V>`.

### P-D develop 병합 절차 (Story 경계에서만)

1. 시점: Story 커밋 뒤, 작업 트리에 계획 진행 표시 외 변경이 없을 때만 한다. Story 진행 도중(기준선 기록 뒤, 커밋 전)에는 하지 않는다. **S9 시작 전에는 반드시 한다**. 그 밖의 경계에서는 `git fetch origin develop` 결과 병행 토픽(`title-description-commands`·`chat-channel-stream-filter`) PR이 develop에 병합됐으면 한다.
2. `git merge --no-ff --no-commit origin/develop`.
3. 충돌 해결:
   - `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`: P-V 재번호.
   - `commands.ts`·`events.ts`·`index.ts`·`router.ts`·`commandRegistryDeps.ts`·`interpretCommandLine.ts`·`describeEvent.ts`·`combatLogFilter(.test).ts`·`errorLifetime(.test).ts`: 이 토픽 줄은 명명·기억(renameRemember) 항목 바로 뒤, 병행 D 줄은 직업전환(classChange) 항목 바로 뒤 — 양쪽을 모두 남긴다.
   - `command-line-verbs.md:143`: 양쪽이 뺀 handler를 모두 뺀 한 행으로 합친다. `growth-personal-commands.md` §후속 자리: D 행·메모 행을 각자 쪽 값으로 둔다.
4. `chat-channel-stream-filter`가 develop에 들어와 `packages/client/src/components/streamChannel.test.ts`가 있고 S1이 끝난 상태면, 그 파일 `EXPECTED`에 `'memo:written': 'game',`·`'memo:delivered': 'game',` 2행을 `mail:` 묶음 끝 바로 뒤(그 묶음이 없으면 표 끝)에 더한다. 기존 행은 바꾸지 않는다(삭제 0). 두 이벤트는 개인 통지라 채팅 채널이 아니다(스펙 §3.10).
5. `pnpm -r type-check`·`pnpm -r lint`·`pnpm -r test`. 허용 목록 밖 기존 테스트가 깨지면 P-S로 멈춘다.
6. `git commit --no-edit`(git 기본 병합 메시지).
7. `MB`를 다시 구하고(P-0), P-L의 B를 다시 재 새 상한을 Story 보고서에 적은 뒤 P-A·P-F·P-W(S9 이후면 P-B)를 다시 돌린다.

## Story List

### [x] Story 1: 메모 와이어 계약·프로토콜 번호·클라이언트 이벤트 분류
- **Type**: tdd
- **Goal**: `memo:write`·`memo:written`·`memo:delivered` 스키마와 상한·원문 문구를 새 파일 두 개에 두고 union에 등록하며, `PROTOCOL_VERSION`을 `<V>`로 올리고, 클라이언트 전수 분류표 두 개에 새 이벤트를 분류한다(G4, D2·D5·D12·D13).
- **Tasks**:
  - [x] T1.1 — Create protocol/memoCommands.ts with limits, MEMO_TEXT, schemas
    - 상수: `MEMO_LINE_MAX_BYTES = 80`, `MEMO_INBOX_MAX = 20`, `MEMO_READ_LIMIT = 40`, `MEMO_RECIPIENT_MAX = CHAT_TARGET_MAX`(64, `mailCommands.ts` 선례).
    - `MEMO_TEXT`(원문 문구 단일 출처, 항목마다 원본 줄 주석 — 원본은 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command12.c`로 대조): `usage` "누구에게 어떤 메모를 남기시려고요?"(W1 :96-99), `noSuchUser` "그런 사용자는 없습니다."(W3 :102-107), `tooLong` "메모의 내용이 너무 깁니다."(W4 :110-114), `emptyBody` "무슨 말을 남기시려고요?"(W7 :129-133), `written` "메모를 남겼습니다."(W10 :147), `header` " 에 [{sender}] 님이 남기신 메모 : "(W8 :135-141, 끝 공백 포함), `bodyPrefix` ">>>>> "(W9 :142-145), 포트 문구 `inboxFull` "그 사람에게 남긴 메모가 너무 많습니다.", `busy` "메모를 남기고 있습니다. 잠시 후 다시 하세요.", `internal` "메모를 처리할 수 없습니다".
    - `memoRecipientSchema`(1~64자, `containsForbiddenNameChars`면 거부), `memoTextSchema`(문자열, `.max(80, {abort: true})` 뒤 `legacyByteWidth ≤ 80` refine, `containsForbiddenChatChars`면 거부, 빈 문자열 허용), `memoWriteCommandSchema = z.strictObject({type: z.literal('memo:write'), recipient, text, id?})`(`id`는 `mailCommands.ts`의 상관 키 정의와 같게).
    - `memoExceedsLimit(recipient, text)` — `legacyByteWidth(recipient) + 1 + legacyByteWidth(text) > MEMO_LINE_MAX_BYTES`.
  - [x] T1.2 — Create protocol/memoEvents.ts with view and two event schemas
    - `memoViewSchema = z.strictObject({sender: 1~64자(금지 문자 검사 없음), sentAt: z.int().min(0), text: memoTextSchema})`, `memoWrittenEventSchema{type:'memo:written'}`, `memoDeliveredEventSchema{type:'memo:delivered', memos: z.array(memoViewSchema).min(1).max(MEMO_READ_LIMIT)}`. 상관 키 없음.
  - [x] T1.3 — Register memo variants in commands.ts, events.ts and index.ts
    - `commands.ts`: import 1줄을 `:28` 뒤, union에 주석 1줄 + `memoWriteCommandSchema` 1줄을 `:570`(`itemRememberCommandSchema`) 뒤. 합계 +3.
    - `events.ts`: `import * as memoEvents from './memoEvents.js'`를 `:59` 뒤, union에 주석 1줄 + 두 스키마 2줄을 `:640` 뒤. 합계 +4.
    - `protocol/index.ts`: `:260`(renameRememberEvents export 끝) 뒤에 export 블록. +14줄 이하가 되도록 소비자가 쓰는 이름만 낸다(상수 넷·`MEMO_TEXT`·`memoTextSchema`·`memoWriteCommandSchema`·`memoExceedsLimit`·`memoViewSchema`·`type MemoView`).
  - [x] T1.4 — Bump PROTOCOL_VERSION to develop value plus one
    - P-V대로 `<V>`를 정해 `version.ts`(값 + 이력 3줄)·`version.test.ts`·`index.test.ts`를 고친다.
  - [x] T1.5 — Classify memo events in combatLogFilter and errorLifetime tables
    - `combatLogFilter.ts` `:158` 뒤: 주석 1줄 + `'memo:written': false`·`'memo:delivered': false`. `errorLifetime.ts` `:86` 뒤: 주석 1줄 + `'memo:written': true`·`'memo:delivered': false`(`mail:waiting` 선례).
    - `combatLogFilter.test.ts`: `EXPECTED` `:126` 뒤 +3(주석 포함), `FIXTURES` `:571` 뒤 +9 이하(두 이벤트의 와이어 유효 픽스처). `errorLifetime.test.ts`: `CLEARING_TYPES` `:59` 뒤 `'memo:written'`, `NON_CLEARING_TYPES` `:165` 뒤 `'memo:delivered'`.
    - 조건부: 이 Story 시작 때 브랜치에 `packages/client/src/components/streamChannel.test.ts`가 있으면 P-D 4단계의 2행을 더한다.
  - [x] T1.6 — Add schema tests and a property test for the W4 truncation invariant
    - `memoCommands.test.ts`·`memoCommands.property.test.ts`·`memoEvents.test.ts`(스펙 §3.8 행 그대로). 새 테스트는 `PROTOCOL_VERSION`을 단언하지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/memoCommands.test.ts src/protocol/memoCommands.property.test.ts src/protocol/memoEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과. 포함 케이스: strict·여분 키 거부, `recipient` 0자 거부·1자·64자 통과·65자 거부, 이름 금지 문자 거부, `text` 빈 문자열·80바이트(한글 40자) 통과·81바이트 거부, 본문 금지 문자 거부·ZWJ 허용, `MEMO_TEXT` 각 값이 위 원문과 정확히 같음(끝 공백 포함), `memoExceedsLimit('철', <77바이트>)` 거짓·`memoExceedsLimit('철', <78바이트>)` 참; property — 비어 있지 않은 임의 이름과 임의 본문에서 `memoExceedsLimit(r, truncateLegacyBytes(t, 80)) === memoExceedsLimit(r, t)`; `memo:delivered` 0건·41건 거부, 1건·40건 통과, `sender` 금지 문자 허용·65자 거부, `text` 빈 문자열 허용; `PROTOCOL_VERSION === <V>`.
  - [x] `pnpm --filter client exec vitest run src/components/combatLogFilter.test.ts src/transport/errorLifetime.test.ts` 통과(조건부 파일이 있으면 `src/components/streamChannel.test.ts`도).
  - [x] `pnpm -r type-check`·`pnpm -r lint`·`pnpm -r test` 통과(P-S 적용).
  - [x] `added packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts | grep -E "'memo:"` — 출력 0, exit 1(variant 리터럴은 새 파일에만 있다).
  - [x] `added packages/shared/src/protocol/memoCommands.test.ts packages/shared/src/protocol/memoCommands.property.test.ts packages/shared/src/protocol/memoEvents.test.ts | grep -E 'PROTOCOL_VERSION'` — 출력 0, exit 1.
  - [x] P-L: `commands.ts` ≤ 758, `events.ts` ≤ 769, `protocol/index.ts` ≤ 402, `version.ts` = 84, `combatLogFilter.ts` ≤ 196, `errorLifetime.ts` ≤ 279, `combatLogFilter.test.ts` ≤ 657, `errorLifetime.test.ts` ≤ 245, `memoCommands.ts` < 100, `memoEvents.ts` < 60.
  - [x] P-A: `ALLOW_RE` 검사 출력 0·exit 1, DR 검사 출력 0, `git diff --numstat "$MB" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/client/src/components/combatLogFilter.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.test.ts packages/client/src/transport/errorLifetime.test.ts packages/client/src/components/streamChannel.test.ts | awk '$2 != 0'` 출력 0, `version.ts`·`index.test.ts`의 삭제 열이 각각 1, `version.test.ts`의 삭제 열이 2(계획 정정 — Story 2 커밋부터. Story 1 커밋 시점에는 1).
  - [x] P-F 출력 0·exit 0, P-W 두 출력 일치·`console.` 추가 없음.
- **Done**: 2b64e74f9d45b424a2e46a57617f814859f2632a
- **Commit**: `feat(shared): 메모 와이어 계약과 클라이언트 이벤트 분류를 더한다`
  ```
  memo:write 명령과 memo:written·memo:delivered 이벤트를 별도 파일에 두고
  본문 80바이트·받는 사람 20건·읽기 40건 상한과 원문 문구를 한곳에 모은다.
  판별 union variant 추가로 프로토콜 번호를 올리고, 클라이언트 전투 로그·
  오류 해제 분류표에 두 이벤트를 넣는다.

  Refs #346
  Refs #206
  ```

### [x] Story 2: 메모 이벤트 표시
- **Type**: tdd
- **Goal**: `memo:written`을 원문 한 줄로, `memo:delivered`를 원본 파일 형식(서울 시각 `ctime` 머리줄 + `>>>>> ` 본문줄)으로 그리고 줄바꿈을 보존한다(G4, D11).
- **Tasks**:
  - [x] T2.1 — Export formatCtime from describeMailEvent.ts
    - `:24` `function formatCtime` → `export function formatCtime` 한 줄만 바꾼다(복제하지 않는다).
  - [x] T2.2 — Create describeMemoEvent.ts for written and delivered events
    - `memo:written` → `MEMO_TEXT.written`. `memo:delivered` → 메모마다 `${formatCtime(sentAt)}${header}` / `${MEMO_TEXT.bodyPrefix}${text}` 두 줄, 메모 사이 줄바꿈 하나(빈 줄 없음). 그 밖 → `undefined`.
    - `header`는 `MEMO_TEXT.header`의 `{sender}`를 바꾼 값이다. 치환은 함수 인자(`replace('{sender}', () => sender)`)로 해 보낸 사람 이름 안의 `$&`·`$1` 같은 치환 패턴이 해석되지 않게 한다.
    - 색(ANSI 노란색)을 넣지 않는다(D11).
  - [x] T2.3 — Delegate from describeEvent.ts and preserve newlines in EventLog
    - `describeEvent.ts`: import 1줄을 `:163` 뒤, 위임 2줄을 `:264`(renameRemember) 뒤. `EventLog.tsx`: `MULTILINE_EVENT_TYPES`의 `'mail:letters'`(`:49`) 뒤에 `'memo:delivered'`.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/describeMemoEvent.test.ts src/components/describeMailEvent.test.ts` 통과. `describeMemoEvent.test.ts` 포함 케이스: `memo:written` → "메모를 남겼습니다.", 1건 → `"<ctime> 에 [철수] 님이 남기신 메모 : \n>>>>> 안녕"`(머리줄 끝 공백 포함, 정확 비교), 2건 → 네 줄이 `\n` 하나로 이어지고 빈 줄 없음, 빈 본문 → 본문줄 `">>>>> "`, 보낸 사람 이름에 `$&`가 있어도 그대로 나옴, `sentAt` 0 → 머리줄이 `Thu Jan  1 09:00:00 1970`로 시작(서울 시각), 다른 이벤트 → `undefined`.
  - [x] `pnpm --filter client test`·`pnpm -r type-check`·`pnpm -r lint` 통과(P-S 적용).
  - [x] `added packages/client/src/components/describeMemoEvent.ts | grep -E '(\\x1b|\\u001b|yellow|YELLOW)'` — 출력 0, exit 1.
  - [x] `added packages/client/src/components/EventLog.tsx | grep -cE "'memo:delivered'"` 출력 1(T2.3 여러 줄 보존). `describeEvent`를 거친 `memo:written`·`memo:delivered` 위임 결과(문구·줄바꿈 유지)를 describeEvent 경유 테스트 1건 이상으로 확인한다.
  - [x] P-L: `describeEvent.ts` ≤ 733, `describeMailEvent.ts` = 55, `EventLog.tsx` ≤ 103, `describeMemoEvent.ts` < 50.
  - [x] P-A: `ALLOW_RE` 검사 출력 0·exit 1, DR 검사 출력 0, `git diff --numstat "$MB" -- packages/client/src/components/describeEvent.ts packages/client/src/components/EventLog.tsx | awk '$2 != 0'` 출력 0, `describeMailEvent.ts` 삭제 열 1.
  - [x] P-F 출력 0·exit 0, P-W 두 출력 일치·`console.` 추가 없음.
- **Done**: 90bf28838d9296a49c1d2b96194860095ffb8b7a
- **Commit**: `feat(client): 메모 결과와 접속 전달을 원본 파일 형식으로 그린다`
  ```
  memo:written은 원문 한 줄로, memo:delivered는 메모마다 서울 시각 ctime
  머리줄과 ">>>>> " 본문줄로 그리고 이벤트 로그에서 줄바꿈을 보존한다.
  ctime 조립은 우편 표시의 함수를 내보내 함께 쓴다. 원본 노란색은 옮기지
  않는다.

  프로토콜 버전 테스트의 이름을 단언 값과 맞춘다.

  Refs #346
  Refs #206
  ```

### [x] Story 3: 메모 저장소와 저장소 묶음
- **Type**: tdd
- **Goal**: 메모 한 건 = `memos` 문서 하나를 즉시 await로 쓰고 받는 사람별로 세고·남긴 순으로 읽고·보낸 `_id`만 지우는 저장소와, 이를 이름 조회와 묶는 `MemoStore`를 만든다(G3, D3·D4·D14).
- **Tasks**:
  - [x] T3.1 — Create repo/memoRepository.ts following MailRepository conventions
    - 경계 스키마 `memoDocSchema`(서버 전용, strict): `_id` 1자 이상, `schemaVersion: 1`, `recipientId`·`senderId` 1자 이상, `senderName` 1~`CHARACTER_NAME_MAX`자, `sentAt: z.date()`, `text` 1~80바이트(`.max(80, {abort: true})` 뒤 `legacyByteWidth` refine). 금지 문자를 검사하지 않는다(#338).
    - `MemoRepository(db, newId = ObjectId hex)`: `init()`(`{recipientId:1, sentAt:1, _id:1}`), `insertMemo(input)`(검증 뒤 `insertOne`), `countForRecipient(recipientId)`, `listForRecipient(recipientId)`(`sort({sentAt:1, _id:1})`, `limit(MEMO_READ_LIMIT)`, 읽을 때도 `memoDocSchema.parse`), `deleteDelivered(recipientId, ids)`(`deleteMany({recipientId, _id: {$in: ids}})`).
    - 필터 값 검증: `recipientId`는 비지 않은 문자열, `ids`는 비지 않은 문자열 배열(1~`MEMO_READ_LIMIT`개). 검증 실패는 throw다.
  - [x] T3.2 — Create memo/memoStore.ts with MemoStore and createMemoStore
    - `MemoStore`: `findActiveByName`·`insertMemo`·`countForRecipient`·`listForRecipient`·`deleteDelivered`. `createMemoStore(memos, characters)`는 인자를 그대로 넘긴다(`mailStore.ts` 선례, import는 타입만).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/repo/memoRepository.test.ts src/memo/memoStore.test.ts` 통과. `memoRepository.test.ts`(실 Mongo, `mongoTestDb.testutil.ts`) 포함 케이스: `init` 뒤 인덱스 키가 `{recipientId:1, sentAt:1, _id:1}`, `insertMemo`가 81바이트·빈 본문·여분 키·41자 `senderName`을 throw로 거부하고 금지 문자 본문은 통과, 같은 받는 사람의 메모가 `sentAt`·`_id` 오름차순이고 45건 중 40건만 읽힘, `countForRecipient` 값, `deleteDelivered`가 목록의 `_id`만 지우고 다른 받는 사람 앞 문서는 같은 `_id` 목록을 줘도 남음, `recipientId`에 `{ $ne: '' }` 객체·빈 문자열을 주면 throw하고 컬렉션 불변, `ids` 빈 배열·41개 throw. `memoStore.test.ts`: 다섯 메서드가 인자를 그대로 넘기고 결과를 그대로 돌려줌.
  - [x] `pnpm --filter server test`·`pnpm -r type-check`·`pnpm -r lint` 통과(P-S 적용).
  - [x] `added packages/server/src/repo/memoRepository.ts packages/server/src/memo/memoStore.ts | grep -E '(markDirty|saveNow|markCharacterDirty|DirtyTracker|SaveEngine)'` — 출력 0, exit 1.
  - [x] 이 Story는 기존 파일을 바꾸지 않는다: 커밋 직전 `git diff --name-only --diff-filter=M HEAD -- packages docs/specs` 출력 0.
  - [x] P-L: `memoRepository.ts` < 140, `memoStore.ts` < 60.
  - [x] P-A `ALLOW_RE`·DR 검사, P-F 출력 0·exit 0, P-W 두 출력 일치·`console.` 추가 없음.
- **Done**: d0039f81528601cdc5ba8d327cfed5a89ca21324
- **Commit**: `feat(server): 메모 컬렉션 저장소와 이름 조회 묶음을 더한다`
  ```
  메모 한 건을 memos 문서 하나로 즉시 쓰고, 받는 사람별 개수·남긴 순
  읽기(최대 40건)·보낸 _id만 지우기를 둔다. 저장 스키마는 구조·길이만 보고
  필터에는 검증한 서버 값만 넣는다. 저장소 묶음은 캐릭터 이름 조회를 함께
  싣는다.

  Refs #346
  Refs #206
  ```

### [x] Story 4: 메모 쓰기 판정과 송출 정규화
- **Type**: tdd
- **Goal**: 원본 판정 순서 W3 → W4 → W7 → 포트 상한 → 삽입 → W10을 흐름 함수 `writeMemo`로, 저장값 송출 정규화를 `toMemoView`로 만든다(G1·G3, D2·D4·D5·D6·D10).
- **Tasks**:
  - [x] T4.1 — Create memo/memoService.ts with writeMemo in the original order
    - `writeMemo(store, actor: {id, name}, input: {recipient, text}, now: Date)` → `{kind: 'rejected', message}` | `{kind: 'written'}`. 순서: `findActiveByName(recipient)` null → `MEMO_TEXT.noSuchUser` → `memoExceedsLimit(recipient, text)` → `tooLong` → `body = normalizeChatText(text)` 빈 문자열 → `emptyBody` → `countForRecipient(found._id) >= MEMO_INBOX_MAX` → `inboxFull` → `insertMemo({recipientId: found._id, senderId: actor.id, senderName: actor.name, sentAt: now, text: body})` → `written`.
    - 저장소 오류는 잡지 않고 그대로 던진다(핸들러가 처리). 받는 사람의 접속 여부를 보지 않는다(D8).
  - [x] T4.2 — Add toMemoView normalizing stored memos for the wire
    - `{sender: senderName을 64자 안으로(코드 포인트 단위), sentAt: sentAt.getTime(), text: truncateLegacyBytes(normalizeChatText(text), 80)}`. 정규화 뒤 빈 본문도 그대로 돌려준다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/memo/memoService.test.ts src/memo/memoService.property.test.ts` 통과. `memoService.test.ts`는 원본 줄 번호 대조 표 형식(W3 :102-107·W4 :110-114·W7 :129-133·W10 :147)이고 포함 케이스: 없는 사람 + 긴 본문 → "그런 사용자는 없습니다.", 있는 사람 + 공백 80바이트 본문 → "메모의 내용이 너무 깁니다."(W4가 W7보다 먼저), 있는 사람 + 공백만(짧게) → "무슨 말을 남기시려고요?", 19건이면 삽입·20건이면 "그 사람에게 남긴 메모가 너무 많습니다.", 자기 자신에게 남기기 성공, 거부 경로마다 `insertMemo` 0회·`countForRecipient`는 W7 통과 뒤에만 호출, 저장 본문이 정규화 값(앞뒤 공백·제어문자 정리), 저장소 reject가 그대로 전파, `toMemoView`가 금지 문자를 지우고 80바이트로 자르며 빈 결과도 돌려줌. property — 임의 입력에서 거부면 삽입 0회, 성공이면 저장 본문에 금지 문자 없음·`legacyByteWidth ≤ 80`·`normalizeChatText(body) === body`.
  - [x] `pnpm --filter server test`·`pnpm -r type-check`·`pnpm -r lint` 통과(P-S 적용).
  - [x] `added packages/server/src/memo/memoService.ts | grep -E '(sendToCharacter|liveRegistry)'` — 출력 0, exit 1(실시간 알림·접속 판정 없음).
  - [x] 이 Story는 기존 파일을 바꾸지 않는다: 커밋 직전 `git diff --name-only --diff-filter=M HEAD -- packages docs/specs` 출력 0.
  - [x] P-L: `memoService.ts` < 120.
  - [x] P-A `ALLOW_RE`·DR 검사, P-F 출력 0·exit 0, P-W 두 출력 일치·`console.` 추가 없음.
- **Done**: 875d6371911181d41bb310d7c6e5c44b2e5e49b5
- **Commit**: `feat(server): 메모 쓰기 판정과 송출 정규화를 더한다`
  ```
  받는 사람 존재 → 길이(이름 + 공백 + 본문 80바이트) → 빈 본문 → 받는
  사람당 20건 상한 → 삽입 순서로 원문 문구를 돌려준다. 거부면 쓰기가 없고
  본문은 채팅 정규화 값으로 저장한다. 송출 때 저장값을 다시 정규화한다.

  Refs #346
  Refs #206
  ```

### [x] Story 5: 메모 명령 핸들러와 등록
- **Type**: tdd
- **Goal**: `memo:write`를 메모 전용 직렬 레인에서 처리하는 핸들러를 만들고, `memoStore?`가 묶음에 있을 때만 등록되도록 주입 경로를 연다(G1, D14·D18, 스펙 §3.3).
- **Tasks**:
  - [x] T5.1 — Create ws/memoDeps.ts with MemoHandlerDeps and a dedicated lane
    - `MemoHandlerDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'sendToCharacter' | 'logger'> & {store: MemoStore, lane: BankLane, nowDate: () => Date}`. `assembleMemoDeps(castDeps, store)` — 저장소가 없으면 `undefined`, 있으면 `createBankLane`으로 새 레인 인스턴스(`onTaskError`는 행위자 id만 로그). 라우터를 import하지 않는다(`mailDeps.ts` 선례).
  - [x] T5.2 — Create ws/handlers/memo.ts implementing createMemoHandler
    - 스펙 §3.3 0~8단계: 라이브 없음 → `error{internal}`; `lane.submit`이 `BankLaneFullError`를 던지면 동기로 `error{rule_rejected, MEMO_TEXT.busy, correlationId: id}`; 정상 투입이면 `undefined` 반환.
    - 레인 차례: 라이브가 없으면 아무것도 하지 않음 → `writeMemo` → 거부면 `sendToCharacter(actor, error{rule_rejected, message, correlationId: id})`, 성공이면 `sendToCharacter(actor, {type: 'memo:written'})`. 저장소 throw·reject는 `logger.error({err, characterId, type: 'memo:write'}, …)`(본문·받는 사람 없음) + `error{internal, MEMO_TEXT.internal, correlationId: id}`.
  - [x] T5.3 — Pass memoStore through the bundle and register memo:write
    - `liveWorldWiringBundle.ts`: `MemoStore` 타입 import 1줄을 `:14` 뒤, JSDoc + `readonly memoStore?: MemoStore`를 `:94`(`boardStore`) 뒤(+7 이하).
    - `liveWorldWiring.ts`: 필드 주석 1줄 + `readonly memoStore?: LiveWorldWiringBundle['memoStore']`를 `:152` 뒤, 패스스루 `memoStore: bundle.memoStore,`를 `:543` 뒤.
    - `commandRegistryDeps.ts`: import 1줄 `:11` 뒤, `CommandDepsWiring` Pick에 `| 'memoStore'`를 `:49` 뒤, 조립 `memo: assembleMemoDeps(wiring.castDeps, wiring.memoStore),`를 `:112`(renameRemember) 뒤.
    - `router.ts`: import 2줄 `:54` 뒤, `GameCommandDeps`에 주석 + `readonly memo?: MemoHandlerDeps`를 `:182` 뒤, 등록 블록(`deps?.memo !== undefined`면 `registry.set('memo:write', createMemoHandler(deps.memo))`)을 renameRemember 등록 블록(`:344-348`) 끝 뒤.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/memoDeps.test.ts src/ws/handlers/memo.test.ts src/ws/router.memo.test.ts` 통과. 포함 케이스: `assembleMemoDeps`가 저장소 없으면 `undefined`, 있으면 `liveRegistry`·`sendToCharacter`·`logger`·`store`가 같은 참조이고 레인 인스턴스가 같은 `castDeps`로 만든 `assembleMailDeps` 결과의 레인과 다름; 핸들러 반환이 `undefined`이고 정착 뒤 `memo:written` 1건; 거부 문구 네 종(없는 사람·길이·빈 본문·상한)이 `rule_rejected`·`correlationId` 반향; 진행 1 + 대기 4가 찬 뒤 여섯 번째 명령은 동기 `busy` 문구; 차례 때 라이브가 빠졌으면 송신 0·저장소 호출 0; 저장소 reject → `error{internal}`이고 `logger.error` 첫 인자에 본문·받는 사람 키 없음; 받는 사람이 접속 중이어도 받는 사람에게 송신 0; 라우터에 묶음이 있으면 `memo:write` 처리, 없으면 `unknown_type`.
  - [x] `pnpm --filter server test`·`pnpm -r type-check`·`pnpm -r lint` 통과(P-S 적용).
  - [x] `added packages/server/src/ws/handlers/memo.ts packages/server/src/ws/memoDeps.ts | grep -E '(markDirty|saveNow|markCharacterDirty)'` — 출력 0, exit 1.
  - [x] P-L: `router.ts` ≤ 546, `commandRegistryDeps.ts` ≤ 141, `liveWorldWiringBundle.ts` ≤ 183, `liveWorldWiring.ts` ≤ 575, `memoDeps.ts` < 60, `handlers/memo.ts` < 130.
  - [x] P-A: `ALLOW_RE`·DR 검사, `git diff --numstat "$MB" -- packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/liveWorldWiring.ts | awk '$2 != 0'` 출력 0.
  - [x] P-F 출력 0·exit 0, P-W 두 출력 일치·`console.` 추가 없음.
- **Done**: 392c1b4d226c23fa98059d6549f3bdf66c4cfce3
- **Commit**: `feat(server): 메모 명령을 전용 직렬 레인 핸들러로 등록한다`
  ```
  memo:write를 캐릭터별 메모 전용 레인에서 판정·삽입하고 결과와 거부를
  정착 시점에 본인에게 보낸다. 레인이 차면 포트 문구로, 저장소 오류는 본문
  없는 로그와 internal 오류로 답한다. 라이브 월드 묶음의 memoStore가 있을
  때만 명령이 등록된다.

  Refs #346
  Refs #206
  ```

### [x] Story 6: 접속 때 메모 전달과 알림 사슬
- **Type**: tdd
- **Goal**: 새 배치마다 받는 사람의 메모를 남긴 순 최대 40건 `memo:delivered` 한 건으로 보낸 뒤 보낸 `_id`만 지우고, 같은 사슬에서 편지 알림을 그 뒤에 돌린다(G2, D7·D15, 스펙 §3.4).
- **Tasks**:
  - [x] T6.1 — Create ws/memoNoticeWiring.ts with a never-rejecting deliverMemos
    - `deliverMemos(deps: {store: Pick<MemoStore, 'listForRecipient' | 'deleteDelivered'>, sendToCharacter, logger}, characterId, isCurrentBatch): Promise<void>` — `async` 함수 본문 전체를 try/catch로 감싸 동기 throw도 reject도 밖으로 내지 않는다.
    - 순서: 조회 → 0건이면 끝 → `isCurrentBatch()` 거짓이면 송신·삭제 없이 끝 → `sendToCharacter(characterId, {type: 'memo:delivered', memos: docs.map(toMemoView)})`(throw면 삭제 없이 끝, false를 돌려주면 소켓이 없어 보내지 못한 것이라 삭제 없이 끝 — 계획 정정) → `deleteDelivered(characterId, docs의 _id)`. 오류는 `safeLogError(logger)`로 `{err, characterId}`만 기록한다.
  - [x] T6.2 — Chain memo delivery before the mail notice in withMailNotice
    - `mailStore`와 `memoStore`가 **모두** 없을 때만 같은 참조를 돌려준다(`:19` 조건 수정, `:15` JSDoc 문장 수정).
    - `memoStore`가 없으면 편지 알림 조회를 지금처럼 `place` 안에서 동기로 부른다 — 기존 테스트의 `order === ['place', 'hasLetters']`가 그대로 통과해야 한다. `notify` 첫머리에 `mailStore`가 없으면 반환하는 가드 1줄을 더한다.
    - `memoStore`가 있으면 `:53` 호출을 `void deliverMemos(…, () => generations.get(characterId) === generation && castDeps.liveRegistry.get(characterId) !== undefined).then(() => notify(characterId, generation))`로 바꾼다. `deliverMemos`가 reject하지 않으므로 메모 단계가 실패해도 편지 단계가 돈다.
    - 머리 JSDoc에 원본 R3 → R4 순서(`player.c:243-253`)와 메모 사슬을 추가 줄로 적는다. `worldNoticeWiring.ts`는 바꾸지 않는다.
    - 계획 정정(2026-12-22, hub 승인): Story 6 리뷰에서 메모 유실이 재현됐다. 조회 중 소켓이 끊기면 link-dead 유예 동안 라이브 엔트리가 남아 `isCurrentBatch`가 참이고, `createSendToCharacter`는 소켓이 없어 조용히 끝나 보내지 못한 메모가 지워졌다. `roomChannelPortAssembly.ts`의 `createSendToCharacter`가 전송 여부를 돌려주게 해 막는다. `plugin.ts`의 `safeSend`는 동결을 유지하므로 소켓 CLOSING·버퍼 상한 초과로 버려지는 창은 남으며, S9에서 `## 메모` 절의 "알려진 한계"로 적는다. 스펙은 고치지 않는다.
  - [x] T6.3 — Add chain tests to mailNoticeWiring.test.ts without touching existing cases
    - 기존 `setup`·케이스는 그대로 두고, 파일 끝에 메모 저장소용 setup 헬퍼와 `describe` 블록을 더한다(삭제 0).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/memoNoticeWiring.test.ts src/ws/mailNoticeWiring.test.ts` 통과. `memoNoticeWiring.test.ts` 포함 케이스: 0건이면 송신·삭제 0; 3건이면 남긴 순 `memo:delivered` 1건 뒤 그 세 `_id`로 `deleteDelivered` 1회; `isCurrentBatch` 거짓이면 송신·삭제 0; 송신 throw → 삭제 0·`logger.error` 1회; 조회 reject·조회 동기 throw·삭제 reject 모두 반환 Promise가 resolve되고 `logger.error` 인자에 본문 없음; `logger.error`가 던져도 resolve. `mailNoticeWiring.test.ts` 추가 블록 포함 케이스: 두 저장소 모두 없으면 같은 참조, `memoStore`만 있어도 감쌈, 메모 조회를 늦게 풀어도 송신 순서가 `memo:delivered` → `mail:waiting`, 메모 조회 reject 뒤에도 `mail:waiting` 1회, rebind면 메모 조회 0회, 조회 중 끊었다 다시 배치되면 새 배치 몫으로 한 번만 전달. 조회 중 소켓이 끊기면(라이브 엔트리는 남음) `deleteDelivered` 0회이고 다음 새 배치가 전달. 송신 함수가 false면 삭제 0·로그 0, `createSendToCharacter`의 반환값(바인딩 없음·소켓 없음 false, 전송 true). 기존 케이스 전부 수정 없이 통과.
  - [x] `pnpm --filter server test`·`pnpm -r type-check`·`pnpm -r lint` 통과(P-S 적용).
  - [x] P-L: `mailNoticeWiring.ts` ≤ 84, `memoNoticeWiring.ts` < 90, `mailNoticeWiring.test.ts` < 450.
  - [x] P-A: `ALLOW_RE`·DR 검사, `git diff --numstat "$MB" -- packages/server/src/ws/mailNoticeWiring.test.ts | awk '$2 != 0'` 출력 0, `mailNoticeWiring.ts` 삭제 열 3(6 이하, 3 초과분은 보고서에 줄별 사유).
  - [x] P-F 출력 0·exit 0(특히 `worldNoticeWiring.ts`·`plugin.ts`·`ws/fsm/sessionFsm.ts`), P-W 두 출력 일치·`console.` 추가 없음.
- **Done**: fef262435ce7298fafa9c1d46d9cc22d46476d50
- **Commit**: `feat(server): 접속 때 메모를 편지 알림보다 먼저 전달하고 지운다`
  ```
  새 배치마다 받는 사람의 메모를 남긴 순 최대 40건 한 이벤트로 보내고 보낸
  _id만 지운다. 끊긴 배치에는 보내지도 지우지도 않고, 소켓이 없어 보내지
  못했으면 송신 함수가 false를 돌려줘 메모를 남긴다. 같은 사슬에서 메모
  전달 뒤 편지 알림을 돌려 원본 접속 순서를 지키고, 메모 단계 실패는
  기록만 하고 편지 알림을 막지 않는다.

  Refs #346
  Refs #206
  ```

### [x] Story 7: 부팅 연결과 실소켓·실 Mongo 통합
- **Type**: tdd
- **Goal**: 부팅이 `MemoRepository`를 만들고 `init()`한 뒤 `memoStore`를 묶음에 싣고, 실소켓·실 Mongo 위에서 쓰기 → 즉시 영속 → 다음 접속 전달 → 삭제를 끝까지 검증한다(G1·G2·G3).
- **Tasks**:
  - [x] T7.1 — Create MemoRepository in index.ts boot and attach memoStore
    - import 2줄(`MemoRepository`·`createMemoStore`), `const memos = new MemoRepository(conn.db)`(`:65` 뒤), `await memos.init()`(`:67` 뒤 — 기존 `Promise.all` 줄은 바꾸지 않는다), 묶음 `memoStore: createMemoStore(memos, characters),`(`:194` 뒤). 합계 +5.
  - [x] T7.2 — Add an optional memo argument to buildMongoSocketApp
    - `MemoStore` 타입 import 1줄, 마지막 인자 `objectTemplates?` 뒤에 `memo?: { readonly store: MemoStore }`(주석 포함 2줄 이하), 묶음에 `...(memo === undefined ? {} : { memoStore: memo.store }),` 1줄. `createMongoRepos`·`MongoRepos`는 바꾸지 않는다 — 통합 테스트가 `new MemoRepository(repos.db)`를 직접 만들고 `init()`한다.
  - [x] T7.3 — Add memoLiveWorld integration test on real socket and Mongo
    - 우편 저장소(`createMailStore(repos.mails, repos.characters)`)도 함께 켜 메모 → 편지 순서를 본다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/memoLiveWorld.integration.test.ts` 통과. 포함 시나리오: A가 접속하지 않은 B에게 남김 → A가 `memo:written` 수신, SaveEngine `shutdown` 전에 `memos`에 문서 1건; B 앞으로 편지도 1통 있는 상태에서 B 접속 → `session:entered` 뒤 `memo:delivered`(메모 1건, 보낸 사람 A 이름·본문 일치)가 `mail:waiting`보다 먼저 → `memos`에서 그 문서가 지워짐(`waitFor`) → B 재접속 때 `memo:delivered` 없음; 접속 중인 B에게 남기면 B에게 `memo:*` 이벤트 없음(다음 명령 응답까지 확인)·문서 1건; 없는 이름 → "그런 사용자는 없습니다.", 받는 사람 이름 폭 + 1 + 본문 폭이 81바이트(본문 80바이트 이하) → "메모의 내용이 너무 깁니다."이고 문서 0건.
  - [x] `pnpm --filter server test`·`pnpm -r type-check`·`pnpm -r lint` 통과(P-S 적용).
  - [x] P-L: `index.ts` ≤ 311, `mongoSocketHarness.testutil.ts` ≤ 293.
  - [x] P-A: `ALLOW_RE`·DR 검사, `git diff --numstat "$MB" -- packages/server/src/index.ts packages/server/src/ws/mongoSocketHarness.testutil.ts | awk '$2 != 0'` 출력 0.
  - [x] P-F 출력 0·exit 0, P-W 두 출력 일치.
- **Done**: 6db52702150260f0ec6dce08586e3e9e3e0d715c
- **Commit**: `feat(server): 부팅에서 메모 저장소를 연결하고 실소켓 흐름을 검증한다`
  ```
  부팅이 memos 저장소를 만들어 인덱스를 보장하고 이름 조회와 묶어 라이브
  월드 묶음에 싣는다. 실소켓·실 Mongo 통합 테스트가 오프라인 받는 사람에게
  남기기, 다음 접속 때 편지 알림보다 먼저 전달·삭제, 재접속 무전달을
  고정한다.

  Refs #346
  Refs #206
  ```

### [x] Story 8: 메모 입력란 해석
- **Type**: tdd
- **Goal**: `<사람> <내용> 메모` 원문 줄에서 받는 사람과 대소문자를 지킨 본문을 읽어 `memo:write`로 보내고, W1과 빈 이름은 로컬에서 거부한다(G4, D5·D17, 스펙 §3.6).
- **Tasks**:
  - [x] T8.1 — Create commandLine/interpretMemoCommand.ts
    - `interpretMemoCommand(parsed, head)`: `parsed.args.length < 2` → `reject(MEMO_TEXT.usage)`; 받는 사람 = `parsed.args[0].word`에서 이름 금지 문자를 지우고 `MEMO_RECIPIENT_MAX`(UTF-16) 안에서 코드 포인트 단위로 자른 값(우편 `toRecipient`와 같은 규칙을 이 파일 안에 둔다 — `interpretMailCommand.ts`는 바꾸지 않는다), 빈 문자열이면 `reject(MEMO_TEXT.noSuchUser)`; 본문 원문 = `head`의 첫 `' '` 뒤 공백을 건너뛴 나머지; `text = truncateLegacyBytes(normalizeChatText(본문 원문), MEMO_LINE_MAX_BYTES)`(비어도 송신); `command({type: 'memo:write', recipient, text})`.
  - [x] T8.2 — Route the memo handler from interpretCommandLine
    - import 1줄을 `:38` 뒤, `if (handlerName === 'memo') return interpretMemoCommand(parsed, chatHeadOf(line))`를 `:163`(`chg_name`) 뒤.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretMemoCommand.test.ts src/commandLine/interpretMemoCommand.property.test.ts` 통과. 포함 케이스(`interpretCommandLine` 경유 포함): `메모`·`철수 메모` → "누구에게 어떤 메모를 남기시려고요?", 이름이 금지 문자뿐 → "그런 사용자는 없습니다.", `철수#2 안녕 메모` → 받는 사람 `철수`·본문 `안녕`, `Bob Hello World 메모` → 본문 `Hello World`(대소문자 보존), `철수   안녕   하세요 메모` → 본문 앞 공백 없이 `안녕   하세요`, 본문 제어문자 → 공백 하나, 한글 41자 본문 → 80바이트로 잘림; property — 임의 줄에서 던지지 않고, 송신 명령이면 `text`가 `memoTextSchema`를, 명령 전체가 `clientCommandSchema`를 통과.
  - [x] `pnpm --filter client test`·`pnpm -r type-check`·`pnpm -r lint` 통과(P-S 적용).
  - [x] P-L: `interpretCommandLine.ts` ≤ 169, `interpretMemoCommand.ts` < 90.
  - [x] P-A: `ALLOW_RE`·DR 검사, `git diff --numstat "$MB" -- packages/client/src/commandLine/interpretCommandLine.ts | awk '$2 != 0'` 출력 0.
  - [x] P-F 출력 0·exit 0(특히 `oracleVerbTable.ts`·`composer.ts`·`interpretMailCommand.ts`), P-W 두 출력 일치·`console.` 추가 없음.
- **Done**: 82c84db252fe8f7edce88ba43afdb3e2e5d6c5b9
- **Commit**: `feat(client): 메모 입력란 해석을 연결한다`
  ```
  원문 줄에서 받는 사람과 대소문자를 지킨 본문을 읽어 채팅 정규화 뒤
  80바이트로 잘라 memo:write로 보낸다. 인자 부족과 빈 받는 사람은 원문
  문구로 로컬 거부하고, 길이·빈 본문 판정은 서버가 원본 순서대로 한다.

  Refs #346
  Refs #206
  ```

### [ ] Story 9: 기준 문서 갱신
- **Type**: config
- **Goal**: `growth-personal-commands.md`에 `## 메모` 절을 더하고 프로토콜·동사·저장·영속·우편 문서를 구현과 맞춘다(G5, D12·D16).
- **Tasks**:
  - [ ] T9.1 — Run the develop merge procedure before editing docs
    - P-D를 실행해 `<V>`가 develop + 1인지 확인한다(필요하면 P-V 재번호).
  - [ ] T9.2 — Add the memo section to growth-personal-commands.md
    - 명명·기억 `## 결정` 표 끝(`:165`) 뒤, `## 직업전환`(`:167`) 앞에 `## 메모` 절: 구성 요소 표(새 파일 위치), 원본 판정 표 W1~W10과 전달 R3, 서버 흐름·전달 사슬(메모 → 편지 알림), 저장(`memos` 문서·인덱스·상한), 알려진 차이(스펙 §3.7), 알려진 한계(소켓 CLOSING·버퍼 상한 초과로 `safeSend`가 버린 메모는 지워진다 — 계획 정정), 결정(D1~D18 요지), 테스트 위치 표.
    - §후속 자리 `:343` 행을 토픽 `offline-memo-notes`·"이식됨 — [§메모](#메모)가 기준이다"로 바꾼다. 3행 머리글은 고치지 않는다(D16).
  - [ ] T9.3 — Update transport-protocol bump rows and version line
    - `:31` 값 `<V>`, 기존 "직전 bump" 행 맨 앞 단어만 "그 전"으로, 그 위에 새 행: `- 직전 bump(<V-1> → <V>, 프로토콜 v<V>)는 #346 \`메모\`의 명령 \`memo:write\`와 이벤트 \`memo:written\`·\`memo:delivered\` 신설이다(\`protocol/memoCommands.ts\`·\`protocol/memoEvents.ts\`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(<V-1>) + 1이며 상세는 [\`growth-personal-commands.md\`](growth-personal-commands.md)가 소유한다.`
  - [ ] T9.4 — Update command-line-verbs, save-policy, persistence and mail docs
    - `command-line-verbs.md`: `moon_set` 행(`:28`) 뒤에 `memo`(메모) 행(로컬 거부 두 문구, `memo:write{recipient, text}`, 기준 문서 링크), `:143`에서 `memo`(메모) 항목을 뺀다.
    - `save-policy.md`: 게시판 행(`:16`) 뒤에 "메모 — 즉시 단일 문서 쓰기(SaveEngine 밖)" 행(`MemoRepository.insertMemo`·`deleteDelivered` await, Character 문서 불변).
    - `persistence.md`: `:172` 뒤에 `MemoRepository` 항목, `:194` 부팅 순서 문장에 `MemoRepository` 생성과 `memos.init()`을 넣는다.
    - `mail.md` §편지 알림(`:85`부터)에 "같은 사슬에서 메모 전달(growth-personal-commands.md §메모)이 먼저 돈다" 한 줄을 더한다.
- **Completion Criteria**:
  - [ ] `grep -nE '^## 메모$' docs/specs/growth-personal-commands.md`의 줄 번호가 `grep -nE '^## 직업전환$' docs/specs/growth-personal-commands.md`의 줄 번호보다 작다. `grep -cE 'offline-memo-notes.*이식됨' docs/specs/growth-personal-commands.md`가 `1`. `grep -nE 'player-memo-notes' docs/specs/growth-personal-commands.md` — 출력 0, exit 1.
  - [ ] 3행 머리글 불변: `sed -n '3p' docs/specs/growth-personal-commands.md`와 `git show "$MB:docs/specs/growth-personal-commands.md" | sed -n '3p'`의 출력이 같다.
  - [ ] P-B 기대값 충족.
  - [ ] `grep -nE '^\| #346 ' docs/specs/command-line-verbs.md | grep -E 'memo'` — 출력 0, exit 1. `grep -cE '^\| .memo. \(메모\)' docs/specs/command-line-verbs.md`가 `1`.
  - [ ] `grep -cE 'MemoRepository' docs/specs/save-policy.md docs/specs/persistence.md`가 두 파일 모두 1 이상, `grep -cE '메모 전달' docs/specs/mail.md`가 1 이상.
  - [ ] 번호 위치: `git diff --name-only -G'PROTOCOL_VERSION|프로토콜 v<V>' "$MB" -- packages docs/specs | grep -vE '^(packages/shared/src/protocol/(version|version\.test|index\.test)\.ts|docs/specs/transport-protocol\.md)$'` — 출력 0, exit 1.
  - [ ] P-A: `ALLOW_RE`·DR 검사, `git diff --numstat "$MB" -- docs/specs/save-policy.md docs/specs/mail.md | awk '$2 != 0'` 출력 0, 삭제 열 `growth-personal-commands.md` 1·`transport-protocol.md` 2·`command-line-verbs.md` 1·`persistence.md` 1.
  - [ ] P-F 출력 0·exit 0, P-W 두 출력 일치, `pnpm -r test` 통과(병합 뒤 회귀 없음).
- **Commit**: `docs(specs): 메모 기준 절과 저장·프로토콜 문서를 갱신한다`
  ```
  성장·개인 설정 기준 문서에 메모 절(원본 판정·전달·저장·차이·결정·테스트)을
  더하고 후속 자리 표의 메모 행을 이식됨으로 바꾼다. 프로토콜 bump 이력,
  남는 passthrough 표, 즉시 단일 문서 쓰기 경로, 저장소 목록·부팅 순서, 편지
  알림 앞 메모 전달을 각 문서에 반영한다.

  Refs #346
  Refs #206
  ```
