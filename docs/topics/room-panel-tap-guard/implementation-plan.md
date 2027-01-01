# Implementation Plan: room-panel-tap-guard

## Overview

터치 배치의 방 패널에서, 버튼을 누른 뒤 700ms 안에 24px 안의 자리로 온 다른 일의 버튼을 누르면 보내지 않게 한다. 출구 줄이 쓰는 훅에서 출구라는 이름을 떼어 두 곳이 함께 쓰고(Story 1), 방 패널에 막는 속성을 둔 뒤(Story 2), 터치 배치에서 켜고 화면 전체와 실제 배치로 확인하고(Story 3), 문서를 맞춘다(Story 4). 웹 클라이언트만 바꾸며 버튼의 자리, 모양, 접근 이름은 그대로다.

## Spec Reference
> Based on: `docs/topics/room-panel-tap-guard/spec.md`

### 계획에서 정한 것

| 정한 것 | 내용 | 까닭 |
|---|---|---|
| 훅의 이름 | `useExitTapGuard.ts` → `useStrayTapGuard.ts`, `useExitTapGuard` → `useStrayTapGuard`, `ExitPress` → `SentPress`, 필드 `name` → `key` | `ExitRow`가 이미 돌려받은 함수를 `isStrayTap`이라 부른다. `useTapGuard`는 때만 재는 다른 훅이라 이름을 가른다 |
| 그대로 두는 이름 | `App.exitTapGuard.test.tsx`, `e2e/exitTapGuard.spec.ts`, 속성 `guardsTaps` | 두 파일은 출구 줄의 테스트이고, 속성의 이름에는 출구가 없다 |
| `ExitMap` | 선택 속성 `isStrayTap?: (event: MouseEvent, direction: string) => boolean`을 더한다. `onMove`는 그대로 이름만 넘긴다 | `ExitMap.test.tsx`가 `onMove`의 인자 전체를 비교하므로, 이벤트를 더 넘기면 그 기대값을 고쳐야 한다. `ExitMap`을 쓰는 곳은 `RoomPanel`뿐이다 |
| 같은 일의 키 | 출구 `exit:<이름>`, 공격 `attack:<instanceId>`, 대화 `talk:<instanceId>`, 주워 `get` | 종류를 앞에 붙여, 이름이나 `instanceId`가 같아도 종류가 다르면 겹치지 않는다 |
| 훅을 부르는 곳 | `RoomPanel`에서 한 번 | 기억이 패널 전체에서 하나다. 닫힌 패널도 `hidden`으로 남아 기억이 유지된다 |

## Story List

