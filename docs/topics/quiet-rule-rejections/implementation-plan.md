# Implementation Plan: quiet-rule-rejections

## Overview

게임 규칙에 따른 거절(`rule_rejected`)을 로그의 `알림` 줄로 옮기고, 오류 배너가 화면을 밀지 않고 겹치게 한다. 중간 커밋에서도 거절을 볼 곳이 늘 있도록, 로그의 줄을 먼저 만들고(Story 1, 2) 배너의 자리를 옮긴 다음(Story 3) 게임 중의 거절을 배너에서 뺀다(Story 4). 마지막에 참조 문서를 맞춘다(Story 5). 바꾸는 코드는 `packages/client`뿐이고 서버와 프로토콜은 그대로다.

## Spec Reference
> Based on: `docs/topics/quiet-rule-rejections/spec.md`

**목표와 Story**

| 스펙 | Story |
|---|---|
| G1, G5, G8 | 4 |
| G2 | 1 |
| G3 | 1(로컬 거절, 대화의 중단), 2(대기열) |
| G4 | 1(로그), 4(지도 위의 안내) |
| G6, G7 | 3(자리), 4(거절과 가른 뒤에도 그대로인지) |
| §3.1 표의 여섯 줄 | 오류 세 줄은 3, 거절 세 줄은 4 |
| §3.3 `lastError` 규칙 | 1(sticky가 남은 동안의 로컬 거절), 2(`heldOnSuccess` 삭제), 4(화면에 보이는 결과) |
| §3.4 | 5 |

**모든 Story에 걸리는 규칙**

- 저장소는 prettier를 강제하지 않는다. 기존 파일 전체를 포맷하지 말고 바꾼 줄만 주변에 맞춘다.
- `packages/client/src/transport/wsClient.ts`는 770줄이고 상한은 800줄이다.
- 아래의 "공통 검사"는 루트에서 `pnpm --filter client test`, `pnpm type-check`, `pnpm lint`, `pnpm knip`, `pnpm deps:check`가 모두 종료 코드 0인 것이다.
- 가짜 서버 e2e는 Vite만 있으면 돈다. 실제 서버 e2e(`transport.spec.ts`, `family.spec.ts`)는 compose 스택이 필요하고, `family.spec.ts`는 스택을 다시 만들어 dev DB를 비운다. 같은 PC의 테스트 서버가 27017 포트의 `muhan_db_dev`를 쓰고 있으면 그 캐릭터가 지워지거나 포트가 겹친다. 그때는 실행하기 전에 사용자에게 확인한다.

## Story List

