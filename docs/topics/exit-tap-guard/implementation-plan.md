# Implementation Plan: exit-tap-guard

## Overview

터치 배치에서 두드리던 손가락이 그 자리로 막 옮겨 온 다른 출구나 `숨어`에 떨어져 명령이 나가는 것을 막는다. 출구 줄에는 마지막으로 보낸 출구의 이름, 자리, 때를 기억하는 훅을 새로 두고, `숨어`에는 `수련`과 `잠력격발`이 쓰는 막 온 버튼의 판정을 손가락과 마우스의 누름에만 건다. 두 컴포넌트 모두 선택 속성을 받은 때만 막고, 터치 배치인지는 `GameScreen`과 `InputArea`가 이미 가진 `touch`로 넘긴다. 웹 클라이언트만 바꾸며 서버, 프로토콜, 버튼의 자리와 모양은 그대로다.

## Spec Reference
> Based on: `docs/topics/exit-tap-guard/spec.md`

순서: Story 1과 2는 서로 기대지 않지만, 2가 1에서 만든 App 테스트 파일에 이어 쓰므로 차례대로 한다. Story 3은 1이, Story 4는 1~3이 끝난 뒤에 한다.

기존 App 테스트 가운데 기대값이 바뀌는 것은 없다. 터치 배치에서 `숨어`를 누르는 두 테스트(`App.fightButtons.test.tsx`의 처치한 뒤의 연타, `App.phoneDialog.test.tsx`의 마지막 답의 연타)는 마지막에 700ms를 쉬고 누르므로 그대로 통과해야 한다. 둘 가운데 하나라도 실패하면 기대값을 고치지 말고 구현을 고친다.

## Story List

