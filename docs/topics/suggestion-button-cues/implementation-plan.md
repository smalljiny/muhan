# Implementation Plan: suggestion-button-cues

## Overview

터치 배치의 추천 줄에서 채우기만 하는 버튼의 끝에 `›`를 붙이고, 보이지 않는 이름이 더 있으면 `더 보기`(빈 입력줄)나 안내(이름을 치는 중)로 알린다. `더 보기`는 방 패널을 열고, 이어 두드린 손가락이 패널의 버튼을 누르지 않게 700ms 동안 막는다. `packages/client`와 문서만 바꾸고 서버와 프로토콜은 그대로 둔다. 막는 장치(Story 3)를 여는 버튼(Story 4)보다 먼저 넣어, 어느 커밋에서도 `더 보기`의 둘째 탭이 패널의 `공격`에 떨어지지 않게 한다.

## Spec Reference
> Based on: `docs/topics/suggestion-button-cues/spec.md`

| 목표 | Story |
|---|---|
| G1 `›` 표시 | 1, 5 |
| G2 `더 보기` | 2(규칙), 4, 5 |
| G3 안내 | 2 |
| G4 연 패널의 누름 | 3, 4, 5 |
| G5 다른 배치와 접근 이름은 그대로 | 1, 2, 4 |
| 문서(스펙 3.7) | 6 |

모든 Story에 걸리는 것:

- 새 테스트는 고치기 전 코드에서 실패하는 것을 먼저 확인한다. "그대로다"를 보는 회귀 테스트는 처음부터 통과하므로 예외다.
- *전체 검증*은 저장소 루트에서 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`을 차례로 실행하는 것이다. 여섯 모두 종료 코드 0이어야 한다.
- knip은 테스트에서만 쓰는 export를 잡지 않는다. `knip.json`에 production 모드가 없어 vitest의 테스트 파일도 진입점이다(선례: `useTypingMode.ts`의 `settleTyping`은 밖에서 테스트만 쓴다). 그래도 새 export는 모두 쓰는 코드와 같은 Story에 넣는다.
- `no-circular` 규칙이 있으므로 새 파일은 `SuggestionBar.tsx`와 `InputArea.tsx`에서 아무것도 가져오지 않는다. 필요한 타입은 새 파일에 구조로 적는다(선례: `FightButtons.tsx`의 `FightPressGuard`).

## Story List

### [x] Story 1: 채우는 버튼의 `›` 표시
- **Type**: tdd
- **Goal**: 터치 배치의 추천 줄에서 종류가 `fill`인 버튼의 끝에만 `›`를 보인다.
- **Tasks**:
  - [x] T1.1 — 표시의 유무와 접근 이름을 보는 실패하는 테스트를 쓴다
    - 새 파일 `src/components/SuggestionBar.marks.test.tsx`: 표시를 켜면 `fill`에만 `aria-hidden="true"`인 `›`가 있다. `run`, `cast`, 싸움 버튼, 고른 말, `도망`, `숨어`, `수련`, `잠력격발`에는 없다. 접근 이름은 `›` 없이 그대로다. 속성을 주지 않으면 표시가 없다
    - `src/components/useOverflowFade.test.tsx`: 표시만 켜고 꺼도 흐림을 다시 정하고 스크롤은 그대로다. ResizeObserver의 알림 없이도 판정하는지 본다
    - 새 파일 `src/App.suggestionCues.test.tsx`: 터치 배치에는 이름과 고쳐 쓴 글에 표시가 있고, 마우스로 쓰는 좁은 창과 넓은 화면에는 없다. `viewport.setCoarse(false)`로 배치만 바꾸면 사라진다
  - [x] T1.2 — 표시를 그리는 `NextMark` 컴포넌트를 만든다
    - 새 파일 `src/components/NextMark.tsx`: `<span aria-hidden="true">›</span>`
    - `SuggestionBar.module.css`에 색 `var(--color-text-muted)`, 앞 여백 4px인 클래스를 더한다. 글자 크기와 줄 높이는 버튼의 것을 물려받는다. `.button`과 `.name`은 고치지 않는다
  - [x] T1.3 — `SuggestionBar`에 선택 속성을 더하고 `InputArea`가 `touch`를 넘기게 한다
    - 이름은 `marksNext?: boolean`, 기본값은 `false`다
    - `keyOf`, `drawnKeys`, `content`에는 넣지 않는다. `useOverflowFade`에 주는 글에만 넣는다(`JSON.stringify([content, line, fightLabels, marksNext])`). 배치가 바뀐 때에 흐림만 다시 정하고 스크롤은 둔다
  - [x] T1.4 — 버튼의 `textContent`를 견주는 기존 테스트의 기대값을 고친다
    - `src/App.phoneKeyboard.test.tsx`의 `blank`: `들쥐`, `타이`, `단검` → `들쥐›`, `타이›`, `단검›`
    - `src/App.fightButtons.test.tsx`의 모르는 명령 테스트: 셋째 이름(고쳐 쓴 글)만 `들쥐 공격›`
    - `src/App.fleeButton.test.tsx`의 모르는 명령 테스트: 둘째 이름(고쳐 쓴 글)만 `들쥐 공격›` (구현 중에 찾은 곳)
    - 그 밖의 곳은 고치지 않는다. 터치 배치가 아니거나, 앞뒤를 서로 견주거나, `fill`이 아닌 버튼만 본다. 소스에는 추천 버튼을 글로 찾는 곳이 없다. e2e 가운데 `fightButtons.spec.ts`의 `drum`은 `봐`와 `공격`만 읽고, `suggestionBar.spec.ts`와 `overflowFade.spec.ts`는 마우스 배치다. `getByRole`의 이름에는 `aria-hidden`이 들지 않는다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/SuggestionBar.marks.test.tsx src/components/useOverflowFade.test.tsx src/App.suggestionCues.test.tsx`가 통과하고, T1.1의 새 동작 테스트가 구현 전에 실패한 것을 확인했다
  - [x] `src/App.phoneKeyboard.test.tsx`와 `src/App.fightButtons.test.tsx`가 통과하고, 기존 테스트에서 바뀐 기대값은 T1.4의 세 곳뿐이다
  - [x] 전체 검증이 통과한다
