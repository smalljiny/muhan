# Implementation Plan: favorite-command-buttons

## Overview

터치 배치의 `설정` 패널에서 최근에 쓴 명령을 골라 캐릭터마다 이 브라우저에 저장하고, 추천 줄의 싸움 버튼 뒤에 버튼으로 둔다. 누르면 입력줄에서 친 것과 같은 길로 나가고, 잘못 누름은 싸움 버튼의 기술과 같은 규칙에 "같은 버튼은 700ms에 한 번"을 더해 막는다. 바꾸는 것은 `packages/client`와 문서뿐이다. 순수 함수, 저장과 훅, `설정` 구역, 가드의 준비(동작 변화 없음), 추천 줄의 버튼, e2e, 문서의 차례로 커밋 일곱 개를 만든다.

### 코드에서 확인한 것

| 볼 곳 | 지금 | 이 계획에서 |
|---|---|---|
| 줄의 차례(`drawnKeys`) | `...fightKeys` 다음에 고른 말, `주문`, 추천, `더 보기`, 안내, `숨어` 등이 온다 | `fightKeys` 바로 뒤에 자주 쓰는 명령의 키를 넣는다. 그린 차례와 같아야 한다 |
| `fightLabels` | 싸움 버튼이 키의 맨 앞이라는 가정으로 이름표의 차례를 키의 차례와 견준다 | 자주 쓰는 명령은 넣지 않는다. 뒤에 오므로 가정이 그대로 맞고, 이름표가 곧 글이고 키라서 이름표만 바뀌는 일이 없다 |
| `content` | 싸움 버튼의 키, 고른 말, `idle`, 추천, 안내 | 자주 쓰는 명령의 목록을 더한다. 나타남, 사라짐, 목록의 변경에서 스크롤이 처음으로 돌아간다 |
| `useArrivals` | 앞의 것이 바뀌면 뒤의 키를 막 온 것으로 본다. 마지막으로 보낸 싸움 버튼은 예외다 | 키만 줄에 들면 그대로 걸린다. 예외는 마지막으로 보낸 키를 함께 쓴다 |
| `useLinePressGuard` | `fightKey`가 있는 누름은 고른 말이 없어도 자리를 지킨다. `공격` 다음의 `공격`만 예외다 | 자주 쓰는 명령의 키를 같은 인자로 넘기면 된다. `공격`의 예외는 바로 앞의 누름도 `공격`일 때뿐이라 건드리지 않는다 |
| `useSentFight`의 `blocksDrink` | 시각 하나로 잰다. 약의 이름이 달라도 막는다 | 시계의 이름을 받게 바꾼다. `마셔`는 `'drink'` 하나, 자주 쓰는 명령은 버튼의 키마다 따로다 |
| 보이는 조건 | `useFightButtons`에 넘기는 `touch && !typing && picked === null && idle`(`InputArea.tsx:384`) | 이 값을 변수로 빼 둘이 쓰고, 자주 쓰는 명령에만 `unknown === null`을 더한다 |
| 행이 사라질 때의 초점 | `SidePanel`의 `useFocusKeeper`가 초점이 있던 요소가 사라지거나 못 쓰게 된 커밋에서 패널로 초점을 옮긴다. `useSettingsFocus`는 폭이 그대로면 아무것도 하지 않는다 | 새 코드를 두지 않고 시험으로 지킨다 |
| 재접속 | `session.characterId`는 연결이 끊겨도 남고, `session:entered`와 `session:resumed`가 바꾼다 | 훅을 `App`에 두면 재접속 뒤에도 목록이 남는다 |

### 모든 Story에 걸리는 검사

