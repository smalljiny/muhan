# Implementation Plan: mobile-menu

## Overview

폭 1080px 이하의 게임 화면에서 아래쪽 버튼을 `메뉴` 하나로 모으고, `추가 입력`과 `로그아웃`을 `설정` 패널로 옮긴다. 먼저 `설정` 패널을 만들어 지금의 줄에서 열고(Story 1), 그 줄과 출구 줄의 `지도`를 `메뉴`로 바꾸고(Story 2), `주문`을 메뉴로 옮기고(Story 3), `DESIGN.md`를 고친다(Story 4). 이 차례라야 커밋마다 모든 기능에 닿는 길이 하나씩 있고, 같은 이름의 버튼이 둘이 되지 않으며, 연결되지 않은 컴포넌트가 남지 않는다.

코드는 `packages/client`만 바꾼다. 아래의 짧은 경로는 `packages/client/`가 기준이다. `docs/specs/`는 이 계획의 Story에 넣지 않는다. 구현이 끝난 뒤의 문서 단계에서 고친다.

## Spec Reference
> Based on: `docs/topics/mobile-menu/spec.md`

## 공통 설계

### 폭

- 새 코드가 폭을 따로 구독하지 않게 한다. `App`이 `useNarrowViewport()`를 부르고 `narrow`를 `GameScreen`에 필수 prop으로 넘긴다. 자식의 구독이 `App`보다 먼저 불려 `GameScreen`만 먼저 커밋되면, 사라지는 버튼과 새 버튼이 서로 다른 커밋에 있게 되기 때문이다.
- `Header`, `useRegionMap`, `useOptionsButton`의 `useNarrowViewport()`는 그대로 둔다. 뒤의 둘은 `App` 안의 훅이라 `App`과 같은 렌더에서 읽는다.

### 초점

React는 커밋에서 옛 ref를 먼저 떼고, 레이아웃 단계에서 자식부터 새 ref를 붙이고 레이아웃 효과를 부른다. 형제는 DOM 순서, 한 컴포넌트 안에서는 훅을 부른 순서다. 이에 맞춰 폭이 바뀔 때의 효과는 다음 차례로 돈다.

| 차례 | 자리 | 옮기는 초점 |
|---|---|---|
| 1 | `InputArea` | 서랍 `닫기` → 추천 줄 `주문`, 추천 줄 `주문` → `메뉴` (Story 3) |
| 2 | `GameScreen`의 `useMovedButtonFocus` | `메뉴`와 묶음 → 방 패널 `지도`, 넓은 화면 `지도` → `메뉴` |
| 3 | `GameScreen`의 `usePanelSheet` | `메뉴`와 묶음에 있던 초점이 아직 없으면 → 방 패널. 두 패널 → `메뉴` |
| 4 | `App`의 `useRegionMap` | 열린 지도 |
| 5 | `App`의 `useSettingsFocus`(새 훅) | `설정` 패널 → 머리글 `설정`, `로그아웃`, `나` 패널. 머리글의 두 버튼과 `추가 입력` → `메뉴` |

- 뒤의 것이 앞의 것을 빼앗지 않도록, 2, 3, 5는 초점을 잃었을 때(`document.activeElement`가 `body`이거나 `[hidden]` 안)만 옮긴다. 3의 "두 패널 → `메뉴`"만 지금처럼 초점이 숨은 패널 안에 있는지로 판정한다.
- `useSettingsFocus`는 `App`에서 `useRegionMap`과 두 `useOptionsButton`보다 뒤에 부른다.
- `설정` 패널의 초점은 `usePanelSheet`의 `focusedCounterpart`에 넣지 않는다. 거기 넣고 `나` 패널로 보내면 3이 5보다 먼저 돌아 머리글의 `설정`으로 가지 못한다.
- `설정` 패널의 `캐릭터 설정`과 `로그아웃`에는 `useOptionsButton`의 `ref`, `onFocus`, `onBlur`를 걸지 않는다. `disabled`, `onClick`, `onKeyDown`만 쓴다.

### 겹치는 차례

| z-index | 것 |
|---|---|
| 1 | 로그의 오류 배너, 메뉴 묶음, 옆 패널. 값이 같으므로 DOM에서 뒤인 것이 위다: 배너 < 묶음 < 방 패널과 `설정` 패널 |
| 2 | 연결 아이콘의 안내 칸, 화면 전체의 지도 |

- 묶음은 `position: fixed`, `z-index: 1`이다. `나` 패널은 DOM에서 묶음보다 앞이지만, 패널을 열 때 메뉴를 닫으므로 함께 보이지 않는다.
- `메뉴`의 조상(`.columns`, `.center`, 입력 영역, `ExitRow`)에 `transform`, `filter`, `mask`, `contain`을 두지 않는다. 있으면 `fixed`의 기준과 잘리는 칸이 바뀐다. 흐림(`data-fade`의 mask)은 출구 목록에만 있고 `메뉴`는 그 밖이다.

## 실행 명령

