import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MAGE } from '../../combat/constants.js'
import { createWeaponGrowth, type GrowWeaponProficiency } from '../weaponGrowth.js'
import { makeFragileCreature } from './attack.testutil.js'
import {
  ACTOR,
  FIGHTER,
  arrange,
  barbarian,
  makeWeapon,
  stateOf,
  thief,
  tough,
} from './meleeSkillCreature.testutil.js'
import { arrange as arrangeTurn, caster } from './turnCooldownSkill.testutil.js'

/**
 * 기습·맹공의 무기 숙련 성장(command7.c:488-499, command8.c:646-658) — 공통 타격을 거치지 않으므로 실행 모듈이
 * 원장 값으로 직접 알린다. 차기·교란·대기 공유 기술에는 원본에도 없다.
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

type Arranged = Parameters<typeof arrange>[1]

/** 1d20 명중 → 무기 4 → 도둑 배수 3 = 피해 12. */
const BACKSTAB_HIT = [20, 4, 30]
/** 1d100 성공 → 1d20 명중 → 혼동 → 무기 4(×1.5 = 6) → 검사 배수 없음. */
const BASH_HIT = [1, 20, 5, 4, 40]

/** 하네스의 의존에 성장 통지를 꽂고 실행한다. */
function growthOf(skill: Parameters<typeof arrange>[0], opts: Arranged) {
  const r = arrange(skill, opts)
  const grow = vi.fn<GrowWeaponProficiency>()
  Object.assign(r.deps, { growWeaponProficiency: grow })
  const events = r.exec()
  return { r, grow, events }
}

describe('기습·맹공 — 성장 통지', () => {
  it('기습은 준 피해 비율만큼의 경험치를 버림해 든 무기의 칸으로 한 번 알린다', () => {
    const { grow } = growthOf('backstab', {
      character: thief(),
      creature: tough({ experience: 333 }),
      inventory: [makeWeapon()],
      rolls: BACKSTAB_HIT,
    })

    // trunc(12 * 333 / 500)
    expect(grow.mock.calls).toEqual([[ACTOR, 1, 7]])
  })

  it('기습은 운영진 상한으로 실제 피해가 1이어도 원장 값으로 계산한다', () => {
    const { grow, events } = growthOf('backstab', {
      character: thief(),
      creature: tough({ experience: 333, class: 11 }),
      inventory: [makeWeapon()],
      rolls: BACKSTAB_HIT,
    })

    expect(events).toContainEqual(expect.objectContaining({ succeeded: true, damage: 1 }))
    expect(grow.mock.calls).toEqual([[ACTOR, 1, 7]])
  })

  it('맹공은 검사 보정 전 원장 값으로 알리고, 4를 넘는 무기 종류는 궁 칸이다', () => {
    const { grow, events } = growthOf('bash', {
      character: barbarian({ class: FIGHTER }),
      creature: tough({ experience: 1000 }),
      inventory: [makeWeapon({ type: 7 })],
      rolls: BASH_HIT,
    })

    // 피해는 125지만 원장은 6이다 — trunc(6 * 1000 / 500)
    expect(events[0]).toMatchObject({ damage: 125 })
    expect(grow.mock.calls).toEqual([[ACTOR, 4, 12]])
  })

  it('처치하면 남은 체력으로 자른 양을 사망 seam보다 먼저 알린다', () => {
    const { r, grow } = growthOf('backstab', {
      character: thief(),
      creature: makeFragileCreature({ armor: 80 }),
      inventory: [makeWeapon()],
      rolls: BACKSTAB_HIT,
    })

    expect(grow.mock.calls).toEqual([[ACTOR, 1, 100]])
    expect(r.fireCreatureDeath).toHaveBeenCalledTimes(1)
    expect(grow.mock.invocationCallOrder[0]).toBeLessThan(
      r.fireCreatureDeath.mock.invocationCallOrder[0] ?? 0,
    )
  })
})

