# Implementation Plan: fight-buttons

## Overview

터치 배치의 추천 줄에서 싸우는 동안 `도망` 바로 뒤에 `<상대> 공격`과 마지막에 쓴 기술이나 공격 주문을 되풀이하는 버튼을 두고, 싸우지 않는 것이 확실하면 `도망`을 흐리게 두어 누름을 버린다. 스냅샷에 이미 있는 `combat`과 `events`만 쓰며 서버, 프로토콜, `transport/wsClient.ts`는 고치지 않는다. 순수 규칙, 줄과 누름, `도망`, e2e, 문서의 순서로 나눈다.

## Spec Reference
> Based on: `docs/topics/fight-buttons/spec.md`

## Design Notes

모든 Story가 함께 따르는 결정이다. 경로는 따로 적지 않으면 `packages/client/src/` 아래다.

### 새 파일과 고치는 파일

| 파일 | 하는 일 | Story |
|---|---|---|
| `commandLine/fightButtons.ts` (새) | 싸움 버튼을 정하는 순수 규칙, 버튼의 키, 도망할 수 없는지 | 1, 2, 3 |
| `commandLine/commandText.ts` | 기술 동사의 글 | 1 |
| `commandLine/suggestionTargets.ts` | `creatureLabel`을 내보낸다 | 1 |
| `components/useFightButtons.ts` (새) | 보이는 조건과 메모, 누른 버튼을 보내기 | 2 |
| `components/FightButtons.tsx` (새) | 버튼을 그리고 누름 가드를 거친다 | 2 |
| `components/SuggestionBar.tsx` | 싸움 버튼을 가드와 줄에 잇는다. `도망`의 흐림 | 2, 3 |
| `components/InputArea.tsx`, `components/GameScreen.tsx` | `combat`과 `events`를 넘기고 잇는다 | 2, 3 |

- `SuggestionBar.tsx`(527줄)의 기존 훅은 옮기지 않는다. 더하는 양이 100줄에 못 미쳐 상한 800줄에 여유가 있다. 그래서 이동만 하는 Story는 두지 않는다.
- `knip`은 `packages/client/vitest.config.ts`로 테스트 파일도 진입점으로 센다. 테스트에서만 쓰는 export는 통과한다(지금의 `callsTarget`이 그렇다). 그래서 Story 1의 `fightButtonsFor`는 테스트가 쓰는 것으로 충분하다. 테스트도 쓰지 않는 export(타입 포함)는 쓰는 Story에서 내보낸다: `FightButton` 타입과 `fightKeyOf`는 Story 2, `cannotFlee`는 Story 3.

### 누름 규칙을 얹는 자리

| 스펙 3.2의 때 | 얹는 곳 | 방법 |
|---|---|---|
| 싸움 버튼을 누른 뒤 24px 안에 다른 것이 옴 | `useLinePressGuard` | `LinePress`에 `fightKey: string \| null`을 더하고 `note(event, fightKey = null)`로 적는다. `fightKey`가 있으면 고른 말이 없어도 막는다. 이번에 누른 것이 같은 키의 싸움 버튼이면 막지 않는다. 막은 누름은 지금처럼 때만 새로 고친다 |
| 같은 때의 `도망` | `blocksFlee` | 앞의 누름보다 스크롤이 줄어든 때만 막는다. 싸움 버튼은 눌러도 줄이 그대로일 수 있어, 밀어 두었던 것만으로는 막지 않는다. 도망은 되돌릴 수 없으므로 두드리던 손가락이 보내지 않게 한다 |
| 둘째 버튼이 막 나타남, 종류가 바뀜, 자리가 옮겨짐 | `useArrivals`의 `pressArrival` | `drawnKeys`의 맨 앞에 싸움 버튼의 키를 넣고, 둘째 버튼만 묻는다. `공격`은 묻지 않는다 |
| 마지막으로 누른 버튼이 남아 자리만 옮김 | `useArrivals`의 예외 | 주문의 `lastSent`와 따로 `lastFight` ref를 두고, 둘 가운데 하나와 키가 같으면 예외다. 줄의 다른 버튼을 누르면 `lastFight`를 비운다(줄의 `onClickCapture`에서 비우고, 싸움 버튼이 보낸 뒤 다시 적는다) |
| 키보드가 내려가 줄이 돌아옴, 대화나 글쓰기가 열리고 끝남 | `linePresses.blocks`가 이미 묻는 `useReturnGuard`와 `blocksPress` | 싸움 버튼 둘 다 `linePresses.blocks`를 먼저 지난다 |

