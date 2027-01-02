/**
 * 비동기 write-behind 큐 — 게임 틱과 영속화 write를 분리한다.
 *
 * 게임 루프(1Hz)가 DirtyTracker에서 뽑은 DirtyEntry를 enqueue하면, 이 큐가 백그라운드
 * 워커로 collection별 어댑터를 통해 Mongo에 drain한다. 틱 스레드는 write I/O 지연에
 * 블로킹되지 않는다.
 *
 * 설계 결정:
 *
 * 1. dispatch 주입 — collection별 write 어댑터를 생성자로 주입받는다(전역 싱글턴·서비스
 *    로케이터 금지). 테스트는 mock 어댑터를, 프로덕션은 repo 메서드를 감싼 어댑터를 넣는다.
 *    roomStates는 id가 roomId이지만 upsert가 snapshot 자체로 키를 결정하므로 어댑터가 흡수한다.
 *
 * 2. coalescing (last-value-wins) — pending을 `Map<"collection:id", DirtyEntry>`로 관리해
 *    같은 키 재-enqueue 시 최신값으로 덮어쓴다. Map의 삽입 순서 보존으로 FIFO도 만족한다.
 *    **호출 계약**: coalescing이 "최종 write 1회"로 성립하려면 같은 키를 yield 없이 동기
 *    burst로 enqueue해야 한다(워커 시작을 microtask로 지연해 burst가 pending에 먼저 쌓이게
 *    한다). SaveScheduler는 이미 coalesce된 DirtyTracker를 checkout해 동기 enqueue하므로 성립한다.
 *    coalescing은 값만 갱신하고 **최초 삽입 위치**를 유지한다(Map 시맨틱).
 *
 * 2-1. 같은 키의 최신 스냅샷 보존(D17) — 스케줄러는 enqueue 수락을 기다리지 않고 발사하므로,
 *    backpressure로 수락이 늦은 이전 스냅샷이 그 사이 수락된 최신 스냅샷을 덮을 수 있다. 그래서
 *    키별로 **수락한 최대 마킹 순번(DirtyEntry.seq)**을 기록하고, 수락 시점(대기에서 깨어난 뒤
 *    포함)에 그보다 낮은 seq는 pending에 넣지 않고 `superseded`로 종결 통지한다. 기록은 그 키에
 *    pending·in-flight·수락 대기 작업이 모두 0이 될 때 지운다 — 낡은 엔트리는 수락 대기로 활동에
 *    잡혀 있으므로, 활동이 0이면 비교할 상대가 남아 있지 않다(키별 활동 카운터로 판정).
 *    floor — 같은 판정 자리와, DB에 닿지 못한 엔트리를 돌려놓는 자리(설계 결정 4)에서 키별
 *    **seq floor** 이하 엔트리도 `superseded`로 끝낸다(`setFloor`).
 *    fence open이 그 시점 tracker의 `checkedOutSeq`를 floor로 세워, 이미 checkout돼 큐 경로(수락
 *    대기·pending·in-flight)에 있는 옛 엔트리만 닫는다 — registry 보류 엔트리와 이후 마킹은 seq가
 *    floor보다 커서 걸리지 않는다. 활동이 0인 키에는 floor를 만들지 않고(막을 옛 엔트리가 없다),
 *    활동이 0이 될 때 seq 기록과 함께 지운다(이후 수락될 엔트리는 모두 seq > floor라 판정 불변).
 *
 * 3. capacity-full backpressure (pending-only) — capacity는 pending Map 크기만 제한한다.
 *    coalescing 후에도 pending이 capacity 이상이면 enqueue가 공간이 생길 때까지 await(block)해
 *    무한 성장을 막는다. 워커가 항목을 in-flight로 **가져갈 때**(take) 빈자리가 생기면 대기 중인
 *    enqueue 하나를 깨운다. 대기자는 while로 재확인하므로 spurious wake에 안전하다.
 *    가져간 항목이 DB에 닿지 못해 돌아오면(설계 결정 4) 그 사이 수락된 대기자와 겹쳐 pending이
 *    capacity + 1까지 된다. 그때는 하나를 꺼내거나 evict해도 빈자리가 없으므로 깨우지 않는다 —
 *    깨우면 다시 잠들며 대기열 뒤로 가 키 사이의 순서가 바뀐다.
 *    깨어난 대기자가 수락하지 않고 끝나면(superseded) 받은 깨우기를 다음 대기자에게 넘긴다(슬롯
 *    승계) — 넘기지 않으면 남은 대기자를 깨울 경로가 없다. 깨어났는데 슬롯이 이미 찬 대기자는
 *    while 재확인으로 다시 잠든다. 포기할 때(설계 결정 4-1)는 빈자리와 상관없이 모두 깨워 끝낸다.
 *
 * 4. 재시도 분류 — 쓰기 실패를 셋으로 나눈다.
 *    - DB에 닿지 못함(`isDbUnreachable`): 횟수를 세지 않고, 포기 시한(4-1)이 지나기 전에는 버리지도
 *      않는다. 엔트리를 pending **맨 앞**에 돌려놓고 in-flight를 닫은 뒤, 쉬었다가(`DbOutage`, 1초에서
 *      10초까지) 맨 앞부터 다시 시도한다. 쉬는 동안 다른 키를 먼저 시도하지 않으므로 키 사이의 시도
 *      순서가 유지된다. in-flight로 붙들지 않는 까닭은 evict가 DB의 복구까지 기다리지 않게 하려는
 *      것이다. 돌려놓지 않는 경우는 `settleOrRequeue`가 정한다.
 *    - permanent: DocumentNotFoundError(matched=0)와 ZodError(스키마 검증 실패)는 재시도 없이 logger로
 *      기록하고 폐기한다(stale id·malformed snapshot은 재시도해도 성공 못 함 — snapshot 구성 버그).
 *    - transient: 그 외 에러(DB에 닿았는데 난 일시 write 실패 등)는 MAX_RETRIES회 backoff 재시도 후
 *      성공하거나 최종 실패로 폐기·기록한다. 횟수는 엔트리를 꺼낼 때마다 처음부터 센다.
 *    writeWithRetry는 어떤 경로에서도 throw하지 않아(catch-return) 한 job의 실패가 워커 루프를
 *    죽이지 않는다. 나아가 work()가 per-job try/catch로 감싸 주입된 logger·sleep이 throw해도
 *    워커가 reject하지 않는다(장수 서버의 unhandled rejection 방지).
 *
 * 4-1. 포기 시한(`startGiveUpDeadline`) — 서버를 끌 때 DB의 복구를 끝없이 기다리지 않게 한다. 시한이
 *    지난 뒤 끝난 시도가 DB에 닿지 못했으면, 더 시도하지 않고 그 엔트리와 pending, 수락 대기 중인 것을
 *    모두 버린다(`giveUp`). 쉬는 중에 시한이 지나면 곧바로 깨어 맨 앞을 한 번만 더 시도한다 — 쉬는
 *    동안에는 DB가 돌아왔는지 모르기 때문이다. 시도마다 서버 선택 시한을 기다리므로 하나씩 더 시도하면
 *    강제 종료를 넘긴다. 그래서 시한 뒤에 닿지 않는 DB를 기다리는 시도는 어느 경우에도 하나다.
 *    DB가 연결은 받고 답하지 않으면 시도가 끝나지 않으므로, 시한 뒤의 쓰기에는 저마다 상한(10초,
 *    `WriteLimit`)을 건다. 쓰고 있던 것은 시한이 지난 때부터, 새로 꺼낸 것은 꺼낸 때부터 잰다. 상한을
 *    넘기면 그 엔트리를 버리고 이어서 포기한다. 저마다 상한 안에 끝나는 동안은 시한이 지나도 끝까지
 *    쓴다. 시한 전에는 상한을 두지 않는다 — 손을 놓은 쓰기가 늦게 반영되면 새 값을 덮는다.
 *    시한과 포기 상태는 `drain()`이 끝날 때 처음으로 돌아간다.
 *
 * 5. backoff seam — sleep 함수를 주입 가능하게 두어(기본값 실제 setTimeout) 테스트에서 즉시
 *    resolve로 대체한다. 비결정적 타이밍 테스트를 피한다. DB를 기다리는 쉬기는 따로 `now`·
 *    `startTimer`로 주입한다(포기 시한도 같다). 워커는 지속 타이머를 쓰지 않고(setTimeout은 backoff와
 *    쉬기 동안만 존재하고 resolve됨) 쓰기 상한은 시도가 끝날 때, 포기 시한은 `drain()`이 지우므로, 할
 *    일이 없으면 프로세스를 살려두지 않는다 — unref 불필요.
 *
 * 6. 완료 프로토콜 (onSettled) — 워커가 dispatch한 job의 종결을 소비자에게 통지한다. "write가
 *    언제 끝났는가"는 큐만 알기 때문에, 이 통지 없이는 소비자의 스냅샷 수명 계약이 성립하지
 *    않는다. 통지 대상·시점·예외 처리 계약은 `AsyncWriteQueueOptions.onSettled` 선언부가 기준이다.
 *
 * 소비자 계약 (SaveScheduler·SaveEngine):
 *
 * 1. coalescing은 **동기 burst**에서만 성립한다. `for..await enqueue`처럼 각 enqueue를 awaiting
 *    하면 워커가 그 사이 항목을 가져가 per-write로 degrade한다(최종값은 정확하지만 dedup 없음).
 *    SaveScheduler는 이미 coalesce된 DirtyTracker 스냅샷을 yield 없이 동기 enqueue해야 한다.
 * 2. `enqueue`는 pending이 capacity를 초과하면 backpressure로 block한다(즉시 반환 아님).
 *    틱 소유자는 enqueue가 await할 수 있음을 예상하고 호출해야 한다.
 * 3. snapshot은 **참조로 저장**된다(복사·동결하지 않는다). DirtyTracker가 fresh·immutable
 *    스냅샷을 공급해야 한다(dirtyTracker.ts의 "라이브 참조 금지" 계약과 일치).
 * 4. 실제 logger 주입은 **필수**다(생성자 파라미터, 미주입 시 컴파일 에러). 미주입 시 permanent·
 *    재시도소진 실패가 무흔적으로 폐기되므로 타입 단계에서 계약을 강제한다.
 */

