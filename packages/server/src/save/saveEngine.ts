/**
 * 세이브 정책 엔진의 조립 컴포넌트 — DirtyTracker·AsyncWriteQueue·SaveScheduler를 하나의
 * 응집 객체로 묶고, 즉시 저장(saveNow)·키 fence(openFence)·graceful shutdown seam을 노출한다.
 *
 * 조립 구조:
 *   DirtyTracker(변경 레지스트리) ─checkout─▶ SaveScheduler(주기 flush) ─enqueue─▶ AsyncWriteQueue
 *   ─dispatch─▶ collection별 repo 어댑터(characters·bankAccounts→updateById, roomStates→upsert,
 *   objects→툼스톤이면 deleteIfExists, 문서면 upsert).
 *   clock·interval은 선택 주입(테스트 FakeClock, 기본 120초). AsyncWriteQueue에는 **실 logger를
 *   주입**한다(NOOP 아님) — 미주입 시 permanent·재시도소진 실패가 무흔적 폐기되므로 데이터
 *   무결성상 필수다.
 *
 * write 시도 순서 계약(호출처가 의존해도 되는 보장):
 *   같은 flush 안에서는 **markDirty 호출 순서가 곧 write 시도 순서**다. 근거는 두 층이다 —
 *   (1) DirtyTracker가 `Map`이라 `collection:id` 키의 삽입 순서를 보존한 채 checkout하고,
 *   (2) AsyncWriteQueue가 단일 워커·FIFO라 pending을 하나씩 순차로 write한다.
 *   따라서 서로 다른 컬렉션에 걸친 두 write의 상대 순서를 호출처가 정할 수 있다. 예: 주문 학습
 *   (`characters`)을 먼저, 비법서 툼스톤(`objects`)을 나중에 마킹하면 시도 순서도 그렇게 된다.
 *   **보장 범위**: 이것은 시도 순서일 뿐 원자성이 아니다. 앞 write가 성공하고 뒤 write가 재시도
 *   소진이나 종료 시한 뒤의 포기로 폐기되면 한쪽만 영속된다. 컬렉션 간 트랜잭션은 이 계층이 제공하지
 *   않으므로, 호출처는 손실 방향이 덜 해로운 쪽을 뒤에 두는 방식으로 순서를 정한다.
 *   **적용 조건**: 이 보장은 두 키가 **모두 해당 flush에서 처음 마킹될 때**만 성립한다. 코얼레싱은
 *   같은 키 재-mark 시 값만 갱신하고 **최초 삽입 위치**를 유지하므로(Map 시맨틱), 한쪽 키가 이전
 *   flush부터 pending이면 나중에 마킹된 키가 뒤로 간다. 큐 capacity 포화로 `enqueue`가 블록되는
 *   경우도 같은 이유로 상대 순서가 어긋날 수 있다.
 *   **꼬리 이동 마킹(`markDirtyRelocating`)**: 같은 키가 tracker registry에 대기 중이면 그 키를 꼬리로
 *   옮겨 호출 시점 순서로 다시 마킹한다. 줍기로 먼저 마킹된 비법서 upsert가 있어도 학습의 툼스톤이
 *   캐릭터 write 뒤에 시도되게 하는 용도다. 범위는 tracker 단계뿐이다 — 이미 checkout돼 큐에 있는
 *   엔트리(큐 대기·수락 대기·진행 중)의 자리는 옮기지 못하며, 그 경우 키 간 순서는 보장 밖이다.
 *   같은 키의 최종 상태는 큐의 seq 판정으로 항상 마지막 마킹이다(D17).
 *
 * saveNow evict 근거(핵심 correctness — write-loss 봉쇄):
 *   `markDirty(K, snap_old)` 후 `saveNow(K, snap_new)`가 즉시 최신값을 쓰면, stale snap_old가
 *   두 경로로 최신 저장을 덮어쓸 수 있다(write-loss). saveNow는 write 직전에 **두 계층을 모두
 *   evict**해 둘 다 봉쇄한다(evict-before-write):
 *     (A) tracker: 아직 flush되지 않은 snap_old를 tracker.evict로 제거한다 — 이후 주기 flush의
 *         checkout()이 그 키를 못 꺼내므로 재-dispatch되지 않는다.
 *     (B) queue: 이미 flush돼 큐에 있는 snap_old를 queue.evict로 제거한다 — pending이면 취소하고,
 *         워커가 in-flight로 가져간 상태면 그 write 완료를 await한 뒤 진행한다. tracker-evict만으로는
 *         (B) 경로(flush 후 in-flight)가 남아 stale 덮어쓰기가 가능하다 — 두 evict가 함께라야
 *         구조적으로 봉쇄된다.
 *   ⚠ 봉쇄는 (A)(B) **두 상태에 한해** 성립한다. checkout됐지만 backpressure로 enqueue가 아직
 *   수락되지 않은 세 번째 상태는 어느 evict도 보지 못한다(AsyncWriteQueue.evict 주석 참조).
 *   saveNow는 현재 프로덕션 호출자가 0건이라 발현 경로가 없고, 첫 호출자가 붙는 토픽에서
 *   구조적으로 닫아야 한다. fence 키는 이 상태를 floor로 닫는다 — openFence가 그 시점
 *   checkedOutSeq를 큐 floor로 세워 수락 대기 옛 엔트리를 superseded로 끝낸다(keyFence.ts·
 *   AsyncWriteQueue.setFloor). saveNow 일반 경로의 같은 틈은 이 토픽 범위 밖이다.
 *   evict-before-write 순서를 택한 이유: write를 await하는 동안 도착한 더 새로운
 *   markDirty(K, snap_newer)는 evict 이후라 tracker에 그대로 남아 다음 flush로 영속화된다.
 *   write-후-evict 순서였다면 post-await evict가 그 snap_newer를 지워 유실시킨다(logic bug).
 *   write 실패 시에는 재-markDirty 없이 rethrow한다(fail-loud). 재-mark하면 snap_newer를 snap_new로
 *   덮어쓸 위험이 있고, repo 계층(DocumentNotFoundError)과 일관되게 호출자가 실패를 인지해
 *   대응하도록 둔다.
 *
 * shutdown 순서:
 *   (0) shuttingDown 표시 — 이후 openFence는 SaveEngineShuttingDownError로 동기 throw한다.
 *   (1) scheduler.stop() — 이후 주기 tick이 flush를 트리거하지 않는다.
 *   (1.5) 열린 fence가 모두 해제되기를 5초까지만 기다린다 — 보류된 registry 엔트리와 조정기의
 *       재마킹이 다음 단계 flush에 실린다. 5초가 지나면 열린 키를 로그에 남기고 이어 간다. 그 뒤의
 *       flush도 fence가 열린 키는 쓰지 않는다 — 입금은 트랜잭션 전에 라이브 금화를 먼저 줄이므로,
 *       결과를 모르는 채 캐릭터 문서를 쓰면 은행과 캐릭터의 금화가 어긋날 수 있다.
 *   (1.7) 큐에 포기 시한(30초)을 건다 — 시한이 지난 뒤의 시도가 DB에 닿지 못하면 큐가 남은 저장을
 *       로그에 남기고 버린다. 쉬던 중이었으면 한 번 더 시도해 보고 정한다. 시한이 지난 뒤의 쓰기가
 *       10초 동안 답하지 않아도 그것과 남은 저장을 로그에 남기고 버린다. (2)의 flush가 capacity를
 *       넘는 엔트리의 수락을 기다리므로 flush보다 먼저 건다. fence를 기다리는 시간은 시한에 들지 않는다.
 *   (2) scheduler.flush() 직접 호출 — re-entrancy flushing 플래그를 우회하는 계약(SaveScheduler
 *       doc)에 의도적으로 의존해, 진행 중이던 tick flush와 무관하게 잔여 dirty를 즉시 큐로 넘긴다.
 *   (3) queue.drain() — 수락 대기·pending·in-flight write 완료를 대기해 종료 전 유실을 봉쇄한다.
 *       진행 중이던 tick flush가 backpressure로 아직 수락받지 못한 엔트리도 drain이 소진한다.
 *   쓰기가 저마다 10초 안에 끝나는 동안은 시한이 지나도 버리지 않고 끝까지 쓴다 — 큐는 capacity로
 *   bounded돼 무한 성장이 없고, 부분 유실보다 완주를 우선한다.
 *
 * Non-goal:
 *   메커니즘만 전달한다 — 게임플레이 호출처(레벨업·거래·로그아웃에서의 markDirty/saveNow)는
 *   여기에 추가하지 않는다. SaveEngine seam(markDirty·markDirtyRelocating·peekPending·
 *   peekPendingObjects·waitingCount·saveNow·openFence·whenUnfenced·start·shutdown)만 노출한다.
 */

