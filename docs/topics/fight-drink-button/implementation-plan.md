# Implementation Plan: fight-drink-button

## Overview

터치 배치에서 싸우는 동안, 마지막에 마신 약과 이름이 같은 마실 것이 소지품에 있으면 싸움 버튼의 끝에 `<약 이름> 마셔`를 둔다. 누르면 소지품 패널의 `마셔`와 같은 프레임과 명령 줄이 나가고, 보낸 뒤 700ms 안의 `마셔`는 버린다. 웹 클라이언트만 바꾸며 서버, 프로토콜, `PROTOCOL_VERSION`은 그대로다.

Story는 셋이고 1 → 2 → 3 순서로 한다. 거듭 누름을 막는 규칙을 먼저 넣고(1), 그다음에 버튼을 화면에 내놓는다(2). 그래서 어느 커밋에서도 이어 누른 만큼 약을 쓰는 버튼이 보이지 않는다.

## Spec Reference

> Based on: `docs/topics/fight-drink-button/spec.md`

| 스펙 | Story |
|---|---|
| §3.1의 버튼 종류와 키, §3.2의 누르면 부르는 함수, §3.3, §3.4의 글자색 | 1 |
| §3.1의 무엇을 보일지, §3.2의 소지품 넘기기, §3.4의 줄 | 2 |
| §3.5 시험 | `SuggestionBar.fight.test.tsx`는 1, 나머지는 2 |
| §3.6 문서, §6의 알려진 한계 | 3 |

공통 규칙:

- **새 시험은 먼저 실패를 확인한다.** 구현을 고치기 전의 코드에서 실행해, 새 단언이 걸려 실패하는 것을 본 뒤 구현한다. 고치기 전에도 통과하는 보존용 단언은 그렇다고 적는다.
- **Vitest는 없는 경로가 섞여도 나머지가 통과하면 exit 0이다.** 완료 기준에 적은 시험 파일 수(`Test Files`)도 확인한다. Vitest는 타입을 보지 않으므로 타입은 `pnpm type-check`로 본다.
- **prettier는 그 Story에서 고친 `packages/` 아래의 파일에만 돌린다.** `docs/`와 `DESIGN.md`는 넣지 않는다.
- **가짜 서버 e2e는 5173 포트의 Vite를 재사용한다.** 다른 작업 폴더의 Vite가 떠 있으면 그 코드를 시험하게 된다. 돌리기 전에 `lsof -nP -iTCP:5173 -sTCP:LISTEN`이 아무것도 내지 않거나 이 작업 폴더의 것인지 확인한다.
- **로컬에서 돌리지 않는 e2e**: dev DB를 초기화하는 `layout`, `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`, `channelFilter`, `characterSelect`, `clientBundle`, `commandLog`, `leakCheck`, `transport`는 CI에 맡긴다. 약을 마시는 것은 `itemUse`뿐이고 터치 화면도 싸움도 아니다. 터치 화면을 켜는 파일은 없어 이 변경으로 깨질 단언이 없다.
- **함께 진행 중인 `shop-item-kinds`가 고치는 곳을 건드리지 않는다.** `DESIGN.md`의 「로그 안의 표」와 「지금 데이터와의 차이」, `transport-shell.md`의 「로그 안의 표」와 품목 표의 결정, `test/optionsTable.testutil.tsx`, `test/serverEventSamples.item.testutil.ts`가 그렇다. 고칠 곳은 행 번호 대신 문구나 제목으로 찾는다.
- **실기기 확인은 할 수 없다.** 화면 폭은 Playwright의 화면 크기로 확인한다.

## Story List

### [x] Story 1: 마셔 버튼의 종류와 거듭 누름을 막는 규칙을 둔다

