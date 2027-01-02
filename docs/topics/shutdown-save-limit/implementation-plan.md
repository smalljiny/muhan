# Implementation Plan: shutdown-save-limit

## Overview

서버를 끌 때 상한 없이 기다리던 세 곳에 상한을 둔다. fence 해제는 5초, 포기 시한이 지난 뒤의 쓰기 하나는 10초, DB 연결 닫기는 3초다. DB가 답하지 않아도 종료의 합이 55초 안에 들고, 저장하지 못한 것이 강제 종료 전에 로그로 남는다. 서버가 도는 동안의 쓰기와, 종료 중이라도 DB가 제때 답하는 동안의 저장은 바꾸지 않는다.

55초는 DB가 내내 답하지 않을 때의 합이다. 상한은 쓰기마다 걸리므로, 시한 뒤의 쓰기가 10초 가까이 걸려 끝나고 다음 쓰기가 답하지 않으면 그만큼 더 걸려 60초를 넘을 수 있다. 스펙 §5의 느린 DB와 같은 한계로 받아들이고 `save-policy.md`의 제약에 적는다.

Story 1~3은 코드이고 서로 다른 단계를 다룬다. Story 2의 종료 시간 합 시험이 Story 1의 상한을 쓰므로 번호 순서로 진행한다.

기준 문서(스펙 §3.5)는 둘로 나눈다.

- `docs/specs/`의 세 문서는 Story로 두지 않는다. 구현을 마친 뒤 참조 문서를 갱신하고 토픽 문서를 지우는 커밋이 맡는다. 그때 고칠 곳은 다음과 같다.
  - `save-policy.md`: 종료 순서, 포기 시한, `KeyFence`의 설명, 제약의 "응답하지 않는 쓰기 하나에는 시간 제한이 없다", 결정 표의 "fence 시간 상한: 따로 두지 않는다"와 종료 시한 항목
  - `runtime-foundation.md`: 종료 7단계의 시간 합(42초)과 강제 종료 설명, 제약의 "fence 해제를 기다리는 시간과 DB에 닿는 동안의 쓰기에는 제한이 없다"
  - `production-stack.md`: 「종료」 절
- `docs/deploy.md`는 `docs/specs/` 밖이라 그 커밋의 대상이 아니다. Story 4가 맡는다.

## Spec Reference
> Based on: `docs/topics/shutdown-save-limit/spec.md`

## Story List

### [x] Story 1: fence 해제 대기에 5초 상한을 둔다
- **Type**: tdd
- **Goal**: 은행 작업의 fence가 풀리지 않아도 `SaveEngine.shutdown()`이 5초 뒤 열린 키를 로그에 남기고 다음 단계로 가게 한다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — fence 대기 상한의 실패하는 시험을 쓴다
    - 파일: `packages/server/src/save/saveEngine.outage.test.ts`. 이 파일의 `ManualTimers`를 그대로 쓴다.
    - 로그를 보는 시험을 위해 엔진 생성을 logger를 받는 함수로 뺀다. 기존 시험은 계속 `NOOP_LOGGER`를 쓴다.
    - `id`에 `:`이 든 키를 하나 넣어 로그의 `collection`과 `id`가 문자열을 쪼갠 값이 아님을 본다.
  - [x] T1.2 — 포기 시한의 시작을 보는 기존 시험을 포기 시한만 보도록 고친다
    - "shutdown은 열린 fence를 기다리는 동안 시한을 걸지 않고 해제한 뒤에 건다"의 `activeDelays`가 `[]`라는 단언을 `30_000`이 들어 있지 않다는 단언으로 바꾼다. 나머지 단언은 그대로 둔다.
  - [x] T1.3 — KeyFence가 열린 키의 목록을 내주게 한다
    - 파일: `packages/server/src/save/keyFence.ts`
    - `fenced`를 `Set<string>`에서 `Map<string, FenceKey>`로 바꿔 `dirtyKey` 문자열과 함께 `FenceKey`를 보관한다.
    - 열린 키의 복사본을 `readonly FenceKey[]`로 돌려주는 `openKeys`를 더한다. `isFenced`, `openCount`, 해제의 멱등성은 바꾸지 않는다.
  - [x] T1.4 — shutdown이 해제와 5초 타이머 중 먼저 오는 것을 기다리게 한다
    - 파일: `packages/server/src/save/saveEngine.ts`, `packages/server/src/save/asyncWriteQueue.ts`, `packages/server/src/save/dbOutage.ts`
    - 상수 `FENCE_WAIT_MS = 5_000`을 `GIVE_UP_DEADLINE_MS` 옆에 둔다.
    - 타이머는 `options.queueOptions?.startTimer`를 쓰고, 없으면 실제 `setTimeout`을 쓴다. `asyncWriteQueue.ts`의 `realStartTimer`를 `StartTimer` 타입이 있는 `dbOutage.ts`로 옮겨 함께 쓴다. 새 엔진 옵션은 만들지 않는다.
    - 해제가 먼저면 타이머를 지운다. 열린 fence가 없으면 타이머를 걸지 않고 지금처럼 flush에 동기로 들어간다.
    - 타이머가 울리면 그 콜백 안에서 열린 키를 읽어 키마다 error 한 줄을 남긴다. 담는 것은 `collection`과 `id`뿐이다.
    - 로그의 오류는 키마다 삼킨다. 타이머 콜백에서 던지면 프로세스가 죽고, 한 키의 실패가 다른 키의 로그와 종료를 막으면 안 된다.
  - [x] T1.5 — 파일 상단과 메서드의 주석을 새 동작에 맞춘다
    - `saveEngine.ts`: shutdown 순서의 (1.5)에서 "shutdown도 끝나지 않는다"를 고치고, 상한 뒤에도 fence가 열린 키를 쓰지 않는 까닭(스펙 §3.1)을 적는다.
    - `keyFence.ts`: `shutdown`이 해제를 기다린다는 설명에 상한을 더한다.