### [x] Story 1: 거절을 모든 탭의 `알림` 줄로 남긴다
- **Type**: tdd
- **Goal**: 서버의 거절과 클라이언트가 만든 거절이 로그의 세 탭에 `알림` 줄로 한 번씩 나오게 한다. 배너는 아직 그대로 둔다.
- **Tasks**:
  - [x] T1.1 — 거절 줄의 탭과 새 글의 수를 정하는 실패하는 테스트를 쓴다
    - 새 파일 `src/components/gameLogRows.rejections.test.ts`. 서버의 `error{rule_rejected}`와 로컬 거절이 `all`, `combat`, `chat`에 한 번씩 있고, 모든 채널을 꺼도 남고, `newItemCount`에 드는지 본다.
    - 다른 코드의 `error`와 거절 표시가 없는 `알림`은 `all`에만 있는지도 본다.
  - [x] T1.2 — `gameLogRows.ts`가 거절 줄을 모든 탭에 두게 한다
    - 코드가 `rule_rejected`인 `error`는 탭으로 거르지 않는다. `logCategoryOf`의 이름(`알림`)과 색은 바꾸지 않는다.
    - `withCommands`는 거절 표시가 있는 `LoggedCommand`를 모든 탭에 끼운다. 파일 머리의 규칙 주석도 고친다.
  - [x] T1.3 — `WsClient.rejectLocally`가 로그에도 거절 표시를 단 줄을 남기게 한다
    - `LoggedCommand`에 거절 표시를 더한다(예: `rejection?: true`를 `notice: true`와 함께). `logNotice`가 남기는 줄에는 달지 않는다.
    - `applyError`가 sticky 오류 때문에 일찍 돌아와도 로그의 줄은 남긴다.
    - `src/transport/wsClient.rejectLocally.test.ts`에 먼저 테스트를 더한다.
  - [x] T1.4 — 거절 문구가 배너와 로그에 함께 있어 깨지는 기존 테스트를 고친다
    - 문구를 화면 전체에서 하나만 찾던 단언을 배너나 로그 안으로 좁힌다.
  - [x] T1.5 — `GameLog.notices.test.tsx`에 거절 줄의 모양과 탭을 확인하는 테스트를 더한다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/gameLogRows.rejections.test.ts src/components/GameLog.notices.test.tsx src/transport/wsClient.rejectLocally.test.ts`가 통과하고, 다음을 단언한다
    - 서버의 거절과 로컬 거절이 세 탭에 한 번씩 있고, 채널을 모두 꺼도 남고, 새 글의 수에 든다(G2)
    - `rejectLocally`는 프레임을 보내지 않고 `lastError`와 거절 줄 하나를 남긴다(G3)
    - `unauthorized`, `forbidden`이 걸린 동안의 `rejectLocally`는 `lastError`를 바꾸지 않고 줄은 남긴다(§3.3)
    - `logNotice`의 줄과 `rule_rejected`가 아닌 `error`의 줄은 `전체` 탭에만 있다(§3.1, §3.3)
    - 두 거절 줄 모두 분류 이름이 `알림`이고 클래스가 `notice`다
  - [x] App 테스트에서 투표의 중단 문구(`잘못된 선택입니다. 중단합니다.`)와 해석하다 난 거절이 로그에 한 번씩 나온다(G3)
  - [x] `wc -l packages/client/src/transport/wsClient.ts`가 800 이하다
  - [x] 공통 검사가 통과한다
- **Done**: 6a5ff793c35de00dd1db8d59c3445c3a11faa2a9
- **Commit**: `feat(client): 거절을 로그의 모든 탭에 알림 줄로 남긴다`
  ```
  클라이언트가 스스로 만든 거절은 배너에만 있어 로그에 남지 않았다.
  서버의 거절은 전체 탭에만 있었다.
  ```

### [x] Story 2: 대기열이 찬 알림을 거절과 같은 길로 보낸다
- **Type**: tdd
- **Goal**: 대기열이 찼다는 알림을 `rejectLocally`로 남기고, 성공해도 남는 알림의 예외 규칙을 지운다.
- **Tasks**:
  - [x] T2.1 — `App.commandQueueFull.test.tsx`를 로그의 줄을 보는 테스트로 고친다
    - 앞선 명령이 성공하거나 새 줄을 받아도 `알림` 줄이 남는지, 넘칠 때마다 한 줄이 느는지 본다.
    - 넘친 줄이 명령 줄과 이전 명령에 없고 보내지지 않는다는 단언은 그대로 둔다.
    - 배너가 남거나 지워지는 때를 보던 테스트 가운데 없어진 규칙의 것은 지운다.
  - [x] T2.2 — `App.tsx`의 `onFull`이 `rejectLocally`를 부르게 하고 `clearHeldNotice` 호출을 지운다
  - [x] T2.3 — `holdNotice`, `clearHeldNotice`, `heldOnSuccess`를 지운다
    - `wsClient.ts`의 두 메서드와 머리말, `SessionState.lastError`의 주석.
    - `errorLifetime.ts`의 `LastError.heldOnSuccess`와 `clearsLastErrorOn`, `clearsLastErrorOnSelectOpen`의 갈래와 주석.
  - [x] T2.4 — `wsClient.heldNotice.test.ts`를 지우고, 보통의 오류를 보던 단언을 남긴다
    - 해제 이벤트 전부가 일시 오류를 지우는 것(`rejectedHarness`를 쓰는 표)은 `wsClient.lastError.test.ts`로 옮긴다. 이미 같은 단언이 있으면 옮기지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/App.commandQueueFull.test.tsx src/transport/wsClient.lastError.test.ts src/transport/wsClient.selectPhase.test.ts src/transport/errorLifetime.test.ts`가 통과하고, 다음을 단언한다
    - 스물한 번째 줄은 `기다리는 명령이 너무 많습니다. 잠시 후 다시 하세요.`를 로그에 한 줄 남긴다(G3)
    - 앞선 명령이 성공하고 새 줄을 받은 뒤에도 그 줄이 로그에 있다(§3.3)
    - 넘친 줄은 명령 줄과 이전 명령에 없고 보내지지 않는다
    - 대기열의 알림이 둔 `lastError`도 성공 이벤트로 지워진다
  - [x] `grep -rnE 'holdNotice|clearHeldNotice|heldOnSuccess|heldNotice' packages/client/src`가 출력 없이 종료 코드 1이다
  - [x] 공통 검사가 통과한다(지운 뒤에도 `pnpm knip`이 0이다)
