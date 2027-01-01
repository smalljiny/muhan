# Implementation Plan: mail-delete-button

## Overview

받은 편지 아래에 `편지 지우기` 버튼을 두고, 한 번 더 물은 뒤 화면에 보인 편지만 지운다. 편지마다 `id`를 싣고(Story 1), 그 id를 받은 `mail:delete`가 그 편지만 지우게 하고(Story 2), 로그의 편지 표에 버튼과 묻는 줄을 둔다(Story 3).

## Spec Reference

> Based on: `docs/topics/mail-delete-button/spec.md`

### 모든 Story에 적용하는 것

- 커밋마다 `pnpm build`, `pnpm type-check`, `pnpm test`가 통과한다. `type-check`는 `shared`의 `dist`를 읽으므로 `pnpm build`를 먼저 돌린다.
- 새 시험은 고치기 전 코드에서 실패하는 것을 먼저 본다. 처음부터 통과하는 시험에는 `// 처음부터 통과하는 회귀 시험이다.`를 적는다.
- 고친 파일의 머리말과 주석이 바뀐 동작과 맞지 않으면 같은 Story에서 고친다. `docs/specs/`와 `DESIGN.md`는 뒤의 문서 단계에서 고치며 Story에 넣지 않는다.
- 파일은 800줄을 넘지 않는다. `packages/client/src/transport/wsClient.ts`는 지금 767줄이라 메서드 하나와 짧은 주석만 더한다.

### 계획에서 정한 것

| 항목 | 정한 것 | 까닭 |
|---|---|---|
| `letterIds` 와이어를 두는 Story | 1이 아니라 2 | 서버가 `letterIds`를 무시하는 커밋이 있으면 고른 편지만 지우라는 명령이 편지를 모두 지운다 |
| 새 저장소 메서드 | `deleteLetters(recipientId, letterIds)`를 따로 둔다 | `deleteAllForRecipient`에 선택 인자를 더하면 빠진 인자가 모두 지우기가 된다 |
| 화면 부품의 자리 | 새 파일 `MailDeletion.tsx`, 마지막 편지 구역의 밖 | 여닫을 때 편지 표를 다시 그리지 않는다. 기존 e2e가 세는 편지 구역과 그 안의 버튼 수도 그대로다 |
| 보내기와 로그 내리기의 순서 | 먼저 보내고, 보냈을 때만 바닥으로 내린다 | 못 보냈을 때 묻는 줄과 읽던 자리를 둔다. 기존 표 버튼은 먼저 내린다 |
| 줄이 다 보일 만큼만 내리는 기능 | `GameLogScroller.revealBottomOf` | 스크롤 위치와 바닥 판정을 이 클래스만 갖는다 |
| `그만두기`의 Tab | 지난 항목에서도 갈 수 있다 | 스펙이 늘 누를 수 있다고 했다. 탭에서 막은 로그(`TabbableContext`)는 그대로 따른다 |

## Story List

### [x] Story 1: 받은 편지마다 id를 싣는다

