# Implementation Plan: engaged-state-display

## Overview

방 패널의 몬스터 가운데 나와 싸우는 것에 `교전 중`을 적고, 싸우는 동안 입력 영역의 윗선을 붉게 한다. 값은 이미 오는 `snapshot.combat`을 쓰며 서버와 프로토콜은 바꾸지 않는다. Story 1은 몬스터 행, Story 2는 입력 영역과 `DESIGN.md`다. 두 표시가 나타나거나 사라져도 버튼이 움직이지 않는 것을 가짜 서버 e2e가 실제 좌표로 확인한다.

## Spec Reference

> Based on: `docs/topics/engaged-state-display/spec.md`

| 스펙 | Story |
|---|---|
| G1, §3.1 몬스터 행 | 1 |
| G2, §3.2 입력 영역의 윗선 | 2 |
| G3 버튼이 움직이지 않는다 | 1(방 패널), 2(입력 영역, `도망`) |
| G4 스크린 리더 | 1(행의 글자), 2(숨은 글) |
| §3.3 추천 버튼 앞에 글자를 두지 않는다 | 2(`DESIGN.md`에서 지움, `도망`의 자리 확인) |
| §3.4 끊김과 전환 | 1, 2(App 시험) |
| §3.5 `DESIGN.md` | 2 |
| §3.5 `docs/specs/transport-shell.md` | Story 없음. 아래 "문서 단계에서 고칠 곳" |
| §3.6 시험 | 1, 2 |

## Design Notes

두 Story에 함께 적용한다.

- **몬스터 행에만 드는 규칙은 `RoomPanel.module.css`에 둔다.** `panel.module.css`의 `.row`와 `.note`는 소지품, 사람, 사물, 이야기 상대도 쓰므로 고치지 않는다. 몬스터 행의 레벨 칸은 `panel.note`에 새 클래스 `styles.level`을 함께 단다. 두 파일의 CSS 순서에 기대지 않게, `.level`에는 `.note`가 정한 속성(`flex`, `align-self`, `padding-right`, `color`, `font-size`)을 다시 적지 않는다.
- **행의 높이는 레벨 칸의 최소 높이가 정한다.** `li`에는 새 클래스를 달지 않는다.
- **행은 `opponentIds`만 본다.** `fighting`이 거짓인데 `opponentIds`가 있는 이벤트는 스키마가 거부한다(`combatStateEvents.ts`). 그래서 `GameScreen`은 스펙 §3.1대로 `combat?.opponentIds`를 넘기고, `fighting`을 따로 보지 않는다. 이 조합은 올 수 없으므로 시험하지 않는다.
- **`position: relative`는 `.area`에 늘 둔다.** 싸울 때만 달면 그때마다 기준 칸이 바뀐다. 지금 코드에서 확인한 자식의 배치는 다음과 같다.

  | 자식 | 배치 | `.area`가 기준 칸이 될 때 |
  |---|---|---|
  | 메뉴 묶음(`GameMenu.module.css` `.group`) | `fixed`, `z-index: 1` | 그대로다. `relative`는 `fixed`의 기준을 바꾸지 않는다. `.area`에 `transform`, `filter`, `mask`, `contain`은 넣지 않는다 |
  | 글쓰기 중의 `도망` 줄, `ComposeBox`의 버튼, 서랍의 `닫기` | `sticky` | 그대로다. `sticky`는 스크롤 칸을 기준으로 한다 |
  | 입력란의 숨은 이름표, `ComposeBox`의 `.guide` | `absolute` | 그대로다. 더 가까운 `.box`, `.compose`가 이미 `relative`다 |
  | 오류 배너, 옆 패널, 연결 안내 칸(영역 밖) | `z-index` 1~2 | 그대로 위에 온다. `.area`에 `z-index`를 적지 않아 새 쌓임 맥락이 생기지 않는다 |

