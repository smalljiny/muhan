# Implementation Plan: post-send-suggestion

## Overview

우체국(`services`에 `post`가 있는 방)에서 입력줄에 사람 이름을 쓰면 추천 줄에 `편지보내기`를 둔다. 방에 있는 사람에게는 `봐`, `따라` 뒤의 동작으로, 다른 추천에 맞지 않는 한 단어에는 `말`, `잡담` 앞에 둔다. 글은 편지의 `답장 쓰기`가 쓰는 함수로 만든다. 웹 클라이언트의 추천 규칙만 바뀌고, 버튼을 그리고 누름을 막는 코드와 서버, 프로토콜은 그대로다. 작은 변경이라 Story는 하나다.

## Spec Reference

> Based on: `docs/topics/post-send-suggestion/spec.md`

| 스펙 | Task |
|---|---|
| G1, §3.1 방에 있는 사람 | T1.2, T1.4, T1.7 |
| G2, §3.2 그 밖의 한 단어 | T1.3, T1.4, T1.7 |
| G3, §3.3 글 만들기, 이름 바꾸기 | T1.1, T1.5, T1.6 |
| G4 우체국이 아닌 방은 그대로 | T1.2, T1.3의 회귀 시험 |
| §3.4 터치 배치의 잘못 누름 | T1.5(코드는 고치지 않는다) |
| §3.5 `DESIGN.md` | T1.8 |
| §3.5 `docs/specs/*` | Story 없음. 아래 "문서 단계에서 고칠 곳" |
| §3.6 시험 | T1.2~T1.6 |

## Design Notes

**시작점** — 교전 중 표시의 PR이 병합된 뒤의 develop에서 시작한다. 그 PR은 `InputArea`, `DESIGN.md`, `docs/specs/transport-shell.md`, `e2e/screenFit.ts`를 고친다. 아래의 자리는 줄 번호가 아니라 이름과 문구로 찾는다.

**구현의 모양**

- 우체국인지와 글을 만들 수 있는지를 두 파일이 따로 판단하지 않게, `suggestionTargets.ts`에 함수 하나를 두고 `suggestions.ts`도 쓴다.

  ```ts
  /** 우체국이면 이 이름에게 편지를 쓰는 동작. 글로 부를 수 없는 이름이면 없다. */
  export function mailActions(room: RoomState | null, name: string): readonly TargetAction[] {
    const text = room?.services.includes('post') ? mailCommandText(name) : null
    return text === null ? [] : [{ label: '편지보내기', text }]
  }
  ```

  부르는 쪽은 `visibleRoom`을 거친 방을 넘긴다. 가려진 방은 `null`이라 버튼이 없다.
- 편지의 글에는 번호를 붙이지 않는다. 받는 사람은 이름 전체로 찾으므로 `봐`가 `타이 2 봐`인 사람도 `타이 편지보내기`다. `편지보내기`는 `TargetVerb`와 `COMMAND_TYPES`에 더하지 않는다.
- §3.2의 "글에 공백이 없다"는 따로 검사하지 않는다. 공백이 있으면 해석기가 첫 단어만 받는 사람으로 읽어 `mailCommandText`가 `null`이다. 두 단어의 시험이 이를 지킨다.
- `SuggestionBar.tsx`와 `InputArea.tsx`는 고치지 않는다.

**스펙 §3.4의 표와 코드의 대조**

| 스펙의 줄 | 코드 | 결과 |
|---|---|---|
| 우체국을 떠나 그 자리로 `말`이 온다 | `useArrivals`가 처음 바뀐 차례부터 막 온 것으로 적고, `useSuggestionPress`가 `hasPicked && speech`일 때 `pressArrival`을 본다 | 맞다. 고른 말이 있는 터치 배치에서만이다. 마우스로 쓰는 화면에서는 막지 않으며, 절의 제목대로 범위 밖이다 |
| 이름 버튼이나 고른 말을 누른 자리로 `편지보내기`가 온다 | `useLinePressGuard`의 24px 규칙 | 이름 버튼은 맞다. 고른 말을 누르면 글이 비므로 `편지보내기`가 올 수 없다. 그 절반은 일어나지 않는 경우다 |
| 키보드가 내려가 줄이 돌아온다 | `useReturnGuard` → `linePresses.blocks` | 맞다. 손가락과 마우스의 누름만 막고, `닫기`로 직접 닫은 때는 막지 않는다 |
| 우체국에 들어와 `말`의 자리로 `편지보내기`가 온다 | `chat`도 `tell`도 아니라 `pressArrival`을 보지 않는다 | 맞다. 밀려난 `말`, `잡담`은 700ms 막힌다 |

