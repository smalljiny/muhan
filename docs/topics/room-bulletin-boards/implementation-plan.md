# Implementation Plan: room-bulletin-boards

## Overview

이 계획은 에픽 #37 "E7: 소셜·채널"의 세 번째 토픽을 나눈 뒤쪽(3b) "방 게시판"을 구현한다. 방 바닥의 게시판 물건(`special` 4, `type` 100~116·120)에서 목록(`게시판`)·쓰기(`써`)·읽기(`<번호> 읽어`)·글삭제/복구(`게시판 <번호> 글삭제`)와 `봐`의 게시판 분기를 원본 `board.c`·`magic1.c:364-373`·`command2.c:88-115`의 판정 순서·문구·권한대로 옮긴다. 원본의 `system("mv -f …")`(셸 인젝션, 전역 불변식 6)와 레코드 수 + 1 번호 경쟁은 글 하나 = `boardPosts` 문서 하나, `boardCounters` 원자 번호 발급, 조회수·삭제 토글의 단일 원자 갱신으로 없앤다. 여러 줄 본문은 3a(`post-office-mail`, PR #353 병합)가 만든 composer에 `board` 갈래(제목 단계·`!!` 취소)를 더해 받고, 저장소는 3a의 묶음 패스스루 seam에 `boardStore?`를 더해 주입한다. 와이어는 명령 5종·이벤트 6종을 더하고 `PROTOCOL_VERSION`을 merge-base develop 값(BASE_V) + 1로 한 번 올린다(D14). 순서는 다음과 같다.

1. shared 와이어 데이터(상한·원문 문구·게시판 번호 집합·명령·이벤트 스키마, union 미등록).
2. union 등록·프로토콜 번호와, 컴파일러가 강제하는 클라이언트 망라 표 행.
3. 서버 저장소(`BoardRepository`)와 저장소 계약(`BoardStore`).
4. 서버 판정(게시판 해석 게이트·흐름 서비스·송출 정규화).
5. 서버 핸들러와 deps(직렬 레인).
6. 주입·등록·부팅과 실소켓 통합.
7. `봐` 게시판 분기.
8. 클라이언트 입력 해석(SOV).
9. 클라이언트 composer 게시판 갈래와 문구.
10. 기준 문서.

Story 순서의 근거:
- 스키마 데이터(Story 1)를 union 등록(Story 2)과 나눠 병행 토픽과 겹치는 공유 파일(`commands.ts`·`events.ts`·`version.ts`) hunk를 작게 한다(post-office-mail·turn-cooldown-skills 선례). union 등록은 `Record<ServerEvent['type'], …>`인 `errorLifetime.ts`·`combatLogFilter.ts`를 컴파일러가 강제하므로 같은 커밋에 둔다.
- 저장소(Story 3)는 와이어와 무관한 경계 스키마만 쓰지만 `BOARD_TYPES`·상한을 Story 1에서 가져온다. 판정 서비스(Story 4)는 `ServerEvent`의 `board:*` 변형을 돌려주므로 Story 2 뒤에 온다.
- 핸들러(Story 5)를 등록(Story 6)과 나눠, 등록 즉시 실소켓 통합 테스트로 관통을 검증한다. Story 2~5 사이 서버는 `board:*`를 `unknown_type`으로 답하지만 클라이언트가 아직 보내지 않는다.
- `봐` 분기(Story 7)는 목록 경로(Story 5)와 묶음 주입(Story 6)을 재사용하므로 그 뒤에 둔다.
- 클라이언트 해석(Story 8)을 composer·문구(Story 9)보다 먼저 둔다. 그 사이 `board:composing`은 composer를 열지 않고 결과 이벤트는 기본 표시(JSON)로 간다 — 배포 단위는 PR이라 사용자에게 노출되지 않는다.

