# Implementation Plan: chat-text-normalization-hardening

## Overview
#237이 `packages/shared/src/protocol/chatText.ts`에 둔 채팅 금지 문자 집합을 `\p{Bidi_Control}`·보이지 않는 문자(폭 0 서식 문자·한글 채움 문자)까지 넓히고, ZWNJ·ZWJ와 공백만 남은 본문을 빈 본문으로 본다. 같은 파일에 이름 금지 문자 함수 `containsForbiddenNameChars`를 두어 캐릭터 생성 이름 검증(`sessionFsm` `createNameSchema`)과 `chat:said.speakerName` refine이 함께 쓰게 하고, 시드 이름 가드 테스트로 저장 데이터 점검을 대신한다. 서버 채팅 핸들러는 `chat:emote.target`을 정규화하고 `chat:said.target`에 금지 문자 refine을 건다. 아웃바운드 계약이 좁아지므로 `PROTOCOL_VERSION`을 한 번 올리고, 기준 문서(`transport-protocol.md`·`persistence.md`)에 바뀐 규칙을 적는다. Story 순서는 금지 집합(공유 출처) → 이름 규칙 → `target` → 버전 → 문서이며, 각 Story는 커밋 하나로 끝나고 혼자 검증할 수 있다.

## Spec Reference
> Based on: `docs/topics/chat-text-normalization-hardening/spec.md`

## Story List