- **Type**: tdd
- **Goal**: 추천 줄이 `마셔` 버튼을 받으면 그리고, 보낸 뒤 700ms 안의 누름을 버린다. `fightButtonsFor`는 아직 이 버튼을 내지 않아 화면은 바뀌지 않는다.
- **Tasks**:
  - [x] T1.1 — SuggestionBar.fight.test.tsx에 마셔의 실패하는 시험을 쓴다
    - 버튼 객체를 직접 넘긴다. `{ kind: 'drink', label: '회복수 마셔', name: '회복수', objectId: 'p1' }`. `renderFight`의 기본 버튼은 바꾸지 않는다. 파일은 지금 598줄이고 800줄을 넘기지 않는다.
    - 거듭 누름: 5000ms에 보내고 5100ms와 5699ms에는 나가지 않으며 5700ms에는 나간다. 5000ms부터 100ms마다 6400ms까지 두드리면 세 번(5000, 5700, 6400) 나간다. 막은 누름부터 다시 재지 않는 것을 이것으로 본다.
    - 키보드(`enterAt`)로 이어 누른 것도 같다.
    - 기억: `마셔`(5000ms) → 입력줄에 글이 생겨 버튼이 사라짐(5100ms) → 글이 비어 돌아옴(5200ms) → 다른 자리(`FAR`)에서 누른 5300ms에는 나가지 않고 5700ms에는 나간다. `text`를 함께 바꿔야 한다. 글이 그대로면 막 온 버튼의 규칙이 먼저 막아 이 규칙을 보지 못한다. 돌아온 약의 이름이 다른 경우도 같은 방법으로 본다.
    - 막힌 뒤 옮겨짐: 5000ms에 보내고 5100ms에 막힌 뒤, 5150ms에 상대의 이름이 바뀌어 `마셔`가 밀려도 5700ms에 나간다.
    - 그 반대: 5000ms에 `마셔`, 5100ms에 `FAR`의 `봐`, 5200ms에 막힌 `마셔`, 5250ms에 자리가 밀리면 5710ms의 `마셔`는 나가지 않는다.
    - 막은 누름의 자리: 5000ms에 보내고 5600ms에 막힌 뒤 5650ms에 싸움 버튼이 모두 사라지면, 같은 자리의 `봐`는 5750ms에 나가지 않는다. 첫 누름에서 700ms가 지난 때라 막은 누름을 적어야만 막힌다.
    - 보존용: 막 나타난 것과 둘째 버튼이 생겨 밀린 것을 700ms 막음, `공격`과 `마셔`가 24px 안에서 서로 막힘, 상대가 사라져 `공격`을 두드리던 자리로 온 `마셔`를 막음, `마셔`가 막히는 동안에도 `공격`은 누를 때마다 나감, 미연결이면 `disabled`이고 눌러도 나가지 않음.
  - [x] T1.2 — FightButton에 drink 종류와 키를 더한다
    - `packages/client/src/commandLine/fightButtons.ts`: 스펙 §3.1의 형식을 더하고, `fightKeyOf`는 `JSON.stringify(['fight', 'drink', 이름])`을 돌려준다. `objectId`는 키에 넣지 않는다.
    - 기존 시험의 도우미 `again`(`SuggestionBar.fight.test.tsx`)은 기술이 아닌 버튼에 `instanceId`를 더한다. 종류가 늘어 타입 오류가 나면 `공격`과 주문에만 더하게 좁힌다. 글자색을 가르는 `FightButtons.tsx`의 `button.kind === 'spell'`은 그대로 두면 `마셔`가 `--color-action`이 된다.
  - [x] T1.3 — 보낸 싸움 버튼의 기억을 훅 하나로 모은다
    - 새 파일 `packages/client/src/components/useSentFight.ts`. `SuggestionBar`의 `lastFight`를 옮기고 아래를 더한다. `SuggestionBar`에서 부르므로 `FightButtons`가 그리는 것이 없어도 남는다.
      ```ts
      /** 줄의 onClickCapture가 부른다. */
      forget: () => { cleared.current = lastFight.current; lastFight.current = null }
      noteSent: (key) => { lastFight.current = key }
      /** 약을 보낸 지 700ms가 안 됐으면 참. 아니면 이때를 보낸 때로 적는다. 막은 누름부터 다시 재지 않는다. */
      blocksDrink: (key, at) => {
        if (at - drankAt.current >= RAPID_PRESS_MS) { drankAt.current = at; return false }
        if (cleared.current === key) lastFight.current = key
        return true
      }
      ```
    - `drankAt`의 처음 값은 `-Infinity`다.
    - **막힌 거듭 누름에서는 `lastFight`를 누르기 전 값으로 되돌린다. 단 그 값이 이 버튼의 키일 때만이다.** 비운 채로 두면 두드리는 동안 자리만 밀린 `마셔`가 막 온 것이 되고, 그 규칙은 막은 누름부터 다시 재므로 쉬지 않고 두드리면 영영 나가지 않는다. 스펙 §3.3의 예외와 "700ms마다 한 번 나간다"에 어긋난다. 반대로 늘 이 키를 적으면 `봐`를 사이에 누른 뒤에도 예외를 받아, 다른 것을 두드리던 자리로 밀려온 `마셔`가 나갈 수 있다.
  - [x] T1.4 — FightButtons의 판정 순서에 거듭 누름을 넣는다
    - `packages/client/src/components/FightButtons.tsx`: `FightPressGuard`에 `blocksDrink: (key: string, at: number) => boolean`을 더한다. 이 객체를 만드는 곳은 `SuggestionBar.tsx` 하나다.
    - 순서는 다음과 같다. 앞의 것이 막으면 뒤의 것은 하지 않는다.

      | 순서 | 하는 일 | 막히면 |
      |---|---|---|
      | 1 | `blocks`: 다른 것을 두드리던 자리, 저절로 바뀐 줄 | 지금처럼 그 누름부터 다시 잰다. 자리를 새로 적지 않는다 |
      | 2 | `note`: 누른 자리를 적는다 | 막지 않는다 |
      | 3 | `pressArrival`: 막 온 버튼(`공격`은 빼고) | 지금처럼 그 누름부터 다시 잰다. `lastFight`는 비운 채로 둔다 |
      | 4 | `blocksDrink`: `마셔`만 | 다시 재지 않는다. `lastFight`는 T1.3대로 되돌린다 |
      | 5 | `noteSent`, `onPress` | |

    - 시각은 `event.timeStamp`를 쓴다.
  - [x] T1.5 — useFightButtons가 누른 약을 activateItem으로 보낸다
    - `packages/client/src/components/useFightButtons.ts`: `actions`의 `Pick`에 `'activateItem'`을 더하고, `send`의 `switch`에 `drink`를 더해 `actions.activateItem('drink', button.objectId)`를 부른다.
    - `send`는 돌려주는 값이 없어 `drink`를 빠뜨려도 `type-check`가 잡지 못한다. 나가는 프레임은 Story 2의 `App` 시험이 본다.
  - [x] T1.6 — 규칙이 달라진 주석을 고친다
    - `FightButtons.tsx`의 머리 주석(이어 누른 click도 누를 때마다 보낸다, 둘째 버튼은 막 온 때의 누름을 보내지 않는다), `SuggestionBar.tsx`의 머리 주석(같은 버튼을 이어 누른 것은 막지 않고, 둘째 버튼도 보내지 않는다)과 `lastFight`를 설명하는 주석, `useFightButtons.ts`의 머리 주석(무엇을 식별자로 보내는지).
