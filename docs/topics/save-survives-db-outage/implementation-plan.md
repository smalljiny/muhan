# Implementation Plan: save-survives-db-outage

## Overview

MongoDB에 닿지 못하는 동안 저장 큐가 쓰기를 버리지 않고 pending 맨 앞에 돌려놓고 기다렸다가, 다시 붙으면 키마다 최신 내용을 쓰게 한다. 서버를 끌 때는 30초까지만 기다리고, 그 뒤에는 남은 저장을 로그에 남기고 버린다. 네 Story로 나눈다. (1) 판별 함수와 `SaveLogger.info`, (2) 큐의 기다림과 로그, 실제 DB 단절 통합 시험, (3) 종료 시한과 포기, (4) 문서.

## Spec Reference

> Based on: `docs/topics/save-survives-db-outage/spec.md`

## Design Notes

### 파일

| 파일 | 지금 | 바꾼 뒤 |
|---|---|---|
| `packages/server/src/db/isDbUnreachable.ts` | 없음 | 순수 판별 함수 (Story 1) |
| `packages/server/src/save/logger.ts` | 22줄 | `info` 추가 (Story 1) |
| `packages/server/src/save/dbOutage.ts` | 없음 | 기다림의 상태: 간격, 쉬기, 로그 세 가지 (Story 2) |
| `packages/server/src/save/asyncWriteQueue.ts` | 526줄 | 돌려놓기(Story 2)와 포기(Story 3). 700줄 안쪽으로 예상한다 |
| `packages/server/src/save/saveEngine.ts` | 384줄 | `shutdown()`에서 시한을 건다 (Story 3) |
| `packages/server/src/index.ts` | - | `saveLogger`에 `info` 한 줄 (Story 1) |

`asyncWriteQueue.test.ts`(1004줄)와 `saveEngine.test.ts`(1158줄)는 이미 800줄을 넘으므로 새 시험은 새 파일에 둔다.

### 시계와 타이머

기다림은 중간에 깨울 수 있어야 하고 시한도 지울 수 있어야 한다. 지금의 `sleep(ms)`는 취소할 수 없으므로, 큐 옵션에 두 가지를 더한다.

- `now?: () => number`: 기본값 `Date.now`
- `startTimer?: (ms: number, onFire: () => void) => () => void`: 기본값은 `setTimeout`을 걸고, 지우는 함수를 돌려준다

기존 `sleep`은 DB에 닿았는데 난 일시 실패의 backoff(50, 100, 200ms)에만 그대로 쓴다.

### 큐가 지킬 규칙

- **돌려놓기와 in-flight 닫기는 한 동기 블록이다.** 그 사이에 `evict`가 끼면 엔트리를 놓친다.
- **활동 카운터**: 돌려놓은 엔트리는 in-flight의 활동 하나를 그대로 이어 쓴다(닫지 않는다). 더 새 엔트리에 밀려나면 통지 없이 하나만 닫는다. 끝낸 엔트리(`discarded`, `superseded`)는 통지하고 하나를 닫는다.
- **판정 순서**: floor 이하(`superseded`) → 시도 중 `evict`가 불림(`discarded`) → 더 새 pending이 있음(새 것을 맨 앞으로) → 옛 것을 맨 앞으로. floor 판정에 `isSuperseded`를 쓰지 않는다. 그 함수는 `acceptedSeq`도 보므로 더 새 pending이 있는 경우를 `superseded`로 잘못 통지한다.
- 시도 중 `evict`가 불린 뒤 같은 키의 새 엔트리가 들어와 있으면 옛 것만 `discarded`로 끝내고 새 엔트리는 들어온 자리에 둔다.
- **대기자 깨우기**: 돌려놓은 뒤 pending은 `capacity + 1`까지 된다. 그 상태에서 하나를 꺼내도 빈자리가 없으므로, 꺼낼 때와 `evict`에서는 `pending.size < capacity`일 때만 대기자를 깨운다. 그냥 깨우면 대기자가 다시 잠들면서 대기열 뒤로 가 키 사이의 순서가 바뀐다.
- 일시 실패의 횟수는 엔트리를 다시 꺼낼 때 처음부터 센다.

### 커밋 사이의 상태

