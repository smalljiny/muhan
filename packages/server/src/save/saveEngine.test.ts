import { describe, it, expect, expectTypeOf, beforeEach, afterEach, vi, type Mock } from 'vitest'
import type { CharacterRepository } from '../repo/characterRepository.js'
import type { BankRepository } from '../repo/bankRepository.js'
import type { WorldRepository } from '../repo/worldRepository.js'
import type { ObjectRepository } from '../repo/objectRepository.js'
import { DocumentNotFoundError } from '../repo/types.js'
import { NOOP_LOGGER, type SaveLogger } from './logger.js'
import { SaveEngine, type SaveEngineOptions } from './saveEngine.js'
import { objectSchema, objectTombstoneSchema, type ObjectInstance } from 'shared'
import { DirtyTracker, type DirtyEntry } from './dirtyTracker.js'
import { AsyncWriteQueue, type WriteOutcome } from './asyncWriteQueue.js'
import { createMarkObjectDeleted } from './markObjectDeleted.js'
import { createMarkObjectDirty } from './markObjectDirty.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { FakeClock } from '../util/clock.testutil.js'

/** 백그라운드 워커가 진행하도록 남은 microtask/macrotask를 비운다. */
const barrier = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** repo 스파이 묶음 — SaveEngine에 주입할 최소 fake repo 4종. */
interface Spies {
  charUpdate: Mock<(id: string, patch: unknown) => Promise<void>>
  bankUpdate: Mock<(id: string, patch: unknown) => Promise<void>>
  worldUpsert: ReturnType<typeof vi.fn>
  objectDelete: Mock<(id: string) => Promise<void>>
  objectUpsert: Mock<(doc: unknown) => Promise<void>>
  charRepo: CharacterRepository
  bankRepo: BankRepository
  worldRepo: WorldRepository
  objectRepo: ObjectRepository
}

function makeSpies(): Spies {
  const charUpdate = vi.fn<(id: string, patch: unknown) => Promise<void>>(() => Promise.resolve())
  const bankUpdate = vi.fn<(id: string, patch: unknown) => Promise<void>>(() => Promise.resolve())
  const worldUpsert = vi.fn<(state: unknown) => Promise<void>>(() => Promise.resolve())
  const objectDelete = vi.fn<(id: string) => Promise<void>>(() => Promise.resolve())
  const objectUpsert = vi.fn<(doc: unknown) => Promise<void>>(() => Promise.resolve())
  return {
    charUpdate,
    bankUpdate,
    worldUpsert,
    objectDelete,
    objectUpsert,
    charRepo: { updateById: charUpdate } as unknown as CharacterRepository,
    bankRepo: { updateById: bankUpdate } as unknown as BankRepository,
    worldRepo: { upsert: worldUpsert } as unknown as WorldRepository,
    // objects 라우트 어댑터 — 툼스톤은 deleteIfExists, 문서는 upsert. IRepository의 deleteById는
    // 저장 라우트가 쓰지 않으므로 fake에 두지 않는다(부르면 TypeError로 드러난다).
    objectRepo: {
      deleteIfExists: objectDelete,
      upsert: objectUpsert,
    } as unknown as ObjectRepository,
  }
}

/** objects 라우트 툼스톤 스냅샷(markObjectDeleted seam이 싣는 형태와 동일). */
const tombstone = (id: string): unknown => ({ _id: id, deleted: true })

/** 즉시 resolve하는 backoff sleep(비결정적 타이밍 제거). */
const immediate = (): Promise<void> => Promise.resolve()

function makeEngine(spies: Spies, clock: FakeClock, logger: SaveLogger = NOOP_LOGGER): SaveEngine {
  return new SaveEngine(spies.charRepo, spies.bankRepo, spies.worldRepo, spies.objectRepo, logger, {
    clock,
    queueOptions: { sleep: immediate },
  })
}

