# Implementation Plan: world-text-backspace

## Overview

변환기가 원본 글의 백스페이스와 제어 문자를 원본 화면에 보이던 글자로 풀게 하고 `data/world`를 다시 만든다. 서버·공유·클라이언트의 실행 코드는 바꾸지 않는다.

Story는 셋이다. 변환기(1) → 데이터와 이벤트 회귀(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다. 플레이어에게 보이는 변화는 Story 2에서 생긴다.

## Spec Reference

> Based on: `docs/topics/world-text-backspace/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #388 (할 일 셋을 모두 끝내므로 PR 본문에 `Closes #388`을 적는다)

## Prerequisites

셸 명령은 저장소 루트에서 zsh로 실행한다. 줄 번호는 develop 8826e794 기준이다.

### P-0 착수

셸을 새로 열 때마다 실행한다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
```

첫 Story 전에 변환기 출력이 커밋된 데이터와 같은지 본다. 출력은 `Only in data/world: events.json` 한 줄이어야 한다(`events.json`은 손으로 쓴 파일이다). 다른 줄이 나오면 멈추고 보고한다.

```bash
T=$(mktemp -d); node packages/port/convertWorld.js legacy/muhan "$T" > /dev/null; diff -rq "$T" data/world
```

### P-F 동결

각 Story 커밋 전에 아래 명령이 exit 0이고 출력이 없다. 와이어와 `PROTOCOL_VERSION`도 여기에 든다.

```bash
git diff --exit-code "$MB" -- packages/shared packages/client data/talk data/help data/world/events.json data/world/meta.json legacy docs/topics/world-text-backspace/spec.md
```

### P-T 기존 테스트

고치는 기존 테스트는 `packages/server/src/world/worldNames.forbidden.test.ts` 하나다. 저장소 사본에서 시험 구현으로 재생성해 돌렸을 때 이 파일의 한 건(:58-62)만 실패했다. 다른 테스트가 깨지면 구현을 먼저 의심하고, 구현으로 풀리지 않으면 커밋하지 않고 보고한다.

### P-V 검증 명령

각 Story 커밋 전에 모두 exit 0이다. 클라이언트를 고치지 않으므로 새 e2e는 없고 기존 e2e는 CI에서 확인한다.

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
```

### P-B 병행 토픽

PR #417(#396)과 코드·데이터 파일이 겹치지 않는다. 기준 문서 `monster-talk.md`만 겹치므로 #417이 먼저 병합되면 Story 3 전에 develop을 합치고 `MB`를 다시 계산한다.

## 스펙과 달라진 점

| # | 스펙 | 계획 | 이유 |
|---|---|---|---|
| C1 | §3.2·G1의 "줄바꿈" | LF(`\n`, U+000A)만 뜻한다. CR은 다른 제어 문자처럼 지운다 | 월드 데이터의 줄바꿈은 LF뿐이다. 단위 테스트에 CR 제거를 한 건 넣는다 |
| C2 | §1.1.2 표의 사탕 이름 위치·개수와 제어열 사이 공백 | 방 3226에 1개, 방 3465에 3개이고 제어열 주변에 공백이 없는 원문을 테스트 입력으로 쓴다 | 표의 표기가 원문과 다르다. 정리 함수는 공백을 다듬지 않는다 |

## Story List

### [x] Story 1: 변환기의 원본 글 정리

- **Type**: tdd
- **Goal**: 변환기가 읽는 모든 문자열에서 백스페이스를 풀고 제어 문자를 지운다(스펙 §3.1·§3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests in `packages/port/legacyText.test.js` (node:test)
    - 이름 표(스펙 §1.1.2)와 특이한 모양(§1.1.3)의 입력·결과
    - `가\b\ba` → `a `(반쪽은 공백), `\b` → 공백 한 칸, 줄바꿈 보존과 줄마다 첫 칸에서 멈춤, U+0010·U+001E 제거, `[31m`만 있는 글은 그대로, U+FFFD 보존
    - 임시 폴더에 변환한 `rooms.json`·`creatures.json`·`objects.json`의 모든 문자열에 줄바꿈 밖의 `\p{Cc}`가 없다. 생물 707·746, 물건 520·562·820, 방 3315·3615의 이름이 표와 같다
  - [x] T1.2 — Implement `cleanLegacyText` in `packages/port/legacyText.js`
    - 스펙 §3.2의 다섯 단계. ESC가 든 정규식은 `new RegExp`로 만든다(리터럴은 `no-control-regex`에 걸린다)
  - [x] T1.3 — Apply it in `cstr` (`templates.js`, `parseRoom.js`) and `readDesc` (`parseRoom.js`)
    - `readKeys` 머리 주석의 "정규화·치환은 하지 않는다"를 제어 문자 정리 뒤 trim한다는 설명으로 고친다. U+FFFD 보존 문장은 남긴다
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0, P-F 통과
  - [x] `node --test packages/port/legacyText.test.js` exit 0, `fail 0`
  - [x] `grep -c 'cleanLegacyText(' packages/port/templates.js packages/port/parseRoom.js` 출력이 각각 1과 2, exit 0
  - [x] 데이터 불변: `git diff --name-only HEAD -- data` 출력 0줄, exit 0
- **Done**: d1bb37d75ce4106108c5bf240e056a866408e54a
- **Commit**: `feat(port): 원본 글의 백스페이스와 제어 문자를 화면에 보이던 글자로 푼다`
  ```
  원본 제작자가 줄 편집으로 남긴 백스페이스를 단말처럼 칸 단위로 덮어쓴다.
  한글은 두 칸이다. ANSI 제어열과 그 밖의 제어 문자는 지우고 줄바꿈은 남긴다.

  Refs #388
  ```

### [x] Story 2: 월드 데이터 재생성과 이벤트 회귀

- **Type**: tdd
- **Goal**: 정리된 데이터를 커밋하고 생물 707·746이 실린 두 이벤트가 전달됨을 고정한다(스펙 G1~G4).
- **Tasks**:
  - [x] T2.1 — Write failing tests before regenerating the data
    - `packages/server/src/ws/worldCreatureNameEvents.integration.test.ts`(신규): `creatures.json`에서 707·746 이름을 읽는다. `it.each`로 둘을 각각 방에 두고 `chat:action`을 보내 행위자와 관찰자가 `chat:acted`를 받는지 본다(`socialActionLiveWorld.integration.test.ts`의 도우미와 구성을 따른다). 같은 이름을 `creatureKillerName`으로 넘긴 `notifyPlayerDeath`의 `chat:notice`가 `chatNoticeEventSchema`를 통과하는지 본다(`playerDeathNotice.creatureKiller.test.ts` 구성)
    - `worldNames.forbidden.test.ts`: 기존 두 이름을 고정한 단언을 `[]`로 바꾸고 제어 문자를 빼고 보던 앞 단언(:52-56)도 이름을 그대로 검사하게 한다. 두 주석과 테스트 이름을 함께 고친다. `CONTROL_CHARS`는 지운다
    - 재생성 전에 실행해 새 테스트와 바꾼 단언이 제어 문자 때문에 실패하는지 확인한다
  - [x] T2.2 — Regenerate `data/world`
    - `node packages/port/convertWorld.js legacy/muhan data/world`(`--pretty` 없이)
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0, P-F 통과
  - [x] `pnpm --filter server exec vitest run src/ws/worldCreatureNameEvents.integration.test.ts src/world/worldNames.forbidden.test.ts` exit 0
  - [x] `grep -lE '\\(b|u00[01])' data/world/creatures.json data/world/objects.json data/world/rooms.json` 출력 0줄, exit 1
  - [x] 다시 변환해도 같다: P-0의 `diff -rq` 출력이 `Only in data/world: events.json` 한 줄
  - [x] `git diff --name-only HEAD -- data/world | wc -l` 출력 145
  - [x] 제어 문자가 없던 값은 그대로다: 아래 명령의 출력이 `changed 460 bad 0`, exit 0
    ```bash
    node -e '
    const { execFileSync } = require("child_process"), fs = require("fs")
    let changed = 0, bad = 0
    const walk = (a, b) => {
      if (a !== null && typeof a === "object") {
        if (Object.keys(a).join() !== Object.keys(b).join()) bad++
        for (const k in a) walk(a[k], b[k])
      } else if (a !== b) { changed++; if (typeof a !== "string" || !/[^\P{Cc}\n]/u.test(a)) bad++ }
    }
    for (const f of ["rooms", "creatures", "objects"]) {
      const p = `data/world/${f}.json`
      walk(JSON.parse(execFileSync("git", ["show", `${process.argv[1]}:${p}`], { maxBuffer: 1e8 })), JSON.parse(fs.readFileSync(p)))
    }
    console.log("changed", changed, "bad", bad); process.exit(bad ? 1 : 0)' "$MB"
    ```
- **Done**: 370028659b1b00f1320c38595d0c638bf59e0274
- **Commit**: `fix(world): 월드 데이터를 다시 만들어 이름과 글의 제어 문자를 없앤다`
  ```
  생물 안개유령·말하는 나무가 실린 동작과 사망 공지가 이름 규칙에 걸려
  전달되지 않던 문제를 고친다. 묘사·대사·방 설명도 원본 화면처럼 보인다.

  Refs #388
  ```

### [ ] Story 3: 월드 글 정리 기준 문서

- **Type**: config
- **Goal**: 정리 규칙과 남는 한계를 기준 문서에 적고 옛 설명을 고친다.
- **Tasks**:
  - [ ] T3.1 — Document the rule in `docs/specs/creature-spawn.md`
    - `converter 확장` 절에 `cleanLegacyText`의 다섯 단계와 적용 지점, `Decisions`에 스펙 D1~D7 가운데 계속 유효한 결정. 이미 저장된 물건은 옛 글을 유지한다는 한계
  - [ ] T3.2 — Correct the related documents
    - `transport-protocol.md:985`: 가드가 제어 문자를 포함해 금지 문자 0건을 고정한다고 고친다
    - `name-matching.md` 별칭 추출 위생 표: 제어 문자 정리 행을 더한다
    - `monster-talk.md:264`: 월드 글은 변환기가 이미 풀고, 클라이언트 함수는 대화 자원의 색 코드와 저장된 옛 물건 때문에 남는다고 적는다
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -lF 'cleanLegacyText' docs/specs/creature-spawn.md docs/specs/name-matching.md docs/specs/monster-talk.md` 출력 3줄, exit 0
  - [ ] 옛 설명이 없다: `grep -nF '제어문자가 든 생물 이름 두 개를 고정한다' docs/specs/transport-protocol.md` 출력 0줄, exit 1
  - [ ] 코드 불변: `git diff --name-only HEAD -- packages data` 출력 0줄, exit 0
- **Commit**: `docs(specs): 월드 글의 제어 문자를 푸는 기준을 적는다`
  ```
  변환기의 정리 규칙과 적용 지점, 이미 저장된 물건에 남는 한계를 적는다.
  월드 이름 가드와 별칭 위생, 대화 표시 설명을 새 동작에 맞춘다.

  Refs #388
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 재생성이 관계없는 값을 바꾼다 | 착수 때 출력이 같은지 보고, Story 2의 비교 명령으로 바뀐 값이 모두 제어 문자가 든 값인지 확인한다 |
| 회귀 테스트가 옛 데이터에서도 통과한다 | 재생성 전에 실패를 확인한다 |
| 변환기와 클라이언트의 규칙이 갈라진다 | 두 테스트가 같은 실데이터 예를 쓴다 |

## Overall Acceptance Criteria

- [ ] G1: `data/world`에 줄바꿈 밖의 제어 문자가 없다
- [ ] G2: 이름과 특이한 모양의 결과가 스펙 표와 같다
- [ ] G3: 생물 707·746의 `chat:acted`와 `chat:notice`가 전달된다
- [ ] G4: 바뀐 값은 모두 제어 문자가 들어 있던 값이다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이고 P-F에 차이가 없다