아래를 이 차례로 돌린다. `shared`를 먼저 빌드해야 하므로 `pnpm build`가 맨 앞이다. 아래에서 "전체 검사"라고 적은 것이 이것이다.

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
pnpm knip
```

- Vitest는 없는 파일을 적어도 통과하므로, 파일을 골라 돌린 때는 출력의 `Test Files` 수가 적어 둔 수와 같은지 본다.
- dev DB를 초기화하는 e2e(`layout`, `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`, `channelFilter`, `characterSelect`, `clientBundle`, `commandLog`, `leakCheck`, `transport`)는 로컬에서 돌리지 않는다. CI가 돌린다.
- "RED 확인"은 시험을 먼저 쓰고 고치기 전에 실패하는 것을 본 뒤, 실패한 시험의 이름과 까닭을 Story 보고에 적는 것이다.

## Spec Reference
> Based on: `docs/topics/favorite-command-buttons/spec.md`

| 목표 | Story |
|---|---|
| G1 키보드 없이 넣고 뺀다 | 1, 3, 6 |
| G2 넣은 차례의 버튼, 친 것과 같음 | 5, 6 |
| G3 잘못 누름 | 3(패널), 4, 5 |
| G4 캐릭터마다 저장, 암호는 빠짐 | 1, 2, 3 |
| G5 없거나 터치 배치가 아니면 지금과 같음 | 3, 5 |

## Story List

### [x] Story 1: 최근에 쓴 명령에서 후보를 고르는 함수
- **Type**: tdd
- **Goal**: 이전 명령, 줄임말 표, 이미 넣은 명령을 받아 고를 수 있는 글을 최근 것부터 10개까지 주는 순수 함수를 만든다.
- **Tasks**:
  - [x] T1.1 — 후보 함수의 시험을 먼저 쓰고 실패를 확인한다
    - 새 파일 `packages/client/src/commandLine/favoriteCommands.test.ts`
    - 빠지는 것: `비밀 암호`와 `암호`(`reject`), `암호 비밀`과 모르는 명령(`passthrough`), `안녕 말`과 `안녕.`(방 말하기), 빈 글과 공백뿐인 글, 이미 넣은 글
    - 줄임말에서 빠지는 것: 본문이 `$* 암호`인 것, `암호 $*`인 것, `봐;$* 암호`처럼 조각 하나만 그런 것, 모르는 명령이 섞인 것, 펼친 조각이 없는 것
    - 나오는 것: `모두 주워`, `회복수 마셔`, `도움말`, 조각이 모두 `command`인 줄임말의 줄. 줄임말은 같은 글이 표가 비었을 때는 빠지는 것도 함께 본다
    - 앞뒤 공백만 다른 글은 하나로 치고, 뗀 글을 준다. 이미 넣은 글과도 뗀 글로 견준다
    - 경계: 80자는 나오고 81자는 빠진다. 코드 포인트로 센다(BMP 밖의 글자를 넣은 줄임말 줄로 본다). 후보가 11개면 최근 10개다. 빠지는 글은 10개에 세지 않는다
    - 차례: 최근 것이 먼저이고, 겹친 글은 최근 자리다
  - [x] T1.2 — favoriteCandidates를 만든다
    - 새 파일 `packages/client/src/commandLine/favoriteCommands.ts`. 입력은 `{ history, aliases, favorites }`, `history`는 `useCommandHistory`의 `entries`처럼 오래된 것부터다
    - `expandAlias(aliases, text)`가 null이 아니면 펼친 조각이 하나 이상이고 모두 `interpretCommandLine(조각).kind === 'command'`일 때 통과한다. null이면 `interpretCommandLine(text).kind === 'command'`이고 `isRoomSay(text, aliases)`가 거짓일 때 통과한다. 모두 앞뒤 공백을 뗀 글로 판정한다
    - 10개를 채우면 더 해석하지 않는다. 입력을 바꾸지 않는다
    - 글을 다듬는 함수와 개수 상수는 아직 이 파일 안에서만 쓰므로 내보내지 않는다
- **Completion Criteria**:
  - [x] RED 확인: T1.1의 시험이 T1.2 전에 실패한다
  - [x] `pnpm --filter client exec vitest run src/commandLine/favoriteCommands.test.ts src/commandLine/expandAlias.test.ts src/commandLine/roomSay.test.ts`가 통과하고 `Test Files`가 3이다
  - [x] 스펙 §3.1의 네 조건과 10개, 80자의 경계마다 시험이 하나 이상 있다
  - [x] `pnpm exec prettier --check packages/client/src/commandLine/favoriteCommands.ts packages/client/src/commandLine/favoriteCommands.test.ts`가 통과한다
  - [x] 전체 검사가 통과한다
- **Done**: 4ba28f8e58d7cf798565771f757a69a00d703bcb
- **Commit**: `feat(client): 최근에 쓴 명령에서 버튼으로 둘 후보를 고른다`
  ```
  모르는 명령, 로컬에서 거부하는 줄, 방 말하기를 빼 암호를 적은 글이
  후보에 나오지 않게 한다. (#559)
  ```

### [x] Story 2: 캐릭터마다 저장하는 훅
- **Type**: tdd
- **Goal**: 자주 쓰는 명령을 캐릭터마다 이 브라우저에 저장하고, 넣고 빼는 훅을 만든다.
- **Tasks**:
  - [x] T2.1 — 저장과 훅의 시험을 먼저 쓰고 실패를 확인한다
    - 새 파일 `packages/client/src/components/favoriteCommandsStorage.test.ts`. 깨진 JSON, `null`, 배열, `commands`가 배열이 아님, 문자열이 아닌 항목, 빈 글, 81자, 겹친 글이 섞인 목록, 6개인 목록, 앞뒤 공백, 던지는 `getItem`과 `setItem`, 정확한 열쇠와 값의 모양
    - 버리는 항목은 5개에 세지 않는다. 예) 앞의 둘이 깨지고 뒤의 다섯이 맞으면 다섯이 모두 남는다
    - 새 파일 `packages/client/src/components/useFavoriteCommands.test.tsx`. 마운트 때 읽기, 끝에 넣기, 그 명령만 빼기, 5개가 차면 넣지 않기, 겹친 글은 넣지 않기, 한 번에 이어 넣어도 잃지 않기, `StrictMode`
    - 캐릭터: 바뀌면 그 캐릭터의 것을 읽는다. 바뀌기만 해서는 어느 열쇠에도 쓰지 않는다. 바뀐 바로 뒤에 넣어도 앞 캐릭터의 목록이 새 열쇠에 섞이지 않는다. `null`이면 빈 목록이고 넣어도 아무것도 쓰지 않는다
    - 저장소가 없거나 던져도 넣은 것이 메모리에 남는다
  - [x] T2.2 — 읽고 쓰는 함수를 만든다
    - 새 파일 `packages/client/src/components/favoriteCommandsStorage.ts`. 견본은 `channelFilterStorage.ts`
    - 열쇠 `muhan:favoriteCommands:<characterId>:v1`, 값 `{ "commands": string[] }`
    - `commandLine/favoriteCommands.ts`에서 글을 다듬는 함수와 상한 5를 내보내 함께 쓴다. 80자와 공백의 규칙을 두 번 적지 않는다
  - [x] T2.3 — useFavoriteCommands를 만든다
    - 새 파일 `packages/client/src/components/useFavoriteCommands.ts`. `useFavoriteCommands(characterId, injected?)`가 `{ commands, add, remove }`를 준다. 저장소는 `useChannelFilter.ts`처럼 마운트할 때 한 번 정한다
    - 목록은 늘 어느 캐릭터의 것인지와 함께 든다. 이번 접속에서 바꾼 목록을 캐릭터 id로 나눠 들고, 없으면 그 캐릭터의 저장값을 읽는 방식을 쓴다. 렌더 중에 ref를 쓰거나 effect로 저장하지 않는다
    - 쓰기는 `add`와 `remove` 안에서만 한다
    - 상태의 타입은 Story 3에서 처음 쓰므로 그때 내보낸다
- **Completion Criteria**:
  - [x] RED 확인: T2.1의 시험이 T2.2와 T2.3 전에 실패한다
  - [x] `pnpm --filter client exec vitest run src/commandLine/favoriteCommands.test.ts src/components/favoriteCommandsStorage.test.ts src/components/useFavoriteCommands.test.tsx`가 통과하고 `Test Files`가 3이다
  - [x] 캐릭터를 바꾸는 시험이 두 열쇠의 저장값을 모두 견준다
  - [x] `pnpm exec prettier --check packages/client/src/commandLine/favoriteCommands.ts packages/client/src/components/favoriteCommandsStorage.ts packages/client/src/components/favoriteCommandsStorage.test.ts packages/client/src/components/useFavoriteCommands.ts packages/client/src/components/useFavoriteCommands.test.tsx`가 통과한다
  - [x] 전체 검사가 통과한다
- **Done**: 6ee067352324930a0faeda1ffcbecff97a6b0e67
- **Commit**: `feat(client): 자주 쓰는 명령을 캐릭터마다 브라우저에 저장한다`
  ```
  깨진 값은 그 항목만 버리고 다섯 개까지 쓴다. 저장소를 못 써도
  이번 접속 동안은 메모리의 값으로 돈다. (#559)
  ```

### [x] Story 3: `설정` 패널에서 고르는 구역
- **Type**: tdd
- **Goal**: 터치 배치의 `설정` 패널에서 최근에 쓴 명령을 자주 쓰는 명령으로 넣고 뺀다.
- **Tasks**:
  - [x] T3.1 — 구역의 시험을 먼저 쓰고 실패를 확인한다
    - 새 파일 `packages/client/src/App.favoriteSettings.test.tsx`. `App`을 통째로 그리고 `stubViewport(PHONE, { coarse: true })`와 `test/settingsPanel.testutil.ts`의 `openSettings`를 쓴다. 저장값은 시험마다 지운다
    - 자리: `이야기가 오면 소리 내기`의 뒤, `로그아웃`의 앞
    - 명령을 친 뒤 `<글> 넣기`를 누르면 넣은 목록의 끝에 가고 후보에서 빠진다. `<글> 빼기`는 그것만 뺀다. 저장값도 본다. 보낸 프레임은 늘지 않는다
    - 빈 안내 둘, 다섯 개가 찼을 때의 안내와 못 쓰는 `넣기`, 하나 빼면 다시 쓸 수 있음
    - 좁지만 주된 입력이 마우스인 화면과 넓은 화면에는 구역이 없다
    - 이어 두드린 누름: `넣기`를 누른 자리에서 700ms 안에 다른 글의 `넣기`나 `빼기`를 누르면 버리고, 막은 누름부터 700ms를 쉬면 듣는다. 키보드로 누른 것은 막지 않는다. 시계는 `alignClocks`로 맞춘다
    - 초점: `넣기`와 `빼기`를 키보드로 누른 뒤, 다섯째를 넣어 남은 `넣기`가 모두 못 쓰게 된 뒤에도 초점이 `#settings-panel` 안이고 패널이 열려 있다
    - 미연결이어도 넣고 뺀다. 한 줄 대화 중에도 후보가 그대로다
    - 암호: `비밀 암호`와 `암호 비밀`, 본문이 `$* 암호`인 줄임말로 `비밀 <줄임말>`을 친 뒤 후보에 없고, 저장소의 어느 값에도 그 글이 없다
  - [x] T3.2 — 고르는 구역의 컴포넌트를 만든다
    - 새 파일 `packages/client/src/components/FavoriteCommandPicker.tsx`와 `FavoriteCommandPicker.module.css`. 제목, 목록, 빈 글의 모양은 `panel.module.css`의 것을 쓴다
    - 글과 접근 이름은 스펙 §3.3의 표를 글자 그대로 쓴다. 접근 이름은 `<글> 넣기`와 `<글> 빼기`다
    - 긴 글은 줄을 바꾼다. 공백 없는 80자도 넘치지 않게 `overflow-wrap: anywhere`를 쓴다. 버튼은 줄지 않고 높이 44px 이상이다
    - `useStrayTapGuard(true)` 하나를 두 목록이 함께 쓴다. 키는 동작과 글이다. 예) `add:모두 주워`
    - 초점을 옮기는 코드는 두지 않는다. `SidePanel`의 `useFocusKeeper`가 맡는다
  - [x] T3.3 — App, GameScreen, SettingsPanel을 잇는다
    - `App.tsx`: `useFavoriteCommands(snapshot.session.characterId)`를 `useTellSound` 가까이에 두고, 후보는 `useCommandHistory`의 `history`와 `snapshot.aliases`로 정한다. `commandLine.history`는 대화 중에 없어지므로 쓰지 않는다. 이전 명령, 줄임말, 넣은 명령이 바뀔 때만 다시 센다
    - `GameScreen.tsx`: 선택 prop으로 받아 `touch`일 때만 `SettingsPanel`에 넘긴다
    - `SettingsPanel.tsx`: 받았을 때만 `TellSoundCheckbox`와 `로그아웃` 사이에 그린다
    - `useFavoriteCommands.ts`의 상태 타입을 내보낸다
    - 세 파일의 까닭 주석을 고친다. `SettingsPanel.tsx`의 머리말은 차례를 적고 있다
- **Completion Criteria**:
  - [x] RED 확인: T3.1의 시험이 T3.2와 T3.3 전에 실패한다. 구역이 없다고 보는 시험은 같은 저장값으로 터치 배치에서 구역이 있는 것을 먼저 본다
  - [x] `useStrayTapGuard`를 잠시 꺼 두고 돌리면 이어 두드린 누름의 시험이 실패한다
  - [x] `pnpm --filter client exec vitest run src/App.favoriteSettings.test.tsx src/App.settingsPanel.test.tsx src/App.gameMenu.test.tsx src/App.composeBox.test.tsx src/App.logout.test.tsx src/components/GameScreen.commands.test.tsx src/components/GameScreen.olderChat.test.tsx`가 통과하고 `Test Files`가 7이다
  - [x] 누른 버튼이 사라진 뒤 초점이 패널 안에 남는 시험이 통과한다
  - [x] `pnpm exec prettier --check packages/client/src/App.tsx packages/client/src/App.favoriteSettings.test.tsx packages/client/src/components/GameScreen.tsx packages/client/src/components/SettingsPanel.tsx packages/client/src/components/FavoriteCommandPicker.tsx packages/client/src/components/FavoriteCommandPicker.module.css packages/client/src/components/useFavoriteCommands.ts`가 통과한다
  - [x] 전체 검사가 통과한다
- **Done**: dd7cc77c2b47e4dc622c213933922ffee7081f21
- **Commit**: `feat(client): 설정 패널에서 자주 쓰는 명령을 넣고 뺀다`
  ```
  터치 배치에서만 최근에 쓴 명령을 보이고 다섯 개까지 넣는다. 이어
  두드린 손가락이 다음 행을 누르지 않게 막는다. (#559)
  ```

### [x] Story 4: 보낸 버튼을 기억하는 훅을 싸움 버튼 밖에서도 쓰게 한다
- **Type**: refactor
- **Goal**: 누른 자리와 보낸 때를 기억하는 코드가 싸움 버튼이 아닌 버튼의 키도 받게 하고, 지금의 동작은 그대로 둔다.
- **Tasks**:
  - [x] T4.1 — useSentFight를 useSentButton으로 바꾸고 시계를 나눈다
    - `packages/client/src/components/useSentFight.ts`를 `useSentButton.ts`로 옮긴다. `lastFight`는 `lastSentKey`로 바꾼다
    - `blocksDrink(key, at)`를 `blocksRepeat(key, clock, at)`로 바꾼다. 보낸 때를 `clock`마다 따로 적는다. 막은 누름부터 다시 재지 않는 것과 `cleared`로 되돌리는 것은 그대로다
    - `FightButtons.tsx`는 `마셔`에 `clock`으로 `'drink'`를 넘긴다. 약의 이름이 달라도 막는 것이 그대로다
  - [x] T4.2 — useLinePressGuard와 useArrivals의 이름을 맞춘다
    - `SuggestionBar.tsx`의 `LinePress.fightKey`와 같은 이름의 인자를 `buttonKey`로, `DrawnLine.lastFight`를 `lastSentKey`로 바꾸고 주석을 "이어 누르는 버튼"으로 고친다
    - `ATTACK_KEY`의 예외, `drawnKeys`, `fightLabels`, `content`는 건드리지 않는다
  - [x] T4.3 — 시험을 고치지 않고 통과하는지 확인한다
- **Completion Criteria**:
  - [x] `git diff --stat HEAD -- 'packages/client/src/*.test.ts' 'packages/client/src/*.test.tsx'`의 출력이 비어 있다(git의 `*`는 하위 폴더까지 맞는다)
  - [x] `pnpm --filter client exec vitest run src/components/SuggestionBar. src/App.fightButtons.test.tsx src/commandLine/fightButtons.test.ts`가 통과하고 `Test Files`가 9다(`SuggestionBar.`로 시작하는 것이 7개)
  - [x] `grep -rnwE 'useSentFight|lastFight|blocksDrink|fightKey' packages/client/src --include='*.ts' --include='*.tsx'`가 출력 없이 1로 끝난다
  - [x] `pnpm exec prettier --check packages/client/src/components/useSentButton.ts packages/client/src/components/FightButtons.tsx packages/client/src/components/SuggestionBar.tsx`가 통과한다
  - [x] 전체 검사가 통과한다
- **Done**: 7d7940d4d6945fd7e2f37ce65fcd5932aef994f5
- **Commit**: `refactor(client): 보낸 버튼의 기억을 싸움 버튼 밖에서도 쓰게 한다`
  ```
  거듭 누름을 재는 시계를 이름으로 나눈다. 동작은 바뀌지 않는다.
  (#559)
  ```

### [x] Story 5: 추천 줄의 자주 쓰는 명령 버튼
- **Type**: tdd
- **Goal**: 넣은 명령을 추천 줄의 싸움 버튼 뒤에 버튼으로 두고, 누르면 친 것처럼 보내며 잘못 누름을 막는다.
- **Tasks**:
  - [x] T5.1 — 줄의 시험을 먼저 쓰고 실패를 확인한다
    - 새 파일 `packages/client/src/components/SuggestionBar.favorite.test.tsx`. `test/suggestionBar.testutil.tsx`와 `alignClocks`를 쓴다. 견본은 `SuggestionBar.fight.test.tsx`
    - 차례: `도망`, 싸움 버튼, 자주 쓰는 명령(넣은 차례), `봐`. 싸우지 않으면 `도망` 바로 뒤다. 빈 목록이면 주지 않은 때와 같다
    - 이름: 긴 글도 접근 이름은 전체 글이다. 미연결이면 못 쓴다. 눌러도 초점을 가져가지 않고, 누르고 있는 Enter는 막는다
    - 막 옴: 새로 나타난 것, 앞의 명령을 빼 당겨진 것, 싸움이 시작되고 끝나 밀린 것, 밀어 둔 줄이 돌아와 옮겨진 것을 700ms 막고 막은 누름부터 다시 잰다. 키보드도 같다. 마지막으로 보낸 것이 그 버튼이고 줄에 남아 있으면 이 규칙으로는 막지 않는다
    - 같은 자리: 자주 쓰는 명령을 누른 자리로 온 `공격`, 기술, `마셔`, 다른 자주 쓰는 명령, `봐`, `숨어`, `더 보기`를 막는다. 반대로 싸움 버튼과 고른 말을 누른 자리로 온 자주 쓰는 명령도 막는다. 밀어 둔 줄이 돌아와 그 자리로 온 `도망`은 싸움 버튼과 같다
    - `공격`, 다른 자리의 자주 쓰는 명령 차례로 누른 뒤, 자주 쓰는 명령의 자리로 온 `공격`을 막는다
    - 거듭 누름: 보낸 뒤 699ms에는 막고 700ms에는 보낸다. 막은 누름부터 다시 재지 않는다. 자리가 달라도, 키보드여도, 사라졌다 돌아와도 같다. 막힌 뒤 앞의 이름표가 바뀌어 밀려도 처음 보낸 때부터 700ms에 나간다
    - 서로 다른 두 명령을 다른 자리에서 차례로 누르면 둘 다 나간다. 자주 쓰는 `회복수 마셔`와 싸움 버튼의 `마셔`도 시계가 따로다
    - `arriving`과 `blocksPress`가 막는 동안 보내지 않는다
    - 스크롤: 나타나거나 사라지거나 목록이 바뀌면 처음으로 돌아간다. 같은 목록의 새 배열이면 그대로다
    - 사라지거나 나타나 밀린 `수련`과 `숨어`(`guardsHide`)를 막는다
  - [x] T5.2 — App의 시험을 먼저 쓰고 실패를 확인한다
    - 새 파일 `packages/client/src/App.favoriteButtons.test.tsx`. 저장값을 먼저 넣고 그린다. 견본은 `App.fightButtons.test.tsx`
    - 누르면 나가는 프레임, 로그의 명령 줄, 위쪽 방향키로 나오는 이전 명령이 같은 글을 친 것과 같다. 줄임말은 표대로 펼쳐지고 로그에는 펼치기 전의 글이 한 번 남는다
    - 누른 뒤 입력줄의 글, 고른 말, 초점이 그대로다
    - 없는 때: 입력하는 중, 글이나 고른 이름이 있음, 상품을 고름, 한 줄 대화, 글쓰기 칸, 마우스로 쓰는 좁은 창, 넓은 화면, 모르는 명령의 추천 중. 추천이 물러나면 돌아온다
    - 모르는 명령의 추천 중에도 싸움 버튼은 지금처럼 있다
    - 끊기면 못 쓰고, 재접속한 뒤에도 있다. 다른 캐릭터로 들어가면 그 캐릭터의 것이다
    - `설정` 패널에서 넣고 닫으면 줄에 있고, 빼면 사라진다
  - [x] T5.3 — 버튼의 키와 컴포넌트를 만든다
    - `commandLine/favoriteCommands.ts`에 `favoriteKeyOf(text)`를 더한다. 값은 `JSON.stringify(['favorite', text])`
    - 새 파일 `packages/client/src/components/FavoriteButtons.tsx`. 누름을 거르는 차례는 `FightButtons.tsx`와 같다: `blocks`, `note`, `pressArrival`, `blocksRepeat(key, key, at)`, `noteSent`, 보내기. 막은 누름의 자리도 적힌다
    - 가드의 타입은 `FightButtons.tsx`의 것을 내보내 함께 쓰고 이름을 싸움에 묶이지 않게 바꾼다
    - `SuggestionBar.module.css`에 폭의 상한 `10em`과 끝을 줄이는 모양을 더한다. 글자색은 `.action`이다. 높이와 최소 폭은 `.button`의 것을 쓴다
  - [x] T5.4 — SuggestionBar와 InputArea에 잇는다
    - `SuggestionBar.tsx`: 선택 prop으로 글의 목록과 누른 것을 받는 함수를 받는다. `FightButtons` 바로 뒤, 고른 말 앞에 그린다. `drawnKeys`에서는 `fightKeys` 바로 뒤에 넣고, `content`에 목록을 더하고, `fightLabels`에는 넣지 않는다. 두 버튼 컴포넌트에 같은 가드 객체를 넘긴다
    - `InputArea.tsx`: 싸움 버튼의 `shown`을 변수로 빼고 `unknown === null`을 더해 자주 쓰는 명령을 넘긴다. 누르면 `commandLine.onSubmit`에 글을 그대로 넘긴다. `runFromBar`는 글을 비우고 초점을 옮기므로 쓰지 않는다
    - `GameScreen.tsx`: 넣은 명령을 `InputArea`에도 넘긴다
    - 세 파일의 머리말 주석을 고친다
- **Completion Criteria**:
  - [x] RED 확인: T5.1과 T5.2의 시험이 T5.3과 T5.4 전에 실패한다. 없다고 보는 시험은 같은 저장값으로 버튼이 있는 것을 먼저 본다
  - [x] 버튼이 없어서만 실패한 것이 아님을 본다. 가드를 부르지 않는 `FavoriteButtons`로 먼저 그려 막 옴, 같은 자리, 거듭 누름의 시험이 실패하는 것을 확인하고, 그 뒤에 가드를 넣는다
  - [x] `pnpm --filter client exec vitest run src/components/SuggestionBar. src/App.favoriteButtons.test.tsx src/App.fightButtons.test.tsx src/App.fleeButton.test.tsx src/App.phoneKeyboard.test.tsx src/App.suggestionCues.test.tsx src/App.suggestions.test.tsx src/App.unknownCommand.test.tsx`가 통과하고 `Test Files`가 15다(`SuggestionBar.`로 시작하는 것이 8개)
  - [x] 이미 있던 시험 파일을 고치지 않았다: `git diff --name-only --diff-filter=M HEAD -- 'packages/client/src/*.test.ts' 'packages/client/src/*.test.tsx'`의 출력이 비어 있다
  - [x] `wc -l packages/client/src/components/SuggestionBar.tsx packages/client/src/components/InputArea.tsx`에서 두 파일이 모두 800줄 이하다
  - [x] `pnpm exec prettier --check packages/client/src/commandLine/favoriteCommands.ts packages/client/src/components/FavoriteButtons.tsx packages/client/src/components/FightButtons.tsx packages/client/src/components/SuggestionBar.tsx packages/client/src/components/SuggestionBar.module.css packages/client/src/components/SuggestionBar.favorite.test.tsx packages/client/src/components/InputArea.tsx packages/client/src/components/GameScreen.tsx packages/client/src/App.favoriteButtons.test.tsx`가 통과한다
  - [x] 전체 검사가 통과한다
- **Done**: 715d3bf5ffd248160164ff1c23bf1384a3b8c5c5
- **Commit**: `feat(client): 자주 쓰는 명령을 추천 줄의 버튼으로 꺼내 쓴다`
  ```
  싸움 버튼 뒤에 넣은 차례대로 두고, 누르면 친 것처럼 보낸다. 같은
  버튼은 700ms에 한 번만 보내고, 두드리던 자리로 온 것은 막는다. (#559)
  ```

### [x] Story 6: 실제 배치를 보는 e2e
- **Type**: tdd
- **Goal**: 휴대폰 폭에서 버튼의 자리와 크기, 넣고 누르고 새로 고치는 흐름, 패널의 끝까지 닿는지를 브라우저로 확인한다.
- **Tasks**:
  - [x] T6.1 — 가짜 서버로 보는 시험 파일을 만든다
    - 새 파일 `packages/client/e2e/favoriteCommands.spec.ts`. `hasTouch: true`이고 `fakeGameServer.ts`, `touchPress.ts`, `screenFit.ts`의 도우미를 쓴다. 견본은 `fightButtons.spec.ts`와 `gameMenu.spec.ts`
  - [x] T6.2 — 폭 320px과 390px에서 줄의 자리와 크기를 본다
    - 싸우는 중에 `도망`과 `공격`의 상자를 잰 뒤, 다섯 개를 저장하고 새로 고쳐 다시 싸우게 해 상자가 같은지 본다. 두 버튼이 스크롤 없이 다 보인다
    - 다섯 개 가운데 하나는 10em을 넘는 글이다. 폭이 글자 크기의 10배를 넘지 않고 접근 이름은 전체 글이다
    - 다섯 개를 하나씩 밀어 `expectTouchable`로 보고, `pause`로 쉰 뒤 눌러 프레임이 하나씩 나가는지 본다. 그중 하나는 `pressTwice`로 눌러 한 번만 나가는지 본다
  - [x] T6.3 — 넣고 누르고 새로 고치는 흐름을 본다
    - `입력`으로 명령을 보내고, `설정` 패널에서 `넣기`를 누르고, 패널을 닫고, 줄의 버튼을 눌러 처음과 같은 프레임이 나가는지 본다. 새로 고친 뒤에도 버튼이 있다
    - 새로 고칠 때마다 도는 `addInitScript`로 저장값을 넣지 않는다. 지워진 것을 못 본다
  - [x] T6.4 — 설정 패널의 끝까지 닿는지 본다
    - 폭 320px과 390px에서 네 개를 넣고 후보 열 개를 만든 화면에서, 모든 `넣기`와 `빼기`가 높이 44px 이상이고 `넣기`, `빼기`, `로그아웃`, `닫기`가 `expectPressable`을 통과한다
    - 다섯째를 넣은 뒤 `다섯 개까지 넣을 수 있습니다`가 보이고 `로그아웃`에 여전히 닿는다
    - 공백 없는 긴 글이 있어도 패널이 가로로 넘치지 않는다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec playwright test e2e/favoriteCommands.spec.ts --workers=3`이 통과한다(파일 1개)
  - [x] RED 확인: 자주 쓰는 명령을 `FightButtons` 앞에 그리게 잠시 바꾸면 `공격`의 상자를 견주는 시험이, 폭의 상한을 잠시 빼면 폭의 시험이 실패한다. 되돌린 뒤 `git diff --stat HEAD -- packages/client/src`의 출력이 비어 있다
  - [x] `pnpm --filter client exec playwright test e2e/fightButtons.spec.ts e2e/gameMenu.spec.ts e2e/suggestionCues.spec.ts e2e/suggestionBar.spec.ts e2e/phoneKeyboard.spec.ts e2e/overflowFade.spec.ts e2e/roomServices.spec.ts --workers=3`이 통과한다(파일 7개)
  - [x] `pnpm exec prettier --check packages/client/e2e/favoriteCommands.spec.ts`가 통과한다
  - [x] 전체 검사가 통과한다
- **Done**: b11e55dcce96a3eaaec9c6122d6b431c88c2ff04
- **Commit**: `test(client): 자주 쓰는 명령 버튼을 휴대폰 폭에서 확인한다`
  ```
  도망과 공격의 자리, 누르는 크기, 넣고 누르고 새로 고치는 흐름,
  설정 패널의 끝까지 닿는지를 가짜 서버로 본다. (#559)
  ```

### [x] Story 7: 기준 문서
- **Type**: config
- **Goal**: `DESIGN.md`와 `docs/specs/transport-shell.md`가 자주 쓰는 명령의 자리, 규칙, 저장, 한계를 적게 한다.
- **Tasks**:
  - [x] T7.1 — DESIGN.md의 추천 버튼과 설정 패널을 고친다
    - 줄 번호는 이 계획을 쓸 때의 것이다. 고치기 전에 글로 다시 찾는다

    | 줄 | 고칠 것 |
    |---|---|
    | 255 | 친 것과 같이 보내는 버튼에 자주 쓰는 명령을 더한다 |
    | 259~261 | 표에 터치 배치의 빈 입력줄에서 자주 쓰는 명령이 앞에 오는 줄을 더하고, 싸우는 중의 줄에 차례를 적는다. 모르는 명령의 추천 중에는 없다 |
    | 275 | 스크롤이 처음으로 돌아가는 때에 자주 쓰는 명령의 변화를 더한다 |
    | 282~288 | *자주 쓰는 명령* 항목을 싸움 버튼 뒤에 더한다. 보이는 때, 자리, 글자색, 폭 10em, 접근 이름 |
    | 290 | 다시 재지 않는 누름에 이어 누른 자주 쓰는 명령을 더한다 |
    | 292~294 | 누른 자리, 거듭 누름(버튼마다 따로), 막 나타나거나 옮겨진 것의 규칙에 더한다 |
    | 300 | `도망`을 막는 앞선 누름에 더한다 |
    | 302 | 이 브라우저의 설정에 더한다. 터치 배치의 `설정` 패널에만 있다 |
    | 383 | `설정` 패널의 차례와 구역의 구성, 이어 두드린 누름을 적는다 |
  - [x] T7.2 — transport-shell.md의 파일 목록과 시험 목록을 고친다

    | 줄 | 고칠 것 |
    |---|---|
    | 25 | `App.tsx`가 가진 상태에 `useFavoriteCommands`를 더한다 |
    | 29 뒤 | `src/commandLine/favoriteCommands.ts` 항목을 더한다 |
    | 35, 39, 41 | `GameScreen`, `SettingsPanel`, `InputArea`가 넘기고 그리는 것 |
    | 37 | `useStrayTapGuard`를 부르는 곳에 고르는 구역을 더한다 |
    | 39 뒤 | `src/components/FavoriteCommandPicker.tsx` 항목을 더한다 |
    | 89 뒤, 90 | `favoriteCommandsStorage.ts`와 `useFavoriteCommands.ts` 항목, `browserStorage.ts`를 쓰는 것의 목록 |
    | 103 | `SuggestionBar`의 차례와 알리지 않는 누름 |
    | 106 | `useSentFight.ts`를 `useSentButton.ts`로 고치고 `FavoriteButtons.tsx` 항목을 더한다 |
    | 138 뒤 | `e2e/favoriteCommands.spec.ts` 항목을 더한다 |
  - [x] T7.3 — transport-shell.md의 명령, 추천, 두드리던 손가락을 고친다

    | 줄 | 고칠 것 |
    |---|---|
    | 224 | 로그아웃해도 남는 브라우저의 설정에 자주 쓰는 명령이 드는 것 |
    | 248, 258 | 글을 그대로 보내는 버튼에 더한다 |
    | 252 | 이전 명령은 저장하지 않지만 사람이 넣은 명령은 저장한다는 것. 암호를 적은 글은 후보에 없다 |
    | 308~316 | 버튼의 종류의 표에 줄을 더한다 |
    | 333~350 뒤 | **자주 쓰는 명령** 문단을 더한다. 후보의 조건, 보이는 때, 자리, 키, 저장의 열쇠와 모양, 깨진 값, 저장하지 못한 때, 캐릭터가 바뀔 때 |
    | 463, 465, 467 | 자리를 세는 것, 마지막으로 보낸 버튼의 예외, `도망`을 막는 앞선 누름 |
    | 502, 503 | 스크롤과 흐림을 다시 정하는 때 |
    | 542 | 버튼 상태의 추천 줄의 차례 |
    | 567 | 다시 재지 않는 누름과 키보드도 막는 줄. 표에 줄을 더하면 `둘째와 넷째`, `다섯째 줄` 같은 차례의 말을 맞춘다 |
    | 573~575 | 표의 세 줄에 더한다. 고르는 구역에서 `넣기`와 `빼기`를 누른 뒤의 줄도 더한다 |
    | 584~587, 594 | 이어 누름, 재는 법, 자리를 기억하는 법. 594의 줄 번호를 맞춘다 |
    | 878 | `설정` 패널의 차례, 구역이 있는 때, 미연결 |
  - [x] T7.4 — transport-shell.md의 알려진 한계와 결정을 고친다
    - 508~531의 한계에 스펙 §6의 것을 더한다: 적힌 이름 그대로 나감, 새로 고치면 후보가 빔, 다른 캐릭터로 쓴 명령도 후보에 나옴, 지운 줄임말의 이름, 다섯 개면 이름 버튼이 멀어짐
    - 529의 끝 문장처럼 시설의 명령도 자주 쓰는 명령만큼 밀린다
    - 602에 입력줄을 여닫으면 자주 쓰는 명령을 보낸 때도 잊는 것을, 613에 실기기에서 누르는 느낌을 확인하지 않은 것을 더한다
    - 1303 뒤에 결정을 더한다: 누가 고르나, 고르는 방법, 줄임말 표, 저장하는 곳, 개수, 놓는 곳, 줄을 하나 더 두는 안, 거듭 누름, 배치. 근거는 스펙 §4를 쓴다
    - 1330의 가드를 함께 쓰는 곳에 고르는 구역을 더한다
  - [x] T7.5 — 같은 규칙을 적은 곳이 남았는지 찾는다
    - 아래의 결과를 하나씩 보고, 고치지 않은 줄의 까닭을 Story 보고에 적는다

    ```bash
    grep -nE '싸움 버튼|마셔|두드리던|이 브라우저|브라우저에 저장|표시 설정|이야기 소리|설정` 패널|이전 명령' DESIGN.md docs/specs/transport-shell.md
    grep -rnE '설정` 패널|추천 줄|싸움 버튼' docs/specs docs/glossary.md --include='*.md' --exclude='transport-shell.md'
    ```
- **Completion Criteria**:
  - [x] T7.1~T7.4의 표와 목록에 적은 곳과 T7.5에서 찾은 곳을 모두 고쳤거나, 고치지 않은 까닭이 Story 보고에 있다
  - [x] `grep -rn 'useSentFight' docs/specs DESIGN.md --include='*.md'`가 출력 없이 1로 끝난다
  - [x] `grep -c '자주 쓰는 명령' DESIGN.md docs/specs/transport-shell.md`가 두 파일 모두 1 이상이다
  - [x] `for f in src/commandLine/favoriteCommands.ts src/components/favoriteCommandsStorage.ts src/components/useFavoriteCommands.ts src/components/FavoriteCommandPicker.tsx src/components/FavoriteButtons.tsx src/components/useSentButton.ts e2e/favoriteCommands.spec.ts; do test -f "packages/client/$f" && grep -qF "$(basename "$f")" docs/specs/transport-shell.md || echo "없음: $f"; done`의 출력이 비어 있다
  - [x] 문서에 적은 열쇠 `muhan:favoriteCommands:<characterId>:v1`, 상한 다섯 개, 후보 열 개, 80자가 코드와 같다
  - [x] 전체 검사가 통과한다
- **Done**: 0b3cfcd1edc75b8b6537cd479288a86e7abdfcf2
- **Commit**: `docs(specs): 자주 쓰는 명령 버튼을 기준 문서에 적는다`
  ```
  추천 줄의 차례와 막는 규칙, 설정 패널의 구역, 저장, 결정, 알려진
  한계를 DESIGN.md와 transport-shell.md에 맞춘다. (#559)
  ```
