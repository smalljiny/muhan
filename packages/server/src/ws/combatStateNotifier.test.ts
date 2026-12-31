import { describe, expect, it, vi } from 'vitest'
import { combatStateEventSchema, type RoomNode, type ServerEvent } from 'shared'
import { MHIDDN, MINVIS, PDINVI } from '../world/hexFlags.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import {
  flagsHex,
  makeCreature,
  makeRoom,
  makeRoomViewSources,
} from '../world/roomFixtures.testutil.js'
import type { RoomSightSources } from '../world/roomSightJudge.js'
import { createCombatStateNotifier } from './combatStateNotifier.js'

/** 싸움 상태 통지기 — 진입 뷰에 실을 지금 값을 만들고, 그 뒤에는 바뀐 값만 본인에게 보낸다. */

const ME = 'char-me'

function setup(room: RoomNode | undefined, sources: Partial<RoomSightSources> = {}) {
  const error = vi.fn()
  const resolveRoom = vi.fn((_characterId: string) => room)
  const sendToCharacter = vi.fn((_characterId: string, _event: ServerEvent): unknown => true)
  const liveRegistry = createLiveCharacterRegistry()
  const notifier = createCombatStateNotifier({
    liveRegistry,
    resolveRoom,
    sightSources: makeRoomViewSources(sources),
    sendToCharacter,
    logger: { error },
  })
  return { notifier, liveRegistry, resolveRoom, sendToCharacter, error }
}

function foe(id: string, ...bits: number[]) {
  return makeCreature(id, '들쥐', { enemies: [ME], flags: flagsHex(...bits) })
}

describe('createCombatStateNotifier — enter', () => {
  it('싸우지 않으면 거짓과 빈 목록이다', () => {
    const { notifier, resolveRoom } = setup(makeRoom())
    expect(notifier.enter(ME)).toEqual({ type: 'combat:state', fighting: false, opponentIds: [] })
    expect(resolveRoom).toHaveBeenCalledWith(ME)
  })

  it('나를 적으로 둔 보이는 몬스터를 싣는다', () => {
    const { notifier } = setup(makeRoom({ creatures: [foe('m1'), makeCreature('m2', '쥐')] }))
    const event = notifier.enter(ME)
    expect(event).toEqual({ type: 'combat:state', fighting: true, opponentIds: ['m1'] })
    expect(combatStateEventSchema.parse(event)).toEqual(event)
  })

  it('보이지 않는 몬스터의 id는 싣지 않고, 투명은 본인이 감지하면 싣는다', () => {
    const room = makeRoom({ creatures: [foe('hidden', MHIDDN), foe('invisible', MINVIS)] })
    expect(setup(room).notifier.enter(ME)).toMatchObject({ fighting: true, opponentIds: [] })

    const detecting = (id: string) => (id === ME ? flagsHex(PDINVI) : '')
    const { notifier } = setup(room, { resolveActorFlags: detecting })
    expect(notifier.enter(ME)).toMatchObject({ fighting: true, opponentIds: ['invisible'] })
  })

  it('방이 해석되지 않으면 undefined이고 로그를 남기지 않는다', () => {
    const { notifier, error } = setup(undefined)
    expect(notifier.enter(ME)).toBeUndefined()
    expect(error).not.toHaveBeenCalled()
  })

  it('계산이 던지면 err와 characterId를 남기고 undefined다', () => {
    const err = new Error('flags 실패')
    const { notifier, error } = setup(makeRoom({ creatures: [foe('m1')] }), {
      resolveActorFlags: () => {
        throw err
      },
    })
    expect(notifier.enter(ME)).toBeUndefined()
    expect(error).toHaveBeenCalledExactlyOnceWith({ err, characterId: ME }, expect.any(String))
  })
})

const NOT_FIGHTING = { type: 'combat:state', fighting: false, opponentIds: [] }
const fighting = (...opponentIds: string[]) => ({
  type: 'combat:state',
  fighting: true,
  opponentIds,
})

