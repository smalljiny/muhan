# Implementation Plan: chat-speaker-spoofing-guard

## Overview
채팅 본문의 제어문자·양방향 서식 문자로 다른 화자의 발화를 흉내 내는 위조를 막는다. shared에 순수 정규화 함수(`normalizeChatText`)와 금지 문자 판정을 두고, 서버 채팅 핸들러가 전달 전에 본문을 한 줄로 정규화한다. 서버 보장이 선 뒤에 `chat:said.text`에 금지 문자 부재 refine을, `chat:said.speakerName`·캐릭터 영속 `name`·생성 이름 검증에 같은 상한 `CHARACTER_NAME_MAX = 40`을 건다. 아웃바운드 계약이 좁아지므로 `PROTOCOL_VERSION`을 34에서 35로 올리고(다른 토픽과의 충돌을 줄이려고 bump만 담은 Story 하나로 분리), 웹 로그는 화자 이름을 본문과 다른 요소로 그린다. 마지막으로 기준 문서 `docs/specs/transport-protocol.md` 채팅 계약 절을 갱신한다.

## Spec Reference
> Based on: `docs/topics/chat-speaker-spoofing-guard/spec.md`

## 설계 메모 (Story 공통)

- **정규화 규칙(순서 고정)**: ① 양방향 서식 문자(`U+200E`·`U+200F`·`U+202A–U+202E`·`U+2066–U+2069`)와 줄·문단 구분자(`U+2028`·`U+2029`)를 지운다 → ② `\p{Cc}` 연속 구간을 공백 하나로 바꾼다(`/\p{Cc}+/gu`, `\r\n` → 공백 1개) → ③ 앞뒤 공백을 지운다. ①을 먼저 해야 `\n\u200E\n` 같은 입력이 공백 하나로 접힌다. `\p{Cc}`는 C0·`U+007F`·C1과 정확히 같고, 리터럴 제어문자 범위를 쓰지 않아 ESLint `no-control-regex`에 걸리지 않는다.
- **배치**: 정규화 함수와 금지 문자 판정(`containsForbiddenChatChars`)은 같은 파일 `packages/shared/src/protocol/chatText.ts`에 둔다. 아웃바운드 refine(`events.ts`)과 서버 핸들러가 같은 문자 집합을 쓰도록 하는 단일 출처다. `protocol/index.ts` 배럴로 노출한다.
- **`CHARACTER_NAME_MAX` 이중 선언**: 와이어 쪽은 `protocol/payloads.ts`(채팅 상한 옆), 영속 쪽은 `schema/character.ts`. 두 배럴이 `shared/src/index.ts`에서 모두 `export *`되므로 **같은 이름을 두 배럴에서 함께 노출하면 TS2308(모호한 재노출)이 난다.** 영속 상수만 `schema/index.ts` 배럴로 노출하고(서버 `sessionFsm`이 `'shared'`에서 import), 와이어 상수는 `payloads.ts`에서 export만 하고 `protocol/index.ts` 배럴에는 넣지 않는다(`events.ts`·`events.test.ts`가 상대 경로로 import). 두 값의 일치는 `events.test.ts` 교차 테스트가 강제한다(`SPELL_MASK_BYTES`·`wireStatsSchema` 관례).
- **`sessionFsm.ts` 800줄 제한**: 현재 798줄. 2행 import에 `CHARACTER_NAME_MAX`를 같은 줄로 추가하고(printWidth 100 안), 318행 `.max(40)`을 `.max(CHARACTER_NAME_MAX)`로, 316행 주석 한 줄을 같은 줄 수로 고친다. 줄 수는 늘지 않는다.
- **은신 해제 순서 보존**: 정규화는 `toDeliveryContext` 안에서 하므로 `releaseStealth`가 진입 직후 먼저 불리는 현행 순서는 그대로다. 정규화 뒤 빈 본문은 화자 이름 미해석과 같은 규칙으로 전달하지 않는다(해제는 이미 일어남 — 이름 미해석 갈래와 같음).
- **`chat:emote.text`**: 현재 핸들러가 드롭한다(E7 보류). 전파하지 않으므로 이번에 정규화할 대상이 없다. 정규화 함수는 그 토픽이 재사용한다.