- **Done**: a638d5a4a9a82538bd8cc722403a207a96c3007b
- **Commit**: `feat(client): 터치 화면에서 채우기만 하는 추천 버튼에 표시를 붙인다`
  ```
  글자색만으로는 누르면 바로 나가는 버튼인지 알기 어렵다. 이름과 고쳐 쓴 글의
  끝에 `›`를 둔다. 접근 이름과 다른 배치의 모양은 그대로다.
  ```

### [x] Story 2: 이름이 더 있는지 정하는 규칙과 안내
- **Type**: tdd
- **Goal**: 잘린 이름이 있는지를 순수 함수로 정하고, 이름을 치는 중의 추천이 잘렸으면 터치 배치에서 안내한다.
- **Tasks**:
  - [x] T2.1 — 규칙의 실패하는 단위 테스트를 쓴다
    - 새 파일 `src/commandLine/suggestions.more.test.ts`. 함수 이름은 `moreFor`다
    - 빈 줄: 방의 대상이 셋이면 `null`, 넷이면 `room`. 넷이어도 이름과 부름말이 같은 것이 겹쳐 셋이면 `null`. 소지품만 많거나, 가려진 방이거나, 방이 `null`이면 `null`
    - 치는 중: 맞는 이름이 다섯이면 `null`, 여섯이면 `names`. 주문의 이름도 세고, `가`는 세지 않는다
    - 대상을 고른 뒤, `!`로 시작하는 글, 어디에도 맞지 않는 문장은 `null`
    - `suggestions.property.test.ts`에 성질을 더한다: `room`이면 `fill`이 정확히 셋, `names`면 정확히 다섯이고, 둘 다 `hint`가 `null`이다
  - [x] T2.2 — `suggestions.ts`에 `moreFor`를 더한다
    - 추천과 잘렸는지를 함께 정하는 내부 함수 하나를 두고, `suggestionsFor`와 `moreFor`가 저마다 필요한 쪽만 돌려준다. `nameButtons`가 버튼과 함께 상한을 넘었는지를 알린다. 갈래와 상한을 두 번 적지 않는다
    - `Suggestions`의 모양과 `suggestionsFor`의 결과는 바꾸지 않는다
  - [x] T2.3 — `useSuggestions`를 새 파일로 옮기고 안내를 붙인다
    - `InputArea.tsx`의 훅을 `src/components/useSuggestions.ts`로 옮기고 `touch`를 더 받는다
    - 글쓰기나 대화 중, 상품을 고른 동안, 모르는 명령을 보낸 뒤에는 `moreFor`를 부르지 않는다
    - `touch`이고 값이 `names`면 `hint`를 `더 있습니다. 이름을 더 써 주세요`로 바꾼 추천을 돌려준다. 그러면 지금의 규칙대로 안내가 버튼 뒤에 놓이고, `drawnKeys`, `content`, 흐림에도 저절로 든다
    - 해석: 스펙 3.6의 "선택 속성"은 안내에는 따로 두지 않고 이미 있는 `suggestions.hint`를 쓴다. 안내만 나타나거나 사라져도 줄의 스크롤이 처음으로 돌아간다. "추천이나 안내가 바뀌면 처음으로 돌린다"는 지금의 규칙과 같다
  - [x] T2.4 — `App.suggestionCues.test.tsx`에 안내의 테스트를 더한다
    - 터치 배치에서 `입력`으로 열어 이름을 치고 `닫기`를 누른다. 맞는 이름이 여섯이면 안내가 있고, 다섯이면 없다. 마우스로 쓰는 좁은 창과 넓은 화면에는 여섯이어도 없다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/suggestions.more.test.ts src/commandLine/suggestions.property.test.ts src/App.suggestionCues.test.tsx`가 통과하고, T2.1과 T2.4의 새 동작 테스트가 구현 전에 실패한 것을 확인했다
  - [x] `suggestions.test.ts`와 `suggestions.spells.test.ts`가 고치지 않은 채 통과한다(`suggestionsFor`의 결과는 그대로다)
  - [x] 전체 검증이 통과한다
- **Done**: 21b1f41b5e98a70003e85cdfe69795fceb782b91
- **Commit**: `feat(client): 맞는 이름이 더 있으면 더 써 달라고 안내한다`
  ```
  이름을 치는 중에는 버튼을 다섯까지만 보여, 잘린 이름이 있는지 알 수 없었다.
  잘렸는지는 추천을 정하는 갈래에서 함께 정해 둘이 어긋나지 않게 한다.
  ```

### [x] Story 3: 눌러 연 방 패널의 연타 막기
- **Type**: tdd
- **Goal**: 누른 시각을 받아 방 패널을 여는 길을 만들고, 그렇게 연 패널 안의 누름을 700ms 동안 버린다.
- **Tasks**:
  - [x] T3.1 — 여는 길과 막는 때의 실패하는 테스트를 쓴다
    - 새 파일 `src/components/usePanelSheet.test.tsx`: `usePanelSheet`와 `SidePanel`을 함께 쓰는 작은 화면을 그리고 `alignClocks`로 시각을 맞춘다. `SidePanel`은 `닫기`와 안에 넣은 버튼 하나를 갖는다
    - 누른 때부터 699ms의 누름은 `닫기`와 안의 버튼 모두 버리고 700ms에는 받는다. 막은 누름부터 다시 700ms를 잰다. 빈자리를 누른 것도 센다
    - `detail`이 0인 click(키보드와 보조 기술)과 Esc는 막지 않는다
    - 그냥 연 패널은 바로 눌린다. 눌러 연 뒤 700ms 안에 닫고 메뉴의 길로 다시 열어도 바로 눌린다. 다른 패널로 바꿔 열어도 같다
    - 눌러 연 뒤 700ms 안에 넓은 화면이 되면 늘 보이는 방 패널이 바로 눌린다
  - [x] T3.2 — `usePanelSheet`에 누른 시각을 받는 `openRoomAt`을 더한다
    - `useTapGuard`를 하나 두고 `openRoomAt(at)`은 막던 것을 풀고(`reset`) `note(at)`한 뒤 방 패널을 연다. `at`은 click의 `timeStamp`다
    - 메뉴가 쓰는 `open(panel)`은 `reset`한 뒤 연다. 막던 것을 푸는 때는 이것과, 700ms를 쉰 때다
    - `PanelSheet`에 `blocksPress: (at: number) => boolean`을 더한다. 그 패널이 지금 연 패널일 때만 가드에 묻는다(`openPanel === panel && blocks(at)`). 닫거나, 글쓰기 칸이 열리거나, 넓어지면 `openPanel`이 `null`이라 남은 시각이 쓰이지 않는다. `close`와 `dismiss`는 고치지 않는다
  - [x] T3.3 — `SidePanel`의 캡처 단계에서 막는 누름을 버린다
    - 패널의 맨 바깥 요소에 `onClickCapture`를 건다. `isPointerClick(event) && sheet.blocksPress(event.timeStamp)`이면 `stopPropagation`과 `preventDefault`를 부른다
    - `닫기`도 이 요소 안에 있어 함께 막힌다
    - 두 파일의 머리 주석에 규칙을 적는다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/usePanelSheet.test.tsx`가 통과하고, 막는 동작의 테스트가 구현 전에 실패한 것을 확인했다
  - [x] `src/App.narrow.test.tsx`, `src/App.narrowFocus.test.tsx`, `src/App.gameMenu.test.tsx`, `src/App.settingsPanel.test.tsx`가 고치지 않은 채 통과한다(`메뉴`로 연 패널은 그대로다)
  - [x] 전체 검증이 통과한다
