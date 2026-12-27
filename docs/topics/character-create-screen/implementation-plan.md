# Implementation Plan: character-create-screen

## Overview

만들기 규칙을 `shared`로 옮기고(Story 1) → 새 명령과 진행 제한을 지금의 대화 옆에 더하고(Story 2) → 선택과 삭제 화면(Story 3) → 만들기 화면(Story 4)을 새 명령으로 바꾼 뒤 → 쓰는 곳이 없어진 대화를 걷어 낸다(Story 5). Story 4까지는 옛 대화가 서버에 남아 있어 각 Story가 혼자 통과한다. 기준 문서(`docs/specs`)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/character-create-screen/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #547 (병합하면 닫는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/character-create-screen/`에 둔다.

### P-B develop 병합

Story 경계마다 `git fetch origin`과 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한 뒤 P-V를 다시 돌린다. rebase는 하지 않는다. `PROTOCOL_VERSION`이 앞서 있으면 develop의 값 + 1로 다시 매긴다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages/shared/src/protocol/commands.ts`는 797줄이므로 새 명령의 스키마는 새 파일에 둔다. `packages/server/src/ws/fsm/sessionFsm.test.ts`와 `packages/shared/src/protocol/commands.test.ts`는 처음부터 상한을 넘었다. 줄이기만 하고 늘리지 않는다.

### P-F 동결

아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port legacy packages/server/src/repo packages/server/src/ops packages/shared/src/schema docker-compose.yml pnpm-lock.yaml
```

### P-T 기존 테스트에서 고쳐도 되는 곳

- Story 1: 옮긴 이름을 불러오는 줄. `raceModifiers.test.ts`는 옮긴 모듈 옆으로 옮기며 단언은 그대로다.
- Story 2: 이벤트와 명령의 종류를 모두 세는 테스트에 새 종류, 프로토콜 버전, 환경 변수, 진행 제한 시간을 재는 테스트.
- Story 3과 4: 선택, 삭제, 만들기 화면의 옛 모양을 보는 `packages/client`의 테스트와 e2e 접속 도우미.
- Story 5: `session:prompt`, `session:reply`, 없앤 상태와 `isCharacterNameTaken`에 기대는 테스트. 대화가 아니라 다른 규칙을 보려고 만들기 대화를 거치던 테스트는 새 명령으로 옮기고 단언을 지킨다. 대화 자체만 보던 단언은 지우고, 같은 규칙을 새 명령에서 보는 단언의 이름을 로컬 기록에 짝지어 남긴다.

그 밖의 새 사례는 새 테스트 파일에 둔다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, P-F의 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름, 단언, 원인을 보고한다. 컴파일만 깨지고 한 줄로 풀리는 테스트 도우미는 그 한 줄만 고치고 로컬 기록에 남긴다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다. Story 3부터는 `fakeGameServer.ts`를 쓰는 브라우저 테스트도 로컬에서 exit 0이다. compose 스택이 필요한 스펙은 DB를 초기화하므로 로컬에서 돌리지 않고 PR의 CI에서 확인한다. 5173 포트를 다른 프로그램이 쓰고 있으면 그 프로그램을 끄지 않고 다른 포트로 돌린다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`와 `git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 만들기 규칙을 서버와 화면이 함께 쓰게 옮긴다

- **Type**: refactor
- **Goal**: 스펙 §3.2의 이름 판정, 고를 수 있는 값의 범위, 종족 보정표, 캐릭터 상한을 `shared`에 둔다.
- **Tasks**:
  - [x] T1.1 — Add the name check that returns a reason to shared with tests first
    - 앞뒤 공백을 뺀 이름이나 까닭 하나를 돌려준다. 판정 순서는 지금 `createNameSchema`의 순서와 같다: 금지 문자, 이어진 결합 문자, 앞뒤 공백 빼기, 안쪽 공백, 빈 이름, 길이.
  - [x] T1.2 — Move the creation ranges, race modifiers, and character limit to shared
    - 능력치의 상한과 하한, 합, 직업과 종족의 끝, 성별, 무기, 성향의 이름과 코드를 한 모듈에 둔다. 클라이언트가 쓰는 `shared/protocol` 경로로 내보낸다.
  - [x] T1.3 — Use the shared rules in the server
