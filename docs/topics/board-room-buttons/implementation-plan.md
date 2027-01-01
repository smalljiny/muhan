# Implementation Plan: board-room-buttons

## Overview

방 정보의 `services`에 `board`를 더하고(프로토콜 99), 빈 입력줄의 추천에 `게시판`과 `써`를 둔다. 서버는 `게시판` 명령의 판정 `resolveBoard`를 그대로 불러 값을 정하므로 버튼이 있는 방과 명령이 통하는 방이 같다. Story 1이 공유 스키마와 서버와 와이어 문서를, Story 2가 클라이언트의 버튼과 e2e와 화면 문서를 맡고, 하나의 PR로 낸다.

## Spec Reference
> Based on: `docs/topics/board-room-buttons/spec.md`

## 코드에서 확인한 것과 정한 것

두 Story가 함께 기대는 것이다.

| 항목 | 내용 |
|---|---|
| 관찰자 플래그에서 보는 것 | `resolveBoard` → `findBoardItem` → `resolveRoomItem` → `isItemTargetable`은 관찰자 플래그에서 `PDINVI` 하나만 본다 |
| 두 벌 캐시 | `projectRoomBase(room, seesInvisible)`의 인자를 바꾸지 않는다. 안에서 `seesInvisible`이면 `PDINVI`만 켠 플래그(`F_SET('', PDINVI)`를 모듈 상수로 둔다), 아니면 `''`를 `resolveBoard`에 넘긴다 |
| 감지하는 사람인데 `seesInvisible`이 false인 방 | 방에 투명한 것이 하나도 없으면(`hasInvisibleContent`) 감지하는 사람도 false로 들어온다. 그 방에는 `OINVIS` 물건이 없어 두 플래그의 판정이 같다. 투명한 게시판은 `OSCENE`이어도 `hasInvisibleContent`가 세므로 두 벌로 갈린다 |
| 어긋남 방지 | 위의 두 사실이 나중에 깨지면 Story 1의 property (e)가 실패한다. 관찰자의 진짜 플래그로 부른 `resolveBoard`와 뷰를 견준다 |
| 순환 import | 없다. `world/roomView.ts` → `board/boardGates.ts` → `combat/constants.ts`(import 없음), `world/roomTargetResolvers.ts` → `hexFlags.ts`, `nameOrder.ts`, `occupantVisibility.ts`이고, 어느 것도 `roomView.ts`로 돌아오지 않는다 |
| Story 1의 타입 검사 | `services`의 값이 늘면 `SERVICE_COMMANDS`가 `board` 키를 요구한다. Story 1에서 `board: []`를 두고 Story 2에서 채운다. Story를 합치지 않는 까닭은 버튼의 시험을 따로 먼저 실패시키고 커밋을 서버와 화면으로 나누기 위해서다. 빈 목록이면 Story 1만으로는 화면이 바뀌지 않는다 |

### 시험의 표시

- **RED**: 고치기 전 코드에서 실패해야 한다. 적은 까닭으로 실패하는지 본 뒤 구현한다.
- **회귀**: 지금 코드에서도 통과한다. 구현이 깨뜨리지 않는지 본다.

### 로컬에서 돌리지 않는 e2e

`layout`, `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`는 dev DB를 초기화하므로 로컬에서 돌리지 않는다. CI의 e2e 작업에서 결과를 본다.

## Story List

