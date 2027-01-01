# Implementation Plan: self-name-title

## Overview

왼쪽 `나` 패널의 맨 위에 캐릭터 이름을, 그 아래에 레벨과 직업, 칭호를 보인다. `character:stats`에 필수 필드 `name`과 `title`을 더하고(프로토콜 101 → 102), 칭호를 바꾸는 두 명령의 응답 끝에 `character:stats`를 덧붙인 뒤, `StatsPanel`이 그 값을 그린다.

Story는 넷이고 1 → 2 → 3 → 4 순서로 한다. 필수 필드를 shared에만 더하면 서버 생산자와 클라이언트 fixture의 타입 검사가 깨지므로 셋을 Story 1에서 함께 고친다. 그래서 각 Story의 커밋만으로 build, type-check, test가 통과한다.

## Spec Reference

> Based on: `docs/topics/self-name-title/spec.md`

| 스펙 | Story |
|---|---|
| §3.1 와이어, §3.2의 `characterStatsEvent` | 1 |
| §3.2의 칭호 핸들러, 시각과 전투 상태 의존 | 2 |
| §3.3 화면 | 3 |
| §3.4 시험 | shared·생산자는 1, 핸들러·통합은 2, 화면·App·e2e는 3 |
| §3.5 문서 | 4 |

공통 규칙:

- **새 테스트는 먼저 실패를 확인한다.** 구현을 고치기 전의 코드에서 실행해 실패하는 것과 그 까닭(새 단언이 걸렸는지)을 본 뒤 구현한다. 고치기 전에도 통과하는 보존용 단언은 그렇다고 적는다.
- **prettier는 그 Story에서 고친 `packages/` 아래의 파일에만 돌린다.** `docs/`와 `DESIGN.md`는 넣지 않는다.
- **로컬에서 돌리지 않는 e2e**: dev DB를 초기화하는 `layout`, `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`, `channelFilter`, `characterSelect`, `clientBundle`, `commandLog`, `leakCheck`, `transport`는 CI에 맡긴다. `packages/client/e2e` 전체를 찾아본 결과 `레벨 N` 제목이나 칭호 명령 뒤의 프레임에 기대는 단언이 없어 고칠 파일이 없다. `attack.spec.ts`와 `classButtons.spec.ts`는 `스탯` 구역에 `체력`이 있는지만 본다.
- **실기기 확인은 할 수 없다.** 폭 320px은 Playwright의 화면 크기로 확인한다.

## Story List

### [x] Story 1: 상시 스탯에 이름과 고른 칭호를 싣는다