import { MongoServerError } from 'mongodb'
import { ZodError } from 'zod'
import { DbOutage, realStartTimer, type StartTimer } from './dbOutage.js'
import { dirtyKey, type DirtyEntry } from './dirtyTracker.js'
import type { SaveLogger } from './logger.js'
import { isDbUnreachable } from '../db/isDbUnreachable.js'
import { DocumentNotFoundError } from '../repo/types.js'
import { UNANSWERED, WriteLimit, type WriteHandle } from './writeLimit.js'

/** 기본 pending 상한. capacity를 초과하면 enqueue가 backpressure로 block한다. */
export const DEFAULT_CAPACITY = 1024

/** transient 에러의 최대 재시도 횟수. 총 시도 = 1(초기) + MAX_RETRIES. */
export const MAX_RETRIES = 3

/** backoff 기본 base delay(ms). 실제 지연은 base × 2^(attempt-1). */
const DEFAULT_BASE_DELAY_MS = 50

/** collection별 write 어댑터 — (id, snapshot)을 받아 영속화한다. */
export type WriteAdapter = (id: string, snapshot: unknown) => Promise<void>

/** collection 이름 → write 어댑터 맵. */
export type DispatchMap = Record<string, WriteAdapter>

/**
 * job 종결 결과 — `acked`는 어댑터 write 성공, `discarded`는 스냅샷 폐기, `superseded`는 같은
 * 키의 더 최신(seq가 큰) 엔트리가 이미 수락됐거나 seq가 그 키의 floor 이하여서 끝냈다는 뜻이다.
 *
 * `superseded`는 수락하지 않아 write를 시도하지 않았거나, 시도했지만 DB에 닿지 못했고 그 사이 floor가
 * 걸린 것이다. 그 키의 영속은 최신 엔트리나 floor를 건 쪽이 맡으므로 소비자는 이 엔트리의 소유권만
 * 놓으면 된다(SaveEngine은 tracker.discard로 반납하고, 참조 동일성 규칙상 최신 엔트리의 inProgress는
 * 건드리지 않는다).
 *
 * 폐기는 permanent 실패(DocumentNotFoundError·ZodError)·재시도 소진·어댑터 미발견과, DB에 닿지 못한
 * 시도 중에 evict된 것, 포기 시한 뒤에 버린 것(답이 없어 저장됐는지 모르는 것 포함)을 모두 포함하며,
 * 결과를 확정하지 못한 경로(주입 logger·sleep이 throw)도 보수적으로 여기 속한다 — write 성공을
 * 확인하지 못했는데 `acked`로 통지하면 아직 영속되지 않은 스냅샷이 소유자에게서 사라진다. 포기 시한이
 * 지나기 전에는 DB에 닿지 못한 것만으로 폐기하지 않는다.
 */
