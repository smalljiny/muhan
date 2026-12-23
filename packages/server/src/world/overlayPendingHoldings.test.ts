import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'
import { objectSchema, objectTombstoneSchema, type ObjectInstance, type ObjectOwner } from 'shared'
import { overlayPendingBankHoldings } from '../bank/bankVault.js'
import { compareInventoryOrder } from '../items/inventoryOrder.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { overlayPendingObjects } from './overlayPendingObjects.js'

/**
 * 저장 대기 물건 겹치기의 공용 규칙 — 접속(`overlayPendingObjects`)과 은행(`overlayPendingBankHoldings`)이
 * 같은 규칙을 따르는지 두 공개 함수를 통해 본다.
 *
 * 결과를 바꿀 수 없는 문서(집합에 없는 id이고 주인이 다른 주체)는 전체 스키마로 검증하지 않는다. 검증 여부는 시간이
 * 아니라 문서 스키마만 읽는 필드(`weight`)의 접근 횟수로 센다 — 어떤 스키마 함수를 부르는지에 매이지 않는다.
 */
type LogFn = (context: Record<string, unknown>, message: string) => void

interface OverlaySubject {
  readonly label: string
  readonly overlay: (
    stored: readonly ObjectInstance[],
    pending: ReadonlyArray<unknown>,
    ownerId: string,
    logger: { warn: LogFn; error: LogFn },
  ) => ObjectInstance[]
  /** 읽는 주체. */
  readonly reader: ObjectOwner
  /** 같은 id 문자열을 쓰는 다른 종류의 주인 — 종류까지 견주는지 본다. */
  readonly otherKind: ObjectOwner
  /** 같은 종류의 다른 주인. */
  readonly otherId: ObjectOwner
  readonly logContext: Record<string, unknown>
  readonly logMessage: string
}

const READER_ID = 'reader-1'

const SUBJECTS: readonly OverlaySubject[] = [
  {
    label: 'overlayPendingObjects',
    overlay: overlayPendingObjects,
    reader: { type: 'character', id: READER_ID },
    otherKind: { type: 'bank', id: READER_ID },
    otherId: { type: 'character', id: 'other-1' },
    logContext: { characterId: READER_ID },
    logMessage: 'hydrate: pending objects 스냅샷 검증 실패 — 그 건만 건너뛴다',
  },
  {
    label: 'overlayPendingBankHoldings',
    overlay: overlayPendingBankHoldings,
    reader: { type: 'bank', id: READER_ID },
    otherKind: { type: 'character', id: READER_ID },
    otherId: { type: 'bank', id: 'other-1' },
    logContext: { bankAccountId: READER_ID },
    logMessage: 'bank vault: pending objects 스냅샷 검증 실패 — 그 건만 건너뛴다',
  },
]

function makeLogger() {
  return { warn: vi.fn<LogFn>(), error: vi.fn<LogFn>() }
}

function doc(
  id: string,
  owner: ObjectOwner,
  overrides: Partial<ObjectInstance> = {},
): ObjectInstance {
  return makeObjectInstance({ _id: id, owner, ...overrides })
}

/** 문서 스키마가 `weight`를 읽을 때마다 `onRead`를 부르는 원시 문서. */
function watched(source: ObjectInstance, onRead: () => void): unknown {
  return Object.defineProperty({ ...source }, 'weight', {
    enumerable: true,
    get: () => {
      onRead()
      return source.weight
    },
  })
}

const ids = (objects: readonly ObjectInstance[]): string[] => objects.map((o) => o._id)

