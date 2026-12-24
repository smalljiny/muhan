# 의존 규칙 강제 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #177 (partial)

> **Scope**: 순환 의존과 개발 의존성 import를 모두 없애고, `pnpm deps:check`가 위반에서 실패하게 해 CI에 넣는다. 동작은 바꾸지 않는다. 미사용 코드 검사(`knip`)는 다루지 않는다.

## 1. Overview

### 1.1 Background

- `pnpm deps:check`의 규칙 여섯은 모두 경고라, 위반이 있어도 종료 코드가 0이다. 토픽마다 "deps:check 통과"라고 적었지만 막은 것이 없다.
- 도입할 때(PR #240) 19건이던 위반이 지금 117건이다. 순환 108건과 개발 의존성 import 9건이다.
- 순환의 뿌리는 적다. 서버의 핸들러는 `CommandHandler` 타입을 `ws/router.ts`에서 가져오고, 라우터는 그 핸들러들을 가져온다. 이 한 묶음에 파일 68개가 걸린다. 나머지 여덟 묶음은 파일 2~7개다.
- 순환은 대부분 타입만의 순환이라 실행에는 문제가 없었다. 값까지 도는 것은 클라이언트의 `describeEvent`, `describeTalkEvent`, `describeTalkCast` 하나다.

### 1.2 Purpose

새 위반이 병합되기 전에 드러나게 한다.

## 2. Goals

- **G1**: 순환 의존이 0건이다. 타입만의 순환도 센다.
- **G2**: 제품 코드가 개발 의존성을 import하지 않는다.
- **G3**: 규칙을 어기면 `pnpm deps:check`가 0이 아닌 코드로 끝나고 CI가 실패한다.
- **G4**: 풀지 못한 import가 조용히 검사에서 빠지지 않는다.

## 3. Architecture

### 3.1 순환을 푸는 법

여러 파일이 함께 쓰는 타입을, 그 타입만 두는 파일로 옮긴다. 옮긴 타입은 새 파일에서 바로 가져오고 옛 자리에서 다시 내보내지 않는다. 함수의 본문과 실행 순서는 바꾸지 않는다.

| 묶음 | 푸는 법 |
|---|---|
| 서버 `ws/router.ts`와 핸들러 | `CommandHandler`, `HandlerRegistry`와 핸들러가 쓰는 나머지 타입을 `ws/commandHandler.ts`로 옮긴다. 핸들러끼리, 조립 파일(`*Deps.ts`)과 핸들러 사이에 순환이 남으면 의존성 타입을 `*Deps.ts`로 옮긴다(`giveDeps.ts` 선례) |
| 서버 `combatHandlerDeps`, `worldNotice`, `playerDeathNotice`, `pvpWiring` | 알림이 쓰는 의존성 타입을 필요한 만큼만 적은 타입으로 바꾸거나 따로 둔다 |
| 서버 `executeOffensiveSpell`과 `offensiveAtPlayer`, `infoCommand`와 `infoHelp`, `world/presence`와 `tryMove`, `liveCharacterEntry`와 `overlayPendingObjects` | 함께 쓰는 타입을 따로 둔다 |
| 클라이언트 `composer.ts`와 갈래 파일, `wsClient`와 `presence` | 함께 쓰는 타입을 따로 둔다 |
| 클라이언트 `describeEvent`, `describeTalkEvent`, `describeTalkCast` | 함께 쓰는 함수를 따로 둔다 |

### 3.2 개발 의존성

- 서버의 제품 파일 다섯은 `ws`에서 타입 둘(`WebSocket`, `RawData`)만 가져온다. `WebSocket`은 제품 의존성인 `@fastify/websocket`이 내보내는 타입으로 바꾸고, 그 패키지가 내보내지 않는 `RawData`는 서버에 같은 모양의 타입으로 둔다. 테스트는 `ws`를 그대로 쓴다.
- 클라이언트의 `src/test/`와 `src/vite-env.d.ts`는 제품에 들어가지 않으므로 규칙에서 뺀다. 제품 코드가 `src/test/`를 import하면 `not-to-test`가 막게 한다.
- 타입만의 import도 센다. 개발 의존성의 타입이 제품 타입에 새면 의존성이 드러나지 않는다.

### 3.3 규칙과 CI

- 규칙 여섯의 심각도를 `error`로 올린다.
- 풀지 못한 import를 막는 규칙을 더한다. 지금 네 건(`firebase-admin/app`, `firebase-admin/auth`, `@vitejs/plugin-react` 둘)은 패키지의 `exports`를 읽게 해서 푼다. 그 설정을 켜도 `shared`는 지금처럼 `dist`가 아니라 소스로 풀려야 한다. 워크스페이스에 없는 패키지 이름을 가져와 경계 규칙을 비켜 가는 import도 이 규칙이 잡는다.
- CI의 `verify`에서 빌드 앞에 `pnpm deps:check`를 돌린다. `dist` 없이 같은 결과를 낸다.
- 예외 목록이나 기준선 파일을 두지 않는다. 위반은 고친다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 타입만의 순환 | 막는다 | 허용하면 값 import 하나가 더해질 때 실행 순환이 된다. 옮길 타입이 적다 |
| D2 다시 내보내기 | 두지 않는다 | 옛 자리를 남기면 같은 순환이 돌아온다 |
| D3 `knip` | 다음 토픽으로 미룬다 | 미사용 export 211건의 정리는 고치는 파일도 판단도 다르다 |
| D4 로컬 훅 | 두지 않는다 | CI가 막고, 몇 초면 손으로 돌릴 수 있다 |

## 5. Non-goals

- 제품 동작, 와이어, 프로토콜 번호, 문구의 변경
- 새 구조 규칙(계층, 폴더 경계)
- `knip`의 정리와 강제

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #177, #361(composer 타입 순환)
- `docs/specs/monorepo.md`. 구현이 끝나면 의존 규칙의 설명을 강제 상태로 고치고, 옮긴 타입의 자리를 적은 다른 문서도 맞춘다
