# Implementation Plan: touch-guidance

## Overview

터치 배치의 게임 화면은 입력줄 없이 버튼으로 시작하는데, `처음 들어온 사람의 안내`와 `처음 생긴 일의 안내`는 아직 명령을 치라고 한다. 두 안내가 터치 배치에서 버튼으로 하는 법을 알리게 하고, 다른 창이 이미 보인 처음 생긴 일의 안내는 이 창에서 다시 남기지 않게 한다. 클라이언트만 고친다. 세 Story로 나누고, 문서는 그 동작을 바꾸는 Story에 함께 넣는다.

| Story | 스펙 |
|---|---|
| 1. 처음 들어온 사람의 안내의 터치 글 | G1, §3.1 |
| 2. 처음 생긴 일의 안내의 터치 글 | G2, §3.2 |
| 3. 다른 창이 보인 안내 | G3, §3.3 |

Story 1과 2는 서로 기대지 않는다. Story 3은 Story 2와 같은 훅(`useFirstTimeTips.ts`)을 고치므로 그 뒤에 한다.

### 모든 Story에 걸리는 것

- `PROTOCOL_VERSION`, `packages/shared`, `packages/server`는 바꾸지 않는다. 의존성을 더하지 않는다.
- 지금 있는 e2e의 단언은 고치지 않는다. e2e 파일에는 더하기만 한다.
- 단위 시험은 `pnpm --filter client exec vitest run <파일>`로 파일을 지정해 돌린다. 커버리지의 문턱(80%)은 전체를 돌릴 때만 뜻이 있다.
- e2e는 가짜 서버를 쓰는 `firstSteps.spec.ts`와 `firstTimeTips.spec.ts`만 파일을 지정해 돌린다. 나머지는 CI에 맡긴다. dev DB를 초기화하는 것이 있다.
- e2e 설정은 포트 5173에 이미 떠 있는 Vite를 그대로 쓴다. 돌리기 전에 `lsof -nP -iTCP:5173 -sTCP:LISTEN`으로 보고, 다른 체크아웃의 Vite가 떠 있으면 그 결과를 믿지 않는다.
- 터치 배치는 지금 시험의 방법으로 흉내 낸다. 단위는 `stubViewport(PHONE, { coarse: true })`와 끝난 뒤의 `vi.unstubAllGlobals()`, e2e는 `test.use({ hasTouch: true })`와 좁은 화면 크기다.

## Spec Reference

> Based on: `docs/topics/touch-guidance/spec.md`

## Story List