describe('createCombatStateNotifier — sync', () => {
  it('마지막에 보낸 값과 같으면 보내지 않고, 다르면 본인에게 한 번 보낸다', () => {
    const room = makeRoom({ creatures: [makeCreature('m1', '들쥐')] })
    const { notifier, sendToCharacter } = setup(room)
    notifier.enter(ME)
    notifier.sync(ME)
    expect(sendToCharacter).not.toHaveBeenCalled()

    room.creatures[0]?.enemies.push(ME)
    notifier.sync(ME)
    notifier.sync(ME)
    expect(sendToCharacter.mock.calls).toEqual([[ME, fighting('m1')]])

    room.creatures.splice(0)
    notifier.sync(ME)
    notifier.sync(ME)
    expect(sendToCharacter.mock.calls.slice(1)).toEqual([[ME, NOT_FIGHTING]])
  })

  it.each([
    ['늘어도', ['m1'], ['m1', 'm2']],
    ['줄어도', ['m1', 'm2'], ['m2']],
    ['바뀌어도', ['m1'], ['m2']],
  ])('싸우는 채로 상대만 %s 보낸다', (_label, before, after) => {
    const room = makeRoom({ creatures: before.map((id) => foe(id)) })
    const { notifier, sendToCharacter } = setup(room)
    notifier.enter(ME)

    room.creatures.splice(0, before.length, ...after.map((id) => foe(id)))
    notifier.sync(ME)
    expect(sendToCharacter.mock.calls).toEqual([[ME, fighting(...after)]])
  })

  it('기억은 캐릭터마다 따로다', () => {
    const { notifier, sendToCharacter } = setup(makeRoom({ creatures: [foe('m1')] }))
    notifier.enter(ME)
    notifier.sync('char-other')
    notifier.sync(ME)
    expect(sendToCharacter.mock.calls).toEqual([['char-other', NOT_FIGHTING]])
  })

  it.each([false, undefined])('전송이 %s를 돌려주면 기억하지 않고 다음에 다시 보낸다', (sent) => {
    const room = makeRoom({ creatures: [makeCreature('m1', '들쥐')] })
    const { notifier, sendToCharacter } = setup(room)
    notifier.enter(ME)
    room.creatures[0]?.enemies.push(ME)

    sendToCharacter.mockReturnValueOnce(sent)
    notifier.sync(ME)
    notifier.sync(ME)
    notifier.sync(ME)
    expect(sendToCharacter.mock.calls).toEqual([
      [ME, fighting('m1')],
      [ME, fighting('m1')],
    ])
  })

  it('방이 해석되지 않으면 보내지 않고 기억도 그대로다', () => {
    const { notifier, resolveRoom, sendToCharacter, error } = setup(makeRoom())
    notifier.enter(ME)
    resolveRoom.mockReturnValueOnce(undefined)
    notifier.sync(ME)
    notifier.sync(ME)
    expect(sendToCharacter).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it.each(['계산', '전송'])('%s이 던져도 로그만 남기고 다음에 다시 보낸다', (step) => {
    const err = new Error('실패')
    const boom = () => {
      throw err
    }
    const room = makeRoom()
    const { notifier, resolveRoom, sendToCharacter, error } = setup(room)
    notifier.enter(ME)
    room.creatures.push(foe('m1'))
    if (step === '계산') resolveRoom.mockImplementationOnce(boom)
    else sendToCharacter.mockImplementationOnce(boom)

    expect(() => notifier.sync(ME)).not.toThrow()
    expect(error).toHaveBeenCalledExactlyOnceWith({ err, characterId: ME }, expect.any(String))

    sendToCharacter.mockClear()
    notifier.sync(ME)
    expect(sendToCharacter.mock.calls).toEqual([[ME, fighting('m1')]])
  })
})

describe('createCombatStateNotifier — 기억의 수명', () => {
  it('enter는 마지막에 보낸 값과 같아도 돌려준다', () => {
    const { notifier } = setup(makeRoom({ creatures: [foe('m1')] }))
    expect(notifier.enter(ME)).toEqual(fighting('m1'))
    expect(notifier.enter(ME)).toEqual(fighting('m1'))
  })

  it.each([
    ['방이 해석되지 않은', () => undefined],
    [
      '계산이 던진',
      () => {
        throw new Error('실패')
      },
    ],
  ])('%s enter는 앞의 기억을 남기지 않는다', (_label, resolve) => {
    const { notifier, resolveRoom, sendToCharacter } = setup(makeRoom())
    notifier.enter(ME)
    resolveRoom.mockImplementationOnce(resolve)
    expect(notifier.enter(ME)).toBeUndefined()

    notifier.sync(ME)
    expect(sendToCharacter.mock.calls).toEqual([[ME, NOT_FIGHTING]])
  })

  it('forget은 그 캐릭터의 기억만 지운다', () => {
    const { notifier, sendToCharacter } = setup(makeRoom())
    notifier.enter(ME)
    notifier.enter('char-other')
    notifier.forget(ME)
    notifier.sync('char-other')
    expect(sendToCharacter).not.toHaveBeenCalled()
    notifier.sync(ME)
    expect(sendToCharacter.mock.calls).toEqual([[ME, NOT_FIGHTING]])
  })

  it('종결 뒤의 sync는 보내지 않고 기억도 되살리지 않는다', () => {
    const { notifier, resolveRoom, sendToCharacter } = setup(makeRoom())
    notifier.enter(ME)
    notifier.forget(ME)
    resolveRoom.mockReturnValueOnce(undefined)
    notifier.sync(ME)
    expect(sendToCharacter).not.toHaveBeenCalled()

    // 기억이 남아 있으면 같은 값이라 보내지 않는다.
    notifier.sync(ME)
    expect(sendToCharacter).toHaveBeenCalledTimes(1)
  })
})

describe('createCombatStateNotifier — syncAll', () => {
  const OTHER = 'char-other'
  const LAST = 'char-last'

  /** 셋이 라이브이고 거짓을 기억한 채로, 셋을 모두 적으로 둔 몬스터가 나타났다. */
  function threeAttacked() {
    const room = makeRoom()
    const h = setup(room)
    const ids = [ME, OTHER, LAST]
    for (const _id of ids) {
      h.liveRegistry.register({ character: makeCharacter({ _id }), inventory: [] })
      h.notifier.enter(_id)
    }
    room.creatures.push(makeCreature('m1', '들쥐', { enemies: ids }))
    return { ...h, room }
  }

  it('라이브 전원을 검사해 바뀐 본인에게만 한 번 보낸다', () => {
    const { notifier, room, sendToCharacter } = threeAttacked()
    room.creatures[0]?.enemies.splice(1, 1)

    notifier.syncAll()
    notifier.syncAll()
    expect(sendToCharacter.mock.calls).toEqual([
      [ME, fighting('m1')],
      [LAST, fighting('m1')],
    ])
  })

  it('라이브에 없는 캐릭터는 검사하지 않는다', () => {
    const { notifier, liveRegistry, sendToCharacter } = threeAttacked()
    liveRegistry.remove(ME)
    notifier.syncAll()
    expect(sendToCharacter.mock.calls.map(([id]) => id)).toEqual([OTHER, LAST])
  })

  it.each(['계산', '전송'])('한 명의 %s이 던져도 로그를 남기고 다음 사람을 검사한다', (step) => {
    const err = new Error('실패')
    const { notifier, room, resolveRoom, sendToCharacter, error } = threeAttacked()
    const failFor = (characterId: string) => {
      if (characterId === OTHER) throw err
    }
    if (step === '계산') {
      resolveRoom.mockImplementation((id) => {
        failFor(id)
        return room
      })
    } else {
      sendToCharacter.mockImplementation((id) => {
        failFor(id)
        return true
      })
    }

    expect(() => notifier.syncAll()).not.toThrow()
    expect(error).toHaveBeenCalledExactlyOnceWith({ err, characterId: OTHER }, expect.any(String))
    const reached = sendToCharacter.mock.calls.map(([id]) => id)
    expect(reached.filter((id) => id !== OTHER)).toEqual([ME, LAST])
  })

  it('끊긴 사람에게 보내지 못한 값은 기억하지 않아, 보낼 수 있게 되면 보낸다', () => {
    const { notifier, sendToCharacter } = threeAttacked()
    const linkDead = new Set([OTHER])
    sendToCharacter.mockImplementation((id) => !linkDead.has(id))
    notifier.syncAll()

    linkDead.clear()
    sendToCharacter.mockClear()
    notifier.syncAll()
    notifier.syncAll()
    expect(sendToCharacter.mock.calls).toEqual([[OTHER, fighting('m1')]])
  })
})
