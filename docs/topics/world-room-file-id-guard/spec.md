# 방별 방 파일 id 가드 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #297

> **Scope**: `packages/port/roomFilesSync.js`의 방별 방 파일 가드에 파일명·`id` 일치 검사와 중복 `id` 검사를 더하고, 어긋난 픽스처로 각 검사가 실패를 잡는지 증명한다.

## 1. Overview

### 1.1 Background

#289(PR #294)에서 방별 방 파일 `data/world/rooms/r#####.json`을 번들 `data/world/rooms.json`과 맞추고 가드(`packages/port/roomFilesSync.js`, `roomFilesSync.test.js`)를 넣었다. 가드는 방별 파일마다 안의 `id`로 번들 방을 찾아 깊은 비교하고, 분류(`differing`·`onlyInFiles`·`onlyInBundle`)와 개수(`fileCount`·`bundleCount`)를 낸다. 리뷰의 Low 지적 두 건이 남았다.

- **파일명·`id` 불일치**: 가드는 파일명을 `^r\d{5}\.json$` 필터에만 쓰고 안의 `id`와 비교하지 않는다. `r00006.json` 안에 `id: 7`인 방이 있고 `r00007.json`이 없으면 통과한다.
- **중복 `id`**: 번들은 `new Map(rooms.map(r => [r.id, r]))`로 읽어 같은 `id`가 조용히 마지막 항목 하나로 합쳐지고, `bundleCount`도 합쳐진 개수(`bundle.size`)다. 방별 파일 두 개가 같은 `id`를 가져도 따로 잡는 분류가 없다.

2026-12-20 기준 커밋된 데이터(방별 파일 2341개, 번들 2341개)를 확인한 결과 파일명 불일치 0건, 번들 중복 0건, 방별 파일 중복 0건이다. 지금 깨진 데이터는 없고, 앞으로 일부만 커밋하거나 손으로 고칠 때 생길 어긋남을 막는다.

### 1.2 Purpose

가드가 파일명·`id` 불일치와 중복 `id`를 각각 다른 분류로 보고하게 해, 실데이터 가드가 이 경우에도 실패하고 실패 메시지가 원인 방을 가리키게 한다.

### 1.3 Coupling Rationale

목표 4개는 한 모듈의 한 반환 객체와 그 테스트를 넓히는 의존 사슬이다. 분류만 넣고 테스트를 나중에 넣으면 실패 증명이 없고, 나누면 같은 픽스처 검증을 두 번 한다.

## 2. Goals

1. `findRoomFileMismatches`가 파일명이 `r` + `id` 5자리 0채움 + `.json`과 다른 방별 파일을 `nameMismatches`(`{ file, id }` 배열, 파일명 오름차순)로 낸다.
2. `findRoomFileMismatches`가 둘 이상의 방별 파일에 나오는 `id`를 `duplicateFileIds`로, 번들 `rooms.json` 안에 둘 이상 나오는 `id`를 `duplicateBundleIds`로 낸다(각 오름차순 숫자 배열). `bundleCount`는 합치기 전 번들 배열 길이로 바꾼다.
3. `formatRoomFileMismatches`가 새 세 분류를 기존 분류와 같은 형식(앞 20개 + 총 개수)으로 싣고, 실데이터 테스트가 세 분류가 비어 있음을 단언한다.
4. 테스트가 이름·`id` 불일치 픽스처, 방별 파일 중복 픽스처, 번들 중복 픽스처로 각 분류가 그 경우를 잡는 것을 보이고, 정상 픽스처에서는 세 분류가 비어 있음을 보인다.

## 3. Architecture

