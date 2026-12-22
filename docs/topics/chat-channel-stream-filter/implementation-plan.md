# Implementation Plan: chat-channel-stream-filter

## Overview

에픽 #62의 "채널 메시지 스트림 필터"를 구현한다. 모든 `ServerEvent`를 채널 9개(채팅 8 + `game`)로 나누는 순수 분류·필터 모듈(`streamChannel.ts`)을 먼저 만들고, 끈 채널 목록의 `localStorage` 저장(`channelFilterStorage.ts`), 상태 훅(`useChannelFilter.ts`), 체크박스 묶음 컴포넌트(`ChannelFilter.tsx`)를 차례로 쌓은 뒤, `App.tsx`에서 `EventLog` 입력에만 필터를 걸고 App 통합·e2e로 확인한다. 마지막 Story가 새 기준 문서 `docs/specs/social-chat-ui.md`를 만들고 `transport-shell.md`·`glossary.md`·`social-chat.md`를 고친다. 와이어·서버·shared는 바꾸지 않으므로 `PROTOCOL_VERSION`은 그대로다(D13). 서버 수신 거부는 건드리지 않는다(D2).

## Spec Reference

> Based on: `docs/topics/chat-channel-stream-filter/spec.md` (확정 커밋 6c2abe15), 결정 기록 `docs/topics/chat-channel-stream-filter/spec-decisions.md`

## Prerequisites

모든 Story의 Completion Criteria가 아래 정의를 쓴다. 명령은 저장소 루트에서 zsh로 실행한다. glob을 도구에 넘길 때는 작은따옴표로 감싼다.

### P1. merge-base (`$MB`)

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
```

- 각 Story의 `T<n>.0`이 Story 시작 때 `$MB`를 다시 구하고 Story 보고서에 sha를 적는다.
- 새 파일은 검사 전에 `git add -N <path>`로 등록해 `git diff "$MB"`에 나타나게 한다(커밋 뒤 검사면 불필요).

### P2. 기준값 B 측정

`B_<file>` = `git show "$MB":<path> | wc -l`. 상한은 스펙 §3.7 표(B + N)를 그대로 쓴다. 아래 B는 develop 6c2abe15에서 파일을 직접 읽어 확인한 값이며(스펙 표와 같음), 착수 때 다시 잰 값이 다르면 잰 값을 B로 쓰고 N은 바꾸지 않는다.

| 파일 | B (6c2abe15 확인) | 상한 | 다루는 Story |
|---|---|---|---|
| `packages/client/src/App.tsx` | 270 | B + 14 | Story 5 |
| `packages/client/src/test/setup.ts` | 11 | B + 2 | Story 3 |
| `docs/specs/transport-shell.md` | 164 | B + 5 | Story 6 |
| `docs/glossary.md` | 170 | B + 1 | Story 6 |
| `docs/specs/social-chat.md` | 191 | B + 0 | Story 6 |

새 파일은 테스트 포함 모두 400줄 미만, 새 소스는 스펙 §3.1 상한(`streamChannel.ts` < 150, 나머지 셋 < 100)을 지킨다.

### P3. 동결 검사 (F)

```bash
git diff --exit-code "$MB" -- \
  packages/shared packages/server packages/client/src/transport \
  packages/client/src/components/EventLog.tsx packages/client/src/components/CombatLog.tsx \
  packages/client/src/components/combatLogFilter.ts packages/client/src/components/combatLogFilter.test.ts \
  'packages/client/src/components/describe*Event.ts' \
  packages/client/src/components/chatSaidParts.ts packages/client/src/components/ChatSaidLine.tsx \
  packages/client/src/components/SayInput.tsx packages/client/src/commandLine \
  packages/client/e2e/session.ts packages/client/e2e/stackReset.ts packages/client/e2e/seedObject.ts \
  packages/client/src/App.test.tsx 'packages/client/src/App.*.test.tsx' \
  ':(exclude)packages/client/src/App.channelFilter.test.tsx' \
  docs/specs/transport-protocol.md
