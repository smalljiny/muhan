# Implementation Plan: phone-keyboard-toggle

## Overview

터치로 쓰는 폭 1080px 이하의 화면에서 입력줄을 평소에 감추고 `입력`으로 연다. 입력하는 동안에는 출구 줄과 추천 줄을 감추고, `닫기`를 누르거나 키보드가 내려가면 되돌린다. 고른 말은 추천 줄의 버튼으로 보인다. 게임 화면의 높이는 키보드 위의 보이는 높이에 맞춘다. `packages/client`와 `DESIGN.md`만 바꾼다. 마우스로 쓰는 화면은 그대로다.

Story는 일곱 개이고 차례대로 한다. 앞 Story만 커밋된 상태에서도 화면이 동작한다. `docs/specs/`는 문서 단계에서 고친다.

## Spec Reference
> Based on: `docs/topics/phone-keyboard-toggle/spec.md`

## 공통 설계

아래의 경로는 따로 적지 않으면 `packages/client/src/components/` 기준이다.

### D1. 상태를 두는 곳

| 값 | 두는 곳 | 까닭 |
|---|---|---|
| `touch` (터치 배치인지) | `App`이 정해 `GameScreen` → `InputArea`로 넘긴다 | `narrow`와 같은 렌더에서 읽어야 사라지는 버튼과 새 버튼이 한 커밋에서 바뀐다 |
| 보이는 높이 (`fit`, `size`) | `App`의 `useVisibleViewport` 하나 | `.app`의 높이와 키보드 판정이 같은 값을 쓴다 |
| 입력 상태 (`typing`), 초점 요청 | `InputArea`의 새 훅 `useTypingMode` | 감추고 보이는 것이 모두 `InputArea` 안에 있고, 글도 여기 있다. `GameScreen`은 알 필요가 없다 |

`useTypingMode`는 넘겨받은 조건과 저장한 값을 렌더 중에 맞춘다(`useRegionMap`의 `settle`과 같은 꼴). `touch`가 거짓이거나 글쓰기 칸이 열렸으면 그 렌더에서 바로 버튼 상태다. effect로 닫지 않는다.

### D2. `InputArea`가 그리는 것

`boxOpen`은 글쓰기 칸이 열린 것, `dialog`는 `composing && !boxOpen`(한 줄 대화)이다.

| 것 | 조건 |
|---|---|
| 출구 줄(`메뉴` 포함), 추천 줄 | `!typing` |
| 주문 서랍 | 지금 조건 그리고 `!typing`. 여닫은 상태는 남긴다 |
| `입력` | `touch && !typing && !composing` |
| 이야기 버튼 | `typing`이고 추천에 이야기가 있음 |
| 입력란 자리(`LineEntry`) | `!touch \|\| typing \|\| composing` |
| `닫기` (입력란 상자의 끝) | `typing` |
| 고른 말 | `touch && !composing`이고 `text.trim()`이 비어 있지 않음 |

`LineEntry`의 JSX 자리는 늘 같게 둔다. 터치 배치를 벗어나거나 한 줄 대화의 입력란을 눌러 다른 줄이 사라져도 입력란의 DOM과 초점이 남는다.

### D3. 초점을 옮기는 두 길

- **입력란으로**: 지금의 `focusRequest`를 올린다. `CommandInput`이 layout effect에서 초점과 커서(글의 끝)를 맡는다.
- **버튼 자리로**: 새 `entryRequest`를 올린다. `useTypingMode`의 layout effect가 `입력`에, 없으면 `menuRef`(`메뉴`)에 초점을 준다.
- `focusLine()`은 `touch && !typing`이면 버튼 자리로, 아니면 입력란으로 보낸다. 지금 `focusInput`을 부르던 곳은 모두 이것을 부른다. 두 요청 모두 상태라 렌더 중(`fillRequest`)에도 부를 수 있다.
- **`입력`을 누름**: `CommandInput`은 만들어질 때 받은 `focusRequest`를 따르지 않는다. 그래서 누른 이벤트 안에서 `flushSync`를 두 번 부른다. 첫 번째가 입력 상태로 바꿔 입력란을 만들고, 두 번째가 `focusRequest`를 올린다. layout effect가 그 안에서 돌므로 이벤트가 끝나기 전에 초점이 가 있다. `CommandInput`의 마운트 규칙은 바꾸지 않는다.

### D4. 초점 훅과의 관계

입력 상태에서는 `ExitRow`와 `GameMenu`가 없어 `menuRef.current`가 null이고 `regionMap.buttonRef.current`도 null이다. layout effect는 자식(`CommandInput`, `GameMenu`) → `InputArea` → `GameScreen` → `App` 차례로 돈다. 버튼 상태로 돌아가는 커밋에서는 `메뉴`와 `입력`의 ref가 `InputArea`의 effect보다 먼저 채워진다.