- **Completion Criteria**:
  - [x] T1.1의 거듭 누름, 키보드, 기억, 옮겨짐 둘, 막은 누름의 자리 가운데 구현 전 코드에서 실패한 것을 확인했고, 구현 전에도 통과한 것은 보존용이라고 적었다
  - [x] 구현한 뒤 다음을 하나씩 잠시 바꾸면 해당 시험이 실패하는 것을 확인하고 되돌렸다: 막을 때 `lastFight`를 되돌리지 않음, 막을 때 늘 `noteSent`를 부름, `blocksDrink`를 `note`보다 먼저 부름, 막을 때 `drankAt`을 다시 적음
  - [x] `pnpm --filter client exec vitest run src/components/SuggestionBar.fight.test.tsx src/components/SuggestionBar.fixedArrival.test.tsx src/components/SuggestionBar.marks.test.tsx src/components/SuggestionBar.more.test.tsx src/commandLine/fightButtons.test.ts src/App.fightButtons.test.tsx`가 시험 파일 6개를 돌리고 exit 0이다
  - [x] `git diff --stat HEAD -- packages/client/src/commandLine/fightButtons.test.ts packages/client/src/App.fightButtons.test.tsx packages/client/src/components/pressOnce.ts`가 커밋 전에 아무것도 내지 않는다(보이는 버튼과 간격이 그대로다)
  - [x] `wc -l packages/client/src/components/SuggestionBar.tsx packages/client/src/components/SuggestionBar.fight.test.tsx`의 두 파일이 각각 800줄 이하다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다
  - [x] `pnpm exec prettier --check <이 Story에서 고친 packages 아래 파일>`이 exit 0이다