export type WriteOutcome = 'acked' | 'discarded' | 'superseded'

/** 시도의 결과 — 종결됐거나, 답이 없어 손을 놓았거나, DB에 닿지 못해 아직 끝나지 않았다. */
type WriteResult = WriteOutcome | typeof UNANSWERED | { readonly unreachable: unknown }

/** job 종결 통지 seam — 계약은 `AsyncWriteQueueOptions.onSettled` 선언부 참조. */
export type OnWriteSettled = (entry: DirtyEntry, outcome: WriteOutcome) => void

/** AsyncWriteQueue 생성 옵션. */
export interface AsyncWriteQueueOptions {
  /** pending 상한(기본 DEFAULT_CAPACITY). */
  readonly capacity?: number
  /** transient 최대 재시도(기본 MAX_RETRIES). */
  readonly maxRetries?: number
  /** backoff sleep seam(기본 실제 setTimeout). */
  readonly sleep?: (ms: number) => Promise<void>
  /** backoff base delay ms(기본 DEFAULT_BASE_DELAY_MS). */
  readonly baseDelayMs?: number
  /** DB에 닿지 못한 시간을 재는 시계(기본 Date.now). */
  readonly now?: () => number
  /**
   * DB를 기다리며 쉬는 시간, 포기 시한, 쓰기 상한의 타이머 seam(기본 실제 setTimeout). 돌려준 함수로
   * 지운다.
   */
  readonly startTimer?: StartTimer
  /**
   * job 종결 통지(기본 없음). **워커가 dispatch한** job은 어느 경로로 끝나도 정확히 1회 통지된다.
   * DB에 닿지 못해 pending으로 돌아간 job은 아직 끝나지 않았으므로 통지하지 않고, 다시 시도해 끝날 때
   * 통지한다(그 뒤로는 아래 두 경로도 그대로 적용된다). 수락 시점에 더 높은 seq에 밀려 pending에
   * 들어가지 못한 job은 `superseded`로 정확히 1회 통지된다(enqueue 안에서, 같은 키의 최신 엔트리가
   * 수락된 뒤). 포기할 때 버린 job은 수락 전이었어도 `discarded`로 정확히 1회 통지된다.
   *
   * pending에서 사라지는 두 경로는 통지가 **없다**(설계상 의도) —
   *   (a) `evict`가 pending에서 취소한 job. saveNow가 `tracker.evict`를 먼저 부르므로 소비자
   *       상태는 이미 정리돼 있다.
   *   (b) 같은 키 재-enqueue로 coalescing에 밀려난 이전 스냅샷. 시도하는 동안 새 엔트리가 들어와
   *       돌려놓지 못한 것도 같다. 다음 checkout이 inProgress의 그 키를 새 엔트리로 덮으므로,
   *       밀려난 엔트리의 미통지는 참조 동일성 규칙상 무해하다.
   * 따라서 이 통지는 "enqueue한 엔트리마다 1회"가 아니다 — 통지 수를 세어 미완료 job을 추적하는
   * refcount 용도로 쓰면 두 경로에서 어긋난다.
   *
   * SaveEngine이 이 seam으로 DirtyTracker의 반납(ack/discard)을 연결한다. 인자 entry는 enqueue된
   * 것과 같은 참조다 — tracker의 반납 조건이 참조 동일성이므로 복제본을 넘기면 조용한 no-op이 된다.
   * 콜백이 throw해도 워커 루프는 생존한다(work() 주석 참조).
   */
  readonly onSettled?: OnWriteSettled
}

/** 기본 backoff sleep — 실제 setTimeout. */
const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

export class AsyncWriteQueue {
  private readonly dispatch: DispatchMap
  public readonly capacity: number
  private readonly maxRetries: number
  private readonly sleep: (ms: number) => Promise<void>
  private readonly baseDelayMs: number
  private readonly logger: SaveLogger
  private readonly onSettled?: OnWriteSettled
  /** DB에 닿지 못하는 동안의 쉬는 간격과 로그. */
  private readonly outage: DbOutage
  /** 포기 시한이 지난 뒤 쓰기 하나를 기다리는 상한. */
  private readonly writeLimit: WriteLimit
  private readonly startTimer: StartTimer