- **Completion Criteria**:
  - [x] 고치기 전 코드에서 새 시험(5초에 다음 단계로 감, 키마다 로그, 해제 때 타이머 지움, logger 오류)이 실패하는 것을 `pnpm --filter server exec vitest run src/save/saveEngine.outage.test.ts`로 확인했다
  - [x] 경계: 4,999ms에는 로그가 없고 포기 시한 `30_000`이 걸리지 않으며, 5,000ms에 로그가 남고 다음 단계로 간다
  - [x] 그때 열려 있는 키마다 error가 한 줄씩이고 내용은 `collection`과 `id`뿐이다. 5초 안에 풀린 키의 로그는 없다
  - [x] 상한 뒤의 flush는 fence가 열린 키를 쓰지 않고 다른 키는 쓴다
  - [x] 5초 전에 모두 풀리면 로그가 없고 5초 타이머가 지워지며, 보류했던 변경이 저장된다
  - [x] 열린 fence가 없으면 5초 타이머를 걸지 않는다
  - [x] logger가 던져도 남은 키의 로그를 시도하고 shutdown이 끝난다
  - [x] shutdown이 끝나면 `activeDelays`가 `[]`다
  - [x] T1.2의 기존 시험이 포기 시한은 fence 대기가 끝난 뒤에 걸린다는 것을 계속 본다
  - [x] `pnpm --filter server exec vitest run src/save/saveEngine.outage.test.ts src/save/saveEngine.fence.test.ts src/save/saveEngine.test.ts src/save/asyncWriteQueue.outage.test.ts src/bank/bankGoldCoordinator.test.ts`가 통과한다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 통과한다
- **Done**: 652d6bd9a381e6b4fad7e0bcb259290be4e368b0
- **Commit**: `fix(server): 종료 때 은행 작업의 해제를 5초까지만 기다린다`
  ```
  은행 작업이 끝나지 않으면 종료가 강제 종료까지 멈췄다.
  5초가 지나면 열린 키를 로그에 남기고 그 키를 쓰지 않은 채 이어 간다.
  결과를 모르는 금화를 덮어쓰면 은행과 캐릭터의 금화가 어긋날 수 있다.
  ```