| 쓰는 때 | 명령 (저장소 루트) |
|---|---|
| 단위 테스트 파일 하나 | `pnpm --filter client exec vitest run src/<파일>` |
| Story 커밋 전 | `pnpm turbo run build type-check lint test --filter=client`, `pnpm knip`, `pnpm deps:check` |
| 가짜 서버 e2e | `pnpm --filter client exec playwright test e2e/<파일>.spec.ts` |

- e2e는 토픽 세션이 로컬에서 돌린다. 가짜 서버를 쓰는 스펙은 Vite만 있으면 되고 Playwright가 띄운다. 5173 포트에 다른 체크아웃의 Vite가 떠 있으면 그것을 재사용해 다른 코드를 재므로, 먼저 `lsof -nP -iTCP:5173 -sTCP:LISTEN`으로 확인한다.
- `e2e/layout.spec.ts`는 compose 스택이 있어야 한다. 스택을 다시 만들면 dev DB가 초기화되므로 로컬에서 돌리지 않고 CI에서 본다.
- 새 테스트는 구현하기 전에 돌려 실패하는 것을 먼저 본다. 고친 기존 테스트도 새 길을 찾는 부분이 실패하는지 본다.

## Story List

### [x] Story 1: 설정 패널
- **Type**: tdd
- **Goal**: 좁은 화면에서 `추가 입력`과 `로그아웃`을 `설정` 패널로 옮기고, 지금 있는 줄의 `설정` 버튼으로 연다.
- **Tasks**:
  - [x] T1.1 — 고치기 전의 로그 높이를 잰다
    - 코드를 고치기 전에 390×664, 글자 `보통`, 가짜 서버로 `role="log"` 이름 `기록`의 상자 높이를 잰다. 들어간 화면은 `e2e/tightScreens.spec.ts`의 `ENTRY`와 같다(출구 `동`, `북`, `휴게실`, 스탯, 소지품 하나).
    - 임시 스펙 `e2e/logHeight.spec.ts`로 재고, 스펙과 잰 값을 `docs/_local/topics/mobile-menu/`(git-ignored)에 옮겨 둔다. 임시 스펙은 커밋하지 않는다. Story 2와 3의 뒤에 같은 스펙으로 다시 잰다.
  - [x] T1.2 — 설정 패널의 실패하는 단위 테스트를 쓴다
    - 새 파일 `src/App.settingsPanel.test.tsx`. 스펙 3.4의 차례, `캐릭터 설정`이 `설정`을 보내고 로그를 `전체` 탭의 바닥으로 옮기는 것, 미연결·한 줄 대화 중에 못 쓰는 것, 미연결에도 세 설정을 바꿀 수 있는 것, 미연결에도 되는 `로그아웃`, 실패 배너, `onLogout`이 없을 때, 한 번에 하나만 여는 것, `닫기`와 Esc, 글쓰기 칸이 열리면 닫히는 것.
    - 좁은 화면에 `추가 입력`이 없고, 넓은 화면에는 `설정` 패널이 없다. 넓은 화면에서 펼친 `추가 입력`은 좁아졌다 넓어지면 접힌 채이고 고른 값은 남는다.
  - [x] T1.3 — SettingsPanel을 만들고 usePanelSheet에 settings를 더한다
    - `src/components/SettingsPanel.tsx`와 `SettingsPanel.module.css`. `SidePanel`을 `role="group"`, 이름 `설정`으로 쓰고 `narrow`일 때만 그린다. DOM에서는 방 패널 뒤다. 안은 `캐릭터 설정`, `ChannelFilter`, `TextSizePicker`, `TellSoundCheckbox`, 선(`--color-divider`), `로그아웃`.
    - `usePanelSheet`의 `PanelId`, `ELEMENT_ID`(`settings-panel`), `PANEL_IDS`에 `settings`를 더한다. `캐릭터 설정`과 `로그아웃`은 `sheet('settings').onClose()`를 부른 뒤 제 일을 한다.
    - 버튼, 체크박스, 라디오의 누르는 높이는 44px 이상이다. `forms.module.css`의 좁은 화면 규칙이 체크박스와 라디오에 이미 있으므로 새로 만들지 않는다.
  - [x] T1.4 — 지금의 줄에서 설정은 패널을 열고 로그아웃은 뺀다
    - `PanelButtons`의 `설정`에 `openerProps('settings')`를 걸고, `optionsButton`과 `logoutButton` prop을 지운다. `optionsButton.onClick` 등은 `SettingsPanel`로 간다.
    - `InputArea`는 `narrow`가 아닐 때만 `ExtraInputs`를 그린다.
    - `App`은 진입한 뒤 좁은 화면의 `SettingsPanel`에 두 버튼의 `disabled`, `onClick`, `onKeyDown`을 폭과 상관없이 넘긴다. 진입 전의 머리글 `로그아웃`은 지금처럼 `wide ?? narrow`다.
  - [x] T1.5 — narrow를 App에서 넘기고 폭이 바뀔 때의 초점을 옮긴다
    - `GameScreen`에 `narrow` prop을 더하고 안의 `useNarrowViewport()`를 지운다. `GameScreen.commands.test.tsx`와 `GameScreen.olderChat.test.tsx`에 `narrow={false}`를 준다.
    - 새 훅 `src/components/useSettingsFocus.ts`. `설정` 패널과 줄의 `설정` 버튼에 있던 초점은 넓어지면 머리글 `설정`, 못 쓰면 `로그아웃`, 없으면 `focusContainer`로 `나` 패널에 옮긴다. 머리글의 두 버튼과 `추가 입력` 안에 있던 초점은 좁아지면 줄의 `설정`으로 옮긴다(Story 2에서 `메뉴`로 바뀐다). 진입 전에는 아무것도 하지 않는다.
    - 초점의 자리는 `onFocus`/`onBlur`로 기억한다. 효과가 도는 때에는 요소가 이미 없다. `onBlur`에서 `document.activeElement`가 그대로면(창이 초점을 잃음) 잊지 않는다.
  - [x] T1.6 — 옛 자리를 찾던 단위 테스트와 e2e를 새 길로 고친다
    - 대상은 아래 "고칠 테스트" 표의 Story 1이다. e2e에서 패널을 여는 도우미 `openSettings(page)`를 `e2e/screenFit.ts`에 두고 함께 쓴다. `설정`은 `캐릭터 설정`의 일부이므로 `exact: true`로 찾는다.
  - [x] T1.7 — 넓은 화면의 설정, 로그아웃, 추가 입력이 그대로인지 확인한다
  - [x] T1.8 — 진입 전 화면의 로그아웃이 그대로인지 확인한다
