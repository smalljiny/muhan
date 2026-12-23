# 줄임말 후속 정리 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #338

> **Scope**: #338에 남은 여섯 항목을 끝낸다. 상한이 없던 입력 넷(명령 대기열, 세 와이어 필드)에 상한을 두고, 두 벌이던 폭 계산과 다섯 벌이던 캐릭터 확정 코드를 하나로 모으며, 문구 표에 섞인 숫자를 꺼내고, 상관 키 전수 테스트의 빈틈을 막는다.

## 1. Overview

### 1.1 Background

- **명령 대기열**: 줄임말이 도는 동안 친 줄은 `commandQueue.ts`의 대기열에 끝없이 쌓인다. 줄임말 하나는 최대 64조각이고 조각 간격은 100ms라 6초 넘게 돌 수 있다.
- **와이어 필드**: `debug:echo`의 `text`, `session:reply`의 `promptId`, `session:selectCharacter`의 `characterId`에는 필드 상한이 없다. 프레임 상한(64KiB)만 막는다.
- **폭 계산**: 클라이언트 `legacyPad.ts`의 `legacyWidth`, `truncLegacy`는 shared의 `legacyByteWidth`, `truncateLegacyBytes`와 본문이 같다.
- **확정 코드**: 라이브 엔트리를 새 문서로 바꾸고 한 번 저장 표시를 하는 두 줄짜리 함수가 `aliases.ts`, `options.ts`, `titleDescription.ts`, `selfBuff.ts`, `upDmg.ts`에 하나씩 있다.
- **문구 표**: `ALIAS_TEXT`는 원문 문구 표인데 칸 폭 `listNameWidth`(14)가 들어 있다.
- **전수 테스트**: `correlationId.test.ts`는 필수 필드가 빠진 프레임으로 `id`만 본다. Zod의 객체 수준 refine은 필드 검사가 실패하면 돌지 않으므로, refine이 `id`에 조건을 걸어도 이 테스트는 모른다.

### 1.2 Purpose

받는 입력의 크기를 모두 정해 두고, 같은 계산과 확정 순서를 한 곳에서 읽게 한다.

### 1.3 Coupling Rationale

여섯 항목은 서로 기대지 않지만 저마다 한 커밋 크기이고 모두 #338 하나를 닫는 일이라 한 토픽으로 묶는다. 계획에서 항목마다 Story를 따로 두어 되돌리는 단위를 나눈다.

## 2. Goals

- **G1**: 명령 대기열과 세 와이어 필드에 상한이 있다. 사용자가 친 줄이 상한에 걸리면(대기열, 해석하지 못한 긴 줄) 까닭을 본다. 서버가 만든 값을 되돌려 보내는 두 id 필드는 지금처럼 `bad_payload`로만 거부한다.
- **G2**: 원본 바이트 폭 계산이 shared 한 곳에만 있다.
- **G3**: 다섯 핸들러가 캐릭터 확정 함수 하나를 함께 쓴다.
- **G4**: `ALIAS_TEXT`에 문구만 있다.
- **G5**: 객체 수준 refine이 `id`를 막으면 전수 테스트가 실패한다.

## 3. Architecture

### 3.1 명령 대기열의 상한 (G1)

- 차례를 기다리는 사용자 줄은 `COMMAND_QUEUE_TYPED_MAX = 20`개까지다. `commandQueue.ts`에 둔다. 줄임말이 펼친 조각은 세지 않는다. 조각은 줄임말 하나당 64개로 이미 막혀 있고, 다음 사용자 줄은 앞 조각이 다 나간 뒤에야 펼쳐진다. 그래서 대기열은 20 + 63칸을 넘지 않는다.
- 가득 찼을 때 친 줄은 받지 않는다. `onAccept`를 부르지 않으므로 로그와 이전 명령에도 남지 않는다. 대신 `useCommandQueue`가 새 콜백 `onFull`을 한 번 부르고, `App.tsx`는 `client.rejectLocally(COMMAND_QUEUE_FULL_TEXT)`로 배너에 보인다.
- 문구는 원본에 없어 포트가 정한다: `기다리는 명령이 너무 많습니다. 잠시 후 다시 하세요.`
- 대기열이 비어 있을 때의 즉시 처리, 간격, 비활성 때 버리기는 그대로다.

### 3.2 와이어 필드의 상한 (G1)

| 필드 | 상한 | 방법 |
|---|---|---|
| `session:reply.promptId` | 64자 | `commandIdSchema`를 쓴다. 서버가 만드는 값은 가장 긴 것도 30자 안쪽이다 |
| `session:selectCharacter.characterId` | 64자 | `commandIdSchema`를 쓴다. 캐릭터 `_id`는 UUID(36자)나 ObjectId(24자)다 |
| `debug:echo.text` | 512자 | `CHAT_TEXT_MAX`. 새 필드 정의를 명령 쪽에만 둔다 |

