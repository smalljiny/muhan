# Implementation Plan: region-map-exploration

## Overview

지역마다 한 장인 지도와 출구 칸의 인접 지도를 만들고, 캐릭터가 보고 들어간 방을 기록해 아는 곳만 보여 준다. 배치 파일을 먼저 만들고(Story 1), 서버의 판정·기록·가림 규칙을 세운 뒤(Story 2~6), 웹 화면을 인접 지도, 지역 지도, 목록, 휴대폰 순서로 붙인다(Story 7~11). 마지막에 실제 서버로 누출과 전체 흐름을 확인하고 `DESIGN.md`를 고친다(Story 12). 가리는 일은 모두 서버가 하고, 클라이언트는 받은 것만 그린다.

## Spec Reference

> Based on: `docs/topics/region-map-exploration/spec.md`

### 스펙과 Story의 대응

| 스펙 | Story |
|---|---|
| G1, §3.1 배치 파일 | 1(만들기, 고침 파일, 동기화 검사, 설계 도구), 3(서버가 읽는 코드), 4(부팅 때 읽기) |
| G2, §3.2 탐험 기록 | 2(시야 판정 공유), 3(필드와 비트열), 4(경로마다 기록, `봐`), 6(`지도`를 열 때 기록) |
| G3, §3.3 가림 규칙 | 5(규칙 함수와 옆방 이름), 6(지역 지도), 12(실제 서버에서 누출 확인) |
| G4, §3.5 인접 지도 | 5(`exitPlaces`), 7(화면) |
| G5, §3.6 지역 지도 | 6(서버), 8(열고 닫기와 그림), 9(조작, 방 정보, 지역 바꾸기) |
| G6, §3.6 목록, §3.7 휴대폰 | 7(읽히는 이름), 9(화살표 키), 10(목록), 11(휴대폰), 12(전체 흐름) |
| §3.4 프로토콜 | 5(`exitPlaces`, 버전), 6(`map:view`, `map:result`) |
| §6 인접 지도의 실제 높이와 이름 잘림 | 7에서 잰다(T7.6) |
| §6 106방 목록의 차례 | 10에서 잰다(T10.4) |

`docs/specs/` 갱신은 Story에 넣지 않는다. 구현이 끝난 뒤 문서 단계에서 한다.

### 모든 Story에 적용하는 것

- **공통 검사**: Story마다 아래를 모두 통과해야 커밋한다. 완료 기준의 "공통 검사 통과"는 이것을 가리킨다. 앞의 두 줄은 서로 독립이라 함께 돌린다. `dist`가 있으면 의존성 검사에서 일부 import가 빠지므로 `turbo run build`보다 먼저 끝낸다.

  ```bash
  pnpm deps:check
  pnpm knip
  pnpm exec eslint scripts
  pnpm turbo run build type-check lint test
  ```

- 커버리지 80%, 파일 800줄 이하, 함수 50줄 이하. 기존 파일에 prettier를 통째로 돌리지 않고 바꾼 줄만 맞춘다.
- `data/world`는 turbo 캐시의 입력이 아니다. 데이터만 바꿨으면 `pnpm --filter @muhan/port test`를 직접 돌린다.
- `PROTOCOL_VERSION`은 Story 5에서 한 번만 올린다(90 → 91). Story 6은 올리지 않고 같은 버전의 주석에 더한다. 병합 직전에 develop의 값 + 1인지 다시 본다.
- 가짜 게임 서버를 쓰는 e2e는 Docker 없이 돈다. 실제 서버를 쓰는 e2e(Story 12)만 `docker compose up -d --build`가 먼저 필요하다.
- 측정용 스크립트는 임시 폴더에 두고 커밋하지 않는다. 한 번에 1분 안팎으로 끝나게 표본을 정하고, 서로 독립인 화면 크기는 나란히 돌린다.

### 설계 선택

| 항목 | 선택 | 까닭 |
|---|---|---|
| 지역을 나누는 코드의 자리 | `packages/port/worldRegions.js`(CommonJS) | `rooms.json`을 만드는 패키지이고 의존성이 없다. 설계 도구가 상대 경로로 그대로 읽을 수 있다 |
| 비밀 출구의 표 | 자리 계산에는 설계 도구처럼 쓰되 `map.json`에는 적지 않는다. 투명 출구의 표는 남긴다 | 규칙을 한 벌로 두면서 비밀을 파일 밖에 둔다. 투명 출구는 서버가 볼 때마다 가른다 |
| 시야 판정 | 방 화면의 투영기 안에 있는 판정을 모듈로 빼서 투영기, 기록기, `map:view`가 함께 쓴다 | 규칙을 베끼면 어긋난다 |
| 기록하는 방식 | 라이브 캐릭터 문서의 `exploredRooms`를 제자리에서 새 문자열로 바꾼다(`currentRoom`과 같은 예외) | 이동 경로는 훅 뒤에 레지스트리를 다시 읽으므로 값이 남는다. 접속 경로는 등록한 객체를 그대로 돌려주므로 새 문서로 바꾸면 돌려준 값이 낡는다 |
| 사망 부활의 기록 | 훅이 아니라 새 문서를 등록한 뒤 별도 단계로 부른다 | 훅에서 적은 것은 문서 교체로 사라진다 |
| 배치의 주입 | 라이브 월드 묶음의 선택 필드. 없으면 `map:view`를 등록하지 않고 기록하지 않는다 | 다른 선택 기능의 관례이고, 묶음을 손으로 만드는 기존 테스트를 깨지 않는다 |
| `map:result`와 로그 | 클라이언트가 이벤트 로그에 넣지 않고 지도 상태만 바꾼다 | 최대 약 67KB이고, 로그의 200개 상한에서 글을 밀어낸다 |
| 지도 여는 시점 | 요청한 답이 왔을 때 연다. 닫은 뒤에 온 답으로 다시 열지 않는다 | 거부되면 빈 지도가 남지 않는다 |

## Story List

