# Implementation Plan: mobile-header-vitals

## Overview

좁은 화면(폭 1080px 이하)의 머리글에 체력과 도력을 넣고, 연결 상태 글자와 `재연결` 버튼을 플러그 아이콘 하나로 바꾼다. Story 1이 지금 값이 아닌 체력을 흐리게 보이고, Story 2가 연결 아이콘으로 머리글의 자리를 비우고, Story 3이 체력과 도력을 그 자리로 옮긴다. 클라이언트만 바꾸며, 어느 Story까지 넣어도 화면이 온전하다. #559의 나머지는 다루지 않는다.

## Spec Reference
> Based on: `docs/topics/mobile-header-vitals/spec.md`

## 정한 것

스펙이 정하지 않았거나 읽기에 따라 달라지는 것만 적는다.

| 항목 | 정한 것 | 까닭 |
|---|---|---|
| 폭이 모자란지 정하는 방법 | CSS의 flex 줄바꿈만 쓴다(T3.3) | 내용의 폭으로 정해지고, 재는 코드가 없어 글자 크기나 자릿수가 바뀌어도 바로 맞는다. 컨테이너 쿼리는 칸의 폭만 알고 내용이 드는지 모른다. `ResizeObserver`는 글꼴과 글자 크기가 바뀔 때도 다시 재야 하고 한 프레임 늦다 |
| 최대치를 감추는 단위 | 체력과 도력이 저마다 정한다. 두 줄이 되어 자리가 남으면 최대치가 다시 보인다 | "내용이 들어가는지로 정한다"를 그대로 따른다 |
| "연결 상태가 바뀜" | 보이는 세 상태(연결됨, 연결 중, 끊김)가 바뀐 때다. `connecting` → `connected` → `negotiating`은 바뀐 것이 아니다 | 스펙 §3.2의 표가 셋을 한 상태로 묶는다. 화면이 그대로인데 누르기가 취소되면 까닭을 알 수 없다 |
| 누르는 동안 상태가 바뀐 뒤의 click | 누르기 시작한 상태와 다르면 버린다. 키보드의 click(`detail` 0)은 버리지 않는다 | 끊으려고 누르는 사이 서버가 끊으면, 떼는 순간 다시 연결되는 것을 막는다. 다 차서 끊긴 뒤의 click도 같은 규칙이 버린다 |
| 움직임 줄이기 | 고리가 이어서 차지 않고 4분의 1씩 네 단계로 찬다(`steps(4)`) | `DESIGN.md` 「동작」은 움직임을 끄라고 하고, `styles/base.css`가 모든 `animation`을 `!important`로 끈다. 그대로면 남은 정도가 보이지 않으므로 고리만 예외로 둔다 |
| 안내 칸의 자리 | 가로는 머리글의 오른쪽 끝(여백 16px)에, 세로는 아이콘 바로 아래에 맞춘다 | 진입 화면에서는 아이콘의 오른쪽에 `돌아가기`와 `로그아웃`이 있어, 아이콘에 맞추면 폭 320px의 큰 글자에서 왼쪽으로 넘칠 수 있다 |

## 기존 테스트에서 바꿀 곳

`stubViewport(390)`이나 좁은 viewport를 쓰는 테스트만 해당한다. `matchMedia`가 없는 단위 테스트와 폭 1081px 이상의 e2e는 지금의 `ConnectionStatus`를 그대로 본다.

| Story | 파일 | 사례 | 바꿀 것 |
|---|---|---|---|
| 2 | `src/App.optionsButton.test.tsx` | `App 설정 버튼 누르기: 좁은 화면` › "미연결이면 못 쓰고, 다시 이어지면 쓴다" | `재연결` 버튼을 폭에 맞는 이름으로 찾는다. 같은 `describe.each`의 넓은 화면은 그대로 `재연결`이다 |
| 2 | `src/components/Header.test.tsx` | 모든 사례의 `renderHeader` | 새 필수 prop `onDisconnect`를 넘긴다. 단정은 그대로다 |
| 2 | `e2e/composeBox.spec.ts` | "키보드가 올라온 휴대폰, 들어온 뒤/재접속한 뒤: 긴 오류가 떠도 …" | 가리지 않는지 보는 요소를 `연결 상태` 글에서 아이콘 버튼(`연결됨, 길게 눌러 끊기`)으로 바꾼다. 숨은 1px 글은 자리를 증명하지 못한다 |
| 2 | `e2e/composeBox.spec.ts` | "키보드가 올라온 휴대폰: 연결되기 전에 뜬 배너는 `재연결`을 가리지 않는다" | 이름과 locator를 연결 아이콘(`연결 중, 길게 눌러 끊기`)으로 바꾼다 |
| 2 | `e2e/textSize.spec.ts` | `폭 320px, 더 크게`, `폭 390px, 더 크게` › "접속 화면과 끊긴 화면의 글자가 잘리지 않는다" | 폭 1080px 이하이면 `끊김, 눌러서 다시 연결`을 찾는다. 1440px은 `재연결` 그대로다 |
| 2 | `e2e/sessionGate.spec.ts` | `360px, 보통`, `360px, 더 크게`, `320px, 더 크게` › "끊긴 접속 화면에서 재연결과 로그아웃이 함께 눌린다" | `재연결`을 `끊김, 눌러서 다시 연결`로 바꾼다 |
| 3 | `src/App.narrow.test.tsx` | "요약 → 로그 → 출구 → … 순서로 놓는다" | 체력이 머리글 안에 있음을 단정하고 이름을 `머리글의 요약 → …`으로 바꾼다. 지금의 순서 단정은 안에 든 요소도 뒤로 쳐서 옮겨도 통과한다 |
| 3 | `src/components/VitalsSummary.test.tsx` | 바꿀 단정 없음 | `inert` prop을 쓰는 사례가 없다. 네 사례를 그대로 통과시킨다 |
| 3 | `e2e/errorOverlay.spec.ts` | 바꿀 단정 없음 | `NARROW_WIDTH`의 주석만 고친다. `uncovered`의 체력은 머리글 안에서도 가려지지 않아야 한다 |
| 3 | `e2e/brokenText.ts` | 도우미 | 한 줄만 보이게 자른 칸을 세로로 넘친 것으로 보지 않는다(T3.2) |