### [x] Story 1: 채팅 금지 문자 집합을 넓히고 이름 금지 문자 함수를 둔다
- **Type**: tdd
- **Goal**: `chatText.ts` 한 파일에서 본문 금지 집합을 스펙 목표 1의 합집합으로 바꾸고, ZWNJ·ZWJ·공백만 남은 본문을 빈 본문으로 보며, 이름 금지 문자 함수를 protocol 배럴로 노출한다.
- **Tasks**:
  - [x] T1.1 — Add failing table tests for new forbidden chars in chatText.test.ts
    - `normalizeChatText` 제거 표: `U+061C`, `U+00AD`, `U+180E`, `U+200B`, `U+2060`, `U+2061`, `U+2062`, `U+2063`, `U+2064`, `U+FEFF`, `U+115F`, `U+1160`, `U+3164`, `U+FFA0` 각각을 `a<ch>b` 사이에 두면 `ab`가 된다.
    - 위 문자만으로 된 본문(예: `'\u3164'`, `'\u200B\uFEFF'`, `'\uFFA0 \u3164'`)은 `''`가 된다.
    - ZWNJ·ZWJ: `'\u200D'`, `'\u200C'`, `'\u200D \u200D'`, `' \u200C\t\u200D '`는 `''`가 되고, `'👨\u200D👩'`·`'a\u200Cb'`는 그대로 남는다.
    - 보존: 한글 음절·일반 공백·이모지 단독(`'😀'`)은 그대로다.
    - `containsForbiddenChatChars` true 표에 새 문자 전부, false 표에 `U+200C`·`U+200D`(본문 집합 밖), `U+0600`(D2: `\p{Cf}` 전체를 막지 않음)을 둔다.
  - [x] T1.2 — Add failing tests for containsForbiddenNameChars
    - true: 본문 금지 문자 전부, `\p{Cc}`(`\n`·`U+0000`·`U+0085`), `U+200C`, `U+200D`를 앞·가운데·뒤에 둔 이름.
    - false: `'가람'`, `'무한전사'`, 안쪽 일반 공백이 있는 `'가 람'`, 빈 문자열.
  - [x] T1.3 — Extend the forbidden class and add the empty-body rule in chatText.ts
    - 클래스 문자열은 이스케이프와 `\p{Bidi_Control}`·`\p{Cc}`로만 쓴다(ESLint `no-control-regex` 회피). 양방향 서식 문자 낱개 나열은 `\p{Bidi_Control}`로 바꾼다(D1).
    - 처리 순서 ① 제거 → ② `\p{Cc}` 연속 구간 공백 하나 → ③ trim은 그대로 두고, ③ 결과가 `^[\s\u200C\u200D]*$`에 맞으면 `''`를 돌려준다.
    - 함수 이름 `normalizeChatText`·`containsForbiddenChatChars`는 바꾸지 않는다. 파일 머리 주석의 집합 설명을 새 집합으로 고친다.
  - [x] T1.4 — Add containsForbiddenNameChars and export it from the protocol barrel
    - 집합 = 본문 금지 집합 + `\p{Cc}` + `U+200C`·`U+200D`.
    - `packages/shared/src/protocol/index.ts`의 `chatText.js` re-export 줄에 추가한다.
  - [x] T1.5 — Extend fast-check generators with the new chars and keep the three properties
    - `forbiddenChar`에 새 문자와 `U+200C`·`U+200D`를 더한다. property 세 개(정규화 결과에 금지 문자 없음·길이 비증가·멱등)는 그대로 통과해야 한다.
  - [x] T1.6 — Add chat:said.text rejection cases for new chars in events.chat.test.ts
    - `chat:said.text` refine은 `containsForbiddenChatChars`를 그대로 쓰므로 집합 확장이 계약에 바로 반영된다. `U+061C`·`U+200B`·`U+FEFF`·`U+3164`·`U+FFA0`이 든 `text`가 `text` 경로 이슈로 거부되고, `U+200D`가 든 본문은 통과함을 단언한다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/chatText.test.ts src/protocol/events.chat.test.ts`가 통과한다(T1.1·T1.2·T1.5·T1.6 케이스 포함).
  - [x] fast-check property 세 개(금지 문자 없음·길이 비증가·멱등)가 새 생성기로 통과한다.
  - [x] 한글 음절·일반 공백·이모지 단독·ZWJ 결합 이모지 보존 케이스가 통과한다.
  - [x] `grep -n 'containsForbiddenNameChars' packages/shared/src/protocol/index.ts`가 한 줄 이상 출력하고 exit 0이다.
  - [x] `pnpm --filter shared lint`와 `pnpm --filter shared type-check`가 통과한다(`no-control-regex` 위반 없음).
  - [x] `git diff --name-only -- legacy/muhan data/world packages/port`의 출력이 비어 있다.
- **Done**: a9e1a59a6cd09b1f6d31fb27b5c594ea5abc5e9f
- **Commit**: `feat(shared): 채팅 금지 문자 집합을 보이지 않는 문자까지 넓힌다`
  ```
  양방향 서식 문자를 \p{Bidi_Control}로 바꾸고 폭 0 서식 문자·한글 채움 문자를 더한다.
  ZWNJ·ZWJ와 공백만 남은 본문은 빈 본문으로 본다.
  이름 금지 문자 함수 containsForbiddenNameChars를 추가한다.
  ```

### [x] Story 2: 생성 이름과 chat:said.speakerName이 같은 이름 금지 문자 규칙을 쓴다
- **Type**: tdd
- **Goal**: `createNameSchema`와 `chat:said.speakerName`이 `containsForbiddenNameChars`로 refine하고, 교차 테스트와 시드 이름 가드 테스트로 두 경로의 일치와 시드 이름 통과를 강제한다.
- **Tasks**:
  - [x] T2.1 — Add failing createNameSchema rejection tests in sessionFsm.test.ts
    - `decideCreateInput`의 name 단계에 금지 문자 이름을 주면 `{ kind: 'reject', code: 'session_state' }`이다.
    - trim이 지우는 금지 문자: `'\uFEFF가람'`, `'가람\uFEFF'`, `'가람\n'`, `'\u2028가람'`도 거부된다(trim 전에 거부).
    - 채움 문자만 있는 이름(`'\u3164'`, `'\u3164\u3164'`)은 거부된다.
    - 기존 케이스(40자 advance·41자 reject·앞뒤 공백 40자 advance·공백만 reject)는 그대로 통과해야 한다.
  - [x] T2.2 — Refine createNameSchema with containsForbiddenNameChars before trim
    - `packages/server/src/ws/fsm/sessionFsm.ts`에서 `shared`의 `containsForbiddenNameChars`를 import하고, refine을 `.trim()` 앞에 둔다. 통과한 입력에만 앞뒤 일반 공백 trim → `min(1)` → `max(CHARACTER_NAME_MAX)`가 적용된다(Zod 체크가 체인 순서대로 실행되는지는 T2.1의 `U+FEFF`·`\n` 케이스로 확인한다).
    - 실패 응답은 지금 값 검증 실패와 같다(`session_state`, 현재 단계 유지). `createDtoSchema.name`도 같은 스키마를 쓰므로 함께 바뀐다.
    - 스키마 위 주석에 금지 문자 거부와 trim 전 순서의 이유를 적는다.
  - [x] T2.3 — Add speakerName refine with containsForbiddenNameChars in events.ts
    - `chat:said.speakerName`을 `z.string().min(1).max(CHARACTER_NAME_MAX).refine(...).nullable()` 형태로 바꾼다(null 쌍 refine 유지).
    - `events.chat.test.ts`에 금지 문자(`\n`·`U+202E`·`U+200B`·`U+200D`·`U+3164`)가 든 `speakerName`이 `speakerName` 경로 이슈로 거부되는 케이스를 더한다.
  - [x] T2.4 — Add cross test that creation and speakerName give the same verdict
    - 새 파일 `packages/server/src/ws/fsm/createNameRule.cross.test.ts`.
    - 입력 표: 정상 한글 이름, 각 금지 문자(본문 집합 전부 + `\p{Cc}` 대표 + `U+200C`·`U+200D`)를 앞·가운데·뒤에 둔 이름, 채움 문자만 있는 이름, 40자·41자 이름. 모든 입력은 앞뒤 일반 공백이 없는 값이다(trim 차이 배제).
    - 각 입력에 대해 `decideCreateInput` name 단계의 advance 여부와 `serverEventSchema.safeParse`(`chat:said`, `speakerName` = 입력)의 success가 같음을 단언한다.
  - [x] T2.5 — Assert seed names pass the name forbidden-char rule in devSeedSessionAuth.test.ts
    - 기존 `시드 캐릭터 이름 상한 가드` describe의 두 케이스에 `containsForbiddenNameChars(name)`이 false임을 더한다(`DEV_SEED_CHARACTER.name`, `무한전사`, `테스토스`).
    - describe 주석에 운영 배포 전이라 시드 가드가 저장 데이터 점검을 대신한다는 근거(#208·#209 미완)를 한 줄 적는다.
- **Completion Criteria**:
  - [x] T2.1의 거부 케이스(trim이 지우는 `U+FEFF`·`\n`·`U+2028` 포함)가 `pnpm --filter server exec vitest run src/ws/fsm/sessionFsm.test.ts`에서 통과한다.
  - [x] 기존 동작 보존: 40자 이름은 advance, 41자는 reject, 앞뒤 일반 공백이 있는 40자 이름은 trim 뒤 advance, 공백만 있는 이름은 reject하는 기존 케이스가 같은 실행에서 통과한다.
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.chat.test.ts`가 통과한다(`speakerName` 금지 문자 거부, null 쌍 허용·한쪽 null 거부 회귀 포함).
  - [x] `pnpm --filter server exec vitest run src/ws/fsm/createNameRule.cross.test.ts`가 통과하고, 표의 모든 입력에서 두 판정이 같음을 단언한다.
  - [x] `pnpm --filter server exec vitest run src/auth/devSeedSessionAuth.test.ts`가 통과하고, 시드 이름 세 개의 상한 40·영속 스키마·이름 금지 문자 규칙 통과를 단언한다.
  - [x] 영속 스키마는 바뀌지 않는다: `git diff --name-only -- packages/shared/src/schema/character.ts`의 출력이 비어 있다.
  - [x] `pnpm type-check`와 `pnpm lint`가 통과한다.
  - [x] `git diff --name-only -- legacy/muhan data/world packages/port`의 출력이 비어 있다.