### [x] Story 1: 처음 들어온 사람의 안내의 터치 글
- **Type**: tdd
- **Goal**: 터치 배치에서 `처음 들어온 사람의 안내`가 화면에 보이는 버튼의 글자로 다섯 줄을 보인다.
- **Tasks**:
  - [x] T1.1 — 첫 안내의 터치 글 단위 시험을 쓰고 실패를 확인한다
    - 파일: `packages/client/src/components/FirstSteps.test.tsx`
    - `renderSteps`가 `touch`를 받게 한다. 기본은 주지 않는 것이고, 지금 있는 세 시험은 그대로 통과한다.
    - 터치의 다섯 줄(앞 칸과 하는 일)을 스펙 §3.1의 표대로 글자 그대로 적어 견준다. 앞 칸의 `code`는 차례로 `봐`, `동`, `서`, `남`, `북`, `늑대›`, `입력`, `메뉴`다. `늑대`와 `›`의 사이는 글자가 아니라 CSS의 여백이다.
    - `›`가 `aria-hidden="true"`인 요소 안에 있는지 본다.
    - 칠 글을 시험이 아는 목록이 아니라 그린 글에서 모은다. 앞 칸에서 버튼의 이름(`늑대›`, `입력`, `메뉴`)을 뺀 것과, 하는 일의 작은따옴표 안의 말이다. 모은 것이 `봐`, `동`, `서`, `남`, `북`, `안녕하세요 말`과 같고, 모두 `interpretCommandLine`에서 `command`이고 `unknownVerbOf`가 `null`인지 본다.
    - 터치에서도 버튼이 `다시 보지 않기` 하나인지 본다. 이 시험은 고치기 전에도 통과하는 회귀 시험이다.
  - [x] T1.2 — App의 터치 배치 시험을 쓰고 실패를 확인한다
    - 파일: `packages/client/src/App.firstSteps.test.tsx`. `stubViewport`와 `PHONE`을 쓰고, `afterEach`에 `vi.unstubAllGlobals()`를 더한다.
    - 몬스터가 `늑대`인 방(`makeRoom({ creatures: makeCreatures(['늑대']) })`)을 받은 터치 배치에서, 안내의 앞 칸에 적힌 `봐`, `입력`, `메뉴`가 저마다 실제 버튼으로 있다. `메뉴`는 `menuButton()`으로 찾는다. `늑대` 버튼의 글이 안내의 앞 칸(`늑대›`)과 같다.
    - 안내의 마지막 줄에 적힌 `지도`, `소지품`, `도움말`이 `메뉴`를 열었을 때의 묶음에 있다(`menuItem`). 안내의 글에서 세 이름을 모아 쓴다.
    - `setCoarse(false)`로 터치 배치가 아니게 되면 `늑대 공격`이 든 글로, `setCoarse(true)`면 터치 글로 바로 바뀐다.
    - 회귀 시험(고치기 전에도 통과한다): 마우스로 쓰는 좁은 창(`coarse`가 거짓)은 지금의 글이다. 터치 배치에서 닫은 안내는 `setCoarse(false)` 뒤에도 나오지 않는다.
  - [x] T1.3 — 터치 배치의 e2e를 더하고 실패를 확인한다
    - 파일: `packages/client/e2e/firstSteps.spec.ts`. 파일 끝에 `test.describe`를 두고 그 안에서 `test.use({ hasTouch: true })`를 쓴다. 파일의 `enter`, `insets`, `sidewaysOverflows`를 그대로 쓴다.
    - 390×664(`SHORT_PHONE`): 막 들어온 화면에서 `insets`의 위와 아래가 모두 0 이상이다.
    - 320×568(`SMALL_PHONE`): 마지막 줄의 `지도, 소지품, 도움말을 엽니다`가 `toBeInViewport({ ratio: 1 })`이고 `insets`의 아래가 0 이상이다.
    - 320×640(`NARROW_PHONE`)의 `더 크게`: `sidewaysOverflows`가 빈 배열이다.
    - 세 시험 모두 재기 전에 터치 글이 보이는지 먼저 단언한다. 고치기 전에는 이 단언에서 실패한다.
  - [x] T1.4 — 터치 배치인지를 첫 안내까지 넘겨 터치 글을 그린다
    - `FirstSteps.tsx`: 선택 값 `touch`(기본 거짓)를 받아 두 표 가운데 하나를 그린다. `늑대` 뒤의 `›`는 `NextMark`를 `code` 안에 쓴다. 제목, 닫는 버튼, 앞 칸의 `code`, CSS는 그대로 둔다. 머리 주석과 `Step`의 주석을 두 배치에 맞춘다.
    - `GameLog.tsx`: 선택 값 `touch`(기본 거짓)를 받아 `FirstSteps`에 넘긴다.
    - `GameScreen.tsx`: 가진 `touch`를 `GameLog`에 넘긴다.
  - [x] T1.5 — 문서에 터치 글과 고르는 규칙을 적는다
    - `docs/specs/transport-shell.md` §처음 들어온 사람의 안내: 터치 글의 표, 터치 배치인지로 글을 고르고 바뀌면 바로 바뀐다는 것, 두 배치가 닫은 상태를 함께 쓴다는 것, 앞 칸이 버튼이 아니고 `›`가 읽히지 않는다는 것, 버튼의 이름이 실제로 있는지 시험이 본다는 것.
    - 같은 문서의 요약 줄: `FirstSteps.tsx`, `NextMark.tsx`(안내에서도 쓴다), `GameScreen.tsx`(`GameLog`에도 터치 배치인지를 넘긴다), `e2e/firstSteps.spec.ts`.
    - `DESIGN.md` "처음 들어온 사람의 안내": 앞 칸이 터치 배치에서는 칠 글이 아니라 화면의 버튼과 같은 글자이고, 그래도 누르는 버튼이 아니라는 것.
    - `transport-shell.md`의 Decisions에서 안내의 명령을 누르는 버튼으로 만들지 않는다는 결정의 까닭("여기서는 치는 법을 보인다")을 두 배치에 맞춘다. 결정은 그대로다.