- **Done**: 6afa441fa8c6228b633463e39dc5b4e74676d022
- **Commit**: `feat(client): 추천 줄의 마셔를 700ms에 한 번만 보내게 한다`
  ```
  싸움 버튼에 약을 마시는 종류를 더하고, 보낸 뒤 700ms 안의 누름을
  버린다. 약은 누를 때마다 줄어들어 다른 싸움 버튼처럼 이어 보내면 안
  된다. 막은 누름부터 다시 재지 않고, 누른 자리는 적는다.

  아직 이 버튼을 내놓는 곳이 없어 화면은 그대로다.
  ```

### [x] Story 2: 싸우는 동안 마지막에 마신 약의 버튼을 보인다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 조건이 맞으면 싸움 버튼의 끝에 `<약 이름> 마셔`가 있고, 누르면 소지품 패널의 `마셔`와 같은 것이 나간다. Story 1이 먼저 있어야 한다.
- **Tasks**:
  - [x] T2.1 — fightButtons.test.ts에 보일 약의 실패하는 시험을 쓴다
    - `World`에 `inventory`를 더하고 기본값은 `null`로 둔다. 그러면 기존 기대값은 그대로다. `fightButtonsFor`를 직접 부르는 두 곳(`방을 모르면 버튼이 없다`, `이벤트를 훑지 않고 빈 배열이다`)에도 넣는다. 이벤트를 훑지 않는 시험에는 마실 것이 든 소지품을 주어, 싸우지 않으면 소지품이 있어도 비는 것을 본다.
    - 있다: 마신 것과 이름이 같은 마실 것이 있으면 `공격` 뒤, 기술이나 주문이 있으면 그 뒤다. 이름표는 이름 전체다.
    - 고르는 것: 착용한 것, `useVerb`가 `read`이거나 없는 것, 이름의 앞부분만 같은 것은 건너뛰고 첫째를 고른다. 첫 병이 없어지면 같은 이름의 둘째 병의 `objectId`가 되고 `fightKeyOf`는 그대로다.
    - 마지막에 마신 것: `read`는 세지 않고 그 앞의 `drink`를 찾는다. 나중에 마신 약이 소지품에 없으면 그 앞에 마신 약이 있어도 버튼이 없다. 남이 마신 `item:observed`는 세지 않는다.
    - 경계: `session:entered`와 `session:resumed` 앞의 것은 쓰지 않는다. 소지품이 `null`이거나 마신 적이 없으면 없다.
    - 상대가 보이지 않음: `opponents`가 비었을 때, 상대가 방에 없을 때, 가려진 방, `room: null`에서 `마셔` 하나만 있다.
    - 없는 쪽의 단언은 고치기 전에도 통과하는 보존용이다.
  - [x] T2.2 — App.fightButtons.test.tsx에 보내기와 없는 때의 시험을 쓴다
    - `fightLabels`가 거르는 이름에 `마셔`를 더한다. 약의 이름은 `푸른 회복수`로 하고 `p1`, `p2` 두 병을 둔다. 기존 `renderFight`에 `inventorySnapshotEvent`와 `item:consumed`를 넘기면 막 온 동안이 지난 화면이 된다.
    - 누르면 `{ type: 'item:drink', objectId: 'p1' }`이 나가고 명령 줄은 `푸른 마셔`다. 소지품 패널을 열어 첫 병의 `마셔`를 누른 프레임과 명령 줄도 같은지 견준다. 패널을 여는 법은 `App.selfPanelTapGuard.test.tsx`의 `pickMenu('소지품')`을 따른다.
    - 100ms 뒤에 다시 누르면 나가지 않는다. `p1`이 `inventory:removed`로 빠지고 700ms가 지난 뒤 누르면 `p2`가 나간다. 마지막 병이 빠지면 버튼이 사라진다.
    - 눌러도 입력줄의 글과 초점이 그대로이고, 모르는 명령 뒤의 추천은 물러난다.
    - 보이는 상대가 없는 싸움에서는 `도망` 바로 뒤에 `마셔`가 온다.
    - 글이 있을 때, 품목 표에서 상품을 고른 때, 입력하는 동안, 한 줄 대화와 글쓰기 중, 끊긴 때, 터치 배치가 아닌 세 화면에는 없다. 이 단언은 보존용이므로, 먼저 같은 이벤트로 버튼이 있는 것을 보거나 `봐`가 있는 것을 함께 본다.
  - [x] T2.3 — fightButtonsFor가 소지품을 받아 마셔를 끝에 둔다
    - `packages/client/src/commandLine/fightButtons.ts`: `FightButtonInput`에 필수 필드 `inventory: InventoryState | null`을 더한다. 마신 약의 이름은 `findLatest`로 찾고, `InventoryState`에서 첫 물건을 고르는 함수를 따로 둔다.
    - 상대가 없다고 바로 빈 배열을 돌려주지 않는다. 상대의 버튼(없으면 빈 배열) 뒤에 `마셔`를 붙인다. `combat?.fighting !== true`의 이른 반환은 맨 앞에 남긴다.
    - 머리 주석의 "최대 둘이다"와 `fightButtonsFor` 위의 "보이는 상대가 없으면 비어 있다"를 고치고, 마신 약만 보이는 까닭을 적는다.
  - [x] T2.4 — useFightButtons와 InputArea가 소지품을 넘긴다
    - `useFightButtons.ts`: `inventory`를 받아 `fightButtonsFor`와 `useMemo`의 의존 목록에 넣는다.
    - `InputArea.tsx`: 이미 있는 `inventory` prop을 `useFightButtons`에 넘긴다. `events` prop의 주석에 마지막에 마신 약을 더한다.
    - 필수 필드라 빠뜨린 곳은 `type-check`가 알린다. `fightButtonsFor`를 부르는 곳은 `useFightButtons.ts`와 `fightButtons.test.ts`뿐이고, `useFightButtons`를 부르는 곳은 `InputArea.tsx`뿐이다.
  - [x] T2.5 — 가짜 서버 e2e로 자리와 크기, 누름을 확인한다
    - `packages/client/e2e/fightButtons.spec.ts`: `enter`가 화면 크기를 받게 하고 기본값은 `PHONE`으로 둔다. 폭 320px은 `screenFit.ts`의 `NARROW_PHONE`을 쓴다.
    - 폭 320px과 390px마다: `FIGHT`를 보내고 `도망`과 `공격`의 상자를 잰다. 소지품 스냅샷, `차기`의 결과(`COMBAT_EVENT_SAMPLES`의 `skill:meleeResult`를 들쥐와 `kick`으로 바꾼 것), `item:consumed`를 보낸 뒤 두 상자가 그대로이고 둘 다 스크롤 없이 보인다.
    - 320px에서는 `마셔`가 처음에 다 보이지 않는 것(`not.toBeInViewport({ ratio: 1 })`)을 먼저 본다. 두 폭 모두 `expectTouchable`로 밀어서 누를 수 있고 높이가 44px 이상인지 본다.
    - `pause`로 막 온 동안을 보낸 뒤 `pressTwice`로 누르면 `{ type: 'item:drink', objectId }`가 한 번만 나간다.
  - [x] T2.6 — 기존 시험에서 버튼이 느는 곳과 낡은 설명을 고친다
    - 찾아본 결과 `item:consumed`와 마실 것을 함께 두고 싸우는 기존 시험은 없다. `App.itemUse.test.tsx`, `e2e/selfPanelTapGuard.spec.ts`, `e2e/textSize.spec.ts`는 싸우지 않고, `App.suggestionCues.test.tsx`, `App.fleeButton.test.tsx`, `App.engagedState.test.tsx`, `e2e/engagedState.spec.ts`는 약을 마시지 않는다. 기존 기대값은 고치지 않는다.
    - `packages/client/e2e/engagedState.spec.ts`의 `UNSEEN_FIGHT` 주석("추천 줄에 싸움 버튼이 더해지지 않는다")에 마신 약이 없어 그렇다고 적는다.
