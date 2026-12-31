# Implementation Plan: entry-rejection-tabs

## Overview

게임에 들어가기 전에 받은 거절(`rule_rejected`)이 들어간 뒤 로그의 `전투`, `대화` 탭에 보이지 않게 한다. `WsClient`가 이벤트를 적을 때 진입 전의 거절에 `beforeEntry` 표시를 붙이고, `gameLogItems`가 그 표시가 있는 거절을 `전체` 탭에만 둔다. 표시와 거르기는 하나만으로는 뜻이 없고 변경이 작아 Story 하나, 커밋 하나로 끝낸다.

## Spec Reference
> Based on: `docs/topics/entry-rejection-tabs/spec.md`

## Story List

### [ ] Story 1: 진입 전 거절을 `전체` 탭에만 두기
- **Type**: tdd
- **Goal**: 진입 전에 받은 `rule_rejected`는 `전체` 탭에만, 게임 중에 받은 것은 지금처럼 세 탭에 모두 보이게 한다 (G1~G5).
- **Tasks**:
  - [ ] T1.1 — 이벤트를 적을 때 붙는 표시의 테스트를 적는다
    - 파일: `packages/client/src/transport/wsClient.eventLog.test.ts`. `previousRoom`을 확인하는 사례와 같은 관심사다
    - 진입 전: `system:hello` 뒤(`negotiating`)와 `session:characterList` 뒤(`selecting`)에 받은 거절에 `beforeEntry: true`가 붙는다
    - 게임 중: `session:entered`와 `session:resumed` 뒤에 받은 거절에는 `beforeEntry` 키가 없다. `toEqual`은 값이 `undefined`인 키를 구별하지 않으므로 `toStrictEqual`이나 `not.toHaveProperty`로 본다
    - 거절이 아닌 오류(`internal`)와 오류가 아닌 이벤트는 진입 전에 받아도 키가 없다
    - 재연결(G4): 게임 중 거절을 받은 뒤 `reconnect()`, `fireOpen()`, `system:hello`를 거쳐 `negotiating`과 `selecting`에서 받은 거절에 표시가 붙는다. 다시 들어간 뒤에도 앞서 적은 항목은 참조까지 그대로다(`toBe`)
  - [ ] T1.2 — 탭 고르기의 테스트를 적는다
    - 파일: `packages/client/src/components/gameLogRows.rejections.test.ts`
    - `beforeEntry: true`인 거절은 `전체` 탭에만 받은 순서대로 있고, 표시가 없는 거절은 세 탭에 있다
    - `beforeEntry: true`인 거절은 `전투`, `대화` 탭의 `newItemCount`에 들지 않고 `전체` 탭에서는 센다
    - 공용 상수 `EVENTS`와 기존 사례의 기대값은 바꾸지 않고, 새 사례 안에서 자료를 만든다. 파일 머리의 "모든 탭에 있고" 주석에 예외를 적는다
  - [ ] T1.3 — 진입부터 로그까지의 App 테스트를 적는다
    - 파일: `packages/client/src/App.rejections.test.tsx`. 탭은 `보기` 그룹 안의 버튼을 눌러 바꾸고 줄은 `noticeTexts()`로 읽는다. 두 거절의 문구를 다르게 해 구별한다
    - 선택 화면에서 거절을 받고 `session:entered`로 들어간 뒤 게임 중 거절을 받는다. `전체` 탭에는 둘이 받은 순서대로, `전투`와 `대화` 탭에는 게임 중 거절만 있다 (G1~G3)
    - 게임 중 거절을 받고 끊은 뒤 `재연결`을 누르고, 진입 전 단계에서 다른 거절을 받아 들어간다. 목록을 받고 `session:entered`로 들어가는 경로와 `system:hello` 뒤 `session:resumed`로 잇는 경로를 모두 본다. `전투`와 `대화` 탭에는 앞의 거절만, `전체` 탭에는 둘 다 있다 (G4)
  - [ ] T1.4 — 고치기 전 코드에서 새 테스트가 실패하는지 확인한다
    - 구현을 고치지 않은 상태로 Completion Criteria의 vitest 명령을 돌린다
    - 진입 전 거절의 사례는 세 파일 모두에서 실패해야 한다. 이유는 `beforeEntry`가 붙지 않았거나, 진입 전 거절이 `전투`, `대화` 탭과 새 글 수에 든 것이어야 한다
    - 게임 중 거절과 거절이 아닌 오류의 사례는 이때도 통과하는 것이 맞다 (지금 동작의 보존 확인). 실패를 분명히 보도록 진입 전 사례와 나눠 적는다
    - `beforeEntry` 필드가 아직 없어서 나는 타입 오류는 실패 확인으로 치지 않는다. vitest의 단정이 실패한 것만 센다
    - 실패한 사례 이름을 Story 보고에 적는다
  - [ ] T1.5 — loggedEvent가 진입 전의 거절에 beforeEntry를 붙이게 한다
    - 파일: `packages/client/src/transport/wsClient.ts`
    - `LoggedEvent`에 `readonly beforeEntry?: true`를 더하고, 진입 전에 받은 거절에만 있다는 것과 받을 때 정하는 까닭을 주석에 적는다
    - `loggedEvent`에서 `event.type === 'error'`, `isRejection(event.code)`, `!isInGame(session.phase)`를 모두 만족할 때만 붙인다. 두 함수는 이미 이 파일에 있다. 그 밖에는 키를 두지 않는다
    - 순서: `handleMessage`는 `recordEvent`(안에서 `loggedEvent`를 부른다)를 먼저, 단계를 바꾸는 `dispatch`를 나중에 부른다. 그래서 `loggedEvent`가 보는 `session.phase`는 그 이벤트를 받기 직전의 단계다. `error`는 단계를 바꾸지 않고, 단계를 바꾸는 이벤트 뒤의 거절은 새 단계로 판정된다. 이 순서는 바꾸지 않는다
    - `reconnect()`는 단계를 바꾸지 않으므로 재연결 뒤에는 `system:hello`의 `dispatch`부터 진입 전이다. 서버는 연결 직후 `system:hello`를 먼저 보내므로(`packages/server/src/ws/gameSocket.ts`) 따로 처리하지 않는다
  - [ ] T1.6 — gameLogItems가 beforeEntry 거절을 전체 탭에만 두게 한다
    - 파일: `packages/client/src/components/gameLogRows.ts`
    - `isRuleRejection`이 `ServerEvent` 대신 `LoggedEvent`를 받아 `beforeEntry`가 없는 거절만 참으로 하고, `gameLogItems`의 필터가 이벤트가 아니라 기록된 항목을 넘긴다
    - 줄의 분류와 글, 번호 순서, 클라이언트가 만든 거절(`withCommands`)은 바꾸지 않는다
  - [ ] T1.7 — 모든 탭에 둔다고 적은 주석에 진입 전의 예외를 적는다
    - `gameLogRows.ts` 머리의 "게임 규칙에 따른 거절은 모든 탭에 둔다" 항목과 `isRuleRejection`의 주석
    - `packages/client/src/components/logCategory.ts`의 `LogTab` 주석, `packages/client/src/transport/errorLifetime.ts`의 `isRejection` 주석. 두 파일은 주석만 바꾼다
    - 고친 줄만 정리하고 기존 파일 전체에 포맷터를 돌리지 않는다
  - [ ] T1.8 — 관련 테스트와 전체 검사를 돌린다