- **e2e는 새 파일 `packages/client/e2e/engagedState.spec.ts` 하나다.** Story 1이 만들고 Story 2가 더한다. `serveGame`(`fakeGameServer.ts`), `DESKTOP`, `rectOf`, `saveTextSize`, `pickMenu`(`screenFit.ts`)를 쓴다. 형제 파일처럼 `test.use({ hasTouch: true })`를 둔다.
- **자리는 표시가 보인 뒤에 잰다.** 차례는 글꼴 로드(`document.fonts.ready`) → 싸움 전의 자리 → `combat:state` 보냄 → 표시가 나타난 것을 기다림 → 자리 비교 → 싸움 끝을 보냄 → 표시가 사라진 것을 기다림 → 자리 비교다.
- **e2e는 호스트 Vite(5173)를 쓴다.** 로컬에서는 떠 있는 서버를 재사용하므로, 다른 작업 폴더의 Vite가 떠 있으면 끄고 돌린다.

## Story List

### [x] Story 1: 방 패널의 몬스터 행에 교전 중을 적는다

- **Type**: tdd
- **Goal**: 나와 싸우는 몬스터의 행에 `교전 중`이 보이고, 표시가 있거나 없거나 행의 높이와 칸의 폭이 같다.
- **Tasks**:
  - [x] T1.1 — 몬스터 행의 교전 표시를 보는 단위 시험을 쓰고 실패를 확인한다
    - `packages/client/src/components/RoomPanel.test.tsx`에 묶음을 더한다. `opponentIds`를 주고 `몬스터` 목록의 행 글을 본다.
    - 고치기 전 코드에서 실패해야 하는 것: 상대의 행은 `들쥐 Lv.2 교전 중 공격`이고 나머지 행은 `교전 중`이 없다. 이름이 같은 두 몬스터 가운데 id가 맞는 행에만 있다.
    - 처음부터 통과하는 회귀 시험: `opponentIds`를 주지 않거나 비우면 없다. 이야기 상대의 id가 들어 있어도 그 행의 글은 `계석치무 대화`다. 방에 없는 id만 있으면 없다. 가려진 방에는 몬스터 목록이 없다.
  - [x] T1.2 — 싸움 상태가 행까지 이어지는지 보는 App 시험을 쓰고 실패를 확인한다
    - 새 파일 `packages/client/src/App.engagedState.test.tsx`. `renderWith`, `disconnect`(`optionsTable.testutil.tsx`), `emit`(`appHarness.testutil.ts`)을 쓴다.
    - `교전 중`은 `몬스터` 목록 안에서만 찾는다. Story 2가 입력 영역에 같은 글을 두어도 깨지지 않는다.
    - 고치기 전 코드에서 실패해야 하는 것: `combat:state`를 받으면 나타난다. 싸움이 끝나면 사라진다. 연결이 끊기면 사라지고 몬스터의 행은 남는다. 사라짐을 보는 시험은 나타난 것을 먼저 확인해 실패하게 한다.
    - 처음부터 통과하는 회귀 시험: 싸움 상태를 모르면 없다. `fighting: false`에 `opponentIds: []`이면 없다. `fighting: true`에 `opponentIds: []`이면 행에는 없다.
  - [x] T1.3 — 행의 자리와 크기를 재는 가짜 서버 e2e를 쓰고 실패를 확인한다
    - 새 파일 `packages/client/e2e/engagedState.spec.ts`. 글자 크기 셋(`normal`, `large`, `larger`) × 화면 둘(`DESKTOP`, 390×664)의 여섯 시험이다. 390px에서는 `pickMenu(page, '방')`으로 패널을 연다.
    - 방의 몬스터: 레벨 한 자리인 상대, 레벨이 세 자리(`Lv.125`)인 상대, 이름이 두 줄 이상으로 접히는 상대(예: `성문을 지키는 늙은 청동 갑옷 경비 대장`), 싸우지 않는 몬스터. 접히는 이름은 이름 칸의 높이가 한 줄짜리 이름의 칸보다 큰 것을 먼저 확인한다.
    - 재는 것: 방 패널의 모든 `li`와 그 직계 자식(이름, 레벨 칸, 버튼)의 `getBoundingClientRect()`. `공격`은 행의 오른쪽 끝에 붙어 있어 버튼만 재면 칸의 폭이 바뀐 것을 놓친다.
    - 한 줄짜리 이름의 행 높이: 넓은 화면은 38, 42, 47px, 390px은 46, 46, 47px이다.
    - `교전 중`의 색이 `--color-danger`이고 같은 칸의 레벨은 `--color-text-muted`다. 색은 `var()`를 단 임시 요소의 계산값과 견준다.
    - 표시가 보이는 동안 방 패널의 `brokenText`가 비어 있다.
  - [x] T1.4 — 방 패널이 상대의 id를 받아 행에 교전 중을 적게 한다
    - `RoomPanel.tsx`: `RoomPanelProps`에 `opponentIds?: CombatState['opponentIds'] | undefined`를 더하고 기본값은 모듈 상수인 빈 배열이다. `Creatures`에만 넘긴다. 이야기 상대를 나눈 뒤의 목록이라 `unkillable`에는 적히지 않는다.
    - 행의 구조는 아래와 같다. 이름 뒤와 레벨 뒤의 `{' '}`를 남겨 읽는 순서가 `해적 Lv.5 교전 중 공격`이 되게 한다.

      ```tsx
      <span className={`${panel.note} ${styles.level}`}>
        <span>Lv.{level}</span>
        {engaged && (
          <>
            {' '}
            <span className={styles.engaged}>교전 중</span>
          </>
        )}
      </span>
      ```

    - `GameScreen.tsx`: `RoomSide`에 `opponentIds={combat?.opponentIds}`를 넘긴다. `roomProps`는 `ExitRow`에도 퍼지므로 거기에 넣지 않는다.
    - 두 파일의 머리 주석에 표시의 규칙과 `combat`의 쓰임을 한 줄씩 고친다.
  - [x] T1.5 — 몬스터 행의 레벨 칸이 두 줄의 자리를 늘 차지하게 한다
    - `RoomPanel.module.css`에 더한다. `panel.module.css`는 고치지 않는다.

      ```css
      /* 몬스터 행의 레벨 칸. 싸움은 아무 때나 시작되므로, `교전 중`이 없을 때도 두 줄의 높이와 그 글의 폭을 둔다.
         폭에는 .note의 오른쪽 여백 10px이 든다. */
      .level {
        display: flex;
        flex-direction: column;
        justify-content: center;
        min-width: calc(3.6em + 10px);
        min-height: 2.5em;
        line-height: 1.25;
        text-align: right;
        white-space: nowrap;
      }

      .engaged {
        color: var(--color-danger);
      }
      ```

    - 3.6em은 `교전 중`(한글 셋과 공백, 3.5em)에 조금 더한 값이고 `Lv.125`(3em)도 든다. 오른쪽 맞춤이라 한 줄일 때 레벨이 지금처럼 `공격` 옆에 있다.
  - [x] T1.6 — 자리를 잡는 두 선언을 하나씩 지워 e2e가 잡는지 확인하고 되돌린다
    - `min-width`를 지우면 이름과 레벨 칸의 폭이, `min-height`를 지우면 `크게`와 `더 크게`의 행 높이가 달라져 실패해야 한다. `보통`에서는 버튼이 더 높아 `min-height`가 없어도 통과한다.
