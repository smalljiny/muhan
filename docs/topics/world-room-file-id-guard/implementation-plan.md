# Implementation Plan: world-room-file-id-guard

## Overview
`packages/port/roomFilesSync.js`의 방별 방 파일 가드에 세 분류(`nameMismatches`·`duplicateFileIds`·`duplicateBundleIds`)를 더하고, `bundleCount`를 합치기 전 번들 배열 길이로 바꾼다. `formatRoomFileMismatches`는 새 분류를 기존과 같은 형식(앞 20개 + 총 개수)으로 싣고, 새 분류가 빠진 입력은 빈 배열로 다룬다. 어긋난 픽스처 (g)·(h)·(i)로 각 분류가 그 경우를 잡는 것을 먼저 RED로 확인한 뒤 구현한다. 실데이터 테스트는 새 세 분류가 비어 있음을 단언한다. 변경 파일은 `packages/port/roomFilesSync.js`와 `packages/port/roomFilesSync.test.js` 두 개다. 목표 4개가 한 반환 객체와 그 테스트를 넓히는 의존 사슬이라(spec §1.3) Story 하나로 묶는다.

## Spec Reference
> Based on: `docs/topics/world-room-file-id-guard/spec.md`

## Story List

### [ ] Story 1: 방별 방 파일 가드에 파일명·id 일치와 중복 id 분류 추가
- **Type**: tdd
- **Goal**: 가드가 파일명·`id` 불일치, 방별 파일 중복 `id`, 번들 중복 `id`를 각각 다른 분류로 보고하고, 실패 메시지가 원인 방을 가리키게 한다.
- **Tasks**:
  - [ ] T1.1 — Extend expected() helper with empty arrays for the three new fields
    - `packages/port/roomFilesSync.test.js`의 `expected()` 기본값에 `nameMismatches: []`, `duplicateFileIds: []`, `duplicateBundleIds: []`를 더한다
    - 기존 (a)~(f)는 단언을 바꾸지 않고 이 헬퍼로 계속 비교한다
  - [ ] T1.2 — Switch the two formatRoomFileMismatches unit tests to use expected()
    - 지금 분류 리터럴을 직접 넘기는 두 테스트(`어긋남 메시지는 …` 2건)를 `formatRoomFileMismatches(expected({ ... }))` 형태로 바꾼다
    - 새 분류가 빠진 입력(기존 리터럴 형태)을 `formatRoomFileMismatches`에 넘겨도 예외 없이 메시지를 만드는 단언 1건을 더한다
  - [ ] T1.3 — Add failing fixtures (g) name mismatch, (h) duplicate file id, (i) duplicate bundle id
    - (g) 번들 `[room(6), room(7)]`, 방별 파일 `r00006.json`에 `room(7)` 내용, `r00007.json` 없음 → `nameMismatches: [{ file: 'r00006.json', id: 7 }]`. 기존 분류 값(예: `onlyInBundle: [6]`)도 함께 `expected()`에 적는다
    - (h) 번들 `[room(1), room(2)]`, `r00001.json`·`r00002.json` 둘 다 `room(1)` 내용 → `duplicateFileIds: [1]`(그리고 `r00002.json`은 `nameMismatches`에도 들어간다)
    - (i) 번들 배열에 `room(3)`을 두 번 넣고 방별 파일은 `room(3)` 하나 → `duplicateBundleIds: [3]`, `bundleCount`는 합치기 전 배열 길이(2)
    - 정상 픽스처(a)는 세 새 분류가 빈 배열임을 보인다(T1.1 헬퍼로 충족)
    - 이 단계에서 `pnpm --filter @muhan/port test`가 (g)·(h)·(i)에서 실패하는 것(RED)을 확인한다
  - [ ] T1.4 — Add a message test that new categories print file name and id
    - `nameMismatches: [{ file: 'r00006.json', id: 7 }]`, `duplicateFileIds: [11]`, `duplicateBundleIds: [22]` 입력 → 메시지에 `r00006.json(id 7)`, `11`, `22`, 재생성 명령이 들어간다
  - [ ] T1.5 — Implement the three categories and pre-merge bundleCount in findRoomFileMismatches
    - 번들 배열을 먼저 읽고(`bundleRooms`), 배열에서 `id`별 등장 횟수를 센 뒤 2회 이상인 `id`를 `duplicateBundleIds`(오름차순)로 낸다. `Map` 합치기는 기존대로 둔다(중복 시 마지막 항목과 비교)
    - 방별 파일 반복에서 `r` + `id` 5자리 0채움 + `.json`과 파일명을 비교해 다르면 `{ file, id }`를 모으고 파일명 오름차순으로 낸다. `id`별 등장 횟수를 세어 2회 이상인 `id`를 `duplicateFileIds`(오름차순)로 낸다
    - `bundleCount`를 `bundleRooms.length`로 바꾼다. 기존 깊은 비교·`differing`·`onlyInFiles`·`onlyInBundle` 로직은 바꾸지 않는다
    - JSDoc 반환 타입에 새 필드를 적는다
  - [ ] T1.6 — Format new categories in formatRoomFileMismatches with first-20 and total
    - 이름 불일치는 `r00006.json(id 7)` 형태 항목으로, 중복 두 분류는 `id`로 기존 `formatCategory` 형식(앞 20개 + `외 N개` + 총 개수)을 따른다
    - 새 분류가 `undefined`면 빈 배열로 다룬다. 재생성 명령 줄은 그대로 둔다
  - [ ] T1.7 — Assert empty new categories in the real-data test
    - 실데이터 테스트에 `nameMismatches`·`duplicateFileIds`·`duplicateBundleIds`가 `[]`라는 단언 3건을 더한다(메시지 인자로 `formatRoomFileMismatches(result)`)
  - [ ] T1.8 — Verify generated data and oracle stay unchanged