import {
  objectTombstoneSchema,
  type Character,
  type BankAccount,
  type OwnedObject,
  type RoomState,
} from 'shared'
import type { CharacterRepository } from '../repo/characterRepository.js'
import type { BankRepository } from '../repo/bankRepository.js'
import type { WorldRepository } from '../repo/worldRepository.js'
import type { ObjectRepository } from '../repo/objectRepository.js'
import { DirtyTracker, dirtyKey, type DirtyEntry } from './dirtyTracker.js'
import {
  AsyncWriteQueue,
  type AsyncWriteQueueOptions,
  type DispatchMap,
  type WriteOutcome,
} from './asyncWriteQueue.js'
import { realStartTimer, type StartTimer } from './dbOutage.js'
import { SaveScheduler, type SchedulerClock } from './saveScheduler.js'
import {
  KeyFence,
  SaveEngineShuttingDownError,
  type FenceHandle,
  type FenceKey,
} from './keyFence.js'
import { OBJECTS_COLLECTION } from './markObjectDeleted.js'
import type { SaveLogger } from './logger.js'

/**
 * 서버를 끌 때 닿지 않는 DB를 기다리는 시한(ms). `compose.prod.yml`의 `stop_grace_period`(60초)보다
 * 짧아야 한다 — 강제 종료가 먼저 오면 무엇을 버렸는지 로그에 남지 않는다. DB가 내내 답하지 않을 때
 * 상한들의 합은 55초다: 소켓 닫기 2초, 진행 중인 명령 5초, fence 5초, 이 시한 30초, 쓰기 하나 10초,
 * DB 닫기 3초. 어느 것을 바꾸든 합이 60초 안에 드는지 함께 본다.
 */
