# 채팅 텍스트 정규화 보강 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #296

> **Scope**: #237(PR #295)이 남긴 후속을 다룬다. 채팅 금지 문자 집합에 남은 양방향 서식 문자·폭 0 서식 문자·한글 채움 문자를 더하고, 캐릭터 생성 이름과 `chat:said.speakerName`이 같은 금지 문자 규칙을 쓰게 하며, `chat:emote.target`을 정규화하고, 저장된 캐릭터 이름을 새 규칙으로 점검한다. 채널 게이트·외침·귓속말(#37·#62)과 유사 문자(homoglyph) 사칭은 다루지 않는다.

## 1. Overview

### 1.1 Background

#237은 `packages/shared/src/protocol/chatText.ts`에 금지 문자 집합의 단일 출처를 두었다. `normalizeChatText`는 양방향 서식 문자(`U+200E`·`U+200F`·`U+202A–U+202E`·`U+2066–U+2069`)와 줄·문단 구분자(`U+2028`·`U+2029`)를 지우고 `\p{Cc}` 연속 구간을 공백 하나로 접은 뒤 앞뒤 공백을 지운다. 서버 `ws/handlers/chat.ts`가 `chat:message.text`·`chat:emote.emote`에 이를 적용하고, `chat:said.text`는 `containsForbiddenChatChars` refine으로 같은 집합을 계약으로 고정한다(프로토콜 v36). 남은 빈틈은 다음과 같다.

1. `U+061C`(ARABIC LETTER MARK)는 양방향 서식 문자인데 집합에 없다.
2. 폭 0 서식 문자(`U+200B–U+200D`, `U+2060`, `U+FEFF` 등)와 한글 채움 문자(`U+3164`, `U+FFA0`)는 `trim`으로 지워지지 않는다. 이 문자만으로 된 본문은 빈 줄처럼 전달되고, 이름에 쓰면 빈 이름이나 다른 캐릭터와 똑같아 보이는 이름이 된다.
3. 캐릭터 생성 이름(`server/src/ws/fsm/sessionFsm.ts` `createNameSchema` = `trim().min(1).max(CHARACTER_NAME_MAX)`)과 `chat:said.speakerName`(`min(1).max(CHARACTER_NAME_MAX)`)은 길이 상한만 같고 금지 문자 검사가 없다. 제어문자를 담은 이름이 만들어지면 화자 이름 자리에서 사칭이 다시 가능하다.
4. `chat:emote.target`은 길이만 검사하고 서버가 그대로 `chat:said.target`에 옮긴다(`handlers/chat.ts` `toDeliveryContext`).
5. 영속 `name`에 `max(40)`이 걸리면서 상한을 넘는 기존 문서는 읽기에서 거부된다. 저장된 이름이 상한이나 새 금지 문자에 걸리는지 아직 확인하지 않았다.

### 1.2 Purpose

채팅 본문·화자 이름·감정표현 대상에서 보이지 않는 문자로 빈 줄·빈 이름·같아 보이는 이름을 만들 수 없게 하고, 이름 금지 문자 규칙을 생성 경로와 와이어 계약이 한 곳에서 가져다 쓰게 한다.

### 1.3 Coupling Rationale

목표 1–4는 모두 한 금지 문자 집합(`chatText.ts`)을 넓히거나 그 집합을 새 필드에 거는 일이고, 아웃바운드 계약을 좁히므로 함께 `PROTOCOL_VERSION`을 한 번 올린다. 나누면 bump가 여러 번 생기고, 목표 2의 `speakerName` refine은 목표 4의 저장 데이터 점검 결과가 있어야 안전하게 병합할 수 있다.

## 2. Goals

1. **금지 문자 집합 확장**: `chatText.ts`의 제거 대상 집합을 다음 합집합으로 바꾼다. 처리 순서(① 제거 → ② `\p{Cc}` 접기 → ③ trim → 비면 전달하지 않음)와 함수 이름은 그대로다.
   - 양방향 서식 문자 전체: `\p{Bidi_Control}`(`U+061C`·`U+200E`·`U+200F`·`U+202A–U+202E`·`U+2066–U+2069`).
   - 줄·문단 구분자: `U+2028`·`U+2029`.
   - 보이지 않는 문자: `U+00AD`, `U+180E`, `U+200B`, `U+2060–U+2064`, `U+FEFF`, 한글 채움 문자 `U+115F`·`U+1160`·`U+3164`·`U+FFA0`.
   - 본문에서 `U+200C`(ZWNJ)·`U+200D`(ZWJ)는 지우지 않는다(이모지·문자 결합 보존). 대신 ③ trim 뒤 빈 판정에서 `U+200C`·`U+200D`와 공백(`\s`)만 남은 본문은 빈 본문(`''`)으로 보고 전달하지 않는다(`"\u200D \u200D"`처럼 사이에 공백이 낀 경우 포함). 이름 금지 집합(목표 2)에는 두 문자를 넣는다.