### [x] Story 1: 방 정보의 시설에 게시판을 싣는다
- **Type**: tdd
- **Goal**: 두 방 정보(`world:room`과 봐 방 결과의 `view`)의 `services`에, 그 사람이 지금 `게시판` 명령을 쓸 수 있는 방이면 `board`를 싣는다.
- **Tasks**:
  - [x] T1.1 — 공유 스키마와 프로토콜 번호의 시험을 먼저 쓴다
    - `packages/shared/src/protocol/events.world.test.ts`: `services` 값 보존 표에 `['board']`와 `['shop', 'bank', 'post', 'board']`를 더한다. RED: enum에 `board`가 없어 parse가 던진다.
    - `packages/shared/src/protocol/infoEvents.test.ts`: `LOOK_VALID`의 `services: ['shop', 'bank', 'post']`에 `'board'`를 더한다. RED: 같은 까닭.
    - 모르는 값(`['inn']`)을 거부하는 기존 행은 그대로 둔다(회귀).
    - `version.test.ts`와 `index.test.ts`의 기대값을 99로 바꾼다. RED: 지금 값이 98이다.
  - [x] T1.2 — 공유 스키마에 board를 더하고 프로토콜을 99로 올린다
    - `packages/shared/src/protocol/roomView.ts`: `z.enum(['shop', 'bank', 'post', 'board'])`. 주석의 "관찰자와 상관없지만"을 고친다. 게시판은 `게시판` 명령이 통하는 사람에게만 있어 투명한 게시판이면 사람마다 다를 수 있다.
    - `packages/shared/src/protocol/version.ts`: 99와 이력 주석(`99 — board-room-buttons`). 구버전의 strict enum이 새 값을 거부하므로 올린다. 병합 직전 develop 값(98) + 1이며, 앞서면 develop + 1로 다시 매긴다.
    - `packages/client/src/commandLine/suggestions.ts`의 `SERVICE_COMMANDS`에 `board: []`를 둔다.
    - 서버는 `shared`를 빌드한 산출물로 읽으므로, 서버 시험을 돌리기 전에 `pnpm --filter shared build`를 한다.
  - [x] T1.3 — 서버 단위 시험과 property를 먼저 쓴다
    - `packages/server/src/world/roomView.services.test.ts`. 게시판 물건은 `makeItem`으로 만들고 키워드 `게시판`, `type` 100, `special` 4, 플래그 `OSCENE`을 기본으로 둔다.

      | 시험 | 기대 | 구분 |
      |---|---|---|
      | 게시판이 있는 방 | `services`는 `['board']`, `items`는 `[]` | RED |
      | 게시판이 둘인 방 | `['board']` | RED |
      | 방 3339의 모양(`type` 107, `special` 7) | `['board']` | RED |
      | 상점이면서 게시판이 있는 방, 네 시설을 모두 가진 방 | `['shop', 'board']`, `['shop', 'bank', 'post', 'board']` | RED |
      | 투명한 게시판, 한 투영기로 감지하는 사람과 못 하는 사람 | `['board']`, `[]` | RED(감지하는 쪽) |
      | 투명한 것이 없는 게시판 방, 감지하는 사람 | `['board']` | RED |
      | 게시판이 아닌 물건만 있는 방 | `[]` | 회귀 |
      | 키워드는 맞고 `type`이 표 밖(99)인 물건만 있는 방 | `[]` | 회귀 |
      | `type` 99인 물건이 진짜 게시판보다 앞에 있는 방 | `[]` | 회귀 |
      | 어두운 방, 실명한 관찰자의 게시판 방 | `[]`와 `obscured` | 회귀 |

      RED의 까닭은 모두 같다. 지금 `services`는 방 플래그만 보아 `board`가 나오지 않는다.
    - 같은 파일의 머리 주석에 게시판을 더한다. "투명체를 감지하는 관찰자와 아닌 관찰자에게 같은 값을 싣는다"는 방 플래그의 시설에 대한 것임이 드러나게 제목을 고친다.
    - `packages/server/src/world/roomView.property.test.ts`: `scenarioArb`에 게시판 물건 0~2개(`type`은 100, 107, 99 가운데 하나, 투명 여부, 늘 `OSCENE`)를 더하고 `roomOf`가 바닥에 놓는다. property (e)를 더한다. 가려지지 않은 뷰의 `services.includes('board')`는 관찰자의 진짜 플래그로 부른 `resolveBoard(room, flags, { requireSpecial: false }).ok`와 같다. RED: 게시판이 통하는 방에서 `board`가 없다. 기존 (a)는 게시판이 있는 가려진 방까지 보게 된다(회귀). 머리 주석에 (e)를 적는다.
  - [x] T1.4 — 실데이터와 출구 엿보기의 시험을 먼저 쓴다
    - `packages/server/src/ws/roomServices.realData.test.ts`: `gates`에 `board: resolveBoard(room, '', { requireSpecial: false }).ok`를 더하고, 명령과 값의 표에 `['게시판', 'board', 'board']`, 방의 수의 표에 `['board', 21]`을 더한다. 머리 주석에 `게시판`을 더한다. RED: 뷰에 `board`가 없어 21곳이 어긋나고 수가 0이다.
    - "시설을 둘 이상 가진 방이 없다"는 고치지 않는다(회귀).
    - `packages/server/src/ws/handlers/infoLook.test.ts`: 출구 너머의 게시판 방을 엿보면 `services: ['board']`다. RED: 지금은 `[]`다.
  - [x] T1.5 — 방 투영이 resolveBoard로 게시판을 정하게 한다
    - `packages/server/src/world/roomView.ts`: `projectRoomBase`의 `services`를 작은 함수로 뽑는다. `ROOM_SERVICES`의 플래그 시설 뒤에, `resolveBoard(room, 관찰자 플래그, { requireSpecial: false }).ok`이면 `'board'`를 붙인다. 관찰자 플래그는 위의 표대로다.
    - 키워드, `type`, 투명 판정을 이 파일에 다시 쓰지 않는다. `isItemHidden`과 `items`는 바꾸지 않는다.
    - `ROOM_SERVICES`의 주석(차례)과, 관찰자의 투명체 감지로 달라지는 것을 적은 머리 주석에 게시판을 더한다.
    - 통과한 뒤 관찰자 플래그를 늘 `''`로 바꿔 property (e)와 투명한 게시판의 시험이 실패하는지 보고 되돌린다.
  - [x] T1.6 — 와이어와 방 정보의 기준 문서를 고친다
    - `docs/specs/protocol-events.md`: `world:room`의 모양에 적힌 `services: ('shop' | 'bank' | 'post')[]`, 그리고 "`services`(v98, #559)는"으로 시작하는 항목. `board`(v99)의 규칙, 차례, "보는 사람과 상관없이 같지만"을 고친다.
    - `docs/specs/protocol-history.md`: 맨 위에 `98 → 99` 항목.
    - `docs/specs/transport-protocol.md`: "`PROTOCOL_VERSION = 98`"을 99로.
    - `docs/specs/world-view.md`: 페이로드 표의 `services` 행. 값의 종류, `게시판` 명령과 같은 판정, 게시판 21곳, 둘 이상 가진 방이 없음, 투명한 게시판이면 보는 사람에 따라 다를 수 있음(기준 월드에는 없다). "**감지 관찰자의 표시 범위**" 문단에 투명한 게시판의 `board`를 더한다.
    - `docs/specs/bulletin-boards.md`: "게시판은 기준 월드의 23개 방에 놓인 방 바닥 아이템"을 바로잡는다. 게시판 23개가 21개 방에 있다(방 3328과 3349에 둘씩). 괄호 안의 `special`과 `type` 설명은 남긴다.
  - [x] T1.7 — 저장소 전체의 검사를 돌린다