확인했고 고치지 않는 곳:

- `e2e/characterCreate.spec.ts`: `재연결`을 찾는 두 사례와 더블클릭 사례는 기본 viewport(1280×720)라 넓은 화면이다. 좁은 화면을 보는 `SCREENS` 사례는 버튼의 높이와 넘침만 본다.
- `e2e/transport.spec.ts`: 넓은 화면이다. `e2e/session.ts`: `연결 상태`의 `data-status`만 본다.
- `e2e/layout.spec.ts`, `e2e/screenFit.ts`: 버튼 높이 44px과 넘침만 보므로 아이콘도 그대로 확인한다.
- `src/App.logout.test.tsx`, `App.mapPhone.test.tsx`, `App.composeBox.test.tsx`, `App.rejections.test.tsx`: 좁은 화면을 보지만 `재연결`과 상태 글자를 찾지 않는다. 회귀 확인에만 넣는다.

## Story List

### [x] Story 1: 끊긴 뒤의 체력과 도력을 흐리게 보인다
- **Type**: tdd
- **Goal**: 연결이 끊긴 때부터 새 `character:stats`를 받을 때까지 좁은 화면의 체력과 도력을 마지막 값 그대로 흐리게 보이고 지금 값이 아님을 알린다(G8).
- **Tasks**:
  - [x] T1.1 — shared를 빌드한다
    - 저장소 루트에서 `pnpm --filter shared build`
  - [x] T1.2 — statsStale의 전이를 테스트로 적는다
    - 파일: `packages/client/src/transport/wsClient.stats.test.ts`. `makeHarness`, `connectedHarness`를 쓴다.
    - 새 사례: 처음은 `false`. `disconnect()`와 서버가 닫은 것(소켓의 `onclose`) 모두 `true`. 다시 연결해 `session:resumed`(같은 캐릭터)를 받고도 `true`이며 `stats`의 참조는 그대로다. `character:stats`를 받으면 `false`이고 그 밖의 이벤트로는 바뀌지 않는다.
    - 새 사례: 구독자가 `status: 'disconnected'`를 처음 본 스냅샷에서 이미 `true`이고, 새 `stats`를 처음 본 스냅샷에서 이미 `false`다.
  - [x] T1.3 — 흐린 표시와 설명을 테스트로 적는다
    - `packages/client/src/components/VitalsSummary.test.tsx`: `stale`이면 두 숫자와 두 막대의 색이 `var(--color-button-disabled-text)`이고, 묶음의 설명이 `연결이 끊겨 지금 값이 아닙니다`이며, 숫자와 `meter`의 값은 그대로다. 보존: `stale`이 아니면 설명이 없고 색은 지금과 같다.
    - `packages/client/src/App.narrow.test.tsx`: 스탯을 받은 뒤 소켓이 닫히면 묶음에 설명이 생긴다.
  - [x] T1.4 — 고치기 전 코드에서 새 사례가 단정 실패로 끝나는지 확인한다
    - 완료 기준의 vitest 명령을 돌린다. 보존 사례는 실패 확인으로 세지 않는다.
  - [x] T1.5 — WsClientSnapshot에 statsStale을 더한다
    - 파일: `packages/client/src/transport/wsClient.ts`. 필드 주석에 세 전이를 적는다.
    - `markDisconnected`에서 `mapState`를 바꾸는 할당에 `statsStale: true`를 함께 넣어, 끊긴 상태를 알리는 스냅샷과 같게 한다.
    - `recordEvent`의 스냅샷 할당에서 `character:stats`이면 `false`로 둔다.
  - [x] T1.6 — VitalsSummary에 stale을 더하고 GameScreen에서 넘긴다
    - `VitalsSummary.tsx`: `stale?: boolean`. 숫자와 막대의 색을 바꾸고, `useId`로 이은 `visually-hidden` 글을 `aria-describedby`로 묶음에 잇는다. `VitalsSummary.module.css`의 `.summary`를 숨긴 글의 기준 칸(`position: relative`)으로 두고 이름과 최대치의 글자도 같은 색으로 흐리게 한다.
    - `GameScreen.tsx`: `snapshot.statsStale`을 넘긴다. 자리는 Story 3까지 그대로다. `나` 패널은 바꾸지 않는다(G9).