- **Done**: c329b64ed3a69d1d9f93f4cb4dc4634ea0119861
- **Commit**: `refactor(client): 대기열 알림을 로그에 남기고 예외 규칙을 지운다`
  ```
  로그의 줄은 앞선 명령이 성공해도 남으므로 배너를 붙들어 두는
  표시가 필요 없다.
  ```

### [x] Story 3: 오류 배너를 화면을 밀지 않고 겹친다
- **Type**: tdd
- **Goal**: 오류와 로그아웃 실패의 배너를 문서의 흐름에서 빼 진입 화면의 본문, 로그의 스크롤 칸, 넓은 화면의 지도 내용 위에 겹친다. 거절도 이 Story에서는 같은 배너로 보인다.
- **Tasks**:
  - [x] T3.1 — 자리와 크기를 재는 `e2e/errorOverlay.spec.ts`를 쓰고 실패를 확인한다
    - 가짜 서버(`fakeGameServer.ts`)를 쓴다. 크기는 1440×900, 960×800, 390×844, 390×450이다.
    - 진짜 오류 코드(`internal`, `forbidden`)를 쓴다.
  - [x] T3.2 — 두 배너를 쌓는 겹침 컴포넌트를 만든다
    - 새 파일 `src/components/ErrorOverlay.tsx`와 `.module.css`. `LogoutFailedBanner`가 위, `SessionErrorBanner`가 아래다. 둘 다 없으면 아무것도 그리지 않는다.
    - 겹친 칸을 `position: absolute; inset: 0`으로 덮는 틀 안에 위에서부터 쌓는다. 빈 자리는 누름과 휠을 막지 않게 틀은 `pointer-events: none`, 배너는 `auto`로 둔다.
    - 두 배너의 높이를 합쳐 칸을 넘지 않게 줄이고, 한쪽이 길어도 다른 쪽의 `닫기`가 눌릴 높이를 남긴다. 넘치는 문구는 배너 안에서 스크롤하고 `닫기`는 `position: sticky`로 남긴다.
    - 겹치는 칸에는 `position: relative`와 `isolation: isolate`를 두어 로그의 줄이나 그림이 배너를 덮지 않게 한다.
  - [x] T3.3 — `App.tsx`의 배너를 빼고 세 자리에 겹침 컴포넌트를 넣는다
    - 진입 전: `EntryScreen.tsx`가 세 화면을 감싸는 틀을 하나 두고 그 위쪽 끝에 겹친다. 연결 중, 선택, 만들기를 오가도 틀은 그대로다.
    - 게임: `GameLog.tsx`가 `GameLogScroller`만 감싸는 틀을 두고 겹친다. 탭 줄은 틀 밖이다. 탭을 바꿔도 배너를 다시 만들지 않는다.
    - 게임, 지도가 열렸고 `fullScreen`이 아님: `RegionMap.tsx`의 `Body`(그림이나 목록의 칸)에 겹치고 로그에는 두지 않는다.
    - 게임, `fullScreen`: 로그의 자리에 둔다. `GameLog`의 `inert`에 함께 막히므로 두 배너의 `inert` prop은 지운다.
  - [x] T3.4 — 화면을 밀던 것을 메우던 CSS를 지운다
    - `SessionErrorBanner.module.css`의 `max-height: 30dvh`, 낮은 화면의 높이 규칙, `:has(+ * textarea)` 음수 여백 규칙. `닫기`의 sticky와 안쪽 초점선은 크기와 상관없이 쓴다.
    - `GameLogScroller.tsx`, `ComposeBox.tsx`, `LogoutFailedBanner.tsx`에서 배너가 칸을 줄인다고 적은 주석을 고친다.
  - [x] T3.5 — 배너의 자리를 보는 단위, 통합 테스트를 쓰고 고친다
    - `App.logout.test.tsx`, `App.layout.test.tsx`, `App.composeBox.test.tsx`, `App.mapPhone.test.tsx`, `App.test.tsx`에서 배너의 배치와 닫기를 보는 테스트는 `internal` 같은 진짜 오류 코드로 바꾼다.
  - [x] T3.6 — 배너의 옛 배치를 재던 e2e를 새 배치에 맞춘다
    - `composeBox.spec.ts`, `tightScreens.spec.ts`, `textSize.spec.ts`: `rule_rejected`를 `internal`로 바꾼다. 안내 문구는 같다.
    - 낮은 화면의 배너가 이제 칸의 높이까지 커지므로, 넘치는 것을 보는 테스트의 문구는 칸을 넘을 만큼 길게 한다.
    - `sessionGate.spec.ts`: 음수 여백을 설명하는 주석을 고치고, 두 배너가 겹치지 않는 단언은 둔다.
    - `regionMapScreen.ts`의 `div:has(> [role="log"])`는 스크롤 칸의 부모를 로그 전체로 본다. 틀이 하나 늘면 탭 줄이 빠지므로 로그 전체를 가리키게 고친다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec playwright test e2e/errorOverlay.spec.ts`가 통과하고, 다음을 단언한다
    - 게임 화면의 네 크기에서 오류가 뜨기 전, 뜬 동안, 닫은 뒤의 머리글, 탭, 로그의 스크롤 칸, 추천 버튼, 입력줄의 자리와 크기가 같다. 960px과 390px에서는 체력 표시와 출구 줄도 같다(G7)
    - 배너의 위쪽 끝과 폭이 로그의 스크롤 칸과 1px 안에서 같고, 위에 적은 요소와 겹치지 않는다(G7, 표의 여섯째 줄)
    - 1440px에서 지도를 연 채 온 오류는 지도의 조작 줄 아래, 내용 칸의 위쪽 끝에 있고 제목 줄과 조작 줄의 버튼을 가리지 않는다. 지도의 크기도 같다(표의 다섯째 줄)
    - 진입 화면에서 온 오류는 머리글 바로 아래에 겹치고, 캐릭터 줄의 자리와 크기가 그대로이며 머리글의 버튼과 겹치지 않는다(표의 넷째 줄)
    - 오류와 로그아웃 실패가 함께 뜨면 로그아웃 실패가 위에 있고, 서로 겹치지 않고, 합친 높이가 칸을 넘지 않으며, 네 크기에서 둘 다 `닫기`로 닫힌다. 한쪽이 긴 문구일 때도 같다
    - 긴 오류를 키보드로 끝까지 읽는 동안 `닫기`가 보이고, Enter로 닫힌다
    - `전투` 탭에서 올려 읽는 중에 오류가 떠도 `scrollTop`, 새 글 버튼, 초점이 그대로다. 바닥을 따라가던 로그는 바닥에 남는다
  - [x] `pnpm --filter client exec playwright test e2e/composeBox.spec.ts e2e/tightScreens.spec.ts e2e/textSize.spec.ts e2e/sessionGate.spec.ts e2e/regionMap.spec.ts e2e/regionMapPhone.spec.ts e2e/layout.spec.ts e2e/newLines.spec.ts e2e/characterSelect.spec.ts e2e/characterCreate.spec.ts`가 통과한다
  - [x] App 테스트가 다음을 단언한다
    - 진짜 오류와 로그아웃 실패는 지금의 안내 문구, `role="alert"`, `닫기`를 지닌다(G6)
    - 진입 전, 로그, 넓은 화면의 지도에서 배너가 정한 칸 안에 하나만 있다
    - 전체 화면 지도를 연 동안 온 오류는 `inert` 안에 있고, 닫으면 로그 위에 보인다(§3.1)
  - [x] `grep -nE '@media|:has|dvh' packages/client/src/components/SessionErrorBanner.module.css`가 출력 없이 종료 코드 1이다
  - [x] 공통 검사가 통과한다
- **Done**: dc9dd844cd848f77b33477b56b0ddd31f7934f05
- **Commit**: `fix(client): 오류 배너가 화면을 밀지 않고 겹치게 한다`
  ```
  배너가 뜨면 체력 표시와 탭이 아래로 밀려 다른 버튼을 누르게 됐다.
  진입 화면은 본문, 게임은 로그의 스크롤 칸, 넓은 화면에서 지도를
  열었으면 지도의 내용 위에 겹친다.
  ```

### [x] Story 4: 게임 중의 거절을 배너에서 빼고 안내로 보인다
- **Type**: tdd
- **Goal**: 게임 중의 거절은 로그에만 두고, 넓은 화면의 지도와 진입 화면에서는 붉지 않은 안내로 보인다.
- **Tasks**:
  - [x] T4.1 — 코드와 자리로 모양과 `role`을 정하는 순수 함수를 테스트부터 만든다
    - 자리는 진입 전, 로그, 넓은 화면의 지도 셋이다. `rule_rejected`가 로그의 자리면 아무것도 보이지 않는다.
  - [x] T4.2 — `SessionErrorBanner`에 안내 모양을 더한다
    - 받은 문구만 쓴다. 글자는 `--color-text-notice`, 아랫선은 `--color-divider`이고 `닫기`가 있다.
    - 진입 전에는 `role="alert"`, 지도 위에서는 `role`이 없다.
  - [x] T4.3 — 배너에서 게임 중의 거절을 찾던 App 테스트를 로그에서 찾게 고친다
    - 로그의 `알림` 줄을 읽는 도우미를 `src/test/`에 하나 둔다.
    - 대상: `App.board`, `castSuggestions`, `chat`, `commandLine`, `commandLog`, `coreVerbs`, `door`, `forge`, `info`, `infoWho`, `mail`, `mailReply`, `map`, `mapPhone`, `mapRegions`, `merchant`, `options`, `say`, `suggestions`, `vote`와 `App.test.tsx`.
    - `App.map`과 `App.mapRegions`에서 지도를 연 채 온 거절은 지도 위의 안내도 본다.
    - `App.merchant`처럼 거절을 일시 오류의 본보기로 쓴 테스트는 `internal`로 바꾼다. 그대로 두면 배너가 없다는 단언이 늘 통과한다.
    - `App.board`와 `App.mail`의 배너가 없다는 단언은 로그에 거절 줄이 없다는 것으로 바꾼다.
    - `App.characterCreate`, `App.characterCreate.keep`, `App.characterSelect`의 거절은 진입 화면이라 `role="alert"`로 남는다.
  - [x] T4.4 — 게임 중에 받은 거절이 재연결 때 진입 화면의 배너로 뜨지 않게 한다
    - 게임 중에 `system:hello`를 받아 `phase`가 `negotiating`으로 돌아갈 때, `lastError`가 `rule_rejected`면 함께 지운다. 로그의 줄은 남는다.
    - 다른 코드의 오류와, 진입 화면에서 받은 거절의 수명은 바꾸지 않는다. `wsClient.lastError.test.ts`에 테스트를 먼저 더한다.
  - [x] T4.5 — 표시 규칙과 `lastError`의 결과를 보는 `App.rejections.test.tsx`를 쓴다
  - [x] T4.6 — `errorOverlay.spec.ts`에 거절의 화면을 더한다
  - [x] T4.7 — 실제 서버 e2e가 거절 문구를 로그에서 찾게 고친다
    - `transport.spec.ts`의 두 단계와 `family.spec.ts`의 마지막 단계다. 단계 이름의 "오류 배너"도 고친다.
  - [x] T4.8 — 거절이 배너에 보인다고 적은 코드 주석을 고친다
    - `App.tsx`, `wsClient.ts`, `errorLifetime.ts`, `composerState.ts`, `InputArea.tsx`, `InventoryPanel.tsx`, `SuggestionBar.tsx`.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/App.rejections.test.tsx src/components/SessionErrorBanner.test.tsx src/transport/wsClient.lastError.test.ts`가 통과하고, 다음을 단언한다
    - `entered`와 `resumed`에서 서버의 거절은 `role="alert"`와 `닫기`가 없고, 문구가 로그의 `알림` 줄로 한 번 나온다(G1, 표의 셋째 줄)
    - 넓은 화면에서 지도를 연 채 온 서버의 거절과 로컬 거절은 로그에 남고, 지도 안에 `닫기`가 있고 `role`이 없는 안내로 보인다(G4, 표의 둘째 줄)
    - 진입 화면에서 온 거절은 받은 문구만 보이고 `role="alert"`와 `닫기`를 지닌다(G8, 표의 첫째 줄)
    - 어느 자리에서도 거절의 안내에 `오류가 발생했습니다.`가 없다(G5)
    - 진짜 오류의 안내 문구, `role="alert"`, `닫기`는 세 자리에서 그대로다(G6)
    - 일시 오류가 뜬 동안 거절이 오면 배너가 사라지고 두 문구가 모두 `전체` 탭에 있다(§3.3)
    - 권한 오류가 뜬 동안 거절이 오면 배너는 남고 거절은 로그에 있다. 지도를 연 채면 지도 위에는 권한 오류만 보인다(§3.3)
    - 앞서 난 거절은 지도를 직접 열 때 지도 위에 뜨지 않고, 연 채 난 거절은 닫거나 다음 성공이 올 때까지 남는다(§3.3)
    - 로그아웃 실패가 뜬 동안 거절이 와도 로그아웃 실패는 남는다. 지도를 연 채면 로그아웃 실패가 위, 거절의 안내가 아래다(§3.1)
    - 게임 중에 거절을 받은 뒤 끊겼다가 다시 이어질 때, `system:hello`부터 `session:resumed`까지 그 거절이 배너로 뜨지 않는다. 같은 때의 다른 일시 오류와 권한 오류는 전과 같다(G1)
    - 전체 화면 지도를 연 동안 온 거절은 지도에 없고, 그사이 방이 바뀌어도 닫으면 로그에 있다(§3.1)
  - [x] `pnpm --filter client exec playwright test e2e/errorOverlay.spec.ts`가 통과하고, 다음을 더 단언한다
    - 네 크기에서 거절이 오기 전후로 Story 3의 요소가 같은 자리와 크기에 있다(G7)
    - 지도 위와 진입 화면의 안내는 글자와 아랫선의 계산된 색이 `--color-text-notice`와 `--color-divider`이고, 안에 `--color-danger`를 쓴 글자나 선이 없다(G5)
    - 로그의 `전투`, `대화` 탭에서 올려 읽는 중에 거절이 오면 새 글 버튼이 하나를 센다(G2)
  - [x] compose 스택을 띄운 뒤 `pnpm --filter client exec playwright test e2e/transport.spec.ts e2e/family.spec.ts`가 통과한다
  - [x] `pnpm --filter client exec playwright test e2e/composeBox.spec.ts e2e/tightScreens.spec.ts e2e/textSize.spec.ts e2e/sessionGate.spec.ts e2e/regionMap.spec.ts e2e/regionMapPhone.spec.ts e2e/leakCheck.spec.ts`가 통과한다
  - [x] 공통 검사와 `pnpm build`가 통과한다