git status --porcelain -- packages/shared packages/server packages/client/src/transport packages/client/src/commandLine
```

통과 기준: 첫 명령 출력 0·exit 0, 둘째 명령 출력 0.

### P4. 추가 줄 검사 (A)

검사는 `git diff "$MB"`의 추가 줄로 한정하고 `grep -E`를 쓴다. 일치가 없어야 하는 검사는 "출력 0, exit 1"이다.

```bash
git diff "$MB" -- packages/client/src | grep -E '^\+[^+]' | grep -E 'console\.(log|warn|error|info|debug)'
git diff "$MB" -- packages/client/src | grep -E '^\+[^+]' | grep -E 'sessionStorage|from .zod.'
```

통과 기준: 두 명령 모두 출력 0, exit 1.

### P5. 기존 파일 포맷

기존 파일(`App.tsx`·`setup.ts`)에 파일 전체 prettier를 적용하지 않는다. 바꾼 줄만 포맷한다. 각 Story의 `git diff --numstat "$MB"` 삭제 열 검사가 바뀌지 않아야 할 줄의 변경을 잡는다.

### P6. develop 병합과 병행 토픽 이벤트 행 추가

병행 토픽 `title-description-commands`·`offline-memo-notes`(#346, PROTOCOL 65)가 먼저 병합되면 새 `ServerEvent` 타입이 develop에 들어온다. 스펙 §3.8·D12대로 이 토픽은 소스(`streamChannel.ts`)를 고치지 않고 테스트 `streamChannel.test.ts`의 `EXPECTED`에 행만 더한다.

1. **시점**: Story 경계에서만 한다 — 직전 Story 커밋 직후, `git status --porcelain` 출력 0(토픽 문서의 진행 표시는 예외)일 때. 권장 시점은 Story 1 시작 전, Story 5 시작 전, 마지막 Story 커밋 뒤(최종 리뷰 전) 세 번이다.
2. **병합**: `git fetch origin` → `git merge --no-edit origin/develop`. rebase와 force push는 하지 않는다. 충돌이 나면 양쪽 변경을 모두 살린다. 이 토픽이 고치는 기존 파일은 `App.tsx`·`setup.ts`·문서 셋뿐이고, 동결 파일은 이 토픽 변경이 없어 충돌하지 않는다.
3. **새 타입 확인**: `git diff --name-only "$MB" origin/develop -- packages/shared/src/protocol`로 프로토콜 변경 파일을 보고, `pnpm --filter client type-check`를 실행한다. Story 1이 끝난 뒤라면 `streamChannel.test.ts`의 `EXPECTED`에서 빠진 키가 컴파일 오류로 나온다.
4. **행 추가**: 새 타입마다 `'<type>': 'game',` 1행을 `EXPECTED`의 같은 네임스페이스 묶음 끝에 더한다. 새 네임스페이스(예: `memo:written`·`memo:delivered`)는 표 끝에 새 묶음으로 둔다. 다른 파일은 고치지 않는다.
5. **멈춤 조건**: 새 타입이 사람이 보낸 채팅이거나 `chat:said`의 `channel` 열거가 늘어 `SAID_CHANNEL`이 컴파일 오류를 내면 행을 더하지 말고 멈춘 뒤 보고한다(분류 결정이 스펙 밖이다).
6. **커밋**: 병합 커밋과 별도로 행 추가 커밋을 만든다. 메시지:

   ```
   test(client): 병합으로 들어온 이벤트 타입을 채널 분류 표에 더한다

   develop에 새로 들어온 ServerEvent 타입을 streamChannel.test.ts EXPECTED에
   'game'으로 더한다. 소스 분류 표는 희소 표 + 기본값 game이라 바꾸지 않는다.

   Refs #62
   ```

   Story 1 전에 병합했으면 행 추가 커밋은 없다(Story 1이 그때의 union으로 표를 만든다).
7. **재측정**: `MB=$(git merge-base origin/develop HEAD)`를 다시 구하고 P2의 B를 모두 다시 잰다. `EXPECTED` 행 수 기대값은 `132 + k`, `game` 행 수 기대값은 `127 + k`가 된다(k = 더한 행 수). P3·P4를 새 `$MB`로 다시 실행해 통과를 확인하고 `pnpm --filter client test`를 다시 돌린다.

## Story List

### [x] Story 1: 채널 분류·필터 순수 모듈 streamChannel
- **Type**: tdd
- **Goal**: 모든 `ServerEvent`를 채널 9개 중 하나로 분류하고 본인 발화를 판별해 이벤트 배열을 거르는 순수 함수 모듈을 만든다(G1).
- **Tasks**:
  - [x] T1.0 — Record merge-base sha and run frozen check F before changes
    - P1로 `$MB`를 구하고 P3을 실행해 출발 상태가 깨끗한지 본다.
  - [x] T1.1 — Write streamChannel.test.ts with EXPECTED table and entry-point tests
    - `EXPECTED: Readonly<Record<Exclude<EventType, 'chat:said'>, StreamChannel>>`에 스펙 §3.2 표대로 132행(채팅 5행 + `game` 127행)을 네임스페이스 묶음 순서로 적는다. 행 수를 숫자로 단언하지 않는다(병행 토픽 행 추가 때 깨지지 않게, 전수성은 `Record` 타입이 보장).
    - 표 머리 주석: "새 타입을 더하면 이 표에 행을 더한다. 사람이 보낸 채팅이면 `streamChannel.ts` `CHAT_TYPE_CHANNEL`에도 넣는다."
    - `it.each`로 각 타입 `streamChannelOfType(type) === EXPECTED[type]`.
    - `SAID_EXPECTED: Record<ChatSaid['channel'], ChatStreamChannel>` 5행 — 갈래마다 `serverEventSchema.safeParse(...).success === true`인 `chat:said` 픽스처로 `streamChannelOf`를 본다(`combatLogFilter.test.ts` FIXTURES 선례).
    - 채팅 6타입 와이어 유효 픽스처로 `streamChannelOf(event) === streamChannelOfType(type)`(`chat:said` 제외 5타입) 일치.
    - `CHAT_STREAM_CHANNELS`: 8개, id 중복 없음, 순서·라벨이 말·표현·감정표현·외침·이야기·잡담·환호·공지.
  - [x] T1.2 — Add isSelfAuthored and filterEventStream cases to streamChannel.test.ts
    - `isSelfAuthored`: say/broadcast 본인·타인·`selfCharacterId` null·화자 null(투명, 두 필드 함께 null), `chat:tellSent` 참, `chat:told` 거짓, `chat:acted` actor 참·target/observer 거짓, `game` 타입 거짓.
    - `filterEventStream`: 빈 `hidden`이면 입력과 같은 참조(`toBe`), `game` 줄 보존, 끈 채널의 타인 줄 제거·본인 줄 보존, 순서 보존, `Object.freeze` 입력으로 불변 확인.
  - [x] T1.3 — Run the tests and confirm they fail before streamChannel.ts exists (RED)
  - [x] T1.4 — Implement streamChannel.ts to pass the unit tests (GREEN)
    - 스펙 §3.3 시그니처. `type ChatSaid = Extract<ServerEvent, { type: 'chat:said' }>`를 파일 안에 둔다(shared가 `chat:said` 이벤트 타입을 따로 내보내지 않고 shared는 동결).
    - `SAID_CHANNEL: Readonly<Record<ChatSaid['channel'], ChatStreamChannel>>`(전수), `CHAT_TYPE_CHANNEL`은 `Partial` 희소 표 5항목(`chat:yellEchoed`→yell, `chat:tellSent`·`chat:told`→tell, `chat:acted`→action, `chat:notice`→notice), 없으면 `'game'`.
    - import는 `shared/protocol` 타입과 `import type { LoggedEvent } from '../transport/wsClient'`만.
  - [x] T1.5 — Add streamChannel.property.test.ts with fast-check properties 1-5
    - 생성기: 채팅 6타입(모든 `chat:said` 채널·`acted` 시점) + `game` 대표 타입 몇 개의 와이어 유효 이벤트, `seq` 단조 증가 배열, 임의 `hidden ⊆` 채팅 채널 8개, `selfCharacterId ∈ {null, 생성된 화자 id 중 하나, 무관 id}`.
    - 성질: (1) 결과는 입력의 부분 수열이고 항목 참조가 같다 (2) `game`·본인 항목은 모두 남는다 (3) 빠짐 ⇔ 채널 ∈ `hidden` ∧ 본인 아님 (4) `hidden = ∅`이면 결과 `===` 입력 (5) `hidden₁ ⊆ hidden₂`면 `filter(hidden₂)` ⊆ `filter(hidden₁)`, 한 채널을 껐다 켜면 원래 결과와 같다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/streamChannel.test.ts src/components/streamChannel.property.test.ts` exit 0
  - [x] `pnpm --filter client type-check` exit 0, `pnpm --filter client lint` exit 0
  - [x] `grep -cE "^  ('[a-z]+:[A-Za-z:]+'|'?error'?): '(say|pose|action|yell|tell|broadcast|cheer|notice|game)',$" packages/client/src/components/streamChannel.test.ts` 출력 `132`(P6 병합 뒤 `132 + k`)
  - [x] `grep -cE "^  ('[a-z]+:[A-Za-z:]+'|'?error'?): 'game',$" packages/client/src/components/streamChannel.test.ts` 출력 `127`(P6 병합 뒤 `127 + k`)
  - [x] `grep -nE "from '\.\./transport/wsClient'" packages/client/src/components/streamChannel.ts | grep -v 'import type'` 출력 0, exit 1(런타임 순환 없음)
  - [x] `wc -l < packages/client/src/components/streamChannel.ts` 출력 < 150, 두 테스트 파일 각각 < 400
  - [x] T1.3에서 실패(RED)를 확인한 기록이 Story 보고서에 있다
  - [x] P3 동결 검사 F 통과(첫 명령 출력 0·exit 0, 둘째 출력 0)
  - [x] P4 추가 줄 검사 A 두 명령 모두 출력 0, exit 1
