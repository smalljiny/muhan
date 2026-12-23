# 검색·추적과 도움말의 후속 정리 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #371

> **Scope**: 검색·추적 핸들러 사이의 결합을 풀고, 도움말 주술 조회의 빈 주제를 막고, 빠진 테스트와 문서 근거를 채운다. 사용자에게 보이는 동작은 바뀌지 않는다.

## 1. Overview

### 1.1 Background

- `ws/handlers/track.ts`가 관찰자 통지 함수 `notifySearchTrackObservers`를 다른 핸들러인 `ws/handlers/search.ts`에서 가져온다. 라우터와 두 테스트도 의존 묶음 타입을 `search.ts`의 재export로 받는다. 재export의 주석은 지워진 계획의 번호(`플랜 T5.4`)를 가리킨다.
- 추적 핸들러는 은신을 푼 뒤 레지스트리를 다시 조회한다. 도망(`flee.ts`)은 `releaseStealth`가 돌려준 엔트리를 쓴다. `hideWiring.ts`의 주석도 반환 엔트리를 쓰라고 적는다.
- `matchHelpSpell('')`은 카탈로그의 첫 주술을 돌려준다. 지금 호출 경로는 빈 주제를 먼저 거르므로 드러나지 않는다.
- `defaultHelpCorpus()`는 실패를 보관하지 않는다고 적혀 있지만 확인하는 테스트가 없다.
- 기준 문서 두 곳에 근거가 빠져 있다. 검색·추적 대기 저장소의 메모리 상계, 도움말 본문을 서버가 싣는 것이 정보 명령의 문구 원칙(W7)에 대한 예외라는 점이다.

### 1.2 Purpose

PR #370과 #372의 리뷰에서 남긴 LOW 항목을 닫는다.

### 1.3 Coupling Rationale

두 이슈(#371, #374)는 서로 다른 모듈을 고치지만 각각 몇 줄이다. 이슈마다 Story와 커밋을 나누어 따로 되돌릴 수 있게 하고, 검증과 리뷰는 한 번에 한다.

## 2. Goals

- **G1**: 핸들러가 다른 핸들러에서 통지 함수를 가져오지 않는다. 의존 묶음 타입은 `ws/searchTrackDeps.ts`에서만 가져온다.
- **G2**: 추적 핸들러가 `releaseStealth`의 반환 엔트리를 쓴다. 판정 순서와 결과는 그대로다.
- **G3**: `matchHelpSpell('')`은 `null`이다.
- **G4**: 도움말 자원 읽기가 한 번 실패한 뒤 다시 부르면 다시 읽어 성공하는 것을 테스트가 확인한다.
- **G5**: `trackInterval`의 주석이 음수를 돌려줄 수 있는 범위와 하한을 맡는 곳을 적는다. 기준 문서가 대기 저장소의 메모리 상계와 W7 예외를 적고, 명령줄 문서의 #347 문단을 앞 문단과 나눈다.

## 3. Architecture

### 3.1 관찰자 통지의 위치 (G1)

`packages/server/src/ws/searchTrackObservers.ts`를 새로 두고 `notifySearchTrackObservers`와 행위자 표기 타입을 옮긴다. 본문은 바꾸지 않는다. `searchTrackDeps.ts`에 넣지 않는 까닭은 그 파일이 조립과 타입만 맡고, 라우터와 테스트가 타입만 가져오기 때문이다.

`search.ts`의 타입 재export와 그 주석을 지운다. `router.ts`와 `handlers/search.test.ts`, `handlers/track.test.ts`는 `searchTrackDeps.js`에서 타입을 가져온다. `searchTrackDeps.ts` 머리 주석의 "라우터가 핸들러를 통해 이 타입을 본다"도 새 구조에 맞춘다.

### 3.2 추적의 은신 해제 뒤 엔트리 (G2)

`const released = (deps.releaseStealth(characterId) ?? scope.live).character` 한 줄로 해제와 조회를 함께 한다. 해제 위치(직업 판정 뒤, 대기 검사 앞)는 그대로다. 해제와 실명 판정 사이에 캐릭터를 바꾸는 단계가 없어 결과가 같다. 민첩 보너스는 지금처럼 해제 전 문서로 잰다. 은신 해제는 능력치를 바꾸지 않는다.

### 3.3 도움말 (G3, G4)

`matchHelpSpell`은 주제가 비면 바로 `null`을 돌려준다. `resolveVerbEntry`와 같은 방어다. 재시도 테스트는 첫 읽기만 실패시키고, 두 번째 호출이 자원을 돌려주며 세 번째 호출이 같은 객체인 것을 본다. 다른 테스트가 이미 보관한 값의 영향을 받지 않도록 모듈을 새로 불러 쓴다.

### 3.4 주석과 문서 (G5)

- `trackInterval`: 민첩 보너스 6과 7에서 음수다. 남은 시간의 하한 0은 `HideCooldowns.remaining`이 맡으므로 이 값을 화면 표시에 쓰지 않는다.
- `docs/specs/thief-search-skills.md`: 대기 저장소는 캐릭터마다 숫자 하나만 두므로 서버가 켜져 있는 동안 그 명령을 쓴 캐릭터 수가 상계다. 지우는 단계가 없다. 핸들러 절과 모듈 표의 통지 함수 위치도 맞춘다.
- `docs/specs/help-welcome.md`: 본문을 서버가 싣는 것이 `info-commands.md`의 W7에 대한 예외임을 두 곳(개요, D3)에 적는다.
- `docs/specs/command-line-verbs.md`: `#347 가운데`로 시작하는 문단 앞에 빈 줄을 넣는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 대기 저장소의 상한 | 두지 않고 상계만 적는다 | 캐릭터마다 숫자 하나라 작고, 숨어·줍기 대기도 같은 저장소를 쓴다. 여기만 정리하면 규칙이 갈린다 |
| D2 `trackInterval`의 음수 | 값은 그대로 두고 주석만 고친다 | 원본 식 `5 - bonus[민첩]`(`command4.c:906`)이고 표 테스트가 음수를 고정한다 |
| D3 #374의 `command-line-verbs.md` 항목 | #347 문단 앞에 빈 줄만 넣는다 | 남은 동사 표의 `welcome`·`help` 행은 뒤이은 토픽에서 이미 지워졌다. 빈 줄이 없어 앞 문단과 한 문단으로 그려지는 것만 남았다 |

## 5. Non-goals

- 검색·추적의 확률, 대기, 문구, 이벤트
- 엿봐·훔쳐 핸들러와 다른 핸들러 사이의 결합
- 도움말 주제 판정 순서와 자원

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #371, #374. PR #370, #372
- `docs/specs/thief-search-skills.md`, `docs/specs/help-welcome.md`, `docs/specs/info-commands.md`
- 원본 `legacy/muhan/src/command4.c:881-930`(track), `command4.c:118-203`(help)