- **Completion Criteria**:
  - [x] `docs/_local/topics/mobile-menu/`에 고치기 전의 로그 높이와 잰 스펙이 있다.
  - [x] `pnpm --filter client exec vitest run src/App.settingsPanel.test.tsx`가 통과하고, 구현하기 전에 실패한 출력을 Story 보고서에 남겼다.
  - [x] 초점의 단위 테스트가 통과한다: `설정` 패널에서 넓어짐(머리글 `설정`에 / 미연결이면 `로그아웃`에 / 미연결이고 `onLogout`이 없으면 `나` 패널에), 머리글의 두 버튼과 `추가 입력`에서 좁아짐.
  - [x] 넓은 화면의 `설정`, `로그아웃`, `추가 입력`이 그대로다: `App.layout`, `App.channelFilter`, `App.tellSound`, `App.textSize` 테스트를 고치지 않고 통과하고, `App.optionsButton`과 `App.logout`의 넓은 화면 사례도 고치지 않고 통과한다.
  - [x] 진입 전 화면의 `로그아웃`이 그대로다: `App.logout`의 진입 전 사례를 고치지 않고 통과한다.
  - [x] `pnpm turbo run build type-check lint test --filter=client`, `pnpm knip`, `pnpm deps:check`가 통과한다.
  - [x] `pnpm --filter client exec playwright test e2e/tellSound.spec.ts e2e/textSize.spec.ts e2e/overflowFade.spec.ts e2e/logTables.spec.ts e2e/sessionGate.spec.ts e2e/errorOverlay.spec.ts e2e/composeBox.spec.ts e2e/tightScreens.spec.ts`가 통과한다.
- **Done**: 7e24a901f75432b93d001bfcc5406c2d767e668b
- **Commit**: `feat(client): 좁은 화면에 설정 패널을 둔다`
  ```
  추가 입력의 채널 표시, 글자 크기, 이야기 소리와 로그아웃을 옮긴다.
  로그아웃이 자주 쓰는 버튼과 나란히 있어 잘못 누르기 쉬웠다.
  넓은 화면은 그대로다.
  ```