**스펙의 글과 다른 결과** — 모두 스펙의 규칙(§3.1, §3.2)대로 구현하면 나오는 것이라 코드를 더하지 않는다.

- **영문이 든 이름의 사람은 우체국에서만 추천할 대상이 된다.** 해석기가 영문을 소문자로 바꿔 `Narae`의 `봐`, `따라`는 지금도 만들 수 없고, 동작이 없는 대상은 목록에서 빠진다. `mailCommandText`는 대소문자를 가리지 않으므로 우체국에서는 동작이 `편지보내기` 하나인 대상이 된다. 그래서 빈 입력줄의 이름 버튼, 이름 뒤에 글을 이어 쓸 때의 `Narae에게 이야기`도 우체국에서만 나온다.
- **출구 이름의 앞부분에는 `편지보내기`가 나온다.** 스펙 §6은 출구도 이름의 앞부분이면 나오지 않는다고 적었지만, `forNames`는 출구를 이름 전체로만 견준다. 부를 수 없는 출구의 이름(`A`)에도 나온다. 앞부분으로 거르는 것은 대상과 주문뿐이다. 한계를 적는 문서에는 코드대로 적는다.
- **본인의 이름을 쓰면 `편지보내기`가 나온다.** 본인은 대상이 아니라서 §3.2의 한 단어로 본다. 글로 친 것과 같고 판정은 서버가 한다.

**왕복 property의 이름** — 생성하는 이름마다 우체국에서 나와야 하는 사람의 동작이다.

| 이름 | `봐`, `따라` | `편지보내기` |
|---|---|---|
| `작은` | 있음 | 있음 |
| 공백이 든 `작 은`, `작 2` | 있음(첫 단어로 부른다) | 없음 |
| 영문이 든 `A작` | 없음 | 있음. 푼 받는 사람은 `a작`이다 |
| `!작`, `작#은`, `30` | 없음 | 없음 |

지금의 시험은 대상을 찾을 때 `callableTargetText(verb as TargetVerb, …)`와 글이 같은 동작이 있는지 보므로, 동사의 목록만 늘리면 `A작`에서 대상을 못 찾아 실패한다. 찾는 조건도 함께 고쳐야 한다(T1.4).

## Story List

### [ ] Story 1: 우체국에서 이름을 쓰면 편지보내기를 추천한다