- **Completion Criteria**:
  - [x] T1.1, T1.2, T1.3에서 회귀 시험이라고 밝힌 것을 뺀 새 시험이 T1.4 전에 실패했고, 그 실패가 터치 글이 없다는 단언에서 났다(Story 보고에 적는다).
  - [x] `pnpm --filter client exec vitest run src/components/FirstSteps.test.tsx src/App.firstSteps.test.tsx src/components/GameLog.firstSteps.test.tsx src/components/GameLog.firstStepsRenders.test.tsx`가 종료 코드 0이다.
  - [x] `pnpm --filter client exec playwright test e2e/firstSteps.spec.ts`가 종료 코드 0이다. 지금 있는 시험과 터치 배치의 세 시험이 모두 통과한다.
  - [x] `git diff HEAD -- packages/client/e2e | grep '^-[^-]'`가 출력 없이 종료 코드 1이다(커밋 전에 본다. 지금 있는 e2e의 줄을 지우거나 고치지 않았다).
  - [x] `pnpm turbo run build type-check lint test --filter=client`가 종료 코드 0이다.
  - [x] `pnpm knip`과 `pnpm deps:check`가 종료 코드 0이다.
  - [x] `pnpm exec prettier --check packages/client/src/components/FirstSteps.tsx packages/client/src/components/FirstSteps.test.tsx packages/client/src/components/GameLog.tsx packages/client/src/components/GameScreen.tsx packages/client/src/App.firstSteps.test.tsx packages/client/e2e/firstSteps.spec.ts`가 종료 코드 0이다.
  - [x] `grep -n '이름을 누르면 할 일이 나옵니다' docs/specs/transport-shell.md`가 터치 글의 표의 줄을 보이고, `DESIGN.md`의 "처음 들어온 사람의 안내"에 터치 배치의 앞 칸에 대한 글이 있다.
  - [x] `git status --porcelain -- packages/shared packages/server`의 출력이 비어 있다.
- **Done**: 9a4fbcba61a33b8bc25133bf3cf117201992a45e
- **Commit**: `feat(client): 터치 화면의 첫 안내가 버튼으로 하는 법을 알린다`
  ```
  터치 화면은 입력줄 없이 시작하는데 안내는 명령을 치라고 했다.
  터치 배치에서는 화면에 보이는 버튼의 글자로 다섯 줄을 보인다.
  다른 화면의 글과 닫은 상태의 저장은 그대로다.
  ```