- **Completion Criteria**:
  - [x] T1.1과 T1.2의 "고치기 전 코드에서 실패해야 하는 것"과 T1.3의 여섯 시험이 T1.4 전에 실패했다. 실패한 까닭이 `교전 중`이 없기 때문임을 출력으로 확인했다
  - [x] `pnpm --filter client exec vitest run src/components/RoomPanel.test.tsx src/components/RoomPanel.tapGuard.test.tsx src/App.engagedState.test.tsx`가 통과한다
  - [x] `pnpm --filter client exec playwright test e2e/engagedState.spec.ts`가 통과한다. 글자 크기 셋 × 넓은 화면과 390px에서 방 패널의 모든 행, 이름, 레벨 칸, `공격` 버튼의 자리와 크기가 싸움 전, 싸우는 동안, 싸움 뒤에 같다
  - [x] T1.6에서 두 선언을 하나씩 지웠을 때 위 e2e가 각각 실패했고, 되돌린 뒤 통과한다
  - [x] `pnpm --filter client exec playwright test e2e/roomPanelTapGuard.spec.ts e2e/fightButtons.spec.ts e2e/exitMap.spec.ts e2e/textSize.spec.ts`가 시험을 고치지 않고 통과한다
  - [x] `git diff --exit-code HEAD -- packages/client/src/components/panel.module.css`가 커밋 전에 0으로 끝난다(이야기 상대, 사람, 사물, 소지품의 행은 그대로다)
  - [x] `pnpm type-check`와 `pnpm lint`가 통과한다
  - [x] `pnpm exec prettier --check packages/client/src/components/RoomPanel.tsx packages/client/src/components/RoomPanel.test.tsx packages/client/src/components/RoomPanel.module.css packages/client/src/components/GameScreen.tsx packages/client/src/App.engagedState.test.tsx packages/client/e2e/engagedState.spec.ts`가 통과한다