| 때 | `useTypingMode` (InputArea) | `useSpellFocus` | `useMovedButtonFocus`, `usePanelSheet` (GameScreen) | `useRegionMap`, `useSettingsFocus` (App) | 결과 |
|---|---|---|---|---|---|
| 입력 상태가 됨 | 입력란에 초점 | 서랍의 `닫기`에 있던 초점은 `입력`을 누를 때 이미 떠났다 | 출구 줄이 사라져도 `narrow`와 `openPanel`이 그대로라 돌지 않는다 | 돌지 않는다 | 입력란 |
| `닫기`, 빈 줄의 Esc | `entryRequest` | - | - | - | `입력`, 한 줄 대화면 `메뉴` |
| 키보드가 내려가 저절로 닫힘 | 초점이 입력줄에 있었거나 `isLost`일 때만 버튼 자리로 | - | - | - | 다른 곳에 있던 초점은 그대로 |
| 입력 상태에서 넓어짐 | 같은 렌더에서 버튼 상태. 입력란의 DOM이 남아 초점도 남는다. `닫기`에 있었으면 입력란으로 | 초점을 든 적이 없어 가만히 있는다 | `focused`, `focusedInExitRow`가 거짓이고, 남아 있었더라도 초점을 잃지 않아 옮기지 않는다 | 설정 조작이 아니라 가만히 있는다 | 입력란 |
| 버튼 상태에서 넓어짐 | `입력`, 고른 말에 있던 초점은 입력란으로 | 서랍의 `닫기` → `주문` | `메뉴` → `지도`, 출구 → 방 패널 (지금과 같다) | 설정 패널 → 머리글 (지금과 같다) | 짝마다 하나만 돈다 |
| 넓은 화면에서 터치 배치로 | 늘 버튼 상태로 시작해 `메뉴`가 있다. 입력란의 초점은 `입력`으로, 한 줄 대화면 `메뉴`로 | `주문` → `메뉴` | `지도`, 옆 패널 → `메뉴` | 머리글 → `메뉴` | 지금 규칙 그대로 |
| 입력 상태에서 지도가 열림 | 입력 상태로 남는다. 키보드가 내려가면 닫히지만 초점이 지도에 있어 옮기지 않는다 | - | - | 좁은 화면이라 늘 지도로 초점을 옮긴다 | 지도 |
| 그 지도를 닫음 | - | - | - | 명령으로 열었으면 입력란, 없으면 `입력`. `메뉴`로 열었는데 `메뉴`가 없으면 같은 곳 | 입력란이나 `입력` |
| 소켓이 끊김 | 입력 상태로 남고 글도 남는다. 입력란, `입력`, `닫기`, 고른 말은 미연결이어도 쓴다 | - | - | 열린 지도를 닫고 초점을 위 행처럼 돌려준다 | 그대로 |
| 다시 진입 | `GameScreen`이 새로 만들어져 버튼 상태이고 글이 빈다 (지금도 빈다) | - | - | - | - |
| 글쓰기 칸이 열림 | 같은 렌더에서 버튼 상태. 칸이 `autoFocus`로 먼저 가져가 `isLost`가 아니다 | - | 막힌다 | 지도를 닫는다 | 글쓰기 칸 |

### D5. 보이는 높이의 계약

`useVisibleViewport.ts`에 순수 함수와 훅을 둔다.

```ts
export interface VisibleSize { readonly width: number; readonly height: number }
interface VisibleViewport {
  /** `.app`을 맞출 자리. 맞출 것이 없으면 null이다. */
  readonly fit: { readonly top: number; readonly height: number } | null
  /** 확대하지 않은 화면에서 보이는 크기. 확대 중이거나 visualViewport가 없으면 null이다. (Story 4에서 더한다) */
  readonly size: VisibleSize | null
}
export function visibleViewportOf(
  viewport: Pick<VisualViewport, 'width' | 'height' | 'offsetTop' | 'scale'> | null,
  layoutHeight: number,
  inTextField: boolean,
): VisibleViewport
```

- 훅은 `useState`로 마지막 값을 들고 `visualViewport`의 `resize`와 `scroll`에서 다시 잰다. 내용이 같으면 앞의 객체를 돌려줘 그리지 않는다.
- `fit`: `layoutHeight - height >= 120`, `inTextField`, `|scale - 1| <= 0.01`을 모두 만족할 때만 있다. `resizes-content`가 듣는 브라우저는 `innerHeight`도 줄어 차이가 없으므로 null이다. iOS 26에서 키보드가 내려간 뒤 `offsetTop`이 남아도 높이의 차이가 없어 null이다.
- 초점이 바뀐 것만으로는 다시 재지 않는다. 누르는 도중에 높이가 바뀌지 않게 한다. 키보드가 실제로 내려가면 `resize`가 온다.
- `size.height`는 `visualViewport.height` 그대로다. `innerHeight`와 견준 값이 아니므로 레이아웃이 줄어드는 브라우저와 아닌 브라우저에서 모두 키보드만큼 줄고 는다. `size.width`는 `Math.round(width * scale)`이라 0.01 이내의 확대로 바뀌지 않는다.

### D6. 키보드가 내려간 판정

입력 상태는 `{ lowest: VisibleSize | null }`이고 버튼 상태는 null이다. 순수 함수 `settleTyping`이 렌더 중에 다음 값을 정하고, 바뀔 것이 없으면 받은 객체를 돌려준다.