const GIVE_UP_DEADLINE_MS = 30_000

/** 서버를 끌 때 열린 fence의 해제를 기다리는 상한(ms). 포기 시한 앞에 더해지며 같은 60초 안에 든다. */
const FENCE_WAIT_MS = 5_000

/**
 * id가 비어 있지 않은 문자열인지 검증한다 — repo 어댑터가 id를 Mongo `_id` 필터에 그대로 싣기
 * 때문에, 객체가 유입되면 연산자 주입(`{$ne:...}` 등)으로 임의 문서를 대상 삼을 수 있다. money·세이브
 * 경로 진입점에서 형태를 강제해 호출자 검증에 의존하지 않는다(defense-in-depth, coding-style.md).
 */
function assertSaveId(id: string): void {
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error(`saveNow id는 비어 있지 않은 문자열이어야 합니다: ${String(id)}`)
  }
}

/**
 * patch 스냅샷에서 불변 필드 `_id`를 제거한다. characters·bankAccounts 어댑터는 스냅샷을
 * updateById(patch)로 넘기는데, 호출자가 전체 문서 스냅샷(라이브 객체 그대로)을 markDirty/saveNow에
 * 넘기면 `_id`가 `$set`에 실려 Mongo immutable-`_id` 에러가 난다(재시도 소진 폐기 또는 saveNow throw).
 * 전체·부분 스냅샷 계약의 비대칭(roomStates는 전체, patch 컬렉션은 부분)을 어댑터 경계에서 흡수한다.
 * 객체가 아니거나 `_id`가 없으면 그대로 반환한다(repo Zod 경계가 나머지 검증을 담당).
 */