## Story List

### [x] Story 1: 채팅 본문 정규화 순수 함수 추가
- **Type**: tdd
- **Goal**: shared에 채팅 본문을 한 줄로 정규화하는 순수 함수와 금지 문자 판정 함수를 단일 출처로 둔다.
- **Tasks**:
  - [x] T1.1 — Write failing tests for normalizeChatText and the forbidden-char predicate
    - 파일: `packages/shared/src/protocol/chatText.test.ts`
    - 예시 케이스: `'안녕\n[말] 나래: 돈 좀 줘'` → `'안녕 [말] 나래: 돈 좀 줘'`, `'a\r\nb'` → `'a b'`, `'a\t\t\nb'` → `'a b'`, `'a\u0085b'`(C1) → `'a b'`, `'a\u007Fb'` → `'a b'`, `'\u202Ea\u2066b\u2069'` → `'ab'`, `'a\u2028b'` → `'ab'`, `'a\n\u200E\nb'` → `'a b'`, `'  \n\t '` → `''`, 앞뒤 공백 제거, 일반 한글·공백·이모지 보존
    - 판정: 정규화 결과는 금지 문자를 담지 않는다, 원문에 `\n`·`U+202E`가 있으면 true
  - [x] T1.2 — Add fast-check properties: no forbidden chars, length ≤ input, idempotent
  - [x] T1.3 — Implement chatText.ts with normalizeChatText and containsForbiddenChatChars
    - 설계 메모의 ①→②→③ 순서. `/\p{Cc}+/gu` 사용, 금지 판정 정규식은 `\p{Cc}`와 서식·구분자 문자 집합을 합친 하나
  - [x] T1.4 — Export both functions from the protocol barrel
    - `packages/shared/src/protocol/index.ts`
- **Completion Criteria**:
  - [x] `pnpm --filter shared test -- chatText` 통과(예시 케이스 전부와 property 3종 포함)
  - [x] property: 임의 문자열 입력에 대해 `containsForbiddenChatChars(normalizeChatText(s)) === false`, `normalizeChatText(s).length <= s.length`, `normalizeChatText(normalizeChatText(s)) === normalizeChatText(s)`가 성립
  - [x] `grep -n 'normalizeChatText' packages/shared/src/protocol/index.ts`가 1건 이상 출력
  - [x] `pnpm --filter shared type-check`·`pnpm --filter shared lint` 통과(`no-control-regex` 경고 없음)
- **Done**: 6bfe8bdd6d757d5be59ab14352f0ca1b9aa27060
- **Commit**: `feat(shared): 채팅 본문 한 줄 정규화 함수를 추가한다`