| 조건 (위에서부터) | 결과 |
|---|---|
| 이미 null | null |
| 터치 배치가 아니거나 글쓰기 칸이 열림 | null |
| `size`가 null (확대 중, 지원하지 않음) | 그대로 |
| `lowest`가 null이거나 폭이 다름 (회전) | `lowest = size` |
| `size.height < lowest.height` | `lowest = size` |
| `size.height - lowest.height >= 120` | null |
| 그 밖 | 그대로 |

### D7. 누를 때 초점을 지키는 버튼

| 버튼 | `mousedown`을 막나 | 누른 뒤의 초점 |
|---|---|---|
| 입력 상태의 `보내기`, 이야기 버튼 | 막는다 | 입력란에 그대로. 키보드로 눌렀으면 입력란 |
| 주문을 거는 추천 | 막는다 (지금과 같다) | 그대로 |
| `입력` | 안 막는다 | 입력란 |
| `닫기`, 고른 말, 이름과 고쳐 쓴 글 | 안 막는다 | `focusLine()` |
| 버튼 상태의 동작, 말, 잡담, 서랍의 주문 | 안 막는다 | 손가락이면 옮기지 않고, 키보드면 `focusLine()` (지금 규칙) |
| 마우스로 쓰는 화면의 `보내기` | 안 막는다 (지금과 같다) | 지금과 같다 |

### D8. 추천 줄의 배치

추천 줄을 감싸지 않는다. `입력`은 `.content`에서 추천 줄 바로 다음 형제로 둔다. 글쓰기 칸이 열리면 `입력`이 없으므로 추천 줄 다음이 그대로 `section`이고, `:has(+ section)` 규칙 두 개를 고치지 않는다.

- `입력` 앞의 추천 줄은 `flex: 1 1 0`, `입력`은 `flex: none`이다. 출구 줄이 한 줄을 다 쓰므로 추천 줄과 `입력`은 다음 줄에 함께 온다.
- 높이 600px 이하에서는 출구 줄, 추천 줄, `입력`이 한 줄을 나눈다. 출구 줄의 기본 폭이 `메뉴`를 포함하므로 지금 규칙이 그대로 맞는다.
- 추천 줄의 최소 폭은 `calc(2em + 42px)`다. 320px 폭의 `더 크게`에서도 `도망`(58px)이 끝의 흐린 24px 밖에 있다.

### D9. 고른 말과 막 온 버튼

- `drawnKeys`에서 `도망` 바로 뒤에 키를 넣는다. 글이 바뀌어 나타나거나 사라지면 `useArrivals`가 지금처럼 새로 그린 줄로 보아 아무것도 막지 않는다. 글이 그대로인데 나타나는 때(한 줄 대화가 끝남, 터치 배치로 바뀜)에는 뒤의 버튼이 막 온 것이 된다.
- 스크롤을 되돌리는 `content`에도 넣는다. 고른 말은 줄의 맨 앞이라 되돌려야 보인다.
- 이어 누른 두 번째 click이 이 버튼에 떨어져 방금 고른 것을 지우지 않게 `isRepeatedClick`을 가린다.
- 입력 상태에서는 추천 줄이 없으므로, 돌아오면 처음 그린 줄이다.

### 공통 검증

각 Story의 완료 기준에서 "공통 검증"은 저장소 루트에서 실행한 아래 명령이 모두 0으로 끝나는 것이다.

```bash
pnpm --filter client build
pnpm --filter client type-check
pnpm --filter client lint
pnpm --filter client test
pnpm knip
pnpm deps:check
```

e2e는 가짜 서버를 쓰는 스펙만 로컬에서 돌린다. `layout.spec.ts`와 `resetStack`을 쓰는 스펙은 CI에서 본다. 새 테스트는 구현하기 전에 실패하는 것을 먼저 본다.

## Story List

