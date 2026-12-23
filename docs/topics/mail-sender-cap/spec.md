# 우편함을 한 사람이 채우지 못하게 하기 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #356 (partial)

> **Scope**: 한 사람이 남의 우편함을 다 채우지 못하게 하고, 편지의 보낸이 이름을 다른 이름 이벤트와 같은 규칙으로 내보내며, 편지 쓰기가 시작되는 순간의 좁은 경합을 없앤다. 명령·이벤트의 종류와 필드, 저장 형식은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

PR #353(우편) 리뷰에서 미룬 항목 가운데 세 가지를 고친다.

| # | 상황 | 결과 |
|---|---|---|
| P1 | 받는 사람당 우편함 상한은 20통뿐이고 보낸이별 상한이 없다. 편지는 받는 사람이 `편지삭제`를 할 때까지 남는다 | 한 사람이 20통을 보내면 받는 사람이 지울 때까지 아무도 편지를 보내지 못한다 |
| P2 | `mailService.ts`의 `toLetterView`가 보낸이 이름을 UTF-16 단위로 자르기만 하고, `mailLetterViewSchema.sender`도 길이만 본다. 저장 스키마는 이름의 금지 문자를 일부러 검사하지 않는다(#338) | 금지 문자 규칙이 생기거나 넓어지기 전에 저장된 이름이 그대로 화면에 나간다. 다른 캐릭터 이름 이벤트(`chatEvents.ts`)는 금지 문자를 막는다 |
| P3 | `useComposer`가 쓰기 허락(`mail:composing`)을 passive effect에서 처리한다 | 허락이 화면에 반영된 뒤 effect가 돌기 전에 줄임말 대기열의 100ms 타이머가 먼저 돌면, 남은 줄임말 조각이 명령으로 실행된다 |

원본은 편지를 파일에 덧붙이기만 해 편지 수에 상한이 없다(`post.c:60-120`). 20통 상한은 포트가 정한 것이라, 그 상한이 만든 P1도 포트가 막아야 한다. 메모에는 같은 이유로 보낸이별 5건 상한을 두었다(`growth-personal-commands.md` §메모).

### 1.2 Purpose

한 사람이 다른 사람들의 편지를 막지 못하게 하고, 편지의 보낸이 이름과 쓰기 시작이 이미 정해 둔 규칙을 빠짐없이 따르게 한다.

### 1.3 Coupling Rationale

세 수정은 서로 기대지 않지만 모두 우편의 작은 후속이고 같은 기준 문서(`mail.md`)를 고친다. 따로 내면 문서가 세 번 충돌하므로 PR 하나로 묶고 커밋은 나눈다.

## 2. Goals

- **G1**: 한 보낸이가 한 받는 사람의 우편함에 쌓아 둘 수 있는 편지는 5통이다. 넘으면 저장하지 않고 이유를 알린다(P1).
- **G2**: 우편함이 가득 찼거나 보낸이별 상한에 닿았으면 편지를 쓰기 전에 알린다. 다 쓴 편지를 버리게 하지 않는다(P1).
- **G3**: `mail:letters`의 보낸이 이름에는 이름 금지 문자가 없고, 보이는 글자가 하나 이상 있다(P2).
- **G4**: 쓰기 허락이 화면에 반영된 뒤에는 대기 중이던 줄임말 조각이 실행되지 않는다(P3).
- **G5**: 그 밖의 판정 순서와 문구, 편지 본문의 정규화, 게시판·대장간 쓰기, 저장된 편지는 지금과 같다.

## 3. Architecture

### 3.1 보낸이별 상한

`shared`의 우편 상수에 `MAIL_PER_SENDER_MAX = 5`를, `MAIL_TEXT`에 `senderFull`("그 사람에게는 편지를 다섯 통까지만 보내 둘 수 있습니다.")을 더한다. `MailRepository`에 받는 사람과 보낸이가 모두 맞는 편지 수를 세는 `countFromSender(recipientId, senderId)`를 더하고, `MailStore` 계약과 `createMailStore`가 이를 넘긴다. 필터에는 서버가 가진 두 id만 넣고, 둘 다 비지 않은 문자열인지 검증한다.

확정(`sendMail`)의 판정 순서는 다음과 같다. 1~3은 그대로다.

1. 받는 사람 존재
2. 줄이 없으면 저장하지 않고 `mail:sent`
3. 받는 사람당 20통(`mailboxFull`)
4. 같은 보낸이의 5통(`senderFull`)
5. 저장 → `mail:sent`

시작(`composeMail`)도 받는 사람을 찾은 뒤 3과 4를 같은 순서로 보고, 걸리면 `mail:composing` 대신 같은 문구로 거부한다. 두 상한의 판정은 함수 하나로 두고 시작과 확정이 함께 쓴다. 시작의 판정은 미리 알리는 것이고, 확정이 다시 본다. 쓰는 동안 다른 사람이 우편함을 채우면 지금처럼 확정에서 거부된다.

- `composeMail`은 보낸이 id가 필요하므로 행위자를 인자로 받는다.
- 보낸이는 캐릭터 id로 가른다. 자기 자신에게 보내는 편지도 같은 상한을 따른다.
- 같은 보낸이의 명령은 캐릭터별 직렬 레인에서 하나씩 돌므로 5통 상한은 경쟁으로 넘치지 않는다. 20통 상한은 지금처럼 서로 다른 보낸이의 경쟁에서 근사다.
- 이미 5통 넘게 쌓인 편지는 지우지 않는다. 받는 사람이 지울 때까지 그 보낸이가 새로 보내지 못할 뿐이다.
- 새 인덱스는 두지 않는다. 받는 사람 앞 편지는 20통 남짓이고 기존 인덱스가 받는 사람으로 좁힌다.
- 거부는 지금의 `mailboxFull`과 같은 경로(`error{rule_rejected}`)로 나간다.

### 3.2 보낸이 이름의 송출

`toLetterView`가 저장된 이름을 다음 순서로 바꾼다.

1. `stripForbiddenNameChars`로 이름 금지 문자를 지운다.
2. 코드 포인트로 `MAIL_RECIPIENT_MAX`(64)자까지 자른다.
3. 남은 글자가 없거나 공백뿐이면 "누군가"로 바꾼다. 클라이언트가 이름을 알 수 없을 때 쓰는 말과 같다.

금지 문자가 없는 이름은 그대로다. 앞뒤 공백은 자르지 않는다.

`mailLetterViewSchema.sender`에는 이름 금지 문자 검사(`containsForbiddenNameChars`)를 더한다. 길이 규칙은 그대로다. 설치된 Zod 4.6.7의 `max`는 코드 포인트로 세므로 위 2의 자르기와 단위가 같다. 서버가 늘 정규화해 보내므로 새 서버의 이벤트는 예전 스키마와 새 스키마를 모두 통과한다. 필드와 종류가 바뀌지 않으므로 `PROTOCOL_VERSION`은 80 그대로 둔다. 저장 스키마는 바꾸지 않는다(#338).

### 3.3 쓰기 시작의 경합

`useComposer`의 이벤트 처리 effect를 `useLayoutEffect`로 바꾼다. 허락이 담긴 커밋 안에서 composer가 활성이 되고, 이어지는 동기 렌더에서 `useCommandQueue`의 `active`가 false가 된다. 타이머는 그 사이에 끼어들 수 없고, 다음에 돌더라도 `activeRef`를 보고 대기열을 버린다. `useCommandQueue`는 바꾸지 않는다.

커서, `resetKey` 초기화, StrictMode에서 한 번만 처리하는 규칙은 그대로다. 이 훅은 게시판과 대장간 쓰기도 함께 쓰므로 같은 경합이 함께 없어진다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 보낸이별 상한 | 5통 | 메모와 같은 값이라 규칙이 하나다. 우편함을 채우려면 네 명이 필요하다. 한 통에 40줄까지 쓸 수 있어 긴 용건도 담긴다 |
| D2 시작 때의 판정 | 두 상한을 시작 때도 본다 | 확정이 거부되면 모은 줄을 버린다(`mail.md` OQ4). 편지는 지울 때까지 남아 상한에 닿는 일이 메모보다 잦으므로, 다 쓴 뒤 거부되면 손해가 크다 |
| D3 두 상한의 순서 | 받는 사람당 상한이 먼저 | 지금 나오는 거부를 바꾸지 않는다 |
| D4 빈 이름의 대체 | "누군가" | 스키마가 한 글자 이상을 요구한다. 빈 이름 하나 때문에 편지 목록 전체가 버려지지 않게 한다 |
| D5 우편함 상한의 원자화 | 하지 않는다 | 넘침은 서로 다른 보낸이가 같은 순간 보낼 때만 생기고 읽기 한도 40통이 덮는다. 보낸이별 상한이 생기면 넘치게 하는 데도 여러 캐릭터가 필요하다 |

## 5. Non-goals

- 우편함 20통 상한의 원자화(트랜잭션·카운터)
- 여러 캐릭터로 우편함을 채우는 것
- 확정이 거부됐을 때 초안 보존(#62)
- 메모의 보낸이 이름 정규화, 우편·메모·게시판 코드의 공용화(#386)
- #356의 나머지: 알림 래퍼의 조립 분리, composer가 이벤트마다 로그 전체를 훑는 것, 세대 Map의 크기, 지워진 캐릭터의 편지 정리
- 명령·이벤트의 종류와 필드, `PROTOCOL_VERSION`, DB 스키마와 인덱스 변경

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/mail.md` — 우편의 기준 문서. 판정 순서·저장·와이어 상한·훅·제약사항·원본과의 차이를 고친다
- `docs/specs/growth-personal-commands.md` §메모 — 보낸이별 상한의 선례
- `packages/shared/src/protocol/mailCommands.ts`, `packages/shared/src/protocol/mailEvents.ts`, `packages/shared/src/protocol/chatText.ts`
- `packages/server/src/mail/mailService.ts`, `packages/server/src/mail/mailStore.ts`, `packages/server/src/repo/mailRepository.ts`, `packages/server/src/ws/handlers/mail.ts`
- `packages/client/src/commandLine/useComposer.ts`, `packages/client/src/commandLine/useCommandQueue.ts`
