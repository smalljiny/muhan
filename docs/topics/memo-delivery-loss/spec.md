# 보이지 않은 메모가 지워지는 문제 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #386 (partial)

> **Scope**: 접속 때 보내지 못한 메모를 지우지 않게 하고, 한 사람이 남의 메모함을 다 채우지 못하게 한다. 와이어와 저장 형식은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

메모는 받는 사람이 접속할 때 한 번 보여 주고 지운다(원본 `memo` `command12.c:84-149`, `init_ply` `player.c:243-248`). PR #385 리뷰에서 세 가지가 남았다.

| # | 상황 | 결과 |
|---|---|---|
| P1 | 메모를 보내는 순간 소켓이 닫히는 중이거나 송신 버퍼 상한을 넘었다. `ws/plugin.ts`의 `safeSend`가 이벤트를 버리지만 아무것도 돌려주지 않아 `createSendToCharacter`는 `true`를 준다 | 받는 사람이 보지 못한 메모가 지워진다 |
| P2 | 받는 사람당 상한은 20건뿐이고 보낸이별 상한이 없다 | 한 사람이 20건을 채우면 받는 사람이 접속할 때까지 아무도 메모를 남기지 못한다 |
| P3 | 메모 전달을 기다리는 사이 받는 사람의 배치가 끝났다. 그래도 `mailNoticeWiring.ts`가 편지 조회를 부른다 | 쓰지 않을 DB 조회가 한 번 돈다. 잘못 보내는 일은 없다 |

원본은 파일에 덧붙이기만 해 메모 수에 상한이 없다. 20건 상한은 포트가 정한 것이라, 그 상한이 만든 P2도 포트가 막아야 한다.

### 1.2 Purpose

남긴 메모가 보이지 않은 채 사라지지 않고, 한 사람이 다른 사람들의 메모를 막지 못하게 한다.

## 2. Goals

- **G1**: 서버가 버린 것을 아는 송신(닫힌 소켓, 버퍼 상한 초과, 동기 전송 오류) 뒤에는 메모를 지우지 않는다. 남은 메모는 다음 새 배치 때 전달한다(P1).
- **G2**: 한 보낸이가 한 받는 사람 앞에 쌓아 둘 수 있는 메모는 5건이다. 넘으면 저장하지 않고 이유를 알린다(P2).
- **G3**: 메모 전달이 끝났을 때 그 배치가 끝났으면 편지 조회를 하지 않는다(P3).
- **G4**: 다른 이벤트의 송신, 메모·편지 알림의 순서, 와이어는 지금과 같다.

## 3. Architecture

### 3.1 송신 결과

`safeSend`가 `boolean`을 돌려준다. 소켓의 `send`를 예외 없이 불렀으면 `true`, 그 밖에는 `false`다. 소켓을 닫는 규칙과 로그는 그대로다.

| `safeSend`의 갈래 | 결과 |
|---|---|
| 소켓이 OPEN이 아님 | `false` |
| 버퍼 상한 초과로 1013 종료 | `false` |
| `send`가 동기로 던짐 | `false` |
| `send`를 부름 | `true` |

`createSendToCharacter`는 바인딩이나 소켓이 없으면 지금처럼 `false`, 있으면 `safeSend`의 값을 그대로 돌려준다. `deliverMemos`는 이미 `true`가 아니면 지우지 않으므로 코드는 그대로이고 설명 주석만 고친다. `RoomChannelPortDeps.safeSend`의 타입도 `boolean`을 돌려주게 맞춘다. 다른 호출부는 반환값을 보지 않는다.

송신이 버려진 소켓은 닫힌 뒤 끊긴 세션이 되거나 새로 로그인한다. 끊긴 세션의 재연결은 새 배치가 아니므로 메모를 다시 보내지 않고, 남은 메모는 그다음 새 배치 때 전달된다.

### 3.2 보낸이별 상한