- **Done**: b18f91a735a0f0b8bb405ac216e1872c75390d01
- **Commit**: `feat(client): 게임 중의 거절을 오류가 아니라 로그의 답으로 보인다`
  ```
  평범한 거절에도 붉은 글씨로 "오류가 발생했습니다."가 떠 고장처럼
  보였다. 로그가 가려지는 넓은 화면의 지도와 로그가 없는 진입
  화면에서는 붉지 않은 안내로 보인다.
  ```

### [ ] Story 5: 거절과 배너의 규칙을 참조 문서에 맞춘다
- **Type**: config
- **Goal**: 스펙 §3.4의 문서가 바뀐 표시 규칙과 자리를 설명하게 한다.
- **Tasks**:
  - [ ] T5.1 — `docs/specs/session-entry.md`의 §에러 표면화를 고친다
    - 코드와 화면으로 자리와 모양을 정하는 표를 넣고, "성공해도 남는 알림" 문단을 지운다.
    - `lastError`의 수명에 게임 중에 받은 거절은 재연결의 `system:hello`에서 지워진다는 규칙(T4.4)을 더한다.
    - `lastError`와 `App.tsx`, `EntryScreen.tsx`를 설명하는 표의 줄도 고친다.
  - [ ] T5.2 — `docs/specs/transport-shell.md`를 고친다
    - 구성 요소와 테스트의 목록, §명령 줄과 이전 명령(거절 줄의 탭, 로컬 거절의 자리), §추천, §로그 안의 표, §글자 크기, §글쓰기 칸(낮은 화면의 규칙과 알려진 한계), §G4의 배너 설명, §Decisions.
  - [ ] T5.3 — `docs/specs/command-aliases.md`에서 상한 배너의 수명, 한계, 관련 결정을 고친다
  - [ ] T5.4 — 거절이 배너에 보인다고 적은 나머지 참조 문서를 고친다
    - `items-equipment.md`, `mail.md`, `bulletin-boards.md`, `vote-ballot.md`, `help-welcome.md`, `region-map.md`, `world-view.md`, `family-guild.md`, `social-chat-ui.md`.
    - `family-guild.md`의 두 줄짜리 거절이 한 줄로 이어진다는 한계는 로그가 줄바꿈을 지키므로 지운다.
    - `region-map.md`의 휴대폰에서 거절이 사라질 수 있다는 한계는 로그에 남는 것으로 고친다.
  - [ ] T5.5 — `DESIGN.md`에 오류 배너와 안내의 모양과 자리, 거절 줄의 탭을 적는다
    - "로그 한 줄"의 표와 설명, "지역 지도", 새 절 "오류 배너와 안내".