- **Done**: dd93d4c7cac649d47b878f64ab67f15f50d0c887
- **Commit**: `feat(client): 눌러 연 방 패널에 이어 떨어진 누름을 버린다`
  ```
  패널은 누른 버튼의 자리를 덮는다. 휴대폰의 연속 탭은 탭마다 detail이 1이라
  둘째 탭이 패널의 버튼에 떨어진다. 누른 때를 받아 연 패널만 700ms 동안 막고,
  메뉴로 연 패널과 키보드 누름은 막지 않는다.
  ```

### [x] Story 4: `더 보기` 버튼
- **Type**: tdd
- **Goal**: 터치 배치에서 입력줄이 비었고 방의 대상이 셋보다 많으면 `더 보기 ›`를 두고, 누르면 방 패널을 연다.
- **Tasks**:
  - [x] T4.1 — 줄 안의 자리와 누름을 보는 실패하는 컴포넌트 테스트를 쓴다
    - 새 파일 `src/components/SuggestionBar.more.test.tsx`(`renderBar`, `tapAt`, `enterAt`, `scrollBar`를 쓴다)
    - 이름 뒤이고 `숨어` 앞에 있다. `›`가 있고 접근 이름은 `더 보기`다. 주지 않으면 없다. `disabled`여도 누를 수 있다
    - 누르면 누른 시각을 한 번 넘긴다. `detail`이 2 이상인 click과 거듭 난 Enter는 버린다
    - 싸움 버튼을 누른 24px 안의 자리로 왔으면 700ms 동안 막고 막은 누름부터 다시 잰다. `detail`이 2인 누름도 막은 누름으로 센다. 줄이 저절로 돌아온 직후(`arriving`)와 `blocksPress`가 참인 때도 막는다. 키보드로 누른 것은 이 셋에 걸리지 않는다
    - 나타나거나 사라지면 `수련`과 `잠력격발`은 700ms 동안 막히고, 옆으로 밀어 둔 스크롤은 그대로다
    - `useOverflowFade.test.tsx`: `더 보기`만 나타나거나 사라져도 흐림을 다시 정하고 스크롤을 둔다
  - [x] T4.2 — `MoreButton` 컴포넌트를 새 파일에 만든다
    - `src/components/MoreButton.tsx`. 클래스는 `SuggestionBar.module.css`의 `button`과 `name`이고 `NextMark`를 붙인다. `onKeyDown`은 `preventHeldEnter`다
    - 받는 것은 `blocks: (event: MouseEvent) => boolean`과 `onPress: (at: number) => void`다. `blocks`를 먼저 부르고 `isRepeatedClick`을 나중에 본다. 반대로 하면 이어 누른 click이 막는 시각을 새로 고치지 못한다
    - 해석: 스펙에 글자색이 없다. 보내지 않는 버튼이므로 이름 버튼과 같은 `--color-text-heading`을 쓴다
  - [x] T4.3 — `SuggestionBar`에 `더 보기`를 놓는다
    - 선택 속성 `onMore?: ((at: number) => void) | null`을 더하고, 있으면 추천 뒤이고 안내와 고정 버튼 앞에 그린다. `blocks`에는 `linePresses.blocks`를 넘긴다
    - `drawnKeys`에서 추천의 키 바로 뒤에 `fixedKeyOf('더 보기')`를 넣고 `content`에는 넣지 않는다. 흐림의 글에는 `line`이 이미 들어 있어 따로 넣지 않는다
    - 해석: `더 보기` 자신에는 막 온 버튼의 규칙(`pressArrival`)을 쓰지 않는다. 스펙 3.3이 드는 막는 때에 없고, 잘못 열려도 닫으면 된다
    - 해석: `더 보기`가 나타나거나 사라지면 `숨어`도 밀리지만, 스펙은 `수련`과 `잠력격발`만 든다. 앞의 이름이 바뀌어 밀리는 때처럼 `숨어`는 막지 않는다. `idleButtonsOf`의 주석을 사실에 맞게 고치고 한계로 문서에 적는다(Story 6)
  - [x] T4.4 — `InputArea`와 `GameScreen`을 잇는다
    - `useSuggestions`가 추천과 함께, 값이 `room`인지도 돌려준다
    - `InputArea`는 `onOpenRoom: (at: number) => void`를 받고, `touch`이고 값이 `room`일 때만 `SuggestionBar`에 `onMore`로 넘긴다. 입력 상태에서는 추천 줄을 그리지 않으므로 따로 보지 않는다
    - `GameScreen`은 `usePanelSheet`의 `openRoomAt`을 넘긴다. 누른 시각은 `MoreButton`의 `event.timeStamp` → `onMore` → `onOpenRoom` → `openRoomAt`으로 간다
  - [x] T4.5 — `App.suggestionCues.test.tsx`에 전체 흐름의 테스트를 더한다
    - 대상이 셋이면 없고 넷이면 있다. 누르면 `#room-panel`이 열려 초점을 받고 프레임이 나가지 않는다. 닫으면 초점이 `메뉴`로 간다. 미연결이어도 열린다
    - 누른 뒤 699ms에 패널의 `공격`, `주워`, 출구, `닫기`를 `detail: 1`로 눌러도 아무 일이 없고, 마지막 누름에서 700ms를 쉬면 `공격`이 나간다. `메뉴`의 `방`으로 열면 바로 나간다. 키보드로 누른 `공격`은 바로 나간다
    - 키보드가 내려가 줄이 돌아온 직후와 한 줄 대화가 끝난 직후에는 열리지 않고, 700ms를 쉬면 열린다. 싸움 버튼을 누른 자리로 온 때도 같다
    - 마우스로 쓰는 좁은 창과 넓은 화면, 상품을 고른 동안, 모르는 명령을 보낸 뒤, 한 줄 대화와 글쓰기 중에는 없다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/SuggestionBar.more.test.tsx src/components/useOverflowFade.test.tsx src/App.suggestionCues.test.tsx`가 통과하고, T4.1과 T4.5의 새 동작 테스트가 구현 전에 실패한 것을 확인했다
  - [x] 기존 `SuggestionBar.*.test.tsx`와 `App.*.test.tsx`가 이 Story에서 기대값을 고치지 않은 채 통과한다
  - [x] `wc -l packages/client/src/components/SuggestionBar.tsx packages/client/src/components/InputArea.tsx`에서 두 파일이 저마다 800줄 이하다
  - [x] 전체 검증이 통과한다
- **Done**: 16aa4df8d675f82f7b254ab092c7c851d8f54c3a
- **Commit**: `feat(client): 방에 대상이 더 있으면 더 보기로 방 패널을 연다`
  ```
  빈 입력줄은 이름을 셋까지만 보여, 휴대폰에서는 넷째부터 있는지 알 수 없었다.
  싸움 버튼을 두드리던 자리로 왔거나 줄이 막 돌아온 때의 누름은 막는다.
  ```

### [x] Story 5: 표시와 `더 보기`의 e2e
- **Type**: tdd
- **Goal**: 버튼의 크기와 줄의 높이, 같은 자리를 이어 두드린 결과를 실제 브라우저에서 확인한다.
- **Tasks**:
  - [x] T5.1 — 버튼의 크기와 줄의 높이를 보는 e2e를 쓴다
    - 새 파일 `e2e/suggestionCues.spec.ts`. `serveGame`, `hasTouch: true`, 390×664, 글자 크기 `보통`과 `더 크게`. 방에는 몬스터가 넷 이상 있다
    - 이름 버튼과 `더 보기`를 `expectTouchable`로 본다(44px 이상)
    - 줄의 높이는 이름이 없는 방(명령 버튼만 있음)과 이름과 `더 보기`가 있는 방에서 재어 같은지 본다. 한 줄 안의 버튼은 늘어나 높이가 늘 같으므로, 버튼끼리 견주면 아무것도 확인하지 못한다
  - [x] T5.2 — 같은 자리를 이어 두드리는 e2e를 쓴다
    - `더 보기`를 화면에 들어오게 민 뒤 가운데를 잰다. 누르기부터 이어 두드리기까지 `page.evaluate` 하나 안에서 한다. `더 보기`에 `detail: 1`인 click을 보내고, 열린 패널의 `공격`을 그 자리로 옮기고, 그 자리를 100ms마다 15번 두드린다. 러너가 느려도 간격이 벌어지지 않는다(선례: `fightButtons.spec.ts`의 `drum`)
    - 해석: `공격`은 테스트에서만 인라인 스타일(`position: fixed`)로 옮긴다. 390px에서 `공격`은 패널의 오른쪽 끝, 곧 `입력`의 위에 놓이고 추천 줄의 보이는 폭과 가로로 겹치지 않아, 패널을 스크롤하는 것만으로는 스펙 3.8의 자리에 올 수 없다. 실제로 그 자리에 오는 것은 출구나 `닫기`이고, 막는 길은 같다
    - 두드리는 동안 누른 것이 매번 `공격`이었는지, 패널이 열린 채인지, 프레임이 나가지 않았는지 본다. `pause` 뒤 같은 자리를 `touchscreen.tap`으로 누르면 `{ type: 'combat:attack', instanceId }` 하나가 나간다
    - `SidePanel`의 `onClickCapture`를 잠시 빼고 실행해 이 테스트가 실패하는 것을 확인한 뒤 되돌린다
  - [x] T5.3 — 터치 배치와 추천 줄의 기존 e2e를 함께 실행한다
    - 가짜 서버를 쓰는 스펙이라 compose 스택이 필요 없다. Vite는 Playwright가 띄운다
- **Completion Criteria**:
  - [x] `pnpm --filter client e2e suggestionCues.spec.ts fightButtons.spec.ts phoneKeyboard.spec.ts overflowFade.spec.ts suggestionBar.spec.ts gameMenu.spec.ts`가 종료 코드 0으로 끝난다
  - [x] 막는 코드를 뺀 채로 T5.2의 테스트가 실패한 것을 확인했고, `git diff --stat -- packages/client/src`가 비어 있다
  - [x] 전체 검증이 통과한다
- **Done**: 6658b7dc3476520b2b1dd5f2114a9e472c86def6
- **Commit**: `test(client): 추천 버튼의 표시와 더 보기를 브라우저에서 확인한다`
  ```
  버튼의 크기, 줄의 높이, 더 보기를 이어 두드린 자리에 온 공격이 나가지 않는
  것은 jsdom이 모른다.
  ```

### [ ] Story 6: 문서
- **Type**: config
- **Goal**: 디자인 기준과 참조 문서를 구현과 맞춘다.
- **Tasks**:
  - [ ] T6.1 — `DESIGN.md`의 "추천 버튼"을 고친다
    - 터치 배치에 더 있는 것의 목록: `›`의 뜻과 모양(색, 4px, 붙이지 않는 버튼), `더 보기`의 자리와 하는 일, `더 있습니다. 이름을 더 써 주세요` 안내
    - 스크롤을 그대로 두는 버튼에 `더 보기`를 더한다
    - 두드리던 손가락의 목록: `더 보기`로 연 방 패널의 모든 버튼. 키보드가 내려간 뒤의 줄은 `더 보기`도 막고, 싸움 버튼을 누른 자리와 대화의 줄에도 `더 보기`를 더한다
  - [ ] T6.2 — `docs/specs/transport-shell.md`의 동작을 고친다
    - "추천": 버튼의 종류 표에 `더 보기`, `fill`의 표시, 고정 버튼과 입력줄에 따른 추천의 표에 `더 보기`와 안내의 조건, "막 옮겨 온 `수련`과 `잠력격발`"의 차례, "버튼 줄의 동작"의 스크롤과 흐림
    - "추천"의 알려진 한계: `더 보기`가 나타나거나 사라져 밀린 `숨어`는 막지 않는다
    - "좁은 화면의 메뉴와 설정 패널": 방 패널을 여는 길이 `메뉴`의 `방`과 `더 보기` 둘이고, `더 보기`로 연 때만 700ms 동안 막으며, 닫으면 초점은 `메뉴`로 간다
    - "터치 화면의 입력줄 여닫기": 버튼 상태의 추천 줄, "두드리던 손가락" 표에 패널의 줄, 실기기에서 확인하지 못한 것(스펙 6)
  - [ ] T6.3 — 같은 문서의 모듈 요약과 Decisions를 고친다
    - 요약: `suggestions.ts`(`moreFor`), `GameScreen.tsx`(`usePanelSheet.ts`와 `SidePanel.tsx`), `InputArea.tsx`, `SuggestionBar.tsx`를 고치고, `NextMark.tsx`, `MoreButton.tsx`, `useSuggestions.ts`, `e2e/suggestionCues.spec.ts`를 더한다
    - Decisions: 스펙 4의 여섯 줄을 `(#559)`를 붙여 옮기고, `더 보기` 자신과 `숨어`에 막 온 버튼의 규칙을 쓰지 않는 까닭을 적는다
- **Completion Criteria**:
  - [ ] `grep -c '더 보기' DESIGN.md docs/specs/transport-shell.md`에서 두 파일이 모두 1 이상이다
  - [ ] `grep -c '더 있습니다. 이름을 더 써 주세요' DESIGN.md docs/specs/transport-shell.md`에서 두 파일이 모두 1 이상이다
  - [ ] `grep -E 'NextMark.tsx|MoreButton.tsx|useSuggestions.ts|suggestionCues.spec.ts' docs/specs/transport-shell.md`의 결과에 네 파일이 모두 있다
  - [ ] T6.1~T6.3에 적은 절마다 바뀐 내용이 있고, 적은 조건과 문구가 Story 1~5의 코드와 같다
  - [ ] 이 Story의 변경은 `DESIGN.md`와 `docs/` 아래의 파일뿐이다
- **Commit**: `docs(specs): 추천 버튼의 표시와 더 보기의 규칙을 적는다`
