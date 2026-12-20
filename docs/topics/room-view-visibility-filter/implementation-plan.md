# Implementation Plan: room-view-visibility-filter

## Overview

방 표시(`world:room`, 봐 `info:result{kind:'room'}`)에 원본 `display_rom`의 광원·실명 게이트(`room.c:520-547`)를 넣는다. 어두운 방(RDARKR, 밤 21시~5시의 RDARKN)에서 빛이 없거나 관찰자가 실명(PBLIND)이면, 서버는 방 이름·설명·출구·점유자·물건·몬스터를 비운 "가려진 뷰"(`obscured: 'dark' | 'blind'`)를 보내고 클라이언트는 원문 문구만 그린다. 작업은 다섯 갈래다. 와이어 필드와 `PROTOCOL_VERSION` 42 → 43(shared), 클라이언트 표시, 순수 판정 모듈 `world/roomSight.ts`, 투영기 입력 묶음 `RoomViewSources`와 그 조립 모듈 `ws/roomViewSources.ts`, 투영기 게이트. 마지막 Story에서 기준 문서를 갱신한다. PDMINV·연료 감소·시야 변화 재전송은 넣지 않는다(스펙 D1·D3·D4).

## Spec Reference
> Based on: `docs/topics/room-view-visibility-filter/spec.md`

## 공통 구현 지침

모든 Story에 적용한다.