- **Completion Criteria**:
  - [x] T1.1, T1.3, T1.4의 RED 시험이 구현 전에 적은 까닭으로 실패한 것을 확인했다
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.world.test.ts src/protocol/infoEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts`가 통과한다
  - [x] `pnpm --filter shared build && pnpm --filter server exec vitest run src/world/roomView.services.test.ts src/world/roomView.property.test.ts src/world/roomView.test.ts src/ws/roomServices.realData.test.ts src/ws/handlers/infoLook.test.ts src/board/boardGates.test.ts`가 통과한다
  - [x] 기준 월드의 모든 방에서 `board`가 있는지와 `resolveBoard`의 통과가 같고 21곳이며, 시설을 둘 이상 가진 방이 없다는 단언이 고치지 않은 채 통과한다
  - [x] 관찰자 플래그를 늘 `''`로 바꾸면 property (e)가 실패하는 것을 확인하고 되돌렸다
  - [x] `pnpm deps:check`가 통과한다(순환 import 없음)
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test && pnpm knip`이 통과한다
  - [x] `pnpm exec prettier --check packages/shared/src/protocol/roomView.ts packages/shared/src/protocol/version.ts packages/shared/src/protocol/version.test.ts packages/shared/src/protocol/index.test.ts packages/shared/src/protocol/events.world.test.ts packages/shared/src/protocol/infoEvents.test.ts packages/server/src/world/roomView.ts packages/server/src/world/roomView.services.test.ts packages/server/src/world/roomView.property.test.ts packages/server/src/ws/roomServices.realData.test.ts packages/server/src/ws/handlers/infoLook.test.ts packages/client/src/commandLine/suggestions.ts`가 통과한다
  - [x] `grep -c 'PROTOCOL_VERSION = 99' docs/specs/transport-protocol.md`가 `1`을 낸다
  - [x] `grep -n '98 → 99' docs/specs/protocol-history.md`가 한 줄을 내고, 그 줄이 이력의 첫 항목이다
  - [x] `grep -n '기준 월드의 23개 방에 놓인' docs/specs/bulletin-boards.md`가 출력 없이 종료 코드 1로 끝난다
