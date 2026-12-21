# Implementation Plan: item-give-command

## Overview
이슈 #343의 네 동사 중 `줘`(원본 `give`·`give_money`, `legacy/muhan/src/command8.c:28-193`) 하나를 옮긴다. 입력란 `<물건> <사람> 줘`·`<금액>냥 <사람|몬스터> 줘`가 원본 판정 순서·문구대로 동작하고, 물건은 objects 문서 한 건의 owner 교체(`markObjectDirty` 1회, D7)로, 금화는 받는 쪽 `markCharacterDirty` → 주는 쪽 `markCharacterDirtyRelocating` 순서(save-policy #224 D8)로 영속한다. 몬스터에게 준 금화는 라이브 `CreatureInstance.gold`에 in-place로 더한다(D10). 와이어는 명령 `item:give`·`item:giveGold`와 이벤트 `item:given`·`item:received`·`item:giveObserved`를 새 파일에 두고 `PROTOCOL_VERSION`을 `BASE_V + 1`(BASE_V = 브랜치 merge-base의 develop 값, 지금 55 → 56)로 올린다. 순서는 와이어 → 순수 판정 → 핸들러 두 개 → 등록·property → 실소켓 통합 → 입력란 → 표시 → 기준 문서다. `태워`·`소각`·`감정`·`교환`은 범위 밖이다.

## Spec Reference
> Based on: `docs/topics/item-give-command/spec.md` (develop dd8b09b0 확정, Open Questions 없음)

## Prerequisites