### [x] Story 2: 메뉴
- **Type**: tdd
- **Goal**: 좁은 화면의 출구 줄 끝에 `메뉴`를 두어 `지도`, `소지품`, `방`, `도움말`, `설정`을 열고, 패널 버튼의 줄을 없앤다.
- **Tasks**:
  - [x] T2.1 — 메뉴의 실패하는 단위 테스트를 쓴다
    - 새 파일 `src/App.gameMenu.test.tsx`. 스펙 3.2의 닫는 때마다 하나씩(`닫기`, 고름, 바깥을 누름, Esc, 초점이 벗어남, 글쓰기 칸, 지도, 넓어짐, 게임 화면이 사라짐), 닫지 않는 때(창이 초점을 잃음), 버튼마다 하는 일과 못 쓰는 때, 이어 누른 클릭과 되풀이되는 Enter.
    - 메뉴를 연 동안 추천 줄에도 `소지품`과 `도움말`이 있으므로 `메뉴` 묶음 안에서 찾는다. 여는 도우미는 `src/test/gameMenu.testutil.ts`에 둔다.
  - [x] T2.2 — GameMenu를 만들어 출구 줄의 끝에 놓는다
    - `src/components/GameMenu.tsx`, `GameMenu.module.css`. `ExitRow`의 `mapButton` prop을 `menu: ReactNode`로 바꾸고 `MapButton`은 방 패널만 쓴다. 묶음은 `메뉴` 버튼의 바로 뒤이고 DOM의 차례는 `지도`, `소지품`, `방`, `도움말`, `설정`이다.
    - 바깥 누름, 창의 초점, `onMouseDown`의 기본 동작 막기, 누른 버튼에 초점을 주지 않는 브라우저의 처리는 `ConnectionPlug.tsx`를 따른다.
    - Esc는 열린 동안 `window`의 capture로 듣는다. `document`의 capture로 듣는 `useRegionMap`과 입력줄보다 먼저 받는다. 글자를 조합하는 중이면(`isComposingKey`) 무시하고, 아니면 전파를 막고 `swallowHeldEscape`를 부른다. 초점이 묶음 안이었으면 `메뉴`로 옮긴다.
    - 막힌 때(`boxOpen`, `regionMap.fullScreen`)에는 렌더 중에 닫힌 상태로 바꾼다. 넓어지거나 게임 화면이 사라지면 언마운트로 닫힌다.
    - 진입한 화면의 `도움말`은 `App`에서 `설정`과 같은 길로 보낸다: `showLatest()` 뒤에 `submitCommandLine(PLAIN_COMMAND_TEXT.help)`. `src/commandLine/commandText.ts`에 `help: '도움말'`을 더하고 `commandText.test.ts`의 표에 한 줄 더한다.
  - [x] T2.3 — 묶음의 자리를 재고 낮은 화면에서 두 열로 놓는다
    - 열 때와 창의 `resize`에서 `메뉴`의 `getBoundingClientRect()`로 잰다. 아래쪽 끝은 `메뉴`의 위쪽 끝에서 6px 위, 오른쪽 끝은 `메뉴`의 오른쪽 끝, `max-height`는 남은 위쪽 자리다.
    - 묶음의 왼쪽이 화면 밖으로 나가면 화면 안까지 오른쪽으로 민다. 눕힌 휴대폰에서 출구가 없으면 `메뉴`가 화면의 왼쪽에 온다.
    - `display: grid`로 자리를 적어 DOM의 차례와 화면의 차례를 나눈다. 한 열이면 첫째가 맨 아래다. `@media (max-height: 600px)`에서 오른쪽 열은 아래부터 `지도`, `소지품`, `방`, 왼쪽 열은 `도움말`, `설정`이다. Story 3에서 왼쪽 열의 맨 아래에 `주문`이 들어간다.
    - 버튼은 폭 96px 이상, 높이 `--size-button-height-mobile`, 간격 `--space-button-gap`이고 열의 폭을 같게 한다. 넘치면 안에서 스크롤하고 처음에 `scrollTop = scrollHeight`로 둔다.
    - 묶음의 높이는 버튼과 간격의 합이다. 한 열 여섯 개면 첫 버튼의 위에서 마지막 버튼의 아래까지 294px이다. 테두리와 안쪽 여백은 여기에 넣지 않는다.
  - [x] T2.4 — 버튼을 고르면 초점을 메뉴로 옮기고, 메뉴를 닫고, 일을 한다
    - 차례를 지킨다: `메뉴.focus()` → 닫기 → 일. 초점을 옮기지 않고 닫으면 묶음이 사라진 뒤 `ExitRow`의 `useFocusKeeper`가 초점을 되찾아, 먼저 열린 `나` 패널의 초점을 빼앗고 입력 영역의 `onFocus={dismiss}`가 그 패널을 닫는다. `메뉴.focus()`도 `dismiss()`를 부르므로 `setOpenPanel(panel)`은 그 뒤여야 한다.
    - 초점이 있던 버튼을 못 쓰게 되면 `GameMenu`의 레이아웃 효과가 `메뉴`로 옮긴다. 자식의 효과라 `ExitRow`의 `useFocusKeeper`보다 먼저 돈다. 막힌 때(`inert`)에는 옮기지 않는다.
  - [x] T2.5 — regionMap.buttonRef가 보이는 버튼을 가리키게 한다
    - 늘 붙어 있는 `menuRef`를 따로 둔다. 좁고 방 패널이 닫혀 있으면 `메뉴`의 ref가 `menuRef`와 `regionMap.buttonRef`를 함께 채우고, 아니면 `menuRef`만 채운다. 방 패널의 `지도`는 지금처럼 `roomPanelShown`일 때만 `buttonRef`를 받는다. 두 ref 콜백은 `useCallback`으로 고정한다.
    - `useMovedButtonFocus`는 지금처럼 `usePanelSheet`보다 먼저 부르고, 초점 처리는 `메뉴`와 묶음에도 건다. `disabled`에는 `disabled && roomPanelShown`을 넘긴다. `메뉴`는 미연결에도 쓸 수 있어 초점을 잊으면 안 된다.
    - 지도를 `메뉴`에서 열었다가 연결이 끊겨 닫히면 초점은 입력줄이 아니라 `메뉴`로 간다. 쓸 수 있는 버튼이 되었기 때문이다.
  - [x] T2.6 — 패널을 닫은 뒤의 초점을 커밋 뒤에 메뉴로 옮긴다
    - `usePanelSheet`에서 `openers`와 `openerProps`를 지우고 `menuRef`를 받고 `open(panel)`을 돌려준다. `close()`는 `returnFocus` ref를 켜고 상태만 바꾼다. `[openPanel]` 레이아웃 효과가 ref가 켜져 있으면 끄고 `menuRef.current?.focus()`를 부른다. 이때 출구 줄은 `visibility: hidden`이 풀려 있다.
    - `dismiss()`, 글쓰기 칸이 열려 닫힌 것, 넓어져 닫힌 것은 ref를 켜지 않는다.
    - `메뉴`와 묶음에는 `counterpartProps('room')`을 건다. 좁아질 때 두 패널 안의 초점은 `menuRef`로 간다.
    - `useSettingsFocus`에서 좁아질 때의 도착점을 `regionMap.buttonRef`(이때는 `메뉴`)로 바꾸고, 지운 `설정` 버튼에 걸었던 것을 뺀다.
  - [x] T2.7 — 패널 버튼의 줄과 그 CSS를 지운다
    - `PanelButtons.tsx`, `PanelButtons.module.css`, `InputArea`의 `panelButtons`.
    - `InputArea.module.css`의 좁은 화면 규칙 가운데 `.details`와 그 옆의 줄을 나누던 것: `.details:not([open])`, `.summary`의 줄 높이, `.writing .details`, `.writing .details + *`, 높이 700px 이하의 `.writing .details`. 글쓰기 칸의 grid에서 빈 줄이 남지 않게 한다. 넓은 화면이 쓰는 `.details`, `.summary`, `.details[inert]`는 남긴다.
  - [x] T2.8 — 옛 버튼을 찾던 단위 테스트와 e2e를 새 길로 고친다
    - 대상은 "고칠 테스트" 표의 Story 2다. 없어진 줄의 배치만 보던 검사는 지우고, 패널을 여닫는 동작의 검사는 메뉴를 거쳐 남긴다.
  - [x] T2.9 — 메뉴의 e2e를 쓰고 로그의 높이를 다시 잰다
    - 새 파일 `e2e/gameMenu.spec.ts`. 가짜 서버, 390×664, 320×568, 844×390, 390×450. 버튼마다 묶음 안에서 스크롤해 화면 안에 다 들어오는지, `elementFromPoint`가 그 버튼인지, `click({ trial: true })`가 되는지. 844×390은 출구가 없는 방에서도 본다.
    - 여닫기 전후로 로그의 상자와 `scrollTop`이 같은지. 맨 아래에 있을 때와 위로 올렸을 때 모두 본다.
    - `더 크게`에서 `brokenText`를 묶음에만 돌린다. `body`에 돌리면 묶음 뒤의 글과 겹친 것으로 나온다.
    - `설정` 패널의 모든 조작에 네 화면에서 닿는지. 오류 배너가 떠 있어도 묶음이 위에 있는지.
  - [x] T2.10 — 방 패널을 연 동안 출구 줄을 감추는 규칙이 그대로인지 확인한다
  - [x] T2.11 — 넓은 화면의 지도와 두 패널이 그대로인지 확인한다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/App.gameMenu.test.tsx`가 통과하고, 구현하기 전에 실패한 출력을 Story 보고서에 남겼다.
  - [x] 초점의 단위 테스트가 통과한다: 세 패널을 `닫기`와 Esc로 닫으면 `메뉴`에(방 패널은 출구 줄이 다시 보인 뒤), `소지품`으로 연 `나` 패널이 초점을 잃지 않고 열린 채임, 메뉴에서 연 지도를 닫으면 `메뉴`에, 방 패널에서 연 지도를 닫으면 방 패널의 `지도`에, 메뉴를 연 채 연결이 끊겨 못 쓰게 된 버튼에서 `메뉴`에.
  - [x] 폭이 바뀔 때의 단위 테스트가 통과한다: `메뉴`와 묶음에서 넓어지면 방 패널의 `지도`, 미연결이면 방 패널. `지도`, 두 패널, 머리글 `설정`과 `로그아웃`에서 좁아지면 `메뉴`.
  - [x] 방 패널을 연 동안 출구 줄이 감춰지고 `지도`와 `메뉴`가 함께 보이지 않는 테스트가 통과한다.
  - [x] 넓은 화면의 `지도`와 두 패널이 그대로다: `App.layout`과 `App.panels`, `App.map`의 1440px 사례를 고치지 않고 통과한다.
  - [x] `grep -rnE 'PanelButtons|panelButtons|나 · 소지품' packages/client/src packages/client/e2e --include='*.ts' --include='*.tsx' --include='*.css'`가 아무것도 출력하지 않고 1로 끝난다. 주석도 함께 고친다.
  - [x] `pnpm turbo run build type-check lint test --filter=client`, `pnpm knip`, `pnpm deps:check`가 통과한다.
  - [x] `pnpm --filter client exec playwright test e2e/gameMenu.spec.ts e2e/exitMap.spec.ts e2e/composeBox.spec.ts e2e/regionMapPhone.spec.ts e2e/regionMap.spec.ts e2e/textSize.spec.ts e2e/sessionGate.spec.ts e2e/errorOverlay.spec.ts e2e/logTables.spec.ts e2e/tellSound.spec.ts e2e/overflowFade.spec.ts e2e/tightScreens.spec.ts`가 통과한다.
  - [x] T1.1과 같은 스펙으로 잰 로그의 높이가 고치기 전보다 50px 이상 크고, 값을 `docs/_local/topics/mobile-menu/`에 적었다.
- **Done**: dbb750d554b5634e6565691217d9d7dd5f083709
- **Commit**: `feat(client): 좁은 화면의 버튼을 메뉴로 모은다`
  ```
  출구 줄 끝의 메뉴에서 지도, 소지품, 방, 도움말, 설정을 연다.
  패널 버튼을 놓던 줄을 없애 로그가 그만큼 높아진다.
  패널을 닫으면 출구 줄이 다시 보인 뒤에 초점을 메뉴로 옮긴다.
  ```

### [x] Story 3: 메뉴의 주문
- **Type**: tdd
- **Goal**: 좁은 화면의 `주문`을 추천 줄에서 메뉴로 옮기고, 서랍에 `닫기`를 둔다.
- **Tasks**:
  - [x] T3.1 — 메뉴의 주문과 서랍 닫기의 실패하는 단위 테스트를 쓴다
    - `src/App.gameMenu.test.tsx`와 `src/App.spellDrawer.test.tsx`에 더한다: 여섯 버튼의 차례, `주문`의 `aria-expanded`, 못 쓰는 때 셋(목록을 모름, 비었음, 한 줄 대화 중), 여닫은 뒤의 초점, 폭이 바뀌어도 이어지는 서랍.
  - [x] T3.2 — 메뉴에 주문을 더하고 좁은 화면의 추천 줄에서 뺀다
    - 서랍의 상태는 `InputArea`에 둔다. `InputArea`의 `exitRow`를 서랍 토글을 받는 렌더 함수로 바꿔 `GameMenu`까지 넘긴다. `null`(대화 중)이거나, `knownSpells`가 `null`이거나 비었으면 못 쓰는 버튼이다.
    - `주문`은 DOM에서 `방`과 `도움말` 사이다. 두 열에서는 왼쪽 열의 맨 아래다. 추천 줄에는 `narrow`가 아닐 때만 토글을 넘긴다.
  - [x] T3.3 — 좁은 화면의 서랍에 닫기를 둔다
    - `SpellDrawer`에 선택 prop `onClose`를 더하고, 있을 때만 `닫기`를 그린다. `position: sticky`로 서랍이 스크롤해도 남기고, 바탕을 칠해 뒤의 주문이 비치지 않게 한다. 높이는 44px 이상이다.
    - 누르면 `메뉴`에 초점을 준 뒤 서랍을 닫는다. 메뉴에서 여닫을 때는 T2.4의 차례대로 초점이 `메뉴`에 남는다.
  - [x] T3.4 — 폭이 바뀔 때 서랍과 주문의 초점을 옮긴다
    - `InputArea`에서 `닫기` → 추천 줄 `주문`, 추천 줄 `주문` → `메뉴`. `InputArea`의 효과는 `GameScreen`보다 먼저 돌지만, 자식인 출구 줄과 추천 줄의 ref는 이미 붙어 있다.
  - [x] T3.5 — 주문을 추천 줄에서 찾던 테스트를 고친다
    - 대상은 "고칠 테스트" 표의 Story 3이다.
  - [x] T3.6 — 메뉴의 e2e를 여섯 버튼으로 넓히고 로그의 높이를 마지막으로 잰다
    - `보통`, 390×664에서 첫 버튼과 마지막 버튼의 바깥 끝 사이가 294px이고 여섯의 크기가 같은지. 600px 높이에서 두 열의 차례, 601px에서 한 열인지.
    - 서랍을 스크롤한 뒤에도 `닫기`가 보이고 눌리는지. `더 크게`에서 묶음과 서랍의 글자가 잘리지 않는지.
  - [x] T3.7 — 넓은 화면의 주문과 서랍이 그대로인지 확인한다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/App.gameMenu.test.tsx src/App.spellDrawer.test.tsx src/components/SpellDrawer.test.tsx`가 통과하고, 새 사례가 구현하기 전에 실패한 출력을 Story 보고서에 남겼다.
  - [x] 좁은 화면의 추천 줄에 `주문`이 없고, 메뉴의 버튼은 `지도`, `소지품`, `방`, `주문`, `도움말`, `설정` 차례다(단위 테스트).
  - [x] 넓은 화면의 `주문`과 서랍이 그대로다: `App.spellDrawer`의 넓은 화면 사례를 고치지 않고 통과하고, 넓은 화면의 서랍에 `닫기`가 없다.
  - [x] `pnpm turbo run build type-check lint test --filter=client`, `pnpm knip`, `pnpm deps:check`가 통과한다.
  - [x] `pnpm --filter client exec playwright test e2e/gameMenu.spec.ts e2e/spellDrawer.spec.ts e2e/suggestionBar.spec.ts e2e/textSize.spec.ts e2e/overflowFade.spec.ts e2e/tightScreens.spec.ts e2e/regionMapPhone.spec.ts`가 통과한다.
  - [x] T1.1과 같은 스펙으로 잰 로그의 높이가 고치기 전보다 50px 이상 크고, 전과 후의 값을 PR에 적을 수 있게 `docs/_local/topics/mobile-menu/`에 적었다.