### [x] Story 1: 보이는 높이에 게임 화면 맞추기
- **Type**: tdd
- **Goal**: 레이아웃을 줄이지 않는 브라우저에서도 키보드가 열린 동안 머리글과 입력줄이 보이는 화면 안에 있다.
- **Tasks**:
  - [x] T1.1 — 보이는 높이를 계산하는 순수 함수를 테스트부터 작성
    - 새 파일: `useVisibleViewport.ts`, `useVisibleViewport.test.tsx`. D5의 `fit`만 만든다. `size`는 Story 4에서 더한다
    - 경우: 차이 119px과 120px, 글자 칸에 초점 없음, `scale` 1.01과 1.02, `innerHeight`가 함께 줄어듦, 높이는 돌아왔는데 `offsetTop`이 남음, `visualViewport` 없음
    - 글자를 칠 수 있는 요소는 `textarea`와, 체크박스와 라디오가 아닌 `input`이다
  - [x] T1.2 — visualViewport를 구독하는 훅과 가짜 visualViewport 도구 작성
    - 새 파일: `src/test/visualViewport.testutil.ts`. `EventTarget`을 이어받은 가짜를 `vi.stubGlobal`로 넣고, 값을 바꾼 뒤 `act` 안에서 `resize`나 `scroll`을 보낸다. `innerHeight`도 정한다
    - 사라질 때 구독을 끝내고, 값이 같으면 다시 그리지 않는다
  - [x] T1.3 — App의 높이와 위쪽 자리를 보이는 높이에 맞추기
    - `src/App.tsx`: `fit`이 있을 때만 `.app`에 `height`와 `top`을 인라인으로 준다
    - `src/App.module.css`: `position: relative`는 맞추는 동안만 붙는 클래스에 둔다. `transform`은 쓰지 않는다
    - 새 테스트 `src/App.visibleHeight.test.tsx`: 게임 화면과 만들기 화면(이름 칸)에서 각각 맞추고 되돌린다
  - [x] T1.4 — 보이는 높이만 줄어든 화면의 e2e 작성
    - 새 파일: `packages/client/e2e/phoneKeyboard.spec.ts`. `hasTouch: true`, `serveGame`을 쓴다
    - `addInitScript`로 가짜 `visualViewport`를 넣고, 390×844에서 입력란에 초점을 준 뒤 높이 450, `offsetTop` 120으로 바꿔 `resize`를 보낸다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/useVisibleViewport.test.tsx src/App.visibleHeight.test.tsx`가 통과하고, T1.1의 경우가 모두 테스트로 있다
  - [x] 같은 값으로 `resize`가 와도 다시 그리지 않는 것을 렌더 횟수로 보는 테스트가 통과한다
  - [x] `pnpm --filter client e2e phoneKeyboard.spec.ts`가 통과한다. 머리글의 체력과 도력, 입력줄의 상자가 모두 위 120px과 아래 570px 사이에 있고, 높이를 되돌리면 `.app`이 화면 전체로 돌아온다
  - [x] 공통 검증이 통과한다
- **Done**: 6564461ae6f6d5e43b1bd9add5eb2d9bdaed6e94
- **Commit**: `feat(client): 화면 키보드가 열리면 게임 화면을 보이는 높이에 맞춘다`

### [x] Story 2: 입력줄 여닫기
- **Type**: tdd
- **Goal**: 터치 배치에서 입력줄이 평소에 없고, `입력`으로 열고 `닫기`나 빈 줄의 Esc로 닫는다.
- **Tasks**:
  - [x] T2.1 — 가짜 화면 도구가 pointer: coarse를 다루게 확장
    - `src/test/viewport.testutil.ts`: `stubViewport(width, { coarse = false } = {})`와 `setCoarse(coarse)`. 질의를 ` and `로 나눠 `(max-width: Npx)`와 `(pointer: coarse)`를 알고, 그 밖은 지금처럼 던진다
    - 지금 호출은 고치지 않는다. 모두 터치가 아닌 화면으로 남는다
  - [x] T2.2 — 터치 배치 훅을 만들고 GameScreen과 InputArea로 넘기기
    - `useNarrowViewport.ts`: 질의마다 구독과 값을 만드는 내부 함수로 나누고 `useTouchLayout`을 더한다. 질의는 `(max-width: 1080px) and (pointer: coarse)`이고 `matchMedia`가 없으면 거짓이다
    - `App.tsx`에서 `narrow` 옆에 부르고 필수 prop `touch`로 넘긴다. `GameScreen.commands.test.tsx`와 `GameScreen.olderChat.test.tsx`에 `touch={false}`를 더한다
  - [x] T2.3 — 입력 상태와 초점 요청을 맡는 useTypingMode 작성
    - 새 파일 `useTypingMode.ts`. 돌려주는 것: `typing`, `focusRequest`, `focusLine`, `open`, `close`, `openButtonRef`. 이 Story에서 입력 상태는 참과 거짓이다
    - D3대로 `open`은 `flushSync` 두 번, `close`는 상태를 바꾸고 `entryRequest`를 올린다. 터치 배치가 아니거나 글쓰기 칸이 열리면 렌더 중에 버튼 상태로 맞춘다
    - `useInputLine`의 `focusRequest`와 `focusInput`을 이 훅으로 옮기고, `useFocusAfterCompose`와 `linePresses`는 `focusLine`을 받는다
  - [x] T2.4 — CommandInput에 닫기 버튼과 빈 줄의 Esc 추가
    - 선택 prop `onClose`. 있으면 `보내기` 뒤에 `닫기`를 그리고, `보내기`의 `mousedown`을 막고, 빈 줄의 Esc에서 부른다. 없으면 지금과 같다
    - 조합 중의 Esc와 누르고 있어 거듭 난 Esc(`event.repeat`)로는 닫지 않는다. 글을 지운 Esc를 계속 눌러도 닫히지 않는다
    - `닫기`와 `입력`은 `isRepeatedClick`과 `preventHeldEnter`로 이어 누른 것을 가린다
  - [x] T2.5 — 이야기 추천에 표시를 달고 입력 상태에서 그 버튼만 보이기
    - `src/commandLine/suggestions.ts`: `run`에 선택 필드 `tell?: true`를 더하고 `<이름>에게 이야기`에만 단다. 다른 추천에는 키를 만들지 않는다(테스트가 `toStrictEqual`이다). 이야기 추천을 찾는 함수를 여기에 둔다
    - `suggestions.test.ts`와 `suggestions.spells.test.ts`의 이야기 기대값에 `tell: true`를 더한다
    - 새 파일 `TellButton.tsx`. 입력란 바로 위에 두고 `runFromBar`로 보낸다. `mousedown`을 막고 미연결이면 못 쓴다
  - [x] T2.6 — InputArea를 상태에 맞게 그리고 입력 버튼을 추천 줄 밖에 배치
    - D2의 조건을 따르되, 고른 말은 Story 3, 한 줄 대화는 Story 5에서 한다. 이 Story에서는 `입력`을 글쓰기 칸이 열렸을 때만 감춰, 한 줄 대화에도 `입력`으로 답할 수 있게 한다
    - `InputArea.module.css`: D8. `입력`은 `id="open-line"`, 높이와 폭 44px 이상, 좌우 여백 8px
    - `CommandInput.module.css`: `닫기`가 있을 때 상자의 간격은 6px, 두 버튼의 좌우 여백은 8px, `닫기`의 폭과 높이는 44px 이상
  - [x] T2.7 — 여닫기의 App 테스트와 배치의 e2e 작성
    - 새 파일 `src/App.phoneKeyboard.test.tsx`. `phoneKeyboard.spec.ts`에 더하고, Story 1의 e2e는 `입력`을 먼저 누르게 고친다
- **Completion Criteria**:
  - [x] `useNarrowViewport.test.tsx`에 `useTouchLayout`의 경우(390 손가락, 390 마우스, 1080 손가락, 1081 손가락, `matchMedia` 없음)가 있고 통과한다
  - [x] `App.phoneKeyboard.test.tsx`가 통과한다: 처음에 `명령` 입력란이 없고 `입력`이 있음, `입력`을 누른 직후 입력란에 초점과 글 끝의 커서, 그동안 `이동`과 `이어 쓸 말` 묶음이 없음, `닫기`와 빈 줄의 Esc로 돌아오면 초점이 `입력`에 있고 글이 남음, 글이 있을 때의 Esc는 글만 지움, 조합 중이거나 거듭 난 Esc는 닫지 않음, 미연결이어도 `입력`이 눌림
  - [x] 같은 파일에서 통과한다: `보내기`를 눌러도 입력 상태와 입력란의 초점이 남음, `타이 안녕`에서 `타이에게 이야기`만 보이고 누르면 이야기 프레임이 나가며 글이 비고 초점이 남음, 이름 버튼과 로그의 표를 눌러도 입력란이 생기지 않고 초점이 `입력`에 있음, 연 서랍이 닫은 뒤 다시 보임
  - [x] 같은 파일에서 통과한다: 글쓰기 칸이 열리면 버튼 상태가 되고 `입력`이 없음, `setCoarse(false)`와 넓은 폭에서 입력란이 바로 있음, 폭 390이고 터치가 아니면 `입력`이 없음
  - [x] 새 e2e가 통과한다: 390×664, 320×568, 844×390의 `보통`과 `더 크게`에서 `도망`, `메뉴`, `입력`이 함께 화면 안에 있고 `expectPressable`을 지나며 44px 이상이고, `도망`이 추천 줄 끝의 흐린 24px 밖에 있음. 320px의 `더 크게`에서 입력란의 폭이 80px 이상이고 `닫기`가 44px 이상임. 390×664에서 `hasTouch`를 끈 화면보다 로그가 50px 이상 높음
  - [x] `pnpm --filter client e2e phoneKeyboard.spec.ts gameMenu.spec.ts suggestionBar.spec.ts spellDrawer.spec.ts composeBox.spec.ts tightScreens.spec.ts connectionPlug.spec.ts regionMapPhone.spec.ts overflowFade.spec.ts`가 통과한다
  - [x] 공통 검증이 통과한다
- **Done**: 752a4a3bdee4905f8723a8f5d890c6fc5ed5060e
- **Commit**: `feat(client): 터치 화면에서 입력줄을 감추고 입력 버튼으로 연다`
  ```
  폭 1080px 이하이고 주된 입력이 터치인 화면만 바뀐다.
  입력하는 동안 출구 줄과 추천 줄을 감추고 이야기 버튼만 남긴다.
  ```

### [x] Story 3: 고른 말 버튼
- **Type**: tdd
- **Goal**: 버튼 상태에서 무엇을 골랐는지 추천 줄에 보이고, 눌러 물린다.
- **Tasks**:
  - [x] T3.1 — 고른 말 버튼 컴포넌트 작성
    - 새 파일 `PickedWordButton.tsx`, `PickedWordButton.module.css`. 보이는 글은 공백을 뗀 글과 `✕`, 접근성 이름은 `<글> 지우기`
    - 폭은 44px 이상 10em 이하이고 글만 `…`로 줄여 `✕`는 남긴다. 바탕 `--color-selected`, 글자 `--color-text-heading`
    - 미연결이어도 쓸 수 있고, 이어 누른 click은 세지 않는다
  - [x] T3.2 — SuggestionBar의 도망 뒤에 두고 그린 차례에 넣기
    - 선택 prop `picked`(글과 누를 때 부를 것). 기본은 null이라 지금 테스트와 마우스 화면은 그대로다
    - D9대로 `drawnKeys`와 `content`에 넣는다
  - [x] T3.3 — InputArea에서 고른 말을 넘기고 누르면 글과 상품 풀기
    - `changeLine(typedLine(''))` 뒤에 `focusLine()`
  - [x] T3.4 — 키보드를 열지 않는 한 판의 e2e 작성
    - 390×664, 손가락. 이동, 몬스터를 골라 공격, 사물을 골라 `주워`, `도망`을 차례로 두드린다
- **Completion Criteria**:
  - [x] `SuggestionBar.test.tsx`와 `SuggestionBar.arrival.test.tsx`에 더한 테스트가 통과한다: 자리가 `도망` 바로 뒤임, 이름이 `해적 지우기`임, 미연결이어도 눌림, 두 번째 click은 지우지 않음, 글이 그대로인데 고른 말이 나타나면 뒤의 주문 버튼을 바로 누른 것이 걸리지 않음, 글과 함께 나타나면 바로 걸림
  - [x] `App.phoneKeyboard.test.tsx`가 통과한다: 이름 버튼, 고쳐 쓴 글, 서랍의 주문, 품목 표, 설정 표의 도망수치마다 고른 말이 보이고 입력란이 생기지 않음, 누르면 글과 고른 상품이 풀리고 초점이 `입력`에 있음, 글을 쓰다 `닫기`를 누르면 그 글이 고른 말이고 맞는 추천이 보임, 공백뿐인 글에는 없음, 마우스로 쓰는 좁은 화면에는 없음
  - [x] `pnpm --filter client e2e phoneKeyboard.spec.ts suggestionBar.spec.ts overflowFade.spec.ts`가 통과한다. 한 판의 e2e는 `world:move`, `combat:attack`, `item:get`, `combat:flee` 프레임을 차례로 보고, 단계마다 `명령` 입력란이 0개인지 본다. 긴 이름의 고른 말이 10em을 넘지 않는지도 본다
  - [x] 공통 검증이 통과한다
- **Done**: 5773a1e29b4073ae26ddca38304bfbeaf90037c2
- **Commit**: `feat(client): 고른 말을 추천 줄에 보이고 눌러서 지운다`

### [x] Story 4: 키보드가 내려가면 버튼으로 돌아가기
- **Type**: tdd
- **Goal**: 화면 키보드를 내리면 `닫기`를 누르지 않아도 출구 줄과 추천 줄이 돌아온다.
- **Tasks**:
  - [x] T4.1 — 보이는 크기를 useVisibleViewport에 더하기
    - D5의 `size`. `App` → `GameScreen` → `InputArea`로 필수 prop `visibleSize`를 넘기고, `GameScreen`을 직접 그리는 테스트 둘에는 null을 준다
  - [x] T4.2 — 키보드가 내려간 것을 판정하는 settleTyping을 테스트부터 작성
    - `useTypingMode.ts`와 `useTypingMode.test.ts`. D6의 표를 한 행씩 테스트한다. 입력 상태를 참과 거짓에서 `{ lowest }`와 null로 바꾼다
  - [x] T4.3 — 저절로 닫힌 뒤의 초점 옮기기
    - 입력 상태가 끝난 커밋의 layout effect에서, 터치 배치이고 글쓰기 칸이 없고 `isLost(document.activeElement)`이면 버튼 자리로 옮긴다
  - [x] T4.4 — 두 종류의 브라우저를 흉내 낸 e2e 작성
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/useTypingMode.test.ts src/components/useVisibleViewport.test.tsx`가 통과하고, 119px과 120px, 회전 뒤 다시 재기, 확대 중에는 재지 않기가 테스트로 있다
  - [x] `App.phoneKeyboard.test.tsx`가 통과한다: 입력란에 초점이 있는 채 높이가 돌아오면 버튼 상태이고 초점이 `입력`에 있음, 초점이 로그에 있었으면 로그에 남음, 초점만 입력란을 벗어나면 닫히지 않음, 다시 `입력`을 누르면 새로 재어 바로 닫히지 않음, 글이 남음
  - [x] `pnpm --filter client e2e phoneKeyboard.spec.ts`가 통과한다: `입력`을 누르고 390×664 → 390×450 → 390×664로 바꾸면 버튼 상태로 돌아옴, 레이아웃은 그대로이고 가짜 `visualViewport`만 줄었다가 돌아와도 같음
  - [x] 공통 검증이 통과한다
