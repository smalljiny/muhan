# 월드 방별 데이터 파일 동기화 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: @mario
**Issue**: #289

> **Scope**: 변환기 산출물 가운데 방별 파일 `data/world/rooms/r#####.json`을 다시 만들어 번들 `data/world/rooms.json`과 맞추고, 두 산출물이 다시 어긋나지 않게 가드 테스트를 둔다. 변환기 동작과 서버 로딩 경로는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

`packages/port/convertWorld.js`는 한 번 실행으로 방별 파일(`rooms/r#####.json`), 번들(`rooms.json`), `objects.json`, `creatures.json`, `meta.json`을 함께 쓴다. PR #287(#277)은 변환기가 방에 박힌 몬스터의 판매 목록 `carry`를 싣게 바꾸고 번들 `rooms.json`만 다시 커밋했다. 방별 파일은 다시 커밋하지 않아 두 산출물이 어긋났다.

2026-12-20에 현재 변환기를 `legacy/muhan`에 다시 돌려 커밋본과 비교했다.

| 산출물 | 커밋본과 비교 |
|---|---|
| `rooms.json`·`objects.json`·`creatures.json`·`meta.json` | 바이트 단위로 같음 |
| `rooms/r#####.json` 2,341개 | 482개가 다름. 차이는 모두 방 몬스터의 `carry` 필드가 없는 것 |

서버 런타임은 번들 `rooms.json`만 읽는다(`world/worldGraph.ts`). 방별 파일은 `packages/shared/src/worldLoader.test.ts`가 `rooms/r00000.json`을 읽고, `meta.json`의 `files.perRoom`이 산출물로 적는다. 이전 데이터 재생성 커밋(f2bd96be·4ea1c0e2·fecace87)은 방별 파일까지 함께 커밋했다.

### 1.2 Purpose

방별 파일을 번들과 같은 내용으로 되돌리고, 변환기 산출물의 일부만 커밋하는 실수를 테스트가 잡게 한다.

## 2. Goals

1. 현재 변환기로 `data/world/`를 다시 만들어 방별 파일 482개의 `carry` 누락을 고친다. 다른 산출물은 바뀌지 않는다(diff 0).
2. 가드 테스트: 커밋된 모든 방별 파일이 번들 `rooms.json`의 같은 `id` 방과 깊은 비교로 같고, 방별 파일 수와 번들 방 수가 같음을 단언한다. 한쪽에만 있는 방이 있으면 실패한다.
3. 가드 테스트의 실패 메시지는 어긋난 방 id와 재생성 명령(`node packages/port/convertWorld.js legacy/muhan data/world`)을 알려 준다.

## 3. Architecture

### 3.1 재생성

`node packages/port/convertWorld.js legacy/muhan data/world`(`--pretty` 없이)를 실행한다. 커밋본이 들여쓰기 없는 출력과 바이트 단위로 같은 것을 확인했다. 결과 diff는 `data/world/rooms/` 482개 파일뿐이어야 하며, 그 밖의 파일이 바뀌면 멈추고 원인을 확인한다.

### 3.2 가드 테스트 위치

`packages/port/`에 `node --test` 테스트로 둔다. 변환기 산출물의 일관성은 변환기 패키지의 책임이고, 이 패키지는 빌드 없이 Node로 바로 돈다. 테스트는 커밋된 `data/world/`를 읽기만 하고 변환기를 실행하지 않는다(원본 바이너리 없이도 돈다). 2,341개 파일을 읽는 데 드는 시간은 수백 ms 수준이다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 재생성 vs 방별 파일 폐지 | 재생성(이슈의 (a)) | `worldLoader.test.ts`가 방별 파일을 읽고, `meta.json`·변환기 주석·이전 재생성 커밋이 방별 파일을 정식 산출물로 다룬다. 폐지는 변환기·메타·테스트·문서를 함께 바꾸는 별도 결정이다 |
| D2 가드 비교 방식 | JSON 파싱 뒤 깊은 비교 | 들여쓰기·키 순서 차이가 아니라 내용 차이를 잡는다. 변환기가 두 산출물을 같은 객체에서 쓰므로 내용이 같아야 한다 |
| D3 가드 위치 | `packages/port` 테스트 | 변환기 산출물 규약을 변환기 옆에 둔다. 서버·shared 테스트에 데이터 일관성 책임을 더하지 않는다 |

## 5. Non-goals

- 변환기(`convertWorld.js`·`parseRoom.js`·`templates.js`)의 동작 변경.
- 서버가 방별 파일을 읽게 하거나 번들을 없애는 것.
- `events.json`(직접 작성한 정적 파일) 변경.

## 6. Open Questions

없음.

## 7. Related Documents

- `packages/port/convertWorld.js`, `packages/port/convertWorld.carry.test.js`
- `packages/shared/src/worldLoader.ts`·`worldLoader.test.ts`, `packages/server/src/world/worldGraph.ts`
- `docs/specs/creature-spawn.md`(방 몬스터 `carry` 출처)
- #277 · PR #287