### [x] Story 1: 출구 줄에서 자리가 바뀐 다른 출구의 누름을 막는다
- **Type**: tdd
- **Goal**: 터치 배치의 출구 줄에서 출구를 누른 뒤 700ms 안에 24px 안의 자리로 온 이름이 다른 출구를 눌러도 보내지 않는다(G1, G2, G4).
- **Tasks**:
  - [x] T1.1 — 출구 줄의 컴포넌트 테스트를 먼저 쓴다
    - 새 파일: `packages/client/src/components/ExitRow.test.tsx`
    - 시계는 `alignClocks`, 누름은 `src/test/suggestionBar.testutil.tsx`의 `tapAt`(자리는 넷째 인자)과 `enterAt`을 쓴다. 방은 `makeRoom({ exits })`로 만들고 `rerender`로 바꾼다. 막는 속성은 `guardsTaps`다.
    - 막는다: `북`을 보낸 자리로 온 `동`을 699ms에 누른 것, 23px 떨어진 것, `detail`이 2인 것
    - 보낸다: 700ms에 누른 `동`, 24px 떨어진 `동`, 첫 누름
    - 막은 누름부터 다시 잰다: 5000에 `북`을 보내고 `동`을 5699와 6398에 누르면 막히고, 7098에 누르면 나간다
    - 이름이 같은 출구는 방이 바뀐 뒤에도, `detail`이 1, 2, 3이어도 누를 때마다 보낸다. 방이 그대로여도 같다
    - 키보드: 막는 동안에도 `enterAt`으로 누른 `동`은 나간다. 그 뒤 처음 자리에서 손가락으로 누른 `동`은 여전히 막힌다(키보드가 기억을 바꾸지 않는다)
    - 늦게 처리한 누름은 이벤트의 시각으로 잰다. `SuggestionBar.fixedArrival.test.tsx`의 `화면이 밀려 늦게 처리한 누름은 누른 때로 잰다`와 같은 방법을 쓴다
    - `guardsTaps`를 주지 않으면 같은 자리의 `동`이 바로 나간다
    - `메뉴`로 넘긴 버튼은 막는 동안에도 같은 자리에서 눌린다
  - [x] T1.2 — 출구를 누르고 방이 바뀐 App 테스트를 쓴다
    - 새 파일: `packages/client/src/App.exitTapGuard.test.tsx`
    - `stubViewport(PHONE, { coarse: true })`, `alignClocks(1_000_000)`, `phoneKeyboard.testutil.tsx`의 `renderRoom`과 `tap`을 쓴다. `tap`은 늘 (0, 0)을 눌러 같은 자리다.
    - 터치 배치: `북`을 누르고 `exits: ['동', '남']`인 방을 `emit`한 뒤 `동`을 이어 누르면 나간 프레임이 `{ type: 'world:move', direction: '북' }` 하나다. 마지막 누름에서 700ms를 쉬고 누르면 `동`이 나간다
    - 터치 배치: 옮긴 방에도 `북`이 있으면 누른 만큼 나간다
    - 마우스로 쓰는 좁은 창(`setCoarse(false)`): `동`이 바로 나간다
  - [x] T1.3 — 새 테스트가 고치기 전 코드에서 실패하는지 본다
    - 막는 것을 기대하는 테스트가 단언에서 실패해야 한다. 바로 보내는 것을 기대하는 테스트는 처음부터 통과하는 것이 맞다. 실패한 테스트의 이름을 Story 보고서에 적는다.
  - [x] T1.4 — 24px 상수를 pressOnce.ts로 옮긴다
    - `SuggestionBar.tsx`의 `SAME_SPOT_PX`와 그 주석을 `pressOnce.ts`로 옮겨 export하고, `SuggestionBar.tsx`는 import한다. 값과 동작은 그대로다.
  - [x] T1.5 — 출구 줄의 판정을 useExitTapGuard 훅으로 만든다
    - 새 파일: `packages/client/src/components/useExitTapGuard.ts`
    - 기억은 `useRef`에 `{ name, x, y, at }`이나 null로 든다. 값을 고치지 않고 새 객체로 바꾼다.
    - 누름마다 이벤트와 출구의 이름을 받아, 버릴 것이면 참을 돌려준다. 위에서부터 처음 맞는 줄을 따른다

      | 이번 누름 | 돌려주는 값 | 기억 |
      |---|---|---|
      | 막지 않는 배치이거나 `isPointerClick`이 거짓 | 거짓 | 그대로 |
      | 기억이 있고, `RAPID_PRESS_MS` 안이고, 거리가 `SAME_SPOT_PX`보다 작고, 이름이 다르다 | 참 | `at`만 이번 때로 바꾼다 |
      | 그 밖 | 거짓 | 이번 누름으로 바꾼다 |

    - 때는 `event.timeStamp`, 자리는 `clientX`와 `clientY`다. `isRepeatedClick`은 쓰지 않는다.
  - [x] T1.6 — ExitRow에 선택 속성을 두고 GameScreen이 touch를 넘긴다
    - `ExitRowProps`에 `guardsTaps?: boolean`(기본 `false`)을 둔다. 주석에는 누르던 자리로 온 다른 출구의 누름을 버릴지라고 적는다.
    - 출구 버튼의 `onClick`에서만 훅에 묻는다. `메뉴`는 건드리지 않는다.
    - `GameScreen.tsx`의 `<ExitRow>`에 `guardsTaps={touch}`를 넘긴다.
    - `ExitRow.tsx`의 머리 주석에 막는 규칙을 한 문장 더한다.
- **Completion Criteria**:
  - [x] 고치기 전 코드에서 막는 것을 기대하는 새 테스트가 실패한 기록이 Story 보고서에 있다
  - [x] `pnpm --filter client exec vitest run src/components/ExitRow.test.tsx src/App.exitTapGuard.test.tsx`가 통과한다
  - [x] `pnpm --filter client exec vitest run`이 통과하고, 전부터 있던 테스트 파일은 고치지 않았다
  - [x] `메뉴`가 막히지 않고, 속성을 주지 않은 출구 줄이 전과 같은 것을 `ExitRow.test.tsx`가 본다
  - [x] `grep -rn 'const SAME_SPOT_PX' packages/client/src`가 `pressOnce.ts`의 한 줄만 낸다
  - [x] `pnpm type-check`와 `pnpm lint`가 통과한다
  - [x] 이 Story에서 더하거나 고친 파일의 경로를 준 `pnpm exec prettier --check`가 통과한다
- **Done**: 1a9d902662ece31263950dd14d3ff02f7680060f
- **Commit**: `feat(client): 누르던 자리로 온 다른 출구의 누름을 막는다`
  ```
  휴대폰에서 북을 이어 두드리다 방이 바뀌면 그 자리로 온 동이 나갔다.
  터치 배치에서 700ms 안에 24px 안의 다른 출구를 누른 것은 버린다.
  같은 이름의 출구를 이어 누른 것과 키보드로 누른 것은 그대로 보낸다.
  ```

