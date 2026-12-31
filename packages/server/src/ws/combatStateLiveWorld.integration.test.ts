import { afterEach, describe, expect, it } from 'vitest'
import { SPELL_NO, type Character, type CreatureInstance } from 'shared'
import { MHIDDN, MINVIS } from '../world/hexFlags.js'
import { flagsHex, makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { combatStatesOf, createCombatStateWorld, settle } from './combatStateLiveWorld.testutil.js'
import { liveAccount, useLiveWorldTestEnv } from './multiAccountLiveWorld.testutil.js'

/** 싸움 상태 통합 테스트 — 실제 소켓으로 본인이 받는 `combat:state`를 견준다. */

const ROOM = 11
const ME = 'char-me'

/** 새로 들어올 때 받는 프레임의 차례. */
const ENTRY = [
  'session:entered',
  'world:room',
  'inventory:snapshot',
  'character:spells',
  'character:stats',
  'combat:state',
]

let world: Awaited<ReturnType<typeof createCombatStateWorld>> | undefined

afterEach(async () => {
  await world?.close()
  world = undefined
})

/** 나를 적으로 둔 몬스터. */
const foe = (id: string, ...bits: number[]) =>
  makeCreature(id, '들쥐', { enemies: [ME], flags: flagsHex(...bits) })

const fighting = (...opponentIds: string[]) => ({
  type: 'combat:state',
  fighting: true,
  opponentIds,
})

/** 몬스터가 있는 방에 내 캐릭터를 둔다. */
async function start(creatures: CreatureInstance[], overrides: Partial<Character> = {}) {
  const clock = { tick: 0 }
  const me = liveAccount(ME, '한별', { currentRoom: ROOM, ...overrides })
  const running = await createCombatStateWorld({
    rooms: [makeRoom({ roomId: ROOM, creatures })],
    accounts: [me],
    now: () => clock.tick,
  })
  world = running
  return { world: running, me, clock }
}

/** 캐릭터를 고른 뒤 받은 프레임의 종류. */
function entryTypes(events: readonly { readonly type: string }[]): string[] {
  const types = events.map((e) => e.type)
  return types.slice(types.indexOf('session:characterList') + 1)
}

describe('진입의 싸움 상태 (실제 소켓)', () => {
  useLiveWorldTestEnv()

  it('적이 없는 방에 들어오면 끝에 거짓을 한 번 받는다', async () => {
    const { world, me } = await start([makeCreature('m1', '들쥐')])
    const client = await world.enter(me)
    await settle(client)

    expect(entryTypes(client.events)).toEqual([...ENTRY, 'debug:echo:result'])
    expect(combatStatesOf(client)).toEqual([
      { type: 'combat:state', fighting: false, opponentIds: [] },
    ])
  })

  it('나를 적으로 둔 몬스터가 있으면 참을 받고, 끊었다 이으면 다시 받는다', async () => {
    const { world, me } = await start([foe('m2'), makeCreature('m3', '들쥐'), foe('m1')])
    const first = await world.enter(me)
    await settle(first)
    expect(combatStatesOf(first)).toEqual([fighting('m2', 'm1')])

    await world.drop(me, first)
    const second = await world.enter(me)
    await settle(second)

    expect(entryTypes(second.events)).toEqual([
      'session:resumed',
      ...ENTRY.slice(1),
      'debug:echo:result',
    ])
    expect(combatStatesOf(second)).toEqual([fighting('m2', 'm1')])
  })

  it('보이지 않는 적만 있으면 참과 빈 목록이고, 어느 프레임에도 그 id가 없다', async () => {
    const { world, me } = await start([foe('id-hidden', MHIDDN), foe('id-invisible', MINVIS)])
    const client = await world.enter(me)
    await settle(client)

    expect(combatStatesOf(client)).toEqual([fighting()])
    expect(JSON.stringify(client.events)).not.toMatch(/id-hidden|id-invisible/)
  })

  it('투명체 감지는 이어지는 순간의 월드 시계로 본다', async () => {
    const until = 100
    const { world, me, clock } = await start([foe('m1', MINVIS)], {
      buffs: { [String(SPELL_NO.SDINVI)]: { until } },
    })
    const first = await world.enter(me)
    expect(combatStatesOf(first)).toEqual([fighting('m1')])

    await world.drop(me, first)
    clock.tick = until + 1
    expect(combatStatesOf(await world.enter(me))).toEqual([fighting()])
  })
})
