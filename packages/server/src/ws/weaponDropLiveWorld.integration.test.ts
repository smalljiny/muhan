import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `weaponProficiencyLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import {
  class_stats,
  type Character,
  type CreatureInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { SUB_DM } from '../combat/constants.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { SHARP, WIELD, WIELD_SLOT } from '../items/taxonomy.js'
import { F_ISSET, MPOISS, PPOISN } from '../world/hexFlags.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import {
  ARENA,
  COUNTER_DAMAGE_ROLL,
  COUNTER_HIT,
  MISS,
  MONSTER_HIT,
  NO_CRIT,
  PLAYER_HIT,
  REVIVE,
  START_TICK,
  monster,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createAttackHandler } from './handlers/attack.js'
import { normalizeHandlerEvents } from './router.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'

/**
 * 무기 떨굼 라이브 통합 테스트(스펙 G1~G4) — 실제 조립에서 공격 명령·자동 반격·사람 공격이 무기를 벗기고, 뒤이은
 * 되쓰기·보상·상태 부여·사망이 옛 소지품을 되살리지 않는지, 자동 반격이 본인에게 알리는지 본다.
 * `dropWeapon`은 선택 필드라 배선이 빠져도 컴파일되므로 이 파일이 잡는다.
 */

const A = 'char-a'
const B = 'char-b'
const DUMMY = 'm-dummy'
const DUMMY_NAME = '허수아비'
const B_NAME = '홍길동'

const WEAPON_ROLL = 8
/** 불발 굴림 `rng(1,100)` — 숙련 0이면 5 이하에서 떨어뜨린다. */
const FUMBLE = 1
/** 떨어뜨리는 타격은 내구도를 굴리지 않는다. */
const DROP_STRIKE = [PLAYER_HIT, WEAPON_ROLL, NO_CRIT, FUMBLE]

const sword = makeObjectInstance({
  _id: 'sword-a',
  owner: { type: 'character', id: A },
  name: '장검',
  type: SHARP,
  wearflag: WIELD,
  slot: WIELD_SLOT,
  equipped: true,
  ndice: 1,
  sdice: 10,
  adjustment: 3,
  shotscur: 10,
  shotsmax: 10,
})
const dropped = { ...sword, equipped: false, slot: null }

const harness = useTrackedHarness()

interface WorldOptions {
  readonly creature?: Partial<CreatureInstance>
  readonly character?: Partial<Character>
}

/** 장검을 든 A와 맨손인 B를 몬스터가 있는 방에 입장시킨다. */
async function buildWorld(options: WorldOptions = {}): Promise<LiveWorldHarness> {
  const h = harness({
    seeds: [
      player(A, '갑돌', ARENA, { chaos: true, ...options.character }),
      player(B, B_NAME, ARENA, { chaos: true }),
    ],
    arenaCreatures: [monster(DUMMY, DUMMY_NAME, options.creature)],
    inventories: { [A]: [sword] },
  })
  await h.enter(A)
  await h.enter(B)
  expect(h.state(A).weapon).not.toBeNull()
  h.clearSent()
  h.markDirty.mockClear()
  return h
}

/** 굴림을 싣고 실행한 뒤 남은 굴림이 없음을 확인한다. */
function withRolls<T>(rolls: readonly number[], work: () => T): T {
  combatRngScript.load(rolls)
  const result = work()
  expect(combatRngScript.remaining()).toBe(0)
  return result
}

function attack(
  h: LiveWorldHarness,
  target: string,
  rolls: readonly number[],
): readonly ServerEvent[] {
  return withRolls(rolls, () =>
    normalizeHandlerEvents(
      createAttackHandler(h.wiring.attackDeps)(
        { type: 'combat:attack', target },
        { accountId: `acct-${A}`, characterId: A },
      ),
    ),
  )
}

function inventoryOf(h: LiveWorldHarness): readonly ObjectInstance[] {
  return h.liveRegistry.get(A)?.inventory ?? []
}

const savedObjects = (h: LiveWorldHarness) =>
  h.markDirty.mock.calls.filter(([collection]) => collection === 'objects')

/** 무기가 벗겨진 채 소지품에 남고, 저장되고, 전투상태가 맨손 값과 같다. */
function expectDropped(h: LiveWorldHarness): void {
  expect(inventoryOf(h)).toEqual([dropped])
  expect(savedObjects(h)).toEqual([['objects', sword._id, dropped]])
  const state = h.state(A)
  const bare = assemblePlayerCombatState({ character: h.live(A), inventory: [] }, state.flags)
  expect(state.weapon).toBeNull()
  expect(state.thaco).toBe(bare.thaco)
  expect(h.logger.error).not.toHaveBeenCalled()
}

describe('무기 떨굼 — 세 공격 경로', () => {
  it('공격 명령에서 떨어뜨리면 다음 공격이 맨손 굴림을 쓴다', async () => {
    const h = await buildWorld()

    const events = attack(h, DUMMY_NAME, DROP_STRIKE)

    expect(only(events, 'combat:attacked')).toMatchObject({ fumble: true, damage: 0 })
    expectDropped(h)

    h.setNow(START_TICK + 10)
    const next = attack(h, DUMMY_NAME, COUNTER_HIT)
    expect(only(next, 'combat:attacked')).toMatchObject({ hit: true, fumble: false })
    expect(inventoryOf(h)).toEqual([dropped])
  })

  it('자동 반격에서 떨어뜨리면 피해 되쓰기 뒤에도 벗겨져 있고 다음 반격이 맨손 굴림을 쓴다', async () => {
    const h = await buildWorld({ creature: { enemies: [A] } })
    const hpBefore = h.live(A).hpCurrent

    withRolls([MONSTER_HIT, ...DROP_STRIKE], () => h.runCreatureTick())

    expect(h.live(A).hpCurrent).toBeLessThan(hpBefore)
    expectDropped(h)

    h.setNow(START_TICK + 10)
    withRolls([MISS, ...COUNTER_HIT], () => h.runCreatureTick())
    expect(h.creatureIn(h.arena, DUMMY)?.hpcur).toBeLessThan(1000)
    expect(inventoryOf(h)).toEqual([dropped])
  })

  it('사람 공격에서 떨어뜨리면 다음 공격이 맨손 굴림을 쓴다', async () => {
    const h = await buildWorld()
    const hpBefore = h.state(B).hpCurrent

    const events = attack(h, B_NAME, DROP_STRIKE)

    expect(only(events, 'combat:pvpAttacked')).toMatchObject({ fumble: true, damage: 0 })
    expect(h.state(B).hpCurrent).toBe(hpBefore)
    expectDropped(h)

    h.setNow(START_TICK + 10)
    attack(h, B_NAME, COUNTER_HIT)
    expect(h.state(B).hpCurrent).toBeLessThan(hpBefore)
    expect(inventoryOf(h)).toEqual([dropped])
  })
})

describe('무기 떨굼 — 뒤이은 등록이 되돌리지 않는다', () => {
  /** 횟수 굴림 `rng(0,3)`·`rng(1,4)` — 두 번째 값 1이 타격을 하나 더한다. */
  const TWO_STRIKES = [0, 1]
  /** SUB_DM의 맨손 타격 — 직업 피해 주사위가 여러 개다. */
  const BARE_HIT = [
    PLAYER_HIT,
    ...Array<number>(class_stats[SUB_DM]!.ndice).fill(COUNTER_DAMAGE_ROLL),
    NO_CRIT,
  ]
  const multiAttacker: Partial<Character> = {
    class: SUB_DM,
    upDmg: { until: START_TICK + 600, readyAt: START_TICK + 1200 },
  }

  it('첫 타격에서 떨어뜨리고 맨손 타격으로 처치해도 보상과 함께 남는다', async () => {
    const h = await buildWorld({ creature: { hpcur: 1 }, character: multiAttacker })
    const expBefore = h.live(A).experience

    const events = attack(h, DUMMY_NAME, [...TWO_STRIKES, ...DROP_STRIKE, ...BARE_HIT])

    expect(only(events, 'combat:attacked').died).toBe(true)
    expect(h.live(A).experience).toBeGreaterThan(expBefore)
    expectDropped(h)
  })

  it('떨어뜨린 뒤 맨손 타격으로 사람을 죽여도 남는다', async () => {
    const h = await buildWorld({ character: multiAttacker })
    h.state(B).hpCurrent = 1

    attack(h, B_NAME, [...TWO_STRIKES, ...DROP_STRIKE, ...BARE_HIT])

    expect(h.live(B).currentRoom).toBe(REVIVE)
    expectDropped(h)
  })

  it('같은 라운드의 상태 부여가 전투상태를 다시 조립해도 맨손이다', async () => {
    const h = await buildWorld({ creature: { enemies: [A], flags: flagsHex(MPOISS) } })
    const before = h.state(A)
    const POISON_GATE = 1

    withRolls([MONSTER_HIT, POISON_GATE, ...DROP_STRIKE], () => h.runCreatureTick())

    expect(h.state(A)).not.toBe(before)
    expect(F_ISSET(h.state(A).flags, PPOISN)).toBe(true)
    expectDropped(h)
  })

  it('반격에서 떨어뜨리고 같은 라운드에 죽으면 부활 뒤 소지품에 있고 죽은 방 바닥에는 없다', async () => {
    const h = await buildWorld({ creature: { enemies: [A] }, character: { hpCurrent: 1 } })

    withRolls([MONSTER_HIT, ...DROP_STRIKE], () => h.runCreatureTick())

    expect(h.live(A).currentRoom).toBe(REVIVE)
    expect(h.arena.items).toEqual([])
    expectDropped(h)
  })
})

describe('무기 떨굼 — 자동 반격 알림', () => {
  const NOTICE = ['combat:round', 'inventory:updated', 'combat:weaponDropped']
  const typesFor = (h: LiveWorldHarness, id: string) => h.eventsFor(id).map((event) => event.type)

  it('맞고 떨어뜨리면 본인만 라운드 결과와 스탯 사이에 벗겨진 무기를 받는다', async () => {
    const h = await buildWorld({ creature: { enemies: [A] } })

    withRolls([MONSTER_HIT, ...DROP_STRIKE], () => h.runCreatureTick())

    expect(typesFor(h, A)).toEqual([...NOTICE, 'character:stats'])
    expect(only(h.eventsFor(A), 'inventory:updated')).toEqual({
      type: 'inventory:updated',
      items: [{ id: sword._id, name: sword.name, equipped: false, slot: null, equipVerb: 'wield' }],
      refresh: true,
    })
    expect(h.eventsFor(B)).toEqual([])
  })

  it('맞지 않고 떨어뜨리면 스탯 없이 두 알림을 받는다', async () => {
    const h = await buildWorld({ creature: { enemies: [A] } })

    withRolls([MISS, ...DROP_STRIKE], () => h.runCreatureTick())

    expect(typesFor(h, A)).toEqual(NOTICE)
  })

  it('떨어뜨리고 같은 라운드에 죽으면 사망 알림보다 먼저 받는다', async () => {
    const h = await buildWorld({ creature: { enemies: [A] }, character: { hpCurrent: 1 } })

    withRolls([MONSTER_HIT, ...DROP_STRIKE], () => h.runCreatureTick())

    expect(typesFor(h, A)).toEqual([
      ...NOTICE,
      'character:stats',
      'chat:notice',
      'world:room',
      'inventory:snapshot',
    ])
  })

  it('떨굼 처리에 실패하면 두 알림 없이 라운드를 끝까지 진행한다', async () => {
    const h = await buildWorld({ creature: { enemies: [A] } })
    // 전투상태만 무기를 들고 있어 떨굼 함수가 든 무기를 찾지 못한다.
    h.liveRegistry.register({ ...h.liveRegistry.get(A)!, inventory: [] })

    withRolls([MONSTER_HIT, ...DROP_STRIKE], () => h.runCreatureTick())

    expect(typesFor(h, A)).toEqual(['combat:round', 'character:stats'])
    expect(only(h.eventsFor(A), 'combat:round').counter).toMatchObject({ fumble: true, damage: 0 })
    expect(h.state(A).weapon).not.toBeNull()
    expect(h.logger.error).toHaveBeenCalledOnce()
  })
})