- **Type**: tdd
- **Goal**: 우체국에서 사람 이름을 쓰면 버튼 하나로 그 사람에게 편지를 쓰기 시작할 수 있고, 다른 방의 추천은 그대로다.
- **Tasks**:
  - [ ] T1.1 — 답장 글을 만드는 함수의 이름을 mailCommandText로 바꾼다
    - `commandLine/commandText.ts`의 `replyCommandText`, 쓰는 곳 `components/logTable.ts`의 `letterTable`, 시험 `commandText.test.ts`의 import와 `describe`. 인자 `sender`는 `name`으로 바꾼다.
    - 주석은 "이 사람에게 편지를 쓰는 글"로 고치고, 쓰는 곳이 답장과 추천임을 적는다. 동작과 기대값은 바꾸지 않는다.
  - [ ] T1.2 — 방에 있는 사람의 동작을 보는 단위 시험을 쓰고 실패를 확인한다
    - `commandLine/suggestionTargets.test.ts`에 묶음을 더한다. 방에는 `services: ['post']`를 준다.
    - 고치기 전 코드에서 실패해야 하는 것: `타이`의 동작이 `봐`, `따라`, `편지보내기`의 차례이고 글은 `타이 편지보내기`다. 본인이 `타이거`라 `봐`가 `타이 2 봐`인 때도 편지의 글에는 번호가 없다. `Narae`는 동작이 `편지보내기` 하나이고 글은 `Narae 편지보내기`다.
    - 처음부터 통과하는 회귀 시험: 우체국이 아니면 `타이`는 `봐`, `따라`뿐이고 `Narae`는 대상이 아니다. 공백이 든 `타이 손`은 우체국에서도 `봐`, `따라`뿐이다. `타;이`, `30`은 대상이 아니다. 본인은 없다. 가려진 우체국(`dark`, `blind`)에는 사람이 없다.
  - [ ] T1.3 — 입력줄에 따른 추천을 보는 단위 시험을 쓰고 실패를 확인한다
    - `commandLine/suggestions.test.ts`에 묶음을 더한다. 기대값은 지금처럼 리터럴과 `run`, `tell`, `speech` 도우미로 적고 `chat: false`까지 견준다.
    - 고치기 전 코드에서 실패해야 하는 것:

      | 우체국의 입력줄 | 추천 |
      |---|---|
      | `철수`, 앞뒤에 공백이 있는 ` 철수 `(방에 없음) | `편지보내기`, `말`, `잡담`. 안내는 `이 문장을 어디에 말할까요?` |
      | `Narae`(방에 없음) | 같다. 글은 `Narae 편지보내기` |
      | 상한(`MAIL_RECIPIENT_MAX`)과 길이가 같은 이름 | 같다 |
      | `승강`(출구 `승강기`의 앞부분) | 같다 |
      | `타이`(방에 있음) | `봐`, `따라`, `편지보내기`. 안내는 `할 말을 이어 쓰면 이야기로 보냅니다` |
      | `타이 편` | `편지보내기`, `타이에게 이야기`, `말`, `잡담` |
      | `타이 편지보내기` | `편지보내기`만 |

    - 처음부터 통과하는 회귀 시험: 우체국이 아닌 방, 다른 시설만 있는 방, 가려진 우체국, 방이 없을 때의 `철수`는 `말`, `잡담`이다. 우체국에서도 `철수 안녕`, `철수 2`, `30`, `철;수`, 상한보다 긴 이름은 `말`, `잡담`이다. `!철수`, `봐`, `지도`에는 추천이 없다. `타`(대상의 이름을 치는 중), 소지품과 사물과 출구의 이름에는 `편지보내기`가 없다. `검 어디서 샀어요`(고른 대상에 보일 것이 없음)는 `말`, `잡담`이다.
    - 주문과 함께 나오는 차례는 `commandLine/suggestions.spells.test.ts`의 이름이 주문과 같은 사람 묶음에 하나 더한다. 우체국에서 `회복`은 `봐`, `따라`, `편지보내기`, 주문의 차례다. 이것도 고치기 전에 실패한다. `suggest` 도우미가 `services`를 받게 한다.
  - [ ] T1.4 — 왕복 property 시험에 편지보내기를 더하고 실패를 확인한다
    - `commandLine/suggestions.property.test.ts`. 이미 `services`를 무작위로 만든다.
    - `run의 글은 늘 명령으로 풀린다`: 이름이 `편지보내기`인 버튼은 `services`에 `post`가 있을 때만 있고, 풀면 `mail:compose`이며, 받는 사람은 소문자로 바꾼 방의 사람 이름이나 친 글(앞뒤 공백을 뗀 것)과 같다. `seen`에 방에 있는 사람을 고른 때와 `말` 앞에 온 때를 하나씩 더한다.
    - `부름말을 채우면 고른 대상을 부르는 동작이 나온다`: 사람이고 `post`가 있고 `mailCommandText(own)`이 글이면 기대하는 동작의 끝에 `편지보내기`를 더한다. 대상을 찾는 조건은 동작마다 맞는 함수로 만든 글(`편지보내기`는 `mailCommandText`)과 견주게 고친다. `편지보내기`는 번호와 `target`이 없으므로 `targetOf`와 `matchTarget`의 확인에서 빼고, 버튼이 정확히 하나이고 푼 받는 사람이 소문자로 바꾼 `own`과 같은지를 본다. `seen`에 `mail`을 더한다.
    - 새 기대값은 고치기 전 코드에서 실패해야 한다. 우체국이 아닌 방의 기대값은 그대로다.
  - [ ] T1.5 — 버튼을 누른 결과와 잘못 누름을 보는 App 시험을 쓰고 실패를 확인한다
    - `App.roomServices.test.tsx`. 터치 배치에서는 `phoneKeyboard.testutil.tsx`의 `openAndWrite('철수')` 뒤에 `tap('닫기')`로 줄을 되돌린다. 넓은 화면에서는 `write('철수')`다. 머리 주석도 고친다.
    - 두 배치 모두: `편지보내기`를 누르면 `{ type: 'mail:compose', recipient: '철수' }`가 한 번 나가고, 로그의 명령 줄은 `철수 편지보내기` 하나이며, 입력줄이 빈다. `mail:composing`이 오면 `철수에게 편지를 쓰는 중`이 보인다.
    - 넓은 화면: 버튼으로 한 것과 `철수 편지보내기`를 친 것의 프레임과 명령 줄이 같다.
    - 터치 배치, 우체국을 떠남: 새 `describe`에서 `alignClocks(1_000_000)`을 쓴다. `철수`를 쓰고 닫아 `편지보내기`가 있는 것을 먼저 확인한다. 1_005_000에 시설이 없는 방이 오면 `편지보내기`가 사라지고, 1_005_699에 누른 `말`은 나가지 않으며, 그때부터 700ms를 쉬고 누른 `말`은 나간다.
    - 터치 배치, 우체국에 들어옴: 글은 그대로인데 `post`가 있는 방이 온 직후에 누른 `편지보내기`는 바로 나간다.
    - 모두 고치기 전 코드에서 실패해야 한다. 떠나는 시험은 `말`이 전부터 제자리에 있어 막히지 않는다.
  - [ ] T1.6 — 좁은 화면에서 버튼이 보이고 눌리는지 보는 e2e를 쓰고 실패를 확인한다
    - `e2e/roomServices.spec.ts`에 시험 하나를 더한다. 가짜 서버, `hasTouch`, 390×664, `expectClear`, `expectTouchable`이 이미 여기에 있어 `suggestionBar.spec.ts`에 옮겨 적지 않는다. 머리 주석도 고친다.
    - 글자 크기 `보통`, `services: ['post']`인 방. 방에 없는 세 글자 이름 `홍길동`을 쓴다. 차례는 `입력`을 누름 → 채움 → 입력줄의 `닫기`를 누름 → 글꼴을 기다림 → 확인이다.
    - 보는 것: 줄을 밀지 않은 채 `편지보내기`가 흐린 자리(24px) 앞에 다 있다. 44px 이상이다. 누르면 `mail:`로 시작하는 프레임이 `{ type: 'mail:compose', recipient: '홍길동' }` 하나다.
  - [ ] T1.7 — 우체국에서 사람과 한 단어에 편지보내기를 추천하게 한다
    - `suggestionTargets.ts`: `mailActions`를 더한다. `personTargets`는 `visible` 방을 받아 `[...actionsFor(['봐', '따라'], names, index), ...mailActions(room, name)]`을 동작으로 둔다. 동작이 없는 대상을 빼는 `suggestionTargets`의 거르기는 그대로다.
    - `suggestions.ts`의 `decide`: 마지막 갈래에서 명령이 아니면 `mailActions(room, typed)`를 `run`으로 바꿔 `forSpeech(typed)`의 버튼 앞에 둔다. 안내는 그대로다. `forPicked`가 `null`인 갈래는 고치지 않는다.
    - 두 파일의 머리 주석과 `personTargets`의 주석에 우체국의 규칙을 적는다.
  - [ ] T1.8 — 디자인 문서의 추천 표를 구현한 모양으로 고친다
    - `DESIGN.md`의 "추천 버튼" 표: `사람 이름 뒤에 말을 이어 씀`의 행 앞에 `우체국에서 방에 있는 사람을 고름 | 봐, 따라, 편지보내기`를, `어디에도 맞지 않는 문장`의 행 앞에 `우체국에서 쓴 한 단어가 다른 줄에 맞지 않음 | 편지보내기, 말, 잡담`을 더한다. `편지보내기`의 글자색은 다른 동작과 같다고 적는다.
    - "아직 만들지 않은 추천" 표에서 `우체국에서 사람 이름을 씀`의 행을, "지금 데이터와의 차이" 표에서 `우체국의 추천 편지보내기`의 행을 지운다.
    - `비어 있음, 교전 중 | 약병 마셔`의 행은 Non-goal이라 그대로 둔다.