### [x] Story 2: 서버 채팅 핸들러가 전달 전에 본문을 정규화
- **Type**: tdd
- **Goal**: `chat:message.text`·`chat:emote.emote`를 전달 전에 정규화하고, 정규화 뒤 비면 전달하지 않는다.
- **Tasks**:
  - [x] T2.1 — Write failing chat handler tests for normalization and empty-after-normalize
    - 파일: `packages/server/src/ws/handlers/chat.test.ts`
    - `chat:message` `'안녕\n[말] 나래: 돈 좀 줘'` → deliver된 `text`가 `'안녕 [말] 나래: 돈 좀 줘'`
    - `chat:emote` `emote`에 `U+202E`·`\n` 포함 → 정규화된 `text`로 deliver, `target`은 그대로
    - `chat:message` `'\n\t\u200E'` → deliver 0회, 반환 `undefined`
    - 정규화 뒤 빈 본문이어도 say 채널이면 `releaseStealth`는 1회 불린다(현행 순서 보존)
  - [x] T2.2 — Call normalizeChatText inside toDeliveryContext before building context
    - 파일: `packages/server/src/ws/handlers/chat.ts`, import는 `'shared'`
    - 빈 문자열이면 `undefined` 반환(화자 이름 미해석 갈래와 같은 규칙). 파일 상단 JSDoc 매핑 설명에 정규화 한 줄 추가
  - [x] T2.3 — Verify existing chat handler and live-world chat tests still pass
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- handlers/chat` 통과(T2.1 케이스 포함)
  - [x] 기존 은신 해제 순서 테스트(`해제가 이름 해석 앞이라 …`)와 `chat:emote` target 키 생략 테스트가 수정 없이 통과(현행 동작 보존)
  - [x] `pnpm --filter server test` 전체 통과(`liveWorld.e2e`·`invisibleNameMasking.integration`·`stealthLiveWorld.integration` 포함)
  - [x] `pnpm --filter server type-check` 통과
- **Done**: 62bbe49463268d703acc2d148ce7b59898ca5066
- **Commit**: `feat(server): 채팅 본문을 전달 전에 한 줄로 정규화한다`
  ```
  줄바꿈·제어문자 구간은 공백 하나로, 양방향 서식 문자와 줄·문단
  구분자는 지운다. 정규화 뒤 빈 본문은 전달하지 않는다.
  ```

### [x] Story 3: chat:said.text 금지 문자 부재를 아웃바운드 계약으로 단언
- **Type**: tdd
- **Goal**: `chat:said.text`가 제어문자·양방향 서식 문자·줄·문단 구분자를 담으면 스키마가 거부한다(서버 정규화는 Story 2에서 이미 보장).
- **Tasks**:
  - [x] T3.1 — Write failing chat:said tests rejecting forbidden chars in text
    - 파일: `packages/shared/src/protocol/events.chat.test.ts`(기존 `events.test.ts` chat:said 케이스는 손대지 않는 관례)
    - 거부: `text`에 `\n`·`\r`·`\t`·`\u0000`·`\u007F`·`\u0085`·`\u200E`·`\u202E`·`\u2066`·`\u2028`·`\u2029` 각각(it.each 표)
    - 허용: `'안녕 [말] 나래: 돈 좀 줘'`(본문 흉내는 계약 위반 아님), null 화자 쌍 + 정상 본문
  - [x] T3.2 — Add a refine on chat:said text using containsForbiddenChatChars
    - 파일: `packages/shared/src/protocol/events.ts` — `text` 필드에 필드 단위 `.refine`, 기존 화자 null 쌍 refine은 그대로. 주석에 서버 정규화가 보장한다는 근거 한 줄
  - [x] T3.3 — Run client strict-parse tests to confirm normal chat frames still pass
- **Completion Criteria**:
  - [x] `pnpm --filter shared test -- events` 통과(T3.1 거부 11종·허용 케이스 포함)
  - [x] 기존 `events.test.ts`·`events.chat.test.ts`의 chat:said 케이스가 수정 없이 통과(현행 계약 보존)
  - [x] `pnpm --filter client test` 통과(`wsClient.test.ts` chat:said 프레임 포함 — 정상 프레임이 strict 파싱에서 버려지지 않음)
  - [x] `pnpm --filter server test` 통과
- **Done**: 1174752312917b5d60ff73b5dc99c519283eb86f
- **Commit**: `feat(shared): chat:said 본문의 제어·서식 문자를 계약으로 거부한다`

### [x] Story 4: 캐릭터 이름 상한 CHARACTER_NAME_MAX 단일화
- **Type**: tdd
- **Goal**: 생성 이름 검증·캐릭터 영속 `name`·`chat:said.speakerName`이 같은 상한 40을 쓰고, 기존 시드·테스트 이름이 상한 안임을 가드 테스트로 단언한다.
- **Tasks**:
  - [x] T4.1 — Write failing cross test: wire and persisted name max agree in events.test.ts
    - 파일: `packages/shared/src/protocol/events.test.ts` — 와이어 상수(`./payloads.js`)와 영속 상수(`../schema/character.js`) 값 일치, 그리고 `'가'.repeat(n)`(n = 1, 40, 41)을 `chat:said.speakerName`과 `characterSchema.shape.name`에 통과시켜 accept/reject 일치(spells 드리프트 차단 관용구)
    - 40자 `speakerName` 허용, 41자 거부, `null` 쌍은 그대로 허용
  - [x] T4.2 — Write failing tests: characterSchema name rejects 41 chars, accepts 40
    - 파일: `packages/shared/src/schema/character.test.ts`(없으면 생성 — 먼저 Glob으로 확인)
  - [x] T4.3 — Add CHARACTER_NAME_MAX to payloads.ts and apply max to chat:said speakerName
    - `packages/shared/src/protocol/payloads.ts`에 export, `protocol/index.ts` 배럴에는 넣지 않는다(설계 메모 TS2308 참조)
    - `events.ts` `speakerName: z.string().min(1).max(CHARACTER_NAME_MAX).nullable()`
  - [x] T4.4 — Add CHARACTER_NAME_MAX to character.ts, apply to name, export via schema barrel
    - `packages/shared/src/schema/character.ts`, `packages/shared/src/schema/index.ts`
  - [x] T4.5 — Replace createNameSchema max(40) with CHARACTER_NAME_MAX without adding lines
    - `packages/server/src/ws/fsm/sessionFsm.ts`: 2행 import에 추가, 318행 상수 참조, 316행 주석을 같은 줄 수로 수정. 다른 줄은 건드리지 않는다
  - [x] T4.6 — Add guard tests: creation cap and seed character names within the max
    - `packages/server/src/ws/fsm/sessionFsm.test.ts`: `decideCreateInput` name 단계에서 40자 advance, 41자 reject, 앞뒤 공백 포함 40자는 trim 뒤 advance
    - `packages/server/src/auth/devSeedSessionAuth.test.ts`: `DEV_SEED_CHARACTER.name.length <= CHARACTER_NAME_MAX`, 그리고 `characterSchema.shape.name`이 통과
    - `seedSessionAuth.testutil.ts`(`무한전사`)·`world/characterFixtures.testutil.ts`(`테스토스`) 시드 이름도 같은 가드 테스트에서 단언
- **Completion Criteria**:
  - [x] `pnpm --filter shared test` 통과(교차 테스트 포함 — 와이어·영속 상한 값과 accept/reject 일치)
  - [x] `pnpm --filter server test` 전체 통과(기존 캐릭터 픽스처가 영속 스키마 상한에 걸리지 않음 + T4.6 가드)
  - [x] `wc -l packages/server/src/ws/fsm/sessionFsm.ts`가 798 이하
  - [x] `grep -n 'max(40)' packages/server/src/ws/fsm/sessionFsm.ts`가 exit 1, 출력 없음
  - [x] `grep -n 'CHARACTER_NAME_MAX' packages/shared/src/protocol/index.ts`가 exit 1, 출력 없음(배럴 충돌 회피 보존)
  - [x] `pnpm type-check` 통과(TS2308 없음)
  - [x] `characterSummarySchema.name` 등 범위 밖 이름 필드는 변경 없음(`git diff --stat`에 `protocol/session.ts` 없음)
- **Done**: 662682e2b639a824ca5cb07ac399473d4dc96a7a
- **Commit**: `feat(shared): 캐릭터 이름 상한 CHARACTER_NAME_MAX를 와이어·영속에 건다`
  ```
  생성 이름 검증, 캐릭터 영속 name, chat:said.speakerName이 같은
  상한 40을 쓴다. 와이어·영속 상수는 모듈 분리를 유지하고 교차
  테스트로 일치를 강제한다.
  ```

### [x] Story 5: PROTOCOL_VERSION을 35로 올림
- **Type**: tdd
- **Goal**: `chat:said` 아웃바운드 계약 강화(본문 refine·화자 이름 상한)를 반영해 프로토콜 버전을 34에서 35로 올린다. 다른 토픽의 bump와 병합으로 풀기 쉽도록 bump만 담는다.
- **Tasks**:
  - [x] T5.1 — Update version tests to expect 35 and confirm they fail
    - `packages/shared/src/protocol/version.test.ts`, `packages/shared/src/protocol/index.test.ts`의 `toBe(34)`
  - [x] T5.2 — Bump PROTOCOL_VERSION to 35 in version.ts
  - [x] T5.3 — Update version lines in transport-protocol.md
    - 31행 `PROTOCOL_VERSION = 34` → 35, "직전 bump" 문단을 33→34에서 34→35(#237 `chat:said` 본문 금지 문자 refine·`speakerName` 상한 40)로 바꾸고 기존 33→34 문단은 "그 전 bump"로 내린다
    - 제약사항 절의 "현재 `34`" → `35`, 변경 이력 목록 끝에 `34→35: #237 chat:said 본문 금지 문자 refine, speakerName 상한` 추가