- **Done**: 910740542be08978e7d27a2f944c04b597b67b2e
- **Commit**: `feat(client): 좁은 화면의 주문을 메뉴로 옮긴다`
  ```
  추천 줄에서 주문을 빼고, 서랍에 닫기를 두어 메뉴를 다시 열지 않고 닫는다.
  넓은 화면은 그대로다.
  ```

### [ ] Story 4: 디자인 기준
- **Type**: config
- **Goal**: `DESIGN.md`를 바뀐 좁은 화면에 맞춘다.
- **Tasks**:
  - [ ] T4.1 — 채널 표시, 글자 크기, 이야기 소리의 자리를 고친다
    - "글자 크기"의 고르는 자리와, "추천 버튼" 끝의 문단. 넓은 화면은 `추가 입력`, 좁은 화면은 `설정` 패널이다. "자리는 따로 정한다"를 지운다.
  - [ ] T4.2 — "추천 버튼"과 "주문 서랍"에 주문의 새 자리를 적는다
    - `도망` 바로 뒤에 `주문`을 두는 것은 넓은 화면만이다. 좁은 화면의 서랍에는 스크롤해도 남는 `닫기`가 있다. "버튼 상태"의 켜짐과, 폭을 줄인 까닭으로 `주문`을 든 문장도 맞춘다.
  - [ ] T4.3 — "모바일"에 메뉴와 설정 패널을 적는다
    - 화면의 차례, 메뉴의 차례와 크기, 두 열, 바탕과 테두리, 닫는 때, `설정` 패널의 차례, 패널을 닫으면 초점이 `메뉴`로 가는 것, 글쓰기 칸이 열렸을 때 감추는 것. 출구 줄 끝의 `지도`와 `나 · 소지품`을 말하는 줄을 고친다.
  - [ ] T4.4 — "동작"에서 지도를 닫은 뒤의 초점과 흐려지는 것을 고친다
    - 좁은 화면에서 버튼으로 연 지도를 닫으면 `메뉴`로 간다. 방 패널에서 열었으면 그 `지도`다.