- `lastSent`를 함께 쓰지 않는다. 주문의 연타 규칙(`admits`)이 그 값에 기대어, 싸움 버튼이나 `도망`에서 고치면 지금의 주문 동작이 바뀐다.
- 싸움 버튼을 누른 순서는 `linePresses.blocks` → 누른 자리 적기(`note`) → (둘째만) `pressArrival` → `lastFight` 적기 → 보내기다. 막 온 버튼이라 막은 누름의 자리도 적어, 이어 두드리는 동안 그 자리로 온 것이 나가지 않게 한다. 누른 자리는 700ms 안의 싸움 버튼 누름을 모두 들어, `공격`과 둘째 버튼을 번갈아 눌러도 앞 자리를 지킨다. 바로 앞에 누른 것도 `공격`이면 `공격`은 자리가 달라도 막지 않는다. `event.detail`이 2 이상인 것만으로는 막지 않는다. 같은 버튼을 이어 누른 것은 모두 보낸다.
- 자리로 가리는 규칙은 `공격`에도 건다. 고른 말을 지운 자리나 둘째 버튼을 누른 자리에 `공격`이 오면 700ms 동안 막는다. 스펙의 "`공격`은 막 나타났을 때도 막지 않는다"는 온 때로 가리는 규칙(표의 셋째 줄)에 든다.
- 이름 버튼(`fill`)은 지금처럼 막지 않는다. 채우기만 하고, 채운 뒤 그 자리에 온 동작은 고른 말의 규칙이 막는다.

### 스크롤과 막 온 버튼

| 값 | 싸움 버튼에서 넣는 것 | 까닭 |
|---|---|---|
| `content` | 키의 목록만 | 생기거나 사라지거나 둘째의 종류가 바뀌면 스크롤을 처음으로 돌리고, 상대만 바뀌면 둔다 |
| `line`(`drawnKeys`) | 키의 목록만, 맨 앞에 | 뒤의 `수련`과 `잠력격발`이 밀린 것을 센다. 상대만 바뀌면 그대로지만, 이름표가 바뀌면 그 뒤의 버튼은 폭 때문에 옮겨진 것으로 센다 |
| `useOverflowFade`에 넘기는 글 | `content`, `line`에 이름표를 더한 것 | 상대가 바뀌면 폭이 달라져 넘침이 바뀔 수 있다 |

상대가 죽으면 방의 이름 버튼도 함께 바뀌어 `content`가 달라질 수 있다. 그때 스크롤이 처음으로 돌아가는 것은 지금의 규칙이다. "상대만 바뀐 때"는 추천이 그대로인 때다.

## Story List