### [x] Story 1: 지역 배치 파일과 만드는 스크립트
- **Type**: tdd
- **Goal**: 306개 지역과 방의 자리를 `data/world/map.json`으로 만들고, 고침 파일과 동기화 검사를 두며, 나누는 코드를 한 벌로 합친다.
- **Tasks**:
  - [x] T1.1 — 배치 생성의 실패 테스트를 쓴다
    - 새 파일: `packages/port/worldRegions.test.js`(작은 합성 월드), `packages/port/worldMapSync.test.js`(커밋된 데이터). `roomFilesSync.test.js`의 방식과 다시 만드는 명령 안내를 따른다.
  - [x] T1.2 — 지역을 나누는 코드를 `packages/port/worldRegions.js`로 옮긴다
    - `docs/design/world-map/regions.cjs`를 옮기고, `build.cjs`와 `mockup.cjs`에 겹친 방위 벡터와 숨은 출구 판정도 여기 한 벌로 둔다.
    - 나누는 규칙과 순서는 바꾸지 않는다.
  - [x] T1.3 — 설계 도구가 옮긴 코드를 쓰게 고친다
    - `build.cjs`, `mockup.cjs`가 `../../../packages/port/worldRegions.js`를 읽고 `regions.cjs`는 지운다.
  - [x] T1.4 — 고침 파일을 적용하는 생성 스크립트를 만든다
    - 새 파일: `packages/port/buildWorldMap.js`. 실행: `node packages/port/buildWorldMap.js`.
    - 담는 것: 지역 번호와 이름, 방마다 지역과 자리, 다른 지역으로 가는 출구 표(출구가 있는 방, 출구 이름, 도착 방, 자리), 처음부터 보이는 지역 표시.
    - XSECRT·XNOSEE 출구의 표는 적지 않는다. XINVIS는 적는다.
    - 고침 파일이 없는 방을 가리키거나, 한 지역을 두 이름으로 고치거나, 옮긴 자리가 다른 방이나 표와 겹치면 까닭을 적고 실패한다.
  - [x] T1.5 — 고침 파일과 배치 파일을 만들어 넣는다
    - `data/world/map-overrides.json`: 1001 → `상가 1층`, 49 → `마을 거리`, 1070 → `본관 지하 1층`. 방의 자리는 비워 둔다.
  - [x] T1.6 — `knip.json`의 port 진입점에 생성 스크립트를 더한다
  - [x] T1.7 — `docs/design/world-map/README.md`를 고친다
    - 나누는 코드의 새 자리, `map.json`을 다시 만드는 명령, 고침 파일로 이름과 자리를 고치는 법을 적는다. "게임이 쓰는 코드가 아니다"를 지금에 맞게 고친다.
- **Completion Criteria**:
  - [x] `pnpm --filter @muhan/port test`가 통과하고, `worldMapSync.test.js`가 다음을 확인한다: 지역 306개, 방 2개 이상인 지역 160개, 가장 큰 지역 106방, 모든 방이 지역 하나에 놓임, 처음부터 보이는 지역 6개에 121방, 고친 이름 3개, `본관 2층`·`본관 3층`·`본관 4층`은 자동 이름, XSECRT·XNOSEE 출구 표 0개
  - [x] 같은 테스트에서 다시 만든 결과가 커밋된 `map.json`과 다르면 실패하고, 실패 문구에 다시 만드는 명령이 나온다
  - [x] `worldRegions.test.js`에서 고침 파일이 없는 방을 가리킬 때, 자리가 겹칠 때, 지역에 놓이지 않은 방이 있을 때 각각 실패한다
  - [x] 지역 번호가 바뀌게 방을 더한 합성 월드에서도 방 번호로 가리킨 이름이 같은 지역에 붙는다
  - [x] `node docs/design/world-map/build.cjs && node docs/design/world-map/mockup.cjs` 뒤 `git diff --exit-code -- 'docs/design/world-map/*.html'`이 0으로 끝난다(옮기기 전과 결과가 같다)
  - [x] `git ls-files docs/design/world-map/regions.cjs`의 출력이 없다
  - [x] 공통 검사 통과
- **Done**: 1f39fd8e475c46baccc5e266cb9140d70b72b76b
- **Commit**: `feat(port): 지역 배치 파일과 만드는 스크립트를 더한다`
  ```
  지역을 나누는 코드를 한 벌로 합쳐 설계 도구와 함께 쓴다.
  사람이 정한 이름은 map-overrides.json에 두어 다시 만들어도 남는다.
  ```