  /** pending job — 키(collection:id)당 최신 스냅샷 1건(coalescing + FIFO). */
  private readonly pending = new Map<string, DirtyEntry>()
  /** capacity로 block된 enqueue의 resolver 큐(슬롯이 비면 하나씩 깨운다). */
  private readonly waiters: Array<() => void> = []
  /**
   * 수락 대기 중인 enqueue 수 — 대기열(waiters) 길이와 다르다. 깨우기 신호를 받아 대기열에서
   * 빠졌지만 아직 실행되지 않은 enqueue도 센다. drain이 이 창을 빈 큐로 오판하지 않게 한다.
   */
  private awaitingAcceptance = 0
  /** 키별 수락한 최대 seq — 낡은 엔트리 판별 기준. 그 키의 활동이 0이 되면 지운다. */
  private readonly acceptedSeq = new Map<string, number>()
  /** 키별 seq floor — 이 값 이하 seq는 superseded로 끝난다. 그 키의 활동이 0이 되면 지운다. */
  private readonly floors = new Map<string, number>()
  /** 키별 미종결 작업 수(수락 대기 + pending + in-flight) — acceptedSeq·floors 정리 시점 판정용. */
  private readonly keyActivity = new Map<string, number>()
  /** 현재 어댑터가 write 중인 in-flight job 수(drain 완료 판정용). */
  private inFlight = 0
  /** 현재 in-flight write의 키(collection:id) — 없으면 null. evict가 이 write 완료를 await한다. */
  private inFlightKey: string | null = null
  /** 현재 in-flight write의 완료 신호 — 없으면 null. work()가 write 시작 시 생성, 종료 시 resolve·null한다. */
  private inFlightSettled: Promise<void> | null = null
  /** 현재 in-flight write를 시도하는 동안 그 키에 evict가 불렸는지. 엔트리를 꺼낼 때 지운다. */
  private inFlightEvicted = false
  /** 활성 워커 루프 promise(없으면 null). */
  private workerPromise: Promise<void> | null = null
  /** 워커 시작이 microtask로 예약됐는지 여부(중복 예약 방지). */
  private pumpScheduled = false
  /** 걸려 있는 포기 시한을 지우는 함수(없으면 null). */
  private cancelDeadline: (() => void) | null = null
  /** 포기 시한이 지났는지 — 참이면 새로 꺼낸 쓰기에 상한을 걸고, DB에 닿지 못하는 순간 포기한다. */
  private deadlinePassed = false
  /** 포기했는지 — 참이면 수락 대기 중인 enqueue도 수락하지 않고 버린다. */
  private gaveUp = false

  constructor(
    dispatch: DispatchMap,
    logger: SaveLogger,
    options: AsyncWriteQueueOptions = {},
  ) {
    this.dispatch = dispatch
    this.logger = logger
    this.capacity = options.capacity ?? DEFAULT_CAPACITY
    this.maxRetries = options.maxRetries ?? MAX_RETRIES
    this.sleep = options.sleep ?? realSleep
    this.baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS
    this.onSettled = options.onSettled
    this.startTimer = options.startTimer ?? realStartTimer
    this.outage = new DbOutage(logger, options.now ?? Date.now, this.startTimer)
    this.writeLimit = new WriteLimit(this.startTimer)
  }

  /** 현재 pending job 개수. `SaveEngine.waitingCount`도 쓴다. */
  get pendingSize(): number {
    return this.pending.size
  }

  /** capacity 대기열에 잠들어 있는 enqueue 수(테스트·검사용). 깨우기 신호를 받은 것은 빠진다. */
  get waiterCount(): number {
    return this.waiters.length
  }

  /** 수락 대기 중인 enqueue 수 — 깨우기 신호를 받고 아직 실행되지 않은 것 포함. `SaveEngine.waitingCount`도 쓴다. */
  get awaitingAcceptanceCount(): number {
    return this.awaitingAcceptance
  }

  /**
   * job을 큐에 넣는다. pending에 여유가 있으면 즉시 반환하고(틱 비블로킹) 워커가 백그라운드로
   * drain한다. 같은 키가 이미 pending이면 최신값으로 coalescing한다(성장 없음, 즉시 수락).
   * pending이 capacity 이상이고 새 키면 공간이 생길 때까지 await한다(backpressure).
   *
   * 수락 시점(대기에서 깨어난 뒤 포함)에 같은 키로 더 높은 seq가 이미 수락돼 있으면 pending에
   * 넣지 않고 `superseded`로 통지한 뒤 반환한다(파일 상단 설계 결정 2-1). 깨어난 대기자가 그렇게
   * 끝나면 깨우기를 다음 대기자에게 넘긴다(설계 결정 3). 포기한 뒤라면 수락하지 않고 버린다(4-1).
   */
  async enqueue(job: DirtyEntry): Promise<void> {
    const key = dirtyKey(job.collection, job.id)
    this.beginActivity(key)
    this.awaitingAcceptance += 1
    let woken = false
    try {
      // coalescing으로 흡수되지 않는(새 키) 경우에만 capacity를 강제한다. 이미 낡은 엔트리는
      // 슬롯을 기다릴 이유가 없으므로 바로 빠져나와 superseded로 끝낸다.
      while (
        !this.gaveUp &&
        !this.isSuperseded(key, job) &&
        this.pending.size >= this.capacity &&
        !this.pending.has(key)
      ) {
        await new Promise<void>((resolve) => {
          this.waiters.push(resolve)
        })
        woken = true
      }
    } finally {
      this.awaitingAcceptance -= 1
    }
    if (this.isSuperseded(key, job)) {
      if (woken) this.releaseWaiter()
      this.endActivity(key)
      this.notifySettled(job, 'superseded')
      return
    }
    if (this.gaveUp) {
      this.discardUnwritten(key, job)
      return
    }
    this.accept(key, job)
  }