- **Done**: 75070dc35cac9d09ad76844e6e08e517c7e4624b
- **Commit**: `feat(server): 방 정보의 시설에 게시판을 싣는다`
  ```
  services의 값에 board를 더한다. 게시판 명령과 같은 판정을 써서, 명령이
  통하는 방에만 있다. 투명한 게시판은 투명체를 감지하는 사람에게만 있다.

  구버전의 strict enum이 새 값을 거부하므로 프로토콜을 99로 올린다.

  Refs #559
  ```

### [ ] Story 2: 게시판이 있는 방에 게시판과 써 버튼을 둔다
- **Type**: tdd
- **Goal**: 게시판이 있는 방의 빈 입력줄에 `게시판`과 `써`가 있고, 누르면 그 글을 친 것과 같다.
- **Tasks**:
  - [ ] T2.1 — 추천의 시험을 먼저 쓴다
    - `packages/client/src/commandLine/suggestions.test.ts`의 `시설의 명령`: 표에 게시판 방 `['board']` → `게시판`, `써`를 더하고, `ALL`에 `board`를 더해 모두 가진 방의 차례를 `품목`, `잔액`, `보관물`, `편지받기`, `게시판`, `써`로 바꾼다. RED: `board`의 명령이 빈 목록이다. "이름은 그대로 셋까지", "글이 있으면 없다", "가려진 방이면 없다"도 `ALL`로 게시판을 함께 본다(회귀).
    - `packages/client/src/commandLine/suggestions.property.test.ts`: `SERVICES`에 `board`를 더하고, 빈 입력줄에 `게시판`이나 `써`가 나온 수를 따로 센다. RED: 한 번도 나오지 않아 `expectAllSeen`이 실패한다. 두 글이 명령으로 풀리는지는 기존 단언이 본다.
    - `suggestions.more.test.ts`는 고치지 않는다. 이름의 상한은 시설의 종류와 상관없고 상점의 시험이 이미 본다.
  - [ ] T2.2 — 버튼을 누르는 App 시험을 먼저 쓴다
    - `packages/client/src/App.roomServices.test.tsx`의 `BUTTONS`에 `['게시판', 'board', { type: 'board:list' }]`과 `['써', 'board', { type: 'board:compose' }]`를 더한다. 두 배치에서 나가는 프레임과 명령 줄, 넓은 화면에서 글을 친 것과 같은지를 함께 본다. RED: 버튼이 없다.
    - 방을 옮기면 사라지는 시험을 상점과 게시판의 표로 바꾼다. 게시판 행은 RED: 옮기기 전에 버튼이 없다.
    - 글이 없는 게시판(`{ type: 'board:listing', entries: [] }`)을 받은 뒤 추천의 `써`를 누르고 `{ type: 'board:composing' }`을 받으면 `내용` 칸이 열린다. 두 배치에서 본다. RED: 누를 `써`가 없다. 글쓰기 칸이 열린 동안과 `그만두기`는 `App.board.test.tsx`가 이미 본다.
    - 머리 주석에 게시판을 더한다.
  - [ ] T2.3 — 좁은 화면의 e2e를 먼저 쓴다
    - `packages/client/e2e/roomServices.spec.ts`: 같은 `CROWD`의 게시판 방(`roomId` 4, `services: ['board']`)으로 글자 크기마다 시험 하나를 더한다. 폭은 390px이고 싸우지 않는다.
    - 세 크기 모두: 줄을 밀지 않은 채(`scrollLeft` 0) `게시판`의 상자가 줄 안에 다 있고, `expectTouchable`을 통과하며, 누르면 프레임이 `[{ type: 'board:list' }]`다.
    - 보통과 크게만: 흐린 자리 24px 앞에 다 있다. `더 크게`에서는 이 단언을 하지 않고 까닭을 주석에 적는다.
    - `expectClear`는 줄의 끝에서 뺄 폭을 받게 넓혀 함께 쓴다. 상점과 은행의 단언은 그대로다.
    - RED: 버튼이 없어 보이기를 기다리다 실패한다.
  - [ ] T2.4 — 시설 명령 표에 게시판과 써를 채운다
    - `packages/client/src/commandLine/suggestions.ts`: `board: ['게시판', '써']`. 머리 주석의 "상점, 은행, 우체국이면"에 게시판을 더한다. 새 콜백이나 버튼 종류를 만들지 않는다.
  - [ ] T2.5 — 390px에서 버튼의 자리를 재고 스펙의 셈과 견준다
    - 세 크기에서 `게시판`과 `써`의 오른쪽 끝과 줄의 끝을 잰다. 재려고 더한 출력은 커밋 전에 지운다.
    - 스펙의 셈: `게시판`의 끝은 보통 약 260px, 크게 약 276px, 더 크게 약 292px. 줄의 끝은 314, 310, 306px. 흐린 자리의 시작은 290, 286, 282px.
    - T2.3의 단언이 실패하거나 잰 값이 셈과 5px 넘게 다르면, 단언을 바꾸지 말고 멈춰 hub에 값을 알린다. 5px 안의 차이는 셈의 어림이므로 잰 값을 문서에 적고 이어 간다.
  - [ ] T2.6 — 화면의 기준 문서를 고친다
    - `docs/specs/transport-shell.md`
      - "**시설의 명령**" 아래의 표에 `board` | `게시판`, `써`.
      - `e2e/roomServices.spec.ts`를 설명하는 항목에 게시판.
      - 알려진 한계 "방을 옮겨 시설의 명령이 나타나거나 사라지면": "모두 돈과 물건을 바꾸지 않는다"는 두 명령에도 맞다. 다만 `써`는 글쓰기 칸을 열고, 방의 다른 사람에게 `게시판`은 `게시판을 봅니다.`, `써`는 `게시판에 글을 씁니다.`를 알린다고 더한다. 은행 계좌의 단서는 남긴다.
      - 알려진 한계 "390px 폭의 터치 배치에서 싸우지 않을 때, 은행의 `보관물`은": T2.5에서 잰 `게시판`과 `써`의 값.
      - 결정 "시설의 명령: 대상 없이 쓰는 것만 버튼으로 둔다(#559)"의 "네 명령 모두"를 고친다. 게시판의 명령은 가진 것을 바꾸지 않고, `써`는 칸을 열 뿐이며 글은 `올리기`나 마침표 줄로 끝내야 올라간다.
      - 결정 행 둘을 더한다. 글이 없는 게시판에는 표가 없어 `써`를 버튼으로 둔다. `글삭제`와 `읽어`는 번호가 있어야 해서 두지 않는다.
    - `DESIGN.md`
      - 추천 버튼의 표에서 "비어 있음" 행의 시설의 명령에 게시판의 `게시판`과 `써`.
      - "아직 만들지 않은 추천"의 "비어 있음, 게시판·우체국" 행을 우체국의 `편지삭제`만 남긴다.
      - "지금 데이터와의 차이"에서 "게시판의 추천(`게시판`, `써`)" 행을 지운다.
  - [ ] T2.7 — 저장소 전체의 검사와 허용된 e2e를 돌린다