- **Completion Criteria**:
  - [x] `grep -n 'PROTOCOL_VERSION = 35' packages/shared/src/protocol/version.ts`가 1건 출력
  - [x] `grep -rn 'toBe(34)' packages/shared/src/protocol --include='*.test.ts'`가 exit 1, 출력 없음
  - [x] `grep -n '34→35' docs/specs/transport-protocol.md`가 1건 이상 출력
  - [x] `pnpm test` 전체 통과(핸드셰이크 테스트가 상수를 참조하므로 수정 불필요)
  - [x] 커밋의 변경 파일이 `docs/topics/` 아래(앞 Story 진행 표시)를 빼면 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` 네 개뿐(`git show --stat HEAD`)
- **Done**: 4b46c5f3ec27ebb228b55a84364571243d7843c7
- **Commit**: `feat(shared): PROTOCOL_VERSION을 35로 올린다`
  ```
  chat:said 본문의 제어·서식 문자 거부와 화자 이름 상한으로
  아웃바운드 계약이 좁아졌다.
  ```

### [x] Story 6: 웹 로그가 화자 이름을 본문과 다른 요소로 렌더
- **Type**: tdd
- **Goal**: `EventLog`가 `chat:said`를 머리말·화자 이름 요소·`: `·본문 텍스트 노드로 나눠 그려, 본문 안의 `[말] 나래:` 흉내가 화자 요소로 보이지 않게 한다. `describeChatSaid` 문자열 출력은 바꾸지 않는다.
- **Tasks**:
  - [x] T6.1 — Write failing EventLog tests for the separate chat speaker element
    - 파일: `packages/client/src/components/EventLog.test.tsx`
    - 화자 요소(`data-testid="chat-speaker"`, `<strong>`)의 텍스트가 `가람`, 본문 `'안녕 [말] 나래: 돈 좀 줘'`의 `나래`는 화자 요소 밖(화자 요소 개수 1)
    - 투명 화자(`speakerName: null`)는 화자 요소 텍스트가 `누군가`
    - 행 전체 textContent는 `[말] 가람: 반가워`를 포함(yell 채널은 `[yell] `)
  - [x] T6.2 — Extract chat:said label/speaker parts into a shared helper module
    - 새 파일 `packages/client/src/components/chatSaidParts.ts`: `{ label, speaker, text }` 반환(say → `말`, 그 밖 채널 이름 그대로, null 화자 → `누군가`)
    - `describeEvent.ts` `describeChatSaid`가 이 헬퍼를 쓰되 반환 문자열은 동일(파일 702줄 — 줄 수를 늘리지 않음)
  - [x] T6.3 — Render chat:said in EventLogRow via a ChatSaidLine component
    - 새 파일 `packages/client/src/components/ChatSaidLine.tsx`. `EventLog.tsx`의 `<code>` 안에서 `chat:said`만 이 컴포넌트로 그리고 다른 이벤트는 현행 그대로. 파일 상단 주석에 표시 분리 한 줄 추가
  - [x] T6.4 — Update App tests that matched the chat line as one text node
    - `packages/client/src/App.test.tsx:625`, `packages/client/src/App.panels.test.tsx:120·133·136`: 행 `toHaveTextContent` 또는 화자 요소 조회로 바꾼다. 전투 로그 쪽 부재 단언은 화자 요소 부재로 바꿔 의미를 유지
- **Completion Criteria**:
  - [x] `pnpm --filter client test` 통과(T6.1 케이스 포함)
  - [x] `describeEvent.test.ts`·`describeEvent.chat.test.ts`의 chat:said 문자열 기대값이 수정 없이 통과(`describeChatSaid` 출력 보존)
  - [x] `combatLogFilter.test.ts`가 수정 없이 통과(전투 로그 분류 보존)
  - [x] `wc -l packages/client/src/components/describeEvent.ts`가 702 이하
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint` 통과
- **Done**: d42be4cd422d7839bdcd8ff9b9ebca8c40eba4e9
- **Commit**: `feat(client): 채팅 로그의 화자 이름을 본문과 다른 요소로 그린다`