function stripImmutableId(snapshot: unknown): unknown {
  if (typeof snapshot !== 'object' || snapshot === null || !('_id' in snapshot)) {
    return snapshot
  }
  const { _id: _immutable, ...rest } = snapshot as Record<string, unknown>
  return rest
}

/** SaveEngine 생성 옵션 — 테스트 주입 seam(clock·interval·queue). */
export interface SaveEngineOptions {
  /** 주기 flush 간격 ms(기본 DEFAULT_INTERVAL_MS=120초). */
  readonly intervalMs?: number
  /** tick seam(기본 전역 setInterval/clearInterval). 테스트는 FakeClock을 주입한다. */
  readonly clock?: SchedulerClock
  /**
   * AsyncWriteQueue 옵션(capacity·재시도·backoff sleep seam). `startTimer`는 엔진의 fence 대기 상한에도
   * 쓴다.
   *
   * `onSettled`는 제외한다 — 엔진이 그 seam으로 DirtyTracker 반납을 연결하므로 호출자 값이
   * 들어오면 반납이 실행되지 않아 스냅샷이 inProgress에 영구 잔류한다. 그 고장은 예외도 로그도
   * 남기지 않으니, 넘길 수 있게 두고 무시하는 대신 타입으로 막는다.
   */
  readonly queueOptions?: Omit<AsyncWriteQueueOptions, 'onSettled'>
}

export class SaveEngine {
  private readonly tracker: DirtyTracker
  private readonly queue: AsyncWriteQueue
  private readonly scheduler: SaveScheduler
  private readonly dispatch: DispatchMap
  private readonly logger: SaveLogger
  private readonly fence = new KeyFence()
  /** fence 대기 상한의 타이머 — 큐와 같은 seam을 쓴다. */
  private readonly startTimer: StartTimer
  /** shutdown 시작 여부 — 이후 openFence는 동기 throw한다. */
  private shuttingDown = false