### [x] Story 2: 처음 생긴 일의 안내의 터치 글
- **Type**: tdd
- **Goal**: 터치 배치에서 처음 생긴 일의 안내가 버튼과 `입력`으로 하는 법을 남긴다.
- **Tasks**:
  - [x] T2.1 — 안내 표의 터치 글 단위 시험을 쓰고 실패를 확인한다
    - 파일: `packages/client/src/components/firstTimeTips.test.ts`의 `describe('TIPS')`
    - 표의 시험에 종류마다 터치 글(`touchText`)을 스펙 §3.2의 표대로 글자 그대로 더한다. 지금의 글(`text`)과 탭은 그대로 둔다.
    - 터치 글의 작은따옴표 안의 말을 버튼의 이름과 명령으로 나눠 적는다.

      | 종류 | 버튼의 이름 | 명령 |
      |---|---|---|
      | `fight` | `도망` | 없음 |
      | `tell` | `입력` | `고마워요 대답`, `대답` |
      | `mail` | `입력` | `편지받기` |
      | `item` | `메뉴`, `소지품`, `입력` | `입어`, `무장` |
      | `train` | `수련` | 없음 |

    - 명령은 지금의 `COMMANDS`처럼 따라 친 줄(`반가워요 대답`, `가죽갑옷 입어`, `단검 무장` 등)로 아는 명령인지 본다. 지금 시험이 같은 줄을 이미 보므로 이 부분은 처음부터 통과한다.
    - 터치 글에서 모은 따옴표 안의 말이 두 목록을 합친 것과 종류마다 같은지 본다. 차례는 견주지 않는다.
  - [x] T2.2 — 훅과 App의 터치 배치 시험을 쓰고 실패를 확인한다
    - `packages/client/src/components/useFirstTimeTips.test.tsx`: `Props`에 `touch`(기본 거짓)를 더한다. 참이면 `touchText`를 적는다. 첫 안내를 터치 글로 적은 뒤 `touch`만 거짓으로 바꿔 다시 그리면 더 적지 않고, 그 뒤 새로 온 다른 종류는 `text`로 적는다.
    - `packages/client/src/App.firstTimeTips.test.tsx`: 터치 배치에서 다섯 일이 생기면 다섯 줄이 터치 글이다. 나온 뒤 `setCoarse(false)`로 바꿔도 줄의 글과 수가 그대로다. `afterEach`에 `vi.unstubAllGlobals()`를 더한다.
    - 회귀 시험(고치기 전에도 통과한다): 마우스로 쓰는 좁은 창에서는 지금의 글이다.
  - [x] T2.3 — 터치 배치의 e2e를 더하고 실패를 확인한다
    - 파일: `packages/client/e2e/firstTimeTips.spec.ts`. 파일 끝의 `test.describe`에서 `test.use({ hasTouch: true })`를 쓴다.
    - 320×640의 `더 크게`에서 다섯 줄이 터치 글과 같고(글자 그대로 적은 새 목록), `sidewaysOverflows`가 빈 배열이다. 고치기 전에는 글의 단언에서 실패한다.
  - [x] T2.4 — 안내 표에 터치 글을 더하고 남길 때의 배치로 고른다
    - `firstTimeTips.ts`: `Tip`에 `touchText`를 더한다. 종류, 판정, 탭은 그대로다. `gameLogRows.ts`는 탭만 읽으므로 고치지 않는다.
    - `useFirstTimeTips.ts`: 입력에 `touch`를 더하고, 적을 때 글을 고른다. `touch`가 effect의 의존성에 들어가 배치가 바뀌면 다시 돌지만, 판정한 번호(`judgedSeqRef`) 뒤의 이벤트가 없어 적지 않는다.
    - `App.tsx`: 이미 있는 `touch`를 훅에 넘긴다.
    - 두 파일의 머리 주석에서 명령만 알린다는 말을 맞춘다.
  - [x] T2.5 — 문서에 터치 글과 고르는 규칙을 적는다
    - `docs/specs/transport-shell.md` §처음 생긴 일의 안내: 종류별 터치 글의 표, 남길 때의 배치로 고른다는 것, 남긴 글은 배치가 바뀌어도 그대로이고 새로 남기지도 않는다는 것, 시험이 버튼의 이름과 명령을 나눠 본다는 것. 첫 문장의 "다음에 칠 명령"도 두 배치에 맞춘다.
    - 같은 문서의 요약 줄: `firstTimeTips.ts`, `useFirstTimeTips.ts`, `e2e/firstTimeTips.spec.ts`.
    - `DESIGN.md`에서 `도움` 줄의 안에 적은 명령을 작은따옴표로 묶는다는 글에, 터치 배치에서는 버튼의 이름도 그렇게 묶는다는 것을 더한다.