- **Type**: tdd
- **Goal**: `character:stats`가 필수 필드 `name`과 `title`을 싣고, 유일한 생산자 `characterStatsEvent`가 캐릭터 문서에서 두 값을 채운다. 화면은 아직 바뀌지 않는다.
- **Tasks**:
  - [x] T1.1 — shared 스키마와 프로토콜 번호의 실패하는 테스트를 쓴다
    - `packages/shared/src/protocol/events.test.ts`(`character:stats` 묶음, 664-782행): `validStats`에 `name`, `title`을 더한다. 필수 필드 누락 표에 둘을 더한다.
    - 거부: `name`이 `''`, `title`이 없음, 공백뿐, 78바이트 초과. 통과: `title: null`, 색 표지가 든 글(`{빨}용사`), 78바이트 글.
    - `packages/shared/src/protocol/version.test.ts`와 `packages/shared/src/protocol/index.test.ts`의 기대 번호를 102로 바꾼다.
  - [x] T1.2 — characterStatsEventSchema에 name과 title을 더하고 번호를 102로 올린다
    - `packages/shared/src/protocol/progressEvents.ts`: `name: z.string().min(1)`, `title: playerTitleTextSchema.nullable()`. `playerTitleTextSchema`는 `infoEvents.ts`처럼 `titleDescriptionCommands.ts`에서 가져온다.
    - 스키마 위의 주석에 두 필드와, 직업과 레벨의 칭호는 싣지 않고 클라이언트가 그린다는 것을 적는다.
    - `packages/shared/src/protocol/version.ts`: 상수를 102로 올리고 이력 주석에 `102 — self-name-title` 항목을 더한다. 병합 직전 develop이 101보다 앞서면 develop + 1로 다시 매긴다.
  - [x] T1.3 — 서버 생산자의 실패하는 테스트를 쓴다
    - `packages/server/src/ws/characterStatsEvent.test.ts`: 이름, 고른 칭호, `title` 키가 없을 때와 `''`일 때의 `null`, 금지 문자가 든 저장값을 지운 결과, 금지 문자를 지우면 공백뿐인 저장값의 `null`. 낸 이벤트가 `serverEventSchema`를 통과하는지도 본다. 파일 머리 주석의 필드 설명을 맞춘다.
  - [x] T1.4 — characterStatsEvent가 name과 title을 싣는다
    - `packages/server/src/ws/characterStatsEvent.ts`: `name: character.name`, `title: emittedTitle(character) ?? null`(`character/titleDescription.ts`).
    - 22-32행의 「발생 규약」 주석이 드는 문서 필드에 이름과 칭호를 더한다.
  - [x] T1.5 — 클라이언트 테스트 fixture에 두 필드를 더한다
    - `packages/client/src/test/statsFixtures.testutil.ts`의 `makeStats` 기본값: `name: '나래'`, `title: null`.
    - `packages/client/src/transport/wsClient.stats.test.ts`의 `STATS_B`: 모든 필드가 A와 달라야 하므로 다른 이름과 고른 칭호를 준다.
    - `packages/client/src/transport/wsClient.lastError.test.ts` 131-144행의 직접 쓴 이벤트.
  - [x] T1.6 — 전체 테스트를 돌려 객체를 통째로 견주는 나머지 단언을 고친다
    - 서버의 `character:stats` 단언은 찾아본 범위에서 모두 `toMatchObject`나 `objectContaining`이라 고칠 것이 없을 것으로 본다. 실행 결과로 확정한다.