- **Completion Criteria**:
  - [ ] T1.2, T1.3, T1.4, T1.5, T1.6의 "고치기 전 코드에서 실패해야 하는 것"이 T1.7 전에 실패했고, 까닭이 `편지보내기`가 없기 때문임을 출력으로 확인했다. 회귀 시험은 T1.7 전에도 통과했다
  - [ ] `pnpm --filter client exec vitest run src/commandLine/suggestionTargets.test.ts src/commandLine/suggestions.test.ts src/commandLine/suggestions.spells.test.ts src/commandLine/suggestions.more.test.ts src/commandLine/suggestions.property.test.ts src/commandLine/commandText.test.ts`가 통과한다
  - [ ] `pnpm --filter client exec vitest run src/App.roomServices.test.tsx src/App.mailReply.test.tsx src/App.suggestions.test.tsx src/App.phoneKeyboard.test.tsx src/components/logTable.mail.test.ts src/components/SuggestionBar.arrival.test.tsx src/components/SuggestionBar.picked.test.tsx`가 통과한다
  - [ ] `pnpm --filter client exec playwright test e2e/roomServices.spec.ts`가 통과한다
  - [ ] `pnpm --filter client exec playwright test e2e/suggestionBar.spec.ts e2e/suggestionCues.spec.ts e2e/overflowFade.spec.ts e2e/logTables.spec.ts`가 시험을 고치지 않고 통과한다
  - [ ] `git diff --exit-code HEAD -- packages/client/src/components/SuggestionBar.tsx packages/client/src/components/InputArea.tsx packages/shared packages/server`가 커밋 전에 0으로 끝난다
  - [ ] `grep -rn 'replyCommandText' packages/client/src packages/client/e2e`가 출력 없이 1로 끝난다
  - [ ] `grep -n '우체국에서 사람 이름을 씀' DESIGN.md`와 `grep -n '우체국의 추천' DESIGN.md`가 모두 출력 없이 1로 끝난다. `grep -c '편지보내기' DESIGN.md`는 2 이상이고, `grep -n '약병 마셔' DESIGN.md`는 그 행을 그대로 낸다
  - [ ] `pnpm --filter client test`가 통과한다(커버리지 기준 포함)
  - [ ] `pnpm type-check`, `pnpm lint`, `pnpm knip`, `pnpm deps:check`가 통과한다
  - [ ] `pnpm exec prettier --check packages/client/src/commandLine/commandText.ts packages/client/src/commandLine/commandText.test.ts packages/client/src/commandLine/suggestionTargets.ts packages/client/src/commandLine/suggestionTargets.test.ts packages/client/src/commandLine/suggestions.ts packages/client/src/commandLine/suggestions.test.ts packages/client/src/commandLine/suggestions.spells.test.ts packages/client/src/commandLine/suggestions.property.test.ts packages/client/src/components/logTable.ts packages/client/src/App.roomServices.test.tsx packages/client/e2e/roomServices.spec.ts`가 통과한다