  constructor(
    characterRepo: CharacterRepository,
    bankRepo: BankRepository,
    worldRepo: WorldRepository,
    objectRepo: ObjectRepository,
    logger: SaveLogger,
    options: SaveEngineOptions = {},
  ) {
    this.logger = logger
    this.startTimer = options.queueOptions?.startTimer ?? realStartTimer
    // collection별 write 어댑터 — 즉시(saveNow)·주기(queue) 경로가 공유하는 단일 dispatch 맵.
    // roomStates는 upsert가 snapshot.roomId로 키를 결정하므로 id 인자를 무시한다.
    //
    // 호출자 계약(roomStates): dispatch write는 id를 무시하지만, DirtyTracker/evict/coalescing은
    // 여전히 `collection:id` 키로 동작한다. 따라서 roomStates 호출자는 반드시 id를 roomId에서
    // 파생한 값(`String(roomId)`)으로 넘겨야 evict·coalescing 키가 upsert가 쓰는 roomId와 정렬된다.
    // id가 어긋나면 markDirty 코얼레싱과 saveNow evict가 잘못된 키를 대상으로 삼는다.
    // characters·bankAccounts는 patch로 갱신하므로 불변 `_id`를 벗겨 전체 문서 스냅샷도 안전하게
    // 수용한다. roomStates는 upsert가 전체 RoomState를 요구하므로 벗기지 않는다.
    //
    // objects 라우트: 갱신과 삭제가 한 키(`objects:<id>`)를 공유하고 스냅샷 형태로 분기한다 —
    // 툼스톤 `{_id, deleted:true}`면 멱등 삭제(`deleteIfExists`, 문서가 없어도 성공), 아니면 완전한
    // 문서 upsert(replaceOne, upsert)다. 같은 키라 같은 id의 갱신·삭제는 tracker에서 코얼레싱되고,
    // 큐는 seq로 낡은 엔트리를 버리므로 최종 영속 상태는 마지막 마킹이다. 미영속 아이템(줍고 flush 전에
    // 소비)의 삭제도 오류 없이 끝나야 하므로 IRepository의 `deleteById`(0건이면 throw) 대신
    // `deleteIfExists`를 쓴다. 문서 검증은 저장소 upsert의 v2 경계가 담당한다.
    this.dispatch = {
      characters: (id, snapshot) =>
        characterRepo.updateById(id, stripImmutableId(snapshot) as Partial<Omit<Character, '_id'>>),
      bankAccounts: (id, snapshot) =>
        bankRepo.updateById(id, stripImmutableId(snapshot) as Partial<Omit<BankAccount, '_id'>>),
      roomStates: (_id, snapshot) => worldRepo.upsert(snapshot as RoomState),
      // 계산 키를 쓰는 이유는 컴파일 안전이 아니라(DispatchMap이 Record<string, …>라 상수를 써도
      // 오타는 안 잡힌다) **seam과 맵이 같은 리터럴을 공유**하게 하기 위해서다.
      [OBJECTS_COLLECTION]: (id: string, snapshot: unknown) =>
        objectTombstoneSchema.safeParse(snapshot).success
          ? objectRepo.deleteIfExists(id)
          : objectRepo.upsert(snapshot as OwnedObject),
    }
    this.tracker = new DirtyTracker()
    // 실 logger 주입(NOOP 아님) — 무흔적 폐기 방지.
    // onSettled 연결은 스프레드 **뒤**에 둔다. 호출자 값이 덮어쓰는 경로는 queueOptions의
    // Omit이 이미 타입으로 막았고, 이 순서는 그 방어의 이중화다.
    this.queue = new AsyncWriteQueue(this.dispatch, logger, {
      ...options.queueOptions,
      onSettled: (entry, outcome) => {
        this.settle(entry, outcome)
      },
    })
    // checkout 소스 어댑터 — fence 키를 건너뛰어 registry에 보류한다(스케줄러 코드는 그대로).
    const tracker = this.tracker
    const checkoutSource = {
      checkout: () => tracker.checkout((key) => this.fence.isFenced(key)),
      get size() {
        return tracker.size
      },
    }
    this.scheduler = new SaveScheduler(checkoutSource, this.queue, {
      intervalMs: options.intervalMs,
      clock: options.clock,
      logger,
    })
  }

  /**
   * collection·id 엔티티를 dirty로 기록한다(주기 flush 대상). 게임플레이 호출처는 이 seam을
   * 쓰지만, SaveEngine 자체는 호출처를 추가하지 않는다(Non-goal).
   */
  markDirty(collection: string, id: string, snapshot: unknown): void {
    this.tracker.markDirty(collection, id, snapshot)
  }

  /**
   * markDirty와 같되 같은 키가 tracker registry에 대기 중이면 꼬리로 옮긴다(파일 상단 "꼬리 이동
   * 마킹" 참조). objects 툼스톤 seam(`markObjectDeleted`)이 이 경로를 쓴다.
   */
  markDirtyRelocating(collection: string, id: string, snapshot: unknown): void {
    this.tracker.markDirtyRelocating(collection, id, snapshot)
  }