### [x] Story 1: 출구 줄의 훅에서 출구라는 이름을 뗀다
- **Type**: refactor
- **Goal**: 누르던 자리로 온 다른 버튼을 가리는 훅을 출구 줄과 방 패널이 함께 쓸 수 있는 이름으로 바꾸고, 출구 줄의 동작은 그대로 둔다.
- **Tasks**:
  - [x] T1.1 — useExitTapGuard.ts를 useStrayTapGuard.ts로 옮기고 이름을 바꾼다
    - `packages/client/src/components/useExitTapGuard.ts`를 `git mv`로 옮긴다.
    - 훅, 인터페이스, 필드를 "계획에서 정한 것"의 표대로 바꾼다. 판정과 상수(`RAPID_PRESS_MS`, `SAME_SPOT_PX`)는 건드리지 않는다.
    - 머리 주석과 안의 주석에서 출구만 가리키는 말을 "다른 일의 버튼"으로 고치고, 키가 같으면 같은 일로 본다는 것을 적는다.
  - [x] T1.2 — ExitRow.tsx가 새 훅을 쓰게 한다
    - import와 호출만 바꾼다. 키는 지금처럼 출구 이름이다.
  - [x] T1.3 — 전부터 있던 출구 줄의 테스트를 고치지 않고 돌린다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/ExitRow.test.tsx src/App.exitTapGuard.test.tsx`가 통과한다
  - [x] `git diff HEAD --stat -- 'packages/client/src/*.test.tsx' 'packages/client/e2e/*.ts'`의 출력이 비어 있다(커밋 전에 본다. git의 `*`는 하위 폴더까지 맞는다)
  - [x] `grep -rnE 'useExitTapGuard|ExitPress' packages/client/src packages/client/e2e`는 0건이다(출력 없이 종료 코드 1)
  - [x] `pnpm --filter client type-check`와 `pnpm --filter client lint`가 통과한다
- **Done**: f7d0acb8ebc53682ebbb04d009690013df2849f1
- **Commit**: `refactor(client): 누르던 자리의 누름을 가리는 훅에서 출구 이름을 뗀다`
  ```
  방 패널도 같은 규칙을 쓸 수 있게 useStrayTapGuard로 바꾼다. 출구 줄의 동작은
  그대로다. (#559)
  ```

### [x] Story 2: 방 패널이 누르던 자리로 온 다른 일의 버튼을 막을 수 있게 한다
- **Type**: tdd
- **Goal**: `RoomPanel`에 선택 속성 `guardsTaps`를 두어, 참이면 누르던 자리로 온 다른 일의 출구, `공격`, `대화`, `주워`를 버린다.
- **Tasks**:
  - [x] T2.1 — RoomPanel.tapGuard.test.tsx에 막는 누름과 보내는 누름의 테스트를 쓴다
    - 새 파일 `packages/client/src/components/RoomPanel.tapGuard.test.tsx`다. `RoomPanel.test.tsx`는 이미 600줄이 넘어 나눈다.
    - `ExitRow.test.tsx`의 방식을 따른다. `alignClocks(0)`, `tapAt`, `enterAt`, `makeRoom`, `makeCreatures`, `talkPartner`, `IDLE_MAP_BUTTON`을 쓰고, 보낸 일을 배열 하나에 차례대로 모은다.
    - `tapAt`은 이름으로 버튼 하나를 찾는다. 방마다 누를 이름의 버튼이 하나만 있게 만들고 `rerender`로 방을 바꾼다. 출구의 접근 이름은 `북, 안 가 본 곳`이다.
    - 막는다:
      - 이름이 다른 몬스터의 `공격`, 이름이 같고 `instanceId`가 다른 몬스터의 `공격`
      - `공격`의 자리로 온 `주워`와 `대화`
      - `instanceId`가 같아도 종류가 다른 것(몬스터의 `공격` 뒤에 같은 id인 이야기 상대의 `대화`)
      - 출구의 자리로 온 다른 출구와 `공격`. 방향이 있는 출구, `위`, 방향이 없는 출구(`문`)에서 모두 막히는지 본다
      - 경계: 699ms, 옆으로 23px, 아래로 23px, `detail`이 2
      - 막은 누름부터 다시 재기: 699ms 간격으로 이어 누르면 계속 막고, 700ms를 쉬면 보낸다
    - 보낸다:
      - 첫 누름, 같은 몬스터의 `공격`, 방이 바뀌어도 이름이 같은 출구, 다른 물건의 `주워`
      - 경계: 700ms, 옆으로 24px, 아래로 24px
      - 키보드로 누른 것. 그 뒤의 손가락 누름은 그대로 막는다
      - `guardsTaps`를 주지 않은 때
      - `지도`. 막는 동안에도 열리고, `지도`를 누른 뒤에도 앞의 기억이 남아 다른 `공격`을 막는다
  - [x] T2.2 — 고치기 전 코드에서 막는 테스트가 실패하는 것을 보고 기록한다
    - 실패해야 하는 것은 누름이 막히는 것을 단언하는 테스트다. 키보드와 `지도`의 테스트도 뒤의 손가락 누름이 막히는 단언에서 실패한다. 보내기만 단언하는 테스트는 고치기 전에도 통과한다.
  - [x] T2.3 — ExitMap에 선택 속성 isStrayTap을 더한다
    - `buttonProps`의 `onClick`이 이벤트를 받아 `isStrayTap?.(event, exit.name)`이 참이면 `onMove`를 부르지 않는다. 방향 칸과 그 밖의 출구가 같은 `buttonProps`를 쓰므로 한 곳만 고친다.
  - [x] T2.4 — RoomPanel에 guardsTaps를 더하고 모든 대상 버튼에 판정을 건다
    - `useStrayTapGuard(guardsTaps)`를 `RoomPanel`에서 한 번 부른다. 가려진 방을 거쳐도 같은 훅이 남는다.
    - 키는 "계획에서 정한 것"의 표대로 만든다. `RowAction`이 click 이벤트와 키로 판정하게 하고, 몬스터, 이야기 상대, 사물의 목록에 판정 함수를 넘긴다.
    - `onMove`, `onAttack`, `onTalk`, `onGetItem`의 모양은 바꾸지 않는다. `MapButton`에는 걸지 않는다.
    - 머리 주석에 막는 규칙과 같은 일의 기준을 적는다.
- **Completion Criteria**:
  - [x] T2.1의 막는 테스트가 고치기 전 코드에서 실패한 출력이 Story 보고서에 있다
  - [x] `pnpm --filter client exec vitest run src/components/RoomPanel.tapGuard.test.tsx src/components/RoomPanel.test.tsx src/components/ExitMap.test.tsx src/components/ExitRow.test.tsx`가 통과한다
  - [x] `git diff HEAD --stat -- packages/client/src/components/RoomPanel.test.tsx packages/client/src/components/ExitMap.test.tsx packages/client/src/components/ExitRow.test.tsx`의 출력이 비어 있다(커밋 전에 본다)
  - [x] `git diff HEAD --stat -- 'packages/client/src/*.css'`의 출력이 비어 있다(커밋 전에 본다)
  - [x] `pnpm --filter client type-check`와 `pnpm --filter client lint`가 통과한다
- **Done**: e0c4ff86f5c44c5e5eb2091e2959cd1d70e9491c
- **Commit**: `feat(client): 방 패널에 누르던 자리로 온 다른 버튼을 막는 속성을 둔다`
  ```
  guardsTaps가 참이면 700ms 안에 24px 안의 자리로 온 다른 일의 버튼을 버린다.
  같은 몬스터의 공격, 이름이 같은 출구, 주워는 이어 눌러도 보낸다. (#559)
  ```

### [x] Story 3: 터치 배치의 방 패널에서 막음을 켠다
- **Type**: tdd
- **Goal**: `GameScreen`이 터치 배치에서만 방 패널의 막음을 켜고, 화면 전체와 실제 배치에서 다른 대상에게 명령이 나가지 않는 것을 확인한다.
- **Tasks**:
  - [x] T3.1 — App.roomPanelTapGuard.test.tsx에 나간 프레임의 테스트를 쓴다
    - 새 파일 `packages/client/src/App.roomPanelTapGuard.test.tsx`다. `App.exitTapGuard.test.tsx`의 준비(`stubViewport(PHONE, { coarse: true })`, `alignClocks(1_000_000)`, `wait`, 이어 누르기)를 따른다.
    - `App.suggestionCues.test.tsx`의 `roomPanel`, `panelButton`, `tapPanel`을 `src/test/phoneKeyboard.testutil.tsx`로 옮겨 두 테스트가 함께 쓴다. `App.suggestionCues.test.tsx`의 기대값은 고치지 않는다. 다른 파일이 가져다 쓰지 않는 도우미는 export하지 않는다.
    - 패널은 `pickMenu('방')`으로 연다. 첫 방의 몬스터는 `makeCreatures(['해적', '상인'])`이고, 사라진 뒤의 방은 그 목록의 `slice(1)`이라 남은 몬스터의 id가 `m1` 그대로다.
    - 터치: `해적`(`m0`)의 `공격`을 누르고 `해적`이 사라진 방을 받은 뒤 100ms마다 10번 눌러도 `m0`의 공격 하나만 나간다. 700ms를 쉬고 누르면 `m1`의 공격이 나간다.
    - 터치: 패널을 닫고 700ms 안에 `메뉴`로 다시 열어도 `m1`의 `공격`은 막힌다.
    - 마우스로 쓰는 좁은 창(`viewport.setCoarse(false)`): `m1`의 공격이 바로 나간다.
  - [x] T3.2 — roomPanelTapGuard.spec.ts에 실제 배치로 두드리는 e2e를 쓴다
    - 새 파일 `packages/client/e2e/roomPanelTapGuard.spec.ts`다. `exitTapGuard.spec.ts`처럼 `serveGame`, `hasTouch: true`, 390×664, `centerOf`, `pause`를 쓰고, `frames`에는 `combat:attack`만 담는다. 패널은 `screenFit.ts`의 `pickMenu(page, '방')`으로 연다.
    - **패널을 넘치게 만든다.** 좁은 화면의 패널은 화면 아래에 붙고 높이가 `72dvh`까지다. 내용이 짧으면 첫 행이 사라질 때 아래 행은 제자리에 있고 위의 것이 내려와, 첫 몬스터의 자리에 다음 몬스터가 오지 않는다. 몬스터를 8마리쯤 두고 스크롤은 맨 위에 둔다. 사라지기 전과 뒤 모두 `#room-panel`의 `scrollHeight`가 `clientHeight`보다 크고 `scrollTop`이 0인지 단언한다.
    - 누르기 전에 첫 몬스터의 `공격`이 화면 안에 있는지 `toBeInViewport({ ratio: 1 })`로 본다. 그 가운데를 누를 자리로 잰다.
    - 페이지 안에서 100ms마다 `elementFromPoint`로 그 자리의 것에 `detail` 1인 click을 보낸다. 누를 때마다 버튼의 글과 그 행(`closest('[data-instance-id]')`)의 `data-instance-id`를 적고, `m0`의 행이 있는 동안과 사라진 뒤로 나눈다. 사라진 뒤 10번을 누르면 끝내고 모두 100번을 넘지 않는다.
    - 첫 공격이 나가면 가짜 서버가 `roomId`가 같고 `m0`만 빠진 `world:room`을 보낸다.
    - 사라진 뒤에 누른 것이 10번 모두 `m1`의 `공격`인지 단언한다. 같은 점에 `m1`의 버튼이 있었으므로 24px 안으로 왔다는 확인이 된다. 나간 프레임은 `m0`의 공격이 사라지기 전에 누른 수만큼이고 `m1`의 공격은 없다.
    - `pause`로 쉰 뒤 같은 자리를 `page.touchscreen.tap`으로 누르면 `m1`의 공격이 하나 나간다.
  - [x] T3.3 — 켜기 전 코드에서 터치 App 테스트와 e2e가 실패하는 것을 보고 기록한다
    - 마우스 배치의 테스트는 켜기 전에도 통과한다. e2e는 `m1`의 `공격`이 그 자리에 온 것까지 통과하고 나간 프레임에서 실패해야 한다.
  - [x] T3.4 — GameScreen이 touch를 방 패널의 guardsTaps로 넘긴다
    - 출구 줄과 방 패널이 함께 받는 `roomProps`에 `guardsTaps: touch`를 넣고 `ExitRow`의 따로 적은 속성을 뺀다.
    - 머리 주석의 터치 배치 설명에 방 패널을 더한다.
  - [x] T3.5 — 전체 검증과 터치 e2e를 돌린다
    - 로컬에서는 아래 기준에 적은 e2e 파일만 지정해 돌린다. `layout.spec.ts`와, `resetStack`을 쓰는 `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`의 스펙은 돌리지 않는다. dev DB가 초기화될 수 있다. 파일을 지정하지 않은 `pnpm --filter client e2e`도 돌리지 않는다. 이것들은 CI가 본다.
    - 5173 포트에 다른 작업 폴더의 Vite가 떠 있으면 Playwright가 그것을 다시 써 다른 코드를 본다. 돌리기 전에 이 작업 폴더의 것인지 확인한다.
- **Completion Criteria**:
  - [x] 터치 App 테스트와 e2e가 켜기 전 코드에서 실패한 출력이 Story 보고서에 있다
  - [x] `pnpm --filter client exec vitest run src/App.roomPanelTapGuard.test.tsx src/App.suggestionCues.test.tsx src/App.exitTapGuard.test.tsx`가 통과한다
  - [x] 전부터 있던 테스트의 기대값이 그대로다. 커밋 전의 `git diff HEAD -- packages/client/src/App.suggestionCues.test.tsx`에는 도우미를 옮긴 것과 import만 있다
  - [x] `pnpm build`가 통과한다
  - [x] `pnpm type-check`가 통과한다
  - [x] `pnpm lint`가 통과한다
  - [x] `pnpm test`가 통과한다
  - [x] `pnpm deps:check`가 통과한다
  - [x] `pnpm knip`이 통과한다
  - [x] `pnpm --filter client exec playwright test roomPanelTapGuard.spec.ts exitTapGuard.spec.ts suggestionCues.spec.ts phoneKeyboard.spec.ts fightButtons.spec.ts connectionPlug.spec.ts regionMapPhone.spec.ts exitMap.spec.ts`가 통과한다
- **Done**: 71d81fac22989e4bce2a41ffa953b1e9ff21c03d
- **Commit**: `fix(client): 방 패널에서 누르던 자리로 온 다른 버튼을 막는다`
  ```
  공격을 이어 두드리다 몬스터가 쓰러지면 그 자리로 온 다른 몬스터를 공격했다.
  터치 배치에서 700ms 안에 같은 자리로 온 다른 일의 버튼은 보내지 않는다. (#559)
  ```

### [ ] Story 4: 화면 기준과 참조 문서를 맞춘다
- **Type**: config
- **Goal**: `DESIGN.md`와 `docs/specs/transport-shell.md`가 방 패널의 막음과 새 훅의 이름을 설명하게 한다.
- **Tasks**:
  - [ ] T4.1 — DESIGN.md에 방 패널의 막음을 적는다
    - "모바일"의 방 패널 설명에 막는 조건(700ms, 24px, 다른 일), 같은 일의 기준, 막힌 누름부터 다시 재기, 막지 않는 것(키보드, `지도`, `닫기`)을 적는다.
    - 추천 줄의 막는 때 목록에 있는 "`메뉴`로 연 패널은 막지 않는다"를, 연 직후에는 막지 않는다는 뜻으로 고치고 "모바일"의 규칙을 가리킨다.
  - [ ] T4.2 — transport-shell.md의 두드리던 손가락 표와 설명을 고친다
    - 표에 "방 패널의 출구, `공격`, `대화`, `주워`를 눌러 보낸 뒤 | 24px 안의 다른 일의 버튼" 줄을 더한다.
    - 표 아래에 같은 일의 기준, 기억이 패널 전체에서 하나이고 닫았다 열어도 남는 것, `지도`와 `닫기`는 막지도 기억하지도 않는 것을 적는다.
    - "방 패널을 여는 길"의 "`메뉴`로 연 패널은 바로 눌린다"를 첫 누름의 이야기로 한정한다.
  - [ ] T4.3 — transport-shell.md의 알려진 한계를 고친다
    - 마지막으로 보낸 자리만 지키므로 두 버튼을 번갈아 두드리면 먼저 누른 자리는 막지 않는다.
    - 누르기 직전에 행이 옮겨진 첫 누름은 막지 않는다.
    - 이름이 같은 몬스터가 여럿일 때 700ms를 쉬는 것이 답답한지는 실기기에서 확인하지 않았다.
  - [ ] T4.4 — transport-shell.md의 모듈 요약과 Decisions를 고친다
    - 모듈 요약: `GameScreen.tsx` 줄(방 패널에도 `guardsTaps`를 넘긴다), `ExitRow.tsx`·`useExitTapGuard.ts` 줄(새 이름과 함께 쓰는 곳), `e2e/roomPanelTapGuard.spec.ts` 줄 추가.
    - Decisions: 스펙 §4의 다섯 결정을 `(#559)`와 함께 옮긴다.
- **Completion Criteria**:
  - [ ] `grep -rnE 'useExitTapGuard|ExitPress' packages/client/src packages/client/e2e docs/specs DESIGN.md`는 0건이다(출력 없이 종료 코드 1)
  - [ ] `grep -n 'useStrayTapGuard' docs/specs/transport-shell.md`와 `grep -n 'roomPanelTapGuard.spec.ts' docs/specs/transport-shell.md`가 각각 1건 이상이다
  - [ ] `transport-shell.md`의 "두드리던 손가락" 표에 방 패널의 버튼을 눌러 보낸 뒤의 줄이 있고, 같은 일의 기준이 스펙 §3.1의 표와 같다
  - [ ] `DESIGN.md`의 "모바일"에 방 패널의 막음이 있고, `메뉴`로 연 패널을 전혀 막지 않는다는 문장이 두 문서에 남아 있지 않다
  - [ ] 스펙 §4의 다섯 결정이 모두 `transport-shell.md`의 Decisions에 있다
  - [ ] `git diff HEAD --stat -- packages`의 출력이 비어 있다(커밋 전에 본다)
- **Commit**: `docs(specs): 방 패널에서 누르던 자리의 막음을 적는다`
  ```
  DESIGN.md와 transport-shell에 막는 조건, 같은 일의 기준, 알려진 한계를 더하고
  훅의 새 이름을 맞춘다. (#559)
  ```
