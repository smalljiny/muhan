# 채팅 화자 사칭 방지와 화자 이름 상한 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: @mario
**Issue**: #237

> **Scope**: 채팅 본문의 제어문자로 다른 화자의 발화를 흉내 내지 못하게 서버 인바운드에서 본문을 한 줄로 정규화하고, 웹 로그가 화자 이름을 본문과 다른 요소로 그리게 하며, `chat:said.speakerName`에 캐릭터 이름 상한을 건다. 채널 게이트·외침·전체 채널(#37)과 귓속말 UI(#62)는 다루지 않는다.

## 1. Overview

### 1.1 Background

#236(#194)에서 `chat:said`에 서버가 해석한 화자 이름 `speakerName`을 싣고, 웹 로그가 방 채팅을 `[말] 이름: 내용` 한 줄로 쓰게 했다(`client/src/components/describeEvent.ts` `describeChatSaid`). 그 리뷰에서 두 가지 위조 위험이 지적됐다.

1. 인바운드 `chat:message.text`·`chat:emote.emote`·`chat:emote.text`는 길이만 검사한다(`shared/src/protocol/commands.ts`, `CHAT_TEXT_MAX` 512, `CHAT_EMOTE_MAX` 64). 줄바꿈·제어문자가 그대로 방 전체에 전파된다. `안녕\n[말] 나래: 돈 좀 줘`나 본문 앞의 `[말] 나래:` 흉내로 다른 화자가 말한 줄처럼 보이게 할 수 있다. React 텍스트 노드로만 렌더되어 XSS는 아니다.
2. `chat:said.speakerName`은 `z.string().min(1).nullable()`뿐이고, 캐릭터 영속 스키마 `name`도 `min(1)`뿐이다. 캐릭터 생성 대화(`ws/fsm/sessionFsm.ts` `createNameSchema`)는 앞뒤 공백을 지운 뒤 40자 상한을 두지만, 와이어 계약에는 상한이 없다.

원본은 텔넷 한 줄 입력이 곧 명령 하나라 본문에 줄바꿈이 들어올 수 없었다. 원본 이름 상한은 12바이트(EUC-KR, 한글 6자)이고, 포트는 원본 creature name 필드(80바이트)를 근거로 40자를 쓴다.

### 1.2 Purpose

다중 사용자 로그에서 화자를 사칭할 수 없게 하고, 화자 이름이 와이어 계약상 상한을 갖게 한다.

## 2. Goals

1. **본문 정규화 (서버 인바운드)**: 채팅 핸들러가 전달 전에 본문(`chat:message.text`, `chat:emote.emote`, 이후 포트가 전파하는 경우의 `chat:emote.text`)을 정규화한다.
   - 유니코드 제어문자(일반 범주 `Cc`: C0 `U+0000–U+001F`, `U+007F`, C1 `U+0080–U+009F`, 줄바꿈·탭 포함)가 연속된 구간을 공백 하나로 바꾼다(`\r\n` → 공백 1개).
   - 양방향 서식 문자(`U+200E`·`U+200F`·`U+202A–U+202E`·`U+2066–U+2069`)와 줄·문단 구분자(`U+2028`·`U+2029`)를 지운다.
   - 정규화 뒤 앞뒤 공백을 지우고, 비면 전달하지 않는다(응답 이벤트 없음 — 화자 이름 미해석과 같은 규칙).
2. **아웃바운드 계약**: `chat:said.text`가 위 문자를 담지 않음을 스키마 refine으로 단언한다. 서버가 정규화를 보장하므로 정상 프레임은 통과하고, 위반은 서버 버그로 드러난다.
3. **표시 분리 (클라이언트)**: 웹 로그가 `chat:said`의 화자 이름을 본문과 다른 요소(굵은 글씨 등 구분되는 스타일)로 그린다. 본문 안의 `[말] 나래:` 흉내는 일반 본문 스타일로만 보인다. 문자열 요약(`describeChatSaid`)은 그대로 두어 다른 소비자(테스트·로그 필터)에 영향을 주지 않는다.
4. **이름 상한**: shared에 `CHARACTER_NAME_MAX = 40`을 두고 캐릭터 생성 이름 검증, 캐릭터 영속 스키마 `name`, `chat:said.speakerName`이 같은 값을 쓴다. 기존 시드·테스트 캐릭터 이름이 모두 상한 안에 듦을 가드 테스트로 단언한다.
5. **프로토콜**: `PROTOCOL_VERSION`을 34에서 35로 올린다(아웃바운드 계약 강화).
6. 기준 문서 `docs/specs/transport-protocol.md` 채팅 계약 절에 정규화 규칙·표시 분리·이름 상한을 적는다.

## 3. Architecture

### 3.1 정규화 위치

정규화는 순수 함수(예: `shared`의 `normalizeChatText`)로 두고 서버 채팅 핸들러(`ws/handlers/chat.ts` `toDeliveryContext`)가 부른다. 인바운드 스키마에서 거부하지 않는 이유: 붙여넣기로 줄바꿈이 섞인 정상 발화를 통째로 버리지 않고, 원본의 한 줄 입력 의미(줄바꿈이 발화를 가르지 않음)에 맞춘다. 정규화 뒤 길이는 원문보다 길어지지 않으므로 기존 상한이 유지된다.

### 3.2 표시

`EventLog`가 `chat:said`를 받으면 `[<채널>] ` 머리말, 화자 이름 요소, `: `, 본문 텍스트 노드를 따로 렌더한다. 화자 이름 요소에는 구분되는 스타일과 테스트용 식별자를 둔다. 투명 화자(`speakerName === null`)는 지금처럼 `누군가`를 같은 화자 요소로 그린다.

### 3.3 이름 상한

`CHARACTER_NAME_MAX`는 기존 관례(`SPELL_MASK_BYTES`·`wireStatsSchema`)대로 `protocol/`과 `schema/`가 서로 import하지 않게 둔다. 와이어 쪽 상수는 `shared/src/protocol/payloads.ts`(채팅 상한 상수 옆)에, 영속 쪽은 캐릭터 스키마 옆에 두고 `events.test.ts` 교차 테스트로 두 값이 같음을 강제한다. 영속 스키마에 `max`를 더하면 기존 문서 읽기가 상한을 넘는 이름을 거부하게 되므로, 가드 테스트로 생성 경로(40자 캡)와 dev 시드 이름이 상한 안임을 단언한다. 생성 경로 밖에서 이름이 바뀌는 경로는 없다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 정규화 vs 거부 | 서버 인바운드에서 정규화(공백 치환·서식 문자 제거) | 원본은 한 줄 입력이라 줄바꿈이 발화를 가르지 않았다. 거부는 붙여넣기 같은 정상 입력을 통째로 버린다 |
| D2 정규화 위치 | 서버 핸들러(신뢰 경계) + 아웃바운드 refine | 클라이언트만 막으면 다른 클라이언트·수정된 클라이언트가 그대로 보낸다. 아웃바운드 refine은 서버 보장을 계약으로 고정한다 |
| D3 표시 분리 | 화자 이름을 별도 요소로 렌더 | 정규화만으로는 본문 앞 `[말] 나래:` 흉내를 막지 못한다. 시각 구분이 남은 사칭 수단을 줄인다 |
| D4 이름 상한 값 | 40자(생성 경로 현행값) | 원본 12바이트로 줄이면 기존 캐릭터를 깨뜨릴 수 있다. 와이어 상한은 이미 강제되는 값과 같아야 strict 파싱이 정상 프레임을 버리지 않는다 |
| D5 상한 적용 범위 | 캐릭터 이름(생성·영속·`chat:said.speakerName`)만 | 몬스터·아이템 이름 필드는 데이터 출처가 달라(80바이트 원본 필드) 이번 위협과 무관하다 |
| D6 프로토콜 | 34 → 35 | `chat:said`의 아웃바운드 계약이 좁아진다 |

## 5. Non-goals

- 채널 게이트, 외침·전체 채널, 귓속말 UI(#37·#62). 같은 정규화 함수를 그 토픽들이 재사용한다.
- 감정표현 별칭 해석(E7).
- 욕설 필터·도배 제한.
- 몬스터·아이템·다른 이벤트의 이름 필드 상한.
- 캐릭터 생성 이름의 제어문자·양방향 서식 문자 필터링과 `chat:emote.target` 정규화(후속 보강 후보).

## 6. Open Questions

없음.

## 7. Related Documents

- `packages/server/src/ws/handlers/chat.ts`, `packages/shared/src/protocol/commands.ts`·`events.ts`·`payloads.ts`·`version.ts`, `packages/shared/src/schema/character.ts`, `packages/server/src/ws/fsm/sessionFsm.ts`
- `packages/client/src/components/describeEvent.ts`·`EventLog.tsx`
- `docs/specs/transport-protocol.md`
- #236 · #194 · #37 · #62