- **Done**: 4d8d8d2d70a37befb7b03eab0aed39f6d7db3c7f
- **Commit**: `feat(client): 나와 싸우는 몬스터의 행에 교전 중을 적는다`
  ```
  combat:state의 상대를 방 패널의 몬스터 행에 보인다.
  싸움이 시작될 때 행이 밀려 다른 공격 버튼을 누르지 않도록,
  표시가 없을 때도 두 줄의 높이와 글의 폭을 늘 둔다.
  ```

### [ ] Story 2: 싸우는 동안 입력 영역의 윗선을 붉게 한다

- **Type**: tdd
- **Goal**: 싸우는 동안 입력 영역의 윗선이 붉고 스크린 리더가 `교전 중`을 읽으며, 입력 영역과 `도망`의 자리와 크기는 그대로다.
- **Tasks**:
  - [ ] T2.1 — 입력 영역의 숨은 글을 보는 App 시험을 쓰고 실패를 확인한다
    - Story 1의 `packages/client/src/App.engagedState.test.tsx`에 묶음을 더한다. 입력 영역은 `main`의 마지막 자식이다.
    - 고치기 전 코드에서 실패해야 하는 것: 싸우면 입력 영역의 첫 자식이 `visually-hidden` 클래스의 `교전 중`이다. 상대가 보이지 않아도(`opponentIds: []`) 있다. 글쓰기 칸이 열려도, 터치 배치에서 입력줄을 열어도 있다. 싸움이 끝나거나 연결이 끊기면 사라진다(나타난 것을 먼저 확인한다). 숨은 글과 그 조상에 `aria-live`, `role="status"`, `role="alert"`, `role="log"`가 없다.
    - 처음부터 통과하는 회귀 시험: 싸움 상태를 모르거나 `fighting`이 거짓이면 없다.
  - [ ] T2.2 — 윗선의 색과 입력 영역의 자리를 재는 e2e를 쓰고 실패를 확인한다
    - `packages/client/e2e/engagedState.spec.ts`에 더한다. 글자 크기 셋 × 화면 둘(`DESKTOP`, 390×664)의 여섯 시험이다. 390px에서는 방 패널을 열지 않는다.
    - 윗선: 싸움 전 `2px`, `--color-divider` → 싸우는 동안 `2px`, `--color-danger` → 싸움 뒤 처음과 같음.
    - 자리: 입력 영역과 `도망`의 좌표와 크기가 세 때에 같다. 비교는 윗선이 붉어진 것을 기다린 뒤에 한다.
    - 스크롤: 입력 영역과 문서의 `scrollHeight - clientHeight`, `scrollWidth - clientWidth`가 세 때에 같고, 이 여섯 화면에서는 입력 영역의 두 값이 모두 0이다.
    - 숨은 글의 `offsetParent`가 입력 영역이다. `position: relative`를 빠뜨리면 여기서 실패한다.
  - [ ] T2.3 — 입력 영역이 스크롤하거나 떠 있는 것이 있는 화면의 e2e를 쓰고 실패를 확인한다
    - 같은 파일에 더한다. 화면 넷: 글쓰기 칸을 연 390×450, 글쓰기 칸을 연 844×390, 주문 서랍을 연 390×664, `메뉴`를 연 390×664. 글자 크기는 `보통`이다.
    - 싸움 버튼이 추천 줄에 더해지는 것과 섞이지 않게 `{ fighting: true, opponentIds: [] }`를 보낸다.
    - 재는 것: 입력 영역, `도망`, 그 화면에 있는 것(글쓰기 칸의 두 버튼, 서랍의 `닫기`, 메뉴 묶음의 모든 버튼)의 자리와 크기, 입력 영역의 `scrollHeight`, `scrollWidth`, `scrollTop`이 윗선이 붉어지기 전과 뒤에 같다.
  - [ ] T2.4 — 싸우는 동안 입력 영역에 붉은 윗선과 숨은 글을 둔다
    - `InputArea.tsx`: `const fighting = combat?.fighting === true`. `opponentIds`는 보지 않는다. `areaClassName`에 `fighting`을 더하고, `.area`의 맨 앞(서랍보다 앞)에 `{fighting && <p className="visually-hidden">교전 중</p>}`를 둔다. `.content` 안에 두면 좁은 화면의 줄바꿈 규칙(`:where(.content > *)`)을 받으므로 그 밖에 둔다.
    - `InputArea.module.css`: `.area`에 `position: relative`를 더하고 까닭(숨은 글의 기준 칸)을 주석에 적는다. `z-index`는 적지 않는다. `.area` 바로 뒤에 `.fighting { border-top-color: var(--color-danger); }`를 둔다.
    - 머리 주석과 `combat` prop의 주석, `GameScreen.tsx`의 싸움 상태 주석을 고친다. 이제 터치 배치에서만 쓰지 않는다.
  - [ ] T2.5 — 숨김과 기준 칸의 선언을 하나씩 빼어 e2e가 잡는지 확인하고 되돌린다
    - `className="visually-hidden"`을 빼면 입력 영역의 높이가 달라져, `.area`의 `position: relative`를 빼면 `offsetParent`가 달라져 실패해야 한다.
  - [ ] T2.6 — 디자인 문서의 교전 규칙을 구현한 모양으로 고친다
    - 두 표시가 모두 생긴 이 Story에서 한 번에 고친다.
    - `DESIGN.md`의 "동작": 교전 중의 줄에서 `(4단계)`와 추천 버튼 앞의 글자를 지우고, 윗선(두께 2px 그대로, 배치와 상관없이 같음), 숨은 글, 상대가 보이지 않으면 윗선만 붉은 것, 연결이 끊기면 두 표시가 사라지는 것을 적는다.
    - "게임 화면"의 목록: 몬스터 행의 `교전 중`(레벨 아래 둘째 줄, `--font-size-small`, `--color-danger`, 줄 높이 1.25)과 표시가 없을 때도 두 줄의 높이와 폭을 늘 두는 규칙을 적는다. 이야기 상대에는 적지 않는다.
    - "지금 데이터와의 차이" 표: 몬스터의 `교전 중` 표시와 빨간 윗선의 행을 지운다.
    - `비어 있음, 교전 중 | 약병 마셔 | 4단계`의 행은 Non-goal이라 그대로 둔다.