### [x] Story 2: 막 옮겨 온 `숨어`의 누름을 막는다
- **Type**: tdd
- **Goal**: 터치 배치에서 글은 그대로인데 `숨어`가 막 옮겨 왔으면 700ms 동안 손가락의 누름을 보내지 않는다(G3, G4).
- **Tasks**:
  - [x] T2.1 — 막 옮겨 온 숨어의 컴포넌트 테스트를 먼저 쓴다
    - `packages/client/src/components/SuggestionBar.fixedArrival.test.tsx`에 describe를 더한다. 있는 테스트는 고치지 않는다. `숨어와 도망은 자리가 옮겨져도 막지 않는다`는 속성을 주지 않은 때의 테스트로 남는다. 막는 속성은 `guardsHide`다.
    - 막는 까닭마다 699ms에는 막고, 막힌 누름에서 700ms를 쉬면 보낸다: 앞의 이름이 바뀜, `더 보기`가 생김, `더 보기`가 사라짐, 안내가 바뀜, 싸움 버튼이 생김, 줄어든 스크롤(`scrollBar`와 `clampBar`)
    - 옮겨 온 지 정확히 700ms인 첫 누름은 보낸다
    - 키보드(`enterAt`)로 누른 것은 옮겨 온 직후에도 보낸다. 같은 때 `수련`은 지금처럼 키보드도 막는다
    - 옮겨지지 않은 때는 바로 보낸다: 처음 그린 줄, 같은 내용으로 다시 그린 줄, 뒤의 `수련`이나 `잠력격발`만 나타난 줄
    - 글을 지워 다시 나온 `숨어`는 바로 보낸다
    - `guardsHide`여도 `도망`은 옮겨진 줄에서 바로 보낸다
  - [x] T2.2 — 숨어가 옮겨진 App 테스트를 쓴다
    - `packages/client/src/App.exitTapGuard.test.tsx`에 더한다. 화면을 그리고 1000ms가 지난 뒤 몬스터가 바뀐 방을 `emit`한다.
    - 터치 배치: 바로 누른 `숨어`는 나가지 않고, 700ms를 쉬고 누르면 `world:hide`가 나간다
    - 마우스로 쓰는 좁은 창: 바로 나간다
  - [x] T2.3 — 새 테스트가 고치기 전 코드에서 실패하는지 본다
    - T1.3과 같은 방법으로 본다. 실패한 테스트의 이름을 Story 보고서에 적는다.
  - [x] T2.4 — SuggestionBar가 숨어에도 막 온 버튼의 판정을 쓰게 한다
    - `SuggestionBarProps`에 `guardsHide?: boolean`(기본 `false`)을 둔다. 표시의 뜻인 `marksNext`를 조건으로 쓰지 않는다.
    - `IdleButton`의 `guarded: boolean`을 막지 않음, 손가락과 마우스만 막음, 모두 막음의 세 값으로 바꾼다. `숨어`는 `guardsHide`일 때 둘째이고 아니면 첫째, `수련`과 `잠력격발`은 셋째다.
    - 손가락과 마우스만 막는 버튼은 `isPointerClick`일 때만 `pressArrival`에 묻는다. `linePresses.blocks`를 먼저 보는 차례는 그대로 둔다.
    - `useArrivals`와 `drawnKeys`는 바꾸지 않는다. `숨어`의 키는 이미 들어 있다.
    - `idleButtonsOf`의 주석과 파일의 머리 주석을 새 규칙에 맞춘다. 새 로직을 더하지 말고 파일의 길이를 지금(653줄) 안팎으로 둔다.
  - [x] T2.5 — InputArea가 guardsHide에 touch를 넘긴다
- **Completion Criteria**:
  - [x] 고치기 전 코드에서 막는 것을 기대하는 새 테스트가 실패한 기록이 Story 보고서에 있다
  - [x] `pnpm --filter client exec vitest run src/components/SuggestionBar src/App.exitTapGuard.test.tsx`가 통과한다
  - [x] `pnpm --filter client exec vitest run`이 통과하고, 전부터 있던 테스트의 기대값은 고치지 않았다
  - [x] 글을 지워 다시 나온 `숨어`, 키보드로 누른 `숨어`, 옮겨진 줄의 `도망`이 바로 나가는 것을 새 테스트가 본다
  - [x] `수련`과 `잠력격발`을 키보드로 눌러도 막는 규칙을 보는 테스트가 통과한다
  - [x] `pnpm type-check`와 `pnpm lint`가 통과한다
  - [x] 이 Story에서 더하거나 고친 파일의 경로를 준 `pnpm exec prettier --check`가 통과한다
