import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import type { Character, CreatureInstance } from 'shared'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  COUNTER_HIT,
  MISS,
  MONSTER_HIT,
  REVIVE,
  RICH_EXP,
  monster,
  only,
  player,
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'
import { BARE_HAND_INDEX, proficiencyPercentOf } from '../combat/buildStatContext.js'
import { lowerProficiency, lowerProficiencyOnDeath } from '../progression/proficiencyLoss.js'
import { MENEDR } from '../world/hexFlags.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'

/** 경험치 흡수 통합 — 프로덕션 조립에서 차감이 같은 라운드의 사망 손실보다 먼저 반영된다(스펙 G2). */

const P = 'char-p'
const OBSERVER = 'char-o'
/** MENEDR 게이트 `rng(1,100) < 10`을 통과하는 굴림. */
const GATE_PASS = 1
/** 127레벨은 q=32라 32개의 5면 주사위에 160을 더한다. 모두 최댓값이면 320이다. */
const DRAIN_ROLLS = new Array<number>(32).fill(5)
const DRAINED = 320
/** 몬스터 근접 명중 → 흡수 게이트 → 흡수량. 뒤에 표적의 반격 굴림이 온다. */
const DRAINING_HIT = [MONSTER_HIT, GATE_PASS, ...DRAIN_ROLLS]

/** 숙련 합이 경험치 + 1024보다 커서 사망의 숙련 손실도 일어나는 시드. */
const SEED: Partial<Character> = {
  experience: RICH_EXP,
  weaponProficiency: [0, 0, 60_000, 0, 0],
  realm: [50_000, 0, 0, 0],
}

type Progress = Pick<Character, 'experience' | 'weaponProficiency' | 'realm'>

function progressOf({ experience, weaponProficiency, realm }: Character): Progress {
  return { experience, weaponProficiency, realm }
}

function drain(character: Character): Character {
  return lowerProficiency({ ...character, experience: character.experience - DRAINED }, DRAINED)
}

/** 20레벨 미만의 사망 손실 — 경험치의 1/20과 그에 맞춘 숙련. */
function loseOnDeath(character: Character): Character {
  const experience = character.experience - Math.trunc(character.experience / 20)
  return lowerProficiencyOnDeath({ ...character, experience })
}

const harness = useTrackedHarness()

interface Fight {
  readonly seed: Partial<Character>
  readonly creature?: Partial<CreatureInstance>
  /** 표적의 반격 굴림. */
  readonly counter?: readonly number[]
}

async function fight({ seed, creature = {}, counter = [MISS] }: Fight) {
  const m = monster(`${ARENA}:c0`, '이시스', {
    level: 127,
    enemies: [P],
    flags: flagsHex(MENEDR),
    ...creature,
  })
  const h = harness({
    arenaCreatures: [m],
    seeds: [player(P, '갑돌', ARENA, seed), player(OBSERVER, '을순', ARENA)],
  })
  await h.enter(P)
  await h.enter(OBSERVER)
  h.clearSent()
  const before = h.live(P)
  const state = h.state(P)

  combatRngScript.load([...DRAINING_HIT, ...counter])
  h.runCreatureTick()
  expect(combatRngScript.remaining()).toBe(0)
  expect(h.logger.error).not.toHaveBeenCalled()

  const saved = h.lastSaved(P)
  if (saved === undefined) throw new Error('저장 표시가 없다')
  return { h, before, state, live: h.live(P), saved }
}

describe('몬스터의 경험치 흡수 — 프로덕션 조립 경로', () => {
  it('흡수와 치사 타격이 한 라운드에 나면 줄어든 경험치에서 사망 손실을 센다', async () => {
    const { before, live, saved } = await fight({ seed: { ...SEED, hpCurrent: 1 } })
    expect(live.currentRoom).toBe(REVIVE)

    const drainFirst = progressOf(loseOnDeath(drain(before)))
    const deathFirst = progressOf(drain(loseOnDeath(before)))
    // 두 순서가 경험치와 숙련 모두에서 갈리는 입력이어야 순서를 증명한다.
    expect(drainFirst.experience).not.toBe(deathFirst.experience)
    expect(drainFirst.weaponProficiency).not.toEqual(deathFirst.weaponProficiency)
    expect(drainFirst.realm).not.toEqual(deathFirst.realm)

    expect(progressOf(live)).toEqual(drainFirst)
    expect(progressOf(saved)).toEqual(drainFirst)
  })

  it('반격으로 몬스터를 잡으면 줄어든 경험치에 처치 보상이 쌓인다', async () => {
    const { live, saved } = await fight({
      seed: { experience: RICH_EXP, hpCurrent: 40 },
      creature: { hpmax: 1, hpcur: 1, experience: 1000 },
      counter: COUNTER_HIT,
    })
    expect(live.experience).toBe(RICH_EXP - DRAINED + 1000)
    expect(saved.experience).toBe(live.experience)
  })

  it('본인은 잃은 양과 새 경험치를, 방의 다른 사람은 흡수 사실만 받는다', async () => {
    const { h } = await fight({ seed: { ...SEED, hpCurrent: 40 } })

    const own = h.eventsFor(P)
    expect(only(own, 'combat:round').received).toMatchObject({ kind: 'melee', expDrained: DRAINED })
    expect(only(own, 'character:stats').experience).toBe(RICH_EXP - DRAINED)
    expect(own.map(({ type }) => type)).not.toContain('combat:drainObserved')
    expect(h.eventsFor(OBSERVER)).toEqual([
      {
        type: 'combat:drainObserved',
        creature: { instanceId: `${ARENA}:c0`, name: '이시스' },
        target: { characterId: P, name: '갑돌' },
      },
    ])
  })

  it('죽지 않은 라운드는 흡수만 반영하고 전투상태의 숙련을 맞춘다', async () => {
    const { h, before, state, live, saved } = await fight({ seed: { ...SEED, hpCurrent: 40 } })
    expect(live.currentRoom).toBe(ARENA)
    expect(live.hpCurrent).toBeLessThan(before.hpCurrent)

    const expected = progressOf(drain(before))
    expect(expected.experience).toBe(RICH_EXP - DRAINED)
    expect(progressOf(live)).toEqual(expected)
    expect(progressOf(saved)).toEqual(expected)

    expect(h.state(P)).toBe(state)
    expect(state.realm).toEqual(live.realm)
    expect(state.bareHandProficiency).toBe(proficiencyPercentOf(live, BARE_HAND_INDEX))
  })
})