- **Completion Criteria**:
  - [ ] T2.1의 "고치기 전 코드에서 실패해야 하는 것"과 T2.2, T2.3의 시험이 T2.4 전에 실패했다. 실패한 까닭이 숨은 글이나 붉은 윗선이 없기 때문임을 출력으로 확인했다
  - [ ] `pnpm --filter client exec playwright test e2e/engagedState.spec.ts`가 통과한다. 글자 크기 셋 × 넓은 화면과 390px에서 입력 영역과 `도망`의 자리와 크기가 세 때에 같고, 윗선의 색이 바뀌었다 돌아온다
  - [ ] 같은 실행에서 숨은 글이 입력 영역의 스크롤을 만들지 않는다(T2.2의 두 값이 0, T2.3의 네 화면에서 값이 전과 같다)
  - [ ] T2.5에서 두 가지를 하나씩 뺐을 때 위 e2e가 각각 실패했고, 되돌린 뒤 통과한다
  - [ ] `position: relative`가 기존 자식의 배치를 바꾸지 않는다: `pnpm --filter client exec playwright test e2e/gameMenu.spec.ts e2e/composeBox.spec.ts e2e/spellDrawer.spec.ts e2e/phoneKeyboard.spec.ts e2e/tightScreens.spec.ts e2e/errorOverlay.spec.ts e2e/regionMapPhone.spec.ts e2e/connectionPlug.spec.ts e2e/fightButtons.spec.ts e2e/suggestionBar.spec.ts e2e/overflowFade.spec.ts e2e/textSize.spec.ts`가 시험을 고치지 않고 통과한다
  - [ ] `grep -n '추천 버튼 앞에' DESIGN.md`와 `grep -n '빨간 윗선' DESIGN.md`가 모두 출력 없이 1로 끝나고, `grep -c '교전 중' DESIGN.md`가 1 이상이다. `grep -n '약병 마셔' DESIGN.md`는 그 행을 그대로 낸다
  - [ ] `pnpm --filter client test`가 통과한다(커버리지 80% 이상의 기준 포함)
  - [ ] `pnpm type-check`, `pnpm lint`, `pnpm knip`, `pnpm deps:check`가 통과한다
  - [ ] `pnpm exec prettier --check packages/client/src/components/InputArea.tsx packages/client/src/components/InputArea.module.css packages/client/src/components/GameScreen.tsx packages/client/src/App.engagedState.test.tsx packages/client/e2e/engagedState.spec.ts`가 통과한다