### [x] Story 2: 포기 시한 뒤의 쓰기 하나에 10초 상한을 둔다
- **Type**: tdd
- **Goal**: 포기 시한이 지난 뒤 답하지 않는 쓰기를 10초까지만 기다리고, 넘으면 그 저장과 남은 저장을 로그에 남기고 버려 `drain()`이 끝나게 한다(G2, G4, G5, 스펙 §3.2).
- **Tasks**:
  - [x] T2.1 — 시험 대역에 쉬기를 시계로 돌리는 선택지와 새 로그의 조회를 더한다
    - 파일: `packages/server/src/save/asyncWriteQueueHarness.testutil.ts`
    - 기본 `sleep`은 지금처럼 곧바로 끝난다. 선택하면 `ManualTimers`로 쉬게 해 재시도 사이에 상한이 지나는 경우를 만든다.
    - 답이 없어 버린 로그를 `giveUpLogs`와 따로 센다.
  - [x] T2.2 — 답하지 않는 쓰기의 실패하는 시험을 새 파일에 쓴다
    - 파일: `packages/server/src/save/asyncWriteQueue.unanswered.test.ts`. 기존 `asyncWriteQueue.outage.test.ts`는 이미 750줄이 넘어 더하지 않는다.
    - 끝나지 않는 시도는 대역의 `hold`로 만든다. 이어서 꺼낸 엔트리도 붙들려면 앞의 것을 놓은 직후 같은 동기 블록에서 다시 `hold`를 부른다.
  - [x] T2.3 — 쓰기 하나의 상한을 맡는 모듈을 만든다
    - 파일: `packages/server/src/save/writeLimit.ts`. `dbOutage.ts`처럼 `StartTimer`를 주입받는다.
    - 상수 10초, 지금 시도의 타이머, "손을 놓았다"는 표시를 이 모듈만 안다.
    - 하는 일은 셋이다: 시도를 감싸 결과와 상한 중 먼저 온 것을 돌려준다, 진행 중인 시도에 상한을 건다, 시도가 먼저 끝나면 타이머를 지운다.
    - 손을 놓은 시도가 나중에 거부해도 처리되지 않은 거부가 남지 않게 한다.
  - [x] T2.4 — 큐가 포기 시한 뒤의 쓰기에 상한을 걸게 한다
    - 파일: `packages/server/src/save/asyncWriteQueue.ts`
    - 시한의 콜백이 쓰고 있던 시도에 그 순간부터 상한을 건다. 시한이 지난 뒤 꺼낸 엔트리에는 꺼낸 때부터 건다. 시한 전에는 타이머를 만들지 않는다.
    - 상한은 `writeWithRetry` 전체를 감싼다. 재시도와 쉬기마다 새로 재지 않는다.
  - [x] T2.5 — 상한을 넘긴 엔트리를 버리고 남은 저장을 포기하게 한다
    - `WriteResult`에 답이 없었다는 결과를 더한다. `WriteOutcome`은 늘리지 않고 `discarded`로 통지한다.
    - `settleOrRequeue`에서 로그와 통지를 하고 `closeInFlight`까지 한 동기 블록으로 둔다. 이어서 `await` 없이 `giveUp`을 부른다.
    - `evict`됐거나 floor 이하가 된 엔트리도 상한을 넘겼으면 `discarded`로 끝낸다(스펙 §3.2).
    - 로그는 `collection`과 `id`만 담고, 답이 없어 저장됐는지 알 수 없다고 적는다. logger가 던져도 통지와 포기를 이어 간다.
    - 상한을 넘긴 것은 연결 오류가 아니므로 `outage.failed`를 부르지 않는다.
  - [x] T2.6 — 손을 놓은 시도가 큐의 상태를 더 건드리지 않게 한다
    - `writeWithRetry`는 어댑터가 성공한 직후, 실패한 직후, 쉬기가 끝난 직후에 손을 놓았는지 보고 곧바로 끝낸다. 이 검사는 `outage.reached()`, 로그, 재시도보다 앞선다.
    - `inFlight`, `inFlightKey`, `inFlightSettled`는 워커 루프만 닫는다. 늦게 끝난 시도는 이 값에 닿지 않는다.
  - [x] T2.7 — 종료 전체의 시간 합을 SaveEngine 시험으로 확인한다
    - 파일: `packages/server/src/save/saveEngine.outage.test.ts`
    - 풀리지 않는 fence와 끝나지 않는 쓰기를 함께 두고, `shutdown()`이 5초 + 30초 + 10초에 끝나는 것을 본다.
  - [x] T2.8 — 주석을 새 동작에 맞춘다
    - `asyncWriteQueue.ts`: 설계 결정 4-1의 "DB에 닿는 동안은 시한이 지나도 끝까지 쓴다", `WriteOutcome`의 폐기 목록, `startGiveUpDeadline`과 `drain`의 설명
    - `saveEngine.ts`: `GIVE_UP_DEADLINE_MS`의 설명에 상한들의 합(55초)과 `stop_grace_period`의 관계, shutdown 순서의 (1.7)과 (3)