- **Completion Criteria**:
  - [ ] T1.3의 (g)·(h)·(i) 테스트가 구현 전(T1.5 전)에 실패하는 것을 확인했다(RED)
  - [ ] `pnpm --filter @muhan/port test`가 exit 0으로 통과한다 — (a)~(f), (g)·(h)·(i), 메시지 테스트 3건 이상, 실데이터 테스트를 모두 포함한다
  - [ ] (g)는 `nameMismatches`에 `{ file: 'r00006.json', id: 7 }`, (h)는 `duplicateFileIds`에 `1`, (i)는 `duplicateBundleIds`에 `3`과 `bundleCount: 2`를 `assert.deepEqual`로 단언한다
  - [ ] 기존 (a)~(f)는 기대값 변경 없이(새 필드는 `expected()` 기본값 빈 배열) 통과한다
  - [ ] 새 분류가 빠진 입력을 `formatRoomFileMismatches`에 넘겨도 예외 없이 메시지를 반환하는 단언이 있다
  - [ ] 메시지 테스트가 `r00006.json(id 7)`과 중복 `id`, 재생성 명령이 메시지에 실리는 것을 단언한다
  - [ ] 실데이터 테스트가 `nameMismatches`·`duplicateFileIds`·`duplicateBundleIds`가 비어 있음을 단언하고 통과한다
  - [ ] `pnpm --filter @muhan/port lint`가 exit 0으로 통과한다
  - [ ] `packages/port/roomFilesSync.js`에 `require`가 `fs`·`path`·`util` 외에 늘지 않는다(의존성 없는 CommonJS 유지): `grep -c "require(" packages/port/roomFilesSync.js` 출력이 `3`
  - [ ] `git diff --name-only -- legacy/muhan data/world` 출력이 비어 있다(생성 데이터와 오라클 불변)
  - [ ] `git diff --name-only HEAD` 출력(토픽 폴더 `docs/topics/world-room-file-id-guard/` 제외)이 `packages/port/roomFilesSync.js`, `packages/port/roomFilesSync.test.js` 두 줄뿐이다(`convertWorld.js`·`PROTOCOL_VERSION` 불변)
- **Commit**: `feat(port): 방 파일 가드에 파일명·id 불일치와 중복 id 검사를 더한다`
  ```
  방별 방 파일 이름이 안의 id와 다르거나, 같은 id가 방별 파일 둘 이상 또는
  번들 rooms.json 안에 둘 이상 나오면 각각 nameMismatches·duplicateFileIds·
  duplicateBundleIds로 보고한다. bundleCount는 합치기 전 번들 배열 길이로 바꿔
  중복이 개수 대조를 가리지 않게 한다. 실패 메시지에 새 분류를 싣고 실데이터
  테스트가 세 분류가 비어 있음을 단언한다. (#297)
  ```