### [x] Story 1: 싸움 버튼을 정하는 순수 규칙
- **Type**: tdd
- **Goal**: 싸움 상태, 방, 배운 주문, 도력, 최근 이벤트로 `공격`과 마지막에 쓴 기술이나 주문의 버튼을 정하는, React를 모르는 함수를 만든다.
- **Tasks**:
  - [x] T1.1 — 기술 일곱 가지의 글을 callableTargetText로 만드는 실패 테스트를 쓴다
    - `commandLine/commandText.test.ts`: `교란`, `맹공`, `차기`, `혈도봉쇄`, `독살포`, `방혼술`, `흡성대법`마다 첫 대상과 둘째 대상(`작은 2 차기`)의 글과, 풀었을 때의 명령(`skill:melee`나 `skill:turnCooldown`과 `skill` 값)
    - 부를 수 없는 이름(`30 백금 조각들`, 첫 단어에 `;`)은 `null`
    - `callsTarget('쥐 차기', '맹공', '쥐', 1)`은 거짓이다. 같은 와이어 종류의 다른 기술을 가린다
  - [x] T1.2 — commandText.ts에 기술 동사를 더하고 다른 기술을 가린다
    - 기술의 와이어 이름에서 동사로 가는 표 `SKILL_VERBS`(`circle: '교란'`, `bash: '맹공'`, `kick: '차기'`, `magic_stop: '혈도봉쇄'`, `poison_mon: '독살포'`, `turn: '방혼술'`, `absorb: '흡성대법'`)를 두고 내보낸다. `backstab`은 넣지 않는다
    - `COMMAND_TYPES`에 일곱 동사를 더하고, `callsTarget`이 `skill` 값도 견준다
    - `TargetVerb`에서는 뺀다. 이름 전체로 물러나는 `targetCommandText`에는 쓰지 않는다
    - 머리 주석에 싸움 버튼의 기술도 이 글을 보낸다고 적는다
  - [x] T1.3 — suggestionTargets.ts의 creatureLabel을 내보낸다
    - 동작은 바꾸지 않는다. 번호는 이야기 상대를 빼지 않은 방의 목록에서 센다
  - [x] T1.4 — fightButtons.test.ts에 상대 고르기의 실패 테스트를 쓴다
    - 마지막에 때린 것(`combat:attacked`, 몬스터 대상 `skill:meleeResult`, `skill:turnCooldownResult`)이 `opponentIds`의 첫째보다 먼저다. `기습`도 때린 것으로 센다
    - 때린 것이 죽어 후보에 없으면 `opponentIds`의 차례에서 첫 후보. 더 앞에 때린 것으로 거슬러 가지 않는다
    - 방에 없는 식별자와 `unkillable`은 건너뛴다. 빈 목록, 가려진 방(`obscured`), 방이 `null`, `fighting`이 거짓, `combat`이 `null`이면 빈 배열
    - 사람을 때린 `skill:meleeResult`는 상대를 고르는 데 쓰지 않는다
    - 같은 이름의 둘째는 `해적 2 공격`이다. 앞에 이야기 상대가 섞여도 추천의 이름 버튼과 번호가 같다
  - [x] T1.5 — fightButtons.test.ts에 둘째 버튼의 실패 테스트를 쓴다
    - 기술 일곱 가지마다 이름표(`해적 차기`)와 글. 빗나간 것(`succeeded: false`, `resisted`)도 센다
    - 주문은 `hit`, `failed`, `debuffed`마다 `해적에게 화염`과 대상의 `instanceId`
    - 기술과 주문 가운데 나중에 쓴 하나만
    - 세지 않고 그 앞의 것을 찾는 것: `기습`, `delivery`가 있는 `magic:cast`, `self`·`restored`·`buffed`·`mage-only`, 배우지 않은 주문, `group`이 `attack`이 아닌 주문, `targets`에 `creature`가 없는 주문, 배운 주문을 모름(`null`)
    - 버튼을 두지 않고 앞의 것으로 대신하지 않는 것: 도력을 알고 모자란 주문, 부를 수 없는 상대의 기술. 도력이 드는 도력과 같거나 모르면(`null`) 둔다
    - `session:entered`나 `session:resumed` 앞의 것은 상대를 고르는 데도, 둘째 버튼에도 쓰지 않는다
  - [x] T1.6 — fightButtons.ts에 fightButtonsFor를 구현한다
    ```ts
    type FightButton =
      | { readonly kind: 'attack'; readonly label: string; readonly instanceId: string }
      | { readonly kind: 'skill'; readonly label: string; readonly verb: SkillVerb; readonly text: string }
      | { readonly kind: 'spell'; readonly label: string; readonly spell: string; readonly instanceId: string }

    fightButtonsFor({ combat, room, knownSpells, mana, events }): readonly FightButton[]
    ```
    - `combat`이 싸우는 중이 아니면 이벤트를 훑기 전에 빈 배열을 돌려준다
    - 이벤트는 `readonly LoggedEvent[]`로 받고 뒤에서부터 본다. 진입 이벤트를 만나면 멈춘다
    - `commandLine/`의 다른 모듈처럼 `transport`에서는 타입만 가져온다. 입력을 바꾸지 않는다
    - 머리 주석에 상대와 둘째 버튼의 규칙, 진입 이벤트에서 멈추는 까닭을 적는다
- **Completion Criteria**:
  - [x] T1.1, T1.4, T1.5의 새 테스트가 구현 전에 실패한 것을 Story 보고서에 적었다
  - [x] `pnpm --filter client exec vitest run src/commandLine/commandText.test.ts src/commandLine/fightButtons.test.ts`가 exit 0이다
  - [x] 이미 있던 동작을 지키는 테스트 `pnpm --filter client exec vitest run src/commandLine`가 exit 0이고, 이 Story에서 기존 기대값을 고치지 않았다
  - [x] `grep -nE "from 'react'" packages/client/src/commandLine/fightButtons.ts`가 아무것도 출력하지 않고 exit 1이다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다