- **Type**: tdd
- **Goal**: `mail:letters`의 편지마다 필수 `id`가 실리고 프로토콜 번호가 101이 된다. 화면의 동작은 바뀌지 않는다.
- **Tasks**:
  - [x] T1.1 — 편지 id의 와이어 시험을 쓰고 실패를 확인한다
    - `packages/shared/src/protocol/mailEvents.test.ts`: `id`가 없는 편지, 빈 `id`, 65자 `id`를 거부하고 1자와 64자를 받는다. `letter` 헬퍼에 `id`를 더한다.
    - `packages/shared/src/protocol/version.test.ts`(제목과 값)와 `index.test.ts:93`을 101로 고친다. 번호를 글자로 적은 시험은 이 둘뿐이다.
  - [x] T1.2 — 편지 스키마에 필수 id를 더하고 번호를 101로 올린다
    - `packages/shared/src/protocol/mailEvents.ts`: `mailLetterViewSchema`에 `id: commandIdSchema`(`payloads.ts`의 1~64자). 서버의 id는 ObjectId hex 24자이고, 클라이언트가 `mail:delete`에 그대로 돌려보내므로 명령 쪽과 같은 규칙을 쓴다고 주석에 적는다.
    - `packages/shared/src/protocol/version.ts`: `PROTOCOL_VERSION = 101`. 기존 형식대로 `101 — mail-delete-button:` 항목을 더한다. 이 Story에서는 편지의 `id`만 적는다. 병합 직전 develop 값(100) + 1이며, 앞서면 develop + 1로 다시 매긴다고 적는다.
  - [x] T1.3 — 서버가 저장된 편지의 id를 싣게 한다
    - 시험 먼저: `packages/server/src/mail/mailService.test.ts`의 `readMail` 기대값에 `id`(`'a'`, `'b'`), `ws/handlers/mail.test.ts`의 기대값에 `id`(`'l-첫째'`, `'l-둘째'`), `ws/handlers/mail.timeout.test.ts`에 `id: expect.any(String)`을 더한다.
    - 구현: `packages/server/src/mail/mailService.ts`의 `toLetterView`에 `id: letter._id`를 더한다.
  - [x] T1.4 — 나머지 편지 시험 자료에 id를 더한다
    - shared: `mailWire.test.ts`, `marriageWire.test.ts`
    - client: `src/App.mailReply.test.tsx`, `src/components/GameLog.mail.test.tsx`, `src/components/logTable.mail.test.ts`, `src/components/gameLogRows.table.test.ts`, `src/components/describeMailEvent.test.ts`, `src/test/serverEventSamples.social.testutil.ts`
    - client e2e: `e2e/logTables.spec.ts`, `e2e/textSize.spec.ts`
    - 한 이벤트에 편지가 여럿이면 `id`를 서로 다르게 둔다.
  - [x] T1.5 — 편지를 그리는 기존 e2e가 그대로 통과하는지 확인한다
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`가 통과하고, `id`가 없거나 비었거나 65자인 편지를 거부하는 시험이 있다
  - [x] `pnpm --filter server test`가 통과하고, `readMail`과 `mail:read` 핸들러의 시험이 저장된 `_id`와 같은 `id`를 확인한다
  - [x] `grep -rnE 'toBe\(100\)' packages/shared/src/protocol/version.test.ts packages/shared/src/protocol/index.test.ts`가 출력 없이 종료 코드 1로 끝난다
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test`가 통과한다
  - [x] 편지를 그리는 기존 e2e가 그대로 통과한다: `pnpm --filter client e2e logTables.spec.ts textSize.spec.ts`
  - [x] 이 Story에서 고친 `.ts`·`.tsx` 파일만 인자로 준 `pnpm exec prettier --check <고친 파일들>`이 통과한다
- **Done**: e4a7c8c1707d013452873e5c0deaf7d8961848bc
- **Commit**: `feat(shared): 받은 편지마다 id를 싣고 프로토콜을 101로 올린다`

  ```
  화면에 보인 편지만 골라 지우려면 편지를 가리킬 값이 있어야 한다.
  mail:letters의 편지에 저장된 편지의 id를 싣는다.
  ```

### [x] Story 2: 고른 편지만 지운다