- **Completion Criteria**:
  - [ ] T2.1, T2.2, T2.3의 RED 시험이 구현 전에 적은 까닭으로 실패한 것을 확인했다
  - [ ] `pnpm --filter client exec vitest run src/commandLine/suggestions.test.ts src/commandLine/suggestions.property.test.ts src/commandLine/suggestions.more.test.ts src/App.roomServices.test.tsx src/App.board.test.tsx`가 통과한다
  - [ ] `pnpm --filter client exec playwright test e2e/roomServices.spec.ts e2e/suggestionBar.spec.ts e2e/suggestionCues.spec.ts e2e/overflowFade.spec.ts e2e/leakCheck.spec.ts`가 통과한다
  - [ ] 폭 390px, 세 글자 크기에서 `게시판`의 상자가 줄 안에 다 있고, 보통과 크게에서는 흐린 자리 앞에 다 있다는 단언이 e2e에 있다
  - [ ] 잰 값이 `docs/specs/transport-shell.md`의 알려진 한계에 세 크기 모두 적혀 있다
  - [ ] `pnpm build && pnpm type-check && pnpm lint && pnpm test && pnpm knip && pnpm deps:check`가 통과한다
  - [ ] `pnpm exec prettier --check packages/client/src/commandLine/suggestions.ts packages/client/src/commandLine/suggestions.test.ts packages/client/src/commandLine/suggestions.property.test.ts packages/client/src/App.roomServices.test.tsx packages/client/e2e/roomServices.spec.ts`가 통과한다
  - [ ] `grep -nE '게시판의 추천\(|비어 있음, 게시판·우체국' DESIGN.md`가 출력 없이 종료 코드 1로 끝난다
  - [ ] `grep -n '네 명령 모두' docs/specs/transport-shell.md`가 출력 없이 종료 코드 1로 끝난다