- **Completion Criteria**:
  - [x] 터치 글의 표, 따옴표 안의 말, 훅, App, e2e의 새 시험이 T2.4 전에 실패했다. 처음부터 통과한 것은 T2.1의 명령 판정과 T2.2의 회귀 시험뿐이다(Story 보고에 적는다).
  - [x] `pnpm --filter client exec vitest run src/components/firstTimeTips.test.ts src/components/useFirstTimeTips.test.tsx src/components/firstTimeTipsStorage.test.ts src/components/gameLogRows.tips.test.ts src/App.firstTimeTips.test.tsx`가 종료 코드 0이다.
  - [x] `pnpm --filter client exec playwright test e2e/firstTimeTips.spec.ts`가 종료 코드 0이다. 지금 있는 세 시험과 터치 배치의 시험이 모두 통과한다.
  - [x] `git diff HEAD -- packages/client/e2e | grep '^-[^-]'`가 출력 없이 종료 코드 1이다(커밋 전에 본다).
  - [x] `pnpm turbo run build type-check lint test --filter=client`가 종료 코드 0이다.
  - [x] `pnpm knip`과 `pnpm deps:check`가 종료 코드 0이다.
  - [x] `pnpm exec prettier --check packages/client/src/components/firstTimeTips.ts packages/client/src/components/firstTimeTips.test.ts packages/client/src/components/useFirstTimeTips.ts packages/client/src/components/useFirstTimeTips.test.tsx packages/client/src/App.tsx packages/client/src/App.firstTimeTips.test.tsx packages/client/e2e/firstTimeTips.spec.ts`가 종료 코드 0이다.
  - [x] `grep -n "위험하면 '도망' 버튼을 누르세요" docs/specs/transport-shell.md`가 터치 글의 표의 줄을 보인다.
  - [x] `git diff HEAD -- DESIGN.md`에 `도움` 줄이 터치 배치에서 버튼의 이름도 작은따옴표로 묶는다는 글이 있다(커밋 전에 본다).
  - [x] `git status --porcelain -- packages/shared packages/server`의 출력이 비어 있다.
- **Done**: abf07a91ea44efd15f6e50127bf7a7eb88fbc218
- **Commit**: `feat(client): 터치 화면의 도움 줄이 버튼으로 하는 법을 알린다`
  ```
  처음 생긴 일의 안내가 입력줄이 없는 화면에서도 명령을 치라고 했다.
  안내를 남길 때 터치 배치이면 누를 버튼과 `입력`을 적은 글을 쓴다.
  이미 남긴 줄은 기록이라 배치가 바뀌어도 그대로 둔다.
  ```

### [ ] Story 3: 다른 창이 보인 안내를 다시 남기지 않기
- **Type**: tdd
- **Goal**: 다른 창이 이미 보이고 저장한 종류의 안내를 이 창에서 다시 남기지 않는다.
- **Tasks**:
  - [ ] T3.1 — 다른 창이 저장한 종류의 훅 시험을 쓰고 실패를 확인한다
    - 파일: `packages/client/src/components/useFirstTimeTips.test.tsx`의 `기억` 묶음. 다른 창은 지금 시험처럼 시작한 뒤 `storage.setItem(KEY, …)`을 불러 흉내 낸다.
    - 시작한 뒤 저장소에 `["mail"]`이 생기고 `FIGHT`와 `MAIL`이 함께 오면 `fight`만 남긴다.
    - 온 종류가 모두 저장소에 있으면 아무것도 남기지 않고 훅이 `setItem`을 부르지 않는다.
    - 저장소에서 읽은 종류는 이 창도 기억한다. 저장소가 `["mail","item"]`일 때 `FIGHT`를 받고, 저장소를 빈 배열로 되돌린 뒤 `ITEM`을 받아도 `item`을 남기지 않는다.
    - 회귀 시험(고치기 전에도 통과한다): 새로 생긴 종류가 없으면 저장소를 다시 읽지 않는다. 지금 있는 `저장된 종류는 적지 않고, 저장소는 마운트할 때 한 번만 읽는다`가 이것을 본다. 단언은 그대로 두고 이름만 새 규칙에 맞춘다.
  - [ ] T3.2 — 새로 생긴 종류가 있을 때 저장소를 다시 읽어 합친다
    - 파일: `packages/client/src/components/useFirstTimeTips.ts`
    - 이 창의 기억으로 고른 새 종류가 없으면 지금처럼 읽지 않고 끝낸다. 있으면 `loadSeenTips`로 지금 값을 읽어 그 안에 있는 종류를 뺀다.
    - 읽은 종류와 새 종류를 모두 `seenRef`에 더한 뒤, 남은 종류가 있을 때만 저장하고 적는다. `log`가 바로 다시 그리게 하므로 기억을 먼저 한다는 지금의 차례를 지킨다.
    - 저장소가 `null`이거나 읽기가 던지면 이 창의 기억만 쓴다. `loadSeenTips`가 이미 빈 배열을 주므로 `firstTimeTipsStorage.ts`는 고치지 않는다.
    - 머리 주석에 다시 읽는 때를 적는다.
  - [ ] T3.3 — 문서의 두 창의 한계를 고친다
    - `docs/specs/transport-shell.md` §처음 생긴 일의 안내: 새로 생긴 종류가 있을 때만 저장소를 다시 읽어 합친다는 것을 더한다. 알려진 한계의 "보인 종류는 시작할 때 한 번 읽는다 …"를, 두 창에 같은 이벤트가 거의 함께 오면 둘 다 남길 수 있다는 것으로 바꾼다.
    - 같은 문서의 `firstTimeTipsStorage.ts`·`useFirstTimeTips.ts` 요약 줄을 맞춘다.