- **Done**: cb4672125d5ade4835d468bfd1989ce5a226595b
- **Commit**: `feat(client): 싸우는 상대와 되풀이할 기술을 정하는 규칙을 더한다`
  ```
  싸움 상태와 최근 이벤트로 공격 버튼과 마지막에 쓴 기술이나 공격 주문의 버튼을 정한다.
  상대는 이미 나와 싸우는 몬스터 가운데서만 고른다.
  ```

### [x] Story 2: 추천 줄의 싸움 버튼과 누름
- **Type**: tdd
- **Goal**: 터치 배치의 버튼 상태에서 `도망` 바로 뒤에 싸움 버튼을 그리고, 이어 누르면 거듭 보내며, 두드리던 손가락이 다른 명령을 보내지 않게 한다.
- **Tasks**:
  - [x] T2.1 — SuggestionBar.fight.test.tsx에 누름 규칙의 실패 테스트를 쓴다
    - `test/suggestionBar.testutil.tsx`의 `renderBar`, `tapAt`, `updateAt`, `scrollBar`, `enterAt`과 `alignClocks`를 쓴다. 견본은 `SuggestionBar.picked.test.tsx`와 `SuggestionBar.arrival.test.tsx`다
    - 차례: `도망`, `공격`, 둘째 버튼, 추천
    - 같은 버튼을 100ms 간격으로 이어 누르면 누를 때마다 보낸다. `detail`이 2여도 보낸다. 이름표의 상대만 바뀐 뒤에도 보낸다
    - Enter를 누르고 있어 거듭 난 keydown은 막는다. mousedown은 초점을 가져가지 않는다
    - 싸움 버튼을 누른 자리(24px 안)로 온 `봐`, `숨어`, `수련`, 둘째 버튼은 699ms까지 막고, 막은 누름부터 다시 잰다. 700ms를 쉬면 보낸다. 24px 밖의 `봐`와 `숨어`는 바로 보낸다
    - 줄을 밀어 둔 채 싸움 버튼을 누른 뒤 줄이 처음으로 돌아와 그 자리에 온 `도망`은 700ms 동안 막고, 막은 누름부터 다시 재지 않는다. 밀어 두지 않았거나 24px 밖이면 바로 보낸다
    - 둘째 버튼이 막 나타났거나, 종류가 바뀌었거나, 밀어 둔 줄이 처음으로 돌아가 옮겨지면 다른 자리에서 눌러도 700ms 동안 막는다. 마지막으로 누른 둘째 버튼이 남아 옮겨진 때는 바로 보내고, 그 뒤에 `봐`를 눌렀으면 막는다
    - `공격`은 막 나타난 때 바로 보낸다
    - `arriving`과 `blocksPress`가 막는 동안에는 두 버튼 모두 막는다
    - 싸움 버튼이 생기거나 사라지거나 둘째의 종류가 바뀌면 `scrollLeft`가 0이 되고, 상대만 바뀌면 그대로다
    - 싸움 버튼이 생겨 밀린 `수련`은 700ms 동안 막는다
  - [x] T2.2 — FightButtons.tsx에 버튼과 누름을 구현한다
    - `button` 요소. 모양은 `SuggestionBar.module.css`의 `button`과 `action`(공격, 기술), `cast`(주문)를 쓴다. `disabled`면 네이티브 `disabled`
    - `onMouseDown`의 기본 동작을 막고, `onKeyDown`은 `preventHeldEnter`
    - React의 `key`와 가드의 키는 `fightButtons.ts`의 `fightKeyOf`다. 종류와 기술이나 주문의 이름만 넣고 상대는 넣지 않는다. 추천의 키, `fixedKeyOf`와 겹치지 않는 머리말을 붙인다
    - 누른 순서는 Design Notes의 "누름 규칙을 얹는 자리"대로다. 가드는 `SuggestionBar`에서 함수로 받는다
  - [x] T2.3 — SuggestionBar.tsx의 가드와 줄에 싸움 버튼을 잇는다
    - 속성 `fight?: { buttons, onPress } | null`을 더한다. 주지 않으면 지금과 같다
    - `useLinePressGuard`, `useArrivals`, `drawnKeys`, `content`, `useOverflowFade`를 Design Notes대로 고친다
    - 머리 주석에 싸움 버튼의 자리와 막지 않는 것을 적는다
  - [x] T2.4 — App.fightButtons.test.tsx에 보이는 조건과 프레임의 실패 테스트를 쓴다
    - 견본은 `App.phoneKeyboard.test.tsx`다. `stubViewport(PHONE, { coarse: true })`에서 `combat:state`, `combat:attacked`, `skill:meleeResult`, `magic:cast`, `spellsEvent`, `statsEvent`를 흘린다
    - 프레임: `공격`은 `{ type: 'combat:attack', instanceId }`, 기술은 `skill:melee`나 `skill:turnCooldown`에 부름말, 주문은 `progress:cast`에 `instanceId`. 두 번 누르면 두 번 나간다
    - 기술은 로그에 명령 줄이 한 번 남고 줄임말을 거친다. 친 것과 같은 경로다
    - 누른 뒤에도 입력줄은 비어 있고 고른 말이 생기지 않으며 초점이 그대로다
    - 없는 때: 입력 상태, 글이 있음(`들쥐 `), 한 줄 대화, 글쓰기 칸, 품목 표에서 상품을 고름, 끊김. 공백뿐인 글이면 있다
    - 모르는 명령을 보낸 뒤에도 고쳐 쓴 글보다 앞에 있고, 누르면 그 추천이 물러난다
    - 키보드가 내려가 돌아온 줄과 대화가 끝난 직후에는 700ms 동안 막는다
    - 처치 뒤 같은 자리를 이어 눌러도 다른 명령이 나가지 않는다
    - 이미 있던 동작을 지키는 것(고치기 전에도 통과): 주된 입력이 마우스인 좁은 창과 넓은 화면에는 싸우는 중에도 싸움 버튼이 없다
  - [x] T2.5 — useFightButtons.ts를 만들어 InputArea와 GameScreen에 잇는다
    - `GameScreen`이 `snapshot.combat`과 `snapshot.events`를 `InputArea`로 넘긴다
    - 보이는 조건은 `touch`, 입력 상태가 아님, `!composing`, `picked === null`, 앞뒤 공백을 뗀 글이 빔이다. 맞지 않으면 규칙을 부르지 않는다. 결과는 `useMemo`로 둔다
    - 보내기: `공격`은 `actions.attack`, 주문은 `actions.cast`, 기술은 `commandLine.onSubmit(text)`. `presses.run`은 글과 초점을 바꾸므로 쓰지 않는다. 보내기 전에 `dismiss`를 부른다
    - `InputArea.tsx`와 `GameScreen.tsx`의 머리 주석에 한 줄씩 더한다