- **Commit**: `feat(client): 우체국에서 이름을 쓰면 편지보내기를 추천한다`
  ```
  편지를 받는 사람은 대개 방에 없으므로, 다른 추천에 맞지 않는 한 단어도
  이름으로 보고 말, 잡담 앞에 둔다. 방에 있는 사람에게는 봐, 따라 뒤에 둔다.
  답장 쓰기와 같은 함수로 글을 만들어 replyCommandText를 mailCommandText로
  바꾸고, DESIGN.md의 추천 표를 맞춘다.
  ```

## CI에서 확인하는 e2e

다음은 dev DB를 초기화하거나 dev 스택이 있어야 해서 로컬 완료 기준에 넣지 않는다. PR의 CI e2e job이 전체를 돌릴 때 통과하는지 확인한다.

`layout`, `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`, `channelFilter`, `characterSelect`, `clientBundle`, `commandLog`, `leakCheck`, `transport`

- 우체국에 기대는 것은 없다.
- 추천의 `말`, `잡담`에 기대는 것은 둘이다. `channelFilter`는 `채널 표시-<시각>`을 쓰고 `말`을 누르고, `suggestions`는 `이 문장은 어디로 갈까요`에서 `잡담`을 본다. 둘 다 두 단어 이상이라 어느 방이든 달라지지 않는다.
- `commandLog`는 `말`을 버튼이 아니라 글로 친다.

## 문서 단계에서 고칠 곳

`docs/specs/*`는 구현한 뒤 문서 단계에서 고친다. Story에 넣지 않는다. `replyCommandText`라는 이름이 적힌 기준 문서는 `transport-shell.md` 한 곳이다.