### [x] Story 2: 시야 판정을 공용 모듈로 분리
- **Type**: refactor
- **Goal**: 방 화면의 투영기 안에 있는 시야 판정을 따로 부를 수 있게 하고 동작은 그대로 둔다.
- **Tasks**:
  - [x] T2.1 — 분리할 판정의 현재 동작을 테스트로 고정한다
    - 새 파일: `packages/server/src/world/roomSightJudge.test.ts`. 실명, 어두운 방, 자기 빛, 같은 방 사람의 빛, 밤낮을 다룬다.
  - [x] T2.2 — 판정을 `packages/server/src/world/roomSightJudge.ts`로 뺀다
    - `createRoomViewProjector`의 플래그·시야 특성·어둠·점유자 빛 캐시와 `judgeSight` 호출을 옮긴다.
    - 필요한 입력만 담은 작은 타입을 두고 `RoomViewSources`가 그것을 넓혀 순환 import를 막는다.
  - [x] T2.3 — 투영기가 뺀 모듈을 쓰게 한다
  - [x] T2.4 — 판정 횟수와 수신자 사이의 재사용이 그대로인지 확인한다
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world src/ws/roomSightLiveWorld.integration.test.ts`가 통과하고, 기존 테스트의 기대값을 고치지 않았다
  - [x] 방 화면의 판정 횟수를 세는 기존 테스트가 고치지 않은 채 통과한다(재사용 유지)
  - [x] `grep -rn 'judgeSight(' packages/server/src --include='*.ts' --exclude='*.test.ts'`에서 방을 보는 판정의 호출이 `roomSightJudge.ts` 한 곳이다(정의 줄 제외)
  - [x] 공통 검사 통과
- **Done**: 1a4ad732ce83ec335c19f4f1a5d31018d05a0f13
- **Commit**: `refactor(server): 방 시야 판정을 공용 모듈로 나눈다`

### [x] Story 3: 탐험 기록의 필드와 배치 읽기
- **Type**: tdd
- **Goal**: 가 본 방을 담는 저장 형식과, 배치 파일을 검증해 읽고 아는 방을 판정하는 순수 함수를 둔다.
- **Tasks**:
  - [x] T3.1 — 필드, 비트열, 배치 읽기의 실패 테스트를 쓴다
  - [x] T3.2 — 캐릭터 스키마에 선택 필드 `exploredRooms`를 더한다
    - `packages/shared/src/schema/character.ts`. base64 형식, 최대 1,504자(9,001비트 = 1,126바이트). 문서 버전과 백필은 건드리지 않는다.
  - [x] T3.3 — 비트열을 읽고 더하는 함수를 만든다
    - 새 파일: `packages/server/src/exploration/exploredRooms.ts`. 읽기는 전체를 풀지 않는다. 더하기는 새 문자열을 돌려주고, 이미 있으면 같은 문자열을 돌려준다. 0~9000 밖의 번호는 읽으면 거짓, 더하면 그대로다.
  - [x] T3.4 — 배치 파일을 검증해 색인하는 함수를 만든다
    - 새 파일: `packages/server/src/world/worldMap.ts`. `loadWorldFile`로 읽고 Zod로 검증한다. 방 → 지역·자리, 지역 → 방·출구 표, 처음부터 보이는 방의 색인을 둔다.
  - [x] T3.5 — 아는 방과 아는 지역을 판정하는 함수를 만든다
    - 새 파일: `packages/server/src/exploration/knownPlaces.ts`. 아는 방은 기록한 방과 처음부터 보이는 방, 아는 지역은 아는 방이 하나라도 있는 지역이다.
- **Completion Criteria**:
  - [x] `packages/shared/src/schema/character.test.ts`: 필드가 없는 문서가 그대로 통과하고 필드가 생기지 않는다. 1,504자는 통과하고 더 길거나 base64가 아니면 거부한다
  - [x] `packages/server/src/exploration/exploredRooms.test.ts`: fast-check로 임의의 번호 집합을 더한 뒤 읽은 결과가 집합과 같다. 0과 9000이 들어가고, 원래 문자열은 바뀌지 않는다
  - [x] 같은 파일: `rooms.json`의 가장 큰 방 번호가 상한 안이고, 모든 방을 더한 문자열이 스키마를 통과한다
  - [x] `packages/server/src/world/worldMap.test.ts`: 커밋된 `map.json`을 읽어 121방이 처음부터 보이고, 형식이 틀린 파일은 까닭을 담은 오류로 실패한다
  - [x] `packages/server/src/exploration/knownPlaces.test.ts`: 빈 기록이면 아는 방 121개, 아는 지역 6개다. 다른 지역의 방 하나를 더하면 아는 지역이 7개다
  - [x] `characterPatchSchema`(`packages/server/src/repo/characterSchemas.ts`)가 새 필드를 받고 틀린 값을 거부하는 테스트가 있다
  - [x] 공통 검사 통과
- **Done**: 61615e61b247d143ea71950a03c658fb74a88507
- **Commit**: `feat(server): 가 본 방의 저장 형식과 지역 배치 읽기를 더한다`

### [x] Story 4: 방에 들어가거나 `봐`를 할 때 기록
- **Type**: tdd
- **Goal**: 방이 보일 때만 가 본 방을 기록하고, 모든 진입 경로에서 기록이 저장까지 남는다.
- **Tasks**:
  - [x] T4.1 — 경로마다 기록이 남는지 보는 통합 테스트를 먼저 쓴다
    - 새 파일: `packages/server/src/ws/exploredRoomsLiveWorld.integration.test.ts`. 하네스는 `movementLiveWorld.testutil.ts`, `followLiveWorld.testutil.ts`와 귀환·도망·사망 통합 테스트의 것을 쓴다.
    - 귀환과 부활의 도착 방은 실제 배치에서 처음부터 보이는 방이라 저장되지 않는다. 이 테스트는 도착 방이 처음부터 보이지 않는 배치를 주입한다.
  - [x] T4.2 — 기록기를 만든다
    - 새 파일: `packages/server/src/exploration/explorationRecorder.ts`. 인자는 방과 캐릭터 번호다. 순서: 라이브 문서 조회 → 이미 아는 방이면 끝 → 시야 판정(Story 2) → 제자리 갱신 → 저장 표시.
    - 훅이 불릴 때 문서의 `currentRoom`은 아직 옛 방이다. 문서가 아니라 인자로 받은 방을 쓴다.
    - 저장 표시는 새로 적었을 때만 한다. 접속 경로에는 표시하는 다른 곳이 없다.
    - 실패는 잡아 로그로 남기고 던지지 않는다.
  - [x] T4.3 — 배치를 부팅 때 읽어 라이브 월드 묶음에 싣는다
    - `packages/server/src/index.ts`, `ws/liveWorldWiringBundle.ts`(선택 필드 `worldMap`).
  - [x] T4.4 — 진입 훅에 기록기를 붙인다
    - `ws/liveWorldWiring.ts`에서 격리한 방 훅(접속과 이동이 쓰는 것)에 붙인다. 월드 훅과 기록기는 따로 격리해, 한쪽이 던져도 다른 쪽은 돈다.
  - [x] T4.5 — 사망 부활에 기록 단계를 더한다
    - `ws/assembleDeathSeams.ts`에서 부활 문서를 등록하고 캐릭터의 저장 표시를 한 바로 뒤, 물건의 저장 표시 앞에서 부른다. 새로 적었으면 기록기가 다시 표시해 마지막 사본에 담긴다. 파일이 이미 799줄이라 이 단계나 이웃한 단계를 다른 모듈로 뺀다.
  - [x] T4.6 — 대상 없는 `봐`가 결과를 만들기 전에 기록기를 부르게 한다
    - `ws/infoDeps.ts`, `ws/handlers/infoLook.ts`. 출구 너머를 보는 분기는 부르지 않는다.
  - [x] T4.7 — 기존 테스트의 저장 표시 횟수가 그대로인지 확인한다
    - 배치를 주입하지 않은 조립에서는 기록기가 없으므로 횟수가 바뀌지 않아야 한다.
- **Completion Criteria**:
  - [x] `exploredRoomsLiveWorld.integration.test.ts`에 경로마다 하나 이상의 테스트가 있고 통과한다: 걷기(`world:move`), 이름 있는 출구(`world:go`), 따라가기, 도망, 귀환, 순간 이동 주문, 초인의 돌, 사망 부활, 접속
  - [x] 각 테스트는 동작이 모두 끝난 뒤 레지스트리의 문서와 저장 표시로 넘어간 마지막 사본 양쪽에 방이 있는지 본다
  - [x] 저장한 뒤 다시 접속한 캐릭터의 기록이 남아 있다
  - [x] 어두운 방과 눈이 먼 상태로 들어간 방은 기록되지 않고, 같은 방에서 불을 켜고 `봐`를 하면 기록된다
  - [x] 출구 너머를 엿본 방은 기록되지 않는다
  - [x] 처음부터 보이는 방과 이미 기록한 방에서는 기록기가 저장 표시를 하지 않는다(`packages/server/src/exploration/explorationRecorder.test.ts`)
  - [x] 기록기가 던지게 만들어도 이동, 접속, 부활, `봐`의 결과가 온다. 월드 훅이 던져도 기록은 남는다
  - [x] 기존 `ws/**/*.test.ts`의 저장 표시 횟수 기대값을 고치지 않고 통과한다
  - [x] `wc -l packages/server/src/ws/assembleDeathSeams.ts`가 800 이하다
  - [x] 공통 검사 통과
- **Done**: 330bb5cd79ec577b33e94baf79b00100655cd6c8
- **Commit**: `feat(server): 보이는 방에 들어가면 가 본 방으로 기록한다`

### [x] Story 5: 가림 규칙과 옆방 이름
- **Type**: tdd
- **Goal**: 출구 너머를 아는지 정하는 서버 함수 하나를 두고, 방 화면과 `봐` 결과에 관찰자마다 다른 `exitPlaces`를 싣는다.
- **Tasks**:
  - [x] T5.1 — 가림 규칙과 `exitPlaces`의 실패 테스트를 쓴다
  - [x] T5.2 — `roomViewShape`에 필수 필드 `exitPlaces`를 더하고 버전을 91로 올린다
    - `packages/shared/src/protocol/roomView.ts`, `version.ts`(주석 포함), `version.test.ts`. 값은 이름, `null`(모름), 빈 문자열(이름 없는 방)이다. `exits`와 길이가 다르면 거부한다.
    - `worldEvents.ts`의 `world:room`은 `roomViewSchema`가 아니라 `...roomViewShape`를 펼쳐 만든다. 길이 검사를 공용 함수로 두고 `roomViewSchema`와 `worldRoomEventSchema` 양쪽에 단다.
  - [x] T5.3 — 출구 너머의 가림 규칙 함수를 만든다
    - 새 파일: `packages/server/src/exploration/revealExit.ts`. 보이는 출구인지(비밀, 안 보임, 투명 감지)와 도착 방을 아는지를 함께 정한다. 출구가 보이는지는 `world/roomView.ts`의 지금 규칙을 함께 쓰고 베끼지 않는다. 이어진 방이 없으면 모름이다.
  - [x] T5.4 — 방 투영이 관찰자마다 `exitPlaces`를 만들게 한다
    - `RoomViewSources`에 관찰자의 방 이름 리졸버를 더한다. 출구·물건·몬스터의 사본은 지금처럼 나눠 쓰고, 도착 방 번호는 서버 안에만 둔다. 가려진 방은 빈 배열이다.
    - 이 묶음을 필드마다 옮겨 적는 조립(`ws/*Deps.ts`, `ws/*Wiring.ts`, `ws/handlers/*`)도 모두 고친다. 필수 필드로 두면 빠진 곳을 타입 체크가 찾는다.
  - [x] T5.5 — 방 정보를 손으로 만드는 테스트 자료에 새 필드를 넣는다
    - 약 41개 파일, 80여 곳이다. 되풀이되는 곳은 기존 `roomFixtures.testutil.ts`의 도우미로 바꾸고, 도우미의 기본값은 출구 수만큼의 `null`이다.
  - [x] T5.6 — 수신자끼리 나눠 쓰는 재사용이 유지되는지 확인한다
- **Completion Criteria**:
  - [x] `packages/server/src/exploration/revealExit.test.ts`: 스펙 §3.3 표의 출구에 관한 줄마다 테스트가 있다(아는 방, 안 가 본 방, XSECRT, XNOSEE, XINVIS 감지·비감지, 이어진 방 없음). 86번 방의 출구 `수련장`은 기록이 없으면 모름이다
  - [x] `packages/server/src/world/roomView.exitPlaces.test.ts`: `exits`와 길이·순서가 같고, 이름이 빈 방은 `''`, 가려진 방은 `[]`이다
  - [x] 같은 방의 두 사람에게 서로 다른 `exitPlaces`가 가고, `exits`·`items`·`creatures`는 같은 참조다(재사용 유지)
  - [x] `world:room`과 `봐` 결과의 직렬화한 글에 도착 방 번호가 없다. 실제 월드와 임의의 기록으로 돌린 fast-check 테스트에서 모르는 방은 모두 `null`이다
  - [x] `pnpm --filter shared exec vitest run src/protocol`이 통과하고 `PROTOCOL_VERSION`이 91이다. `world:room`과 `봐` 결과 각각에서 `exitPlaces`의 길이가 `exits`와 다르면 거부하는 테스트가 있다
  - [x] 공통 검사 통과
- **Done**: 2d7d3dceaaa3f102998bfb2af5bc2a41eaaadb1a
- **Commit**: `feat(server): 방 정보에 가 본 옆방의 이름을 싣는다`
  ```
  아는 방이면 이름, 모르면 null이고 관찰자마다 다르다.
  프로토콜 버전을 91로 올린다.
  ```

### [x] Story 6: 지역 지도 명령과 답
- **Type**: tdd
- **Goal**: `map:view`를 받으면 가림 규칙을 거친 지역 하나의 지도를 요청한 사람에게만 보낸다.
- **Tasks**:
  - [x] T6.1 — 명령과 이벤트의 스키마, 지도 투영의 실패 테스트를 쓴다
  - [x] T6.2 — `map:view`와 `map:result`의 스키마를 더한다
    - 새 파일: `packages/shared/src/protocol/mapEvents.ts`. `commands.ts`, `events.ts`, `index.ts`에 싣고 버전 91의 주석에 더한다.
    - `map:result`: 지역(번호, 이름, 방 목록), 아는 지역 목록(번호, 이름), 지금 방 번호(모르면 키 없음).
    - 방: 번호, 이름, 설명, 자리, 출구. 출구는 셋으로 가른다: 같은 지역의 아는 방(이름, 방 번호), 모름(이름만), 다른 지역(이름, 표의 자리, 도착 지역의 번호와 이름 또는 `null`).
    - 이름이 빈 방, 최대 길이, 배열 상한을 스키마에 적는다.
  - [x] T6.3 — 지역 하나를 가려서 투영하는 함수를 만든다
    - 새 파일: `packages/server/src/exploration/projectRegionMap.ts`. 출구마다 Story 5의 `revealExit`를 부른다. 모르는 방의 수나 남은 지역의 수를 싣지 않는다.
  - [x] T6.4 — `map:view` 핸들러를 만들고 등록한다
    - 새 파일: `packages/server/src/ws/handlers/mapView.ts`, `ws/mapDeps.ts`. `ws/router.ts`, `ws/commandRegistryDeps.ts`에 잇는다. 배치가 없으면 등록하지 않는다.
    - 먼저 지금 방을 기록한 뒤 투영한다. 어둡거나 눈이 멀면 지금 방 번호를 빼고, 지역을 지정하지 않았으면 방 1001이 속한 지역을 보낸다.
    - 모르는 지역과 없는 지역은 같은 코드와 같은 문구로 거부한다.
  - [x] T6.5 — 새 이벤트를 클라이언트의 이벤트 분류표에 더한다
    - `components/logCategory.ts`, `components/combatLogFilter.ts`, `components/describeEvent.ts`(그리지 않음), `transport/errorLifetime.ts`(본인 요청의 성공), `test/serverEventSamples.*.testutil.ts`와 분류를 고정한 테스트. 빠지면 타입 체크가 실패한다.
- **Completion Criteria**:
  - [x] `packages/shared/src/protocol/mapEvents.test.ts`: 모름 출구에 방 번호나 도착 이름을 더한 이벤트를 거부한다
  - [x] `packages/server/src/exploration/projectRegionMap.test.ts`: 스펙 §3.3 표의 모든 줄에 테스트가 있다. 아는 지역이라도 도착 방에 안 가 봤으면 출구 표가 모름이다
  - [x] `packages/server/src/exploration/projectRegionMap.property.test.ts`: 실제 월드와 임의의 기록에서 실린 방 번호가 모두 아는 방이고, 실린 지역이 모두 아는 지역이며, 비밀 출구가 없다. 표본 수를 정해 1분 안에 끝난다
  - [x] 모든 방을 아는 캐릭터의 106방 지역 답이 1MB보다 작고, 잰 바이트 수를 테스트 이름이나 주석에 적었다
  - [x] `packages/server/src/ws/mapViewLiveWorld.integration.test.ts`: 같은 방의 다른 사람에게 아무것도 가지 않는다. 어두운 방과 눈이 먼 상태에서 지금 방 번호가 없고 `상가 1층`이 온다. 불을 켜고 열면 지금 방이 기록되고 지도에 나온다
  - [x] 같은 파일: 모르는 지역과 없는 지역에 대한 답이 요청 번호를 빼고 깊은 비교로 같다
  - [x] 배치 없는 조립에서 `map:view`는 `unknown_type`이다
  - [x] 공통 검사 통과
- **Done**: 6da8088cf64947cd12be7953193bf2563dc76eca
- **Commit**: `feat(server): 가 본 곳만 담은 지역 지도를 보낸다`

### [x] Story 7: 출구 칸을 인접 지도로 바꾸기
- **Type**: tdd
- **Goal**: 방 패널의 출구 칸이 갈 수 있는 방향의 옆방 이름이나 `?`를 보이고, 누르면 지금처럼 이동한다.
- **Tasks**:
  - [x] T7.1 — 배치와 읽히는 이름의 실패 테스트를 쓴다
  - [x] T7.2 — 출구와 가는 곳을 함께 배치하는 함수로 바꾼다
    - `packages/client/src/components/exitLayout.ts`. 칸의 자리, 접은 줄, `위`·`밑`, 그 밖의 출구를 돌려준다. 같은 방향이 두 번 오면 두 번째부터 그 밖의 출구다. 이름이 아니라 자리(index)로 `exitPlaces`와 짝짓는다. 출구 줄이 쓰는 `exitKeys`는 남긴다.
  - [x] T7.3 — 인접 지도 컴포넌트를 만들고 `ExitGrid`를 지운다
    - 새 파일: `components/ExitMap.tsx`, `ExitMap.module.css`, `ExitMap.test.tsx`. 지우는 파일: `ExitGrid.tsx`, `.module.css`, `.test.tsx`.
    - 칸 높이는 `보통`에서 56px이고 글자 크기를 따라 커진다. 방 이름은 두 줄까지, 모르면 점선과 `?`, 빈 이름은 `이름 없는 곳`이다. 잇는 선은 장식이라 읽히지 않는다.
    - DOM의 차례는 북서, 북, 북동, 위, 서, 동, 남서, 남, 남동, 밑, 그 밖이고, `위`·`밑`의 자리는 CSS로 아래에 둔다.
    - `위`·`밑`에는 가는 곳의 이름을 함께, 그 밖의 버튼에는 출구 이름만 적는다. 그 밖의 버튼도 모르면 점선이고, 가는 곳은 접근성 이름에 넣는다.
  - [x] T7.4 — 방 패널에 잇고 이동과 로그가 그대로인지 확인한다
  - [x] T7.5 — 실제 브라우저의 배치를 보는 e2e를 쓴다
    - 새 파일: `packages/client/e2e/exitMap.spec.ts`(가짜 게임 서버).
  - [x] T7.6 — 인접 지도의 실제 높이와 이름이 잘리는 정도를 잰다
    - 스펙 §6의 첫째 항목이다. `rooms.json`에서 이름이 긴 방과 출구가 많은 방을 포함해 방 60개를 골라, 1440px `보통`, 1440px `더 크게`, 390px `보통`, 320px `더 크게`에서 지도 높이(중앙값, 최대)와 이름이 두 줄을 넘어 잘린 칸의 비율을 잰다. 네 화면을 나란히 돌린다.
    - 결과를 Story 보고서에 적고 사용자에게 보인다. 치수를 바꾸기로 하면 이 Story에서 고친다.
- **Completion Criteria**:
  - [x] `exitLayout.test.ts`: 출구가 없는 줄은 결과에 없고, 방향 출구가 없으면 가운데 줄 하나만 남는다. 같은 방향 두 개의 이름이 서로 바뀌지 않는다
  - [x] `ExitMap.test.tsx`: 버튼 이름이 `북, 분수대`, `북, 안 가 본 곳`, `북, 이름 없는 곳`이고, 버튼의 차례가 T7.3의 차례와 같다. 방향이 없는 출구의 버튼은 보이는 글이 출구 이름뿐이고, 접근성 이름에는 가는 곳이나 `안 가 본 곳`이 들어간다. 못 가는 방향은 그려지지 않는다
  - [x] `RoomPanel.test.tsx`와 `App.test.tsx`: 누르면 그 출구 이름으로 `world:move`가 나가고 같은 명령이 로그에 남는다(이동과 로그 유지)
  - [x] `pnpm --filter client e2e exitMap.spec.ts` 통과: 칸 높이가 `보통`에서 56px, `더 크게`에서 더 높다. 이동해 누른 버튼이 사라지면 초점이 출구 칸에 남는다. 폭 320px `더 크게`에서 `document.documentElement.scrollWidth`가 화면 폭을 넘지 않는다
  - [x] Story 보고서에 T7.6의 네 화면 수치가 있다
  - [x] `grep -rn 'ExitGrid' packages/client --include='*.ts' --include='*.tsx' --include='*.css' --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=coverage`가 출력 없이 1로 끝난다
  - [x] 공통 검사 통과
- **Done**: ba598406866c02240ff37c1f894e931f2127dafd
- **Commit**: `feat(client): 출구 칸에 옆방 이름을 지도로 보인다`

### [x] Story 8: 지역 지도 열기와 그림
- **Type**: tdd
- **Goal**: `지도` 버튼이나 명령으로 지금 방이 가운데인 지역 지도를 열고, `닫기`나 Esc로 닫으면 초점이 돌아간다.
- **Tasks**:
  - [x] T8.1 — 지도 상태, 열고 닫기, 그림의 실패 테스트를 쓴다
  - [x] T8.2 — 지도 상태를 별도 모듈에 두고 로그에 넣지 않는다
    - 새 파일: `packages/client/src/transport/mapState.ts`. `map:result`는 이벤트 로그에 적지 않고 스냅샷의 `map`만 바꾼다. 요청 오류를 지우는 처리는 그대로 거친다. 새로 들어가면 비우고, 다른 캐릭터로 이어지면 비운다(`knownSpellsState.ts` 선례).
    - `wsClient.ts`는 793줄이다. `commandsFrom` 같은 순수 함수를 `appendBounded.ts` 곁으로 옮겨 상한을 지킨다.
  - [x] T8.3 — 입력줄이 `지도`를 `map:view`로 풀게 한다
    - `commandLine/interpretCommandLine.ts`. 원본 명령표(`oracleVerbTable.ts`)에는 넣지 않는다. 표에 `지도`이거나 `지도`로 시작하는 동사가 없어 가로채는 원본 명령이 없다. 인자 없이 정확히 `지도`일 때만 푼다.
    - `commandLine/commandText.ts`의 `PLAIN_COMMAND_TEXT`에 `지도`를 더하고 `useGameActions.ts`에 여는 동작을 둔다. 버튼으로 열어도 로그에 `지도`가 남는다.
  - [x] T8.4 — 여는 상태와 초점을 맡는 훅을 만든다
    - 새 파일: `components/useRegionMap.ts`. 요청한 답이 오면 연다. 닫은 뒤에 온 답으로 열지 않는다. 연결이 끊기거나 게임을 나가거나 글쓰기 칸이 열리면 닫는다.
    - Esc는 문서의 캡처 단계에서 듣고 지도만 닫는다. 입력줄의 글과 열린 방 패널은 그대로다. 한글 조합 중의 Esc는 `DESIGN.md`의 규칙대로 무시한다(`isComposingKey`).
    - 닫으면 연 요소로, 그 요소가 사라졌으면 입력줄로 초점을 옮긴다.
  - [x] T8.5 — 지도 화면과 그림을 만든다
    - 새 파일: `components/RegionMap.tsx`, `RegionMapPicture.tsx`, `regionMapGeometry.ts`(순수 계산)와 CSS. 로그의 자리에 겹쳐 놓는다.
    - 방, 아는 방 사이의 선, 지금 방 표시, 다른 지역으로 가는 표, 모르는 방위 출구의 짧은 선과 `?`를 그린다. 그림은 접근성 이름 하나만 가진다.
    - 지금 방 번호가 없으면 `지금 있는 곳을 알 수 없습니다`를 알린다.
  - [x] T8.6 — 방 패널의 `지도` 버튼을 출구 칸의 조건에서 떼어 단다
    - 가려진 방, 출구가 없는 방에서도 보인다. 글쓰기 칸이 열렸거나 연결이 준비되지 않았으면 누를 수 없다.
- **Completion Criteria**:
  - [x] `transport/wsClient.map.test.ts`: `map:result`를 받아도 `events` 배열의 참조와 길이가 그대로고 `map`이 바뀐다. 다른 캐릭터로 이어지면 `map`이 `null`이다
  - [x] `commandLine/interpretCommandLine.map.test.ts`: `지도`는 `{ type: 'map:view' }`로 풀리고, `지도`를 모르는 명령이라고 하지 않는다. 명령표에 `지도`로 시작하는 동사가 생기면 실패하는 테스트가 있다
  - [x] `App.map.test.tsx`: 버튼과 명령 각각으로 열고, `닫기`와 Esc로 닫으면 연 요소에 초점이 있다. 로그, 머리글, 입력줄 어디에 초점이 있어도 Esc 한 번에 닫힌다. 입력줄에 쓰던 글은 남는다
  - [x] 같은 파일: 거부가 오면 지도가 열리지 않고 배너가 보인다. 닫은 뒤에 온 답으로 다시 열리지 않는다
  - [x] `RoomPanel.test.tsx`: 어두운 방, 눈이 먼 상태, 출구가 없는 방에 `지도` 버튼이 있다
  - [x] `regionMapGeometry.test.ts`: 지금 방이 화면 가운데 오고, 모르는 방위 출구의 선이 그 방향으로 난다
  - [x] `pnpm --filter client e2e regionMap.spec.ts` 통과(새 파일, 가짜 게임 서버): 넓은 화면에서 지도를 열면 로그 자리를 덮고 지금 방이 지도 가운데 있다(오차 2px)
  - [x] `wc -l packages/client/src/transport/wsClient.ts`가 800 이하다
  - [x] 공통 검사 통과
- **Done**: b3e0c6f398b31c89cbcc3033f8694bf94354f993
- **Commit**: `feat(client): 지도 버튼과 명령으로 지역 지도를 연다`

### [x] Story 9: 지역 지도의 조작과 방 정보
- **Type**: tdd
- **Goal**: 지도를 끌고 키우고 화살표 키로 옮기며, 방의 정보를 보고 아는 다른 지역으로 바꾼다.
- **Tasks**:
  - [x] T9.1 — 시점 계산과 지역 바꾸기의 실패 테스트를 쓴다
  - [x] T9.2 — 끌기, 확대와 축소, 화살표 키를 더한다
    - 새 파일: `components/useMapViewport.ts`. 계산은 `regionMapGeometry.ts`에 둔다. 마우스 끌기와 바퀴, 두 손가락, `확대`·`축소` 버튼, 그림에 초점이 있을 때의 화살표 키를 받는다. 배율의 위아래를 정하고, 지도가 화면 밖으로 다 나가지 않게 한다.
    - 끌기와 누르기는 움직인 거리로 가른다.
  - [x] T9.3 — 누른 방의 이름, 출구, 설명을 보인다
    - 새 파일: `components/RegionMapRoomInfo.tsx`. 방위가 없는 모르는 출구도 `안 가 본 곳`으로 적는다. 이동 명령을 보내지 않는다.
  - [x] T9.4 — 출구 표와 지역 선택 창으로 지역을 바꾼다
    - 아는 지역의 표를 누르거나 선택 창에서 고르면 그 번호로 `map:view`를 보낸다. 모르는 표는 `?`이고 누를 수 없다. 바꾼 지역에 지금 방이 없으면 지역 전체가 보이게 놓는다.
  - [x] T9.5 — 연 사이 방이 바뀌면 보던 지역을 다시 청한다
    - 마지막에 청한 지역 번호로 청한다. 같은 방의 갱신에는 청하지 않는다. 보던 자리와 배율, 고른 방은 지역이 같으면 그대로 둔다.
- **Completion Criteria**:
  - [x] `regionMapGeometry.test.ts`: 확대해도 가리킨 점이 제자리에 있고, 배율과 옮긴 거리가 상한을 넘지 않는다
  - [x] `RegionMap.test.tsx`: 화살표 키 네 개가 각 방향으로 옮기고, 입력줄에 초점이 있을 때는 옮기지 않는다
  - [x] 같은 파일: 방을 누르면 이름, 출구, 설명이 보이고 `world:move`를 포함해 아무 명령도 나가지 않는다
  - [x] 같은 파일: 아는 표와 선택 창은 그 지역 번호로 `map:view`를 보내고, 모르는 표를 눌러도 아무것도 나가지 않는다. 선택 창에는 받은 지역만 있다
  - [x] `App.map.test.tsx`: 연 채로 다른 방의 `world:room`이 오면 보던 지역 번호로 `map:view`가 한 번 나가고, 같은 방의 갱신과 닫힌 동안에는 나가지 않는다
  - [x] `pnpm --filter client e2e regionMap.spec.ts` 통과: 마우스로 끈 만큼 그림이 움직이고, 끈 뒤 손을 떼도 방이 골라지지 않는다
  - [x] 공통 검사 통과
- **Done**: 224fa4561c1f125b134dab49d3d97772bc6729a3
- **Commit**: `feat(client): 지역 지도를 움직이고 아는 지역으로 바꿔 본다`

### [x] Story 10: 지도의 목록 보기
- **Type**: tdd
- **Goal**: 그림과 같은 정보를 글로 읽을 수 있는 목록을 둔다.
- **Tasks**:
  - [x] T10.1 — 목록 문장의 실패 테스트를 쓴다
  - [x] T10.2 — 방 하나를 문장으로 적는 함수를 만든다
    - 새 파일: `components/regionMapText.ts`. 예: `광장, 지금 있는 방. 북: 분수대. 동: 안 가 본 곳.` 다른 지역으로 가는 아는 출구는 지역 이름, 이름이 빈 방은 `이름 없는 곳`, 출구가 없으면 없다고 적는다.
  - [x] T10.3 — `목록`과 그림을 바꾸는 버튼과 목록을 만든다
    - 새 파일: `components/RegionMapList.tsx`. 방마다 Tab이 멈추지 않고, 목록 칸 하나만 키보드로 스크롤한다. 켜진 보기를 버튼의 상태로 알린다. 지역을 바꾸거나 지도가 갱신돼도 고른 보기를 유지한다.
  - [x] T10.4 — 106방 지역의 목록을 써 보고 차례를 정한다
    - 스펙 §6의 둘째 항목이다. 실제 106방 지역의 답을 가짜 서버로 보내 넓은 화면, 390px, 320px `더 크게`에서 목록 전체의 높이가 화면의 몇 배인지, 지금 방이 몇 번째인지, 처음 보이는 방이 몇 개인지 잰다.
    - 처음 만드는 차례는 서버가 보낸 차례다. 수치와 화면을 사용자에게 보이고, 가까운 방부터 보일지 묻는다. 바꾸기로 하면 이 Story에서 고친다.
- **Completion Criteria**:
  - [x] `regionMapText.test.ts`: 위 예문과 같은 글이 나오고, 다른 지역, 모름, 빈 이름, 출구 없음의 글을 각각 확인한다
  - [x] `RegionMapList.test.tsx`: 받은 방마다 항목이 하나 있고, 목록 안에서 Tab이 멈추는 곳이 목록 칸 하나뿐이다
  - [x] 같은 파일: 그림에 나오는 방, 출구, 모름의 수가 목록과 같다
  - [x] `pnpm --filter client e2e regionMap.spec.ts` 통과: 마우스 없이 `지도` 명령으로 열고, 목록으로 바꾸고, 지역을 바꾸고, Esc로 닫으면 초점이 입력줄에 있다
  - [x] Story 보고서에 T10.4의 수치와 정한 차례가 있다
  - [x] 공통 검사 통과
- **Done**: 4c790f10d92bac2de03c4b07678d9b8d04c768bf
- **Commit**: `feat(client): 지역 지도를 글 목록으로도 보인다`

### [x] Story 11: 휴대폰의 지도
- **Type**: tdd
- **Goal**: 폭 1080px 이하에서 출구 줄 끝의 고정된 버튼으로 지도를 열고 화면 전체로 본다.
- **Tasks**:
  - [x] T11.1 — 좁은 화면의 실패 테스트를 쓴다
  - [x] T11.2 — 출구 줄 끝에 스크롤되지 않는 `지도` 버튼을 둔다
    - `components/ExitRow.tsx`, `.module.css`. 버튼은 스크롤하는 목록 밖에 둔다. 방 정보가 가려졌거나 출구가 없어도 보인다. 방 패널이 열린 동안에는 출구와 함께 감추고 방 패널의 버튼을 쓴다.
    - 지금은 출구가 없으면 틀이 자리를 차지하지 않는다. 버튼이 생겨 그 규칙이 필요 없어지면 지운다.
  - [x] T11.3 — 좁은 화면에서 지도를 화면 전체로 연다
    - 뒤의 화면은 누르거나 초점이 갈 수 없다. 안전 영역을 피하고 버튼 높이는 44px이다. 서버 거부와 연결 끊김은 지도를 닫은 화면의 배너로 보인다.
    - 방 패널에서 열었으면 Esc가 지도만 닫고 패널은 남는다.
  - [x] T11.4 — 폭이 바뀔 때의 초점을 다룬다
    - 연 버튼이 사라졌으면 넓은 화면은 방 패널의 `지도` 버튼, 좁은 화면은 출구 줄의 `지도` 버튼으로 옮긴다.
  - [x] T11.5 — 흐린 끝과 낮은 화면의 기존 규칙이 유지되는지 확인한다
    - 출구 줄의 흐린 끝, 높이 600px 이하의 한 줄 배치, 높이 700px 이하에서 글쓰기 때 감추는 규칙이다.
- **Completion Criteria**:
  - [x] `App.narrow.test.tsx`, `App.narrowFocus.test.tsx`: 어두운 방, 눈이 먼 상태, 출구가 없는 방에 버튼이 있다. 방 패널을 열면 보이는 `지도` 버튼이 하나뿐이다. 방 패널에서 연 지도를 Esc로 닫으면 패널이 남고 초점이 그 버튼에 있다
  - [x] `pnpm --filter client e2e regionMapPhone.spec.ts` 통과(새 파일, 가짜 게임 서버): 390px에서 출구 줄을 끝까지 밀어도 버튼의 좌표가 같고, 버튼 높이가 44px 이상이며, 지도가 화면을 다 덮는다
  - [x] 같은 파일: 폭 320px `더 크게`에서 지도를 닫았을 때와 열었을 때(그림, 목록) 모두 `document.documentElement.scrollWidth`가 320 이하이고, `닫기`가 화면 안에 있다
  - [x] 같은 파일: 두 손가락으로 지도를 키워도 페이지가 확대되거나 스크롤되지 않는다
  - [x] `pnpm --filter client e2e overflowFade.spec.ts tightScreens.spec.ts textSize.spec.ts composeBox.spec.ts` 통과(기존 규칙 유지)
  - [x] 공통 검사 통과
- **Done**: 1087f6ba69e5cbef815012b5792e68ae4c370a32
- **Commit**: `feat(client): 휴대폰에서 지도를 화면 전체로 연다`

### [ ] Story 12: 실제 서버의 누출 확인과 디자인 문서
- **Type**: tdd
- **Goal**: 실제 서버와 브라우저로 기록부터 지도까지 이어 확인하고, 안 가 본 곳이 브라우저로 새지 않음을 검사하며, 화면 규칙을 문서에 적는다.
- **Tasks**:
  - [ ] T12.1 — 실제 서버로 걷고 지도를 여는 e2e를 쓴다
    - 새 파일: `packages/client/e2e/exploration.spec.ts`. 시드 캐릭터로 들어가 처음부터 보이는 지역 밖의 방까지 걷는다. 경로는 `rooms.json`에서 고정해 적고, 끝나면 `stackReset.ts`로 되돌린다.
  - [ ] T12.2 — 받은 모든 프레임에서 누출을 검사한다
    - 웹소켓 프레임을 처음부터 모은다. 지나온 방과 처음부터 보이는 방으로 아는 방을 계산하고, 모든 `exitPlaces`와 `map:result`를 `rooms.json`, `map.json`과 견준다.
    - 방 이름은 겹치는 것이 많아 글 검색만으로는 가릴 수 없다. 방 번호와 출구의 짝으로 견준다.
  - [ ] T12.3 — 배치 파일이 클라이언트 묶음에 들어가지 않는지 검사한다
  - [ ] T12.4 — `DESIGN.md`를 고친다
    - "팝업을 띄우지 않는다"에 지역 지도의 예외와 까닭을 적는다. 출구 칸의 4열 3행 설명을 인접 지도로 바꾸고 칸 높이, 점선과 `?`의 뜻을 적는다. 모바일 절에 출구 줄 끝의 `지도` 버튼과 전체 화면을, 동작 절에 Esc와 초점을 적는다.
  - [ ] T12.5 — 병합 전 버전과 전체 e2e를 확인한다
- **Completion Criteria**:
  - [ ] `docker compose up -d --build` 뒤 `pnpm --filter client e2e exploration.spec.ts` 통과: 새 방에 들어가면 지나온 방향이 이름으로 바뀌고, 다시 접속해도 남으며, `지도`에 그 방이 있다
  - [ ] 같은 파일의 누출 검사가 통과하고, 안 가 본 방의 이름을 일부러 넣은 프레임을 검사 함수에 주면 실패하는 테스트가 있다
  - [ ] `grep -rnE 'data/world|map\.json' packages/client/src --include='*.ts' --include='*.tsx'`가 출력 없이 1로 끝난다
  - [ ] `pnpm --filter client e2e`가 모두 통과한다
  - [ ] `DESIGN.md`에 `지도`, `점선`, `44px` 버튼, Esc의 규칙이 있고, 출구가 4열 3행이라는 문장이 없다
  - [ ] `PROTOCOL_VERSION`이 `git show origin/develop:packages/shared/src/protocol/version.ts`의 값 + 1이다
  - [ ] 공통 검사 통과
- **Commit**: `test(client): 지도가 안 가 본 곳을 흘리지 않는지 확인한다`
  ```
  실제 서버에서 걷고 다시 접속해 지도를 여는 흐름을 함께 본다.
  DESIGN.md에 인접 지도와 지역 지도의 규칙을 적는다.
  ```

## Risks

| 위험 | 대응 |
|---|---|
| 기록 뒤의 문서 교체가 기록을 덮는다 | Story 4에서 경로마다 동작이 끝난 뒤의 문서와 저장 사본을 함께 본다 |
| `exitPlaces`가 필수라 고칠 테스트 자료가 많다(약 41개 파일) | Story 5에서 도우미로 모은다. 기대값을 바꾸는 일과 섞지 않는다 |
| 방 화면을 여러 명에게 보낼 때 느려진다 | 나눠 쓰는 사본을 유지하고 관찰자마다 이름 배열만 만든다. 참조가 같은지 테스트로 고정한다 |
| `assembleDeathSeams.ts`와 `wsClient.ts`가 800줄에 닿아 있다 | 각 Story에서 먼저 일부를 옮긴다. 완료 기준에 줄 수를 둔다 |
| 지도의 Esc가 입력줄이나 방 패널의 Esc와 함께 처리된다 | 캡처 단계에서 받아 멈춘다. 입력줄의 글과 패널이 남는지 테스트한다 |
| 다른 토픽이 먼저 프로토콜 버전을 올린다 | 병합 직전에 다시 맞춘다(T12.5) |