- **Done**: ca5a2dd2d71d28804711331d0a7de447e658c885
- **Commit**: `feat(client): 화면 키보드가 내려가면 출구와 추천 버튼을 되돌린다`

### [x] Story 5: 한 줄 대화와 글쓰기 칸
- **Type**: tdd
- **Goal**: 한 줄 대화에서는 버튼 상태에서도 답할 입력줄이 보이고, 글쓰기 칸을 닫으면 초점이 `입력`으로 간다.
- **Tasks**:
  - [x] T5.1 — 한 줄 대화 중에 입력줄을 보이고 입력란의 초점으로 입력 상태 열기
    - D2대로 `입력`의 조건을 `!composing`으로 바꾸고 `LineEntry`를 `composing`에서도 그린다
    - `CommandInput`에 입력란의 초점을 알리는 선택 prop을 더한다. 터치 배치에서만 넘기고, 이미 입력 상태면 아무 일도 하지 않는다
  - [x] T5.2 — 대화 중에 닫으면 초점을 메뉴로 옮기기
    - 버튼 자리의 두 번째 후보로 `menuRef`를 쓴다
    - Story 4의 effect에 초점이 남은 입력줄 안에 있는 경우를 더한다. Android의 뒤로 가기로 닫히면 입력란이 초점을 가진 채 남는다
  - [x] T5.3 — 터치 배치에서 글쓰기 칸을 닫은 뒤의 초점을 입력 버튼에 두기
    - `useFocusAfterCompose`의 손가락 예외를 터치 배치에서는 쓰지 않는다. 마우스로 쓰는 좁은 화면은 그대로다