- **변경 파일**: `packages/port/roomFilesSync.js`, `packages/port/roomFilesSync.test.js` 두 개. 의존성 없는 CommonJS를 유지한다.
- **검사 흐름**: 방별 파일을 읽는 기존 반복에서 파일명과 기대 이름을 비교하고, `id`별 등장 횟수를 센다. 번들은 `Map`으로 합치기 전에 배열에서 `id`별 등장 횟수를 센다. 기존 깊은 비교·분류 로직은 바꾸지 않는다.
- **결과 형태**: 반환 객체에 `nameMismatches`·`duplicateFileIds`·`duplicateBundleIds`를 더한다. 기존 테스트의 `expected()` 헬퍼는 새 필드 기본값을 빈 배열로 넓힌다.
- **실패 메시지**: 이름 불일치는 `r00006.json(id 7)`처럼 파일명과 `id`를 함께 싣는다. 재생성 명령 줄은 그대로 둔다.
- **바꾸지 않는 것**: 변환기(`convertWorld.js`), `data/world/` 산출물, `legacy/muhan`, `PROTOCOL_VERSION`.


### 3.1 Test Strategy

- `node:test` 픽스처(임시 디렉터리에 `rooms.json`과 `rooms/r#####.json`을 직접 씀)로 RED를 먼저 확인한다: (g) `r00006.json`에 `id: 7` → `nameMismatches`, (h) 두 파일이 같은 `id` → `duplicateFileIds`, (i) 번들에 같은 `id` 두 번 → `duplicateBundleIds`와 `bundleCount` 변화.
- 기존 (a)~(f)는 새 필드가 빈 배열인 기대로 계속 통과한다.
- `formatRoomFileMismatches` 단위 테스트 2건은 지금 `expected()` 헬퍼 없이 분류 리터럴을 직접 넘긴다. 이 2건도 `expected()`를 쓰도록 맞추고, `formatRoomFileMismatches`는 새 분류가 빠진 입력을 빈 배열로 다룬다.
- 메시지 테스트: 새 분류의 파일명·`id`가 실패 메시지에 실린다.
- 실데이터 테스트가 새 세 분류가 비어 있음을 단언하고 통과한다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| 검사 위치 | 기존 가드 모듈·테스트를 넓힌다 | 어긋남은 변환기가 아니라 커밋 단계에서 생긴다. 변환기는 파일명과 번들을 같은 `num`·객체에서 한 번에 쓰므로 변환기 검증은 이 위험을 잡지 못한다. 가드가 이미 커밋된 `data/world`를 읽고 있어 변경이 가장 작다 |
| 결과 표현 | 새 분류 필드 세 개를 더한다 | 기존 분류처럼 원인별로 나눠 보고하고 실패 메시지에 원인 방을 싣는다. 예외를 던지면 다른 분류를 함께 볼 수 없다 |
| 번들 중복 시 개수 | `bundleCount`를 합치기 전 배열 길이로 한다 | 합친 개수는 중복을 가려 개수 대조가 거짓으로 통과할 수 있다 |
| 중복 방의 내용 비교 | 기존 동작 유지(번들은 마지막 항목과 비교) | 중복이 있으면 `duplicate*` 분류가 이미 실패시킨다. 비교 규칙을 따로 정할 필요가 없다 |

## 5. Non-goals

- 변환기 쪽 검증·실패 처리 추가, 산출물 재생성
- `id` 값 범위·형식 검증, 파일명 패턴(`^r\d{5}\.json$`) 변경
- 방별 파일 폐지 여부(별도 결정, `docs/specs/creature-spawn.md` Decisions)
- 서버 `worldLoader`의 번들 읽기 검증

## 6. Open Questions

- 없음. 커밋된 데이터에서 실제 불일치·중복은 발견되지 않았다(§1.1).

## 7. Related Documents

- `docs/specs/creature-spawn.md` — 방별 파일·번들 산출물과 가드 설명(구현 후 새 분류를 반영)
- `packages/port/roomFilesSync.js`, `packages/port/roomFilesSync.test.js`
- GitHub #289, PR #294, #297

## Mergeable Unit Check

| Criterion | Result |
|-----------|--------|
| Independently deployable | 예. 테스트 전용 모듈 변경이고 런타임 코드를 건드리지 않는다 |
| Independently revertible | 예. 두 파일만 되돌리면 PR #294의 가드로 돌아간다 |
| Independent of other PRs | 예. #289는 병합됐다 |
| Coupling Rationale | 예. §1.3에 적었다 |