## Spec Reference
> Based on: `docs/topics/room-bulletin-boards/spec.md` (develop `3fe405ac` 확정, 결정 D1~D16, Open Questions OQ1~OQ6)
>
> 3a 실제 구현 대조: develop `b55cdcce`(PR #353 병합, `PROTOCOL_VERSION` 52)의 `packages/client/src/commandLine/composer.ts`·`composerMail.ts`·`useComposer.ts`, `packages/server/src/mail/*`·`repo/mailRepository.ts`·`ws/handlers/mail.ts`·`ws/mailDeps.ts`, `docs/specs/mail.md`.

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| post-office-mail(#37 3a) 병합 — composer 갈래 표, `mailStore?` 묶음 패스스루, `MailRepository`·직렬 레인 관례, `stripForbiddenChatChars`, `PROTOCOL_VERSION` 52 | #353 | merged (`b55cdcce`) |
| command-aliases(#206) 병합 — `legacyByteWidth.ts`·명령 대기열 | #337 | merged |
| command-line-core-verbs(#342) 병합 — `HANDLERS` 핵심 동사 행, `docs/specs/command-line-verbs.md` | #352 | merged |

- **병행 토픽**: turn-cooldown-skills(#348, PR #355 리뷰 중, 53 예정)은 공유 파일의 서로 다른 자리에 항목만 더한다. 이 토픽의 자리(모두 3a 우편 항목 바로 뒤, 항목 추가만·삭제 0):
  - `protocol/commands.ts`: union의 `mailCommands.mailDeleteCommandSchema,` 줄 바로 뒤 주석 1줄 + 5줄, `import * as mailCommands …` 줄 바로 뒤 import 1줄. turn-cooldown-skills는 `meleeSkillCommandSchema,` 뒤.
  - `protocol/events.ts`: union의 `mailEvents.mailWaitingEventSchema,` 줄 바로 뒤 주석 1줄 + 6줄, `import * as mailEvents …` 줄 바로 뒤 import 1줄. turn-cooldown-skills는 `skillEvents.meleeSkillObservedEventSchema,` 뒤.
  - `protocol/index.ts`: 파일 끝(`./mailEvents.js` export 블록 뒤) 새 export 블록 둘.
  - `ws/router.ts`: import는 `import type { MailHandlerDeps } …` 줄 바로 뒤, deps 필드는 `readonly mail?: MailHandlerDeps` 줄 바로 뒤, 등록 블록은 `if (deps?.mail !== undefined) { … }` 블록 바로 뒤. turn-cooldown-skills는 `meleeSkill` 자리.
  - `ws/commandRegistryDeps.ts`: Pick은 `| 'mailStore'` 줄 바로 뒤, import는 `assembleMailDeps` import 줄 바로 뒤, 객체 키는 `mail: …` 줄 바로 뒤. turn-cooldown-skills는 `meleeSkill: wiring.attackDeps,` 뒤.
  - `commandLine/interpretCommandLine.ts`: import는 `interpretMailCommand` import 줄 바로 뒤, `HANDLERS`의 `['postdelete', …]` 행 바로 뒤 3행. turn-cooldown-skills는 `['meditate', …]` 뒤.
  - `transport/errorLifetime.ts`·`components/combatLogFilter.ts`: `'mail:waiting'` 행 바로 뒤(표 끝). turn-cooldown-skills는 `skill:melee*` 행 뒤.
  - `components/describeEvent.ts`: `describeMailEvent` import 줄 바로 뒤 import 1줄, `if (mailText !== undefined) return mailText` 줄 바로 뒤 위임 2줄.
  - `version.ts`: 버전 번호 줄은 두 토픽이 함께 바꾼다 — 나중에 병합하는 쪽이 D14 재번호로 해소한다.
- **프로토콜 번호(D14)**: `PROTOCOL_VERSION` = BASE_V + 1. 완료 기준은 숫자를 직접 쓰지 않고 공통 지침의 계산식으로 대조한다. PR #355가 먼저 병합되면 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 고칠 곳: `version.ts`·`version.test.ts`·`index.test.ts`·`docs/specs/transport-protocol.md`·`docs/specs/bulletin-boards.md`, 그리고 `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol`가 찾는 단언.
- 이 계획의 줄 번호·줄 수는 develop `b55cdcce` 기준 참고값이다(스펙 §3.9의 `725bb2c8` 값은 command-aliases·3a 이전이라 쓰지 않는다). 각 Task 첫 단계에서 `grep -nE`로 위치를 다시 찾는다.

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: shared를 바꾼 Story에서는 server·client 테스트·타입 검사 전에 `pnpm --filter shared build`를 실행한다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다.
- **입력 예시는 SOV**: 마지막 단어가 동사다 — `게시판`, `써`, `3 읽어`, `게시판 5 글삭제`, `게시판 봐`.
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`·`-rnE`·`-cE`로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다(`--include='*.ts'`, `-- '*.test.ts'`). 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **기준 커밋**: `BASE=$(git merge-base origin/develop HEAD)`. develop을 병합하면 다시 계산한다.
- **프로토콜 번호 대조**:
  ```bash
  BASE_V=$(git show "$BASE":packages/shared/src/protocol/version.ts | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+$')
  CUR_V=$(grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts | grep -oE '[0-9]+$')
  ```
  Story 1은 `test "$CUR_V" -eq "$BASE_V"`, Story 2 이후는 `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다.
- **동결 파일 diff 0** (스펙 §3.8, 3a 계획과 같은 목록에 3a 우편·composer 연결부를 더함): 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/plugin.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/save packages/server/src/world/markCharacterDirty.ts packages/shared/src/schema/character.ts packages/server/src/mail packages/server/src/ws/handlers/mail.ts packages/server/src/ws/mailDeps.ts packages/server/src/ws/mailNoticeWiring.ts packages/server/src/ws/worldNoticeWiring.ts packages/server/src/repo/characterRepository.ts packages/server/src/repo/mailRepository.ts packages/server/src/ws/handlers/infoCommand.ts packages/server/src/ws/handlers/itemUseRead.ts packages/server/src/info/lookItem.ts packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts packages/client/src/commandLine/composerMail.ts packages/client/src/commandLine/useComposer.ts packages/client/src/App.tsx packages/client/src/transport/wsClient.ts packages/client/src/components/CommandInput.tsx packages/client/src/components/describeMailEvent.ts legacy/muhan data/world packages/port
  ```
  `plugin.ts`는 748줄로 상한 750에 붙어 있다 — 이 토픽은 한 줄도 더하지 않는다(D11).
- **공유 파일은 항목 추가만**: 각 Story 끝에서 다음 명령이 0을 출력한다(지운·바꾼 줄 없음). `version.ts`·`docs/` 파일은 이 검사에서 뺀다(각 Story 기준으로 따로 본다).
  ```bash
  git diff -U0 "$BASE" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/index.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/components/describeEvent.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts packages/client/src/components/EventLog.tsx | grep -cE '^-[^-]'
  ```
  (머리 주석의 나열 줄에 이름을 덧붙이려면 기존 줄을 바꾸지 말고 새 주석 줄을 더한다.)
- **상한 근접 파일 줄 수** (스펙 §3.9): T1.1에서 다음 명령의 값을 파일별 기준값 B로 Story 1 보고서에 적는다.
  ```bash
  wc -l packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/shared/src/protocol/version.ts packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/handlers/infoLook.ts packages/server/src/ws/infoDeps.ts packages/server/src/index.ts packages/server/src/ws/mongoSocketHarness.testutil.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/commandLine/interpretItemUseCommand.ts packages/client/src/commandLine/composer.ts packages/client/src/components/describeEvent.ts packages/client/src/components/EventLog.tsx packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts docs/specs/transport-protocol.md docs/specs/persistence.md docs/specs/save-policy.md docs/specs/info-commands.md docs/specs/items-equipment.md docs/specs/social-chat.md docs/specs/command-line-verbs.md docs/specs/mail.md docs/glossary.md
  ```
  - 참고값(`b55cdcce`): `commands.ts` 689, `events.ts` 716, `protocol/index.ts` 236, `version.ts` 36, `router.ts` 약 462, `commandRegistryDeps.ts` 118, `liveWorldWiring.ts` 570, `liveWorldWiringBundle.ts` 169, `infoLook.ts` 305, `infoDeps.ts` 69, `interpretCommandLine.ts` 132, `interpretItemUseCommand.ts` 108, `composer.ts` 97, `errorLifetime.ts` 235.
  - 모든 Story 끝에서: `commands.ts` ≤ B + 7, `events.ts` ≤ B + 8, `protocol/index.ts` ≤ B + 30, `version.ts` ≤ B + 5, `router.ts` ≤ B + 12, `commandRegistryDeps.ts` ≤ B + 8, `liveWorldWiring.ts` ≤ B + 3, `liveWorldWiringBundle.ts` ≤ B + 7, `infoLook.ts` ≤ B + 10, `infoDeps.ts` ≤ B + 10, `server/src/index.ts` ≤ B + 6, `mongoSocketHarness.testutil.ts` ≤ B + 4, `interpretCommandLine.ts` ≤ B + 4, `interpretItemUseCommand.ts` ≤ B + 8, `composer.ts` ≤ B + 12 그리고 < 200, `describeEvent.ts` ≤ B + 3, `EventLog.tsx` ≤ B + 3, `errorLifetime.ts` ≤ B + 8, `combatLogFilter.ts` ≤ B + 8, `transport-protocol.md` ≤ B + 3, `glossary.md` ≤ B + 1, 그 밖의 `docs/specs/` 기존 문서 ≤ B + 6.
  - 이 토픽이 바꾸는 모든 파일은 800줄 미만이다(이미 800을 넘은 `transport-protocol.md`는 위 증분 상한만 적용).
  - **새 파일은 테스트·testutil 포함 각각 400줄 미만**이다. 새 구현 파일 상한: `boardCommands.ts` < 150, `boardEvents.ts` < 100, `boardRepository.ts` < 250, `boardStore.ts` < 40, `boardGates.ts` < 120, `boardService.ts` < 250, `boardDeps.ts` < 70, `ws/handlers/board.ts` < 300, `interpretBoardCommand.ts` < 80, `composerBoard.ts` < 120, `describeBoardEvent.ts` < 150, `docs/specs/bulletin-boards.md` < 400. 테스트가 400줄에 가까워지면 관점별 파일로 나눈다.
  - 새 파일 점검: `git diff --name-only --diff-filter=A "$BASE" | xargs wc -l`의 각 값이 400 미만이다.
  - Story 보고서마다 바뀐 파일의 값을 적는다. develop을 병합해 B가 바뀌면 병합 직후 값을 새 B로 적는다.
- **기존 테스트 파일 원칙**: 기존 테스트 파일은 그 Story의 "허용 목록"에 적힌 파일만, 적힌 사유로만 바꾼다. 커밋 직전 `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx' '*.testutil.ts'`의 출력이 그 Story 허용 목록의 부분집합이다(허용 목록이 없으면 출력이 없다). 허용 목록 안 파일은 Story 보고서에 `파일 | 바꾼 줄 수 | 사유` 표로 남긴다.
- **원본 대조 표 테스트**: 원문 문구·판정 순서를 단언하는 표 테스트는 행마다 원본 위치(`// board.c:<줄>`·`// magic1.c:<줄>`·`// command2.c:<줄>` 주석)를 두고 기대값을 리터럴로 적는다(구현 상수를 import해 기대값을 만들지 않는다). 원문은 다음 출력에서 옮기고, 쓴 구간을 해당 Story 보고서에 붙인다.
  ```bash
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/board.c | sed -n '1,460p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/magic1.c | sed -n '352,410p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command2.c | sed -n '88,116p'
  ```
- **송출 정규화 대칭(#338·#356)**: 저장 경계 스키마는 구조·길이만 본다(금지 문자를 검사하지 않는다). 와이어 이벤트를 만드는 송출 단계가 사용자 문자열 전부 — 제목·본문 줄·**올린이 이름**·관찰자 통지의 행위자 이름 — 에서 금지 문자를 지우고 상한으로 자른다. 제목·줄은 `stripForbiddenChatChars` + `truncateLegacyBytes`(40·255바이트), 이름은 코드 포인트마다 `containsForbiddenNameChars`로 거른 뒤 `CHARACTER_NAME_MAX`(40)자로 자른다. 3a `readMail`이 보낸이 이름을 자르기만 한 비대칭을 이 토픽에서는 되풀이하지 않는다.
- **커밋 메시지**: 본문 끝에 `Refs #37`을 둔다. #37은 에픽이므로 `Closes`를 쓰지 않는다.

## Story List

### [x] Story 1: 게시판 와이어 데이터(상한·원문 문구·명령·이벤트 스키마)
- **Type**: tdd
- **Goal**: shared에 게시판 상한·원문 문구 표 `BOARD_TEXT`·게시판 번호 집합 `BOARD_TYPES`와 명령 5종·이벤트 6종 스키마를 union 등록 없이 두어 와이어 형식을 고정한다(G1·G2·G5, D3·D4·D10, OQ4).
- **Tasks**:
  - [x] T1.1 — Record line baselines, BASE_V, oracle text, and parallel-topic overlap
    - 공통 지침의 `wc -l` 결과(B)와 `BASE_V`를 Story 1 보고서에 적는다.
    - 공통 지침의 iconv 출력에서 스펙 §1.1.1 표의 문구 줄을 확정해 보고서에 붙인다(특히 "제목: " 프롬프트 :248-252, 작성 안내 두 줄 :266-270, "무엇을 읽습니까?" `magic1.c` 줄, 머리 서식 :141-161·:367-374). 스펙 줄 번호와 다르면 실제 줄로 적는다.
    - 병행 토픽 대조: `ls docs/topics`와 `git worktree list`로 진행 중 토픽을 찾고, 각 계획의 동결(diff 0) 목록에 이 토픽이 바꾸는 파일(공통 지침 줄 수 목록 + 새 파일 경로)이 있는지 `파일 | 토픽 | 그쪽 처리 | 이 토픽 처리` 표로 적는다. turn-cooldown-skills의 동결 목록에 있는 `liveWorldWiring.ts`는 그쪽이 바꾸지 않으므로 텍스트 충돌이 없다고 적는다. 그 밖의 겹침이 있으면 멈추고 알린다.
  - [x] T1.2 — Write failing schema boundary tests for board commands
    - 새 `protocol/boardCommands.test.ts`(< 400):
      - 상한 상수: `BOARD_TITLE_MAX_BYTES` 40, `BOARD_LINE_MAX_BYTES` 255, `BOARD_MAX_LINES` 100, `BOARD_LIST_LIMIT` 100, `BOARD_NUMBER_MAX` 999999.
      - `BOARD_TYPES`가 `100…116`과 `120`(18개)이고 99·117·119·121이 없다(`// board.c:33-57` 행 주석).
      - `board:post.title`: 1바이트·40바이트(한글 20자) 통과, 0바이트·41바이트(한글 20자 + ASCII 1자) 거부, 앞뒤 공백 허용, 금지 문자 거부.
      - `board:post.lines`: 0개·100개 통과, 101개 거부, 줄 255/256바이트 경계, 빈 줄 허용, 금지 문자 거부.
      - `board:read.number`: 1 거부·2 통과·999999 통과·1000000 거부, 소수 거부. `board:delete.number`: 1 통과·0 거부·999999 통과·1000000 거부.
      - `board:list`·`board:compose`: 필드 없음, 모든 명령이 `id?`를 받고 모르는 키를 거부한다(strict).
    - `BOARD_TEXT` 원문 표 테스트: 행마다 `// board.c:<줄>`·`// magic1.c:<줄>` 주석과 리터럴 기대값. 항목: `noBoard`(:77-83, :187-193, :408-414 같은 문구), `invalidBoard`, `noPosts`, `listHeader`, `titlePrompt`(`'제목: '`), `cancelled`, `composeGuide`, `composeCancelGuide`, `posted`, `readWhat`(`magic1.c`), `outOfRange`, `deletedPost`, `deleteUsage`, `noPermission`, `deleted`, `restored`. 포트 문구 `tooLong`("게시물이 너무 깁니다. 줄 처음에 [.]을 치면 등록합니다.")·`busy`는 `// 포트 문구` 주석. `Object.keys(BOARD_TEXT)` 개수 단언(3a `MAIL_TEXT` 선례).
  - [x] T1.3 — Write failing schema tests for board events
    - 새 `protocol/boardEvents.test.ts`(< 400):
      - `board:listing.entries` 0행·100행 통과, 101행 거부. 행 필드 `number`(1~999999 정수), `author`(0~40자, 이름 금지 문자 거부), `postedAt`(0 이상 정수 epoch ms — OQ4), `lineCount`(0~100), `readnum`(음수 허용 정수), `title`(0~40바이트, 본문 금지 문자 거부).
      - `board:article`: 위 필드 + `lines`(0~100줄, 줄마다 0~255바이트·금지 문자 거부).
      - `board:deleted{restored: boolean}`, `board:observed{actor: 1~40자·이름 금지 문자 거부, action: 'list' | 'write' | 'read'}`, `board:composing`·`board:posted` 필드 없음.
      - 모든 이벤트가 strict라 `correlationId`를 거부한다.
  - [x] T1.4 — Implement boardCommands.ts and boardEvents.ts and export them
    - 새 `protocol/boardCommands.ts`(< 150): 머리말에 원본 위치(`global.c:310·381-383`, `board.c`)와 판정 분담(스키마는 형식만, 게시판 해석·권한·번호 존재는 서버, 금지 문자 제거·절단은 클라이언트)을 적는다. `boardTitleSchema`·`boardLineSchema`는 `mailLineSchema`와 같은 구조(`max(N, {abort:true})` → `legacyByteWidth` refine → `containsForbiddenChatChars` refine).
    - 새 `protocol/boardEvents.ts`(< 100): 이벤트 6종. 이벤트 쪽 `title`은 0바이트를 허용한다(저장된 제목이 송출 정규화로 비어도 스키마를 통과하게).
    - `protocol/index.ts` 끝에 두 파일의 export 블록을 더한다(기존 줄 무변경).
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/boardCommands src/protocol/boardEvents`가 exit 0이다.
  - [x] `pnpm --filter shared build`와 `pnpm --filter shared exec tsc --noEmit`이 exit 0이다.
  - [x] `grep -nE "board" packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts`가 exit 1이고 출력이 없다(union 미등록).
  - [x] `test "$CUR_V" -eq "$BASE_V"`가 exit 0이다.
  - [x] `BOARD_TEXT` 표 테스트의 모든 행에 `// board.c:`·`// magic1.c:`·`// 포트 문구` 중 하나의 주석이 있다 — `grep -cE "// (board\.c|magic1\.c):[0-9]|// 포트 문구" packages/shared/src/protocol/boardCommands.test.ts`가 `BOARD_TEXT` 항목 수 이상이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
  - [x] Story 1 보고서에 B 표·`BASE_V`·원문 구간·병행 토픽 대조 표가 있다.
- **Done**: 50f08f10b41fd0476683547bc7a443f9203ea777
- **Commit**: `feat(shared): 게시판 명령·이벤트 스키마와 원문 문구 표를 더한다`
  ```
  게시판 목록·쓰기 시작·확정·읽기·글삭제 명령 5종과 목록·쓰기 허락·
  등록·글·삭제·관찰 이벤트 6종의 스키마, 상한(제목 40바이트·글 100줄·
  줄 255바이트·목록 100행), 게시판 번호 집합, board.c 원문 문구 표를
  더한다. 판별 union에는 아직 등록하지 않는다.

  Refs #37
  ```

### [x] Story 2: 게시판 와이어 union 등록·프로토콜 번호·클라이언트 망라 표
- **Type**: tdd
- **Goal**: 명령 5종·이벤트 6종을 판별 union에 등록하고 `PROTOCOL_VERSION`을 BASE_V + 1로 올리며, 컴파일러가 강제하는 클라이언트 분류표 두 개에 행을 더한다(G5, D14).
- **Tasks**:
  - [x] T2.1 — Write failing union-membership and version tests
    - 새 `protocol/boardWire.test.ts`(< 400): `clientCommandSchema`가 다섯 명령을, `serverEventSchema`가 여섯 이벤트를 받는다. 대표 페이로드 왕복(parse 결과가 입력과 같다). 모르는 `board:*` type 거부.
    - `version.test.ts`·`index.test.ts`의 `toBe(BASE_V)` 단언을 `BASE_V + 1`로 바꾼다(허용 목록).
  - [x] T2.2 — Register board schemas in commands.ts and events.ts unions
    - 병행 토픽 절의 자리에 import 1줄 + 주석 1줄 + 항목만 더한다.
  - [x] T2.3 — Bump PROTOCOL_VERSION and add the history comment
    - `version.ts` 머리 주석에 `<BASE_V+1> — room-bulletin-boards: …` 문단(3~4줄)을 더하고 번호 줄을 BASE_V + 1로 바꾼다.
  - [x] T2.4 — Classify board events in errorLifetime and combatLogFilter tables
    - `errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: 주석 1줄 + `board:listing`·`board:composing`·`board:posted`·`board:article`·`board:deleted` true(본인 요청의 성공), `board:observed` false(타인 행동 통지).
    - `combatLogFilter.ts` `COMBAT_LOG_TYPES`: 여섯 개 모두 false.
- **허용 목록**: `packages/shared/src/protocol/version.test.ts`(버전 단언과 테스트 이름의 버전 숫자 2줄), `packages/shared/src/protocol/index.test.ts`(버전 단언 1줄), `packages/client/src/transport/errorLifetime.test.ts`·`packages/client/src/components/combatLogFilter.test.ts`(이벤트 타입 망라 표에 board 행 추가만 — `Record<EventType, …>`·분할 단언이 컴파일러·테스트로 강제, 3a `fd66399e` 선례; 구현 중 추가).
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol`가 exit 0이다.
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter client exec tsc --noEmit`·`pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다.
  - [x] `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol --include='*.test.ts'`가 exit 1이고 출력이 없다.
  - [x] `pnpm --filter client exec vitest run src/transport/errorLifetime src/components/combatLogFilter`가 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: 6e5375114b56e09e0fa183d79c2e35e495616f17
- **Commit**: `feat(shared): 게시판 와이어를 union에 등록하고 프로토콜 번호를 올린다`
  ```
  게시판 명령 5종·이벤트 6종을 판별 union에 등록하고 프로토콜 번호를
  merge-base develop 값 + 1로 올린다. 클라이언트의 일시 오류 해제 표와
  전투 로그 분류표에 새 이벤트 행을 더한다.

  Refs #37
  ```

### [x] Story 3: 게시판 글 저장소와 원자 번호 발급
- **Type**: tdd
- **Goal**: `repo/boardRepository.ts`가 `boardPosts`(글 하나 = 문서 하나)·`boardCounters`를 맡아 번호 발급·조회수·삭제/복구 토글을 단일 원자 갱신으로 하고, `board/boardStore.ts`가 흐름이 쓰는 저장소 계약을 둔다(G1, D2·D3·D13, 스펙 §3.5).
- **Tasks**:
  - [x] T3.1 — Write failing repository tests on mongodb-memory-server
    - 새 `repo/boardRepository.test.ts`(< 400, `createMongoTestDb` 사용):
      - `init()` 두 번 호출이 멱등이고 `{board:1, number:-1}` unique 인덱스가 생긴다.
      - `allocateNumber(100)` 첫 값 2, 둘째 3. 다른 게시판(101)은 따로 2에서 시작한다. `Promise.all` 10개 동시 발급이 서로 다른 10개 값(2~11)이다.
      - `insertPost` 뒤 `_id`가 `'<board>:<number>'`, `schemaVersion` 1, `lineCount`가 `lines.length`(D13 — 원본 +1 결함 없음). 같은 `(board, number)` 두 번째 삽입은 duplicate key로 reject.
      - 경계 스키마 위반 삽입 거부: 제목 41바이트, 줄 101개, 줄 256바이트, `authorName` 빈 문자열·41자, `board` 117. 금지 문자(`\u0007`)가 든 제목·줄·이름은 **허용**한다(#338 — 구조·길이만).
      - `listPosts(board, {includeDeleted: false, limit})`: `number` 내림차순, `readnum < 0` 행 제외, `limit` 적용(제외 뒤 개수 기준). `includeDeleted: true`면 음수 행 포함.
      - `findPost`: 있는 번호는 문서, 없는 번호는 null.
      - `readAndCount`: 갱신 **전** 문서를 돌려주고 저장값은 `readnum ≥ 0`이면 +1, `< 0`이면 −1. 동시 10개 → +10. 없는 번호는 null.
      - `toggleDeleted`: 0 → −1 → 1, 5 → −5 → 5, 갱신 **뒤** 문서를 돌려준다. 없는 번호는 null.
      - 필터 인자 검증: `number` 0·음수·소수·문자열, `board` 표 밖 값이 들어오면 DB 호출 전에 throw한다(operator 주입 경로 없음).
  - [x] T3.2 — Implement BoardRepository and the BoardStore contract
    - 새 `repo/boardRepository.ts`(< 250): `mailRepository.ts` 관례(생성자 `Db`, `init()`, 서버 전용 strict 경계 스키마, 읽은 문서도 스키마 재통과). 번호 발급은 `boardCounters.findOneAndUpdate({_id: board}, {$inc: {seq: 1}}, {upsert: true, returnDocument: 'after'})`의 `seq + 1`을 번호로 쓴다(첫 발급 seq 1 → 번호 2, D3). 조회수·토글은 스펙 §3.5의 파이프라인 `findOneAndUpdate`.
    - 새 `board/boardStore.ts`(< 40): `BoardStore` 인터페이스(`allocateNumber`·`insertPost`·`listPosts`·`findPost`·`readAndCount`·`toggleDeleted`)와 입출력 타입. import는 모두 타입이다(묶음 파일이 타입만 가져가도록).
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/repo/boardRepository`가 exit 0이다.
  - [x] 동시 발급 10개 유일성·동시 조회수 +10 테스트가 있다 — `grep -cE "Promise\.all" packages/server/src/repo/boardRepository.test.ts`가 2 이상이다.
  - [x] `grep -nE "system\(|child_process|exec\(" packages/server/src/repo/boardRepository.ts packages/server/src/board/boardStore.ts`가 exit 1이고 출력이 없다(전역 불변식 6).
  - [x] `pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: a4655a35da99d904b10c125f6b52c306deaaa84a
- **Commit**: `feat(server): 게시판 글 저장소와 원자 번호 발급을 더한다`
  ```
  글 하나를 boardPosts 문서 하나로 저장하고, 게시판별 번호를
  boardCounters 원자 증가로 2부터 발급한다. 조회수 증감과 삭제·복구
  토글은 readnum 부호 규칙 그대로 단일 원자 갱신으로 한다. 이름이
  파일 경로나 셸 명령에 닿지 않는다.

  Refs #37
  ```

### [x] Story 4: 게시판 해석 게이트와 흐름 서비스
- **Type**: tdd
- **Goal**: `board/boardGates.ts`(순수 동기 게이트)와 `board/boardService.ts`(저장소 단계·송출 정규화)가 스펙 §1.1.1·§3.3의 판정 순서·문구·권한을 원본대로 돌려준다(G2, D4·D6·D10·D13).
- **Tasks**:
  - [x] T4.1 — Write failing gate order tests with board.c line refs
    - 새 `board/boardGates.test.ts`(< 400), 행마다 원본 줄 주석:
      - `resolveBoard(room, flags, {requireSpecial})`: 키워드 `'게시판'` 첫 일치(`resolveRoomItem`, 서수 1). 없음 → `noBoard`. `requireSpecial`이고 `special !== 4` → `noBoard`(:408-414). type 표 밖 → `invalidBoard`. 통과 시 `{item, board: type}`.
      - 방 3339 모양(`special` 7, type 107): 목록용 해석 통과, 글삭제용 해석 `noBoard`(D4 비대칭).
      - 같은 방 두 게시판(방 3328·3349 모양): 첫 일치 물건을 쓴다.
      - OINVIS 게시판은 PDINVI 없는 관찰자에게 `noBoard`(시야 게이트).
      - 관찰자 통지와 type 검사의 순서를 위해 해석을 두 단계(`findBoardItem` → `checkBoardType`)로도 노출한다 — 목록·쓰기 시작은 "물건 찾기 → 통지 → type 검사" 순서다(:105·:109, :218·:222).
      - `checkDeleteUsage(number, isDm)`: `number === 1`이고 비-DM이면 `deleteUsage`(:402-406), DM은 통과.
      - `isDm(class)`: 12만 true, 11(SUB_DM)·10 false(`combat/constants.ts` `DM`).
  - [x] T4.2 — Write failing service tests with a fake store
    - 새 `board/boardService.test.ts`(< 400), 저장소는 메모리 가짜(`BoardStore` 구현):
      - 목록: `listPosts` 인자 `includeDeleted`가 DM에서만 true, `limit` 100. 0행이면 `board:listing{entries: []}`(문구는 클라이언트가 "등록된 게시물이 없습니다.").
      - 확정: `allocateNumber` → `insertPost(authorId, authorName, postedAt=now, lines, title, readnum 0)` → `board:posted`. 줄 0개도 저장한다(원본 `.`만 친 경우도 레코드를 쓴다, :284-310).
      - 읽기 판정 순서(다층 guard — 각 거부는 앞 게이트를 모두 통과한 입력으로): 없는 번호 → `outOfRange`(:350-355). `readnum < 0`·비-DM → `deletedPost`(:359-363). DM은 삭제 글을 읽는다. 읽는 이 ≠ 올린이면 `readAndCount`를 부르고 증가 **전** `readnum`으로 `board:article`(:367-382). 읽는 이 = 올린이면 `readAndCount`를 부르지 않는다(조회수 불변). 관찰자 통지 콜백은 범위·삭제 거부 뒤, 글 출력 전에 한 번 불린다(:364).
      - 글삭제 판정 순서: 없는 번호 → `outOfRange`(:433-436). 올린이 id ≠ 행위자이고 비-DM → `noPermission`(:440-444). DM은 남의 글을 지운다. `toggleDeleted` 결과 음수 → `board:deleted{restored: false}`, 양수 → `{restored: true}`(:445-452). 관찰자 통지 없음.
      - 송출 정규화(#338·#356, 공통 지침): 저장된 제목·줄·올린이 이름에 금지 문자(`\u0007`, 이름 금지 문자)가 있으면 지우고 앞뒤 공백을 보존하며, 41바이트 제목·256바이트 줄은 절단한다. 이름에서 금지 문자를 지운 결과가 41자 이상이면 40자로 자른다.
  - [x] T4.3 — Write failing fast-check property for outbound normalization
    - 새 `board/boardService.property.test.ts`(< 400): 임의 문자열(금지 문자·서로게이트·제어 문자 포함)의 저장 문서(제목·줄·이름은 경계 스키마 길이 안)에서 `toListingEntry`·`toArticle` 결과가 항상 `board:listing`·`board:article` 이벤트 스키마를 통과한다(2000회).
  - [x] T4.4 — Implement boardGates.ts and boardService.ts
    - `SP_BOARD = 4`(`// mtype.h:556`)는 `boardGates.ts`에 둔다. 게이트는 순수 함수다(저장소·시각·rng 없음).
    - 서비스는 `mailService.ts` 구조(결과 `{ok:true, event} | {ok:false, message}`, 시각은 인자, 저장소 오류는 그대로 전파)를 따른다. 읽기의 관찰자 통지는 서비스가 콜백(`notifyRead`)으로 받아 판정 순서 안에서 부른다.
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/board`가 exit 0이다.
  - [x] 원본 대조 주석이 게이트·서비스 표 테스트에 있다 — `grep -cE "// board\.c:[0-9]" packages/server/src/board/boardGates.test.ts packages/server/src/board/boardService.test.ts`의 합이 12 이상이다.
  - [x] property 테스트가 2000회 이상 돈다 — `grep -nE "numRuns: *[0-9]{4,}" packages/server/src/board/boardService.property.test.ts`가 exit 0이다.
  - [x] `pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: 06d92fbd2cf650a846ea0d5dc7e79d77995991b6
- **Commit**: `feat(server): 게시판 판정 순서와 송출 정규화를 더한다`
  ```
  게시판 물건 해석(키워드 첫 일치·SP_BOARD·type 표)과 목록·확정·읽기·
  글삭제의 판정 순서·권한(올린이 또는 DM)을 원본 board.c대로 옮긴다.
  저장된 제목·본문·올린이 이름은 송출할 때 금지 문자를 지우고 상한으로
  자른다.

  Refs #37
  ```

### [x] Story 5: 게시판 명령 핸들러와 직렬 레인
- **Type**: tdd
- **Goal**: `ws/handlers/board.ts`·`ws/boardDeps.ts`가 다섯 명령을 라우터 동기 계약으로 처리하고, 저장소 단계는 캐릭터별 직렬 레인에서 돌려 `sendToCharacter`로 답하며, 관찰자 통지를 원본 위치에서 보낸다(G2, D5·D7, 스펙 §3.3).
- **Tasks**:
  - [x] T5.1 — Write failing handler tests with fake deps
    - 새 `ws/handlers/board.testutil.ts`(< 200): 방·라이브·메모리 저장소·기록 송신기·즉시 레인 조립. `mail.testutil.ts`는 import만 하고 바꾸지 않는다.
    - 새 `ws/handlers/board.test.ts`(< 400):
      - `board:compose`: 저장소 없이 동기로 답한다 — 게시판 없음 `noBoard`(관찰자 통지 없음), 있으면 관찰자 `board:observed{write}` 뒤 type 검사, 통과 시 `board:composing` 반환.
      - `board:list`: 통지 → type 검사 순서(type 표 밖 게시판에서 통지는 나가고 응답은 `invalidBoard`). 결과 `board:listing`은 `sendToCharacter`로 온다.
      - `board:post`: 시작 없이 와도 게이트가 선다. 확정 때 게시판이 없으면(쓰는 동안 이동) `noBoard`이고 `insertPost`가 불리지 않는다(OQ2 — 초안은 버린다, 3a OQ4 답). 확정은 관찰자 통지를 보내지 않는다.
      - `board:read`: 해석 실패 문구가 `readWhat`(`magic1.c`)이다. 관찰자 통지는 범위·삭제 거부 뒤에만.
      - `board:delete`: 비-DM의 `number 1`은 게시판 해석 전에 `deleteUsage`(게시판 없는 방에서도 같은 문구). `special` 7 게시판에서 `noBoard`.
      - 관찰자: 행위자 제외 같은 방 점유자에게만, 투명(PINVIS) 행위자는 PDINVI 없는 관찰자에게 보내지 않는다(`actorObservedFor`). 행위자 이름은 이름 금지 문자를 지운 값이고, 지운 뒤 비면 통지를 생략한다. 송신 throw는 로그만 남기고 본인 응답을 막지 않는다.
      - 레인: 레인이 바쁘면 동기 단계째 대기열에 넣고 차례에 다시 판정한다. 차례에 라이브가 없으면 아무것도 하지 않는다. 대기열이 차면 `BOARD_TEXT.busy`를 동기로 돌려준다.
      - 저장소 오류: `error{internal}` + error 로그. 로그 필드에 `title`·`lines`가 없다.
      - 모든 거부는 `error{rule_rejected}`이고 명령 `id`를 반향한다.
  - [x] T5.2 — Implement boardDeps.ts and the board handler
    - 새 `ws/boardDeps.ts`(< 70): `mailDeps.ts` 관례. `BoardHandlerDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'resolveRoom' | 'resolveActorFlags' | 'resolveCharacterName' | 'sendToRoom' | 'sendToCharacter' | 'logger'> & {store, lane, nowDate}`. `assembleBoardDeps(castDeps, store)`는 저장소가 없으면 `undefined`. 레인은 `createBankLane`을 재사용하되 인스턴스를 따로 둔다.
    - 새 `ws/handlers/board.ts`(< 300): `ws/handlers/mail.ts`의 prepare → settle → submit 구조. 목록 경로는 `startBoardListing(deps, scene, item, commandId)`로 따로 내보내 Story 7의 `봐` 분기가 재사용한다(동기 거부는 반환값, 레인에 넣으면 빈 배열 `[]`).
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/board`가 exit 0이다.
  - [x] `grep -nE "lines|title" packages/server/src/ws/handlers/board.ts | grep -E "logger|safeLogError"`가 exit 1이고 출력이 없다(본문 로그 금지).
  - [x] `pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: 577005d27d5ec6b9c258663df7f5eb9d9055a0b0
- **Commit**: `feat(server): 게시판 명령 핸들러와 직렬 레인을 더한다`
  ```
  게시판 목록·쓰기 시작·확정·읽기·글삭제를 처리한다. 쓰기 시작은
  동기로 답하고, 저장소가 필요한 단계는 캐릭터별 직렬 레인에서 돌려
  결과를 본인에게 보낸다. 목록·쓰기 시작·읽기는 같은 방 관찰자에게
  알린다.

  Refs #37
  ```

### [x] Story 6: 게시판 저장소 주입·명령 등록·부팅과 실소켓 통합
- **Type**: tdd
- **Goal**: `boardStore?`를 3a 묶음 패스스루 자리에 더해 `LiveWorldWiring` → `buildGameCommandDeps` → 라우터로 잇고, 부팅이 `BoardRepository`를 만들어 싣게 하며, 실소켓·실 Mongo로 관통을 검증한다(G2, D11).
- **Tasks**:
  - [x] T6.1 — Write failing wiring and registration tests
    - 새 `ws/liveWorldWiring.boardStore.test.ts`(< 100): `liveWorldWiring.mailStore.test.ts` 모양 — 묶음 값이 그대로 넘어가고, 없으면 `undefined`.
    - 새 `ws/router.board.test.ts`(< 200): `board` deps가 있으면 다섯 type이 등록되고, 없으면 `unknown_type`.
  - [x] T6.2 — Add the boardStore pass-through and register board commands
    - `liveWorldWiringBundle.ts`: `MailStore` 타입 import 줄 바로 뒤 `BoardStore` 타입 import, `mailStore?` 필드 바로 뒤 JSDoc + `readonly boardStore?: BoardStore`. 기존 "3b가 같은 자리에 …" 주석 줄은 바꾸지 않는다.
    - `liveWorldWiring.ts`(+3 이하): `mailStore` 필드 바로 뒤 JSDoc 1줄 + 필드 1줄, 반환 객체 `mailStore: bundle.mailStore,` 바로 뒤 `boardStore: bundle.boardStore,`.
    - `commandRegistryDeps.ts`: Pick에 `| 'boardStore'`, import `assembleBoardDeps`, `return {` 바로 앞 `const board = assembleBoardDeps(wiring.castDeps, wiring.boardStore)`, `mail: …` 줄 바로 뒤 `board,`. 레인 인스턴스를 Story 7의 `봐` 분기와 나누기 위해 지역 상수로 한 번만 만든다.
    - `router.ts`: 병행 토픽 절의 자리에 import 2줄, `readonly board?: BoardHandlerDeps` 필드(JSDoc 포함), `if (deps?.board !== undefined) { … }` 등록 블록.
    - `server/src/index.ts`: `MailRepository` import 줄 바로 뒤 `BoardRepository` import, `const mails = …` 바로 뒤 `const boards = new BoardRepository(conn.db)`, `init` 병렬 목록은 기존 줄을 바꾸지 않도록 다음 줄에 `await boards.init()`을 더하고, 묶음의 `mailStore` 줄 바로 뒤 주석 + `boardStore: boards,`.
  - [x] T6.3 — Write the live-world socket integration test
    - `mongoSocketHarness.testutil.ts`의 `buildMongoSocketApp`에 선택 인자 `board?: { readonly store: BoardStore }`와 묶음 spread 1줄을 더한다(허용 목록, 기존 줄 무변경).
    - 새 `ws/boardLiveWorld.integration.test.ts`(< 400, 실 소켓·실 Mongo, `mailLiveWorld.integration.test.ts` 모양). 두 방(같은 type 100 게시판, 서로 다른 방)과 캐릭터 A(비-DM)·B(비-DM)·D(DM, class 12):
      - A `board:compose` → `board:composing`, 같은 방 B에 `board:observed{write}`. A `board:post{title, lines}` → `board:posted`, `boardPosts`에 번호 2 문서가 바로 있다(SaveEngine flush 전).
      - B `board:read{2}` → `board:article`(`readnum` 0), DB `readnum` 1, A에게 `board:observed{read}`. A 자기 글 읽기 → 조회수 불변.
      - B `board:delete{2}` → `noPermission`. A `board:delete{2}` → `board:deleted{restored:false}`. B `board:list` → 2번 없음. D `board:list` → 2번 행 `readnum` −1(조회 1의 부호 반전, board.c:445 — 구현 중 정정). D `board:delete{2}` → `{restored:true}`.
      - 다른 방의 같은 type 게시판에서 `board:list`가 같은 글을 보여 준다.
      - `board:post` 제목 41바이트 → `bad_payload`(스키마). 저장소를 주지 않은 앱에서 `board:list` → `unknown_type`.
- **허용 목록**: `packages/server/src/ws/mongoSocketHarness.testutil.ts`(선택 인자 `board`와 묶음 spread 1줄 추가, 기존 줄 무변경).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/liveWorldWiring.boardStore src/ws/router.board src/ws/boardLiveWorld`가 exit 0이다.
  - [x] 3a 회귀: `pnpm --filter server exec vitest run src/ws/router.mail src/ws/mailLiveWorld src/ws/liveWorldWiring.mailStore src/ws/handlers/mail`가 exit 0이다.
  - [x] `git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/plugin.ts`가 exit 0이고 출력이 없다.
  - [x] `pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: d1996e758c97e9f2c5fe7dd28057c7e222674d52
- **Commit**: `feat(server): 게시판 저장소를 주입하고 게시판 명령을 등록한다`
  ```
  라이브 월드 묶음에 선택 필드 boardStore를 더해 명령 deps까지 그대로
  넘기고, 저장소가 있을 때만 게시판 명령 다섯 개를 등록한다. 부팅은
  BoardRepository를 만들어 인덱스를 보장한 뒤 묶음에 싣는다.
  registerWebsocket 인자는 늘리지 않는다.

  Refs #37
  ```

### [x] Story 7: `봐` 게시판 분기
- **Type**: tdd
- **Goal**: `봐`가 찾은 물건이 SP_BOARD면 `info:result` 대신 그 물건의 type으로 목록 경로(관찰자 `board:observed{list}` → type 검사 → `board:listing`)를 타고, 저장소가 없는 조립에서는 일반 묘사(L-D3)로 간다(G3, D8, OQ3·OQ6).
- **Tasks**:
  - [x] T7.1 — Write failing look-branch tests
    - 새 `ws/handlers/infoLook.board.test.ts`(< 300):
      - 방 바닥 SP_BOARD 게시판 `게시판 봐` → 응답 `[]`(fire-and-forget), 본인에게 `board:listing`, 같은 방 관찰자에게 `board:observed{list}`. `info:result`가 나가지 않는다.
      - `봐`가 찾은 물건을 쓴다: 같은 방에 "낡은 게시판"(SP_BOARD, type 100)과 "은영단 게시판"(special 7, type 107)이 있을 때 `은영단 봐`는 일반 묘사, `낡은 봐`는 type 100 목록(키워드 첫 일치가 아님, command2.c:111).
      - SP_BOARD지만 type 표 밖 → 통지 뒤 `invalidBoard` 거부.
      - `board` deps가 없는 조립 → 기존 `info:result{kind:'item'}`(L-D3 그대로).
      - 출구·소지품·생물 판정 순서는 바뀌지 않는다(기존 `infoLook` 테스트가 수정 없이 통과).
  - [x] T7.2 — Add optional board deps to InfoHandlerDeps and branch in lookItem
    - `infoDeps.ts`: `InfoHandlerDeps`에 `readonly board?: BoardHandlerDeps`(OQ6의 답 — `sendToCharacter`·저장소·레인은 이 묶음 안에 있다), `assembleInfoDeps`에 다섯째 선택 인자 `board`.
    - `commandRegistryDeps.ts`: `info: assembleInfoDeps(` 호출의 `wiring.resolveRoomById,` 줄 바로 뒤에 `undefined, // 벽시계는 기본값`과 `board,` 두 줄을 더한다(기존 줄 무변경, Story 6의 지역 상수 재사용 — 같은 레인 인스턴스).
    - `infoLook.ts`: `lookItem`이 물건을 찾은 직후 `special === SP_BOARD`이고 `ctx.deps.board`가 있으면 `startBoardListing`을 부른다(분기 로직은 `ws/handlers/board.ts`, 여기는 호출만). `lookItem` 반환 타입을 `HandlerResult | undefined`로 넓히고 `runLook`도 같다 — `infoCommand.ts`는 이미 `HandlerResult | undefined`를 돌려주므로 바뀌지 않는다.
  - [x] T7.3 — Extend the live-world integration with the look branch
    - `boardLiveWorld.integration.test.ts`에 `게시판 봐`(`info:query{look, target:'게시판'}`) → `board:listing`·관찰자 통지 행을 더한다(새 파일이라 허용 목록 밖).
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/infoLook src/ws/handlers/infoCommand src/ws/infoDeps src/ws/boardLiveWorld`가 exit 0이다.
  - [x] 기존 봐 테스트 무수정: `git diff --exit-code --name-only "$BASE" -- 'packages/server/src/ws/handlers/infoLook*.test.ts' 'packages/server/src/ws/handlers/infoCommand*.test.ts' ':!packages/server/src/ws/handlers/infoLook.board.test.ts'`가 exit 0이고 출력이 없다.
  - [x] `infoLook.ts` 증분이 B + 10 이하다.
  - [x] `pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: 3684aa9aa3dc49a42bed02bb0f3ffa4751d45a9a
- **Commit**: `feat(server): 봐가 찾은 게시판 물건은 게시판 목록으로 답한다`
  ```
  봐가 찾은 물건이 SP_BOARD면 아이템 묘사 대신 그 물건의 게시판 목록을
  보내고 같은 방 관찰자에게 알린다. 게시판 저장소가 없는 조립에서는
  기존 일반 묘사를 유지한다.

  Refs #37
  ```

### [x] Story 8: 게시판 입력란 해석
- **Type**: tdd
- **Goal**: `게시판`·`써`·`<번호> 읽어`·`게시판 <번호> 글삭제`를 SOV로 해석해 와이어 명령 또는 원문 로컬 거부로 바꾼다(G2, 스펙 §3.6 해석 표, OQ5(2)).
- **Tasks**:
  - [x] T8.1 — Write failing interpretation table tests
    - 새 `commandLine/interpretBoardCommand.test.ts`(< 400), 스펙 §3.6 표 전 행:
      - `게시판`·`아무거나 게시판` → `board:list`. `써`·`책 써` → `board:compose`.
      - `3 읽어` → `board:read{number: 3}`, `999999 읽어` → `{number: 999999}`, `1000000 읽어`·`99999999999999999999 읽어` → 로컬 거부 `outOfRange`.
      - `읽어`·`1 읽어`·`0 읽어`·`-3 읽어` → `item:read{}`(원본 `val[0] > 1`만 게시판). `3 두루마리 읽어`(인자 있음) → 기존 지목 읽기.
      - `게시판 5 글삭제` → `board:delete{number: 5}`. `게시판 글삭제`·`게시판 1 글삭제` → `board:delete{number: 1}`(서버가 클래스로 판정). `글삭제`·`책 3 글삭제` → 로컬 거부 `deleteUsage`. `게시판 0 글삭제`·`게시판 -2 글삭제`·`게시판 1000000 글삭제` → 로컬 거부 `outOfRange`(OQ5(2)).
      - 기대 문구는 리터럴로 적는다(`'범위에 벗어나는 게시물입니다.'`, `'사용법: 게시판 <번호> 글삭제'`).
    - 새 `commandLine/interpretBoardCommand.property.test.ts`(< 200): 임의 정수 n과 임의 인자로 만든 줄의 결과가 `bad_payload`를 낼 명령이 아니다 — 결과가 `command`면 `clientCommandSchema.safeParse`가 성공한다(2000회).
  - [x] T8.2 — Implement interpretBoardCommand and wire HANDLERS and readscroll
    - 새 `commandLine/interpretBoardCommand.ts`(< 80): `BoardHandler = 'look_board' | 'writeboard' | 'del_board'`, `interpretBoardRead(verbValue)`.
    - `interpretCommandLine.ts`: 병행 토픽 절의 자리에 import 1줄 + `['look_board', …]`·`['writeboard', …]`·`['del_board', …]` 3행.
    - `interpretItemUseCommand.ts`: `readscroll`이고 인자가 없고 `verbValue > 1`이면 `interpretBoardRead`로 간다. 머리 주석 4-5행의 "범위 밖(E7)" 문장을 게시판 분기 설명으로 고친다.
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine`가 exit 0이다(기존 `interpretItemUseCommand`·`interpretCommandLine*` 테스트 무수정 통과).
  - [x] `grep -nE "'(look_board|writeboard|del_board)'" packages/client/src/commandLine/interpretCommandLine.ts`가 3줄을 출력한다.
  - [x] `pnpm --filter client exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: b469c173bb0e45ded7f2a32cf060f680d2535079
- **Commit**: `feat(client): 게시판 목록·쓰기·읽기·글삭제 입력을 해석한다`
  ```
  게시판·써·<번호> 읽어·게시판 <번호> 글삭제 입력을 게시판 명령으로
  보낸다. 번호 없는 읽어와 1 읽어는 기존 아이템 읽기로 남고, 사용법과
  범위 밖 번호는 원문 문구로 로컬에서 거부한다.

  Refs #37
  ```

### [x] Story 9: composer 게시판 갈래와 게시판 문구
- **Type**: tdd
- **Goal**: 3a composer에 `board:composing` 시작 행과 `board` 갈래(제목 → 본문, 빈 제목·`!!` 취소, `.` 등록)를 더하고, 게시판 이벤트 6종의 로그 문구를 원문 서식으로 그린다(G4, D9·D10·D12, OQ5(1)).
- **Tasks**:
  - [x] T9.1 — Write failing board branch transition tests
    - 새 `commandLine/composerBoard.test.ts`(< 400), 스펙 §3.6 전이 표 전 행(3a `composer.test.ts`의 행 표 형식):
      - idle + `board:composing` → `board{stage:'title'}`, 자리표시 `'제목: '`.
      - title + 빈 줄 → notice `'게시물 작성을 취소합니다.'`, idle. title + 금지 문자만 든 줄 → 같은 취소(OQ5(1)). title + `'  공지  '` → 앞뒤 공백 보존 제목, 작성 안내 두 줄을 `\n`으로 이은 notice 하나, `board{stage:'body', lines:[]}`, 자리표시 `'  1: '`. 제목 41바이트 입력 → 40바이트로 잘림(글자 경계).
      - body + `'!!'`·`'!!무엇'` → 취소 notice, idle, send 없음. body + `'.'`·`'.나머지'` → `board:post{title, lines}` send, idle. body + 일반 줄 → 금지 문자 제거·255바이트 절단·빈 줄 보존, 자리표시 `'  2: '`·`' 10: '`·`'100: '`(`%3d: `). 100줄 뒤 일반 줄 → notice `tooLong`, 줄 추가 없음, 그 뒤 `.`는 100줄로 등록.
      - 새 `board:composing`·`mail:composing`이 진행 중 갈래를 덮는다.
      - 힌트: 제목 단계·본문 단계(`n/100줄`).
    - `composer.test.ts`의 시작 표·갈래 표 키 단언 2줄에 `'board:composing'`·`'board'`를 더한다(허용 목록). 우편 갈래 행은 그대로 통과한다(3a 회귀).
  - [x] T9.2 — Write failing board message rendering tests
    - 새 `components/describeBoardEvent.test.ts`(< 400), 고정 epoch ms·`Asia/Seoul`로 결정적:
      - `board:listing` 0행 → `'등록된 게시물이 없습니다.'`(`// board.c:124-129`). 행 있음 → 머리 `' 번호 올린이       날짜  줄수 조회 제목'` + `'-'.repeat(75)` + 행 `" %4d %-12s %02d/%02d %4d %4d %-40s"`(`// board.c:141-161`). 올린이·제목 폭은 원본 바이트 폭(`padLegacy`, 한글 2). 음수 `readnum`은 그대로(`  -2`).
      - `board:article` → `'번호: 2  올린이: 철수  제목: 공지'` / `'올린날: 2026년 12월 21일 9시 5분  총줄수: 3  읽은횟수: 0'`(네 자리 연도, D12 — `// board.c:367-374`, 원문 `19%d년` 결함은 옮기지 않음) / `'-'.repeat(63)` / 본문 줄(빈 줄·들여쓰기 보존).
      - `board:composing` → `'제목: '`, `board:posted` → `'게시물이 등록되었습니다.'`, `board:deleted` → 삭제·복구 두 문구, `board:observed` → `'<이름>님이 게시판을 봅니다.'`·`'…게시판에 글을 씁니다.'`·`'…게시판의 글을 읽습니다.'`.
    - 새 `App.board.test.tsx`(< 300, `App.mail.test.tsx` 모양): `써` → `board:compose` 송신, `board:composing` 수신 뒤 `공지` → 안내, 줄 두 개, `.` → `board:post{title:'공지', lines:[…]}` 하나가 나가고 명령 해석으로 돌아온다. 쓰는 중 줄은 별칭·명령 대기열을 거치지 않는다. `!!`로 취소하면 아무것도 보내지 않는다.
  - [x] T9.3 — Implement composerBoard.ts and register the board branch
    - 새 `commandLine/composerBoard.ts`(< 120): `BoardComposerState{kind:'board', stage:'title'} | {kind:'board', stage:'body', title, lines}`, `startBoardComposer()`, `boardComposerBranch`. 정규화는 `stripForbiddenChatChars` + `truncateLegacyBytes`(3a `normalizeMailLine` 형태).
    - `composer.ts`: `ComposerState` 합집합·`ComposerStartType`·`COMPOSER_START_TABLE`·`COMPOSER_BRANCHES`에 board를 더한다. 합집합 인덱싱이 좁혀지지 않으면 `branchOf`에서 `as ComposerBranch<ActiveComposerState>`로 우회한다(`mail.md` composer 계약). `useComposer.ts`·`App.tsx`는 바꾸지 않는다.
  - [x] T9.4 — Implement describeBoardEvent and delegate from describeEvent
    - 새 `components/describeBoardEvent.ts`(< 150): 문구는 shared `BOARD_TEXT`가 단일 출처. 날짜는 `Intl.DateTimeFormat`(`timeZone: 'Asia/Seoul'`) 부분값으로 조립한다(`describeMailEvent.ts` 선례).
    - `describeEvent.ts`: 병행 토픽 절의 자리에 import 1줄 + 위임 2줄.
    - `EventLog.tsx`: `MULTILINE_EVENT_TYPES`의 `'mail:letters',` 바로 뒤에 `'board:listing',`·`'board:article',`(정렬 공백·본문 들여쓰기 보존).
- **허용 목록**: `packages/client/src/commandLine/composer.test.ts`(시작 표·갈래 표 키 단언 2줄에 board 키 추가).
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/composer src/components/describeBoardEvent src/App.board src/App.mail`가 exit 0이다.
  - [x] `useComposer.ts`·`App.tsx`·`composerMail.ts` 무변경 — 공통 지침의 동결 파일 검사가 exit 0이다.
  - [x] `composer.ts`가 200줄 미만이다 — `test "$(wc -l < packages/client/src/commandLine/composer.ts)" -lt 200`이 exit 0이다.
  - [x] `pnpm --filter client exec tsc --noEmit`과 `pnpm --filter client exec vitest run`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: 84cace337fa2bd3cbd35cef82038319a1e86c525
- **Commit**: `feat(client): 게시판 글쓰기 줄 모으기와 게시판 문구를 더한다`
  ```
  쓰기 허락을 받으면 입력란이 제목과 본문 줄을 모아 . 에서 게시물 하나로
  보낸다. 빈 제목과 !! 로 시작하는 줄은 작성을 취소한다. 게시판 목록·
  글·등록·삭제·관찰 문구를 원본 서식으로 그리고 날짜는 서울 시각 네
  자리 연도로 쓴다.

  Refs #37
  ```

### [ ] Story 10: 방 게시판 기준 문서
- **Type**: config
- **Goal**: 새 `docs/specs/bulletin-boards.md`에 판정 표·저장 모델·와이어·composer 게시판 갈래·결정·원본과의 알려진 차이를 두고, 관련 문서에는 버전·링크·한 줄 갱신만 한다(G5, D16, 스펙 §3.11).
- **Tasks**:
  - [ ] T10.1 — Write bulletin-boards.md from the implemented code
    - 구성은 `docs/specs/mail.md`를 따른다: 개요·범위 밖, 구조 표(실제 파일 경로), 판정 표(원본 줄·처리 위치: 동기 게이트·레인), 핸들러와 레인, `봐` 분기, 저장(`boardPosts`·`boardCounters`, 번호 = `seq + 1`, 송출 정규화 대칭), 와이어(상한 표, 명령·이벤트 표, `PROTOCOL_VERSION` = BASE_V + 1과 재번호 규칙), 클라이언트(해석 표, 문구, composer 게시판 갈래 전이 표 — composer 공통 계약은 `mail.md` 링크), 제약사항, 원본과의 알려진 차이(셸 인젝션 제거, 원자 번호·첫 번호 2, 줄수 +1·19xx년·PNOBRD 덮어쓰기·핸들 누수 미이식, 쪽 넘기기 대신 최신 100행, 투명 행위자 통지 생략, 파일 실패 문구 미이식), Decisions(스펙 D1~D16 중 유효한 것과 OQ1~OQ6의 답, 이 계획의 결정).
  - [ ] T10.2 — Update linked reference documents with versions and links
    - `transport-protocol.md`(+3 이하): 버전 줄·직전 bump 문단 한 개·링크.
    - `persistence.md`: 리포지토리 목록에 `BoardRepository` 한 줄. `save-policy.md`: "우편 — 즉시 단일 문서 쓰기" 행 옆에 게시판 행 또는 같은 행에 `BoardRepository` 덧붙임.
    - `info-commands.md:298`(L-D3)·`:310`(봐 비범위의 "게시판 목록") → 새 문서 링크로 고친다.
    - `items-equipment.md:531`·`:554`의 게시판 읽기 범위 밖 문장 → 새 문서 링크.
    - `command-line-verbs.md`의 남는 passthrough 표에서 `#37 E7 — room-bulletin-boards` 행을 지운다.
    - `mail.md`: 범위 밖 첫 항목과 "3b가 더할 자리" 문단 끝에 `bulletin-boards.md` 링크를 더한다.
    - `social-chat.md` 관련 문서에 링크 한 줄, `glossary.md`에 "게시판" 한 행.
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [ ] `docs/specs/bulletin-boards.md`가 있고 400줄 미만이다.
  - [ ] 새 문서가 실제 파일 경로를 가리킨다 — 문서의 `packages/…` 경로마다 `test -e`가 성공한다(점검 결과를 Story 보고서에 적는다).
  - [ ] 새 문서와 `transport-protocol.md`의 버전 숫자가 `$((BASE_V + 1))`과 같다 — `grep -nE "v$((BASE_V + 1))|$((BASE_V + 1))" docs/specs/bulletin-boards.md docs/specs/transport-protocol.md`가 두 파일 모두에서 출력이 있다.
  - [ ] `grep -nE "room-bulletin-boards" docs/specs/command-line-verbs.md`가 exit 1이고 출력이 없다.
  - [ ] `grep -nE "게시판은 #37" docs/specs/info-commands.md`가 exit 1이고 출력이 없다.
  - [ ] `transport-protocol.md` ≤ B + 3, `glossary.md` ≤ B + 1, 그 밖의 기존 문서 ≤ B + 6.
  - [ ] 공통 지침의 동결 파일·새 파일 400줄 검사를 통과한다.
- **Commit**: `docs(specs): 방 게시판 기준 문서를 더한다`
  ```
  게시판 판정 표·저장 모델·와이어·입력란 해석·글쓰기 줄 모으기 갈래·
  결정·원본과의 알려진 차이를 새 기준 문서에 둔다. 전송 프로토콜·영속·
  저장 정책·정보 명령·아이템·입력란 동사·우편 문서에는 버전과 링크만
  더한다.

  Refs #37
  ```

## 스펙과 다르게 판단한 점

1. **저장소 계약 파일 `board/boardStore.ts`를 더한다.** 스펙 §3.1은 `repo/boardRepository.ts`만 두지만, 3a는 `mail/mailStore.ts`(`MailStore` 계약)를 두고 묶음 파일이 타입만 가져가게 했다. 같은 관례로 `BoardStore` 인터페이스를 두고, 부팅은 `BoardRepository` 인스턴스를 그대로 싣는다(이름 조회가 필요 없어 3a처럼 합성 함수는 두지 않는다).
2. **저장소 메서드에 `findPost`를 더한다.** 스펙의 메서드 목록(`allocateNumber`·`insertPost`·`listPosts`·`readAndCount`·`toggleDeleted`)만으로는 읽기의 "삭제된 게시물"·관찰자 통지와 글삭제의 권한 판정을 원자 갱신 **전에** 할 수 없다. 조회 → 판정 → 원자 갱신 순서로 하고, 그 사이에 글이 사라지면 원자 갱신의 null을 "범위에 벗어나는 게시물입니다."로 답한다.
3. **번호 발급은 `seq + 1`로 첫 번호 2를 낸다.** 스펙 §3.5는 `$inc` upsert의 결과를 "첫 값 2"라 적었지만 `$inc` upsert의 첫 결과는 1이다. 카운터 `seq`를 "발급한 개수"로 두고 번호를 `seq + 1`로 써서 단일 원자 연산을 유지한다.
4. **직렬 레인을 둔다.** 스펙은 레인을 말하지 않지만 3a 실제 구현(`ws/handlers/mail.ts`)은 은행 레인을 재사용해 연달아 친 명령의 순서를 지킨다. 게시판도 `써`·`.` 직후의 `게시판`이 등록 전 목록을 보지 않게 같은 구조를 쓰고, 대기열 포화 문구 `BOARD_TEXT.busy`(포트 문구)를 더한다. `board:compose`는 저장소가 필요 없어 레인을 타지 않는다.
5. **`봐` 분기의 연결 지점은 `ws/handlers/board.ts`의 `startBoardListing`이다.** 스펙 §3.4는 분기 로직을 `board/boardService.ts`에 두라고 했지만 목록 경로는 레인·송신기를 쓰는 ws 계층 일이다. 순수 판정은 `boardGates`·`boardService`에, 레인 제출·관찰자 통지는 핸들러 파일에 두고 `infoLook.ts`는 호출만 한다. 비동기 응답은 빈 배열 `[]`로 돌려 `runLook`의 `??` 연쇄가 다음 단계(생물)로 넘어가지 않게 한다.
6. **OQ6의 답: `InfoHandlerDeps`에 `board?: BoardHandlerDeps` 하나를 더한다.** 스펙 OQ6의 `boardStore?`·`sendToCharacter` 두 필드 대신 게시판 deps 묶음을 그대로 넣어, 명령 경로와 `봐` 경로가 같은 레인 인스턴스를 쓴다. `commandRegistryDeps.ts`의 `assembleInfoDeps` 호출에는 기존 줄을 바꾸지 않으려고 `undefined`(벽시계 기본값)와 `board`를 더한다. 그래서 `commandRegistryDeps.ts` 증분 상한은 스펙 표의 +2가 아니라 B + 8이다.
7. **OQ3의 답: 클라이언트 전제를 깨지 않는다.** 클라이언트에서 `info:result`를 읽는 곳은 로그 문구(`describeInfoEvent`·`describeLookEvent`)·`EventLog` 상태 색·`errorLifetime` 분류뿐이고 행동 막대·패널은 읽지 않는다(`grep "'info:result'" packages/client/src`). `board:listing`도 `CLEARS_TRANSIENT_ERROR` true라 오류 해제 동작이 같다.
8. **OQ4의 답: `postedAt`은 epoch ms 정수다**(3a `mail:letters.sentAt` 선례).
9. **OQ5의 답: 둘 다 로컬 처리한다.** 제목 단계에서 금지 문자 제거 뒤 빈 문자열은 빈 줄과 같이 취소한다. `게시판 <번호> 글삭제`의 999999 초과·1 미만(0·음수) 번호는 로컬 거부 "범위에 벗어나는 게시물입니다."다. 스펙 §3.6은 0만 적었지만 음수도 와이어 스키마(`number ≥ 1`)가 `bad_payload`로 거부하므로 같은 문구로 맞춘다.
10. **OQ1·OQ2는 스펙 기본값을 그대로 쓴다.** 상한 숫자(글 100줄·줄 255바이트·목록 100행)를 두고 게시판당 글 수 상한은 두지 않는다. 확정 실패 때 초안은 3a OQ4의 답대로 버린다.
11. **송출 정규화를 올린이 이름·관찰자 행위자 이름까지 대칭으로 한다(#338·#356).** 스펙은 제목·줄 정규화만 적었다. 저장 스키마는 이름도 길이만 보고, 송출 때 이름 금지 문자를 지운 뒤 40자로 자른다. 그래서 이벤트 스키마의 `author`는 0~40자, 이벤트 `title`은 0~40바이트를 허용한다(명령 `board:post.title`은 1~40바이트 그대로). 관찰자 이름이 지운 뒤 비면 통지를 생략한다(`info:observed` 선례).
12. **작성 안내 두 줄은 notice 하나로 낸다.** composer의 notice는 `client.rejectLocally`(오류 배너, 마지막 하나만 보인다)로 표시되므로 두 문장을 `\n`으로 이은 notice 하나로 보낸다. `useComposer.ts`·`App.tsx`는 바꾸지 않는다.
13. **바꾸는 파일을 스펙 §3.1·§3.9 밖으로 셋 더한다.** `EventLog.tsx`(목록·글의 정렬 공백 보존, 3a `mail:letters` 선례), `mongoSocketHarness.testutil.ts`(실소켓 통합의 선택 인자, 3a `mail` 인자 선례), `docs/specs/command-line-verbs.md`·`mail.md`(PR #352·#353으로 생긴 문서의 게시판 언급 갱신). 줄 수 기준은 스펙의 `725bb2c8` 값 대신 `b55cdcce` 기준으로 Story 1에서 다시 잰다.
14. **client 경로는 실제 코드(`packages/client/src/commandLine/…`·`components/…`·`transport/…`)를 따른다.** `useComposer`는 `commandLine/useComposer.ts`, `errorLifetime.ts`는 `transport/`에 있다.