- **Completion Criteria**:
  - [x] T1.1과 T1.3의 새 단언이 구현 전 코드에서 실패하는 것을 확인했다
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.test.ts src/protocol/version.test.ts src/protocol/index.test.ts`가 시험 파일 3개를 돌리고 exit 0이다
  - [x] `pnpm --filter server exec vitest run src/ws/characterStatsEvent.test.ts`가 exit 0이다
  - [x] `pnpm --filter client exec vitest run src/transport`가 exit 0이다
  - [x] `grep -rn 'PROTOCOL_VERSION = 102' packages/shared/src --include='version.ts'`가 정확히 한 줄을 낸다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다(`deps:check`로 새 import가 순환을 만들지 않는 것도 본다)
  - [x] `pnpm exec prettier --check <이 Story에서 고친 packages 아래 파일>`이 exit 0이다
- **Done**: 3dd932cb18b003642a0db47acad1bd2e2fac6b03
- **Commit**: `feat(shared): 상시 스탯에 이름과 고른 칭호를 싣는다`
  ```
  character:stats에 필수 필드 name과 title을 더한다. 고른 칭호가 없으면
  title은 null이고, 직업과 레벨의 칭호는 클라이언트가 그린다.

  strict 스키마의 필수 필드가 늘어 구버전과 서로 거부하므로 프로토콜
  번호를 102로 올린다.
  ```

### [x] Story 2: 칭호를 바꾸면 상시 스탯도 보낸다

- **Type**: tdd
- **Goal**: `setTitle`과 칭호가 있을 때의 `clearTitle`이 `character:title` 뒤에 바뀐 칭호가 든 `character:stats`를 보낸다. 전투 중에는 전투 상태의 체력과 도력을 싣는다. Story 1이 먼저 있어야 한다.
- **Tasks**:
  - [x] T2.1 — 칭호 핸들러의 실패하는 단위 테스트를 쓴다
    - `packages/server/src/ws/handlers/titleDescription.test.ts`: deps에 고정 시각 `now`와 `combatRegistry.get`을 더한다.
    - 순서와 개수: `setTitle` → `[character:title{set}, character:stats]`, 칭호가 있는 `clearTitle` → `[character:title{cleared}, character:stats]`. 뒤 이벤트의 `title`은 각각 새 칭호와 `null`이다.
    - 전투 중: 캐릭터 문서와 체력, 도력이 다른 전투 상태를 두고, 이벤트에는 전투 상태의 값이 실리는지 본다.
    - `character:stats`의 시각은 `now()`가 준 값이다(그 시각에만 켜진 자기 강화로 값이 달라지는 사례).
  - [x] T2.2 — 바뀌지 않아야 하는 동작을 테스트로 고정한다
    - 칭호가 없는 `clearTitle`은 `error` 1건, `showTitle`은 `character:title{current}` 1건, `setDescription`은 `character:described` 1건으로 유지한다.
    - 전투 중에 칭호를 바꿔도 전투 상태 객체, 등록한 라이브 문서와 `markCharacterDirty`에 넘긴 문서의 `hpCurrent`, `mpCurrent`를 유지한다.
    - `titleDescription.markOrder.test.ts`: register → 마킹 1회 순서를 유지한다.
    - `titleDescription.property.test.ts`: 늘 이벤트 1건이라는 단언과 머리 주석을, 칭호를 바꾼 명령은 2건이고 나머지는 1건으로 고친다.
  - [x] T2.3 — TitleDescriptionHandlerDeps를 만들고 character:stats를 덧붙인다
    - `packages/server/src/ws/handlers/titleDescription.ts`: `OptionsHandlerDeps`를 확장해 `now: () => number`와 읽기 전용 `combatRegistry: Pick<CombatRegistry, 'get'>`를 더한 인터페이스를 내보낸다.
    - 확정은 지금처럼 `commitLiveCharacter`로 하고, 이벤트에 쓸 문서에만 전투 상태를 `applyVitals`로 얹는다(`handlers/globalChat.ts`와 같은 모양).
    - "본인에게만 1건 간다"와 "deps는 설정 명령과 같다" 주석을 고친다. `packages/shared/src/protocol/titleDescriptionEvents.ts` 머리 주석의 "1건"도 고친다.
    - `handlers/options.ts`의 `OptionsHandlerDeps`는 고치지 않는다.
  - [x] T2.4 — 네 명령을 새 묶음 titleDescription으로 등록하고 연결한다
    - `packages/server/src/ws/router.ts`: `GameCommandDeps`에 `titleDescription?: TitleDescriptionHandlerDeps`를 더하고, 네 명령의 등록을 `deps.options` 블록에서 옮긴다. `options` 필드의 주석도 고친다.
    - `packages/server/src/ws/commandRegistryDeps.ts`: `titleDescription: wiring.trainDeps`. 같은 라이브와 전투 레지스트리, 마킹, 시계를 이미 갖고 있고 `classChange`가 같은 방식이다. `liveWorldWiring.ts`는 고치지 않는다.
  - [x] T2.5 — 등록과 연결의 테스트를 고친다
    - `router.titleDescription.test.ts`: `titleDescription`이 있을 때만 네 타입을 등록하고, `options`만 있으면 `unknown_type`이다. 이벤트 수도 맞춘다.
    - `router.correlationId.test.ts` 81-95행: `character:setTitle`을 `{ options }`만으로 등록해 `forbidden`을 기대한다. 그대로 두면 `unknown_type`이 되므로 `titleDescription` deps로 바꾼다.
    - `commandRegistryDeps.test.ts`: `titleDescription`이 `wiring.trainDeps`와 같은 참조이고 `options`는 `optionsDeps` 그대로인지 본다.
  - [x] T2.6 — 실 소켓 통합 테스트에 두 이벤트와 재접속을 더한다
    - `packages/server/src/ws/titleDescriptionLiveWorld.integration.test.ts`: 설정과 삭제 뒤 `character:title`, `character:stats`를 차례로 읽는다. 다시 들어왔을 때의 `character:stats`에 고른 칭호가 있는지 본다. `deps.options`를 말하는 머리 주석을 고친다.
- **Completion Criteria**:
  - [x] T2.1, T2.5, T2.6의 새 단언이 구현 전 코드에서 실패하는 것을 확인했다
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/titleDescription src/ws/router.titleDescription.test.ts src/ws/router.correlationId.test.ts src/ws/commandRegistryDeps.test.ts`가 exit 0이다
  - [x] `pnpm --filter server exec vitest run src/ws/titleDescriptionLiveWorld.integration.test.ts`가 exit 0이고 건너뛴 테스트가 0건이다
  - [x] 칭호가 없는 `clearTitle`, `showTitle`, `setDescription`의 응답이 전과 같은 1건임을 테스트가 확인한다
  - [x] 전투 중에 칭호를 바꿔도 전투 상태와 저장하는 문서의 체력, 도력이 그대로임을 테스트가 확인한다
  - [x] register → 마킹 1회 순서가 그대로임을 `titleDescription.markOrder.test.ts`가 확인한다
  - [x] `git diff --stat HEAD -- packages/server/src/ws/handlers/options.ts packages/server/src/ws/liveWorldWiring.ts`가 커밋 전에 아무것도 내지 않는다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다
  - [x] `pnpm exec prettier --check <이 Story에서 고친 packages 아래 파일>`이 exit 0이다