- **기준 커밋 변수**: 모든 Completion Criteria의 `$MB`는 `MB=$(git merge-base HEAD origin/develop)`로 구한다. develop을 병합하면 `$MB`가 바뀌므로 다시 구한다.
- **BASE_V**: `git show "$MB:packages/shared/src/protocol/version.ts" | grep -E '^export const PROTOCOL_VERSION'`의 값. 계획 작성 시점 develop(dd8b09b0)은 55(exit-prefix-go-command #362 병합 반영)라 이 토픽은 56이다. 완료 기준은 숫자 대신 `BASE_V + 1`로 대조한다.
- **재번호 절차(D14)**: 병행 토픽 status-health-info-commands(#349, 계획 중, 56 예정)가 먼저 develop에 병합되면, 이 브랜치에 develop을 병합한 뒤 `PROTOCOL_VERSION`을 develop 값 + 1로 다시 매긴다. 고칠 곳은 다음 5곳이다(먼저 병합된 토픽의 이력 행은 보존하고 이 토픽 행의 번호만 바꾼다).
  1. `packages/shared/src/protocol/version.ts` — 상수와 이력 주석의 이 토픽 행
  2. `packages/shared/src/protocol/version.test.ts` — `toBe(<번호>)` 단언
  3. `packages/shared/src/protocol/index.test.ts` — `expect(PROTOCOL_VERSION).toBe(<번호>)` 단언
  4. `docs/specs/transport-protocol.md` — bump 이력의 이 토픽 행(Story 9 뒤라면)
  5. `docs/specs/item-give.md` — 와이어 번호 언급(Story 9 뒤라면)
- **병행 토픽 경계(D15)**: status-health-info-commands는 공유 파일에서 `whois` 항목 바로 뒤와 `info:*` 파일(`infoEvents.ts`·`infoDeps.ts`·`handlers/infoCommand.ts`)을 쓴다. 이 토픽은 스펙 §3.6 "이 토픽 자리"만 쓰고 공유 파일에는 줄 추가만 한다(삭제·수정 0). 공유 파일 목록(이하 `SHARED`):
  `packages/shared/src/protocol/commands.ts`, `packages/shared/src/protocol/events.ts`, `packages/shared/src/protocol/index.ts`, `packages/server/src/ws/router.ts`, `packages/server/src/ws/commandRegistryDeps.ts`, `packages/client/src/commandLine/interpretCommandLine.ts`, `packages/client/src/components/describeEvent.ts`, `packages/client/src/transport/errorLifetime.ts`, `packages/client/src/components/combatLogFilter.ts`, `packages/shared/src/worldGraph.ts`
  (`version.ts`는 상수 한 줄을 바꾸므로 예외 — 상수 줄 1개만 `-`로 나온다.)
- **동결 파일(이하 `FROZEN`, 스펙 §3.6)**: 모든 Story 완료 시 `git diff --exit-code "$MB" -- <FROZEN>`이 exit 0이어야 한다. glob pathspec은 작은따옴표로 감싼다.
  ```
  packages/server/src/ws/plugin.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/itemCommandDeps.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/castGates.ts packages/server/src/ws/observerBroadcast.ts packages/server/src/ws/infoDeps.ts packages/server/src/ws/handlers/infoCommand.ts packages/server/src/world/roomTargetResolvers.ts packages/server/src/items/drop.ts packages/server/src/items/carryState.ts packages/server/src/economy/moneyService.ts packages/server/src/combat/deathDistribution.ts packages/shared/src/economy/carry.ts packages/shared/src/protocol/itemEvents.ts packages/shared/src/protocol/infoEvents.ts packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts packages/client/src/commandLine/argForms.ts packages/client/src/commandLine/interpretItemCommand.ts packages/client/src/commandLine/interpretCommandLine.property.test.ts packages/client/src/components/describeItemEvent.ts packages/client/src/components/EventLog.tsx 'packages/server/src/ws/handlers/drop*.test.ts' 'packages/server/src/ws/handlers/get*.test.ts' 'packages/server/src/ws/handlers/bank*.test.ts' packages/server/src/ws/itemCommandMarkOrder.test.ts legacy/muhan data/world packages/port
  ```
- **줄 상한**: Story 1 시작 때 스펙 §3.6 기존 파일 상한 표의 파일마다 `B`(merge-base 줄 수)를 `docs/_local/topics/item-give-command/line-baseline.txt`(git-ignored)에 기록한다 — `for f in <파일들>; do printf '%s %s\n' "$f" "$(git show "$MB:$f" | wc -l)"; done`. develop 병합으로 `$MB`가 바뀌면 다시 기록한다. 각 파일은 표의 `B + N` 이하, 바꾼 모든 파일은 800줄 미만(`git diff --name-only "$MB"`의 각 파일 `wc -l`), 새 파일(테스트 포함)은 400줄 미만(스펙 §3.1·§3.6 개별 상한이 더 작으면 그 값)이다.
- **기존 테스트 파일 수정 허용 목록**: `packages/shared/src/protocol/version.test.ts`·`index.test.ts`(버전 숫자 단언만), `packages/client/src/components/combatLogFilter.test.ts`·`packages/client/src/transport/errorLifetime.test.ts`(이벤트 타입 전체를 나열하는 표라 새 이벤트 3종 행 추가만 — 삭제 0, 구현 중 보완). 그 밖의 기존 `*.test.ts`는 수정하지 않는다 — `git diff --name-only --diff-filter=M "$MB" -- '*.test.ts'` 출력이 이 네 파일 이하.
- **포맷**: 기존 파일에 prettier 전체 적용 금지. 바꾼 줄만 포맷한다(Prettier 훅이 기존 줄을 바꾸면 해당 hunk를 되돌린다). 새 파일은 전체 포맷해도 된다.
- **패키지 필터**: `pnpm --filter shared|server|client` (각 `package.json`의 `name`).
- **커밋 본문**: 모든 Story 커밋 본문 끝 두 줄은 `Refs #343`·`Refs #206`이다. `Closes`는 쓰지 않는다.

## Story List

### [x] Story 1: 줘 와이어 스키마·union 등록·프로토콜 버전 상향
- **Type**: tdd
- **Goal**: 명령 2개·이벤트 3개를 새 파일에 정의하고 union·export·클라이언트 이벤트 분류 표에 등록한 뒤 `PROTOCOL_VERSION`을 `BASE_V + 1`로 올린다.
- **Tasks**:
  - [x] T1.1 — Record merge-base line baseline B for every capped file
    - 대상: 스펙 §3.6 기존 파일 상한 표 전 행. 출력 위치: `docs/_local/topics/item-give-command/line-baseline.txt`
  - [x] T1.2 — Write failing schema tests for give commands and events
    - 새 `packages/shared/src/protocol/giveCommands.test.ts`: 빈·33자 `target`/`recipient`, `ordinal`·`recipientOrdinal` 0·100, `amount` 0·`Number.MAX_SAFE_INTEGER + 1`, 알 수 없는 키 거부, 서수 생략 통과
    - 새 `packages/shared/src/protocol/giveEvents.test.ts`: `itemName`·`amount` 둘 다·둘 다 null 거부, `itemName`인데 `recipientKind: 'creature'` 거부, `giverName: null`은 `item:received`만 허용
    - 새 `packages/shared/src/protocol/giveWire.test.ts`(`boardWire.test.ts` 모양): `clientCommandSchema`·`serverEventSchema`가 다섯 타입을 받는다
  - [x] T1.3 — Add giveCommands.ts and giveEvents.ts per spec section 3.2
    - `giveCommands.ts` < 80줄, 머리말에 지목 규칙. `giveEvents.ts` < 100줄, 머리말에 응답 순서. `targetOrdinalPayloadSchema` 재사용
  - [x] T1.4 — Register give schemas in commands.ts, events.ts and index.ts
    - `commands.ts`: import는 `import { turnCooldownSkillCommandSchema } from './skillCommands.js'` 줄 바로 뒤, variant는 `bankCommandSchema,` 바로 뒤 주석 1줄 + 2줄
    - `events.ts`: import는 `import { inventoryItemViewSchema } from './inventoryItemView.js'` 바로 뒤, variant는 `itemConsumedEventSchema,` 바로 뒤 주석 1줄 + 3줄
    - `index.ts`: `} from './bankEvents.js'` 블록 바로 뒤 새 export 블록 2개
  - [x] T1.5 — Classify the three give events in client lookup tables
    - `errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`·`combatLogFilter.ts` `COMBAT_LOG_TYPES`: `'item:consumed'` 행 바로 뒤 주석 1줄 + 3행
    - `CLEARS_TRANSIENT_ERROR`: `item:given` true(본인 조작 결과), `item:received`·`item:giveObserved` false(타인 행동 통지). `COMBAT_LOG_TYPES`: 셋 모두 false
  - [x] T1.6 — Bump PROTOCOL_VERSION to BASE_V + 1 with history comment
    - `version.ts` 상수와 이력 주석 1행, `version.test.ts`·`index.test.ts` 숫자 단언만
- **Completion Criteria**:
  - [x] `line-baseline.txt`가 스펙 §3.6 표 전 행의 B를 담는다
  - [x] `pnpm --filter shared test -- giveCommands giveEvents giveWire version index` 통과
  - [x] `pnpm turbo run type-check` 통과(클라이언트 `Record<ServerEvent['type'], boolean>` 표 누락 없음)
  - [x] `version.ts`의 `PROTOCOL_VERSION`이 Prerequisites의 BASE_V 값 + 1과 같다
  - [x] `git diff "$MB" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts | grep -cE '^-[^-]'` 출력 `0`
  - 일치 행이 없으면 `grep -c`는 `0`을 출력하고 종료 코드 `1`을 돌려준다 — 이 검사에서는 출력 `0`(exit 1)이 통과다.
  - [x] `git diff "$MB" -- packages/shared/src/protocol/version.ts | grep -cE '^-[^-]'` 출력 `1`(상수 줄)
  - [x] 줄 상한: `commands.ts` ≤ B+4, `events.ts` ≤ B+5, `index.ts` ≤ B+20, `version.ts` ≤ B+4, `errorLifetime.ts`·`combatLogFilter.ts` ≤ B+4; `giveCommands.ts` < 80, `giveEvents.ts` < 100, 새 테스트 파일 각 < 400(`wc -l`)
  - [x] `git diff --exit-code "$MB" -- <FROZEN>` exit 0
  - [x] 기존 테스트 파일 수정은 `version.test.ts`·`index.test.ts`의 버전 숫자 단언 줄과 `combatLogFilter.test.ts`·`errorLifetime.test.ts`의 새 이벤트 행 추가(삭제 0)뿐이다
- **Done**: 0a47a5338e30d07f72b6353ad1c8b94aea12386c
- **Commit**: `feat(shared): 줘 명령·이벤트 와이어를 더하고 프로토콜 버전을 올린다`
  ```
  item:give·item:giveGold 명령과 item:given·item:received·item:giveObserved
  이벤트를 새 파일에 정의하고 union·export에 등록한다. 클라이언트 이벤트
  분류 표에 세 이벤트를 넣고 PROTOCOL_VERSION을 merge-base 값 + 1로 올린다.

  Refs #343
  Refs #206
  ```

### [x] Story 2: 줘 순수 판정과 원본 문구 표
- **Type**: tdd
- **Goal**: `items/give.ts`에 `judgeGiveObject`(§1.1.1 8~11행)·`judgeGiveGold`(§1.1.2 2행 + 가산 범위)·`GIVE_TEXT`를 두고 원본 줄 번호 표 테스트와 보존 property로 고정한다.
- **Tasks**:
  - [x] T2.1 — Write command8.c line-tagged table tests for GIVE_TEXT
    - 새 `packages/server/src/items/give.test.ts`: `GIVE_TEXT` 행마다 `// command8.c:<줄>` 주석과 리터럴 기대값(§1.1.1 1·3·5·6·8·9·10·11행, §1.1.2 1·2·3행), `Object.keys(GIVE_TEXT).length` 단언
  - [x] T2.2 — Write failing judgment order and boundary tests
    - 순서: 임무+이벤트 → 임무, 이벤트+무게 초과 → 이벤트, 내용물은 앞 항목이 이김(임무 내용물 뒤 이벤트 내용물 → 임무 문구), `ONEWEV`+`keys[2] === '이벤트'` 최상위는 통과·같은 조건의 내용물은 거부, DM(12) 8~10행 통과·SUB_DM(11) 거부
    - 경계: 받는 사람 무게 `= maxWeight` 통과·`+1` 거부, 개수 150 통과·151 거부, 최상위 OWTLES 물건 자기 무게 포함, 금화 `amount = gold` 통과·`gold + 1` 거부, 소지금 0, 받는 쪽 `MAX_SAFE_INTEGER` 근처 가산 거부
    - 한도 문구는 `` `${이름}은(는) 더이상 가질 수 없습니다.` ``
  - [x] T2.3 — Implement judgeGiveObject, judgeGiveGold and GIVE_TEXT in give.ts
    - `carryState`·`canCarry(…, 'give')`·`toWeightNode`·`isAddableAmount` 재사용, 파일 < 200줄
  - [x] T2.4 — Add fast-check conservation property for pure judgment
    - 새 `packages/server/src/items/give.property.test.ts`(`itemArbitraries.testutil.ts` 재사용): 판정이 입력을 변형하지 않고, `judgeGiveGold` 승인이면 `giveMoney` 결과 금화 합이 보존된다
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- src/items/give` 통과
  - [x] `grep -cE '// command8\.c:[0-9]+' packages/server/src/items/give.test.ts` 출력이 `Object.keys(GIVE_TEXT)` 개수 이상
  - [x] `ONEWEV` 이벤트 열쇠 예외(최상위 통과·내용물 거부) 케이스가 각각 1개 이상 있다
  - [x] `give.ts` < 200, `give.test.ts`·`give.property.test.ts` 각 < 400(`wc -l`)
  - [x] `git diff --exit-code "$MB" -- <FROZEN>` exit 0
- **Done**: 4e9499b06fa740977b17f1073dbceaa0e85f6a78
- **Commit**: `feat(server): 줘 물건·금화 판정과 원본 문구 표를 더한다`
  ```
  임무·이벤트·내용물·소지 한도 순서의 물건 판정과 소지금·가산 범위의
  금화 판정을 순수 함수로 두고, command8.c 줄 번호를 단 표 테스트와
  보존 property로 고정한다.

  Refs #343
  Refs #206
  ```

### [x] Story 3: give deps 조립과 item:give 핸들러
- **Type**: tdd
- **Goal**: `assembleGiveDeps`로 기존 seam을 참조 그대로 묶고, `item:give`를 스펙 §3.3 단계 0~11 순서로 처리하며 objects 문서 한 건 owner 교체와 `markObjectDirty` 1회로 영속한다.
- **Tasks**:
  - [x] T3.1 — Write giveDeps reference-identity test
    - 새 `packages/server/src/ws/giveDeps.test.ts`: 반환 묶음의 각 seam이 `castDeps`·`itemDeps`의 같은 인스턴스(`toBe`)
  - [x] T3.2 — Implement assembleGiveDeps in giveDeps.ts
    - 새 `packages/server/src/ws/giveDeps.ts` < 100줄, `assembleBankDeps` 선례, 재생성 없음
  - [x] T3.3 — Write failing item:give handler tests for order and stealth
    - 새 `packages/server/src/ws/handlers/give.test.ts`(`itemHandler.testutil.ts` 재사용)
    - 은신: 물건 없음 → 유지, 물건 있음+받는 사람 없음 → 해제, 자기 자신 → 해제 후 6행 문구, 한도 거부 → 해제된 채
    - 거부 시 register·`markObjectDirty`·`sendToCharacter`·관찰 전송 0회(은신 해제 마킹 제외)
    - 응답 순서: 본인 `[inventory:removed{ids:[_id]}, item:given]`, 받는 사람 `inventory:added{item, index}` → `item:received`, `index`는 `insertByInventoryOrder` 위치
    - 투명 주는 사람 → `giverName: null`; 관찰자는 두 사람 제외, 투명 당사자를 못 보는 관찰자 건너뜀
    - 같은 방 몬스터 이름을 지목해도 "그런 사람은 여기 없어요!"(몬스터 탐색 없음, D5)
    - `objectSchema` 검증 실패 → `error{internal}`이고 register·마킹 0회
  - [x] T3.4 — Implement createGiveHandler in handlers/give.ts
    - 새 `packages/server/src/ws/handlers/give.ts` < 300줄. 플래그는 명령당 `composeCharacterFlags` 1회
  - [x] T3.5 — Pin object give mark order in giveMarkOrder.test.ts
    - 새 `packages/server/src/ws/handlers/giveMarkOrder.test.ts`(`shopMarkOrder.test.ts` 모양): `markObjectDirty` 정확히 1회, owner = 받는 사람, 툼스톤·캐릭터 마킹 없음(은신 해제 마킹 제외), 두 register가 마킹보다 먼저
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- giveDeps handlers/give.test giveMarkOrder` 통과
  - [x] 마킹 순서 테스트가 `markObjectDirty` 호출 1회·owner 값·캐릭터 마킹 부재를 단언한다
  - [x] 은신 해제 시점 케이스 4개(유지 1·해제 3)가 있다
  - [x] `giveDeps.ts` < 100, `handlers/give.ts` < 300, 새 테스트 파일 각 < 400
  - [x] `git diff --exit-code "$MB" -- <FROZEN>` exit 0(`itemCommandDeps.ts`·`liveWorldWiring.ts`·`plugin.ts` 포함)
  - [x] `git diff --name-only --diff-filter=M "$MB" -- '*.test.ts'` 출력이 Prerequisites 허용 목록 네 파일 이하
- **Done**: 17654a47a71ef82f5b13da216c115135b7b7c5f2
- **Commit**: `feat(server): 같은 방 사람에게 물건을 주는 핸들러를 더한다`
  ```
  기존 시전·아이템 deps를 참조 그대로 묶는 조립을 두고, 미착용 소지품을
  원본 순서로 판정해 objects 문서 한 건의 owner를 바꾼다. 은신은 물건을
  찾은 뒤 풀고, 마킹은 objects 문서 1회다.

  Refs #343
  Refs #206
  ```

### [x] Story 4: item:giveGold 핸들러와 몬스터 금화 가변 경로
- **Type**: tdd
- **Goal**: `item:giveGold`를 스펙 §3.3 금화 표대로 처리하고, 사람은 "더하는 쪽 먼저" 두 마킹, 몬스터는 라이브 `gold` in-place 가산으로 반영한다.
- **Tasks**:
  - [x] T4.1 — Write failing giveGold handler tests for person and creature
    - 새 `packages/server/src/ws/handlers/giveGold.test.ts`
    - `amount > gold` 거부, 사람 없음·본인이면 같은 질의·서수로 몬스터, 둘 다 없음 → "그런 사람은 여기 없어요!", 자기 자신+같은 이름 몬스터 있음 → 몬스터가 받음
    - 은신은 어떤 결과에도 유지
    - 받는 쪽 가산 범위 밖 → 한도 문구, 상태 불변
    - 응답 순서: 본인 `[item:given, character:stats]`, 받는 사람 `item:received` → `character:stats`; 관찰자 `alsoExclude`·`subjectIds`
    - 몬스터: `creature.gold` 증가(같은 객체 참조 유지), 그 몬스터 처치 시 `deathDistribution` 기존 경로 드롭 금액에 반영 1건
  - [x] T4.2 — Implement createGiveGoldHandler in handlers/giveGold.ts
    - 새 `packages/server/src/ws/handlers/giveGold.ts` < 250줄, `giveMoney` 사용, 두 스탯 이벤트는 상태 변경 전에 만든다
  - [x] T4.3 — Add gold to worldGraph live-mutable header list
    - `packages/shared/src/worldGraph.ts` 머리말 라이브 가변 목록에 `gold`(줘 금화 가산) 1줄 추가, 타입 무변경
  - [x] T4.4 — Pin gold mark order in giveMarkOrder.test.ts
    - 사람: `markCharacterDirty(받는 사람)`가 `markCharacterDirtyRelocating(주는 사람)`보다 먼저, 앞 명령이 같은 키를 대기시킨 상태에서도 성립
    - 몬스터: 주는 사람 `markCharacterDirtyRelocating` 1회, 다른 캐릭터 마킹 없음
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- giveGold giveMarkOrder` 통과
  - [x] 마킹 순서 테스트가 호출 순서 배열(받는 쪽 dirty → 주는 쪽 relocating)을 `toEqual`로 단언한다
  - [x] 몬스터 금화 증가 테스트와 처치 드롭 반영 테스트가 각각 1개 이상 있다
  - [x] `git diff "$MB" -- packages/shared/src/worldGraph.ts | grep -cE '^-[^-]'` 출력 `0`, `worldGraph.ts` ≤ B+1
  - [x] `giveGold.ts` < 250, 새 테스트 파일 각 < 400
  - [x] `git diff --exit-code "$MB" -- <FROZEN>` exit 0(`moneyService.ts`·`deathDistribution.ts` 포함)
- **Done**: 3968370709479889218b89825b31286e10fe7503
- **Commit**: `feat(server): 사람·몬스터에게 금화를 주는 핸들러를 더한다`
  ```
  사람에게는 받는 쪽을 먼저 마킹하고 주는 쪽을 꼬리 이동으로 마킹한다.
  몬스터에게는 라이브 금화에 그대로 더해 처치 드롭으로 돌아오게 하고,
  월드 그래프 머리말의 라이브 가변 목록에 금화를 적는다.

  Refs #343
  Refs #206
  ```

### [x] Story 5: 라우터 등록과 핸들러 보존 property
- **Type**: tdd
- **Goal**: `give` 묶음이 있을 때만 두 명령을 라우터에 등록하고, 임의 입력에서 물건·금화 총량 보존과 `bad_payload` 부재를 property로 고정한다.
- **Tasks**:
  - [x] T5.1 — Write failing router registration test for give commands
    - 새 `packages/server/src/ws/router.give.test.ts`: `give` 있을 때 `item:give`·`item:giveGold` 등록, 없으면 미등록
  - [x] T5.2 — Register give handlers in router.ts and commandRegistryDeps.ts
    - `router.ts`: import는 `createUseHandler` import 줄 바로 뒤, 필드는 `merchant?` 필드 바로 뒤 `give?`, 등록은 `item:merchant` 등록 블록 바로 뒤 새 `if (deps?.give …)` 블록
    - `commandRegistryDeps.ts`: import는 `assembleDoorDeps` import 바로 뒤, 조립은 `door: assembleDoorDeps(…)` 줄 바로 뒤 1줄
  - [x] T5.3 — Add handler conservation property tests with fast-check
    - 새 `packages/server/src/ws/handlers/give.property.test.ts`(`itemArbitraries.testutil.ts` 재사용)
    - 성공: 두 엔트리 물건 `_id` 합집합 불변, 옮긴 물건만 owner 변경; 금화 합(주는 사람 + 받는 쪽, 몬스터 포함) 불변
    - 거부: 두 엔트리가 참조까지 그대로
    - `clientCommandSchema`를 통과하는 임의 `item:give`·`item:giveGold`에 대해 응답에 `error{bad_payload}`가 없다
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- router.give give.property` 통과
  - [x] `git diff "$MB" -- packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts | grep -cE '^-[^-]'` 출력 `0`
  - [x] `router.ts` ≤ B+10, `commandRegistryDeps.ts` ≤ B+2, 새 테스트 파일 각 < 400
  - [x] `git diff --exit-code "$MB" -- <FROZEN>` exit 0
  - [x] `pnpm turbo run type-check` 통과
- **Done**: 59ecc0613257678e254184d2c59cd850547c906d
- **Commit**: `feat(server): 줘 명령 두 개를 라우터에 등록한다`
  ```
  명령 등록 deps에 줘 묶음을 조립해 넣고, 묶음이 있을 때만 두 핸들러를
  등록한다. 임의 입력에서 물건·금화 총량 보존과 잘못된 페이로드 응답
  부재를 property로 고정한다.

  Refs #343
  Refs #206
  ```

### [x] Story 6: 줘 실소켓 통합 테스트
- **Type**: tdd
- **Goal**: 실소켓으로 세 수신자 이벤트, 저장 flush 뒤 objects owner와 금화 합, 무게 초과 거부를 확인한다.
- **Tasks**:
  - [x] T6.1 — Add giveLiveWorld integration test with three sockets
    - 새 `packages/server/src/ws/giveLiveWorld.integration.test.ts` < 350줄(`bankLiveWorld.integration.test.ts`·`getLiveWorld.save.integration.test.ts` 모양)
    - 같은 방 X(주는 사람)·Y(받는 사람)·Z(관찰자) 소켓
  - [x] T6.2 — Assert object give events, saved owner and reconnect snapshot
    - `item:give{target:'사과', recipient:'Y'}` → X `inventory:removed`·`item:given`, Y `inventory:added`·`item:received`, Z `item:giveObserved`; flush 뒤 objects 문서 owner = Y; Y 재접속 `inventory:snapshot`에 실림
  - [x] T6.3 — Assert gold give stats and saved gold sum invariance
    - `item:giveGold{amount:100, recipient:'Y'}` → X·Y `character:stats`, flush 뒤 두 캐릭터 문서 금화 합 불변
  - [x] T6.4 — Assert overweight recipient rejection with correlationId
    - `error{rule_rejected, 'Y은(는) 더이상 가질 수 없습니다.', correlationId}`
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- giveLiveWorld.integration` 통과
  - [x] `giveLiveWorld.integration.test.ts` < 350(`wc -l`)
  - [x] `git diff --exit-code "$MB" -- <FROZEN>` exit 0
- **Done**: dfade9d91e8cd75a49ad5729c6e38fde2293158f
- **Commit**: `test(server): 줘 실소켓 통합 테스트를 더한다`
  ```
  같은 방 세 소켓으로 물건·금화 주기의 수신자별 이벤트, 저장 뒤 owner와
  금화 합, 무게 초과 거부 문구를 확인한다.

  Refs #343
  Refs #206
  ```

### [x] Story 7: 입력란 줘 해석
- **Type**: tdd
- **Goal**: `HANDLERS`에 `give`를 더해 §3.4 표대로 로컬 거부하거나 `item:give`·`item:giveGold`를 만든다(SOV — 마지막 단어가 동사, 앞 두 인자만 사용).
- **Tasks**:
  - [x] T7.1 — Write failing interpretGiveCommand table tests
    - 새 `packages/client/src/commandLine/interpretGiveCommand.test.ts`: §3.4 표 전 행(`줘`·`사과 줘`, `0냥`·`-5냥`·`냥냥`, `MAX_SAFE_INTEGER` 초과, 금화·물건 서수 범위 밖, `100냥 경비병 2 줘`, `사과 2 철수 줘`), 32자 절단, 서수 1 생략, `모두 철수 줘` → `target:'모두'`, 셋째 인자 무시
  - [x] T7.2 — Implement interpretGiveCommand with GIVE_LOCAL_REJECT
    - 새 `packages/client/src/commandLine/interpretGiveCommand.ts` < 120줄, `isMoneyWord`·`parseAtolAmount`·`toArgNameForm` 재사용(`toItemForm` 미사용)
  - [x] T7.3 — Add give row to HANDLERS after the drop row
    - `interpretCommandLine.ts`: import는 `interpretEquipCommand` import 바로 뒤, `['give', interpretGiveCommand]`는 `['drop', …]` 행 바로 뒤
  - [x] T7.4 — Add property test for local reject or schema-valid command
    - 새 `packages/client/src/commandLine/interpretGiveCommand.property.test.ts`: 임의 인자 + `줘` 줄은 `GIVE_LOCAL_REJECT` 문구이거나 `clientCommandSchema.safeParse` 성공(서버 `bad_payload`를 부르는 형태 없음)
- **Completion Criteria**:
  - [x] `pnpm --filter client test -- interpretGiveCommand interpretCommandLine` 통과(기존 `interpretCommandLine*.test.ts`에 `줘` passthrough 단언이 없어 무수정 통과)
  - [x] `git diff "$MB" -- packages/client/src/commandLine/interpretCommandLine.ts | grep -cE '^-[^-]'` 출력 `0`, 파일 ≤ B+2
  - [x] `interpretGiveCommand.ts` < 120, 새 테스트 파일 각 < 400
  - [x] `git diff --exit-code "$MB" -- <FROZEN>` exit 0(`argForms.ts`·`tokenizeCommandLine.ts`·`interpretCommandLine.property.test.ts` 포함)
- **Done**: 6a8d003f3d4899930d5be07645e5ceb5e8aabf1a
- **Commit**: `feat(client): 입력란 줘를 물건·금화 주기 명령으로 해석한다`
  ```
  첫 인자의 냥 여부로 물건·금화를 가르고, 인자 부족·금액·서수 범위는
  원본 문구로 로컬 거부한다. 둘째 인자까지만 싣는다.

  Refs #343
  Refs #206
  ```

### [x] Story 8: 줘 이벤트 표시 문구
- **Type**: tdd
- **Goal**: 세 이벤트를 §3.5 표 문구(사람 이름 `님`, 몬스터·물건 조사 병기)로 그린다.
- **Tasks**:
  - [x] T8.1 — Write failing describeGiveEvent tests for every cell
    - 새 `packages/client/src/components/describeGiveEvent.test.ts`: §3.5 표 전 칸 × 받는이 사람·몬스터 × `giverName` null
  - [x] T8.2 — Implement describeGiveEvent for the three give events
    - 새 `packages/client/src/components/describeGiveEvent.ts` < 120줄, 그 밖의 이벤트는 `undefined`
  - [x] T8.3 — Wire describeGiveEvent into describeEvent after item text
    - `describeEvent.ts`: import는 `import { describeItemEvent } from './describeItemEvent'` 바로 뒤, 분기는 주 함수의 `const itemText = describeItemEvent(event)` 다음 `if (itemText !== undefined) return itemText`(현재 245행) 바로 뒤 2줄. `describeMagicCast` 안의 같은 모양 줄(현재 454행)이 아니다
- **Completion Criteria**:
  - [x] `pnpm --filter client test -- describeGiveEvent describeEvent` 통과
  - [x] `git diff "$MB" -- packages/client/src/components/describeEvent.ts | grep -cE '^-[^-]'` 출력 `0`, 파일 ≤ B+3
  - [x] `describeGiveEvent.ts` < 120, `describeGiveEvent.test.ts` < 400
  - [x] `git diff --exit-code "$MB" -- <FROZEN>` exit 0(`describeItemEvent.ts`·`EventLog.tsx` 포함)
- **Done**: b3ae54ebeab68e3c22462de391e01d19e7a63ad7
- **Commit**: `feat(client): 줘 이벤트의 표시 문구를 더한다`
  ```
  본인·받는 사람·관찰자 이벤트를 원문 형식으로 그린다. 사람 이름에는
  님을 붙이고 투명한 주는 사람은 누군가로 표시한다.

  Refs #343
  Refs #206
  ```

### [ ] Story 9: 줘 기준 문서
- **Type**: config
- **Goal**: 새 기준 문서 `docs/specs/item-give.md`를 쓰고 관련 기준 문서 5개에 스펙 D16 범위의 줄을 더한다.
- **Tasks**:
  - [ ] T9.1 — Write docs/specs/item-give.md as the reference document
    - 판정 표(§1.1.1·§1.1.2, 원본 줄 번호), 서버 흐름, 마킹 순서(D7·D8, 은행 fence 잔여 위험), 몬스터 금화(D10), 와이어(현재 번호와 재번호 규칙), 알려진 차이(§3.7), 유효한 결정. < 300줄
  - [ ] T9.2 — Add give rows to save-policy.md mark order table
    - 물건(objects 1회)·금화(받는 쪽 → 주는 쪽 꼬리 이동) 2행
  - [ ] T9.3 — Update command-line-verbs.md passthrough and mapping rows
    - `| #343 물건 명령 |` 행에서 `give`(줘) 제거, `줘`→`item:give`/`item:giveGold` 매핑 1줄
  - [ ] T9.4 — Add give lines to transport-protocol, economy and items-equipment
    - `transport-protocol.md` 명령·이벤트 1줄과 bump 이력, `economy.md` `giveMoney` 소비처 1줄, `items-equipment.md` 범위 밖 줄에 `item-give.md` 링크(새 절 없음)
- **Completion Criteria**:
  - [ ] `docs/specs/item-give.md`가 있고 < 300줄
  - [ ] 줄 상한: `command-line-verbs.md` ≤ B+4, `transport-protocol.md` ≤ B+3, `save-policy.md` ≤ B+3, `economy.md` ≤ B+1, `items-equipment.md` ≤ B+1
  - [ ] `grep -nE '^\| #343' docs/specs/command-line-verbs.md` 출력 행에 `give`가 없고 `trade`·`burn`·`info_obj`는 있다
  - [ ] `grep -cE 'item-give\.md' docs/specs/items-equipment.md` 출력 `1` 이상
  - [ ] `transport-protocol.md`·`item-give.md`의 이 토픽 버전 번호가 `version.ts`의 `PROTOCOL_VERSION`과 같다
  - [ ] `git diff --exit-code "$MB" -- <FROZEN>` exit 0
  - [ ] `pnpm turbo run build type-check lint test` 통과(최종 회귀)
- **Commit**: `docs(specs): 줘 기준 문서를 신설하고 관련 문서를 갱신한다`
  ```
  판정 표·흐름·마킹 순서·알려진 차이·결정을 담은 item-give 기준 문서를
  두고, 저장 정책·입력란 동사·전송 프로토콜·경제·아이템 문서에 줘 항목을
  더한다.

  Refs #343
  Refs #206
  ```