- **Done**: 7cb8d232384df24a292837b3c23b24f78047afe8
- **Commit**: `feat(client): 막 옮겨 온 숨어의 누름을 막는다`
  ```
  방의 대상이 드나들면 숨어가 옮겨져, 다른 버튼을 두드리던 손가락이
  숨어에 떨어질 수 있었다. 터치 배치에서 옮겨 온 지 700ms 안의 누름을
  버린다. 키보드로 누른 것은 그대로 보낸다.
  ```

### [x] Story 3: 출구를 이어 두드리는 e2e를 더한다
- **Type**: tdd
- **Goal**: 실제 배치의 같은 자리를 이어 두드려, 다른 출구는 막히고 이름이 같은 출구는 누른 만큼 나가는 것을 본다(G1, G2).
- **Tasks**:
  - [x] T3.1 — 출구 줄을 이어 두드리는 e2e를 쓴다
    - 새 파일: `packages/client/e2e/exitTapGuard.spec.ts`. `test.use({ hasTouch: true })`, 390×664, `serveGame`을 쓴다. 프레임은 `world:move`만 담는다.
    - 누를 자리는 첫 방(`exits: ['북', '동']`)의 `북`의 `centerOf`다.
    - 두드리기는 `fightButtons.spec.ts`의 `drum`처럼 페이지 안에서 100ms마다 `detail`이 1인 click을 보낸다. 러너가 느려도 간격이 벌어지지 않는다. 이름이 `이동`인 묶음의 글이 처음과 달라진 뒤 10번을 더 누르면 끝내고, 모두 100번을 넘지 않는다. 바뀌기 전과 뒤에 누른 버튼의 이름을 나눠 돌려준다.
    - 테스트는 두드리기를 기다리지 않고 시작해, 첫 프레임이 온 것을 본 뒤 다음 방을 `send`하고 두드리기가 끝나기를 기다린다.
    - 다른 출구: 다음 방은 `exits: ['동', '남']`이다. 뒤에 누른 10번이 모두 `동`이고, 나간 프레임은 앞에 누른 `북`의 수만큼의 `북`뿐이다. `pause`로 쉰 뒤 `page.touchscreen.tap`으로 같은 자리를 누르면 `동`이 하나 나간다
    - 같은 출구: 다음 방은 `exits: ['북', '남']`이다. 뒤에 누른 10번이 모두 `북`이고, 나간 프레임의 수가 누른 수와 같다
  - [x] T3.2 — 막는 속성을 뺀 코드에서 다른 출구의 e2e가 실패하는지 본다
    - `GameScreen.tsx`의 `guardsTaps={touch}`를 작업 트리에서만 잠시 빼고 새 스펙을 돌린다. 다른 출구의 테스트는 실패하고 같은 출구의 테스트는 통과해야 한다. 결과를 Story 보고서에 적고 바로 되돌린다.
  - [x] T3.3 — 터치 화면의 다른 e2e와 전체 검증을 돌린다
    - 로컬에서는 `layout.spec.ts`와 `resetStack`을 쓰는 스펙을 돌리지 않는다.
    - 5173에 다른 체크아웃의 Vite가 떠 있으면 Playwright가 그것을 다시 쓴다. 이 작업 트리의 서버인지 먼저 확인한다.
- **Completion Criteria**:
  - [x] 막는 속성을 뺀 코드에서 다른 출구의 e2e가 실패한 기록이 Story 보고서에 있고, `git diff --exit-code HEAD -- packages/client/src`가 0으로 끝난다
  - [x] `pnpm --filter client exec playwright test e2e/exitTapGuard.spec.ts --repeat-each=3`이 통과한다
  - [x] `pnpm --filter client exec playwright test e2e/phoneKeyboard.spec.ts e2e/fightButtons.spec.ts e2e/suggestionCues.spec.ts e2e/classButtons.spec.ts e2e/gameMenu.spec.ts e2e/overflowFade.spec.ts`가 통과한다
  - [x] `pnpm exec prettier --check packages/client/e2e/exitTapGuard.spec.ts`가 통과한다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 통과한다