- **Done**: 247af8768316dfb22812dfaf20b8cf6125acfdec
- **Commit**: `feat(server): 칭호를 바꾸면 상시 스탯도 보낸다`
  ```
  칭호를 정하거나 지운 응답의 끝에 character:stats를 덧붙여, 이 이벤트만
  보는 화면이 바로 맞게 한다.

  전투 중의 체력과 도력은 전투 상태에 있으므로 이벤트에만 얹는다. 저장하는
  문서와 전투 상태는 바꾸지 않는다.
  ```

### [x] Story 3: 왼쪽 패널 맨 위에 이름과 직업, 칭호를 보인다

- **Type**: tdd
- **Goal**: 패널의 제목이 캐릭터 이름이고 그 아래에 `레벨 2`와 `검사 · 백정`가 보인다. 긴 이름과 칭호가 패널을 옆으로 넘기지 않는다. Story 1과 2가 먼저 있어야 한다.
- **Tasks**:
  - [x] T3.1 — StatsPanel의 실패하는 단위 테스트를 쓴다
    - `packages/client/src/components/StatsPanel.test.tsx`: 47-54행의 제목 기대를 이름으로 바꾼다. 제목은 이름, 아래에 `레벨 2`와 `검사 · 백정`.
    - 고른 칭호, 색 표지를 지운 칭호, 35바이트에서 자른 칭호.
    - 칭호를 적지 않는 때: 색 표지만 고른 칭호, 칭호표에 없는 직업(제작 `0`), 칭호가 직업과 같음(무적 `9`, 초인 `10`, 앞뒤 공백이 붙은 고른 칭호 ` 검사 `). 이때 `·`도 없다.
    - 범위 밖 직업 번호(`-1`, `13`)는 `?`만 적는다.
  - [x] T3.2 — App의 실패하는 테스트를 쓴다
    - `packages/client/src/App.panels.test.tsx`: `character:stats`가 다시 오면 이름과 칭호가 바뀐다. 다른 캐릭터로 들어오면 새 스탯이 오기 전에 앞 이름이 없고 대기 문구가 보인다(지금의 비우는 규칙을 고정하는 단언).
    - `packages/client/src/App.layout.test.tsx` 64-75행: 제목 목록의 `레벨 2`를 이름으로, 테스트 이름도 맞게 고친다.
  - [x] T3.3 — StatsPanel이 이름, 레벨, 직업과 칭호를 그린다
    - `packages/client/src/components/StatsPanel.tsx`: `<h2>`에 이름, 그 아래 한 묶음에 레벨과 직업·칭호를 둔다. `classLabel(class)`와 `displayTitle(title, class, level, true)`를 `shared/protocol`에서 가져와 `·`로 잇는다.
    - 그린 칭호를 `trim()`한 값이 비거나 직업 이름과 같으면 직업만 적는다.
    - 머리 주석의 "레벨이 맨 위 이름 자리에 온다 …"를 고친다.
  - [x] T3.4 — StatsPanel.module.css에 이름과 둘째 줄의 모양을 정한다
    - 이름: 지금 `.level`의 `--font-size-name`과 줄 높이 1.3을 그대로 쓰고 `overflow-wrap: anywhere`를 더한다.
    - 레벨: `--color-action`. 직업·칭호: 본문색, `min-width: 0`, `overflow-wrap: anywhere`.
    - 둘째 줄은 `flex-wrap: wrap`으로 두어, 모자라면 직업·칭호가 통째로 내려가고 그래도 길면 그 안에서 줄을 바꾼다.
  - [x] T3.5 — 대기 문구와 라이브 영역이 아닌 것을 유지한다
    - `stats`가 `null`일 때의 문구와 `aria-live`가 없다는 기존 단언을 그대로 통과시킨다. `Header.tsx`는 고치지 않는다.
  - [x] T3.6 — 가짜 서버 e2e로 줄과 넘침을 확인한다
    - 새 파일 `packages/client/e2e/selfName.spec.ts`. `serveGame`, `screenFit.ts`의 `saveTextSize`, `pickMenu`, `rectOf`, `DESKTOP`과 `brokenText`, `makeStats`/`statsEvent`를 쓴다.
    - 화면 둘(넓은 화면, 폭 320px에서 `메뉴`의 `소지품`으로 연 `#self-panel`)과 글자 크기 셋(`normal`, `large`, `larger`)의 여섯 조합을 돈다.
    - 긴 값: 공백 없는 40자 이름, 공백 없는 35바이트 칭호(`가` 17자 + `a`). `brokenText(패널)`이 빈 배열이고 패널의 `scrollWidth`가 `clientWidth`를 넘지 않는다. 이름과 칭호의 글자가 모두 있다.
    - 보통 값(`나래`, 검사 2레벨): 이름이 한 줄이고, 레벨과 직업·칭호의 세로 자리가 같은 한 줄이다.
    - 긴 이름의 사례가 CSS 줄바꿈을 정말 보는지, `overflow-wrap`을 잠시 빼고 실패하는 것을 확인한 뒤 되돌린다.