  /**
   * 해당 키의 미영속 스냅샷을 비파괴적으로 조회한다(재접속 hydrate의 단일 입구).
   *
   * `undefined`는 "그 키의 미영속 스냅샷이 없음"을 뜻한다 — 수명 계약상 저장소 문서가 최신이라는
   * 의미이므로, 조회자는 DB에서 읽은 값을 그대로 쓰면 된다. 미착수(registry)든 write 진행 중
   * (inProgress)이든 같은 값이 나오며, 판정은 tracker.peek 한 곳이 담당한다.
   *
   * 반환값은 **patch 컬렉션(characters·bankAccounts)에 한해** flush가 `$set`할 값과 문자 그대로
   * 같다 — 그 두 라우트만 영속 경로에서 같은 `stripImmutableId`를 거치기 때문이다. 두 경로가 각자
   * 정규화하면 hydrate가 덮어쓴 문서와 실제 저장될 문서가 갈라지는데, 그 불일치는 예외도 로그도
   * 남기지 않는다. 나머지 두 라우트는 이 등식이 성립하지 않으니 그대로 소비하지 마라 —
   * `roomStates`는 어댑터가 스냅샷을 벗기지 않고 통째로 upsert하고, `objects`는 `_id`를 포함한
   * 문서·툼스톤을 쓴다. objects 미영속 스냅샷은 `peekPendingObjects`로 읽는다.
   *
   * 반환값은 tracker가 보관한 **라이브 참조일 수 있다**(`_id`가 없는 스냅샷은 그대로 돌려준다).
   * mutate하지 마라 — 앞으로 영속될 스냅샷이 오염된다. DirtyTracker의 "참조 그대로 보관하고
   * 복제하지 않는다" 계약과 짝을 이룬다.
   *
   * 반환 타입은 `unknown`이다. save 계층은 collection 무지(agnostic)이고, 소비자가 어차피 자기
   * 스키마로 런타임 검증하므로 검증되지 않은 컴파일 타임 단언을 여기 얹지 않는다.
   */
  peekPending(collection: string, id: string): unknown {
    const entry = this.tracker.peek(collection, id)
    return entry === undefined ? undefined : stripImmutableId(entry.snapshot)
  }

  /**
   * objects 라우트의 미영속 스냅샷을 **id당 1건씩** 비파괴적으로 조회한다(재적재 겹치기 입구).
   *
   * 우선순위는 단건 `peekPending`과 같다 — registry(checkout 뒤 재마킹된 최신)가 inProgress(큐 대기·
   * 진행 중)보다 우선한다. 원소는 `_id`를 포함한 문서(`OwnedObject`, upsert 대기) 또는 툼스톤(삭제
   * 대기)이다. 순서는 계약이 아니다.
   *
   * 반환은 **검증 전 원시 스냅샷**(`unknown`)이며 tracker가 보관한 라이브 참조다 — mutate하지 마라.
   * 여기서 검증·throw하지 않는 이유: 원시 markDirty로 손상 스냅샷 한 건이 objects 키에 들어오면 이
   * 조회 전체가 던져 그 캐릭터의 재진입(hydrate)이 막힌다. 검증은 `peekPending`과 같이 소비 지점이
   * 한다. 접속과 은행이 함께 쓰는 `overlayPendingHoldings`가 자기 스키마로 검증해 실패 건만 건너뛰고,
   * 부른 쪽이 그 건을 error 로그로 남긴다.
   */
  peekPendingObjects(): ReadonlyArray<unknown> {
    return this.tracker.peekCollection(OBJECTS_COLLECTION).map((entry) => entry.snapshot)
  }

  /**
   * 기다리는 저장의 수 — 큐에 든 것과 큐의 자리를 기다리는 것을 더한다. 조회 전용이며 서버 상태 기록이
   * 읽는다. 둘은 세지 않는다: 다음 주기 저장을 기다리는 변경(tracker), 지금 쓰고 있는 하나(in-flight).
   */
  get waitingCount(): number {
    return this.queue.pendingSize + this.queue.awaitingAcceptanceCount
  }

