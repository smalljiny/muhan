# Implementation Plan: character-name-case-uniqueness

## Overview

ASCII 대소문자만 다른 캐릭터 이름을 새로 만들지 못하게 하고, 이미 있는 겹침을 보여 주는 읽기 전용 명령 `ops:names check`를 더한다. 새 캐릭터 문서에만 저장 전용 필드 `nameKey`를 넣고 부분 unique 인덱스로 지킨다. 기존 문서는 바꾸지 않는다.

Story는 넷이다. 저장소(1) → 생성 대화(2) → 점검 CLI(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다. Story 1만 있어도 겹치는 생성은 거부되지만 안내는 지금처럼 `error{internal}`이다. 이유를 알리고 이름 단계로 돌아가는 동작은 Story 2에서 생긴다.

## Spec Reference

> Based on: `docs/topics/character-name-case-uniqueness/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #409 (첫 항목만. 공지 반복 제한이 남아 닫지 않는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호와 줄 수는 develop 707905d8에서 읽은 값이다. 줄이 밀렸으면 같은 텍스트나 함수 이름을 따른다. 이 계획은 코드를 읽어서만 썼다. 빌드와 테스트는 돌리지 않았다.

### P-0 착수와 도우미

셸을 새로 열 때마다 실행한다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
removed() { git diff -U0 "$MB" -- "$@" | grep -E '^-[^-]' ; }
```

- 첫 Story 전에 `gh pr diff 414 --name-only`로 PR #414(#405)와 겹치는 파일을 본다. P-L·P-T의 파일이 나오면 P-B대로 그 변경을 합친 뒤 줄 번호를 다시 찾는다.
- 새 파일은 만들자마자 `git add -N -- <path>`로 `git diff "$MB"`에 잡히게 한다.
- 로컬 기록은 `docs/_local/topics/character-name-case-uniqueness/`(git-ignored)에 둔다.

### P-L 줄 수 상한

기존 코드 파일은 800줄을 넘기지 않고, 새 파일은 테스트를 포함해 400줄 미만이다. 첫 Story 전에 `git show "$MB:<path>" | wc -l`을 `line-baseline.txt`에 남기고, 커밋 전 `wc -l <path>`가 기준 + N 이하인지 본다.

| 파일 (`packages/server/src/`) | 실측 | N | Story |
|---|---|---|---|
| `repo/characterRepository.ts` | 197 | +100 | 1·3 |
| `repo/types.ts` | 40 | +15 | 1 |
| `info/whoList.ts` | 95 | +2 | 1 |
| `auth/sessionAuthPort.ts` | 90 | +25 | 2 |
| `auth/firebaseSessionAuthAdapter.ts` | 151 | +20 | 2 |
| `auth/inMemorySessionAuthAdapter.ts` | 109 | +30 | 2 |
| `ws/fsm/sessionFsm.ts` | 427 | +50 | 2 |

`ws/fsm/sessionFsm.test.ts`는 이미 1950줄이라 P-T의 한 줄만 더한다. 새 케이스는 모두 새 테스트 파일에 쓴다.

### P-F 동결

각 Story 커밋 전에 아래 명령이 exit 0이고 출력이 없다. `packages/shared`가 들어 있어 와이어와 `PROTOCOL_VERSION`이 바뀌지 않았음도 함께 확인한다.

```bash
git diff --exit-code "$MB" -- \
  packages/shared packages/client packages/port data/world \
  packages/server/src/index.ts \
  packages/server/src/ws/plugin.ts \
  packages/server/src/ws/fsm/sessionDeciders.ts \
  packages/server/src/ws/fsm/sessionModel.ts \
  packages/server/src/repo/characterBackfill.ts \
  packages/server/src/repo/characterSchemas.ts \
  packages/server/src/auth/devSeedCharacter.ts \
  packages/server/src/family/familyStore.ts \
  packages/server/src/ops/opsEnv.ts \
  packages/server/src/ops/opsOutput.ts \
  packages/server/src/info/whoList.test.ts \
  packages/server/src/ws/handlers/family.caseTwins.test.ts \
  packages/server/src/ws/handlers/marriageMarry.test.ts \
  docs/topics/character-name-case-uniqueness/spec.md
```

develop을 합친 뒤에는 `MB`를 다시 계산하므로 병행 토픽의 변경은 잡히지 않는다.

### P-T 깨질 기존 테스트 허용 목록

기존 테스트는 아래 자리만 고친다. "추가"는 스펙 §3.9 표에 없던 자리다.

| # | 파일:줄 (`packages/server/src/`) | 까닭 | 처리 | Story |
|---|---|---|---|---|
| G1 | `repo/characterRepository.finger.test.ts:105` | `Kim`·`kim`을 `repo.insert`로 함께 만든다 | 이 줄만 원시 `insertOne`으로. 표와 단언은 그대로 | 1 |
| G2 | `repo/characterRepository.findActiveByName.test.ts:82-83` | 같음 | 두 줄만 원시 `insertOne`으로 | 1 |
| G3 | `family/familyStore.test.ts:58` | `real()`이 `abc`·`Abc`·`ABC`·`aBc`·`abC`를 만든다 | 시드를 원시 삽입으로 | 1 |
| G4 추가 | `repo/characterRepository.test.ts:519` | `insert`한 문서의 원시 값을 `toEqual(existing)`으로 전체 비교한다. `nameKey`가 더 있어 깨진다 | 기대값을 `{ ...existing, nameKey: '기존' }`으로 | 1 |
| G5 추가 | `auth/firebaseSessionAuthAdapter.test.ts:257` | 생성한 원시 문서를 strict `characterSchema`로 검사한다. `nameKey` 때문에 거부된다 | `nameKey`가 `'새캐릭'`인지 보고, 그 키를 뺀 나머지를 같은 스키마로 검사한다 | 1 |
| G6 | `ws/frameSerialization.regression.test.ts:62·120·172·224` | `SessionAuthPort` 가짜 객체 넷(컴파일) | 각각 `isCharacterNameTaken` 한 줄 | 2 |
| G7 | `ws/fsm/sessionFsm.test.ts:243` | 같은 가짜 객체(컴파일) | 한 줄 | 2 |

고치지 않고 통과해야 하는 테스트:

- `characterRepository.test.ts:190-194`(같은 이름 거부), `:234-241`(첫 `{name:1}` 인덱스가 unique), `:522-531`(`insertIfAbsent`의 code 11000).
- `devSeedCharacter.integration.test.ts`(원시로 넣은 문서의 전후 비교와 E11000 전파), `sessionAuthAssembly.integration.test.ts`, `sessionAuthFlow.integration.test.ts`, `inMemorySessionAuthAdapter.test.ts`, 패거리 운영 CLI 테스트.
- 포트 가짜를 `as unknown as SessionAuthPort`로 만드는 `frameSerialization.regression.test.ts:280`과 `quota.gate.test.ts:181`. 생성 대화에 들어가지 않는다.
- 저장소 가짜(`as unknown as CharacterRepository`와 `Pick`)는 새 메서드를 부르지 않아 컴파일도 동작도 그대로다.

첫 Story 전에 아래를 다시 돌려 `guard-grep.txt`에 남긴다. 표에 없는 정확 비교나 포트 가짜가 나오면 P-X를 따른다.

```bash
grep -rnE 'SessionAuthPort = \{|sessionAuth: \{|as unknown as (SessionAuthPort|CharacterRepository)' packages/server/src --include='*.ts'
grep -rnE "collection(<.*>)?\('characters'\)|\.indexes\(\)|listIndexes" packages/server/src --include='*.test.ts' --include='*.testutil.ts'
grep -rnE 'characterSchema\.(parse|safeParse)\(raw|expect\(raw\)\.to(Strict)?Equal' packages/server/src --include='*.test.ts'
```

### P-X 계획 밖 변경

- P-T 밖의 기존 테스트가 컴파일만 깨지고 `isCharacterNameTaken` 한 줄로 풀리면 그 한 줄만 더하고 기록한다.
- 단언이 깨지면 먼저 구현이 원인인지 본다. 구현으로 풀리지 않거나 P-F 파일을 고쳐야 하면 커밋하지 않고 멈춰 테스트 이름과 원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전에 모두 exit 0이다. 실 Mongo 통합 테스트와 커버리지 80%가 포함된다.

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
```

클라이언트를 고치지 않으므로 새 e2e는 없다. 기존 e2e는 CI에서 확인한다.

### P-B 병행 토픽 (#396 `weapon-proficiency`)

Story 경계마다 `git fetch origin` 뒤 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗하면 `git merge --no-commit origin/develop`으로 합치고, 충돌을 정리해 병합 커밋을 만든다. 그다음 `MB`와 P-L 기준을 다시 재고 P-T의 grep과 P-V를 다시 돌린다.

| 충돌 자리 | 처리 |
|---|---|
| `characterRepository.ts` `parseCharacterDoc` | `nameKey` 제거를 backfill 체인의 입력에 두고, 상대가 늘린 체인은 그대로 남긴다 |
| `firebaseSessionAuthAdapter.ts` `createCharacter` | 문서 리터럴은 상대 것을 쓰고, 이 토픽은 `insert` 호출을 감싼 부분만 둔다 |
| `characterRepository.test.ts`·`firebaseSessionAuthAdapter.test.ts` | 상대 변경을 남기고 G4·G5만 다시 적용한다 |

프로토콜 번호는 이 토픽이 고치지 않으므로 상대 값을 그대로 받는다.

### P-M 커밋

- `git add -- <path> …`로 경로를 지정한다. `git add -A`·`git add .`·`git commit -a`는 쓰지 않는다.
- 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.
- 커밋 전 `git diff --cached --name-only`에 이 Story의 파일과 추적 토픽 폴더의 진행 표시만 있는지 본다.

## 스펙과 달라진 점

| # | 스펙 | 계획 | 이유 |
|---|---|---|---|
| C1 | §3.9 깨지는 테스트 표. `characterRepository.test.ts`는 `:234-241`만 언급 | G4 추가 | `:519`가 원시 문서 전체를 비교한다 |
| C2 | §3.7 `firebaseSessionAuthAdapter.test.ts`는 "고치지 않거나 오류 변환 한 건 추가" | G5 추가 | `:257`이 원시 문서를 strict 스키마로 검사한다. 저장 전용 필드가 있으면 반드시 깨진다 |
| C3 | §3.10 Story 3개 | 4개. 문서는 마지막 Story | 코드와 문서의 타입이 다르다 |
| C4 | §3.1 저장소 변경에 `listNameOverlaps` 포함 | Story 3에서 더한다 | 쓰는 곳이 점검 CLI뿐이다 |
| C5 | §3.7 기준 문서 넷 | `auth-session.md`와 `mail.md:81`도 고친다 | 포트 메서드 표가 `auth-session.md`에 있다. `mail.md`는 대소문자 무시 콜레이션 인덱스를 두지 않는다고 적어 새 `name_ci`와 어긋나 보인다 |
| C6 | §3.5 묶음 안 순서를 정하지 않음 | `name` 오름차순(코드 유닛 비교), 같으면 `_id` 오름차순 | 리뷰 메모 반영. 출력이 늘 같다 |

## Story List

### [x] Story 1: 저장소의 접은 이름 유일성

- **Type**: tdd
- **Goal**: 접은 이름이 같은 캐릭터의 삽입을 동시 요청까지 포함해 거부하고, 기존 문서와 겹침은 그대로 둔다(G1~G3, 스펙 §3.2·§3.3, D1~D4·D7).
- **Tasks**:
  - [x] T1.1 — Write failing repository tests for folded name uniqueness
    - 새 `packages/server/src/repo/characterRepository.nameKey.test.ts`(`createMongoTestDb`, 전용 DB 이름).
    - `Kim`이 있으면 `kim`·`KIM` 삽입이 `DuplicateCharacterNameError`다. 상대가 새 문서, 키 없는 문서, 삭제된 문서인 경우를 각각 본다. `isNameTaken`도 같은 표로 보고, 없는 이름은 거짓이다.
    - `Kim`과 `kim`을 `Promise.allSettled`로 넣으면 하나만 성공하고 문서도 하나다.
    - 인덱스 판정: `nameKey`를 가진 원시 `insertOne` 둘 중 둘째가 code 11000이고 `keyPattern`이 `{nameKey: 1}`이다. `nameKey`가 있는 문서를 원시로 넣고 `insert`하면 사전 조회에 걸리지 않으므로 중복 키 오류가 `DuplicateCharacterNameError`로 바뀌는지 확정적으로 볼 수 있다.
    - 키 없는 `Kim`·`kim`이 있는 컬렉션에서 `init()`이 성공하고, 두 문서의 원시 값이 그대로이며 `findById`로 읽힌다. `init()`을 두 번 불러도 성공한다. 이 케이스는 인덱스가 없는 컬렉션에서 시작한다.
    - 전각 `Ｋim`과 `Kim`은 순서와 무관하게 함께 만들어진다. 먼저 있는 쪽이 키 없는 문서여도 같다. 한글 이름은 완전히 같을 때만 거부된다.
    - `findById`·`findByAccount` 결과에 `nameKey`가 없고, `updateById`·`softDelete` 뒤에도 원시 문서에 남는다. `_id` 중복은 이름 오류로 바뀌지 않는다. `insertIfAbsent`도 키를 기록한다.
  - [x] T1.2 — Move foldAscii into util and re-export it from whoList
    - 새 `packages/server/src/util/foldAscii.ts`. `whoList.ts`는 import해 쓰고 재-export한다. 다른 import 경로는 고치지 않는다.
  - [x] T1.3 — Store nameKey and enforce it on insert
    - `repo/types.ts`에 `DuplicateCharacterNameError`.
    - `init()`은 기존 `{name:1}` unique와 `{accountId:1}`을 먼저 만들고 부분 unique `{nameKey:1}`, `name_ci` 순서로 잇는다.
    - 기존 문서 조회는 비공개 메서드 하나로 두고 `insert`와 `isNameTaken`이 함께 쓴다. 필터는 `{name, nameKey: {$exists: false}}`, 콜레이션은 `name_ci`와 같은 값이고, 후보를 `foldAscii`로 다시 비교한다.
    - `insert`는 code 11000이고 `keyPattern`에 `name`이나 `nameKey`가 있을 때만 오류를 바꾼다. `insertIfAbsent`는 `$setOnInsert`에 키만 더하고 오류는 그대로 던진다.
    - `parseCharacterDoc`은 backfill 전에 새 객체로 `nameKey`를 뺀다. 입력 문서를 바꾸지 않는다.
  - [x] T1.4 — Update the existing tests that seed case twins or compare raw documents
    - G1~G5만 고친다. 원시 삽입에는 "이 변경 전에 만든 캐릭터"라는 주석을 단다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/repo/characterRepository.nameKey.test.ts src/repo/characterRepository.test.ts src/repo/characterRepository.finger.test.ts src/repo/characterRepository.findActiveByName.test.ts src/family/familyStore.test.ts src/auth/firebaseSessionAuthAdapter.test.ts` exit 0이고 건너뛴 테스트가 없다
  - [x] 정의 하나: `grep -rln 'function foldAscii' packages/server/src --include='*.ts'` 출력이 `packages/server/src/util/foldAscii.ts` 한 줄, exit 0
  - [x] 키는 저장소 안에만 있다: `grep -rlw 'nameKey' packages/server/src --include='*.ts' --exclude='*.test.ts'` 출력이 `packages/server/src/repo/characterRepository.ts` 한 줄, exit 0
  - [x] 조회 단언 보존: `removed packages/server/src/repo/characterRepository.finger.test.ts packages/server/src/repo/characterRepository.findActiveByName.test.ts packages/server/src/family/familyStore.test.ts | grep -F 'expect('` 출력 0줄, exit 1
  - [x] 개발 시드 보존: `git diff --exit-code "$MB" -- packages/server/src/auth/devSeedCharacter.integration.test.ts` exit 0이고 그 테스트가 통과한다
  - [x] P-L·P-F·P-T(G1~G5만) 통과
- **Done**: eb527d96b1ba96921fc149dd73c5f8f20eb46bf7
- **Commit**: `feat(server): 대소문자만 다른 캐릭터 이름을 저장소에서 막는다`
  ```
  새 캐릭터에 영문을 소문자로 접은 이름을 함께 저장하고 유일 인덱스를 건다.
  이전에 만든 캐릭터는 바꾸지 않고 삽입 전에 조회해 막는다. 그래서 이미
  겹친 이름이 있어도 서버가 뜨고 그 캐릭터들은 그대로 접속할 수 있다.

  Refs #409
  ```

### [x] Story 2: 생성 대화의 이름 거부

- **Type**: tdd
- **Goal**: 쓸 수 없는 이름을 이름 단계에서 알리고, 확정 때 경합에서 지면 이름 단계로 돌려보낸다(G4, 스펙 §3.4, D8~D10).
- **Tasks**:
  - [x] T2.1 — Write failing adapter contract tests
    - 새 `packages/server/src/auth/characterNameTaken.contract.test.ts`: 두 어댑터를 같은 표로 돌린다. 다른 계정의 `Kim`이 있을 때 `isCharacterNameTaken`은 `kim`·`KIM`에 참, `Lee`에 거짓이다. `createCharacter('kim')`은 `CharacterNameTakenError`이고 목록이 늘지 않는다. 이름은 입력한 대소문자로 저장된다.
    - 실 어댑터만: 삭제된 이름도 참이다. 저장소의 다른 오류는 바꾸지 않고 던진다.
  - [x] T2.2 — Add the name contract to the port and both adapters
    - `sessionAuthPort.ts`: `isCharacterNameTaken(name)`과 `CharacterNameTakenError`. 안내용 조회이고 최종 판정은 `createCharacter`라고 적는다.
    - `firebaseSessionAuthAdapter.ts`: `insert` 호출만 감싸 `DuplicateCharacterNameError`를 바꾼다. 문서 리터럴은 건드리지 않는다.
    - `inMemorySessionAuthAdapter.ts`: 모든 계정의 목록을 `foldAscii`로 비교한다.
    - G6·G7의 가짜 객체에 한 줄씩 더한다.
  - [x] T2.3 — Write failing FSM tests for both rejection points
    - 새 `packages/server/src/ws/fsm/sessionFsm.nameTaken.test.ts`.
    - 이름 단계: 겹치면 이벤트가 `error{rule_rejected}` 하나이고 진행이 `name`에 머물며 데드라인을 다시 걸지 않는다. 이어서 다른 이름을 넣으면 `gender`로 간다. 형식 거부는 조회 없이 `session_state`다. 다른 단계는 조회하지 않는다.
    - 확정: 충돌하면 `session:prompt{create:name}` 다음 `error{rule_rejected}` 순서이고, 진행이 `{step:'name', collected:{}}`이며 `enterWorld`를 부르지 않는다.
    - 두 곳 모두 기다리는 사이 닫히면 이벤트·진행 변경·데드라인 재설정이 없고 `create`를 돌려준다. 조회와 생성의 다른 오류는 그대로 전파된다.
  - [x] T2.4 — Check the name step and recover from a confirm conflict
    - `sessionFsm.ts`: 문구 상수는 하나이고 스펙 §3.4의 문장 그대로다. 두 처리를 작은 함수로 빼 `createHandler.handleInput`을 50줄 미만으로 유지한다.
    - `try`는 `createCharacter` 호출만 감싼다. 뒤의 `hydrate` 오류는 지금처럼 전파된다. 되돌릴 때는 `advanceCreate`를 쓴다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/auth/characterNameTaken.contract.test.ts src/ws/fsm/sessionFsm.nameTaken.test.ts src/ws/fsm/sessionFsm.test.ts src/ws/frameSerialization.regression.test.ts src/ws/sessionAuthFlow.integration.test.ts` exit 0이고 건너뛴 테스트가 없다
  - [x] 문구 하나: `grep -cF '이미 있는 이름입니다. 영문 대소문자만 다른 이름도 쓸 수 없습니다.' packages/server/src/ws/fsm/sessionFsm.ts` 출력 1, exit 0
  - [x] 기존 FSM 테스트 보존: `git diff --numstat "$MB" -- packages/server/src/ws/fsm/sessionFsm.test.ts`가 추가 1·삭제 0, 같은 명령의 `packages/server/src/ws/frameSerialization.regression.test.ts`가 추가 4·삭제 0
  - [x] 생성 문서 리터럴 보존: `removed packages/server/src/auth/firebaseSessionAuthAdapter.ts | grep -E 'dto\.|seed|START'` 출력 0줄, exit 1
  - [x] P-L·P-F·P-T(이 Story는 G6·G7만) 통과
- **Done**: a9f47c7a495d266ed054ad332161b05c79040d74
- **Commit**: `feat(server): 쓸 수 없는 캐릭터 이름을 이름 단계에서 알린다`
  ```
  이름을 넣으면 이미 있는 이름인지 바로 확인해 이유를 알리고 다시 입력받는다.
  확정하는 순간 다른 사람이 먼저 만들었으면 이름 단계로 돌아간다. 전에는
  마지막 단계에서 내부 오류만 보이고 같은 오류를 되풀이했다.

  Refs #409
  ```

### [x] Story 3: 겹친 이름 점검 명령

- **Type**: tdd
- **Goal**: `ops:names check`로 기존 겹침을 DB에 쓰지 않고 보여 준다(G5, 스펙 §3.5, D5).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the overlap query and the CLI
    - 새 `packages/server/src/ops/nameCheckCli.test.ts`(실 Mongo). 겹친 캐릭터는 원시로 넣는다.
    - 겹침 없음이면 `겹치는 이름이 없습니다.`와 종료 코드 0이다.
    - 겹침 있음이면 묶음이 접은 이름 순서로 나오고 끝줄이 `겹치는 이름 <n>묶음, 캐릭터 <m>명`이며 종료 코드 0이다. 삭제된 캐릭터에는 삭제 표시가 있고, `status`가 없는 옛 문서는 삭제가 아니다. 겹치지 않은 이름과 계정 id는 나오지 않는다.
    - 묶음 안 순서: `name` 오름차순(코드 유닛 비교), 같으면 `_id` 오름차순이다. `kim`·`KIM`·`Kim`을 섞어 넣고 `KIM`, `Kim`, `kim` 순서를 정확히 비교한다. 이름이 같은 두 캐릭터는 unique 인덱스가 없는 컬렉션에 `_id` 역순으로 넣어 확인한다.
    - 줄바꿈이 든 이름은 `\n`으로 드러나고 출력 줄이 늘지 않는다.
    - 인자 없음, 모르는 하위 명령, 남는 인자는 사용법과 종료 코드 1이고 조회하지 않는다. DB 오류는 종료 코드 2이고 접속 문자열을 가린다.
    - 실행 전후의 문서 전체와 인덱스 목록이 같다. 인덱스를 만들지 않은 컬렉션에서도 본다.
  - [x] T3.2 — Add the read-only overlap query and CLI body
    - `characterRepository.ts`의 `listNameOverlaps()`: `_id`·`name`·`status`만 읽어 `foldAscii`로 묶고 위 순서로 정렬한다. 비교는 `<`·`>`로 하고 `localeCompare`를 쓰지 않는다.
    - 새 `packages/server/src/ops/nameCheckCli.ts`: `familyCli.ts`처럼 의존과 출력을 주입받고 종료 코드를 돌려준다.
  - [x] T3.3 — Wire the entry point, script, and coverage exclusion
    - 새 `packages/server/src/ops/nameCheckMain.ts`: `familyMain.ts`와 같은 구성에서 `init()`만 뺀다.
    - `packages/server/package.json`에 `ops:names`, `vitest.config.ts` 커버리지 제외에 한 줄. `knip.json`은 `src/ops/*Main.ts`를 이미 진입점으로 보므로 고치지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ops/nameCheckCli.test.ts` exit 0이고 건너뛴 테스트가 없다
  - [x] 묶음 안 순서(`name` 코드 유닛 오름차순, 같으면 `_id` 오름차순) 테스트가 위 실행에 들어 있고, `grep -nF 'localeCompare(' packages/server/src/ops/nameCheckCli.ts packages/server/src/repo/characterRepository.ts` 출력 0줄, exit 1
  - [x] 인덱스를 만들지 않는다: `grep -nE '^[^/*]*\.(init|createIndex)\(' packages/server/src/ops/nameCheckMain.ts packages/server/src/ops/nameCheckCli.ts` 출력 0줄, exit 1
  - [x] 빌드 산출물 실행: `pnpm build` 뒤 `env -i PATH="$PATH" node packages/server/dist/ops/nameCheckMain.js check`가 exit 2이고 stderr에 `MONGODB_URI`가 있다
  - [x] `grep -c '"ops:names"' packages/server/package.json`과 `grep -c 'src/ops/nameCheckMain.ts' packages/server/vitest.config.ts`가 각각 1
  - [x] `pnpm knip | grep -E 'nameCheck|foldAscii|CharacterNameTaken|DuplicateCharacterName'` 출력 0줄, exit 1. 나오면 쓰지 않는 export를 지운다
  - [x] P-L·P-F·P-T(이 Story에서 고치는 기존 테스트 없음) 통과
- **Done**: 8ce851b8c89dcd926a5f28ee3b977c2bc292388b
- **Commit**: `feat(server): 대소문자만 다른 기존 이름을 찾는 명령을 더한다`
  ```
  ops:names check가 영문 대소문자만 다른 캐릭터를 묶어 이름, id, 삭제 여부를
  보인다. 읽기만 하고 인덱스도 만들지 않아 서버가 떠 있거나 배포하기 전에도
  돌릴 수 있다. 겹친 이름을 어떻게 할지는 운영자가 정한다.

  Refs #409
  ```

### [ ] Story 4: 이름 유일성 기준 문서

- **Type**: config
- **Goal**: 저장 규칙과 거부 동작, 되돌리는 절차를 기준 문서에 옮기고 기존 한계 설명을 고친다(스펙 §3.6·§3.7).
- **Tasks**:
  - [ ] T4.1 — Document storage, rollback, and the creation dialogue
    - `docs/specs/persistence.md`: `name` 행(:31)과 `CharacterRepository` 단락(:172)에 `nameKey`, 인덱스 둘, 삽입 규칙, `isNameTaken`·`listNameOverlaps`. 되돌리기 전에 실행할 `updateMany` 명령과 하지 않았을 때의 결과.
    - `docs/specs/account-character.md`: 저장소 절(:52-59)과 생성 인터뷰(:88 이후)에 거부 시점 둘과 문구, D1~D10 가운데 계속 유효한 결정. `ops:names`의 사용법, 출력 순서, 종료 코드.
    - `docs/specs/auth-session.md`: 포트 표(:37-42)에 `isCharacterNameTaken`, `createCharacter` 행에 `CharacterNameTakenError`.
  - [ ] T4.2 — Narrow the known limits in marriage, family, and mail docs
    - `marriage.md:214`와 `family-guild.md:304`: 새로는 생기지 않고 이전에 만든 캐릭터에만 남는다고 고치고 `ops:names check`를 안내한다. 하위 증상 설명은 그대로 둔다.
    - `mail.md:81`: 받는 사람 조회가 콜레이션 인덱스를 쓰지 않는다는 뜻으로 좁힌다(C5).
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -lF 'nameKey' docs/specs/persistence.md docs/specs/account-character.md` 출력 2줄, exit 0
  - [ ] 되돌리기 절차: `grep -cF 'db.characters.updateMany(' docs/specs/persistence.md` 출력 1 이상, exit 0
  - [ ] `grep -lF 'ops:names' docs/specs/account-character.md docs/specs/marriage.md docs/specs/family-guild.md` 출력 3줄, exit 0
  - [ ] `grep -cF 'isCharacterNameTaken' docs/specs/auth-session.md` 출력 1 이상, exit 0
  - [ ] 옛 문장이 없다: `grep -nE '근본 대책은 (캐릭터를 만들 때 이런 이름을 막는|이런 이름을 만들지 못하게 하는) 것이다' docs/specs/marriage.md docs/specs/family-guild.md` 출력 0줄, exit 1
  - [ ] 하위 증상 보존: `git diff --numstat "$MB" -- docs/specs/marriage.md docs/specs/family-guild.md docs/specs/mail.md`의 삭제 열이 각각 1
  - [ ] 코드 불변: `git diff --name-only HEAD -- packages data` 출력 0줄, exit 0
- **Commit**: `docs(specs): 캐릭터 이름의 대소문자 유일성 기준을 적는다`
  ```
  접은 이름의 저장과 인덱스, 생성 거부, 점검 명령, 되돌리는 절차를 적는다.
  결혼과 패거리 문서의 알려진 한계는 이전에 만든 캐릭터로 범위를 좁힌다.

  Refs #409
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| `nameKey`가 strict 스키마에 걸려 캐릭터를 읽지 못한다 | 읽기 경로가 `parseCharacterDoc` 하나로 모이는지 두 조회로 확인한다. 원시 문서를 비교하는 테스트는 G4·G5에 넣었다 |
| 되돌릴 때 키를 지우지 않아 옛 빌드가 문서를 거부한다 | Story 4에서 절차를 적고 PR 본문의 배포 메모에도 옮긴다 |
| 동시 생성 테스트가 우연히 통과한다 | 원시 삽입으로 인덱스 판정과 오류 변환을 따로 고정한다 |
| #396이 같은 파일을 먼저 고친다 | P-B대로 Story 경계에서 합친다 |

## Overall Acceptance Criteria

- [ ] G1: 새 문서, 키 없는 문서, 삭제된 문서와 접은 이름이 같으면 생성이 거부된다
- [ ] G2: `Kim`과 `kim`을 동시에 만들면 하나만 성공한다
- [ ] G3: 겹친 기존 문서가 있어도 `init()`이 성공하고 문서가 바뀌지 않는다
- [ ] G4: 이름 단계 거부 뒤 다른 이름으로 이어지고, 확정 충돌은 이름 단계로 돌아간다
- [ ] G5: `ops:names check`가 정해진 순서로 겹침을 보이고 문서와 인덱스를 바꾸지 않는다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이고 P-F에 차이가 없다