- **Completion Criteria**:
  - [ ] 구현 전 실행에서 세 테스트 파일 모두 진입 전 거절의 사례가 단정 실패로 끝났고, 그 사례 이름이 Story 보고에 있다
  - [ ] 구현 뒤 다음 명령이 exit 0으로 끝난다: `pnpm --filter client exec vitest run src/transport/wsClient.eventLog.test.ts src/transport/wsClient.lastError.test.ts src/transport/wsClient.selectPhase.test.ts src/components/gameLogRows.rejections.test.ts src/App.rejections.test.tsx`
  - [ ] 선택 화면에서 받은 거절이 들어간 뒤 `전투`, `대화` 탭에 없고 `전체` 탭에 받은 순서대로 `알림` 줄로 있음을 App 사례가 확인한다 (G1, G2)
  - [ ] 진입 전 거절이 `전투`, `대화` 탭의 새 글 수에 들지 않음을 확인하는 사례가 있다 (G1)
  - [ ] `entered`와 `resumed` 뒤에 받은 거절에 `beforeEntry` 키가 없고, 표시가 없는 거절이 세 탭에 모두 있음을 확인한다 (G3)
  - [ ] 거절이 아닌 오류에는 진입 전에도 `beforeEntry` 키가 없음을 확인한다
  - [ ] 재연결 뒤 `negotiating`과 `selecting`에서 받은 거절에 표시가 붙고 앞서 적은 항목의 참조가 그대로임을 확인한다. App 사례는 다시 고르는 경로와 이어서 들어가는 경로를 모두 덮는다 (G4)
  - [ ] `App.rejections.test.tsx`의 "진입 화면의 거절은 받은 문구만 바로 읽히게 보이고 닫힌다"와 `wsClient.lastError.test.ts`, `wsClient.selectPhase.test.ts`가 수정 없이 통과한다 (G5)
  - [ ] `gameLogRows.ts` 머리, `logCategory.ts`의 `LogTab`, `errorLifetime.ts`의 `isRejection` 주석이 모두 진입 전에 받은 거절은 `전체` 탭에만 둔다는 예외와 어긋나지 않는다
  - [ ] `git diff HEAD -- packages/client/src/components/logCategory.ts packages/client/src/transport/errorLifetime.ts`에 주석 줄의 변경만 있다
  - [ ] 저장소 루트에서 `git diff HEAD --name-only -- packages`에 T1.1~T1.7이 적은 일곱 파일만 나온다: `App.rejections.test.tsx`, `components/gameLogRows.ts`, `components/gameLogRows.rejections.test.ts`, `components/logCategory.ts`, `transport/errorLifetime.ts`, `transport/wsClient.ts`, `transport/wsClient.eventLog.test.ts` (모두 `packages/client/src/` 아래)
  - [ ] `pnpm type-check`, `pnpm lint`, `pnpm --filter client test`가 각각 exit 0으로 끝난다