- **Completion Criteria**:
  - [x] T2.1과 T2.4의 새 테스트가 구현 전에 실패한 것을 Story 보고서에 적었다. 고치기 전에도 통과하는 테스트는 그렇다고 구분해 적었다
  - [x] `pnpm --filter client exec vitest run src/components/SuggestionBar.fight.test.tsx src/App.fightButtons.test.tsx`가 exit 0이다
  - [x] 이미 있던 동작을 지키는 테스트 `pnpm --filter client exec vitest run src/components/SuggestionBar src/App.phoneKeyboard src/App.phoneDialog src/App.castSuggestions src/App.classButtons src/App.unknownCommand`가 exit 0이고, 기존 기대값을 고치지 않았다
  - [x] `git diff --exit-code HEAD -- packages/client/src/transport packages/shared packages/server`가 exit 0이다(커밋 전에 확인)
  - [x] `wc -l packages/client/src/components/SuggestionBar.tsx packages/client/src/components/InputArea.tsx`에서 두 파일 모두 800줄 이하다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다
- **Done**: 50e87d78392755777a9b4d362d2f288186629ce7
- **Commit**: `feat(client): 터치 화면에서 싸우는 상대를 한 번에 다시 공격한다`
  ```
  싸우는 동안 도망 바로 뒤에 공격 버튼과 마지막에 쓴 기술이나 주문의 버튼을 둔다.
  버튼이 나타나거나 사라진 자리를 이어 두드려도 다른 명령을 보내지 않는다.
  ```