- **Done**: 2e5aa53fb2759e1b34c1277dc4410f01a68bdc18
- **Commit**: `test(client): 출구를 이어 두드리는 e2e를 더한다`
  ```
  같은 자리에 다른 출구가 온 방에서는 이동이 더 나가지 않고, 쉰 뒤에
  나가는지 본다. 같은 출구가 온 방에서는 누른 만큼 나가는지 본다.
  ```

### [ ] Story 4: 출구와 `숨어`의 누름 규칙을 문서에 적는다
- **Type**: config
- **Goal**: `DESIGN.md`와 `docs/specs/transport-shell.md`가 바뀐 동작과 같고, `숨어`를 막지 않는다고 적은 곳이 남지 않는다.
- **Tasks**:
  - [ ] T4.1 — DESIGN.md의 추천 버튼과 모바일에 새 규칙을 적는다
    - "추천 버튼"의 두드리던 손가락 목록: 글은 그대로인데 `숨어`가 막 옮겨 온 뒤의 `숨어`. 손가락과 마우스로 누른 것만 막는다
    - "모바일"의 출구 버튼 줄: 터치 배치에서 출구를 누른 뒤 700ms 안에 같은 자리(24px 안)로 온 이름이 다른 출구는 막고, 막힌 누름부터 다시 잰다. 이름이 같은 출구는 누를 때마다 보낸다. `메뉴`는 막지 않는다
  - [ ] T4.2 — transport-shell.md의 두드리던 손가락 표와 알려진 한계를 고친다
    - 표의 끝에 두 줄을 더한다. 본문이 둘째와 넷째, 첫째와 셋째 줄을 차례로 가리키므로 중간에 끼우지 않는다. 표 앞 문장의 키보드 규칙이 새 두 줄에도 맞는지 본다.
    - 표 아래에 이름이 같은 출구, `event.detail`이 2 이상인 누름, 방 정보가 오기 전의 누름, `메뉴`를 적는다.
    - "추천"의 알려진 한계 가운데 `숨어`를 다룬 두 항목을 고친다. 터치 배치가 아닌 때의 한계는 남고, 막 나타난 `더 보기`를 막지 않는 것도 그대로다.
    - 키보드가 저절로 내려간 직후 출구와 `도망`을 막지 않는다는 한계는 그대로 둔다.
  - [ ] T4.3 — transport-shell.md의 숨어 설명, 모듈 요약, Decisions를 고친다
    - "막 옮겨 온 `수련`과 `잠력격발`"의 `숨어`와 `도망`은 막지 않는다고 적은 항목: 터치 배치의 `숨어`는 손가락과 마우스의 누름만 막는다
    - 모듈 요약: `SuggestionBar.tsx`(`guardsHide`), `InputArea.tsx`, `pressOnce.ts`(`SAME_SPOT_PX`)를 고치고, 요약 줄이 없던 `ExitRow.tsx`·`useExitTapGuard.ts`와 `e2e/exitTapGuard.spec.ts`를 더한다
    - Decisions: `더 보기` 때문에 밀린 `숨어`를 막지 않는다는 행을 고치고, 스펙 §4의 다섯 결정을 `(#559)`와 함께 적는다
- **Completion Criteria**:
  - [ ] `grep -n 'useExitTapGuard' docs/specs/transport-shell.md`와 `grep -n 'exitTapGuard.spec.ts' docs/specs/transport-shell.md`가 각각 한 줄 이상 낸다
  - [ ] `grep -n '숨어' docs/specs/transport-shell.md DESIGN.md`가 낸 줄을 모두 읽어, 터치 배치에서 옮겨 온 `숨어`를 막지 않는다고 읽히는 줄이 없다
  - [ ] 두드리던 손가락 표에 새 두 줄이 있고, 본문이 차례로 가리키는 줄이 전과 같은 내용이다
  - [ ] 키보드가 저절로 내려간 직후 출구와 `도망`을 막지 않는다는 한계가 남아 있다
  - [ ] Decisions에 스펙 §4의 다섯 결정이 모두 있다
  - [ ] 이 Story가 바꾼 파일은 토픽 폴더를 빼면 `DESIGN.md`와 `docs/specs/transport-shell.md`뿐이다
- **Commit**: `docs(specs): 자리가 바뀐 출구와 숨어의 누름 규칙을 적는다`
  ```
  두드리던 손가락의 표, 알려진 한계, 모듈 요약, 결정을 바뀐 동작에
  맞춘다. DESIGN.md의 추천 버튼과 모바일에도 같은 규칙을 적는다.
  ```
