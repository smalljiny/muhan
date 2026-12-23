# 채널 표시 필터와 입력란 말하기의 후속 정리 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #382

> **Scope**: 채널 표시 필터(#382)와 입력란 말하기(#360)의 리뷰에서 미룬 작은 항목을 정리한다. 사용자가 보는 동작은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- 채널 체크박스는 연결이 끊겨도 조작할 수 있어야 한다(`App.tsx` 주석). 컴포넌트 테스트는 체크박스가 늘 켜져 있는지만 보고, `App`이 연결 상태를 넘기지 않는다는 것은 어떤 테스트도 고정하지 않는다.
- `useChannelFilter.ts`의 `browserStorage()`는 `window.localStorage`가 `undefined`인 환경에서 `undefined`를 돌려준다. 뒤의 `storage === null` 검사를 지나 `undefined`의 메서드를 부른다. 저장 함수가 오류를 삼켜 지금도 화면은 동작하지만, 선언한 타입과 실제 값이 다르다.
- `ChannelFilter.tsx`는 `<fieldset>`에 바로 `display: flex`를 준다. `<legend>`는 `fieldset`의 특별한 자식이라 배치가 브라우저마다 다를 수 있다.
- `interpretCommandLine.ts`는 바로 위에서 구한 `handlerName` 대신 `entry?.handler`를 다시 읽는다. 말하기 표 테스트에는 경계 입력 셋이 빠져 있다.
- `docs/specs/command-line-verbs.md`는 원본 줄 범위를 `global.c:203-557·254-256`으로 겹쳐 적는다.

### 1.2 Purpose

의도한 동작을 테스트로 고정하고, 다음에 고칠 사람이 헷갈릴 자리를 없앤다.

### 1.3 Coupling Rationale

항목이 모두 클라이언트의 같은 화면(이벤트 로그 필터와 그 아래 입력란)에 있고 각각 몇 줄이다. 나누면 PR과 검증만 늘어난다.

## 2. Goals

- **G1**: 연결이 끊긴 동안에도 채널 체크박스를 켜고 끌 수 있고, 그 결과가 이벤트 로그와 저장소에 반영됨을 `App` 통합 테스트가 고정한다.
- **G2**: `window.localStorage`가 `undefined`이면 저장소가 없는 것으로 다룬다. 저장 없이 메모리로만 동작한다.
- **G3**: `<fieldset>`에는 배치 스타일이 없고 체크박스는 안쪽 요소가 배치한다. 묶음의 이름, 순서, 키보드 조작은 그대로다.
- **G4**: 말하기 경계 입력 셋(§3.2)의 해석을 표 테스트가 고정한다.

## 3. Architecture

### 3.1 채널 표시 필터 (G1, G2, G3)

- `browserStorage()`는 읽은 값이 `undefined`이면 `null`을 돌려준다. 린트 규칙을 끄지 않는다.
- `ChannelFilter`는 `<legend>` 다음에 체크박스를 감싸는 요소 하나를 두고 지금의 스타일을 그 요소로 옮긴다. 새 요소에는 역할이나 이름을 주지 않는다.

### 3.2 입력란 말하기 (G4)

말하기 분기는 `handlerName === 'say'`로 판정한다. 결과는 같다. 표 테스트에 더할 입력은 다음과 같다.

| 입력 | 해석 | 근거 |
|---|---|---|
| `말 `(끝 공백) | `말`을 말한다 | 끝 공백은 말하기 줄이다(`command1.c:517`) |
| ` !안녕.`(앞 공백) | `!안녕.`을 말한다 | 첫 글자가 `!`일 때만 반복이다(`command1.c:447-453`) |
| `'안녕` | 해석하지 않고 넘긴다 | `"안녕`과 같이 없는 명령이다(`command1.c:612-616`) |

### 3.3 문서

`docs/specs/command-line-verbs.md`의 줄 범위를 `global.c:203-557`로 고친다. `docs/specs/social-chat-ui.md`에는 체크박스를 감싸는 요소와 저장소가 없을 때의 동작을 맞춰 적는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 끝 공백 줄 말하기의 안내 표시 | 넣지 않는다. #360의 항목을 #62(화면 정리)로 옮긴다 | 이슈가 화면 정리 때 검토하라고 적었고, 입력란의 모양을 정하는 일이다 |

## 5. Non-goals

- 입력 해석, 채널 목록, 저장 형식의 변경
- 스타일시트 도입

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #382, #360, #62
- `docs/specs/social-chat-ui.md`, `docs/specs/command-line-verbs.md`
- `packages/client/src/App.tsx`, `packages/client/src/components/useChannelFilter.ts`, `packages/client/src/components/ChannelFilter.tsx`, `packages/client/src/commandLine/interpretCommandLine.ts`