- **Done**: ab4b2c97a20f478f9006b8349008a0b763d4f47d
- **Commit**: `feat(server): 생성 이름과 화자 이름에 금지 문자 규칙을 함께 건다`
  ```
  createNameSchema가 trim 전에 금지 문자 이름을 거부하고, chat:said.speakerName도
  같은 함수로 refine한다. 두 경로의 판정 일치와 시드 이름 통과를 테스트로 고정한다.
  ```

### [x] Story 3: chat:emote.target을 정규화하고 chat:said.target에 금지 문자 refine을 건다
- **Type**: tdd
- **Goal**: 서버 채팅 핸들러가 감정표현 `target`을 `normalizeChatText`로 정규화해 비면 키 없이 전달하고, 아웃바운드 `chat:said.target`이 금지 문자를 거부한다.
- **Tasks**:
  - [x] T3.1 — Add failing target normalization tests in handlers/chat.test.ts
    - `target: '나래\u202E\n'` → deliver 인자의 `target`이 `'나래'`.
    - `target: '\u200B'`, `target: '  \n '`, `target: '\u3164'`, `target: '\u200D'` → deliver는 되고 인자에 `target` 키가 없다(`hasOwnProperty` false).
    - 기존 케이스의 정상 `target: 'char-2'`는 그대로 실림을 유지한다.
  - [x] T3.2 — Normalize target in toDeliveryContext and drop the key when empty
    - `packages/server/src/ws/handlers/chat.ts`: `const target = command.target === undefined ? '' : normalizeChatText(command.target)`를 구하고 `target !== ''`일 때만 키를 싣는다(undefined 키 금지 관례 유지).
    - 파일 머리 주석의 매핑 설명을 정규화된 `target`으로 고친다. `packages/server/src/ws/roomChannelPortAssembly.ts`는 바꾸지 않는다.
  - [x] T3.3 — Add containsForbiddenChatChars refine to chat:said.target in events.ts
    - `target: z.string().min(1).max(CHAT_TARGET_MAX).refine(...).optional()`.
    - `events.chat.test.ts`에 금지 문자(`\n`·`U+202E`·`U+200B`·`U+3164`)가 든 `target`이 `target` 경로 이슈로 거부되고, 정상 `target`(`'char-2'`)과 `target` 생략은 통과하는 케이스를 더한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/chat.test.ts`가 통과한다(정규화된 `target` 전달, 정규화 뒤 빈 `target`이면 키 없이 전달).
  - [x] 기존 동작 보존: `target`이 없는 `chat:emote`는 `target` 키 없이 전달되고, 정상 `target`은 그대로 실리는 기존 케이스가 같은 실행에서 통과한다.
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.chat.test.ts`가 통과한다(`target` 금지 문자 거부, 정상·생략 통과).
  - [x] `git diff --name-only -- packages/server/src/ws/roomChannelPortAssembly.ts`의 출력이 비어 있다.
  - [x] `pnpm type-check`와 `pnpm lint`가 통과한다.
  - [x] `git diff --name-only -- legacy/muhan data/world packages/port`의 출력이 비어 있다.
