import { describe, it, expect, vi } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import type { OnCreatureRemoved } from '../world/creatureTick.js'
import { makeCreature, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { accumulateDamage } from '../combat/enmity.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'

/**
 * liveWorldWiring — 비사망 소멸 핸들러 연결(스펙 G2a·§3.3).
 *
 * 팩토리가 공격 핸들러·전투 tick·사망 seam과 **같은** 원장 라우터로 핸들러를 만들어 묶음의
 * `bindCreatureRemoved`에 1회 꽂는지, 그 핸들러가 원장을 폐기하는지, 어떤 예외도 밖으로 던지지 않고
 * `{ err, step: 'onCreatureRemoved', creatureInstanceId, roomId }` 로그 1건으로 삼키는지를 고정한다.
 * creatureTick 슬롯까지 관통하는 경로는 `creatureTickLiveWorld.wanderOut.integration.test.ts`가 검증한다.
 */

const ROOM_ID = 100

interface Fixture {
  readonly bundle: LiveWorldWiringBundle
  readonly error: ReturnType<typeof vi.fn>
  readonly bind: ReturnType<typeof vi.fn<(handler: OnCreatureRemoved) => void>>
}

function makeFixture(): Fixture {
  const error = vi.fn()
  const bind = vi.fn<(handler: OnCreatureRemoved) => void>()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: new Map<number, RoomNode>([[ROOM_ID, makeRoom({ roomId: ROOM_ID })]]),
    liveRegistry: createLiveCharacterRegistry(),
    characterRepo: {
      findById: () => Promise.resolve(null),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty: vi.fn(),
    markDirtyRelocating: vi.fn(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now: () => 7,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    bindCreatureRemoved: bind,
    logger: { warn: vi.fn(), error },
  }
  return { bundle, error, bind }
}

/** 묶음의 `bindCreatureRemoved`로 꽂힌 핸들러를 꺼낸다(정확히 1회 꽂혔음을 함께 단정한다). */
function boundHandler(bind: Fixture['bind']): OnCreatureRemoved {
  expect(bind).toHaveBeenCalledTimes(1)
  const handler = bind.mock.calls[0]?.[0]
  if (handler === undefined) throw new Error('비사망 소멸 핸들러가 꽂히지 않았다')
  return handler
}

/** `instanceId` getter가 `throwsOn(접근 횟수)`가 참인 접근에서 던지는 몬스터. */
function creatureWithThrowingId(
  instanceId: string,
  throwsOn: (access: number) => boolean,
): CreatureInstance {
  const base = makeCreature(instanceId, '고블린', { flags: NO_FLAGS })
  let access = 0
  return Object.defineProperty({ ...base }, 'instanceId', {
    get(): string {
      access += 1
      if (throwsOn(access)) throw new Error('instanceId 읽기 실패')
      return instanceId
    },
  })
}

describe('createLiveWorldWiring — 비사망 소멸 핸들러(G2a)', () => {
  it('묶음의 bindCreatureRemoved로 핸들러를 1회 꽂는다', () => {
    const { bundle, bind } = makeFixture()

    createLiveWorldWiring(bundle)

    expect(bind).toHaveBeenCalledTimes(1)
  })

  it('bindCreatureRemoved가 없는 묶음도 조립된다(부분 조립)', () => {
    const { bundle } = makeFixture()
    const { bindCreatureRemoved: _omit, ...partial } = bundle

    expect(() => createLiveWorldWiring(partial)).not.toThrow()
  })

  it('핸들러는 공격 핸들러와 같은 원장 라우터에서 그 몬스터의 원장을 폐기하고 다른 몬스터 원장은 남긴다', () => {
    const { bundle, bind, error } = makeFixture()
    const wiring = createLiveWorldWiring(bundle)
    const ledgers = wiring.attackDeps.ledgers
    const gone = makeCreature(`${ROOM_ID}:c0`, '고블린')
    const other = makeCreature(`${ROOM_ID}:c1`, '오크')
    accumulateDamage(ledgers.for(gone.instanceId), 'p1', 10)
    accumulateDamage(ledgers.for(other.instanceId), 'p1', 7)

    boundHandler(bind)(gone, makeRoom({ roomId: ROOM_ID }))

    expect(ledgers.has(gone.instanceId)).toBe(false)
    expect(ledgers.has(other.instanceId)).toBe(true)
    expect(error).not.toHaveBeenCalled()
  })

  it('instanceId 첫 접근이 던져도 핸들러는 던지지 않고 { err, step, roomId } 로그 1건을 남긴다', () => {
    const { bundle, bind, error } = makeFixture()
    createLiveWorldWiring(bundle)
    const creature = creatureWithThrowingId(`${ROOM_ID}:c0`, (access) => access === 1)

    expect(() => boundHandler(bind)(creature, makeRoom({ roomId: ROOM_ID }))).not.toThrow()

    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]?.[0]).toMatchObject({ step: 'onCreatureRemoved', roomId: ROOM_ID })
    expect(error.mock.calls[0]?.[0]).toHaveProperty('err', expect.any(Error))
  })

  it('instanceId가 매번 던져도 핸들러는 던지지 않는다 — 식별자를 격리 안에서 한 번만 읽는다', () => {
    const { bundle, bind, error } = makeFixture()
    createLiveWorldWiring(bundle)
    const creature = creatureWithThrowingId(`${ROOM_ID}:c0`, () => true)

    expect(() => boundHandler(bind)(creature, makeRoom({ roomId: ROOM_ID }))).not.toThrow()

    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]?.[0]).toMatchObject({ step: 'onCreatureRemoved', roomId: ROOM_ID })
  })

  it('로거 자체가 던져도 핸들러는 던지지 않는다', () => {
    const { bundle, bind, error } = makeFixture()
    error.mockImplementation(() => {
      throw new Error('로거 실패')
    })
    createLiveWorldWiring(bundle)
    const creature = creatureWithThrowingId(`${ROOM_ID}:c0`, () => true)

    expect(() => boundHandler(bind)(creature, makeRoom({ roomId: ROOM_ID }))).not.toThrow()
    expect(error).toHaveBeenCalledTimes(1)
  })
})
