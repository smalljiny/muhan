# 진입 화면의 거절을 로그 탭에서 빼기 Spec

**Status**: Draft
**Date**: 2026-12-31
**Author**: @smalljiny
**Issue**: #568

> **Scope**: 웹 클라이언트에서 게임에 들어가기 전에 받은 거절(`rule_rejected`)을 로그의 `전투`, `대화` 탭에 보이지 않게 한다. 서버와 프로토콜은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

캐릭터 선택 화면에서 받은 거절이 게임에 들어간 뒤 로그의 `전투`, `대화` 탭에도 `알림` 줄로 보인다. 삭제 확인 글자가 틀렸을 때와 캐릭터 다섯 명 제한에 걸렸을 때다. 게임 중의 일이 아니라서 두 탭의 내용과 맞지 않는다.

코드에서 확인한 사실은 다음과 같다.

- `packages/client/src/components/gameLogRows.ts`의 `gameLogItems`는 코드가 `rule_rejected`인 서버 오류를 모두 모든 탭에 넣는다(`isRuleRejection`). 언제 받았는지는 보지 않는다. PR #566(이슈 #556)에서 생긴 동작이고, 그 전에는 `전체` 탭에만 남았다.
- `packages/client/src/transport/wsClient.ts`의 `events`는 게임에 들어가거나 재연결할 때 비우지 않는다. 이벤트(`LoggedEvent`)에는 진입 전에 받았다는 표시가 없다.
- 같은 파일의 `loggedEvent`는 받기 직전의 상태로만 알 수 있는 것을 이벤트에 붙인다. `world:room`의 `previousRoom`과 `character:options`의 `optionsDisplay`가 그 예다.
- 게임 중인지는 `isInGame(phase)`가 정한다. `entered`와 `resumed`가 게임 중이고 `connecting`, `negotiating`, `selecting`은 아니다.
- 클라이언트가 스스로 만든 거절(`rejectLocally`)은 게임 화면의 입력에서만 나온다. 진입 화면에서는 부르지 않는다.

### 1.2 Purpose

`전투`와 `대화` 탭에는 게임 중에 일어난 일만 남긴다.

### 1.3 Coupling Rationale

받을 때 표시를 붙이는 것과 탭을 고를 때 그 표시를 보는 것은 하나만으로는 뜻이 없다.

## 2. Goals

- **G1**: 게임에 들어가기 전에 받은 `rule_rejected`는 게임에 들어간 뒤 `전투`, `대화` 탭에 보이지 않는다.
- **G2**: G1의 거절은 `전체` 탭에 받은 순서대로 `알림` 줄로 남는다.
- **G3**: 게임 중에 받은 `rule_rejected`는 지금처럼 세 탭에 모두 보인다.
- **G4**: 재연결해서 다시 고르거나 이어서 들어가도 받을 때의 판정이 바뀌지 않는다. 앞서 게임 중에 받은 거절은 세 탭에 남고, 재연결하는 동안 진입 전 단계에서 받은 거절은 `전체` 탭에만 있다.
- **G5**: 진입 화면에 뜨는 안내의 모양과 수명은 그대로다.

## 3. Architecture

### 3.1 받을 때의 표시

`LoggedEvent`에 선택 필드 `beforeEntry?: true`를 둔다. `loggedEvent`가 이벤트를 적을 때, 거절(`error`이고 `isRejection(code)`)이며 `isInGame(phase)`가 거짓이면 붙인다. 다른 이벤트와 게임 중의 거절에는 필드를 두지 않는다.

### 3.2 탭 고르기

`gameLogItems`는 `beforeEntry`가 없는 거절만 모든 탭에 둔다. `beforeEntry`가 있는 거절은 다른 오류와 같이 `전체` 탭에만 둔다. 줄의 분류와 글, 번호 순서는 바꾸지 않는다.

파일 머리의 "게임 규칙에 따른 거절은 모든 탭에 둔다"는 설명에 이 예외를 적는다. 같은 규칙을 적은 `components/logCategory.ts`의 `LogTab` 주석과 `transport/errorLifetime.ts`의 `isRejection` 주석도 맞춘다.

### 3.3 테스트

| 파일 | 확인할 것 |
|---|---|
| `components/gameLogRows.rejections.test.ts` | `beforeEntry`가 있는 거절은 `전체` 탭에만 있다. 없는 거절은 세 탭에 있다. `전투`, `대화` 탭의 새 글 수에 들지 않는다 |
| `transport/`의 `WsClient` 테스트 | 선택 화면에서 받은 거절에 표시가 붙고, 게임 중의 거절과 거절이 아닌 오류에는 붙지 않는다. 재연결한 뒤 `negotiating`과 `selecting`에서 받은 거절에도 붙고, 앞서 적은 이벤트는 바뀌지 않는다 |
| `App` 단위 테스트 | 선택 화면에서 거절을 받고 들어가면 `전투`, `대화` 탭에 없고 `전체` 탭에 있다. 들어간 뒤 받은 거절은 세 탭에 있다 |

진입 전 거절을 확인하는 새 사례는 고치기 전 코드에서 실패한다.

### 3.4 기준 문서

- `docs/specs/session-entry.md`의 "에러 표면화": 진입 전 거절이 들어간 뒤 로그의 어느 탭에 있는지 적는다
- `docs/specs/transport-shell.md`: `gameLogRows.ts` 설명, 거절 줄의 설명과 결정 표의 "거절 줄의 탭"
- `docs/specs/social-chat-ui.md`: 탭을 거르는 순서의 "거절의 `알림` 줄만 모든 탭에 보인다"
- `DESIGN.md`: 분류 표의 "거절의 알림은 모든 탭"과 그 아래 거절 줄의 설명

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 `전체` 탭 | 남긴다 | PR #566 전의 동작과 같다. 서버의 오류는 모두 로그에 있다는 `session-entry.md`의 규칙을 지키고, 진입 화면에서 닫아 버린 안내를 다시 읽을 수 있다 |
| D2 판정하는 때 | 받을 때 정해 이벤트에 적는다 | 그릴 때 `session:entered`의 위치로 정하면 그 이벤트가 로그의 상한으로 밀려난 뒤 판정이 바뀐다. `previousRoom`, `optionsDisplay`와 같은 방식이다 |
| D3 표시를 붙이는 범위 | 진입 전의 거절에만 붙인다 | 다른 이벤트의 탭은 이 표시를 쓰지 않는다. 표시가 없으면 게임 중이라는 뜻이라 지금의 테스트 자료를 고칠 필요가 없다 |
| D4 로그 비우기 | 하지 않는다 | 로그와 이전 명령을 재접속이나 다른 캐릭터의 입장으로 비우지 않는다는 규칙이 있다(`transport-shell.md`) |

## 5. Non-goals

- 거절이 아닌 오류의 탭을 바꾸는 일. 지금도 `전체` 탭에만 있다
- 진입 화면의 안내와 오류 배너의 모양
- 다른 캐릭터로 들어갔을 때 앞 캐릭터의 게임 중 기록이 남는 것(#459)

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/session-entry.md`
- `docs/specs/transport-shell.md`
- `docs/specs/social-chat-ui.md`
- `DESIGN.md`
