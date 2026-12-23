# 저장된 줄임말 본문의 규칙 분리 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #338 (partial)

> **Scope**: 줄임말 본문의 금지 문자 검사를 정의 명령에만 두어, 금지 문자가 늘어나도 이미 저장된 캐릭터를 읽을 수 있게 한다.

## 1. Overview

### 1.1 Background

- 캐릭터 문서와 `alias:table` 이벤트는 `aliasEntrySchema`로 줄임말을 검증한다. 이름은 구조와 길이만 보도록 이미 나뉘었지만 본문은 와이어 규칙(`aliasBodySchema`)을 그대로 써서 본문 금지 문자를 거부한다.
- 저장소는 캐릭터를 읽을 때마다 문서 전체를 검증한다. 본문 금지 문자 집합(`chatText.ts`)을 넓히면, 새로 금지한 문자가 줄임말 본문에 든 캐릭터는 접속하지 못한다.
- 편지와 쪽지 문서는 이 문제를 피하려고 구조와 길이만 본다(`mailRepository.ts`).
- 입력란의 삭제 해석은 스키마가 거부할 때 정의 거부 문구(`그 코드로는 줄임말로 설정할 수 없습니다.`)를 낸다. 삭제에는 맞지 않는 문구다.

### 1.2 Purpose

채팅의 문자 규칙을 바꾸는 일이 캐릭터의 접속을 막지 않게 한다.

### 1.3 Coupling Rationale

삭제 문구는 같은 명령의 한 줄 수정이고, 문서 항목은 같은 이슈에서 나온 이름 정정이다. 따로 PR을 둘 크기가 아니다.

## 2. Goals

- **G1**: 본문 금지 문자가 든 줄임말이 저장된 캐릭터 문서를 읽을 수 있고, 그 표가 `alias:table`로 클라이언트에 전달된다.
- **G2**: 정의 명령은 지금처럼 본문 금지 문자를 거부한다. 클라이언트의 로컬 거부도 같다.
- **G3**: 삭제 해석에서 스키마가 거부한 이름은 `그 이름으로 설정된 줄임말이 없습니다.`로 답한다.
- **G4**: `docs/specs/transport-protocol.md`의 상관 키 문단이 지금의 함수 이름(`readEchoableId`, `makeErrorEvent`)을 쓴다.

## 3. Architecture

### 3.1 본문 규칙의 분리 (G1, G2)

`protocol/aliasCommands.ts`에 저장 본문 스키마를 둔다. 1자 이상 256자 이하만 본다. `aliasEntrySchema`는 이것을 쓰고, `aliasBodySchema`는 여기에 금지 문자 거부를 더해 정의 명령만 쓴다. 이름에서 쓴 구조와 같다.

저장된 본문은 고치지 않고 그대로 싣는다. 목록에는 저장된 값이 보이고, 펼친 줄은 직접 친 줄과 같은 입력 해석과 서버 검증을 거친다. 그래서 금지 문자가 다른 사람에게 새로 전달되지 않는다.

와이어의 모양과 프로토콜 번호는 바뀌지 않는다. 받는 값이 넓어질 뿐이고, 지금 저장된 문서에는 그런 값이 없다.

### 3.2 삭제 문구 (G3)

`interpretDelete`가 스키마 거부 때 `ALIAS_TEXT.notFound`를 쓴다. 14바이트를 넘는 이름의 문구와 같아진다.

### 3.3 문서 (G4)

`docs/specs/command-aliases.md`의 저장 절, 모듈 표, 문자 위생 결정(D18)을 새 규칙에 맞추고, `transport-protocol.md`의 함수 이름 둘을 고친다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 저장된 본문의 정규화 | 하지 않는다 | 본인만 보는 값이고, 고치면 사용자가 저장한 명령이 말없이 달라진다. 서버가 명령마다 다시 검증한다 |
| D2 공백만 있는 본문과 대문자 이름 | 그대로 받는다 | 입력란은 만들지 못하고 직접 만든 프레임으로만 생긴다. 쓸모없는 줄임말이 하나 생길 뿐 다른 사람에게 영향이 없다 |
| D3 프로토콜 번호 | 올리지 않는다. 본문 금지 문자를 실제로 늘리는 변경이 올린다 | 이름 규칙을 풀 때(68)와 달리 지금은 새로 통과할 저장 값이 없어 옛 클라이언트가 거부할 표도 없다 |

## 5. Non-goals

- 금지 문자 집합의 변경
- #338의 다른 항목(명령 대기열 상한, 바이트 폭 계산과 확정 헬퍼의 중복, `ALIAS_TEXT`의 숫자 값, 다른 필드의 길이 상한)

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #338
- `docs/specs/command-aliases.md`, `docs/specs/transport-protocol.md`
- `packages/shared/src/protocol/aliasCommands.ts`, `packages/shared/src/schema/character.ts`, `packages/client/src/commandLine/interpretAliasCommand.ts`
