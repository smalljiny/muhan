# 우편, 메모, 게시판 공용 코드 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #386 (partial)

> **Scope**: 우편, 메모, 게시판이 저마다 적은 글자 폭 스키마, 레인 조립, 동시성 테스트 준비를 한 벌로 모은다. 같은 모양을 베껴 쓴 다른 영역도 함께 바꾼다. 플레이어가 겪는 동작과 와이어 프로토콜은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- **글자 폭 스키마**: 원본 바이트 폭으로 문자열 길이를 막는 Zod 스키마가 아홉 곳에 따로 있다. 큰 입력을 먼저 싸게 거르는 `max(…, { abort: true })`와 `legacyByteWidth` 검사가 짝이고, 와이어 쪽은 본문 금지 문자 검사가 하나 더 붙는다. 순서가 틀리면 거대한 입력의 폭을 끝까지 재게 되므로 손으로 베끼기에 위험하다.
  - 와이어(`packages/shared/src/protocol/`): `boardCommands.ts`의 `byteBoundedText`, `mailCommands.ts`, `memoCommands.ts`, `familyCommands.ts`, `titleDescriptionCommands.ts`의 `legacyBytesSchema`
  - 저장(`packages/server/src/repo/`): `boardRepository.ts`의 `storedText`, `mailRepository.ts`, `memoRepository.ts`, `familyRepository.ts`
- **레인 조립**: `packages/server/src/ws/`의 조립 파일 아홉 개가 `createBankLane`을 열 번 부르면서, 오류를 로그로 남기는 같은 콜백을 매번 적는다.
- **테스트 준비**: `mailService.property.test.ts`와 `memoService.property.test.ts`의 동시성 테스트가 시작 상태, 보내기 목록, 양보 횟수의 생성기와 양보하는 저장소를 똑같이 적는다. PR #464에서 미룬 항목이다.

### 1.2 Purpose

우편함 비슷한 기능을 더하거나 고칠 때 검사 순서와 로그 모양을 다시 베끼지 않게 한다.

## 2. Goals

- **G1**: 원본 바이트 폭 스키마의 구현이 한 곳에만 있고, 1.1의 아홉 곳이 그것을 쓴다.
- **G2**: 오류를 로그로 남기는 레인의 조립이 한 곳에만 있고, 1.1의 열 번이 그것을 쓴다.
- **G3**: 우편과 메모의 동시성 테스트가 준비 코드를 함께 쓰고, 잡아내는 결함은 그대로다.
- **G4**: 받아들이는 입력과 거부하는 입력, 저장되는 문서, 로그의 필드와 문구가 바뀌지 않는다. 예외는 3.1에 적은 오류 문구 두 가지다.

## 3. Architecture

### 3.1 글자 폭 스키마 (G1)

`packages/shared/src/protocol/legacyText.ts`를 새로 둔다. 함수 둘이다.

```typescript
/** 원본 바이트 폭이 maxBytes 이하인 문자열. 빈 문자열을 받는다. 금지 문자는 보지 않는다. */
legacyBytesSchema(maxBytes: number, label: string)
/** legacyBytesSchema에 본문 금지 문자 없음을 더한다. 와이어의 본문과 줄이 쓴다. */
legacyChatTextSchema(maxBytes: number, label: string)
```