- **Completion Criteria**:
  - [ ] T3.1의 앞의 세 시험이 T3.2 전에 실패했다(Story 보고에 적는다).
  - [ ] `pnpm --filter client exec vitest run src/components/useFirstTimeTips.test.tsx src/components/firstTimeTipsStorage.test.ts src/App.firstTimeTips.test.tsx`가 종료 코드 0이다. 저장소의 읽기와 쓰기가 던지는 시험, `localStorage`가 없는 시험, StrictMode의 시험을 포함한다.
  - [ ] `pnpm --filter client exec playwright test e2e/firstSteps.spec.ts e2e/firstTimeTips.spec.ts`가 종료 코드 0이다.
  - [ ] `pnpm turbo run build type-check lint test --filter=client`가 종료 코드 0이다.
  - [ ] `pnpm knip`과 `pnpm deps:check`가 종료 코드 0이다.
  - [ ] `pnpm exec prettier --check packages/client/src/components/useFirstTimeTips.ts packages/client/src/components/useFirstTimeTips.test.tsx`가 종료 코드 0이다.
  - [ ] `grep -n '보인 종류는 시작할 때 한 번 읽는다' docs/specs/transport-shell.md`가 출력 없이 종료 코드 1이고, 알려진 한계에 두 창에 거의 함께 온 이벤트에 대한 글이 있다.
  - [ ] `git status --porcelain -- packages/shared packages/server`의 출력이 비어 있다.
- **Commit**: `fix(client): 다른 창이 이미 보인 도움 줄을 다시 남기지 않는다`
  ```
  본 안내의 종류를 시작할 때만 읽어, 함께 연 창마다 같은 안내가 나왔다.
  새로 생긴 종류가 있을 때 저장소를 다시 읽어 이 창의 기억과 합친다.
  두 창에 같은 이벤트가 거의 함께 오면 여전히 둘 다 남길 수 있다.
  ```

## Risks

- **낮은 화면의 높이**: 터치 글이 390×664에 다 들어가는지, 320×568에서 아래쪽 끝이 보이는지는 실제로 재어 보지 않았다. e2e가 실패하면 스펙의 글이나 단언을 바꾸지 말고 멈추고 알린다.
- **버튼의 이름**: App 시험은 `봐`, `입력`, `메뉴`, 몬스터 이름과 메뉴 안의 세 버튼만 안내와 잇는다. 처음 생긴 일의 안내가 적는 `도망`과 `수련`은 글의 목록으로만 본다. 스펙 §3.4가 정한 범위다.