### [ ] Story 7: 기준 문서 채팅 계약 절 갱신
- **Type**: config
- **Goal**: `docs/specs/transport-protocol.md` 채팅 계약 절에 본문 정규화 규칙, 아웃바운드 refine, 표시 분리, 화자 이름 상한을 적는다.
- **Tasks**:
  - [ ] T7.1 — Document normalization rules and outbound refine in the chat:said section
    - 244~245행 부근 `chat:said` 항목: 정규화 순서(서식·구분자 제거 → `Cc` 연속 구간 공백 1개 → trim → 비면 미전달), 서버 핸들러가 신뢰 경계, `text` refine이 같은 문자 집합(`protocol/chatText.ts`)으로 거부
  - [ ] T7.2 — Document speakerName max and the CHARACTER_NAME_MAX dual constants
    - 와이어(`payloads.ts`, 배럴 미노출)·영속(`schema/character.ts`) 분리와 `events.test.ts` 교차 테스트, 생성 검증이 같은 상수를 씀
  - [ ] T7.3 — Document web log speaker element separation and handler description
    - 481행 `handlers/chat.ts` 설명에 정규화 한 줄 추가, 웹 로그의 화자 요소 분리(`describeChatSaid` 문자열은 불변)
- **Completion Criteria**:
  - [ ] `grep -n 'normalizeChatText' docs/specs/transport-protocol.md`가 1건 이상 출력
  - [ ] `grep -n 'CHARACTER_NAME_MAX' docs/specs/transport-protocol.md`가 1건 이상 출력
  - [ ] `grep -nE 'U\+2028|U\+202E|U\+2066' docs/specs/transport-protocol.md`가 1건 이상 출력
  - [ ] 문서 서술이 구현과 일치(정규화 순서·상한 40·배럴 노출 범위)
