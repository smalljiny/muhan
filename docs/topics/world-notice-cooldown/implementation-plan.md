# Implementation Plan: world-notice-cooldown

## Overview

접속자 모두에게 공지를 보내는 다섯 처리(선포, 선포 취소, 선포 수락, 성혼, 이혼 성립)를 한 사람당 60초에 한 번으로 제한한다. 캐릭터 id별 마지막 공지 시각을 메모리에 두는 표 하나를 `buildGameCommandDeps`에서 만들어 패거리 묶음과 결혼 묶음이 나눠 쓴다. 원래 판정이 끝나고 상태를 바꾸기 바로 앞에서 확인하고 기록한다. 서버만 바꾸며 프로토콜(104)과 클라이언트는 그대로다. Story는 선전포고, 결혼과 이혼, 기준 문서의 셋이고 이 순서로 한다.

## Spec Reference
> Based on: `docs/topics/world-notice-cooldown/spec.md`

| 스펙 목표 | Story |
|---|---|
| G1 다섯 처리가 시계 하나를 나눠 60초 | 1(선전포고 셋), 2(성혼, 이혼 성립, 묶음 공유) |
| G2 상태와 송신 없이 남은 초로 거부 | 1, 2 |
| G3 공지 없는 처리는 보지도 시작하지도 않음 | 1, 2 |
| G4 기준 문서 | 3 |

### 공통 설계

```ts
// packages/server/src/ws/worldNoticeCooldown.ts
export const WORLD_NOTICE_INTERVAL_SEC = 60
export interface WorldNoticeCooldown {
  /** 남은 초(정수, 올림). 기록이 없거나 60초가 지났으면 0. */
  remaining(characterId: string, now: number): number
  /** 그 사람의 시각을 적고, 60초가 지난 다른 항목을 지운다. */
  record(characterId: string, now: number): void
}
export function createWorldNoticeCooldown(): WorldNoticeCooldown

// packages/server/src/ws/handlers/worldNoticeGate.ts
/** 낼 수 있으면 기록하고 undefined, 아니면 기록하지 않고 거부 이벤트를 돌려준다. */
export function claimWorldNotice(
  deps: { readonly noticeCooldown: WorldNoticeCooldown },
  characterId: string,
  now: number,
  correlationId: string | undefined,
): ServerEvent | undefined
```

- 두 묶음의 필드 이름은 `noticeCooldown`이다. 거부는 `makeErrorEvent('rule_rejected', pleaseWaitMessage(남은 초), correlationId)`다.
- 시각 0도 올바른 기록이다(`mongoSocketHarness.testutil.ts`의 시계는 0에서 시작한다). 기록이 없는지는 `undefined`로 가린다.
- `hideCooldowns.ts`를 다시 쓰지 않는다. 그 표는 지난 항목을 지우지 않는다.

### 시계를 옮겨야 하는 지금의 시험

시험 파일을 읽어 확인한 목록이다. 고칠 때 단언을 지우거나 느슨하게 하지 않고 시계만 옮긴다.

| 파일 (`packages/server/src/ws/`) | 시험 | 까닭 | Story |
|---|---|---|---|
| `handlers/familyWar.test.ts` | `W8 건 쪽이 다시 치면 대상이 달라도 취소한다` | 같은 두목이 선포하고 바로 취소 | 1 |
| 〃 | `취소를 친 본인은 잡담듣기를 꺼도 한 번 받는다`(`it.each`의 취소 줄만) | 〃 | 1 |
| 〃 | `취소한 뒤 다른 패거리가 선포할 수 있다` | 〃 | 1 |
| 〃 | `송신 하나가 실패해도 상태는 바뀌고 나머지가 받는다` | 〃 | 1 |
| `handlers/familyWar.property.test.ts` | `임의의 명령 순서에서 결과의 글과 전역 상태가 call_war와 같다` | 원본 모형에는 대기시간이 없다 | 1 |
| `handlers/marriageSequence.property.test.ts` | `어떤 순서에서도 다섯 불변식을 지키고 성혼·이혼 신청·이혼 성립에 닿는다` | 넷째 예시에서 p1이 성혼과 이혼을 잇달아 받는다. `divorced` ≥ 1의 보장이 사라진다. 무작위 표본이 우연히 닿으면 통과할 수도 있다 | 2 |
| `marriageLiveWorld.integration.test.ts` | `청혼 → 성혼 → 봐 → 사랑말 → 반지 → 재접속 → 이혼` | B가 성혼과 이혼을 모두 받는다 | 2 |