Story 2까지만 들어가면 DB에 닿지 못한 채 서버를 끌 때 저장이 끝나지 않는다(60초 강제 종료). Story 3이 시한을 넣는다. 두 커밋은 한 PR로 들어간다.

### 함께 진행하는 토픽

`packages/server/src/index.ts`, `docs/deploy.md`, `docs/specs/production-stack.md`는 `essential-admin-commands`와 `ip-request-limit`도 고친다. 아래에 적은 줄만 고치고 둘레를 정리하지 않는다. `compose.prod.yml`, `deploy/`, `packages/shared`, `packages/client`, `PROTOCOL_VERSION`은 고치지 않는다.

### 모든 Story의 공통 검사

커밋마다 저장소 루트에서 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이어야 한다. 아래에서 "공통 검사 여섯 가지"라고 적은 것이 이것이다.

## Story List

### [x] Story 1: DB에 닿지 못한 오류의 판별과 SaveLogger.info
- **Type**: tdd
- **Goal**: 드라이버 오류에서 "DB에 닿지 못했다"를 가려내는 순수 함수와 복구를 알릴 info 로그 자리를 만든다.
- **Tasks**:
  - [x] T1.1 — isDbUnreachable의 실패하는 단위 시험을 쓴다
    - 새 파일 `packages/server/src/db/isDbUnreachable.test.ts`. 모듈이 없어 실패하는 것을 먼저 확인한다.
    - 참: `MongoServerSelectionError`, `MongoNetworkError`, `MongoNetworkTimeoutError`, `RetryableWriteError` 라벨이 있는 `MongoServerError`(code 91)
    - 거짓: 라벨 없는 `MongoServerError`(code 11000), `MongoNotConnectedError`, `MongoTopologyClosedError`, `DocumentNotFoundError`, `ZodError`, 일반 `Error`, `undefined`, `null`, 문자열, `errorLabels`를 흉내 낸 일반 객체
    - `MongoServerSelectionError`의 생성자는 둘째 인자가 `undefined`면 던진다. `{} as unknown as TopologyDescription`을 넘긴다.
  - [x] T1.2 — isDbUnreachable을 구현한다
    - 새 파일 `packages/server/src/db/isDbUnreachable.ts`. `isDbUnreachable(error: unknown): boolean` 하나만 export한다.
    - `MongoServerSelectionError`이거나, `MongoNetworkError`이거나, `MongoError`이면서 `hasErrorLabel('RetryableWriteError')`가 참이면 참이다.
    - 우리가 클라이언트를 닫은 뒤의 오류는 기다려도 붙지 않아 거짓이라는 까닭을 주석에 적는다.
  - [x] T1.3 — SaveLogger에 info를 더하고 운영 어댑터를 잇는다
    - `packages/server/src/save/logger.ts`: `info(context: Record<string, unknown>, message: string): void`, `NOOP_LOGGER`에도 더한다.
    - `packages/server/src/index.ts`의 `saveLogger`에 `info: (context, message) => app.log.info(context, message),` 한 줄을 더하고, 바로 위 주석의 "`app.log.error`에 위임"을 "`app.log`에 위임"으로 고친다. 다른 줄은 고치지 않는다.
  - [x] T1.4 — SaveLogger를 쓰는 테스트 대역에 info를 더한다
    - `pnpm type-check`가 알려 주는 곳을 모두 고친다. `save/`의 `asyncWriteQueue.test.ts`, `asyncWriteQueue.integration.test.ts`, `saveEngine.test.ts`, `saveEngine.integration.test.ts`, `saveScheduler.test.ts`와 `ws/`의 `reconnectRevert.testutil.ts`, `reconnectRevert.settleFailure.regression.test.ts`다.
    - `info: vi.fn()`만 더하고 단정은 바꾸지 않는다.
  - [x] T1.5 — 공통 검사 여섯 가지를 돌린다
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/db/isDbUnreachable.test.ts`가 exit 0이고 `Test Files  1 passed (1)`을 찍는다.
  - [x] T1.1의 참과 거짓 목록이 모두 시험에 있다.
  - [x] `grep -n 'info: (context, message) => app.log.info(context, message)' packages/server/src/index.ts`가 한 줄을 찍는다.
  - [x] 기존 시험 파일의 변경이 `info`를 더한 것뿐이고 단정은 그대로다(`git diff`로 확인한다).
  - [x] 공통 검사 여섯 가지가 모두 exit 0이다.
- **Done**: ab54fa7bb3e405bbd2c6a45066f6480b38204b28
- **Commit**: `feat(server): DB에 닿지 못한 오류를 가려내는 함수와 저장 info 로그를 더한다`

### [x] Story 2: DB가 돌아올 때까지 저장 큐가 기다린다
- **Type**: tdd
- **Goal**: DB에 닿지 못해 실패한 쓰기를 버리지 않고 맨 앞에 돌려놓았다가, 다시 붙으면 키마다 최신 내용을 순서대로 쓴다.
- **Tasks**:
  - [x] T2.1 — 손으로 돌리는 시계와 타이머 대역을 만든다
    - 새 파일 `packages/server/src/save/manualTimers.testutil.ts`. `now`, `startTimer`, `advance(ms)`(시각을 옮기고 때가 된 타이머를 시각 순서로 부른다), 살아 있는 타이머의 ms 목록을 준다.
  - [x] T2.2 — 큐의 기다림을 고정하는 실패하는 단위 시험을 쓴다
    - 새 파일 `packages/server/src/save/asyncWriteQueue.outage.test.ts`. 실제로 기다리지 않는다. 기존 `sleep`에는 즉시 끝나는 함수를 준다.
    - 아래 표에서 RED는 고치기 전 코드에서 실패하는 것을 확인한다. 보호는 구현한 뒤 해당 판정을 잠깐 빼서 실패하는 것을 확인하고 되돌린다.

      | # | 시험 | 확인 방법 |
      |---|---|---|
      | 1 | 닿지 못한 실패가 `MAX_RETRIES + 2`번 난 뒤 복구되면 `acked` 1회이고 `discarded`는 없다 | RED |
      | 2 | 오류 종류 셋(서버 선택, 네트워크, `RetryableWriteError` 라벨)이 모두 기다림으로 간다 | RED |
      | 3 | 쉬는 간격이 1, 2, 4, 8, 10, 10초이고, 성공한 뒤의 다음 단절은 1초부터다 | RED |
      | 4 | DB가 답한 오류(`DocumentNotFoundError`, 라벨 없는 `MongoServerError`)가 나면 간격이 1초로 돌아가고 info 로그가 남는다. `ZodError`와 `MongoNotConnectedError`는 간격을 되돌리지 않고 info 로그도 남기지 않는다. 어느 쪽이든 그 오류의 재시도와 폐기는 지금과 같다(영구 1회, 일시 4회 시도) | RED |
      | 5 | 시도 중 같은 키의 새 엔트리가 들어오면 맨 앞 자리를 이어받아 새 것만 저장되고, 옛 것은 통지가 없다 | RED |
      | 6 | a, b, c를 넣고 a가 여러 번 실패해도 쓰기 성공 순서가 a, b, c이고, 그동안 b와 c는 시도되지 않는다 | RED |
      | 7 | `capacity` 1에서 대기자가 둘 이상이고 맨 앞이 여러 번 실패해도 성공 순서가 넣은 순서와 같고, pending이 `capacity + 1`을 넘지 않는다 | 보호(깨우기 조건) |
      | 8 | 쉬는 중 맨 앞 키를 `evict`하면 시계를 옮기지 않아도 끝나고, 그 엔트리는 쓰이지 않는다 | RED |
      | 9 | 시도 중 `evict`는 그 시도가 실패하면 곧바로 끝나고, 엔트리는 `discarded` 1회이며 다시 쓰이지 않는다 | 보호(evict 판정) |
      | 10 | 시도 중 floor가 걸리면 `superseded` 1회다. `evict`까지 불려도 `superseded`다 | 보호(floor 판정) |
      | 11 | 시도 중 `evict` 뒤 같은 키의 새 엔트리가 들어오면 옛 것은 `discarded`, 새 것은 저장된다 | 보호(evict 판정) |
      | 12 | 1, 5, 9, 10이 끝난 뒤 `hasActivity`가 거짓이고, 더 낮은 `seq`로 만든 같은 키의 엔트리가 정상으로 저장된다 | 보호(활동 카운터) |
      | 13 | 로그: 시작 error 1회(`err`, `collection`, `id`, `pending`), 60초가 지난 다음 실패에서 error 1회(`stalledMs` 포함), 그 사이 실패에는 없음, 복구 info 1회(`stalledMs`). 스냅샷 내용은 어느 로그에도 없다 | RED |
      | 14 | `error`와 `info`가 모두 던져도 엔트리가 저장되고 통지는 `acked`이며 뒤 엔트리도 저장된다 | RED |
      | 15 | 쉬는 동안 들어온 새 엔트리가 두 번째 워커를 만들지 않는다(쉬는 동안 어댑터가 불리지 않는다) | 보호 |

  - [x] T2.3 — 기다림의 상태를 dbOutage.ts에 구현한다
    - 새 파일 `packages/server/src/save/dbOutage.ts`. 클래스 `DbOutage`에 `failed(error, entry, pending)`, `reached()`, `pause()`를 둔다. 간격, 시작 시각, 마지막 로그 시각을 이 클래스만 안다.
    - 상수: 첫 간격 1초, 최대 10초, 되풀이 로그 60초. 시험이 쓰지 않으면 export하지 않는다(knip).
    - 로그의 `throw`를 이 클래스 안에서 삼킨다. `reached()`가 던지면 성공한 쓰기가 `discarded`로 바뀌기 때문이다.
    - 단위 시험은 T2.2가 큐를 거쳐 모두 지나므로 따로 두지 않는다.
  - [x] T2.4 — 큐가 닿지 못한 엔트리를 맨 앞에 돌려놓고 쉬게 한다
    - `packages/server/src/save/asyncWriteQueue.ts`. 옵션에 `now`와 `startTimer`를 더한다.
    - `writeWithRetry`의 `catch`에서 `isDbUnreachable`을 가장 먼저 본다. 참이면 횟수를 세지 않고 그 사실을 돌려준다. 거짓이면 지금의 분류로 가고, DB가 답한 오류(`DocumentNotFoundError`나 `MongoServerError`)일 때만 그 앞에서 `reached()`를 부른다. 어댑터가 성공하면 `reached()`를 부른다.
    - `evict`는 in-flight 키와 같으면 "시도 중 evict됨"을 표시한 뒤 기다린다. 표시는 엔트리를 꺼낼 때 지운다.
    - 돌려놓기는 "큐가 지킬 규칙"을 따르는 메서드로 뺀다. `work()`가 50줄을 넘지 않게 한다.
    - in-flight를 닫은 뒤 `failed()`로 로그를 남기고, pending이 남아 있으면 `pause()`한다.
    - 파일 상단 설계 결정 3, 4와 `onSettled`, `evict`의 주석을 새 동작에 맞게 고친다.
  - [x] T2.5 — 끊었다 이을 수 있는 TCP 프록시 대역을 만든다
    - 새 파일 `packages/server/src/db/tcpProxy.testutil.ts`. `node:net`으로 127.0.0.1의 빈 포트(0)에 붙고 `port`, `cut()`, `restore()`, `close()`를 준다.
    - `cut()`은 이어진 소켓 쌍을 모두 끊고, 그 뒤의 새 연결은 받자마자 끊는다. 듣는 포트를 닫지 않아 다시 열 때 포트를 빼앗기지 않는다.
    - 양쪽 소켓의 `error`를 받아 넘긴다. `close()`는 소켓을 모두 끊고 서버가 닫힐 때까지 기다린다.
  - [x] T2.6 — 실제 드라이버로 단절과 복구를 확인하는 통합 시험을 쓴다
    - 새 파일 `packages/server/src/save/saveEngine.outage.integration.test.ts`. `createMongoTestDb`를 쓰고 mongod의 포트는 `harness.client.options.hosts[0]`에서 읽는다. 공용 testutil은 고치지 않는다.
    - `connectMongo('mongodb://127.0.0.1:<프록시 포트>/?directConnection=true', <DB 이름>, { serverSelectionTimeoutMS: 700 })`로 붙인 DB로 저장소와 `SaveEngine`을 만든다. 700ms로 두는 까닭은 드라이버가 서버를 다시 확인하는 최소 간격(500ms)보다 길어야 복구 뒤의 첫 시도가 붙기 때문이다.
    - 차례: 끊는다 → `roomStates` 둘을 마킹하고 주기 tick → 시작 error 로그를 기다린다 → 첫 방을 새 내용으로 다시 마킹하고 tick → 잇는다 → 프록시를 거치지 않는 `harness.db`에서 첫 방은 새 내용, 둘째 방은 그 내용인지 본다.
    - `queueOptions`에 `maxRetries: 0`, 즉시 끝나는 `sleep`, 20ms로 줄인 `startTimer`를 준다. `maxRetries: 0`이면 고치기 전 코드가 첫 실패에서 버리므로 짧은 단절로도 RED가 된다.
    - T2.4 전의 코드에서 실패하는 것을 확인한다. `afterAll`에서 연결, 프록시, 하네스 순서로 닫는다.
  - [x] T2.7 — 공통 검사 여섯 가지를 돌린다
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/save/asyncWriteQueue.outage.test.ts src/save/asyncWriteQueue.test.ts`가 exit 0이고 `Test Files  2 passed (2)`를 찍는다.
  - [x] T2.2 표의 15가지가 모두 시험에 있고, RED와 보호의 확인 결과가 Story 보고에 있다. T2.6의 통합 시험이 T2.4 전의 코드에서 실패한 결과도 함께 적는다.
  - [x] `pnpm --filter server exec vitest run --reporter=verbose src/save/saveEngine.outage.integration.test.ts`가 exit 0이고 `Test Files  1 passed (1)`을 찍으며, 시험 하나의 시간이 5초를 넘지 않는다.
  - [x] 위 명령이 끝난 뒤 스스로 셸로 돌아온다(열린 소켓이나 mongod 때문에 멈추지 않는다).
  - [x] 영구 실패와 일시 실패의 기존 시험(`asyncWriteQueue.test.ts`, `asyncWriteQueue.integration.test.ts`)이 단정을 바꾸지 않고 통과한다.
  - [x] `wc -l packages/server/src/save/asyncWriteQueue.ts packages/server/src/save/dbOutage.ts`의 두 파일이 모두 800줄 이하다.
  - [x] 공통 검사 여섯 가지가 모두 exit 0이다.