- **Completion Criteria**:
  - [x] P-V 명령이 모두 exit 0
  - [x] 여섯 까닭 가운데 이름만 보고 아는 다섯마다 단언이 있고, 두 까닭에 함께 걸리는 이름은 위의 순서에서 앞선 것을 준다는 단언이 있다
  - [x] `createNameRule.*.test.ts`와 `sessionFsm.stackedMarks.test.ts`의 단언이 그대로 통과한다
  - [x] 서버에 같은 상수나 표의 사본이 남아 있지 않다
  - [x] P-F·P-L·P-T 통과
- **Done**: 706ece54dd7020fabe833351109d2d1eee0e49a2
- **Commit**: `refactor(shared): 캐릭터 만들기 규칙을 서버와 화면이 함께 쓰게 옮긴다`
  ```
  Refs #547
  ```

### [x] Story 2: 한 번에 만들고 지우는 명령

- **Type**: tdd
- **Goal**: 스펙 §3.1의 명령 둘과 이벤트, §3.2의 처리, §3.3의 진행 제한을 넣는다(G2, G3).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the two commands and the entry deadline
  - [x] T2.2 — Add the command and event schemas and raise the protocol version
    - 클라이언트의 이벤트 표에는 새 이벤트를 더하기만 한다. `session:nameRejected`는 일시 오류를 지운다. `session:characterList`는 지금처럼 지우지 않는다. 상한 오류 뒤에 목록이 오기 때문이다. 두 이벤트는 로그에 보이지 않는다.
  - [x] T2.3 — Handle create and delete in the character select state
    - `sessionFsm.ts`에 더하지 않고 새 파일의 처리기로 둔다. 옛 대화는 그대로 둔다. 응답에는 요청의 `id`를 `correlationId`로 싣는다.
  - [x] T2.4 — Give the character select state its own deadline
    - 옛 `create`와 `delete` 상태도 Story 5까지 같은 제한을 쓴다.
- **Completion Criteria**:
  - [x] P-V 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] `session:createCharacter`의 칸마다 범위의 양 끝과 그 바깥, 합 54와 55를 보는 단언이 있다. 범위를 벗어나면 소켓에서 `bad_payload`이고 만들지 않는다
  - [x] C1~C4마다 앞의 조건을 모두 통과한 입력으로 이벤트의 종류와 순서, 상태를 보는 단언이 있다. 띄어쓰기뿐인 이름은 `empty`다
  - [x] 삭제에서 글이 다르면 저장소를 부르지 않고 `rule_rejected`, 남의 캐릭터면 `unauthorized`, 맞으면 지우고 새 목록을 보낸다는 단언이 있다. `찐짜로 `처럼 띄어쓰기가 붙은 글은 다른 글이다
  - [x] 게임에 들어간 뒤에 온 두 명령은 거부되고 아무것도 만들거나 지우지 않는다는 단언이 있다
  - [x] 만들기와 삭제의 저장소 호출마다 기다리는 사이 소켓이 닫히면 보내지도 들어가지도 않는다는 단언이 있다
  - [x] 협상 전의 연결은 `WS_SESSION_DEADLINE_MS`에, 선택 상태의 연결은 `WS_ENTRY_DEADLINE_MS`에 닫히고, 만들기나 삭제의 응답이 뒤의 제한을 다시 잰다는 단언이 있다
  - [x] 실제 인증 어댑터와 DB로 만들기, 이름 중복, 상한, 삭제를 소켓으로 잇는 통합 테스트가 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 3152e6aac72bcaacb8e1b03d01d0fe1fdf1efa8f
- **Commit**: `feat(server,shared): 캐릭터를 한 번에 만들고 지우는 명령을 더한다`
  ```
  Refs #547
  ```

### [x] Story 3: 캐릭터 선택과 삭제 화면