- **프로토콜 버전 규칙**: 이 계획은 `PROTOCOL_VERSION`을 42 → 43으로 올린다고 적는다(병행 토픽 #310은 44를 쓴다). Story 1을 시작할 때 develop의 `packages/shared/src/protocol/version.ts` 값을 다시 확인한다. 42가 아니면 "develop 현재값 + 1"로 다시 매기고, 이 계획·테스트·문서(Story 8)에 적힌 43을 모두 그 값으로 바꾼다.
- **포맷**: 기존 파일에 prettier를 파일 전체로 돌리지 않는다(`prettier --write <기존 파일>` 금지). 바꾼 줄만 저장소 스타일(세미콜론 없음, 작은따옴표, 2칸 들여쓰기)에 맞춘다. 신규 파일은 전체 포맷해도 된다. Story를 커밋하기 전에 `git diff`에 바꾸지 않은 줄의 포맷 변경이 섞였는지 확인하고, 섞였으면 되돌린다.
- **`ws/liveWorldWiring.ts` 줄 수**: 779줄(상한 800)에서 늘리지 않는다. 서버 Story마다 `wc -l < packages/server/src/ws/liveWorldWiring.ts`가 779 이하인지 확인한다.
- **파일 크기**: 손대는 파일은 모두 800줄 이하로 유지한다(`plugin.ts` 743줄, `sessionFsm.ts` 817줄은 이 토픽에서 손대지 않는다).
- **계층 규칙**: `world/`는 `combat/`을 import하지 않는다(`liveCharacterRegistry.ts`·`liveWorldWiring.ts` JSDoc 규약). `world/roomSight.ts`는 `items/`(`DWARF`·`ELF`·`LIGHTSOURCE`)와 `world/hexFlags.ts`만 import한다. CARETAKER 비교값은 아래 Story 3 방식으로 둔다.
- **건드리지 않는 파일**: `world/occupantVisibility.ts`, `world/presence.ts`, `world/roomTargetResolvers.ts`, `legacy/muhan/`, `data/world/`, `packages/port/`.
- **테스트 명령 형식**: 파일 단위 실행은 `pnpm --filter <pkg> exec vitest run <경로>`, 패키지 전체는 `pnpm --filter <pkg> test`. glob을 도구 인자로 넘길 때는 작은따옴표로 감싼다.
- **주석 언어**: 코드 주석·docstring은 한국어, 식별자는 영어.

## Story List

### [x] Story 1: 와이어 `obscured` 필드와 프로토콜 v43
- **Type**: tdd
- **Goal**: `roomViewShape`에 선택 필드 `obscured: 'dark' | 'blind'`를 더하고 `PROTOCOL_VERSION`을 43으로 올려 `world:room`과 봐 결과가 함께 가림 표지를 싣게 한다.
- **Tasks**:
  - [x] T1.1 — Write failing schema tests for obscured on world:room and look results
    - `packages/shared/src/protocol/events.world.test.ts`: `world:room`이 `obscured` 생략·`'dark'`·`'blind'`를 받고 `'light'`·`''`·`1`은 거부하는 케이스.
    - `packages/shared/src/protocol/infoEvents.test.ts`: `info:result{action:'look', kind:'room'}`의 `view`도 같은 규칙인 케이스.
    - `packages/shared/src/protocol/version.test.ts`: 기댓값 43.
  - [x] T1.2 — Add optional obscured enum to roomViewShape
    - `packages/shared/src/protocol/roomView.ts`: `obscured: z.enum(['dark', 'blind']).optional()`. 스키마 refine은 쓰지 않는다(D5). docstring에 "있으면 서버가 내용 필드를 비운다(불변식은 서버 생성 함수가 보장)"를 적는다.
    - `packages/shared/src/protocol/events.ts`의 `world:room` 주석(:199 부근)에 `obscured` 의미 한 줄을 더한다.
  - [x] T1.3 — Bump PROTOCOL_VERSION from 42 to 43
    - `packages/shared/src/protocol/version.ts`. 공통 지침의 버전 규칙을 따른다.
  - [x] T1.4 — Verify server and client still type-check with the derived RoomView type
    - 서버 `RoomView`(`world/roomView.ts:72`)와 클라이언트 `RoomState`(`wsClient.ts:88`)는 와이어에서 파생되므로 코드 변경 없이 통과해야 한다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.world.test.ts src/protocol/infoEvents.test.ts src/protocol/version.test.ts` 통과, 새 `obscured` 수락·거부 케이스 포함
  - [x] `grep -n 'PROTOCOL_VERSION = 43' packages/shared/src/protocol/version.ts` 1줄 출력
  - [x] `pnpm --filter shared test`·`pnpm --filter server type-check`·`pnpm --filter client type-check` 통과
  - [x] `pnpm --filter shared lint` 통과
- **Done**: dbfcf6ca23a553fbe64adcf66b95e65a7a7b2f18
- **Commit**: `feat(shared): 방 뷰에 가림 표지 obscured를 더하고 프로토콜을 43으로 올린다`
  ```
  world:room과 봐 결과가 같이 쓰는 roomViewShape에 선택 필드
  obscured('dark'|'blind')를 더한다. v42 클라이언트가 가려진 뷰를
  빈 방으로 그리지 않도록 프로토콜 버전을 올린다.
  ```

### [x] Story 2: 클라이언트 가려진 방 표시
- **Type**: tdd
- **Goal**: `obscured`가 있으면 방 패널·봐 로그·`world:room` 로그 줄이 원문 문구만 그리고, 방 알림(`notices`)은 계속 보이게 한다.
- **Tasks**:
  - [x] T2.1 — Write failing client tests for blind and dark room display
    - `packages/client/src/components/RoomPanel.test.tsx`: `obscured:'blind'`면 "당신은 눈이 멀어 아무것도 볼 수 없습니다."와 "너무 어두워서 볼 수가 없습니다." 두 줄, `'dark'`면 둘째 줄만. 두 경우 모두 방 이름·설명·출구 버튼·사람·사물·몬스터 목록이 없고 `notices`는 보인다.
    - `packages/client/src/components/describeLookEvent.test.ts`: `describeRoom`이 blind면 두 줄을 `\n`으로 이은 문자열, dark면 한 줄(공백·마침표까지 정확히).
    - `packages/client/src/components/describeEvent.test.ts`: `world:room` + `obscured`가 `이름 (#id)` 대신 같은 문구를 낸다. `obscured`가 없으면 지금처럼 `이름 (#id)`.
    - `packages/client/src/components/EventLog.test.tsx`: `world:room`의 두 줄이 줄바꿈을 보존해 그려진다.
    - `packages/client/src/transport/wsClient.test.ts`: 가려진 방 상태에서 `world:presence`(moved-in)가 `occupants`를 고치고, 다음 `world:room`이 목록을 통째로 바꾼다.
  - [x] T2.2 — Add shared obscured-room text module for the client
    - 신규 `packages/client/src/components/obscuredRoomText.ts`: 원문 상수 두 개와 `obscuredRoomLines(obscured: 'dark' | 'blind'): readonly string[]`(blind → 두 줄, dark → 한 줄, `room.c:542,544`, D10). 세 표시 지점이 이 함수 하나를 쓴다.
  - [x] T2.3 — Render obscured lines in RoomPanel while keeping notices
    - `packages/client/src/components/RoomPanel.tsx`: `room.obscured`가 있으면 문구 줄과 알림만 그리고 나머지 섹션을 건너뛴다.
  - [x] T2.4 — Render obscured lines in look log and world:room log line
    - `describeLookEvent.ts` `describeRoom`(:26-46), `describeEvent.ts`(:219-221).
  - [x] T2.5 — Add world:room to MULTILINE_EVENT_TYPES in EventLog
    - `packages/client/src/components/EventLog.tsx:40`.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/RoomPanel.test.tsx src/components/describeLookEvent.test.ts src/components/describeEvent.test.ts src/components/EventLog.test.tsx src/transport/wsClient.test.ts` 통과, 위 새 케이스 포함
  - [x] `grep -c "너무 어두워서 볼 수가 없습니다." packages/client/src/components/obscuredRoomText.ts`가 1 이상, 같은 문구가 `RoomPanel.tsx`·`describeLookEvent.ts`·`describeEvent.ts`에는 리터럴로 없음(`grep -n '너무 어두워서' packages/client/src/components/RoomPanel.tsx packages/client/src/components/describeLookEvent.ts packages/client/src/components/describeEvent.ts`가 exit 1, 출력 없음)
  - [x] 기존 방 표시 테스트 회귀 없음: `pnpm --filter client test` 통과
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint` 통과
- **Done**: 3dd0019247e69a9400e3e3cda3c2f2a00a2d7701
- **Commit**: `feat(client): 어둠·실명으로 가려진 방을 원문 문구로 표시한다`
  ```
  obscured가 있으면 방 패널·봐 로그·world:room 로그 줄이 원본
  display_rom 문구만 그린다. 방 알림은 계속 보인다.
  ```

### [x] Story 3: 시야 판정 모듈 `world/roomSight.ts`
- **Type**: tdd
- **Goal**: 방 비트·게임 시각·관찰자 P-flag·종족/직업·빛 여부로 `'clear' | 'dark' | 'blind'`를 원본 순서대로 정하는 순수 모듈을 만든다(G1).
- **Tasks**:
  - [x] T3.1 — Write failing boundary tests for isRoomDark, hasLight, judgeSight
    - 신규 `packages/server/src/world/roomSight.test.ts`. 스펙 §3.8 server 단위 목록 전부:
      - `isRoomDark`: RDARKR은 0·12·23시 모두 어둠. RDARKN은 21·23·0·5시 어둠, 6·12·20시 밝음. 비트가 없으면 늘 밝음.
      - `hasLight`: OLIGHT 갑옷(type 5) 착용 → 빛. LIGHTSOURCE(12) `shotscur` 0 → 빛 없음, 1 → 빛. OLIGHT인데 `equipped: false` → 빛 없음(후보 수집은 호출자 몫이니 `hasLight`에는 착용 후보만 넘긴다는 계약을 테스트 이름에 적는다). PLIGHT만 있음 → 빛.
      - `judgeSight`: 실명+밝은 방 `blind`, 실명+본인 빛 `blind`, 어둠+본인 빛 `clear`, 어둠+다른 점유자 빛 `clear`, 어둠+ELF·DWARF `clear`, 어둠+class 10(CARETAKER)·12(DM) `clear`, 어둠+HUMAN·class 9·빛 없음 `dark`, 밝은 방·실명에서는 `anyOccupantLit`을 부르지 않음(`vi.fn` 호출 0회), 어둠+본인 빛이면 `anyOccupantLit`을 부르지 않음.
    - CARETAKER 값 고정 테스트: `roomSight.ts`의 내보낸 상수가 `combat/constants.ts`의 `CARETAKER`와 같음(테스트 파일은 계층 규칙 대상이 아니다).
  - [x] T3.2 — Add RDARKR and RDARKN constants to roomFlags
    - `packages/server/src/world/roomFlags.ts`: `RDARKR = 8`, `RDARKN = 9`(mtype.h:309-310). 헤더 주석의 비트 충돌 목록에 두 비트를 더한다.
  - [x] T3.3 — Add OLIGHT object flag to hexFlags
    - `packages/server/src/world/hexFlags.ts`: `OLIGHT = 11`(mtype.h:487), 기존 오브젝트 비트 블록(:173-214)에 넣는다.
  - [x] T3.4 — Implement isRoomDark, hasLight, judgeSight and SightTraits
    - 신규 `packages/server/src/world/roomSight.ts`. 시그니처는 스펙 §3.2 그대로(`Sight`, `SightTraits`, `LightCandidate = Pick<ObjectInstance, 'flags' | 'type' | 'shotscur'>`).
    - `judgeSight` 순서: PBLIND → `!roomDark` → `observer.hasLight` → `anyOccupantLit()` → `race ∈ {DWARF, ELF}` 또는 `charClass >= SIGHT_CARETAKER_CLASS` → `'dark'`(D8).
    - `world/`는 `combat/`을 import하지 않으므로 `export const SIGHT_CARETAKER_CLASS = 10`을 두고 `mtype.h:103`과 `combat/constants.ts CARETAKER`를 주석으로 가리킨다. 값 일치는 T3.1 테스트가 고정한다.
    - docstring에 원본 대응(`room.c:520-547`, `player.c:1404-1430`)과, 판정 순서가 원본과 달라도 결과가 같은 이유(실명이면 빛과 무관)를 적는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/roomSight.test.ts` 통과, 위 경계 케이스(시각 5·6·20·21, `shotscur` 0/1, 실명+밝은 방, `anyOccupantLit` 미호출) 포함
  - [x] `grep -nE "from '\.\./combat/" packages/server/src/world/roomSight.ts`가 exit 1, 출력 없음
  - [x] `grep -nE 'export const (RDARKR = 8|RDARKN = 9)' packages/server/src/world/roomFlags.ts` 2줄, `grep -n 'export const OLIGHT = 11' packages/server/src/world/hexFlags.ts` 1줄
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: b30794f2b58870eab5a75585d62654f4feff5d04
- **Commit**: `feat(server): 방 어둠·광원·실명 시야 판정 모듈을 더한다`
  ```
  원본 display_rom(room.c:520-547)과 has_light(player.c:1404-1430)를
  옮긴 순수 판정이다. RDARKR·RDARKN 방 비트와 OLIGHT 오브젝트 비트를
  더한다. 아직 호출하는 곳은 없다.
  ```

### [x] Story 4: 방 뷰 입력 리졸버 모듈 `ws/roomViewSources.ts`
- **Type**: tdd
- **Goal**: 라이브 레지스트리·시계·게임 시각으로 네 리졸버(`resolveCharacterName`·`resolveActorFlags`·`resolveSightTraits`·`currentHour`)를 1회 만드는 모듈을 더하고, `liveWorldWiring.ts`의 인라인 리졸버 정의를 이 모듈로 옮긴다(D7).
- **Tasks**:
  - [x] T4.1 — Write failing tests for createRoomViewSources resolvers
    - 신규 `packages/server/src/ws/roomViewSources.test.ts`:
      - `resolveCharacterName`·`resolveActorFlags`는 옮기기 전 정의(`liveWorldWiring.ts:394-404`)와 같은 값을 낸다(미등록 → `undefined`·`''`).
      - `resolveSightTraits`: 미등록 → `{ race: 0, charClass: 0, hasLight: false }`. 라이브 문서의 `race`·`class`를 싣는다. 착용 OLIGHT 물건 → `hasLight: true`. 미착용 OLIGHT만 있음 → `false`. 발광 버프(SLIGHT, `composeCharacterFlags`가 PLIGHT를 내는 상태) → `true`. 같은 버프가 만료된 시각(`now` 주입) → `false`.
      - `currentHour`는 주입한 함수를 그대로 부른다(시각이 바뀌면 다음 호출이 새 값).
  - [x] T4.2 — Implement createRoomViewSources in ws/roomViewSources.ts
    - 신규 `packages/server/src/ws/roomViewSources.ts`: `createRoomViewSources({ liveRegistry, now, currentHour }): RoomViewSources`.
    - 이 Story에서는 `RoomViewSources` 인터페이스를 `world/roomView.ts`에 내보내기만 하고(스펙 §3.3 정의 그대로), 투영기 시그니처는 Story 5에서 바꾼다.
    - `resolveSightTraits`는 `composeCharacterFlags(character, now())`의 flags와 `inventory.filter((o) => o.equipped)`로 `hasLight`를 부른다.
  - [x] T4.3 — Replace inline resolvers in liveWorldWiring with the new module
    - `packages/server/src/ws/liveWorldWiring.ts:391-404`: 두 인라인 정의를 `const roomViewSources = createRoomViewSources({ liveRegistry: bundle.liveRegistry, now: bundle.now, currentHour: bundle.currentHour })`와 `const { resolveCharacterName, resolveActorFlags } = roomViewSources`로 바꾼다. presence·지목 리졸버 등 방 뷰 생산자가 아닌 소비자는 같은 참조를 계속 받는다(불변식 #3).
    - 옮긴 주석은 새 모듈 docstring으로 옮기고 wiring에는 한 줄 참조만 남긴다.
  - [x] T4.4 — Verify liveWorldWiring line count does not grow
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/roomViewSources.test.ts` 통과, 위 `resolveSightTraits` 케이스 포함
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 779 이하
  - [x] `grep -n 'const resolveActorFlags = (characterId' packages/server/src/ws/liveWorldWiring.ts`가 exit 1, 출력 없음
  - [x] 단일 인스턴스 회귀 없음: `pnpm --filter server exec vitest run src/ws/liveWorldWiring.test.ts src/ws/itemCommandDeps.test.ts` 통과(파일이 없으면 `liveWorldWiring`이 이름에 든 기존 테스트 전부)
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: c9ce5a82c709c521580b62ab7e0762bb118427bd
- **Commit**: `feat(server): 방 뷰 입력 리졸버 묶음과 시야 특성 리졸버를 더한다`
  ```
  이름·flags 리졸버를 조립 파일 밖 모듈로 옮기고, 종족·직업·광원
  여부를 내는 시야 특성 리졸버와 게임 시각을 같은 묶음에 싣는다.
  조립 파일 줄 수는 늘지 않는다.
  ```

### [x] Story 5: 투영기 입력을 `RoomViewSources` 묶음으로 전환
- **Type**: refactor
- **Goal**: `createRoomViewProjector(room, sources)`·`projectRoomView(room, sources, observerId)`로 시그니처를 바꾸고, 12개 생산자의 deps 타입이 `RoomViewSources`를 확장하게 한다. 방 뷰 결과는 바뀌지 않는다.
- **Tasks**:
  - [x] T5.1 — Change projector signatures to take RoomViewSources
    - `packages/server/src/world/roomView.ts`: 두 함수 시그니처를 스펙 §3.3대로 바꾼다. `OccupantVisibility` 인터페이스는 쓰는 곳이 없어지면 지운다. 이 Story에서는 `resolveSightTraits`·`currentHour`를 읽지 않는다.
  - [x] T5.2 — Extend producer deps types with RoomViewSources
    - 생산자 deps 타입이 `RoomViewSources`를 확장하고, 두 필드 선언(`resolveCharacterName`·`resolveActorFlags`)은 확장으로 대체한다:
      - `ws/liveWorldBinding.ts`(`LiveWorldBinding`, `buildRoomSummary(resolveRoom, sources)`)
      - `ws/handlers/move.ts`, `ws/handlers/flee.ts`, `ws/handlers/combatHandlerDeps.ts`(공격·시전), `ws/handlers/get.ts`(itemObservers deps)
      - `ws/infoDeps.ts`(`InfoHandlerDeps`의 `Pick`에 `'resolveSightTraits'`를 더한다. `currentHour`는 기존 필드가 같은 `bundle.currentHour` 참조인지 확인한다)
      - `ws/observerBroadcast.ts`, `ws/combatRoundNotifier.ts`, `ws/roomChangedNotifier.ts`, `ws/deathDropNotice.ts`, `ws/revivalNotice.ts`
  - [x] T5.3 — Switch all 12 producer call sites to (room, deps)
    - `liveWorldBinding.ts:48`, `move.ts:257`, `flee.ts:159`, `infoLook.ts:94`, `attack.ts:421`, `executeOffensiveSpell.ts:242`, `itemObservers.ts:73,90`, `observerBroadcast.ts:183`, `combatRoundNotifier.ts:153`, `roomChangedNotifier.ts:47`, `deathDropNotice.ts:56`, `revivalNotice.ts:55`.
  - [x] T5.4 — Relay the new fields through intermediate wiring modules
    - 타입 오류를 따라 중계 모듈을 고친다. 알려진 곳: `ws/moveWiring.ts`, `ws/fleeWiring.ts`, `ws/combatCommandDeps.ts`, `ws/itemCommandDeps.ts`, `ws/tickHandlerWiring.ts`, `ws/playerDeathNotice.ts`, `ws/pvpWiring.ts`(`PvpRevival`), `ws/upDmgWiring.ts`(생산자로 이어지는 경우만).
    - `ws/liveWorldWiring.ts`: deps 객체(`sharedParts`, `createRoomChangedNotifier` 인자, `liveWorldBinding`, `moveDeps`, `itemDeps` 인자, `notifierDeps`, `revival`)의 `resolveCharacterName,`·`resolveActorFlags,` 두 줄을 `...roomViewSources,` 한 줄로 바꾼다. 줄 수가 줄어야 한다.
    - 방 뷰를 만들지 않는 소비자(presence, 지목 리졸버, `bankDeps`·`doorDeps`·`merchantDeps`·`shopDeps`·`teachDeps`, `plugin.ts:363`)는 고치지 않는다.
  - [x] T5.5 — Update test fixtures and call sites to the new signature
    - `world/roomFixtures.testutil.ts`에 `makeRoomViewSources(overrides?)`를 더한다(기본: 이름 그대로, flags `''`, 시야 `{ race: 0, charClass: 0, hasLight: false }`, `currentHour: () => 12`).
    - 이 헬퍼로 고치는 테스트: `world/roomView.test.ts`, `world/roomView.visibility.test.ts`, `ws/handlers/flee.test.ts`, `ws/handlers/get.test.ts`, `ws/handlers/infoLook.test.ts`, `ws/roomChangedNotifier.test.ts`, `ws/liveWorldBinding.test.ts`. testutil(`attack.testutil.ts`, `infoCommand.testutil.ts`, `itemUse.testutil.ts`, `combatWiring.testutil.ts` 등)은 선택 필드로 받아 기본값을 채운다.
    - 기존 기댓값은 고치지 않는다. 바뀌는 것은 호출 형태뿐이다.
- **Completion Criteria**:
  - [x] `pnpm --filter server type-check` 통과(시그니처 변경을 빠뜨린 생산자가 없음)
  - [x] `pnpm --filter server test` 통과, 기존 방 뷰 기댓값 수정 없음(`git diff -U0 -- 'packages/server/src/**/*.test.ts'`에서 `expect(` 줄의 기댓값 변경이 없음을 확인)
  - [x] `grep -rn 'OccupantVisibility' packages/server/src --include='*.ts'`가 exit 1, 출력 없음(인터페이스를 지운 경우). 남겼다면 남긴 이유를 roomView.ts docstring에 적는다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 Story 4 뒤 값 이하
  - [x] `git diff --name-only -- packages/server/src/world/occupantVisibility.ts packages/server/src/world/presence.ts` 빈 출력
  - [x] `pnpm --filter server lint` 통과
- **Done**: a6ff505fa7783f6934d98f9f417fbaa6e6c7d748
- **Commit**: `refactor(server): 방 뷰 투영기 입력을 RoomViewSources 묶음으로 바꾼다`
  ```
  투영기의 위치 인자(이름·flags 리졸버)를 입력 묶음 하나로 바꾸고
  12개 생산자 deps 타입이 그 묶음을 확장하게 한다. 방 뷰 결과는
  바뀌지 않는다.
  ```

### [x] Story 6: 투영기 시야 게이트와 가려진 뷰
- **Type**: tdd
- **Goal**: 투영기가 관찰자마다 `judgeSight`를 돌려 `clear`가 아니면 점유자를 해석하지 않고 내용이 빈 가려진 뷰를 내게 한다(G2).
- **Tasks**:
  - [x] T6.1 — Write failing projector tests for blind and dark observers
    - `packages/server/src/world/roomView.test.ts`에 `describe('createRoomViewProjector — 시야 게이트')`(파일이 800줄을 넘으면 신규 `roomView.sight.test.ts`로 분리):
      - 가려진 뷰 모양: `{ roomId, name: '', longDesc: '', exits: [], occupants: [], items: [], creatures: [], obscured }`.
      - 실명 관찰자는 밝은 방에서도 `blind`.
      - 가려진 관찰자에 대해 `resolveCharacterName`과 점유자 `resolveActorFlags`를 부르지 않음(관찰자 본인 flags만 읽음).
      - 같은 투영기에서 엘프 관찰자는 `clear`, 인간 관찰자는 `dark`.
      - 어두운 방에서 다른 점유자의 빛(그 점유자가 PHIDDN·PINVIS여도)으로 `clear`(D9).
      - `currentHour`·방 어둠·`anyOccupantLit`·점유자 `resolveSightTraits`가 투영기당 1회 계산됨(관찰자 3명, 호출 횟수 단언).
      - 가려진 뷰 객체는 같은 종류끼리 투영기 안에서 같은 참조.
  - [x] T6.2 — Write fast-check property tests for the sight gate
    - 신규 `packages/server/src/world/roomView.property.test.ts`(`docs/specs/property-testing.md` 규약, 기존 `checkExits.property.test.ts` 형식): 무작위 방(RDARKR/RDARKN 비트)·점유자·flags·시각·시야 특성에서 (a) `obscured`가 있으면 내용 필드가 모두 비었다, (b) `judgeSight`가 `clear`인 관찰자의 뷰는 시야 입력을 모두 밝게 둔 투영(`currentHour: () => 12`, 비트 제거)과 같다, (c) PBLIND 관찰자는 항상 `obscured === 'blind'`.
  - [x] T6.3 — Add representative blind-observer cases to producer tests
    - `ws/handlers/move.test.ts`(이동 도착 `world:room`), `ws/handlers/infoLook.test.ts`(인자 없는 봐 `info:result.view`), `ws/roomChangedNotifier.test.ts`(실명 관찰자만 가려진 뷰, 다른 관찰자는 기존 뷰) 각 1건.
  - [x] T6.4 — Implement the sight gate and obscured view in the projector
    - `packages/server/src/world/roomView.ts`: 스펙 §3.3 "투영기 안의 순서"대로. 가려진 뷰는 `obscuredView(roomId, obscured)` 함수 하나가 만든다. `currentHour()`는 투영기 생성 뒤 첫 관찰자 호출에서 1회 읽는다. `anyOccupantLit`은 투영기당 지연 1회, 점유자 시야 특성은 `memoize`.
    - `clear` 경로는 지금 코드(`roomView.ts:180-201`)를 그대로 둔다.
  - [x] T6.5 — Update roomView docstrings for the new gate and failure scope
    - 모듈 docstring의 "⚠ 일부만 구현한 두 게이트" 절을 정리한다. 2번(광원·실명)은 구현됨으로, 1번은 PDMINV만 남음(D1)으로 적는다. 투영기 docstring에 "관찰자 flags를 관찰자마다 1회 읽는다, 던질 수 있는 범위가 모든 관찰자의 flags 합성으로 넓어진다"를 적는다.
    - `ws/roomBroadcast.ts:15-16` 주석이 비용 서술과 어긋나면 한 줄 고친다. `ws/handlers/infoLook.ts:40`의 "실명 검사 없음"을 "투영기의 시야 게이트가 가린다"로 고친다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/roomView.test.ts src/world/roomView.visibility.test.ts src/world/roomView.property.test.ts src/ws/handlers/move.test.ts src/ws/handlers/infoLook.test.ts src/ws/roomChangedNotifier.test.ts` 통과(분리했다면 `src/world/roomView.sight.test.ts` 포함), 위 새 케이스 포함
  - [x] 기존 은신·투명 테스트 회귀 없음: `roomView.visibility.test.ts`의 기존 케이스 수정 없이 통과
  - [x] `grep -n '광원·실명 게이트 없음' packages/server/src/world/roomView.ts`가 exit 1, 출력 없음
  - [x] `grep -n '실명 검사 없음' packages/server/src/ws/handlers/infoLook.ts`가 exit 1, 출력 없음
  - [x] `git diff --name-only -- packages/server/src/world/occupantVisibility.ts packages/server/src/world/presence.ts packages/server/src/world/roomTargetResolvers.ts` 빈 출력
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 779 이하
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: 72b9e88897aa2efba316b8397e8f4a0d5f23e1c7
- **Commit**: `feat(server): 어두운 방과 실명 관찰자에게 방 내용을 가린다`
  ```
  투영기가 관찰자마다 시야를 판정해, 실명이거나 빛 없는 어두운 방이면
  이름·설명·출구·내용물을 비운 가려진 뷰(obscured)를 낸다. 모든 방 뷰
  생산자가 같은 판정을 쓴다. 시야가 바뀌어도 방 뷰를 따로 다시 보내지
  않는다(원본 display_rom과 같은 끌어오기 방식).
  ```

### [x] Story 7: 실제 월드 데이터 통합 테스트
- **Type**: tdd
- **Goal**: 실제 `data/world` 그래프와 전체 조립(라우터 디스패치)에서 어둠·광원·종족 예외·실명·방 변화 통지가 스펙대로 동작함을 고정한다(G4).
- **Tasks**:
  - [x] T7.1 — Build a real-world harness with an injectable game hour
    - 신규 `packages/server/src/ws/roomSightLiveWorld.integration.test.ts`. `infoLiveWorld.integration.test.ts`의 조립 순서(`createWorldRuntime` → `createLiveWorldWiring` → `buildGameCommandDeps` → `createCommandRegistry`·`dispatch`)를 따르되 그래프는 `loadWorldGraph()`(인자 없음, 실제 `data/world`)로 읽는다.
    - 묶음의 `currentHour`는 테스트가 바꿀 수 있는 클로저로 둔다(기본 0). 기존 하니스들은 12시로 고정돼 있어 쓰지 않는다.
    - 먼저 데이터 전제를 단언한다: 방 226은 RDARKN이고 RDARKR가 아니며, 방 149는 RDARKR다(`hasFlag`).
  - [x] T7.2 — Cover dark room entry, torch light, and elf exception
    - 0시에 226과 출구로 이어진 방(테스트 안에서 그래프로 찾는다)에 인간 캐릭터를 두고 그 출구로 이동 → `world:room.obscured === 'dark'`.
    - 인벤의 LIGHTSOURCE(`shotscur > 0`) 물건을 쥐어 명령으로 쥐고 인자 없는 봐 → `info:result.view.obscured`가 없음.
    - 엘프 캐릭터(`race: ELF`)는 같은 이동에서 `obscured`가 없음.
    - 12시로 바꾸면 인간도 `obscured`가 없음(RDARKN 밤 한정).
  - [x] T7.3 — Cover another occupant's light in an RDARKR room
    - 방 149에 횃불을 착용한 다른 캐릭터를 먼저 배치하고, 빛 없는 인간이 149로 들어옴 → `obscured`가 없음.
  - [x] T7.4 — Cover blind look and cure
    - 시드 캐릭터 `statusEffects.blind`(먼 미래 `until`)로 밝은 방에서 인자 없는 봐 → `info:result.view.obscured === 'blind'`. 라이브 문서에 `clearBlind`를 적용한 뒤(레지스트리 문서 교체 API가 없으면 개안술 시전 명령을 쓴다) 봐 → `obscured`가 없음.
  - [x] T7.5 — Cover room-changed notification with a blind observer
    - 실명 관찰자와 일반 관찰자가 함께 있는 방에서 몬스터가 죽어 방 변화 통지가 나감 → 실명 관찰자 몫만 `obscured === 'blind'`, 일반 관찰자 몫은 몬스터가 빠진 기존 뷰.
    - 모든 전송 이벤트를 `serverEventSchema.parse`로 검증한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/roomSightLiveWorld.integration.test.ts` 통과, T7.1~T7.5 케이스 포함
  - [x] RED 확인 기록: 게이트를 임시로 끈 상태(`judgeSight`가 늘 `'clear'`)에서 이 파일의 가림 단언이 실패하는 것을 한 번 확인하고 되돌린다(Story 보고에 실패 테스트 이름을 남긴다)
  - [x] `git diff --name-only -- data/world legacy/muhan packages/port` 빈 출력
  - [x] `pnpm --filter server test`·`pnpm --filter server lint` 통과
- **Done**: b6bb1f2149ee6b49e3e33df6057308d756af2ac7
- **Commit**: `test(server): 실제 월드 데이터로 방 시야 게이트 통합 테스트를 더한다`
  ```
  밤의 RDARKN 방 진입, 횃불·다른 사람의 빛, 엘프 예외, 실명과 해제,
  실명 관찰자가 있는 방의 방 변화 통지를 실제 월드 그래프와 전체
  조립으로 고정한다.
  ```

### [ ] Story 8: 기준 문서 갱신
- **Type**: config
- **Goal**: `docs/specs/`의 방 표시·봐·프로토콜 문서가 광원·실명 게이트와 프로토콜 v43을 반영하게 한다.
- **Tasks**:
  - [ ] T8.1 — Update world-view.md for the sight gate
    - `docs/specs/world-view.md`(:121, :131-132, :142 "광원·실명 게이트는 적용되지 않는다(#129)"): 게이트 판정 순서(D8), 빛의 출처(D9), 가려진 뷰 모양(D11 `roomId` 유지), 재전송 없음(D4), 연료 감소 미이식(D3)을 적는다.
  - [ ] T8.2 — Update movement-rooms.md visibility filter section
    - `docs/specs/movement-rooms.md` §방 표시 가시성 필터(:297-298)·:336: 광원·실명은 구현됨, PDMINV만 남음(DM 투명 명령 트랙). :333 숨은 출구 방향은 as-shipped 유지(D12)로 "#129와 함께 다룬다" 문구를 정리한다.
  - [ ] T8.3 — Update info-commands.md look behavior and non-goals
    - `docs/specs/info-commands.md`(:109 인자 없는 봐 "실명 검사 없음", :310 비범위의 #129 항목): 인자 없는 봐는 투영기 게이트로 가려지고 출구 엿보기는 대상 방 기준으로 판정한다.
  - [ ] T8.4 — Update transport-protocol.md for obscured and v43
    - `docs/specs/transport-protocol.md:31-33`: `PROTOCOL_VERSION = 43`, 직전 bump 설명을 42 → 43(`roomViewShape.obscured`)으로 바꾼다. `world:room`·봐 결과 필드 표에 `obscured`와 "있으면 내용 필드가 비었다" 불변식을 더한다.
  - [ ] T8.5 — Fix stale #129 light references in related specs
    - `docs/specs/magic-progression.md:192`(발광 PLIGHT 소비처), `docs/specs/magic.md:400,494`, `docs/specs/combat.md:859`, `docs/specs/name-matching.md:140,154`에서 광원·실명 몫을 구현됨으로 고치고 PDMINV 몫은 남긴다. 문구를 바꾸는 줄만 고친다.
- **Completion Criteria**:
  - [ ] `grep -n '광원·실명 게이트는 적용되지 않는다' docs/specs/world-view.md`가 exit 1, 출력 없음
  - [ ] `grep -n 'PROTOCOL_VERSION = 43' docs/specs/transport-protocol.md` 1줄 이상, `grep -n 'obscured' docs/specs/transport-protocol.md docs/specs/world-view.md` 각 파일 1줄 이상
  - [ ] `grep -rn 'RDARK.*모델링하지 않았다' docs/specs --include='*.md'`가 exit 1, 출력 없음
  - [ ] `grep -n '실명 검사 없음' docs/specs/info-commands.md`가 exit 1, 출력 없음
  - [ ] `git diff --name-only`에 `docs/specs/` 밖 파일이 없음
- **Commit**: `docs(specs): 방 표시 광원·실명 게이트와 프로토콜 v43을 반영한다`
  ```
  world-view·movement-rooms·info-commands·transport-protocol에 시야
  판정 순서, 가려진 뷰 모양, 재전송 없음, obscured 필드를 적고 관련
  문서의 광원·실명 미구현 서술을 고친다. DM 투명은 남은 몫으로 둔다.
  ```