  /**
   * 큐의 job 종결 통지를 tracker 반납으로 옮긴다.
   *
   * `acked`(write 성공)와 `discarded`(permanent 실패·재시도 소진·어댑터 미발견·DB에 닿지 못한 시도
   * 중의 evict·종료 시한 뒤의 포기) 모두 스냅샷의 소유권을 놓는다는 점에서 같다 — 전자는 저장소가
   * 최신이 됐고, 후자는 그 스냅샷이 복구 없이 버려졌다. 어느 쪽도 tracker에 남겨두면 hydrate가
   * 실재하지 않는 "미영속 진행도"를 보게 된다.
   * `superseded`(같은 키의 더 최신 엔트리가 먼저 수락됐거나 fence의 floor에 걸려 종결)도 discard로
   * 반납한다 — 최신 엔트리가 있으면 그 시점 inProgress의 참조가 다르므로 no-op이 되고, 최신
   * 엔트리의 소유권은 자기 write 종결까지 유지된다.
   * 반납 조건(참조 동일성)은 DirtyTracker.release가 담당하므로 여기서는 분기만 한다.
   */
  private settle(entry: DirtyEntry, outcome: WriteOutcome): void {
    switch (outcome) {
      case 'acked':
        this.tracker.ack(entry)
        return
      case 'discarded':
      case 'superseded':
        this.tracker.discard(entry)
        return
    }
  }

  /**
   * 키들에 fence를 연다(스펙 §3.2). `async`가 아니다 — 검증 실패는 **동기 throw**하고(부분 등록 없음),
   * 성공하면 키가 이미 등록된 상태로 비동기 구간의 Promise를 돌려준다. 그 Promise는 reject하지 않는다.
   *
   * 동기 구간: shutdown 뒤(`SaveEngineShuttingDownError`)·빈 id·중복 키·이미 열린 키
   * (`FenceAlreadyOpenError`) 검증 → 전 키 등록 → 키별 floor(그 시점 checkedOutSeq, 큐 활동 > 0일
   * 때만) → 키별 queue.evict 호출(pending 취소는 여기서 동기로 일어난다). floor를 evict보다 먼저
   * 세워야 한다 — evict가 활동을 0으로 만들면 floor가 생기지 않는다.
   * 비동기 구간: in-flight write 완료 대기 → tracker inProgress 제거(registry 보류분은 남긴다).
   */
  openFence(keys: readonly FenceKey[]): Promise<FenceHandle> {
    if (this.shuttingDown) throw new SaveEngineShuttingDownError()
    for (const key of keys) assertSaveId(key.id)
    this.fence.assertOpenable(keys)
    const handle = this.fence.register(keys)
    for (const { collection, id } of keys) {
      this.queue.setFloor(collection, id, this.tracker.checkedOutSeq(collection, id))
    }
    const evictions = keys.map(({ collection, id }) => this.queue.evict(collection, id))
    return Promise.all(evictions).then(() => {
      for (const { collection, id } of keys) this.tracker.evictInProgress(collection, id)
      return handle
    })
  }

  /** 키의 fence가 해제될 때 resolve한다. 열려 있지 않으면 즉시 resolve한다. */
  whenUnfenced(collection: string, id: string): Promise<void> {
    return this.fence.whenUnfenced({ collection, id })
  }

  /** 주기 flush 스케줄러를 시작한다. */
  start(): void {
    this.scheduler.start()
  }