  /**
   * 키의 seq floor를 세운다 — 이후 그 키에서 seq ≤ floor인 엔트리는 수락 시점(대기에서 깨어난 뒤
   * 포함)에, 시도 중이던 것은 DB에 닿지 못했을 때 superseded로 끝난다(설계 결정 2-1). 그 키의 활동이
   * 0이거나 seq가 undefined면 아무것도 기록하지 않는다. 이미 floor가 있으면 큰 값을 유지한다. floor는
   * 활동이 0이 될 때 지워진다.
   */
  setFloor(collection: string, id: string, seq: number | undefined): void {
    if (seq === undefined) return
    const key = dirtyKey(collection, id)
    if (!this.hasActivityKey(key)) return
    const prev = this.floors.get(key)
    this.floors.set(key, prev === undefined ? seq : Math.max(prev, seq))
  }

  /** 키에 미종결 작업(수락 대기 + pending + in-flight)이 있는지 — 관측용. */
  hasActivity(collection: string, id: string): boolean {
    return this.hasActivityKey(dirtyKey(collection, id))
  }

  /**
   * 포기 시한을 건다. ms가 지난 뒤 DB에 닿지 못하거나 쓰기 하나가 상한을 넘기면 남은 저장을 모두
   * 버린다(설계 결정 4-1). 시한은 `drain()`이 끝날 때 지워진다. 이미 걸렸거나 지난 시한이 있으면 그대로
   * 둔다 — 다시 걸어 늦출 수 없다.
   *
   * 수락 대기 중인 enqueue도 시한이 있어야 끝나므로, 그것을 기다리는 쪽(`SaveScheduler.flush`)보다
   * 먼저 불러야 한다.
   */
  startGiveUpDeadline(ms: number): void {
    if (this.cancelDeadline !== null || this.deadlinePassed) return
    this.cancelDeadline = this.startTimer(ms, () => {
      this.cancelDeadline = null
      this.deadlinePassed = true
      this.outage.wake()
      this.writeLimit.start()
    })
  }

  /**
   * 현재 pending·in-flight write가 모두 완료될 때까지 await한다. 반환 후 큐가 빈다.
   * SaveEngine.shutdown이 소비한다. 새 enqueue 발사가 멈춘 상태(셧다운)를 전제한다.
   *
   * DB에 닿지 못하거나 DB가 답하지 않는 동안은 끝없이 기다린다. 기다림에 끝을 두려면 먼저
   * `startGiveUpDeadline`을 부른다. 끝나면 시한의 타이머를 지우고 시한과 포기 상태를 처음으로 되돌린다.
   *
   * 수락 대기 중인 enqueue(깨우기 신호를 받고 아직 실행되지 않은 것 포함)도 소진 대상이다 —
   * 그 창을 빈 큐로 오판해 반환하면 셧다운 뒤에 수락된 write가 유실된다. 워커가 놀고 슬롯이
   * 비었는데 잠든 대기자가 남아 있으면 하나를 깨워 무한 대기를 막는다(방어 — 정상 경로에서는
   * take·evict·슬롯 승계가 이미 깨운다).
   */
  async drain(): Promise<void> {
    while (
      this.pending.size > 0 ||
      this.workerPromise !== null ||
      this.inFlight > 0 ||
      this.awaitingAcceptance > 0
    ) {
      this.ensureWorker()
      if (this.workerPromise !== null) {
        await this.workerPromise
        continue
      }
      if (this.pending.size < this.capacity && this.waiters.length > 0) {
        this.releaseWaiter()
      }
      await Promise.resolve()
    }
    this.cancelDeadline?.()
    this.cancelDeadline = null
    this.deadlinePassed = false
    this.gaveUp = false
  }

  /**
   * 지정 키를 큐 write 경로에서 제거한다 — pending에 있으면 취소하고, 이미 in-flight면 그 시도가
   * 끝날 때까지 await한다. 시도가 DB에 닿지 못하면 그 엔트리는 pending으로 돌아가지 않고 끝나므로
   * DB의 복구를 기다리지 않는다. 쉬는 동안에는 in-flight가 없어 곧바로 끝난다. SaveEngine.saveNow가
   * 즉시 write 직전에 호출해, 같은 키의 stale 큐 write가 saveNow의 최신 write보다 나중에 커밋돼
   * 덮어쓰는 것을 pending·in-flight 양쪽에서 봉쇄한다.
   *
   * 반환 후 **큐가 보유한** 이 키의 미완료 write는 남지 않는다 — coalescing으로 키당 pending 1건,
   * 단일 워커로 in-flight 1건뿐이므로 pending 삭제 + in-flight await로 둘 다 소진된다. 포기 시한 뒤
   * 상한을 넘긴 시도만 예외다 — 끝나지 않았어도 evict가 풀리고, 그 쓰기는 나중에 반영될 수 있다. 이때
   * 깨어난 은행 작업이 금화를 어긋내려면 그 커밋보다 옛 쓰기가 늦어야 한다. 곧 DB 연결을 닫고 프로세스가
   * 끝나며, 은행 작업은 옛 쓰기보다 여러 번 더 왕복하므로 일어나기 어렵다.
   *
   * ⚠ 큐가 볼 수 없는 세 번째 상태가 있다. `SaveScheduler.flush()`는 `checkout()` 후 `enqueue`에서
   * capacity backpressure로 블록될 수 있고, 그 창의 엔트리는 tracker의 inProgress에는 있지만 큐의
   * pending에는 아직 없다. 이 evict는 그 엔트리를 취소하지 못하며, 반환 후 블록이 풀리면 stale
   * 엔트리가 뒤늦게 enqueue돼 saveNow의 최신 write를 덮을 수 있다. saveNow에 프로덕션 호출자가
   * 붙을 때(현재 0건) 구조적으로 닫아야 한다 — 스케줄러가 checkout 완료·enqueue 미수락 집합을
   * 노출하거나, flush를 evict-aware로 만드는 형태다. fence 키는 이 상태를 floor로 닫는다(`setFloor`
   * — seq ≤ floor인 수락 대기 엔트리는 깨어나도 superseded로 끝난다). saveNow 일반 경로는 여전히 열려 있다.
   *
   * saveNow는 이 호출 전에 tracker.evict로 stale mark를 제거하므로, await 도중 도착한 더 새로운
   * markDirty는 evict 이후라 tracker에 남아 다음 flush로 영속화된다. 다만 saveNow **이전에 이미
   * checkout된** 엔트리는 tracker.evict가 지워도 스케줄러의 지역 배열에 살아 있어 그대로 enqueue된다.
   */
  async evict(collection: string, id: string): Promise<void> {
    const key = dirtyKey(collection, id)
    // pending에서 실제로 제거해 빈자리가 생겼으면 capacity로 block된 enqueue 하나를 깨운다.
    // 이를 빠뜨리면 워커가 이 키를 take하며 슬롯을 비우는 유일한 경로가 사라져(evict가 대신 제거),
    // capacity 대기자가 영구히 방치돼 flush/shutdown이 hang한다(deadlock).
    if (this.pending.delete(key)) {
      this.endActivity(key)
      this.releaseWaiterIfRoom()
    }
    if (this.inFlightKey === key && this.inFlightSettled !== null) {
      // 시도가 닿지 못했을 때 옛 엔트리를 돌려놓지 않게 표시한다 — 돌려놓으면 호출자가 이어서 쓸
      // 최신 값을 나중에 덮는다.
      this.inFlightEvicted = true
      await this.inFlightSettled
    }
  }