describe.each(SUBJECTS)('저장 대기 물건 겹치기 — $label', (subject) => {
  const { overlay, reader, otherKind, otherId } = subject

  describe('검증하지 않는 문서', () => {
    it('다른 주체의 문서는 몇 건이든 전체 스키마로 검증하지 않는다', () => {
      const onRead = vi.fn()
      const pending = Array.from({ length: 50 }, (_, i) =>
        watched(doc(`x-${i}`, i % 2 === 0 ? otherKind : otherId), onRead),
      )

      const result = overlay([doc('a', reader)], pending, READER_ID, makeLogger())

      expect(result).toEqual([doc('a', reader)])
      expect(onRead).not.toHaveBeenCalled()
    })

    it('다른 주체의 손상된 문서는 로그 없이 건너뛴다', () => {
      const logger = makeLogger()
      const pending = [
        { _id: 'x-1', owner: otherKind, junk: true },
        { _id: 'x-2', owner: otherId },
        // 스키마에 없는 종류여도 종류와 id가 문자열이면 다른 주체다.
        { _id: 'x-3', owner: { type: 'room', id: READER_ID } },
      ]

      const result = overlay([doc('a', reader)], pending, READER_ID, logger)

      expect(result).toEqual([doc('a', reader)])
      expect(logger.error).not.toHaveBeenCalled()
    })
  })

  describe('검증하는 문서', () => {
    it('읽는 주체의 문서는 검증하고 더한다', () => {
      const onRead = vi.fn()

      const result = overlay([], [watched(doc('a', reader), onRead)], READER_ID, makeLogger())

      expect(result).toEqual([doc('a', reader)])
      expect(onRead).toHaveBeenCalled()
    })

    it.each([
      ['다른 종류의 주인', otherKind],
      ['같은 종류의 다른 주인', otherId],
    ])('저장된 집합에 있는 id의 문서는 검증하고 뺀다 — %s', (_name, owner) => {
      const onRead = vi.fn()

      const result = overlay(
        [doc('a', reader), doc('b', reader)],
        [watched(doc('a', owner), onRead)],
        READER_ID,
        makeLogger(),
      )

      expect(ids(result)).toEqual(['b'])
      expect(onRead).toHaveBeenCalled()
    })

    it('저장된 집합에 있는 id의 손상된 문서는 주인이 달라도 로그를 남기고 저장된 값을 둔다', () => {
      const logger = makeLogger()

      const result = overlay(
        [doc('a', reader)],
        [{ _id: 'a', owner: otherId, junk: true }],
        READER_ID,
        logger,
      )

      expect(result).toEqual([doc('a', reader)])
      expect(logger.error).toHaveBeenCalledTimes(1)
    })

    it('같은 id가 앞에서 더해졌으면 뒤에 온 다른 주체의 문서도 검증하고 뺀다', () => {
      const onRead = vi.fn()

      const result = overlay(
        [],
        [doc('a', reader), watched(doc('a', otherId), onRead)],
        READER_ID,
        makeLogger(),
      )

      expect(result).toEqual([])
      expect(onRead).toHaveBeenCalled()
    })

    it('다른 주체의 문서를 건너뛴 뒤 같은 id가 읽는 주체의 것으로 오면 더한다', () => {
      const result = overlay([], [doc('a', otherId), doc('a', reader)], READER_ID, makeLogger())

      expect(result).toEqual([doc('a', reader)])
    })

    it('읽는 주체의 손상된 문서는 로그 한 건을 남긴다', () => {
      const logger = makeLogger()

      expect(overlay([], [{ _id: 'a', owner: reader }], READER_ID, logger)).toEqual([])

      expect(logger.error).toHaveBeenCalledTimes(1)
      expect(logger.error).toHaveBeenCalledWith(
        { ...subject.logContext, issues: expect.any(Array) as unknown },
        subject.logMessage,
      )
    })

    it.each<[string, unknown]>([
      ['null', null],
      ['undefined', undefined],
      ['문자열', 'x'],
      ['숫자', 7],
      ['배열', [{ _id: 'x', owner: { type: 'room', id: 'r' } }]],
      ['빈 객체', {}],
      ['owner 없음', { _id: 'x', junk: true }],
      ['owner가 null', { _id: 'x', owner: null }],
      ['owner가 문자열', { _id: 'x', owner: 'other-1' }],
      ['owner가 배열', { _id: 'x', owner: ['bank', 'other-1'] }],
      ['owner.type이 문자열이 아님', { _id: 'x', owner: { type: 1, id: 'other-1' } }],
      ['owner.id가 문자열이 아님', { _id: 'x', owner: { type: 'bank', id: 1 } }],
      ['owner.id 없음', { _id: 'x', owner: { type: 'bank' } }],
      ['_id가 문자열이 아님', { _id: 1, owner: { type: 'bank', id: 'other-1' } }],
      ['_id 없음', { owner: { type: 'bank', id: 'other-1' } }],
    ])('주인이나 id를 알 수 없는 값은 로그 한 건을 남기고 건너뛴다 — %s', (_name, snapshot) => {
      const logger = makeLogger()

      const result = overlay([doc('a', reader)], [snapshot], READER_ID, logger)

      expect(result).toEqual([doc('a', reader)])
      expect(logger.error).toHaveBeenCalledTimes(1)
      expect(logger.error).toHaveBeenCalledWith(
        { ...subject.logContext, issues: expect.any(Array) as unknown },
        subject.logMessage,
      )
    })
  })
})

