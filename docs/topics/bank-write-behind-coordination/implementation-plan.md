# Implementation Plan: bank-write-behind-coordination

## Overview
은행 금화 트랜잭션(`BankTransactionService`)과 저장 엔진 write-behind 경로가 같은 `characters` 문서를 써도 커밋된 입금·출금이 되돌아가거나 복제되지 않게 한다. 저장 계층에 키 단위 fence(checkout 건너뛰기 + 큐 seq floor)를 먼저 깔고(Story 1~2), 트랜잭션의 캐릭터 쪽을 라이브 공급 값 `$set`으로 바꾸고(Story 3), 두 경로를 묶는 `BankGoldCoordinator`를 만든 뒤(Story 4), hydrate의 재진입 대기와 진입 코어 조립 이전(Story 5)을 더한다. 마지막으로 실제 MongoDB 단일노드 replica set 통합 테스트 I1~I7(Story 6)과 fast-check property 테스트(Story 7)로 "stale flush가 커밋 결과를 되돌리지 못하고 금화 합이 보존됨"을 고정하고, blocking 계약 문구를 해소 상태로 고친다(Story 8). 은행 명령·핸들러·프로덕션 조정기 인스턴스는 만들지 않는다(#275).

기준선(develop, 계획 작성 시점):
- `wc -l < packages/server/src/ws/liveWorldWiring.ts` = **797**
- `packages/shared/src/protocol/version.ts`의 `PROTOCOL_VERSION = 40` — 스펙 §3.6·D15는 39로 적었으나 #306 병합으로 40이 됐다. 이 토픽은 와이어를 바꾸지 않으므로 **40을 그대로 둔다**.
- `save/saveEngine.ts` 323줄, `save/asyncWriteQueue.ts` 489줄, `save/dirtyTracker.ts` 208줄, `world/liveCharacterEntry.ts` 355줄, `world/markCharacterDirty.ts` 205줄.
- 통합 테스트 MongoDB: `packages/server/src/repo/mongoTestDb.testutil.ts`의 `createMongoTestDb(dbName)`가 파일당 `MongoMemoryReplSet`(단일노드 replica set)과 `MongoClient`를 세운다(`{ db, client, cleanup }`). `*.integration.test.ts`는 `vitest.config.ts`의 `src/**/*.test.ts` include로 `pnpm --filter server test`에 함께 실행된다. 기존 사용례: `bank/bankTransactionService.integration.test.ts`(`beforeAll` 60_000ms timeout).

모든 Story에 공통으로 적용하는 완료 기준(각 Story의 Completion Criteria에 다시 적는다):
- `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다.
- `wc -l < packages/server/src/ws/liveWorldWiring.ts` 값이 797 이하다(Story 5는 797 미만).
- `grep -n 'PROTOCOL_VERSION = 40' packages/shared/src/protocol/version.ts`가 1줄을 출력하고, `git diff --name-only -- packages/shared/src/protocol` 출력이 비어 있다.

## Spec Reference
> Based on: `docs/topics/bank-write-behind-coordination/spec.md`

## Story List

### [x] Story 1: 저장 계층에 fence 키 checkout 건너뛰기와 큐 seq floor를 더한다
- **Type**: tdd
- **Goal**: `DirtyTracker`가 키별 마지막 checkout seq를 기록하고 fence 키를 건너뛰어 checkout할 수 있게 하며, `AsyncWriteQueue`가 키별 floor 이하 seq 엔트리를 `superseded`로 끝내게 한다(기존 호출 경로 동작은 그대로).
- **Tasks**:
  - [x] T1.1 — Add checkedOutSeq tracking and fence-skipping checkout to DirtyTracker
    - `save/dirtyTracker.ts`: `private readonly checkedOutSeqs = new Map<string, number>()`. `checkout(isFenced?: (key: string) => boolean)` — `isFenced(key)`가 참인 키는 registry에 그대로 남기고(seq 불변) inProgress로 옮기지 않으며 `checkedOutSeqs`도 갱신하지 않는다. 나머지 키는 기존대로 이관하고 `checkedOutSeqs.set(key, entry.seq)`. 인자 없는 호출은 기존 동작과 같다(registry 전체 비움).
    - `checkedOutSeq(collection, id): number | undefined` 조회 메서드 추가.
    - `evictInProgress(collection, id): void` 추가 — inProgress만 지우고 registry는 건드리지 않는다(fence open의 읽기 측 불변식, 스펙 §3.2 "tracker inProgress" 행).
    - 클래스 도크스트링에 "registry 엔트리 seq > checkedOutSeq ≥ 큐 경로 엔트리 seq" 성질(스펙 §3.2 floor 기준)을 적는다.
  - [x] T1.2 — Add per-key seq floor to AsyncWriteQueue superseded judgment
    - `save/asyncWriteQueue.ts`: `private readonly floors = new Map<string, number>()`. `setFloor(collection, id, seq: number | undefined): void` — 그 키의 `keyActivity`가 0이거나 `seq === undefined`면 아무것도 기록하지 않는다. 0보다 크면 `floors.set(key, seq)`(기존 floor가 있으면 큰 값 유지).
    - `isSuperseded`: 기존 `job.seq < acceptedSeq` 판정에 `floor !== undefined && job.seq <= floor`를 OR로 더한다. 같은 자리(대기 진입 전·깨어난 뒤)에서 판정한다.
    - `endActivity`에서 활동이 0이 될 때 `acceptedSeq`와 함께 `floors`도 지운다.
    - `hasActivity(collection, id): boolean`(관측용) 추가.
    - 파일 상단 설계 결정 2-1에 floor 절을 추가하고, `evict` 주석의 "⚠ 세 번째 상태" 단락에 "fence 키는 floor로 닫는다(saveNow 일반 경로는 여전히 열려 있음)"를 덧붙인다.
  - [x] T1.3 — Write unit tests for checkout skip and floor lifecycle
    - `save/dirtyTracker.test.ts`: fence 키는 registry에 남고 seq 불변, 다른 키는 이관; 건너뛴 키는 `checkedOutSeq` 미갱신; 인자 없는 checkout 회귀; `evictInProgress`가 registry를 보존.
    - `save/asyncWriteQueue.test.ts`: capacity 1로 엔트리를 수락 대기에 묶은 뒤 `setFloor` → 대기 해제 시 `superseded`·write 0건; 활동 0일 때 `setFloor`는 floor 미생성(이후 같은 키 엔트리 정상 수락); 활동이 0이 된 뒤 floor 삭제 → 새 엔트리(seq ≤ 옛 floor가 아닌 값) 정상 write; floor보다 큰 seq는 정상 수락; 기존 D17 테스트 전부 통과.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/save/dirtyTracker.test.ts src/save/asyncWriteQueue.test.ts src/save/saveEngine.test.ts src/save/saveScheduler.test.ts` 통과(기존 케이스 회귀 없음 포함)
  - [x] 새 테스트가 "건너뛴 키의 registry 보존·seq 불변", "floor 이하 수락 대기 엔트리 superseded", "활동 0이면 floor 미생성", "활동 0 도달 시 floor 삭제"를 각각 단언한다
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint` 통과
  - [x] `wc -l < packages/server/src/save/asyncWriteQueue.ts` ≤ 800
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
  - [x] `grep -n 'PROTOCOL_VERSION = 40' packages/shared/src/protocol/version.ts` 1줄 출력, `git diff --name-only -- packages/shared/src/protocol` 비어 있음
- **Done**: 750770f1d93fb72390549d34ab3cb01ac440d17a
- **Commit**: `feat(server): 저장 계층에 fence 키 checkout 건너뛰기와 seq floor를 더한다`

### [x] Story 2: SaveEngine에 키 fence API(openFence·whenUnfenced)를 더한다
- **Type**: tdd
- **Goal**: `SaveEngine.openFence(keys)`·`whenUnfenced(collection, id)`·`FenceHandle.release()`를 스펙 §3.2 표대로 구현하고, `saveNow`·`shutdown`이 열린 fence를 기다리게 한다.
- **Tasks**:
  - [x] T2.1 — Create save/keyFence.ts with fence set, waiters, and error classes
    - `export type FenceKey = { readonly collection: string; readonly id: string }`, `export interface FenceHandle { release(): void }`.
    - 오류 클래스: `FenceAlreadyOpenError`(이미 열린 키), `SaveEngineShuttingDownError`(shutdown 시작 뒤). 빈 id·중복 키는 기존 형식의 `Error`.
    - `KeyFence` 클래스: `isFenced(key)`, `register(keys)`(전부 등록), `release(keys)`(동기·멱등, 대기자 깨움), `whenUnfenced(key): Promise<void>`(미펜스면 즉시 resolve), `whenAllReleased(): Promise<void>`.
  - [x] T2.2 — Implement SaveEngine.openFence as a non-async function with sync validation
    - 동기 구간(호출 즉시): (1) 모든 키 검증 — shutdown 시작 뒤 `SaveEngineShuttingDownError`, `assertSaveId`, 같은 호출 안 중복 키, 이미 열린 키 `FenceAlreadyOpenError`. 검증 단계 throw는 어떤 키도 등록하지 않는다. (2) 전 키 등록 → 키별 `queue.setFloor(c, id, tracker.checkedOutSeq(c, id))` → 키별 `queue.evict(c, id)` 호출(pending 삭제는 동기로 일어난다).
    - 비동기 구간: 키별 evict Promise(in-flight 완료 대기)를 모두 await → 키별 `tracker.evictInProgress` → `FenceHandle` resolve. 반환 Promise는 reject하지 않는다.
    - `SaveScheduler`에 넘기는 checkout 소스를 `{ checkout: () => tracker.checkout((key) => fence.isFenced(key)) }` 어댑터로 바꾼다(스케줄러 코드는 바꾸지 않는다).
    - `release()`는 동기·멱등: fence 집합에서 키를 빼고 `whenUnfenced` 대기자를 깨운다. 보류된 registry 엔트리는 다음 flush에 평소대로 나간다.
  - [x] T2.3 — Make saveNow and shutdown wait for open fences
    - `saveNow(collection, id, …)`: `assertSaveId` 뒤 `await this.whenUnfenced(collection, id)`, 그다음 기존 evict-before-write.
    - `shutdown()`: `shuttingDown = true` → `scheduler.stop()` → `await fence.whenAllReleased()` → `scheduler.flush()` → `queue.drain()`.
    - 파일 상단 도크스트링: seam 목록에 `openFence`·`whenUnfenced` 추가, "shutdown 순서"에 fence 대기 단계 추가, "saveNow evict 근거"의 세 번째 상태 단락에 "fence 키는 floor로 닫힘, saveNow 일반 경로는 범위 밖"을 적는다.
  - [x] T2.4 — Write save/saveEngine.fence.test.ts covering spec §3.7 unit cases
    - 기존 `saveEngine.test.ts` 하네스(`FakeClock`, mock 어댑터 spy, 즉시 sleep)를 따른다.
    - 스펙 §3.7 "단위 — saveEngine.fence.test.ts" 7개 항목 전부: fence 중 마킹 → flush write 0건(다른 키 정상) → release 뒤 최신 1건; open 시 pending 취소; in-flight는 지연 어댑터로 write 완료 뒤에만 open resolve; 네 번째 상태(capacity 1 수락 대기) → `superseded`·write 0건; 보류 스냅샷 영속(B1 회귀, floor 있음·없음 둘 다, 옛 엔트리 동반 시 옛 것만 superseded); floor 수명; 동기 실패 형태(shutdown 뒤·이미 열린 키·빈 id·중복 키가 동기 throw, `[A, B]`에서 B만 열려 있으면 A 미등록 — A `whenUnfenced` 즉시 resolve·A 마킹 flush); 이중 open throw, `release()` 멱등, `whenUnfenced` 즉시/해제 후 resolve, `saveNow`가 해제 대기, `shutdown`이 해제 대기 뒤 flush.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/save/` 통과
  - [x] `saveEngine.fence.test.ts`가 스펙 §3.7 단위 항목 7개(마킹 보류, pending 취소·in-flight 대기, 네 번째 상태, 보류 스냅샷 영속 B1, floor 수명, 동기 실패 형태·부분 등록 없음, 멱등·대기·saveNow·shutdown)를 각각 별도 `it`으로 단언한다
  - [x] 동기 실패 케이스가 `expect(() => engine.openFence(...)).toThrow(...)` 형태(거부된 Promise가 아님)로 단언된다
  - [x] `wc -l < packages/server/src/save/saveEngine.ts` ≤ 400 (넘으면 상태를 `save/keyFence.ts`로 더 옮긴다)
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
  - [x] `grep -n 'PROTOCOL_VERSION = 40' packages/shared/src/protocol/version.ts` 1줄 출력, `git diff --name-only -- packages/shared/src/protocol` 비어 있음
- **Done**: 3dcc60344f97ee089816d0dd161afd2a3548b82f
- **Commit**: `feat(server): 저장 엔진에 키 fence와 해제 대기를 더한다`

### [x] Story 3: 은행 트랜잭션의 캐릭터 쪽을 공급 값 `$set`으로 바꾼다
- **Type**: tdd
- **Goal**: `BankTransactionService.deposit/withdraw`가 은행 쪽 CAS는 유지하고 캐릭터 쪽은 호출자 공급 함수의 값으로 `$set {gold}`한다(D5·D10).
- **Tasks**:
  - [x] T3.1 — Add resolveCharacterGold supplier parameter to deposit and withdraw
    - 시그니처: `deposit(characterId, bankAccountId, amount, resolveCharacterGold: () => number)`, `withdraw(…같은 형태)`. 공급 값은 "트랜잭션 뒤 캐릭터 gold 최종값"이다.
    - 순서: 은행 쪽 먼저(입금 `$lte MAX_BANK_GOLD−amt` + `$inc +amt` → 매칭 0이면 `BankCapExceededError`; 출금 `$gte amt` + `$inc −amt` → 매칭 0이면 `InsufficientFundsError`), 그다음 캐릭터 `updateOne({_id}, {$set:{gold: resolveCharacterGold()}}, {session})` — `matchedCount === 0`이면 `DocumentNotFoundError`.
    - 공급 함수는 콜백 실행마다 호출한다(`withTransaction` 재시도 시 다시 읽음). 공급 값이 비음수 정수가 아니면 throw해 abort한다. 공급 함수의 throw는 그대로 abort로 전파한다.
    - 기존 가드(`assertPositiveIntAmount`, `assertDocumentId`)를 export해 Story 4가 재사용한다.
  - [x] T3.2 — Update docstring to describe live-based character side
    - 캐릭터 쪽 `$gte` CAS 문단·"에러 구분의 한계"의 캐릭터 부분을 새 의미로 고친다. "쓰기 경로 조정 계약(#43 — blocking)" 문단은 Story 8에서 해소 상태로 바꾸므로 여기서는 손대지 않는다.
  - [x] T3.3 — Adapt existing unit and integration tests to the new signature
    - `bank/bankTransactionService.test.ts`·`.integration.test.ts`: 새 인자 반영. 추가 케이스 — 캐릭터 gold가 공급 값으로 `$set`됨(DB 값과 무관), 재시도 시 공급 함수가 다시 호출됨(단위: mock 세션의 콜백 2회 실행), 공급 값 음수·비정수 → abort·두 문서 불변, 캐릭터 문서 없음 → `DocumentNotFoundError`·은행 불변.
    - 캐릭터 쪽 `$gte` 거부 케이스는 삭제한다(Story 6의 I4로 옮김).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/bank/bankTransactionService.test.ts src/bank/bankTransactionService.integration.test.ts` 통과
  - [x] `grep -n 'gold: { \$gte: amount }' packages/server/src/bank/bankTransactionService.ts`의 매칭이 출금 은행 쪽 1건뿐이다(캐릭터 쪽 CAS 제거 확인)
  - [x] 통합 테스트가 "캐릭터 gold = 공급 값", "공급 값 위반 시 abort·두 문서 불변", "캐릭터 문서 없음 → DocumentNotFoundError·은행 불변"을 단언한다
  - [x] `grep -rn 'BankTransactionService' packages/server/src --include='*.ts'` 결과에 비테스트 호출처(생성·호출)가 추가되지 않았다(`bankTransactionService.ts` 자체와 테스트 파일만)
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
  - [x] `grep -n 'PROTOCOL_VERSION = 40' packages/shared/src/protocol/version.ts` 1줄 출력, `git diff --name-only -- packages/shared/src/protocol` 비어 있음
- **Done**: 80200c7080230eb37ae7ab7a31a74c7af07a135b
- **Commit**: `feat(server): 은행 트랜잭션의 캐릭터 금화를 공급 값으로 쓴다`

### [x] Story 4: 은행 금화 조정기 BankGoldCoordinator를 만든다
- **Type**: tdd
- **Goal**: `bank/bankGoldCoordinator.ts`의 `deposit/withdraw`가 라이브 판정 → fence 동기 등록 → 예약 → 트랜잭션 → 반영·재마킹 → 해제를 스펙 §3.3·§3.4대로 한 흐름으로 묶는다.
- **Tasks**:
  - [x] T4.1 — Add rebaseCharacterSnapshotGold helper to markCharacterDirty
    - `world/markCharacterDirty.ts`: `createRebaseCharacterSnapshotGold(markDirty: RawMarkDirty, logger)` → `(id: string, pending: unknown, gold: number) => boolean`. `characterPatchSchema.safeParse(pending)`로 검증, 실패면 error 로그 1건 후 `false`(마킹 없음). 성공이면 gold만 바꾼 새 객체로 `markDirty('characters', id, …)` 후 `true`. 입력 스냅샷은 변이하지 않는다.
    - `markCharacterDirty.test.ts`(없으면 신설)에 검증 실패·성공·입력 불변 케이스.
  - [x] T4.2 — Implement BankGoldCoordinator deposit and withdraw flows
    - 의존 주입 인터페이스 `BankGoldCoordinatorDeps`: `liveRegistry`, `fence: { openFence(keys): Promise<FenceHandle> }`, `peekPendingCharacter(id)`, `markCharacterDirty`, `rebaseCharacterSnapshotGold`, `transactions: Pick<BankTransactionService, 'deposit' | 'withdraw'>`.
    - 메서드는 `async`가 아닌 함수다: 첫 await 전 실패(금액·id 가드, 라이브 엔트리 없음, 라이브 gold 부족 `InsufficientFundsError`, `FenceAlreadyOpenError` → `BankOperationInProgressError`, `SaveEngineShuttingDownError` 그대로)는 **동기 throw**, 이후는 Promise로 알린다(D11·D16·D17).
    - 입금: 동기 (a) 라이브 판정 (b) `openFence([{characters,id},{bankAccounts,bid}])` (c) `{...live.character, gold: gold−amt}` register. 이후 `try/finally`: open 대기 → 트랜잭션(공급 함수 = 콜백 시점 기준 문서 gold; 기준 문서 없음이면 throw로 abort) → 커밋이면 기준 문서 재마킹(라이브: `markCharacterDirty`; 보류 스냅샷: 그대로 둠; 없음: 없음) / abort면 `+amt` 환불(라이브: register+mark; 보류: rebase gold+amt; 없음: 없음) → 같은 동기 블록에서 `release()`.
    - 출금: 동기 가드 + `openFence`(라이브 금화 불변). 이후 `try/finally`: open 대기 → 트랜잭션(공급 = 기준 문서 gold + amt) → 커밋이면 `+amt`(라이브: register+mark; 보류: rebase; 없음: 없음) / abort면 재마킹 없이 → 같은 동기 블록에서 `release()`.
    - 기준 문서 선택은 판정·공급·반영 시점마다 `resolveBase(id)`로 다시 한다(객체 참조 보관 금지, 스펙 §3.4 표).
    - `BankOperationInProgressError` 클래스를 이 파일에서 export. 파일 400줄 이하.
  - [x] T4.3 — Write bank/bankGoldCoordinator.test.ts unit tests
    - fake 트랜잭션 서비스(공급 함수 호출 횟수·값 기록, 성공/실패 제어, 콜백 재시도 모사) + 실제 `SaveEngine`(mock 어댑터·FakeClock) + 실제 `createLiveCharacterRegistry`.
    - 스펙 §3.7 "단위 — bankGoldCoordinator.test.ts" 전부: 입금 예약·환불; 출금 커밋 뒤 크레딧; 라이브 부족 거부(트랜잭션 미호출); 동시 작업 동기 거부(`BankOperationInProgressError`); 재시도 시 공급 값 재계산; `openFence` 실패 시 예약 없음(shutdown 뒤·진행 중 → 라이브 불변·마킹 0건, 출금도 동일); 출금 abort 뒤 보류 스냅샷 영속; fence 중 release 4경우(입금 커밋 보류 유지·입금 abort +amt·출금 커밋 +amt·출금 abort 그대로)의 최종 스냅샷.
    - 재마킹과 `release()`가 같은 동기 블록임을 단언: 재마킹 직후 마이크로태스크 없이 `whenUnfenced`가 이미 해제됨(또는 fake fence의 호출 순서 기록).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/bank/bankGoldCoordinator.test.ts src/world/markCharacterDirty.test.ts` 통과
  - [x] 단위 테스트가 스펙 §3.7 조정기 항목(예약·환불, 출금 크레딧, 부족 거부, 동시 거부, 공급 재계산, openFence 실패 시 무변경, 출금 abort 보류 영속, fence 중 release 4경우)을 각각 단언한다
  - [x] 동기 거부 케이스가 `expect(() => coordinator.deposit(...)).toThrow(BankOperationInProgressError)` 형태로 단언된다
  - [x] `wc -l < packages/server/src/bank/bankGoldCoordinator.ts` ≤ 400
  - [x] `grep -rn 'new BankGoldCoordinator\|createBankGoldCoordinator' packages/server/src --include='*.ts'`의 매칭이 테스트 파일에만 있다(프로덕션 인스턴스 없음, D14)
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
  - [x] `grep -n 'PROTOCOL_VERSION = 40' packages/shared/src/protocol/version.ts` 1줄 출력, `git diff --name-only -- packages/shared/src/protocol` 비어 있음
- **Done**: 314b55902edf41e5c927a2a57af2b3b89db9ea96
- **Commit**: `feat(server): 은행 입출금과 write-behind를 묶는 금화 조정기를 더한다`

### [x] Story 5: hydrate가 fence 해제를 기다리고 진입 코어 조립을 옮긴다
- **Type**: tdd
- **Goal**: 재진입 hydrate가 저장소 조회 선형화 지점 전에 `whenUnfenced('characters', id)`를 기다리고, 진입 코어 조립을 `ws/liveEntryWiring.ts`로 옮겨 `liveWorldWiring.ts` 줄 수를 줄인다(G4).
- **Tasks**:
  - [x] T5.1 — Await whenUnfenced in hydrate before the pending peek
    - `world/liveCharacterEntry.ts`: `LiveCharacterEntryDeps`에 필수 필드 `whenUnfenced: (characterId: string) => Promise<void>` 추가(`peekPendingCharacter` 선례대로 연결 누락을 타입으로 막는다).
    - `hydrate`: 레지스트리 조기 반환(grace 재접속은 대기 대상 아님) → `await deps.whenUnfenced(characterId)` → 레지스트리 재확인(그사이 등록됐으면 그 엔트리 반환, D-G 1 유지) → 기존 동기 선형화 구간(`peekPendingCharacter`·`peekPendingObjects`) → `findById`.
    - 파일 상단 도크스트링 "선형화 지점"에 fence 대기 순서를 적는다.
  - [x] T5.2 — Create ws/liveEntryWiring.ts with assembleLiveEntry
    - `assembleLiveEntry(bundle, { resolveRoom, broadcastJoin, broadcastLeave })`가 `peekPendingCharacter` 좁히기(`liveWorldWiring.ts:391-394`)와 `createLiveCharacterEntry` 호출(`:441-456`)을 옮겨 담고, `whenUnfenced: (id) => bundle.whenUnfenced(CHARACTERS_COLLECTION, id)`로 좁힌다. presence 방송기는 `liveWorldWiring.ts`에서 계속 만들고 인자로 넘긴다(단일 인스턴스 규칙 #3 유지).
    - `liveWorldWiring.ts`에는 호출 한 줄과 `LiveWorldWiringBundle.whenUnfenced: (collection: string, id: string) => Promise<void>` 필수 필드만 남긴다. 사용처가 없어진 import를 지운다.
  - [x] T5.3 — Wire saveEngine.whenUnfenced in index.ts and test bundle literals
    - `index.ts`: `whenUnfenced: (collection, id) => saveEngine.whenUnfenced(collection, id)`(`markDirty`·`peekPending` 위임 형태).
    - `LiveWorldWiringBundle`·`LiveCharacterEntryDeps` 리터럴을 가진 모든 테스트·testutil 파일(`grep -rln 'peekPendingObjects:' packages/server/src --include='*.ts'`로 찾은 파일 전부, 계획 시점 33개 중 index.ts·liveWorldWiring.ts·liveCharacterEntry.ts 제외)에 `whenUnfenced: () => Promise.resolve()`를 더한다. 바꾼 줄만 포맷한다(파일 전체 prettier 금지).
  - [x] T5.4 — Write tests for hydrate wait order and liveEntryWiring assembly
    - `world/liveCharacterEntry.test.ts`: fence 대기 중에는 `peekPendingCharacter`·`findById`가 호출되지 않고 해제 뒤에만 호출됨; 레지스트리 엔트리가 있으면 `whenUnfenced`를 부르지 않음; 대기 중 다른 경로로 등록되면 그 엔트리를 반환하고 `findById` 미호출.
    - `ws/liveEntryWiring.test.ts`: `bundle.whenUnfenced`가 `('characters', id)`로 호출됨, `peekPending`이 `'characters'`로 좁혀짐, presence 방송기 참조가 그대로 전달됨.
- **Completion Criteria**:
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` < 797
  - [x] `grep -n 'createLiveCharacterEntry' packages/server/src/ws/liveWorldWiring.ts`가 exit 1·출력 없음(조립이 `liveEntryWiring.ts`로 옮겨짐)
  - [x] `pnpm --filter server exec vitest run src/world/liveCharacterEntry.test.ts src/ws/liveEntryWiring.test.ts src/ws/` 통과
  - [x] 테스트가 "대기 중 peek·findById 미호출, 해제 뒤 호출", "레지스트리 엔트리 시 대기 없음", "대기 중 등록 시 기존 엔트리 반환"을 단언한다
  - [x] `grep -n 'whenUnfenced' packages/server/src/index.ts`가 1줄 이상 출력한다
  - [x] `pnpm --filter server test` 전체 통과, 커버리지 lines·branches·functions·statements ≥ 80%
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `grep -n 'PROTOCOL_VERSION = 40' packages/shared/src/protocol/version.ts` 1줄 출력, `git diff --name-only -- packages/shared/src/protocol` 비어 있음
- **Done**: 6282fb6599bcb22a39a2f57588e7f98e76d33a69
- **Commit**: `feat(server): 재진입 hydrate가 금화 fence 해제를 기다리게 한다`
  ```
  진입 코어 조립을 ws/liveEntryWiring.ts로 옮겨 liveWorldWiring.ts는 줄 수가 줄어든다.
  ```

### [x] Story 6: 실제 MongoDB replica set 통합 테스트 I1~I7을 더한다
- **Type**: tdd
- **Goal**: `bank/bankGoldCoordinator.integration.test.ts`가 실제 저장소·SaveEngine·`BankTransactionService`·진입 코어로 스펙 §3.7 I1~I7을 증명한다.
- **Tasks**:
  - [x] T6.1 — Build integration harness on createMongoTestDb with real SaveEngine
    - `createMongoTestDb('muhan_bank_coord_test')`(`beforeAll` timeout 60_000ms, `afterAll` `cleanup`), `beforeEach`에서 `characters`·`bankAccounts`·`objects` `deleteMany`.
    - 실제 `CharacterRepository`·`BankRepository`·`WorldRepository`·`ObjectRepository`로 `SaveEngine`(FakeClock, 즉시 sleep) 구성. in-flight 지연이 필요한 케이스는 `characterRepo.updateById`를 gate(Deferred)로 감싼 래퍼 저장소를 넘긴다.
    - 조정기는 실제 `BankTransactionService(harness.client, harness.db)`와 `createMarkCharacterDirty(engine.markDirty 위임)`로 조립한다. 시드 문서는 기존 `bankTransactionService.integration.test.ts`의 `makeCharacter`·`makeBank` 형태를 따른다.
  - [x] T6.2 — Write I1–I3 stale-flush and interleaved-mark cases
    - I1: registry에 옛 스냅샷(gold 1000) 대기 중 300 입금 → `shutdown()` → DB 캐릭터 700, 은행 +300.
    - I2: 옛 스냅샷이 in-flight(gate 대기)일 때 입금·출금 각각 → gate 해제 → `shutdown()` → 최종 DB가 커밋 결과.
    - I3: 트랜잭션 서비스 데코레이터가 공급 함수 호출 직전에 health-pulse 형태 마킹(hp 변경 + `markCharacterDirty`)을 끼움 → 최종 DB가 커밋 금화 + 라이브 hp.
  - [x] T6.3 — Write I4–I6 live-gold judgment and crash-sum cases
    - I4: 라이브 0·DB 1000에서 1000 입금 → `InsufficientFundsError` 동기 throw, 은행·DB 캐릭터 불변.
    - I5: 라이브 1000·DB 0에서 1000 입금 → 성공, DB 캐릭터 0·은행 +1000.
    - I6: 커밋 직후·재마킹 flush 전에 엔진을 shutdown 없이 버리고 DB를 읽음 → (캐릭터+은행) 합이 초기 합과 같다(입금·출금 각각).
  - [x] T6.4 — Write I7 release-and-reentry hydrate case
    - 트랜잭션 서비스를 gate로 멈춘 채 fence 중 세션 release(라이브 제거 + 종료 마킹) → `createLiveCharacterEntry`(실제 엔진 `peekPending`·`whenUnfenced` 연결) `hydrate` 시작 → gate 해제 전에는 미해결임을 확인 → 해제 뒤 resolve하고 커밋 금화를 본다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/bank/bankGoldCoordinator.integration.test.ts` 통과
  - [x] 파일에 `I1`~`I7` 7개 케이스가 각각 이름으로 존재한다(`grep -c "it('I[1-7]" packages/server/src/bank/bankGoldCoordinator.integration.test.ts` ≥ 7)
  - [x] I1·I2·I3의 단언이 shutdown 뒤 실제 DB 조회 값(캐릭터·은행)을 비교한다
  - [x] I6가 (캐릭터+은행) 합 보존을 입금·출금 둘 다 단언한다
  - [x] I7이 해제 전 hydrate 미해결과 해제 뒤 커밋 금화를 단언한다
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
  - [x] `grep -n 'PROTOCOL_VERSION = 40' packages/shared/src/protocol/version.ts` 1줄 출력, `git diff --name-only -- packages/shared/src/protocol` 비어 있음
- **Done**: 595b4989ef82b8be17edd676fbb4ea574a182aff
- **Commit**: `test(server): 은행 조정기의 stale flush 봉쇄를 실제 MongoDB로 고정한다`

### [x] Story 7: 은행 조정기 금화 보존 property 테스트를 더한다
- **Type**: tdd
- **Goal**: fast-check 무작위 명령열 뒤 DB 캐릭터 gold = 최종 라이브 gold, DB 합 보존, 은행 gold 범위 불변식을 고정한다.
- **Tasks**:
  - [x] T7.1 — Define command arbitraries for live gold, flush, deposit, withdraw, release
    - `bank/bankGoldCoordinator.property.test.ts`: 명령 종류 — 라이브 금화 변화(±) + 마킹, flush tick(`clock` 진행), 입금, 출금, 실패 유발 금액(잔액 초과·상한 초과), release·재진입(진입 코어 hydrate+place). 수치 범위는 `shared/property/arbitraries.testutil`의 `intInRangeArb`를 재사용한다.
    - 비동기 명령은 겹침 없이 순차 실행하되, 입금·출금 Promise를 기다리는 동안 다른 명령을 끼우는 "겹침" 변형을 1종 포함한다(동시 작업은 동기 거부로 판정).
  - [x] T7.2 — Run property on real replset and assert the three invariants
    - `createMongoTestDb`를 파일당 1회 세우고 run마다 컬렉션 초기화. `fc.assert(fc.asyncProperty(...), { numRuns: 30 })`, 테스트 timeout을 명시(예: 120_000ms).
    - 실행 뒤 `shutdown()` → 불변식: DB 캐릭터 gold = 최종 라이브(또는 release 뒤면 마지막 보류) gold; DB(캐릭터+은행) = 초기 합 + 은행 무관 금화 변화 합; 은행 gold ∈ [0, `MAX_BANK_GOLD`].
    - 비-vacuity: 입금·출금 성공이 run 전체에서 1회 이상 일어났음을 단언한다. 불변식 경계를 일부러 뒤집어 반례·`seed`가 보고되는지 개발 시점에 수동 확인한다(`docs/specs/property-testing.md` 규약).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/bank/bankGoldCoordinator.property.test.ts` 통과
  - [x] 테스트가 세 불변식(DB 캐릭터 = 최종 라이브, 합 보존, 은행 범위)과 성공 거래 1회 이상(비-vacuity)을 단언한다
  - [x] `grep -n 'numRuns' packages/server/src/bank/bankGoldCoordinator.property.test.ts`가 1줄 이상 출력한다
  - [x] `pnpm --filter server test` 전체 통과, 커버리지 ≥ 80%
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
  - [x] `grep -n 'PROTOCOL_VERSION = 40' packages/shared/src/protocol/version.ts` 1줄 출력, `git diff --name-only -- packages/shared/src/protocol` 비어 있음
- **Done**: 842cc29dde1344954ca022d8fc352ef5271e0e64
- **Commit**: `test(server): 은행 조정기 금화 보존을 property 테스트로 고정한다`

### [ ] Story 8: #43 blocking 계약을 해소 상태로 고친다
- **Type**: config
- **Goal**: `save-policy.md`의 #43 blocking 계약과 `bankTransactionService.ts` 도크스트링의 blocking 문단을 조정기 경로 기준의 해소 상태로 바꾼다(주석·문서만, 실행 코드 불변).
- **Tasks**:
  - [ ] T8.1 — Rewrite save-policy.md blocking contract as resolved
    - `docs/specs/save-policy.md:273-276`: blocking 문구를 "은행 명령은 `BankGoldCoordinator`를 통해서만 트랜잭션을 호출한다"는 연결 계약으로 바꾸고, 키 fence(checkout 건너뛰기·floor)·라이브 기준 캐릭터 금화·해제 직전 재마킹·재진입 대기를 요약한다. `bankAccounts`는 이 트랜잭션이 유일한 writer라는 계약(D12)을 적는다. 43번째 줄 표에 `bank/bankGoldCoordinator.ts`·`save/keyFence.ts` 행을 더한다.
  - [ ] T8.2 — Replace bankTransactionService blocking paragraph with coordinator contract
    - `bank/bankTransactionService.ts` 도크스트링의 "쓰기 경로 조정 계약(이슈 #43 — blocking)"~"해소 방향" 문단을 "직접 호출 금지, `BankGoldCoordinator` 경유" 계약으로 바꾼다. 실행 코드는 바꾸지 않는다.
- **Completion Criteria**:
  - [ ] `grep -n 'blocking' packages/server/src/bank/bankTransactionService.ts`가 exit 1·출력 없음
  - [ ] `grep -n 'BankGoldCoordinator' docs/specs/save-policy.md packages/server/src/bank/bankTransactionService.ts`가 두 파일 모두에서 1줄 이상 출력한다
  - [ ] `git diff -U0 -- packages/server/src/bank/bankTransactionService.ts`의 바뀐 줄이 모두 주석 줄(`*` 또는 `//`로 시작)이다
  - [ ] `pnpm --filter server type-check`와 `pnpm --filter server lint` 통과
  - [ ] `git diff --name-only -- legacy/muhan packages/port data/world` 출력이 비어 있다
  - [ ] `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
  - [ ] `grep -n 'PROTOCOL_VERSION = 40' packages/shared/src/protocol/version.ts` 1줄 출력, `git diff --name-only -- packages/shared/src/protocol` 비어 있음
- **Commit**: `docs(specs): 은행 트랜잭션 blocking 계약을 조정기 경유 계약으로 바꾼다`