- 거부 문구는 지금 게시판의 것과 같다: `${label}이 ${maxBytes}바이트를 넘는다`, `${label}에 금지 문자가 있다`. 게시판, 편지, 메모, 공지의 와이어 문구는 지금도 이 모양이라 그대로다.
- 와이어의 줄과 본문(게시판 제목과 줄, 편지 줄, 메모 본문, 공지 줄)은 `legacyChatTextSchema`를 쓴다.
- 저장 스키마 넷과 `titleDescriptionCommands.ts`는 `legacyBytesSchema`를 쓴다. 저장 경계가 금지 문자를 보지 않는 규칙(#338)이 함수 이름에서 드러나고, 각 저장소에 있는 그 까닭의 주석은 남긴다.
- 서버가 쓸 `legacyBytesSchema`만 배럴에 더한다. `legacyChatTextSchema`는 `protocol/` 안에서만 쓴다.
- 문구가 바뀌는 곳은 둘이다. 공지의 저장 스키마는 "공지 줄이 너무 길다"에서 "공지 줄이 79바이트를 넘는다"로, 칭호와 묘사는 "N바이트를 넘는다" 앞에 이름표가 붙는다. 이름표는 조사 "이"에 맞게 "칭호 값"과 "묘사 값"으로 한다. 두 문구 모두 개발자가 보는 오류에만 나오고 클라이언트에는 가지 않는다.
- 와이어 스키마가 받는 값이 그대로이므로 `PROTOCOL_VERSION`은 올리지 않는다.

모양이 다른 곳은 그대로 둔다: 줄임말 이름(`abort`가 없고 그 까닭이 주석에 있다), 물건 이름(`renameRememberCommands.ts`, 이름 금지 문자를 한 번에 본다), 패거리 이름(`familyText.ts`), 제련 이름(판정 함수다).

### 3.2 레인 조립 (G2)

`packages/server/src/ws/loggedLane.ts`에 `createLoggedLane(logger, message, idField?)`를 둔다. `createBankLane`을 부르고, 작업이 오류로 끝나면 `logger.error({ err, [idField]: id }, message)`를 부른다. `idField`는 `'characterId'`, `'familyId'`, `'houseId'` 가운데 하나이고 기본값은 `'characterId'`다.

- 바꾸는 곳은 은행, 게시판, 우편, 메모, 사용자정보, 투표, 개인 집, 결혼 조립과 패거리의 레인 둘이다. 로그 문구와 필드 이름은 지금 것을 그대로 넘긴다.
- 레인 인스턴스는 지금처럼 기능마다 따로 만든다.
- 결혼은 지금 `safeLogError`로 한 번 더 감싼다. 레인이 콜백의 예외를 이미 삼키므로(`bankLane.ts`의 `reportError`) 감싸지 않아도 결과가 같다.
- `BankLane`과 `createBankLane`의 이름, 대기 상한은 바꾸지 않는다.

### 3.3 동시성 테스트 준비 (G3)

`packages/server/src/mail/inboxCap.testutil.ts`에 두 테스트가 함께 쓰는 것을 둔다.

- 받는 사람과 보낸이 목록, 시작 상태, 보내기 목록, 양보 횟수의 생성기, 늘 도는 경계 예 둘
- 받는 사람과 보낸이만 보는 양보하는 저장소의 공통 부분: 이름 찾기, 개수 두 가지, 넣기

편지와 메모의 모양(`lines`, `text`), 부르는 함수, 결과 판정과 단언은 각 테스트에 남긴다. 상한 숫자 20과 5를 제품 상수 대신 숫자로 적는 것도 그대로다. 반복 횟수(500번)는 줄이지 않는다.

받는 사람별 차례를 빼면 두 테스트가 지금처럼 실패하는 것을 확인한다.

### 3.4 합치지 않는 것

- **저장소 클래스**: `MailRepository`와 `MemoRepository`에 같은 조회가 몇 개 있지만 문서 모양, 읽기 한도, 지우는 방법이 다르다. 공통 상위 클래스를 두면 줄어드는 것은 스무 줄 남짓이고 두 컬렉션의 변경이 서로 묶인다.
- **`createMailStore`와 `createMemoStore`**: 메서드를 이름 그대로 넘기는 열 줄이다. 어떤 메서드가 기능에 필요한지 보여 주는 계약이라 남긴다.
- **보내기 판정**: 거부 순서와 문구가 원본에서 서로 다르다.

### 3.5 테스트

- `legacyText.ts`: 폭 경계(한글과 ASCII, 상한과 상한+1), 빈 문자열, 금지 문자를 보는지와 안 보는지, 문구, 상한을 크게 넘는 입력에서 폭을 재지 않고 끝나는 것
- `loggedLane.ts`: 동기 예외와 거부마다 로그 한 번, 필드 이름 세 가지, 오류 뒤에도 다음 작업이 도는 것
- 기존 스키마, 저장소, 조립 테스트는 고치지 않고 통과한다

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 패거리 공지, 칭호와 묘사, 다른 레인도 함께 바꾼다 | 이슈는 우편, 메모, 게시판만 적었다 | 같은 코드를 남겨 두면 다음 기능이 어느 쪽을 베낄지 정해지지 않는다. 바꾸는 줄이 한 곳에 몇 줄뿐이다 |
| D2 함수 둘로 나눈다 | 금지 문자 검사를 선택 인자로 두지 않는다 | 저장 쪽에서 실수로 켜면 저장된 글을 못 읽게 된다. 이름이 다르면 리뷰에서 보인다 |
| D3 저장소 클래스는 합치지 않는다 | 3.4의 까닭 | 원래 이슈의 "저장소 공용화"는 스키마를 합치는 것으로 끝낸다 |
| D4 `createLoggedLane`은 `ws/`에 둔다 | `bank/`에 두지 않는다 | 부르는 곳이 모두 `ws/`의 조립 파일이고 은행 레인은 로그를 모른다 |

## 5. Non-goals

- 클라이언트 변경, 와이어 변경, 저장된 문서의 이전
- `BankLane`의 이름을 바꾸거나 자리를 옮기는 것
- 소켓에 넘긴 뒤 사라진 메모의 수신 확인(#386의 남은 항목)
- 우편 후속(#356)의 남은 항목

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #386, PR #464
- `docs/specs/mail.md`, `docs/specs/bulletin-boards.md`, `docs/specs/growth-personal-commands.md`