- **Done**: c3943dfebe23ba4951b8e2283f939a78363d0d43
- **Commit**: `feat(client): 서버 이벤트를 채팅 채널로 분류하는 모듈을 추가한다`
  ```
  streamChannel.ts가 ServerEvent를 채팅 채널 8개(말·표현·감정표현·외침·
  이야기·잡담·환호·공지)와 game으로 나눈다. chat:said는 channel 값으로,
  나머지는 희소 표 + 기본값 game으로 가른다. 본인 발화 판별과 끈 채널을
  거르는 filterEventStream을 함께 둔다. 테스트 EXPECTED가 이벤트 union
  전체를 대조한다.

  Refs #62
  ```

### [x] Story 2: 끈 채널 목록 저장 channelFilterStorage
- **Type**: tdd
- **Goal**: 끈 채팅 채널 목록을 저장소 키 `muhan:eventLog:hiddenChannels:v1`에 `{"hidden":[…]}`로 읽고 쓰며, 모든 실패를 기본값(빈 집합)으로 삼킨다(G3).
- **Tasks**:
  - [x] T2.0 — Record merge-base sha and run frozen check F
  - [x] T2.1 — Write channelFilterStorage.test.ts with fake Storage cases
    - 왕복(save → load), 키 없음, `"{"`, `{"hidden":"x"}`, `null`, 알 수 없는 채널 이름(버림), 중복(제거) → 정의대로.
    - `getItem`·`setItem`이 던지는 가짜 저장소에서 예외가 밖으로 나오지 않음.
    - fast-check: 임의 문자열을 값으로 넣어도 `load`가 던지지 않고 결과가 알려진 채널의 부분집합.
    - 저장 값 형식이 끈 채널만 담은 `{"hidden":[...]}`인지 `setItem` 인자로 확인.
  - [x] T2.2 — Run the tests and confirm they fail (RED)
  - [x] T2.3 — Implement channelFilterStorage.ts with type guard and safe load/save (GREEN)
    - `isStoredHiddenChannels`(객체이고 `hidden`이 문자열 배열) 타입 가드, `zod` import 없음(R1-1).
    - `loadHiddenChannels(storage)`: `ReadonlySet<ChatStreamChannel>`, 알려진 id만 남김. `saveHiddenChannels(storage, hidden)`: 예외를 삼키고 `console` 출력 없음.
    - 알려진 채널 집합은 `streamChannel.ts`의 `CHAT_STREAM_CHANNELS`에서 얻는다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/channelFilterStorage.test.ts` exit 0
  - [x] `pnpm --filter client type-check` exit 0, `pnpm --filter client lint` exit 0
  - [x] `grep -c 'muhan:eventLog:hiddenChannels:v1' packages/client/src/components/channelFilterStorage.ts` 출력 1 이상
  - [x] `grep -nE "from ['\"]zod['\"]" packages/client/src/components/channelFilterStorage.ts` 출력 0, exit 1
  - [x] `wc -l < packages/client/src/components/channelFilterStorage.ts` 출력 < 100, 테스트 < 400
  - [x] T2.2에서 실패(RED)를 확인한 기록이 Story 보고서에 있다
  - [x] P3 동결 검사 F 통과
  - [x] P4 추가 줄 검사 A 두 명령 모두 출력 0, exit 1
- **Done**: 427fdb5b461175cb76bb22ab8caa2e3370713411
- **Commit**: `feat(client): 끈 채팅 채널 목록을 localStorage 값으로 읽고 쓴다`
  ```
  channelFilterStorage.ts가 끈 채널만 {"hidden":[...]}로 저장하고 읽는다.
  키 없음·파싱 실패·형식 불일치·저장소 예외는 모두 빈 집합(모두 켬)으로
  처리하고, 알 수 없는 채널 이름은 버린다. 검증은 타입 가드로 하며 새
  의존성을 더하지 않는다.

  Refs #62
  ```

### [x] Story 3: 채널 표시 상태 훅 useChannelFilter와 테스트 저장소 초기화
- **Type**: tdd
- **Goal**: 저장소에서 초기값을 읽고 토글마다 새 `ReadonlySet`을 만들어 저장하는 React 훅을 만들고, 테스트 사이 `localStorage` 누수를 막는다(G3).
- **Tasks**:
  - [x] T3.0 — Record merge-base sha and measure B for test/setup.ts
    - `git show "$MB":packages/client/src/test/setup.ts | wc -l` → B(확인값 11).
  - [x] T3.1 — Add localStorage.clear() after cleanup() in test/setup.ts
    - `cleanup()`(:10) 바로 뒤 주석 1줄 + `localStorage.clear()` 1줄. 다른 줄은 바꾸지 않는다.
  - [x] T3.2 — Write useChannelFilter.test.tsx with renderHook cases
    - 주입 저장소에 저장된 값으로 초기 복원(lazy init — `getItem` 1회).
    - `toggle(id)`가 새 Set 참조를 만들고 `setItem`을 호출, 같은 id 두 번 토글이면 원래 구성.
    - 저장소 미주입이면 `window.localStorage` 사용(jsdom), `window.localStorage` 접근이 던지면(getter를 `vi.spyOn`으로 throw) 메모리로만 동작하고 예외가 새지 않음.
  - [x] T3.3 — Run the tests and confirm they fail (RED)
  - [x] T3.4 — Implement useChannelFilter.ts with storage seam (GREEN)
    - 반환 `{ hidden: ReadonlySet<ChatStreamChannel>, toggle: (id) => void }`. `toggle`은 `useCallback`으로 참조 안정.
    - 기본 저장소는 `window.localStorage`를 try로 얻고, 실패하면 `null`(저장 없음).
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/useChannelFilter.test.tsx src/components/channelFilterStorage.test.ts` exit 0
  - [x] `pnpm --filter client test` exit 0(setup 변경 뒤 기존 테스트 전체 회귀 없음)
  - [x] `pnpm --filter client type-check` exit 0, `pnpm --filter client lint` exit 0
  - [x] `wc -l < packages/client/src/test/setup.ts` 출력 ≤ B + 2(기본 13)
  - [x] `git diff --numstat "$MB" -- packages/client/src/test/setup.ts` 삭제 열 `0`(추가 전용)
  - [x] `wc -l < packages/client/src/components/useChannelFilter.ts` 출력 < 100, 테스트 < 400
  - [x] T3.3에서 실패(RED)를 확인한 기록이 Story 보고서에 있다
  - [x] P3 동결 검사 F 통과
  - [x] P4 추가 줄 검사 A 두 명령 모두 출력 0, exit 1
