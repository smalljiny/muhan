import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `equipLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import {
  objectSchema,
  type Character,
  type ClientCommand,
  type CreatureInstance,
  type ExitEdge,
  type ServerEvent,
} from 'shared'
import { profic } from '../combat/weaponProficiency.js'
import { FIGHTER } from '../combat/constants.js'
import { SHARP, WIELD, WIELD_SLOT } from '../items/taxonomy.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { NO_FLAGS, makeItem } from '../world/roomFixtures.testutil.js'
import { CAST_OK, SHURTS, SHURTS_MAX, SHURTS_OSP, knownSpells } from './castFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import {
  ARENA,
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
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'

/**
 * 무기 숙련 성장 라이브 통합 테스트(스펙 §3.4) — 실제 조립에서 공격 명령과 자동 반격이 숙련을 올리고, 뒤이은
 * 저장이 그 값을 옛 값으로 덮지 않는지 본다. 성장 통지는 선택 필드라 배선이 빠져도 컴파일되므로 이 파일이 잡는다.
 *
 * 무기 타격의 굴림은 다섯이다: 명중 → 무기 주사위 → 크리 → 불발 → 내구도.
 */

const A = 'char-a'
const DUMMY = 'm-dummy'
const DUMMY_NAME = '허수아비'
const HP_MAX = 1000
/** 경험치가 최대체력의 3배라 성장량이 피해와 다른 값이 된다. */
const EXP = 3000

const WEAPON_ROLL = 8
const NO_FUMBLE = 50
const NO_WEAR = 2
const WEAPON_HIT = [PLAYER_HIT, WEAPON_ROLL, NO_CRIT, NO_FUMBLE, NO_WEAR]

const sword = objectSchema.parse(
  makeObjectInstance({
    _id: 'sword-a',
    owner: { type: 'character', id: A },
    name: '장검',
    type: SHARP,
    wearflag: WIELD,
    slot: WIELD_SLOT,
    equipped: true,
    ndice: 1,
    sdice: 10,
    shotscur: 10,
    shotsmax: 10,
  }),
)

const NORTH_TO_REVIVE: ExitEdge = {
  name: '북',
  targetRoomId: REVIVE,
  flags: [0, 0, 0, 0],
  key: 0,
  ltime: 0,
  interval: 60,
}

const harness = useTrackedHarness()

interface World {
  readonly h: LiveWorldHarness
  run(command: ClientCommand): readonly ServerEvent[]
}

/** 장검을 든 A를 실제 조립에 입장시킨다. 시드에 숙련 필드도 고른 무기도 없어 시작 누적값은 모두 0이다. */
async function buildWorld(
  options: {
    readonly creature?: Partial<CreatureInstance>
    readonly character?: Partial<Character>
  } = {},
): Promise<World> {
  const h = harness({
    seeds: [player(A, '갑돌', ARENA, { lastSeenTick: START_TICK, ...options.character })],
    arenaCreatures: [
      monster(DUMMY, DUMMY_NAME, {
        hpmax: HP_MAX,
        hpcur: HP_MAX,
        experience: EXP,
        ...options.creature,
      }),
    ],
    inventories: { [A]: [sword] },
  })
  await h.enter(A)
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  h.clearSent()
  h.markDirty.mockClear()
  return {
    h,
    run(command) {
      const result = dispatch(
        registry,
        command,
        { accountId: `acct-${A}`, characterId: A },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome).toBe('handled')
      expect(result.events.filter((e) => e.type === 'error')).toEqual([])
      return result.events
    },
  }
}

/** 굴림을 싣고 실행한 뒤 남은 굴림이 없음을 확인한다. */
function withRolls<T>(rolls: readonly number[], work: () => T): T {
  combatRngScript.load(rolls)
  const result = work()
  expect(combatRngScript.remaining()).toBe(0)
  return result
}

/** 공격 명령으로 한 번 맞히고, 오른 누적값을 돌려준다. */
function growByAttack(w: World): number {
  const events = withRolls(WEAPON_HIT, () => w.run({ type: 'combat:attack', target: DUMMY_NAME }))
  const { damage } = only(events, 'combat:attacked')
  const grown = (damage * EXP) / HP_MAX
  expect(w.h.live(A).weaponProficiency).toEqual([grown, 0, 0, 0, 0])
  return grown
}

const savedSharp = (h: LiveWorldHarness): number | undefined =>
  h.lastSaved(A)?.weaponProficiency?.[SHARP]

describe('무기 숙련 성장 — 실제 조립', () => {
  it('공격 명령으로 처치하면 성장과 사망 보상 경험치가 함께 남는다', async () => {
    const w = await buildWorld({ creature: { hpcur: 5 } })

    const events = withRolls(WEAPON_HIT, () => w.run({ type: 'combat:attack', target: DUMMY_NAME }))

    expect(only(events, 'combat:attacked').died).toBe(true)
    const after = w.h.live(A)
    // 피해는 남은 체력 5에서 잘린다.
    expect(after.weaponProficiency).toEqual([15, 0, 0, 0, 0])
    expect(after.experience).toBeGreaterThan(0)
    expect(w.h.lastSaved(A)).toMatchObject({
      weaponProficiency: [15, 0, 0, 0, 0],
      experience: after.experience,
    })
    expect(w.h.logger.error).not.toHaveBeenCalled()
  })

  it('피해를 받지 않고 반격만 한 라운드도 저장되고, 전투상태는 같은 객체로 남는다', async () => {
    const { h } = await buildWorld({ creature: { enemies: [A], experience: 200_000 } })
    const state = h.state(A)
    const hpBefore = state.hpCurrent

    withRolls([MISS, ...WEAPON_HIT], () => h.runCreatureTick())

    const damage = HP_MAX - (h.creatureIn(h.arena, DUMMY)?.hpcur ?? HP_MAX)
    const grown = damage * 200
    expect(damage).toBeGreaterThan(0)
    expect(h.live(A).hpCurrent).toBe(hpBefore)
    expect(savedSharp(h)).toBe(grown)
    expect(h.state(A)).toBe(state)
    expect(state.weapon?.proficiency).toBe(profic(FIGHTER, grown))
    expect(state.weapon?.proficiency).toBeGreaterThan(0)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('피해를 받고 반격한 라운드의 되쓰기가 성장을 덮지 않는다', async () => {
    const { h } = await buildWorld({ creature: { enemies: [A] } })
    const hpBefore = h.live(A).hpCurrent

    withRolls([MONSTER_HIT, ...WEAPON_HIT], () => h.runCreatureTick())

    const damage = HP_MAX - (h.creatureIn(h.arena, DUMMY)?.hpcur ?? HP_MAX)
    expect(damage).toBeGreaterThan(0)
    expect(h.live(A).hpCurrent).toBeLessThan(hpBefore)
    expect(h.lastSaved(A)).toMatchObject({
      hpCurrent: h.live(A).hpCurrent,
      weaponProficiency: [damage * 3, 0, 0, 0, 0],
    })
  })

  it('성장 뒤 피해만 받은 라운드를 지나도 남는다', async () => {
    const w = await buildWorld()
    const grown = growByAttack(w)
    const hpBefore = w.h.live(A).hpCurrent
    w.h.setNow(START_TICK + 10)

    withRolls([MONSTER_HIT, MISS], () => w.h.runCreatureTick())

    expect(w.h.lastSaved(A)?.hpCurrent).toBeLessThan(hpBefore)
    expect(savedSharp(w.h)).toBe(grown)
  })

  it('성장 뒤 도망해도 남는다', async () => {
    const w = await buildWorld()
    w.h.arena.exits.push(NORTH_TO_REVIVE)
    const grown = growByAttack(w)
    w.h.setNow(START_TICK + 10)

    withRolls([1], () => w.run({ type: 'combat:flee' }))

    expect(w.h.lastSaved(A)?.currentRoom).toBe(REVIVE)
    expect(savedSharp(w.h)).toBe(grown)
  })

  it('성장 뒤 시전해도 남는다', async () => {
    const w = await buildWorld({
      character: { mpCurrent: 50, spells: knownSpells(SHURTS) },
    })
    const grown = growByAttack(w)

    const events = withRolls([CAST_OK, SHURTS_MAX], () =>
      w.run({ type: 'progress:cast', spell: '삭풍', target: DUMMY_NAME }),
    )

    expect(only(events, 'magic:cast').outcome).toBe('hit')
    expect(w.h.lastSaved(A)?.mpCurrent).toBe(50 - SHURTS_OSP.mp)
    expect(savedSharp(w.h)).toBe(grown)
  })

  it('성장 뒤 임무를 완료해도 남는다', async () => {
    const w = await buildWorld()
    w.h.arena.items.push(makeItem('i-seal', '봉인서', NO_FLAGS, [], { type: 5, questnum: 2 }))
    const grown = growByAttack(w)

    const events = w.run({ type: 'item:get', target: '봉인서' })

    expect(only(events, 'quest:completed').source).toBe('get')
    const after = w.h.live(A)
    expect(after.completedQuests).toEqual([2])
    // 2번 임무의 몫은 다섯 칸에 각각 floor(500/9) = 55다.
    expect(after.weaponProficiency).toEqual([grown + 55, 55, 55, 55, 55])
    // 임무 완료는 저장 표시를 재배치 경로로 한다.
    const saved = w.h.markDirtyRelocating.mock.calls.filter(([name]) => name === 'characters')
    expect(saved.at(-1)?.[2]).toMatchObject({
      completedQuests: [2],
      weaponProficiency: after.weaponProficiency,
    })
  })

  it('정보의 도 칸이 오른다', async () => {
    const w = await buildWorld({ creature: { experience: 200_000 } })
    const sharpShown = (): number => {
      const event = only(w.run({ type: 'info:query', action: 'info' }), 'info:result')
      if (event.action !== 'info') throw new Error(`정보 결과가 아니다: ${event.action}`)
      return event.weaponProficiency[SHARP]
    }
    expect(sharpShown()).toBe(0)

    const events = withRolls(WEAPON_HIT, () => w.run({ type: 'combat:attack', target: DUMMY_NAME }))

    const { damage } = only(events, 'combat:attacked')
    expect(sharpShown()).toBe(profic(FIGHTER, damage * 200))
    expect(sharpShown()).toBeGreaterThan(0)
  })
})