- **Done**: 0111f0a7c0f5eaddaa5e28df53a97d08c30a50e0
- **Commit**: `feat(server): 감정표현 대상을 정규화하고 대상 금지 문자를 계약으로 막는다`

### [x] Story 4: PROTOCOL_VERSION을 올린다
- **Type**: tdd
- **Goal**: `chat:said`의 `text` 금지 집합 확장과 `speakerName`·`target` refine으로 좁아진 아웃바운드 계약을 프로토콜 버전에 반영한다.
- **Tasks**:
  - [x] T4.1 — Update version assertions to the next value in version.test.ts and index.test.ts
    - 값은 이 Story 시작 시점 develop의 `PROTOCOL_VERSION`보다 하나 큰 값이다(계획 작성 시점 develop 값은 36). 병렬 토픽이 먼저 병합되어 develop 값이 올라갔으면 develop을 토픽 브랜치에 병합한 뒤 그 값보다 하나 큰 값으로 한다.
    - `packages/shared/src/protocol/version.test.ts`·`packages/shared/src/protocol/index.test.ts`의 단언을 먼저 바꿔 실패를 확인한다.
  - [x] T4.2 — Bump PROTOCOL_VERSION in version.ts
    - `packages/shared/src/protocol/version.ts`의 값과 주석(bump 사유가 있으면)을 고친다.
  - [x] T4.3 — Find and update every other hardcoded protocol version value in packages
    - `grep -rn 'PROTOCOL_VERSION' packages --include='*.ts' --include='*.tsx'`로 값을 직접 쓰는 테스트·픽스처가 더 있는지 확인하고 모두 고친다.
- **Completion Criteria**:
  - [x] `PROTOCOL_VERSION`은 develop의 현재 값보다 하나 올린다(병렬 토픽이 먼저 병합되면 develop을 병합한 뒤 그 다음 값). `git fetch` 뒤 `git show origin/develop:packages/shared/src/protocol/version.ts`의 값 + 1이 작업 트리 `packages/shared/src/protocol/version.ts`의 값과 같다.
  - [x] `pnpm --filter shared exec vitest run src/protocol/version.test.ts src/protocol/index.test.ts`가 새 값으로 통과한다.
  - [x] `pnpm test`가 통과한다(핸드셰이크 버전 대조를 쓰는 server·client 테스트 포함).
  - [x] `git diff --name-only -- legacy/muhan data/world packages/port`의 출력이 비어 있다.
