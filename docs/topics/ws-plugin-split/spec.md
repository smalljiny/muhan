# 게임 소켓 플러그인 나누기 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #329

> **Scope**: 770줄인 `packages/server/src/ws/plugin.ts`를 역할별 파일로 나누고, 입장 공지 안에 숨은 접속 처리 조립을 밖으로 꺼낸다. #329에 남은 작은 정리 두 건도 끝낸다. 게임의 동작과 와이어는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- `plugin.ts`는 770줄로 상한 800줄에 닿아 있다. 이 파일에는 서로 다른 네 가지가 있다: 안전한 송신(`createSafeSend`), 업그레이드 전 검사(`gameAuthPreValidation`), 연결 하나의 수명과 프레임 처리(라우트 콜백, 약 300줄), 부품을 만들어 앱에 붙이는 조립(`registerWebsocket`).
- 연결 하나를 다루는 코드가 조립 함수 안의 중첩 콜백이라 들여쓰기가 깊고, 어떤 값을 쓰는지 한눈에 보이지 않는다.
- `withWorldNotices`(`worldNoticeWiring.ts`)는 이름과 달리 돌려주기 직전에 `withMailNotice(withFamilyEntry(…))`로 한 번 더 감싼다. 접속 때 편지와 패거리 처리가 어디에서 붙는지 `plugin.ts`를 읽어서는 알 수 없다(#356의 남은 항목).
- `sessionRegistry.ts`의 `DisconnectReason`에는 `prettier-ignore`가 있고, `commandRegistryDeps.test.ts`는 `deps.quit`만 확인하고 짝인 `deps.save`는 확인하지 않는다.

### 1.2 Purpose

다음 기능이 `plugin.ts`에 줄을 더할 자리를 만들고, 접속할 때 무엇이 어떤 순서로 도는지 한 곳에서 읽게 한다.

## 2. Goals

- **G1**: `plugin.ts`가 450줄 이하이고 새 파일은 모두 400줄 미만이다.
- **G2**: 접속 처리를 감싸는 순서가 한 함수에 적혀 있고, 각 감싸개는 자기 일만 한다.
- **G3**: 연결, 인증, 정원, 유량, 핸드셰이크, 종료의 동작이 그대로다.
- **G4**: #329의 남은 항목이 끝난다.

## 3. Architecture

### 3.1 파일 나누기 (G1, G3)

모두 `packages/server/src/ws/`에 둔다.

| 파일 | 담는 것 |
|---|---|
| `safeSend.ts` | `createSafeSend` |
| `gameAuthPreValidation.ts` | `gameAuthPreValidation` |
| `gameFrame.ts` | 프레임 하나의 처리. JSON 파싱, 핸드셰이크 결과의 실행, 명령과 세션 단계의 갈림, 바인딩 신원 확인, 오류 격리. 세션 컨텍스트 조립(`buildSession`)과 `frameToText`, `assertNever`도 여기에 둔다 |
| `gameSocket.ts` | 연결 하나의 수명. 컨텍스트 만들기, 정원과 유량 반납 연결, 하트비트, 진행 데드라인, `system:hello`, 유량 검사와 프레임 줄 세우기, `close` 정리 |
| `plugin.ts` | 경로와 프레임 크기 상수, Fastify 타입 확장, `registerWebsocket`의 조립 |

- 함수를 옮길 때 본문과 주석을 그대로 옮긴다. 클로저로 읽던 값만 인자로 받는다. `gameSocket.ts`는 `createGameSocketHandler(deps)`를, `gameFrame.ts`는 `createFrameProcessor(deps)`를 내놓는다. 이름과 인자 묶음의 자세한 모양은 계획과 구현에서 정해도 된다.
- 옛 위치를 가리키던 주석("아래 close 핸들러", 줄 번호)은 새 위치에 맞게 고친다.
- `plugin.ts`에서 다시 내보내지 않는다. `createSafeSend`와 `gameAuthPreValidation`을 가져가던 테스트 네 파일은 import 경로만 바꾼다. `registerWebsocket`, `GAME_SOCKET_PATH`, `MAX_FRAME_BYTES`는 `plugin.ts`에 남는다.
- 새 파일은 `plugin.ts`를 가져오지 않는다.

지켜야 할 순서는 다음과 같다. 지금 코드의 주석이 까닭을 적고 있다.

1. 정원 점유(`reserve`)부터 반납 연결과 `destroyed` 확인까지 `await`가 없다.
2. 소켓이 열리면 컨텍스트 등록 → 정원 반납 연결 → 유량 제한기 → 하트비트 → 데드라인 → `pong` → `system:hello` 예약 → `message` → `close` 순서로 붙는다. `close` 리스너 셋의 순서도 같다.
3. 유량 검사는 파싱과 줄 세우기보다 먼저, 동기로 한다.
4. `close`는 `ctx.closed`를 가장 먼저 세운다.
5. `getConfig()`는 지금 읽는 시점에 그대로 읽는다. 앱을 만들 때 미리 읽지 않는다.

### 3.2 접속 처리의 조립 (G2)

- `withWorldNotices`에서 `withMailNotice`와 `withFamilyEntry` 호출을 뺀다. 이 함수는 입장과 퇴장 공지만 붙인다.
- `liveWorldEntryWiring.ts`에 `withEntryWirings(wiring)`를 새로 둔다. 안쪽부터 추종과 그룹 → 입장과 퇴장 공지 → 패거리 → 편지와 메모 순서로 감싼다. 지금 실제로 도는 순서와 같다. 순서의 까닭을 이 함수의 주석에 모은다.
- `plugin.ts`는 이 함수 하나를 부른다.
- `withWorldNotices` 하나로 편지나 패거리까지 확인하던 테스트는 `withEntryWirings`를 부르게 바꾼다. 확인하는 내용은 그대로다.
- 네 감싸개가 모두 붙었는지와 새 배치에서 이벤트가 나가는 순서를 보는 테스트를 하나 더한다.

### 3.3 작은 정리 (G4)

- `DisconnectReason`에서 `prettier-ignore`를 지우고 포매터가 정한 모양을 쓴다. 값은 그대로다.
- `commandRegistryDeps.test.ts`에 `deps.save` 단언을 `deps.quit`과 같은 방법으로 더한다.

### 3.4 테스트

- 기존 테스트는 import 경로와 3.2의 부르는 함수 말고는 고치지 않고 통과한다.
- 새 파일의 동작은 기존 소켓 테스트가 이미 지난다. 옮기기만 하는 코드에 같은 테스트를 더 만들지 않는다. 커버리지가 옮기기 전보다 낮아지지 않는다.
- 3.1의 순서 다섯 가지마다 그것을 지키는 기존 테스트가 있는지 찾는다. 없는 것은 옮기기 전에 테스트를 먼저 더해 지금 코드에서 통과하는 것을 보고 나서 옮긴다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 프레임 처리와 연결 수명을 두 파일로 나눈다 | 하나로 두지 않는다 | 합치면 주석까지 400줄에 닿아 같은 문제가 다시 생긴다. 프레임 처리는 소켓 이벤트를 몰라도 읽힌다 |
| D2 다시 내보내지 않는다 | import 경로를 고친다 | 고칠 곳이 테스트 네 파일뿐이다. 옛 경로를 남기면 어디에 있는지 다시 헷갈린다 |
| D3 접속 처리의 순서를 바꾸지 않는다 | 드러내기만 한다 | 원본의 접속 순서(메모 → 편지)와 이벤트 순서 계약이 걸려 있다 |
| D4 조립 함수를 더 잘게 나누지 않는다 | `registerWebsocket`은 한 함수로 둔다 | 남는 것은 한 번 도는 배선이다. 나누면 인자만 늘어난다 |

## 5. Non-goals

- 종료, 재연결, 유량 정책의 변경
- `getConfig()`를 주입으로 바꾸는 것
- 편지 알림의 세대 표(`generations`)가 커지는 문제(#356의 남은 항목)
- 클라이언트와 와이어 변경

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #329, #356
- `docs/specs/transport-protocol.md`, `docs/specs/ws-rate-limit.md`, `docs/specs/ws-resource-guard.md`, `docs/specs/session-lifecycle.md`, `docs/specs/mail.md`