- **Completion Criteria**:
  - [x] 고치기 전 코드에서 새 동작의 시험(상한에서 끝남, 로그, 남은 저장의 포기, 시간 합)이 실패하는 것을 `pnpm --filter server exec vitest run src/save/asyncWriteQueue.unanswered.test.ts src/save/saveEngine.outage.test.ts`로 확인했다. 지금 동작을 지키는 시험(시한 전 상한 없음, 10초 안에 끝난 쓰기)은 고치기 전에도 통과한다
  - [x] 늦게 끝난 시도의 시험은 T2.6의 검사를 잠시 빼면 실패하는 것을 확인했다
  - [x] 경계(쓰고 있던 엔트리): 시한이 지난 때부터 9,999ms에는 `drain()`이 끝나지 않고 10,000ms에 끝난다. 시한 전에 쓴 시간은 세지 않는다
  - [x] 경계(새로 꺼낸 엔트리): 꺼낸 때부터 9,999ms에는 기다리고 10,000ms에 버린다. 쉬는 중 시한이 지나 깨어난 시도도 같다
  - [x] 재시도: 일시 실패 뒤의 재시도와 쉬기를 합쳐 10,000ms에 버린다. 쉬는 중에 상한이 지나면 다시 시도하지 않는다
  - [x] 포기 시한이 지나기 전에는 쓰기가 아무리 길어도 상한 타이머가 걸리지 않는다
  - [x] 시한이 지난 뒤 여러 쓰기가 저마다 9,999ms에 끝나면 모두 `acked`이고 버린 로그가 없다
  - [x] 10초 안에 끝난 쓰기의 폐기와 DB에 닿지 못함은 지금의 규칙을 따른다
  - [x] 상한을 넘기면 그 엔트리, pending, 수락 대기 중인 것이 저마다 정확히 한 번 `discarded`로 통지된다. capacity 1에서 대기자가 있어도 `enqueue`와 `drain()`이 모두 끝난다
  - [x] 넘긴 엔트리의 로그는 한 줄이고 문구가 다른 폐기와 다르며, `collection`과 `id`만 담고 스냅샷은 없다
  - [x] 시도 중 들어온 같은 키의 새 엔트리는 pending의 폐기로 따로 로그와 통지가 남는다
  - [x] 그 키를 기다리던 `evict`가 상한에서 풀린다
  - [x] logger나 통지 처리기가 던져도 `drain()`이 끝난다
  - [x] 손을 놓은 시도가 나중에 성공, 연결 오류, 영구 오류, 일시 오류로 끝나는 네 경우 모두 통지, 로그, 시도 횟수, 타이머가 늘지 않고 처리되지 않은 거부가 없다
  - [x] DB에 닿지 못하던 중에 손을 놓은 시도가 나중에 성공해도 "DB에 다시 닿아" 로그가 남지 않는다(`outage.reached()`를 부르지 않는다)
  - [x] `drain()` 뒤 새 쓰기가 진행 중일 때 옛 시도가 끝나도, 새 쓰기를 기다리는 `evict`가 먼저 풀리지 않는다
  - [x] 성공, 폐기, 상한 초과 어느 쪽이든 `drain()`이 끝나면 `activeDelays`가 `[]`이고 키의 활동이 없다. 그 뒤의 쓰기에는 상한이 없다
  - [x] `shutdown()`은 풀리지 않는 fence와 답하지 않는 쓰기가 함께 있어도 44,999ms에는 끝나지 않고 45,000ms에 끝난다
  - [x] `settleOrRequeue`와 `closeInFlight`가 한 동기 블록이다(둘 사이에 `await`가 없다)
  - [x] `wc -l packages/server/src/save/asyncWriteQueue.ts`가 800 이하다
  - [x] `pnpm --filter server exec vitest run src/save/asyncWriteQueue.unanswered.test.ts src/save/asyncWriteQueue.outage.test.ts src/save/asyncWriteQueue.test.ts src/save/saveEngine.outage.test.ts src/save/saveEngine.fence.test.ts`가 통과하고, `asyncWriteQueue.outage.test.ts`는 고치지 않았다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 통과한다
- **Done**: c3eb1b1f98d40151667cd204cf59153a8ecf08c3
- **Commit**: `fix(server): 종료 시한 뒤 답하지 않는 쓰기를 10초까지만 기다린다`
  ```
  DB가 연결은 받고 답하지 않으면 시도가 끝나지 않아 강제 종료가 먼저 올 수 있었다.
  10초를 넘긴 저장과 남은 저장을 로그에 남기고 버린다.
  저마다 10초 안에 끝나는 쓰기는 시한이 지나도 끝까지 쓴다.
  ```