- **Completion Criteria**:
  - [x] T1.2와 T1.3의 새 사례(보존 제외)가 고치기 전 코드에서 단정 실패로 끝난 것을 확인했다.
  - [x] 통과한다: `pnpm --filter client exec vitest run src/transport/wsClient.stats.test.ts src/components/VitalsSummary.test.tsx src/App.narrow.test.tsx src/App.panels.test.tsx`
  - [x] 값, `meter`, 흐리지 않을 때의 색을 보는 기존 `VitalsSummary` 사례 넷을 고치지 않고 통과한다.
  - [x] `pnpm --filter client type-check`, `pnpm --filter client lint`, `pnpm knip`이 모두 exit 0이다.
- **Done**: f60ccd131714c4aca9047771737daf148e8eac70
- **Commit**: `feat(client): 끊긴 뒤의 체력과 도력을 흐리게 보인다`
  ```
  같은 캐릭터로 다시 이어지면 새 값이 오기 전에 옛 값이 지금 값처럼 보였다.
  끊긴 때부터 새 스탯을 받을 때까지 마지막 값을 흐리게 두고, 스크린 리더에도
  지금 값이 아님을 알린다.

  관련 이슈: #559
  ```

### [x] Story 2: 좁은 화면의 연결 상태를 아이콘 하나로 바꾼다
- **Type**: tdd
- **Goal**: 좁은 화면의 모든 단계에서 플러그 아이콘 하나로 연결 상태를 보이고, 한 번 눌러 잇고 1초 눌러 끊는다(G3~G7).
- **Tasks**:
  - [x] T2.1 — 단정 실패를 볼 수 있게 빈 껍데기를 만든다
    - `packages/client/src/components/ConnectionPlug.tsx`: props는 `status`, `onReconnect`, `onDisconnect`. 이름 없는 버튼 하나만 그린다. 파일이 없어 import에서 실패하는 것은 실패 확인이 아니다.
  - [x] T2.2 — 상태별 이름과 짧게 누름을 테스트로 적는다
    - 파일: `packages/client/src/components/ConnectionPlug.test.tsx`
    - 다섯 `status` 값의 버튼 이름(스펙 §3.2의 표), 그림의 `aria-hidden`, 상태마다 다른 모양(`data-shape` 셋), `role="status"` 이름 `연결 상태`의 글과 `data-status`
    - 끊김에서 누르면 `onReconnect` 1회. 더블클릭도 1회(둘째 click은 `detail: 2`, 그사이 `status`는 `connecting`)
    - 연결 중(세 값 모두)에 거듭 눌러도 `onReconnect`가 0회
    - 상태를 끊김 → 연결 중 → 연결됨 → 끊김으로 바꿔도 같은 버튼 요소이고 초점이 남는다
  - [x] T2.3 — 길게 누르기와 취소를 가짜 타이머로 적는다
    - `vi.useFakeTimers()`, `fireEvent`, `act(() => vi.advanceTimersByTime(…))`를 쓰고 `afterEach`에서 `vi.useRealTimers()`로 되돌린다. 실제로 1초를 기다리지 않는다. 시간은 상수를 import하지 않고 999와 1000으로 적어 값을 고정한다.
    - 999ms에는 `onDisconnect` 0회이고 고리(`data-hold-ring`)가 있다. 1000ms에 1회이고 고리가 사라진다. 연결 중에도 끊는다. 끊김에서는 고리가 없고 1000ms가 지나도 `onDisconnect`가 0회이며, 떼면(click) `onReconnect`가 1회다.
    - 다 찬 뒤 `status`가 `disconnected`로 바뀌고 같은 누름의 `pointerup`과 `click`(`detail: 1`)이 와도 `onReconnect`가 0회다. 다음 누름은 1회 부른다. 버튼 밖에서 떼어 click이 오지 않았어도 다음 키보드 누름(`detail: 0`)은 1회 부른다.
    - 취소를 `it.each`로 하나씩: `pointerup`, `pointerleave`, `pointercancel`, 창의 `blur`, 문서가 가려짐(`visibilitychange`), 보이는 상태가 바뀜. 500ms에 취소하고 2000ms를 더 보내도 `onDisconnect`가 0회다.
    - 상태가 `connecting` → `connected` → `negotiating`으로 바뀌는 동안에는 이어진다.
    - 누르는 사이 끊김으로 바뀐 뒤의 click은 `onReconnect`를 부르지 않는다.
    - 주 버튼이 아니거나 둘째 손가락이면 시작하지 않는다.
    - 누르는 중에 언마운트하면 `vi.getTimerCount()`가 0이고 `onDisconnect`가 불리지 않는다. 누르는 동안 난 `contextmenu`는 기본 동작이 막힌다.
  - [x] T2.4 — 안내 칸이 열리고 닫히는 것을 테스트로 적는다
    - 연결됨에서 짧게 누르면 `길게 누르면 끊깁니다`, 연결 중이면 `연결하는 중입니다. 길게 누르면 끊깁니다`이고 `onDisconnect`는 0회다. 글은 열기 전부터 있던 라이브 영역에 들어간다(같은 요소의 내용만 바뀐다).
    - 초점은 아이콘에 있고 Tab 한 번이면 `끊기`다. Enter와 Space로 열어 `끊기`를 누르면 `onDisconnect` 1회, 칸이 닫히고 초점은 아이콘이다. Enter를 누르고 있어 거듭 난 keydown은 다시 연결하지 않는다.
    - 닫히는 조건을 `it.each`로: 아이콘을 다시 누름, 칸 밖을 누름, Esc, 초점이 밖으로 나감, 보이는 상태가 바뀜. 창만 초점을 잃은 것으로는 닫히지 않는다.
    - 칸 밖의 버튼을 누르면 칸이 닫히고 그 버튼의 `onClick`도 1회 불린다.
    - `끊기`에 초점이 있는 채로 Esc나 상태 변화로 닫히면 초점이 아이콘으로 간다.
    - Esc는 문서에 건 다른 keydown 청자까지 가지 않는다. 누르고 있어 거듭 난 Esc도 같다(아래에서 연 패널이 함께 닫히지 않게).
  - [x] T2.5 — 머리글과 App의 테스트를 고치고 더한다
    - `Header.test.tsx`: `stubViewport(390)`이면 아이콘 버튼이 있고 `재연결`이 없다. 보존: 넓은 화면은 `ConnectionStatus` 그대로이고 아이콘이 없다.
    - `App.narrow.test.tsx`: 1초 눌러 끊으면 `socket.close`가 불리고 상태가 `disconnected`다. 아이콘을 눌러 다시 연결하고 `driveToResumed`까지 가도 체력은 흐린 채이며, 새 `character:stats`를 받으면 되돌아온다.
    - 위의 "기존 테스트에서 바꿀 곳" 표의 Story 2 행을 고친다.
  - [x] T2.6 — 실제 브라우저에서 볼 것을 e2e로 적는다
    - 새 파일 `packages/client/e2e/connectionPlug.spec.ts`. `serveGame`, `screenFit.ts`의 `rectOf`, `saveTextSize`를 쓴다. 시간은 `page.clock.install()`과 `page.clock.runFor()`로 넘긴다.
    - 누르는 자리가 가로세로 44px 이상이다. 세 상태의 모양이 서로 다른 `data-shape`로 그려진다.
    - 마우스를 누른 채 1초를 넘기면 끊긴다. 떼어도 `opened()`가 그대로이고, 다시 누르면 1 늘어난다.
    - `hasTouch`와 CDP의 `Input.dispatchTouchEvent`(`regionMapPhone.spec.ts`의 방식): 손가락으로 1초 누르면 끊긴다. 누른 채 버튼 밖으로 나가면 1초가 지나도 이어져 있다. 터치는 포인터를 저절로 붙잡아 `pointerleave`가 나지 않을 수 있어 단위 테스트로는 볼 수 없다.
    - 폭 320px의 `보통`과 `더 크게`에서, 게임 화면과 만들기 화면(`돌아가기`와 `로그아웃`이 함께 있음) 모두 안내 칸이 화면의 왼쪽과 오른쪽 안에 들고 `brokenText`가 비어 있으며 `끊기`가 44px 이상이다. 연결 중 문구도 폭 320px `더 크게`에서 본다.
    - 안내 칸이 떠도 로그와 탭 줄의 자리는 그대로다. 오류 배너가 떠 있어도 `끊기`가 눌린다. 열린 채 `전투` 탭을 누르면 칸이 닫히고 탭이 골라진다.
    - `page.emulateMedia({ reducedMotion: 'reduce' })`에서 고리의 계산된 `animation-timing-function`이 `steps(4)`이고 `animation-name`이 `none`이 아니다. 켜지 않았으면 `linear`다.
  - [x] T2.7 — 고치기 전 코드에서 새 사례가 단정 실패로 끝나는지 확인한다
    - 단위 테스트는 T2.1의 껍데기로, 머리글, App, e2e는 연결하기 전 코드로 돌린다. "불리지 않는다"만 보는 사례는 껍데기에서도 통과하므로 누르기 시작의 고리나 안내 칸처럼 먼저 일어나야 하는 것을 같은 사례에서 함께 단정한다. 보존 사례는 세지 않는다.
  - [x] T2.8 — 누르기를 맡는 훅을 만든다
    - 새 파일 `packages/client/src/components/useHold.ts`. 상수 `HOLD_MS = 1000`은 여기 하나만 두고 고리의 시간도 이 값으로 정한다(`ConnectionPlug`가 인라인 변수 `--hold-ms`로 넘긴다).
    - `pointerdown`(`isPrimary`이고 `button === 0`)에서 타이머를 걸고, 저절로 붙잡힌 포인터를 `releasePointerCapture`로 놓아 손가락도 `pointerleave`가 나게 한다. jsdom에는 이 함수가 없고 이미 없는 포인터면 던지므로 `useMapViewport.ts`처럼 `try`로 감싼다.
    - 창의 `blur`와 `visibilitychange`는 누르는 동안에만 듣는다. 보이는 상태가 바뀌거나 언마운트되면 타이머와 청자를 치운다.
  - [x] T2.9 — 연결 아이콘과 안내 칸을 구현한다
    - `ConnectionPlug.tsx`, `ConnectionPlug.module.css`, 그림은 `PlugIcon.tsx`에 나눈다. 상태의 글은 `ConnectionStatus.tsx`의 `STATUS_TEXT`를 `connectionStatusText.ts`로 옮겨 두 곳이 함께 쓴다. 함수는 50줄을 넘기지 않는다.
    - 누르기 시작한 상태를 ref에 두고, 포인터의 click(`isPointerClick`)이 그 상태와 다르거나 이미 다 찬 누름이면 버린다. ref는 click과 다음 `pointerdown`에서 새로 정한다. 둘째 click은 `isRepeatedClick`, 누르고 있는 Enter는 `preventHeldEnter`로 거른다.
    - 칸을 열 때 아이콘에 직접 `focus()`한다. Safari는 누른 버튼에 초점을 주지 않는다. 묶음의 `mousedown`은 기본 동작을 막는다. 막지 않으면 Safari에서 `끊기`나 아이콘을 누르는 순간 초점이 빠져 칸이 먼저 닫히고, `끊기`의 click이 사라지거나 닫힌 칸이 다시 열린다.
    - 칸 밖의 누름은 문서의 `pointerdown`을 캡처 단계에서 듣고 `preventDefault`나 `stopPropagation`을 부르지 않는다. Esc는 묶음의 `onKeyDown`에서 `stopPropagation`하고 `swallowHeldEscape()`를 부른다.
    - 창이 초점을 잃은 blur는 `document.activeElement`가 그대로인 것으로 가린다(`ConnectionStatus.tsx`의 방식). 사라지는 `끊기`의 초점은 ref로 기억해 `useLayoutEffect`에서 아이콘으로 옮긴다.
    - 라이브 영역은 이름 없는 `role="status"`로 늘 두고 닫혀 있으면 비운다. `display: none`으로 숨기지 않는다.
    - CSS: 버튼은 `min-width`와 `min-height`가 `--size-button-height-mobile`, `touch-action: none`, `user-select: none`, `-webkit-user-select: none`, `-webkit-touch-callout: none`. 안내 칸은 `position: absolute; right: 16px; max-width: calc(100% - 32px); z-index: 2`이고 `top`은 적지 않아 아이콘 바로 아래에 온다. 묶음에는 `position`을 주지 않는다. 기준 칸은 좁은 화면의 `.header`(`position: relative`)다. 오류 배너와 옆 패널(1)보다 위이고, 뒤에 오는 전체 화면 지도(2)보다는 아래다.
    - 고리: 바탕 고리를 흐리게 늘 그리고 그 위의 고리를 `stroke-dashoffset`으로 채운다. `prefers-reduced-motion: reduce`에서는 `base.css`의 `animation: none !important`를 이기도록 클래스 선택자에 `!important`로 `steps(4)` 애니메이션을 적고 까닭을 주석에 남긴다. 단계는 JS로 나누지 않는다. `stubViewport`의 `matchMedia`는 다른 쿼리에서 던진다.
  - [x] T2.10 — 좁은 화면의 머리글에 연결한다
    - `Header.tsx`: `onDisconnect: () => void`를 더하고 좁으면 `ConnectionPlug`, 넓으면 `ConnectionStatus`를 그린다. `App.tsx`: `client.disconnect()`를 부르는 콜백을 넘긴다.
    - `Header.module.css`: 좁은 화면의 `.header`에 `position: relative`를 더하고, `재연결` 때문이라고 적은 주석을 지금에 맞게 고친다. 진입 화면에서 아이콘이 지금처럼 오른쪽에 붙고 `로그아웃`이 넘치면 아랫줄로 가는 규칙은 남긴다.
