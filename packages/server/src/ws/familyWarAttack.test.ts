import { describe, expect, it, vi } from 'vitest'
import { SPELL_NO, type Character, type ClientCommand } from 'shared'

// 굴림 결정성 — `pvpLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { playerSelfDice } from '../combat/attackStats.js'
import { BARBARIAN } from '../combat/constants.js'
import { RNOKIL } from '../world/moveGates.js'
import { flagsHex, roomFlags } from '../world/roomFixtures.testutil.js'
import { castCommand, nameOf } from './castFixtures.testutil.js'
import { COUNTER_HIT, useTrackedHarness } from './creatureTickLiveWorld.testutil.js'
import {
  AT_WAR,
  CASTER,
  DECLARED,
  PEACE,
  PEOPLE,
  attack,
  enterWarWorld,
  type PersonId,
  type WarWorldOptions,
} from './familyWarWorld.testutil.js'
import { makeWand } from './handlers/itemUse.testutil.js'

/** 전쟁 중의 공격(family-war 스펙 §3.3) — 선한 두 사람 사이의 선악 거부가 공격의 종류마다 함께 풀리는지 본다. */

const SHURTS_ROLL = 1
const KICK_DICE = playerSelfDice({ class: BARBARIAN, flags: flagsHex() })

interface AttackKind {
  readonly label: string
  readonly doc?: Partial<Character>
  readonly command: (target: string) => ClientCommand
  readonly rolls: readonly number[]
  readonly good: string
  readonly noKill: string
}

const SPELL_REFUSAL = {
  good: '미안하지만 당신은 선합니다.',
  noKill: '이 방에선 전투가 금지되있습니다.',
}

const KINDS: readonly AttackKind[] = [
  {
    label: '근접 공격',
    command: (target) => ({ type: 'combat:attack', target }),
    rolls: COUNTER_HIT,
    good: '당신은 선하다는걸 아세요.',
    noKill: '이 곳에서는 싸울 수 없습니다.',
  },
  {
    label: '근접 기술',
    doc: { class: BARBARIAN },
    command: (target) => ({ type: 'skill:melee', skill: 'kick', target }),
    rolls: [1, 20, ...Array.from({ length: KICK_DICE.ndice }, () => 1)],
    good: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    noKill: '이 방에서는 싸울 수 없습니다.',
  },
  {
    label: '공격 주문',
    doc: CASTER,
    command: (target) => castCommand(nameOf(SPELL_NO.SHURTS), { target }),
    rolls: [SHURTS_ROLL],
    ...SPELL_REFUSAL,
  },
  {
    label: '물건으로 쓰는 공격 주문',
    doc: CASTER,
    command: (castTarget) => ({ type: 'item:zap', objectId: 'wand-1', castTarget }),
    rolls: [SHURTS_ROLL],
    ...SPELL_REFUSAL,
  },
]

const harness = useTrackedHarness()

/** `mate`가 `target`을 친다. 거부면 그 문구를, 통과면 null을 돌려준다. */
async function strike(
  kind: AttackKind,
  target: PersonId,
  { docs, ...options }: WarWorldOptions = {},
  allowed = true,
): Promise<string | null> {
  const h = await enterWarWorld(harness, {
    ...options,
    docs: { ...docs, mate: { ...kind.doc, ...docs?.mate } },
    inventories: { mate: [makeWand()] },
  })
  const before = h.state(target).hpCurrent
  const events = h.run('mate', kind.command(PEOPLE[target].name), allowed ? kind.rolls : [])
  const error = events.find((event) => event.type === 'error')
  expect(h.state(target).hpCurrent < before).toBe(allowed)
  return error === undefined ? null : error.message
}

describe.each(KINDS)('전쟁 중의 $label', (kind) => {
  it('전쟁 전에는 선한 패거리원을 치지 못하고 전쟁 중에는 친다', async () => {
    expect(await strike(kind, 'foe', { status: PEACE }, false)).toBe(kind.good)
    expect(await strike(kind, 'foe', { status: AT_WAR })).toBeNull()
  })

  it('받아들인 쪽에서 건 쪽을 쳐도 친다', async () => {
    const docs = { mate: { family: { id: 2 } }, foe: { family: { id: 1 } } }
    expect(await strike(kind, 'foe', { docs })).toBeNull()
  })

  it('선포만 있으면 치지 못한다', async () => {
    expect(await strike(kind, 'foe', { status: DECLARED }, false)).toBe(kind.good)
  })

  it.each(['third', 'boss'] as const)('전쟁 중이어도 상대가 아닌 %s는 치지 못한다', async (id) => {
    expect(await strike(kind, id, {}, false)).toBe(kind.good)
  })

  // 접속하지 않은 동안 추방된 사람은 소속을 확인하기 전까지 옛 패거리원으로 보인다.
  it.each(['mate', 'foe'] as const)(
    '%s의 소속을 아직 확인하지 못했으면 치지 못한다',
    async (unverified) => {
      expect(await strike(kind, 'foe', { unverified }, false)).toBe(kind.good)
    },
  )

  it('안전지대에서는 전쟁 중에도 치지 못한다', async () => {
    const arenaFlags = roomFlags(RNOKIL)
    expect(await strike(kind, 'foe', { arenaFlags }, false)).toBe(kind.noKill)
  })
})

describe('전쟁 중의 레벨 보호', () => {
  const docs = { mate: { level: 12 }, foe: { level: 21 } }

  it.each(KINDS.slice(2))('$label은 그대로 거부한다', async (kind) => {
    expect(await strike(kind, 'foe', { docs }, false)).toBe(
      '!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!',
    )
  })
})

describe('전쟁 상태를 읽는 때', () => {
  it('소속을 확인하면 바로 칠 수 있다', async () => {
    const h = await enterWarWorld(harness, { unverified: 'foe' })
    const token = h.store.tracker.unverifiedTokenOf('foe')
    if (token === undefined) throw new Error('미확인 표시가 없다')
    h.store.tracker.clearUnverified('foe', token)
    const before = h.state('foe').hpCurrent
    h.run('mate', attack('foe'), COUNTER_HIT)

    expect(h.state('foe').hpCurrent).toBeLessThan(before)
  })

  it('같은 조립에서 전쟁이 끝나면 바로 거부한다', async () => {
    const h = await enterWarWorld(harness)
    h.run('mate', attack('foe'), COUNTER_HIT)
    h.war.change(PEACE)
    h.setNow(h.now() + 100)

    expect(h.run('mate', attack('foe'))).toEqual([
      { type: 'error', code: 'rule_rejected', message: '당신은 선하다는걸 아세요.' },
    ])
  })
})
