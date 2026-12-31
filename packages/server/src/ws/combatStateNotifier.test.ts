import { describe, expect, it, vi } from 'vitest'
import { combatStateEventSchema, type RoomNode } from 'shared'
import { MHIDDN, MINVIS, PDINVI } from '../world/hexFlags.js'
import {
  flagsHex,
  makeCreature,
  makeRoom,
  makeRoomViewSources,
} from '../world/roomFixtures.testutil.js'
import type { RoomSightSources } from '../world/roomSightJudge.js'
import { createCombatStateNotifier } from './combatStateNotifier.js'

/** 싸움 상태 통지기 — 진입 뷰에 실을 지금 값의 이벤트를 만든다. */

const ME = 'char-me'

function setup(room: RoomNode | undefined, sources: Partial<RoomSightSources> = {}) {
  const error = vi.fn()
  const resolveRoom = vi.fn((_characterId: string) => room)
  const notifier = createCombatStateNotifier({
    resolveRoom,
    sightSources: makeRoomViewSources(sources),
    logger: { error },
  })
  return { notifier, resolveRoom, error }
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