- **Completion Criteria**:
  - [x] T2.1, T2.2, T2.5에서 버튼이 있다고 보는 단언이 구현 전 코드에서 실패하는 것을 확인했고, 없다고 보는 단언은 보존용이라고 적었다
  - [x] `pnpm --filter client exec vitest run src/commandLine/fightButtons.test.ts src/App.fightButtons.test.tsx src/App.fleeButton.test.tsx src/App.suggestionCues.test.tsx src/App.engagedState.test.tsx src/App.itemUse.test.tsx src/components/SuggestionBar.fight.test.tsx`가 시험 파일 7개를 돌리고 exit 0이다
  - [x] `pnpm --filter client exec playwright test e2e/fightButtons.spec.ts --workers=3`이 exit 0이고 320px과 390px의 새 시험이 실행된다
  - [x] `pnpm --filter client exec playwright test e2e/engagedState.spec.ts e2e/phoneKeyboard.spec.ts e2e/suggestionBar.spec.ts e2e/suggestionCues.spec.ts e2e/selfPanelTapGuard.spec.ts --workers=3`이 exit 0이다
  - [x] `grep -rn '최대 둘' packages/client/src --include='*.ts' --include='*.tsx'`가 아무것도 내지 않고 exit 1이다
  - [x] `git diff --name-only HEAD -- packages/server packages/shared`가 커밋 전에 아무것도 내지 않는다
  - [x] `git diff --stat HEAD -- packages/client/src/useGameActions.ts packages/client/src/components/InventoryPanel.tsx`가 커밋 전에 아무것도 내지 않는다(소지품 패널의 `마셔`가 그대로다)
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다
  - [x] `pnpm exec prettier --check <이 Story에서 고친 packages 아래 파일>`이 exit 0이다
