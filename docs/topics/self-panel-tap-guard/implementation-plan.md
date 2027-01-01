# Implementation Plan: self-panel-tap-guard

## Overview

터치 배치의 `나 · 소지품` 패널에서, 이어 두드리던 손가락이 그 자리로 옮겨 온 다른 물건의 버튼에 떨어진 누름을 버린다. 방 패널(PR #583)이 쓰는 `useStrayTapGuard.ts`를 고치지 않고 `InventoryPanel`에서 부르며, 같은 일의 키를 버튼의 종류와 물건의 이름으로 만든다. 먼저 `InventoryPanel`에 선택 속성을 두고(Story 1), `SelfPanel`을 거쳐 `GameScreen`이 터치 배치에서 켜고(Story 2), 기준 문서를 맞춘다(Story 3). Story 1만으로는 화면의 동작이 바뀌지 않아 따로 커밋할 수 있다.

## Spec Reference
> Based on: `docs/topics/self-panel-tap-guard/spec.md`

## 코드에서 확인한 전제

- **행과 버튼**: 소지품 행은 `버려`, 그 뒤에 `마셔`/`읽어`/`사용`(`useVerb`가 있을 때)이고 착용 행은 `벗어`다. `소지품` 구역이 위, `착용 장비` 구역이 아래다.
- **이름**: `CarriedEntry`에는 `id`, `text`, `useVerb`만 있다. 묶음의 이름은 `groupAdjacentNames`가 주는 `group.name`이고 `InventoryItemView.name`과 같다. 착용 행의 이름은 `entry.item.name`이다.
- **메뉴와 패널**: 메뉴의 이름은 `소지품`, 패널의 id는 `self-panel`(`usePanelSheet.ts`의 `ELEMENT_ID`)이다.
- **서버 이벤트**: `{ type: 'inventory:snapshot', reason: 'entry', items }`(도우미 `inventorySnapshotEvent('entry', items)`)와 `{ type: 'inventory:removed', ids: ['<id>'] }`.
- **나가는 프레임**: `{ type: 'item:drink', objectId }`. `버려`는 `item:drop`, `벗어`는 `item:remove`, `읽어`는 `item:read`, `사용`은 `item:use`이고 모두 `objectId`를 싣는다.

### 같은 일의 키

| 버튼 | 키 | 이름을 얻는 곳 |
|---|---|---|
| `버려` | `drop:<이름>` | `CarriedEntry.name`(새 필드, `group.name`) |
| `마셔` | `drink:<이름>` | 위와 같다. 앞부분은 `useVerb` 값 그대로다 |
| `읽어` | `read:<이름>` | 위와 같다 |
| `사용` | `zap:<이름>` | 위와 같다 |
| `벗어` | `remove:<이름>` | `EquippedEntry.item.name` |

묶음 행의 글(`단검 2개`), `objectId`, 착용 행의 글(`머리 투구`)로는 키를 만들지 않는다. 개수가 줄거나 첫 물건이 바뀌면 같은 일이 다른 일로 보인다.

## Story List

### [x] Story 1: 소지품 구역에 누르던 자리의 막음을 둔다
- **Type**: tdd
- **Goal**: `InventoryPanel`이 선택 속성 `guardsTaps`를 받으면, 누르던 자리로 온 다른 일의 버튼의 누름을 버린다.
- **Tasks**:
  - [x] T1.1 — InventoryPanel.tapGuard.test.tsx에 막는 누름과 보내는 누름의 테스트를 쓴다
    - 새 파일 `packages/client/src/components/InventoryPanel.tapGuard.test.tsx`. 모양은 `RoomPanel.tapGuard.test.tsx`를 따른다: `alignClocks(0)`, `tapAt`·`enterAt`(`suggestionBar.testutil.tsx`), `makeItemView`(`inventoryFixtures.testutil.ts`), 보낸 일을 `마셔 p1`처럼 모으는 `renderPanel(first, guardsTaps?)`와 `show(next)`
    - `tapAt`은 이름으로 버튼 하나를 찾으므로, 한 화면에 이름이 같은 버튼이 하나뿐이게 소지품을 준다
    - 막는다(5000에 누르고 소지품을 바꿔 5100에 같은 자리를 누른다)

      | 먼저 누른 것 | 그 자리로 온 것 |
      |---|---|
      | `빨간 물약`의 `마셔` | `파란 물약`의 `마셔` |
      | `단검`의 `버려` | `방패`의 `버려` |
      | `투구`의 `벗어` | `갑옷`의 `벗어` |
      | `빨간 물약`의 `마셔` | 다른 물건의 `버려` |
      | `빨간 물약`의 `마셔` | 이름이 같은 `빨간 물약`의 `버려`(키에 종류가 드는지 본다) |
      | 두루마리의 `읽어` | 이름이 다른 두루마리의 `읽어` |
      | 막대의 `사용` | 이름이 다른 막대의 `사용` |
      | `단검`의 `버려` | 착용한 `투구`의 `벗어`(기억이 패널에서 하나인지 본다) |

    - 보낸다
      - 묶음 이어 쓰기: `빨간 물약` `[p1, p2, p3]` → `[p2, p3]` → `[p3]`에서 `마셔`를 세 번. `마셔 p1`, `마셔 p2`, `마셔 p3`이 모두 나간다
      - 묶음 이어 버리기: `단검` `[d1, d2]` → `[d2]`에서 `버려`를 두 번
      - 이름은 같고 부위가 다른 장비의 `벗어`: `염주`를 slot 3(목)에서 벗은 뒤 slot 16(쥔물건)의 `염주`
      - 첫 누름, 700ms에 누른 것, 옆과 아래로 24px 떨어진 것
      - 키보드로 누른 것. 그 뒤의 손가락 누름은 그대로 막는다
      - `guardsTaps`를 주지 않은 때
    - 경계: 699ms, 옆과 아래로 23px, `detail`이 2인 것은 막는다. 막은 누름부터 다시 잰다(5699, 6398에 막고 7098에 보낸다)
  - [x] T1.2 — 고치기 전 코드에서 막는 테스트가 실패하는 것을 본다
    - 실패해야 하는 것: "막는다"의 모든 줄, 막는 경계, 다시 재기, 키보드 테스트의 뒷부분. 모두 기대보다 더 많이 보내서 실패해야 한다
    - 전에도 통과하는 것: "보낸다"의 나머지. 지금 동작을 지키는 테스트라 RED의 근거로 세지 않는다
    - Vitest는 타입을 보지 않으므로 속성을 만들기 전에도 돌아간다
  - [x] T1.3 — InventoryPanel에 guardsTaps를 더하고 모든 행 버튼의 누름을 거른다
    - `InventoryPanelProps`에 `guardsTaps?: boolean`을 두고 기본값은 `false`로 한다
    - `useStrayTapGuard(guardsTaps)`는 `InventoryPanel`에서 한 번만 부르고 `CarriedSection`, `EquippedSection`, `ItemRow`로 내려 준다. 구역마다 부르면 기억이 나뉜다
    - `CarriedEntry`에 `name`을 더하고 `groupCarried`에서 `group.name`으로 채운다
    - `RowButton`에 `tapKey`를 더하고 `carriedButtons`와 `EquippedSection`이 위 표대로 만든다. `ItemRow`는 `isStrayTap(event, tapKey)`가 거짓일 때만 `onAction(objectId)`를 부른다
    - 콜백이 받는 값, 버튼의 차례와 이름, 클래스, DOM은 바꾸지 않는다
    - `useStrayTapGuard.ts`는 고치지 않는다
  - [x] T1.4 — 키를 잘못 만들면 테스트가 잡는지 확인하고 되돌린다
    - 키의 이름 자리를 잠깐 `entry.id`로, 다음에는 `entry.text`로 바꿔 묶음 이어 쓰기가 실패하는지 본다
  - [x] T1.5 — InventoryPanel.tsx의 머리 주석에 막음과 같은 일의 기준을 적는다
    - `RoomPanel.tsx`의 머리 주석처럼 쓴다. 터치 배치에서 켠다는 것, 종류와 이름이 같으면 같은 일이라는 것, `objectId`와 행의 글로 비교하지 않는 까닭, 키보드는 막지도 기억하지도 않는다는 것
- **Completion Criteria**:
  - [x] 구현 전에 T1.2의 막는 테스트가 실패한 출력을 확인했다
  - [x] T1.4에서 키를 `id`와 행의 글로 바꿨을 때 묶음 이어 쓰기 테스트가 실패한 것을 확인하고 되돌렸다
  - [x] `pnpm --filter client exec vitest run src/components/InventoryPanel`이 통과한다(새 파일과 지금 있는 세 파일)
  - [x] `pnpm --filter client type-check`와 `pnpm --filter client lint`가 통과한다
  - [x] `pnpm exec prettier --check packages/client/src/components/InventoryPanel.tsx packages/client/src/components/InventoryPanel.tapGuard.test.tsx`가 통과한다
  - [x] 커밋 전에 `git diff HEAD --stat --diff-filter=MD -- 'packages/client/*.test.ts' 'packages/client/*.test.tsx' 'packages/client/*.spec.ts'`의 출력이 비어 있다(지금 있는 테스트를 고치지 않았다)
  - [x] `git diff HEAD --stat -- packages/client/src/components/useStrayTapGuard.ts`의 출력이 비어 있다
- **Done**: b5bef2aea342ffaee6d83dab0c750d82c9167656
- **Commit**: `feat(client): 소지품 구역에 누르던 자리로 온 버튼의 막음을 둔다`
  ```
  선택 속성 guardsTaps가 참이면, 이어 두드리던 자리로 온 다른 일의 누름을 버린다.
  버튼의 종류와 물건의 이름이 같으면 같은 일이라 누를 때마다 보낸다.
  아직 켜는 곳이 없어 화면의 동작은 그대로다.

  (#559)
  ```

### [x] Story 2: 터치 배치의 소지품 패널에서 막음을 켠다
- **Type**: tdd
- **Goal**: 터치 배치에서만 소지품 패널의 막음이 켜지고, 실제 배치에서 다음 물약의 `마셔`가 나가지 않는다.
- **Tasks**:
  - [x] T2.1 — App.selfPanelTapGuard.test.tsx에 나간 프레임의 테스트를 쓴다
    - 새 파일 `packages/client/src/App.selfPanelTapGuard.test.tsx`. 모양은 `App.roomPanelTapGuard.test.tsx`를 따른다: `stubViewport(PHONE, { coarse: true })`, `alignClocks(1_000_000)`, `renderRoom(...)`, `pickMenu('소지품')`
    - `phoneKeyboard.testutil.tsx`의 `tapPanel`은 방 패널만 찾는다. `#self-panel` 안의 첫 버튼을 `detail: 1`로 누르는 함수를 이 파일에 둔다
    - 물약은 `useVerb: 'drink'`인 `빨간 물약`(`p1`)과 `파란 물약`(`p2`)이다. `마셔`를 누른 뒤 `emit(socket, { type: 'inventory:removed', ids: ['p1'] })`로 없앤다

      | 테스트 | 배선 전 |
      |---|---|
      | 터치: 100ms마다 열 번 더 눌러도 `item:drink` `p1` 하나뿐이고, 700ms를 쉬면 `p2`가 나간다 | 실패 |
      | 터치: `닫기`로 닫고 700ms 안에 메뉴로 다시 열어도 막는다. `닫기`는 바로 듣는다 | 실패 |
      | 터치: 이름이 같은 물약 셋을 이어 마시면 세 프레임이 모두 나간다 | 통과 |
      | 터치: 방 패널에서 `공격`을 누르고 `닫기`로 닫은 뒤(방 패널이 열린 동안에는 `메뉴`가 감춰진다) 700ms 안에 소지품 패널을 열어 `마셔`를 누르면 바로 나간다 | 통과 |
      | 마우스로 쓰는 좁은 창(`viewport.setCoarse(false)`): `p2`가 바로 나간다 | 통과 |

  - [x] T2.2 — selfPanelTapGuard.spec.ts에 실제 배치에서 이어 두드리는 e2e를 쓴다
    - 새 파일 `packages/client/e2e/selfPanelTapGuard.spec.ts`. 모양은 `roomPanelTapGuard.spec.ts`를 따른다: `hasTouch`, 390×664, `serveGame(page, ENTRY, ({ type }) => type === 'item:drink')`, `pickMenu(page, '소지품')`, `centerOf`, `pause`
    - `ENTRY`는 `session:entered`, `roomEvent(makeRoom())`, `inventorySnapshotEvent('entry', 물약들)`이다. `character:stats`는 보내지 않는다. 스탯이 한 줄의 대기 문구로 남아 첫 행이 스크롤 없이 보인다
    - 물약은 이름이 모두 다른 열 개(`p1`~`p10`)로 둔다. 길이가 같은 짧은 이름이라 행의 높이가 같다. 누르기 전과 첫 물약이 없어진 뒤에 모두 `#self-panel`의 내용이 패널보다 길고 `scrollTop`이 0인지 단언한다
    - 첫 물약 행의 `마셔`가 화면 안에 다 보이는지 본 뒤 가운데를 잰다
    - 페이지 안에서 100ms마다 `document.elementFromPoint(x, y)`에 `detail`이 1인 click을 보낸다. 첫 프레임을 받으면 `send({ type: 'inventory:removed', ids: ['p1'] })`을 보낸다. 없어진 뒤 열 번을 더 누르고, 모두 100번을 넘지 않는다
    - 행에는 물건을 가릴 data 속성이 없고 더하지도 않는다. 첫 물약이 남았는지는 `#self-panel`의 `li` 글에 `빨간 물약`이 있는지로, 누른 것은 `closest('button')`의 글과 `closest('li')`의 글로 가린다
    - 없어진 뒤의 누름이 모두 글이 `마셔`이고 행의 글이 `파란 물약 버려 마셔`인지 단언한다. 같은 좌표를 누르므로 이 단언이 다음 행의 버튼이 24px 안으로 왔다는 확인이다. 다른 것이 왔는데 프레임이 없어서 통과하는 일을 막는다
    - 나간 프레임은 없어지기 전에 누른 수만큼의 `{ type: 'item:drink', objectId: 'p1' }`뿐이다. `pause`로 쉰 뒤 `page.touchscreen.tap`으로 같은 자리를 누르면 `p2`가 하나 더 나간다
  - [x] T2.3 — 배선하기 전에 App 테스트와 e2e의 막는 테스트가 실패하는 것을 본다
    - App 테스트는 위 표의 "실패" 둘, e2e는 `p2`의 프레임이 나가서 실패해야 한다. 행의 글 단언에서 실패하면 배치를 잘못 짠 것이므로 테스트를 고친다
  - [x] T2.4 — SelfPanel과 GameScreen을 거쳐 터치 배치에서 guardsTaps를 켠다
    - `SelfPanelProps`의 `Pick`에 `'guardsTaps'`를 더한다. 나머지 속성은 이미 `InventoryPanel`로 펼쳐 넘긴다
    - `GameScreen`의 `<SelfPanel>`에 `guardsTaps={touch}`를 넘긴다
    - 주석을 맞춘다: `GameScreen.tsx` 머리의 "출구 줄과 방 패널이 누르던 자리로 온 다른 버튼을 막게 한다"에 소지품 패널을, `usePanelSheet.ts` 머리의 "`RoomPanel`이 막는다"에 `InventoryPanel`을 더한다
  - [x] T2.5 — 지정한 e2e와 전체 검증을 돌린다
    - 5173 포트에 다른 작업 폴더의 Vite가 떠 있으면 Playwright가 그것을 다시 써서 다른 코드를 본다. 먼저 `lsof -nP -iTCP:5173 -sTCP:LISTEN`으로 보고, 있으면 `lsof -a -p <pid> -d cwd`로 이 작업 폴더의 것인지 확인한다. 아니면 그것을 끄지 말고 알린 뒤 포트가 빌 때 돌린다
    - 파일을 지정하지 않고 e2e를 돌리지 않는다. `layout.spec.ts`와, `resetStack`을 쓰는 `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`는 dev DB를 초기화하므로 로컬에서 돌리지 않고 CI에 맡긴다
    - `gameMenu`와 `textSize`는 가짜 서버로 소지품 패널을 여는 스펙이라 함께 돌린다
- **Completion Criteria**:
  - [x] 배선 전에 T2.3의 실패한 출력을 확인했다
  - [x] `pnpm --filter client exec vitest run src/App.selfPanelTapGuard.test.tsx src/App.roomPanelTapGuard.test.tsx src/App.itemUse.test.tsx src/App.gameMenu.test.tsx`가 통과한다
  - [x] `pnpm --filter client exec playwright test e2e/selfPanelTapGuard.spec.ts e2e/roomPanelTapGuard.spec.ts e2e/exitTapGuard.spec.ts e2e/suggestionCues.spec.ts e2e/phoneKeyboard.spec.ts e2e/gameMenu.spec.ts e2e/textSize.spec.ts`가 통과한다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 통과한다
  - [x] `pnpm exec prettier --check packages/client/src/App.selfPanelTapGuard.test.tsx packages/client/e2e/selfPanelTapGuard.spec.ts packages/client/src/components/SelfPanel.tsx packages/client/src/components/GameScreen.tsx packages/client/src/components/usePanelSheet.ts`가 통과한다
  - [x] 커밋 전에 `git diff HEAD --stat --diff-filter=MD -- 'packages/client/*.test.ts' 'packages/client/*.test.tsx' 'packages/client/*.spec.ts'`의 출력이 비어 있다(지금 있는 테스트를 고치지 않았다)
- **Done**: 4dbc70c553467cc7eb536a6a3ecba94cc8f595cd
- **Commit**: `fix(client): 소지품 패널에서 누르던 자리로 온 다른 버튼을 막는다`
  ```
  물약의 마셔를 이어 두드리다 그 물약이 없어지면, 그 자리로 온 다른 물약을
  마시거나 다른 물건을 버렸다. 터치 배치에서는 700ms 안에 24px 안으로 온
  다른 일의 누름을 버린다. 같은 물건을 이어 쓰는 것은 누를 때마다 보낸다.

  (#559)
  ```

### [ ] Story 3: 기준 문서에 소지품 패널의 막음을 적는다
- **Type**: config
- **Goal**: `DESIGN.md`와 기준 문서가 소지품 패널의 막음, 같은 일의 기준, 결정을 설명한다.
- **Tasks**:
  - [ ] T3.1 — DESIGN.md의 "모바일"에 소지품 패널의 막음을 적는다
    - "터치 배치의 방 패널에서도 …" 항목 바로 뒤에 한 항목을 둔다: 막는 버튼(`버려`, `마셔`, `읽어`, `사용`, `벗어`), 700ms와 24px, 막힌 누름부터 다시 재기, 종류와 물건의 이름이 같으면 같은 일, 키보드나 보조 기술로 누른 것과 `닫기`는 막지 않음
  - [ ] T3.2 — transport-shell.md의 모듈 요약 줄을 맞춘다
    - `GameScreen.tsx`: `guardsTaps`를 넘기는 곳에 `SelfPanel`을 더한다
    - `ExitRow.tsx`·`useStrayTapGuard.ts`: 훅을 따로 부르는 곳에 소지품 패널(`InventoryPanel.tsx`)을 더한다
    - `InventoryPanel.tsx`: `guardsTaps`가 참이면 누르던 자리로 온 다른 일의 누름을 버린다는 문장과 절 참조를 더한다
    - `e2e/roomPanelTapGuard.spec.ts` 줄 뒤에 `e2e/selfPanelTapGuard.spec.ts` 줄을 둔다
  - [ ] T3.3 — transport-shell.md의 "두드리던 손가락" 표와 설명, 알려진 한계를 맞춘다
    - 표의 새 줄은 방 패널 줄 뒤, `숨어` 줄 앞에 둔다. 본문이 차례로 가리키는 줄은 첫째, 둘째, 셋째, 넷째뿐이라 그 뒤에 넣으면 어긋나지 않는다. 넣은 뒤 그 글을 다시 읽어 확인한다
    - 방 패널의 두 설명 항목 뒤에 한두 항목을 둔다: 종류와 이름이 같으면 같은 일, `id`와 행의 글로 비교하지 않는 까닭, 기억은 패널 전체에서 하나이고 닫았다 열어도 남으며 방 패널과는 따로, 키보드·보조 기술·`닫기`는 막지도 기억하지도 않음
    - 알려진 한계: "마지막으로 보낸 자리만 지킨다", "누르기 직전에 행이 옮겨진 첫 누름", "못 쓰는 버튼을 두드린 것은 세지 않는다"에 소지품 패널을 함께 적는다. 여러 물건을 이어 버리거나 장비를 이어 벗을 때 700ms가 답답한지 실기기에서 확인하지 않았다는 항목을 더한다
  - [ ] T3.4 — transport-shell.md의 Decisions에 스펙 §4의 다섯 결정을 옮긴다
    - 표의 끝에 다섯 줄을 `(#559)`를 붙여 둔다: 같은 일의 기준, 다른 물건의 `버려`, 다른 물건의 `벗어`, 방 패널과 나눈 기억, 터치 배치에만 두기
    - 이미 있는 "누르던 자리로 온 버튼을 가리는 훅: 출구 줄과 방 패널이 함께 쓴다" 줄에 소지품 패널을 더한다
  - [ ] T3.5 — items-equipment.md의 소지품 패널 버튼 설명에 막음을 덧붙인다
    - 제약사항의 "웹 클라이언트 송신 경로는 …" 문장 뒤에, 터치 배치에서 누르던 자리로 온 다른 물건의 버튼은 보내지 않는다는 한 문장과 `transport-shell.md`의 절 참조를 둔다
    - `world-view.md`와 `protocol-events.md`는 프레임과 필드만 설명하므로 고치지 않는다
- **Completion Criteria**:
  - [ ] `grep -n 'selfPanelTapGuard.spec.ts' docs/specs/transport-shell.md`가 한 줄 이상을 낸다
  - [ ] `grep -n 'InventoryPanel.tsx' docs/specs/transport-shell.md`에 훅의 요약 줄과 `InventoryPanel.tsx`의 요약 줄이 모두 나온다
  - [ ] "두드리던 손가락" 표에 소지품 패널의 줄이 있고, 본문의 "둘째와 넷째", "첫째와 셋째"가 고치기 전과 같은 줄을 가리킨다
  - [ ] Decisions에 스펙 §4의 다섯 결정이 모두 있다
  - [ ] `DESIGN.md`의 "모바일"과 `docs/specs/items-equipment.md`에 소지품 패널의 막음이 있다
  - [ ] `git diff HEAD --stat -- packages`의 출력이 비어 있다
- **Commit**: `docs(specs): 소지품 패널에서 누르던 자리의 막음을 적는다`
  ```
  같은 일은 버튼의 종류와 물건의 이름으로 정한다는 기준과 그 까닭,
  알려진 한계를 DESIGN.md와 기준 문서에 적는다.

  (#559)
  ```

## 위험과 대비

| 위험 | 대비 |
|---|---|
| 묶음의 첫 물건이 바뀔 때 막혀 회복 물약을 이어 마시지 못한다 | 키에 이름만 쓰고, `id`가 바뀌는 입력으로 컴포넌트와 App에서 본다. T1.4에서 잘못된 키를 테스트가 잡는지 확인한다 |
| e2e에서 다음 행이 올라오지 않았는데 막은 것처럼 통과한다 | 넘침, `scrollTop`, 누른 버튼과 행의 글을 모두 단언하고, 쉰 뒤 같은 자리에서 `p2`가 나가는지 본다 |
| 패널을 닫으면 기억이 사라진다 | 닫힌 패널은 `hidden`일 뿐 다시 마운트되지 않는다. App 테스트로 지킨다 |