- **Completion Criteria**:
  - [x] 새 사례(보존 제외)가 고치기 전 코드에서 단정 실패로 끝난 것을 확인했다.
  - [x] 통과한다: `pnpm --filter client exec vitest run src/components/ConnectionPlug.test.tsx src/components/ConnectionStatus.test.tsx src/components/Header.test.tsx src/App.narrow.test.tsx src/App.narrowFocus.test.tsx src/App.optionsButton.test.tsx src/App.logout.test.tsx src/App.layout.test.tsx src/App.mapPhone.test.tsx src/App.composeBox.test.tsx`
  - [x] 다음이 사례로 확인된다: 다 차서 끊긴 뒤 같은 누름의 click이 다시 연결하지 않음, 취소 여섯 가지마다 끊기지 않음, 연결 중에 거듭 눌러도 `onReconnect` 0회, 칸 밖을 누르면 닫히면서 그 자리의 동작도 됨, 언마운트 뒤 타이머 0개.
  - [x] 5173 포트를 다른 Vite가 쓰지 않는다. `lsof -nP -iTCP:5173 -sTCP:LISTEN`이 출력 없이 exit 1이다. 로컬의 Playwright는 떠 있는 서버를 다시 쓰므로, 다른 worktree의 Vite가 있으면 다른 코드를 확인하게 된다.
  - [x] 가짜 서버만 쓰는 e2e가 compose 없이 통과한다: `pnpm --filter client exec playwright test e2e/connectionPlug.spec.ts e2e/composeBox.spec.ts e2e/textSize.spec.ts e2e/sessionGate.spec.ts e2e/characterCreate.spec.ts e2e/characterSelect.spec.ts e2e/errorOverlay.spec.ts`
  - [x] 넓은 화면은 그대로다. `ConnectionStatus.test.tsx`와 `characterCreate.spec.ts`를 고치지 않고 통과한다.
  - [x] `pnpm --filter client type-check`, `pnpm --filter client lint`, `pnpm knip`이 모두 exit 0이다.