/** 참조 구현 — 모든 대기 문서를 전체 스키마로 검증하는 예전 규칙. */
function overlayByValidatingAll(
  stored: readonly ObjectInstance[],
  pending: ReadonlyArray<unknown>,
  reader: ObjectOwner,
): ObjectInstance[] {
  const byId = new Map(stored.map((obj) => [obj._id, obj]))
  for (const snapshot of pending) {
    const tombstone = objectTombstoneSchema.safeParse(snapshot)
    if (tombstone.success) {
      byId.delete(tombstone.data._id)
      continue
    }
    const parsed = objectSchema.safeParse(snapshot)
    if (!parsed.success) continue
    const { _id, owner } = parsed.data
    if (owner.type === reader.type && owner.id === reader.id) byId.set(_id, parsed.data)
    else byId.delete(_id)
  }
  return [...byId.values()].sort(compareInventoryOrder)
}

// id를 넷만 써서 저장된 집합과 대기 목록, 대기 목록끼리 id가 자주 겹치게 한다.
const idArb = fc.constantFrom('a', 'b', 'c', '가')

/** 정렬과 교체가 드러나도록 이름·조정값·남은 횟수를 바꾼 문서. */
function docArb(ownerArb: fc.Arbitrary<ObjectOwner>): fc.Arbitrary<ObjectInstance> {
  return fc
    .record({
      _id: idArb,
      owner: ownerArb,
      name: fc.constantFrom('검', '책', '가방'),
      adjustment: fc.integer({ min: 0, max: 2 }),
      shotscur: fc.integer({ min: 0, max: 9 }),
    })
    .map((fields) => makeObjectInstance(fields))
}

function pendingArb({ reader, otherKind, otherId }: OverlaySubject): fc.Arbitrary<unknown> {
  const mine = fc.constant(reader)
  const others = fc.constantFrom(otherKind, otherId)
  return fc.oneof(
    { weight: 3, arbitrary: docArb(mine) },
    { weight: 3, arbitrary: docArb(others) },
    { weight: 2, arbitrary: idArb.map((_id) => ({ _id, deleted: true })) },
    {
      weight: 1,
      arbitrary: docArb(fc.oneof(mine, others)).map((source) => ({ ...source, junk: true })),
    },
    {
      weight: 1,
      arbitrary: fc.record({ _id: idArb, owner: others, deleted: fc.constant(true) }),
    },
    { weight: 1, arbitrary: fc.constantFrom<unknown[]>(null, 7, 'a', [], {}, { _id: 'a' }) },
  )
}

describe.each(SUBJECTS)('저장 대기 물건 겹치기 property — $label', (subject) => {
  it('모든 문서를 검증하는 참조 구현과 결과가 같다', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(docArb(fc.constant(subject.reader)), {
          selector: (object) => object._id,
          maxLength: 4,
        }),
        fc.array(pendingArb(subject), { maxLength: 12 }),
        (stored, pending) => {
          expect(subject.overlay(stored, pending, READER_ID, makeLogger())).toEqual(
            overlayByValidatingAll(stored, pending, subject.reader),
          )
        },
      ),
      { numRuns: 500 },
    )
  })
})