- **Done**: 4b198d62a1684de8e3f31735e317e8a82929d822
- **Commit**: `feat(server): DB가 돌아올 때까지 저장을 버리지 않고 기다린다`
  ```
  DB에 닿지 못해 실패한 쓰기는 횟수로 버리지 않고 pending 맨 앞에 돌려놓는다.
  1초에서 10초까지 늘어나는 간격으로 다시 시도하고, 멈춘 때와 다시 시작된 때를 로그로 남긴다.
  ```

### [x] Story 3: 서버를 끌 때 기다리는 시간에 상한을 둔다
- **Type**: tdd
- **Goal**: DB에 닿지 못한 채 서버를 끄면 30초 뒤 남은 저장을 로그에 남기고 버려, 강제 종료 전에 끝난다.
- **Note**: 쉬는 중에 시한이 지나면 한 번 더 시도하는 동작(스펙 D7)은 `**Done**`의 커밋 뒤에 별도 커밋으로 더했다.
- **Tasks**:
  - [x] T3.1 — 큐의 포기를 고정하는 실패하는 단위 시험을 쓴다
    - `packages/server/src/save/asyncWriteQueue.outage.test.ts`에 더한다. 시한을 거는 메서드가 없어 실패하는 것을 먼저 확인한다.
      - 쉬는 중 시한이 지나면 곧바로 깨어 맨 앞을 한 번만 더 시도한다. 닿지 못하면 모두 `discarded`로 끝내고, 쉬는 동안 DB가 돌아왔으면 모두 저장한다.
      - 시도 중 시한이 지나고 그 시도가 닿지 못하면 더 시도하지 않고 모두 버린다.
      - `capacity` 1에서 대기자가 있을 때 포기하면 `enqueue`의 Promise와 `drain()`이 모두 끝난다. `pendingSize`, `waiterCount`, `awaitingAcceptanceCount`가 0이다.
      - 시한 전에 복구되면 모두 저장되고 `discarded`가 없다.
      - DB에 닿는 동안은 시한이 지나도 끝까지 저장한다. 일시 실패의 재시도도 지금과 같다.
      - 포기 로그는 버린 엔트리마다 error 한 줄(`collection`, `id`)이고 스냅샷이 없다.
      - 시도 중 `evict`되거나 floor가 걸린 엔트리는 포기할 때도 각각 `discarded`, `superseded`이고 포기 로그가 없다.
      - logger가 던져도 모두 `discarded`로 통지되고 `drain()`이 끝난다.
      - `drain()`이 끝나면 살아 있는 타이머가 없다. 포기한 뒤 `hasActivity`가 거짓이고, `drain()` 뒤에 넣은 같은 키는 정상으로 저장된다.
  - [x] T3.2 — 큐에 포기 시한을 구현한다
    - `packages/server/src/save/asyncWriteQueue.ts`에 `startGiveUpDeadline(ms: number): void`를, `packages/server/src/save/dbOutage.ts`에 쉬기를 깨우는 `wake()`를 더한다. 깨울 때 쉬기 타이머도 지운다.
    - 시한이 지나면 표시를 세우고 `wake()`한다. 워커는 닿지 못한 엔트리를 돌려놓은 뒤에 이 표시를 보고, 서 있으면 쉬지 않고 포기한다. 쉬다가 깨면 맨 앞을 한 번 더 시도하므로 그 실패에서 포기한다.
    - 포기: 포기 상태를 세우고, pending을 모두 비우며 엔트리마다 로그, 활동 닫기, `discarded` 통지를 하고, 대기자를 모두 깨운다. `enqueue`의 대기 루프는 포기 상태면 빠져나오고, 낡은 엔트리가 아니면 같은 방법으로 버린다.
    - `drain()`이 끝나면 타이머를 지우고 시한과 포기 상태를 처음으로 돌린다.
  - [x] T3.3 — SaveEngine.shutdown의 실패하는 단위 시험을 쓴다
    - 새 파일 `packages/server/src/save/saveEngine.outage.test.ts`. 저장소 대역, `capacity` 1, `manualTimers`를 쓴다. 앞의 두 항목이 RED다. 뒤의 두 항목은 Story 2의 동작을 엔진에서 확인하는 것이라 처음부터 통과한다.
      - 세 키를 마킹하고 `characters` 쓰기가 늘 닿지 못할 때 `shutdown()`을 부르면, flush가 아직 막혀 있는 동안 30,000ms 타이머가 걸려 있다. 30초를 옮기면 `shutdown()`이 끝나고 세 키의 `peekPending`이 `undefined`다.
      - 열린 fence를 기다리는 동안에는 시한을 걸지 않는다. 해제한 뒤에 걸린다.
      - 기다리는 중 `openFence`가 시계를 옮기지 않아도 열리고, 기다리는 중 `saveNow`가 자기 쓰기로 넘어간다(G3).
      - 기다리는 중 `peekPending`이 돌려놓은 내용을 준다.
  - [x] T3.4 — shutdown이 강제 flush 직전에 시한을 걸게 한다
    - `packages/server/src/save/saveEngine.ts`에 상수 30초를 두고, fence 해제를 기다린 뒤 `scheduler.flush()` 바로 앞에서 `startGiveUpDeadline`을 부른다. flush는 `capacity`를 넘는 엔트리의 수락을 기다리므로 뒤에 걸면 끝나지 않는다.
    - 상수의 주석에 `compose.prod.yml`의 `stop_grace_period`(60초)보다 짧아야 한다는 것과, 바꿀 때 함께 본다는 것을 적는다.
    - 파일 상단 "shutdown 순서"와 `shutdown()` 안의 "타임아웃 없음" 주석을 고친다.
  - [x] T3.5 — 끊긴 채 종료하는 통합 시험을 더한다
    - `packages/server/src/save/saveEngine.outage.integration.test.ts`에 더한다. `startTimer`를 50분의 1로 줄여 30초를 600ms로 만든다.
    - 끊고 둘을 마킹한 뒤 `shutdown()`이 끝나고, 포기 로그가 두 줄이고, 이은 뒤 DB에 그 내용이 없는지 본다.
  - [x] T3.6 — 공통 검사 여섯 가지를 돌린다
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/save/asyncWriteQueue.outage.test.ts src/save/saveEngine.outage.test.ts src/save/saveEngine.test.ts src/save/saveEngine.fence.test.ts`가 exit 0이고 `Test Files  4 passed (4)`를 찍는다.
  - [x] T3.1과 T3.3의 항목이 모두 시험에 있고, T3.1과 T3.3의 앞 두 항목이 고치기 전 코드에서 실패한 결과가 Story 보고에 있다.
  - [x] 시한을 거는 줄을 `scheduler.flush()` 뒤로 잠깐 옮기면 T3.3의 첫 시험이 실패한다. 확인한 뒤 되돌린다.
  - [x] `pnpm --filter server exec vitest run --reporter=verbose src/save/saveEngine.outage.integration.test.ts`가 exit 0이고 `Test Files  1 passed (1)`을 찍으며, 시험마다 5초를 넘지 않는다.
  - [x] DB에 닿는 동안은 시한이 지나도 끝까지 저장하는 시험이 통과한다.
  - [x] `grep -nE '타임아웃은 두지 않는다|타임아웃 없음' packages/server/src/save/saveEngine.ts`가 exit 1이고 아무것도 찍지 않는다.
  - [x] `wc -l packages/server/src/save/asyncWriteQueue.ts`가 800줄 이하다.
  - [x] 공통 검사 여섯 가지가 모두 exit 0이다.
- **Done**: 5b385c9360a6711b32a13fa778d55ffdc543d73e
- **Commit**: `feat(server): 서버를 끌 때 닿지 않는 DB를 30초까지만 기다린다`
  ```
  시한이 지나도 DB에 닿지 못하면 남은 저장을 한꺼번에 버리고 무엇을 버렸는지 로그로 남긴다.
  DB에 닿는 동안은 시한이 지나도 끝까지 쓴다.
  ```

### [ ] Story 4: 저장의 기다림과 종료 시한을 문서에 적는다
- **Type**: config
- **Goal**: 기준 문서와 운영 절차를 새 동작에 맞춘다.
- **Tasks**:
  - [ ] T4.1 — save-policy.md의 큐와 종료 설명을 고친다
    - 구조의 트리와 파일 표: 큐의 설명에 기다림을 더하고 `save/dbOutage.ts`, `db/isDbUnreachable.ts` 두 줄을 더한다.
    - §AsyncWriteQueue: 재시도 분류를 셋(영구 실패, DB에 닿지 못함, 닿았는데 난 일시 실패)으로 나눈다. 돌려놓는 자리와 예외(`evict`, floor), 간격, `capacity + 1`, 로그 네 가지, 통지하지 않는 경우를 적는다.
    - `evict`와 `drain()` 항목: 기다림 중의 `evict`, 포기 시한을 더한다. 쉬는 중에 시한이 지나면 맨 앞을 한 번 더 시도한다는 것도 적는다.
    - §은행/금화 앞의 "두 write가 함께 실패하는 흔한 경우(Mongo 장애)": 이제 서버가 살아 있는 동안은 기다렸다 쓴다고 고친다.
    - §부팅 조립·graceful shutdown: "drain에는 타임아웃이 없다"를 30초 시한의 설명으로 바꾸고, 종료 순서에 시한을 거는 자리를 넣는다. `saveLogger`가 `info`도 넘긴다고 적는다.
    - §제약사항: "write가 영구 실패한 스냅샷은 복구하지 않는다"는 남긴다. 재시도 소진은 DB에 닿았는데 계속 실패한 것이라고 좁히고, 포기한 저장도 복구하지 않는다고 적는다. 문서 하나가 늘 연결을 끊으면 모든 저장을 막는다는 남는 위험(스펙 §6)도 적는다.
  - [ ] T4.2 — runtime-foundation.md의 종료 순서를 고친다
    - 7단계에 포기 시한 30초와, 합이 42초라 60초 강제 종료 전에 끝난다는 것을 적는다. fence를 기다리는 시간은 따로 더해진다.
    - §제약사항의 "`saveEngine.shutdown()`에는 시간 제한이 없다"를, 닿지 못한 DB를 기다리는 시간에만 30초 제한이 있다고 바꾼다.
  - [ ] T4.3 — production-stack.md의 두 곳을 고친다
    - §종료의 첫 문장: DB에 닿지 못하면 30초 뒤 남은 저장을 버리고 끝난다는 것을 더한다.
    - §Constraints의 `mongo`가 혼자 다시 뜨는 경우: 서버가 살아 있으면 기다렸다가 쓰고, 그동안 서버가 꺼지거나 죽으면 쓰지 못한 저장이 사라진다고 바꾼다. 다른 줄은 고치지 않는다.
  - [ ] T4.4 — deploy.md의 mongo 안내를 고친다
    - §기동 끝의 "저장을 몇 번 다시 해 보고 버린다"를, DB가 돌아올 때까지 기다렸다 쓴다는 설명으로 바꾼다. 점검 때 `stop server`를 먼저 하는 차례는 그대로 둔다.
    - 같은 자리에 더한다: DB가 내려가 있으면 게임 서버를 먼저 끄지 말고 `mongo`부터 살린다. 먼저 끄면 30초 뒤 남은 저장이 버려진다. 무엇을 버렸는지는 `server` 로그에 남는다.
    - §갱신 4번: 차례는 두고, 먼저 멈추는 까닭을 새 동작에 맞게 고친다(DB가 없는 동안 로그인과 은행 같은 명령이 실패하고, 그 사이 서버가 꺼지면 저장을 잃는다).
    - 다른 줄은 고치지 않는다.
  - [ ] T4.5 — 공통 검사 여섯 가지를 돌리고 고치지 않을 파일을 확인한다
- **Completion Criteria**:
  - [ ] `grep -n 'drain에는 타임아웃이 없다' docs/specs/save-policy.md`가 exit 1이고 아무것도 찍지 않는다.
  - [ ] `grep -nE 'shutdown\(\).{1,3}에는 시간 제한이 없다' docs/specs/runtime-foundation.md`가 exit 1이고 아무것도 찍지 않는다(고치기 전에는 한 줄을 찍는다).
  - [ ] `grep -nE '세 번 다시 시도한 뒤|저장을 몇 번 다시' docs/specs/production-stack.md docs/deploy.md`가 exit 1이고 아무것도 찍지 않는다.
  - [ ] `grep -l '30초' docs/specs/save-policy.md docs/specs/runtime-foundation.md docs/specs/production-stack.md docs/deploy.md`가 네 파일을 모두 찍는다.
  - [ ] `grep -n 'write가 영구 실패한 스냅샷은 복구하지 않는다' docs/specs/save-policy.md`가 한 줄을 찍는다.
  - [ ] `docs/deploy.md`에 DB가 내려가 있으면 `mongo`부터 살린다는 안내가 있고, 점검과 갱신에서 `stop server`를 먼저 하는 차례가 그대로다.
  - [ ] `git diff --quiet "$(git merge-base develop HEAD)" -- compose.prod.yml deploy packages/shared packages/client`가 exit 0이다.
  - [ ] 공통 검사 여섯 가지가 모두 exit 0이다.
- **Commit**: `docs(specs): DB 단절 동안의 저장 기다림과 종료 시한을 적는다`

## Goal Coverage

| 목표 | Story |
|---|---|
| G1 횟수로 버리지 않고 최신 내용을 저장 | 2 |
| G2 키마다 하나, `seq`와 시도 순서 유지 | 2 |
| G3 fence와 `saveNow`가 묶이지 않음 | 2, 3(엔진 시험) |
| G4 종료 시한과 버린 것의 로그 | 3 |
| G5 멈춤과 재개의 로그 | 1, 2 |
| G6 영구 실패와 일시 실패의 처리 유지 | 2 |

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 활동 카운터가 어긋나면 `seq` 기록이나 floor가 남아 이후 저장이 버려진다 | 경로마다 끝난 뒤 `hasActivity`와 낮은 `seq`의 재저장을 본다(T2.2의 12, T3.1) |
| 포기할 때 대기자를 깨우지 않으면 종료가 멈춘다 | `capacity` 1 시험을 큐와 엔진 양쪽에 둔다 |
| 드라이버가 서버를 다시 확인하는 간격 때문에 통합 시험이 느리거나 흔들린다 | 고정된 시간을 기다리지 않고 로그와 DB의 내용이 나타나기를 기다린다 |
| 함께 진행하는 토픽과 세 파일이 겹친다 | 적은 줄만 고친다. 합친 뒤 `saveLogger`의 `info`가 남았는지 본다 |