- **Commit**: `feat(client): 게시판이 있는 방에 게시판과 써 버튼을 둔다`
  ```
  빈 입력줄의 추천에서 소지품과 도움말 사이에 둔다. 누르면 그 글을 친 것과
  같다. 글이 없는 게시판에는 표가 없어 써를 누를 곳이 없었다.

  Refs #559
  ```

## 위험과 대응

| 위험 | 대응 |
|---|---|
| 서버 시험이 옛 `shared` 산출물을 읽어 엉뚱한 까닭으로 실패하거나 통과한다 | 서버 시험 앞에 `pnpm --filter shared build`를 둔다 |
| 기다리는 동안 develop의 프로토콜 번호가 오른다 | develop을 병합하고 develop + 1로 다시 매긴다. 고칠 곳은 `version.ts`, `version.test.ts`, `index.test.ts`, `transport-protocol.md`, `protocol-history.md`와, `protocol-events.md`의 v99다 |
| 글자 크기나 글꼴의 차이로 `게시판`의 자리가 셈과 다르다 | T2.5의 기준(단언 실패 또는 5px 넘는 차이)에 걸리면 멈추고 hub에 알린다 |
| 로컬에서 돌리지 않은 e2e가 버튼이 늘어 깨진다 | CI의 e2e 결과를 병합 전에 본다 |