- **Done**: 77c892397a30fac4dc6a7998d1c48d24b70dd555
- **Commit**: `feat(client): 좁은 화면의 연결 상태를 아이콘 하나로 바꾼다`
  ```
  연결 상태 글자와 재연결 버튼이 휴대폰 머리글의 자리를 차지했다. 플러그 아이콘
  하나로 상태를 보이고, 끊겼을 때 누르면 다시 연결하고 1초 동안 누르면 끊는다.
  짧게 누르면 끊지 않고 안내와 끊기 버튼을 보여, 키보드와 스크린 리더로도 끊을 수 있다.
  넓은 화면은 그대로다.

  관련 이슈: #559
  ```

### [ ] Story 3: 체력과 도력을 휴대폰 머리글로 옮긴다
- **Type**: tdd
- **Goal**: 좁은 화면의 게임에서 체력과 도력을 로고와 연결 아이콘 사이에 두고, 폭이 모자라면 최대치를 감춘 뒤 두 줄로 나눈다(G1, G2, G9).
- **Tasks**:
  - [ ] T3.1 — 머리글 안의 체력을 단위 테스트로 적는다
    - `Header.test.tsx`: `stubViewport(390)`에 `stats`를 주면 `체력과 도력`이 `banner` 안에서 로고와 아이콘 사이에 있고, `statsStale`이면 설명이 있다. 보존: `stats`가 `null`이거나 넓은 화면이면 없다.
    - `App.narrow.test.tsx`: 묶음이 화면에 하나이고 머리글 안에 있다. 진입하기 전에는 없다. 전체 화면 지도를 열면 머리글의 `inert` 안에 있다. "바꿀 곳" 표의 Story 3 행을 고친다. 보존: 넓은 화면에는 없다.
  - [ ] T3.2 — 실제 폭에서 줄어드는 것을 e2e로 적는다
    - `e2e/tightScreens.spec.ts`: 폭 390px과 320px, 글자 크기 세 단계, 체력과 도력 `1234/1234`(여섯 조합)에서 다음을 본다. `체력`, `도력`, 지금 값의 글자가 제 칸과 화면 안에 다 보인다(글자의 `Range` 상자로 잰다). 머리글의 `scrollWidth`가 `clientWidth`를 넘지 않는다. `brokenText(머리글)`이 비어 있다. 아이콘이 44×44px 이상이고 화면 안에 있다. `meter`의 `max`가 1234다.
    - 같은 파일에서 줄이는 순서를 본다. 390px `보통`은 한 줄에 최대치가 보인다. 320px `보통`은 한 줄이고 최대치가 보이지 않는다. 320px `더 크게`는 도력이 체력의 아래에 있고 머리글이 48px보다 높다. 한 줄일 때 두 칸의 폭 차이는 1px 이하다.
    - 390×280에서 체력과 도력이 화면 안에 다 보인다. 390×450에서 스탯이 있어도 머리글의 바로 아래에 탭 줄이 온다.
    - `e2e/brokenText.ts`: `[data-one-line]` 칸은 `clamped`처럼 세로로 넘친 글자를 정상으로 본다. 파일의 설명 주석도 고친다. 지금 값이 잘리는 것은 위의 사례가 따로 잰다.
    - `e2e/errorOverlay.spec.ts`: `NARROW_WIDTH`의 주석을 `이 폭부터 체력 표시가 머리글에, 출구 줄이 로그의 아래에 있다`로 고친다.
  - [ ] T3.3 — 고치기 전 코드에서 새 사례가 단정 실패로 끝나는지 확인한다
    - 폭에 따라 이미 통과하는 조합과 보존 사례는 실패 확인으로 세지 않는다. 390×280, 줄이는 순서의 세 사례, 머리글 안에 있음은 모두 실패해야 한다.
  - [ ] T3.4 — VitalsSummary를 머리글에 맞게 고치고 줄이는 규칙을 넣는다
    - `VitalsSummary.module.css`. 줄이는 규칙은 CSS만으로 한다.
      - `.summary`: `display: flex; flex: 1 1 0; flex-wrap: wrap; min-width: 0`. 칸 사이 8px, 두 줄일 때 줄 사이 4px. 아랫선과 옆 여백을 없앤다.
      - `.vital`: `flex: 1 1 0; min-width: min-content`. 줄을 바꿀지는 최소 폭의 합으로 정해지고, 한 줄에 들면 기준 폭이 0이라 반씩 나뉜다.
      - 숫자 줄: `이름과 지금 값`과 `/최대치`를 저마다 `white-space: nowrap`인 칸으로 나누고 `display: flex; flex-wrap: wrap; overflow: hidden`, 높이는 한 줄(`calc(1em * var(--line-height-body))`)로 둔다. 최대치가 들지 않으면 둘째 줄로 내려가 잘린다. `data-one-line`을 단다.
    - 잘린 최대치는 DOM에 남고 `meter`도 그대로라 스크린 리더에 계속 전해진다. `toHaveTextContent('체력 95/380')`을 보는 기존 사례가 그대로 통과해야 한다.
    - `@media (max-height: 280px)` 규칙과 `inert` prop을 지우고 파일 머리의 주석을 고친다.
  - [ ] T3.5 — 체력을 머리글에 연결하고 GameScreen의 줄을 지운다
    - `Header.tsx`: `stats`와 `statsStale`을 받고 좁은 화면에서만 로고 다음, 아이콘 앞에 `VitalsSummary`를 그린다. 파일 머리의 주석을 고친다.
    - `App.tsx`: `stats={entered ? snapshot.stats : null}`과 `statsStale={snapshot.statsStale}`을 넘긴다.
    - `GameScreen.tsx`: `VitalsSummary`의 줄과 import를 지우고, 좁은 화면에만 그리는 것을 적은 주석에서 요약을 뺀다. `stats`는 다른 곳에서 계속 쓴다.
    - `Header.module.css`: 게임에서는 머리글이 한 줄(로고, 체력과 도력, 아이콘)이고, 체력이 두 줄이면 머리글이 그만큼 높아진다. `min-height`는 48px 그대로다.
  - [ ] T3.6 — 저장소 전체 검사를 돌린다
    - 완료 기준의 루트 명령 여섯 개를 돌린다.