묶음에 필드가 생겨 고치는 시험은 다음과 같다.

- `familyDeps.test.ts`: `정해진 필드만 받은 참조 그대로 싣는다`가 키 목록 비교에서 깨진다. 다른 호출은 인자가 모자라 타입 검사에서 걸린다.
- `marriageDeps.test.ts`: 실행은 되지만 `assembleMarriageDeps` 호출 여섯 곳이 타입 검사에서 걸린다.

깨지지 않는 시험은 다음과 같다.

- `marriageMarry.test.ts`, `marriageDivorce.test.ts`: 시험마다 공지를 한 번만 낸다.
- `familyWarLiveWorld.integration.test.ts`: 선포와 수락을 서로 다른 두목이 한다.
- `marriageDivorceGone.integration.test.ts`, `router.family.test.ts`, `router.marriage.test.ts`, `commandRegistryDeps.test.ts`: 공지를 내지 않거나 묶음의 일부만 본다.

## Story List

### [x] Story 1: 대기시간 표와 선전포고
- **Type**: tdd
- **Goal**: 같은 두목의 선포, 취소, 수락이 앞선 공지 뒤 60초 안이면 상태와 공지 없이 남은 초로 거부된다.
- **Tasks**:
  - [x] T1.1 — 대기시간 표의 실패하는 시험을 쓰고 표 모듈을 만든다
    - 새 파일: `packages/server/src/ws/worldNoticeCooldown.test.ts`, `worldNoticeCooldown.ts`
    - 경우: 기록이 없으면 0, 시각 0의 기록 직후 60, 59초 뒤 1, 60초 뒤 0, 소수 시각은 올림, 다른 사람은 0, 다시 기록하면 새 시각 기준
    - 정리: `a`를 100에, `b`를 160에 기록한 뒤 `remaining('a', 150)`이 0이면 `a`가 지워진 것이다(남았으면 10). `b`를 159에 기록하면 `remaining('a', 159)`가 1로 남는다
  - [x] T1.2 — 패거리 묶음에 대기시간 표를 싣고 시험 하네스에 시계를 넣는다
    - `familyDeps.ts`: `FamilyHandlerDeps`에 `noticeCooldown`을 더하고 `assembleFamilyDeps`의 셋째 인자로 받는다
    - `commandRegistryDeps.ts`: `board`처럼 `return` 앞에서 `createWorldNoticeCooldown()`을 한 번 부르고 패거리 묶음에 넘긴다
    - `handlers/family.testutil.ts`: `NOW`에서 시작하는 시각 변수를 두고 `now`와 `resolveActorFlags`가 함께 읽게 한다. `advance(seconds)`를 돌려준다. 표는 `setupFamily`마다 새로 만든다
    - `familyDeps.test.ts`: 모든 호출에 표를 넘기고, 키 목록과 참조 동일성에 `noticeCooldown`을 더한다
  - [x] T1.3 — 선전포고 대기시간의 시험을 쓰고 핸들러를 고치기 전에 실패를 확인한다
    - 위치: `handlers/familyWar.test.ts`의 새 `describe`. `play`를 쓰지 않고 시계를 직접 옮긴다
    - 선포 59초 뒤의 취소: 본인만 `1초만 기다리세요.`를 `correlationId`와 함께 받고 선포가 남는다. 60초에는 취소된다
    - 취소 직후의 선포: `60초동안 기다리세요.`로 거부되고 상태는 없음이다
    - 수락 확인: 나래가 선포하고 60초 뒤 취소한 직후 본인이 사악에 선포한다. 나래의 수락은 거부되고 선포가 남는다
    - 수락 기록: 나래가 수락한 뒤 `store.war.change({ kind: 'none' })`으로 끝내고 바로 선포하면 거부된다
    - 선포 직후 다른 두목의 수락은 시계를 옮기지 않아도 된다
    - 대기 중에도 빈 대상과 없는 이름은 `warNoTarget`, `warNoSuchFamily`가 나간다
    - 30초에 거부된 시도가 있어도 60초에 취소된다. 원래 판정으로 거부된 직후의 선포는 된다
    - 실패해야 하는 것은 대기시간으로 거부하는 시험이다. 수락과 원래 문구처럼 지금도 맞는 것은 회귀 확인이라 처음부터 통과한다
  - [x] T1.4 — 선포, 취소, 수락의 상태를 바꾸기 앞에서 대기시간을 확인하고 기록한다
    - 새 파일: `handlers/worldNoticeGate.ts`(`claimWorldNotice`)
    - `handlers/familyWar.ts`의 `runWar`: `judgeWar` 결과가 `declare`, `cancel`, `accept`일 때만 `store.war.change` 앞에서 부른다
    - `runWar`가 50줄을 넘지 않게 적용과 공지를 함수로 나눈다. 표를 읽은 뒤의 동기 구간에 `await`를 넣지 않는다
  - [x] T1.5 — 잇달아 치는 선전포고 시험의 시계를 60초 옮긴다
    - 옮기기 전에 두 파일을 돌려 깨지는 시험이 위 표와 같은지 확인한다
    - `familyWar.test.ts`: `play`가 명령마다 끝에 `advance(WORLD_NOTICE_INTERVAL_SEC)`을 부른다. `송신 하나가 실패해도…`는 두 명령 사이에 직접 옮긴다
    - `familyWar.property.test.ts`: `war` 단계마다 `port.run` 앞에서 옮긴다. `numRuns`, 상태와 글과 수신자 수의 비교, `reached.size` 12는 그대로 둔다
