import { describe, it, expect, vi } from 'vitest'
import { StatIndex, type Character, type SelfBuffSkill, type ServerEvent } from 'shared'
import { THIEF } from '../../combat/constants.js'
import { F_SET, OSPECI } from '../../world/hexFlags.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { NOW } from './attack.testutil.js'
import {
  actor,
  drinkCommand,
  eventsOf,
  makePotion,
  setupItemUse,
  type ItemUseHarness,
  typesOf,
} from './itemUse.testutil.js'

/**
 * item:drink 특수 물약 pdice 4 약병(magic1.c:554-575)의 활성 자기 강화 기술 — `pstat`은 유효 능력치 합이고, 상한
 * `total_st`에 활성 활보법 15·기공집결 3·참선 3·신원법 3을 더한다(class-self-buff-skills D10, G4). 신원법은 효과
 * 가산(+5)과 상한 가산(+3)이 달라 원본에서 결과가 갈린다. 성장분(+1)은 base 능력치에 쓴다. 활성 기술이 없을 때의
 * 판정은 `itemUseDrink.special.test.ts`가 그대로 고정한다.
 *
 * 기준 `T = 54 + trunc(level/4) + (class > THIEF ? 25 : 0)`, base 합 `S`. 레벨 7·THIEF 이하 직업이면 T = 55.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const LEVEL = 7
const T = 55
const ASSASSIN = 1
const CLERIC = 3
const FIGHTER = 4
const RANGER = 7

/** 합이 `sum`인 base 능력치 — 차이를 앞 능력치부터 1씩 나눈다. */
function statsOfSum(sum: number): Character['stats'] {
  const base = Math.trunc(sum / 5)
  const rest = sum - base * 5
  return [0, 1, 2, 3, 4].map((i) => base + (i < rest ? 1 : 0)) as unknown as Character['stats']
}

const statSum = (stats: readonly number[]) => stats.reduce((a, b) => a + b, 0)

/** 활성 기술(NOW에 활성) 엔트리. */
function active(skill: SelfBuffSkill): Character['selfBuffs'] {
  return { [skill]: { until: NOW + 60, readyAt: NOW + 600 } }
}

function drinkVial(character: Partial<Character>): {
  h: ItemUseHarness
  events: readonly ServerEvent[]
  after: Character
} {
  const potion = makePotion({
    _id: 'sp-1',
    name: '신비약',
    keys: ['신비약'],
    magicpower: 0,
    shotscur: 1,
    shotsmax: 1,
    pdice: 4,
    flags: F_SET(NO_FLAGS, OSPECI),
  })
  const h = setupItemUse({ inventory: [potion], character: { level: LEVEL, ...character } })
  const events = eventsOf(h.drink(drinkCommand({ objectId: 'sp-1' }), actor))
  const after = h.liveRegistry.get(actor.characterId)?.character
  if (after === undefined) throw new Error('라이브 엔트리 없음')
  return { h, events, after }
}

describe('item:drink — pdice 4 약병 상한과 활성 자기 강화 기술', () => {
  it('전제: 하네스 시계와 상한 기준', () => {
    const { h } = drinkVial({ class: RANGER })
    expect(h.now).toBe(NOW)
    expect(T).toBe(54 + Math.trunc(LEVEL / 4) + (RANGER > THIEF ? 25 : 0))
  })

  it('활보법 활성, S = T + 3 → pstat S+15가 상한 T+15+3과 같아 통과, base 다섯 능력치가 1씩 오른다', () => {
    const stats = statsOfSum(T + 3)

    const { events, after } = drinkVial({ class: RANGER, stats, selfBuffs: active('haste') })

    expect(after.stats).toEqual(stats.map((v) => v + 1))
    expect(typesOf(events)).toEqual(['character:stats', 'item:consumed', 'inventory:removed'])
  })

  it('활보법 활성, S = T + 4 → 상한 초과로 효과 없음', () => {
    const stats = statsOfSum(T + 4)

    const { events, after } = drinkVial({ class: RANGER, stats, selfBuffs: active('haste') })

    expect(after.stats).toEqual(stats)
    expect(typesOf(events)).toEqual(['item:consumed', 'inventory:removed'])
  })

  it('신원법 활성, S = T + 2 → pstat S+5 = T+7 > T+3+3이라 효과 없음', () => {
    const stats = statsOfSum(T + 2)

    const { events, after } = drinkVial({ class: CLERIC, stats, selfBuffs: active('pray') })

    expect(after.stats).toEqual(stats)
    expect(typesOf(events)).toEqual(['item:consumed', 'inventory:removed'])
  })

  it('같은 S = T + 2에서 활성 기술이 없으면 통과한다(+5 대 +3 차이)', () => {
    const stats = statsOfSum(T + 2)

    const { after } = drinkVial({ class: CLERIC, stats })

    expect(after.stats).toEqual(stats.map((v) => v + 1))
  })

  it.each([
    ['power', FIGHTER],
    ['meditate', CLERIC],
  ] as const)('%s 활성(가산 3·상한 3) → 경계 S = T+3 통과, T+4 효과 없음', (skill, cls) => {
    const at = drinkVial({ class: cls, stats: statsOfSum(T + 3), selfBuffs: active(skill) })
    const over = drinkVial({ class: cls, stats: statsOfSum(T + 4), selfBuffs: active(skill) })

    expect(statSum(at.after.stats)).toBe(T + 3 + 5)
    expect(over.after.stats).toEqual(statsOfSum(T + 4))
  })

  it.each([T + 3, T + 4])('살기충전 활성(가산 없음) → S = %i에서 활성 없음과 같은 판정', (sum) => {
    const stats = statsOfSum(sum)

    const buffed = drinkVial({ class: ASSASSIN, stats, selfBuffs: active('accurate') })
    const plain = drinkVial({ class: ASSASSIN, stats })

    expect(buffed.after.stats).toEqual(plain.after.stats)
    expect(typesOf(buffed.events)).toEqual(typesOf(plain.events))
  })

  it('정리 전 만료값(until < now)은 비활성으로 읽어 상한 가산도 없다', () => {
    const stats = statsOfSum(T + 4)

    const { after } = drinkVial({
      class: RANGER,
      stats,
      selfBuffs: { haste: { until: NOW - 1, readyAt: NOW + 600 } },
    })

    expect(after.stats).toEqual(stats)
  })

  it('결과 문서의 stats는 base + 1이고 유효값으로 쓰지 않는다, 통지는 유효값', () => {
    const stats = statsOfSum(T + 3)

    const { events, after } = drinkVial({ class: RANGER, stats, selfBuffs: active('haste') })

    const raised = stats.map((v) => v + 1)
    expect(after.stats).toEqual(raised)
    expect(after.selfBuffs).toEqual(active('haste'))
    const notice = events[0]
    if (notice?.type !== 'character:stats') throw new Error('character:stats 아님')
    // 통지는 유효값 — 민첩(StatIndex.dexterity)에 활보법 +15.
    expect(notice.stats).toEqual(raised.map((v, i) => (i === StatIndex.dexterity ? v + 15 : v)))
  })
})