- **Completion Criteria**:
  - [x] T3.1과 T3.6, T3.2의 이름·칭호 갱신과 제목 목록의 단언이 구현 전 코드에서 실패하는 것을 확인했다
  - [x] `pnpm --filter client exec vitest run src/components/StatsPanel.test.tsx src/App.panels.test.tsx src/App.layout.test.tsx`가 exit 0이다
  - [x] `pnpm --filter client exec playwright test e2e/selfName.spec.ts --workers=3`이 exit 0이고 여섯 조합이 모두 실행된다
  - [x] `pnpm --filter client exec playwright test e2e/textSize.spec.ts e2e/tightScreens.spec.ts e2e/gameMenu.spec.ts e2e/healthBar.spec.ts e2e/classButtons.spec.ts --workers=3`이 exit 0이다(같은 패널을 쓰는 기존 화면)
  - [x] 대기 문구와 `aria-live`가 없다는 기존 단언이 수정 없이 통과하고, `git diff --stat HEAD -- packages/client/src/components/Header.tsx`가 커밋 전에 아무것도 내지 않는다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다
  - [x] `pnpm exec prettier --check <이 Story에서 고친 packages 아래 파일>`이 exit 0이다
- **Done**: d002c778ce8ac1b8b7c6927424f8a69ce4347f81
- **Commit**: `feat(client): 왼쪽 패널 맨 위에 이름과 직업, 칭호를 보인다`
  ```
  이름 자리에 있던 레벨을 이름 아래로 내리고 직업과 칭호를 곁에 적는다.
  칭호는 35바이트에서 자르고, 비었거나 직업과 같으면 적지 않는다.
  ```

### [ ] Story 4: 기준 문서를 바뀐 모양과 응답에 맞춘다