- **Completion Criteria**:
  - [x] `App.phoneKeyboard.test.tsx`가 통과한다: 대화가 열리면 입력란, 물음, 출구 줄이 함께 보이고 `입력`은 없으며 초점이 옮겨지지 않음, 입력란에 초점을 주면 같은 DOM 요소가 초점을 지닌 채 출구 줄이 사라지고 `닫기`가 나옴, `닫기`를 누르거나 키보드가 내려가면 초점이 `메뉴`에 있고 버튼 상태로 남음
  - [x] 같은 파일에서 통과한다: 버튼 상태에서 대화가 끝나면 입력줄이 사라지고 `입력`이 나옴, 입력 상태에서 끝나면 입력 상태로 남음, 대화 중에는 고른 말이 없음
  - [x] 같은 파일에서 통과한다: 터치 배치에서 `그만두기`를 손가락과 키보드로 누른 때와 연결이 끊겨 칸이 닫힌 때 모두 초점이 `입력`에 있음, 칸이 닫히며 한 줄 대화가 열리면 `메뉴`에 있음
  - [x] 고치지 않은 `App.composeBox.test.tsx`가 통과한다
  - [x] `pnpm --filter client e2e phoneKeyboard.spec.ts composeBox.spec.ts tightScreens.spec.ts`가 통과한다. 새 e2e는 대화 중 390×664에서 입력란을 두드렸을 때 `닫기`가 화면 안에 있는지 본다
  - [x] 공통 검증이 통과한다