- **Commit**: `fix(client): 진입 전에 받은 거절을 전투, 대화 탭에서 뺀다`
  ```
  캐릭터 선택 화면에서 받은 거절이 게임에 들어간 뒤에도 전투와 대화
  탭에 보였다. 이벤트를 받을 때 진입 전의 거절이라는 표시를 붙이고,
  표시가 있으면 전체 탭에만 둔다. 게임 중의 거절은 지금처럼 모든 탭에
  보이고, 재연결해도 받을 때의 판정이 바뀌지 않는다.

  관련 이슈: #568
  ```

## Reference Document Handoff

기준 문서 갱신은 구현 뒤의 문서 단계가 맡는다. 이 계획의 Story에서는 `docs/specs/`와 `DESIGN.md`를 고치지 않는다.

| 문서 | 갱신할 것 |
|---|---|
| `docs/specs/session-entry.md` | "에러 표면화": 진입 전 거절이 들어간 뒤 로그의 `전체` 탭에만 `알림` 줄로 있다는 것 |
| `docs/specs/transport-shell.md` | `gameLogRows.ts` 설명, 거절 줄의 설명("모든 탭에 남긴다"), 결정 표의 "거절 줄의 탭"에 진입 전의 예외 |
| `docs/specs/social-chat-ui.md` | 탭을 거르는 순서의 "거절의 `알림` 줄만 모든 탭에 보인다"에 진입 전의 예외 |
| `DESIGN.md` | 분류 표의 "거절의 알림은 모든 탭"과 그 아래 거절 줄의 설명에 진입 전의 예외 |