  /**
   * 주기 버퍼를 우회해 즉시 repo write하고 await한다(fire-and-forget 금지 — 반환 시점에 문서가
   * 실제 갱신돼 있다). 그 키에 fence가 열려 있으면 해제를 먼저 기다린다. write 직전에 pending을
   * evict해 이후 주기 flush의 stale 덮어쓰기를 봉쇄한다(파일 상단 "saveNow evict 근거" 참조).
   * write 실패는 rethrow한다(fail-loud).
   *
   * reason은 관측용 파라미터다 — 알 수 없는 collection·실패 로깅 컨텍스트로만 최소 사용한다.
   */
  async saveNow(collection: string, id: string, snapshot: unknown, reason: string): Promise<void> {
    assertSaveId(id)
    // fence가 없으면 await하지 않는다 — 기존 경로의 마이크로태스크 순서를 바꾸지 않기 위해서다.
    // 깨어난 뒤 재개까지의 틈에 같은 키 fence가 다시 열릴 수 있으므로 while로 재확인한다.
    while (this.fence.isFenced(dirtyKey(collection, id))) await this.whenUnfenced(collection, id)
    // hasOwn 가드 — collection이 '__proto__' 등 prototype 키일 때 Object.prototype 멤버가 어댑터로
    // 오인돼 undefined 가드를 우회하는 것을 막는다(security.md 동적 키 접근).
    const adapter = Object.hasOwn(this.dispatch, collection) ? this.dispatch[collection] : undefined
    if (adapter === undefined) {
      this.logger.error({ collection, id, reason }, 'saveNow: 알 수 없는 collection — 폐기한다')
      return
    }
    // evict-before-write — stale 항목을 두 계층에서 제거한다(write-loss 구조적 봉쇄).
    // (A) tracker: 아직 flush 안 된 stale mark 제거. (B) queue: 이미 flush된 stale write를 취소하고
    // in-flight면 완료를 await한다(파일 상단 "saveNow evict 근거" 참조).
    this.tracker.evict(collection, id)
    await this.queue.evict(collection, id)
    try {
      await adapter(id, snapshot)
    } catch (error) {
      // 실패는 rethrow하되(fail-loud), 관측용 reason을 담아 기록한다 — 즉시 저장(로그아웃·거래
      // 등 중요 경로)의 유실을 호출자와 로그 양쪽에서 인지할 수 있게 한다.
      this.logger.error({ collection, id, reason, err: error }, 'saveNow: 즉시 저장 실패')
      throw error
    }
  }

  /**
   * graceful 종료 — scheduler 정지 → fence 해제 대기(5초까지) → 포기 시한 → 잔여 dirty 강제 flush →
   * queue drain 순으로 진행해 종료 전 pending write 유실을 막는다. 시한이 지난 뒤의 시도가 DB에 닿지
   * 못하거나 답을 받지 못하면 남은 저장을 버리고 끝난다(파일 상단 "shutdown 순서" 참조).
   */
  async shutdown(): Promise<void> {
    this.shuttingDown = true
    this.scheduler.stop()
    // 열린 fence의 해제를 기다린 뒤 flush한다 — 보류 엔트리와 조정기 재마킹이 최종 flush에 실린다.
    // fence가 없으면 await하지 않아 기존 flush 시점(동기 진입)을 유지한다.
    if (this.fence.openCount > 0) await this.waitForFences()
    // flush보다 먼저 건다 — flush는 capacity를 넘는 엔트리의 수락을 기다리므로, DB에 닿지 못하면 시한
    // 없이는 끝나지 않는다.
    this.queue.startGiveUpDeadline(GIVE_UP_DEADLINE_MS)
    // 직접 flush()는 flushing 플래그를 우회한다(SaveScheduler 계약) — 진행 중 tick flush와
    // 무관하게 잔여 dirty를 즉시 큐로 넘긴다.
    await this.scheduler.flush()
    // 쓰기가 저마다 상한 안에 끝나는 동안은 끝까지 쓴다 — 부분 유실보다 완주를 우선한다. 끝나면
    // 시한도 지워진다.
    await this.queue.drain()
  }

  /** 열린 fence가 모두 해제되거나 상한이 지날 때까지 기다린다. 상한이 지나면 열린 키를 로그에 남긴다. */
  private waitForFences(): Promise<void> {
    return new Promise((resolve) => {
      const cancelTimer = this.startTimer(FENCE_WAIT_MS, () => {
        this.logOpenFences()
        resolve()
      })
      void this.fence.whenAllReleased().then(() => {
        cancelTimer()
        resolve()
      })
    })
  }

  /** 열린 키마다 error 한 줄을 남긴다. 게임 내용(스냅샷)은 담지 않는다. */
  private logOpenFences(): void {
    for (const { collection, id } of this.fence.openKeys) {
      try {
        this.logger.error(
          { collection, id },
          '은행 작업이 끝나지 않아 이 키의 저장하지 않은 변경을 쓰지 않는다',
        )
      } catch {
        // 타이머 콜백에서 던지면 프로세스가 죽는다. 남은 키의 로그와 종료는 이어져야 한다.
      }
    }
  }
}