- **Type**: tdd
- **Goal**: `mail:delete`에 `letterIds`가 있으면 본인이 받은 편지 가운데 그 id의 편지만 지운다. 없으면 지금처럼 모두 지운다. 빈 배열은 어느 층에서도 모두 지우기가 되지 않는다.
- **Tasks**:
  - [x] T2.1 — letterIds의 와이어 시험을 쓰고 스키마를 더한다
    - `packages/shared/src/protocol/mailCommands.test.ts`: 1개, 40개, 중복 id를 받는다. 빈 배열, 41개, 빈 문자열, 65자, 문자열이 아닌 원소, `null`을 거부한다. `mail:read`에 `letterIds`를 실으면 거부한다(회귀).
    - `packages/shared/src/protocol/mailCommands.ts`: `letterIds: z.array(commandIdSchema).min(1).max(MAILBOX_READ_LIMIT).optional()`. 머리말의 "인자가 없다"를 고치고, 명령의 `id`는 상관 키이며 편지의 id가 아니라고 적는다.
    - `version.ts`의 101 항목에 `mail:delete`의 선택 `letterIds`를 더한다. 번호는 그대로 101이다.
  - [x] T2.2 — 저장소에 고른 편지를 지우는 메서드를 더한다
    - 시험 먼저, `packages/server/src/repo/mailRepository.test.ts`: 그 id의 편지만 지운다. 남이 받은 편지의 id와 없는 id는 오류 없이 지나가고 남의 편지가 남는다. 중복 id를 받는다. 빈 배열, 41개, 빈 문자열, 문자열 아닌 원소(`{ $ne: null }` 등)는 거부하고 편지가 하나도 지워지지 않는다.
    - `packages/server/src/repo/mailRepository.ts`: `deleteLetters(recipientId, letterIds)`는 `deleteMany({ ...this.filterFor(recipientId), _id: { $in: <검증한 letterIds> } })`다. 검증은 `memoRepository.ts`의 `deliveredIdsSchema`처럼 1~40개의 비지 않은 문자열로 한다.
    - 클래스 주석의 "사용자 문자열은 필터로 가지 않는다"를 고친다. 편지 id는 검증한 문자열로만 필터에 들어가고, 받는 사람 조건이 늘 함께 걸린다.
    - `packages/server/src/repo/mailboxRepositories.timeout.test.ts`의 쓰기 목록에 새 메서드를 더한다. 같은 목록의 모두 지우기와 편지가 겹치지 않게 없는 id나 따로 심은 편지를 쓴다.
  - [x] T2.3 — MailStore와 deleteMail이 고른 편지를 지우게 한다
    - 시험 먼저, `packages/server/src/mail/mailService.test.ts`: `letterIds`가 있으면 `deleteLetters`만, `undefined`이면 `deleteAllForRecipient`만 부른다. 빈 배열을 직접 넘겨도 `deleteAllForRecipient`를 부르지 않는다.
    - `packages/server/src/mail/mailStore.ts`: `MailStore`, `MailStoreMails`, `createMailStore`에 `deleteLetters`를 더한다.
    - `packages/server/src/mail/mailService.ts`: `deleteMail(store, characterId, letterIds?: readonly string[])`. 가르는 조건은 `letterIds === undefined` 하나다. 길이나 참·거짓으로 가르지 않는다.
    - `MailStore`를 온전히 흉내 내는 자료에 메서드를 더한다: `mail/mailService.test.ts`, `mail/mailService.senderName.test.ts`, `mail/mailService.property.test.ts`, `mail/mailStore.test.ts`, `ws/handlers/mail.testutil.ts`.
  - [x] T2.4 — 핸들러가 letterIds를 넘기게 한다
    - 시험 먼저, `packages/server/src/ws/handlers/mail.test.ts`: `letterIds`가 저장소까지 그대로 가고, 0통이 지워져도 답은 `mail:deleted`다.
    - `packages/server/src/ws/handlers/mail.ts`: `deleteMail(store, characterId, command.letterIds)`. 주석도 고친다.
  - [x] T2.5 — letterIds가 있어도 우체국, 처리 중, 저장 실패의 답이 그대로인지 확인한다
    - 우체국 밖이면 거절하고 저장소를 부르지 않는다. 앞 편지 명령이 끝나지 않았으면 기존의 처리 중 답이 나간다. 저장소가 실패하면 기존의 오류 답이 나간다.
    - 처음부터 통과하는 경우는 회귀 시험으로 표시한다.
  - [x] T2.6 — letterIds가 없는 편지삭제가 모두 지우는지 확인한다
    - 저장소, 서비스, 핸들러의 기존 모두 지우기 시험을 고치지 않고 통과시킨다.
  - [x] T2.7 — 실제 소켓과 저장소로 읽은 뒤에 온 편지가 남는지 시험한다
    - `packages/server/src/ws/mailLiveWorld.integration.test.ts`: 편지를 읽고, 새 편지를 심은 뒤, 읽은 id로 지운다. 읽은 편지는 없고 새 편지는 남는다. 남이 받은 편지의 id를 섞어도 그 편지는 남는다. `letterIds: []`는 형식 오류이고 편지가 모두 남는다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`가 통과하고, 빈 배열과 41개를 거부하는 시험이 있다
  - [x] `pnpm --filter server test`가 통과하고, 저장소의 `deleteLetters`가 빈 배열과 문자열 아닌 원소를 거부하며 편지를 지우지 않는 시험이 있다
  - [x] `deleteMail`에 빈 배열을 넘겨도 `deleteAllForRecipient`가 불리지 않는 시험이 통과한다
  - [x] 남이 받은 편지의 id와 없는 id를 넘겨도 답이 `mail:deleted`이고 남의 편지가 남는 시험이 통과한다
  - [x] `letterIds`가 있어도 우체국, 처리 중, 저장 실패의 답이 그대로임을 보는 시험이 통과한다
  - [x] `letterIds`가 없으면 받은 편지를 모두 지우는 기존 시험이 고치지 않은 채 통과한다
  - [x] 통합 시험에서 읽은 뒤에 온 편지가 남는다
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test && pnpm deps:check && pnpm knip`이 통과한다
  - [x] 이 Story에서 고친 `.ts` 파일만 인자로 준 `pnpm exec prettier --check <고친 파일들>`이 통과한다
