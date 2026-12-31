import { afterEach, describe, expect, it, vi } from 'vitest'
import { SPELL_NO, type Character, type CreatureInstance } from 'shared'

// 굴림 결정성 — `fleeLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { MHIDDN, MINVIS } from '../world/hexFlags.js'
import { flagsHex, makeCreature, makeExitTo, makeRoom } from '../world/roomFixtures.testutil.js'
import {
  combatStatesOf,
  createCombatStateWorld,
  run,
  settle,
} from './combatStateLiveWorld.testutil.js'
import { liveAccount, useLiveWorldTestEnv } from './multiAccountLiveWorld.testutil.js'

/** 싸움 상태 통합 테스트 — 실제 소켓으로 본인이 받는 `combat:state`를 견준다. */

const ROOM = 11
const NORTH_ROOM = 12
const ME = 'char-me'
const BYSTANDER = 'char-bystander'

/** 맨손 공격 한 번이 명중하는 굴림(명중, 피해, 치명타 아님). */
const HIT = [30, 3, 50]
/** 도망에 성공하는 출구 굴림. */
const FLEE_PASS = [1]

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
  combatRngScript.reset()
})

/** 나를 적으로 둔 몬스터. */
const foe = (id: string, ...bits: number[]) =>
  makeCreature(id, '들쥐', { enemies: [ME], flags: flagsHex(...bits) })

const fighting = (...opponentIds: string[]) => ({
  type: 'combat:state',
  fighting: true,
  opponentIds,
})

const NOT_FIGHTING = { type: 'combat:state', fighting: false, opponentIds: [] }

/** 몬스터가 있는 방에 내 캐릭터와 구경꾼을 둔다. 북쪽에 빈 방이 있다. */
async function start(creatures: CreatureInstance[], overrides: Partial<Character> = {}) {
  const clock = { tick: 0 }
  const me = liveAccount(ME, '한별', { currentRoom: ROOM, ...overrides })
  const bystander = liveAccount(BYSTANDER, '나래', { currentRoom: ROOM })
  const room = makeRoom({ roomId: ROOM, creatures, exits: [makeExitTo('북', NORTH_ROOM)] })
  const running = await createCombatStateWorld({
    rooms: [room, makeRoom({ roomId: NORTH_ROOM })],
    accounts: [me, bystander],
    now: () => clock.tick,
  })
  world = running
  return { world: running, me, bystander, room, clock }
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
    expect(combatStatesOf(client)).toEqual([NOT_FIGHTING])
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

/** 한 대로 죽지 않는 몬스터. */
const sturdy = (id: string, name = '들쥐') => makeCreature(id, name, { hpmax: 500, hpcur: 500 })

/** 적 목록을 읽으면 던지게 만든다. 돌려준 함수가 되돌린다. */
function breakEnemies(creature: CreatureInstance, err: Error): () => void {
  const { enemies } = creature
  Object.defineProperty(creature, 'enemies', {
    configurable: true,
    enumerable: true,
    get: () => {
      throw err
    },
  })
  return () => {
    Object.defineProperty(creature, 'enemies', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: enemies,
    })
  }
}

