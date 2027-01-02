import { describe, it, expect, vi } from 'vitest'
import type { CreatureInstance, RoomNode, ServerEvent } from 'shared'
import { alwaysFireRng } from '../world/autonomic.js'
import { createCreatureTick } from '../world/creatureTick.js'
import { MHIDDN, MINVIS, MPERMT, PBLIND, PDINVI } from '../world/hexFlags.js'
import { createRandomSpawn, type SpawnRng } from '../world/randomSpawn.js'
import { flagsHex, makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { createRoomBroadcast, type SendToRoom } from './roomBroadcast.js'
import { createWanderNoticeNotifier } from './wanderNoticeNotifier.js'

/**
 * wanderNoticeNotifier — 배회 몬스터의 등장과 퇴장을 방 점유자에게 `world:wandered`로 보낸다. 누가 받는지는 실 방
 * 송신기로 본다. `plain`은 투명체 감지(PDINVI)가 없고 `seer`는 있으며, `blind`는 실명(PBLIND)이다.
 */

const ROOM_ID = 100
const EVERYONE = ['plain', 'seer', 'blind']
const FLAGS = new Map([
  ['seer', flagsHex(PDINVI)],
  ['blind', flagsHex(PBLIND)],
])
const ARRIVED = { change: 'arrived', count: 1 } as const
const LEFT = { change: 'left' } as const

function fixture(resolveActorFlags = (id: string) => FLAGS.get(id) ?? '') {
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const error = vi.fn()
  const notify = createWanderNoticeNotifier({
    sendToRoom: createRoomBroadcast({
      sendToCharacter: (to, event) => sent.push({ to, event }),
      logger: { error },
    }),
    resolveActorFlags,
    logger: { error },
  })
  const room = makeRoom({ roomId: ROOM_ID, occupants: new Set(EVERYONE) })
  return { sent, error, notify, room }
}

function wanderer(...bits: number[]): CreatureInstance {
  return makeCreature(`${ROOM_ID}:c0`, '건달', { flags: flagsHex(...bits) })
}

/** 늘 던지는 방 송신기로 만든 통지기. */
function throwingNotifier(error = vi.fn()) {
  const sendToRoom = vi.fn<SendToRoom>(() => {
    throw new Error('송신 실패')
  })
  const notify = createWanderNoticeNotifier({
    sendToRoom,
    resolveActorFlags: () => '',
    logger: { error },
  })
  return { notify, error }
}

describe('createWanderNoticeNotifier — 등장', () => {
  it('방 번호, 이름, 수를 실어 실명한 사람까지 방의 모두에게 한 건씩 보낸다', () => {
    const { sent, error, notify, room } = fixture()

    notify(room, wanderer(), { change: 'arrived', count: 3 })

    const event = {
      type: 'world:wandered',
      roomId: ROOM_ID,
      name: '건달',
      change: { change: 'arrived', count: 3 },
    }
    expect(sent).toEqual(EVERYONE.map((to) => ({ to, event })))
    expect(error).not.toHaveBeenCalled()
  })

  it('은신(MHIDDN) 몬스터도 모두에게 알린다', () => {
    const { sent, notify, room } = fixture()

    notify(room, wanderer(MHIDDN), ARRIVED)

    expect(sent.map((s) => s.to)).toEqual(EVERYONE)
  })

  it.each([
    ['투명(MINVIS)', MINVIS],
    ['상주(MPERMT)', MPERMT],
  ])('%s 몬스터는 투명체 감지가 있는 사람에게도 보내지 않는다', (_label, bit) => {
    const { sent, error, notify, room } = fixture()

    notify(room, wanderer(bit), ARRIVED)

    expect(sent).toEqual([])
    expect(error).not.toHaveBeenCalled()
  })
})

describe('createWanderNoticeNotifier — 퇴장', () => {
  it('방 번호와 이름을 실어 방의 모두에게 한 건씩 보낸다', () => {
    const { sent, error, notify, room } = fixture()

    notify(room, wanderer(), LEFT)

    const event = {
      type: 'world:wandered',
      roomId: ROOM_ID,
      name: '건달',
      change: { change: 'left' },
    }
    expect(sent).toEqual(EVERYONE.map((to) => ({ to, event })))
    expect(error).not.toHaveBeenCalled()
  })

  it('은신(MHIDDN) 몬스터도 모두에게 알린다', () => {
    const { sent, notify, room } = fixture()

    notify(room, wanderer(MHIDDN), LEFT)

    expect(sent.map((s) => s.to)).toEqual(EVERYONE)
  })

  it('투명(MINVIS) 몬스터는 투명체 감지가 있는 사람에게만 보낸다', () => {
    const { sent, error, notify, room } = fixture()

    notify(room, wanderer(MINVIS), LEFT)

    expect(sent).toEqual([
      {
        to: 'seer',
        event: {
          type: 'world:wandered',
          roomId: ROOM_ID,
          name: '건달',
          change: { change: 'left' },
        },
      },
    ])
    expect(error).not.toHaveBeenCalled()
  })
})

describe('createWanderNoticeNotifier — 예외 격리', () => {
  it.each([
    ['등장', ARRIVED],
    ['퇴장', LEFT],
  ])('%s: 송신기가 던져도 던지지 않고 로그 한 건을 남긴다', (_label, change) => {
    const { notify, error } = throwingNotifier()

    expect(() => notify(makeRoom({ roomId: ROOM_ID }), wanderer(), change)).not.toThrow()

    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]?.[0]).toMatchObject({
      err: new Error('송신 실패'),
      roomId: ROOM_ID,
      step: 'onCreatureWandered',
    })
  })

  it('몬스터의 플래그를 읽다 던져도 던지지 않고 로그 한 건을 남긴다', () => {
    const { sent, error, notify, room } = fixture()
    const creature = Object.defineProperty(wanderer(), 'flags', {
      get(): string {
        throw new Error('flags 읽기 실패')
      },
    })

    expect(() => notify(room, creature, LEFT)).not.toThrow()

    expect(sent).toEqual([])
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('투명 몬스터의 퇴장에서 받는 사람의 플래그를 읽다 던지면 그 사람에게만 보내지 않는다', () => {
    const { sent, error, notify, room } = fixture((id) => {
      if (id === 'plain') throw new Error('리졸버 실패')
      return FLAGS.get(id) ?? ''
    })

    expect(() => notify(room, wanderer(MINVIS), LEFT)).not.toThrow()

    expect(sent.map((s) => s.to)).toEqual(['seer'])
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('방 번호를 읽다 던져도 던지지 않고 방 번호 없는 로그 한 건을 남긴다', () => {
    const { sent, error, notify, room } = fixture()
    const broken = Object.defineProperty(room, 'roomId', {
      get(): number {
        throw new Error('roomId 읽기 실패')
      },
    })

    expect(() => notify(broken, wanderer(), ARRIVED)).not.toThrow()

    expect(sent).toEqual([])
    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]?.[0]).toMatchObject({ roomId: undefined })
  })

  it('로거 자체가 던져도 던지지 않는다', () => {
    const error = vi.fn(() => {
      throw new Error('로거 실패')
    })
    const { notify } = throwingNotifier(error)

    expect(() => notify(makeRoom(), wanderer(), LEFT)).not.toThrow()
    expect(error).toHaveBeenCalledTimes(1)
  })
})

describe('createWanderNoticeNotifier — 전송이 늘 던져도 같은 틱의 나머지가 처리된다', () => {
  it('randomSpawn이 뒤의 방에도 몬스터를 넣고 방마다 onRoomChanged를 부른다', () => {
    const { notify, error } = throwingNotifier()
    const rooms = [1, 2].map((roomId) =>
      makeRoom({ roomId, occupants: new Set(['plain']), traffic: 100, random: [13] }),
    )
    const rng: SpawnRng = { roll100: () => 1, pickIndex: () => 0, groupSize: (max) => max }
    const onRoomChanged = vi.fn<(room: RoomNode) => void>()
    const slot = createRandomSpawn({
      rooms: () => rooms,
      templates: buildSpawnTemplateIndex([{ ...wanderer(), id: 13, numwander: 2 }]),
      alloc: createInstanceIdAllocator(rooms),
      rng,
      onCreatureWandered: notify,
      onRoomChanged,
    })

    slot.run(20)

    expect(rooms.map((r) => r.creatures.length)).toEqual([2, 2])
    expect(onRoomChanged.mock.calls.map(([r]) => r.roomId)).toEqual([1, 2])
    expect(error).toHaveBeenCalledTimes(2)
  })

  it('creatureTick이 같은 방의 뒤 몬스터와 뒤의 방도 처리하고 방마다 onRoomChanged를 부른다', () => {
    const { notify, error } = throwingNotifier()
    const rooms = [1, 2].map((roomId) =>
      makeRoom({
        roomId,
        occupants: new Set(['plain']),
        traffic: 100,
        creatures: ['c0', 'c1'].map((id) => makeCreature(`${roomId}:${id}`, '건달')),
      }),
    )
    const onRoomChanged = vi.fn<(room: RoomNode) => void>()
    const slot = createCreatureTick({
      activeSet: { activeRooms: () => rooms, activatedAt: () => 0, isActive: () => true },
      rng: alwaysFireRng,
      onCreatureWandered: notify,
      onRoomChanged,
    })

    slot.run(100)

    expect(rooms.map((r) => r.creatures)).toEqual([[], []])
    expect(onRoomChanged.mock.calls.map(([r]) => r.roomId)).toEqual([1, 2])
    expect(error).toHaveBeenCalledTimes(4)
  })
})