- **Completion Criteria**:
  - [ ] `git diff --name-only`에 스펙 §3.4의 열세 파일(`docs/specs/`의 열둘과 `DESIGN.md`)이 모두 있다
  - [ ] `grep -rnE 'holdNotice|clearHeldNotice|heldOnSuccess|heldNotice' docs/specs`가 출력 없이 종료 코드 1이다
  - [ ] `grep -rn '배너' docs/specs DESIGN.md`의 모든 줄이 진짜 오류나 로그아웃 실패, 진입 화면이나 지도 위의 안내를 가리키고, 게임 중의 거절이 배너에 보인다는 설명이 없다
  - [ ] `session-entry.md`에 스펙 §3.1의 표 여섯 줄에 해당하는 규칙이 모두 있다
  - [ ] 고친 문서의 상대 링크와 절 앵커가 있는 파일과 제목을 가리킨다
- **Commit**: `docs(specs): 거절의 자리와 겹치는 배너의 규칙을 적는다`

## Risks

- **DOM의 층이 늘어 구조에 기대던 검사가 깨진다**: `GameLog`의 스크롤 칸에 틀이 하나 생긴다. `regionMapScreen.ts`의 선택자는 T3.6에서 고치고, Story 3이 지도와 로그의 e2e를 함께 돌린다.
- **배너가 없다는 단언이 뜻을 잃는다**: 거절이 배너에서 빠지면 `queryByRole('alert')`가 없다는 단언이 늘 통과한다. T4.3에서 진짜 오류 코드나 로그의 줄로 바꾼다.
- **낮은 칸에 배너가 둘**: 390×450에서는 로그의 스크롤 칸이 낮아 두 배너가 나눠 쓴다. T3.2에서 한쪽이 자리를 다 쓰지 않게 하고, 둘 다 닫히는지 e2e로 본다.
