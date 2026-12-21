# Implementation Plan: post-office-mail

## Overview

이 계획은 에픽 #37 "E7: 소셜·채널" 세 번째 토픽의 앞쪽(3a) "우체국 우편"을 구현한다. 원본 `postsend`·`postedit`·`postread`·`postdelete`(`post.c:28-194`)와 접속 알림(`player.c:251-253`)을 원본 판정 순서·문구대로 옮기되, 받는 사람 이름 파일 이어 쓰기를 새 컬렉션 `mails`의 편지 한 통 = 문서 하나(즉시 `insertOne`)로 바꾸고 우편함 20통·읽기 40통·편지 40줄·줄 79바이트 상한을 더한다(D2·D3). 서버 핸들러는 동기 게이트(우체국·인자)를 그 자리에서 판정하고, 저장소가 필요한 단계는 캐릭터별 직렬 레인에서 돌려 결과를 `sendToCharacter`로 보낸다(은행 선례). 여러 줄 본문은 입력란이 서버 허락 이벤트(`mail:composing`) 뒤의 줄을 모으는 composer가 받는다 — "시작 이벤트 → 갈래 상태" 표와 갈래별 처리기로 두어 3b `room-bulletin-boards`가 행·갈래 파일만 더한다(D6). 저장소는 `LiveWorldWiringBundle.mailStore?` → `LiveWorldWiring` 패스스루로 주입해 `plugin.ts`를 바꾸지 않는다(D8). 와이어에 명령 4개·이벤트 5개를 더하므로 `PROTOCOL_VERSION`을 merge-base develop 값 + 1로 한 번 올린다(D11). 순서는 다음과 같다.

1. shared에 상한·원문 문구·줄/받는 사람 스키마·명령 4종·이벤트 5종과 `stripForbiddenChatChars`를 데이터로 둔다. 와이어 union에는 아직 넣지 않는다. command-aliases 대기열 API를 실제 코드와 대조한다.
2. 명령·이벤트를 union에 등록하고 프로토콜 번호를 올린다. 컴파일러가 강제하는 클라이언트 망라 표 행을 같은 커밋에 둔다.
3. `MailRepository`와 `CharacterRepository.findActiveByName`(실 MongoDB 통합 테스트).
4. 서버 우편 도메인 — `RPOSTO`, 순수 게이트, 저장소 호출 흐름, `MailStore` 계약.
5. 서버 핸들러·직렬 레인·deps 조립·라우터 등록·묶음 패스스루.
6. 접속 편지 알림, 부팅 조립, 실소켓·실 MongoDB 통합 테스트.
7. 클라이언트 결과 문구와 `편지보내기`·`편지받기`·`편지삭제` 입력 해석.
8. 클라이언트 composer 순수 상태기계(시작 이벤트 표·갈래 처리기).
9. composer 훅과 입력란·명령 대기열 연결.
10. 기준 문서.

Story 순서의 근거:
- 데이터(Story 1)를 와이어 등록(Story 2)보다 먼저 둔다. 등록 Story는 union·버전·망라 표만 바꿔 공유 파일 hunk가 작다.
- 저장소(Story 3) → 도메인(Story 4) → 핸들러(Story 5) 순서로 아래 계층을 먼저 고정한다. Story 2~4 사이에는 서버가 `mail:*`를 `unknown_type`으로 답하지만 클라이언트가 아직 보내지 않는다.
- 알림·부팅(Story 6)은 핸들러와 같은 `mailStore` 패스스루 위에 선다. 부팅이 저장소를 실어야 실서버에서 명령이 등록되므로 통합 테스트도 여기서 한다.
- 클라이언트 문구·해석(Story 7)을 composer(Story 8·9)보다 먼저 둔다. Story 7 뒤에는 `편지보내기`가 `mail:compose`를 보내고 `mail:composing` 안내가 로그에 보이지만, 줄 모으기는 Story 9에서 열린다(그 사이 본문 줄은 명령으로 해석된다 — 배포 단위는 PR이라 사용자에게 노출되지 않는다).
- composer 순수 상태기계(Story 8)를 React 연결(Story 9)보다 먼저 두어 갈래 표 계약을 React·대기열 없이 고정한다.