- **Commit**: `docs(specs): 채팅 본문 정규화와 화자 이름 상한을 기준 문서에 적는다`

## 의존 관계와 순서 근거

- Story 1 → 2: 핸들러가 정규화 함수를 쓴다.
- Story 2 → 3: 클라이언트 strict 파싱은 스키마 위반 프레임을 버리므로, 서버가 정규화를 먼저 보장한 뒤 refine을 건다. 순서를 바꾸면 Story 3 시점에 제어문자 본문 프레임이 클라에서 버려진다.
- Story 4: 화자 이름은 생성 경로(이미 40자 캡)에서만 정해지므로 서버 보장이 이미 있다. 와이어·영속·생성 상한을 한 커밋에서 맞춘다.
- Story 3·4 → 5: 계약 강화가 모두 들어간 뒤 bump만 따로 커밋한다. 다른 토픽(#202)이 먼저 병합되면 이 커밋의 `version.ts`·테스트 2개·문서 버전 줄만 병합으로 풀면 된다.
- Story 6은 Story 1~5와 코드 의존이 없다(클라 렌더만). Story 7은 모든 구현 뒤에 쓴다.

## 위험과 대응

- **배럴 이름 충돌(TS2308)**: `CHARACTER_NAME_MAX`를 두 배럴에서 노출하면 `shared/src/index.ts`의 `export *`가 충돌한다 → 와이어 상수는 배럴 미노출(Story 4 완료 기준으로 고정).
- **`sessionFsm.ts` 800줄 제한**: 줄을 늘리지 않는 편집만 허용, `wc -l` 완료 기준으로 확인.
- **영속 스키마 `max` 추가로 기존 문서 읽기 거부**: 생성 경로가 이미 40자 캡이고 이름 변경 경로가 없다. 가드 테스트와 서버 전체 테스트로 픽스처·시드를 확인한다.
- **App 테스트의 `getByText` 전체 문자열 매칭 깨짐**: Story 6 T6.4에서 행 textContent 단언으로 바꾼다.
- **버전 bump 충돌**: Story 5를 bump 전용으로 분리해 병합 해결 범위를 네 파일로 한정한다.
