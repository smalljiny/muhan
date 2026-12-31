import { describe, expect, it, vi } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import { combatStateOf } from './combatState.js'
import { MHIDDN, MINVIS, PBLIND, PDINVI } from './hexFlags.js'
import {
  flagsHex,
  makeCreature,
  makeRoom,
  makeRoomViewSources,
  roomFlags,
} from './roomFixtures.testutil.js'
import { RDARKR } from './roomFlags.js'
import { visibleCreatureIds } from './roomView.js'

/** 싸움 상태 판정 — `fighting`은 방의 적 목록을, 상대는 본인의 방 화면에 보이는 몬스터만 본다. */

const ME = 'me'
const PEACE = { fighting: false, opponentIds: [] }

/** 나를 적으로 둔 몬스터. */
function foe(id: string, ...bits: number[]): CreatureInstance {
  return makeCreature(id, '들쥐', { enemies: [ME], flags: flagsHex(...bits) })
}

/** 실제 시야 판정으로 견준다. */
function stateIn(room: RoomNode, observerFlags = '') {
  const sources = makeRoomViewSources({
    resolveActorFlags: (id) => (id === ME ? observerFlags : ''),
  })
  return combatStateOf(room, ME, () => visibleCreatureIds(room, sources, ME))
}

describe('combatStateOf', () => {
  it('몬스터가 없거나 나를 적으로 둔 몬스터가 없으면 거짓이다', () => {
    expect(stateIn(makeRoom())).toEqual(PEACE)
    const others = makeCreature('m1', '들쥐', { enemies: ['other'] })
    expect(stateIn(makeRoom({ creatures: [others] }))).toEqual(PEACE)
  })

  it('나를 적으로 둔 몬스터만 방의 몬스터 차례대로 싣는다', () => {
    const creatures = [
      foe('m9'),
      makeCreature('m5', '구경하는 쥐'),
      foe('m1'),
      makeCreature('m3', '남과 싸우는 쥐', { enemies: ['other'] }),
      makeCreature('m2', '둘과 싸우는 쥐', { enemies: ['other', ME] }),
    ]
    expect(stateIn(makeRoom({ creatures }))).toEqual({
      fighting: true,
      opponentIds: ['m9', 'm1', 'm2'],
    })
  })

  it('숨은 몬스터의 id는 감지가 있어도 싣지 않는다', () => {
    const room = makeRoom({ creatures: [foe('hidden', MHIDDN)] })
    const unseen = { fighting: true, opponentIds: [] }
    expect(stateIn(room)).toEqual(unseen)
    expect(stateIn(room, flagsHex(PDINVI))).toEqual(unseen)
  })

  it('투명 몬스터의 id는 투명체를 감지할 때만 싣는다', () => {
    const room = makeRoom({ creatures: [foe('invisible', MINVIS), foe('seen')] })
    expect(stateIn(room)).toEqual({ fighting: true, opponentIds: ['seen'] })
    expect(stateIn(room, flagsHex(PDINVI))).toEqual({
      fighting: true,
      opponentIds: ['invisible', 'seen'],
    })
  })

  it('눈이 멀었거나 방이 어두우면 참이지만 상대는 비었다', () => {
    const unseen = { fighting: true, opponentIds: [] }
    expect(stateIn(makeRoom({ creatures: [foe('m1')] }), flagsHex(PBLIND))).toEqual(unseen)
    expect(stateIn(makeRoom({ creatures: [foe('m1')], flags: roomFlags(RDARKR) }))).toEqual(unseen)
  })

  it('다른 방의 몬스터가 나를 적으로 두어도 거짓이다', () => {
    const left = makeRoom({ roomId: 1, creatures: [foe('m1')] })
    const here = makeRoom({ roomId: 2, creatures: [makeCreature('m2', '들쥐')] })
    expect(stateIn(left).fighting).toBe(true)
    expect(stateIn(here)).toEqual(PEACE)
  })

  it('싸우지 않으면 보이는 몬스터를 계산하지 않는다', () => {
    const visible = vi.fn(() => new Set(['m1']))
    expect(combatStateOf(makeRoom({ creatures: [makeCreature('m1', '쥐')] }), ME, visible)).toEqual(
      PEACE,
    )
    expect(visible).not.toHaveBeenCalled()
  })
})