  /**
   * job을 pending에 넣고 seq를 기록한다. 같은 키가 이미 pending이면 값만 갱신하고(coalescing,
   * 최초 삽입 위치 유지) 밀려난 이전 엔트리의 활동을 끝낸다 — 밀려난 엔트리는 통지하지 않는다
   * (onSettled 선언부 (b) 참조).
   */
  private accept(key: string, job: DirtyEntry): void {
    const replaced = this.pending.has(key)
    this.pending.set(key, job)
    this.acceptedSeq.set(key, job.seq)
    if (replaced) this.endActivity(key)
    this.schedulePump()
  }

  /**
   * job이 낡은 스냅샷인지 — 같은 키로 더 높은 seq가 이미 수락됐거나, seq가 그 키의 floor 이하면 참.
   */
  private isSuperseded(key: string, job: DirtyEntry): boolean {
    const accepted = this.acceptedSeq.get(key)
    return (accepted !== undefined && job.seq < accepted) || this.isAtOrBelowFloor(key, job)
  }

  /** job의 seq가 그 키의 floor 이하인지. */
  private isAtOrBelowFloor(key: string, job: DirtyEntry): boolean {
    const floor = this.floors.get(key)
    return floor !== undefined && job.seq <= floor
  }

  /** 키 형식 인자로 활동 여부를 본다(setFloor·hasActivity 공통). */
  private hasActivityKey(key: string): boolean {
    return (this.keyActivity.get(key) ?? 0) > 0
  }

  /** 키의 미종결 작업 하나를 연다(enqueue 진입 시). */
  private beginActivity(key: string): void {
    this.keyActivity.set(key, (this.keyActivity.get(key) ?? 0) + 1)
  }

  /**
   * 키의 미종결 작업 하나를 닫는다(superseded·coalescing 밀림·evict·write 종결·포기). pending으로
   * 돌려놓은 엔트리는 in-flight의 활동을 그대로 이어 쓰므로 닫지 않는다. 0이 되면 그 키의 seq 기록과
   * floor를 지운다 — 비교할 낡은 엔트리가 더 이상 큐 안에 없으므로 기록을 남길 이유가 없다.
   */
  private endActivity(key: string): void {
    const remaining = (this.keyActivity.get(key) ?? 0) - 1
    if (remaining > 0) {
      this.keyActivity.set(key, remaining)
      return
    }
    this.keyActivity.delete(key)
    this.acceptedSeq.delete(key)
    this.floors.delete(key)
  }

  /**
   * 워커 시작을 microtask로 지연 예약한다. 동기 burst enqueue가 모두 pending에 쌓인 뒤
   * 워커가 첫 항목을 가져가도록 해 coalescing을 "최종 write 1회"로 성립시킨다.
   */
  private schedulePump(): void {
    if (this.workerPromise !== null || this.pumpScheduled) return
    this.pumpScheduled = true
    queueMicrotask(() => {
      this.pumpScheduled = false
      this.ensureWorker()
    })
  }

  /** pending이 있고 워커가 놀고 있으면 워커 루프를 시작한다. */
  private ensureWorker(): void {
    if (this.workerPromise !== null) return
    if (this.pending.size === 0) return
    this.workerPromise = this.work().finally(() => {
      this.workerPromise = null
      // 루프가 끝난 뒤 여기까지의 틈에 수락된 엔트리는 schedulePump가 워커가 있다고 보고 지나쳤다.
      this.ensureWorker()
    })
  }