## Spec Reference
> Based on: `docs/topics/post-office-mail/spec.md` (develop `5d2422ca`, 결정 D1~D14, 미결 OQ1~OQ7 — 이 계획의 "스펙 Open Questions 처리"에서 결정). 후속 3b `docs/topics/room-bulletin-boards/spec.md`는 composer·패스스루 계약의 소비자로만 참고했다.

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| command-aliases(#206)의 PR이 develop에 병합됨 — `shared/src/naming/legacyByteWidth.ts`(`legacyByteWidth`·`truncateLegacyBytes`, `shared/protocol` 재노출), `client/src/commandLine/commandQueue.ts`·`useCommandQueue.ts`, `App.tsx`의 `runCommandLine`·대기열 연결, `PROTOCOL_VERSION` 50(예정) | (command-aliases PR, 미생성) | pending — 구현 중(Story 4 진행) |

- **착수 조건(스펙 D12)**: 이 토픽의 브랜치는 **command-aliases PR 병합 후**의 develop에서 만든다. 병합 전에는 Story 1을 시작하지 않는다. T1.1이 병합 여부와 대기열 API를 확인하고, 확인되지 않으면 Story 1을 멈추고 알린다.
- **병행 토픽 melee-attack-skills(구현 중)와는 병행 가능**하다. 함께 바꾸는 공유 파일은 항목 추가만 하고 인접 행을 피한다.
  - `protocol/commands.ts`·`events.ts`: union **마지막 항목 바로 뒤**에 우편 블록(주석 1줄 + 항목). melee는 `selfBuffCommandSchema,`·`skillEvents.selfBuffExpiredEventSchema,` 뒤에 넣는다.
  - `protocol/index.ts`: 파일 **끝**에 `mailCommands.js`·`mailEvents.js` export 블록 두 개, 기존 `chatText.js` export에 `stripForbiddenChatChars` 이름 하나.
  - `ws/router.ts`: `if (deps?.save !== undefined)` 블록 **바로 뒤**(레지스트리 반환 직전)에 `mail` 블록. melee는 `selfBuff` 블록 뒤.
  - `ws/commandRegistryDeps.ts`: Pick의 `| 'objectTemplates'` 줄 바로 뒤에 `| 'mailStore'`, 반환 객체의 `save:` 줄 바로 뒤에 `mail:` 한 줄. melee는 `selfBuff:` 줄 뒤.
  - `commandLine/interpretCommandLine.ts`: `HANDLERS`의 `['ignore', interpretIgnoreCommand],` 줄 바로 뒤에 세 행, import 한 줄. melee는 `['meditate', …]` 뒤.
  - `transport/errorLifetime.ts`·`components/combatLogFilter.ts`: 표의 마지막 행 바로 뒤에 우편 행.
  - `ws/liveWorldWiring.ts`는 melee·command-aliases 두 계획 모두 동결(diff 0)이라 텍스트 충돌이 없다. melee의 동결 기준은 그쪽 merge-base 대비이므로, 이 토픽이 먼저 병합되면 melee가 develop을 병합한 뒤 새 BASE로 판정한다(Story 보고서에 적는다).
- 이 계획의 줄 번호·줄 수는 develop `5d2422ca`(코드는 `725bb2c8`과 같다) 기준이다. command-aliases 병합으로 `commands.ts`·`events.ts`·`protocol/index.ts`·`router.ts`·`interpretCommandLine.ts`·`App.tsx`·`errorLifetime.ts`·`combatLogFilter.ts`·`EventLog.tsx`·`describeEvent.ts`·`transport-protocol.md`의 줄 번호가 바뀐다. 각 Task 첫 단계에서 `grep -nE`로 위치를 다시 찾는다.
- **프로토콜 번호**: `PROTOCOL_VERSION`은 **브랜치 merge-base의 develop 값(BASE_V) + 1**이다. 완료 기준은 숫자를 직접 쓰지 않고 아래 공통 지침의 계산식으로 대조한다. 병합 직전 develop이 앞서 있으면(melee-attack-skills가 먼저 병합되면) develop을 병합한 뒤 develop + 1로 다시 매긴다(D11). 고칠 곳은 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`docs/specs/mail.md`와 `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol`가 찾는 스키마 테스트 단언이다.

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: shared를 바꾼 Story에서는 server·client 테스트와 타입 검사 전에 `pnpm --filter shared build`를 실행한다. bare `shared` import는 `packages/shared/dist`를 쓴다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다.
- **입력 예시는 SOV**: 마지막 단어가 동사다. `interpretCommandLine`·대기열을 거치는 테스트는 `철수 편지보내기`, `편지보내기`, `편지받기`, `철수 2 편지보내기`처럼 인자를 동사 앞에 둔다.
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`(또는 `-rnE`, `-cE`)로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다(`--include='*.ts'`, `-- '*.test.ts'`). 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **기준 커밋**: 아래 명령의 `BASE`는 `BASE=$(git merge-base origin/develop HEAD)`다. develop을 병합하면 다시 계산한다.
- **프로토콜 번호 대조**:
  ```bash
  BASE_V=$(git show "$BASE":packages/shared/src/protocol/version.ts | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+$')
  CUR_V=$(grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts | grep -oE '[0-9]+$')
  ```
  Story 1은 `test "$CUR_V" -eq "$BASE_V"`, Story 2 이후는 `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다.
- **무변경 파일 diff 0** (스펙 §3.8, 이 계획의 OQ6·OQ7 결정): 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없어야 한다. `commandQueue.ts`·`useCommandQueue.ts`·`expandAlias.ts`의 실제 경로가 다르면 T1.1이 보고서에 실제 경로를 적고 이 목록을 그 경로로 읽는다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/plugin.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/save packages/server/src/bank packages/server/src/world/markCharacterDirty.ts packages/server/src/ws/handlers/infoLook.ts packages/server/src/ws/infoDeps.ts packages/server/src/ws/handlers/itemUseRead.ts packages/shared/src/schema/character.ts packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts packages/client/src/commandLine/interpretItemUseCommand.ts packages/client/src/commandLine/commandQueue.ts packages/client/src/commandLine/useCommandQueue.ts packages/client/src/commandLine/expandAlias.ts packages/client/src/transport/wsClient.ts packages/client/src/components/SayInput.tsx packages/client/src/components/ActionBar.tsx packages/client/src/components/RoomPanel.tsx legacy/muhan data/world packages/port
  ```
- **`liveWorldWiring.ts`는 허용한 주입만** (D8): 모든 Story 끝에서 `git diff -U0 "$BASE" -- packages/server/src/ws/liveWorldWiring.ts | grep -cE '^-[^-]'`가 0을 출력하고, `grep -cE '^\+[^+]'`가 Story 1~4는 0, Story 5 이후는 3이며, 추가된 세 줄이 모두 `mailStore`를 포함한다(`git diff -U0 "$BASE" -- packages/server/src/ws/liveWorldWiring.ts | grep -E '^\+[^+]' | grep -cvE 'mailStore'`가 0).
- **상한 근접 파일 줄 수** (스펙 §3.9): T1.1에서 다음 명령의 값을 파일별 기준값 B로 Story 1 보고서에 적는다. develop `725bb2c8` 기준 값은 스펙 §3.9에 있으나 command-aliases 병합으로 바뀌므로 반드시 착수 시점에 잰다.
  ```bash
  wc -l packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/shared/src/protocol/version.ts packages/shared/src/protocol/chatText.ts packages/server/src/repo/characterRepository.ts packages/server/src/world/roomFlags.ts packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/worldNoticeWiring.ts packages/server/src/ws/mongoSocketHarness.testutil.ts packages/server/src/index.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/App.tsx packages/client/src/components/CommandInput.tsx packages/client/src/components/describeEvent.ts packages/client/src/components/EventLog.tsx packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts docs/specs/transport-protocol.md docs/specs/social-chat.md docs/specs/persistence.md docs/specs/save-policy.md docs/glossary.md
  ```
  - 모든 Story 끝에서: `commands.ts` ≤ B + 6, `events.ts` ≤ B + 7, `protocol/index.ts` ≤ B + 26, `version.ts` ≤ B + 8, `chatText.ts` ≤ B + 12, `characterRepository.ts` ≤ B + 30, `roomFlags.ts` ≤ B + 3, `router.ts` ≤ B + 11, `commandRegistryDeps.ts` ≤ B + 3, `liveWorldWiring.ts` ≤ B + 3, `liveWorldWiringBundle.ts` ≤ B + 10, `worldNoticeWiring.ts` ≤ B + 2, `mongoSocketHarness.testutil.ts` ≤ B + 8, `index.ts`(server) ≤ B + 12, `interpretCommandLine.ts` ≤ B + 4, `App.tsx` ≤ B + 16, `CommandInput.tsx` ≤ B + 12, `describeEvent.ts` ≤ B + 3, `EventLog.tsx` ≤ B + 2, `errorLifetime.ts` ≤ B + 7, `combatLogFilter.ts` ≤ B + 5, `transport-protocol.md` ≤ B + 3, `social-chat.md` ≤ B + 2, `persistence.md` ≤ B + 8, `save-policy.md` ≤ B + 3, `glossary.md` ≤ B + 2. 그 밖에 이 토픽이 바꾸는 모든 파일은 800줄 미만이다(이미 800을 넘은 `transport-protocol.md`는 위 증분 상한만 적용).
  - 새 파일은 각각 400줄 미만이다. `composer.ts`는 200줄 미만으로 둔다 — 3b가 게시판 행을 더해도 400 미만이 되게 한다(스펙 §3.9).
  - Story 보고서마다 바뀐 파일의 값을 적는다. develop을 병합해 B가 바뀌면 병합 직후 값을 새 B로 보고서에 적는다.
- **기존 테스트 파일 원칙**: 기존 테스트 파일은 그 Story의 "허용 목록"에 적힌 파일만, 적힌 사유로만 바꾼다. 커밋 직전 `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 그 Story 허용 목록의 부분집합이다(허용 목록이 없으면 출력이 없다). 허용 목록 안 파일은 Story 보고서에 `파일 | 바꾼 줄 수 | 사유` 표로 남긴다. 새 동작의 테스트는 새 테스트 파일에 둔다. 기존 `*.testutil.ts`는 Story가 명시한 파일만 항목 추가로 바꾼다.
- **원본 대조 표 테스트**: 원문 문구·판정 순서·상한을 단언하는 표 테스트는 행마다 원본 위치(`line: 'post.c:40'` 형식)를 두고 기대 문자열을 리터럴로 적는다(구현 상수를 import해 기대값을 만들지 않는다). 원문은 다음 출력에서 옮기고, 그 출력 중 쓴 구간을 해당 Story 보고서에 붙인다. 스펙 §1.1.1의 줄 범위 안에서 문구가 있는 정확한 줄을 이 출력으로 확정한다.
  ```bash
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/post.c | sed -n '28,194p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/player.c | sed -n '245,255p'
  ```
- **경계 테스트**: 상한은 양쪽 값을 모두 단언한다 — 편지 40/41줄, 줄 79/80바이트(ASCII 79/80자, 한글 39자 = 78바이트 통과·40자 = 80바이트 거부, `a` + 한글 39자 = 79바이트 통과), `recipient` 64/65자, 우편함 19통(보내기 통과)/20통(거부), 읽기 40/41통 저장 시 40통 반환, 이벤트 `letters` 40/41개.
- **커밋 메시지**: 본문 끝에 `Refs #37`을 둔다. #37은 에픽이므로 `Closes`는 쓰지 않는다.

## Story List

### [x] Story 1: shared 우편 상한·문구·스키마와 금지 문자 제거 헬퍼
- **Type**: tdd
- **Goal**: 새 `protocol/mailCommands.ts`(상한 상수·원문 문구 `MAIL_TEXT`·줄/받는 사람 스키마·명령 4종)와 `protocol/mailEvents.ts`(이벤트 5종), `chatText.ts`의 `stripForbiddenChatChars`를 데이터로 두고 배럴에서 내보낸다. 와이어 union과 동작은 바뀌지 않는다(G1·G5, D3·D7·D10).
- **Tasks**:
  - [x] T1.1 — Record baselines and reconcile the merged command-aliases queue API
    - 공통 지침의 `wc -l` 결과(B)와 `BASE_V`를 Story 1 보고서에 적는다.
    - 선행 의존 확인: `test -f packages/shared/src/naming/legacyByteWidth.ts`가 exit 0이고 `grep -nE "legacyByteWidth|truncateLegacyBytes" packages/shared/src/protocol/index.ts`가 2줄 이상인지 본다. 아니면 멈춘다.
    - 대기열 API 대조(이 계획 "command-aliases 대기열 API 가정" 표의 A1~A6): `grep -nE "export function useCommandQueue|active|aliases|run" packages/client/src/commandLine/useCommandQueue.ts`, `grep -nE "useCommandQueue|runCommandLine|const active" packages/client/src/App.tsx`, `useCommandQueue.test.tsx`의 `active`가 false가 되는 케이스를 읽어 각 가정의 일치 여부를 보고서에 `가정 | 실제 코드 위치 | 일치 | 조정` 표로 적는다. A3(`active` false → 대기 줄·타이머 비움, true 복귀 시 되살리지 않음)이 성립하지 않으면 Story 1을 멈추고 알린다. 이름·경로만 다르면 Story 9 Task와 공통 지침 동결 목록을 실제 이름으로 읽고 보고서에 적는다.
    - 병행 동결 대조: `ls docs/topics`와 `ls ../muhan.worktrees`로 진행 중 토픽을 찾고, 각 계획의 동결(diff 0) 목록에 이 토픽이 바꾸는 파일(공통 지침 줄 수 목록 + 새 파일 경로)이 있는지 표로 적는다. `liveWorldWiring.ts`가 melee 동결 목록에 있는 것은 예상된 겹침(그쪽은 바꾸지 않음)으로 적는다. 그 밖의 겹침이 있으면 멈추고 알린다.
  - [x] T1.2 — Write failing tests for stripForbiddenChatChars
    - 새 `protocol/chatText.strip.test.ts`: `'  들여쓰기  '` 그대로(앞뒤 공백 보존), `'a\u0007b'` → `'ab'`, `'a\tb'` → `'ab'`(탭도 `\p{Cc}`), `'\u200B'` → `''`, `'a\u202Eb'` → `'ab'`, ZWJ `'\u200D'` 보존, `''` → `''`. fast-check: 임의 문자열 `s`에 대해 결과에 `containsForbiddenChatChars`가 false, 두 번 적용해도 같음, 금지 문자가 없는 `s`는 그대로.
  - [x] T1.3 — Implement stripForbiddenChatChars in chatText.ts
    - `FORBIDDEN_CHAT_CLASS`로 만든 전역 정규식(`'gu'`) 하나와 `export function stripForbiddenChatChars(text: string): string`. 문서 주석에 `normalizeChatText`와 달리 앞뒤 공백·제어문자 자리를 접지 않고 지우기만 한다(우편 줄 들여쓰기 보존, post-office-mail D7)를 적는다. 기존 함수·상수는 바꾸지 않는다.
  - [x] T1.4 — Write failing schema tests for mail commands and events
    - 새 `protocol/mailCommands.test.ts`(스키마는 `../index.js`에서 import해 배럴 export를 함께 확인한다):
      - 상수: `MAILBOX_MAX_LETTERS` 20, `MAILBOX_READ_LIMIT` 40, `MAIL_MAX_LINES` 40, `MAIL_LINE_MAX_BYTES` 79, `MAIL_RECIPIENT_MAX` 64.
      - 원문 문구 표(`line` 열 + 리터럴 기대값, 줄 번호는 공통 지침 iconv 출력으로 확정): `post.c:40` "여기는 우체국이 아닙니다.", `post.c:45` "누구한테 편지를 보내시려구요?", `post.c:5x` "그런 사용자는 없습니다.", `post.c:60` "편지 내용을 입력하십시요. 문장처음에 [.]을 치시면 편지쓰기를 종료합니다."(깨진 바이트 제거, D10), `post.c:61` "각 행은 80자를 넘길 수 없습니다.", `post.c:9x` "편지를 보냈습니다.", `post.c:14x` "이곳은 우체국이 아닙니다.", `post.c:15x` "받은 편지가 없습니다.", `post.c:18x` "편지가 삭제되었습니다.", `player.c:252` "*** 우체국에 편지가 와있습니다.", 포트 문구 3행(`line: 'port'`): "그 사람의 우편함이 가득 찼습니다.", "편지가 너무 깁니다. 줄 처음에 [.]을 치면 보냅니다.", "우편 일을 보고 있습니다. 잠시 후 다시 하세요.".
      - `mailLineSchema`: `''` 통과, ASCII 79자 통과·80자 거부, 한글 39자 통과·40자 거부, `'a'` + 한글 39자 통과, `'  앞뒤  '` 통과, `'a\u0007b'`·`'a\u2028b'` 거부, ZWJ 포함 통과.
      - `mail:compose`: `{type}`만 통과, `recipient` 1자·64자 통과, `''`·65자·`'a\u200Db'`(이름 금지)·`'a\u0007'` 거부, 모르는 키 거부, `id` 선택.
      - `mail:send`: `lines: []` 통과, 40줄 통과·41줄 거부, 줄 하나가 80바이트면 거부, `recipient` 누락 거부, 모르는 키 거부.
      - `mail:read`·`mail:delete`: `{type}`·`{type, id}` 통과, 모르는 키 거부.
    - 새 `protocol/mailEvents.test.ts`: `mail:composing{recipient}` 통과·`recipient` 누락 거부, `mail:sent`·`mail:deleted`·`mail:waiting` `{type}` 통과, `mail:letters` 1통·40통 통과·0통·41통 거부, 편지 `lines` 1줄·40줄 통과·0줄·41줄 거부, `sentAt` 음수·실수 거부, `sender` `''` 거부, 모든 이벤트가 `correlationId` 키를 거부(상태 이벤트, strict).
  - [x] T1.5 — Implement mailCommands.ts and mailEvents.ts with limits and texts
    - `mailCommands.ts`: 상수 5개, `MAIL_TEXT`(원문 10개 + 포트 3개, 각 항목 위 `// post.c:<줄>`·`// player.c:252`·`// 포트 문구` 주석), `mailLineSchema`(`legacyByteWidth ≤ 79`, `containsForbiddenChatChars` 거부), `mailRecipientSchema`(1~64자, `containsForbiddenNameChars` 거부), `mailComposeCommandSchema`·`mailSendCommandSchema`·`mailReadCommandSchema`·`mailDeleteCommandSchema`(`z.strictObject`, `id: z.string().optional()`). 머리 주석에 원본 위치(`global.c:324-326`, `post.c:28-194`)와 판정 분담(스키마는 형식, 우체국·받는 사람·우편함은 서버, 줄 절단은 클라이언트 — D3·D7)을 적는다.
    - `mailEvents.ts`: `mailLetterViewSchema = z.strictObject({ sender: z.string().min(1), sentAt: z.int().min(0), lines: z.array(mailLineSchema).min(1).max(MAIL_MAX_LINES) })`, 이벤트 5종 스키마, `type MailLetterView`.
  - [x] T1.6 — Export mail schemas and the strip helper from the protocol barrel
    - `protocol/index.ts` 파일 끝에 `./mailCommands.js`(상수·`MAIL_TEXT`·스키마)·`./mailEvents.js`(스키마·`type MailLetterView`) export 블록 두 개, 기존 `./chatText.js` export에 `stripForbiddenChatChars`. `commands.ts`·`events.ts`·`version.ts`는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`가 exit 0이고 T1.2·T1.4의 새 케이스가 통과한다
  - [x] 원문 문구 표 — `grep -cE "line: '(post|player)\.c:[0-9]+'" packages/shared/src/protocol/mailCommands.test.ts`가 10 이상이고, `grep -cE "받은 편지가 없습니다\." packages/shared/src/protocol/mailCommands.test.ts`가 1 이상이다
  - [x] 경계 — `mailCommands.test.ts`에 줄 79/80바이트·한글 39/40자·40/41줄·`recipient` 64/65자 케이스가, `mailEvents.test.ts`에 `letters` 40/41개 케이스가 있다(Story 보고서에 케이스 이름 목록)
  - [x] `grep -cE "mailCommands|mailEvents|stripForbiddenChatChars" packages/shared/src/protocol/index.ts`가 3 이상이다
  - [x] union 미등록 — `grep -nE "mail" packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts`가 exit 1이고 출력이 없다
  - [x] 프로토콜 번호 무변경 — `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter shared type-check`·`pnpm --filter server type-check`·`pnpm --filter client type-check`·`pnpm --filter shared lint`가 exit 0이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] Story 1 보고서에 B·`BASE_V`·대기열 API 대조 표(A1~A6)·병행 동결 대조 표가 있다
  - [x] 줄 수 기준 `protocol/index.ts` ≤ B + 26, `chatText.ts` ≤ B + 12, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: c1d76df784db02747dc9752c3deff5ef15b8fc76
- **Commit**: `feat(shared): 우편 명령·이벤트 스키마와 원문 문구를 더한다`
  ```
  우편함 20통·읽기 40통·편지 40줄·줄 79바이트 상한과 우편 원문 문구,
  보내기 시작·확정·읽기·지우기 명령과 쓰기 허락·보냄·편지 목록·지움·
  편지 알림 이벤트 스키마를 둔다. 줄은 원본 바이트 폭과 본문 금지
  문자로, 받는 사람은 이름 금지 문자로 검증한다. 앞뒤 공백을 지키며
  금지 문자만 지우는 헬퍼를 더한다. 와이어에는 아직 넣지 않는다.

  Refs #37
  ```

### [x] Story 2: 우편 명령·이벤트 와이어 등록과 프로토콜 번호
- **Type**: tdd
- **Goal**: `clientCommandSchema`에 `mail:compose`·`mail:send`·`mail:read`·`mail:delete`를, `serverEventSchema`에 `mail:composing`·`mail:sent`·`mail:letters`·`mail:deleted`·`mail:waiting`을 등록하고 `PROTOCOL_VERSION`을 `BASE_V + 1`로 올리며, 컴파일러가 강제하는 클라이언트 망라 표에 행을 더한다(G5, D11).
- **Tasks**:
  - [x] T2.1 — Write failing tests for mail commands and events in the unions
    - 새 `protocol/mailWire.test.ts`: `clientCommandSchema`가 네 명령을 통과시키고 `mail:send{recipient:'철수', lines:[<80바이트 줄>]}`·`mail:compose{recipient:''}`를 거부한다. `serverEventSchema`가 다섯 이벤트를 통과시키고 `mail:letters{letters:[]}`를 거부한다.
    - 허용 목록(사유: 프로토콜 번호 bump): `protocol/version.test.ts`의 제목 문자열과 단언, `protocol/index.test.ts`의 버전 단언을 `BASE_V + 1`로. `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol`가 찾는 다른 버전 단언이 있으면 같은 사유로 허용 목록에 더하고 보고서에 적는다.
  - [x] T2.2 — Register mail schemas in the command and event unions
    - `commands.ts`: `import * as mailCommands from './mailCommands.js'` 한 줄. union 마지막 항목 바로 뒤에 `// 우편 보내기 시작·확정·읽기·지우기(post-office-mail G2) — 규칙은 mailCommands.ts 머리말이 담당한다.` 주석과 네 줄.
    - `events.ts`: `import * as mailEvents from './mailEvents.js'` 한 줄. union 마지막 항목 바로 뒤에 주석 한 줄과 다섯 줄.
    - `version.ts`: `PROTOCOL_VERSION`을 `BASE_V + 1`로, 머리 주석에 이 토픽 항목(우편 명령 4종·이벤트 5종, 병합 직전 develop + 1 재번호 규칙 D11) 한 문단.
  - [x] T2.3 — Classify mail events in the client event tables and their tests
    - `transport/errorLifetime.ts`: 표 마지막 행 바로 뒤에 주석 한 줄과 `'mail:composing': true`, `'mail:sent': true`, `'mail:letters': true`, `'mail:deleted': true`(본인 요청의 성공), `'mail:waiting': false`(요청 응답이 아닌 접속 통지). `components/combatLogFilter.ts`: 다섯 행 모두 `false`.
    - 허용 목록(사유: `Record<ServerEvent['type'], …>` 망라 표 — 이벤트 타입 추가): `transport/errorLifetime.test.ts`의 해제·비해제 목록에 다섯 항목, `components/combatLogFilter.test.ts`의 `EXPECTED` 표 다섯 줄과 표본 이벤트 표 다섯 항목.
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`·`pnpm --filter client test`·`pnpm --filter server test`가 exit 0이고 T2.1의 새 케이스가 통과한다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `grep -cE "mailCommands\.mail(Compose|Send|Read|Delete)CommandSchema" packages/shared/src/protocol/commands.ts`가 4이고, `grep -cE "mailEvents\.mail[A-Za-z]+EventSchema" packages/shared/src/protocol/events.ts`가 5이다
  - [x] 항목 추가만 — `git diff -U0 HEAD -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts | grep -cE '^-[^-]'`가 0을 출력한다
  - [x] 허용 목록 준수 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 `version.test.ts`·`index.test.ts`·`errorLifetime.test.ts`·`combatLogFilter.test.ts`(와 T2.1에서 보고서에 더한 버전 단언 파일)의 부분집합이다
  - [x] `pnpm --filter shared build` 뒤 세 패키지 `type-check`·`lint`가 exit 0이다
  - [x] 줄 수 기준 `commands.ts` ≤ B + 6, `events.ts` ≤ B + 7, `version.ts` ≤ B + 8, `errorLifetime.ts` ≤ B + 7, `combatLogFilter.ts` ≤ B + 5
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: fd66399e2c3397b96753ca23c8bd7b045181d4f4
- **Commit**: `feat(shared): 우편 명령·이벤트를 와이어에 등록한다`
  ```
  우편 보내기 시작·확정·읽기·지우기 명령과 쓰기 허락·보냄·편지 목록·
  지움·편지 알림 이벤트를 판별 유니온에 넣고, 새 type을 모르는 상대와
  섞이지 않도록 프로토콜 버전을 병합 직전 develop 값보다 하나 올린다.
  클라이언트 이벤트 분류표에 우편 행을 더한다.

  Refs #37
  ```

### [x] Story 3: 우편 저장소와 이름으로 캐릭터 찾기
- **Type**: tdd
- **Goal**: 새 `repo/mailRepository.ts`(`mails` 컬렉션 — 인덱스, 경계 스키마 검증 뒤 즉시 `insertOne`, 받는 사람별 정렬 조회·존재·개수·일괄 삭제)와 `CharacterRepository.findActiveByName`(OQ1 후보 정확 일치)을 실 MongoDB로 고정하고, 사용자 문자열이 필터 연산자로 해석되지 않음을 테스트로 묶는다(G1, D2·D3·D14, OQ1).
- **Tasks**:
  - [x] T3.1 — Write failing mongodb-memory-server tests for MailRepository
    - 새 `repo/mailRepository.test.ts`(`mongoTestDb.testutil.ts`의 `createMongoTestDb`, `bankRepository.test.ts` 구성):
      - 인덱스: `init()` 두 번 호출이 성공하고 `listIndexes()`에 키 `{ recipientId: 1, sentAt: 1, _id: 1 }`가 정확히 하나 있다.
      - 즉시 쓰기: `insertLetter` 의 Promise가 풀린 직후 `db.collection('mails').findOne({ recipientId })`가 문서를 돌려주고 `schemaVersion`이 1, `_id`가 비지 않은 문자열이다(SaveEngine 없이 조립).
      - 조회: 받는 사람 둘에게 섞어 넣은 뒤 `listForRecipient(a)`가 a의 편지만 `sentAt`·`_id` 오름차순으로 돌려준다(같은 `sentAt` 두 통은 `_id` 순). 41통 저장 시 가장 오래된 40통(`MAILBOX_READ_LIMIT`)을 돌려준다. 결과 편지는 `{ _id, senderId, senderName, sentAt: Date, lines }`.
      - `hasLetters`: 0통 false·1통 true. `countForRecipient`: 0·3·20.
      - `deleteAllForRecipient`: a만 지우고 b는 남는다, 0통에서도 throw하지 않는다.
      - 스키마 위반 거부(삽입 전 throw, 컬렉션 0건): `lines: []`, 41줄, 80바이트 줄, 줄에 `\u0007`, `senderName: ''`, `recipientId: ''`, 모르는 키.
      - operator 주입 없음: `listForRecipient({ $ne: null } as unknown as string)`·`hasLetters({ $gt: '' } as unknown as string)`·`countForRecipient({ $exists: true } as unknown as string)`가 reject되고, `deleteAllForRecipient({ $ne: null } as unknown as string)`가 reject된 뒤 두 받는 사람의 편지가 모두 남는다.
  - [x] T3.2 — Implement MailRepository with schema-checked immediate writes
    - 생성자 `(db: Db, newId: () => string = () => new ObjectId().toHexString())`. 파일 안 `mailLetterDocSchema = z.strictObject({ _id, schemaVersion: z.literal(1), recipientId, senderId, senderName(1~CHARACTER_NAME_MAX, 이름 금지 문자 거부), sentAt: z.date(), lines: z.array(mailLineSchema).min(1).max(MAIL_MAX_LINES) })`. 모든 메서드는 `recipientId`를 `z.string().min(1).parse`로 검증한 뒤 필터 `{ recipientId }`에만 쓴다. `listForRecipient`는 `.sort({ sentAt: 1, _id: 1 }).limit(MAILBOX_READ_LIMIT)`이고 각 문서를 스키마로 parse한다. 머리 주석에 원본 `POSTPATH/<이름>` 이어 쓰기 대체(D2), SaveEngine 밖 즉시 쓰기, 필터에 서버가 만든 값만 넣는다(`persistence.md` 제약)를 적는다.
  - [x] T3.3 — Write failing tests for CharacterRepository.findActiveByName
    - 새 `repo/characterRepository.findActiveByName.test.ts`(기존 `characterRepository.test.ts`는 바꾸지 않는다): 한글 이름 정확 일치 → `{ _id, name }`만 돌려준다(다른 필드 없음), 접두(`철`)는 `null`, 저장 `Kim`을 `kim`으로 찾음(첫 ASCII 대문자화, 원본 `up`), 저장 `kim`을 `kim`으로 찾음(OQ1 — 생성이 대소문자를 고치지 않는 포트), `Kim`·`kim` 둘 다 저장 시 `kim` → `Kim`(원본 규칙 우선), 저장 `KIM`은 `kim`으로 `null`(알려진 차이), `status: 'deleted'` → `null`, `status` 필드 없는 구버전 문서는 찾음, 주입 입력 `{ $ne: '' } as unknown as string` → reject.
  - [x] T3.4 — Add findActiveByName with first-letter capitalization candidates
    - `findActiveByName(name: string): Promise<{ _id: string; name: string } | null>` — `z.string().min(1).parse(name)` 뒤 후보 `[upFirstAscii(lowerAscii(name)), name, lowerAscii(name)]`(중복 제거, 순서 = 우선순위)로 `find({ name: { $in: candidates }, status: { $ne: 'deleted' } }, { projection: { _id: 1, name: 1 } })`, 결과 중 우선순위가 가장 높은 후보와 같은 이름을 고른다. 기존 `{ name: 1 }` unique 인덱스를 그대로 쓴다(새 인덱스 없음). 문서 주석에 원본 `up(str[1][0])` + 파일 존재(`post.c:49-56`), OQ1 결정과 알려진 차이(첫 글자 밖 대문자가 든 이름)를 적는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T3.1·T3.3의 새 케이스가 통과한다
  - [x] 주입 방지 — `grep -cE '\$ne: null|\$gt|\$exists' packages/server/src/repo/mailRepository.test.ts`가 3 이상이고 `grep -cE '\$ne' packages/server/src/repo/characterRepository.findActiveByName.test.ts`가 1 이상이다
  - [x] 읽기 한도 — `mailRepository.test.ts`에 40/41통 케이스가 있다(Story 보고서에 케이스 이름)
  - [x] 새 인덱스 없음 — `git diff -U0 "$BASE" -- packages/server/src/repo/characterRepository.ts | grep -nE 'createIndex'`가 exit 1이고 출력이 없다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `characterRepository.ts` ≤ B + 30, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: f53d60dc3688a1d763256c46c4023e72fff9c53d
- **Commit**: `feat(server): 우편 저장소와 이름으로 캐릭터 찾기를 더한다`
  ```
  편지 한 통을 mails 컬렉션 문서 하나로 검증 뒤 바로 넣고, 받는
  사람별로 보낸 시각 순 40통까지 읽으며, 존재·개수 확인과 일괄 삭제를
  둔다. 필터에는 서버가 만든 받는 사람 id만 들어간다. 받는 사람 이름은
  첫 영문자를 대문자로 올린 이름부터 정확히 일치하는 삭제되지 않은
  캐릭터로 찾는다.

  Refs #37
  ```

### [x] Story 4: 서버 우편 도메인 — 우체국 판별·게이트·흐름
- **Type**: tdd
- **Goal**: `RPOSTO = 10`, 새 `mail/mailStore.ts`(저장소 계약과 부팅 조립 함수), 새 `mail/mailGates.ts`(순수 동기 게이트), 새 `mail/mailService.ts`(받는 사람 조회·우편함 상한·저장 흐름)를 원본 판정 순서대로 두고 가짜 저장소로 고정한다(G1·G2, D3·D4·D14, OQ2·OQ7).
- **Tasks**:
  - [x] T4.1 — Write failing table tests for mail gates against post.c lines
    - 새 `mail/mailGates.test.ts`(행마다 `line`, 기대 문구 리터럴). 다층 guard 원칙 — 각 거부는 앞 게이트를 모두 통과하는 입력으로 만든다:
      - 보내기 동기 게이트 `checkMailSendSync({ roomFlags, recipient })`: 우체국 아님 + 인자 없음 → `post.c:40` "여기는 우체국이 아닙니다."(우체국이 먼저), 우체국 + 인자 없음 → `post.c:45`, 우체국 + 인자 있음 → 통과.
      - 읽기·지우기 `checkPostOffice(roomFlags, 'read' | 'delete')`: 우체국 아님 → `post.c:14x`·`post.c:18x` "이곳은 우체국이 아닙니다."(보내기 문구 "여기는"과 다름), 우체국 → 통과.
      - `RPOSTO`는 10이고 비트 10만 켠 방은 우체국, 비트 11(RNOKIL)만 켠 방은 아니다.
  - [x] T4.2 — Write failing flow tests for mailService with a fake store
    - 새 `mail/mailService.test.ts`(가짜 `MailStore` — 메모리 배열, 호출 기록):
      - 시작 `composeMail(store, recipient)`: 없는 이름 → `post.c:5x` "그런 사용자는 없습니다."(조회 1회), 있는 이름 `kim` → `{ ok, recipient: 'Kim' }`(서버가 찾은 저장 이름), 자기 자신 이름 통과.
      - 확정 `sendMail(store, actor, { recipient, lines }, now)`: 없는 이름 → `post.c:5x`·저장 0회, `lines: []` → `mail:sent`·`countForRecipient`·`insertLetter` 0회(원본 "내용 없이 `.`"), 받는 사람 19통 → 저장 1회·`mail:sent`, 20통 → 포트 "그 사람의 우편함이 가득 찼습니다."·저장 0회(우체국·존재하는 받는 사람·내용 있는 편지에서), 저장 인자가 `{ recipientId: 찾은 _id, senderId: actor id, senderName: actor 이름, sentAt: now, lines }`.
      - 읽기 `readMail(store, characterId)`: 0통 → `post.c:15x` "받은 편지가 없습니다.", 2통 → `mail:letters{letters:[{ sender, sentAt(epoch ms), lines }]}` 보낸 순, 읽은 뒤 저장소 개수 그대로(지우지 않음).
      - 지우기 `deleteMail(store, characterId)`: 0통·3통 모두 `mail:deleted`, `deleteAllForRecipient` 1회.
      - 저장소 throw는 그대로 전파한다(로그·`internal` 응답은 핸들러 몫).
    - 새 `mail/mailStore.test.ts`: `createMailStore(mailRepo, characters)`가 `findActiveByName`은 캐릭터 저장소로, 나머지 다섯 메서드는 우편 저장소로 같은 인자를 넘긴다(가짜 두 객체, 호출 기록).
  - [x] T4.3 — Implement RPOSTO, MailStore, mailGates, and mailService
    - `world/roomFlags.ts`: `/** 우체국 방 — RPOSTO bit 10(mtype.h). 우편 명령의 진입 게이트(post.c:39·143·182). 기준 월드에서 방 1040 하나다. */`와 `export const RPOSTO = 10`(어둠 방 상수 뒤). 머리 주석의 RPOSTO 언급은 바꾸지 않는다.
    - `mail/mailStore.ts`: `interface MailStore { findActiveByName; insertLetter; listForRecipient; hasLetters; countForRecipient; deleteAllForRecipient }`(OQ7 — 이름 조회를 우편 저장소 묶음에 함께 둔다), `MailLetterInput`·`StoredLetter` 타입, `createMailStore(mails, characters)`.
    - `mail/mailGates.ts`: `hasFlag`(`world/door.js`)와 `MAIL_TEXT`로 두 게이트. 결과는 `{ ok: true } | { ok: false; message }`.
    - `mail/mailService.ts`: 네 흐름. 결과는 `{ ok: true; event: ServerEvent } | { ok: false; message: string }`. 시각은 인자로 받는다. 머리 주석에 판정 순서(①우체국 ②인자 ③받는 사람 ④우편함 ⑤저장), 확정이 같은 ①~③을 다시 탄다(D4), ④·⑤ 사이 경쟁은 근사(OQ2)를 적는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T4.1·T4.2의 새 케이스가 통과한다
  - [x] 원문 표 — `grep -cE "line: 'post\.c:[0-9]+'" packages/server/src/mail/mailGates.test.ts packages/server/src/mail/mailService.test.ts`의 합이 6 이상이고, `grep -cE "여기는 우체국이 아닙니다\.|이곳은 우체국이 아닙니다\." packages/server/src/mail/mailGates.test.ts`가 2 이상이다
  - [x] 우편함 경계 — `mailService.test.ts`에 19통 통과·20통 거부 케이스가 있다(Story 보고서에 케이스 이름)
  - [x] `grep -nE "export const RPOSTO = 10" packages/server/src/world/roomFlags.ts`가 1줄이다
  - [x] 순수 게이트 — `grep -nE "await|Promise|mailStore" packages/server/src/mail/mailGates.ts`가 exit 1이고 출력이 없다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `roomFlags.ts` ≤ B + 3, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령과 `liveWorldWiring.ts` 허용 주입 기준(추가 0줄)이 성립한다
- **Done**: e3c3ffa3090a605703a0993b92192ea98f8ad0f3
- **Commit**: `feat(server): 우편 판정 순서와 보내기·읽기·지우기 흐름을 더한다`
  ```
  우체국 방 플래그를 두고, 보내기는 우체국·받는 사람 인자·받는 사람
  존재·우편함 20통 순서로, 읽기·지우기는 우체국을 먼저 원문 문구로
  판정한다. 확정은 시작과 같은 판정을 다시 타고 빈 편지는 저장하지
  않는다. 읽어도 지우지 않으며 지우기는 편지가 없어도 같은 결과다.
  이름 조회를 우편 저장소 계약에 함께 묶는다.

  Refs #37
  ```

### [x] Story 5: 우편 핸들러·직렬 레인과 라우터 등록, 저장소 패스스루
- **Type**: tdd
- **Goal**: 새 `ws/handlers/mail.ts`가 동기 게이트를 그 자리에서 답하고 저장소 단계를 캐릭터별 직렬 레인에서 돌려 결과를 `sendToCharacter`로 보내며, `ws/mailDeps.ts`·`commandRegistryDeps.ts`·`router.ts`가 `mailStore`가 있을 때만 네 명령을 등록하고, `liveWorldWiringBundle.ts`→`liveWorldWiring.ts`가 `mailStore?`를 그대로 넘긴다(G2, D4·D8, OQ7).
- **Tasks**:
  - [x] T5.1 — Write failing handler tests for sync gates, lane results, and errors
    - 새 `ws/handlers/mail.test.ts`(`bankCommand.testutil.ts`의 가짜 `liveRegistry`·`resolveRoom`·`sendToCharacter`·logger 패턴을 새 `ws/handlers/mail.testutil.ts`로 옮겨 쓴다, 가짜 `MailStore`, 고정 시각):
      - 동기 거부(반환값 `error{rule_rejected, correlationId: id}`, 저장소 호출 0회): 우체국 밖 `mail:compose{recipient}` → `post.c:40`, 우체국 `mail:compose{}` → `post.c:45`, 우체국 밖 `mail:read`·`mail:delete` → "이곳은 우체국이 아닙니다.", 우체국 밖 `mail:send` → `post.c:40`.
      - 비동기 결과(반환 `undefined`, 레인 정착 뒤 `sendToCharacter` 1회): `mail:compose{recipient:'kim'}` → `mail:composing{recipient:'Kim'}`, 없는 이름 → `error{rule_rejected, '그런 사용자는 없습니다.', id}`, `mail:send` 시작 없이 바로 와도 같은 게이트(없는 이름 거부·저장 0회, D4), `mail:send{lines:[]}` → `mail:sent`·저장 0회, 20통 → 포트 문구, `mail:read` 0통·2통, `mail:delete` 0통.
      - 직렬 순서: 같은 캐릭터의 `mail:read`와 `mail:delete`를 연달아 보내면 읽기 결과(`mail:letters`)가 지우기보다 먼저 계산·송신된다(저장소 조회 Promise를 수동으로 풀어 확인). 다른 캐릭터 레인은 서로 막지 않는다.
      - 레인 가득 참(진행 1 + 대기 `BANK_LANE_MAX_QUEUED`) → 포트 "우편 일을 보고 있습니다. 잠시 후 다시 하세요." 동기 반환.
      - 대기 중 차례가 왔을 때 우체국을 떠났으면 그때 상태로 "여기는 우체국이 아닙니다."를 `sendToCharacter`로, 라이브 없음(세션 종료)이면 아무것도 보내지 않는다.
      - 저장소 throw → `error{internal, correlationId: id}` 송신, logger.error 1회이고 기록 객체에 `characterId`·`type`이 있으며 `JSON.stringify(기록)`에 편지 본문 문자열이 없다.
      - 라이브 미등록 → `error{internal}`. 다른 `type` → `undefined`.
  - [x] T5.2 — Implement the mail handler, mailDeps, and lane assembly
    - `ws/mailDeps.ts`: `MailHandlerDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'resolveRoom' | 'sendToCharacter' | 'logger'> & { store: MailStore; lane: BankLane; nowDate: () => Date }`, `assembleMailDeps(castDeps, store: MailStore | undefined): MailHandlerDeps | undefined`(없으면 `undefined`, 있으면 `createBankLane`으로 우편 전용 레인 1개를 만들고 `nowDate: () => new Date()`). 라우터 모듈을 import하지 않는다(순환 방지, `bankDeps.ts` 선례).
    - `ws/handlers/mail.ts`: `createMailHandler(deps)` — `command.type`으로 네 갈래를 나누는 팩토리 하나. 레인이 비면 동기 게이트를 그 자리에서 돌려 거부는 반환하고, 통과하면 비동기 작업을 레인에 넣고 `undefined`. 레인이 바쁘면 동기 단계째로 대기열에 넣는다(`bankCommand.ts` 구조). 내부 오류 문구 상수 `MAIL_INTERNAL_MESSAGE = '우편 일을 처리할 수 없습니다'`. 로그에 `lines`를 넣지 않는다.
  - [x] T5.3 — Pass mailStore through the wiring bundle and register mail commands
    - `liveWorldWiringBundle.ts`: 선택 필드 `readonly mailStore?: MailStore`와 JSDoc(우편 저장소·이름 조회 묶음, 없으면 우편 명령 미등록·편지 알림 없음, 3b가 같은 자리에 `boardStore?`를 더한다 — post-office-mail D8). `import type { MailStore } from '../mail/mailStore.js'`.
    - `liveWorldWiring.ts`(정확히 3줄 추가): 인터페이스 `objectTemplates` 필드 바로 뒤에 `/** 우편 저장소 — 묶음 값 그대로(없으면 우편 명령 미등록, D8). */`와 `readonly mailStore?: LiveWorldWiringBundle['mailStore']`, 반환 객체 `objectTemplates:` 줄 바로 뒤에 `mailStore: bundle.mailStore,`.
    - `commandRegistryDeps.ts`: import 한 줄, Pick에 `| 'mailStore'`, 반환 객체 `save:` 줄 바로 뒤에 `mail: assembleMailDeps(wiring.castDeps, wiring.mailStore),`.
    - `router.ts`: import(`createMailHandler`, `type MailHandlerDeps`), `GameCommandDeps.mail?`(JSDoc 한 줄), `save` 블록 바로 뒤에 `if (deps?.mail !== undefined) { const mailHandler = createMailHandler(deps.mail); registry.set('mail:compose' | 'mail:send' | 'mail:read' | 'mail:delete', mailHandler) }`.
    - 새 `ws/router.mail.test.ts`: `mail` deps 없으면 네 명령이 `rejected{unknown_type}`, 있으면 핸들러로 디스패치, `mail:send{recipient:'a', lines:[<80바이트>], id:'x'}`는 `rejected{bad_payload, correlationId:'x'}`. `buildGameCommandDeps`에 `mailStore` 없는 묶음 → 결과 `mail`이 `undefined`, 있는 묶음 → 정의됨.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T5.1·T5.3의 새 케이스가 통과한다
  - [x] `grep -cE "'mail:(compose|send|read|delete)'" packages/server/src/ws/router.ts`가 4이다
  - [x] `liveWorldWiring.ts` 허용 주입 — 공통 지침 기준(추가 3줄·삭제 0줄·추가 줄 모두 `mailStore`)이 성립한다
  - [x] 항목 추가만 — `git diff -U0 HEAD -- packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/liveWorldWiringBundle.ts | grep -cE '^-[^-]'`가 0을 출력한다
  - [x] 로그 본문 미포함 — `mail.test.ts`에 기록 객체 직렬화 결과에 본문 문자열이 없다는 단언이 있다(Story 보고서에 케이스 이름)
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `router.ts` ≤ B + 11, `commandRegistryDeps.ts` ≤ B + 3, `liveWorldWiring.ts` ≤ B + 3, `liveWorldWiringBundle.ts` ≤ B + 10, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`plugin.ts`·`bank/` 포함)이 exit 0이고 출력이 없다
- **Done**: f4f15030f364cdbfd535d8a69e7f0810ff2b5e1e
- **Commit**: `feat(server): 우편 명령을 처리하고 저장소가 있을 때만 등록한다`
  ```
  우체국과 받는 사람 인자는 그 자리에서 판정하고, 받는 사람 조회와
  저장은 캐릭터별 직렬 레인에서 차례로 돌려 결과를 본인에게 보낸다.
  저장소 오류는 본문 없이 기록하고 내부 오류로 답한다. 우편 저장소를
  라이브 월드 묶음에서 명령 조립까지 그대로 넘기고, 없으면 우편
  명령을 등록하지 않는다.

  Refs #37
  ```

### [x] Story 6: 접속 편지 알림과 부팅 조립, 통합 테스트
- **Type**: tdd
- **Goal**: 새 `ws/mailNoticeWiring.ts`의 `withMailNotice`가 새 배치에서 우편함이 비어 있지 않으면 본인에게 `mail:waiting`을 진입 뷰 뒤에 한 번 보내고, `withWorldNotices`가 반환 직전에 이를 적용하며, `index.ts`가 `MailRepository`를 만들어 묶음에 싣는다. 실소켓·실 MongoDB로 오프라인 받는 사람 흐름을 고정한다(G1·G3, D5·D8).
- **Tasks**:
  - [x] T6.1 — Write failing tests for withMailNotice placement rules
    - 새 `ws/mailNoticeWiring.test.ts`(`worldNoticeWiring.test.ts`의 가짜 wiring 패턴, 수동으로 푸는 `hasLetters` Promise):
      - 새 배치 + 편지 있음 → 내부 `place`가 먼저 불리고, 조회가 풀린 뒤 본인에게 `{ type: 'mail:waiting' }` 1회(다른 캐릭터 0회).
      - 새 배치 + 편지 없음 → 송신 0회. rebind(배치 전 레지스트리에 있음) → 조회 0회·송신 0회.
      - 조회 reject → logger.error 1회(`characterId` 포함), 송신 0회, `place` 반환값·예외 흐름에 영향 없음.
      - 조회 중 레지스트리에서 빠짐(연결 종료) → 송신 0회.
      - `mailStore` 없는 wiring → 같은 참조를 돌려준다. 있으면 `liveWorldBinding.entry`의 `place` 밖 필드와 `lifecyclePort`·그 밖의 wiring 필드는 같은 참조다.
      - `withWorldNotices(wiring)` 결과에도 위 새 배치 + 편지 있음 동작이 나타난다(입장 공지와 함께).
  - [x] T6.2 — Implement withMailNotice and apply it inside withWorldNotices
    - `ws/mailNoticeWiring.ts`: `withMailNotice(wiring: LiveWorldWiring): LiveWorldWiring` — `wiring.mailStore`가 없으면 그대로. 감싼 `place`는 내부 호출 **전** `castDeps.liveRegistry.get(id) === undefined`로 새 배치를 판정하고, 내부 `place` 뒤 새 배치면 `hasLetters(id)`를 기다리지 않고 시작해 참이고 그때 레지스트리에 있으면 `castDeps.sendToCharacter(id, { type: 'mail:waiting' })`. 실패는 `safeLogError(castDeps.logger)`로만. 머리 주석에 원본 `init_ply`(`player.c:251-253`), 새 배치 기준이 입장 공지와 같음, 비동기라 `session:entered`·진입 뷰 뒤에 도착함(D5)을 적는다.
    - `worldNoticeWiring.ts`(+2 이하): import 한 줄, 반환 객체를 `withMailNotice({ … })`로 감싼다(여는 줄·닫는 줄만 바뀐다).
  - [x] T6.3 — Create MailRepository at boot and put mailStore in the bundle
    - `index.ts`: `const mails = new MailRepository(conn.db)`, 기존 `Promise.all([...])`에 `mails.init()`, 묶음에 주석 한 줄과 `mailStore: createMailStore(mails, characters),`.
    - `mongoSocketHarness.testutil.ts`(항목 추가만): `createMongoRepos`가 `mails: MailRepository`를 만들고 `init()`하며 `MongoRepos`에 싣는다. `buildMongoSocketApp`에 마지막 선택 인자 `mail?: { readonly store: MailStore }`를 더해 주면 묶음에 `mailStore`를 싣는다(주지 않으면 지금과 같다).
  - [x] T6.4 — Add live-world integration tests for offline mail delivery
    - 새 `ws/mailLiveWorld.integration.test.ts`(`mongoSocketHarness.testutil.ts`, 방 2개 — 우체국(flags 비트 10)·일반 방, 계정 A·B):
      - A만 접속(우체국) → `철수` 대신 B의 이름으로 `mail:compose` → `mail:composing{recipient: B 이름}` → `mail:send{lines:['안녕', '', '  들여쓰기']}` → `mail:sent`, `repos.db.collection('mails')`에 1건(SaveEngine flush 없이 — `saveEngine.shutdown()` 호출 전).
      - B 접속(우체국 방) → `session:entered`와 진입 뷰(`character:stats`·`inventory:snapshot{entry}`) **뒤**에 `mail:waiting` 1회. B `mail:read` → `mail:letters` 1통(`sender` = A 이름, `lines` 그대로). B `mail:delete` → `mail:deleted`. B 재접속(새 배치) → `mail:waiting` 없음(`nextOfType` 대기 시간 안에 오지 않음).
      - B가 일반 방에서 `mail:read` → `error{rule_rejected, '이곳은 우체국이 아닙니다.'}`.
      - `mail` 인자 없이 조립한 앱에서 `mail:read` → `error{unknown_type}`.
- **Completion Criteria**:
  - [x] `pnpm --filter server test`가 exit 0이고 T6.1·T6.4의 새 케이스가 통과한다
  - [x] `git diff -U0 "$BASE" -- packages/server/src/ws/worldNoticeWiring.ts | grep -cE '^-[^-]'`가 2 이하이고, `wc -l packages/server/src/ws/worldNoticeWiring.ts`가 B + 2 이하다
  - [x] testutil 항목 추가만 — `git diff -U0 HEAD -- packages/server/src/ws/mongoSocketHarness.testutil.ts | grep -cE '^-[^-]'`가 변경 줄(시그니처·`Promise.all`·반환 객체 줄)만큼이고 그 줄 목록을 Story 보고서에 적는다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다(기존 `worldNoticeWiring.test.ts`·mongo 하네스 사용 테스트가 그대로 통과한다)
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`가 exit 0이다
  - [x] 줄 수 기준 `index.ts` ≤ B + 12, `mongoSocketHarness.testutil.ts` ≤ B + 8, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`plugin.ts`·`sessionFsm.ts`·`assembleDeathSeams.ts` 포함)이 exit 0이고 출력이 없으며, `liveWorldWiring.ts` 허용 주입 기준이 성립한다
- **Done**: 758af5574df04a64e277d0027d5bddadb7a98eec
- **Commit**: `feat(server): 접속할 때 편지 알림을 보내고 우편 저장소를 조립한다`
  ```
  새로 배치된 캐릭터의 우편함이 비어 있지 않으면 진입 화면 뒤에 본인
  에게 편지 알림을 한 번 보낸다. 재연결은 알리지 않고, 조회 실패는
  기록만 하며, 조회 중 연결이 끊기면 보내지 않는다. 부팅 때 우편
  저장소를 만들어 인덱스를 보장하고 라이브 월드 묶음에 싣는다.

  Refs #37
  ```

### [x] Story 7: 클라이언트 우편 결과 문구와 입력 해석
- **Type**: tdd
- **Goal**: 새 `components/describeMailEvent.ts`가 우편 이벤트 다섯을 원문 문구로(편지 머리는 `ctime` 형식·`Asia/Seoul`) 그리고, 새 `commandLine/interpretMailCommand.ts`가 `편지보내기`·`편지받기`·`편지삭제`를 SOV로 해석한다(G2, D9·D10, 스펙 §3.6).
- **Tasks**:
  - [x] T7.1 — Write failing tests for describeMailEvent against post.c lines
    - 새 `components/describeMailEvent.test.ts`(행마다 `line`, 리터럴 기대값):
      - `post.c:60-61` `mail:composing` → `"편지 내용을 입력하십시요. 문장처음에 [.]을 치시면 편지쓰기를 종료합니다.\n각 행은 80자를 넘길 수 없습니다."`, `post.c:9x` `mail:sent` → "편지를 보냈습니다.", `post.c:18x` `mail:deleted` → "편지가 삭제되었습니다.", `player.c:252` `mail:waiting` → "*** 우체국에 편지가 와있습니다.".
      - `post.c:97-108`·`:155-161` `mail:letters` 1통(`sentAt` = 2026-12-21T01:02:03Z, `Asia/Seoul` 10:02:03) → `"---\n철수 (Mon Dec 21 10:02:03 2026)님에게서의 편지:\n\n안녕\n\n  들여쓰기"`. 2통 → 두 블록 사이에 빈 줄 하나(`"…\n줄1\n\n---\n영희 (…)님에게서의 편지:\n\n줄2"`).
      - `ctime` 형식: 한 자리 날짜는 공백 채움(`Tue Dec  1 …`), 시각 0시 `00:00:00`, UTC 15:00 → 서울 다음 날 0시(날짜·요일 넘김). 원본 머리가 `ctime`의 끝 줄바꿈을 지우는지 iconv 출력(`post.c:97-108`)으로 확인해 보고서에 적고, 지우지 않으면 기대값을 원본대로 고친다.
      - 다른 이벤트 → `undefined`. `describeEvent`를 거쳐도 같은 결과.
    - 새 `components/EventLog.mail.test.tsx`: `mail:letters`·`mail:composing` 행의 `<code>`가 `pre-wrap`이고 빈 줄·앞 공백이 보존된다.
  - [x] T7.2 — Implement describeMailEvent and delegate from describeEvent
    - `describeMailEvent(event): string | undefined` — 문구는 `MAIL_TEXT`, 날짜는 `Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', … }).formatToParts`로 `Www Mmm dd hh:mm:ss yyyy`를 조립한다(`dd`는 공백 채움 2칸).
    - `describeEvent.ts`: import 한 줄, 기존 위임 줄 묶음 끝에 `const mailText = describeMailEvent(event)` / `if (mailText !== undefined) return mailText` 두 줄. `EventLog.tsx`: `MULTILINE_EVENT_TYPES`에 `'mail:composing',`·`'mail:letters',` 두 줄.
  - [x] T7.3 — Write failing SOV tests for mail command interpretation
    - 새 `commandLine/interpretMailCommand.test.ts`(`interpretCommandLine` 경유): `철수 편지보내기` → `{type:'mail:compose', recipient:'철수'}`, `Kim 편지보내기` → `recipient:'kim'`(토크나이저 소문자화, 서버가 대문자화), `철수 2 편지보내기` → `recipient:'철수'`(서수 무시), `철수 영희 편지보내기` → `recipient:'철수'`(첫 인자), `편지보내기` → `{type:'mail:compose'}`(`recipient` 키 없음), `편지` 접두는 동사 표 접두 규칙대로(동사 표가 고르는 handler를 따른다 — 기대값은 `resolveVerbEntry('편지')` 결과로 보고서에 적는다), 65자 이름 → 64자로 잘라 보냄, `편지받기`·`아무개 편지받기` → `{type:'mail:read'}`, `편지삭제`·`다 편지삭제` → `{type:'mail:delete'}`. 모든 `command` 결과가 `clientCommandSchema.safeParse` 성공(fast-check: 한글·ASCII·숫자·`#` 단어 0~4개 + ` 편지보내기`).
  - [x] T7.4 — Implement interpretMailCommand and add three HANDLERS rows
    - 새 `commandLine/interpretMailCommand.ts`: `interpretMailCommand(handler: 'postsend' | 'postread' | 'postdelete', parsed)`. 이름 금지 문자가 든 첫 인자는 해석기에서 지운 뒤 비면 인자 없음으로 보낸다(정상 입력에서 `bad_payload`가 나지 않게 — 서버가 "누구한테…"로 답한다).
    - `interpretCommandLine.ts`: import 한 줄, `HANDLERS`의 `['ignore', interpretIgnoreCommand],` 바로 뒤에 `['postsend', …]`·`['postread', …]`·`['postdelete', …]` 세 행. 함수 본문은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T7.1·T7.3의 새 케이스가 통과한다
  - [x] 원문 표 — `grep -cE "line: '(post|player)\.c:[0-9-]+'" packages/client/src/components/describeMailEvent.test.ts`가 5 이상이다
  - [x] 결정적 날짜 — `grep -nE "Asia/Seoul" packages/client/src/components/describeMailEvent.ts`가 1줄 이상이고, 테스트가 고정 `sentAt` 리터럴만 쓴다(`grep -nE "Date\.now|new Date\(\)" packages/client/src/components/describeMailEvent.test.ts`가 exit 1이고 출력이 없다)
  - [x] `git diff -U0 HEAD -- packages/client/src/commandLine/interpretCommandLine.ts`에서 `grep -cE '^\+[^+]'`가 4, `grep -cE '^-[^-]'`가 0을 출력한다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 줄 수 기준 `interpretCommandLine.ts` ≤ B + 4, `describeEvent.ts` ≤ B + 3, `EventLog.tsx` ≤ B + 2, 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령(`oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`interpretItemUseCommand.ts` 포함)이 exit 0이고 출력이 없다
- **Done**: 5cfeb0febff44ea7a98de5fe904ae9011533aa29
- **Commit**: `feat(client): 우편 결과 문구를 그리고 편지 명령을 해석한다`
  ```
  쓰기 안내·보냄·지움·편지 알림을 원문으로, 편지 목록은 통마다 구분선과
  보낸이·날짜 머리를 붙여 그린다. 날짜는 원본 ctime 형식을 서울 시간대로
  쓴다. 편지보내기는 첫 인자를 받는 사람으로, 편지받기·편지삭제는 인자
  없이 우편 명령으로 바꾼다.

  Refs #37
  ```

### [x] Story 8: composer 순수 상태기계
- **Type**: tdd
- **Goal**: 새 `commandLine/composer.ts`(시작 이벤트 → 갈래 상태 표, 갈래 처리기 표, 공통 초기화)와 새 `commandLine/composerMail.ts`(우편 갈래)가 줄 모으기를 React 없이 표로 정의한다. 3b는 `board:composing` 행과 게시판 갈래 파일만 더한다(G4, D6·D7, OQ4·OQ5).
- **Tasks**:
  - [x] T8.1 — Write failing transition-table tests for the composer
    - 새 `commandLine/composer.test.ts` — 행마다 `{ name, from, input, to, effects, prompt }` 표(`it.each`):
      - idle + `mail:composing{recipient:'철수'}` → `mail{recipient:'철수', lines:[]}`, 자리표시 "-: ".
      - idle + `mail:sent`·`world:room` 등 시작 이벤트가 아닌 이벤트 → idle(변화 없음).
      - idle + 줄 → `consumed: false`(composer가 줄을 받지 않음).
      - `mail` + `.` → effects `[send mail:send{recipient, lines}]`, idle. `mail` + `.나머지` → 같은 송신(나머지 버림, `post.c:91-95`). 줄 0개에서 `.` → `lines: []` 송신.
      - `mail` + `안녕` → `lines:['안녕']`, 자리표시 ": ". `mail` + `''` → 빈 줄 추가. `mail` + `'  들여쓰기  '` → 앞뒤 공백 보존. `mail` + `' .'` → 끝이 아니라 줄 `' .'` 추가(첫 글자만 본다).
      - 정규화(D7): `'a\u0007b'` → `'ab'`, `'\u200B'` → `''`, ZWJ 보존, ASCII 80자 → 79자, 한글 40자 → 39자, `'a'` + 한글 39자 → 그대로(79바이트).
      - 상한: 39줄 + 줄 → 40줄. 40줄 + 줄 → 상태 그대로, effects `[notice "편지가 너무 깁니다. 줄 처음에 [.]을 치면 보냅니다."]`. 40줄 + `.` → 40줄 송신.
      - `mail` + `mail:composing{recipient:'영희'}` → `mail{recipient:'영희', lines:[]}`(새 시작이 덮는다).
      - 어느 상태든 `resetComposer()` → idle(모은 줄 버림).
      - 취소 줄 없음(OQ5): `mail` + `!!` → 줄 `'!!'` 추가.
    - 같은 파일 fast-check: 임의 줄 배열을 넣고 `.`로 끝내면 송신 명령이 `clientCommandSchema.safeParse`를 통과하고 `lines.length ≤ 40`, 모든 줄 `legacyByteWidth ≤ 79`.
    - 표 구조 고정: `COMPOSER_START_TABLE`의 키 집합이 `['mail:composing']`, `COMPOSER_BRANCHES`의 키 집합이 `['mail']`(3b가 행을 더할 때 이 단언을 함께 고친다).
  - [x] T8.2 — Implement composer.ts tables and the mail branch in composerMail.ts
    - `composer.ts`: `type ComposerState = { kind: 'idle' } | MailComposerState`, `type ComposerEffect = { kind: 'send'; command: ClientCommand } | { kind: 'notice'; message: string }`, `interface ComposerBranch<S> { onLine(state: S, line: string): ComposerStep; prompt(state: S): string; hint(state: S): string }`, `COMPOSER_START_TABLE: { readonly [T in ComposerStartType]: (event: Extract<ServerEvent, { type: T }>) => ComposerState }`, `COMPOSER_BRANCHES`, `startComposer(state, event): ComposerState`(시작 이벤트가 아니면 같은 참조), `feedLine(state, line): ComposerStep`(`{ state, effects, consumed }`), `composerPrompt(state)`, `composerHint(state)`, `resetComposer()`. 머리 주석에 3b가 더할 자리(표 행·갈래 파일·`ComposerState` 합집합)와 공통 규칙(초기화·별칭·대기열 우회는 훅 몫)을 적는다. 200줄 미만.
    - `composerMail.ts`: `MailComposerState = { kind: 'mail'; recipient: string; lines: readonly string[] }`, 우편 갈래 처리기 — `stripForbiddenChatChars` → `truncateLegacyBytes(…, MAIL_LINE_MAX_BYTES)`, 40줄 상한 안내(`MAIL_TEXT`), 자리표시 "-: "(첫 줄 전)·": ", 상태 힌트 `"<recipient>에게 편지를 쓰는 중 (<n>/40줄)"`(포트 문구).
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T8.1의 새 케이스가 통과한다
  - [x] 표 기반 — `grep -cE "it\.each" packages/client/src/commandLine/composer.test.ts`가 1 이상이고 표 행이 20개 이상이다(Story 보고서에 행 이름 목록)
  - [x] 순수 모듈 — `grep -nE "from 'react'|from '\.\./(transport|components)/|setTimeout" packages/client/src/commandLine/composer.ts packages/client/src/commandLine/composerMail.ts`가 exit 1이고 출력이 없다
  - [x] `wc -l packages/client/src/commandLine/composer.ts`가 200 미만이다
  - [x] 기존 테스트 파일 무변경 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 새 파일은 각각 400줄 미만이다
  - [x] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Done**: 35e7b7c411d78f57ee7e4e25b8019985e6ac2f4c
- **Commit**: `feat(client): 여러 줄 입력을 모으는 상태기계를 더한다`
  ```
  서버의 쓰기 허락 이벤트로 시작하는 줄 모으기를 시작 이벤트와 갈래
  처리기 표로 둔다. 우편 갈래는 점으로 시작하는 줄에서 모은 줄을 확정
  명령 하나로 보내고, 그 밖의 줄은 금지 문자를 지운 뒤 79바이트에서
  글자 경계로 잘라 40줄까지 모은다. 빈 줄과 들여쓰기는 남긴다.

  Refs #37
  ```

### [x] Story 9: composer 훅과 입력란·명령 대기열 연결
- **Type**: tdd
- **Goal**: 새 `commandLine/useComposer.ts`가 이벤트 로그에서 시작 이벤트를 받아 composer를 돌리고 세션 단계·연결이 바뀌면 초기화하며, `App`이 composer 활성 중 입력란 줄을 composer로 보내고 명령 대기열을 끄며(`active` false), `CommandInput`이 자리표시·빈 줄 제출·상태 힌트를 받는다(G4, D6, OQ6).
- **Tasks**:
  - [x] T9.1 — Write failing hook tests for useComposer start, reset, and effects
    - 새 `commandLine/useComposer.test.tsx`(`renderHook`, 가짜 `send`·`notice`): 마운트 시 이미 로그에 있던 `mail:composing`은 무시(재생 없음), 새 seq의 `mail:composing` → `active` true·`prompt` "-: ", `submitLine('안녕')` → `prompt` ": "·`send` 0회, `submitLine('.')` → `send` 1회(`mail:send{recipient, lines:['안녕']}`)·`active` false, 40줄 뒤 줄 → `notice` 1회, `resetKey` 변경 → `active` false·이후 `.`에도 송신 0회, StrictMode 이중 effect에서도 시작 1회.
  - [x] T9.2 — Implement useComposer over the event log with a seq cursor
    - `useComposer({ events, resetKey, send, notice }) → { active, prompt, hint, submitLine }`. 커서 ref는 첫 렌더의 최대 seq로 시작하고, `events`가 바뀌면 커서 뒤 이벤트를 순서대로 `startComposer`에 넣는다. `resetKey`가 바뀌면 `resetComposer()`. `submitLine`은 `feedLine` 결과의 effects를 차례로 `send`·`notice`로 실행한다.
  - [x] T9.3 — Route command input through the composer before the command queue
    - `CommandInput.tsx`: 선택 props `placeholder?: string`, `allowEmpty?: boolean`(참이면 빈 줄도 제출), `hint?: string`(입력란 위 한 줄). 기본값에서 지금과 같은 동작.
    - `App.tsx`: `const composer = useComposer({ events: snapshot.events, resetKey: \`${snapshot.status}|${phase}|${snapshot.session.characterId ?? ''}\`, send: (command) => client.send(command), notice: (message) => client.rejectLocally(message) })`, `useCommandQueue`의 `active`를 `<기존 active> && !composer.active`로, `<CommandInput onSubmit={composer.active ? composer.submitLine : submitCommandLine} placeholder={composer.prompt} allowEmpty={composer.active} hint={composer.hint} …/>`. `SayInput`·`ActionBar`·`RoomPanel` 경로는 바꾸지 않는다. (T1.1에서 대기열 API 이름이 달랐으면 실제 이름을 쓴다.)
  - [x] T9.4 — Add App tests for composing, queue bypass, and reset
    - 새 `App.mail.test.tsx`(`test/appHarness.testutil.ts`, `vi.useFakeTimers` + `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`):
      - `철수 편지보내기` → `mail:compose{recipient:'철수'}` 한 프레임. `mail:composing{recipient:'철수'}` 수신 → 입력란 자리표시 "-: ", 안내 두 줄이 로그에 보임. `안녕`·빈 줄(Enter만)·`사과 버려`(명령처럼 보이는 줄) 입력 → 프레임 0개. `.` → `mail:send{recipient:'철수', lines:['안녕', '', '사과 버려']}` 한 프레임, 이후 `사과 버려` → `item:drop` 프레임(명령 해석 복귀).
      - OQ6: 줄임말 `ㅁ` = `철수 편지보내기;사과 버려` 정의(`alias:table{sync}`) 뒤 `ㅁ` → 즉시 `mail:compose`, 100ms 전에 `mail:composing` 수신 → 타이머를 1000ms 진행해도 `item:drop` 프레임 없음(대기 조각 버림). `mail:composing` 전에 친 `사과 버려` → `item:drop`으로 해석된다.
      - composer 활성 중 줄임말 이름과 같은 줄 `ㅁ` → 펼치지 않고 줄로 모인다.
      - composer 활성 중 소켓 `onclose` → 재진입 뒤 `.`가 `mail:send`를 보내지 않는다(초기화). `mail:send` 뒤 서버 `error{rule_rejected, '그 사람의 우편함이 가득 찼습니다.'}` → 배너 표시, composer idle(OQ4 — 초안 버림).
      - 40줄 모은 뒤 줄 → 배너 "편지가 너무 깁니다. 줄 처음에 [.]을 치면 보냅니다.", 프레임 0개.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T9.1·T9.4의 새 케이스가 통과한다
  - [x] 기존 App·입력 테스트 회귀 없음 — `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx'`의 출력이 없다(`CommandInput.test.tsx`의 빈 입력 차단, `App.aliases.test.tsx`의 대기열 동작이 그대로 통과한다)
  - [x] 대기열·`wsClient` 무변경 — 공통 지침의 무변경 파일 diff 0 명령(`commandQueue.ts`·`useCommandQueue.ts`·`expandAlias.ts`·`wsClient.ts`·`SayInput.tsx` 경로 포함)이 exit 0이고 출력이 없다
  - [x] `grep -nE "useComposer" packages/client/src/App.tsx`가 2줄 이상이다(import·호출)
  - [x] 프로토콜 번호 — `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] 줄 수 기준 `App.tsx` ≤ B + 16, `CommandInput.tsx` ≤ B + 12, 새 파일은 각각 400줄 미만이다
- **Done**: cb9339c94abd7abb9fbcc6289e478a5210a0fa82
- **Commit**: `feat(client): 편지 쓰기 동안 입력란 줄을 모아 한 번에 보낸다`
  ```
  쓰기 허락을 받으면 입력란 줄을 명령으로 해석하지 않고 모으며, 줄임말
  펼치기와 명령 대기열을 끄고 남은 조각을 버린다. 자리표시와 모은 줄
  수를 보여 주고 빈 줄도 받는다. 연결이나 세션 단계가 바뀌면 모은 줄을
  버리고, 확정 뒤에는 거부되어도 초안을 남기지 않는다.

  Refs #37
  ```

### [ ] Story 10: 기준 문서 갱신
- **Type**: config
- **Goal**: 새 기준 문서 `docs/specs/mail.md`가 우편 판정·저장·와이어·composer 계약(3b가 갈래를 더하는 자리)·결정·OQ 결정·알려진 차이를 담고, 관련 기준 문서와 용어집이 구현에 맞는다(스펙 §3.11·§7).
- **Tasks**:
  - [ ] T10.1 — Write docs/specs/mail.md as the mail reference document
    - 절: 개요(#37 3a, 범위 밖 — 게시판 3b·패거리 공지 토픽 4·사용자정보 편지 줄·DM 메모장), 판정 표(원본 줄 번호·문구, 동기/레인 분담, 포트 문구 3개), 저장(`mails` 문서·인덱스·즉시 쓰기·SaveEngine 밖·필터 규칙·되돌림 `db.mails.drop()`·soft-delete 뒤 남는 편지), 받는 사람 찾기(OQ1 후보 순서·알려진 차이), 와이어(명령 4종·이벤트 5종, `PROTOCOL_VERSION` 값과 D11 재번호), 편지 알림(새 배치·rebind 제외·도착 순서), composer 계약(시작 이벤트 표·갈래 처리기 인터페이스·effects·공통 규칙·OQ6 대기열 규칙 — 3b가 더할 자리), 결정 표(유효한 D1~D14와 이 계획의 OQ 결정 이전), 원본과의 알려진 차이(원자 삽입으로 동시 쓰기 섞임·반쪽 편지 없음, 상한, 깨진 바이트 제거, 첫 글자 밖 대문자 이름, 우편함 상한 근사, 직렬 레인).
  - [ ] T10.2 — Record the protocol bump and mail link in transport-protocol.md
    - `PROTOCOL_VERSION` 줄을 새 값으로, 이력에 한 문단(우편 명령·이벤트), `mail.md` 링크 한 줄. 상세는 넣지 않는다(D13). 변경 전·후 줄 수를 보고서에 적는다.
  - [ ] T10.3 — Update persistence, save-policy, social-chat, and glossary docs
    - `persistence.md`: 리포지토리 목록에 `MailRepository`(컬렉션·인덱스·검증·즉시 쓰기)와 `CharacterRepository.findActiveByName`. `save-policy.md`: 저장 경로 표에 "우편 — 즉시 단일 문서 쓰기(SaveEngine 밖)" 한 행. `social-chat.md` 관련 문서에 `mail.md` 링크 한 줄. `glossary.md`: 우체국(RPOSTO, 방 1040)·편지(`mails` 문서, `편지보내기`·`편지받기`·`편지삭제`) 두 행.
- **Completion Criteria**:
  - [ ] `test -f docs/specs/mail.md`가 exit 0이고 `grep -cE "mail:(compose|send|read|delete|composing|sent|letters|deleted|waiting)" docs/specs/mail.md`가 9 이상이다
  - [ ] `grep -nE "COMPOSER_START_TABLE|갈래" docs/specs/mail.md`와 `grep -nE "OQ6" docs/specs/mail.md`가 각각 1줄 이상이다
  - [ ] `grep -oE "PROTOCOL_VERSION = [0-9]+" docs/specs/transport-protocol.md`의 숫자가 `packages/shared/src/protocol/version.ts`의 값과 같고, `grep -nE "mail\.md" docs/specs/transport-protocol.md docs/specs/social-chat.md`가 파일마다 1줄 이상이다
  - [ ] `grep -nE "MailRepository" docs/specs/persistence.md`·`grep -nE "우편" docs/specs/save-policy.md`·`grep -nE "우체국" docs/glossary.md`가 각각 1줄 이상이다
  - [ ] 줄 수 기준 `transport-protocol.md` ≤ B + 3, `social-chat.md` ≤ B + 2, `persistence.md` ≤ B + 8, `save-policy.md` ≤ B + 3, `glossary.md` ≤ B + 2, `mail.md` < 400
  - [ ] `git diff --name-only HEAD`가 `docs/specs/` 아래 파일과 `docs/glossary.md`만 출력한다(코드 무변경). 직전 Story 진행 표시로 `docs/topics/post-office-mail/implementation-plan.md`가 함께 나올 수 있으며 이는 허용한다
  - [ ] 공통 지침의 무변경 파일 diff 0 명령이 exit 0이고 출력이 없다
- **Commit**: `docs(specs): 우편 기준 문서를 더하고 관련 문서를 갱신한다`
  ```
  우편 기준 문서에 판정 순서와 원문 문구, 편지 저장과 되돌림, 받는
  사람 찾기 규칙, 와이어, 접속 알림, 여러 줄 입력 상태기계 계약과
  원본과의 차이를 적는다. 프로토콜 문서에 올린 번호와 이력, 링크를
  더하고 저장 문서와 용어집을 맞춘다.

  Refs #37
  ```

## 스펙 Open Questions 처리

| # | 결정 | 근거 |
|---|---|---|
| OQ1 영문 이름 대소문자 | 포트 생성은 대소문자를 고치지 않는다. `findActiveByName`은 후보 `[첫 ASCII 대문자화(ASCII 소문자화(name)), name, ASCII 소문자화(name)]`(중복 제거, 앞이 우선)를 `$in`으로 기존 `{ name: 1 }` unique 인덱스에서 정확 일치로 찾고, 여러 개면 우선순위가 높은 후보를 고른다. 대소문자 무시 콜레이션 인덱스는 두지 않는다. 첫 글자 밖에 대문자가 있는 이름(`KIM`)은 입력란에서 찾을 수 없으며 기준 문서에 알려진 차이로 적는다. 기준: T3.3 | `ws/fsm/sessionDeciders.ts:147-154` `createNameSchema`는 금지 문자 검사·`trim`·길이만 하고 대소문자를 바꾸지 않는다. 입력란 토크나이저는 ASCII를 늘 소문자화한다(`commandLine/tokenizeCommandLine.ts:33-36,78`, 원본 `lowercize`) — 원본은 소문자화 뒤 `up(str[1][0])`(`post.c:49-56`)이라 원본 규칙만 쓰면 포트에서 소문자로 만든 `kim`을 찾지 못한다. unique 인덱스는 대소문자를 구분해 `Kim`·`kim`이 함께 있을 수 있으므로 콜레이션 조회는 모호해진다. `$in` 후보는 서버가 만든 문자열 배열이라 연산자 주입 경로가 없다 |
| OQ2 상한 숫자·정확성 | 스펙 값(우편함 20통·읽기 40통·편지 40줄·줄 79바이트)을 그대로 두고 우편함 상한은 근사로 둔다. 같은 보낸이의 경쟁은 캐릭터별 직렬 레인(Story 5)이 없앤다 | 넘침은 서로 다른 보낸이가 같은 순간 보낼 때만 생기고 그 수만큼으로 한정된다. 읽기 한도 40통이 넘친 편지를 덮는다(D3). 정확히 지키려면 트랜잭션이나 받는 사람별 카운터 문서가 필요해 저장 계층이 커진다. 인바운드 유량 상한(초당 10, `ws-rate-limit.md`)이 한 보낸이의 반복을 다시 묶는다 |
| OQ3 실시간 알림 | 보내지 않는다(스펙 기본값). 접속 때 알림만 둔다 | 원본에 없다(`player.c:251-253`만 있음). 접속 중 알림은 받는 사람 세션 조회·송신 경로를 보내기 흐름에 더하는 원본 밖 기능이라 후속 이슈로 둔다 |
| OQ4 확정 실패 때 초안 | 버린다. composer는 `.` 송신과 동시에 idle이 되고, 거부는 오류 배너로만 보인다. 초안 보존은 #62(편집기)와 함께 정한다. 3b도 같은 답을 쓴다. 기준: T9.4 | 서버는 무상태 확정(D4)이라 거부 응답과 초안을 잇는 상관 상태가 composer에 생기면 3b 갈래까지 그 상태를 지고 가야 한다. 원본도 다 쓴 줄은 이미 파일에 있었고 되돌릴 수단이 없었다 |
| OQ5 우편 쓰기 취소 | 우편에는 취소 줄을 두지 않는다(원본 그대로). `!!`는 일반 줄로 모인다. 줄 없이 `.`을 치면 저장하지 않으므로 사실상 취소다. 기준: T8.1 | 원본 `postedit`는 `.`만 본다(`post.c:91-95`). 내용 없는 `.`은 원본에서도 아무것도 쓰지 않는다(스펙 §1.1.1 메모). `!!` 취소는 원본 게시판(`write_board`)의 규칙이라 3b 갈래에만 둔다 |
| OQ6 줄 모으기와 대기열 경쟁 | composer는 `mail:composing`을 이벤트 로그에서 처리한 렌더부터 줄을 모은다. 그 전에 친 줄은 명령 대기열로 가서 명령으로 해석된다. composer가 시작되면 `useCommandQueue`의 `active`를 false로 내려 대기 중인 사용자 줄·줄임말 조각과 타이머를 버리고, composer가 끝나 `active`가 다시 true가 되어도 되살리지 않는다. composer 활성 중 입력란 줄은 별칭 확장·대기열·`interpretCommandLine`을 거치지 않는다. 3b는 이 규칙을 그대로 쓴다. 기준: T9.4, 착수 대조: T1.1 | command-aliases 계획 Story 8의 `useCommandQueue({ aliases, active, run }) → submit` 계약이 "`active`가 false가 되면 남은 줄과 타이머를 비우고 다시 true가 돼도 되살리지 않음"(T8.2)을 정한다 — 대기열 API를 넓히지 않고 기존 입력으로 비우기를 얻는다. worktree `muhan.worktrees/command-aliases`는 Story 4 진행 중이라 `commandQueue.ts`·`useCommandQueue.ts`가 아직 없다(2026-12-21 확인). 그래서 아래 가정 표를 두고 T1.1이 병합된 실제 코드와 대조한다 |
| OQ7 이름 조회 주입 경로 | `MailStore`에 `findActiveByName`을 함께 둔다(스펙 기본안). 부팅이 `createMailStore(mails, characters)`로 두 저장소를 묶어 `LiveWorldWiringBundle.mailStore`에 싣는다. `LiveWorldWiring`에 `characterRepo`를 노출하지 않는다 | `LiveWorldWiringBundle.characterRepo`는 `findById`·`hydrateInventory` 두 메서드로 좁혀진 진입 seam이다(`liveWorldWiringBundle.ts:37-40`). 여기에 이름 조회를 더하면 진입 계약이 넓어지고 테스트 조립 전부가 영향을 받는다. 우편만 쓰는 조회는 우편 묶음 안에 두면 `mailStore`가 없는 조립에서 함께 사라져 등록·미등록이 한 필드로 갈린다. 3b의 `boardStore?`도 같은 방식으로 자기 조회를 묶을 수 있다 |

## command-aliases 대기열 API 가정 (T1.1에서 대조)

develop에는 아직 없고 command-aliases 계획(develop `docs/topics/command-aliases/implementation-plan.md` Story 5·8)과 worktree 진행 상태(Story 1~3 커밋, Story 4 진행)를 근거로 한 가정이다.

| # | 가정 | 근거(계획) | 어긋나면 |
|---|---|---|---|
| A1 | `packages/client/src/commandLine/useCommandQueue.ts`가 `useCommandQueue({ aliases, active, run }): (line: string) => void`를 내보낸다 | Story 8 T8.3 | 실제 이름·인자를 보고서에 적고 T9.3을 그 이름으로 쓴다 |
| A2 | `App.tsx`가 `const submitCommandLine = useCommandQueue({ aliases: snapshot.aliases, active, run: runCommandLine })`로 입력란 제출을 대기열에 보내고, `active`는 `snapshot.status === 'ready'`이고 `phase`가 `entered`·`resumed`일 때 참이다 | Story 8 T8.4 | composer 조건을 실제 `active` 식에 `&& !composer.active`로 붙인다 |
| A3 | `active`가 false가 되면 대기 줄·조각과 타이머를 비우고, 다시 true가 되어도 되살리지 않는다 | Story 8 T8.2·T8.3 | 성립하지 않으면 Story 1을 멈추고 알린다(대기열 파일은 이 토픽 동결 목록이다) |
| A4 | 대기열 앞에서 줄을 가로채도 대기열 내부를 고칠 필요가 없다 — `CommandInput`의 `onSubmit`을 composer 활성 여부로 고른다 | Story 8 T8.4(입력란 제출만 대기열로) | 입력란 연결 지점이 다르면 그 지점 앞에서 고른다 |
| A5 | `WsClientSnapshot.aliases`가 있고 `alias:table`로 바뀐다. composer는 이 값을 읽지 않는다 | Story 5 T5.4 | 영향 없음(App 테스트 픽스처만 맞춘다) |
| A6 | `legacyByteWidth`·`truncateLegacyBytes`가 `shared/protocol` 배럴로 재노출된다 | Story 1 T1.6, worktree `packages/shared/src/naming/legacyByteWidth.ts` 존재 확인 | `shared`에서 import 경로를 실제 노출 경로로 쓴다 |

## 스펙과 다르게(또는 더 구체적으로) 정한 점

| 항목 | 스펙 | 계획 | 이유 |
|---|---|---|---|
| 1. 핸들러 실행 형태 | §3.3 "게이트 함수 하나 `checkMailSend`" | 동기 게이트(①우체국 ②인자)는 반환값으로 바로 답하고, ③받는 사람 이하 저장소 단계는 캐릭터별 직렬 레인(`createBankLane` 재사용, 우편 전용 인스턴스)에서 돌려 `sendToCharacter`로 답한다 | 라우터 `CommandHandler`는 동기 반환이다(`router.ts:86-89`). 은행이 같은 구조다(`bankCommand.ts:13-28`). 레인이 없으면 연달아 친 `편지받기`·`편지삭제`의 조회와 삭제가 순서를 바꿔 읽기 결과가 비어 보일 수 있다 |
| 2. 레인 가득 참 문구 | 언급 없음 | 포트 문구 "우편 일을 보고 있습니다. 잠시 후 다시 하세요."(`MAIL_TEXT`) | 은행 포트 문구(`bankGates.ts:44`)와 같은 형식이다. 대기 상한은 은행 레인과 같은 값(진행 1 + 대기 4)이다 |
| 3. 받는 사람 찾기 | D14 "첫 글자 대문자화 뒤 정확 일치" | 원본 후보 뒤에 원문·소문자 후보를 더한 정확 일치(OQ1) | OQ1 근거 |
| 4. `wsClient.ts` | §3.1·§3.9 "변경(composer)" | 바꾸지 않는다(동결 목록). composer는 스냅샷 이벤트 로그(`LoggedEvent.seq`)를 커서로 읽어 시작 이벤트를 받는다 | 3b가 `board:composing`을 더할 때 `wsClient.ts`를 건드리지 않고 composer 표 한 행만 더하면 된다. 초기화 신호(연결 상태·세션 단계)도 스냅샷에 이미 있다 |
| 5. composer 파일 | §3.6 `composer.ts` 하나 | `composer.ts`(표·공통)와 `composerMail.ts`(우편 갈래), 훅 `useComposer.ts` | 3b가 `composerBoard.ts`를 더하고 `composer.ts`에는 표 행과 상태 합집합만 더하게 한다. `composer.ts`를 200줄 미만으로 묶어 3b 뒤에도 400 미만을 지킨다 |
| 6. `CommandInput.tsx` | §3.1 언급만 | 선택 props `placeholder`·`allowEmpty`·`hint` | 지금은 빈 입력을 막는다(`CommandInput.tsx:16`). 편지 빈 줄(D7)을 받으려면 composer 활성 중에만 빈 제출을 연다. 줄 수 표시(§3.6 "자리표시와 줄 수만 보인다")는 `hint`로 낸다(포트 문구) |
| 7. `EventLog.tsx` | 파일 목록에 없음 | `MULTILINE_EVENT_TYPES`에 `mail:composing`·`mail:letters`(+2) | 쓰기 안내 두 줄과 편지 본문의 빈 줄·들여쓰기를 `pre-wrap`으로 보존해야 한다(`EventLog.tsx:38-40` 선례) |
| 8. 줄 수 증분 | `interpretCommandLine.ts` +3, `commandRegistryDeps.ts` +2 | `interpretCommandLine.ts` B + 4, `commandRegistryDeps.ts` B + 3 | 두 파일 모두 import 한 줄이 더 든다. 둘 다 800에서 멀다 |
| 9. 편지 문서 스키마 위치 | 언급 없음 | `repo/mailRepository.ts` 안 `mailLetterDocSchema`(줄 스키마는 shared `mailLineSchema` 재사용) | 저장 문서는 서버 전용이다. `shared/src/schema/`에 두면 shared 배럴과 Character 쪽 동결 경계를 늘린다 |
| 10. `MailStore` 계약 위치 | §3.1 `mailGates.ts`·`mailService.ts` | 새 `mail/mailStore.ts`(타입 + `createMailStore`) 추가 | 묶음(`liveWorldWiringBundle.ts`)이 타입만 가져가도록 런타임 의존이 없는 작은 모듈로 둔다 |
| 11. 통합 하네스 | 언급 없음 | `mongoSocketHarness.testutil.ts`에 `mails` 저장소와 선택 인자 `mail` 추가(항목 추가만) | 실소켓·실 MongoDB 하네스가 묶음을 안에서 만든다(`buildMongoSocketApp`). 기존 호출부는 인자를 주지 않아 동작이 같다 |
| 12. 편지 목록 묶음 규칙 | §3.2 "통마다 `---` / 머리 / 빈 줄 / 본문" | 통 사이를 빈 줄 하나로 잇는다(원본 파일의 머리 앞 `\n`) | 원본은 편지마다 `"\n---\n…"`로 시작해 앞뒤 줄바꿈을 버리면 통 사이에 빈 줄이 남는다. `ctime` 끝 줄바꿈 처리는 T7.1이 원본으로 확인한다 |
| 13. 입력 해석의 금지 문자 | 언급 없음 | 받는 사람 인자에 이름 금지 문자가 있으면 지우고, 비면 인자 없이 보낸다 | 정상 입력에서 `bad_payload`(배너 없음)가 나지 않게 한다. 서버가 "누구한테 편지를 보내시려구요?"로 답한다 |
| 14. 기존 테스트 변경 범위 | §3.10 망라 표 | Story 2(버전 단언·`errorLifetime.test.ts`·`combatLogFilter.test.ts`)만 허용 목록으로 둔다 | 다른 Story는 새 테스트 파일로만 검증한다. 동사 `편지*`를 passthrough로 고정한 기존 테스트는 없다(`grep -rnE "편지" packages/client/src --include='*.test.ts'` 결과가 은행 픽스처뿐) |