### [x] Story 3: 싸우지 않을 때 `도망`을 흐리게 둔다
- **Type**: tdd
- **Goal**: 터치 배치에서 싸우지 않는 것이 확실하면 `도망`이 흐리고 누름을 버리며, 초점과 자리는 그대로다.
- **Tasks**:
  - [x] T3.1 — App.fleeButton.test.tsx에 도망의 세 상태의 실패 테스트를 쓴다
    - `fighting: false`: `aria-disabled="true"`이고 `disabled` 속성은 없다. 손가락, 마우스, Enter로 눌러도 `combat:flee`가 나가지 않고 모르는 명령의 추천도 물러나지 않는다
    - `도망`에 초점을 둔 채 상태가 참에서 거짓으로 바뀌어도 초점이 남는다. 다시 참이 되면 바로 눌린다
    - 글이 있는 때, 한 줄 대화와 글쓰기 중에도 같다
    - 이미 있던 동작을 지키는 것(고치기 전에도 통과): `null`과 `true`이면 `aria-disabled`가 없고 나간다. 끊기면 네이티브 `disabled`다. 마우스로 쓰는 좁은 창과 넓은 화면은 `fighting: false`여도 나간다. 글로 친 `도망`은 나간다
  - [x] T3.2 — cannotFlee와 도망의 흐림을 구현한다
    - `commandLine/fightButtons.ts`에 `cannotFlee(combat)`를 둔다. `null`이 아니고 `fighting`이 거짓일 때만 참이다
    - `InputArea`가 `touch && cannotFlee(combat)`를 `SuggestionBar`의 선택 속성 `fleeOff`로 넘긴다. `FixedButton`은 `aria-disabled={off || undefined}`로 두고 누름을 버린다
  - [x] T3.3 — SuggestionBar.module.css에 흐린 도망의 모양을 더한다
    - `.button[aria-disabled='true']`의 테두리, 바탕, 글자색, 커서를 `styles/base.css`의 `button:disabled`와 같은 토큰으로 두고, `:hover`에서 `filter: none`. 폭, 높이, 여백은 바꾸지 않는다
  - [x] T3.4 — SuggestionBar.tsx 머리 주석의 도망 설명을 고친다
    - "교전 중인지는 서버만 알아 늘 쓸 수 있게 두고"를 터치 배치의 규칙과 모를 때의 규칙으로 바꾼다
- **Completion Criteria**:
  - [x] T3.1의 `fighting: false` 테스트가 구현 전에 실패한 것을 Story 보고서에 적었다
  - [x] `pnpm --filter client exec vitest run src/App.fleeButton.test.tsx`가 exit 0이다
  - [x] 이미 있던 동작을 지키는 테스트 `pnpm --filter client exec vitest run src/components/SuggestionBar src/App`이 exit 0이고, 기존 기대값을 고치지 않았다
  - [x] `grep -n '교전 중인지는 서버만' packages/client/src/components/SuggestionBar.tsx`가 아무것도 출력하지 않고 exit 1이다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다
- **Done**: c47a9f45f261f478f1b0d69828b21dbb3169a0cc
- **Commit**: `feat(client): 터치 화면에서 싸우지 않을 때 도망을 흐리게 둔다`
  ```
  누를 수 없는 도망을 서버에 보내지 않는다. 싸움 상태를 모르면 지금처럼 누를 수 있다.
  초점을 잃지 않게 disabled 대신 aria-disabled로 둔다.
  ```