- **Commit**: `feat(client): 싸우는 동안 입력 영역의 윗선을 붉게 한다`
  ```
  색을 보지 못해도 알 수 있게 스크린 리더만 읽는 글을 함께 둔다.
  도망이 밀리지 않도록 추천 버튼 앞에는 글자를 두지 않기로 하고,
  DESIGN.md의 교전 규칙을 구현한 모양으로 고친다.
  ```

## CI에서 확인하는 e2e

다음은 dev DB를 초기화하거나 dev 스택이 있어야 해서 로컬 완료 기준에 넣지 않는다. PR의 CI e2e job이 전체를 돌릴 때 통과하는지 확인한다.

`layout`, `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`, `channelFilter`, `characterSelect`, `clientBundle`, `commandLog`, `leakCheck`, `transport`

방 패널의 실제 데이터를 보는 `attack`, `talkPartner`, `layout`의 결과를 특히 본다.

## 문서 단계에서 고칠 곳

`docs/specs/transport-shell.md`는 구현한 뒤 문서 단계에서 고친다(스펙 §3.5). Story에 넣지 않는다.

| 자리 | 고칠 것 |
|---|---|
| "클라이언트"의 `combatState.ts` | 쓰는 곳에 방 패널의 `교전 중`과 입력 영역의 윗선을 더한다 |
| "클라이언트"의 `GameScreen.tsx`(`RoomPanel`의 설명이 여기 있다) | 몬스터 행의 `교전 중`, 늘 두는 두 줄의 높이와 폭, 이야기 상대에는 적지 않는 것 |
| "클라이언트"의 `InputArea.tsx` | 붉은 윗선과 맨 앞의 숨은 글, 배치와 상관없이 같은 것, `opponentIds`를 보지 않는 것 |
| "클라이언트"의 e2e 목록 | `e2e/engagedState.spec.ts` |
| Decisions의 `교전 중 표시: 만들지 않는다(#455)` | 새 결정으로 바꾼다: `combat:state`로 보인다, 레벨 아래 둘째 줄이다, 자리를 미리 둔다, 추천 버튼 앞에는 두지 않는다 |
| Decisions의 `숨어`, `수련`, `잠력격발`의 행 | `교전 표시가 생기는 4단계에 다시 정한다`를 지우고 지금 자리를 유지한다고 적는다 |

## Risks

| 위험 | 대비 |
|---|---|
| 레벨 칸이 늘 넓어져 이름의 폭이 한 자리 레벨에서 22px쯤 줄고, 전에 한 줄이던 이름이 접힐 수 있다 | 스펙 §4의 결정이 받아들인 값이다. 싸움의 시작과 끝에는 달라지지 않는 것을 T1.3이 확인한다 |
| 한 줄일 때 가운데에 있던 레벨 글자가 `교전 중`이 생기면 위로 올라간다 | 버튼과 칸은 움직이지 않는다. 스펙이 정한 것은 행의 높이와 칸의 폭이다 |
| 390px에서 싸움이 시작되면 추천 줄에 싸움 버튼이 더해진다 | 지금도 그렇다. `도망`이 맨 앞이라 움직이지 않는 것을 T2.2가 확인한다 |
| 웹 글꼴이 오기 전에는 글자의 폭이 다르다 | 폭을 em으로 두고 조금 남긴다. e2e는 글꼴이 온 뒤에 잰다 |