- **Completion Criteria**:
  - [x] T1.3의 대기시간 거부 시험이 핸들러를 고치기 전에 단언 실패로 끝난 출력을 확인했다
  - [x] `pnpm --filter server exec vitest run src/ws/worldNoticeCooldown.test.ts src/ws/handlers/familyWar.test.ts src/ws/handlers/familyWar.property.test.ts src/ws/familyDeps.test.ts src/ws/router.family.test.ts src/ws/familyWarLiveWorld.integration.test.ts`가 통과한다
  - [x] T1.5가 옮긴 시험의 단언이 그대로다(`git diff`에서 지워진 `expect` 줄이 없다)
  - [x] 다음이 모두 종료 코드 0이다: `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`
- **Done**: b086b1a3f841e171917da745ae32ff98ccc2d186
- **Commit**: `feat(server): 선전포고 공지를 한 사람당 1분에 한 번으로 제한한다`
  ```
  두목 한 명이 선포와 취소를 되풀이해 모두에게 공지를 계속 보낼 수 있었다(#411).
  선포, 취소, 수락은 앞선 공지 뒤 60초가 지나야 된다. 그 전에는 상태를 바꾸지 않고
  남은 초를 알려 준다. 원래의 거부 문구가 먼저 나간다.
  ```

### [x] Story 2: 결혼과 이혼, 두 묶음의 공유
- **Type**: tdd
- **Goal**: 성혼과 이혼 성립도 선전포고와 같은 표로 60초에 한 번만 된다.
- **Tasks**:
  - [x] T2.1 — 결혼 묶음에 패거리 묶음과 같은 대기시간 표를 싣는다
    - `marriageDeps.ts`: `MarriageHandlerDeps`에 `noticeCooldown`을 더하고 `assembleMarriageDeps`의 넷째 인자로 받는다
    - `commandRegistryDeps.ts`: Story 1에서 만든 인스턴스를 넘긴다
    - `handlers/marriage.testutil.ts`: `setupMarriage`마다 새 표를 싣는다. 시계는 이미 있는 `h.now`를 `mockReturnValue`로 옮긴다
    - `marriageDeps.test.ts`: 호출 여섯 곳에 표를 넘기고 참조 동일성을 확인한다
  - [x] T2.2 — 성혼과 이혼의 대기시간 시험을 쓰고 핸들러를 고치기 전에 실패를 확인한다
    - `marriageMarry.test.ts`: 대기 중인 신랑의 성혼은 거부되고 두 사람의 배우자와 신부의 청혼이 그대로이며 송신과 저장 마킹이 없다. 60초에는 성혼한다. 대기 중에도 청혼과 청혼 취소가 되고 `notFound`가 먼저 나간다. 청혼은 대기시간을 시작하지 않는다
    - `marriageDivorce.test.ts`: 신랑이 성혼을 받은 뒤 신부가 이혼을 신청하고 신랑이 59초에 받으면 거부되며 배우자와 신청이 그대로다. 60초에는 이혼한다
    - 〃: 성혼 직후 신랑이 신청하고 신부가 받으면 바로 이혼한다. 상대의 시각은 바뀌지 않는다
    - 〃: 대기 중에도 신청, 신청 취소, 어긋난 배우자의 해제, 삭제된 배우자의 해제(조회 경로)가 된다
    - 〃: 이름을 조회하는 사이 신청해 둔 배우자가 접속한 길도 대기 중이면 `sendToCharacter`로 거부만 간다
  - [x] T2.3 — 두 묶음이 표 하나를 나누는지 조립 경로로 확인하는 시험을 쓴다
    - 새 파일: `packages/server/src/ws/worldNoticeSharing.test.ts`
    - 조립: `makeBundle`에 `familyStore`(`createFakeFamilyStore`), `mailStore`(`setupMail().store`), 옮길 수 있는 `now`를 주고 `createLiveWorldWiring` → `buildGameCommandDeps` → `createCommandRegistry`로 잇는다
    - 참조: `deps.family.noticeCooldown`이 있고 `deps.marriage.noticeCooldown`과 `toBe`로 같다
    - 동작: 예식장(`RMARRI`)의 두목이 청혼을 받아 둔 채 선포하고 `settle()` 뒤 성혼을 받으려 하면 `60초동안 기다리세요.`로 거부되고 두 사람이 미혼이다. 60초 뒤에는 성혼한다
    - T2.1만 끝난 상태에서 동작 시험이 실패하는지 확인한다
  - [x] T2.4 — 성혼과 이혼 성립이 원장과 배우자를 바꾸기 앞에서 대기시간을 확인한다
    - `marriageMarry.ts`: 대상 확인 뒤 성혼 길에서만 `claimWorldNotice`를 부른다. 이미 읽은 `now`를 써서 시계는 명령당 한 번만 읽는다
    - `marriageDivorce.ts`: `step` 안에서 배우자 확인 뒤 `divorced`일 때만 부른다. 바로 판정하는 길과 조회 뒤 다시 판정하는 길에 함께 적용된다
  - [x] T2.5 — 결혼 순서 성질 시험의 시계를 명령마다 60초 옮긴다
    - 옮기기 전에 `numRuns: EXAMPLES.length`로 잠깐 바꿔 돌려 `divorced`가 0이 되는 것을 확인하고 되돌린다
    - `createWorld`의 `send`가 명령을 실행하기 전에 `h.now`의 값을 `WORLD_NOTICE_INTERVAL_SEC`만큼 늘린다. 불변식 다섯과 카운터 여섯, 예시, 횟수는 그대로 둔다
  - [x] T2.6 — 실소켓 결혼 시험에서 시계를 옮기고 대기 중의 거부를 확인한다
    - `mongoSocketHarness.testutil.ts`: 선택 입력 `now`를 더하고 기본값은 지금처럼 0이다. 묶음에서 `now`는 필수 필드라 `Partial<Pick<LiveWorldWiringBundle, 'now'>>`로 더한다. `createWorldRuntime`과 묶음이 같은 함수를 쓴다
    - `marriageLiveWorld.testutil.ts`: `start`가 옮길 수 있는 시계를 넘기고 `MarriageWorld`가 `advance(seconds)`를 내놓는다. 저장 시계 `h.clock`과는 다른 것이다
    - `marriageLiveWorld.integration.test.ts`: 이혼 수락 앞에서 B가 먼저 `60초동안 기다리세요.`를 혼자 받고, 60초를 옮긴 뒤 지금의 이혼 단언이 그대로 통과한다