- **Done**: f90701506619733d152724c03f1ec552a9e03686
- **Commit**: `feat(client): 싸우는 동안 마지막에 마신 약의 마셔를 추천한다`
  ```
  터치 배치의 싸움 버튼 끝에 마지막에 마신 것과 이름이 같은 약을 둔다.
  클라이언트는 약의 효과를 모르므로 사람이 고른 적 없는 약은 내놓지
  않는다. 보이는 상대가 없어도 싸우는 중이면 있다.
  ```

### [ ] Story 3: 기준 문서에 마셔 버튼을 적는다

- **Type**: config
- **Goal**: `DESIGN.md`와 `docs/specs/`가 셋째 싸움 버튼과 그 누름의 규칙을 적고, 만들지 않은 추천의 표가 없다. Story 1과 2가 먼저 있어야 한다.
- **Tasks**:
  - [ ] T3.1 — DESIGN.md의 추천 버튼 절을 고친다
    - 첫 문단: 입력줄을 거치지 않고 바로 보내는 것에 `마셔`를 더한다.
    - 추천 표의 `비어 있음, 싸우는 중(터치 배치만)` 줄: 끝에 `회복수 마셔`를 더한다. 보이는 상대가 없으면 `마셔`만 있다.
    - 스크롤 문단: 둘째 버튼의 종류가 바뀐 때뿐 아니라 `마셔`가 생기거나 사라지거나 약이 바뀐 때도 처음으로 돌아간다.
    - *싸움 버튼* 설명: 마지막에 마신 약만 보이는 것, 놓는 곳, 이어 누르면 700ms에 한 번 나가는 것. "누른 뒤에도 같은 자리에 남아 이어 누를 수 있다"가 `마셔`에도 누를 때마다 나간다는 뜻으로 읽히지 않게 한다.
    - 700ms 동안 막는 목록: "같은 버튼을 이어 누른 것은 막지 않는다"에 `마셔`의 예외를, "둘째 싸움 버튼이 막 나타났거나"에 `마셔`를 더한다. 막힌 누름부터 다시 잰다는 앞 문장에도 `마셔`의 거듭 누름은 다시 재지 않는다고 적는다.
  - [ ] T3.2 — DESIGN.md의 아직 만들지 않은 추천 표를 지운다
    - 제목 줄 `아직 만들지 않은 추천:`과 표를 함께 지운다. 이 표를 가리키는 글은 `DESIGN.md`와 `docs/`에 없다. 문서 첫머리의 "아직 만들지 않은 구성 요소"는 다른 말이고, 「지금 데이터와의 차이」에 `4단계`가 남으므로 둘 다 둔다.
  - [ ] T3.3 — transport-shell.md의 구조와 추천 절을 고친다
    - 파일 목록: `fightButtons.ts`(소지품을 받음), `SuggestionBar.tsx`(막 온 `마셔`와 거듭 누름), `FightButtons.tsx`·`useFightButtons.ts` 줄에 `useSentFight.ts`, e2e의 `fightButtons.spec.ts`.
    - **버튼의 글** 문단: `마셔`도 id로 보내고 글은 로그에만 쓴다.
    - 「추천」의 버튼의 종류 표에서 싸움 버튼 줄: `마셔`는 `activateItem`으로 id를 보낸다.
    - **싸움 버튼**: "아래의 상대가 있을 때만 있다"를 고친다. 표에 `마지막에 마신 약` 줄을 더한다. 세는 이벤트, 고르는 물건, 앞에 마신 약으로 대신하지 않는 것, 체력과 방과 횟수를 보지 않는 것, 키에 이름만 넣는 것을 적는다.
    - **버튼 줄의 동작**의 스크롤 문단: T3.1과 같게 고친다.
  - [ ] T3.4 — transport-shell.md의 두드리던 손가락을 고친다
    - 표의 둘째 싸움 버튼 줄에 `마셔`를 더하고, 바로 뒤에 `마셔를 보낸 뒤 700ms 안` 줄을 새로 둔다. 문단들이 "첫째와 셋째", "둘째와 넷째"로 줄을 가리키므로 넷째 줄까지의 차례를 바꾸지 않는다. 키보드의 누름도 막는 줄에 새 줄(다섯째)을 더한다.
    - "막은 누름부터 다시 잰다"와 "같은 싸움 버튼을 이어 누른 것은 누를 때마다 보낸다"에 `마셔`의 예외를 적는다. 막힌 거듭 누름의 자리도 기억한다고 적는다.
  - [ ] T3.5 — transport-shell.md의 결정과 알려진 한계를 더한다
    - Decisions에 스펙 §4의 보일 약, 처음 마시는 약, 놓는 곳, 거듭 누름을 #459로 적는다. 소지품 패널에서는 이름이 같은 물약을 이어 누르는 대로 보내는 결정(`소지품 패널에서 같은 일`)이 이미 있으므로 그 줄은 두고, 추천 줄만 다른 까닭을 적는다. 패널은 약을 보고 여는 곳이고, 추천 줄의 버튼은 다른 것을 두드리던 자리로 온다.
    - `싸움 중에 되풀이할 것` 결정은 그대로 둔다. 되풀이할 공격을 정한 것이라 `마셔`와 어긋나지 않는다.
    - 알려진 한계: 로그의 상한을 넘으면 버튼이 사라짐(기존의 둘째 버튼 줄에 더한다), 다시 들어온 뒤에는 한 번 마셔야 함, 실기기에서 확인하지 않음. 입력줄을 열었다 닫으면 추천 줄을 새로 만들어 700ms의 기억도 잊는 것도 적는다.
  - [ ] T3.6 — combat.md와 items-equipment.md의 설명을 맞춘다
    - 스펙 §3.6에 없는 문서다. `combat.md`에서 추천 줄이 본인의 싸움 상태를 쓰는 항목에 `fighting`으로 `마셔`를 둘지도 정한다고 더한다. `items-equipment.md`에서 웹 클라이언트 송신 경로를 늘어놓은 문장에 추천 줄의 `마셔`를 더한다.
  - [ ] T3.7 — 낡은 설명이 남지 않았는지 찾아본다
    - `docs/design/web-client.md`의 `약병 마셔`와 그 시안은 구현 전의 기록이고 문서 첫머리에 그렇게 적혀 있어 둔다.
    - `protocol-events.md`, `protocol-history.md`, `transport-protocol.md`는 프로토콜이 그대로라 고치지 않는다. `docs/glossary.md`에는 싸움 버튼이 없다.