### [x] Story 4: 터치 화면의 e2e
- **Type**: tdd
- **Goal**: 실제 브라우저의 레이아웃에서 버튼의 자리와 크기, 같은 자리의 연타를 확인한다.
- **Tasks**:
  - [x] T4.1 — 손가락 도우미를 e2e/touchPress.ts로 옮겨 함께 쓴다
    - `e2e/phoneKeyboard.spec.ts`의 `expectTouchable`과 `pressTwice`를 동작을 바꾸지 않고 옮긴다
  - [x] T4.2 — e2e/fightButtons.spec.ts에 자리와 크기를 본다
    - `hasTouch: true`와 `serveGame`을 쓰고, 진입 뒤 `combat:state`를 보낸다
    - 390×664에서 글자 크기 `보통`과 `더 크게`마다: `도망`과 `들쥐 공격`이 스크롤 없이 함께 보이고 44px 이상이며, `도망`의 오른쪽 끝이 `공격`의 왼쪽 끝을 넘지 않는다. `공격`의 오른쪽 끝이 줄의 흐린 24px 밖에 있다
    - 싸우지 않을 때(`fighting: false`)와 싸울 때 `도망`의 상자(`rectOf`)가 같다. 흐린 `도망`을 두드려도 프레임이 없다. Playwright의 `tap()`은 `aria-disabled`인 버튼을 기다리므로 `page.touchscreen.tap`으로 자리를 누른다
  - [x] T4.3 — e2e/fightButtons.spec.ts에 같은 자리의 연타를 본다
    - `공격`의 가운데를 `pressTwice`로 누르면 `{ type: 'combat:attack', instanceId: 'm1' }`이 두 번 나간다
    - 처치: `serveGame`의 `keep`에서 `combat:attack`을 받는 즉시 `들쥐`가 없는 방과 `fighting: false`를 보낸다. 페이지 안의 `page.evaluate` 하나로 같은 자리에 `detail`이 1인 click을 100ms마다 15번 보내, 러너가 느려도 간격이 700ms를 넘지 않게 한다. 싸움 버튼이 사라진 것과 `combat:attack` 말고 나간 프레임이 없는 것을 단언한다
    - 막힌 것임을 확인한다: `RAPID_PRESS_MS + 100`을 쉰 뒤 같은 자리를 누르면 다른 프레임이 하나 나간다
  - [x] T4.4 — 새 e2e가 규칙 없이 실패하는지 확인하고 되돌린다
    - 앞의 Story가 이미 구현했으므로, `InputArea`가 `fight`를 넘기지 않게 잠시 바꾸면 T4.2가, 싸움 버튼의 `note`를 잠시 빼면 T4.3의 처치 테스트가 실패하는 것을 본다. 두 변경은 되돌린다
  - [x] T4.5 — 기존 e2e를 돌려 도망을 쓰는 스펙이 그대로인지 확인한다
    - 고칠 스펙은 없다. `hasTouch`를 쓰는 스펙은 `phoneKeyboard`, `connectionPlug`, `regionMapPhone` 셋이고 모두 가짜 서버라 `combat:state`가 오지 않아 `combat`이 `null`이다. compose 스택으로 도는 스펙은 좁은 폭이어도 주된 입력이 마우스라 터치 배치가 아니다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec playwright test e2e/fightButtons.spec.ts`가 exit 0이다
  - [x] T4.4에서 본 실패를 Story 보고서에 적었고, `git diff --exit-code HEAD -- packages/client/src`가 exit 0이다(커밋 전에 확인)
  - [x] 이미 있던 동작을 지키는 `pnpm --filter client exec playwright test e2e/phoneKeyboard.spec.ts e2e/connectionPlug.spec.ts e2e/regionMapPhone.spec.ts e2e/suggestionBar.spec.ts e2e/overflowFade.spec.ts e2e/composeBox.spec.ts e2e/spellDrawer.spec.ts e2e/textSize.spec.ts e2e/classButtons.spec.ts`가 exit 0이다
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm knip`이 모두 exit 0이다
- **Done**: 69dfc90b5af49e4cb011b618afcad2345cff0863
- **Commit**: `test(client): 터치 화면의 싸움 버튼을 실제 브라우저에서 확인한다`