- **Type**: tdd
- **Goal**: 스펙 §3.4의 선택 화면을 넣고 삭제를 새 명령으로 바꾼다(G4, G5).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the select and delete screen
  - [x] T3.2 — Show the character rows with names, titles, and races
    - 들어가는 버튼과 `삭제` 버튼은 한 줄 안의 형제 요소다. 버튼 안에 버튼을 넣지 않는다. 화면은 `DESIGN.md` 「캐릭터 선택」과 `tokens.css`를 따른다.
  - [x] T3.3 — Confirm the deletion in the row
    - 확인 칸이 열리면 초점을 입력칸으로 옮기고, `그만두기`는 그 줄의 `삭제` 버튼으로, 지운 뒤에는 화면의 제목으로 옮긴다.
  - [x] T3.4 — Keep the create button on the old dialog until the next story
    - `새 캐릭터 만들기`는 지금의 선택지 값을 그대로 보낸다. 옛 삭제 선택지는 보이지 않는다.
  - [x] T3.5 — Update the end-to-end entry helpers
- **Completion Criteria**:
  - [x] P-V 명령과 브라우저 테스트가 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 한 줄에 이름, 레벨, 직업과 칭호, 종족이 글로 있고, 들어가는 버튼의 접근 이름에 캐릭터 이름이 있다는 단언이 있다
  - [x] 캐릭터가 없을 때, 하나일 때, 다섯일 때의 화면을 보는 단언이 있다
  - [x] `찐짜로`를 정확히 넣어야 `삭제`가 눌리고, 보낸 뒤 답이 올 때까지 다시 눌리지 않으며, 거부되면 다시 누를 수 있다는 단언이 있다
  - [x] 연결되지 않은 동안 들어가기와 삭제가 눌리지 않는다는 단언이 있다
  - [x] 버튼을 이어서 두 번 눌러도 명령이 하나라는 단언이 있다
  - [x] `새 캐릭터 만들기`가 지금의 선택지 값을 그대로 보내고, 옛 삭제 선택지가 보이지 않는다는 단언이 있다
  - [x] 가짜 서버 브라우저 테스트가 키보드만으로 삭제하고 들어가기를 잇고, 폭 360px에서 가로로 넘치지 않는다
  - [x] P-F·P-L·P-T 통과
- **Done**: 5aad594eae95371247431f71d523b61a901aa972
- **Commit**: `feat(client): 캐릭터를 한 줄로 고르고 지우는 방법을 알려 준다`
  ```
  Refs #547
  ```

### [x] Story 4: 한 화면에서 캐릭터를 만든다

- **Type**: tdd
- **Goal**: 스펙 §3.4의 만들기 화면을 넣는다(G1, G2, G3, G5).
- **Tasks**:
  - [x] T4.1 — Write failing tests for the create screen
  - [x] T4.2 — Add the draft state and the rules for what is still missing
    - 화면과 떼어 놓은 순수 모듈로 둔다. 상태는 `App`이 갖는다. `App`은 게임이 붙어 있는 동안 떨어지지 않으므로 재연결해도 남는다.
  - [x] T4.3 — Build the choices, the stat buttons, and the summary
    - 고르는 칸은 라디오 묶음(`fieldset`, `legend`)이다. 능력치 버튼의 접근 이름에 능력치의 이름이 있고, 남은 점수가 바뀌면 스크린 리더에 알린다.
  - [x] T4.4 — Send the draft and show the name rejection at the name field
    - 이름 칸은 `aria-invalid`와 `aria-describedby`로 까닭과 잇는다. 보내기 전에도 같은 규칙으로 본다.
  - [x] T4.5 — Add the back button and drop the draft after entering
- **Completion Criteria**:
  - [x] P-V 명령과 브라우저 테스트가 모두 exit 0
  - [x] T4.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 처음에는 고른 것이 없고 능력치만 12, 10, 12, 10, 10이며, 덜 고른 칸의 이름이 모두 나온다는 단언이 있다
  - [x] `개구리족`이 없고 직업 여덟, 종족 여덟이 있다는 단언이 있다
  - [x] 능력치의 `+`와 `-`가 스펙의 조건에서 꺼지고, 종족을 바꾸면 보정을 더한 값이 바뀌며, 보내는 값에는 보정이 없다는 단언이 있다
  - [x] 스펙의 까닭 문구 여섯마다 단언이 있고, 거부된 뒤 다른 칸이 그대로이며 초점이 이름 칸에 있다는 단언이 있다
  - [x] 두 번 눌러도 명령이 하나이고, 답을 기다리다 연결이 끊기거나 `error`를 받으면 다시 누를 수 있다는 단언이 있다
  - [x] 재연결한 뒤와 `돌아가기` 뒤에 고른 내용이 남고, 게임에 들어간 뒤와 로그아웃한 뒤에는 남지 않는다는 단언이 있다
  - [x] 상한에 걸리면 선택 화면으로 돌아가 문구를 보인다는 단언이 있다
  - [x] 가짜 서버 브라우저 테스트가 키보드만으로 만들기 → 이름 거부 → 고치기 → 들어가기를 잇고, 도중의 재연결을 견디며, 폭 360px에서 가로로 넘치지 않는다
  - [x] P-F·P-L·P-T 통과