| 문서 | 지금의 문구로 찾는 자리 | 고칠 것 |
|---|---|---|
| `transport-shell.md` | "대상과 동작" 표의 `사람 \| 방의 사람에서 본인을 뺀 것 \| 봐, 따라` | 우체국이면 끝에 `편지보내기` |
| `transport-shell.md` | `동작의 글은 동작마다 callableTargetText로 만든다` | `편지보내기`는 `mailCommandText`로 만들고 번호가 없다. 공백이 든 이름에는 없다. 영문이 든 이름의 사람은 `봐`, `따라`가 없어 우체국에서만 대상이 된다 |
| `transport-shell.md` | "입력줄에 따른 추천" 표의 `그 밖 \| 말, 잡담` | 우체국에서 한 단어이고 받는 사람으로 풀리면 그 앞에 `편지보내기`. 안내는 같다 |
| `transport-shell.md` | `고른 대상에 보일 것이 없으면 말, 잡담이다` | 이때는 우체국에서도 `편지보내기`를 두지 않는다 |
| `transport-shell.md` | "시설의 명령" 표의 `post \| 편지받기` 아래 목록 | 우체국에서 이름을 쓴 때의 `편지보내기`는 위의 두 표를 따른다고 잇는다 |
| `transport-shell.md` | 추천의 "알려진 한계"의 `방을 옮겨 시설의 명령이 나타나거나 사라지면` | 글은 그대로인데 우체국에 들어와 온 `편지보내기`도 막지 않는다. 글쓰기 칸을 열 뿐이다 |
| `transport-shell.md` | 추천의 "알려진 한계"(새 줄) | 이름이 방의 대상, 소지품, 배운 주문의 이름이나 그 앞부분, 부를 수 있는 출구의 이름 전체, 명령과 같으면 `편지보내기`가 없다. 글로 치면 보낸다. 출구는 앞부분만 같으면 나온다 |
| `transport-shell.md` | "편지의 표"의 `받는 사람이 보낸 사람과 같을 때만 버튼을 둔다(replyCommandText)` | 이름을 `mailCommandText`로 바꾸고 추천도 쓴다고 적는다 |
| `transport-shell.md` | "클라이언트"의 `e2e/roomServices.spec.ts` | `보통`에서 세 글자 이름을 쓴 우체국의 `편지보내기` |
| `transport-shell.md` | Decisions의 `시설의 명령: 대상 없이 쓰는 것만 버튼으로 둔다(#559)` 근처 | 스펙 §4의 결정을 옮긴다: 방에 없는 이름도 한 단어면 둔다, 있는 이름인지 묻지 않는다, `말` 앞과 `따라` 뒤의 차례, 두 단어 이상에는 두지 않는다, 빈 입력줄에는 두지 않는다 |
| `mail.md` | "입력 해석"의 `받는 사람은 첫 인자만 쓴다` 뒤 | 보내기를 시작하는 길 셋(글, 추천의 `편지보내기`, 편지의 `답장 쓰기`)이 같은 글을 보낸다고 적고 `transport-shell.md`의 추천을 잇는다 |

## Risks

| 위험 | 대비 |
|---|---|
| 우체국에서 `여러분` 같은 한 단어 인사에도 `편지보내기`가 `말` 앞에 온다 | 스펙 §4가 받아들인 결정이다. 눌러도 서버가 거부하거나 글쓰기 칸이 열릴 뿐이다 |
| 교전 중에는 추천 줄이 더 밀릴 수 있다 | 싸움 버튼은 입력줄이 비었을 때만 있어 이름을 쓴 동안에는 없다 |
| e2e에서 `편지보내기`의 끝이 흐린 자리에 걸린다 | 앞에는 `도망`과 고른 말(세 글자)뿐이라 들어올 것으로 보지만 재지는 않았다. 걸리면 기준을 낮추지 말고 잰 값과 함께 알린다 |
| property 시험의 `seen`이 드물게 0이 된다 | `post`는 세계의 절반에 있다. 드문 경우(`A작`)는 `seen`에 넣지 않고 T1.2의 리터럴 시험이 본다 |
| 로컬 e2e가 다른 작업 폴더의 Vite(5173)를 쓴다 | 떠 있는 서버를 재사용하므로 끄고 돌린다 |