- **Completion Criteria**:
  - [ ] `grep -nE '나 · 소지품|패널을 여는 버튼' DESIGN.md`가 아무것도 출력하지 않고 1로 끝난다.
  - [ ] `grep -nE '294px|두 열|캐릭터 설정' DESIGN.md`가 세 가지를 모두 출력한다.
  - [ ] `추가 입력`이 남은 줄은 모두 넓은 화면의 것이라고 읽힌다(`grep -n '추가 입력' DESIGN.md`로 하나씩 본다).
  - [ ] `git diff --name-only`에 `DESIGN.md`와 `docs/topics/mobile-menu/` 밖의 파일이 없다.
- **Commit**: `docs(docs): 좁은 화면의 메뉴와 설정 패널을 디자인 기준에 적는다`

## 고칠 테스트

파일 이름의 괄호는 구현하면서 찾을 자리다. 여기 없는 테스트가 깨지면 고치기 전에, 바뀐 것이 스펙에 있는 동작인지 먼저 확인한다.

### 단위 (`src/`)

| 파일 | Story | 고치는 것 |
|---|---|---|
| `App.narrow.test.tsx` | 1, 2 | 1: 입력 영역의 차례, 좁은 화면의 `추가 입력`, 폭을 오가도 남는 것(펼친 `추가 입력`은 접힌 채). 2: `opener`와 `isOpen`을 메뉴로, 닫은 뒤 초점은 `메뉴` |
| `App.optionsButton.test.tsx` | 1, 2 | 1: 좁은 화면 사례를 패널의 `캐릭터 설정`으로, 폭이 바뀔 때의 초점. 2: 여는 길을 메뉴로, "`나 · 소지품` 옆" 검사는 1에서 지운다 |
| `App.logout.test.tsx` | 1, 2 | 1: 진입한 뒤의 좁은 화면 사례를 패널로, 폭이 바뀔 때의 초점. 2: 글쓰기 중에 막히는 자리(`inert`)와 여는 길 |
| `App.composeBox.test.tsx` | 1, 2 | 1: 좁은 화면에서 막히는 것에서 `details`를 빼고 `#settings-panel`을 더한다. 2: 패널 버튼 대신 `메뉴`가 든 출구 줄 |
| `App.narrowFocus.test.tsx` | 2 | 여는 버튼에 있던 초점을 `메뉴`로 |
| `App.mapPhone.test.tsx` | 2 | 지도를 메뉴에서 연다. 닫은 뒤와 연결이 끊긴 뒤의 초점은 `메뉴` |
| `App.map.test.tsx` | 2 | 390px 사례 둘(167, 210줄 근처)만 |
| `App.rejections.test.tsx` | 2 | 390px에서 지도를 여는 사례만 |
| `test/regionMapApp.testutil.ts` | 2 | 좁은 화면이면 메뉴를 거쳐 `지도`를 누르는 도우미를 더한다. `mapButton`은 넓은 화면과 방 패널용으로 남긴다 |
| `components/GameScreen.commands.test.tsx`, `components/GameScreen.olderChat.test.tsx` | 1 | `narrow={false}` |
| `components/useOverflowFade.test.tsx` | 2 | `ExitRow`의 prop |
| `commandLine/commandText.test.ts` | 2 | `help` 한 줄 |
| `App.spellDrawer.test.tsx` | 3 | 좁은 화면 사례의 여닫기를 메뉴와 `닫기`로 |
| `components/SpellDrawer.test.tsx` | 3 | `onClose` 사례를 더한다 |