- **Done**: fcb59f9109baaeb2fca662bbfcb6baed84ab7b57
- **Commit**: `feat(shared): 채팅 아웃바운드 계약 강화로 프로토콜 버전을 올린다`

### [ ] Story 5: 기준 문서에 바뀐 금지 문자·이름 규칙과 재점검 메모를 적는다
- **Type**: config
- **Goal**: `docs/specs/transport-protocol.md`와 `docs/specs/persistence.md`가 새 금지 집합·이름 규칙·`target` 정규화·프로토콜 bump·운영 배포 전 재점검 필요를 설명한다.
- **Tasks**:
  - [ ] T5.1 — Update the version section and bump history in transport-protocol.md
    - `version.ts` 값 문장(현재 `PROTOCOL_VERSION = 36`)을 Story 4의 값으로 고친다.
    - "직전 bump" 문단을 이번 bump(#296: `text` 금지 집합 확장, `speakerName`·`target` refine, 아웃바운드 계약 축소)로 바꾸고, #237 문단은 "그 전 bump"로 내린다.
    - bump 이력 목록 끝에 `<이전 값>→<새 값>: #296 ...` 줄을 더한다.
  - [ ] T5.2 — Update the chat:said normalization and speaker name sections in transport-protocol.md
    - 본문 정규화 설명: 금지 집합(`\p{Bidi_Control}`, `U+2028`·`U+2029`, 보이지 않는 문자 목록, `\p{Cc}` 접기), ZWNJ·ZWJ는 남기되 공백과만 남으면 빈 본문, `chat:emote.target` 정규화와 빈 `target` 키 생략, `chat:said.target` refine.
    - 화자 이름 절: `containsForbiddenNameChars`(본문 집합 + `\p{Cc}` + ZWNJ·ZWJ)를 생성 이름 검증과 `speakerName` refine이 공유하고, 생성 이름은 trim 전에 거부하며 교차 테스트가 일치를 강제한다.
    - Decisions 표에 D1(`\p{Bidi_Control}`)·D2(목록 지정)·D3(ZWJ·ZWNJ)·D5(이름은 거부, 본문·`target`은 정규화)·D9(프로토콜 bump) 행을 #296 표기로 더한다.
  - [ ] T5.3 — Add the forbidden-char rule and pre-deployment recheck note to the name row in persistence.md
    - `name` 행에 영속 스키마에는 금지 문자 refine을 걸지 않음(D7), 새 이름은 생성 경로가 막음, 운영 배포 전에 기존 이름을 이름 금지 문자 규칙으로 다시 점검해야 함(Q2 후속 후보)을 한 줄로 적는다.
- **Completion Criteria**:
  - [ ] `grep -n 'containsForbiddenNameChars' docs/specs/transport-protocol.md`가 한 줄 이상 출력하고 exit 0이다.
  - [ ] `grep -n 'Bidi_Control' docs/specs/transport-protocol.md`가 한 줄 이상 출력하고 exit 0이다.
  - [ ] `grep -n 'PROTOCOL_VERSION = ' docs/specs/transport-protocol.md`가 출력하는 값과 bump 이력 마지막 줄의 새 값이 `packages/shared/src/protocol/version.ts`의 값과 같다.
  - [ ] `grep -n '#296' docs/specs/transport-protocol.md`가 bump 이력 줄과 Decisions 행을 출력하고 exit 0이다.
  - [ ] `grep -n '운영 배포 전' docs/specs/persistence.md`가 `name` 행을 출력하고 exit 0이다.
  - [ ] 이 Story의 변경 파일은 두 기준 문서뿐이다: `git diff --name-only HEAD -- . ':(exclude)docs/topics'`가 `docs/specs/persistence.md`·`docs/specs/transport-protocol.md`만 출력한다.
  - [ ] `git diff --name-only -- legacy/muhan data/world packages/port`의 출력이 비어 있다.
- **Commit**: `docs(specs): 채팅 금지 문자 확장과 이름 규칙 공유를 기준 문서에 반영한다`
