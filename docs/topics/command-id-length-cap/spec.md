# 명령 상관 키의 길이 상한 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #338 (partial)

> **Scope**: 모든 명령의 선택 필드 `id`(상관 키)에 공통 길이 상한을 두고, 서버가 상한을 넘는 `id`나 명령 이름을 응답에 되돌려 싣지 않게 한다. 같은 항목이 #314와 #340에도 남아 있어 함께 끝난다.

## 1. Overview

### 1.1 Background

- 명령마다 선택 필드 `id`가 있고, 서버는 거부할 때 그 값을 `error` 이벤트의 `correlationId`로 되돌려 준다. 진단용 `debug:echo`는 성공 응답에도 싣는다. 이 필드의 스키마는 명령 파일마다 `z.string().optional()`로 따로 적혀 있고 길이 상한이 없다. 다른 문자열 필드에는 모두 상한이 있다.
- 라우터(`ws/router.ts`)는 스키마 검증 전에 `id`를 꺼내 거부 응답에 싣는다. 스키마에 상한만 두면, 상한을 넘어 거부된 `id`가 그대로 되돌아간다.
- 등록되지 않은 명령이면 라우터가 받은 `type`을 오류 문구에 그대로 넣는다. 이 값에도 상한이 없다.
- 프레임 하나는 64KiB로 막혀 있어(`ws/plugin.ts`) 위험은 크지 않다. 클라이언트(`packages/client`)는 `id`를 보내지도 `correlationId`를 읽지도 않는다.

### 1.2 Purpose

입력 위생의 빈틈을 한곳에서 막고, 새 명령을 더할 때 상한을 빠뜨리지 않게 한다.

## 2. Goals

- **G1**: 모든 명령의 `id`는 64자까지 받는다. 넘으면 형식 오류로 거부하고 핸들러를 부르지 않는다(오류 코드는 §3.2). 생략과 빈 문자열은 지금처럼 받는다.
- **G2**: 상관 키의 스키마는 한곳에만 있다. 새 명령이 상한 없는 `id`를 두면 테스트가 실패한다.
- **G3**: 서버는 64자를 넘는 `id`를 어떤 응답에도 싣지 않는다. 64자를 넘는 미등록 `type`도 오류 문구에 싣지 않는다.
- **G4**: 상한 안의 `id`와 `type`에 대한 응답은 지금과 같다.

## 3. Architecture

### 3.1 공통 스키마 (G1, G2)

`packages/shared/src/protocol/payloads.ts`에 상관 키 상한 `CORRELATION_ID_MAX`(64)와 선택 필드 스키마 하나를 둔다. 둘 다 `protocol/index.ts`로 내보낸다. 모든 명령 스키마의 `id`가 이것을 쓴다. 개체를 가리키는 `commandIdSchema`(1~64자)와는 따로 둔다. 상관 키는 빈 문자열도 받기 때문이다. 이벤트 쪽 `correlationId`는 서버가 만드는 값이라 스키마를 좁히지 않는다. `payloads.ts`가 개체 id에 정한 규칙과 같다.

전수 테스트는 `clientCommandSchema`가 받는 모든 명령을 스키마에서 직접 열거해(`info:query`처럼 안에 든 union도 갈래마다 편다), `id`가 있는 명령마다 64자는 통과하고 65자는 `id` 때문에 거부되는지 본다. 명령 이름을 테스트에 손으로 적지 않는다.

### 3.2 되돌려 싣는 값 (G3, G4)

라우터는 검증 전에 꺼낸 `id`가 상한을 넘으면 없는 것으로 본다. 그래서 응답은 `correlationId` 없는 `bad_payload` 하나다. 잘라서 싣지 않는다. 잘린 키는 보낸 쪽의 어떤 요청과도 맞지 않는다.

캐릭터를 고르기 전 단계의 명령(`session:reply`·`session:selectCharacter`)은 라우터가 아니라 `ws/fsm/sessionDeciders.ts`가 검증하고, 형식이 틀리면 `correlationId` 없는 `session_state` 오류를 낸다. 이 동작은 그대로 두며, 상한을 넘는 `id`도 같은 오류로 거부된다.

미등록 `type`은 상한(64자) 안이면 지금 문구 그대로 싣고, 넘으면 이름을 뺀 문구를 쓴다.

### 3.3 문서

`docs/specs/transport-protocol.md`에 상관 키의 상한, 넘었을 때의 응답, 새 명령이 쓸 공통 스키마를 적는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 상한 값 | 64자 | 개체 id 상한과 같다. UUID(36자)와 ObjectId hex(24자)가 넉넉히 든다 |
| D2 프로토콜 번호 | 올리지 않는다 | 클라이언트가 `id`를 보내지 않아 옛 클라이언트와 새 서버가 섞여도 거부되는 프레임이 없다. 이벤트의 모양도 그대로다 |
| D3 빈 문자열 | 계속 받는다 | 라우터와 `makeErrorEvent`가 빈 문자열을 유효한 키로 다루고 테스트가 이를 고정한다 |

## 5. Non-goals

- 클라이언트가 `id`를 쓰게 하는 것
- 문자 종류 제한, 프레임 크기 상한(64KiB) 변경
- #338의 다른 항목(명령 대기열 크기, 줄임말 저장 본문 등)

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #338, #314, #340
- `docs/specs/transport-protocol.md`
- `packages/shared/src/protocol/payloads.ts`, `packages/shared/src/protocol/commands.ts`, `packages/server/src/ws/router.ts`, `packages/server/src/ws/serverEvent.ts`