  /**
   * pending이 빌 때까지 순차로 항목을 가져가 write한다. DB에 닿지 못했으면 쉬었다가 맨 앞부터 다시
   * 시도하고, 포기 시한이 지났거나 답이 없었으면 모두 버린다(설계 결정 4, 4-1). writeWithRetry는
   * 원칙적으로 throw하지 않지만, 주입된 logger·sleep이 throw하면 여기서 최후 방어한다. per-job
   * try/catch로 삼켜 워커 루프가 reject하지 않게 해 백그라운드 경로의 unhandled rejection을 막는다(장수 서버 안전).
   */
  private async work(): Promise<void> {
    // 바깥 방어 — 루프 스캐폴딩(entries·delete·releaseWaiter 등)의 예기치 못한 throw까지 삼켜
    // work()가 어떤 경우에도 reject하지 않게 한다. logger 자체가 throw할 수 있으므로 최종 catch는
    // 재기록 없이 조용히 무시한다.
    try {
      while (this.pending.size > 0) {
        const next = this.pending.entries().next()
        if (next.done === true) break
        const [key, entry] = next.value
        this.pending.delete(key)
        // take 시점에 빈자리가 생기면 대기 중인 enqueue 하나를 깨운다(pending-only backpressure).
        this.releaseWaiterIfRoom()
        const closeInFlight = this.openInFlight(key)
        // 기본값을 discarded로 두어, 결과를 확정하지 못한 경로(아래 catch)가 write 성공으로
        // 오인되지 않게 한다.
        let result: WriteResult = 'discarded'
        try {
          const write = this.writeLimit.run((handle) => this.writeWithRetry(entry, handle))
          if (this.deadlinePassed) this.writeLimit.start()
          result = await write
        } catch {
          // 안쪽 방어(load-bearing) — writeWithRetry 내부의 logger·sleep이 throw해도 삼켜 루프가
          // 다음 job으로 진행하게 한다. 바깥 catch만 두면 여기서 루프를 이탈해 후속 job이 유실된다.
        } finally {
          // 두 줄은 한 동기 블록이다 — 사이에 evict가 끼면 in-flight도 pending도 아닌 엔트리를 놓친다.
          this.settleOrRequeue(key, entry, result)
          closeInFlight()
        }
        if (result === UNANSWERED) this.giveUp()
        if (typeof result === 'string') continue
        this.outage.failed(result.unreachable, entry, this.pending.size)
        // 쉬는 중에 시한이 지나면 깨어나 한 번 더 시도하고, 그것도 닿지 못하면 여기서 포기한다.
        if (this.deadlinePassed) this.giveUp()
        else if (this.pending.size > 0) await this.outage.pause()
      }
    } catch {
      // 최후 방어 — 도달 불가에 가깝지만 워커가 절대 reject하지 않음을 타입·런타임 양면에서 보장.
    }
  }

  /**
   * in-flight 창을 연다 — evict(collection,id)가 이 키의 시도 완료를 await할 수 있게 한다.
   * 돌려준 함수가 창을 닫고 기다리던 evict를 깨운다.
   */
  private openInFlight(key: string): () => void {
    let settleInFlight!: () => void
    this.inFlight += 1
    this.inFlightKey = key
    this.inFlightEvicted = false
    this.inFlightSettled = new Promise<void>((resolve) => {
      settleInFlight = resolve
    })
    return () => {
      this.inFlight -= 1
      this.inFlightKey = null
      this.inFlightSettled = null
      settleInFlight()
    }
  }

  /**
   * 시도가 끝난 엔트리를 종결하거나, DB에 닿지 못했으면 pending 맨 앞에 돌려놓는다. 동기 메서드다.
   * 답이 없었던 엔트리는 아래와 상관없이 로그를 남기고 `discarded`로 끝낸다.
   *
   * 닿지 못한 엔트리라도 다음은 돌려놓지 않는다. 앞의 것이 우선한다.
   * 1. floor 이하 — `superseded`. 돌려놓으면 fence를 연 쪽이 쓴 값을 낡은 값이 덮는다.
   * 2. 시도 중 evict됨 — `discarded`. 까닭은 1과 같다(saveNow). 그 뒤 들어온 같은 키의 새 엔트리는
   *    들어온 자리에 둔다.
   * 3. 같은 키의 더 새 엔트리가 pending에 있음 — 새 것을 맨 앞으로 옮기고 옛 것은 통지 없이
   *    밀려난다(accept의 coalescing과 같은 규칙).
   *
   * 1에 `isSuperseded`를 쓰지 않는다. 그 함수는 수락한 최대 seq도 보므로 3을 superseded로 통지한다.
   */
  private settleOrRequeue(key: string, entry: DirtyEntry, result: WriteResult): void {
    if (result === UNANSWERED) {
      this.discard(key, entry, 'DB가 답하지 않아 기다림을 그만둔다 — 저장됐는지 알 수 없다')
      return
    }
    if (typeof result === 'string') {
      this.settle(key, entry, result)
      return
    }
    if (this.isAtOrBelowFloor(key, entry)) {
      this.settle(key, entry, 'superseded')
      return
    }
    if (this.inFlightEvicted) {
      this.settle(key, entry, 'discarded')
      return
    }
    const newer = this.pending.get(key)
    this.putFirst(key, newer ?? entry)
    if (newer !== undefined) this.endActivity(key)
  }

  /**
   * 더 시도하지 않고 pending을 모두 버리고 수락 대기자를 모두 깨운다. 깨어난 대기자는 `enqueue`가
   * 버린다(낡은 엔트리면 superseded). 방금 시도한 엔트리는 `settleOrRequeue`가 pending에 돌려놨거나
   * 이미 끝냈다.
   */
  private giveUp(): void {
    this.gaveUp = true
    const abandoned = [...this.pending]
    this.pending.clear()
    for (const [key, entry] of abandoned) this.discardUnwritten(key, entry)
    for (const wakeWaiter of this.waiters.splice(0)) wakeWaiter()
  }

  /** 포기해서 더 시도하지 않는 job 하나를 버린다. */
  private discardUnwritten(key: string, entry: DirtyEntry): void {
    this.discard(key, entry, '종료 시한이 지나도록 DB에 닿지 못해 저장을 버린다')
  }

  /** job 하나를 로그에 남기고 discarded로 끝낸다. 게임 내용(스냅샷)은 로그에 담지 않는다. */
  private discard(key: string, entry: DirtyEntry, message: string): void {
    try {
      this.logger.error({ collection: entry.collection, id: entry.id }, message)
    } catch {
      // logger가 고장 나도 남은 job을 모두 끝내야 종료가 멈추지 않는다.
    }
    this.settle(key, entry, 'discarded')
  }

  /** job을 통지하고 그 활동을 닫는다. */
  private settle(key: string, entry: DirtyEntry, outcome: WriteOutcome): void {
    this.notifySettled(entry, outcome)
    this.endActivity(key)
  }