- **Completion Criteria**:
  - [ ] T3.3에 적은 사례가 고치기 전 코드에서 단정 실패로 끝난 것을 확인했다.
  - [ ] 통과한다: `pnpm --filter client exec vitest run src/components/VitalsSummary.test.tsx src/components/Header.test.tsx src/App.narrow.test.tsx src/App.mapPhone.test.tsx`
  - [ ] 체력을 숨기던 280px 규칙이 남지 않았다. `grep -n 'max-height: 280px' packages/client/src/components/VitalsSummary.module.css`가 출력 없이 exit 1이다. `GameLog.module.css`의 같은 높이 규칙은 로그의 것이라 그대로 둔다.
  - [ ] `GameScreen`이 체력 줄을 그리지 않는다. `grep -n 'VitalsSummary' packages/client/src/components/GameScreen.tsx`가 출력 없이 exit 1이다.
  - [ ] `meter`가 최대치를 계속 전하고, 넓은 화면의 머리글과 `나` 패널이 그대로인 것을 `VitalsSummary.test.tsx`, `Header.test.tsx`, `App.panels.test.tsx`의 기존 사례가 확인한다.
  - [ ] 5173 포트를 다른 Vite가 쓰지 않는다. `lsof -nP -iTCP:5173 -sTCP:LISTEN`이 출력 없이 exit 1이다.
  - [ ] 가짜 서버만 쓰는 e2e가 compose 없이 통과한다: `pnpm --filter client exec playwright test e2e/characterCreate.spec.ts e2e/characterSelect.spec.ts e2e/chatLine.spec.ts e2e/classButtons.spec.ts e2e/composeBox.spec.ts e2e/connectionPlug.spec.ts e2e/errorOverlay.spec.ts e2e/exitMap.spec.ts e2e/firstSteps.spec.ts e2e/firstTimeTips.spec.ts e2e/logTables.spec.ts e2e/newLines.spec.ts e2e/overflowFade.spec.ts e2e/peopleTables.spec.ts e2e/regionMap.spec.ts e2e/regionMapPhone.spec.ts e2e/sayLabel.spec.ts e2e/sessionGate.spec.ts e2e/spellDrawer.spec.ts e2e/suggestionBar.spec.ts e2e/tellSound.spec.ts e2e/textSize.spec.ts e2e/tightScreens.spec.ts e2e/unseenTells.spec.ts`
  - [ ] `pnpm build`가 exit 0이다.
  - [ ] `pnpm type-check`가 exit 0이다.
  - [ ] `pnpm lint`가 exit 0이다.
  - [ ] `pnpm test`가 exit 0이다.
  - [ ] `pnpm deps:check`가 exit 0이다.
  - [ ] `pnpm knip`이 exit 0이다.
