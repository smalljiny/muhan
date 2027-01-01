# Implementation Plan: room-service-buttons

## Overview

두 방 정보(`world:room`과 봐 방 결과의 `view`)에 그 방의 시설 목록 `services`를 싣고, 웹 클라이언트가 그것으로 빈 입력줄의 추천에 `품목`, `잔액`, `보관물`, `편지받기`를 둔다. 휴대폰에서 상점, 은행, 우체국에 들어갔을 때 입력줄을 열지 않고 첫 명령을 누를 수 있게 하려는 것이다. 명령의 판정과 결과는 바꾸지 않는다.

Story는 둘이다. `services`는 strict 스키마의 필수 필드라 shared, server와 client의 시험 자료를 한 커밋에서 고쳐야 타입 검사와 시험이 통과한다. 그래서 와이어 전체가 Story 1이고, 화면의 변화가 Story 2다. Story 2는 Story 1에 의존한다.

## Spec Reference
> Based on: `docs/topics/room-service-buttons/spec.md`

## Story List

### [x] Story 1: 방 정보에 시설의 목록을 싣는다
- **Type**: tdd
- **Goal**: 두 방 정보에 필수 필드 `services`가 스펙 §3.1의 규칙대로 있고, 그 값이 서버 명령의 방 검사와 기준 월드의 모든 방에서 같다.
- **Tasks**:
  - [x] T1.1 — Write failing shared schema tests for services
    - `packages/shared/src/protocol/events.world.test.ts`: `baseRoom`과 전체 필드 사례에 `services: []`를 더한다. 필수 필드의 목록에 `services`를 더하고 주석의 `9필드`를 10으로 고친다. `[]`, `['shop']`, `['bank']`, `['post']`, `['shop', 'bank', 'post']`가 값을 보존하는 사례와, `['inn']`, `[null]`, `'shop'`, `null`을 거부하는 사례를 더한다
    - `packages/shared/src/protocol/infoEvents.test.ts`: `ROOM_VIEW`와 빈 방 사례에 `services: []`를 더한다. `LOOK_VALID`에 세 값을 실은 방을, `LOOK_INVALID`에 모르는 값과 `undefined`를 더한다
    - `packages/shared/src/protocol/version.test.ts`, `index.test.ts`: 기대값을 98로 고친다
  - [x] T1.2 — Write failing server tests for room view services
    - 새 파일 `packages/server/src/world/roomView.services.test.ts`. 형식은 `roomView.trainingClass.test.ts`를 따른다
    - 플래그마다 값 하나, 시설이 없는 방은 `[]`, 셋을 함께 가진 방은 `['shop', 'bank', 'post']`, `RPAWNS`와 `RREPAI`만 있는 방은 `[]`
    - 투명체를 감지하는 관찰자와 아닌 관찰자에게 같은 값
    - 셋을 함께 가진 방이 어두울 때(`RDARKR`)와 관찰자가 실명일 때(`PBLIND`) 모두 `[]`
    - `packages/server/src/world/roomView.property.test.ts`: 시나리오에 시설 비트 셋의 부분집합을 더해 `roomOf`의 flags에 넣고, (a)의 기대값에 `services: []`를 더한다. 파일 머리의 내용 필드 설명도 고친다
    - `packages/server/src/ws/handlers/infoLook.test.ts`: 출구 너머의 상점(`RSHOPP`)을 엿본 결과의 `view.services`가 리터럴 `['shop']`인 사례를 더한다. 기대값을 `viewOf`로 만들면 투영기의 잘못을 찾지 못한다
  - [x] T1.3 — Write a failing real-data test against the command gates
    - 새 파일 `packages/server/src/ws/roomServices.realData.test.ts`. `loadWorldGraph()`의 모든 방을 한 번씩 본다
    - `shop`이 있는지 = `checkShopGates('pre', { action: 'list', roomFlags, stockRoom: graph.get(roomId + 1), actorFlags: '', inventory: [] }).ok`
    - `bank`가 있는지 = `checkBankGoldGates({ action: 'balance', roomFlags, gold: 0 }).ok` = `checkBankListGates({ roomFlags }).ok`
    - `post`가 있는지 = `checkPostOffice(roomFlags, 'read').ok`
    - 어두운 방이 가려지면 대조가 어긋난다. `makeRoomViewSources`의 `resolveSightTraits`에 `charClass: SIGHT_CARETAKER_CLASS`(`world/roomSight.ts`)를 주어 모든 방을 보는 관찰자로 투영하고, 모든 뷰의 `obscured`가 없는 것도 단언한다
    - 빈 비교로 통과하지 않게 시설마다 방의 수가 17, 2, 1인 것을 단언한다. 시설을 둘 이상 가진 방이 없는 것도 단언한다
    - 어긋난 방의 번호를 배열로 모아 `[]`와 견준다. 방마다 `it`을 만들지 않는다
  - [x] T1.4 — Run the new tests and confirm they fail before the change
    - 아래 완료 기준의 shared와 server 시험 명령을 제품 코드를 고치기 전에 돌리고, 실패한 시험의 이름과 까닭을 Story 보고에 적는다
  - [x] T1.5 — Add services to roomViewShape and raise the protocol version
    - `packages/shared/src/protocol/roomView.ts`: `services: z.array(z.enum(['shop', 'bank', 'post']))`를 `trainingClass` 뒤에 둔다. 차례, 거듭 없음, 가려진 방에서 빈 배열이라는 규칙을 주석에 적고 `obscured` 주석의 내용 필드에 더한다. 차례와 중복은 서버가 지키고 스키마로 검사하지 않는다
    - `packages/shared/src/protocol/version.ts`: 98과 이력 주석. 병합 직전에 develop의 값이 97이 아니면 develop + 1로 다시 매긴다
    - `packages/shared/src/protocol/worldEvents.ts`: 방 통지 주석의 싣는 것에 시설을 더한다
  - [x] T1.6 — Project services in projectRoomBase and obscuredView
    - `packages/server/src/world/roomView.ts`: 플래그와 값의 짝을 스펙의 표 차례로 둔 상수 하나와 `hasFlag`로 정한다. 플래그는 `world/roomFlags.ts`의 `RSHOPP`, `RBANK`, `RPOSTO`다
    - `obscuredView`는 `services: []`다. 창고 방이 있는지는 보지 않는다
    - 내용 필드를 나열한 같은 파일의 주석(게이트 설명, `projectRoomBase`, `obscuredView`, `createRoomViewProjector`)에 시설을 더한다
  - [x] T1.7 — Add services: [] to every existing room fixture and expectation
    - server: `world/roomView.test.ts`(2곳), `ws/combatWiring.test.ts`, `ws/fsm/liveWorldEntry.test.ts`, `ws/fsm/sessionFsm.test.ts`, `ws/handlers/follow.testutil.ts`, `ws/handlers/go.response.test.ts`, `ws/handlers/infoLook.test.ts`, `ws/handlers/move.sight.test.ts`, `ws/handlers/move.testutil.ts`, `ws/handlers/recall.sight.test.ts`, `ws/liveWorldBinding.test.ts`(3곳), `ws/roomChangedNotifier.test.ts`. 모두 `packages/server/src/` 아래다
    - client: `test/roomFixtures.testutil.ts`(`makeRoom`, `makeEmptyRoom`), `App.info.test.tsx`, `components/GameLog.multiline.test.tsx`, `components/describeInfoEvent.test.ts`, `transport/errorLifetime.test.ts`. 모두 `packages/client/src/` 아래다
    - `test/roomFixtures.testutil.ts`와 `transport/wsClient.room.test.ts`의 주석에 적은 `9필드`를 10으로 고친다
    - 더하는 것은 이 필드뿐이다. 다른 단언은 그대로 둔다
  - [x] T1.8 — Update the protocol and world view documents
    - `docs/specs/protocol-events.md`: `world:room`의 모양, `trainingClass` 아래에 `services`(v98, #559) 설명, `obscured`의 빈 값 설명, 봐 방 결과의 `roomViewShape` 필드 목록
    - `docs/specs/protocol-history.md`: 맨 위에 `97 → 98`
    - `docs/specs/transport-protocol.md`: `PROTOCOL_VERSION = 97`을 98로 고친다. 이 문서가 번호를 올릴 때 함께 고치라고 정한다
    - `docs/specs/world-view.md`: 페이로드 표의 `services` 행과 `obscured` 행, 감지 관찰자와 수신자별 빌더 문단의 캐시 대상, §광원·실명 게이트의 가려진 뷰
- **Completion Criteria**:
  - [x] T1.4에서 새 시험이 고치기 전 코드에서 실패한 것을 Story 보고에 적었다
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.world.test.ts src/protocol/infoEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts`가 통과한다
  - [x] `pnpm --filter shared build` 뒤에 `pnpm --filter server exec vitest run src/world/roomView.services.test.ts src/world/roomView.property.test.ts src/world/roomView.test.ts src/ws/roomServices.realData.test.ts src/ws/handlers/infoLook.test.ts`가 통과한다(server 시험은 `shared`를 `dist`에서 읽는다)
  - [x] 기준 월드의 모든 방에서 `shop`, `bank`, `post`가 있는지와 `품목`, `잔액`, `보관물`, `편지받기`의 방 검사가 통과하는지가 같다(`roomServices.realData.test.ts`)
  - [x] `pnpm turbo run build type-check lint test`가 통과한다
  - [x] `pnpm deps:check`와 `pnpm knip`이 통과한다
  - [x] `grep -n 'PROTOCOL_VERSION = 98' packages/shared/src/protocol/version.ts docs/specs/transport-protocol.md`가 두 파일에서 한 줄씩 나온다
  - [x] `grep -n '^- 97 → 98' docs/specs/protocol-history.md`가 한 줄 나오고, `grep -c 'services' docs/specs/protocol-events.md docs/specs/world-view.md`의 두 수가 모두 1 이상이다
  - [x] `{ git diff --name-only HEAD -- '*.ts' '*.tsx'; git ls-files --others --exclude-standard -- '*.ts' '*.tsx'; } | xargs pnpm exec prettier --check`가 커밋하기 전에 통과한다
- **Done**: b3a8f660b66edde1b49080a44166b19cb0a24196
- **Commit**: `feat(server): 방 정보에 상점, 은행, 우체국인지를 싣는다`
  ```
  클라이언트는 방이 상점인지 몰라 그 방의 명령을 버튼으로 보일 수 없었다.
  world:room과 봐 방 결과에 필수 필드 services를 더한다. 방 플래그로 정하고,
  가려진 방에서는 빈 배열이다.

  strict 스키마의 필수 필드라 구버전과 서로 거부하므로 프로토콜을 98로 올린다.

  Refs #559
  ```

### [ ] Story 2: 빈 입력줄의 추천에 시설의 명령을 둔다
- **Type**: tdd
- **Goal**: 상점, 은행, 우체국에서 빈 입력줄의 추천에 그 시설의 명령이 있어 누르면 그 글을 친 것과 같고, `mail` 안내의 터치 글이 그 버튼을 알린다.
- **Tasks**:
  - [ ] T2.1 — Write failing suggestion rule tests for room services
    - `packages/client/src/commandLine/suggestions.test.ts`: `World`에 선택 필드 `services`를 더한다. 시설마다 `봐`, `소지품`, 시설의 명령, `도움말`, 이름의 차례인지 `toStrictEqual`로 본다. 은행은 `잔액`, `보관물`의 차례다. 셋을 함께 가진 방은 `품목`, `잔액`, `보관물`, `편지받기`의 차례다
    - 같은 파일: 시설이 있는 방에서도 이름이 셋까지 나온다. 글이 있으면(이름을 고른 글, 문장, `!`로 시작하는 글) 시설의 명령이 없다
    - `packages/client/src/commandLine/suggestions.more.test.ts`: `World`에 `services`를 더하고, 상점에서 대상이 셋이면 `null`, 넷이면 `room`인지 본다
    - `packages/client/src/commandLine/suggestions.property.test.ts`: 생성하는 방에 `services`의 부분집합을 더한다. `run의 글은 늘 명령으로 풀린다`가 시설의 명령도 보게 되며, 시설이 있는 빈 입력줄이 나왔는지를 `seen`으로 센다
    - 시설이 없는 방의 기존 기대값은 고치지 않는다
  - [ ] T2.2 — Write failing App tests for pressing the service buttons
    - 새 파일 `packages/client/src/App.roomServices.test.tsx`. 넓은 화면과 터치 배치(`stubViewport(PHONE, { coarse: true })`)에서 모두 본다
    - 버튼마다 나가는 프레임을 리터럴로 본다. `품목`은 `{ type: 'item:shop', action: 'list' }`, `잔액`은 `{ type: 'item:bank', action: 'balance' }`, `보관물`은 `{ type: 'item:bank', action: 'list' }`, `편지받기`는 `{ type: 'mail:read' }`다. 로그의 명령 줄은 버튼의 글과 같다
    - 넓은 화면에서 누른 것과 같은 글을 친 것의 프레임과 명령 줄이 같다. 방법은 `App.suggestions.test.tsx`의 `traceOf`를 따른다
    - 상점에서 시설이 없는 방으로 옮기면 `품목`이 사라진다
    - 터치 배치의 상점에서 대상이 넷이면 이름 셋 뒤에 `더 보기`가 있다
  - [ ] T2.3 — Write failing tests for the mail touch tip
    - `packages/client/src/components/firstTimeTips.test.ts`: `TIPS`의 `mail` 터치 글의 기대값을 고친다. `TOUCH_BUTTONS.mail`을 `['편지받기']`로 바꾸고 `TOUCH_COMMANDS`에서 `mail` 줄을 뺀다. 터치가 아닌 글의 기대값과 `COMMANDS`는 그대로 둔다
    - `packages/client/src/App.firstTimeTips.test.tsx`의 `안내에 적은 버튼이 실제로 있다`: `입력`은 `tell`에서만 본다. `services: ['post']`인 방에서 `편지받기` 버튼을 찾아 `mail`의 글에 따옴표로 적혔는지 본다
  - [ ] T2.4 — Write a failing fake-server e2e for the shop button on a phone
    - 새 파일 `packages/client/e2e/roomServices.spec.ts`. `serveGame`으로 가짜 서버를 쓰고 `test.use({ hasTouch: true })`, 폭 390px이다
    - 시설이 없는 방으로 들어가 `품목`이 없는 것을 본 뒤 `send`로 상점을 보낸다. 상점에는 이름 버튼이 셋 나오게 대상을 둔다
    - 추천 줄(`이어 쓸 말`)의 `scrollLeft`가 0인 채로 `품목`의 상자가 줄의 상자 안에 다 있는지 먼저 잰다. `expectTouchable`은 스크롤한 뒤에 재므로 이 검사보다 뒤에 쓴다
    - 누르면 나간 `item:shop` 프레임이 `{ type: 'item:shop', action: 'list' }` 하나다
    - `packages/client/e2e/firstTimeTips.spec.ts`의 `TOUCH_TIP_TEXTS`에서 `mail`의 글을 고친다
  - [ ] T2.5 — Run the new tests and confirm they fail before the change
    - 아래 완료 기준의 client 시험과 e2e 명령을 제품 코드를 고치기 전에 돌리고, 실패한 시험의 이름과 까닭을 Story 보고에 적는다
  - [ ] T2.6 — Add service commands to the blank-line suggestions
    - `packages/client/src/commandLine/suggestions.ts`: 시설의 종류마다 명령의 글을 둔 상수 하나를 더하고, `forBlank`가 `소지품` 뒤, `HELP` 앞에 `run(글, 글)`로 넣는다. 상수의 키는 `RoomState['services'][number]`로 묶어 종류가 늘면 타입 검사가 빠진 것을 잡게 한다
    - 방이 없으면 시설도 없다. 새 콜백, 버튼 종류, `SuggestionBar`의 변경은 없다
  - [ ] T2.7 — Change the mail touch tip text
    - `packages/client/src/components/firstTimeTips.ts`: `우체국에 가서 '편지받기' 버튼을 누르면 읽을 수 있습니다`. `text`는 그대로 둔다
  - [ ] T2.8 — Update the client specification and DESIGN.md
    - `docs/specs/transport-shell.md` §추천: 입력줄에 따른 추천 표의 `비어 있음` 줄, 시설마다의 버튼 표, 가려진 방에는 없고 글로 치면 지금처럼 된다는 것
    - 같은 문서 §처음 생긴 일의 안내: `mail`의 터치 글, 시험이 보는 버튼 이름의 목록에 `편지받기`, 알려진 한계의 입력줄을 연 동안 없는 버튼에 `편지받기`
    - 같은 문서의 e2e 목록에 `e2e/roomServices.spec.ts`
    - 같은 문서의 결정 표: 시설의 명령을 `소지품` 뒤, `도움말` 앞에 둔 것과 이름을 남긴 까닭을 더한다. `DESIGN.md`의 예전 구상은 맨 앞에 두고 이름을 빼는 것이었다. 스펙의 자리(`도움말` 뒤)에서는 390px에서 `품목`이 잘리는 것을 쟀다. `봐`와 `소지품`의 자리는 그대로이고 `도움말`만 시설 방에서 밀리며, 시설이 있는 방에도 말을 걸거나 싸울 대상이 있기 때문이다
    - 같은 표의 `이야기 상대의 버튼` 줄에서 `상점의 품목은 상점 표시가 더 필요하다`는 까닭이 이제 맞지 않으므로, `품목`은 추천 줄에 있다고 고친다
    - `DESIGN.md` §추천 버튼의 표: `비어 있음` 줄에 시설의 명령과 그 자리
    - `DESIGN.md`의 `아직 만들지 않은 추천`과 `지금 데이터와의 차이`: 만든 `품목`과 `편지받기`를 뺀다. 상점과 우체국이라는 표시가 없다는 까닭도 고친다. 게시판 표시는 여전히 없다. `게시판`, `써`, `편지삭제`, `편지보내기`, 친 상품 이름의 `사`는 만들지 않은 것으로 남긴다
- **Completion Criteria**:
  - [ ] T2.5에서 새 시험과 새 e2e가 고치기 전 코드에서 실패한 것을 Story 보고에 적었다
  - [ ] `pnpm --filter client exec vitest run src/commandLine/suggestions.test.ts src/commandLine/suggestions.more.test.ts src/commandLine/suggestions.property.test.ts src/App.roomServices.test.tsx src/components/firstTimeTips.test.ts src/App.firstTimeTips.test.tsx`가 통과한다
  - [ ] 시설이 없는 방의 추천은 지금과 같다: 커밋하기 전에 `git diff --exit-code HEAD -- packages/client/src/App.suggestions.test.tsx packages/client/src/App.suggestionCues.test.tsx packages/client/src/App.coreVerbs.test.tsx packages/client/src/App.layout.test.tsx packages/client/src/App.panels.test.tsx`가 출력 없이 0으로 끝나고, 아래의 전체 시험에서 이 파일들이 통과한다
  - [ ] `suggestions.test.ts`, `suggestions.more.test.ts`에 전부터 있던 기대값이 그대로다(`git diff`로 확인)
  - [ ] `mail`의 터치가 아닌 글이 그대로다(`firstTimeTips.test.ts`의 `TIPS` 단언이 통과한다)
  - [ ] `pnpm --filter client exec playwright test e2e/roomServices.spec.ts e2e/firstTimeTips.spec.ts e2e/suggestionCues.spec.ts e2e/suggestionBar.spec.ts e2e/classButtons.spec.ts`가 통과한다. 5173 포트에 다른 체크아웃의 Vite가 떠 있으면 Playwright가 그것을 다시 쓰므로, 돌리기 전에 이 체크아웃의 것인지 확인한다
  - [ ] `pnpm turbo run build type-check lint test`가 통과한다
  - [ ] `pnpm deps:check`와 `pnpm knip`이 통과한다
  - [ ] `grep -rn "우체국에 가서 '입력'을 누르고" packages/client/src packages/client/e2e docs/specs`가 출력 없이 1로 끝난다
  - [ ] `grep -n "우체국에 가서 '편지받기' 버튼을 누르면 읽을 수 있습니다" docs/specs/transport-shell.md`와 `grep -n 'roomServices.spec.ts' docs/specs/transport-shell.md`가 각각 한 줄 이상 나온다
  - [ ] `DESIGN.md`의 `비어 있음` 줄에 네 명령이 있고, `아직 만들지 않은 추천`과 `지금 데이터와의 차이`에 `품목`과 `편지받기`가 만들지 않은 것으로 남아 있지 않다
  - [ ] `{ git diff --name-only HEAD -- '*.ts' '*.tsx'; git ls-files --others --exclude-standard -- '*.ts' '*.tsx'; } | xargs pnpm exec prettier --check`가 커밋하기 전에 통과한다
- **Commit**: `feat(client): 상점, 은행, 우체국의 첫 명령을 버튼으로 보인다`
  ```
  휴대폰에서 상점에 들어가도 입력줄을 열어 품목을 쳐야 했다. 빈 입력줄의
  추천에서 소지품 뒤에 품목, 잔액과 보관물, 편지받기를 시설에 맞게 둔다.
  누르면 그 글을 친 것과 같다.

  편지가 왔다는 안내의 터치 글도 편지받기 버튼을 알린다. e2e의 누출 검사는
  가려진 방의 시설과 수련장의 직업이 비었는지도 본다.

  Refs #559
  ```