  /** 엔트리를 pending 맨 앞에 둔다. Map은 삽입 순서를 따르므로 나머지를 뒤에 다시 넣는다. */
  private putFirst(key: string, entry: DirtyEntry): void {
    this.pending.delete(key)
    const rest = [...this.pending]
    this.pending.clear()
    this.pending.set(key, entry)
    for (const [restKey, restEntry] of rest) this.pending.set(restKey, restEntry)
  }

  /**
   * job 종결을 소비자에게 통지한다. 이 메서드는 throw하지 않는다.
   *
   * 호출 위치는 in-flight 창을 닫는 것과 **같은 동기 블록**에서 closeInFlight() 앞이다 — evict가
   * in-flight write 완료를 await한 뒤에는 소비자 상태가 이미 반영돼 있어야 saveNow의
   * evict-before-write 논증이 유지된다. 다만 closeInFlight()가 큐잉하는 evict 재개보다 관측자가
   * 거치는 마이크로태스크 hop이 더 길어, 통지를 뒤로 옮겨도 밖에서는 구별되지 않는다. 즉 테스트가
   * 보증하는 강도는 "같은 동기 블록"까지이고, 그 안에서의 배치는 이 주석이 유일한 근거다.
   *
   * 통지 처리기의 throw는 삼켜 워커 루프를 보호하되(후속 job의 write까지 막지 않는다) 로그는
   * 남긴다 — 이 파일의 소비자 계약이 무흔적 폐기를 금지한다. 통지가 실패한 엔트리는 소비자 쪽에
   * 반납되지 않은 채 남고, 같은 키가 다시 dirty로 기록되지 않으면 회수되지 않는다.
   */
  private notifySettled(entry: DirtyEntry, outcome: WriteOutcome): void {
    try {
      this.onSettled?.(entry, outcome)
    } catch (error) {
      try {
        this.logger.error(
          { collection: entry.collection, id: entry.id, outcome, err: error },
          '완료 통지 처리기가 실패했다 — 소비자 반납이 누락될 수 있다',
        )
      } catch {
        // logger 자체가 throw하는 경우까지 막아 워커 루프를 보호한다.
      }
    }
  }

  /** capacity로 대기 중인 enqueue 하나를 깨운다(FIFO). */
  private releaseWaiter(): void {
    const resolve = this.waiters.shift()
    if (resolve !== undefined) resolve()
  }

  /** 빈자리가 있을 때만 대기자를 깨운다 — 까닭은 파일 상단 설계 결정 3에 있다. */
  private releaseWaiterIfRoom(): void {
    if (this.pending.size < this.capacity) this.releaseWaiter()
  }

  /**
   * 어댑터로 write하되 에러를 분류해 재시도한다. 어떤 경로에서도 throw하지 않는다
   * (permanent·소진·미지 collection 모두 logger 기록 후 return) — 워커 루프 생존 보장.
   *
   * 반환값은 시도의 결과다 — 어댑터 정상 반환만 `acked`이고, DB에 닿지 못했으면 재시도 횟수와 상관없이
   * 곧바로 그 오류를 돌려준다. 나머지 return 경로는 모두 `discarded`다.
   *
   * 기다린 뒤에는 늘 `handle.abandoned`를 먼저 본다 — 손을 놓은 엔트리는 큐가 이미 끝냈으므로 로그,
   * 재시도, `outage` 어느 것에도 닿지 않아야 한다.
   */
  private async writeWithRetry(entry: DirtyEntry, handle: WriteHandle): Promise<WriteResult> {
    // hasOwn 가드 — collection은 unconstrained string이므로 '__proto__' 등 prototype 키가
    // Object.prototype 멤버로 해석돼 undefined 가드를 우회하는 것을 막는다(security.md 동적 키 접근).
    const adapter = Object.hasOwn(this.dispatch, entry.collection)
      ? this.dispatch[entry.collection]
      : undefined
    if (adapter === undefined) {
      this.logger.error(
        { collection: entry.collection, id: entry.id },
        'write 어댑터를 찾을 수 없어 job을 폐기한다',
      )
      return 'discarded'
    }
    let attempt = 0
    for (;;) {
      try {
        await adapter(entry.id, entry.snapshot)
        if (handle.abandoned) return UNANSWERED
        this.outage.reached()
        return 'acked'
      } catch (error) {
        if (handle.abandoned) return UNANSWERED
        if (isDbUnreachable(error)) return { unreachable: error }
        // DB가 답한 오류만 기다림을 끝낸다. DB에 가기 전에 나는 ZodError나 클라이언트를 닫은 뒤의
        // 오류로는 다시 닿았는지 알 수 없다.
        if (error instanceof DocumentNotFoundError || error instanceof MongoServerError) {
          this.outage.reached()
        }
        if (error instanceof DocumentNotFoundError || error instanceof ZodError) {
          // permanent — stale/삭제된 id(DocumentNotFoundError) 또는 스키마 검증 실패(ZodError,
          // snapshot 구성 버그). 재시도해도 성공하지 못하므로 fail-fast로 기록만 한다.
          this.logger.error(
            { collection: entry.collection, id: entry.id, err: error },
            'permanent write 실패 — 재시도하지 않는다',
          )
          return 'discarded'
        }
        attempt += 1
        if (attempt > this.maxRetries) {
          this.logger.error(
            { collection: entry.collection, id: entry.id, err: error, attempts: attempt },
            'transient write 재시도 소진 — job을 폐기한다',
          )
          return 'discarded'
        }
        await this.sleep(this.backoffMs(attempt))
        if (handle.abandoned) return UNANSWERED
      }
    }
  }

  /** attempt별 지수 backoff 지연(ms). */
  private backoffMs(attempt: number): number {
    return this.baseDelayMs * 2 ** (attempt - 1)
  }
}