- **Done**: 77efca6d1b9d93cdce2a8cf8d306cdcd006995cb
- **Commit**: `feat(client): 터치 화면의 한 줄 대화에 입력줄을 보인다`
  ```
  글쓰기 칸을 닫은 뒤의 초점은 입력 버튼에 둔다.
  ```

### [x] Story 6: 지도, 폭, 사라지는 버튼의 초점
- **Type**: tdd
- **Goal**: 입력줄이나 `입력`이 사라지고 나타나도 초점이 문서 처음으로 돌아가지 않는다.
- **Tasks**:
  - [x] T6.1 — 명령으로 연 지도를 닫을 때 입력란이 없으면 입력 버튼에 초점 두기
    - `useRegionMap.ts`의 `commandInput`이 `command-input`을 먼저 찾고 없으면 `open-line`을 찾는다. id 두 개는 상수로 내보내 같이 쓴다
  - [x] T6.2 — 사라진 입력줄의 버튼과 고른 말의 초점 되찾기
    - `useTypingMode`에 `useLostFocus` 하나를 두고 입력란의 `form`, `입력`, 고른 말, 이야기 버튼에 건다
    - 되찾을 때 `isLost`가 아니거나 글쓰기 칸이 열려 있으면 두고, 터치 배치가 아니거나 입력 상태면 입력란, 아니면 버튼 자리에 준다
    - 이번 커밋과 앞 커밋이 모두 터치 배치가 아니면 아무것도 하지 않는다. 마우스로 쓰는 화면의 초점은 바뀌지 않는다
  - [x] T6.3 — 터치 배치로 바뀔 때 남은 입력란의 초점 옮기기
    - 한 줄 대화 중에는 입력란이 사라지지 않으므로, 터치 배치가 된 커밋에서 초점이 입력줄 안에 있으면 `메뉴`로 옮긴다
  - [x] T6.4 — D4의 표를 App 테스트로 옮기기
    - 새 파일 `src/App.phoneKeyboardFocus.test.tsx`
- **Completion Criteria**:
  - [x] `App.phoneKeyboardFocus.test.tsx`가 통과한다: 입력란, `닫기`, `입력`, 고른 말에 각각 초점을 둔 채 1440으로 넓히면 입력란에 있고 글이 남음, 폭 390에서 `setCoarse(false)`로 바꿔도 같음, 1440의 입력란에서 390 손가락으로 바꾸면 `입력`에 있고 한 줄 대화 중이면 `메뉴`에 있음, `메뉴`와 `지도`의 짝은 그대로임
  - [x] 같은 파일에서 통과한다: 명령으로 연 지도를 닫으면 버튼 상태에서는 `입력`, 입력 상태에서는 입력란에 초점이 있음, 지도가 열린 채 키보드가 내려가도 초점이 지도에 있음, 지도가 열린 채 소켓이 끊기면 초점이 `입력`이나 입력란에 있음
  - [x] 같은 파일에서 통과한다: 입력 상태에서 소켓이 끊겨도 입력 상태, 글, 초점이 남음, 입력 상태에서 글쓰기 칸이 열리면 초점이 칸에 있음, 이야기 버튼을 키보드로 누르면 입력란에 있음, `입력`에 초점을 둔 채 한 줄 대화가 열리면 `메뉴`에 있음, 이름 버튼을 키보드로 누르면 `입력`에 있음
  - [x] 고치지 않은 `App.narrowFocus.test.tsx`, `App.mapPhone.test.tsx`, `App.map.test.tsx`, `App.gameMenu.test.tsx`, `App.settingsPanel.test.tsx`가 통과한다
  - [x] `pnpm --filter client e2e phoneKeyboard.spec.ts regionMapPhone.spec.ts regionMap.spec.ts gameMenu.spec.ts`가 통과한다. 새 e2e는 손가락 화면에서 `지도`를 쳐서 열고 닫은 뒤의 초점을 본다
  - [x] `wc -l packages/client/src/components/InputArea.tsx`의 값이 800 이하다
  - [x] 공통 검증이 통과한다