- **Completion Criteria**:
  - [x] T2.2와 T2.3의 대기시간 거부 시험이 핸들러를 고치기 전에 단언 실패로 끝난 출력을 확인했다
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/marriageMarry.test.ts src/ws/handlers/marriageDivorce.test.ts src/ws/handlers/marriageSequence.property.test.ts src/ws/marriageDeps.test.ts src/ws/router.marriage.test.ts src/ws/worldNoticeSharing.test.ts`가 통과한다
  - [x] `pnpm --filter server exec vitest run src/ws/marriageLiveWorld.integration.test.ts src/ws/marriageDivorceGone.integration.test.ts`가 통과한다
  - [x] T2.5와 T2.6이 고친 시험의 단언이 그대로다(`git diff`에서 지워진 `expect` 줄이 없다)
  - [x] `git diff --name-only develop -- packages/shared packages/client`의 출력이 없다
  - [x] 다음이 모두 종료 코드 0이다: `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`
- **Done**: 6bd50c2628d83f3158c8d72f6ae9736a2ef0bd06
- **Commit**: `feat(server): 성혼과 이혼 공지도 한 사람당 1분에 한 번으로 제한한다`
  ```
  두 사람이 결혼과 이혼을 되풀이해 모두에게 공지를 계속 보낼 수 있었다(#409).
  성혼과 이혼 성립이 선전포고와 대기시간 하나를 나눠 쓴다. 공지가 나가지 않는
  청혼, 신청, 취소, 떠난 배우자의 해제는 그대로 된다.
  ```

### [ ] Story 3: 기준 문서
- **Type**: config
- **Goal**: 기준 문서 둘이 대기시간의 규칙과 원본과의 차이를 지금 동작대로 적는다.
- **Tasks**:
  - [ ] T3.1 — docs/specs/family-guild.md의 선전포고 설명에 대기시간을 적는다
    - 줄 번호는 계획을 쓸 때의 값이다

    | 줄 | 고칠 것 |
    |---|---|
    | :18 뒤 (개요 표) | 대기시간 표 `createWorldNoticeCooldown`과 확인 `claimWorldNotice`의 파일 줄을 더한다 |
    | :156 뒤 (선전포고 판정) | W7~W9는 같은 사람의 앞선 공지 뒤 60초가 지나야 된다. 거부 문구, 원래 판정이 먼저인 것, 결혼과 이혼과 나눠 쓰는 것, 명령을 친 사람만 세는 것, 재접속에는 남고 서버를 다시 켜면 사라지는 것을 적는다 |
    | :274 (`family:war` 흐름) | `W1~W11 → 상태 변경` 사이에 W7~W9의 대기시간 확인과 기록을 넣는다 |
    | :404 뒤 (원본과의 차이 표) | 공지의 되풀이: 원본은 제한 없음, 포트는 한 사람당 60초에 한 번 |
    | :415 (알려진 한계) | "제한이 없다"와 "원본과 같다"를 지운다. 두 사람이 번갈아 치면 1분에 두 번까지 나가는 것과 침묵당한 두목도 쓸 수 있는 것을 남긴다 |
    | :547 뒤 (Decisions) | 스펙 D1~D7 가운데 간격, 시계 공유, 취소도 막기, 행위자만 세기, 판정 차례, 메모리 저장을 옮긴다 |
    | :556, :558 (테스트) | `ws/worldNoticeCooldown.test.ts`, `ws/worldNoticeSharing.test.ts`를 더한다 |
  - [ ] T3.2 — docs/specs/marriage.md의 성혼과 이혼 설명에 대기시간을 적는다

    | 줄 | 고칠 것 |
    |---|---|
    | :19 뒤 (개요 표) | 대기시간 표와 확인 함수의 파일 줄을 더한다 |
    | :97 (성혼 M12) | 원장을 지우기 앞에서 대기시간을 확인한다. 거부하면 청혼과 배우자가 그대로다 |
    | :102, :103 (이혼의 두 길) | 수락(V7)만 배우자를 바꾸기 앞에서 확인하고, 조회 뒤 다시 판정하는 길도 같다 |
    | :148 뒤 (공지 송신) | 두 공지가 선전포고와 60초 대기시간을 나눠 쓴다. 규칙의 본문은 `family-guild.md`를 가리킨다 |
    | :210 뒤 (원본과의 차이 표) | 공지의 되풀이: 원본은 제한 없음, 포트는 한 사람당 60초에 한 번 |
    | :219 (반복 통지) | 공지는 제한되고, 청혼과 이혼 신청이 상대에게 보내는 개인 통지는 그대로라고 고친다 |
    | :264 뒤 (Decisions) | 공지 대기시간을 성혼과 이혼 성립에만 걸고 개인 통지에는 걸지 않는 결정을 더한다 |
    | :275 (테스트) | `ws/worldNoticeSharing.test.ts`를 더한다 |
  - [ ] T3.3 — 다른 기준 문서에 제한이 없다는 설명이 없는지 다시 확인한다
    - 계획을 쓸 때 `docs/`를 찾은 결과 같은 내용은 위 두 문서에만 있었다
    - `social-chat.md` :110, :115와 `command-line-verbs.md` :39~:41은 송신 대상과 입력란 해석만 적어 그대로 맞다
    - 원본 판정 표의 M12, V7, W7~W9 줄은 원본을 옮긴 것이라 고치지 않는다
- **Completion Criteria**:
  - [ ] `grep -n '되풀이하는 데 제한이 없다' docs/specs/family-guild.md`가 출력 없이 종료 코드 1로 끝난다
  - [ ] `grep -n '원본과 같고 프레임 유량 제한만' docs/specs/marriage.md`가 출력 없이 종료 코드 1로 끝난다
  - [ ] `grep -c 'worldNoticeCooldown' docs/specs/family-guild.md docs/specs/marriage.md`가 두 파일 모두 1 이상이다
  - [ ] T3.1과 T3.2의 표에 적은 줄이 모두 바뀌었고, 적은 파일 경로와 함수 이름이 코드에 있다
  - [ ] T3.3의 확인 결과 다른 기준 문서에 어긋나는 설명이 없고, 원본 판정 표의 M12, V7, W7~W9 줄이 그대로다
  - [ ] 다음이 모두 종료 코드 0이다: `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`
- **Commit**: `docs(specs): 전체 공지 명령의 1분 대기시간을 적는다`
  ```
  선전포고와 결혼 문서에서 제한이 없다는 설명을 고치고, 대기시간을 확인하는 자리와
  원본과의 차이, 결정의 까닭을 더한다.
  ```