- `freeTextPayloadSchema`와 이벤트(`debug:echo:result`, `session:prompt`)는 좁히지 않는다. 서버가 만드는 값이라 좁히면 클라이언트가 프레임을 버릴 위험만 생긴다. `payloads.ts`에 적힌 원칙과 같다.
- 세 필드의 빈 문자열 거부는 그대로다.
- 해석하지 못한 줄이 512자를 넘으면 `interpretCommandLine`이 `reject`를 돌려준다. 지금처럼 `passthrough`로 두면 송신 검증에서 막혀 사용자는 아무것도 보지 못한다. 문구는 포트가 정한다: `명령이 너무 깁니다.` 검사는 `passthrough`를 돌려주는 모든 갈래에 한 곳에서 건다.
- `PROTOCOL_VERSION`은 올리지 않는다. 정상 클라이언트가 보내는 값은 모두 상한 안이고, 상관 키 상한(PR #445) 때도 올리지 않았다.

### 3.3 폭 계산 (G2)

- `legacyPad.ts`에서 `legacyWidth`와 `truncLegacy`를 지운다. 쓰던 곳(`legacyPad.ts`의 두 채우기 함수, `legacyText.ts`, `describeFamilyEvent.ts`, `describeWhoEvent.ts`)은 `shared/protocol`의 `legacyByteWidth`, `truncateLegacyBytes`를 쓴다.
- `expandAlias.property.test.ts`에서 두 함수의 결과가 같은지 보던 사례는 지운다. 함수가 하나가 되면 자기 자신과 견주게 된다.
- `padLegacy`, `padLegacyStart`는 화면의 칸 맞춤이라 클라이언트에 남긴다.
- `legacyPad.test.ts`에서 지운 두 함수의 사례는 `legacyByteWidth.test.ts`에 없는 것만 그쪽으로 옮긴다.
- 화면에 나오는 글은 한 글자도 바뀌지 않는다.

### 3.4 캐릭터 확정 (G3)

- `packages/server/src/ws/commitLiveCharacter.ts`에 `commitLiveCharacter(deps, live, character)`를 둔다. `{ ...live, character }`를 등록하고 `markCharacterDirty(character._id, character)`를 한 번 부른다. 순서와 횟수는 지금과 같다.
- 의존은 `liveRegistry.register`와 `markCharacterDirty` 둘만 받는다.
- 다섯 핸들러의 두 줄을 이 함수로 바꾼다. `selfBuff.ts`와 `upDmg.ts`의 `commitFailure`는 문서를 만드는 일과 주석을 그대로 두고 끝의 두 줄만 바꾼다.
- 전투상태까지 맞추는 `commitRefreshedCharacter`는 다른 일이라 합치지 않는다. 두 함수의 주석이 서로 언제 쓰는지 가리킨다.
- 물건이나 통지가 사이에 끼는 다른 핸들러(`get`, `dropGold`, `hide`, `prepare`, `save` 등)는 이번에 바꾸지 않는다.

### 3.5 문구 표 (G4)

- `ALIAS_TEXT.listNameWidth`를 지우고 `ALIAS_LIST_NAME_WIDTH = ALIAS_NAME_MAX_BYTES`를 따로 내보낸다. 원본 위치 주석(`alias.c:170`)을 함께 옮긴다.
- `describeAliasEvent.ts`와 `aliasCommands.test.ts`가 새 상수를 쓴다.

### 3.6 전수 테스트 (G5)

- 객체 수준 검사가 붙은 명령 갈래마다 올바른 견본 프레임을 하나 둔다. 견본에 65자 `id`를 실으면 `id`의 `too_big`만 나고, 64자, 빈 문자열, 생략은 통과하는지 본다.
- 객체 수준 검사가 있는데 견본이 없는 갈래가 있으면 테스트가 실패하고 그 명령의 이름을 보인다. 그래서 새 명령에서도 빈틈이 생기지 않는다.
- 견본이 정말 막는지 보려고, `id`에 조건을 거는 가짜 스키마를 테스트 안에서 만들어 걸리는지 확인한다.

### 3.7 테스트

- 대기열: 20줄까지 받고 21번째에서 `onFull`이 한 번 불리며 `onAccept`와 로그가 없는 것, 한 줄이 나가면 다시 받는 것, 펼친 조각을 세지 않는 것.
- 와이어: 세 필드마다 상한과 상한 + 1. 이벤트 쪽은 상한을 넘어도 받는 것.
- 해석기: 512자는 `passthrough`, 513자는 `reject`. `!` 줄과 핸들러 없는 동사 둘 다 본다.
- 확정 함수: 등록 뒤 표시의 순서, 한 번씩만 부르는 것, 나머지 라이브 필드 보존.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 사용자 줄 20개 | 조각은 세지 않는다 | 조각까지 세면 64조각 줄임말이 혼자 상한을 채운다. 손으로 6초 안에 20줄을 넘기는 일은 드물고, 붙여 넣기나 매크로만 막힌다 |
| D2 넘친 줄은 버리고 알린다 | 가장 오래된 줄을 밀어내지 않는다 | 먼저 친 명령이 조용히 사라지면 결과를 예측할 수 없다 |
| D3 이벤트는 좁히지 않는다 | 명령만 좁힌다 | `payloads.ts`의 기존 원칙이다 |
| D4 확정 함수는 다섯 곳에만 쓴다 | 모든 핸들러로 넓히지 않는다 | 나머지는 물건 저장이나 통지와의 순서가 저마다 뜻을 갖는다. 같은 두 줄이라는 이유로 바꾸면 순서를 읽기 어려워진다 |

## 5. Non-goals

- 서버의 인바운드 유량 정책 변경
- 다른 명령의 필드 상한 전수 점검
- 입력란의 `maxLength`
- `debug:echo`를 없애거나 가리는 것

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #338, PR #445, PR #449
- `docs/specs/command-aliases.md`, `docs/specs/protocol-commands.md`, `docs/specs/items-equipment.md`