- **Done**: 91c1488b7a9107885bd741e24963dcb2ba6056e2
- **Commit**: `fix(client): 입력줄이 사라지거나 돌아와도 초점을 잃지 않게 한다`

### [ ] Story 7: DESIGN.md 갱신과 전체 확인
- **Type**: config
- **Goal**: 디자인 문서가 터치 배치의 모양과 동작을 적고, 바뀐 화면 전체를 한 번 더 확인한다.
- **Tasks**:
  - [ ] T7.1 — DESIGN.md의 추천 버튼과 주문 서랍에 터치 배치 적기
    - 고른 말의 모양과 자리, 줄 끝의 `입력`, 입력 중에는 이야기 버튼만 남는 것, 입력 중에는 서랍을 감추고 닫으면 돌아오는 것
  - [ ] T7.2 — DESIGN.md의 모바일과 동작에 여닫기와 보이는 높이 적기
    - 터치 배치의 조건, 두 상태가 보이는 것, 여닫는 때, 보이는 높이에 맞추는 것, 한 줄 대화, 버튼의 크기, 지도를 닫을 때와 Esc의 동작
    - 마우스로 쓰는 좁은 화면은 입력줄이 늘 있다고 적는다
  - [ ] T7.3 — 가짜 서버를 쓰는 e2e를 모두 돌리고 로그의 높이 재기
    - 390×664, `보통`의 로그 높이를 `hasTouch`를 켠 화면과 끈 화면에서 재어 PR에 적을 수 있게 보고한다. 끈 화면의 배치는 고치기 전과 같다
- **Completion Criteria**:
  - [ ] `git diff --name-only HEAD`에서 `docs/topics/` 아래를 뺀 파일이 `DESIGN.md` 하나다
  - [ ] `DESIGN.md`의 "추천 버튼", "주문 서랍", "모바일", "동작"에 T7.1과 T7.2의 항목이 모두 있다
  - [ ] 아래 명령이 통과한다
    ```bash
    pnpm --filter client e2e phoneKeyboard.spec.ts textSize.spec.ts tellSound.spec.ts \
      suggestionBar.spec.ts spellDrawer.spec.ts sessionGate.spec.ts regionMapPhone.spec.ts \
      regionMap.spec.ts overflowFade.spec.ts gameMenu.spec.ts exitMap.spec.ts \
      errorOverlay.spec.ts composeBox.spec.ts unseenTells.spec.ts healthBar.spec.ts \
      firstTimeTips.spec.ts tightScreens.spec.ts connectionPlug.spec.ts newLines.spec.ts \
      classButtons.spec.ts characterSelect.spec.ts characterCreate.spec.ts \
      peopleTables.spec.ts sayLabel.spec.ts firstSteps.spec.ts chatLine.spec.ts
    ```
  - [ ] 로그의 높이 두 값이 Story 보고에 있고 차이가 50px 이상이다
  - [ ] 공통 검증이 통과한다
- **Commit**: `docs(client): 터치 화면의 입력줄 여닫기를 디자인 문서에 적는다`

## Risks and Mitigations

- **`hasTouch`를 켠 지금 테스트**: `connectionPlug.spec.ts`의 손가락 테스트는 머리글과 로그만, `regionMapPhone.spec.ts`의 손가락 테스트는 `메뉴`와 지도만 쓴다. 입력란을 쓰지 않아 고칠 것이 없을 것으로 본다. Story 2에서 두 파일을 돌려 확인하고, 실패하면 새 배치에 맞춘다.
- **실기기에서만 아는 것**: iOS가 `입력` 한 번에 키보드를 띄우는지, 키보드가 뜬 동안 `innerHeight`가 그대로인지, 120px이 맞는지는 e2e로 알 수 없다. `innerHeight`가 함께 줄면 `fit`이 없어 지금과 같은 화면이 되고, 판정이 틀려도 `닫기`로 돌아온다. 이슈의 "확인"에 남긴다.
- **스크롤 이벤트마다 다시 그림**: `visualViewport`의 `scroll`은 자주 온다. 내용이 같으면 앞의 객체를 돌려주고, 확대 중에는 두 값이 모두 null이라 바뀌지 않는다.
- **두 미디어 질의의 차례**: 폭 1080px을 넘나들면 `narrow`와 `touch`의 구독이 따로 알린다. 두 훅을 모두 `App`에서 불러 첫 알림의 렌더에서 둘 다 새 값을 읽게 한다.