- **Completion Criteria**:
  - [ ] `grep -nE '아직 만들지 않은 추천|약병' DESIGN.md`가 아무것도 내지 않고 exit 1이다
  - [ ] `grep -nE '^\| 비어 있음, 싸우는 중.*회복수 마셔' DESIGN.md`가 정확히 한 줄을 낸다
  - [ ] `grep -nE '^  - \*싸움 버튼\*.*마셔.*700ms' DESIGN.md`가 정확히 한 줄을 낸다
  - [ ] `grep -n '아래의 상대가 있을 때만 있다' docs/specs/transport-shell.md`가 아무것도 내지 않고 exit 1이다
  - [ ] `grep -nE '^- .src/commandLine/fightButtons\.ts.*소지품' docs/specs/transport-shell.md`와 `grep -nE '^- .e2e/fightButtons\.spec\.ts.*마셔' docs/specs/transport-shell.md`가 각각 정확히 한 줄을 낸다
  - [ ] `grep -n 'useSentFight.ts' docs/specs/transport-shell.md`가 정확히 한 줄을 낸다
  - [ ] `grep -nE '^\| .*마셔.*보낸 뒤 700ms' docs/specs/transport-shell.md`가 한 줄 이상을 내고, 그 가운데 「두드리던 손가락」의 표의 줄은 다섯째다
  - [ ] `grep -nE '^\| .*마셔.*#459' docs/specs/transport-shell.md`가 한 줄 이상을 낸다
  - [ ] `grep -nE '추천 줄.*마셔' docs/specs/combat.md docs/specs/items-equipment.md`가 파일마다 한 줄 이상을 낸다
  - [ ] `git diff HEAD -- DESIGN.md docs/specs`에 「로그 안의 표」와 「지금 데이터와의 차이」의 변경이 없다
  - [ ] `git diff --name-only HEAD`가 커밋 전에 `DESIGN.md`와 `docs/` 아래의 파일만 낸다
- **Commit**: `docs(specs): 싸우는 동안의 마셔 버튼을 기준 문서에 적는다`
  ```
  보일 약을 정하는 규칙과 700ms에 한 번만 보내는 규칙을 적고, 아직
  만들지 않은 추천의 표를 DESIGN.md에서 지운다.
  ```