- **Done**: 9b327744a9b8f465530f44dd08b4784a804c56f9
- **Commit**: `feat(server): 편지의 id를 받으면 그 편지만 지운다`

  ```
  mail:delete가 선택 letterIds를 받는다. 본인이 받은 편지 가운데
  그 id의 편지만 지워, 읽은 뒤에 온 편지는 남는다.
  letterIds가 없으면 지금처럼 모두 지우고, 빈 배열은 거부한다.
  ```

### [ ] Story 3: 받은 편지 아래에 지우기 버튼과 묻는 줄을 둔다

- **Type**: tdd
- **Goal**: 마지막 편지 아래의 `편지 지우기`를 누르면 묻는 줄이 열리고, `지우기`를 누를 때만 그 항목의 편지 id로 `mail:delete`가 나간다.
- **Tasks**:
  - [ ] T3.1 — 편지 지우기를 보내는 클라이언트 동작을 더한다
    - 시험 먼저: `src/transport/`의 `wsClient` 시험(`wsClient.trade.test.ts`가 견본)에서 프레임이 `{ type: 'mail:delete', letterIds }`이고, 빈 배열과 미연결은 `false`이며 아무것도 나가지 않는다. `src/useGameActions.test.ts`의 `CASES`와 `src/commandLine/commandText.test.ts`의 "대상이 없는 글" 표에 항목을 더한다.
    - `src/transport/wsClient.ts`: `deleteLetters(letterIds: readonly string[]): boolean`은 `this.send({ type: 'mail:delete', letterIds: [...letterIds] })`를 돌려준다.
    - `src/commandLine/commandText.ts`: `PLAIN_COMMAND_TEXT.deleteLetters = '편지삭제'`.
    - `src/useGameActions.ts`: `deleteLetters`는 `sendLogged`로 보내 성공 여부를 돌려준다.
  - [ ] T3.2 — 로그가 편지 지우기 콜백을 참조를 바꾸지 않고 내려보내게 한다
    - `src/components/GameScreen.tsx`가 `onDeleteLetters={actions.deleteLetters}`를, `GameLog.tsx`가 선택 prop `onDeleteLetters?: (letterIds: readonly string[]) => boolean`을 갖는다.
    - `GameLog.tsx`의 `useTableRunners`는 이미 `onRun`을 ref로 읽어 `runFromTable`의 참조를 유지한다. `onDeleteLetters`도 같은 방법으로 ref에 담고, `useCallback`으로 `deleteFromTable(letterIds): boolean`을 만든다. 보냈을 때만 `scrollToBottom()`을 부르고 `true`를, 아니면 `false`를 돌려준다. prop이 없으면 `false`다.
    - 보내기, 로그의 `편지삭제` 줄, 묻는 줄 닫기는 같은 클릭 이벤트에서 묶여 그려진다. 그리기 직전에 바닥에 있으므로 뒤이은 줄도 따라간다.
    - `revealInLog(element)`도 `useCallback`으로 만들어 `scrollerRef.current?.revealBottomOf(element)`를 부른다.
    - 두 콜백을 `LogTableViewContext`로 넘긴다. `LogTableView.tsx`가 둘을 꺼내 `MailLogTable`에만 주고, 다른 표의 버튼 props에 섞지 않는다.
  - [ ] T3.3 — 공용 표 버튼에 ref와 펼침 상태를 더한다
    - `src/components/LogTableParts.tsx`의 `TableButton`에 선택 `ref`와 `expanded`를 더한다. `expanded`가 있을 때만 `aria-expanded`를 쓴다. 기존 버튼의 DOM은 그대로다.
  - [ ] T3.4 — 편지 지우기 버튼과 묻는 줄을 만든다
    - 시험 먼저: 새 `src/App.mailDelete.test.tsx`에 아래 동작을 적는다.
    - 새 `src/components/MailDeletion.tsx`가 버튼, 열림 상태, 버튼 ref, `useStrayTapGuard(true)`를 갖는다. `MailLogTable.tsx`는 `<li>` 안, 마지막 편지 구역 다음에 이것을 하나 둔다. 감싸는 요소는 `div`이며 `region`이 아니다.
    - id는 그 항목의 `event.letters` 전부이고, 통수는 그 항목의 편지 수(`letters.length`)다. 우편함에 남은 수나 다른 항목의 수를 쓰지 않는다.
    - 글은 한 통이면 `이 편지를 지울까요? 되살릴 수 없습니다.`, 여러 통이면 `위의 편지 3통을 지울까요? 되살릴 수 없습니다.` 꼴이다. 묻는 줄은 `role="group"`, 이름 `편지 지우기`이고 글, `지우기`, `그만두기` 순서다.
    - `편지 지우기`는 보내지 않고 줄을 연다. 열린 채 다시 눌러도 그대로다. `aria-expanded`가 열림을 나타낸다.
    - `편지 지우기`와 `지우기`는 표 버튼 규칙을 따른다: 다른 방이면 `aria-disabled`, 미연결과 글을 쓰는 중이면 `disabled`, Tab은 최근 항목만. `그만두기`는 `here`, `latest`를 참으로, `disabled`를 거짓으로 주어 늘 누를 수 있다.
    - `지우기`는 보냈으면 줄을 닫고, 못 보냈으면 줄과 초점을 그대로 둔다. 닫을 때 초점은 `buttonRef.current?.focus({ preventScroll: true })`로 `편지 지우기`에 둔다.
    - 세 버튼이 가림 키 `ask`, `delete`, `cancel`로 같은 `useStrayTapGuard`를 쓰고, 모두 `onKeyDown={preventHeldEnter}`를 건다.
    - 상태는 항목마다 따로이고 저장하지 않는다.
  - [ ] T3.5 — 묻는 줄이 다 보일 만큼만 로그를 내리는 메서드를 만든다
    - 시험 먼저: `GameLog.resize.test.tsx`의 `FakeResizeObserver`와 크기 흉내 방식을 쓰고, 묻는 줄과 로그 칸의 `getBoundingClientRect`를 함께 흉내 낸다. 그 파일이 커지면 `GameLog.mailDelete.test.tsx`에 둔다.
    - `src/components/GameLogScroller.tsx`에 `revealBottomOf(item: HTMLElement)`를 더한다. 순서는 다음과 같다.
      1. `this.handleResize()`를 먼저 부른다. 줄이 열리기 전 크기로 잰 거리가 40px 안이면 바닥으로 내리고, 아니면 새 크기만 기록한다.
      2. 가려진 높이 `Math.min(item 아래 - 칸 아래, item 위 - 칸 위)`를 잰다. 둘째 값은 줄의 위쪽이 칸 밖으로 밀려나지 않게 하는 상한이다.
      3. 0보다 크면 그만큼만 `scrollTop`을 늘리고 `this.handleScroll()`로 바닥 판정(`leftAt`)을 고친다.
    - 1을 빼면 뒤이은 `ResizeObserver` 알림이 옮긴 위치를 옛 크기로 재어 바닥 근처로 잘못 보고 끝까지 내린다. 1에서 크기를 기록하면 그 알림은 크기가 같아 아무 일도 하지 않는다. 이 까닭을 주석에 적는다.
    - 묻는 줄의 컴포넌트가 마운트될 때 `useLayoutEffect`에서 `revealInLog`를 한 번 부른다.
    - 경우별 결과:

      | 읽는 자리 | 열 때 | 닫을 때 |
      |---|---|---|
      | 바닥에서 40px 안 | 바닥까지 내려 계속 따라간다 | 바닥에 머문다 |
      | 위로 올림, 줄이 다 보임 | 움직이지 않는다 | 움직이지 않는다 |
      | 위로 올림, 줄이 가려짐 | 가려진 만큼만 내린다 | 움직이지 않는다. 내용이 줄어 최대치를 넘은 만큼은 브라우저가 맞춘다 |

    - 가려진 만큼 내린 자리가 바닥에서 40px 안이면 기존 스크롤 규칙대로 다시 따라간다.
  - [ ] T3.6 — 지우기 영역과 묻는 줄의 모양을 더한다
    - `src/components/LogTableView.module.css`: 지우기 영역은 편지 표와 같은 테두리와 바탕에 `margin-top: 4px`. 묻는 줄은 한 줄 flex, 간격 `--space-button-gap`이다. 글은 `flex: 1; min-width: 0; word-break: keep-all; overflow-wrap: anywhere`로 글만 줄을 바꾸고, 버튼은 `flex: none`이다. `그만두기`가 오른쪽 끝, `지우기`가 그 왼쪽이다.
    - 390px `더 크게`에서 글 칸과 `편지 지우기`의 폭이 비슷하다. T3.9에서 `지우기`와 `편지 지우기`가 가로로 겹치면 묻는 줄의 좌우 여백과 간격을 줄인다. 버튼의 누르는 높이와 순서는 바꾸지 않는다.
  - [ ] T3.7 — 묻는 줄을 여닫아도 편지 표를 다시 그리지 않는지 확인한다
    - `GameLog.mail.test.tsx`의 `letterTable` spy로 줄을 여닫을 때와 `onDeleteLetters`의 참조만 바뀐 때 호출 횟수가 늘지 않는지 본다.
  - [ ] T3.8 — 글로 친 편지삭제가 letterIds 없이 나가는지 확인한다
    - 기존 `interpretMailCommand.test.ts`를 고치지 않고 통과시킨다.
  - [ ] T3.9 — 가짜 서버 e2e로 터치, 배치, 스크롤을 확인한다
    - 새 `packages/client/e2e/mailDelete.spec.ts`. `itemTrade.spec.ts`가 견본이며 `serveGame`, `screenFit`, `touchPress`, `TEXT_SIZES`를 쓴다.
    - 390px 터치: `편지 지우기`만으로는 프레임이 없고, 이어서 `지우기`를 누르면 그 항목의 모든 id가 든 프레임이 하나 나간다. `편지 지우기`를 같은 자리에서 빠르게 두 번 두드리면 프레임이 없다.
    - 세 글자 크기마다 390px과 1440px: 페이지, 로그, 묻는 줄이 가로로 넘치지 않는다. `그만두기`가 오른쪽 끝이고, `지우기`가 `편지 지우기`와 가로로 겹치지 않는다.
    - 바닥에서 열 때와 위로 올린 자리에서 열 때 묻는 줄이 로그 칸 안에 모두 보인다. 올린 자리에서 이미 다 보이면 `scrollTop`이 그대로다.
