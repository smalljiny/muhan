import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { seqRng } from '../../combat/dice.testutil.js'
import { ARMOR, BODY } from '../../items/taxonomy.js'
import { RREPAI } from '../../world/roomFlags.js'
import { NOW } from './attack.testutil.js'
import { ownedItem, setupShop, SWORD_ID } from './shopCommand.testutil.js'

/**
 * item:shop 수리 — 규칙 입력 `piety`가 유효 신앙심(`effectiveStatsAt`)이다(class-self-buff-skills
 * §3.4 now 행). 신원법 활성이면 신앙심 +5가 파손 굴림 `rng(1,100) + bonus[piety]`에 들어간다.
 * 활성 기술이 없을 때의 값은 `shopCommand.repair.test.ts`가 그대로 고정한다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

/** base 신앙심 14(bonus 1) → 신원법 활성 19(bonus 2). */
const BASE_STATS: Character['stats'] = [12, 10, 12, 10, 14]

/** 다 닳은(shotscur 0) 몸통 갑옷 — 값 400(수리비 100), shotsmax 50. 파손 경계는 broke ≤ 15. */
function brokenArmor() {
  return ownedItem({
    type: ARMOR,
    wearflag: BODY,
    armor: 10,
    shotsmax: 50,
    shotscur: 0,
    value: 400,
  })
}

/** 파손 굴림 14 → base는 15(파손), 신원법 활성은 16(성공 후 내구도 굴림 7). */
function repairWith(over: Partial<Character> = {}) {
  const h = setupShop({
    roomBits: [RREPAI],
    character: { gold: 150, stats: BASE_STATS, ...over },
    inventory: [brokenArmor()],
    rng: seqRng([14, 7]),
  })
  const events = h.run({ action: 'repair', target: '장검' })
  return { h, events }
}

describe('수리 repair — 유효 신앙심(신원법)', () => {
  it('활성 기술이 없으면 굴림 14 + bonus 1 = 15라 파손된다', () => {
    const { h, events } = repairWith()

    expect(h.live().inventory).toEqual([])
    expect(events).toContainEqual({ type: 'inventory:removed', ids: [SWORD_ID] })
  })

  it('신원법 활성이면 굴림 14 + bonus 2 = 16이라 파손되지 않고 내구도가 돌아온다', () => {
    const { h } = repairWith({ selfBuffs: { pray: { until: NOW + 60, readyAt: NOW + 600 } } })

    expect(h.live().inventory[0]?.shotscur).toBe(35)
    expect(h.live().character.gold).toBe(50)
  })

  it('정리 전 만료값(until < now)이면 base 결과와 같다', () => {
    const { h } = repairWith({ selfBuffs: { pray: { until: NOW - 1, readyAt: NOW + 600 } } })

    expect(h.live().inventory).toEqual([])
  })
})