describe('SaveEngine', () => {
  let clock: FakeClock
  let spies: Spies

  beforeEach(() => {
    clock = new FakeClock()
    spies = makeSpies()
  })

  afterEach(() => {
    vi.clearAllMocks()
    // 각 테스트가 try/finally로 직접 복원하지 않도록 여기서 일괄 복원한다 —
    // 이 파일은 DirtyTracker.prototype을 스파이하므로 누수되면 다른 테스트로 번진다.
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  describe('T5.1 — 조립·dispatch 연결', () => {
    it('start()는 scheduler를 기본 120초 간격으로 arm한다', () => {
      const engine = makeEngine(spies, clock)
      engine.start()
      expect(clock.lastMs).toBe(120_000)
      expect(clock.activeCount).toBe(1)
    })

    it('생성자 옵션 intervalMs로 간격을 override한다', () => {
      const engine = new SaveEngine(
        spies.charRepo,
        spies.bankRepo,
        spies.worldRepo,
        spies.objectRepo,
        NOOP_LOGGER,
        {
          clock,
          intervalMs: 5_000,
          queueOptions: { sleep: immediate },
        },
      )
      engine.start()
      expect(clock.lastMs).toBe(5_000)
    })

    it('markDirty→주기 flush가 collection별 어댑터로 dispatch한다(characters→updateById, bankAccounts→updateById, roomStates→upsert)', async () => {
      const engine = makeEngine(spies, clock)
      engine.markDirty('characters', 'c1', { gold: 10 })
      engine.markDirty('bankAccounts', 'b1', { gold: 500 })
      engine.markDirty('roomStates', '42', { roomId: 42, open: true })

      engine.start()
      clock.tick()
      await barrier()

      expect(spies.charUpdate).toHaveBeenCalledTimes(1)
      expect(spies.charUpdate).toHaveBeenCalledWith('c1', { gold: 10 })
      expect(spies.bankUpdate).toHaveBeenCalledTimes(1)
      expect(spies.bankUpdate).toHaveBeenCalledWith('b1', { gold: 500 })
      expect(spies.worldUpsert).toHaveBeenCalledTimes(1)
      expect(spies.worldUpsert).toHaveBeenCalledWith({ roomId: 42, open: true })
    })

    it('전체 문서 스냅샷(_id 포함)도 patch 컬렉션은 _id를 벗겨 updateById로 넘긴다', async () => {
      const engine = makeEngine(spies, clock)
      // 호출자가 라이브 전체 문서를 스냅샷으로 넘긴 경우 — _id가 $set에 실리면 Mongo immutable 에러.
      engine.markDirty('characters', 'c1', { _id: 'c1', gold: 10, name: '타이' })
      engine.markDirty('bankAccounts', 'b1', { _id: 'b1', gold: 500 })

      engine.start()
      clock.tick()
      await barrier()

      expect(spies.charUpdate).toHaveBeenCalledWith('c1', { gold: 10, name: '타이' })
      expect(spies.bankUpdate).toHaveBeenCalledWith('b1', { gold: 500 })
    })

    it('saveNow도 전체 문서 스냅샷의 _id를 벗겨 updateById로 넘긴다', async () => {
      const engine = makeEngine(spies, clock)
      await engine.saveNow('characters', 'c1', { _id: 'c1', gold: 99 }, 'logout')
      expect(spies.charUpdate).toHaveBeenCalledWith('c1', { gold: 99 })
    })

    it('실 logger를 queue에 주입한다 — permanent 실패 시 logger.error로 기록한다(무흔적 폐기 방지)', async () => {
      spies.charUpdate.mockRejectedValue(new DocumentNotFoundError('characters', 'c1'))
      const logger = { error: vi.fn(), info: vi.fn() }
      const engine = makeEngine(spies, clock, logger)

      engine.markDirty('characters', 'c1', { gold: 10 })
      engine.start()
      clock.tick()
      await barrier()

      expect(logger.error).toHaveBeenCalledTimes(1)
    })
  })

  describe('T5.2 — saveNow + pending evict', () => {
    it('saveNow는 repo write를 await한다(fire-and-forget 아님)', async () => {
      let resolveWrite!: () => void
      spies.charUpdate.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveWrite = resolve
        }),
      )
      const engine = makeEngine(spies, clock)

      let settled = false
      const p = engine.saveNow('characters', 'c1', { gold: 99 }, 'logout')
      void p.then(() => {
        settled = true
      })

      await Promise.resolve()
      expect(settled).toBe(false) // repo write가 아직 안 끝났으면 saveNow도 미완료
      expect(spies.charUpdate).toHaveBeenCalledWith('c1', { gold: 99 })

      resolveWrite()
      await p
      expect(settled).toBe(true)
    })

    it('evict(핵심): markDirty(old)→saveNow(new)→주기 flush 시 stale old로 덮어쓰지 않는다', async () => {
      const engine = makeEngine(spies, clock)

      engine.markDirty('characters', 'c1', { gold: 1 }) // stale
      await engine.saveNow('characters', 'c1', { gold: 99 }, 'logout') // 최신 즉시 write + evict

      engine.start()
      clock.tick() // 주기 flush — evict됐으면 checkout이 비어 재-dispatch 없음
      await barrier()

      expect(spies.charUpdate).toHaveBeenCalledTimes(1)
      expect(spies.charUpdate).toHaveBeenCalledWith('c1', { gold: 99 })
      // evict가 지운 stale 스냅샷은 조회 seam에도 남지 않는다 — 남으면 hydrate가 즉시 write된
      // 값보다 오래된 진행도를 덮어쓴다.
      expect(engine.peekPending('characters', 'c1')).toBeUndefined()
    })

    it('evict-before-write 판별: saveNow write가 in-flight인 동안 도착한 최신 markDirty를 유실하지 않는다', async () => {
      // 이 테스트는 evict-before-write와 evict-after-write를 구별한다. evict-after였다면 write 완료
      // 후 evict가 in-flight 중 도착한 snap_newer를 지워 유실시킨다(logic bug). evict-before는
      // snap_newer가 evict 이후 tracker에 남아 다음 flush로 영속화됨을 보장한다.
      let resolveWrite!: () => void
      spies.charUpdate.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resolveWrite = resolve
        }),
      )
      const engine = makeEngine(spies, clock)

      engine.markDirty('characters', 'c1', { gold: 1 }) // snap_old
      const p = engine.saveNow('characters', 'c1', { gold: 2 }, 'logout') // snap_new — write가 hang
      await Promise.resolve()

      engine.markDirty('characters', 'c1', { gold: 3 }) // snap_newer — write in-flight 중 도착

      resolveWrite()
      await p

      engine.start()
      clock.tick()
      await barrier()

      // saveNow의 snap_new write(호출 1) + snap_newer 주기 flush write(호출 2).
      expect(spies.charUpdate).toHaveBeenCalledWith('c1', { gold: 2 })
      expect(spies.charUpdate).toHaveBeenCalledWith('c1', { gold: 3 })
    })

    it('회귀(write-loss): flush로 큐에 in-flight인 stale write가 saveNow의 최신 write를 덮어쓰지 않는다', async () => {
      // 레이스: markDirty(snap_old) → 주기 flush가 snap_old를 큐로 옮겨 워커가 in-flight로 가져간다
      // → saveNow(snap_new). tracker.evict는 이미 checkout된 키라 no-op이므로, in-flight snap_old write가
      // saveNow의 snap_new write보다 나중에 완료되면 최신값을 덮어쓴다(조용한 데이터 손실). saveNow가
      // 큐의 pending 취소 + in-flight write await까지 수행해야 이 창이 봉쇄된다.
      const writeLog: unknown[] = []
      let releaseStale!: () => void
      let firstCall = true
      spies.charUpdate.mockImplementation((_id: string, patch: unknown) => {
        if (firstCall) {
          firstCall = false
          // snap_old — 큐 워커가 in-flight로 가져간 뒤 hang. 나중에 release한다.
          return new Promise<void>((resolve) => {
            releaseStale = () => {
              writeLog.push(patch)
              resolve()
            }
          })
        }
        writeLog.push(patch)
        return Promise.resolve()
      })
      const engine = makeEngine(spies, clock)

      engine.markDirty('characters', 'c1', { gold: 1 }) // snap_old (stale)
      engine.start()
      clock.tick() // 주기 flush — snap_old를 큐로 enqueue
      await barrier() // 워커가 snap_old를 in-flight로 가져가 hang

      // snap_new 즉시 저장 — 이 시점 snap_old는 큐에서 in-flight.
      const p = engine.saveNow('characters', 'c1', { gold: 99 }, 'logout')

      releaseStale() // in-flight snap_old write 완료
      await p

      // 최종 write는 snap_new여야 한다 — stale snap_old가 나중에 완료돼 덮어쓰면 안 된다.
      expect(writeLog.at(-1)).toEqual({ gold: 99 })
    })

    it('saveNow write 실패 시 rethrow한다(fail-loud, 재-mark 없음) + reason을 실패 로그에 담는다', async () => {
      spies.charUpdate.mockRejectedValue(new DocumentNotFoundError('characters', 'c1'))
      const logger = { error: vi.fn(), info: vi.fn() }
      const engine = makeEngine(spies, clock, logger)

      await expect(engine.saveNow('characters', 'c1', { gold: 5 }, 'logout')).rejects.toThrow(
        DocumentNotFoundError,
      )
      // 실패 로그에 관측용 reason이 담긴다.
      expect(logger.error).toHaveBeenCalledTimes(1)
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ collection: 'characters', id: 'c1', reason: 'logout' }),
        expect.any(String),
      )
    })

    it('알 수 없는 collection saveNow는 logger.error 기록 후 no-op(throw 없음)', async () => {
      const logger = { error: vi.fn(), info: vi.fn() }
      const engine = makeEngine(spies, clock, logger)

      await expect(engine.saveNow('unknownColl', 'x', {}, 'test')).resolves.toBeUndefined()
      expect(logger.error).toHaveBeenCalledTimes(1)
      expect(spies.charUpdate).not.toHaveBeenCalled()
    })

    it('id가 문자열이 아니면 saveNow가 throw한다(Mongo _id 연산자 주입 차단)', async () => {
      const engine = makeEngine(spies, clock)

      await expect(
        engine.saveNow('characters', { $ne: '' } as unknown as string, { gold: 1 }, 'logout'),
      ).rejects.toThrow()
      expect(spies.charUpdate).not.toHaveBeenCalled()
    })

    it('prototype 키(__proto__) collection saveNow는 hasOwn 가드로 no-op(어댑터 오인 없음)', async () => {
      const logger = { error: vi.fn(), info: vi.fn() }
      const engine = makeEngine(spies, clock, logger)

      await expect(engine.saveNow('__proto__', 'x', {}, 'test')).resolves.toBeUndefined()
      expect(logger.error).toHaveBeenCalledTimes(1)
      expect(spies.charUpdate).not.toHaveBeenCalled()
    })
  })

  /**
   * 완료 프로토콜 연결 — 큐의 종결 통지가 tracker 반납으로 이어진다.
   *
   * 이 연결이 빠지면 스냅샷이 inProgress에 영구 잔류해 tracker가 무한 성장하고, 반대로 호출자
   * 옵션이 엔진 연결을 덮으면 반납 자체가 실행되지 않는다. 두 방향 모두 예외도 로그도 남기지
   * 않는 조용한 결함이라 연결 형태를 직접 고정한다.
   */
  describe('T2.3 — 완료 프로토콜 연결(onSettled → tracker.ack/discard)', () => {
    it('write 성공 시 tracker.ack을 checkout 엔트리로 정확히 1회 호출한다', async () => {
      const ackSpy = vi.spyOn(DirtyTracker.prototype, 'ack')
      // checkout이 내준 엔트리를 포착해 참조 동일성까지 단언한다 — 값 동등성만 보면 연결이
      // 엔트리를 재구성해 넘겨도 통과하는데, 그러면 tracker의 반납 가드가 영영 성립하지 않는다.
      const checkoutSpy = vi.spyOn(DirtyTracker.prototype, 'checkout')
      const engine = makeEngine(spies, clock)
      engine.markDirty('characters', 'c1', { gold: 10 })

      engine.start()
      clock.tick()
      await barrier()

      const checkedOut = checkoutSpy.mock.results.flatMap((r) =>
        r.type === 'return' ? [...r.value] : [],
      )
      expect(checkedOut).toHaveLength(1)
      expect(ackSpy).toHaveBeenCalledTimes(1)
      expect(ackSpy).toHaveBeenCalledWith(checkedOut[0])
      expect(ackSpy.mock.calls[0]?.[0]).toBe(checkedOut[0])
    })

    it('permanent 실패 시 tracker.discard를 호출한다(ack 아님)', async () => {
      const ackSpy = vi.spyOn(DirtyTracker.prototype, 'ack')
      const discardSpy = vi.spyOn(DirtyTracker.prototype, 'discard')
      const checkoutSpy = vi.spyOn(DirtyTracker.prototype, 'checkout')
      spies.charUpdate.mockRejectedValue(new DocumentNotFoundError('characters', 'c1'))
      const engine = makeEngine(spies, clock, { error: vi.fn(), info: vi.fn() })
      engine.markDirty('characters', 'c1', { gold: 10 })

      engine.start()
      clock.tick()
      await barrier()

      const checkedOut = checkoutSpy.mock.results.flatMap((r) =>
        r.type === 'return' ? [...r.value] : [],
      )
      expect(checkedOut).toHaveLength(1)
      expect(discardSpy).toHaveBeenCalledTimes(1)
      // 반납 가드가 참조 동일성이므로, 폐기 경로도 checkout이 내준 그 엔트리여야 한다.
      expect(discardSpy.mock.calls[0]?.[0]).toBe(checkedOut[0])
      expect(ackSpy).not.toHaveBeenCalled()
      // 폐기된 스냅샷은 복구되지 않으므로 조회 seam에도 보이지 않아야 한다.
      expect(engine.peekPending('characters', 'c1')).toBeUndefined()
    })

    /**
     * 호출자가 `onSettled`를 넘기면 엔진 연결이 덮여 반납이 실행되지 않고, 스냅샷이 inProgress에
     * 영구 잔류한다. 그 고장은 예외도 로그도 남기지 않으므로 런타임 무시가 아니라 타입으로 막는다
     * — `queueOptions`가 `Omit<AsyncWriteQueueOptions, 'onSettled'>`라 넘기는 것 자체가 컴파일
     * 에러다. 아래 단언이 그 형태를 고정한다(생성자 스프레드 순서는 같은 방어의 이중화다).
     */
    it('queueOptions는 onSettled를 받지 않는다(엔진 연결 보호)', () => {
      expectTypeOf<NonNullable<SaveEngineOptions['queueOptions']>>().not.toHaveProperty('onSettled')
      expectTypeOf<NonNullable<SaveEngineOptions['queueOptions']>>().toHaveProperty('sleep')
      expectTypeOf<NonNullable<SaveEngineOptions['queueOptions']>>().toHaveProperty('capacity')
    })
  })

  /**
   * pending 스냅샷 조회 seam — 재접속 hydrate가 아직 영속되지 않은 진행도를 보는 단일 입구다.
   *
   * 두 축을 고정한다 — (1) 조회처는 tracker 한 곳이고, (2) 반환값은 영속 경로와 같은 _id 정규화를
   * 거친다. 계약 근거는 `SaveEngine.peekPending` JSDoc이 기준이다.
   */
  describe('T3.2 — peekPending 조회 seam', () => {
    it('registry·inProgress 양쪽에 없는 키는 undefined를 반환한다(수명 계약상 DB가 최신)', () => {
      const engine = makeEngine(spies, clock)
      expect(engine.peekPending('characters', 'c1')).toBeUndefined()

      engine.markDirty('characters', 'c1', { gold: 1 })
      // 키는 collection·id 쌍이다 — 한쪽만 맞는 조회는 여전히 미보유다.
      expect(engine.peekPending('characters', 'c2')).toBeUndefined()
      expect(engine.peekPending('bankAccounts', 'c1')).toBeUndefined()
    })

    it('markDirty 직후 registry의 스냅샷을 반환한다', () => {
      const engine = makeEngine(spies, clock)
      engine.markDirty('characters', 'c1', { gold: 10, name: '타이' })
      expect(engine.peekPending('characters', 'c1')).toEqual({ gold: 10, name: '타이' })
    })

    it('같은 키를 재-mark하면 coalescing된 최신 스냅샷을 반환한다', () => {
      const engine = makeEngine(spies, clock)
      engine.markDirty('characters', 'c1', { gold: 1 })
      engine.markDirty('characters', 'c1', { gold: 2 })
      expect(engine.peekPending('characters', 'c1')).toEqual({ gold: 2 })
    })

    it('_id를 포함한 전체 문서 스냅샷은 _id를 벗겨 반환한다(flush가 $set할 값과 동일)', async () => {
      const engine = makeEngine(spies, clock)
      const snapshot = { _id: 'c1', gold: 10, name: '타이' }
      engine.markDirty('characters', 'c1', snapshot)

      const peeked = engine.peekPending('characters', 'c1')
      expect(peeked).toEqual({ gold: 10, name: '타이' })
      expect(peeked).not.toHaveProperty('_id')

      // 영속 경로와 같은 값임을 대조한다 — 두 경로가 각자 정규화하면 여기서 갈라진다.
      engine.start()
      clock.tick()
      await barrier()
      expect(spies.charUpdate).toHaveBeenCalledWith('c1', peeked)
    })

    /**
     * stripImmutableId의 identity 분기 — `_id`가 없으면 복제 없이 참조 그대로 돌려준다.
     *
     * `toBe`로 단언하는 것은 의도다. tracker가 스냅샷을 복제하지 않고 보관하므로 반환값이 라이브
     * 참조일 수 있고, peekPending JSDoc이 소비자에게 mutate 금지를 명시한다. 두 진술이 한 결정임을
     * 여기서 고정한다. (`null` 스냅샷이 "미보유"(undefined)와 구별되는 것도 같은 분기다 — 값 없음과
     * 키 없음은 다른 사건이다.)
     */
    it.each([
      ['_id 없는 객체', { gold: 10 }],
      ['문자열', '문자열'],
      ['숫자', 7],
      ['null', null],
    ])('%s 스냅샷은 참조 그대로 반환한다', (_label, snapshot) => {
      const engine = makeEngine(spies, clock)
      engine.markDirty('characters', 'k', snapshot)
      expect(engine.peekPending('characters', 'k')).toBe(snapshot)
    })

    /**
     * §8.6 — 반납 가드(참조 동일성)가 seam을 통과해서도 성립한다.
     *
     * K가 S1으로 in-flight인 동안 S2로 재-mark되고 다음 checkout이 S2를 이관하면, 뒤늦게 도착한
     * S1의 ack은 no-op이어야 한다. 이 가드가 없으면 아직 write되지 않은 S2가 tracker에서 사라져
     * hydrate가 그 진행도를 못 본다 — #124의 재발 경로다.
     */
    it('§8.6 — in-flight S1의 ack이 재-mark된 S2를 지우지 않는다(seam이 S2를 반환한다)', async () => {
      // write마다 gate를 쌓아 종결 시점을 테스트가 직접 연다(타이밍 경합 없음).
      const gates: Array<() => void> = []
      spies.charUpdate.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            gates.push(resolve)
          }),
      )
      const engine = makeEngine(spies, clock)

      engine.markDirty('characters', 'c1', { gold: 1 }) // S1
      engine.start()
      clock.tick()
      await barrier() // 워커가 S1을 in-flight로 가져가 hang

      engine.markDirty('characters', 'c1', { gold: 2 }) // S2 — in-flight 중 재-mark
      clock.tick()
      await barrier() // 두 번째 checkout이 S2를 inProgress로 이관(S1 엔트리를 덮는다)

      expect(engine.peekPending('characters', 'c1')).toEqual({ gold: 2 })

      // 단일 워커라 이 시점에 dispatch된 write는 S1 하나다 — gate가 실제로 잡혔는지 고정한다.
      // 없으면 아래 gates[n]?.()가 조용히 no-op이 되어 뒤따르는 단언이 vacuous하게 통과한다.
      expect(gates).toHaveLength(1)

      gates[0]?.() // S1 write 종결 → ack(S1)은 참조 불일치라 no-op
      await barrier()
      expect(engine.peekPending('characters', 'c1')).toEqual({ gold: 2 })

      // S1이 끝나야 워커가 S2를 가져간다.
      expect(gates).toHaveLength(2)
      gates[1]?.() // S2 write 종결 → ack(S2)는 참조 일치라 반납된다
      await barrier()
      expect(engine.peekPending('characters', 'c1')).toBeUndefined()
    })

    /**
     * T3.3 — 반환 타입 결정(플랜 OQ2)을 타입 단계에서 고정한다.
     *
     * collection별 타입 파라미터를 두지 않는다. 소비자(hydrate)가 characterPatchSchema로 런타임
     * 검증하므로, 검증되지 않은 컴파일 타임 단언을 이중으로 두면 둘이 어긋나도 타입 검사가 잡지
     * 못한다. save 계층이 collection 무지(agnostic)라는 기존 설계와도 일치한다.
     */
    it('공개 시그니처가 (collection: string, id: string) => unknown이다(OQ2 결정 고정)', () => {
      // 인스턴스 프로퍼티가 아니라 클래스 타입에서 메서드 타입을 꺼낸다 — 형제 타입 테스트
      // (queueOptions)와 같은 형태이고, 메서드를 수신자에서 떼어내는 lint 규칙도 피한다.
      expectTypeOf<SaveEngine['peekPending']>().returns.toBeUnknown()
      expectTypeOf<SaveEngine['peekPending']>().parameters.toEqualTypeOf<[string, string]>()
    })
  })

  describe('T5.3 — shutdown', () => {
    it('scheduler를 멈추고 남은 dirty를 강제 flush한 뒤 queue를 drain해 모든 write를 완료한다', async () => {
      const engine = makeEngine(spies, clock)
      engine.start()
      engine.markDirty('characters', 'c1', { gold: 7 })
      engine.markDirty('bankAccounts', 'b1', { gold: 12 })

      await engine.shutdown()

      expect(spies.charUpdate).toHaveBeenCalledWith('c1', { gold: 7 })
      expect(spies.bankUpdate).toHaveBeenCalledWith('b1', { gold: 12 })
      // scheduler가 정지돼 interval이 해제됐다.
      expect(clock.activeCount).toBe(0)
    })

    it('shutdown은 scheduler가 멈춘 뒤에도 잔여 dirty를 flush한다(주기 tick 없이)', async () => {
      const engine = makeEngine(spies, clock)
      engine.start()
      engine.markDirty('roomStates', '9', { roomId: 9, hp: 3 })

      await engine.shutdown()

      // clock.tick 없이도 shutdown의 직접 flush 경로로 dispatch됐다.
      expect(spies.worldUpsert).toHaveBeenCalledTimes(1)
      expect(spies.worldUpsert).toHaveBeenCalledWith({ roomId: 9, hp: 3 })
    })

    it('dirty가 없어도 shutdown은 안전하게 완료된다', async () => {
      const engine = makeEngine(spies, clock)
      engine.start()
      await expect(engine.shutdown()).resolves.toBeUndefined()
      expect(clock.activeCount).toBe(0)
    })
  })

  /**
   * 같은 키의 최신 스냅샷 보존(D17) — 엔진 조립 경로 회귀.
   *
   * 스케줄러는 checkout 뒤 enqueue 수락을 기다리지 않고 발사하므로, backpressure로 수락이 늦은
   * 이전 스냅샷이 그 사이 수락된 최신 스냅샷을 덮을 수 있다. 덮이면 저장소가 과거 값이 되고 최신
   * 엔트리는 종결 통지를 받지 못해 tracker inProgress에 남는다.
   *
   * tracker·queue 인스턴스는 엔진 내부라 프로토타입 스파이의 호출 컨텍스트로 꺼낸다(호출은 실제
   * 구현으로 통과시킨다).
   */
  describe('D17 — 같은 키 최신 스냅샷 보존', () => {
    /** 엔진 내부 tracker·queue를 스파이 컨텍스트로 꺼낸다. 둘 다 호출된 뒤에 부른다. */
    function internals(
      checkoutSpy: { mock: { contexts: unknown[] } },
      enqueueSpy: { mock: { contexts: unknown[] } },
    ): { tracker: DirtyTracker; queue: AsyncWriteQueue } {
      const tracker = checkoutSpy.mock.contexts[0]
      const queue = enqueueSpy.mock.contexts[0]
      if (!(tracker instanceof DirtyTracker) || !(queue instanceof AsyncWriteQueue)) {
        throw new Error('엔진 내부 인스턴스를 꺼내지 못했다')
      }
      return { tracker, queue }
    }

    it('용량 2: 수락 대기 중인 이전 스냅샷이 shutdown과 겹친 최신 스냅샷을 덮지 않는다', async () => {
      const checkoutSpy = vi.spyOn(DirtyTracker.prototype, 'checkout')
      const enqueueSpy = vi.spyOn(AsyncWriteQueue.prototype, 'enqueue')
      const store = new Map<string, unknown>()
      spies.charUpdate.mockImplementation((id, patch) => {
        store.set(id, patch)
        return Promise.resolve()
      })
      let openB0!: () => void
      const b0Gate = new Promise<void>((resolve) => {
        openB0 = resolve
      })
      let onB1Taken: (() => void) | null = null
      spies.bankUpdate.mockImplementation((id: string) => {
        if (id === 'b0') return b0Gate
        if (id === 'b1') onB1Taken?.()
        return Promise.resolve()
      })
      const engine = new SaveEngine(spies.charRepo, spies.bankRepo, spies.worldRepo, spies.objectRepo, NOOP_LOGGER, {
        clock,
        queueOptions: { sleep: immediate, capacity: 2 },
      })
      engine.start()

      engine.markDirty('bankAccounts', 'b0', { gold: 0 })
      clock.tick()
      await barrier() // b0이 in-flight로 게이트에 걸린다
      engine.markDirty('bankAccounts', 'b1', { gold: 1 })
      engine.markDirty('bankAccounts', 'b2', { gold: 2 })
      clock.tick()
      await barrier() // pending {b1, b2} = capacity
      engine.markDirty('characters', 'c1', { gold: 100 }) // 이전 스냅샷
      clock.tick()
      await barrier() // c1 이전 스냅샷은 수락 대기(tick flush가 블록된다)

      // 워커가 b1을 가져가는 순간 c1 이전 스냅샷이 깨우기 신호를 받는다. 그 직후(아직 실행되기
      // 전) 최신 스냅샷을 마킹하고 shutdown을 겹치면 shutdown의 직접 flush가 빈 슬롯을 먼저 차지한다.
      // 콜백 안에서 채우는 값이라 제어 흐름 분석이 null로 좁히지 않도록 홀더 객체에 담는다.
      const overlapped: { shutdown: Promise<void> | null } = { shutdown: null }
      onB1Taken = () => {
        onB1Taken = null
        engine.markDirty('characters', 'c1', { gold: 200 })
        overlapped.shutdown = engine.shutdown()
      }
      openB0()
      for (let i = 0; i < 5 && overlapped.shutdown === null; i += 1) await barrier()
      expect(overlapped.shutdown).not.toBeNull()
      await overlapped.shutdown

      const { tracker, queue } = internals(checkoutSpy, enqueueSpy)
      expect(store.get('c1')).toEqual({ gold: 200 })
      expect(spies.charUpdate).not.toHaveBeenCalledWith('c1', { gold: 100 })
      expect(engine.peekPending('characters', 'c1')).toBeUndefined()
      expect(tracker.inProgressSize).toBe(0)
      expect(queue.pendingSize).toBe(0)
    })

    it('용량 1: 별개 키 3건이 수락 대기인 동안 가운데 키의 이전 엔트리가 superseded로 끝나도 나머지가 저장되고 종료 시 모두 소진된다', async () => {
      const checkoutSpy = vi.spyOn(DirtyTracker.prototype, 'checkout')
      const enqueueSpy = vi.spyOn(AsyncWriteQueue.prototype, 'enqueue')
      const store = new Map<string, unknown>()
      spies.charUpdate.mockImplementation((id, patch) => {
        store.set(id, patch)
        return Promise.resolve()
      })
      let openB0!: () => void
      const b0Gate = new Promise<void>((resolve) => {
        openB0 = resolve
      })
      spies.bankUpdate.mockImplementation((id: string) => (id === 'b0' ? b0Gate : Promise.resolve()))
      const engine = new SaveEngine(spies.charRepo, spies.bankRepo, spies.worldRepo, spies.objectRepo, NOOP_LOGGER, {
        clock,
        queueOptions: { sleep: immediate, capacity: 1 },
      })
      engine.start()

      engine.markDirty('bankAccounts', 'b0', { gold: 0 })
      clock.tick()
      await barrier() // b0 in-flight(게이트)
      engine.markDirty('bankAccounts', 'f', { gold: 1 })
      clock.tick()
      await barrier() // pending {f} = capacity
      engine.markDirty('characters', 'a', { gold: 1 })
      engine.markDirty('characters', 'm', { gold: 10 }) // 가운데 키의 이전 스냅샷
      engine.markDirty('characters', 'c', { gold: 3 })
      clock.tick()
      await barrier() // a, m(이전), c가 모두 수락 대기
      const { tracker, queue } = internals(checkoutSpy, enqueueSpy)
      expect(queue.awaitingAcceptanceCount).toBe(3)

      // saveNow의 queue.evict가 f를 pending에서 빼며 a를 깨운다. a가 실행되기 전에 m 최신을
      // 마킹·flush(shutdown)해 m 최신이 슬롯을 먼저 차지하게 한다 — a는 다시 잠든다.
      const saveP = engine.saveNow('bankAccounts', 'f', { gold: 1 }, 'test')
      engine.markDirty('characters', 'm', { gold: 20 })
      const shutdownP = engine.shutdown()
      openB0()
      await Promise.all([saveP, shutdownP])

      expect(store.get('m')).toEqual({ gold: 20 })
      expect(spies.charUpdate).not.toHaveBeenCalledWith('m', { gold: 10 })
      expect(store.get('a')).toEqual({ gold: 1 })
      expect(store.get('c')).toEqual({ gold: 3 })
      expect(queue.pendingSize).toBe(0)
      expect(queue.waiterCount).toBe(0)
      expect(queue.awaitingAcceptanceCount).toBe(0)
      expect(tracker.inProgressSize).toBe(0)
    })

    it('재시도 소진 엔트리는 기존대로 discarded로 통지돼 tracker에서 반납된다', async () => {
      const discardSpy = vi.spyOn(DirtyTracker.prototype, 'discard')
      const checkoutSpy = vi.spyOn(DirtyTracker.prototype, 'checkout')
      spies.charUpdate.mockRejectedValue(new Error('일시 장애'))
      const engine = makeEngine(spies, clock, { error: vi.fn(), info: vi.fn() })
      engine.markDirty('characters', 'c1', { gold: 10 })

      await engine.shutdown()

      const checkedOut = checkoutSpy.mock.results.flatMap((r) =>
        r.type === 'return' ? [...r.value] : [],
      )
      expect(spies.charUpdate).toHaveBeenCalledTimes(4) // 1 + MAX_RETRIES
      expect(discardSpy).toHaveBeenCalledTimes(1)
      expect(discardSpy.mock.calls[0]?.[0]).toBe(checkedOut[0])
      expect(engine.peekPending('characters', 'c1')).toBeUndefined()
    })
  })

  describe('objects 라우트 — upsert·툼스톤 단일 키', () => {
    const bookDoc = (id: string, shotscur = 0): ObjectInstance =>
      makeObjectInstance({ _id: id, shotscur })

    /** objects 어댑터를 메모리 저장소로 연결한다 — 최종 영속 상태를 단정하기 위해서다. */
    function wireObjectStore(initial: readonly ObjectInstance[] = []): Map<string, unknown> {
      const store = new Map<string, unknown>(initial.map((doc) => [doc._id, doc]))
      spies.objectUpsert.mockImplementation((doc) => {
        const parsed = objectSchema.parse(doc)
        store.set(parsed._id, parsed)
        return Promise.resolve()
      })
      spies.objectDelete.mockImplementation((id) => {
        store.delete(id)
        return Promise.resolve()
      })
      return store
    }

    it('툼스톤 스냅샷은 deleteIfExists(id)로 dispatch한다', async () => {
      const engine = makeEngine(spies, clock)
      engine.markDirty('objects', 'obj-1', tombstone('obj-1'))

      engine.start()
      clock.tick()
      await barrier()

      expect(spies.objectDelete).toHaveBeenCalledTimes(1)
      expect(spies.objectDelete).toHaveBeenCalledWith('obj-1')
      expect(spies.objectUpsert).not.toHaveBeenCalled()
    })

    it('문서 스냅샷은 upsert(문서 전체, _id 포함)로 dispatch한다', async () => {
      const engine = makeEngine(spies, clock)
      const doc = bookDoc('obj-1')
      engine.markDirty('objects', 'obj-1', doc)

      engine.start()
      clock.tick()
      await barrier()

      expect(spies.objectUpsert).toHaveBeenCalledTimes(1)
      expect(spies.objectUpsert).toHaveBeenCalledWith(doc)
      expect(spies.objectDelete).not.toHaveBeenCalled()
    })

    it('markObjectDirty·markObjectDeleted seam이 실 엔진 라우트를 관통한다', async () => {
      // 실 seam을 통과시켜 프로덕션이 실제로 흘리는 형태(컬렉션 리터럴·스냅샷)로 연결을 검증한다
      // — 직접 markDirty에 넣으면 seam과 dispatch 키가 어긋나도 검출되지 않는다.
      const engine = makeEngine(spies, clock)
      const markObjectDirty = createMarkObjectDirty((c, i, snap) => engine.markDirty(c, i, snap))
      const markObjectDeleted = createMarkObjectDeleted((c, i, snap) =>
        engine.markDirtyRelocating(c, i, snap),
      )

      markObjectDirty(bookDoc('obj-1'))
      markObjectDeleted('obj-2')
      await engine.shutdown()

      expect(spies.objectUpsert).toHaveBeenCalledWith(bookDoc('obj-1'))
      expect(spies.objectDelete).toHaveBeenCalledWith('obj-2')
    })

    it('같은 id upsert→delete→upsert를 한 flush로 내보내면 마지막 문서만 남는다(마지막 마킹 승리)', async () => {
      const store = wireObjectStore()
      const engine = makeEngine(spies, clock)
      engine.markDirty('objects', 'obj-1', bookDoc('obj-1', 1))
      engine.markDirtyRelocating('objects', 'obj-1', tombstone('obj-1'))
      engine.markDirty('objects', 'obj-1', bookDoc('obj-1', 3))

      await engine.shutdown()

      expect(store.get('obj-1')).toEqual(bookDoc('obj-1', 3))
      expect(spies.objectDelete).not.toHaveBeenCalled()
    })

    it('같은 id upsert→delete→upsert가 flush를 건너도 마지막 문서가 남는다', async () => {
      const store = wireObjectStore()
      const engine = makeEngine(spies, clock)
      engine.start()
      engine.markDirty('objects', 'obj-1', bookDoc('obj-1', 1))
      clock.tick()
      engine.markDirtyRelocating('objects', 'obj-1', tombstone('obj-1'))
      clock.tick()
      engine.markDirty('objects', 'obj-1', bookDoc('obj-1', 3))

      await engine.shutdown()

      expect(store.get('obj-1')).toEqual(bookDoc('obj-1', 3))
    })

    it('upsert→delete(미영속)는 문서 없이 오류 없이 끝난다', async () => {
      const store = wireObjectStore()
      const logger = { error: vi.fn(), info: vi.fn() }
      const engine = makeEngine(spies, clock, logger)
      engine.markDirty('objects', 'obj-1', bookDoc('obj-1'))
      engine.markDirtyRelocating('objects', 'obj-1', tombstone('obj-1'))

      await engine.shutdown()

      expect(spies.objectUpsert).not.toHaveBeenCalled()
      expect(spies.objectDelete).toHaveBeenCalledWith('obj-1')
      expect(store.has('obj-1')).toBe(false)
      expect(logger.error).not.toHaveBeenCalled()
      expect(engine.peekPendingObjects()).toEqual([])
    })

    it('같은 id를 여러 번 툼스톤 마킹해도 coalescing으로 deleteIfExists가 1회만 호출된다', async () => {
      const engine = makeEngine(spies, clock)
      engine.markDirtyRelocating('objects', 'obj-1', tombstone('obj-1'))
      engine.markDirtyRelocating('objects', 'obj-1', tombstone('obj-1'))

      await engine.shutdown()

      expect(spies.objectDelete).toHaveBeenCalledTimes(1)
    })

    it('순서(기존 계약): characters mark 후 툼스톤 mark를 같은 flush로 내보내면 updateById가 deleteIfExists보다 먼저다', async () => {
      const engine = makeEngine(spies, clock)
      engine.markDirty('characters', 'char-1', { spells: [1] })
      engine.markDirtyRelocating('objects', 'obj-1', tombstone('obj-1'))

      await engine.shutdown()

      const charOrder = spies.charUpdate.mock.invocationCallOrder[0] ?? Infinity
      const deleteOrder = spies.objectDelete.mock.invocationCallOrder[0] ?? -Infinity
      expect(charOrder).toBeLessThan(deleteOrder)
    })

    it('순서(§3.7 tracker 대기): 비법서 upsert 대기 중 캐릭터→툼스톤 마킹이면 character → delete이고 upsert는 없다', async () => {
      const calls: string[] = []
      spies.charUpdate.mockImplementation(() => {
        calls.push('character')
        return Promise.resolve()
      })
      spies.objectDelete.mockImplementation(() => {
        calls.push('delete')
        return Promise.resolve()
      })
      spies.objectUpsert.mockImplementation(() => {
        calls.push('upsert')
        return Promise.resolve()
      })
      const engine = makeEngine(spies, clock)
      const markObjectDeleted = createMarkObjectDeleted((c, i, snap) =>
        engine.markDirtyRelocating(c, i, snap),
      )
      // 줍기로 비법서 upsert가 먼저 tracker에 들어와 있다(캐릭터 키보다 앞자리).
      engine.markDirty('objects', 'book-1', bookDoc('book-1'))
      engine.markDirty('characters', 'char-1', { spells: [1] })
      markObjectDeleted('book-1')

      await engine.shutdown()

      expect(calls).toEqual(['character', 'delete'])
    })

    it('실패 격리: 삭제가 재시도 소진돼도 characters write는 커밋되고 워커가 살아 다음 job을 처리한다', async () => {
      spies.objectDelete.mockRejectedValue(new Error('네트워크 일시 실패'))
      const logger = { error: vi.fn(), info: vi.fn() }
      const engine = makeEngine(spies, clock, logger)

      engine.markDirty('characters', 'char-1', { spells: [1] })
      engine.markDirtyRelocating('objects', 'obj-1', tombstone('obj-1'))
      engine.start()
      clock.tick()
      await barrier()

      expect(spies.charUpdate).toHaveBeenCalledWith('char-1', { spells: [1] })
      expect(spies.objectDelete).toHaveBeenCalledTimes(4) // 1 + MAX_RETRIES
      expect(logger.error).toHaveBeenCalledTimes(1)

      engine.markDirty('bankAccounts', 'bank-1', { gold: 5 })
      clock.tick()
      await barrier()
      expect(spies.bankUpdate).toHaveBeenCalledWith('bank-1', { gold: 5 })
    })

    it('saveNow(objects)는 evict-before-write 계약을 따른다(주기 flush가 같은 키를 재-dispatch하지 않는다)', async () => {
      const engine = makeEngine(spies, clock)

      engine.markDirty('objects', 'obj-1', bookDoc('obj-1'))
      await engine.saveNow('objects', 'obj-1', tombstone('obj-1'), 'study')
      await engine.shutdown()

      expect(spies.objectDelete).toHaveBeenCalledTimes(1)
      expect(spies.objectUpsert).not.toHaveBeenCalled()
    })

    it('saveNow(objects) 실패는 rethrow하고 reason을 실패 로그에 담는다(fail-loud)', async () => {
      spies.objectUpsert.mockRejectedValue(new Error('쓰기 실패'))
      const logger = { error: vi.fn(), info: vi.fn() }
      const engine = makeEngine(spies, clock, logger)

      await expect(engine.saveNow('objects', 'obj-1', bookDoc('obj-1'), 'pickup')).rejects.toThrow(
        '쓰기 실패',
      )
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ collection: 'objects', id: 'obj-1', reason: 'pickup' }),
        expect.any(String),
      )
    })

    it('engine.markDirtyRelocating은 peekPending으로 즉시 보이는 툼스톤을 남긴다', () => {
      const engine = makeEngine(spies, clock)
      engine.markDirty('objects', 'obj-1', bookDoc('obj-1'))

      engine.markDirtyRelocating('objects', 'obj-1', tombstone('obj-1'))

      expect(engine.peekPending('objects', 'obj-1')).toEqual({ deleted: true })
      expect(engine.peekPendingObjects()).toEqual([{ _id: 'obj-1', deleted: true }])
    })
  })

  /**
   * 순서 관측 회귀 — 같은 objects 키의 낡은 엔트리가 최신을 덮지 않는다(D17 × objects 라우트).
   *
   * 용량 2 큐에서 진행 중 write를 게이트로 막고 다른 쓰기로 큐를 채워, 이전 엔트리가 수락 대기에
   * 걸리게 한다. 워커가 슬롯을 비우며 그 대기자를 깨우는 순간(아직 실행 전) 최신 엔트리를 마킹하고
   * shutdown을 겹치면, shutdown의 직접 flush가 빈 슬롯을 먼저 차지한다. 단정은 최종 값만이 아니라
   * 수락·종결 통지 순서와 어댑터 호출 로그로 한다.
   */
  describe('objects 라우트 — 순서 관측 회귀(낡은 엔트리 superseded)', () => {
    interface Observed {
      readonly engine: SaveEngine
      readonly events: string[]
      readonly store: Map<string, unknown>
      readonly overlap: (latest: unknown) => Promise<void>
      readonly internals: () => { tracker: DirtyTracker; queue: AsyncWriteQueue }
    }

    /** 스냅샷을 로그 라벨로 바꾼다(툼스톤/문서 + shotscur). */
    function label(snapshot: unknown): string {
      const tomb = objectTombstoneSchema.safeParse(snapshot)
      if (tomb.success) return 'tombstone'
      const doc = objectSchema.safeParse(snapshot)
      return doc.success ? `upsert#${doc.data.shotscur}` : 'other'
    }

    /**
     * 비법서 이전 엔트리(`previous`)가 수락 대기에 걸린 상태를 만든다. `overlap(latest)`는 워커가 b1을
     * 가져가는 순간 최신 엔트리를 마킹하고 shutdown을 겹친 뒤 그 shutdown을 기다린다.
     */
    async function setup(
      previous: unknown,
      markLatest: (engine: SaveEngine, snapshot: unknown) => void,
      seed: readonly ObjectInstance[],
    ): Promise<Observed> {
      const checkoutSpy = vi.spyOn(DirtyTracker.prototype, 'checkout')
      const events: string[] = []
      const enqueueSpy = vi.spyOn(AsyncWriteQueue.prototype, 'enqueue')
      // 수락은 큐 내부 accept 시점에 동기로 기록한다 — enqueue 프라미스 해소는 마이크로태스크만큼
      // 늦어 수락 순서를 왜곡한다. superseded는 엔진 settle 통지 시점에 기록한다.
      const queueProto = AsyncWriteQueue.prototype as unknown as {
        accept(key: string, job: DirtyEntry): void
      }
      const originalAccept = queueProto.accept
      vi.spyOn(queueProto, 'accept').mockImplementation(function (
        this: AsyncWriteQueue,
        key: string,
        job: DirtyEntry,
      ) {
        if (job.collection === 'objects') events.push(`accepted:${label(job.snapshot)}`)
        originalAccept.call(this, key, job)
      })
      const engineProto = SaveEngine.prototype as unknown as {
        settle(entry: DirtyEntry, outcome: WriteOutcome): void
      }
      const originalSettle = engineProto.settle
      vi.spyOn(engineProto, 'settle').mockImplementation(function (
        this: SaveEngine,
        entry: DirtyEntry,
        outcome: WriteOutcome,
      ) {
        if (outcome === 'superseded' && entry.collection === 'objects') {
          events.push(`superseded:${label(entry.snapshot)}`)
        }
        originalSettle.call(this, entry, outcome)
      })

      const store = new Map<string, unknown>(seed.map((doc) => [doc._id, doc]))
      spies.objectUpsert.mockImplementation((doc) => {
        const parsed = objectSchema.parse(doc)
        events.push(`write:upsert#${parsed.shotscur}`)
        store.set(parsed._id, parsed)
        return Promise.resolve()
      })
      spies.objectDelete.mockImplementation((id) => {
        events.push('write:delete')
        store.delete(id)
        return Promise.resolve()
      })
      let openB0!: () => void
      const b0Gate = new Promise<void>((resolve) => {
        openB0 = resolve
      })
      let onB1Taken: (() => void) | null = null
      spies.bankUpdate.mockImplementation((id: string) => {
        if (id === 'b0') return b0Gate
        if (id === 'b1') onB1Taken?.()
        return Promise.resolve()
      })
      const engine = new SaveEngine(
        spies.charRepo,
        spies.bankRepo,
        spies.worldRepo,
        spies.objectRepo,
        NOOP_LOGGER,
        { clock, queueOptions: { sleep: immediate, capacity: 2 } },
      )
      engine.start()

      engine.markDirty('bankAccounts', 'b0', { gold: 0 })
      clock.tick()
      await barrier() // b0 in-flight(게이트)
      engine.markDirty('bankAccounts', 'b1', { gold: 1 })
      engine.markDirty('bankAccounts', 'b2', { gold: 2 })
      clock.tick()
      await barrier() // pending {b1, b2} = capacity
      engine.markDirty('objects', 'book-1', previous)
      clock.tick()
      await barrier() // 비법서 이전 엔트리는 수락 대기

      const overlap = async (latest: unknown): Promise<void> => {
        const overlapped: { shutdown: Promise<void> | null } = { shutdown: null }
        onB1Taken = () => {
          onB1Taken = null
          markLatest(engine, latest)
          overlapped.shutdown = engine.shutdown()
        }
        openB0()
        for (let i = 0; i < 5 && overlapped.shutdown === null; i += 1) await barrier()
        expect(overlapped.shutdown).not.toBeNull()
        await overlapped.shutdown
      }
      const internals = (): { tracker: DirtyTracker; queue: AsyncWriteQueue } => {
        const tracker = checkoutSpy.mock.contexts[0]
        const queue = enqueueSpy.mock.contexts[0]
        if (!(tracker instanceof DirtyTracker) || !(queue instanceof AsyncWriteQueue)) {
          throw new Error('엔진 내부 인스턴스를 꺼내지 못했다')
        }
        return { tracker, queue }
      }
      return { engine, events, store, overlap, internals }
    }

    it('이전 upsert 수락 대기 + 최신 툼스톤: 툼스톤이 먼저 수락되고 upsert는 superseded·미호출, 비법서가 남지 않는다', async () => {
      const h = await setup(
        makeObjectInstance({ _id: 'book-1', shotscur: 1 }),
        (engine, snap) => engine.markDirtyRelocating('objects', 'book-1', snap),
        [makeObjectInstance({ _id: 'book-1', shotscur: 0 })],
      )

      await h.overlap(tombstone('book-1'))

      const objectEvents = h.events.filter((e) => !e.startsWith('write:'))
      expect(objectEvents).toEqual(['accepted:tombstone', 'superseded:upsert#1'])
      expect(h.events).toContain('write:delete')
      expect(spies.objectUpsert).not.toHaveBeenCalled()
      expect(h.store.has('book-1')).toBe(false)
      expect(h.engine.peekPendingObjects()).not.toContainEqual(
        expect.objectContaining({ _id: 'book-1' }),
      )
      expect(h.internals().tracker.inProgressSize).toBe(0)
      expect(h.internals().queue.pendingSize).toBe(0)
    })

    it('역방향 — 이전 툼스톤 수락 대기 + 최신 upsert: upsert가 먼저 수락되고 툼스톤은 superseded·delete 미호출, 최신 문서가 남는다', async () => {
      const latest = makeObjectInstance({ _id: 'book-1', shotscur: 5 })
      const h = await setup(
        tombstone('book-1'),
        (engine, snap) => engine.markDirty('objects', 'book-1', snap),
        [makeObjectInstance({ _id: 'book-1', shotscur: 0 })],
      )

      await h.overlap(latest)

      const objectEvents = h.events.filter((e) => !e.startsWith('write:'))
      expect(objectEvents).toEqual(['accepted:upsert#5', 'superseded:tombstone'])
      expect(spies.objectDelete).not.toHaveBeenCalled()
      expect(spies.objectUpsert).toHaveBeenCalledTimes(1)
      expect(h.store.get('book-1')).toEqual(latest)
      expect(h.engine.peekPendingObjects()).toEqual([])
      expect(h.internals().tracker.inProgressSize).toBe(0)
    })
  })

  describe('peekPendingObjects — objects 라우트 미영속 스냅샷(id당 1건, registry 우선)', () => {
    /** 첫 objects write를 게이트로 막아 진행 중(inProgress) 상태를 만든다. */
    function gateFirstObjectWrite(): () => void {
      let open!: () => void
      const gate = new Promise<void>((resolve) => {
        open = resolve
      })
      spies.objectUpsert.mockImplementationOnce(() => gate)
      spies.objectDelete.mockImplementationOnce(() => gate)
      return open
    }

    it('미영속 objects가 없으면 빈 배열이다(다른 collection은 세지 않는다)', () => {
      const engine = makeEngine(spies, clock)
      engine.markDirty('characters', 'c1', { gold: 1 })

      expect(engine.peekPendingObjects()).toEqual([])
    })

    it('진행 중 upsert + tracker 툼스톤이면 툼스톤 1건을 돌려준다', async () => {
      const open = gateFirstObjectWrite()
      const engine = makeEngine(spies, clock)
      engine.start()
      engine.markDirty('objects', 'book-1', makeObjectInstance({ _id: 'book-1' }))
      clock.tick()
      await barrier() // upsert 진행 중
      engine.markDirtyRelocating('objects', 'book-1', tombstone('book-1'))

      expect(engine.peekPendingObjects()).toEqual([{ _id: 'book-1', deleted: true }])

      open()
      await engine.shutdown()
    })

    it('진행 중 툼스톤 + tracker upsert이면 문서 1건을 돌려준다', async () => {
      const open = gateFirstObjectWrite()
      const engine = makeEngine(spies, clock)
      const latest = makeObjectInstance({ _id: 'book-1', shotscur: 4 })
      engine.start()
      engine.markDirtyRelocating('objects', 'book-1', tombstone('book-1'))
      clock.tick()
      await barrier() // 툼스톤 진행 중
      engine.markDirty('objects', 'book-1', latest)

      expect(engine.peekPendingObjects()).toEqual([latest])

      open()
      await engine.shutdown()
    })

    it('여러 id는 각각 1건씩 돌려준다', () => {
      const engine = makeEngine(spies, clock)
      engine.markDirty('objects', 'a', makeObjectInstance({ _id: 'a' }))
      engine.markDirtyRelocating('objects', 'b', tombstone('b'))

      const pending = engine.peekPendingObjects()
      expect(pending).toHaveLength(2)
      expect(pending).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ _id: 'a', schemaVersion: 2 }),
          { _id: 'b', deleted: true },
        ]),
      )
    })

    it('objects 키에 문서도 툼스톤도 아닌 스냅샷이 있어도 던지지 않고 원시 스냅샷을 그대로 돌려준다(검증은 소비 지점 몫)', () => {
      const engine = makeEngine(spies, clock)
      const good = makeObjectInstance({ _id: 'good' })
      engine.markDirty('objects', 'bad', { _id: 'bad', junk: true })
      engine.markDirty('objects', 'good', good)

      const pending = engine.peekPendingObjects()
      expect(pending).toHaveLength(2)
      expect(pending).toEqual(expect.arrayContaining([{ _id: 'bad', junk: true }, good]))
    })
  })
})