### [ ] Story 5: 문서
- **Type**: config
- **Goal**: 디자인과 참조 문서가 싸움 버튼, `도망`의 새 규칙, 바뀐 모듈과 맞는다.
- **Tasks**:
  - [ ] T5.1 — DESIGN.md의 추천 버튼 절을 고친다
    - 첫 표에 싸우는 중의 줄(터치 배치, 빈 입력줄, `해적 공격`과 `해적 차기`나 `해적에게 화염`)을 더하고, 바로 보내는 버튼의 문장에 `공격`과 주문은 바로, 기술은 글로 보낸다고 적는다
    - `도망`: 터치 배치에서 싸우지 않는 것이 확실하면 못 쓰는 버튼의 모양이고 자리와 크기는 그대로다. 모르면 누를 수 있다
    - 스크롤이 처음으로 돌아가는 때와, 두드리던 손가락을 막는 때의 목록에 싸움 버튼을 더한다. `공격`은 막 나타나도 막지 않는다
    - "아직 만들지 않은 추천"의 교전 중 줄에는 `약병 마셔`만 남긴다
    - "동작"의 `교전 중` 표시와 "지금 데이터와의 차이"는 이 토픽의 범위가 아니므로 고치지 않는다
  - [ ] T5.2 — transport-shell.md의 추천과 입력줄 여닫기 절을 고친다
    - "추천": 버튼의 종류 표, 고정 버튼의 `도망`, 싸움 버튼의 보이는 조건과 상대와 둘째 버튼의 규칙, 모르는 명령을 물리는 버튼, 막 옮겨 온 `수련`과 `잠력격발`의 자리, 스크롤을 돌리는 때
    - "터치 화면의 입력줄 여닫기": 표의 추천 줄, "두드리던 손가락"의 표와 머리말. 둘째 버튼이 막 온 때의 규칙은 키보드로 누른 것도 막는다고 적는다
    - "알려진 한계": 상태가 최대 1초 늦는 것, 로그의 상한에서 밀려난 기술, 실기기에서 확인하지 않은 연타의 느낌
    - Decisions: `도망` 줄의 까닭("교전 중인지를 클라이언트가 알 수 없다")을 고치고, 스펙 4절의 결정 여섯 줄을 옮긴다
  - [ ] T5.3 — transport-shell.md의 모듈 요약 줄을 하나씩 맞춘다
    - 고치는 줄: `combatState.ts`("아직 이 값을 쓰는 화면은 없다"를 지우고 쓰는 곳을 적는다), `commandText.ts`, `suggestions.ts`·`suggestionTargets.ts`, `GameScreen.tsx`, `InputArea.tsx`, `SuggestionBar.tsx`
    - 새 줄: `commandLine/fightButtons.ts`, `components/FightButtons.tsx`·`useFightButtons.ts`, `e2e/fightButtons.spec.ts`
  - [ ] T5.4 — combat.md의 본인의 싸움 상태 알림에 쓰는 화면을 적는다
    - 터치 배치의 추천 줄이 `도망`과 싸움 버튼에 쓴다는 것과 `transport-shell.md`의 링크
  - [ ] T5.5 — 바뀐 모듈의 머리 주석이 문서와 맞는지 확인한다
    - `commandText.ts`, `fightButtons.ts`, `FightButtons.tsx`, `useFightButtons.ts`, `SuggestionBar.tsx`, `InputArea.tsx`, `GameScreen.tsx`. 어긋난 주석만 고친다
- **Completion Criteria**:
  - [ ] `grep -n '아직 이 값을 쓰는 화면은 없다' docs/specs/transport-shell.md`가 아무것도 출력하지 않고 exit 1이다
  - [ ] `grep -n '교전 중인지를 클라이언트가 알 수 없다' docs/specs/transport-shell.md`가 아무것도 출력하지 않고 exit 1이다
  - [ ] `grep -nE 'fightButtons\.ts|FightButtons\.tsx|useFightButtons\.ts|fightButtons\.spec\.ts' docs/specs/transport-shell.md`가 네 파일을 모두 출력한다
  - [ ] `grep -nF '| 비어 있음, 교전 중 | `약병 마셔` | 4단계 |' DESIGN.md`가 한 줄을 출력한다
  - [ ] combat.md의 "본인의 싸움 상태 알림"에 `transport-shell.md` 링크가 있다
  - [ ] 스펙 3.5의 세 항목, T5.3의 줄, T5.5의 모듈 일곱 개의 머리 주석을 하나씩 대조해 Story 보고서에 적었다
  - [ ] `git diff --check HEAD`가 exit 0이고, `pnpm lint`와 `pnpm type-check`가 exit 0이다
- **Commit**: `docs(specs): 싸우는 중의 버튼과 도망의 규칙을 적는다`

## Risks

| 위험 | 대응 |
|---|---|
| 누름 가드를 고치다 주문, 고른 말, `수련`의 연타 규칙이 바뀐다 | `fight`를 주지 않으면 새 갈래에 들지 않게 하고, 기존 `SuggestionBar.*.test.tsx`의 기대값을 고치지 않고 통과시킨다 |
| 상대가 바뀌어 `공격`의 폭이 줄면 같은 자리에 둘째 버튼이 온다. 키가 그대로라 막 온 것으로 잡히지 않는다 | 누른 자리의 규칙이 키가 다른 싸움 버튼도 막는다(T2.1에서 확인) |
| 이벤트가 올 때마다 로그를 거슬러 훑는다 | 최대 200건이고, 터치 배치에서 싸우며 입력줄이 빈 동안에만 훑는다 |
| e2e의 연타 간격이 느린 러너에서 700ms를 넘는다 | 페이지 안에서 한 번에 두드린다(T4.3) |