- **Done**: ac93be01232233fb498b4a1d9a6670211d725a07
- **Commit**: `feat(client): 채널 표시 상태를 보존하는 useChannelFilter 훅을 추가한다`
  ```
  훅이 저장소에서 끈 채널 목록을 한 번 읽어 초기값으로 쓰고, 토글마다 새
  ReadonlySet을 만들어 저장한다. localStorage에 접근할 수 없으면 메모리에서만
  동작한다. 테스트 사이 설정이 새지 않도록 전역 셋업이 매 테스트 뒤
  localStorage를 비운다.

  Refs #62
  ```

### [x] Story 4: 채널 표시 체크박스 묶음 ChannelFilter
- **Type**: tdd
- **Goal**: `<fieldset><legend>채널 표시</legend>`에 채팅 채널 8개 체크박스를 그리고 클릭·Space로 `onToggle(id)`를 부르는 순수 컴포넌트를 만든다(G2, D9).
- **Tasks**:
  - [x] T4.0 — Record merge-base sha and run frozen check F
  - [x] T4.1 — Write ChannelFilter.test.tsx for group name, labels, state and toggle
    - `getByRole('group', { name: '채널 표시' })`, 그 안 체크박스 8개가 라벨 이름(말·표현·감정표현·외침·이야기·잡담·환호·공지)으로 순서대로 찾아짐.
    - 체크 상태 = `!hidden.has(id)`, `disabled` 없음.
    - 클릭과 포커스 뒤 Space(`userEvent.keyboard(' ')`)로 `onToggle(id)` 1회.
    - `role="tablist"`·`aria-pressed`·`aria-live` 없음.
  - [x] T4.2 — Run the tests and confirm they fail (RED)
  - [x] T4.3 — Implement ChannelFilter.tsx with native checkboxes in labels (GREEN)
    - props `hidden: ReadonlySet<ChatStreamChannel>`·`onToggle: (id: ChatStreamChannel) => void`. 목록은 `CHAT_STREAM_CHANNELS`.
    - 스타일은 모듈 상수(`display: 'flex', flexWrap: 'wrap', gap`) 인라인.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/ChannelFilter.test.tsx` exit 0
  - [x] `pnpm --filter client type-check` exit 0, `pnpm --filter client lint` exit 0
  - [x] `grep -nE 'tablist|aria-pressed|aria-live|disabled' packages/client/src/components/ChannelFilter.tsx` 출력 0, exit 1
  - [x] `wc -l < packages/client/src/components/ChannelFilter.tsx` 출력 < 100, 테스트 < 400
  - [x] T4.2에서 실패(RED)를 확인한 기록이 Story 보고서에 있다
  - [x] P3 동결 검사 F 통과
  - [x] P4 추가 줄 검사 A 두 명령 모두 출력 0, exit 1
- **Done**: f4d437545bed1f594fb849eb3e9e9fa310f7dad8
- **Commit**: `feat(client): 채널 표시 체크박스 묶음 컴포넌트를 추가한다`
  ```
  ChannelFilter가 fieldset/legend "채널 표시" 아래 채팅 채널 8개를 네이티브
  체크박스로 그린다. 체크는 보임을 뜻하고, 클릭·Space가 onToggle을 부른다.
  여러 채널을 함께 켜는 다중 선택이라 탭 패턴을 쓰지 않는다.

  Refs #62
  ```

### [x] Story 5: App에 채널 표시 필터 연결과 통합·e2e 검증
- **Type**: tdd
- **Goal**: `App.tsx`가 훅을 호출하고 `EventLog` 입력만 `filterEventStream`으로 거르며 `CombatLog`와 `EventLog` 사이에 `ChannelFilter`를 렌더한다. composer·전투 로그·오류 배너 입력은 그대로 둔다(G2·G3, D11).
- **Tasks**:
  - [x] T5.0 — Record merge-base sha and measure B for App.tsx
    - P6 권장 시점이면 먼저 develop을 병합한다. `git show "$MB":packages/client/src/App.tsx | wc -l` → B(확인값 270). 스펙 §3.7 행 번호를 다시 잰다.
  - [x] T5.1 — Write App.channelFilter.test.tsx integration cases with fake socket
    - `makeFakeSocket`·`driveToEntered`(본인 `c1`)·`emit` 사용. 타인 화자는 `c2`.
    - 기본: 타인 `chat:said` broadcast·say, `chat:notice`, `chat:told`, `world:presence`가 이벤트 로그(`getByRole('list', { name: '이벤트 로그' })`)에 모두 보임.
    - `잡담` 해제 → 잡담 줄만 사라지고 나머지 줄·전투 로그 그대로 → 본인(`c1`) broadcast emit → 보임(D5) → 다시 체크 → 숨긴 줄이 seq 순 원래 자리로 돌아옴.
    - 해제 상태가 `localStorage`의 `muhan:eventLog:hiddenChannels:v1`에 기록되고, 언마운트 뒤 새 소켓으로 다시 렌더하면 해제가 복원됨. 저장 값이 깨져 있으면(`"{"`) 모두 켬.
    - `공지` 해제 상태에서 `mail:composing`이 와도 composer가 열림(`CommandInput` placeholder가 composer 프롬프트로 바뀜).
  - [x] T5.2 — Write e2e/channelFilter.spec.ts for real-browser persistence
    - `session.ts`의 `loginWithDevCookie`·`enterAsSeedCharacter` 사용, 고정 sleep 없이 web-first assertion.
    - (1) 진입 → `채널 표시` 묶음과 체크박스 8개 모두 체크 (2) `말` 해제 → `말 입력`으로 고유 문자열 발화 → 본인 `[말]` 줄이 이벤트 로그에 보임, `system:hello` 줄도 그대로 (3) 새로고침 → 재진입 → `말` 해제 복원 (4) `말` 다시 체크 → 새로고침 뒤에도 체크.
  - [x] T5.3 — Run integration tests and confirm they fail before App wiring (RED)
  - [x] T5.4 — Wire useChannelFilter, filterEventStream and ChannelFilter into App.tsx (GREEN)
    - 자리(스펙 §3.7): import `ChannelFilter`는 `./components/CastForm` 바로 뒤 1줄, `streamChannel`·`useChannelFilter`는 `StatsPanel` import 뒤 2줄. 훅은 `dismissError` 바로 뒤 주석 + 1줄. 필터는 `splitCombatEvents` `useMemo` 바로 뒤 주석 + 4줄(`useMemo(() => filterEventStream(otherEvents, channelFilter.hidden, snapshot.session.characterId), [...])`). 렌더는 `CombatLog`·`EventLog` 사이 주석 + `<ChannelFilter …/>` 1줄, `EventLog`의 `events`를 `visibleOtherEvents`로 바꾸는 1줄.
    - `useComposer`의 `events`(`snapshot.events`)·`CombatLog`(`combatEvents`)·`SessionErrorBanner`는 바꾸지 않는다. `EventLog.tsx`는 고치지 않는다.
  - [x] T5.5 — Run the full client suite, coverage gate and e2e
    - `docker compose up -d --build` → `pnpm --filter client e2e` → `docker compose down`.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/App.channelFilter.test.tsx` exit 0
  - [x] `pnpm --filter client test` exit 0(기존 `App.*.test.tsx`·`EventLog*.test.tsx` 수정 없이 통과, 커버리지 80% 임계 통과)
  - [x] `pnpm --filter client type-check` exit 0, `pnpm --filter client lint` exit 0, `pnpm --filter client build` exit 0
  - [x] compose 스택에서 `pnpm --filter client e2e` exit 0(새 `channelFilter.spec.ts`와 기존 세 스펙 `transport`·`attack`·`itemUse` 모두 통과)
  - [x] `wc -l < packages/client/src/App.tsx` 출력 ≤ B + 14(기본 284)
  - [x] `git diff --numstat "$MB" -- packages/client/src/App.tsx` 삭제 열 `1` 이하(바뀌는 기존 줄은 `EventLog` `events` prop 한 줄)
  - [x] `git diff "$MB" -- packages/client/src/App.tsx | grep -E '^\+[^+]' | grep -E 'events: snapshot\.events|combatEvents'` 출력 0, exit 1(composer·전투 로그 입력 줄을 새로 쓰지 않음)
  - [x] `git diff "$MB" -- packages/client/src/App.tsx | grep -E '^\+[^+]' | grep -cE 'visibleOtherEvents'` 출력 2 이상(정의와 `EventLog` prop)
  - [x] `App.channelFilter.test.tsx`·`e2e/channelFilter.spec.ts` 각각 < 400줄
  - [x] T5.3에서 실패(RED)를 확인한 기록이 Story 보고서에 있다
  - [x] P3 동결 검사 F 통과(`EventLog.tsx`·기존 `App.*.test.tsx`·e2e 헬퍼 포함)
  - [x] P4 추가 줄 검사 A 두 명령 모두 출력 0, exit 1