`App.suggestions.test.tsx`와 `App.castSuggestions.test.tsx`에도 좁은 화면 사례가 있다. 단추의 전체 차례를 견주는 사례가 있으면 Story 3에서 `주문`을 뺀다. `App.layout`, `App.panels`, `App.channelFilter`, `App.tellSound`, `App.textSize`는 넓은 화면만 보므로 고치지 않는다.

### e2e (`e2e/`)

| 파일 | Story | 고치는 것 |
|---|---|---|
| `tellSound.spec.ts` | 1 | 좁은 화면이면 `추가 입력` 대신 `설정` 패널 |
| `textSize.spec.ts` | 1, 2, 3 | 1: 좁은 화면의 `추가 입력`(127, 211, 286줄 근처). 2: `방`, `나 · 소지품`으로 패널을 여는 표(159줄 근처). 3: `주문`(206줄 근처) |
| `overflowFade.spec.ts` | 1, 3 | 1: 글자 크기를 바꾸는 길(159줄 근처). 3: `주문`을 말하는 주석 |
| `logTables.spec.ts` | 1 | 좁은 화면의 `설정`(246줄 근처)을 패널의 `캐릭터 설정`으로 |
| `sessionGate.spec.ts` | 1 | 진입한 뒤 좁은 화면의 `로그아웃`(121, 180, 201줄). 진입 전 것은 그대로다 |
| `errorOverlay.spec.ts` | 1 | 200줄의 `로그아웃`을 폭에 따라. 328줄은 넓은 화면이라 그대로다 |
| `composeBox.spec.ts` | 1, 2 | 1: 좁은 화면의 `details`(267줄). 2: 같은 줄의 `div:has(> [aria-controls])`, `방`을 누르는 306줄 |
| `exitMap.spec.ts` | 2 | 좁은 화면에서 `방`을 여는 45줄 |
| `regionMapScreen.ts` | 2 | `openMap`이 좁은 화면이면 메뉴를 거친다 |
| `regionMapPhone.spec.ts` | 2 | 출구 줄 끝의 버튼은 `메뉴`, 방 패널의 버튼은 `지도`로 나눠 찾는다. 닫은 뒤와 폭이 바뀐 뒤의 초점(181, 196, 204줄) |
| `regionMap.spec.ts` | 2 | 좁은 화면에서 `지도`를 직접 누르는 자리(423줄)를 폭에 따라 |
| `layout.spec.ts` | 2 | 패널을 여는 표(91, 92줄). CI에서 확인한다 |
| `spellDrawer.spec.ts` | 3 | 휴대폰 사례의 `toggle` |
| `suggestionBar.spec.ts` | 3 | 휴대폰 사례는 `주문`이 있는 폭에 맞춘 글을 쓴다. 넘치는지를 다시 보고 글의 길이를 맞춘다 |