`shared`의 메모 상수에 `MEMO_PER_SENDER_MAX = 5`를, 문구에 `senderFull`("그 사람에게는 메모를 다섯 건까지만 남겨 둘 수 있습니다.")을 더한다. `MemoRepository`에 받는 사람과 보낸이가 모두 맞는 메모 수를 세는 메서드를 더하고, `MemoStore` 계약과 `createMemoStore`가 이를 넘긴다. 필터에는 서버가 가진 두 id만 넣고, 둘 다 빈 문자열이 아닌 문자열인지 검증한다.

`writeMemo`의 판정 순서는 다음과 같다. 앞의 네 판정은 그대로다.

1. 받는 사람 존재(W3) → 길이(W4) → 빈 본문(W7)
2. 받는 사람당 20건(`inboxFull`, 지금 문구)
3. 같은 보낸이의 5건(`senderFull`)
4. 저장 → `memo:written`

- 보낸이는 캐릭터 id로 가른다. 자기 자신에게 남기는 메모도 같은 상한을 따른다.
- 같은 보낸이의 명령은 캐릭터별 직렬 레인에서 하나씩 돌므로, 5건 상한은 경쟁으로 넘치지 않는다.
- 이미 5건 넘게 쌓인 메모는 지우지 않는다. 전달될 때까지 새로 남기지 못할 뿐이다.
- 새 인덱스는 두지 않는다. 받는 사람 앞 메모는 20건 남짓이고 기존 인덱스가 받는 사람으로 좁힌다.

### 3.3 편지 조회 생략

`mailNoticeWiring.ts`는 메모 전달이 끝난 뒤 같은 배치인지 확인하고, 아니면 편지 조회를 부르지 않는다. 조회 뒤 보내기 직전의 확인은 남긴다. 메모 단계가 실패해도 같은 배치면 편지 알림은 지금처럼 돈다.

### 3.4 주석 정정

`memoCommands.ts`, `mailCommands.ts`, `memoRepository.ts`의 "UTF-16 길이" 주석을 코드 포인트로 고친다. 설치된 Zod 4.6.7의 `max`가 코드 포인트로 세는 것을 실행해 확인했다(`max(1)`이 이모지 한 글자를 통과시킨다). 코드 포인트 수도 원본 바이트 폭을 넘지 않으므로 검증 결과는 바뀌지 않는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 버린 송신의 신호 | `safeSend`가 결과를 돌려준다 | 버리는 결정을 하는 곳이 이미 이유를 안다. 호출부가 소켓 상태를 따로 보면 버퍼 상한 규칙이 두 곳에 생긴다 |
| D2 보낸이별 상한 | 5건 | 20건을 채우려면 네 명이 필요하다. 한 줄 80바이트 메모로 짧은 용건을 나눠 적기에는 충분하다 |
| D3 두 상한의 순서 | 받는 사람당 상한이 먼저 | 지금 나오는 거부를 바꾸지 않는다 |
| D4 자기 메모 | 예외를 두지 않는다 | 자기 메모함을 채워도 다른 사람의 메모를 막는 것은 같다 |

## 5. Non-goals

- 비동기 전송 오류와, 서버가 보냈지만 네트워크에서 사라진 메모. 막으려면 클라이언트의 수신 확인이 필요해 와이어가 바뀐다. 기준 문서의 알려진 한계에 남긴다.
- 끊긴 세션의 재연결 때 메모를 다시 전달하기
- 여러 캐릭터로 메모함을 채우는 것
- 우편의 보낸이별 상한, 우편·메모·게시판 코드의 공용화(#386에 남긴다)
- 와이어·클라이언트·DB 스키마 변경

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/growth-personal-commands.md` §메모 — 메모의 기준 문서. 서버 흐름·저장 상한·알려진 차이·알려진 한계를 고친다
- `docs/specs/mail.md` §편지 알림 — 배치 판정의 기준
- `packages/server/src/ws/plugin.ts`, `packages/server/src/ws/roomChannelPortAssembly.ts`, `packages/server/src/ws/memoNoticeWiring.ts`, `packages/server/src/ws/mailNoticeWiring.ts`
- `packages/server/src/memo/memoService.ts`, `packages/server/src/memo/memoStore.ts`, `packages/server/src/repo/memoRepository.ts`, `packages/shared/src/protocol/memoCommands.ts`, `packages/shared/src/protocol/mailCommands.ts`