- **Type**: config
- **Goal**: `DESIGN.md`와 `docs/specs/`가 새 필드, 칭호 명령의 응답, 패널의 모양을 그대로 적는다. Story 1~3이 먼저 있어야 한다.
- **Tasks**:
  - [ ] T4.1 — DESIGN.md에 패널 맨 위의 모양을 적고 차이 표의 줄을 지운다
    - 361행 왼쪽 구역의 `이름 자리`를 이름, 레벨, 직업과 칭호로 바꾼다. 목록에 색, 35바이트, 칭호를 적지 않는 때, 줄바꿈 규칙을 적는다.
    - 「지금 데이터와의 차이」에서 468행 `이름 아래의 직업과 칭호` 줄을 지운다. 나머지 두 줄은 둔다.
  - [ ] T4.2 — transport-shell.md의 StatsPanel 설명과 #455 결정을 고친다
    - 80행 설명, 1176행 `이름, 직업, 칭호: 이름 자리에 레벨을 둔다(#455)` 결정.
  - [ ] T4.3 — protocol-events.md와 protocol-commands.md의 이벤트 설명을 고친다
    - `protocol-events.md` 408-411행: 필드 `name`, `title`(v102), 두 값의 뜻, 발생 지점에 칭호 설정과 삭제. 411행의 덧붙이는 규약에 칭호를 더한다.
    - `protocol-events.md` 169행: `character:title`의 "본인에게만 1건"을, 바꾼 때에는 `character:stats`가 뒤따른다고 고친다.
    - `protocol-commands.md` 56행(스펙 §3.5에 없다): "칭호 셋의 성공은 `character:title`"에 설정과 삭제의 `character:stats`를 더한다.
  - [ ] T4.4 — growth-personal-commands.md의 칭호 절을 고친다
    - 508행 등록(새 묶음 `titleDescription`), 555-563행 표시 자리(왼쪽 패널, 원본 없음, 35바이트), 578행 "1건", 583행 deps(`now`, 전투 상태 읽기), 588-589행 응답, 639행 deps 결정, 652-654행 테스트 위치.
  - [ ] T4.5 — 프로토콜 번호의 이력과 현재 값을 고친다
    - `protocol-history.md` 맨 위에 `101 → 102` 항목(#459)을 더한다.
    - `transport-protocol.md` 31행을 102로 고치고, 157-184행의 `GameCommandDeps` 예시에 `titleDescription`을 더한다(예시는 스펙 §3.5에 없다).
  - [ ] T4.6 — 낡은 설명이 남지 않았는지 찾아본다
    - 찾아본 나머지 문서는 고칠 것이 없다. `world-view.md`와 `stats-core.md`는 필드를 나열하지 않고, `magic.md` 450행과 `combat.md` 1081행은 그 기능에 쓰이는 값만 적는다. `info-commands.md`와 `session-entry.md`는 다른 화면의 칭호다. `command-aliases.md`의 `options` 묶음은 그대로다.
- **Completion Criteria**:
  - [ ] `grep -rnE '이름 자리에 레벨|맨 위 이름 자리에' DESIGN.md docs/specs --include='*.md'`이 아무것도 내지 않고 exit 1이다
  - [ ] `grep -n '이름 아래의 직업과 칭호' DESIGN.md`가 아무것도 내지 않고 exit 1이다
  - [ ] `grep -n '새 deps 필드 없음' docs/specs/growth-personal-commands.md`가 아무것도 내지 않고 exit 1이다
  - [ ] `grep -rn 'PROTOCOL_VERSION = 101' docs/specs --include='*.md'`가 아무것도 내지 않고 exit 1이다
  - [ ] `grep -n '^- 101 → 102' docs/specs/protocol-history.md`가 정확히 한 줄을 낸다
  - [ ] `grep -nE "type: 'character:stats'.*name: .*title: " docs/specs/protocol-events.md`가 정확히 한 줄을 낸다
  - [ ] `protocol-events.md`, `protocol-commands.md`, `growth-personal-commands.md`가 모두 칭호 설정과 삭제 뒤의 `character:stats`를 적는다
  - [ ] `git diff --name-only HEAD`가 커밋 전에 `DESIGN.md`와 `docs/` 아래의 파일만 낸다
- **Commit**: `docs(specs): 왼쪽 패널의 이름과 칭호를 기준 문서에 적는다`
  ```
  character:stats의 새 필드와 칭호 명령의 응답, 패널 맨 위의 모양을 적고
  DESIGN.md의 차이 표에서 이름 아래의 직업과 칭호를 지운다.
  ```