### [x] Story 3: DB 연결 닫기에 3초 상한을 둔다
- **Type**: tdd
- **Goal**: DB 연결이 닫히지 않아도 3초 뒤 경고를 남기고 종료를 이어 간다(G3, 스펙 §3.3).
- **Tasks**:
  - [x] T3.1 — DB 닫기 상한의 실패하는 시험을 쓴다
    - 파일: `packages/server/src/closeDbWithDeadline.test.ts`. `vi.useFakeTimers`로 시계를 옮기고 끝나지 않는 닫기 함수를 쓴다.
    - 먼저 상한 없이 닫기만 부르는 함수를 두어, 시험이 모듈이 없어서가 아니라 상한이 없어서 실패하게 한다.
  - [x] T3.2 — 닫기와 3초 타이머 중 먼저 오는 것을 기다리는 함수를 만든다
    - 파일: `packages/server/src/closeDbWithDeadline.ts`. `closeWithDeadline.ts`는 앱 전용이라 고치지 않는다.
    - 상수 `DB_CLOSE_TIMEOUT_MS = 3_000`을 내보낸다. 닫기 함수와 `timeoutMs`, `warn`이 있는 logger를 받는다.
    - 시간 안의 오류는 동기로 던진 것까지 그대로 전달하고, 시간이 지난 뒤의 오류는 삼킨다. 경고가 던져도 정상으로 끝낸다.
  - [x] T3.3 — index.ts의 closeDb 단계가 새 함수를 쓰게 한다
    - 파일: `packages/server/src/index.ts`. 부팅에 실패했을 때의 `await conn.close()`는 그대로 둔다.
- **Completion Criteria**:
  - [x] T3.1의 상한 없는 함수에서 새 시험(3초에 끝남, 경고, 늦은 오류)이 실패하는 것을 `pnpm --filter server exec vitest run src/closeDbWithDeadline.test.ts`로 확인했다
  - [x] 경계: 2,999ms에는 끝나지 않고 경고가 없으며, 3,000ms에 경고 한 번을 남기고 정상으로 끝난다
  - [x] 제때 닫히면 경고가 없고 타이머가 남지 않는다(`vi.getTimerCount()`가 0)
  - [x] 시간 안의 거부와 동기 오류는 같은 오류로 전달되고 타이머가 남지 않는다
  - [x] 시간이 지난 뒤 닫기가 성공하거나 거부해도 경고가 늘지 않고 처리되지 않은 거부가 없다
  - [x] 경고가 던져도 정상으로 끝난다
  - [x] `grep -n 'closeDb: () => closeDbWithDeadline' packages/server/src/index.ts`가 한 줄을 찾는다
  - [x] `grep -c 'await conn.close()' packages/server/src/index.ts`가 1이다(부팅 실패 경로를 바꾸지 않았다)
  - [x] `pnpm --filter server exec vitest run src/closeDbWithDeadline.test.ts src/closeWithDeadline.test.ts src/shutdownSequence.test.ts`가 통과한다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 통과한다
- **Done**: 5d02f3555bd2331ff7b6926dc5ec6bfe4e4ac253
- **Commit**: `fix(server): 종료 때 DB 연결 닫기를 3초까지만 기다린다`
  ```
  DB가 답하지 않으면 연결 닫기가 끝나지 않아 종료가 강제 종료까지 이어졌다.
  3초가 지나면 경고를 남기고 이어 간다. 남은 연결은 프로세스가 끝나며 끊긴다.
  ```

### [ ] Story 4: 배포 안내의 종료 설명을 새 상한에 맞춘다
- **Type**: config
- **Goal**: 서버를 끌 때 어떤 저장이 언제 버려지고 무엇이 로그에 남는지를 운영자가 배포 안내에서 알 수 있게 한다(스펙 §3.5).
- **Tasks**:
  - [ ] T4.1 — docs/deploy.md에서 끌 때 버려지는 저장의 설명을 고친다
    - `mongo`가 이미 내려가 있을 때의 문단을 고친다. DB에 닿지 못하면 30초 뒤에 버린다는 내용은 그대로 맞다.
    - 더할 내용: DB가 연결은 받고 답하지 않아도 서버는 60초 안에 스스로 끝난다. 답이 없어 버린 저장은 실제로 저장됐는지 알 수 없다. 끝나지 않은 은행 작업의 저장하지 않은 변경은 쓰지 않는다. 셋 다 `server` 로그에 남는다.
    - 강제로 꺼지면 기록이 남지 않는다는 문장은, 저장이 많고 DB가 느려 60초를 넘기는 경우(스펙 §5)로 좁힌다.
- **Completion Criteria**:
  - [ ] `docs/deploy.md`의 그 문단이 T4.1의 네 가지(30초 뒤의 폐기, 답하지 않는 DB, 끝나지 않은 은행 작업, 강제 종료가 남는 경우)를 모두 말한다
  - [ ] 적은 시간과 동작이 Story 1~3의 상수, 로그와 같다
  - [ ] `git diff --name-only -- docs ':!docs/topics'`가 `docs/deploy.md` 하나만 보인다
- **Commit**: `docs(docs): 서버를 끌 때 버려지는 저장의 설명을 새 상한에 맞춘다`