2. **이름 금지 문자 규칙 공유**: `chatText.ts`에 `containsForbiddenNameChars(name)`(또는 같은 뜻의 이름)를 두고, 집합은 목표 1의 금지 집합에 `\p{Cc}`와 `U+200C`·`U+200D`를 더한 것이다. 캐릭터 생성 이름 검증(`createNameSchema`)이 이 함수로 refine해 걸리면 지금의 값 검증 실패와 같이 거부한다(`session_state`, 현재 단계 유지). `chat:said.speakerName`도 같은 함수로 refine한다. `createNameSchema`는 `.trim()` 전에 금지 문자를 거부하고, 통과한 입력에만 앞뒤 일반 공백 trim을 적용한다(`String.prototype.trim()`이 `U+FEFF`·`U+2028`·`U+2029`·`\n`을 지워 금지 입력이 조용히 통과하는 일을 막는다).
3. **`chat:emote.target` 정규화**: 서버 채팅 핸들러가 `target`에 `normalizeChatText`를 적용하고, 결과가 비면 `target` 키를 싣지 않고 감정표현을 전달한다. `chat:said.target`에 `containsForbiddenChatChars` refine을 건다.
4. **저장 데이터 점검**: 아직 운영 배포가 없다(실 로그인 #208·빌드·배포 #209가 열려 있음). 그래서 점검 대상은 저장소에 있는 시드·픽스처 이름뿐이고, 운영 DB 조회는 하지 않는다. CI는 MongoDB에 접근하지 않는다. CI에서는 시드 이름 가드 테스트(`server/src/auth/devSeedSessionAuth.test.ts`)가 시드 이름이 이름 금지 문자 규칙을 통과함을 단언한다.
5. **프로토콜**: `PROTOCOL_VERSION`을 36에서 37로 올린다.
6. 기준 문서 `docs/specs/transport-protocol.md`(`chat:said` 본문 정규화·화자 이름 상한 절, bump 이력)와 `docs/specs/persistence.md`(`name` 행)에 바뀐 규칙과 운영 배포 전 재점검 메모를 적는다.

## 3. Architecture

### 3.1 금지 문자 집합의 위치

집합은 지금처럼 `shared/src/protocol/chatText.ts` 한 파일에 둔다. 클래스 문자열은 이스케이프와 유니코드 속성(`\p{Cc}`, `\p{Bidi_Control}`)으로만 써서 ESLint `no-control-regex`에 걸리지 않게 한다. 새 이름 함수는 protocol 배럴로 노출하고, 서버 `sessionFsm`이 `shared`에서 import한다. 영속 스키마(`schema/character.ts`)에는 refine을 더하지 않는다 — `protocol/`과 `schema/`가 서로 import하지 않는 관례를 지키고, 저장 데이터 점검 전에 읽기 거부를 늘리지 않기 위해서다.

### 3.2 처리 방식: 본문은 정규화, 이름은 거부

본문과 `target`은 #237 D1대로 정규화한다(붙여넣기 같은 정상 입력을 버리지 않음). 생성 이름은 정규화하지 않고 거부한다. 이름은 신원이라, 입력과 다른 이름을 조용히 저장하거나 서로 다른 입력이 같은 이름으로 합쳐지면 안 된다. 생성 이름의 앞뒤 공백 trim은 지금 동작 그대로다.

### 3.3 `target` 매핑

`toDeliveryContext`의 감정표현 분기는 `const target = command.target === undefined ? '' : normalizeChatText(command.target)`를 구하고 `target !== ''`일 때만 키를 싣는다(undefined 키 금지 관례 유지). 방 채널 포트 조립(`roomChannelPortAssembly.ts`)은 바꾸지 않는다.

### 3.4 저장 데이터 점검 절차

운영 배포 전이라 영속 데이터는 개발용 시드뿐이다. 시드 이름 가드 테스트가 시드 이름이 상한 40과 이름 금지 문자 규칙을 통과함을 단언하는 것으로 점검을 대신하고, 구현 PR 본문에 그 근거(#208·#209 미완)를 적는다. 운영 배포 전에 기존 이름을 다시 볼 필요는 `persistence.md`의 `name` 행에 한 줄로 남긴다.

### 3.5 테스트 전략

- `chatText.test.ts`: 새 문자 각각에 대해 본문 제거·금지 판정 표 테스트, 이 문자만으로 된 본문이 빈 문자열이 되는 케이스, 기존 fast-check property(정규화 결과에 금지 문자 없음·길이 비증가·멱등)를 새 집합으로 유지. 한글 음절·일반 공백·이모지 단독은 보존됨을 확인한다.
- 교차 테스트: 같은 입력 표(정상 한글 이름, 각 금지 문자를 앞·가운데·뒤에 둔 이름, 채움 문자만 있는 이름, 40·41자)를 생성 이름 검증과 `chat:said` 스키마의 `speakerName`에 넣고 accept/reject가 같음을 단언한다. 입력은 앞뒤 공백이 없는 값으로 둬 trim 차이를 배제한다.
- `handlers/chat.ts` 테스트: `target` 정규화, 정규화 뒤 빈 `target`이면 키 없이 전달.
- `events.chat.test.ts`: `speakerName`·`target`의 금지 문자 refine 거부. `version.ts` 값 37 단언.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 양방향 서식 문자 표기 | 낱개 나열 대신 `\p{Bidi_Control}` | 유니코드가 정의한 양방향 제어 문자 전체(`U+061C` 포함)와 정확히 같고, 빠뜨릴 여지가 없다 |
| D2 폭 0 문자 범위 | `\p{Cf}` 전체가 아니라 목록 지정(§2 목표 1) | `\p{Cf}`에는 아랍 숫자 기호(`U+0600–U+0605`)·태그 문자 등 보이는 텍스트에 쓰이는 문자도 있다. 빈 줄·빈 이름을 만드는 문자만 막는다 |
| D3 ZWJ·ZWNJ | 본문에서는 남기고 빈 판정에서만 보이지 않는 문자로 센다. 이름에서는 금지 | 지우면 이모지·문자 결합이 깨진다. 빈 줄 문제는 빈 판정으로 막히고, 사칭 위험은 이름 쪽 금지로 막힌다 |
| D4 한글 채움 문자 | `U+3164`·`U+FFA0`·`U+115F`·`U+1160`을 본문·이름 모두에서 금지 | 단독으로 보이지 않는다. 포트는 완성형 한글을 쓰므로 옛 한글 조합에 쓰이는 `U+115F`·`U+1160`을 막아도 정상 입력이 깨지지 않는다 |
| D5 이름 처리 | 생성 이름은 거부, 본문·`target`은 정규화 | 이름은 신원이라 조용히 바꾸면 입력과 저장값이 달라지고 서로 다른 입력이 같은 이름이 된다 |
| D6 이름 규칙 위치 | `chatText.ts`에 함수 하나, 생성 검증·`speakerName` refine이 공유 | 금지 문자 단일 출처를 유지하고 교차 테스트로 두 경로의 일치를 강제한다 |
| D7 영속 스키마 | refine 추가 안 함 | `protocol/`·`schema/` 상호 import 금지 관례. 새 이름은 생성 경로가 막고, 기존 이름은 점검(목표 4)이 확인한다 |
| D8 저장 데이터 점검 | 시드 가드 테스트로 대신하고 운영 DB 조회는 하지 않는다 | 운영 배포(#208·#209) 전이라 지킬 실데이터가 없다. CI에 MongoDB 접근을 들이지 않는다 |
| D9 프로토콜 | 36 → 37 | 필드 형태는 그대로지만 `chat:said`의 `text` 금지 집합이 넓어지고 `speakerName`·`target`에 refine이 생겨 아웃바운드 계약이 좁아진다. 구버전 서버 프레임을 신버전 클라가 거부할 수 있다(#237 D6 선례). 인바운드 명령 스키마는 바뀌지 않는다 |

## 5. Non-goals

- 유사 문자(homoglyph)·혼합 문자 체계 사칭, 결합 문자 남용(zalgo), 점자 공백(`U+2800`) 같은 보이는 기호의 빈칸 흉내.
- 이름 안쪽 공백·문자 종류(한글만 허용 등) 제한과 이름 중복 판정 방식 변경.
- 영속 `name` 스키마 refine과 기존 캐릭터 이름 변경 도구.
- `chat:emote.target`의 대상 해석(방 안 캐릭터 지목)과 감정표현 별칭 해석(E7), 부가 `chat:emote.text` 전파.
- 몬스터·아이템·다른 이벤트의 이름 필드.
- 채널 게이트, 외침·전체 채널, 귓속말 UI(#37·#62), 욕설 필터·도배 제한.

## 6. Open Questions

- ~~Q1: 저장 데이터에 금지 이름이 있을 때 처리~~ — 닫음. 운영 배포 전이라 실데이터가 없다(D8).
- Q2: 운영 배포 전에 영속 `name`에도 같은 금지 문자 규칙을 걸지(후속 토픽 후보, `schema/` 쪽 상수 중복 방식 필요).

## 7. Related Documents

- `packages/shared/src/protocol/chatText.ts`·`chatText.test.ts`·`events.ts`·`events.chat.test.ts`·`commands.ts`·`payloads.ts`·`version.ts`
- `packages/shared/src/schema/character.ts`, `packages/server/src/ws/fsm/sessionFsm.ts`, `packages/server/src/ws/handlers/chat.ts`, `packages/server/src/auth/devSeedSessionAuth.test.ts`
- `docs/specs/transport-protocol.md`, `docs/specs/persistence.md`
- #296 · #237 · PR #295 · #37 · #62
