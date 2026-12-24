# 테스트 도우미 공용화 Spec

**Status**: Confirmed
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #404 (partial)

> **Scope**: 여러 테스트가 베껴 쓰거나 엉뚱한 곳에서 가져오는 테스트 도우미 셋을 정리한다. 제품 코드와 테스트가 확인하는 내용은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- `packages/shared/src/schema`의 캐릭터 스키마 테스트 아홉 파일이 `validCharacter()`를 각자 갖고 있다. 다른 점은 `class`(3, 10)와 `schemaVersion`(1, 8)뿐이다. 필수 필드가 늘면 아홉 곳을 고쳐야 한다.
- 씨앗을 정하는 `resolvePropertySeed`가 은행 도우미 파일(`bank/bankGoldCoordinator.testutil.ts`)에 있어, 투표, 운영 명령, 결혼, 접속 시간의 테스트가 은행 모듈과 그 저장소 코드를 가져온다.
- `buildMongoSocketApp`은 인자가 열넷이고 뒤의 열이 선택 인자다. 부르는 쪽은 `undefined`를 여덟 개까지 늘어놓고 자리를 센다.

### 1.2 Purpose

테스트를 더할 때 베끼거나 자리를 세지 않게 한다.

### 1.3 Coupling Rationale

셋은 서로 기대지 않지만 모두 테스트 파일만 바꾸는 작은 정리이고 같은 이슈의 한 항목이다. 커밋을 나누어 따로 되돌릴 수 있게 한다.

## 2. Goals

- **G1**: 캐릭터 스키마 테스트의 바탕 문서가 한 곳에 있다.
- **G2**: `resolvePropertySeed`가 은행과 무관한 자리에 있고, 은행이 아닌 테스트는 은행 도우미를 가져오지 않는다.
- **G3**: `buildMongoSocketApp`의 선택 입력을 이름으로 준다. 자리를 채우는 `undefined`가 없다.
- **G4**: 테스트의 개수, 이름, 단언이 그대로다.

## 3. Architecture

### 3.1 바탕 캐릭터 (`packages/shared/src/schema/character.testutil.ts`)

- `validCharacter(overrides: Partial<Character> = {}): Character`를 둔다. 부를 때마다 배열과 객체까지 새로 만든다.
- 바탕은 `class: 3`, `schemaVersion: 8`이다. 다른 값이 필요한 파일은 `overrides`로 지금의 값을 그대로 준다. 어느 파일도 확인하는 문서의 값이 바뀌지 않는다.
- 이 파일은 `*.testutil.ts`라 `dist`와 커버리지에 들지 않는다. 패키지의 `exports`에도 넣지 않는다.

### 3.2 씨앗 (`packages/server/src/property/resolvePropertySeed.testutil.ts`)

- 함수와 그 단위 테스트를 `expectAllSeen`이 있는 폴더로 옮긴다. 테스트 파일은 `resolvePropertySeed.test.ts`다. 동작은 바꾸지 않는다.
- 부르는 파일은 모두 새 자리에서 가져온다. 옛 자리에서 다시 내보내지 않는다.

### 3.3 소켓 앱 (`packages/server/src/ws/mongoSocketHarness.testutil.ts`)

```ts
buildMongoSocketApp(repos, rooms, accounts, logger, options?)
```

- 앞의 네 인자는 그대로다. `options`는 `bank`(지금의 `MongoSocketBankOptions`)와, 배선 묶음 `LiveWorldWiringBundle`의 필드 이름을 그대로 쓰는 `mailStore`, `boardStore`, `objectTemplates`, `memoStore`, `fingerStore`, `wallNowMs`, `bindPlayTime`, `voteStore`, `familyStore`, `houseDirectory`, `houseInviteStore`를 받는다. 모두 선택이다.
- 배선 묶음의 필드는 받은 그대로 묶음에 싣는다. 주지 않은 필드는 묶음에 키가 없다.
- `wallNowMs`와 `bindPlayTime`은 지금처럼 함께 주거나 함께 뺀다. 하나만 주면 컴파일되지 않는다. `houseDirectory`와 `houseInviteStore`의 필수 여부도 지금의 타입을 따른다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 씨앗의 자리 | `packages/server/src/property/`로 옮긴다 | 옮기지 않기로 했던 까닭은 부르는 곳이 많다는 것뿐이었다. 그 뒤로도 은행과 무관한 테스트가 계속 늘어 지금 옮기는 편이 싸다 |
| D2 클라이언트의 `resolveSeed` | 합치지 않는다 | 패키지를 넘어 쓰려면 shared에 테스트 전용 진입점을 만들어야 한다. 함수 하나를 위해 경계를 늘리지 않는다 |
| D3 바탕의 버전 | `schemaVersion: 8` | 아홉 중 일곱이 8이다 |
| D4 앞의 네 인자 | 자리로 받는다 | 부르는 곳이 모두 넷을 다 준다. 이름을 붙이면 고칠 곳만 는다 |
| D5 선택 입력의 이름 | 배선 묶음의 이름을 쓴다 | `{ store }`로 감쌌다가 푸는 단계가 없어진다 |
| D6 서버 테스트의 캐릭터 | 건드리지 않는다 | 서버에는 `makeCharacter`가 이미 있다 |

## 5. Non-goals

- 제품 코드의 변경
- 이슈의 다른 항목인 composer 공용 타입, 레인 핸들러 공통 틀, 지연 바인딩 슬롯, 입력란 힌트
- 다른 도우미의 정리와 테스트의 추가, 삭제

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #404
- `docs/specs/property-testing.md`. 구현이 끝나면 씨앗의 자리와 결정을 고친다