- **Commit**: `feat(client): 휴대폰의 체력과 도력을 머리글로 옮긴다`
  ```
  머리글 아래에 따로 있던 체력 줄을 없애 로그를 한두 줄 더 보인다. 화면이 낮아도
  체력을 늘 볼 수 있다. 폭이 모자라면 최대치를 먼저 감추고, 그래도 모자라면
  도력을 체력의 아래로 내린다. 지금 값은 줄이지 않는다.

  비운 높이만큼 글쓰기 칸이 커져, 까닭이 두 줄로 뜨면 치던 끝줄이 잘렸다. 칸이
  낮아질 때 끝을 보며 쓰고 있었으면 끝줄까지 내린다.

  관련 이슈: #559
  ```

## CI로 확인하는 e2e

다음은 compose 스택(서버와 MongoDB)이 필요해 로컬 완료 기준에 넣지 않는다. PR의 e2e job이 확인한다: `layout`, `transport`, `attack`, `channelFilter`, `commandLog`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`. 이 변경과 가까운 것은 `layout.spec.ts`의 좁은 화면 두 사례(가로로 넘치지 않음, 버튼 높이 44px)다.

브라우저가 없으면 먼저 `pnpm --filter client exec playwright install chromium`을 돌린다.

## 배포 뒤 확인

실기기에서만 볼 수 있어 완료 기준에 넣지 않는다.

- 누르는 시간 1초와 아이콘의 모양이 알맞은지
- iPhone의 Safari와 Chrome, Android의 Chrome에서 길게 누를 때 글자 선택, 확대경, 길게 누르기 메뉴가 뜨지 않는지
- VoiceOver와 TalkBack이 상태, 버튼의 이름, 안내 글, 흐린 체력의 설명을 읽고, 두 번 두드리기로 안내 칸을 열어 `끊기`까지 갈 수 있는지
- iPhone에서 `끊기`를 누를 때 칸이 먼저 닫히지 않는지
- 키보드가 올라온 화면에서 로그가 실제로 몇 줄 늘었는지

## 문서 단계 인계

Story에서 고치지 않는다. 문서 단계에서 다음 절의 문장을 고친다.

| 문서 | 절과 고칠 내용 |
|---|---|
| `DESIGN.md` | 「화면별 배치와 모바일」의 「게임 화면」: 머리글의 내용(좁은 화면의 체력과 연결 아이콘). 「모바일」: 위에서부터의 순서, "280px 이하면 체력과 도력 요약을 숨긴다", 요약 막대의 문장. 줄이는 순서, 아이콘의 세 모양, 길게 누르기, 안내 칸을 더한다. 「동작」: 움직임 줄이기에서 고리는 네 단계로 찬다는 예외. 「버튼과 출구」: `--color-button-disabled-text`를 지금 값이 아닌 체력에도 쓴다. 「간격과 크기」: 체력이 두 줄이면 머리글이 48px보다 높다 |
| `docs/specs/transport-shell.md` | 「구조 / 스키마」의 「클라이언트」: `GameScreen`, `Header`, `VitalsSummary`, `ConnectionStatus`(넓은 화면만)의 항목. 새 `ConnectionPlug`, `PlugIcon`, `useHold`, `connectionStatusText`와 `connectionPlug.spec.ts`. `tightScreens`, `composeBox`, `errorOverlay`, `brokenText`의 설명. 「로그인 화면」: 거부되면 `끊김`과 `재연결`을 보인다는 문장. 「제약사항」: "수동 재연결만"에 스스로 끊기를 더한다. 「Decisions」: 스펙의 D3, D4, D6, D7과 이 계획의 "정한 것" |
| `docs/specs/session-entry.md` | 「Behavior」의 「진입과 재개」: 머리글의 `재연결`은 더블클릭해도 한 번이라는 문장(좁은 화면은 아이콘). 「에러 표면화」: 연결 상태는 `ConnectionStatus`가 보여 준다는 문장 |
| `docs/specs/world-view.md` | `StatsState`를 설명하는 문단: 재연결 구간에 직전 값을 유지한다는 문장에 `statsStale`을 더한다. 스펙 §3.6의 목록에는 없지만 사실이 달라진다 |

## 함께 진행 중인 토픽

- `wandering-creature-notices`(#555): 클라이언트의 `describeSystemEvent.ts`, `logCategory.ts`, `combatLogFilter.ts`, `errorLifetime.ts`를 고친다. 이 계획은 네 파일을 고치지 않는다.
- `hidden-item-id-guard`(#572): 서버만 고친다. 겹치는 파일이 없다.

## 위험과 대응

| 위험 | 대응 |
|---|---|
| 다 차서 끊긴 뒤 떼는 순간 다시 연결된다 | 누르기 시작한 상태로 click을 가린다. 단위 테스트와 실제 마우스, 손가락 e2e로 확인한다 |
| 손가락이 벗어나도 취소되지 않는다 | 저절로 붙잡힌 포인터를 놓는다. CDP 터치 e2e로 확인한다 |
| 자른 최대치 때문에 `brokenText`가 실패하거나, 예외가 넓어 지금 값이 잘린 것을 놓친다 | 예외는 `[data-one-line]`에만 두고, 지금 값의 글자 상자는 T3.2가 따로 잰다 |
| 새 export가 쓰이지 않아 knip이 실패한다 | `HOLD_MS`는 `ConnectionPlug`가, 상태의 글은 두 구성 요소가 쓴다. props 타입은 다른 파일이 쓸 때만 export한다. Story마다 `pnpm knip`을 돌린다 |