- **Done**: 9143b80022da3d74334b87ed6eab34b0c3d01136
- **Commit**: `feat(client): 이벤트 로그에 채널 표시 필터를 연결한다`
  ```
  App이 useChannelFilter 상태로 EventLog 입력만 filterEventStream으로 거르고,
  전투 로그와 이벤트 로그 사이에 채널 표시 체크박스를 둔다. 숨긴 줄은 이벤트
  버퍼에 남아 다시 켜면 돌아오고, 본인이 보낸 줄은 채널을 꺼도 보인다.
  composer·전투 로그·오류 배너 입력은 바꾸지 않는다. App 통합 테스트와
  실브라우저 e2e가 숨김·복원·보존을 확인한다.

  Refs #62
  ```

### [x] Story 6: 기준 문서 social-chat-ui와 관련 문서 갱신
- **Type**: config
- **Goal**: 새 `docs/specs/social-chat-ui.md`에 §채널 스트림 필터 절을 두고, `transport-shell.md` 모듈 목록·`glossary.md` 용어·`social-chat.md` 범위 밖 줄의 가리킴을 고친다(G4, D15·D16).
- **Tasks**:
  - [x] T6.0 — Record merge-base sha and measure B for three docs
    - `transport-shell.md`(확인값 164)·`glossary.md`(170)·`social-chat.md`(191). 스펙 §3.7 행 번호를 다시 잰다.
  - [x] T6.1 — Create docs/specs/social-chat-ui.md with channel stream filter section
    - 머리말에 #62 웹 클라이언트 소셜·채팅 UI 기준 문서임을 적고, `## 채널 스트림 필터` 절에 구성 요소(새 모듈 4개), 채널 분류 표(스펙 §3.2 채널 id·라벨·이벤트, `game` 기본값 규칙), 본인 발화 규칙(D5), 숨긴 줄 처리(D6), 저장 키·형식·실패 처리(§3.4, D7·D8), App 연결 지점(§3.5), UI(§3.6, D9), 서버 수신 거부와의 경계(D2), 새 이벤트 타입 추가 시 `streamChannel.test.ts` `EXPECTED` 행 규칙(D10·D12), 결정 요약, 테스트 위치, 후속 자리(입력 보조·소셜 패널이 같은 문서에 절을 더함)를 둔다.
    - 실제 구현과 다른 점이 생겼으면 구현 기준으로 적는다.
  - [x] T6.2 — Add four module entries after combatLogFilter.ts in transport-shell.md
    - `combatLogFilter.ts` 항목(:28) 바로 뒤 `streamChannel.ts`·`channelFilterStorage.ts`·`useChannelFilter.ts`·`ChannelFilter.tsx` 4항목. `App.tsx` 항목(:18) 끝에 채널 표시 필터 연결 한 문장을 덧붙인다.
  - [x] T6.3 — Add the 채널 표시 필터 row at the end of the social-chat glossary table
    - `전 서버 공지` 행(:103) 바로 뒤 1행. 뜻에 "듣기 거부(서버, 받지 않음)와 다르다"를 넣고 사용자 대면 이름 `채널 표시`를 적는다(D16).
  - [x] T6.4 — Point the out-of-scope line in social-chat.md to social-chat-ui.md
    - :182의 `채널별 스트림·감정표현 UI(#62)`를 `감정표현 UI(#62), 채널별 스트림은 social-chat-ui.md`로 바꾼다(줄 수 불변).