describe('명령 뒤의 싸움 상태 (실제 소켓)', () => {
  useLiveWorldTestEnv()

  const attack = { type: 'combat:attack', target: '들쥐' } as const

  it('공격의 결과 바로 뒤에 참을, 처치의 결과 바로 뒤에 거짓을 받고 그 사이에는 받지 않는다', async () => {
    const rat = sturdy('m1')
    const { world, me, clock } = await start([rat])
    const client = await world.enter(me)

    combatRngScript.load(HIT)
    const first = await run(client, attack)
    expect(first.map((e) => e.type)).toEqual(['combat:attacked', 'character:stats', 'combat:state'])
    expect(first.at(-1)).toEqual(fighting('m1'))

    // 싸우는 채로 상태가 그대로면 다시 받지 않는다.
    const rejected = await run(client, attack)
    expect(rejected).toMatchObject([{ type: 'error', code: 'rule_rejected' }])

    rat.hpcur = 1
    clock.tick = 100
    combatRngScript.load(HIT)
    const killed = await run(client, attack)
    expect(killed).toMatchObject([
      { type: 'combat:attacked', died: true },
      { type: 'character:stats' },
      { type: 'world:room', creatures: [] },
      NOT_FIGHTING,
    ])
    expect(combatStatesOf(client)).toEqual([NOT_FIGHTING, fighting('m1'), NOT_FIGHTING])
  })

  it('싸우던 상대가 늘면 새 목록을 받는다', async () => {
    const { world, me, clock } = await start([sturdy('m1'), sturdy('m2', '박쥐')])
    const client = await world.enter(me)
    combatRngScript.load(HIT)
    await run(client, attack)

    clock.tick = 100
    combatRngScript.load(HIT)
    const second = await run(client, { type: 'combat:attack', target: '박쥐' })
    expect(second.at(-1)).toEqual(fighting('m1', 'm2'))
  })

  it('도망하면 앞 방 몬스터의 적 목록에 남은 채로 거짓을 받는다', async () => {
    const rat = sturdy('m1')
    const { world, me } = await start([rat])
    const client = await world.enter(me)
    combatRngScript.load(HIT)
    await run(client, attack)

    combatRngScript.load(FLEE_PASS)
    const fled = await run(client, { type: 'combat:flee' })
    expect(fled).toMatchObject([
      { type: 'combat:flee', outcome: { kind: 'fled' } },
      { type: 'world:room', roomId: NORTH_ROOM },
      NOT_FIGHTING,
    ])
    expect(rat.enemies).toEqual([ME])
  })

  it('거부된 명령 뒤에도 바뀐 상태를 받는다', async () => {
    const rat = sturdy('m1')
    const { world, me } = await start([rat])
    const client = await world.enter(me)

    rat.enemies.push(ME)
    client.ws.send(JSON.stringify({ type: 'debug:unknown' }))
    await settle(client)
    expect(client.events.slice(-3)).toMatchObject([
      { type: 'error', code: 'unknown_type' },
      fighting('m1'),
      { type: 'debug:echo:result' },
    ])
  })

  it('종료 명령 뒤에는 바뀐 상태가 있어도 받지 않는다', async () => {
    const rat = foe('m1')
    const { world, me } = await start([rat])
    const client = await world.enter(me)
    const closed = new Promise((resolve) => client.ws.once('close', resolve))

    rat.enemies.splice(0)
    client.ws.send(JSON.stringify({ type: 'session:quit' }))
    await closed
    expect(client.events.at(-1)).toEqual({ type: 'session:farewell' })
    expect(combatStatesOf(client)).toEqual([fighting('m1')])
  })

  it('싸우다 끊었다 이으면 참을 다시 받고, 그 값에서 바뀔 때까지 더 받지 않는다', async () => {
    const { world, me } = await start([sturdy('m1')])
    const first = await world.enter(me)
    combatRngScript.load(HIT)
    await run(first, attack)

    await world.drop(me, first)
    const second = await world.enter(me)
    await settle(second)
    await settle(second)
    expect(entryTypes(second.events)[0]).toBe('session:resumed')
    expect(combatStatesOf(second)).toEqual([fighting('m1')])
  })

  it('같은 캐릭터로 다시 로그인하면 새 연결만 받는다', async () => {
    const { world, me } = await start([sturdy('m1')])
    const old = await world.enter(me)
    const fresh = await world.enter(me)
    expect(entryTypes(fresh.events)[0]).toBe('session:entered')

    combatRngScript.load(HIT)
    await run(fresh, attack)
    expect(combatStatesOf(fresh)).toEqual([NOT_FIGHTING, fighting('m1')])
    expect(combatStatesOf(old)).toEqual([NOT_FIGHTING])
  })

  it('같은 방의 구경꾼은 진입 때의 것 말고 받지 않는다', async () => {
    const rat = sturdy('m1')
    const { world, me, bystander, clock } = await start([rat])
    const client = await world.enter(me)
    const watcher = await world.enter(bystander)

    combatRngScript.load(HIT)
    await run(client, attack)
    rat.hpcur = 1
    clock.tick = 100
    combatRngScript.load(HIT)
    await run(client, attack)
    await settle(watcher)

    expect(combatStatesOf(client)).toEqual([NOT_FIGHTING, fighting('m1'), NOT_FIGHTING])
    // 공격과 처치를 지켜봤다.
    expect(watcher.events.filter((e) => e.type === 'combat:observed')).toHaveLength(2)
    expect(combatStatesOf(watcher)).toEqual([NOT_FIGHTING])
  })
})

describe('통지기가 던질 때 (실제 소켓)', () => {
  useLiveWorldTestEnv()

  const err = new Error('적 목록을 읽지 못했다')

  it('명령의 결과가 나가고 다음 명령이 처리되며, 나으면 바뀐 상태를 받는다', async () => {
    const broken = makeCreature('m1', '박쥐')
    const { world, me } = await start([broken, sturdy('m2')])
    const client = await world.enter(me)
    const repair = breakEnemies(broken, err)

    combatRngScript.load(HIT)
    const first = await run(client, { type: 'combat:attack', target: '들쥐' })
    expect(first.map((e) => e.type)).toEqual(['combat:attacked', 'character:stats'])
    expect(world.logError).toHaveBeenCalledWith({ err, characterId: ME }, expect.any(String))

    const next = await run(client, { type: 'combat:attack', target: '들쥐', id: 'next' })
    expect(next).toMatchObject([{ type: 'error', code: 'rule_rejected', correlationId: 'next' }])

    repair()
    await settle(client)
    await settle(client)
    expect(combatStatesOf(client)).toEqual([NOT_FIGHTING, fighting('m2')])
  })

  it('진입의 다른 프레임이 모두 나가고, 나으면 상태를 받는다', async () => {
    const broken = foe('m1')
    const { world, me } = await start([broken])
    const repair = breakEnemies(broken, err)

    const client = await world.enter(me, 'character:stats')
    expect(entryTypes(client.events)).toEqual(ENTRY.slice(0, -1))
    expect(world.logError).toHaveBeenCalledExactlyOnceWith(
      { err, characterId: ME },
      expect.any(String),
    )

    repair()
    await settle(client)
    await settle(client)
    expect(entryTypes(client.events)).toEqual([
      ...ENTRY.slice(0, -1),
      'debug:echo:result',
      'combat:state',
      'debug:echo:result',
    ])
    expect(combatStatesOf(client)).toEqual([fighting('m1')])
  })
})