describe('알리지 않는 경우', () => {
  it.each<{ name: string; skill: Parameters<typeof arrange>[0]; opts: Arranged; hit: boolean }>([
    {
      name: '기습 빗맞음',
      skill: 'backstab',
      opts: { character: thief(), creature: tough(), inventory: [makeWeapon()], rolls: [1] },
      hit: false,
    },
    {
      name: '맹공 빗맞음',
      skill: 'bash',
      opts: { character: barbarian(), creature: tough(), inventory: [makeWeapon()], rolls: [100] },
      hit: false,
    },
    {
      name: '맨손 맹공',
      skill: 'bash',
      opts: { character: barbarian(), creature: tough(), rolls: [1, 20, 6, 3, 3, 40] },
      hit: true,
    },
    {
      name: '성장량이 버림으로 0',
      skill: 'backstab',
      opts: {
        character: thief(),
        creature: tough({ experience: 1 }),
        inventory: [makeWeapon()],
        rolls: BACKSTAB_HIT,
      },
      hit: true,
    },
    {
      name: '경험치 없는 몬스터',
      skill: 'backstab',
      opts: {
        character: thief(),
        creature: tough({ experience: undefined }),
        inventory: [makeWeapon()],
        rolls: BACKSTAB_HIT,
      },
      hit: true,
    },
    {
      name: '무기를 든 교란',
      skill: 'circle',
      opts: { character: barbarian(), creature: tough(), inventory: [makeWeapon()], rolls: [1, 6] },
      hit: true,
    },
    {
      name: '무기를 든 차기',
      skill: 'kick',
      opts: {
        character: barbarian(),
        creature: tough(),
        inventory: [makeWeapon()],
        rolls: [1, 20, 3, 3],
      },
      hit: true,
    },
  ])('$name', ({ skill, opts, hit }) => {
    const { grow, events } = growthOf(skill, opts)

    expect(events).toContainEqual(
      expect.objectContaining({ type: 'skill:meleeResult', succeeded: hit }),
    )
    expect(grow).not.toHaveBeenCalled()
  })
})

describe('대기 공유 기술', () => {
  it('무기를 든 흡성대법이 피해를 줘도 알리지 않는다', () => {
    const a = arrangeTurn({ character: caster(MAGE), creatures: [tough()], rolls: [1] })
    const grow = vi.fn<GrowWeaponProficiency>()
    Object.assign(a.deps, { growWeaponProficiency: grow })
    const live = a.h.liveRegistry.get(ACTOR)
    if (live === undefined) throw new Error('하네스: 공격자 미등록')
    a.h.liveRegistry.register({ ...live, inventory: [makeWeapon()] })

    const events = a.send('absorb')

    expect(events).toContainEqual(expect.objectContaining({ outcome: 'damaged', damage: 200 }))
    expect(stateOf(a.h).weapon).not.toBeNull()
    expect(grow).not.toHaveBeenCalled()
  })
})

describe('실제 성장 확정', () => {
  it.each([
    { skill: 'backstab' as const, character: thief(), rolls: BACKSTAB_HIT },
    { skill: 'bash' as const, character: barbarian({ class: FIGHTER }), rolls: BASH_HIT },
  ])('$skill 처치 뒤 성장과 사망 보상 경험치가 함께 저장된다', ({ skill, character, rolls }) => {
    const r = arrange(skill, {
      character,
      creature: makeFragileCreature({ armor: 80 }),
      inventory: [makeWeapon()],
      rolls,
    })
    const { liveRegistry, combatRegistry, markCharacterDirty, logger } = r.h
    Object.assign(r.deps, {
      growWeaponProficiency: createWeaponGrowth({
        liveRegistry,
        combatRegistry,
        markCharacterDirty,
        logger,
      }),
    })

    r.exec()

    const saved = liveRegistry.get(ACTOR)?.character
    expect(saved?.weaponProficiency).toEqual([0, 100, 0, 0, 0])
    expect(saved?.experience).toBeGreaterThan(character.experience)
    expect(markCharacterDirty.mock.lastCall?.[1]).toMatchObject({
      weaponProficiency: [0, 100, 0, 0, 0],
      experience: saved?.experience,
    })
    expect(logger.error).not.toHaveBeenCalled()
  })
})