- **Completion Criteria**:
  - [x] `test -f docs/specs/social-chat-ui.md` exit 0, `grep -c '^## 채널 스트림 필터' docs/specs/social-chat-ui.md` 출력 1
  - [x] `grep -cE 'streamChannel\.ts|channelFilterStorage\.ts|useChannelFilter\.ts|ChannelFilter\.tsx' docs/specs/transport-shell.md` 출력 4 이상
  - [x] `wc -l < docs/specs/transport-shell.md` 출력 ≤ B + 5(기본 169)
  - [x] `git diff --numstat "$MB" -- docs/specs/transport-shell.md` 삭제 열 ≤ 2(App.tsx 항목 줄과 EventLog.tsx 항목 줄 수정) — 정정(2026-12-22): 처음 기준은 ≤ 1이었다. 최종 리뷰에서 App이 끈 채널의 줄도 빼고 넘긴다는 사실에 맞춰 EventLog 항목 1줄을 더 고쳤고(38ce33a5), 오케스트레이터가 승인했다
  - [x] `wc -l < docs/glossary.md` 출력 ≤ B + 1(기본 171), `git diff --numstat "$MB" -- docs/glossary.md` 출력 `1	0	docs/glossary.md`(추가 전용)
  - [x] `grep -c '^| 채널 표시 필터 |' docs/glossary.md` 출력 1
  - [x] `wc -l < docs/specs/social-chat.md` 출력 = B(기본 191), `git diff --numstat "$MB" -- docs/specs/social-chat.md` 출력 `1	1	docs/specs/social-chat.md`
  - [x] `grep -c '채널별 스트림은 social-chat-ui.md' docs/specs/social-chat.md` 출력 1
  - [x] `git diff --exit-code "$MB" -- docs/specs/transport-protocol.md` 출력 0, exit 0
  - [x] P3 동결 검사 F 통과
- **Done**: ee79d1728cbe9d21a25bc65b39d391d2ca5fe069
- **Commit**: `docs(specs): 채널 표시 필터 기준 문서 social-chat-ui를 추가한다`
  ```
  #62 웹 클라이언트 소셜·채팅 UI 기준 문서를 새로 만들고 채널 스트림 필터
  절을 둔다. transport-shell.md 클라이언트 모듈 목록에 새 모듈 네 개를,
  용어집 소셜·채팅 표에 "채널 표시 필터"를 더하고, social-chat.md 범위 밖
  줄이 새 문서를 가리키게 고친다.

  Refs #62
  ```