- **Done**: d3c63cc0e66364b6e43cf201dd5665a775bf3322
- **Commit**: `feat(client): 캐릭터를 한 화면에서 골라 만든다`
  ```
  Refs #547
  ```

### [ ] Story 5: 단계마다 묻던 대화를 없앤다

- **Type**: refactor
- **Goal**: 스펙 §3.1과 §3.2에서 없애기로 한 대화와 상태를 서버, `shared`, 클라이언트에서 걷어 낸다.
- **Tasks**:
  - [ ] T5.1 — Move the tests that used the dialog to the new commands
  - [ ] T5.2 — Open the select screen from the character list alone
    - 재연결 뒤에도 목록을 받을 때 선택 화면이 된다. 이미 게임에 들어간 상태는 목록으로 바뀌지 않는다.
  - [ ] T5.3 — Remove the create and delete states and their handlers
  - [ ] T5.4 — Remove the prompt event, the reply command, and the unused port method
- **Completion Criteria**:
  - [ ] P-V 명령과 브라우저 테스트가 모두 exit 0
  - [ ] 아래 검색의 출력이 0줄이고 exit 1이다. `version.ts`의 이력 주석은 뺀다
    ```bash
    grep -rnE 'session:prompt|session:reply|[pP]romptKind|[pP]romptOption|SessionPrompt|createProgress|deleteProgress|isCharacterNameTaken|pendingSelectError' packages --include='*.ts' --include='*.tsx' --exclude=version.ts --exclude-dir=node_modules --exclude-dir=dist
    ```
  - [ ] 지운 단언마다 같은 규칙을 새 명령에서 보는 단언이 로컬 기록에 짝지어져 있거나, 대화가 없어져 규칙도 없어졌다는 까닭이 있다
  - [ ] 선택 상태에 들어가면 `session:characterList` 하나만 보낸다는 단언이 있다
  - [ ] `PROTOCOL_VERSION`이 develop의 값 + 1이고 이력 주석에 더한 것과 없앤 것이 함께 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `refactor(server,shared,client): 캐릭터 만들기를 단계마다 묻던 대화를 없앤다`
  ```
  Closes #547
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 옛 대화에 기대는 테스트가 많아 지우면서 지키던 규칙까지 잃는다 | 마지막 Story로 미루고, 지운 단언마다 대신하는 단언을 짝지어 남긴다 |
| 중간 Story에서 두 방식이 함께 있어 화면이 어긋난다 | Story마다 만들기, 선택, 삭제를 끝까지 하는 브라우저 테스트를 돌린다 |
| 진행 제한을 늘려 놀고 있는 연결이 오래 남는다 | 협상 전 제한은 그대로 두고, 계정별과 전체 연결 상한이 이미 있다 |
| compose e2e의 접속 도우미가 로컬에서 확인되지 않는다 | 같은 도우미의 선택 부분을 가짜 서버 테스트에서도 쓰고, CI에서 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: 한 화면에서 고르고 고치고 나갈 수 있으며, 한 번 눌러 게임에 들어간다
- [ ] G2: 쓸 수 없는 이름의 까닭이 이름 칸 옆에 나오고 다른 칸은 남는다
- [ ] G3: 만들기 화면에서 10분을 써도 끊기지 않고, 끊겨도 고른 것이 남는다
- [ ] G4: 선택 화면이 글로 보이고, 지우기가 들어가기와 섞이지 않으며 무엇을 칠지 알려 준다
- [ ] G5: 키보드만으로, 폭 360px에서도 끝까지 할 수 있다