`connectionPlug.spec.ts`의 `로그아웃`은 진입 전 화면이고 `channelFilter.spec.ts`는 넓은 화면이라 고치지 않는다.

## Risks

| 위험 | 대응 |
|---|---|
| `메뉴`에서 연 패널이 열리자마자 닫힌다 | T2.4의 차례를 지킨다. `소지품`으로 연 `나` 패널이 열린 채 초점을 갖는 테스트로 잡는다 |
| 폭이 바뀔 때 여러 효과가 초점을 빼앗는다 | "공통 설계"의 차례와, 초점을 잃었을 때만 옮기는 규칙. 스펙 3.5의 표를 줄마다 테스트한다 |
| jsdom은 `visibility`, 자리, `inert`의 초점을 브라우저처럼 다루지 않는다 | 방 패널을 닫은 뒤의 초점, 묶음의 자리, 폭이 바뀐 뒤의 초점은 e2e에서도 본다 |
| 지도의 답을 기다리는 중에 메뉴를 열고 Esc를 누르면 지도를 기다리는 것도 함께 그친다 | `useRegionMap`은 `document`의 capture로 듣는다. 메뉴는 더 바깥인 `window`에서 먼저 듣고 전파를 막는다. T2.1에서 이 사례를 테스트한다 |
| Story 2가 크다 | `GameMenu`와 단위 테스트, 초점, 지우기, 기존 테스트의 차례로 진행한다. 나누면 같은 버튼이 두 곳에 있는 커밋이 생기므로 한 커밋으로 둔다 |