- **Completion Criteria**:
  - [ ] `pnpm --filter client test`가 통과하고 `App.mailDelete.test.tsx`가 다음을 확인한다
    - 편지가 한 통이든 여러 통이든 버튼은 항목마다 하나이고, 글의 통수가 그 항목의 편지 수다
    - `편지 지우기`와 `그만두기`는 프레임을 보내지 않고, `지우기`는 그 항목의 모든 id로 한 번 보내며 로그에 `편지삭제`가 남는다
    - 보내지 못하면 줄과 초점이 남고 로그가 움직이지 않는다
    - 다른 방, 미연결, 글을 쓰는 중에 `지우기`는 보내지 않고 `그만두기`는 줄을 닫는다
    - 닫은 뒤 누를 수 있는 `편지 지우기`에 초점이 있다
    - 700ms 안에 같은 자리에서 다른 버튼을 누른 click과 누르고 있는 Enter가 막힌다
    - 탭을 바꿨다 돌아오면 줄이 닫혀 있고, 지운 뒤에도 편지의 글과 버튼이 로그에 남는다
  - [ ] 스크롤 단위 시험이 T3.5의 표에서 여는 세 경우와 바닥에서 닫는 경우를 확인하고, 열린 뒤의 `ResizeObserver` 알림이 위치를 더 옮기지 않음을 확인한다
  - [ ] 줄을 여닫거나 콜백의 참조가 바뀌어도 `letterTable`의 호출 횟수가 늘지 않는 시험이 통과한다
  - [ ] 글로 친 `편지삭제`가 `letterIds` 없이 나가는 기존 시험이 고치지 않은 채 통과한다
  - [ ] `pnpm --filter client e2e mailDelete.spec.ts logTables.spec.ts textSize.spec.ts newLines.spec.ts itemTrade.spec.ts`가 통과한다
  - [ ] `pnpm build && pnpm type-check && pnpm lint && pnpm test && pnpm deps:check && pnpm knip`이 통과한다
  - [ ] `wc -l packages/client/src/transport/wsClient.ts packages/client/src/components/GameLog.tsx packages/client/src/components/GameLogScroller.tsx`에서 파일마다 800줄 이하다
  - [ ] 이 Story에서 고친 `.ts`·`.tsx`·`.css` 파일만 인자로 준 `pnpm exec prettier --check <고친 파일들>`이 통과한다
- **Commit**: `feat(client): 받은 편지 아래에 편지 지우기 버튼과 묻는 줄을 둔다`

  ```
  지운 편지는 되살릴 수 없으므로 누르면 먼저 묻는다.
  지우기를 누르면 화면에 보인 편지의 id만 보내, 읽은 뒤에 온 편지는 남는다.
  ```
